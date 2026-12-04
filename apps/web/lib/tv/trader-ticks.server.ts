import type { RawTick } from './bigtrades';

/**
 * The ticks the AR auto trader recorded from its own Upstox feed (ar_auto_sessions, account 'live'), for the chart's
 * footprint and Big Trades on days the Mac recorder (capture_ticks.py) did not run. Same snapshots as the recorder's
 * (last trade, best bid/ask, day volume), so they build the same tick footprint. Only the futures the trader watches
 * (NIFTY, BANKNIFTY and its stock futures) have them. Unlike the disk files this also works on Vercel (Mongo).
 */

interface Unpacked {
  updatedAt: number;
  ticks: RawTick[];
}

/** One unpacked session per id, kept until the trader saves it again (it does every minute while the market is open). */
const cache = new Map<string, Unpacked>();

/** Recorded days (YYYY-MM-DD, IST) → that day's ticks, newest `maxDays` sessions of instrument `key`. Empty on any error. */
export async function traderTicks(key: string, maxDays: number): Promise<Map<string, RawTick[]>> {
  const out = new Map<string, RawTick[]>();
  if (!process.env.MONGODB_URI) return out;
  try {
    // loaded lazily so the route still works where the trader's code or Mongo is not there
    const { ArStore } = await import('../../ar-trader/store');
    const store = await ArStore.open();
    const metas = await store.sessions
      .find({ account: 'live', 'contract.key': key }, { projection: { day: 1, updatedAt: 1 } })
      .sort({ day: -1 })
      .limit(maxDays)
      .toArray();
    for (const m of metas.reverse()) {
      const id = String(m._id);
      let hit = cache.get(id);
      if (!hit || hit.updatedAt !== m.updatedAt) {
        const s = await store.loadSession('live', m.day, id.split(':')[1]!);
        if (!s) continue;
        hit = { updatedAt: m.updatedAt, ticks: s.data.ticks ?? [] };
        if (cache.size > 250) cache.delete(cache.keys().next().value!);
        cache.set(id, hit);
      }
      if (hit.ticks.length) out.set(m.day, hit.ticks);
    }
  } catch {
    /* Mongo unreachable: the chart falls back to the recorder's files or the 1-minute estimate */
  }
  return out;
}
