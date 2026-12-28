import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sessionClose, sessionOpen } from '../../ar-trader/core.ts';
import { isPresetMarket, presetId } from './ar-presets.ts';
import { arDefaults, cfgFor } from './ar-shared.ts';
import { arStrategyDefaults } from './ar-strategy.ts';
import { deltaCandles, deltaDailyCandles, deltaSessionCandles } from './delta-candles.ts';
import { DELTA_INR, DELTA_MARKETS, deltaByKey, deltaBySymbol, deltaDay, deltaInSession, deltaTradeSize, deltaTrades, deltaWindow } from './delta-market.ts';
import { deltaStep } from './delta-session.ts';
import { autoStep } from './footprint.ts';
import { marginRate } from './recorded-capital.ts';
import { DEFAULT_RANGE, chartSymbol, isLiveSession, sessionsIn } from './recorded-run.ts';
import { costPoints, instrumentFor } from './strategy-tester.ts';

const [BTC, , GOLD] = DELTA_MARKETS;
const utc = (text) => Date.parse(`${text}Z`) / 1000;

test('a trading day runs 18:00 to 17:00 New York, in winter and in summer', () => {
  assert.deepEqual(deltaWindow('2026-12-28'), { open: utc('2026-12-27T23:00:00'), close: utc('2026-12-28T22:00:00') });
  assert.deepEqual(deltaWindow('2026-07-01'), { open: utc('2026-06-30T22:00:00'), close: utc('2026-07-01T21:00:00') });
  // the core of the replay asks by key
  assert.equal(sessionOpen('2026-12-28', BTC.key), deltaWindow('2026-12-28').open);
  assert.equal(sessionClose('2026-12-28', BTC.key), deltaWindow('2026-12-28').close);
});

test('days follow each other with the one-hour break, also over the clock changes', () => {
  for (const [day, next] of [['2026-12-31', '2027-01-01'], ['2026-03-07', '2026-03-08'], ['2026-03-08', '2026-03-09'], ['2026-10-31', '2026-11-01'], ['2026-11-01', '2026-11-02']]) {
    const { open, close } = deltaWindow(day);
    assert.equal(deltaWindow(next).open - close, 3600, `${day} → ${next}`);
    assert.equal(deltaDay(open), day);
    assert.equal(deltaDay(open - 1), new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10));
    assert.equal(deltaDay(close - 1), day);
  }
});

test('gold rests at the weekend, the coins do not', () => {
  assert.deepEqual(['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28'].map((d) => deltaTrades(GOLD, d)), [true, false, false, true]);
  assert.ok(deltaTrades(BTC, '2026-12-27'));
  // Sunday 18:00 New York is Monday's session
  assert.ok(deltaInSession(GOLD, utc('2026-12-27T23:00:00')) && !deltaInSession(GOLD, utc('2026-12-27T21:59:00')));
  // the hour between two days belongs to neither
  assert.ok(!deltaInSession(BTC, utc('2026-12-28T22:00:00')) && !deltaInSession(BTC, utc('2026-12-28T22:59:00')) && deltaInSession(BTC, utc('2026-12-28T23:00:00')));
});

test('a replayed trade is whole contracts worth about ₹1 lakh', () => {
  for (const [m, price] of [[BTC, 49_216], [DELTA_MARKETS[1], 1577.5], [GOLD, 3630.4]]) {
    const size = deltaTradeSize(m, price);
    assert.ok(Math.abs(size / m.contractSize - Math.round(size / m.contractSize)) < 1e-6);
    assert.ok(Math.abs(size * price * DELTA_INR - 100_000) < 3000, `${m.symbol} ${size * price * DELTA_INR}`);
  }
  assert.equal(deltaTradeSize(BTC, 1e9), 0.001); // never nothing
});

test('costs: 0.05% a side on the coins and 0.01% on gold, with 18% GST, plus a tick of slippage each way', () => {
  const cost = (m, price, slipTicks) => costPoints({ instrument: m.costs, contracts: 1, commission: null, slipTicks }, price, { lotSize: 1, tickSize: m.tick });
  assert.ok(Math.abs(cost(BTC, 50_000, 0) - 50_000 * 0.0005 * 2 * 1.18) < 1e-6);
  assert.ok(Math.abs(cost(BTC, 50_000, 1) - (59 + 2 * 0.5)) < 1e-6);
  assert.ok(Math.abs(cost(GOLD, 3600, 0) - 3600 * 0.0001 * 2 * 1.18) < 1e-6);
  assert.equal(instrumentFor('BTCUSD.DELTA').id, 'DELTACRYPTO');
  assert.equal(instrumentFor('XAUTUSD.DELTA').id, 'DELTAGOLD');
  assert.equal(marginRate({ market: 'Bitcoin', key: BTC.key }), 0.2);
});

