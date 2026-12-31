import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareRun, resolveCfg } from '../../ar-trader/core.ts';
import { AR_STRATEGY_DEFAULTS, arStrategyDefaults } from './ar-strategy.ts';
import { cleanCfg, dropGamma, savedCfg, traderPart, untestedLive } from './ar-shared.ts';
import { autoStep, buildFootprints, sessionSteps } from './footprint.ts';
import { endWithSession, zoneActive } from './stacked-imbalance.ts';
import { buildTickFootprints, cutTickSeries, volumeSteps, withoutRecovered, withoutSpreadVolume } from './tick-footprint.ts';

// `fullTicks`: the opening candle and candles beside a quiet spell are recorded completely, but no recorded span covers
// them. The footprint builder finds them (`full`) and marks them; the strategy always reads them (no setting since 2026-12-31).

const DAY = 86_400;
const OPEN = Date.parse('2026-12-28T09:15:00+05:30') / 1000;
const tick = (sec, p, q, v) => ({ t: Math.round((OPEN + sec) * 1000), p, q, v, bp: p - 0.1, bq: 1, ap: p, aq: 1 });
const bar = (time, volume) => ({ time, open: 100, high: 101, low: 99, close: 100, volume });
const yesterday = bar(OPEN - DAY + 6 * 3600, 50);
/** A trade every 5 s of 10 each, from `from` to `to` seconds after the open. */
const steady = (from, to, v0 = 0) => Array.from({ length: Math.floor((to - from) / 5) + 1 }, (_, k) => tick(from + k * 5, 100 + (k % 3), 10, v0 + (k + 1) * 10));

test('always on: the default everywhere, and no saved setting can turn it off', () => {
  for (const d of [AR_STRATEGY_DEFAULTS, arStrategyDefaults('Asia/Kolkata'), arStrategyDefaults('America/New_York')]) assert.equal(d.fullTicks, true);
  for (const fullTicks of [true, false]) {
    assert.equal(resolveCfg({ fullTicks }, true).fullTicks, true);
    for (const market of ['futures', 'stocks', 'crypto']) assert.equal(savedCfg(market, { fullTicks }).fullTicks, true);
    for (const f of [traderPart, dropGamma, cleanCfg]) assert.deepEqual(f({ fullTicks }), {});
    assert.deepEqual(untestedLive({ fullTicks }), []);
  }
});

test('the exact flat-by exit is always on too: no saved setting can turn it off', () => {
  for (const flatExact of [true, false]) {
    assert.equal(resolveCfg({ flatExact }, true).flatExact, true);
    for (const market of ['futures', 'stocks', 'crypto']) assert.equal(savedCfg(market, { flatExact }).flatExact, true);
    for (const f of [traderPart, dropGamma, cleanCfg]) assert.deepEqual(f({ flatExact }), {});
  }
});

test('the opening candle counts once its trades add up to the candle, and only with `full`', () => {
  const series = volumeSteps(steady(0.2, 900));
  const bars = [yesterday, bar(OPEN, 600), bar(OPEN + 300, 600), bar(OPEN + 600, 600)];
  const before = buildTickFootprints(bars, series, 300, 1);
  assert.deepEqual(before.map((f) => !!f), [false, false, true, true]);
  const full = buildTickFootprints(bars, series, 300, 1, true, true);
  assert.deepEqual(full.map((f) => !!f), [false, true, true, true]);
  assert.deepEqual(full.map((f) => f?.recovered), [undefined, true, undefined, undefined]);
  assert.equal(full[1].total, 600);
  assert.equal(full[1].source, 'ticks');
  assert.deepEqual(withoutRecovered(full), before);
});

test('an opening candle that was not recorded completely stays out', () => {
  const at = (ticks, volume, first = yesterday) => buildTickFootprints([first, bar(OPEN, volume), bar(OPEN + 300, 600)], volumeSteps(ticks), 300, 1, true, true)[1];
  assert.ok(at(steady(0.2, 700), 630)); // 95.2 % of the candle
  assert.equal(at(steady(0.2, 700), 640), null); // 93.8 %
  assert.equal(at(steady(61, 700), 400), null); // recorder came a minute late, whatever the volume says
  assert.equal(at(steady(0.2, 700), 600, bar(OPEN - 300, 50)), null); // no break before it: not an opening candle
});

test('a quiet spell is no hole when the day volume did not move, and is one when it did', () => {
  const bars = [yesterday, bar(OPEN, 600), bar(OPEN + 300, 300), bar(OPEN + 600, 300), bar(OPEN + 900, 600)];
  const run = (missed) => {
    const first = steady(0, 450);
    const v = first.at(-1).v;
    return volumeSteps([...first, ...steady(700, 1200, v + missed)]);
  };
  const quiet = run(0);
  assert.equal(quiet.segments.length, 2);
  assert.equal(quiet.full.length, 1);
  assert.deepEqual(buildTickFootprints(bars, quiet, 300, 1).map((f) => !!f), [false, true, false, false, true]);
  const full = buildTickFootprints(bars, quiet, 300, 1, true, true);
  assert.deepEqual(full.map((f) => !!f), [false, true, true, true, true]);
  assert.deepEqual(full.map((f) => !!f?.recovered), [false, false, true, true, false]);
  const hole = run(25);
  assert.equal(hole.full.length, 2);
  assert.deepEqual(buildTickFootprints(bars, hole, 300, 1, true, true), buildTickFootprints(bars, hole, 300, 1));
  // a new day's counter and a gap of over an hour are never bridged
  assert.equal(volumeSteps([tick(0, 100, 5, 900), tick(200, 100, 5, 5)]).full.length, 2);
  assert.equal(volumeSteps([tick(0, 100, 5, 900), tick(3700, 100, 5, 905)]).full.length, 2);
});

