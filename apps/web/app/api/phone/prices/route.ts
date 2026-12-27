import { NextResponse } from 'next/server';
import { ArStore } from '../../../../ar-trader/store';
import { refuseStranger } from '../../../../lib/auth/user';
import { deltaPrices } from '../../../../lib/phone/delta';
import { cryptoPreset } from '../../../../lib/phone/test-trades.server';

/**
 * GET → the last price of Bitcoin, Ether and gold by symbol, for the phone's list of markets. One that fails is left out.
 * GET ?preset=1 → the same with the preset that makes the test trades, for the Now screen; nothing is replayed.
 */
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const no = await refuseStranger();
  if (no) return no;
  const headers = { 'Cache-Control': 'no-store' };
  if (new URL(req.url).searchParams.get('preset') !== '1') return NextResponse.json({ at: Date.now(), refreshMs: null, prices: await deltaPrices() }, { headers });
  try {
    const [prices, item] = await Promise.all([deltaPrices(), ArStore.open().then(cryptoPreset)]);
    return NextResponse.json({ at: Date.now(), refreshMs: 60_000, prices, preset: item ? { id: item.id, name: item.name } : null }, { headers });
  } catch (e) {
    console.error('phone prices:', e);
    return NextResponse.json({ error: 'The preset could not be read' }, { status: 503 });
  }
}
