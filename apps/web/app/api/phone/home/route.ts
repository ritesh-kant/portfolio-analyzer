import { NextResponse } from 'next/server';
import { ArStore, CONTROL_ID } from '../../../../ar-trader/store';
import { refuseStranger } from '../../../../lib/auth/user';
import { HOME_TRADE_FIELDS, buildHome, homeSince, type HomeBeat, type HomeTrade } from '../../../../lib/phone/home';

/** GET → everything the phone app's Trades screen shows (lib/phone/home.ts), in one small answer. Live account only. */
export const dynamic = 'force-dynamic';

export async function GET() {
  const no = await refuseStranger();
  if (no) return no;
  try {
    const nowMs = Date.now();
    const store = await ArStore.open();
    const [trades, beats, control] = await Promise.all([
      store.trades
        .find({ account: 'live', day: { $gte: homeSince(nowMs) }, status: { $in: ['open', 'closed'] } }, { projection: { _id: 0, ...HOME_TRADE_FIELDS } })
        .toArray(),
      store.heartbeat
        .find(
          { _id: { $regex: '^live(:|$)' } },
          { projection: { at: 1, status: 1, lastPrice: 1, 'checklist.environment.state': 1, 'checklist.location.state': 1, 'checklist.path.state': 1, 'checklist.confirmation.state': 1 } },
        )
        .toArray(),
      store.control.findOne({ _id: CONTROL_ID }, { projection: { enabled: 1, lives: 1 } }),
    ]);
    // a list of live presets that is empty means nothing trades, whatever the switch says (Control.lives)
    const enabled = control?.enabled === true && control.lives?.length !== 0;
    const body = buildHome({ trades: trades as unknown as HomeTrade[], beats: beats as unknown as HomeBeat[], enabled, nowMs });
    return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error('phone home:', e);
    return NextResponse.json({ error: 'The trades could not be read' }, { status: 503 });
  }
}
