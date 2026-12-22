import assert from 'node:assert/strict';
import { test } from 'node:test';
import { firstLevelBefore, gammaLevelInfo, gammaLevels, gammaRegime, isMajor, mergeSnapshots, parseSnapshots, snapAt, snapFromResponse, snapshotFileName } from './gamma-history.ts';
import { transitionEdges } from './gex.ts';

const snap = (asOf, all = {}, scale = 40) => ({
  asOf,
  symbol: 'NQ=F',
  proxy: 'QQQ',
  spot: 600,
  scale,
  convention: 'dealer_long_calls',
  days: 45,
  expiries: ['2026-11-20'],
  all: { flip: 590, callWalls: [610, 620], putWalls: [580, 570], gammaWall: 600, netGex: 1e9, ...all },
  nearest: null,
});

test('parseSnapshots: sorted by time; half-written lines and proxies without a scale are dropped', () => {
  const text = [JSON.stringify(snap(300)), '{"asOf": 5', JSON.stringify(snap(100)), JSON.stringify({ ...snap(200), scale: null }), ''].join('\n');
  assert.deepEqual(parseSnapshots(text).map((s) => s.asOf), [100, 300]);
});

test('snapAt: the newest snapshot read at or before the time, if not older than the max age', () => {
  const s = [snap(100), snap(200), snap(300)];
  assert.equal(snapAt(s, 99), null);
  assert.equal(snapAt(s, 100).asOf, 100);
  assert.equal(snapAt(s, 250).asOf, 200);
  assert.equal(snapAt(s, 1000).asOf, 300);
  assert.equal(snapAt(s, 1000, 600), null);
  assert.equal(snapAt([], 1000), null);
});

test('levels and regime are in chart prices (× scale)', () => {
  const s = snap(0);
  assert.deepEqual(
    gammaLevels(s).map((l) => [l.name, l.price]),
    [['gamma flip', 23600], ['C1', 24400], ['C2', 24800], ['P1', 23200], ['P2', 22800], ['gamma wall', 24000]],
  );
  assert.deepEqual(gammaRegime(s, 23700), { regime: 'positive', zone: 'positive', basis: 'flip', flip: 23600 });
  assert.equal(gammaRegime(s, 23500).regime, 'negative');
  assert.deepEqual(gammaRegime(snap(0, { flip: null, netGex: -1 }), 1), { regime: 'negative', zone: 'negative', basis: 'net', flip: null });
});

test('firstLevelBefore: the nearest level strictly between entry and target, either direction', () => {
  const s = snap(0);
  assert.deepEqual(firstLevelBefore(s, 'long', 23700, 25000), { name: 'gamma wall', price: 24000, kind: 'gamma wall', labels: [] });
  assert.deepEqual(firstLevelBefore(s, 'short', 24500, 22000), { name: 'C1', price: 24400, kind: 'wall', labels: [] });
  // 'major' skips the gamma wall and C2/P2: only the HVL, C1, P1 and stacked strikes
  assert.equal(firstLevelBefore(s, 'long', 23700, 25000, 'all', 'major').name, 'C1');
  assert.equal(firstLevelBefore(s, 'short', 23500, 22000, 'all', 'major').name, 'P1');
  assert.equal(firstLevelBefore(s, 'long', 24900, 25000), null);
  assert.equal(firstLevelBefore(s, 'long', 23700, 25000, 'all', 'any', 3, 0, 301).name, 'C1', 'nearer than minDist is passed over');
  assert.equal(firstLevelBefore(s, 'long', 23000, 23200), null, 'a level exactly at the target is not "before" it');
});

