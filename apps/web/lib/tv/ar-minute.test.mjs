import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveCfg } from '../../ar-trader/core.ts';
import { minuteFlow, minuteRead } from './ar-minute.ts';
import { traderPart, untestedLive } from './ar-shared.ts';
import { AR_STRATEGY_DEFAULTS, runArStrategy, valueStackAt } from './ar-strategy.ts';
import { buildTickFootprints } from './tick-footprint.ts';

const T0 = Date.parse('2026-12-21T09:15:00+05:30') / 1000;
/** Quiet minutes with a range of 1 (so ATR 14 = 1), then `rows` = [open, high, low, close, delta]. */
function flow(rows) {
  const all = [...Array.from({ length: 20 }, () => [100, 100.5, 99.5, 100, 0]), ...rows];
  const bars = all.map(([open, high, low, close, d], k) => ({ time: T0 + k * 60, open, high, low, close, volume: Math.abs(d) + 10 }));
  const tape = all.flatMap(([, , , close, d], k) => (d ? [{ t: (T0 + k * 60 + 30) * 1000, p: close, from: close, vol: Math.abs(d), q: Math.abs(d), side: d > 0 ? 'buy' : 'sell' }] : []));
  return minuteFlow(bars, tape);
}
const O = { move: 0.5, share: 0.25 };
const short = (rows, fresh = 20) => minuteRead(flow(rows), 20, 20 + rows.length - 1, fresh, 'short', O);
/** Buyers push into 102 and get nowhere; the next minutes are the sellers'. */
const PUSH = [101, 102, 100.8, 101.2, 400];

test('short: buyers get no result, then a later minute sells off past the push', () => {
  const r = short([PUSH, [101.2, 101.4, 100, 100.2, -200]]);
  assert.equal(r.state, 'confirmed');
  assert.deepEqual([r.ext, r.flip, r.push, r.shift, r.level], [20, 21, 400, 200, 100.8]);
});

test('the long is the mirror', () => {
  const m = [[99, 99.2, 98, 98.8, -400], [98.8, 100, 98.6, 99.8, 200]];
  const r = minuteRead(flow(m), 20, 21, 20, 'long', O);
  assert.deepEqual([r.state, r.flip, r.level], ['confirmed', 21, 99.2]);
});

test('no trade: the push itself, a push that moves price, no push, weak selling, selling with no result', () => {
  assert.equal(short([PUSH]).state, 'pushing');
  assert.equal(short([[100, 103, 100, 102.9, 400], [102.9, 102.9, 99, 99.5, -300]]).state, 'rewarded');
  assert.equal(short([[101, 102, 100.8, 101.2, -50], [101.2, 101.4, 100, 100.2, -200]]).state, 'no push');
  assert.equal(short([PUSH, [101.2, 101.4, 100, 100.2, -99]]).state, 'no shift');
  assert.equal(short([PUSH, [101.2, 101.4, 100.9, 101, -200]]).state, 'no result');
});

test('the turn must still stand at the candle close, and a new high starts over', () => {
  const turn = [101.2, 101.4, 100, 100.2, -200];
  assert.equal(short([PUSH, turn, [100.2, 101.5, 100.2, 101.3, 20]]).state, 'undone');
  assert.equal(short([PUSH, turn, [100.2, 102.5, 100.2, 100.4, 300]]).state, 'pushing');
  // held to the close: the first turning minute is the one reported
  assert.equal(short([PUSH, turn, [100.2, 100.4, 99.8, 100, -20]]).flip, 21);
});

test('a turn in an earlier chart candle is not confirmed again later', () => {
  const r = short([PUSH, [101.2, 101.4, 100, 100.2, -200], [100.2, 100.7, 100.1, 100.6, 10]], 22);
  assert.notEqual(r.state, 'confirmed');
});

test('no look-ahead: later minutes and ticks never change a read', () => {
  const rows = [PUSH, [101.2, 101.4, 100, 100.2, -200], [100.2, 109, 90, 108, 9999]];
  assert.deepEqual(minuteRead(flow(rows), 20, 21, 20, 'short', O), minuteRead(flow(rows.slice(0, 2)), 20, 21, 20, 'short', O));
});

test('a minute is split into buying and selling exactly as the footprint splits it', () => {
  const bars = [{ time: T0, open: 100, high: 101, low: 99, close: 100, volume: 60 }, { time: T0 + 60, open: 100, high: 101, low: 99, close: 100, volume: 45 }];
  const steps = [
    { t: T0 * 1000, p: 100, from: 100, vol: 10, q: 10, side: null, quote: false },
    { t: T0 * 1000 + 9000, p: 100.5, from: 100, vol: 30, q: 5, side: 'sell', quote: true },
    { t: T0 * 1000 + 59999, p: 100.5, from: 100.5, vol: 20, q: 8, side: 'sell', quote: true },
    { t: T0 * 1000 + 60000, p: 99.5, from: 100.5, vol: 45, q: 15, side: 'buy', quote: true },
  ];
  const fps = buildTickFootprints(bars, { steps, segments: [[T0 * 1000, T0 * 1000 + 120000]] }, 60, 0.05);
  const f = minuteFlow(bars, steps);
  fps.forEach((x, k) => {
    assert.ok(Math.abs(x.delta - f.delta[k]) < 1e-9);
    assert.equal(x.total, f.total[k]);
  });
});

