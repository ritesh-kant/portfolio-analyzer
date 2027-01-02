import { gunzipSync, gzipSync } from 'node:zlib';
import { Binary, type Collection, type Db, MongoClient } from 'mongodb';
import { tradeLocation } from '../lib/tv/ar-location.ts';
import type { ArStrategyCfg, Check, StepKey } from '../lib/tv/ar-strategy.ts';
import { type LiveSettings, type PresetMarket, presetId, withLive } from '../lib/tv/ar-presets.ts';
import type { GammaSnap } from '../lib/tv/gamma-history.ts';
import type { ArchiveRef } from './archive.ts';
import type { BookedTrade, Contract, SessionData } from './core.ts';
import { loadEnv } from './env.ts';

/**
 * MongoDB for the AR auto trader (database `MONGODB_DB_NAME`, default `portfolio_analyzer`, as the Python services):
 *
 *   ar_auto_control    _id 'nifty': the chart's switch and settings — { enabled, shared, nse, lots, initial }
 *   ar_auto_heartbeat  _id = '<account>:<market>' ('live:NIFTY', 'replay:RELIANCE'): one future's status every few
 *                      seconds; '<account>' alone = the process (holiday, error before any future started)
 *   ar_auto_trades     _id = '<account>:<key>' (key = '<market>:<confirm time>:<dir>', then '~<preset>' for a trade of
 *                      a live preset): one paper trade (BookedTrade), order to exit, with its settings snapshot and the
 *                      checklist at confirmation
 *   ar_auto_sessions   _id = '<account>:<market>:<day>': what the session's decisions depended on (history at start, the
 *                      session's 1-minute candles, ticks and gamma snapshots), gzipped, for the replay check and the
 *                      trade charts on /ar-auto
 *   ar_auto_gamma      _id = '<symbol>:<asOf>': each future's gamma snapshots, recorded every 15 minutes
 *   ar_delta_gamma     _id = '<symbol>:<day>': a Bitcoin, Ether or gold day's gamma snapshots, gzipped (recorded by
 *                      crypto-alerts.ts, past days rebuilt by `pnpm gex:delta`)
 *
 * Sessions are archived to S3 after the close (`archive.ts`); an archived session older than AR_ARCHIVE_KEEP_DAYS keeps
 * only its metadata here, and `loadSession` reads its payloads back from S3.
 *
 * One process trades several futures (one book per future, `marketOf`); the switch and settings are shared.
 */

export const CONTROL_ID = 'nifty';

export interface Control {
  _id: string;
  /** The AR panel's switch: off = no new orders (an open trade is still managed to its exit). */
  enabled: boolean;
  /** The shared AR Strategy settings (every chart), as the chart last posted them. */
  shared: Partial<ArStrategyCfg>;
  /** The per-market settings from an NSE chart (trade window, flat time, session legs, breakeven). */
  nse: Partial<ArStrategyCfg>;
  lots: number;
  initial: number;
  /**
   * Every preset live now, each with its own book: its settings (a snapshot, so editing the preset later changes
   * nothing live) win over `shared` and `nse`. An empty list = nothing trades. Absent = no preset was made live since
   * the list exists: `live` below is then the one live preset, and without it the trader follows the chart's settings.
   */
  lives?: LiveSettings[];
  /** The first live futures preset: all that a trader from before `lives` reads. Kept in step by `setLive`. */
  live?: LiveSettings | null;
  updatedAt: number;
}

/** A saved Strategy Tester variant: a name and its AR Strategy settings. */
export interface PresetDoc {
  /** `presetId`: names are unique within a market, whatever their case. */
  _id: string;
  name: string;
  /** Absent on presets saved before stocks had their own: futures. */
  market?: PresetMarket;
  settings: Partial<ArStrategyCfg>;
  updatedAt: number;
}

