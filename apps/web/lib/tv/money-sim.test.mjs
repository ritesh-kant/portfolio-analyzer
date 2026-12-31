import assert from 'node:assert/strict';
import test from 'node:test';
import { moneyForAll, parseMoney, simulateMoney, sizedTrades } from './money-sim.ts';
import { peakMargin } from './recorded-capital.ts';
import { roundTripCost } from './strategy-tester.ts';

const s = (market) => ({ day: '2026-12-14', key: `NSE_FO|${market}`, market });
// futures without a rate of their own: deposit = 18% of price × 100: price 1000 → 18,000
const t = (preset, market, entry, exit, net, price = 1000, more = {}) => ({ preset, session: s(market), trade: { entry, exit, side: 'long', outcome: 'target', net, cost: 100, entryPrice: price, qty: 100, stop: price - 10, ...more } });
const run = (list, money, lots = 1, since) => simulateMoney(sizedTrades(list, lots, since), money);
const names = (rows) => rows.map((r) => r.session.market);

test('money: trades one after another use the same money, and each result joins the balance', () => {
  const r = run([t(0, 'WIPRO', 100, 200, 500), t(0, 'LT', 200, 300, -200)], 18_000);
  assert.deepEqual(names(r.taken), ['WIPRO', 'LT']);
  assert.equal(r.end, 18_300);
  assert.equal(r.taken[1].free, 18_500, 'freed on the candle the next one starts on');
});

test('money: a trade whose deposit is more than the free money is skipped, with what held it', () => {
  const r = run([t(0, 'WIPRO', 100, 400, 500), t(0, 'LT', 200, 300, 900), t(0, 'ITC', 400, 500, 100)], 20_000);
  assert.deepEqual([names(r.taken), names(r.skipped)], [['WIPRO', 'ITC'], ['LT']]);
  assert.deepEqual([r.skipped[0].free, r.skipped[0].holding], [2_000, ['WIPRO']]);
  assert.equal(r.end, 20_600, 'a skipped trade earns nothing');
});

test('money: a loss can make the next deposit too large; an open trade’s profit cannot be spent yet', () => {
  assert.deepEqual(names(run([t(0, 'WIPRO', 100, 200, -1), t(0, 'LT', 300, 400, 1)], 18_000).skipped), ['LT']);
  assert.deepEqual(names(run([t(0, 'WIPRO', 100, 300, 50_000), t(0, 'LT', 200, 400, 1)], 18_000).skipped), ['LT']);
});

test('money: a trade that ends on its own entry candle still holds its deposit for that candle', () => {
  assert.deepEqual(names(run([t(0, 'WIPRO', 100, 100, 1), t(1, 'LT', 100, 200, 1)], 20_000).skipped), ['LT']);
});

test('money: two presets asking at once: the one live first gets it', () => {
  const both = [t(0, 'WIPRO', 100, 200, 1), t(1, 'WIPRO', 100, 200, 1)];
  assert.equal(run(both, 20_000, 1, [50, 10]).taken[0].preset, 1);
  assert.equal(run(both, 20_000).taken[0].preset, 0);
});

test('money: more lots multiply the result, but the brokerage is paid once per order', () => {
  const cfg = (contracts) => ({ instrument: 'NSEFUT', contracts, commission: null, slipTicks: 1, lot: 100 });
  const cost = (n) => roundTripCost(cfg(n), 'long', 1000, 1010).total;
  const [one] = sizedTrades([t(0, 'WIPRO', 100, 200, 1000 - cost(1), 1000, { cost: cost(1) })], 3);
  assert.ok(Math.abs(one.trade.cost - cost(3)) < 1e-6);
  assert.ok(Math.abs(one.trade.net - (3000 - cost(3))) < 1e-6);
  assert.deepEqual([one.deposit, one.trade.qty, one.one.qty], [54_000, 300, 100]);
});

test('money: the least for all trades takes them all, a rupee less does not; never above the most locked at once when all win', () => {
  const list = [t(0, 'WIPRO', 100, 200, 5_000), t(0, 'LT', 300, 600, 10), t(1, 'ITC', 400, 600, 10)];
  const need = moneyForAll(sizedTrades(list, 1));
  assert.equal(need, 31_000);
  assert.equal(run(list, need).skipped.length, 0);
  assert.equal(run(list, need - 1).skipped.length, 1);
  assert.equal(peakMargin(list.map((x) => ({ session: x.session, trades: [x.trade] }))), 36_000);
  assert.equal(moneyForAll([]), 0);
});

test('money: the risk is every open stop hit at once, charges included', () => {
  assert.equal(run([t(0, 'WIPRO', 100, 400, 1), t(1, 'LT', 200, 300, 1), t(0, 'ITC', 500, 600, 1)], 1e6).risk, 2_200);
  assert.equal(run([t(0, 'WIPRO', 100, 400, 1, 1000, { stop: undefined })], 1e6).risk, null);
});

test('money: no result when a deposit is unknown', () => {
  assert.equal(sizedTrades([{ ...t(0, 'CRUDEOIL', 1, 2, 3), session: { day: '2026-12-14', key: 'MCX_FO|5', market: 'CRUDEOIL' } }], 1), null);
  assert.equal(sizedTrades([t(0, 'WIPRO', 1, 2, 3, undefined, { entryPrice: undefined })], 1), null);
});

test('money: amounts as people type them', () => {
  assert.deepEqual(['₹2,50,000', '250000', '2.5 L', '2.5lakh', '1 cr', '50k', '', 'abc', '0', '-5', '1.2.3'].map(parseMoney), [250000, 250000, 250000, 250000, 10000000, 50000, null, null, null, null, null]);
});
