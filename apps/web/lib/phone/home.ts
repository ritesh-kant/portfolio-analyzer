import type { BookedTrade } from '../../ar-trader/core.ts';
import { CLOSE_MIN, OPEN_MIN, isNseTradingDay } from '../../ar-trader/calendar.ts';
import { ENDED } from '../../ar-trader/push-text.ts';
import type { Heartbeat } from '../../ar-trader/store.ts';
import { AR_AUTO_STALE_MS } from '../tv/ar-auto.ts';
import { STEPS } from '../tv/ar-strategy.ts';
import type { Located } from '../tv/ar-location.ts';
import { tradeMoney } from '../tv/ar-money.ts';
import { type PhoneTag, locationTag } from './tag.ts';

/**
 * What the phone app's Trades screen shows (GET /api/phone/home), worked out here so the screen itself
 * (public/m/index.html) only draws. Pure: `buildHome` takes the rows and the clock.
 */

export type HomeTrade = Pick<
  BookedTrade,
  | 'key' | 'day' | 'market' | 'dir' | 'status' | 'qty' | 'entry' | 'exit' | 'pnl' | 'outcome' | 'stop' | 'stopNow'
  | 'target' | 'entryTime' | 'exitTime' | 'confirmTime' | 'preset' | 'pointValue' | 'currency'
> &
  Located;
export type HomeBeat = Pick<Heartbeat, '_id' | 'at' | 'status' | 'lastPrice' | 'checklist'>;

/** The fields to ask Mongo for: without this a month of trades is ~20× larger. */
export const HOME_TRADE_FIELDS: Record<Exclude<keyof HomeTrade, 'checklist'> | 'checklist.location.detail' | 'checklist.location.lines', 1> = {
  key: 1, day: 1, market: 1, dir: 1, status: 1, qty: 1, entry: 1, exit: 1, pnl: 1, outcome: 1, stop: 1, stopNow: 1,
  target: 1, entryTime: 1, exitTime: 1, confirmTime: 1, preset: 1, pointValue: 1, currency: 1,
  // where it was taken; the checklist names it for trades booked before the first two were kept
  source: 1, location: 1, 'checklist.location.detail': 1, 'checklist.location.lines': 1,
};

export interface HomeRow {
  key: string;
  name: string;
  text: string;
  tag: PhoneTag | null;
  net: number;
}
export interface HomeOpen {
  key: string;
  name: string;
  text: string;
  tag: PhoneTag | null;
  /** ₹ before charges at `price`; null before the first tick. */
  pnl: number | null;
  price: number | null;
  stop: number;
  target: number;
  /** Where the price and the entry sit between the stop (0) and the target (1). */
  at: number | null;
  entryAt: number;
}
export interface HomeResponse {
  /** When this was worked out (ms) and the IST day it calls today. */
  at: number;
  day: string;
  /** Ask again after this long while the screen is visible; null = nothing will change until the next session. */
  refreshMs: number | null;
  auto: { text: string; tone: 'on' | 'off' | 'warn' };
  today: { net: number; closed: number };
  open: HomeOpen[];
  /** The future with the most steps done, on a day without a trade. */
  closest: { name: string; done: number; of: number } | null;
  /** The latest days with closed trades, today first. */
  recent: { day: string; net: number; trades: HomeRow[] }[];
  month: { net: number; trades: number; days: { day: string; net: number; trades: number }[] };
}

const IST_S = 19_800;
/** The trader's process starts at 09:05 IST. */
const START_MIN = 9 * 60 + 5;
const RECENT_DAYS = 5;

export const istDayOf = (ms: number) => new Date(ms + IST_S * 1000).toISOString().slice(0, 10);
export const istMinuteOf = (ms: number) => Math.floor(((ms / 1000 + IST_S) % 86_400) / 60);

/** The first day to load: the month so far, and always the last two weeks (early in a month, for the recent days). */
export function homeSince(nowMs: number): string {
  const month = `${istDayOf(nowMs).slice(0, 7)}-01`;
  const recent = istDayOf(nowMs - 14 * 86_400_000);
  return month < recent ? month : recent;
}

const side = (t: HomeTrade) => (t.dir === 'long' ? 'Long' : 'Short');
const clamp = (v: number) => Math.min(1, Math.max(0, v));
/** Steps passed in a row from the first; a warning lets a trade through, so it counts. */
export const stepsDone = (b: Pick<HomeBeat, 'checklist'>) => {
  const n = STEPS.findIndex(({ key }) => !['pass', 'warn'].includes(b.checklist?.[key]?.state ?? 'wait'));
  return n < 0 ? STEPS.length : n;
};

