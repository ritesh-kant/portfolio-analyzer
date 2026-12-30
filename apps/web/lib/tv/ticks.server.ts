import path from 'node:path';
import { futureBySymbol, instrumentKey } from '../broker/upstox-instruments';
import { deltaBySymbol } from './delta-market';
import { expiredContract } from './recorded-contracts.server';
import { YAHOO_TICK_ROOTS } from './tick-recorder';

/**
 * Where `apps/signal-engine/scripts/capture_ticks.py` writes the feed (`data/ticks/<IST day>/<key>.jsonl`) and how
 * a chart symbol maps to its file. The web app runs from apps/web. Local only: nothing of this exists on Vercel.
 */
export const ENGINE_DIR = path.resolve(process.cwd(), '../signal-engine');
export const TICKS_DIR = process.env.TICKS_DIR ?? path.join(ENGINE_DIR, 'data/ticks');
export const TICK_RECORDER = path.join(ENGINE_DIR, 'scripts/capture_ticks.py');
export const ENGINE_PYTHON = process.env.TICK_RECORDER_PYTHON ?? path.join(ENGINE_DIR, '.venv/bin/python');
export const DAY_DIR = /^\d{4}-\d{2}-\d{2}$/;

/** Upstox instrument keys look like NSE_EQ|INE002A01018 or NSE_FO|61471. */
export const INSTRUMENT_KEY = /^[A-Z_]{3,10}\|[A-Za-z0-9_-]{1,32}$/;

/** A chart symbol's instrument key, for reading its recorded ticks: `liveTickKey`, or an expired contract's (TCS26DECFUT.NFO). */
export async function resolveTickKey(symbol: string, explicit?: string | null): Promise<string | undefined> {
  if (explicit && INSTRUMENT_KEY.test(explicit)) return explicit;
  return (await liveTickKey(symbol)) ?? (await expiredContract(symbol))?.contract.key;
}

/** NSE stock (RELIANCE.NS) or NSE future (NIFTY1!.NFO, NIFTY26NOVFUT.NFO) → Upstox instrument key; NQ=F → CME_FUT|NQ. Only what still trades. */
export async function liveTickKey(symbol: string): Promise<string | undefined> {
  const s = symbol.toUpperCase();
  // CME futures recorded from Yahoo (capture_yahoo_futures_ticks.py): the front month under its root
  if (YAHOO_TICK_ROOTS[s]) return `CME_FUT|${YAHOO_TICK_ROOTS[s]}`;
  // Delta's contracts (capture_delta_ticks.py)
  const delta = deltaBySymbol(s);
  if (delta) return delta.key;
  if (s.endsWith('.NS')) return instrumentKey(s.slice(0, -3));
  if (s.endsWith('.NFO') || s.endsWith('.MCX') || s.endsWith('1!')) return (await futureBySymbol(s))?.key;
  return undefined;
}

export const tickFileName = (key: string) => `${key.replace('|', '_')}.jsonl`;
