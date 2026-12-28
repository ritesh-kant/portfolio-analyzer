import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cacheKey, readsMacTicks } from './recorded-cache.ts';

// Replay results shared by the deployed site and a local server (recorded-cache.ts).

test('the same code and settings share a key; other code, other settings and Mac-only results do not', () => {
  const key = cacheKey('code', 'id', false);
  assert.equal(cacheKey('code', 'id', false), key);
  assert.equal(new Set([key, cacheKey('other', 'id', false), cacheKey('code', 'other', false), cacheKey('code', 'id', true)]).size, 4);
});

test('a session is Mac-only when its own or its previous session’s ticks were recorded here', () => {
  const session = { day: '2026-12-10', key: 'NSE_FO|1' };
  assert.equal(readsMacTicks(session, new Set()), false);
  assert.equal(readsMacTicks(session, new Set(['2026-12-10/NSE_FO_1.jsonl'])), true);
  assert.equal(readsMacTicks(session, new Set(['2026-12-03/NSE_FO_1.jsonl'])), true);
  assert.equal(readsMacTicks({ day: '2026-12-11', key: 'DELTA|BTCUSD' }, new Set(['2026-12-11/DELTA_BTCUSD.jsonl.gz'])), true, 'imported from Delta’s files');
  assert.equal(readsMacTicks(session, new Set(['2026-12-02/NSE_FO_1.jsonl', '2026-12-11/NSE_FO_1.jsonl', '2026-12-10/NSE_FO_2.jsonl'])), false);
});
