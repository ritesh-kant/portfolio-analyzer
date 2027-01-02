import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isNseTradingDay, previousTradingDay } from '../../ar-trader/calendar.ts';
import { Book, accountView, crosses, exitOf, fiveMinute, resolveCfg, sessionOpen } from '../../ar-trader/core.ts';
import { decodeFeed, encodeFeed } from '../../ar-trader/proto.ts';
import { synthesizeFeed } from '../../ar-trader/replay-feed.ts';
import { checkSession } from '../../ar-trader/replay-check.ts';
import { controlCfg } from '../../ar-trader/store.ts';
import { alertText, daySummary } from '../../ar-trader/telegram.ts';
import { Trader } from '../../ar-trader/trader.ts';
import { CHART_ONLY_KEYS, cleanCfg, goesPastTarget, refusedLive, untestedLive } from './ar-shared.ts';
import { arAutoStatusLine } from './ar-auto.ts';
import { openMoney, tradeMoney } from './ar-money.ts';

// The AR auto paper trader (apps/web/ar-trader/): feed decoding, candles, the paper book and the replay check.
// The end-to-end check on real sessions is `node ar-trader/main.ts --replay DAY` + `ar-trader/replay-check.ts`.

const DAY = '2026-11-26';
const OPEN = sessionOpen(DAY);
const contract = { symbol: 'NIFTY26DECFUT.NFO', key: 'NSE_FO|58875', expiry: '2026-12-29', lotSize: 65, tickSize: 0.1 };
const cfg = resolveCfg(null);

test('ar-trader proto: a full-mode update round-trips through the V3 wire format', () => {
  const m = {
    ltpc: { ltp: 25895.9, ltt: 1795681830500, ltq: 75, cp: 25800.1 },
    quotes: [{ bidQ: 150, bidP: 25895.8, askQ: 225, askP: 25896 }],
    ohlc: [
      { interval: 'I1', open: 25890, high: 25897.5, low: 25889.2, close: 25895.9, vol: 12345, ts: 1795681800000 },
      { interval: '1d', open: 25700, high: 25950, low: 25690, close: 25895.9, vol: 6789012, ts: 1795656600000 },
    ],
    vtt: 6789012,
    atp: 25812.34,
  };
  const msg = decodeFeed(encodeFeed('NSE_FO|58875', m, 1795681831000));
  assert.equal(msg.type, 'live_feed');
  assert.equal(msg.currentTs, 1795681831000);
  assert.deepEqual(msg.feeds['NSE_FO|58875'], m);
});

// A real live_feed frame (NIFTY future, 2026-11-30 09:57): it carries an EMPTY optionGreeks message and oi/tbq/tsq,
// which the decoder skips. A skip bug (`pos += varint()`) rewound the reader there and lost ~80% of that day's frames.
const REAL_FRAME = 'CAESzAIKDE5TRV9GT3w1ODg3NRK7AhK2AgqzAgobCWZmZmbGSdlAEKG/3tWiNBhBITMzMzPTGNlAEn8KFwjDARFmZmZmxknZQBhBIZqZmZn5StlAChgIhgMRAAAAAMBJ2UAYggEhAAAAAABL2UAKGAiCARGamZmZeUnZQBiCASFmZmZmBkvZQAoXCEERZmZmZiZJ2UAYjAYhzczMzAxL2UAKFwhBEQAAAAAASdlAGIQCITMzMzMTS9lAGgAiaQozCgIxZBEAAAAAgC/ZQBkAAAAAAFzZQCHNzMzMTCzZQClmZmZmxknZQDDQ/0w4wOjIxKI0CjIKAkkxEQAAAADASdlAGQAAAACATdlAIQAAAADASdlAKWZmZmYmS9lAMPI5OOC12tWiNCnhehSuB0bZQDDQ/0w5AAAAoNiIZ0FJAAAAAGibEEFRAAAAACBIEEEgARiT097VojQ=';

test('ar-trader proto: a real Upstox frame with skipped fields (empty optionGreeks, oi) decodes fully', () => {
  const msg = decodeFeed(new Uint8Array(Buffer.from(REAL_FRAME, 'base64')));
  const m = msg.feeds['NSE_FO|58875'];
  assert.ok(m, 'the NIFTY feed is decoded');
  assert.ok(m.ltpc && m.ltpc.ltp > 25000 && m.ltpc.ltt > 1796000000000);
  assert.equal(m.quotes.length, 5);
  assert.ok(m.vtt > 0, 'total volume (needed to store a tick) is read after the skipped optionGreeks');
  assert.ok(m.ohlc.some((c) => c.interval === 'I1' && c.ts > 0));
  assert.ok(msg.currentTs > 1796000000000);
});

test('ar-trader: 5-minute candles from 1-minute ones are anchored at 09:15 IST', () => {
  const m = (k, o, h, l, c, v) => ({ time: OPEN + k * 60, open: o, high: h, low: l, close: c, volume: v });
  const bars = fiveMinute([m(0, 10, 12, 9, 11, 5), m(4, 11, 15, 10, 14, 7), m(5, 14, 14, 13, 13, 1), m(7, 13, 16, 12, 16, 2)]);
  assert.deepEqual(bars, [
    { time: OPEN, open: 10, high: 15, low: 9, close: 14, volume: 12 },
    { time: OPEN + 300, open: 14, high: 16, low: 12, close: 16, volume: 3 },
  ]);
});

/** A minimal strategy run: candles every 5 minutes from 09:15, and the result the strategy would give. */
function fakeRun({ n = 10, trades = [], pending = null, skips = [], formingLast = false } = {}) {
  const bars = Array.from({ length: n }, (_, i) => ({ time: OPEN + i * 300, open: 100, high: 101, low: 99, close: 100, volume: 1 }));
  const reads = bars.map((_, index) => ({ index, tradeId: null, checks: { environment: { state: 'pass', text: 'env' }, location: { state: 'pass', text: 'loc' }, path: { state: 'pass', text: 'path' }, confirmation: { state: 'pass', text: 'conf' } } }));
  return { bars, footprints: [], formingLast, firstToday: 0, tickCandles: 0, result: { reads, trades, skips, pending } };
}
const trade = (over = {}) => ({
  id: 1, dir: 'long', touchIndex: 1, confirmIndex: 2, entryIndex: 3, entry: 100, stop: 98, target: 106, exitIndex: null, exit: null,
  outcome: 'open', stopNow: 98, stopMoves: [], breakevenAt: null, points: null, r: null, warnings: [], stack: null, entryRule: 'mid',
  flow: null, gamma: null, ...over,
});
const ctx = (over = {}) => ({ nowMs: (OPEN + 3600) * 1000, account: 'test', day: DAY, contract, cfg, lots: 1, enabled: true, bookFromS: OPEN, ...over });

