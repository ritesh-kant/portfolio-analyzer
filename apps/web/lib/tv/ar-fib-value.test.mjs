import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AR_STRATEGY_DEFAULTS, LEGACY_LOCATIONS, growRangeProfile, migrateLocations, rangeValueAt } from './ar-strategy.ts';
import { CHART_ONLY_KEYS, untestedLive } from './ar-shared.ts';
import { weekRanges } from './ar.ts';
import { buildProfile, valueAreaOf } from './volume-profile.ts';

// `fibValue` (2026-12-21): his Fib zone's value area is a fixed-range profile from the range's first swing "extended to
// the right" (4m4htKEe5jc 5:30), and his discount is the part of 0.705–0.886 below its VAL (PkzTQ2_0vpw 9:20).
const bar = (i, o, h, l, c, v = 100) => ({ time: 1_800_000_000 + i * 300, open: o, high: h, low: l, close: c, volume: v });

/** A seeded random walk, some candles with zero volume or no range. */
function walk(n, seed = 7) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const out = [];
  let px = 100;
  for (let i = 0; i < n; i++) {
    const o = px;
    const c = o + (rnd() - 0.5) * 4;
    const h = Math.max(o, c) + rnd() * 2 * (i % 11 === 0 ? 0 : 1);
    const l = Math.min(o, c) - rnd() * 2 * (i % 11 === 0 ? 0 : 1);
    out.push(bar(i, o, h, l, c, i % 13 === 0 ? 0 : Math.round(50 + rnd() * 500)));
    px = c;
  }
  return out;
}

test('the grown range profile equals buildProfile over the same candles, candle by candle', () => {
  const bars = walk(400);
  let p;
  for (let b = 5; b < bars.length; b++) {
    p = growRangeProfile(bars, 5, b, 30, p);
    const ref = buildProfile(bars, 5, b, 30);
    assert.equal(p.lo, ref.lo);
    assert.equal(p.step, ref.step);
    const sums = ref.rows.map((r) => r.up + r.down);
    p.vol.forEach((v, k) => assert.ok(Math.abs(v - sums[k]) < 1e-6 * Math.max(1, sums[k]), `row ${k} at ${b}`));
    const { vaLo, vaHi } = valueAreaOf(p.vol);
    assert.equal(p.lo + vaLo * p.step, ref.val);
    assert.ok(Math.abs(p.lo + (vaHi + 1) * p.step - ref.vah) < 1e-9);
  }
});

/** A discount (up) leg from a low at index 0 to a high at index 1, zone 0.705–0.886. */
const upLeg = (lo, hi) => ({
  from: { index: 0, price: lo, kind: 'L' },
  to: { index: 1, price: hi, kind: 'H' },
  dir: 'up',
  zoneNear: hi - 0.705 * (hi - lo),
  zoneFar: hi - 0.886 * (hi - lo),
  insideValue: null,
  touchIndex: null,
  dead: null,
});

// 0→100 in two candles, then a balance whose volume sits around `at`: its VAL is where it is
const withBalance = (at, n = 30) => [
  bar(0, 50, 50, 0, 0, 1),
  bar(1, 0, 100, 0, 100, 1),
  ...Array.from({ length: n }, (_, k) => bar(2 + k, at, at + 1, at - 1, at, 1000)),
];

test("his discount: the part of the zone below the range's VAL is reached at the VAL, not the 0.705", () => {
  // zone 29.5–11.4; the balance at 22 puts the range's VAL about 21: part of the zone is below value
  const bars = withBalance(22);
  const leg = upLeg(0, 100);
  rangeValueAt(leg, bars, bars.length, { valueRows: 30, requireOutsideValue: true });
  assert.ok(leg.valueEdge < leg.zoneNear && leg.valueEdge > leg.zoneFar, `VAL ${leg.valueEdge}`);
  assert.equal(leg.insideValue, false);
  assert.equal(leg.touchEdge, leg.valueEdge);
  // value only warns: reached at the 0.705, flagged as overlapping value
  const warn = upLeg(0, 100);
  rangeValueAt(warn, bars, bars.length, { valueRows: 30, requireOutsideValue: false });
  assert.equal(warn.touchEdge, undefined);
  assert.equal(warn.insideValue, true);
});

