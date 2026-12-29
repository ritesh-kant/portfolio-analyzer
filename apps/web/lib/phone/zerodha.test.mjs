// Run: node --experimental-strip-types --no-warnings --test lib/phone/zerodha.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { loginExpiry } from '../../ar-trader/broker/store.ts';
import { LOGIN_TITLE, buildZerodha, loginReminder, requestToken } from './zerodha.ts';

const at = (hhmm, day = '2026-12-28') => Date.parse(`${day}T${hhmm}:00+05:30`);
const build = (o = {}) => buildZerodha({ configured: true, check: null, expiry: loginExpiry(at('10:00')), mode: 'off', remind: false, nowMs: at('10:00'), ...o });
const T = 'a'.repeat(32);

test('the screen: not set up, not logged in, logged in until 6:00 tomorrow', () => {
  assert.equal(build({ configured: false, check: { account: 'AB1234' } }).state, 'setup');
  assert.equal(build().state, 'out');
  const z = build({ check: { account: 'AB1234' } });
  assert.deepEqual([z.state, z.account, z.until], ['in', 'AB1234', at('06:00', '2026-12-29')]);
});

test('a login Zerodha ended counts as none; no answer from Zerodha does not', () => {
  assert.equal(build({ check: { problem: 'ended' } }).state, 'out');
  assert.equal(build({ check: { problem: 'unreadable' } }).state, 'out');
  assert.equal(build({ check: { problem: 'silent' } }).state, 'in');
});

test('only the live mode counts as real orders', () => {
  assert.deepEqual(['off', 'shadow', 'live'].map((mode) => build({ mode }).real), [false, false, true]);
});

test('the reminder: trading days, 8:40 to 9:15, one id a day', () => {
  assert.equal(loginReminder(at('08:45')).id, 'login:2026-12-28');
  for (const t of ['08:39', '09:15', '11:00']) assert.equal(loginReminder(at(t)), null, t);
  assert.equal(loginReminder(at('08:45', '2026-12-25')), null, 'a holiday');
  assert.equal(loginReminder(at('08:45', '2026-12-27')), null, 'a Sunday');
});

test('the service worker knows the reminder by its title', () => {
  assert.ok(readFileSync(new URL('../../public/m/sw.js', import.meta.url), 'utf8').includes(`=== '${LOGIN_TITLE}'`));
});

test('the code from Zerodha: only a success we asked for', () => {
  const q = (o) => new URLSearchParams({ status: 'success', state: 's1', request_token: T, ...o });
  assert.equal(requestToken(q(), 's1'), T);
  assert.equal(requestToken(q(), undefined), null, 'no login started here');
  assert.equal(requestToken(q(), 's2'), null, 'someone else’s login');
  assert.equal(requestToken(q({ status: 'error' }), 's1'), null);
  assert.equal(requestToken(q({ request_token: '../x' }), 's1'), null);
});
