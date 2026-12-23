import test from 'node:test';
import assert from 'node:assert/strict';
import { tradeLocation } from './ar-location.ts';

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
