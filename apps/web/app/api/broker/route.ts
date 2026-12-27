import { NextResponse } from 'next/server';
import { fail } from '../../../lib/broker/http';
import { limits, requireUser } from '../../../lib/broker/guards';
import { allBrokers, sessionOf } from '../../../lib/broker/registry';

export const dynamic = 'force-dynamic';

/** Which brokers exist, which are set up, which hold a valid token today, and whether real orders are switched on. */
export async function GET() {
  try {
    await requireUser();
    const { live, maxQty, maxNotional } = limits();
    return NextResponse.json({
      live,
      maxQty,
      maxNotional,
      brokers: allBrokers().map((b) => ({
        id: b.id,
        name: b.name,
        configured: b.configured(),
        connected: sessionOf(b) != null,
        /** No daily sign-in: `connected` then only means the key is there; the first snapshot proves it. */
        keyOnly: b.session != null,
        futures: b.futures != null,
        demo: b.futures?.demo() ?? false,
      })),
    });
  } catch (e) {
    return fail(e);
  }
}
