// Run: node --experimental-strip-types --no-warnings --test lib/phone/presets.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveCfg } from '../../ar-trader/core.ts';
import { SETTING } from '../../components/tv/setting-names.ts';
import { missing, runOfKept, withAnswers } from './kept-run.ts';
import { buildPresets, presetItems, replayCfg } from './presets.ts';
import { plainChanges, plainRules } from './rules.ts';

const at = (s) => Date.parse(`${s}+05:30`);
const NOON = at('2026-12-23T12:00:00');
const LIVE_AT = at('2026-12-19T14:40:44');
const saved = (name, settings = {}, updatedAt = 1, market) => ({ _id: name.toLowerCase(), name, settings, updatedAt, ...(market ? { market } : {}) });
const live = (name, cfg = {}, appliedAt = LIVE_AT) => ({ name, cfg, appliedAt });
const run = (days, trades) => ({ days, trades: trades.map(([when, net, source]) => ({ at: at(when) / 1000, day: when.slice(0, 10), key: 'K', net, source })) });
const paper = (preset, day, pnl, more = {}) => ({ preset, day, status: 'closed', dir: 'long', qty: 100, entry: 1000, exit: 1000 + pnl / 100, pnl, ...more });
const build = (o = {}) => {
  const items = presetItems(o.presets ?? [], { lives: o.lives ?? [] });
  return buildPresets({ enabled: true, pending: 0, nowMs: NOON, trades: [], ...o, items, runs: new Map(Object.entries(o.runs ?? {})) });
};
const rule = (cfg, name) => plainRules(resolveCfg({ locVersion: 2, ...cfg }, true)).find((r) => r.name === name);

test('live first, then the newest saved; stocks are left out; a live one whose saved copy is gone stays', () => {
  const r = build({ presets: [saved('Old', {}, 1), saved('New', {}, 3), saved('S', {}, 9, 'stocks'), saved('Mine', {}, 2)], lives: [live('Mine'), live('Gone')] });
  assert.deepEqual(r.presets.map((p) => [p.name, p.live]), [['Mine', true], ['Gone', true], ['New', false], ['Old', false]]);
  assert.deepEqual(r.presets[1].changes, []);
});

test('a control from before several could be live: its one preset is the live one', () => {
  assert.equal(presetItems([saved('A')], { live: live('A') })[0].live.name, 'A');
});

test('a live preset is replayed as it trades, not as it was saved since', () => {
  const [item] = presetItems([saved('A', { minRR: 3, locVersion: 2 })], { lives: [live('A', { minRR: 2, locVersion: 2, continuation: 'also' })] });
  assert.equal(item.cfg.minRR, 2);
  assert.equal(item.cfg.continuation, 'off');
  assert.equal(replayCfg({ minRR: 3, footprint: 'estimates' }).footprint, 'ticks');
});

test('paper result: its own trades after charges, open and other presets left out', () => {
  const [p] = build({ presets: [saved('A')], lives: [live('A')], trades: [paper('A', '2026-12-21', 5000), paper('a', '2026-12-22', -3000), paper('B', '2026-12-22', 9000), paper(null, '2026-12-22', 9000), paper('A', '2026-12-23', 1, { status: 'open' })] }).presets;
  assert.equal(p.paper.trades, 2);
  assert.equal(p.paper.won, 1);
  assert.ok(p.paper.net < 2000 && p.paper.net > 1500);
  assert.equal(p.paper.since, '2026-12-19');
});

test('paper trades from before it was last put live: since the first of them', () => {
  const [p] = build({ presets: [saved('A')], lives: [live('A', {}, NOON)], trades: [paper('A', '2026-12-21', 5000)] }).presets;
  assert.deepEqual([p.since, p.paper.since], ['2026-12-23', '2026-12-21']);
});

test('settings put live after the close trade from the next day, and older paper trades are marked as earlier', () => {
  const p = (applied, days) => build({ presets: [saved('A')], lives: [live('A', {}, at(applied))], trades: days.map((d) => paper('A', d, 100)) }).presets[0];
  const late = p('2026-12-23T22:48:11', ['2026-12-21', '2026-12-23']);
  assert.deepEqual([late.since, late.paper.since, late.paper.earlier], ['2026-12-24', '2026-12-21', true]);
  assert.equal(p('2026-12-23T15:29:59', []).since, '2026-12-23');
  assert.equal(p('2026-12-23T22:48:11', ['2026-12-21', '2026-12-24']).paper.earlier, false);
  assert.equal(p('2026-12-24T00:10:00', []).since, '2026-12-24');
});

