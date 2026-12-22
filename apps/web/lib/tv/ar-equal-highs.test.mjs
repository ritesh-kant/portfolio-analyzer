import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AR_STRATEGY_DEFAULTS, arStrategyDefaults, brokenEqualHighs, eqhTradeOf, equalHighBars, fillRatioOf, finishedAt, insideFibOf, migrateLocations, runArStrategy, valueBiasOf, valueFlipOf } from './ar-strategy.ts';
import { CHART_ONLY_KEYS, traderPart, untestedLive } from './ar-shared.ts';

// `equalHighs` (k41nIqVZaTg 18:53–22:57: "these equal highs that was acting as a resistance and we eventually broke
// through and we are looking to see if price comes down and respects this"). Off by default, so a saved preset (or the
// trader's control doc) trades exactly as before.

const TZ = 'Asia/Kolkata';
const KEYS = ['equalHighs', 'eqhTrade', 'eqhRequireOutside', 'eqhRequireStack', 'eqhFillRatio', 'eqhInsideFib'];

test('equalHighs is off by default on every market, absent from old presets, and chart only', () => {
  for (const d of [AR_STRATEGY_DEFAULTS, arStrategyDefaults(TZ), arStrategyDefaults('America/New_York')]) {
    assert.equal(d.equalHighs, false);
    assert.equal(d.eqhRequireOutside, false);
    assert.equal(d.eqhRequireStack, false);
    assert.equal(d.eqhFillRatio, 0);
    assert.equal(d.eqhInsideFib, false);
    assert.equal(d.eqhTrade, 'k41n');
  }
  assert.deepEqual(Object.keys(migrateLocations({ fibZones: true })).filter((k) => KEYS.includes(k)), []);
  for (const k of KEYS) assert.ok(CHART_ONLY_KEYS.includes(k), k);
  assert.deepEqual(Object.keys(traderPart({ equalHighs: true, eqhRequireStack: true, minRR: 2 })).filter((k) => KEYS.includes(k)), []);
  assert.deepEqual(untestedLive({ minRR: 2 }), []);
  assert.equal(untestedLive({ locVersion: 2 }).includes('equalHighs'), false);
  assert.ok(untestedLive({ locVersion: 2, equalHighs: true }).includes('equalHighs'));
});

test('its own fill ratio and Fib switch; the previous-session settings do not leak in', () => {
  const d = { ...AR_STRATEGY_DEFAULTS, sessionFillRatio: 5, sessionValueBias: 'block', sessionValueFlip: true, sessionInsideFib: true };
  const leg = { noun: 'session level', eq: {} };
  assert.equal(fillRatioOf(d, leg), d.stackRatio);
  assert.equal(fillRatioOf({ ...d, eqhFillRatio: 4 }, leg), 4);
  assert.equal(valueBiasOf(d, leg), 'off');
  assert.equal(valueFlipOf(d, leg), false);
  assert.equal(insideFibOf(d, leg), false);
  assert.equal(insideFibOf({ ...d, eqhInsideFib: true }, leg), true);
  const bare = { ...d };
  delete bare.eqhInsideFib;
  assert.equal(insideFibOf(bare, leg), false);
});

/** Candles from closes: each opens at the last close; `wick[k]` overrides a candle's high / low. */
const candles = (t0, secs, closes, wick = {}) => {
  let prev = closes[0];
  return closes.map((c, k) => {
    const b = { time: t0 + k * secs, open: prev, high: Math.max(prev, c) + 2, low: Math.min(prev, c) - 2, close: c, volume: 100, ...wick[k] };
    prev = c;
    return b;
  });
};
const levels = (bars, n = bars.length, from = 0) => brokenEqualHighs(equalHighBars(bars, 900, TZ), from, n);

test('his 25 Mar 2025 chart (read off the frame at 19:26): one line at about 20,372 along the body tops; wicks do not break it', () => {
  const closes = [
    20320, 20338, 20350, 20371, 20350, 20332, 20322, 20345, 20360, 20374, 20368, 20352, 20344, 20350, // two peaks, then a smaller one
    20367, 20352, 20350, 20372, 20360, 20345, 20336, 20332, 20340, 20343, // third
    20352, 20368, 20350, 20318, 20300, 20306, 20330, 20344, 20357, 20373, 20374, 20386, 20396, 20413, 20428, // fourth, break
  ];
  // the second peak's wick ran to 20,410
  const bars = candles(1742832000, 900, closes, { 9: { high: 20410 } });
  const before = levels(bars, 35); // up to the close at 20,374: still at the highs
  assert.deepEqual(before, []);
  const out = levels(bars);
  assert.equal(out.length, 1);
  assert.ok(Math.abs(out[0].price - 20372) < 2, String(out[0].price));
  assert.deepEqual(out[0].tops, [20371, 20374, 20367, 20372, 20368]);
  assert.equal(bars[out[0].brokenIndex].close, 20386);
});

