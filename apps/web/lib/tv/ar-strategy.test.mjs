import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AR_STRATEGY_DEFAULTS, arStrategyDefaults, arSummary, bigTradesByCandle, fillRatioOf, makeFailureLeg, mergeZoneRuns, migrateLocations, runArStrategy, tradeClock } from './ar-strategy.ts';
import { wallZoneEdge } from './gamma-history.ts';
import { choppiness } from './ar.ts';
import { ema } from './indicators.ts';
import { COST_DEFAULTS, costPoints, tradeResults } from './strategy-tester.ts';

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

const run = (bars, cfg = {}) => runAr(bars, { timeZone: TZ, chartSecs: H, cfg: { ...ALL_DAY, ...cfg } });

test('long: trend up, pull-back into the discount zone, pressure flips → entry at the close, target hit', () => {
  const bars = segments(50, UP);
  const { trades, skips } = run(bars, { entry: 'close' });
  assert.equal(trades.length, 1, JSON.stringify(skips));
  const t = trades[0];
  assert.equal(t.dir, 'long');
  assert.equal(t.target, 200);
  assert.equal(t.outcome, 'target');
  assert.ok(t.entry > 110 && t.entry < 130, `entry ${t.entry}`);
  assert.ok(t.stop < 110, `stop ${t.stop} must sit under the low`);
  assert.ok(t.touchIndex < t.confirmIndex && t.confirmIndex <= t.entryIndex && t.entryIndex < t.exitIndex);
  assert.ok(Math.abs(t.r - (t.exit - t.entry) / (t.entry - t.stop)) < 1e-9);
  assert.ok(t.warnings.some((w) => w.startsWith('path:')), 'no Asia levels → a path warning, still traded');
  const s = arSummary(trades);
  assert.equal(s.trades, 1);
  assert.equal(s.wins, 1);
});

test('environment: an unclear 1h trend or a sideways market takes no trade', () => {
  // without the lead-in the swings never show a direction before the setup (one low, a higher high): unclear
  const bare = segments(50, UP).slice(W);
  const unclear = run(bare, { entry: 'close' });
  assert.equal(unclear.trades.length, 0);
  assert.ok(unclear.skips.some((x) => x.step === 'environment' && /1h trend unclear/.test(x.reason)), JSON.stringify(unclear.skips));
  // at the turn the last 6 hourly candles read sideways, the 4-hour ones trending: by default sideways needs both,
  // so it trades; 'either' (stricter) blocks it
  const both = run(segments(50, UP), { entry: 'close', sideways: 'block' });
  assert.equal(both.trades.length, 1);
  const okRead = both.reads[both.trades[0].confirmIndex].checks.environment;
  assert.equal(okRead.state, 'pass');
  assert.match(okRead.text, /^1h trend up; 1h sideways, 4h trending$/);
  const either = run(segments(50, UP), { entry: 'close', sideways: 'block', sidewaysWhen: 'either' });
  assert.equal(either.trades.length, 0);
  assert.ok(either.skips.some((x) => x.step === 'environment' && /1h sideways, 4h trending: sideways, no trade/.test(x.reason)));
  // since 2026-11-26 the default read is 4h structure; since 2026-11-30 sideways blocks there too (it warned before)
  assert.equal(AR_STRATEGY_DEFAULTS.envRule, 'structure');
  // and since the same day confirmation is his order flow, read by his words only
  assert.equal('confirm' in AR_STRATEGY_DEFAULTS, false, 'confirmation is always the footprint');
  assert.equal('candleRule' in AR_STRATEGY_DEFAULTS, false);
  assert.equal(AR_STRATEGY_DEFAULTS.flowRule, 'tree');
  assert.equal(AR_STRATEGY_DEFAULTS.sideways, 'block', 'no trade without a trend (2026-11-30)');
  assert.equal(AR_STRATEGY_DEFAULTS.entry, 'lvn', 'his entry: the confirmation candle\'s LVN (2026-11-30)');
  assert.equal(AR_STRATEGY_DEFAULTS.sidewaysWhen, 'both');
  assert.equal(AR_STRATEGY_DEFAULTS.trendRule, 'swings');
  // the older break-of-structure rule is still there to compare against
  assert.equal(run(segments(50, UP), { entry: 'close', trendRule: 'break' }).trades.length, 1);
});

test('checklist times are written on the chart\'s clock (displayTimeZone); the rules stay on the market\'s', () => {
  const bars = segments(50, UP);
  const ny = run(bars, { entry: 'close' });
  const ist = runAr(bars, { timeZone: TZ, displayTimeZone: 'Asia/Kolkata', chartSecs: H, cfg: { ...ALL_DAY, entry: 'close' } });
  // same trades: the clock only changes what is written (warnings quote the checklist and the location names its
  // swing's times, so leave them out)
  const strip = (ts) => ts.map(({ warnings, location, ...t }) => t);
  assert.deepEqual(strip(ist.trades), strip(ny.trades));
  const i = ny.trades[0].confirmIndex;
  const at = (r) => r.reads[i].checks.confirmation.text.match(/flipped [+−][\d,]+ at (\d\d):(\d\d)/);
  const [, h1, m1] = at(ny);
  const [, h2, m2] = at(ist);
  // November: New York is UTC−5, India UTC+5:30 → 10 h 30 min ahead
  assert.equal((((+h2 * 60 + +m2) - (+h1 * 60 + +m1)) % 1440 + 1440) % 1440, 630);
  const leg = (r) => r.reads[i].checks.location.detail ?? r.reads[i].checks.location.text;
  assert.notEqual(leg(ist), leg(ny));
  assert.match(leg(ist), /swing 80\.00 \(\d\d-\d\d \d\d:\d\d\) → 200\.00/);
});

test('short is the mirror image', () => {
  const bars = segments(250, UP.map(([p, n]) => [300 - p, n]));
  const { trades } = run(bars, { entry: 'close' });
  assert.equal(trades.length, 1);
  assert.equal(trades[0].dir, 'short');
  assert.equal(trades[0].target, 100);
  assert.equal(trades[0].outcome, 'target');
});

test('pull-back entry fills at the middle of the confirmation candle, or is skipped if price never returns', () => {
  // straight rally after confirmation: no pull-back
  const none = run(segments(50, UP), { entry: 'pullback', entryWait: 3 });
  assert.equal(none.trades.length, 0);
  assert.ok(none.skips.some((s) => s.step === 'entry' && /pull-back/.test(s.reason)));

  // same, but the candle after confirmation dips back
  const bars = segments(50, UP);
  const confirm = run(bars, { entry: 'close' }).trades[0].confirmIndex;
  const c = bars[confirm];
  const mid = (c.high + c.low) / 2;
  const next = bars[confirm + 1];
  bars[confirm + 1] = bar(next.time, next.open, next.high, mid - 1, next.close);
  const { trades } = run(bars, { entry: 'pullback', entryWait: 3 });
  assert.equal(trades.length, 1);
  assert.equal(trades[0].entryIndex, confirm + 1);
  assert.ok(Math.abs(trades[0].entry - mid) < 1e-9);
});

/** Minutes after midnight, New York, of a candle's start (the market clock of these tests). */
const nyMinute = (t) => {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(t * 1000));
  return Number(p.find((x) => x.type === 'hour').value) * 60 + Number(p.find((x) => x.type === 'minute').value);
};

test('flat time: a confirmation by the candle that closes at the flat time takes no trade (2026-12-05 fix)', () => {
  const bars = segments(50, UP);
  const confirm = run(bars, { entry: 'close' }).trades[0].confirmIndex;
  const closes = nyMinute(bars[confirm].time) + 60;
  const { trades, skips, reads } = run(bars, { entry: 'close', flatAt: closes });
  assert.equal(trades.length, 0, 'the entry would have been flattened at once');
  assert.ok(skips.some((s) => s.index === confirm && s.step === 'confirmation' && /flat time/.test(s.reason)), JSON.stringify(skips));
  assert.equal(reads[confirm].checks.confirmation.state, 'fail');
  // one candle earlier is still fine: the flat time after the confirmation candle's close leaves room
  assert.equal(run(bars, { entry: 'close', flatAt: closes + 60 }).trades.length, 1);
});

/** The 60 one-minute candles of `c`, moving straight from its open to its close (`dip`: minute → a low that far below it). */
const minutesOf = (c, dip = {}) =>
  Array.from({ length: 60 }, (_, k) => {
    const o = c.open + ((c.close - c.open) * k) / 60;
    const cl = c.open + ((c.close - c.open) * (k + 1)) / 60;
    return bar(c.time + k * 60, o, Math.max(o, cl), Math.min(o, cl) - (dip[k] ?? 0), cl);
  });

test('flat time, exact (flatExact): the trade closes at the close of the minute ending at the flat time, not the candle close', () => {
  const bars = segments(50, UP);
  const t0 = run(bars, { entry: 'close' }).trades[0];
  const e = t0.entryIndex + 1;
  assert.ok(e < t0.exitIndex, 'the trade is still open on the candle after the fill');
  const flatAt = nyMinute(bars[e].time) + 30;
  const mins = minutesOf(bars[e]);
  const go = (cfg, minutes) => runAr(bars, { timeZone: TZ, chartSecs: H, minutes, cfg: { ...ALL_DAY, entry: 'close', flatAt, flatExact: true, ...cfg } }).trades[0];
  const exact = go({}, mins);
  assert.equal(exact.outcome, 'time');
  assert.equal(exact.exitIndex, e);
  assert.equal(exact.exitAt, bars[e].time + 30 * 60, 'stamped with the flat minute');
  assert.ok(Math.abs(exact.exit - mins[29].close) < 1e-9, `exit ${exact.exit} vs the 29th minute's close ${mins[29].close}`);
  assert.notEqual(exact.exit, bars[e].close);
  // switched off, or no minutes given: the close of the candle that reaches the flat time, as before
  // off by default, too
  assert.equal(AR_STRATEGY_DEFAULTS.flatExact, true);
  for (const old of [go({ flatExact: false }, mins), go({}, undefined)]) {
    assert.equal(old.outcome, 'time');
    assert.equal(old.exit, bars[e].close);
    assert.equal(old.exitAt, undefined);
  }
  // only the minutes up to the flat time count: a stop touched after it is not a stop-out …
  const stopped = { ...bars[e], low: t0.stop - 1 };
  const late = [...bars.slice(0, e), stopped, ...bars.slice(e + 1)];
  const late1 = (cfg, minutes) => runAr(late, { timeZone: TZ, chartSecs: H, minutes, cfg: { ...ALL_DAY, entry: 'close', flatAt, flatExact: true, ...cfg } }).trades[0];
  const after = minutesOf(stopped, { 40: stopped.close - (t0.stop - 1) });
  assert.equal(late1({}, after).outcome, 'time', 'a stop-touch at minute 40 is after the 30-minute flat time');
  assert.equal(late1({ flatExact: false }, after).outcome, 'stop', 'the old rule reads the whole candle');
  // … but one before it is
  const before = minutesOf(stopped, { 10: stopped.close - (t0.stop - 1) });
  assert.equal(late1({}, before).outcome, 'stop');
});

test('flat time, exact: a flat minute whose candle is still forming waits for that minute to close', () => {
  const bars = segments(50, UP);
  const t0 = run(bars, { entry: 'close' }).trades[0];
  const e = t0.entryIndex + 1;
  const flatAt = nyMinute(bars[e].time) + 30;
  const part = bars.slice(0, e + 1);
  const mins = minutesOf(bars[e]);
  const go = (minutes) => runAr(part, { timeZone: TZ, chartSecs: H, formingLast: true, minutes, cfg: { ...ALL_DAY, entry: 'close', flatAt, flatExact: true } }).trades[0];
  assert.equal(go(mins.slice(0, 29)).outcome, 'open', 'minute 29 (ending at the flat time) has not closed');
  assert.equal(go(mins.slice(0, 30)).outcome, 'time');
});

test('flat time: a resting pull-back order is cancelled, not filled, on a candle that closes at the flat time', () => {
  const bars = segments(50, UP);
  const confirm = run(bars, { entry: 'close' }).trades[0].confirmIndex;
  const c = bars[confirm];
  const mid = (c.high + c.low) / 2;
  const next = bars[confirm + 1];
  bars[confirm + 1] = bar(next.time, next.open, next.high, mid - 1, next.close);
  assert.equal(run(bars, { entry: 'pullback', entryWait: 3 }).trades.length, 1, 'fills without a flat time');
  const flatAt = nyMinute(next.time) + 60;
  const { trades, skips } = run(bars, { entry: 'pullback', entryWait: 3, flatAt });
  assert.equal(trades.length, 0);
  assert.ok(skips.some((s) => s.step === 'entry' && /flat time/.test(s.reason)), JSON.stringify(skips));
});

test('a fill candle that opens past the stop exits at its open (the fill), never at the better stop price (2026-12-05 fix)', () => {
  const bars = segments(50, UP);
  const ref = run(bars, { entry: 'close' }).trades[0];
  const confirm = ref.confirmIndex;
  const next = bars[confirm + 1];
  const s = ref.stop;
  // gaps down through the stop: the buy limit fills at the open, already under the stop
  bars[confirm + 1] = bar(next.time, s - 5, s - 1, s - 6, s - 2);
  const t = run(bars, { entry: 'pullback', entryWait: 3 }).trades[0];
  assert.equal(t.entryIndex, confirm + 1);
  assert.ok(Math.abs(t.stop - s) < 1e-9);
  assert.ok(Math.abs(t.entry - (s - 5)) < 1e-9, `filled at the open: ${t.entry}`);
  assert.equal(t.outcome, 'stop');
  assert.ok(Math.abs(t.exit - t.entry) < 1e-9, `exit ${t.exit} must be the fill, not the stop ${s}`);
  assert.ok(t.points <= 0, 'a gap through the stop is never booked as a profit');
});

test('4-hour candles: consecutive candles are not a session break, so a trade is not flattened after one candle', () => {
  const H4 = 4 * H;
  const bars = segments(50, UP).map((b, k) => ({ ...b, time: T0 - W * H4 + k * H4 }));
  const { trades, skips } = runAr(bars, { timeZone: TZ, chartSecs: H4, cfg: { ...ALL_DAY, entry: 'close' } });
  assert.equal(trades.length, 1, JSON.stringify(skips));
  assert.equal(trades[0].outcome, 'target');
  assert.ok(trades[0].exitIndex > trades[0].entryIndex + 1);
});

test('a close past 0.886 cancels the zone: no trade', () => {
  const bars = segments(50, [
    [120, 10],
    [80, 10],
    [200, 10],
    [85, 10], // closes below 93.7
    [205, 5],
  ]);
  const { trades, reads } = run(bars, { entry: 'close' });
  assert.equal(trades.length, 0);
  assert.ok(reads.some((r) => r.checks.location.state === 'fail' && /0\.886/.test(r.checks.location.text)));
});

test('a confirmation outside the time window is skipped with the reason', () => {
  const { trades, skips } = run(segments(50, UP), { entry: 'close', windowStart: 0, windowEnd: 1 });
  assert.equal(trades.length, 0);
  assert.ok(skips.some((s) => s.step === 'confirmation' && /outside/.test(s.reason)));
});

test('hours over midnight: the evening starts the day, the flat time comes the next afternoon', () => {
  const bars = segments(50, UP);
  const ref = run(bars, { entry: 'close' }).trades[0];
  const m = nyMinute(bars[ref.confirmIndex].time);
  assert.ok(m >= 60 && m <= 1200, `minute ${m}`);
  // confirmed by the day's first candle: a whole day is left before the flat time
  const first = run(bars, { entry: 'close', windowStart: m, windowEnd: m - 60, flatAt: m - 60 }).trades[0];
  assert.deepEqual([first.confirmIndex, first.exitIndex, first.outcome], [ref.confirmIndex, ref.exitIndex, 'target']);
  // confirmed in the hour between two days: no trade
  const pause = run(bars, { entry: 'close', windowStart: m + 60, windowEnd: m, flatAt: m });
  assert.equal(pause.trades.length, 0);
  assert.ok(pause.skips.some((s) => s.index === ref.confirmIndex && /outside/.test(s.reason)));
  // confirmed after midnight, near the end of the day: closed at the flat time
  const last = run(bars, { entry: 'close', windowStart: m + 180, windowEnd: m + 120, flatAt: m + 120 }).trades[0];
  assert.equal(last.outcome, 'time');
  assert.equal(nyMinute(bars[last.exitIndex].time) + 60, m + 120);
});

test('trade hours that cross midnight are one stretch, for the entry and for the flat time', () => {
  const bars = segments(50, UP);
  const at = (i) => nyMinute(bars[i].time);
  const plain = run(bars, { entry: 'close' });
  const [t0] = plain.trades;
  const [confirm, held] = [at(t0.confirmIndex), t0.exitIndex - t0.entryIndex];
  const m = (x) => ((x % 1440) + 1440) % 1440;
  // hours starting `before` minutes before the confirmation, for `long` minutes, flat `flat` minutes after they start
  const go = (before, long, flat, cfg) => run(bars, { entry: 'close', windowStart: m(confirm - before), windowEnd: m(confirm - before + long), flatAt: m(confirm - before + flat), ...cfg });
  let crossed = 0;
  for (let before = 0; before < 23 * 60; before += 60) {
    const r = go(before, 23 * 60, 23 * 60);
    if (m(confirm - before) > m(confirm - before + 23 * 60)) crossed += 1;
    const left = 23 - before / 60 - 1; // candles between the confirming one and the flat time
    if (left < 1) assert.equal(r.trades.length, 0, 'confirmed by the candle that closes at the flat time');
    else {
      assert.equal(r.trades[0]?.confirmIndex, t0.confirmIndex, `hours starting ${before} min before`);
      assert.equal(r.trades[0].exitIndex - r.trades[0].entryIndex, Math.min(left, held));
      assert.equal(r.trades[0].outcome, left < held ? 'time' : t0.outcome);
    }
  }
  assert.ok(crossed > 5, 'most of these hours cross midnight');
  // outside them it is still refused, on either side
  for (const r of [go(-60, 20 * 60, 20 * 60), go(21 * 60, 20 * 60, 22 * 60 + 59)]) {
    assert.equal(r.trades.length, 0);
    assert.ok(r.skips.some((s) => s.index === t0.confirmIndex && /outside/.test(s.reason)), JSON.stringify(r.skips));
  }
});

test('trade hours: only the flat time after midnight, never flat, and a flat time equal to the start', () => {
  const at = (h) => h * 60;
  const evening = tradeClock({ windowStart: at(20), windowEnd: at(23), flatAt: at(2) });
  assert.deepEqual([evening.open(at(20)), evening.open(at(22) + 59), evening.open(at(23)), evening.open(at(1)), evening.open(at(19))], [true, true, false, false, false]);
  assert.deepEqual([evening.flat - evening.at(at(23)), evening.flat - evening.at(at(1))], [180, 60]);
  const night = tradeClock({ windowStart: at(18), windowEnd: at(17), flatAt: at(17) });
  assert.deepEqual([night.open(at(18)), night.open(0), night.open(at(16) + 55), night.open(at(17)), night.open(at(17) + 30)], [true, true, true, false, false]);
  assert.equal(night.flat - night.at(at(16) + 55), 5);
  assert.equal(tradeClock({ windowStart: at(18), windowEnd: at(17), flatAt: 99999 }).flat, 99999, 'never');
  assert.equal(tradeClock({ windowStart: at(18), windowEnd: at(17), flatAt: at(18) }).flat, 1440, 'a whole day later, not at once');
  // hours inside one day are left exactly as they are
  for (const h of [[570, 960, 960], [555, 915, 915], [0, 1440, 99999], [0, 1, 700], [600, 900, 700]]) {
    const c = tradeClock({ windowStart: h[0], windowEnd: h[1], flatAt: h[2] });
    assert.equal(c.flat, h[2]);
    for (let x = 0; x < 1440; x += 1) assert.deepEqual([c.at(x), c.open(x)], [x, x >= h[0] && x < h[1]]);
  }
});

