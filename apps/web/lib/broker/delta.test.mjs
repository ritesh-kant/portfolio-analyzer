// Run: npx tsx --test lib/broker/delta.test.mjs
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { beforeEach, test } from 'node:test';

const { deltaBalance, deltaConfigured, deltaSignature, placeDelta } = await import('./delta.ts');

let calls = [];
const answer = (body, status = 200) => {
  calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), ...init });
    return new Response(JSON.stringify(body), { status });
  };
};
beforeEach(() => {
  process.env.DELTA_API_KEY = 'test-key';
  process.env.DELTA_API_SECRET = 'test-secret';
  delete process.env.DELTA_TESTNET;
  delete process.env.BROKER_LIVE_ORDERS;
  delete process.env.BROKER_MAX_ORDER_INR;
  answer({ success: true, result: { id: 7 } });
});
const order = { symbol: 'BTCUSD', side: 'buy', contracts: 5, price: 50_000, stop: 49_800.26, clientId: 'ar-test-0001' };

test('every request is signed over method, time, path and body, as Delta documents', async () => {
  answer({ success: true, result: [{ asset_symbol: 'USD', balance: '100.5' }] });
  assert.deepEqual(await deltaBalance(), { inr: 100.5 * 85 });
  const [{ url, method, headers }] = calls;
  assert.equal(url, 'https://api.india.delta.exchange/v2/wallet/balances');
  assert.equal(headers.signature, createHmac('sha256', 'test-secret').update(`${method}${headers.timestamp}/v2/wallet/balances`).digest('hex'));
  assert.equal(headers.signature, deltaSignature('test-secret', 'GET', headers.timestamp, '/v2/wallet/balances'));
  assert.ok(Math.abs(Number(headers.timestamp) - Date.now() / 1000) < 3 && headers['User-Agent'] && headers['api-key'] === 'test-key');
});

test('refusals say what to do, and never carry the secret', async () => {
  answer({ success: false, error: { code: 'ip_not_whitelisted_for_api_key', context: { client_ip: '203.0.113.7' } } }, 401);
  await assert.rejects(deltaBalance, (e) => /203\.0\.113\.7/.test(e.message) && !/test-secret|test-key/.test(e.message));
  answer({ success: false, error: { code: 'invalid_api_key' } }, 401);
  await assert.rejects(deltaBalance, /DELTA_TESTNET=true/);
  answer({ error: 'SignatureExpired' }, 401);
  await assert.rejects(deltaBalance, /clock/);
  globalThis.fetch = async () => { throw new Error('offline'); };
  await assert.rejects(deltaBalance, /did not answer/);
  delete process.env.DELTA_API_SECRET;
  assert.equal(deltaConfigured(), false);
  await assert.rejects(deltaBalance, /not set/);
});

test('no order leaves while real orders are off', async () => {
  await assert.rejects(placeDelta(order), /Live orders are off/);
  assert.equal(calls.length, 0);
});

test('an order goes out with its stop at Delta, on the market’s tick', async () => {
  process.env.BROKER_LIVE_ORDERS = 'true';
  assert.deepEqual(await placeDelta({ ...order, limit: 49_999.8, target: 50_400 }), { orderId: '7' });
  const [{ url, method, body, headers }] = calls;
  assert.equal(`${method} ${url}`, 'POST https://api.india.delta.exchange/v2/orders');
  assert.deepEqual(JSON.parse(body), {
    product_symbol: 'BTCUSD', size: 5, side: 'buy', order_type: 'limit_order', limit_price: '50000', bracket_stop_trigger_method: 'last_traded_price',
    bracket_stop_loss_price: '49800.5', bracket_take_profit_price: '50400', client_order_id: 'ar-test-0001',
  });
  assert.equal(headers.signature, deltaSignature('test-secret', 'POST', headers.timestamp, '/v2/orders', '', body));
});

