import type { Bar } from './types.ts';
import type { Pivot } from './ar.ts';

/**
 * Two signs that a level is being traded against the market the trader is really in (2026-12-23, OURS: neither is from
 * the videos). They came from TCS on 2026-12-23 13:15: the 4h structure still read "up" from swings of 3 and 9 December
 * while price had fallen back over almost the whole move, so a long at C1 passed as a trade WITH the trend.
 */

/** The last confirmed move of each direction: an up move's low and high, a down move's high and low. */
export interface TrendMoves {
  up: { from: number; to: number } | null;
  down: { from: number; to: number } | null;
}

/**
 * Per candle, from the swings confirmed by then: the up move ends at the latest swing high and starts at the latest
 * swing low BEFORE it (a later higher low is a pull-back inside it, not its start); the down move is the mirror.
 */
export function trendMoves(bars: Bar[], pivots: Pivot[]): TrendMoves[] {
  const seen: Pivot[] = [];
  let k = 0;
  let now: TrendMoves = { up: null, down: null };
  const move = (end: 'H' | 'L') => {
    const z = seen.findLastIndex((p) => p.kind === end);
    if (z < 0) return null;
    const a = seen.slice(0, z).findLast((p) => p.kind !== end);
    return a ? { from: a.price, to: seen[z]!.price } : null;
  };
  return bars.map((_, i) => {
    const before = k;
    while (k < pivots.length && pivots[k]!.confirmedAt <= i) seen.push(pivots[k++]!);
    if (k !== before) now = { up: move('H'), down: move('L') };
    return now;
  });
}

/** How much of the trend's last move price has given back at `close`: 0 at its end, 1 back at its start, more past it. Null without one. */
export function givenBack(moves: TrendMoves | null | undefined, dir: 'long' | 'short', close: number): number | null {
  const m = dir === 'long' ? moves?.up : moves?.down;
  if (!m || m.to === m.from) return null;
  return (m.to - close) / (m.to - m.from);
}

/** A long below the session's VWAP or a short above it. False without a VWAP (no volume yet). */
export const wrongSideOfVwap = (dir: 'long' | 'short', close: number, vwap: number | null): boolean =>
  vwap != null && (dir === 'long' ? close < vwap : close > vwap);
