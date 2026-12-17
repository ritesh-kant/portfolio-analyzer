import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aggregateBars, heikinAshi, mergeBars, sessionDay, wallClock } from './timeframes.ts';
import { atr, ema, macd, relativeVolume, rsi, sma, vwap } from './indicators.ts';
import { autoStep, buildFootprints, footprintSweeps, niceStep, stepLadder } from './footprint.ts';
import { makeTimeAxis } from './drawings.ts';
import { dragPositionHandle, editPositionLevels, positionEnd, positionPts, positionSpan, positionStats } from './position.ts';
import { aliasHits } from './aliases.ts';
import { completedCount, endAfter, formingCandle, nextEnd, nextReplayEnd, startReplayEnd } from './replay.ts';
import { matchScore, rankHits, searchQueries } from './search-rank.ts';
import { extendedMask, runs, sessionBreaks, sessionFor } from './sessions.ts';
import { buildProfile } from './volume-profile.ts';
import { cotItems, metalRoot, parseBlsCalendar, parseFedRss, zonedInstant } from './macro.ts';
import { groupByBar } from './news-markers.ts';
import { barContaining, deltaDepthDays, findDeltaDivergences, inDeltaView, DELTA_VIEW_DEFAULTS } from './delta-divergence.ts';
import { FVG_DEFAULTS, findFvgs } from './fvg.ts';
import { bsDelta, bsPrice, chainActivity, chartWalls, computeLevels, confluenceWord, gammaFlip, tagCount, tagStrike, thinOpenInterest, fmtGex, impliedVol, paritySpot, usExpiryInstant, usRows } from './gex.ts';
import { backfillOpeningVolume, dropSpikeWicks, foldTrailingTick, intervalSecs } from './clean-bars.ts';

const IST = 'Asia/Kolkata';
// 2026-10-19 09:15 IST
const open = Date.parse('2026-10-19T09:15:00+05:30') / 1000;
const minute = (i, o, h, l, c, v) => ({
  time: open + i * 60,
  open: o,
  high: h,
  low: l,
  close: c,
  volume: v,
});

test('wallClock renders the exchange clock as if it were UTC', () => {
  const wall = wallClock(open, IST);
  assert.equal(new Date(wall * 1000).toISOString(), '2026-10-19T09:15:00.000Z');
});

test('aggregateBars anchors buckets to the session open and sums volume', () => {
  const bars = Array.from({ length: 7 }, (_, i) =>
    minute(i, 100 + i, 102 + i, 99 + i, 101 + i, 10),
  );
  const out = aggregateBars(bars, 180, IST);
  assert.equal(out.length, 3);
  assert.equal(out[0].time, open);
  assert.equal(out[0].open, 100);
  assert.equal(out[0].high, 104);
  assert.equal(out[0].low, 99);
  assert.equal(out[0].close, 103);
  assert.equal(out[0].volume, 30);
  assert.equal(out[2].volume, 10);
});

test('aggregateBars restarts at each session day', () => {
  const day2 = open + 86400;
  const bars = [
    minute(0, 1, 1, 1, 1, 1),
    { time: day2, open: 2, high: 2, low: 2, close: 2, volume: 1 },
  ];
  assert.equal(aggregateBars(bars, 3600, IST).length, 2);
});

test('mergeBars replaces the overlapping tail and appends newer bars', () => {
  const a = [minute(0, 1, 1, 1, 1, 1), minute(1, 2, 2, 2, 2, 2)];
  const fresh = [minute(1, 9, 9, 9, 9, 9), minute(2, 3, 3, 3, 3, 3)];
  const merged = mergeBars(a, fresh);
  assert.deepEqual(
    merged.map((b) => b.open),
    [1, 9, 3],
  );
});

test('heikinAshi first candle averages open/close', () => {
  const ha = heikinAshi([minute(0, 10, 12, 9, 11, 1)]);
  assert.equal(ha[0].open, 10.5);
  assert.equal(ha[0].close, 10.5);
});

test('sma and ema agree on a flat series and seed with the SMA', () => {
  const flat = Array(10).fill(5);
  assert.equal(sma(flat, 3)[2], 5);
  assert.equal(ema(flat, 3)[2], 5);
  assert.equal(ema(flat, 3)[1], null);
  assert.equal(ema([1, 2, 3, 4], 3)[2], 2);
});

test('rsi is 100 on a monotone rise and 0 on a monotone fall', () => {
  const up = Array.from({ length: 30 }, (_, i) => i);
  const down = [...up].reverse();
  assert.equal(rsi(up, 14).at(-1), 100);
  assert.equal(rsi(down, 14).at(-1), 0);
});

test('macd histogram is macd minus signal and starts after the slow window', () => {
  const closes = Array.from({ length: 60 }, (_, i) => 100 + Math.sin(i / 5) * 5);
  const m = macd(closes);
  assert.equal(m.macd[24], null);
  assert.notEqual(m.macd[25], null);
  const i = 59;
  assert.ok(Math.abs(m.hist[i] - (m.macd[i] - m.signal[i])) < 1e-12);
});

test('vwap resets at the session boundary', () => {
  const bars = [
    minute(0, 10, 10, 10, 10, 100),
    { time: open + 86400, open: 20, high: 20, low: 20, close: 20, volume: 50 },
  ];
  const v = vwap(bars, (t) => sessionDay(t, IST));
  assert.equal(v[0], 10);
  assert.equal(v[1], 20);
});

test('relativeVolume divides by the mean of the previous N candles', () => {
  const r = relativeVolume([10, 10, 10, 30], 3);
  assert.equal(r[3], 3);
  assert.equal(r[2], null);
});

test('niceStep and stepLadder stay on 1-2-2.5-5 rungs', () => {
  assert.equal(niceStep(0.013), 0.02);
  assert.equal(niceStep(0.04), 0.05);
  assert.equal(stepLadder(0.05, 1), 0.1);
  assert.equal(stepLadder(0.05, -1), 0.025);
  assert.ok(autoStep([minute(0, 100, 101, 99, 100, 1)]) > 0);
});

test("footprint conserves each candle's volume and sums delta correctly", () => {
  const subs = [
    minute(0, 100, 100.4, 99.8, 100.3, 1000),
    minute(1, 100.3, 100.6, 100.1, 100.5, 500),
    minute(2, 100.5, 100.5, 100.5, 100.5, 0),
  ];
  const chart = [{ time: open, open: 100, high: 100.6, low: 99.8, close: 100.5, volume: 1500 }];
  const [fp] = buildFootprints(chart, subs, 180, 0.1);
  assert.ok(fp);
  assert.ok(Math.abs(fp.total - 1500) < 1e-6);
  const asks = fp.levels.reduce((s, l) => s + l.ask, 0);
  const bids = fp.levels.reduce((s, l) => s + l.bid, 0);
  assert.ok(Math.abs(fp.delta - (asks - bids)) < 1e-6);
  assert.ok(
    fp.levels[fp.poc].ask + fp.levels[fp.poc].bid >=
      Math.max(...fp.levels.map((l) => l.ask + l.bid)) - 1e-9,
  );
});

test('footprint: the newest candle gets the volume its minutes have not reported yet', () => {
  const chart = [
    { time: open, open: 100, high: 100.4, low: 99.9, close: 100.2, volume: 900 },
    { time: open + 300, open: 100.2, high: 101, low: 100.1, close: 100.9, volume: 5000 },
  ];
  const subs = [
    minute(0, 100, 100.4, 99.9, 100.2, 900),
    minute(5, 100.2, 100.5, 100.1, 100.4, 2000),
    minute(6, 100.4, 101, 100.4, 100.9, 0), // still forming: Yahoo reports volume 0
  ];
  const [a, b] = buildFootprints(chart, subs, 300, 0.1, true);
  assert.ok(Math.abs(a.total - 900) < 1e-6); // older candles untouched
  assert.ok(Math.abs(b.total - 5000) < 1e-6); // 2000 reported + 3000 on the forming minute
  assert.ok(b.levels.some((l) => l.price >= 100.9 - 1e-9)); // the forming minute's prices have rows
  // off by default (replay, divergences), and no minutes yet → the candle's own range
  assert.ok(Math.abs(buildFootprints(chart, subs, 300, 0.1)[1].total - 2000) < 1e-6);
  const [, first] = buildFootprints(chart, subs.slice(0, 1), 300, 0.1, true);
  assert.ok(Math.abs(first.total - 5000) < 1e-6);
  // the candle reaches prices its minutes have not: those rows get the unreported volume too
  const [, wide] = buildFootprints([chart[0], { ...chart[1], low: 99.5 }], subs, 300, 0.1, true);
  assert.ok(wide.levels[0].price <= 99.5 + 1e-9);
  assert.ok(Math.abs(wide.total - 5000) < 1e-6);
  // the minutes already report more than the candle: nothing added
  const [, ahead] = buildFootprints([chart[0], { ...chart[1], volume: 1500 }], subs, 300, 0.1, true);
  assert.ok(Math.abs(ahead.total - 2000) < 1e-6);
});

test('footprint sweeps: a 1-minute volume spike, placed in its candle with its range and side', () => {
  // 12 quiet minutes (volume 100), then a 600-volume up minute and a 500-volume down minute, in 5-minute candles
  const quiet = Array.from({ length: 12 }, (_, i) => minute(i, 100, 100.5, 99.5, 100.2, 100));
  const subs = [...quiet, minute(12, 100, 103, 99.8, 102.5, 600), minute(16, 102.5, 102.6, 101, 101.2, 500)];
  const times = [0, 1, 2, 3].map((k) => open + k * 300);
  const sw = footprintSweeps(times, 300, subs, 4);
  assert.deepEqual(sw.map((s) => s.length), [0, 0, 1, 1]);
  assert.deepEqual(sw[2][0], { low: 99.8, high: 103, volume: 600, side: 'buy' }); // 12th minute → third candle
  assert.equal(sw[3][0].side, 'sell');
  assert.deepEqual(footprintSweeps(times, 300, subs, 7).map((s) => s.length), [0, 0, 0, 0]); // 600 < 7 × 100
  assert.deepEqual(footprintSweeps(times, 300, subs, 0).map((s) => s.length), [0, 0, 0, 0]); // off
  // two spikes in one candle: only the bigger is kept
  const two = [...quiet, minute(12, 100, 103, 99.8, 102.5, 600), minute(13, 102.5, 104, 102, 103.8, 900)];
  const one = footprintSweeps(times, 300, two, 4)[2];
  assert.equal(one.length, 1);
  assert.equal(one[0].volume, 900);
});

test('footprint candles with no sub-bars are null', () => {
  const chart = [{ time: open, open: 1, high: 1, low: 1, close: 1, volume: 1 }];
  assert.deepEqual(buildFootprints(chart, [], 60, 0.1), [null]);
});

test('time axis round-trips and extrapolates past both ends', () => {
  const axis = makeTimeAxis([1000, 1060, 1120, 5000], 60);
  assert.equal(axis.toLogical(1060), 1);
  assert.equal(axis.toLogical(1090), 1.5);
  assert.equal(axis.toTime(1.5), 1090);
  assert.equal(axis.toLogical(5000 + 120), 3 + 2);
  assert.equal(axis.toTime(-1), 940);
});

test('atr uses true range incl. gaps and Wilder smoothing', () => {
  const b = (h, l, c) => ({ time: 0, open: c, high: h, low: l, close: c, volume: 1 });
  const bars = [b(10, 8, 9), b(11, 9, 10), b(15, 14, 14)]; // 3rd bar gaps up: TR = 15-10 = 5
  const out = atr(bars, 2);
  assert.equal(out[0], null);
  assert.equal(out[1], 2); // mean(2, 2)
  assert.equal(out[2], 3.5); // (2*1 + 5)/2
});

