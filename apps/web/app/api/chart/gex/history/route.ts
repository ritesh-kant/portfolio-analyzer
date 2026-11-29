import { promises as fs } from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { GAMMA_SNAPSHOTS } from '../../../../../lib/tv/futures-cache.server';
import { ArStore } from '../../../../../ar-trader/store';
import { type GammaSnap, mergeSnapshots, parseSnapshots, snapshotFileName } from '../../../../../lib/tv/gamma-history';

/**
 * Recorded gamma snapshots for a symbol, oldest first, for the AR strategy's gamma regime, levels and targets:
 *   - the Mac recorder's (`pnpm bt:gex` → research/backtests/gamma_snapshots/<SYMBOL>.jsonl), and
 *   - the AR auto trader's own (it reads the option chain every 15 minutes of the session and keeps them in Mongo),
 *     from the last 30 days, so the chart sees the levels the service traded on.
 * Empty when nothing was recorded. Mongo being unreachable only leaves the second source out.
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
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const symbol = (new URL(req.url).searchParams.get('symbol') ?? '').trim();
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