const T0 = Date.parse('2026-11-02T09:15:00+05:30') / 1000;
const TWO = [100, 110, 120, 110, 100, 95, 105, 119, 110, 100, 95, 105];

test('one high, highs at different prices, and a flat top without a pull-back are not equal highs', () => {
  const up = [115, 130, 140, 150];
  assert.equal(levels(candles(T0, 900, [...TWO, ...up])).length, 1);
  assert.deepEqual(levels(candles(T0, 900, [100, 110, 120, 110, 100, 95, 105, ...up])), []);
  assert.ok(levels(candles(T0, 900, [100, 110, 120, 110, 100, 95, 105, 134, 110, 100, 95, 105, ...up])).every((l) => l.tops.length < 2 || Math.max(...l.tops) - Math.min(...l.tops) <= 8));
  assert.deepEqual(levels(candles(T0, 900, [80, 100, 120, 119, 118, 119.5, 118, 117, ...up])), []);
});

test('broken only by a 15-minute close; a close back below the highs ends it; peaks before the window do not count', () => {
  const wick = candles(T0, 900, [...TWO, 115, 112, 110], { 13: { high: 160 } });
  assert.deepEqual(levels(wick), []);
  const back = candles(T0, 900, [...TWO, 115, 130, 140, 121, 117]);
  assert.equal(levels(back, 16).length, 1);
  assert.deepEqual(levels(back), []);
  const bars = candles(T0, 900, [...TWO, 115, 130, 140]);
  assert.equal(levels(bars).length, 1);
  assert.deepEqual(levels(bars, bars.length, 5), []);
});

test('no look-ahead: a prefix of the candles gives the same levels, and a forming 15-minute candle is not read', () => {
  const closes = [...TWO, 115, 130, 140, 125, 121, 135, 150, 140, 150, 130, 151, 170];
  const bars = candles(T0, 900, closes);
  for (let n = 1; n <= bars.length; n++) assert.deepEqual(levels(bars.slice(0, n)), levels(bars, n), String(n));
  const five = candles(T0, 300, Array.from({ length: 9 }, (_, k) => 100 + k));
  const e = equalHighBars(five, 300, TZ);
  assert.deepEqual(five.map((_, i) => finishedAt(e, five, 300, i)), [0, 0, 1, 1, 1, 2, 2, 2, 3]);
});

/** Weekday NSE sessions of 25 fifteen-minute closes. */
const DAY1 = [...Array(3).fill(80), 100, 110, 120, 110, 100, 95, 105, 119, 110, 100, 95, 100, 98, 100, 98, 100, 98, 100, 98, 100, 98, 100];
const run = (day2, cfg = {}, day2Bars = {}) => {
  const day0 = Array.from({ length: 25 }, (_, k) => 80 + (k % 3));
  const bars = [day0, DAY1, day2].flatMap((d, n) => candles(T0 + n * 86400, 900, d, n === 2 ? day2Bars : {}));
  const r = runArStrategy(bars, { timeZone: TZ, chartSecs: 900, cfg: { locVersion: 2, fibZones: false, gammaLocations: false, equalHighs: true, ...cfg } });
  return { bars, r, text: r.reads.filter((x) => x.index >= 50).map((x) => x.checks.location.text) };
};

