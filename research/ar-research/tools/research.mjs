#!/usr/bin/env node
/**
 * Keeps idea testing honest. An idea is locked before it is tested; old days can only reject it; days recorded after
 * the lock decide, once, and their money stays hidden until there are enough of them.
 *
 *   node research/ar-research/tools/research.mjs status
 *   node research/ar-research/tools/research.mjs due          what the video study should do today: judge, idea or nothing
 *   node research/ar-research/tools/research.mjs lock R-001 --set key=value [--near key=value …] [--base <preset>] [--copy <separate copy>]
 *   node research/ar-research/tools/research.mjs screen R-001      the old days, once
 *   node research/ar-research/tools/research.mjs judge             every waiting idea on the days since its lock
 *   node research/ar-research/tools/research.mjs drop  R-001 "<why>"
 *
 * `--near` = the same idea with slightly different numbers: a real effect does not vanish when a number moves a little.
 * `--base` = the preset the idea is tested on (`presets.md`): the usual one when left out, else one of BASES, as saved now.
 * Every idea counts, whatever its base, also the rejected ones. All limits below are our numbers, chosen before the first idea.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HOME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(HOME, '../..');
// both only for selftest.mjs; the agents' guard refuses a command that sets them
const HERE = process.env.AR_RESEARCH_TEST_DIR ?? HOME;
const TEST = !!process.env.AR_RESEARCH_TEST_DIR;
const COMPARE = TEST ? path.join(HERE, 'fake-compare.mjs') : path.join(REPO, 'research/video-reviews/tools/compare.mjs');
const LEDGER = path.join(HERE, 'ideas.json');
const BASE = path.join(REPO, 'apps/signal-engine/data/ticks/ar-sessions/base-preset.json');
/** The user's saved presets an idea may be tested on besides the usual base (2026-12-24, see presets.md). */
const BASES = ['fib-his-rules', 'value-migration', 'stacked-value-area', 'weekly-value-area', 'broken-equal-highs', '30-day-composite', 'gamma', 'previous-session-levels'];
/** New days decide only with this many changed trades, on this many trading days. Given up after MAX_DAYS. */
const MIN_CHANGED = 30;
const MIN_DAYS = 20;
const MAX_DAYS = 120;
/** Ideas waiting for new days at the same time. Each one is another chance to be fooled. */
const MAX_WAITING = 5;
/** New ideas a week: few and thought through, not a search through all settings. */
const MAX_PER_WEEK = 3;
const CHANCE = 0.05;
const NEEDED = ['Idea', 'Why it should work', 'Where it comes from', 'What would show it is wrong', 'Value and why'];

const istNow = () => new Date(Date.now() + 19_800_000).toISOString();
const JUDGED = path.join(HERE, 'results', '.judged');
const die = (m) => {
  console.error(`research: ${m}`);
  process.exit(2);
};
const ideas = fs.existsSync(LEDGER) ? JSON.parse(fs.readFileSync(LEDGER, 'utf8')) : [];
const save = () => {
  fs.writeFileSync(`${LEDGER}.tmp`, `${JSON.stringify(ideas, null, 1)}\n`);
  fs.renameSync(`${LEDGER}.tmp`, LEDGER);
};
const sha = (x) => createHash('sha1').update(x).digest('hex');
const find = (id) => ideas.find((i) => i.id === id) ?? die(`${id} is not locked yet`);
const rupees = (n) => `${n < 0 ? '−' : '+'}₹${Math.abs(Math.round(n)).toLocaleString('en-IN')}`;
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const nextDay = (d) => new Date(Date.parse(d) + 86_400_000).toISOString().slice(0, 10);
const text = (id) => path.join(HERE, 'ideas', `${id}.md`);
const presetOf = (id) => path.join(HERE, 'results', `${id}-base.json`);

