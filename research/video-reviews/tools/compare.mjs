#!/usr/bin/env node
/**
 * Before/after replay for one AR strategy change, over the recorded sessions (real ticks), after charges.
 *
 *   node research/video-reviews/tools/compare.mjs --sync                 copy newly saved sessions, then list them
 *   node research/video-reviews/tools/compare.mjs --refresh-live         read the base preset's settings (database read only)
 *   node research/video-reviews/tools/compare.mjs --new <worktree> --set key=value [--set …] [--out report.json]
 *   node research/video-reviews/tools/compare.mjs --new <worktree> --compat-only
 *   node research/video-reviews/tools/compare.mjs --fetch                copy the trader's recorded days that are missing (database read only)
 *   … --new HEAD   settings that exist already: no separate copy   … --commit <sha>   the last commit = this one
 *   … --wide       show the effect on the engine's defaults too   … --preset-file <json>   a frozen base (research.mjs)
 *   --refresh-live --preset <name> --version saved --save-to <json>   a preset into a file of its own; the usual base stays (research.mjs)
 *   … --fresh      replay everything again and check the cache against it      … --preset <name>   another base preset
 *
 * The base is one preset, `imb_fixedR_against4h`: the version that is live, or with `--refresh-live --version saved` the one last
 * saved on the AR Strategy page (also used when it is not live). Two different questions:
 *   1. Backward compatible: with the new setting left alone, does the changed code give exactly the results of the
 *      code in this checkout's last commit (--base, default a clean copy of HEAD)? Must be identical, session by session. Checked on
 *      the base preset and on the engine's defaults.
 *   2. Effect: the base preset with the setting on, against the same code with it off.
 *
 * Results are cached per session (`replay-cache/` beside the sessions). One is reused only while the engine files it
 * runs, the settings, that session's data, this file and the Node version are all unchanged.
 *
 * It never writes to the database and never touches the trader. Sessions come from the AR Strategy page's own saved
 * copies in the OS temp folder, which macOS clears, so --sync keeps a second copy in the git-ignored ticks folder. A day
 * nobody has replayed on that page is not in there.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { gunzipSync, gzipSync } from 'node:zlib';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const TEMP = path.join(os.tmpdir(), 'ar-recorded-futures');
const KEEP = path.join(REPO, 'apps/signal-engine/data/ticks/ar-sessions');
const LIVE = path.join(KEEP, 'live-presets.json');
const BASE = path.join(KEEP, 'base-preset.json');
const CACHE = path.join(KEEP, 'replay-cache');
const CACHE_DAYS = 30;
/** Fewer changed trades than this and the report says it cannot tell, whatever the rupees say. Our number. */
const MIN_CHANGED = 30;

const { values: opt } = parseArgs({
  args: isMainThread ? process.argv.slice(2) : workerData.args,
  options: {
    sync: { type: 'boolean', default: false },
    'refresh-live': { type: 'boolean', default: false },
    base: { type: 'string' },
    new: { type: 'string' },
    set: { type: 'string', multiple: true, default: [] },
    'compat-only': { type: 'boolean', default: false },
    from: { type: 'string', default: '' },
    to: { type: 'string', default: '9999' },
    out: { type: 'string' },
    preset: { type: 'string', default: 'imb_fixedR_against4h' },
    version: { type: 'string', default: 'live' },
    fetch: { type: 'boolean', default: false },
    commit: { type: 'string', default: 'HEAD' },
    wide: { type: 'boolean', default: false },
    'preset-file': { type: 'string' },
    'save-to': { type: 'string' },
    fresh: { type: 'boolean', default: false },
  },
});
const die = (msg) => {
  console.error(`compare: ${msg}`);
  process.exit(2);
};
const sha = (...xs) => xs.reduce((h, x) => h.update(x).update('\0'), createHash('sha1')).digest('hex');
const rupees = (n) => `${n < 0 ? '−' : '+'}₹${Math.abs(Math.round(n)).toLocaleString('en-IN')}`;
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const median = (xs) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

