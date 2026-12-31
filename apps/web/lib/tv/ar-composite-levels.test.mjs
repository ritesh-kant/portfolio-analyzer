import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AR_STRATEGY_DEFAULTS, arStrategyDefaults, COMPOSITE_MIN_SESSIONS, compositeLevelsAt, fillRatioOf, insideFibOf, LEGACY_LOCATIONS, migrateLocations, runArStrategy, valueBiasOf, valueFlipOf } from './ar-strategy.ts';
import { CHART_ONLY_KEYS, traderPart, untestedLive } from './ar-shared.ts';

// `compositeLevels` (WEHgjZhg5bI 20:28–21:15: "the composite of the past 30 days" among the finer levels inside premium;
// GfyeI6OozqA 13:58–14:13: the composite value-area high as friction). Trading at one on its own is OURS; where
// it meets yesterday's value edge, as in his short of 2 Sep 2026, is `compositeMeet` (ar-composite-meet.test.mjs). Off by
// default, so a saved preset (or the trader's control doc) trades exactly as before.

const TZ = 'Asia/Kolkata';
const KEYS = ['compositeLevels', 'compositePoc', 'compositeRequireOutside', 'compositeRequireStack', 'compositeFillRatio', 'compositeInsideFib'];

test('off by default on every market, POC off, inside the Fib zone; never carried to the live trader', () => {
  for (const d of [AR_STRATEGY_DEFAULTS, arStrategyDefaults(TZ), arStrategyDefaults('America/New_York')]) {
    assert.equal(d.compositeLevels, false);
    assert.equal(d.compositePoc, false);
    assert.equal(d.compositeRequireOutside, false);
    assert.equal(d.compositeRequireStack, false);
    assert.equal(d.compositeFillRatio, 0);
    assert.equal(d.compositeInsideFib, true);
  }
  // an old preset (no locVersion) is given none of the keys
  assert.deepEqual(Object.keys(migrateLocations({ fibZones: true })).filter((k) => k.startsWith('composite')), []);
  assert.deepEqual(Object.keys(LEGACY_LOCATIONS).filter((k) => k.startsWith('composite')), []);
  for (const k of KEYS) assert.ok(CHART_ONLY_KEYS.includes(k), k);
  assert.deepEqual(Object.keys(traderPart({ compositeLevels: true, compositePoc: true, minRR: 2 })).filter((k) => k.startsWith('composite')), []);
  assert.equal(untestedLive({ locVersion: 2 }).includes('compositeLevels'), false);
  assert.ok(untestedLive({ locVersion: 2, compositeLevels: true }).includes('compositeLevels'));
  assert.deepEqual(untestedLive({ minRR: 2 }), []);
});

test('its own fill ratio and Fib switch; the previous-session level’s settings do not leak in', () => {
  const d = { ...AR_STRATEGY_DEFAULTS, sessionFillRatio: 5, sessionValueBias: 'block', sessionValueFlip: true, sessionInsideFib: false };
  const leg = { noun: 'session level', cp: true };
  assert.equal(fillRatioOf(d, leg), d.stackRatio);
  assert.equal(fillRatioOf({ ...d, compositeFillRatio: 4 }, leg), 4);
  assert.equal(valueBiasOf(d, leg), 'off');
  assert.equal(valueFlipOf(d, leg), false);
  assert.equal(insideFibOf(d, leg), true);
  assert.equal(insideFibOf({ ...d, compositeInsideFib: false, sessionInsideFib: true }, leg), false);
});

/** 15-minute NSE-like sessions (09:15–15:30 IST, 25 candles) on weekdays from Mon 2 Nov 2026; a day is [lo, hi] or 25 closes. */
function sessions(days) {
  const bars = [];
  const starts = [];
  let day = Date.parse('2026-11-02T09:15:00+05:30') / 1000;
  for (const d of days) {
    while ([0, 6].includes(new Date(day * 1000).getUTCDay())) day += 86400;
    starts.push(bars.length);
    if (d.length === 2) {
      const [lo, hi] = d;
      for (let k = 0; k < 25; k++) {
        const p = lo + ((hi - lo) * (k % 5)) / 5;
        bars.push({ time: day + k * 900, open: p, high: p + (hi - lo) / 5, low: p, close: p + (hi - lo) / 5, volume: 100 });
      }
    } else {
      let prev = d[0];
      d.forEach((c, k) => {
        bars.push({ time: day + k * 900, open: prev, high: Math.max(prev, c), low: Math.min(prev, c), close: c, volume: 100 });
        prev = c;
      });
    }
    day += 86400;
  }
  return { bars, starts };
}
const read = ({ bars, starts }, k, rows = 200) => compositeLevelsAt(bars, null, 900, starts.slice(0, k), starts[k], rows);
const price = (c, name) => c.levels.find((l) => l.name === name)?.price;

