import { atr } from './indicators.ts';
import { aggregateBars, sessionDay, wallClock } from './timeframes.ts';
import type { Bar } from './types';
import { buildProfile } from './volume-profile.ts';

/**
 * The "Auction Resolution" (AR) model's mechanical pieces, from the course in
 * research/specs/orderflow-course-ar-model.md. Pure functions over bars, so the chart and the backtest
 * (phase 3) share one implementation.
 *
 * Every value carries the candle index at which it became KNOWN where that matters (a swing is only a swing once
 * price has moved away from it), so the backtest can replay it without look-ahead. The chart simply draws the
 * latest state.
 */

// ── sessions ────────────────────────────────────────────────────────────────────

export type SessionKey = 'asia' | 'london' | 'ny' | 'open';

export interface SessionSpec {
  key: SessionKey;
  label: string;
  /** Minutes after midnight on `tz`'s clock; `end` is exclusive. start > end crosses midnight. */
  start: number;
  end: number;
  /** The clock the times are on. Omitted: the chart's exchange time zone. */
  tz?: string;
}

const NEW_YORK = 'America/New_York';
const INDIA = 'Asia/Kolkata';

/**
 * Defaults on the New York clock, whatever market the chart shows: these are global sessions. He never states his
 * windows; these are the common ICT "kill zones" and his own trading window (the first 90 minutes after the 09:30
 * open).
 */
export const AR_SESSIONS: SessionSpec[] = [
  { key: 'asia', label: 'Asia', start: 20 * 60, end: 24 * 60, tz: NEW_YORK },
  { key: 'london', label: 'London', start: 2 * 60, end: 5 * 60, tz: NEW_YORK },
  { key: 'ny', label: 'New York', start: 9 * 60 + 30, end: 11 * 60, tz: NEW_YORK },
];

/**
 * How the AR model maps onto the market a chart shows. The course trades US index futures; elsewhere the session
 * parts are OUR adaptation:
 * - `us` (everything that is not NSE): his New York sessions; entries may confirm 09:30–16:00 and are flat by 16:00
 *   New York (the operator removed his 09:30–11:00 limit on 2026-11-25; the "New York" box still marks it).
 * - `nse`: NSE trades 09:15–15:30 India time only, so New York's open (19:00–20:00 India) and the overnight Asia
 *   session never happen on it. Entries may confirm all session (09:15–15:15: the operator removed the first-90-minutes
 *   limit on 2026-11-25; the "NSE open" box still marks 09:15–10:45), flat by 15:15 (before the
 *   broker's intraday square-off), and the Asia-range levels do not apply.
 */
export interface ArMarket {
  key: 'us' | 'nse';
  /** The clock the sessions, trade window and flat time are on. */
  tz: string;
  /** That clock in words, for the UI ("New York time"). */
  clock: string;
  sessions: SessionSpec[];
  window: { start: number; end: number };
  flatAt: number;
  /** Has an overnight Asia session to hang the AVR levels off. */
  hasAsia: boolean;
}

const US_MARKET: ArMarket = {
  key: 'us',
  tz: NEW_YORK,
  clock: 'New York',
  sessions: AR_SESSIONS,
  window: { start: 9 * 60 + 30, end: 16 * 60 },
  flatAt: 16 * 60,
  hasAsia: true,
};

const NSE_MARKET: ArMarket = {
  key: 'nse',
  tz: INDIA,
  clock: 'India',
  sessions: [{ key: 'open', label: 'NSE open', start: 9 * 60 + 15, end: 10 * 60 + 45, tz: INDIA }],
  window: { start: 9 * 60 + 15, end: 15 * 60 + 15 },
  flatAt: 15 * 60 + 15,
  hasAsia: false,
};

/** The market profile for a chart, from its exchange time zone. */
export function arMarket(timeZone: string): ArMarket {
  return timeZone === INDIA || timeZone === 'Asia/Calcutta' ? NSE_MARKET : US_MARKET;
}

export interface SessionBox {
  key: SessionKey;
  label: string;
  /** Wall-clock date (YYYY-MM-DD) the session STARTED on. */
  day: string;
  from: number;
  to: number;
  high: number;
  low: number;
  /** Still forming: the last chart candle is inside it. */
  open: boolean;
}

const minuteOfDay = (wall: number) => Math.floor((((wall % 86400) + 86400) % 86400) / 60);

function inSession(m: number, s: SessionSpec): boolean {
  return s.start < s.end ? m >= s.start && m < s.end : m >= s.start || m < s.end;
}

/** One box per session occurrence on the chart's candles (intraday only). Default sessions: `arMarket`'s. */
export function sessionBoxes(
  bars: Bar[],
  timeZone: string,
  specs: SessionSpec[] = arMarket(timeZone).sessions,
): SessionBox[] {
  const out: SessionBox[] = [];
  const open = new Map<SessionKey, SessionBox>();
  bars.forEach((b, i) => {
    for (const s of specs) {
      const wall = wallClock(b.time, s.tz ?? timeZone);
      const m = minuteOfDay(wall);
      if (!inSession(m, s)) continue;
      // a session that crosses midnight belongs to the day it started on
      const startWall = s.start > s.end && m < s.end ? wall - 86400 : wall;
      const day = new Date(startWall * 1000).toISOString().slice(0, 10);
      let box = open.get(s.key);
      if (!box || box.day !== day) {
        box = { key: s.key, label: s.label, day, from: i, to: i, high: b.high, low: b.low, open: false };
        open.set(s.key, box);
        out.push(box);
      }
      box.to = i;
      box.high = Math.max(box.high, b.high);
      box.low = Math.min(box.low, b.low);
    }
  });
  const last = bars[bars.length - 1];
  if (last) {
    for (const s of specs) {
      const m = minuteOfDay(wallClock(last.time, s.tz ?? timeZone));
      const box = open.get(s.key);
      if (box && box.to === bars.length - 1 && inSession(m, s)) box.open = true;
    }
  }
  return out.sort((a, b) => a.from - b.from);
}

// ── Asia-range volatility levels ("AVR") ────────────────────────────────────────

/**
 * His projection unit as a share of the 20-day daily ATR. Read off his indicator's own table on two days:
 * ATR 278.74 → up 41.81 (15.0 %), ATR 485.69 → up 63.0 (13.0 %); the down unit was 1.067 × up both times.
 * Interpolated linearly between those readings and clamped, which mimics his "volatility normalization".
 * Approximate: a reconstruction, not his formula.
 */
export function avrUnits(dailyAtr: number): { up: number; down: number } {
  const [a1, s1] = [278.74, 41.81 / 278.74];
  const [a2, s2] = [485.69, 63.0 / 485.69];
  const share = Math.min(0.16, Math.max(0.12, s1 + ((dailyAtr - a1) * (s2 - s1)) / (a2 - a1)));
  const up = dailyAtr * share;
  return { up, down: up * (44.6 / 41.81) };
}

export type AvrLevelKey = 'l1' | 'avrMinus' | 'avr' | 'avrPlus' | 'max';

/** Distance from the Asia high (up) / low (down) in projection units, measured off his chart (± ~5 points). */
export const AVR_LEVELS: { key: AvrLevelKey; label: string; at: number; band: number }[] = [
  { key: 'l1', label: 'Level 1', at: 0.5, band: 0.25 },
  { key: 'avrMinus', label: 'AVR−', at: 1.25, band: 0 },
  { key: 'avr', label: 'AVR', at: 2.5, band: 0.25 },
  { key: 'avrPlus', label: 'AVR+', at: 4.5, band: 0.25 },
  { key: 'max', label: 'Max', at: 6.5, band: 0.25 },
];

