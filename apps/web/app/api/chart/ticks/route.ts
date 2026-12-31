import { NextResponse } from 'next/server';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { classify, coverage, parseTicks, type Trade } from '../../../../lib/tv/bigtrades';
import { DAY_DIR, resolveTickKey, tickFileName, TICKS_DIR as DIR } from '../../../../lib/tv/ticks.server';
import { packSteps, volumeSteps, type PackedStep } from '../../../../lib/tv/tick-footprint';
import { traderTickDays, traderTicksOn } from '../../../../lib/tv/trader-ticks.server';
import { archivedStockDays, archivedTicks } from '../../../../lib/tv/stock-ticks.server';
import type { RawTick } from '../../../../lib/tv/bigtrades';
import { deltaDay, isDeltaKey } from '../../../../lib/tv/delta-market';
import { deltaServer, deltaTicks } from '../../../../lib/tv/delta-ticks.server';
import { TICKS_FORMAT } from '../../../../lib/tv/tick-days';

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
 * the trader records (stock-recorder.ts) come from the S3 archive, wherever AR_ARCHIVE_BUCKET is set. Delta's contracts
 * come from the recording server's files there, with this Mac's where they have a hole (delta-ticks.server.ts).
 *
 * Three ways to ask (2026-12-18: the chart re-downloaded every day's ticks every 5 s, ~5 MB a pull):
 *   ?index=1        which days exist (newest MAX_DAYS / STEPS_MAX_DAYS) and today's IST date: tiny, never cached
 *   ?day=YYYY-MM-DD one day's steps or trades. A day before today never changes, so it is sent as cacheable for a
 *                   year (`v` in the URL changes when the response format does): the browser fetches each past day
 *                   once and keeps it; only today is fetched again while it records
 *   neither         every day at once, as before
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

const istToday = () => new Date(Date.now() + 19_800_000).toISOString().slice(0, 10);

/** The days with ticks for `key`, oldest first: the recorder's files, the trader's sessions, the stock archive. */
async function tickDays(key: string, maxDays: number): Promise<string[]> {
  const file = tickFileName(key);
  const found = new Set<string>();
  try {
    const dirs = (await fs.readdir(DIR)).filter((d) => DAY_DIR.test(d)).sort().slice(-(maxDays + 30));
    await Promise.all(dirs.map(async (day) => {
      const size = (name: string) => fs.stat(path.join(DIR, day, name)).then((st) => st.size).catch(() => 0);
      if ((await size(file)) > 0 || (isDeltaKey(key) && (await size(`${file}.gz`)) > 0)) found.add(day);
    }));
  } catch {
    /* no capture has ever run */
  }
  if (isDeltaKey(key)) {
    const server = await deltaServer().then((s) => s?.days()).catch(() => undefined);
    for (const f of server ?? []) if (f.key === key) found.add(f.day);
    return [...found].sort().slice(-maxDays);
  }
  for (const day of await traderTickDays(key, maxDays)) found.add(day);
  if (key.startsWith('NSE_EQ|')) {
    for (const f of await archivedStockDays().catch(() => [])) if (f.key === key) found.add(f.day);
  }
  return [...found].sort().slice(-maxDays);
}

/** One day's ticks: the recorder's file, else the trader's session, else (NSE stocks) the S3 archive. */
async function ticksOn(key: string, day: string): Promise<RawTick[]> {
  if (isDeltaKey(key)) return deltaTicks(day, key);
  try {
    const ticks = parseTicks(await fs.readFile(path.join(DIR, day, tickFileName(key)), 'utf8'));
    if (ticks.length) return ticks;
  } catch {
    /* this instrument was not captured that day */
  }
  const fromTrader = await traderTicksOn(key, day);
  if (fromTrader.length) return fromTrader;
  return key.startsWith('NSE_EQ|') ? archivedTicks(day, key).catch(() => []) : [];
}

function stepsOf(ticks: RawTick[]) {
  // Each day on its own: the day-volume counter restarts every session.
  const series = volumeSteps(ticks);
  return { steps: packSteps(series.steps), segments: series.segments, full: series.full };
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const symbol = (searchParams.get('symbol') ?? '').trim();
  const key = await resolveTickKey(symbol, searchParams.get('key')).catch(() => undefined);
  if (!key) return NextResponse.json({ key: null, days: [], trades: [], coverage: null, steps: [], segments: [] });
  const stepsView = searchParams.get('view') === 'steps';
  const maxDays = stepsView ? STEPS_MAX_DAYS : MAX_DAYS;
  // Delta's day ends at 03:30 IST or so: until then its file still grows, and must not be kept as finished
  const now = Date.now() / 1000;
  const today = isDeltaKey(key) ? deltaDay(now) : istToday();
  // the server puts a finished day together ten minutes after its end: only then is it kept for good
  const unfinished = isDeltaKey(key) ? deltaDay(now - 3600) : today;

  if (searchParams.get('index')) {
    return NextResponse.json({ key, days: await tickDays(key, maxDays), today, v: TICKS_FORMAT }, { headers: { 'Cache-Control': 'no-store' } });
  }

  const day = searchParams.get('day');
  if (day) {
    if (!DAY_DIR.test(day)) return NextResponse.json({ error: 'bad day' }, { status: 400 });
    const ticks = day <= today ? await ticksOn(key, day) : [];
    // A finished day never changes. Today's grows while it records, so the browser revalidates it every pull: the tag
    // names how many ticks there are and the last one, and an unchanged day (after the close, a quiet minute) answers
    // 304 with no body.
    const etag = `W/"${TICKS_FORMAT}-${stepsView ? 's' : 't'}-${ticks.length}-${ticks.at(-1)?.t ?? 0}"`;
    const headers = {
      'Cache-Control': day < unfinished && ticks.length ? 'private, max-age=31536000, immutable' : 'private, no-cache',
      ETag: etag,
    };
    if (req.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
    if (stepsView) return NextResponse.json({ key, day, ...stepsOf(ticks) }, { headers });
    return NextResponse.json({ key, day, trades: classify(ticks), coverage: coverage(ticks) }, { headers });
  }

  const trades: Trade[] = [];
  const steps: PackedStep[] = [];
  const segments: [number, number][] = [];
  const full: [number, number][] = [];
  const have: string[] = [];
  const cov: number[] = [];
  for (const d of await tickDays(key, maxDays)) {
    try {
      const ticks = await ticksOn(key, d);
      if (!ticks.length) continue;
      have.push(d);
      if (stepsView) {
        const one = stepsOf(ticks);
        steps.push(...one.steps);
        segments.push(...one.segments);
        full.push(...(one.full ?? one.segments));
        continue;
      }
      const c = coverage(ticks);
      if (c != null) cov.push(c);
      trades.push(...classify(ticks));
    } catch {
      /* a malformed day: skip it */
    }
  }
  if (stepsView) return NextResponse.json({ key, days: have, steps, segments, full });
  return NextResponse.json({
    key,
    days: have,
    trades: trades.slice(-MAX_TRADES),
    /** Mean share of each day's volume the sampled ticks account for; null when unknown. */
    coverage: cov.length ? cov.reduce((a, b) => a + b, 0) / cov.length : null,
  });
}
