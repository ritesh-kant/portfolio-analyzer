import { parseArgs } from 'node:util';
import { archiveSweep, s3FromEnv } from './archive.ts';
import { istDay } from './core.ts';
import { ArStore, closeMongo } from './store.ts';

/**
 * The session archive by hand (archive.ts). From the repo root (no `--` after a pnpm script):
 *
 *   pnpm ar:archive status                       Mongo only: per account, how many sessions are archived, trimmed, not yet
 *   pnpm ar:archive sweep --dry-run              what a sweep would upload / trim (needs AR_ARCHIVE_BUCKET)
 *   pnpm ar:archive sweep                        upload every session not archived yet (the backfill); trims nothing
 *   pnpm ar:archive sweep --keep-days 21         …and trim the payloads of archived sessions older than 21 days
 *
 * The trader runs the same sweep after every session (AR_ARCHIVE_KEEP_DAYS from its task definition).
 * Exit codes: 0 done, 1 a session failed, 2 setup (no Mongo, no bucket).
 */

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: { 'dry-run': { type: 'boolean', default: false }, 'keep-days': { type: 'string', default: '0' } },
});

async function status(store: ArStore): Promise<number> {
  const rows = await store.sessions
    .aggregate<{ _id: string; n: number; archived: number; stale: number; stripped: number; mb: number }>([
      {
        $project: {
          account: 1,
          archived: { $cond: [{ $eq: ['$archive.updatedAt', '$updatedAt'] }, 1, 0] },
          stale: { $cond: [{ $and: [{ $ifNull: ['$archive', false] }, { $ne: ['$archive.updatedAt', '$updatedAt'] }] }, 1, 0] },
          stripped: { $cond: [{ $ifNull: ['$strippedAt', false] }, 1, 0] },
          bytes: { $bsonSize: '$$ROOT' },
        },
      },
      {
        $group: {
          _id: '$account', n: { $sum: 1 }, archived: { $sum: '$archived' }, stale: { $sum: '$stale' },
          stripped: { $sum: '$stripped' }, mb: { $sum: { $divide: ['$bytes', 1048576] } },
        },
      },
      { $sort: { _id: 1 } },
    ])
    .toArray();
  console.log('account   sessions  archived  out-of-date  not-archived  trimmed  MB in Mongo');
  for (const r of rows) {
    const missing = r.n - r.archived - r.stale;
    console.log(
      `${r._id.padEnd(9)} ${String(r.n).padStart(8)}  ${String(r.archived).padStart(8)}  ${String(r.stale).padStart(11)}` +
        `  ${String(missing).padStart(12)}  ${String(r.stripped).padStart(7)}  ${r.mb.toFixed(1).padStart(11)}`,
    );
  }
  return 0;
}

async function sweep(store: ArStore): Promise<number> {
  const s3 = await s3FromEnv();
  if (!s3) {
    console.error('AR_ARCHIVE_BUCKET is not set (or @aws-sdk/client-s3 is missing): nothing to sweep into');
    return 2;
  }
  const keepDays = Math.max(0, Number(args['keep-days']) || 0);
  const r = await archiveSweep(store.sessions, s3, {
    today: istDay(Date.now() / 1000),
    keepDays,
    dryRun: args['dry-run'],
    log: (line) => console.log(line),
  });
  const dry = args['dry-run'];
  console.log(
    `${r.sessions} sessions: ${r.archived} ${dry ? 'to upload' : 'uploaded'}, ${r.upToDate} already archived, ` +
      `${r.stripped} ${dry ? 'to trim' : 'trimmed'}` +
      ` (keep ${keepDays || 'all'} days), ${r.skipped.length} skipped, ${r.failed.length} failed`,
  );
  for (const line of [...r.skipped, ...r.failed]) console.log(`  ${line}`);
  return r.failed.length ? 1 : 0;
}

async function main(): Promise<number> {
  const cmd = positionals[0] ?? 'status';
  if (cmd !== 'status' && cmd !== 'sweep') {
    console.error(`unknown command ${cmd}: use status or sweep`);
    return 2;
  }
  let store: ArStore;
  try {
    store = await ArStore.open();
  } catch (e) {
    console.error(`Mongo unavailable: ${e instanceof Error ? e.message : String(e)}`);
    return 2;
  }
  try {
    return cmd === 'status' ? await status(store) : await sweep(store);
  } finally {
    await closeMongo();
  }
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
