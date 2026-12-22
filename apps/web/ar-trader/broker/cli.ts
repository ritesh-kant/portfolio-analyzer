import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { controlCfg, ArStore, closeMongo } from '../store.ts';
import { istDay, resolveCfg } from '../core.ts';
import { loadEnv } from '../env.ts';
import { LiveExecutor } from './executor.ts';
import { cfgHash } from './guards.ts';
import { type LiveLimits, hhmm, limitErrors, loosened, minuteOf } from './limits.ts';
import { KiteFutures, kiteExchange, kiteLoginUrl } from './kite.ts';
import { MongoLiveStore } from './store.ts';
import { LIVE_MARKETS } from '../symbols.ts';

/**
 * `pnpm ar:live <command>`: the operator's side of real orders.
 *   status                      switch, limits, today's trades
 *   login                       Zerodha login for the day (you log in in the browser and paste the address back here)
 *   check                       login, funds, positions, orders: read-only
 *   limits [--markets A,B] [--max-loss-day N] …   (also on /ar-auto; a looser one needs a new `arm`)
 *   mode off|shadow|live
 *   arm                         allow entries TODAY, for the settings running now; clears kill and halt
 *   disarm                      no new entries; open positions stay managed
 *   kill [--why text]           close everything and open nothing
 */

