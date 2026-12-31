import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { avrDays, dailyAtrByDay, sessionBoxes } from '../lib/tv/ar.ts';
import { dropGamma, sharedPart } from '../lib/tv/ar-shared.ts';
import { type ArStrategyCfg, arStrategyDefaults, migrateLocations, runArStrategy } from '../lib/tv/ar-strategy.ts';
import { autoStep, buildFootprints } from '../lib/tv/footprint.ts';
import type { GammaSnap } from '../lib/tv/gamma-history.ts';
import { stackedZones } from '../lib/tv/stacked-imbalance.ts';
import { buildTickFootprints, cutTickSeries, mergeFootprints, unpackSteps, type PackedStep } from '../lib/tv/tick-footprint.ts';
import type { Bar } from '../lib/tv/types';
import { Book, type Contract, type Run } from './core.ts';
import { loadEnv, REPO_ROOT } from './env.ts';
import { ArStore, closeMongo } from './store.ts';

/**
 * The AR paper trader for NQ, LOCAL ONLY (2026-11-30, the operator's request). Not deployed: the AWS trader stays NSE.
 *
 * It runs the AR strategy exactly as the NQ=F 5-minute chart does, on the chart's own data, read from the local dev
 * server (`pnpm dev`, :3000): the same 5-minute and 1-minute candles, daily candles, gamma snapshots, and the NQ ticks
 * that `apps/signal-engine/scripts/capture_yahoo_futures_ticks.py` records from Yahoo. Like the NSE trader it confirms
 * ONLY on footprints built from recorded ticks (the 2026-11-30 base rule), so start the recorder first; a candle
 * without recorded ticks never confirms a trade.
 *
 * ⚠ Yahoo's CME data is 10 minutes late (ticks and candles alike). The trader runs on the data's own clock (the
 * newest tick), so its decisions and fills are what it would have done in real time, but they happen 10 minutes after
 * the market did. And Yahoo has no bid/ask: every tick's buyer/seller side comes from the tick rule.
 *
 * Trades are booked on the paper account `nq-paper` (Mongo, the /ar-auto page's account list), 1 NQ contract = $20 a
 * point, gross. Auto trading is on while this process runs (the chart's NSE switch does not apply); stop it with
 * Ctrl-C. Settings: the NQ defaults (America/New_York) + the AR Strategy settings shared by every chart.
 *
 *   node --experimental-strip-types --no-warnings ar-trader/nq.ts [--account nq-paper] [--lots 1] [--no-mongo]
 */

const { values: args } = parseArgs({
  options: {
    account: { type: 'string', default: 'nq-paper' },
    lots: { type: 'string', default: '1' },
    base: { type: 'string', default: process.env.AR_CHART_URL ?? 'http://localhost:3000' },
    'eval-ms': { type: 'string', default: '5000' },
    'no-mongo': { type: 'boolean', default: false },
  },
});

const SYMBOL = 'NQ=F';
const TZ = 'America/New_York';
const SECS = 300;
/** The ticks are this late; with no fresh tick the data clock is wall time minus this. */
const YAHOO_DELAY_S = 600;
const CONTRACT: Contract = {
  symbol: 'NQ',
  key: 'CME_FUT|NQ',
  expiry: '',
  lotSize: 1,
  tickSize: 0.25,
  chartSymbol: SYMBOL,
  pointValue: 20,
  currency: '$',
};
const STATUS_FILE = path.join(REPO_ROOT, 'apps/signal-engine/data/ticks/ar-trader/nq-paper-status.json');

