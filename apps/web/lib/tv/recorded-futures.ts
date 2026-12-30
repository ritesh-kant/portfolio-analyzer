import type { LocationSource, RefusalKey } from './ar-strategy.ts';
import { median } from './strategy-tester.ts';
import type { TradeContract } from './trade-contract.ts';

export interface RecordedSession {
  day: string;
  key: string;
  market: string;
  /** NSE futures: the contract recorded, so an old trade opens on it once it has expired. */
  contract?: TradeContract;
  /** Not recorded by us, but imported from the exchange's own trade history (import_delta_history.py). */
  downloaded?: true;
  /** Bitcoin, Ether, gold, once the day is over: how many gamma snapshots it has. A day rebuilt later is another replay. */
  gamma?: number;
}

export interface RecordedInventory {
  sessions: RecordedSession[];
  unidentified: number;
  traderUnavailable: boolean;
  recorderUnavailable: boolean;
  /** The strategy code the server replays with; null = not known. */
  version?: string | null;
}

export interface RecordedTrade {
  /** Entry and exit candle times (unix seconds). */
  entry: number;
  exit: number;
  side: 'long' | 'short';
  outcome: string;
  net: number;
  /** Charges and slippage already taken off `net` (absent in results from before they were sent). */
  cost?: number;
  /** Prices, so the chart can draw the trade (absent in results from before they were sent). */
  entryPrice?: number;
  exitPrice?: number | null;
  /** Units traded: one lot, the first where there is an `add` (absent in results from before it was sent). Rupees per point for a market priced in dollars. */
  qty?: number;
  /** Units traded where they are not `qty`: the coins or ounces of a Delta trade. */
  size?: number;
  stop?: number;
  target?: number | null;
  /** A second lot of `qty` taken at the target (`ArTrade.add`): when and at what price. It left with the first. */
  add?: { at: number; price: number };
  /** Which location technique found the trade, and its words (absent in results from before they were sent). */
  source?: LocationSource;
  location?: string;
  /** Taken against the 4h trend: the trend and why it was allowed (`ArTrade.against`). */
  against?: string;
  /** With / against the day's value-migration read (`ArTrade.valueBias`). */
  valueBias?: 'with' | 'against';
  /** The multi-timeframe bias at entry (`ArTrade.mtfBias`). */
  mtfBias?: 'with' | 'against' | 'mixed';
  /** Warnings that the market had turned (`ArTrade.trendUsed`, `wrongVwap`; their settings on). */
  trendUsed?: number;
  wrongVwap?: number;
  /** A thin fair value gap trade: the gap, so the chart can draw it (`ArTrade.fvg`, with c1 as a time). */
  fvg?: import('./trade-focus').TradeGap;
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
  /** Traded against the 4h trend: the trend and why it was allowed (`ArTrade.against`). */
  against?: string;
  /** Traded with / against the day's value-migration read (`ArTrade.valueBias`, `valueBias` on). */
  valueBias?: 'with' | 'against';
  /** Traded: the multi-timeframe bias at entry (`ArTrade.mtfBias`, `mtfBias` on). */
  mtfBias?: 'with' | 'against' | 'mixed';
  /** Traded: warnings that the market had turned (`ArTrade.trendUsed`, `wrongVwap`). */
  trendUsed?: number;
  wrongVwap?: number;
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
  return (['fib', 'gamma', 'session', 'ib', 'value', 'stack', 'fvg', 'weekly', 'eqh', 'composite', 'us', 'old'] as const)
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

/** His steps after a location is reached, and the refusals that belong to each. */
export const DROP_STEPS = [
  { key: 'market', name: 'Market read', checks: ['trend', 'sideways', 'choppy', 'volume', 'data', 'mtf', 'used', 'vwap'] },
  { key: 'path', name: 'Path', checks: ['location', 'room', 'reward'] },
  { key: 'entry', name: 'Entry', checks: ['stack', 'time', 'order', 'busy'] },
] as const satisfies readonly { key: string; name: string; checks: readonly RefusalKey[] }[];

export interface DropStage {
  key: 'reached' | 'confirmed' | (typeof DROP_STEPS)[number]['key'];
  name: string;
  /** Locations still alive after this step. */
  left: number;
  /** Locations this step dropped. */
  dropped: number;
}

/**
 * All techniques together as one funnel of locations: reached, footprint confirmed, then what is left after each
 * group of checks; the last stage is the locations that were traded. A confirmed location that was not traded is
 * dropped at the check that refused it last, so the stages add up exactly. Null without funnel counts.
 */
export function recordedDropOff(rows: FunnelRow[]): { stages: DropStage[]; biggest: DropStage | null; top: RefusalKey | null } | null {
  if (!rows.length) return null;
  const reached = rows.reduce((sum, row) => sum + row.reached, 0);
  const confirmed = rows.reduce((sum, row) => sum + row.confirmed, 0);
  const refused: Partial<Record<RefusalKey, number>> = {};
  for (const row of rows) for (const [key, n] of Object.entries(row.refused) as [RefusalKey, number][]) refused[key] = (refused[key] ?? 0) + n;
  const stages: DropStage[] = [
    { key: 'reached', name: 'Location reached', left: reached, dropped: 0 },
    { key: 'confirmed', name: 'Footprint confirmed', left: confirmed, dropped: reached - confirmed },
  ];
  let left = confirmed;
  for (const step of DROP_STEPS) {
    const dropped = step.checks.reduce((sum, check) => sum + (refused[check] ?? 0), 0);
    left -= dropped;
    stages.push({ key: step.key, name: step.name, left, dropped });
  }
  const biggest = stages.reduce<DropStage | null>((best, stage) => (stage.dropped > (best?.dropped ?? 0) ? stage : best), null);
  const top = (Object.entries(refused) as [RefusalKey, number][]).sort((x, y) => y[1] - x[1])[0];
  return { stages, biggest, top: top && top[1] > 0 ? top[0] : null };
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
  // gross and costs only when every trade carries its cost: a partial sum would not add up to the net
  const costs = trades.every((trade) => trade.cost != null) ? trades.reduce((sum, trade) => sum + trade.cost!, 0) : null;
  return {
    net,
    costs,
    gross: costs == null ? null : net + costs,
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
  // two trades on the same side and candle (the same trade found by two locations) are told apart by their order
  const keyed = (list: RecordedTrade[]) => {
    const seen = new Map<string, number>();
    return new Map(list.map((trade) => {
      const base = `${trade.entry}:${trade.side}`;
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      return [`${base}#${n}`, trade] as const;
    }));
  };
  const before = keyed(a);
  const after = keyed(b);
  return [...new Set([...before.keys(), ...after.keys()])].map((id) => {
    const chart = before.get(id);
    const variant = after.get(id);
    const same = !!chart && !!variant && chart.net === variant.net && chart.exit === variant.exit && chart.outcome === variant.outcome;
    return { trade: variant ?? chart!, chart, variant, same, net: (variant?.net ?? 0) - (chart?.net ?? 0) };
  }).sort((x, y) => x.trade.entry - y.trade.entry);
}

/**
 * How a trade of `list` overlaps the others: 'duplicate' = another trade entered the same candle on the same side (the
 * same trade found by two locations), 'overlap' = another was open at the same time. Undefined: it stood alone.
 */
export function overlapOf(trade: RecordedTrade | undefined, list: RecordedTrade[]): 'duplicate' | 'overlap' | undefined {
  if (!trade) return undefined;
  const others = list.filter((o) => o !== trade);
  if (others.some((o) => o.entry === trade.entry && o.side === trade.side)) return 'duplicate';
  return others.some((o) => trade.entry < (o.exit ?? Infinity) && o.entry < (trade.exit ?? Infinity)) ? 'overlap' : undefined;
}

/** The trades the variant changed: dropped, added, or exited differently. */
export function recordedChanges(a: RecordedTrade[], b: RecordedTrade[]) {
  return recordedPairs(a, b).filter((pair) => !pair.same);
}