function sync() {
  fs.mkdirSync(KEEP, { recursive: true });
  let added = 0;
  for (const f of fs.existsSync(TEMP) ? fs.readdirSync(TEMP) : []) {
    if (!/^\d{4}-\d{2}-\d{2}_NSE_FO_\d+_[A-Z0-9&_-]+\.json\.gz$/.test(f) || fs.existsSync(path.join(KEEP, f))) continue;
    fs.copyFileSync(path.join(TEMP, f), path.join(KEEP, f));
    added += 1;
  }
  return added;
}
const allFiles = () => fs.readdirSync(KEEP).filter((f) => f.endsWith('.json.gz')).sort();

/** Threads that share the sessions out: at most half the cores, so the trader, dev server and browser keep theirs. */
const THREADS = Math.max(1, Math.min(6, os.availableParallelism() >> 1));

const added = isMainThread ? sync() : 0;
if (isMainThread && opt['refresh-live']) {
  const { ArStore, closeMongo, CONTROL_ID, controlCfg } = await import(pathToFileURL(path.join(REPO, 'apps/web/ar-trader/store.ts')).href);
  const { livePresets } = await import(pathToFileURL(path.join(REPO, 'apps/web/lib/tv/ar-presets.ts')).href);
  const store = await ArStore.open();
  const control = await store.control.findOne({ _id: CONTROL_ID });
  const saved = await store.findPreset(opt.preset, 'futures');
  await closeMongo();
  if (!control) die('no trader settings found in the database');
  const readAt = new Date().toISOString();
  const lives = livePresets(control, 'futures');
  const presets = lives.map((live) => ({ name: live.name, cfg: controlCfg({ ...control, live }) }));
  if (!opt['save-to']) fs.writeFileSync(LIVE, JSON.stringify({ readAt, presets }, null, 1));
  const named = lives.find((l) => l.name.toLowerCase() === opt.preset.toLowerCase());
  if (!named && !saved) die(`no futures preset called "${opt.preset}", live or saved`);
  const { resolveCfg } = await import(pathToFileURL(path.join(REPO, 'apps/web/ar-trader/core.ts')).href);
  const asLive = named && controlCfg({ ...control, live: named });
  const asSaved = saved && controlCfg({ ...control, live: { cfg: saved.settings } });
  const version = asLive && (opt.version !== 'saved' || !asSaved) ? 'live' : 'saved';
  fs.writeFileSync(opt['save-to'] ? path.resolve(opt['save-to']) : BASE, JSON.stringify({ readAt, name: opt.preset, version, cfg: version === 'live' ? asLive : asSaved }, null, 1));
  console.log(`base preset saved: ${opt.preset}, ${version} version${named ? '' : ' (it is not live)'}`);
  if (asLive && asSaved) {
    const [a, b] = [resolveCfg(asLive, true), resolveCfg(asSaved, true)];
    const keys = Object.keys({ ...a, ...b }).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
    if (keys.length) console.log(`⚠ the live and the saved version differ in ${keys.length} settings (live → saved): ${keys.map((k) => `${k} ${a[k]} → ${b[k]}`).join(', ')}`);
  }
  if (!opt['save-to']) console.log(`live futures presets saved: ${presets.map((p) => p.name).join(', ') || 'none'}`);
}
if (isMainThread && opt.fetch) {
  const at = (p) => import(pathToFileURL(path.join(REPO, p)).href);
  const [{ ArStore, closeMongo }, { sessionClose }, gamma] = await Promise.all([at('apps/web/ar-trader/store.ts'), at('apps/web/ar-trader/core.ts'), at('apps/web/lib/tv/gamma-history.ts')]);
  const store = await ArStore.open();
  const rows = await store.sessions.find({ account: 'live', mode: 'live', 'contract.key': /^NSE_FO\|[A-Za-z0-9-]{1,32}$/ }, { projection: { market: 1, day: 1, contract: 1, tickSource: 1 } }).toArray();
  fs.mkdirSync(KEEP, { recursive: true });
  let got = 0;
  for (const r of rows) {
    const name = `${r.day}_${r.contract.key}_${r.market}`.replace(/[^A-Za-z0-9_.-]/g, '_');
    const file = path.join(KEEP, `${name}.json.gz`);
    if (fs.existsSync(file) || !['feed', 'recorded'].includes(r.tickSource) || sessionClose(r.day, r.contract.key) + 600 > Date.now() / 1000) continue;
    const s = await store.loadSession('live', r.day, r.market).catch(() => null);
    if (!s?.data.ticks?.length || !s.data.bars5.length || !s.data.minutes.length || !s.data.daily.length) continue;
    const data = { ...s.data, gamma: gamma.mergeSnapshots([], s.data.gamma ?? []) };
    fs.writeFileSync(`${file}.tmp`, gzipSync(JSON.stringify(data)));
    fs.renameSync(`${file}.tmp`, file);
    got += 1;
  }
  await closeMongo();
  console.log(`${rows.length} recorded sessions in the database, ${got} new ones copied`);
}
const everyFile = allFiles();
const files = everyFile.filter((f) => f.slice(0, 10) >= opt.from && f.slice(0, 10) <= opt.to);
if (!files.length) die('no recorded sessions: replay some days on the AR Strategy page (/ar), then run --sync');
if (isMainThread) console.log(`${files.length} recorded sessions, ${files[0].slice(0, 10)} → ${files.at(-1).slice(0, 10)}${added ? ` (${added} new)` : ''}`);
if (!opt.new) process.exit(0);

