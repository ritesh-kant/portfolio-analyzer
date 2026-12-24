#!/usr/bin/env node
/**
 * Does research.mjs let luck through? Feeds it made-up ideas: worthless ones (every changed trade is a coin flip around
 * zero) and good ones (a real gain per trade), and counts what is called proven. Touches no real idea and no real data.
 *   node research/ar-research/tools/selftest.mjs [ideas per group]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TOOL = path.join(path.dirname(fileURLToPath(import.meta.url)), 'research.mjs');
const N = Number(process.argv[2] ?? 150);
const FAKE = `
import fs from 'node:fs';
const a = process.argv, at = (k) => a[a.indexOf(k) + 1];
if (a.includes('--save-to')) { fs.writeFileSync(at('--save-to'), JSON.stringify({ name: at('--preset'), version: at('--version'), cfg: {} })); process.exit(0); }
const [edge, seed] = at('--set').split('=')[1].split('_').map(Number);
const old = at('--from') < '2026-01-01';
let s = seed * 7919 + (old ? 1 : 2); const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647);
const gauss = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(6.2832 * rnd());
for (let k = 0; k < 9; k++) rnd();
const days = Array.from({ length: old ? 18 : 40 }, (_, k) => new Date(Date.UTC(2026, old ? 0 : 3, 1 + k)).toISOString().slice(0, 10));
const make = (n) => Array.from({ length: n }, () => ({ day: days[Math.floor(rnd() * days.length)], symbol: 'X', net: (gauss() + edge) * 1500 }));
const row = (n) => { const added = make(n); const by = {}; for (const t of added) by[t.day] = (by[t.day] ?? 0) + t.net;
  const d = Object.values(by), sum = Math.abs(d.reduce((x, y) => x + y, 0)); let hit = 0;
  for (let k = 0; k < 2000; k++) if (Math.abs(d.reduce((x, y) => x + (Math.random() < 0.5 ? y : -y), 0)) >= sum) hit++;
  return { compatible: true, added, removed: [], chance: hit / 2000 }; };
fs.writeFileSync(at('--out'), JSON.stringify({ days, engine: { next: 'e' }, configs: [row(old ? 12 : 40), row(old ? 20 : 60)] }));
`;
const body = `# Made up\n${['Idea', 'Why it should work', 'Where it comes from', 'What would show it is wrong', 'Value and why'].map((h) => `\n## ${h}\n${'made up for the self test '.repeat(3)}\n`).join('')}`;
const run = (dir, ...args) => new Promise((ok) => {
  const p = spawn(process.execPath, [TOOL, ...args], { env: { ...process.env, AR_RESEARCH_TEST_DIR: dir, AR_RESEARCH_TEST_DAY: '2026-03-01' } });
  let out = '';
  p.stdout.on('data', (d) => (out += d));
  p.stderr.on('data', (d) => (out += d));
  p.on('close', () => ok(out));
});
async function group(edge, n) {
  const dirs = [];
  const count = { screened: 0, proven: 0 };
  // each idea in a ledger of its own, so all can run at once; the bar is then the loosest one, 5 %
  const one = async (k) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ar-selftest-'));
    dirs.push(dir);
    for (const d of ['ideas', 'results']) fs.mkdirSync(path.join(dir, d));
    fs.writeFileSync(path.join(dir, 'fake-compare.mjs'), FAKE);
    fs.writeFileSync(path.join(dir, 'ideas/R-001.md'), body);
    const locked = await run(dir, 'lock', 'R-001', '--set', `made=${edge}_${k + 1}`);
    if (!locked.includes('locked on')) throw new Error(locked);
    if (!(await run(dir, 'screen', 'R-001')).includes('NOT REJECTED')) return;
    count.screened += 1;
    if ((await run(dir, 'judge')).includes('PROVEN')) count.proven += 1;
  };
  const queue = Array.from({ length: n }, (_, k) => k);
  await Promise.all(Array.from({ length: 6 }, async () => { while (queue.length) await one(queue.pop()); }));
  for (const d of dirs) fs.rmSync(d, { recursive: true });
  return count;
}
/** The base of an idea: only the listed presets, named in the text, kept with the idea, and no second try on another one. */
async function bases() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ar-selftest-'));
  for (const d of ['ideas', 'results']) fs.mkdirSync(path.join(dir, d));
  fs.writeFileSync(path.join(dir, 'fake-compare.mjs'), FAKE);
  const idea = (id, more) => fs.writeFileSync(path.join(dir, `ideas/${id}.md`), body + more);
  const expect = async (says, ...args) => {
    const out = await run(dir, ...args);
    if (!out.includes(says)) throw new Error(`expected "${says}" from ${args.join(' ')}, got: ${out}`);
  };
  idea('R-001', '');
  await expect('is not a preset for ideas', 'lock', 'R-001', '--set', 'made=0_1', '--base', 'something-else');
  await expect('one idea has one base', 'lock', 'R-001', '--set', 'made=0_1', '--base');
  await expect('one idea has one base', 'lock', 'R-001', '--set', 'made=0_1', '--base', 'gamma', '--base', 'value-migration');
  await expect('does not name its base', 'lock', 'R-001', '--set', 'made=0_1', '--base', 'gamma');
  idea('R-001', '\nTested on gamma.\n');
  await expect('tested on the preset gamma', 'lock', 'R-001', '--set', 'made=0_1', '--base', 'gamma');
  if (JSON.parse(fs.readFileSync(path.join(dir, 'results/R-001-base.json'), 'utf8')).version !== 'saved') throw new Error('the saved version was not kept with the idea');
  await run(dir, 'screen', 'R-001');
  await expect('on gamma]', 'status');
  idea('R-002', '\nTested on value-migration.\n');
  await expect('the same setting was tested as R-001', 'lock', 'R-002', '--set', 'made=0_1', '--base', 'value-migration');
  fs.rmSync(dir, { recursive: true });
  console.log('choosing a base preset: all checks passed');
}
await bases();
for (const [name, edge] of [['worthless', 0], ['good (gain of about half a typical swing per trade)', 0.5]]) {
  const c = await group(edge, N);
  console.log(`${N} ${name} ideas: ${c.screened} got past the old days, ${c.proven} were called proven on new days (${((100 * c.proven) / N).toFixed(1)} %)`);
}
