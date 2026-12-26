import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arMarket } from './ar.ts';
import { tradeLevel, tradeLocation } from './ar-location.ts';
import { CHART_ONLY_KEYS, traderPart, untestedLive } from './ar-shared.ts';
import { AR_STRATEGY_DEFAULTS, arStrategyDefaults, runArStrategy } from './ar-strategy.ts';
import { oldLevelsAt, usSessionLevelsAt } from './marked-levels.ts';

// `usSessionLevels` (gsRDKji_1yU 12:44: "overnight, Asia and London extremes", value of the prior regular and the
// overnight session) and `oldLevels` (5BVfxjVlwvc 4:21: "the nearest highs and lows on the daily, weekly and 4-hour chart").

const NY = 'America/New_York';
const IST = 'Asia/Kolkata';
const KEYS = ['usSessionLevels', 'oldLevels'];

test('off by default on every market, and never carried to the live trader', () => {
  for (const d of [AR_STRATEGY_DEFAULTS, arStrategyDefaults(IST), arStrategyDefaults(NY)]) for (const k of KEYS) assert.equal(d[k], false, k);
  for (const k of KEYS) {
    assert.ok(CHART_ONLY_KEYS.includes(k), k);
    assert.deepEqual(traderPart({ [k]: true }), {});
    assert.ok(untestedLive({ locVersion: 2, [k]: true }).includes(k));
  }
});

/** NQ-like 15-minute sessions, 18:00–17:00 New York (winter time), Sunday to Thursday evenings from `first`. `price(day, minuteOfDay, k)` → [open, high, low, close]. */
function nq(n, price, first = '2026-01-11T18:00:00-05:00') {
  const bars = [];
  const starts = [];
  for (let d = 0; d < n; d++) {
    const t0 = Date.parse(first) / 1000 + (d + Math.floor(d / 5) * 2) * 86400;
    starts.push(bars.length);
    for (let k = 0; k < 92; k++) {
      const minute = (18 * 60 + k * 15) % 1440;
      const [open, high, low, close] = price(d, minute, k);
      bars.push({ time: t0 + k * 900, open, high, low, close, volume: 100 });
    }
  }
  return { bars, starts };
}
const flat = (p, r = 2) => [p, p + r, p - r, p];
const M = arMarket(NY);
const OPEN = 62; // 09:30 is the 63rd 15-minute candle after 18:00
const us = ({ bars, starts }, d, asOf = starts[d] + OPEN) => usSessionLevelsAt(bars, null, 900, NY, M.sessions, M.window, asOf, 30);
const at = (levels, name) => levels.find((l) => l.name === name)?.price;

/** His 20 January 2026: Asia's high 25,439, and London lower, topping at 25,410. */
const night = (d, m) => {
  if (d === 0) return m >= 570 && m < 960 ? flat(25300, 10) : flat(25500, 10);
  if (m >= 1200) return flat(25400, 39); // Asia 20:00–24:00: 25,361–25,439
  if (m >= 120 && m < 300) return flat(25390, 20); // London 02:00–05:00: 25,370–25,410
  if (m >= 1080) return flat(25380, 5);
  if (m < 570) return flat(25385, 30); // 25,355–25,415
  return flat(25390, 5);
};

test('Asia, London and the night: highs and lows of their own hours; one price is one level', () => {
  const s = nq(2, night);
  const l = us(s, 1);
  assert.equal(at(l, 'Asia high'), 25439);
  assert.equal(at(l, 'Asia low'), 25361);
  assert.equal(at(l, 'London high'), 25410);
  assert.equal(at(l, 'London low'), 25370);
  assert.equal(at(l, 'overnight low'), 25355);
  // the night's high is Asia's: one level, both names
  assert.equal(at(l, 'overnight high'), undefined);
  assert.match(l.find((x) => x.name === 'Asia high').label, /also overnight high/);
});

