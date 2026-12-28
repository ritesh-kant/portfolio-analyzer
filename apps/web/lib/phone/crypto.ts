import { ENDED } from '../../ar-trader/push-text.ts';
import { tradeLocation } from '../tv/ar-location.ts';
import type { ArStrategyCfg } from '../tv/ar-strategy.ts';
import { allDay, deltaByKey, deltaDay, deltaWindow } from '../tv/delta-market.ts';
import type { RecordedTrade } from '../tv/recorded-futures.ts';
import type { HomeResponse, HomeRow } from './home.ts';
import type { RunTrade } from './presets.ts';
import { locationTag } from './tag.ts';
import type { TradeView } from './trade.ts';
import { plainSteps } from './words.ts';

/**
 * Bitcoin, Ether and gold on the phone. Auto does not trade them: these are test trades, worked out by replaying what
 * was recorded with the newest saved crypto preset (`replays.server.ts`), and never added to the paper money. A day is
 * the strategy's own (`delta-market.ts`): it ends in the Indian night, so 1:00 still belongs to the evening before. Pure.
 */

/** A test trade with everything its own screen needs. */
export type TestTrade = RunTrade & { full: RecordedTrade };
export const isTestTrade = (t: RunTrade): t is TestTrade => t.full != null && deltaByKey(t.key) != null;

export type CryptoResponse = Pick<HomeResponse, 'at' | 'day' | 'refreshMs' | 'today' | 'recent' | 'month'> & {
  /** Said only when something is wrong. */
  auto: { text: string; tone: 'warn' } | null;
  /** In place of an amount on a day without trades. */
  title: string | null;
  sub: string;
  /** Replays still to be worked out: ask with ?run=1. */
  pending: number;
};

const MINUTE = 60;
const LIVE_EVERY = 5 * MINUTE;
/** The recorder writes every few seconds, and what it saves can arrive some minutes later. */
const SILENT_MS = 15 * 60_000;
const RECENT_DAYS = 5;

type Hours = Pick<ArStrategyCfg, 'windowStart' | 'windowEnd' | 'flatAt'>;
/**
 * A New York minute of the day on trading day `day`, unix seconds: from 18:00 it is the evening before. Each side is
 * counted from its own end of the session (the clocks change between them, in the night to a Sunday).
 */
const moment = (day: string, minute: number) => {
  const { open, close } = deltaWindow(day);
  return minute >= 18 * 60 ? open + (minute - 18 * 60) * MINUTE : close - (17 * 60 - minute) * MINUTE;
};
/** The preset's hours on that day. An end that is not after the start (or "never", past 24:00) is the end of the session. */
export const hoursOf = (day: string, c: Hours) => {
  const { close } = deltaWindow(day);
  const start = moment(day, c.windowStart);
  const until = (minute: number) => {
    const t = minute < 1440 ? moment(day, minute) : close;
    return t > start ? Math.min(t, close) : close;
  };
  return { start, end: until(c.windowEnd), flat: until(c.flatAt) };
};

/** How many minutes Indian time is ahead of New York on that day. */
export const istAhead = (day: string) => {
  const s = moment(day, 12 * 60);
  return Math.floor(((s + 19_800) % 86_400) / 60) - 12 * 60;
};

