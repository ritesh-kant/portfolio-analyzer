import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { NSE_TZ, type Contract, type SessionData, isMcxKey, istDay, prepareRun, priorSteps, sessionClose, sessionOpen } from '../../ar-trader/core';
import { candles } from '../../ar-trader/history';
import { ArStore, type StoredSession } from '../../ar-trader/store';
import { equityByKey, futureContracts, type FutureContract } from '../broker/upstox-instruments';
import { AR_STRATEGY_DEFAULTS, arStrategyDefaults, type ArStrategyCfg, type LocationSource, migrateLocations, type RefusalKey } from './ar-strategy';
import { dropGamma } from './ar-shared';
import { parseTicks } from './bigtrades';
import { autoStep } from './footprint';
import { GAMMA_SNAPSHOTS } from './futures-cache.server';
import { mergeSnapshots, parseSnapshots, snapshotFileName } from './gamma-history';
import type { RecordedComparison, RecordedInventory, RecordedSession, RecordedTrade, SourceFunnel, FunnelLocation } from './recorded-futures';
import { archivedStockDays, archivedTicks } from './stock-ticks.server';
import { COST_DEFAULTS, type CostCfg, costPoints, tradeResults } from './strategy-tester';
import { DAY_DIR, TICKS_DIR, tickFileName } from './ticks.server';

const DAY = 86_400;
const SETTLE_SECONDS = 10 * 60;
const recording = /^(NSE_FO|MCX_FO)_([A-Za-z0-9-]{1,32})\.jsonl$/;
const stockRecording = /^NSE_EQ_([A-Za-z0-9-]{1,32})\.jsonl$/;
const nseKey = /^NSE_FO\|[A-Za-z0-9-]{1,32}$/;
const mcxKey = /^MCX_FO\|[A-Za-z0-9-]{1,32}$/;
const stockKey = /^NSE_EQ\|[A-Za-z0-9-]{1,32}$/;
const liveNse = { account: 'live', mode: 'live', 'contract.key': nseKey } as const;
const liveTape = { $in: ['feed', 'recorded'] as StoredSession['tickSource'][] };
/** A recorded session is an NSE or MCX future (NSE_FO, MCX_FO) or an NSE cash stock (NSE_EQ, "Recorded stocks"). */
const isStock = (session: Pick<RecordedSession, 'key'>) => session.key.startsWith('NSE_EQ|');
const futureCosts: CostCfg = { ...COST_DEFAULTS, instrument: 'NSEFUT' };
const mcxCosts: CostCfg = { ...COST_DEFAULTS, instrument: 'MCXFUT' };
const stockCosts: CostCfg = { ...COST_DEFAULTS, instrument: 'NSEEQ' };

/** A session counts from its open: today's counts while it runs (its data keeps growing, so it is never cached). `key`: MCX opens at 09:00. */
const started = (day: string, now = Date.now() / 1000, key?: string) => sessionOpen(day, key) <= now;
/** Not settled yet: running, or closed less than 10 minutes ago (the trader's last save lands just after the close). */
const inProgress = ({ day, key }: Pick<RecordedSession, 'day' | 'key'>, now = Date.now() / 1000) =>
  started(day, now, key) && sessionClose(day, key) + SETTLE_SECONDS > now;
const sessionKey = ({ key, day }: Pick<RecordedSession, 'key' | 'day'>) => `${key}:${day}`;

export function validRecordedSession(value: unknown): value is RecordedSession {
  if (!value || typeof value !== 'object') return false;
  const { day, key, market } = value as Partial<RecordedSession>;
  return typeof day === 'string' && DAY_DIR.test(day) &&
    typeof key === 'string' && started(day, Date.now() / 1000, key) && (nseKey.test(key) || mcxKey.test(key) || stockKey.test(key)) && typeof market === 'string' && market.length > 0 && market.length <= 40;
}

/**
 * A posted settings object with only the settings this strategy knows, each with its default's type; null if it is
 * not an object. Unknown keys are dropped, not refused: a setting removed from the strategy (2026-12-18: the range
 * edges) stays in saved presets and chart settings, and must not make every replay fail.
 */