test('ar-trader book: order → fill → stop moves → exit, P&L = points × lots × lot size', () => {
  const book = new Book();
  const pending = { dir: 'long', limit: 100, stop: 98, target: 106, confirmIndex: 2, until: 5, rule: 'mid', warnings: ['path warns'] };
  let r = book.apply(fakeRun({ n: 3, pending }), ctx());
  const t = book.list()[0];
  assert.equal(t.key, `NIFTY:${OPEN + 600}:long`);
  assert.equal(t.status, 'working');
  assert.equal(t.qty, 65);
  assert.equal(t.orderUntil, OPEN + 600 + 3 * 300);
  assert.equal(t.checklist.location.text, 'loc');
  assert.deepEqual(r.changes[0].events.map((e) => e.kind), ['order']);

  // filled on candle 3; candle 4 (complete) moved the stop to breakeven; candle 5 (forming) proposes a trail
  const moves = [{ index: 4, price: 100, why: 'breakeven' }, { index: 5, price: 101, why: 'trail' }];
  r = book.apply(fakeRun({ n: 6, formingLast: true, trades: [trade({ stopMoves: moves, stopNow: 101, source: 'session', location: 'session level PDL 98.00 (previous session)' })] }), ctx());
  assert.equal(t.status, 'open');
  assert.equal(t.entryTime, OPEN + 900);
  assert.deepEqual([t.source, t.location], ['session', 'session level PDL 98.00 (previous session)'], 'the location the strategy traded');
  assert.deepEqual(t.stopMoves.map((m) => m.price), [100], 'the forming candle has not decided its move yet');
  assert.equal(t.stopNow, 100);
  assert.deepEqual(r.changes[0].events.map((e) => e.kind), ['fill', 'stop']);
  assert.equal(crosses(book, 99.9, DAY), true, 'a trade through the stop re-runs at once');
  assert.equal(crosses(book, 103, DAY), false);

  r = book.apply(fakeRun({ n: 7, trades: [trade({ stopMoves: moves, stopNow: 101, exitIndex: 6, exit: 101, outcome: 'trail', points: 1, r: 0.5 })] }), ctx());
  assert.equal(t.status, 'closed');
  assert.equal(t.pnl, 65);
  assert.deepEqual(r.changes[0].events.map((e) => e.kind), ['stop', 'exit']);
  const v = accountView(book.list(), 500_000, null);
  assert.equal(v.cash, 500_065);
  assert.equal(v.closed, 1);
});

test('ar-trader book: a flat-time exit on the still-forming candle is not booked (or alerted) until that candle closes', () => {
  // TCS 2026-12-21: alerted WON +₹151 at 15:21 on a forming candle, settled −₹52 at its close
  const book = new Book();
  const pending = { dir: 'long', limit: 100, stop: 98, target: 106, confirmIndex: 2, until: 5, rule: 'mid', warnings: [] };
  book.apply(fakeRun({ n: 3, pending }), ctx());
  const time = (exit, points) => trade({ exitIndex: 5, exit, outcome: 'time', points, r: points / 2 });
  // candle 5 is forming and has reached the flat time: its last price is not its close yet
  let r = book.apply(fakeRun({ n: 6, formingLast: true, trades: [time(102.3, 2.3)] }), ctx());
  const t = book.list()[0];
  assert.equal(t.status, 'open');
  assert.equal(t.exit, null);
  assert.equal(t.pnl, null);
  assert.deepEqual(r.changes[0].events.map((e) => e.kind), ['fill']);
  // the price moves, still forming: still nothing booked
  r = book.apply(fakeRun({ n: 6, formingLast: true, trades: [time(101.2, 1.2)] }), ctx());
  assert.equal(t.status, 'open');
  assert.ok(!r.changes.flatMap((c) => c.events).some((e) => e.kind === 'exit'));
  // the candle closed: booked once, at its final close
  r = book.apply(fakeRun({ n: 6, trades: [time(101.4, 1.4)] }), ctx());
  assert.equal(t.status, 'closed');
  assert.equal(t.exit, 101.4);
  assert.equal(t.outcome, 'time');
  assert.equal(t.pnl, 1.4 * 65);
  assert.deepEqual(r.changes[0].events.map((e) => e.kind), ['exit']);
  // a stop is real the moment price touches it, even on a forming candle
  const b2 = new Book();
  b2.apply(fakeRun({ n: 3, pending }), ctx());
  b2.apply(fakeRun({ n: 6, formingLast: true, trades: [trade({ exitIndex: 5, exit: 98, outcome: 'stop', points: -2, r: -1 })] }), ctx());
  assert.equal(b2.list()[0].status, 'closed');
});

test('ar-trader book: declines trades confirmed before the start or with the switch off; cancels an order that never filled', () => {
  const book = new Book();
  const pending = { dir: 'short', limit: 100, stop: 102, target: 94, confirmIndex: 2, until: 5, rule: 'mid', warnings: [] };
  let r = book.apply(fakeRun({ n: 3, pending }), ctx({ bookFromS: OPEN + 3600 }));
  assert.deepEqual(r.declined, [{ key: `NIFTY:${OPEN + 600}:short`, reason: 'confirmed before the service started' }]);
  assert.equal(book.list().length, 0);

  const book2 = new Book();
  r = book2.apply(fakeRun({ n: 3, pending }), ctx({ enabled: false }));
  assert.equal(r.declined[0].reason, 'auto paper trading was off');
  // switched on later: the same order is still not booked (it was decided while off)
  r = book2.apply(fakeRun({ n: 4, pending }), ctx());
  assert.equal(book2.list().length, 0);

  const book3 = new Book();
  book3.apply(fakeRun({ n: 3, pending }), ctx());
  const skips = [{ index: 2, price: 100, dir: 'short', step: 'entry', reason: 'pull-back to 100.00 never came' }];
  r = book3.apply(fakeRun({ n: 7, skips }), ctx());
  const t = book3.list()[0];
  assert.equal(t.status, 'cancelled');
  assert.equal(t.cancelReason, 'pull-back to 100.00 never came');
});

test('ar-trader book: a setup confirmed before a mid-session settings change is not booked; one after it is', () => {
  const pending = { dir: 'long', limit: 100, stop: 98, target: 106, confirmIndex: 2, until: 5, rule: 'mid', warnings: [] };
  // candle 2 closes at OPEN + 900; settings changed an hour later: the setup was not taken under the old settings
  const book = new Book();
  let r = book.apply(fakeRun({ n: 3, pending }), ctx({ settingsFromS: OPEN + 900 + 3600 }));
  assert.deepEqual(r.declined, [{ key: `NIFTY:${OPEN + 600}:long`, reason: 'confirmed before the settings changed' }]);
  assert.equal(book.list().length, 0);
  // and it stays declined on later runs
  r = book.apply(fakeRun({ n: 4, pending }), ctx({ settingsFromS: OPEN + 900 + 3600 }));
  assert.equal(book.list().length, 0);
  // a change seconds after the candle closed (within the grace) still books it
  const book2 = new Book();
  book2.apply(fakeRun({ n: 3, pending }), ctx({ settingsFromS: OPEN + 900 + 30 }));
  assert.equal(book2.list().length, 1);
  // no change since the start: booked as before
  const book3 = new Book();
  book3.apply(fakeRun({ n: 3, pending }), ctx({ settingsFromS: 0 }));
  assert.equal(book3.list().length, 1);
});

test('ar-trader replay check: flags a booked trade that differs from the batch replay', () => {
  // no candles today → the replay takes nothing: a booked trade is reported as extra
  const data = { day: DAY, contract, step: 1, bars5: [], bars1: [], daily: [], minutes: [], ticks: [] };
  const booked = [{ key: `NIFTY:${OPEN}:long`, day: DAY, status: 'closed', stopMoves: [] }];
  const r = checkSession(data, cfg, booked, new Set(), OPEN);
  assert.deepEqual(r.extra, [`NIFTY:${OPEN}:long`]);
});

