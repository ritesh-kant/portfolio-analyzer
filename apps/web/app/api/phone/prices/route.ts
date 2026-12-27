import { NextResponse } from 'next/server';
import { refuseStranger } from '../../../../lib/auth/user';
import { deltaPrices } from '../../../../lib/phone/delta';

/** GET → the last price of Bitcoin, Ether and gold by symbol, for the phone's list of markets. One that fails is left out. */
export const dynamic = 'force-dynamic';

export async function GET() {
  const no = await refuseStranger();
  if (no) return no;
  return NextResponse.json({ at: Date.now(), refreshMs: null, prices: await deltaPrices() }, { headers: { 'Cache-Control': 'no-store' } });
}
