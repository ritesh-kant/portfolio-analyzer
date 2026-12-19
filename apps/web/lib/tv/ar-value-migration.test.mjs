import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AR_STRATEGY_DEFAULTS, arStrategyDefaults, migrationBias, migrationNote, runArStrategy, valueBiasOf, valueMigrationAt, vaStep } from './ar-strategy.ts';
import { CHART_ONLY_KEYS, traderPart } from './ar-shared.ts';

// `valueMigration` (eFWFD_fpW1Q 10:02–13:16): weekly + session value areas stepping up / down / overlapping; the edge
// of prior value is then a location. Off by default, so a saved preset (or the trader's control doc) without the key
// trades exactly as before.

const TZ = 'Asia/Kolkata';

test('valueMigration is off by default on every market; a preset without the key resolves to off', () => {
  assert.equal(AR_STRATEGY_DEFAULTS.valueMigration, false);
  assert.equal(arStrategyDefaults(TZ).valueMigration, false);
  assert.equal(arStrategyDefaults('America/New_York').valueMigration, false);
  const { valueMigration: _drop, ...saved } = arStrategyDefaults(TZ);
  assert.equal({ ...arStrategyDefaults(TZ), ...saved }.valueMigration, false);
  // a chart test: the chart's own edits never carry it to the live trader
  assert.ok(CHART_ONLY_KEYS.includes('valueMigration'));
  assert.equal('valueMigration' in traderPart({ valueMigration: true }), false);
});

test('vaStep: overlapping value is sideways; a clear step is up or down', () => {
  assert.equal(vaStep({ val: 100, vah: 110, poc: 105 }, { val: 102, vah: 112, poc: 107 }), 'overlap');
  // any shared price is overlapping, as he draws it: his first two weekly value areas share ~30% and are "overlapping"
  assert.equal(vaStep({ val: 29712, vah: 30100, poc: 29900 }, { val: 29354, vah: 29830, poc: 29600 }), 'overlap');
  assert.equal(vaStep({ val: 100, vah: 110, poc: 105 }, { val: 108, vah: 118, poc: 113 }), 'overlap');
  // his move up: the new week's value (30,600–31,000) shares nothing with the month before it
  assert.equal(vaStep({ val: 29365, vah: 29928, poc: 29700 }, { val: 30600, vah: 31000, poc: 30800 }), 'up');
  assert.equal(vaStep({ val: 100, vah: 110, poc: 105 }, { val: 111, vah: 118, poc: 113 }), 'up');
  assert.equal(vaStep({ val: 100, vah: 110, poc: 105 }, { val: 90, vah: 99, poc: 95 }), 'down');
  // one value area inside the other is overlapping, whatever the sizes
  assert.equal(vaStep({ val: 100, vah: 120, poc: 110 }, { val: 112, vah: 118, poc: 115 }), 'overlap');
});

test('migrationBias: sessions first, weeks when sessions overlap, disagreement = balance', () => {
  assert.equal(migrationBias('overlap', 'up'), 'up');
  assert.equal(migrationBias('down', 'overlap'), 'down');
  assert.equal(migrationBias('up', 'down'), 'balance');
  assert.equal(migrationBias(null, null), 'balance');
  assert.equal(migrationBias('up', 'up'), 'up');
});

/** 15-minute NSE-like sessions (09:15–15:30 IST, 25 candles) on weekdays, each day's range from `days[d]`. */
function sessions(days) {
  const bars = [];
  const starts = [];
  // Monday 2 Nov 2026, 09:15 IST
  let day = Date.parse('2026-11-02T09:15:00+05:30') / 1000;
  for (const [lo, hi] of days) {
    while ([0, 6].includes(new Date(day * 1000).getUTCDay())) day += 86400;
    starts.push(bars.length);
    for (let k = 0; k < 25; k++) {
      const p = lo + ((hi - lo) * (k % 5)) / 5;
      bars.push({ time: day + k * 900, open: p, high: p + (hi - lo) / 5, low: p, close: p + (hi - lo) / 5, volume: 100 });
    }
    day += 86400;
  }
  return { bars, starts };
}

