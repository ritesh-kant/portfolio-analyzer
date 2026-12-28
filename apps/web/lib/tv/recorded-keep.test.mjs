import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Kept } from './recorded-keep.ts';

const load = (log, v) => async () => (log.push(v), v);

test('small sessions are kept by count, the last used ones', async () => {
  const [kept, log] = [new Kept(2, 100), []];
  for (const k of ['a', 'b', 'a', 'c', 'a', 'b']) await kept.get(k, 1, load(log, k));
  assert.deepEqual(log, ['a', 'b', 'c', 'b'], 'a was used again before c came, so b made room');
  assert.equal(kept.size, 2);
});

test('large ones are kept by size, and room is made before the new one is loaded', async () => {
  const kept = new Kept(24, 20);
  await kept.get('a', 9, async () => 'a');
  await kept.get('b', 9, async () => 'b');
  assert.equal(kept.size, 2);
  await kept.get('c', 9, async () => (assert.equal(kept.size, 1, 'a has gone already'), 'c'));
  // one that is over the budget by itself is still worked on, alone
  await kept.get('huge', 50, async () => (assert.equal(kept.size, 0), 'huge'));
  assert.equal(await kept.get('huge', 50, async () => assert.fail('kept')), 'huge');
});

test('fresh loads again; a failed load keeps nothing', async () => {
  const [kept, log] = [new Kept(2, 100), []];
  await kept.get('a', 1, load(log, 1));
  assert.equal(await kept.get('a', 1, load(log, 2), true), 2);
  await assert.rejects(kept.get('b', 1, async () => { throw new Error('gone'); }));
  assert.equal(await kept.get('b', 1, load(log, 3)), 3);
});
