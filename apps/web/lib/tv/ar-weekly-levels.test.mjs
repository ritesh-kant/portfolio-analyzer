import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AR_STRATEGY_DEFAULTS, arStrategyDefaults, fillRatioOf, insideFibOf, migrateLocations, runArStrategy, valueBiasOf, valueFlipOf, weeklyLevelsAt, weeklyMode } from './ar-strategy.ts';
import { CHART_ONLY_KEYS, traderPart, untestedLive } from './ar-shared.ts';

// `weeklyLevels` (WEHgjZhg5bI 19:45–21:30: the weekly VAH stacked in premium; KYzWjSurVqE 2:01–9:01: "the weekly volume
// profile … weekly value area high … the POC … weekly value area low … a developing profile … the profile for this
// week", his one level marked before the open). Off by default, so a saved preset (or the trader's control doc) trades
// exactly as before.

const TZ = 'Asia/Kolkata';
const KEYS = ['weeklyLevels', 'weeklyRequireOutside', 'weeklyRequireStack', 'weeklyFillRatio', 'weeklyInsideFib'];

test('weeklyLevels is off by default on every market; a preset without the key (or a stray value) reads as off', () => {
  assert.equal(AR_STRATEGY_DEFAULTS.weeklyLevels, 'off');
  assert.equal(arStrategyDefaults(TZ).weeklyLevels, 'off');
  assert.equal(arStrategyDefaults('America/New_York').weeklyLevels, 'off');
  assert.equal(AR_STRATEGY_DEFAULTS.weeklyRequireOutside, false);
  assert.equal(AR_STRATEGY_DEFAULTS.weeklyRequireStack, false);
  assert.equal(AR_STRATEGY_DEFAULTS.weeklyFillRatio, 0);
  assert.equal(weeklyMode({}), 'off');
  assert.equal(weeklyMode({ weeklyLevels: true }), 'off');
  assert.equal(weeklyMode({ weeklyLevels: 'junk' }), 'off');
  assert.equal(weeklyMode({ weeklyLevels: 'developing' }), 'developing');
  assert.equal(weeklyMode({ weeklyLevels: 'last' }), 'last');
  // an old preset (no locVersion) gets the old "every level on its own" for the nesting switch, nothing else
  const old = migrateLocations({ fibZones: true });
  assert.equal(old.weeklyInsideFib, false);
  assert.equal('weeklyLevels' in old, false);
  // chart only: never carried to the live trader by the chart's edits, "untested live" only once switched on
  for (const k of KEYS) assert.ok(CHART_ONLY_KEYS.includes(k), k);
  assert.deepEqual(Object.keys(traderPart({ weeklyLevels: 'developing', weeklyRequireStack: true, minRR: 2 })).filter((k) => k.startsWith('weekly')), []);
  assert.equal(untestedLive({ locVersion: 2 }).includes('weeklyLevels'), false);
  assert.ok(untestedLive({ locVersion: 2, weeklyLevels: 'last' }).includes('weeklyLevels'));
  assert.deepEqual(untestedLive({ minRR: 2 }), []);
});

