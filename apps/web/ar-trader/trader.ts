import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { type LiveSettings, liveId, livePresets, presetId, presetKeySuffix } from '../lib/tv/ar-presets.ts';
import { sameCfg } from '../lib/tv/ar-shared.ts';
import type { ArStrategyCfg } from '../lib/tv/ar-strategy.ts';
import type { RawTick } from '../lib/tv/bigtrades.ts';
import { autoStep } from '../lib/tv/footprint.ts';
import type { GammaSnap } from '../lib/tv/gamma-history.ts';
import type { Bar } from '../lib/tv/types';
import {
  Book,
  type BookChange,
  type BookCtx,
  type BookedTrade,
  CANDLE_SECS,
  type Contract,
  type Run,
  type SessionData,
  prepareRun,
  crosses,
  hhmmss,
  istDay,
  marketOf,
  resolveCfg,
  sessionOpen,
} from './core.ts';
import type { History } from './history.ts';
import type { FeedMarket } from './proto.ts';
import { type ArStore, type Control, controlCfg, DEFAULT_CONTROL, type Heartbeat } from './store.ts';

/**
 * One trading session of the AR auto paper trader. Fed by the live Upstox feed (main.ts) or a replayed one
 * (replay.ts), and stepped by a clock (`step(nowMs)`, every ~0.5 s): it never reads the wall clock for a decision, so
 * a replay decides exactly as the live service would.
 *
 *   every feed update  the 1-minute candle (the exchange's `I1`) and, for a new last trade, one tick (the recorder's
 *                      format); a trade through a level the book waits on (fill, stop, target) re-runs at once;
 *   every ~1.5 s       `buildRun` + `Book.apply` on the candles so far, the newest one forming: fills, stops, targets,
 *                      breakeven and the trail follow the forming candle as trades arrive; the checklist is current;
 *   each 5-minute close, once all its 1-minute candles are in (`waitingFor`), the same run with that candle complete:
 *                      the only time a new trade can be confirmed (`runArStrategy`'s `formingLast`).
 *
 * Settings and the on/off switch are re-read from Mongo every 10 s; the heartbeat goes out every few seconds.
 *
 * Several presets can be live at once: each has a slot (its settings and its own book), and every run prepares the
 * candles and footprints once and then decides per slot. A preset switched off takes no new trade, but its slot runs,
 * under the settings it had, until its open trade has exited.
 *
 * A trade is only ever run under the settings it was taken with (`BookedTrade.settings`). When a preset's settings
 * change while one is open or resting, the new settings decide the new setups and the old ones run beside them until
 * it is done: its stop and target never move, and its exit is booked, whatever the new settings make of it.
 */

export interface TraderDeps {
  account: string;
  mode: 'live' | 'replay';
  store: ArStore | null;
  /** Also write the session (inputs, trades) to a local gzipped JSON file here. */
  localDir: string | null;
  log: (line: string) => void;
  /** Re-run at most this often while trades arrive (market clock, ms). */
  evalEveryMs: number;
  /** After a 5-minute boundary, wait at least this long before deciding, then until its minutes are in (`waitingFor`). */
  settleMs: number;
  /** I/O cadence on the wall clock. */
  heartbeatEveryMs: number;
  saveEveryMs: number;
  /** Live only: today's 1-minute candles over REST, to fill a minute the feed missed. */
  backfillMinutes?: (key: string) => Promise<Bar[]>;
  tickSource: 'feed' | 'recorded' | 'synthetic' | 'none';
  /** Without a store: trade (true) or only watch. */
  enabledWithoutStore?: boolean;
  wallNow?: () => number;
  /** Live only: read the NIFTY option chain now and return a gamma snapshot (null when the chain is unusable). */
  gammaSnapshot?: () => Promise<GammaSnap | null>;
  /** How often to take one while the market is open (wall clock). */
  gammaEveryMs?: number;
  /** Live only: told of every booked change (Telegram). Must not throw; it is not awaited. */
  notify?: (c: BookChange) => unknown;
  /**
   * Replay only: let footprints estimated from 1-minute bars confirm ('estimates'), for days nobody recorded. Live is
   * always 'ticks' (resolveCfg); the trades say so in `settings.footprint` and `flow.source`.
   */
  footprint?: ArStrategyCfg['footprint'];
}

