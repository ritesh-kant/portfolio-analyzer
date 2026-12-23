import { readFile } from 'node:fs/promises';
import { parentPort } from 'node:worker_threads';
import { gunzipSync } from 'node:zlib';
import { type SessionData, priorSteps, sessionClose } from '../../ar-trader/core.ts';
import type { ReplayReply, ReplayTask } from './recorded-pool.server.ts';
import { type Prepared, prepareRecorded, replayRecorded } from './recorded-replay.ts';
import type { TickSeries } from './tick-footprint.ts';

/**
 * One thread of the replay pool (`recorded-pool.server.ts`): reads a settled session's file, prepares it and replays it.
 * Plain Node runs this file as it is, so everything it imports at run time must do so by its full name (`.ts`).
 */

/** Per thread: the pool prefers the thread that last had a session, so together 8 hold a usual run (about 190 sessions). */
const PREPARED_LIMIT = 24;
const PRIOR_LIMIT = 20;
const prepared = new Map<string, Prepared>();
const priors = new Map<string, TickSeries['steps'] | undefined>();

const load = async (file: string) => JSON.parse(gunzipSync(await readFile(file)).toString('utf8')) as SessionData;

async function kept<V>(map: Map<string, V>, limit: number, key: string, make: () => Promise<V>, fresh = false): Promise<V> {
  const value = map.has(key) && !fresh ? map.get(key)! : await make();
  map.delete(key);
  map.set(key, value);
  if (map.size > limit) map.delete(map.keys().next().value!);
  return value;
}

async function replay({ key, day, file, priorFile, cfgs, fresh }: ReplayTask): Promise<ReplayReply> {
  const session = await kept(prepared, PREPARED_LIMIT, file, async () => {
    const data = await load(file);
    const ready = prepareRecorded(data, sessionClose(day, key));
    // most of a session's memory, and in the footprints and volume steps by now: a run never reads them again
    data.ticks = [];
    return ready;
  }, fresh);
  if ('skipped' in session) return session;
  const prior = priorFile ? await kept(priors, PRIOR_LIMIT, priorFile, async () => priorSteps((await load(priorFile)).ticks)) : undefined;
  return { results: cfgs.map((cfg) => replayRecorded(session, key, cfg, cfg.sessionProfile === 'ticks' ? prior : undefined)) };
}

const port = parentPort!;
port.on('message', (task: ReplayTask) => {
  replay(task).then(
    (reply) => port.postMessage(reply),
    (error: unknown) => port.postMessage({ error: String(error) }),
  );
});
port.postMessage('ready');
