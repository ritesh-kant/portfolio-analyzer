import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AR_STRATEGY_DEFAULTS, arStrategyDefaults, migrateLocations, mtfBiasMode, mtfNote, runArStrategy } from './ar-strategy.ts';
import { CHART_ONLY_KEYS, cleanCfg, traderPart } from './ar-shared.ts';
import { MTF_ROWS, MTF_WEIGHTS, mtfOverall, mtfReader, mtfScore, mtfSide, mtfVotes } from './mtf-sentiment.ts';

// `mtfBias` (pAtJqUhTb5g, "MTF Sentiment Pro"): seven timeframes vote; the lower and higher groups must agree.

const IST = 'Asia/Kolkata';
const bar = (time, o, h, l, c, v = 100) => ({ time, open: o, high: h, low: l, close: c, volume: v });

/** 40 candles of one session closing at `closes(k)`, ±1 around the close. */
const series = (closes, vol = () => 100) => Array.from({ length: 40 }, (_, k) => bar(k * 300, closes(k), closes(k) + 1, closes(k) - 1, closes(k), vol(k)));
const one = (bars) => mtfVotes(bars, bars.map(() => 0)).at(-1);
/** A steady climb whose last close is replaced. */
const climbThen = (last) => series((k) => (k === 39 ? last : 100 + k));

test('weights are the ones in his settings window (6:12), VWAP included', () => {
  assert.deepEqual(MTF_WEIGHTS, { ema: 2, obv: 2, macd: 1.75, bb: 1.25, rsi: 1, vwap: 2.5, price: 1 });
  assert.deepEqual(MTF_ROWS.map((r) => `${r.group}:${r.key}`), ['lower:5m', 'lower:15m', 'lower:30m', 'higher:1h', 'higher:4h', 'higher:D', 'higher:W']);
});

test('EMA 21: close above it bullish, below it bearish', () => {
  assert.equal(one(climbThen(139)).ema, 1);
  assert.equal(one(climbThen(110)).ema, -1);
});

test('RSI 14: above 50 bullish, below bearish', () => {
  assert.equal(one(climbThen(139)).rsi, 1);
  assert.equal(one(series((k) => 200 - k)).rsi, -1);
});

test('MACD 12/26/9: the histogram decides, so a climb that slows turns bearish while price is still above its EMA', () => {
  assert.equal(one(series((k) => 100 + k * k * 0.05)).macd, 1);
  const slowing = one(series((k) => (k < 30 ? 100 + 2 * k : 158 + 0.2 * (k - 29))));
  assert.equal(slowing.macd, -1);
  assert.equal(slowing.ema, 1);
});

test('Bollinger 20: above the middle band bullish, below bearish, exactly on it no points', () => {
  assert.equal(one(climbThen(139)).bb, 1);
  assert.equal(one(climbThen(110)).bb, -1);
  assert.equal(one(series(() => 100)).bb, 0);
});

test('VWAP: against the session volume-weighted price, reset each session; a session\'s first candle has no vote', () => {
  // heavy volume at the high early on keeps VWAP up there
  const heavyHigh = series((k) => (k < 5 ? 200 : 100 + k), (k) => (k < 5 ? 10_000 : 1));
  assert.equal(one(heavyHigh).vwap, -1);
  // the same candles with a new session after them: yesterday's volume no longer counts
  assert.equal(mtfVotes(heavyHigh, heavyHigh.map((_, k) => (k < 5 ? 0 : 1))).at(-1).vwap, 1);
  assert.equal(mtfVotes(climbThen(139), heavyHigh.map((_, k) => (k < 39 ? 0 : 1))).at(-1).vwap, null);
});

test('OBV: up when the last candle closed higher, down when lower or equal, no vote without volume', () => {
  assert.equal(one(climbThen(139)).obv, 1);
  assert.equal(one(climbThen(137)).obv, -1);
  assert.equal(one(climbThen(138)).obv, -1);
  assert.equal(one(series((k) => 100 + k, (k) => (k === 39 ? 0 : 100))).obv, null);
});

test('price action: a higher high and a higher low, anything else bearish', () => {
  assert.equal(one(climbThen(139)).price, 1);
  const inside = climbThen(139);
  inside[39] = bar(39 * 300, 139, 141, 136, 139);
  assert.equal(one(inside).price, -1, 'higher high but a lower low');
});

test('score: votes × weights; no vote before 34 candles', () => {
  assert.equal(mtfScore({ ema: 1, obv: 1, macd: 1, bb: 1, rsi: 1, vwap: 1, price: 1 }), 11.5);
  assert.equal(mtfScore({ ema: 1, obv: -1, macd: -1, bb: 0, rsi: 1, vwap: null, price: -1 }), 2 - 2 - 1.75 + 1 - 1);
  const votes = mtfVotes(climbThen(139), climbThen(139).map(() => 0));
  assert.equal(votes[32], null);
  assert.ok(votes[33]);
});

