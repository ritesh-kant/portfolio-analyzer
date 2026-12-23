import { NextResponse } from 'next/server';
import { ArStore, CONTROL_ID } from '../../../../ar-trader/store';
import { LIVE_MARKETS } from '../../../../ar-trader/symbols';
import { refuseStranger } from '../../../../lib/auth/user';
import { livePresets } from '../../../../lib/tv/ar-presets';
import { type StrategyBeat, buildStrategy } from '../../../../lib/phone/strategy';

/** GET → the phone app's Strategy screen (lib/phone/strategy.ts). The switch itself is POST /api/chart/ar-auto/control. */
export const dynamic = 'force-dynamic';

export async function GET() {
  const no = await refuseStranger();
  if (no) return no;
  try {
    const store = await ArStore.open();
    const [beats, control] = await Promise.all([
      store.heartbeat
        .find({ _id: { $regex: '^live(:|$)' } }, { projection: { at: 1, status: 1, lastPrice: 1, checklist: 1, openTrades: 1 } })
        .toArray(),
      store.control.findOne({ _id: CONTROL_ID }, { projection: { enabled: 1, live: 1, lives: 1 } }),
    ]);
    const body = buildStrategy({
      beats: beats as unknown as StrategyBeat[],
      enabled: control?.enabled === true,
      lives: control?.lives || control?.live ? livePresets(control, 'futures').map((l) => l.name) : null,
      markets: LIVE_MARKETS,
      nowMs: Date.now(),
    });
    return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error('phone strategy:', e);
    return NextResponse.json({ error: 'The strategy could not be read' }, { status: 503 });
  }
}
