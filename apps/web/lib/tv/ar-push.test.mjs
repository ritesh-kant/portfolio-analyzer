// Run: node --experimental-strip-types --no-warnings --test lib/tv/ar-push.test.mjs
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import { test } from 'node:test';
import webpush from 'web-push';
import { deliver, parsePrefs, parseSubscription, pushNotifier } from '../../ar-trader/push.ts';
import { DEFAULT_PREFS, dayAlert, startedAlert, testTradeAlert, tradeAlert } from '../../ar-trader/push-text.ts';

// Alerts on the phone app (apps/web/ar-trader/push.ts). Here and not in lib/phone: the trader image runs these too.

const AT = Date.UTC(2026, 11, 23, 5, 0, 0);
const trade = (o = {}) => ({
  key: 'TCS:1:long', account: 'live', day: '2026-12-23', market: 'TCS', symbol: 'TCS1!.NFO', dir: 'long', lots: 1, qty: 175, status: 'closed',
  confirmTime: 1, limit: 3000, entry: 3000, exit: 3010, stop: 2990, stopNow: 2990, target: 3020, entryTime: 1798000500, exitTime: 1798003200,
  outcome: 'target', points: 10, r: 1, pnl: 1750, warnings: [], events: [], ...o,
});
const ev = (kind, o = {}) => ({ at: AT, kind, text: '', ...o });
const keys = () => {
  const e = createECDH('prime256v1');
  return { p256dh: e.generateKeys('base64url'), auth: randomBytes(16).toString('base64url') };
};
const phone = (id, prefs = {}) => ({ _id: id, email: 'a@b.c', endpoint: `https://web.push.apple.com/${id}`, keys: keys(), site: 'https://example.com', prefs: { ...DEFAULT_PREFS, ...prefs }, createdAt: 0 });
function backend(devices) {
  const said = new Set();
  return {
    devices: async () => devices,
    vapid: async () => ({ publicKey: 'p', privateKey: 'k' }),
    remove: async (endpoint) => void devices.splice(devices.findIndex((d) => d.endpoint === endpoint), 1),
    once: async (id) => !said.has(id) && !!said.add(id),
    said,
  };
}

test('texts: a closed trade says who, how much after charges, how and when', () => {
  const a = tradeAlert(trade(), ev('exit'));
  assert.equal(a.kind, 'closed');
  assert.match(a.title, /^TCS long won \+₹1,[0-9]{3}$/);
  assert.ok(Number(a.title.replace(/\D/g, '')) < 1750, 'net, not gross');
  assert.match(a.body, /^Target hit, \d\d:\d\d to \d\d:\d\d\. After charges\.$/);
  assert.match(tradeAlert(trade({ dir: 'short', exit: 3010, pnl: -1750, outcome: 'stop' }), ev('exit')).title, /^TCS short lost −₹/);
});

test('texts: opened and breakeven share a switch; orders, cancels and trailing moves are silent', () => {
  assert.equal(tradeAlert(trade({ status: 'open' }), ev('fill')).kind, 'opened');
  assert.equal(tradeAlert(trade(), ev('stop', { price: 3000, text: 'stop → 3000.00 (breakeven)' })).kind, 'opened');
  assert.equal(tradeAlert(trade(), ev('stop', { price: 3005, text: 'stop → 3005.00 (trail)' })), null);
  for (const k of ['order', 'cancel', 'revised', 'vanished']) assert.equal(tradeAlert(trade(), ev(k)), null, k);
});

test('a crypto test trade: its text, its own switch, and phones that saved their switches before it existed', async () => {
  const a = testTradeAlert('Bitcoin', { entry: AT / 1000, exit: AT / 1000 + 3600, side: 'short', outcome: 'target', net: 595 });
  assert.deepEqual([a.kind, a.title, a.body, a.open], ['crypto', 'Bitcoin short won +₹595', 'Target hit, 10:30 to 11:30. Test trade, after charges.', 'crypto']);
  const { crypto: _, ...before } = DEFAULT_PREFS;
  assert.deepEqual(parsePrefs(before), DEFAULT_PREFS);
  const old = { ...phone('old'), prefs: before }, sent = [];
  await pushNotifier(backend([old, phone('off', { crypto: false }), phone('on')]), () => {}, async (d, p) => void sent.push([d._id, JSON.parse(p).open])).send(a);
  assert.deepEqual(sent.sort(), [['old', 'crypto'], ['on', 'crypto']]);
});

