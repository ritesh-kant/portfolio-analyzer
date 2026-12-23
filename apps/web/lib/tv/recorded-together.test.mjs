import test from 'node:test';
import assert from 'node:assert/strict';
import { sharedSetups, sumTallies, togetherTrades } from './recorded-together.ts';

const s1 = { key: 'NSE_FO|1', market: 'TCS', day: '2026-12-22' };
const s2 = { key: 'NSE_FO|2', market: 'SBIN', day: '2026-12-22' };
const trade = (entry, net, side = 'long') => ({ entry, exit: entry + 600, side, outcome: 'target', net });

test('together: every preset’s trades once, in entry order, each with who took it', () => {
  const runs = [
    [{ session: s1, a: [trade(300, 5)], b: [trade(100, 1)] }, { session: s2, skipped: 'no ticks' }],
    [{ session: s1, a: [trade(200, 9)], b: [trade(200, 9)] }],
  ];
  const all = togetherTrades(runs, 3);
  assert.deepEqual(all.map((t) => [t.preset, t.trade.entry, t.session.market]), [[0, 100, 'TCS'], [2, 200, 'TCS'], [1, 300, 'TCS']]);
  assert.equal(togetherTrades(runs, 4).length, 4, 'a fourth preset is the last run’s other side');
});

test('together: a setup is shared when two presets enter the same contract, side and candle', () => {
  const runs = [[
    { session: s1, a: [trade(100, 1), trade(400, 1, 'short')], b: [trade(100, 2), trade(400, 1)] },
    { session: s2, a: [trade(700, 1)], b: [trade(100, 1)] },
  ]];
  assert.equal(sharedSetups(togetherTrades(runs, 2)), 1);
  // one preset finding a trade by two locations shares it with nobody
  assert.equal(sharedSetups(togetherTrades([[{ session: s1, a: [], b: [trade(100, 1), trade(100, 1)] }]], 2)), 0);
});

test('together: totals add up, the win rate weighs each preset by its trades, and nothing is shown half counted', () => {
  assert.deepEqual(sumTallies([{ net: 100, count: 3, winRate: 1 }, { net: -40, count: 1, winRate: 0 }]), { net: 60, count: 4, winRate: 0.75 });
  assert.deepEqual(sumTallies([{ net: 0, count: 0, winRate: 0 }, { net: 0, count: 0, winRate: 0 }]), { net: 0, count: 0, winRate: 0 });
  assert.equal(sumTallies([{ net: 1, count: 1, winRate: 1 }, undefined]), undefined);
});
