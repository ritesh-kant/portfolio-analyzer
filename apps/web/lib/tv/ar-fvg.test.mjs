import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AR_STRATEGY_DEFAULTS, arStrategyDefaults, fillRatioOf, FVG_POCKET, fvgGapAt, fvgMode, fvgTradeOf, gammaEnvCheck, migrateLocations, runArStrategy, thinFvg } from './ar-strategy.ts';
import { CHART_ONLY_KEYS, traderPart, untestedLive } from './ar-shared.ts';

// `fvg` (34MhSJsRF_M "You Are Trading the Wrong Fair Value Gaps"): a three-candle gap counts only when it was a thin
// auction, a low-volume node inside the displacement candle; that node is the location (the CE only matters when it
// lines up with it); a close through the gap cancels (k41nIqVZaTg 12:02); the first gap after the range gets priority
// (_tzRTlR0Nxs 2:21; the opening range here); a touch counts only while the thin part is still thin (34Mh 9:25). Off by default, so a saved preset (or the trader's control doc) trades as before.

const TZ = 'Asia/Kolkata';
const KEYS = ['fvg', 'fvgRequireOutside', 'fvgRequireStack', 'fvgFillRatio', 'fvgTrade'];

test('fvg is off by default on every market; a preset without the keys (or with a stray value) reads as off', () => {
  assert.equal(AR_STRATEGY_DEFAULTS.fvg, 'off');
  assert.equal(arStrategyDefaults(TZ).fvg, 'off');
  assert.equal(arStrategyDefaults('America/New_York').fvg, 'off');
  assert.equal(AR_STRATEGY_DEFAULTS.fvgRequireOutside, false);
  assert.equal(AR_STRATEGY_DEFAULTS.fvgRequireStack, false);
  assert.equal(AR_STRATEGY_DEFAULTS.fvgFillRatio, 0);
  assert.equal(AR_STRATEGY_DEFAULTS.fvgTrade, 'strategy');
  assert.equal(fvgTradeOf({}), 'strategy');
  assert.equal(fvgTradeOf({ fvgTrade: 'junk' }), 'strategy');
  assert.equal(fvgTradeOf({ fvgTrade: 'k41n' }), 'k41n');
  assert.equal(fvgMode({}), 'off');
  assert.equal(fvgMode({ fvg: true }), 'off');
  assert.equal(fvgMode({ fvg: 'junk' }), 'off');
  assert.equal(fvgMode({ fvg: 'first' }), 'first');
  assert.equal(fvgMode({ fvg: 'all' }), 'all');
  // an old preset (no locVersion) migrates without gaining or losing any fvg key
  const old = migrateLocations({ fibZones: true });
  for (const k of KEYS) assert.equal(k in old, false, k);
  // a chart test: the chart's own edits never carry it to the live trader, and it is not "untested live" while off
  for (const k of KEYS) assert.ok(CHART_ONLY_KEYS.includes(k), k);
  assert.equal('fvg' in traderPart({ fvg: 'all', fvgRequireStack: true }), false);
  assert.deepEqual(untestedLive({ locVersion: 2 }).filter((k) => k.startsWith('fvg')), []);
  assert.deepEqual(untestedLive({ locVersion: 2, fvg: 'first' }).filter((k) => k.startsWith('fvg')), ['fvg']);
});

test('fill ratio: its own, else stackRatio', () => {
  const d = { ...AR_STRATEGY_DEFAULTS };
  const leg = { noun: 'fvg', fvg: {} };
  assert.equal(fillRatioOf(d, leg), d.stackRatio);
  assert.equal(fillRatioOf({ ...d, fvgFillRatio: 4 }, leg), 4);
  // a config without the key at all
  const bare = { ...d };
  delete bare.fvgFillRatio;
  assert.equal(fillRatioOf(bare, leg), d.stackRatio);
});

const bar = (o, h, l, c, v = 100) => ({ time: 0, open: o, high: h, low: l, close: c, volume: v });

test('fvgGapAt: c1 and c3 wicks do not overlap (1:08); bearish mirrors; overlap is no gap', () => {
  const up = [bar(100, 102, 99, 101.5), bar(101.5, 110, 101.5, 109.5), bar(109.5, 113, 109, 112)];
  assert.deepEqual(fvgGapAt(up, 2), { c1: 0, bullish: true, top: 109, bottom: 102 });
  const down = [bar(112, 113, 109, 109.5), bar(109.5, 109.5, 101, 101.5), bar(101.5, 102, 99, 100)];
  assert.deepEqual(fvgGapAt(down, 2), { c1: 0, bullish: false, top: 109, bottom: 102 });
  const touching = [bar(100, 102, 99, 101.5), bar(101.5, 110, 101.5, 109.5), bar(109.5, 113, 102, 112)];
  assert.equal(fvgGapAt(touching, 2), null);
  assert.equal(fvgGapAt(up, 1), null);
});

