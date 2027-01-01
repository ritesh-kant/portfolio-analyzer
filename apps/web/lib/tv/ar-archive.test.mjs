import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { Binary } from 'mongodb';
import { archiveKey, archiveSweep, daysBefore, decodeSession, useArchiveStore } from '../../ar-trader/archive.ts';
import { ArStore } from '../../ar-trader/store.ts';

// The session archive (apps/web/ar-trader/archive.ts): copy ar_auto_sessions to S3, then trim old payloads in Mongo.
// Mongo and S3 are in-memory fakes with only the calls the archive makes.

const pack = (v) => new Binary(gzipSync(Buffer.from(JSON.stringify(v))));

const get = (doc, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), doc);

/** The few Collection methods archive.ts and ArStore.loadSession call. */
function fakeCollection(docs) {
  const rows = new Map(docs.map((d) => [d._id, structuredClone(d)]));
  const matches = (doc, filter) => Object.entries(filter).every(([k, v]) => get(doc, k) === v);
  const copy = (d) => ({ ...d, history: d.history && new Binary(d.history.buffer), live: d.live && new Binary(d.live.buffer) });
  return {
    rows,
    find(filter, opts = {}) {
      const hide = Object.keys(opts.projection ?? {});
      const out = [...rows.values()].filter((d) => matches(d, filter)).map((d) => {
        const c = copy(d);
        for (const k of hide) delete c[k];
        return c;
      });
      return { toArray: async () => out };
    },
    async findOne(filter) {
      const d = [...rows.values()].find((x) => matches(x, filter));
      return d ? copy(d) : null;
    },
    async updateOne(filter, update) {
      const d = [...rows.values()].find((x) => matches(x, filter));
      if (!d) return { matchedCount: 0, modifiedCount: 0 };
      Object.assign(d, structuredClone(update.$set ?? {}));
      for (const k of Object.keys(update.$unset ?? {})) delete d[k];
      return { matchedCount: 1, modifiedCount: 1 };
    },
  };
}

function fakeS3() {
  const objects = new Map();
  return {
    objects,
    puts: 0,
    async put(key, body, meta) {
      this.puts += 1;
      objects.set(key, { body: Buffer.from(body), meta: { ...meta } });
    },
    async head(key) {
      const o = objects.get(key);
      return o ? { bytes: o.body.length, meta: o.meta } : null;
    },
    async get(key) {
      return objects.get(key)?.body ?? null;
    },
  };
}

const HIST = { bars5: [{ time: 1, open: 1, high: 2, low: 0.5, close: 1.5, volume: 10 }], bars1: [], daily: [] };
const LIVE = { minutes: [{ time: 2, open: 1, high: 1, low: 1, close: 1, volume: 1 }], ticks: [{ t: 1, p: 100, q: 5 }], gamma: [] };

function session(day, market = 'NIFTY', account = 'live', updatedAt = 1000) {
  return {
    _id: `${account}:${market}:${day}`, account, market, mode: 'live', day,
    contract: { symbol: `${market}FUT.NFO`, key: `NSE_FO|${market}`, expiry: '2026-12-29', lotSize: 65, tickSize: 0.1 },
    step: 1, startedAt: 0, bookFromS: 0, tickSource: 'feed', updatedAt,
    history: pack(HIST), live: pack(LIVE),
  };
}

test('ar-archive: daysBefore counts calendar days across a month and a year', () => {
  assert.equal(daysBefore('2026-12-18', 21), '2026-11-27');
  assert.equal(daysBefore('2027-01-05', 10), '2026-12-26');
});