test('valueMigrationAt: value stepping up day after day reads up; weeks compared from full weeks only', () => {
  // two full weeks of rising value, then today (the 11th session)
  const days = Array.from({ length: 11 }, (_, d) => [100 + d * 20, 110 + d * 20]);
  const { bars, starts } = sessions(days);
  const ss = starts[10];
  const vm = valueMigrationAt(bars, null, 900, TZ, starts.slice(0, 10), ss, 30);
  assert.equal(vm.session, 'up');
  assert.equal(vm.week, 'up');
  assert.deepEqual(vm.weeks, ['up']);
  assert.equal(vm.bias, 'up');
  assert.ok(vm.composite && vm.composite.sessions === 10);
  // nothing from today's own candles: same read when today's candles change
  const moved = bars.map((b, i) => (i >= ss ? { ...b, high: b.high - 500, low: b.low - 500, open: b.open - 500, close: b.close - 500 } : b));
  assert.deepEqual(valueMigrationAt(moved, null, 900, TZ, starts.slice(0, 10), ss, 30), vm);
});

test('valueMigrationAt: overlapping sessions inside falling weeks read down (the weeks decide)', () => {
  const days = [
    ...Array.from({ length: 5 }, () => [200, 210]),
    ...Array.from({ length: 3 }, () => [150, 160]),
    [150, 160],
    [151, 161],
    [150, 160],
  ];
  const { bars, starts } = sessions(days);
  const vm = valueMigrationAt(bars, null, 900, TZ, starts.slice(0, 10), starts[10], 30);
  assert.equal(vm.session, 'overlap');
  assert.equal(vm.week, 'down');
  assert.equal(vm.bias, 'down');
  // fewer than two full sessions: no read
  assert.equal(valueMigrationAt(bars, null, 900, TZ, starts.slice(0, 1), starts[1], 30), null);
});

test('migrationNote: words on the location line, the verdict unchanged', () => {
  const wait = { state: 'wait', text: 'no zone yet' };
  const up = { week: 'overlap', weeks: ['overlap'], session: 'up', bias: 'up', composite: { vah: 120, val: 100, poc: 110, sessions: 9 } };
  const n = migrationNote(wait, up, 130);
  assert.equal(n.state, 'wait');
  assert.match(n.text, /^no zone yet · value migration: value up: long at the top of prior value \(pVAH\)/);
  assert.match(n.text, /price above its value 100\.00–120\.00/);
  assert.match(migrationNote(wait, null, 130).text, /not read/);
});

/** The location lines of the last session of `days`, with only value migration as a location source. */
const lastDayLocations = (days, cfg = {}) => {
  const { bars, starts } = sessions(days);
  const { reads } = runArStrategy(bars, {
    timeZone: TZ,
    chartSecs: 900,
    cfg: { fibZones: false, gammaLocations: false, valueMigration: true, ...cfg },
  });
  return reads.filter((r) => r.index >= starts[starts.length - 1]).map((r) => r.checks.location.text);
};

test('value up: the top of prior value (pVAH) is the long location; nothing else from the previous session is', () => {
  const texts = lastDayLocations(Array.from({ length: 11 }, (_, d) => [100 + d * 20, 110 + d * 20]));
  assert.ok(texts.some((t) => /value migration pVAH [\d.]+ \(previous session\): long if sellers fail there/.test(t)), texts[5]);
  assert.ok(texts.every((t) => !/PDH|PDL|pPOC|pVAL /.test(t.split(' · value migration')[0])), texts[5]);
  assert.ok(texts.every((t) => /value migration: value up/.test(t)));
});

test('value down: the bottom of prior value (pVAL) is the short location', () => {
  const texts = lastDayLocations(Array.from({ length: 11 }, (_, d) => [400 - d * 20, 410 - d * 20]));
  assert.ok(texts.some((t) => /value migration pVAL [\d.]+ \(previous session\): short if buyers fail there/.test(t)), texts[5]);
  assert.ok(texts.every((t) => !/PDH|PDL|pPOC|pVAH /.test(t.split(' · value migration')[0])));
});