// ── the two code trees ──────────────────────────────────────────────────────────────────────────────────────────
let newRoot = opt.new === 'HEAD' ? null : path.resolve(opt.new);
if (newRoot && !fs.existsSync(path.join(newRoot, 'apps/web/ar-trader/core.ts'))) die(`no AR code in ${newRoot}`);
let baseRoot = isMainThread ? opt.base && path.resolve(opt.base) : workerData.baseRoot;
let scratch;
if (!baseRoot) {
  // the last commit, not the working files: other sessions edit those
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ar-compare-base-'));
  const tar = execFileSync('git', ['-C', REPO, 'archive', opt.commit, 'apps/web/lib/tv', 'apps/web/ar-trader', 'apps/web/package.json'], { maxBuffer: 1 << 28 });
  execFileSync('tar', ['-x', '-C', scratch], { input: tar });
  baseRoot = scratch;
  process.on('exit', () => fs.rmSync(scratch, { recursive: true, force: true }));
}
newRoot ??= baseRoot;
async function code(root) {
  const at = (p) => import(pathToFileURL(path.join(root, p)).href);
  const [core, tester, strategy] = await Promise.all([at('apps/web/ar-trader/core.ts'), at('apps/web/lib/tv/strategy-tester.ts'), at('apps/web/lib/tv/ar-strategy.ts')]);
  return { core, tester, defaults: strategy.AR_STRATEGY_DEFAULTS };
}
const [base, next] = await Promise.all([code(baseRoot), code(newRoot)]);

const change = {};
for (const kv of opt.set) {
  const [, key, raw] = /^(\w+)=(.*)$/.exec(kv) ?? [];
  if (!key || !(key in next.defaults)) die(`the changed code has no setting "${key ?? kv}"`);
  const kind = typeof next.defaults[key];
  change[key] = kind === 'number' ? Number(raw) : kind === 'boolean' ? /^(true|on|1)$/i.test(raw) : raw;
  if (kind === 'number' && !Number.isFinite(change[key])) die(`${key} needs a number`);
}
if (!opt['compat-only'] && !Object.keys(change).length) die('name the new setting with --set key=value, or use --compat-only');

const BASE_FILE = opt['preset-file'] ? path.resolve(opt['preset-file']) : BASE;
if (!fs.existsSync(BASE_FILE)) die('the base preset is not saved yet: run --refresh-live first');
const preset = JSON.parse(fs.readFileSync(BASE_FILE, 'utf8'));
if (preset.name.toLowerCase() !== opt.preset.toLowerCase()) die(`the saved base is "${preset.name}": run --refresh-live --preset ${opt.preset}`);
const configs = [{ name: `base preset ${preset.name} (${preset.version} version)`, cfg: preset.cfg, live: true, effect: true }, { name: opt.wide ? 'defaults' : 'defaults (compatibility only)', cfg: {}, live: false, effect: opt.wide }];
const libs = { base, next };
/** Every replay needed: `before` = last commit, `off` and `on` = the changed code. */
const runs = configs.flatMap((c, i) => {
  const cfgOf = (lib) => lib.core.resolveCfg(c.cfg, c.live);
  const list = [{ config: i, kind: 'before', tree: 'base', cfg: cfgOf(base) }, { config: i, kind: 'off', tree: 'next', cfg: cfgOf(next) }];
  if (c.effect && !opt['compat-only']) list.push({ config: i, kind: 'on', tree: 'next', cfg: { ...cfgOf(next), ...change } });
  return list;
});

