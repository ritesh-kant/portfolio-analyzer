import { NextResponse } from 'next/server';
import { ArStore } from '../../../../ar-trader/store';
import { refuseStranger } from '../../../../lib/auth/user';
import { tradeBars } from '../../../../lib/phone/chart';
import { refreshOf } from '../../../../lib/phone/home';
import { TRADE_FIELDS, type TradeDoc, type TradeResponse, buildTrade } from '../../../../lib/phone/trade';

/** GET ?key=<market>:<confirmation time>:<dir>[~<preset>] → one live-account trade with its candles. */
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(req: Request) {
  const no = await refuseStranger();
  if (no) return no;
  const key = new URL(req.url).searchParams.get('key') ?? '';
  if (!/^[A-Z0-9&-]{1,20}:\d{9,11}:(long|short)(~[0-9a-f]{8})?$/.test(key)) return NextResponse.json({ error: 'bad key' }, { status: 400 });
  try {
    const nowMs = Date.now();
    const store = await ArStore.open();
    const doc = (await store.trades.findOne({ _id: `live:${key}` }, { projection: { _id: 0, ...TRADE_FIELDS } })) as unknown as TradeDoc | null;
    const beat = doc?.status === 'open' ? await store.heartbeat.findOne({ _id: `live:${doc.market}` }, { projection: { lastPrice: 1 } }) : null;
    const view = doc && buildTrade(doc, beat?.lastPrice ?? null);
    if (!doc || !view) return NextResponse.json({ error: 'No such trade' }, { status: 404 });
    // the trade is worth showing without its candles (an expired contract, Upstox not answering)
    const bars = await tradeBars(doc.instrumentKey, doc.day, Math.floor(nowMs / 1000)).catch(() => []);
    const body: TradeResponse = { ...view, at: nowMs, refreshMs: view.net == null ? refreshOf(nowMs, true) : null, bars };
    return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error('phone trade:', e);
    return NextResponse.json({ error: 'The trade could not be read' }, { status: 503 });
  }
}
