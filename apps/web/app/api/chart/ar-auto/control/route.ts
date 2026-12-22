import { NextResponse } from 'next/server';
import { refuseStranger } from '../../../../../lib/auth/user';
import { ArStore } from '../../../../../ar-trader/store';

/**
 * The AR panel's switch for the AR auto trader:
 *   POST { enabled?: boolean, lots?: number, initial?: number }
 * Off = no new orders; a trade already open is still managed to its exit (its stop and target stay live).
 * The service re-reads this every 10 s.
 */
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const no = await refuseStranger();
  if (no) return no;
  let body: { enabled?: unknown; lots?: unknown; initial?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'bad JSON' }, { status: 400 });
  }
  const patch: { enabled?: boolean; lots?: number; initial?: number } = {};
  if (typeof body.enabled === 'boolean') patch.enabled = body.enabled;
  if (typeof body.lots === 'number' && Number.isInteger(body.lots) && body.lots >= 1 && body.lots <= 10) patch.lots = body.lots;
  if (typeof body.initial === 'number' && Number.isFinite(body.initial) && body.initial > 0) patch.initial = body.initial;
  if (!Object.keys(patch).length) return NextResponse.json({ error: 'nothing to change' }, { status: 400 });
  try {
    const store = await ArStore.open();
    const c = await store.writeControl(patch);
    return NextResponse.json({ ok: true, enabled: c.enabled, lots: c.lots, initial: c.initial });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 503 });
  }
}
