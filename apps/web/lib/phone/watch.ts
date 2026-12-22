import { OPEN_MIN, isNseTradingDay } from '../../ar-trader/calendar.ts';
import { type Alert, problemAlert } from '../../ar-trader/push-text.ts';
import type { Heartbeat } from '../../ar-trader/store.ts';
import { istDayOf, istMinuteOf } from './home.ts';

/**
 * Is the trader alive? Asked from outside AWS every few minutes (POST /api/phone/watch), because a trader
 * that never started, or died, cannot say so itself. Pure.
 */

export type WatchBeat = Pick<Heartbeat, '_id' | 'at' | 'status' | 'detail'>;

/** After this the strategy trades no more (it is flat at 15:15). */
const LAST_MIN = 15 * 60 + 15;
/** A restart needs about three minutes to load every future; only then is silence a problem. */
const SILENT_MS = 6 * 60_000;

/** What to alert, and the id that keeps it to once a day (`PushStore.once`); null = all well, or nothing should run. */
export function watchProblem(beats: WatchBeat[], nowMs: number): { id: string; alert: Alert } | null {
  const day = istDayOf(nowMs);
  const min = istMinuteOf(nowMs);
  if (!isNseTradingDay(day) || min < OPEN_MIN || min >= LAST_MIN) return null;
  const today = beats.filter((b) => (b._id === 'live' || b._id.startsWith('live:')) && istDayOf(b.at) === day);
  if (!today.length) {
    return { id: `not-started:${day}`, alert: problemAlert('Auto did not start', 'Nothing from the trader today. No trades will be taken.') };
  }
  // the exchange was closed after all: the trader noticed and stopped
  if (today.some((b) => b.status === 'holiday')) return null;
  const last = today.reduce((a, b) => (b.at > a.at ? b : a));
  const ended = last.status === 'stopped' || last.status === 'error';
  if (!ended && nowMs - last.at < SILENT_MS) return null;
  const since = new Date(last.at + 19_800_000).toISOString().slice(11, 16);
  return {
    id: `stopped:${day}`,
    alert: problemAlert('Auto is not running', ended && last.detail ? `Stopped at ${since}: ${last.detail}` : `Nothing from the trader since ${since}.`),
  };
}
