import { NextResponse } from 'next/server';
import { refuseStranger } from '../../../../../lib/auth/user';
import { ArStore } from '../../../../../ar-trader/store';

/**
 * Make a saved preset the AR auto trader's live settings, or stop following one:
 *   POST { name }          → the preset's settings (as saved now) become the trader's settings; the chart's own
 *                            edits no longer reach the trader while one is live. The trader reads this within 10 s;
 *                            setups confirmed before then are not booked.
 *   POST { clear: true }   → back to following the chart's settings.
 * The switch (on/off), lots and the account are not touched.
 */
export const dynamic = 'force-dynamic';

/** GET → { live: { name, appliedAt } | null }: the preset the trader is following, if any. */
export async function GET() {
  try {
    const store = await ArStore.open();
    const { live } = await store.readControl();
    return NextResponse.json({ live: live ? { name: live.name, appliedAt: live.appliedAt } : null }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 503 });
  }
}

export async function POST(req: Request) {
  const no = await refuseStranger();
  if (no) return no;
  let body: { name?: unknown; clear?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'bad JSON' }, { status: 400 });
  }
  try {
    const store = await ArStore.open();
    if (body.clear === true) {
      await store.writeControl({ live: null });
      return NextResponse.json({ ok: true, live: null });
    }
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) return NextResponse.json({ error: 'name needed' }, { status: 400 });
    const preset = (await store.listPresets()).find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (!preset) return NextResponse.json({ error: `no saved preset “${name}”` }, { status: 404 });
    const live = { name: preset.name, cfg: preset.settings, appliedAt: Date.now() };
    await store.writeControl({ live });
    return NextResponse.json({ ok: true, live: { name: live.name, appliedAt: live.appliedAt } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 503 });
  }
}
