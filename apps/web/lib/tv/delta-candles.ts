import { type DeltaMarket, deltaInSession } from './delta-market.ts';
import type { Bar } from './types';

/** Candles from Delta Exchange India's public API (no key). Volume is in contracts. */

const API = 'https://api.india.delta.exchange/v2';
/** Candles asked for at once (4,000 worked, 2026-12-27). */
const CHUNK = 2000;
const DAY = 86_400;

export type DeltaResolution = '1m' | '5m' | '15m' | '30m' | '1h' | '1d' | '1w';
export const DELTA_SECS: Record<DeltaResolution, number> = { '1m': 60, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '1d': DAY, '1w': 7 * DAY };

export type DeltaFetch = (url: string) => Promise<{ result?: Bar[] }>;

/** Candles that closed over an hour ago never change: those requests are answered from memory. */
const settled = new Map<string, Promise<{ result?: Bar[] }>>();
const SETTLED_LIMIT = 150;
const kept: DeltaFetch = (url) => {
  const end = Number(new URL(url).searchParams.get('end'));
  if (end > Date.now() / 1000 - 3600) return publicApi(url);
  let hit = settled.get(url);
  if (!hit) {
    hit = publicApi(url);
    hit.catch(() => settled.delete(url));
    settled.set(url, hit);
    if (settled.size > SETTLED_LIMIT) settled.delete(settled.keys().next().value!);
  }
  return hit;
};

const publicApi: DeltaFetch = async (url) => {
  for (let attempt = 0; ; attempt += 1) {
    const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'portfolio-analyzer' }, cache: 'no-store' });
    if (res.ok) return (await res.json()) as { result?: Bar[] };
    if (attempt === 2 || (res.status !== 429 && res.status < 500)) throw new Error(`Delta: HTTP ${res.status}`);
    await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
  }
};

/** Any other answer of the same API ("/tickers/BTCUSD"). */
export async function deltaApi<T>(path: string): Promise<T> {
  const { result } = await publicApi(`${API}${path}`);
  if (result === undefined) throw new Error('Delta: empty answer');
  return result as T;
}

/** Every candle starting in [from, to] (unix seconds), oldest first, as Delta has them: around the clock. */
export async function deltaCandles(symbol: string, resolution: DeltaResolution, from: number, to: number, get: DeltaFetch = kept): Promise<Bar[]> {
  const span = CHUNK * DELTA_SECS[resolution];
  const urls: string[] = [];
  // on fixed boundaries, so that the next call asks for the same stretches again
  for (let start = Math.floor(from / span) * span; start <= to; start += span) {
    const query = new URLSearchParams({ resolution, symbol, start: String(start), end: String(start + span - 1) });
    urls.push(`${API}/history/candles?${query}`);
  }
  const byTime = new Map<number, Bar>();
  // a few at a time: 60 days of 5-minute candles are nine requests
  for (let i = 0; i < urls.length; i += 4) {
    for (const body of await Promise.all(urls.slice(i, i + 4).map(get))) {
      for (const { time, open, high, low, close, volume } of body.result ?? []) {
        if (time >= from && time <= to && close > 0) byTime.set(time, { time, open, high, low, close, volume: volume ?? 0 });
      }
    }
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

/** Intraday candles (up to an hour) of the market's sessions only: the hour between two days is left out (`delta-market.ts`). */
export const deltaSessionCandles = async (m: DeltaMarket, resolution: DeltaResolution, from: number, to: number, get?: DeltaFetch) =>
  (await deltaCandles(m.symbol, resolution, from, to, get)).filter((b) => deltaInSession(m, b.time));

/**
 * Daily candles, dated at noon UTC. Delta's day is the UTC day (from 19:00 or 20:00 New York): by its first second it
 * would carry the date before in New York, and that date's session would know a day that had not happened yet.
 */
export const deltaDailyCandles = async (m: DeltaMarket, from: number, to: number, get?: DeltaFetch) =>
  (await deltaCandles(m.symbol, '1d', from - DAY, to, get)).map((b) => ({ ...b, time: b.time + DAY / 2 })).filter((b) => b.time >= from && b.time <= to);
