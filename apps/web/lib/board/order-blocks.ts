import type { Bar } from '../tv/types.ts';

/**
 * Order blocks on finished 5-minute bars, for the /board cards.
 *
 * The idea is the common "smart money" one: when a bar CLOSES beyond the latest swing high (a break of structure),
 * the last down candle before that move is a bullish order block, a support zone; mirror image for bearish. Every
 * number below is OUR choice, not a published rule: a swing is a bar whose high (low) beats `SWING` bars on each side,
 * the zone is the candle's full range (wick to wick), a zone is "tested" once price trades back into it and "broken"
 * once a bar closes beyond its far edge.
 */
export const SWING = 2;

export interface Swing {
  index: number;
  price: number;
}

export interface OrderBlock {
  side: 'bull' | 'bear';
  /** Index of the zone candle. */
  index: number;
  /** Index of the bar whose close broke structure. */
  breakIndex: number;
  low: number;
  high: number;
  tested: boolean;
  broken: boolean;
}

export function swingHighs(bars: readonly Bar[], k = SWING): Swing[] {
  const out: Swing[] = [];
  for (let i = k; i < bars.length - k; i++) {
    let ok = true;
    for (let j = 1; j <= k && ok; j++)
      ok = bars[i]!.high > bars[i - j]!.high && bars[i]!.high >= bars[i + j]!.high;
    if (ok) out.push({ index: i, price: bars[i]!.high });
  }
  return out;
}

export function swingLows(bars: readonly Bar[], k = SWING): Swing[] {
  const out: Swing[] = [];
  for (let i = k; i < bars.length - k; i++) {
    let ok = true;
    for (let j = 1; j <= k && ok; j++)
      ok = bars[i]!.low < bars[i - j]!.low && bars[i]!.low <= bars[i + j]!.low;
    if (ok) out.push({ index: i, price: bars[i]!.low });
  }
  return out;
}

/** Every order block in `bars` (all finished), oldest first, with its tested / broken state as of the last bar. */
export function orderBlocks(bars: readonly Bar[], k = SWING): OrderBlock[] {
  const out: OrderBlock[] = [];
  const highs = swingHighs(bars, k);
  const lows = swingLows(bars, k);
  const usedHigh = new Set<number>();
  const usedLow = new Set<number>();

  for (let j = 0; j < bars.length; j++) {
    const bar = bars[j]!;
    // the latest swing that was already confirmed (k bars to its right) before bar j
    const sh = lastConfirmed(highs, j, k);
    if (sh && !usedHigh.has(sh.index) && bar.close > sh.price) {
      usedHigh.add(sh.index);
      const zone = zoneCandle(bars, sh.index + 1, j, 'bull');
      if (zone != null) out.push(block(bars, 'bull', zone, j));
    }
    const sl = lastConfirmed(lows, j, k);
    if (sl && !usedLow.has(sl.index) && bar.close < sl.price) {
      usedLow.add(sl.index);
      const zone = zoneCandle(bars, sl.index + 1, j, 'bear');
      if (zone != null) out.push(block(bars, 'bear', zone, j));
    }
  }
  return out;
}

function lastConfirmed(swings: readonly Swing[], j: number, k: number): Swing | undefined {
  let found: Swing | undefined;
  for (const s of swings) {
    if (s.index + k < j) found = s;
    else break;
  }
  return found;
}

/**
 * The zone candle between the swing and the break: find the extreme of the pull-back (lowest low for a bullish block),
 * then the last candle of the opposite colour at or before it; the extreme bar itself when there is none.
 */
