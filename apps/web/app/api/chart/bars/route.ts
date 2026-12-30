import { NextResponse } from 'next/server';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { cacheInterval, cacheSymbolDir, monthsBetween, parseCacheCsv, unionBars } from '../../../../lib/tv/bar-cache';
import { FUTURES_CACHE, readManifest } from '../../../../lib/tv/futures-cache.server';
import { backfillOpeningVolume, dropSpikeWicks, intervalSecs } from '../../../../lib/tv/clean-bars';
import { hasExtendedBars, sessionFor } from '../../../../lib/tv/sessions';
import { sessionDay, wallClock } from '../../../../lib/tv/timeframes';
import type { Bar, BarsResponse } from '../../../../lib/tv/types';
import { type DeltaResolution, deltaCandles, deltaDailyCandles, deltaSessionCandles } from '../../../../lib/tv/delta-candles';
import { NEW_YORK, type DeltaMarket, deltaBySymbol, deltaTradeSize } from '../../../../lib/tv/delta-market';
import { futureBySymbol, futureContracts } from '../../../../lib/broker/upstox-instruments';
import { contractBars } from '../../../../lib/tv/contract-candles';
import { expiredContract, expiredHistory } from '../../../../lib/tv/recorded-contracts.server';
import { mergeLiveMinutes, type LiveMinute } from '../../../../lib/tv/futures-live';

export const dynamic = 'force-dynamic';

const HOSTS = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'];
const INTERVALS = new Set([
  '1m',
  '2m',
  '5m',
  '15m',
  '30m',
  '60m',
  '90m',
  '1h',
  '1d',
  '5d',
  '1wk',
  '1mo',
]);
const RANGES = new Set([
  '1d',
  '5d',
  '7d',
  '1mo',
  '3mo',
  '6mo',
  '60d',
  '1y',
  '2y',
  '5y',
  '10y',
  'ytd',
  'max',
]);
const SYMBOL = /^[A-Za-z0-9.^=\-_&!]{1,24}$/;

interface YahooResult {
  meta: Record<string, unknown>;
  timestamp?: number[];
  indicators: { quote: Array<Record<string, Array<number | null>>> };
}

/** A date window (unix seconds) instead of a named range: Yahoo serves 1-minute bars ~4 weeks back, 7 days at a time. */
interface Window {
  from: number;
  to: number;
}
const MAX_WINDOW_SECS = 8 * 86400;

/**
 * Yahoo, shared: identical requests in flight at once share one call (two charts on the same symbol poll together),
 * and a window that ended over an hour ago is kept for 6 h (its candles are final). Live requests (a range, or a
 * window reaching the last hour) are never served from memory, so real-time updates are unchanged.
 */
const yahooCache = new Map<string, { at: number; result?: YahooResult; inflight?: Promise<YahooResult> }>();
const YAHOO_DONE_TTL = 6 * 3600_000;
async function fetchYahoo(
  symbol: string,
  interval: string,
  range: string,
  prepost: boolean,
  window?: Window,
): Promise<YahooResult> {
  const key = `${symbol}|${interval}|${window ? `${window.from}-${window.to}` : range}|${prepost}`;
  const done = !!window && window.to < Date.now() / 1000 - 3600;
  const hit = yahooCache.get(key);
  if (hit?.result && done && Date.now() - hit.at < YAHOO_DONE_TTL) return hit.result;
  if (hit?.inflight) return hit.inflight;
  const flight = fetchYahooNow(symbol, interval, range, prepost, window);
  yahooCache.set(key, { at: hit?.at ?? 0, result: hit?.result, inflight: flight });
  try {
    const result = await flight;
    if (done) {
      if (yahooCache.size > 500) yahooCache.delete(yahooCache.keys().next().value!);
      yahooCache.set(key, { at: Date.now(), result });
    } else yahooCache.delete(key);
    return result;
  } catch (e) {
    yahooCache.delete(key);
    throw e;
  }
}

