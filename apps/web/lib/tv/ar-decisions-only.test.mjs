import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chopReader, chopReads, relativeVolume, relativeVolumeReader } from './ar.ts';
import { rangeValueAt, runArStrategy } from './ar-strategy.ts';

// `decisionsOnly` (a replay's run: no per-candle checklists) and the reads side-by-side runs share must not change a trade.

const NY = 'America/New_York';
const M5 = 300;
/** Round-the-clock 5-minute candles with an hour's break a day, as gold on Delta, over a made-up path with uneven volume. */
const market = (() => {
  const out = [];
  const start = Date.parse('2026-09-01T18:00:00-04:00') / 1000;
  for (let d = 0; d < 30; d++)
    for (let k = 0; k < 276; k++) {
      const n = out.length;
      const c = 1000 + 12 * Math.sin(n / 55) + 4 * Math.sin(n / 9) + 40 * Math.sin(n / 480) + 25 * Math.sin(n / 1900);
      const p = n ? out[n - 1].close : c;
      out.push({ time: start + d * 86400 + k * M5, open: p, high: Math.max(p, c) + 0.1, low: Math.min(p, c) - 0.1, close: c, volume: 60 + ((n * 7919) % 90) });
    }
  return out;
})();
const footprints = market.map((b) => {
  const d = (b.close >= b.open ? 1 : -1) * 40;
  return { poc: 0, levels: [{ price: b.close, bid: (100 - d) / 2, ask: (100 + d) / 2 }], delta: d, total: 100, step: 1, source: 'ticks' };
});
const ALL = { locVersion: 2, windowStart: 0, windowEnd: 1440, flatAt: 99999, parallelZones: true, fibZones: true, sessionLevels: 'on', weeklyLevels: 'developing', valueMigration: true, levelFailure: true, sessionInsideFib: false, weeklyInsideFib: false, requireStack: false, sessionRequireStack: false, weeklyRequireStack: false, entry: 'close', minRR: 0.1, range: 'both' };
const run = (cfg, more) => runArStrategy(market, { timeZone: NY, chartSecs: M5, footprints, cfg: { ...ALL, ...cfg }, ...more });

for (const [name, cfg] of [
  ['every refusal on', { minVolume: 0.7, chopRule: 'hour', mtfBias: 'block', sessionValueBias: 'block', fibTrendUsed: 'tag', sessionVwapSide: 'tag' }],
  ['nothing blocks', { minVolume: 0, chopRule: 'off', sideways: 'warn', gammaCounter: 'warn' }],
  ['the older trend rule', { envRule: 'efficiency', minVolume: 0.5 }],
  ['the day’s range', { chopRule: 'day', minVolume: 0.5, structTf: 7200 }],
  ['one location at a time', { parallelZones: false, minVolume: 0.7 }],
])
  test(`decisionsOnly: the same trades, refusals and ends, without checklists (${name})`, () => {
    const full = run(cfg);
    const { reads, ...rest } = run(cfg, { decisionsOnly: true });
    assert.equal(full.reads.length, market.length);
    assert.deepEqual(reads, []);
    assert.deepEqual(rest, { trades: full.trades, skips: full.skips, pending: full.pending, ends: full.ends });
    assert.ok(full.ends.some((e) => e.flipped) || full.trades.length, 'entries were decided');
  });

test('there are trades to compare', () => assert.ok(run({ minVolume: 0, chopRule: 'off', sideways: 'warn', gammaCounter: 'warn' }).trades.length > 5));

test('a volume or choppiness read asked for alone, in any order, is the one of the whole series', () => {
  const [vol, chop] = [relativeVolume(market, NY, M5), chopReads(market, NY, M5)];
  const [volAt, chopAt] = [relativeVolumeReader(market, NY, M5), chopReader(market, NY, M5)];
  for (const i of [8000, 12, 5000, 5000, 7999, 2000, market.length - 1]) {
    assert.deepEqual(volAt(i), vol[i]);
    assert.deepEqual(chopAt(i), chop[i]);
  }
  assert.ok(vol[8000] && chop[8000]);
  assert.equal(chopAt(market.length), null);
  assert.deepEqual(chopReads([], NY, M5), []);
});

test('a range’s value area read from what another run worked out is the one it would work out itself', () => {
  const leg = () => ({ from: { index: 100, price: market[100].low }, to: { index: 180, price: market[180].high }, dir: 'up', zoneNear: 990, zoneFar: 980, noun: 'week range', touchIndex: null, dead: null });
  const cfg = { valueRows: 30, requireOutsideValue: true };
  const seen = new Map();
  const first = leg();
  for (let i = 181; i < 700; i += 3) rangeValueAt(first, market, i, cfg, seen);
  const [shared, alone] = [leg(), leg()];
  // every other candle is one the first run never read, so `shared` has to catch its own profile up
  for (let i = 181; i < 900; i += 2) {
    rangeValueAt(shared, market, i, cfg, seen);
    rangeValueAt(alone, market, i, cfg);
    assert.deepEqual([shared.valueEdge, shared.insideValue, shared.touchEdge], [alone.valueEdge, alone.insideValue, alone.touchEdge], `candle ${i}`);
  }
});
