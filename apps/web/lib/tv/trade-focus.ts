/**
 * A trade picked in the chart's trading panel (manual paper history or the AR auto account). Every open chart
 * (multi-chart layout, other tabs) switches to its symbol, centres on its entry and pins the gamma levels known then.
 * Times are unix seconds (UTC), prices in the chart symbol's units.
 */
/** A thin fair value gap behind a trade (`ArTrade.fvg`), by the time of its first candle so any chart's candles can place it. */
export interface TradeGap {
  /** Open time of c1 (c2 and c3 follow it). */
  time: number;
  bullish: boolean;
  top: number;
  bottom: number;
  /** The 50 % line. */
  ce: number;
  /** The air pocket the location was built on. */
  pocket: { lo: number; hi: number };
}

export interface TradeFocus {
  /** Chart symbol ("NIFTY1!.NFO", "RELIANCE.NS"). */
  symbol: string;
  /** The moment to centre on when there is no entry time (an order that never filled). */
  t: number;
  entryTime?: number | null;
  exitTime?: number | null;
  entry?: number | null;
  exit?: number | null;
  dir?: 'long' | 'short';
  pnl?: number | null;
  /** The gamma snapshot the trade was taken with (AR trades record it), its freshness and scope; else the last one
   *  read at or before the entry is shown. */
  gammaAsOf?: number | null;
  gammaFresh?: boolean;
  gammaScope?: import('./gamma-history').GammaScope;
  /** One line for the chip on the chart, e.g. "AR long BANKNIFTY · 30 Nov 10:10". */
  label: string;
  /** Initial stop and target, drawn as lines (AR trades). */
  stop?: number | null;
  target?: number | null;
  /** A booked AR auto trade: everything the chart's right panel shows about it. */
  booked?: BookedFocus;
  /**
   * Open it as the AR Strategy draws a trade (the Strategy Tester's Trades view) instead of the paper-trade review:
   * the chart finds the trade in its own run, or in a run of `cfg` (a Compare variant), once the symbol's data is in.
   * It falls back to the paper-trade review when the chart's run has no such trade.
   */
  strategy?: { which: 'Chart' | 'Variant'; cfg?: Partial<import('./ar-strategy').ArStrategyCfg> };
  /** Taken at a thin fair value gap: drawn with the trade. */
  fvg?: TradeGap;
  /** The level it was taken at (previous-session, weekly, gamma …): drawn as a labelled line. */
  level?: import('./ar-location').TradeLevel | null;
}

/** The booked AR auto trade behind a TradeFocus (ar-trader/ BookedTrade, trimmed to what the chart shows). */
export interface BookedFocus {
  key: string;
  account: string;
  market: string;
  day: string;
  status: string;
  outcome: string | null;
  cancelReason: string | null;
  confirmTime: number;
  entryRule: string;
  limit: number;
  /** The stop in force at the end (after breakeven / trail moves). */
  stopNow: number;
  stopMoves: { time: number; price: number; why: string }[];
  lots: number;
  qty: number;
  points: number | null;
  r: number | null;
  currency?: string;
  /** Money at real costs; absent for a cancelled or open trade. */
  money?: { invested: number; gross: number; charges: number; net: number; netPct: number };
  flow?: { source: string; volRatio: number; flipShare: number } | null;
  gamma?: { regime: string; flip: number | null; level: string | null; at: string | null } | null;
  warnings: string[];
}

/** A /chart link that opens this trade: its symbol, centred on its entry, with its entry / exit and gamma levels. */
export function chartUrlFor(f: TradeFocus, tf = '5m'): string {
  const q = new URLSearchParams({ symbol: f.symbol, tf, trade: JSON.stringify(f) });
  return `/chart?${q.toString()}`;
}

/** The ?trade= value of a /chart link (see chartUrlFor); null when absent or not a trade. */
export function parseTradeParam(raw: string | null): TradeFocus | null {
  if (!raw) return null;
  try {
    const f = JSON.parse(raw) as Partial<TradeFocus>;
    if (typeof f.symbol !== 'string' || !f.symbol || typeof f.t !== 'number') return null;
    return { ...f, symbol: f.symbol.toUpperCase(), t: f.t, label: typeof f.label === 'string' ? f.label : f.symbol } as TradeFocus;
  } catch {
    return null;
  }
}