export interface Declined {
  key: string;
  reason: string;
}

/** One set of settings the trader runs, with its own paper book. */
export interface Slot {
  /** `presetId`; '' = the chart's own settings (no preset live). */
  id: string;
  preset: string | null;
  cfg: ArStrategyCfg;
  book: Book;
  /** Off = no new trades; an open trade is still managed. */
  on: boolean;
  /** When its settings last changed during the session (unix s): setups confirmed before then are not booked. */
  settingsFromS: number;
}

const active = (t: BookedTrade) => t.status === 'open' || t.status === 'working';
const busy = (s: Slot) => s.book.list().some(active);

/** Still to be run: active, or exited on a candle that has only just closed (its last prices can revise the exit). */
const unfinished = (t: BookedTrade, nowS: number) => active(t) || (t.status === 'closed' && t.exitTime != null && nowS <= t.exitTime + CANDLE_SECS + 60);

/** The settings a trade was taken with, complete (one booked by an older release lacks the settings added since). */
const takenWith = (t: BookedTrade): ArStrategyCfg => ({ ...resolveCfg(t.settings, true), footprint: t.settings.footprint ?? 'ticks' });

/** May a second trade open while one is running? As the strategy itself decides it: only with parallel zones. */
const overlaps = (cfg: ArStrategyCfg) => cfg.parallelZones && cfg.allowOverlap;

/** A minute the feed has not sent this long after its 5-minute candle closed is asked for over REST (published ~20 s late). */
const REST_AFTER_MS = 25_000;

export class Trader {
  readonly deps: TraderDeps;
  data!: SessionData;
  slots: Slot[] = [];
  control: Control = { _id: 'nifty', updatedAt: 0, ...DEFAULT_CONTROL };
  startedAtMs = 0;
  bookFromS = 0;
  status: Heartbeat['status'] = 'starting';
  detail = '';
  feedStatus = '—';
  feedConnects = 0;
  segments: Record<string, string> = {};
  lastTickMs: number | null = null;
  lastPrice: number | null = null;
  lastRun: Run | null = null;
  readonly declined: Declined[] = [];
  notes = new Set<string>();
  private readonly minuteMap = new Map<number, Bar>();
  private lastLtt = 0;
  private dirty = false;
  private urgent = false;
  private lastEvalMs = 0;
  private lastFinalBucket = -1;
  private wallHb = 0;
  private wallSave = 0;
  private wallControl = 0;
  private wallGamma = 0;
  private busy = false;

  constructor(deps: TraderDeps) {
    this.deps = deps;
  }

  /** The first live preset's settings and book: what a single-preset reader sees. */
  get cfg(): ArStrategyCfg {
    return this.slots[0]?.cfg ?? resolveCfg(null);
  }
  get book(): Book {
    return this.slots[0]?.book ?? (this.emptyBook ??= new Book());
  }
  private emptyBook?: Book;

  /** Every slot's trades, oldest first. */
  trades(): BookedTrade[] {
    return this.slots.flatMap((s) => s.book.list()).sort((a, b) => a.confirmTime - b.confirmTime);
  }

  private wall(): number {
    return (this.deps.wallNow ?? Date.now)();
  }

  get day(): string {
    return this.data.day;
  }