// ── replay ──────────────────────────────────────────────────────────────────────────────────────────────────────
const read = (f) => JSON.parse(gunzipSync(fs.readFileSync(path.join(KEEP, f))).toString('utf8'));
/** The same future's session before this one, at most a week back (`sessionProfile: 'ticks'` reads its ticks). */
function priorOf(f) {
  const [day, rest] = [f.slice(0, 10), f.slice(10)];
  const before = everyFile.filter((x) => x.slice(10) === rest && x < f).at(-1);
  return before && Date.parse(day) - Date.parse(before.slice(0, 10)) <= 7 * 86_400_000 ? before : null;
}
function replay(lib, prepared, data, cfg, prior) {
  const costs = { ...lib.tester.COST_DEFAULTS, instrument: 'NSEFUT' };
  const result = prepared.run(cfg, (price) => lib.tester.costPoints(costs, price, data.contract), prior);
  const own = result.trades.filter((t) => t.entryIndex >= prepared.firstToday);
  const trades = lib.tester.tradeResults(own, costs, data.contract).map(({ trade: t, net, cost }) => ({
    day: data.day,
    symbol: data.contract.symbol,
    dir: t.dir,
    at: prepared.bars[t.entryIndex].time,
    source: t.source ?? 'fib',
    location: t.location ?? '',
    entry: t.entry,
    exit: t.exit,
    stop: t.stop,
    target: t.target ?? null,
    outcome: t.outcome,
    net,
    cost,
  }));
  return { result, trades };
}
const print = ({ result }) => sha(JSON.stringify({ trades: result.trades, skips: result.skips, ends: result.ends }));

/** One session, the runs asked for: `{ print, trades }` each, or `{ none: true }` when it has no full tick candles. */
function replaySession(f, wanted) {
  const data = read(f);
  const close = base.core.sessionClose(data.day, data.contract.key);
  const prepared = {};
  let earlier;
  return wanted.map((r) => {
    const { tree, cfg } = runs[r];
    const p = (prepared[tree] ??= libs[tree].core.prepareRun(data, close, { recordedOnly: true }));
    if (!p.tickCandles) return [r, { none: true }];
    let prior;
    if (cfg.sessionProfile === 'ticks') {
      if (earlier === undefined) earlier = priorOf(f) ? read(priorOf(f)).ticks : null;
      prior = earlier ? libs[tree].core.priorSteps(earlier) : undefined;
    }
    const done = replay(libs[tree], p, data, cfg, prior);
    return [r, { print: print(done), trades: done.trades }];
  });
}
if (!isMainThread) {
  parentPort.on('message', (job) => (job ? parentPort.postMessage({ f: job.f, results: replaySession(job.f, job.wanted) }) : process.exit(0)));
  parentPort.postMessage({ ready: true });
  await new Promise(() => {});
}