export const DEFAULT_CONTROL: Omit<Control, '_id' | 'updatedAt'> = { enabled: false, shared: {}, nse: {}, lots: 1, initial: 500_000, live: null };

/** The settings the trader runs for one live preset (`live`; null = none): the chart's, then the preset's over them. */
export function controlCfg(c: Pick<Control, 'shared' | 'nse' | 'live'>): Partial<ArStrategyCfg> {
  return { ...c.nse, ...c.shared, ...(c.live?.cfg ?? {}) };
}

export interface Heartbeat {
  _id: string;
  mode: 'live' | 'replay';
  status: 'starting' | 'running' | 'waiting' | 'stopped' | 'holiday' | 'error';
  detail: string;
  /** Wall-clock time of the write (ms); a replay also reports its virtual clock in `clockMs`. */
  at: number;
  clockMs: number;
  startedAt: number;
  pid: number;
  contract: Contract | null;
  feed: string;
  feedConnects: number;
  lastTickMs: number | null;
  lastPrice: number | null;
  ticks: number;
  /** The four steps for the forming candle (or the last one, out of hours). */
  checklist: Record<StepKey, Check> | null;
  checklistFor: number | null;
  enabled: boolean;
  openTrades: number;
  working: number;
  /** The live presets this future runs (absent from a trader that follows only one). */
  presets?: { name: string; on: boolean; openTrades: number; working: number }[];
  /** The trader does at the target what each preset says (`afterTarget`); absent = it always takes the profit there. */
  afterTarget?: boolean;
  /** Settings the last run used (resolved). */
  cfg: ArStrategyCfg | null;
  step: number | null;
  tickCandles: number;
  /** Things the user should know (gamma targets not available, data gaps …). */
  notes: string[];
}

export interface StoredSession {
  _id: string;
  account: string;
  /** The future's underlying ("NIFTY"). */
  market: string;
  mode: 'live' | 'replay';
  day: string;
  contract: Contract;
  step: number;
  startedAt: number;
  /** Trades confirmed on candles closing before this (unix s) were not booked. */
  bookFromS: number;
  /** Absent once the session is archived and trimmed (`strippedAt`): then it is in S3 (`archive`). */
  history?: Binary;
  live?: Binary;
  updatedAt: number;
  /** The S3 copy (archive.ts), made from the save with this `updatedAt`. */
  archive?: ArchiveRef;
  /** When `history` and `live` were removed here, the S3 copy being checked first. */
  strippedAt?: number;
  /** Where the session's ticks came from: the live feed, a recorded file, synthesized from 1-minute candles, or none. */
  tickSource: 'feed' | 'recorded' | 'synthetic' | 'none';
}

const g = globalThis as unknown as { __arMongo?: Promise<Db>; __arMongoClient?: MongoClient };

export function mongoDb(): Promise<Db> {
  loadEnv();
  if (!g.__arMongo) {
    const uri = process.env.MONGODB_URI;
    if (!uri) return Promise.reject(new Error('MONGODB_URI is not configured'));
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
    g.__arMongoClient = client;
    g.__arMongo = client.connect().then((c) => c.db(process.env.MONGODB_DB_NAME || 'portfolio_analyzer'));
    g.__arMongo.catch(() => {
      g.__arMongo = undefined;
    });
  }
  return g.__arMongo;
}

export async function closeMongo(): Promise<void> {
  const c = g.__arMongoClient;
  g.__arMongo = undefined;
  g.__arMongoClient = undefined;
  await c?.close().catch(() => undefined);
}

interface DeltaGammaDay {
  _id: string;
  symbol: string;
  day: string;
  n: number;
  snaps: Binary;
}

const pack = (v: unknown) => new Binary(gzipSync(Buffer.from(JSON.stringify(v))));
const unpack = <T>(b: Binary | { buffer: Uint8Array } | undefined): T | null =>
  b ? (JSON.parse(gunzipSync(Buffer.from(b.buffer)).toString('utf8')) as T) : null;