export interface AvrLevel {
  key: AvrLevelKey;
  label: string;
  side: 'up' | 'down';
  /** Band edges (equal for a line). */
  lo: number;
  hi: number;
}

export interface AvrDay {
  /** The Asia session the levels hang off. */
  asia: SessionBox;
  /** Candle indices the levels are drawn over: from the end of Asia to the candle before the next Asia starts. */
  from: number;
  to: number;
  atr: number;
  up: number;
  down: number;
  eq: number;
  q1: number;
  q3: number;
  levels: AvrLevel[];
}

/**
 * Wilder ATR of daily candles, keyed by the wall-clock date of each daily candle. The value for date D uses
 * candles up to and including D.
 */
export function dailyAtrByDay(daily: Bar[], timeZone: string, length = 20): Map<string, number> {
  const series = atr(daily, length);
  const out = new Map<string, number>();
  daily.forEach((b, i) => {
    const v = series[i];
    if (v != null) out.set(sessionDay(b.time, timeZone), v);
  });
  return out;
}

/** The ATR known on `day`: the latest daily candle dated on or before it. */
function atrAsOf(byDay: Map<string, number>, sortedDays: string[], day: string): number | null {
  let lo = 0;
  let hi = sortedDays.length - 1;
  let best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (sortedDays[mid]! <= day) {
      best = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return best < 0 ? null : (byDay.get(sortedDays[best]!) ?? null);
}

/**
 * AVR levels for every COMPLETED Asia session on the chart. The ATR is the one known when Asia started
 * (daily candles dated on or before that evening), so a level never uses the day it is drawn on.
 */
export function avrDays(bars: Bar[], boxes: SessionBox[], atrByDay: Map<string, number>): AvrDay[] {
  const days = [...atrByDay.keys()].sort();
  const asia = boxes.filter((b) => b.key === 'asia');
  const out: AvrDay[] = [];
  asia.forEach((box, k) => {
    if (box.open) return;
    const a = atrAsOf(atrByDay, days, box.day);
    if (a == null) return;
    const { up, down } = avrUnits(a);
    const range = box.high - box.low;
    const levels: AvrLevel[] = [];
    for (const l of AVR_LEVELS) {
      levels.push({
        key: l.key,
        label: l.label,
        side: 'up',
        lo: box.high + (l.at - l.band) * up,
        hi: box.high + (l.at + l.band) * up,
      });
      levels.push({
        key: l.key,
        label: l.label,
        side: 'down',
        lo: box.low - (l.at + l.band) * down,
        hi: box.low - (l.at - l.band) * down,
      });
    }
    const next = asia[k + 1];
    out.push({
      asia: box,
      from: Math.min(bars.length - 1, box.to + 1),
      to: next ? next.from - 1 : bars.length - 1,
      atr: a,
      up,
      down,
      eq: box.low + range / 2,
      q1: box.low + range / 4,
      q3: box.low + (3 * range) / 4,
      levels,
    });
  });
  return out.filter((d) => d.to >= d.from);
}

// ── swings and market structure ─────────────────────────────────────────────────

export interface Pivot {
  index: number;
  price: number;
  kind: 'H' | 'L';
  /** Candle index at which price had moved far enough away for this to count as a swing (no look-ahead). */
  confirmedAt: number;
}

export interface Swings {
  pivots: Pivot[];
  /** The running extreme of the leg still in progress (not a swing yet). */
  tentative: { index: number; price: number; kind: 'H' | 'L' } | null;
}

/**
 * ZigZag swings: a high/low becomes a swing once price moves `mult` × ATR(`atrLength`) away from it. This is our
 * reading of his "significant swing"; he never defines one.
 */
export function swings(bars: Bar[], mult = 2, atrLength = 14): Swings {
  const pivots: Pivot[] = [];
  const a = atr(bars, atrLength);
  let trend = 0;
  let hi = 0;
  let lo = 0;
  const lowestSince = (from: number, to: number) => {
    let k = to;
    for (let j = from; j <= to; j++) if (bars[j]!.low < bars[k]!.low) k = j;
    return k;
  };
  const highestSince = (from: number, to: number) => {
    let k = to;
    for (let j = from; j <= to; j++) if (bars[j]!.high > bars[k]!.high) k = j;
    return k;
  };
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]!;
    const t = (a[i] ?? null) == null ? null : a[i]! * mult;
    if (trend >= 0 && b.high > bars[hi]!.high) hi = i;
    if (trend <= 0 && b.low < bars[lo]!.low) lo = i;
    if (t == null) continue;
    if (trend === 0) {
      if (bars[hi]!.high - b.low >= t && hi < i) {
        pivots.push({ index: hi, price: bars[hi]!.high, kind: 'H', confirmedAt: i });
        trend = -1;
        lo = lowestSince(hi + 1, i);
      } else if (b.high - bars[lo]!.low >= t && lo < i) {
        pivots.push({ index: lo, price: bars[lo]!.low, kind: 'L', confirmedAt: i });
        trend = 1;
        hi = highestSince(lo + 1, i);
      }
    } else if (trend === 1) {
      if (bars[hi]!.high - b.low >= t && hi < i) {
        pivots.push({ index: hi, price: bars[hi]!.high, kind: 'H', confirmedAt: i });
        trend = -1;
        lo = lowestSince(hi + 1, i);
      }
    } else if (b.high - bars[lo]!.low >= t && lo < i) {
      pivots.push({ index: lo, price: bars[lo]!.low, kind: 'L', confirmedAt: i });
      trend = 1;
      hi = highestSince(lo + 1, i);
    }
  }
  const tentative =
    trend === 1
      ? { index: hi, price: bars[hi]!.high, kind: 'H' as const }
      : trend === -1
        ? { index: lo, price: bars[lo]!.low, kind: 'L' as const }
        : null;
  return { pivots, tentative };
}

export type StructureLabel = 'HH' | 'LH' | 'HL' | 'LL';

/** HH/LH for each swing high vs the previous swing high; HL/LL for lows. The first of each kind has none. */
export function structureLabels(pivots: Pivot[]): (StructureLabel | null)[] {
  let lastH: number | null = null;
  let lastL: number | null = null;
  return pivots.map((p) => {
    if (p.kind === 'H') {
      const label = lastH == null ? null : p.price > lastH ? 'HH' : 'LH';
      lastH = p.price;
      return label;
    }
    const label = lastL == null ? null : p.price > lastL ? 'HL' : 'LL';
    lastL = p.price;
    return label;
  });
}

export type Bias = 'bull' | 'bear' | 'neutral';

/** Higher high + higher low = bull, lower high + lower low = bear, anything else neutral (his plain structure read). */
export function structureBias(pivots: Pivot[]): Bias {
  const labels = structureLabels(pivots);
  let h: StructureLabel | null = null;
  let l: StructureLabel | null = null;
  for (let i = pivots.length - 1; i >= 0 && (h == null || l == null); i--) {
    if (pivots[i]!.kind === 'H' && h == null) h = labels[i]!;
    if (pivots[i]!.kind === 'L' && l == null) l = labels[i]!;
  }
  if (h === 'HH' && l === 'HL') return 'bull';
  if (h === 'LH' && l === 'LL') return 'bear';
  return 'neutral';
}

/**
 * Trend per candle by break of structure, the way a trader reads a chart (OUR rule; he gives none):
 * - It starts once the swings show a pattern (`structureBias`: higher high + higher low, or the reverse).
 * - In an uptrend the "protected low" is the swing low that led to the latest higher high. The trend stays up until
 *   a candle CLOSES below it by more than `tolMult` × ATR, then turns down (protected high = the latest swing high).
 *   Downtrends mirror it.
 * A single slightly lower high, or a wick through an old low, does not flip it (`structureBias` alone would).
 * Each value uses only swings confirmed by that candle and that candle's close: no look-ahead.
 */
