import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { AR_STRATEGY_DEFAULTS, arStrategyDefaults, LOCATION_SOURCES, LOCATION_TURN_KEYS, runArStrategy, turnModesOf } from './ar-strategy.ts';
import { CHART_ONLY_KEYS, cleanCfg, traderPart, untestedLive } from './ar-shared.ts';
import { LOCATION_TAGS } from '../../components/tv/location-tags.ts';
import { SETTING } from '../../components/tv/setting-names.ts';
import { givenBack, trendMoves, wrongSideOfVwap } from './market-turn.ts';

// `<source>TrendUsed` and `<source>VwapSide`: a level traded with a 4h trend that is mostly given back, or on the wrong side of VWAP.

const IST = 'Asia/Kolkata';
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

test('off by default at every location', () => {
  for (const c of [AR_STRATEGY_DEFAULTS, arStrategyDefaults(IST), {}]) for (const source of LOCATION_SOURCES) assert.deepEqual(turnModesOf(c, source), { used: 'off', share: 0.886, vwap: 'off' }, source);
});

test('each location is independent: setting one changes no other', () => {
  for (const source of LOCATION_SOURCES) {
    const c = { ...AR_STRATEGY_DEFAULTS, [`${source}TrendUsed`]: 'block', [`${source}TrendUsedShare`]: 0.5, [`${source}VwapSide`]: 'tag' };
    for (const other of LOCATION_SOURCES) assert.deepEqual(turnModesOf(c, other), other === source ? { used: 'block', share: 0.5, vwap: 'tag' } : { used: 'off', share: 0.886, vwap: 'off' }, `${source} → ${other}`);
  }
  // a preset saved on 2026-12-23 (gamma and previous-session only) keeps its choices; junk is off
  assert.deepEqual(turnModesOf({ gammaTrendUsed: 'tag' }, 'gamma'), { used: 'tag', share: 0.886, vwap: 'off' });
  assert.deepEqual(turnModesOf({ gammaTrendUsed: true, gammaVwapSide: 'common' }, 'gamma'), { used: 'off', share: 0.886, vwap: 'off' });
});

test('every location, a new one included, has its own settings, their names and the controls in its card', () => {
  assert.deepEqual(Object.keys(LOCATION_TAGS).sort(), [...LOCATION_SOURCES].sort());
  const page = readFileSync(new URL('../../components/tv/indicator-dialog.tsx', import.meta.url), 'utf8');
  for (const source of LOCATION_SOURCES) {
    for (const k of [`${source}TrendUsed`, `${source}TrendUsedShare`, `${source}VwapSide`]) {
      assert.ok(k in AR_STRATEGY_DEFAULTS, k);
      assert.ok(SETTING[k], `a name for ${k}`);
    }
    assert.ok(page.includes(`{turnFilters('${source}')}`), `the ${source} card shows its settings`);
    assert.ok(page.includes(`...turnKeys('${source}')`), `the ${source} card counts and resets its settings`);
  }
});

test('saved with a preset, listed before one goes live, never sent by the chart’s own edits', () => {
  for (const k of LOCATION_TURN_KEYS) assert.ok(CHART_ONLY_KEYS.includes(k), k);
  assert.deepEqual(cleanCfg({ gammaTrendUsed: 'tag', fibTrendUsedShare: 0.9 }), { gammaTrendUsed: 'tag', fibTrendUsedShare: 0.9 });
  assert.deepEqual(traderPart({ gammaVwapSide: 'block', fibTrendUsed: 'tag' }), {});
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
const CFG = { windowStart: 0, windowEnd: 1440, flatAt: 99999, sideways: 'warn', gammaCounter: 'warn', fibZones: false, sessionLevels: 'on', sessionRequireStack: false, sessionInsideFib: false, entry: 'close', chopRule: 'off', minVolume: 0, minRR: 0.1, locVersion: 2, sessionTrendUsedShare: 0.5 };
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
    // no other location's switch touches previous-session levels
    for (const other of LOCATION_SOURCES) if (other !== 'session') assert.deepEqual(go({ [key.replace('session', other)]: 'block' }), off, other);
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
