import assert from 'node:assert/strict';
import { stat } from 'node:fs';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { alertText, alertable, telegramFromEnv, telegramNotifier, telegramPost } from '../../ar-trader/telegram.ts';

// Telegram alerts of the AR auto trader (apps/web/ar-trader/telegram.ts).

const AT = Date.UTC(2026, 10, 30, 4, 25, 0); // 09:55 IST
const trade = (over = {}) => ({
  key: 'M&M:1796012700:long', account: 'live', day: '2026-11-30', market: 'M&M', symbol: 'M&M1!.NFO', instrumentKey: 'NSE_FO|1',
  tag: 'AR', dir: 'long', lots: 1, qty: 650, status: 'open', confirmTime: 1796012700, entryRule: 'mid', limit: 865.5,
  orderUntil: null, entryTime: 1796013000, entry: 865.5, stop: 862.0, stopNow: 862.0, target: 872.5, stopMoves: [],
  exitTime: null, exit: null, outcome: null, points: null, r: null, pnl: null, warnings: [], flow: null, checklist: null,
  settings: {}, gamma: null, liveFillAt: null, liveExitAt: null, events: [], cancelReason: null, updatedAt: AT, ...over,
});

test('telegram: only a closed trade is alerted; orders, fills, breakeven moves and cancels only when verbose', () => {
  assert.ok(alertable({ at: AT, kind: 'exit', text: '' }));
  for (const e of [
    { kind: 'order', text: '' },
    { kind: 'fill', text: '' },
    { kind: 'cancel', text: '' },
    { kind: 'vanished', text: '' },
    { kind: 'stop', text: 'stop → 865.50 (breakeven)' },
  ]) {
    assert.ok(!alertable({ at: AT, ...e }), `${e.kind} is quiet by default`);
  }
  assert.ok(alertable({ at: AT, kind: 'order', text: '' }, true));
  assert.ok(alertable({ at: AT, kind: 'fill', text: '' }, true));
  assert.ok(alertable({ at: AT, kind: 'cancel', text: '' }, true));
  assert.ok(alertable({ at: AT, kind: 'stop', text: 'stop → 865.50 (breakeven)' }, true));
  assert.ok(!alertable({ at: AT, kind: 'stop', text: 'stop → 866.10 (trail)' }, true));
  assert.ok(!alertable({ at: AT, kind: 'vanished', text: '' }, true));
  assert.ok(!alertable({ at: AT, kind: 'revised', text: 'exit revised' }, true));
});

test('telegram: order, fill and exit messages carry the plan and P&L, with HTML escaped', () => {
  const order = alertText(trade({ status: 'working', entry: null }), { at: AT, kind: 'order', price: 865.5, text: '' }, 'live', true);
  assert.match(order, /AR ORDER LONG M&amp;M/);
  assert.match(order, /Limit <b>865\.50<\/b>/);
  assert.match(order, /Stop 862\.00 · Target 872\.50 \(2\.0R\)/);
  assert.match(order, /09:55:00 IST · paper/);
  assert.ok(!order.includes('M&M'), 'raw & would make Telegram reject the message');

  const fill = alertText(trade(), { at: AT, kind: 'fill', price: 865.5, text: '' }, 'live', true);
  assert.equal(alertText(trade(), { at: AT, kind: 'fill', price: 865.5, text: '' }), null);
  assert.match(fill, /🟢 <b>AR FILLED LONG/);

  const exit = alertText(trade({ status: 'closed', exit: 872.5, outcome: 'target', points: 7, r: 2, pnl: 4550 }), { at: AT, kind: 'exit', price: 872.5, text: '' });
  assert.match(exit, /✅ <b>WON \+₹/);
  assert.match(exit, /LONG M&amp;M · after charges/);
  assert.match(exit, /target hit · \+2\.00R · \+7\.00 pts/);
  assert.match(exit, /Gross \+₹4,550 · charges ₹/);

  const loss = alertText(trade({ status: 'closed', exit: 862, outcome: 'stop', points: -3.5, r: -1, pnl: -2275 }), { at: AT, kind: 'exit', text: '' });
  assert.match(loss, /❌ <b>LOST -₹/);
  assert.match(loss, /stopped out · -1\.00R/);
  assert.equal(alertText(trade(), { at: AT, kind: 'stop', text: 'stop → 866 (trail)' }, 'live', true), null);
});

