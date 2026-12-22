import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { MongoClient } from 'mongodb';
import { DEFAULT_LIMITS } from '../../ar-trader/broker/limits.ts';
import { MongoLiveStore } from '../../ar-trader/broker/store.ts';

// The live store against a REAL MongoDB, on this machine only (it drops its database): skipped unless asked for.
//   docker run --rm -d -p 127.0.0.1:27099:27017 --name ar-live-test mongo:7.0
//   AR_TEST_MONGODB_URI=mongodb://127.0.0.1:27099 node --test lib/tv/ar-live-store.test.mjs
const uri = process.env.AR_TEST_MONGODB_URI ?? '';
const skip = /^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\/?$/.test(uri) ? false : 'AR_TEST_MONGODB_URI is not a local MongoDB';
const armed = { day: '2026-12-22', cfgHash: 'h', preset: 'p', at: 1 };
let client;
let db;
before(async () => {
  if (skip) return;
  client = await MongoClient.connect(uri, { serverSelectionTimeoutMS: 5000 });
  db = client.db('ar_live_test');
  await db.dropDatabase();
});
after(async () => {
  await db?.dropDatabase();
  await client?.close();
});
const open = (mode = 'live') => new MongoLiveStore(db, mode);

test('ar-live store: an empty database is off, unarmed, with the default guardrails', { skip }, async () => {
  assert.deepEqual(await open().control(), { mode: 'off', armed: null, kill: null, halt: null, limits: DEFAULT_LIMITS });
});

test('ar-live store: a tighter guardrail keeps the arming, a looser one takes it away', { skip }, async () => {
  const s = open();
  await s.patch({ mode: 'shadow', armed });
  let c = await s.setLimits({ ...DEFAULT_LIMITS, maxLossDay: 3000 }, DEFAULT_LIMITS);
  assert.deepEqual([c.limits.maxLossDay, c.armed, c.mode], [3000, armed, 'shadow']);
  c = await s.setLimits({ ...c.limits, markets: ['TCS'] }, c.limits);
  assert.deepEqual([c.limits.markets, c.armed, c.mode], [['TCS'], null, 'shadow']);
});

test('ar-live store: an editor that started from old guardrails changes nothing', { skip }, async () => {
  const s = open();
  const now = (await s.control()).limits;
  assert.equal(await s.setLimits({ ...now, lots: 5 }, { ...now, maxTradesDay: 9 }), null);
  assert.deepEqual((await s.control()).limits, now);
});

test('ar-live store: kill disarms and stays; the first halt is kept', { skip }, async () => {
  const s = open();
  await s.patch({ armed });
  await s.halt('first');
  await s.halt('second');
  await s.kill('test', 'why');
  const c = await s.control();
  assert.deepEqual([c.armed, c.kill.why, c.halt.why], [null, 'why', 'first']);
});

test('ar-live store: only one process holds the right to send orders, per mode', { skip }, async () => {
  const [a, b, shadow] = [open(), open(), open('shadow')];
  const first = await Promise.all([a.lease(), b.lease()]);
  assert.deepEqual([...first].sort(), [false, true], 'two starting at once: one wins');
  const [winner, loser] = first[0] ? [a, b] : [b, a];
  assert.deepEqual([await winner.lease(), await loser.lease(), await shadow.lease()], [true, false, true]);
  await loser.release();
  assert.equal(await loser.lease(), false, 'the loser cannot release it');
  await winner.release();
  assert.equal(await loser.lease(), true);
  await db.collection('ar_live_control').updateOne({ _id: 'lease:live' }, { $set: { until: Date.now() - 1 } });
  assert.equal(await winner.lease(), true, 'a dead process loses it');
});

test('ar-live store: trades come back as saved: today’s, and any still open', { skip }, async () => {
  const s = open();
  const t = (key, day, state, mode = 'live') => ({ _id: `${mode}:${key}`, key, mode, day, state, openedAt: 1, orders: [], events: [{ at: 1, text: 'x' }], exit: null });
  for (const x of [t('a', '2026-12-22', 'closed'), t('b', '2026-12-21', 'active'), t('c', '2026-12-21', 'closed'), t('d', '2026-12-22', 'active', 'shadow')]) await s.save(x);
  await s.save({ ...t('a', '2026-12-22', 'closed'), exit: 5 });
  const got = await s.load('live', '2026-12-22');
  assert.deepEqual(got.map((x) => x.key).sort(), ['a', 'b']);
  assert.deepEqual(got.find((x) => x.key === 'a'), { ...t('a', '2026-12-22', 'closed'), exit: 5 });
});

test('ar-live store: status and the sealed login', { skip }, async () => {
  const s = open();
  await s.writeStatus({ at: 1, mode: 'live', block: null, trades: 2, open: 1, net: -5 });
  assert.equal((await s.status('live')).net, -5);
  await s.saveToken('secret-token', 'key');
  assert.equal(await s.token('key'), 'secret-token');
  assert.ok(!JSON.stringify(await db.collection('ar_live_control').findOne({ _id: 'token' })).includes('secret-token'));
  await assert.rejects(s.token('wrong'));
  assert.equal(await s.token('key', Date.now() + 86_400_000), null, 'gone the next day');
});
