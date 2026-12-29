import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openMoney, sumMoney, tradeMoney } from './ar-money.ts';

const base = { dir: 'long', qty: 65, entry: 25000, exit: 25040, pnl: 2600, status: 'closed' };

test('NSE long: invested = entry × qty, net = gross − itemised charges', () => {
  const m = tradeMoney(base);
  assert.equal(m.invested, 25000 * 65);
  assert.equal(m.gross, 2600);
  const c = m.charges;
  assert.equal(c.slippage, 0);
  assert.equal(c.commission, 40);
  assert.ok(Math.abs(c.stt - 0.0005 * 25040 * 65) < 1e-6);
  assert.ok(Math.abs(c.stamp - 0.00002 * 25000 * 65) < 1e-6);
  assert.ok(Math.abs(m.net - (2600 - c.total)) < 1e-9);
  assert.ok(m.net < m.gross);
});

test('short: STT is on the entry (sell) side', () => {
  const m = tradeMoney({ ...base, dir: 'short', entry: 25040, exit: 25000, pnl: 2600 });
  assert.ok(Math.abs(m.charges.stt - 0.0005 * 25040 * 65) < 1e-6);
});

test('cancelled / open trades have no money; sums skip them', () => {
  assert.equal(tradeMoney({ ...base, status: 'cancelled', exit: null, pnl: null }), null);
  assert.equal(tradeMoney({ ...base, status: 'open', exit: null, pnl: null }), null);
  const s = sumMoney([tradeMoney(base), null, tradeMoney(base)]);
  assert.equal(s.trades, 2);
  assert.equal(s.gross, 5200);
});

test('openMoney: an open trade at a price is worth what closing it there would book', () => {
  const open = { ...base, status: 'open', exit: null, pnl: null };
  assert.deepEqual(openMoney(open, 25040), tradeMoney(base));
  assert.equal(openMoney({ ...open, dir: 'short' }, 25040).gross, -2600);
  assert.equal(openMoney({ ...open, qty: 1, pointValue: 20, currency: '$' }, 25010).gross, 200);
  assert.equal(openMoney(base, 25040), null);
});

test('NQ account uses its dollar commission', () => {
  const m = tradeMoney({ ...base, qty: 1, entry: 21000, exit: 21010, pnl: 200, pointValue: 20, currency: '$' });
  assert.equal(m.invested, 21000 * 20);
  assert.equal(m.charges.commission, 4.5);
  assert.equal(m.charges.stt, 0);
});
