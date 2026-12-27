import { NextResponse } from 'next/server';
import { deltaBalance, deltaConfigured, deltaDemo } from '../../../../lib/broker/delta';
import { limits, requireUser } from '../../../../lib/broker/guards';
import { fail } from '../../../../lib/broker/http';
import { kite } from '../../../../lib/broker/kite';
import { getToken } from '../../../../lib/broker/session-store';
import type { BrokerSetup, BrokerSetupResponse } from '../../../../lib/broker/setup';

export const dynamic = 'force-dynamic';

function zerodha(): BrokerSetup {
  const row = { id: 'kite' as const, name: 'Zerodha', trades: 'Indian futures and stocks', keys: ['KITE_API_KEY', 'KITE_API_SECRET'] };
  if (!kite.configured()) return { ...row, state: 'keys' };
  return getToken('kite') == null ? { ...row, state: 'login', note: 'Zerodha asks for a new sign-in every day' } : { ...row, state: 'connected', note: 'Until 6 am' };
}

async function delta(): Promise<BrokerSetup> {
  const row = { id: 'delta' as const, name: 'Delta Exchange', trades: 'Bitcoin, Ether and gold', keys: ['DELTA_API_KEY', 'DELTA_API_SECRET'] };
  if (!deltaConfigured()) return { ...row, state: 'keys' };
  try {
    const { inr } = await deltaBalance();
    return { ...row, state: 'connected', note: `${deltaDemo() ? 'Demo account' : 'Account'} balance ₹${Math.round(inr).toLocaleString('en-IN')}` };
  } catch (e) {
    return { ...row, state: 'problem', note: e instanceof Error ? e.message : String(e) };
  }
}

/** The two brokers of the AR strategy and whether each is connected. Answers names of settings, never their values. */
export async function GET() {
  try {
    await requireUser();
    const body: BrokerSetupResponse = { live: limits().live, local: !process.env.VERCEL, brokers: [zerodha(), await delta()] };
    return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return fail(e);
  }
}