/** A tick footprint from {price: volume} rows (step 1). */
const fp = (rows) => {
  const levels = Object.entries(rows).map(([p, v]) => ({ price: Number(p), bid: v / 2, ask: v / 2 }));
  const total = levels.reduce((s, l) => s + l.bid + l.ask, 0);
  return { poc: 0, levels, delta: 0, total, step: 1, source: 'ticks' };
};
const GAP = { c1: 0, bullish: true, top: 109, bottom: 102 };
const THIN = fp({ 101: 50, 102: 40, 103: 30, 104: 20, 105: 2, 106: 25, 107: 35, 108: 45, 109: 50 });
const THICK = fp({ 101: 50, 102: 48, 103: 52, 104: 47, 105: 50, 106: 49, 107: 51, 108: 50, 109: 50 });

test('thinFvg: an air pocket inside the gap makes it thin (4:29, 5:38); volume all through it does not (6:19)', () => {
  const t = thinFvg(GAP, THIN);
  assert.equal(t.lvn, 105.5);
  assert.equal(t.ce, 105.5);
  assert.deepEqual(t.pocket, { lo: 105, hi: 106 });
  assert.deepEqual(t.lvns, [105.5]);
  assert.equal(thinFvg(GAP, THICK), null);
  // no footprint: not judged
  assert.equal(thinFvg(GAP, null), null);
  assert.equal(thinFvg(GAP, undefined), null);
});

test('thinFvg: rows the candle skipped count as 0 (where "volume barely exists"); the node must be inside the gap', () => {
  const skipped = fp({ 101: 50, 102: 40, 103: 30, 106: 25, 107: 35, 108: 45, 109: 50 });
  const s = thinFvg(GAP, skipped);
  assert.deepEqual(s.pocket, { lo: 104, hi: 106 });
  assert.equal(s.lvn, 105.5);
  // a node below the gap (in c1's overlap) does not count
  const low = fp({ 98: 50, 99: 2, 100: 50, 101: 50, 102: 50, 103: 50, 104: 50, 105: 50, 106: 50, 107: 50, 108: 50, 109: 50 });
  assert.equal(thinFvg(GAP, low), null);
  // the threshold is ours (FVG_POCKET of the busiest row): just over it is no pocket
  const peak = 50;
  const at = (x) => fp({ 101: peak, 102: peak, 103: peak, 104: peak, 105: x, 106: peak, 107: peak, 108: peak, 109: peak });
  assert.equal(thinFvg(GAP, at(peak * FVG_POCKET + 1)), null);
  assert.deepEqual(thinFvg(GAP, at(peak * FVG_POCKET)).pocket, { lo: 105, hi: 106 });
  // his low-quality frame (6:19): a lumpy profile all through the move, dips but no row near empty, is not thin
  const lumpy = fp({ 101: 50, 102: 30, 103: 45, 104: 22, 105: 38, 106: 18, 107: 40, 108: 25, 109: 50 });
  assert.equal(thinFvg(GAP, lumpy), null);
});

test('thinFvg: with several pockets, the one nearest the CE', () => {
  const two = fp({ 101: 50, 102: 40, 103: 3, 104: 40, 105: 45, 106: 2, 107: 40, 108: 45, 109: 50 });
  const t = thinFvg(GAP, two);
  assert.deepEqual(t.lvns, [103.5, 106.5]);
  assert.equal(t.lvn, 106.5);
});

/**
 * 15-minute NSE sessions (25 candles from 09:15 IST): flat days around 100, then `last` as explicit [o, h, l, c] candles;
 * `prev` (with `prevFps`) replaces the day before it.
 */
function scenario(last, fps = {}, prev = null, prevFps = {}) {
  const bars = [];
  const footprints = [];
  let day = Date.parse('2026-11-02T09:15:00+05:30') / 1000;
  const starts = [];
  for (let d = 0; d < 3; d++) {
    while ([0, 6].includes(new Date(day * 1000).getUTCDay())) day += 86400;
    starts.push(bars.length);
    const candles = d === 1 && prev ? prev : d < 2 ? Array.from({ length: 25 }, (_, k) => [100, 101 + (k % 3), 99 - (k % 2), 100]) : last;
    candles.forEach(([o, h, l, c], k) => {
      footprints.push(d === 2 && fps[k] ? fps[k] : d === 1 && prev && prevFps[k] ? prevFps[k] : null);
      bars.push({ time: day + k * 900, open: o, high: h, low: l, close: c, volume: 100 });
    });
    day += 86400;
  }
  return { bars, footprints, start: starts[2] };
}

