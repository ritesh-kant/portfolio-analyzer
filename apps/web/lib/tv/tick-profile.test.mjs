import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tickSessionProfile } from './tick-profile.ts';
import { valueAreaOf } from './volume-profile.ts';

// The previous session's value area from recorded ticks (lib/tv/tick-profile.ts).

const SECS = 300;
const T0 = 1_796_000_000 - (1_796_000_000 % SECS);
const bar = (i, low, high, volume) => ({ time: T0 + i * SECS, open: low, high, low, close: high, volume });
const at = (i, s = 10) => (T0 + i * SECS + s) * 1000;

test('valueAreaOf grows from the busiest row toward the busier neighbour until it holds 70%', () => {
  const r = valueAreaOf([1, 2, 10, 4, 3], 0.7);
  assert.equal(r.poc, 2);
  assert.equal(r.total, 20);
  // 10, then 4 (above: busier than the 2 below) = 14, which already holds 70% of 20: rows 2..3
  assert.deepEqual([r.vaLo, r.vaHi], [2, 3]);
  assert.deepEqual(valueAreaOf([], 0.7).total, 0);
});

test('ticks decide where the volume traded: the same candle, volume at its top vs spread over its range', () => {
  // ten 5-minute candles over 100..110; every tick trades at 109.5, the candle profile would say the middle (105)
  const bars = Array.from({ length: 10 }, (_, i) => bar(i, 100, 110, 1000));
  const tape = bars.map((_, i) => ({ t: at(i), p: 109.5, vol: 1000 }));
  const p = tickSessionProfile(bars, 0, 9, SECS, tape);
  assert.ok(p, 'covered by ticks');
  assert.equal(p.coverage, 1);
  assert.ok(p.pocPrice > 109 && p.pocPrice <= 110, `POC at the traded price, got ${p.pocPrice}`);
  assert.ok(p.val > 109, 'the whole value area is at the top');
});

test('a candle the ticks do not cover falls back to its own volume spread over its range', () => {
  const bars = Array.from({ length: 10 }, (_, i) => bar(i, 100, 110, 1000));
  // ticks for 8 of the 10 candles (80% covered); the two without ticks spread over 100..110
  const tape = bars.slice(0, 8).map((_, i) => ({ t: at(i), p: 109.5, vol: 1000 }));
  const p = tickSessionProfile(bars, 0, 9, SECS, tape);
  assert.ok(p);
  assert.equal(p.coverage, 0.8);
  assert.ok(p.pocPrice > 109, 'eight candles of ticks at the top outweigh two spread ones');
});

test('under 70% of the candles covered: not a tick profile (the caller uses the candles)', () => {
  const bars = Array.from({ length: 10 }, (_, i) => bar(i, 100, 110, 1000));
  const tape = bars.slice(0, 6).map((_, i) => ({ t: at(i), p: 105, vol: 1000 }));
  assert.equal(tickSessionProfile(bars, 0, 9, SECS, tape), null);
  assert.equal(tickSessionProfile(bars, 0, 9, SECS, []), null);
});

test('ticks outside the session are ignored (the day before and after in the same tape)', () => {
  const bars = Array.from({ length: 10 }, (_, i) => bar(i + 100, 100, 110, 1000));
  const tape = [
    ...bars.map((_, i) => ({ t: at(i + 100), p: 104.5, vol: 1000 })),
    { t: at(0), p: 109.9, vol: 1_000_000 }, // earlier day: must not move the profile
    { t: at(500), p: 100.1, vol: 1_000_000 }, // later day
  ];
  const p = tickSessionProfile(bars, 0, 9, SECS, tape);
  assert.ok(p && p.pocPrice > 104 && p.pocPrice < 105.5, `got ${p?.pocPrice}`);
});
