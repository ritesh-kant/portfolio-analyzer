import assert from 'node:assert/strict';
import { test } from 'node:test';
import { estimateFromBars } from './bigtrades.ts';

/** The earlier version: copy and sort the window for every minute. */
function reference(bars, spikeX, lookback, minHistory) {
  const out = [];
  const window = [];
  let prevClose = null;
  for (const b of bars) {
    const v = b.volume ?? 0;
    if (v > 0 && window.length >= minHistory) {
      const s = [...window].sort((a, c) => a - c);
      const m = s.length >> 1;
      const med = s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
      if (med > 0 && v >= spikeX * med) {
        const ref = b.close !== b.open ? b.open : prevClose;
        const side = ref == null || b.close === ref ? null : b.close > ref ? 'buy' : 'sell';
        if (side) out.push({ t: b.time * 1000, p: (b.high + b.low + b.close) / 3, q: v, side, n: 1 });
      }
    }
    if (v > 0) {
      window.push(v);
      if (window.length > lookback) window.shift();
    }
    prevClose = b.close;
  }
  return out;
}

test('estimateFromBars: the sliding sorted window gives exactly the same spikes as sorting every minute', async () => {
  const src = await import('node:fs').then((fs) => fs.readFileSync(new URL('./bigtrades.ts', import.meta.url), 'utf8'));
  const lookback = Number(/ESTIMATE_LOOKBACK\s*=\s*(\d+)/.exec(src)[1]);
  const minHistory = Number(/ESTIMATE_MIN_HISTORY\s*=\s*(\d+)/.exec(src)[1]);
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const bars = [];
  let px = 100;
  for (let i = 0; i < 6000; i++) {
    const o = px;
    px += (rnd() - 0.5) * 2;
    // repeated volumes (ties), zeros, and spikes
    const v = rnd() < 0.05 ? 0 : rnd() < 0.03 ? Math.round(rnd() * 5000) : Math.round(rnd() * 20) * 10;
    bars.push({ time: 1_800_000_000 + i * 60, open: o, high: Math.max(o, px) + 0.1, low: Math.min(o, px) - 0.1, close: rnd() < 0.1 ? o : px, volume: v });
  }
  for (const x of [2, 3, 4, 6]) assert.deepEqual(estimateFromBars(bars, x), reference(bars, x, lookback, minHistory), `spikeX ${x}`);
});