test('sideways value adds no location; off adds none and writes nothing', () => {
  const flat = Array.from({ length: 11 }, (_, d) => [100 + (d % 2) * 3, 112 + (d % 2) * 3]);
  const texts = lastDayLocations(flat);
  assert.ok(texts.every((t) => !/session level|value migration p/.test(t)), texts[5]);
  assert.ok(texts.every((t) => /value migration: sideways, no location from it/.test(t)));
  const off = lastDayLocations(Array.from({ length: 11 }, (_, d) => [100 + d * 20, 110 + d * 20]), { valueMigration: false });
  assert.ok(off.every((t) => !/value migration|session level/.test(t)));
});

test('a config without valueMigration gives the same trades, skips and reads as one with it false', () => {
  // the hourly rally / pull-back / rally scenario of ar-strategy.test.mjs, with candle-coloured tick footprints
  const H = 3600;
  const T0 = Date.parse('2026-11-02T00:00:00-05:00') / 1000;
  const bars = [];
  let px = 80;
  let t = T0 - 30 * H;
  for (const [to, n] of [[110, 15], [50, 15], [120, 10], [80, 10], [200, 10], [110, 10], [205, 5]]) {
    const step = (to - px) / n;
    for (let s = 0; s < n; s++) {
      const a = px;
      const b = px + step;
      bars.push({ time: t, open: a, high: Math.max(a, b), low: Math.min(a, b), close: b, volume: 100 });
      px = b;
      t += H;
    }
  }
  const footprints = bars.map((b) => {
    const d = (b.close >= b.open ? 1 : -1) * 40;
    return { poc: 0, levels: [{ price: b.close, bid: (100 - d) / 2, ask: (100 + d) / 2 }], delta: d, total: 100, step: 1, source: 'ticks' };
  });
  const base = { windowStart: 0, windowEnd: 1440, flatAt: 99999, envRule: 'efficiency', envWindow: 6, envWindow4h: 3, sideways: 'warn', range: 'swing', entry: 'close' };
  const opts = (cfg) => ({ timeZone: 'America/New_York', chartSecs: H, footprints, cfg });
  const without = runArStrategy(bars, opts(base));
  const off = runArStrategy(bars, opts({ ...base, valueMigration: false }));
  assert.ok(without.trades.length >= 1, 'the scenario must trade');
  assert.deepEqual(off.trades, without.trades);
  assert.deepEqual(off.skips, without.skips);
  assert.deepEqual(off.reads, without.reads);
});

test('valueMigrationAt: his chart — a month of overlapping weekly value, then the week in progress steps up', () => {
  // four full weeks around 100–120 (sessions wander inside it), then Monday and Tuesday of week 5 far above
  const wander = [[100, 112], [106, 118], [102, 114], [108, 120], [104, 116]];
  const days = [...wander, ...wander, ...wander, ...wander, [160, 170], [162, 172], [0, 1]];
  const { bars, starts } = sessions(days);
  const vm = valueMigrationAt(bars, null, 900, TZ, starts.slice(0, 22), starts[22], 30);
  assert.deepEqual(vm.weeks, ['overlap', 'overlap', 'overlap', 'up']);
  assert.equal(vm.week, 'up');
  // as seen on that Monday morning, before the week has a finished session: sideways
  const monday = valueMigrationAt(bars, null, 900, TZ, starts.slice(0, 20), starts[20], 30);
  assert.deepEqual(monday.weeks, ['overlap', 'overlap', 'overlap']);
  assert.equal(monday.bias, 'balance');
});

test('each value location has its own stacked-imbalance and outside-value switches, off by default and chart-only', () => {
  const keys = ['valueMigrationRequireStack', 'valueMigrationRequireOutside', 'valueStackRequireStack', 'valueStackRequireOutside'];
  for (const k of keys) {
    assert.equal(AR_STRATEGY_DEFAULTS[k], false, k);
    assert.ok(CHART_ONLY_KEYS.includes(k), k);
    assert.equal(k in traderPart({ [k]: true }), false, k);
  }
  // none of them is the previous-session levels' switch
  assert.notEqual(keys.includes('sessionRequireStack'), true);
});

