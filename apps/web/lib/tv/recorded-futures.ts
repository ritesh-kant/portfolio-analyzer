import type { LocationSource, RefusalKey } from './ar-strategy';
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
  /** Taken against the 4h trend: the trend and why it was allowed (`ArTrade.against`). */
  against?: string;
}

/** Per location technique: locations (a level or zone and its side, once per session) price reached, and how many the footprint confirmed at least once (traded ones count in both). */
export type SourceFunnel = Partial<Record<LocationSource, { reached: number; confirmed: number; refused?: Partial<Record<RefusalKey, number>> }>>;

/** One footprint-confirmed location of the variant, for the list under the funnel: traded, or what stopped it. */
export interface FunnelLocation {
  source: LocationSource;
  dir: 'long' | 'short';
  /** The location in words, as a trade on it would carry them. */
  where: string;
  /** The candle it was traded at, or the one that last refused it (unix seconds). */
  at: number;
  /** 'traded', or the check that stopped it last. */
  outcome: 'traded' | RefusalKey;
  /** Traded: net after costs, all its trades. */
  net?: number;
  /** The checklist's words for the refusal. */
  note?: string;
}

export type RecordedComparison =
  | { session: RecordedSession; a: RecordedTrade[]; b: RecordedTrade[]; funnel?: { a: SourceFunnel; b: SourceFunnel }; locations?: FunnelLocation[];
      /** Today's session, still running: replayed as of now, never cached; a trade still open is not counted yet. */
      inProgress?: boolean }
  | { session: RecordedSession; skipped: string };

export interface FunnelRow {
  source: LocationSource;
  reached: number;
  confirmed: number;
  taken: number;
  won: number;
  lost: number;
  /** Confirmed locations that did not become a trade, by the check that stopped them (their last refusal). */
  refused: Partial<Record<RefusalKey, number>>;
}

/**
 * The variant's setups by location technique, stage by stage: reached, confirmed by the footprint, taken, and how the
 * taken ones ended after costs. Empty when any session came from a result without the counts.
 */
export function recordedFunnel(items: { b: RecordedTrade[]; funnel?: { b: SourceFunnel } }[]): FunnelRow[] {
  if (!items.length || items.some((item) => !item.funnel)) return [];
  return (['fib', 'gamma', 'session', 'ib'] as const)
    .map((source) => {
      let reached = 0;
      let confirmed = 0;
      let taken = 0;
      let won = 0;
      const refused: FunnelRow['refused'] = {};
      for (const item of items) {
        const f = item.funnel!.b[source];
        reached += f?.reached ?? 0;
        confirmed += f?.confirmed ?? 0;
        for (const [key, n] of Object.entries(f?.refused ?? {}) as [RefusalKey, number][]) refused[key] = (refused[key] ?? 0) + n;
        for (const trade of item.b) if (trade.source === source) { taken += 1; if (trade.net > 0) won += 1; }
      }
      return { source, reached, confirmed, taken, won, lost: taken - won, refused };
    })
    .filter((row) => row.reached > 0);
}

export interface ConfirmedLocation extends FunnelLocation {
  session: RecordedSession;
}

/** Every footprint-confirmed location of the variant across the sessions, in time order. */
export function recordedLocations(items: { session: RecordedSession; locations?: FunnelLocation[] }[]): ConfirmedLocation[] {
  return items
    .flatMap((item) => (item.locations ?? []).map((location) => ({ ...location, session: item.session })))
    .sort((x, y) => x.at - y.at);
}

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
