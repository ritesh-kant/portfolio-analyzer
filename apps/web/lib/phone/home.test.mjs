// Run: node --experimental-strip-types --no-warnings --test lib/phone/home.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHome, homeSince } from './home.ts';

const at = (s) => Date.parse(`${s}+05:30`);
const NOON = at('2026-12-22T12:00:00');
const trade = (o) => ({
  key: `${o.market ?? 'TCS'}:${o.exitTime ?? 0}`, day: '2026-12-22', market: 'TCS', dir: 'long', status: 'closed', qty: 175,
  entry: 3000, exit: 3010, pnl: 1750, outcome: 'target', stop: 2990, stopNow: 2990, target: 3020, entryTime: 1, exitTime: 2, confirmTime: 1, ...o,
});
const beat = (market, o = {}) => ({ _id: market ? `live:${market}` : 'live', at: NOON - 2000, status: 'running', lastPrice: 100, checklist: null, ...o });
const steps = (...s) => Object.fromEntries(['environment', 'location', 'path', 'confirmation'].map((k, i) => [k, { state: s[i], text: '' }]));
const home = (o = {}) => buildHome({ trades: [], beats: [beat('TCS')], enabled: true, nowMs: NOON, ...o });

test('today is net of charges, and only today', () => {
  const h = home({ trades: [trade({}), trade({ day: '2026-12-21', pnl: -500 })] });
  assert.equal(h.today.closed, 1);
  assert.ok(h.today.net < 1750 && h.today.net > 1000, String(h.today.net));
  assert.deepEqual(h.recent.map((r) => r.day), ['2026-12-22', '2026-12-21']);
});

test('the month leaves out last month, the recent days do not', () => {
  const h = home({ nowMs: at('2027-01-04T12:00:00'), trades: [trade({ day: '2027-01-04' }), trade({ day: '2026-12-31' })] });
  assert.equal(h.month.trades, 1);
  assert.equal(h.recent.length, 2);
  assert.equal(homeSince(at('2027-01-04T12:00:00')), '2026-12-21');
  assert.equal(homeSince(at('2026-12-22T12:00:00')), '2026-12-01');
});

test('an open short: profit when the price falls, placed between stop and target', () => {
  const t = trade({ status: 'open', dir: 'short', entry: 100, exit: null, pnl: null, stop: 110, stopNow: 110, target: 80, qty: 10 });
  const [o] = home({ trades: [t], beats: [beat('TCS', { lastPrice: 95 })] }).open;
  assert.equal(o.pnl, 50);
  assert.equal(o.at, 0.5);
  assert.ok(Math.abs(o.entryAt - 1 / 3) < 1e-9);
  // the stop trailed past the entry
  assert.equal(home({ trades: [{ ...t, stopNow: 97 }], beats: [beat('TCS', { lastPrice: 95 })] }).open[0].entryAt, 0);
  // no tick yet
  assert.equal(home({ trades: [t], beats: [] }).open[0].pnl, null);
});

test('the status says when the trader is off, down or closed', () => {
  assert.equal(home().auto.text, 'Auto is on');
  assert.equal(home({ enabled: false }).auto.text, 'Auto is off');
  assert.equal(home({ beats: [beat('TCS', { at: NOON - 60_000 })] }).auto.text, 'Auto is not running');
  assert.equal(home({ beats: [beat(null, { status: 'holiday', at: at('2026-12-22T09:05:00') })] }).auto.text, 'Market closed');
  assert.equal(home({ beats: [], nowMs: at('2026-12-22T18:00:00') }).auto.text, 'Market closed');
  assert.equal(home({ beats: [], nowMs: at('2026-12-20T12:00:00') }).auto.text, 'Market closed');
});

test('it asks again often only while something can change', () => {
  const open = trade({ status: 'open', exit: null, pnl: null });
  assert.equal(home({ trades: [open] }).refreshMs, 5000);
  assert.equal(home().refreshMs, 30_000);
  assert.equal(home({ nowMs: at('2026-12-22T08:00:00') }).refreshMs, 60_000);
  assert.equal(home({ nowMs: at('2026-12-22T16:00:00') }).refreshMs, null);
  assert.equal(home({ nowMs: at('2026-12-20T12:00:00') }).refreshMs, null);
});

test('the closest future: steps in a row, only on a day without a trade', () => {
  const beats = [beat('INFY', { checklist: steps('pass', 'wait', 'pass', 'pass') }), beat('SBIN', { checklist: steps('warn', 'pass', 'pass', 'wait') })];
  assert.deepEqual(home({ beats }).closest, { name: 'SBIN', done: 3, of: 4 });
  assert.equal(home({ beats, trades: [trade({})] }).closest, null);
  assert.equal(home({ beats, enabled: false }).closest, null);
});

test('each trade says where it was taken, as on the website', () => {
  const [row] = home({ trades: [trade({ source: 'gamma', location: 'C1 2504.99 (call wall)' })] }).recent[0].trades;
  assert.deepEqual(row.tag, { text: 'Gamma', color: '#b388ff' });
  // booked before the trader kept it: read from its checklist
  const old = { location: { detail: 'session level as the location (band 1.00–2.00)', lines: [{ state: 'pass', text: 'price reached PDL 1078.20 (previous session) from below (short if buyers fail there)' }] } };
  assert.equal(home({ trades: [trade({ checklist: old })] }).recent[0].trades[0].tag.text, 'Prev day');
  assert.equal(home({ trades: [trade({ status: 'open', exit: null, pnl: null, source: 'fib' })] }).open[0].tag.text, 'Fib');
  assert.equal(home({ trades: [trade({})] }).recent[0].trades[0].tag, null);
});

test('the preset is named only when two presets took the same trade', () => {
  const two = home({ trades: [trade({ preset: 'a' }), trade({ preset: 'b', exitTime: 3 })] }).recent[0].trades;
  assert.deepEqual(two.map((t) => t.text), ['Long, target hit · b', 'Long, target hit · a']);
  assert.equal(home({ trades: [trade({ preset: 'a' })] }).recent[0].trades[0].text, 'Long, target hit');
});
