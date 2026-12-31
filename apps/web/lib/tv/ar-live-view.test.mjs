import assert from 'node:assert/strict';
import { test } from 'node:test';
import { levelWords, mainDay, marketClock, shownDay, trackOf, watchOf } from './ar-live-view.ts';

const ist = (s) => Date.parse(`${s}+05:30`);
const weekday = (d) => new Date(`${d}T12:00:00Z`).getUTCDay() % 6 !== 0;
const ok = { state: 'warn', kind: 'volume', text: 'session level short; 4h down' };
const wait = { state: 'wait', text: 'waiting for price to reach the zone' };
const reached = { state: 'pass', text: 'price reached PDL 1078.00 (previous session) from below (short if buyers fail there) · value migration: sideways, POC 1089.96' };
const hb = (checklist, more = {}) => ({ checklist, openTrades: 0, working: 0, lastPrice: 1000, ...more });

// the texts are what the trader wrote on 2026-12-31
test('at its level: the direction and the level come from the location step', () => {
  const w = watchOf('SBIN', hb({ environment: ok, location: reached, path: { state: 'warn', text: 'not checked' }, confirmation: { state: 'wait', text: 'in the zone; no net buying' } }));
  assert.deepEqual([w.state, w.dir, w.level, w.awayPct, w.detail], ['level', 'short', '1078.00', null, 'in the zone; no net buying']);
});

test('price not there yet: how far away, in percent', () => {
  const w = watchOf('ICICIBANK', hb({ environment: ok, location: { state: 'wait', text: 'gamma level C2·Ab1·COI·AbOI 1660.56 (stacked strike): short if buyers fail there, 25.00 away (band 1659.30–1661.81)' }, confirmation: wait }));
  assert.deepEqual([w.state, w.dir, w.level, w.awayPct], ['away', 'short', '1660.56', 2.5]);
});

test('a Fib zone has a range for a level', () => {
  const w = watchOf('TCS', hb({ environment: ok, location: { state: 'wait', text: 'discount zone 2511.10–2514.40 (long), 12.00 away · swing 2500.00 (12-17 09:15) → 2520.00' }, confirmation: wait }));
  assert.deepEqual([w.state, w.dir, w.level], ['away', 'long', '2511.10–2514.40']);
});

test('a level with a number in its name keeps its price', () => {
  assert.equal(watchOf('HDFCBANK', hb({ environment: ok, location: { state: 'pass', text: 'price reached pLVN 1 844.30 (previous session) from below (short if buyers fail there)' } })).level, '844.30');
});

test('a failed environment blocks, whatever the location says', () => {
  for (const [kind, why] of [['trend', 'Against the trend'], ['choppy', 'Choppy'], ['sideways', 'Sideways'], [undefined, 'Market conditions']]) {
    const w = watchOf('NIFTY', hb({ environment: { state: 'fail', kind, text: 'x: no trade' }, location: reached }));
    assert.deepEqual([w.state, w.why, w.detail], ['blocked', why, 'x: no trade']);
  }
});

test('a failed path blocks only once price is at the level', () => {
  const path = { state: 'fail', text: 'no level beyond' };
  assert.equal(watchOf('A', hb({ environment: ok, location: reached, path })).state, 'blocked');
  assert.equal(watchOf('A', hb({ environment: ok, location: wait, path })).state, 'away');
});

test('an open trade or a resting order comes before the checklist; no checklist is said as such', () => {
  const blocked = { environment: { state: 'fail', kind: 'choppy', text: '' }, location: reached };
  assert.equal(watchOf('A', hb(blocked, { openTrades: 1 })).state, 'trade');
  assert.equal(watchOf('A', hb(blocked, { working: 1 })).state, 'order');
  assert.equal(watchOf('A', hb(null)).state, 'none');
});

test('level names in plain words', () => {
  assert.equal(levelWords('C1 924.43 (call wall, also Ab1·COI·nCOI)'), 'Call wall 924.43');
  assert.equal(levelWords('C3·Ab1·COI 2511.38 (stacked strike)'), 'Stacked strike 2,511.38');
  assert.equal(levelWords('PDL 13021.00 (previous session)'), 'Previous day low 13,021.00');
  assert.equal(levelWords('wVAL 1936.80 (weekly value area, developing week of 12-28, 1 session)'), 'Weekly value low 1,936.80');
  assert.equal(levelWords('pLVN 1 844.30 (previous session)'), 'pLVN 1 844.30');
  assert.equal(levelWords('swing 1125.50 (12-07 10:15) → 1134.90 (12-07 11:45)'), 'swing 1,125.50 → 1,134.90');
});

test('an open trade between its stop and its target', () => {
  const short = { entry: 1226.6, stopNow: 1231.31, target: 1216.24, dir: 'short' };
  const t = trackOf(short, 1221.1);
  assert.equal(t.text, '53% of the way to target');
  assert.ok(t.winning && Math.abs(t.entryPct - 31.25) < 0.1 && Math.abs(t.nowPct - 67.75) < 0.1);
  assert.deepEqual([trackOf(short, 1229).text, trackOf(short, 1229).winning], ['51% of the way to the stop', false]);
  const long = { entry: 100, stopNow: 90, target: 120, dir: 'long' };
  assert.equal(trackOf(long, 110).text, '50% of the way to target');
  assert.deepEqual([trackOf(long, 130).nowPct, trackOf(long, 130).text], [100, 'At or past the target']);
  // the stop moved to a profit: price between it and the entry cannot be "on the way to the stop" of a loss
  assert.equal(trackOf({ ...long, stopNow: 105 }, 110).entryPct, 0);
  assert.equal(trackOf({ ...long, stopNow: 125 }, 110), null);
});

test('the day the page opens on', () => {
  const days = ['2026-12-29', '2026-12-30'];
  assert.equal(shownDay(ist('2026-12-31T08:00:00'), days, weekday), '2026-12-30');
  assert.equal(shownDay(ist('2026-12-31T09:05:00'), days, weekday), '2026-12-31');
  assert.equal(shownDay(ist('2026-12-31T21:00:00'), days, weekday), '2026-12-31');
  assert.equal(shownDay(ist('2027-01-02T11:00:00'), days, weekday), '2026-12-30');
  assert.equal(shownDay(ist('2027-01-02T11:00:00'), [], weekday), '2027-01-02');
});

test('market hours, and the next open over a weekend', () => {
  assert.deepEqual(marketClock(ist('2026-12-31T12:00:00'), weekday), { open: true, next: null });
  assert.deepEqual(marketClock(ist('2026-12-31T09:00:00'), weekday), { open: false, next: '2026-12-31' });
  assert.deepEqual(marketClock(ist('2027-01-01T16:00:00'), weekday), { open: false, next: '2027-01-04' });
});

test('one day that made most of the profit is named, otherwise nothing', () => {
  const m = (...v) => new Map(v.map((net, i) => [`2026-12-0${i + 1}`, { net, trades: 1 }]));
  assert.equal(mainDay(m(100, 900, 50)).day, '2026-12-02');
  assert.equal(mainDay(m(100, 110, 120)), null);
  assert.equal(mainDay(m(-100, 50, -20)), null);
  assert.equal(mainDay(m(900, 10)), null);
});
