// Run: node --experimental-strip-types --no-warnings --test lib/phone/watch.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { watchProblem } from './watch.ts';

const at = (hhmm, day = '2026-12-23') => Date.parse(`${day}T${hhmm}:00+05:30`);
const beat = (o = {}) => ({ _id: 'live:TCS', at: at('10:59'), status: 'running', detail: '', ...o });

test('silent when the trader is alive, and outside the hours it matters', () => {
  assert.equal(watchProblem([beat()], at('11:00')), null);
  assert.equal(watchProblem([], at('09:14')), null);
  assert.equal(watchProblem([], at('15:15')), null);
  assert.equal(watchProblem([], at('11:00', '2026-12-25')), null, 'a holiday');
  assert.equal(watchProblem([], at('11:00', '2026-12-26')), null, 'a Saturday');
});

test('never started: yesterday’s heartbeat and a replay’s do not count', () => {
  const p = watchProblem([beat({ at: at('15:46', '2026-12-22'), status: 'stopped' }), beat({ _id: 'replay:TCS' })], at('11:00'));
  assert.equal(p.id, 'not-started:2026-12-23');
});

test('went silent, or stopped before the end', () => {
  const p = watchProblem([beat({ at: at('10:30') })], at('11:00'));
  assert.equal(p.id, 'stopped:2026-12-23');
  assert.match(p.alert.body, /since 10:30/);
  assert.equal(watchProblem([beat({ at: at('10:55') })], at('11:00')), null, 'a restart takes minutes');
  assert.match(watchProblem([beat({ status: 'error', detail: 'token refused' })], at('11:00')).alert.body, /10:59: token refused/);
  assert.equal(watchProblem([beat({ _id: 'live', at: at('09:05'), status: 'error' }), beat()], at('11:00')), null, 'started again after a failure');
});

test('a holiday the calendar missed is not a problem', () => {
  assert.equal(watchProblem([beat({ at: at('09:25'), status: 'holiday' })], at('11:00')), null);
});

test('the middleware leaves only the watcher open, not the alerts or the trades', () => {
  const src = readFileSync(new URL('../../middleware.ts', import.meta.url), 'utf8').match(/matcher: \['(.+)'\]/)[1].replaceAll('\\\\', '\\');
  const guarded = (p) => new RegExp(`^${src}$`).test(p);
  for (const p of ['/api/phone/home', '/api/phone/push', '/api/phone/watch/x', '/api/phone/watching', '/ar-auto', '/']) assert.ok(guarded(p), p);
  for (const p of ['/api/phone/watch', '/m', '/m/sw.js', '/login']) assert.ok(!guarded(p), p);
});