// ── cache ───────────────────────────────────────────────────────────────────────────────────────────────────────
/** Every engine file a replay loads, found by following its imports, so a commit elsewhere keeps the cache. */
function codePrint(root) {
  const web = path.join(root, 'apps/web');
  const seen = new Map();
  const visit = (file) => {
    if (seen.has(file)) return;
    const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    seen.set(file, text);
    for (const [, spec] of (text ?? '').matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
      const to = path.resolve(path.dirname(file), spec);
      visit([to, `${to}.ts`, `${to}.tsx`, path.join(to, 'index.ts')].find((x) => fs.existsSync(x) && fs.statSync(x).isFile()) ?? to);
    }
  };
  for (const f of ['ar-trader/core.ts', 'lib/tv/strategy-tester.ts', 'lib/tv/ar-strategy.ts']) visit(path.join(web, f));
  return sha(...[...seen].sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([f, text]) => [path.relative(web, f), text ?? 'missing']));
}
const sorted = (o) => JSON.stringify(Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1))));
const tool = sha(fs.readFileSync(fileURLToPath(import.meta.url)), process.version);
const trees = { base: codePrint(baseRoot), next: codePrint(newRoot) };
fs.mkdirSync(CACHE, { recursive: true });
for (const f of fs.readdirSync(CACHE)) if (Date.now() - fs.statSync(path.join(CACHE, f)).mtimeMs > CACHE_DAYS * 86_400_000) fs.rmSync(path.join(CACHE, f));
const load = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
};
for (const r of runs) {
  r.file = path.join(CACHE, `${sha(tool, trees[r.tree], sorted(r.cfg))}.json`);
  r.had = load(r.file);
  r.got = {};
}
const prints = new Map();
const filePrint = (f) => prints.get(f) ?? prints.set(f, sha(fs.readFileSync(path.join(KEEP, f)))).get(f);
const keyOf = (r, f) => `${f}:${filePrint(f)}${r.cfg.sessionProfile === 'ticks' ? `:${priorOf(f) ? filePrint(priorOf(f)) : 'none'}` : ''}`;
/** Two runs with the same code and settings share one cache file, so only the first is replayed. */
const first = runs.map((r) => runs.findIndex((x) => x.file === r.file));

const closed = files.filter((f) => {
  const [, day, key] = /^(\d{4}-\d{2}-\d{2})_(NSE_FO_\d+)_/.exec(f);
  return Date.now() / 1000 >= base.core.sessionClose(day, key.replace(/^NSE_FO_/, 'NSE_FO|')) + 600;
});
const jobs = closed
  .map((f) => ({ f, wanted: runs.flatMap((r, i) => (first[i] === i && (opt.fresh || !r.had[keyOf(r, f)]) ? [i] : [])) }))
  .filter((j) => j.wanted.length);
const queue = [...jobs];
const began = Date.now();
await Promise.all(Array.from({ length: Math.min(THREADS, jobs.length) }, () => new Promise((done, failed) => {
  const w = new Worker(fileURLToPath(import.meta.url), { workerData: { args: process.argv.slice(2), baseRoot } });
  w.on('message', (m) => {
    for (const [i, value] of m.results ?? []) runs[i].got[keyOf(runs[i], m.f)] = value;
    w.postMessage(queue.shift() ?? null);
  });
  w.on('error', failed);
  w.on('exit', (c) => (c ? failed(new Error(`a replay thread stopped (${c})`)) : done()));
})));
let stale = 0;
for (const [i, r] of runs.entries()) {
  if (first[i] !== i) continue;
  for (const [k, v] of Object.entries(r.got)) if (r.had[k] && JSON.stringify(r.had[k]) !== JSON.stringify(v)) stale += 1;
  if (Object.keys(r.got).length) {
    const temp = `${r.file}.${process.pid}`;
    fs.writeFileSync(temp, JSON.stringify({ ...load(r.file), ...r.got }));
    fs.renameSync(temp, r.file);
  } else fs.utimesSync(r.file, new Date(), new Date());
}
const replayed = sum(jobs.map((j) => j.wanted.length));
const needed = closed.length * new Set(first).size;
console.log(`${replayed} replays run in ${((Date.now() - began) / 1000).toFixed(1)} s, ${needed - replayed} taken from the cache${opt.fresh ? ` (all run again: ${stale ? `⚠ ${stale} cached results were WRONG and are replaced` : 'every cached result was right'})` : ''}`);

const resultOf = (i, f) => {
  const r = runs[first[i]];
  const k = keyOf(r, f);
  return r.got[k] ?? r.had[k];
};
const out = configs.map((c) => ({ name: c.name, effect: c.effect, sessions: 0, different: [], off: [], on: [] }));
let skipped = 0;
for (const f of closed) {
  const at = (config, kind) => resultOf(runs.findIndex((r) => r.config === config && r.kind === kind), f);
  if (at(0, 'before').none) {
    skipped += 1;
    continue;
  }
  for (const [i, c] of out.entries()) {
    const [before, off] = [at(i, 'before'), at(i, 'off')];
    c.sessions += 1;
    if (before.print !== off.print) c.different.push(f.replace('.json.gz', ''));
    if (!c.effect || opt['compat-only'] || off.none) continue;
    c.off.push(...off.trades);
    c.on.push(...at(i, 'on').trades);
  }
}
for (const c of out) {
  c.different.sort();
  for (const k of ['off', 'on']) c[k].sort((a, b) => a.at - b.at || a.symbol.localeCompare(b.symbol));
}

