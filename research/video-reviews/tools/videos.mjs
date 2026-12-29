#!/usr/bin/env node
/**
 * The list of the channel's videos and how far each has been studied (videos.json).
 *
 *   node research/video-reviews/tools/videos.mjs status
 *   node research/video-reviews/tools/videos.mjs next                     what the next round should study
 *   node research/video-reviews/tools/videos.mjs known <id> [<id> …]      which of these ids are not in the list yet
 *   node research/video-reviews/tools/videos.mjs add <id> <video|short> <m:ss or -> "<title>"
 *   node research/video-reviews/tools/videos.mjs watched <id> <m:ss up to which it was studied | end>
 *   node research/video-reviews/tools/videos.mjs learned <id> [<id> …]    its note is worked into playbook.md
 *   node research/video-reviews/tools/videos.mjs order                    playbook rules where the newest upload does not decide yet
 *   node research/video-reviews/tools/videos.mjs refine                   after the learning: what still has to be settled, researched or fact-checked
 *   node research/video-reviews/tools/videos.mjs gapped <RULE> [<RULE> …] its open points are researched (gaps/) and video answers are in the playbook
 *   node research/video-reviews/tools/videos.mjs checked <RULE> [<RULE> …] its text was checked against the video (checks/) and corrected
 *   node research/video-reviews/tools/videos.mjs compared                 the whole playbook was checked against our system
 *   node research/video-reviews/tools/videos.mjs begin                    start a run: prints its number, or that one is already running
 *   node research/video-reviews/tools/videos.mjs still <run>              before every round: go on, or stop
 *   node research/video-reviews/tools/videos.mjs end <run>                the run is over
 *   node research/video-reviews/tools/videos.mjs stop | go                the user's switch: finish the current round and stay stopped | allow runs again
 *
 * Order: study everything, work it into the playbook, and only then compare. `next` offers the comparison once nothing
 * is left to study; after that, once for every new upload.
 *   node research/video-reviews/tools/videos.mjs problem <id> "<why it could not be studied>"
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(HERE, 'videos.json');
/** One round = one watcher per line of `next`, all at the same time: full videos (up to this much of each) and groups of Shorts. A run does round after round. */
const ROUND_VIDEOS = 3;
const ROUND_MINUTES = 35;
const ROUND_SHORT_GROUPS = 2;
const SHORTS_PER_GROUP = 5;
const RUN = path.join(HERE, '.run.json');
/** A run silent for this long is dead (app closed, Mac asleep) and the next one may take over. */
const DEAD_MINUTES = 90;

