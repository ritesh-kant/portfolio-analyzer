import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { gunzipSync } from 'node:zlib';
import type { ArStrategyCfg } from '../lib/tv/ar-strategy.ts';
import { type BookedTrade, type SessionData, CANDLE_SECS, buildRun, istDay, marketOf, resolveCfg, sessionOpen } from './core.ts';
import { CLOSE_MIN, OPEN_MIN } from './calendar.ts';
import { REPO_ROOT, loadEnv } from './env.ts';
import { ArStore, closeMongo, controlCfg } from './store.ts';

/**
 * Replay check: re-run the strategy ONCE, on everything a session recorded (the history it started with, the
 * session's 1-minute candles and ticks), as the chart or a backtest would after the close, and compare with the trades
 * the service booked live, candle by candle as they formed. They must be the same trades: same direction, confirmation
 * candle, entry, initial stop, target, stop moves, exit and outcome.
 *
 *   node --experimental-strip-types --no-warnings ar-trader/replay-check.ts --day 2026-12-01 [--account live]
 *   node … ar-trader/replay-check.ts --file apps/signal-engine/data/ticks/ar-trader/replay-2026-11-26.json.gz
 *
 * Exit code 0 = identical, 1 = a difference (printed), 2 = no session found.
 */

export interface Mismatch {
  key: string;
  field: string;
  live: unknown;
  replay: unknown;
}

export interface CheckResult {
  compared: number;
  mismatches: Mismatch[];
  /** Trades the replay takes that the service neither booked nor declined. */
  missing: string[];
  /** Booked trades the replay does not take. */
  extra: string[];
}

const close = (a: number | null | undefined, b: number | null | undefined) =>
  a == null || b == null ? a == b : Math.abs(a - b) < 1e-6;

/** Compare booked trades with one batch run over the recorded session. */
export function checkSession(
  data: SessionData,
  cfg: ArStrategyCfg,
  booked: BookedTrade[],
  declined: Set<string>,
  bookFromS: number,
): CheckResult {
  const endS = sessionOpen(data.day) + (CLOSE_MIN - OPEN_MIN) * 60 + 60;
  const run = buildRun(data, cfg, endS);
  const market = marketOf(data.contract.symbol);
  const { bars, result } = run;
  const replay = new Map<string, (typeof result.trades)[number]>(
    result.trades
      .filter((t) => bars[t.confirmIndex]!.time + CANDLE_SECS >= bookFromS)
      .map((t) => [`${market}:${bars[t.confirmIndex]!.time}:${t.dir}`, t] as const),
  );
  const out: CheckResult = { compared: 0, mismatches: [], missing: [], extra: [] };
  const live = new Map(booked.filter((t) => t.day === data.day && t.status !== 'cancelled').map((t) => [t.key, t] as const));
  for (const [key, r] of replay) {
    const t = live.get(key);
    if (!t) {
      if (!declined.has(key)) out.missing.push(key);
      continue;
    }
    out.compared += 1;
    const cmp = (field: string, a: unknown, b: unknown, numeric = true) => {
      const same = numeric ? close(a as number, b as number) : a === b;
      if (!same) out.mismatches.push({ key, field, live: a, replay: b });
    };
    cmp('entryTime', t.entryTime, bars[r.entryIndex]!.time);
    cmp('entry', t.entry, r.entry);
    cmp('stop', t.stop, r.stop);
    cmp('target', t.target, r.target);
    cmp('exitTime', t.exitTime, r.exitIndex == null ? null : (r.exitAt ?? bars[r.exitIndex]!.time));
    cmp('exit', t.exit, r.exit);
    cmp('outcome', t.outcome, r.outcome, false);
    cmp('stopMoves', JSON.stringify(t.stopMoves.map((m) => [m.time, +m.price.toFixed(6), m.why])), JSON.stringify(r.stopMoves.map((m) => [bars[m.index]!.time, +m.price.toFixed(6), m.why])), false);
  }
  for (const key of live.keys()) if (!replay.has(key)) out.extra.push(key);
  // cancelled orders: the replay must not have filled them
  for (const t of booked) if (t.status === 'cancelled' && replay.has(t.key)) out.mismatches.push({ key: t.key, field: 'status', live: 'cancelled', replay: 'filled' });
  return out;
}

async function main(): Promise<number> {
  const { values: a } = parseArgs({
    options: { day: { type: 'string' }, account: { type: 'string', default: 'live' }, market: { type: 'string', default: 'NIFTY' }, file: { type: 'string' } },
  });
  loadEnv();
  let data: SessionData;
  let booked: BookedTrade[];
  let declined: Set<string>;
  let bookFromS: number;
  let cfg: ArStrategyCfg;
  if (a.file || !process.env.MONGODB_URI) {
    const file = a.file ?? path.join(REPO_ROOT, 'apps/signal-engine/data/ticks/ar-trader', `${a.account}-${a.market}-${a.day}.json.gz`);
    const body = JSON.parse(gunzipSync(readFileSync(file)).toString('utf8')) as {
      meta: { bookFromS: number };
      cfg: ArStrategyCfg;
      data: SessionData;
      trades: BookedTrade[];
      declined: { key: string }[];
    };
    data = body.data;
    booked = body.trades;
    declined = new Set(body.declined.map((d) => d.key));
    bookFromS = body.meta.bookFromS;
    cfg = body.cfg;
  } else {
    const day = a.day ?? istDay(Date.now() / 1000);
    const store = await ArStore.open();
    try {
      const s = await store.loadSession(a.account!, day, a.market!);
      if (!s) {
        console.log(`no session ${a.account}:${a.market}:${day} in Mongo`);
        return 2;
      }
      data = s.data;
      bookFromS = s.meta.bookFromS;
      booked = await store.tradesOf(a.account!, { day, market: a.market });
      declined = new Set();
      const control = await store.readControl();
      cfg = booked[0]?.settings ?? resolveCfg(controlCfg(control), !!control.live);
    } finally {
      await closeMongo();
    }
  }
  const differs = booked.filter((t) => JSON.stringify(t.settings) !== JSON.stringify(cfg));
  if (differs.length) console.log(`⚠ ${differs.length} trade(s) were taken with other settings (changed mid-session); compared with the first trade's`);
  const r = checkSession(data, cfg, booked, declined, bookFromS);
  console.log(
    `${data.day} · ${data.contract.symbol} · ${data.minutes.length} minutes, ${data.ticks.length} ticks · ` +
      `${booked.length} booked, ${r.compared} compared`,
  );
  for (const m of r.mismatches) console.log(`  ✗ ${m.key} ${m.field}: live ${JSON.stringify(m.live)} ≠ replay ${JSON.stringify(m.replay)}`);
  for (const k of r.missing) console.log(`  ✗ ${k}: the replay takes it, the service did not book it`);
  for (const k of r.extra) console.log(`  ✗ ${k}: booked live, the replay does not take it`);
  const ok = !r.mismatches.length && !r.missing.length && !r.extra.length;
  console.log(ok ? '✓ the service booked exactly the trades the replay takes' : '✗ differences found');
  return ok ? 0 : 1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().then(
    (code) => process.exit(code),
    (e) => {
      console.error(e);
      process.exit(1);
    },
  );
}
