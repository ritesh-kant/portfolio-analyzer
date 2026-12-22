import { bollinger, ema, macd, rsi } from './indicators.ts';
import { aggregateBars, wallClock } from './timeframes.ts';
import type { Bar } from './types';

/**
 * The multi-timeframe sentiment Christopher Creamer ("Thraxx Trades") describes in `pAtJqUhTb5g`, his free
 * TradingView script "MTF Sentiment Pro" (Pine source public; the rules were read there, this code is our own).
 *
 * Seven timeframes, each Bullish or Bearish from a weighted vote (5:18–8:42). His own weights and lengths, from his
 * settings window at 6:12, not the script's defaults:
 *
 *   EMA 21          2      close above it
 *   OBV             2      on-balance volume rose on the last candle
 *   MACD 12/26/9    1.75   histogram above zero
 *   Bollinger 20/2  1.25   close above / below the middle band (exactly on it: no points)
 *   RSI 14          1      above 50
 *   VWAP            2.5    close above it (the session's, his script's default anchor)
 *   price action    1      a higher high AND a higher low than the candle before (only in the script's source)
 *
 * Each adds its weight or takes it off; a total above zero is Bullish, anything else Bearish (there is no neutral).
 * Lower group: Bullish when 2 of 3 are. Higher group: Bullish when 3 of 4 are. Otherwise Bearish, so 2–2 above is
 * Bearish, as his table shows at 11:44–12:00.
 *
 * What is OURS, because words and script differ: each timeframe is calculated on ITS OWN closed candles, which is what
 * he says it does (0:56–1:14). The published script takes only the prices from the timeframe and runs EMA, RSI, MACD,
 * Bollinger and VWAP over the chart's candles, and OBV on the chart alone, so its rows mostly follow the chart (in his
 * replay the weekly row flips several times in about a day) and depend on when the chart was opened. The rows here will
 * therefore not always match his table.
 * Also ours: a timeframe votes only from candles that have closed; without the 34 candles MACD needs it has NO vote
 * (Pine would count the gaps as bearish); VWAP and OBV sit out where they say nothing (a session's first candle, so
 * every daily and weekly one, is its own VWAP; a candle without volume does not move OBV).
 */

export type Vote = 1 | -1;
export type MtfIndicator = 'ema' | 'obv' | 'macd' | 'bb' | 'rsi' | 'vwap' | 'price';

export const MTF_WEIGHTS: Record<MtfIndicator, number> = { ema: 2, obv: 2, macd: 1.75, bb: 1.25, rsi: 1, vwap: 2.5, price: 1 };

/** Closed candles a timeframe needs before it votes: MACD's slow EMA (26), then its 9-candle signal line. */
export const MTF_MIN_CANDLES = 34;

export type MtfRowKey = '5m' | '15m' | '30m' | '1h' | '4h' | 'D' | 'W';
/** His seven timeframes (settings window, 5:32). `secs` 0: built from whole sessions. */
export const MTF_ROWS: readonly { key: MtfRowKey; group: 'lower' | 'higher'; secs: number }[] = [
  { key: '5m', group: 'lower', secs: 300 },
  { key: '15m', group: 'lower', secs: 900 },
  { key: '30m', group: 'lower', secs: 1800 },
  { key: '1h', group: 'higher', secs: 3600 },
  { key: '4h', group: 'higher', secs: 14400 },
  { key: 'D', group: 'higher', secs: 0 },
  { key: 'W', group: 'higher', secs: 0 },
];

/** One candle's votes: +1 / −1, 0 = no points (still in the total), null = says nothing here. */
export type MtfVotes = Record<MtfIndicator, Vote | 0 | null>;

export interface MtfRow {
  key: MtfRowKey;
  group: 'lower' | 'higher';
  /** Bullish 1, bearish −1, null = no vote (`why`). */
  vote: Vote | null;
  score: number | null;
  votes: MtfVotes | null;
  why?: string;
}

export interface MtfRead {
  rows: MtfRow[];
  /** Null: the timeframes without a vote could still decide it. */
  lower: Vote | null;
  higher: Vote | null;
}

/** Every candle's votes, or null before `MTF_MIN_CANDLES`. `session[k]`: which session candle k started in (VWAP resets there). */
export function mtfVotes(bars: Bar[], session: number[]): (MtfVotes | null)[] {
  const close = bars.map((b) => b.close);
  const e = ema(close, 21);
  const r = rsi(close, 14);
  const hist = macd(close, 12, 26, 9).hist;
  const mid = bollinger(close, 20, 2).basis;
  let pv = 0;
  let vol = 0;
  let inSession = 0;
  return bars.map((b, k) => {
    const prev = bars[k - 1];
    if (k === 0 || session[k] !== session[k - 1]) pv = vol = inSession = 0;
    pv += b.close * b.volume;
    vol += b.volume;
    inSession += 1;
    if (!prev || e[k] == null || r[k] == null || hist[k] == null || mid[k] == null) return null;
    const up = (on: boolean): Vote => (on ? 1 : -1);
    return {
      ema: up(b.close > e[k]!),
      rsi: up(r[k]! > 50),
      macd: up(hist[k]! > 0),
      bb: b.close > mid[k]! ? 1 : b.close < mid[k]! ? -1 : 0,
      vwap: inSession > 1 && vol > 0 ? up(b.close > pv / vol) : null,
      obv: b.volume > 0 ? up(b.close > prev.close) : null,
      price: up(b.high > prev.high && b.low > prev.low),
    };
  });
}

/** The weighted total of one candle's votes. */
export function mtfScore(votes: MtfVotes): number {
  return (Object.keys(MTF_WEIGHTS) as MtfIndicator[]).reduce((sum, k) => sum + (votes[k] ?? 0) * MTF_WEIGHTS[k], 0);
}

