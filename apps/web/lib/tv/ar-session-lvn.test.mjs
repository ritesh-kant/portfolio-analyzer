import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arStrategyDefaults, hvnPrices, lvnLevels } from './ar-strategy.ts';
import { buildProfile } from './volume-profile.ts';

// `sessionLvn`: the previous session's low-volume nodes (opt-in, so old presets are unchanged).

const bar = (i, low, high, volume) => ({ time: 1_796_000_000 + i * 300, open: low, high, low, close: high, volume });
const profile = (vols) => buildProfile(vols.map((v, i) => bar(i, 100 + i, 101 + i, v)), 0, vols.length - 1, vols.length, 0.7);

test('sessionLvn is off by default, and a saved preset without it still gets false', () => {
  assert.equal(arStrategyDefaults('Asia/Kolkata').sessionLvn, false);
  const old = { ...arStrategyDefaults('Asia/Kolkata'), ...{ sessionLevels: 'on' } };
  assert.equal(old.sessionLvn, false);
});

test('lvnLevels: a valley between two peaks is a node, wherever it sits (inside value too)', () => {
  // two busy areas (rows 2 and 7) with a thin row 5 between them: a double distribution
  const lv = lvnLevels(profile([10, 60, 100, 70, 40, 8, 50, 90, 55, 12]));
  assert.deepEqual(lv.map((l) => [l.name, l.price]), [['pLVN 1', 105.5]]);
});

test('lvnLevels: the thin top and bottom of a profile are not nodes, nor is a shallow dip', () => {
  // one hump: the tails thin out but have no peak beyond them
  assert.deepEqual(lvnLevels(profile([5, 20, 60, 100, 60, 20, 5])), []);
  // a dip to 80 between 100 and 90 is above 0.6 of the lower peak
  assert.deepEqual(lvnLevels(profile([10, 100, 80, 90, 10])), []);
  assert.deepEqual(lvnLevels(profile([50, 50, 50, 50])), []);
});

test('hvnPrices: local peaks besides the POC that hold at least 60% of it', () => {
  assert.deepEqual(hvnPrices(profile([10, 60, 100, 70, 40, 8, 50, 90, 55, 12])), [107.5]);
});