test('the composite holds the finished sessions of the last 30 calendar days and nothing older', () => {
  // six weeks: the first at 500–510, then 25 sessions at 100–110; seen from Mon 14 Dec (index 30) the 30 days start on 14 Nov
  const s = sessions([...Array(5).fill([500, 510]), ...Array(26).fill([100, 110])]);
  const c = read(s, 30);
  assert.equal(c.sessions, 20); // 16 Nov … 11 Dec
  assert.equal(c.covers, true);
  assert.equal(c.label, '20 sessions');
  assert.deepEqual(c.levels.map((l) => l.name), ['cVAH', 'cPOC', 'cVAL']);
  assert.ok(c.levels.every((l) => l.price >= 100 && l.price <= 110), JSON.stringify(c.levels));
  assert.ok(price(c, 'cVAH') > price(c, 'cVAL'));
});

test('no look-ahead: today’s candles, and everything after, change nothing', () => {
  const s = sessions([...Array(24).fill([100, 110]), [100, 110], [300, 310]]);
  const ss = s.starts[24];
  const before = read(s, 24);
  const moved = s.bars.map((b, i) => (i >= ss ? { ...b, open: b.open + 500, high: b.high + 500, low: b.low + 500, close: b.close + 500, volume: 1e6 } : b));
  assert.deepEqual(read({ bars: moved, starts: s.starts }, 24), before);
  // with the later candles missing altogether (bar ss only, for its time)
  assert.deepEqual(read({ bars: s.bars.slice(0, ss + 1), starts: s.starts }, 24), before);
});

