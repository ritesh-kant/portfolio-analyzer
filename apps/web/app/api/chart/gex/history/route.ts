import { promises as fs } from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { GAMMA_SNAPSHOTS } from '../../../../../lib/tv/futures-cache.server';
import { ArStore } from '../../../../../ar-trader/store';
import { deltaDay, isDeltaSymbol } from '../../../../../lib/tv/delta-market';
import { type GammaSnap, mergeSnapshots, parseSnapshots, snapshotFileName } from '../../../../../lib/tv/gamma-history';

/**
 * Recorded gamma snapshots for a symbol, oldest first, for the AR strategy's gamma regime, levels and targets:
 *   - the Mac recorder's (`pnpm bt:gex` → research/backtests/gamma_snapshots/<SYMBOL>.jsonl), and
 *   - the AR auto trader's own (it reads the option chain every 15 minutes of the session and keeps them in Mongo),
 *     from the last 30 days, so the chart sees the levels the service traded on.
 * Empty when nothing was recorded. Mongo being unreachable only leaves the second source out.
 *
 * Bitcoin, Ether and gold have one source, Mongo (`ar_delta_gamma`), and four times as many snapshots a day: the last
 * ten days, and with `at` (a past trade shown on the chart, unix seconds) the days around it.
 */
const SERVICE_DAYS = 30;

async function serviceSnaps(symbol: string): Promise<GammaSnap[]> {
  try {
    const store = await ArStore.open();
    return await store.gammaSince(symbol, Math.floor(Date.now() / 1000) - SERVICE_DAYS * 86_400);
  } catch {
    return [];
  }
}
const DELTA_DAYS = 10;

async function deltaSnaps(symbol: string, at: number): Promise<GammaSnap[]> {
  const day = (back: number, from = Date.now() / 1000) => deltaDay(from - back * 86_400);
  const spans: [string, string][] = [[day(DELTA_DAYS), day(-1)]];
  if (at > 0 && day(-1, at) < spans[0]![0]) spans.unshift([day(3, at), day(-1, at)]);
  try {
    const store = await ArStore.open();
    return (await Promise.all(spans.map(([from, to]) => store.deltaGammaOf(symbol, from, to)))).flat();
  } catch {
    return [];
  }
}
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const query = new URL(req.url).searchParams;
  const symbol = (query.get('symbol') ?? '').trim();
  if (isDeltaSymbol(symbol)) {
    const at = Number(query.get('at')) || 0;
    return NextResponse.json({ snaps: await deltaSnaps(symbol.toUpperCase(), at < 1e11 ? at : 0) }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const file = snapshotFileName(symbol);
  if (!file) return NextResponse.json({ snaps: [] });
  const local = fs
    .readFile(path.join(GAMMA_SNAPSHOTS, file), 'utf8')
    .then(parseSnapshots)
    .catch(() => [] as GammaSnap[]);
  const [mac, service] = await Promise.all([local, serviceSnaps(symbol)]);
  // the service's rows went through Mongo: keep only well-formed ones, as the file reader does
  const ok = service.filter((s) => Number.isFinite(s.asOf) && Number.isFinite(s.scale) && s.scale > 0 && s.all);
  return NextResponse.json({ snaps: mergeSnapshots(mac, ok) }, { headers: { 'Cache-Control': 'no-store' } });
}