test('groups: 2 of 3 and 3 of 4, 2–2 is bearish as his table shows; a missing vote counts for neither side', () => {
  assert.equal(mtfOverall([1, 1, -1], 2), 1);
  assert.equal(mtfOverall([1, -1, -1], 2), -1);
  assert.equal(mtfOverall([1, 1, 1, -1], 3), 1);
  assert.equal(mtfOverall([1, 1, -1, -1], 3), -1);
  assert.equal(mtfOverall([1, 1, 1, null], 3), 1, 'bullish whatever the week says');
  assert.equal(mtfOverall([1, -1, -1, null], 3), -1, 'bearish whatever the week says');
  assert.equal(mtfOverall([1, 1, -1, null], 3), null, 'the week would decide: no read');
  assert.equal(mtfOverall([null, null, null], 2), null);
});

test('sides: with, against, mixed, or no read', () => {
  const r = (lower, higher) => ({ rows: [], lower, higher });
  assert.equal(mtfSide(r(1, 1), 'long'), 'with');
  assert.equal(mtfSide(r(1, 1), 'short'), 'against');
  assert.equal(mtfSide(r(-1, -1), 'short'), 'with');
  assert.equal(mtfSide(r(1, -1), 'long'), 'mixed');
  assert.equal(mtfSide(r(1, null), 'long'), null);
});

/** NSE 5-minute candles: `days` weekdays from Thu 1 Oct 2026, 75 a day, closing at `px(n)`. */
function nse(days, px) {
  const out = [];
  let open = Date.parse('2026-10-01T09:15:00+05:30') / 1000;
  for (let d = 0; d < days; open += 86400) {
    const dow = new Date((open + 19800) * 1000).getUTCDay();
    if (dow === 0 || dow === 6) continue;
    for (let k = 0; k < 75; k++) {
      const c = px(out.length);
      const p = out.length ? out.at(-1).close : c;
      out.push(bar(open + k * 300, p, Math.max(p, c) + 0.1, Math.min(p, c) - 0.1, c));
    }
    d++;
  }
  return out;
}
const wavy = (n) => 1000 + n * 0.05 + 12 * Math.sin(n / 40) + 5 * Math.sin(n / 7) + 30 * Math.sin(n / 900);