test('news attaches to the containing candle, else the next one', () => {
  const times = [1000, 1300, 1600, 5000]; // 5-minute candles with an overnight gap
  const at = (t) => ({
    headline: 'h',
    publisher: 'p',
    url: null,
    published_at: new Date(t * 1000).toISOString(),
    kind: 'news',
    text: null,
  });
  const m = groupByBar([at(1350), at(1950), at(3000), at(5100), at(900)], times, 300);
  assert.equal(m.get(1).length, 1); // inside candle 1
  assert.equal(m.get(3).length, 3); // 1950 + 3000 fall in the gap -> next candle; 5100 is inside the last
  assert.equal(m.has(0), false); // older than first candle is dropped
});

test('TradingView-style tickers map to the closest Yahoo series', () => {
  assert.equal(aliasHits('XAUUSD')[0].symbol, 'GC=F');
  assert.equal(aliasHits('oanda:xauusd')[0].symbol, 'GC=F');
  assert.equal(aliasHits('EURUSD')[0].symbol, 'EURUSD=X');
  assert.equal(aliasHits('btcusdt')[0].symbol, 'BTC-USD');
  assert.deepEqual(aliasHits('RELIANCE'), []);
  assert.deepEqual(aliasHits('USDUSD'), []);
});

test('replay shows only candles complete at the cut-off', () => {
  const times = [0, 300, 600, 900];
  assert.equal(completedCount(times, 300, 600), 2); // 0 and 300 are done, 600 is just starting
  assert.equal(completedCount(times, 300, 899), 2);
  assert.equal(completedCount(times, 300, 900), 3);
  assert.equal(completedCount(times, 300, 5000), 4);
  assert.equal(completedCount(times, 300, -1), 0);
});

test('replay on a coarser timeframe hides the unfinished candle', () => {
  const hourly = [0, 3600, 7200];
  assert.equal(completedCount(hourly, 3600, 5400), 1); // cut-off 90 min in: the 2nd hour is incomplete
  assert.equal(completedCount(hourly, 3600, 7200), 2);
});

test('a session-final candle shorter than the interval completes once the next session starts', () => {
  const times = [0, 3600, 100000]; // 2nd candle is the last of its day
  assert.equal(completedCount(times, 14400, 3700), 1); // candle 0 ended early: candle 1 has begun
  assert.equal(completedCount(times, 14400, 3599), 0);
  assert.equal(completedCount(times, 14400, 100000), 2);
});

test('replay steps one candle at a time and ends', () => {
  const times = [0, 300, 600];
  const start = endAfter(times, 300, 0);
  assert.equal(start, 300);
  assert.equal(nextEnd(times, 300, start), 600);
  assert.equal(nextEnd(times, 300, 600), 900);
  assert.equal(nextEnd(times, 300, 900), null);
  assert.equal(endAfter(times, 300, 99), 900); // clamps
});

test('multi-word search ranks hits by words matched, expanding exchange nicknames', () => {
  const gc = {
    symbol: 'GC=F',
    name: 'Gold Dec 26',
    exchange: 'New York Commodity Exchange',
    type: 'FUTURE',
  };
  const gld = { symbol: 'GLD', name: 'SPDR Gold Shares', exchange: 'NYSEArca', type: 'ETF' };
  assert.deepEqual(searchQueries('gold comex'), ['gold comex', 'gold', 'comex']);
  assert.deepEqual(searchQueries('infosys'), ['infosys']);
  assert.equal(matchScore('gold comex', gc), 2);
  assert.equal(matchScore('gold comex', gld), 1);
  assert.deepEqual(
    rankHits('gold comex', [[gld], [gld, gc]]).map((h) => h.symbol),
    ['GC=F', 'GLD'],
  );
});

test('futures roots resolve like TradingView lists them', () => {
  const gc = aliasHits('GC')[0];
  assert.equal(gc.symbol, 'GC=F');
  assert.equal(gc.display, 'GC');
  assert.equal(gc.name, 'Gold Futures');
  assert.equal(gc.exchange, 'COMEX');
  assert.equal(aliasHits('gc1!')[0].symbol, 'GC=F');
  assert.equal(aliasHits('CL')[0].symbol, 'CL=F');
  assert.deepEqual(
    aliasHits('GCT').filter((h) => h.symbol === 'GC=F'),
    [],
  );
});

test('regular-hours windows: gold futures use COMEX RTH, NSE has none', () => {
  const gc = sessionFor({ symbol: 'GC=F', instrumentType: 'FUTURE', timezone: 'America/New_York' });
  assert.deepEqual(gc, { start: 8 * 60 + 20, end: 13 * 60 + 30 });
  assert.deepEqual(
    sessionFor({ symbol: 'AAPL', instrumentType: 'EQUITY', timezone: 'America/New_York' }),
    { start: 570, end: 960 },
  );
  assert.equal(
    sessionFor({ symbol: 'TCS.NS', instrumentType: 'EQUITY', timezone: 'Asia/Kolkata' }),
    null,
  );
  assert.equal(
    sessionFor({ symbol: 'ZZ=F', instrumentType: 'FUTURE', timezone: 'America/New_York' }),
    null,
  );
});

test('extended-hours mask and runs', () => {
  const day = 86400 * 20000;
  const at = (h, m = 0) => day + h * 3600 + m * 60; // wall-clock seconds
  const wall = [at(7), at(8, 10), at(8, 20), at(12), at(13, 30), at(15)];
  const mask = extendedMask(wall, { start: 8 * 60 + 20, end: 13 * 60 + 30 });
  assert.deepEqual(mask, [true, true, false, false, true, true]);
  assert.deepEqual(runs(mask), [
    [0, 1],
    [4, 5],
  ]);
  assert.deepEqual(runs([false, false]), []);
});

test('session breaks sit on the first candle after a gap', () => {
  const t = [0, 300, 600, 4200, 4500, 100000];
  assert.deepEqual(sessionBreaks(t, 300), [3, 5]);
});

test('volume profile conserves volume and finds the point of control', () => {
  const b = (o, h, l, c, v) => ({ time: 0, open: o, high: h, low: l, close: c, volume: v });
  // heavy volume tightly around 100, light volume spread up to 110
  const bars = [
    b(100, 101, 99, 100.5, 9000),
    b(100.5, 110, 100, 109, 1000),
    b(100, 100.5, 99.5, 100, 5000),
  ];
  const p = buildProfile(bars, 0, 2, 11);
  assert.ok(Math.abs(p.total - 15000) < 1e-6);
  assert.equal(p.rows.length, 11);
  assert.ok(p.pocPrice > 99 && p.pocPrice < 101.5);
  assert.equal(p.lo, 99);
  assert.equal(p.hi, 110);
  const held = p.rows.slice(p.vaLo, p.vaHi + 1).reduce((s, r) => s + r.up + r.down, 0);
  assert.ok(held >= 0.7 * p.total - 1e-6);
  assert.ok(p.vaLo <= p.poc && p.poc <= p.vaHi);
  assert.ok(p.vah > p.val);
});

test('volume profile splits up/down volume and clamps the range', () => {
  const b = (o, c, v) => ({
    time: 0,
    open: o,
    high: Math.max(o, c) + 1,
    low: Math.min(o, c) - 1,
    close: c,
    volume: v,
  });
  const bars = [b(100, 102, 100), b(102, 100, 300)];
  const p = buildProfile(bars, -5, 99, 4);
  const up = p.rows.reduce((s, r) => s + r.up, 0);
  const down = p.rows.reduce((s, r) => s + r.down, 0);
  assert.ok(Math.abs(up - 100) < 1e-9 && Math.abs(down - 300) < 1e-9);
  assert.equal(buildProfile([], 0, 1), null);
});

test('volume profile of one flat candle is a single row', () => {
  const p = buildProfile([{ time: 0, open: 50, high: 50, low: 50, close: 50, volume: 70 }], 0, 0);
  assert.equal(p.rows.length, 1);
  assert.equal(p.total, 70);
});

test('macro news applies to precious-metal futures only', () => {
  assert.equal(metalRoot('GC=F'), 'GC');
  assert.equal(metalRoot('si=f'), 'SI');
  assert.equal(metalRoot('CL=F'), null);
  assert.equal(metalRoot('GLD'), null);
});

test('zonedInstant is DST-aware', () => {
  assert.equal(
    new Date(zonedInstant('2026-07-10', '08:30', 'America/New_York')).toISOString(),
    '2026-07-10T12:30:00.000Z',
  );
  assert.equal(
    new Date(zonedInstant('2026-12-04', '08:30', 'America/New_York')).toISOString(),
    '2026-12-04T13:30:00.000Z',
  );
});

test('Fed RSS parses titles, links and publish times', () => {
  const xml = `<rss><channel><item><title><![CDATA[Federal Reserve issues FOMC statement]]></title>
    <link><![CDATA[https://www.federalreserve.gov/x.htm]]></link><pubDate><![CDATA[Wed, 16 Sep 2026 18:00:00 GMT]]></pubDate></item>
    <item><title>Minutes of the Board&#39;s meetings</title><link>https://f/y</link><pubDate>Tue, 13 Oct 2026 18:00:00 GMT</pubDate></item></channel></rss>`;
  const items = parseFedRss(xml);
  assert.equal(items.length, 2);
  assert.equal(items[0].headline, 'Federal Reserve issues FOMC statement');
  assert.equal(items[0].published_at, '2026-09-16T18:00:00.000Z');
  assert.equal(items[1].headline, "Minutes of the Board's meetings");
});

test('BLS calendar keeps jobs, CPI and PPI at their Eastern release time', () => {
  const ics = [
    'BEGIN:VEVENT',
    'DTSTART;TZID=US-Eastern:20261014T083000',
    'SUMMARY:Consumer Price Index',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'DTSTART;TZID=US-Eastern:20261002T083000',
    'SUMMARY:Employment Situation',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'DTSTART;TZID=US-Eastern:20260428T100000',
    'SUMMARY:Employment Situation of Veterans',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'DTSTART;TZID=US-Eastern:20260107T100000',
    'SUMMARY:Job Openings and Labor Turnover Survey',
    'END:VEVENT',
  ].join('\r\n');
  const items = parseBlsCalendar(ics);
  assert.deepEqual(
    items.map((i) => i.headline),
    ['Jobs report (Employment Situation) released', 'Consumer Price Index (CPI) released'],
  );
  assert.equal(items[1].published_at, '2026-10-14T12:30:00.000Z');
});

test('COT item reports net positioning and is stamped at Friday 15:30 ET', () => {
  const [item] = cotItems(
    [
      {
        report_date_as_yyyy_mm_dd: '2026-10-13T00:00:00.000',
        m_money_positions_long_all: '124747',
        m_money_positions_short_all: '17658',
        change_in_m_money_long_all: '-2354',
        change_in_m_money_short_all: '1544',
      },
    ],
    'gold',
    'https://cftc/x',
  );
  assert.match(item.headline, /net long in gold: 107,089 contracts \(−3,898 on the week\)/);
  assert.equal(item.published_at, '2026-10-16T19:30:00.000Z');
});

const cndl = (i, o, h, l, c, v) => minute(i * 15, o, h, l, c, v);
const quiet = (n) => Array.from({ length: n }, (_, i) => cndl(i, 100, 100.4, 99.6, 100.1, 1000));
const cfgD = { wick: 40, dominance: 2, delta: 5, rvol: 1, within: 3, missed: false, closeBreak: true };

