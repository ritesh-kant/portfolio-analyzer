// Run: node --experimental-strip-types --no-warnings --test lib/phone/screens.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { chartBars, isFrame, tradeBars, tradesOn, twoSessions } from './chart.ts';
import { buildStrategy } from './strategy.ts';
import { buildTrade } from './trade.ts';
import { plainSteps, zoneOf } from './words.ts';

const NOON = Date.parse('2026-12-22T12:00:00+05:30');
const NSE_PATH = { state: 'warn', text: 'not checked: Asia-range levels need an overnight session, which NSE does not have' };
const one = (k, state, text, more = {}, dir) => plainSteps({ [k]: { state, text, ...more } }, dir)[0];

// wordings of real trades and heartbeats (ar_auto_trades, 30 Nov – 22 Dec 2026)
test('environment in plain words', () => {
  const e = (state, text, kind) => one('environment', state, text, { kind }).text;
  assert.equal(e('pass', 'gamma level long; 4h up (higher highs and higher lows) · volume 1.07× usual for 10:50–11:20'), 'The 4-hour trend is up');
  assert.equal(e('pass', 'intraday swing down; 4h trending down: closed below the last swing low 1076.00 · 1h down · volume 1.2× usual for 10:00–10:30'), 'The 4-hour trend is down');
  assert.equal(e('warn', 'gamma level short; 4h up (higher highs and higher lows): against the trend, which he does take at a gamma level (18 May, 28 Apr) · volume not checked: fewer than 5 earlier days to compare'), 'Against the 4-hour trend, allowed here');
  assert.equal(e('fail', 'session level long; 4h up (higher highs and higher lows) · volume 0.74× usual for 15:15–15:45: low participation (below 1×, our threshold), no trade', 'volume'), 'Too little volume');
  assert.equal(e('fail', 'week range up; 4h sideways: the swings overlap (higher high, lower low), no trade · 1h up'), 'The market is sideways');
  assert.equal(e('fail', 'gamma level short; 4h up (higher highs and higher lows): against the trend, no trade (the course: never against the bias, at any level)'), 'Against the main trend');
  assert.equal(e('fail', 'gamma level short; choppy: 10:00–10:30 ranged 0.5× and traded 0.6× the usual for that hour, no room for the reward, no trade', 'choppy'), 'The market is choppy');
});

test('location in plain words, and the watched prices', () => {
  const l = (state, text) => one('location', state, text).text;
  assert.equal(l('pass', 'price reached PDL 1078.20 (previous session) from below (short if buyers fail there)'), 'Price is at the previous day’s low, 1,078.20');
  assert.equal(l('pass', 'price reached pLVN 1 2524.22 (previous session) from above (long if sellers fail there)'), 'Price is at the previous day’s thin area, 2,524.22');
  assert.equal(l('pass', 'price reached C1 2504.99 (call wall, also Ab1·D+·PV) from above (long if sellers fail there); 4 labels on this strike (C1·Ab1·D+·PV): a stacked level'), 'Price is at a call wall, 2,504.99');
  assert.equal(l('pass', 'price reached C1·Ab1·D+·PV 2504.99 (stacked strike) from above (long if sellers fail there)'), 'Price is at a big option strike, 2,504.99');
  assert.equal(l('warn', 'price reached the premium zone (short); zone overlaps the value area: a busy price, less ideal · swing 1 (1-12 10:00) → 2'), 'Price is in the sell zone');
  assert.equal(l('wait', 'discount zone 26010.00–26040.00 (long), 82.50 away · week range 25900 (15-12 10:00) → 26200'), 'Buy zone is 82.50 away');
  assert.equal(l('wait', 'gamma level C1 2504.99 (call wall, also Ab1·COI): short if buyers fail there, 12.30 away (band 2501.69–2508.29)'), 'The next level is 12.30 away');
  assert.equal(l('wait', 'building the week range (needs 5 days of candles)'), 'Waiting for a key price');
  assert.deepEqual(zoneOf({ state: 'wait', text: 'discount zone 26010.00–26040.00 (long), 82.50 away' }), { lo: 26010, hi: 26040, side: 'long' });
  assert.deepEqual(zoneOf({ state: 'pass', text: 'price reached PDL 1078.20 (previous session) from below (short if buyers fail there)', detail: 'session level as the location (band 1076.97–1079.43, 0.5 × ATR: our number); the footprint decides' }), { lo: 1076.97, hi: 1079.43, side: 'short' });
  assert.equal(zoneOf({ state: 'pass', text: 'price reached the discount zone (long); fine', detail: 'Fib drawn on swing 1–2' }), null);
});

