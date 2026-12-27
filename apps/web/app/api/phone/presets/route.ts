import { NextResponse } from 'next/server';
import { ArStore, CONTROL_ID } from '../../../../ar-trader/store';
import { refuseStranger } from '../../../../lib/auth/user';
import { type PaperTrade, buildPresets, presetItems } from '../../../../lib/phone/presets';
import { presetRuns } from '../../../../lib/phone/replays.server';

/**
 * GET ?market=crypto → the presets for Bitcoin, Ether and gold instead of the futures.
 * GET → the phone app's presets (lib/phone/presets.ts) with the replays kept from last time, at once.
 * GET ?run=1 → the same after working on the replays that are missing or old, for up to BUDGET_MS; `pending` says how
 * many are left, and the phone asks again. Starting and stopping a preset is POST /api/chart/ar-auto/live.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const BUDGET_MS = 35_000;

export async function GET(req: Request) {
  const no = await refuseStranger();
  if (no) return no;
  try {
    const store = await ArStore.open();
    const [presets, control, trades] = await Promise.all([
      store.listPresets(),
      store.control.findOne({ _id: CONTROL_ID }, { projection: { enabled: 1, live: 1, lives: 1 } }),
      store.trades
        .find(
          { account: 'live', status: 'closed', preset: { $type: 'string' } },
          { projection: { _id: 0, day: 1, preset: 1, dir: 1, qty: 1, entry: 1, exit: 1, pnl: 1, pointValue: 1, currency: 1, status: 1 } },
        )
        .toArray(),
    ]);
    const q = new URL(req.url).searchParams, market = q.get('market') === 'crypto' ? 'crypto' : 'futures';
    const items = presetItems(presets, control ?? {}, market);
    const { runs, pending } = await presetRuns(store, items, q.get('run') === '1' ? BUDGET_MS : 0, market);
    const body = buildPresets({ items, trades: trades as PaperTrade[], runs, enabled: control?.enabled === true, pending, nowMs: Date.now() });
    return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error('phone presets:', e);
    return NextResponse.json({ error: 'The presets could not be read' }, { status: 503 });
  }
}
