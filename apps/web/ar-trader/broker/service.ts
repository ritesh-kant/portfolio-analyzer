import type { Trader } from '../trader.ts';
import { LiveExecutor, type LiveMarket, type LiveQuote } from './executor.ts';
import { cfgHash } from './guards.ts';
import { KiteFutures } from './kite.ts';
import { SimBroker } from './sim.ts';
import { MongoLiveStore } from './store.ts';

/**
 * Runs the live executor beside the paper traders, on its own loop: a slow paper step (an option-chain read, a save)
 * must not delay a stop.
 *
 * Without AR_LIVE_ORDERS=true on the host this is SHADOW: the same executor, guards and records, against a simulated
 * broker fed with the live quotes. Real orders also need KITE_API_KEY, AR_BROKER_KEY and today's Zerodha login
 * (`pnpm ar:live login`), then mode 'live' and `arm` for the day.
 */

export interface LiveService {
  mode: 'shadow' | 'live';
  onQuote(key: string, q: LiveQuote): void;
  stop(): Promise<void>;
}

const STEP_MS = 500;
const TOKEN_MS = 10_000;

/** One paper trader as the executor sees it. Real orders follow one preset: the first live one (what `arm` approves). */
export function marketView(t: Trader, quote: LiveQuote | null): LiveMarket {
  return {
    market: t.market,
    contract: t.data.contract,
    cfgHash: cfgHash(t.cfg),
    trades: t.book.list(),
    others: t.slots.slice(1).flatMap((s) => s.book.list()),
    quote,
  };
}

export async function startLive(a: {
  day: string;
  traders: Trader[];
  log: (line: string) => void;
  /** Telegram; null = alerts only reach the log. */
  say: ((text: string) => void) | null;
  env?: NodeJS.ProcessEnv;
}): Promise<LiveService> {
  const env = a.env ?? process.env;
  const real = env.AR_LIVE_ORDERS === 'true';
  const mode = real ? 'live' : 'shadow';
  const log = (line: string) => a.log(`[${mode.toUpperCase()}] ${line}`);
  const alert = (text: string) => {
    if (real) a.say?.(`${text}`);
  };
  const store = await MongoLiveStore.open(mode);
  const sim = real ? null : new SimBroker();
  const apiKey = env.KITE_API_KEY ?? '';
  const secret = env.AR_BROKER_KEY ?? '';
  let exec: LiveExecutor | null = null;
  let token: string | null = null;
  let tokenAt = -Infinity;
  let waiting = '';
  const wrong = new Set<string>();
  const quotes = new Map<string, LiveQuote>();
  const say = (text: string) => {
    if (text === waiting) return;
    waiting = text;
    log(text);
    alert(text);
  };

  const begin = async (broker: KiteFutures | SimBroker) => {
    const e = new LiveExecutor({ mode, day: a.day, broker, store, log, alert });
    await e.init();
    exec = e;
  };

  /** Real mode: wait for the day's login, then check our contracts against Zerodha's own list. */
  const connect = async () => {
    if (!apiKey || !secret) return say('real orders are switched on here, but KITE_API_KEY / AR_BROKER_KEY are not set: nothing will be sent');
    const t = await store.token(secret);
    if (!t) return say('waiting for today’s Zerodha login (pnpm ar:live login): nothing will be sent before it');
    if (t === token) return;
    const kite = new KiteFutures({ apiKey, accessToken: t });
    const user = await kite.profile();
    const listed = await kite.futures();
    wrong.clear();
    for (const { data } of a.traders) {
      const c = data.contract;
      const symbol = c.symbol.replace(/\.NFO$/, '');
      const k = listed.get(symbol);
      if (k && k.lotSize === c.lotSize && Math.abs(k.tickSize - c.tickSize) < 1e-9 && k.expiry === c.expiry) continue;
      wrong.add(symbol);
      log(`${symbol} will not be traded: Zerodha lists ${k ? JSON.stringify(k) : 'no such contract'}, we have lot ${c.lotSize}, tick ${c.tickSize}, expiry ${c.expiry}`);
    }
    token = t;
    await begin(kite);
    say(`Zerodha connected (${user.slice(0, 2)}…)${wrong.size ? `, NOT tradable: ${[...wrong].join(', ')}` : ''}`);
  };

  if (sim) await begin(sim);
  let stopped = false;
  let statusAt = 0;
  const loop = (async () => {
    while (!stopped) {
      const now = Date.now();
      try {
        if (real && now - tokenAt >= TOKEN_MS) {
          tokenAt = now;
          await connect();
        }
        const e = exec as LiveExecutor | null;
        const views = a.traders.map((t) => marketView(t, quotes.get(t.data.contract.key) ?? null));
        const usable = views.filter((v) => !wrong.has(v.contract.symbol.replace(/\.NFO$/, '')));
        if (sim) sim.now = Math.max(sim.now, now);
        await e?.step(now, usable);
        if (now - statusAt >= 5000) {
          statusAt = now;
          const s = e?.dayState(new Map(views.map((v) => [v.market, v])));
          await store.writeStatus({ at: now, mode, block: e ? e.block : waiting || 'starting', trades: s?.trades ?? 0, open: s?.open ?? 0, net: s?.net ?? 0 });
        }
      } catch (err) {
        say(`live orders: ${err instanceof Error ? err.message : String(err)}`);
      }
      await new Promise((r) => setTimeout(r, STEP_MS));
    }
  })();
  log(real ? 'REAL ORDERS are possible in this process' : 'shadow only: no order leaves this process');

  return {
    mode,
    onQuote: (key, q) => {
      quotes.set(key, q);
      if (!sim) return;
      const t = a.traders.find((x) => x.data.contract.key === key);
      if (t) sim.quote(t.data.contract.symbol.replace(/\.NFO$/, ''), q);
    },
    stop: async () => {
      stopped = true;
      await loop;
      const open = (exec as LiveExecutor | null)?.active() ?? [];
      if (open.length) {
        const text = `the trader is stopping with ${open.map((t) => t.symbol).join(', ')} still open: the stop orders stay at the exchange, but nothing will move or close them until it runs again`;
        log(text);
        alert(text);
      }
      await store.release().catch(() => undefined);
    },
  };
}

