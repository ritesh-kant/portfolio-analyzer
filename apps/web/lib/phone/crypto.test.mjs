// Run: node --experimental-strip-types --no-warnings --test lib/phone/crypto.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCrypto, buildTestTrade, clock12, hoursOf, istAhead, isTestKey, liveDue, testKey } from './crypto.ts';
import { deltaChartBars, deltaPrices, deltaMarket } from './delta.ts';
import { missing, runOfKept, withAnswers } from './kept-run.ts';
import { buildPresets, presetItems } from './presets.ts';

const ist = (s) => Date.parse(`${s}+05:30`);
const DAY = { windowStart: 1080, windowEnd: 1020, flatAt: 1020 };
const HOURS = { windowStart: 570, windowEnd: 960, flatAt: 960 };
const full = (o = {}) => ({ entry: ist('2026-12-27T21:25:00') / 1000, exit: ist('2026-12-27T22:50:00') / 1000, side: 'short', outcome: 'target', net: 595, cost: 119, entryPrice: 49750, exitPrice: 49400, qty: 2.04, size: 0.024, stop: 49890, target: 49400, source: 'session', location: 'PDH 49760.00 (previous session)', ...o });
const run = (o = {}, key = 'DELTA|BTCUSD', day = '2026-12-27') => { const f = full(o); return { at: f.entry, day, key, net: f.net, source: f.source, full: f }; };
const crypto = (o = {}) => buildCrypto({ trades: [], hours: HOURS, recorderAt: null, pending: 0, nowMs: ist('2026-12-27T15:00:00'), ...o });

test('his New York hours in Indian time, in winter and in summer', () => {
  const winter = hoursOf('2026-12-28', HOURS), summer = hoursOf('2026-07-06', HOURS);
  assert.deepEqual([clock12(winter.start), clock12(winter.end)], ['8:00 pm', '2:30 am']);
  assert.deepEqual([clock12(summer.start), clock12(summer.end)], ['7:00 pm', '1:30 am']);
  assert.deepEqual([istAhead('2026-12-28'), istAhead('2026-07-06')], [630, 570]);
  assert.equal(clock12(ist('2026-12-27T12:05:00') / 1000), '12:05 pm');
  assert.equal(clock12(ist('2026-12-27T00:05:00') / 1000), '12:05 am');
});

test('hours through the night: the whole session, from the evening before', () => {
  const ALL = { windowStart: 1080, windowEnd: 1020, flatAt: 1020 };
  const { start, end, flat } = hoursOf('2026-12-28', ALL);
  assert.deepEqual([start, end, flat], [ist('2026-12-28T04:30:00') / 1000, ist('2026-12-29T03:30:00') / 1000, ist('2026-12-29T03:30:00') / 1000]);
  const evening = hoursOf('2026-12-28', { windowStart: 1200, windowEnd: 1380, flatAt: 120 });
  assert.deepEqual([evening.start, evening.end, evening.flat].map(clock12), ['6:30 am', '9:30 am', '12:30 pm']);
  // the night the clocks change: 18:00 and 17:00 New York are 22 hours apart
  const spring = hoursOf('2026-03-08', ALL);
  assert.equal((spring.end - spring.start) / 3600, 22);
  // "never flat" and the like end with the session
  const never = hoursOf('2026-12-28', { windowStart: 0, windowEnd: 1440, flatAt: 99999 });
  assert.deepEqual([clock12(never.start), never.end, never.flat], ['10:30 am', end, end]);
  assert.equal(liveDue('2026-12-28', ALL, undefined, ist('2026-12-28T04:40:00')), true);
  assert.equal(crypto({ hours: ALL, nowMs: ist('2026-12-27T15:00:00') }).sub, 'Day and night');
});

