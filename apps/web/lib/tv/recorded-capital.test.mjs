import assert from 'node:assert/strict';
import { test } from 'node:test';
import { marginRate, peakMargin } from './recorded-capital.ts';

const nifty = { day: '2026-12-14', key: 'NSE_FO|1', market: 'NIFTY' };
const tcs = { day: '2026-12-14', key: 'NSE_FO|2', market: 'TCS' };
const trade = (entry, exit, entryPrice, qty) => ({ entry, exit, side: 'long', outcome: 'target', net: 0, entryPrice, qty });
const near = (got, want) => assert.ok(Math.abs(got - want) < 1e-6, `${got} is not ${want}`);

test('index futures, stock futures, gold and cash stocks have their own rate; other commodities none', () => {
  assert.equal(marginRate(nifty), 0.115);
  assert.equal(marginRate({ key: 'NSE_FO|3', market: 'BANKNIFTY' }), 0.115);
  assert.equal(marginRate(tcs), 0.18);
  assert.equal(marginRate({ key: 'NSE_EQ|INE467B01029', market: 'TCS' }), 0.2);
  assert.equal(marginRate({ key: 'MCX_FO|4', market: 'GOLDM' }), 0.105);
  assert.equal(marginRate({ key: 'MCX_FO|5', market: 'CRUDEOIL' }), null);
});

test('trades one after another use the same money: the largest one counts', () => {
  near(peakMargin([{ session: nifty, trades: [trade(100, 200, 26000, 65)] }, { session: tcs, trades: [trade(300, 400, 2500, 225)] }]), 0.115 * 26000 * 65);
});

test('trades open together add up, in whatever order the sessions come', () => {
  const both = 0.115 * 26000 * 65 + 0.18 * 2500 * 225;
  near(peakMargin([{ session: tcs, trades: [trade(150, 400, 2500, 225)] }, { session: nifty, trades: [trade(100, 200, 26000, 65)] }]), both);
});

test('a trade starting on the candle another ends on does not add to it', () => {
  near(peakMargin([{ session: tcs, trades: [trade(100, 200, 2500, 225), trade(200, 300, 2600, 225)] }]), 0.18 * 2600 * 225);
});

test('a trade that ends on its own entry candle still needs its margin', () => {
  near(peakMargin([{ session: tcs, trades: [trade(100, 100, 2500, 225)] }]), 0.18 * 2500 * 225);
});

test('no figure without trades, or when one trade has no size or rate', () => {
  assert.equal(peakMargin([{ session: tcs, trades: [] }]), null);
  assert.equal(peakMargin([{ session: tcs, trades: [trade(1, 2, 2500, 225), trade(3, 4, 2500, undefined)] }]), null);
  assert.equal(peakMargin([{ session: { ...tcs, key: 'MCX_FO|5', market: 'CRUDEOIL' }, trades: [trade(1, 2, 6000, 100)] }]), null);
});

test('a second lot taken at the target needs its own margin until the trade ends', () => {
  const two = { ...trade(100, 400, 2500, 225), add: { at: 200, price: 2600 } };
  near(peakMargin([{ session: tcs, trades: [two] }]), 0.18 * (2500 + 2600) * 225);
  // freed with the first: the next trade does not add to it
  near(peakMargin([{ session: tcs, trades: [two, trade(400, 500, 2700, 225)] }]), 0.18 * (2500 + 2600) * 225);
  // stopped on the candle it was added on: still needed
  near(peakMargin([{ session: tcs, trades: [{ ...two, exit: 200 }] }]), 0.18 * (2500 + 2600) * 225);
});
