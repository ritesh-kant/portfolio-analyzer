import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { DELTA_MARKETS } from './delta-market.ts';
import { RECORDED_STOCKS, worstDelay } from './delta-recorder.ts';

test('the page and the recorder name the same markets', () => {
  const script = readFileSync(new URL('../../../signal-engine/scripts/capture_delta_ticks.py', import.meta.url), 'utf8');
  const [, stocks] = /^STOCKS = \{(.+)\}$/m.exec(script);
  assert.deepEqual([...stocks.matchAll(/"(\w+)": "(\w+)"/g)].map((m) => [m[1], m[2]]), RECORDED_STOCKS.map((s) => [s.token, s.ticker]));
  const [, symbols] = /^SYMBOLS = \((.+)\)$/m.exec(script);
  assert.deepEqual([...symbols.matchAll(/"(\w+)"/g)].map((m) => m[1]), DELTA_MARKETS.map((m) => m.symbol));
});

test('the slowest stock decides, and none says nothing', () => {
  const s = (delay) => ({ day: null, trades: 0, lastTrade: null, delay });
  assert.equal(worstDelay({ NVDA: s(1.5), MU: s(900), ANT: s(null) }), 900);
  assert.equal(worstDelay({ ANT: s(null) }), null);
  assert.equal(worstDelay({}), null);
});