export class ArStore {
  private readonly db: Db;
  constructor(db: Db) {
    this.db = db;
  }
  static async open(): Promise<ArStore> {
    return new ArStore(await mongoDb());
  }

  get control(): Collection<Control> {
    return this.db.collection<Control>('ar_auto_control');
  }
  /** Replayed Compare results per session and settings (lib/tv/recorded-futures.server.ts); a TTL index expires them. */
  get compareCache(): Collection<{ _id: string; at: Date; result?: unknown; skipped?: string }> {
    return this.db.collection('ar_compare_cache');
  }
  get presets(): Collection<PresetDoc> {
    return this.db.collection<PresetDoc>('ar_presets');
  }
  get heartbeat(): Collection<Heartbeat> {
    return this.db.collection<Heartbeat>('ar_auto_heartbeat');
  }
  get trades(): Collection<BookedTrade & { _id: string }> {
    return this.db.collection<BookedTrade & { _id: string }>('ar_auto_trades');
  }
  get sessions(): Collection<StoredSession> {
    return this.db.collection<StoredSession>('ar_auto_sessions');
  }
  get gamma(): Collection<GammaSnap & { _id: string }> {
    return this.db.collection<GammaSnap & { _id: string }>('ar_auto_gamma');
  }

  async saveGamma(s: GammaSnap): Promise<void> {
    const _id = `${s.symbol}:${s.asOf}`;
    await this.gamma.replaceOne({ _id }, { ...s }, { upsert: true });
  }

  /** Snapshots of `symbol` taken at or after `sinceS`, oldest first. */
  async gammaSince(symbol: string, sinceS: number): Promise<GammaSnap[]> {
    const rows = await this.gamma.find({ symbol, asOf: { $gte: sinceS } }).sort({ asOf: 1 }).toArray();
    return rows.map(({ _id, ...g }) => g as GammaSnap);
  }

  get deltaGamma(): Collection<DeltaGammaDay> {
    return this.db.collection<DeltaGammaDay>('ar_delta_gamma');
  }

  async saveDeltaGamma(symbol: string, day: string, snaps: GammaSnap[]): Promise<void> {
    const _id = `${symbol}:${day}`;
    await this.deltaGamma.replaceOne({ _id }, { symbol, day, n: snaps.length, snaps: pack(snaps) }, { upsert: true });
  }

  /** The snapshots of the days `from` to `to`, oldest first. */
  async deltaGammaOf(symbol: string, from: string, to = from): Promise<GammaSnap[]> {
    const ids = { $gte: `${symbol}:${from}`, $lte: `${symbol}:${to}` };
    const rows = await this.deltaGamma.find({ _id: ids }).sort({ _id: 1 }).toArray();
    return rows.flatMap((r) => unpack<GammaSnap[]>(r.snaps) ?? []);
  }

  /** How many snapshots each day has: '<symbol>:<day>' → n. */
  async deltaGammaDays(): Promise<Map<string, number>> {
    const rows = await this.deltaGamma.find({}, { projection: { n: 1 } }).toArray();
    return new Map(rows.map((r) => [r._id, r.n]));
  }

  /** Every trade of an account (the review page), newest last. */
  async allTrades(account: string, limit = 5000): Promise<BookedTrade[]> {
    return this.tradesOf(account, { limit });
  }

