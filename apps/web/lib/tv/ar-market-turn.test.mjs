import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AR_STRATEGY_DEFAULTS, arStrategyDefaults, runArStrategy, turnModesOf } from './ar-strategy.ts';
import { CHART_ONLY_KEYS, cleanCfg, traderPart, untestedLive } from './ar-shared.ts';
import { givenBack, trendMoves, wrongSideOfVwap } from './market-turn.ts';

// `…TrendUsed` and `…VwapSide`: a level traded with a 4h trend that is mostly given back, or on the wrong side of VWAP.

const IST = 'Asia/Kolkata';
const KEYS = ['gammaTrendUsed', 'sessionTrendUsed', 'gammaVwapSide', 'sessionVwapSide'];
const P = (index, kind, price, confirmedAt) => ({ index, kind, price, confirmedAt });

test('the TCS case: up move 2497.10 → 2759.30, 97% given back at 2505.40', () => {
  const moves = trendMoves(new Array(8).fill({}), [P(0, 'H', 2677.6, 1), P(2, 'L', 2497.1, 3), P(4, 'H', 2759.3, 5)]);
  assert.deepEqual(moves[5].up, { from: 2497.1, to: 2759.3 });
  assert.equal(givenBack(moves[7], 'long', 2505.4).toFixed(2), '0.97');
  assert.equal(givenBack(moves[7], 'long', 2759.3), 0);
  // a swing counts only from the candle that confirms it
  assert.equal(moves[4].up, null);
  assert.equal(givenBack(moves[4], 'long', 2505.4), null);
});

test('a later higher low is a pull-back inside the up move, not its start; the short side is the mirror', () => {
  const up = trendMoves(new Array(6).fill({}), [P(0, 'L', 100, 0), P(1, 'H', 200, 1), P(2, 'L', 150, 3)]).at(-1);
  assert.deepEqual(up.up, { from: 100, to: 200 });
  assert.equal(givenBack(up, 'long', 151), 0.49);
  const down = trendMoves(new Array(6).fill({}), [P(0, 'H', 200, 0), P(1, 'L', 100, 1), P(2, 'H', 150, 3)]).at(-1);
  assert.equal(givenBack(down, 'short', 190), 0.9);
});

test('VWAP: below it is wrong for a long, above it for a short; no VWAP marks nothing', () => {
  assert.equal(wrongSideOfVwap('long', 99, 100), true);
  assert.equal(wrongSideOfVwap('long', 101, 100), false);
  assert.equal(wrongSideOfVwap('short', 101, 100), true);
  assert.equal(wrongSideOfVwap('short', 100, 100), false);
  assert.equal(wrongSideOfVwap('long', 99, null), false);
});

test('off by default everywhere, each location reads its own, other locations have none', () => {
  for (const c of [AR_STRATEGY_DEFAULTS, arStrategyDefaults(IST)]) for (const k of KEYS) assert.equal(c[k], 'off', k);
  const cfg = { gammaTrendUsed: 'block', sessionTrendUsed: 'tag', gammaVwapSide: 'tag', sessionVwapSide: 'block' };
  assert.deepEqual(turnModesOf(cfg, { noun: 'gamma level' }), { used: 'block', vwap: 'tag' });
  assert.deepEqual(turnModesOf(cfg, { noun: 'session level' }), { used: 'tag', vwap: 'block' });
  for (const leg of [{ noun: 'week range' }, { noun: 'ib level' }, { noun: 'session level', wk: true }, { noun: 'session level', vm: true }]) assert.deepEqual(turnModesOf(cfg, leg), { used: 'off', vwap: 'off' });
  assert.deepEqual(turnModesOf({ gammaTrendUsed: true }, { noun: 'gamma level' }), { used: 'off', vwap: 'off' });
});

test('saved with a preset, listed before one goes live, never sent by the chart’s own edits', () => {
  for (const k of [...KEYS, 'trendUsedShare']) assert.ok(CHART_ONLY_KEYS.includes(k), k);
  assert.deepEqual(cleanCfg({ gammaTrendUsed: 'tag', trendUsedShare: 0.9 }), { gammaTrendUsed: 'tag', trendUsedShare: 0.9 });
  assert.deepEqual(traderPart({ gammaVwapSide: 'block' }), {});
  assert.ok(untestedLive({ gammaTrendUsed: 'block' }).includes('gammaTrendUsed'));
});

// ── the strategy, on previous-session levels ──