test('absorption: upper wick + positive delta, then a red candle with negative delta breaking the low', () => {
  const c = quiet(12);
  c.push(cndl(12, 100, 102, 99.8, 100.2, 3000)); // upper wick 1.8 of 2.2 (82%), delta +
  c.push(cndl(13, 100.1, 100.3, 99.0, 99.2, 2000)); // red, low 99.0 < 99.8, delta -
  const d = [...Array(12).fill(0), 600, -300];
  const got = findDeltaDivergences(c, d, cfgD);
  assert.equal(got.length, 1);
  assert.deepEqual([got[0].index, got[0].kind, got[0].status, got[0].confirmIndex], [12, 'buyers', 'confirmed', 13]);
  assert.ok(Math.abs(got[0].wick - (1.8 / 2.2) * 100) < 1e-6);
  assert.equal(got[0].high, 102);
  assert.equal(got[0].coarse, false);
  // a coarse delta on either the signal or the confirming candle is carried through
  const coarseSig = findDeltaDivergences(c, d, cfgD, [...Array(12).fill(false), true, false]);
  const coarseConf = findDeltaDivergences(c, d, cfgD, [...Array(13).fill(false), true]);
  assert.deepEqual([coarseSig[0].coarse, coarseConf[0].coarse], [true, true]);
  assert.equal(got[0].low, 99.8);
});

test('absorption: lower wick + negative delta, then a green candle with positive delta breaking the high', () => {
  const c = quiet(12);
  c.push(cndl(12, 100, 100.2, 98, 99.9, 3000)); // lower wick 1.9 of 2.2, delta -
  c.push(cndl(13, 99.9, 101, 99.8, 100.9, 2500)); // green, high 101 > 100.2, delta +
  const got = findDeltaDivergences(c, [...Array(12).fill(0), -700, 500], cfgD);
  assert.deepEqual([got[0].kind, got[0].status, got[0].confirmIndex], ['sellers', 'confirmed', 13]);
});

test('absorption: delta on the wrong side, small wicks, thin delta and quiet volume do not qualify', () => {
  const base = quiet(12);
  const zero = Array(12).fill(0);
  // upper wick but NEGATIVE delta: aggressive sellers, nothing trapped
  assert.deepEqual(findDeltaDivergences([...base, cndl(12, 100, 102, 99.8, 100.2, 3000)], [...zero, -600], cfgD), []);
  // red candle with positive delta but no dominant wick (the old body-vs-delta rule would have flagged it)
  assert.deepEqual(findDeltaDivergences([...base, cndl(12, 101, 101.05, 99, 99.1, 3000)], [...zero, 600], cfgD), []);
  // wicks at both ends: 42% above, 31% below, 27% body (the 21 Oct 07:15 gold candle) is not one-sided
  const twoSided = cndl(12, 100.5, 102.3, 99.7, 101.2, 3000);
  assert.deepEqual(findDeltaDivergences([...base, twoSided], [...zero, 600], cfgD), []);
  assert.equal(findDeltaDivergences([...base, twoSided], [...zero, 600], { ...cfgD, dominance: 1 }).length, 1);
  // wick too small a share of the range
  assert.deepEqual(findDeltaDivergences([...base, cndl(12, 100, 101.1, 99.0, 100.7, 3000)], [...zero, 600], cfgD), []);
  // |delta| only 0.1% of volume
  assert.deepEqual(findDeltaDivergences([...base, cndl(12, 100, 102, 99.8, 100.2, 3000)], [...zero, 3], cfgD), []);
  // volume no higher than usual
  assert.deepEqual(findDeltaDivergences([...base, cndl(12, 100, 102, 99.8, 100.2, 900)], [...zero, 50], cfgD), []);
  // no footprint under it
  assert.deepEqual(findDeltaDivergences([...base, cndl(12, 100, 102, 99.8, 100.2, 3000)], [...zero, null], cfgD), []);
});

test('absorption: a wick through the level is not a break unless closeBreak is off', () => {
  const c = quiet(12);
  c.push(cndl(12, 100, 102, 99.8, 100.2, 3000)); // upper wick, low 99.8
  c.push(cndl(13, 100.3, 100.4, 99.0, 100.0, 2000)); // red, wicks to 99.0 but CLOSES at 100.0, back above 99.8
  c.push(cndl(14, 100.0, 100.2, 99.9, 100.1, 1000));
  c.push(cndl(15, 100.1, 100.2, 99.9, 100.0, 1000));
  const d = [...Array(12).fill(0), 600, -300, 0, 0];
  const first = (cfg) => findDeltaDivergences(c, d, cfg).filter((x) => x.index === 12).map((x) => [x.status, x.confirmIndex]);
  assert.deepEqual(first(cfgD), [['missed', null]]);
  assert.deepEqual(first({ ...cfgD, closeBreak: false }), [['confirmed', 13]]);
  // the same candle closing below the level does confirm
  const closed = c.map((x, i) => (i === 13 ? cndl(13, 100.3, 100.4, 99.0, 99.2, 2000) : x));
  assert.equal(findDeltaDivergences(closed, d, cfgD).find((x) => x.index === 12).status, 'confirmed');
});

test('absorption: waiting, no follow-through, and failed setups', () => {
  const sig = () => [...quiet(12), cndl(12, 100, 102, 99.8, 100.2, 3000)];
  const z = Array(12).fill(0);
  // the signal is the newest candle: still waiting
  assert.equal(findDeltaDivergences(sig(), [...z, 600], cfgD)[0].status, 'pending');
  // three further candles that never break the low: no follow-through
  const calm = [...sig(), cndl(13, 100.2, 100.5, 100, 100.3, 1000), cndl(14, 100.3, 100.5, 100, 100.2, 1000), cndl(15, 100.2, 100.5, 100, 100.4, 1000)];
  assert.equal(findDeltaDivergences(calm, [...z, 600, 0, 0, 0], cfgD)[0].status, 'missed');
  // breaks the low but with a green body or positive delta: not a confirmation
  const weak = [...sig(), cndl(13, 99.5, 100.4, 99.0, 100.3, 1000)];
  assert.equal(findDeltaDivergences(weak, [...z, 600, 200], cfgD)[0].status, 'pending');
  // closes above the wick tip first: the trapped buyers were right after all
  const failed = [...sig(), cndl(13, 100.2, 102.6, 100.1, 102.4, 2000), cndl(14, 102.4, 102.5, 98.0, 98.5, 2000)];
  const got = findDeltaDivergences(failed, [...z, 600, 400, -900], cfgD)[0];
  assert.deepEqual([got.status, got.confirmIndex], ['missed', null]);
  // only candles up to the confirmation matter: later ones never change an earlier verdict
  const conf = [...sig(), cndl(13, 100.1, 100.3, 99.0, 99.2, 2000)];
  const dd = [...z, 600, -300];
  const before = findDeltaDivergences(conf, dd, cfgD);
  const after = findDeltaDivergences([...conf, cndl(14, 99.2, 105, 99, 105, 9e9)], [...dd, 5000], cfgD);
  assert.deepEqual(after, before);
});

test('barContaining finds the chart bar that holds an instant', () => {
  const times = [0, 900, 1800, 7200];
  assert.equal(barContaining(times, 840, 900), 0);
  assert.equal(barContaining(times, 900, 900), 1);
  assert.equal(barContaining(times, 2699, 900), 2);
  assert.equal(barContaining(times, 2700, 900), -1); // in the gap after the 1800 bar
  assert.equal(barContaining(times, 3600, 3600), 2); // a 1h chart holds the 15m candle's last minute
  assert.equal(barContaining(times, -1, 900), -1);
});

test('autoStep follows ATR(14): steady 1.4 ranges give 14 rows of 0.1, and volatility scales it', () => {
  const calm = Array.from({ length: 30 }, (_, i) => minute(i, 100, 100.7, 99.3, 100, 1000));
  assert.equal(autoStep(calm), 0.1);
  const wild = Array.from({ length: 30 }, (_, i) => minute(i, 100, 107, 93, 100, 1000));
  assert.equal(autoStep(wild), 1);
});

test('foldTrailingTick folds Yahoo\'s zero-volume last-trade bar into the forming candle', () => {
  const b = (t, o, h, l, c, v) => ({ time: t, open: o, high: h, low: l, close: c, volume: v });
  const real = [b(0, 10, 11, 9, 10, 100), b(900, 10, 12, 10, 11, 50)];
  const tick = b(900 + 704, 12.5, 12.5, 12.5, 12.5, 0);
  const got = foldTrailingTick([...real, tick], 900);
  assert.equal(got.length, 2);
  assert.deepEqual(got[1], b(900, 10, 12.5, 10, 12.5, 50));
  // the tick's own timestamp no longer matters: two polls give identical bars
  assert.deepEqual(foldTrailingTick([...real, { ...tick, time: 900 + 790 }], 900), got);
  // a real next candle (starts a full interval later) and daily data are untouched
  const next = [...real, b(1800, 11, 11, 11, 11, 5)];
  assert.equal(foldTrailingTick(next, 900), next);
  assert.equal(foldTrailingTick([...real, tick], null).length, 3);
  // thin stock: the tick falls in a minute with no candle at all -> it becomes that candle, on the grid
  const gap = b(900 + 5 * 900 + 94, 12.4, 12.4, 12.4, 12.4, 0);
  const opened = foldTrailingTick([...real, gap], 900);
  assert.equal(opened.length, 3);
  assert.deepEqual(opened[2], { ...gap, time: 900 + 5 * 900 });
  assert.equal(intervalSecs('15m'), 900);
  assert.equal(intervalSecs('60m'), 3600);
  assert.equal(intervalSecs('1h'), 3600);
  assert.equal(intervalSecs('1d'), null);
  assert.equal(intervalSecs('1wk'), null);
});

test('inDeltaView: range presets, custom dates and the minimum delta', () => {
  const day = 86400;
  const newest = 100 * day;
  const dayOf = (t) => new Date(t * 1000).toISOString().slice(0, 10);
  const at = (daysAgo, delta = 500) => ({ time: newest - daysAgo * day, delta });
  const v = (o) => ({ ...DELTA_VIEW_DEFAULTS, ...o });
  assert.ok(inDeltaView(at(3), v({ range: '1w' }), newest, dayOf));
  assert.ok(!inDeltaView(at(9), v({ range: '1w' }), newest, dayOf));
  assert.ok(inDeltaView(at(9), v({ range: '2w' }), newest, dayOf));
  assert.ok(!inDeltaView(at(20), v({ range: '2w' }), newest, dayOf));
  assert.ok(inDeltaView(at(28), v({ range: '1m' }), newest, dayOf));
  assert.ok(!inDeltaView(at(45), v({ range: '1m' }), newest, dayOf));
  assert.ok(inDeltaView(at(45), v({ range: '2m' }), newest, dayOf));
  assert.ok(!inDeltaView(at(70), v({ range: '2m' }), newest, dayOf));
  assert.ok(inDeltaView(at(80), v({ range: '3m' }), newest, dayOf));
  assert.ok(!inDeltaView(at(95), v({ range: '3m' }), newest, dayOf));
  assert.ok(inDeltaView(at(95), v({ range: '6m' }), newest, dayOf));
  // |delta| counts either sign; the bound itself is allowed
  assert.ok(inDeltaView(at(1, -500), v({ minDelta: 500 }), newest, dayOf));
  assert.ok(!inDeltaView(at(1, -499), v({ minDelta: 500 }), newest, dayOf));
  assert.ok(inDeltaView(at(1, 80), v({ minDelta: 0 }), newest, dayOf));
  // custom: inclusive on both ends, and either end may be left open
  const a = at(10), b = at(5), c = at(1);
  const custom = v({ range: 'custom', from: dayOf(a.time), to: dayOf(b.time) });
  assert.deepEqual([a, b, c].map((x) => inDeltaView(x, custom, newest, dayOf)), [true, true, false]);
  assert.ok(inDeltaView(c, v({ range: 'custom', from: dayOf(b.time) }), newest, dayOf));
  assert.ok(inDeltaView(a, v({ range: 'custom', to: dayOf(b.time) }), newest, dayOf));
  assert.ok(inDeltaView(a, v({ range: 'custom' }), newest, dayOf));
});