test('before, during and after its hours, and with no preset', () => {
  const say = (at, o) => { const c = crypto({ nowMs: ist(at), ...o }); return [c.title, c.sub, c.refreshMs]; };
  assert.deepEqual(say('2026-12-27T15:00:00'), ['No trades', 'Starts at 8:00 pm', null]);
  assert.deepEqual(say('2026-12-27T20:00:00'), ['No trades yet', 'Until 2:30 am', 60_000]);
  // the last look comes after the hours, then nothing changes any more
  assert.deepEqual(say('2026-12-28T02:35:00'), ['No trades', 'Done for the night', 60_000]);
  assert.deepEqual(say('2026-12-28T03:00:00'), ['No trades', 'Done for the night', null]);
  assert.deepEqual(say('2026-12-28T10:00:00'), ['No trades', 'Starts at 8:00 pm', null]);
  assert.equal(say('2026-12-27T15:00:00', { hours: null })[1], 'Save a crypto preset on the website first');
  assert.equal(say('2026-12-27T15:00:00', { pending: 1 })[2], 1000);
});

test('day and night: from 4:30 am to 3:30 am, also over the clock change', () => {
  const at = (day) => { const h = hoursOf(day, DAY); return [clock12(h.start), clock12(h.end), (h.end - h.start) / 3600]; };
  assert.deepEqual(at('2026-12-28'), ['4:30 am', '3:30 am', 23]);
  assert.deepEqual(at('2026-07-06'), ['3:30 am', '2:30 am', 23]);
  assert.deepEqual(at('2027-03-14'), ['4:30 am', '2:30 am', 22]);
  const say = (t) => { const c = crypto({ hours: DAY, nowMs: ist(t) }); return [c.title, c.sub, c.refreshMs]; };
  assert.deepEqual(say('2026-12-28T04:30:00'), ['No trades yet', 'Day and night', 60_000]);
  assert.deepEqual(say('2026-12-28T15:00:00'), ['No trades yet', 'Day and night', 60_000]);
  assert.deepEqual(say('2026-12-29T03:35:00'), ['No trades', 'Starts again at 4:30 am', 60_000]);
  assert.equal(liveDue('2026-12-28', DAY, undefined, ist('2026-12-28T04:31:00')), true);
  assert.equal(liveDue('2026-12-28', DAY, ist('2026-12-28T15:00:00'), ist('2026-12-28T15:04:00')), false);
});

test('one night is one day, across midnight', () => {
  const late = run({ entry: ist('2026-12-28T00:55:00') / 1000, exit: ist('2026-12-28T01:20:00') / 1000, net: -418, outcome: 'stop', side: 'long' }, 'DELTA|ETHUSD');
  const c = crypto({ trades: [run(), late], nowMs: ist('2026-12-28T01:30:00') });
  assert.deepEqual([c.day, c.title, c.sub, c.today], ['2026-12-27', null, '2 test trades', { net: 177, closed: 2 }]);
  assert.deepEqual(c.recent[0].trades.map((t) => [t.name, t.text, t.tag.text, t.net]), [['Ether', 'Long, stopped out', 'Prev day', -418], ['Bitcoin', 'Short, target hit', 'Prev day', 595]]);
  assert.deepEqual([c.month.net, c.month.trades], [177, 2]);
  const next = crypto({ trades: [run(), late], nowMs: ist('2026-12-28T10:00:00') });
  assert.deepEqual([next.today.closed, next.recent.length], [0, 1]);
});

test('not recording: only when it is known to be silent', () => {
  const now = ist('2026-12-27T15:00:00');
  assert.equal(crypto({ recorderAt: null }).auto, null);
  assert.equal(crypto({ recorderAt: now - 5 * 60_000 }).auto, null);
  assert.equal(crypto({ recorderAt: now - 16 * 60_000 }).auto.text, 'Not recording');
});

test('the running day is replayed every five minutes in its hours, once after them, then left alone', () => {
  const due = (at, last) => liveDue('2026-12-27', HOURS, last && ist(last), ist(at));
  assert.equal(due('2026-12-27T19:59:00'), false);
  assert.equal(due('2026-12-27T20:01:00'), true);
  assert.equal(due('2026-12-27T21:04:00', '2026-12-27T21:00:00'), false);
  assert.equal(due('2026-12-27T21:05:00', '2026-12-27T21:00:00'), true);
  assert.equal(due('2026-12-28T03:10:00', '2026-12-28T02:32:00'), true, 'an exit at the end may have come later');
  assert.equal(due('2026-12-28T03:20:00', '2026-12-28T03:10:00'), false);
});