const list = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : [];
const save = () => {
  fs.writeFileSync(`${FILE}.tmp`, `[\n${list.map((v) => JSON.stringify(v)).join(',\n')}\n]\n`);
  fs.renameSync(`${FILE}.tmp`, FILE);
};
const die = (m) => {
  console.error(`videos: ${m}`);
  process.exit(2);
};
const secs = (t) => (/^\d+(:\d{2}){1,2}$/.test(t ?? '') ? t.split(':').reduce((a, x) => a * 60 + Number(x), 0) : null);
const clock = (s) => `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ''}${String(Math.floor((s % 3600) / 60)).padStart(s >= 3600 ? 2 : 1, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const find = (id) => list.find((v) => v.id === id) ?? die(`${id} is not in the list`);
const uploaded = (id) => {
  const file = path.join(HERE, 'notes', `${id}.md`);
  return fs.existsSync(file) ? (/uploaded (\d{4}-\d{2}-\d{2})/.exec(fs.readFileSync(file, 'utf8').slice(0, 1500))?.[1] ?? null) : null;
};
/** Newest upload wins: every playbook rule names the video that decides it, and nothing it replaced is newer. */
function order() {
  const file = path.join(HERE, 'playbook.md');
  const bad = [];
  const rules = (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '').split(/^### /m).slice(1);
  for (const r of rules) {
    const name = r.split('\n')[0].split(' ')[0];
    const body = r.split(/^## /m)[0];
    const [, id, day] = /^- \*\*Decided by:\*\* `?([\w-]{11})`? \((\d{4}-\d{2}-\d{2})\)/m.exec(body) ?? [];
    if (!id) bad.push(`${name}: no "Decided by" line`);
    else if (uploaded(id) !== day) bad.push(`${name}: ${id} was uploaded ${uploaded(id) ?? '(no note)'}, not ${day}`);
    else {
      const old = /^- \*\*Replaced:\*\*.*(?:\n(?!- \*\*|#).*)*/m.exec(body)?.[0] ?? '';
      const ids = [...old.matchAll(/[?&]v=([\w-]{11})/g)].map((m) => m[1]);
      if (old && !ids.length) bad.push(`${name}: "Replaced" has no link`);
      for (const o of new Set(ids)) if ((uploaded(o) ?? '9') >= day) bad.push(`${name}: replaced ${o} (${uploaded(o)}) is not older than ${id} (${day})`);
    }
  }
  return { rules: rules.length, bad };
}
const PLAYBOOK = path.join(HERE, 'playbook.md');
const REFINED = path.join(HERE, 'refine.json');
const refined = fs.existsSync(REFINED) ? JSON.parse(fs.readFileSync(REFINED, 'utf8')) : { gaps: {}, checks: {} };
const saveRefined = () => fs.writeFileSync(REFINED, `${JSON.stringify(refined, null, 1)}\n`);
const sha = (x) => createHash('sha1').update(x.replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 12);
const note = (id) => (fs.existsSync(path.join(HERE, 'notes', `${id}.md`)) ? fs.readFileSync(path.join(HERE, 'notes', `${id}.md`), 'utf8') : '');
/** Every rule: its text, its open points, links that are not in the note they cite, and numbers no cited note contains. */
function facts() {
  const plain = (s) => s.replace(/(\d)[,\u202f\u00a0](?=\d{3}\b)/g, '$1');
  const at = (t) => t.split(':').reduce((x, y) => x * 60 + Number(y), 0);
  const memo = new Map();
  const times = (id) => {
    if (!memo.has(id)) memo.set(id, [...[...note(id).matchAll(/\b\d{1,2}(?::\d{2}){1,2}\b/g)].map((m) => at(m[0])), ...[...note(id).matchAll(/[?&]t=(\d+)/g)].map((m) => Number(m[1]))]);
    return memo.get(id);
  };
  const all = fs.existsSync(PLAYBOOK) ? fs.readFileSync(PLAYBOOK, 'utf8') : '';
  return all.split(/^### /m).slice(1).map((r) => {
    const body = r.split(/^## /m)[0];
    const name = body.split(/\s/)[0];
    const links = [...body.matchAll(/watch\?v=([\w-]{11})(?:&(?:amp;)?t=(\d+))?/g)];
    const wrong = links.filter(([, id, t]) => !note(id) || (t && !times(id).some((x) => Math.abs(x - Number(t)) <= 5))).map(([, id, t]) => `${id} at ${t ?? 'no time'}`);
    if (!links.length) wrong.push('no link at all');
    const cited = plain([...new Set([...links.map((m) => m[1]), ...[...body.matchAll(/`([\w-]{11})`/g)].map((m) => m[1])])].map(note).join('\n'));
    const text = plain(body.slice(body.indexOf('\n')).split(/^- \*\*/m)[0]).replace(/\[[^\]]*\]\([^)]*\)/g, '');
    const numbers = [...new Set([...text.matchAll(/(?<![\w.:-])\d+(?:\.\d+)?(?![\w:]|-\d)/g)].map((m) => m[0]))].filter((n) => n.length > 1 && !new RegExp(`(?<![\\d.])${n.replace('.', '\\.')}(?!\\d)`).test(cited));
    const open = /^- \*\*Open:\*\*(.*(?:\n(?!- \*\*|#).*)*)/m.exec(body)?.[1].trim() ?? '';
    return { name, body, wrong: [...new Set(wrong)], numbers, open: /^(nothing|none|–|-)?\.?$/i.test(open) ? '' : open };
  });
}
const rows = (dir, name) => {
  const d = path.join(HERE, dir);
  return (fs.existsSync(d) ? fs.readdirSync(d) : []).filter((f) => f.endsWith('.md')).flatMap((f) => fs.readFileSync(path.join(d, f), 'utf8').split('\n')).filter((l) => new RegExp(`^\\|\\s*\\**${name}\\**\\s*\\|`).test(l));
};
const section = (n) => n.replace(/-\d+$/, '');
function batches(names, size) {
  const out = [];
  for (const n of names) {
    const last = out.at(-1);
    if (last && last.length < size && section(last[0]) === section(n)) last.push(n);
    else out.push([n]);
  }
  return out;
}
function unrefined() {
  const all = facts();
  return { all, unsettled: order().bad, gaps: all.filter((r) => r.open && refined.gaps[r.name] !== sha(r.open)), checks: all.filter((r) => refined.checks[r.name] !== sha(r.body)) };
}
const [cmd = 'status', ...a] = process.argv.slice(2);

const run = fs.existsSync(RUN) ? JSON.parse(fs.readFileSync(RUN, 'utf8')) : {};
const setRun = (r) => fs.writeFileSync(RUN, JSON.stringify(r));

if (cmd === 'begin') {
  const quiet = (Date.now() - (run.at ?? 0)) / 60_000;
  if (run.stopped) console.log('stop: the user has stopped the video study');
  else if (run.id && quiet < DEAD_MINUTES) console.log(`stop: a run is already going (last sign of life ${Math.round(quiet)} min ago)`);
  else {
    const id = Math.random().toString(36).slice(2, 8);
    setRun({ id, at: Date.now() });
    console.log(`run ${id}`);
  }
} else if (cmd === 'still') {
  if (run.stopped) console.log('stop: the user has stopped the video study');
  else if (!a[0] || run.id !== a[0]) console.log('stop: another run has taken over');
  else {
    setRun({ ...run, at: Date.now() });
    console.log('go on');
  }
} else if (cmd === 'end') {
  if (a[0] && run.id === a[0]) setRun({ stopped: run.stopped });
  console.log('ended');
} else if (cmd === 'stop' || cmd === 'go') {
  setRun({ ...run, stopped: cmd === 'stop' });
  console.log(cmd === 'stop' ? 'stopped: a running round is finished first, and nothing starts until "go"' : 'runs are allowed again');
} else if (cmd === 'add') {
  const [id, kind, length, ...title] = a;
  if (!/^[\w-]{11}$/.test(id ?? '') || !['video', 'short'].includes(kind)) die('add <id> <video|short> <m:ss or -> "<title>"');
  if (list.some((v) => v.id === id)) die(`${id} is already in the list`);
  // new uploads go first
  list.unshift({ id, kind, length: secs(length), title: title.join(' ').replace(/[^\p{L}\p{N}\p{P}\p{S} ]/gu, '').slice(0, 140), before: 'never', first: 1, state: 'todo', upTo: 0 });
  save();
  console.log(`added ${id}`);
} else if (cmd === 'known') {
  console.log(a.filter((id) => !list.some((v) => v.id === id)).join(' ') || 'all known');
} else if (cmd === 'watched') {
  const v = find(a[0]);
  if (fs.existsSync(path.join(HERE, 'notes', `${v.id}.md`)) && !uploaded(v.id)) die(`the note of ${v.id} has no "uploaded YYYY-MM-DD" in its first lines: without a date nobody can tell which video is newer`);
  const to = a[1] === 'end' ? Infinity : (secs(a[1]) ?? die('give m:ss or end'));
  const file = path.join(HERE, 'notes', `${v.id}.md`);
  if (!fs.existsSync(file)) die(`no note at ${file}: a video counts as watched only with its note`);
  v.upTo = to === Infinity ? (v.length ?? v.upTo) : to;
  v.state = to === Infinity || (v.length && v.upTo >= v.length - 5) ? 'watched' : 'part';
  save();
  console.log(`${v.id}: ${v.state}`);
} else if (cmd === 'learned') {
  for (const v of a.map(find)) {
    if (!['watched', 'part'].includes(v.state)) die(`${v.id} has not been watched`);
    v.learnedTo = v.upTo;
    if (v.state === 'watched') v.state = 'learned';
    console.log(`${v.id}: ${v.state}`);
  }
  save();
} else if (cmd === 'compared') {
  const left = list.filter((v) => ['todo', 'part', 'watched'].includes(v.state));
  if (left.length) die(`${left.length} videos are not learned yet: the comparison comes after all of them`);
  const u = unrefined();
  if (!u.all.length || u.unsettled.length || u.gaps.length || u.checks.length) die(`the playbook is not refined yet (${u.unsettled.length} to settle, ${u.gaps.length} with open points to research, ${u.checks.length} to fact-check): see "refine"`);
  for (const v of list) if (v.state === 'learned') v.state = 'done';
  save();
  console.log('the comparison covers everything studied so far');
} else if (cmd === 'refine') {
  const left = list.filter((v) => ['todo', 'part', 'watched'].includes(v.state));
  if (left.length) die(`${left.length} videos are not learned yet: refining comes after all of them`);
  const before = path.join(HERE, 'playbook-before-refine.md');
  if (!fs.existsSync(before)) fs.copyFileSync(PLAYBOOK, before);
  const u = unrefined();
  console.log(`${u.all.length} rules: ${u.unsettled.length} to settle, ${u.gaps.length} with open points to research, ${u.checks.length} to fact-check`);
  if (u.unsettled.length) for (const b of u.unsettled) console.log(`settle ${b}`);
  else if (u.gaps.length) for (const b of batches(u.gaps.map((r) => r.name), 12).slice(0, 4)) console.log(`gaps ${b.join(' ')}`);
  else if (u.checks.length)
    for (const b of batches(u.checks.map((r) => r.name), 10).slice(0, 5)) {
      console.log(`check ${b.join(' ')}`);
      for (const r of u.checks.filter((x) => b.includes(x.name) && (x.wrong.length || x.numbers.length))) console.log(`  look at ${r.name}: ${[r.wrong.length && `link not in its note: ${r.wrong.join(', ')}`, r.numbers.length && `numbers in no cited note: ${r.numbers.join(', ')}`].filter(Boolean).join('; ')}`);
    }
  else console.log('refined: compare now');
} else if (cmd === 'gapped' || cmd === 'checked') {
  const all = facts();
  if (!a.length) die('name the rules');
  for (const n of a) {
    const r = all.find((x) => x.name === n) ?? die(`${n} is not in the playbook`);
    const own = rows(cmd === 'gapped' ? 'gaps' : 'checks', n);
    if (!own.length) die(`${n} has no row in ${cmd === 'gapped' ? 'gaps/' : 'checks/'}`);
    if (cmd === 'gapped') {
      if (!own.every((l) => /\|\s*(video|outside|not said|not needed)\s*\|/.test(l))) die(`${n}: every row needs video, outside, not said or not needed`);
      if (own.some((l) => /\|\s*(video|outside)\s*\|/.test(l) && !/https?:\/\//.test(l))) die(`${n}: an answer without a link is not an answer`);
      refined.gaps[n] = sha(r.open);
    } else {
      if (r.wrong.length) die(`${n}: link not in the note it cites: ${r.wrong.join(', ')}`);
      const row = own.at(-1).replace(/(\d)[,\u202f\u00a0](?=\d{3}\b)/g, '$1');
      if (!/\|\s*(confirmed|corrected)\s*\|/.test(row)) die(`${n}: its last row must say confirmed or corrected`);
      const silent = r.numbers.filter((x) => !row.includes(x));
      if (silent.length) die(`${n}: say in its row where ${silent.join(', ')} comes from, or take it out of the rule`);
      refined.checks[n] = sha(r.body);
    }
  }
  saveRefined();
  console.log(`${cmd}: ${a.join(' ')}`);
} else if (cmd === 'order') {
  const { rules, bad } = order();
  console.log(`${rules} rules, ${bad.length} to settle (newest upload wins)`);
  for (const b of bad) console.log(b);
} else if (cmd === 'problem') {
  const v = find(a[0]);
  v.tries = (v.tries ?? 0) + 1;
  v.problem = a.slice(1).join(' ').slice(0, 200);
  if (v.tries >= 3) v.state = 'stuck';
  save();
  console.log(`${v.id}: ${v.state} (${v.tries} tries)`);
} else if (cmd === 'next') {
  for (const v of list.filter((x) => x.state === 'watched' || (x.state === 'part' && x.learnedTo !== x.upTo))) console.log(`learn ${v.id} "${v.title}"`);
  const open = list.filter((v) => ['todo', 'part'].includes(v.state)).sort((x, y) => (y.state === 'part') - (x.state === 'part') || x.first - y.first);
  for (const v of open.filter((x) => x.kind === 'video').slice(0, ROUND_VIDEOS)) {
    const left = v.length ? v.length - v.upTo : null;
    const to = left && left > ROUND_MINUTES * 60 * 1.3 ? clock(v.upTo + ROUND_MINUTES * 60) : 'end';
    console.log(`watch ${v.id} from ${clock(v.upTo)} to ${to} (${v.length ? clock(v.length) : '?'} long; earlier: ${v.before}) "${v.title}"`);
  }
  const shorts = open.filter((x) => x.kind === 'short');
  for (let g = 0; g < ROUND_SHORT_GROUPS && shorts.length; g += 1) console.log(`shorts ${shorts.splice(0, SHORTS_PER_GROUP).map((s) => s.id).join(' ')}`);
  const fresh = list.filter((v) => ['learned', 'watched'].includes(v.state));
  if (!open.length) console.log(fresh.length ? `compare: everything is studied; refine the playbook first (see "refine"), then check it against our system (${fresh.length} new since the last comparison: ${fresh.slice(0, 8).map((v) => v.id).join(' ')}${fresh.length > 8 ? ' …' : ''})` : 'nothing to do: everything is studied and compared');
} else if (cmd === 'status') {
  for (const kind of ['video', 'short']) {
    const own = list.filter((v) => v.kind === kind);
    const n = (s) => own.filter((v) => v.state === s).length;
    console.log(`${kind}s: ${own.length} · studied ${n('learned') + n('watched') + n('done')} (in the playbook ${n('learned') + n('done')}, compared ${n('done')}) · part ${n('part')} · to do ${n('todo')} · stuck ${n('stuck')}`);
  }
  const all = list.reduce((s, v) => s + (v.length ?? 60), 0);
  const seen = list.reduce((s, v) => s + (['learned', 'watched', 'done'].includes(v.state) ? (v.length ?? 60) : v.upTo), 0);
  console.log(`learning: ${Math.floor((seen / all) * 100)} % of the channel's running time`);
  for (const v of list.filter((x) => x.problem && ['todo', 'part', 'stuck'].includes(x.state))) console.log(`problem ${v.id}: ${v.problem}`);
} else die(`unknown command ${cmd}`);
