import { createHash } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { Collection } from 'mongodb';
import { loadEnv } from './env.ts';
import type { StoredSession } from './store.ts';

/**
 * The S3 archive of `ar_auto_sessions` (2026-12-18). Atlas's free tier holds 512 MB and every session (history at
 * start + the day's candles, ticks and gamma, gzipped) is ~0.3 MB, so twelve futures a day would fill it in months.
 *
 *   s3://<AR_ARCHIVE_BUCKET>/sessions/<account>/<day>/<market>.json.gz
 *       gzip(JSON { v: 1, _id, meta, history, live }): the Mongo document with its two payloads unpacked, so a file
 *       reads with `zcat` alone
 *
 * The Mongo document is never deleted. After the archive copy is uploaded AND checked (size + SHA-256 read back),
 * the document records it in `archive`; once its day is older than AR_ARCHIVE_KEEP_DAYS (0 = never) its two payloads
 * (`history`, `live`) are removed and `strippedAt` is set. What is left is a ~0.4 KB stub, so every list of sessions
 * (Compare's inventory, the chart's recorded days, /ar-auto) works as before, and `ArStore.loadSession` reads a
 * stripped session's payloads back from S3.
 *
 * Safety rules:
 *   - a payload is only removed when the archive was made from that exact save (`archive.updatedAt === updatedAt`,
 *     checked again in the update's filter) and the object in S3 still matches it
 *   - a session saved again after archiving (a restart, a smoke test after the close) gets a new `updatedAt`, so it
 *     is uploaded again on the next sweep and kept in Mongo until then
 *   - a document missing a payload is never uploaded over an existing archive
 *
 * Environment: AR_ARCHIVE_BUCKET (unset = the archive is off), AR_ARCHIVE_REGION (default ap-south-1),
 * AR_ARCHIVE_KEEP_DAYS, and, where no AWS role is available (Vercel reserves the AWS_* names),
 * AR_ARCHIVE_ACCESS_KEY_ID / AR_ARCHIVE_SECRET_ACCESS_KEY. On Fargate the task role signs the requests.
 */

export interface ArchiveRef {
  key: string;
  /** Size of the gzipped object. */
  bytes: number;
  /** SHA-256 (hex) of the gzipped object. */
  sha256: string;
  /** The session's `updatedAt` when it was archived. */
  updatedAt: number;
  /** When it was uploaded (ms). */
  at: number;
}

/** The three S3 calls the archive needs (a fake in the tests). */
export interface ArchiveStore {
  put(key: string, body: Buffer, meta: Record<string, string>): Promise<void>;
  /** null when the object does not exist. */
  head(key: string): Promise<{ bytes: number; meta: Record<string, string> } | null>;
  /** null when the object does not exist. */
  get(key: string): Promise<Buffer | null>;
  /** Every object key under `prefix` (the stock tick files; the sweep does not need it). */
  list?(prefix: string): Promise<string[]>;
}

export interface ArchivedPayload {
  history: unknown;
  live: unknown;
}

export interface SweepOptions {
  /** Today, YYYY-MM-DD (IST). */
  today: string;
  /** Remove the payloads of archived sessions whose day is more than this many days before today; 0 = never. */
  keepDays: number;
  dryRun?: boolean;
  log?: (line: string) => void;
}

export interface SweepResult {
  sessions: number;
  archived: number;
  upToDate: number;
  stripped: number;
  /** Sessions left alone on purpose (a document missing a payload, a session saved during the sweep). */
  skipped: string[];
  failed: string[];
}

export const archiveKey = (account: string, day: string, market: string): string => `sessions/${account}/${day}/${market}.json.gz`;

const sha256 = (b: Buffer): string => createHash('sha256').update(b).digest('hex');
const unpackBinary = (b: { buffer: Uint8Array } | undefined): unknown =>
  b ? JSON.parse(gunzipSync(Buffer.from(b.buffer)).toString('utf8')) : null;

/** YYYY-MM-DD `days` calendar days before `day`. */
export function daysBefore(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d) - days * 86_400_000).toISOString().slice(0, 10);
}