test('ar-archive: a sweep uploads every session, records it, and keeps the payloads while keepDays is 0', async () => {
  const col = fakeCollection([session('2026-11-02'), session('2026-12-17', 'RELIANCE')]);
  const s3 = fakeS3();
  const r = await archiveSweep(col, s3, { today: '2026-12-18', keepDays: 0 });
  assert.deepEqual({ archived: r.archived, stripped: r.stripped, failed: r.failed }, { archived: 2, stripped: 0, failed: [] });
  const doc = col.rows.get('live:NIFTY:2026-11-02');
  assert.equal(doc.archive.key, archiveKey('live', '2026-11-02', 'NIFTY'));
  assert.equal(doc.archive.key, 'sessions/live/2026-11-02/NIFTY.json.gz');
  assert.equal(doc.archive.updatedAt, 1000);
  assert.ok(doc.history && doc.live, 'payloads kept');
  const obj = decodeSession(s3.objects.get(doc.archive.key).body);
  assert.deepEqual(obj.history, HIST);
  assert.deepEqual(obj.live, LIVE);
  assert.equal(obj.meta.market, 'NIFTY');
  // a second sweep has nothing to upload
  const again = await archiveSweep(col, s3, { today: '2026-12-18', keepDays: 0 });
  assert.deepEqual({ archived: again.archived, upToDate: again.upToDate }, { archived: 0, upToDate: 2 });
  assert.equal(s3.puts, 2);
});

test('ar-archive: only archived sessions older than keepDays are trimmed, and loadSession reads them back from S3', async () => {
  const col = fakeCollection([session('2026-11-02'), session('2026-12-17', 'RELIANCE')]);
  const s3 = fakeS3();
  const r = await archiveSweep(col, s3, { today: '2026-12-18', keepDays: 21 });
  assert.deepEqual({ archived: r.archived, stripped: r.stripped }, { archived: 2, stripped: 1 });
  const old = col.rows.get('live:NIFTY:2026-11-02');
  assert.equal(old.history, undefined);
  assert.equal(old.live, undefined);
  assert.ok(old.strippedAt > 0);
  assert.equal(old.contract.key, 'NSE_FO|NIFTY', 'the metadata stays');
  assert.ok(col.rows.get('live:RELIANCE:2026-12-17').live, 'a recent session keeps its payload');

  const store = new ArStore({ collection: () => col });
  useArchiveStore(s3);
  try {
    const loaded = await store.loadSession('live', '2026-11-02', 'NIFTY');
    assert.deepEqual(loaded.data.bars5, HIST.bars5);
    assert.deepEqual(loaded.data.ticks, LIVE.ticks);
    // without the archive configured a trimmed session loads empty, as a day nobody recorded
    useArchiveStore(null);
    const empty = await store.loadSession('live', '2026-11-02', 'NIFTY');
    assert.deepEqual(empty.data.ticks, []);
  } finally {
    useArchiveStore(null);
  }
});

test('ar-archive: a session saved again after archiving is uploaded again and not trimmed from the old copy', async () => {
  const col = fakeCollection([session('2026-11-02')]);
  const s3 = fakeS3();
  await archiveSweep(col, s3, { today: '2026-12-18', keepDays: 0 });
  const doc = col.rows.get('live:NIFTY:2026-11-02');
  doc.updatedAt = 2000; // the trader saved it again (a restart)
  doc.live = pack({ ...LIVE, ticks: [...LIVE.ticks, { t: 2, p: 101, q: 1 }] });
  const r = await archiveSweep(col, s3, { today: '2026-12-18', keepDays: 21 });
  assert.deepEqual({ archived: r.archived, stripped: r.stripped }, { archived: 1, stripped: 1 });
  assert.equal(col.rows.get('live:NIFTY:2026-11-02').archive.updatedAt, 2000);
  assert.equal(decodeSession(s3.objects.get('sessions/live/2026-11-02/NIFTY.json.gz').body).live.ticks.length, 2);
});

test('ar-archive: the payload is kept when the S3 copy no longer matches its record', async () => {
  const col = fakeCollection([session('2026-11-02')]);
  const s3 = fakeS3();
  await archiveSweep(col, s3, { today: '2026-12-18', keepDays: 0 });
  s3.objects.get('sessions/live/2026-11-02/NIFTY.json.gz').body = Buffer.from('damaged');
  const r = await archiveSweep(col, s3, { today: '2026-12-18', keepDays: 21 });
  assert.equal(r.stripped, 0);
  assert.equal(r.failed.length, 1);
  assert.ok(col.rows.get('live:NIFTY:2026-11-02').live, 'payload kept');
});