  async init(a: {
    contract: Contract;
    history: History;
    day: string;
    nowMs: number;
    resume?: Pick<SessionData, 'minutes' | 'ticks' | 'gamma'> | null;
    /** The previous recorded session's ticks, for the previous-session value area (`sessionProfile: 'ticks'`). */
    priorTicks?: SessionData['ticks'];
    /** Gamma snapshots already recorded (the last few days). */
    gamma?: GammaSnap[];
  }) {
    const open = sessionOpen(a.day);
    const st = this.deps.store;
    if (st) this.control = await st.readControl();
    const before = (b: Bar) => b.time < open;
    const bars5 = a.history.bars5.filter(before);
    this.data = {
      day: a.day,
      contract: a.contract,
      step: autoStep(bars5),
      bars5,
      bars1: a.history.bars1.filter(before),
      // a daily candle dated today would be look-ahead for the AVR's ATR
      daily: a.history.daily.filter((b) => istDay(b.time) < a.day),
      minutes: [],
      ticks: [...(a.resume?.ticks ?? [])],
      gamma: mergeSnaps(a.gamma ?? [], a.resume?.gamma ?? []),
      priorTicks: a.priorTicks,
    };
    for (const m of [...a.history.bars1.filter((b) => b.time >= open && istDay(b.time) === a.day), ...(a.resume?.minutes ?? [])]) this.minuteMap.set(m.time, m);
    this.lastLtt = this.data.ticks.at(-1)?.t ?? 0;
    this.applyControl(st ? await st.tradesOf(this.deps.account, { day: a.day, market: this.market }) : []);
    this.startedAtMs = a.nowMs;
    this.bookFromS = Math.floor(a.nowMs / 1000);
    this.status = 'waiting';
    this.detail = 'waiting for the market';
    this.deps.log(
      `${a.contract.symbol} (${a.contract.key}, lot ${a.contract.lotSize}, expires ${a.contract.expiry}) · ${a.day} · ` +
        `${bars5.length} 5m / ${this.data.bars1.length} 1m candles of history · footprint row ${this.data.step} · ` +
        `auto ${this.enabled() ? 'ON' : 'OFF'} · ${this.slots.filter((s) => s.on).map((s) => s.preset ?? 'the chart’s settings').join(', ') || 'no preset live'} · ` +
        `${this.trades().length} trade(s) already booked today · ` +
        `${this.data.gamma?.length ?? 0} gamma snapshot(s)`,
    );
    await this.save(true);
  }

  /** The future this trader books ("NIFTY"): from its contract, so known once `init` has run. */
  get market(): string {
    return this.data ? marketOf(this.data.contract.symbol) : '';
  }

  /**
   * The panel's switch. A replay uses it too, as it stood when the replay started (with the chart's settings): a
   * replay with the switch off books nothing, like the live service would. Without a store a replay always trades.
   */
  enabled(): boolean {
    if (this.deps.mode === 'replay' && !this.deps.store) return true;
    return this.deps.store ? this.control.enabled : (this.deps.enabledWithoutStore ?? true);
  }

  /** What should run now: every live futures preset, or the chart's settings when none was ever made live. */
  private wanted(): { id: string; preset: string | null; live: LiveSettings | null }[] {
    if (!this.control.lives && !this.control.live) return [{ id: '', preset: null, live: null }];
    return livePresets(this.control, 'futures').map((live) => ({ id: liveId(live), preset: live.name, live }));
  }

  private resolve(live: LiveSettings | null): ArStrategyCfg {
    const cfg = resolveCfg(controlCfg({ ...this.control, live }), !!live);
    if (this.deps.mode === 'replay' && this.deps.footprint) cfg.footprint = this.deps.footprint;
    return cfg;
  }

  /** Bring the slots in line with the control. `booked`: today's trades, when the session starts (or resumes). */
  private applyControl(booked?: BookedTrade[]) {
    const nowS = Math.floor(this.wall() / 1000);
    const own = (id: string) => (booked ?? []).filter((t) => (t.preset ? presetId(t.preset) : '') === id);
    const wanted = this.wanted();
    for (const w of wanted) {
      const cfg = this.resolve(w.live);
      const slot = this.slots.find((s) => s.id === w.id);
      if (!slot) {
        this.slots.push({ ...w, cfg, book: new Book(own(w.id)), on: true, settingsFromS: booked ? 0 : nowS });
        if (!booked) this.deps.log(`${w.preset ?? 'the chart’s settings'}: live from the next confirmed setup`);
      } else {
        const changed = JSON.stringify(cfg) !== JSON.stringify(slot.cfg);
        if (!changed && slot.on) continue;
        slot.settingsFromS = nowS;
        slot.cfg = cfg;
        this.deps.log(`${w.preset ?? 'the chart’s settings'}: ${slot.on ? 'settings changed' : 'live again'}; setups confirmed before now are not booked${busy(slot) ? '; its open trade keeps the settings it was taken with' : ''}`);
        slot.on = true;
      }
      this.dirty = true;
    }
    // a preset switched off before a restart still has its open trade to manage, with the settings it was taken with
    for (const t of booked ?? []) {
      const id = t.preset ? presetId(t.preset) : '';
      if ((t.status !== 'open' && t.status !== 'working') || this.slots.some((s) => s.id === id)) continue;
      this.slots.push({ id, preset: t.preset ?? null, cfg: takenWith(t), book: new Book(own(id)), on: false, settingsFromS: 0 });
    }
    for (const s of this.slots) {
      if (!s.on || wanted.some((w) => w.id === s.id)) continue;
      s.on = false;
      this.deps.log(`${s.preset ?? 'the chart’s settings'}: switched off, no new trades${busy(s) ? '; its open trade is managed to the exit' : ''}`);
    }
    // the live ones first, in their order: `cfg` and `book` read the first
    this.slots.sort((a, b) => rank(wanted, a) - rank(wanted, b));
    const noGamma = 'gamma levels and targets are on, but this run records no gamma snapshots: gamma does nothing';
    if (this.slots.some((s) => s.cfg.gamma !== 'off') && !this.deps.gammaSnapshot && this.deps.mode !== 'replay') this.notes.add(noGamma);
    else this.notes.delete(noGamma);
  }