export function structureTrend(bars: Bar[], pivots: Pivot[], tolMult = 0.25, atrLength = 14): Bias[] {
  const out: Bias[] = new Array(bars.length).fill('neutral');
  const a = atr(bars, atrLength);
  const known: Pivot[] = [];
  const lastOf = (kind: 'H' | 'L', before = known.length) => {
    for (let j = before - 1; j >= 0; j--) if (known[j]!.kind === kind) return known[j]!;
    return null;
  };
  let state: Bias = 'neutral';
  let prot: number | null = null;
  let k = 0;
  for (let i = 0; i < bars.length; i++) {
    while (k < pivots.length && pivots[k]!.confirmedAt <= i) {
      const p = pivots[k++]!;
      known.push(p);
      if (state === 'neutral') {
        const s = structureBias(known);
        if (s !== 'neutral') {
          state = s;
          prot = lastOf(s === 'bull' ? 'L' : 'H')?.price ?? null;
        }
        continue;
      }
      const prevSame = lastOf(p.kind, known.length - 1);
      const prevOpp = lastOf(p.kind === 'H' ? 'L' : 'H', known.length - 1);
      // a new higher high (uptrend) / lower low (downtrend) moves the protected level to the swing before it
      if (state === 'bull' && p.kind === 'H' && prevSame && p.price > prevSame.price && prevOpp) prot = prevOpp.price;
      if (state === 'bear' && p.kind === 'L' && prevSame && p.price < prevSame.price && prevOpp) prot = prevOpp.price;
    }
    const tol = (a[i] ?? 0) * tolMult;
    const c = bars[i]!.close;
    if (state === 'bull' && prot != null && c < prot - tol) {
      state = 'bear';
      prot = lastOf('H')?.price ?? null;
    } else if (state === 'bear' && prot != null && c > prot + tol) {
      state = 'bull';
      prot = lastOf('L')?.price ?? null;
    }
    out[i] = state;
  }
  return out;
}

/**
 * Trend per candle from the latest swings only, with "unclear" as a real answer (OUR rule, the AR strategy's default):
 * - up   = the latest swing high is higher than the one before AND the latest swing low is higher than the one before;
 * - down = both lower;
 * - anything else (higher high + lower low, lower high + higher low) is neutral: no clear direction.
 * A candle that CLOSES past the latest swing on the other side (by more than `tolMult` × ATR) drops the trend to
 * neutral straight away. It never flips straight to the opposite direction: that takes the new swings to confirm it.
 * Each value uses only swings confirmed by that candle and that candle's close: no look-ahead.
 */
export function swingTrend(bars: Bar[], pivots: Pivot[], tolMult = 0.25, atrLength = 14): Bias[] {
  const out: Bias[] = new Array(bars.length).fill('neutral');
  const a = atr(bars, atrLength);
  const known: Pivot[] = [];
  let k = 0;
  let base: Bias = 'neutral';
  let broken = false;
  for (let i = 0; i < bars.length; i++) {
    let changed = false;
    while (k < pivots.length && pivots[k]!.confirmedAt <= i) {
      known.push(pivots[k++]!);
      changed = true;
    }
    if (changed) {
      base = structureBias(known);
      broken = false;
    }
    if (base !== 'neutral' && !broken) {
      const tol = (a[i] ?? 0) * tolMult;
      const c = bars[i]!.close;
      let lastH: Pivot | null = null;
      let lastL: Pivot | null = null;
      for (let j = known.length - 1; j >= 0 && (!lastH || !lastL); j--) {
        if (known[j]!.kind === 'H' && !lastH) lastH = known[j]!;
        if (known[j]!.kind === 'L' && !lastL) lastL = known[j]!;
      }
      if (base === 'bull' && lastL && c < lastL.price - tol) broken = true;
      if (base === 'bear' && lastH && c > lastH.price + tol) broken = true;
    }
    out[i] = broken ? 'neutral' : base;
  }
  return out;
}

/** Bias on daily plus his four timeframes, built from the chart's candles (a timeframe finer than the chart is null). */
export function biasLadder(
  bars: Bar[],
  chartSecs: number,
  timeZone: string,
  mult = 2,
): { label: string; secs: number; bias: Bias | null }[] {
  const tfs = [
    { label: '1D', secs: 86400 },
    { label: '4h', secs: 14400 },
    { label: '1h', secs: 3600 },
    { label: '15m', secs: 900 },
    { label: '5m', secs: 300 },
  ];
  return tfs.map(({ label, secs }) => {
    if (secs < chartSecs || !bars.length) return { label, secs, bias: null };
    const tfBars = secs === chartSecs ? bars : aggregateBars(bars, secs, timeZone);
    return {
      label,
      secs,
      bias: tfBars.length > 30 ? (structureTrend(tfBars, swings(tfBars, mult).pivots).at(-1) ?? 'neutral') : null,
    };
  });
}

// ── range Fibonacci zone, value area, premium / discount ────────────────────────

/** His retracement levels; 0.705–0.886 is the zone he trades, a close beyond 0.886 cancels it. */
export const FIB_LEVELS = [0.5, 0.62, 0.705, 0.788, 0.886, 1.1] as const;

/**
 * Stand-in for his private "dark pool decoder" (research/specs/orderflow-course-ar-model.md §2a′): a box inside the
 * leg's retracement with three levels, the near edge, the line where his shading changes, and the far edge. A close
 * past the far edge cancels it.
 *
 * NOT his formula. These are the medians of five boxes measured off his screen (1:25–1:42 in the video): near 0.54–0.73,
 * change 0.71–0.83, far 0.77–0.87. His real box moves between those ranges for a reason the video does not show.
 */
export const DECODER_LEVELS = { near: 0.62, mid: 0.75, far: 0.81 } as const;

export interface DecoderBox {
  /** Prices of the three levels, measured back from the leg's end like the Fib levels. */
  near: number;
  mid: number;
  far: number;
  top: number;
  bottom: number;
}

export interface DecoderLevels {
  near: number;
  mid: number;
  far: number;
}

/** The decoder stand-in for the leg `from` → `to`. */
export function decoderBox(from: Pivot, to: Pivot, levels: DecoderLevels = DECODER_LEVELS): DecoderBox {
  const span = to.price - from.price;
  const at = (lvl: number) => to.price - lvl * span;
  const near = at(levels.near);
  const mid = at(levels.mid);
  const far = at(levels.far);
  return { near, mid, far, top: Math.max(near, far), bottom: Math.min(near, far) };
}

/**
 * waiting: price has not come back to the box yet. in box: it has, and nothing is decided.
 * held: after touching the box, price went back to the leg's end (his target). broken: a candle closed past the far
 * edge. extended: price ran past the leg's end before ever retracing, so a new leg forms and the box never came
 * into play.
 */
export type DecoderStatus = 'waiting' | 'in box' | 'held' | 'broken' | 'extended';

export interface DecoderZone {
  from: Pivot;
  to: Pivot;
  /** up leg → box below, a long idea (discount); down leg → box above, a short idea (premium). */
  dir: 'up' | 'down';
  box: DecoderBox;
  status: DecoderStatus;
  /** First candle that reached the box. */
  touchedAt: number | null;
  /** Candle that decided it (held / broken / extended); null while it is still open. */
  endAt: number | null;
}