test('deltaDepthDays: 2 months at least, then 3 or 6 months or a year, custom reaches its start date', () => {
  const now = Date.UTC(2026, 9, 21) / 1000;
  const v = (o) => ({ ...DELTA_VIEW_DEFAULTS, ...o });
  assert.equal(DELTA_VIEW_DEFAULTS.range, '2m');
  for (const range of ['1w', '2w', '1m', '2m']) assert.equal(deltaDepthDays(v({ range }), now), 62);
  assert.equal(deltaDepthDays(v({ range: '3m' }), now), 93);
  assert.equal(deltaDepthDays(v({ range: '6m' }), now), 186);
  assert.equal(deltaDepthDays(v({ range: 'custom' }), now), 62);
  assert.equal(deltaDepthDays(v({ range: 'custom', from: '2026-09-01' }), now), 62);
  assert.equal(deltaDepthDays(v({ range: 'custom', from: '2026-08-01' }), now), 93);
  assert.equal(deltaDepthDays(v({ range: 'custom', from: '2026-05-01' }), now), 186);
  assert.equal(deltaDepthDays(v({ range: 'custom', from: '2025-12-01' }), now), 366);
});

// ── long / short position tool ──────────────────────────────────────────

const pos = (kind, extra = {}) => ({
  id: 'p',
  kind,
  color: '#fff',
  width: 2,
  pts: positionPts(kind, { t: open, p: 100 }, 600, 5, 10),
  ...extra,
});
const pbar = (i, h, l, c) => minute(i, c, h, l, c, 1);

test('positionPts puts target and stop on the correct side', () => {
  const long = pos('long').pts.map((p) => p.p);
  assert.deepEqual(long, [100, 100, 110, 95]);
  const short = pos('short').pts.map((p) => p.p);
  assert.deepEqual(short, [100, 100, 90, 105]);
});

test('positionStats: risk model, ticks and percent', () => {
  const st = positionStats(pos('long'), [], 0.1);
  assert.equal(st.reward, 10);
  assert.equal(st.risk, 5);
  assert.equal(st.rr, 2);
  assert.equal(st.targetTicks, 100);
  assert.equal(st.stopTicks, 50);
  assert.equal(st.targetPct, 10);
  // 1000 account x 25% risk / 5 per unit = 50 units
  assert.equal(st.qty, 50);
  assert.equal(st.status, 'open');
  assert.equal(st.pnl, 0);
  assert.equal(positionStats(pos('long', { account: 10000, lot: 10 }), [], 0.1).qty, 500);
});

test('positionStats: first touch closes the trade; the entry candle itself is ignored', () => {
  const bars = [
    pbar(0, 120, 80, 100), // entry candle: its own extremes do not count
    pbar(1, 104, 99, 103),
    pbar(2, 111, 102, 110), // target
    pbar(3, 100, 90, 92), // later stop is irrelevant
  ];
  const st = positionStats(pos('long'), bars, 0.1);
  assert.equal(st.status, 'target');
  assert.equal(st.pnl, 10 * 50);
  const short = positionStats(pos('short'), bars, 0.1);
  assert.equal(short.status, 'stop'); // bar 2 high 111 >= 105
  assert.equal(short.pnl, -5 * 50);
});

test('positionStats: a candle spanning both levels counts as the stop; open P&L marks to the last close', () => {
  const both = positionStats(pos('long'), [pbar(0, 100, 100, 100), pbar(1, 111, 94, 100)], 0.1);
  assert.equal(both.status, 'stop');
  const open = positionStats(pos('long'), [pbar(0, 100, 100, 100), pbar(1, 103, 99, 102)], 0.1);
  assert.equal(open.status, 'open');
  assert.equal(open.pnl, 2 * 50);
  // candles after the right edge of the box are not part of the trade
  const late = positionStats(pos('long'), [pbar(0, 100, 100, 100), pbar(20, 130, 90, 100)], 0.1);
  assert.equal(late.status, 'open');
});

test('dragPositionHandle keeps the levels on their own side of the entry', () => {
  const d = pos('long');
  const target = dragPositionHandle(d, 2, { t: open, p: 90 });
  assert.ok(target.pts[2].p > 100);
  const stop = dragPositionHandle(d, 3, { t: open, p: 120 });
  assert.ok(stop.pts[3].p < 100);
  const wide = dragPositionHandle(d, 1, { t: open + 5000, p: 777 });
  assert.equal(wide.pts[1].t, open + 5000);
  assert.equal(wide.pts[1].p, 100);
  const entry = dragPositionHandle(d, 0, { t: open - 60, p: 102 });
  assert.deepEqual(
    entry.pts.map((p) => p.p),
    [102, 102, 110, 95],
  );
  assert.equal(entry.pts[2].t, open - 60);
  const shortStop = dragPositionHandle(pos('short'), 3, { t: open, p: 80 });
  assert.ok(shortStop.pts[3].p > 100);
});

test('editPositionLevels rejects levels on the wrong side', () => {
  const d = pos('long');
  assert.equal(editPositionLevels(d, { target: 90 }), d);
  assert.equal(editPositionLevels(d, { target: 120 }).pts[2].p, 120);
  assert.equal(editPositionLevels(d, { stop: Number.NaN }), d);
  assert.equal(editPositionLevels(pos('short'), { stop: 110 }).pts[3].p, 110);
});

// ── cumulative volume delta ───────────────────────────────────────────────
import { anchorKey, closingPrintCandles, computeCvd, nseClosingPrints, signedVolumes } from './cvd.ts';

const minuteOfIst = (t) => Math.floor((wallClock(t, IST) % 86400) / 60);
const dayOfIst = (t) => sessionDay(t, IST);
const nextDay = 86400;

test('nseClosingPrints: the flat last bar at 15:15-15:29 is the close, real trading to 15:29 is not', () => {
  // RELIANCE 2026-10-22 shape: trading to 15:14, nothing, then one flat print at 15:28, then the next day
  const reliance = [
    minute(359, 1189.2, 1189.9, 1188.6, 1189.9, 36494), // 15:14
    minute(373, 1184.5, 1184.5, 1184.5, 1184.5, 872733), // 15:28 closing print
    { ...minute(0, 1190, 1191, 1189, 1190, 1000), time: open + nextDay }, // next day 09:15
  ];
  assert.deepEqual(nseClosingPrints(reliance, minuteOfIst, dayOfIst), [false, true, false]);
  // IKS shape: ordinary bars to 15:29, the last one not flat
  const iks = [minute(373, 1644.4, 1645.5, 1641.5, 1645.5, 506), minute(374, 1635, 1655, 1633.7, 1648, 3107)];
  assert.deepEqual(nseClosingPrints(iks, minuteOfIst, dayOfIst), [false, false]);
  // flat but not the last bar of its day, or the last bar but before 15:15: ordinary
  const flatMid = [minute(373, 10, 10, 10, 10, 5), minute(374, 10, 11, 10, 11, 5)];
  assert.deepEqual(nseClosingPrints(flatMid, minuteOfIst, dayOfIst), [false, false]);
  assert.deepEqual(nseClosingPrints([minute(355, 10, 10, 10, 10, 5)], minuteOfIst, dayOfIst), [false]);
  // Upstox 2026-08-27 shape: zero-volume fillers from 15:15, the print at 15:28, another zero-volume minute after it
  const upstox = [
    minute(359, 1288.6, 1288.8, 1287.5, 1288.5, 39372), // 15:14
    minute(360, 1288.5, 1288.5, 1288.5, 1288.5, 0), // 15:15 filler
    minute(373, 1282.2, 1282.2, 1282.2, 1282.2, 688271), // 15:28 closing print
    minute(374, 1282.2, 1282.2, 1282.2, 1282.2, 0), // 15:29 filler
  ];
  assert.deepEqual(nseClosingPrints(upstox, minuteOfIst, dayOfIst), [false, false, true, true]);
});

test('closingPrintCandles: the last candle made of the print (plus the stray 15:15 tick) is flagged, real trading is not', () => {
  // RELIANCE 2026-10-16: trading to 15:14, a 449-share tick at 15:15, the closing print at 15:28
  const sub = [
    minute(359, 1209, 1210, 1208.6, 1209.7, 45164), // 15:14
    minute(360, 1209.5, 1209.5, 1209.5, 1209.5, 449), // 15:15 stray tick
    minute(373, 1211.2, 1211.2, 1211.2, 1211.2, 403091), // 15:28 closing print
  ];
  const subPrints = nseClosingPrints(sub, minuteOfIst, dayOfIst);
  assert.deepEqual(subPrints, [false, false, true]);
  const candles = [minute(345, 1207, 1210, 1206, 1209.7, 900000), minute(360, 1209.5, 1211.2, 1209.5, 1211.2, 403540)];
  assert.deepEqual(closingPrintCandles(candles, sub, subPrints, 900, minuteOfIst, dayOfIst), [false, true]);
  // before the print arrives the 15:15 candle is the tick alone: not flagged
  assert.deepEqual(closingPrintCandles(candles, sub.slice(0, 2), [false, false], 900, minuteOfIst, dayOfIst), [false, false]);
  // IKS: real minutes to 15:29 under the last candle
  const iksSub = [minute(372, 1644, 1644.6, 1644, 1644, 206), minute(374, 1635, 1655, 1633.7, 1648, 3107)];
  const iks = [minute(360, 1646.8, 1655, 1633.7, 1648, 9000)];
  assert.deepEqual(closingPrintCandles(iks, iksSub, nseClosingPrints(iksSub, minuteOfIst, dayOfIst), 900, minuteOfIst, dayOfIst), [false]);
  // no intrabars loaded: the two-price shape marks it (RELIANCE 2026-08-31), a real candle with wicks does not
  const old = [minute(360, 1294.9, 1294.9, 1277, 1277, 26635062)];
  assert.deepEqual(closingPrintCandles(old, [], [], 900, minuteOfIst, dayOfIst), [true]);
  assert.deepEqual(closingPrintCandles([minute(360, 1290, 1295, 1277, 1280, 1)], [], [], 900, minuteOfIst, dayOfIst), [false]);
});

test('computeCvd: an NSE closing print adds nothing and its candle is missing', () => {
  const sub = [
    minute(344, 10, 11, 10, 11, 100), // 15:04 +100
    minute(358, 11, 11, 10, 10, 40), // 15:18 −40 → 60
    minute(373, 9, 9, 9, 9, 5000), // 15:28 closing print, below the previous close
  ];
  const bars = [minute(330, 10, 11, 10, 10, 140), minute(345, 10, 11, 10, 10, 40), minute(360, 9, 9, 9, 9, 5000)];
  const subPrints = nseClosingPrints(sub, minuteOfIst, dayOfIst);
  const prints = { sub: subPrints, bars: closingPrintCandles(bars, sub, subPrints, 900, minuteOfIst, dayOfIst) };
  assert.deepEqual(prints, { sub: [false, false, true], bars: [false, false, true] });
  const out = computeCvd(bars, sub, 900, () => 'day', undefined, prints);
  assert.equal(out[1].close, 60);
  assert.deepEqual(out[2], { open: 60, high: 60, low: 60, close: 60, missing: true });
  // without it the print counts as 5,000 shares sold (the old behaviour)
  assert.equal(computeCvd(bars, sub, 900, () => 'day')[2].close, 60 - 5000);
});

test('signedVolumes: direction of each bar, flat bars follow the close then the previous sign', () => {
  const out = signedVolumes([
    minute(0, 10, 11, 10, 11, 100), // up
    minute(1, 11, 11, 10, 10, 50), // down
    minute(2, 10, 10, 10, 10, 30), // flat, close equal to previous close: keeps selling
    minute(3, 9, 9, 9, 9, 20), // flat bar below the previous close: selling
  ]);
  assert.deepEqual(out, [100, -50, -30, -20]);
  // flat close above the previous close counts as buying
  assert.deepEqual(signedVolumes([minute(0, 10, 10, 10, 9, 5), minute(1, 11, 11, 11, 11, 7)]), [-5, 7]);
});

