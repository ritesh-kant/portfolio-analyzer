import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AR_STRATEGY_DEFAULTS, arStrategyDefaults, runArStrategy, stackedBox, stackedCeiling, stackNote, stackOptsOf, STACK_DEFAULTS, valueStackAt, VS_SESSIONS, VS_SPREAD } from './ar-strategy.ts';
import { CHART_ONLY_KEYS, traderPart } from './ar-shared.ts';

// `valueStack` (eFWFD_fpW1Q 5:45–9:53, 11:54–13:24; XEQGkLfirgo 9:36–11:52): the value-area highs of three sessions
// cluster into a ceiling, drawn as a box; with price up at it or through it, the box is a long location when sellers
// fail to push price back below. Off by default, so a saved preset (or the trader's control doc) trades as before.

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

// read off his chart at 12:18: the box is 30,795.00–30,822.25; the value areas behind it are about 140–245 points tall
const HIS = [
  { vah: 30795, val: 30656, poc: 30740 },
  { vah: 30810, val: 30650, poc: 30745 },
  { vah: 30822.25, val: 30576, poc: 30700 },
];

test('stackedCeiling: his frame — three value-area highs inside a 27-point box are the ceiling, the box his', () => {
  assert.equal(VS_SESSIONS, 3);
  const read = stackedCeiling(HIS);
  assert.deepEqual(read.ceiling, { lo: 30795, hi: 30822.25, prices: [30795, 30810, 30822.25] });
  assert.equal(read.from, 'last');
  assert.equal('floor' in read, false); // he shows no floor: none is read
  // fewer than three: no read
  assert.equal(stackedCeiling(HIS.slice(1)), null);
  // the threshold (ours): within VS_SPREAD of the average height clusters, just over does not
  const tall = (vahs) => vahs.map((vah) => ({ vah, val: vah - 100, poc: vah - 50 }));
  assert.ok(stackedCeiling(tall([200, 210, 200 + 100 * VS_SPREAD])).ceiling);
  assert.equal(stackedCeiling(tall([200, 210, 200 + 100 * VS_SPREAD + 1])).ceiling, null);
});

test('stackedCeiling: his stack is the three sessions before the one that broke out', () => {
  // the breakout session's value is far above; it closed above the box: the three before it are the ceiling
  const broke = [...HIS, { vah: 30926, val: 30775, poc: 30860 }];
  const read = stackedCeiling(broke, 30900);
  assert.equal(read.from, 'before');
  assert.deepEqual(read.ceiling.prices, [30795, 30810, 30822.25]);
  // it closed back below the box: it did not move up into the ceiling, so no ceiling
  assert.equal(stackedCeiling(broke, 30700).ceiling, null);
  // no closing price known: only the last three
  assert.equal(stackedCeiling(broke).ceiling, null);
});

/** 15-minute NSE-like sessions (09:15–15:30 IST, 25 candles) on weekdays; a day is [lo, hi] or a list of 25 closes. */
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

const base = [[60, 80], [150, 170], [100, 110], [100, 110], [101, 111]];

test('valueStackAt: three sessions with the same value area are a ceiling; read from finished sessions only', () => {
  const { bars, starts } = sessions([...base, [130, 140]]);
  const ss = starts[5];
  const st = valueStackAt(bars, null, 900, starts.slice(0, 5), ss, 30);
  assert.equal(st.from, 'last');
  assert.ok(st.ceiling.hi - st.ceiling.lo <= 1.01 && st.ceiling.lo > 105 && st.ceiling.hi < 112, JSON.stringify(st.ceiling));
  // the monthly ceiling: the high of every full session in the last 30 days
  assert.deepEqual(st.month, { high: 170, low: 60, sessions: 5 });
  // nothing from today's own candles
  const moved = bars.map((b, i) => (i >= ss ? { ...b, high: b.high + 500, low: b.low + 500, open: b.open + 500, close: b.close + 500 } : b));
  assert.deepEqual(valueStackAt(moved, null, 900, starts.slice(0, 5), ss, 30), st);
  // one session earlier the last three are 150–170, 100–110, 100–110: no cluster
  assert.equal(valueStackAt(bars, null, 900, starts.slice(0, 4), starts[4], 30).ceiling, null);
  // fewer than three full sessions: no read
  assert.equal(valueStackAt(bars, null, 900, starts.slice(0, 2), starts[2], 30), null);
});

test('valueStackAt: the day after a breakout session reads the three sessions before it', () => {
  // session 6 broke out (value 130–140, closed at 140): on session 7 the last three no longer cluster
  const { bars, starts } = sessions([...base, [130, 140], [130, 140]]);
  const st = valueStackAt(bars, null, 900, starts.slice(0, 6), starts[6], 30);
  assert.equal(st.from, 'before');
  assert.ok(st.ceiling.lo > 105 && st.ceiling.hi < 112, JSON.stringify(st.ceiling));
});