test('ar-trader replay feed: price updates rebuild each minute candle; ticks (day volume) only when asked', () => {
  const minutes = [
    { time: OPEN, open: 100, high: 104, low: 99, close: 103, volume: 130 },
    { time: OPEN + 60, open: 103, high: 103.5, low: 101, close: 101.5, volume: 65 },
  ];
  assert.ok(synthesizeFeed(minutes).every((e) => e.m.vtt == null), 'default: no ticks, so footprints stay the 1-minute estimate');
  const ev = synthesizeFeed(minutes, { ticks: true });
  assert.equal(ev.length, 8);
  assert.deepEqual(ev.slice(0, 4).map((e) => e.m.ltpc.ltp), [100, 99, 104, 103]);
  assert.deepEqual(ev.slice(4).map((e) => e.m.ltpc.ltp), [103, 103.5, 101, 101.5]);
  const lastOfFirst = ev[3].m.ohlc.at(-1);
  assert.deepEqual([lastOfFirst.open, lastOfFirst.high, lastOfFirst.low, lastOfFirst.close, lastOfFirst.vol], [100, 104, 99, 103, 130]);
  assert.equal(ev.at(-1).m.vtt, 195);
});

test('ar-trader trader: keeps one tick per new last trade and ignores yesterday’s snapshot', async () => {
  const tr = new Trader({ account: 'test', mode: 'replay', store: null, localDir: null, log: () => {}, evalEveryMs: 1000, settleMs: 0, heartbeatEveryMs: 1e9, saveEveryMs: 1e9, tickSource: 'synthetic' });
  await tr.init({ contract, history: { bars5: [], bars1: [], daily: [], from5: 0 }, day: DAY, nowMs: OPEN * 1000 });
  const upd = (ltt, ltp, vtt) => ({ ltpc: { ltp, ltt, ltq: 65, cp: 0 }, quotes: [], ohlc: [], vtt, atp: null });
  tr.onMarket(upd((OPEN - 86400) * 1000, 99, 10), 0);
  tr.onMarket(upd(OPEN * 1000 + 500, 100, 65), 0);
  tr.onMarket(upd(OPEN * 1000 + 500, 100, 65), 0);
  tr.onMarket(upd(OPEN * 1000 + 1500, 100.5, 130), 0);
  assert.deepEqual(tr.data.ticks.map((k) => [k.p, k.v]), [[100, 65], [100.5, 130]]);
  assert.equal(tr.lastPrice, 100.5);
});

test('ar-trader calendar: weekends and listed NSE holidays are not trading days', () => {
  assert.equal(isNseTradingDay('2026-11-27'), true);
  assert.equal(isNseTradingDay('2026-11-28'), false);
  assert.equal(isNseTradingDay('2026-12-25'), false);
  assert.equal(previousTradingDay('2026-11-30'), '2026-11-27');
});

test('ar-auto status line: running, stale and never-run states', () => {
  const now = Date.parse('2026-12-01T07:50:41Z');
  const hb = { mode: 'live', status: 'running', detail: '', at: now - 2000, lastTickMs: now - 1000, openTrades: 1, working: 0, feed: 'open' };
  const base = { available: true, account: 'live', control: { enabled: true, lots: 1, initial: 500000, updatedAt: 0 }, trades: [], view: null };
  assert.deepEqual(arAutoStatusLine({ ...base, heartbeat: hb, running: true }, now), { text: 'running · last tick 13:20:40 · 1 open trade', tone: 'ok' });
  assert.equal(arAutoStatusLine({ ...base, heartbeat: null, running: false }, now).text, 'never ran');
  assert.match(arAutoStatusLine({ ...base, heartbeat: { ...hb, status: 'stopped', detail: 'session over' }, running: false }, now).text, /^stopped: session over \(last seen 12-01 13:20:39 IST\)$/);
});

test('ar-trader trade chart: the session and the day before, footprints from recorded ticks where they cover a candle', async () => {
  const { sessionChart } = await import('../../ar-trader/core.ts');
  const PREV = sessionOpen('2026-11-25');
  const bar = (time, p, v = 100) => ({ time, open: p, high: p + 2, low: p - 2, close: p + 1, volume: v });
  const bars5 = [bar(PREV - 86400 * 3, 90), bar(PREV, 95), bar(PREV + 300, 96)];
  const bars1 = [bar(PREV, 95, 50), bar(PREV + 60, 95.5, 50), bar(PREV + 300, 96, 100)];
  const minutes = [0, 1, 2, 3, 4, 5].map((k) => bar(OPEN + k * 60, 100 + k, 10));
  // ticks covering the whole first candle (09:15:00 → past 09:20:00) and running into the second
  const ticks = Array.from({ length: 70 }, (_, k) => ({ t: (OPEN - 1) * 1000 + k * 5000, p: 100 + (k % 5), q: 65, v: 65 * (k + 1), bp: null, bq: null, ap: null, aq: null }));
  const c = sessionChart({ day: DAY, contract, step: 1, bars5, bars1, daily: [], minutes, ticks });
  assert.deepEqual(c.bars.map((b) => b.time), [PREV, PREV + 300, OPEN, OPEN + 300], 'the day before, then the session (older days dropped)');
  assert.equal(c.footprints[0]?.source, undefined, 'the day before: estimated');
  assert.equal(c.footprints[2]?.source, 'ticks', 'a candle the recording covered: recorded ticks');
  assert.equal(c.tickCandles, 2);
});

test('ar-trader gamma: snapshots from the store and the session merge one per read time', async () => {
  const { mergeSnaps } = await import('../../ar-trader/trader.ts');
  const s = (asOf, flip) => ({ asOf, symbol: 'NIFTY1!.NFO', spot: 1, scale: 1, convention: 'x', days: 45, expiries: [], all: { flip, callWalls: [], putWalls: [], gammaWall: null, netGex: 0 }, nearest: null });
  assert.deepEqual(mergeSnaps([s(3, 1), s(1, 1)], [s(2, 2), s(3, 9)]).map((x) => [x.asOf, x.all.flip]), [[1, 1], [2, 2], [3, 9]]);
});

test('ar-trader gamma: each candle sees only snapshots read before it closed (no look-ahead)', async () => {
  const { buildRun } = await import('../../ar-trader/core.ts');
  // three sessions of synthetic 5-minute candles
  const bars5 = [];
  for (let d = 0; d < 3; d++) {
    const o = sessionOpen('2026-11-24') + d * 86400;
    for (let k = 0; k < 75; k++) {
      const p = 25800 + 40 * Math.sin((d * 75 + k) / 9);
      bars5.push({ time: o + k * 300, open: p, high: p + 6, low: p - 6, close: p + 2, volume: 1000 + k });
    }
  }
  const snap = (asOf, flip) => ({ asOf, symbol: 'NIFTY1!.NFO', spot: 25700, scale: 1.004, convention: 'dealer_long_calls', days: 45, expiries: ['2026-12-01'], all: { flip, callWalls: [26000], putWalls: [25500], gammaWall: 26000, netGex: 1 }, nearest: { flip, callWalls: [26000], putWalls: [25500], gammaWall: 26000, netGex: 1 } });
  const t1 = sessionOpen('2026-11-25') + 3600 + 17;
  const t2 = sessionOpen('2026-11-26') + 2 * 3600 + 5;
  const snaps = [snap(t1, 25700), snap(t2, 25900)];
  // the session after the three: all three are history
  const data = { day: '2026-11-27', contract, step: 2, bars5, bars1: [], daily: [], minutes: [], ticks: [] };
  const now = sessionOpen('2026-11-27');
  const full = buildRun({ ...data, gamma: snaps }, cfg, now);
  const early = buildRun({ ...data, gamma: snaps.slice(0, 1) }, cfg, now);
  const upTo = full.bars.findLastIndex((b) => b.time + 300 <= t2);
  assert.deepEqual(full.result.reads.slice(0, upTo + 1).map((r) => r.gamma), early.result.reads.slice(0, upTo + 1).map((r) => r.gamma), 'the later snapshot changes nothing before it was read');
  const first = full.result.reads.find((r) => r.gamma);
  assert.ok(full.bars[first.index].time + 300 >= t1, 'no candle uses a snapshot read after it closed');
  assert.equal(full.result.reads.at(-1).gamma.asOf, t2, 'later candles move on to the newer snapshot');
});

