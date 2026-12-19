import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AR_STRATEGY_DEFAULTS, arStrategyDefaults, runArStrategy, stackedEdges, stackNote, valueStackAt, VS_SESSIONS, VS_SPREAD } from './ar-strategy.ts';
import { CHART_ONLY_KEYS, traderPart } from './ar-shared.ts';

// `valueStack` (eFWFD_fpW1Q 5:45–9:53, 11:54–13:24; XEQGkLfirgo 9:36–11:52): the value-area highs of three sessions
// cluster into a ceiling; after a close above it the retest is a long location. Off by default, so a saved preset
// (or the trader's control doc) without the key trades exactly as before.

const TZ = 'Asia/Kolkata';

test('valueStack is off by default on every market; a preset without the key resolves to off', () => {
  assert.equal(AR_STRATEGY_DEFAULTS.valueStack, false);
  assert.equal(arStrategyDefaults(TZ).valueStack, false);
  assert.equal(arStrategyDefaults('America/New_York').valueStack, false);
  const saved = { ...arStrategyDefaults(TZ) };
  delete saved.valueStack;
  assert.equal({ ...arStrategyDefaults(TZ), ...saved }.valueStack, false);
  // a chart test: the chart's own edits never carry it to the live trader
  assert.ok(CHART_ONLY_KEYS.includes('valueStack'));
  assert.equal('valueStack' in traderPart({ valueStack: true }), false);
});

test('stackedEdges: his frame — three value-area highs inside a 27-point box are a ceiling; spread-out lows are no floor', () => {
  assert.equal(VS_SESSIONS, 3);
  // read off his chart at 12:18: the box is 30,795.00–30,822.25; the value areas are about 140–235 points tall
  const areas = [
    { vah: 30795, val: 30655, poc: 30740 },
    { vah: 30822.25, val: 30690, poc: 30760 },
    { vah: 30815, val: 30580, poc: 30700 },
  ];
  const read = stackedEdges(areas);
  assert.deepEqual(read.ceiling, { lo: 30795, hi: 30822.25, prices: [30795, 30822.25, 30815] });
  assert.equal(read.floor, null); // lows 110 apart, over a quarter of the ~169-point average height
  // only the last three sessions count; fewer than three: no read
  assert.deepEqual(stackedEdges([{ vah: 99999, val: 1, poc: 5 }, ...areas]).ceiling, read.ceiling);
  assert.equal(stackedEdges(areas.slice(1)), null);
  // the threshold: within VS_SPREAD of the average height clusters, just over does not
  const tall = (vahs) => vahs.map((vah) => ({ vah, val: vah - 100, poc: vah - 50 }));
  assert.ok(stackedEdges(tall([200, 210, 200 + 100 * VS_SPREAD])).ceiling);
  assert.equal(stackedEdges(tall([200, 210, 200 + 100 * VS_SPREAD + 1])).ceiling, null);
});