test('short history: the count is stated, and under the minimum there are no levels', () => {
  const s = sessions(Array(14).fill([100, 110]));
  const some = read(s, 12);
  assert.equal(some.sessions, 12);
  assert.equal(some.covers, false);
  assert.match(some.label, /^12 sessions: the chart's history is shorter than 30 days$/);
  assert.equal(some.levels.length, 3);
  const few = read(s, COMPOSITE_MIN_SESSIONS - 1);
  assert.equal(few.sessions, COMPOSITE_MIN_SESSIONS - 1);
  assert.deepEqual(few.levels, []);
  assert.equal(read(s, COMPOSITE_MIN_SESSIONS).levels.length, 3);
});

test('NQ: overnight and regular hours are one profile, and the 09:30 read adds the overnight before it only', () => {
  const bars = [];
  const starts = [];
  // hourly 18:00–17:00 ET sessions, Sunday to Thursday evenings; the last one trades at 300
  for (let d = 0; d < 13; d++) {
    const t0 = Date.parse('2026-11-08T18:00:00-05:00') / 1000 + (d + Math.floor(d / 5) * 2) * 86400;
    starts.push(bars.length);
    const [lo, hi] = d === 12 ? [300, 310] : [100, 110];
    for (let k = 0; k < 23; k++) bars.push({ time: t0 + k * 3600, open: lo, high: hi, low: lo, close: hi, volume: d === 12 ? 5000 : 100 });
  }
  const at = (b, asOf) => compositeLevelsAt(b, null, 3600, starts.slice(0, 12), starts[12], 200, asOf);
  const evening = at(bars, starts[12]);
  assert.ok(evening.levels.every((l) => l.price <= 110));
  const open = starts[12] + 16;
  const morning = at(bars, open);
  assert.ok(price(morning, 'cPOC') >= 300, 'the overnight candles count at 09:30');
  assert.equal(morning.sessions, 12);
  const later = bars.map((b, i) => (i >= open ? { ...b, high: b.high + 500, low: b.low + 500 } : b));
  assert.deepEqual(at(later, open), morning);
});

const MONTH = Array(15).fill([100, 110]);
const only = { fibZones: false, gammaLocations: false, compositeInsideFib: false, compositeLevels: true };
/** The last session's reads, with only composite levels as a location source. */
const lastDay = (day, cfg = {}, days = MONTH) => {
  const { bars, starts } = sessions([...days, day]);
  const r = runArStrategy(bars, { timeZone: TZ, chartSecs: 900, cfg: { ...only, ...cfg } });
  const from = starts[starts.length - 1];
  return { r, from, texts: r.reads.filter((x) => x.index >= from).map((x) => x.checks.location.text) };
};

test('cVAH and cVAL are locations from either side, the POC only when asked; the line says how many sessions', () => {
  const above = lastDay([130, 140]).texts;
  assert.ok(above.some((t) => /^composite level cVAH [\d.]+ \(30-day composite, 15 sessions\): long if sellers fail there/.test(t)), above[3]);
  assert.ok(above.every((t) => /30-day composite \(15 sessions: the chart's history is shorter than 30 days\): value [\d.]+–[\d.]+, POC [\d.]+, price above it/.test(t)), above[3]);
  assert.ok(above.every((t) => !/PDH|PDL|pPOC|pVAH|pVAL|wVAH/.test(t)));
  assert.ok(lastDay([70, 80]).texts.some((t) => /composite level cVAL [\d.]+ .*short if buyers fail there/.test(t)));
  // a price inside the value area: the POC would be the nearest level, but he does not trade it
  const inside = Array(25).fill(103);
  assert.ok(lastDay(inside).texts.every((t) => !/cPOC/.test(t)));
  assert.ok(lastDay(inside, { compositePoc: true }).texts.some((t) => /cPOC/.test(t)));
  // off, or a stray value: not a word about it
  for (const v of [false, 'on', 1]) assert.ok(lastDay([130, 140], { compositeLevels: v }).texts.every((t) => !/composite|cVAH/.test(t)));
  // too little history: said, and no level
  const few = lastDay([130, 140], {}, Array(5).fill([100, 110])).texts;
  assert.ok(few.every((t) => /30-day composite not read: 5 sessions.*at least 10/.test(t) && !/cVAH/.test(t)), few[3]);
});

test('cancel: a close through the band ends the idea, and the funnel counts it as a composite end', () => {
  const day = [...Array(8).fill(135), 125, 118, ...Array(5).fill(108), ...Array(10).fill(80)];
  const { r, from, texts } = lastDay(day);
  assert.ok(texts.some((t) => /price reached cVAH .* from above \(long if sellers fail there\)/.test(t)));
  assert.ok(texts.some((t) => /price closed through cVAH .*long idea cancelled/.test(t)), texts.join('\n'));
  const ends = (r.ends ?? []).filter((e) => e.source === 'composite' && e.index >= from);
  assert.ok(ends.some((e) => !e.flipped && e.dir === 'long' && /cVAH/.test(e.where)), JSON.stringify(ends));
});

test('outside value reads the previous session, not the composite itself (which would refuse every setup)', () => {
  const day = [...Array(8).fill(135), 125, 118, ...Array(15).fill(108)];
  const refused = (t) => /overlaps the previous session’s value area/.test(t);
  // the day before traded at 100–110 too: its value area overlaps cVAH, so refused with the switch on only
  assert.equal(lastDay(day, { compositeRequireOutside: true }).texts.some(refused), true);
  assert.equal(lastDay(day).texts.some(refused), false);
  // the day before traded well above: cVAH is outside its value area, so the switch lets it through
  const high = lastDay(day, { compositeRequireOutside: true }, [...MONTH, [140, 150]]).texts;
  assert.equal(high.some(refused), false);
  assert.ok(high.some((t) => /price reached cVAH/.test(t)), high.join('\n'));
});

/** Tick footprints coloured by each candle: buyers on a green one, sellers on a red one. */
const footprintsOf = (bars) =>
  bars.map((b) => {
    const d = (b.close >= b.open ? 1 : -1) * 40;
    return { poc: 0, levels: [{ price: b.close, bid: (100 - d) / 2, ask: (100 + d) / 2 }], delta: d, total: 100, step: 1, source: 'ticks' };
  });

test('a trade on its own carries the source and aims at the nearer of the previous-session and composite levels', () => {
  // price falls onto cVAH from above, sellers fail, buyers close it up
  const day = [130, 130, 128, 124, 120, 116, 112, 109, 112, 116, 120, 124, 128, 130, ...Array(11).fill(131)];
  const { bars, starts } = sessions([...MONTH, day]);
  const loose = { ...only, envRule: 'efficiency', sideways: 'warn', gammaCounter: 'warn', entry: 'close', minRR: 0.1, targetR: 0, windowStart: 0, windowEnd: 1440, allowWarnings: true, chopRule: 'hour', compress: 0, minVolume: 0 };
  const r = runArStrategy(bars, { timeZone: TZ, chartSecs: 900, footprints: footprintsOf(bars), cfg: loose });
  const mine = r.trades.filter((t) => t.entryIndex >= starts[15]);
  assert.ok(mine.length >= 1, JSON.stringify(r.skips.slice(-6)));
  assert.equal(mine[0].source, 'composite');
  assert.equal(mine[0].dir, 'long');
  assert.match(mine[0].location, /cVAH/);
  // nothing of the composite or of yesterday lies above the entry, so today's high so far is the target
  assert.equal(mine[0].target, 130);
});

test('keys absent, off, and an old preset (no locVersion) give identical trades, skips, reads and funnel ends', () => {
  // the last day falls onto cVAH (and yesterday's levels), sellers fail there, buyers close it up: it trades
  const day = [130, 130, 128, 124, 120, 116, 112, 109, 112, 116, 120, 124, 128, 130, ...Array(11).fill(131)];
  const { bars } = sessions([...MONTH, day]);
  const cfg = { gammaLocations: false, sessionLevels: 'on', sessionInsideFib: false, envRule: 'efficiency', sideways: 'warn', gammaCounter: 'warn', entry: 'close', minRR: 0.1, windowStart: 0, windowEnd: 1440, compress: 0 };
  const run = (c) => runArStrategy(bars, { timeZone: TZ, chartSecs: 900, footprints: footprintsOf(bars), cfg: c });
  const same = (a, b) => {
    for (const k of ['trades', 'skips', 'reads', 'ends']) assert.deepEqual(a[k], b[k]);
  };
  for (const base of [{ ...cfg, locVersion: 2 }, cfg, { ...cfg, parallelZones: true, levelFailure: true }]) {
    const without = run(base);
    assert.ok(without.trades.length >= 1, 'the scenario must trade');
    same(run({ ...base, compositeLevels: false }), without);
    same(run({ ...base, compositeLevels: false, compositePoc: true, compositeRequireOutside: true, compositeRequireStack: true, compositeFillRatio: 4, compositeInsideFib: false }), without);
    same(run({ ...base, compositeLevels: 'on' }), without);
  }
  // and the switch does change something here, so the comparison means something
  assert.notDeepEqual(run({ ...cfg, compositeLevels: true, compositeInsideFib: false }).reads, run(cfg).reads);
});

test('side by side: every other location keeps its own trades, the composite only adds or overlaps', () => {
  const day = [130, 130, 128, 124, 120, 116, 112, 109, 112, 116, 120, 124, 128, 130, ...Array(11).fill(131)];
  const { bars } = sessions([...MONTH, day]);
  const cfg = { fibZones: false, gammaLocations: false, sessionLevels: 'on', sessionInsideFib: false, parallelZones: true, allowOverlap: true };
  const run = (c) => runArStrategy(bars, { timeZone: TZ, chartSecs: 900, footprints: footprintsOf(bars), cfg: { ...cfg, ...c } });
  const key = (t) => [t.source, t.entryIndex, t.entry, t.exit].join();
  const off = run({}).trades.map(key);
  const on = run({ compositeLevels: true, compositeInsideFib: false }).trades.filter((t) => t.source !== 'composite').map(key);
  assert.deepEqual(on, off);
});

test('side by side: the sessions behind the composite are on every location line, whichever location is shown', () => {
  const cfg = { fibZones: false, gammaLocations: false, sessionLevels: 'on', sessionInsideFib: false, parallelZones: true, compositeLevels: true };
  for (const [days, re] of [[MONTH, /30-day composite \(15 sessions: the chart's history is shorter than 30 days\)/], [Array(5).fill([100, 110]), /30-day composite not read: 5 sessions/]]) {
    const { bars, starts } = sessions([...days, [130, 140]]);
    const { reads } = runArStrategy(bars, { timeZone: TZ, chartSecs: 900, cfg });
    const texts = reads.filter((r) => r.index >= starts[days.length]).map((r) => r.checks.location.text);
    assert.ok(texts.length > 0 && texts.every((t) => re.test(t)), texts[2]);
  }
});
