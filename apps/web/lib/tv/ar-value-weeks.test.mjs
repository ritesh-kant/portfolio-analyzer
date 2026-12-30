import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AR_STRATEGY_DEFAULTS, arStrategyDefaults, migrationNote, runArStrategy, valueMigrationAt, weekRun } from './ar-strategy.ts';
import { CHART_ONLY_KEYS, cleanCfg, traderPart, untestedLive } from './ar-shared.ts';

// `valueWeeks: 'run'`: his weeks overlap on two charts and he still calls value lower (8 and 22 Nov 2026); on a third
// (26 Sep 2026) they overlap and he calls it sideways. Off ('pair') by default.

const TZ = 'Asia/Kolkata';
const va = ([vah, val]) => ({ vah, val, poc: (vah + val) / 2 });

test('off by default on every market, chart only, odd values stay off', () => {
  assert.equal(AR_STRATEGY_DEFAULTS.valueWeeks, 'pair');
  assert.equal(arStrategyDefaults(TZ).valueWeeks, 'pair');
  assert.equal(arStrategyDefaults('America/New_York').valueWeeks, 'pair');
  assert.ok(CHART_ONLY_KEYS.includes('valueWeeks'));
  assert.deepEqual(traderPart({ valueWeeks: 'run' }), {});
  assert.deepEqual(cleanCfg({ valueWeeks: 1 }), {});
  assert.ok(untestedLive({ valueWeeks: 'run' }).includes('valueWeeks'));
});

test('his three charts: lower, lower, sideways', () => {
  // WEHgjZhg5bI 21:50 (8 Nov 2026): "finding value here, then … lower"
  assert.equal(weekRun([[31373.75, 30971.75], [31137, 29915], [30105.5, 29345.25]].map(va)), 'down');
  // 4m4htKEe5jc 3:12 (22 Nov 2026), three finished weeks
  assert.equal(weekRun([[7805, 7700], [7787, 7692], [7744, 7475]].map(va)), 'down');
  // eFWFD_fpW1Q 11:38 (26 Sep 2026), four boxed weeks: "sideways"
  assert.equal(weekRun([[30099.75, 29712], [29796.25, 29354.25], [29932.75, 29658.5], [29928.75, 29363.25]].map(va)), 'overlap');
});

test('weekRun: up is the mirror; one edge against it, or a flat one, is sideways; too few weeks is no read', () => {
  assert.equal(weekRun([[110, 100], [115, 104], [118, 109]].map(va)), 'up');
  assert.equal(weekRun([[110, 100], [115, 104], [118, 103]].map(va)), 'overlap');
  assert.equal(weekRun([[110, 100], [110, 98], [108, 96]].map(va)), 'overlap');
  assert.equal(weekRun([[110, 100], [105, 95]].map(va)), null);
  assert.equal(weekRun([va([110, 100]), null, va([105, 95])]), null);
});

/** 15-minute NSE-like sessions on weekdays from Monday 2 Nov 2026, each day's range from `days[d]`. */
function sessions(days) {
  const bars = [];
  const starts = [];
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
const week = (lo, hi, n = 5) => Array.from({ length: n }, () => [lo, hi]);
const read = (days, byRun) => {
  const { bars, starts } = sessions(days);
  const ss = starts.at(-1);
  return valueMigrationAt(bars, null, 900, TZ, starts.slice(0, -1), ss, 30, byRun);
};

test('valueMigrationAt: overlapping weeks that keep falling are sideways as a pair, down as a run', () => {
  const days = [...week(200, 240), ...week(180, 220), ...week(160, 200), ...week(165, 195, 2), [165, 195]];
  const pair = read(days, false);
  assert.equal(pair.week, 'overlap');
  assert.equal(pair.bias, 'balance');
  assert.equal('run' in pair, false);
  const run = read(days, true);
  assert.equal(run.run, 'down');
  assert.equal(run.bias, 'down');
  // only what is added differs
  assert.deepEqual({ ...run, run: undefined, bias: 'balance' }, { ...pair, run: undefined });
  assert.match(migrationNote({ state: 'pass', text: 'x' }, run, 170).text, /value down.*last 3 finished weeks both edges lower each week/);
  assert.doesNotMatch(migrationNote({ state: 'pass', text: 'x' }, pair, 170).text, /finished weeks/);
});

test('a newest week that shares no price decides as before; weeks going both ways stay sideways', () => {
  // falling weeks, then a clean break higher
  const broke = [...week(200, 240), ...week(180, 220), ...week(160, 200), ...week(260, 290, 2), [260, 290]];
  assert.equal(read(broke, true).week, 'up');
  assert.deepEqual(read(broke, true), read(broke, false));
  const mixed = [...week(200, 240), ...week(180, 220), ...week(190, 230), ...week(195, 225, 2), [195, 225]];
  assert.equal(read(mixed, true).run, 'overlap');
  assert.equal(read(mixed, true).bias, 'balance');
});

test('the week in progress is not one of the three, and too little history changes nothing', () => {
  // two finished weeks and the running one falling: not three finished weeks
  const days = [...week(200, 240), ...week(180, 220), ...week(160, 200, 2), [160, 200]];
  assert.equal(read(days, true).run, null);
  assert.equal(read(days, true).bias, read(days, false).bias);
});

test('no look-ahead: today changes nothing', () => {
  const days = [...week(200, 240), ...week(180, 220), ...week(160, 200), ...week(165, 195, 2)];
  assert.deepEqual(read([...days, [165, 195]], true), read([...days, [900, 990]], true));
});

test('in the strategy: the run adds the pVAL short location; the default gives none and equals a config without the key', () => {
  const days = [...week(200, 240), ...week(180, 220), ...week(160, 200), ...week(165, 195, 2), [120, 180]];
  const { bars, starts } = sessions(days);
  const go = (cfg) => runArStrategy(bars, { timeZone: TZ, chartSecs: 900, cfg: { fibZones: false, gammaLocations: false, valueMigration: true, valueMigrationInsideFib: false, ...cfg } });
  const last = (r) => r.reads.filter((x) => x.index >= starts.at(-1)).map((x) => x.checks.location.text);
  assert.ok(last(go({ valueWeeks: 'run' })).some((t) => /value migration pVAL/.test(t)));
  assert.ok(last(go({})).every((t) => !/value migration pVAL/.test(t)));
  for (const valueWeeks of ['pair', 'odd', undefined]) assert.deepEqual(go({ valueWeeks }), go({}));
});
