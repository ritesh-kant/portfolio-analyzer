// Run: npx tsx --test lib/broker/dhan.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.DHAN_CLIENT_ID = '1000000001';
process.env.DHAN_API_KEY = 'dkey';
process.env.DHAN_API_SECRET = 'dsecret';

const { dhan } = await import('./dhan.ts');
const { parseMaster } = await import('./dhan-instruments.ts');

// Header and rows as served by https://api.dhan.co/v2/instrument/NSE_EQ (trailing columns trimmed).
const CSV = [
  'EXCH_ID,SEGMENT,SECURITY_ID,ISIN,INSTRUMENT,UNDERLYING_SECURITY_ID,UNDERLYING_SYMBOL,SYMBOL_NAME,DISPLAY_NAME,INSTRUMENT_TYPE,SERIES,LOT_SIZE',
  'NSE,E,25510,INE775A08105,EQUITY,,MOTHERSON,SAMVARDHANA MOTHERSON INT,SMIL-6.5%-20092027-NCD,DEB,D1,1.0',
  'NSE,E,4204,INE775A01035,EQUITY,,MOTHERSON,SAMVRDHNA MTHRSN INTL LTD,Samvardhana Motherson International,ES,EQ,1.0',
  'NSE,E,2885,INE002A01018,EQUITY,,RELIANCE,RELIANCE INDUSTRIES LTD,Reliance Industries,ES,EQ,1.0',
  'NSE,E,2031,INE101A01026,EQUITY,,M&M,MAHINDRA & MAHINDRA LTD,Mahindra & Mahindra,ES,EQ,1.0',
  '',
].join('\n');

function mockFetch(handler) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const { status = 200, body, text } = handler(String(url), init);
    const payload = text ?? JSON.stringify(body);
    return new Response(payload, { status, headers: { 'Content-Type': 'application/json' } });
  };
  return calls;
}

test('instrument master keeps equity shares only, so an NCD cannot shadow the stock', () => {
  const m = parseMaster(CSV);
  assert.equal(m.get('MOTHERSON'), '4204');
  assert.equal(m.get('RELIANCE'), '2885');
  assert.equal(m.get('M&M'), '2031');
  assert.equal(m.size, 3);
});

test('Dhan places a stop order by security id with its token header', async () => {
  const calls = mockFetch((url) =>
    url.includes('/instrument/') ? { text: CSV } : { body: { orderId: '112111182198', orderStatus: 'PENDING' } },
  );
  const res = await dhan.connect('tok').place({
    clientId: 'ui-abc.def/1234567890123456789012345',
    symbol: 'RELIANCE',
    side: 'sell',
    kind: 'stop',
    qty: 4,
    trigger: 1290.5,
    product: 'intraday',
  });
  assert.deepEqual(res, { orderId: '112111182198' });
  const { url, init } = calls.at(-1);
  assert.equal(url, 'https://api.dhan.co/v2/orders');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['access-token'], 'tok');
  const b = JSON.parse(init.body);
  assert.equal(b.dhanClientId, '1000000001');
  assert.equal(b.securityId, '2885');
  assert.equal(b.exchangeSegment, 'NSE_EQ');
  assert.equal(b.transactionType, 'SELL');
  assert.equal(b.orderType, 'STOP_LOSS_MARKET');
  assert.equal(b.productType, 'INTRADAY');
  assert.equal(b.triggerPrice, 1290.5);
  assert.equal(b.price, 0);
  assert.match(b.correlationId, /^[A-Za-z0-9_-]{1,30}$/);
});

test('Dhan refuses a symbol missing from the master', async () => {
  mockFetch(() => ({ text: CSV }));
  await assert.rejects(
    dhan.connect('tok').place({ clientId: 'ui-12345678', symbol: 'NOPE', side: 'buy', kind: 'market', qty: 1, product: 'delivery' }),
    /no NSE equity instrument/,
  );
});

