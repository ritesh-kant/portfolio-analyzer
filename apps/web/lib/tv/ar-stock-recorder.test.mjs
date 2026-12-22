import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  StockRecorder,
  readStockList,
  stockRecorderFromEnv,
  tickFileName,
  tickLine,
  tickObjectKey,
} from '../../ar-trader/stock-recorder.ts';

// The NSE cash-stock tick recorder inside the AR trader (apps/web/ar-trader/stock-recorder.ts).
// The feed messages and S3 are fakes; files go to a temporary folder.

const DAY = '2026-12-21';
const KEY = 'NSE_EQ|INE002A01018';
// 2026-12-21 09:30:00 IST in ms
const T0 = Date.UTC(2026, 11, 21, 4, 0, 0);

const msg = (t, p, q, v, quote = { bidP: p - 0.1, bidQ: 50, askP: p + 0.1, askQ: 70 }) => ({
  ltpc: { ltp: p, ltt: t, ltq: q, cp: 0 },
  quotes: quote ? [quote] : [],
  ohlc: [],
  vtt: v,
  atp: null,
});

function fakeS3(objects = new Map()) {
  return {
    objects,
    puts: [],
    async put(key, body, meta) {
      this.puts.push({ key, meta });
      objects.set(key, Buffer.from(body));
    },
    async head(key) {
      const b = objects.get(key);
      return b ? { bytes: b.length, meta: {} } : null;
    },
    async get(key) {
      return objects.get(key) ?? null;
    },
  };
}

const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'ar-stock-test-'));
const lines = (file) => readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));

test('the fixed list holds the 10 Tier 1 stocks', () => {
  assert.deepEqual(readStockList(), ['RELIANCE', 'HDFCBANK', 'ICICIBANK', 'INFY', 'TCS', 'SBIN', 'AXISBANK', 'HINDALCO', 'DIVISLAB', 'BHARTIARTL']);
});

test('file names match the Mac recorder and the chart', () => {
  assert.equal(tickFileName(KEY), 'NSE_EQ_INE002A01018.jsonl');
  assert.equal(tickObjectKey(DAY, KEY), 'ticks/2026-12-21/NSE_EQ_INE002A01018.jsonl.gz');
});

test('a line is the Mac recorder format; no trade today means no line', () => {
  assert.deepEqual(tickLine(msg(T0, 1500, 10, 1000), T0 + 40, DAY), {
    t: T0, p: 1500, q: 10, v: 1000, bp: 1499.9, bq: 50, ap: 1500.1, aq: 70, r: T0 + 40,
  });
  assert.equal(tickLine(msg(T0 - 86_400_000, 1490, 5, 900), T0, DAY), null, "yesterday's last trade (sent on connect)");
  assert.equal(tickLine({ ...msg(T0, 1500, 1, 1), ltpc: null }, T0, DAY), null);
  assert.equal(tickLine(msg(T0, 1500, 1, 1, null), T0, DAY).bp, null, 'no book: nulls');
});

test('records new trades only, flushes to disk, uploads, and reports health', async () => {
  const dir = tmp();
  const s3 = fakeS3();
  const log = [];
  const rec = new StockRecorder({ day: DAY, stocks: [{ symbol: 'RELIANCE', key: KEY }], dir, s3, log: (l) => log.push(l), uploadEveryMs: 60_000 });
  await rec.start(T0);
  assert.equal(rec.onMarket('NSE_FO|1', msg(T0, 1, 1, 1), T0), false, 'not its key: left to the trader');
  rec.onMarket(KEY, msg(T0 - 86_400_000, 1490, 5, 900), T0); // yesterday
  rec.onMarket(KEY, msg(T0, 1500, 10, 1000), T0);
  rec.onMarket(KEY, msg(T0, 1500, 10, 1000), T0 + 100); // the same trade again
  rec.onMarket(KEY, msg(T0 + 2000, 1501, 20, 1050), T0 + 2050);
  rec.onMarket(KEY, msg(T0 + 92_000, 1502, 30, 1100), T0 + 92_050);
  const health = await rec.finish();
  const got = lines(path.join(dir, tickFileName(KEY)));
  assert.deepEqual(got.map((l) => l.t), [T0, T0 + 2000, T0 + 92_000]);
  const obj = s3.objects.get(tickObjectKey(DAY, KEY));
  assert.ok(obj, 'uploaded');
  assert.equal(gunzipSync(obj).toString('utf8'), readFileSync(path.join(dir, tickFileName(KEY)), 'utf8'));
  assert.equal(s3.puts.at(-1).meta.ticks, '3');
  // 20 + 30 of the 100 shares the day volume grew by were seen as last-trade quantities
  assert.deepEqual(health[0], { symbol: 'RELIANCE', ticks: 3, volumeSeen: 0.5, longestGapS: 90, firstT: T0, lastT: T0 + 92_000 });
  assert.ok(log.some((l) => l.includes('RELIANCE: 3 ticks, volume seen 50%, longest gap 90 s')), log.join('\n'));
});

