import { NextResponse } from 'next/server';
import { resolveCfg } from '../../../../../ar-trader/core';
import { refuseStranger } from '../../../../../lib/auth/user';
import { ArStore } from '../../../../../ar-trader/store';
import { isPresetMarket, liveId, livePresets, type PresetMarket } from '../../../../../lib/tv/ar-presets';
import { AR_AUTO_STALE_MS } from '../../../../../lib/tv/ar-auto';
import { refusedLive, sameCfg } from '../../../../../lib/tv/ar-shared';

/**
 * Which saved presets paper trade live. Any number can, each in its own book:
 *   GET                              → { lives: [{ name, market, appliedAt, outdated, cfg? }], enabled, trader }
 *                                      (outdated = the preset was saved with other settings since; cfg = those it
 *                                      trades with, sent only then)
 *   POST { name, market, on: true }  → the preset, as saved now, goes live (again = its newer version); 409 with the
 *                                      reason when it uses a chart-and-replay-only rule (`refusedLive`)
 *   POST { name, market, on: false } → it takes no new trades; its open trade is managed to the exit
 * The trader reads this within 10 s; setups confirmed before then are not booked. `trader` says what the version
 * that last ran can do: 'several', or 'one' (it follows `live`, the first futures preset, only).
 */
export const dynamic = 'force-dynamic';

/** The markets the trader can trade: cash stocks and Delta's crypto and gold are recorded, not traded yet. */
const TRADED: readonly PresetMarket[] = ['futures'];

async function state(store: ArStore) {
  const [control, presets, beats] = await Promise.all([
    store.readControl(),
    store.listPresets(),
    store.heartbeat.find({ _id: { $regex: '^live:' } }, { projection: { at: 1, presets: 1, afterTarget: 1 } }).toArray(),
  ]);
  const lives = livePresets(control).map((l) => {
    const saved = presets.find((p) => p._id === liveId(l));
    const outdated = !!saved && !sameCfg(resolveCfg(saved.settings, true), resolveCfg(l.cfg, true));
    return { name: l.name, market: l.market ?? 'futures', appliedAt: l.appliedAt, outdated, ...(outdated ? { cfg: l.cfg } : {}) };
  });
  // what the version that last ran can do, whether or not it is running now
  const newest = beats.reduce<(typeof beats)[number] | null>((a, b) => (!a || b.at > a.at ? b : a), null);
  return {
    lives,
    // the first futures one: what /ar-auto's header names
    live: lives.find((l) => l.market === 'futures') ?? null,
    enabled: control.enabled,
    trader: newest?.presets ? 'several' : 'one',
    /** It follows each preset's own choice at the target; false = it takes the profit there, whatever the preset says. */
    pastTarget: newest?.afterTarget === true,
    running: newest != null && Date.now() - newest.at < AR_AUTO_STALE_MS,
    traded: TRADED,
  };
}

const fail = (e: unknown) => NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 503 });

export async function GET() {
  try {
    return NextResponse.json(await state(await ArStore.open()), { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: Request) {
  const no = await refuseStranger();
  if (no) return no;
  const body = (await req.json().catch(() => null)) as { name?: unknown; market?: unknown; on?: unknown } | null;
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  if (!name || !isPresetMarket(body?.market) || typeof body?.on !== 'boolean') {
    return NextResponse.json({ error: 'name, market and on are needed' }, { status: 400 });
  }
  const market = body.market;
  if (body.on && !TRADED.includes(market)) return NextResponse.json({ error: 'the trader only trades futures: stocks, crypto and gold are recorded for testing' }, { status: 409 });
  try {
    const store = await ArStore.open();
    if (body.on) {
      const preset = await store.findPreset(name, market);
      if (!preset) return NextResponse.json({ error: `no saved preset “${name}”` }, { status: 404 });
      const refused = refusedLive(preset.settings);
      if (refused) return NextResponse.json({ error: refused }, { status: 409 });
      await store.setLive(preset.name, market, preset.settings);
    } else await store.setLive(name, market, null);
    return NextResponse.json(await state(store));
  } catch (e) {
    return fail(e);
  }
}