function replay(i, set, from, to) {
  const out = path.join(HERE, 'results', `.${i.id}-${process.pid}.json`);
  const args = ['--experimental-strip-types', '--no-warnings', COMPARE, '--new', i.copy ?? 'HEAD', '--commit', i.commit, '--preset-file', presetOf(i.id), '--preset', i.preset, '--wide', '--from', from, '--to', to, '--out', out];
  for (const s of set) args.push('--set', s);
  const r = spawnSync(process.execPath, args, { cwd: REPO, encoding: 'utf8' });
  if (!fs.existsSync(out)) die(`the replay failed: ${(r.stderr || r.stdout).trim().slice(-400)}`);
  const report = JSON.parse(fs.readFileSync(out, 'utf8'));
  fs.rmSync(out);
  if (i.engine && report.engine.next !== i.engine) die(`${i.id}: the code in its copy changed after the lock. That is a new idea: give it a new number`);
  return report;
}
/** What the setting did: added trades count as they are, removed ones with the sign turned. */
function effect(row) {
  const changes = [...row.added.map((t) => ({ ...t, by: t.net })), ...row.removed.map((t) => ({ ...t, by: -t.net }))];
  const total = sum(changes.map((c) => c.by));
  const byDay = new Map();
  for (const c of changes) byDay.set(c.day, (byDay.get(c.day) ?? 0) + c.by);
  return { changed: changes.length, total, days: byDay, withoutBestDay: total - Math.max(0, ...byDay.values()), chance: row.chance, symbols: new Set(changes.map((c) => c.symbol)).size };
}

const [cmd = 'status', id, ...rest] = process.argv.slice(2);
if (id && cmd !== 'judge' && !/^R-\d{3}$/.test(id)) die('an idea number looks like R-001');