test('funnel: a setup ends as a trade, or as an end that says whether the footprint had confirmed it', () => {
  // taken: no end recorded for the traded location (another zone price reached and closed through is an end of its own)
  const taken = run(segments(50, UP), { entry: 'close' });
  assert.equal(taken.trades.length, 1);
  assert.equal(taken.trades[0].source, 'fib');
  assert.ok((taken.ends ?? []).every((e) => !e.flipped && e.where !== taken.trades[0].location), JSON.stringify(taken.ends));
  // confirmed, then refused (window, reward ÷ risk): flipped
  for (const [cfg, why] of [[{ windowStart: 0, windowEnd: 1 }, 'time'], [{ minRR: 50 }, 'reward']]) {
    const r = run(segments(50, UP), { entry: 'close', ...cfg });
    assert.equal(r.trades.length, 0);
    // (zones price reached and closed through, never confirmed, are ends too: not flipped, so left out here)
    const flipped = r.ends.filter((e) => e.flipped);
    assert.ok(flipped.length >= 1 && flipped.every((e) => e.source === 'fib' && e.why === why && e.where), JSON.stringify(r.ends));
  }
  // refused by the environment: the kind says which part (a 4h that points the other way is the trend)
  const down = run(segments(50, UP), { entry: 'close', envRule: 'efficiency', trendRule: 'bull' });
  for (const e of down.ends ?? []) if (e.flipped) assert.ok(['trend', 'sideways', 'choppy', 'volume', 'data', 'reward', 'stack', 'room', 'time', 'order', 'location', 'busy'].includes(e.why), JSON.stringify(e));
  // never confirmed (no footprint within the window): not flipped
  const quiet = flowScenario({ absorbVol: 100 });
  const blind = runFlow(quiet.bars, undefined, { entry: 'close', confirmWithin: 2 });
  assert.equal(blind.trades.length, 0);
  assert.ok(blind.ends.length >= 1 && blind.ends.every((e) => !e.flipped && e.source === 'fib'), JSON.stringify(blind.ends));
});

test('reward ÷ risk below the minimum is skipped', () => {
  const { trades, skips } = run(segments(50, UP), { entry: 'close', minRR: 50 });
  assert.equal(trades.length, 0);
  assert.ok(skips.some((s) => /reward ÷ risk/.test(s.reason)));
});

test('no look-ahead: any prefix gives the same checklist and the same finished trades', () => {
  const bars = segments(50, [...UP, [150, 6], [240, 8], [170, 7], [260, 6]]);
  // the candle after each confirmation dips to its middle, so pull-back orders fill
  for (const t of run(bars, { entry: 'close' }).trades) {
    const c = bars[t.confirmIndex];
    const n = bars[t.confirmIndex + 1];
    if (n) bars[t.confirmIndex + 1] = bar(n.time, n.open, n.high, (c.high + c.low) / 2 - 1, n.close);
  }
  for (const entry of ['close', 'pullback']) {
    const full = run(bars, { entry });
    assert.ok(full.trades.length >= 1, `${entry}: the scenario must trade`);
    for (let cut = 10; cut <= bars.length; cut += 1) {
      const part = run(bars.slice(0, cut), { entry });
      assert.deepEqual(part.reads, full.reads.slice(0, cut), `${entry}: reads differ at cut ${cut}`);
      const done = (ts) => ts.filter((t) => t.exitIndex != null && t.exitIndex < cut);
      assert.deepEqual(done(part.trades), done(full.trades), `${entry}: trades differ at cut ${cut}`);
    }
  }
});

test('a still-forming last candle never confirms', () => {
  const bars = segments(50, UP);
  const confirm = run(bars, { entry: 'close' }).trades[0].confirmIndex;
  const live = runAr(bars.slice(0, confirm + 1), {
    timeZone: TZ,
    chartSecs: H,
    formingLast: true,
    cfg: { ...ALL_DAY, entry: 'close' },
  });
  assert.equal(live.trades.length, 0);
  assert.equal(live.reads[confirm].checks.confirmation.state, 'wait');
});

