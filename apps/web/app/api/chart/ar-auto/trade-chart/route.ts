import { NextResponse } from 'next/server';
import { CANDLE_SECS, sessionChart, type TradeChartData } from '../../../../../ar-trader/core';
import { ArStore } from '../../../../../ar-trader/store';
import { type GammaScope, type GammaSnap, gammaLevels, gammaRegime, snapAt } from '../../../../../lib/tv/gamma-history';
import type { ArTradeChartResponse } from '../../../../../lib/tv/ar-auto';

/**
 * One AR auto trade's review chart, rebuilt from what the service recorded that session (ar_auto_sessions):
 *   GET ?account=live&key=<market>:<confirmation time>:<dir>[~<preset>]
 * → the trade, the 5-minute candles of its session and the one before, a footprint per candle (recorded ticks where
 *   the service's feed covered the candle, else the 1-minute estimate: the same code the strategy used), and the
 *   gamma levels as known when the trade was confirmed.
 * A session's chart is kept in memory until the session is saved again.
 */
export const dynamic = 'force-dynamic';

const cache = new Map<string, { updatedAt: number; chart: TradeChartData; gamma: GammaSnap[] }>();

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const account = q.get('account') ?? 'live';
  const key = q.get('key') ?? '';
  if (!/^[a-z0-9_-]{1,20}$/.test(account) || !/^[A-Z0-9&-]{1,20}:\d{9,11}:(long|short)(~[0-9a-f]{8})?$/.test(key)) {
    return NextResponse.json({ error: 'bad account or key' }, { status: 400 });
  }
  try {
    const store = await ArStore.open();
    const trade = (await store.trades.findOne({ _id: `${account}:${key}` })) ?? null;
    if (!trade) return NextResponse.json({ error: 'no such trade' }, { status: 404 });
    const { _id, ...t } = trade;
    void _id;
    const market = t.market ?? key.split(':')[0]!;
    const id = `${account}:${market}:${t.day}`;
    const meta = await store.sessions.findOne({ _id: id }, { projection: { updatedAt: 1, contract: 1 } });
    if (!meta) return NextResponse.json({ error: `no recorded session for ${t.day}` }, { status: 404 });
    // one chart per way of reading the ticks: the trade's own settings decide which volume it was taken on
    const chartKey = `${id}|${t.settings.dropSpreadVolume === true}|${t.settings.fullTicks === true}`;
    let hit = cache.get(chartKey);
    if (!hit || hit.updatedAt !== meta.updatedAt) {
      const s = await store.loadSession(account, t.day, market);
      if (!s) return NextResponse.json({ error: `no recorded session for ${t.day}` }, { status: 404 });
      hit = { updatedAt: meta.updatedAt, chart: sessionChart(s.data, t.settings), gamma: s.data.gamma ?? [] };
      if (cache.size > 30) cache.delete(cache.keys().next().value!);
      cache.set(chartKey, hit);
    }
    // the levels the strategy could see at the confirmation candle's close
    const asOf = t.confirmTime + CANDLE_SECS;
    const snap = snapAt(hit.gamma, asOf);
    const fresh = (t.settings as { gammaFresh?: number }).gammaFresh ?? 60;
    const scope = (t.settings as { gammaScope?: GammaScope }).gammaScope ?? 'all';
    const price = hit.chart.bars.find((b) => b.time === t.confirmTime)?.close ?? t.limit;
    const body: ArTradeChartResponse = {
      // with its contract, as the list has it: an old trade opens in /chart on its own
      trade: { ...t, contract: { symbol: meta.contract.symbol, expiry: meta.contract.expiry } },
      chart: hit.chart,
      gamma: snap
        ? {
            asOf: snap.asOf,
            // the same expiry set the strategy read (`gammaScope`: nearest expiry by default)
            levels: gammaLevels(snap, scope),
            ...gammaRegime(snap, price, scope),
            ageMin: Math.round((asOf - snap.asOf) / 60),
            // the strategy uses a snapshot's levels only while it is at most `gammaFresh` minutes old at the candle's close
            freshMin: fresh,
            used: t.settings.gamma !== 'off' && asOf - snap.asOf <= fresh * 60,
          }
        : null,
      gammaReads: hit.gamma.filter((g) => g.asOf >= (hit!.chart.bars[0]?.time ?? 0)).map((g) => g.asOf),
    };
    return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 503 });
  }
}