/**
 * A group's overall: Bullish with `need` bullish votes, else Bearish. A timeframe without a vote counts for neither
 * side: the group reads Bearish only once the missing ones could no longer make it Bullish, and is null until then.
 */
export function mtfOverall(votes: (Vote | null)[], need: number): Vote | null {
  const bull = votes.filter((v) => v === 1).length;
  if (bull >= need) return 1;
  return bull + votes.filter((v) => v == null).length < need ? -1 : null;
}

/** Monday-based week of a wall-clock time, six hours later so a Sunday-evening futures session opens the new week. */
const mondayWeek = (t: number) => Math.floor((Math.floor((t + 6 * 3600) / 86400) + 3) / 7);

/** Merge whole sessions (each [from, to] in `bars`) into one candle per group key. */
function mergeSessions(bars: Bar[], starts: number[], keyOf: (session: number) => number): { bars: Bar[]; lastSession: number[] } {
  const out: Bar[] = [];
  const lastSession: number[] = [];
  let key = NaN;
  starts.forEach((from, s) => {
    const part = bars.slice(from, starts[s + 1] ?? bars.length);
    const k = keyOf(s);
    if (k !== key) {
      out.push({ ...part[0]!, volume: 0 });
      lastSession.push(s);
      key = k;
    }
    const cur = out[out.length - 1]!;
    for (const b of part) {
      cur.high = Math.max(cur.high, b.high);
      cur.low = Math.min(cur.low, b.low);
      cur.close = b.close;
      cur.volume += b.volume;
    }
    lastSession[lastSession.length - 1] = s;
  });
  return { bars: out, lastSession };
}

/**
 * The read at each chart candle's close, from closed candles only: an intraday candle once its time is up, a daily one
 * once the next session has begun, a weekly one once the next week's first session has. `chartSecs` coarser than a
 * timeframe (or not dividing it) cannot build it: no vote.
 */
export function mtfReader(bars: Bar[], chartSecs: number, timeZone: string): (i: number) => MtfRead {
  const gap = Math.max(3600, chartSecs);
  const starts: number[] = [];
  const sessionOf = bars.map((b, i) => {
    if (i === 0 || b.time - bars[i - 1]!.time > gap) starts.push(i);
    return starts.length - 1;
  });
  /** The session a time falls in (the last one that had started). */
  const sessionsOf = (tf: Bar[]) => {
    let s = 0;
    return tf.map((c) => {
      while (s + 1 < starts.length && bars[starts[s + 1]!]!.time <= c.time) s++;
      return s;
    });
  };
  const tables = MTF_ROWS.map((row) => {
    if (row.key === 'D' || row.key === 'W') {
      const merged = mergeSessions(bars, starts, row.key === 'D' ? (s) => s : (s) => mondayWeek(wallClock(bars[starts[s]!]!.time, timeZone)));
      const votes = mtfVotes(merged.bars, merged.bars.map((_, k) => k));
      // candle k has closed once a session after its last one has begun
      const doneAt = new Array<number>(starts.length).fill(0);
      let k = 0;
      for (let s = 0; s < starts.length; s++) {
        while (k < merged.lastSession.length && merged.lastSession[k]! < s) k++;
        doneAt[s] = k;
      }
      return { row, votes, done: (i: number) => doneAt[sessionOf[i]!]! };
    }
    if (row.secs < chartSecs || row.secs % chartSecs !== 0) return { row, votes: null, done: () => 0 };
    const tf = row.secs === chartSecs ? bars : aggregateBars(bars, row.secs, timeZone);
    const votes = mtfVotes(tf, sessionsOf(tf));
    const doneAt: number[] = [];
    let k = 0;
    for (const b of bars) {
      while (k < tf.length && tf[k]!.time + row.secs <= b.time + chartSecs) k++;
      doneAt.push(k);
    }
    return { row, votes, done: (i: number) => doneAt[i]! };
  });
  return (i) => {
    const rows = tables.map(({ row, votes, done }): MtfRow => {
      const base = { key: row.key, group: row.group };
      if (!votes) return { ...base, vote: null, score: null, votes: null, why: 'chart candles too long' };
      const n = done(i);
      const v = n > 0 ? votes[n - 1]! : null;
      if (!v) return { ...base, vote: null, score: null, votes: null, why: `${n} of ${MTF_MIN_CANDLES} closed candles` };
      const score = mtfScore(v);
      return { ...base, vote: score > 0 ? 1 : -1, score, votes: v };
    });
    const of = (g: 'lower' | 'higher') => rows.filter((r) => r.group === g).map((r) => r.vote);
    return { rows, lower: mtfOverall(of('lower'), 2), higher: mtfOverall(of('higher'), 3) };
  };
}

/** A direction against the read: both groups its way, both the other way, or the two disagreeing; null = a group has no read. */
export function mtfSide(read: MtfRead, dir: 'long' | 'short'): 'with' | 'against' | 'mixed' | null {
  if (read.lower == null || read.higher == null) return null;
  if (read.lower !== read.higher) return 'mixed';
  return (read.lower === 1) === (dir === 'long') ? 'with' : 'against';
}

const word = (v: Vote | null) => (v == null ? 'no read' : v === 1 ? 'bullish' : 'bearish');

/** One group in words: "lower bullish (5m ▲ 15m ▲ 30m ▼)"; a timeframe without a vote says why. */
export function mtfGroupWords(read: MtfRead, group: 'lower' | 'higher'): string {
  const rows = read.rows.filter((r) => r.group === group).map((r) => (r.vote == null ? `${r.key} no vote (${r.why})` : `${r.key} ${r.vote === 1 ? '▲' : '▼'}`));
  return `${group} ${word(read[group])} (${rows.join(', ')})`;
}