test('anchorKey: session, week (Monday) and month', () => {
  assert.equal(anchorKey('2026-10-21', 'session'), '2026-10-21');
  assert.equal(anchorKey('2026-10-21', 'month'), '2026-10');
  assert.equal(anchorKey('2026-10-21', 'week'), '2026-10-19'); // a Wednesday
  assert.equal(anchorKey('2026-10-25', 'week'), '2026-10-19'); // the Sunday before the next Monday
  assert.equal(anchorKey('2026-10-26', 'week'), '2026-10-26');
});

test('computeCvd: running total of intrabar deltas, candle high/low from the path, reset per anchor', () => {
  // two 3-minute chart bars, minutes 0-2 and 3-5
  const sub = [
    minute(0, 10, 11, 10, 11, 100), // +100
    minute(1, 11, 11, 10, 10, 150), // −150 → −50 (low)
    minute(2, 10, 11, 10, 11, 80), // +80 → +30
    minute(3, 11, 11, 10, 10, 20), // −20 → +10
    minute(4, 10, 11, 10, 11, 200), // +200 → +210
    minute(5, 11, 11, 10, 11, 0),
  ];
  const bars = [minute(0, 10, 11, 10, 11, 330), minute(3, 11, 11, 10, 11, 220)];
  const out = computeCvd(bars, sub, 180, () => 'day');
  assert.deepEqual(out[0], { open: 0, high: 100, low: -50, close: 30 });
  assert.deepEqual(out[1], { open: 30, high: 210, low: 10, close: 210 });
  // a new anchor period restarts the total at zero
  const split = computeCvd(bars, sub, 180, (t) => (t < open + 180 ? 'a' : 'b'));
  assert.equal(split[1].open, 0);
  assert.equal(split[1].close, 180);
});

test('computeCvd: a bar with no intrabars is one intrabar of its own', () => {
  const bars = [minute(0, 10, 12, 9, 12, 100), minute(1, 12, 12, 8, 9, 40)];
  const out = computeCvd(bars, [], 60, () => 'day');
  assert.deepEqual(out[0], { open: 0, high: 100, low: 0, close: 100 });
  assert.deepEqual(out[1], { open: 100, high: 100, low: 60, close: 60 });
});

test('computeCvd: inside the loaded intrabars an empty candle adds nothing; before them it stands in for itself', () => {
  const sub = [minute(10, 10, 11, 10, 11, 100), minute(40, 11, 11, 10, 10, 60)];
  const bars = [minute(0, 10, 12, 9, 12, 500), minute(20, 10, 11, 10, 11, 700), minute(40, 11, 11, 10, 10, 60)];
  const out = computeCvd(bars, sub, 600, () => 'day');
  // the first candle is older than every intrabar: its own volume, bought
  assert.equal(out[0].close, 500);
  // the second sits in the loaded range with no intrabars: nothing to count
  assert.equal(out[1].close, 500);
  assert.deepEqual(out[2], { open: 500, high: 500, low: 440, close: 440 });
});

test('computeCvd: outside regular hours adds nothing (closing cross included) and the candle is missing', () => {
  // minutes 0-4 regular; minute 5 is the closing cross (huge volume, closes lower); 6-9 post-market, no volume
  const regular = (t) => t < open + 300;
  const sub = [
    minute(0, 10, 11, 10, 11, 100), // +100
    minute(2, 11, 11, 10, 10, 40), // −40 → 60
    minute(5, 10, 10, 9, 9, 5000), // closing cross: must not count
    minute(6, 9, 9, 9, 9, 0),
  ];
  const bars = [
    minute(0, 10, 11, 10, 10, 140), // 0-4: regular
    minute(5, 10, 10, 9, 9, 5000), // 5-9: post-market candle
  ];
  const out = computeCvd(bars, sub, 300, () => 'day', regular);
  assert.deepEqual(out[0], { open: 0, high: 100, low: 0, close: 60 });
  assert.deepEqual(out[1], { open: 60, high: 60, low: 60, close: 60, missing: true });
  // without the regular-hours filter the cross is counted (the old behaviour)
  assert.equal(computeCvd(bars, sub, 300, () => 'day')[1].close, 60 - 5000);
});

test('computeCvd: a candle older than the intrabars, outside regular hours, is missing rather than faked', () => {
  const regular = (t) => t >= open + 600;
  const sub = [minute(20, 10, 11, 10, 11, 100)];
  const bars = [minute(0, 10, 12, 9, 12, 500), minute(10, 10, 12, 9, 12, 300), minute(20, 10, 11, 10, 11, 100)];
  const out = computeCvd(bars, sub, 600, () => 'day', regular);
  assert.equal(out[0].missing, true);
  assert.equal(out[1].missing, undefined);
  assert.equal(out[1].close, 300); // regular hours, older than the intrabars: stands in for itself
  assert.equal(out[2].close, 400);
});

test('dropSpikeWicks: stray quotes in no-volume extended-hours bars are trimmed, real bars untouched', () => {
  const regular = (t) => t < open;
  const b = (i, o, h, l, c, v = 0) => minute(i + 100, o, h, l, c, v);
  const bars = [
    b(0, 372.2, 372.3, 372.1, 372.2),
    b(1, 372.2, 372.3, 346.7, 372.1), // low 7% under the body
    b(2, 346.5, 372.4, 346.5, 372.2), // open 7% under the previous close
    b(3, 372.2, 380.1, 372.1, 372.4), // high 2% over the body
    b(4, 372.4, 372.6, 372.0, 372.5), // ordinary: untouched
  ];
  const out = dropSpikeWicks(bars, 60, regular);
  assert.ok(out[1].low > 370 && out[1].low <= 372.1);
  assert.equal(out[2].open, 372.1);
  assert.ok(out[2].low > 370);
  assert.ok(out[3].high < 374.5 && out[3].high >= 372.4);
  assert.equal(out[4], bars[4]);
  // bars with volume, regular-hours bars and an unknown interval pass through as is
  const spiky = [b(0, 372, 380, 340, 372, 1000)];
  assert.equal(dropSpikeWicks(spiky, 60, regular), spiky);
  assert.equal(dropSpikeWicks(bars, 60, () => true), bars);
  assert.equal(dropSpikeWicks(bars, null, regular), bars);
});

// ── CVD divergence ────────────────────────────────────────────────────────
import { CVD_DIV_DEFAULTS, findCvdDivergences, intrabarUsable, nearSetup, divergenceSize } from './cvd-divergence.ts';

const divCfg = { ...CVD_DIV_DEFAULTS, pivot: 1, tol: 0 };
/** Candles from their highs (lows one under, closes half under the high). */
const fromHighs = (highs) =>
  highs.map((h, i) => ({ time: open + i * 60, open: h - 0.5, high: h, low: h - 1, close: h - 0.5, volume: 10 }));
/** Candles from their lows (highs one over, closes half over the low). */
const fromLows = (lows) =>
  lows.map((l, i) => ({ time: open + i * 60, open: l + 0.5, high: l + 1, low: l, close: l + 0.5, volume: 10 }));
/** CVD candles spanning [-100, 100] unless `highs` / `lows` say otherwise at an index. */
const cvdOf = (n, highs = {}, lows = {}) =>
  Array.from({ length: n }, (_, i) => ({ open: 0, high: highs[i] ?? 100, low: lows[i] ?? -100, close: 0 }));
const same = (n) => Array(n).fill('day');

test('findCvdDivergences: regular bearish = price higher high, CVD lower high; confirmed by a close under the swing low between', () => {
  const bars = fromHighs([10, 12, 10, 9, 11, 14, 10, 9, 8]);
  const out = findCvdDivergences(bars, cvdOf(9, { 1: 500, 5: 300 }), same(9), [], divCfg);
  assert.equal(out.length, 1);
  const d = out[0];
  assert.equal(d.kind, 'regular-bearish');
  assert.deepEqual([d.i1, d.i2, d.p1, d.p2, d.c1, d.c2], [1, 5, 12, 14, 500, 300]);
  assert.equal(d.knownIndex, 6);
  assert.equal(d.level, 8); // lowest low between the two swings
  assert.equal(d.status, 'confirmed');
  assert.equal(d.confirmIndex, 8); // first close under 8 (7.5), and not before the swing was known
});

test('findCvdDivergences: regular bullish = price lower low, CVD higher low, confirmed by a close over the swing high between', () => {
  const bars = fromLows([10, 8, 10, 11, 9, 7, 10, 11, 12]);
  const out = findCvdDivergences(bars, cvdOf(9, {}, { 1: -100, 5: -50 }), same(9), [], divCfg);
  assert.equal(out.length, 1);
  assert.equal(out[0].kind, 'regular-bullish');
  assert.equal(out[0].level, 12);
  assert.equal(out[0].status, 'confirmed');
  assert.equal(out[0].confirmIndex, 8);
});

test('findCvdDivergences: hidden kinds only when asked; agreeing price and CVD is no divergence', () => {
  const bars = fromHighs([10, 14, 10, 9, 11, 12, 10, 9, 8]); // lower high
  const cvd = cvdOf(9, { 1: 300, 5: 500 }); // CVD higher high
  assert.equal(findCvdDivergences(bars, cvd, same(9), [], divCfg).length, 0);
  const hidden = findCvdDivergences(bars, cvd, same(9), [], { ...divCfg, hidden: true });
  assert.deepEqual(hidden.map((d) => d.kind), ['hidden-bearish']);
  // lower high with CVD also lower: they agree
  assert.equal(findCvdDivergences(bars, cvdOf(9, { 1: 500, 5: 300 }), same(9), [], { ...divCfg, hidden: true }).length, 0);
  // a higher low with a lower CVD low is hidden bullish
  const lows = fromLows([10, 8, 10, 11, 9, 9.5, 10, 11, 12]);
  const hb = findCvdDivergences(lows, cvdOf(9, {}, { 1: -50, 5: -100 }), same(9), [], { ...divCfg, hidden: true });
  assert.deepEqual(hb.map((d) => d.kind), ['hidden-bullish']);
});

test('findCvdDivergences: not across a CVD reset, a gap, an unusable swing, or equal highs', () => {
  const bars = fromHighs([10, 12, 10, 9, 11, 14, 10, 9, 8]);
  const cvd = cvdOf(9, { 1: 500, 5: 300 });
  const split = same(9).map((_, i) => (i < 3 ? 'a' : 'b'));
  assert.equal(findCvdDivergences(bars, cvd, split, [], divCfg).length, 0);
  assert.equal(findCvdDivergences(bars, cvd, same(9), [], { ...divCfg, maxGap: 3 }).length, 0);
  const usable = Array(9).fill(true);
  usable[5] = false;
  assert.equal(findCvdDivergences(bars, cvd, same(9), usable, divCfg).length, 0);
  const missing = cvd.map((c, i) => (i === 1 ? { ...c, missing: true } : c));
  assert.equal(findCvdDivergences(bars, missing, same(9), [], divCfg).length, 0);
  const equal = fromHighs([10, 12, 10, 9, 11, 12.001, 10, 9, 8]);
  assert.equal(findCvdDivergences(equal, cvd, same(9), [], divCfg).length, 0);
});

test('findCvdDivergences: failed when price closes past the second swing, pending until the window plays out', () => {
  const run = (tail) => findCvdDivergences(fromHighs([10, 12, 10, 9, 11, 14, ...tail]), cvdOf(6 + tail.length, { 1: 500, 5: 300 }), same(6 + tail.length), [], divCfg)[0];
  assert.equal(run([10, 15.5, 16]).status, 'failed'); // closed above 14
  assert.equal(run([10, 9.5]).status, 'pending'); // nothing decided yet, window still open
  const long = run([10, 9.6, 9.7, 9.8, 9.6, 9.7, 9.8, 9.6, 9.7, 9.8, 9.9, 9.9, 9.9]);
  assert.equal(long.status, 'failed'); // window over without a close under 8
});