test('broken, then back from above: a long location named with its highs; never a short; a close through cancels it for good', () => {
  const up = [105, 118, 135, 150, 160, 150, 140, 124];
  const held = run([...up, 130, 140, 150, ...Array(14).fill(150)]);
  assert.ok(held.text.some((t) => /^broken equal highs EQH 119\.50 \(2 equal highs 120\.00 · 119\.00, broken 11-04 09:45\): long if sellers fail there/.test(t)), held.text[4]);
  assert.ok(held.text.some((t) => /^price reached EQH 119\.50 .* from above \(long if sellers fail there\)/.test(t)));
  assert.ok(held.text.every((t) => !/EQH.*short/.test(t)));
  // before the break nothing is read
  assert.ok(held.text.slice(0, 2).every((t) => !/EQH/.test(t)));
  const lost = run([...up, 90, 130, 150, 160, 122, ...Array(12).fill(150)], { levelFailure: true, sessionLevels: 'off' });
  assert.ok(lost.text.some((t) => /price closed through EQH 119\.50/.test(t)));
  assert.ok(lost.text.slice(10).every((t) => !/long if sellers fail there/.test(t)), lost.text.slice(9).join('\n'));
  const ends = (lost.r.ends ?? []).filter((e) => e.source === 'eqh');
  assert.ok(ends.length === 1 && ends[0].dir === 'long' && !ends[0].flipped, JSON.stringify(ends));
  // off: nothing
  assert.ok(run([...up, ...Array(17).fill(150)], { equalHighs: false }).text.every((t) => !/EQH/.test(t)));
});

test("eqhTrade 'strategy': a confirmed retest is a trade by the shared rules: source eqh, stop below the low, target the high since the break; the same side by side", () => {
  const day2 = [105, 118, 135, 150, 160, 150, 140, 124, 122, 132, 140, 150, 158, 165, ...Array(11).fill(160)];
  const day0 = Array.from({ length: 25 }, (_, k) => 80 + (k % 3));
  // a week of quiet days first, so the 4h read has its candles
  const bars = [...Array(8).fill(day0), DAY1, day2].flatMap((d, n) => candles(T0 + (n - 8) * 86400, 900, d));
  const footprints = bars.map((b) => {
    const d = (b.close >= b.open ? 1 : -1) * 40;
    return { poc: 0, levels: [{ price: Math.min(b.open, b.close), bid: (100 - d) / 2, ask: (100 + d) / 2 }], delta: d, total: 100, step: 1, source: 'ticks' };
  });
  const cfg = { locVersion: 2, fibZones: false, gammaLocations: false, equalHighs: true, eqhTrade: 'strategy', sideways: 'warn', gammaCounter: 'warn', envRule: 'efficiency', envWindow: 6, envWindow4h: 3, chopRule: 'off', flowRule: 'range', entry: 'close', minRR: 0.5, windowStart: 0, windowEnd: 1440 };
  const go = (c) => runArStrategy(bars, { timeZone: TZ, chartSecs: 900, footprints, cfg: { ...cfg, ...c } });
  const r = go({});
  assert.equal(r.trades.length, 1, JSON.stringify(r.skips.slice(-5)));
  const t = r.trades[0];
  assert.equal(t.source, 'eqh');
  assert.equal(t.dir, 'long');
  assert.ok(t.stop < 122 && t.stop > 110, String(t.stop));
  assert.equal(t.target, 162); // the 160 close's high, made after the break
  const par = go({ parallelZones: true, sessionLevels: 'on', sessionInsideFib: false });
  assert.ok(par.trades.some((x) => x.source === 'eqh') || par.skips.some((k) => /EQH/.test(k.reason)));
  assert.deepEqual(go({ equalHighs: false }).trades, []);
});

test('keys absent, off, and an old preset (no locVersion) give identical trades, skips, reads and funnel ends', () => {
  const H = 3600;
  const start = Date.parse('2026-11-02T00:00:00-05:00') / 1000 - 30 * H;
  const bars = [];
  let px = 80;
  let t = start;
  for (const [to, n] of [[110, 15], [50, 15], [120, 10], [80, 10], [200, 10], [110, 10], [205, 5]]) {
    const step = (to - px) / n;
    for (let s = 0; s < n; s++) {
      bars.push({ time: t, open: px, high: Math.max(px, px + step), low: Math.min(px, px + step), close: px + step, volume: 100 });
      px += step;
      t += H;
    }
  }
  const footprints = bars.map((b) => {
    const d = (b.close >= b.open ? 1 : -1) * 40;
    return { poc: 0, levels: [{ price: b.close, bid: (100 - d) / 2, ask: (100 + d) / 2 }], delta: d, total: 100, step: 1, source: 'ticks' };
  });
  const cfg = { windowStart: 0, windowEnd: 1440, flatAt: 99999, envRule: 'efficiency', envWindow: 6, envWindow4h: 3, sideways: 'warn', range: 'swing', entry: 'close' };
  const go = (c) => {
    const { trades, skips, reads, ends } = runArStrategy(bars, { timeZone: 'America/New_York', chartSecs: H, footprints, cfg: c });
    return { trades, skips, reads, ends };
  };
  for (const base of [{ ...cfg, locVersion: 2, fibZones: true, requireOutsideValue: false }, cfg]) {
    const without = go(base);
    assert.ok(without.trades.length >= 1, 'the scenario must trade');
    assert.deepEqual(go({ ...base, equalHighs: false }), without);
    assert.deepEqual(go({ ...base, equalHighs: false, eqhRequireOutside: true, eqhRequireStack: true, eqhFillRatio: 4, eqhInsideFib: true }), without);
    for (const eqhTrade of ['k41n', 'strategy', 'junk']) assert.deepEqual(go({ ...base, equalHighs: false, eqhTrade }), without);
    // a stray value from a hand-edited control doc reads as off
    assert.deepEqual(go({ ...base, equalHighs: 'junk' }), without);
    const par = { ...base, parallelZones: true, sessionLevels: 'on' };
    assert.deepEqual(go({ ...par, equalHighs: false }), go(par));
  }
});

