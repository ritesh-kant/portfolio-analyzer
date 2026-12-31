import { NextResponse } from 'next/server';
import { ArStore } from '../../../../../ar-trader/store';
import { AR_AUTO_STALE_MS, type ArPricesResponse } from '../../../../../lib/tv/ar-auto';
import { watchOf } from '../../../../../lib/tv/ar-live-view';

/**
 * The last price the trader saw of each market, for the unrealized profit on /ar-auto, and what each one is waiting for:
 *   GET ?account=live|replay  → { account, prices: { AXISBANK: { price, at, live } }, watch: [{ market, state, … }] }.
 * Its own small read: the trade list is slow to load and is served from memory.
 */
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const asked = new URL(req.url).searchParams.get('account') ?? 'live';
  const account = /^[a-z0-9_-]{1,20}$/.test(asked) ? asked : 'live';
  try {
    const store = await ArStore.open();
    const beats = await store.heartbeat
      .find({ _id: { $regex: `^${account}:` } }, {
        projection: {
          at: 1, lastPrice: 1, lastTickMs: 1, openTrades: 1, working: 1,
          ...Object.fromEntries(['environment', 'location', 'path', 'confirmation'].flatMap((k) => ['state', 'kind', 'text'].map((f) => [`checklist.${k}.${f}`, 1]))),
        },
      })
      .toArray();
    const now = Date.now();
    const body: ArPricesResponse = { account, prices: {}, watch: [] };
    for (const b of beats) {
      const market = b._id.slice(account.length + 1);
      const live = now - b.at < AR_AUTO_STALE_MS;
      // a checklist from before the trader stopped says nothing about now
      if (live) body.watch.push(watchOf(market, b));
      if (b.lastPrice == null) continue;
      body.prices[market] = { price: b.lastPrice, at: b.lastTickMs ?? b.at, live };
    }
    return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 503 });
  }
}