test('the overnight value area and that of the regular session before: 09:30–16:00 only, not the 23-hour day', () => {
  const l = us(nq(2, night), 1);
  assert.ok(at(l, 'oVAH') <= 25439 && at(l, 'oVAL') >= 25355 && at(l, 'oVAH') > at(l, 'oVAL'));
  // the day before traded at 25,300 in regular hours and at 25,500 at night
  for (const n of ['rVAH', 'rPOC', 'rVAL']) assert.ok(at(l, n) >= 25290 && at(l, n) <= 25310, `${n} ${at(l, n)}`);
  assert.match(l.find((x) => x.name === 'rVAH').label, /^regular session of 01-12$/);
});

test('no look-ahead: nothing from 09:30 on changes the levels', () => {
  const s = nq(2, night);
  const asOf = s.starts[1] + OPEN;
  const moved = s.bars.map((b, i) => (i >= asOf ? { ...b, open: b.open + 500, high: b.high + 900, low: b.low - 900, close: b.close + 500, volume: 1e6 } : b));
  assert.deepEqual(us({ ...s, bars: moved }, 1), us(s, 1));
  const price = s.bars[asOf].open;
  const old = (bars) => oldLevelsAt(bars, 900, NY, asOf, price, 2);
  assert.deepEqual(old(moved), old(s.bars));
});

test('a US stock without extended hours: no Asia, London or overnight level, only the regular session before', () => {
  const s = nq(2, night);
  const keep = s.bars.filter((b) => { const m = new Date((b.time - 5 * 3600) * 1000).getUTCHours() * 60 + new Date((b.time - 5 * 3600) * 1000).getUTCMinutes(); return m >= 570 && m < 960; });
  const half = keep.length / 2;
  const l = usSessionLevelsAt(keep, null, 900, NY, M.sessions, M.window, half, 30);
  assert.deepEqual(l.map((x) => x.name), ['rVAH', 'rPOC', 'rVAL']);
});

test('a stray candle in the daily break (NQ, 15 December 2026) does not run two days together', () => {
  const s = nq(3, (d, m, k) => night(d === 2 ? 1 : 0, m, k));
  const cut = s.starts[2];
  const stray = { ...s.bars[cut - 1], time: s.bars[cut - 1].time + 900 };
  const bars = [...s.bars.slice(0, cut), stray, ...s.bars.slice(cut)];
  const asOf = cut + 1 + OPEN;
  assert.deepEqual(usSessionLevelsAt(bars, null, 900, NY, M.sessions, M.window, asOf, 30), us(s, 2));
  // and in the strategy: that day's own Asia high, not the day before's
  const r = runArStrategy(bars, { timeZone: NY, chartSecs: 900, cfg: { fibZones: false, gammaLocations: false, usSessionLevels: true } });
  const today = r.reads.filter((x) => x.index >= asOf).map((x) => x.checks.location.text);
  assert.ok(today.length && today.every((t) => !/255\d\d\.\d\d/.test(t)), today[0]);
});

/** A US stock with extended hours, 15-minute candles 04:00–20:00 New York, weekdays from Mon 12 Jan 2026; `vol(minute)`. */
function stock(n, vol = (m) => (m >= 570 && m < 960 ? 100 : 0)) {
  const bars = [];
  for (let d = 0; d < n; d++) {
    const t0 = Date.parse('2026-01-12T04:00:00-05:00') / 1000 + (d + Math.floor(d / 5) * 2) * 86400;
    for (let k = 0; k < 64; k++) {
      const m = 240 + k * 15;
      const p = m < 300 ? 90 : m < 570 ? 95 : m < 960 ? 100 : m < 1080 ? 104 : 120; // 120: the evening 18:00–20:00
      bars.push({ time: t0 + k * 900, open: p, high: p + 1, low: p - 1, close: p, volume: vol(m) });
    }
  }
  return bars;
}

test('a US stock with extended hours: no London from 04:00–05:00, the night is the pre-market, no value area without volume', () => {
  const read = (bars) => usSessionLevelsAt(bars, null, 900, NY, M.sessions, M.window, 64 + 22, 30);
  const l = read(stock(2));
  assert.ok(l.every((x) => !/Asia|London/.test(x.name + x.label)), JSON.stringify(l));
  assert.equal(at(l, 'overnight high'), 96); // not the 121 of the evening before
  assert.equal(at(l, 'overnight low'), 89);
  assert.ok(l.every((x) => !/^o(VAH|POC|VAL)$/.test(x.name)), 'pre-market candles carry no volume, so there is no value area');
  assert.ok(at(l, 'rVAH') <= 101 && at(l, 'rVAL') >= 99);
  // with volume there is one
  // with volume there is one (its top here is the night's high: one level, both names)
  assert.ok(read(stock(2, () => 100)).some((x) => /oVAH/.test(x.name + x.label) && x.price <= 96));
});

