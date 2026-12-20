import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AR_STRATEGY_DEFAULTS, arStrategyDefaults, fillRatioOf, FVG_POCKET, fvgGapAt, fvgMode, migrateLocations, runArStrategy, thinFvg } from './ar-strategy.ts';
import { CHART_ONLY_KEYS, traderPart, untestedLive } from './ar-shared.ts';

// `fvg` (34MhSJsRF_M "You Are Trading the Wrong Fair Value Gaps"): a three-candle gap counts only when it was a thin
// auction, a low-volume node inside the displacement candle; that node is the location (the CE only matters when it
// lines up with it); a close through the gap cancels (k41nIqVZaTg 12:02); the first gap of the range gets priority
// (_tzRTlR0Nxs 2:21). Off by default, so a saved preset (or the trader's control doc) trades as before.

const TZ = 'Asia/Kolkata';
const KEYS = ['fvg', 'fvgRequireOutside', 'fvgRequireStack', 'fvgFillRatio'];

test('fvg is off by default on every market; a preset without the keys (or with a stray value) reads as off', () => {
  assert.equal(AR_STRATEGY_DEFAULTS.fvg, 'off');
  assert.equal(arStrategyDefaults(TZ).fvg, 'off');
  assert.equal(arStrategyDefaults('America/New_York').fvg, 'off');
  assert.equal(AR_STRATEGY_DEFAULTS.fvgRequireOutside, false);
  assert.equal(AR_STRATEGY_DEFAULTS.fvgRequireStack, false);
  assert.equal(AR_STRATEGY_DEFAULTS.fvgFillRatio, 0);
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

/** 15-minute NSE sessions (25 candles from 09:15 IST): flat days around 100, then `last` as explicit [o, h, l, c] candles. */
function scenario(last, fps = {}) {
  const bars = [];
  const footprints = [];
  let day = Date.parse('2026-11-02T09:15:00+05:30') / 1000;
  const starts = [];
  for (let d = 0; d < 3; d++) {
    while ([0, 6].includes(new Date(day * 1000).getUTCDay())) day += 86400;
    starts.push(bars.length);
    const candles = d < 2 ? Array.from({ length: 25 }, (_, k) => [100, 101 + (k % 3), 99 - (k % 2), 100]) : last;
    candles.forEach(([o, h, l, c], k) => {
      footprints.push(d === 2 && fps[k] ? fps[k] : null);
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

test("'first': only the session's first gap each way, and only when it is thin; 'all' takes the later thin one", () => {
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
  for (const extra of [{ fvg: 'off' }, { fvg: 'off', fvgRequireOutside: true, fvgRequireStack: true, fvgFillRatio: 4 }, { fvg: true }]) {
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
