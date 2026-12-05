import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cardLevels, orderBlocks, swingHighs, volumeProfile, vwapSeries } from './order-blocks.ts';
import { avgDailyMovePct, overview, rank, topMovers } from './board.ts';

const bar = (i, open, high, low, close, volume = 100) => ({ time: 1_800_000_000 + i * 300, open, high, low, close, volume });

// swing high 104 at #2, pull-back to a red low at #5 (97–99.5), #7 closes above 104 = break of structure,
// #9 trades back into the zone (tested) without closing below it
const base = [
  bar(0, 100, 101.5, 99.5, 101),
  bar(1, 101, 102.5, 100.5, 102),
  bar(2, 102, 104, 101.5, 103),
  bar(3, 103, 103.5, 100.5, 101),
  bar(4, 101, 101.5, 98.5, 99),
  bar(5, 99, 99.5, 97, 98),
  bar(6, 98, 101.5, 97.8, 101),
  bar(7, 101, 105.5, 100.8, 105),
  bar(8, 105, 105.2, 103, 104),
  bar(9, 104, 104.2, 99.2, 103),
  bar(10, 103, 104.5, 102.5, 104),
];

test('a close above the last swing high makes the last red candle of the pull-back a bullish block', () => {
  assert.deepEqual(swingHighs(base).map((s) => s.index), [2, 7]);
  const blocks = orderBlocks(base);
  assert.equal(blocks.length, 1);
  assert.deepEqual(
    { side: blocks[0].side, index: blocks[0].index, breakIndex: blocks[0].breakIndex, low: blocks[0].low, high: blocks[0].high },
    { side: 'bull', index: 5, breakIndex: 7, low: 97, high: 99.5 },
  );
  assert.equal(blocks[0].tested, true);
  assert.equal(blocks[0].broken, false);
});

test('a long card stops at the zone far edge and targets the next swing high above the price', () => {
  assert.deepEqual(
    { ...cardLevels(base, 'long', 104), zone: undefined },
    { zone: undefined, stop: 97, t1: 105.5, t2: null },
  );
});

test('a close below the zone breaks it and the card has no zone and no stop', () => {
  const bars = [...base, bar(11, 104, 104, 96, 96.5)];
  assert.equal(orderBlocks(bars).find((b) => b.index === 5)?.broken, true);
  const lv = cardLevels(bars, 'long', 96.5);
  assert.equal(lv.zone, null);
  assert.equal(lv.stop, null);
});

test('a structure break needs a close: a wick through the swing high is not one', () => {
  const bars = base.slice(0, 7).concat([bar(7, 101, 105.5, 100.8, 103.9)]);
  assert.equal(orderBlocks(bars).length, 0);
});

test('a flat bar at the pull-back low with no opposite candle is not a zone', () => {
  // the same shape, but every pull-back bar is green or flat; the lowest one (#5) is flat at 97
  const bars = base.map((b) => (b.close < b.open ? { ...b, close: b.open + 0.1, high: Math.max(b.high, b.open + 0.1) } : b));
  bars[5] = bar(5, 97, 97, 97, 97);
  assert.equal(orderBlocks(bars).filter((b) => b.side === 'bull').length, 0);
});

test('bearish blocks mirror bullish ones', () => {
  const flip = base.map((b) => ({ ...b, open: 200 - b.open, high: 200 - b.low, low: 200 - b.high, close: 200 - b.close }));
  const blocks = orderBlocks(flip);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].side, 'bear');
  assert.deepEqual([blocks[0].low, blocks[0].high], [100.5, 103]);
  const lv = cardLevels(flip, 'short', 96);
  assert.equal(lv.stop, 103);
  assert.equal(lv.t1, 94.5);
});

test('volume goes to the typical price only, never to prices the bar merely passed through', () => {
  const prof = volumeProfile([bar(0, 100, 110, 100, 101, 900)], 100, 110, 10);
  assert.equal(prof.reduce((a, v) => a + v, 0), 900);
  assert.equal(prof[3], 900); // (110+100+101)/3 = 103.67 → bin 3
});

test('vwap falls back to the close before any volume', () => {
  assert.deepEqual(vwapSeries([bar(0, 10, 12, 8, 11, 0), bar(1, 11, 13, 11, 12, 10)]), [11, 12]);
});

test('average daily move is the mean absolute close-to-close change', () => {
  const closes = [100, 101, 100, 101, 100, 101, 100, 101, 100, 101, 100];
  const avg = avgDailyMovePct(closes);
  assert.ok(Math.abs(avg - (1 + 100 / 101) / 2) < 1e-9);
  assert.equal(avgDailyMovePct([100, 101, null]), null);
});

test('movers rank by strength, skip choppy stocks and those without history', () => {
  const q = (symbol, changePct) => ({ symbol, price: 100, prevClose: 100, open: 100, dayHigh: 101, dayLow: 99, changePct, time: 0 });
  const quotes = [q('A', 3), q('B', 2), q('C', 0.3), q('D', -2.5), q('E', 4)];
  const avg = new Map([['A', 3], ['B', 1], ['C', 0.1], ['D', 1], ['E', null]]);
  const ranked = rank(quotes, avg, (s) => (s === 'D' ? 'Pharma' : 'Bank'));
  assert.deepEqual(topMovers(ranked, 'long', 5).map((s) => s.symbol), ['B', 'A']);
  assert.deepEqual(topMovers(ranked, 'short', 5).map((s) => s.symbol), ['D']);
  const ov = overview(ranked);
  assert.deepEqual([ov.up, ov.down, ov.total, ov.trendPct], [4, 1, 5, 80]);
  assert.equal(ov.sectors[0].name, 'Bank');
  assert.equal(ov.sectors.at(-1).name, 'Pharma');
});
