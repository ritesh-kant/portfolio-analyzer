import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { refuseStranger } from '../../../../../lib/auth/user';
import { ArStore } from '../../../../../ar-trader/store';
import { traderPart } from '../../../../../lib/tv/ar-shared';
import type { ArStrategyCfg } from '../../../../../lib/tv/ar-strategy';

/**
 * Re-run the replay (test) account's sessions with the chart's current switch and settings:
 *   GET               → { running, day, done, total, failed, log, days }
 *   POST { shared?, footprint? } → by default each day replays from the ticks recorded that day (`--recorded`);
 *                       days with none are skipped. `footprint: 'estimates'` instead lets every replay confirm on footprints estimated from
 *                       1-minute bars (nobody recorded ticks for those days; the live trader never does this).
 *                       `shared`: the AR Strategy settings this browser's charts share (localStorage), saved as the
 *                       service's settings first, so the replay uses exactly what /chart shows. Then every day the
 *                       replay account has a session for is replayed again, one after another
 *                       (`ar-trader/main.ts --replay DAY`, which reads the switch and settings once at its start).
 * Local only: it starts node processes next to the dev server. One run at a time.
 */
export const dynamic = 'force-dynamic';

interface ReplayJob {
  running: boolean;
  day: string | null;
  days: string[];
  done: string[];
  failed: string[];
  /** `--recorded` runs: days with no recorded ticks, not replayed (their replay trades cleared). */
  skipped: string[];
  log: string[];
  startedAt: number;
  finishedAt: number | null;
}

const g = globalThis as { __arReplayJob?: ReplayJob };
const idle = (): ReplayJob => ({ running: false, day: null, days: [], done: [], failed: [], skipped: [], log: [], startedAt: 0, finishedAt: null });

export async function GET() {
  return NextResponse.json(g.__arReplayJob ?? idle(), { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: Request) {
  const no = await refuseStranger();
  if (no) return no;
  if (g.__arReplayJob?.running) return NextResponse.json({ error: 'a replay is already running' }, { status: 409 });
  const main = path.join(process.cwd(), 'ar-trader', 'main.ts');
  // hosted (Vercel): no node processes next to the server, and Node 20 cannot run the .ts CLI
  if (process.env.VERCEL || !existsSync(main)) return NextResponse.json({ error: 'replays run only from the local dev server' }, { status: 501 });
  let body: { shared?: Partial<ArStrategyCfg> | null; footprint?: string } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
    /* no body: keep the stored settings */
  }
  try {
    const store = await ArStore.open();
    if (body.shared && typeof body.shared === 'object') await store.writeControl({ shared: traderPart(body.shared) });
    const ids = (await store.sessions.find({ _id: { $regex: '^replay:' } }, { projection: { _id: 1 } }).toArray()).map((d) => String(d._id));
    // recorded ticks only: also every day the live trader recorded, so each recorded session gets replayed
    const live =
      body.footprint === 'estimates'
        ? []
        : (await store.sessions.find({ _id: { $regex: '^live:' } }, { projection: { _id: 1 } }).toArray()).map((d) => String(d._id).slice('live:'.length));
    // '<market>:<day>': one run per future and day
    const days = [...new Set([...ids.map((id) => id.slice('replay:'.length)), ...live])].filter((d) => /^[A-Z0-9&-]{1,20}:\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    if (!days.length) return NextResponse.json({ error: 'the replay account has no sessions to re-run' }, { status: 404 });
    const job: ReplayJob = { ...idle(), running: true, days, startedAt: Date.now() };
    g.__arReplayJob = job;
    // recorded ticks only (the live rule): each day replays from the ticks recorded that day; a day with none is
    // skipped in a second (exit 4) and its replay trades cleared, since an estimate could confirm nothing there
    void runAll(job, main, body.footprint === 'estimates' ? ['--footprint', 'estimates'] : ['--recorded']);
    return NextResponse.json(job);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 503 });
  }
}

async function runAll(job: ReplayJob, main: string, extra: string[]) {
  const note = (line: string) => {
    job.log.push(line);
    if (job.log.length > 200) job.log.splice(0, job.log.length - 200);
  };
  // up to 4 replays at once (each is one node process; a day without recorded ticks exits in about a second)
  let next = 0;
  let stop = false;
  const worker = async () => {
    while (!stop && next < job.days.length) {
      const item = job.days[next++]!;
      job.day = item;
      const [market, day] = item.split(':') as [string, string];
      const code = await new Promise<number>((resolve) => {
        const p = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', main, '--replay', day, '--symbol', `${market}1!.NFO`, ...extra], {
          cwd: process.cwd(),
          env: process.env,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        const onData = (b: Buffer) => {
          for (const line of b.toString().split('\n')) if (line.trim()) note(`${item} ${line.trim()}`);
        };
        p.stdout.on('data', onData);
        p.stderr.on('data', onData);
        p.on('error', (e) => {
          note(`${item} could not start: ${e.message}`);
          resolve(1);
        });
        p.on('close', (c) => resolve(c ?? 1));
      });
      if (code === 4) {
        job.skipped.push(item);
        continue;
      }
      (code === 0 ? job.done : job.failed).push(item);
      if (code === 3 && !stop) {
        stop = true;
        note('Upstox refused the request: the access token needs refreshing');
      }
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  job.day = null;
  job.running = false;
  job.finishedAt = Date.now();
}
