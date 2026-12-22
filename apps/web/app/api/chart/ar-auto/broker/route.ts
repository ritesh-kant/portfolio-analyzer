import { NextResponse } from 'next/server';
import { MongoLiveStore } from '../../../../../ar-trader/broker/store';
import { limitErrors, cleanLimits } from '../../../../../ar-trader/broker/limits';
import { istDay } from '../../../../../ar-trader/core';
import { LIVE_MARKETS } from '../../../../../ar-trader/symbols';
import { requireSameOrigin, requireUser } from '../../../../../lib/broker/guards';
import { fail } from '../../../../../lib/broker/http';
import { BrokerError } from '../../../../../lib/broker/types';

/**
 * Real orders behind the AR auto trader, as the review page sees them.
 *   GET                                  mode, arming, limits, the process's last word, today's trades
 *   POST { action: 'kill' | 'disarm' }   close everything and stop · no new entries
 *   POST { action: 'limits', limits, seen }   new guardrails; `seen` = the ones the editor started from
 * Nothing here lets an order out: turning real orders on and arming a day is `pnpm ar:live` on the trading machine, and
 * a looser guardrail takes the day's arming away.
 */
export const dynamic = 'force-dynamic';

async function state() {
  const store = await MongoLiveStore.open('live');
  const day = istDay(Date.now() / 1000);
  const { mode, armed, kill, halt, limits } = await store.control();
  const shown = mode === 'off' ? 'live' : mode;
  const [status, trades] = await Promise.all([store.status(shown), store.load(shown, day)]);
  return {
    mode, armed: armed?.day === day ? { preset: armed.preset } : null, kill, halt, limits, markets: LIVE_MARKETS, status, now: Date.now(),
    trades: trades.map((t) => ({ key: t.key, symbol: t.symbol, dir: t.dir, qty: t.qty, state: t.state, entry: t.entry, exit: t.exit, net: t.net, why: t.exitWhy ?? t.events.at(-1)?.text ?? '' })),
  };
}

export async function GET() {
  try {
    await requireUser();
    return NextResponse.json(await state(), { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: Request) {
  try {
    requireSameOrigin(req);
    await requireUser();
    const { action, limits, seen } = (await req.json().catch(() => ({}))) as { action?: unknown; limits?: unknown; seen?: unknown };
    const store = await MongoLiveStore.open('live');
    if (action === 'kill') await store.kill('web page', 'kill button');
    else if (action === 'disarm') await store.patch({ armed: null });
    else if (action === 'limits') {
      const bad = Object.entries(limitErrors(limits, LIVE_MARKETS));
      if (bad.length) throw new BrokerError(`Nothing saved: ${bad.map(([k, why]) => `${k} ${why}`).join(' · ')}`, 400);
      if (!seen || typeof seen !== 'object') throw new BrokerError('Nothing saved: seen is missing', 400);
      if (!(await store.setLimits(cleanLimits(limits), cleanLimits(seen)))) throw new BrokerError('Nothing saved: the guardrails were changed somewhere else meanwhile. Close this and open it again.', 409);
    } else throw new BrokerError('action must be kill, disarm or limits', 400);
    return NextResponse.json(await state());
  } catch (e) {
    return fail(e);
  }
}
