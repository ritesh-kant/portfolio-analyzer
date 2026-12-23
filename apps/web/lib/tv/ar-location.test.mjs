import test from 'node:test';
import assert from 'node:assert/strict';
import { tradeLevel, tradeLocation } from './ar-location.ts';
import { locationFocusOf, tradeFocusOf } from './recorded-run.ts';
import { parseTradeParam } from './trade-focus.ts';

/** The location step as the trader booked it (texts from its own trades, December 2026). */
const booked = (text, detail) => ({ checklist: { location: { lines: [{ state: 'pass', text }], detail } } });
const LEVEL = 'as the location (band 1.00–2.00, 0.5 × ATR: our number); the footprint decides';

test('trade location: read from the checklist of a trade booked without it', () => {
  const cases = [
    ['price reached PDL 1078.20 (previous session) from below (short if buyers fail there)', `session level ${LEVEL}`, 'session', 'PDL 1078.20 (previous session)'],
    ['price reached C1 2504.99 (call wall, also Ab1·D+·PV) from above (long if sellers fail there)', `gamma level ${LEVEL}`, 'gamma', 'C1 2504.99 (call wall, also Ab1·D+·PV)'],
    ['price reached the premium zone (short)', 'Fib drawn on swing 1250.00 (12-17 09:35) → 1231.80 (12-17 10:30)', 'fib', 'swing 1250.00 (12-17 09:35) → 1231.80 (12-17 10:30)'],
    ['price reached pVAL 1316.63 (previous session) from below (short if buyers fail there)', `value migration ${LEVEL}`, 'value', 'pVAL 1316.63 (previous session)'],
    ['price reached wPOC 1353.26 (weekly value area) from below (short if buyers fail there)', `weekly level ${LEVEL}`, 'weekly', 'wPOC 1353.26 (weekly value area)'],
    ['price reached IBH 101.00 (first hour) from below (short if buyers fail there)', `ib level ${LEVEL}`, 'ib', 'IBH 101.00 (first hour)'],
    ['price is in stacked VAH 10.00–12.00 (3 sessions) (long if sellers fail to push it back below)', 'stacked value as the location (his box 10.00–12.00, from …); the footprint decides', 'stack', 'stacked VAH 10.00–12.00 (3 sessions)'],
    ['price is back at the thin part of the gap, CE 50.00 (09:20) (long if sellers fail there)', "thin FVG as the location: the gap's air pocket, …", 'fvg', 'CE 50.00 (09:20)'],
  ];
  for (const [text, detail, source, where] of cases) assert.deepEqual(tradeLocation(booked(text, detail)), { source, where });
});

test('trade location: what the strategy says wins over the checklist, without repeating the technique', () => {
  const other = booked('price reached PDL 1.00 (previous session) from below (short if buyers fail there)', `session level ${LEVEL}`);
  assert.deepEqual(tradeLocation({ ...other, source: 'gamma', location: 'gamma level C1 2504.99 (call wall)' }), { source: 'gamma', where: 'C1 2504.99 (call wall)' });
  assert.deepEqual(tradeLocation({ source: 'fib', location: 'week range 1 → 2' }), { source: 'fib', where: 'week range 1 → 2' });
  assert.deepEqual(tradeLocation({ source: 'gamma', location: 'C1 2504.99 (call wall)' }), { source: 'gamma', where: 'C1 2504.99 (call wall)' }, 'already short');
});

test('trade location: null when the trade does not say', () => {
  assert.equal(tradeLocation({}), null);
  assert.equal(tradeLocation({ checklist: null }), null);
  assert.equal(tradeLocation(booked('building the week range', undefined)), null);
});

test('trade level: the price to mark on the chart, for every technique that names one', () => {
  const at = (source, location) => tradeLevel({ source, location });
  assert.deepEqual(at('session', 'session level PDL 1078.20 (previous session)'), { source: 'session', name: 'PDL', price: 1078.2 });
  assert.deepEqual(at('session', 'session level pLVN 1 1978.80 (previous session)'), { source: 'session', name: 'pLVN 1', price: 1978.8 });
  assert.deepEqual(at('session', 'session level PDH 101.00 (previous session) (failed defence)'), { source: 'session', name: 'PDH', price: 101 });
  assert.deepEqual(at('gamma', 'gamma level C3·Ab2·D+·PV 871.95 (stacked strike)'), { source: 'gamma', name: 'C3·Ab2·D+·PV', price: 871.95 });
  assert.deepEqual(at('weekly', 'weekly level wVAH 25890.00 (weekly value area, developing week of 12-15, 3 sessions)'), { source: 'weekly', name: 'wVAH', price: 25890 });
  assert.deepEqual(at('composite', 'composite level cVAH 25890.00 (30-day composite, 21 sessions)'), { source: 'composite', name: 'cVAH', price: 25890 });
  assert.deepEqual(at('stack', "stacked value stacked VAH 30795.00–30822.25 (3 sessions' value-area highs 30795.00 · 30815.00 · 30822.25)"), { source: 'stack', name: 'stacked VAH', price: 30795, to: 30822.25 });
  assert.deepEqual(tradeLevel(booked('price reached PDL 1078.20 (previous session) from below (short if buyers fail there)', `session level ${LEVEL}`)), { source: 'session', name: 'PDL', price: 1078.2 });
});

test('trade level: none for a Fib zone, a gap or a trade that does not say', () => {
  assert.equal(tradeLevel({ source: 'fib', location: 'week range 63222.00 (11-27 15:10) → 64845.00 (12-01 09:30)' }), null);
  assert.equal(tradeLevel({ source: 'fvg', location: 'thin FVG FVG LVN 25860.00 (bearish gap 25850.00–25875.00)' }), null);
  for (const t of [{}, { source: 'session' }, { checklist: null }]) assert.equal(tradeLevel(t), null);
});

test('trade level: goes with a result opened on the chart, through the link too', () => {
  const session = { market: 'SBIN', key: 'NSE_FO|1', day: '2026-12-22' };
  const trade = { entry: 1, exit: 2, side: 'short', outcome: 'stop', net: -1, source: 'session', location: 'session level PDL 1078.20 (previous session)' };
  const level = { source: 'session', name: 'PDL', price: 1078.2 };
  const f = tradeFocusOf(session, trade, 'x', {});
  assert.deepEqual(parseTradeParam(JSON.stringify(f)).level, level);
  assert.deepEqual(locationFocusOf({ session, at: 1, dir: 'short', source: 'session', where: trade.location, outcome: 'order' }, 'x', {}).level, level);
  assert.equal(tradeFocusOf(session, { ...trade, source: undefined, location: undefined }, 'x', {}).level, null, 'an old result');
});