test('a running day is replaced by its next replay, and counted once when it has ended', () => {
  const session = { day: '2026-12-27', key: 'DELTA|BTCUSD', market: 'Bitcoin' }, id = '2026-12-27:DELTA|BTCUSD';
  const line = (...ts) => [{ session, a: ts, b: [] }];
  const first = withAnswers(undefined, [session], line(full()), 'a', 'v', 1000, new Set([id]));
  assert.deepEqual([first.done, first.live, first.trades.length], [[], { [id]: 1000 }, 1]);
  assert.deepEqual(runOfKept(first).days, ['2026-12-27']);
  assert.equal(missing(first, [session], 'v', 2000).length, 1);
  const again = withAnswers(first, [session], line(full(), full({ entry: 5, exit: 6 })), 'a', 'v', 2000, new Set([id]));
  assert.equal(again.trades.length, 2);
  const ended = withAnswers(again, [session], line(full()), 'a', 'v', 3000);
  assert.deepEqual([ended.done, ended.live, ended.trades.length], [[id], undefined, 1]);
  assert.equal(missing(ended, [session], 'v', 4000).length, 0);
});

test('one test trade: dollars for prices, rupees for the result, and why in plain words', () => {
  const t = run(), v = buildTestTrade(t);
  assert.ok(isTestKey(testKey(t)) && !isTestKey('TCS:1797918300:long') && !isTestKey('test:BTCUSD:1:long'));
  assert.deepEqual([v.name, v.text, v.net, v.unit, v.entry, v.exit], ['Bitcoin', 'Short, target hit', 595, '$', 49750, 49400]);
  assert.deepEqual(v.steps.map((s) => s.text), ['The market suited a trade', 'Price was at the previous day’s high, 49,760.00', 'Room for 2.5 times the risk', 'Buyers failed, sellers took over']);
  const other = buildTestTrade(run({ side: 'long', source: 'fib', location: 'swing 1.00 → 2.00', against: '4h down · after a 1.20× drop' }));
  assert.deepEqual(other.steps.slice(0, 2).map((s) => s.text), ['Against the 4-hour trend, allowed here', 'Price was in the buy zone']);
  assert.equal(buildTestTrade(run({ exitPrice: null })), null);
});

test('crypto presets: their own list, each market’s part, hours in Indian time', () => {
  const saved = [{ _id: 'a', name: 'a', settings: {}, updatedAt: 1 }, { _id: 'crypto:c', name: 'c', market: 'crypto', settings: {}, updatedAt: 2 }];
  assert.deepEqual(presetItems(saved, {}).map((p) => p.id), ['a']);
  const items = presetItems(saved, {}, 'crypto');
  const { presets: [p] } = buildPresets({ items, trades: [], runs: new Map([['crypto:c', { days: ['2026-12-27'], trades: [run(), run({ net: -5 }, 'DELTA|XAUTUSD')] }]]), enabled: true, pending: 0, nowMs: ist('2026-12-27T15:00:00') });
  assert.deepEqual(p.run.markets.map((m) => [m.name, m.net, m.trades]), [['Bitcoin', 595, 1], ['Ether', 0, 0], ['Gold', -5, 1]]);
  assert.match(p.rules.at(-1).text, /^Day and night\. Open trades close at 3:30\.$/);
  assert.equal(p.live, false);
});

test('charts: the change is against the last price before this day began', async () => {
  const bar = (time, close) => ({ time, open: close, high: close, low: close, close, volume: 1 });
  const now = ist('2026-12-27T15:00:00') / 1000, open = ist('2026-12-27T04:30:00') / 1000;
  const get = async (url) => ({ result: url.includes('resolution=5m') ? [bar(open - 3900, 100), bar(open - 1800, 555), bar(open, 101), bar(now - 300, 110)] : [] });
  const c = await deltaChartBars(deltaMarket('BTCUSD'), '5m', now, get);
  assert.deepEqual([c.prevClose, c.bars.at(-1)[4]], [100, 110]);
  assert.equal(deltaMarket('TCS'), undefined);
  assert.deepEqual(await deltaPrices(async (u) => { if (u.endsWith('ETHUSD')) throw new Error('x'); return { result: { close: 5 } }; }), { BTCUSD: 5, XAUTUSD: 5 });
});