test('findCvdDivergences: a prefix of the candles gives exactly the divergences already knowable (no look-ahead)', () => {
  const bars = fromHighs([10, 12, 10, 9, 11, 14, 10, 9, 8]);
  const cvd = cvdOf(9, { 1: 500, 5: 300 });
  for (let k = 0; k <= bars.length; k += 1) {
    const part = findCvdDivergences(bars.slice(0, k), cvd.slice(0, k), same(k), [], divCfg);
    assert.equal(part.length, k > 6 ? 1 : 0, `prefix ${k}`); // swing at 5 is known once candle 6 has closed
    if (part[0]) assert.ok(part[0].knownIndex <= k - 1);
  }
});

test('findCvdDivergences: a skipped candle (closing print) neither makes a swing nor confirms one; indexes stay chart indexes', () => {
  const cfg2 = { ...divCfg, pivot: 2 };
  // swing highs at 2 and 6; candle 8 is the closing print, the second candle right of 6
  const bars = fromHighs([9, 10, 12, 11, 9, 11, 14, 13, 8]);
  const cvd = cvdOf(9, { 2: 500, 6: 300 });
  assert.equal(findCvdDivergences(bars, cvd, same(9), [], cfg2).length, 1); // the print made the swing
  const skip = [false, false, false, false, false, false, false, false, true];
  assert.equal(findCvdDivergences(bars, cvd, same(9), [], cfg2, skip).length, 0);
  // once a real candle follows the print the swing is made, and every index points at the chart's own candles
  const more = fromHighs([9, 10, 12, 11, 9, 11, 14, 13, 8, 12, 9]);
  const out = findCvdDivergences(more, cvdOf(11, { 2: 500, 6: 300 }), same(11), [], cfg2, [...skip, false, false]);
  assert.equal(out.length, 1);
  assert.deepEqual([out[0].i1, out[0].i2, out[0].ci2, out[0].knownIndex], [2, 6, 6, 9]); // known at 9, not the print
});

test('nearSetup: same direction, signal or confirming candle within the window', () => {
  const bars = fromLows([10, 8, 10, 11, 9, 7, 10, 11, 12]);
  const d = findCvdDivergences(bars, cvdOf(9, {}, { 1: -100, 5: -50 }), same(9), [], divCfg)[0];
  assert.equal(nearSetup(d, [{ chartIndex: 6, confirmChartIndex: null, kind: 'sellers' }], 3), 0);
  assert.equal(nearSetup(d, [{ chartIndex: 6, confirmChartIndex: null, kind: 'buyers' }], 3), null); // wrong way
  assert.equal(nearSetup(d, [{ chartIndex: 20, confirmChartIndex: null, kind: 'sellers' }], 3), null); // too far
  assert.equal(nearSetup(d, [{ chartIndex: 20, confirmChartIndex: 7, kind: 'sellers' }], 3), 0); // via the confirming candle
});

test('intrabarUsable: too few intrabars under a candle is flagged; candles older than the intrabars are not usable', () => {
  const bars = [minute(0, 1, 1, 1, 1, 1), minute(5, 1, 1, 1, 1, 1), minute(10, 1, 1, 1, 1, 1)];
  const sub = Array.from({ length: 8 }, (_, i) => minute(5 + i, 1, 1, 1, 1, 1)); // minutes 5 to 12
  assert.deepEqual(intrabarUsable(bars, sub, 300), [false, true, false]); // 0: older than the intrabars; 5: five bars; 10: only three
});

// ── paper trading ───────────────────────────────────────────────────────
import {
  cancelOrder,
  closePosition,
  equityOf,
  newAccount,
  placeMarket,
  placePending,
  accountCurrency,
  splitAccount,
  pointValue,
  marginUsed,
  updateSettings,
  setBracket,
  updateOrder,
  step as paperStep,
} from './paper.ts';

const pb = (i, o, h, l, c) => ({ time: i * 60, open: o, high: h, low: l, close: c, volume: 1 });

test('paper: market long books P&L and commission on close', () => {
  let s = newAccount(10000, 0.1);
  s = placeMarket(s, 'X', 'buy', 10, 100, 60).state;
  assert.equal(s.positions.X.qty, 10);
  assert.ok(Math.abs(s.cash - 9999) < 1e-9); // 0.1% of 1000
  s = closePosition(s, 'X', 110, 120);
  assert.equal(s.positions.X, undefined);
  assert.equal(s.history.length, 1);
  assert.ok(Math.abs(s.history[0].pnl - (100 - 1 - 1.1)) < 1e-9);
  assert.ok(Math.abs(equityOf(s) - (10000 + 100 - 2.1)) < 1e-9);
});

test('paper: opposite fill flips the position', () => {
  let s = newAccount(10000);
  s = placeMarket(s, 'X', 'buy', 5, 100, 60).state;
  s = placeMarket(s, 'X', 'sell', 8, 90, 120).state;
  assert.equal(s.positions.X.qty, -3);
  assert.equal(s.positions.X.avg, 90);
  assert.equal(s.history[0].pnl, -50);
});

test('paper: limit order fills only on candles after it was placed', () => {
  let s = newAccount(10000);
  const bars = [pb(0, 100, 101, 95, 100), pb(1, 100, 102, 99, 101)];
  // placed after bar 1 closed (since = 120): bar 1's earlier low of 99 must not fill a 98 limit
  s = placePending(s, 'X', 'buy', 'limit', 1, 98, 101, 120).state;
  s = paperStep(s, 'X', bars, 60);
  assert.equal(s.orders.length, 1);
  s = paperStep(s, 'X', [...bars, pb(2, 100, 100, 97, 99)], 60);
  assert.equal(s.orders.length, 0);
  assert.equal(s.positions.X.avg, 98);
});

test('paper: stop and target trigger; stop wins when one candle hits both', () => {
  let s = newAccount(10000);
  s = placeMarket(s, 'X', 'buy', 1, 100, 60, { sl: 95, tp: 110 }).state;
  const both = [pb(0, 100, 100, 100, 100), pb(2, 100, 112, 94, 100)];
  const r = paperStep(s, 'X', both, 60);
  assert.equal(r.history[0].reason, 'sl');
  assert.equal(r.history[0].exit, 95);
  const up = paperStep(s, 'X', [pb(0, 100, 100, 100, 100), pb(2, 101, 111, 100, 109)], 60);
  assert.equal(up.history[0].reason, 'tp');
});

test('paper: NQ futures are worth $20 a point per contract', () => {
  let s = newAccount(200000);
  s = placeMarket(s, 'NQ=F', 'buy', 1, 26000, 60).state;
  s = closePosition(s, 'NQ=F', 26010, 120);
  assert.equal(s.history[0].pnl, 200); // 10 points × $20 × 1 contract
  // futures tie up a per-contract margin (NQ $30k), not value ÷ 5 ($104k)
  assert.ok(!placeMarket(newAccount(30000), 'NQ=F', 'buy', 1, 26000, 0).error);
  assert.match(placeMarket(newAccount(29999), 'NQ=F', 'buy', 1, 26000, 0).error, /margin/);
  assert.match(placeMarket(newAccount(299999), 'NQ=F', 'buy', 10, 26000, 0).error, /margin/);
  assert.ok(!placeMarket(newAccount(300000), 'NQ=F', 'buy', 10, 26000, 0).error);
  // the margin is editable per root
  const custom = updateSettings(newAccount(20000), 20000, 0, { futures: { NQ: 20000 } });
  assert.ok(!placeMarket(custom, 'NQ=F', 'buy', 1, 26000, 0).error);
  assert.equal(marginUsed(placeMarket(newAccount(1e6), 'MNQ=F', 'buy', 4, 26000, 0).state), 12000);
  assert.equal(pointValue('MNQ=F'), 2);
  assert.equal(pointValue('RELIANCE.NS'), 1);
});

test('paper: NSE futures trade in lots with a % of value as margin', () => {
  // NIFTY: 65 units a lot; 1 lot at 26,000 = ₹16.9 lakh, 12 % margin = ₹2,02,800
  let s = newAccount(300000);
  s = placeMarket(s, 'NIFTY1!.NFO', 'sell', 1, 26000, 60, undefined, 65).state;
  assert.equal(s.positions['NIFTY1!.NFO'].pv, 65);
  assert.ok(Math.abs(marginUsed(s) - 202800) < 1e-6);
  s = closePosition(s, 'NIFTY1!.NFO', 25990, 120);
  assert.equal(s.history[0].pnl, 650); // 10 points × 65 units
  assert.match(
    placeMarket(newAccount(200000), 'NIFTY1!.NFO', 'buy', 1, 26000, 0, undefined, 65).error,
    /margin/,
  );
  // the % is editable, and a pending order keeps its lot size until it fills
  const low = updateSettings(newAccount(200000), 200000, 0, { nsePct: 10 });
  assert.ok(!placeMarket(low, 'NIFTY1!.NFO', 'buy', 1, 26000, 0, undefined, 65).error);
  let p = placePending(
    newAccount(300000),
    'NIFTY1!.NFO',
    'buy',
    'limit',
    1,
    25990,
    26000,
    120,
    undefined,
    'gtc',
    65,
  ).state;
  p = paperStep(p, 'NIFTY1!.NFO', [pb(2, 26000, 26000, 25980, 25995)], 60);
  assert.equal(p.positions['NIFTY1!.NFO'].pv, 65);
});


test('paper: INR and USD accounts are kept apart, and an old mixed account splits exactly', () => {
  assert.equal(accountCurrency('NIFTY1!.NFO'), 'INR');
  assert.equal(accountCurrency('RELIANCE.NS'), 'INR');
  assert.equal(accountCurrency('^NSEI'), 'INR');
  assert.equal(accountCurrency('NQ=F'), 'USD');
  assert.equal(accountCurrency('AAPL'), 'USD');
  assert.equal(accountCurrency('WHATEVER', 'INR'), 'INR');
  let s = newAccount(500000, 0.1);
  s = placeMarket(s, 'NQ=F', 'buy', 1, 26000, 60).state;
  s = closePosition(s, 'NQ=F', 26010, 120); // +$200 less fees
  s = placeMarket(s, 'NIFTY1!.NFO', 'sell', 1, 26000, 180, undefined, 65).state; // still open
  s = placeMarket(s, 'RELIANCE.NS', 'buy', 10, 1400, 240).state;
  s = closePosition(s, 'RELIANCE.NS', 1390, 300); // −₹100 less fees
  const { USD, INR } = splitAccount(s);
  assert.deepEqual(Object.keys(USD.positions), []);
  assert.deepEqual(Object.keys(INR.positions), ['NIFTY1!.NFO']);
  assert.deepEqual(
    USD.history.map((t) => t.symbol),
    ['NQ=F'],
  );
  assert.deepEqual(
    INR.history.map((t) => t.symbol),
    ['RELIANCE.NS'],
  );
  assert.ok(Math.abs(USD.cash - (500000 + USD.history[0].pnl)) < 1e-6);
  assert.ok(
    Math.abs(INR.cash - (500000 + INR.history[0].pnl - INR.positions['NIFTY1!.NFO'].fees)) < 1e-6,
  );
  // the two halves add back up to the old account's cash
  assert.ok(Math.abs(USD.cash + INR.cash - 500000 - s.cash) < 1e-6);
});


test('paper: validation', () => {
  const s = newAccount(1000);
  assert.ok(placeMarket(s, 'X', 'buy', 1, 100, 0, { sl: 105 }).error);
  assert.ok(placeMarket(s, 'X', 'buy', 100, 100, 0).error); // 10,000 > 5 × 1,000
  // a limit / stop that could never fill is refused when placed, not silently rejected later
  assert.match(placePending(s, 'X', 'buy', 'limit', 100, 99, 100, 0).error, /margin/);
  assert.ok(!placePending(s, 'X', 'buy', 'limit', 10, 99, 100, 0).error);
  assert.ok(placePending(s, 'X', 'buy', 'limit', 1, 105, 100, 0).error);
  assert.ok(setBracket(s, 'X', 90, undefined).error);
  const p = placePending(s, 'X', 'sell', 'stop', 1, 90, 100, 0).state;
  assert.equal(cancelOrder(p, p.orders[0].id).orders.length, 0);
});