test('ar-archive: a failed upload leaves the session unarchived and whole', async () => {
  const col = fakeCollection([session('2026-11-02')]);
  const s3 = fakeS3();
  s3.put = async () => {
    throw new Error('network down');
  };
  const r = await archiveSweep(col, s3, { today: '2026-12-18', keepDays: 21 });
  assert.deepEqual({ archived: r.archived, stripped: r.stripped, failed: r.failed.length }, { archived: 0, stripped: 0, failed: 1 });
  const doc = col.rows.get('live:NIFTY:2026-11-02');
  assert.equal(doc.archive, undefined);
  assert.ok(doc.history && doc.live);
});

test('ar-archive: a document missing a payload never replaces an archive; a dry run writes nothing', async () => {
  const partial = session('2026-11-02');
  delete partial.history;
  const col = fakeCollection([partial, session('2026-11-03')]);
  const s3 = fakeS3();
  const dry = await archiveSweep(col, s3, { today: '2026-12-18', keepDays: 21, dryRun: true });
  assert.equal(dry.archived, 1);
  assert.equal(dry.skipped.length, 1);
  assert.equal(s3.puts, 0);
  assert.equal(col.rows.get('live:NIFTY:2026-11-03').archive, undefined);
  assert.ok(col.rows.get('live:NIFTY:2026-11-03').live);
});

// The value area from ticks (`sessionProfile: 'ticks'`) reads the session before today's from this store (main.ts).
const ofContract = (day, key, ticks, market = 'TCS') => {
  const s = session(day, market);
  return { ...s, contract: { ...s.contract, key }, live: pack({ ...LIVE, ticks }) };
};
const priorOf = (rows, day, key, market = 'TCS') => new ArStore({ collection: () => fakeCollection(rows) }).priorTicks('live', day, market, key);

test('ar-archive: priorTicks are the last recorded session of the same contract, across a weekend', async () => {
  const rows = [
    ofContract('2026-12-17', 'NSE_FO|DEC', [{ t: 1, p: 2500, q: 1 }]),
    ofContract('2026-12-18', 'NSE_FO|DEC', [{ t: 2, p: 2510, q: 1 }]),
    ofContract('2026-12-18', 'NSE_FO|INFY', [{ t: 3, p: 1500, q: 1 }], 'INFY'),
    ofContract('2026-12-21', 'NSE_FO|DEC', [{ t: 4, p: 2520, q: 1 }]),
  ];
  // Monday reads Friday: not its own ticks, and not another future's
  assert.deepEqual(await priorOf(rows, '2026-12-21', 'NSE_FO|DEC'), [{ t: 2, p: 2510, q: 1 }]);
});

test("ar-archive: priorTicks never come from the expired contract on a new one's first day", async () => {
  const rows = [
    ofContract('2026-12-28', 'NSE_FO|DEC', [{ t: 1, p: 2500, q: 1 }]),
    ofContract('2026-12-29', 'NSE_FO|DEC', [{ t: 2, p: 2510, q: 1 }]),
    ofContract('2026-12-30', 'NSE_FO|JAN', [{ t: 3, p: 2540, q: 1 }]),
  ];
  assert.equal(await priorOf(rows, '2026-12-30', 'NSE_FO|JAN'), undefined, 'the first day has none: the candles are used');
  assert.deepEqual(await priorOf(rows, '2026-12-31', 'NSE_FO|JAN'), [{ t: 3, p: 2540, q: 1 }], 'the second day reads the first');
});

test('ar-archive: priorTicks pass over a day without ticks and stop after a week', async () => {
  const rows = [ofContract('2026-12-10', 'NSE_FO|DEC', [{ t: 1, p: 2500, q: 1 }]), ofContract('2026-12-15', 'NSE_FO|DEC', [])];
  assert.deepEqual(await priorOf(rows, '2026-12-16', 'NSE_FO|DEC'), [{ t: 1, p: 2500, q: 1 }]);
  assert.equal(await priorOf(rows, '2026-12-18', 'NSE_FO|DEC'), undefined);
});
