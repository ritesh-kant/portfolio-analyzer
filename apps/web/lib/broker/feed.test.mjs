// Run: npx tsx --test lib/broker/feed.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.DHAN_CLIENT_ID = '1000000001';
process.env.KITE_API_KEY = 'kkey';

const { socketFeed, subscribeOrders } = await import('./feed.ts');
const { dhan } = await import('./dhan.ts');
const { kite } = await import('./kite.ts');

/** A stand-in for the global WebSocket that records sends and lets the test drive events. */
class FakeSocket {
  static all = [];
  constructor(url) {
    this.url = url;
    this.sent = [];
    this.closed = false;
    FakeSocket.all.push(this);
  }
  send(m) {
    this.sent.push(m);
  }
  close() {
    this.closed = true;
  }
  open() {
    this.onopen?.();
  }
  msg(data) {
    this.onmessage?.({ data });
  }
  drop(code = 1006) {
    this.onclose?.({ code, reason: '' });
  }
}
globalThis.WebSocket = FakeSocket;
const tick = () => new Promise((r) => setTimeout(r, 0));

test('Dhan feed logs in on open and signals only order alerts', async () => {
  FakeSocket.all = [];
  const seen = { updates: 0, states: [] };
  const close = dhan.orderFeed('jwt', { onUpdate: () => seen.updates++, onState: (s) => seen.states.push(s) });
  await tick();
  const ws = FakeSocket.all[0];
  assert.equal(ws.url, 'wss://api-order-update.dhan.co');
  ws.open();
  assert.deepEqual(JSON.parse(ws.sent[0]), { LoginReq: { MsgCode: 42, ClientId: '1000000001', Token: 'jwt' }, UserType: 'SELF' });
  ws.msg(JSON.stringify({ Type: 'order_alert', Data: { OrderNo: '1', Status: 'Traded' } }));
  ws.msg(JSON.stringify({ Type: 'something_else' }));
  ws.msg('not json');
  assert.equal(seen.updates, 1);
  assert.deepEqual(seen.states, ['live']);
  close();
  assert.ok(ws.closed);
});

test('Kite feed ignores binary heartbeats and ticks, reacts to text order postbacks', async () => {
  FakeSocket.all = [];
  let updates = 0;
  const close = kite.orderFeed('acc', { onUpdate: () => updates++, onState: () => {} });
  await tick();
  const ws = FakeSocket.all[0];
  assert.equal(ws.url, 'wss://ws.kite.trade?api_key=kkey&access_token=acc');
  ws.msg(new ArrayBuffer(1));
  ws.msg(new Uint8Array([0, 1, 2, 3, 4, 5]).buffer);
  ws.msg(JSON.stringify({ type: 'message', data: 'hello' }));
  ws.msg(JSON.stringify({ type: 'order', data: { order_id: '1', status: 'COMPLETE' } }));
  assert.equal(updates, 1);
  close();
});

test('a dropped feed reports down and reconnects', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  FakeSocket.all = [];
  const states = [];
  const close = socketFeed({ url: () => 'wss://x', isOrderUpdate: () => true }, { onUpdate() {}, onState: (s) => states.push(s) });
  await Promise.resolve();
  await Promise.resolve();
  FakeSocket.all[0].open();
  FakeSocket.all[0].drop();
  assert.deepEqual(states, ['live', 'down']);
  t.mock.timers.tick(1000);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(FakeSocket.all.length, 2);
  close();
  FakeSocket.all[1].drop();
  t.mock.timers.tick(60_000);
  assert.equal(FakeSocket.all.length, 2, 'no reconnect after close');
});

test('one broker socket is shared by every listener and closed with the last', async () => {
  FakeSocket.all = [];
  const a = { n: 0, update() { this.n++; }, state() {} };
  const b = { n: 0, update() { this.n++; }, state() {} };
  const offA = subscribeOrders(dhan, 'jwt2', a);
  const offB = subscribeOrders(dhan, 'jwt2', b);
  await tick();
  assert.equal(FakeSocket.all.length, 1);
  FakeSocket.all[0].msg(JSON.stringify({ Type: 'order_alert' }));
  assert.deepEqual([a.n, b.n], [1, 1]);
  offA();
  assert.equal(FakeSocket.all[0].closed, false);
  offB();
  assert.equal(FakeSocket.all[0].closed, true);
});

test('a socket that opens and is dropped at once keeps backing off (dead token), a stable one resets', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  FakeSocket.all = [];
  const close = socketFeed({ url: () => 'wss://x', isOrderUpdate: () => false }, { onUpdate() {}, onState() {} });
  const flush = async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); };
  await flush();
  const waits = [];
  for (let i = 0; i < 4; i++) {
    const ws = FakeSocket.all.at(-1);
    ws.open();
    ws.drop();
    const before = FakeSocket.all.length;
    let waited = 0;
    while (FakeSocket.all.length === before) {
      t.mock.timers.tick(250);
      waited += 250;
      await flush();
    }
    waits.push(waited);
  }
  assert.deepEqual(waits, [1000, 2000, 4000, 8000]);
  const ws = FakeSocket.all.at(-1);
  ws.open();
  t.mock.timers.tick(10_000);
  ws.drop();
  const before = FakeSocket.all.length;
  t.mock.timers.tick(1000);
  await flush();
  assert.equal(FakeSocket.all.length, before + 1, 'back to a 1 s retry after a stable connection');
  close();
});