// `…ValueBias`: the same read as a bias, set per location (his use: "value migration in higher time frame bias",
// eFWFD_fpW1Q 22:59). Off by default; 'tag' marks trades with / against value; 'block' refuses the against ones.
const BIAS_KEYS = ['fibValueBias', 'gammaValueBias', 'sessionValueBias', 'valueStackValueBias', 'ibValueBias'];

test('each location has its own value bias: off by default, chart-only, a preset without the keys resolves to off', () => {
  for (const k of BIAS_KEYS) {
    assert.equal(AR_STRATEGY_DEFAULTS[k], 'off', k);
    assert.equal(arStrategyDefaults('America/New_York')[k], 'off', k);
    assert.ok(CHART_ONLY_KEYS.includes(k), k);
    assert.equal(k in traderPart({ [k]: 'block' }), false, k);
  }
  const saved = Object.fromEntries(Object.entries(arStrategyDefaults(TZ)).filter(([k]) => !BIAS_KEYS.includes(k)));
  for (const k of BIAS_KEYS) assert.equal({ ...arStrategyDefaults(TZ), ...saved }[k], 'off');
});

test('valueBiasOf: each location reads its own setting; the value-migration location has none', () => {
  const d = arStrategyDefaults(TZ);
  const legs = [{ noun: 'swing' }, { noun: 'gamma level' }, { noun: 'session level' }, { noun: 'session level', vs: true }, { noun: 'ib level' }, { noun: 'session level', vm: true }];
  assert.deepEqual(legs.map((l) => valueBiasOf(d, l)), ['off', 'off', 'off', 'off', 'off', 'off']);
  const cfg = { ...d, fibValueBias: 'block', gammaValueBias: 'tag', sessionValueBias: 'block', valueStackValueBias: 'tag', ibValueBias: 'block' };
  assert.deepEqual(legs.map((l) => valueBiasOf(cfg, l)), ['block', 'tag', 'block', 'tag', 'block', 'off']);
  // a stray value (an old or hand-edited preset) is off
  assert.equal(valueBiasOf({ ...d, fibValueBias: 'gate' }, legs[0]), 'off');
});

/** The hourly rally scenario of ar-strategy.test.mjs, after `hist` earlier daily value areas ([low, high] each). */
function biasScenario(hist) {
  const H = 3600;
  const T0 = Date.parse('2026-11-02T00:00:00-05:00') / 1000;
  const bars = [];
  hist.forEach(([lo, hi], d) => {
    const day = T0 - (hist.length - d + 2) * 86400;
    for (let k = 0; k < 6; k++) bars.push({ time: day + k * H, open: lo + (hi - lo) * (k % 2), high: hi, low: lo, close: lo + (hi - lo) / 2, volume: 100 });
  });
  let px = 80;
  let t = T0 - 30 * H;
  for (const [to, n] of [[110, 15], [50, 15], [120, 10], [80, 10], [200, 10], [110, 10], [205, 5]]) {
    const step = (to - px) / n;
    for (let s = 0; s < n; s++) {
      const a = px;
      const b = px + step;
      bars.push({ time: t, open: a, high: Math.max(a, b), low: Math.min(a, b), close: b, volume: 100 });
      px = b;
      t += H;
    }
  }
  const footprints = bars.map((b) => {
    const d = (b.close >= b.open ? 1 : -1) * 40;
    return { poc: 0, levels: [{ price: b.close, bid: (100 - d) / 2, ask: (100 + d) / 2 }], delta: d, total: 100, step: 1, source: 'ticks' };
  });
  const base = { windowStart: 0, windowEnd: 1440, flatAt: 99999, envRule: 'efficiency', envWindow: 6, envWindow4h: 3, sideways: 'warn', range: 'swing', entry: 'close' };
  return (cfg) => runArStrategy(bars, { timeZone: 'America/New_York', chartSecs: H, footprints, cfg: { ...base, ...cfg } });
}
const rising = Array.from({ length: 11 }, (_, d) => [100 + d * 20, 110 + d * 20]);
const falling = Array.from({ length: 11 }, (_, d) => [400 - d * 20, 410 - d * 20]);
const noBias = (trades) => trades.map(({ valueBias: _v, ...t }) => t);

