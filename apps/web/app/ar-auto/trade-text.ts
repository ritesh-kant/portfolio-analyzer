import type { BookedTrade } from '../../ar-trader/core';
import type { ArPrice } from '../../lib/tv/ar-auto';
import { type TradeMoney, openMoney } from '../../lib/tv/ar-money';
import { type PresetMarket, presetId } from '../../lib/tv/ar-presets';

/** How /ar-auto names what a booked trade carries. */

const OUTCOMES: Record<string, string> = { target: 'Target', stop: 'Stop', breakeven: 'Breakeven', trail: 'Trailing stop', time: 'End of day' };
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
