import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextSort, sortTrades } from './recorded-sort.ts';

const nifty = { day: '2026-12-14', key: 'NSE_FO|1', market: 'NIFTY' };
const crude = { day: '2026-12-14', key: 'MCX_FO|5', market: 'CRUDEOIL' };
const row = (id, trade, session = nifty) => ({ id, session, trade: { entry: 0, exit: 1, side: 'long', outcome: 'stop', net: 0, ...trade } });
const ids = (rows) => rows.map((r) => r.id).join('');

test('a heading goes highest first, lowest first, then back; another heading starts at highest', () => {
  const first = nextSort(null, 'net');
  assert.deepEqual(first, { by: 'net', dir: 'desc' });
  const second = nextSort(first, 'net');
  assert.deepEqual(second, { by: 'net', dir: 'asc' });
  assert.equal(nextSort(second, 'net'), null);
  assert.deepEqual(nextSort(second, 'charges'), { by: 'charges', dir: 'desc' });
});

test('net sorts by value with losses below gains, and the given rows stay as they were', () => {
  const rows = [row('a', { net: -170 }), row('b', { net: 59 }), row('c', { net: -73 }), row('d', { net: 194 })];
  assert.equal(ids(sortTrades(rows, { by: 'net', dir: 'desc' })), 'dbca');
  assert.equal(ids(sortTrades(rows, { by: 'net', dir: 'asc' })), 'acbd');
  assert.equal(ids(rows), 'abcd');
  assert.equal(sortTrades(rows, null), rows);
});

test('equal numbers keep their order both ways', () => {
  const rows = [row('a', { cost: 23 }), row('b', { cost: 24 }), row('c', { cost: 23 })];
  assert.equal(ids(sortTrades(rows, { by: 'charges', dir: 'desc' })), 'bac');
  assert.equal(ids(sortTrades(rows, { by: 'charges', dir: 'asc' })), 'acb');
});

test('a number that is not known comes last both ways', () => {
  const rows = [row('a', {}), row('b', { cost: 5 }), row('c', { cost: 0 })];
  assert.equal(ids(sortTrades(rows, { by: 'charges', dir: 'desc' })), 'bca');
  assert.equal(ids(sortTrades(rows, { by: 'charges', dir: 'asc' })), 'cba');
  // no margin rate for crude, so no deposit, though its price is known
  const deposits = [row('x', { entryPrice: 9000, qty: 100 }, crude), row('y', { entryPrice: 100, qty: 65 })];
  assert.equal(ids(sortTrades(deposits, { by: 'deposit', dir: 'desc' })), 'yx');
  assert.equal(ids(sortTrades(deposits, { by: 'price', dir: 'desc' })), 'xy');
});

test('lot size is the coins or ounces of a Delta trade, not its rupees per point', () => {
  const rows = [row('a', { size: 0.29, qty: 300 }), row('b', { size: 0.33, qty: 28 }), row('c', { qty: 65 })];
  assert.equal(ids(sortTrades(rows, { by: 'size', dir: 'desc' })), 'cba');
});
