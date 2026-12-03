import { NextResponse } from 'next/server';
import { AR_PER_MARKET, traderPart } from '../../../../../lib/tv/ar-shared';
import { AR_STRATEGY_DEFAULTS, type ArStrategyCfg } from '../../../../../lib/tv/ar-strategy';
import { ArStore } from '../../../../../ar-trader/store';

/**
 * The chart posts its AR Strategy settings here whenever they change, so the AR auto trader (which has no browser)
 * uses the same ones:
 *   POST { cfg, nse: boolean }  → the shared part always; the per-market part (trade window, flat time, session
 *                                 legs, breakeven) only from a chart on an NSE symbol (`nse: true`).
 * Only known settings with the default's type are kept.
 */
export const dynamic = 'force-dynamic';


function clean(cfg: Record<string, unknown>): Partial<ArStrategyCfg> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(cfg)) {
    const def = (AR_STRATEGY_DEFAULTS as unknown as Record<string, unknown>)[k];
    if (def === undefined || typeof v !== typeof def) continue;
    if (typeof v === 'number' && !Number.isFinite(v)) continue;
    out[k] = v;
  }
  return out as Partial<ArStrategyCfg>;
}

export async function POST(req: Request) {
  let body: { cfg?: Record<string, unknown>; nse?: boolean };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'bad JSON' }, { status: 400 });
  }
  const cfg = clean(body.cfg ?? {});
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
