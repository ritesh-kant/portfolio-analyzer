#!/usr/bin/env node
/**
 * Gamma levels of Bitcoin, Ether and gold for days nobody recorded them, rebuilt from Delta's own history of open interest
 * and option prices (apps/web/lib/tv/delta-gamma.ts, the code the chart and the AWS recorder use) and kept in Mongo
 * (`ar_delta_gamma`), where the chart and the AR Strategy page read them. A recorded snapshot is never replaced: only
 * gaps are filled. A replay notices that its day has more snapshots and runs again.
 *
 *   pnpm gex:delta                                every day with ticks on this Mac or since the AWS recording began, that has none yet
 *   pnpm gex:delta --symbol XAUTUSD               one market
 *   pnpm gex:delta --from 2026-12-01 --to 2026-12-05   these days, also those that have some (fills their gaps)
 *   pnpm gex:delta --show                         what is there; reads and saves nothing else
 *
 * Gold options begin on Delta on 2026-07-24; before that there is nothing to rebuild.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { ArStore, closeMongo } from '../../apps/web/ar-trader/store.ts';
import { deltaApi } from '../../apps/web/lib/tv/delta-candles.ts';
import { deltaOption, deltaPast, filledIn, rebuildDeltaGamma } from '../../apps/web/lib/tv/delta-gamma.ts';
import { DELTA_MARKETS, deltaChartSymbol, deltaDay, deltaTrades, deltaWindow } from '../../apps/web/lib/tv/delta-market.ts';

const TICKS = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../apps/signal-engine/data/ticks');
/** The AWS recorder's first day. */
const RECORDED_SINCE = '2026-12-27';
/** Requests a second. Delta allows one address 6,666 in five minutes (20,000 units, 3 each); this leaves a third for the charts open here. */
const PACE = 14;

const { values: o } = parseArgs({ options: { symbol: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' }, show: { type: 'boolean', default: false } } });
const markets = DELTA_MARKETS.filter((m) => !o.symbol || m.symbol === o.symbol.toUpperCase());
if (!markets.length) throw new Error(`Not a market here: ${o.symbol}`);
for (const d of [o.from, o.to]) if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error(`Not a date: ${d}`);

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let [asked, turn, closed] = [0, 0, 0];
async function get(p) {
  for (let tries = 0; ; tries += 1) {
    turn = Math.max(turn + 1000 / PACE, Date.now());
    await wait(turn - Date.now());
    while (closed > Date.now()) await wait(closed - Date.now() + Math.random() * 20_000);
    asked += 1;
    try {
      return await deltaApi(p);
    } catch (e) {
      if (tries === 5) throw e;
      // over the limit (Delta counts again every five minutes), or a network error: everything waits a minute
      closed = Date.now() + 60_000;
    }
  }
}

const today = deltaDay(Date.now() / 1000);
const nextDay = (d) => new Date(Date.parse(d) + 86_400_000).toISOString().slice(0, 10);
function daysOf(m, have) {
  const days = new Set();
  if (o.from || o.to) for (let d = o.from ?? o.to; d <= (o.to ?? today); d = nextDay(d)) days.add(d);
  else {
    for (const d of fs.existsSync(TICKS) ? fs.readdirSync(TICKS) : []) if (/^\d{4}-\d{2}-\d{2}$/.test(d) && ['', '.gz'].some((z) => fs.existsSync(path.join(TICKS, d, `DELTA_${m.symbol}.jsonl${z}`)))) days.add(d);
    for (let d = RECORDED_SINCE; d <= today; d = nextDay(d)) days.add(d);
  }
  return [...days].filter((d) => d <= today && deltaTrades(m, d) && (o.from || o.to || d === today || !have.has(`${deltaChartSymbol(m)}:${d}`))).sort();
}

const store = await ArStore.open();
try {
  const have = await store.deltaGammaDays();
  for (const m of markets) {
    const symbol = deltaChartSymbol(m);
    const kept = [...have].filter(([id]) => id.startsWith(`${symbol}:`)).sort();
    console.log(`${m.name}: ${kept.length} days${kept.length ? `, ${kept[0][0].slice(-10)} to ${kept.at(-1)[0].slice(-10)}` : ''}`);
    if (o.show) continue;
    const days = daysOf(m, have);
    if (!days.length) continue;
    console.log(`  rebuilding ${days.length} days, ${days[0]} to ${days.at(-1)}`);
    // neighbouring days share most of their options: each is read once, and forgotten when it has expired
    const past = deltaPast(deltaWindow(days[0]).open, Math.min(deltaWindow(days.at(-1)).close, Date.now() / 1000), get);
    for (const day of days) {
      for (const name of past.series.keys()) if ((deltaOption(name.replace(/^(OI|MARK):/, ''), m)?.expiry ?? Infinity) <= deltaWindow(day).open) past.series.delete(name);
      const rebuilt = await rebuildDeltaGamma(m, day, past);
      // read just before saving: the recorder may have added to a running day meanwhile
      const recorded = rebuilt.length ? await store.deltaGammaOf(symbol, day) : [];
      const all = filledIn(recorded, rebuilt);
      if (all.length > recorded.length) await store.saveDeltaGamma(symbol, day, all);
      console.log(`  ${day}  ${rebuilt.length ? `${recorded.length ? `${recorded.length} → ` : ''}${all.length} snapshots` : 'no options yet'}   (${asked} requests)`);
    }
  }
} finally {
  await closeMongo();
}
