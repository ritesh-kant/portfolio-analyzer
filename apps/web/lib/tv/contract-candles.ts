import type { SessionData } from '../../ar-trader/core';
import { bucketStart } from './futures-live.ts';
import type { Bar } from './types';

/**
 * An expired future's candles at any chart interval, from the last session the AR trader recorded on it: that session
 * was saved with the contract's 1-minute candles back to its listing, 60 days of 5-minute ones and the daily ones, all
 * from the exchange (ar-trader/history.ts), plus the last day's own minutes. Upstox drops a contract once it expires.
 * The last day's daily candle is made of its minutes, so its close and volume can be slightly off the official ones
 * (Upstox's daily candle has trades that are in no minute); every other candle is the exchange's.
 */
export interface ContractHistory {
  minutes: Bar[];
  fives: Bar[];
  daily: Bar[];
}

const DAY = 86_400;
const IST = 19_800;
/** Midnight IST of the day `time` is on. */
const dayStart = (time: number) => Math.floor((time + IST) / DAY) * DAY - IST;
/** Monday, midnight IST. 1970-01-01 was a Thursday. */
const weekStart = (time: number) => {
  const day = Math.floor((time + IST) / DAY);
  return (day - ((day + 3) % 7)) * DAY - IST;
};
const monthStart = (time: number) => {
  const d = new Date((time + IST) * 1000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000 - IST;
};

/** Candles put together into larger ones. `bars` oldest first. */
function grouped(bars: Bar[], startOf: (time: number) => number): Bar[] {
  const out: Bar[] = [];
  for (const b of bars) {
    const time = startOf(b.time);
    const last = out[out.length - 1];
    if (last?.time === time) {
      last.high = Math.max(last.high, b.high);
      last.low = Math.min(last.low, b.low);
      last.close = b.close;
      last.volume += b.volume;
    } else out.push({ ...b, time });
  }
  return out;
}

/** One series by time; a later argument wins where two have the same candle. */
function joined(...series: Bar[][]): Bar[] {
  const byTime = new Map<number, Bar>();
  for (const bars of series) for (const b of bars) byTime.set(b.time, b);
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

export function contractHistory(data: Pick<SessionData, 'bars1' | 'bars5' | 'daily' | 'minutes'>): ContractHistory {
  const minutes = joined(data.bars1, data.minutes);
  return {
    minutes,
    fives: joined(grouped(minutes, (t) => bucketStart(t, 300)), data.bars5),
    daily: joined(grouped(minutes, dayStart), data.daily),
  };
}

const INTRADAY: Record<string, number> = { '15m': 900, '30m': 1800, '60m': 3600, '1h': 3600 };

/** The contract's candles at a chart interval; null for one it cannot be drawn at. */
export function contractBars(h: ContractHistory, interval: string): Bar[] | null {
  if (interval === '1m') return h.minutes;
  if (interval === '5m') return h.fives;
  const secs = INTRADAY[interval];
  if (secs) return grouped(h.fives, (t) => bucketStart(t, secs));
  if (interval === '1d') return h.daily;
  if (interval === '1wk') return grouped(h.daily, weekStart);
  if (interval === '1mo') return grouped(h.daily, monthStart);
  return null;
}
