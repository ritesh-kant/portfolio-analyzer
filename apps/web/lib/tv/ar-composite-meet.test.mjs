import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tradeLevel } from './ar-location.ts';
import { traderPart, untestedLive } from './ar-shared.ts';
import { AR_STRATEGY_DEFAULTS, arStrategyDefaults, COMPOSITE_MEET, compositeMeetOf, compositeMeetsAt, migrateLocations, runArStrategy } from './ar-strategy.ts';
import { priorRegularValueAt, usSessionLevelsAt } from './marked-levels.ts';

// `compositeMeet` (A9EfGw52UvI 4:06–6:12, 12:40–13:49, his short of 2 Sep 2026): the composite's value-area low beside the
// prior regular session's value-area high, traded as one zone. How near "right next to each other" is, is OURS.
const TZ = 'Asia/Kolkata';
const comp = (vah, poc, val) => [{ name: 'cVAH', price: vah }, { name: 'cPOC', price: poc }, { name: 'cVAL', price: val }];

test('off by default, for old presets and for stray values; the live trader never gets it by itself', () => {
  assert.equal(AR_STRATEGY_DEFAULTS.compositeMeet, 0);
  assert.equal(arStrategyDefaults(TZ).compositeMeet, 0);
  assert.equal(compositeMeetOf({}), 0);
  for (const v of [undefined, null, true, 'on', '0.25', NaN, Infinity, -1, 0]) assert.equal(compositeMeetOf({ compositeMeet: v }), 0, String(v));
  assert.equal(compositeMeetOf({ compositeMeet: COMPOSITE_MEET }), 0.25);
  assert.equal('compositeMeet' in migrateLocations({ fibZones: true }), false);
  assert.equal('compositeMeet' in traderPart({ compositeMeet: 0.25, minRR: 2 }), false);
  assert.ok(untestedLive({ locVersion: 2, compositeLevels: true, compositeMeet: 0.25 }).includes('compositeMeet'));
});

test('his 2 September morning: composite low 29,177 and prior regular high 29,217 are one zone', () => {
  // the box he speaks; the composite's other values and the session's low from our hourly NQ bars
  const { meets, words } = compositeMeetsAt(comp(29866, 29567, 29177), { vah: 29217, val: 29057 }, COMPOSITE_MEET);
  assert.deepEqual(meets, [{ name: 'cVAL + pVAH', price: 29197, lo: 29177, hi: 29217 }]);
  assert.match(words, /cVAL \+ pVAH 29177\.00–29217\.00/);
});

test('too far apart, the POC, or no value area to compare with: no zone, and the line says why', () => {
  const far = compositeMeetsAt(comp(29866, 29567, 29150), { vah: 29217, val: 29057 }, COMPOSITE_MEET);
  assert.deepEqual(far.meets, []);
  assert.match(far.words, /nearest cVAL \+ pVAH, 67\.00 apart \(limit 40\.00, ours\)/);
  assert.deepEqual(compositeMeetsAt(comp(300, 200, 100), { vah: 201, val: 191 }, 1).meets, []);
  assert.deepEqual(compositeMeetsAt([], { vah: 201, val: 191 }, 1).meets, []);
  assert.deepEqual(compositeMeetsAt(comp(300, 200, 100), null, 1).meets, []);
  assert.deepEqual(compositeMeetsAt(comp(300, 200, 100), { vah: 300, val: 300 }, 1).meets, []);
});

/** 15-minute NSE-like sessions on weekdays from Mon 2 Nov 2026; a day is [lo, hi] or 25 closes. */
function sessions(days) {
  const bars = [];
  const starts = [];
  let day = Date.parse('2026-11-02T09:15:00+05:30') / 1000;
  for (const d of days) {
    while ([0, 6].includes(new Date(day * 1000).getUTCDay())) day += 86400;
    starts.push(bars.length);
    let prev = d[0];
    for (let k = 0; k < 25; k++) {
      const step = (d[1] - d[0]) / 5;
      const [open, close] = d.length === 2 ? [d[0] + step * (k % 5), d[0] + step * ((k % 5) + 1)] : [prev, d[k]];
      bars.push({ time: day + k * 900, open, high: Math.max(open, close), low: Math.min(open, close), close, volume: 100 });
      prev = close;
    }
    day += 86400;
  }
  return { bars, starts };
}
const footprintsOf = (bars) =>
  bars.map((b) => {
    const d = (b.close >= b.open ? 1 : -1) * 40;
    return { poc: 0, levels: [{ price: b.close, bid: (100 - d) / 2, ask: (100 + d) / 2 }], delta: d, total: 100, step: 1, source: 'ticks' };
  });
// a month at 100–110, then yesterday below it at 88–102: its value high lies just under the composite's value low
const MONTH = Array(15).fill([100, 110]);
const YESTERDAY = [88, 102];
// up from below into the zone, buyers fail, sellers push it out again
const PUSH = [84, 84, 85, 87, 90, 93, 96, 99, 97, 94, 91, 88, 86, ...Array(12).fill(84)];
const loose = { fibZones: false, gammaLocations: false, compositeInsideFib: false, compositeLevels: true, envRule: 'efficiency', sideways: 'warn', gammaCounter: 'warn', entry: 'close', minRR: 0.1, targetR: 0, windowStart: 0, windowEnd: 1440, allowWarnings: true, chopRule: 'hour', compress: 0, minVolume: 0 };
const run = (bars, cfg) => runArStrategy(bars, { timeZone: TZ, chartSecs: 900, footprints: footprintsOf(bars), cfg });
const textsOf = (r, from) => r.reads.filter((x) => x.index >= from).map((x) => x.checks.location.text);

