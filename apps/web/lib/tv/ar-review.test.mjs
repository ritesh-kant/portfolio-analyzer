import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_PERIOD,
  calendarWeeks,
  deployments,
  fromIstInput,
  holdText,
  inRange,
  istDay,
  niceTicks,
  parsePeriod,
  periodRange,
  reviewStats,
  shiftMonth,
  toIstInput,
} from './ar-review.ts';

const ist = (s) => Date.parse(`${s}+05:30`);

test('parsePeriod: a stored custom range survives a round trip; junk falls back to the default', () => {
  const p = { mode: 'custom', from: ist('2026-12-17T21:39:00'), to: null };
  assert.deepEqual(parsePeriod(JSON.stringify(p)), p);
  assert.deepEqual(parsePeriod(null), DEFAULT_PERIOD);
  assert.deepEqual(parsePeriod('{not json'), DEFAULT_PERIOD);
  assert.deepEqual(parsePeriod(JSON.stringify({ mode: 'year' })), DEFAULT_PERIOD);
  assert.deepEqual(parsePeriod(JSON.stringify({ mode: 'custom', from: 'x', to: -1 })), { mode: 'custom', from: null, to: null });
});

test('parsePeriod: an end at or before the start is dropped', () => {
  const from = ist('2026-12-17T21:39:00');
  assert.deepEqual(parsePeriod(JSON.stringify({ mode: 'custom', from, to: from - 1 })), { mode: 'custom', from, to: null });
});

test('periodRange: week starts Monday 00:00 IST, month on the 1st, both open-ended', () => {
  const now = ist('2026-12-19T11:00:00'); // a Saturday
  assert.equal(periodRange({ mode: 'week', from: null, to: null }, now).from, ist('2026-12-14T00:00:00'));
  assert.equal(periodRange({ mode: 'month', from: null, to: null }, now).from, ist('2026-12-01T00:00:00'));
  assert.equal(periodRange({ mode: 'week', from: null, to: null }, now).to, Infinity);
  // 00:30 IST on a Monday is still Sunday in UTC: the week must start that Monday
  assert.equal(periodRange({ mode: 'week', from: null, to: null }, ist('2026-12-14T00:30:00')).from, ist('2026-12-14T00:00:00'));
  // a Sunday belongs to the week that started six days earlier
  assert.equal(periodRange({ mode: 'week', from: null, to: null }, ist('2026-12-20T10:00:00')).from, ist('2026-12-14T00:00:00'));
});

test('periodRange + inRange: a custom range keeps only trades at or after its start', () => {
  const r = periodRange({ mode: 'custom', from: ist('2026-12-17T21:39:00'), to: null }, 0);
  const at = (s) => ({ confirmTime: ist(s) / 1000 - 300, entryTime: ist(s) / 1000 });
  assert.equal(inRange(at('2026-12-17T13:15:00'), r), false);
  assert.equal(inRange(at('2026-12-18T09:55:00'), r), true);
  // an order that never filled is placed by its confirmation candle
  assert.equal(inRange({ confirmTime: ist('2026-12-18T10:00:00') / 1000, entryTime: null }, r), true);
  const all = periodRange({ mode: 'custom', from: null, to: null }, 0);
  assert.equal(inRange(at('2020-01-01T10:00:00'), all), true);
});

test('IST input values round-trip', () => {
  const ms = ist('2026-12-17T21:39:00');
  assert.equal(toIstInput(ms), '2026-12-17T21:39');
  assert.equal(fromIstInput('2026-12-17T21:39'), ms);
  assert.equal(fromIstInput(''), null);
  assert.equal(istDay(ist('2026-12-18T00:10:00')), '2026-12-18');
});

