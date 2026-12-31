import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { prepareRun, resolveCfg, sessionChart, sessionClose, sessionOpen } from '../../ar-trader/core.ts';
import { checkSession } from '../../ar-trader/replay-check.ts';
import { ticksFeed } from '../../ar-trader/replay-feed.ts';
import { DEFAULT_CONTROL } from '../../ar-trader/store.ts';
import { Trader } from '../../ar-trader/trader.ts';
import { cleanCfg, dropGamma, savedCfg, traderPart, untestedLive } from './ar-shared.ts';
import { AR_STRATEGY_DEFAULTS, arStrategyDefaults } from './ar-strategy.ts';
import { buildTickFootprints, volumeSteps, withoutSpreadVolume } from './tick-footprint.ts';

// `dropSpreadVolume`: the feed's day volume includes calendar-spread trades, the candles do not. Per minute the ticks are
// cut back to the candle, the largest unseen blocks first.

const step = (t, vol, q, p = 100, from = 100, side = 'buy') => ({ t: t * 1000, p, from, vol, q, side, quote: true });
const minute = (time, volume) => ({ time, open: 100, high: 100, low: 100, close: 100, volume });
const vols = (steps) => steps.map((s) => s.vol);
const sum = (a) => a.reduce((x, y) => x + y, 0);

test('always on: the default everywhere, and no saved setting can turn it off', () => {
  for (const d of [AR_STRATEGY_DEFAULTS, arStrategyDefaults('Asia/Kolkata'), arStrategyDefaults('America/New_York')]) assert.equal(d.dropSpreadVolume, true);
  for (const dropSpreadVolume of [true, false]) {
    assert.equal(resolveCfg({ dropSpreadVolume }, true).dropSpreadVolume, true);
    assert.equal(savedCfg('futures', { dropSpreadVolume }).dropSpreadVolume, true);
    for (const f of [traderPart, dropGamma, cleanCfg]) assert.deepEqual(f({ dropSpreadVolume }), {});
    assert.deepEqual(untestedLive({ dropSpreadVolume }), []);
  }
});

test('ticks that fit their candle stay exactly as they are', () => {
  const steps = [step(0, 10, 2), step(20, 30, 5), step(61, 7, 7), step(90, 3, 1)];
  assert.deepEqual(withoutSpreadVolume(steps, [minute(0, 40), minute(60, 10)]), steps);
  assert.deepEqual(withoutSpreadVolume(steps, [minute(0, 400), minute(60, 100)]), steps);
  assert.deepEqual(withoutSpreadVolume([], [minute(0, 40)]), []);
});

test('a spread block is cut first; trades the feed showed, and the small steps, stay', () => {
  // real volume 40: 10 + 12 + 18; 1,000 of spreads came with the second step. The rule cannot know the split, only the sum
  const got = withoutSpreadVolume([step(5, 10, 2), step(20, 1012, 5), step(40, 18, 4)], [minute(0, 40)]);
  assert.deepEqual(vols(got), [10, 15.5, 14.5]);
  assert.equal(sum(vols(got)), 40);
  assert.deepEqual(got.map((s) => s.q), [2, 5, 4]);
  // several blocks: cut to one height, and the minute adds up to its candle
  const many = withoutSpreadVolume([step(5, 500, 0), step(20, 900, 0), step(40, 4, 0)], [minute(0, 24)]);
  assert.deepEqual(vols(many), [10, 10, 4]);
});

test('seen trades above the candle are kept: only the unseen rest is ever cut', () => {
  assert.deepEqual(vols(withoutSpreadVolume([step(5, 60, 30), step(9, 25, 25)], [minute(0, 40)])), [30, 25]);
});

test('a trade reported just after the minute mark uses the room its own minute left, once', () => {
  // 20 of minute 0 is reported in minute 1
  const late = [step(10, 30, 0), step(61, 25, 0), step(121, 25, 0)];
  assert.deepEqual(vols(withoutSpreadVolume(late, [minute(0, 50), minute(60, 5), minute(120, 5)])), [30, 25, 5]);
  // not across a minute without a trade
  assert.deepEqual(vols(withoutSpreadVolume([step(10, 30, 0), step(121, 25, 0)], [minute(0, 50), minute(60, 0), minute(120, 5)])), [30, 5]);
});

