import { promises as fs } from 'node:fs';
import path from 'node:path';
import { NSE_TZ, type Contract, type SessionData, prepareRun, sessionOpen } from '../../ar-trader/core';
import { candles } from '../../ar-trader/history';
import { ArStore, type StoredSession } from '../../ar-trader/store';
import { futureContracts, type FutureContract } from '../broker/upstox-instruments';
import { AR_STRATEGY_DEFAULTS, arStrategyDefaults, type ArStrategyCfg, type LocationSource, type RefusalKey } from './ar-strategy';
import { dropGamma } from './ar-shared';
import { parseTicks } from './bigtrades';
import { autoStep } from './footprint';
import { GAMMA_SNAPSHOTS } from './futures-cache.server';
import { mergeSnapshots, parseSnapshots, snapshotFileName } from './gamma-history';
import type { RecordedComparison, RecordedInventory, RecordedSession, RecordedTrade, SourceFunnel, FunnelLocation } from './recorded-futures';
import { COST_DEFAULTS, costPoints, tradeResults } from './strategy-tester';
import { DAY_DIR, TICKS_DIR, tickFileName } from './ticks.server';

const DAY = 86_400;
const SESSION_SECONDS = 375 * 60;
const recording = /^NSE_FO_([A-Za-z0-9-]{1,32})\.jsonl$/;
const nseKey = /^NSE_FO\|[A-Za-z0-9-]{1,32}$/;
const liveNse = { account: 'live', mode: 'live', 'contract.key': nseKey } as const;
const liveTape = { $in: ['feed', 'recorded'] as StoredSession['tickSource'][] };
const costs = { ...COST_DEFAULTS, instrument: 'NSEFUT' };

const sessionClose = (day: string) => sessionOpen(day) + SESSION_SECONDS;
/** A session counts from its open: today's counts while it runs (its data keeps growing, so it is never cached). */
const started = (day: string, now = Date.now() / 1000) => sessionOpen(day) <= now;
const inProgress = (day: string, now = Date.now() / 1000) => started(day, now) && sessionClose(day) > now;
const sessionKey = ({ key, day }: Pick<RecordedSession, 'key' | 'day'>) => `${key}:${day}`;

export function validRecordedSession(value: unknown): value is RecordedSession {
  if (!value || typeof value !== 'object') return false;
  const { day, key, market } = value as Partial<RecordedSession>;
  return typeof day === 'string' && DAY_DIR.test(day) && started(day) &&
    typeof key === 'string' && nseKey.test(key) && typeof market === 'string' && market.length > 0 && market.length <= 40;
}

export function validRecordedSettings(value: unknown): value is Partial<ArStrategyCfg> {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.entries(value).every(([key, setting]) =>
    Object.hasOwn(AR_STRATEGY_DEFAULTS, key) &&
    typeof setting === typeof AR_STRATEGY_DEFAULTS[key as keyof ArStrategyCfg] &&
    (typeof setting !== 'number' || Number.isFinite(setting)),
  );
}

async function diskSessions(now: number) {
  const days = (await fs.readdir(TICKS_DIR)).filter((day) => DAY_DIR.test(day) && started(day, now));
  const sessions = await Promise.all(days.map(async (day) => {
    const files = await fs.readdir(path.join(TICKS_DIR, day), { withFileTypes: true });
    return files.flatMap((file) => {
      const match = file.isFile() && recording.exec(file.name);
      return match ? [{ day, key: `NSE_FO|${match[1]}` }] : [];
    });
  }));
  return sessions.flat();
}

