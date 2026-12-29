// Run: node --experimental-strip-types --no-warnings --test lib/tv/delta-gamma.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deltaGammaNow, deltaLevels, deltaOption, deltaPast, filledIn, gammaDay, gammaDue, rebuildDeltaGamma } from './delta-gamma.ts';
import { DELTA_MARKETS, deltaWindow } from './delta-market.ts';
import { gammaLevels } from './gamma-history.ts';
import { bsPrice, yearFraction } from './gex.ts';

const [BTC, , GOLD] = DELTA_MARKETS;
const utc = (text) => Date.parse(`${text}Z`) / 1000;

test('an option’s name says its expiry (gold settles four hours later), strike and side', () => {
  assert.deepEqual(deltaOption('C-BTC-51600-291226', BTC), { expiry: utc('2026-12-29T12:00:00'), strike: 51600, kind: 'CE' });
  assert.deepEqual(deltaOption('P-XAUT-3520.5-010127', GOLD), { expiry: utc('2027-01-01T16:00:00'), strike: 3520.5, kind: 'PE' });
  for (const bad of ['C-ETH-1600-291226', 'BTCUSD', 'MV-BTC-51600-291226']) assert.equal(deltaOption(bad, BTC), null);
});

test('snapshots start ten minutes before a session and belong to it', () => {
  const { open, close } = deltaWindow('2026-12-29');
  assert.deepEqual([open - 601, open - 600, open, close - 1, close].map((t) => gammaDue(BTC, t)), [false, true, true, true, false]);
  assert.equal(gammaDay(open - 599), '2026-12-29');
  assert.equal(gammaDue(GOLD, utc('2026-12-26T12:00:00')), false);
});

// one Delta: strikes 98 / 100 / 102 on an index of 100, the perpetual 1% above it, today's and tomorrow's expiry
const DAY = '2026-12-29', { open } = deltaWindow(DAY);
const IV = 0.5;
const OI = { 'C-BTC-102-291226': 50, 'P-BTC-98-291226': 40, 'C-BTC-100-291226': 5, 'P-BTC-100-291226': 5, 'C-BTC-102-301226': 10, 'P-BTC-96-301226': 90 };
const expiryOf = (s) => deltaOption(s, BTC).expiry;
const mark = (s, t) => { const o = deltaOption(s, BTC); return bsPrice(100, o.strike, yearFraction(t, o.expiry), IV, o.kind, 0); };
function delta(over = {}) {
  const asked = [];
  const get = async (path) => {
    asked.push(path);
    const u = new URL(`http://x${path}`), q = u.searchParams;
    if (u.pathname === '/tickers/BTCUSD') return { symbol: 'BTCUSD', spot_price: '100', close: 101 };
    if (u.pathname === '/tickers') return Object.entries(OI).map(([symbol, oi]) => ({ symbol, oi: String(oi), mark_vol: String(IV), volume: 7 }));
    if (u.pathname === '/products') return Object.keys(OI).filter((s) => new Date(expiryOf(s) * 1000).toISOString().startsWith(q.get('expiry')))
      .map((symbol) => ({ symbol, contract_value: '0.001', launch_time: '2026-12-20T12:00:00Z', settlement_time: new Date(expiryOf(symbol) * 1000).toISOString() }));
    const [symbol, start, end] = [q.get('symbol'), Number(q.get('start')), Number(q.get('end'))];
    const out = [];
    for (let time = Math.ceil(start / 900) * 900; time <= end; time += 900) {
      const at = time + 900;
      const close = symbol === '.DEXBTUSD' ? 100 : symbol === 'BTCUSD' ? 101 : symbol.startsWith('OI:') ? (over.oi?.(symbol.slice(3), at) ?? OI[symbol.slice(3)]) : symbol.startsWith('MARK:') ? mark(symbol.slice(5), at) : 1;
      out.push({ time, close, volume: 1000 });
    }
    return out;
  };
  return { get, asked };
}

