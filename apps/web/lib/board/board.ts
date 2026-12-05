/**
 * The /board numbers that need no network: ranking every F&O stock by how far it has moved today relative to its own
 * normal day, and the market overview (up/down count, sectors). Shared by the API route and its tests.
 *
 * Strength is OUR definition: |today's % change from yesterday's close| ÷ the stock's average |daily % change| over
 * the last ~35 sessions. 2.0× = moving twice its normal day. A stock under CHOPPY_PCT is "choppy" and never ranked.
 */
export const CHOPPY_PCT = 0.5;
export const TREND_PCT = 1;

export interface StockQuote {
  symbol: string;
  price: number;
  prevClose: number;
  open: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  changePct: number;
  /** Unix seconds of the last trade. */
  time: number;
}

export interface RankedStock extends StockQuote {
  sector: string;
  /** Average |daily % change|, or null without enough history. */
  avgMovePct: number | null;
  strength: number | null;
}

export interface SectorRow {
  name: string;
  /** Mean % change of its stocks. */
  changePct: number;
  up: number;
  down: number;
}

export interface Overview {
  up: number;
  down: number;
  total: number;
  /** Share of stocks that moved more than TREND_PCT either way, 0–100. */
  trendPct: number;
  sectors: SectorRow[];
}

/** Average absolute close-to-close % change of the daily closes given (oldest first). */
export function avgDailyMovePct(closes: readonly (number | null)[]): number | null {
  const c = closes.filter((x): x is number => x != null && x > 0);
  if (c.length < 10) return null;
  let sum = 0;
  for (let i = 1; i < c.length; i++) sum += Math.abs(c[i]! / c[i - 1]! - 1) * 100;
  return sum / (c.length - 1);
}

export function rank(
  quotes: readonly StockQuote[],
  avgMove: ReadonlyMap<string, number | null>,
  sectorOf: (s: string) => string,
): RankedStock[] {
  return quotes.map((q) => {
    const avg = avgMove.get(q.symbol) ?? null;
    return {
      ...q,
      sector: sectorOf(q.symbol),
      avgMovePct: avg,
      strength: avg && avg > 0 ? Math.abs(q.changePct) / avg : null,
    };
  });
}

/** The strongest `n` movers on one side, strongest first. Choppy stocks and stocks without history are left out. */
export function topMovers(
  stocks: readonly RankedStock[],
  side: 'long' | 'short',
  n: number,
): RankedStock[] {
  return stocks
    .filter(
      (s) =>
        s.strength != null &&
        Math.abs(s.changePct) >= CHOPPY_PCT &&
        (side === 'long' ? s.changePct > 0 : s.changePct < 0),
    )
    .sort((a, b) => b.strength! - a.strength!)
    .slice(0, n);
}

export function overview(stocks: readonly RankedStock[]): Overview {
  const up = stocks.filter((s) => s.changePct > 0).length;
  const down = stocks.filter((s) => s.changePct < 0).length;
  const bySector = new Map<string, RankedStock[]>();
  for (const s of stocks) bySector.set(s.sector, [...(bySector.get(s.sector) ?? []), s]);
  const sectors = [...bySector.entries()]
    .map(([name, list]) => ({
      name,
      changePct: list.reduce((a, s) => a + s.changePct, 0) / list.length,
      up: list.filter((s) => s.changePct > 0).length,
      down: list.filter((s) => s.changePct < 0).length,
    }))
    .sort((a, b) => b.changePct - a.changePct);
  return {
    up,
    down,
    total: stocks.length,
    trendPct: stocks.length
      ? Math.round(
          (stocks.filter((s) => Math.abs(s.changePct) > TREND_PCT).length / stocks.length) * 100,
        )
      : 0,
    sectors,
  };
}
