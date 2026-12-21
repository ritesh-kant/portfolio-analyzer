import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AR_STRATEGY_DEFAULTS, LEGACY_LOCATIONS, migrateLocations, runArStrategy, stampLocations } from './ar-strategy.ts';
import { CHART_ONLY_KEYS, untestedLive } from './ar-shared.ts';

// "Location within location" (2026-12-19): each level location can count only inside a Fib zone. Helpers as in
// ar-strategy.test.mjs.
const TZ = 'America/New_York';
const H = 3600;
const T0 = Date.parse('2026-11-02T00:00:00-05:00') / 1000;
const bar = (time, o, h, l, c, v = 100) => ({ time, open: o, high: h, low: l, close: c, volume: v });
/** Lead-in candles before T0 (see `segments`), so the hourly swings already show a trend when the scenario starts. */
const W = 30;

/**
 * Hourly candles moving in straight segments: [[price, candles to get there], …] from `start`, at T0. Before them
 * come W lead-in candles that set up the trend the scenario starts in (for a rally first: a peak, then a fall to
 * `start`, so the swings read lower low then higher low; mirrored for a fall), because the strategy takes no trade
 * while the 1h trend is unclear. Indexes in the scenario are therefore W + its own index.
 */
function segments(start, legs) {
  const d = Math.sign(legs[0][0] - start) || 1;
  const lead = [
    [start + 60 * d, W / 2],
    [start, W / 2],
  ];
  const out = [];
  let px = start + 30 * d;
  let t = T0 - W * H;
  for (const [to, n] of [...lead, ...legs]) {
    const step = (to - px) / n;
    for (let s = 0; s < n; s++) {
      const a = px;
      const b = px + step;
      out.push(bar(t, a, Math.max(a, b), Math.min(a, b), b));
      px = b;
      t += H;
    }
  }
  return out;
}

// Up trend (L50 → H120 → HL 80 → HH 200), a pull-back into the 80→200 leg's zone (115.4 … 93.7), then a rally to 205.
const UP = [
  [120, 10],
  [80, 10],
  [200, 10],
  [110, 10],
  [205, 5],
];
// Every hour of the day is "his window", and nothing is closed at a time of day, so the test is about the rules.
// Sideways only warns here: the turn at the bottom of a 6-candle window reads as rotation, and these tests are about
// the other rules (the sideways block has its own test).
// They confirm from candles (the default is order flow since 2026-11-26; order flow has its own tests with footprints).
// These scenarios are built around swing legs, so they run the older `range: 'swing'` rule (the week range has its own tests).
/**
 * Confirmation always reads the footprint. Test paths have none, so by default each candle gets a one-row footprint
 * whose delta follows its colour (red: sellers, 40% of its volume; green: buyers), the way an estimate from 1-minute
 * bars mostly does. A test that passes `footprints` uses its own.
 */
const colourFootprints = (bars) =>
  bars.map((b) => {
    const v = b.volume ?? 100;
    const d = (b.close >= b.open ? 1 : -1) * 0.4 * v;
    // recorded ticks: only those confirm (base rule since 2026-11-30)
    return { poc: 0, levels: [{ price: b.close, bid: (v - d) / 2, ask: (v + d) / 2 }], delta: d, total: v, step: 1, source: 'ticks' };
  });
const runAr = (bars, opts) => runArStrategy(bars, { footprints: colourFootprints(bars), ...opts });
const ALL_DAY = { windowStart: 0, windowEnd: 1440, flatAt: 99999, envRule: 'efficiency', envWindow: 6, envWindow4h: 3, sideways: 'warn', range: 'swing' };
const tanuki = (asOf, { flip = 180, calls = [400], puts = [20] } = {}) => {
  const set = { flip, callWalls: [], putWalls: [], gammaWall: null, netGex: -1e9, tw: { calls, puts }, cT: null, pT: null, stacks: [] };
  return { asOf, symbol: 'NQ=F', spot: 150, scale: 1, convention: 'dealer_long_calls', days: 45, expiries: [], all: set, nearest: set };
};
const OLD_GAMMA = { gammaCounter: 'warn', gammaPlan: 0, gammaPositiveTarget: 'major' };
const runL = (bars, gamma, cfg = {}) =>
  runAr(bars, { timeZone: TZ, chartSecs: H, gamma, cfg: { ...ALL_DAY, entry: 'close', gamma: 'levels', gammaFresh: 1e7, breakeven: 0, trail: 'off', ...OLD_GAMMA, ...cfg } });
/** The nested model, with the Fib zone's value test off (these hourly fixtures overlap their own value area). */
const NEST = { locVersion: 2, fibZones: false, gammaInsideFib: true, requireOutsideValue: false };
// down from 200 to 100 (premium zone 170.50–188.60 for a short), then a rally: to 179 (HVL 180 inside the zone)
const INTO_PREMIUM = [[100, 12], [179, 8], [80, 12]];
const snaps = (flip) => [tanuki(T0 + 2 * H, { flip })];