// ── in the strategy ──
const TZ = 'Asia/Kolkata';
/** Six flat sessions whose value-area highs stack, then a session opening at that box: a long location from its first candle. */
function run(cfg, { ticks = true, tape = true } = {}) {
  const day = (n) => T0 - (7 - n) * 86400;
  const bars = [];
  const starts = [];
  const closes = [...Array.from({ length: 20 }, (_, k) => [60 + k, 70 + k]), [150, 170], [100, 110], [100, 110], [101, 111], [112, 112]];
  closes.forEach(([lo, hi], d) => {
    starts.push(bars.length);
    for (let k = 0; k < 25; k++) {
      const p = lo === hi ? lo : lo + ((hi - lo) * (k % 5)) / 4;
      bars.push({ time: day(d - 17) + k * 900, open: p, high: p + 0.5, low: p - 0.5, close: p, volume: 100 });
    }
  });
  const ss = starts.at(-1);
  const { lo } = valueStackAt(bars, null, 900, starts.slice(0, -1), ss, 30).ceiling;
  // the opening 15-minute candle: sellers push to the low in minute 3 and get nowhere, buyers take it back in minute 5
  const t = bars[ss].time;
  const m = (k, open, high, low, close) => ({ time: t + k * 60, open, high, low, close, volume: 100 });
  const minutes = [m(0, lo + 0.4, lo + 0.5, lo + 0.2, lo + 0.3), m(1, lo + 0.3, lo + 0.4, lo + 0.1, lo + 0.2), m(2, lo + 0.2, lo + 0.3, lo - 0.6, lo + 0.1), m(3, lo + 0.1, lo + 0.2, lo - 0.1, lo + 0.1), m(4, lo + 0.1, lo + 0.9, lo + 0.1, lo + 0.8)];
  const before = Array.from({ length: 20 }, (_, k) => ({ time: t - 86400 + k * 60, open: 111, high: 111.5, low: 110.5, close: 111, volume: 5 }));
  const steps = [[2, lo, 80, 'sell'], [4, lo + 0.8, 60, 'buy']].map(([k, p, vol, side]) => ({ t: (t + k * 60 + 20) * 1000, p, from: p, vol, q: vol, side }));
  bars[ss] = { ...bars[ss], open: lo + 0.4, high: lo + 0.9, low: lo - 0.6, close: lo + 0.8 };
  for (let k = 1; k < 25; k++) {
    const p = lo + 0.8 + (k - 1) * 0.5;
    bars[ss + k] = { ...bars[ss + k], open: p, low: p - 0.05, high: p + 0.55, close: p + 0.5 };
  }
  const footprints = bars.map((b, i) => ({ poc: 0, levels: [{ price: b.close, bid: 50, ask: 50 }], delta: i === ss ? -20 : i > ss ? 60 : 0, total: 100, step: 0.05, ...(ticks ? { source: 'ticks' } : {}) }));
  const r = runArStrategy(bars, {
    timeZone: TZ, chartSecs: 900, footprints, minutes: [...before, ...minutes], ...(tape ? { tape: steps } : {}),
    cfg: { locVersion: 2, fibZones: false, gammaLocations: false, valueStack: true, valueStackInsideFib: false, envRule: 'efficiency', sideways: 'warn', entry: 'close', minRR: 0, footprint: 'estimates', ...cfg },
  });
  return { r, ss, lo };
}

test('strategy: push and turn inside one chart candle confirm at its close; the 5-minute rules cannot', () => {
  const { r, ss, lo } = run({ flowRule: 'minute' });
  const t = r.trades[0];
  assert.ok(t, JSON.stringify([r.skips.slice(-2), r.reads.find((x) => x.index === ss)?.checks]));
  assert.deepEqual([t.confirmIndex, t.dir, t.flow.source, t.flow.absorbIndex], [ss, 'long', 'ticks', ss]);
  assert.ok(Math.abs(t.entry - (lo + 0.8)) < 1e-9 && t.stop < lo - 0.6);
  assert.ok(t.flow.minute.close > lo);
  for (const flowRule of ['tree', 'range', 'range2']) assert.ok(!run({ flowRule }).r.trades.some((x) => x.confirmIndex === ss), flowRule);
});

test('strategy: recorded ticks only, never estimates or missing ones', () => {
  for (const o of [{ ticks: false }, { tape: false }]) {
    const { r, ss } = run({ flowRule: 'minute' }, o);
    assert.equal(r.trades.length, 0);
    assert.match(r.reads.find((x) => x.index === ss).checks.confirmation.text, /no recorded ticks by the minute/);
  }
});

test('backward compatible: off by default, other rules ignore the minutes, and it never reaches the trader by itself', () => {
  assert.equal(AR_STRATEGY_DEFAULTS.flowRule, 'tree');
  const pick = (x) => JSON.stringify([x.r.trades, x.r.skips, x.r.reads, x.r.ends]);
  for (const flowRule of ['tree', 'range', 'range2', 'video', 'ours']) assert.equal(pick(run({ flowRule })), pick(run({ flowRule }, { tape: false })), flowRule);
  assert.equal(resolveCfg({ flowRule: 'minute' }).flowRule, 'tree');
  assert.equal(traderPart({ flowRule: 'minute' }).flowRule, undefined);
  assert.ok(untestedLive({ flowRule: 'minute' }).includes('flowRule'));
});