/**
 * The "Dark Pool Decoder" indicator: a decoder box on each of the last `count` swing legs, the way he drags it by
 * hand from one swing to the next, followed candle by candle until it is decided. `side` keeps only up legs (longs),
 * only down legs (shorts) or both. A box exists only once its end swing is confirmed (`swings` has no look-ahead).
 */
export function decoderZones(
  bars: Bar[],
  pivots: Pivot[],
  opts: { levels?: DecoderLevels; count?: number; side?: 'both' | 'up' | 'down' } = {},
): DecoderZone[] {
  const levels = opts.levels ?? DECODER_LEVELS;
  const count = Math.max(1, opts.count ?? 3);
  const side = opts.side ?? 'both';
  const out: DecoderZone[] = [];
  for (let k = pivots.length - 1; k >= 1 && out.length < count; k--) {
    const to = pivots[k]!;
    const from = pivots[k - 1]!;
    const dir = to.kind === 'H' ? 'up' : 'down';
    if (side !== 'both' && side !== dir) continue;
    if (to.price === from.price) continue;
    const box = decoderBox(from, to, levels);
    let status: DecoderStatus = 'waiting';
    let touchedAt: number | null = null;
    let endAt: number | null = null;
    for (let i = to.index + 1; i < bars.length && endAt == null; i++) {
      const b = bars[i]!;
      if (dir === 'up') {
        if (touchedAt == null && b.high > to.price) {
          status = 'extended';
          endAt = i;
        } else if (touchedAt != null && i > touchedAt && b.high >= to.price) {
          status = 'held';
          endAt = i;
        } else {
          if (touchedAt == null && b.low <= box.top) {
            touchedAt = i;
            status = 'in box';
          }
          if (b.close < box.bottom) {
            status = 'broken';
            endAt = i;
          }
        }
      } else if (touchedAt == null && b.low < to.price) {
        status = 'extended';
        endAt = i;
      } else if (touchedAt != null && i > touchedAt && b.low <= to.price) {
        status = 'held';
        endAt = i;
      } else {
        if (touchedAt == null && b.high >= box.bottom) {
          touchedAt = i;
          status = 'in box';
        }
        if (b.close > box.top) {
          status = 'broken';
          endAt = i;
        }
      }
    }
    out.push({ from, to, dir, box, status, touchedAt, endAt });
  }
  return out.reverse();
}

/** extended: price ran past the leg's end before retracing, so this zone never came into play. */
export type ZoneStatus = 'waiting' | 'in zone' | 'reacted' | 'target hit' | 'invalidated' | 'extended';

export interface RangeFib {
  /** The leg: `from` is where it started, `to` the swing it ended at (the retracement runs away from `to`). */
  from: Pivot;
  to: Pivot;
  /** up leg → discount zone below, a long idea; down leg → premium zone above, a short idea. */
  dir: 'up' | 'down';
  /** Price of each retracement level, measured back from `to`. */
  levels: { level: number; price: number }[];
  zoneTop: number;
  zoneBottom: number;
  /** Where he aims: the leg's end (the opposite liquidity, "DOL"). */
  target: number;
  /** The "dark pool decoder" stand-in box for this leg (`decoderBox`). */
  decoder: DecoderBox;
  /** Where a close cancels the idea, and where price then tends to run (1.1). */
  invalidation: number;
  extension: number;
  /** Fixed-range volume profile over the leg. */
  vah: number | null;
  val: number | null;
  poc: number | null;
  /** True when the zone sits outside value (below VAL for a long, above VAH for a short), as he requires. */
  outsideValue: boolean | null;
  status: ZoneStatus;
  touchedAt: number | null;
  invalidatedAt: number | null;
  targetAt: number | null;
}

/**
 * The leg the market structure is building, in `dir`, from swings in time order (his "latest clear leg" made of
 * "higher highs and higher lows"; OUR rule for which swings count):
 * - a swing beyond the current leg's end (a higher high for an up leg) starts or extends the leg, from the most
 *   extreme opposite swing since the previous leg end (the lowest low before the breakout);
 * - a swing that stays inside the leg (a lower high in an up leg) is an internal pull-back and changes nothing;
 * - a swing past the leg's origin (a lower low under an up leg's start) ends the structure until a new leg forms.
 * Pass only swings already confirmed; the strategy passes those of the current session.
 */
export function structureLeg(pivots: Pivot[], dir: 'up' | 'down'): [Pivot, Pivot] | null {
  const up = dir === 'up';
  let leg: [Pivot, Pivot] | null = null;
  let since = 0;
  for (let j = 0; j < pivots.length; j++) {
    const p = pivots[j]!;
    if (up ? p.kind === 'H' : p.kind === 'L') {
      if (!leg || (up ? p.price > leg[1].price : p.price < leg[1].price)) {
        let o: Pivot | null = null;
        for (let q = since; q < j; q++) {
          const c = pivots[q]!;
          if ((up ? c.kind === 'L' : c.kind === 'H') && (!o || (up ? c.price < o.price : c.price > o.price))) o = c;
        }
        if (o) {
          leg = [o, p];
          since = j;
        }
      }
    } else if (leg && (up ? p.price < leg[0].price : p.price > leg[0].price)) {
      leg = null;
      since = j;
    }
  }
  return leg;
}

/**
 * OUR adaptation for markets that close overnight (NSE), for `structureLeg`: a session that gaps and runs straight
 * from the open has no swing at its start (the ZigZag carries yesterday's leg across the gap), so its first swing has
 * no origin to measure from. This puts the session's opening extreme in front of `pivots` (the session's own swings,
 * in time order): the lowest low before a first swing high, or the highest high before a first swing low. It counts
 * from when that first swing is confirmed. Unchanged when the session has no swing yet, or the extreme is the swing.
 */
export function withSessionOpen(bars: Bar[], sessionStart: number, pivots: Pivot[]): Pivot[] {
  const first = pivots[0];
  if (!first) return pivots;
  const high = first.kind === 'L';
  let k = sessionStart;
  for (let j = sessionStart; j < first.index; j++) if (high ? bars[j]!.high > bars[k]!.high : bars[j]!.low < bars[k]!.low) k = j;
  if (k >= first.index) return pivots;
  const open: Pivot = { index: k, price: high ? bars[k]!.high : bars[k]!.low, kind: high ? 'H' : 'L', confirmedAt: first.confirmedAt };
  return [open, ...pivots];
}

/**
 * OUR adaptation for markets that close overnight (NSE): a swing leg may not start before the session its end swing
 * is in. A leg from yesterday's low to today's high (with an opening gap between) starts instead at today's lowest
 * low before that high; a down leg at today's highest high. The ZigZag cannot see this on its own: an opening gap
 * is not a pull-back, so yesterday's swing and today's run merge into one leg.
 *
 * Kept as it was when the leg already starts in the session, or when the session's own part is smaller than
 * `minSpan` (the move was mostly the gap). A session break is a gap of over an hour between candles. Reads only
 * candles up to the leg's end: no look-ahead.
 */
export function sessionAnchoredFrom(bars: Bar[], from: Pivot, to: Pivot, minSpan = 0): Pivot {
  let start = to.index;
  while (start > 0 && bars[start]!.time - bars[start - 1]!.time <= 3600) start--;
  if (from.index >= start) return from;
  const up = to.kind === 'H';
  let k = start;
  for (let j = start; j < to.index; j++) if (up ? bars[j]!.low < bars[k]!.low : bars[j]!.high > bars[k]!.high) k = j;
  if (k >= to.index) return from;
  const price = up ? bars[k]!.low : bars[k]!.high;
  if (Math.abs(to.price - price) < minSpan) return from;
  return { index: k, price, kind: from.kind, confirmedAt: from.confirmedAt };
}

