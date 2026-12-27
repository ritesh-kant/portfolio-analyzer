import type { Contract, SessionData } from '../../ar-trader/core.ts';
import type { RawTick } from './bigtrades.ts';
import { deltaDailyCandles, deltaSessionCandles } from './delta-candles.ts';
import { DELTA_INR, type DeltaMarket, deltaChartSymbol, deltaTradeSize, deltaWindow } from './delta-market.ts';
import { autoStep } from './footprint.ts';

const DAY = 86_400;

/**
 * Everything a replay of one Delta day reads: the recorded ticks and Delta's own candles (no options, so no gamma).
 * For the website's replays (`recorded-futures.server.ts`) and the phone's alerts (`ar-trader/crypto-alerts.ts`), so both
 * find the same trades. Its imports carry `.ts`: the alerts run it in plain Node.
 */
export async function deltaSession(day: string, market: DeltaMarket, ticks: RawTick[]): Promise<{ data: SessionData } | { skipped: string }> {
  if (!ticks.length) return { skipped: 'No recorded ticks' };
  const { open, close } = deltaWindow(day);
  const [bars5, minutes, daily] = await Promise.all([
    deltaSessionCandles(market, '5m', open - 60 * DAY, open - 1),
    deltaSessionCandles(market, '1m', open, Math.min(close - 1, Math.floor(Date.now() / 1000))),
    deltaDailyCandles(market, open - 365 * DAY, open - 1),
  ]);
  if (!bars5.length || !minutes.length || !daily.length) return { skipped: 'Candle history unavailable' };
  const contract: Contract = {
    symbol: deltaChartSymbol(market),
    key: market.key,
    expiry: '',
    lotSize: deltaTradeSize(market, ticks[0]!.p),
    tickSize: market.tick,
    pointValue: DELTA_INR,
    currency: '₹',
  };
  return { data: { day, contract, step: autoStep(bars5), bars5, bars1: [], daily, minutes, ticks } };
}