const flat = (n) => Array.from({ length: n }, () => [100, 101, 99, 100]);
// a bullish gap 102–109 made by candles 4–6, up to 115, back into the gap's thin part, then a close below it
const UP_GAP = [
  ...flat(4),
  [100, 102, 99.5, 101.5],
  // the displacement candle's low touches candle 3's high: no earlier, smaller gap
  [101.5, 110, 101, 109.5],
  [109.5, 113, 109, 112],
  [112, 115, 111.5, 114.5],
  [114.5, 115, 112, 114.5],
  [114.5, 115, 112, 114.5],
  [114.5, 115, 104.5, 105],
  [105, 106, 104, 105],
  [105, 105, 100, 100.5],
  ...flat(12),
];

const locations = (last, fps, cfg = {}) => {
  const { bars, footprints, start } = scenario(last, fps);
  const r = runArStrategy(bars, { timeZone: TZ, chartSecs: 900, footprints, cfg: { fibZones: false, gammaLocations: false, fvg: 'all', ...cfg } });
  return { texts: r.reads.filter((x) => x.index >= start).map((x) => x.checks.location.text), r, start };
};

test('a thin bullish gap: its LVN is a long location from the next candle; back to it is the touch; a close through cancels', () => {
  const { texts, r, start } = locations(UP_GAP, { 5: THIN });
  assert.ok(texts.slice(0, 6).every((t) => !/FVG/.test(t)), texts[5]);
  assert.match(texts[6], /^thin FVG FVG LVN 105\.50 \(bullish gap 102\.00–109\.00, thin 105\.00–106\.00, CE 105\.50 inside it\): long if sellers fail there, 6\.00 away \(thin part to the gap’s far edge 102\.00–106\.00\)/);
  assert.match(texts[10], /price is back at the thin part of the gap, FVG LVN 105\.50/);
  assert.match(texts[12], /price closed through FVG LVN 105\.50 .*long idea cancelled/);
  const ends = (r.ends ?? []).filter((e) => e.source === 'fvg' && e.index >= start);
  assert.ok(ends.length >= 1 && ends.every((e) => e.dir === 'long' && !e.flipped), JSON.stringify(ends));
});

test('the touch is price coming back into the thin part (10:05), not only to its thinnest row', () => {
  // candle 10 dips to 105.9: inside the pocket 105–106, above its thinnest row 105.5
  const day = UP_GAP.map((c, k) => (k === 10 ? [114.5, 115, 105.9, 107] : k === 11 ? [107, 108, 106.5, 107.5] : k === 12 ? [107.5, 110, 107, 109] : c));
  const { texts } = locations(day, { 5: THIN });
  assert.match(texts[10], /price is back at the thin part of the gap, FVG LVN 105\.50/);
});

test('a gap with volume all through the displacement candle is no location (displacement with acceptance, 7:35)', () => {
  const { texts } = locations(UP_GAP, { 5: THICK });
  assert.ok(texts.every((t) => !/FVG/.test(t)), texts[10]);
  // no footprint at all: not judged
  assert.ok(locations(UP_GAP, {}).texts.every((t) => !/FVG/.test(t)));
});