test('settings: the whole day with breakeven in R, and a copied preset takes the new market’s hours', () => {
  const crypto = arDefaults('crypto');
  assert.deepEqual([crypto.windowStart, crypto.flatAt, crypto.breakeven, crypto.breakevenUnit], [1080, 1020, 0.6, 'R']);
  assert.deepEqual(arDefaults('futures'), arStrategyDefaults('Asia/Kolkata'));
  assert.deepEqual(arDefaults('stocks'), arStrategyDefaults('Asia/Kolkata'));
  const indian = { ...arDefaults('futures'), minRR: 2.5, windowStart: 600 };
  const taken = cfgFor(indian, 'futures', 'crypto');
  assert.deepEqual([taken.minRR, taken.windowStart, taken.flatAt], [2.5, 1080, 1020]);
  assert.equal(cfgFor(indian, 'futures', 'stocks'), indian);
  // breakeven off stays off, in R stays as it was; in points it takes the new market's
  assert.equal(cfgFor({ ...indian, breakeven: 0 }, 'futures', 'crypto').breakeven, 0);
  assert.equal(cfgFor({ ...indian, breakeven: 1.2 }, 'futures', 'crypto').breakeven, 1.2);
  assert.equal(cfgFor({ ...indian, breakeven: 25, breakevenUnit: 'points' }, 'futures', 'crypto').breakeven, 0.6);
  assert.equal(cfgFor(taken, 'crypto', 'futures').flatAt, arDefaults('futures').flatAt);
  assert.ok(isPresetMarket('crypto') && !isPresetMarket('forex'));
  assert.deepEqual([presetId('A'), presetId('A', 'stocks'), presetId('A', 'crypto')], ['a', 'stocks:a', 'crypto:a']);
});

test('the session still running counts only when asked for', () => {
  const session = { day: '2026-12-28', key: BTC.key, market: 'Bitcoin' };
  const { open, close } = deltaWindow('2026-12-28');
  const during = (close - 3600) * 1000; // 02:30 IST on the 29th: already the next date in India
  assert.ok(isLiveSession(session, during) && !isLiveSession(session, (close + 601) * 1000) && isLiveSession(session, open * 1000));
  assert.deepEqual(sessionsIn([session], DEFAULT_RANGE, during), []);
  assert.deepEqual(sessionsIn([session], { ...DEFAULT_RANGE, live: true }, during), [session]);
  assert.equal(chartSymbol(session), 'BTCUSD.DELTA');
  assert.equal(deltaBySymbol('btcusd.delta'), deltaByKey('DELTA|BTCUSD'));
  assert.equal(deltaBySymbol('BTC-USD'), undefined);
});

test('candles: asked in fixed stretches, joined in order, without the break between days', async () => {
  const asked = [];
  const get = async (url) => {
    const q = new URL(url).searchParams;
    const [start, end] = [Number(q.get('start')), Number(q.get('end'))];
    asked.push([start, end]);
    const result = [];
    for (let time = Math.ceil(start / 300) * 300; time <= end; time += 300) result.push({ time, open: 1, high: 2, low: 1, close: 2, volume: 3 });
    return { result: result.reverse() }; // Delta answers newest first
  };
  const [from, to] = [utc('2026-12-01T00:00:00'), utc('2026-12-20T00:00:00')];
  const all = await deltaCandles('BTCUSD', '5m', from, to, get);
  assert.equal(all.length, (to - from) / 300 + 1);
  assert.ok(all.every((b, i) => i === 0 || b.time - all[i - 1].time === 300));
  assert.ok(asked.length > 1 && asked.every(([a]) => a % (2000 * 300) === 0));
  const gaps = (bars) => bars.filter((b, i) => i && b.time - bars[i - 1].time > 3600).length;
  // 65 minutes from the last candle of a day to the first of the next: how the strategy sees a new session
  assert.equal(gaps(await deltaSessionCandles(BTC, '5m', from, to, get)), 19);
  const gold = await deltaSessionCandles(GOLD, '5m', from, to, get);
  assert.ok(gold.every((b) => ![0, 6].includes(new Date(`${deltaDay(b.time)}T00:00:00Z`).getUTCDay())));
});

test('daily candles carry their own date in New York, so a session never knows its own day', async () => {
  const get = async () => ({ result: [{ time: utc('2026-12-26T00:00:00'), open: 1, high: 2, low: 1, close: 2, volume: 3 }] });
  const [day] = await deltaDailyCandles(BTC, utc('2026-12-20T00:00:00'), utc('2026-12-30T00:00:00'), get);
  assert.equal(new Date(day.time * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }), '2026-12-26');
  assert.deepEqual(await deltaDailyCandles(BTC, utc('2026-12-20T00:00:00'), deltaWindow('2026-12-26').open - 1, get), []);
});

test("gold's footprint rows come from the last session that did not end nearly still", () => {
  // five sessions of 5-minute candles; `end` = the range of the last three hours, as on a half-day
  const candles = (sessions) => sessions.flatMap(([day, range, end = range]) => {
    const { open, close } = deltaWindow(day);
    return Array.from({ length: (close - open) / 300 }, (_, i) => {
      const r = open + i * 300 < close - 3 * 3600 ? range : end;
      return { time: open + i * 300, open: 3600, high: 3600 + r / 2, low: 3600 - r / 2, close: 3600, volume: 1 };
    });
  });
  const normal = [['2026-12-21', 2.8], ['2026-12-22', 2.8], ['2026-12-23', 2.8]];
  assert.equal(deltaStep(GOLD, candles(normal)), 0.2);
  const holidays = candles([...normal, ['2026-12-24', 2.8, 0.4], ['2026-12-25', 0.06]]);
  assert.equal(autoStep(holidays), 0.01, 'what it was');
  assert.equal(deltaStep(GOLD, holidays), 0.2);
  // quiet but not still, or livelier than usual: the last session itself, as always
  for (const range of [1.5, 9]) assert.equal(deltaStep(GOLD, candles([...normal, ['2026-12-24', range]])), autoStep(candles([['2026-12-24', range]])));
  // the coins are left alone, and too little history is no error
  assert.equal(deltaStep(BTC, holidays), autoStep(holidays));
  assert.equal(deltaStep(GOLD, []), autoStep([]));
  assert.equal(deltaStep(GOLD, holidays.slice(0, 5)), autoStep(holidays.slice(0, 5)));
});