test('paper: day orders expire, every ending is logged, orders can be modified', () => {
  let s = newAccount(10000);
  s = placePending(s, 'X', 'buy', 'limit', 1, 90, 100, 60, undefined, 'day').state;
  assert.equal(s.orders[0].expires, 60 + 86400);
  const late = paperStep(s, 'X', [pb(0, 100, 100, 100, 100), pb(1500, 100, 101, 99, 100)], 60);
  assert.equal(late.orders.length, 0);
  assert.equal(late.log[0].status, 'expired');
  const c = cancelOrder(s, s.orders[0].id, 70);
  assert.equal(c.log[0].status, 'cancelled');
  const m = updateOrder(s, s.orders[0].id, { price: 95, qty: 3, tp: 110, tif: 'gtc' }, 100);
  assert.equal(m.state.orders[0].price, 95);
  assert.equal(m.state.orders[0].expires, undefined);
  assert.ok(updateOrder(s, s.orders[0].id, { price: 105 }, 100).error); // buy limit above market
  const f = paperStep(placePending(newAccount(10000), 'X', 'buy', 'limit', 1, 95, 100, 60).state, 'X', [pb(0, 100, 100, 100, 100), pb(1, 100, 100, 94, 99)], 60);
  assert.equal(f.log[0].status, 'filled');
});

test('backfillOpeningVolume gives a zero-volume 09:15 bar the daily total minus the rest', () => {
  const day = (t) => sessionDay(t, IST);
  const bar = (i, v) => ({ time: open + i * 300, open: 1, high: 1, low: 1, close: 1, volume: v });
  const bars = [bar(0, 0), bar(1, 200), bar(2, 300)];
  const daily = [{ time: open, open: 0, high: 0, low: 0, close: 0, volume: 800 }];
  const got = backfillOpeningVolume(bars, daily, day);
  assert.equal(got[0].volume, 300);
  assert.equal(got[1].volume, 200);
  assert.equal(bars[0].volume, 0, 'input is not mutated');
  // opening bar already has volume, no daily volume, or an implausible remainder: untouched
  assert.equal(backfillOpeningVolume([bar(0, 50), bar(1, 200)], daily, day)[0].volume, 50);
  assert.equal(backfillOpeningVolume(bars, [], day), bars);
  const huge = [{ ...daily[0], volume: 10_000 }];
  assert.equal(backfillOpeningVolume(bars, huge, day), bars);
  const small = [{ ...daily[0], volume: 400 }];
  assert.equal(backfillOpeningVolume(bars, small, day), bars);
});

// --- volumetric fair value gaps ---
const fvgBar = (i, o, h, l, c, v) => ({ time: open + i * 60, open: o, high: h, low: l, close: c, volume: v });
const fvgOff = { ...FVG_DEFAULTS, filter: 'off' };
/** c1 high 10, impulse, c3 low 12 → bullish gap [10, 12]; volumes 20 / 50 / 30. */
const bullGap = () => [
  fvgBar(0, 9, 10, 8, 9.5, 20),
  fvgBar(1, 9.5, 13, 9.5, 12.8, 50),
  fvgBar(2, 12.8, 14, 12, 13.5, 30),
];

test('findFvgs: bullish gap zone and volume split (against = c1 share of the three candles)', () => {
  const [g] = findFvgs(bullGap(), fvgOff);
  assert.equal(g.bullish, true);
  assert.equal(g.index, 2);
  assert.deepEqual([g.bottom, g.top], [10, 12]);
  assert.equal(g.volume, 100);
  assert.equal(g.against, 20);
  assert.equal(g.status, 'open');
});

test('findFvgs: overlapping wicks are no gap; bearish mirrors bullish', () => {
  const overlap = bullGap();
  overlap[2] = fvgBar(2, 12.8, 14, 9.9, 13.5, 30);
  assert.equal(findFvgs(overlap, fvgOff).length, 0);
  const bear = [
    fvgBar(0, 11, 12, 10, 10.5, 20),
    fvgBar(1, 10.5, 10.5, 7, 7.2, 50),
    fvgBar(2, 7.2, 8, 6, 6.5, 30),
  ];
  const [g] = findFvgs(bear, fvgOff);
  assert.equal(g.bullish, false);
  assert.deepEqual([g.bottom, g.top], [8, 10]);
  assert.equal(g.against, 20);
});

test('findFvgs: same-type needs three candles pointing the gap\'s way, all accepts mixed', () => {
  const mixed = bullGap();
  mixed[0] = fvgBar(0, 9.5, 10, 8, 9, 20); // red c1
  assert.equal(findFvgs(mixed, fvgOff).length, 0);
  assert.equal(findFvgs(mixed, { ...fvgOff, detection: 'all' }).length, 1);
});

test('findFvgs: tested once price trades back in, invalidated by a close (or a wick) through the far side', () => {
  const base = bullGap();
  const dip = [...base, fvgBar(3, 13.5, 13.6, 11.5, 12.5, 10)]; // low 11.5 enters [10,12]
  const [t] = findFvgs(dip, fvgOff);
  assert.equal(t.status, 'tested');
  assert.equal(t.testedIndex, 3);
  const wickThrough = [...dip, fvgBar(4, 12.5, 12.6, 9.5, 11, 10)]; // wick under 10, close above
  assert.equal(findFvgs(wickThrough, fvgOff)[0].status, 'tested');
  const w = findFvgs(wickThrough, { ...fvgOff, invalidation: 'wick' })[0];
  assert.equal(w.status, 'invalidated');
  assert.equal(w.invalidIndex, 4);
  const closeThrough = [...dip, fvgBar(4, 12.5, 12.6, 9, 9.5, 10)];
  assert.equal(findFvgs(closeThrough, fvgOff)[0].invalidIndex, 4);
});

test('findFvgs: volume filter drops gaps formed on thin volume; no-volume bars are kept with against null', () => {
  const quiet = Array.from({ length: 12 }, (_, i) => fvgBar(i, 9, 9.5, 8.5, 9.2, 100));
  // flat bars overlapping the gap's own candles, so they form no gap with them
  const thin = [...quiet, ...bullGap().map((b, k) => ({ ...b, time: open + (12 + k) * 60 }))];
  assert.equal(findFvgs(thin, { ...FVG_DEFAULTS, filter: 'volume', volumeThreshold: 100 }).length, 0);
  const busy = thin.map((b, i) => (i >= 12 ? { ...b, volume: b.volume * 10 } : b));
  assert.equal(findFvgs(busy, { ...FVG_DEFAULTS, filter: 'volume', volumeThreshold: 100 }).length, 1);
  const none = bullGap().map((b) => ({ ...b, volume: 0 }));
  const [g] = findFvgs(none, FVG_DEFAULTS);
  assert.equal(g.against, null);
});

test('findFvgs: atr filter drops gaps smaller than the multiple of ATR', () => {
  const atrs = [null, 4, 4]; // read at c2, the candle before the gap completes
  // gap is 2 tall; at 0.5 × 4 = 2 it stays, at 1 × 4 it goes
  assert.equal(findFvgs(bullGap(), { ...FVG_DEFAULTS, filter: 'atr', atrMult: 0.5 }, atrs).length, 1);
  assert.equal(findFvgs(bullGap(), { ...FVG_DEFAULTS, filter: 'atr', atrMult: 1 }, atrs).length, 0);
});

test('position keeps its width in candles across an overnight gap', () => {
  const times = [];
  for (let d = 0; d < 2; d += 1) for (let m = 0; m < 375; m += 1) times.push(d * 86400 + 33300 + m * 60);
  const entry = times[360];
  const created = makeTimeAxis(times.slice(0, 361), 60);
  const widthSecs = created.toTime(created.toLogical(entry) + 40) - entry;
  const d = { ...pos('long'), span: 40, pts: positionPts('long', { t: entry, p: 100 }, widthSecs, 5, 10) };
  const later = makeTimeAxis(times, 60);
  assert.equal(positionSpan(d, later), 40);
  assert.ok(positionEnd(d, later) > entry + 3600 * 12);
  const old = { ...d, span: undefined };
  assert.ok(positionSpan(old, later) < 20); // legacy drawing: width as the axis now sees it
});

test('divergenceSize ranks a bigger price and CVD gap higher and is null on a flat CVD', () => {
  const bars = Array.from({ length: 20 }, () => ({ time: 0, open: 100, high: 101, low: 99, close: 100, volume: 1 }));
  const cvd = bars.map((_, i) => ({ open: 0, high: i * 10, low: -i * 10, close: 0 }));
  const mk = (p2, c2) => ({ i1: 5, i2: 15, p1: 100, p2, c1: 0, c2 });
  const small = divergenceSize(mk(99.9, 5), bars, cvd);
  const large = divergenceSize(mk(95, 140), bars, cvd);
  assert.ok(large.score > small.score && large.tier === 'large' && small.tier === 'small');
  assert.equal(divergenceSize(mk(95, 140), bars, bars.map(() => ({ open: 0, high: 0, low: 0, close: 0 }))), null);
});

test('replay forms a coarse candle minute by minute from 1-minute bars', () => {
  const H = 3600;
  const times = [0, H, 2 * H];
  const fine = Array.from({ length: 180 }, (_, i) => ({
    time: i * 60, open: 10 + i, high: 11 + i, low: 9 + i, close: 10.5 + i, volume: 1,
  }));
  const fineTimes = fine.map((b) => b.time);
  const start = startReplayEnd(times, H, fineTimes, 1);
  assert.equal(start, H); // candle 1 not drawn yet
  assert.equal(formingCandle({ time: H, open: 70, high: 70, low: 70, close: 70, volume: 60 }, H, fine, fineTimes, start), null);
  const e1 = nextReplayEnd(times, H, fineTimes, start);
  assert.equal(e1, H + 60); // one minute later
  const c = formingCandle({ time: H, open: 70, high: 99, low: 1, close: 99, volume: 60 }, H, fine, fineTimes, H + 180);
  assert.equal(c.close, 10.5 + 62);
  assert.equal(c.volume, 3);
  assert.equal(c.open, 70);
  // no minute bars at that point: whole candles, as before
  assert.equal(nextReplayEnd(times, H, [], H), nextEnd(times, H, H));
});

// ── GEX: pinned to apps/signal-engine/src/options_trader/gex.py on the same chain ──
test('gex levels match the Python implementation', () => {
  const now = 1793766600; // 2026-11-04 10:00 IST
  const e1 = 1794304800; // 2026-11-10 15:30 IST
  const e2 = 1795514400; // 2026-11-24 15:30 IST
  const row = (expiry, strike, kind, oi, iv) => ({ expiry, strike, kind, oi, iv });
  const rows = [
    row(e1, 24500, 'CE', 3e6, 0.12), row(e1, 24200, 'CE', 2e6, 0.125), row(e1, 24000, 'CE', 1.5e6, 0.13),
    row(e1, 24000, 'PE', 1.2e6, 0.14), row(e1, 23800, 'PE', 2.5e6, 0.15), row(e1, 23500, 'PE', 4e6, 0.17),
    row(e2, 24600, 'CE', 1e6, 0.13), row(e2, 23400, 'PE', 1e6, 0.18),
  ];
  const lv = computeLevels(rows, 24050, now);
  assert.ok(Math.abs(lv.netGex / 4593166687.26451 - 1) < 1e-9);
  assert.ok(Math.abs(lv.flip - 23987.448925655222) < 1e-6);
  assert.deepEqual(lv.callWalls, [24200, 24500, 24600]);
  assert.deepEqual(lv.putWalls, [23800, 23500, 24000]);
  assert.equal(lv.gammaWall, 24200);
  assert.deepEqual(lv.gexLevels, [24500, 23500, 24600, 24000, 23400]);
  assert.ok(Math.abs(lv.range[0] - 23845.47397454288) < 1e-6);
  assert.ok(Math.abs(lv.range[1] - 24254.52602545712) < 1e-6);
});