if (cmd === 'lock') {
  if (ideas.some((i) => i.id === id)) die(`${id} is locked already. A changed value is a new idea with a new number`);
  if (ideas.filter((i) => i.state === 'waiting').length >= MAX_WAITING) die(`${MAX_WAITING} ideas are waiting for new days already: let one finish, or drop one`);
  if (ideas.some((i) => i.state === 'locked')) die('screen the idea that is locked first');
  const today = TEST ? process.env.AR_RESEARCH_TEST_DAY : new Date(Date.now() + 19_800_000).toISOString().slice(0, 10);
  if (!TEST && ideas.filter((i) => Date.parse(today) - Date.parse(i.day) < 7 * 86_400_000).length >= MAX_PER_WEEK) die(`${MAX_PER_WEEK} ideas were tried in the last 7 days: that is the limit`);
  if (!fs.existsSync(text(id))) die(`write ${path.relative(REPO, text(id))} first`);
  const body = fs.readFileSync(text(id), 'utf8');
  for (const h of NEEDED) {
    const part = body.split(new RegExp(`^## ${h}\\s*$`, 'm'))[1]?.split(/^## /m)[0]?.trim() ?? '';
    if (part.length < 40) die(`"## ${h}" is missing or says too little`);
  }
  const take = (flag) => rest.flatMap((x, k) => (rest[k - 1] === flag ? [x] : []));
  const [set, near, [copy], bases] = [take('--set'), take('--near'), take('--copy'), take('--base')];
  if (!set.length || set.length > 2) die('one idea = one or two settings (--set key=value)');
  if (bases.length > 1 || (rest.includes('--base') && !bases.length)) die('one idea has one base (--base <preset>)');
  const [base] = bases;
  if (base && !BASES.includes(base)) die(`"${base}" is not a preset for ideas: leave --base out for the usual one, or take ${BASES.join(', ')}`);
  if (base && !body.includes(base)) die(`the idea's text does not name its base "${base}": say which one and why`);
  const pairs = (xs) => xs.map((s) => /^(\w+)=(.+)$/.exec(s)?.slice(1) ?? die(`"${s}" is not key=value`));
  const isNumber = (v) => v.trim() !== '' && Number.isFinite(Number(v));
  for (const [k, v] of pairs(set).filter(([, v]) => isNumber(v))) {
    const by = pairs(near).filter(([n]) => n === k).map(([, n]) => Number(n));
    if (!by.some((n) => n < Number(v)) || !by.some((n) => n > Number(v))) die(`${k} is a number: give one lower and one higher neighbour (--near ${k}=…)`);
    const tried = ideas.find((i) => pairs(i.set).some(([n, w]) => n === k && isNumber(w)));
    if (tried) die(`another number for ${k} was tried as ${tried.id}: looking for a better number is what overfitting is`);
  }
  const known = ideas.find((i) => i.set.join() === set.join() && !i.copy === !copy);
  if (known) die(`the same setting was tested as ${known.id} (${known.state})`);
  if (!base && !fs.existsSync(BASE)) die('no base preset: run compare.mjs --refresh-live');
  const commit = execFileSync('git', ['-C', copy ? path.resolve(copy) : REPO, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  if (!TEST) {
    const file = 'apps/web/lib/tv/ar-strategy.ts';
    const code = copy ? fs.readFileSync(path.join(path.resolve(copy), file), 'utf8') : execFileSync('git', ['-C', REPO, 'show', `${commit}:${file}`], { encoding: 'utf8', maxBuffer: 1 << 26 });
    for (const [k] of pairs([...set, ...near])) if (!new RegExp(`^\\s+${k}\\??:`, 'm').test(code)) die(`the strategy${copy ? ' in that copy' : ' as last committed'} has no setting "${k}": this idea needs code`);
  }
  if (base) {
    // straight into the idea's own copy: the usual base, which other tools read, is never switched
    fs.rmSync(presetOf(id), { force: true });
    const r = spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings', COMPARE, '--refresh-live', '--preset', base, '--version', 'saved', '--save-to', presetOf(id)], { cwd: REPO, encoding: 'utf8' });
    if (!fs.existsSync(presetOf(id))) die(`the preset "${base}" could not be read: ${(r.stderr || r.stdout || '').trim().slice(-400)}`);
  } else fs.copyFileSync(BASE, presetOf(id));
  const preset = JSON.parse(fs.readFileSync(presetOf(id), 'utf8')).name;
  ideas.push({ id, title: (/^# (.+)$/m.exec(body)?.[1] ?? id).slice(0, 100), set, near, copy: copy ? path.resolve(copy) : null, commit, preset, text: sha(body), day: today, state: 'locked' });
  save();
  console.log(`${id} locked on ${today}: ${set.join(' ')}, tested on the preset ${preset}. Days after it are its real test`);
} else if (cmd === 'screen') {
  const i = find(id);
  if (i.state !== 'locked') die(`${id} was screened already (${i.state}): the old days are looked at once`);
  if (sha(fs.readFileSync(text(id), 'utf8')) !== i.text) die('its text changed after the lock');
  const main = replay(i, i.set, '2000-01-01', i.day);
  i.engine = main.engine.next;
  const [own, wide] = main.configs.map(effect);
  const mid = main.days[main.days.length >> 1];
  const half = (late) => sum([...own.days].filter(([d]) => d >= mid === late).map(([, v]) => v));
  const near = i.near.map((n) => ({ n, e: effect(replay(i, [n, ...i.set.filter((s) => s.split('=')[0] !== n.split('=')[0])], '2000-01-01', i.day).configs[0]) }));
  const why = [];
  if (main.configs.some((c) => !c.compatible)) why.push('old settings do not give identical results');
  if (!own.changed) why.push('it changed no trade');
  else {
    if (own.total <= 0) why.push(`it lost money (${rupees(own.total)})`);
    else if (own.withoutBestDay <= 0) why.push('all of the gain came from one day');
    const lost = [half(false), half(true)].filter((h) => h < 0).length;
    if (lost) why.push(lost === 2 ? 'it lost in both halves of the days' : 'it lost in one half of the days');
    if (near.some((x) => x.e.total < 0)) why.push(`it lost with a slightly different number (${near.filter((x) => x.e.total < 0).map((x) => x.n).join(', ')})`);
    if (wide.total < 0) why.push('it lost on the standard settings, so it is not a general effect');
  }
  i.screen = { days: main.days.length, changed: own.changed, total: Math.round(own.total), withoutBestDay: Math.round(own.withoutBestDay), halves: [half(false), half(true)].map(Math.round), symbols: own.symbols, wide: { changed: wide.changed, total: Math.round(wide.total) }, near: near.map((x) => ({ set: x.n, changed: x.e.changed, total: Math.round(x.e.total) })), rejectedFor: why };
  i.state = why.length ? 'rejected' : 'waiting';
  save();
  console.log(`${id} on ${main.days.length} old days: ${own.changed} trades changed, ${rupees(own.total)} (without its best day ${rupees(own.withoutBestDay)}); halves ${rupees(half(false))} / ${rupees(half(true))}`);
  for (const x of near) console.log(`  near ${x.n}: ${x.e.changed} changed, ${rupees(x.e.total)}`);
  console.log(`  standard settings: ${wide.changed} changed, ${rupees(wide.total)}`);
  console.log(why.length ? `REJECTED: ${why.join('; ')}` : 'NOT REJECTED. This is no proof: it now waits for new days');
} else if (cmd === 'judge') {
  fs.writeFileSync(JUDGED, istNow().slice(0, 10));
  const waiting = ideas.filter((i) => i.state === 'waiting');
  if (!waiting.length) console.log('no idea is waiting for new days');
  // every idea that ever got this far makes a lucky pass likelier, so the bar rises with their number
  const bar = CHANCE / Math.max(1, ideas.filter((i) => ['waiting', 'proven', 'failed', 'undecided'].includes(i.state)).length);
  const last = TEST ? '9999-12-31' : fs.readdirSync(path.dirname(BASE)).filter((f) => f.endsWith('.json.gz')).sort().at(-1)?.slice(0, 10) ?? '';
  for (const i of waiting) {
    if (last <= i.day) {
      console.log(`${i.id} waiting: no new day since ${i.day} (compare.mjs --fetch copies them)`);
      continue;
    }
    const r = replay(i, i.set, nextDay(i.day), '9999-12-31');
    const e = effect(r.configs[0]);
    if ((e.changed < MIN_CHANGED || r.days.length < MIN_DAYS) && r.days.length < MAX_DAYS) {
      const pace = e.changed ? Math.ceil(Math.max(MIN_DAYS, (MIN_CHANGED / e.changed) * r.days.length)) : null;
      console.log(`${i.id} waiting: ${e.changed} of ${MIN_CHANGED} changed trades on ${r.days.length} new days (at least ${MIN_DAYS})${pace ? `; at this pace about ${pace} trading days in all` : ''}. Money hidden until then`);
      continue;
    }
    const enough = e.changed >= MIN_CHANGED;
    i.state = !enough ? 'undecided' : e.total > 0 && e.withoutBestDay > 0 && e.chance < bar ? 'proven' : 'failed';
    i.judged = { on: new Date().toISOString().slice(0, 10), days: r.days.length, changed: e.changed, total: Math.round(e.total), withoutBestDay: Math.round(e.withoutBestDay), chance: e.chance, bar };
    save();
    console.log(`${i.id} ${i.state.toUpperCase()}: ${e.changed} changed trades on ${r.days.length} new days, ${rupees(e.total)}, without its best day ${rupees(e.withoutBestDay)}, chance ${(e.chance * 100).toFixed(1)} % (must be under ${(bar * 100).toFixed(1)} %)`);
  }
} else if (cmd === 'drop') {
  const i = find(id);
  if (!rest.join('').trim()) die('say why');
  Object.assign(i, { state: 'dropped', dropped: rest.join(' ').slice(0, 300) });
  save();
  console.log(`${id} dropped; it stays in the count`);
} else if (cmd === 'due') {
  const [today, hour] = [istNow().slice(0, 10), Number(istNow().slice(11, 13))];
  const learned = path.join(REPO, 'research/video-reviews/alignment.md');
  const out = [];
  if (ideas.some((i) => i.state === 'waiting') && hour >= 16 && (!fs.existsSync(JUDGED) || fs.readFileSync(JUDGED, 'utf8') !== today)) out.push('judge');
  const recent = ideas.filter((i) => Date.parse(today) - Date.parse(i.day) < 7 * 86_400_000);
  if (fs.existsSync(learned) && /^## In short/m.test(fs.readFileSync(learned, 'utf8')) && recent.length < MAX_PER_WEEK && !ideas.some((i) => i.day === today) && ideas.filter((i) => i.state === 'waiting').length < MAX_WAITING) out.push('idea');
  console.log(out.join('\n') || 'nothing');
} else if (cmd === 'status') {
  const n = (s) => ideas.filter((i) => i.state === s).length;
  console.log(`${ideas.length} ideas tested: ${n('rejected')} rejected on old days, ${n('waiting')} waiting for new days, ${n('proven')} proven, ${n('failed')} failed, ${n('undecided')} undecided, ${n('dropped')} dropped`);
  for (const i of ideas) console.log(`${i.id} ${i.state} (${i.day}) ${i.title} [${i.set.join(' ')}, on ${i.preset}]${i.screen?.rejectedFor.length ? `: ${i.screen.rejectedFor.join('; ')}` : ''}`);
  const files = fs.existsSync(path.join(HERE, 'ideas')) ? fs.readdirSync(path.join(HERE, 'ideas')).filter((f) => /^R-\d{3}\.md$/.test(f)) : [];
  for (const f of files) if (!ideas.some((i) => i.id === f.slice(0, 5))) console.log(`${f.slice(0, 5)} written, not tested (needs code, or not locked yet)`);
} else die(`unknown command ${cmd}`);