test('resolveCfg: gamma is fixed to "as he trades it"; a gamma stored before 2026-11-29 is ignored', () => {
  assert.equal(resolveCfg({ gamma: 'off', minVolume: 1 }).gamma, 'levels');
  assert.equal(resolveCfg({ gamma: 'off', minVolume: 1 }).minVolume, 1);
});

test('several futures: marketOf / chartMarket, and each future keeps its own book (keys, cancels, account view)', async () => {
  const { marketOf, chartMarket } = await import('./ar-auto.ts');
  assert.equal(marketOf('NIFTY26DECFUT.NFO'), 'NIFTY');
  assert.equal(marketOf('BANKNIFTY1!.NFO'), 'BANKNIFTY');
  assert.equal(marketOf('RELIANCE26DECFUT.NFO'), 'RELIANCE');
  assert.equal(chartMarket('INFY1!.NFO'), 'INFY');
  assert.equal(chartMarket('TCS.NS'), null, 'a stock chart is not a future');
  const rel = { symbol: 'RELIANCE26DECFUT.NFO', key: 'NSE_FO|1', expiry: '2026-12-29', lotSize: 500, tickSize: 0.1 };
  const pending = { dir: 'long', limit: 100, stop: 98, target: 106, confirmIndex: 2, until: 5, rule: 'mid', warnings: [] };
  const book = new Book();
  book.apply(fakeRun({ n: 3, pending }), ctx());
  book.apply(fakeRun({ n: 3, pending }), ctx({ contract: rel }));
  const keys = book.list().map((t) => [t.key, t.market, t.symbol, t.qty]);
  assert.deepEqual(keys.sort(), [
    [`NIFTY:${OPEN + 600}:long`, 'NIFTY', 'NIFTY1!.NFO', 65],
    [`RELIANCE:${OPEN + 600}:long`, 'RELIANCE', 'RELIANCE1!.NFO', 500],
  ]);
  // NIFTY's next run no longer has the order: only NIFTY's is cancelled, RELIANCE's stays working
  book.apply(fakeRun({ n: 4 }), ctx());
  const by = Object.fromEntries(book.list().map((t) => [t.market, t.status]));
  assert.deepEqual(by, { NIFTY: 'cancelled', RELIANCE: 'working' });
  const v = accountView(book.list(), 500_000, null, 'RELIANCE');
  assert.equal(v.working?.market, 'RELIANCE');
  assert.equal(accountView(book.list(), 500_000, null, 'NIFTY').working, null);
});

test('resolveCfg: the trader confirms only on recorded ticks, even when the chart saved footprint: estimates', () => {
  assert.equal(resolveCfg(null).footprint, 'ticks');
  assert.equal(resolveCfg({ footprint: 'estimates' }).footprint, 'ticks');
});

test('NQ book (ar-trader/nq.ts): $20 a point per contract, the NQ=F chart symbol, P&L and open P&L in dollars', () => {
  const nq = { symbol: 'NQ', key: 'CME_FUT|NQ', expiry: '', lotSize: 1, tickSize: 0.25, chartSymbol: 'NQ=F', pointValue: 20, currency: '$' };
  const book = new Book();
  book.apply(fakeRun({ n: 5, trades: [trade()] }), ctx({ contract: nq }));
  const t = book.list()[0];
  assert.equal(t.market, 'NQ');
  assert.equal(t.symbol, 'NQ=F');
  assert.equal(t.qty, 1);
  assert.equal(accountView(book.list(), 50_000, 103, 'NQ').unrealized, 60, '3 points × 1 contract × $20');
  const r = book.apply(fakeRun({ n: 6, trades: [trade({ exitIndex: 5, exit: 106, outcome: 'target', points: 6, r: 3 })] }), ctx({ contract: nq }));
  assert.equal(t.pnl, 120);
  assert.match(r.changes[0].events.at(-1).text, /\$\+120/);
});

function closedBook(over = {}, exit = { exit: 98, outcome: 'stop', points: -2, r: -1 }) {
  const book = new Book();
  const pending = { dir: 'long', limit: 100, stop: 98, target: 106, confirmIndex: 2, until: 5, rule: 'mid', warnings: [] };
  book.apply(fakeRun({ n: 3, pending }), ctx(over));
  book.apply(fakeRun({ n: 6, trades: [trade({ exitIndex: 4, ...exit })] }), ctx(over));
  return book;
}

test('ar-trader book: a trade the strategy no longer shows is reported only if it was booked under the same settings', () => {
  // same settings: odd, so reported
  const same = closedBook();
  const r1 = same.apply(fakeRun({ n: 6 }), ctx());
  assert.deepEqual(r1.changes.flatMap((c) => c.events.map((e) => e.kind)), ['vanished']);
  // booked under other settings (a preset made live, a chart edit): not reproducible, so left as booked, no alert
  const other = closedBook();
  const r2 = other.apply(fakeRun({ n: 6 }), ctx({ cfg: { ...cfg, targetR: 2.2 } }));
  assert.deepEqual(r2.changes.flatMap((c) => c.events.map((e) => e.kind)), []);
  assert.equal(other.list()[0].status, 'closed');
});

test('telegram: only a closed trade is alerted (won or lost, net of charges); orders and fills only when verbose', () => {
  const lost = closedBook({ preset: 'stack-imb-fixed-r' }).list()[0];
  const ev = (kind) => ({ kind, at: Date.UTC(2026, 11, 17, 6, 30), text: kind });
  assert.equal(alertText(lost, ev('order')), null);
  assert.equal(alertText(lost, ev('fill')), null);
  assert.equal(alertText(lost, ev('cancel')), null);
  assert.equal(alertText(lost, ev('vanished')), null);
  assert.ok(alertText(lost, ev('order'), 'live', true)?.includes('ORDER'));
  const text = alertText(lost, ev('exit'));
  assert.match(text, /❌ <b>LOST -₹/);
  assert.match(text, /after charges/);
  assert.match(text, /stopped out · -1\.00R/);
  assert.match(text, /Preset: stack-imb-fixed-r/);
  const won = closedBook({}, { exit: 106, outcome: 'target', points: 6, r: 3 }).list()[0];
  assert.match(alertText(won, ev('exit')), /✅ <b>WON \+₹/);
  assert.match(alertText(won, ev('exit')), /target hit/);
  assert.doesNotMatch(alertText(won, ev('exit')), /Preset:/);
});

test('telegram: the day summary counts wins and losses net of charges, and says so on a quiet day', () => {
  const lost = closedBook({ preset: 'p' }).list()[0];
  const won = closedBook({}, { exit: 106, outcome: 'target', points: 6, r: 3 }).list()[0];
  const text = daySummary([lost, won], DAY);
  assert.match(text, /2 trades · ✅ 1 won · ❌ 1 lost/);
  assert.match(text, /Net <b>[-+]₹/);
  assert.match(text, /Preset: p/);
  assert.match(daySummary([], DAY), /No closed trades today/);
});

test('ar-trader book: a trade records the live preset it was booked under (null = the chart\u2019s settings)', () => {
  const pending = { dir: 'long', limit: 100, stop: 98, target: 106, confirmIndex: 2, until: 5, rule: 'mid', warnings: [] };
  const own = new Book();
  own.apply(fakeRun({ n: 3, pending }), ctx());
  assert.equal(own.list()[0].preset, null);
  const named = new Book();
  named.apply(fakeRun({ n: 3, pending }), ctx({ preset: 'stack-imb-fixed-r' }));
  assert.equal(named.list()[0].preset, 'stack-imb-fixed-r');
});

