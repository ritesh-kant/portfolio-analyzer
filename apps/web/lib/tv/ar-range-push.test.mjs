import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AR_STRATEGY_DEFAULTS, arStrategyDefaults, runArStrategy } from './ar-strategy.ts';
import { CHART_ONLY_KEYS, traderPart, untestedLive } from './ar-shared.ts';

// Four tests of the stretch rule (`flowRule: 'range'`), findings F-025 to F-028: `rangeLeaves` (price has left the
// level), `rangeEffort` (the failed push was hard), `rangeWick` (the push is read in the wicks) and `rangeLastPush`
// (only the latest push at the level). Each is off by default: absent, off or an odd value trades exactly as before.

const KEYS = ['rangeLeaves', 'rangeEffort', 'rangeWick', 'rangeLastPush'];
const TZ = 'America/New_York';
const H = 3600;

/** The near edge of the long zone in the scenario below: 0.705 of the 80 → 200 leg. */
const EDGE = 200 - 0.705 * 120;
/** Index of the first candle of a scenario's `tail`. */
const AT = 68;

/**
 * Hourly candles: an up trend (50 → 120 → 80 → 200) and a pull-back to 118, just above the long zone, then the `tail`
 * under test, then a rally to 205. A candle is { o, h, l, c, v = 100, d } (`d` = its delta, in one row at the close) or
 * with `rows` = [[bottom of the row, sold, bought], …] of height `step`. `short` mirrors prices and sides.
 */
function scenario(tail, { short = false, cfg = {}, scale = 1, shift = 0, step = 1, holes = [], end = Date.parse('2026-11-05T00:00:00-05:00') / 1000 } = {}) {
  const px = (p) => p * scale + shift;
  const list = [];
  let at = 80;
  for (const [to, n] of [[110, 15], [50, 15], [120, 10], [80, 10], [200, 10], [118, 8]]) {
    const by = (to - at) / n;
    for (let k = 0; k < n; k++) {
      list.push({ o: px(at), h: px(Math.max(at, at + by)), l: px(Math.min(at, at + by)), c: px(at + by) });
      at += by;
    }
  }
  assert.equal(list.length, AT);
  list.push(...tail);
  const last = tail[tail.length - 1].c;
  for (let k = 0; k < 5; k++) {
    const by = (px(205) - last) / 5;
    list.push({ o: last + k * by, h: last + (k + 1) * by, l: last + k * by, c: last + (k + 1) * by });
  }
  // `end` = the time of the first tail candle
  const t0 = end - AT * H;
  const m = short ? (p) => px(300) - p : (p) => p;
  const bars = [];
  const footprints = [];
  list.forEach(({ o, h, l, c, v = 100, d = (c >= o ? 0.4 : -0.4) * v, rows }, k) => {
    bars.push({ time: t0 + k * H, open: m(o), high: short ? m(l) : h, low: short ? m(h) : l, close: m(c), volume: v });
    const levels = (rows ?? [[c, (v - d) / 2, (v + d) / 2]]).map(([price, bid, ask]) => (short ? { price: m(price + step), bid: ask, ask: bid } : { price, bid, ask }));
    const delta = levels.reduce((n, r) => n + r.ask - r.bid, 0);
    footprints.push(holes.includes(k - AT) ? null : { poc: 0, levels, delta, total: levels.reduce((n, r) => n + r.ask + r.bid, 0), step, source: 'ticks' });
  });
  const base = { windowStart: 0, windowEnd: 1440, flatAt: 99999, envRule: 'efficiency', envWindow: 6, envWindow4h: 3, sideways: 'warn', range: 'swing', entry: 'close', minRR: 0, flowRule: 'range' };
  const r = runArStrategy(bars, { timeZone: TZ, chartSecs: H, footprints, cfg: { ...base, ...cfg } });
  return {
    r,
    bars,
    /** Tail candle that confirmed the first trade, null without one. */
    at: r.trades.length ? r.trades[0].confirmIndex - AT : null,
    trade: r.trades[0],
    text: (k) => r.reads.find((x) => x.index === AT + k)?.checks.confirmation.text ?? '',
  };
}
/** Runs a long and its mirror; both must confirm at the same candle. */
function both(tail, cfg) {
  const long = scenario(tail, { cfg });
  const short = scenario(tail, { cfg, short: true });
  assert.equal(short.at, long.at, `long ${long.at}, short ${short.at}: ${short.text(1)}`);
  if (long.at != null) assert.deepEqual([long.trade.dir, short.trade.dir], ['long', 'short']);
  return long;
}