/** The week range at one candle: indices of its two extremes, `from` the earlier one, `to` the later one. */
export interface WeekRangeAt {
  from: number;
  to: number;
  /** The high came first: a down leg (premium above, a short idea). */
  down: boolean;
}

/**
 * His "most active range" (condensed course `WEHgjZhg5bI` 17:59–18:59, research/specs/orderflow-course-ar-model.md
 * "Second source"): the swing high and swing low on the hourly over about the last week. OUR codification: the
 * highest high and the lowest low of the candles that started in the last `days` calendar days, up to and including
 * candle i. The leg runs from the earlier extreme to the later one, so a high that came first makes a down leg
 * (premium above, a short idea). Checked against his 20–28 Oct 2026 MNQ example: it gives his zone within 2 points.
 *
 * `toSwing` (2026-12-22): the older end must be a swing. When the window cuts through a move (his 30,113 high of
 * 21 Oct drops out after 7 days and the window's high slides down the slope behind it: 30,093, 30,088, 30,056), the
 * range keeps the swing it came from. He draws from a "swing high" and moves the anchor when price makes a new high or
 * low (`y11pylpC-5M` 14:06, `zT5jcvUM6iU` 15:44), never because a day passed. OURS: a swing = nothing beyond it in the
 * 4 hours of candles before it; at most twice `days` back.
 *
 * null until the candles reach back `days` days. Reads only candles up to i: no look-ahead. O(n) (monotonic queues).
 */
export function weekRanges(bars: Bar[], days = 7, toSwing = false): (WeekRangeAt | null)[] {
  const out: (WeekRangeAt | null)[] = new Array(bars.length).fill(null);
  if (!bars.length) return out;
  let secs = Infinity;
  for (let i = 1; i < Math.min(bars.length, 200); i++) secs = Math.min(secs, bars[i]!.time - bars[i - 1]!.time);
  const back = Math.max(2, Math.ceil(SWING_BACK_SECS / (secs > 0 && Number.isFinite(secs) ? secs : 3600)));
  const span = days * 86400;
  const hi: number[] = []; // indices, highs decreasing; the front is the window's high
  const lo: number[] = []; // indices, lows increasing; the front is the window's low
  let start = 0;
  let hh = 0;
  let hl = 0;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]!;
    while (hi.length > hh && bars[hi[hi.length - 1]!]!.high <= b.high) hi.pop();
    hi.push(i);
    while (lo.length > hl && bars[lo[lo.length - 1]!]!.low >= b.low) lo.pop();
    lo.push(i);
    while (bars[start]!.time <= b.time - span) start++;
    while (hi[hh]! < start) hh++;
    while (lo[hl]! < start) hl++;
    if (bars[0]!.time > b.time - span) continue; // not a full window yet
    let h = hi[hh]!;
    let l = lo[hl]!;
    if (h === l) continue;
    if (toSwing) {
      const w = swingStart(bars, Math.min(h, l), h < l, back, b.time - 2 * span);
      // the range now starts at that swing: its extremes are those of every candle since
      for (let j = w; j < start; j++) {
        if (bars[j]!.high > bars[h]!.high) h = j;
        if (bars[j]!.low < bars[l]!.low) l = j;
      }
      if (h === l) continue;
    }
    out[i] = h < l ? { from: h, to: l, down: true } : { from: l, to: h, down: false };
  }
  return out;
}

/** `weekRanges` `toSwing`: a swing has nothing beyond it in this much trading before it (four of his hourly candles). */
const SWING_BACK_SECS = 4 * 3600;

/** The swing an extreme belongs to: back from candle k while an earlier candle within `back` candles is beyond it. */
function swingStart(bars: Bar[], k: number, high: boolean, back: number, oldest: number): number {
  for (;;) {
    let best = k;
    for (let j = k - 1; j >= Math.max(0, k - back) && bars[j]!.time > oldest; j--) {
      if (high ? bars[j]!.high > bars[best]!.high : bars[j]!.low < bars[best]!.low) best = j;
    }
    if (best === k) return k;
    k = best;
  }
}

/**
 * Rows of his range profile (`fibValue: 'range'`): his histogram shows about 110 (`zT5jcvUM6iU` 13:17). With 30 rows
 * one row of his 28 Oct range is 37 points, and the value area high came out 41 points off his; with 100, 12.
 */
export const RANGE_ROWS = 100;

/** A week range as the two pivots `rangeFib` and the strategy take (the high an H pivot, the low an L pivot). */
export function weekPivots(bars: Bar[], r: WeekRangeAt, confirmedAt: number): [Pivot, Pivot] {
  const piv = (i: number, high: boolean): Pivot => ({
    index: i,
    price: high ? bars[i]!.high : bars[i]!.low,
    kind: high ? 'H' : 'L',
    confirmedAt,
  });
  return [piv(r.from, r.down), piv(r.to, !r.down)];
}

/**
 * The latest leg in the wanted direction (`prefer`: the higher-timeframe bias; neutral = simply the latest leg)
 * and how price has behaved since it ended. A leg is only used once its end swing is confirmed.
 */
export function rangeFib(
  bars: Bar[],
  pivots: Pivot[],
  prefer: Bias = 'neutral',
  rows = 30,
  /** Start legs inside the end swing's session (`sessionAnchoredFrom`): markets that close overnight. */
  session?: { minSpanAt: (index: number) => number },
  /**
   * His profile (`fibValue: 'range'`): from the range's first swing to the last candle, "extended to the right so that
   * we can see all the volume from this existing range" (`4m4htKEe5jc` 5:30), and outside value = some of the zone lies
   * past it. Without it, the leg's own candles and the whole zone.
   */
  valueToNow = false,
): RangeFib | null {
  for (let k = pivots.length - 1; k >= 1; k--) {
    const to = pivots[k]!;
    const from = session ? sessionAnchoredFrom(bars, pivots[k - 1]!, to, session.minSpanAt(to.index)) : pivots[k - 1]!;
    const dir = to.kind === 'H' ? 'up' : 'down';
    if (prefer === 'bull' && dir !== 'up') continue;
    if (prefer === 'bear' && dir !== 'down') continue;
    const span = to.price - from.price; // + for up legs
    const at = (lvl: number) => to.price - lvl * span;
    const levels = FIB_LEVELS.map((level) => ({ level, price: at(level) }));
    const z1 = at(0.705);
    const z2 = at(0.886);
    const zoneTop = Math.max(z1, z2);
    const zoneBottom = Math.min(z1, z2);
    const invalidation = at(0.886);
    const profile = buildProfile(bars, from.index, valueToNow ? Math.max(to.index, bars.length - 1) : to.index, rows);
    const outsideValue = profile
      ? valueToNow
        ? dir === 'up'
          ? zoneBottom < profile.val
          : zoneTop > profile.vah
        : dir === 'up'
          ? zoneTop <= profile.val
          : zoneBottom >= profile.vah
      : null;
    // walk forward from the end of the leg
    let touchedAt: number | null = null;
    let invalidatedAt: number | null = null;
    let targetAt: number | null = null;
    let extended = false;
    for (let i = to.index + 1; i < bars.length; i++) {
      const b = bars[i]!;
      if (dir === 'up') {
        if (b.high > to.price && touchedAt == null) {
          extended = true; // ran past the leg's end before retracing: a new leg will form
          break;
        }
        if (touchedAt == null && b.low <= zoneTop) touchedAt = i;
        if (b.close < invalidation) {
          invalidatedAt = i;
          break;
        }
        if (touchedAt != null && i > touchedAt && b.high >= to.price) {
          targetAt = i;
          break;
        }
      } else {
        if (b.low < to.price && touchedAt == null) {
          extended = true;
          break;
        }
        if (touchedAt == null && b.high >= zoneBottom) touchedAt = i;
        if (b.close > invalidation) {
          invalidatedAt = i;
          break;
        }
        if (touchedAt != null && i > touchedAt && b.low <= to.price) {
          targetAt = i;
          break;
        }
      }
    }
    const last = bars[bars.length - 1];
    const inZone = !!last && last.close <= zoneTop && last.close >= zoneBottom;
    const status: ZoneStatus =
      invalidatedAt != null
        ? 'invalidated'
        : extended
          ? 'extended'
        : targetAt != null
          ? 'target hit'
          : touchedAt == null
            ? 'waiting'
            : inZone
              ? 'in zone'
              : 'reacted';
    return {
      from,
      to,
      dir,
      levels,
      zoneTop,
      zoneBottom,
      target: to.price,
      decoder: decoderBox(from, to),
      invalidation,
      extension: at(1.1),
      vah: profile?.vah ?? null,
      val: profile?.val ?? null,
      poc: profile?.pocPrice ?? null,
      outsideValue,
      status,
      touchedAt,
      invalidatedAt,
      targetAt,
    };
  }
  return null;
}

