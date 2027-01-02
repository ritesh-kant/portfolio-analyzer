import type { BookedTrade } from '../../ar-trader/core';
import { SOURCE_NAMES } from '../../components/tv/location-funnel';
import type { ArPrice } from '../../lib/tv/ar-auto';
import { levelWords } from '../../lib/tv/ar-live-view';
import { tradeLocation } from '../../lib/tv/ar-location';
import { type TradeMoney, openMoney } from '../../lib/tv/ar-money';
import { type PresetMarket, presetId } from '../../lib/tv/ar-presets';

/** How /ar-auto names what a booked trade carries. */

const OUTCOMES: Record<string, string> = { target: 'Target', stop: 'Stop', breakeven: 'Breakeven', trail: 'Trailing stop', after: 'Stop after the target', time: 'End of day' };
export const outcomeOf = (t: BookedTrade) =>
  t.status === 'open' ? 'Open' : t.status === 'working' ? 'Order waiting' : t.status === 'cancelled' ? 'Cancelled' : (OUTCOMES[t.outcome ?? ''] ?? 'Closed');

export const marketTypeOf = (t: BookedTrade): PresetMarket => (/_EQ\|/.test(t.instrumentKey ?? '') ? 'stocks' : 'futures');

/** Trades booked before 17 Dec 2026 do not say which preset took them. */
export const UNKNOWN = '?';
/** The chart's own settings (no preset was live). */
export const CHART = '';
/** The id its trades are grouped under: the preset's, `CHART` or `UNKNOWN`. */
export const groupOf = (t: BookedTrade) => (t.preset === undefined ? UNKNOWN : t.preset === null ? CHART : presetId(t.preset, marketTypeOf(t)));
export const presetName = (t: BookedTrade) => (t.preset === undefined ? 'preset not recorded' : (t.preset ?? 'the chart’s settings'));

/** Unix s: the fill, or the confirmation for an order that never filled. */
export const timeOf = (t: BookedTrade) => t.entryTime ?? t.confirmTime;
export const whenOf = (t: BookedTrade) =>
  new Date(timeOf(t) * 1000).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** An open trade at the last price: what closing it there would make. */
export interface Running {
  money: TradeMoney;
  price: ArPrice;
}
export function runningOf(t: BookedTrade, prices: Record<string, ArPrice>): Running | null {
  const price = prices[t.market];
  // a price from before the entry says nothing about the trade
  if (!price || price.at < timeOf(t) * 1000) return null;
  const money = openMoney(t, price.price);
  return money && { money, price };
}
/** "14:57" on the IST clock: when a price that is no longer live was seen. */
export const priceTime = (p: ArPrice) => new Date(p.at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** Whole money with its sign: "₹1,260", "−₹412" ('$' on the NQ account). */
export function cash(v: number, currency = '₹'): string {
  const n = Math.round(v);
  return `${n < 0 ? '−' : ''}${currency}${Math.abs(n).toLocaleString('en-IN')}`;
}

/** "1,221.10". */
export const px = (v: number | null | undefined) => (v == null ? '–' : v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
/** "31 Dec" from a session day ("2026-12-31"). */
export const dayText = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
/** "Thu 31 Dec". */
export const weekdayText = (day: string) => `${new Date(`${day}T12:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' })} ${dayText(day)}`;
/** "09:55" on the IST clock, from unix seconds. */
export const clockOf = (s: number) => new Date((s + 19_800) * 1000).toISOString().slice(11, 16);
/** "2 h 7 min". */
export const lasted = (ms: number) => {
  const m = Math.max(0, Math.round(ms / 60_000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};
export const sideOf = (t: Pick<BookedTrade, 'dir'>) => (t.dir === 'long' ? 'Long' : 'Short');
/** Where a trade was taken, in plain words; '' when it does not say. */
export const levelOf = (t: BookedTrade) => {
  const at = tradeLocation(t);
  return at ? levelWords(at.where) || SOURCE_NAMES[at.source] : '';
};