export async function listRecordedFutures(): Promise<RecordedInventory> {
  const now = Date.now() / 1000;
  const [trader, disk] = await Promise.allSettled([
    ArStore.open().then((store) => store.sessions.find<Pick<StoredSession, 'market' | 'day' | 'contract' | 'tickSource'>>(
      liveNse, { projection: { market: 1, day: 1, contract: 1, tickSource: 1 } },
    ).toArray()),
    diskSessions(now),
  ]);
  const sessions = new Map<string, RecordedSession>();
  const markets = new Map<string, string>();
  for (const row of trader.status === 'fulfilled' ? trader.value : []) {
    const session = { day: row.day, key: row.contract.key, market: row.market };
    markets.set(session.key, session.market);
    if (liveTape.$in.includes(row.tickSource) && started(row.day, now)) sessions.set(sessionKey(session), session);
  }
  const files = disk.status === 'fulfilled' ? disk.value : [];
  if (files.some((file) => !markets.has(file.key))) {
    for (const contract of await futureContracts().catch(() => [])) {
      if (!markets.has(contract.key)) markets.set(contract.key, contract.underlying);
    }
  }
  let unidentified = 0;
  for (const file of files) {
    if (sessions.has(sessionKey(file))) continue;
    const market = markets.get(file.key);
    if (market) sessions.set(sessionKey(file), { ...file, market });
    else unidentified += 1;
  }
  return {
    sessions: [...sessions.values()].sort((a, b) => a.day.localeCompare(b.day) || a.market.localeCompare(b.market)),
    unidentified,
    traderUnavailable: trader.status === 'rejected',
    recorderUnavailable: disk.status === 'rejected',
  };
}

function fromMaster(future: FutureContract): Contract {
  const { symbol, key, lotSize, tickSize } = future;
  return { symbol, key, lotSize, tickSize, expiry: new Date(future.expiry + 19_800_000).toISOString().slice(0, 10) };
}

async function contractForDisk(key: string, store: ArStore | null) {
  const saved = await store?.sessions.findOne<Pick<StoredSession, 'contract' | 'market'>>(
    { ...liveNse, 'contract.key': key }, { projection: { contract: 1, market: 1 } },
  ).catch(() => null);
  if (saved) return saved;
  const future = (await futureContracts().catch(() => [])).find((item) => item.key === key);
  return future ? { contract: fromMaster(future), market: future.underlying } : null;
}

async function diskHistory(day: string, contract: Contract, ticks: SessionData['ticks']): Promise<SessionData> {
  const open = sessionOpen(day);
  const close = sessionClose(day);
  // The candles helper subtracts a full day for its historical cutoff. Use the end of the current IST date
  // so a morning run can still load yesterday's afternoon candles while today's stay on the intraday endpoint.
  const endOfToday = Math.floor((Date.now() / 1000 + 19_800) / DAY + 1) * DAY - 19_800 - 1;
  const [bars5, minutes, daily] = await Promise.all([
    candles(contract.key, 'minutes', 5, open - 60 * DAY, open - 1, 28, undefined, endOfToday),
    candles(contract.key, 'minutes', 1, open, close - 1, 1, undefined, endOfToday),
    candles(contract.key, 'days', 1, open - 365 * DAY, open - DAY, 365, undefined, endOfToday),
  ]);
  return { day, contract, step: autoStep(bars5), bars5, bars1: [], daily, minutes, ticks };
}

async function localGamma(session: RecordedSession, contract: Contract) {
  const read = async (symbol: string) => {
    const file = snapshotFileName(symbol);
    return file ? fs.readFile(path.join(GAMMA_SNAPSHOTS, file), 'utf8').then(parseSnapshots).catch(() => []) : [];
  };
  const exact = await read(contract.symbol);
  return exact.length ? exact : read(`${session.market}1!.NFO`);
}

type Prepared =
  | { skipped: string }
  | { contract: Contract; prepared: ReturnType<typeof prepareRun> };
type Loaded = { skipped: string } | { data: SessionData };

/**
 * Three caches, so a settings change re-runs only what it has to:
 * - the loaded ticks and candles (Mongo, disk, candle API), kept on `globalThis` so they survive a dev reload of this
 *   or the strategy's code: a completed session's data never changes, and it holds no code;
 * - the prepared replay, per module instance: it holds the strategy's code, so a code change rebuilds it from the
 *   loaded data instead of serving the old code's results;
 * - each session's trades for one exact set of settings (also per module instance): the chart side never changes
 *   while you edit the variant, and going back to an earlier value is instant.
 */
const shared = globalThis as typeof globalThis & { __recordedFuturesData?: Map<string, Promise<Loaded>> };
const loadedSessions = (shared.__recordedFuturesData ??= new Map());
const preparedSessions = new Map<string, Prepared>();
const tradeCache = new Map<string, { trades: RecordedTrade[]; funnel: SourceFunnel; locations: FunnelLocation[] }>();
const DATA_LIMIT = 160;
const TRADE_LIMIT = 20_000;