test('snapFromResponse keeps the first three walls and the proxy scale; unsupported responses give null', () => {
  const lv = (flip) => ({ spot: 600, netGex: 2, flip, callWalls: [1, 2, 3, 4], putWalls: [5, 6, 7, 8], range: null, gammaWall: 9, strikes: [] });
  const s = snapFromResponse(
    { supported: true, symbol: 'NQ=F', proxy: 'QQQ', asOf: 50, spot: 600, scale: 41.5, convention: 'dealer_long_calls', expiries: ['x'], all: lv(590), nearest: lv(null) },
    45,
  );
  assert.deepEqual(s.all, { flip: 590, callWalls: [1, 2, 3], putWalls: [5, 6, 7], gammaWall: 9, netGex: 2 });
  assert.equal(s.scale, 41.5);
  assert.equal(s.nearest.flip, null);
  assert.equal(snapFromResponse({ supported: false, reason: 'x' }, 45), null);
  assert.equal(snapFromResponse({ supported: true, symbol: 'SPY', asOf: 1, spot: 600, all: lv(1) }, 45).scale, 1);
});

test('snapshotFileName: NQ=F keeps its old name; NIFTY futures get a safe one; paths are refused', () => {
  assert.equal(snapshotFileName('NQ=F'), 'NQ_F.jsonl');
  assert.equal(snapshotFileName('NIFTY1!.NFO'), 'NIFTY1_.NFO.jsonl');
  assert.equal(snapshotFileName('^nsei'), '^NSEI.jsonl');
  assert.equal(snapshotFileName('../etc'), null);
  assert.equal(snapshotFileName('a/b'), null);
});

test('snapFromResponse: an NSE futures chart stores the index as proxy and futures ÷ index as scale', () => {
  const lv = { flip: 25900, callWalls: [26000, 26200], putWalls: [25800], gammaWall: 26000, netGex: 5e9 };
  const res = { supported: true, source: 'upstox', symbol: 'NIFTY', asOf: 1000, spot: 25800, futurePrice: 25929, scale: 25929 / 25800, all: lv, nearest: lv };
  const fut = snapFromResponse(res, 45, 'NIFTY1!.NFO');
  assert.equal(fut.symbol, 'NIFTY1!.NFO');
  assert.equal(fut.proxy, 'NIFTY');
  assert.ok(Math.abs(gammaLevels(fut)[0].price - 25900 * (25929 / 25800)) < 1e-9, 'flip moved onto futures prices');
  // the index chart itself: no futures price, no proxy, scale 1
  const idx = snapFromResponse({ ...res, futurePrice: undefined, scale: undefined }, 45, '^NSEI');
  assert.equal(idx.symbol, '^NSEI');
  assert.equal(idx.proxy, undefined);
  assert.equal(idx.scale, 1);
  // a futures chart without a futures price cannot be placed: no line
  assert.equal(snapFromResponse({ ...res, futurePrice: undefined, scale: undefined }, 45, 'NIFTY1!.NFO'), null);
});

test('scope, zones and level kinds: the nearest expiry, the transition band, stacked strikes', () => {
  const near = { flip: 595, callWalls: [], putWalls: [], gammaWall: null, netGex: -1, tw: { calls: [615, 605], puts: [575] }, cT: 605, pT: 585, stacks: [{ strike: 600, labels: ['Ab1', 'COI', 'PV', 'D+'] }, { strike: 575, labels: ['P1', 'POI'] }] };
  const s = { ...snap(0), nearest: near };
  // every expiry by default (older callers); the nearest when asked
  assert.equal(gammaRegime(s, 23700).flip, 23600);
  assert.deepEqual(gammaRegime(s, 23700, 'nearest'), { regime: 'negative', zone: 'negative transition', basis: 'flip', flip: 23800 });
  assert.equal(gammaRegime(s, 23300, 'nearest').zone, 'negative'); // below pT 585 × 40
  assert.equal(gammaRegime(s, 23900, 'nearest').zone, 'positive transition'); // flip … cT 605 × 40
  assert.equal(gammaRegime(s, 24300, 'nearest').zone, 'positive');
  const info = gammaLevelInfo(s, 'nearest', 4);
  assert.deepEqual(
    info.map((l) => [l.name, l.price, l.kind, isMajor(l)]),
    [
      ['P1', 23000, 'wall', true],
      ['HVL', 23800, 'flip', true],
      ['Ab1·COI·PV·D+', 24000, 'stack', true],
      ['C2', 24200, 'wall2', false],
      ['C1', 24600, 'wall', true],
    ],
  );
  assert.deepEqual(info[0].labels, ['P1', 'POI'], 'a wall carries the other labels on its strike');
  // five labels asked for: the four-label strike is no longer a level
  assert.equal(gammaLevelInfo(s, 'nearest', 5).some((l) => l.kind === 'stack'), false);
  // a snapshot with no nearest set reads every expiry whatever the scope
  assert.equal(gammaRegime(snap(0), 23700, 'nearest').flip, 23600);
});

