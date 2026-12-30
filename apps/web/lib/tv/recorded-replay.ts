import { type Contract, type SessionData, isMcxKey, prepareRun } from '../../ar-trader/core.ts';
import type { ArStrategyCfg, LocationSource, RefusalKey } from './ar-strategy.ts';
import { deltaByKey } from './delta-market.ts';
import type { FunnelLocation, RecordedTrade, SourceFunnel } from './recorded-futures.ts';
import { COST_DEFAULTS, type CostCfg, contractSpec, costPoints, tradeResults } from './strategy-tester.ts';
import type { TickSeries } from './tick-footprint.ts';

/**
 * One recorded session replayed with one set of settings: the CPU part of "Recorded futures" / "Recorded stocks", with no
 * Mongo, disk or network. It runs in the replay workers (`recorded-replay.worker.ts`) and, where there are none, in the
 * server itself, so its imports carry `.ts`: a worker is plain Node, which runs these files directly.
 */
const futureCosts: CostCfg = { ...COST_DEFAULTS, instrument: 'NSEFUT' };
const mcxCosts: CostCfg = { ...COST_DEFAULTS, instrument: 'MCXFUT' };
const stockCosts: CostCfg = { ...COST_DEFAULTS, instrument: 'NSEEQ' };
const costsOf = (key: string): CostCfg => {
  const delta = deltaByKey(key);
  if (delta) return { ...COST_DEFAULTS, instrument: delta.costs };
  return key.startsWith('NSE_EQ|') ? stockCosts : isMcxKey(key) ? mcxCosts : futureCosts;
};
/** A contract priced in dollars (`pointValue` = rupees per dollar) as one priced in rupees: every result here is in ₹. */
const inRupees = (contract: Contract) => (contract.pointValue ? { ...contract, lotSize: contract.lotSize * contract.pointValue } : contract);

export type Replayed = { trades: RecordedTrade[]; funnel: SourceFunnel; locations: FunnelLocation[] };
export type Prepared = { skipped: string } | { contract: Contract; prepared: ReturnType<typeof prepareRun> };

/** `asOf` (unix s): the session's close, or now for one still running (its last candle is still forming). */
export function prepareRecorded(data: SessionData, asOf: number): Prepared {
  const prepared = prepareRun(data, asOf, { recordedOnly: true });
  return prepared.tickCandles ? { contract: data.contract, prepared } : { skipped: 'No full 5-minute candles covered by ticks' };
}

/** `key`: the recorded instrument, which decides the charges. `prior`: the previous session's volume steps (`sessionProfile: 'ticks'`). */
export function replayRecorded(
  { contract, prepared: { bars, firstToday, run } }: Exclude<Prepared, { skipped: string }>,
  key: string,
  cfg: ArStrategyCfg,
  prior?: TickSeries['steps'],
): Replayed {
  const costs = costsOf(key);
  const priced = inRupees(contract);
  const result = run(cfg, (price) => costPoints(costs, price, priced), prior, true);
  const inSession = result.trades.filter((trade) => trade.entryIndex >= firstToday);
  // one location counts once however often price tested it that session: reached, and confirmed if any test was
  const seen = new Map<string, { source: LocationSource; dir: 'long' | 'short'; where: string; confirmed: boolean; traded: boolean; net: number; tradeAt: number; against?: string; valueBias?: 'with' | 'against'; mtfBias?: 'with' | 'against' | 'mixed'; trendUsed?: number; wrongVwap?: number; why?: RefusalKey; note?: string; whyAt: number }>();
  const note = (source: LocationSource, dir: 'long' | 'short', where: string) => {
    const key = `${source}|${dir}|${where}`;
    let entry = seen.get(key);
    if (!entry) {
      entry = { source, dir, where, confirmed: false, traded: false, net: 0, tradeAt: 0, whyAt: -1 };
      seen.set(key, entry);
    }
    return entry;
  };
  const costed = tradeResults(inSession, costs, priced);
  for (const { trade, net } of costed) {
    const entry = note(trade.source ?? 'fib', trade.dir, trade.location ?? '');
    entry.confirmed = entry.traded = true;
    entry.net += net;
    entry.tradeAt = entry.tradeAt || bars[trade.entryIndex]!.time;
    if (trade.against) entry.against = trade.against;
    if (trade.valueBias) entry.valueBias = trade.valueBias;
    if (trade.mtfBias) entry.mtfBias = trade.mtfBias;
    if (trade.trendUsed != null) entry.trendUsed = trade.trendUsed;
    if (trade.wrongVwap != null) entry.wrongVwap = trade.wrongVwap;
  }
  for (const end of result.ends ?? []) {
    if (end.index < firstToday) continue;
    const entry = note(end.source, end.dir, end.where);
    if (!end.flipped) continue;
    entry.confirmed = true;
    // what finally stopped it: the last confirmed refusal
    if (end.index >= entry.whyAt) [entry.why, entry.note, entry.whyAt] = [end.why, end.note, end.index];
  }
  const funnel: SourceFunnel = {};
  const locations: FunnelLocation[] = [];
  for (const { source, dir, where, confirmed, traded, net, tradeAt, against, valueBias, mtfBias, trendUsed, wrongVwap, why, note: text, whyAt } of seen.values()) {
    if (confirmed) {
      locations.push(traded
        ? { source, dir, where, at: tradeAt, outcome: 'traded', net, ...(against ? { against } : {}), ...(valueBias ? { valueBias } : {}), ...(mtfBias ? { mtfBias } : {}), ...(trendUsed != null ? { trendUsed } : {}), ...(wrongVwap != null ? { wrongVwap } : {}) }
        : { source, dir, where, at: bars[whyAt]?.time ?? 0, outcome: why ?? 'data', note: text });
    }
    const f = (funnel[source] ??= { reached: 0, confirmed: 0, refused: {} });
    f.reached += 1;
    if (confirmed) f.confirmed += 1;
    if (confirmed && !traded) f.refused![why ?? 'data'] = (f.refused![why ?? 'data'] ?? 0) + 1;
  }
  const qty = contractSpec(costs, priced).pointValue * costs.contracts;
  const trades = costed.map(({ trade, net, cost }) => ({
    entry: bars[trade.entryIndex]!.time,
    exit: trade.exitAt ?? bars[trade.exitIndex!]!.time,
    side: trade.dir,
    outcome: trade.outcome,
    net,
    cost,
    entryPrice: trade.entry,
    exitPrice: trade.exit ?? null,
    qty,
    ...(contract.pointValue ? { size: contract.lotSize } : {}),
    stop: trade.stop,
    target: trade.target ?? null,
    ...(trade.add ? { add: { at: bars[trade.add.index]!.time, price: trade.add.price } } : {}),
    source: trade.source,
    location: trade.location,
    ...(trade.against ? { against: trade.against } : {}),
    ...(trade.valueBias ? { valueBias: trade.valueBias } : {}),
    ...(trade.mtfBias ? { mtfBias: trade.mtfBias } : {}),
    ...(trade.trendUsed != null ? { trendUsed: trade.trendUsed } : {}),
    ...(trade.wrongVwap != null ? { wrongVwap: trade.wrongVwap } : {}),
    ...(trade.fvg ? { fvg: { time: bars[trade.fvg.c1]!.time, bullish: trade.fvg.bullish, top: trade.fvg.top, bottom: trade.fvg.bottom, ce: trade.fvg.ce, pocket: trade.fvg.pocket } } : {}),
  }));
  return { trades, funnel, locations };
}
