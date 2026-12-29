import { createHash } from 'node:crypto';
import type { ArStore } from '../../ar-trader/store';
import type { ArStrategyCfg } from '../tv/ar-strategy';
import type { PresetMarket } from '../tv/ar-presets';
import { codeVersion, listRecordedDelta, listRecordedFutures, streamRecordedComparisons } from '../tv/recorded-futures.server';
import type { RecordedComparison, RecordedSession } from '../tv/recorded-futures';
import { DEFAULT_RANGE, isLiveSession, sessionsIn } from '../tv/recorded-run';
import { liveDue } from './crypto';
import { type KeptRun, missing, runOfKept, sessionKey, withAnswers } from './kept-run';
import type { Run } from './presets';

/**
 * The replay behind each preset on the phone: the same sessions and the same code as the website's AR Strategy page,
 * run here so the phone downloads totals only. Each result is kept in Mongo beside the replay cache (same expiry), so
 * the phone has the last one at once, and only sessions not in it yet are replayed (or read from the replay cache). The deployed site manages about
 * two sessions a second, so everything over again (191 sessions, 9 presets) takes minutes: that happens only when the
 * strategy's own code changed and no local server has replayed them with it yet.
 * Bitcoin, Ether and gold have a day running at any time: it is replayed again every few minutes in its hours (`liveDue`).
 */

const deployed = !!process.env.VERCEL;
/** Kept apart from a local run's: this Mac also reads its own recorder's tick files, which the deployed site has not. */
const idOf = (cfg: ArStrategyCfg) => `phone:${deployed ? 'site' : 'local'}:${createHash('sha1').update(JSON.stringify(Object.entries(cfg).sort(([a], [b]) => (a < b ? -1 : 1)))).digest('hex')}`;
const strategyVersion = async () => (await codeVersion()) ?? '';

export interface Wanted {
  id: string;
  cfg: ArStrategyCfg;
}

/**
 * The kept replay of each preset, and how many still miss sessions. With `budgetMs`, works on those first, for about
 * that long: what is finished is kept, and a pair cut short carries on from its finished sessions the next time.
 */
export async function presetRuns(store: ArStore, wanted: Wanted[], budgetMs = 0, market: Extract<PresetMarket, 'futures' | 'crypto'> = 'futures'): Promise<{ runs: Map<string, Run>; pending: number }> {
  const [inventory, version, rows] = await Promise.all([
    market === 'crypto' ? listRecordedDelta() : listRecordedFutures(),
    strategyVersion(),
    store.compareCache.find({ _id: { $in: wanted.map((w) => idOf(w.cfg)) } }).toArray(),
  ]);
  const kept = new Map(rows.map((r) => [r._id, r.result as KeptRun]));
  const answer = (pending: number) => ({
    runs: new Map(wanted.flatMap((w) => { const k = kept.get(idOf(w.cfg)); return k ? [[w.id, runOfKept(k)] as const] : []; })),
    pending,
  });
  // the list of recorded sessions could not be read: the kept results stand
  if (market === 'crypto' ? inventory.recorderUnavailable : inventory.traderUnavailable) return answer(0);
  const sessions = sessionsIn(inventory.sessions, { ...DEFAULT_RANGE, live: market === 'crypto' });
  const running = (s: RecordedSession) => isLiveSession(s, Date.now());
  const todoOf = ({ cfg }: Wanted) => {
    const run = kept.get(idOf(cfg)), now = Date.now();
    return missing(run, sessions, version, now).filter((s) => !running(s) || liveDue(s.day, cfg, run?.version === version ? run.live?.[sessionKey(s)] : undefined, now));
  };
  const open = () => wanted.filter((w) => todoOf(w).length > 0);

  const old = open(), end = Date.now() + budgetMs;
  // two at a time: one replay answers for two settings
  for (let i = 0; i < old.length && Date.now() < end; i += 2) {
    const pair = old.slice(i, i + 2);
    const todo = new Set(pair.flatMap(todoOf));
    const asked = sessions.filter((s) => todo.has(s)), live = new Set(asked.filter(running).map(sessionKey));
    const lines = await replayed(asked, pair[0]!.cfg, pair.at(-1)!.cfg, end - Date.now());
    if (!lines) break;
    for (const [n, w] of pair.entries()) {
      const _id = idOf(w.cfg), run = withAnswers(kept.get(_id), sessions, lines, n ? 'b' : 'a', version, Date.now(), live);
      await store.compareCache.replaceOne({ _id }, { at: new Date(), result: run }, { upsert: true });
      kept.set(_id, run);
    }
  }
  return answer(open().length);
}

/** Every session's answer, or null when the time ran out first. */
async function replayed(sessions: Parameters<typeof streamRecordedComparisons>[0], a: ArStrategyCfg, b: ArStrategyCfg, ms: number): Promise<RecordedComparison[] | null> {
  const text = await new Response(streamRecordedComparisons(sessions, a, b, AbortSignal.timeout(ms))).text();
  const lines = text.split('\n').filter(Boolean).map((l) => JSON.parse(l) as RecordedComparison);
  return lines.length === sessions.length ? lines : null;
}
