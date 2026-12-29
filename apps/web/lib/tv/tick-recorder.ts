/**
 * The chart's "Ticks" chip for NSE futures and NSE stocks: when recording makes sense and what the recorder's state
 * means. Shared by the record route and the chip (no Node imports here).
 */

import { isDeltaSymbol } from './delta-market.ts';
import { hhmmOf, MCX_OPEN_MIN, mcxCloseMinute } from './mcx-hours.ts';

/** Chart symbols whose live Upstox feed can be recorded: NSE futures (NIFTY1!.NFO, NIFTY26NOVFUT.NFO), NSE
 *  stocks (TCS.NS) and MCX futures (GOLDM1!.MCX). */
export const isTickRecordable = (symbol: string) =>
  /\.(NFO|MCX)$/i.test(symbol) || /1!$/.test(symbol) || /\.NS$/i.test(symbol);

/**
 * CME futures recorded from Yahoo's stream by `capture_yahoo_futures_ticks.py` (run by hand, not by the chip): the
 * front month under the root's key (`NQ=F` → `CME_FUT|NQ`). ⚠ Yahoo's CME data is 10 minutes late and has no bid/ask.
 */
export const YAHOO_TICK_ROOTS: Record<string, string> = { 'NQ=F': 'NQ' };

/** Chart symbols that can have recorded ticks on disk: the Upstox ones, the Yahoo-recorded CME futures and Delta's. */
export const hasTickFiles = (symbol: string) => isTickRecordable(symbol) || isDeltaSymbol(symbol) || symbol.toUpperCase() in YAHOO_TICK_ROOTS;

/** The shared recorder's list of instrument keys, in each day's folder (capture_ticks.py --watch). */
export const RECORDER_LIST = 'recorder.json';

const IST_MS = 19_800_000;
export const NSE_OPEN_MIN = 9 * 60 + 15;
/** The cash market's close: the chip calls a silent recorder "stalled" only before it. */
export const NSE_CLOSE_MIN = 15 * 60 + 30;
/** F&O trades after the cash close (to 15:40 until 4 Dec 2026, 15:45 since): record until the later close. */
export const RECORD_UNTIL_MIN = 15 * 60 + 45;
/** The recorder stops itself at this IST time. */
export const RECORD_UNTIL = '15:45';
/** No new line for this long while the market is open = the recorder is not getting data. */
export const STALE_MS = 60_000;

export interface NseClock {
  /** IST calendar day, YYYY-MM-DD: the recorder's folder name. */
  day: string;
  /** Minutes since IST midnight. */
  minute: number;
  weekday: boolean;
  /** 09:15–15:30 on a weekday (exchange holidays are not known here). */
  open: boolean;
  /** A recorder started now has something left to record today. */
  canRecord: boolean;
}

export function nseClock(nowMs: number): NseClock {
  const d = new Date(nowMs + IST_MS);
  const minute = d.getUTCHours() * 60 + d.getUTCMinutes();
  const dow = d.getUTCDay();
  const weekday = dow >= 1 && dow <= 5;
  return {
    day: d.toISOString().slice(0, 10),
    minute,
    weekday,
    open: weekday && minute >= NSE_OPEN_MIN && minute < NSE_CLOSE_MIN,
    canRecord: weekday && minute < RECORD_UNTIL_MIN,
  };
}

/** An MCX future's instrument key (MCX_FO|…). */
export const isMcxKey = (key: string | null | undefined) => !!key && key.startsWith('MCX_FO|');

/** The recorder's stop time for one instrument today: NSE's `RECORD_UNTIL`, or the MCX close (23:30 / 23:55). */
export const recordUntil = (mcx: boolean, day: string) => (mcx ? hhmmOf(mcxCloseMinute(day)) : RECORD_UNTIL);

/** The clock of the market an instrument trades on: NSE's, or MCX's 09:00 to 23:30/23:55 on weekdays. */
export function recordClock(nowMs: number, mcx: boolean): NseClock {
  const nse = nseClock(nowMs);
  if (!mcx) return nse;
  const close = mcxCloseMinute(nse.day);
  return {
    ...nse,
    open: nse.weekday && nse.minute >= MCX_OPEN_MIN && nse.minute < close,
    canRecord: nse.weekday && nse.minute < close,
  };
}

/** What the record route reports for one instrument. */
export interface TickRecordStatus {
  available: boolean;
  key: string | null;
  clock: NseClock;
  /** A recorder this app started is running and records this instrument. */
  running: boolean;
  /** Something (this app's recorder, or one started by hand) wrote a line in the last STALE_MS. */
  fresh: boolean;
  /** Feed updates recorded today, and the time of the last one (ms). */
  updatesToday: number;
  lastTickMs: number | null;
  /** The IST time (HH:MM) a recorder started for this instrument stops. */
  until: string;
  /** IST days with a recording of this instrument, oldest first. */
  days: string[];
  /** Tail of today's recorder log (errors show up here). */
  log: string;
}

export type ChipState = 'recording' | 'waiting' | 'stalled' | 'idle' | 'closed';

/**
 * recording: lines are arriving. waiting: recorder running, market not open yet. stalled: recorder running during
 * market hours but no line for a minute (expired token, feed down). idle: could record, nothing running.
 * closed: nothing left to record today.
 */
export function chipState(s: Pick<TickRecordStatus, 'running' | 'fresh' | 'clock'>): ChipState {
  if (s.fresh) return 'recording';
  if (s.running) return s.clock.open ? 'stalled' : 'waiting';
  return s.clock.canRecord ? 'idle' : 'closed';
}