test('40 sessions of an NSE future: day votes, week does not and says so', () => {
  const bars = nse(40, (n) => 1000 + n * 0.1);
  const read = mtfReader(bars, 300, IST)(bars.length - 1);
  const row = (k) => read.rows.find((r) => r.key === k);
  for (const k of ['5m', '15m', '30m', '1h', '4h', 'D']) assert.ok(row(k).vote != null, k);
  assert.equal(row('W').vote, null);
  assert.match(row('W').why, /^\d+ of 34 closed candles$/);
  assert.equal(row('D').votes.vwap, null, 'a daily close is its own session VWAP');
  // 33 finished days is one short
  assert.match(mtfReader(nse(34, wavy), 300, IST)(34 * 75 - 1).rows[5].why, /^33 of 34/);
  const note = mtfNote({ state: 'pass', text: 'env' }, read, 'block');
  assert.equal(note.state, 'pass', 'the check\'s own verdict is unchanged');
  assert.match(note.text, /W no vote \(\d+ of 34/);
  assert.equal(note.lines.length, 4);
});

test('closed candles only: a row changes when its candle closes, never on candles still to come', () => {
  const bars = nse(40, wavy);
  const at = mtfReader(bars, 300, IST);
  // the same read with every later candle cut off (a prefix ending mid-hour, mid-day and mid-week too)
  for (const i of [2700, 2733, 2801, 2850, 2924, 2925, 2990]) assert.deepEqual(mtfReader(bars.slice(0, i + 1), 300, IST)(i), at(i), `candle ${i}`);
  // the day row is constant through a session (it reads finished days)
  const day = 38 * 75;
  assert.equal(new Set(Array.from({ length: 75 }, (_, k) => at(day + k).rows[5].score)).size, 1);
  // the hour row changes only on the candle that ends an hour (the 12th, 24th, … of the session)
  for (let k = 1; k < 72; k++) if (at(day + k).rows[3].score !== at(day + k - 1).rows[3].score) assert.equal((k + 1) % 12, 0, `candle ${k}`);
});

test('a chart coarser than a timeframe cannot build it: no vote', () => {
  const bars = nse(40, wavy).filter((_, n) => n % 3 === 0);
  const rows = mtfReader(bars, 900, IST)(bars.length - 1).rows;
  assert.equal(rows[0].vote, null);
  assert.equal(rows[0].why, 'chart candles too long');
  assert.ok(rows[1].vote != null);
});

// ── the strategy ──

const NY = 'America/New_York';
const M5 = 300;
/** Order flow that follows each candle's colour, on "recorded ticks" (as ar-strategy.test.mjs). */
const footprints = (bars) =>
  bars.map((b) => {
    const d = (b.close >= b.open ? 1 : -1) * 0.4 * b.volume;
    return { poc: 0, levels: [{ price: b.close, bid: (b.volume - d) / 2, ask: (b.volume + d) / 2 }], delta: d, total: b.volume, step: 1, source: 'ticks' };
  });
const CFG = { windowStart: 0, windowEnd: 1440, flatAt: 99999, envRule: 'efficiency', envWindow: 6, envWindow4h: 3, sideways: 'warn', range: 'swing', entry: 'close', chopRule: 'off' };
const market = nse(40, wavy);
const go = (cfg) => runArStrategy(market, { timeZone: IST, chartSecs: M5, footprints: footprints(market), cfg: { ...CFG, ...cfg } });
/** A trade without what the bias adds, and without the checklist words it quotes. */
const plain = ({ mtfBias: _m, warnings: _w, ...t }) => t;

test('off by default; absent, off, unknown and pre-2026-12-19 settings trade, skip, read and count identically', () => {
  assert.equal(AR_STRATEGY_DEFAULTS.mtfBias, 'off');
  for (const tz of [IST, NY]) assert.equal(arStrategyDefaults(tz).mtfBias, 'off');
  assert.equal(mtfBiasMode({}), 'off');
  assert.equal(mtfBiasMode({ mtfBias: true }), 'off');
  const absent = go({});
  assert.ok(absent.trades.length > 0, 'the scenario must trade');
  assert.ok(absent.ends.length > 0 && absent.skips.length > 0);
  assert.deepEqual(go({ mtfBias: 'off' }), absent);
  assert.deepEqual(go({ mtfBias: undefined }), absent);
  assert.deepEqual(go({ mtfBias: 'something else' }), absent);
  assert.ok(absent.trades.every((t) => !('mtfBias' in t)));
  assert.ok(absent.reads.every((r) => !/multi-timeframe/.test(r.checks.environment.text)));
  // an old preset (no `locVersion`) is not given the key, and the new one does not stamp it
  assert.equal('mtfBias' in migrateLocations({ range: 'both' }), false);
  const stamped = go({ locVersion: 2 });
  assert.deepEqual(go({ locVersion: 2, mtfBias: 'off' }), stamped);
});

test('chart-only: never carried to the live trader by a chart edit; saved values keep their type', () => {
  assert.ok(CHART_ONLY_KEYS.includes('mtfBias'));
  assert.equal('mtfBias' in traderPart({ mtfBias: 'block' }), false);
  assert.deepEqual(cleanCfg({ mtfBias: 'tag' }), { mtfBias: 'tag' });
  assert.deepEqual(cleanCfg({ mtfBias: true }), {});
});

test('tag: the same trades, each labelled from the read at its confirmation candle', () => {
  const off = go({});
  const tag = go({ mtfBias: 'tag' });
  assert.deepEqual(tag.trades.map(plain), off.trades.map(plain));
  assert.deepEqual(tag.skips, off.skips);
  assert.deepEqual(tag.ends, off.ends);
  const at = mtfReader(market, M5, IST);
  for (const t of tag.trades) assert.equal(t.mtfBias ?? null, mtfSide(at(t.confirmIndex), t.dir));
  assert.ok(tag.trades.some((t) => t.mtfBias), 'at least one has a read');
  assert.match(tag.reads.at(-1).checks.environment.text, /multi-timeframe bias: .*5m [▲▼], 15m [▲▼], 30m [▲▼].*1h [▲▼], 4h [▲▼], D [▲▼], W no vote/);
});

test('block: only trades both groups agree with; the rest are refused by name and counted as mtf', () => {
  const block = go({ mtfBias: 'block' });
  assert.ok(block.trades.every((t) => t.mtfBias === 'with'));
  const refused = block.ends.filter((e) => e.why === 'mtf');
  assert.ok(refused.length > 0);
  assert.ok(refused.every((e) => /^multi-timeframe bias: lower .* higher .*: no (long|short)$/.test(e.note)));
  const at = mtfReader(market, M5, IST);
  for (const s of block.skips.filter((k) => /^multi-timeframe bias/.test(k.reason))) {
    assert.equal(s.step, 'environment');
    assert.notEqual(mtfSide(at(s.index), s.dir), 'with');
  }
});
