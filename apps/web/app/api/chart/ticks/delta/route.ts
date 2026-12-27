import { execFile, spawn } from 'node:child_process';
import { closeSync, promises as fs, openSync } from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { refuseStranger } from '../../../../../lib/auth/user';
import { DELTA_STATUS_STALE_MS, type DeltaRecorderStatus } from '../../../../../lib/tv/delta-recorder';
import { deltaServer } from '../../../../../lib/tv/delta-ticks.server';
import { ENGINE_DIR, ENGINE_PYTHON, TICKS_DIR } from '../../../../../lib/tv/ticks.server';

/**
 * The recorder of Delta's Bitcoin, Ether and gold, and of five US stocks (capture_delta_ticks.py), for the switch on the AR Strategy page:
 *   GET → is it running, and how many trades each market has today · POST → start it · DELETE → stop it
 * GET also says what the recording server on AWS last reported (infrastructure/delta-recorder.yml): that one runs day and
 * night, needs no switch, and this route cannot start or stop it.
 * One process records them all and keeps its state in data/ticks/delta_recorder.json. Local only, like the chart's
 * "Ticks" chip; it runs detached, so it survives a reload of the app, but not the Mac sleeping or restarting.
 */
export const dynamic = 'force-dynamic';

const SCRIPT = path.join(ENGINE_DIR, 'scripts', 'capture_delta_ticks.py');
const STATE = path.join(TICKS_DIR, 'delta_recorder.json');
const LOG = path.join(TICKS_DIR, 'delta_recorder.log');

type State = Partial<Omit<DeltaRecorderStatus, 'available' | 'running'>> & { pid: number | null; at: number };

async function available(): Promise<boolean> {
  if (process.env.VERCEL) return false;
  return Promise.all([fs.access(SCRIPT), fs.access(ENGINE_PYTHON)]).then(() => true, () => false);
}

const readState = () => fs.readFile(STATE, 'utf8').then((s) => JSON.parse(s) as State, () => null);

/** The recorder's process, if it is alive and still the recorder (pids get reused). */
async function runningPid(state: State | null): Promise<number | null> {
  const pid = state?.pid;
  if (pid == null || !Number.isInteger(pid) || pid <= 1) return null;
  const command = await new Promise<string>((resolve) => execFile('ps', ['-p', String(pid), '-o', 'command='], (err, out) => resolve(err ? '' : out)));
  return command.includes('capture_delta_ticks.py') ? pid : null;
}

async function status(): Promise<DeltaRecorderStatus> {
  const [here, server] = await Promise.all([available(), deltaServer().then((s) => s?.status() ?? null).catch(() => null)]);
  const state = here ? await readState() : null;
  const running = (await runningPid(state)) != null;
  const alive = running && !!state && Date.now() - state.at < DELTA_STATUS_STALE_MS;
  return {
    available: here,
    running,
    connected: alive && !!state.connected,
    tokensConnected: alive && !!state.tokensConnected,
    yahooConnected: alive && !!state.yahooConnected,
    markets: state?.markets ?? {},
    stocks: state?.stocks ?? {},
    server,
  };
}

const answer = async (error?: string, code = 200) =>
  NextResponse.json({ ...(await status()), ...(error ? { error } : {}) }, { status: code, headers: { 'Cache-Control': 'no-store' } });

/** Until `done`, or for ten seconds. */
async function wait(done: () => Promise<boolean>): Promise<boolean> {
  for (let i = 0; i < 40; i += 1) {
    if (await done()) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}
const isRunning = async () => (await runningPid(await readState())) != null;

export const GET = () => answer();

export async function POST() {
  const no = await refuseStranger();
  if (no) return no;
  if (!(await available())) return answer('Recording only works when the app runs on your Mac.', 501);
  if (await isRunning()) return answer();
  await fs.mkdir(TICKS_DIR, { recursive: true });
  const out = openSync(LOG, 'a');
  try {
    // a fixed script, no shell and no input; a second copy refuses to start by itself
    const child = spawn(ENGINE_PYTHON, [SCRIPT], { cwd: ENGINE_DIR, detached: true, stdio: ['ignore', out, out] });
    child.on('error', () => {});
    child.unref();
  } finally {
    closeSync(out);
  }
  return (await wait(isRunning)) ? answer() : answer('The recorder did not start. See apps/signal-engine/data/ticks/delta_recorder.log.', 500);
}

export async function DELETE() {
  const no = await refuseStranger();
  if (no) return no;
  const pid = await runningPid(await readState());
  // SIGINT, like Ctrl-C: it closes the connection and its files cleanly
  if (pid) process.kill(pid, 'SIGINT');
  return !pid || (await wait(async () => !(await isRunning()))) ? answer() : answer('The recorder did not stop. Try again.', 500);
}