test('a zone wholly below the range VAL is reached at its 0.705; one wholly inside value is not his discount', () => {
  const high = upLeg(0, 100);
  const hb = withBalance(80);
  rangeValueAt(high, hb, hb.length, { valueRows: 30, requireOutsideValue: true });
  assert.ok(high.valueEdge >= high.zoneNear);
  assert.equal(high.insideValue, false);
  assert.equal(high.touchEdge, undefined);
  const low = upLeg(0, 100);
  const lb = withBalance(8);
  rangeValueAt(low, lb, lb.length, { valueRows: 30, requireOutsideValue: true });
  assert.ok(low.valueEdge <= low.zoneFar);
  assert.equal(low.insideValue, true);
});

test('the profile reaches to the candle before now, and stops growing at the touch', () => {
  const bars = withBalance(80, 10).concat(withBalance(22, 40).slice(2).map((b, k) => ({ ...b, time: b.time + 12 * 300 + k })));
  const leg = upLeg(0, 100);
  rangeValueAt(leg, bars, 12, { valueRows: 30, requireOutsideValue: true });
  const early = leg.valueEdge;
  assert.equal(leg.rangeProfile.b, 11);
  leg.touchIndex = 12;
  rangeValueAt(leg, bars, bars.length, { valueRows: 30, requireOutsideValue: true });
  assert.equal(leg.valueEdge, early);
  leg.touchIndex = null;
  rangeValueAt(leg, bars, bars.length, { valueRows: 30, requireOutsideValue: true });
  assert.ok(leg.valueEdge < early, 'the later balance lower down pulls the VAL down');
});

test("defaults: his range profile; settings saved before keep the leg's own; chart-only for the trader", () => {
  assert.equal(AR_STRATEGY_DEFAULTS.fibValue, 'range');
  assert.equal(LEGACY_LOCATIONS.fibValue, 'leg');
  assert.equal(migrateLocations({}).fibValue, 'leg');
  assert.equal(migrateLocations({ locVersion: 2 }).fibValue, undefined);
  assert.ok(CHART_ONLY_KEYS.includes('fibValue'));
  assert.ok(untestedLive({ locVersion: 2 }).includes('fibValue'));
  assert.ok(!untestedLive({}).includes('fibValue'));
});

test('the week range keeps the swing it came from when the window cuts through the move behind it', () => {
  // hourly: up to a swing high of 200 at candle 48, down a slope to 100, then flat
  const H = 3600;
  const t0 = Date.parse('2026-10-01T00:00:00Z') / 1000;
  const px = (i) => (i <= 48 ? 152 + i : i <= 98 ? 200 - 2 * (i - 48) : 100 + (i % 5));
  const bars = Array.from({ length: 48 + 7 * 24 + 40 }, (_, i) => ({ time: t0 + i * H, open: px(i), high: px(i) + 0.5, low: px(i) - 0.5, close: px(i), volume: 100 }));
  const last = bars.length - 1;
  const cut = weekRanges(bars, 7).at(-1);
  const kept = weekRanges(bars, 7, true).at(-1);
  assert.ok(cut.from > 48 && bars[cut.from].high < 200, 'the plain window starts part way down the slope');
  assert.deepEqual([kept.from, kept.down], [48, true]);
  // while the swing is inside the window both agree, and neither looks ahead
  assert.deepEqual(weekRanges(bars, 7, true)[48 + 7 * 24 - 1], weekRanges(bars, 7)[48 + 7 * 24 - 1]);
  for (const i of [200, 230, last]) assert.deepEqual(weekRanges(bars.slice(0, i + 1), 7, true)[i], weekRanges(bars, 7, true)[i]);
  // a slope longer than twice the window is not followed for ever
  const long = Array.from({ length: 30 * 24 }, (_, i) => ({ time: t0 + i * H, open: 1000 - i, high: 1000.5 - i, low: 999.5 - i, close: 1000 - i, volume: 100 }));
  const r = weekRanges(long, 7, true).at(-1);
  assert.ok(long.at(-1).time - long[r.from].time <= 14 * 86400);
});

test('range anchor: his swing by default, the plain window for settings saved before and for the trader', () => {
  assert.equal(AR_STRATEGY_DEFAULTS.rangeAnchor, 'swing');
  assert.equal(migrateLocations({}).rangeAnchor, 'window');
  assert.equal(migrateLocations({ locVersion: 2 }).rangeAnchor, undefined);
  assert.ok(CHART_ONLY_KEYS.includes('rangeAnchor'));
  assert.ok(untestedLive({ locVersion: 2 }).includes('rangeAnchor'));
});
