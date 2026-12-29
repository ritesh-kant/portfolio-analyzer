import { readFile, stat } from 'node:fs/promises';
import { parentPort } from 'node:worker_threads';
import { gunzipSync } from 'node:zlib';
import { type SessionData, priorSteps, sessionClose } from '../../ar-trader/core.ts';
import { Kept } from './recorded-keep.ts';
import type { ReplayReply, ReplayTask } from './recorded-pool.server.ts';
import { type Prepared, prepareRecorded, replayRecorded } from './recorded-replay.ts';
import type { TickSeries } from './tick-footprint.ts';

/**
 * One thread of the replay pool (`recorded-pool.server.ts`): reads a settled session's file, prepares it and replays it.
 * Plain Node runs this file as it is, so everything it imports at run time must do so by its full name (`.ts`).
 */

/**
 * Per thread: prepared sessions, and the volume steps of the days before. The pool prefers the thread that last had a
 * session, so together 8 hold a usual run (about 190 sessions). By size too, in bytes of the session's file: a thread
 * has 512 MB (`LIMITS`), and six days of Bitcoin were enough to end it.
 */
const kept = new Kept<Prepared | TickSeries['steps'] | undefined>(44, 24_000_000);
const sizeOf = async (file: string) => (await stat(file)).size;

const load = async (file: string) => JSON.parse(gunzipSync(await readFile(file)).toString('utf8')) as SessionData;

async function replay({ key, day, file, priorFile, cfgs, fresh }: ReplayTask): Promise<ReplayReply> {
  const session = (await kept.get(`session ${file}`, await sizeOf(file), async () => {
    const data = await load(file);
    const ready = prepareRecorded(data, sessionClose(day, key));
    // most of a session's memory, and in the footprints and volume steps by now: a run never reads them again
    data.ticks = [];
    return ready;
  }, fresh)) as Prepared;
  if ('skipped' in session) return session;
  const prior = priorFile
    ? ((await kept.get(`steps ${priorFile}`, await sizeOf(priorFile), async () => priorSteps((await load(priorFile)).ticks))) as TickSeries['steps'] | undefined)
    : undefined;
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