test('snapFromResponse keeps TanukiTrade walls, the transition edges and strikes with two or more labels', () => {
  const lv = { spot: 600, netGex: 2, flip: 590, callWalls: [1], putWalls: [5], range: null, gammaWall: 9, strikes: [], walls: { calls: [610, 620, 630, 640, 650, 660, 670, 680], puts: [580] }, cTrans: 605, pTrans: 580, tags: [{ strike: 610, labels: ['C1', 'Ab1'] }, { strike: 620, labels: ['C2'] }] };
  const s = snapFromResponse({ supported: true, symbol: 'SPY', asOf: 1, spot: 600, all: lv, nearest: lv }, 45);
  assert.deepEqual(s.nearest.tw, { calls: [610, 620, 630, 640, 650, 660, 670], puts: [580] });
  assert.deepEqual([s.nearest.cT, s.nearest.pT], [605, 580]);
  assert.deepEqual(s.nearest.stacks, [{ strike: 610, labels: ['C1', 'Ab1'] }]);
});

test('transitionEdges: his 13 Apr screen (C1 25,655 → cT 25,570; P1 25,035 = pT)', () => {
  // net GEX signs read off the GEX Live table at 2:31 of the 4-hour course (sizes are not needed for the walk)
  const signs = [
    [24995, -1], [25035, -5], [25075, 1], [25115, -1], [25160, 3], [25200, 2], [25240, 5], [25280, 1], [25325, 3],
    [25365, 2], [25405, 3], [25450, 4], [25490, 2], [25530, -1], [25570, 5], [25615, 1], [25655, 6], [25695, 2],
  ];
  const strikes = signs.map(([strike, net]) => ({ strike, call: Math.max(net, 0), put: Math.min(net, 0), net }));
  assert.deepEqual(transitionEdges(strikes, { calls: [25655, 25570], puts: [25035] }, 25115), { cTrans: 25570, pTrans: 25035 });
  // the walk never passes the HVL: with every strike above it positive, cT is the first strike above the HVL, and
  // pT may land on the HVL's own strike (TanukiTrade then shows the two as one row)
  const pos = strikes.map((s) => ({ ...s, net: s.strike > 25115 ? 1 : -1 }));
  assert.deepEqual(transitionEdges(pos, { calls: [25655], puts: [24995] }, 25115), { cTrans: 25160, pTrans: 25115 });
  assert.deepEqual(transitionEdges(strikes, { calls: [], puts: [] }, 25115), { cTrans: null, pTrans: null });
  assert.deepEqual(transitionEdges(strikes, { calls: [25655], puts: [25035] }, null), { cTrans: null, pTrans: null });
});

test('mergeSnapshots: the recorder and the service as one list, the same read kept once; old walls stay on their side of the flip', () => {
  const merged = mergeSnapshots([snap(300), snap(100)], [snap(200), snap(300, { flip: 1 })]);
  assert.deepEqual(merged.map((s) => s.asOf), [100, 200, 300]);
  assert.equal(merged[2].all.flip, 1, 'the later list wins a tie');
  // a snapshot from before TanukiTrade's walls were recorded: a put wall above the flip is not on his screen
  const old = snap(0, { flip: 575, callWalls: [610, 570], putWalls: [580, 560] }, 1);
  assert.deepEqual(gammaLevelInfo(old).map((l) => l.name), ['P1', 'HVL', 'gamma wall', 'C1']);
  assert.deepEqual(gammaLevelInfo(old).map((l) => l.price), [560, 575, 600, 610]);
});