test('replay: every recorded day, split at the moment it went live, by place', () => {
  const days = ['2026-12-18', '2026-12-21', '2026-12-22'];
  const [p] = build({
    presets: [saved('A')], lives: [live('A')],
    runs: { a: run(days, [['2026-12-18T10:00:00', 100, 'gamma'], ['2026-12-18T11:00:00', -20, 'gamma'], ['2026-12-22T10:00:00', -50, 'session']]) },
  }).presets;
  assert.deepEqual(p.run.days, [['2026-12-18', 80, 2], ['2026-12-21', 0, 0], ['2026-12-22', -50, 1]]);
  assert.deepEqual(p.run.before, { net: 80, trades: 2, won: 1 });
  assert.deepEqual(p.run.after, { net: -50, trades: 1, won: 0 });
  assert.deepEqual(p.run.places.map((x) => [x.text, x.trades, x.net]), [['Gamma', 2, 80], ['Prev day', 1, -50]]);
});

test('replay: no split when it is not live, or was live all along', () => {
  const runs = { a: run(['2026-12-21'], [['2026-12-21T10:00:00', 100, 'gamma']]) };
  assert.equal(build({ presets: [saved('A')], runs }).presets[0].run.before, null);
  assert.equal(build({ presets: [saved('A')], lives: [live('A')], runs }).presets[0].run.before, null);
  assert.equal(build({ presets: [saved('A')] }).presets[0].run, null);
});

test('asks again at once while replays are missing, once a minute in a session, never after it', () => {
  assert.equal(build({ pending: 2 }).refreshMs, 1_000);
  assert.equal(build().refreshMs, 60_000);
  assert.equal(build({ nowMs: at('2026-12-23T18:00:00') }).refreshMs, null);
});

test('rules: the live preset of 19 Dec 2026', () => {
  const c = { minRR: 2, targetR: 2.2, runner: true, gammaPositiveRunner: true, entry: 'close', confirmWithin: 10, fibZones: false, gammaLocations: true, gammaInsideFib: false, sessionLevels: 'on', sessionInsideFib: false, sessionRequireStack: true, gammaCounter: 'extremes', minVolume: 1, breakeven: 0, trail: 'off', flatAt: 922 };
  assert.equal(rule(c, 'Environment').text, 'Follows the 4-hour trend and stays out when it is sideways. Goes against it only after an unusually big move, or at the gamma flip. Skips times with less than the usual volume.');
  assert.deepEqual(rule(c, 'Location').tags.map((t) => t.text), ['Gamma', 'Prev day']);
  assert.match(rule(c, 'Location').text, /Prev day also needs a stack/);
  assert.equal(rule(c, 'Path').text, 'Needs room for at least 2 times the risk.');
  assert.equal(rule(c, 'Exit').text, 'At 2.2 times the risk the stop moves up to that price and follows from there.');
  assert.equal(rule(c, 'Hours').text, 'Enters from 9:15 to 15:15 and is out by 15:22.');
});

test('rules: other exits, his own entries, nothing switched on', () => {
  const only = { fibZones: false, gammaLocations: false };
  assert.equal(rule({ breakeven: 0.9, breakevenUnit: 'R', trail: 'candle' }, 'Exit').text, 'At 0.9 times the risk, the stop moves to the entry price. The stop follows each candle. At the next level it takes the profit.');
  assert.match(rule({ runner: true, gammaPositiveRunner: false, targetR: 2, runnerTrail: 'off' }, 'Exit').text, /stays there\. In positive gamma it takes the profit there instead\.$/);
  assert.equal(rule({ ...only, fvg: 'all', fvgTrade: 'k41n' }, 'Exit').text, 'FVG trades are held to the target or the stop.');
  assert.match(rule(only, 'Location').text, /takes no trades/);
  assert.doesNotMatch(rule({ gammaLocations: false }, 'Environment').text, /against it/);
});

test('changes: on and off first, in words, nothing the trader ignores', () => {
  const a = resolveCfg({ locVersion: 2 }, true);
  const b = { ...a, valueMigration: true, gammaDeadShare: 0.25, runnerTrail: 'candle', flatAt: 930, contRows: 9, continuation: 'also', locVersion: 1 };
  assert.deepEqual(plainChanges(a, b), [
    { name: 'Value migration levels', text: 'Off to on' },
    { name: 'Flat by', text: '15:15 to 15:30' },
    { name: 'Ignore quiet gamma strikes below', text: '10% to 25%' },
    { name: 'Stop after the target', text: 'Each candle' },
  ]);
  assert.deepEqual(plainChanges(a, { ...a, valueMigration: 'off' }), []);
});

