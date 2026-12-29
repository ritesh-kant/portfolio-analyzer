import { NextResponse } from 'next/server';
import { refuseStranger } from '../../../../../lib/auth/user';
import { cleanCfg } from '../../../../../lib/tv/ar-shared';
import { isPresetMarket, type PresetMarket } from '../../../../../lib/tv/ar-presets';
import { ArStore } from '../../../../../ar-trader/store';

/**
 * The Strategy Tester's saved presets (a name and its AR Strategy settings), kept in Mongo so every browser and the
 * deployed site share them:
 *   GET                                          → { presets: [{ name, market, settings, updatedAt }] }, oldest first
 *   POST { name, market?, settings, rename? }    → save (or overwrite) one; `rename` = the name it had, when renaming
 *   DELETE ?name=&market=                        → remove one
 * `market` is 'futures' (the default), 'stocks' or 'crypto'; a name can be used once in each.
 */
export const dynamic = 'force-dynamic';

const NAME = /^.{1,60}$/s;
const marketOf = (v: unknown): PresetMarket => (isPresetMarket(v) ? v : 'futures');
const fail = (e: unknown, status = 503) => NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status });

export async function GET() {
  try {
    const store = await ArStore.open();
    const presets = (await store.listPresets()).map(({ name, market, settings, updatedAt }) => ({ name, market: marketOf(market), settings, updatedAt }));
    return NextResponse.json({ presets }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: Request) {
  const no = await refuseStranger();
  if (no) return no;
  let body: { name?: unknown; market?: unknown; settings?: unknown; rename?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'bad JSON' }, { status: 400 });
  }
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!NAME.test(name)) return NextResponse.json({ error: 'a preset needs a name of 1-60 characters' }, { status: 400 });
  if (!body.settings || typeof body.settings !== 'object' || Array.isArray(body.settings)) {
    return NextResponse.json({ error: 'settings must be an object' }, { status: 400 });
  }
  const rename = typeof body.rename === 'string' ? body.rename.trim() : undefined;
  try {
    const store = await ArStore.open();
    await store.savePreset(name, cleanCfg(body.settings as Record<string, unknown>), rename, marketOf(body.market));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: Request) {
  const no = await refuseStranger();
  if (no) return no;
  const q = new URL(req.url).searchParams;
  const name = q.get('name')?.trim() ?? '';
  if (!NAME.test(name)) return NextResponse.json({ error: 'name needed' }, { status: 400 });
  try {
    const store = await ArStore.open();
    return NextResponse.json({ ok: await store.deletePreset(name, marketOf(q.get('market'))) });
  } catch (e) {
    return fail(e);
  }
}
