import { promises as fs } from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { GAMMA_SNAPSHOTS } from '../../../../../lib/tv/futures-cache.server';
import { ArStore } from '../../../../../ar-trader/store';
import { nseFrontMonthSince } from '../../../../../lib/tv/ar';
import { deltaDay, isDeltaSymbol } from '../../../../../lib/tv/delta-market';
import { expiredContract } from '../../../../../lib/tv/recorded-contracts.server';
import { type GammaSnap, mergeSnapshots, parseSnapshots, snapshotFileName } from '../../../../../lib/tv/gamma-history';

/**
 * Recorded gamma snapshots for a symbol, oldest first, for the AR strategy's gamma regime, levels and targets:
 *   - the Mac recorder's (`pnpm bt:gex` → research/backtests/gamma_snapshots/<SYMBOL>.jsonl), and
 *   - the AR auto trader's own (it reads the option chain every 15 minutes of the session and keeps them in Mongo),
 *     from the last 30 days, so the chart sees the levels the service traded on.
 * Empty when nothing was recorded. Mongo being unreachable only leaves the second source out.
 *
 * Both are kept under the front month's symbol, scaled to the contract that was the front month then. An expired contract
 * (`TCS26DECFUT.NFO`, an old trade's chart) gets those of its own weeks as the front month.
 *
 * Bitcoin, Ether and gold have one source, Mongo (`ar_delta_gamma`), and four times as many snapshots a day: the last
 * ten days, and with `at` (a past trade shown on the chart, unix seconds) the days around it.
 */
const SERVICE_DAYS = 30;

async function serviceSnaps(symbol: string, since = Math.floor(Date.now() / 1000) - SERVICE_DAYS * 86_400): Promise<GammaSnap[]> {
  try {
    const store = await ArStore.open();
    return await store.gammaSince(symbol, since);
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
  const past = await expiredContract(symbol);
  const kept = past ? `${past.market}1!.NFO` : symbol;
  const file = snapshotFileName(kept);
  if (!file) return NextResponse.json({ snaps: [] });
  const local = fs
    .readFile(path.join(GAMMA_SNAPSHOTS, file), 'utf8')
    .then(parseSnapshots)
    .catch(() => [] as GammaSnap[]);
  const [mac, service] = await Promise.all([local, serviceSnaps(kept, past ? (nseFrontMonthSince(past.contract.expiry) ?? undefined) : undefined)]);
  // the service's rows went through Mongo: keep only well-formed ones, as the file reader does
  const ok = service.filter((s) => Number.isFinite(s.asOf) && Number.isFinite(s.scale) && s.scale > 0 && s.all);
  let snaps = mergeSnapshots(mac, ok);
  if (past) {
    const [from, to] = [nseFrontMonthSince(past.contract.expiry) ?? 0, Date.parse(`${past.contract.expiry}T23:59:59+05:30`) / 1000];
    snaps = snaps.filter((s) => s.asOf >= from && s.asOf <= to);
  }
  return NextResponse.json({ snaps }, { headers: { 'Cache-Control': 'no-store' } });
}