test('a holiday with half a regular session is passed over: the value area is the last full one', () => {
  // Fri 16 Jan full at 25,300; Mon 19 Jan (US holiday) stops at 13:00 at 25,700; read on Tue 20 Jan
  const s = nq(7, (d, m, k) => (d === 5 && m >= 570 && m < 960 ? flat(25700, 10) : night(d === 6 ? 1 : 0, m, k)));
  const bars = s.bars.filter((_, i) => i < s.starts[5] + OPEN + 14 || i >= s.starts[6]);
  const asOf = bars.length - 92 + OPEN;
  const l = usSessionLevelsAt(bars, null, 900, NY, M.sessions, M.window, asOf, 30);
  assert.ok(at(l, 'rVAH') <= 25310, `${at(l, 'rVAH')}`);
  assert.match(l.find((x) => x.name === 'rVAH').label, /01-16$/);
});

test('a trading halt over an hour does not mark the day again', () => {
  // day 3 falls to 80 in the morning, halts from 11:00 to 12:30 and trades on just above that low
  const from = 128 + 22;
  const bars = stock(3).filter((_, i) => !(i >= 128 + 28 && i < 128 + 34));
  bars.forEach((b, i) => {
    if (i >= from && i < 128 + 28) [b.open, b.high, b.low, b.close] = [86, 87, 80, 86];
    else if (i >= 128 + 28) [b.open, b.high, b.low, b.close] = [86, 87, 85, 86];
  });
  const r = runArStrategy(bars, { timeZone: NY, chartSecs: 900, cfg: { fibZones: false, gammaLocations: false, usSessionLevels: true } });
  const texts = r.reads.filter((x) => x.index >= 128 + 28 && x.index < 128 + 42).map((x) => x.checks.location.text);
  // the night's low is the pre-market's 89, not the morning's 80
  assert.ok(texts.some((t) => /US session level overnight low 89\.00/.test(t)), texts.join('\n'));
  assert.ok(texts.every((t) => !/ 80\.00/.test(t)), texts.find((t) => / 80\.00/.test(t)));
});

// ── older highs and lows ──

/** One [low, high] per session: the session trades across the whole range. */
const ranges = (list) => nq(list.length, (d, _m, k) => { const [lo, hi] = list[d]; const p = lo + ((hi - lo) * (k % 4)) / 3; return [p, Math.min(hi, p + 1), Math.max(lo, p - 1), p]; });
const old = (s, d, price) => oldLevelsAt(s.bars, 900, NY, s.starts[d] + OPEN, price, 2);

test('the nearest daily high above and low below that price has not taken since; yesterday’s are not repeated', () => {
  //                   Mon         Tue: high    Wed: low    Thu         Fri = yesterday  Mon = today
  const s = ranges([[100, 110], [102, 130], [80, 112], [95, 118], [98, 116], [104, 108]]);
  const l = old(s, 5, 106);
  assert.equal(at(l, 'daily high'), 118); // Thursday's: above Wednesday's, and Friday stayed under it
  assert.ok(l.every((x) => x.price !== 116 && x.price !== 98), 'yesterday’s own high and low');
  // the week's own extremes are further away: Tuesday's high and Wednesday's low
  assert.ok(l.some((x) => x.price === 80 && /low/.test(x.name)));
});

test('a high that has been traded through since is gone, the next one takes its place', () => {
  const s = ranges([[100, 110], [102, 130], [80, 112], [95, 118], [98, 119], [104, 108]]);
  const l = old(s, 5, 106);
  assert.ok(l.every((x) => x.price !== 118));
  assert.equal(at(l, 'daily high'), 130);
});