test('NSE: the window is the whole session, 09:15–15:15 India time and the Asia-range path step is skipped, not failed', () => {
  assert.deepEqual(arStrategyDefaults('America/New_York'), AR_STRATEGY_DEFAULTS);
  const d = arStrategyDefaults('Asia/Kolkata');
  assert.deepEqual([d.windowStart, d.windowEnd, d.flatAt], [555, 915, 915]);

  const IST = 'Asia/Kolkata';
  const ist = (t) => {
    const p = new Intl.DateTimeFormat('en-GB', { timeZone: IST, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(t * 1000));
    return Number(p.find((x) => x.type === 'hour').value) * 60 + Number(p.find((x) => x.type === 'minute').value);
  };
  const bars = segments(50, UP);
  // only the window is the default here: every hour is otherwise allowed and nothing is closed at a time of day
  const { trades, skips, reads } = runAr(bars, {
    timeZone: IST,
    chartSecs: H,
    cfg: { flatAt: 99999, envRule: 'efficiency', envWindow: 6, entry: 'close', range: 'swing' },
  });
  const confirmations = [...trades.map((t) => t.confirmIndex), ...skips.filter((k) => k.step === 'confirmation').map((k) => k.index)];
  assert.ok(confirmations.length > 0, 'the scenario must reach confirmation');
  for (const t of trades) {
    const m = ist(bars[t.confirmIndex].time);
    assert.ok(m >= 555 && m < 915, `trade confirmed at ${m} min IST, outside 09:15–15:15`);
  }
  for (const k of skips.filter((k) => k.step === 'confirmation' && /outside/.test(k.reason))) {
    assert.match(k.reason, /09:15–15:15 India time/);
  }
  assert.ok(reads.some((r) => r.checks.path.state === 'warn' && /NSE/.test(r.checks.path.text)));
  assert.ok(!reads.some((r) => r.checks.path.state === 'fail'));
});

test('stacked imbalances: each trade records a zone at the fill; "require" skips without one; later zones do not count', () => {
  const bars = segments(50, UP);
  const base = run(bars, { entry: 'close' }).trades[0];
  assert.equal(base.stack, null, 'no stacked data given → null');
  const zone = (index) => ({ index, side: 'buy', lo: base.entry - 1, hi: base.entry + 1, rows: 3, usedAt: null, estimated: false });
  const covered = bars.map(() => true);
  const withStacks = (zones, cov = covered, cfg = {}) =>
    runAr(bars, { timeZone: TZ, chartSecs: H, stacks: { zones, covered: cov }, cfg: { ...ALL_DAY, entry: 'close', ...cfg } });

  const inZone = withStacks([zone(base.confirmIndex)]);
  assert.equal(inZone.trades[0].stack, 'zone');
  assert.equal(withStacks([zone(base.confirmIndex)], covered, { requireStack: true }).trades.length, 1);

  // the same zone printed one candle AFTER the decision is unknown at the fill
  assert.equal(withStacks([zone(base.confirmIndex + 1)]).trades[0].stack, 'none');
  // a sell zone does not help a long
  assert.equal(withStacks([{ ...zone(base.confirmIndex), side: 'sell' }]).trades[0].stack, 'none');
  // already traded through before the fill
  assert.equal(withStacks([{ ...zone(base.confirmIndex - 2), usedAt: base.confirmIndex - 1 }]).trades[0].stack, 'none');

  const none = withStacks([], covered, { requireStack: true });
  assert.equal(none.trades.length, 0);
  assert.ok(none.skips.some((s) => s.step === 'entry' && /no stacked-imbalance zone/.test(s.reason)));
  const blind = withStacks([zone(base.confirmIndex)], bars.map(() => false), { requireStack: true });
  assert.equal(blind.trades.length, 0);
  assert.ok(blind.skips.some((s) => /no footprint data/.test(s.reason)));
  // off by default: the zone is only recorded
  assert.equal(withStacks([]).trades.length, 1);
  // each location has its own filter: the gamma and previous-session ones do not touch a Fib zone's trade
  assert.equal(withStacks([], covered, { gammaRequireStack: true, sessionRequireStack: true }).trades.length, 1);
  // a stack printed on an estimated footprint does not count under the base rule (recorded ticks only), as in the AR
  // trader; it does with the estimates exploration switch
  const est = { ...zone(base.confirmIndex), estimated: true };
  assert.equal(withStacks([est]).trades[0].stack, 'none');
  assert.equal(withStacks([est], covered, { footprint: 'estimates' }).trades[0].stack, 'zone');
});

// ── phase 4: order-flow confirmation ──
/** Footprint from [price, bid, ask] rows (low → high); recorded ticks unless `source` is null (an estimate). */
function fpOf(rows, step, source = 'ticks') {
  const levels = rows.map(([price, bid, ask]) => ({ price, bid, ask }));
  let poc = 0;
  levels.forEach((l, i) => {
    if (l.bid + l.ask > levels[poc].bid + levels[poc].ask) poc = i;
  });
  const delta = levels.reduce((s, l) => s + l.ask - l.bid, 0);
  const total = levels.reduce((s, l) => s + l.ask + l.bid, 0);
  return { poc, levels, delta, total, step, ...(source ? { source } : {}) };
}

/**
 * The UP scenario with an absorption candle at the low (index 39: 3× volume, POC at the low, closes in the top half)
 * and a buyer-delta flip candle after it (index 40). `flip` sets candle 40's [bid, ask] split per row.
 */
function flowScenario({ absorbVol = 300, flipBid = 30, flipAsk = 70, source } = {}) {
  const bars = segments(50, UP);
  const a = bars[W + 39];
  bars[W + 39] = bar(a.time, a.open, a.high, a.low, 116, absorbVol); // 119 → low 110 → close 116
  const footprints = bars.map(() => null);
  footprints[W + 39] = fpOf([[110, 150, 60], [113, 30, 20], [116, 20, 20]], 3, source);
  // candle 40: 110 → 129; row 119 is thin (the LVN)
  footprints[W + 40] = fpOf(
    [
      [110, flipBid * 0.3, flipAsk * 0.3],
      [113, flipBid * 0.2, flipAsk * 0.2],
      [116, flipBid * 0.2, flipAsk * 0.2],
      [119, 1, 1],
      [122, flipBid * 0.15, flipAsk * 0.15],
      [125, flipBid * 0.15, flipAsk * 0.15],
      [128, 1, 1],
    ],
    3,
    source,
  );
  return { bars, footprints };
}
const runFlow = (bars, footprints, cfg = {}) =>
  runAr(bars, { timeZone: TZ, chartSecs: H, footprints, cfg: { ...ALL_DAY, flowRule: 'ours', ...cfg } });

test('order flow: absorption at the low, then a delta flip on recorded ticks → a trade that says where its footprint came from', () => {
  const { bars, footprints } = flowScenario();
  const { trades, reads } = runFlow(bars, footprints, { entry: 'close' });
  assert.equal(trades.length, 1, JSON.stringify(reads.slice(W + 38, W + 42).map((r) => r.checks.confirmation)));
  const t = trades[0];
  assert.equal(t.dir, 'long');
  assert.equal(t.confirmIndex, W + 40);
  assert.equal(t.flow.source, 'ticks');
  assert.equal(t.flow.absorbIndex, W + 39);
  assert.equal(t.flow.absorbPrice, 110);
  assert.equal(t.flow.volRatio, 3);
  assert.ok(Math.abs(t.flow.flipShare - 40 / 104) < 1e-9); // the two thin rows add 4 contracts, no delta
  assert.match(reads[W + 39].checks.confirmation.text, /absorption at .*3\.0× volume.*waiting for the delta to flip/);
  assert.match(reads[W + 40].checks.confirmation.text, /delta flipped \+\d+ .*recorded ticks/);
  // every trade carries its order-flow record (his decision tree by default)
  assert.ok(run(bars, { entry: 'close' }).trades.every((t) => t.flow != null));
});

test('order flow: a footprint ESTIMATED from 1-minute bars never confirms (base rule, 2026-11-30), on either candle', () => {
  for (const rule of ['ours', 'video', 'tree']) {
    const est = flowScenario({ source: null });
    const r = runFlow(est.bars, est.footprints, { entry: 'close', flowRule: rule, confirmWithin: 2 });
    assert.equal(r.trades.length, 0, rule);
    assert.match(r.reads[W + 40].checks.confirmation.text, /no recorded-tick footprint/, rule);
    assert.ok(r.skips.some((k) => k.reason === 'no recorded-tick footprint for the order-flow check'), rule);
  }
  // ticks on the absorption candle but an estimate on the flip candle: still no trade
  const mixed = flowScenario();
  delete mixed.footprints[W + 40].source;
  assert.equal(runFlow(mixed.bars, mixed.footprints, { entry: 'close' }).trades.length, 0);
  // and the colour-only estimate the default rule sees: no trade
  const bars = segments(50, UP);
  const colour = colourFootprints(bars).map(({ source, ...f }) => f);
  assert.equal(runAr(bars, { timeZone: TZ, chartSecs: H, footprints: colour, cfg: { ...ALL_DAY, entry: 'close' } }).trades.length, 0);
});

test("order flow: footprint: 'estimates' (the exploration switch) lets an estimate confirm, marked estimated", () => {
  const est = flowScenario({ source: null });
  const r = runFlow(est.bars, est.footprints, { entry: 'close', footprint: 'estimates' });
  assert.equal(r.trades.length, 1);
  assert.equal(r.trades[0].flow.source, 'estimated');
  assert.match(r.reads[W + 40].checks.confirmation.text, /estimated footprint/);
  // with no footprint at all it still cannot confirm, and the reason no longer says "recorded-tick"
  const blind = runFlow(est.bars, undefined, { entry: 'close', footprint: 'estimates', confirmWithin: 2 });
  assert.equal(blind.trades.length, 0);
  assert.ok(blind.skips.some((k) => k.reason === 'no footprint for the order-flow check'));
});

test('order flow: no trade without absorption, without a flip, or without a footprint, each with its reason', () => {
  const quiet = flowScenario({ absorbVol: 100 });
  const q = runFlow(quiet.bars, quiet.footprints, { entry: 'close' });
  assert.equal(q.trades.length, 0);
  assert.match(q.reads[W + 40].checks.confirmation.text, /not absorption: volume 1\.0× usual/);

  const sellers = flowScenario({ flipBid: 70, flipAsk: 30 });
  const s = runFlow(sellers.bars, sellers.footprints, { entry: 'close' });
  assert.equal(s.trades.length, 0);
  assert.match(s.reads[W + 40].checks.confirmation.text, /waiting for the flip: delta −/);

  const blind = runFlow(quiet.bars, undefined, { entry: 'close', confirmWithin: 2 });
  assert.equal(blind.trades.length, 0);
  assert.match(blind.reads[W + 40].checks.confirmation.text, /no recorded-tick footprint for the low candle/);
  assert.ok(blind.skips.some((k) => k.reason === 'no recorded-tick footprint for the order-flow check'));
});

test('LVN entry: the order rests at the confirmation candle’s thinnest row and fills on the pull-back', () => {
  const { bars, footprints } = flowScenario();
  const n = bars[W + 41];
  bars[W + 41] = bar(n.time, n.open, n.high, 120, n.close); // dips to 120: through the LVN row's middle (120.5)
  const { trades } = runFlow(bars, footprints, { entry: 'lvn', entryWait: 2 });
  assert.equal(trades.length, 1);
  assert.equal(trades[0].entryRule, 'lvn');
  assert.equal(trades[0].entry, 120.5);
  assert.equal(trades[0].entryIndex, W + 41);
  // without a footprint on the confirmation candle it falls back to mid-candle and says so
  const candles = run(bars, { entry: 'lvn', entryWait: 2 });
  for (const t of candles.trades) assert.equal(t.entryRule, 'mid');
});

test('order flow, no look-ahead: any prefix gives the same checklist and finished trades', () => {
  const { bars, footprints } = flowScenario();
  const n = bars[W + 41];
  bars[W + 41] = bar(n.time, n.open, n.high, 120, n.close);
  for (const entry of ['close', 'lvn']) {
    const full = runFlow(bars, footprints, { entry });
    assert.ok(full.trades.length >= 1);
    for (let cut = 10; cut <= bars.length; cut += 1) {
      const part = runFlow(bars.slice(0, cut), footprints.slice(0, cut), { entry });
      assert.deepEqual(part.reads, full.reads.slice(0, cut), `${entry}: reads differ at cut ${cut}`);
      const done = (ts) => ts.filter((t) => t.exitIndex != null && t.exitIndex < cut);
      assert.deepEqual(done(part.trades), done(full.trades), `${entry}: trades differ at cut ${cut}`);
    }
  }
});

// ── "dark pool decoder" stand-in as the zone ──────────────────────────────────────

// Leg 80 → 200: his zone is 115.4 … 93.7; the decoder box is 125.6 (0.62) … 110 (0.75) … 102.8 (0.81).
test('decoder zone: a pull-back to 118 reaches the decoder box but not 0.705, so only the decoder run trades', () => {
  const legs = [
    [120, 10],
    [80, 10],
    [200, 10],
    [118, 10],
    [205, 5],
  ];
  const fib = run(segments(50, legs), { entry: 'close' });
  assert.equal(fib.trades.length, 0, 'never reached 115.4');
  const dec = run(segments(50, legs), { entry: 'close', zone: 'decoder' });
  assert.equal(dec.trades.length, 1, JSON.stringify(dec.skips));
  const t = dec.trades[0];
  assert.equal(t.dir, 'long');
  assert.equal(t.target, 200);
  assert.ok(t.stop < 118);
  assert.ok(dec.reads.some((r) => /decoder box 102\.80–125\.60/.test(r.checks.location.text)));
});

test("decoder zone: a close past its far edge (102.8) cancels it, while his 0.886 (93.7) still stands", () => {
  const legs = [
    [120, 10],
    [80, 10],
    [200, 10],
    [100, 10],
    [205, 5],
  ];
  const dec = run(segments(50, legs), { entry: 'close', zone: 'decoder' });
  assert.equal(dec.trades.length, 0);
  assert.ok(dec.reads.some((r) => r.checks.location.state === 'fail' && /decoder's far edge \(102\.80\)/.test(r.checks.location.text)));
  const fib = run(segments(50, legs), { entry: 'close' });
  // after the 80 → 200 leg ends (candle 30) price never closes under 93.7, so his zone stands and trades
  assert.ok(!fib.reads.slice(W + 31).some((r) => r.checks.location.state === 'fail'), '0.886 never closed past');
  assert.equal(fib.trades.length, 1);
});

test('decoder zone, no look-ahead: any prefix gives the same checklist and finished trades', () => {
  const bars = segments(50, [[120, 10], [80, 10], [200, 10], [118, 10], [205, 5], [150, 6], [240, 8], [185, 7], [260, 6]]);
  const full = run(bars, { entry: 'close', zone: 'decoder' });
  assert.ok(full.trades.length >= 1);
  for (let cut = 10; cut <= bars.length; cut += 1) {
    const part = run(bars.slice(0, cut), { entry: 'close', zone: 'decoder' });
    assert.deepEqual(part.reads, full.reads.slice(0, cut), `reads differ at cut ${cut}`);
    const done = (ts) => ts.filter((t) => t.exitIndex != null && t.exitIndex < cut);
    assert.deepEqual(done(part.trades), done(full.trades), `trades differ at cut ${cut}`);
  }
});

// ── gamma regime (phase 5) ───────────────────────────────────────────────────────
// The UP long enters around 110–130 with the leg's end (200) as target. Levels are in chart prices (scale 1).
const snapOf = (asOf, { flip = 100, callWalls = [160, 220], putWalls = [90], netGex = 1e9 } = {}) => ({
  asOf,
  symbol: 'NQ=F',
  spot: 150,
  scale: 1,
  convention: 'dealer_long_calls',
  days: 45,
  expiries: [],
  all: { flip, callWalls, putWalls, gammaWall: null, netGex },
  nearest: null,
});
// These older tests read every expiry and let a snapshot serve for days (the defaults since 2026-11-28 are the
// nearest expiry, at most 60 minutes old, with levels as locations: those have their own tests further down).
const runG = (bars, gamma, cfg = {}) =>
  runAr(bars, { timeZone: TZ, chartSecs: H, gamma, cfg: { ...ALL_DAY, entry: 'close', gamma: 'off', gammaScope: 'all', gammaFresh: 1e7, ...cfg } });

test('gamma off: trades and reads carry the regime but keep the leg’s target', () => {
  const bars = segments(50, UP);
  const { trades, reads } = runG(bars, [snapOf(T0 - H)]);
  assert.equal(trades.length, 1);
  assert.equal(trades[0].target, 200);
  assert.deepEqual(
    { regime: trades[0].gamma.regime, basis: trades[0].gamma.basis, level: trades[0].gamma.level, legTarget: trades[0].gamma.legTarget },
    { regime: 'positive', basis: 'flip', level: null, legTarget: 200 },
  );
  // each candle's read uses its own close: the first candles sit under the flip (100), the confirmation above it
  assert.equal(reads[W].gamma.regime, 'negative');
  assert.equal(reads[trades[0].confirmIndex].gamma.regime, 'positive');
  // without snapshots nothing changes: no gamma on reads, null on trades
  const plain = run(bars, { entry: 'close' });
  assert.equal('gamma' in plain.reads[W], false);
  assert.equal(plain.trades[0].gamma, null);
});

test('gamma targets: positive gamma takes profit at the first level before the leg’s end; negative holds to the first major one', () => {
  const bars = segments(50, UP);
  const pos = runG(bars, [snapOf(T0 - H)], { gamma: 'targets' }).trades[0];
  assert.equal(pos.target, 160);
  assert.equal(pos.gamma.level, 'C1');
  assert.equal(pos.outcome, 'target');
  assert.equal(pos.exit, 160);
  // flip above the entry: negative gamma. He exits at the next major level (here the flip itself, the HVL)
  // (that target is too near for the default reward ÷ risk, so the setup is skipped with the reason unless it is lowered)
  const neg = runG(bars, [snapOf(T0 - H, { flip: 150 })], { gamma: 'targets', minRR: 0 }).trades[0];
  assert.equal(neg.gamma.regime, 'negative');
  assert.equal(neg.target, 150);
  assert.equal(neg.gamma.level, 'HVL');
  const near = runG(bars, [snapOf(T0 - H, { flip: 150 })], { gamma: 'targets' });
  assert.equal(near.trades.length, 0);
  assert.ok(near.skips.some((x) => /target HVL 150\.00: negative gamma/.test(x.reason)), JSON.stringify(near.skips));
  // negative gamma holds through the minor levels: P2 at 140 is passed, P1 at 190 is the target (below the flip the
  // levels are put walls; price is under both, as when he shorted from "where the put wall used to be")
  const through = runG(bars, [snapOf(T0 - H, { flip: 250, putWalls: [190, 140] })], { gamma: 'targets' }).trades[0];
  assert.deepEqual([through.gamma.regime, through.target, through.gamma.level], ['negative', 190, 'P1']);
  // an older snapshot's call wall below the flip (or put wall above it) is not a level: his screen never has one
  const wrongSide = runG(bars, [snapOf(T0 - H, { flip: 250, callWalls: [190, 140], putWalls: [] })], { gamma: 'targets' }).trades[0];
  assert.deepEqual([wrongSide.target, wrongSide.gamma.level], [200, null]);
  // …while positive gamma takes the first level of any kind
  const first = runG(bars, [snapOf(T0 - H, { flip: 60, callWalls: [190, 140] })], { gamma: 'targets', minRR: 0 }).trades[0];
  assert.deepEqual([first.gamma.regime, first.target, first.gamma.level], ['positive', 140, 'C2']);
  // no major level before the leg's end: the leg's end stays
  const none = runG(bars, [snapOf(T0 - H, { flip: 250, callWalls: [220] })], { gamma: 'targets' }).trades[0];
  assert.deepEqual([none.target, none.gamma.level], [200, null]);
  // no flip in range: the net GEX sign decides
  const net = runG(bars, [snapOf(T0 - H, { flip: null, netGex: -5, callWalls: [220] })], { gamma: 'targets' }).trades[0];
  assert.deepEqual([net.gamma.basis, net.gamma.regime, net.target], ['net', 'negative', 200]);
  // gamma off never moves a target, whatever the regime
  assert.equal(runG(bars, [snapOf(T0 - H, { flip: 150 })]).trades[0].target, 200);
});

test('gamma targets: the reward ÷ risk check uses the moved target, and says so', () => {
  const bars = segments(50, UP);
  const t = runG(bars, [snapOf(T0 - H)], { gamma: 'targets' }).trades[0];
  const rrAt = (target) => Math.abs(target - t.entry) / Math.abs(t.entry - t.stop);
  const minRR = (rrAt(160) + rrAt(200)) / 2;
  const off = runG(bars, [snapOf(T0 - H)], { minRR });
  assert.equal(off.trades.length, 1);
  const on = runG(bars, [snapOf(T0 - H)], { gamma: 'targets', minRR });
  assert.equal(on.trades.length, 0);
  assert.ok(on.skips.some((s) => /target C1 160\.00: positive gamma/.test(s.reason)));
});

test('gamma, no look-ahead: a snapshot read after the confirmation candle closed is not used; stale ones expire', () => {
  const bars = segments(50, UP);
  const t = runG(bars, [snapOf(T0 - H)]).trades[0];
  const closeOf = (i) => bars[i].time + H;
  const late = runG(bars, [snapOf(closeOf(t.confirmIndex) + 1)], { gamma: 'targets' }).trades[0];
  assert.equal(late.gamma, null);
  assert.equal(late.target, 200);
  const onTime = runG(bars, [snapOf(closeOf(t.confirmIndex))], { gamma: 'targets' }).trades[0];
  assert.equal(onTime.gamma.level, 'C1');
  const stale = runG(bars, [snapOf(closeOf(t.confirmIndex) - 5 * 86400)], { gamma: 'targets' }).trades[0];
  assert.equal(stale.gamma, null);
  // the newest snapshot read in time wins: a later one moves the flip above the price
  const two = runG(bars, [snapOf(T0 - H), snapOf(closeOf(t.confirmIndex) - 60, { flip: 150 })], { gamma: 'targets', minRR: 0 }).trades[0];
  assert.equal(two.gamma.regime, 'negative');
});

test('gamma targets, no look-ahead: any prefix gives the same checklist and finished trades', () => {
  const bars = segments(50, [...UP, [150, 6], [240, 8], [170, 7], [260, 6]]);
  const snaps = [snapOf(T0 - H), snapOf(T0 + 30 * H, { flip: 160, callWalls: [230, 250], putWalls: [140] })];
  const full = runG(bars, snaps, { gamma: 'targets' });
  assert.ok(full.trades.length >= 1);
  for (let cut = 10; cut <= bars.length; cut += 1) {
    const part = runG(bars.slice(0, cut), snaps, { gamma: 'targets' });
    assert.deepEqual(part.reads, full.reads.slice(0, cut), `reads differ at cut ${cut}`);
    const done = (ts) => ts.filter((x) => x.exitIndex != null && x.exitIndex < cut);
    assert.deepEqual(done(part.trades), done(full.trades), `trades differ at cut ${cut}`);
  }
});

// ── gamma as he uses it in the live trades (2026-11-28): nearest expiry, four zones, levels as locations ──
/** A snapshot whose levels are TanukiTrade's (tw walls, cT / pT, stacked strikes), on the nearest expiry too. */
const tanuki = (asOf, { flip = 180, calls = [230], puts = [120], cT = null, pT = null, stacks = [], nearest } = {}) => {
  const set = { flip, callWalls: [], putWalls: [], gammaWall: null, netGex: -1e9, tw: { calls, puts }, cT, pT, stacks };
  return { asOf, symbol: 'NQ=F', spot: 150, scale: 1, convention: 'dealer_long_calls', days: 45, expiries: [], all: set, nearest: nearest === undefined ? set : nearest };
};
// Falls 200 → 150, rallies to 179 (just under the HVL at 180, buyers fail there), then drops to 115 through P1 at 120.
const HVL_FAIL = [[150, 10], [179, 6], [115, 11]];
// gamma levels as locations, with the rules from before 2026-11-30 (these scenarios trade against the 1h trend, every
// major level is a location, a positive-gamma target is the next major level): the 30 Nov course rules have their tests
const OLD_GAMMA = { gammaCounter: 'warn', gammaPlan: 0, gammaPositiveTarget: 'major' };
const runL = (bars, gamma, cfg = {}) =>
  runAr(bars, { timeZone: TZ, chartSecs: H, gamma, cfg: { ...ALL_DAY, entry: 'close', gamma: 'levels', gammaFresh: 1e7, breakeven: 0, trail: 'off', ...OLD_GAMMA, ...cfg } });

test('course rule (2026-11-30): a gamma-level trade against the trend is blocked; gammaCounter: warn keeps the old way', () => {
  // up from 100 in higher highs and higher lows, into the HVL at 200: a short there is against the 1h trend
  const bars = segments(100, [[150, 10], [120, 10], [170, 10], [140, 10], [199, 8], [150, 10]]);
  const snaps = [tanuki(T0 + 8 * H, { flip: 120, calls: [200], puts: [120] })];
  assert.deepEqual([AR_STRATEGY_DEFAULTS.gammaCounter, AR_STRATEGY_DEFAULTS.gammaPlan, AR_STRATEGY_DEFAULTS.gammaPositiveTarget], ['block', 2, 'first']);
  const course = runL(bars, snaps, { gammaCounter: 'block' });
  assert.equal(course.trades.length, 0);
  assert.ok(course.skips.some((k) => k.step === 'environment' && /against the trend, no trade \(the course: never against the bias/.test(k.reason)), JSON.stringify(course.skips));
  const old = runL(bars, snaps);
  assert.equal(old.trades.length, 1);
  assert.equal(old.trades[0].against, '1h down · any level', 'marked counter-trend, against the 1h read of this older mode');
  assert.equal(old.reads[old.trades[0].confirmIndex].checks.environment.state, 'warn');
});

test('first-hour range (ibLevels, 2026-12-18): failed auctions at its edges, continuation at its middle', () => {
  assert.deepEqual([AR_STRATEGY_DEFAULTS.ibLevels, AR_STRATEGY_DEFAULTS.ibMinutes, AR_STRATEGY_DEFAULTS.ibVwap], [false, 60, false]);
  // a day of chop for the ATR, then a session whose first 3 hours range 99.5–110.5 and close near the top (up)
  const prev = Array.from({ length: 20 }, (_, k) => {
    const [o, c] = k % 2 ? [102, 98] : [98, 102];
    return bar(T0 - 86400 + (k - 20) * H, o, Math.max(o, c) + 0.5, Math.min(o, c) - 0.5, c);
  });
  const path = [[100, 104], [104, 110], [110, 109], [109, 103], [103, 99], [99, 96], [96, 101], [101, 106], [106, 112], [112, 108], [108, 105], [105, 104.5], [104.5, 108], [108, 113], [113, 118]];
  const bars = [...prev, ...path.map(([o, c], k) => bar(T0 + k * H, o, Math.max(o, c) + 0.5, Math.min(o, c) - 0.5, c))];
  const cfg = { ...ALL_DAY, envWindow: 3, envWindow4h: 2, fibZones: false, ibMinutes: 180, gammaCounter: 'warn', minRR: 0, entry: 'close', breakeven: 0, trail: 'off' };
  assert.equal(runAr(bars, { timeZone: TZ, chartSecs: H, cfg }).trades.length, 0, 'off by default');
  const r = runAr(bars, { timeZone: TZ, chartSecs: H, cfg: { ...cfg, ibLevels: true } });
  const today = r.trades.filter((t) => t.confirmIndex >= 20);
  assert.deepEqual(
    today.map((t) => [t.source, t.dir, t.location.match(/IB[LHM]/)[0], t.target]),
    [
      ['ib', 'long', 'IBL', 105], // broke below 99.5 to 95.5, closed back inside at 101: back to the middle
      ['ib', 'short', 'IBH', 105], // broke above 110.5 to 112.5, closed back inside at 108
      ['ib', 'long', 'IBM', 110.5], // the first hour went up: a pull-back to the middle, on to the IB high
    ],
  );
  // still outside the range: no trade yet, the read says why
  assert.match(r.reads[25].checks.location.text, /broke below the IB low 99\.50: a failed auction needs a close back inside/);
  // the stacked-imbalance fill filter applies to IB fills too: with no footprint stacks to check, nothing is taken
  assert.equal(AR_STRATEGY_DEFAULTS.ibRequireStack, false);
  assert.equal(runAr(bars, { timeZone: TZ, chartSecs: H, cfg: { ...cfg, ibLevels: true, ibRequireStack: true } }).trades.filter((t) => t.confirmIndex >= 20).length, 0);
  // the VWAP option refuses the middle when VWAP is not near it (here it is: 0.33 away on a 11-point range)
  assert.equal(runAr(bars, { timeZone: TZ, chartSecs: H, cfg: { ...cfg, ibLevels: true, ibVwap: true } }).trades.filter((t) => t.confirmIndex >= 20).length, 3);
});

test('against the trend at extremes (2026-12-18): the HVL is traded (18 May); a wall needs an extended move first', () => {
  // up in higher highs and higher lows into 199, then down: a short at 200 is against the trend
  const bars = segments(100, [[150, 10], [120, 10], [170, 10], [140, 10], [199, 8], [150, 10]]);
  assert.equal(AR_STRATEGY_DEFAULTS.counterMove, 1);
  // the level at 200 is the HVL: his 18 May short, buyers failing to reclaim the day's decision level
  const hvl = [tanuki(T0 + 8 * H, { flip: 200, calls: [230], puts: [120] })];
  assert.equal(runL(bars, hvl, { gammaCounter: 'block' }).trades.length, 0);
  const atHvl = runL(bars, hvl, { gammaCounter: 'extremes' });
  assert.equal(atHvl.trades.length, 1, JSON.stringify(atHvl.skips));
  const env = atHvl.reads[atHvl.trades[0].confirmIndex].checks.environment;
  assert.equal(env.state, 'pass');
  assert.match(env.text, /against the trend at the HVL, the day's decision level/);
  assert.equal(atHvl.trades[0].against, '1h up · at the HVL', 'the trade list marks it as counter-trend (1h: the older trend read in this test)');
  // the level at 200 is the call wall: one long session here, so no earlier days to call the rally extended
  // (the HVL at 120, reached after the drop, is still a counter-trend long: the decision-level rule)
  const wall = runL(bars, [tanuki(T0 + 8 * H, { flip: 120, calls: [200], puts: [120] })], { gammaCounter: 'extremes' });
  assert.deepEqual(wall.trades.map((t) => [t.dir, t.gamma.at]), [['long', 'HVL']], 'no short at the wall; the HVL at 120 after the drop is');
  assert.ok(wall.reads.some((r) => /too few earlier sessions to tell an extended move/.test(r?.checks?.environment?.text ?? '')));
});

test('course rule (2026-11-30): only the day\'s key levels (gammaPlan) are locations, picked from the first fresh snapshot', () => {
  const bars = segments(200, HVL_FAIL);
  // a 5-label strike at 230 outranks the HVL at 180 (one label) and P1 at 120
  const stacks = [{ strike: 230, labels: ['Ab1', 'C1', 'nCV', 'CV', 'D+'] }];
  const snaps = [tanuki(T0 + 8 * H, { flip: 180, calls: [230], puts: [120], stacks })];
  assert.equal(runL(bars, snaps).trades.length, 1, 'every level (before): the HVL short');
  const one = runL(bars, snaps, { gammaPlan: 1 });
  assert.equal(one.trades.length, 0, 'one key level: 230 only, the HVL is not planned');
  // the chart explains the quiet day: the key levels on every read since the plan, and a skip where price reached the HVL
  const planned = one.reads.find((r) => r.keyLevels);
  assert.deepEqual(planned.keyLevels.names, ['C1 230.00']);
  // price reached the HVL (from below) and later P1 (from above): one mark each
  const off = one.skips.filter((k) => /not one of today's key gamma levels \(C1 230\.00\)/.test(k.reason));
  assert.equal(off.length, 2, JSON.stringify(one.skips));
  assert.deepEqual([off[0].step, off[0].dir], ['location', 'short']);
  assert.match(off[0].reason, /^price reached HVL 180\.00/);
  assert.equal(runL(bars, snaps).reads.some((r) => r.keyLevels), false, 'gammaPlan 0: no key levels shown');
  const two = runL(bars, snaps, { gammaPlan: 2 }).trades;
  assert.deepEqual(two.map((t) => t.gamma.at), ['HVL'], 'two key levels: 230 and the HVL (nearest to price)');
  assert.equal(two[0].target, 120, 'targets still use every level');
});

test('Delta (2026-12-29): the key levels are picked again once the options they came from have expired', () => {
  const bars = segments(200, HVL_FAIL);
  const early = tanuki(T0 + 1 * H, { flip: 180, calls: [230], puts: [120], stacks: [{ strike: 230, labels: ['Ab1', 'C1', 'CV'] }] });
  const later = tanuki(T0 + 8 * H, { flip: 180, calls: [240], puts: [120], stacks: [{ strike: 240, labels: ['Ab1', 'C1', 'CV'] }] });
  const names = (snaps) => [...new Set(runL(bars, snaps, { gammaPlan: 1 }).reads.filter((r) => r?.keyLevels).map((r) => r.keyLevels.names[0]))];
  assert.deepEqual(names([early, later]), ['C1 230.00'], 'NSE: one pick a day');
  const front = T0 + 5 * H;
  assert.deepEqual(names([{ ...early, frontExpiry: front }, { ...later, frontExpiry: front + 24 * H }]), ['C1 230.00', 'C1 240.00']);
  assert.deepEqual(names([{ ...early, frontExpiry: T0 + 9 * H }, { ...later, frontExpiry: T0 + 9 * H }]), ['C1 230.00'], 'not before they expire');
});

test('course rule (2026-11-30): positive gamma takes profit at the first level past the entry (gammaPositiveTarget)', () => {
  // above the flip (positive gamma), sellers fail at P1 120; C2 at 160 lies before C1 at 230
  const bars = segments(100, [[150, 10], [121, 6], [185, 11]]);
  const snaps = [tanuki(T0 + 8 * H, { flip: 100, calls: [230, 160], puts: [120] })];
  const old = runL(bars, snaps).trades[0];
  assert.deepEqual([old.gamma.regime, old.gamma.level, old.target], ['positive', 'C1', 230]);
  const quick = runL(bars, snaps, { gammaPositiveTarget: 'first' }).trades[0];
  assert.deepEqual([quick.gamma.level, quick.target, quick.outcome], ['C2', 160, 'target']);
  // negative gamma keeps the next major level: the HVL short holds to P1
  assert.equal(runL(segments(200, HVL_FAIL), [tanuki(T0 + 8 * H)], { gammaPositiveTarget: 'first' }).trades[0].target, 120);
});

test('nearTarget (F-024): off by default; the nearest level of any kind, day highs included, when on', () => {
  assert.equal(AR_STRATEGY_DEFAULTS.nearTarget, 'off');
  // sellers fail at P1 120 after a top at about 150; C1 waits far above at 230
  const bars = segments(100, [[150, 10], [121, 6], [185, 11]]);
  const snaps = [tanuki(T0 + 8 * H, { flip: 100, calls: [230], puts: [120] })];
  const go = (cfg) => runL(bars, snaps, { minRR: 1, targetR: 2.2, ...cfg });
  const old = go({}).trades[0];
  const risk = old.entry - old.stop;
  near(old.target, old.entry + 2.2 * risk, 'off: 2.2R as before');
  assert.deepEqual(go({ nearTarget: 'off' }), go({}), 'off = absent');
  assert.deepEqual(go({ nearTarget: 'odd' }), go({}), 'an odd value = off');
  const top = Math.max(...bars.slice(0, old.confirmIndex + 1).map((b) => b.high));
  assert.ok(top > old.entry + risk && top < 230, 'the day high so far lies between 1R and C1');
  const t = go({ nearTarget: 'exit' }).trades[0];
  assert.deepEqual([t.entryIndex, t.entry, t.stop, t.target, t.outcome], [old.entryIndex, old.entry, old.stop, top, 'target'], 'same entry and stop, out at the day high');
  assert.equal(go({ nearTarget: 'both' }).trades[0].target, top);
});

test("nearTarget: a level under 1R is passed over by 'exit' and refuses the trade with 'both'", () => {
  const bars = segments(100, [[150, 10], [121, 6], [185, 11]]);
  const at = (c2) => [tanuki(T0 + 8 * H, { flip: 100, calls: [230, c2], puts: [120] })];
  const cfg = { gammaPositiveTarget: 'first', gammaNearLevel: 'skip', minRR: 1, targetR: 2.2 };
  const base = runL(bars, at(160), cfg).trades[0];
  const c2 = base.entry + 0.4 * (base.entry - base.stop);
  const top = Math.max(...bars.slice(0, base.confirmIndex + 1).map((b) => b.high));
  assert.equal(runL(bars, at(c2), { ...cfg, nearTarget: 'exit' }).trades[0].target, top);
  const both = runL(bars, at(c2), { ...cfg, nearTarget: 'both' });
  assert.equal(both.trades.some((t) => t.entryIndex === base.entryIndex), false);
  assert.ok(both.skips.some((s) => s.reason.startsWith('reward ÷ risk 0.40 below 1 (target C2')));
});

test('nearTarget: a short aims at the day low, and nothing later than the confirming candle is read', () => {
  const bars = segments(200, HVL_FAIL);
  const snaps = [tanuki(T0 + 8 * H, { puts: [100] })];
  const cfg = { minRR: 0.5, targetR: 2.2 };
  const old = runL(bars, snaps, cfg).trades[0];
  const low = Math.min(...bars.slice(0, old.confirmIndex + 1).map((b) => b.low));
  assert.equal(old.dir, 'short');
  const risk = old.stop - old.entry;
  assert.ok(old.entry - low > risk && low > 100, `the day low ${low} lies between 1R and P1`);
  for (const nearTarget of ['exit', 'both']) {
    const t = runL(bars, snaps, { ...cfg, nearTarget }).trades[0];
    assert.equal(t.target, low);
    for (let n = t.entryIndex + 1; n <= bars.length; n++) {
      const cut = runL(bars.slice(0, n), snaps, { ...cfg, nearTarget }).trades[0];
      assert.deepEqual([cut.entry, cut.stop, cut.target], [t.entry, t.stop, t.target]);
    }
  }
});

test("nearTarget: with locations side by side, a trade at a gamma level also sees yesterday's levels", () => {
  // each location runs on its own with the others switched off; the levels to aim at still come from the whole preset
  // day 1: up to 160, back to about 125; day 2 starts there, sellers fail at P1 120
  const cutAt = 47;
  const bars = segments(100, [[156, 10], [134, 6], [121, 4], [185, 11]]).map((b, k) => (k < cutAt ? b : { ...b, time: b.time + 20 * H }));
  const snaps = [tanuki(bars[cutAt].time, { flip: 100, calls: [230], puts: [120] })];
  const go = (cfg) => runL(bars, snaps, { minRR: 1, targetR: 2.2, parallelZones: true, allowOverlap: true, sessionInsideFib: false, gammaInsideFib: false, ...cfg }).trades.find((t) => t.location.startsWith('gamma level P1'));
  const pdh = Math.max(...bars.slice(0, cutAt).map((b) => b.high));
  const [without, t] = ['off', 'on'].map((sessionLevels) => go({ sessionLevels, nearTarget: 'exit' }));
  const risk = t.entry - t.stop;
  assert.ok(Math.max(...bars.slice(cutAt, t.confirmIndex + 1).map((b) => b.high)) < t.entry + risk, 'the day high is under 1R');
  assert.equal(without.target, 230, "yesterday's levels off: C1 is the nearest");
  assert.ok(t.target >= t.entry + risk && t.target <= pdh, `one of yesterday's levels: ${t.target}`);
  assert.deepEqual([t.entryIndex, t.entry, t.stop], [without.entryIndex, without.entry, without.stop]);
});

// a long at P1 120 with the day's high (160, about 5.3R) on the way to a target at 8R; `candles` follow the entry, in R
const onTheWay = (candles, opts = {}) => {
  const snaps = [tanuki(T0 + 8 * H, { flip: 100, calls: opts.calls ?? [230], puts: [120] })];
  const base = segments(100, [[150, 10], [121, 6], [185, 11]]);
  const cfg0 = { minRR: 0.3, targetR: 8 };
  const t0 = runL(base, snaps, cfg0).trades[0];
  const [e, r, k] = [t0.entry, t0.entry - t0.stop, t0.entryIndex];
  const bars = base.slice(0, k + 1 + candles.length).map((b, i) => {
    const c = candles[i - k - 1];
    return c ? { ...b, open: e + c[0] * r, high: e + c[1] * r, low: e + c[2] * r, close: e + c[3] * r } : b;
  });
  const minutes = opts.minutes?.map(([o, h, l, c], n) => ({ time: bars[k + 1 + (opts.at ?? 0)].time + n * 60, open: e + o * r, high: e + h * r, low: e + l * r, close: e + c * r, volume: 1 }));
  const go = (cfg) => runAr(bars, { timeZone: TZ, chartSecs: H, gamma: snaps, minutes, cfg: { ...ALL_DAY, entry: 'close', gamma: 'levels', gammaFresh: 1e7, breakeven: 0, trail: 'off', ...OLD_GAMMA, ...cfg0, ...cfg } }).trades[0];
  return { e, r, k, go, top: Math.max(...bars.slice(0, k + 1).map((b) => b.high)) };
};

test('stations (F-039): off by default; at a level on the way the stop goes to the open of that candle', () => {
  assert.equal(AR_STRATEGY_DEFAULTS.stations, 'off');
  const { go, e, r, k, top } = onTheWay([[0, 4, -0.2, 3.8], [3.8, 5.5, 3.7, 5.4], [5.4, 5.6, 3.5, 3.6], [3.6, 4, 3, 3.5]]);
  assert.ok(top > e + r && top < e + 5.5 * r && top > e + 4 * r);
  assert.deepEqual(go({ stations: 'odd' }), go({}), 'an odd value = off');
  assert.deepEqual(go({}).stopMoves, []);
  for (const stations of ['all', 'positive']) {
    const t = go({ stations });
    assert.deepEqual(t.stopMoves.map((m) => m.index), [k + 2], 'a high made after the entry is no level: only the day high moves it');
    near(t.stopMoves[0].price, e + 3.8 * r);
    assert.deepEqual([t.entryIndex, t.stop, t.target, t.outcome, t.exitIndex], [go({}).entryIndex, go({}).stop, go({}).target, 'trail', k + 3]);
    near(t.r, 3.8);
  }
});

test('stations: price back at the new stop in the same candle ends the trade there, as the 1-minute candles tell', () => {
  const candles = [[3.8, 5.5, 3.6, 5], [5, 5.2, 4.9, 5.1]];
  const up = [3.9, 5.5, 3.9, 5.4], dip = [5.4, 5.4, 3.6, 4], still = [4, 5, 4, 5];
  const after = onTheWay(candles, { minutes: [[3.8, 3.9, 3.8, 3.9], up, dip, still] });
  const t = after.go({ stations: 'all' });
  assert.deepEqual([t.outcome, t.exitIndex], ['trail', after.k + 1]);
  near(t.r, 3.8);
  // the dip came first: still in, with the stop moved
  const before = onTheWay(candles, { minutes: [[3.8, 3.8, 3.6, 3.9], up, still] }).go({ stations: 'all' });
  assert.equal(before.outcome, 'open');
  near(before.stopNow, before.entry + 3.8 * (before.entry - before.stop));
  // no minutes: only a close beyond the stop proves it
  assert.equal(onTheWay(candles).go({ stations: 'all' }).outcome, 'open');
  assert.equal(onTheWay([[3.8, 5.5, 3.6, 3.7], [3.7, 5, 3.7, 5]]).go({ stations: 'all' }).outcome, 'trail');
});

test('stations: a candle that opens past the level puts the stop on it; a level under 1R does nothing; the target still pays', () => {
  const gap = onTheWay([[0, 4, -0.2, 3.8], [6, 6.5, 5.8, 6.2], [6.2, 6.4, 6, 6.1]]);
  const g = gap.go({ stations: 'all' });
  assert.equal(g.stopNow, gap.top);
  // C1 at 130 is about half an R away
  const near1 = onTheWay([[0, 2, -0.2, 1.8], [1.8, 2.5, 1.5, 2]], { calls: [130, 230] });
  assert.ok(130 > near1.e && 130 < near1.e + near1.r);
  assert.deepEqual(near1.go({ stations: 'all' }).stopMoves, []);
  const through = onTheWay([[0, 4, -0.2, 3.8], [3.8, 8.5, 3.8, 8.2]]).go({ stations: 'all' });
  assert.equal(through.outcome, 'target');
  near(through.r, 8);
});

test('a gamma level too near to pay the minimum reward is skipped, not a reason to refuse (gammaNearLevel, 2026-12-22)', () => {
  const bars = segments(100, [[150, 10], [121, 6], [185, 11]]);
  const at = (c2) => [tanuki(T0 + 8 * H, { flip: 100, calls: [230, c2], puts: [120] })];
  const base = runL(bars, at(160), { gammaPositiveTarget: 'first', gammaNearLevel: 'refuse', minRR: 0 }).trades[0];
  const risk = base.entry - base.stop;
  const nearPx = base.entry + 0.3 * risk;
  const run = (over) => runL(bars, at(nearPx), { gammaPositiveTarget: 'first', minRR: 1, ...over });
  // refused before: the near C2 was the target, whatever the trade really aimed at
  const refused = run({ gammaNearLevel: 'refuse' });
  assert.equal(refused.trades.some((t) => t.entryIndex === base.entryIndex), false);
  assert.ok(refused.skips.some((s) => s.reason.startsWith('reward ÷ risk 0.30 below 1')));
  // skipped now: the next level that pays, here the major C1
  const kept = run({ gammaNearLevel: 'skip' }).trades[0];
  assert.deepEqual([kept.entryIndex, kept.gamma.level, kept.target], [base.entryIndex, 'C1', 230]);
  // a level that does pay is still taken: positive gamma takes profit quickly
  assert.equal(runL(bars, at(160), { gammaPositiveTarget: 'first', gammaNearLevel: 'skip', minRR: 0.5 }).trades[0].target, 160);
  assert.equal(AR_STRATEGY_DEFAULTS.gammaNearLevel, 'skip');
  assert.equal(migrateLocations({}).gammaNearLevel, 'refuse', "settings saved before, the live trader's included, trade as they did");
});

test('gamma "as he trades it" (levels) is the fixed default, read from the nearest expiry', () => {
  assert.deepEqual(
    [AR_STRATEGY_DEFAULTS.gamma, AR_STRATEGY_DEFAULTS.gammaScope, AR_STRATEGY_DEFAULTS.gammaFresh, AR_STRATEGY_DEFAULTS.gammaStack],
    ['levels', 'nearest', 60, 4],
  );
});

test('gamma level as location: buyers fail under the HVL → short, stop above the high, target the put wall', () => {
  const bars = segments(200, HVL_FAIL);
  const snaps = [tanuki(T0 + 8 * H)];
  const { trades, reads, skips } = runL(bars, snaps);
  assert.equal(trades.length, 1, JSON.stringify(skips));
  const t = trades[0];
  assert.equal(t.dir, 'short');
  assert.deepEqual([t.gamma.at, t.gamma.level, t.target, t.gamma.regime, t.gamma.fresh], ['HVL', 'P1', 120, 'negative', true]);
  assert.ok(t.stop > 179, `stop ${t.stop} sits above the rejection high`);
  assert.ok(t.entry < 179 && t.entry > 165, `entry ${t.entry}`);
  assert.deepEqual([t.outcome, t.exit], ['target', 120]);
  const loc = reads[t.confirmIndex].checks.location;
  assert.equal(loc.state, 'pass');
  assert.match(loc.text, /^price reached HVL 180\.00 \(gamma flip\) from below \(short if buyers fail there\)/);
  assert.match(reads[t.confirmIndex].checks.environment.text, /^gamma level short/);
  // before price gets there, the Fib zone's location line names the level being watched
  assert.match(reads[W + 12].checks.location.text, /gamma level HVL 180\.00 \(gamma flip\): short if buyers fail there/);
  // 'targets' and 'off' never trade at a level
  assert.equal(runL(bars, snaps, { gamma: 'targets' }).trades.length, 0);
  assert.equal(runL(bars, snaps, { gamma: 'off' }).trades.length, 0);
  // without snapshots nothing changes
  assert.equal(runL(bars, undefined).trades.length, 0);
});

test('gamma level as location: sellers fail at the put wall → long, target the HVL above', () => {
  // mirror: rises 100 → 150, drops to 121 (just above P1 at 120), then rallies to 185 through the HVL at 180
  const bars = segments(100, [[150, 10], [121, 6], [185, 11]]);
  const { trades, skips } = runL(bars, [tanuki(T0 + 8 * H, { flip: 180, puts: [120], calls: [230] })]);
  assert.equal(trades.length, 1, JSON.stringify(skips));
  const t = trades[0];
  assert.deepEqual([t.dir, t.gamma.at, t.gamma.level, t.target, t.outcome], ['long', 'P1', 'HVL', 180, 'target']);
  assert.ok(t.stop < 121);
});

test('gamma level: a close through the band is acceptance, so the idea is cancelled; no level beyond = no trade', () => {
  // rallies straight through the HVL to 195: the short idea under it is cancelled, never traded
  const through = segments(200, [[150, 10], [195, 9], [185, 2]]);
  const r = runL(through, [tanuki(T0 + 8 * H, { calls: [] })]);
  assert.equal(r.trades.length, 0);
  assert.ok(r.reads.some((x) => /price closed through HVL 180\.00 \(gamma flip\).*accepted above it.*short idea cancelled/.test(x.checks.location.text)));
  // buyers fail under the HVL, but there is no put wall or stacked strike below to hold toward
  const none = runL(segments(200, HVL_FAIL), [tanuki(T0 + 8 * H, { puts: [] })]);
  assert.equal(none.trades.length, 0);
  assert.ok(none.skips.some((x) => x.step === 'path' && /no major gamma level beyond HVL/.test(x.reason)), JSON.stringify(none.skips));
});

test('gamma level: a stacked strike is a location only with gammaStack labels; a stale snapshot is not used', () => {
  const bars = segments(200, HVL_FAIL);
  // the flip is far away; 180 carries four labels (his 27,265: Ab1 · P2 · nCV · CV)
  const stacks = [{ strike: 180, labels: ['Ab1', 'P2', 'nCV', 'CV'] }];
  const snaps = [tanuki(T0 + 8 * H, { flip: 400, stacks })];
  const four = runL(bars, snaps).trades;
  assert.equal(four.length, 1);
  assert.deepEqual([four[0].gamma.at, four[0].target], ['Ab1·P2·nCV·CV', 120]);
  assert.equal(runL(bars, snaps, { gammaStack: 5 }).trades.length, 0, 'four labels are not enough when five are asked for');
  // the same snapshot, but levels may be at most 60 minutes old: read 8 hours before the test of the level
  const stale = runL(bars, [tanuki(T0 + 8 * H)], { gammaFresh: 60 });
  assert.equal(stale.trades.length, 0);
  assert.equal(stale.reads[W + 16].gamma.regime, 'negative', 'the regime label still shows (up to 4 days)');
});

test('gamma scope: the regime comes from the nearest expiry, as on his screen, unless set to every expiry', () => {
  const bars = segments(50, UP);
  const near = { flip: 150, callWalls: [], putWalls: [], gammaWall: null, netGex: -1 };
  const snap = { ...snapOf(T0 - H), nearest: near };
  const one = runG(bars, [snap], { gammaScope: 'nearest' }).trades[0];
  assert.deepEqual([one.gamma.regime, one.gamma.scope, one.gamma.flip], ['negative', 'nearest', 150]);
  const all = runG(bars, [snap], { gammaScope: 'all' }).trades[0];
  assert.deepEqual([all.gamma.regime, all.gamma.scope, all.gamma.flip], ['positive', 'all', 100]);
  // a snapshot without a nearest set falls back to every expiry, and says so
  assert.equal(runG(bars, [snapOf(T0 - H)], { gammaScope: 'nearest' }).trades[0].gamma.scope, 'all');
});

test('gamma zones: between the flip and cT / pT is a transition zone', () => {
  const bars = segments(50, UP);
  const snap = tanuki(T0 - H, { flip: 100, cT: 140, pT: 70, calls: [300], puts: [20] });
  const { reads, trades } = runG(bars, [snap]);
  const zones = new Set(reads.filter((r) => r.gamma).map((r) => r.gamma.zone));
  assert.deepEqual([...zones].sort(), ['negative', 'negative transition', 'positive', 'positive transition']);
  assert.equal(trades[0].gamma.zone, 'positive transition');
});

test('gamma, Fib zone: a major level inside the zone is named (his "location within location")', () => {
  const bars = segments(50, UP);
  const t = runG(bars, [tanuki(T0 - H, { flip: 60, puts: [100], calls: [300] })], { gamma: 'targets' });
  const loc = t.reads[t.trades[0].confirmIndex].checks.location;
  assert.match(loc.text, /P1 100\.00 \(put wall\) inside the zone/);
  assert.ok(loc.lines.some((l) => /inside the zone/.test(l.text)));
});

test('gammaBreakeven 0.5: positive gamma brings breakeven at half the distance, negative keeps it; default 1 = no change', () => {
  const { bars, e, entryIndex } = afterLong((e) => [
    [e, e + 16, e + 1, e + 14], // +16: enough for breakeven 30 only at half the distance
    [e + 14, e + 15, e - 1, e + 2], // back through the entry
  ]);
  const cfg = { gamma: 'targets', breakeven: 30, trail: 'off', gammaBreakeven: 0.5 };
  assert.equal(arStrategyDefaults().gammaBreakeven, 1);
  assert.equal(runG(bars, [snapOf(T0 - H, { callWalls: [300] })], { gamma: 'targets', breakeven: 30, trail: 'off' }).trades[0].breakevenAt, null);
  const pos = runG(bars, [snapOf(T0 - H, { callWalls: [300] })], cfg).trades[0];
  assert.deepEqual([pos.gamma.regime, pos.outcome, pos.breakevenAt], ['positive', 'breakeven', entryIndex + 1]);
  assert.ok(Math.abs(pos.exit - e) < 1e-9);
  const neg = runG(bars, [snapOf(T0 - H, { flip: 400, callWalls: [300] })], cfg).trades[0];
  assert.deepEqual([neg.gamma.regime, neg.breakevenAt], ['negative', null]);
  // gamma off: the regime is only a label
  assert.equal(runG(bars, [snapOf(T0 - H, { callWalls: [300] })], { ...cfg, gamma: 'off' }).trades[0].breakevenAt, null);
});

test('gamma levels, no look-ahead: any prefix gives the same checklist and finished trades', () => {
  const bars = segments(200, [...HVL_FAIL, [150, 6], [100, 8], [125, 5], [90, 6]]);
  const snaps = [
    tanuki(T0 + 8 * H),
    tanuki(T0 + 20 * H, { flip: 160, puts: [100, 120], stacks: [{ strike: 140, labels: ['Ab1', 'POI', 'PV', 'D−'] }] }),
  ];
  const cfg = { breakeven: 0.6, breakevenUnit: 'R', trail: 'candle' };
  const full = runL(bars, snaps, cfg);
  assert.ok(full.trades.length >= 1);
  for (let cut = 10; cut <= bars.length; cut += 1) {
    const part = runL(bars.slice(0, cut), snaps, cfg);
    assert.deepEqual(part.reads, full.reads.slice(0, cut), `reads differ at cut ${cut}`);
    const done = (ts) => ts.filter((x) => x.exitIndex != null && x.exitIndex < cut);
    assert.deepEqual(done(part.trades), done(full.trades), `trades differ at cut ${cut}`);
  }
});

// ── the week range (his "most active range", range: 'week') ──
/** Hourly candles in straight segments from `start` at T0, after a 7-day lead-in that swings 140 ↔ 160 (never an extreme). */
function weekScenario(start, legs) {
  const lead = [];
  for (let k = 0; k < 7; k++) lead.push([160, 12], [140, 12]);
  const out = [];
  let px = 150;
  let t = T0 - 168 * H;
  for (const [to, n] of [...lead, [start, 1], ...legs]) {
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
const WEEK = { windowStart: 0, windowEnd: 1440, flatAt: 99999, envWindow: 6, envWindow4h: 3, sideways: 'warn', range: 'week', entry: 'close' };
const runWeek = (bars, cfg = {}) => runAr(bars, { timeZone: TZ, chartSecs: H, cfg: { ...WEEK, ...cfg } });
// up to a 200 high, down to a 100 low (high first: a down range, premium 170.5–188.6), back up into premium, then down
const DROP = [
  [200, 30],
  [100, 50],
  [180, 20],
  [95, 20],
];

test('week range: high first = down trend; a bounce into its premium (0.705–0.886) and a red close → short to the low', () => {
  const bars = weekScenario(150, DROP);
  const { trades, skips, reads } = runWeek(bars);
  assert.equal(trades.length, 1, JSON.stringify(skips));
  const t = trades[0];
  assert.equal(t.dir, 'short');
  assert.ok(Math.abs(t.target - 100) < 1e-6, 'target = the week low (draw on liquidity)');
  assert.ok(bars[t.touchIndex].high >= 170.5 && bars[t.touchIndex - 1].high < 170.5, 'first touch of 0.705');
  assert.equal(t.outcome, 'target');
  const loc = reads[t.confirmIndex].checks.location.text;
  assert.match(loc, /week range 200\.00 .* → 100\.00/);
  assert.match(reads[t.confirmIndex].checks.environment.text, /^week range down/);
});

test('week range: a close past its 0.886 makes the trend unclear: no short', () => {
  const bars = weekScenario(150, [
    [200, 30],
    [100, 50],
    [195, 20], // closes above 188.6
    [95, 20],
  ]);
  const { trades, reads } = runWeek(bars);
  assert.equal(trades.length, 0);
  // the bounce after the 100 low (lead-in 168 + 1 + 30 up + 50 down)
  const after = reads.findIndex((r, i) => i > 250 && bars[i].close > 188.6);
  assert.ok(after > 0);
  assert.equal(reads[after].checks.environment.state, 'fail');
  assert.match(reads[after].checks.environment.text, /week range unclear/);
});

test('week range: while price waits in the zone the setup is watched again (no "no confirmation" skip), then trades', () => {
  const bars = weekScenario(150, [
    [200, 30],
    [100, 50],
    [178, 20],
    [178, 10], // flat inside the zone for longer than the 6-candle confirmation window
    [95, 20],
  ]);
  const { trades, skips } = runWeek(bars);
  assert.equal(trades.length, 1, JSON.stringify(skips));
  assert.equal(trades[0].dir, 'short');
  assert.equal(skips.filter((k) => /no confirmation within/.test(k.reason)).length, 0);
  // the older swing rule gives up after one window
  const old = runWeek(bars, { range: 'swing' });
  assert.ok(old.trades.every((t) => t.dir !== 'short' || t.confirmIndex !== trades[0].confirmIndex));
});

test('week range: at most legTrades trades per range', () => {
  // two bounces into the same premium without reaching the low in between: the first short is stopped by the higher
  // second bounce (182 is still below 0.886 = 188.6), which then confirms a second short
  const legs = [
    [200, 30],
    [100, 50],
    [175, 20],
    [150, 10],
    [182, 10],
    [95, 20],
  ];
  const bars = weekScenario(150, legs);
  // (the efficiency read: under the 4h structure read, the 182 bounce closes above the 175 swing high and turns the
  // 4h up before the second short confirms, which is a different rule doing its job)
  const two = runWeek(bars, { minRR: 0.1, envRule: 'efficiency' });
  const one = runWeek(bars, { minRR: 0.1, envRule: 'efficiency', legTrades: 1 });
  assert.ok(two.trades.length >= 2, `expected a re-entry, got ${two.trades.length}`);
  assert.equal(one.trades.length, 1);
});

test('week range, no look-ahead: any prefix gives the same checklist and the same finished trades', () => {
  const bars = weekScenario(150, DROP);
  const full = runWeek(bars);
  for (let k = 170; k <= bars.length; k += 3) {
    const part = runWeek(bars.slice(0, k));
    assert.deepEqual(part.reads[k - 1].checks, full.reads[k - 1].checks, `checklist at ${k - 1}`);
    const done = (r) => r.trades.filter((t) => t.exitIndex != null && t.exitIndex < k - 1).map((t) => JSON.stringify(t));
    assert.deepEqual(done(part), done(full), `finished trades before ${k - 1}`);
  }
});

// ── trade management: breakeven and the trail (his live trades, 3:33–3:48) ──
/** The UP long (entry at the confirmation close), then hand-made hourly candles after the fill. */
function afterLong(next) {
  const base = segments(50, UP);
  const t = run(base, { entry: 'close', breakeven: 0, trail: 'off' }).trades[0];
  const bars = base.slice(0, t.entryIndex + 1);
  const e = t.entry;
  let time = bars[bars.length - 1].time;
  for (const [o, h, l, c] of next(e)) bars.push(bar((time += H), o, h, l, c));
  return { bars, e, entryIndex: t.entryIndex };
}

test('breakeven: once a completed candle is 25 points up, the stop moves to the entry from the next candle', () => {
  const { bars, e, entryIndex } = afterLong((e) => [
    [e, e + 30, e + 2, e + 28], // +30: arms breakeven at its close
    [e + 28, e + 29, e - 1, e + 1], // back through the entry: out at breakeven
  ]);
  const { trades } = run(bars, { entry: 'close', breakeven: 25, trail: 'off' });
  const t = trades[0];
  assert.equal(t.outcome, 'breakeven');
  assert.equal(t.exitIndex, entryIndex + 2);
  assert.ok(Math.abs(t.exit - e) < 1e-9 && Math.abs(t.points) < 1e-9);
  assert.deepEqual(t.stopMoves, [{ index: entryIndex + 1, price: e, why: 'breakeven' }]);
  assert.ok(t.stop < e, 'the initial stop is kept, so R is still measured against it');
});

test('breakeven: no same-candle look-ahead — the candle that reaches +25 cannot also stop out at the entry', () => {
  const { bars, e, entryIndex } = afterLong((e) => [
    [e, e + 30, e - 1, e + 5], // up 30 and down through the entry in one candle: the stop there is still the initial one
    [e + 5, e + 6, e - 1, e], // the next candle crosses the entry: now it is breakeven
  ]);
  const t = run(bars, { entry: 'close', breakeven: 25, trail: 'off' }).trades[0];
  assert.equal(t.exitIndex, entryIndex + 2);
  assert.equal(t.outcome, 'breakeven');
});

test('breakeven in R, and never at a price the close is already past', () => {
  const { bars, entryIndex } = afterLong((e) => [
    [e, e + 30, e - 3, e - 2], // far enough, but it closed below the entry: no stop can rest at the entry yet
    [e - 2, e + 4, e - 2.5, e + 3], // closes above the entry: breakeven now
  ]);
  const t0 = run(bars, { entry: 'close', breakeven: 25, trail: 'off' }).trades[0];
  assert.equal(t0.breakevenAt, entryIndex + 2);
  const risk = Math.abs(t0.entry - t0.stop);
  const inR = run(bars, { entry: 'close', breakeven: 30 / risk + 0.01, breakevenUnit: 'R', trail: 'off' }).trades[0];
  assert.equal(inR.breakevenAt, null, 'just short of the R distance: no breakeven');
});

test('trail: after breakeven the stop follows each completed candle’s low, only upward, and exits as "trail"', () => {
  const { bars, e, entryIndex } = afterLong((e) => [
    [e, e + 30, e + 2, e + 28], // breakeven, and the trail moves just under this low
    [e + 28, e + 45, e + 20, e + 40], // trail up under 20
    [e + 40, e + 41, e + 15, e + 18], // a lower low: hits the trailed stop (just under +20)
  ]);
  const t = run(bars, { entry: 'close', breakeven: 25, trail: 'candle' }).trades[0];
  assert.equal(t.outcome, 'trail');
  assert.equal(t.exitIndex, entryIndex + 3);
  assert.ok(t.points > 15 && t.points < 20, `points ${t.points}`);
  assert.deepEqual(t.stopMoves.map((m) => m.why), ['breakeven', 'trail', 'trail']);
  for (let k = 1; k < t.stopMoves.length; k++) assert.ok(t.stopMoves[k].price > t.stopMoves[k - 1].price, 'only tightens');
  // with breakeven off the trail starts from the first candle after the fill
  const noBe = run(bars, { entry: 'close', breakeven: 0, trail: 'candle' }).trades[0];
  assert.equal(noBe.stopMoves[0].why, 'trail');
  assert.equal(noBe.stopMoves[0].index, entryIndex + 1);
});

test('runner: the stop goes to the target, or to runnerLockR when that is lower; a candle only touching the target still exits', () => {
  const probe = afterLong((e) => []);
  const t0 = run(probe.bars, { entry: 'close', breakeven: 0, trail: 'off' }).trades[0];
  const risk = Math.abs(t0.entry - t0.stop);
  const e = t0.entry;
  const target = e + 2.2 * risk;
  const mk = (next) => afterLong(() => next(e, risk)).bars;
  const cfg = { entry: 'close', breakeven: 0, trail: 'off', targetR: 2.2, runner: true };
  // 1: a candle closes beyond the target, then the next dips 0.1R below the target (still above 2R)
  const bars = mk((e, r) => [
    [e, e + 2.5 * r, e + 0.5 * r, e + 2.3 * r],
    [e + 2.3 * r, e + 2.4 * r, e + 2.1 * r, e + 2.2 * r],
    [e + 2.2 * r, e + 2.3 * r, e + 1.9 * r, e + 2.0 * r],
  ]);
  const onTarget = run(bars, cfg).trades[0];
  assert.equal(onTarget.stopMoves[0].price, target, 'default: the stop sits on the target');
  assert.ok(Math.abs(onTarget.r - 2.2) < 1e-6, `stopped out on the target: ${onTarget.r}`);
  const lock2 = run(bars, { ...cfg, runnerLockR: 2 }).trades[0];
  assert.ok(Math.abs(lock2.stopMoves[0].price - (e + 2 * risk)) < 1e-9, 'the stop goes to 2R');
  assert.ok(lock2.exitIndex > onTarget.exitIndex, 'the 2.1R dip no longer stops it out');
  // 2: a lock above the target is held at the target
  const high = run(bars, { ...cfg, runnerLockR: 5 }).trades[0];
  assert.equal(high.stopMoves[0].price, target);
  // 3: a candle that only touches the target (closes back inside) exits there, runner or not
  const touch = mk((e, r) => [[e, e + 2.5 * r, e + 0.5 * r, e + 2.0 * r]]);
  const t = run(touch, { ...cfg, runnerLockR: 2 }).trades[0];
  assert.equal(t.outcome, 'target');
});

test('runner: runnerTrail picks how the stop follows after the target (default = as the trailing stop, candle when that is off)', () => {
  const probe = afterLong((e) => []);
  const t0 = run(probe.bars, { entry: 'close', breakeven: 0, trail: 'off' }).trades[0];
  const risk = Math.abs(t0.entry - t0.stop);
  const e = t0.entry;
  const target = e + 2.2 * risk;
  const bars = afterLong(() => [
    [e, e + 2.5 * risk, e + 0.5 * risk, e + 2.3 * risk], // closes beyond the target: runner, stop on the target
    [e + 2.3 * risk, e + 3.5 * risk, e + 2.4 * risk, e + 3.4 * risk], // a higher low
    [e + 3.4 * risk, e + 3.5 * risk, e + 2.3 * risk, e + 3.0 * risk], // a dip below that low, above the target
  ]).bars;
  const cfg = { entry: 'close', breakeven: 0, trail: 'off', targetR: 2.2, runner: true };
  const dflt = run(bars, cfg).trades[0];
  const candle = run(bars, { ...cfg, runnerTrail: 'candle' }).trades[0];
  assert.deepEqual(dflt.stopMoves, candle.stopMoves, "'follow' with trail off = behind each candle");
  assert.equal(candle.outcome, 'trail');
  assert.ok(candle.exit > target, 'trailed above the target before the dip');
  const off = run(bars, { ...cfg, runnerTrail: 'off' }).trades[0];
  assert.equal(off.stopMoves.length, 1, 'the stop stays where the target put it');
  assert.equal(off.stopMoves[0].price, target);
  assert.notEqual(off.outcome, 'trail', 'the dip stays above the target: not stopped out');
});

test('runner: runnerOnTouch starts the run on a candle that only touches the target', () => {
  const probe = afterLong((e) => []);
  const t0 = run(probe.bars, { entry: 'close', breakeven: 0, trail: 'off' }).trades[0];
  const risk = Math.abs(t0.entry - t0.stop);
  const e = t0.entry;
  const bars = afterLong(() => [
    [e, e + 2.5 * risk, e + 0.5 * risk, e + 2.0 * risk], // touches 2.2R, closes back inside
    [e + 2.0 * risk, e + 3.5 * risk, e + 2.3 * risk, e + 3.4 * risk], // keeps going
    [e + 3.4 * risk, e + 3.5 * risk, e + 1.9 * risk, e + 2.0 * risk], // falls back through the 2R stop
  ]).bars;
  const cfg = { entry: 'close', breakeven: 0, trail: 'off', targetR: 2.2, runner: true, runnerLockR: 2, runnerTrail: 'off' };
  assert.equal(run(bars, cfg).trades[0].outcome, 'target', 'default: a touch exits at the target');
  const touch = run(bars, { ...cfg, runnerOnTouch: true }).trades[0];
  assert.notEqual(touch.outcome, 'target');
  assert.ok(Math.abs(touch.stopMoves[0].price - (e + 2 * risk)) < 1e-9, 'the stop goes to 2R on the touch');
  assert.ok(Math.abs(touch.r - 2) < 1e-6, `stopped out on the 2R stop, not at the target: ${touch.r}`);
});

test('runner: runnerExtendR raises the target when the run starts and exits there', () => {
  const probe = afterLong((e) => []);
  const t0 = run(probe.bars, { entry: 'close', breakeven: 0, trail: 'off' }).trades[0];
  const risk = Math.abs(t0.entry - t0.stop);
  const e = t0.entry;
  const bars = afterLong(() => [
    [e, e + 2.5 * risk, e + 0.5 * risk, e + 2.3 * risk], // closes beyond 2.2R: run starts, target 2.7R
    [e + 2.3 * risk, e + 2.9 * risk, e + 2.3 * risk, e + 2.8 * risk], // reaches 2.7R
  ]).bars;
  const cfg = { entry: 'close', breakeven: 0, trail: 'off', targetR: 2.2, runner: true, runnerTrail: 'off' };
  const ext = run(bars, { ...cfg, runnerExtendR: 0.5 }).trades[0];
  assert.equal(ext.outcome, 'target');
  assert.ok(Math.abs(ext.r - 2.7) < 1e-6, `exits at the raised target: ${ext.r}`);
  assert.notEqual(run(bars, cfg).trades[0].outcome, 'target', 'default: no new target, the trade keeps running');
});

// ── after the target (`afterTarget`) ──
const past = (candles, opts) => {
  const t0 = run(afterLong(() => []).bars, { entry: 'close', breakeven: 0, trail: 'off' }).trades[0];
  const [e, r] = [t0.entry, Math.abs(t0.entry - t0.stop)];
  const { bars, entryIndex } = afterLong(() => candles.map((c) => c.map((x) => e + x * r)));
  return { bars, entryIndex, e, r, take: (cfg) => runAr(bars, { timeZone: TZ, chartSecs: H, ...opts?.(bars, e, r), cfg: { ...ALL_DAY, entry: 'close', breakeven: 0, trail: 'off', targetR: 2.2, ...cfg } }).trades[0] };
};
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg ?? ''} ${a} is not ${b}`);

test('afterTarget: off by default, and then the trade exits at the target', () => {
  const { take } = past([[0, 2.5, -0.2, 2.3], [2.3, 4, 2.2, 3.9]]);
  assert.equal(AR_STRATEGY_DEFAULTS.afterTarget, 'exit');
  assert.equal(AR_STRATEGY_DEFAULTS.afterTargetStop, 'entry');
  const t = take({});
  assert.equal(t.outcome, 'target');
  near(t.r, 2.2);
  assert.equal(t.add, undefined);
});

test("afterTarget 'add': a second lot at the target, the stop of both on the first entry; back there it loses the second lot's way", () => {
  // touches 2.2R and closes back inside, runs to 4R, falls through the entry
  const { take, e, r, entryIndex } = past([[0, 2.5, 0.5, 2], [2, 4, 1.5, 3.5], [3.5, 3.6, -0.5, -0.4], [-0.4, 0, -0.5, 0]]);
  const t = take({ afterTarget: 'add' });
  assert.equal(t.add.index, entryIndex + 1);
  near(t.add.price, e + 2.2 * r);
  assert.deepEqual(t.stopMoves.map((m) => [m.index, m.why]), [[entryIndex + 1, 'after']]);
  near(t.stopMoves[0].price, e);
  assert.equal(t.outcome, 'after');
  assert.equal(t.exitIndex, entryIndex + 3);
  near(t.exit, e);
  near(t.r, -2.2, 'the first lot comes out even, the second loses 2.2R');
  near(t.points, -2.2 * r);
  // one lot: even
  const keep = take({ afterTarget: 'keep' });
  assert.equal(keep.add, undefined);
  assert.equal(keep.outcome, 'after');
  near(keep.r, 0);
});

test("afterTargetStop 'middle': halfway to the target, where two lots together come out even and one keeps half", () => {
  const { take, e, r } = past([[0, 2.5, 1.2, 2], [2, 4, 1.5, 3.5], [3.5, 3.6, 0.9, 1], [1, 1.1, 0.9, 1]]);
  const two = take({ afterTarget: 'add', afterTargetStop: 'middle' });
  near(two.exit, e + 1.1 * r);
  near(two.r, 0);
  near(take({ afterTarget: 'keep', afterTargetStop: 'middle' }).r, 1.1);
});

test("afterTargetStop 'costs': the whole position nets about nothing after charges, with one lot or two", () => {
  const candles = [[0, 2.5, 1.9, 2], [2, 4, 1.9, 3.5], [3.5, 3.6, -0.5, -0.4], [-0.4, 0, -0.5, 0]];
  // charges of a tenth of the risk per lot and round trip
  const { take, e, r } = past(candles, (_, __, risk) => ({ costPoints: () => risk / 10 }));
  const one = take({ afterTarget: 'keep', afterTargetStop: 'costs' });
  near(one.exit, e + 0.1 * r, 'just past the entry');
  near(one.r - 0.1, 0, 'one lot after its charges');
  const two = take({ afterTarget: 'add', afterTargetStop: 'costs' });
  near(two.exit, e + 1.2 * r, 'just past halfway');
  near(two.r - 2 * 0.1, 0, 'two lots after both round trips');
  assert.deepEqual([one.outcome, two.outcome], ['after', 'after']);
  // the app's own calculator, on a future's real charges: never a loss, at most a few rupees over
  const costs = { ...COST_DEFAULTS, instrument: 'NSEFUT' };
  const lot = { lotSize: 100, tickSize: 0.1 };
  const real = past(candles, () => ({ costPoints: (price) => costPoints(costs, price, lot) }));
  for (const afterTarget of ['keep', 'add']) {
    const t = real.take({ afterTarget, afterTargetStop: 'costs', targetR: 2.2 });
    const [res] = tradeResults([t], costs, lot);
    assert.ok(res.cost > 0 && res.net >= -0.01 && res.net < 0.05 * res.cost, `${afterTarget}: net ${res.net} on charges of ${res.cost}`);
  }
  // no charges known: plain breakeven
  near(past(candles).take({ afterTarget: 'keep', afterTargetStop: 'costs' }).exit, e);
});

test("afterTargetStop 'distance': that many R from the entry, on either side of it", () => {
  const { take, e, r } = past([[0, 2.5, 1.9, 2], [2, 4, 1.9, 3.5], [3.5, 3.6, -0.9, -0.8], [-0.8, 0, -0.9, 0]]);
  const at = (afterTargetStopR, afterTarget = 'keep') => take({ afterTarget, afterTargetStop: 'distance', afterTargetStopR });
  for (const d of [1.5, 1, 0, -0.5]) {
    near(at(d).exit, e + d * r);
    near(at(d).r, d);
    near(at(d, 'add').r, 2 * d - 2.2);
  }
  assert.equal(AR_STRATEGY_DEFAULTS.afterTargetStopR, 1);
  // never looser than the first stop
  assert.equal(at(-3).stopMoves.length, 0);
});

test('afterTarget: a stop with no room below the target takes the profit, and adds nothing', () => {
  const candles = [[0, 2.5, 1.9, 2], [2, 4, 1.9, 3.5]];
  const { take } = past(candles);
  for (const afterTarget of ['keep', 'add'])
    for (const afterTargetStopR of [2.2, 3]) {
      const t = take({ afterTarget, afterTargetStop: 'distance', afterTargetStopR });
      assert.equal(t.outcome, 'target');
      near(t.r, 2.2);
      assert.equal(t.add, undefined);
    }
  // charges larger than the way to the target
  const dear = past(candles, (_, __, risk) => ({ costPoints: () => 3 * risk })).take({ afterTarget: 'keep', afterTargetStop: 'costs' });
  assert.equal(dear.outcome, 'target');
});

test('afterTarget: a move that never comes back pays both lots; breakeven and the trail no longer move the stop', () => {
  const { take, e } = past([[0, 2.5, 0.5, 2.3], [2.3, 4, 2.1, 3.9], [3.9, 6, 3.8, 5.9], [5.9, 6, 5, 5.2]]);
  const cfg = { afterTarget: 'add', breakeven: 0.5, breakevenUnit: 'R', trail: 'candle' };
  const t = take(cfg);
  assert.equal(t.outcome, 'open');
  assert.equal(t.stopMoves.filter((m) => m.why === 'after').length, 1);
  near(t.stopNow, e);
  assert.equal(t.stopMoves.at(-1).why, 'after');
});

test('afterTarget: price that opens past the target fills the second lot at that open', () => {
  const { take, e, r } = past([[0, 1.5, -0.2, 1.4], [2.6, 3, 2.4, 2.8], [2.8, 3, 2.5, 2.9]]);
  const t = take({ afterTarget: 'add', afterTargetStop: 'middle' });
  near(t.add.price, e + 2.6 * r);
  near(t.stopNow, e + 1.3 * r);
});

test('afterTarget: a stop already closer than the new one stays', () => {
  const { take, e, r } = past([[0, 1.9, 1.5, 1.8], [1.8, 2.5, 1.7, 2.4], [2.4, 2.6, 1.2, 1.3]]);
  const t = take({ afterTarget: 'keep', trail: 'candle' });
  assert.ok(t.stopNow > e + r, 'the trail before the target had it higher than the entry');
  assert.ok(t.stopMoves.every((m) => m.why === 'trail'));
  assert.equal(t.outcome, 'after', 'it ended after the target, whichever stop it was');
});

test('afterTarget: the new stop hit later in the same candle ends the trade there, as the 1-minute candles tell', () => {
  // the candle reaches 2.2R, dips to -0.1R and closes at 1R: which came first?
  const candle = [[0, 2.5, -0.1, 1], [1, 3, 0.9, 2.9]];
  const minutes = (order) => (bars, e, r) => ({
    minutes: order.map(([o, h, l, c], k) => ({ time: bars.at(-2).time + k * 60, open: e + o * r, high: e + h * r, low: e + l * r, close: e + c * r, volume: 1 })),
  });
  const up = [0, 2.5, 0, 2.4], down = [2.4, 2.4, -0.1, 0], back = [0, 1, 0, 1], flat = [1, 1, 1, 1];
  const dipAfter = past(candle, minutes([up, down, back, flat, flat]));
  const t = dipAfter.take({ afterTarget: 'add' });
  assert.equal(t.outcome, 'after');
  assert.equal(t.exitIndex, t.add.index);
  near(t.exit, dipAfter.e);
  near(t.r, -2.2);
  // the dip came before the target: still in
  const dipBefore = past(candle, minutes([[0, 0.1, -0.1, 0], [0, 2.5, 0, 2.4], [2.4, 2.4, 1, 1], flat, flat]));
  assert.equal(dipBefore.take({ afterTarget: 'add' }).outcome, 'open');
  // no minutes: only a close beyond the stop proves it
  assert.equal(past(candle).take({ afterTarget: 'add' }).outcome, 'open');
  const closed = past([[0, 2.5, -0.3, -0.2], [-0.2, 3, -0.3, 2.9]]).take({ afterTarget: 'add' });
  assert.equal(closed.outcome, 'after');
  assert.equal(closed.exitIndex, closed.add.index);
});

test('afterTargetTrail: off by default, and nothing without a trade kept past its target', () => {
  assert.equal(AR_STRATEGY_DEFAULTS.afterTargetTrail, 'off');
  const { take } = past([[0, 1.5, -0.2, 1.4], [1.4, 2.5, 1.3, 2.4], [2.4, 4, 2.3, 3.9], [3.9, 6, 3.8, 5.9]]);
  assert.deepEqual(take({ afterTargetTrail: 'ema9' }), take({}), 'the target still takes the profit');
  assert.deepEqual(take({ afterTarget: 'keep', afterTargetTrail: 'odd' }), take({ afterTarget: 'keep' }), 'an odd value = off');
});

test('afterTargetTrail: from the target on the stop rests on the EMA of the last completed candle, and only tightens', () => {
  const up = [[0, 1.5, -0.2, 1.4], [1.4, 2.5, 1.3, 2.4], [2.4, 4, 2.3, 3.9], [3.9, 6, 3.8, 5.9], [5.9, 8, 5.8, 7.9], [7.9, 10, 7.8, 9.9]];
  const { take, bars, entryIndex, e } = past([...up, [9.9, 10, -3, -2.5], [-2.5, -2, -3, -2.5]]);
  const closes = bars.map((b) => b.close);
  const exits = {};
  for (const [afterTargetTrail, n] of [['ema9', 9], ['ema21', 21]]) {
    const line = ema(closes, n);
    const t = take({ afterTarget: 'keep', afterTargetTrail });
    const moves = t.stopMoves.filter((m) => m.why === 'trail');
    assert.ok(moves.length >= 2, `${n}: ${moves.length} moves`);
    assert.ok(moves.every((m) => m.index >= entryIndex + 2), 'never before the target, reached on the second candle');
    for (const m of moves) near(m.price, line[m.index], `${n} EMA`);
    for (let k = 1; k < t.stopMoves.length; k++) assert.ok(t.stopMoves[k].price > t.stopMoves[k - 1].price, 'only tightens');
    assert.ok(t.stopMoves.every((m) => m.price >= e - 1e-9), 'never below the stop the target set');
    assert.equal(t.outcome, 'after');
    assert.equal(t.exitIndex, entryIndex + 7);
    near(t.exit, line[entryIndex + 6], 'out at the line as it stood before the exit candle');
    exits[n] = t.exit;
    // nothing later than the candle itself is read
    const cut = runAr(bars.slice(0, entryIndex + 6), { timeZone: TZ, chartSecs: H, cfg: { ...ALL_DAY, entry: 'close', breakeven: 0, trail: 'off', targetR: 2.2, afterTarget: 'keep', afterTargetTrail } }).trades[0];
    assert.deepEqual(cut.stopMoves, t.stopMoves.filter((m) => m.index < entryIndex + 6));
  }
  assert.ok(exits[9] > exits[21], 'the 9 EMA is closer to price');
});

test('afterTarget wins over the older runner', () => {
  const t = past([[0, 2.5, 0.5, 2.3], [2.3, 4, 1, 3.9]]).take({ afterTarget: 'keep', runner: true });
  assert.deepEqual(t.stopMoves.map((m) => m.why), ['after']);
});

test('afterTarget: held to the flat time, and a target reached on that candle is taken', () => {
  const { take, bars, entryIndex, e, r } = past([[0, 1, 0.5, 0.9], [0.9, 2.5, 0.8, 2.3], [2.3, 4, 1, 3.9], [3.9, 5, 3, 4.8]]);
  const minuteOf = (i) => {
    const [h, m] = new Date(bars[i].time * 1000).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).split(':').map(Number);
    return h * 60 + m;
  };
  // flat an hour after the candle's start = at its close
  const flatOn = (i) => take({ afterTarget: 'add', windowStart: 0, windowEnd: minuteOf(i) + 59, flatAt: minuteOf(i) + 60 });
  const later = flatOn(entryIndex + 3);
  assert.equal(later.outcome, 'time');
  near(later.exit, e + 3.9 * r);
  near(later.r, 3.9 + 1.7, 'both lots at the closing price');
  const same = flatOn(entryIndex + 2);
  assert.equal(same.outcome, 'target');
  assert.equal(same.add, undefined);
});

test('afterTarget, no look-ahead: any prefix gives the same checklist and finished trades', () => {
  const { bars } = past([[0, 2.5, 0.5, 2], [2, 4, 1.5, 3.5], [3.5, 3.6, -0.5, -0.4], [-0.4, 0, -0.5, 0]]);
  for (const cfg of [{ afterTarget: 'add' }, { afterTarget: 'keep', afterTargetStop: 'middle' }, { afterTarget: 'add', afterTargetStop: 'costs' }, { afterTarget: 'keep', afterTargetStop: 'distance', afterTargetStopR: 0.5 }]) {
    const c = { entry: 'close', breakeven: 0, trail: 'off', targetR: 2.2, ...cfg };
    const full = run(bars, c);
    for (let k = 40; k <= bars.length; k++) {
      const part = run(bars.slice(0, k), c);
      assert.deepEqual(part.reads[k - 1].checks, full.reads[k - 1].checks);
      const done = (x) => x.trades.filter((t) => t.exitIndex != null && t.exitIndex < k - 1).map((t) => JSON.stringify(t));
      assert.deepEqual(done(part), done(full));
    }
  }
});

test('management, no look-ahead: any prefix gives the same checklist and finished trades', () => {
  const { bars } = afterLong((e) => [
    [e, e + 30, e + 2, e + 28],
    [e + 28, e + 45, e + 20, e + 40],
    [e + 40, e + 41, e + 15, e + 18],
    [e + 18, e + 20, e + 10, e + 12],
  ]);
  const cfg = { entry: 'close', breakeven: 25, trail: 'candle' };
  const full = run(bars, cfg);
  for (let k = 40; k <= bars.length; k++) {
    const part = run(bars.slice(0, k), cfg);
    assert.deepEqual(part.reads[k - 1].checks, full.reads[k - 1].checks);
    const done = (r) => r.trades.filter((t) => t.exitIndex != null && t.exitIndex < k - 1).map((t) => JSON.stringify(t));
    assert.deepEqual(done(part), done(full));
  }
});

// ── environment from 4h structure (envRule: 'structure', the default since 2026-11-26) ──

/** Hourly candles along straight legs [[price, candles], …] from `start` at T0, with a little wick on each. */
function path(start, legs) {
  const out = [];
  let px = start;
  let t = T0;
  for (const [to, n] of legs) {
    const step = (to - px) / n;
    for (let s = 0; s < n; s++) {
      const a = px;
      const b = px + step;
      out.push(bar(t, a, Math.max(a, b) + 0.3, Math.min(a, b) - 0.3, b));
      px = b;
      t += H;
    }
  }
  return out;
}
const STRUCT = { ...ALL_DAY, envRule: 'structure' };
const envAt = (bars, k = bars.length - 1, cfg = {}) =>
  runAr(bars, { timeZone: TZ, chartSecs: H, cfg: { ...STRUCT, ...cfg } }).reads[k].checks.environment;
// a staircase: up 60 over a day, back 30 over half a day, six times
const STAIRS = Array.from({ length: 6 }, (_, k) => [
  [100 + 30 * k + 60, 24],
  [100 + 30 * k + 30, 12],
]).flat();

test('structure environment: a staircase reads trending on 4h, its mirror trending down', () => {
  const up = envAt(path(100, STAIRS));
  assert.match(up.text, /4h trending up: higher highs and higher lows/);
  const down = envAt(path(400, STAIRS.map(([p, n]) => [500 - p, n])));
  assert.match(down.text, /4h trending down: lower highs and lower lows/);
  // the efficiency read on the same staircase: the pull-backs make it look much less like a trend
  const eff = runAr(path(100, STAIRS), { timeZone: TZ, chartSecs: H, cfg: { ...ALL_DAY, envWindow: 12, envWindow4h: 6 } });
  assert.ok(eff.reads.at(-1).checks.environment.text.includes('1h'), 'the older rule still runs with envRule: efficiency');
});

test('structure environment: overlapping swings are sideways (warn, or no trade with sideways: block)', () => {
  // an expanding range: each swing high higher and each swing low lower
  const legs = [];
  for (let k = 0; k < 6; k++) legs.push([150 + 8 * k, 24], [100 - 8 * k, 24]);
  legs.push([125, 12]);
  const bars = path(125, legs);
  // on the week range (high 158 then low 60, price back at 125): the 1h swings of an expanding range are unclear,
  // which the older swing rule refuses before it ever gets to the environment
  const warn = envAt(bars, bars.length - 1, { range: 'week' });
  assert.equal(warn.state, 'warn', warn.text);
  assert.match(warn.text, /4h sideways: the swings overlap \(higher high, lower low\), so only a fade of the range's edge/);
  const block = envAt(bars, bars.length - 1, { range: 'week', sideways: 'block' });
  assert.equal(block.state, 'fail');
  assert.match(block.text, /4h sideways: .*no trade/);
});

test('structure environment, chopRule day (older): a quiet last day is choppy, no trade', () => {
  const bars = path(100, [...STAIRS, [281, 24]]);
  const quiet = path(bars.at(-1).close, [[bars.at(-1).close + 0.2, 24]]).map((b, k) => ({ ...b, time: bars.at(-1).time + (k + 1) * H }));
  const env = envAt([...bars, ...quiet], undefined, { chopRule: 'day' });
  assert.equal(env.state, 'fail');
  assert.match(env.text, /choppy: the last day's range is 0\.\d\d× a normal day's/);
});

test('structure environment, chopRule hour (default): a tight AND thin last hour is choppy, no trade', () => {
  assert.equal(AR_STRATEGY_DEFAULTS.chopRule, 'hour');
  assert.equal(AR_STRATEGY_DEFAULTS.chopVolume, 0.8);
  assert.equal(AR_STRATEGY_DEFAULTS.breakHolds, true);
  assert.equal(AR_STRATEGY_DEFAULTS.equalSwings, 0.25);
  const bars = path(100, STAIRS);
  const k = bars.length - 1;
  const last = bars[k];
  const mid = (last.open + last.close) / 2;
  const withLast = (b) => [...bars.slice(0, k), b];
  // the same hour, a tenth as wide and on a tenth of the volume
  const dead = envAt(withLast(bar(last.time, mid, mid + 0.05, mid - 0.05, mid, 10)));
  assert.equal(dead.state, 'fail');
  assert.match(dead.text, /choppy: \d\d:\d\d–\d\d:\d\d ranged 0\.\d\d× and traded 0\.10× the usual for that hour, no room for the reward, no trade/);
  // tight on ordinary volume is not choppy, unless volume is not asked for
  const tight = withLast(bar(last.time, mid, mid + 0.05, mid - 0.05, mid, 100));
  assert.doesNotMatch(envAt(tight).text, /choppy/);
  assert.match(envAt(tight, k, { chopVolume: 0 }).text, /choppy: \d\d:\d\d–\d\d:\d\d ranged 0\.\d\d× the usual for that hour/);
  // thin but as wide as usual is not choppy either
  assert.doesNotMatch(envAt(withLast({ ...last, volume: 10 })).text, /choppy/);
  // too few earlier days to compare volume with: a tight range alone
  const young = runAr(withLast(bar(last.time, mid, mid + 0.05, mid - 0.05, mid, 10)), { timeZone: TZ, chartSecs: H, volumeSince: last.time - 86400, cfg: STRUCT });
  assert.match(young.reads[k].checks.environment.text, /choppy: .* \(volume not compared: too few earlier days\) the usual for that hour/);
});

test('structure environment, no look-ahead: any prefix gives the same checklist', () => {
  const bars = path(100, [...STAIRS, [200, 30], [260, 20]]);
  const full = runAr(bars, { timeZone: TZ, chartSecs: H, cfg: STRUCT });
  for (let k = 40; k <= bars.length; k += 13) {
    const part = runAr(bars.slice(0, k), { timeZone: TZ, chartSecs: H, cfg: STRUCT });
    assert.deepEqual(part.reads[k - 1].checks.environment, full.reads[k - 1].checks.environment, `k=${k}`);
  }
});

test('minVolume: off by default; below the usual volume for the time of day fails the environment', () => {
  const bars = path(100, STAIRS);
  const k = bars.length - 1;
  const off = envAt(bars);
  assert.equal(AR_STRATEGY_DEFAULTS.minVolume, 0);
  assert.doesNotMatch(off.text, /volume/);
  const thin = envAt(bars, k, { minVolume: 1.5 });
  assert.equal(thin.state, 'fail');
  assert.match(thin.text, /volume 1\.00× usual for \d\d:\d\d–\d\d:\d\d: low participation \(below 1\.5×, our threshold\), no trade/);
  const ok = envAt(bars, k, { minVolume: 0.8 });
  assert.equal(ok.state, off.state);
  assert.equal(ok.text, `${off.text} · volume 1.00× usual for ${ok.text.match(/for (\S+)$/)[1]}`);
  // nothing earlier to compare with: a warning, not a block
  const since = runAr(bars, { timeZone: TZ, chartSecs: H, volumeSince: bars[k].time - 86400, cfg: { ...STRUCT, minVolume: 0.8 } });
  assert.equal(since.reads[k].checks.environment.state, 'warn');
  assert.match(since.reads[k].checks.environment.text, /volume not checked: fewer than 5 earlier days to compare/);
});

// ── location: week range + latest intraday swing (range: 'both', the default since 2026-11-26) ──

// the staircase, then a rally 280 → 340 and a pull-back to 292 (inside that leg's 0.705–0.886 zone, 297.7–286.8),
// then up again: far above the week range's own discount zone
const LEG_PULLBACK = path(100, [...STAIRS, [340, 24], [292, 12], [345, 10]]);

test('range both: trades the latest intraday swing zone the week range alone never reaches', () => {
  const both = runAr(LEG_PULLBACK, { timeZone: TZ, chartSecs: H, cfg: { ...STRUCT, range: 'both', entry: 'close' } });
  const week = runAr(LEG_PULLBACK, { timeZone: TZ, chartSecs: H, cfg: { ...STRUCT, range: 'week', entry: 'close' } });
  const onLeg = (x) => x.target > 340 && x.target < 341; // the rally's high, 340.30 with its wick
  const t = both.trades.find(onLeg);
  assert.ok(t, JSON.stringify(both.skips.slice(-5)));
  assert.equal(t.dir, 'long');
  assert.ok(t.entry > 286 && t.entry < 305, `entry ${t.entry}`);
  assert.ok(!week.trades.some(onLeg), 'the week range alone has no zone there');
  const touch = both.reads[t.touchIndex].checks;
  assert.match(touch.location.text, /swing 279\.70 .* also watching the week range discount zone/);
  assert.match(touch.environment.text, /^intraday swing up; 4h trending up/);
});

test('range both, no look-ahead: any prefix gives the same checklist and finished trades', () => {
  const cfg = { ...STRUCT, range: 'both', entry: 'close' };
  const full = runAr(LEG_PULLBACK, { timeZone: TZ, chartSecs: H, cfg });
  for (let k = 60; k <= LEG_PULLBACK.length; k += 11) {
    const part = runAr(LEG_PULLBACK.slice(0, k), { timeZone: TZ, chartSecs: H, cfg });
    assert.deepEqual(part.reads[k - 1].checks, full.reads[k - 1].checks, `k=${k}`);
    const done = (r) => r.trades.filter((t) => t.exitIndex != null && t.exitIndex < k - 1).map((t) => JSON.stringify(t));
    assert.deepEqual(done(part), done(full));
  }
});

test('absorbAt zone + video rule, no look-ahead: any prefix gives the same checklist and finished trades', () => {
  const { bars, footprints } = flowScenario();
  const cfg = { absorbAt: 'zone', flowRule: 'video', confirmWithin: 12, entry: 'close' };
  const full = runFlow(bars, footprints, cfg);
  for (let cut = 10; cut <= bars.length; cut += 1) {
    const part = runFlow(bars.slice(0, cut), footprints.slice(0, cut), cfg);
    assert.deepEqual(part.reads, full.reads.slice(0, cut), `reads differ at cut ${cut}`);
    const done = (ts) => ts.filter((t) => t.exitIndex != null && t.exitIndex < cut);
    assert.deepEqual(done(part.trades), done(full.trades), `trades differ at cut ${cut}`);
  }
});

test('legRule structure: an inner pull-back swing does not replace the day’s leg; latest does', () => {
  // the staircase, a rally 280 → 340, a pull-back to 310, a lower high at 330 (inside the leg), then a fall to 296:
  // into the 280 → 340 leg's zone (297.7–286.8), straight through the 310 → 330 swing's zone
  const bars = path(100, [...STAIRS, [340, 24], [310, 8], [330, 8], [296, 12]]);
  const loc = (legRule) =>
    runAr(bars, { timeZone: TZ, chartSecs: H, cfg: { ...STRUCT, legRule, entry: 'close' } }).reads.at(-1).checks.location.text;
  assert.match(loc('structure'), /price reached the discount zone \(long\).* swing 279\.70 .*→ 340\.30/, loc('structure'));
  assert.match(loc('latest'), /long zone cancelled · swing 309\.70 .*→ 330\.30/, loc('latest'));
});

test("flowRule tree, no look-ahead: any prefix gives the same checklist and finished trades", () => {
  const { bars, footprints } = flowScenario();
  for (const cfg of [{ flowRule: 'tree', entry: 'close' }, { flowRule: 'tree', entry: 'pullback', confirmWithin: 12 }]) {
    const full = runFlow(bars, footprints, cfg);
    for (let cut = 10; cut <= bars.length; cut += 1) {
      const part = runFlow(bars.slice(0, cut), footprints.slice(0, cut), cfg);
      assert.deepEqual(part.reads, full.reads.slice(0, cut), `reads differ at cut ${cut}`);
      const done = (ts) => ts.filter((t) => t.exitIndex != null && t.exitIndex < cut);
      assert.deepEqual(done(part.trades), done(full.trades), `trades differ at cut ${cut}`);
    }
  }
});


test('gamma off (context only) decides nothing: same trades as without snapshots, the location line names the levels', () => {
  const bars = segments(200, [...HVL_FAIL, [150, 6], [100, 8], [125, 5], [90, 6]]);
  const snaps = [tanuki(T0 + 8 * H), tanuki(T0 + 20 * H, { flip: 160, puts: [100, 120] })];
  const opts = (gamma) => ({ timeZone: TZ, chartSecs: H, gamma, cfg: { ...ALL_DAY, entry: 'close', gamma: 'off', gammaFresh: 1e7 } });
  const withSnaps = runAr(bars, opts(snaps));
  const without = runAr(bars, opts(undefined));
  const strip = (ts) => ts.map(({ gamma, ...t }) => t);
  assert.deepEqual(strip(withSnaps.trades), strip(without.trades));
  assert.deepEqual(withSnaps.skips, without.skips);
  assert.deepEqual(withSnaps.reads.map((r) => r.checks.location.state), without.reads.map((r) => r.checks.location.state));
  assert.ok(withSnaps.reads.some((r) => /gamma context: /.test(r.checks.location.text)));
  for (const t of withSnaps.trades) if (t.gamma) assert.equal(t.gamma.fresh, true);
});

// ── gamma "as he trades it" (2026-11-29): wall zones to the next labelled strike; the location is where price is now ──
test('wallZoneEdge: the labelled strike next to a wall on its far side (his P1 "zone"), else none', () => {
  const s = tanuki(T0, { puts: [120], calls: [230], stacks: [{ strike: 110, labels: ['nPV', 'PV', 'Ab2'] }, { strike: 240, labels: ['CV'] }] });
  assert.equal(wallZoneEdge(s, 'nearest', 120, 'up'), 110, 'a long at the put wall: the strike below it');
  assert.equal(wallZoneEdge(s, 'nearest', 230, 'down'), null, 'one label is not a zone (two or more: our number)');
  assert.equal(wallZoneEdge(tanuki(T0, { puts: [120], calls: [230] }), 'nearest', 120, 'up'), null, 'no labelled strike next to it');
});

test('gamma level, his P1 zone (22 Jul): a dip below the band but above the next labelled strike is not acceptance', () => {
  // rises 100 → 150, drops to 112 (8 under P1 120, past its ±0.5 ATR band), then rallies to 185 through the HVL at 180
  const bars = segments(100, [[150, 10], [112, 6], [185, 11]]);
  const zone = tanuki(T0 + 8 * H, { flip: 180, puts: [120], calls: [230], stacks: [{ strike: 110, labels: ['nPV', 'PV', 'Ab2'] }] });
  const { trades, skips, reads } = runL(bars, [zone]);
  assert.equal(trades.length, 1, JSON.stringify(skips));
  const t = trades[0];
  assert.deepEqual([t.dir, t.gamma.at, t.gamma.level, t.target], ['long', 'P1', 'HVL', 180]);
  assert.ok(t.stop < 112, `stop ${t.stop} below the low of the failed push`);
  assert.ok(reads.some((r) => /P1 120\.00/.test(r.checks.location.text)));
  // the same day without the labelled strike: the close under P1's band is acceptance, the long idea is cancelled
  const band = runL(bars, [tanuki(T0 + 8 * H, { flip: 180, puts: [120], calls: [230] })]);
  assert.ok(!band.trades.some((x) => x.gamma?.at === 'P1'), JSON.stringify(band.trades.map((x) => x.gamma?.at)));
});

test('gamma levels: a location price has left gives way to the zone price is in now (the 26 Nov fix)', () => {
  // under the HVL at 180 the buyers push to 179 (the short idea becomes the location), then price falls away without
  // the short confirming (the fall is bought: positive delta), wicks into P1 at 120 where sellers hit it and fail (a
  // hammer with negative delta), and rallies. The short stays alive (no flip, not expired) while price is at P1.
  const bars = segments(200, [[150, 10], [179, 6], [140, 2], [131, 1], [185, 11]]);
  const fps = colourFootprints(bars);
  const at = (k, delta) => (fps[W + k] = { ...fps[W + k], delta });
  at(16, 30);
  at(17, 30);
  bars[W + 18] = { ...bars[W + 18], low: 121 };
  at(18, -40);
  const snaps = [tanuki(T0 + 8 * H, { flip: 180, puts: [120], calls: [230] })];
  const r = runArStrategy(bars, { footprints: fps, timeZone: TZ, chartSecs: H, gamma: snaps, cfg: { ...ALL_DAY, entry: 'close', gamma: 'levels', gammaFresh: 1e7, breakeven: 0, trail: 'off', ...OLD_GAMMA } });
  assert.ok(!r.trades.some((x) => x.dir === 'short'), 'the short under the HVL never confirmed');
  const long = r.trades.find((x) => x.dir === 'long');
  assert.ok(long, JSON.stringify(r.skips));
  assert.deepEqual([long.gamma.at, long.gamma.level, long.target, long.confirmIndex], ['P1', 'HVL', 180, W + 19]);
  assert.match(r.reads[W + 18].checks.location.text, /^price reached P1 120\.00 \(put wall\) from above/);
});

test('continuation (stacked-imbalance retest): stack candle at the zone, next candle pulls back into the stack, holds, flips → trade; stop past the stack candle', () => {
  const scenario = (retestLow, zone = {}) => {
    const bars = segments(50, UP);
    const r = bars[W + 41];
    bars[W + 41] = bar(r.time, 129, 140, retestLow, 138); // pulls back from 129 into the 112–115 stack, closes 138
    const stack = { index: W + 40, side: 'buy', lo: 112, hi: 115, rows: 3, usedAt: null, estimated: false, ...zone };
    return { bars, stacks: { zones: [stack], covered: bars.map(() => true) } };
  };
  const go = (s, cfg = {}) => runAr(s.bars, { timeZone: TZ, chartSecs: H, stacks: s.stacks, cfg: { ...ALL_DAY, continuation: 'only', entry: 'close', ...cfg } });

  const ok = go(scenario(113));
  assert.equal(ok.trades.length, 1, JSON.stringify(ok.reads.slice(W + 39, W + 42).map((r) => r.checks.confirmation.text)));
  const t = ok.trades[0];
  assert.equal(t.confirmIndex, W + 41);
  assert.equal(t.flow.model, 'continuation');
  assert.equal(t.flow.absorbIndex, W + 40);
  assert.deepEqual(t.flow.stack, { lo: 112, hi: 115, rows: 3 });
  assert.equal(t.entry, 138);
  assert.equal(t.entryRule, 'close');
  assert.ok(t.stop < 110 && t.stop > 105, `stop ${t.stop} just under the stack candle's low 110`);
  assert.match(ok.reads[W + 41].checks.confirmation.text, /^continuation: 3-row buy stack 112\.00–115\.00/);

  // a limit at the stack's edge instead: price runs from 138 and never comes back to 115, so it never fills
  // ("sometimes ... price just runs. And if that happens, I just let it go")
  assert.equal(go(scenario(113), { contEntry: 'stack' }).trades.length, 0);
  const back = scenario(113);
  const n = back.bars[W + 42];
  back.bars[W + 42] = bar(n.time, 138, 150, 114.5, 148); // the next candle comes back to the stack's top
  const lim = go(back, { contEntry: 'stack' });
  assert.equal(lim.trades[0]?.entryRule, 'stack');
  assert.equal(lim.trades[0]?.entry, 115);

  // the retest trades through the stack (below 112 − one row): no trade, with the reason
  const through = go(scenario(110.5));
  assert.equal(through.trades.length, 0);
  assert.match(through.reads[W + 41].checks.confirmation.text, /pull-back traded through it/);
  // contHold 'candle': the same retest only has to hold the stack candle's low (110) and close back above the stack
  const loose = go(scenario(110.5), { contHold: 'candle' });
  assert.equal(loose.trades.length, 1);
  assert.equal(loose.trades[0].confirmIndex, W + 41);
  assert.equal(go(scenario(109.5), { contHold: 'candle' }).trades.length, 0, 'below the stack candle low: no trade');
  // too few rows for `contRows`, or a stack estimated from 1-minute bars: no trade
  assert.equal(go(scenario(113), { contRows: 4 }).trades.length, 0);
  assert.equal(go(scenario(113, { estimated: true })).trades.length, 0);
  // off by default: the reversal alone, as before
  const off = runAr(scenario(113).bars, { timeZone: TZ, chartSecs: H, stacks: scenario(113).stacks, cfg: { ...ALL_DAY, entry: 'close' } });
  assert.ok(off.trades.every((x) => x.flow?.model !== 'continuation'));
});

test('big trades from recorded volume steps: one price, ≥ minX × the median step before it, no look-ahead', () => {
  const bars = [bar(0, 1, 2, 0, 1), bar(60, 1, 2, 0, 1)];
  const small = Array.from({ length: 60 }, (_, k) => ({ t: k * 500, p: 1, from: 1, vol: 10, side: 'buy' }));
  const tape = [...small, { t: 61_000, p: 1.5, from: 1.5, vol: 300, side: 'sell' }, { t: 62_000, p: 1.5, from: 1.2, vol: 400, side: 'buy' }, { t: 63_000, p: 1.5, from: 1.5, vol: 150, side: 'buy' }];
  const out = bigTradesByCandle(bars, 60, tape, 20);
  assert.equal(out[0].length, 0);
  // 300 = 30× the median 10 → big; 400 swept 1.2 → 1.5 (not one price) → no; 150 = 15× → below 20×
  assert.deepEqual(out[1].map((x) => [x.p, x.vol, x.side, x.x]), [[1.5, 300, 'sell', 30]]);
});

test('continuation, big-trade model: a big buy inside the stack candle body, then a retest that holds and flips → trade', () => {
  const scenario = (bigAt) => {
    const bars = segments(50, UP);
    const r = bars[W + 41];
    bars[W + 41] = bar(r.time, 129, 140, 113, 138);
    const t0 = bars[W + 40].time * 1000;
    const small = Array.from({ length: 80 }, (_, k) => ({ t: t0 - 100_000 + k * 1000, p: 112, from: 112, vol: 10, side: 'buy' }));
    return { bars, tape: [...small, { t: t0 + 60_000, p: bigAt, from: bigAt, vol: 300, side: 'buy' }] };
  };
  const go = (sc, cfg = {}) => runAr(sc.bars, { timeZone: TZ, chartSecs: H, tape: sc.tape, cfg: { ...ALL_DAY, continuation: 'only', contSignal: 'bigTrade', entry: 'close', ...cfg } });
  const ok = go(scenario(113));
  assert.equal(ok.trades.length, 1, JSON.stringify(ok.reads.slice(W + 40, W + 42).map((r) => r.checks.confirmation.text)));
  assert.equal(ok.trades[0].confirmIndex, W + 41);
  assert.deepEqual(ok.trades[0].flow.stack, { lo: 113, hi: 113, rows: 0, bigVol: 300 });
  assert.match(ok.reads[W + 41].checks.confirmation.text, /^continuation: 1 big buy trade \(300, up to 30× usual\) at 113\.00/);
  // at the top of the candle ("I don't really want to see the big trade printing right at the top"): no trade
  assert.equal(go(scenario(128)).trades.length, 0);
  // a higher threshold than its size: no trade; the stack model ignores the tape
  assert.equal(go(scenario(113), { contBigX: 40 }).trades.length, 0);
  assert.equal(go(scenario(113), { contSignal: 'stack' }).trades.length, 0);
});

test('big trades: the median restarts each session, so many days of ticks (chart) and one day (trader) agree', () => {
  const day1 = Array.from({ length: 100 }, (_, k) => ({ t: k * 1000, p: 1, from: 1, vol: 1000, side: 'buy' }));
  const d2 = 86_400_000;
  const day2 = Array.from({ length: 60 }, (_, k) => ({ t: d2 + k * 1000, p: 1, from: 1, vol: 10, side: 'buy' }));
  const big = { t: d2 + 70_000, p: 1, from: 1, vol: 300, side: 'buy' };
  const bars = [bar(d2 / 1000, 1, 2, 0, 1)];
  const many = bigTradesByCandle(bars, 300, [...day1, ...day2, big], 20)[0];
  const one = bigTradesByCandle(bars, 300, [...day2, big], 20)[0];
  assert.deepEqual(many, one);
  assert.equal(one.length, 1, '300 = 30× the session median 10 (yesterday’s 1,000s do not count)');
});

test('continuation with contWithin 2: when the nearest stack candle\'s retest fails, the older stack candle is still tried', () => {
  const bars = segments(50, UP);
  const m = bars[W + 41];
  bars[W + 41] = bar(m.time, 129, 148, 115, 146); // dips back to the zone, then closes strongly up with its own stack
  const n = bars[W + 42];
  bars[W + 42] = bar(n.time, 130, 138, 126, 134); // through the W+41 stack (140–143), into and above the W+40 one (124–127)
  const zones = [
    { index: W + 40, side: 'buy', lo: 124, hi: 127, rows: 3, usedAt: null, estimated: false },
    { index: W + 41, side: 'buy', lo: 140, hi: 143, rows: 3, usedAt: null, estimated: false },
  ];
  const go = (cfg) => runAr(bars, { timeZone: TZ, chartSecs: H, stacks: { zones, covered: bars.map(() => true) }, cfg: { ...ALL_DAY, continuation: 'only', entry: 'close', ...cfg } });
  const two = go({ contWithin: 2 });
  assert.equal(two.trades.length, 1, JSON.stringify([two.reads.slice(W + 40, W + 43).map((r) => r.checks.confirmation.text), two.skips.filter((k) => k.index >= W + 40)]));
  assert.equal(two.trades[0].confirmIndex, W + 42);
  assert.deepEqual(two.trades[0].flow.stack, { lo: 124, hi: 127, rows: 3 });
  // within 1: only the W+41 stack is looked at, and the retest went through it
  const one = go({ contWithin: 1 });
  assert.equal(one.trades.length, 0);
  assert.match(one.reads[W + 42].checks.confirmation.text, /140\.00–143\.00.*pull-back traded through it/);
});

test("flowRule 'range': an equal low is the low holding, not a new low (double bottom)", () => {
  // the pull-back's last red candle reaches 110 and the next candle opens there and closes up: its low equals the
  // low. That green candle is the shift, so it confirms at once; it must not count as more selling at a "new" low
  // (2026-12-09: NIFTY 5m 23 Nov, 11:00 and 11:05 both 25640.00).
  const bars = segments(50, UP);
  const low = W + 39;
  assert.equal(bars[low + 1].low, bars[low].low, 'the scenario has a double bottom');
  const { trades, reads } = run(bars, { entry: 'close', flowRule: 'range' });
  assert.equal(trades.length, 1);
  assert.equal(trades[0].confirmIndex, low + 1);
  assert.match(reads[low + 1].checks.confirmation.text, /held the low 110\.00, then .* delta \+/);
});

test("flowRule 'range2': selling that kept moving price is not absorption; the shift must close past the low candle", () => {
  const bars = segments(50, UP);
  const low = W + 39;
  // v1 confirms on the first candle after the low, whatever it took to get there
  const v1 = run(bars, { entry: 'close', flowRule: 'range' });
  assert.equal(v1.trades.length, 1);
  // a cap of 0: the low candle closed below its own open, so its selling was rewarded and nothing is absorbed
  const strict = run(bars, { entry: 'close', flowRule: 'range2', range2Move: 0 });
  assert.equal(strict.trades.length, 0);
  assert.match(strict.reads[low + 1].checks.confirmation.text, /still being rewarded.*no absorption yet/);
  // a wide cap counts the selling, and the confirming candle is green and closes above the low candle's high
  const wide = run(bars, { entry: 'close', flowRule: 'range2', range2Move: 100 });
  assert.equal(wide.trades.length, 1, wide.reads.slice(low, low + 4).map((r) => r.checks.confirmation.text).join(' | '));
  const t = wide.trades[0];
  assert.ok(t.confirmIndex >= v1.trades[0].confirmIndex);
  assert.ok(bars[t.confirmIndex].close > bars[t.flow.absorbIndex].high && bars[t.confirmIndex].close > bars[t.confirmIndex].open);
  assert.match(wide.reads[t.confirmIndex].checks.confirmation.text, /moved price only .* closed past/);
});

test("range2Entry 'level': the order rests at the low candle's high, and a rally that never pulls back leaves it unfilled", () => {
  const bars = segments(50, UP);
  const cfg = { flowRule: 'range2', range2Move: 100 };
  const close = run(bars, { ...cfg, entry: 'close' });
  assert.equal(close.trades.length, 1);
  const t = close.trades[0];
  const low = bars[t.flow.absorbIndex];
  // the confirming close is above the low candle's high, so the limit has to wait for a pull-back to it
  assert.ok(t.entry > low.high);
  const level = run(bars, { ...cfg, entry: 'close', range2Entry: 'level' });
  // these candles rally straight on: no pull-back, so the order at the level is never filled
  assert.equal(level.trades.length, 0);
  const why = level.skips.find((k) => k.index >= t.confirmIndex && k.step === 'entry');
  assert.ok(why && why.reason.includes(`pull-back to ${low.high.toFixed(2)} never came`), JSON.stringify(level.skips.slice(-2)));
});

test('levelFailure: a touched level that price closed through becomes the same band for the other side, stepped from the close', () => {
  const bar = (i, o, h, l, c) => ({ time: 1_796_000_000 + i * 300, open: o, high: h, low: l, close: c, volume: 100 });
  // price falls to a support at 100 (band 99.5–100.5), buyers bounce to 102 and fail, then it closes through at 98
  const bars = [bar(0, 105, 106, 103, 104), bar(1, 104, 104.5, 100.4, 100.6), bar(2, 100.6, 102, 100, 101), bar(3, 101, 101.5, 99, 99.2), bar(4, 99.2, 99.4, 97.8, 98)];
  const at = { index: 1, price: 100, kind: 'L', confirmedAt: 1 };
  const up = {
    key: 'sPDL|up|1', from: at, to: at, dir: 'up', zoneNear: 100.5, zoneFar: 99.5, farName: "PDL's band", noun: 'session level',
    level: { name: 'PDL', price: 100, strike: 100, kind: 'session', labels: [] }, trades: 0, seen: 4, target: NaN, insideValue: null,
    touchIndex: 1, extremeIndex: 1, flowNoData: false, dead: 'invalidated', deadAt: 4,
  };
  const m = makeFailureLeg(up, bars, 4);
  assert.equal(m.dir, 'down');
  assert.equal(m.fail, true);
  // the band is the same, entered from below: near the bottom, cancelled above the top
  assert.deepEqual([m.zoneNear, m.zoneFar], [99.5, 100.5]);
  // the defence starts the candle after the touch; its extreme is the buyers' failure high (candle 2: 102)
  assert.equal(m.touchIndex, 2);
  assert.equal(m.extremeIndex, 2);
  assert.equal(m.dead, null);
  assert.equal(m.trades, 0);
  assert.equal(m.seen, 4);
  // a resistance broken upward mirrors to a long with the lowest low as its extreme
  const down = { ...up, dir: 'down', zoneNear: 99.5, zoneFar: 100.5, touchIndex: 3, deadAt: 4 };
  const l = makeFailureLeg(down, bars, 4);
  assert.deepEqual([l.dir, l.zoneNear, l.zoneFar, l.touchIndex, l.extremeIndex], ['up', 100.5, 99.5, 4, 4]);
});

test('"recorded ticks" only when every candle the read summed had recorded ticks (estimates on, mixed stretch)', () => {
  // the pull-back touches the zone (115.4) at 111.6, falls two more candles to 108, then turns: the read sums three
  // candles of selling (touch, middle, low) before the confirming one
  const bars = segments(50, [[120, 10], [80, 10], [200, 10], [112, 10], [108, 2], [205, 5]]);
  const cfg = { ...ALL_DAY, entry: 'close', flowRule: 'range', footprint: 'estimates' };
  const all = runAr(bars, { timeZone: TZ, chartSecs: H, cfg });
  assert.equal(all.trades.length, 1);
  const t = all.trades[0];
  const mid = t.touchIndex + 1;
  assert.ok(mid < t.flow.absorbIndex && t.flow.absorbIndex < t.confirmIndex, JSON.stringify([t.touchIndex, t.flow.absorbIndex, t.confirmIndex]));
  assert.equal(t.flow.source, 'ticks');
  assert.match(all.reads[t.confirmIndex].checks.confirmation.text, /\(recorded ticks\)$/);
  // only the middle candle estimated (touch, low and confirming candles recorded): not "recorded ticks" any more
  const fps = colourFootprints(bars).map((f, k) => (k === mid ? { ...f, source: undefined } : f));
  const mixed = runAr(bars, { timeZone: TZ, chartSecs: H, footprints: fps, cfg });
  assert.equal(mixed.trades.length, 1);
  assert.equal(mixed.trades[0].flow.source, 'estimated');
  assert.match(mixed.reads[t.confirmIndex].checks.confirmation.text, /\(estimated footprint\)$/);
});

test('the confirmation window ends with the session: a touch on the last candle does not confirm after the gap', () => {
  const bars = segments(50, UP);
  const base = run(bars, { entry: 'close' });
  assert.equal(base.trades.length, 1);
  const t = base.trades[0];
  // the same candles, but a 16-hour break right after the touch: the touch is the session's last candle
  const gapped = bars.map((b, k) => (k > t.touchIndex ? { ...b, time: b.time + 16 * H } : b));
  const r = run(gapped, { entry: 'close' });
  assert.ok(!r.trades.some((x) => x.touchIndex <= t.touchIndex), JSON.stringify(r.trades.map((x) => [x.touchIndex, x.confirmIndex])));
  assert.ok(
    r.skips.some((x) => x.index === t.touchIndex && x.step === 'confirmation' && /the session ended before a confirmation/.test(x.reason)),
    JSON.stringify(r.skips),
  );
});

test('parallelZones: merging runs keeps one position at a time, renumbers ids and skips the overlapping setup', () => {
  const bars = Array.from({ length: 12 }, (_, i) => bar(T0 + i * H, 100, 101, 99, 100));
  const chk = (state) => ({ state, text: state });
  const read = (index, tradeId, conf = 'wait', loc = 'wait') => ({
    index,
    tradeId,
    checks: { environment: chk('pass'), location: chk(loc), path: chk('warn'), confirmation: chk(conf) },
  });
  const trade = (id, entryIndex, exitIndex, location) => ({
    id, dir: 'long', touchIndex: entryIndex - 1, confirmIndex: entryIndex, entryIndex, entry: 100, stop: 99, target: 103,
    exitIndex, exit: 101, outcome: 'time', stopNow: 99, stopMoves: [], breakevenAt: null, points: 1, r: 1, warnings: [],
    stack: null, entryRule: 'close', flow: null, gamma: null, location,
  });
  // run 0 (Fib): a trade on candles 2–5; run 1 (level): one on 4–6 (overlaps, dropped) and one on 8–9 (kept)
  const fib = { trades: [trade(1, 2, 5, 'fib')], skips: [], pending: null, reads: [read(3, 1), read(8, null)] };
  const lvl = {
    trades: [trade(1, 4, 6, 'pVAH'), trade(2, 8, 9, 'PDH')],
    skips: [],
    pending: null,
    reads: [read(3, null, 'pass', 'pass'), read(8, 2)],
  };
  const m = mergeZoneRuns(bars, [fib, lvl]);
  assert.deepEqual(m.trades.map((t) => [t.id, t.entryIndex, t.location]), [[1, 2, 'fib'], [2, 8, 'PDH']]);
  assert.equal(m.skips.length, 1);
  assert.match(m.skips[0].reason, /already in a trade from another location.*pVAH/);
  // candle 3: the run holding the merged trade wins over a run further along; candle 8: the level run's trade, renumbered
  assert.equal(m.reads.find((r) => r.index === 3).tradeId, 1);
  assert.equal(m.reads.find((r) => r.index === 8).tradeId, 2);
});

test('parallelZones: allowOverlap keeps overlapping and same-candle trades; the dropped ones name what held them', () => {
  const bars = Array.from({ length: 12 }, (_, i) => bar(T0 + i * H, 100, 101, 99, 100));
  const trade = (id, entryIndex, exitIndex, location) => ({
    id, dir: 'long', touchIndex: entryIndex - 1, confirmIndex: entryIndex, entryIndex, entry: 100, stop: 99, target: 103,
    exitIndex, exit: 101, outcome: 'time', stopNow: 99, stopMoves: [], breakevenAt: null, points: 1, r: 1, warnings: [],
    stack: null, entryRule: 'close', flow: null, gamma: null, location,
  });
  const a = { trades: [trade(1, 2, 8, 'pPOC')], skips: [], pending: null, reads: [] };
  const b = { trades: [trade(1, 2, 8, 'wVAH'), trade(2, 5, 6, 'PDH')], skips: [], pending: null, reads: [] };
  const off = mergeZoneRuns(bars, [a, b]);
  assert.deepEqual(off.trades.map((t) => t.location), ['pPOC']);
  const busy = off.ends.filter((e) => e.why === 'busy');
  assert.equal(busy.length, 2);
  assert.match(busy.find((e) => e.where === 'wVAH').note, /same trade.*pPOC/i);
  assert.match(busy.find((e) => e.where === 'PDH').note, /Another trade was open.*pPOC/);
  const on = mergeZoneRuns(bars, [a, b], { allowOverlap: true });
  assert.deepEqual(on.trades.map((t) => [t.id, t.location]), [[1, 'pPOC'], [2, 'wVAH'], [3, 'PDH']]);
  assert.equal(on.ends.filter((e) => e.why === 'busy').length, 0);
});

test('parallelZones: a trade entering on the candle the last one exited is kept (a same-level re-entry)', () => {
  const bars = Array.from({ length: 12 }, (_, i) => bar(T0 + i * H, 100, 101, 99, 100));
  const trade = (id, entryIndex, exitIndex, location) => ({
    id, dir: 'long', touchIndex: entryIndex - 1, confirmIndex: entryIndex, entryIndex, entry: 100, stop: 99, target: 103,
    exitIndex, exit: 101, outcome: 'trail', stopNow: 99, stopMoves: [], breakevenAt: null, points: 1, r: 1, warnings: [],
    stack: null, entryRule: 'close', flow: null, gamma: null, location,
  });
  // one run: out at candle 5, back in at candle 5 (TCS 9 Dec: out 12:50, in 12:50); a trade still open at 5 is refused
  const gamma = { trades: [trade(1, 2, 5, 'C1'), trade(2, 5, 8, 'C1')], skips: [], pending: null, reads: [] };
  const level = { trades: [trade(1, 6, 7, 'PDH')], skips: [], pending: null, reads: [] };
  const m = mergeZoneRuns(bars, [gamma, level]);
  assert.deepEqual(m.trades.map((t) => [t.entryIndex, t.location]), [[2, 'C1'], [5, 'C1']]);
  assert.equal(m.skips.length, 1);
  assert.match(m.skips[0].reason, /PDH/);
});

test('parallelZones off, or one location source on: the same run as before', () => {
  const bars = Array.from({ length: 40 }, (_, i) => bar(T0 + i * H, 100 + i, 101 + i, 99 + i, 100.5 + i));
  const base = runArStrategy(bars, { timeZone: TZ, chartSecs: H });
  const one = runArStrategy(bars, { timeZone: TZ, chartSecs: H, cfg: { parallelZones: true, gammaLocations: false } });
  assert.deepEqual(one, base);
});

// ── range edges as a location (`rangeEdges`, off by default) ──

// ── market read options (2026-12-18): structure timeframe, extended-move measure, sideways edges, Choppiness Index ──

test('structTf: the structure read is made on the chosen candles and the checklist names them; 4h stays the default', () => {
  assert.deepEqual(
    [AR_STRATEGY_DEFAULTS.structTf, AR_STRATEGY_DEFAULTS.counterMeasure, AR_STRATEGY_DEFAULTS.counterAnchor, AR_STRATEGY_DEFAULTS.sideways, AR_STRATEGY_DEFAULTS.ibRead],
    [14400, 'side', 'close', 'block', false],
  );
  const bars = path(100, STAIRS);
  assert.match(envAt(bars).text, /4h trending up: higher highs and higher lows · 1h /);
  assert.match(envAt(bars, undefined, { structTf: 7200 }).text, /2h trending (up|down)|2h sideways/);
  // on 1-hour candles the 1h is the read itself, so it is not shown a second time
  const one = envAt(bars, undefined, { structTf: 3600 }).text;
  assert.match(one, /; 1h (trending|sideways)/);
  assert.doesNotMatch(one, / · 1h /);
  // 0 (an older saved setting) means the default
  assert.equal(envAt(bars, undefined, { structTf: 0 }).text, envAt(bars).text);
});

test('chopRule index: the Choppiness Index is 100 on candles going nowhere and 0 on a straight line, and refuses at chopIndex', () => {
  const flat = Array.from({ length: 20 }, (_, i) => bar(T0 + i * H, 100, 101, 100, i % 2 ? 100 : 101));
  const line = Array.from({ length: 20 }, (_, i) => bar(T0 + i * H, 100 + i, 101 + i, 100 + i, 101 + i));
  assert.ok(Math.abs(choppiness(flat).at(-1) - 100) < 1e-9);
  assert.ok(Math.abs(choppiness(line).at(-1)) < 1e-9);
  assert.equal(choppiness(flat)[13], null, 'needs n candles before it');
  // a window that spans a session break is not read
  const gapped = flat.map((b, i) => (i >= 12 ? { ...b, time: b.time + 20 * H } : b));
  assert.equal(choppiness(gapped).at(-1), null);
  // once 14 candles have traded after the break it reads again
  assert.ok(choppiness([...gapped, ...flat.map((b) => ({ ...b, time: b.time + 60 * H }))]).at(-1) > 99);
  // in the strategy: the staircase, then 16 hours inside one point
  const bars = path(100, STAIRS);
  const end = bars.at(-1);
  const quiet = Array.from({ length: 16 }, (_, i) => bar(end.time + (i + 1) * H, end.close, end.close + 1, end.close, i % 2 ? end.close : end.close + 1));
  const env = envAt([...bars, ...quiet], undefined, { chopRule: 'index' });
  assert.equal(env.state, 'fail');
  assert.match(env.text, /choppy: Choppiness Index 100\.0 over the last 14 candles \(61\.8 or more = going nowhere\), no trade/);
  assert.doesNotMatch(envAt(bars, undefined, { chopRule: 'index' }).text, /choppy/);
  assert.doesNotMatch(envAt([...bars, ...quiet], undefined, { chopRule: 'index', chopIndex: 100.5 }).text, /choppy/);
});

/** Hourly candles in sessions with a 14-hour break between them: one [[price, candles], …] list per session. */
function sessionPath(start, days) {
  const out = [];
  let px = start;
  let t = T0;
  for (const legs of days) {
    for (const [to, n] of legs) {
      const step = (to - px) / n;
      for (let s = 0; s < n; s++) {
        const a = px;
        const b = px + step;
        out.push(bar(t, a, Math.max(a, b) + 0.3, Math.min(a, b) - 0.3, b));
        px = b;
        t += H;
      }
    }
    t += 14 * H;
  }
  return out;
}

test('extended move (counterMeasure, counterAnchor): the same rally reads 4.8× the usual move, 1.9× the daily range, 2.5× from the low', () => {
  // 12 sessions that fall 15 and rally 25 (10 up on the day, a 25-point range); then one that falls 15 and rallies 65
  // into the call wall: 50 above the previous close, 65 above its own low
  const days = [];
  let p = 100;
  for (let k = 0; k < 12; k++, p += 10) days.push([[p - 15, 4], [p + 10, 6]]);
  const wall = p + 50;
  days.push([[p - 15, 3], [wall - 1, 8], [wall - 30, 6]]);
  const bars = sessionPath(100, days);
  const snaps = [tanuki(bars.at(-17).time, { flip: 60, calls: [wall], puts: [60] })];
  const go = (cfg = {}) =>
    runAr(bars, {
      timeZone: TZ,
      chartSecs: H,
      gamma: snaps,
      cfg: { ...STRUCT, entry: 'close', gamma: 'levels', gammaFresh: 1e7, breakeven: 0, trail: 'off', gammaPlan: 0, gammaPositiveTarget: 'major', chopRule: 'day', compress: 0, structTf: 3600, gammaCounter: 'extremes', ...cfg },
    });
  const against = (r) => r.trades.map((t) => t.against);
  // as before: the rally from the previous close next to the average rally, which the 10-point days make small
  assert.deepEqual(against(go()), ['1h up · after a 4.79× rally']);
  // next to the average high-low range (25 a day) the same rally is under 2×
  assert.deepEqual(against(go({ counterMeasure: 'adr' })), ['1h up · after a 1.93× rally']);
  assert.deepEqual(against(go({ counterMeasure: 'adr', counterMove: 2 })), [], 'not extended at 2× the daily range');
  // from the day's own low: 65 points next to the usual 25-point rally off a low
  const low = go({ counterAnchor: 'extreme' });
  assert.deepEqual(against(low), ['1h up · after a 2.52× rally']);
  assert.ok(low.reads.some((r) => /the day's rally from the day's low is \d\.\d\d× a normal day's \(needs 1×\): not extended/.test(r.checks.environment.text)));
  // no gap in these sessions, so from the open reads as from the previous close
  assert.deepEqual(against(go({ counterAnchor: 'open' })), ['1h up · after a 4.79× rally']);
  // rank: larger than every one of the 12 earlier sessions
  const rank = go({ counterMeasure: 'rank' });
  assert.deepEqual(against(rank), ['1h up · after a rally larger than 100% of sessions']);
  assert.ok(rank.reads.some((r) => /is larger than \d+% of recent sessions' \(needs 80%\): not extended, no trade/.test(r.checks.environment.text)));
  // the threshold still refuses
  assert.deepEqual(against(go({ counterMove: 6 })), []);
});

test('sideways edges: while the 4h is sideways a level is a location only at the edge of the range; a Fib zone still needs a trend', () => {
  // an expanding range (higher highs, lower lows), then a fall towards its low
  const legs = [];
  for (let k = 0; k < 6; k++) legs.push([150 + 8 * k, 24], [100 - 8 * k, 24]);
  legs.push([125, 12], [64, 14], [90, 6]);
  const bars = path(125, legs);
  const envs = (puts, sideways) =>
    runAr(bars, {
      timeZone: TZ,
      chartSecs: H,
      gamma: [tanuki(bars[250].time, { flip: 300, calls: [300], puts })],
      cfg: { ...STRUCT, range: 'week', entry: 'close', gamma: 'levels', gammaFresh: 1e7, gammaPlan: 0, chopRule: 'day', compress: 0, gammaCounter: 'block', sideways },
    }).reads.slice(250).map((r) => r.checks.environment);
  // a put wall at 65, near the range's low (67.70): a long there is the fade of the edge
  const edge = envs([65], 'edges').filter((c) => /gamma level long; 4h sideways/.test(c.text));
  assert.ok(edge.length > 0);
  assert.ok(edge.every((c) => c.state === 'pass' && /sideways, a fade of the range's edge: P1 is in the lowest 25% of 67\.70–\d+\.\d\d/.test(c.text)), edge[0].text);
  // the same wall with sideways: block is no trade, and with warn it only warns
  assert.ok(envs([65], 'block').some((c) => c.state === 'fail' && /gamma level long; 4h sideways .*: sideways, no trade/.test(c.text)));
  assert.ok(envs([65], 'warn').some((c) => c.state === 'warn' && /sideways, so a fade of the level only/.test(c.text)));
  // a put wall at 115, the middle of the range: refused, with the edge it would need
  const mid = envs([115], 'edges').filter((c) => /gamma level long; 4h sideways/.test(c.text));
  assert.ok(mid.length > 0);
  assert.ok(mid.every((c) => c.state === 'fail' && c.kind === 'sideways' && /P1 is not at the range's edge \(a long needs the lowest 25% of/.test(c.text)), mid[0].text);
  // a Fib zone in a sideways market: no trade, as with block
  const fib = envAt(path(125, legs.slice(0, 13)), undefined, { range: 'week', sideways: 'edges' });
  assert.equal(fib.state, 'fail');
  assert.match(fib.text, /4h sideways: .*no trade \(the edges are for levels; a Fib zone needs a trend\)/);
});

test('ibRead: the first hour next to the usual is words on the environment line and changes no trade', () => {
  // 8 sessions with a 4-point first hour, then one whose first hour is 12 points
  const days = [];
  let p = 100;
  for (let k = 0; k < 8; k++, p += 10) days.push([[p + 4, 1], [p - 5, 3], [p + 10, 6]]);
  days.push([[p + 12, 1], [p + 5, 3], [p + 20, 6]]);
  const bars = sessionPath(100, days);
  const go = (cfg) => runAr(bars, { timeZone: TZ, chartSecs: H, cfg: { ...STRUCT, chopRule: 'day', compress: 0, ...cfg } });
  const off = go({});
  const on = go({ ibRead: true });
  assert.ok(off.reads.every((r) => !/first hour/.test(r.checks.environment.text)));
  assert.match(on.reads.at(-1).checks.environment.text, / · first hour 2\.\d\d× usual \(wide: tends to hold the day's range\)$/);
  // fewer than 5 earlier sessions: nothing is said
  assert.doesNotMatch(on.reads[35].checks.environment.text, /first hour/);
  assert.deepEqual(on.trades, off.trades);
});

test('stacked-imbalance ratio per location: 0 follows stackRatio, an own ratio reads only its own location', () => {
  const d = arStrategyDefaults(TZ);
  for (const k of ['fibFillRatio', 'gammaFillRatio', 'sessionFillRatio', 'valueMigrationFillRatio', 'valueStackFillRatio', 'ibFillRatio']) assert.equal(d[k], 0, k);
  const legs = [{ noun: 'swing' }, { noun: 'gamma level' }, { noun: 'session level' }, { noun: 'session level', vm: true }, { noun: 'session level', vs: true }, { noun: 'ib level' }];
  // an old preset (only stackRatio) gives every location that ratio, 3 and a non-default 4
  assert.deepEqual(legs.map((l) => fillRatioOf({ ...d, stackRatio: 4 }, l)), [4, 4, 4, 4, 4, 4]);
  assert.deepEqual(legs.map((l) => fillRatioOf(d, l)), [3, 3, 3, 3, 3, 3]);
  // an own ratio changes that location only
  assert.deepEqual(legs.map((l) => fillRatioOf({ ...d, gammaFillRatio: 4, valueStackFillRatio: 4 }, l)), [3, 4, 3, 3, 4, 3]);
});

test('stacked-imbalance ratio per location: an old preset trades the same with or without the per-ratio zones', () => {
  const bars = segments(50, UP);
  const base = run(bars, { entry: 'close' }).trades[0];
  const zone = (index) => ({ index, side: 'buy', lo: base.entry - 1, hi: base.entry + 1, rows: 3, usedAt: null, estimated: false });
  const covered = bars.map(() => true);
  const at4 = { zones: [zone(base.confirmIndex)], covered };
  const at3 = { zones: [], covered };
  const go = (opts, cfg) => runAr(bars, { timeZone: TZ, chartSecs: H, ...opts, cfg: { ...ALL_DAY, entry: 'close', requireStack: true, ...cfg } });
  const stacksFor = (r) => (r === 4 ? at4 : at3);
  // old preset: only stackRatio, as a caller built `stacks` for it before the change
  for (const [ratio, set] of [[3, at3], [4, at4]]) {
    const before = go({ stacks: set }, { stackRatio: ratio });
    const after = go({ stacks: set, stacksFor }, { stackRatio: ratio });
    assert.deepEqual(after.trades, before.trades, `stackRatio ${ratio}`);
    assert.deepEqual(after.skips, before.skips, `stackRatio ${ratio}`);
  }
  assert.equal(go({ stacks: at4, stacksFor }, { stackRatio: 4 }).trades.length, 1);
  assert.equal(go({ stacks: at3, stacksFor }, { stackRatio: 3 }).trades.length, 0);
  // the Fib zone's own 4× reads the 4× zones while the continuation ratio stays 3
  assert.equal(go({ stacks: at3, stacksFor }, { stackRatio: 3, fibFillRatio: 4 }).trades.length, 1);
  // another location's ratio does not touch a Fib zone's fill
  assert.equal(go({ stacks: at3, stacksFor }, { stackRatio: 3, gammaFillRatio: 4, sessionFillRatio: 4, ibFillRatio: 4 }).trades.length, 0);
});
