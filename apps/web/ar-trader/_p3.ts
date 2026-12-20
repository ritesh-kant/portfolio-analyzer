import { tradeMoney } from '../lib/tv/ar-money.ts';
import { CLOSE_MIN, OPEN_MIN } from './calendar.ts';
import { buildRun, resolveCfg, sessionOpen } from './core.ts';
import { loadEnv } from './env.ts';
import { ArStore, closeMongo } from './store.ts';

loadEnv();
const store = await ArStore.open();
const p = (await store.listPresets()).find((x) => x.name.toLowerCase() === 'imb_fixedr_against4h')!;
const s0: any = p.settings;
const base: any = { ...resolveCfg(s0, true), continuation: s0.continuation ?? 'off' };
const docs = await store.sessions.find({ account: 'live' }, { projection: { day: 1, market: 1 } }).sort({ day: 1 }).toArray();
const modes: Record<string, any> = { v1: { flowRule: 'range' } };
for (const m of [0.5, 1, 2]) for (const sh of [0.25, 0.5]) {
  modes[`v2 close   m${m} s${sh}`] = { flowRule: 'range2', range2Move: m, range2Share: sh, range2Entry: 'entry' };
  modes[`v2 level   m${m} s${sh}`] = { flowRule: 'range2', range2Move: m, range2Share: sh, range2Entry: 'level' };
}
const rows: any[] = [];
const waits: Record<string, number> = {};
let n = 0;
for (const d of docs) {
  const s = await store.loadSession('live', (d as any).day, (d as any).market).catch(() => null);
  if (!s || !s.data.ticks?.length) continue;
  n++;
  const endS = sessionOpen(s.data.day) + (CLOSE_MIN - OPEN_MIN) * 60 + 60;
  const open = sessionOpen(s.data.day);
  for (const [mode, over] of Object.entries(modes)) {
    const run = buildRun(s.data, { ...base, ...over }, endS);
    for (const t of run.result.trades) {
      if (run.bars[t.confirmIndex]!.time < open) continue;
      const qty = s.data.contract.lotSize;
      const pnl = t.exit == null ? null : (t.dir === 'long' ? t.exit - t.entry : t.entry - t.exit) * qty;
      const m = tradeMoney({ dir: t.dir, qty, entry: t.entry, exit: t.exit, pnl, status: t.exit == null ? 'open' : 'closed' });
      rows.push({ mode, day: s.data.day, mkt: (d as any).market, time: new Date((run.bars[t.confirmIndex]!.time + 19800) * 1000).toISOString().slice(11, 16), dir: t.dir, r: t.r, out: t.outcome, gross: pnl, net: m?.net ?? null });
    }
    for (const k of run.result.skips) if (run.bars[k.index]!.time >= open && /never came/.test(k.reason)) waits[mode] = (waits[mode] ?? 0) + 1;
  }
}
console.log(JSON.stringify({ sessions: n, modes: Object.keys(modes), rows, neverCame: waits }));
await closeMongo();
