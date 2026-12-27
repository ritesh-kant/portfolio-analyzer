// Run: node --experimental-strip-types --no-warnings --test lib/tv/ar-crypto-alerts.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkCrypto, cryptoCfg, testTrades } from '../../ar-trader/crypto-alerts.ts';
import { DELTA_MARKETS } from './delta-market.ts';

// Phone alerts for crypto and gold test trades (ar-trader/crypto-alerts.ts). Here: the trader image runs these too.

const NOW = Date.parse('2026-12-28T15:00:00+05:30') / 1000;
const trade = (o = {}) => ({ entry: NOW - 4000, exit: NOW - 600, side: 'long', outcome: 'target', net: 400, ...o });
const PRESETS = [
  { market: 'crypto', settings: { minRR: 3 }, updatedAt: 1 },
  { market: 'crypto', settings: { minRR: 2 }, updatedAt: 5 },
  { market: 'futures', settings: { minRR: 9 }, updatedAt: 9 },
];
function deps(byMarket, o = {}) {
  const said = new Set(), sent = [], logs = [];
  return {
    sent, logs, presets: async () => PRESETS, ticksOf: async () => [], log: (l) => logs.push(l),
    once: async (id) => !said.has(id) && !!said.add(id),
    send: async (a) => void sent.push(a.title),
    trades: async (m) => { const t = byMarket[m.name] ?? []; if (t instanceof Error) throw t; return t; },
    ...o,
  };
}

test('the newest crypto preset decides, on its market’s defaults', () => {
  const c = cryptoCfg(PRESETS);
  assert.deepEqual([c.minRR, c.windowStart, c.footprint], [2, 1080, 'ticks']);
  assert.equal(cryptoCfg(PRESETS.slice(2)), null);
});

test('each closed trade is told once, also when a later look changes its exit', async () => {
  const d = deps({ Bitcoin: [trade()], Gold: [trade({ side: 'short', net: -90, outcome: 'stop' })] });
  assert.deepEqual(await checkCrypto(d, NOW), { closed: 2, sent: 2 });
  assert.deepEqual(d.sent, ['Bitcoin long won +₹400', 'Gold short lost −₹90']);
  d.trades = async (m) => (m.name === 'Bitcoin' ? [trade({ exit: NOW - 300, net: 410 })] : []);
  assert.deepEqual(await checkCrypto(d, NOW + 600), { closed: 1, sent: 0 });
});

test('old trades stay silent, and a dry run neither sends nor marks', async () => {
  const d = deps({ Ether: [trade({ exit: NOW - 3 * 3600 }), trade()] });
  assert.deepEqual(await checkCrypto(d, NOW, true), { closed: 2, sent: 0 });
  assert.deepEqual(await checkCrypto(d, NOW), { closed: 2, sent: 1 });
});

test('one market failing does not silence the others, and nothing secret is logged', async () => {
  const d = deps({ Bitcoin: new Error('mongodb://u:p@h'), Ether: [trade()] });
  await assert.rejects(checkCrypto(d, NOW), /^Error: could not check Bitcoin$/);
  assert.deepEqual(d.sent, ['Ether long won +₹400']);
  assert.ok(d.logs.every((l) => !l.includes('u:p')));
});

test('nothing to replay: gold on a Sunday, or a day without ticks', async () => {
  const gold = DELTA_MARKETS.find((m) => m.name === 'Gold'), asked = [];
  const ticksOf = async (day) => { asked.push(day); return []; };
  assert.deepEqual(await testTrades(gold, cryptoCfg(PRESETS), ticksOf, Date.parse('2026-12-27T15:00:00+05:30') / 1000), []);
  assert.deepEqual(asked, []);
  assert.deepEqual(await testTrades(gold, cryptoCfg(PRESETS), ticksOf, NOW), []);
  assert.deepEqual(asked, ['2026-12-28']);
});