  /** One feed update for the traded contract. */
  onMarket(m: FeedMarket, _recvMs: number): void {
    if (!this.data) return;
    const open = sessionOpen(this.day);
    for (const c of m.ohlc) {
      if (c.interval !== 'I1' || !(c.ts > 0)) continue;
      const time = Math.floor(c.ts / 1000);
      if (time < open || istDay(time) !== this.day) continue;
      const prev = this.minuteMap.get(time);
      if (prev && prev.open === c.open && prev.high === c.high && prev.low === c.low && prev.close === c.close && prev.volume === c.vol) continue;
      this.minuteMap.set(time, { time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.vol });
      this.dirty = true;
    }
    const l = m.ltpc;
    if (!l || !(l.ltp > 0) || !(l.ltt > 0)) return;
    if (l.ltt < open * 1000 || istDay(l.ltt / 1000) !== this.day) return; // yesterday's last trade (snapshot at connect)
    this.lastPrice = l.ltp;
    this.lastTickMs = Math.max(this.lastTickMs ?? 0, l.ltt);
    if (l.ltt === this.lastLtt || m.vtt == null) return; // the same trade again
    this.lastLtt = l.ltt;
    const q = m.quotes[0];
    const tick: RawTick = {
      t: l.ltt,
      p: l.ltp,
      q: l.ltq,
      v: m.vtt,
      bp: q && q.bidP > 0 ? q.bidP : null,
      bq: q && q.bidP > 0 ? q.bidQ : null,
      ap: q && q.askP > 0 ? q.askP : null,
      aq: q && q.askP > 0 ? q.askQ : null,
    };
    this.data.ticks.push(tick);
    this.dirty = true;
    if (this.slots.some((s) => crosses(s.book, l.ltp, this.day))) this.urgent = true;
  }

  setFeed(status: string, connects: number) {
    this.feedStatus = status;
    this.feedConnects = connects;
  }