test('refused before sending: too big, wrong side, unknown market, broken numbers', async () => {
  process.env.BROKER_LIVE_ORDERS = 'true';
  for (const [bad, why] of [
    [{ contracts: 6 }, /over the cap of ₹25000/], // 0.006 BTC × 50,000 × ₹85 = ₹25,500
    [{ price: 1, limit: 50_000, contracts: 6 }, /over the cap/],
    [{ stop: 50_100 }, /stop is on the wrong side/],
    [{ side: 'sell' }, /stop is on the wrong side/],
    [{ target: 49_000 }, /target is on the wrong side/],
    [{ symbol: 'DOGEUSD' }, /not one of the markets/],
    [{ contracts: 0.5 }, /whole number/],
    [{ stop: Number.NaN }, /above zero/],
    [{ clientId: 'x' }, /clientId/],
  ]) await assert.rejects(placeDelta({ ...order, ...bad }), why, JSON.stringify(bad));
  assert.equal(calls.length, 0);
});

test('the demo account has its own address and needs no switch', async () => {
  process.env.DELTA_TESTNET = 'true';
  await placeDelta(order);
  assert.equal(calls[0].url, 'https://cdn-ind.testnet.deltaex.org/v2/orders');
});

// ── as one of the chart's brokers ────────────────────────────────────────────
const { delta } = await import('./delta.ts');
const { allBrokers, sessionOf } = await import('./registry.ts');
const { validateModify, validateOrder } = await import('./guards.ts');
/** Answers by "METHOD path", and notes what was sent. */
const routes = (map) => {
  calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    calls.push({ path: u.pathname, query: u.search, body: init.body && JSON.parse(init.body), method: init.method, headers: init.headers });
    const result = map[`${init.method} ${u.pathname}`];
    return new Response(JSON.stringify(result === undefined ? { success: false, error: { code: 'not_found' } } : { success: true, result }), { status: result === undefined ? 404 : 200 });
  };
};
const raw = { id: 11, product_id: 27, product_symbol: 'BTCUSD', size: 5, unfilled_size: 5, side: 'buy', order_type: 'limit_order', limit_price: '49000', state: 'open', created_at: '1798340400000000' };
const ticket = (o = {}) => ({ clientId: `ui-${Math.random().toString(36).slice(2)}-abcd`, symbol: 'BTCUSD', side: 'buy', kind: 'limit', qty: 5, price: 50_000, stopLoss: 49_800, product: 'delivery', ...o });

test('it is listed with the others and connected by its key alone', () => {
  assert.ok(allBrokers().some((b) => b.id === 'delta'));
  assert.equal(sessionOf(delta), 'live');
  assert.ok(!/test-key|test-secret/.test(sessionOf(delta)));
  delete process.env.DELTA_API_KEY;
  assert.equal(sessionOf(delta), null);
});

test('orders, stops, fills and positions read as the panel shows them', async () => {
  routes({
    'GET /v2/orders': [raw, { ...raw, id: 12, side: 'sell', order_type: 'market_order', limit_price: null, stop_order_type: 'stop_loss_order', stop_price: '48800', state: 'pending' }],
    'GET /v2/orders/history': [raw, { ...raw, id: 9, order_type: 'market_order', unfilled_size: 0, average_fill_price: '49010.5', state: 'closed' }],
    'GET /v2/positions/margined': [{ product_symbol: 'BTCUSD', size: -5, entry_price: '49000', mark_price: '48900', unrealized_pnl: '0.5' }, { product_symbol: 'ETHUSD', size: 0, entry_price: '0' }],
  });
  const api = delta.connect('live');
  const orders = await api.orders();
  assert.deepEqual(orders.map((o) => [o.id, o.kind, o.price, o.status, o.rawStatus, o.filledQty]), [
    ['11', 'limit', 49000, 'open', 'open', 0], ['12', 'stop', 48800, 'open', 'stop loss, waiting', 0], ['9', 'market', 49000, 'complete', 'filled', 5],
  ]);
  assert.equal(orders[0].time, 1798340400);
  assert.deepEqual(await api.positions(), [{ symbol: 'BTCUSD', product: 'delivery', qty: -5, avg: 49000, ltp: 48900, pnl: 42.5 }]);
  const listed = calls.find((c) => c.path === '/v2/orders');
  assert.equal(listed.headers.signature, deltaSignature('test-secret', 'GET', listed.headers.timestamp, '/v2/orders', listed.query)); // the query is signed too
});