// `eqhTrade: 'k41n'` (default): his own trade, 25 Mar 2025, 15-minute candles, numbers read off the frames at 18:55–20:45:
// the line at 20,372; the 06:30 candle (Pacific) dips to about 20,368 with delta −2K; the 06:45 one to about 20,363, its POC
// row 20,373 on the bid, delta +2K; his limit 20,375, stop 20,361, target the 20,448 high; the 07:00 candle fills him.
const NY = 'America/New_York';
const rows = (r) => {
  const lv = Object.entries(r).map(([p, [bid, ask]]) => ({ price: Number(p), bid, ask }));
  let poc = 0;
  lv.forEach((l, k) => { if (l.bid + l.ask > lv[poc].bid + lv[poc].ask) poc = k; });
  return { poc, levels: lv, delta: lv.reduce((t, l) => t + l.ask - l.bid, 0), total: lv.reduce((t, l) => t + l.bid + l.ask, 0), step: 1, source: 'ticks' };
};
const HIS = [
  ...Array.from({ length: 22 }, (_, k) => 20290 + (k % 3) * 4),
  20320, 20338, 20350, 20371, 20350, 20332, 20322, 20345, 20360, 20374, 20368, 20352, 20344, 20350,
  20367, 20352, 20350, 20372, 20360, 20345, 20336, 20332, 20340, 20343,
  20352, 20368, 20350, 20318, 20300, 20306, 20330, 20344, 20357, 20373, 20374, 20386, 20396, 20413, 20428,
  ...Array.from({ length: 25 }, (_, k) => 20432 + (k % 4) * 3),
];
const DIP = [20437, 20440, 20368, 20396];
const ABS = [20396, 20424, 20363, 20413];
const AFTER = [[20413, 20420, 20371, 20410], [20410, 20435, 20405, 20430], [20430, 20452, 20428, 20450], [20450, 20455, 20440, 20445]];
const ABS_FP = { 20363: [64, 9], 20368: [499, 380], 20373: [1500, 987], 20385: [250, 1100], 20388: [250, 1100], 20400: [400, 1400] };
const his = ({ tail = [DIP, ABS, ...AFTER], fps = {}, cfg = {} } = {}) => {
  const quiet = Array.from({ length: 92 * 4 }, (_, k) => 20290 + (k % 3) * 4);
  const closes = [...quiet, ...HIS];
  // back from the 06:30 Pacific candle, without the daily 17:00–18:00 New York break (it is what separates the sessions)
  const times = [];
  for (let t = Date.parse('2025-03-25T13:30:00Z') / 1000 - 900; times.length < closes.length; t -= 900) if (new Date(t * 1000).getUTCHours() !== 21) times.unshift(t);
  const bars = candles(0, 900, closes, { [quiet.length + 31]: { high: 20410 }, [quiet.length + 70]: { high: 20448 } }).map((b, k) => ({ ...b, time: times[k] }));
  const at = bars.length; // the 06:30 candle
  for (const [open, high, low, close] of tail) bars.push({ time: bars[bars.length - 1].time + 900, open, high, low, close, volume: 100 });
  const footprints = bars.map((b, i) => {
    const own = { 0: { 20395: [6000, 4000] }, 1: ABS_FP, ...fps }[i - at];
    if (own) return rows(own);
    return rows({ [Math.round(Math.min(b.open, b.close))]: b.close >= b.open ? [30, 70] : [70, 30] });
  });
  const r = runArStrategy(bars, { timeZone: NY, chartSecs: 900, footprints, cfg: { locVersion: 2, fibZones: false, gammaLocations: false, equalHighs: true, windowStart: 0, windowEnd: 1440, flatAt: 99999, sideways: 'warn', gammaCounter: 'warn', envRule: 'efficiency', envWindow: 2, envWindow4h: 1, chopRule: 'off', ...cfg } });
  return { r, at, bars, trades: r.trades.filter((t) => t.entryIndex >= at), skips: r.skips.filter((k) => k.index >= at) };
};

