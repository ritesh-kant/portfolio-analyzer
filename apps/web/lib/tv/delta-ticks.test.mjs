import assert from 'node:assert/strict';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { serverProblem } from './delta-recorder.ts';
import { DeltaTickStore, joined } from './delta-ticks.ts';
import { volumeSteps } from './tick-footprint.ts';

const tick = (t, q = 1) => ({ t, p: 100, q, v: q, bp: null, bq: null, ap: 100, aq: null, r: t });
const gz = (...ticks) => gzipSync(ticks.map((x) => `${JSON.stringify(x)}\n`).join(''));

function bucket(objects) {
  const gets = [];
  return {
    objects,
    gets,
    list: async (prefix) => Object.keys(objects).filter((k) => k.startsWith(prefix)).sort(),
    get: async (key) => (gets.push(key), objects[key] ?? null),
  };
}
const times = (ticks) => ticks.map((x) => x.t);
const DAY = '2026-12-28';
const BTC = 'DELTA|BTCUSD';
const live = (ms) => `ticks/delta-live/${DAY}/DELTA_BTCUSD/${ms}.jsonl.gz`;

test('days come from finished and running ones, without the quotes and the real stocks', async () => {
  const s3 = bucket({
    'ticks/delta/2026-12-27/DELTA_BTCUSD.jsonl.gz': gz(tick(1)),
    'ticks/delta/2026-12-27/DELTA_QUOTES_NVDABUSD.jsonl.gz': gz(tick(1)),
    'ticks/delta/2026-12-27/YAHOO_NVDA.jsonl.gz': gz(tick(1)),
    [live(1000)]: gz(tick(1)),
    [live(2000)]: gz(tick(2)),
    'ticks/delta-status.json': Buffer.from('{"savedAt":1}'),
  });
  assert.deepEqual(await new DeltaTickStore(s3).days(), [{ day: '2026-12-27', key: BTC }, { day: DAY, key: BTC }]);
});

test('a running day only fetches its new pieces', async () => {
  const s3 = bucket({ [live(1000)]: gz(tick(1000)), [live(2000)]: gz(tick(2000)) });
  const store = new DeltaTickStore(s3);
  assert.deepEqual(times(await store.ticks(DAY, BTC)), [1000, 2000]);
  await store.ticks(DAY, BTC);
  assert.equal(s3.gets.length, 2);
  s3.objects[live(3000)] = gz(tick(3000), tick(3001));
  assert.deepEqual(times(await store.ticks(DAY, BTC)), [1000, 2000, 3000, 3001]);
  assert.equal(s3.gets.length, 3);
});

test('once the day is one file, that replaces the pieces', async () => {
  const s3 = bucket({ [live(1000)]: gz(tick(1000)), [live(2000)]: gz(tick(2000)) });
  const store = new DeltaTickStore(s3);
  await store.ticks(DAY, BTC);
  delete s3.objects[live(1000)];
  delete s3.objects[live(2000)];
  s3.objects[`ticks/delta/${DAY}/DELTA_BTCUSD.jsonl.gz`] = gz(tick(1000), tick(2000), tick(2500));
  assert.deepEqual(times(await store.ticks(DAY, BTC)), [1000, 2000, 2500]);
});

test('pieces of a server replaced that day come before the new one’s file', async () => {
  const s3 = bucket({ [live(1000)]: gz(tick(1000)), [`ticks/delta/${DAY}/DELTA_BTCUSD.jsonl.gz`]: gz(tick(5000)) });
  assert.deepEqual(times(await new DeltaTickStore(s3).ticks(DAY, BTC)), [1000, 5000]);
});

test('a missing piece is an error, not a silent hole; no recording is just empty', async () => {
  const s3 = bucket({ [live(1000)]: gz(tick(1000)) });
  s3.get = async () => null;
  const store = new DeltaTickStore(s3);
  await assert.rejects(store.ticks(DAY, BTC), /not in S3/);
  assert.deepEqual(await store.ticks('2026-01-01', BTC), []);
});

/** A recording of trades 0, 1, 2… seconds, one contract each; the counter starts again at each of `cuts`. */
const tape = (from, to, cuts = []) => {
  let v = 0;
  return Array.from({ length: to - from + 1 }, (_, i) => {
    const t = (from + i) * 1000;
    v = cuts.includes(from + i) ? 1 : v + 1;
    return { ...tick(t), v };
  });
};
const seen = (ticks) => {
  const { steps, segments } = volumeSteps(ticks);
  return { volume: steps.reduce((n, x) => n + x.vol, 0), spans: segments.map((s) => s.map((x) => x / 1000)) };
};

test('one recording alone is used as it is', () => {
  const a = tape(0, 5);
  assert.equal(joined([], a), a);
  assert.equal(joined(a, []), a);
  assert.equal(joined(a, tape(2, 4)), a);
});

test('the Mac fills in before the server started and after its last save, without a seam', () => {
  assert.deepEqual(seen(joined(tape(100, 200), tape(0, 260))), { volume: 261, spans: [[0, 260]] });
});

test('a server restart is bridged by the Mac', () => {
  const server = [...tape(0, 50), ...tape(67, 120)];
  assert.deepEqual(seen(server).spans, [[0, 50], [67, 120]]);
  assert.deepEqual(seen(joined(server, tape(20, 90))), { volume: 121, spans: [[0, 120]] });
});

test('a hole in both stays a hole', () => {
  // the Mac slept from 30 to 99 and the server started at 60
  const mac = [...tape(0, 30), ...tape(99, 110)];
  assert.deepEqual(seen(joined(tape(60, 105), mac)), { volume: 31 + 51, spans: [[0, 30], [60, 110]] });
  // a tiny first stretch: its counter is lower than the next trade alone would show
  assert.equal(seen(joined([{ ...tick(50_000, 9), v: 9 }], [tick(1000)])).spans.length, 2);
});

test('a reconnect that lost nothing we know of still counts as a hole', () => {
  assert.deepEqual(seen(joined(tape(0, 100, [40]), tape(0, 100, [70]))).spans, [[0, 39], [40, 100]], 'no extra trades: as recorded');
});

test('the page says when the server needs attention', () => {
  const now = 1_800_000_000_000;
  const fine = { savedAt: now - 4 * 60_000, at: now - 4 * 60_000 - 2000, connected: true, errors: [] };
  assert.equal(serverProblem(fine, now), null);
  assert.match(serverProblem({ ...fine, savedAt: now - 13 * 60_000 }, now), /quiet/);
  assert.match(serverProblem({ ...fine, at: now - 10 * 60_000 }, now), /stopped/);
  assert.match(serverProblem({ ...fine, connected: false }, now), /connecting/);
  assert.match(serverProblem({ ...fine, errors: ['x'] }, now), /save/);
});
