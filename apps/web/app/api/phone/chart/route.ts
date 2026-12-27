import { NextResponse } from 'next/server';
import { ArStore } from '../../../../ar-trader/store';
import { LIVE_MARKETS } from '../../../../ar-trader/symbols';
import { refuseStranger } from '../../../../lib/auth/user';
import { futureBySymbol } from '../../../../lib/broker/upstox-instruments';
import { chartBars, isFrame } from '../../../../lib/phone/chart';
import { isTestTrade } from '../../../../lib/phone/crypto';
import { deltaChartBars, deltaMarket } from '../../../../lib/phone/delta';
import { istDayOf, refreshOf } from '../../../../lib/phone/home';
import { cryptoTrades } from '../../../../lib/phone/test-trades.server';
import { zoneOf } from '../../../../lib/phone/words';
import { AR_AUTO_STALE_MS } from '../../../../lib/tv/ar-auto';

/**
 * GET ?market=TCS&tf=5m|15m|1h|1D → the phone app's chart: candles, the last price, today's change, the prices the
 * strategy watches now, and the live account's trades to mark. Bitcoin, Ether and gold (?market=BTCUSD) mark the test
 * trades: nothing trades them.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(req: Request) {
  const no = await refuseStranger();
  if (no) return no;
  const q = new URL(req.url).searchParams;
  const [market, tf] = [q.get('market') ?? '', q.get('tf') ?? '5m'];
  const delta = deltaMarket(market);
  if ((!delta && !LIVE_MARKETS.includes(market)) || !isFrame(tf)) return NextResponse.json({ error: 'no such chart' }, { status: 400 });
  try {
    const nowMs = Date.now();
    const store = await ArStore.open();
    if (delta) {
      const marked = tf === '5m' || tf === '15m';
      const [{ bars, prevClose }, tests] = await Promise.all([deltaChartBars(delta, tf, Math.floor(nowMs / 1000)), marked ? cryptoTrades(store) : []]);
      if (!bars.length) return NextResponse.json({ error: 'No candles right now' }, { status: 503 });
      const last = bars.at(-1)![4];
      const trades = tests.filter((t) => isTestTrade(t) && t.key === delta.key && t.at >= bars[0]![0]).map(({ full: t }) => ({ dir: t!.side, entry: t!.entryPrice, entryTime: t!.entry, exit: t!.exitPrice, exitTime: t!.exit }));
      const body = { at: nowMs, refreshMs: 30_000, market, tf, bars, last, change: prevClose ? (last / prevClose - 1) * 100 : null, zone: null, trades, unit: '$' };
      return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
    }
    const [beat, trades] = await Promise.all([
      store.heartbeat.findOne({ _id: `live:${market}` }, { projection: { at: 1, status: 1, lastPrice: 1, contract: 1, 'checklist.location': 1 } }),
      store.trades
        .find(
          { account: 'live', market, status: { $in: ['open', 'closed'] }, day: { $gte: istDayOf(nowMs - 14 * 86_400_000) } },
          { projection: { _id: 0, dir: 1, entry: 1, entryTime: 1, exit: 1, exitTime: 1 } },
        )
        .toArray(),
    ]);
    // the contract the trader follows, or the front month when that one has expired
    const c = beat?.contract;
    const key = c && c.expiry >= istDayOf(nowMs) ? c.key : (await futureBySymbol(`${market}1!.NFO`))?.key;
    const { bars, prevClose } = key ? await chartBars(key, tf, Math.floor(nowMs / 1000)) : { bars: [], prevClose: null };
    if (!bars.length) return NextResponse.json({ error: 'No candles right now' }, { status: 503 });
    const live = beat != null && nowMs - beat.at < AR_AUTO_STALE_MS && beat.status !== 'stopped';
    const last = (live ? beat.lastPrice : null) ?? bars.at(-1)![4];
    return NextResponse.json(
      {
        at: nowMs,
        refreshMs: refreshOf(nowMs, false),
        market,
        tf,
        bars,
        last,
        change: prevClose ? (last / prevClose - 1) * 100 : null,
        zone: live ? zoneOf(beat.checklist?.location) : null,
        trades: tf === '1h' || tf === '1D' ? [] : trades.filter((t) => t.entryTime != null && t.entryTime >= bars[0]![0]),
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (e) {
    console.error('phone chart:', e);
    return NextResponse.json({ error: 'The chart could not be read' }, { status: 503 });
  }
}