test('live: strikes in the coin’s price, moved to the perpetual on the chart, stamped after the read', async () => {
  const now = open + 3600;
  const res = await deltaLevels('BTCUSD.DELTA', 45, 'dealer_long_calls', delta().get, now);
  assert.deepEqual([res.source, res.currency, res.symbol, res.spot, res.scale, res.expiries], ['delta', 'USD', 'BTC', 100, 1.01, ['2026-12-29', '2026-12-30']]);
  assert.deepEqual([res.nearest.callWalls[0], res.nearest.putWalls[0], res.all.putWalls[0]], [102, 98, 96]); // tomorrow's puts are the bigger ones
  const snap = await deltaGammaNow(BTC, delta().get, () => now * 1000);
  assert.deepEqual([snap.symbol, snap.proxy, snap.asOf, snap.frontExpiry], ['BTCUSD.DELTA', 'BTC', now + 1, utc('2026-12-29T12:00:00')]);
  assert.ok(gammaLevels(snap).some((l) => l.name === 'C1' && Math.abs(l.price - 102 * 1.01) < 1e-9));
  assert.equal((await deltaLevels('SOLUSD.DELTA', 45, 'dealer_long_calls', delta().get)).supported, false);
});

test('rebuilt: the same levels as read live, every quarter of an hour, and the next expiry once one has settled', async () => {
  const { get, asked } = delta();
  const t = open + 3600;
  const past = deltaPast(open, open + 86_400, get);
  const snaps = await rebuildDeltaGamma(BTC, DAY, past, open + 20 * 3600);
  assert.equal(snaps.length, 81);
  assert.ok(snaps.every((s, i) => s.asOf === open + i * 900 + 1 && s.rebuilt));
  const live = await deltaGammaNow(BTC, delta().get, () => t * 1000), same = snaps.find((s) => s.asOf === t + 1);
  assert.deepEqual([same.nearest.callWalls, same.nearest.putWalls, same.expiries], [live.nearest.callWalls, live.nearest.putWalls, live.expiries]);
  assert.ok(Math.abs(same.nearest.netGex / live.nearest.netGex - 1) < 1e-3 && Math.abs(same.nearest.flip - live.nearest.flip) < 0.01);
  const settled = utc('2026-12-29T12:00:00');
  assert.deepEqual([...new Set(snaps.map((s) => [s.asOf > settled, s.frontExpiry - settled].join()))], ['false,0', 'true,86400']);
  // 24 hours of trades, in coins
  assert.ok(Math.abs(same.nearest.sizes.maxVol - 2 * 96 * 1000 * 0.001) < 1e-6);
  // the next day of the same stretch asks for no option again, only for one more date's list
  const n = asked.length;
  await rebuildDeltaGamma(BTC, '2026-12-30', past, open + 86_400);
  assert.deepEqual(asked.slice(n).map((a) => a.split('?')[0]), ['/products']);
});

test('rebuilt: nothing is known before its candle has closed', async () => {
  // the 102 call empties at 05:00 UTC
  const at = utc('2026-12-29T05:00:00');
  const { get } = delta({ oi: (s, t) => (s === 'C-BTC-102-291226' && t > at ? 0 : OI[s]) });
  const snaps = await rebuildDeltaGamma(BTC, DAY, deltaPast(open, open + 86_400, get), at + 3600);
  const wall = (t) => snaps.find((s) => s.asOf === t + 1).nearest.callWalls[0];
  assert.deepEqual([wall(at), wall(at + 900)], [102, 100]);
});

test('no options yet, or a day that has not begun: no snapshots', async () => {
  const none = async (path) => (path.startsWith('/products') ? [] : delta().get(path));
  assert.deepEqual(await rebuildDeltaGamma(BTC, DAY, deltaPast(open, open + 1, none)), []);
  assert.deepEqual(await rebuildDeltaGamma(BTC, DAY, deltaPast(open, open + 1, delta().get), open - 5), []);
});

test('rebuilt snapshots only fill what was not recorded', () => {
  const s = (...times) => times.map((asOf) => ({ asOf }));
  assert.deepEqual(filledIn(s(1000, 1600, 6000), s(900, 1800, 2700, 3600, 4500, 5400, 7200)).map((x) => x.asOf), [1000, 1600, 2700, 3600, 4500, 6000, 7200]);
  assert.equal(filledIn([], s(3, 1, 2)).length, 3);
});
