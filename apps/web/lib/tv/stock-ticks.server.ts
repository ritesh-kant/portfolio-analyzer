import { gunzipSync } from 'node:zlib';
import { type RawTick, parseTicks } from './bigtrades';

/**
 * The NSE cash-stock ticks the AR trader records (ar-trader/stock-recorder.ts) and keeps in S3:
 * s3://<AR_ARCHIVE_BUCKET>/ticks/<day>/NSE_EQ_<ISIN>.jsonl.gz, in the Mac recorder's line format. For Compare's
 * "Recorded stocks" and the chart's footprint on days the Mac did not record. Works wherever AR_ARCHIVE_BUCKET is set
 * (Vercel: with AR_ARCHIVE_ACCESS_KEY_ID / AR_ARCHIVE_SECRET_ACCESS_KEY); everything is empty when it is not.
 */

const OBJECT = /^ticks\/(\d{4}-\d{2}-\d{2})\/NSE_EQ_([A-Za-z0-9-]{1,32})\.jsonl\.gz$/;
const LIST_REUSE_MS = 60_000;

async function archive() {
  // loaded lazily: the chart still works where the trader's code or the AWS SDK is not there
  const { s3FromEnv } = await import('../../ar-trader/archive');
  return s3FromEnv();
}

let listed: { at: number; files: Promise<{ day: string; key: string }[]> } | null = null;

/** Every recorded stock day in the archive, as (day, NSE_EQ key). Empty when the archive is off or unreachable. */
export function archivedStockDays(): Promise<{ day: string; key: string }[]> {
  if (listed && Date.now() - listed.at < LIST_REUSE_MS) return listed.files;
  const files = (async () => {
    const s3 = await archive();
    if (!s3?.list) return [];
    // 'ticks/2': the day folders only, not Delta's files beside them (delta-ticks.ts)
    return (await s3.list('ticks/2')).flatMap((name) => {
      const m = OBJECT.exec(name);
      return m ? [{ day: m[1]!, key: `NSE_EQ|${m[2]}` }] : [];
    });
  })();
  listed = { at: Date.now(), files };
  files.catch(() => {
    listed = null;
  });
  return files;
}

const objectKey = (day: string, key: string) => `ticks/${day}/${key.replace('|', '_')}.jsonl.gz`;
/** A finished day's file no longer changes; today's is rewritten every 30 minutes. */
const settled = (day: string) => Date.parse(`${day}T16:45:00+05:30`) < Date.now();
const cache = new Map<string, RawTick[]>();

/** One recorded stock day's ticks from the archive; [] when there is none. */
export async function archivedTicks(day: string, key: string): Promise<RawTick[]> {
  const id = `${day}:${key}`;
  const hit = cache.get(id);
  if (hit) return hit;
  const s3 = await archive();
  const gz = s3 ? await s3.get(objectKey(day, key)) : null;
  const ticks = gz ? parseTicks(gunzipSync(gz).toString('utf8')) : [];
  if (settled(day)) {
    if (cache.size > 120) cache.delete(cache.keys().next().value!);
    cache.set(id, ticks);
  }
  return ticks;
}

/** The newest `maxDays` archived days of one stock → their ticks. Empty on any error. */
export async function recentArchivedTicks(key: string, maxDays: number): Promise<Map<string, RawTick[]>> {
  const out = new Map<string, RawTick[]>();
  if (!key.startsWith('NSE_EQ|')) return out;
  try {
    const days = (await archivedStockDays()).filter((f) => f.key === key).map((f) => f.day).sort().slice(-maxDays);
    const loaded = await Promise.all(days.map(async (day) => [day, await archivedTicks(day, key)] as const));
    for (const [day, ticks] of loaded) if (ticks.length) out.set(day, ticks);
  } catch {
    /* archive unreachable: the chart falls back to the 1-minute estimate */
  }
  return out;
}