export function recordedSettings(value: unknown): Partial<ArStrategyCfg> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const out: Record<string, unknown> = {};
  for (const [key, setting] of Object.entries(value)) {
    if (!Object.hasOwn(AR_STRATEGY_DEFAULTS, key)) continue;
    if (typeof setting !== typeof AR_STRATEGY_DEFAULTS[key as keyof ArStrategyCfg]) continue;
    if (typeof setting === 'number' && !Number.isFinite(setting)) continue;
    out[key] = setting;
  }
  return out as Partial<ArStrategyCfg>;
}

async function diskSessions(now: number, stocks = false) {
  const days = (await fs.readdir(TICKS_DIR)).filter((day) => DAY_DIR.test(day) && started(day, now));
  const sessions = await Promise.all(days.map(async (day) => {
    const files = await fs.readdir(path.join(TICKS_DIR, day), { withFileTypes: true });
    return files.flatMap((file) => {
      const match = file.isFile() && (stocks ? stockRecording : recording).exec(file.name);
      return match ? [{ day, key: stocks ? `NSE_EQ|${match[1]}` : `${match[1]}|${match[2]}` }] : [];
    });
  }));
  return sessions.flat();
}

/**
 * The NSE cash stocks' recorded days: the AR trader's tick files in S3 (stock-recorder.ts), and the Mac recorder's
 * NSE_EQ files where it recorded a stock too. `market` is the trading symbol (RELIANCE), as the futures' underlying.
 */