test('all four are off by default on every market, and chart only', () => {
  for (const d of [AR_STRATEGY_DEFAULTS, arStrategyDefaults('Asia/Kolkata'), arStrategyDefaults(TZ)]) for (const k of KEYS) assert.equal(d[k], false, k);
  for (const k of KEYS) {
    assert.ok(CHART_ONLY_KEYS.includes(k), k);
    assert.equal(k in traderPart({ [k]: true }), false, k);
    assert.ok(untestedLive({ [k]: true }).includes(k), k);
    assert.equal(untestedLive({ [k]: false }).includes(k), false, k);
  }
});

// ---- rangeLeaves

/** Sellers fail at 108; `turn` is what follows. */
const LOW = { o: 118, h: 118, l: 108, c: 110, d: -40 };

test('rangeLeaves: a buying candle that closes down, or still inside the zone, does not confirm; the close out of it does', () => {
  const tail = [LOW, { o: 111, h: 113, l: 109, c: 110.5, d: 40 }, { o: 110.5, h: 115, l: 110, c: 114, d: 40 }, { o: 114, h: 120, l: 113, c: 119, d: 40 }];
  assert.equal(both(tail, {}).at, 1);
  const on = both(tail, { rangeLeaves: true });
  assert.equal(on.at, 3);
  assert.match(on.text(1), /price has not left the level: waiting for a candle that closes up and a close above the zone's edge 115\.40$/);
  assert.match(on.text(2), /price has not left the level: waiting for a close above the zone's edge 115\.40$/);
  // the stop is where it was: below the low, whichever candle confirms
  assert.equal(on.trade.stop < 108, true);
});

test('rangeLeaves: out of the zone but closed down is not enough; exactly at the edge is not past it', () => {
  const down = [LOW, { o: 119, h: 120, l: 114, c: 117, d: 40 }, { o: 117, h: 122, l: 116, c: 121, d: 40 }];
  assert.equal(both(down, {}).at, 1);
  assert.equal(both(down, { rangeLeaves: true }).at, 2);
  const edge = [LOW, { o: 110, h: 116, l: 109, c: EDGE, d: 40 }, { o: EDGE, h: 122, l: 114, c: 121, d: 40 }];
  assert.equal(scenario(edge, { cfg: { rangeLeaves: true } }).at, 2);
});

// ---- rangeEffort: absorbVol 1.5 × the usual 100, flipShare 10%

const TURN = { o: 110, h: 120, l: 109, c: 119, d: 60 };

test('rangeEffort: a push on 1.5 times the usual volume and 10% net selling counts, just less of either does not', () => {
  const push = (v, d) => [{ ...LOW, v, d }, TURN];
  assert.equal(both(push(150, -15), { rangeEffort: true }).at, 1);
  const thin = both(push(149, -40), { rangeEffort: true });
  assert.equal(thin.at, null);
  assert.match(thin.text(1), /not hard enough: its candles traded 1\.49× the usual volume, needs 1\.5×$/);
  const even = both(push(200, -18), { rangeEffort: true });
  assert.equal(even.at, null);
  assert.match(even.text(1), /not hard enough: net selling was 9\.0% of the volume, needs 10%$/);
  // off, all of them confirm
  for (const [v, d] of [[150, -15], [149, -40], [200, -18]]) assert.equal(both(push(v, d), {}).at, 1);
});

test('rangeEffort: the average of the push\'s candles, against the volume before its first one; both numbers are the settings', () => {
  // 120 + 200 over two candles = 160 each. The usual volume is read before the first, so the push does not raise it
  const two = [{ o: 118, h: 118, l: 112, c: 113, v: 120, d: -30 }, { o: 113, h: 113, l: 108, c: 110, v: 200, d: -30 }, TURN];
  assert.equal(scenario(two, { cfg: { rangeEffort: true } }).at, 2);
  assert.equal(scenario(two, { cfg: { rangeEffort: true, absorbVol: 1.7 } }).at, null);
  assert.equal(scenario(two, { cfg: { rangeEffort: true, flipShare: 0.2 } }).at, null);
  assert.equal(scenario(two, { cfg: { absorbVol: 1.7, flipShare: 0.2 } }).at, 2);
});

// ---- rangeWick

/** Sellers in the rows below the body (110–112), buyers above: the whole candle is +20. */
const WICK = { o: 110, h: 116, l: 106, c: 112, v: 220, rows: [[106, 60, 10], [108, 40, 10], [111, 0, 100]] };

test('rangeWick: selling in the lower wick counts although the whole candle was bought', () => {
  const tail = [WICK, { o: 112, h: 120, l: 111, c: 119, d: 60 }];
  const off = both(tail, {});
  assert.equal(off.at, null);
  assert.match(off.text(1), /no net selling into the low/);
  const on = both(tail, { rangeWick: true });
  assert.equal(on.at, 1);
  assert.match(on.text(1), /^selling in the lower wicks \d\d:\d\d.* \(delta −80 on 120\) held the low 106\.00, then .* delta \+60 \(recorded ticks\)$/);
});

test('rangeWick: selling in the body only is no push; the turn is weighed against the wick selling', () => {
  const body = { o: 116, h: 117, l: 106, c: 110, rows: [[107, 10, 20], [112, 80, 10]], v: 120 };
  const turn = { o: 110, h: 120, l: 109, c: 119, d: 60 };
  assert.equal(both([body, turn], {}).at, 1);
  const on = both([body, turn], { rangeWick: true });
  assert.equal(on.at, null);
  assert.match(on.text(1), /no net selling in the lower wicks into the low/);
  // the whole candle sold 20, its wick 200: a turn of +20 is a quarter of the first, not of the second
  const deep = { o: 112, h: 117, l: 106, c: 110, rows: [[107, 220, 20], [111, 0, 180]], v: 420 };
  const small = { o: 110, h: 120, l: 109, c: 119, d: 20 };
  assert.equal(both([deep, small], {}).at, 1);
  const weak = both([deep, small], { rangeWick: true });
  assert.equal(weak.at, 2); // the next candle's +40 makes it 60
  assert.match(weak.text(1), /waiting for the shift: .* delta \+20, needs 0\.25× the selling \(50\)/);
});

test('rangeWick: a row belongs to the wick by its middle, not by its bottom', () => {
  // body from 110: the row 109–110 (middle 109.5) is wick; the row 109.5–110.5 (middle 110.0) is not
  const low = (bottom) => ({ o: 110, h: 116, l: 108, c: 112, v: 220, rows: [[bottom, 100, 10], [112, 0, 110]] });
  const turn = { o: 112, h: 120, l: 111, c: 119, d: 60 };
  assert.equal(both([low(109), turn], { rangeWick: true }).at, 1);
  assert.equal(both([low(109.5), turn], { rangeWick: true }).at, null);
});

test('rangeEffort with rangeWick: one-sided is read on the wick rows alone', () => {
  // whole candle: 40 of 1,000 net sold = 4%. Its wick: 40 of 100 = 40%
  const low = { o: 110, h: 116, l: 106, c: 112, v: 1000, rows: [[107, 70, 30], [111, 450, 450]] };
  const tail = [low, { o: 112, h: 120, l: 111, c: 119, d: 60 }];
  assert.equal(both(tail, { rangeEffort: true }).at, null);
  assert.equal(both(tail, { rangeEffort: true, rangeWick: true }).at, 1);
});

/**
 * His example (FLOW-18, `WEHgjZhg5bI` 10:58): MNQ 5 minutes, 27 October 2026, prices read off the frame. Rows below the
 * body / all rows: 22:00 −231 / −48, 22:05 −61 / −27, 22:10 +672. OURS: the volumes (chosen to give those deltas), the
 * zone around his candles and the hourly candles that lead there, so the three stand an hour apart.
 */
const HIS = [
  { o: 29893, h: 29897.5, l: 29881.5, c: 29892.5, v: 3000, rows: [[29884, 1000, 769], [29894, 524, 707]] },
  { o: 29892.5, h: 29898.5, l: 29883.5, c: 29894, v: 3000, rows: [[29885.5, 1000, 939], [29894.5, 513.5, 547.5]] },
  { o: 29893.5, h: 29912.5, l: 29893.5, c: 29911.5, v: 3000, d: 672 },
];
const hisRun = (cfg) => scenario(HIS, { cfg, scale: 2, shift: 29890 - 2 * EDGE, step: 0.25, end: Date.parse('2026-10-27T22:00:00-04:00') / 1000 });

test('rangeWick: his example of 27 October: the 22:00 wick (−231) is the push, 22:05 does not turn it, 22:10 does', () => {
  const on = hisRun({ rangeWick: true });
  assert.equal(on.at, 2, on.text(2));
  assert.equal(on.trade.dir, 'long');
  assert.match(on.text(0), /selling 22:00 still making a new low/);
  assert.match(on.text(1), /^selling in the lower wicks 22:00 \(delta −231 on 1,769\) held the low 29881\.50; waiting for the shift: 23:00 delta −27, needs 0\.25× the selling \(58\)/);
  // −27 + 672: the turn is read from the totals
  assert.match(on.text(2), /delta \+645 \(recorded ticks\)$/);
  // off, the push is the 22:00 total
  assert.match(hisRun({}).text(1), /^selling 22:00 \(delta −48 on 3,000\) held the low 29881\.50; waiting/);
});

// ---- rangeLastPush

/** A first push to 105 without a turn, one candle wholly above the zone, then a second push that stops at 109. */
const TWICE = [
  { o: 118, h: 118, l: 105, c: 112, d: -200 },
  { o: 116, h: 119, l: 116, c: 118, d: 20 },
  { o: 118, h: 118, l: 109, c: 111, d: -30 },
  { o: 111, h: 116, l: 110, c: 115, d: 35 },
];

test('rangeLastPush: after a drop back the new push is judged alone; the stop stays past the first low', () => {
  // off: +20 −30 +35 = +25 against 200 sold. On: +35 against 30 sold
  const off = both(TWICE, {});
  assert.notEqual(off.at, 3);
  assert.match(off.text(3), /waiting for the shift/);
  const on = both(TWICE, { rangeLastPush: true });
  assert.equal(on.at, 3);
  assert.match(on.text(2), /^back in the zone since \d\d:\d\d.*, a new push; selling .* still making a new low of this push/);
  assert.match(on.text(3), /^new push: selling .*\(delta −30 on 100\) held the low 109\.00, then /);
  assert.equal(on.trade.flow.absorbIndex, AT + 2);
  assert.equal(on.trade.flow.absorbPrice, 109);
  assert.equal(on.trade.touchIndex, AT);
  assert.ok(on.trade.stop < 105, `${on.trade.stop}`);
});

test('rangeLastPush: an earlier failure does not carry over, the new push has to fail by itself', () => {
  // back in the zone on buying: off, that is the turn after the first push. On, nobody has sold in this push
  const tail = [{ o: 118, h: 118, l: 105, c: 112, d: -200 }, { o: 116, h: 119, l: 116, c: 118, d: 20 }, { o: 118, h: 119, l: 109, c: 118.5, d: 60 }];
  assert.equal(both(tail, {}).at, 2);
  const on = both(tail, { rangeLastPush: true });
  assert.notEqual(on.at, 2);
  assert.match(on.text(2), /^back in the zone since .*, a new push; no net selling into the low/);
});

test('rangeLastPush: a candle that still reached the edge is no drop back', () => {
  const tail = TWICE.map((b, k) => (k === 1 ? { ...b, l: EDGE } : b));
  const pick = (cfg) => { const { r } = scenario(tail, { cfg }); return JSON.stringify([r.trades, r.skips, r.reads, r.ends]); };
  assert.equal(pick({ rangeLastPush: true }), pick({}));
});

test('rangeLastPush: a candle without recorded ticks before the new push still refuses; the window counts from the first touch', () => {
  const hole = scenario(TWICE, { cfg: { rangeLastPush: true }, holes: [1] });
  assert.equal(hole.at, null);
  assert.match(hole.text(3), /for 1 of the candles since the touch/);
  assert.equal(scenario(TWICE, { cfg: { rangeLastPush: true, confirmWithin: 3 } }).at, 3);
  assert.equal(scenario(TWICE, { cfg: { rangeLastPush: true, confirmWithin: 2 } }).at, null);
});

test('rangeLastPush moves the start for the others: the usual volume and the wicks are read from the new push', () => {
  // the first push was heavy, the second is not
  const tail = TWICE.map((b, k) => (k === 0 ? { ...b, v: 900 } : k === 3 ? { ...b, d: 90 } : b));
  assert.equal(scenario(tail, { cfg: { rangeEffort: true } }).at, 3);
  const on = scenario(tail, { cfg: { rangeEffort: true, rangeLastPush: true } });
  assert.equal(on.at, null);
  assert.match(on.text(3), /^new push: .*not hard enough: its candles traded 1\.00× the usual volume/);
});

// ---- off

test('absent, off and odd values: the same trades, skips, texts and funnel ends; the other flow rules never read them', () => {
  const tails = [TWICE, [WICK, TURN], [LOW, { o: 111, h: 113, l: 109, c: 110.5, d: 40 }, TURN], [{ ...LOW, v: 120, d: -5 }, TURN]];
  const pick = (tail, cfg, short) => { const { r } = scenario(tail, { cfg, short }); return JSON.stringify([r.trades, r.skips, r.reads, r.ends]); };
  const all = (v) => Object.fromEntries(KEYS.map((k) => [k, v]));
  for (const tail of tails) for (const short of [false, true]) {
    const absent = pick(tail, {}, short);
    for (const v of [false, undefined, null, 0, 1, 'true', 'on', {}]) assert.equal(pick(tail, all(v), short), absent, String(v));
    for (const flowRule of ['tree', 'range2', 'minute', 'video', 'ours']) assert.equal(pick(tail, { flowRule, ...all(true) }, short), pick(tail, { flowRule }, short), flowRule);
  }
});
