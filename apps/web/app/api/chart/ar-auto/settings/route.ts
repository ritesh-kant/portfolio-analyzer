import { NextResponse } from 'next/server';
import { refuseStranger } from '../../../../../lib/auth/user';
import { AR_PER_MARKET, cleanCfg, traderPart } from '../../../../../lib/tv/ar-shared';
import type { ArStrategyCfg } from '../../../../../lib/tv/ar-strategy';
import { ArStore } from '../../../../../ar-trader/store';

/**
 * The chart posts its AR Strategy settings here whenever they change, so the AR auto trader (which has no browser)
 * uses the same ones:
 *   POST { cfg, nse: boolean }  → the shared part always; the per-market part (trade window, flat time, session
 *                                 legs, breakeven) only from a chart on an NSE symbol (`nse: true`).
 * Only known settings with the default's type are kept.
 */
export const dynamic = 'force-dynamic';


export async function POST(req: Request) {
  const no = await refuseStranger();
  if (no) return no;
  let body: { cfg?: Record<string, unknown>; nse?: boolean };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'bad JSON' }, { status: 400 });
  }
  const cfg = cleanCfg(body.cfg ?? {});
  const patch: { shared: Partial<ArStrategyCfg>; nse?: Partial<ArStrategyCfg> } = { shared: traderPart(cfg) };
  if (body.nse) {
    const nse: Record<string, unknown> = {};
    for (const k of AR_PER_MARKET) if ((cfg as Record<string, unknown>)[k] !== undefined) nse[k] = (cfg as Record<string, unknown>)[k];
    patch.nse = nse as Partial<ArStrategyCfg>;
  }
  try {
    const store = await ArStore.open();
    const control = await store.writeControl(patch);
    return NextResponse.json({ ok: true, updatedAt: control.updatedAt });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 503 });
  }
}
