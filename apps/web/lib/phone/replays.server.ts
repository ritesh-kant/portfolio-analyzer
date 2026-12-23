import { createHash } from 'node:crypto';
import type { ArStore } from '../../ar-trader/store';
import type { ArStrategyCfg } from '../tv/ar-strategy';
import { codeVersion, listRecordedFutures, streamRecordedComparisons } from '../tv/recorded-futures.server';
import type { RecordedComparison } from '../tv/recorded-futures';
import { DEFAULT_RANGE, sessionsIn, sessionsStamp } from '../tv/recorded-run';
import type { Run } from './presets';

/**
 * The replay behind each preset on the phone: the same sessions and the same code as the website's AR Strategy page,
 * run here so the phone downloads totals only. Each result is kept in Mongo beside the replay cache (same expiry), so
 * the phone always has the last one at once; `stamp` says whether it still is what a new run would give (another
 * recorded day or another version of the website makes it old).
 */

interface Kept extends Run {
  stamp: string;
  /** Sessions that could not be replayed this time (a failed fetch): tried again after a while. */
  failed: number;
}
const RETRY_MS = 10 * 60_000;
/** Skips that are an answer, not a failure (`lasting` in recorded-futures.server.ts). */
const EMPTY = ['No recorded ticks', 'No full 5-minute candles covered by ticks'];

const idOf = (cfg: ArStrategyCfg) => `phone:${createHash('sha1').update(JSON.stringify(Object.entries(cfg).sort(([a], [b]) => (a < b ? -1 : 1)))).digest('hex')}`;

export interface Wanted {
  id: string;
  cfg: ArStrategyCfg;
}

/**
 * The kept replay of each preset, and how many need another run. With `budgetMs`, runs those first, for about that
 * long: what is finished is kept, and a pair cut short carries on from its finished sessions the next time.
 */
export async function presetRuns(store: ArStore, wanted: Wanted[], budgetMs = 0): Promise<{ runs: Map<string, Run>; pending: number }> {
  const [inventory, version, rows] = await Promise.all([
    listRecordedFutures(),
    codeVersion(),
    store.compareCache.find({ _id: { $in: wanted.map((w) => idOf(w.cfg)) } }).toArray(),
  ]);
  const kept = new Map(rows.map((r) => [r._id, { at: r.at.getTime(), run: r.result as Kept }]));
  const answer = (pending: number) => ({ runs: new Map(wanted.flatMap((w) => { const k = kept.get(idOf(w.cfg)); return k ? [[w.id, k.run] as const] : []; })), pending });
  // the list of recorded sessions could not be read: the kept results stand
  if (inventory.traderUnavailable) return answer(0);
  const sessions = sessionsIn(inventory.sessions, DEFAULT_RANGE);
  if (!sessions.length) return answer(0);
  const stamp = sessionsStamp(sessions, version);
  const days = [...new Set(sessions.map((s) => s.day))].sort();
  const old = wanted.filter((w) => {
    const k = kept.get(idOf(w.cfg));
    return !k || k.run.stamp !== stamp || (k.run.failed > 0 && Date.now() - k.at > RETRY_MS);
  });

  const end = Date.now() + budgetMs;
  let left = old.length;
  // two at a time: one replay request answers for two settings
  for (let i = 0; i < old.length && Date.now() < end; i += 2) {
    const [a, b] = [old[i]!, old[i + 1]];
    const lines = await replayed(sessions, a.cfg, (b ?? a).cfg, end - Date.now());
    if (!lines) break;
    for (const [w, side] of [[a, 'a'], [b, 'b']] as const) {
      if (!w) continue;
      const run: Kept = {
        stamp,
        days,
        failed: lines.filter((l) => 'skipped' in l && !EMPTY.includes(l.skipped)).length,
        trades: lines.flatMap((l) => ('skipped' in l ? [] : l[side].map((t) => ({ at: t.entry, day: l.session.day, net: t.net, source: t.source })))),
      };
      const row = { at: new Date(), result: run };
      await store.compareCache.replaceOne({ _id: idOf(w.cfg) }, row, { upsert: true });
      kept.set(idOf(w.cfg), { at: row.at.getTime(), run });
      left -= 1;
    }
  }
  return answer(left);
}

/** Every session's answer, or null when the time ran out first. */
async function replayed(sessions: Parameters<typeof streamRecordedComparisons>[0], a: ArStrategyCfg, b: ArStrategyCfg, ms: number): Promise<RecordedComparison[] | null> {
  const text = await new Response(streamRecordedComparisons(sessions, a, b, AbortSignal.timeout(ms))).text();
  const lines = text.split('\n').filter(Boolean).map((l) => JSON.parse(l) as RecordedComparison);
  return lines.length === sessions.length ? lines : null;
}
