import type { FlowSide } from './ar-orderflow.ts';
import { atr } from './indicators.ts';
import type { Bar } from './types';

/**
 * `flowRule: 'minute'`: the confirmation read on 1-minute candles, as he reads it (`CG5Lf8MGjt0`, a 1-minute footprint
 * in both examples): at the level one side attacks "and gets nowhere", then the other side "steps in" and is rewarded
 * with movement. The strategy itself stays on the chart's candles: the level, the trend, the stop and the moment a trade
 * is decided (a chart candle's close) do not change. Only the push and the turn are looked for minute by minute, so both
 * can happen inside one 5-minute candle.
 *
 * Built 2026-12-23, chart-only test. Recorded ticks only: a minute's delta cannot be estimated from its own candle.
 */

/** One recorded volume update (`VolumeStep`); `q` = the part of `vol` seen as one trade at `p`. */
export interface MinuteStep {
  t: number;
  p: number;
  from: number;
  vol: number;
  side: 'buy' | 'sell' | null;
  q?: number;
}

export interface MinuteFlow {
  bars: Bar[];
  /** Buying minus selling volume per minute, split as the footprint splits it. */
  delta: number[];
  /** Recorded volume per minute. */
  total: number[];
  /** ATR 14 of the 1-minute candles. */
  atr: (number | null)[];
}

/** The closed 1-minute candles (oldest first) with the recorded buying and selling in each. */
export function minuteFlow(minutes: Bar[], tape: readonly MinuteStep[]): MinuteFlow {
  const at = new Map(minutes.map((m, k) => [m.time, k]));
  const delta: number[] = new Array(minutes.length).fill(0);
  const total: number[] = new Array(minutes.length).fill(0);
  const signed = (side: 'buy' | 'sell' | null, v: number) => (side === 'buy' ? v : side === 'sell' ? -v : 0);
  for (const s of tape) {
    const k = at.get(Math.floor(s.t / 60_000) * 60);
    if (k === undefined || !(s.vol > 0)) continue;
    // as `buildTickFootprints`: the seen trade by its own side, the rest by where price went since the last update
    const q = Math.min(s.vol, s.q ?? 0);
    const rest = s.p > s.from ? 'buy' : s.p < s.from ? 'sell' : s.side;
    delta[k]! += signed(s.side, q) + signed(rest, s.vol - q);
    total[k]! += s.vol;
  }
  return { bars: minutes, delta, total, atr: atr(minutes, 14) };
}

/** Index of the first minute at or after `time` (seconds). */
export function minuteFrom(f: MinuteFlow, time: number): number {
  let lo = 0;
  let hi = f.bars.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (f.bars[m]!.time < time) lo = m + 1;
    else hi = m;
  }
  return lo;
}

export type MinuteState = 'none' | 'rewarded' | 'no push' | 'pushing' | 'no shift' | 'no result' | 'undone' | 'confirmed';

export interface MinuteRead {
  state: MinuteState;
  /** Minutes: where the absorbed push starts, its extreme, and the minute that turned it (`confirmed`, `undone`). */
  start: number;
  ext: number;
  flip: number;
  /** The absorbed push's volume on the pushing side, net. */
  push: number;
  /** Net volume on our side after the extreme, up to the turn (else up to the last minute read). */
  shift: number;
  /** Recorded volume behind `shift`. */
  shiftVol: number;
  /** How far price closed the pushing side's way over the push, in points. */
  moved: number;
  /** The price the turn has to close past: the extreme minute's other end. */
  level: number;
}

/**
 * The read over minutes `from`..`to` (both included); a turn counts only in minute `fresh` or later (the chart candle being
 * decided). For a short, mirrored for a long:
 *   1 Push: ends at the highest high so far and starts at the earliest minute from whose open price has closed, at that
 *     minute, at most `move` × ATR 14 (1-minute) higher. Its net volume must be buying. Buying before it moved price, so
 *     it is not counted; when even the extreme minute closed further up than that, the buyers are still being rewarded.
 *   2 Turn: a LATER minute (he does not take absorption alone, 6:03–6:20) that closes red and below the extreme minute's
 *     low, with net selling since the extreme of at least `share` × the push.
 *   3 It still stands at `to`: no higher high since the turn, and the last close still below that low.
 * `move` and `share` are OURS: he gives no numbers.
 */
export function minuteRead(f: MinuteFlow, from: number, to: number, fresh: number, side: FlowSide, o: { move: number; share: number }): MinuteRead {
  const long = side === 'long';
  const { bars, delta, total } = f;
  /** Beyond: a lower low for a long, a higher high for a short (an equal one holds). */
  const beyond = (a: number, b: number) => (long ? bars[a]!.low < bars[b]!.low : bars[a]!.high > bars[b]!.high);
  let e = from;
  let read: MinuteRead = { state: 'none', start: from, ext: from, flip: -1, push: 0, shift: 0, shiftVol: 0, moved: 0, level: NaN };
  let turned: MinuteRead | null = null;
  for (let m = from; m <= to; m++) {
    if (m > from && beyond(m, e)) {
      e = m;
      turned = null;
    }
    const cap = (f.atr[e] ?? 0) * o.move;
    const moved = (k: number) => (long ? bars[k]!.open - bars[e]!.close : bars[e]!.close - bars[k]!.open);
    let s = from;
    while (s <= e && moved(s) > cap) s++;
    const level = long ? bars[e]!.high : bars[e]!.low;
    if (s > e) {
      read = { state: 'rewarded', start: e, ext: e, flip: -1, push: 0, shift: 0, shiftVol: 0, moved: moved(e), level };
      continue;
    }
    let push = 0;
    for (let k = s; k <= e; k++) push += long ? -delta[k]! : delta[k]!;
    let shift = 0;
    let shiftVol = 0;
    for (let k = e + 1; k <= m; k++) {
      shift += long ? delta[k]! : -delta[k]!;
      shiftVol += total[k]!;
    }
    const b = bars[m]!;
    const got = long ? b.close > b.open && b.close > level : b.close < b.open && b.close < level;
    const state: MinuteState = !(push > 0) ? 'no push' : m === e ? 'pushing' : !(shift > 0) || shift < o.share * push ? 'no shift' : !got ? 'no result' : 'confirmed';
    read = { state, start: s, ext: e, flip: state === 'confirmed' ? m : -1, push, shift, shiftVol, moved: Math.max(0, moved(s)), level };
    // the first turn at this extreme: when he would have been in
    if (state === 'confirmed' && m >= fresh) turned ??= read;
  }
  if (!turned) return read.state === 'confirmed' ? { ...read, state: 'no result' } : read;
  const last = bars[to]!.close;
  return (long ? last > turned.level : last < turned.level) ? turned : { ...turned, state: 'undone' };
}