export function autoState(enabled: boolean, beats: Pick<HomeBeat, '_id' | 'at' | 'status'>[], nowMs: number, day: string): HomeResponse['auto'] {
  if (!enabled) return { text: 'Auto is off', tone: 'off' };
  const min = istMinuteOf(nowMs);
  if (beats.some((b) => nowMs - b.at < AR_AUTO_STALE_MS && b.status !== 'error' && b.status !== 'holiday')) return { text: 'Auto is on', tone: 'on' };
  const process = beats.find((b) => b._id === 'live');
  const holiday = process?.status === 'holiday' && istDayOf(process.at) === day;
  if (isNseTradingDay(day) && !holiday && min >= OPEN_MIN && min < CLOSE_MIN) return { text: 'Auto is not running', tone: 'warn' };
  return { text: 'Market closed', tone: 'off' };
}

/** How soon a screen should ask again: often with a trade open, never once the session is over. */
export function refreshOf(nowMs: number, open: boolean): number | null {
  const min = istMinuteOf(nowMs);
  if (!isNseTradingDay(istDayOf(nowMs)) || min >= CLOSE_MIN) return null;
  return min < START_MIN ? 60_000 : open ? 5_000 : 30_000;
}

export function buildHome(a: { trades: HomeTrade[]; beats: HomeBeat[]; enabled: boolean; nowMs: number }): HomeResponse {
  const { nowMs, beats } = a;
  const day = istDayOf(nowMs);

  const open = a.trades
    .filter((t) => t.status === 'open' && t.entry != null)
    .sort((x, y) => (y.entryTime ?? 0) - (x.entryTime ?? 0))
    .map((t): HomeOpen => {
      const entry = t.entry!;
      const price = beats.find((b) => b._id === `live:${t.market}`)?.lastPrice ?? null;
      const span = t.target - t.stopNow;
      const along = (p: number) => (span === 0 ? 0 : clamp((p - t.stopNow) / span));
      return {
        key: t.key,
        name: t.market,
        text: `Open ${t.dir}, before charges`,
        tag: locationTag(t),
        pnl: price == null ? null : (price - entry) * (t.dir === 'long' ? 1 : -1) * t.qty * (t.pointValue ?? 1),
        price,
        stop: t.stopNow,
        target: t.target,
        at: price == null ? null : along(price),
        entryAt: along(entry),
      };
    });

  const closed = a.trades
    .map((t) => ({ t, net: tradeMoney(t)?.net }))
    .filter((x): x is { t: HomeTrade; net: number } => x.net != null)
    .sort((x, y) => y.t.day.localeCompare(x.t.day) || (y.t.exitTime ?? 0) - (x.t.exitTime ?? 0));
  const byDay = new Map<string, typeof closed>();
  for (const x of closed) byDay.set(x.t.day, [...(byDay.get(x.t.day) ?? []), x]);
  const sum = (xs: { net: number }[]) => xs.reduce((s, x) => s + x.net, 0);

  const days = [...byDay].map(([d, xs]) => ({ day: d, net: sum(xs), trades: xs.length })).filter((d) => d.day.slice(0, 7) === day.slice(0, 7));
  const today = byDay.get(day) ?? [];
  const auto = autoState(a.enabled, beats, nowMs, day);

  const waiting = beats
    .filter((b) => b._id.startsWith('live:') && nowMs - b.at < AR_AUTO_STALE_MS && b.checklist)
    .map((b) => ({ name: b._id.slice(5), done: stepsDone(b), of: STEPS.length }))
    .sort((x, y) => y.done - x.done || x.name.localeCompare(y.name))[0];

  return {
    at: nowMs,
    day,
    refreshMs: refreshOf(nowMs, open.length > 0),
    auto,
    today: { net: sum(today), closed: today.length },
    open,
    closest: auto.tone === 'on' && !open.length && !today.length && waiting && waiting.done > 0 ? waiting : null,
    recent: [...byDay].slice(0, RECENT_DAYS).map(([d, xs]) => ({
      day: d,
      net: sum(xs),
      trades: xs.map(({ t, net }) => {
        // two presets can take the same trade: only then does the row need the preset's name
        const twin = xs.some((o) => o.t !== t && o.t.market === t.market && o.t.dir === t.dir && o.t.preset !== t.preset);
        return { key: t.key, name: t.market, text: `${side(t)}, ${ENDED[t.outcome ?? ''] ?? 'closed'}${twin && t.preset ? ` · ${t.preset}` : ''}`, tag: locationTag(t), net };
      }),
    })),
    month: { net: sum(days), trades: days.reduce((s, d) => s + d.trades, 0), days },
  };
}
