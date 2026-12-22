import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AR_STRATEGY_DEFAULTS, LEGACY_LOCATIONS, runArStrategy } from './ar-strategy.ts';
import { CHART_ONLY_KEYS, traderPart, untestedLive } from './ar-shared.ts';
import { deadStrike, firstLevelBefore, gammaLevelInfo, snapFromResponse, wallZoneEdge } from './gamma-history.ts';
import { computeLevels, strikeSizes } from './gex.ts';
import { resolveCfg } from '../../ar-trader/core.ts';

// His gamma refinements (video luMedeeFVug), 2026-12-22: dead strikes, no runner in positive gamma, the HVL as a key
// level, and the stacked / single wording. Path helpers as in ar-strategy.test.mjs.
const TZ = 'America/New_York';
const H = 3600;
const T0 = Date.parse('2026-11-02T00:00:00-05:00') / 1000;
const W = 30;
const KEYS = ['gammaPlanHvl', 'gammaDeadShare', 'gammaPositiveRunner'];

function segments(start, legs) {
  const d = Math.sign(legs[0][0] - start) || 1;
  const out = [];
  let px = start + 30 * d;
  let t = T0 - W * H;
  for (const [to, n] of [[start + 60 * d, W / 2], [start, W / 2], ...legs]) {
    const step = (to - px) / n;
    for (let s = 0; s < n; s++) {
      out.push({ time: t, open: px, high: Math.max(px, px + step), low: Math.min(px, px + step), close: px + step, volume: 100 });
      px += step;
      t += H;
    }
  }
  return out;
}
const footprints = (bars) =>
  bars.map((b) => {
    const d = (b.close >= b.open ? 1 : -1) * 40;
    return { poc: 0, levels: [{ price: b.close, bid: (100 - d) / 2, ask: (100 + d) / 2 }], delta: d, total: 100, step: 1, source: 'ticks' };
  });
const snap = (asOf, { flip = 180, calls = [230], puts = [120], stacks = [], sizes } = {}) => {
  const set = { flip, callWalls: [], putWalls: [], gammaWall: null, netGex: -1e9, tw: { calls, puts }, cT: null, pT: null, stacks, ...(sizes ? { sizes } : {}) };
  return { asOf, symbol: 'NQ=F', spot: 150, scale: 1, convention: 'dealer_long_calls', days: 45, expiries: [], all: set, nearest: set };
};
const run = (bars, gamma, cfg = {}) =>
  runArStrategy(bars, {
    footprints: footprints(bars),
    timeZone: TZ,
    chartSecs: H,
    gamma,
    cfg: {
      windowStart: 0, windowEnd: 1440, flatAt: 99999, envRule: 'efficiency', envWindow: 6, envWindow4h: 3, sideways: 'warn', range: 'swing',
      entry: 'close', gamma: 'levels', gammaFresh: 1e7, breakeven: 0, trail: 'off', gammaCounter: 'warn', gammaPlan: 0, gammaPositiveTarget: 'major',
      ...cfg,
    },
  });
// falls 200 → 150, rallies to 179 (buyers fail under the HVL at 180), then drops to 115
const HVL_FAIL = [[150, 10], [179, 6], [115, 11]];
const sizes = (levels, maxOi = 1000, maxVol = 1000) => ({ maxOi, maxVol, levels: levels.map(([strike, oi, vol]) => ({ strike, oi, vol })) });

test('defaults: on for new settings; settings saved before, and the live trader, trade as they did', () => {
  assert.deepEqual(KEYS.map((k) => AR_STRATEGY_DEFAULTS[k]), [false, 0.1, false]);
  assert.deepEqual([LEGACY_LOCATIONS.gammaDeadShare, LEGACY_LOCATIONS.gammaPositiveRunner], [0, true]);
  const live = resolveCfg({ runner: true, targetR: 2.2 });
  assert.deepEqual(KEYS.map((k) => live[k]), [false, 0, true]);
  for (const k of KEYS) assert.ok(CHART_ONLY_KEYS.includes(k), k);
  assert.deepEqual(Object.keys(traderPart({ gammaPlanHvl: true, gammaDeadShare: 0.2, gammaPositiveRunner: false, minRR: 2 })), ['minRR']);
  assert.deepEqual(untestedLive({ minRR: 2 }), []);
  const fresh = untestedLive({ locVersion: 2 });
  assert.ok(fresh.includes('gammaDeadShare') && fresh.includes('gammaPositiveRunner'), 'said before a new preset is made live');
});

