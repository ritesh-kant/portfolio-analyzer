import { NextResponse } from 'next/server';
import { accountView } from '../../../../ar-trader/core';
import { ArStore } from '../../../../ar-trader/store';
import { AR_AUTO_STALE_MS, type ArAutoResponse } from '../../../../lib/tv/ar-auto';

/**
 * The AR auto paper trader's state for the chart (ar-trader/ writes it to Mongo):
 *   GET ?account=live|replay  → heartbeat, switch + lots, the account's trades (newest 100) and its balance.
 * Without ?account the live account is shown, unless only a replay is running right now.
 * Settings and the switch are written by ./settings and ./control.
 */
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const asked = new URL(req.url).searchParams.get('account');
  const empty = (error: string): ArAutoResponse => ({
    available: false,
    error,
    account: asked ?? 'live',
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
    const fresh = (id: string) => beats.some((b) => b._id === id && now - b.at < AR_AUTO_STALE_MS);
    const account = asked && /^[a-z0-9_-]{1,20}$/.test(asked) ? asked : !fresh('live') && fresh('replay') ? 'replay' : 'live';
    const heartbeat = beats.find((b) => b._id === account) ?? null;
    const trades = await store.tradesOf(account, { limit: 100 });
    const body: ArAutoResponse = {
      available: true,
      account,
      heartbeat,
      running: fresh(account),
      control: { enabled: control.enabled, lots: control.lots, initial: control.initial, updatedAt: control.updatedAt },
      trades,
      view: accountView(trades, control.initial, heartbeat?.lastPrice ?? null),
    };
    return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return NextResponse.json(empty(e instanceof Error ? e.message : String(e)), { headers: { 'Cache-Control': 'no-store' } });
  }
}