test('stackNote: words on the location line, the verdict unchanged', () => {
  const wait = { state: 'wait', text: 'no zone yet' };
  const st = { floor: null, ceiling: { lo: 108, hi: 110, prices: [108, 110, 109] }, areas: [{ vah: 108, val: 90, poc: 100 }, { vah: 110, val: 99, poc: 104 }, { vah: 109, val: 80, poc: 100 }], height: 19.33, from: 'last', month: null };
  const above = stackNote(wait, st, 115);
  assert.equal(above.state, 'wait');
  assert.match(above.text, /^no zone yet · stacked value, 3 of the last 3 sessions: ceiling 108\.00–110\.00 \(value-area highs 108\.00 · 110\.00 · 109\.00\), price above it: long if sellers fail to push back below it$/);
  assert.match(stackNote(wait, st, 105).text, /price below it: a long location once a candle closes at or above it/);
  assert.match(stackNote(wait, { ...st, from: 'before' }, 115).text, /the 3 sessions before the last one/);
  assert.match(stackNote(wait, { ...st, ceiling: null }, 115).text, /value-area highs do not cluster/);
  assert.match(stackNote(wait, null, 105).text, /not read: fewer than 3 full sessions/);
});

/** The location lines of the last session of `days`, with only stacked value as a location source. */
const lastDayLocations = (days, cfg = {}) => {
  const { bars, starts } = sessions(days);
  const { reads } = runArStrategy(bars, { timeZone: TZ, chartSecs: 900, cfg: { fibZones: false, gammaLocations: false, valueStack: true, ...cfg } });
  return reads.filter((r) => r.index >= starts[starts.length - 1]).map((r) => r.checks.location.text);
};

