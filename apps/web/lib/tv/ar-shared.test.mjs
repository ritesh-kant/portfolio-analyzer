import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AR_PER_MARKET, sameCfg, sharedPart, traderPart, withShared } from './ar-shared.ts';

test('ar-shared: per-market settings stay with the chart, every other one is shared', () => {
  const nifty = { windowStart: 555, windowEnd: 915, flatAt: 915, sessionLegs: true, breakeven: 0.6, breakevenUnit: 'R', minVolume: 1, flowRule: 'tree' };
  assert.deepEqual(sharedPart(nifty), { minVolume: 1, flowRule: 'tree' });
  const nq = { windowStart: 570, windowEnd: 960, breakeven: 25, breakevenUnit: 'points', minVolume: 0, legRule: 'latest' };
  // NQ takes NIFTY's shared settings (legRule goes: it is not in the shared set), keeps its own window and breakeven
  assert.deepEqual(withShared(nq, sharedPart(nifty)), {
    minVolume: 1,
    flowRule: 'tree',
    windowStart: 570,
    windowEnd: 960,
    breakeven: 25,
    breakevenUnit: 'points',
  });
  assert.deepEqual(withShared(undefined, { minVolume: 0.8 }), { minVolume: 0.8 });
  assert.deepEqual(withShared({ minVolume: 2 }, {}), {}, 'a reset elsewhere resets here too');
  assert.equal(AR_PER_MARKET.length, 6);
});

test('ar-shared: sameCfg ignores key order and undefined values', () => {
  assert.ok(sameCfg({ a: 1, b: 2 }, { b: 2, a: 1 }));
  assert.ok(sameCfg({ a: 1, b: undefined }, { a: 1 }));
  assert.ok(sameCfg(undefined, {}));
  assert.ok(!sameCfg({ minVolume: 1 }, { minVolume: 0.8 }));
});

test('gamma is fixed: a saved gamma is never shared and is dropped from saved settings', async () => {
  const { dropGamma, sharedPart } = await import('./ar-shared.ts');
  assert.deepEqual(sharedPart({ gamma: 'off', minVolume: 1 }), { minVolume: 1 });
  assert.deepEqual(dropGamma({ gamma: 'off', minVolume: 1 }), { minVolume: 1 });
  assert.deepEqual(dropGamma(null), {});
});

test('traderPart leaves a chart-only flowRule out of what the AR auto trader receives', () => {
  assert.deepEqual(traderPart({ flowRule: 'range', rangeShare: 0.25, minVolume: 1, windowStart: 555 }), { rangeShare: 0.25, minVolume: 1 });
  assert.deepEqual(traderPart({ flowRule: 'tree', minVolume: 1 }), { flowRule: 'tree', minVolume: 1 });
  // the continuation test entry never reaches the trader
  assert.deepEqual(traderPart({ continuation: 'also', contRows: 4, contClose: 0.7, contWithin: 2, contEntry: 'stack', contHold: 'candle', contSignal: 'bigTrade', contBigX: 20, stackRatio: 4, fibZones: false, gammaLocations: false, parallelZones: true, swing4hMult: 1, afterTarget: 'add', afterTargetStop: 'middle', runnerLockR: 2, runnerTrail: 'off', minVolume: 1 }), { minVolume: 1 });
});