test('ar-trader live preset: its settings win over the chart\u2019s; without one nothing changes; the trader keeps its own rules', () => {
  const shared = { minRR: 2, targetR: 0, stackRatio: 3 };
  const nse = { flatAt: 15 * 3600 + 15 * 60 };
  // no live preset (absent or cleared): the chart's settings, as before
  assert.deepEqual(controlCfg({ shared, nse }), { ...nse, ...shared });
  assert.deepEqual(controlCfg({ shared, nse, live: null }), { ...nse, ...shared });
  // a live preset covers the shared and per-market settings it holds, and the rest still come from the chart
  const live = { name: 'p', appliedAt: 1, cfg: { targetR: 2.2, flatAt: 15 * 3600 + 22 * 60, gammaLocations: true, sessionLevels: 'on' } };
  const merged = controlCfg({ shared, nse, live });
  assert.equal(merged.targetR, 2.2);
  assert.equal(merged.flatAt, 15 * 3600 + 22 * 60);
  assert.equal(merged.minRR, 2);
  // chart-only settings now reach the strategy, but the trader still confirms on ticks only and never runs the continuation test
  const run = resolveCfg({ ...merged, continuation: 'also', footprint: 'estimate' });
  assert.equal(run.gammaLocations, true);
  assert.equal(run.sessionLevels, 'on');
  assert.equal(run.footprint, 'ticks');
  assert.equal(run.continuation, 'off');
  // the chart's own 'range' flow rule is still swapped for the tree, but a saved preset made live keeps it
  assert.equal(resolveCfg({ flowRule: 'range' }).flowRule, 'tree');
  assert.equal(resolveCfg({ flowRule: 'range' }, true).flowRule, 'range');
});

test('afterTarget: every preset keeps its own choice at the target when it goes live; the chart\u2019s own edits never bring one', () => {
  for (const afterTarget of ['exit', 'keep', 'add']) {
    const own = { afterTarget, afterTargetStop: 'costs', afterTargetTrail: 'ema9' };
    const run = resolveCfg(own, true);
    assert.deepEqual([run.afterTarget, run.afterTargetStop, run.afterTargetTrail], [afterTarget, 'costs', 'ema9']);
    assert.equal(refusedLive(own), null);
    assert.equal(goesPastTarget(own), afterTarget !== 'exit');
  }
  assert.equal(resolveCfg(null).afterTarget, 'exit');
  for (const k of ['afterTarget', 'afterTargetStop', 'afterTargetStopR', 'afterTargetTrail']) assert.ok(CHART_ONLY_KEYS.includes(k), k);
});

test('stations is for the chart and replay only: the trader never moves the stop at a level, and such a preset cannot go live', () => {
  for (const keep of [false, true]) assert.equal(resolveCfg({ stations: 'all' }, keep).stations, 'off');
  assert.equal(refusedLive({ stations: 'off' }), null);
  for (const stations of ['all', 'positive']) assert.match(refusedLive({ stations }), /levels on the way/);
  assert.ok(CHART_ONLY_KEYS.includes('stations'));
});

test('untestedLive names the preset settings the trader has not run live before', () => {
  assert.deepEqual(untestedLive({}), []);
  assert.deepEqual(
    untestedLive({ gammaLocations: true, fibZones: false, parallelZones: true, flowRule: 'range', stackRatio: 4, continuation: 'also' }).sort(),
    ['fibZones', 'flowRule', 'parallelZones', 'stackRatio'],
  );
});

test('cleanCfg keeps only known settings of the right type, never gamma', () => {
  const out = cleanCfg({ targetR: 2.2, runner: true, nonsense: 1, minRR: 'two', gamma: 'off', swing4hMult: Number.NaN, fibZones: false });
  assert.deepEqual(out, { targetR: 2.2, runner: true, fibZones: false });
});

// ── several presets live at once ───────────────────────────────────────────

const presetsOf = () => import('./ar-presets.ts');

test('ar presets: ids per market, the live list before and after it exists, and key suffixes', async () => {
  const { presetId, livePresets, presetKeySuffix, baseTradeKey } = await presetsOf();
  assert.equal(presetId('Test'), 'test');
  assert.equal(presetId('Test', 'stocks'), 'stocks:test');
  const old = { name: 'a', cfg: {}, appliedAt: 1 };
  assert.deepEqual(livePresets({ live: old }), [old], 'one preset made live before the list existed');
  assert.deepEqual(livePresets({ live: old, lives: [] }), [], 'an empty list means none, whatever `live` says');
  const lives = [{ ...old, market: 'futures' }, { ...old, name: 'b', market: 'stocks' }];
  assert.deepEqual(livePresets({ lives }, 'stocks').map((l) => l.name), ['b']);
  assert.equal(presetKeySuffix(''), '');
  assert.match(presetKeySuffix('a b/ç'), /^~[0-9a-f]{8}$/);
  assert.notEqual(presetKeySuffix('test'), presetKeySuffix('stocks:test'));
  assert.equal(baseTradeKey(`NIFTY:1764129600:long${presetKeySuffix('test')}`), 'NIFTY:1764129600:long');
  assert.equal(baseTradeKey('NIFTY:1764129600:long'), 'NIFTY:1764129600:long');
});

test('ar presets: switching one live or off leaves the others alone, starting from the single one live before', async () => {
  const { withLive } = await presetsOf();
  const old = { live: { name: 'A', cfg: { minRR: 2 }, appliedAt: 1 } };
  const two = withLive(old, 'b', 'futures', { minRR: 5 }, 9);
  assert.deepEqual(two.map((l) => [l.name, l.market, l.cfg.minRR, l.appliedAt]), [['A', 'futures', 2, 1], ['b', 'futures', 5, 9]]);
  const updated = withLive({ lives: two }, 'a', 'futures', { minRR: 3 }, 10);
  assert.deepEqual(updated.map((l) => [l.name, l.cfg.minRR]), [['a', 3], ['b', 5]], 'made live again: replaced in place');
  assert.deepEqual(withLive({ lives: two }, 'A', 'stocks', null, 10), two, 'the same name in the other market is another preset');
  assert.deepEqual(withLive({ lives: two }, 'a', 'futures', null, 10).map((l) => l.name), ['b']);
});

/** A store that keeps trades in memory and reads `control` from the test. */
function fakeStore(control, booked = []) {
  const saved = new Map(booked.map((t) => [t.key, t]));
  return {
    control, saved,
    readControl: async () => ({ enabled: true, shared: {}, nse: {}, lots: 1, initial: 1, updatedAt: 0, ...control.now }),
    tradesOf: async () => booked,
    saveTrade: async (t) => { saved.set(t.key, structuredClone(t)); },
    saveSession: async () => {}, writeHeartbeat: async (h) => { control.beat = h; },
  };
}
const multi = async (control, booked, wall = { now: OPEN * 1000 }) => {
  const store = fakeStore(control, booked);
  const tr = new Trader({ account: 'live', mode: 'live', store, localDir: null, log: () => {}, evalEveryMs: 1000, settleMs: 0, heartbeatEveryMs: 0, saveEveryMs: 1e9, tickSource: 'feed', wallNow: () => wall.now });
  await tr.init({ contract, history: { bars5: [], bars1: [], daily: [], from5: 0 }, day: DAY, nowMs: OPEN * 1000 });
  return { tr, store, wall };
};
const live = (name, cfg = {}, market = 'futures') => ({ name, market, cfg, appliedAt: 1 });
const openTrade = (over) => ({ key: `NIFTY:${OPEN}:long`, account: 'live', market: 'NIFTY', day: DAY, dir: 'long', status: 'open', confirmTime: OPEN, limit: 100, stop: 90, stopNow: 90, target: 120, stopMoves: [], events: [], settings: { minRR: 3 }, ...over });