test('telegram: config from env, and the notifier sends in order and never logs the token', async () => {
  assert.equal(telegramFromEnv({}), null);
  assert.equal(telegramFromEnv({ TELEGRAM_BOT_TOKEN: 'x' }), null);
  assert.deepEqual(telegramFromEnv({ TELEGRAM_BOT_TOKEN: ' T ', TELEGRAM_CHAT_ID: '42' }), { token: 'T', chatId: '42' });

  const sent = [];
  const logs = [];
  const ok = async (url, init) => {
    sent.push({ url, body: JSON.parse(init.body) });
    return new Response('{}', { status: 200 });
  };
  const closed = trade({ status: 'closed', exit: 872.5, outcome: 'target', points: 7, r: 2, pnl: 4550 });
  const notify = telegramNotifier({ token: 'SECRET123', chatId: '42' }, (l) => logs.push(l), ok);
  await notify({
    trade: closed,
    events: [
      { at: AT, kind: 'fill', price: 865.5, text: '' },
      { at: AT, kind: 'stop', price: 866, text: 'stop → 866.00 (trail)' },
      { at: AT, kind: 'exit', price: 872.5, text: '' },
    ],
  });
  assert.equal(sent.length, 1, 'only the exit is sent: not the fill, not the trail move');
  assert.match(sent[0].body.text, /WON/);
  assert.equal(sent[0].body.chat_id, '42');
  assert.equal(sent[0].body.parse_mode, 'HTML');

  const bad = async () => new Response(JSON.stringify({ description: 'Bad Request: chat not found' }), { status: 400 });
  const down = async () => {
    throw new TypeError('fetch failed for https://api.telegram.org/botSECRET123/sendMessage');
  };
  await telegramNotifier({ token: 'SECRET123', chatId: '42' }, (l) => logs.push(l), bad)({ trade: closed, events: [{ at: AT, kind: 'exit', text: '' }] });
  let calls = 0;
  const downOnce = async (url, init) => {
    if (calls++ === 0) return down();
    return ok(url, init);
  };
  await telegramNotifier({ token: 'SECRET123', chatId: '42' }, (l) => logs.push(l), downOnce, [1, 1])({ trade: closed, events: [{ at: AT, kind: 'exit', text: '' }] });
  assert.equal(calls, 2, 'a network error is tried again');
  assert.equal(sent.length, 2, 'and the retry is sent');
  await telegramNotifier({ token: 'SECRET123', chatId: '42' }, (l) => logs.push(l), down, [1, 1])({ trade: closed, events: [{ at: AT, kind: 'exit', text: '' }] });
  assert.deepEqual(logs, [
    'telegram: HTTP 400 Bad Request: chat not found',
    'telegram: TypeError fetch failed for https://api.telegram.org/bot<token>/sendMessage; retrying',
    'telegram: sent on try 2',
    'telegram: TypeError fetch failed for https://api.telegram.org/bot<token>/sendMessage; retrying',
    'telegram: TypeError fetch failed for https://api.telegram.org/bot<token>/sendMessage; retrying',
    'telegram: TypeError fetch failed for https://api.telegram.org/bot<token>/sendMessage; message lost after 3 tries',
  ]);
  assert.ok(logs.every((l) => !l.includes('SECRET123')));
});

test('telegram: a pause while connecting does not lose the message when there is no IPv6', async () => {
  const got = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      got.push(JSON.parse(body));
      res.writeHead(400, { 'Content-Type': 'application/json' }).end('{"description":"no ₹"}');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  // as on AWS: IPv4 first, then an IPv6 address that cannot be reached; the process stalls right after the connect
  // starts. The answer comes from file I/O, as a real lookup's does: from there Node looks at its timers first.
  const lookup = (_host, _opts, cb) =>
    stat('.', () => {
      cb(null, [{ address: '127.0.0.1', family: 4 }, { address: '2001:db8::1', family: 6 }]);
      const until = Date.now() + 400;
      while (Date.now() < until);
    });
  const post = (more) =>
    telegramPost(`http://telegram.test:${server.address().port}/x`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"text":"₹1 ✅"}', signal: AbortSignal.timeout(2000),
    }, { lookup, ...more });
  try {
    await assert.rejects(post({ autoSelectFamilyAttemptTimeout: 250 }), "Node's own limit loses it");
    const res = await post();
    assert.equal(res.ok, false);
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { description: 'no ₹' });
    assert.deepEqual(got, [{ text: '₹1 ✅' }]);
  } finally {
    server.close();
  }
});