test('gex: short-all convention has no flip and expired rows are ignored', () => {
  const now = 1793766600;
  const rows = [
    { expiry: now + 86400, strike: 24000, kind: 'CE', oi: 1e6, iv: 0.13 },
    { expiry: now - 60, strike: 23900, kind: 'PE', oi: 9e6, iv: 0.13 },
  ];
  const lv = computeLevels(rows, 24000, now, 'dealer_short_all');
  assert.equal(lv.flip, null);
  assert.ok(lv.netGex < 0);
  assert.deepEqual(lv.strikes.map((s) => s.strike), [24000]);
});

// ── GEX: US chains ──
test('gex: implied vol inverts Black-Scholes', () => {
  for (const kind of ['CE', 'PE']) {
    const price = bsPrice(763, 765, 3 / 365, 0.16, kind, 0.04);
    assert.ok(Math.abs(impliedVol(price, 763, 765, 3 / 365, kind, 0.04) - 0.16) < 1e-6);
  }
  assert.equal(impliedVol(0.01, 763, 700, 3 / 365, 'CE', 0.04), null); // below intrinsic
});

test('gex: put-call parity recovers the spot the options trade off', () => {
  const now = 1793800000;
  const expiry = now + 2 * 86400;
  const t = (expiry - now) / (365 * 86400);
  const spot = 763.3;
  const q = (strike, kind) => {
    const p = bsPrice(spot, strike, t, 0.16, kind, 0.04);
    return { strike, bid: p - 0.05, ask: p + 0.05 };
  };
  const strikes = [755, 760, 765, 770, 775];
  const calls = strikes.map((k) => q(k, 'CE'));
  const puts = strikes.map((k) => q(k, 'PE'));
  // the quote says yesterday's close (754.35); parity finds 763.3
  assert.ok(Math.abs(paritySpot(calls, puts, expiry, 754.35, now) - spot) < 0.01);
  assert.equal(paritySpot(calls.slice(0, 2), puts.slice(0, 2), expiry, 754.35, now), null);
});

test('gex: US rows count 100 shares per contract and expire 16:00 New York', () => {
  // 2026-11-06 is after the US DST change (EST, UTC-5); 2026-10-30 is before it (EDT, UTC-4)
  assert.equal(usExpiryInstant(Date.UTC(2026, 10, 6) / 1000), Date.UTC(2026, 10, 6, 21) / 1000);
  assert.equal(usExpiryInstant(Date.UTC(2026, 9, 30) / 1000), Date.UTC(2026, 9, 30, 20) / 1000);
  const now = 1793800000;
  const expiry = now + 2 * 86400;
  const tally = { mid: 0, last: 0, yahoo: 0 };
  const rows = usRows(
    [{ strike: 765, openInterest: 12, bid: 4.5, ask: 4.7 }, { strike: 770, openInterest: 0, bid: 2, ask: 2.2 }],
    [{ strike: 760, openInterest: 3, lastPrice: 3.1 }],
    expiry,
    763,
    now,
    tally,
  );
  assert.deepEqual(rows.map((r) => [r.strike, r.kind, r.oi, r.r]), [[765, 'CE', 1200, 0.04], [760, 'PE', 300, 0.04]]);
  assert.deepEqual(tally, { mid: 1, last: 1, yahoo: 0 });
});

test('gex: one-day range skips a same-day expiry', () => {
  const now = 1793800000;
  const row = (expiry, kind, iv) => ({ expiry, strike: 24000, kind, oi: 1e6, iv });
  const rows = [row(now + 3600, 'CE', 0.3), row(now + 3600, 'PE', 0.3), row(now + 3 * 86400, 'CE', 0.15), row(now + 3 * 86400, 'PE', 0.15)];
  const [lo, hi] = computeLevels(rows, 24000, now).range;
  assert.ok(Math.abs((hi - lo) / 2 - (24000 * 0.15) / Math.sqrt(252)) < 1e-6);
});

test('gex: money formatting by currency', () => {
  assert.equal(fmtGex(-3.46e9, 'USD'), '−$3.5B');
  assert.equal(fmtGex(4.2e7, 'USD'), '+$42M');
  assert.equal(fmtGex(5.413e10, 'INR'), '+5.4k cr');
});

test('gex: delta is the price slope; call − put delta = 1 (no dividends)', () => {
  const [s, k, t, iv, r] = [100, 105, 30 / 365, 0.25, 0.04];
  for (const kind of ['CE', 'PE']) {
    const h = 0.01;
    const slope = (bsPrice(s + h, k, t, iv, kind, r) - bsPrice(s - h, k, t, iv, kind, r)) / (2 * h);
    assert.ok(Math.abs(bsDelta(s, k, t, iv, kind, r) - slope) < 1e-4, kind);
  }
  assert.ok(Math.abs(bsDelta(s, k, t, iv, 'CE', r) - bsDelta(s, k, t, iv, 'PE', r) - 1) < 1e-9);
});

test('gex: chain activity sums put/call OI and volume, and signs net delta by option type', () => {
  const now = 1_800_000_000;
  const exp = now + 7 * 86400;
  const rows = [
    { expiry: exp, strike: 100, kind: 'CE', oi: 1000, iv: 0.2, volume: 50 },
    { expiry: exp, strike: 100, kind: 'PE', oi: 3000, iv: 0.2, volume: 150 },
    // volume only (no OI, no IV): counts toward volume, never delta
    { expiry: exp, strike: 110, kind: 'PE', oi: 0, iv: 0, volume: 25 },
    // expired: ignored
    { expiry: now - 1, strike: 100, kind: 'CE', oi: 9999, iv: 0.2, volume: 9999 },
  ];
  const a = chainActivity(rows, 100, now);
  assert.deepEqual([a.callOi, a.putOi, a.callVol, a.putVol], [1000, 3000, 50, 175]);
  // ATM: call delta ≈ 0.5, put ≈ −0.5 → 3× the puts make it net short, ≈ (0.5·1000 − 0.5·3000) × 100
  assert.ok(a.netDelta < 0 && Math.abs(a.netDelta + 100_000) < 10_000, String(a.netDelta));
  assert.ok(computeLevels(rows, 100, now).activity.putVol === 175);
});

test('gex: usRows keeps volume-only and IV-less contracts for the ratios, out of GEX', () => {
  const now = 1_800_000_000;
  const exp = now + 7 * 86400;
  const tally = { mid: 0, last: 0, yahoo: 0 };
  const rows = usRows(
    [{ strike: 100, openInterest: 0, volume: 7 }],
    [{ strike: 100, openInterest: 5, volume: 2 }],
    exp,
    100,
    now,
    tally,
  );
  assert.equal(rows.length, 2);
  assert.deepEqual(
    rows.map((r) => [r.kind, r.oi, r.iv, r.volume]),
    [
      ['CE', 0, 0, 700],
      ['PE', 500, 0, 200],
    ],
  );
  assert.equal(computeLevels(rows, 100, now).netGex, 0);
});

test('gex: walls follow TanukiTrade — net GEX on its own side of the HVL, so a put wall can sit above price', () => {
  const now = 1793766600;
  const e = 1795514400;
  const row = (strike, kind, oi, volume = 0) => ({ expiry: e, strike, kind, oi, iv: 0.3, volume });
  // Puts around spot 100, calls well above: the HVL lands near 111, above price.
  const rows = [
    row(95, 'PE', 3e6, 900), row(100, 'PE', 5e6, 100), row(105, 'PE', 3e6, 50),
    row(125, 'CE', 9e6, 10), row(130, 'CE', 9e6, 700),
  ];
  const lv = computeLevels(rows, 100, now);
  assert.ok(lv.flip > 105 && lv.flip < 125, `flip ${lv.flip}`);
  // Put walls: negative net GEX below the HVL, ranked by size — 105 is above price but below the HVL.
  assert.deepEqual([...lv.walls.puts].sort((a, b) => a - b), [95, 100, 105]);
  assert.equal(lv.walls.puts[0], 100);
  assert.ok(lv.walls.calls.every((k) => k > lv.flip));
  assert.deepEqual([...lv.walls.calls].sort((a, b) => a - b), [125, 130]);
  // The older fields are unchanged (recorder, AR strategy, Python parity).
  assert.ok(lv.putWalls.every((k) => k <= 100));
  // Secondary labels.
  assert.equal(tagStrike(lv, 'POI'), 100);
  assert.equal(tagStrike(lv, 'COI'), 125); // tie with 130: the lower strike
  assert.equal(tagStrike(lv, 'PV'), 95);
  assert.equal(tagStrike(lv, 'CV'), 130);
  assert.ok([125, 130].includes(tagStrike(lv, 'D+')));
  assert.ok([95, 100, 105].includes(tagStrike(lv, 'D−')));
  assert.equal(tagStrike(lv, 'cT'), undefined); // transition edges never counted
  // The HVL sits far from any strike here, so it labels none.
  assert.equal(tagStrike(lv, 'HVL'), undefined);
  // Confluence = labels on the strike.
  const at100 = lv.tags.find((t) => t.strike === 100).labels;
  assert.ok(at100.includes('P1') && at100.includes('POI') && at100.includes('AbOI') === false);
  assert.equal(tagCount(lv, 100), at100.length);
  assert.ok(tagCount(lv, 125) >= 3, `125: ${lv.tags.find((t) => t.strike === 125).labels}`);
});

test('gex: confluence words and the wall fallback for older responses', () => {
  assert.equal(confluenceWord(1), null);
  assert.equal(confluenceWord(2), 'Moderate');
  assert.equal(confluenceWord(3), 'Strong');
  assert.equal(confluenceWord(5), 'Exceptional');
  const base = { callWalls: [110, 120], putWalls: [90] };
  assert.deepEqual(chartWalls(base), { calls: [110, 120], puts: [90] });
  assert.deepEqual(chartWalls({ ...base, putWallsAll: [95, 90] }), { calls: [110, 120], puts: [95, 90] });
  assert.deepEqual(chartWalls({ ...base, walls: { calls: [130], puts: [80] } }), { calls: [130], puts: [80] });
  assert.deepEqual(chartWalls(undefined), { calls: [], puts: [] });
});

test('gex: a pre-market chain with blanked open interest is refused', () => {
  // 2026-11-20 pre-market QQQ: 2 of 631 contracts had open interest.
  assert.equal(thinOpenInterest(631, 2), true);
  assert.equal(thinOpenInterest(631, 500), false);
  assert.equal(thinOpenInterest(0, 0), false);
});

test('gex: the flip is found up to 20% away, and a near one is unchanged', () => {
  const now = 1793766600;
  const e = 1795514400; // ~23 days out
  const row = (strike, kind, oi) => ({ expiry: e, strike, kind, oi, iv: 0.3 });
  // Puts around spot, calls ~15% above: total GEX only turns positive well above spot.
  const rows = [row(100, 'PE', 5e6), row(95, 'PE', 3e6), row(105, 'PE', 3e6), row(125, 'CE', 9e6), row(130, 'CE', 9e6)];
  const far = gammaFlip(rows, 100, now, 'dealer_long_calls');
  assert.ok(far != null && far > 108 && far < 120, `flip ${far}`);
  assert.equal(gammaFlip(rows, 100, now, 'dealer_long_calls', 0.08, 161), null); // the old window missed it
  // A flip inside ±8% comes out the same from both sweeps.
  const near = [row(100, 'PE', 5e6), row(104, 'CE', 6e6)];
  const a = gammaFlip(near, 100, now, 'dealer_long_calls');
  const b = gammaFlip(near, 100, now, 'dealer_long_calls', 0.08, 161);
  assert.ok(a != null && Math.abs(a - b) < 1e-9);
});