test('the ticket: a stop loss is required, and the cap counts the contract’s real value', async () => {
  assert.throws(() => validateOrder(ticket(), delta.futures), /Live orders are off/);
  process.env.BROKER_LIVE_ORDERS = 'true';
  assert.throws(() => validateOrder(ticket({ stopLoss: undefined }), delta.futures), /stop loss required/);
  assert.throws(() => validateOrder(ticket({ qty: 6 }), delta.futures), /₹25500 is over the cap/);
  assert.throws(() => validateOrder(ticket({ symbol: 'SOLUSD' }), delta.futures), /not one of the markets/);
  assert.throws(() => validateOrder(ticket({ symbol: 'INFY', qty: 1, price: 100 })), /no attached stop loss/); // an NSE broker must not drop it silently
  routes({ 'POST /v2/orders': { id: 77 } });
  assert.deepEqual(await delta.connect('live').place(validateOrder(ticket(), delta.futures)), { orderId: '77' });
  assert.deepEqual([calls[0].body.size, calls[0].body.limit_price, calls[0].body.bracket_stop_loss_price], [5, '50000', '49800']);
});

test('closing is reduce-only at the market and never capped', async () => {
  process.env.BROKER_LIVE_ORDERS = 'true';
  routes({ 'POST /v2/orders': { id: 78 } });
  await delta.connect('live').place(validateOrder(ticket({ kind: 'market', side: 'sell', qty: 900, price: undefined, stopLoss: undefined, closeOnly: true }), delta.futures));
  const { client_order_id: _, ...body } = calls[0].body;
  assert.deepEqual(body, { product_symbol: 'BTCUSD', size: 900, side: 'sell', order_type: 'market_order', reduce_only: true });
});

test('changing and cancelling use the order at Delta, and a bigger entry stays capped', async () => {
  process.env.BROKER_LIVE_ORDERS = 'true';
  const api = delta.connect('live');
  routes({ 'GET /v2/orders/1234': { ...raw, id: 1234 }, 'PUT /v2/orders': {}, 'DELETE /v2/orders': {} });
  const m = { orderId: '1234', kind: 'limit', qty: 5, price: 49_100.3 };
  await api.modify(validateModify(m, delta.futures));
  assert.deepEqual(calls[1].body, { id: 1234, product_id: 27, limit_price: '49100.5' });
  await assert.rejects(api.modify(validateModify({ ...m, qty: 50 }, delta.futures)), /over the cap/);
  await assert.rejects(api.modify(validateModify({ ...m, kind: 'stop', trigger: 49_000 }, delta.futures)), /not its type/);
  await api.cancel('1234');
  assert.deepEqual([calls.at(-1).method, calls.at(-1).body], ['DELETE', { id: 1234, product_id: 27 }]);
  // an entry with a bracket is still an entry; its waiting stop may always move
  routes({ 'GET /v2/orders/1234': { ...raw, id: 1234, bracket_order: true }, 'PUT /v2/orders': {} });
  await assert.rejects(api.modify({ ...m, qty: 50 }), /over the cap/);
  routes({ 'GET /v2/orders/1234': { ...raw, id: 1234, size: 50, bracket_order: true, stop_order_type: 'stop_loss_order', stop_price: '48000', state: 'pending' }, 'PUT /v2/orders': {} });
  await api.modify({ orderId: '1234', kind: 'stop', qty: 50, trigger: 48_500 });
  assert.deepEqual(calls[1].body, { id: 1234, product_id: 27, stop_price: '48500' });
});

test('the demo account trades without the real-money switch', () => {
  process.env.DELTA_TESTNET = 'true';
  assert.equal(sessionOf(delta), 'demo');
  assert.ok(validateOrder(ticket(), delta.futures));
  assert.throws(() => validateOrder(ticket({ symbol: 'INFY', stopLoss: undefined, qty: 1, price: 100 })), /Live orders are off/); // only Delta's
});
