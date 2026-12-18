import { NextResponse } from 'next/server';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { classify, coverage, parseTicks, type Trade } from '../../../../lib/tv/bigtrades';
import { DAY_DIR, resolveTickKey, tickFileName, TICKS_DIR as DIR } from '../../../../lib/tv/ticks.server';
import { packSteps, volumeSteps, type PackedStep } from '../../../../lib/tv/tick-footprint';
import { traderTicks } from '../../../../lib/tv/trader-ticks.server';
import { recentArchivedTicks } from '../../../../lib/tv/stock-ticks.server';
import type { RawTick } from '../../../../lib/tv/bigtrades';

/**
 * Sampled trade tape for the chart's "Big Trades" bubbles, read from the files that
 * `apps/signal-engine/scripts/capture_ticks.py` writes (`data/ticks/<IST day>/<key>.jsonl`).
 *
 * `?view=steps` returns the volume between consecutive feed updates instead (lib/tv/tick-footprint.ts), which the
 * footprint uses for NSE futures and stocks.
 *
 * Days the recorder did not capture fall back to the ticks the AR auto trader recorded from its own feed (Mongo,
 * lib/tv/trader-ticks.server.ts): NIFTY, BANKNIFTY and the stock futures it watches. A day in both uses the recorder's
 * file. The disk files are local only (nothing on Vercel); the trader's ticks work anywhere Mongo does. NSE cash stocks
 * the trader records (stock-recorder.ts) come from the S3 archive, wherever AR_ARCHIVE_BUCKET is set.
 * See research/big-trades-bubbles-plan.md.
 */
export const dynamic = 'force-dynamic';

/** Most recent capture days returned, and a cap on trades so a busy stock cannot flood the browser. */
const MAX_DAYS = 3;
const MAX_TRADES = 60_000;
/**
 * The footprint's volume steps (`?view=steps`) go back further: the AR strategy confirms only on recorded-tick
 * footprints, so a trade drops off the chart once its day leaves this window (it was 3 days: 1 Dec RELIANCE trades
 * vanished on 4 Dec). ~0.3–0.45 MB a day for NIFTY. The chart's 5-minute candles only reach back ~65 days anyway.
 */
const STEPS_MAX_DAYS = 30;

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const symbol = (searchParams.get('symbol') ?? '').trim();
  const key = await resolveTickKey(symbol, searchParams.get('key')).catch(() => undefined);
  if (!key) return NextResponse.json({ key: null, days: [], trades: [], coverage: null, steps: [], segments: [] });

  const file = tickFileName(key);
  // day → ticks: the recorder's files, then the trader's sessions for the days the recorder missed
  const byDay = new Map<string, RawTick[]>();
  let days: string[] = [];
  try {
    days = (await fs.readdir(DIR)).filter((d) => DAY_DIR.test(d)).sort();
  } catch {
    /* no capture has ever run */
  }
  for (const day of days) {
    try {
      const ticks = parseTicks(await fs.readFile(path.join(DIR, day, file), 'utf8'));
      if (ticks.length) byDay.set(day, ticks);
    } catch {
      /* this instrument was not captured that day */
    }
  }
  const fromTrader: string[] = [];
  const stepsView = searchParams.get('view') === 'steps';
  const maxDays = stepsView ? STEPS_MAX_DAYS : MAX_DAYS;
  for (const [day, ticks] of await traderTicks(key, maxDays)) {
    if (byDay.has(day)) continue;
    byDay.set(day, ticks);
    fromTrader.push(day);
  }
  // NSE cash stocks: the ticks the AR trader records for them, kept in the S3 archive (stock-recorder.ts)
  for (const [day, ticks] of await recentArchivedTicks(key, maxDays)) {
    if (byDay.has(day)) continue;
    byDay.set(day, ticks);
    fromTrader.push(day);
  }
  const trades: Trade[] = [];
  const steps: PackedStep[] = [];
  const segments: [number, number][] = [];
  const have: string[] = [];
  const cov: number[] = [];
  for (const day of [...byDay.keys()].sort().slice(-maxDays)) {
    try {
      const ticks = byDay.get(day)!;
      have.push(day);
      if (stepsView) {
        // Each day file on its own: the day-volume counter restarts every session.
        const series = volumeSteps(ticks);
        steps.push(...packSteps(series.steps));
        segments.push(...series.segments);
        continue;
      }
      const c = coverage(ticks);
      if (c != null) cov.push(c);
      trades.push(...classify(ticks));
    } catch {
      /* a malformed day: skip it */
    }
  }
  /** Days whose ticks came from the AR trader's feed rather than the recorder. */
  const trader = have.filter((d) => fromTrader.includes(d));
  if (stepsView) return NextResponse.json({ key, days: have, trader, steps, segments });
  return NextResponse.json({
    key,
    days: have,
    trader,
    trades: trades.slice(-MAX_TRADES),
    /** Mean share of each day's volume the sampled ticks account for; null when unknown. */
    coverage: cov.length ? cov.reduce((a, b) => a + b, 0) / cov.length : null,
  });
}