// ── environment: expansion / rotation / compression ─────────────────────────────

export type Environment = 'expansion' | 'rotation' | 'compression';

export interface EnvironmentRead {
  env: Environment;
  /** Kaufman efficiency: net move ÷ path length over the window (1 = straight line, 0 = pure chop). */
  efficiency: number;
  /** The window's high-low range ÷ the median range of earlier windows of the same length. */
  rangeRatio: number;
  /** Average share of each candle's range that overlaps the candle before it. */
  overlap: number;
}

/**
 * Our definition of his three environments (he gives no numbers): over the last `window` candles,
 * expansion = efficient AND wide, compression = narrow AND inefficient, rotation = everything else.
 * Only candles before `end` are read.
 */
export function environment(bars: Bar[], window = 24, end = bars.length): EnvironmentRead | null {
  // `end`: read as of the candle before it (exclusive), so a replay never sees later candles
  const n = Math.min(end, bars.length);
  if (n < window * 3) return null;
  const slice = bars.slice(n - window, n);
  let path = 0;
  let overlapSum = 0;
  for (let i = 1; i < slice.length; i++) {
    const b = slice[i]!;
    const p = slice[i - 1]!;
    path += Math.abs(b.close - p.close);
    const range = b.high - b.low;
    const ov = Math.max(0, Math.min(b.high, p.high) - Math.max(b.low, p.low));
    overlapSum += range > 0 ? Math.min(1, ov / range) : 1;
  }
  const net = Math.abs(slice[slice.length - 1]!.close - slice[0]!.close);
  const efficiency = path > 0 ? net / path : 0;
  const spanOf = (from: number) => {
    let hi = -Infinity;
    let lo = Infinity;
    for (let i = from; i < from + window; i++) {
      hi = Math.max(hi, bars[i]!.high);
      lo = Math.min(lo, bars[i]!.low);
    }
    return hi - lo;
  };
  const past: number[] = [];
  for (let s = n - 2 * window; s >= 0 && past.length < 40; s -= Math.max(1, Math.floor(window / 2))) past.push(spanOf(s));
  past.sort((x, y) => x - y);
  const median = past[Math.floor(past.length / 2)] ?? 0;
  const rangeRatio = median > 0 ? spanOf(n - window) / median : 1;
  const overlap = overlapSum / (slice.length - 1);
  const env: Environment =
    efficiency >= 0.35 && rangeRatio >= 1
      ? 'expansion'
      : rangeRatio < 0.7 && efficiency < 0.35
        ? 'compression'
        : 'rotation';
  return { env, efficiency, rangeRatio, overlap };
}

/** Market structure at one candle's close (`structureReads`). */
export interface StructureRead {
  /** Up / down from the swings, or neutral when they overlap (a range). */
  dir: Bias;
  /** What the swings did, in words, for the checklist. */
  why: string;
  /** The latest confirmed swing high and swing low: the range a sideways read is inside (`sideways: 'edges'`). */
  high: number;
  low: number;
}

/**
 * Plain market structure (his step 1a, `[S 0:07, 1:20]`), per candle as of its close: only swings confirmed by then
 * and that candle's close, so no look-ahead. OUR wording of his rule:
 * - a close beyond the latest swing high (low) by more than `tolMult` × ATR = up (down): price accepted outside the
 *   last range, before the swings have had time to show it;
 * - otherwise higher high + higher low = up, lower high + lower low = down;
 * - anything else (a higher high with a lower low, or the reverse) = the swings overlap = sideways.
 * Null until there are two swing highs and two swing lows.
 *
 * Two options, both OURS and off unless asked for (the strategy turns them on, `breakHolds` / `equalSwings`):
 * - `hold`: a close beyond the last swing keeps its read until a later swing is confirmed or a candle closes beyond
 *   the opposite swing. Without it the read lapses on the next candle that closes back inside the tolerance, and
 *   falls back to swings that all formed BEFORE the break (so it could flip up → down with no break downwards).
 * - `equalMult`: a swing high (low) counts as higher or lower than the one before only when it differs by more than
 *   `equalMult` × ATR; inside that they are equal highs (lows), which is a range's edge, not a trend step. With 0 a
 *   one-tick difference counts.
 */
export function structureReads(
  bars: Bar[],
  pivots: Pivot[],
  tolMult = 0.25,
  atrLength = 14,
  opts: { hold?: boolean; equalMult?: number } = {},
): (StructureRead | null)[] {
  const hold = opts.hold ?? false;
  const equalMult = opts.equalMult ?? 0;
  /** The standing break: its direction, the swing it closed beyond, and how many swings were confirmed by then. */
  let held: { dir: 'bull' | 'bear'; level: number; known: number } | null = null;
  const stepWord = (s: number) => (s > 0 ? 'higher' : s < 0 ? 'lower' : 'equal');
  const out: (StructureRead | null)[] = new Array(bars.length).fill(null);
  const a = atr(bars, atrLength);
  const highs: Pivot[] = [];
  const lows: Pivot[] = [];
  const px = (p: number) => p.toFixed(2);
  let k = 0;
  for (let i = 0; i < bars.length; i++) {
    while (k < pivots.length && pivots[k]!.confirmedAt <= i) {
      const p = pivots[k++]!;
      (p.kind === 'H' ? highs : lows).push(p);
    }
    if (highs.length < 2 || lows.length < 2) continue;
    const h = highs[highs.length - 1]!;
    const h0 = highs[highs.length - 2]!;
    const l = lows[lows.length - 1]!;
    const l0 = lows[lows.length - 2]!;
    const c = bars[i]!.close;
    const tol = (a[i] ?? 0) * tolMult;
    const range = { high: h.price, low: l.price };
    if (c > h.price + tol) {
      out[i] = { dir: 'bull', why: `closed above the last swing high ${px(h.price)}`, ...range };
      held = { dir: 'bull', level: h.price, known: k };
      continue;
    }
    if (c < l.price - tol) {
      out[i] = { dir: 'bear', why: `closed below the last swing low ${px(l.price)}`, ...range };
      held = { dir: 'bear', level: l.price, known: k };
      continue;
    }
    // the break stands while no swing has been confirmed since it
    if (hold && held && held.known === k) {
      out[i] = {
        dir: held.dir,
        why:
          held.dir === 'bull'
            ? `closed above the swing high ${px(held.level)}, no new swing since`
            : `closed below the swing low ${px(held.level)}, no new swing since`,
        ...range,
      };
      continue;
    }
    held = null;
    const eq = (a[i] ?? 0) * equalMult;
    const step = (now: number, before: number) => (now > before + eq ? 1 : now < before - eq ? -1 : 0);
    const sh = step(h.price, h0.price);
    const sl = step(l.price, l0.price);
    if (sh > 0 && sl > 0) out[i] = { dir: 'bull', why: 'higher highs and higher lows', ...range };
    else if (sh < 0 && sl < 0) out[i] = { dir: 'bear', why: 'lower highs and lower lows', ...range };
    else out[i] = { dir: 'neutral', why: `the swings overlap (${stepWord(sh)} high, ${stepWord(sl)} low)`, ...range };
  }
  return out;
}