const log = (line: string) => console.log(`${new Date().toISOString().slice(11, 19)}Z ${line}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const etClock = (unixS: number) => new Date(unixS * 1000).toLocaleTimeString('en-GB', { timeZone: TZ, hour12: false });

/** CME's trading day: the session that opens at 18:00 ET belongs to the next calendar day. */
function cmeDay(unixS: number): string {
  return new Date((unixS + 6 * 3600) * 1000).toLocaleDateString('en-CA', { timeZone: TZ });
}

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(`${args.base}${url}`, { cache: 'no-store' });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return (await r.json()) as T;
}

const enc = encodeURIComponent(SYMBOL);
const bars = (q: string) => getJson<{ bars: Bar[] }>(`/api/chart/bars?symbol=${enc}&${q}`).then((r) => r.bars ?? []);

/** The chart's ~4 weeks of 1-minute candles: four 7-day windows (older ones on whole hours, so the server caches them). */
async function minuteBars(nowS: number): Promise<Bar[]> {
  const week = 7 * 86400;
  const hour = Math.floor(nowS / 3600) * 3600;
  const got = await Promise.allSettled(
    [0, 1, 2, 3].map((k) => bars(`interval=1m&period1=${hour - week * (k + 1)}&period2=${k === 0 ? nowS : hour - week * k}`)),
  );
  const byTime = new Map<number, Bar>();
  for (const g of got) if (g.status === 'fulfilled') for (const b of g.value) byTime.set(b.time, b);
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

interface Inputs {
  bars5: Bar[];
  bars1: Bar[];
  daily: Bar[];
  steps: ReturnType<typeof unpackSteps>;
  segments: [number, number][];
  full: [number, number][];
  gamma: GammaSnap[];
}

/** The chart's strategy run (components/tv/tv-chart.tsx, `arState`) on these inputs, at data time `nowS`. */
function run(inp: Inputs, cfg: ArStrategyCfg, nowS: number): Run {
  // Yahoo appends its live quote as an extra candle at an odd time (10:10:50): not a 5-minute candle
  const all = inp.bars5.filter((b) => b.time <= nowS && b.time % SECS === 0);
  const last = all[all.length - 1];
  // Yahoo finishes a candle when it starts the next one (measured 2026-11-30: final then, within 0.3% of the ticks'
  // volume; while forming it lags the ticks by up to ~30 s). So its newest candle is still forming, even once the tick
  // clock has passed its end, unless the next one is a minute late (a quiet market).
  const formingLast = !!last && last.time + SECS + 60 > nowS;
  const sub = inp.bars1.filter((b) => b.time <= nowS);
  const step = autoStep(all);
  const cut = (nowS + 1) * 1000;
  const series = cutTickSeries({ steps: inp.steps, segments: inp.segments, full: inp.full }, cut);
  const tickFps = series.steps.length ? buildTickFootprints(all, series, SECS, step, true, true) : [];
  const footprints = mergeFootprints(buildFootprints(all, sub, SECS, step, true), tickFps);
  const covered = footprints.map((f) => f != null);
  const stacks = covered.some(Boolean) ? { zones: stackedZones(all, footprints, { ratio: 3, minRows: 3 }), covered } : undefined;
  const boxes = sessionBoxes(all, TZ);
  const avr = inp.daily.length ? avrDays(all, boxes, dailyAtrByDay(inp.daily, TZ, 20)) : [];
  const result = runArStrategy(all, {
    timeZone: TZ,
    displayTimeZone: TZ,
    chartSecs: SECS,
    avr,
    formingLast,
    stacks,
    footprints: covered.some(Boolean) ? footprints : undefined,
    gamma: inp.gamma.length ? inp.gamma : undefined,
    cfg,
  });
  return { bars: all, footprints, result, formingLast, firstToday: 0, tickCandles: tickFps.filter((f) => f != null).length };
}

function cfgFrom(shared: Partial<ArStrategyCfg> | undefined): ArStrategyCfg {
  // NQ's own per-market defaults (trade window, flat time, breakeven in points) + every chart's shared settings;
  // gamma fixed ('levels'); and only recorded ticks confirm, whatever the chart's exploration switch says
  return { ...arStrategyDefaults(TZ), ...migrateLocations(sharedPart(dropGamma(shared))), footprint: 'ticks', afterTarget: 'exit', stations: 'off' };
}

async function main(): Promise<number> {
  loadEnv();
  const account = args.account!;
  if (account === 'live' || account === 'replay') {
    log(`account ${account} belongs to the NSE trader: pick another (default nq-paper)`);
    return 2;
  }
  const lots = Math.max(1, Math.floor(Number(args.lots) || 1));
  let store: ArStore | null = null;
  if (!args['no-mongo']) {
    try {
      store = await ArStore.open();
    } catch (e) {
      log(`Mongo unavailable: ${e instanceof Error ? e.message : String(e)} (use --no-mongo to run without it)`);
      return 2;
    }
  }
  const book = new Book(store ? await store.allTrades(account) : []);
  const startS = Math.floor(Date.now() / 1000);
  log(`NQ paper trader (local) · account ${account} · ${lots} contract(s) · $20/pt · data from ${args.base} · ${book.trades.size} earlier trade(s)`);
  log('⚠ Yahoo CME data is 10 minutes late: trades happen on the data clock, 10 minutes behind the market');

  let stop = false;
  process.on('SIGINT', () => (stop = true));
  process.on('SIGTERM', () => (stop = true));

  let daily: Bar[] = [];
  let dailyAt = 0;
  let bars1: Bar[] = [];
  let bars1At = 0;
  let gamma: GammaSnap[] = [];
  let gammaAt = 0;
  let shared: Partial<ArStrategyCfg> | undefined;
  let sharedAt = 0;
  let lastCandle = 0;
  let lastNote = '';
  while (!stop) {
    const wall = Date.now();
    try {
      const wallS = Math.floor(wall / 1000);
      if (wall - dailyAt > 3600_000) {
        daily = await bars('interval=1d&range=2y');
        dailyAt = wall;
      }
      if (wall - bars1At > 60_000) {
        bars1 = await minuteBars(wallS);
        bars1At = wall;
      }
      if (wall - gammaAt > 5 * 60_000) {
        gamma = (await getJson<{ snaps: GammaSnap[] }>(`/api/chart/gex/history?symbol=${enc}`)).snaps ?? [];
        gammaAt = wall;
      }
      if (store && wall - sharedAt > 30_000) {
        shared = (await store.readControl()).shared;
        sharedAt = wall;
      }
      const [bars5, ticks] = await Promise.all([
        bars('interval=5m&range=60d'),
        getJson<{ steps?: PackedStep[]; segments?: [number, number][]; full?: [number, number][] }>(`/api/chart/ticks?symbol=${enc}&view=steps`),
      ]);
      const steps = unpackSteps(ticks.steps ?? []);
      const segments = ticks.segments ?? [];
      const full = ticks.full ?? segments;
      // the data clock: the newest recorded tick if it is current, else wall time minus Yahoo's delay
      const lastTick = steps.length ? Math.floor(steps[steps.length - 1]!.t / 1000) : 0;
      const nowS = lastTick && wallS - lastTick < YAHOO_DELAY_S + 120 ? lastTick : wallS - YAHOO_DELAY_S;
      const cfg = cfgFrom(shared);
      const r = run({ bars5, bars1, daily, steps, segments, full, gamma }, cfg, nowS);
      const day = cmeDay(nowS);
      const { changes, declined } = book.apply(r, {
        nowMs: nowS * 1000,
        account,
        day,
        contract: CONTRACT,
        cfg,
        lots,
        enabled: true,
        bookFromS: startS - YAHOO_DELAY_S,
      });
      for (const d of declined) log(`not booked ${d.key}: ${d.reason}`);
      for (const c of changes) {
        for (const e of c.events) log(`${c.trade.key} ${e.kind}: ${e.text}`);
        if (store) await store.saveTrade(c.trade);
      }
      const lastBar = r.bars[r.bars.length - 1];
      const done = r.formingLast ? r.bars[r.bars.length - 2] : lastBar;
      if (done && done.time !== lastCandle) {
        lastCandle = done.time;
        const i = r.bars.indexOf(done);
        const fp = r.footprints[i];
        const read = r.result.reads[i];
        const checks = read?.checks ? Object.entries(read.checks).map(([k, v]) => `${k[0]!.toUpperCase()}:${v.state}`).join(' ') : '';
        const skip = r.result.skips.filter((s) => s.index === i).map((s) => `${s.step}: ${s.reason}`).join(' | ');
        log(
          `candle ${etClock(done.time)} ET closed ${done.close} · footprint ${fp?.source === 'ticks' ? 'recorded ticks' : fp ? 'estimate (cannot confirm)' : 'none'} · ` +
            `${checks}${skip ? ` · skip ${skip}` : ''} · ${r.tickCandles} tick candles`,
        );
      }
      const open = book.list().filter((t) => t.status === 'open' || t.status === 'working');
      const status = {
        at: wall,
        dataClock: nowS,
        dataClockEt: etClock(nowS),
        lagS: wallS - nowS,
        day,
        lastTickAgeS: lastTick ? wallS - lastTick : null,
        tickCandles: r.tickCandles,
        open: open.map((t) => ({ key: t.key, status: t.status, dir: t.dir, entry: t.entry ?? t.limit, stop: t.stopNow, target: t.target })),
        trades: book.list().length,
      };
      try {
        mkdirSync(path.dirname(STATUS_FILE), { recursive: true });
        writeFileSync(STATUS_FILE, JSON.stringify(status, null, 1));
      } catch {
        /* the status file is a convenience */
      }
      const note = !lastTick ? 'no recorded NQ ticks yet: start capture_yahoo_futures_ticks.py' : wallS - lastTick > YAHOO_DELAY_S + 300 ? 'recorded ticks are stale (recorder stopped, or CME closed)' : '';
      if (note && note !== lastNote) log(note);
      lastNote = note;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg !== lastNote) log(`step failed: ${msg} (is the dev server running at ${args.base}?)`);
      lastNote = msg;
    }
    await sleep(Number(args['eval-ms']) || 5000);
  }
  log('stopping');
  await closeMongo();
  return 0;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