  /**
   * The review list without the bulky per-trade detail (checklist, events, flow, warnings, gamma, settings; of the checklist
   * only the location is read, to name it): over a slow
   * link those are ~80% of the bytes, and the detail view loads the full trade from /trade-chart. `settings` is kept
   * on the newest trade only, which the page shows as "what the replays were run with".
   */
  async slimTrades(account: string, limit = 5000): Promise<BookedTrade[]> {
    const rows = await this.trades
      .find({ account }, { projection: { 'checklist.environment': 0, 'checklist.path': 0, 'checklist.confirmation': 0, 'checklist.location.text': 0, events: 0, flow: 0, warnings: 0, gamma: 0, settings: 0 } })
      .sort({ confirmTime: -1 })
      .limit(limit)
      .toArray();
    const trades = rows.map(({ _id, ...t }) => {
      const at = tradeLocation(t);
      return { ...t, ...(at ? { source: at.source, location: at.where } : {}), warnings: [], events: [], checklist: null, settings: {} } as unknown as BookedTrade;
    }).reverse();
    const newest = trades.reduce<BookedTrade | undefined>((a, t) => (!a || t.day >= a.day ? t : a), undefined);
    if (newest) {
      const full = await this.trades.findOne({ _id: `${account}:${newest.key}` }, { projection: { settings: 1 } });
      if (full) newest.settings = full.settings;
    }
    return trades;
  }

  async accounts(): Promise<string[]> {
    // an account with sessions but no trades (a replay that booked nothing) still gets its tab
    const [a, b] = await Promise.all([this.trades.distinct('account'), this.sessions.distinct('account')]);
    return [...new Set([...(a as string[]), ...(b as string[])])];
  }

  async listPresets(): Promise<PresetDoc[]> {
    return this.presets.find({}).sort({ updatedAt: 1 }).toArray();
  }

  async findPreset(name: string, market: PresetMarket): Promise<PresetDoc | null> {
    return this.presets.findOne({ _id: presetId(name, market) });
  }

  async savePreset(name: string, settings: Partial<ArStrategyCfg>, rename?: string, market: PresetMarket = 'futures'): Promise<void> {
    const _id = presetId(name, market);
    // the new one first: a failure in between leaves two copies, never none
    await this.presets.replaceOne({ _id }, { name, market, settings, updatedAt: Date.now() }, { upsert: true });
    if (rename && presetId(rename, market) !== _id) await this.presets.deleteOne({ _id: presetId(rename, market) });
  }

  async deletePreset(name: string, market: PresetMarket = 'futures'): Promise<boolean> {
    return (await this.presets.deleteOne({ _id: presetId(name, market) })).deletedCount > 0;
  }