test('weekly: a finished week above the one before it, never the running week', () => {
  const calm = (n, lo, hi) => Array(n).fill([lo, hi]);
  const s = ranges([...calm(5, 100, 110), [100, 110], [100, 140], ...calm(3, 100, 120), [100, 118], [100, 135], [100, 116], [100, 112]]);
  const l = old(s, 13, 105);
  assert.equal(at(l, 'weekly high'), 140); // week 2
  assert.equal(at(l, 'daily high'), 135); // this week's Tuesday: a daily high, not a weekly one
});

test('MCX trades 09:00–23:30 India time: the evening belongs to its own day, and yesterday’s high is not "older"', () => {
  const bars = [];
  // Mon 2 Nov 2026 on: Wed high 130, Fri daytime high 125 (yesterday, seen from Monday), Fri evening 118
  const highs = [110, 112, 130, 115, 125];
  for (let d = 0; d < 6; d++) {
    const t0 = Date.parse('2026-11-02T09:00:00+05:30') / 1000 + (d + (d > 4 ? 2 : 0)) * 86400;
    for (let k = 0; k < 58; k++) bars.push({ time: t0 + k * 900, open: 105, high: k === 10 ? (highs[d] ?? 108) : 106, low: 100, close: 105, volume: 10 });
  }
  const l = oldLevelsAt(bars, 900, IST, 5 * 58, 105, 2);
  assert.ok(l.every((x) => x.price !== 125), JSON.stringify(l));
  const daily = l.find((x) => x.price === 130);
  assert.match(daily.label, /^11-04/);
});

test('4-hour: a high made after 18:00 belongs to the previous session, with its own date', () => {
  // the 16:00 four-hour candle runs across the 17:00–18:00 break; the peak is at 18:30 on the evening that starts yesterday
  const s = nq(9, (d, m, k) => (d === 7 && k === 2 ? [150, 160, 149, 150] : flat(100 + ((d * 7 + Math.floor(k / 8)) % 6) * 2, 2)));
  const l = oldLevelsAt(s.bars, 900, NY, s.starts[8] + OPEN, 105, 2);
  assert.ok(l.every((x) => x.price !== 160), JSON.stringify(l));
});

// ── in the strategy ──

/** Tick footprints coloured by each candle: buyers on a green one, sellers on a red one. */
const footprintsOf = (bars) =>
  bars.map((b) => {
    const d = (b.close >= b.open ? 1 : -1) * 40;
    return { poc: 0, levels: [{ price: b.close, bid: (100 - d) / 2, ask: (100 + d) / 2 }], delta: d, total: 100, step: 1, source: 'ticks' };
  });
const only = { fibZones: false, gammaLocations: false };
const loose = { ...only, envRule: 'efficiency', sideways: 'warn', gammaCounter: 'warn', entry: 'close', minRR: 0.1, targetR: 0, allowWarnings: true, compress: 0, minVolume: 0 };

/** The last day: London's low is 25,000 and stays the night's; after the open price falls to it, sellers fail, buyers close it up. */
function londonDay() {
  const path = [25060, 25045, 25030, 25015, 25006, 25001, 25012, 25030, 25050, 25065, 25075];
  let prev = 25070;
  return nq(8, (d, m, k) => {
    if (d < 7) return flat(25100 + (k % 7) * 4, 6);
    if (m >= 120 && m < 300) return [25050, 25060, 25000, 25050];
    if (k < OPEN) return flat(25070, 8);
    const c = path[Math.min(k - OPEN, path.length - 1)];
    const bar = [prev, Math.max(prev, c) + 1, Math.min(prev, c) - 1, c];
    prev = c;
    return bar;
  });
}

test('a long at the London low: source, name and target; nothing of it before 09:30', () => {
  const { bars, starts } = londonDay();
  const r = runArStrategy(bars, { timeZone: NY, chartSecs: 900, footprints: footprintsOf(bars), cfg: { ...loose, usSessionLevels: true } });
  const t = r.trades.find((x) => x.entryIndex >= starts[7]);
  assert.ok(t, JSON.stringify(r.skips.slice(-6)));
  assert.equal(t.source, 'us');
  assert.equal(t.dir, 'long');
  assert.match(t.location, /^US session level London low 25000\.00/);
  assert.deepEqual(tradeLocation(t), { source: 'us', where: t.location.slice('US session level '.length) });
  assert.deepEqual(tradeLevel(t), { source: 'us', name: 'London low', price: 25000 });
  assert.ok(t.target > t.entry);
  const early = r.reads.filter((x) => x.index >= starts[7] && x.index < starts[7] + OPEN);
  assert.ok(early.every((x) => !/US session level/.test(x.checks.location.text)));
});