test('a new task continues the day from S3 and does not repeat the last trade', async () => {
  const s3 = fakeS3();
  const first = new StockRecorder({ day: DAY, stocks: [{ symbol: 'RELIANCE', key: KEY }], dir: tmp(), s3, log: () => {} });
  await first.start(T0);
  first.onMarket(KEY, msg(T0, 1500, 10, 1000), T0);
  first.onMarket(KEY, msg(T0 + 1000, 1501, 10, 1010), T0 + 1000);
  await first.finish();
  // the replacement task has an empty disk
  const dir = tmp();
  const log = [];
  const second = new StockRecorder({ day: DAY, stocks: [{ symbol: 'RELIANCE', key: KEY }], dir, s3, log: (l) => log.push(l) });
  await second.start(T0 + 5000);
  assert.ok(log.some((l) => l.includes('continued') && l.includes('2 ticks')), log.join('\n'));
  second.onMarket(KEY, msg(T0 + 1000, 1501, 10, 1010), T0 + 6000); // the snapshot on connect: already recorded
  second.onMarket(KEY, msg(T0 + 7000, 1502, 5, 1020), T0 + 7000);
  await second.finish();
  assert.deepEqual(lines(path.join(dir, tickFileName(KEY))).map((l) => l.t), [T0, T0 + 1000, T0 + 7000]);
  assert.equal(s3.puts.at(-1).meta.ticks, '3');
});

/** Waits for the recorder's background work, however slow the disk is (5 s at most): it skips a step while busy. */
const idle = async (rec) => {
  for (let i = 0; i < 500 && rec.busy; i++) await new Promise((r) => setTimeout(r, 10));
};

test('the periodic upload runs in the background while ticks keep arriving', async () => {
  const s3 = fakeS3();
  const dir = tmp();
  const rec = new StockRecorder({ day: DAY, stocks: [{ symbol: 'RELIANCE', key: KEY }], dir, s3, log: () => {}, flushEveryMs: 1000, uploadEveryMs: 10_000 });
  await rec.start(T0);
  rec.onMarket(KEY, msg(T0, 1500, 10, 1000), T0);
  rec.step(T0 + 1500); // a flush
  await idle(rec);
  assert.equal(lines(path.join(dir, tickFileName(KEY))).length, 1);
  rec.onMarket(KEY, msg(T0 + 2000, 1501, 1, 1001), T0 + 2000);
  rec.step(T0 + 10_000); // due: flush + upload, not awaited
  rec.onMarket(KEY, msg(T0 + 10_001, 1502, 1, 1002), T0 + 10_001); // arrives while it runs
  await idle(rec);
  assert.equal(s3.puts.length, 1, 'uploaded mid-day although a tick was pending');
  assert.equal(s3.puts[0].meta.ticks, '2', 'counts only the lines that were on disk');
  await rec.finish();
  assert.equal(s3.puts.at(-1).meta.ticks, '3');
});

test('failures stay inside the recorder', async () => {
  const s3 = fakeS3();
  s3.put = async () => {
    throw new Error('AccessDenied');
  };
  const log = [];
  const rec = new StockRecorder({ day: DAY, stocks: [{ symbol: 'RELIANCE', key: KEY }], dir: tmp(), s3, log: (l) => log.push(l) });
  await rec.start(T0);
  assert.equal(rec.onMarket(KEY, { ltpc: { get ltp() { throw new Error('bad frame'); } }, quotes: [], ohlc: [], vtt: 1 }, T0), true);
  rec.onMarket(KEY, msg(T0, 1500, 10, 1000), T0);
  await rec.finish(); // resolves although the upload fails
  assert.ok(log.some((l) => l.includes('tick RELIANCE failed: bad frame')));
  assert.ok(log.some((l) => l.includes('upload RELIANCE failed: AccessDenied')));
});

test('from the environment: off switch, unknown symbols skipped, local-only without a bucket', async () => {
  const log = [];
  process.env.AR_RECORD_STOCKS = '0';
  assert.equal(await stockRecorderFromEnv(DAY, (l) => log.push(l), { resolve: async () => KEY, s3: async () => null }), null);
  delete process.env.AR_RECORD_STOCKS;
  const dir = tmp();
  process.env.AR_STOCK_TICKS_DIR = dir;
  const rec = await stockRecorderFromEnv(DAY, (l) => log.push(l), {
    list: () => ['RELIANCE', 'NOSUCH'],
    resolve: async (s) => (s === 'RELIANCE' ? KEY : undefined),
    s3: async () => null,
  });
  delete process.env.AR_STOCK_TICKS_DIR;
  assert.deepEqual(rec.keys, [KEY]);
  assert.ok(log.some((l) => l.includes('no NSE_EQ instrument for NOSUCH')));
  assert.ok(log.some((l) => l.includes(`recording 1 stocks (RELIANCE) to ${path.join(dir, DAY)} only`)));
  // a resolver that throws does not stop the trader
  const none = await stockRecorderFromEnv(DAY, () => {}, { list: () => { throw new Error('bad json'); }, resolve: async () => KEY, s3: async () => null });
  assert.equal(none, null);
});

test('a leftover local file wins over S3 (same machine restarted)', async () => {
  const dir = tmp();
  const day = path.join(dir);
  writeFileSync(path.join(day, tickFileName(KEY)), `${JSON.stringify({ t: T0, p: 1, q: 1, v: 1, bp: null, bq: null, ap: null, aq: null, r: T0 })}\n`);
  const s3 = fakeS3(new Map([[tickObjectKey(DAY, KEY), gzipSync('')]]));
  const rec = new StockRecorder({ day: DAY, stocks: [{ symbol: 'RELIANCE', key: KEY }], dir, s3, log: () => {} });
  await rec.start(T0);
  assert.equal(rec.health()[0].ticks, 1);
});