test('Dhan maps orders and positions, NSE equity only', async () => {
  mockFetch((url) =>
    url.endsWith('/orders')
      ? { body: [
          { orderId: '1', exchangeSegment: 'NSE_EQ', tradingSymbol: 'TCS', transactionType: 'BUY', orderType: 'LIMIT',
            productType: 'CNC', quantity: 3, filledQty: 3, price: 3500, averageTradedPrice: 3499.5, orderStatus: 'TRADED',
            createTime: '2026-12-04 10:15:00' },
          { orderId: '2', exchangeSegment: 'NSE_EQ', tradingSymbol: 'INFY', transactionType: 'SELL', orderType: 'STOP_LOSS_MARKET',
            productType: 'INTRADAY', quantity: 1, filledQty: 0, price: 0, orderStatus: 'REJECTED',
            omsErrorDescription: 'Insufficient margin', createTime: '2026-12-04 10:16:00' },
          { orderId: '3', exchangeSegment: 'NSE_FNO', tradingSymbol: 'NIFTY-Dec2026-FUT', transactionType: 'BUY',
            orderType: 'MARKET', productType: 'INTRADAY', quantity: 75, price: 0, orderStatus: 'PENDING' },
        ] }
      : { body: [
          { exchangeSegment: 'NSE_EQ', tradingSymbol: 'TCS', productType: 'INTRADAY', netQty: -2, buyAvg: 0, sellAvg: 100,
            realizedProfit: 5, unrealizedProfit: 4 },
          { exchangeSegment: 'NSE_EQ', tradingSymbol: 'FLAT', productType: 'INTRADAY', netQty: 0, buyAvg: 1, sellAvg: 1,
            realizedProfit: 3, unrealizedProfit: 0 },
        ] },
  );
  const api = dhan.connect('tok');
  const orders = await api.orders();
  assert.equal(orders.length, 2);
  assert.deepEqual([orders[0].status, orders[0].product, orders[0].avgPrice], ['complete', 'delivery', 3499.5]);
  assert.equal(orders[0].time, Date.parse('2026-12-04T10:15:00+05:30') / 1000);
  assert.deepEqual([orders[1].kind, orders[1].status, orders[1].message], ['stop', 'rejected', 'Insufficient margin']);
  const pos = await api.positions();
  assert.equal(pos.length, 1);
  // short 2 @ 100 with +4 open P&L → LTP 98
  assert.deepEqual([pos[0].qty, pos[0].avg, pos[0].ltp, pos[0].pnl], [-2, 100, 98, 9]);
});

test('Dhan turns DH-901 into a re-login and surfaces other errors', async () => {
  mockFetch(() => ({ status: 401, body: { errorType: 'Invalid_Authentication', errorCode: 'DH-901', errorMessage: 'Client ID or user generated access token is invalid or expired.' } }));
  await assert.rejects(dhan.connect('t').orders(), (e) => e.status === 401);
  mockFetch(() => ({ status: 400, body: { errorType: 'Order_Error', errorCode: 'DH-906', errorMessage: 'Static IP not whitelisted' } }));
  await assert.rejects(dhan.connect('t').cancel('42'), (e) => e.status === 502 && /Static IP.*DH-906/.test(e.message));
});

test('Dhan cancel accepts an empty 202', async () => {
  const calls = mockFetch(() => ({ status: 202, text: '' }));
  await dhan.connect('t').cancel('112111182198');
  assert.equal(calls[0].url, 'https://api.dhan.co/v2/orders/112111182198');
  assert.equal(calls[0].init.method, 'DELETE');
});

test('Dhan login: consent → browser URL; tokenId → token, pinned to DHAN_CLIENT_ID', async () => {
  const calls = mockFetch((url) =>
    url.includes('generate-consent')
      ? { body: { consentAppId: 'c-1', consentAppStatus: 'GENERATED', status: 'success' } }
      : { body: { dhanClientId: '1000000001', accessToken: 'jwt', expiryTime: '2026-12-06T09:00:00.000' } },
  );
  assert.equal(dhan.redirectHasState, false);
  assert.equal(await dhan.loginUrl('ignored'), 'https://auth.dhan.co/login/consentApp-login?consentAppId=c-1');
  assert.equal(calls[0].url, 'https://auth.dhan.co/app/generate-consent?client_id=1000000001');
  assert.equal(calls[0].init.method, 'POST');
  assert.deepEqual([calls[0].init.headers.app_id, calls[0].init.headers.app_secret], ['dkey', 'dsecret']);
  assert.equal(await dhan.exchange(new URLSearchParams({ tokenId: 't-9' })), 'jwt');
  assert.equal(calls[1].url, 'https://auth.dhan.co/app/consumeApp-consent?tokenId=t-9');
  await assert.rejects(dhan.exchange(new URLSearchParams({})), /no tokenId/);
  mockFetch(() => ({ body: { dhanClientId: '9999999999', accessToken: 'other' } }));
  await assert.rejects(dhan.exchange(new URLSearchParams({ tokenId: 't-9' })), (e) => e.status === 403);
});

test('Dhan modifies with PUT /orders/{id} and the full new shape', async () => {
  const calls = mockFetch(() => ({ body: { orderId: '112111182198', orderStatus: 'TRANSIT' } }));
  await dhan.connect('tok').modify({ orderId: '112111182198', kind: 'limit', qty: 2, price: 12.9 });
  assert.equal(calls[0].url, 'https://api.dhan.co/v2/orders/112111182198');
  assert.equal(calls[0].init.method, 'PUT');
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    dhanClientId: '1000000001', orderId: '112111182198', orderType: 'LIMIT', quantity: 2, price: 12.9,
    disclosedQuantity: 0, triggerPrice: 0, validity: 'DAY',
  });
});
