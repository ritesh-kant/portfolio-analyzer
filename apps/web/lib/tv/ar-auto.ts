import type { AccountView, BookedTrade, TradeChartData } from '../../ar-trader/core.ts';
import type { GammaLevel, GammaRegime } from './gamma-history.ts';
import type { Heartbeat } from '../../ar-trader/store.ts';

/**
 * The chart's view of the AR auto paper trader (ar-trader/, an always-on process for NIFTY futures): what
 * GET /api/chart/ar-auto returns. Types only and small helpers, so client components can import it.
 */
export interface ArAutoResponse {
  available: boolean;
  error?: string;
  /** 'live', or 'replay' while a replay is running and the live service is not. */
  account: string;
  heartbeat: Heartbeat | null;
  /** The heartbeat is fresh (the process is alive). */
  running: boolean;
  control: { enabled: boolean; lots: number; initial: number; updatedAt: number };
  /** Newest last, at most 100. */
  trades: BookedTrade[];
  view: AccountView | null;
}

/** GET /api/chart/ar-auto/trades: every trade of one account (the /ar-auto review page). */
export interface ArTradesResponse {
  accounts: string[];
  account: string;
  trades: BookedTrade[];
}

/** GET /api/chart/ar-auto/trade-chart: one trade's review chart, rebuilt from its recorded session. */
export interface ArTradeChartResponse {
  trade: BookedTrade;
  chart: TradeChartData;
  /** Gamma levels as known at the confirmation candle's close (chart prices), or null without a snapshot. */
  gamma: {
    asOf: number;
    levels: GammaLevel[];
    regime: GammaRegime;
    basis: 'flip' | 'net';
    flip: number | null;
    /** Minutes between the snapshot's read and the confirmation candle's close. */
    ageMin: number;
    /** The strategy's freshness limit for levels (`gammaFresh`), and whether this snapshot was within it. */
    freshMin: number;
    used: boolean;
  } | null;
  /** When the session's snapshots were read (unix s), for the chart's markers. */
  gammaReads: number[];
}

/** A heartbeat older than this means the process is not running. */
export const AR_AUTO_STALE_MS = 20_000;

export const AR_AUTO_POLL_MS = 3000;

const IST_MS = 19_800_000;
/** "13:20:41" on the IST clock. */
export const istClock = (ms: number) => new Date(ms + IST_MS).toISOString().slice(11, 19);

/** The panel's status line: "running · last tick 13:20:41 · 1 open trade". */
export function arAutoStatusLine(r: ArAutoResponse | null, nowMs: number): { text: string; tone: 'ok' | 'warn' | 'off' } {
  if (!r) return { text: 'loading…', tone: 'off' };
  if (!r.available) return { text: r.error ?? 'unavailable', tone: 'warn' };
  const hb = r.heartbeat;
  if (!hb) return { text: 'never ran', tone: 'off' };
  const replay = hb.mode === 'replay' ? 'replay · ' : '';
  if (!r.running) {
    const when = hb.at ? `${new Date(hb.at + IST_MS).toISOString().slice(5, 10)} ${istClock(hb.at)}` : '—';
    const why = hb.status === 'holiday' || hb.status === 'error' || hb.status === 'stopped' ? `${hb.status}: ${hb.detail}` : 'not running';
    return { text: `${replay}${why} (last seen ${when} IST)`, tone: hb.status === 'error' ? 'warn' : 'off' };
  }
  const parts = [`${replay}${hb.status}`];
  parts.push(hb.lastTickMs ? `last tick ${istClock(hb.lastTickMs)}` : 'no tick yet');
  const open = hb.openTrades;
  const working = hb.working;
  parts.push(open ? `${open} open trade${open > 1 ? 's' : ''}` : working ? `${working} order waiting` : 'flat');
  if (hb.feed && !/^open|replay/.test(hb.feed)) parts.push(`feed ${hb.feed}`);
  void nowMs;
  return { text: parts.join(' · '), tone: hb.status === 'running' || hb.status === 'waiting' ? 'ok' : 'warn' };
}
