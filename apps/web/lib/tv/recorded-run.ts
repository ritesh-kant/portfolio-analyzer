import type { ArStrategyCfg } from './ar-strategy.ts';
import type { PresetMarket } from './ar-presets.ts';
import type { ConfirmedLocation, RecordedComparison, RecordedInventory, RecordedSession, RecordedTrade } from './recorded-futures.ts';
import { tradeLevel } from './ar-location.ts';
import { deltaByKey, deltaChartSymbol, deltaWindow, isDeltaKey } from './delta-market.ts';
import { tradeChartSymbol } from './trade-contract.ts';
import type { TradeFocus } from './trade-focus.ts';

/**
 * Replaying recorded sessions from the browser: which days, the streamed request, and a result opened on the chart.
 * The replays themselves run on the server (`recorded-futures.server.ts`), which caches every settled session.
 */

const ENDPOINT = '/api/chart/backtest/recorded-futures';
type Settings = Partial<ArStrategyCfg>;

/** Days replayed by default. */
export const DEFAULT_DAYS = 60;

/** The days to replay: the last 60, everything, two dates, or only those downloaded from the exchange. `today` adds the session still running. */
export interface DayRange {
  mode: 'recent' | 'today' | 'all' | 'dates' | 'downloaded';
  /** YYYY-MM-DD, inclusive ('' = open); used by 'dates'. */
  from: string;
  to: string;
  /** Count sessions still running too, whatever the mode (the crypto tab: there is always one). */
  live?: boolean;
}

export const DEFAULT_RANGE: DayRange = { mode: 'recent', from: '', to: '' };

const istDay = (ms: number) => new Date(ms + 19_800_000).toISOString().slice(0, 10);

/**
 * A session still running, or closed under 10 minutes ago (15:40 IST; Delta: its own day): its data keeps growing, so
 * the server cannot cache it and each run reloads it (~40 s per session). Left out unless asked for.
 */
export function isLiveSession({ day, key }: Pick<RecordedSession, 'day' | 'key'>, now = Date.now()): boolean {
  if (isDeltaKey(key)) return deltaWindow(day).close + 600 > now / 1000;
  const ist = new Date(now + 19_800_000);
  return day === istDay(now) && ist.getUTCHours() * 60 + ist.getUTCMinutes() < 15 * 60 + 40;
}

/** The range as two dates ('' = open) and whether a running session counts. */
export function rangeDays(range: DayRange, now = Date.now()): { from: string; to: string; live: boolean } {
  if (range.mode === 'dates') return { from: range.from, to: range.to, live: range.live || (!!range.to && range.to >= istDay(now)) };
  if (range.mode === 'downloaded') return { from: '', to: '', live: false }; // finished days, whatever else is running
  if (range.mode === 'all') return { from: '', to: '', live: !!range.live };
  return { from: istDay(now - DEFAULT_DAYS * 86_400_000), to: '', live: range.live || range.mode === 'today' };
}

export function sessionsIn(sessions: RecordedSession[], range: DayRange, now = Date.now()): RecordedSession[] {
  const { from, to, live } = rangeDays(range, now);
  return sessions.filter((s) => (!from || s.day >= from) && (!to || s.day <= to) && (range.mode !== 'downloaded' || !!s.downloaded) && (live || !isLiveSession(s, now)));
}

/** What was downloaded, in words: "Gold 2 Jul – 11 Dec 2026, Bitcoin 11 Dec 2026"; null when nothing was. */
export function downloadedText(sessions: RecordedSession[]): string | null {
  const byMarket = new Map<string, string[]>();
  for (const s of sessions) if (s.downloaded) byMarket.set(s.market, [...(byMarket.get(s.market) ?? []), s.day]);
  const text = (day: string, year: boolean) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) });
  const parts = [...byMarket].map(([market, days]) => {
    const [first, last] = [days.sort()[0]!, days.at(-1)!];
    return `${market} ${first === last ? '' : `${text(first, first.slice(0, 4) !== last.slice(0, 4))} – `}${text(last, true)}`;
  });
  return parts.join(', ') || null;
}

/** Changes when a total worked out from `sessions` would: another session, another day, or other strategy code. */
export const sessionsStamp = (sessions: RecordedSession[], version: string | null | undefined) =>
  `${sessions.length}.${sessions.reduce((last, s) => (s.day > last ? s.day : last), '')}.${(version ?? '').slice(-10)}`;

export async function recordedInventory(market: PresetMarket, signal?: AbortSignal): Promise<RecordedInventory> {
  const r = await fetch(market === 'futures' ? ENDPOINT : `${ENDPOINT}?kind=${market}`, { signal });
  if (!r.ok) throw new Error(`Could not list the recorded ${market === 'crypto' ? 'crypto and gold' : market}.`);
  return (await r.json()) as RecordedInventory;
}

