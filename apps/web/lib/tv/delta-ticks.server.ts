import { promises as fs } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { type RawTick, parseTicks } from './bigtrades';
import { DeltaTickStore, joined } from './delta-ticks';
import { TICKS_DIR, tickFileName } from './ticks.server';

let store: Promise<DeltaTickStore | null> | null = null;

/** The recording server's files, or null where AR_ARCHIVE_BUCKET is not set. */
export function deltaServer(): Promise<DeltaTickStore | null> {
  // loaded lazily: the chart still works where the trader's code or the AWS SDK is not there
  store ??= import('../../ar-trader/archive')
    .then(({ s3FromEnv }) => s3FromEnv())
    .then((s3) => (s3?.list ? new DeltaTickStore(s3) : null));
  return store;
}

/** A file of this Mac's: DELTA_<symbol>.jsonl from the recorder, .jsonl.gz imported from Delta's own files (import_delta_history.py). */
export const DELTA_FILE = /^DELTA_([A-Z]{3,10})\.jsonl(?:\.gz)?$/;
const unzip = promisify(gunzip);

/**
 * One Delta day: the server's file, with this Mac's where it has a hole; for a day neither recorded, the import. An import
 * never fills in a recorded day: that day's replays are already kept, and would not notice. Throws when S3 cannot be read.
 */
export async function deltaTicks(day: string, key: string): Promise<RawTick[]> {
  const [mac, server] = await Promise.all([
    fs.readFile(path.join(TICKS_DIR, day, tickFileName(key)), 'utf8').then(parseTicks, () => []),
    deltaServer().then((s) => s?.ticks(day, key) ?? []),
  ]);
  const recorded = joined(server, mac);
  if (recorded.length) return recorded;
  return fs.readFile(path.join(TICKS_DIR, day, `${tickFileName(key)}.gz`)).then(async (gz) => parseTicks((await unzip(gz)).toString('utf8')), () => []);
}
