export interface Recorded {
  /** The day being written; null until its first trade since the recorder started. */
  day: string | null;
  trades: number;
  lastTrade: number | null;
  /** Seconds between a trade and its arrival, the median of the last ones. */
  delay?: number | null;
}

type Feeds = Pick<DeltaRecorderStatus, 'connected' | 'tokensConnected' | 'yahooConnected' | 'markets' | 'stocks'>;

/** The recording server's last report, sent with its files every five minutes (upload_delta_ticks.py). */
export interface DeltaServerStatus extends Partial<Feeds> {
  /** When it was sent, and when the recorder last wrote it (ms). */
  savedAt: number;
  at?: number;
  /** Files that could not be saved at that run. */
  errors?: string[];
}

/** Reports come every five minutes: later than this one is missing. */
export const SERVER_LATE_MS = 12 * 60_000;

/** What is wrong with the recording server, in a few words; null when it is recording and saving. */
export function serverProblem(s: DeltaServerStatus, now = Date.now()): string | null {
  if (now - s.savedAt > SERVER_LATE_MS) return 'The recording server has gone quiet';
  if (s.savedAt - (s.at ?? 0) > 60_000) return 'The recorder on the server has stopped';
  if (!s.connected) return 'The server is connecting to Delta again';
  if (s.errors?.length) return 'The server could not save some files; it will try again';
  return null;
}

/** What the Delta recorder is doing, as `/api/chart/ticks/delta` answers. */
export interface DeltaRecorderStatus {
  /** False where the recorder cannot run (the deployed site). */
  available: boolean;
  running: boolean;
  /** Running, and the feed is alive. */
  connected: boolean;
  /** By Delta symbol: the trading day being written, its trades so far and when the last one was (ms). */
  markets: Record<string, Recorded>;
  /** The same for the US stock tokens' own connection, and for Yahoo's. */
  tokensConnected: boolean;
  yahooConnected: boolean;
  /** The real stocks by ticker; `delay` = seconds between a sale and its arrival (median, regular hours). */
  stocks: Record<string, Recorded & { delay: number | null }>;
  /** The recording server on AWS; null when there is none, or it cannot be read from here. */
  server: DeltaServerStatus | null;
}

/** US stocks recorded twice: Delta's token (what a paper trade would buy) and the real stock from Yahoo (its volume). */
export const RECORDED_STOCKS = [
  { token: 'ANTBUSD', ticker: 'ANT', name: 'Anthropic' },
  { token: 'SNDKBUSD', ticker: 'SNDK', name: 'SanDisk' },
  { token: 'NVDABUSD', ticker: 'NVDA', name: 'NVIDIA' },
  { token: 'TSLABUSD', ticker: 'TSLA', name: 'Tesla' },
  { token: 'MUBUSD', ticker: 'MU', name: 'Micron' },
] as const;

/** Later than this, a real stock is good for backtests only. */
export const LATE_S = 30;

/** The slowest of the real stocks today, in seconds; null before the first regular-hours sale. */
export function worstDelay(stocks: DeltaRecorderStatus['stocks']): number | null {
  const all = Object.values(stocks).flatMap((s) => (s.delay == null ? [] : [s.delay]));
  return all.length ? Math.max(...all) : null;
}

/** The recorder rewrites its state every 3 s: older than this and it is not doing its work. */
export const DELTA_STATUS_STALE_MS = 30_000;
