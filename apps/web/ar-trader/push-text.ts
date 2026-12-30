import { tradeMoney } from '../lib/tv/ar-money.ts';
import type { RecordedTrade } from '../lib/tv/recorded-futures.ts';
import type { BookEvent, BookedTrade } from './core.ts';

/** What the phone's push alerts say, and which switch each belongs to. Pure; `push.ts` sends them. */

/** The switches on the phone's Alerts screen. */
export interface AlertPrefs {
  started: boolean;
  closed: boolean;
  day: boolean;
  /** A trade opened, and its stop moved to breakeven. */
  opened: boolean;
  /** A test trade in Bitcoin, Ether or gold closed (crypto-alerts.ts). */
  crypto: boolean;
}
export const DEFAULT_PREFS: AlertPrefs = { started: true, closed: true, day: true, opened: false, crypto: true };

export interface Alert {
  /** The switch it needs; 'always' = no switch (a problem, a real order). */
  kind: keyof AlertPrefs | 'always';
  title: string;
  body: string;
  /** How long the push service keeps it for a phone that is off (seconds). */
  ttl: number;
  /** The part of the app a tap opens; the futures otherwise. */
  open?: 'crypto';
}

const HOUR = 3600;
export const inr = (v: number) => {
  const n = Math.round(v);
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}₹${Math.abs(n).toLocaleString('en-IN')}`;
};
const px = (v: number) => v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Unix seconds as IST HH:MM. */
const hhmm = (s: number) => new Date((s + 19_800) * 1000).toISOString().slice(11, 16);
const many = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** How a trade ended, in words. */
export const ENDED: Record<string, string> = {
  target: 'target hit',
  stop: 'stopped out',
  trail: 'trailing stop',
  breakeven: 'closed at breakeven',
  after: 'stopped after the target',
  time: 'closed at end of day',
};

/** One booked event, or null when the phone says nothing about it (orders, cancels, every trailing move). */
export function tradeAlert(t: BookedTrade, e: BookEvent): Alert | null {
  if (e.kind === 'exit') {
    const m = tradeMoney(t);
    const net = m?.net ?? t.pnl ?? 0;
    const how = ENDED[t.outcome ?? ''] ?? 'closed';
    const when = t.entryTime != null && t.exitTime != null ? `, ${hhmm(t.entryTime)} to ${hhmm(t.exitTime)}` : '';
    return {
      kind: 'closed',
      title: `${t.market} ${t.dir} ${net > 0 ? 'won' : 'lost'} ${inr(net)}`,
      body: `${how[0]!.toUpperCase()}${how.slice(1)}${when}. ${m ? 'After' : 'Before'} charges.`,
      ttl: 12 * HOUR,
    };
  }
  if (e.kind === 'fill' && t.entry != null) {
    return { kind: 'opened', title: `${t.market} ${t.dir} opened at ${px(t.entry)}`, body: `Stop ${px(t.stop)}, target ${px(t.target)}.`, ttl: HOUR };
  }
  if (e.kind === 'stop' && /breakeven/.test(e.text)) {
    return { kind: 'opened', title: `${t.market} ${t.dir}: stop at breakeven`, body: `Stop moved to ${px(e.price ?? t.stopNow)}.`, ttl: HOUR };
  }
  return null;
}

/** A test trade that closed, in Bitcoin, Ether or gold. */
export function testTradeAlert(market: string, t: RecordedTrade): Alert {
  const how = ENDED[t.outcome] ?? 'closed';
  return {
    kind: 'crypto',
    title: `${market} ${t.side} ${t.net > 0 ? 'won' : 'lost'} ${inr(t.net)}`,
    body: `${how[0]!.toUpperCase()}${how.slice(1)}, ${hhmm(t.entry)} to ${hhmm(t.exit)}. Test trade, after charges.`,
    ttl: 12 * HOUR,
    open: 'crypto',
  };
}

export function startedAlert(futures: number, on: boolean): Alert {
  return {
    kind: 'started',
    title: on ? 'Auto started' : 'Auto started, switched off',
    body: on ? `Watching ${many(futures, 'future')} on paper.` : 'It is recording, but will not trade.',
    ttl: 2 * HOUR,
  };
}

export function dayAlert(trades: BookedTrade[]): Alert {
  const nets = trades.filter((t) => t.status === 'closed').flatMap((t) => tradeMoney(t)?.net ?? []);
  if (!nets.length) return { kind: 'day', title: 'No trades today', body: 'The session is over.', ttl: 12 * HOUR };
  const won = nets.filter((n) => n > 0).length;
  return {
    kind: 'day',
    title: `Today: ${inr(nets.reduce((s, n) => s + n, 0))}`,
    body: `${many(nets.length, 'trade')}: ${won} won, ${nets.length - won} lost. After charges.`,
    ttl: 12 * HOUR,
  };
}

export const problemAlert = (title: string, detail: string): Alert => ({ kind: 'always', title, body: detail.slice(0, 200), ttl: 6 * HOUR });