test('strike sizes: calls + puts per level strike, live expiries only, beside the busiest strike; stored in the snapshot', () => {
  const now = 1_800_000_000;
  const row = (strike, kind, oi, volume, expiry = now + 86400) => ({ strike, kind, oi, volume, iv: 0.15, expiry });
  const rows = [row(90, 'PE', 500, 20), row(90, 'CE', 100, 5), row(100, 'CE', 50, 900), row(110, 'CE', 700, 10), row(110, 'CE', 9999, 9999, now - 1)];
  assert.deepEqual(strikeSizes(rows, now, [110, 90, 110, 95]), { maxOi: 700, maxVol: 900, levels: [{ strike: 90, oi: 600, vol: 25 }, { strike: 110, oi: 700, vol: 10 }] });
  const all = computeLevels(rows, 100, now);
  const s = snapFromResponse({ supported: true, symbol: 'X', asOf: now, spot: 100, all, nearest: all }, 45);
  assert.deepEqual(s.nearest.sizes, all.sizes);
  for (const l of gammaLevelInfo(s, 'nearest', 4)) if (l.kind !== 'flip') assert.ok(all.sizes.levels.some((z) => z.strike === l.price), `${l.name} has a size`);
});

test('dead strike: thin in EITHER open interest or volume (his words); never without sizes; the HVL never', () => {
  const g = snap(0, { sizes: sizes([[230, 99, 99], [120, 99, 500], [110, 100, 0]]) }).all;
  assert.equal(deadStrike(g, 230, 0.1), 'oi');
  assert.equal(deadStrike(g, 120, 0.1), 'oi', 'busy today, but little open interest');
  assert.equal(deadStrike(g, 110, 0.1), 'volume', 'open interest is there, no volume');
  assert.equal(deadStrike(snap(0, { sizes: sizes([[230, 100, 100]]) }).all, 230, 0.1), null, 'exactly the share counts as alive');
  assert.equal(deadStrike(g, 230, 0), null, 'off');
  assert.equal(deadStrike(g, 999, 0.1), null, 'unknown strike');
  assert.equal(deadStrike(snap(0).all, 230, 0.1), null, 'older snapshot');
  const early = (oi) => deadStrike(snap(0, { sizes: sizes([[230, oi, 0]], 1000, 0) }).all, 230, 0.1);
  assert.deepEqual([early(5), early(500)], ['oi', null], 'nothing traded yet: open interest alone decides');
  const s = snap(0, { flip: 180, sizes: sizes([[180, 1, 1], [230, 1, 1]]) });
  assert.deepEqual(gammaLevelInfo(s, 'all', 4, 0.1).filter((l) => l.dead).map((l) => l.name), ['C1']);
  assert.equal(firstLevelBefore(s, 'long', 190, 300, 'all', 'any', 4).name, 'C1');
  assert.equal(firstLevelBefore(s, 'long', 190, 300, 'all', 'any', 4, 0.1), null);
  const zone = snap(0, { puts: [120, 110], stacks: [{ strike: 110, labels: ['P2', 'nPV'] }], sizes: sizes([[110, 1, 1]]) });
  assert.equal(wallZoneEdge(zone, 'all', 120, 'up'), 110);
  assert.equal(wallZoneEdge(zone, 'all', 120, 'up', 2, 0.1), null);
});

test('a dead strike is neither a location nor a target, and the chart says so once', () => {
  const bars = segments(200, HVL_FAIL);
  const dead = [snap(T0 + 8 * H, { puts: [140, 100], stacks: [{ strike: 120, labels: ['Ab1', 'POI', 'PV', 'D−'] }], sizes: sizes([[140, 5, 5], [120, 900, 900], [100, 900, 900]]) })];
  assert.equal(run(bars, dead, { gammaDeadShare: 0 }).trades[0].target, 140);
  const r = run(bars, dead, { gammaDeadShare: 0.1 });
  assert.equal(r.trades[0].target, 120, 'the dead put wall is skipped as a target');
  assert.equal(r.trades.some((t) => t.gamma.at === 'P1'), false);
  const said = r.skips.filter((k) => /P1 140\.00, a dead strike: its open interest is under 10%/.test(k.reason));
  assert.equal(said.length, 1, JSON.stringify(r.skips));
  assert.equal(said[0].dir, 'long');
});

test('the day\'s plan is made on open interest: a level quiet at the open is traded once volume comes, not before', () => {
  const bars = segments(100, [[150, 10], [121, 6], [185, 11]]);
  const s = (h, vol, oi = 900) => snap(T0 + h * H, { flip: 100, calls: [230], puts: [120], stacks: [{ strike: 120, labels: ['P1', 'POI', 'Ab1'] }], sizes: sizes([[120, oi, vol], [230, 900, 900]]) });
  const cfg = { gammaPlan: 1, gammaDeadShare: 0.1 };
  assert.deepEqual(run(bars, [s(2, 5), s(12, 900)], cfg).trades.map((t) => t.gamma.at), ['P1'], 'planned while quiet, live when price arrives');
  const quiet = run(bars, [s(2, 5)], cfg);
  assert.equal(quiet.trades.length, 0);
  assert.ok(quiet.skips.some((k) => /P1 120\.00, a dead strike: its volume so far is under 10%/.test(k.reason)));
  // little open interest at the open: not planned, whatever its volume does later
  assert.equal(run(bars, [s(2, 900, 5), s(12, 900)], cfg).trades.length, 0);
});