const M5 = 300;
/** 5-minute NSE sessions over a made-up price path. */
function nse(days, px) {
  const out = [];
  let open = Date.parse('2026-10-01T09:15:00+05:30') / 1000;
  for (let d = 0; d < days; open += 86400) {
    const dow = new Date((open + 19800) * 1000).getUTCDay();
    if (dow === 0 || dow === 6) continue;
    for (let k = 0; k < 75; k++) {
      const c = px(out.length);
      const p = out.length ? out.at(-1).close : c;
      out.push({ time: open + k * M5, open: p, high: Math.max(p, c) + 0.1, low: Math.min(p, c) - 0.1, close: c, volume: 100 });
    }
    d++;
  }
  return out;
}
const market = nse(40, (n) => 1000 + 12 * Math.sin(n / 55) + 4 * Math.sin(n / 9) + 40 * Math.sin(n / 480));
const footprints = market.map((b) => {
  const d = (b.close >= b.open ? 1 : -1) * 40;
  return { poc: 0, levels: [{ price: b.close, bid: (100 - d) / 2, ask: (100 + d) / 2 }], delta: d, total: 100, step: 1, source: 'ticks' };
});
const CFG = { windowStart: 0, windowEnd: 1440, flatAt: 99999, sideways: 'warn', gammaCounter: 'warn', fibZones: false, sessionLevels: 'on', sessionRequireStack: false, sessionInsideFib: false, entry: 'close', chopRule: 'off', minVolume: 0, minRR: 0.1, locVersion: 2, trendUsedShare: 0.5 };
const go = (cfg) => runArStrategy(market, { timeZone: IST, chartSecs: M5, footprints, cfg: { ...CFG, ...cfg } });
const plain = ({ trendUsed: _u, wrongVwap: _v, ...t }) => t;
const off = go({});

for (const [key, field, why] of [['sessionTrendUsed', 'trendUsed', 'used'], ['sessionVwapSide', 'wrongVwap', 'vwap']]) {
  test(`${key}: off = as before, tag marks and changes nothing, block refuses the marked ones`, () => {
    assert.ok(off.trades.length > 3, `${off.trades.length} trades to test on`);
    assert.ok(off.trades.every((t) => !('trendUsed' in t) && !('wrongVwap' in t)));
    assert.deepEqual(go({ [key]: 'nonsense' }), off);
    const tag = go({ [key]: 'tag' });
    assert.deepEqual(tag.trades.map(plain), off.trades);
    assert.deepEqual(tag.skips, off.skips);
    const marked = tag.trades.filter((t) => t[field] != null);
    assert.ok(marked.length > 0 && marked.length < tag.trades.length, `${marked.length} of ${tag.trades.length} marked`);
    const block = go({ [key]: 'block' });
    assert.ok(block.trades.every((t) => t[field] == null));
    const refused = block.ends.filter((e) => e.why === why);
    assert.ok(refused.length >= 1);
    // the first marked trade is refused on the very candle that confirmed it
    assert.ok(refused.some((e) => e.index === marked[0].confirmIndex));
    // the gamma switch does not touch previous-session levels
    assert.deepEqual(go({ [key.replace('session', 'gamma')]: 'block' }), off);
  });
}

test('the marks are right at each confirming close, and never from later candles', () => {
  const tag = go({ sessionTrendUsed: 'tag', sessionVwapSide: 'tag' });
  assert.ok(tag.trades.some((t) => t.trendUsed != null) && tag.trades.some((t) => t.wrongVwap != null));
  for (const t of tag.trades) {
    const i = t.confirmIndex;
    let from = i;
    while (from > 0 && market[from].time - market[from - 1].time === M5) from--;
    const day = market.slice(from, i + 1);
    const vwap = day.reduce((s, b) => s + ((b.high + b.low + b.close) / 3) * b.volume, 0) / day.reduce((s, b) => s + b.volume, 0);
    assert.equal(t.wrongVwap != null, wrongSideOfVwap(t.dir, market[i].close, vwap));
    if (t.trendUsed != null) assert.ok(t.trendUsed >= 0.5);
    const cut = runArStrategy(market.slice(0, i + 1), { timeZone: IST, chartSecs: M5, footprints: footprints.slice(0, i + 1), cfg: { ...CFG, sessionTrendUsed: 'tag', sessionVwapSide: 'tag' } }).trades.at(-1);
    assert.deepEqual([cut.trendUsed, cut.wrongVwap], [t.trendUsed, t.wrongVwap]);
  }
});