test('a replay is cut without seeing later trades', () => {
  const whole = volumeSteps([...steady(0, 450), ...steady(700, 1200, 910)]);
  const cut = cutTickSeries(whole, (OPEN + 800) * 1000);
  assert.ok(cut.steps.every((s) => s.t < (OPEN + 800) * 1000));
  for (const spans of [cut.segments, cut.full]) assert.equal(spans.at(-1)[1], (OPEN + 800) * 1000);
  assert.deepEqual(cutTickSeries({ steps: whole.steps, segments: whole.segments }, 0), { steps: [], segments: [] });
});

/** Candles of 5 minutes over `days` sessions; each day moves `range(day)`. */
const candles = (days, range) => Array.from({ length: days * 75 }, (_, k) => {
  const day = Math.floor(k / 75);
  const r = range(day);
  return { time: OPEN + day * DAY + (k % 75) * 300, open: 100, high: 100 + r / 2, low: 100 - r / 2, close: 100, volume: 100 };
});
const dayOf = (t) => String(Math.floor((t - OPEN) / DAY));

test('the row height is one per session, from the candles before it, and later candles never move it', () => {
  const bars = candles(6, (d) => [2, 2, 9, 9, 40, 3][d]);
  const steps = sessionSteps(bars, dayOf);
  for (let d = 1; d < 6; d += 1) {
    const own = steps.slice(d * 75, (d + 1) * 75);
    assert.ok(own.every((s) => s === autoStep(bars.slice(0, d * 75))), `day ${d}`);
  }
  assert.ok(new Set(steps).size > 2);
  for (const n of [76, 200, 301]) assert.deepEqual(sessionSteps(bars.slice(0, n), dayOf), steps.slice(0, n));
  assert.deepEqual(sessionSteps([], dayOf), []);
  assert.equal(sessionSteps(bars.slice(0, 75), dayOf)[0], autoStep(bars.slice(0, 75)));
});

test('a row height per candle gives each candle what it gets with that height alone', () => {
  const bars = [bar(OPEN, 600), bar(OPEN + 300, 600), bar(OPEN + 600, 600)];
  const rows = [1, 0.5, 2];
  const series = volumeSteps(steady(-5, 900));
  const minutes = Array.from({ length: 15 }, (_, k) => bar(OPEN + k * 60, 120));
  const both = (r) => [buildTickFootprints(bars, series, 300, r), buildFootprints(bars, minutes, 300, r)];
  const mixed = both(rows);
  rows.forEach((r, i) => both(r).forEach((one, kind) => assert.deepEqual(mixed[kind][i], one[i])));
  assert.equal(mixed[0][1].step, 0.5);
});

test('in a session run: on unless an old trade says false, and spread volume cannot hide a hole in the opening candle', () => {
  const ticks = [...steady(0.2, 1000), ...steady(1300, 2400, 2010)];
  const minutes = Array.from({ length: 40 }, (_, m) => {
    const from = OPEN + m * 60;
    const own = ticks.filter((k) => k.t >= from * 1000 && k.t < (from + 60) * 1000);
    return bar(from, own.length * 10);
  });
  const data = { day: '2026-12-28', contract: { symbol: 'X26DECFUT.NFO', key: 'NSE_FO|1', expiry: '2026-12-29', lotSize: 1, tickSize: 0.1 }, step: 1, bars5: [yesterday], bars1: [], daily: [], minutes, ticks };
  const d = arStrategyDefaults('Asia/Kolkata');
  const cover = (over, cfg) => {
    const p = prepareRun({ ...data, ...over }, OPEN + 2400, { recordedOnly: true });
    const read = p.run({ ...d, ...cfg }).reads.map((x) => x.checks ?? x);
    return JSON.stringify(read);
  };
  assert.equal(cover({}, {}), cover({}, { fullTicks: true }));
  for (const recordedOnly of [true, false]) {
    const p = prepareRun(data, OPEN + 2400, { recordedOnly });
    for (const fullTicks of [true, false]) for (const dropSpreadVolume of [true, false]) p.run({ ...d, fullTicks, dropSpreadVolume });
  }
  // the 09:15 candle: 09:17 was not recorded, and spread volume at 09:16 makes up for it in the raw count
  const holed = [...steady(0.2, 115), tick(118, 100, 10, 480), ...steady(180.2, 1000, 480)];
  const raw = buildTickFootprints([yesterday, bar(OPEN, 600)], volumeSteps(holed), 300, 1, true, true)[1];
  const clean = withoutSpreadVolume(volumeSteps(holed).steps, minutes);
  assert.ok(raw);
  assert.equal(buildTickFootprints([yesterday, bar(OPEN, 600)], { ...volumeSteps(holed), steps: clean }, 300, 1, true, true)[1], null);
  assert.equal(cover({ ticks: holed }, { fullTicks: true }), cover({ ticks: holed }, { fullTicks: false }));
});

test('a stack ends with its session, and a zone that was used up before keeps its end', () => {
  const bars = candles(3, () => 2);
  const at = (i) => dayOf(bars[i].time);
  const zone = (index, usedAt) => ({ index, side: 'buy', lo: 99, hi: 100, rows: 3, usedAt, estimated: false });
  const ended = endWithSession([zone(10, null), zone(10, 20), zone(74, 120), zone(80, null), zone(160, null), zone(160, 170)], bars, at);
  assert.deepEqual(ended.map((z) => z.usedAt), [75, 20, 75, 150, null, 170]);
  assert.ok(zoneActive(ended[0], 74) && !zoneActive(ended[0], 75));
});
