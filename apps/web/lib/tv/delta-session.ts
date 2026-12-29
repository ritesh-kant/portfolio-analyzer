import type { Contract, SessionData } from '../../ar-trader/core.ts';
import type { RawTick } from './bigtrades.ts';
import type { GammaSnap } from './gamma-history.ts';
import { deltaDailyCandles, deltaSessionCandles } from './delta-candles.ts';
import { DELTA_INR, type DeltaMarket, deltaChartSymbol, deltaDay, deltaTradeSize, deltaWindow } from './delta-market.ts';
import { autoStep, wilderAtr } from './footprint.ts';
import type { Bar } from './types.ts';

const DAY = 86_400;
/** Sessions that say how much gold usually moves at a session's end. */
const USUAL_SESSIONS = 10;

/**
 * The footprint's row height for a session, from the 5-minute candles before it (`autoStep`). Gold follows COMEX: on a US
 * holiday or a half-day its last candles hardly move, and the rows would be up to twenty times too fine for the next
 * session (0.01 instead of 0.2 after Christmas 2026). A session that ended at less than half the usual movement is
 * skipped for the last one that did not. OURS: from May to December 2026 ten sessions ended below that, at 0.03 to 0.43
 * of the usual, all but one on or beside a US holiday; the other 151 at 0.54 and up. Bitcoin and Ether never rest: as before.
 */
export function deltaStep(market: Pick<DeltaMarket, 'weekends'>, bars5: Bar[]): number {
  if (market.weekends) return autoStep(bars5);
  // where each of the last sessions ends in `bars5`, newest first
  const ends: number[] = [];
  for (let i = bars5.length, next = ''; i > 0 && ends.length < USUAL_SESSIONS; i -= 1) {
    const day = deltaDay(bars5[i - 1]!.time);
    if (day !== next) ends.push(i);
    next = day;
  }
  const moved = ends.map((end) => wilderAtr(bars5.slice(Math.max(0, end - 200), end), 14) ?? 0);
  const usual = [...moved].sort((a, b) => a - b)[Math.floor(moved.length / 2)] ?? 0;
  const normal = moved.findIndex((m) => m >= usual / 2);
  return autoStep(normal > 0 ? bars5.slice(0, ends[normal]) : bars5);
}

/**
 * Everything a replay of one Delta day reads: the recorded ticks and Delta's own candles, and the day's gamma
 * snapshots (`delta-gamma.ts`; none = the strategy trades without gamma).
 * For the website's replays (`recorded-futures.server.ts`) and the phone's alerts (`ar-trader/crypto-alerts.ts`), so both
 * find the same trades. Its imports carry `.ts`: the alerts run it in plain Node.
 */
export async function deltaSession(day: string, market: DeltaMarket, ticks: RawTick[], gamma: GammaSnap[] = []): Promise<{ data: SessionData } | { skipped: string }> {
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
  return { data: { day, contract, step: deltaStep(market, bars5), bars5, bars1: [], daily, minutes, ticks, gamma } };
}
