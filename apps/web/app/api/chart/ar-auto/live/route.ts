import { NextResponse } from 'next/server';
import { ArStore } from '../../../../../ar-trader/store';
import { isPresetMarket, livePresets, type PresetMarket } from '../../../../../lib/tv/ar-presets';
import { AR_AUTO_STALE_MS } from '../../../../../lib/tv/ar-auto';

/**
 * Which saved presets paper trade live. Any number can, each in its own book:
 *   GET                              → { lives: [{ name, market, appliedAt }], enabled, trader }
 *   POST { name, market, on: true }  → the preset, as saved now, goes live (again = its newer version)
 *   POST { name, market, on: false } → it takes no new trades; its open trade is managed to the exit
 * The trader reads this within 10 s; setups confirmed before then are not booked. `trader` says what the running
 * process can do: 'several', 'one' (a version that follows one futures preset only) or 'off'.
 */
export const dynamic = 'force-dynamic';

/** The markets the trader can trade: cash stocks are recorded, not traded yet. */
const TRADED: readonly PresetMarket[] = ['futures'];

async function state(store: ArStore) {
  const [control, beats] = await Promise.all([
    store.readControl(),
    store.heartbeat.find({ _id: { $regex: '^live:' } }, { projection: { at: 1, presets: 1 } }).toArray(),
  ]);
  const lives = livePresets(control).map((l) => ({ name: l.name, market: l.market ?? 'futures', appliedAt: l.appliedAt }));
  const fresh = beats.filter((b) => Date.now() - b.at < AR_AUTO_STALE_MS);
  return {
    lives,
    // the first futures one: what /ar-auto's header names
    live: lives.find((l) => l.market === 'futures') ?? null,
    enabled: control.enabled,
    trader: !fresh.length ? 'off' : fresh.some((b) => b.presets) ? 'several' : 'one',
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
  const body = (await req.json().catch(() => null)) as { name?: unknown; market?: unknown; on?: unknown } | null;
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  if (!name || !isPresetMarket(body?.market) || typeof body?.on !== 'boolean') {
    return NextResponse.json({ error: 'name, market and on are needed' }, { status: 400 });
  }
  const market = body.market;
  if (body.on && !TRADED.includes(market)) return NextResponse.json({ error: 'the trader records stocks but does not trade them yet' }, { status: 409 });
  try {
    const store = await ArStore.open();
    if (body.on) {
      const preset = await store.findPreset(name, market);
      if (!preset) return NextResponse.json({ error: `no saved preset “${name}”` }, { status: 404 });
      await store.setLive(preset.name, market, preset.settings);
    } else await store.setLive(name, market, null);
    return NextResponse.json(await state(store));
  } catch (e) {
    return fail(e);
  }
}
