import { NextResponse } from 'next/server';
import { ArStore } from '../../../../ar-trader/store';
import { refuseStranger } from '../../../../lib/auth/user';
import { buildCrypto } from '../../../../lib/phone/crypto';
import { recorderAt } from '../../../../lib/phone/recorder.server';
import { presetRuns } from '../../../../lib/phone/replays.server';
import { cryptoPreset } from '../../../../lib/phone/test-trades.server';

/**
 * GET → the test trades in Bitcoin, Ether and gold for the phone's Trades screen (lib/phone/crypto.ts), as last worked
 * out. GET ?run=1 → the same after replaying what is missing, as /api/phone/presets does. The newest saved preset only:
 * two versions of one idea would count the same trade twice.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const BUDGET_MS = 35_000;

export async function GET(req: Request) {
  const no = await refuseStranger();
  if (no) return no;
  try {
    const store = await ArStore.open();
    const [item, recorder] = await Promise.all([cryptoPreset(store), recorderAt()]);
    const { runs, pending } = await presetRuns(store, item ? [item] : [], new URL(req.url).searchParams.get('run') === '1' ? BUDGET_MS : 0, 'crypto');
    const body = buildCrypto({ trades: item ? (runs.get(item.id)?.trades ?? []) : [], hours: item?.cfg ?? null, recorderAt: recorder, pending, nowMs: Date.now() });
    return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error('phone crypto:', e);
    return NextResponse.json({ error: 'The trades could not be read' }, { status: 503 });
  }
}