const sessionId = (session: RecordedSession) => `${session.day}:${session.key}:${session.market}`;

function loadedSession(session: RecordedSession): Promise<Loaded> {
  if (inProgress(session.day)) return loadSession(session);
  const id = sessionId(session);
  const cached = loadedSessions.get(id);
  if (cached) return cached;
  const loading = loadSession(session).catch((error) => {
    loadedSessions.delete(id);
    throw error;
  });
  loadedSessions.set(id, loading);
  if (loadedSessions.size > DATA_LIMIT) loadedSessions.delete(loadedSessions.keys().next().value!);
  return loading;
}

async function preparedSession(session: RecordedSession): Promise<Prepared> {
  const id = sessionId(session);
  const live = inProgress(session.day);
  const cached = live ? undefined : preparedSessions.get(id);
  if (cached) return cached;
  const loaded = await loadedSession(session);
  if ('skipped' in loaded) return loaded;
  const { data } = loaded;
  // a running session is replayed as of now (its last candle is still forming); a finished one as of its close
  const prepared = prepareRun(data, live ? Math.floor(Date.now() / 1000) : sessionClose(session.day), { recordedOnly: true });
  const result: Prepared = prepared.tickCandles
    ? { contract: data.contract, prepared }
    : { skipped: 'No full 5-minute candles covered by ticks' };
  if (live) return result;
  preparedSessions.set(id, result);
  if (preparedSessions.size > DATA_LIMIT) preparedSessions.delete(preparedSessions.keys().next().value!);
  return result;
}

async function loadSession(session: RecordedSession): Promise<Loaded> {
  const store = await ArStore.open().catch(() => null);
  const [saved, disk] = await Promise.all([
    store?.loadSession('live', session.day, session.market).catch(() => null),
    fs.readFile(path.join(TICKS_DIR, session.day, tickFileName(session.key)), 'utf8').then(parseTicks).catch(() => []),
  ]);
  const stored = saved?.data.contract.key === session.key && saved.meta.mode === 'live' ? saved : null;
  const traderTicks = stored && liveTape.$in.includes(stored.meta.tickSource) ? stored.data.ticks : [];
  const ticks = disk.length ? disk : traderTicks;
  if (!ticks.length) return { skipped: 'No recorded ticks' };
  let data = stored ? { ...stored.data, ticks } : null;
  if (!data?.bars5.length || !data.minutes.length) {
    const identity = stored ? { contract: stored.data.contract, market: stored.meta.market } : await contractForDisk(session.key, store);
    if (!identity || identity.market !== session.market) return { skipped: 'Contract metadata unavailable' };
    data = await diskHistory(session.day, identity.contract, ticks);
  }
  const { contract } = data;
  if (!(contract.lotSize > 0 && contract.tickSize > 0)) return { skipped: 'Contract lot or tick size unavailable' };
  if (!data.bars5.length || !data.minutes.length || !data.daily.length) return { skipped: 'Candle history unavailable' };
  const gamma = mergeSnapshots(await localGamma(session, contract), data.gamma ?? []);
  return { data: { ...data, gamma } };
}

