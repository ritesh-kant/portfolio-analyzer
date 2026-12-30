import test from 'node:test';
import assert from 'node:assert/strict';
import { contractBars, contractHistory } from './contract-candles.ts';
import { chartSymbol, tradeFocusOf } from './recorded-run.ts';
import { contractExpired, isDatedFuture, tradeChartSymbol } from './trade-contract.ts';

// 2026-12-30: the TCS long of 18 Dec filled at 2498.70 on the December contract, and its chart drew January's candles
// (09:55 low 2508.30), because TCS1! is whatever contract is current today.

const DEC = { symbol: 'TCS26DECFUT.NFO', expiry: '2026-12-29' };
const ist = (s) => Date.parse(`${s}:00+05:30`);

test('trade contract: the front month until the end of the expiry day (IST), then the contract itself', () => {
  assert.equal(tradeChartSymbol('TCS1!.NFO', DEC, ist('2026-12-29T23:59')), 'TCS1!.NFO');
  assert.equal(tradeChartSymbol('TCS1!.NFO', DEC, ist('2026-12-30T00:00')), 'TCS26DECFUT.NFO');
  assert.equal(contractExpired('2026-12-29', ist('2026-12-29T15:45')), false);
  assert.equal(contractExpired('', ist('2026-12-30T10:00')), false, 'a stock has no expiry');
});

test('trade contract: without a known NSE contract the symbol stays as it was', () => {
  const now = ist('2027-03-01T10:00');
  assert.equal(tradeChartSymbol('TCS1!.NFO', undefined, now), 'TCS1!.NFO');
  assert.equal(tradeChartSymbol('TCS1!.NFO', null, now), 'TCS1!.NFO');
  assert.equal(tradeChartSymbol('NQ=F', { symbol: 'NQ', expiry: '2026-12-18' }, now), 'NQ=F');
});

test('trade contract: dated symbols are told from front months and stocks', () => {
  for (const s of ['TCS26DECFUT.NFO', 'M&M27JANFUT.NFO', 'BAJAJ-AUTO26DECFUT.NFO']) assert.ok(isDatedFuture(s), s);
  for (const s of ['TCS1!.NFO', 'TCS1!', 'TCS.NS', 'GOLDM27JANFUT.MCX', 'NQ=F']) assert.ok(!isDatedFuture(s), s);
});

test('trade contract: a replayed trade opens on its own contract once that has expired', () => {
  const session = { day: '2026-12-18', key: 'NSE_FO|59132', market: 'TCS', contract: DEC };
  assert.equal(chartSymbol(session, ist('2026-12-28T12:00')), 'TCS1!.NFO');
  assert.equal(chartSymbol(session, ist('2026-12-30T12:00')), 'TCS26DECFUT.NFO');
  assert.equal(chartSymbol({ market: 'TCS', key: 'NSE_FO|59132' }, ist('2026-12-30T12:00')), 'TCS1!.NFO', 'a result kept from before contracts were sent');
  assert.equal(chartSymbol({ market: 'TCS', key: 'NSE_EQ|INE467B01029' }), 'TCS.NS');
  const trade = { entry: 1797567900, exit: 1797587400, side: 'long', outcome: 'time', net: 3953, entryPrice: 2498.7, exitPrice: 2518.1 };
  assert.equal(tradeFocusOf({ ...session, contract: { ...DEC, expiry: '2020-01-01' } }, trade, 'previous-session-levels', {}).symbol, 'TCS26DECFUT.NFO');
});

const at = (s) => ist(s) / 1000;
const bar = (time, open, high, low, close, volume = 10) => ({ time, open, high, low, close, volume });

test('contract candles: the last session’s own minutes complete every interval', () => {
  const h = contractHistory({
    bars1: [bar(at('2026-12-28T15:29'), 100, 101, 99, 100)],
    bars5: [bar(at('2026-12-28T15:25'), 98, 101, 97, 100, 50)],
    daily: [bar(at('2026-12-28T00:00'), 90, 105, 89, 100, 900)],
    minutes: [
      bar(at('2026-12-29T09:15'), 100, 103, 100, 102),
      bar(at('2026-12-29T09:19'), 102, 104, 98, 99),
      bar(at('2026-12-29T09:20'), 99, 100, 97, 98),
      bar(at('2026-12-29T10:15'), 98, 110, 98, 109),
    ],
  });
  assert.equal(contractBars(h, '1m').length, 5);
  assert.deepEqual(contractBars(h, '5m'), [
    bar(at('2026-12-28T15:25'), 98, 101, 97, 100, 50), // the exchange's candle, not the one made of the only minute there is
    bar(at('2026-12-29T09:15'), 100, 104, 98, 99, 20),
    bar(at('2026-12-29T09:20'), 99, 100, 97, 98),
    bar(at('2026-12-29T10:15'), 98, 110, 98, 109),
  ]);
  // hours count from 09:15, as Upstox's do
  assert.deepEqual(contractBars(h, '60m').slice(1), [
    bar(at('2026-12-29T09:15'), 100, 104, 97, 98, 30),
    bar(at('2026-12-29T10:15'), 98, 110, 98, 109),
  ]);
  assert.deepEqual(contractBars(h, '1d'), [
    bar(at('2026-12-28T00:00'), 90, 105, 89, 100, 900),
    bar(at('2026-12-29T00:00'), 100, 110, 97, 109, 40),
  ]);
  // Monday 28 December
  assert.deepEqual(contractBars(h, '1wk'), [bar(at('2026-12-28T00:00'), 90, 110, 89, 109, 940)]);
  assert.deepEqual(contractBars(h, '1mo'), [bar(at('2026-12-01T00:00'), 90, 110, 89, 109, 940)]);
  assert.equal(contractBars(h, '2m'), null);
  assert.equal(h.daily[0].volume, 900, 'larger candles do not change the ones they are made of');
});
