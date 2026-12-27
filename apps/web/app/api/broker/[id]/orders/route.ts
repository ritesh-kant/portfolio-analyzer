import { NextResponse } from 'next/server';
import { fail } from '../../../../../lib/broker/http';
import { requireSameOrigin, requireUser, validOrderId, validateModify, validateOrder } from '../../../../../lib/broker/guards';
import { brokerById, sessionOf } from '../../../../../lib/broker/registry';
import { BrokerError, type ModifyOrder, type PlaceOrder } from '../../../../../lib/broker/types';

export const dynamic = 'force-dynamic';

function connected(id: string) {
  const broker = brokerById(id);
  const token = sessionOf(broker);
  if (!token) throw new BrokerError('Not connected', 401);
  return { api: broker.connect(token), futures: broker.futures };
}

/**
 * Plain orders only on NSE: those brokers' REST APIs take no stop atomically with the entry, so the ticket places it as
 * a separate order you can see and cancel. A futures broker (Delta) gets its stop loss with the entry.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requireSameOrigin(req);
    await requireUser();
    const { api, futures } = connected((await params).id);
    const order = validateOrder((await req.json()) as PlaceOrder, futures);
    return NextResponse.json(await api.place(order));
  } catch (e) {
    return fail(e);
  }
}

/** Edit an open order in place (price, trigger, quantity, type); same caps as a new order. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requireSameOrigin(req);
    await requireUser();
    const { api, futures } = connected((await params).id);
    await api.modify(validateModify((await req.json()) as ModifyOrder, futures));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requireSameOrigin(req);
    await requireUser();
    const orderId = validOrderId(new URL(req.url).searchParams.get('orderId'));
    await connected((await params).id).api.cancel(orderId);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