test('value bias: value up tags a long "with value"; nothing is refused in either mode', () => {
  const run = biasScenario(rising);
  const off = run({});
  assert.ok(off.trades.length >= 1 && off.trades.every((t) => t.dir === 'long'), 'the scenario trades long');
  assert.ok(off.trades.every((t) => t.valueBias === undefined));
  for (const mode of ['tag', 'block']) {
    const r = run({ fibValueBias: mode });
    assert.deepEqual(noBias(r.trades), noBias(off.trades), mode);
    assert.ok(r.trades.every((t) => t.valueBias === 'with'), mode);
    assert.deepEqual(r.skips, off.skips, mode);
  }
});

test('value bias: value down — tag keeps the long and marks it against; block refuses it, saying why', () => {
  const run = biasScenario(falling);
  const off = run({});
  assert.ok(off.trades.length >= 1 && off.trades.every((t) => t.dir === 'long'));
  const tag = run({ fibValueBias: 'tag' });
  assert.deepEqual(noBias(tag.trades), noBias(off.trades));
  assert.ok(tag.trades.every((t) => t.valueBias === 'against'));
  assert.deepEqual(tag.skips, off.skips);
  const block = run({ fibValueBias: 'block' });
  // another location's setting does not touch a Fib zone's trade
  assert.deepEqual(run({ gammaValueBias: 'block', sessionValueBias: 'block', valueStackValueBias: 'block', ibValueBias: 'block' }).trades, off.trades);
  assert.equal(block.trades.length, 0);
  const why = block.skips.filter((s) => /^against value migration \(value is stepping down\): no long/.test(s.reason));
  assert.ok(why.length >= 1);
  assert.ok(why.every((s) => s.step === 'environment' && s.dir === 'long'));
  // the funnel says so: the confirmed location ended on the value bias
  assert.ok((block.ends ?? []).some((e) => e.why === 'value' && e.flipped), 'an end with why value');
});

test('value bias: no read (too few earlier sessions) or sideways value changes nothing', () => {
  const flat = Array.from({ length: 11 }, (_, d) => [100 + (d % 2) * 3, 112 + (d % 2) * 3]);
  for (const hist of [[], flat]) {
    const run = biasScenario(hist);
    const off = run({});
    for (const mode of ['tag', 'block']) {
      const r = run({ fibValueBias: mode });
      assert.deepEqual(r.trades, off.trades, `${hist.length} sessions, ${mode}`);
      assert.deepEqual(r.skips, off.skips);
    }
  }
});

test('value bias: a config without the keys gives the same trades, skips and reads as "off"', () => {
  for (const hist of [rising, falling]) {
    const run = biasScenario(hist);
    const without = run({});
    const off = run(Object.fromEntries(BIAS_KEYS.map((k) => [k, 'off'])));
    assert.ok(without.trades.length >= 1);
    assert.deepEqual(off.trades, without.trades);
    assert.deepEqual(off.skips, without.skips);
    assert.deepEqual(off.reads, without.reads);
  }
});

test('the value bias never blocks the valueMigration location: it has no setting of its own', () => {
  const run = biasScenario(falling);
  // value is stepping down: the location is a SHORT at pVAL, with the read; the bias blocks only the long Fib trade
  const both = run({ valueMigration: true, ...Object.fromEntries(BIAS_KEYS.map((k) => [k, 'block'])) });
  assert.ok(both.trades.every((t) => t.valueBias !== 'against'));
  assert.ok(both.trades.every((t) => t.dir === 'short' || t.source === 'value'));
});