/**
 * The last trading day's range ÷ a normal day's, per candle as of its close: the high-low of the last `perDay`
 * candles over the median of earlier `perDay`-candle windows (up to 40 of them, half a day apart). Counting candles
 * rather than hours makes a day mean the same on NSE (about 7 hourly candles) as on CME (about 23), and a weekend
 * gap does not shrink it. Null until 3 days of candles exist. Below about 0.6 = compression (his "chop": no room for
 * a decent reward-to-risk).
 */
export function dayRangeRatio(bars: Bar[], perDay: number): (number | null)[] {
  const m = Math.max(2, Math.round(perDay));
  const n = bars.length;
  // span[k] = high-low of the m candles ending at k (monotonic deques)
  const span: number[] = new Array(n).fill(0);
  const hi: number[] = [];
  const lo: number[] = [];
  for (let k = 0; k < n; k++) {
    while (hi.length && bars[hi[hi.length - 1]!]!.high <= bars[k]!.high) hi.pop();
    hi.push(k);
    while (lo.length && bars[lo[lo.length - 1]!]!.low >= bars[k]!.low) lo.pop();
    lo.push(k);
    while (hi[0]! <= k - m) hi.shift();
    while (lo[0]! <= k - m) lo.shift();
    span[k] = bars[hi[0]!]!.high - bars[lo[0]!]!.low;
  }
  const step = Math.max(1, Math.floor(m / 2));
  const out: (number | null)[] = new Array(n).fill(null);
  for (let k = 3 * m - 1; k < n; k++) {
    const past: number[] = [];
    for (let e = k - m; e >= m - 1 && past.length < 40; e -= step) past.push(span[e]!);
    past.sort((x, y) => x - y);
    const median = past[Math.floor(past.length / 2)] ?? 0;
    out[k] = median > 0 ? span[k]! / median : null;
  }
  return out;
}

/**
 * The Choppiness Index (E.W. Dreiss), per candle as of its close: 100 × log10(sum of the last `n` true ranges ÷ the
 * high-low of those `n` candles) ÷ log10(n). 100 = the candles went nowhere (pure chop), 0 = a straight line. The usual
 * reading is 61.8 or more = choppy and 38.2 or less = trending; those levels are a convention, not a measured constant.
 * Null for the first `n` candles, and while the window spans a break of more than `maxGap` seconds between candles (an
 * overnight gap is not this session's chop). Reads only this candle and earlier ones.
 */
export function choppiness(bars: Bar[], n = 14, maxGap = 3600): (number | null)[] {
  const out: (number | null)[] = new Array(bars.length).fill(null);
  if (n < 2) return out;
  const tr = bars.map((b, i) => (i === 0 ? b.high - b.low : Math.max(b.high, bars[i - 1]!.close) - Math.min(b.low, bars[i - 1]!.close)));
  for (let i = n; i < bars.length; i++) {
    let sum = 0;
    let hi = -Infinity;
    let lo = Infinity;
    let gap = false;
    for (let k = i - n + 1; k <= i; k++) {
      sum += tr[k]!;
      hi = Math.max(hi, bars[k]!.high);
      lo = Math.min(lo, bars[k]!.low);
      if (k > i - n + 1 && bars[k]!.time - bars[k - 1]!.time > maxGap) gap = true;
    }
    if (!gap && hi > lo && sum > 0) out[i] = (100 * Math.log10(sum / (hi - lo))) / Math.log10(n);
  }
  return out;
}

/** Median number of candles per trading day (days by the market's clock), for `dayRangeRatio`. */
export function candlesPerDay(bars: Bar[], timeZone: string): number {
  const counts = new Map<number, number>();
  for (const b of bars) {
    const d = Math.floor(wallClock(b.time, timeZone) / 86400);
    counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  const c = [...counts.values()].sort((x, y) => x - y);
  return c.length ? c[Math.floor(c.length / 2)]! : 1;
}

/** The last hour next to the usual for that hour of the day (`chopReads`). */
export interface ChopRead {
  /** High-low of the window ÷ the median high-low of the same clock window on earlier days. */
  range: number;
  /** The window's volume ÷ the usual for that clock window (`relativeVolume`); null with too few earlier days. */
  volume: number | null;
  /** How many earlier days the range was compared with. */
  days: number;
  /** The window on the market's clock, minutes after midnight: its first traded candle's start, this candle's end. */
  fromMin: number;
  toMin: number;
}

/**
 * His third environment, "low participation / compression": "tight overlapping candles … slow tape, thin liquidity",
 * read on the session being traded instead of on yesterday. OUR codification; he gives no numbers. At each candle:
 * the high-low of the candles that started in the last `windowSecs` (this one included) ÷ the median high-low of the
 * same clock window on up to `lookbackDays` earlier days, and the same for volume (`relativeVolume`). Range, like
 * volume, follows the clock (wide at the open, narrow at lunch), so each hour is compared with the same hour.
 *
 * Null with fewer than `minDays` earlier days, or while today's window holds under half its candles (the first
 * half hour of a session that opens). `since` applies to the volume only (see `relativeVolume`). Reads only this
 * candle and earlier ones: no look-ahead.
 *
 * Candle overlap and efficiency (net move ÷ path) were measured too and left out: on NQ neither said anything about
 * the next hour's range (research/backtests/README-ar-backtest.md, "Choppy from the last hour").
 */
export function chopReads(...args: Parameters<typeof chopReader>): (ChopRead | null)[] {
  const at = chopReader(...args);
  return args[0].map((_, i) => at(i));
}

/** `chopReads` one candle at a time, each worked out when it is first asked for: a replay needs only a few of them. */
export function chopReader(
  bars: Bar[],
  timeZone: string,
  chartSecs: number,
  windowSecs = 3600,
  lookbackDays = 20,
  minDays = 5,
  since = 0,
): (i: number) => ChopRead | null {
  const n = bars.length;
  const win = Math.max(windowSecs, chartSecs);
  const span = Math.max(1, Math.round(win / chartSecs)) - 1; // candles back from this one
  const step = chartSecs / 60;
  const need = Math.ceil((span + 1) / 2);
  const vol = relativeVolumeReader(bars, timeZone, chartSecs, win, lookbackDays, minDays, since);
  // per market day: where it starts in `bars`, and its candles' start minutes (ascending)
  const days: { from: number; mins: number[] }[] = [];
  const dayIx: number[] = new Array(n);
  const minOf: number[] = new Array(n);
  let lastDay = NaN;
  for (let i = 0; i < n; i++) {
    const w = wallClock(bars[i]!.time, timeZone);
    const day = Math.floor(w / 86400);
    if (day !== lastDay) {
      days.push({ from: i, mins: [] });
      lastDay = day;
    }
    const min = Math.floor((w - day * 86400) / 60);
    days[days.length - 1]!.mins.push(min);
    dayIx[i] = days.length - 1;
    minOf[i] = min;
  }
  const lower = (a: number[], x: number) => {
    let lo = 0;
    let hi = a.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (a[m]! < x) lo = m + 1;
      else hi = m;
    }
    return lo;
  };
  /** High-low of day d's candles that started in [a, z] minutes, how many there were, and the first one's minute. */
  const rangeIn = (d: (typeof days)[number], a: number, z: number) => {
    const s = lower(d.mins, a);
    const e = lower(d.mins, z + 1);
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = d.from + s; j < d.from + e; j++) {
      hi = Math.max(hi, bars[j]!.high);
      lo = Math.min(lo, bars[j]!.low);
    }
    return { range: e > s ? hi - lo : 0, count: e - s, first: d.mins[s] ?? a };
  };
  // each candle's own window, once: an earlier day's value for the same clock minute is then a lookup
  const ownMemo: ReturnType<typeof rangeIn>[] = new Array(n);
  const own = (i: number) => (ownMemo[i] ??= rangeIn(days[dayIx[i]!]!, minOf[i]! - span * step, minOf[i]!));
  return memoAt(n, (i) => {
    const z = minOf[i]!;
    const a = z - span * step;
    const now = own(i);
    if (now.count < need) return null;
    const past: number[] = [];
    for (let k = dayIx[i]! - 1; k >= 0 && past.length < lookbackDays; k--) {
      const d = days[k]!;
      const at = lower(d.mins, z);
      // the same minute traded that day: its own window is this clock window; otherwise count the window directly
      const r = d.mins[at] === z ? own(d.from + at) : rangeIn(d, a, z);
      if (r.count >= need && r.range > 0) past.push(r.range);
    }
    if (past.length < minDays) return null;
    past.sort((x, y) => x - y);
    const m = past.length >> 1;
    const usual = past.length % 2 ? past[m]! : (past[m - 1]! + past[m]!) / 2;
    if (!(usual > 0)) return null;
    return { range: now.range / usual, volume: vol(i)?.ratio ?? null, days: past.length, fromMin: now.first, toMin: z + step };
  });
}