test('deployments: the live preset uses its exact time and replaces its own first trade', () => {
  const t = (s, preset) => ({ confirmTime: ist(s) / 1000, entryTime: ist(s) / 1000, preset });
  const live = { name: 'stack-imb-fixed-r', appliedAt: ist('2026-12-17T21:39:00') };
  const list = deployments(
    [
      t('2026-11-30T10:00:00', undefined),
      t('2026-12-17T11:45:00', 'old-rule'),
      t('2026-12-17T13:15:00', 'old-rule'),
      t('2026-12-18T09:55:00', 'stack-imb-fixed-r'),
    ],
    live,
  );
  assert.deepEqual(list, [
    { name: 'stack-imb-fixed-r', at: live.appliedAt, kind: 'live' },
    { name: 'old-rule', at: ist('2026-12-17T11:45:00'), kind: 'first-trade' },
    { name: null, at: ist('2026-11-30T10:00:00'), kind: 'start' },
  ]);
  assert.deepEqual(deployments([], null), []);
});

test('deployments: a preset run that came back later is listed again', () => {
  const t = (s, preset) => ({ confirmTime: ist(s) / 1000, entryTime: null, preset });
  const list = deployments([t('2026-12-17T10:00:00', 'a'), t('2026-12-18T10:00:00', null), t('2026-12-19T10:00:00', 'a')], null);
  assert.deepEqual(list.map((d) => [d.name, d.kind]), [['a', 'first-trade'], [null, 'first-trade'], ['a', 'first-trade'], [null, 'start']]);
});

test('reviewStats: curve, lowest point, drawdown from a peak, win/loss sums and days', () => {
  const rows = [
    { key: 'c', day: '2026-12-02', at: 3, net: -500 },
    { key: 'a', day: '2026-12-01', at: 1, net: 1000 },
    { key: 'b', day: '2026-12-01', at: 2, net: -3000 },
    { key: 'd', day: '2026-12-03', at: 4, net: 2000 },
    { key: 'e', day: '2026-12-03', at: 5, net: 0 },
  ];
  const s = reviewStats(rows);
  assert.deepEqual(s.curve.map((p) => p.cum), [1000, -2000, -2500, -500, -500]);
  assert.equal(s.low, -2500);
  assert.equal(s.lowKey, 'c');
  assert.equal(s.maxDrawdown, -3500);
  assert.equal(s.wins, 2);
  assert.equal(s.losses, 2);
  assert.equal(s.profitFactor, 3000 / 3500);
  assert.equal(s.avgWin, 1500);
  assert.equal(s.avgLoss, -1750);
  assert.equal(s.expectancy, -100);
  assert.deepEqual(s.days.get('2026-12-01'), { net: -2000, trades: 2 });
  assert.equal(s.greenDays, 1);
});

test('reviewStats: nothing closed', () => {
  const s = reviewStats([]);
  assert.equal(s.curve.length, 0);
  assert.equal(s.maxDrawdown, 0);
  assert.equal(s.profitFactor, null);
  assert.equal(s.expectancy, null);
});

test('calendarWeeks: December 2026 (the 1st is a Tuesday) has five Mon–Fri rows', () => {
  const w = calendarWeeks('2026-12');
  assert.equal(w.length, 5);
  assert.deepEqual(w[0], ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
  assert.deepEqual(w[4], ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01']);
});

test('calendarWeeks: a month that starts on a weekend skips that empty first week unless weekends are shown', () => {
  // 1 Aug 2026 is a Saturday
  assert.equal(calendarWeeks('2026-08')[0][0], '2026-08-03');
  assert.equal(calendarWeeks('2026-08', true)[0][5], '2026-08-01');
  assert.equal(calendarWeeks('2026-08', true)[0].length, 7);
  // 1 Nov 2026 is a Sunday
  assert.equal(calendarWeeks('2026-11')[0][0], '2026-11-02');
});

test('shiftMonth, holdText, niceTicks', () => {
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(holdText(70 * 60), '1h 10m');
  assert.equal(holdText(45 * 60), '45m');
  assert.equal(holdText(120 * 60), '2h');
  assert.equal(holdText(27 * 3600), '1d 3h');
  const ticks = niceTicks(-18939, 1850);
  assert.ok(ticks.includes(0));
  assert.ok(ticks[0] <= -18939 && ticks[ticks.length - 1] >= 1850);
  assert.ok(ticks.length <= 8);
  assert.deepEqual(niceTicks(0, 0).includes(0), true);
});