test('defaults: the nested model is the default; settings saved before keep their old locations', () => {
  assert.equal(AR_STRATEGY_DEFAULTS.locVersion, 2);
  // the Fib zone is a location by itself again since 2026-12-21 (y11pylpC-5M 28:19), and the frame for the levels
  assert.equal(AR_STRATEGY_DEFAULTS.fibZones, true);
  assert.equal(AR_STRATEGY_DEFAULTS.requireOutsideValue, true);
  assert.equal(AR_STRATEGY_DEFAULTS.range, 'week', 'his most active range');
  assert.equal(migrateLocations({}).range, 'both');
  for (const k of ['gammaInsideFib', 'sessionInsideFib', 'valueMigrationInsideFib', 'valueStackInsideFib', 'ibInsideFib']) assert.equal(AR_STRATEGY_DEFAULTS[k], true, k);
  // a preset / chart setting / trader control saved before: no locVersion → every missing key takes its old value
  assert.deepEqual(migrateLocations({ minRR: 2 }), { minRR: 2, ...LEGACY_LOCATIONS });
  // …a key it did save wins
  assert.equal(migrateLocations({ fibZones: false }).fibZones, false);
  assert.equal(migrateLocations({ requireOutsideValue: true }).requireOutsideValue, true);
  // stamped settings pass unchanged; absent ones stay absent
  assert.deepEqual(migrateLocations({ locVersion: 2, minRR: 2 }), { locVersion: 2, minRR: 2 });
  assert.equal(migrateLocations(undefined), undefined);
});

test('stampLocations: an edit on old settings writes their old locations out, so nothing changes', () => {
  assert.deepEqual(stampLocations(undefined), { locVersion: 2 });
  assert.deepEqual(stampLocations({ minRR: 2 }), { minRR: 2, ...LEGACY_LOCATIONS, locVersion: 2 });
  assert.deepEqual(stampLocations({ locVersion: 2, fibZones: true }), { locVersion: 2, fibZones: true });
});

test('trader: the new keys are chart-only; a preset is "untested live" only where it leaves the old locations', () => {
  for (const k of ['gammaInsideFib', 'sessionInsideFib', 'valueMigrationInsideFib', 'valueStackInsideFib', 'ibInsideFib', 'locVersion']) assert.ok(CHART_ONLY_KEYS.includes(k), k);
  assert.deepEqual(untestedLive({ minRR: 2 }), []);
  assert.deepEqual(untestedLive(stampLocations({ minRR: 2 })), []);
  const fresh = untestedLive({ locVersion: 2 });
  for (const k of ['gammaInsideFib', 'sessionInsideFib', 'fibValue']) assert.ok(fresh.includes(k), `${k} in ${fresh}`);
  assert.ok(!fresh.includes('fibZones'), 'Fib zones traded, as the trader always has');
  assert.ok(!fresh.includes('locVersion'));
});

test('old settings trade exactly as before: no locVersion = Fib zones traded, every level on its own', () => {
  const bars = segments(200, INTO_PREMIUM);
  const legacy = runL(bars, snaps(140));
  const explicit = runL(bars, snaps(140), { locVersion: 2, ...LEGACY_LOCATIONS });
  assert.deepEqual(explicit.trades, legacy.trades);
  assert.deepEqual(explicit.skips, legacy.skips);
});

test('a level outside any Fib zone of its direction is marked once and not traded', () => {
  // HVL 140: under the premium zone 170.50–188.60, and the only discount zone was cancelled
  const bars = segments(200, [[100, 12], [139, 6], [80, 12]]);
  assert.equal(runL(bars, snaps(140)).trades.length, 1, 'on its own it is traded');
  const r = runL(bars, snaps(140), NEST);
  assert.equal(r.trades.length, 0);
  const marks = r.skips.filter((k) => /HVL 140\.00 .*not inside a premium Fib zone/.test(k.reason));
  assert.equal(marks.length, 1, JSON.stringify(r.skips));
  // switched off for gamma, the same level trades on its own again
  assert.equal(runL(bars, snaps(140), { ...NEST, gammaInsideFib: false }).trades.length, 1);
});

test('a level inside the premium zone is traded, aimed at the Fib leg end (his draw on liquidity)', () => {
  const bars = segments(200, INTO_PREMIUM);
  const alone = runL(bars, snaps(180)).trades;
  assert.equal(alone.length, 1);
  assert.equal(alone[0].target, 20, 'on its own: the next major gamma level (P1)');
  const [t] = runL(bars, snaps(180), NEST).trades;
  assert.equal(t.dir, 'short');
  assert.match(t.location, /HVL 180\.00/);
  assert.equal(t.insideFib, 'the swing premium zone 170.50–188.60');
  assert.ok(Math.abs(t.target - 100) < 1e-6, `target ${t.target}: the swing's low`);
});

test('the Fib zone closing past its 0.886 cancels the level setup inside it', () => {
  // HVL 187 just under the 0.886 (188.60); price reaches it, then a candle closes at 189.50, past the 0.886
  const bars = segments(200, [[100, 12], [186, 8], [189.5, 1], [80, 12]]);
  const r = runL(bars, snaps(187), NEST);
  assert.equal(r.trades.length, 0);
  assert.ok(r.skips.some((k) => /premium zone 170\.50–188\.60 is no longer live: the short at gamma level HVL 187\.00 .* is cancelled/.test(k.reason)), JSON.stringify(r.skips));
});