test('path and confirmation in plain words', () => {
  assert.deepEqual(one('path', NSE_PATH.state, NSE_PATH.text), { name: 'Path', state: 'skip', text: 'Not checked for this market' });
  assert.equal(one('path', 'pass', 'clear run to the target 26070.00').text, 'Clear room to the target');
  const c = (state, text, dir) => one('confirmation', state, text, {}, dir).text;
  assert.equal(c('pass', 'selling 11:05 (delta −4,275 on 18,225) held the low 2507.30, then 11:10–11:15 delta +7,200 (recorded ticks)', 'long'), 'Sellers failed, buyers took over');
  assert.equal(c('pass', 'buying at 13:50 (delta +40,500 on 132,000) failed: no higher high since, delta flipped −28,500 at 13:55 (recorded ticks)', 'short'), 'Buyers failed, sellers took over');
  assert.equal(c('wait', 'waiting for price to reach the zone'), 'Waiting for price to arrive');
  assert.equal(c('pass', 'confirmed; order waiting at 865.50'), 'Order waiting at 865.50');
  assert.equal(c('fail', 'confirmed at 15:05 IST, outside the 09:30–15:00 IST window'), 'Too late or too early in the day');
  // the side comes from the location when nobody says it
  const both = plainSteps({ location: { state: 'pass', text: 'price reached PDL 1.00 (previous session) from below (short if buyers fail there)' }, confirmation: { state: 'wait', text: 'in the zone; no net buying into the high' } });
  assert.equal(both[1].text, 'Waiting for sellers to take over');
});

test('no line is ever empty or shows the raw text', () => {
  for (const k of ['environment', 'location', 'path', 'confirmation'])
    for (const state of ['pass', 'warn', 'wait', 'fail']) {
      const s = one(k, state, 'something new: 12.3× (abc)');
      assert.ok(s.text.length > 5 && !s.text.includes('abc'), `${k} ${state}: ${s.text}`);
    }
  assert.deepEqual(plainSteps(null), []);
});

const beat = (m, o = {}) => ({ _id: `live:${m}`, at: NOON - 2000, status: 'running', lastPrice: 100, openTrades: 0, checklist: { environment: { state: 'pass', text: '4h up' }, location: { state: 'wait', text: 'x' }, path: NSE_PATH, confirmation: { state: 'wait', text: 'no zone yet' } }, ...o });
const strategy = (o = {}) => buildStrategy({ beats: [beat('A'), beat('B')], enabled: true, lives: ['x'], markets: ['A', 'B', 'C'], nowMs: NOON, ...o });

test('strategy: an open trade first, then the closest; a silent future has no steps', () => {
  const s = strategy({ beats: [beat('A'), beat('B', { openTrades: 1 }), beat('C', { at: NOON - 999_999 })] });
  assert.deepEqual(s.futures.map((f) => [f.name, f.done, f.steps.length]), [['B', 4, 4], ['A', 1, 4], ['C', 0, 0]]);
  assert.equal(s.note, 'Watching 2 futures');
  assert.equal(s.refreshMs, 5000);
});

test('strategy: the notes say why nothing trades', () => {
  assert.match(strategy({ enabled: false }).note, /^No new trades/);
  assert.match(strategy({ lives: [] }).note, /No preset is live/);
  assert.match(strategy({ beats: [] }).note, /trader is not running/);
  const night = strategy({ beats: [beat('A', { status: 'stopped' })], nowMs: Date.parse('2026-12-22T20:00:00+05:30') });
  assert.equal(night.note, 'The market is closed');
  assert.equal(night.refreshMs, null);
});