test('buyers push up into the zone and fail: a short, named after both edges, aimed past them', () => {
  const { bars, starts } = sessions([...MONTH, YESTERDAY, PUSH]);
  const from = starts[16];
  const r = run(bars, { ...loose, compositeMeet: COMPOSITE_MEET });
  const texts = textsOf(r, from);
  assert.ok(texts.some((t) => /composite level cVAL \+ pVAH [\d.]+–[\d.]+ \(30-day composite edge meets the previous session's, \d+ sessions/.test(t)), texts.join('\n'));
  const mine = r.trades.filter((t) => t.entryIndex >= from);
  assert.ok(mine.length >= 1, JSON.stringify(r.skips.slice(-6)));
  assert.equal(mine[0].source, 'composite');
  assert.equal(mine[0].dir, 'short');
  const at = tradeLevel(mine[0]);
  assert.equal(at.name, 'cVAL + pVAH');
  assert.ok(at.to > at.price);
  assert.ok(mine[0].target < at.price, 'neither edge of the zone is the target');
});

test('edges that do not meet give no composite location at all, and the line says how far apart they are', () => {
  // yesterday traded at 60–70, nowhere near the composite
  const { bars, starts } = sessions([...MONTH, [60, 70], PUSH]);
  const alone = textsOf(run(bars, loose), starts[16]);
  assert.ok(alone.some((t) => /composite level cVAL \d/.test(t)));
  const r = run(bars, { ...loose, compositeMeet: COMPOSITE_MEET });
  const texts = textsOf(r, starts[16]);
  assert.ok(texts.every((t) => !/composite level c/.test(t)), texts[8]);
  assert.ok(texts.every((t) => /no edge meets the previous session’s: nearest cVAL \+ pVAH/.test(t)), texts[8]);
  assert.equal(r.trades.filter((t) => t.source === 'composite' && t.entryIndex >= starts[16]).length, 0);
});

test('no look-ahead: the zone is the same whatever today does after the open', () => {
  const zone = (day) => {
    const { bars, starts } = sessions([...MONTH, YESTERDAY, day]);
    return /meets the previous session’s value edge: (.+?)(?: ·|$)/.exec(textsOf(run(bars, { ...loose, compositeMeet: COMPOSITE_MEET }), starts[16])[0])?.[1];
  };
  assert.ok(zone(PUSH));
  assert.equal(zone(PUSH), zone([84, ...Array(24).fill(200)]));
});

test('absent, 0, a stray value, or on without `compositeLevels`: identical trades, skips, reads and ends', () => {
  const { bars } = sessions([...MONTH, YESTERDAY, PUSH]);
  const same = (a, b) => {
    for (const k of ['trades', 'skips', 'reads', 'ends']) assert.deepEqual(a[k], b[k]);
  };
  for (const base of [loose, { ...loose, compositePoc: true, compositeRequireOutside: true }, { ...loose, sessionLevels: 'on', sessionInsideFib: false, parallelZones: true }]) {
    const without = run(bars, base);
    for (const v of [0, undefined, 'on', true, NaN]) same(run(bars, { ...base, compositeMeet: v }), without);
    assert.notDeepEqual(run(bars, { ...base, compositeMeet: COMPOSITE_MEET }).reads, without.reads);
  }
  const off = { ...loose, compositeLevels: false, sessionLevels: 'on', sessionInsideFib: false };
  same(run(bars, { ...off, compositeMeet: COMPOSITE_MEET }), run(bars, off));
});

test('NQ: the previous session is the regular one, 09:30 to 16:00, not the 23-hour day', () => {
  const NY = 'America/New_York';
  const bars = [];
  // two days from Sunday 18:00: the night at 100–110, the regular session at 200–210
  for (let d = 0; d < 2; d++)
    for (let k = 0; k < 46; k++) {
      const time = Date.parse('2026-11-08T18:00:00-05:00') / 1000 + d * 86400 + k * 1800;
      const day = k >= 31 && k < 44;
      bars.push({ time, open: day ? 200 : 100, high: day ? 210 : 110, low: day ? 200 : 100, close: day ? 210 : 110, volume: 100 });
    }
  const window = { start: 570, end: 960 };
  const open = 46 + 31;
  const v = priorRegularValueAt(bars, null, 1800, NY, window, open, 30);
  assert.ok(v && v.val >= 200 && v.vah <= 210, JSON.stringify(v));
  const l = usSessionLevelsAt(bars, null, 1800, NY, [], window, open, 30);
  assert.equal(v.vah, l.find((x) => x.name === 'rVAH').price);
  assert.equal(priorRegularValueAt(bars, null, 1800, NY, window, 20, 30), null);
});