export async function compareRecordedSession(
  session: RecordedSession,
  chart: Partial<ArStrategyCfg>,
  variant: Partial<ArStrategyCfg>,
): Promise<RecordedComparison> {
  const loaded = await preparedSession(session);
  if ('skipped' in loaded) return { session, skipped: loaded.skipped };
  const { contract, prepared: { bars, firstToday, run } } = loaded;

  const runSettings = (settings: Partial<ArStrategyCfg>) => {
    const cfg: ArStrategyCfg = { ...arStrategyDefaults(NSE_TZ), ...dropGamma(settings), footprint: 'ticks' };
    const id = `${sessionId(session)}|${JSON.stringify(cfg)}`;
    const running = inProgress(session.day);
    const cached = running ? undefined : tradeCache.get(id);
    if (cached) return cached;
    const replayed = replay(cfg);
    if (running) return replayed;
    tradeCache.set(id, replayed);
    if (tradeCache.size > TRADE_LIMIT) tradeCache.delete(tradeCache.keys().next().value!);
    return replayed;
  };
  const replay = (cfg: ArStrategyCfg) => {
    const result = run(cfg, (price) => costPoints(costs, price, contract));
    const inSession = result.trades.filter((trade) => trade.entryIndex >= firstToday);
    // one location counts once however often price tested it that session: reached, and confirmed if any test was
    const seen = new Map<string, { source: LocationSource; dir: 'long' | 'short'; where: string; confirmed: boolean; traded: boolean; net: number; tradeAt: number; why?: RefusalKey; note?: string; whyAt: number }>();
    const note = (source: LocationSource, dir: 'long' | 'short', where: string) => {
      const key = `${source}|${dir}|${where}`;
      let entry = seen.get(key);
      if (!entry) {
        entry = { source, dir, where, confirmed: false, traded: false, net: 0, tradeAt: 0, whyAt: -1 };
        seen.set(key, entry);
      }
      return entry;
    };
    const costed = tradeResults(inSession, costs, contract);
    for (const { trade, net } of costed) {
      const entry = note(trade.source ?? 'fib', trade.dir, trade.location ?? '');
      entry.confirmed = entry.traded = true;
      entry.net += net;
      entry.tradeAt = entry.tradeAt || bars[trade.entryIndex]!.time;
    }
    for (const end of result.ends ?? []) {
      if (end.index < firstToday) continue;
      const entry = note(end.source, end.dir, end.where);
      if (!end.flipped) continue;
      entry.confirmed = true;
      // what finally stopped it: the last confirmed refusal
      if (end.index >= entry.whyAt) [entry.why, entry.note, entry.whyAt] = [end.why, end.note, end.index];
    }
    const funnel: SourceFunnel = {};
    const locations: FunnelLocation[] = [];
    for (const { source, dir, where, confirmed, traded, net, tradeAt, why, note: text, whyAt } of seen.values()) {
      if (confirmed) {
        locations.push(traded
          ? { source, dir, where, at: tradeAt, outcome: 'traded', net }
          : { source, dir, where, at: bars[whyAt]?.time ?? 0, outcome: why ?? 'data', note: text });
      }
      const f = (funnel[source] ??= { reached: 0, confirmed: 0, refused: {} });
      f.reached += 1;
      if (confirmed) f.confirmed += 1;
      if (confirmed && !traded) f.refused![why ?? 'data'] = (f.refused![why ?? 'data'] ?? 0) + 1;
    }
    const trades = costed.map(({ trade, net }) => ({
      entry: bars[trade.entryIndex]!.time,
      exit: bars[trade.exitIndex!]!.time,
      side: trade.dir,
      outcome: trade.outcome,
      net,
      entryPrice: trade.entry,
      exitPrice: trade.exit ?? null,
      stop: trade.stop,
      target: trade.target ?? null,
      source: trade.source,
      location: trade.location,
    }));
    return { trades, funnel, locations };
  };
  const a = runSettings(chart);
  const b = runSettings(variant);
  return { session, a: a.trades, b: b.trades, funnel: { a: a.funnel, b: b.funnel }, locations: b.locations, inProgress: inProgress(session.day) || undefined };
}

/**
 * Replays many sessions in one request and streams one JSON line per session as it finishes (any order), so the
 * page shows progress without a request per session. Data loads overlap; the replays themselves are CPU and run one
 * at a time. Stops as soon as the page cancels (a newer settings change), so abandoned runs cost nothing.
 */
export function streamRecordedComparisons(
  sessions: RecordedSession[],
  chart: Partial<ArStrategyCfg>,
  variant: Partial<ArStrategyCfg>,
  signal: AbortSignal,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let cancelled = false;
  return new ReadableStream({
    async start(controller) {
      const stopped = () => cancelled || signal.aborted;
      let cursor = 0;
      const worker = async () => {
        while (cursor < sessions.length && !stopped()) {
          const session = sessions[cursor++]!;
          let line: RecordedComparison;
          try {
            line = await compareRecordedSession(session, chart, variant);
          } catch {
            line = { session, skipped: 'Could not replay this session' };
          }
          if (stopped()) return;
          controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
          // let the line flush and a cancel arrive before the next replay
          await new Promise((resolve) => setImmediate(resolve));
        }
      };
      await Promise.all(Array.from({ length: Math.min(6, sessions.length) }, worker));
      if (!cancelled) controller.close();
    },
    cancel() {
      cancelled = true;
    },
  });
}