test('ar-trader: every live futures preset runs with its own settings and book; stock presets are not traded', async () => {
  const { tr } = await multi({ now: { lives: [live('A', { minRR: 2 }), live('B', { minRR: 5 }), live('S', {}, 'stocks')] } });
  assert.deepEqual(tr.slots.map((s) => [s.preset, s.cfg.minRR, s.on]), [['A', 2, true], ['B', 5, true]]);
  assert.notEqual(tr.slots[0].book, tr.slots[1].book);
});

test('ar-trader: no preset ever made live follows the chart; an emptied list trades nothing', async () => {
  const chart = await multi({ now: { shared: { minRR: 4 } } });
  assert.deepEqual(chart.tr.slots.map((s) => [s.id, s.preset, s.cfg.minRR]), [['', null, 4]]);
  const none = await multi({ now: { lives: [] } });
  assert.deepEqual(none.tr.slots, []);
  none.tr.onMarket({ ltpc: null, quotes: [], ohlc: [{ interval: 'I1', ts: OPEN * 1000, open: 1, high: 2, low: 1, close: 2, vol: 5 }], vtt: null }, 0);
  await none.tr.step(OPEN * 1000 + 61_000);
  assert.equal(none.tr.trades().length, 0);
});

test('ar-trader: switching presets mid-session starts, updates and stops slots without touching the others', async () => {
  const control = { now: { lives: [live('A', { minRR: 2 })] } };
  const { tr, wall } = await multi(control);
  const first = tr.slots[0];
  first.book.trades.set('x', openTrade({ key: 'x', preset: 'A', settings: first.cfg }));
  wall.now += 60_000;
  control.now = { lives: [live('B', { minRR: 5 })] };
  await tr.step(OPEN * 1000 + 60_000);
  assert.deepEqual(tr.slots.map((s) => [s.preset, s.on]), [['B', true], ['A', false]]);
  assert.equal(tr.slots[0].settingsFromS, OPEN + 60, 'a preset that joins late books only setups confirmed from then on');
  assert.equal(tr.slots[1].cfg.minRR, 2, 'the stopped one keeps its settings for its open trade');
  assert.deepEqual(control.beat.presets, [{ name: 'B', on: true, openTrades: 0, working: 0 }, { name: 'A', on: false, openTrades: 1, working: 0 }]);
  wall.now += 60_000;
  control.now = { lives: [live('B', { minRR: 5 }), live('A', { minRR: 3 })] };
  await tr.step(OPEN * 1000 + 120_000);
  assert.deepEqual(tr.slots.map((s) => [s.preset, s.on, s.cfg.minRR, s.settingsFromS]), [['B', true, 5, OPEN + 60], ['A', true, 3, OPEN + 120]]);
});

test('ar-trader: after a restart each preset gets its own trades back, and a stopped one still manages its open trade', async () => {
  const booked = [openTrade({ key: 'a', preset: 'A', status: 'closed' }), openTrade({ key: 'gone', preset: 'Gone' }), openTrade({ key: 'old', preset: 'Old', status: 'closed' })];
  const { tr } = await multi({ now: { lives: [live('A'), live('B')] } }, booked);
  assert.deepEqual(tr.slots.map((s) => [s.preset, s.on, s.book.list().map((t) => t.key)]), [['A', true, ['a']], ['B', true, []], ['Gone', false, ['gone']]]);
  assert.equal(tr.slots[2].cfg.minRR, 3, 'under the settings the trade was taken with');
});

test('ar-trader book: two presets taking the same setup book two trades; a trade booked before keeps its key', async () => {
  const { presetKeySuffix } = await presetsOf();
  const bars = [0, 1, 2].map((k) => ({ time: OPEN + k * 300, open: 100, high: 101, low: 99, close: 100, volume: 1 }));
  const pending = { confirmIndex: 1, dir: 'long', limit: 100, stop: 90, target: 120, rule: 'close', warnings: [], until: 2, flow: null, gamma: null };
  const run = { bars, footprints: [], formingLast: false, firstToday: 0, tickCandles: 0, result: { trades: [], skips: [], reads: [], pending } };
  const ctx = { nowMs: (OPEN + 700) * 1000, account: 'live', day: DAY, contract, cfg, lots: 1, enabled: true, bookFromS: OPEN };
  const keys = ['a', 'b'].map((id) => {
    const book = new Book();
    book.apply(run, { ...ctx, preset: id, keySuffix: presetKeySuffix(id) });
    return book.list().map((t) => [t.key, t.preset]);
  });
  const base = `NIFTY:${OPEN + 300}:long`;
  assert.deepEqual(keys, ['a', 'b'].map((id) => [[`${base}${presetKeySuffix(id)}`, id]]));
  const before = new Book([openTrade({ key: base, status: 'working', confirmTime: OPEN + 300, preset: 'a' })]);
  before.apply(run, { ...ctx, preset: 'a', keySuffix: presetKeySuffix('a') });
  assert.deepEqual(before.list().map((t) => t.key), [base], 'not booked twice');
});

// ── a settings change while a trade is open ──

/** Replace the strategy with one whose answer depends on `minRR`, on a real trader, slot and book. */
const scripted = (tr, answers) => {
  const seen = [];
  tr.prepare = (nowS) => {
    const n = Math.floor((nowS - OPEN) / 300) + 1;
    const { result: _r, ...inputs } = fakeRun({ n });
    return { ...inputs, run: (c) => { seen.push(c.minRR); return fakeRun({ n, ...answers(c.minRR, n) }).result; } };
  };
  return seen;
};
const minute = (tr) => tr.onMarket({ ltpc: null, quotes: [], ohlc: [{ interval: 'I1', ts: OPEN * 1000, open: 100, high: 101, low: 99, close: 100, vol: 5 }], vtt: null }, 0);
const at = async (x, k) => {
  x.wall.now = (OPEN + k) * 1000;
  minute(x.tr);
  await x.tr.evaluate((OPEN + k) * 1000, null);
};
const changeTo = async (x, control, lives, k) => {
  control.now = { enabled: true, lives };
  x.tr.control = await x.store.readControl();
  x.wall.now = (OPEN + k) * 1000;
  x.tr.applyControl();
};
const exited = { exitIndex: 6, exit: 106, outcome: 'target', points: 6, r: 3 };

test('ar-trader: an open trade keeps the settings it was taken with when its preset’s live version is replaced', async () => {
  const control = { now: { enabled: true, lives: [live('A', { minRR: 2 })] } };
  const x = await multi(control);
  let hit = false;
  // the old settings show the trade; the new ones show the same setup with other levels, already stopped out
  scripted(x.tr, (rr) => (rr === 2 ? { trades: [trade(hit ? exited : {})] } : { trades: [trade({ stop: 99, target: 101, exitIndex: 4, exit: 99, outcome: 'stop', points: -1, r: -1 })] }));
  await at(x, 1300);
  const [t] = x.tr.trades();
  assert.equal(t.status, 'open');
  const { stop, target } = t;
  await changeTo(x, control, [live('A', { minRR: 5 })], 1400);
  await at(x, 1500);
  assert.equal(x.tr.slots[0].cfg.minRR, 5, 'new setups use the new settings');
  assert.deepEqual([t.status, t.stop, t.target], ['open', stop, target], 'its stop and target do not move');
  hit = true;
  await at(x, 1900);
  assert.deepEqual([x.tr.trades().length, t.status, t.outcome, t.exit], [1, 'closed', 'target', 106], 'and its own target closes it');
  await at(x, 4000);
  assert.deepEqual([t.status, t.outcome, t.exit], ['closed', 'target', 106], 'the new settings never rewrite it afterwards');
});