export async function listRecordedStocks(): Promise<RecordedInventory> {
  const now = Date.now() / 1000;
  const [archived, disk] = await Promise.allSettled([archivedStockDays(), diskSessions(now, true)]);
  const files = [
    ...(archived.status === 'fulfilled' ? archived.value.filter((f) => started(f.day, now)) : []),
    ...(disk.status === 'fulfilled' ? disk.value : []),
  ];
  const sessions = new Map<string, RecordedSession>();
  let unidentified = 0;
  for (const file of files) {
    if (sessions.has(sessionKey(file))) continue;
    const market = (await equityByKey(file.key).catch(() => undefined))?.symbol;
    if (market) sessions.set(sessionKey(file), { ...file, market });
    else unidentified += 1;
  }
  return {
    sessions: [...sessions.values()].sort((a, b) => a.day.localeCompare(b.day) || a.market.localeCompare(b.market)),
    unidentified,
    traderUnavailable: archived.status === 'rejected',
    recorderUnavailable: disk.status === 'rejected',
  };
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
  const open = sessionOpen(day, contract.key);
  const close = sessionClose(day, contract.key);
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
// Sized above one 60-day window of 12 futures (about 170 sessions): a limit below the run's size makes a first-in
// first-out cache evict each session just before the next run needs it, so nothing is ever a hit.
const DATA_LIMIT = 260;
const TRADE_LIMIT = 20_000;

/** A Map read that also marks the entry as recently used, so the oldest unused one is the one evicted. */
function recent<K, V>(map: Map<K, V>, key: K): V | undefined {
  const value = map.get(key);
  if (value !== undefined) {
    map.delete(key);
    map.set(key, value);
  }
  return value;
}

const sessionId = (session: RecordedSession) => `${session.day}:${session.key}:${session.market}`;

/**
 * A settled session's data never changes, and fetching it (a Mongo read of ~300 KB plus the candle API) is the slow part
 * of a cold run, so it is also kept as a gzipped file in the OS temp folder: a restarted dev server, or another
 * request on the same instance, skips the fetch. Raw data only, no code, so nothing here can go stale with a code
 * change. A missing or unreadable file just means a normal load.
 */
const DISK_CACHE = path.join(os.tmpdir(), 'ar-recorded-futures');

async function loadSettledSession(session: RecordedSession): Promise<Loaded> {
  const file = path.join(DISK_CACHE, `${sessionId(session).replace(/[^A-Za-z0-9_.-]/g, '_')}.json.gz`);
  try {
    return { data: JSON.parse(gunzipSync(await fs.readFile(file)).toString('utf8')) as SessionData };
  } catch {
    /* not cached yet */
  }
  const loaded = await loadSession(session);
  if ('data' in loaded) {
    void fs.mkdir(DISK_CACHE, { recursive: true })
      .then(() => fs.writeFile(`${file}.${process.pid}`, gzipSync(JSON.stringify(loaded.data))))
      .then(() => fs.rename(`${file}.${process.pid}`, file))
      .catch(() => undefined);
  }
  return loaded;
}

// A running session's data grows, so it is not kept for long: a short reuse covers settings changed in quick succession.
const runningLoads = new Map<string, { at: number; loading: Promise<Loaded> }>();
const RUNNING_REUSE_MS = 60_000;

function loadedSession(session: RecordedSession): Promise<Loaded> {
  if (inProgress(session)) {
    const id = sessionId(session);
    const kept = runningLoads.get(id);
    if (kept && Date.now() - kept.at < RUNNING_REUSE_MS) return kept.loading;
    const loading = loadSession(session);
    runningLoads.set(id, { at: Date.now(), loading });
    loading.catch(() => runningLoads.delete(id));
    return loading;
  }
  const id = sessionId(session);
  const cached = recent(loadedSessions, id);
  if (cached) return cached;
  const loading = loadSettledSession(session).catch((error) => {
    loadedSessions.delete(id);
    throw error;
  });
  loadedSessions.set(id, loading);
  if (loadedSessions.size > DATA_LIMIT) loadedSessions.delete(loadedSessions.keys().next().value!);
  return loading;
}

/**
 * The volume steps of the same future's last recorded session before this one (up to a week back, so a weekend or a
 * holiday is crossed), for `sessionProfile: 'ticks'`. Undefined when there is none: the strategy then builds that
 * session's value area from the candles, and says so in the level's name.
 */
async function priorTape(session: RecordedSession) {
  for (let back = 1; back <= 7; back += 1) {
    const day = istDay(sessionOpen(session.day, session.key) - back * DAY);
    const loaded = await loadedSession({ day, key: session.key, market: session.market }).catch(() => null);
    if (loaded && 'data' in loaded && loaded.data.ticks.length) return priorSteps(loaded.data.ticks);
  }
  return undefined;
}

async function preparedSession(session: RecordedSession, fresh = false): Promise<Prepared> {
  const id = sessionId(session);
  const live = inProgress(session);
  const cached = live || fresh ? undefined : recent(preparedSessions, id);
  if (cached) return cached;
  const loaded = await loadedSession(session);
  if ('skipped' in loaded) return loaded;
  const { data } = loaded;
  // a running session is replayed as of now (its last candle is still forming); a finished one as of its close
  const prepared = prepareRun(data, live ? Math.floor(Date.now() / 1000) : sessionClose(session.day, session.key), { recordedOnly: true });
  const result: Prepared = prepared.tickCandles
    ? { contract: data.contract, prepared }
    : { skipped: 'No full 5-minute candles covered by ticks' };
  if (live) return result;
  preparedSessions.set(id, result);
  if (preparedSessions.size > DATA_LIMIT) preparedSessions.delete(preparedSessions.keys().next().value!);
  return result;
}

/**
 * A stock is replayed with the size of its own future's lot (the same shares a "Recorded futures" trade of that
 * underlying moves), so the two are comparable trade for trade; NSE intraday equity costs. A stock without a future:
 * about ₹5 lakh of shares at the day's first price.
 */
async function stockContract(session: RecordedSession, firstPrice: number): Promise<Contract | null> {
  const equity = await equityByKey(session.key).catch(() => undefined);
  if (!equity || equity.symbol !== session.market) return null;
  const close = sessionClose(session.day) * 1000;
  const future = (await futureContracts().catch(() => [])).find((f) => f.underlying === session.market && f.expiry >= close);
  const lotSize = future?.lotSize || Math.max(1, Math.round(500_000 / firstPrice));
  return { symbol: `${session.market}.NS`, key: session.key, lotSize, tickSize: equity.tickSize, expiry: '' };
}

async function loadStockSession(session: RecordedSession): Promise<Loaded> {
  const disk = await fs.readFile(path.join(TICKS_DIR, session.day, tickFileName(session.key)), 'utf8').then(parseTicks).catch(() => []);
  const ticks = disk.length ? disk : await archivedTicks(session.day, session.key).catch(() => []);
  if (!ticks.length) return { skipped: 'No recorded ticks' };
  const contract = await stockContract(session, ticks[0]!.p);
  if (!contract) return { skipped: 'Contract metadata unavailable' };
  const data = await diskHistory(session.day, contract, ticks);
  if (!data.bars5.length || !data.minutes.length || !data.daily.length) return { skipped: 'Candle history unavailable' };
  // the gamma of the stock's options: the AR trader's snapshots of that day, saved with its future's session
  const store = await ArStore.open().catch(() => null);
  const future = await store?.loadSession('live', session.day, session.market).catch(() => null);
  const gamma = mergeSnapshots(await localGamma(session, contract), future?.data.gamma ?? []);
  return { data: { ...data, gamma } };
}

async function loadSession(session: RecordedSession): Promise<Loaded> {
  if (isStock(session)) return loadStockSession(session);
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

type Replayed = { trades: RecordedTrade[]; funnel: SourceFunnel; locations: FunnelLocation[] };

/**
 * An MCX session trades the whole exchange session, as the NSE default does (window = open to 15 minutes before the
 * close, flat then): the chart's NSE clock settings mean nothing at 09:00–23:30, so they are replaced, not merged.
 */
function mcxClock(day: string, key: string): Pick<ArStrategyCfg, 'windowStart' | 'windowEnd' | 'flatAt'> {
  const { open, close } = { open: sessionOpen(day, key), close: sessionClose(day, key) };
  const minute = (t: number) => Math.round(((t + 19_800) % 86_400) / 60);
  return { windowStart: minute(open), windowEnd: minute(close) - 15, flatAt: minute(close) - 15 };
}
const resolveSettings = (settings: Partial<ArStrategyCfg>, session?: Pick<RecordedSession, 'day' | 'key'>): ArStrategyCfg => ({
  ...arStrategyDefaults(NSE_TZ),
  ...migrateLocations(dropGamma(settings)),
  ...(session && isMcxKey(session.key) ? mcxClock(session.day, session.key) : {}),
  footprint: 'ticks',
});
const tradeId = (session: RecordedSession, cfg: ArStrategyCfg) => `${sessionId(session)}|${JSON.stringify(cfg)}`;

/**
 * Results that survive a refresh, a dev reload, a new server instance and a deploy of other code: a settled session's
 * replay for one exact set of settings is stored in Mongo (`ar_compare_cache`, expiring after 30 days) under a key that
 * includes a version of the code that produced it. On Vercel that is the commit; elsewhere a hash of the strategy and
 * trader sources, so an edit to either starts from an empty cache and a stale result is never served. A session that is
 * still running (or closed under ten minutes ago) is never stored. Where no version can be worked out, nothing is stored.
 */
const CACHE_SCHEMA = 1;
const CACHE_DAYS = 30;
let versionMemo: { at: number; version: Promise<string | null> } | null = null;

export function codeVersion(): Promise<string | null> {
  if (versionMemo && Date.now() - versionMemo.at < 10_000) return versionMemo.version;
  const version = (async () => {
    if (process.env.VERCEL_GIT_COMMIT_SHA) return `vercel:${process.env.VERCEL_GIT_COMMIT_SHA}`;
    try {
      const hash = createHash('sha1');
      for (const dir of ['lib/tv', 'ar-trader']) {
        const root = path.join(process.cwd(), dir);
        for (const name of (await fs.readdir(root)).sort()) {
          if (!/\.(ts|tsx|mjs)$/.test(name) || /\.test\./.test(name)) continue;
          hash.update(name).update(await fs.readFile(path.join(root, name)));
        }
      }
      return hash.digest('hex');
    } catch {
      return null;
    }
  })();
  versionMemo = { at: Date.now(), version };
  return version;
}

const persistKey = (version: string, id: string) => createHash('sha1').update(`${CACHE_SCHEMA}|${version}|${id}`).digest('hex');
const skipId = (session: RecordedSession) => `${sessionId(session)}|skip`;
/** Skips that do not change later (a session without ticks); "candle history unavailable" may be a failed fetch. */
const lasting = (reason: string) => reason === 'No recorded ticks' || reason === 'No full 5-minute candles covered by ticks';
const skipCache = new Map<string, string>();
const pendingWrites = new Map<string, { _id: string; at: Date; result?: Replayed; skipped?: string }>();
let indexed = false;

/** One query for everything a run will need: fills the in-memory caches, so the replays below find their results. */
async function prefetchResults(sessions: RecordedSession[], settings: Partial<ArStrategyCfg>[]) {
  const version = await codeVersion();
  if (!version) return;
  const byKey = new Map<string, string>();
  for (const session of sessions) {
    if (inProgress(session) || skipCache.has(skipId(session))) continue;
    byKey.set(persistKey(version, skipId(session)), skipId(session));
    for (const cfg of settings.map((item) => resolveSettings(item, session))) {
      const id = tradeId(session, cfg);
      if (!tradeCache.has(id)) byKey.set(persistKey(version, id), id);
    }
  }
  if (!byKey.size) return;
  try {
    const store = await ArStore.open();
    const keys = [...byKey.keys()];
    for (let i = 0; i < keys.length; i += 500) {
      const rows = await store.compareCache.find({ _id: { $in: keys.slice(i, i + 500) } }).toArray();
      for (const row of rows) {
        const id = byKey.get(row._id);
        if (!id) continue;
        if (row.skipped) skipCache.set(id, row.skipped);
        else if (row.result) tradeCache.set(id, row.result as Replayed);
      }
    }
  } catch {
    /* the cache is an optimisation: a Mongo error just means a normal replay */
  }
}

async function flushResults() {
  if (!pendingWrites.size) return;
  const version = await codeVersion();
  const rows = [...pendingWrites.entries()];
  pendingWrites.clear();
  if (!version) return;
  try {
    const store = await ArStore.open();
    if (!indexed) {
      indexed = true;
      await store.compareCache.createIndex({ at: 1 }, { expireAfterSeconds: CACHE_DAYS * 86_400 }).catch(() => undefined);
    }
    await store.compareCache.bulkWrite(
      rows.map(([id, doc]) => ({
        replaceOne: {
          filter: { _id: persistKey(version, id) },
          replacement: doc.skipped ? { at: doc.at, skipped: doc.skipped } : { at: doc.at, result: doc.result },
          upsert: true,
        },
      })),
      { ordered: false },
    );
  } catch {
    /* as above */
  }
}

const remember = (id: string, doc: { result?: Replayed; skipped?: string }) => {
  pendingWrites.set(id, { _id: id, at: new Date(), ...doc });
  if (pendingWrites.size >= 200) void flushResults();
};

let streaming = 0;

export async function compareRecordedSession(
  session: RecordedSession,
  chart: Partial<ArStrategyCfg>,
  variant: Partial<ArStrategyCfg>,
  /** "Run again": replay from the loaded ticks and candles, ignoring every stored result (memory and Mongo) and the prepared replay. */
  fresh = false,
): Promise<RecordedComparison> {
  const cfgA = resolveSettings(chart, session);
  const cfgB = resolveSettings(variant, session);
  const settled = !inProgress(session);
  if (settled && !fresh) {
    // everything for this session already known: no need to load its ticks and candles at all
    const skip = recent(skipCache, skipId(session));
    if (skip) return { session, skipped: skip };
    const a = recent(tradeCache, tradeId(session, cfgA));
    const b = recent(tradeCache, tradeId(session, cfgB));
    if (a && b) return { session, a: a.trades, b: b.trades, funnel: { a: a.funnel, b: b.funnel }, locations: b.locations };
  }
  const loaded = await preparedSession(session, fresh);
  if ('skipped' in loaded) {
    if (settled && lasting(loaded.skipped)) {
      skipCache.set(skipId(session), loaded.skipped);
      remember(skipId(session), { skipped: loaded.skipped });
    }
    return { session, skipped: loaded.skipped };
  }
  const { contract, prepared: { bars, firstToday, run } } = loaded;
  const costs = isStock(session) ? stockCosts : isMcxKey(session.key) ? mcxCosts : futureCosts;
  // the previous session's ticks, loaded only when a variant builds its value area from them
  const prior = cfgA.sessionProfile === 'ticks' || cfgB.sessionProfile === 'ticks' ? await priorTape(session) : undefined;

  const runSettings = (cfg: ArStrategyCfg) => {
    const id = tradeId(session, cfg);
    const running = inProgress(session);
    const cached = running || fresh ? undefined : recent(tradeCache, id);
    if (cached) return cached;
    const replayed = replay(cfg);
    if (running) return replayed;
    tradeCache.set(id, replayed);
    remember(id, { result: replayed });
    if (tradeCache.size > TRADE_LIMIT) tradeCache.delete(tradeCache.keys().next().value!);
    return replayed;
  };
  const replay = (cfg: ArStrategyCfg) => {
    const result = run(cfg, (price) => costPoints(costs, price, contract), prior);
    const inSession = result.trades.filter((trade) => trade.entryIndex >= firstToday);
    // one location counts once however often price tested it that session: reached, and confirmed if any test was
    const seen = new Map<string, { source: LocationSource; dir: 'long' | 'short'; where: string; confirmed: boolean; traded: boolean; net: number; tradeAt: number; against?: string; valueBias?: 'with' | 'against'; mtfBias?: 'with' | 'against' | 'mixed'; why?: RefusalKey; note?: string; whyAt: number }>();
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
      if (trade.against) entry.against = trade.against;
      if (trade.valueBias) entry.valueBias = trade.valueBias;
      if (trade.mtfBias) entry.mtfBias = trade.mtfBias;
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
    for (const { source, dir, where, confirmed, traded, net, tradeAt, against, valueBias, mtfBias, why, note: text, whyAt } of seen.values()) {
      if (confirmed) {
        locations.push(traded
          ? { source, dir, where, at: tradeAt, outcome: 'traded', net, ...(against ? { against } : {}), ...(valueBias ? { valueBias } : {}), ...(mtfBias ? { mtfBias } : {}) }
          : { source, dir, where, at: bars[whyAt]?.time ?? 0, outcome: why ?? 'data', note: text });
      }
      const f = (funnel[source] ??= { reached: 0, confirmed: 0, refused: {} });
      f.reached += 1;
      if (confirmed) f.confirmed += 1;
      if (confirmed && !traded) f.refused![why ?? 'data'] = (f.refused![why ?? 'data'] ?? 0) + 1;
    }
    const trades = costed.map(({ trade, net, cost }) => ({
      entry: bars[trade.entryIndex]!.time,
      exit: trade.exitAt ?? bars[trade.exitIndex!]!.time,
      side: trade.dir,
      outcome: trade.outcome,
      net,
      cost,
      entryPrice: trade.entry,
      exitPrice: trade.exit ?? null,
      stop: trade.stop,
      target: trade.target ?? null,
      source: trade.source,
      location: trade.location,
      ...(trade.against ? { against: trade.against } : {}),
      ...(trade.valueBias ? { valueBias: trade.valueBias } : {}),
      ...(trade.mtfBias ? { mtfBias: trade.mtfBias } : {}),
      ...(trade.fvg ? { fvg: { time: bars[trade.fvg.c1]!.time, bullish: trade.fvg.bullish, top: trade.fvg.top, bottom: trade.fvg.bottom, ce: trade.fvg.ce, pocket: trade.fvg.pocket } } : {}),
    }));
    return { trades, funnel, locations };
  };
  const a = runSettings(cfgA);
  const b = runSettings(cfgB);
  if (!inProgress(session) && pendingWrites.size && !streaming) void flushResults();
  return { session, a: a.trades, b: b.trades, funnel: { a: a.funnel, b: b.funnel }, locations: b.locations, inProgress: inProgress(session) || undefined };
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
  fresh = false,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let cancelled = false;
  return new ReadableStream({
    async start(controller) {
      const stopped = () => cancelled || signal.aborted;
      streaming += 1;
      try {
      if (!fresh) await prefetchResults(sessions, [chart, variant]);
      let cursor = 0;
      const worker = async () => {
        while (cursor < sessions.length && !stopped()) {
          const session = sessions[cursor++]!;
          let line: RecordedComparison;
          try {
            line = await compareRecordedSession(session, chart, variant, fresh);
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
      } finally {
        streaming -= 1;
        await flushResults();
      }
      if (!cancelled) controller.close();
    },
    cancel() {
      cancelled = true;
    },
  });
}
