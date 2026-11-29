import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gammaDiff } from './ar-gamma-diff.ts';

const t = (confirmIndex, over = {}) => ({ id: confirmIndex, dir: 'long', confirmIndex, entryIndex: confirmIndex + 1, entry: 100, target: 110, exit: 110, outcome: 'target', r: 2, ...over });

test('ar-gamma-diff: trades gamma removed, added and changed', () => {
  const off = [t(5), t(9), t(20, { exit: 95, outcome: 'stop', r: -1 })];
  const on = [t(5), t(12, { r: 1 }), t(20, { target: 104, exit: 104, r: 0.8 })];
  const d = gammaDiff(on, off);
  assert.deepEqual(d.removed.map((x) => x.confirmIndex), [9]);
  assert.deepEqual(d.added.map((x) => x.confirmIndex), [12]);
  assert.deepEqual(d.changed.map((c) => [c.off.outcome, c.on.outcome]), [['stop', 'target']]);
  assert.equal(d.rOff, 3);
  assert.equal(d.rOn, 3.8);
});

test('ar-gamma-diff: same direction only; open trades count no R', () => {
  const d = gammaDiff([t(5, { dir: 'short' }), t(7, { outcome: 'open', r: null })], [t(5)]);
  assert.equal(d.removed.length, 1);
  assert.equal(d.added.length, 2);
  assert.equal(d.rOn, 2);
});
