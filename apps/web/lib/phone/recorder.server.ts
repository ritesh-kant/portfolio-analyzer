import { promises as fs } from 'node:fs';
import path from 'node:path';
import { deltaServer } from '../tv/delta-ticks.server';
import { TICKS_DIR } from '../tv/ticks.server';

/** The recording server on AWS: 0 = it answers, but its recorder does not run. Null = none, or it cannot be read. */
const server = async (): Promise<number | null> => {
  const status = await (await deltaServer())?.status();
  return status ? (status.at ?? 0) : null;
};

/** The recorder on this Mac; the website has none. */
const mac = async (): Promise<number | null> => {
  if (process.env.VERCEL) return null;
  const { at } = JSON.parse(await fs.readFile(path.join(TICKS_DIR, 'delta_recorder.json'), 'utf8')) as { at?: unknown };
  return typeof at === 'number' ? at : null;
};

/** When a Delta recorder last said it was alive (ms); null where that cannot be known, and then the phone says nothing. */
export async function recorderAt(): Promise<number | null> {
  const known = (await Promise.all([server().catch(() => null), mac().catch(() => null)])).filter((v) => v != null);
  return known.length ? Math.max(...known) : null;
}
