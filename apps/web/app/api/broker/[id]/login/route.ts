import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { fail } from '../../../../../lib/broker/http';
import { requireUser } from '../../../../../lib/broker/guards';
import { brokerById } from '../../../../../lib/broker/registry';
import { BrokerError } from '../../../../../lib/broker/types';

export const dynamic = 'force-dynamic';

/** `?from=ar`: come back to the AR Strategy page instead of the chart. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireUser();
    const broker = brokerById((await params).id);
    if (!broker.configured()) throw new BrokerError(`${broker.name} API key and secret are not set on the server`, 400);
    const state = randomBytes(16).toString('hex');
    const res = NextResponse.redirect(await broker.loginUrl(state));
    res.cookies.set(`broker_state_${broker.id}`, state, { httpOnly: true, sameSite: 'lax', maxAge: 600, path: '/' });
    if (new URL(req.url).searchParams.get('from') === 'ar') res.cookies.set('broker_from', 'ar', { httpOnly: true, sameSite: 'lax', maxAge: 600, path: '/' });
    else res.cookies.delete('broker_from');
    return res;
  } catch (e) {
    return fail(e);
  }
}
