import { NextResponse } from 'next/server';
import { ArStore } from '../../../../../ar-trader/store';
import { AR_AUTO_STALE_MS, type ArPricesResponse } from '../../../../../lib/tv/ar-auto';

/**
 * The last price the trader saw of each market, for the unrealized profit on /ar-auto:
 *   GET ?account=live|replay  → { account, prices: { AXISBANK: { price, at, live } } }.
 * Its own small read: the trade list is slow to load and is served from memory.
 */
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const asked = new URL(req.url).searchParams.get('account') ?? 'live';
  const account = /^[a-z0-9_-]{1,20}$/.test(asked) ? asked : 'live';
  try {
    const store = await ArStore.open();
    const beats = await store.heartbeat
      .find({ _id: { $regex: `^${account}:` } }, { projection: { at: 1, lastPrice: 1, lastTickMs: 1 } })
      .toArray();
    const now = Date.now();
    const body: ArPricesResponse = { account, prices: {} };
    for (const b of beats) {
      if (b.lastPrice == null) continue;
      body.prices[b._id.slice(account.length + 1)] = { price: b.lastPrice, at: b.lastTickMs ?? b.at, live: now - b.at < AR_AUTO_STALE_MS };
    }
    return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 503 });
  }
}