/** "8:00 pm", Indian time. */
export function clock12(unixS: number): string {
  const m = Math.floor(((unixS + 19_800) % 86_400) / 60), h = Math.floor(m / 60);
  return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

/**
 * Whether the running day is worth replaying again: every five minutes in its hours, and once more after the last exit.
 * `last` = when it was last replayed (ms).
 */
export function liveDue(day: string, c: Hours, last: number | undefined, nowMs: number): boolean {
  const { start, flat } = hoursOf(day, c), now = nowMs / 1000;
  if (now < start) return false;
  return (last ?? 0) / 1000 <= Math.min(now, flat + 3 * LIVE_EVERY) - LIVE_EVERY;
}

const symbolOf = (t: RunTrade) => deltaByKey(t.key)!.symbol;
export const testKey = (t: TestTrade) => `test:${symbolOf(t)}:${t.at}:${t.full.side}`;
export const isTestKey = (key: string) => /^test:[A-Z]{3,10}:\d{9,11}:(long|short)$/.test(key);

const textOf = (t: RecordedTrade) => `${t.side === 'long' ? 'Long' : 'Short'}, ${ENDED[t.outcome] ?? 'closed'}`;
const tagOf = (t: RecordedTrade) => locationTag({ source: t.source, location: t.location });
const sum = (xs: { net: number }[]) => xs.reduce((s, x) => s + x.net, 0);

export function buildCrypto(a: { trades: RunTrade[]; hours: Hours | null; recorderAt: number | null; pending: number; nowMs: number }): CryptoResponse {
  const { nowMs, hours, pending } = a, now = nowMs / 1000, day = deltaDay(now);
  const byDay = new Map<string, TestTrade[]>();
  for (const t of a.trades.filter(isTestTrade).sort((x, y) => y.day.localeCompare(x.day) || y.full.exit - x.full.exit)) byDay.set(t.day, [...(byDay.get(t.day) ?? []), t]);
  const today = byDay.get(day) ?? [];
  const month = [...byDay].filter(([d]) => d.slice(0, 7) === day.slice(0, 7)).map(([d, ts]) => ({ day: d, net: sum(ts), trades: ts.length }));

  const h = hours && hoursOf(day, hours);
  const over = !h || now >= h.flat;
  const [title, sub] = !hours
    ? ['No trades', 'Save a crypto preset on the website first']
    : today.length
      ? [null, `${today.length} test trade${today.length === 1 ? '' : 's'}`]
      : now < h!.start
        ? ['No trades', `Starts at ${clock12(h!.start)}`]
        : over
          ? ['No trades', allDay(hours) ? `Starts again at ${clock12(h!.flat + 60 * MINUTE)}` : 'Done for the night']
          : ['No trades yet', allDay(hours) ? 'Day and night' : `Until ${clock12(h!.end)}`];
  const silent = a.recorderAt != null && nowMs - a.recorderAt > SILENT_MS;
  return {
    at: nowMs,
    day,
    // before its hours and after them nothing changes; the day's own end is noticed the next time it is opened
    refreshMs: pending ? 1000 : h && now >= h.start && now < h.flat + 3 * LIVE_EVERY ? 60_000 : null,
    auto: silent ? { text: 'Not recording', tone: 'warn' } : null,
    title,
    sub,
    pending,
    today: { net: sum(today), closed: today.length },
    recent: [...byDay].slice(0, RECENT_DAYS).map(([d, ts]) => ({
      day: d,
      net: sum(ts),
      trades: ts.map((t): HomeRow => ({ key: testKey(t), name: deltaByKey(t.key)!.name, text: textOf(t.full), tag: tagOf(t.full), net: t.net })),
    })),
    month: { net: sum(month), trades: month.reduce((s, d) => s + d.trades, 0), days: month },
  };
}

/** One test trade in the shape of a paper trade's screen. Null when the replay kept no prices for it. */
export function buildTestTrade(t: TestTrade): (TradeView & { unit: '$' }) | null {
  const r = t.full;
  if (r.entryPrice == null || r.exitPrice == null || r.stop == null || r.target == null) return null;
  const risked = Math.abs(r.entryPrice - r.stop), room = risked > 0 ? Math.abs(r.target - r.entryPrice) / risked : 0;
  const where = r.source === 'fib' ? `the ${r.side === 'long' ? 'discount' : 'premium'} zone` : (tradeLocation(r)?.where ?? '');
  const at = plainSteps({ location: { state: 'pass', text: `price reached ${where}` }, confirmation: { state: 'pass', text: '' } }, r.side);
  const trend = r.against ? plainSteps({ environment: { state: 'pass', text: `${r.against}: against the trend` } })[0]!.text : 'The market suited a trade';
  const step = (name: string, text: string) => ({ name, state: 'done' as const, text });
  return {
    key: testKey(t),
    day: t.day,
    name: deltaByKey(t.key)!.name,
    text: textOf(r),
    tag: tagOf(r),
    dir: r.side,
    net: r.net,
    charges: r.cost ?? null,
    open: null,
    entry: r.entryPrice,
    entryTime: r.entry,
    entryAt: r.entry * 1000,
    exit: r.exitPrice,
    exitTime: r.exit,
    exitAt: r.exit * 1000,
    stop: r.stop,
    target: r.target,
    risk: risked * (r.qty ?? 0),
    steps: [
      step('Environment', trend),
      step('Location', at[0]!.text.replace(' is ', ' was ')),
      step('Path', `Room for ${Math.round(room * 10) / 10} times the risk`),
      step('Confirmation', at[1]!.text),
    ],
    unit: '$',
  };
}
