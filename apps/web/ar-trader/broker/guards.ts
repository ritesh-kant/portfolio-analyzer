import { createHash } from 'node:crypto';
import type { ArStrategyCfg } from '../../lib/tv/ar-strategy.ts';
import { roundTripCost } from '../../lib/tv/strategy-tester.ts';
import { DEFAULT_LIMITS, type LiveLimits } from './limits.ts';

/** The rules that decide whether a paper entry may become a real order. Pure: no clock, no I/O. */

export type LiveMode = 'off' | 'shadow' | 'live';

export interface LiveControl {
  mode: LiveMode;
  /** Permission for ONE day, for the settings that were running when it was given. */
  armed: { day: string; cfgHash: string; preset: string | null; at: number } | null;
  /** Close everything, open nothing. Only arming again clears it. */
  kill: { at: number; by: string; why: string } | null;
  /** Open nothing; open positions stay managed. Set by the executor when something does not add up. */
  halt: { at: number; why: string } | null;
  limits: LiveLimits;
}

export const DEFAULT_LIVE: LiveControl = { mode: 'off', armed: null, kill: null, halt: null, limits: DEFAULT_LIMITS };

/** A fingerprint of the resolved settings, whatever order their keys are in. */
export function cfgHash(cfg: ArStrategyCfg): string {
  const sorted = Object.fromEntries(Object.entries(cfg).sort(([a], [b]) => (a < b ? -1 : 1)));
  return createHash('sha256').update(JSON.stringify(sorted)).digest('hex').slice(0, 12);
}

export const charges = (dir: 'long' | 'short', entry: number, exit: number, qty: number): number =>
  roundTripCost({ instrument: 'NSEFUT', contracts: 1, commission: null, slipTicks: 0, lot: qty }, dir, entry, exit).total;

export interface DayState {
  trades: number;
  /** Positions + working entries now. */
  open: number;
  /** ₹ after charges, realized + open. */
  net: number;
  lossesRow: number;
}

export interface EntryAsk {
  day: string;
  minute: number;
  market: string;
  dir: 'long' | 'short';
  /** The paper trade's entry, stop and target. */
  entry: number;
  stop: number;
  target: number;
  qty: number;
  cfgHash: string;
  /** Seconds since the last quote; null = none seen. */
  quoteAge: number | null;
  /** The price an order sent now would get; null = a resting order (no price needed). */
  far: number | null;
  ltp: number | null;
}

/** Why this day may not open anything (null = it may). */
export function dayBlock(c: LiveControl, day: string, d: DayState): string | null {
  const l = c.limits;
  if (c.mode === 'off') return 'live trading is off';
  if (c.kill) return `kill switch: ${c.kill.why}`;
  if (c.halt) return `halted: ${c.halt.why}`;
  if (!c.armed || c.armed.day !== day) return 'not armed for today';
  if (d.net <= -l.maxLossDay) return `day loss limit ₹${l.maxLossDay} reached`;
  if (d.lossesRow >= l.maxLossesRow) return `${d.lossesRow} losses in a row`;
  if (d.trades >= l.maxTradesDay) return `${d.trades} trades today (limit ${l.maxTradesDay})`;
  return null;
}

/** Why this entry may not be sent (null = it may). */
export function entryBlock(c: LiveControl, d: DayState, a: EntryAsk): string | null {
  const l = c.limits;
  const day = dayBlock(c, a.day, d);
  if (day) return day;
  if (c.armed!.cfgHash !== a.cfgHash) return 'the strategy settings changed after arming';
  if (!l.markets.includes(a.market)) return `${a.market} is not on the live list`;
  if (d.open >= l.maxOpen) return `${d.open} position(s) already open (limit ${l.maxOpen})`;
  if (a.minute >= l.lastEntry) return 'too late in the day for a new entry';
  if (a.quoteAge == null || a.quoteAge > l.staleQuote) return `the last quote is ${a.quoteAge == null ? 'missing' : `${Math.round(a.quoteAge)} s old`}`;
  const long = a.dir === 'long';
  const risk = long ? a.entry - a.stop : a.stop - a.entry;
  if (!(risk > 0) || !(a.qty > 0)) return 'the stop is not on the losing side of the entry';
  if (!(long ? a.target > a.entry : a.target < a.entry)) return 'the target is not on the winning side of the entry';
  const px = a.far ?? a.entry;
  const total = (risk + Math.max(0, long ? px - a.entry : a.entry - px)) * a.qty + charges(a.dir, a.entry, a.stop, a.qty);
  if (total > l.maxRiskTrade) return `risk ₹${Math.round(total)} with charges is over ₹${l.maxRiskTrade}`;
  if (a.ltp != null && (long ? a.ltp <= a.stop : a.ltp >= a.stop)) return 'price is already past the stop';
  if (a.far != null && (long ? a.far - a.entry : a.entry - a.far) > l.maxSlipR * risk) return `price ran away: ${a.far} against ${a.entry} on paper`;
  return null;
}