test("'first': only the first gap after the opening range, and only when it is thin; 'all' takes the later thin one", () => {
  // the first up gap (candles 4–6) is thick; a second up gap (candles 13–15, 116–123) is thin
  const day = [
    ...UP_GAP.slice(0, 10),
    [114.5, 115, 113, 114],
    [114, 115, 113, 114],
    [114, 115, 113, 114],
    [114, 116, 113.5, 115.5],
    [115.5, 124, 115.5, 123.5],
    [123.5, 126, 123, 125],
    ...Array.from({ length: 9 }, () => [125, 126, 124, 125]),
  ];
  const second = fp({ 115: 50, 116: 40, 117: 30, 118: 20, 119: 2, 120: 25, 121: 35, 122: 45, 123: 50 });
  const fps = { 5: THICK, 14: second };
  assert.ok(locations(day, fps, { fvg: 'first' }).texts.every((t) => !/FVG/.test(t)));
  assert.ok(locations(day, fps, { fvg: 'all' }).texts.some((t) => /FVG LVN 119\.50 \(bullish gap 116\.00–123\.00/.test(t)));
  // the first one thin: 'first' takes it
  assert.ok(locations(day, { 5: THIN, 14: second }, { fvg: 'first' }).texts.some((t) => /FVG LVN 105\.50/.test(t)));
});

test('a gap across the overnight break is not read (its three candles must be in one session)', () => {
  // the session opens far above yesterday's last candles: candle 0 alone would make a gap with yesterday's last two
  const day = [[130, 131, 129, 130], ...Array.from({ length: 24 }, () => [130, 131, 129, 130])];
  const { texts } = locations(day, { 0: THIN });
  assert.ok(texts.every((t) => !/FVG/.test(t)));
});

test('off: nothing read', () => {
  assert.ok(locations(UP_GAP, { 5: THIN }, { fvg: 'off' }).texts.every((t) => !/FVG/.test(t)));
});

test('a config without the fvg keys gives the same trades, skips and reads as one with them off', () => {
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
  const without = runArStrategy(bars, opts(cfg));
  assert.ok(without.trades.length >= 1, 'the scenario must trade');
  for (const extra of [{ fvg: 'off' }, { fvg: 'off', fvgRequireOutside: true, fvgRequireStack: true, fvgFillRatio: 4 }, { fvg: true }, { fvg: 'off', fvgTrade: 'k41n' }]) {
    const off = runArStrategy(bars, opts({ ...cfg, ...extra }));
    assert.deepEqual(off.trades, without.trades, JSON.stringify(extra));
    assert.deepEqual(off.skips, without.skips, JSON.stringify(extra));
    assert.deepEqual(off.reads, without.reads, JSON.stringify(extra));
    assert.deepEqual(off.ends, without.ends, JSON.stringify(extra));
  }
  // an old preset (no locVersion) too
  const legacy = { ...cfg, fibZones: true };
  assert.deepEqual(runArStrategy(bars, opts({ ...legacy, fvg: 'off' })), runArStrategy(bars, opts(legacy)));
});

// 2026-12-20 research (no "first touch only" in his videos): a later return is watched ("pulls back into that area …
// later on … I'll be watching", raCTiS4RNno 18:12–18:37), but only while the area is still inefficient ("checking
// whether this area is actually inefficient or if price already traded heavily there", 34Mh 9:25–9:42).

// UP_GAP's gap (candles 4–6, thin part 105–106), touched at candle 10 and left unconfirmed; price rallies, then comes
// back into the thin part at candle 18, inside the gap (no close through it)
const RETURN = [
  ...UP_GAP.slice(0, 10),
  [114.5, 115, 105.5, 107],
  ...Array.from({ length: 7 }, () => [110, 113, 109, 111]),
  [111, 112, 105.5, 107],
  ...Array.from({ length: 6 }, () => [107, 109, 106.5, 108]),
];
const fvgSkips = (r, start) => r.skips.filter((s) => s.index >= start && s.step === 'location' && /thin part/.test(s.reason));

test('a later return is still watched while the thin part is still thin', () => {
  // the first visit traded 1 lot on the thin row: still at most 10 % of the busiest row (2 + 1 <= 5)
  const { texts, r, start } = locations(RETURN, { 5: THIN, 10: fp({ 105: 1, 106: 30, 107: 40 }) });
  assert.match(texts[10], /price is back at the thin part of the gap, FVG LVN 105\.50/);
  assert.match(texts[18], /price is back at the thin part of the gap, FVG LVN 105\.50/);
  assert.deepEqual(fvgSkips(r, start), []);
});

test('a return after price already traded heavily in the thin part is not a location: the gap is filled (9:34)', () => {
  const { texts, r, start } = locations(RETURN, { 5: THIN, 10: fp({ 105: 400, 106: 300, 107: 200 }) });
  // the first touch is still read: what traded on that candle is the revisit itself
  assert.match(texts[10], /price is back at the thin part of the gap, FVG LVN 105\.50/);
  assert.ok(!/FVG/.test(texts[18]), texts[18]);
  const s = fvgSkips(r, start);
  assert.equal(s.length, 1, JSON.stringify(s));
  assert.equal(s[0].index - start, 18);
  assert.match(s[0].reason, /^the thin part 105\.00–106\.00 of .*FVG LVN 105\.50.* has filled since the gap: every row of it now holds over 10% of the gap candle's busiest row \(400 traded there since, 8\.00× that row\)/);
});

test('a candle in the thin part with no recorded ticks ends the gap at the next touch (its thinness cannot be read)', () => {
  const { texts, r, start } = locations(RETURN, { 5: THIN });
  assert.match(texts[10], /price is back at the thin part/);
  assert.ok(!/FVG/.test(texts[18]), texts[18]);
  const s = fvgSkips(r, start);
  assert.equal(s.length, 1, JSON.stringify(s));
  assert.match(s[0].reason, /the 11:45 candle traded there with no recorded ticks/);
});

test("'first' ignores a gap completed inside the opening range; 'all' reads it", () => {
  // UP_GAP three candles earlier: c3 is candle 3, the opening range's last 15-minute candle (09:15–10:15)
  const day = [...UP_GAP.slice(3), ...flat(3)];
  assert.ok(locations(day, { 2: THIN }, { fvg: 'all' }).texts.some((t) => /FVG LVN 105\.50/.test(t)));
  assert.ok(locations(day, { 2: THIN }, { fvg: 'first' }).texts.every((t) => !/FVG/.test(t)));
});

test("'first' is the first gap after the range either way: a later gap the other way is not used", () => {
  // a thin bearish gap 91–98 (candles 4–6), then a thin bullish gap 92–99 (candles 9–11)
  const day = [
    ...flat(4),
    [100, 101, 98, 98.5],
    [98.5, 99, 90, 90.5],
    [90.5, 91, 88, 89],
    [89, 90, 88, 89.5],
    [89.5, 90, 88.5, 89.5],
    [89.5, 92, 89, 91.5],
    [91.5, 100, 91, 99.5],
    [99.5, 103, 99, 102],
    ...Array.from({ length: 13 }, () => [102, 103, 101, 102]),
  ];
  const fps = { 5: fp({ 90: 50, 91: 40, 92: 30, 93: 20, 94: 2, 95: 25, 96: 35, 97: 45, 98: 50 }), 10: fp({ 91: 50, 92: 40, 93: 30, 94: 20, 95: 30, 96: 2, 97: 25, 98: 45, 99: 50 }) };
  const all = locations(day, fps, { fvg: 'all' }).texts;
  assert.ok(all.some((t) => /bearish gap 91\.00–98\.00/.test(t)), 'all: the bearish gap');
  assert.ok(all.some((t) => /bullish gap 92\.00–99\.00/.test(t)), 'all: the bullish gap');
  const first = locations(day, fps, { fvg: 'first' }).texts;
  assert.ok(first.some((t) => /bearish gap 91\.00–98\.00/.test(t)), 'first: the bearish gap');
  assert.ok(first.every((t) => !/bullish gap/.test(t)), 'first: not the later bullish one');
});

// `fvgTrade: 'k41n'`, his FVG entry model (k41nIqVZaTg 10:04–18:30): absorption in the gap (POC in the lower wick, on
// the bid), the delta flip, a limit at the POC, the stop below that candle, 1:2, breakeven on buyer absorption in the gap.

/** A tick footprint from {price: [bid, ask]} rows (step 1), POC = the busiest row. */
const fpq = (rows) => {
  const levels = Object.entries(rows).map(([p, [bid, ask]]) => ({ price: Number(p), bid, ask }));
  let poc = 0;
  levels.forEach((l, k) => { if (l.bid + l.ask > levels[poc].bid + levels[poc].ask) poc = k; });
  const delta = levels.reduce((s, l) => s + l.ask - l.bid, 0);
  return { poc, levels, delta, total: levels.reduce((s, l) => s + l.bid + l.ask, 0), step: 1, source: 'ticks' };
};
// candle 10: red, into the thin part (low 105.2), POC row 106 (106.5, below the 108–110 body) on the bid, delta −
const ABSORB = fpq({ 105: [20, 10], 106: [60, 20], 107: [15, 15], 108: [10, 10], 109: [5, 5], 110: [3, 3] });
// candle 11: green, delta +, holds above candle 10's low
const FLIP = fpq({ 107: [5, 20], 108: [10, 30], 109: [10, 25], 110: [5, 15] });
const K41N = [
  ...UP_GAP.slice(0, 10),
  [110, 111, 105.2, 108],
  [108, 111, 107, 110.5],
  [110.5, 111, 106.8, 109],
  [109, 115, 108.5, 114.5],
  ...Array.from({ length: 11 }, () => [114.5, 115, 114, 114.5]),
];
const k41nRun = (day, fps, cfg = {}) => {
  const { bars, footprints, start } = scenario(day, fps);
  return k41nOn(bars, footprints, start, cfg);
};
const k41nOn = (bars, footprints, start, cfg = {}) => {
  const r = runArStrategy(bars, { timeZone: TZ, chartSecs: 900, footprints, cfg: { fibZones: false, gammaLocations: false, fvg: 'all', fvgTrade: 'k41n', windowStart: 0, windowEnd: 1440, flatAt: 99999, sideways: 'warn', envRule: 'efficiency', envWindow: 2, envWindow4h: 1, ...cfg } });
  return { r, start, trades: r.trades.filter((t) => t.entryIndex >= start) };
};

test('k41n: absorption in the gap, the next candle flips the delta, a limit at the POC row\'s top, stop below the candle, 1:2', () => {
  const { r, start, trades } = k41nRun(K41N, { 5: THIN, 10: ABSORB, 11: FLIP });
  assert.equal(trades.length, 1, JSON.stringify(r.skips.filter((s) => s.index >= start)));
  const t = trades[0];
  assert.equal(t.entryRule, 'poc');
  assert.equal(t.confirmIndex - start, 11);
  assert.equal(t.entryIndex - start, 12);
  assert.equal(t.entry, 107);
  assert.ok(t.stop < 105.2 && t.stop > 104.5, String(t.stop));
  assert.ok(Math.abs(t.target - (t.entry + 2 * (t.entry - t.stop))) < 1e-9, `${t.target}`);
  assert.equal(t.outcome, 'target');
  assert.match(r.reads.find((x) => x.index === t.confirmIndex).checks.confirmation.text, /absorption at 11:45 \(POC in the lower wick, on the bid\), delta −50 → \+60 on the next candle/);
});

test('k41n: the POC on the ask (buyers the aggressor) is not absorption for a long; nor is a POC in the body', () => {
  const ask = fpq({ 105: [10, 20], 106: [20, 60], 107: [15, 15], 108: [10, 10], 109: [5, 5], 110: [3, 3] });
  assert.equal(k41nRun(K41N, { 5: THIN, 10: ask, 11: FLIP }).trades.length, 0);
  const body = fpq({ 105: [5, 5], 106: [5, 5], 107: [5, 5], 108: [60, 20], 109: [5, 5], 110: [3, 3] });
  assert.equal(k41nRun(K41N, { 5: THIN, 10: body, 11: FLIP }).trades.length, 0);
});

test('k41n: no flip (the next candle\'s delta stays negative), or a flip candle that breaks the absorption candle: no trade', () => {
  const noFlip = fpq({ 107: [20, 5], 108: [30, 10], 109: [10, 5], 110: [5, 5] });
  assert.equal(k41nRun(K41N, { 5: THIN, 10: ABSORB, 11: noFlip }).trades.length, 0);
  const broke = K41N.map((c, k) => (k === 11 ? [108, 111, 105, 110.5] : c));
  assert.equal(k41nRun(broke, { 5: THIN, 10: ABSORB, 11: FLIP }).trades.length, 0);
});

test('k41n: the absorption candle that flips the delta itself (from the candle before) confirms on its own close', () => {
  const day = K41N.map((c, k) => (k === 11 ? [108, 109, 107.5, 108.5] : c));
  const selfFlip = fpq({ 105: [20, 30], 106: [60, 40], 107: [10, 40], 108: [5, 30], 109: [5, 10], 110: [3, 3] });
  const before = fpq({ 110: [30, 10], 111: [20, 10], 112: [10, 10] });
  const { trades, start } = k41nRun(day, { 5: THIN, 9: before, 10: selfFlip, 11: FLIP });
  assert.equal(trades.length, 1);
  // confirmed at its own close (10); candle 11 stays above the 107 limit, candle 12 comes back to it
  assert.equal(trades[0].confirmIndex - start, 10);
  assert.equal(trades[0].entryIndex - start, 12);
  assert.equal(trades[0].entry, 107);
});

// the way down into the gap leaves a bearish gap 110–111.5 overhead (candle 7's low 111.5 > candle 9's high 110)
const K41N_DOWN = K41N.map((c, k) => (k === 8 ? [114.5, 115, 108, 108.5] : k === 9 ? [108.5, 110, 107, 108] : c));

test('k41n: after the fill, buyers absorbed in the gap left on the way down (POC above the body, on the ask) move the stop to breakeven (16:05–16:54)', () => {
  // candle 13 trades up into the bearish gap 110–111.5, its POC row 110 above the 109–109.2 body, on the ask
  const day = K41N_DOWN.map((c, k) => (k === 13 ? [109, 110.5, 108.5, 109.2] : k === 14 ? [108, 108.2, 104, 104.5] : c));
  const buyers = fpq({ 108: [5, 5], 109: [5, 5], 110: [10, 60] });
  const { trades } = k41nRun(day, { 5: THIN, 10: ABSORB, 11: FLIP, 13: buyers });
  assert.equal(trades.length, 1);
  const t = trades[0];
  assert.equal(t.entry, 107);
  assert.deepEqual(t.stopMoves.map((m) => [m.why, m.price]), [['breakeven', 107]]);
  assert.equal(t.exit, 107);
  assert.equal(t.outcome, 'breakeven');
  // the same candle with its POC on the bid: "the wrong side … we do not care" (15:56): stopped below the absorption candle
  const sellers = fpq({ 108: [5, 5], 109: [5, 5], 110: [60, 10] });
  const s = k41nRun(day, { 5: THIN, 10: ABSORB, 11: FLIP, 13: sellers }).trades[0];
  assert.deepEqual(s.stopMoves, []);
  assert.equal(s.outcome, 'stop');
});

test('k41n: buyer absorption back inside the trade\'s own gap, with no gap overhead, does not move the stop', () => {
  // frame 16:41: the candle he acts on is above his trade's gap (top ~20,878), not in it
  const day = K41N.map((c, k) => (k === 13 ? [109, 109.6, 107.5, 108] : k === 14 ? [108, 108.2, 104, 104.5] : c));
  const buyers = fpq({ 107: [5, 5], 108: [5, 5], 109: [10, 60] });
  const t = k41nRun(day, { 5: THIN, 10: ABSORB, 11: FLIP, 13: buyers }).trades[0];
  assert.deepEqual(t.stopMoves, []);
  assert.equal(t.outcome, 'stop');
});

test('a thin gap from the last session is still a location today (k41n 10:04: made at 13:55, traded the next session)', () => {
  // yesterday: the gap 102–109 (candles 4–6), then price holds above it to the close
  const prev = [...UP_GAP.slice(0, 7), ...Array.from({ length: 18 }, () => [112, 115, 111.5, 114.5])];
  const today = [[114.5, 115, 112, 114.5], [114.5, 115, 105.5, 107], ...flat(23).map(() => [107, 109, 106.5, 108])];
  const { bars, footprints, start } = scenario(today, {}, prev, { 5: THIN });
  const r = runArStrategy(bars, { timeZone: TZ, chartSecs: 900, footprints, cfg: { fibZones: false, gammaLocations: false, fvg: 'all' } });
  const texts = r.reads.filter((x) => x.index >= start).map((x) => x.checks.location.text);
  assert.match(texts[0], /thin FVG FVG LVN 105\.50 \(bullish gap 102\.00–109\.00/);
  assert.match(texts[1], /price is back at the thin part of the gap, FVG LVN 105\.50/);
});

test('a touch from the last session does not carry over; the gap is watched again today', () => {
  // yesterday's last candle touches the thin part; today opens back above it and returns
  const prev = [...UP_GAP.slice(0, 7), ...Array.from({ length: 17 }, () => [112, 115, 111.5, 114.5]), [114.5, 115, 105.5, 107]];
  const today = [[110, 113, 109.5, 112], [112, 112.5, 105.5, 107], ...flat(23).map(() => [107, 109, 106.5, 108])];
  // yesterday's touch traded 1 on the thin row (recorded ticks): still thin
  const { bars, footprints, start } = scenario(today, {}, prev, { 5: THIN, 24: fp({ 105: 1, 106: 30, 107: 40 }) });
  const r = runArStrategy(bars, { timeZone: TZ, chartSecs: 900, footprints, cfg: { fibZones: false, gammaLocations: false, fvg: 'all' } });
  const texts = r.reads.filter((x) => x.index >= start).map((x) => x.checks.location.text);
  assert.ok(!/price is back/.test(texts[0]), texts[0]);
  assert.match(texts[1], /price is back at the thin part of the gap, FVG LVN 105\.50/);
});

test('k41n: the 1:2 is taken even with the runner on ("we just hold our trade" to the TP, 18:22)', () => {
  const { trades } = k41nRun(K41N, { 5: THIN, 10: ABSORB, 11: FLIP }, { runner: true });
  assert.equal(trades.length, 1);
  assert.equal(trades[0].outcome, 'target');
  assert.deepEqual(trades[0].stopMoves, []);
});

test('k41n: a POC row that straddles the body\'s edge is not "in the wick" (10:50: below the close)', () => {
  // candle 10 closes at 106.6: the POC row 106–107 has its middle (106.5) below the close but its top above it
  const day = K41N.map((c, k) => (k === 10 ? [110, 111, 105.2, 106.6] : c));
  const { r, start, trades } = k41nRun(day, { 5: THIN, 10: ABSORB, 11: FLIP });
  assert.equal(trades.length, 0);
  assert.match(r.reads.find((x) => x.index === start + 10).checks.confirmation.text, /POC row 106\.00–107\.00 is not wholly in the lower wick \(body from 106\.60\)/);
});

test('a thin FVG is never traded against the trend, whatever gammaCounter says (34Mh 11:28 "if the bias was still …")', () => {
  const cfg = { ...AR_STRATEGY_DEFAULTS, counterMove: 1, counterMeasure: 'side', counterAnchor: 'close' };
  const fvgLeg = { dir: 'up', noun: 'fvg', fvg: {}, level: { name: 'FVG LVN', price: 100, strike: 100, kind: 'fvg', labels: [] } };
  const gammaLeg = { dir: 'up', noun: 'gamma level', level: { name: 'put wall', price: 100, strike: 100, kind: 'put', labels: [] } };
  for (const gammaCounter of ['block', 'warn', 'extremes']) {
    const c = gammaEnvCheck(fvgLeg, 'bear', '4h down (lower highs)', null, { ...cfg, gammaCounter }, 5);
    assert.equal(c.state, 'fail', gammaCounter);
    assert.match(c.text, /fvg long; 4h down \(lower highs\): against the trend, no trade \(his FVG trades go with the bias\)/);
  }
  // with the trend it passes; a gamma level keeps its own counter-trend rules (control)
  assert.equal(gammaEnvCheck(fvgLeg, 'bull', '4h up', null, cfg, null).state, 'pass');
  assert.equal(gammaEnvCheck(gammaLeg, 'bear', '4h down', null, { ...cfg, gammaCounter: 'warn' }, null).state, 'warn');
  assert.equal(gammaEnvCheck(gammaLeg, 'bear', '4h down', null, { ...cfg, gammaCounter: 'extremes' }, 5).state, 'pass');
});

test('k41n: the absorption POC must be inside the gap ("absorbed … somewhere in this area", 11:54), not above it', () => {
  // the gap is 102–109. Candle 10 dips into its thin part, but its busiest row is 110, in the wick above the gap's top
  const day = K41N.map((c, k) => (k === 10 ? [112, 113, 105.2, 111.5] : k === 11 ? [111.5, 113, 110.5, 112.5] : c));
  const above = fpq({ 105: [5, 3], 106: [5, 5], 107: [5, 5], 108: [5, 5], 109: [10, 5], 110: [60, 20], 111: [5, 5] });
  const flip = fpq({ 110: [5, 20], 111: [10, 30], 112: [10, 25] });
  const { r, start, trades } = k41nRun(day, { 5: THIN, 10: above, 11: flip });
  assert.equal(trades.length, 0);
  assert.match(r.reads.find((x) => x.index === start + 10).checks.confirmation.text, /POC row 110\.00–111\.00 is outside the gap 102\.00–109\.00/);
});

test('k41n: the limit waits for the retest past `entryWait` (his own fill came 4 candles after the flip), until the flat time', () => {
  // flip on candle 11; candles 12–15 stay above the 107 limit; candle 16 comes back to it
  const day = K41N.map((c, k) => (k >= 12 && k <= 15 ? [109, 110, 108, 109] : k === 16 ? [109, 109.5, 106.8, 109] : k === 17 ? [109, 115, 108.5, 114.5] : c));
  const { trades, start } = k41nRun(day, { 5: THIN, 10: ABSORB, 11: FLIP }, { entryWait: 3 });
  assert.equal(trades.length, 1);
  assert.equal(trades[0].confirmIndex - start, 11);
  assert.equal(trades[0].entryIndex - start, 16);
  assert.equal(trades[0].outcome, 'target');
  // never past the flat time: 11:45 + 15 min flips at 12:15, flat at 13:00, candle 16 is 13:15
  const flat = k41nRun(day, { 5: THIN, 10: ABSORB, 11: FLIP }, { entryWait: 3, flatAt: 13 * 60 });
  assert.equal(flat.trades.length, 0);
  assert.match(flat.r.skips.map((s) => s.reason).join('\n'), /pull-back to 107\.00 had not come by the 13:00 .*flat time/);
});

test('k41n: buyer absorption whose POC is below the overhead gap, not in it, does not move the stop (16:47 "in this fair value gap")', () => {
  // candle 13's high reaches into the bearish gap 110–111.5, but its POC row is 109–110, under it
  const day = K41N_DOWN.map((c, k) => (k === 13 ? [108.5, 110.5, 108.2, 108.9] : k === 14 ? [108, 108.2, 104, 104.5] : c));
  const buyers = fpq({ 108: [5, 5], 109: [10, 60], 110: [5, 5] });
  const t = k41nRun(day, { 5: THIN, 10: ABSORB, 11: FLIP, 13: buyers }).trades[0];
  assert.deepEqual(t.stopMoves, []);
  assert.equal(t.outcome, 'stop');
});