// ── report ──────────────────────────────────────────────────────────────────────────────────────────────────────
const stats = (ts) => {
  const nets = ts.map((t) => t.net);
  return { trades: ts.length, winners: nets.filter((n) => n > 0).length, net: sum(nets), median: median(nets), netWithoutBest: nets.length ? sum(nets) - Math.max(...nets) : 0 };
};
const id = (t) => `${t.day}|${t.symbol}|${t.dir}|${t.at}|${t.entry}|${t.exit}|${t.stop}`;
/** Chance of a day-by-day difference this large if the change did nothing (random sign per day). */
function signFlip(days) {
  const seen = Math.abs(sum(days));
  if (!days.length || !seen) return 1;
  let [s, hits] = [12345, 0];
  for (let r = 0; r < 20_000; r += 1) {
    let v = 0;
    for (const d of days) {
      s = (Math.imul(s, 1103515245) + 12345) >>> 0;
      v += (s >>> 16) & 1 ? d : -d;
    }
    if (Math.abs(v) >= seen - 1e-9) hits += 1;
  }
  return hits / 20_000;
}
const report = { at: new Date().toISOString(), change, sessions: out[0].sessions, days: [...new Set(closed.map((f) => f.slice(0, 10)))], skipped, from: files[0].slice(0, 10), to: files.at(-1).slice(0, 10), basePreset: preset.name, basePresetVersion: preset.version, basePresetReadAt: preset.readAt, engine: trees, fresh: opt.fresh, staleCache: stale, configs: [] };
let broken = false;
for (const c of out) {
  const same = !c.different.length;
  broken ||= !same;
  console.log(`\n${c.name}`);
  console.log(`  backward compatible: ${same ? `yes, identical in ${c.sessions} of ${c.sessions} sessions` : `NO, ${c.different.length} of ${c.sessions} sessions differ: ${c.different.slice(0, 5).join(', ')}`}`);
  const row = { name: c.name, compatible: same, different: c.different };
  if (c.effect && !opt['compat-only']) {
    const [offIds, onIds] = [new Set(c.off.map(id)), new Set(c.on.map(id))];
    const removed = c.off.filter((t) => !onIds.has(id(t)));
    const addedT = c.on.filter((t) => !offIds.has(id(t)));
    const days = new Map();
    for (const t of addedT) days.set(t.day, (days.get(t.day) ?? 0) + t.net);
    for (const t of removed) days.set(t.day, (days.get(t.day) ?? 0) - t.net);
    const changed = addedT.length + removed.length;
    const p = signFlip([...days.values()]);
    const [off, on] = [stats(c.off), stats(c.on)];
    const verdict = !changed
      ? 'no trade changed'
      : changed < MIN_CHANGED
        ? `not enough trades to tell (${changed} changed; needs ${MIN_CHANGED})`
        : p < 0.05
          ? `${on.net > off.net ? 'better' : 'worse'} on these sessions (chance ${(p * 100).toFixed(1)} %)`
          : `no clear difference (chance ${(p * 100).toFixed(0)} %)`;
    for (const [label, s] of [['off', off], ['on ', on]])
      console.log(`  ${label}  ${String(s.trades).padStart(3)} trades  ${String(s.winners).padStart(3)} won  net ${rupees(s.net)}  median ${rupees(s.median)}  without best ${rupees(s.netWithoutBest)}`);
    console.log(`  added ${addedT.length}, removed ${removed.length} → ${verdict}`);
    Object.assign(row, { off, on, added: addedT, removed, chance: p, verdict });
  }
  report.configs.push(row);
}
if (skipped) console.log(`\n${skipped} sessions had no full tick candles and were left out`);
if (opt.out) {
  fs.writeFileSync(path.resolve(opt.out), JSON.stringify(report, null, 1));
  console.log(`saved ${opt.out}`);
}
process.exit(broken || stale ? 1 : 0);
