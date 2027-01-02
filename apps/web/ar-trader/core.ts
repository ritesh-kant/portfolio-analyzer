import { avrDays, dailyAtrByDay, nseFrontMonthSince, sessionBoxes } from '../lib/tv/ar.ts';
import { marketOf } from '../lib/tv/ar-auto.ts';
import { sameCfg } from '../lib/tv/ar-shared.ts';
import {
  type ArPendingOrder,
  type ArStrategyCfg,
  type ArStrategyResult,
  type ArTrade,
  type StopMove,
  type Check,
  type StepKey,
  arStrategyDefaults,
  migrateLocations,
  runArStrategy,
  tradeClock,
} from '../lib/tv/ar-strategy.ts';
import type { RawTick } from '../lib/tv/bigtrades.ts';
import { buildFootprints } from '../lib/tv/footprint.ts';
import type { GammaSnap } from '../lib/tv/gamma-history.ts';
import { bucketStart } from '../lib/tv/futures-live.ts';
import { NEW_YORK, deltaByKey, deltaWindow, isDeltaKey } from '../lib/tv/delta-market.ts';
import { usDst } from '../lib/tv/mcx-hours.ts';
import { stackedZones } from '../lib/tv/stacked-imbalance.ts';
import { costPoints, grossPoints } from '../lib/tv/strategy-tester.ts';
import { wallClock } from '../lib/tv/timeframes.ts';
import { type TickFootprint, type TickSeries, buildTickFootprints, mergeFootprints, volumeSteps, withoutRecovered, withoutSpreadVolume } from '../lib/tv/tick-footprint.ts';
import type { Bar, FootprintCandle } from '../lib/tv/types';

/**
 * The AR auto trader's pure core: the inputs it recorded → the strategy run → the paper book. No I/O, no clock: the
 * live service and the replay check (`replay-check.ts`) both call `buildRun`, so a trade the service booked can be
 * reproduced from what it recorded.
 *
 * Inputs are built exactly as the chart builds them for `NIFTY1!.NFO` on 5 minutes (components/tv/tv-chart.tsx):
 * 5-minute candles, a footprint per candle (recorded ticks where they cover the candle, else estimated from the
 * 1-minute candles), stacked-imbalance zones from those footprints at their defaults (3×, 3 rows), the AVR levels from
 * 20-day daily ATR, `volumeSince` = the previous monthly expiry, and the gamma snapshots the service recorded itself
 * (`SessionData.gamma`; the chart reads the Mac's recorder instead. Since 2026-11-28 the default is `gamma: 'levels'`,
 * where gamma levels are trade locations and targets from a snapshot at most `gammaFresh` minutes old, so the chart
 * and the service can take different trades when their snapshots differ; with `gamma: 'off'` they only label trades).
 */

export const NSE_TZ = 'Asia/Kolkata';
export const CANDLE_SECS = 300;
const IST = 19_800;

export interface Contract {
  /** Chart symbol of the contract, e.g. NIFTY26DECFUT.NFO (the service trades `NIFTY1!.NFO`, the front month). */
  symbol: string;
  key: string;
  /** Expiry day, YYYY-MM-DD (IST). */
  expiry: string;
  lotSize: number;
  tickSize: number;
  /** Non-NSE contracts (the local NQ trader, ar-trader/nq.ts): the chart symbol ("NQ=F"; else `<market>1!.NFO`),
   *  money per point per contract (NQ $20; else 1 = ₹ per point per unit) and the currency sign (else ₹). */
  chartSymbol?: string;
  pointValue?: number;
  currency?: string;
}

/** Everything one session's decisions depend on. Recorded by the service; the replay check re-runs it. */
export interface SessionData {
  /** IST day traded, YYYY-MM-DD. */
  day: string;
  contract: Contract;
  /** Footprint row size, fixed for the session (the chart's auto step, from the history at start). */
  step: number;
  /** 5-minute candles before the session (the chart's 60-day window, fixed at start). */
  bars5: Bar[];
  /** 1-minute candles before the session, back to the contract's listing. */
  bars1: Bar[];
  daily: Bar[];
  /** The session's own 1-minute candles: the exchange's (`I1` in the feed), REST-backfilled where the feed missed one. */
  minutes: Bar[];
  /** Feed updates, one per new last trade (the tick recorder's format). */
  ticks: RawTick[];
  /**
   * NIFTY gamma snapshots (`lib/tv/gamma-history.ts`), oldest first: the service records one every 15 minutes. The
   * strategy reads, at each candle, the newest one taken before that candle closed (no look-ahead), as the chart does
   * with the Mac's recorded snapshots.
   */
  gamma?: GammaSnap[];
  /**
   * The previous recorded session's ticks (the trader's own tape of the day before), for the previous-session value
   * area with `sessionProfile: 'ticks'`. Never saved with the session; empty or absent = the candles are used.
   */
  priorTicks?: RawTick[];
}

/** An MCX future's Upstox instrument key (MCX_FO|…). */
/**
 * Whether the ticks of this contract must be cleaned of calendar-spread volume: NSE futures. A cash stock has no spreads, and
 * MCX was never measured.
 */
export const hasSpreadVolume = (key: string | undefined) => !!key && key.startsWith('NSE_FO|');
export const isMcxKey = (key: string | undefined) => !!key && key.startsWith('MCX_FO|');

/**
 * The trading session's open and close on `day`, unix seconds. NSE (default): 09:15 to 15:30 IST. MCX non-agri
 * futures (gold, silver, crude): 09:00 to 23:30 IST, to 23:55 while the US is on daylight saving (MCX follows it so
 * the session covers the COMEX close; assumed from the exchange's circulars, not read from a feed). Delta (Bitcoin,
 * Ether, gold): the US futures day, 18:00 the evening before to 17:00 New York.
 */
