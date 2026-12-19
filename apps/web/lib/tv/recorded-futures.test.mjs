import assert from 'node:assert/strict';
import { test } from 'node:test';
import { recordedDropOff, recordedFunnel, recordedStats } from './recorded-futures.ts';

const trade = (net, cost, source = 'value') => ({ entry: 1, exit: 2, side: 'short', outcome: 'target', net, cost, source });

test('the drop-off stages add up to the locations traded, and name the biggest drop', () => {
  const rows = recordedFunnel([
    { b: [trade(100, 10)], funnel: { b: { value: { reached: 10, confirmed: 4, refused: { sideways: 2, room: 1 } } } } },
    { b: [], funnel: { b: { fib: { reached: 5, confirmed: 0 } } } },
  ]);
  assert.deepEqual(rows.map((row) => row.source), ['fib', 'value']);
  const drop = recordedDropOff(rows);
  assert.deepEqual(drop.stages.map((s) => [s.key, s.left, s.dropped]), [
    ['reached', 15, 0], ['confirmed', 4, 11], ['market', 2, 2], ['path', 1, 1], ['entry', 1, 0],
  ]);
  assert.equal(drop.biggest.key, 'confirmed');
  assert.equal(drop.top, 'sideways');
});

test('no funnel counts: no drop-off', () => {
  assert.equal(recordedDropOff(recordedFunnel([{ b: [] }])), null);
});

test('gross and costs only when every trade carries its cost', () => {
  const full = recordedStats([trade(1462, 480), trade(2695, 492)]);
  assert.deepEqual([full.net, full.costs, full.gross], [4157, 972, 5129]);
  const partial = recordedStats([trade(1462, 480), trade(2695, undefined)]);
  assert.deepEqual([partial.costs, partial.gross], [null, null]);
});