test('a close through the level cancels the long, and the level is then watched from below', () => {
  const s = londonDay();
  const from = s.starts[7] + OPEN;
  const bars = s.bars.map((b, i) => (i < from + 5 ? b : { ...b, open: i === from + 5 ? b.open : 24900, high: i === from + 5 ? b.high : 24905, low: 24895, close: 24900 }));
  const r = runArStrategy(bars, { timeZone: NY, chartSecs: 900, footprints: footprintsOf(bars), cfg: { ...loose, usSessionLevels: true } });
  const texts = r.reads.filter((x) => x.index >= from).map((x) => x.checks.location.text);
  assert.ok(r.trades.every((t) => t.entryIndex < from || t.dir !== 'long'));
  assert.ok(texts.some((t) => /London low .*long idea cancelled/.test(t)), texts.join('\n'));
  assert.ok(texts.some((t) => /London low .*short if buyers fail there/.test(t)), texts.join('\n'));
});

/** NSE-like 15-minute sessions (09:15–15:30 India time), one [low, high] each. */
function nse(list) {
  const bars = [];
  let day = Date.parse('2026-11-02T09:15:00+05:30') / 1000;
  for (const [lo, hi] of list) {
    while ([0, 6].includes(new Date(day * 1000).getUTCDay())) day += 86400;
    for (let k = 0; k < 25; k++) {
      const p = lo + ((hi - lo) * (k % 5)) / 5;
      bars.push({ time: day + k * 900, open: p, high: p + (hi - lo) / 5, low: p, close: p + (hi - lo) / 5, volume: 100 });
    }
    day += 86400;
  }
  return bars;
}
const same = (a, b) => { for (const k of ['trades', 'skips', 'reads', 'ends', 'pending']) assert.deepEqual(a[k], b[k], k); };

test('NSE: the US levels do nothing, alone or side by side; the older highs and lows do work there', () => {
  const bars = nse([[100, 110], [102, 130], [80, 112], [95, 118], [98, 116], [104, 108]]);
  const run = (cfg) => runArStrategy(bars, { timeZone: IST, chartSecs: 900, footprints: footprintsOf(bars), cfg: { ...only, sessionLevels: 'on', sessionInsideFib: false, ...cfg } });
  for (const p of [false, true]) same(run({ parallelZones: p, usSessionLevels: true }), run({ parallelZones: p }));
  const alone = runArStrategy(bars, { timeZone: IST, chartSecs: 900, cfg: { ...only, oldLevels: true } });
  assert.ok(alone.reads.some((r) => /older level (daily|weekly) (high|low)/.test(r.checks.location.text)), alone.reads.at(-1)?.checks.location.text);
});

test('absent, off or a stray value: identical trades, skips, reads and ends; side by side the others keep theirs', () => {
  const { bars } = londonDay();
  const run = (cfg) => runArStrategy(bars, { timeZone: NY, chartSecs: 900, footprints: footprintsOf(bars), cfg: { ...loose, sessionLevels: 'on', sessionInsideFib: false, ...cfg } });
  for (const base of [{}, { parallelZones: true, levelFailure: true }]) {
    const without = run(base);
    for (const v of [false, 'on', 1, null]) same(run({ ...base, usSessionLevels: v, oldLevels: v }), without);
  }
  const wide = { parallelZones: true, allowOverlap: true };
  const key = (t) => [t.source, t.entryIndex, t.entry, t.exit].join();
  const on = run({ ...wide, usSessionLevels: true, oldLevels: true }).trades;
  assert.ok(on.some((t) => t.source === 'us'), 'the switch does something here');
  assert.deepEqual(on.filter((t) => t.source !== 'us' && t.source !== 'old').map(key), run(wide).trades.map(key));
});