export function sessionWindow(day: string, key?: string): { open: number; close: number } {
  if (isDeltaKey(key)) return deltaWindow(day);
  if (isMcxKey(key)) {
    const open = Date.parse(`${day}T09:00:00+05:30`) / 1000;
    return { open, close: Date.parse(`${day}T${usDst(day) ? '23:55' : '23:30'}:00+05:30`) / 1000 };
  }
  const open = Date.parse(`${day}T09:15:00+05:30`) / 1000;
  return { open, close: open + 375 * 60 };
}

/** 09:15 IST on `day` (MCX key: 09:00), unix seconds. */
export function sessionOpen(day: string, key?: string): number {
  return sessionWindow(day, key).open;
}
/** The session's close on `day`, unix seconds. */
export const sessionClose = (day: string, key?: string) => sessionWindow(day, key).close;
export const istDay = (unixS: number) => new Date((unixS + IST) * 1000).toISOString().slice(0, 10);
export const istMinute = (unixS: number) => {
  const d = new Date((unixS + IST) * 1000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
export const hhmmss = (ms: number) => new Date(ms + IST * 1000).toISOString().slice(11, 19);

/** Today's 5-minute candles from 1-minute ones, anchored at 09:15 like Upstox's. */
export function fiveMinute(minutes: Bar[]): Bar[] {
  const out: Bar[] = [];
  let cur: Bar | null = null;
  for (const m of minutes) {
    const t = bucketStart(m.time, CANDLE_SECS);
    if (cur && cur.time === t) {
      cur.high = Math.max(cur.high, m.high);
      cur.low = Math.min(cur.low, m.low);
      cur.close = m.close;
      cur.volume += m.volume;
    } else {
      cur = { time: t, open: m.open, high: m.high, low: m.low, close: m.close, volume: m.volume };
      out.push(cur);
    }
  }
  return out;
}

/** The strategy's settings for NSE: the chart's NSE defaults, the shared AR Strategy settings on top. */
export function resolveCfg(saved: Partial<ArStrategyCfg> | null | undefined, keepFlowRule = false): ArStrategyCfg {
  // gamma is fixed ('levels') since 2026-11-29: a `gamma` stored before then is ignored
  // so are `dropSpreadVolume`, `fullTicks` and `flatExact` (always on since 2026-12-31): an off saved before then is ignored
  const { gamma: _old, dropSpreadVolume: _spread, fullTicks: _full, flatExact: _flat, ...rest } = saved ?? {};
  void _old;
  void _spread;
  void _full;
  void _flat;
  // the trader confirms only on recorded ticks, whatever the chart's exploration switch says (2026-11-30)
  // 'range', its v2 'range2' and 'minute' are chart-only test rules (2026-12-02 / 12-20 / 12-23): the trader keeps the decision tree
  // (a saved preset made live keeps its rule: the operator chose it on purpose, 2026-12-17)
  const flowRule = (rest.flowRule === 'range' || rest.flowRule === 'range2' || rest.flowRule === 'minute') && !keepFlowRule ? 'tree' : rest.flowRule;
  // a control or preset saved before the nested location model (2026-12-19) keeps its old locations (`migrateLocations`)
  // `stations`, which moves the stop inside a candle, is for the chart and replay only (2026-12-30); what happens at the
  // target (`afterTarget`) is each preset's own (2027-01-02)
  return { ...arStrategyDefaults(NSE_TZ), ...migrateLocations(rest), ...(flowRule ? { flowRule } : {}), footprint: 'ticks', continuation: 'off', stations: 'off' };
}

export interface Run {
  bars: Bar[];
  footprints: (FootprintCandle | null)[];
  result: ArStrategyResult;
  /** The newest candle is still forming at `nowS`. */
  formingLast: boolean;
  /** Index of the session's first candle. */
  firstToday: number;
  /** Candles whose footprint came from the recorded ticks. */
  tickCandles: number;
  /** The session's 1-minute candles that have closed, and the clock its hours are on: to follow a dropped trade. */
  minutes?: Bar[];
  timeZone?: string;
}

const histFps = new WeakMap<Bar[], { step: number; open: number; n: number; fps: (FootprintCandle | null)[] }>();

/**
 * The chart's inputs from what was recorded, then `runArStrategy`. `nowS` decides whether the last candle is forming.
 * `syntheticTicks` (the `--synthetic-ticks` plumbing replay): its made-up ticks build footprints but are not recorded
 * order flow, so they lose the 'ticks' mark and can never confirm a trade (only recorded ticks do).
 */
export function buildRun(data: SessionData, cfg: ArStrategyCfg, nowS: number, syntheticTicks = false): Run {
  const { run, ...inputs } = prepareRun(data, nowS, { syntheticTicks });
  return { ...inputs, result: run(cfg) };
}

/** The volume steps of a session's prior-day ticks, built once per array (a trader re-prepares every second). */
const priorStepsMemo = new WeakMap<RawTick[], TickSeries['steps']>();
export function priorSteps(ticks: RawTick[] | undefined): TickSeries['steps'] | undefined {
  if (!ticks?.length) return undefined;
  let steps = priorStepsMemo.get(ticks);
  if (!steps) {
    steps = volumeSteps(ticks).steps;
    priorStepsMemo.set(ticks, steps);
  }
  return steps;
}

/** Prepare the same candle and footprint inputs once when comparing multiple settings on a session. */
export function prepareRun(
  data: SessionData,
  nowS: number,
  /** `stackRatio`: the stacked-imbalance ratio when the settings give none (the run's `cfg.stackRatio` wins; 3 live). */
  { syntheticTicks = false, recordedOnly = false, stackRatio = 3 } = {},
) {
  const open = sessionOpen(data.day, data.contract.key);
  const minutes = data.minutes.filter((m) => m.time >= open && m.time <= nowS).sort((a, b) => a.time - b.time);
  const before5 = data.bars5.filter((b) => b.time < open);
  const today5 = fiveMinute(minutes);
  const bars = [...before5, ...today5];
  const last = bars[bars.length - 1];
  const formingLast = !!last && last.time + CANDLE_SECS > nowS;
  const cut = (nowS + 1) * 1000;
  const ticks = data.ticks.filter((k) => k.t < cut);
  const series = ticks.length ? volumeSteps(ticks) : null;
  // every candle the recording holds completely; an old trade checked again reads them without the ones only `full` finds (`fullTicks: false`)
  const built = series
    ? buildTickFootprints(bars, series, CANDLE_SECS, data.step, !recordedOnly, true)
    : bars.map(() => null);
  const allTickFps: (TickFootprint | null)[] = syntheticTicks
    ? built.map((f) => {
        if (!f) return null;
        const copy = { ...f } as Partial<typeof f>;
        delete copy.source;
        return copy as typeof f;
      })
    : built;
  const tickFps = withoutRecovered(allTickFps);
  let estimated: (FootprintCandle | null)[] | null = null;
  if (!recordedOnly) {
    // Each candle's estimate reads only its own minutes, so the final history is built once per session.
    let hist = histFps.get(data.bars1);
    if (!hist || hist.step !== data.step || hist.open !== open || hist.n !== before5.length) {
      hist = { step: data.step, open, n: before5.length, fps: buildFootprints(before5, data.bars1.filter((b) => b.time < open), CANDLE_SECS, data.step, false) };
      histFps.set(data.bars1, hist);
    }
    estimated = [...hist.fps, ...buildFootprints(today5, minutes, CANDLE_SECS, data.step, formingLast)];
  }
  const merged = (ticksFp: (FootprintCandle | null)[]) => (estimated ? mergeFootprints(estimated, ticksFp) : ticksFp);
  const footprints = merged(allTickFps);
  // stacks per ratio, built once each: a backtest variant's `stackRatio` (Compare → Recorded futures) gets its own,
  // where one 3:1 set built here used to be reused for every variant (2026-12-16)
  type Stacks = { zones: ReturnType<typeof stackedZones>; covered: boolean[] } | undefined;
  const viewOf = (fps: (FootprintCandle | null)[], steps?: TickSeries['steps'], recorded = fps) => {
    const covered = recorded.map((f) => f != null);
    const any = covered.some(Boolean);
    const byRatio = new Map<number, Stacks>();
    const stacksFor = (ratio: number) => {
      if (!byRatio.has(ratio)) byRatio.set(ratio, any ? { zones: stackedZones(bars, fps, { ratio, minRows: 3 }), covered } : undefined);
      return byRatio.get(ratio);
    };
    return { steps, footprints: any ? fps : undefined, stacksFor };
  };
  // What a setting reads: the footprints as recorded, without calendar-spread volume (`dropSpreadVolume`), with every fully
  // recorded candle (`fullTicks`), or both. Each is built once, when a setting first asks for it.
  const views = new Map<string, ReturnType<typeof viewOf>>();
  const view = (clean: boolean, full: boolean) => {
    const key = `${clean}|${full}`;
    let hit = views.get(key);
    if (!hit) {
      const recorded = full ? allTickFps : tickFps;
      const all = merged(recorded);
      if (clean && series) {
        // closed minutes only: the forming minute's candle may be behind the ticks, so that minute stays as it is
        const steps = withoutSpreadVolume(series.steps, minutes.filter((m) => m.time + 60 <= nowS));
        const fps = buildTickFootprints(bars, { ...series, steps }, CANDLE_SECS, data.step, !recordedOnly, true);
        // whether the opening candle was recorded completely is judged on the cleaned volume: spread volume can hide a hole
        const kept = recorded.map((f, i) => (f?.recovered && !fps[i] ? null : f));
        const covered = merged(kept);
        hit = viewOf(covered.map((f, i) => (kept[i] ? fps[i]! : f)), steps, covered);
      } else hit = viewOf(all, series?.steps);
      views.set(key, hit);
    }
    return hit;
  };
  // the clock the strategy's trade window, flat time and days are on
  const delta = deltaByKey(data.contract.key);
  const timeZone = delta ? NEW_YORK : NSE_TZ;
  const boxes = sessionBoxes(bars, timeZone);
  const avr = data.daily.length ? avrDays(bars, boxes, dailyAtrByDay(data.daily, timeZone, 20)) : [];
  // the trader books without slippage (a paper fill is at its price): charges only, as /ar-auto prices them
  const nse = data.contract.currency == null || data.contract.currency === '₹';
  const costCfg = { instrument: delta ? delta.costs : nse ? (isMcxKey(data.contract.key) ? 'MCXFUT' : 'NSEFUT') : 'NQ', contracts: 1, commission: null, slipTicks: 0, lot: nse ? data.contract.lotSize : null };
  /**
   * `prior`: the previous session's volume steps when the caller loaded them itself (defaults to `data.priorTicks`).
   * `decisionsOnly`: the same trades without the per-candle checklists (`runArStrategy`).
   */
  // the 1-minute candles that have closed: the flat-time exit (`flatExact`) is read from the one ending at the flat minute
  const closedMinutes = minutes.filter((m) => m.time + 60 <= nowS);
  const run = (cfg: ArStrategyCfg, priceCost: (price: number) => number = (price) => costPoints(costCfg, price), prior?: TickSeries['steps'], decisionsOnly = false) => {
    // both repairs are always on (this one for NSE futures); only an explicit false (an old trade checked again) turns one off.
    // Made-up ticks (`syntheticTicks`) hold no spread trades.
    const clean = cfg.dropSpreadVolume !== false && hasSpreadVolume(data.contract.key) && !!series && !syntheticTicks;
    const { steps, footprints: read, stacksFor } = view(clean, cfg.fullTicks !== false);
    const priorTape = cfg.sessionProfile === 'ticks' ? (prior ?? priorSteps(data.priorTicks)) : undefined;
    return runArStrategy(bars, {
    decisionsOnly,
    costPoints: priceCost,
    minutes: closedMinutes,
    timeZone,
    displayTimeZone: NSE_TZ,
    chartSecs: CANDLE_SECS,
    avr,
    formingLast,
    stacks: stacksFor(cfg.stackRatio ?? stackRatio),
    stacksFor,
    footprints: read,
    // the NSE front-month rule (last Tuesday of the month) is not MCX's expiry cycle, and Delta's contracts never expire
    volumeSince: delta || isMcxKey(data.contract.key) ? undefined : (nseFrontMonthSince(data.contract.expiry) ?? undefined),
    gamma: data.gamma?.length ? data.gamma : undefined,
    tape: steps,
    priorTape: clean && priorTape ? withoutSpreadVolume(priorTape, data.bars1) : priorTape,
    cfg,
    });
  };
  return {
    bars,
    footprints,
    run,
    formingLast,
    firstToday: before5.length,
    tickCandles: allTickFps.filter((f) => f != null).length,
    minutes: closedMinutes,
    timeZone,
  };
}

// ── the paper book ─────────────────────────────────────────────────────────

export type BookStatus = 'working' | 'open' | 'closed' | 'cancelled';

export interface BookEvent {
  /** When the service saw it (ms; virtual clock in a replay). */
  at: number;
  kind: 'order' | 'fill' | 'stop' | 'target' | 'exit' | 'cancel' | 'revised' | 'vanished';
  price?: number;
  text: string;
}

/** One AR trade on the paper account, from its order to its exit. Prices in index points, P&L in ₹ before costs. */
export interface BookedTrade {
  /** `<market>:<confirmation candle time>:<dir>`, then `~<preset>` for a live preset's trade: stable across runs. */
  key: string;
  account: string;
  day: string;
  /** The future's underlying ("NIFTY", "RELIANCE"): one book per future (`marketOf`). */
  market: string;
  /** The chart symbol of the front month ("NIFTY1!.NFO"). */
  symbol: string;
  instrumentKey: string;
  /** The contract behind `instrumentKey`, put in by the website when it lists trades (`withContracts`); never saved. */
  contract?: Pick<Contract, 'symbol' | 'expiry'>;
  tag: 'AR';
  dir: 'long' | 'short';
  lots: number;
  /** Contracts (lots × lot size): ₹ per index point. */
  qty: number;
  status: BookStatus;
  confirmTime: number;
  entryRule: ArTrade['entryRule'];
  /** The resting order's price (the fill for an entry at the close). */
  limit: number;
  /** Last candle the order may fill on (unix s). */
  orderUntil: number | null;
  entryTime: number | null;
  entry: number | null;
  /** Initial stop (R is measured against it), the stop in force now, the target. */
  stop: number;
  stopNow: number;
  target: number;
  stopMoves: { time: number; price: number; why: StopMove['why'] }[];
  /** `afterTarget` 'keep' / 'add': the candle (unix s) that reached the target. From then on only its stop and the flat time end it. */
  keptFrom?: number;
  /** `afterTarget: 'add'`: the second lot of `qty`, taken at the target. It leaves with the first; `points` holds both. */
  add?: { time: number; price: number };
  exitTime: number | null;
  exit: number | null;
  outcome: ArTrade['outcome'] | 'cancelled' | null;
  points: number | null;
  r: number | null;
  /** ₹, gross: points × qty (× `pointValue`, in `currency`, for a non-NSE contract). */
  pnl: number | null;
  /** Money per point per unit of `qty` (NQ $20); absent = 1. */
  pointValue?: number;
  /** '$' on the NQ account; absent = ₹. */
  currency?: string;
  warnings: string[];
  flow: ArTrade['flow'];
  /** The four steps at the confirmation candle's close. */
  checklist: Record<StepKey, Check> | null;
  /** Which technique found the location it was taken at, and that location in words (`tradeLocation`); absent on trades
   * booked before 2026-12-23 and on an order that has not filled. */
  source?: ArTrade['source'];
  location?: string;
  /** Warnings that the market had turned, when the preset's settings mark them (`ArTrade.trendUsed`, `wrongVwap`). */
  trendUsed?: number;
  wrongVwap?: number;
  /** The full strategy settings it was taken with. */
  settings: ArStrategyCfg;
  /**
   * The saved preset that was live when it was booked; null = the chart's own settings; absent on trades from before
   * 2026-12-17 (unknown).
   */
  preset?: string | null;
  /** Gamma regime and levels when it was confirmed; null without a snapshot (absent on trades from before 11-28). */
  gamma?: ArTrade['gamma'];
  /** First tick seen through the fill / exit price (what triggered it live), ms. */
  liveFillAt: number | null;
  liveExitAt: number | null;
  events: BookEvent[];
  /**
   * Set when the strategy stopped showing this trade while it was open (a candle was revised after the entry): the first
   * minute (unix s) the book followed it itself, to its own stop, target or flat time (`exitOf`). Absent otherwise.
   */
  droppedFrom?: number;
  cancelReason: string | null;
  updatedAt: number;
}

export interface BookCtx {
  nowMs: number;
  account: string;
  day: string;
  contract: Contract;
  cfg: ArStrategyCfg;
  /** The saved preset made live now (null = the chart's settings): stamped on each trade booked. */
  preset?: string | null;
  /** What this book's keys end with (`presetKeySuffix`): '' for the chart's settings. */
  keySuffix?: string;
  lots: number;
  enabled: boolean;
  /** Trades confirmed on candles that closed before this (unix s) are not booked: the service was not running. */
  bookFromS: number;
  /**
   * When the settings last changed mid-session (unix s; 0 = not since the start). A setup confirmed on a candle that
   * closed before then is not booked: the settings running at the time had not taken it, so booking it now would
   * fill and exit on old candles (2026-12-03: a chart opened at 14:49 switched the low-volume rule and booked an 11:45
   * HDFCBANK setup, fill and stop in the same second).
   */
  settingsFromS?: number;
  /** This run is only to follow these booked trades (keys): anything else it shows is ignored, not booked or declined. */
  only?: ReadonlySet<string>;
  /** Booked trades another run follows (they were taken with other settings): this one leaves them alone. */
  skip?: ReadonlySet<string>;
  /** Why nothing new may be booked now, although trading is on. */
  hold?: string | null;
}

/** A candle that closed this close to a settings change still counts as decided under the new ones. */
export const SETTINGS_GRACE_S = 60;


export { marketOf };

const keyOf = (bars: Bar[], confirmIndex: number, dir: 'long' | 'short', market: string) =>
  `${market}:${bars[confirmIndex]!.time}:${dir}`;
const timeAt = (bars: Bar[], i: number | null) => (i == null ? null : (bars[i]?.time ?? null));

export interface OwnExit {
  /** The 5-minute candle it left on, as the strategy dates an exit; the flat minute itself with `flatExact`. */
  time: number;
  price: number;
  outcome: Exclude<ArTrade['outcome'], 'open'>;
}

/**
 * Where an open trade leaves by its own levels, read from the closed 1-minute candles; null = still open. For a trade
 * the strategy no longer shows (`droppedFrom`), whose exits would otherwise never come: the stop as it stood, the
 * target, and the flat time (at the close of the 5-minute candle that reaches it, or at that minute with `flatExact`).
 * As the strategy does it, the stop wins a minute that reaches both, and a gap through a level fills at the open. A
 * runner, or a trade kept past its target (reached before it was dropped), has only its stop and the flat time left. One
 * that had not reached it takes the profit there, whatever `afterTarget` says: nobody follows it any more.
 */
export function exitOf(
  t: Pick<BookedTrade, 'dir' | 'entryRule' | 'entryTime' | 'stop' | 'target' | 'stopMoves' | 'droppedFrom' | 'keptFrom'>,
  minutes: Bar[],
  cfg: Pick<ArStrategyCfg, 'windowStart' | 'windowEnd' | 'flatAt' | 'flatExact'>,
  timeZone: string,
  nowS: number,
): OwnExit | null {
  if (t.entryTime == null) return null;
  const long = t.dir === 'long';
  // an entry at the close: the trade starts with the next candle
  const start = t.entryRule === 'close' ? t.entryTime + CANDLE_SECS : t.entryTime;
  const from = Math.max(start, t.droppedFrom ?? start);
  const hours = tradeClock(cfg);
  const wall = ((wallClock(t.entryTime, timeZone) % 86_400) + 86_400) % 86_400;
  const left = (hours.flat - hours.at(Math.floor(wall / 60))) * 60;
  const flat = t.entryTime + (cfg.flatExact ? left : Math.ceil(left / CANDLE_SECS) * CANDLE_SECS);
  const reached = (m: Bar) => (long ? m.high >= t.target : m.low <= t.target);
  const runner = minutes.some((m) => m.time >= start && m.time < from && reached(m));
  let last: Bar | null = null;
  let passed = false; // a minute before this one reached the target
  for (const m of minutes) {
    if (m.time < start || m.time + 60 > flat) continue;
    last = m;
    const after = passed;
    passed ||= reached(m);
    if (m.time < from) continue;
    // a move decided at a candle's close is in force from the next candle; the one made at the target, from there on
    const move = t.stopMoves.filter((x) => x.time + CANDLE_SECS <= m.time || (x.why === 'after' && after && x.time <= m.time)).at(-1);
    const stop = move?.price ?? t.stop;
    const time = bucketStart(m.time, CANDLE_SECS);
    if (long ? m.low <= stop : m.high >= stop) return { time, price: long ? Math.min(stop, m.open) : Math.max(stop, m.open), outcome: t.keptFrom != null && after ? 'after' : (move?.why ?? 'stop') };
    if (!runner && t.keptFrom == null && reached(m)) return { time, price: long ? Math.max(t.target, m.open) : Math.min(t.target, m.open), outcome: 'target' };
  }
  // the flat time: at its last minute's close, or the last one before it when that minute never came
  const done = last != null && (last.time + 60 === flat || nowS >= flat + 60);
  return done ? { time: cfg.flatExact ? flat : flat - CANDLE_SECS, price: last!.close, outcome: 'time' } : null;
}

export interface BookChange {
  trade: BookedTrade;
  events: BookEvent[];
}

/**
 * The paper account's trades. `apply` takes a strategy run and books what is new, follows what is booked, and returns
 * what changed. A trade is booked at its first appearance (a resting order or a fill) when its confirmation candle
 * closed after the service started and auto trading was on; otherwise it is declined once, with the reason.
 */
export class Book {
  readonly trades = new Map<string, BookedTrade>();
  readonly declined = new Map<string, string>();

  constructor(existing: BookedTrade[] = []) {
    for (const t of existing) this.trades.set(t.key, t);
  }

  apply(run: Run, ctx: BookCtx): { changes: BookChange[]; declined: { key: string; reason: string }[] } {
    const { bars, result } = run;
    const market = marketOf(ctx.contract.symbol);
    // a trade booked before keys carried the preset keeps its key
    const keyAt = (confirmIndex: number, dir: 'long' | 'short') => {
      const base = keyOf(bars, confirmIndex, dir, market);
      return this.trades.has(base) ? base : `${base}${ctx.keySuffix ?? ''}`;
    };
    const changes = new Map<string, BookChange>();
    const declinedNow: { key: string; reason: string }[] = [];
    const touch = (t: BookedTrade, ev?: Omit<BookEvent, 'at'>) => {
      const c = changes.get(t.key) ?? { trade: t, events: [] };
      if (ev) {
        const e = { at: ctx.nowMs, ...ev };
        t.events.push(e);
        c.events.push(e);
      }
      t.updatedAt = ctx.nowMs;
      changes.set(t.key, c);
    };
    const admit = (key: string, confirmIndex: number): boolean => {
      if (this.trades.has(key)) return true;
      if (this.declined.has(key)) return false;
      const closeS = bars[confirmIndex]!.time + CANDLE_SECS;
      const reason =
        closeS < ctx.bookFromS
          ? 'confirmed before the service started'
          : ctx.settingsFromS && closeS + SETTINGS_GRACE_S < ctx.settingsFromS
            ? 'confirmed before the settings changed'
            : !ctx.enabled
              ? 'auto paper trading was off'
              : (ctx.hold ?? null);
      if (reason) {
        this.declined.set(key, reason);
        declinedNow.push({ key, reason });
        return false;
      }
      return true;
    };
    const fresh = (dir: 'long' | 'short', confirmIndex: number, o: { limit: number; stop: number; target: number; rule: ArTrade['entryRule']; warnings: string[]; until: number | null }): BookedTrade => ({
      key: keyAt(confirmIndex, dir),
      account: ctx.account,
      day: ctx.day,
      market,
      symbol: ctx.contract.chartSymbol ?? `${market}1!.NFO`,
      instrumentKey: ctx.contract.key,
      tag: 'AR',
      dir,
      lots: ctx.lots,
      qty: ctx.lots * ctx.contract.lotSize,
      status: 'working',
      confirmTime: bars[confirmIndex]!.time,
      entryRule: o.rule,
      limit: o.limit,
      orderUntil: o.until,
      entryTime: null,
      entry: null,
      stop: o.stop,
      stopNow: o.stop,
      target: o.target,
      stopMoves: [],
      exitTime: null,
      exit: null,
      outcome: null,
      points: null,
      r: null,
      pnl: null,
      ...(ctx.contract.pointValue != null ? { pointValue: ctx.contract.pointValue } : {}),
      ...(ctx.contract.currency != null ? { currency: ctx.contract.currency } : {}),
      warnings: o.warnings,
      flow: null,
      checklist: result.reads[confirmIndex]?.checks ?? null,
      settings: ctx.cfg,
      preset: ctx.preset ?? null,
      liveFillAt: null,
      liveExitAt: null,
      events: [],
      cancelReason: null,
      updatedAt: ctx.nowMs,
    });
    const notOurs = (key: string) => (ctx.only ? !ctx.only.has(key) : !!ctx.skip?.has(key));
    // a dropped trade the book took to its exit is over, whatever a later run shows
    const closedByBook = (key: string) => {
      const t = this.trades.get(key);
      return t?.status === 'closed' && t.droppedFrom != null;
    };
    const seen = new Set<string>();
    const lastDone = run.formingLast ? bars.length - 2 : bars.length - 1;

    // a resting order
    const p: ArPendingOrder | null | undefined = result.pending;
    if (p) {
      const key = keyAt(p.confirmIndex, p.dir);
      seen.add(key);
      if (!notOurs(key) && !closedByBook(key) && admit(key, p.confirmIndex)) {
        let t = this.trades.get(key);
        if (!t) {
          t = fresh(p.dir, p.confirmIndex, { ...p, until: null });
          this.trades.set(key, t);
          touch(t, { kind: 'order', price: p.limit, text: `${p.dir === 'long' ? 'buy' : 'sell'} ${t.qty} @ ${p.limit.toFixed(2)} limit (stop ${p.stop.toFixed(2)}, target ${p.target.toFixed(2)})` });
        } else if (t.status !== 'working') {
          touch(t, { kind: 'revised', text: `back to a resting order (was ${t.status})` });
          t.status = 'working';
        }
        // what confirmed it and the gamma read then, so an order that is cancelled unfilled still shows them
        if (t.status === 'working') {
          t.flow = p.flow;
          t.gamma = p.gamma;
        }
        // the order's last candle may not exist yet: until = confirm + entryWait candles
        t.orderUntil = bars[p.confirmIndex]!.time + (p.until - p.confirmIndex) * CANDLE_SECS;
      }
    }

    // fills and exits
    for (const tr of result.trades) {
      const key = keyAt(tr.confirmIndex, tr.dir);
      seen.add(key);
      if (notOurs(key) || closedByBook(key) || !admit(key, tr.confirmIndex)) continue;
      let t = this.trades.get(key);
      if (!t) {
        t = fresh(tr.dir, tr.confirmIndex, { limit: tr.entry, stop: tr.stop, target: tr.target, rule: tr.entryRule, warnings: tr.warnings, until: null });
        this.trades.set(key, t);
        touch(t, { kind: 'order', price: tr.entry, text: `${tr.dir === 'long' ? 'buy' : 'sell'} ${t.qty} @ ${tr.entry.toFixed(2)} (${tr.entryRule})` });
      }
      delete t.droppedFrom; // shown again: the strategy follows it
      const was = { status: t.status, exit: t.exit, outcome: t.outcome, moves: t.stopMoves.length, kept: t.keptFrom };
      // A flat-time exit is "the close of the candle that reaches the flat time". While that candle is still forming
      // its last price is not its close: booking (and alerting) it would be provisional, and every later tick revises
      // it (TCS 2026-12-21: alerted WON +₹151 at 2511.80, settled at 2510.90 = LOST −₹52). Stop and target exits are
      // real the moment price touches them, so they are booked at once. So is a flat exit at the flat minute
      // (`exitAt`): it is the close of a 1-minute candle that has already closed.
      const settled = tr.outcome !== 'open' && !(tr.outcome === 'time' && tr.exitAt == null && run.formingLast && tr.exitIndex === bars.length - 1);
      t.flow = tr.flow;
      t.gamma = tr.gamma;
      t.warnings = tr.warnings;
      if (tr.source) t.source = tr.source;
      if (tr.location) t.location = tr.location;
      if (tr.trendUsed != null) t.trendUsed = tr.trendUsed;
      if (tr.wrongVwap != null) t.wrongVwap = tr.wrongVwap;
      t.entryTime = timeAt(bars, tr.entryIndex);
      t.entry = tr.entry;
      t.stop = tr.stop;
      t.target = tr.target;
      // a move decided at the close of the still-forming candle is not decided yet (and applies only from the next one);
      // the one made when price reaches the target is in force at once
      const moves = tr.stopMoves.filter((m) => m.index <= lastDone || m.why === 'after');
      const keptFrom = timeAt(bars, tr.kept ?? null);
      if (keptFrom != null) t.keptFrom = keptFrom;
      else delete t.keptFrom;
      if (tr.add) t.add = { time: bars[tr.add.index]!.time, price: tr.add.price };
      else delete t.add;
      t.stopMoves = moves.map((m) => ({ time: bars[m.index]!.time, price: m.price, why: m.why }));
      t.stopNow = settled ? tr.stopNow : (moves.at(-1)?.price ?? tr.stop);
      t.exitTime = settled ? (tr.exitAt ?? timeAt(bars, tr.exitIndex)) : null;
      t.exit = settled ? tr.exit : null;
      t.outcome = settled ? tr.outcome : 'open';
      t.points = settled ? tr.points : null;
      t.r = settled ? tr.r : null;
      t.pnl = !settled || tr.points == null ? null : tr.points * t.qty * (t.pointValue ?? 1);
      t.status = settled ? 'closed' : 'open';
      t.cancelReason = null;
      if (was.status === 'working' || (was.status !== 'open' && was.status !== 'closed')) {
        if (t.liveFillAt == null) t.liveFillAt = ctx.nowMs;
        touch(t, { kind: 'fill', price: tr.entry, text: `filled ${t.dir} ${t.qty} @ ${tr.entry.toFixed(2)}` });
      }
      if (t.keptFrom != null && was.kept == null)
        touch(t, t.add ? { kind: 'target', price: t.add.price, text: `target reached: ${t.dir === 'long' ? 'bought' : 'sold'} ${t.qty} more @ ${t.add.price.toFixed(2)}` } : { kind: 'target', price: t.target, text: 'target reached: the trade is kept' });
      for (const m of t.stopMoves.slice(was.moves)) touch(t, { kind: 'stop', price: m.price, text: `stop → ${m.price.toFixed(2)} (${m.why})` });
      if (t.status === 'closed' && was.status !== 'closed') {
        if (t.liveExitAt == null) t.liveExitAt = ctx.nowMs;
        touch(t, { kind: 'exit', price: tr.exit ?? undefined, text: `${tr.outcome} @ ${tr.exit?.toFixed(2)}: ${fmtPts(tr.points)} pts, ${t.currency ?? '₹'}${fmtInr(t.pnl)}` });
      } else if (t.status === 'closed' && (was.exit !== t.exit || was.outcome !== t.outcome)) {
        touch(t, { kind: 'revised', price: tr.exit ?? undefined, text: `exit revised at the candle close: ${was.outcome} @ ${was.exit?.toFixed(2)} → ${tr.outcome} @ ${tr.exit?.toFixed(2)}` });
      } else if (was.status === 'closed' && t.status === 'open') {
        t.liveExitAt = null;
        touch(t, { kind: 'revised', text: `exit at ${was.exit?.toFixed(2)} undone at the candle close: still open` });
      } else touch(t);
    }

    // booked orders that are gone: cancelled (never filled), or a trade that vanished (a candle revised after the entry)
    for (const t of this.trades.values()) {
      if (t.day !== ctx.day || t.account !== ctx.account || t.market !== market || seen.has(t.key) || notOurs(t.key)) continue;
      if (t.status === 'working') {
        const ci = bars.findIndex((b) => b.time === t.confirmTime);
        const skip = result.skips.find((k) => k.step === 'entry' && k.dir === t.dir && k.index >= ci);
        t.status = 'cancelled';
        t.outcome = 'cancelled';
        t.cancelReason = skip?.reason ?? 'order no longer resting';
        touch(t, { kind: 'cancel', text: `order cancelled: ${t.cancelReason}` });
      } else if (t.status === 'open') {
        // It was entered, so it is held to an exit: its own stop, target or flat time, as the strategy will not say.
        if (t.droppedFrom == null) {
          // from the minute before the strategy last followed it (that minute's candle may not have been in yet)
          t.droppedFrom = Math.floor(t.updatedAt / 60_000) * 60 - 60;
          touch(t, { kind: 'vanished', text: 'the strategy no longer shows this trade (data revised?): held to its own stop, target and flat time' });
        }
        const x = run.minutes && run.timeZone ? exitOf(t, run.minutes, ctx.cfg, run.timeZone, Math.floor(ctx.nowMs / 1000)) : null;
        if (x && t.entry != null) {
          const points = grossPoints({ dir: t.dir, entry: t.entry, add: t.add }, x.price);
          Object.assign(t, { status: 'closed', exitTime: x.time, exit: x.price, outcome: x.outcome, points, r: points / Math.abs(t.entry - t.stop), pnl: points * t.qty * (t.pointValue ?? 1) });
          t.liveExitAt ??= ctx.nowMs;
          touch(t, { kind: 'exit', price: x.price, text: `${x.outcome} @ ${x.price.toFixed(2)}: ${fmtPts(points)} pts, ${t.currency ?? '₹'}${fmtInr(t.pnl)}` });
        }
      } else if (t.status === 'closed' && t.droppedFrom == null && !t.events.some((e) => e.kind === 'vanished')) {
        // A trade booked under other settings than the ones running now (a preset made live, a chart edit, a new
        // release) is simply not reproducible: it stays as booked, with no alert. Only a trade the same settings
        // should still show, and do not, is odd enough to report.
        if (sameCfg(t.settings, ctx.cfg)) touch(t, { kind: 'vanished', text: 'the strategy no longer shows this trade (data revised?)' });
      }
    }
    return { changes: [...changes.values()], declined: declinedNow };
  }

  list(): BookedTrade[] {
    return [...this.trades.values()].sort((a, b) => a.confirmTime - b.confirmTime);
  }
}

const fmtPts = (n: number | null) => (n == null ? '—' : `${n >= 0 ? '+' : ''}${n.toFixed(2)}`);
const fmtInr = (n: number | null) => (n == null ? '—' : `${n >= 0 ? '+' : '−'}${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`);

// ── the account ────────────────────────────────────────────────────────────

export const AR_DEFAULT_CAPITAL = 500_000;

export interface AccountView {
  initial: number;
  realized: number;
  cash: number;
  open: BookedTrade | null;
  working: BookedTrade | null;
  unrealized: number;
  equity: number;
  closed: number;
  wins: number;
}

/** The account from its trades: balance = capital + realized gross P&L (no costs modelled), open P&L at `price`. */
export function accountView(trades: BookedTrade[], initial: number, price: number | null, market?: string): AccountView {
  const closed = trades.filter((t) => t.status === 'closed');
  const realized = closed.reduce((a, t) => a + (t.pnl ?? 0), 0);
  // the account holds every future's trades; the open trade and the resting order shown are this chart's future's
  const mine = (t: BookedTrade) => market == null || (t.market ?? 'NIFTY') === market;
  const open = trades.find((t) => t.status === 'open' && mine(t)) ?? null;
  const working = trades.find((t) => t.status === 'working' && mine(t)) ?? null;
  const unrealized = open && open.entry != null && price != null ? grossPoints({ dir: open.dir, entry: open.entry, add: open.add }, price) * open.qty * (open.pointValue ?? 1) : 0;
  return {
    initial,
    realized,
    cash: initial + realized,
    open,
    working,
    unrealized,
    equity: initial + realized + unrealized,
    closed: closed.length,
    wins: closed.filter((t) => (t.pnl ?? 0) > 0).length,
  };
}

// ── what the live crossing check needs ─────────────────────────────────────

/** True when this trade price crosses a level the book is waiting on (fill, stop, target): re-run now, not later. */
export function crosses(book: Book, price: number, day: string): boolean {
  for (const t of book.trades.values()) {
    if (t.day !== day) continue;
    const long = t.dir === 'long';
    if (t.status === 'working' && (long ? price <= t.limit : price >= t.limit)) return true;
    if (t.status !== 'open') continue;
    if (long ? price <= t.stopNow : price >= t.stopNow) return true;
    // kept past the target: it waits for its stop only
    if (t.keptFrom == null && (long ? price >= t.target : price <= t.target)) return true;
  }
  return false;
}

// ── the trade chart (the /ar-auto review page) ────────────────────────────

export interface TradeChartData {
  /** 5-minute candles of the trade's session and the one before it. */
  bars: Bar[];
  /** Index-aligned footprints: recorded ticks where they covered the candle, else the 1-minute estimate. */
  footprints: (FootprintCandle | null)[];
  /** Candles whose footprint came from recorded ticks. */
  tickCandles: number;
  step: number;
}

/**
 * The candles and footprints of a recorded session for its review chart: the same footprint code and inputs as the
 * strategy run (`buildRun`), for the session day and the day before it only. `cfg`: the settings the trade was taken with,
 * so that the chart shows the volume it was decided on (`dropSpreadVolume`, `fullTicks`); without them, as recorded
 * (a trade from before 2026-12-31 was taken on the ticks as they came).
 */
export function sessionChart(data: SessionData, cfg: Pick<Partial<ArStrategyCfg>, 'dropSpreadVolume' | 'fullTicks'> = {}): TradeChartData {
  const open = sessionOpen(data.day, data.contract.key);
  const minutes = data.minutes.filter((m) => m.time >= open).sort((a, b) => a.time - b.time);
  const before = data.bars5.filter((b) => b.time < open);
  const prevDay = before.length ? istDay(before[before.length - 1]!.time) : null;
  const prev5 = prevDay ? before.filter((b) => istDay(b.time) === prevDay) : [];
  const prevOpen = prev5[0]?.time ?? open;
  const bars = [...prev5, ...fiveMinute(minutes)];
  const sub = [...data.bars1.filter((b) => b.time >= prevOpen && b.time < open), ...minutes];
  const estimated = buildFootprints(bars, sub, CANDLE_SECS, data.step, false);
  const series = volumeSteps(data.ticks);
  if (cfg.dropSpreadVolume === true && hasSpreadVolume(data.contract.key)) series.steps = withoutSpreadVolume(series.steps, minutes);
  const tickFps = data.ticks.length ? buildTickFootprints(bars, series, CANDLE_SECS, data.step, true, cfg.fullTicks === true) : [];
  return {
    bars,
    footprints: mergeFootprints(estimated, tickFps),
    tickCandles: tickFps.filter((f) => f != null).length,
    step: data.step,
  };
}
