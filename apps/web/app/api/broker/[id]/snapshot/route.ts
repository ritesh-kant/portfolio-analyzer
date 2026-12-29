import { NextResponse } from 'next/server';
import { fail } from '../../../../../lib/broker/http';
import { requireUser } from '../../../../../lib/broker/guards';
import { brokerById, sessionOf } from '../../../../../lib/broker/registry';
import { clearToken } from '../../../../../lib/broker/session-store';
import { BrokerError } from '../../../../../lib/broker/types';

export const dynamic = 'force-dynamic';

/** Orders and positions as the broker reports them: the chart draws these and keeps no copy of its own. */
/** The account name never changes within a token's life; asking for it on every 3 s poll only added a round trip. */
const users = new Map<string, string>();

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireUser();
    const broker = brokerById((await params).id);
    const token = sessionOf(broker);
    if (!token) throw new BrokerError('Not connected', 401);
    const api = broker.connect(token);
    try {
      // Load the instrument master now, so the first order does not wait for it.
      void broker.warm?.().catch(() => undefined);
      const cached = users.get(token);
      const [user, orders, positions, balance] = await Promise.all([
        cached ?? api.profile().then((p) => (users.set(token, p.user), p.user)),
        api.orders(),
        api.positions(),
        api.balance?.(),
      ]);
      return NextResponse.json({ user, orders, positions, balance });
    } catch (e) {
      if (e instanceof BrokerError && e.status === 401) clearToken(broker.id);
      throw e;
    }
  } catch (e) {
    return fail(e);
  }
}
