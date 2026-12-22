import { existsSync, readFileSync } from 'node:fs';
import type { RawTick } from '../lib/tv/bigtrades.ts';
import { type GammaSnap, parseSnapshots, snapFromResponse, snapshotFileName } from '../lib/tv/gamma-history.ts';
import { nseLevels } from '../lib/tv/gex-nse.ts';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { futureBySymbol, instrumentKey } from '../lib/broker/upstox-instruments.ts';
import { CLOSE_MIN, OPEN_MIN, QUIET_FROM_MIN, isNseTradingDay, previousTradingDay } from './calendar.ts';
import { livePresets } from '../lib/tv/ar-presets.ts';
import { type Contract, istDay, istMinute, marketOf, sessionOpen } from './core.ts';
import { marketDataToken, loadEnv, REPO_ROOT } from './env.ts';
import { type LiveService, startLive } from './broker/service.ts';
import { UpstoxFeed } from './feed.ts';
import { type History, candles, loadHistory, upstoxPublic } from './history.ts';
import { LIVE_SYMBOLS } from './symbols.ts';
import { type PushNotifier, PushStore, pushNotifier } from './push.ts';
import { dayAlert, startedAlert } from './push-text.ts';
import { recordedFeed, synthesizeFeed, ticksFeed } from './replay-feed.ts';
import { s3FromEnv, sweepFromEnv } from './archive.ts';
import { stockRecorderFromEnv } from './stock-recorder.ts';
import { ArStore, closeMongo } from './store.ts';
import { daySummary, telegramFromEnv, telegramNotifier } from './telegram.ts';
import { Trader } from './trader.ts';

/**
 * The AR auto paper trader for NSE futures (front month): NIFTY, BANKNIFTY and five large stock futures by default
 * (`--symbols`), one book per future, all on ONE Upstox feed connection (Upstox allows two; the Mac recorder has the
 * other). The switch and the AR settings on the chart apply to every future.
 *
 *   live (default)   the whole NSE F&O session; exits after 15:45 IST (or on a holiday)
 *   --replay DAY     a past session of the CURRENT front-month contract, replayed through the same code on a virtual
 *                    clock, from that day's 1-minute candles (4 price updates per minute, no ticks: every footprint is
 *                    the 1-minute estimate, as the chart shows a day nobody recorded), or, with --ticks FILE, a
 *                    tick-recorder JSONL of the same contract and day (--synthetic-ticks: the old plumbing test with
 *                    made-up ticks; --footprint estimates: let those 1-minute estimates confirm, as before the
 *                    2026-11-30 ticks-only rule, for exploration; refused live). --recorded: the ticks recorded that
 *                    day, from the live trader's session in Mongo, else the Mac recorder's file; exits 4 without
 *                    replaying (clearing the day's replay trades: ticks-only could confirm none) when there are none. One future per replay (`--symbol`, default NIFTY1!.NFO). Writes to the 'replay'
 *                    account, never the live one.
 *
 *   node --experimental-strip-types --no-warnings ar-trader/main.ts [--replay 2026-11-26 [--speed 120]] [--no-mongo]
 *
 * Exit codes: 0 done / holiday, 2 setup failed (Mongo, contract, history), 3 Upstox refused the token, 4 `--recorded`
 * and no ticks were recorded that day.
 */

const { values: args } = parseArgs({
  options: {
    replay: { type: 'string' },
    speed: { type: 'string', default: '0' },
    ticks: { type: 'string' },
    account: { type: 'string' },
    'no-mongo': { type: 'boolean', default: false },
    'local-dir': { type: 'string' },
    'any-day': { type: 'boolean', default: false },
    until: { type: 'string' },
    'eval-ms': { type: 'string' },
    symbol: { type: 'string', default: 'NIFTY1!.NFO' },
    symbols: { type: 'string' },
    'pause-at': { type: 'string' },
    'synthetic-ticks': { type: 'boolean', default: false },
    footprint: { type: 'string' },
    recorded: { type: 'boolean', default: false },
    'pause-secs': { type: 'string', default: '120' },
  },
});

