import { NextResponse } from 'next/server';
import { ArStore } from '../../../../../ar-trader/store';
import type { ArTradesResponse } from '../../../../../lib/tv/ar-auto';
import { withContracts } from '../../../../../lib/tv/recorded-contracts.server';

/**
 * Every trade of an AR auto account, for the /ar-auto review page:
 *   GET ?account=live|replay  → { accounts, account, trades } (oldest first, at most 5,000).
 */
export const dynamic = 'force-dynamic';

/**
 * The Mongo read is slow (~14 s for ~180 KB over the Atlas link), so the last answer per account is kept in memory
 * and served at once; when it is older than FRESH_MS a refresh runs in the background (stale-while-revalidate).
 */
const FRESH_MS = 15_000;
const cache = new Map<string, { at: number; body: ArTradesResponse; pending?: Promise<ArTradesResponse> }>();

async function load(account: string): Promise<ArTradesResponse> {
  const store = await ArStore.open();
  const [accounts, trades] = await Promise.all([store.accounts(), store.slimTrades(account)]);
  return { accounts: [...new Set(['live', ...accounts])], account, trades: await withContracts(trades) };
}

function refresh(account: string): Promise<ArTradesResponse> {
  const hit = cache.get(account);
  if (hit?.pending) return hit.pending;
  const pending = load(account).then(
    (body) => {
      cache.set(account, { at: Date.now(), body });
      return body;
    },
    (e) => {
      const cur = cache.get(account);
      if (cur) cur.pending = undefined;
      throw e;
    },
  );
  if (hit) hit.pending = pending;
  else cache.set(account, { at: 0, body: undefined as unknown as ArTradesResponse, pending });
  return pending;
}

export async function GET(req: Request) {
  const asked = new URL(req.url).searchParams.get('account') ?? 'live';
  const account = /^[a-z0-9_-]{1,20}$/.test(asked) ? asked : 'live';
  try {
    const hit = cache.get(account);
    let body: ArTradesResponse;
    if (hit?.body) {
      body = hit.body;
      if (Date.now() - hit.at > FRESH_MS) refresh(account).catch(() => {});
    } else {
      body = await refresh(account);
    }
    return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 503 });
  }
}