/** 15-minute NSE-like sessions (09:15–15:30 IST, 25 candles) on weekdays; a day is [lo, hi] or a list of 25 closes. */
function sessions(days) {
  const bars = [];
  const starts = [];
  let day = Date.parse('2026-11-02T09:15:00+05:30') / 1000;
  for (const d of days) {
    while ([0, 6].includes(new Date(day * 1000).getUTCDay())) day += 86400;
    starts.push(bars.length);
    if (typeof d[0] === 'number' && d.length === 2) {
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

test('valueStackAt: three sessions with the same value area are a ceiling and a floor; read from finished sessions only', () => {
  const days = [[60, 80], [150, 170], [100, 110], [100, 110], [101, 111], [130, 140]];
  const { bars, starts } = sessions(days);
  const ss = starts[5];
  const st = valueStackAt(bars, null, 900, starts.slice(0, 5), ss, 30);
  assert.ok(st.ceiling && st.floor);
  assert.ok(st.ceiling.hi - st.ceiling.lo <= 1.01 && st.ceiling.lo > 105 && st.ceiling.hi < 112, JSON.stringify(st.ceiling));
  // the monthly ceiling / floor: the high and low of every full session in the last 30 days
  assert.deepEqual(st.month, { high: 170, low: 60, sessions: 5 });
  // nothing from today's own candles
  const moved = bars.map((b, i) => (i >= ss ? { ...b, high: b.high + 500, low: b.low + 500, open: b.open + 500, close: b.close + 500 } : b));
  assert.deepEqual(valueStackAt(moved, null, 900, starts.slice(0, 5), ss, 30), st);
  // as seen one session earlier the three sessions are 150–170, 100–110, 100–110: no cluster
  const before = valueStackAt(bars, null, 900, starts.slice(0, 4), starts[4], 30);
  assert.equal(before.ceiling, null);
  assert.equal(before.floor, null);
  // fewer than three full sessions: no read
  assert.equal(valueStackAt(bars, null, 900, starts.slice(0, 2), starts[2], 30), null);
});

test('stackNote: words on the location line, the verdict unchanged', () => {
  const wait = { state: 'wait', text: 'no zone yet' };
  const st = { ceiling: { lo: 108, hi: 110, prices: [108, 110, 109] }, floor: null, areas: [{ vah: 108, val: 90, poc: 100 }, { vah: 110, val: 99, poc: 104 }, { vah: 109, val: 80, poc: 100 }], height: 19.33, month: null };
  const above = stackNote(wait, st, 115);
  assert.equal(above.state, 'wait');
  assert.match(above.text, /^no zone yet · stacked value, last 3 sessions: ceiling 108\.00–110\.00 \(value-area highs 108\.00 · 110\.00 · 109\.00\), price above it: long on the retest if sellers fail to reclaim it/);
  assert.match(above.text, /value-area lows do not cluster/);
  assert.match(stackNote(wait, st, 105).text, /price below it: no location until a candle closes above it/);
  assert.match(stackNote(wait, null, 105).text, /not read: fewer than 3 full sessions/);
});

/** The location lines of the last session of `days`, with only stacked value as a location source. */
const lastDayLocations = (days, cfg = {}) => {
  const { bars, starts } = sessions(days);
  const { reads } = runArStrategy(bars, { timeZone: TZ, chartSecs: 900, cfg: { fibZones: false, gammaLocations: false, valueStack: true, ...cfg } });
  return reads.filter((r) => r.index >= starts[starts.length - 1]).map((r) => r.checks.location.text);
};
const base = [[60, 80], [150, 170], [100, 110], [100, 110], [101, 111]];

test('a session opening above the ceiling: the box is the long location; nothing else from the previous sessions is', () => {
  const texts = lastDayLocations([...base, [130, 140]]);
  assert.ok(texts.some((t) => /^stacked value stacked VAH [\d.]+–[\d.]+ \(3 sessions' value-area highs [\d. ·]+\): long if sellers fail there/.test(t)), texts[5]);
  assert.ok(texts.every((t) => !/PDH|PDL|pPOC|pVAH|pVAL|stacked VAL/.test(t.split(' · stacked value, last')[0])), texts[5]);
  assert.ok(texts.every((t) => /stacked value, last 3 sessions: ceiling/.test(t)));
});

test('a session opening below the floor: the box around the lows is the short location (our mirror)', () => {
  const texts = lastDayLocations([...base, [70, 80]]);
  assert.ok(texts.some((t) => /^stacked value stacked VAL [\d.]+–[\d.]+ \(3 sessions' value-area lows [\d. ·]+\): short if buyers fail there/.test(t)), texts[5]);
});

test('no breakout, no location: price inside prior value arms nothing; a later close above the box does', () => {
  // the day sits at 105 (inside the three sessions' value) for 10 candles, then closes at 125 and stays
  const day = [...Array(10).fill(105), ...Array(15).fill(125)];
  const texts = lastDayLocations([...base, day]);
  assert.ok(texts.slice(0, 10).every((t) => !/long if sellers fail there/.test(t)), texts[3]);
  assert.ok(texts.slice(10).some((t) => /stacked VAH .*long if sellers fail there/.test(t)), texts[12]);
});

test('the retest reaches the box; a close below it (accepted back into prior value) cancels the long idea', () => {
  // above the ceiling (107–108), back into the box, then a close far below it
  const day = [...Array(8).fill(125), 118, 111, ...Array(5).fill(108), ...Array(10).fill(90)];
  const texts = lastDayLocations([...base, day]);
  assert.ok(texts.some((t) => /price reached stacked VAH .* from above \(long if sellers fail there\)/.test(t)), texts[10]);
  assert.ok(texts.some((t) => /price closed through stacked VAH .*\(accepted below it\): long idea cancelled/.test(t)), texts[16]);
});

test('no cluster: no location, and the line says why; off writes nothing', () => {
  const spread = [[60, 80], [150, 170], [100, 110], [120, 130], [140, 150], [170, 180]];
  const texts = lastDayLocations(spread);
  assert.ok(texts.every((t) => !/stacked VAH|stacked VAL/.test(t)), texts[5]);
  assert.ok(texts.every((t) => /value-area highs do not cluster/.test(t)));
  const off = lastDayLocations([...base, [130, 140]], { valueStack: false });
  assert.ok(off.every((t) => !/stacked/.test(t)));
});

test('a config without valueStack gives the same trades, skips and reads as one with it false', () => {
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
  const off = runArStrategy(bars, opts({ ...cfg, valueStack: false }));
  assert.ok(without.trades.length >= 1, 'the scenario must trade');
  assert.deepEqual(off.trades, without.trades);
  assert.deepEqual(off.skips, without.skips);
  assert.deepEqual(off.reads, without.reads);
});