test('a minute without a candle stays as it is, and the input is not changed', () => {
  const steps = [step(5, 500, 1), step(65, 500, 1)];
  const copy = structuredClone(steps);
  assert.deepEqual(vols(withoutSpreadVolume(steps, [minute(0, 20)])), [20, 500]);
  assert.deepEqual(steps, copy);
});

test('no look-ahead: later steps and candles never change an earlier minute', () => {
  let seed = 3;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const steps = Array.from({ length: 300 }, (_, k) => { const vol = Math.ceil(rnd() * (rnd() < 0.1 ? 900 : 30)); return step(k * 4, vol, Math.min(vol, Math.floor(rnd() * 6))); });
  const minutes = Array.from({ length: 20 }, (_, k) => minute(k * 60, Math.ceil(rnd() * 200)));
  const full = withoutSpreadVolume(steps, minutes);
  for (const n of [1, 5, 11, 19]) {
    const upTo = steps.filter((s) => s.t < n * 60_000);
    assert.deepEqual(withoutSpreadVolume(upTo, minutes.slice(0, n)), full.slice(0, upTo.length));
  }
  assert.ok(full.every((s, k) => s.vol >= s.q && s.vol <= steps[k].vol));
});

test('in a session run: spread volume put into the ticks is gone from the footprint, always for a future and never for a cash stock', () => {
  const open = Date.parse('2026-12-28T09:15:00+05:30') / 1000;
  const run = (spread) => {
    const ticks = [];
    const minutes = [];
    let v = 0;
    for (let m = 0; m < 30; m++) {
      let volume = 0;
      for (let s = 0; s < 60; s += 5) {
        const real = 10 + ((m * 7 + s) % 5);
        volume += real;
        v += real + (spread && s === 30 ? 5000 : 0);
        const p = 1000 + Math.sin(m + s / 60) * 3;
        ticks.push({ t: (open + m * 60 + s) * 1000, p, q: 4, v, bp: p - 0.1, bq: 10, ap: p + 0.1, aq: 10 });
      }
      // the first update after a start counts its own trade only
      minutes.push({ time: open + m * 60, open: 1000, high: 1004, low: 996, close: 1000, volume });
    }
    const data = { day: '2026-12-28', contract: { symbol: 'X26DECFUT.NFO', key: 'NSE_FO|1', expiry: '2026-12-29', lotSize: 1, tickSize: 0.1 }, step: 1, bars5: [], bars1: [], daily: [], minutes, ticks };
    return { data, p: prepareRun(data, open + 1800, { recordedOnly: true }) };
  };
  const clean = run(false);
  const dirty = run(true);
  const total = (p) => p.footprints.filter(Boolean).map((f) => Math.round(f.total));
  assert.ok(total(dirty.p)[1] > 5 * total(clean.p)[1]);
  // the footprint the strategy gets, by building it the same way
  const bars = dirty.p.bars;
  const series = volumeSteps(dirty.data.ticks);
  const fixed = buildTickFootprints(bars, { ...series, steps: withoutSpreadVolume(series.steps, dirty.data.minutes) }, 300, 1, false).filter(Boolean);
  // (the very first update counts its own trade only, so that minute has a little room)
  fixed.forEach((f, k) => assert.ok(Math.abs(f.total - total(clean.p)[k]) <= 0.01 * f.total, `candle ${k}: ${f.total}`));
  const deltas = clean.p.footprints.filter(Boolean).map((f) => f.delta);
  fixed.forEach((f, k) => assert.ok(Math.abs(f.delta - deltas[k]) < 0.1 * f.total, `candle ${k}: ${f.delta} vs ${deltas[k]}`));
  const d = arStrategyDefaults('Asia/Kolkata');
  const out = (x, cfg) => JSON.stringify(x.p.run({ ...d, ...cfg }));
  assert.equal(out(dirty, {}), out(dirty, { dropSpreadVolume: true }));
  const tape = (key) => {
    const p = prepareRun({ ...dirty.data, contract: { ...dirty.data.contract, key } }, open + 1800, { recordedOnly: true });
    return JSON.stringify(p.run(d)) === JSON.stringify(p.run({ ...d, dropSpreadVolume: false }));
  };
  assert.equal(tape('NSE_EQ|1'), true);
  assert.ok(sum(total(dirty.p)) > sum(total(clean.p)));
});

