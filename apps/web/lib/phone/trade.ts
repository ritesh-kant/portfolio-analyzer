import type { BookedTrade } from '../../ar-trader/core.ts';
import { ENDED } from '../../ar-trader/push-text.ts';
import { tradeMoney } from '../tv/ar-money.ts';
import { type PhoneTag, locationTag } from './tag.ts';
import { type PlainStep, plainSteps } from './words.ts';

/** One trade on the phone (GET /api/phone/trade). Pure. */

export type TradeDoc = Pick<
  BookedTrade,
  | 'key' | 'day' | 'market' | 'dir' | 'status' | 'qty' | 'entry' | 'exit' | 'pnl' | 'outcome' | 'stop' | 'stopNow' | 'target'
  | 'entryTime' | 'exitTime' | 'liveFillAt' | 'liveExitAt' | 'confirmTime' | 'checklist' | 'instrumentKey' | 'pointValue' | 'currency' | 'preset'
  | 'source' | 'location'
>;
export const TRADE_FIELDS: Record<keyof TradeDoc, 1> = {
  key: 1, day: 1, market: 1, dir: 1, status: 1, qty: 1, entry: 1, exit: 1, pnl: 1, outcome: 1, stop: 1, stopNow: 1, target: 1,
  entryTime: 1, exitTime: 1, liveFillAt: 1, liveExitAt: 1, confirmTime: 1, checklist: 1, instrumentKey: 1, pointValue: 1, currency: 1, preset: 1,
  source: 1, location: 1,
};

export interface TradeView {
  key: string;
  day: string;
  name: string;
  text: string;
  /** Where it was taken. */
  tag: PhoneTag | null;
  dir: 'long' | 'short';
  /** ₹ after charges; null while it is open. */
  net: number | null;
  charges: number | null;
  /** ₹ before charges at the last price, while it is open. */
  open: number | null;
  entry: number;
  /** The candle it filled on (unix s); `entryAt` is when the trader saw the fill (ms), as the alerts say. */
  entryTime: number;
  entryAt: number;
  exit: number | null;
  exitTime: number | null;
  exitAt: number | null;
  stop: number;
  target: number;
  /** ₹ lost if the first stop is hit, before charges. */
  risk: number;
  steps: PlainStep[];
}
/** [time (unix s), open, high, low, close] */
export type PhoneBar = [number, number, number, number, number];
export interface TradeResponse extends TradeView {
  at: number;
  refreshMs: number | null;
  /** 5-minute candles of the trade's session and the one before; empty when they are no longer to be had. */
  bars: PhoneBar[];
}

export function buildTrade(t: TradeDoc, price: number | null = null): TradeView | null {
  if (t.entry == null || t.entryTime == null) return null;
  const m = tradeMoney(t);
  const side = t.dir === 'long' ? 'Long' : 'Short';
  return {
    key: t.key,
    day: t.day,
    name: t.market,
    text: `${side}, ${t.status === 'closed' ? (ENDED[t.outcome ?? ''] ?? 'closed') : 'still open'}`,
    tag: locationTag(t),
    dir: t.dir,
    net: m?.net ?? null,
    charges: m?.charges.total ?? null,
    open: t.status === 'open' && price != null ? (price - t.entry) * (t.dir === 'long' ? 1 : -1) * t.qty * (t.pointValue ?? 1) : null,
    entry: t.entry,
    entryTime: t.entryTime,
    entryAt: t.liveFillAt ?? t.entryTime * 1000,
    exit: t.exit,
    exitTime: t.exitTime,
    exitAt: t.exitTime == null ? null : (t.liveExitAt ?? t.exitTime * 1000),
    stop: t.status === 'open' ? t.stopNow : t.stop,
    target: t.target,
    risk: Math.abs(t.entry - t.stop) * t.qty * (t.pointValue ?? 1),
    steps: plainSteps(t.checklist, t.dir).map((s) => ({ ...s, text: s.text.replace(' is ', ' was ') })),
  };
}
