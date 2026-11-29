import { NextResponse } from 'next/server';
import { ArStore } from '../../../../../ar-trader/store';
import type { ArTradesResponse } from '../../../../../lib/tv/ar-auto';

/**
 * Every trade of an AR auto account, for the /ar-auto review page:
 *   GET ?account=live|replay  → { accounts, account, trades } (oldest first, at most 5,000).
 */
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const asked = new URL(req.url).searchParams.get('account') ?? 'live';
  const account = /^[a-z0-9_-]{1,20}$/.test(asked) ? asked : 'live';
  try {
    const store = await ArStore.open();
    const [accounts, trades] = await Promise.all([store.accounts(), store.allTrades(account)]);
    const body: ArTradesResponse = { accounts: [...new Set(['live', ...accounts])], account, trades };
    return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 503 });
  }
}
