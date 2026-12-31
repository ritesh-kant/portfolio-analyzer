import type { RecordedSession, RecordedTrade } from './recorded-futures.ts';

/**
 * How much money a run of recorded trades needed: the margin of the positions open at the same time, at its highest.
 * The same money is used again by a trade that starts after another has ended, so margins are not added up over the run.
 */

/**
 * Margin (SPAN + exposure) as a share of the position's value, per future: Zerodha's rates of 31 December 2026 for the
 * January 2027 contracts (zerodha.com/margin-calculator/Futures). Set by hand, not updated.
 */
const FUTURES: Record<string, number> = {
  NIFTY: 0.1133,
  BANKNIFTY: 0.1134,
  RELIANCE: 0.1777,
  HDFCBANK: 0.1769,
  ICICIBANK: 0.176,
  INFY: 0.1984,
  TCS: 0.1865,
  SBIN: 0.1769,
  AXISBANK: 0.1776,
  HINDALCO: 0.182,
  DIVISLAB: 0.1797,
  BHARTIARTL: 0.1781,
};

/**
 * The rest: a future not in the list at a typical rate, rounded up (Zerodha's file of April 2026: index futures
 * 11.3–11.5%, large stock futures 17.7–18.6%), gold at its rate of 31 December 2026, and the 20% of an intraday stock
 * trade. Rates move with volatility, so every figure made from them is an estimate. Delta would lend far more (Bitcoin
 * needs 0.5%); 20% is five times the deposit, OUR limit, so that an ordinary move cannot close the position.
 */
const RATES = { index: 0.115, stock: 0.18, gold: 0.0925, shares: 0.2, delta: 0.2 };

/** Null where no rate is known (commodities differ from 9% to 36%). */
export function marginRate({ market, key }: Pick<RecordedSession, 'market' | 'key'>): number | null {
  if (key.startsWith('NSE_EQ|')) return RATES.shares;
  if (key.startsWith('DELTA|')) return RATES.delta;
  if (key.startsWith('MCX_FO|')) return market.startsWith('GOLD') ? RATES.gold : null;
  return FUTURES[market] ?? (/NIFTY|SENSEX|BANKEX/.test(market) ? RATES.index : RATES.stock);
}

/**
 * The most margin blocked at one time; null when a trade's size or rate is unknown (a lower figure would look complete)
 * and when there are no trades. A trade that ends on the candle another starts on has freed its money by then: entries
 * are at a candle's close.
 */
export function peakMargin(items: { session: RecordedSession; trades: RecordedTrade[] }[]): number | null {
  const steps: { at: number; change: number }[] = [];
  for (const { session, trades } of items) {
    const rate = marginRate(session);
    for (const { entry, exit, entryPrice, qty, add } of trades) {
      if (rate == null || entryPrice == null || qty == null) return null;
      const margin = rate * entryPrice * qty;
      // entered (or added to) and stopped on the same candle: it still needed its margin
      const freed = Math.max(exit, (add?.at ?? entry) + 1);
      steps.push({ at: entry, change: margin }, { at: freed, change: -margin });
      // a second lot taken at the target needs its own from then on
      if (add) steps.push({ at: add.at, change: rate * add.price * qty }, { at: freed, change: -rate * add.price * qty });
    }
  }
  if (!steps.length) return null;
  steps.sort((x, y) => x.at - y.at || x.change - y.change);
  let open = 0;
  let peak = 0;
  for (const { change } of steps) peak = Math.max(peak, (open += change));
  return peak;
}
