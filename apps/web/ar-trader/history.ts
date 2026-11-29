import type { Bar } from '../lib/tv/types';

/**
 * History for the trader, from Upstox's public candle API (no token), the same source and the same chunking as the
 * chart (`futuresBars` in app/api/chart/bars/route.ts and the `futures()` branch in components/tv/tv-chart.tsx):
 *   - 5-minute candles over the chart's 5m range (60 days), asked in chunks of 28 days (Upstox's cap for minutes);
 *   - the contract's 1-minute candles back to its listing, asked ≤ 8 days at a time, walking back a week at a time
 *     until the first empty week older than one with bars (the contract had not started trading yet);
 *   - daily candles over 2 years (the AVR's 20-day ATR).
 * Today's candles come from the intraday endpoint; before the open it has none.
 */

const UPSTOX = 'https://api.upstox.com';
const DAY = 86_400;
const istDay = (unix: number) => new Date((unix + 19_800) * 1000).toISOString().slice(0, 10);

type Raw = [string, number, number, number, number, number, number?][];

export interface HistoryFetcher {
  (path: string): Promise<{ data?: { candles?: Raw } } | null>;
}

/** Plain fetch with a retry on 429 (the public API is IP-throttled). */
export const upstoxPublic: HistoryFetcher = async (path) => {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(`${UPSTOX}${path}`, { headers: { Accept: 'application/json' } });
    if (res.status === 429) {
      const wait = Number(res.headers.get('retry-after')) || 15;
      await new Promise((r) => setTimeout(r, Math.min(120, wait) * 1000));
      continue;
    }
    if (!res.ok) return null;
    return (await res.json()) as { data?: { candles?: Raw } };
  }
  return null;
};

function toBars(body: { data?: { candles?: Raw } } | null, from: number, to: number, into: Map<number, Bar>) {
  for (const [t, open, high, low, close, volume] of body?.data?.candles ?? []) {
    const time = Math.floor(Date.parse(t) / 1000);
    if (Number.isFinite(time) && time >= from && time <= to) into.set(time, { time, open, high, low, close, volume });
  }
}
const sorted = (m: Map<number, Bar>) => [...m.values()].sort((a, b) => a.time - b.time);

/** Historical (yesterday and older) candles in chunks of `chunkDays`, plus today's from the intraday endpoint. */
export async function candles(
  key: string,
  unit: 'minutes' | 'days',
  n: number,
  from: number,
  to: number,
  chunkDays: number,
  get: HistoryFetcher = upstoxPublic,
  nowS = Math.floor(Date.now() / 1000),
): Promise<Bar[]> {
  const enc = encodeURIComponent(key);
  const byTime = new Map<number, Bar>();
  const today = istDay(nowS);
  const histTo = Math.min(to, nowS - DAY);
  for (let end = histTo; istDay(from) < today && end >= from; end -= chunkDays * DAY) {
    const start = Math.max(from, end - (chunkDays - 1) * DAY);
    toBars(await get(`/v3/historical-candle/${enc}/${unit}/${n}/${istDay(end)}/${istDay(start)}`), from, to, byTime);
  }
  if (unit === 'minutes' && istDay(to) >= today) toBars(await get(`/v3/historical-candle/intraday/${enc}/${unit}/${n}`), from, to, byTime);
  return sorted(byTime);
}

/** The contract's 1-minute bars back to its listing: weeks walked back until an empty one older than one with bars. */
export async function minutesSinceListing(
  key: string,
  nowS: number,
  get: HistoryFetcher = upstoxPublic,
  maxWeeks = 20,
): Promise<Bar[]> {
  const week = 7 * DAY;
  const byTime = new Map<number, Bar>();
  let sawBars = false;
  for (let k = 0; k < maxWeeks; k++) {
    // ≤ 8 days per request (the chart's limit): [now − (k+1) weeks, now − k weeks]
    const got = await candles(key, 'minutes', 1, nowS - week * (k + 1), nowS - week * k, 8, get, nowS);
    for (const b of got) byTime.set(b.time, b);
    if (got.length) sawBars = true;
    else if (sawBars && k > 0) break;
  }
  return sorted(byTime);
}

export interface History {
  bars5: Bar[];
  bars1: Bar[];
  daily: Bar[];
  /** The 5m window starts here (unix s): 60 days before the session started, fixed for the whole session. */
  from5: number;
}

export async function loadHistory(key: string, nowS: number, get: HistoryFetcher = upstoxPublic): Promise<History> {
  const from5 = nowS - 60 * DAY;
  const bars5 = await candles(key, 'minutes', 5, from5, nowS, 28, get, nowS);
  const bars1 = await minutesSinceListing(key, nowS, get);
  const daily = await candles(key, 'days', 1, nowS - 731 * DAY, nowS, 3600, get, nowS);
  return { bars5, bars1, daily, from5 };
}