/** The archive object for one full session document. */
export function encodeSession(doc: StoredSession): Buffer {
  const meta: Record<string, unknown> = { ...doc };
  for (const k of ['history', 'live', 'archive', 'strippedAt']) delete meta[k];
  return gzipSync(Buffer.from(JSON.stringify({ v: 1, _id: doc._id, meta, history: unpackBinary(doc.history), live: unpackBinary(doc.live) })));
}

export function decodeSession(body: Buffer): ArchivedPayload & { v: number; _id: string; meta: Record<string, unknown> } {
  return JSON.parse(gunzipSync(body).toString('utf8'));
}

/** Does the object in S3 match `ref`? */
async function verified(s3: ArchiveStore, ref: ArchiveRef): Promise<boolean> {
  const h = await s3.head(ref.key);
  return !!h && h.bytes === ref.bytes && h.meta.sha256 === ref.sha256;
}

/**
 * Upload every session whose archive is missing or older than its last save, then (keepDays > 0) remove the payloads
 * of archived sessions older than the cutoff. One session's failure never stops the others.
 */
export async function archiveSweep(sessions: Collection<StoredSession>, s3: ArchiveStore, o: SweepOptions): Promise<SweepResult> {
  const log = o.log ?? (() => undefined);
  const res: SweepResult = { sessions: 0, archived: 0, upToDate: 0, stripped: 0, skipped: [], failed: [] };
  const stubs = await sessions.find({}, { projection: { history: 0, live: 0 } }).toArray();
  res.sessions = stubs.length;
  const cutoff = o.keepDays > 0 ? daysBefore(o.today, o.keepDays) : null;

  for (const stub of stubs) {
    const id = String(stub._id);
    try {
      let archive = stub.archive;
      if (!archive || archive.updatedAt !== stub.updatedAt) {
        const doc = await sessions.findOne({ _id: stub._id });
        if (!doc) continue; // deleted meanwhile
        if (!doc.history || !doc.live) {
          // a payload is missing (an old stripped session saved again?): never replace a complete archive with it
          res.skipped.push(`${id}: a payload is missing, not archived`);
          continue;
        }
        const body = encodeSession(doc);
        const ref: ArchiveRef = {
          key: archiveKey(doc.account, doc.day, doc.market),
          bytes: body.length,
          sha256: sha256(body),
          updatedAt: doc.updatedAt,
          at: Date.now(),
        };
        if (o.dryRun) {
          log(`would archive ${id} (${(body.length / 1024).toFixed(0)} KB)`);
          res.archived += 1;
          continue;
        }
        await s3.put(ref.key, body, { sha256: ref.sha256, sessionupdatedat: String(ref.updatedAt) });
        if (!(await verified(s3, ref))) throw new Error(`uploaded ${ref.key} but it does not read back the same`);
        const set = await sessions.updateOne({ _id: doc._id, updatedAt: doc.updatedAt }, { $set: { archive: ref } });
        if (!set.matchedCount) {
          res.skipped.push(`${id}: saved again during the sweep, archived next time`);
          continue;
        }
        archive = ref;
        res.archived += 1;
      } else {
        res.upToDate += 1;
      }

      if (!cutoff || stub.strippedAt || stub.day >= cutoff) continue;
      if (o.dryRun) {
        log(`would strip ${id}`);
        res.stripped += 1;
        continue;
      }
      if (!(await verified(s3, archive))) throw new Error(`${archive.key} in S3 does not match the archive record: payload kept`);
      const strip = await sessions.updateOne(
        { _id: stub._id, updatedAt: archive.updatedAt, 'archive.updatedAt': archive.updatedAt },
        { $unset: { history: '', live: '' }, $set: { strippedAt: Date.now() } },
      );
      if (strip.modifiedCount) res.stripped += 1;
    } catch (e) {
      res.failed.push(`${id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return res;
}

/** A stripped session's payloads from S3, checked against its archive record; null when unavailable. */
export async function readArchive(ref: ArchiveRef, s3: ArchiveStore | null = null): Promise<ArchivedPayload | null> {
  const store = s3 ?? (await s3FromEnv());
  if (!store) return null;
  const body = await store.get(ref.key);
  if (!body) return null;
  if (body.length !== ref.bytes || sha256(body) !== ref.sha256) throw new Error(`${ref.key} does not match its archive record`);
  const { history, live } = decodeSession(body);
  return { history, live };
}

// ── S3 ─────────────────────────────────────────────────────────────────────

let cached: Promise<ArchiveStore | null> | null = null;

/** Use `s3` instead of the environment's bucket (tests, or a local copy). */
export function useArchiveStore(s3: ArchiveStore | null): void {
  cached = Promise.resolve(s3);
}

/** The archive bucket from the environment, or null when AR_ARCHIVE_BUCKET is not set (or the AWS SDK is missing). */
export function s3FromEnv(): Promise<ArchiveStore | null> {
  cached ??= makeS3().catch(() => null);
  return cached;
}

async function makeS3(): Promise<ArchiveStore | null> {
  loadEnv();
  const bucket = process.env.AR_ARCHIVE_BUCKET;
  if (!bucket) return null;
  const sdk = await import('@aws-sdk/client-s3');
  const keyId = process.env.AR_ARCHIVE_ACCESS_KEY_ID;
  const secret = process.env.AR_ARCHIVE_SECRET_ACCESS_KEY;
  const client = new sdk.S3Client({
    region: process.env.AR_ARCHIVE_REGION || 'ap-south-1',
    ...(keyId && secret ? { credentials: { accessKeyId: keyId, secretAccessKey: secret } } : {}),
  });
  const missing = (e: unknown) => {
    const err = e as { name?: string; $metadata?: { httpStatusCode?: number } };
    return err.name === 'NotFound' || err.name === 'NoSuchKey' || err.$metadata?.httpStatusCode === 404;
  };
  return {
    async put(key, body, meta) {
      await client.send(
        new sdk.PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: body,
          ContentType: 'application/gzip',
          ContentMD5: createHash('md5').update(body).digest('base64'),
          Metadata: meta,
        }),
      );
    },
    async head(key) {
      try {
        const h = await client.send(new sdk.HeadObjectCommand({ Bucket: bucket, Key: key }));
        return { bytes: h.ContentLength ?? -1, meta: h.Metadata ?? {} };
      } catch (e) {
        if (missing(e)) return null;
        throw e;
      }
    },
    async get(key) {
      try {
        const r = await client.send(new sdk.GetObjectCommand({ Bucket: bucket, Key: key }));
        return r.Body ? Buffer.from(await r.Body.transformToByteArray()) : null;
      } catch (e) {
        if (missing(e)) return null;
        throw e;
      }
    },
    async list(prefix) {
      const keys: string[] = [];
      let token: string | undefined;
      do {
        const r = await client.send(new sdk.ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }));
        for (const o of r.Contents ?? []) if (o.Key) keys.push(o.Key);
        token = r.IsTruncated ? r.NextContinuationToken : undefined;
      } while (token);
      return keys;
    },
  };
}

/**
 * The trader's end-of-session step: sweep with the environment's bucket and keep-days. Off (one log line) when
 * AR_ARCHIVE_BUCKET is not set; never throws, so a failed archive cannot fail the session.
 */
export async function sweepFromEnv(sessions: Collection<StoredSession>, today: string, log: (line: string) => void): Promise<void> {
  try {
    const s3 = await s3FromEnv();
    if (!s3) {
      log('session archive off: no AR_ARCHIVE_BUCKET');
      return;
    }
    const keepDays = Math.max(0, Number(process.env.AR_ARCHIVE_KEEP_DAYS ?? 0) || 0);
    const r = await archiveSweep(sessions, s3, { today, keepDays, log });
    log(
      `session archive: ${r.sessions} sessions, ${r.archived} uploaded, ${r.upToDate} already archived, ${r.stripped} trimmed in Mongo` +
        ` (keep ${keepDays || 'all'} days), ${r.skipped.length} skipped, ${r.failed.length} failed`,
    );
    for (const line of [...r.skipped, ...r.failed].slice(0, 20)) log(`  ${line}`);
  } catch (e) {
    log(`session archive failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}
