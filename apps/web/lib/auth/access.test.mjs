// Run: node --experimental-strip-types --no-warnings --test lib/auth/access.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { authDisabled, isAllowedEmail, isCrossSiteWrite, maySignIn } from './access.ts';

const LIST = 'Owner@Example.com, second@example.com';

test('only listed addresses are allowed, whatever the case or spacing', () => {
  assert.equal(isAllowedEmail('owner@example.com', LIST), true);
  assert.equal(isAllowedEmail('SECOND@example.com', LIST), true);
  assert.equal(isAllowedEmail('other@example.com', LIST), false);
  assert.equal(isAllowedEmail('owner@example.com.evil.com', LIST), false);
  assert.equal(isAllowedEmail(undefined, LIST), false);
});

test('an empty list lets nobody in', () => {
  for (const raw of ['', ' , ']) {
    assert.equal(isAllowedEmail('owner@example.com', raw), false);
    assert.equal(isAllowedEmail('', raw), false);
  }
});

test('sign-in needs Google, a verified address and the list', () => {
  const ok = { email: 'owner@example.com', email_verified: true };
  assert.equal(maySignIn('google', ok, LIST), true);
  assert.equal(maySignIn('github', ok, LIST), false);
  assert.equal(maySignIn('google', { ...ok, email_verified: false }, LIST), false);
  assert.equal(maySignIn('google', { email: ok.email }, LIST), false);
  assert.equal(maySignIn('google', { ...ok, email: 'other@example.com' }, LIST), false);
  assert.equal(maySignIn('google', undefined, LIST), false);
});

test('DISABLE_AUTH works in next dev only', () => {
  assert.equal(authDisabled('true', 'development'), true);
  assert.equal(authDisabled('true', 'production'), false);
  assert.equal(authDisabled('true', ''), false);
  assert.equal(authDisabled('false', 'development'), false);
});

test('writes sent by another website are refused', () => {
  const h = (o) => new Headers({ host: 'raptguru.in', ...o });
  assert.equal(isCrossSiteWrite('POST', h({ origin: 'https://raptguru.in' })), false);
  assert.equal(isCrossSiteWrite('POST', h({ origin: 'https://evil.com' })), true);
  assert.equal(isCrossSiteWrite('DELETE', h({ origin: 'null' })), true);
  assert.equal(isCrossSiteWrite('POST', h({ 'sec-fetch-site': 'cross-site' })), true);
  assert.equal(isCrossSiteWrite('POST', h({})), false); // curl, node scripts
  assert.equal(isCrossSiteWrite('GET', h({ origin: 'https://evil.com' })), false);
});