test('positive gamma: no runner past the target; negative gamma, a stale snapshot, or the switch keep it', () => {
  // sellers fail at P1 120, then price runs far past a 2.2R target
  const bars = segments(100, [[150, 10], [121, 6], [300, 20]]);
  const at = (flip) => [snap(T0 + 8 * H, { flip, calls: [290], puts: [120] })];
  const cfg = { targetR: 2.2, runner: true };
  const quick = run(bars, at(100), { ...cfg, gammaPositiveRunner: false }).trades[0];
  assert.deepEqual([quick.gamma.regime, quick.outcome], ['positive', 'target']);
  assert.ok(Math.abs(quick.r - 2.2) < 1e-6 || quick.r > 2.2, 'exits at the target (or the open past it)');
  const kept = run(bars, at(100), { ...cfg, gammaPositiveRunner: true }).trades[0];
  assert.ok(kept.exitIndex == null || kept.exitIndex > quick.exitIndex, 'the switch keeps the runner');
  assert.equal(kept.entryIndex, quick.entryIndex);
  // the short under the HVL is in negative gamma: the runner stays whatever the switch says
  const short = segments(200, [[150, 10], [179, 6], [20, 20]]);
  const neg = [snap(T0 + 8 * H, { puts: [30] })];
  const a = run(short, neg, { ...cfg, gammaPositiveRunner: false }).trades[0];
  assert.equal(a.gamma.regime, 'negative');
  assert.deepEqual(a, run(short, neg, { ...cfg, gammaPositiveRunner: true }).trades[0]);
  assert.notEqual(a.outcome, 'target');
});

test('gammaPlanHvl: the HVL is always one of the planned levels, and stays so when it moves', () => {
  const bars = segments(200, HVL_FAIL);
  const stacks = [{ strike: 230, labels: ['Ab1', 'C1', 'nCV', 'CV'] }, { strike: 120, labels: ['P1', 'POI'] }];
  const one = [snap(T0 + 8 * H, { stacks })];
  assert.equal(run(bars, one, { gammaPlan: 2 }).trades.length, 0, 'by labels: C1 and P1');
  const pinned = run(bars, one, { gammaPlan: 2, gammaPlanHvl: true });
  assert.deepEqual(pinned.reads.find((r) => r.keyLevels).keyLevels.names, ['HVL 180.00', 'C1 230.00']);
  assert.deepEqual(pinned.trades.map((t) => t.gamma.at), ['HVL']);
  // planned at 185, at 180 in the next snapshot: still the planned level
  const moved = [snap(T0 + 8 * H, { flip: 185, stacks }), snap(T0 + 11 * H, { stacks })];
  assert.deepEqual(run(bars, moved, { gammaPlan: 2, gammaPlanHvl: true }).trades.map((t) => t.gamma.at), ['HVL']);
});

test('the checklist says what to expect at a stacked and at a single strike, never at the HVL', () => {
  const bars = segments(100, [[150, 10], [121, 6], [185, 11]]);
  const text = (stacks) => run(bars, [snap(T0 + 8 * H, { flip: 100, stacks })]).reads.map((r) => r?.checks?.location?.text ?? '').join('\n');
  assert.match(text([{ strike: 120, labels: ['P1', 'POI', 'PV'] }]), /3 labels on this strike \(P1·POI·PV\): a stacked level, so chop and several tests are more likely/);
  assert.match(text([]), /one gamma label only: a quicker reaction is more likely, unless price structure overlaps/);
  // a snapshot from before labels were recorded (2026-11-28) says neither
  const old = snap(T0 + 8 * H, { flip: 100 });
  delete old.all.stacks;
  const said = run(bars, [old]).reads.map((r) => r?.checks?.location?.text ?? '').join('\n');
  assert.match(said, /reached P1/);
  assert.doesNotMatch(said, /one gamma label|stacked level/);
  const hvl = run(segments(200, HVL_FAIL), [snap(T0 + 8 * H)]).reads.map((r) => r?.checks?.location?.text ?? '').filter((t) => /reached HVL/.test(t));
  assert.ok(hvl.length && hvl.every((t) => !/one gamma label|stacked level/.test(t)));
});