  /** Switch one preset live (`on` = its settings now) or off (`null`), the others untouched. */
  async setLive(name: string, market: PresetMarket, on: Partial<ArStrategyCfg> | null): Promise<void> {
    await this.control.updateOne({ _id: CONTROL_ID }, { $setOnInsert: { ...DEFAULT_CONTROL, updatedAt: Date.now() } }, { upsert: true });
    // written only over the control it was worked out from, so two switches at once cannot undo each other
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const c = await this.readControl();
      const lives = withLive(c, name, market, on, Date.now());
      const live = lives.find((l) => l.market === 'futures') ?? null;
      const r = await this.control.updateOne({ _id: CONTROL_ID, updatedAt: c.updatedAt }, { $set: { lives, live, updatedAt: Math.max(Date.now(), c.updatedAt + 1) } });
      if (r.matchedCount) return;
    }
    throw new Error('the live presets are being changed from somewhere else: try again');
  }

  async readControl(): Promise<Control> {
    const doc = await this.control.findOne({ _id: CONTROL_ID });
    return { _id: CONTROL_ID, updatedAt: 0, ...DEFAULT_CONTROL, ...(doc ?? {}) };
  }

  async writeControl(patch: Partial<Omit<Control, '_id'>>): Promise<Control> {
    await this.control.updateOne({ _id: CONTROL_ID }, { $set: { ...patch, updatedAt: Date.now() } }, { upsert: true });
    return this.readControl();
  }

  async writeHeartbeat(hb: Heartbeat): Promise<void> {
    await this.heartbeat.replaceOne({ _id: hb._id }, hb, { upsert: true });
  }

  async saveTrade(t: BookedTrade): Promise<void> {
    const _id = `${t.account}:${t.key}`;
    await this.trades.replaceOne({ _id }, { ...t }, { upsert: true });
  }

  async tradesOf(account: string, opts: { day?: string; limit?: number; market?: string } = {}): Promise<BookedTrade[]> {
    const q: Record<string, unknown> = { account };
    if (opts.day) q.day = opts.day;
    if (opts.market) q.market = opts.market;
    const rows = await this.trades
      .find(q)
      .sort({ confirmTime: -1 })
      .limit(opts.limit ?? 200)
      .toArray();
    return rows.map(({ _id, ...t }) => t as BookedTrade).reverse();
  }

  async deleteAccount(account: string): Promise<void> {
    await this.trades.deleteMany({ account });
    await this.sessions.deleteMany({ account });
    await this.heartbeat.deleteMany({ _id: { $regex: `^${account}(:|$)` } });
  }

  async saveSession(
    meta: Omit<StoredSession, '_id' | 'history' | 'live' | 'updatedAt'>,
    data: SessionData,
    withHistory: boolean,
  ): Promise<void> {
    const _id = `${meta.account}:${meta.market}:${meta.day}`;
    const set: Record<string, unknown> = { ...meta, updatedAt: Date.now(), live: pack({ minutes: data.minutes, ticks: data.ticks, gamma: data.gamma ?? [] }) };
    if (withHistory) set.history = pack({ bars5: data.bars5, bars1: data.bars1, daily: data.daily });
    await this.sessions.updateOne({ _id }, { $set: set }, { upsert: true });
  }

  async loadSession(account: string, day: string, market: string): Promise<{ meta: StoredSession; data: SessionData } | null> {
    const doc = await this.sessions.findOne({ _id: `${account}:${market}:${day}` });
    if (!doc) return null;
    type Hist = Pick<SessionData, 'bars5' | 'bars1' | 'daily'>;
    type Live = Pick<SessionData, 'minutes' | 'ticks' | 'gamma'>;
    let storedHist = unpack<Hist>(doc.history);
    let storedLive = unpack<Live>(doc.live);
    if ((!storedHist || !storedLive) && doc.archive) {
      // trimmed after archiving: the payloads are in S3 (null where the archive is not configured, e.g. no bucket set)
      const { readArchive } = await import('./archive.ts');
      const archived = await readArchive(doc.archive).catch((e: unknown) => {
        console.warn(`session archive: ${doc._id} not readable from S3: ${e instanceof Error ? e.message : String(e)}`);
        return null;
      });
      storedHist ??= (archived?.history as Hist | null) ?? null;
      storedLive ??= (archived?.live as Live | null) ?? null;
    }
    const hist = storedHist ?? { bars5: [], bars1: [], daily: [] };
    const live = storedLive ?? { minutes: [], ticks: [] };
    return { meta: doc, data: { day, contract: doc.contract, step: doc.step, ...hist, ...live } };
  }

  /**
   * The ticks of the last session recorded in the week before `day`, for the previous session's value area from ticks.
   * Only the contract traded today counts: before the first day of a new month's future the sessions hold the expired
   * one, at other prices. Undefined when there is none: the candles are used, as in the page's replay (`priorTape` in
   * recorded-futures.server.ts).
   */
  async priorTicks(account: string, day: string, market: string, contractKey: string): Promise<SessionData['ticks'] | undefined> {
    for (let back = 1; back <= 7; back += 1) {
      const earlier = new Date(Date.parse(`${day}T00:00:00Z`) - back * 86_400_000).toISOString().slice(0, 10);
      try {
        // asked first, so another contract's session is not loaded (a few MB, or from S3)
        const same = await this.sessions.findOne({ _id: `${account}:${market}:${earlier}`, 'contract.key': contractKey }, { projection: { _id: 1 } });
        const ticks = same && (await this.loadSession(account, earlier, market))?.data.ticks;
        if (ticks?.length) return ticks;
      } catch {
        /* not readable: the day before it */
      }
    }
    return undefined;
  }
}
