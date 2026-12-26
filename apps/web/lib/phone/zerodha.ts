import { isNseTradingDay } from '../../ar-trader/calendar.ts';
import type { LiveMode } from '../../ar-trader/broker/guards.ts';
import type { Alert } from '../../ar-trader/push-text.ts';
import { istDayOf, istMinuteOf } from './home.ts';

/** The phone's Zerodha screen: is there a login for today, and the 8:45 reminder. Pure; the rest is zerodha.server.ts. */

/** What Zerodha said when asked with the saved login: whose it is, that it is over, or nothing at all. */
export type LoginCheck = { account: string } | { problem: 'ended' | 'unreadable' | 'silent' };

export interface ZerodhaResponse {
  at: number;
  refreshMs: null;
  /** setup: the website has no Zerodha keys · out: log in · in: logged in until `until`. */
  state: 'setup' | 'out' | 'in';
  text: string;
  account: string | null;
  /** When Zerodha ends this login (the next 06:00 IST). */
  until: number | null;
  /** The real-order mode is `live`: the login matters now, and logging out here is refused. */
  real: boolean;
  remind: boolean;
}

const DAY_MS = 86_400_000;

export function buildZerodha(a: { configured: boolean; check: LoginCheck | null; expiry: number; mode: LiveMode; remind: boolean; nowMs: number }): ZerodhaResponse {
  const base = { at: a.nowMs, refreshMs: null, account: null, until: null, real: a.mode === 'live', remind: a.remind };
  if (!a.configured) return { ...base, state: 'setup', text: 'Not set up yet' };
  const c = a.check;
  if (!c) return { ...base, state: 'out', text: 'Not logged in today' };
  if ('account' in c) return { ...base, state: 'in', text: 'Logged in for today', account: c.account, until: a.expiry + DAY_MS };
  // no answer says nothing about the login: it stands
  if (c.problem === 'silent') return { ...base, state: 'in', text: 'Logged in, but Zerodha did not answer just now', until: a.expiry + DAY_MS };
  return { ...base, state: 'out', text: c.problem === 'ended' ? 'Zerodha ended this login. Log in again.' : 'The saved login cannot be read. Log in again.' };
}

/** The title is also how the app's service worker knows to open the Zerodha screen (public/m/sw.js). */
export const LOGIN_TITLE = 'Log in to Zerodha';

/** The reminder to send now, once a day; null = not the time. Asked at 08:45 by infrastructure/ar-trader-watch.yml. */
export function loginReminder(nowMs: number): { id: string; alert: Alert } | null {
  const day = istDayOf(nowMs), min = istMinuteOf(nowMs);
  if (!isNseTradingDay(day) || min < 8 * 60 + 40 || min >= 9 * 60 + 15) return null;
  return { id: `login:${day}`, alert: { kind: 'always', title: LOGIN_TITLE, body: 'Yesterday’s login has ended. Tap to log in for today.', ttl: 1800 } };
}

/** The one-time code in Zerodha's answer, when the answer is ours (`state` as set at the start) and says success. */
export function requestToken(q: URLSearchParams, state: string | undefined): string | null {
  if (!state || q.get('state') !== state || q.get('status') !== 'success') return null;
  const t = q.get('request_token') ?? '';
  return /^[A-Za-z0-9]{16,64}$/.test(t) ? t : null;
}