test('texts: start and day result', () => {
  assert.equal(startedAlert(12, true).body, 'Watching 12 futures on paper.');
  assert.match(startedAlert(12, false).title, /switched off/);
  assert.equal(dayAlert([trade({ status: 'cancelled', exit: null, pnl: null })]).title, 'No trades today');
  const d = dayAlert([trade(), trade({ key: 'b', exit: 2990, pnl: -1750, outcome: 'stop' })]);
  assert.match(d.title, /^Today: −₹/);
  assert.match(d.body, /^2 trades: 1 won, 1 lost/);
});

test('only a real push service, with real keys, is accepted', () => {
  const ok = (endpoint, k = keys()) => parseSubscription({ endpoint, keys: k });
  assert.ok(ok('https://web.push.apple.com/abc'));
  assert.ok(ok('https://fcm.googleapis.com/fcm/send/abc'));
  for (const bad of ['http://web.push.apple.com/a', 'https://evil.com/a', 'https://push.apple.com.evil.com/a', 'https://evilpush.apple.com.co/a', 'https://xpush.apple.com/a', 'https://web.push.apple.com:8443/a', 'https://u@web.push.apple.com/a', 'https://169.254.169.254/latest', 'nope'])
    assert.equal(ok(bad), null, bad);
  assert.equal(ok('https://web.push.apple.com/a', { p256dh: 'short', auth: 'x' }), null);
  assert.equal(parseSubscription(null), null);
  assert.deepEqual(parsePrefs({ ...DEFAULT_PREFS, extra: 1 }), DEFAULT_PREFS);
  assert.equal(parsePrefs({ closed: true }), null);
});

test('the switches decide; problems and real orders ignore them', async () => {
  const [a, b] = [phone('a'), phone('b', { closed: false, opened: true })];
  const sent = [];
  const n = pushNotifier(backend([a, b]), () => {}, async (d, p) => void sent.push([d._id, JSON.parse(p).title]));
  await n({ trade: trade(), events: [ev('fill'), ev('exit')] });
  assert.deepEqual(sent.map((x) => x[0]), ['b', 'a'], 'b hears the open, a the close, in order');
  sent.length = 0;
  await n.problem('Auto stopped', 'why', '2026-12-23');
  assert.deepEqual(sent.map((x) => x[0]).sort(), ['a', 'b']);
});

test('a problem the trader reported is not repeated by the watcher', async () => {
  const b = backend([]);
  await pushNotifier(b, () => {}, async () => {}).problem('x', 'y', '2026-12-23');
  assert.equal(await b.once('stopped:2026-12-23'), false);
});

test('a gone phone is forgotten; a passing failure is retried; nothing secret is logged and nothing throws', async () => {
  const logs = [];
  const log = (l) => logs.push(l);
  const list = [phone('gone')];
  assert.equal(await deliver(backend(list), list[0], startedAlert(1, true), log, async () => { throw Object.assign(new Error('x'), { statusCode: 410 }); }, [1]), false);
  assert.equal(list.length, 0);

  let calls = 0;
  const d = phone('SECRETPHONE');
  const flaky = async () => { if (++calls < 3) throw Object.assign(new Error(`connect ${d.endpoint}`), { code: 'ETIMEDOUT' }); };
  assert.equal(await deliver(backend([d]), d, startedAlert(1, true), log, flaky, [1, 1]), true);
  assert.equal(calls, 3);

  calls = 0;
  const refused = async () => { calls++; throw Object.assign(new Error('x'), { statusCode: 403, body: '{"reason":"BadJwtToken"}' }); };
  assert.equal(await deliver(backend([d]), d, startedAlert(1, true), log, refused, [1, 1]), false);
  assert.equal(calls, 1, 'a refusal is not repeated');

  const broken = { ...backend([]), devices: async () => { throw new Error('mongo mongodb://u:p@h'); } };
  await pushNotifier(broken, log).send(startedAlert(1, true));
  assert.ok(logs.every((l) => !/SECRETPHONE|u:p/.test(l)), logs.join('\n'));
  assert.ok(logs.some((l) => l.includes('BadJwtToken')));
});

test('web-push builds a request the push service accepts: encrypted, signed for its host', () => {
  const { publicKey, privateKey } = webpush.generateVAPIDKeys();
  const d = phone('x');
  const r = webpush.generateRequestDetails({ endpoint: d.endpoint, keys: d.keys }, '{"title":"hello"}', { vapidDetails: { subject: d.site, publicKey, privateKey }, TTL: 60, urgency: 'high' });
  assert.equal(r.headers['Content-Encoding'], 'aes128gcm');
  assert.ok(!r.body.toString('latin1').includes('hello'));
  const claims = JSON.parse(Buffer.from(r.headers.Authorization.match(/t=([^,]+)/)[1].split('.')[1], 'base64url'));
  assert.equal(claims.aud, 'https://web.push.apple.com');
  assert.ok(claims.exp - Date.now() / 1000 <= 86_400);
});