test('every setting has a name', () => {
  for (const k of Object.keys(resolveCfg({}, true))) assert.ok(SETTING[k], k);
});

const S = (day, key = 'K1') => ({ day, key, market: 'M' });
const line = (s, nets, more = {}) => ({ session: s, a: nets.map((net) => ({ entry: 1, net, source: 'gamma' })), b: [], ...more });

test('kept replays: a new day replays that day only, and an old day falls out', () => {
  const [d1, d2, d3] = [S('2026-12-01'), S('2026-12-02'), S('2026-12-03')];
  const first = withAnswers(undefined, [d1, d2], [line(d1, [5]), line(d2, [7])], 'a', 'v1', NOON);
  assert.deepEqual(missing(first, [d2, d3], 'v1', NOON), [d3]);
  const next = withAnswers(first, [d2, d3], [line(d3, [9])], 'a', 'v1', NOON);
  assert.deepEqual(next.trades.map((t) => t.net), [7, 9]);
  assert.deepEqual(runOfKept(next).days, ['2026-12-02', '2026-12-03']);
  assert.deepEqual(missing(next, [d2, d3], 'v1', NOON), []);
});

test('kept replays: other strategy code starts over; a session answered again is not counted twice', () => {
  const d = S('2026-12-01');
  const k = withAnswers(undefined, [d], [line(d, [5])], 'a', 'v1', NOON);
  assert.deepEqual(missing(k, [d], 'v2', NOON), [d]);
  assert.deepEqual(withAnswers(k, [d], [line(d, [6])], 'a', 'v2', NOON).trades.map((t) => t.net), [6]);
  assert.deepEqual(withAnswers(k, [d], [line(d, [6])], 'a', 'v1', NOON).trades.map((t) => t.net), [6]);
});

test('kept replays: a failed session is tried again after ten minutes, an empty one never', () => {
  const [d, e] = [S('2026-12-01'), S('2026-12-01', 'K2')];
  const k = withAnswers(undefined, [d, e], [{ session: d, skipped: 'Could not replay this session' }, { session: e, skipped: 'No recorded ticks' }], 'a', 'v1', NOON);
  assert.deepEqual(missing(k, [d, e], 'v1', NOON + 60_000), []);
  assert.deepEqual(missing(k, [d, e], 'v1', NOON + 11 * 60_000), [d]);
});

test('the exit rule says what a chart-only preset does at the target', () => {
  const say = (cfg) => plainRules({ ...resolveCfg({ locVersion: 2, targetR: 2.2, breakeven: 0, trail: 'off' }, true), ...cfg }).find((r) => r.name === 'Exit').text;
  assert.match(say({}), /it takes the profit\.$/);
  assert.match(say({ targetR: 2.2, nearTarget: 'exit', runner: false }), /At the nearest level it takes the profit\.$/);
  assert.match(say({ stations: 'all', runner: false }), /When price reaches a level on the way, the stop moves to where that candle opened\. At 2\.2 times the risk it takes the profit\.$/);
  assert.doesNotMatch(say({ stations: 'all', nearTarget: 'exit' }), /on the way/);
  assert.match(say({ afterTarget: 'add', runner: true }), /takes the same quantity again, moves the stop to the entry price and holds until that stop or the closing time\.$/);
  assert.match(say({ afterTarget: 'keep', afterTargetTrail: 'ema9' }), /moves the stop to the entry price and then along the 9 EMA, until that stop or the closing time\.$/);
  assert.doesNotMatch(say({ afterTargetTrail: 'ema9' }), /EMA/);
  assert.match(say({ afterTarget: 'keep', afterTargetStop: 'middle' }), /keeps the trade, moves the stop halfway back to the entry and holds/);
  assert.match(say({ afterTarget: 'keep', afterTargetStop: 'costs' }), /moves the stop to where it breaks even after charges and holds/);
  assert.match(say({ afterTarget: 'keep', afterTargetStop: 'distance', afterTargetStopR: 1 }), /moves the stop to 1 times the risk past the entry price and holds/);
  assert.match(say({ afterTarget: 'keep', afterTargetStop: 'distance', afterTargetStopR: -0.5 }), /moves the stop to 0\.5 times the risk short of the entry price and holds/);
});