test('ar-trader: an open trade the new settings would not have taken is still managed to its exit, also after a restart', async () => {
  const answers = (over) => (rr) => (rr === 2 ? { trades: [trade(over)] } : {});
  const control = { now: { enabled: true, lives: [live('A', { minRR: 2 })] } };
  const x = await multi(control);
  scripted(x.tr, answers({}));
  await at(x, 1300);
  await changeTo(x, control, [live('A', { minRR: 5 })], 1400);
  await at(x, 1500);
  assert.equal(x.tr.trades()[0].status, 'open');
  const booked = structuredClone(x.tr.trades());
  const y = await multi(control, booked);
  const seen = scripted(y.tr, answers(exited));
  await at(y, 1900);
  assert.deepEqual([y.tr.trades()[0].status, y.tr.trades()[0].outcome], ['closed', 'target']);
  seen.length = 0;
  await at(y, 4000);
  assert.deepEqual(seen, [5], 'once it is done only the live settings run');
});

test('ar-trader: after a settings change no second trade is opened while the earlier one runs, unless overlaps are allowed', async () => {
  const later = trade({ confirmIndex: 5, entryIndex: 6 });
  for (const [extra, want] of [[{}, 1], [{ allowOverlap: true }, 1], [{ allowOverlap: true, parallelZones: true }, 2]]) {
    const control = { now: { enabled: true, lives: [live('A', { minRR: 2 })] } };
    const x = await multi(control);
    scripted(x.tr, (rr, n) => (rr === 2 ? { trades: [trade()] } : { trades: n > 6 ? [later] : [] }));
    await at(x, 1300);
    await changeTo(x, control, [live('A', { minRR: 5, ...extra })], 1400);
    await at(x, 1900);
    assert.equal(x.tr.trades().length, want, JSON.stringify(extra));
    if (want === 1) assert.match(x.tr.declined.at(-1).reason, /still open/);
    else assert.deepEqual(x.tr.trades().map((t) => t.settings.minRR), [2, 5]);
  }
});

test('ar-trader: a resting order also keeps its settings; a trade booked under the running settings needs no second run', async () => {
  const pending = { dir: 'long', limit: 100, stop: 98, target: 106, confirmIndex: 2, until: 8, rule: 'mid', warnings: [] };
  const control = { now: { enabled: true, lives: [live('A', { minRR: 2 })] } };
  const x = await multi(control);
  const seen = scripted(x.tr, (rr, n) => (rr !== 2 ? {} : n > 5 ? { trades: [trade()] } : { pending }));
  await at(x, 1000);
  assert.deepEqual([seen, x.tr.trades()[0].status], [[2], 'working']);
  await changeTo(x, control, [live('A', { minRR: 5 })], 1100);
  await at(x, 1200);
  assert.equal(x.tr.trades()[0].status, 'working', 'not cancelled by the change');
  await at(x, 1600);
  assert.equal(x.tr.trades()[0].status, 'open');
  // changed back: the running settings are its own again
  await changeTo(x, control, [live('A', { minRR: 2 })], 1700);
  seen.length = 0;
  await at(x, 1750);
  assert.deepEqual(seen, [2]);
});

// ── a trade the strategy drops after the entry (2026-12-29: TCS and HINDALCO stayed open past the flat time) ──

/** 1-minute candles from minute `k` of the session: [high, low, close?]. */
const mins = (k, rows) => rows.map(([high, low, close = (high + low) / 2], i) => ({ time: OPEN + (k + i) * 60, open: close, high, low, close, volume: 1 }));
/** Confirmed on candle 2 and entered at its close (09:30), then gone from the strategy's answer. */
const entered = { entryRule: 'close', entryIndex: 2 };
const dropped = (over = {}) => {
  const book = new Book();
  book.apply(fakeRun({ n: 3, trades: [trade({ ...entered, ...over })] }), ctx({ nowMs: (OPEN + 900) * 1000 + 34 }));
  const t = book.list()[0];
  assert.equal(t.status, 'open');
  const see = (minutes, nowS, more = {}) => book.apply({ ...fakeRun({ n: 4, ...more }), minutes, timeZone: 'Asia/Kolkata' }, ctx({ nowMs: nowS * 1000 }));
  return { book, t, see };
};

test('ar-trader book: an open trade the strategy drops still leaves at its own target or stop, once', () => {
  for (const [row, outcome, exit, r] of [[[106.5, 104], 'target', 106, 3], [[100, 97.5], 'stop', 98, -1], [[107, 97], 'stop', 98, -1]]) {
    const { t, see } = dropped();
    const quiet = mins(15, [[101, 99]]);
    assert.deepEqual(see(quiet, OPEN + 960).changes[0].events.map((e) => e.kind), ['vanished']);
    assert.equal(t.status, 'open');
    assert.deepEqual(see(quiet, OPEN + 970).changes, [], 'said once');
    const later = [...quiet, ...mins(16, [row])];
    assert.deepEqual(see(later, OPEN + 1020).changes[0].events.map((e) => e.kind), ['exit']);
    assert.deepEqual([t.status, t.outcome, t.exit, t.r, t.pnl, t.exitTime], ['closed', outcome, exit, r, (exit - 100) * 65, OPEN + 900]);
    // over is over, even if a later run shows the trade again
    assert.deepEqual(see(later, OPEN + 1100, { trades: [trade(entered)] }).changes, []);
    assert.equal(t.status, 'closed');
  }
});

test('ar-trader book: a dropped trade is closed at the flat time; one the strategy shows again is the strategy\u2019s', () => {
  const { t, see } = dropped();
  const flat = cfg.flatAt - 555; // minutes after 09:15
  const day = mins(15, Array.from({ length: flat - 15 }, () => [101, 99, 100.5]));
  see(day.slice(0, -1), OPEN + (flat - 1) * 60);
  assert.equal(t.status, 'open');
  see(day, OPEN + flat * 60);
  assert.deepEqual([t.status, t.outcome, t.exit, t.exitTime], ['closed', 'time', 100.5, OPEN + flat * 60]);

  const back = dropped();
  back.see(mins(15, [[101, 99]]), OPEN + 960);
  assert.ok(back.t.droppedFrom);
  back.see(mins(15, [[101, 99]]), OPEN + 980, { trades: [trade(entered)] });
  assert.equal(back.t.droppedFrom, undefined);
  back.see(mins(15, [[107, 99]]), OPEN + 990, { trades: [trade(entered)] });
  assert.equal(back.t.status, 'open', 'its exits are the strategy\u2019s again');
});

test('ar-trader book: a trade kept past its target has its new stop at once, waits only for that, and ends there', () => {
  const book = new Book();
  const see = (n, formingLast, t) => book.apply(fakeRun({ n, formingLast, trades: [trade(t)] }), ctx()).changes.flatMap((c) => c.events.map((e) => e.kind));
  see(5, false, {});
  const t = book.list()[0];
  assert.equal(crosses(book, 106, DAY), true, 'the target is waited for');
  // candle 5 is still forming when price reaches the target; the trail it proposes is not decided before its close
  const kept = { kept: 5, stopNow: 101, stopMoves: [{ index: 5, price: 100, why: 'after' }, { index: 5, price: 101, why: 'trail' }] };
  assert.deepEqual(see(6, true, kept), ['target', 'stop']);
  assert.deepEqual([t.status, t.keptFrom, t.stopNow, t.add], ['open', OPEN + 1500, 100, undefined]);
  assert.equal(crosses(book, 110, DAY), false, 'past the target nothing waits above');
  assert.equal(crosses(book, 100, DAY), true);
  assert.deepEqual(see(6, false, kept), ['stop']);
  assert.equal(t.stopNow, 101);
  assert.deepEqual(see(8, true, { ...kept, exitIndex: 7, exit: 101, outcome: 'after', points: 1, r: 0.5 }), ['exit']);
  assert.deepEqual([t.status, t.outcome, t.pnl], ['closed', 'after', 65]);
  assert.match(alertText(t, t.events.at(-1)), /stopped after the target/);
});