test('one trade: after charges when closed; the stop in force while open', () => {
  const t = { key: 'TCS:1:long', day: '2026-12-22', market: 'TCS', dir: 'long', status: 'closed', qty: 225, entry: 2509.2, exit: 2514.8, pnl: 1260, outcome: 'trail', stop: 2506.6, stopNow: 2514.8, target: 2514.8, entryTime: 1797918300, exitTime: 1797918900, confirmTime: 1797918300, checklist: null, instrumentKey: 'k' };
  const v = buildTrade(t);
  assert.equal(v.text, 'Long, trailing stop');
  assert.equal(v.tag, null);
  assert.equal(buildTrade({ ...t, source: 'session', location: 'PDL 1.00 (previous session)' }).tag.text, 'Prev day');
  assert.ok(v.net < 1260 && Math.abs(v.net + v.charges - 1260) < 1e-6);
  assert.equal(Math.round(v.risk), 585);
  assert.equal(v.stop, 2506.6);
  assert.equal(v.entryAt, 1797918300_000);
  assert.equal(buildTrade({ ...t, liveFillAt: 1797918611032 }).entryAt, 1797918611032, 'when it really filled');
  const open = buildTrade({ ...t, status: 'open', exit: null, exitTime: null, pnl: null, outcome: null }, 2510.2);
  assert.ok(Math.abs(open.open - 225) < 1e-6);
  assert.equal(v.open, null);
  assert.equal(open.net, null);
  assert.equal(open.stop, 2514.8);
  assert.equal(buildTrade({ ...t, status: 'working', entry: null, entryTime: null }), null);
});

test('candles: the trade’s session and the one before', async () => {
  const row = (iso, c) => [iso, c, c, c, c, 1];
  const get = async (p) => ({ data: { candles: p.includes('intraday') ? [] : [row('2026-12-18T10:00:00+05:30', 1), row('2026-12-21T15:25:00+05:30', 100), row('2026-12-22T09:15:00+05:30', 101)] } });
  const bars = await tradeBars('k', '2026-12-22', NOON / 1000 + 86_400, get);
  assert.deepEqual(bars.map((b) => b[4]), [100, 101]);
  assert.deepEqual(await tradeBars('k', '2026-12-23', NOON / 1000 + 86_400, get), [], 'no candles of that day');
  assert.ok(isFrame('5m') && !isFrame('constructor') && !isFrame('2m'));
});

test('the daily chart ends with today, and the change is against the previous official close', async () => {
  const row = (iso, o, h, l, c) => [iso, o, h, l, c, 1];
  const get = async (p) => ({
    data: {
      candles: p.includes('/intraday/')
        ? [row('2026-12-22T09:15:00+05:30', 101, 105, 100, 104), row('2026-12-22T09:20:00+05:30', 104, 110, 99, 108)]
        : p.includes('/days/')
          ? [row('2026-12-18T00:00:00+05:30', 1, 1, 1, 90), row('2026-12-21T00:00:00+05:30', 1, 1, 1, 100)]
          : [row('2026-12-21T15:25:00+05:30', 1, 1, 1, 101)],
    },
  });
  const day = await chartBars('k', '1D', NOON / 1000, get);
  assert.deepEqual(day.bars.at(-1).slice(1), [101, 110, 99, 108]);
  assert.deepEqual([day.bars.length, day.prevClose], [3, 100]);
  const five = await chartBars('k', '5m', NOON / 1000, get);
  assert.deepEqual([five.bars.length, five.prevClose], [3, 100]);
  // before the open the newest session is yesterday, so the change is against the day before it
  const early = await chartBars('k', '5m', NOON / 1000, async (p) => (p.includes('/intraday/') ? null : get(p)));
  assert.equal(early.prevClose, 90);
});

test('the chart marks only the trades made on the contract it shows', () => {
  const trade = (instrumentKey, entryTime) => ({ instrumentKey, dir: 'long', entry: 100, entryTime, exit: 101, exitTime: entryTime == null ? null : entryTime + 300 });
  const trades = [trade('NSE_FO|DEC', 2000), trade('NSE_FO|JAN', 2300), trade('NSE_FO|JAN', 900), trade('NSE_FO|JAN', null)];
  const { instrumentKey: _, ...january } = trades[1];
  assert.deepEqual(tradesOn(trades, 'NSE_FO|JAN', 1000), [january], 'not December’s, not one before the first candle, not an unfilled one');
});

test('a trade’s two sessions out of a contract’s whole recording', () => {
  const bar = (at, close) => ({ time: Date.parse(`${at}:00+05:30`) / 1000, open: close, high: close, low: close, close, volume: 1 });
  // 19 and 20 December 2026 are a weekend
  const bars = [bar('2026-12-17T15:25', 1), bar('2026-12-18T09:15', 2), bar('2026-12-18T15:25', 3), bar('2026-12-21T09:15', 4), bar('2026-12-22T09:15', 5)];
  assert.deepEqual(twoSessions(bars, '2026-12-21').map((b) => b[4]), [2, 3, 4], 'nothing after the trade’s day');
  assert.deepEqual(twoSessions(bars, '2026-12-17').map((b) => b[4]), [1], 'the first session of the contract stands alone');
  assert.deepEqual(twoSessions(bars, '2026-12-19'), []);
});