async function fetchYahooNow(
  symbol: string,
  interval: string,
  range: string,
  prepost: boolean,
  window?: Window,
): Promise<YahooResult> {
  let lastError = 'upstream unavailable';
  const span = window ? `period1=${window.from}&period2=${window.to}` : `range=${range}`;
  for (const host of HOSTS) {
    const url = `https://${host}/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${interval}&${span}&includePrePost=${prepost}`;
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, cache: 'no-store' });
      const body = (await res.json()) as {
        chart: { result: YahooResult[] | null; error: { description?: string } | null };
      };
      const result = body.chart.result?.[0];
      if (result) return result;
      lastError = body.chart.error?.description ?? lastError;
      if (res.status === 404) break;
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
    }
  }
  throw new Error(lastError);
}

/** Daily bars covering the same span, used to backfill a missing opening-bar volume. Best effort: [] on failure. */
async function fetchDailyBars(symbol: string, range: string, window?: Window): Promise<Bar[]> {
  try {
    const r = await fetchYahoo(symbol, '1d', range, false, window);
    const q = r.indicators.quote[0] ?? {};
    const out: Bar[] = [];
    (r.timestamp ?? []).forEach((time, i) => {
      const v = q.volume?.[i];
      if (v) out.push({ time, open: 0, high: 0, low: 0, close: 0, volume: v });
    });
    return out;
  } catch {
    return [];
  }
}

/*
 * Local futures bar cache (`pnpm bt:nq` → research/backtests/.cache_yahoo_futures). Yahoo only keeps a sliding
 * window of intraday futures history (1m: 4 weeks, 5m/15m: ~70 days); the cache keeps everything it ever saw.
 * Local only: on Vercel the folder is absent and every request is plain Yahoo.
 */
interface CachedBars {
  bars: Bar[];
  meta?: Record<string, unknown>;
}

/** Parsed month files, kept until the file changes on disk (`pnpm bt:nq` rewrites them); live polls re-read none. */
const monthFiles = new Map<string, { stamp: string; bars: Bar[] }>();
async function readCachedMonth(file: string): Promise<Bar[]> {
  try {
    const st = await fs.stat(file);
    const stamp = `${st.mtimeMs}|${st.size}`;
    const hit = monthFiles.get(file);
    if (hit?.stamp === stamp) return hit.bars;
    const bars = parseCacheCsv(await fs.readFile(file, 'utf8'));
    monthFiles.set(file, { stamp, bars });
    return bars;
  } catch {
    return [];
  }
}

async function readFuturesCache(symbol: string, interval: string, from: number, to: number): Promise<CachedBars> {
  const dir = cacheSymbolDir(symbol);
  const iv = cacheInterval(interval);
  if (!dir || !iv) return { bars: [] };
  const base = path.join(FUTURES_CACHE, dir);
  const files = await Promise.all(monthsBetween(from, to).map((m) => readCachedMonth(path.join(base, iv, `${m}.csv`))));
  const bars = files.flat().filter((b) => b.time >= from && b.time <= to);
  if (!bars.length) return { bars };
  const manifest = (await readManifest(dir)) as { meta?: Record<string, unknown> } | null;
  return { bars, meta: manifest?.meta };
}

const UPSTOX = 'https://api.upstox.com';
/** Chart interval → Upstox [unit, n]. */
const UPSTOX_UNITS: Record<string, [string, number]> = {
  '1m': ['minutes', 1],
  '5m': ['minutes', 5],
  '15m': ['minutes', 15],
  '30m': ['minutes', 30],
  '60m': ['hours', 1],
  '1h': ['hours', 1],
  '1d': ['days', 1],
  '1wk': ['weeks', 1],
  '1mo': ['months', 1],
};
const RANGE_DAYS: Record<string, number> = {
  '1d': 1, '5d': 5, '7d': 7, '1mo': 31, '3mo': 92, '6mo': 183, '60d': 60, '1y': 366, '2y': 731, '5y': 1827, '10y': 3653, ytd: 366, max: 3653,
};
const istDay = (unix: number) => new Date((unix + 19_800) * 1000).toISOString().slice(0, 10);

/**
 * The previous and the forming 1-minute candle from Upstox's live quote. Needs `UPSTOX_ANALYTICS_TOKEN` (read-only);
 * without it, or on any error, none — the chart then shows the candle API's closed minutes only.
 */