test('eFWFD: a session that opened above the ceiling — the box is the long location; nothing else is', () => {
  const texts = lastDayLocations([...base, [130, 140]]);
  assert.ok(texts.some((t) => /^stacked value stacked VAH [\d.]+–[\d.]+ \(3 sessions' value-area highs [\d. ·]+\): long if sellers fail there/.test(t)), texts[5]);
  assert.ok(texts.every((t) => !/PDH|PDL|pPOC|pVAH|pVAL|stacked VAL|short/.test(t.split(' · stacked value, ')[0])), texts[5]);
});

test('eFWFD: back into the box is the touch; a close below the box (back into prior value) cancels', () => {
  // above the ceiling (107–108), back down into the box, then a close far below it
  const day = [...Array(8).fill(125), 118, 111, ...Array(5).fill(108), ...Array(10).fill(90)];
  const texts = lastDayLocations([...base, day]);
  assert.ok(texts.some((t) => /price is in stacked VAH .*\(long if sellers fail to push it back below\)/.test(t)), texts[10]);
  assert.ok(texts.some((t) => /price closed through stacked VAH .*\(accepted below it\): long idea cancelled/.test(t)), texts[16]);
});

test('XEQ: price rising from below into the box is a location; below it, nothing', () => {
  // under the ceiling for 8 candles, then a close inside the box (107–108), then up and away
  const day = [...Array(8).fill(100), 107.5, ...Array(5).fill(107.6), ...Array(11).fill(120)];
  const texts = lastDayLocations([...base, day]);
  assert.ok(texts.slice(0, 8).every((t) => !/stacked value stacked VAH/.test(t)), texts[3]);
  assert.match(texts[3], /price below it: a long location once a candle closes at or above it/);
  assert.ok(texts.slice(8, 14).some((t) => /price is in stacked VAH/.test(t)), texts[9]);
});

test('the day after a breakout session: the three sessions before it give the box', () => {
  const texts = lastDayLocations([...base, [130, 140], [130, 140]]);
  assert.ok(texts.some((t) => /stacked value stacked VAH .*long if sellers fail there/.test(t)), texts[5]);
  assert.ok(texts.every((t) => /stacked value, the 3 sessions before the last one/.test(t)));
});

test('long only: clustered value-area lows with price below them give no location (he shows no floor)', () => {
  const texts = lastDayLocations([...base, [70, 80]]);
  assert.ok(texts.every((t) => !/stacked VAL|short/.test(t)), texts[5]);
});

test('no cluster: no location, and the line says why; off writes nothing', () => {
  const spread = [[60, 80], [150, 170], [100, 110], [120, 130], [140, 150], [170, 180]];
  const texts = lastDayLocations(spread);
  assert.ok(texts.every((t) => !/stacked VAH/.test(t)), texts[5]);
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

test('funnel: a stacked box that price reached and then closed through is an end (reached, not confirmed)', () => {
  const day = [...Array(8).fill(125), 118, 111, ...Array(5).fill(108), ...Array(10).fill(90)];
  const { bars, starts } = sessions([...base, day]);
  const r = runArStrategy(bars, { timeZone: TZ, chartSecs: 900, cfg: { fibZones: false, gammaLocations: false, valueStack: true } });
  const ends = (r.ends ?? []).filter((e) => e.source === 'stack' && e.index >= starts[5]);
  assert.ok(ends.length >= 1 && ends.every((e) => !e.flipped && e.dir === 'long' && /stacked VAH/.test(e.where)), JSON.stringify(ends));
  assert.equal(new Set(ends.map((e) => e.where)).size, 1);
});

test('the tuning keys default to his rule, and a preset without them resolves to it', () => {
  const d = arStrategyDefaults(TZ);
  assert.deepEqual([d.valueStackSessions, d.valueStackLookback, d.valueStackSpread, d.valueStackMinBand, d.valueStackPrior, d.valueStackShort], [3, 0, 0.25, 0, true, false]);
  assert.deepEqual(stackOptsOf({}), STACK_DEFAULTS);
  assert.ok(['valueStackSessions', 'valueStackLookback', 'valueStackSpread', 'valueStackMinBand', 'valueStackPrior', 'valueStackShort'].every((k) => CHART_ONLY_KEYS.includes(k)));
});

test('stackedBox: the tightest N of the last M sessions, a wider tolerance, fewer sessions', () => {
  const area = (vah) => ({ vah, val: vah - 100, poc: vah - 50 });
  const pool = [200, 260, 202, 150, 203].map(area); // the last 3 are 202 / 150 / 203: no cluster; the tightest 3 of 5 are 200 / 202 / 203
  assert.equal(stackedBox(pool, 203, STACK_DEFAULTS).box, null);
  const picked = stackedBox(pool, 203, { ...STACK_DEFAULTS, lookback: 5 });
  assert.deepEqual(picked.box, { lo: 200, hi: 203, prices: [200, 202, 203] });
  // two sessions are enough when asked
  assert.deepEqual(stackedBox(pool.slice(-2), 203, { ...STACK_DEFAULTS, sessions: 2, spread: 0.6 }).box.prices, [150, 203]);
  assert.equal(stackedBox(pool.slice(-2), 203, { ...STACK_DEFAULTS, sessions: 2 }).box, null);
  // the floor reads the lows
  assert.deepEqual(stackedBox(pool, 203, { ...STACK_DEFAULTS, lookback: 5 }, 'val').box.prices, [100, 102, 103]);
  // the previous-session fallback can be turned off
  const broke = [...[100, 101, 100].map(area), { vah: 160, val: 120, poc: 140 }];
  assert.equal(stackedBox(broke, 150, STACK_DEFAULTS).from, 'before');
  assert.equal(stackedBox(broke, 150, { ...STACK_DEFAULTS, prior: false }).box, null);
});

test('valueStackShort: clustered lows with price down at them are a short location; minBand widens a thin box', () => {
  const lows = [[60, 80], [60, 80], [60.5, 80.5], [60, 80]];
  const { bars, starts } = sessions([...lows, [40, 50]]);
  const on = valueStackAt(bars, null, 900, starts.slice(0, 4), starts[4], 30, { ...STACK_DEFAULTS, short: true });
  assert.ok(on.floor, JSON.stringify(on));
  assert.equal(valueStackAt(bars, null, 900, starts.slice(0, 4), starts[4], 30, STACK_DEFAULTS).floor, null);
  const run = (cfg) => lastDayLocations([...lows, [40, 50]], cfg);
  assert.ok(run({ valueStackShort: true }).some((t) => /stacked VAL .*: short if buyers fail there/.test(t)), run({ valueStackShort: true })[3]);
  assert.ok(run({}).every((t) => !/stacked VAL/.test(t)));
  // a 10 % minimum band is wider than the 1-point box
  const wide = run({ valueStackMinBand: 10 }).find((t) => /stacked VAH/.test(t.split(' · stacked value, ')[0]));
  const thin = lastDayLocations([...base, [130, 140]]).find((t) => /stacked VAH/.test(t.split(' · stacked value, ')[0]));
  assert.ok(thin, 'default box exists');
  const width = (t) => { const m = /stacked VAH ([\d.]+)–([\d.]+)/.exec(t); return Number(m[2]) - Number(m[1]); };
  const widened = lastDayLocations([...base, [130, 140]], { valueStackMinBand: 10 }).find((t) => /stacked VAH/.test(t.split(' · stacked value, ')[0]));
  assert.ok(width(widened) > width(thin) * 3, `${thin} / ${widened}`);
  void wide;
});