/** `make(i)` for each of `n` candles, worked out when first asked for and kept. */
function memoAt<T>(n: number, make: (i: number) => T | null): (i: number) => T | null {
  const seen: (T | null | undefined)[] = new Array(n);
  return (i) => {
    let v = seen[i];
    if (v === undefined && i >= 0 && i < n) v = seen[i] = make(i);
    return v ?? null;
  };
}

/** Volume just before a candle compared with the usual volume at that time of day (`relativeVolume`). */
export interface RelVolume {
  /** now ÷ usual. */
  ratio: number;
  /** Volume of the candles in the window, up to and including this one. */
  now: number;
  /** Median volume of the same clock window on the earlier days compared with. */
  usual: number;
  /** How many earlier days had candles in that window. */
  days: number;
  /** The window on the market's clock, minutes after midnight: its first traded candle's start, this candle's end. */
  fromMin: number;
  toMin: number;
}

/**
 * His "low participation … slow tape, thin liquidity" (step 1b), made measurable. OUR codification; he gives no
 * number. At each candle: the volume of the candles that started in the last `windowSecs` (this one included),
 * divided by the median volume in the same clock window on up to `lookbackDays` earlier days. Volume follows the
 * clock (busy open, quiet lunch), so a lunchtime candle is compared with other lunchtimes, not with the open.
 *
 * Days before `since` (unix seconds) are not compared with: an NSE future was a quiet next-month contract before
 * the previous expiry, so its own volume then is not a fair "usual". Null with fewer than `minDays` earlier days that
 * traded in the window. Reads only this candle and earlier ones: no look-ahead. O(n log n).
 */
export function relativeVolume(...args: Parameters<typeof relativeVolumeReader>): (RelVolume | null)[] {
  const at = relativeVolumeReader(...args);
  return args[0].map((_, i) => at(i));
}

/** `relativeVolume` one candle at a time, each worked out when it is first asked for (as `chopReader`). */
export function relativeVolumeReader(
  bars: Bar[],
  timeZone: string,
  chartSecs: number,
  windowSecs = 1800,
  lookbackDays = 20,
  minDays = 5,
  since = 0,
): (i: number) => RelVolume | null {
  // per market day: candle start minutes (ascending) and running volume, for window sums by binary search
  const dayIx: number[] = [];
  const minOf: number[] = [];
  const days: { day: number; mins: number[]; cum: number[]; first: number }[] = [];
  for (const b of bars) {
    const w = wallClock(b.time, timeZone);
    const day = Math.floor(w / 86400);
    const min = Math.floor((w - day * 86400) / 60);
    minOf.push(min);
    let d = days[days.length - 1];
    if (!d || d.day !== day) {
      d = { day, mins: [], cum: [0], first: b.time };
      days.push(d);
    }
    dayIx.push(days.length - 1);
    d.mins.push(min);
    d.cum.push(d.cum[d.cum.length - 1]! + (b.volume ?? 0));
  }
  const lower = (a: number[], x: number) => {
    let lo = 0;
    let hi = a.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (a[m]! < x) lo = m + 1;
      else hi = m;
    }
    return lo;
  };
  /** Volume of day d's candles starting in [a, z] minutes, and how many there were. */
  const sumIn = (d: (typeof days)[number], a: number, z: number, upTo = Infinity) => {
    const s = lower(d.mins, a);
    const e = Math.min(lower(d.mins, z + 1), upTo);
    return { vol: d.cum[e]! - d.cum[s]!, n: Math.max(0, e - s) };
  };
  const span = Math.max(1, Math.round(windowSecs / chartSecs)) - 1;
  const step = chartSecs / 60;
  return memoAt(bars.length, (i) => {
    const k = dayIx[i]!;
    const today = days[k]!;
    const z = minOf[i]!;
    const a = z - span * step;
    const pos = lower(today.mins, z) + 1; // this candle included, nothing after it
    const now = sumIn(today, a, z, pos).vol;
    const past: number[] = [];
    for (let j = k - 1; j >= 0 && past.length < lookbackDays; j--) {
      const d = days[j]!;
      if (d.first < since) break;
      const s = sumIn(d, a, z);
      if (s.n > 0 && s.vol > 0) past.push(s.vol);
    }
    if (past.length < minDays) return null;
    past.sort((x, y) => x - y);
    const m = past.length >> 1;
    const usual = past.length % 2 ? past[m]! : (past[m - 1]! + past[m]!) / 2;
    // shown from the first candle that traded in the window (not before the open)
    const fromMin = Math.max(a, today.mins[lower(today.mins, a)] ?? a);
    return { ratio: usual > 0 ? now / usual : 0, now, usual, days: past.length, fromMin, toMin: z + step };
  });
}

/**
 * For `relativeVolume`'s `since` on an NSE monthly future: the start (00:00 IST) of the day after the previous
 * month's expiry, from this contract's expiry date ('YYYY-MM-DD'). Monthly NSE index futures expire on the month's
 * last Tuesday (since September 2025); a holiday moves the expiry a day earlier, which this ignores: the day after the
 * last Tuesday is then still the first full day as front month. Null when the date does not parse.
 */
export function nseFrontMonthSince(expiry: string): number | null {
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(expiry);
  if (!m) return null;
  // the previous month's last day, then back to a Tuesday (UTC weekday 2)
  const last = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 0));
  while (last.getUTCDay() !== 2) last.setUTCDate(last.getUTCDate() - 1);
  return Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), last.getUTCDate() + 1) / 1000 - 19_800;
}