const GAMMA_DAYS = 45;

/** The Mac recorder's snapshots (`pnpm bt:gex:nifty`, research/backtests/gamma_snapshots/), for replays. */
function localGamma(symbol: string): GammaSnap[] {
  const name = snapshotFileName(symbol);
  const file = name ? path.join(REPO_ROOT, 'research/backtests/gamma_snapshots', name) : null;
  return file && existsSync(file) ? parseSnapshots(readFileSync(file, 'utf8')) : [];
}

const log = (line: string) => console.log(`${new Date().toISOString().slice(11, 19)}Z ${line}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function toContract(f: { symbol: string; key: string; expiry: number; lotSize: number; tickSize: number }): Contract {
  return { symbol: f.symbol, key: f.key, expiry: istDay(f.expiry / 1000), lotSize: f.lotSize, tickSize: f.tickSize };
}

async function main(): Promise<number> {
  loadEnv();
  const replayDay = args.replay ?? null;
  const account = args.account ?? (replayDay ? 'replay' : 'live');
  // a gzipped copy of each session next to the Mongo one (git-ignored folder); AR_LOCAL_DIR=off disables it
  const dirOpt = args['local-dir'] ?? process.env.AR_LOCAL_DIR ?? path.join(REPO_ROOT, 'apps/signal-engine/data/ticks/ar-trader');
  const localDir = dirOpt === 'off' ? null : dirOpt;
  let store: ArStore | null = null;
  if (!args['no-mongo']) {
    try {
      store = await ArStore.open();
    } catch (e) {
      log(`Mongo unavailable: ${e instanceof Error ? e.message : String(e)} (use --no-mongo to run without it)`);
      return 2;
    }
  }
  // alerts on the phone app, for the real paper account only (as Telegram); needs Mongo, where the phones are kept
  const push = store && !replayDay && account === 'live' ? pushNotifier(await PushStore.open(), log) : null;
  try {
    return replayDay ? await replay(replayDay, account, store, localDir) : await live(account, store, localDir, push);
  } catch (e) {
    await push?.problem('Auto stopped', e instanceof Error ? e.message : String(e), istDay(Date.now() / 1000));
    throw e;
  } finally {
    await closeMongo();
  }
}

async function resolveContract(symbol = args.symbol!): Promise<Contract | null> {
  const f = await futureBySymbol(symbol);
  return f ? toContract(f) : null;
}

// ── live ───────────────────────────────────────────────────────────────────

async function live(account: string, store: ArStore | null, localDir: string | null, push: PushNotifier | null): Promise<number> {
  const nowMs = Date.now();
  const day = istDay(nowMs / 1000);
  // the process's own heartbeat ('<account>'), before any future has started (holiday, no token, setup failed)
  const minimalHb = async (status: 'holiday' | 'error', detail: string) => {
    if (!store) return;
    await store
      .writeHeartbeat({
        _id: account, mode: 'live', status, detail, at: Date.now(), clockMs: Date.now(), startedAt: nowMs, pid: process.pid,
        contract: null, feed: '—', feedConnects: 0, lastTickMs: null, lastPrice: null, ticks: 0, checklist: null,
        checklistFor: null, enabled: false, openTrades: 0, working: 0, cfg: null, step: null, tickCandles: 0, notes: [],
      })
      .catch(() => undefined);
    if (status === 'error') await push?.problem('Auto could not start', detail, day);
  };
  if (!isNseTradingDay(day) && !args['any-day']) {
    log(`${day} is not an NSE trading day: exiting`);
    await minimalHb('holiday', `${day} is not an NSE trading day`);
    return 0;
  }
  const token = marketDataToken();
  if (!token) {
    log('no UPSTOX_ANALYTICS_TOKEN / UPSTOX_ACCESS_TOKEN: exiting');
    await minimalHb('error', 'no Upstox market-data token configured');
    return 3;
  }
  // Telegram alerts on the real paper account only (a smoke test or a second account stays quiet)
  const tg = account === 'live' ? telegramFromEnv() : null;
  const notifier = tg ? telegramNotifier(tg, log) : null;
  log(tg ? 'telegram alerts on' : account === 'live' ? 'telegram alerts off: no TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID' : `telegram alerts off for account ${account}`);
  const symbols = (args.symbols ?? (args.symbol !== 'NIFTY1!.NFO' ? args.symbol! : LIVE_SYMBOLS.join(',')))
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  const traders = new Map<string, Trader>();
  for (const symbol of symbols) {
    const contract = await resolveContract(symbol);
    if (!contract) {
      log(`no NSE future for ${symbol}: skipped`);
      continue;
    }
    const market = marketOf(contract.symbol);
    const tlog = (line: string) => log(`[${market}] ${line}`);
    let history: History;
    try {
      history = await loadHistory(contract.key, Math.floor(nowMs / 1000));
    } catch (e) {
      tlog(`history failed: ${String(e)}: skipped`);
      continue;
    }
    // a restart during the session continues the minutes and ticks recorded before it
    const resumed = store ? await store.loadSession(account, day, market).catch(() => null) : null;
    const trader = new Trader({
      account,
      mode: 'live',
      store,
      localDir,
      log: tlog,
      evalEveryMs: Number(args['eval-ms'] ?? 1500),
      settleMs: 3000,
      heartbeatEveryMs: 4000,
      saveEveryMs: 60_000,
      tickSource: 'feed',
      backfillMinutes: (key) => candles(key, 'minutes', 1, sessionOpen(day), Math.floor(Date.now() / 1000), 1, upstoxPublic),
      // the chart's Gamma Levels code (every expiry within 45 days, its default), as `pnpm bt:gex:nifty` records
      gammaSnapshot: async () => snapFromResponse(await nseLevels(symbol, GAMMA_DAYS, 'dealer_long_calls', token), GAMMA_DAYS, symbol),
      gammaEveryMs: 15 * 60_000,
      notify: (c) => {
        void notifier?.(c);
        void push?.(c);
      },
    });
    const recentGamma = store ? await store.gammaSince(symbol, Math.floor(nowMs / 1000) - 4 * 86_400).catch(() => []) : [];
    // yesterday's ticks (the last session recorded in the past week), for the value area from ticks
    let priorTicks: RawTick[] | undefined;
    if (store) {
      for (let back = 1; back <= 7 && !priorTicks?.length; back += 1) {
        const earlier = await store.loadSession(account, istDay(sessionOpen(day) - back * 86_400), market).catch(() => null);
        if (earlier?.data.ticks.length) priorTicks = earlier.data.ticks;
      }
    }
    await trader.init({ contract, history, day, nowMs, resume: resumed?.data ?? null, gamma: recentGamma, priorTicks });
    if (resumed) tlog(`resumed today's session: ${resumed.data.minutes.length} minutes, ${resumed.data.ticks.length} ticks`);
    traders.set(contract.key, trader);
  }
  if (!traders.size) {
    log(`none of ${symbols.join(', ')} could start`);
    await minimalHb('error', `none of ${symbols.length} futures could start (contract or history)`);
    return 2;
  }
  const all = [...traders.values()];
  log(`trading ${all.map((t) => t.market).join(', ')} on one feed connection`);

  // NSE cash stocks recorded on the same connection (stock-recorder.ts): ticks only, never traded, never throws
  const stocks = await stockRecorderFromEnv(day, log, { resolve: instrumentKey, s3: s3FromEnv });
  // real (or shadow) orders that follow the paper account (broker/): off until switched on and armed for the day
  let broker: LiveService | null = null;
  if (account === 'live' && store) {
    try {
      broker = await startLive({ day, traders: all, log, say: (text) => {
        void notifier?.say(`💰 <b>LIVE</b> ${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}`);
        void push?.send({ kind: 'always', title: 'Real orders', body: text.slice(0, 300), ttl: 3600 });
      } });
    } catch (e) {
      log(`live orders could not start (paper goes on): ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const feed = new UpstoxFeed(token, [...traders.keys(), ...(stocks?.keys ?? [])], {
    onMarket: (key, m, recv) => {
      const t = traders.get(key);
      if (t) {
        t.onMarket(m, recv);
        const [l, q] = [m.ltpc, m.quotes[0]];
        if (l && l.ltp > 0 && l.ltt > 0) broker?.onQuote(key, { t: recv, traded: l.ltt, ltp: l.ltp, bid: q && q.bidP > 0 ? q.bidP : null, ask: q && q.askP > 0 ? q.askP : null });
      } else stocks?.onMarket(key, m, recv);
    },
    onStatus: (st, detail) => {
      log(`feed ${st}${detail ? `: ${detail}` : ''}`);
      for (const t of all) t.setFeed(detail ? `${st} (${detail})` : st, feed.connects);
    },
    onSegments: (seg) => {
      for (const t of all) t.segments = seg;
      log(`segments: NSE_FO ${seg.NSE_FO ?? '?'}`);
    },
  });
  feed.start();
  const started = store ? await store.readControl().catch(() => null) : null;
  const names = started ? livePresets(started, 'futures').map((l) => l.name.replace(/&/g, '&amp;').replace(/</g, '&lt;')) : [];
  const startedWith = names.length ? `preset${names.length === 1 ? '' : 's'} ${names.join(', ')}` : started?.lives ? 'no preset live, so no trades' : 'the chart’s';
  void notifier?.say(
    `🤖 <b>AR auto trader started</b> · ${all.length} futures${stocks ? ` · ${stocks.keys.length} stocks recording` : ''} · paper, ${all[0]!.enabled() ? 'auto ON' : 'auto OFF'}` +
      ` · settings: ${startedWith}`,
  );
  // not the deploy's smoke run after the close
  if (istMinute(Date.now() / 1000) < CLOSE_MIN) void push?.send(startedAlert(all.length, all[0]!.enabled()));

  const until = args.until ? Number(args.until.slice(0, 2)) * 60 + Number(args.until.slice(3, 5)) : CLOSE_MIN + 1;
  let stop: { code: number; status: 'stopped' | 'holiday' | 'error'; detail: string } | null = null;
  const onSignal = () => {
    stop = { code: 0, status: 'stopped', detail: 'stopped by a signal' };
  };
  process.on('SIGTERM', onSignal);
  process.on('SIGINT', onSignal);
  while (!stop) {
    const now = Date.now();
    // every future steps on its own: one slow step (a gamma read, a save) does not hold up the others
    await Promise.all(all.map((t) => t.step(now)));
    stocks?.step(now);
    const minute = istMinute(now / 1000);
    const anyTick = all.some((t) => t.lastTickMs != null);
    if (feed.status === 'auth-failed') stop = { code: 3, status: 'error', detail: 'Upstox refused the market-data token: it needs refreshing' };
    else if (minute >= until) stop = { code: 0, status: 'stopped', detail: 'session over' };
    else if (minute >= OPEN_MIN + 10 && minute < CLOSE_MIN && !anyTick && !args['any-day']) {
      // NSE holidays the list misses: nothing printed by 09:25 and the feed says the F&O segment is not open
      const seg = all[0]!.segments.NSE_FO ?? '';
      if (seg !== 'NORMAL_OPEN') stop = { code: 0, status: 'holiday', detail: `no trade by 09:25 and NSE_FO is ${seg || 'unknown'}: market closed today` };
    }
    if (!stop && minute >= OPEN_MIN && minute < QUIET_FROM_MIN && feed.status === 'open' && feed.lastMessageMs && now - feed.lastMessageMs > 60_000) {
      feed.reconnect('no message for 60 s');
    }
    await sleep(500);
  }
  const s = stop as { code: number; status: 'stopped' | 'holiday' | 'error'; detail: string };
  log(`stopping: ${s.detail}`);
  await broker?.stop();
  feed.stop();
  await Promise.all(all.map((t) => t.finish(Date.now(), s.status, s.detail)));
  // the stocks' last ticks to S3, also after a signal (ECS waits 30 s; a few MB take a second or two)
  await stocks?.finish();
  // copy the sessions to S3 and trim old ones in Mongo (archive.ts); not after a signal: ECS kills the task 30 s later
  if (store && s.status === 'stopped' && s.detail === 'session over') await sweepFromEnv(store.sessions, day, log);
  if (s.status === 'error') await push?.problem('Auto stopped', s.detail, day);
  // the session's result, once (not on a holiday, a token failure or a stop by a signal mid-session)
  if (push && store && s.status === 'stopped' && s.detail === 'session over') {
    try {
      // a second run on the same day (a deploy's smoke run) does not repeat it
      if (await (await PushStore.open()).once(`day:${day}`)) await push.send(dayAlert(await store.tradesOf(account, { day })));
    } catch (e) {
      log(`push: day result failed: ${(e as Error).name}`);
    }
  }
  if (notifier && store && s.status === 'stopped' && s.detail === 'session over') {
    try {
      await notifier.say(daySummary(await store.tradesOf(account, { day }), day, account));
    } catch (e) {
      log(`day summary failed: ${String(e).split(tg!.token).join('<token>')}`);
    }
  }
  return s.code;
}

// ── replay ─────────────────────────────────────────────────────────────────

async function replay(day: string, account: string, store: ArStore | null, localDir: string | null): Promise<number> {
  if (account === 'live') {
    log('a replay may not write to the live account');
    return 2;
  }
  const contract = await resolveContract();
  if (!contract) {
    log(`no NSE future for ${args.symbol}`);
    return 2;
  }
  // --recorded: that day's recorded ticks, looked up before the history so a day without any is skipped quickly
  let recorded: RawTick[] | null = null;
  if (args.recorded) {
    const fromLive = store ? await store.loadSession('live', day, marketOf(contract.symbol)).catch(() => null) : null;
    if (fromLive?.data.contract.key === contract.key && fromLive.data.ticks.length) recorded = fromLive.data.ticks;
    else {
      const file = path.join(REPO_ROOT, 'apps/signal-engine/data/ticks', day, `${contract.key.replace('|', '_')}.jsonl`);
      if (existsSync(file)) args.ticks = file;
    }
    if (!recorded && !args.ticks) {
      if (store) await store.trades.deleteMany({ account, day, market: marketOf(contract.symbol) });
      log(`no recorded ticks for ${contract.symbol} on ${day}: not replayed (ticks-only could confirm no trade); its replay trades cleared`);
      return 4;
    }
  }
  const nowS = Math.floor(Date.now() / 1000);
  const history = await loadHistory(contract.key, nowS);
  const open = sessionOpen(day);
  const minutes = history.bars1.filter((b) => b.time >= open && istDay(b.time) === day);
  if (!minutes.length) {
    log(`${contract.symbol} has no 1-minute candles on ${day} (try ${previousTradingDay(istDay(nowS))})`);
    return 2;
  }
  if (args.ticks && !existsSync(args.ticks)) {
    log(`no such tick file: ${args.ticks}`);
    return 2;
  }
  // the replay's own history must not contain the day itself
  const before: History = {
    bars5: history.bars5.filter((b) => b.time < open),
    bars1: history.bars1.filter((b) => b.time < open),
    daily: history.daily.filter((b) => istDay(b.time) < day),
    from5: open - 60 * 86400,
  };
  const market = marketOf(contract.symbol);
  if (store) {
    await store.trades.deleteMany({ account, day, market });
    await store.sessions.deleteOne({ _id: `${account}:${market}:${day}` });
  }
  const events = recorded
    ? ticksFeed(recorded, minutes, day)
    : args.ticks
      ? recordedFeed(args.ticks, minutes, day)
      : synthesizeFeed(minutes, { ticks: args['synthetic-ticks'] });
  const speed = Number(args.speed ?? 0);
  const startMs = open * 1000 - 5 * 60_000;
  const endMs = (open + (CLOSE_MIN - OPEN_MIN) * 60) * 1000 + 60_000;
  const trader = new Trader({
    account,
    mode: 'replay',
    store,
    localDir,
    log,
    evalEveryMs: Number(args['eval-ms'] ?? 15_000),
    settleMs: 3000,
    heartbeatEveryMs: speed > 0 ? 2000 : 1000,
    saveEveryMs: 30_000,
    tickSource: recorded || args.ticks ? 'recorded' : args['synthetic-ticks'] ? 'synthetic' : 'none',
    footprint: args.footprint === 'estimates' ? 'estimates' : undefined,
  });
  // gamma as it was known then: the Mac recorder's snapshots plus any the service stored (as-of each candle, no look-ahead)
  const stored = store ? await store.gammaSince(args.symbol!, open - 4 * 86_400).catch(() => []) : [];
  const gamma = [...localGamma(args.symbol!), ...stored].filter((g) => g.asOf >= open - 4 * 86_400 && g.asOf < open + 86_400);
  await trader.init({ contract, history: before, day, nowMs: startMs, gamma });
  // the chart's switch and settings as they are now (ar_auto_control), kept for the whole replay
  const used = `auto switch ${trader.enabled() ? 'on' : 'OFF (nothing will be booked)'} · gamma ${trader.cfg.gamma} · low volume ${trader.cfg.minVolume ? `${trader.cfg.minVolume}×` : 'off'}`;
  log(`settings from the chart: ${used}`);
  trader.notes.add(`replay settings from the chart: ${used}`);
  trader.setFeed(`replay ${recorded || args.ticks ? 'recorded ticks' : 'synthetic ticks'}${speed > 0 ? ` · ${speed}×` : ''}`, 0);
  trader.notes.add(
    recorded || args.ticks
      ? `replay of ${day} from recorded ticks (${recorded ? 'the live trader\'s session' : 'the recorder\'s file'})`
      : args['synthetic-ticks']
        ? `replay of ${day}: ticks SYNTHESIZED from 1-minute candles (4 per minute), so the footprints are not real order flow`
        : `replay of ${day}: no ticks, footprints estimated from 1-minute candles (as the chart shows that day)`,
  );
  if (args.footprint === 'estimates') {
    const why = 'footprint: 1-minute estimates may confirm (exploration; the live trader confirms on recorded ticks only)';
    log(why);
    trader.notes.add(why);
  }
  log(`replaying ${day}: ${minutes.length} minutes, ${events.length} feed updates${speed > 0 ? ` at ${speed}×` : ' as fast as possible'}`);
  const real0 = Date.now();
  let e = 0;
  // --pause-at HH:MM: hold the virtual clock there for --pause-secs (heartbeats continue) to look at the chart
  const pauseAt = args['pause-at'] ? (open + (Number(args['pause-at'].slice(0, 2)) * 60 + Number(args['pause-at'].slice(3, 5)) - OPEN_MIN) * 60) * 1000 : null;
  let paused = 0;
  for (let t = startMs; t <= endMs; t += 500) {
    if (pauseAt != null && t === pauseAt) {
      log(`paused at ${args['pause-at']} for ${args['pause-secs']} s`);
      const p0 = Date.now();
      const until = p0 + Number(args['pause-secs']) * 1000;
      while (Date.now() < until) {
        await trader.step(t);
        await sleep(1000);
      }
      paused += Date.now() - p0;
    }
    while (e < events.length && events[e]!.at <= t) {
      trader.onMarket(events[e]!.m, events[e]!.at);
      e += 1;
    }
    await trader.step(t);
    if (speed > 0) {
      const ahead = (t - startMs) / speed - (Date.now() - real0 - paused);
      if (ahead > 5) await sleep(ahead);
    }
  }
  await trader.finish(endMs, 'stopped', `replay of ${day} finished`);
  const trades = trader.trades();
  log(`done in ${((Date.now() - real0) / 1000).toFixed(1)} s: ${trades.length} trade(s) booked, ${trader.declined.length} declined`);
  for (const t of trades) {
    log(`  ${t.dir} ${t.key} ${t.status} entry ${t.entry?.toFixed(2) ?? '—'} stop ${t.stop.toFixed(2)} target ${t.target.toFixed(2)} exit ${t.exit?.toFixed(2) ?? '—'} ${t.outcome ?? ''} ₹${t.pnl?.toFixed(0) ?? '—'}`);
  }
  return 0;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