test('its own fill ratio, outside-value and stack switches; no value bias or flip of its own', () => {
  const d = { ...AR_STRATEGY_DEFAULTS, sessionFillRatio: 5, sessionValueBias: 'block', sessionValueFlip: true };
  const leg = { noun: 'session level', wk: true };
  assert.equal(fillRatioOf(d, leg), d.stackRatio);
  assert.equal(fillRatioOf({ ...d, weeklyFillRatio: 4 }, leg), 4);
  const bare = { ...d };
  delete bare.weeklyFillRatio;
  assert.equal(fillRatioOf(bare, leg), d.stackRatio);
  // the previous-session level's settings do not leak into a weekly zone
  assert.equal(valueBiasOf(d, leg), 'off');
  assert.equal(valueFlipOf(d, leg), false);
  assert.equal(fillRatioOf(d, { noun: 'session level' }), 5);
  assert.equal(insideFibOf({ ...d, weeklyInsideFib: true, sessionInsideFib: false }, leg), true);
  assert.equal(insideFibOf({ ...d, weeklyInsideFib: false, sessionInsideFib: true }, leg), false);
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

// week 1 (2–6 Nov) builds value at 100–110; week 2 (9 Nov on) at 200–210
const WEEK1 = Array(5).fill([100, 110]);

test('weeklyLevelsAt: last finished week; the developing week from its finished sessions; Monday falls back', () => {
  const { bars, starts } = sessions([...WEEK1, [200, 210], [200, 210], [300, 310]]);
  // Wednesday of week 2 (index 7)
  const last = weeklyLevelsAt(bars, null, 900, TZ, starts.slice(0, 7), starts[7], 30, 'last');
  assert.equal(last.developing, false);
  assert.equal(last.sessions, 5);
  assert.deepEqual(last.levels.map((l) => l.name), ['wVAH', 'wPOC', 'wVAL']);
  assert.ok(last.levels.every((l) => l.price >= 100 && l.price <= 112), JSON.stringify(last.levels));
  assert.match(last.label, /^week of 11-02, 5 sessions$/);
  const dev = weeklyLevelsAt(bars, null, 900, TZ, starts.slice(0, 7), starts[7], 30, 'developing');
  assert.equal(dev.developing, true);
  assert.equal(dev.sessions, 2);
  assert.ok(dev.levels.every((l) => l.price >= 200 && l.price <= 212), JSON.stringify(dev.levels));
  assert.match(dev.label, /^developing week of 11-09, 2 sessions$/);
  // nothing from today's own candles
  const ss = starts[7];
  const moved = bars.map((b, i) => (i >= ss ? { ...b, high: b.high + 500, low: b.low + 500, open: b.open + 500, close: b.close + 500 } : b));
  assert.deepEqual(weeklyLevelsAt(moved, null, 900, TZ, starts.slice(0, 7), ss, 30, 'developing'), dev);
  // Monday of week 2: nothing finished this week yet, so the developing read is last week's
  const mon = weeklyLevelsAt(bars, null, 900, TZ, starts.slice(0, 5), starts[5], 30, 'developing');
  assert.equal(mon.developing, false);
  assert.deepEqual(mon.levels, last.levels);
  // a finished week needs three full sessions
  const short = sessions([[100, 110], [100, 110], ...Array(5).fill([200, 210]), [300, 310]]);
  assert.equal(weeklyLevelsAt(short.bars, null, 900, TZ, short.starts.slice(0, 2), short.starts[2], 30, 'last'), null);
});

/** The location lines of the last session, with only weekly levels as a location source. */
const lastDayLocations = (days, cfg = {}) => {
  const { bars, starts } = sessions(days);
  const { reads } = runArStrategy(bars, { timeZone: TZ, chartSecs: 900, cfg: { fibZones: false, gammaLocations: false, weeklyInsideFib: false, weeklyLevels: 'last', ...cfg } });
  return reads.filter((r) => r.index >= starts[starts.length - 1]).map((r) => r.checks.location.text);
};

test('the weekly VAH, POC and VAL are locations, named as weekly; nothing from the previous session is', () => {
  const texts = lastDayLocations([...WEEK1, [130, 140]]);
  assert.ok(texts.some((t) => /^weekly level wVAH [\d.]+ \(weekly value area, week of 11-02, 5 sessions\): long if sellers fail there/.test(t)), texts[3]);
  assert.ok(texts.every((t) => !/PDH|PDL|pPOC|pVAH|pVAL/.test(t)), texts[3]);
  // off: no weekly zone at all
  assert.ok(lastDayLocations([...WEEK1, [130, 140]], { weeklyLevels: 'off' }).every((t) => !/wVAH|wPOC|wVAL/.test(t)));
});

test('funnel: price reaching the weekly VAH from above and closing through it is an end, source weekly', () => {
  const day = [...Array(8).fill(135), 125, 118, ...Array(5).fill(111), ...Array(10).fill(80)];
  const { bars, starts } = sessions([...WEEK1, day]);
  const r = runArStrategy(bars, { timeZone: TZ, chartSecs: 900, cfg: { fibZones: false, gammaLocations: false, weeklyInsideFib: false, weeklyLevels: 'last' } });
  const ends = (r.ends ?? []).filter((e) => e.source === 'weekly' && e.index >= starts[5]);
  assert.ok(ends.length >= 1 && ends.some((e) => !e.flipped && e.dir === 'long' && /wVAH/.test(e.where)), JSON.stringify(ends));
});

test('keys absent, off, and an old preset (no locVersion) give identical trades, skips, reads and funnel ends', () => {
  // the hourly rally / pull-back / rally scenario of ar-strategy.test.mjs, with candle-coloured tick footprints
  const H = 3600;
  const T0 = Date.parse('2026-11-02T00:00:00-05:00') / 1000;
  const bars = [];
  let px = 80;
  let t = T0 - 30 * H;
  for (const [to, n] of [[110, 15], [50, 15], [120, 10], [80, 10], [200, 10], [110, 10], [205, 5]]) {
    const step = (to - px) / n;
    for (let s = 0; s < n; s++) {
      const a = px;
      const b = px + step;
      bars.push({ time: t, open: a, high: Math.max(a, b), low: Math.min(a, b), close: b, volume: 100 });
      px = b;
      t += H;
    }
  }
  const footprints = bars.map((b) => {
    const d = (b.close >= b.open ? 1 : -1) * 40;
    return { poc: 0, levels: [{ price: b.close, bid: (100 - d) / 2, ask: (100 + d) / 2 }], delta: d, total: 100, step: 1, source: 'ticks' };
  });
  const cfg = { windowStart: 0, windowEnd: 1440, flatAt: 99999, envRule: 'efficiency', envWindow: 6, envWindow4h: 3, sideways: 'warn', range: 'swing', entry: 'close' };
  const opts = (c) => ({ timeZone: 'America/New_York', chartSecs: H, footprints, cfg: c });
  const same = (a, b) => {
    assert.deepEqual(a.trades, b.trades);
    assert.deepEqual(a.skips, b.skips);
    assert.deepEqual(a.reads, b.reads);
    assert.deepEqual(a.ends, b.ends);
  };
  // today's model (locVersion 2) and an old preset (no locVersion: Fib zones traded, levels on their own)
  for (const base of [{ ...cfg, locVersion: 2, fibZones: true, requireOutsideValue: false }, cfg]) {
    const without = runArStrategy(bars, opts(base));
    assert.ok(without.trades.length >= 1, 'the scenario must trade');
    same(runArStrategy(bars, opts({ ...base, weeklyLevels: 'off' })), without);
    // the other weekly keys do nothing while the switch is off
    same(runArStrategy(bars, opts({ ...base, weeklyLevels: 'off', weeklyRequireOutside: true, weeklyRequireStack: true, weeklyFillRatio: 4, weeklyInsideFib: true })), without);
    // a stray value from a hand-edited control doc reads as off
    same(runArStrategy(bars, opts({ ...base, weeklyLevels: true })), without);
    // side by side with session levels: still the same as without the key
    const par = { ...base, parallelZones: true, sessionLevels: 'on' };
    same(runArStrategy(bars, opts({ ...par, weeklyLevels: 'off' })), runArStrategy(bars, opts(par)));
  }
});

/** NQ-like sessions: hourly candles 18:00–17:00 ET (23 of them), Sunday evening to Friday; one price band per session. */
function futures(firstEvening, bands) {
  const bars = [];
  const starts = [];
  bands.forEach(([lo, hi], d) => {
    const t0 = Date.parse(firstEvening) / 1000 + (d + Math.floor(d / 5) * 2) * 86400;
    starts.push(bars.length);
    for (let k = 0; k < 23; k++) bars.push({ time: t0 + k * 3600, open: lo, high: hi, low: lo, close: hi, volume: 100 });
  });
  return { bars, starts };
}

test('NQ: the week starts at Sunday evening, and the 09:30 read holds the overnight session (his 19 Nov chart)', () => {
  const NY = 'America/New_York';
  // Sun 8 Nov evening … Thu 12 Nov evening at 100–110, then Sun 15 Nov evening at 300–310, Mon evening 200–210, Tue evening 200–210
  const { bars, starts } = futures('2026-11-08T18:00:00-05:00', [...Array(5).fill([100, 110]), [300, 310], [200, 210], [200, 210]]);
  const read = (k, mode, asOf) => weeklyLevelsAt(bars, null, 3600, NY, starts.slice(0, k), starts[k], 100, mode, asOf);
  // Monday evening: Sunday's session is this week's first finished one, not last week's sixth
  const mon = read(6, 'developing');
  assert.equal(mon.developing, true);
  assert.equal(mon.sessions, 1);
  assert.match(mon.label, /^developing week of 11-16, 1 session$/);
  assert.ok(mon.levels.every((l) => l.price >= 300 && l.price <= 310));
  const last = read(6, 'last');
  assert.equal(last.sessions, 5);
  assert.ok(last.levels.every((l) => l.price >= 100 && l.price <= 110));
  // Sunday evening: the new week has nothing yet; at Monday 09:30 it has the overnight candles, and nothing after them
  assert.equal(read(5, 'developing').developing, false);
  const open = starts[5] + 16; // 10:00 ET
  const atOpen = read(5, 'developing', open);
  assert.equal(atOpen.developing, true);
  assert.equal(atOpen.to, open - 1);
  const later = bars.map((b, i) => (i >= open ? { ...b, high: b.high + 500, low: b.low + 500 } : b));
  assert.deepEqual(weeklyLevelsAt(later, null, 3600, NY, starts.slice(0, 5), starts[5], 100, 'developing', open), atOpen);
  // the last finished week does not move during the session
  assert.deepEqual(read(5, 'last', open), read(5, 'last'));
});

test('the opening candle that falls straight back to the weekly VAH has reached it (the level is marked before the open)', () => {
  // opens at 135, first candle closes on the level: before, no zone existed until price left the band again
  const day = [111, ...Array(24).fill(111)];
  const { bars, starts } = sessions([...WEEK1, day]);
  bars[starts[5]] = { ...bars[starts[5]], open: 135, high: 135, low: 108, close: 111 };
  const { reads } = runArStrategy(bars, { timeZone: TZ, chartSecs: 900, cfg: { fibZones: false, gammaLocations: false, weeklyInsideFib: false, weeklyLevels: 'last' } });
  const first = reads.find((r) => r.index === starts[5]);
  assert.match(first.checks.location.text, /price reached wVAH .* from above \(long if sellers fail there\)/);
});

test('a failed weekly level needs no Fib zone (his 19 Nov short was not in premium); one that holds still does', () => {
  // price falls from `top` to the weekly VAH (107), is held there for four candles, then closes through it.
  // From 135 the level lies in the discount zone; from 200 it lies outside any Fib zone, so its own touch does not count
  for (const top of [135, 200]) {
    const day = [...Array(8).fill(top), 125, 118, ...Array(4).fill(108), ...Array(11).fill(103)];
    const { bars, starts } = sessions([...WEEK1, day]);
    const run = (cfg) => runArStrategy(bars, { timeZone: TZ, chartSecs: 900, cfg: { locVersion: 2, fibZones: false, gammaLocations: false, weeklyLevels: 'last', weeklyInsideFib: true, ...cfg } });
    const at = (r, re) => r.reads.filter((x) => x.index >= starts[5] && x.checks.location.state === 'pass' && re.test(x.checks.location.text));
    const held = /price reached wVAH .* from above/;
    const failed = /wVAH .*short if buyers fail there/;
    assert.equal(at(run({}), held).length > 0, top === 135, `held, from ${top}`);
    assert.equal(at(run({}), failed).length, 0, `no failure zone with the switch off, from ${top}`);
    assert.ok(at(run({ levelFailure: true }), failed).length >= 1, `failed, from ${top}`);
  }
});
