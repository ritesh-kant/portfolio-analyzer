import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isMcxKey, sessionClose, sessionOpen, sessionWindow } from '../../ar-trader/core.ts';
import { costPoints, instrumentFor, roundTripCost } from './strategy-tester.ts';

// MCX futures (GOLDM …): their own session hours and charges; NSE keeps 09:15–15:30 and NSEFUT.
const hhmm = (unixS) => new Date((unixS + 19_800) * 1000).toISOString().slice(11, 16);
const MCX = 'MCX_FO|578779';

test('NSE session is unchanged: 09:15 to 15:30 IST, with or without a key', () => {
  for (const key of [undefined, 'NSE_FO|58875', 'NSE_EQ|INE002A01018']) {
    assert.equal(hhmm(sessionOpen('2026-12-21', key)), '09:15');
    assert.equal(hhmm(sessionClose('2026-12-21', key)), '15:30');
  }
});

test('MCX session is 09:00 to 23:30 IST, to 23:55 while the US is on daylight saving', () => {
  assert.ok(isMcxKey(MCX) && !isMcxKey('NSE_FO|1') && !isMcxKey(undefined));
  assert.deepEqual([hhmm(sessionOpen('2026-12-21', MCX)), hhmm(sessionClose('2026-12-21', MCX))], ['09:00', '23:30']);
  assert.equal(hhmm(sessionClose('2026-07-01', MCX)), '23:55');
  // US DST 2026: starts Sunday 8 March, ends Sunday 1 November
  assert.equal(hhmm(sessionClose('2026-03-06', MCX)), '23:30');
  assert.equal(hhmm(sessionClose('2026-03-09', MCX)), '23:55');
  assert.equal(hhmm(sessionClose('2026-10-30', MCX)), '23:55');
  assert.equal(hhmm(sessionClose('2026-11-02', MCX)), '23:30');
  const { open, close } = sessionWindow('2026-12-21', MCX);
  assert.equal((close - open) / 60, 870);
});

test('MCX chart symbols price with the MCX charges', () => {
  assert.equal(instrumentFor('GOLDM1!.MCX').id, 'MCXFUT');
  assert.equal(instrumentFor('GOLDM27JANFUT.MCX').id, 'MCXFUT');
  assert.equal(instrumentFor('NIFTY1!.NFO').id, 'NSEFUT');
});

test('one GOLDM lot round trip: CTT on the sell, flat ₹20 a side, GST on brokerage + exchange + SEBI', () => {
  // lot 100 g quoted per 10 g → ₹10 per point (the contract's lotSize is 10); tick ₹1
  const cfg = { instrument: 'MCXFUT', contracts: 1, commission: null, slipTicks: 0 };
  const info = { lotSize: 10, tickSize: 1 };
  const c = roundTripCost(cfg, 'long', 123_850, 123_950, info);
  assert.equal(c.commission, 40);
  assert.ok(Math.abs(c.stt - 0.0001 * 123_950 * 10) < 1e-9); // 0.01% of the sell value
  assert.ok(Math.abs(c.exchange - 0.000021 * (123_850 + 123_950) * 10) < 1e-9);
  assert.ok(Math.abs(c.stamp - 0.00002 * 123_850 * 10) < 1e-9); // buy side only
  assert.ok(Math.abs(c.gst - 0.18 * (c.commission + c.exchange + c.sebi)) < 1e-9);
  // one tick of slippage each side is 2 × ₹1 × 10
  assert.equal(roundTripCost({ ...cfg, slipTicks: 1 }, 'long', 123_850, 123_950, info).slippage, 20);
  // in price points the round trip is about 26: a 100-point move nets about 74
  assert.ok(costPoints(cfg, 123_850, info) > 24 && costPoints(cfg, 123_850, info) < 28);
});

test('prepareRun builds an MCX session from its 09:00 open, not NSE 09:15', async () => {
  const { prepareRun } = await import('../../ar-trader/core.ts');
  const day = '2026-12-21';
  const open = sessionOpen(day, MCX);
  const minutes = Array.from({ length: 30 }, (_, i) => {
    const p = 123_800 + i;
    return { time: open + i * 60, open: p, high: p + 3, low: p - 3, close: p + 1, volume: 10 };
  });
  const data = {
    day,
    contract: { symbol: 'GOLDM27JANFUT.MCX', key: MCX, lotSize: 10, tickSize: 1, expiry: '2027-01-05' },
    step: 1, bars5: [], bars1: [], daily: [], minutes, ticks: [],
  };
  const run = prepareRun(data, open + 30 * 60, { recordedOnly: true });
  assert.equal(run.bars[0].time, open); // the 09:00 candle is kept (an NSE open would drop 09:00–09:14)
  assert.equal(run.bars.length, 6);
  const nse = prepareRun({ ...data, contract: { ...data.contract, key: 'NSE_FO|1' } }, open + 30 * 60, { recordedOnly: true });
  assert.equal(nse.bars[0].time, open + 15 * 60); // same minutes under an NSE key: 09:00–09:14 are before the open
});
