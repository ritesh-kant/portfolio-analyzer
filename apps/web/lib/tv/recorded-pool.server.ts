import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import type { ArStrategyCfg } from './ar-strategy.ts';
import type { Replayed } from './recorded-replay.ts';

/**
 * Threads that replay recorded sessions side by side. A replay is pure CPU (15–170 ms per session and preset), and on the
 * server's own thread the sessions wait for each other: 192 took over 30 s.
 *
 * Each thread is plain Node running `recorded-replay.worker.ts` from the source folder, so this needs that folder: a
 * local `next dev` / `next start` has it, Vercel does not (and has a core or two), so there the server replays itself.
 */
export interface ReplayTask {
  key: string;
  day: string;
  /** The session's gzipped `SessionData`, and the previous session's when a setting reads its ticks. */
  file: string;
  priorFile?: string;
  cfgs: ArStrategyCfg[];
  /** Prepare the session again instead of using the thread's copy. */
  fresh: boolean;
}
/** `results`: one per `cfgs`. */
export type ReplayReply = { results: Replayed[] } | { skipped: string };

interface Job {
  task: ReplayTask;
  cancelled: () => boolean;
  resolve: (reply: ReplayReply) => void;
  reject: (error: Error) => void;
}

const WORKER = path.join(process.cwd(), 'lib/tv/recorded-replay.worker.ts');
const MAX_THREADS = 8;
/** Without a limit each thread lets garbage pile up: 8 of them reached 5.8 GB. */
const LIMITS = { maxOldGenerationSizeMb: 512, maxYoungGenerationSizeMb: 32 };
/** Unused for this long, the threads end and give their memory back. */
const IDLE_MS = 5 * 60_000;

/** How many threads a pool has here: two cores stay free for the server and the browser. 0 = no pool, replay in the server. */
export const poolSize = (): number =>
  process.env.VERCEL || !existsSync(WORKER) ? 0 : Math.max(0, Math.min(MAX_THREADS, os.availableParallelism() - 2));

export class ReplayPool {
  private readonly jobs: Job[] = [];
  private readonly busy = new Map<Worker, Job | null>();
  /** The thread that has a session prepared. */
  private readonly owner = new Map<string, Worker>();
  private idle: ReturnType<typeof setTimeout> | undefined;
  private retired = false;
  closed = false;

  /** Resolves when every thread has loaded the strategy; rejects when one cannot. */
  static async start(size: number, workerFile = WORKER): Promise<ReplayPool> {
    const pool = new ReplayPool();
    try {
      await Promise.all(Array.from({ length: size }, () => pool.spawn(workerFile)));
    } catch (error) {
      pool.close();
      throw error;
    }
    pool.rest();
    return pool;
  }

  private spawn(workerFile: string): Promise<void> {
    return new Promise((ready, failed) => {
      const worker = new Worker(workerFile, { execArgv: ['--experimental-strip-types', '--no-warnings'], resourceLimits: LIMITS });
      worker.unref();
      this.busy.set(worker, null);
      worker.on('message', (message: 'ready' | ReplayReply | { error: string }) => {
        if (message === 'ready') return ready();
        const job = this.busy.get(worker);
        this.busy.set(worker, null);
        if ('error' in message) job?.reject(new Error(message.error));
        else job?.resolve(message);
        this.next();
      });
      const died = (error: Error) => {
        failed(error);
        this.close(error);
      };
      worker.on('error', died);
      worker.on('exit', () => !this.closed && died(new Error('A replay thread stopped')));
    });
  }

  /** `cancelled` is asked just before the task would start: one no longer wanted is rejected instead. */
  run(task: ReplayTask, cancelled: () => boolean = () => false): Promise<ReplayReply> {
    if (this.closed) return Promise.reject(new Error('The replay pool is closed'));
    clearTimeout(this.idle);
    return new Promise((resolve, reject) => {
      this.jobs.push({ task, cancelled, resolve, reject });
      this.next();
    });
  }

  private next() {
    if (this.closed) return;
    for (const [worker, running] of this.busy) {
      if (running) continue;
      let job: Job | undefined;
      while (!job && this.jobs.length) {
        // a session this thread has prepared, else the oldest one waiting
        const own = this.jobs.findIndex((j) => this.owner.get(j.task.file) === worker);
        [job] = this.jobs.splice(Math.max(0, own), 1);
        if (job!.cancelled()) {
          job!.reject(new Error('Cancelled'));
          job = undefined;
        }
      }
      if (!job) break;
      this.busy.set(worker, job);
      this.owner.set(job.task.file, worker);
      worker.postMessage(job.task);
    }
    if (!this.jobs.length && [...this.busy.values()].every((job) => !job)) this.rest();
  }

  private rest() {
    clearTimeout(this.idle);
    if (this.retired) return this.close();
    this.idle = setTimeout(() => this.close(), IDLE_MS);
    this.idle.unref?.();
  }

  /** Finish what is under way, then close: other code replaces this pool. */
  retire() {
    this.retired = true;
    if (!this.jobs.length && [...this.busy.values()].every((job) => !job)) this.close();
  }

  close(error = new Error('The replay pool is closed')) {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.idle);
    for (const job of [...this.jobs.splice(0), ...this.busy.values()]) job?.reject(error);
    for (const worker of this.busy.keys()) void worker.terminate();
    this.busy.clear();
  }
}

// On `globalThis`, so a dev reload finds the running threads instead of starting more.
const shared = globalThis as typeof globalThis & { __arReplayPool?: { version: string; pool: Promise<ReplayPool | null> } };

/**
 * The pool running the code `version` stands for (threads of other code are replaced), or null where there is none.
 * `versionNow` reads the version again once the threads have loaded: files edited in between mean they may hold either
 * code, so that pool is dropped and the caller replays in the server this time.
 */
export async function replayPool(version: string | null, versionNow: () => Promise<string | null>): Promise<ReplayPool | null> {
  const size = poolSize();
  if (!version || size < 2) return null;
  const current = shared.__arReplayPool;
  if (current?.version === version) {
    const pool = await current.pool;
    if (!pool?.closed) return pool;
    // closed after a rest (or a crash): start again, unless another request already did
    if (shared.__arReplayPool !== current) return replayPool(version, versionNow);
  } else if (current) void current.pool.then((pool) => pool?.retire());
  const entry = {
    version,
    pool: ReplayPool.start(size).then(async (pool) => {
      if ((await versionNow()) === version) return pool;
      pool.close();
      if (shared.__arReplayPool === entry) shared.__arReplayPool = undefined;
      return null;
    }).catch((error: unknown) => {
      console.warn('[recorded replay] no worker threads, replaying in the server:', error);
      return null;
    }),
  };
  shared.__arReplayPool = entry;
  return entry.pool;
}
