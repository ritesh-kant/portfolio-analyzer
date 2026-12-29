import { type DeltaFetch, deltaCandles, deltaSessionCandles } from '../tv/delta-candles.ts';
import { DELTA_MARKETS, type DeltaMarket, deltaDay, deltaWindow } from '../tv/delta-market.ts';
import type { Bar } from '../tv/types';
import { FRAMES, type Frame } from './chart.ts';
import type { PhoneBar } from './trade.ts';

/** Bitcoin, Ether and gold for the phone's charts, from Delta Exchange India's public API (no key). */

const MAX_BARS = 320;
const DAY = 86_400;
const slim = (b: Bar): PhoneBar => [b.time, b.open, b.high, b.low, b.close];

export const deltaMarket = (symbol: string): DeltaMarket | undefined => DELTA_MARKETS.find((m) => m.symbol === symbol);

/** One quick try: the phone asks again by itself. */
const quick = async <T>(url: string): Promise<T> => {
  const res = await fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Delta: HTTP ${res.status}`);
  return (await res.json()) as T;
};

/** The candles of one chart, and the last close of the day before the running one (today's change is against it). */
export async function deltaChartBars(m: DeltaMarket, frame: Frame, nowS: number, get: DeltaFetch = quick): Promise<{ bars: PhoneBar[]; prevClose: number | null }> {
  const { n, days } = FRAMES[frame], open = deltaWindow(deltaDay(nowS)).open;
  // around the clock, so the newest candles are enough: no more days than fill the chart
  const from = frame === '1D' ? nowS - days * DAY : nowS - MAX_BARS * n * 60 - DAY;
  const [bars, before] = await Promise.all([
    deltaCandles(m.symbol, frame === '1D' ? '1d' : frame, from, nowS, get),
    deltaCandles(m.symbol, '5m', open - 2 * 3600, open - 3601, get),
  ]);
  return { bars: bars.slice(-MAX_BARS).map(slim), prevClose: before.at(-1)?.close ?? null };
}

/** 5-minute candles of trading day `day` up to now. */
export async function deltaTradeBars(m: DeltaMarket, day: string, nowS: number, get: DeltaFetch = quick): Promise<PhoneBar[]> {
  const { open, close } = deltaWindow(day);
  return (await deltaSessionCandles(m, '5m', open, Math.min(nowS, close - 1), get)).map(slim);
}

export async function deltaPrices(get: (url: string) => Promise<{ result?: { close?: unknown } }> = quick): Promise<Record<string, number>> {
  const rows = await Promise.all(DELTA_MARKETS.map(async ({ symbol }) => {
    const close = await get(`https://api.india.delta.exchange/v2/tickers/${symbol}`).then((r) => Number(r.result?.close), () => NaN);
    return close > 0 ? [[symbol, close] as const] : [];
  }));
  return Object.fromEntries(rows.flat());
}