test('his 25 Mar 2025 trade end to end: the limit above the POC, the stop below that candle, the high since the break', () => {
  const { r, at, bars, trades, skips } = his();
  assert.equal(new Date(bars[at].time * 1000).toISOString(), '2025-03-25T13:30:00.000Z'); // 06:30 Pacific
  assert.equal(trades.length, 1, JSON.stringify(skips) + r.reads.slice(-6).map((x) => `\n${x.checks.location.text} | ${x.checks.confirmation.text}`).join(''));
  const t = trades[0];
  assert.equal(t.source, 'eqh');
  assert.equal(t.entryRule, 'poc');
  assert.equal(t.confirmIndex, at + 1); // that candle flipped the delta itself: no waiting for the next one
  assert.equal(t.entryIndex, at + 2);
  assert.equal(t.entry, 20374); // his 20,375
  assert.ok(t.stop < 20363 && t.stop > 20358, String(t.stop)); // his 20,361
  assert.equal(t.target, 20448); // his 20,449
  assert.equal(t.outcome, 'target');
  assert.deepEqual(t.stopMoves, []);
  assert.match(r.reads.find((x) => x.index === at + 1).checks.confirmation.text, /absorption at .*POC in the lower wick, on the bid.*delta −2,000 → \+/);
  // the shared exit settings do not touch it, and a missing or stray key is his entry
  for (const cfg of [{ runner: true, breakeven: 0.1, breakevenUnit: 'R', targetR: 1, minRR: 9, entryWait: 0 }, { eqhTrade: undefined }, { eqhTrade: 'junk' }])
    assert.deepEqual(his({ cfg }).trades.map((x) => [x.entry, x.stop, x.target, x.outcome, x.stopMoves.length]), [[t.entry, t.stop, t.target, 'target', 0]], JSON.stringify(cfg));
  assert.equal(eqhTradeOf({}), 'k41n');
  assert.equal(eqhTradeOf({ eqhTrade: 'strategy' }), 'strategy');
});

test('his entry: the next candle may give the flip; no flip, a POC on the ask, in the body or off the level is no trade', () => {
  // the 06:45 candle still sells (−), the 07:00 one closes green with buyers and holds its low; 07:15 fills
  const neg = { 20363: [64, 9], 20373: [3500, 987], 20385: [500, 600], 20400: [400, 500] };
  const tail = [DIP, ABS, [20413, 20424, 20390, 20420], ...AFTER];
  const next = his({ tail, fps: { 1: neg, 2: { 20410: [500, 1500] } } });
  assert.equal(next.trades.length, 1, JSON.stringify(next.skips));
  assert.equal(next.trades[0].confirmIndex, next.at + 2);
  assert.equal(next.trades[0].entry, 20374);
  const none = (fps, t = tail) => assert.deepEqual(his({ tail: t, fps }).trades, [], JSON.stringify(fps));
  none({ 1: neg, 2: { 20410: [1500, 500] } }); // no flip
  none({ 1: { ...ABS_FP, 20373: [987, 1500] }, 2: { 20410: [1500, 500] } }); // POC on the ask
  none({ 1: { 20373: [300, 200], 20400: [1500, 4000] }, 2: { 20410: [1500, 500] } }); // POC in the body
  none({ 1: { 20373: [300, 200], 20391: [1500, 1000], 20400: [100, 1000] }, 2: { 20410: [1500, 500] } }); // POC in the wick, above the level
  // the next candle breaks the absorption candle: "this setup is no longer valid" (21:21)
  none({ 1: neg, 2: { 20410: [500, 1500] } }, [DIP, ABS, [20413, 20424, 20362, 20420], ...AFTER]);
});

test('his entry: "at least a one to two" (20:52): a high nearer than 2R is refused', () => {
  const low = his({ tail: [DIP, [20396, 20424, 20330, 20413], ...AFTER] });
  assert.deepEqual(low.trades, []);
  assert.ok(low.skips.some((k) => /below 2, his least at broken equal highs/.test(k.reason)), JSON.stringify(low.skips));
});