function zoneCandle(
  bars: readonly Bar[],
  from: number,
  to: number,
  side: 'bull' | 'bear',
): number | null {
  if (from > to) return null;
  let ext = from;
  for (let i = from; i <= to; i++) {
    if (side === 'bull' ? bars[i]!.low < bars[ext]!.low : bars[i]!.high > bars[ext]!.high) ext = i;
  }
  for (let i = ext; i >= from; i--) {
    const b = bars[i]!;
    if (side === 'bull' ? b.close < b.open : b.close > b.open) return i;
  }
  // a flat bar (high = low, e.g. no trades in those 5 minutes) is no zone: a zero-width band means nothing
  return bars[ext]!.high > bars[ext]!.low ? ext : null;
}

function block(
  bars: readonly Bar[],
  side: 'bull' | 'bear',
  index: number,
  breakIndex: number,
): OrderBlock {
  const z = bars[index]!;
  let tested = false;
  let broken = false;
  for (let i = breakIndex + 1; i < bars.length && !broken; i++) {
    const b = bars[i]!;
    if (side === 'bull') {
      if (b.low <= z.high) tested = true;
      if (b.close < z.low) broken = true;
    } else {
      if (b.high >= z.low) tested = true;
      if (b.close > z.high) broken = true;
    }
  }
  return { side, index, breakIndex, low: z.low, high: z.high, tested, broken };
}

export interface CardLevels {
  /** The live zone the trade idea leans on: nearest unbroken block on the stock's side of the price. */
  zone: OrderBlock | null;
  /** The zone's far edge: a close beyond it ends the idea. */
  stop: number | null;
  /** Nearest swing levels ahead of the price; null when the price is at the day's extreme (nothing ahead). */
  t1: number | null;
  t2: number | null;
}

/**
 * Levels for one card. A long card (stock up on the day) uses the nearest live bullish zone below the price and the
 * swing highs above it; a short card the mirror image. `price` is the latest price, which may be inside a zone.
 */
export function cardLevels(
  bars: readonly Bar[],
  side: 'long' | 'short',
  price: number,
  k = SWING,
): CardLevels {
  const blocks = orderBlocks(bars, k).filter((b) => !b.broken);
  let zone: OrderBlock | null = null;
  if (side === 'long') {
    for (const b of blocks)
      if (b.side === 'bull' && b.low < price && (!zone || b.low > zone.low)) zone = b;
  } else {
    for (const b of blocks)
      if (b.side === 'bear' && b.high > price && (!zone || b.high < zone.high)) zone = b;
  }
  const ahead =
    side === 'long'
      ? [
          ...new Set(
            swingHighs(bars, k)
              .map((s) => s.price)
              .filter((p) => p > price),
          ),
        ].sort((a, b) => a - b)
      : [
          ...new Set(
            swingLows(bars, k)
              .map((s) => s.price)
              .filter((p) => p < price),
          ),
        ].sort((a, b) => b - a);
  return {
    zone,
    stop: zone ? (side === 'long' ? zone.low : zone.high) : null,
    t1: ahead[0] ?? null,
    t2: ahead[1] ?? null,
  };
}

/** Running VWAP of the bars (typical price × volume); falls back to the close while volume is zero. */
export function vwapSeries(bars: readonly Bar[]): number[] {
  let pv = 0;
  let v = 0;
  return bars.map((b) => {
    pv += ((b.high + b.low + b.close) / 3) * b.volume;
    v += b.volume;
    return v > 0 ? pv / v : b.close;
  });
}

/**
 * Volume by price in `n` equal bins from `lo` to `hi`. Each bar's whole volume goes to the bin of its typical price
 * ((H+L+C)/3), never spread over the range it only passed through: 5-minute bars say nothing about where inside the
 * range the shares traded, and smearing invents volume at prices that may barely have traded.
 */
export function volumeProfile(bars: readonly Bar[], lo: number, hi: number, n = 12): number[] {
  const out = new Array<number>(n).fill(0);
  if (!(hi > lo)) return out;
  const w = (hi - lo) / n;
  for (const b of bars) {
    const i = Math.max(0, Math.min(n - 1, Math.floor(((b.high + b.low + b.close) / 3 - lo) / w)));
    out[i]! += b.volume;
  }
  return out;
}