  /** Called every ~0.5 s with the market clock. */
  async step(nowMs: number): Promise<void> {
    if (this.busy || !this.data) return;
    this.busy = true;
    try {
      const wall = this.wall();
      // a replay keeps the switch and settings it started with (read in init): a change on the chart mid-replay would
      // otherwise apply to part of the day
      if (this.deps.store && this.deps.mode !== 'replay' && wall - this.wallControl >= 10_000) {
        this.wallControl = wall;
        try {
          this.control = await this.deps.store.readControl();
          this.applyControl();
        } catch (e) {
          this.deps.log(`control read failed: ${String(e)}`);
        }
      }
      const open = sessionOpen(this.day) * 1000;
      if (nowMs >= open && this.status === 'waiting' && this.lastTickMs != null) {
        this.status = 'running';
        this.detail = '';
      }
      const bucket = Math.floor((nowMs - this.deps.settleMs - open) / (CANDLE_SECS * 1000));
      let waiting = this.waitingFor(nowMs);
      if (waiting != null && this.deps.backfillMinutes && nowMs >= waiting * 1000 + REST_AFTER_MS) {
        // REST is the last word: a minute it does not have either had no trade
        await this.backfill();
        waiting = null;
      }
      const final = waiting == null && nowMs - this.deps.settleMs >= open && bucket !== this.lastFinalBucket && this.minuteMap.size > 0;
      if (final || this.urgent || (this.dirty && nowMs - this.lastEvalMs >= this.deps.evalEveryMs)) await this.evaluate(nowMs, final ? bucket : null, waiting);
      const gammaEvery = this.deps.gammaEveryMs ?? 15 * 60_000;
      const inSession = nowMs >= open - 10 * 60_000 && nowMs < open + (6 * 60 + 15) * 60_000;
      if (this.deps.gammaSnapshot && inSession && wall - this.wallGamma >= gammaEvery) {
        this.wallGamma = wall;
        await this.takeGamma(nowMs);
      }
      if (wall - this.wallHb >= this.deps.heartbeatEveryMs) {
        this.wallHb = wall;
        await this.heartbeat(nowMs);
      }
      if (wall - this.wallSave >= this.deps.saveEveryMs) {
        this.wallSave = wall;
        await this.save(false);
      }
    } finally {
      this.busy = false;
    }
  }

