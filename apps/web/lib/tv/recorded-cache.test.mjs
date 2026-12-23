import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cacheKey, readsMacFiles } from './recorded-cache.ts';

// Replay results shared by the deployed site and a local server (recorded-cache.ts).

const session = (market, day = '2026-12-10', key = 'NSE_FO|1') => ({ market, day, key });
const files = (ticks = [], gamma = []) => ({ ticks: new Set(ticks), gamma });

test('the same code and settings share a key; other code, other settings and Mac-only results do not', () => {
  const key = cacheKey('code', 'id', false);
  assert.equal(cacheKey('code', 'id', false), key);
  assert.equal(new Set([key, cacheKey('other', 'id', false), cacheKey('code', 'other', false), cacheKey('code', 'id', true)]).size, 4);
});

test('a session is Mac-only when its own or its previous session’s ticks were recorded here', () => {
  assert.equal(readsMacFiles(session('INFY'), files()), false);
  assert.equal(readsMacFiles(session('INFY'), files(['2026-12-10/NSE_FO_1.jsonl'])), true);
  assert.equal(readsMacFiles(session('INFY'), files(['2026-12-03/NSE_FO_1.jsonl'])), true);
  assert.equal(readsMacFiles(session('INFY'), files(['2026-12-02/NSE_FO_1.jsonl', '2026-12-11/NSE_FO_1.jsonl', '2026-12-10/NSE_FO_2.jsonl'])), false);
});

test('a session is Mac-only when its underlying’s gamma was recorded here', () => {
  const gamma = ['NIFTY1_.NFO.jsonl', 'NQ_F.jsonl'];
  assert.equal(readsMacFiles(session('NIFTY'), files([], gamma)), true);
  assert.equal(readsMacFiles(session('BANKNIFTY'), files([], gamma)), false);
  assert.equal(readsMacFiles(session('NIFTY'), files([], ['NIFTYNXT501_.NFO.jsonl'])), false);
});