test('ar-trader book: a second lot at the target counts in the result, the open P&L and the charges', () => {
  const book = new Book();
  const added = { kept: 5, add: { index: 5, price: 106 }, stopNow: 100, stopMoves: [{ index: 5, price: 100, why: 'after' }] };
  const r = book.apply(fakeRun({ n: 6, trades: [trade(added)] }), ctx());
  const t = book.list()[0];
  assert.deepEqual(r.changes[0].events.map((e) => e.kind), ['order', 'fill', 'target', 'stop']);
  assert.deepEqual([t.qty, t.add], [65, { time: OPEN + 1500, price: 106 }]);
  assert.equal(accountView(book.list(), 500_000, 110).unrealized, (10 + 4) * 65);
  assert.equal(openMoney(t, 110).gross, (10 + 4) * 65);
  book.apply(fakeRun({ n: 8, trades: [trade({ ...added, exitIndex: 7, exit: 109, outcome: 'time', points: 9 + 3, r: 6 })] }), ctx());
  assert.equal(t.pnl, 12 * 65);
  const m = tradeMoney(t);
  const one = (entry) => tradeMoney({ ...t, add: undefined, entry });
  assert.ok(Math.abs(m.charges.total - one(100).charges.total - one(106).charges.total) < 1e-9, 'each lot its own round trip');
  assert.equal(m.invested, (100 + 106) * 65);
  // dropped by the strategy after the second lot: both leave at its stop
  const lost = new Book();
  lost.apply(fakeRun({ n: 6, trades: [trade(added)] }), ctx({ nowMs: (OPEN + 1800) * 1000 }));
  const minutes = [...mins(25, [[107, 104]]), ...mins(26, [[107, 104], [107, 104], [107, 104], [107, 104], [103, 99, 102]])];
  lost.apply({ ...fakeRun({ n: 7 }), minutes, timeZone: 'Asia/Kolkata' }, ctx({ nowMs: (OPEN + 1900) * 1000 }));
  const d = lost.list()[0];
  assert.deepEqual([d.status, d.outcome, d.exit, d.points], ['closed', 'after', 100, 0 - 6]);
});

test('exitOf: moved stops, gaps, runners, the exact flat minute and a missing last minute', () => {
  const t = { dir: 'long', entryRule: 'close', entryTime: OPEN + 600, stop: 98, target: 106, stopMoves: [] };
  const go = (over, minutes, c = {}, nowS = OPEN + 1200) => exitOf({ ...t, ...over }, minutes, { ...cfg, ...c }, 'Asia/Kolkata', nowS);
  assert.equal(go({}, mins(14, [[107, 90]])), null, 'the entry candle itself does not count');
  const moved = [{ time: OPEN + 900, price: 100, why: 'breakeven' }];
  assert.equal(go({ stopMoves: moved }, mins(19, [[101, 99.5]])), null, 'a move holds from the next candle');
  assert.deepEqual(go({ stopMoves: moved }, mins(20, [[101, 99.5]])), { time: OPEN + 1200, price: 100, outcome: 'breakeven' });
  assert.equal(go({}, mins(15, [[97, 96, 96.5]])).price, 96.5, 'a gap through the stop fills at the open');
  assert.equal(go({ dir: 'short', stop: 102, target: 94 }, mins(15, [[95, 93]])).outcome, 'target');
  // the target was reached while the strategy still followed it: a runner, so only the stop and the flat time are left
  assert.equal(go({ droppedFrom: OPEN + 960 }, mins(15, [[107, 105], [108, 106]])), null);
  // kept past its target: the new stop holds from the minute after the one that got there
  const after = { droppedFrom: OPEN + 960, keptFrom: OPEN + 900, stopMoves: [{ time: OPEN + 900, price: 100, why: 'after' }] };
  assert.equal(go(after, mins(15, [[107, 105], [108, 106]])), null);
  assert.deepEqual(go(after, mins(15, [[107, 105], [106, 99, 102]])), { time: OPEN + 900, price: 100, outcome: 'after' });
  const c = { flatAt: 922, flatExact: true }; // 15:22
  const end = mins(364, [[101, 99, 100], [101, 99, 100.2], [101, 99, 100.4], [101, 99, 100.6]]);
  assert.deepEqual(go({}, end, c), { time: OPEN + 367 * 60, price: 100.4, outcome: 'time' });
  assert.equal(go({}, end, { flatAt: 922, flatExact: false }), null, 'not exact: the candle closing at 15:25');
  assert.equal(go({}, end, { flatAt: 922, flatExact: false }, OPEN + 371 * 60).price, 100.6, 'its last minute never came: the last one before it');
});

test('ar-trader: a closed candle is decided only once its last minute is in, or REST has been asked', async () => {
  const run = async (arrives, rest) => {
    const x = await multi({ now: { enabled: true, lives: [live('A')] } });
    let asked = 0;
    Object.assign(x.tr.deps, { settleMs: 3000, backfillMinutes: async () => { asked += 1; return rest; } });
    const decided = [];
    x.tr.prepare = (nowS) => {
      const complete = nowS >= OPEN + 300;
      decided.push([complete, x.tr.data.minutes.length]);
      const { result, ...inputs } = fakeRun({ n: 1, formingLast: !complete });
      return { ...inputs, run: () => result };
    };
    const feed = (k) => x.tr.onMarket({ ltpc: null, quotes: [], ohlc: [{ interval: 'I1', ts: (OPEN + k * 60) * 1000, open: 100, high: 101, low: 99, close: 100, vol: 5 }], vtt: null }, 0);
    for (let k = 0; k < 4; k += 1) feed(k);
    let first = null;
    for (let ms = 300_034; ms < 330_000; ms += 500) {
      if (arrives != null && ms >= arrives && !x.tr.minuteMap.has(OPEN + 240)) feed(4);
      x.wall.now = OPEN * 1000 + ms;
      x.tr.dirty = true; // trades keep arriving
      await x.tr.step(OPEN * 1000 + ms);
      if (first == null && decided.at(-1)?.[0]) first = ms;
    }
    assert.ok(decided.some(([complete]) => !complete), 'open trades are followed while it waits');
    return { first, minutes: decided.find(([complete]) => complete)[1], asked };
  };
  const m4 = { time: OPEN + 240, open: 100, high: 101, low: 99, close: 100, volume: 5 };
  assert.deepEqual(await run(300_500, []), { first: 303_034, minutes: 5, asked: 0 }, 'in at once: after settleMs');
  assert.deepEqual(await run(314_000, []), { first: 314_034, minutes: 5, asked: 0 }, 'HINDALCO: when it arrives');
  assert.deepEqual(await run(null, [m4]), { first: 325_034, minutes: 5, asked: 1 }, 'never sent: from REST');
  assert.deepEqual(await run(null, []), { first: 325_034, minutes: 4, asked: 1 }, 'no trade in that minute: decided without it');
});
