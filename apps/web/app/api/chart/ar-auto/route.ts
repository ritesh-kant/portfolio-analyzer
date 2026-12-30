import { NextResponse } from 'next/server';
import { accountView } from '../../../../ar-trader/core';
import { ArStore } from '../../../../ar-trader/store';
import { AR_AUTO_STALE_MS, type ArAutoResponse } from '../../../../lib/tv/ar-auto';
import { withContracts } from '../../../../lib/tv/recorded-contracts.server';

/**
 * The AR auto paper trader's state for the chart (ar-trader/ writes it to Mongo):
 *   GET ?account=live|replay&market=NIFTY  → that future's heartbeat, the switch + lots, the account's trades (every
 *   future, newest 100) and its balance (open trade and resting order of `market`).
 * Without ?account the live account is shown, unless only a replay is running right now; without ?market, NIFTY.
 * Settings and the switch are written by ./settings and ./control.
 */
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const asked = q.get('account');
  const askedMarket = (q.get('market') ?? 'NIFTY').toUpperCase();
  const market = /^[A-Z0-9&-]{1,20}$/.test(askedMarket) ? askedMarket : 'NIFTY';
  const empty = (error: string): ArAutoResponse => ({
    available: false,
    error,
    account: asked ?? 'live',
    market,
    markets: [],
    heartbeat: null,
    running: false,
    control: { enabled: false, lots: 1, initial: 500_000, updatedAt: 0 },
    trades: [],
    view: null,
  });
  let store: ArStore;
  try {
    store = await ArStore.open();
  } catch (e) {
    return NextResponse.json(empty(e instanceof Error ? e.message : String(e)), { headers: { 'Cache-Control': 'no-store' } });
  }
  try {
    const now = Date.now();
    const [beats, control] = await Promise.all([store.heartbeat.find({}).toArray(), store.readControl()]);
    // heartbeats: '<account>:<market>' per future, '<account>' for the process (holiday, setup error)
    const ofAccount = (acc: string) => beats.filter((b) => b._id === acc || String(b._id).startsWith(`${acc}:`));
    const fresh = (acc: string) => ofAccount(acc).some((b) => now - b.at < AR_AUTO_STALE_MS);
    const account = asked && /^[a-z0-9_-]{1,20}$/.test(asked) ? asked : !fresh('live') && fresh('replay') ? 'replay' : 'live';
    const mine = beats.find((b) => b._id === `${account}:${market}`) ?? null;
    const proc = beats.find((b) => b._id === account) ?? null;
    // the newer of this future's and the process's (a holiday after yesterday's session shows the holiday)
    const heartbeat = mine && (!proc || mine.at >= proc.at) ? mine : (proc ?? mine);
    const trades = await withContracts(await store.tradesOf(account, { limit: 100 }));
    const body: ArAutoResponse = {
      available: true,
      account,
      market,
      markets: ofAccount(account).map((b) => String(b._id).split(':')[1]).filter((m): m is string => !!m).sort(),
      heartbeat,
      running: heartbeat != null && now - heartbeat.at < AR_AUTO_STALE_MS,
      control: {
        enabled: control.enabled,
        lots: control.lots,
        initial: control.initial,
        updatedAt: control.updatedAt,
        live: control.live ? { name: control.live.name, appliedAt: control.live.appliedAt } : null,
      },
      trades,
      view: accountView(trades, control.initial, mine?.lastPrice ?? null, market),
    };
    return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return NextResponse.json(empty(e instanceof Error ? e.message : String(e)), { headers: { 'Cache-Control': 'no-store' } });
  }
}
