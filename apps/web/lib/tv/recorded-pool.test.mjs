import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { NSE_TZ, sessionClose, sessionOpen } from '../../ar-trader/core.ts';
import { arStrategyDefaults } from './ar-strategy.ts';
import { ReplayPool, replayPool } from './recorded-pool.server.ts';
import { prepareRecorded, replayRecorded } from './recorded-replay.ts';

// The replay threads behind "Recorded futures" (recorded-pool.server.ts): the same results as a replay in the server,
// and no task left waiting when one is cancelled, fails or its pool goes away.

const WORKER = fileURLToPath(new URL('./recorded-replay.worker.ts', import.meta.url));
const DAY = '2026-12-10';
const key = 'NSE_FO|1';
const cfgs = [{ ...arStrategyDefaults(NSE_TZ), footprint: 'ticks' }, { ...arStrategyDefaults(NSE_TZ), footprint: 'ticks', parallelZones: true, sessionProfile: 'ticks' }];

/** A made-up session: a seeded random walk of 5-minute history, then a day of ticks and its 1-minute candles. */
function madeUp(seed) {
  let s = seed;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  let p = 1000;
  const candle = (time, n, each) => {
    const bar = { time, open: p, high: p, low: p, close: p, volume: 0 };
    for (let k = 0; k < n; k++) {
      p = Math.round((p + (rnd() - 0.5) * 2) * 10) / 10;
      const vol = 1 + Math.floor(rnd() * 50);
      Object.assign(bar, { high: Math.max(bar.high, p), low: Math.min(bar.low, p), close: p, volume: bar.volume + vol });
      each?.(k, vol);
    }
    return bar;
  };
  const open = sessionOpen(DAY, key);
  const bars5 = [];
  const daily = [];
  for (let d = 12; d >= 1; d--) {
    const day = Array.from({ length: 75 }, (_, i) => candle(open - d * 86_400 + i * 300, 20));
    bars5.push(...day);
    daily.push({ time: open - d * 86_400, open: day[0].open, high: Math.max(...day.map((b) => b.high)), low: Math.min(...day.map((b) => b.low)), close: day.at(-1).close, volume: 1 });
  }
  const ticks = [];
  let v = 0;
  const minutes = Array.from({ length: 375 }, (_, i) => candle(open + i * 60, 12, (k, vol) => {
    v += vol;
    ticks.push({ t: (open + i * 60 + k * 5) * 1000, p, v, q: vol, bp: p - 0.1, bq: 10, ap: p, aq: 10 });
  }));
  return { day: DAY, contract: { symbol: 'X26DECFUT.NFO', key, lotSize: 10, tickSize: 0.1, expiry: '2026-12-29' }, step: 0.5, bars5, bars1: [], daily, minutes, ticks };
}

let dir;
let pool;
const files = [];
const sessions = [1, 2, 3, 4, 5].map(madeUp);
const task = (i, over = {}) => ({ key, day: DAY, file: files[i], cfgs, fresh: false, ...over });
// the threads do not keep the process alive by themselves
const alive = setInterval(() => {}, 1000);

before(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'replay-pool-'));
  sessions.forEach((data, i) => {
    files.push(path.join(dir, `${i}.json.gz`));
    writeFileSync(files[i], gzipSync(JSON.stringify(data)));
  });
  pool = await ReplayPool.start(2, WORKER);
});
after(() => {
  pool.close();
  clearInterval(alive);
  rmSync(dir, { recursive: true, force: true });
});

test('replay pool: a thread gives what the server gives, for every session and setting, first time and again', async () => {
  const here = sessions.map((data) => {
    const session = prepareRecorded(data, sessionClose(DAY, key));
    return { results: cfgs.map((cfg) => replayRecorded(session, key, cfg)) };
  });
  assert.ok(here.some((r) => r.results.some((x) => Object.keys(x.funnel).length)), 'the made-up sessions reach some location');
  for (const fresh of [false, false, true]) {
    assert.deepEqual(await Promise.all(sessions.map((_, i) => pool.run(task(i, { fresh })))), here);
  }
});

test('replay pool: a cancelled task is dropped and a failed one rejects; the others still finish', async () => {
  const [ok, gone, dropped, last] = await Promise.allSettled([
    pool.run(task(0)),
    pool.run(task(1, { file: path.join(dir, 'gone.json.gz') })),
    pool.run(task(2), () => true),
    pool.run(task(3)),
  ]);
  assert.deepEqual([ok.status, gone.status, dropped.status, last.status], ['fulfilled', 'rejected', 'rejected', 'fulfilled']);
  assert.match(gone.reason.message, /ENOENT/);
});

test('replay pool: retiring finishes the work under way, then takes no more; closing rejects what waits', async () => {
  const retiring = await ReplayPool.start(1, WORKER);
  const work = [retiring.run(task(0)), retiring.run(task(1))];
  retiring.retire();
  assert.equal((await Promise.all(work)).length, 2);
  assert.equal(retiring.closed, true);
  await assert.rejects(retiring.run(task(0)), /closed/);

  const closing = await ReplayPool.start(1, WORKER);
  const waiting = Promise.allSettled([closing.run(task(0)), closing.run(task(1))]);
  closing.close();
  assert.deepEqual((await waiting).map((r) => r.status), ['rejected', 'rejected']);
});

test('replay pool: a worker that cannot load fails the start instead of hanging', async () => {
  await assert.rejects(ReplayPool.start(2, path.join(dir, 'no-such-worker.ts')));
});

test('replay pool: one pool per code version; none without a version or when the code changed while it started', async (t) => {
  assert.equal(await replayPool(null, async () => null), null);
  const a = await replayPool('v1', async () => 'v1');
  if (!a) return t.skip('too few cores, or not run from apps/web');
  assert.equal(await replayPool('v1', async () => 'v1'), a);
  assert.equal(await replayPool('v2', async () => 'v3'), null);
  assert.equal(a.closed, true, 'the threads of the old code are gone');
  const c = await replayPool('v3', async () => 'v3');
  assert.ok(c && !c.closed);
  c.close();
  const again = await replayPool('v3', async () => 'v3');
  assert.ok(again && again !== c && !again.closed, 'started again after a rest');
  again.close();
});
