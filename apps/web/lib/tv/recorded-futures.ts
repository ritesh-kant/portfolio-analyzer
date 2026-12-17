import type { LocationSource } from './ar-strategy';
import { median } from './strategy-tester';

export interface RecordedSession {
  day: string;
  key: string;
  market: string;
}

export interface RecordedInventory {
  sessions: RecordedSession[];
  unidentified: number;
  traderUnavailable: boolean;
  recorderUnavailable: boolean;
}

export interface RecordedTrade {
  /** Entry and exit candle times (unix seconds). */
  entry: number;
  exit: number;
  side: 'long' | 'short';
  outcome: string;
  net: number;
  /** Prices, so the chart can draw the trade (absent in results from before they were sent). */
  entryPrice?: number;
  exitPrice?: number | null;
  stop?: number;
  target?: number | null;
  /** Which location technique found the trade, and its words (absent in results from before they were sent). */
  source?: LocationSource;
  location?: string;
}

export type RecordedComparison =
  | { session: RecordedSession; a: RecordedTrade[]; b: RecordedTrade[] }
  | { session: RecordedSession; skipped: string };

export function recordedStats(trades: RecordedTrade[]) {
  const values = trades.map((trade) => trade.net).sort((a, b) => b - a);
  const net = values.reduce((sum, value) => sum + value, 0);
  const count = values.length;
  return {
    net,
    count,
    winRate: count ? values.filter((value) => value > 0).length / count : 0,
    average: count ? net / count : 0,
    median: median(values),
    withoutTop3: values.slice(3).reduce((sum, value) => sum + value, 0),
  };
}

/**
 * Every trade either settings took, paired by side and entry candle (the session already identifies the contract
 * and day), in entry order; `same` marks the ones the variant left exactly as they were.
 */
export function recordedPairs(a: RecordedTrade[], b: RecordedTrade[]) {
  const key = (trade: RecordedTrade) => `${trade.entry}:${trade.side}`;
  const before = new Map(a.map((trade) => [key(trade), trade]));
  const after = new Map(b.map((trade) => [key(trade), trade]));
  return [...new Set([...before.keys(), ...after.keys()])].map((id) => {
    const chart = before.get(id);
    const variant = after.get(id);
    const same = !!chart && !!variant && chart.net === variant.net && chart.exit === variant.exit && chart.outcome === variant.outcome;
    return { trade: variant ?? chart!, chart, variant, same, net: (variant?.net ?? 0) - (chart?.net ?? 0) };
  }).sort((x, y) => x.trade.entry - y.trade.entry);
}

/** The trades the variant changed: dropped, added, or exited differently. */
export function recordedChanges(a: RecordedTrade[], b: RecordedTrade[]) {
  return recordedPairs(a, b).filter((pair) => !pair.same);
}