/** A run that shows no sign of life for this long is given up (the slowest normal gap is ~5 s). */
const STALL_MS = 60_000;

/** Sessions in one request: the server takes 500 at most. */
const BATCH = 400;

interface RunOptions {
  signal: AbortSignal;
  fresh?: boolean;
  onProgress?: (done: number) => void;
}

/** Replay `sessions` with settings `a` and `b`; `onProgress` gets how many are done. Results keep the sessions' order. */
export async function replaySessions(sessions: RecordedSession[], a: Settings, b: Settings, options: RunOptions): Promise<RecordedComparison[]> {
  const out: RecordedComparison[] = [];
  for (let i = 0; i < sessions.length; i += BATCH) {
    out.push(...(await replayBatch(sessions.slice(i, i + BATCH), a, b, { ...options, onProgress: (done) => options.onProgress?.(i + done) })));
  }
  return out;
}

async function replayBatch(sessions: RecordedSession[], a: Settings, b: Settings, { signal, fresh = false, onProgress }: RunOptions): Promise<RecordedComparison[]> {
  const own = new AbortController();
  const stop = () => own.abort();
  signal.addEventListener('abort', stop);
  if (signal.aborted) stop();
  let stalled = false;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  const alive = () => {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => {
      stalled = true;
      own.abort();
    }, STALL_MS);
  };
  alive();
  try {
    const r = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessions, chart: a, variant: b, ...(fresh ? { fresh: true } : {}) }),
      signal: own.signal,
    });
    if (!r.ok || !r.body) throw new Error('The replay could not be started.');
    const id = (s: RecordedSession) => `${s.key}:${s.day}`;
    const got = new Map<string, RecordedComparison>();
    const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      alive();
      buffer += value;
      const lines = buffer.split('\n');
      buffer = lines.pop()!;
      for (const line of lines) {
        if (!line.trim()) continue;
        const item = JSON.parse(line) as RecordedComparison;
        got.set(id(item.session), item);
      }
      onProgress?.(got.size);
    }
    return sessions.map((session) => got.get(id(session)) ?? { session, skipped: 'Could not replay this session' });
  } catch (e) {
    if (stalled) throw new Error(`The replay stopped responding for ${STALL_MS / 1000} seconds.`);
    throw e;
  } finally {
    clearTimeout(watchdog);
    signal.removeEventListener('abort', stop);
  }
}

// ── a result on the chart ──────────────────────────────────────────────────

/** The chart symbol a recorded session opens on: the front-month future, as the AR trader books it (once that contract has expired, the contract itself), the NSE stock, or Delta's contract. */
export const chartSymbol = (session: Pick<RecordedSession, 'market' | 'key' | 'contract'>, nowMs = Date.now()) => {
  const delta = deltaByKey(session.key);
  if (delta) return deltaChartSymbol(delta);
  return session.key.startsWith('NSE_EQ|') ? `${session.market}.NS` : tradeChartSymbol(`${session.market}1!.NFO`, session.contract, nowMs);
};

const istClock = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** "17 Dec 11:05", IST. */
export const whenIst = (unixS: number) => istClock.format(unixS * 1000).replace(',', '');

/** A replayed trade as the strategy draws it, found on the chart in a run of the settings that took it. */
export function tradeFocusOf(session: RecordedSession, trade: RecordedTrade, name: string, cfg: Settings): TradeFocus {
  return {
    symbol: chartSymbol(session),
    t: trade.entry,
    entryTime: trade.entry,
    exitTime: trade.exit,
    entry: trade.entryPrice ?? null,
    exit: trade.exitPrice ?? null,
    dir: trade.side,
    pnl: trade.net,
    stop: trade.stop ?? null,
    target: trade.target ?? null,
    label: `${name} · ${trade.side} ${session.market} · ${whenIst(trade.entry)} · ${trade.outcome === 'after' ? 'stopped after the target' : trade.outcome}${trade.add ? ' · 2 lots' : ''}`,
    strategy: { which: 'Variant', cfg },
    level: tradeLevel(trade),
    ...(trade.fvg ? { fvg: trade.fvg } : {}),
  };
}

/** A confirmed location: the trade it became, else just the candle that last refused it. */
export function locationFocusOf(location: ConfirmedLocation, name: string, cfg: Settings): TradeFocus {
  const { session, at, dir } = location;
  const traded = location.outcome === 'traded';
  return {
    symbol: chartSymbol(session),
    t: at,
    dir,
    label: `${name} · ${dir} ${session.market} · ${whenIst(at)} · ${location.where} · ${traded ? 'traded' : 'not traded'}`,
    level: tradeLevel({ source: location.source, location: location.where }),
    ...(traded ? { entryTime: at, strategy: { which: 'Variant' as const, cfg } } : {}),
  };
}
