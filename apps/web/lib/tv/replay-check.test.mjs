import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { buildRun, resolveCfg, sessionOpen } from '../../ar-trader/core.ts';
import { checkSession } from '../../ar-trader/replay-check.ts';

// The replay check after a restart of the trader: `bookFromS` is its last start. The recorded sessions are not in git, so
// this runs only where they are.
const DIR = new URL('../../../signal-engine/data/ticks/ar-sessions/', import.meta.url);
const FILE = new URL('2026-12-30_NSE_FO_54929_DIVISLAB.json.gz', DIR);
const PRESET = new URL('base-preset.json', DIR);

test('a restart after the close hides neither the booked trades nor the missing ones', { skip: !existsSync(FILE) || !existsSync(PRESET) }, () => {
  const data = JSON.parse(gunzipSync(readFileSync(FILE)).toString('utf8'));
  const cfg = resolveCfg(JSON.parse(readFileSync(PRESET, 'utf8')).cfg, true);
  const open = sessionOpen(data.day);
  const run = buildRun(data, cfg, open + 390 * 60 + 60);
  const trades = run.result.trades.filter((t) => t.confirmIndex >= run.firstToday);
  assert.ok(trades.length >= 2);
  const time = (i) => (i == null ? null : run.bars[i].time);
  const booked = trades.map((t) => ({
    key: `DIVISLAB:${time(t.confirmIndex)}:${t.dir}`, day: data.day, status: 'closed', entryTime: time(t.entryIndex), entry: t.entry, stop: t.stop, target: t.target,
    exitTime: t.exitAt ?? time(t.exitIndex), exit: t.exit, outcome: t.outcome, stopMoves: t.stopMoves.map((m) => ({ ...m, time: time(m.index) })),
  }));
  const check = (list, from) => checkSession(data, cfg, list, new Set(), from);
  const clean = { compared: trades.length, mismatches: [], missing: [], extra: [] };
  const evening = open + 12 * 3600;
  for (const from of [open - 600, evening]) assert.deepEqual(check(booked, from), clean);
  assert.deepEqual(check(booked.slice(1), evening).missing, [booked[0].key]);
  // a restart between the two trades: the first is compared if it was booked, and not asked for if it was not
  const between = time(trades[0].confirmIndex) + 600;
  assert.deepEqual(check(booked, between), clean);
  assert.deepEqual(check(booked.slice(1), between).missing, []);
});
