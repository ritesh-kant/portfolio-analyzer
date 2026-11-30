/**
 * A trade picked in the chart's trading panel (manual paper history or the AR auto account). Every open chart
 * (multi-chart layout, other tabs) switches to its symbol, centres on its entry and pins the gamma levels known then.
 * Times are unix seconds (UTC), prices in the chart symbol's units.
 */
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
}