const HELP = 'pnpm ar:live status | login | check | limits | mode off|shadow|live | arm | disarm | kill';
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    markets: { type: 'string' }, lots: { type: 'string' }, 'max-open': { type: 'string' }, 'max-trades-day': { type: 'string' },
    'max-loss-day': { type: 'string' }, 'max-losses-row': { type: 'string' }, 'max-risk-trade': { type: 'string' },
    'max-slip-r': { type: 'string' }, 'last-entry': { type: 'string' }, 'hard-flat': { type: 'string' }, 'stale-quote': { type: 'string' }, why: { type: 'string' },
  },
});
const need = (name: string) => {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set on this machine (.env)`);
  return v;
};
const ist = (ms: number) => new Date(ms + 19_800_000).toISOString().slice(0, 19).replace('T', ' ');

function showLimits(l: LiveLimits) {
  console.log(`  futures        ${l.markets.join(', ') || 'none (nothing can be traded)'}\n  size           ${l.lots} lot(s), ${l.maxOpen} position(s) at once, ${l.maxTradesDay} trades a day`);
  console.log(`  loss           ₹${l.maxRiskTrade} a trade, ₹${l.maxLossDay} a day, ${l.maxLossesRow} losses in a row\n  entry slippage ${l.maxSlipR}R at most\n  times          no entry from ${hhmm(l.lastEntry)}, everything closed at ${hhmm(l.hardFlat)}, quotes at most ${l.staleQuote} s old`);
}

async function kite(store: MongoLiveStore) {
  const accessToken = await store.token(need('AR_BROKER_KEY'));
  if (!accessToken) throw new Error('no Zerodha login today: run pnpm ar:live login');
  return new KiteFutures({ apiKey: need('KITE_API_KEY'), accessToken });
}

async function main() {
  loadEnv();
  const cmd = positionals[0];
  const store = await MongoLiveStore.open('live');
  const day = istDay(Date.now() / 1000);
  const c = await store.control();
  if (cmd === 'status') {
    console.log(`mode ${c.mode} · ${c.armed?.day === day ? `armed today for ${c.armed.preset ?? 'the chart’s settings'}` : 'NOT armed'}${c.kill ? ` · KILLED ${ist(c.kill.at)} (${c.kill.why})` : ''}${c.halt ? ` · HALTED (${c.halt.why})` : ''}`);
    showLimits(c.limits);
    for (const mode of ['live', 'shadow'] as const) {
      const s = await store.status(mode);
      if (s) console.log(`${mode}: last seen ${ist(s.at)} · ${s.block ?? 'ready to trade'} · ${s.trades} trade(s), ${s.open} open, ₹${Math.round(s.net)}`);
      for (const t of await store.load(mode, day)) console.log(`  ${t.state} ${t.symbol} ${t.dir} ${t.qty} ${t.entry ?? ''} → ${t.exit ?? ''} ${t.net == null ? '' : `₹${Math.round(t.net)}`} ${t.events.at(-1)?.text ?? ''}`);
    }
  } else if (cmd === 'login') {
    const [key, secret, seal] = [need('KITE_API_KEY'), need('KITE_API_SECRET'), need('AR_BROKER_KEY')];
    console.log(`1. Open this and log in to Zerodha:\n   ${kiteLoginUrl(key)}\n2. You land on your app's redirect address. Paste that whole address here.`);
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const line = (await rl.question('> ')).trim();
    rl.close();
    const code = /request_token=([A-Za-z0-9]+)/.exec(line)?.[1] ?? (/^[A-Za-z0-9]{16,64}$/.test(line) ? line : null);
    if (!code) throw new Error('no request_token in that address');
    await store.saveToken(await kiteExchange(key, secret, code), seal);
    console.log('Logged in for today. Next: pnpm ar:live check');
  } else if (cmd === 'check') {
    const k = await kite(store);
    await k.profile();
    const [orders, positions, listed] = await Promise.all([k.orders(), k.positions(), k.futures()]);
    console.log(`login works · ${orders.length} NFO order(s) today · ${positions.length} open MIS position(s) · ${listed.size} futures listed`);
    console.log('This only reads. Whether Zerodha accepts ORDERS from this machine (static IP) shows only with the first order.');
  } else if (cmd === 'limits') {
    const p: Record<string, unknown> = { ...c.limits };
    if (values.markets != null) p.markets = values.markets.split(',').map((x) => x.trim().toUpperCase()).filter(Boolean);
    const num = { lots: values.lots, maxOpen: values['max-open'], maxTradesDay: values['max-trades-day'], maxLossDay: values['max-loss-day'], maxLossesRow: values['max-losses-row'], maxRiskTrade: values['max-risk-trade'], maxSlipR: values['max-slip-r'], staleQuote: values['stale-quote'] };
    for (const [k, v] of Object.entries(num)) if (v != null) p[k] = Number(v);
    if (values['last-entry']) p.lastEntry = minuteOf(values['last-entry']);
    if (values['hard-flat']) p.hardFlat = minuteOf(values['hard-flat']);
    const bad = Object.entries(limitErrors(p, LIVE_MARKETS));
    if (bad.length) throw new Error(`nothing saved: ${bad.map(([k, why]) => `${k} ${why}`).join(' · ')}`);
    const next = p as unknown as LiveLimits;
    const looser = loosened(c.limits, next);
    showLimits((await store.setLimits(next))!.limits);
    if (looser.length && c.armed) console.log(`Looser than before (${looser.join(', ')}): arm again to allow new entries.`);
  } else if (cmd === 'mode') {
    const m = positionals[1];
    if (m !== 'off' && m !== 'shadow' && m !== 'live') throw new Error(HELP);
    await store.patch({ mode: m, armed: null });
    console.log(`mode ${m}; not armed`);
  } else if (cmd === 'arm') {
    if (c.mode === 'off') throw new Error('mode is off: pnpm ar:live mode shadow (or live) first');
    const pc = await (await ArStore.open()).readControl();
    const cfg = resolveCfg(controlCfg(pc), !!pc.live);
    await store.patch({ armed: { day, cfgHash: cfgHash(cfg), preset: pc.live?.name ?? null, at: Date.now() }, kill: null, halt: null });
    console.log(`ARMED for ${day} in ${c.mode.toUpperCase()} mode, for ${pc.live?.name ?? 'the chart’s settings'}. Changing the settings blocks new entries until you arm again.`);
    showLimits(c.limits);
    if (!pc.enabled) console.log('Note: the paper switch is off, so there will be no trades to follow.');
  } else if (cmd === 'disarm') {
    await store.patch({ armed: null });
    console.log('Disarmed: no new entries. Open positions are still managed.');
  } else if (cmd === 'kill') {
    await store.kill('command line', values.why ?? 'operator');
    console.log('KILL is set.');
    const open = async () => (await store.load('live', day)).filter((t) => t.state === 'active');
    for (let i = 0; i < 20 && (await open()).length; i++) await new Promise((r) => setTimeout(r, 1000));
    let left = await open();
    if (left.length) {
      // the trader is not running (its lease has run out by now): close them from here
      console.log('The trader did not close them; trying from here…');
      const x = new LiveExecutor({ mode: 'live', day, broker: await kite(store), store, log: console.log, alert: () => undefined });
      await x.init();
      for (let i = 0; i < 90 && x.active().length; i++) {
        await x.step(Date.now(), []);
        await new Promise((r) => setTimeout(r, 1000));
      }
      await store.release();
      left = x.active();
    }
    console.log(left.length ? `STILL OPEN: ${left.map((t) => t.symbol).join(', ')}. Close them in the Kite app NOW.` : 'No bot position is open.');
    if (left.length) process.exitCode = 1;
  } else console.log(HELP);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  })
  .finally(closeMongo);