test('the review chart draws the volume the trade was taken on: cleaned only for a trade that used the repair', () => {
  const open = Date.parse('2026-12-28T09:15:00+05:30') / 1000;
  const ticks = [];
  const minutes = [];
  let v = 0;
  for (let m = 0; m < 20; m++) {
    for (let s = 0; s < 60; s += 5) {
      v += 10 + (s === 30 ? 5000 : 0);
      ticks.push({ t: (open + m * 60 + s) * 1000, p: 1000 + (s % 3), q: 4, v, bp: null, bq: null, ap: null, aq: null });
    }
    minutes.push({ time: open + m * 60, open: 1000, high: 1002, low: 1000, close: 1000, volume: 120 });
  }
  const data = { day: '2026-12-28', contract: { symbol: 'X26DECFUT.NFO', key: 'NSE_FO|1', expiry: '2026-12-29', lotSize: 1, tickSize: 0.1 }, step: 1, bars5: [], bars1: [], daily: [], minutes, ticks };
  const third = (cfg) => Math.round(sessionChart(data, cfg).footprints[2].total);
  assert.equal(third(), 25_600);
  assert.equal(third({}), 25_600);
  assert.equal(third({ dropSpreadVolume: false }), 25_600);
  assert.equal(third({ dropSpreadVolume: true }), 600);
});

// A recorded expiry session (not in git) through the live trader's own loop: each minute's candle comes late, with the
// first update after it, and every candle is decided once. It must book what one replay after the close takes.
const SESSION = new URL('../../../signal-engine/data/ticks/ar-sessions/2026-12-28_NSE_FO_58909_AXISBANK.json.gz', import.meta.url);
const PRESET = new URL('../../../signal-engine/data/ticks/ar-sessions/base-preset.json', import.meta.url);
test('live: with the repair the trader books the same trades as the replay', { skip: !existsSync(SESSION) || !existsSync(PRESET) }, async () => {
  const d = JSON.parse(gunzipSync(readFileSync(SESSION)).toString('utf8'));
  const cfg = { ...JSON.parse(readFileSync(PRESET, 'utf8')).cfg, dropSpreadVolume: false };
  const open = sessionOpen(d.day) * 1000;
  const end = sessionClose(d.day, d.contract.key) * 1000 + 60_000;
  let clock = open - 600_000;
  const trader = new Trader({
    mode: 'live', account: 'test', store: null, localDir: null, log: () => {}, evalEveryMs: 300_000, settleMs: 3000, heartbeatEveryMs: 1e15, saveEveryMs: 1e15,
    tickSource: 'feed', enabledWithoutStore: true, wallNow: () => clock, gammaSnapshot: async () => null, gammaEveryMs: 1e15,
    backfillMinutes: async () => d.minutes.filter((m) => (m.time + 80) * 1000 <= clock),
  });
  trader.control = { ...DEFAULT_CONTROL, _id: 'nifty', updatedAt: 0, enabled: true, lots: 1, lives: [{ name: 'repair', market: 'futures', cfg, appliedAt: 0 }] };
  await trader.init({ contract: d.contract, history: d, day: d.day, nowMs: clock, priorTicks: d.priorTicks, gamma: [] });
  trader.data.step = d.step;
  const candle = (b) => ({ interval: 'I1', open: b.open, high: b.high, low: b.low, close: b.close, vol: b.volume, ts: b.time * 1000 });
  const feed = ticksFeed(d.ticks, [], d.day);
  const minutes = [...d.minutes];
  const gamma = [...(d.gamma ?? [])].sort((a, b) => a.asOf - b.asOf);
  let k = 0;
  for (clock = open; clock <= end; clock += 1000) {
    for (; k < feed.length && feed[k].at <= clock; k += 1) {
      const ohlc = [];
      while (minutes.length && (minutes[0].time + 60) * 1000 + 1500 <= feed[k].at) ohlc.push(candle(minutes.shift()));
      trader.onMarket({ ...feed[k].m, ohlc }, feed[k].at);
    }
    while (gamma.length && gamma[0].asOf * 1000 <= clock) trader.data.gamma = [...trader.data.gamma, gamma.shift()];
    await trader.step(clock);
  }
  await trader.finish(end);
  assert.deepEqual(checkSession(d, trader.cfg, trader.trades(), new Set(), trader.bookFromS), { compared: 2, mismatches: [], missing: [], extra: [] });
});
