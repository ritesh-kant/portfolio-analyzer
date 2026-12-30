import { type HistoryFetcher, candles } from '../../ar-trader/history.ts';
import type { Bar } from '../tv/types';
import { istDayOf } from './home.ts';
import type { PhoneBar } from './trade.ts';

/** Candles for the phone (GET /api/phone/chart and /trade), from Upstox's public candle API like the website's. */

export const FRAMES = {
  '5m': { unit: 'minutes', n: 5, days: 6 },
  '15m': { unit: 'minutes', n: 15, days: 18 },
  '1h': { unit: 'minutes', n: 60, days: 60 },
  '1D': { unit: 'days', n: 1, days: 300 },
} as const;
export type Frame = keyof typeof FRAMES;
export const isFrame = (v: unknown): v is Frame => typeof v === 'string' && Object.hasOwn(FRAMES, v);

const MAX_BARS = 320;
const DAY = 86_400;

/** One quick try: a phone screen asks again by itself, so there is no waiting out a rate limit here. */
const quick: HistoryFetcher = async (path) => {
  const res = await fetch(`https://api.upstox.com${path}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) }).catch(() => null);
  return res?.ok ? ((await res.json()) as Awaited<ReturnType<HistoryFetcher>>) : null;
};

const slim = (b: Bar): PhoneBar => [b.time, b.open, b.high, b.low, b.close];

const dayOf = (b: PhoneBar) => istDayOf(b[0] * 1000);

/** Today's 5-minute candles as one daily candle: the daily history only has finished days. */
export function foldDay(bars: PhoneBar[]): PhoneBar | null {
  const [first, last] = [bars[0], bars.at(-1)];
  return first && last ? [first[0], first[1], Math.max(...bars.map((b) => b[2])), Math.min(...bars.map((b) => b[3])), last[4]] : null;
}

/** The candles of one chart, and the close of the session before the newest one (today's change is against it). */
export async function chartBars(key: string, frame: Frame, nowS: number, get: HistoryFetcher = quick): Promise<{ bars: PhoneBar[]; prevClose: number | null }> {
  const load = async (f: Frame, from = nowS - FRAMES[f].days * DAY) => (await candles(key, FRAMES[f].unit, FRAMES[f].n, from, nowS, FRAMES[f].unit === 'days' ? 400 : 28, get, nowS)).map(slim);
  const midnight = Date.parse(`${istDayOf(nowS * 1000)}T00:00:00+05:30`) / 1000;
  const [daily, minutes] = await Promise.all([load('1D', frame === '1D' ? undefined : nowS - 12 * DAY), frame === '1D' ? load('5m', midnight) : load(frame)]);
  let bars = minutes;
  if (frame === '1D') {
    const today = foldDay(minutes.filter((b) => dayOf(b) === istDayOf(nowS * 1000)));
    bars = today && daily.at(-1) && dayOf(daily.at(-1)!) < dayOf(today) ? [...daily, today] : daily;
  }
  const end = bars.at(-1);
  return { bars: bars.slice(-MAX_BARS), prevClose: (end && daily.findLast((b) => dayOf(b) < dayOf(end))?.[4]) ?? null };
}

/**
 * The trades to mark on a chart of contract `key` whose candles start at `from`: the ones made on that contract. One
 * from the contract before it was made at other prices (a December future next to January's candles).
 */
export const tradesOn = <T extends { instrumentKey: string; entryTime: number | null }>(trades: T[], key: string, from: number): Omit<T, 'instrumentKey'>[] =>
  trades.filter((t) => t.instrumentKey === key && t.entryTime != null && t.entryTime >= from).map(({ instrumentKey: _, ...t }) => t);

/** `day` and the session before it, out of 5-minute candles; without the trade's own session there is nothing to show. */
export function twoSessions(bars: Bar[], day: string): PhoneBar[] {
  const upTo = bars.map((b) => ({ b, on: istDayOf(b.time * 1000) })).filter((x) => x.on <= day);
  const days = [...new Set(upTo.map((x) => x.on))].slice(-2);
  return days.at(-1) === day ? upTo.filter((x) => days.includes(x.on)).map((x) => slim(x.b)) : [];
}

/** 5-minute candles of `day` and the session before it, from Upstox: it has none once the contract has expired. */
export async function tradeBars(key: string, day: string, nowS: number, get: HistoryFetcher = quick): Promise<PhoneBar[]> {
  const open = Date.parse(`${day}T09:15:00+05:30`) / 1000;
  return twoSessions(await candles(key, 'minutes', 5, open - 5 * DAY, Math.min(nowS, open + 7 * 3600), 28, get, nowS), day);
}