  /**
   * Read the option chain and keep the snapshot (the strategy uses it from the next candle that closes after it).
   * Gamma levels are trade locations and targets since 2026-11-28, so the snapshot is stamped no earlier than one
   * second after this step's clock: a candle that closed at or before this step was (or may have been) decided
   * without it, and the replay check, which re-runs everything at once, must not hand it this snapshot either.
   */
  private async takeGamma(nowMs: number) {
    try {
      const snap = await this.deps.gammaSnapshot!();
      if (!snap) {
        this.notes.add('gamma: the last option-chain read gave no levels');
        return;
      }
      snap.asOf = Math.max(snap.asOf, Math.floor(nowMs / 1000) + 1);
      this.data.gamma = mergeSnaps(this.data.gamma ?? [], [snap]);
      this.dirty = true;
      const flip = snap.all.flip != null ? (snap.all.flip * snap.scale).toFixed(2) : 'none';
      this.deps.log(`gamma snapshot: flip ${flip}, ${snap.expiries.length} expiries`);
      if (this.deps.store) await this.deps.store.saveGamma(snap);
    } catch (e) {
      this.deps.log(`gamma snapshot failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /**
   * The close (unix s) of the 5-minute candle that has just ended but may not be decided yet; null = nothing to wait for.
   *
   * The feed sends a minute's candle only with the first update after that minute, so right after the close the last
   * minute is missing: seconds for a busy future, 14 s for a quiet one. A candle decided without it can confirm a trade
   * the whole candle does not (2026-12-29: TCS short booked 34 ms after the close, HINDALCO long after 3.2 s; neither
   * was a setup once the minute arrived). Until every minute is in, the candle stays a forming one: open trades are
   * followed, nothing new is confirmed. `step` stops the wait with a REST read (`REST_AFTER_MS`).
   */
  private waitingFor(nowMs: number): number | null {
    const open = sessionOpen(this.day);
    const bucket = Math.floor((nowMs / 1000 - open) / CANDLE_SECS);
    if (bucket < 1 || bucket === this.lastFinalBucket || !this.minuteMap.size) return null;
    const close = open + bucket * CANDLE_SECS;
    if (nowMs < close * 1000 + this.deps.settleMs) return close;
    return this.deps.backfillMinutes && this.missingMinutes(close - CANDLE_SECS).length ? close : null;
  }

  /** Fill minutes the feed missed from the REST candles (live only), then the next run uses them. */
  private async backfill() {
    const get = this.deps.backfillMinutes;
    if (!get) return;
    try {
      const open = sessionOpen(this.day);
      let added = 0;
      for (const b of await get(this.data.contract.key)) {
        if (b.time < open || istDay(b.time) !== this.day || this.minuteMap.has(b.time)) continue;
        this.minuteMap.set(b.time, b);
        added += 1;
      }
      if (added) {
        this.deps.log(`backfilled ${added} minute(s) the feed missed, from the REST candles`);
        this.notes.add(`${added} minute candle(s) came from REST, not the feed`);
        this.dirty = true;
      }
    } catch (e) {
      this.deps.log(`backfill failed: ${String(e)}`);
    }
  }

  private missingMinutes(bucketStartS: number): number[] {
    const out: number[] = [];
    for (let t = bucketStartS; t < bucketStartS + CANDLE_SECS; t += 60) if (!this.minuteMap.has(t)) out.push(t);
    return out;
  }

  /** The candles and footprints as of now, and the strategy over them for any settings. */
  private prepare(nowS: number) {
    return prepareRun(this.data, nowS, { syntheticTicks: this.deps.tickSource === 'synthetic' });
  }

  /** `waiting`: the close of a candle still missing a minute (`waitingFor`): the run stops a second before it. */
  async evaluate(nowMs: number, finalBucket: number | null, waiting: number | null = null): Promise<Run | null> {
    this.data.minutes = [...this.minuteMap.values()].sort((a, b) => a.time - b.time);
    if (!this.data.minutes.length) return null;
    const nowS = waiting != null ? waiting - 1 : Math.floor(nowMs / 1000);
    if (finalBucket != null) this.lastFinalBucket = finalBucket;
    const { run: decide, ...inputs } = this.prepare(nowS);
    this.lastRun = null;
    let older: Run | null = null;
    for (const slot of this.slots) {
      // trades taken with other settings than the slot's now: each under its own, before anything new is decided
      const others: { cfg: ArStrategyCfg; trades: BookedTrade[] }[] = [];
      for (const t of slot.book.list()) {
        if (t.settings === slot.cfg) continue;
        const cfg = takenWith(t);
        if (sameCfg(cfg, slot.cfg)) continue;
        const same = others.find((o) => sameCfg(o.cfg, cfg));
        if (same) same.trades.push(t);
        else others.push({ cfg, trades: [t] });
      }
      for (const o of others) {
        const only = new Set(o.trades.filter((t) => unfinished(t, nowS)).map((t) => t.key));
        if (!only.size) continue;
        const run: Run = { ...inputs, result: decide(o.cfg) };
        older ??= run;
        await this.bookSlot(slot, run, nowMs, { cfg: o.cfg, only });
      }
      const theirs = others.flatMap((o) => o.trades);
      const skip = new Set(theirs.map((t) => t.key));
      if (!slot.on && !slot.book.list().some((t) => !skip.has(t.key) && unfinished(t, nowS))) continue;
      const run: Run = { ...inputs, result: decide(slot.cfg) };
      this.lastRun ??= run;
      const hold = theirs.some(active) && !overlaps(slot.cfg) ? 'a trade taken before the settings changed is still open' : null;
      await this.bookSlot(slot, run, nowMs, { skip, hold });
    }
    this.lastRun ??= older;
    this.lastEvalMs = nowMs;
    this.dirty = false;
    this.urgent = false;
    return this.lastRun;
  }

  /** One slot's decisions into its book, each change logged, announced and saved. */
  private async bookSlot(slot: Slot, run: Run, nowMs: number, how: Partial<Pick<BookCtx, 'cfg' | 'only' | 'skip' | 'hold'>>): Promise<void> {
    const { changes, declined } = slot.book.apply(run, {
      nowMs,
      account: this.deps.account,
      day: this.day,
      contract: this.data.contract,
      cfg: slot.cfg,
      preset: slot.preset,
      keySuffix: presetKeySuffix(slot.id),
      lots: Math.max(1, Math.round(this.control.lots || 1)),
      enabled: this.enabled() && slot.on,
      bookFromS: this.bookFromS,
      settingsFromS: slot.settingsFromS,
      ...how,
    });
    for (const d of declined) {
      this.declined.push(d);
      this.deps.log(`not booked ${d.key}: ${d.reason}`);
    }
    for (const c of changes) {
      for (const e of c.events) this.deps.log(`${hhmmss(nowMs)} ${c.trade.dir} ${c.trade.key}: ${e.text}`);
      if (this.deps.notify) {
        try {
          void Promise.resolve(this.deps.notify(c)).catch(() => {});
        } catch {
          /* a notifier never stops the trader */
        }
      }
      if (this.deps.store) {
        try {
          await this.deps.store.saveTrade(c.trade);
        } catch (e) {
          this.deps.log(`trade save failed: ${String(e)}`);
        }
      }
    }
  }

  async heartbeat(nowMs: number, status?: Heartbeat['status'], detail?: string): Promise<void> {
    if (status) this.status = status;
    if (detail != null) this.detail = detail;
    const run = this.lastRun;
    const read = run?.result.reads.at(-1);
    const count = (list: BookedTrade[], status: BookedTrade['status']) => list.filter((t) => t.day === this.data?.day && t.status === status).length;
    const trades = this.trades();
    const hb: Heartbeat = {
      _id: `${this.deps.account}:${this.market}`,
      mode: this.deps.mode,
      status: this.status,
      detail: this.detail,
      at: this.wall(),
      clockMs: nowMs,
      startedAt: this.startedAtMs,
      pid: process.pid,
      contract: this.data?.contract ?? null,
      feed: this.feedStatus,
      feedConnects: this.feedConnects,
      lastTickMs: this.lastTickMs,
      lastPrice: this.lastPrice,
      ticks: this.data?.ticks.length ?? 0,
      checklist: read?.checks ?? null,
      checklistFor: run ? (run.bars.at(-1)?.time ?? null) : null,
      enabled: this.enabled(),
      openTrades: count(trades, 'open'),
      working: count(trades, 'working'),
      presets: this.slots.flatMap((s) => (s.preset && (s.on || busy(s)) ? [{ name: s.preset, on: s.on, openTrades: count(s.book.list(), 'open'), working: count(s.book.list(), 'working') }] : [])),
      afterTarget: true,
      cfg: this.cfg,
      step: this.data?.step ?? null,
      tickCandles: run?.tickCandles ?? 0,
      notes: [...this.notes],
    };
    if (this.deps.store) {
      try {
        await this.deps.store.writeHeartbeat(hb);
      } catch (e) {
        this.deps.log(`heartbeat failed: ${String(e)}`);
      }
    }
  }

  async save(withHistory: boolean): Promise<void> {
    if (!this.data) return;
    this.data.minutes = [...this.minuteMap.values()].sort((a, b) => a.time - b.time);
    const meta = {
      account: this.deps.account,
      market: this.market,
      mode: this.deps.mode,
      day: this.day,
      contract: this.data.contract,
      step: this.data.step,
      startedAt: this.startedAtMs,
      bookFromS: this.bookFromS,
      tickSource: this.deps.tickSource,
    };
    if (this.deps.store) {
      try {
        await this.deps.store.saveSession(meta, this.data, withHistory);
      } catch (e) {
        this.deps.log(`session save failed: ${String(e)}`);
      }
    }
    if (this.deps.localDir) {
      try {
        mkdirSync(this.deps.localDir, { recursive: true });
        const file = path.join(this.deps.localDir, `${this.deps.account}-${this.market}-${this.day}.json.gz`);
        const body = { meta, cfg: this.cfg, data: this.data, trades: this.trades(), declined: this.declined };
        writeFileSync(file, gzipSync(Buffer.from(JSON.stringify(body))));
      } catch (e) {
        this.deps.log(`local save failed: ${String(e)}`);
      }
    }
  }

  /** End of session: the last candle as complete, everything saved. */
  async finish(nowMs: number, status: Heartbeat['status'] = 'stopped', detail = 'session over'): Promise<void> {
    if (this.data && this.minuteMap.size) await this.evaluate(nowMs, Math.floor((nowMs - sessionOpen(this.day) * 1000) / (CANDLE_SECS * 1000)) + 1);
    await this.save(false);
    await this.heartbeat(nowMs, status, detail);
  }
}

const rank = (wanted: { id: string }[], s: Slot) => {
  const i = wanted.findIndex((w) => w.id === s.id);
  return i < 0 ? wanted.length : i;
};

/** Snapshots from both lists, one per read time, oldest first. */
export function mergeSnaps(a: GammaSnap[], b: GammaSnap[]): GammaSnap[] {
  const by = new Map<number, GammaSnap>();
  for (const x of [...a, ...b]) by.set(x.asOf, x);
  return [...by.values()].sort((x, y) => x.asOf - y.asOf);
}
