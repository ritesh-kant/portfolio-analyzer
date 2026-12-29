import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_RANGE, downloadedText, rangeDays, replaySessions, sessionsIn, sessionsStamp } from './recorded-run.ts';

const session = (i) => ({ key: `NSE_FO|${i}`, market: `M${i}`, day: `2026-12-${String(1 + (i % 28)).padStart(2, '0')}` });

/** A server like the real one: at most 500 sessions a request, one JSON line each. */
function serve(sizes) {
  return async (_url, init) => {
    init.signal?.throwIfAborted();
    const { sessions } = JSON.parse(init.body);
    sizes.push(sessions.length);
    if (sessions.length > 500) return new Response('{}', { status: 400 });
    return new Response(sessions.map((s) => `${JSON.stringify({ session: s, a: [], b: [] })}\n`).join(''));
  };
}

test('recorded run: more sessions than one request may carry go in batches, in order, with one running count', async (t) => {
  const sizes = [];
  t.mock.method(globalThis, 'fetch', serve(sizes));
  const sessions = Array.from({ length: 950 }, (_, i) => session(i));
  const counts = [];
  const items = await replaySessions(sessions, {}, {}, { signal: new AbortController().signal, onProgress: (n) => counts.push(n) });
  assert.deepEqual(sizes, [400, 400, 150]);
  assert.deepEqual(items.map((i) => i.session.key), sessions.map((s) => s.key));
  assert.ok(items.every((i) => 'a' in i));
  assert.equal(counts.at(-1), 950);
  assert.ok(counts.every((n, i) => !i || n >= counts[i - 1]), 'the count never goes back');
});

test('recorded run: nothing to replay asks the server nothing, and a cancelled run rejects', async (t) => {
  const sizes = [];
  t.mock.method(globalThis, 'fetch', serve(sizes));
  assert.deepEqual(await replaySessions([], {}, {}, { signal: new AbortController().signal }), []);
  assert.equal(sizes.length, 0);
  await assert.rejects(replaySessions([session(1)], {}, {}, { signal: AbortSignal.abort() }));
});

test('recorded run: the stamp changes with another session, another day or other strategy code', () => {
  const list = [session(3), session(1)];
  const base = sessionsStamp(list, 'abc');
  assert.equal(sessionsStamp([...list].reverse(), 'abc'), base);
  assert.notEqual(sessionsStamp([...list, session(2)], 'abc'), base);
  assert.notEqual(sessionsStamp([session(9), session(1)], 'abc'), base);
  assert.notEqual(sessionsStamp(list, 'abd'), base);
  assert.equal(typeof sessionsStamp([], null), 'string');
});

test('recorded run: only the days downloaded from the exchange, however old, and what they are called', () => {
  const now = Date.parse('2026-12-27T12:00:00Z');
  const gold = (day, downloaded) => ({ key: 'DELTA|XAUTUSD', market: 'Gold', day, ...(downloaded ? { downloaded: true } : {}) });
  const list = [gold('2026-07-02', true), gold('2026-12-11', true), gold('2026-12-24'), gold('2026-12-28')];
  const days = (range) => sessionsIn(list, range, now).map((s) => s.day);
  const range = { ...DEFAULT_RANGE, mode: 'downloaded', live: true };
  assert.deepEqual(days(range), ['2026-07-02', '2026-12-11']);
  assert.equal(rangeDays(range, now).live, false, 'the running session is not part of it');
  assert.deepEqual(days({ ...DEFAULT_RANGE, mode: 'all', live: true }), list.map((s) => s.day), 'all days hold both');
  assert.equal(downloadedText(list), 'Gold 2 Jul – 11 Dec 2026');
  assert.equal(downloadedText([gold('2026-12-11', true)]), 'Gold 11 Dec 2026');
  assert.equal(downloadedText([gold('2025-12-31', true), { ...gold('2026-12-11', true), market: 'Bitcoin' }, gold('2026-01-02', true)]), 'Gold 31 Dec 2025 – 2 Jan 2026, Bitcoin 11 Dec 2026');
  assert.equal(downloadedText(list.slice(2)), null);
});
