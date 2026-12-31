import type { AccountView, BookedTrade, TradeChartData } from '../../ar-trader/core.ts';
import type { FutureWatch } from './ar-live-view.ts';
import type { GammaLevel, GammaRegime } from './gamma-history.ts';
import type { Heartbeat } from '../../ar-trader/store.ts';

/**
 * The chart's view of the AR auto paper trader (ar-trader/, an always-on process for NSE futures): what
 * GET /api/chart/ar-auto returns. Types only and small helpers, so client components can import it.
 */
export interface ArAutoResponse {
  available: boolean;
  error?: string;
  /** 'live', or 'replay' while a replay is running and the live service is not. */
  account: string;
  /** The future this response is about ("NIFTY"): its heartbeat, open trade and resting order. */
  market: string;
  /** Every future the account has a heartbeat for. */
  markets: string[];
  heartbeat: Heartbeat | null;
  /** The heartbeat is fresh (the process is alive). */
  running: boolean;
  control: { enabled: boolean; lots: number; initial: number; updatedAt: number; live?: { name: string; appliedAt: number } | null };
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

/** The last price the trader saw of one market. */
export interface ArPrice {
  price: number;
  /** When it traded, unix ms. */
  at: number;
  /** The trader is running, so this is the price now; false = the last one before it stopped. */
  live: boolean;
}

/** GET /api/chart/ar-auto/prices, by market ("AXISBANK"). */
export interface ArPricesResponse {
  account: string;
  prices: Record<string, ArPrice>;
  /** What each future is waiting for right now; empty while the trader is not running. */
  watch: FutureWatch[];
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

/**
 * The future's underlying ("NIFTY", "RELIANCE") from a contract symbol ("NIFTY26DECFUT.NFO") or a chart symbol
 * ("NIFTY1!.NFO"): the trader runs one book per future, and trades, sessions and heartbeats carry it.
 */
export function marketOf(symbol: string): string {
  return symbol.toUpperCase().replace(/\.NFO$/, '').replace(/1!$/, '').replace(/\d{2}[A-Z]{3}FUT$/, '');
}

/** The chart symbol's future, when it is one the trader can trade (an NSE future, "RELIANCE1!.NFO"); else null. */
export function chartMarket(symbol: string): string | null {
  return /\.NFO$|1!$/i.test(symbol) ? marketOf(symbol) : null;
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