const quoteCache = new Map<string, { at: number; minutes: LiveMinute[] }>();
let quoteBlockedUntil = 0;
async function liveMinutes(key: string): Promise<LiveMinute[]> {
  const token = process.env.UPSTOX_ANALYTICS_TOKEN;
  if (!token) return [];
  const hit = quoteCache.get(key);
  const now = Date.now();
  if (hit && (now - hit.at < 2000 || now < quoteBlockedUntil)) return hit.minutes;
  if (now < quoteBlockedUntil) return [];
  type Ohlc = { open: number; high: number; low: number; close: number; volume: number; ts: number };
  try {
    const res = await fetch(`${UPSTOX}/v3/market-quote/ohlc?instrument_key=${encodeURIComponent(key)}&interval=I1`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (res.status === 429) quoteBlockedUntil = Date.now() + (Number(res.headers.get('retry-after')) || 30) * 1000;
    if (!res.ok) return [];
    const body = (await res.json()) as {
      data?: Record<string, { instrument_token?: string; last_price?: number; prev_ohlc?: Ohlc; live_ohlc?: Ohlc }>;
    };
    const q = Object.values(body.data ?? {}).find((v) => v.instrument_token === key);
    if (!q) return [];
    const out: LiveMinute[] = [];
    for (const o of [q.prev_ohlc, q.live_ohlc]) {
      if (o && o.ts > 0) out.push({ time: Math.floor(o.ts / 1000), open: o.open, high: o.high, low: o.low, close: o.close, volume: o.volume });
    }
    // The forming candle's close is the last trade; make sure it is the very latest one the quote carries.
    const forming = out[out.length - 1];
    if (forming && q.last_price && q.last_price > 0 && q.live_ohlc) {
      forming.close = q.last_price;
      forming.high = Math.max(forming.high, q.last_price);
      forming.low = Math.min(forming.low, q.last_price);
    }
    quoteCache.set(key, { at: Date.now(), minutes: out });
    return out;
  } catch {
    return [];
  }
}

/**
 * Upstox's public candle API sits behind Cloudflare and bans an IP (HTTP 429 / error 1015, `retry-after` minutes)
 * that polls too hard — the chart polls every 3 s. So: identical requests inside `ttlMs` share one reply, concurrent
 * ones share one flight, and after a 429 nothing is sent until the cooldown ends (the last good reply is served).
 */
const upstoxCache = new Map<string, { at: number; body: unknown; inflight?: Promise<unknown> }>();
let upstoxBlockedUntil = 0;
async function upstoxJson<T>(path: string, ttlMs: number): Promise<T | null> {
  const hit = upstoxCache.get(path);
  const now = Date.now();
  if (hit?.body !== undefined && (now - hit.at < ttlMs || now < upstoxBlockedUntil)) return hit.body as T;
  if (hit?.inflight) return (await hit.inflight) as T | null;
  if (now < upstoxBlockedUntil) return null;
  const flight = (async () => {
    try {
      const res = await fetch(`${UPSTOX}${path}`, { headers: { Accept: 'application/json' }, cache: 'no-store' });
      if (res.status === 429) {
        const wait = Number(res.headers.get('retry-after')) || 60;
        upstoxBlockedUntil = Date.now() + wait * 1000;
        return hit?.body ?? null;
      }
      if (!res.ok) return hit?.body ?? null;
      const body = await res.json();
      if (upstoxCache.size > 3000) upstoxCache.delete(upstoxCache.keys().next().value!);
      upstoxCache.set(path, { at: Date.now(), body });
      return body;
    } catch {
      return hit?.body ?? null;
    } finally {
      const cur = upstoxCache.get(path);
      if (cur) delete cur.inflight;
    }
  })();
  upstoxCache.set(path, { at: hit?.at ?? 0, body: hit?.body, inflight: flight });
  return (await flight) as T | null;
}

/**
 * An expired NSE contract (`TCS26DECFUT.NFO`), which an old trade is opened on: Upstox no longer serves it, so its
 * candles are the ones the AR trader recorded. A range counts back from its last candle, not from today. Null when the
 * trader never recorded such a contract.
 */
async function expiredBars(symbol: string, interval: string, range: string, window?: Window) {
  const past = await expiredContract(symbol);
  if (!past) return null;
  const history = await expiredHistory(past);
  const endedAt = history?.minutes.at(-1)?.time;
  if (!history || !endedAt) return NextResponse.json({ error: `the recorded candles of ${symbol} could not be read` }, { status: 502 });
  const all = contractBars(history, interval);
  if (!all) return NextResponse.json({ error: `interval ${interval} not available for futures` }, { status: 400 });
  const to = window?.to ?? endedAt;
  const from = window?.from ?? endedAt - (RANGE_DAYS[range] ?? 7) * 86400;
  const bars = all.filter((b) => b.time >= from && b.time <= to);
  const { contract, market } = past;
  const name = (await futureContracts().catch(() => [])).find((f) => f.exchange === 'NSE' && f.underlying === market)?.name ?? market;
  const meta: BarsResponse['meta'] = {
    symbol,
    name: `${name} Futures · ${contract.expiry}`,
    currency: 'INR',
    exchange: 'NSE',
    timezone: 'Asia/Kolkata',
    instrumentType: 'FUTURE',
    prevClose: null,
    price: history.minutes.at(-1)!.close,
    lotSize: contract.lotSize || undefined,
    tickSize: contract.tickSize || undefined,
    endedAt,
  };
  return NextResponse.json({ interval, bars, meta } satisfies BarsResponse, { headers: { 'Cache-Control': 'no-store' } });
}

/** NSE futures (`NIFTY1!.NFO`, `NIFTY26NOVFUT.NFO`): Yahoo has none, so candles come from Upstox's public API. */
async function futuresBars(symbol: string, interval: string, range: string, window?: Window) {
  const fut = await futureBySymbol(symbol);
  if (!fut) return (await expiredBars(symbol, interval, range, window)) ?? NextResponse.json({ error: `no NSE future for ${symbol}` }, { status: 404 });
  const unit = UPSTOX_UNITS[interval];
  if (!unit) return NextResponse.json({ error: `interval ${interval} not available for futures` }, { status: 400 });
  const [u, n] = unit;
  const nowS = Math.floor(Date.now() / 1000);
  const to = window?.to ?? nowS;
  const from = window?.from ?? to - (RANGE_DAYS[range] ?? 7) * 86400;
  const enc = encodeURIComponent(fut.key);
  const paths: string[] = [];
  const today = istDay(nowS);
  // Upstox rejects a historical request longer than its per-interval cap ("Invalid date range"), which
  // left a 60-day 15m chart with only today's intraday candles. Ask in chunks under the cap instead.
  const chunkDays = u === 'minutes' && n <= 15 ? 28 : u === 'minutes' || u === 'hours' ? 88 : 3600;
  const histTo = Math.min(to, nowS - 86400);
  for (let end = histTo; istDay(from) < today && end >= from; end -= chunkDays * 86400) {
    const start = Math.max(from, end - (chunkDays - 1) * 86400);
    paths.push(`/v3/historical-candle/${enc}/${u}/${n}/${istDay(end)}/${istDay(start)}`);
  }
  const liveWanted = istDay(to) >= today && (u === 'minutes' || u === 'hours');
  if (liveWanted) paths.push(`/v3/historical-candle/intraday/${enc}/${u}/${n}`);
  type Raw = [string, number, number, number, number, number, number?][];
  // The candle API only has closed minutes (~15–20 s late), so the price was 20–80 s old. Fold in the live quote's
  // previous + forming minute; for 5m+ also ask which minute the candle API has published, so none counts twice.
  const live: LiveMinute[] = liveWanted ? await liveMinutes(fut.key) : [];
  // With the live quote covering the newest minutes, the closed-candle API only needs to be asked every ~25 s — it is
  // the public, IP-throttled one. Without the quote it is the only source of the tail, so it stays fresher (8 s).
  const intradayTtl = live.length ? 25_000 : 8000;
  const lastPublished: Promise<number | null> = !liveWanted
    ? Promise.resolve(null)
    : upstoxJson<{ data?: { candles?: Raw } }>(`/v3/historical-candle/intraday/${enc}/minutes/1`, intradayTtl).then((b) => {
        const t = b?.data?.candles?.[0]?.[0];
        return t ? Math.floor(Date.parse(t) / 1000) : null;
      });
  const byTime = new Map<number, Bar>();
  let ok = 0;
  const responses = await Promise.all(
    // historical chunks end yesterday or earlier: final candles, kept a day (only the intraday path is live)
    paths.map((path) => upstoxJson<{ data?: { candles?: Raw } }>(path, path.includes('/intraday/') ? intradayTtl : 86_400_000)),
  );
  for (const body of responses) {
    if (!body) continue;
    ok += 1;
    for (const [t, open, high, low, close, volume] of body.data?.candles ?? []) {
      const time = Math.floor(Date.parse(t) / 1000);
      if (Number.isFinite(time) && time >= from && time <= to) byTime.set(time, { time, open, high, low, close, volume });
    }
  }
  if (!ok) return NextResponse.json({ error: 'upstox unavailable' }, { status: 502 });
  let bars = [...byTime.values()].sort((a, b) => a.time - b.time);
  if (liveWanted) bars = mergeLiveMinutes(bars, live, await lastPublished, n * (u === 'hours' ? 3600 : 60));
  const last = bars[bars.length - 1];
  const meta: BarsResponse['meta'] = {
    symbol,
    name: `${fut.name} Futures · ${new Date(fut.expiry + 19_800_000).toISOString().slice(0, 10)}`,
    currency: 'INR',
    exchange: 'NSE',
    timezone: 'Asia/Kolkata',
    instrumentType: 'FUTURE',
    prevClose: null,
    price: last?.close ?? null,
    lotSize: fut.lotSize || undefined,
    tickSize: fut.tickSize || undefined,
  };
  return NextResponse.json({ interval, bars, meta } satisfies BarsResponse, { headers: { 'Cache-Control': 'no-store' } });
}

const DELTA_RESOLUTIONS: Record<string, DeltaResolution> = { '1m': '1m', '5m': '5m', '15m': '15m', '30m': '30m', '60m': '1h', '1h': '1h', '1d': '1d', '1wk': '1w' };

/** Bitcoin, Ether and gold on Delta Exchange (`BTCUSD.DELTA`): the candles the AR Strategy page replays (delta-market.ts). */
async function deltaBars(market: DeltaMarket, symbol: string, interval: string, range: string, window?: Window) {
  const resolution = DELTA_RESOLUTIONS[interval];
  if (!resolution) return NextResponse.json({ error: `interval ${interval} not available for Delta` }, { status: 400 });
  const to = window?.to ?? Math.floor(Date.now() / 1000);
  const from = window?.from ?? to - (RANGE_DAYS[range] ?? 7) * 86400;
  const bars = resolution === '1w' ? await deltaCandles(market.symbol, resolution, from, to)
    : await (resolution === '1d' ? deltaDailyCandles(market, from, to + 86400) : deltaSessionCandles(market, resolution, from, to));
  const last = bars[bars.length - 1];
  const meta: BarsResponse['meta'] = {
    symbol,
    name: `${market.name} perpetual future`,
    currency: 'USD',
    exchange: 'Delta Exchange',
    timezone: NEW_YORK,
    instrumentType: 'FUTURE',
    prevClose: null,
    price: last?.close ?? null,
    lotSize: last ? deltaTradeSize(market, last.close) : undefined,
    tickSize: market.tick,
  };
  return NextResponse.json({ interval, bars, meta } satisfies BarsResponse, { headers: { 'Cache-Control': 'no-store' } });
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const symbol = (searchParams.get('symbol') ?? '').trim();
  const interval = searchParams.get('interval') ?? '5m';
  const range = searchParams.get('range') ?? '5d';
  const prepost = searchParams.get('prepost') === '1';
  if (!SYMBOL.test(symbol)) return NextResponse.json({ error: 'bad symbol' }, { status: 400 });
  if (!INTERVALS.has(interval) || !RANGES.has(range)) {
    return NextResponse.json({ error: 'bad interval or range' }, { status: 400 });
  }
  let window: Window | undefined;
  if (searchParams.has('period1') || searchParams.has('period2')) {
    const from = Number(searchParams.get('period1'));
    const to = Number(searchParams.get('period2'));
    if (
      !Number.isInteger(from) ||
      !Number.isInteger(to) ||
      from <= 0 ||
      to <= from ||
      to - from > MAX_WINDOW_SECS
    ) {
      return NextResponse.json({ error: 'bad period' }, { status: 400 });
    }
    window = { from, to };
  }
  const delta = deltaBySymbol(symbol);
  if (delta) {
    try {
      return await deltaBars(delta, symbol, interval, range, window);
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : 'fetch failed' }, { status: 502 });
    }
  }
  if (/\.(NFO|MCX)$/i.test(symbol) || /1!$/.test(symbol)) {
    try {
      return await futuresBars(symbol, interval, range, window);
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : 'fetch failed' }, { status: 502 });
    }
  }
  // Yahoo futures (NQ=F …): bars saved by `pnpm bt:nq` + whatever Yahoo still serves, as one series.
  const nowS = Math.floor(Date.now() / 1000);
  const cached = /=F$/i.test(symbol)
    ? await readFuturesCache(symbol, interval, window?.from ?? nowS - (RANGE_DAYS[range] ?? 7) * 86400, window?.to ?? nowS)
    : { bars: [] as Bar[], meta: undefined };
  try {
    let result: YahooResult;
    try {
      result = await fetchYahoo(symbol, interval, range, prepost, window);
    } catch (e) {
      // Older than Yahoo's intraday limit (it answers 422): serve the cache alone when it has the window.
      if (!cached.bars.length) throw e;
      result = { meta: cached.meta ?? { symbol }, timestamp: [], indicators: { quote: [{}] } };
    }
    const quote = result.indicators.quote[0] ?? {};
    const live: Bar[] = [];
    (result.timestamp ?? []).forEach((time, i) => {
      const open = quote.open?.[i];
      const high = quote.high?.[i];
      const low = quote.low?.[i];
      const close = quote.close?.[i];
      if (open == null || high == null || low == null || close == null) return;
      live.push({ time, open, high, low, close, volume: quote.volume?.[i] ?? 0 });
    });
    const bars = unionBars(cached.bars, live);
    const m = result.meta;
    const meta: BarsResponse['meta'] = {
      symbol: String(m.symbol ?? symbol),
      name: String(m.longName ?? m.shortName ?? m.symbol ?? symbol),
      currency: String(m.currency ?? ''),
      exchange: String(m.fullExchangeName ?? m.exchangeName ?? ''),
      timezone: String(m.exchangeTimezoneName ?? 'UTC'),
      instrumentType: String(m.instrumentType ?? ''),
      prevClose: typeof m.chartPreviousClose === 'number' ? m.chartPreviousClose : null,
      price: typeof m.regularMarketPrice === 'number' ? m.regularMarketPrice : (bars[bars.length - 1]?.close ?? null),
    };
    // US stocks: stray quotes in the no-volume pre/post-market bars draw as wicks off the scale
    const def = hasExtendedBars({ ...meta, symbol }) ? sessionFor({ ...meta, symbol }) : null;
    // NSE: the 09:15 bar often has volume 0 (see backfillOpeningVolume)
    const secs = intervalSecs(interval);
    const isNse = /\.(NS|BO)$/.test(symbol) || meta.exchange.includes('NSE');
    const filled =
      isNse && secs && secs <= 3600 && bars.length > 0 && bars.some((b) => b.volume === 0)
        ? backfillOpeningVolume(bars, await fetchDailyBars(symbol, range, window), (t) =>
            sessionDay(t, meta.timezone),
          )
        : bars;
    const body: BarsResponse = {
      interval,
      bars: def
        ? dropSpikeWicks(bars, secs, (t) => {
            const minute = Math.floor((wallClock(t, meta.timezone) % 86400) / 60);
            return minute >= def.start && minute < def.end;
          })
        : filled,
      meta,
    };
    return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'fetch failed' },
      { status: 502 },
    );
  }
}
