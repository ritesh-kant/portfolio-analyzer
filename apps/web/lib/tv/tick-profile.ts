import type { Bar } from './types';
import { VALUE_AREA, valueAreaOf } from './volume-profile.ts';

/**
 * A session's value area from recorded ticks: the volume that really traded at each price, not each candle's volume
 * spread evenly over its range. The strategy's previous-session levels (`sessionProfile: 'ticks'`) come from here.
 */

/** The part of a tape step this needs: when, at what price, how much. */
export interface TickVolume {
  /** ms since epoch. */
  t: number;
  p: number;
  vol: number;
}

/**
 * Rows of the tick profile. Finer than the candles' 30 (the exact volume can sit on a thin edge a coarse row hides),
 * coarse enough that a single busy tick price does not decide the point of control: about 0.5 % of the session range.
 */
export const TICK_ROWS = 200;

/** A candle counts as covered by ticks when they hold this share of its volume (the feed can miss a stretch). */
const COVERED = 0.8;
/** Fewer covered candles than this share of the session: not a tick profile, the caller falls back to candles. */
export const MIN_COVERAGE = 0.7;

export interface TickProfile {
  vah: number;
  val: number;
  pocPrice: number;
  /** Share of the session's candles whose volume came from ticks (the rest from their candle). */
  coverage: number;
}

/** First index in `tape` (sorted by time) whose time is >= t. */
function lowerBound(tape: readonly TickVolume[], t: number): number {
  let lo = 0;
  let hi = tape.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (tape[mid]!.t < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * The value area (70 %) and point of control of candles `from..to` (indices into `bars`, a finished session) from
 * `tape` (volume per update, oldest first, any number of days). Each candle's volume is its ticks' when they cover it
 * (at least 80 % of the candle's own volume; a candle with none recorded counts as covered by any tick at all); a candle
 * the feed missed is spread over its range as the candle profile does. Null when ticks cover under 70 % of the candles.
 */
export function tickSessionProfile(
  bars: Bar[],
  from: number,
  to: number,
  secs: number,
  tape: readonly TickVolume[],
  valueArea = VALUE_AREA,
  rows = TICK_ROWS,
): TickProfile | null {
  if (to < from || !tape.length) return null;
  let lo = Infinity;
  let hi = -Infinity;
  for (let j = from; j <= to; j += 1) {
    lo = Math.min(lo, bars[j]!.low);
    hi = Math.max(hi, bars[j]!.high);
  }
  if (!(hi > lo)) return null;
  const step = (hi - lo) / rows;
  const row = (price: number) => Math.min(rows - 1, Math.max(0, Math.floor((price - lo) / step)));
  const volumes = new Float64Array(rows);
  const start = lowerBound(tape, bars[from]!.time * 1000);
  const end = lowerBound(tape, (bars[to]!.time + secs) * 1000);
  // candle index by its start time, then each step's volume into its candle's list
  const index = new Map<number, number>();
  for (let j = from; j <= to; j += 1) index.set(bars[j]!.time, j - from);
  const perCandle: { p: number; vol: number }[][] = Array.from({ length: to - from + 1 }, () => []);
  const tickVol = new Float64Array(to - from + 1);
  for (let k = start; k < end; k += 1) {
    const x = tape[k]!;
    if (!(x.vol > 0) || !(x.p > 0)) continue;
    const at = index.get(Math.floor(x.t / 1000 / secs) * secs);
    if (at == null) continue;
    perCandle[at]!.push({ p: x.p, vol: x.vol });
    tickVol[at]! += x.vol;
  }
  let covered = 0;
  for (let j = from; j <= to; j += 1) {
    const bar = bars[j]!;
    const at = j - from;
    // the bars feed can carry no volume for a candle (the 09:15 one): any tick then is the better number
    const fromTicks = bar.volume > 0 ? tickVol[at]! >= COVERED * bar.volume : tickVol[at]! > 0;
    if (fromTicks) {
      covered += 1;
      for (const x of perCandle[at]!) volumes[row(x.p)]! += x.vol;
    } else if (bar.volume > 0) {
      const range = bar.high - bar.low;
      if (!(range > 0)) {
        volumes[row(bar.close)]! += bar.volume;
        continue;
      }
      for (let r = row(bar.low); r <= row(bar.high); r += 1) {
        const bottom = lo + r * step;
        const overlap = Math.min(bar.high, bottom + step) - Math.max(bar.low, bottom);
        if (overlap > 0) volumes[r]! += bar.volume * (overlap / range);
      }
    }
  }
  const coverage = covered / (to - from + 1);
  if (coverage < MIN_COVERAGE) return null;
  const { poc, vaLo, vaHi, total } = valueAreaOf(volumes, valueArea);
  if (!(total > 0)) return null;
  return { vah: lo + (vaHi + 1) * step, val: lo + vaLo * step, pocPrice: lo + (poc + 0.5) * step, coverage };
}
