import { fnoStocks } from '../broker/upstox-instruments.ts';
import { mapPool, quoteBatch } from '../screener/yahoo.ts';
import { isNseMarketOpen } from '../market-hours.ts';
import type { Bar } from '../tv/types.ts';
import {
  avgDailyMovePct,
  overview,
  rank,
  topMovers,
  type Overview,
  type RankedStock,
  type StockQuote,
} from './board.ts';
import { FNO_SECTOR } from './fno-sectors.ts';
import { cardLevels, volumeProfile, vwapSeries } from './order-blocks.ts';

/**
 * Builds the /board response. Server only. Sources: the F&O list from the Upstox instrument master (daily), prices
 * for all ~220 stocks from Yahoo's batch quote (3 calls), each stock's normal daily move from Yahoo daily closes
 * (cached for the IST day), and 5-minute candles for the carded stocks from Upstox's public candle API (no token).
 * The whole response is cached for CACHE_MS so many open tabs cost one refresh.
 */
export const CARDS_PER_SIDE = 8;
const CACHE_MS = 45_000;
const PROFILE_BINS = 12;
const UPSTOX = 'https://api.upstox.com';

export interface CardData {
  symbol: string;
  sector: string;
  side: 'long' | 'short';
  price: number;
  changePct: number;
  strength: number;
  avgMovePct: number;
  /** IST date of the bars, YYYY-MM-DD. */
  day: string;
  closes: number[];
  vwap: number[];
  zone: { from: number; low: number; high: number; tested: boolean } | null;
  stop: number | null;
  t1: number | null;
  t2: number | null;
  /** Volume by price over [lo, hi], PROFILE_BINS bins, bottom first. */
  profile: { lo: number; hi: number; bins: number[] };
}

export interface BoardResponse {
  asOf: number;
  marketOpen: boolean;
  overview: Overview;
  /** Every stock, for the dot strip: [symbol, % change]. */
  dots: [string, number][];
  long: CardData[];
  short: CardData[];
  notes: string[];
}

let cache: { at: number; body: BoardResponse } | null = null;
let building: Promise<BoardResponse> | null = null;

export async function board(): Promise<BoardResponse> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.body;
  building ??= build()
    .then((body) => {
      cache = { at: Date.now(), body };
      return body;
    })
    .finally(() => {
      building = null;
    });
  return building;
}

const istDay = (unix: number) => new Date((unix + 19_800) * 1000).toISOString().slice(0, 10);
const yahooSymbol = (s: string) => `${s}.NS`;

async function build(): Promise<BoardResponse> {
  const notes: string[] = [];
  const universe = await fnoStocks();
  const symbols = universe.map((u) => u.symbol);

  const chunks: string[][] = [];
  for (let i = 0; i < symbols.length; i += 100) chunks.push(symbols.slice(i, i + 100));
  const raw = (await Promise.all(chunks.map((c) => quoteBatch(c.map(yahooSymbol))))).flat();
  const quotes: StockQuote[] = [];
  for (const q of raw) {
    const symbol = q.symbol.replace(/\.NS$/, '');
    if (
      q.regularMarketPrice == null ||
      q.regularMarketPreviousClose == null ||
      q.regularMarketChangePercent == null
    )
      continue;
    quotes.push({
      symbol,
      price: q.regularMarketPrice,
      prevClose: q.regularMarketPreviousClose,
      open: q.regularMarketOpen ?? null,
      dayHigh: q.regularMarketDayHigh ?? null,
      dayLow: q.regularMarketDayLow ?? null,
      changePct: q.regularMarketChangePercent,
      time: q.regularMarketTime ?? 0,
    });
  }
  if (quotes.length < symbols.length)
    notes.push(`No price for ${symbols.length - quotes.length} of ${symbols.length} F&O stocks.`);

  const avg = await averageMoves(quotes.map((q) => q.symbol));
  const ranked = rank(quotes, avg, (s) => FNO_SECTOR[s] ?? 'Other');
  const keyOf = new Map(universe.map((u) => [u.symbol, u.key]));
  const pick = [
    ...topMovers(ranked, 'long', CARDS_PER_SIDE),
    ...topMovers(ranked, 'short', CARDS_PER_SIDE),
  ];
  const cards = await mapPool(pick, 4, async (s) => card(s, keyOf.get(s.symbol)).catch(() => null));
  const failed = cards.filter((c) => c == null).length;
  if (failed) notes.push(`No 5-minute candles for ${failed} carded stock(s).`);

  const asOf = Math.max(0, ...quotes.map((q) => q.time));
  return {
    asOf,
    marketOpen: isNseMarketOpen(),
    overview: overview(ranked),
    dots: ranked.map((s) => [s.symbol, Math.round(s.changePct * 100) / 100]),
    long: cards.filter((c): c is CardData => c?.side === 'long'),
    short: cards.filter((c): c is CardData => c?.side === 'short'),
    notes,
  };
}

// ── normal daily move, from Yahoo daily closes (cached for the IST day) ─────

let avgCache: { day: string; map: Map<string, number | null> } | null = null;

async function averageMoves(symbols: readonly string[]): Promise<Map<string, number | null>> {
  const today = istDay(Math.floor(Date.now() / 1000));
  if (avgCache?.day !== today) avgCache = { day: today, map: new Map() };
  const map = avgCache.map;
  const missing = symbols.filter((s) => !map.has(s));
  const chunks: string[][] = [];
  for (let i = 0; i < missing.length; i += 20) chunks.push(missing.slice(i, i + 20));
  await mapPool(chunks, 4, async (chunk) => {
    try {
      const res = await fetch(
        `https://query1.finance.yahoo.com/v8/finance/spark?symbols=${encodeURIComponent(chunk.map(yahooSymbol).join(','))}&range=3mo&interval=1d`,
        {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          cache: 'no-store',
          signal: AbortSignal.timeout(8000),
        },
      );
      if (!res.ok) return;
      const body = (await res.json()) as Record<string, { close?: (number | null)[] }>;
      for (const [sym, row] of Object.entries(body)) {
        // the last close is the session the board shows: the normal move is measured on the ~35 sessions before it
        map.set(sym.replace(/\.NS$/, ''), avgDailyMovePct((row.close ?? []).slice(-37, -1)));
      }
    } catch {
      // left missing: retried on the next refresh
    }
  });
  return map;
}

// ── one card: the latest session's 5-minute candles from Upstox ──────────────

type Raw = [string, number, number, number, number, number, number?][];

async function candles(path: string): Promise<Raw> {
  const res = await fetch(`${UPSTOX}${path}`, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`upstox candles HTTP ${res.status}`);
  return ((await res.json()) as { data?: { candles?: Raw } }).data?.candles ?? [];
}

/** Today's 5-minute bars; before the open, on a weekend or a holiday, the last session's. Oldest first. */
async function sessionBars(key: string): Promise<Bar[]> {
  const enc = encodeURIComponent(key);
  const toBars = (raw: Raw) =>
    raw
      .map(([t, open, high, low, close, volume]) => ({
        time: Math.floor(Date.parse(t) / 1000),
        open,
        high,
        low,
        close,
        volume,
      }))
      .filter((b) => Number.isFinite(b.time))
      .sort((a, b) => a.time - b.time);
  const today = toBars(await candles(`/v3/historical-candle/intraday/${enc}/minutes/5`));
  if (today.length) return today;
  const now = Math.floor(Date.now() / 1000);
  const hist = toBars(
    await candles(
      `/v3/historical-candle/${enc}/minutes/5/${istDay(now)}/${istDay(now - 8 * 86400)}`,
    ),
  );
  const last = hist.length ? istDay(hist[hist.length - 1]!.time) : '';
  return hist.filter((b) => istDay(b.time) === last);
}

async function card(s: RankedStock, key: string | undefined): Promise<CardData | null> {
  if (!key || s.strength == null || s.avgMovePct == null) return null;
  const bars = await sessionBars(key);
  if (!bars.length) return null;
  // levels only from finished bars: the bar still forming can change its close
  const now = Math.floor(Date.now() / 1000);
  const done = bars[bars.length - 1]!.time + 300 > now ? bars.slice(0, -1) : bars;
  const side = s.changePct > 0 ? 'long' : 'short';
  const lv = cardLevels(done, side, s.price);
  const lo = Math.min(...bars.map((b) => b.low));
  const hi = Math.max(...bars.map((b) => b.high));
  const r2 = (x: number) => Math.round(x * 100) / 100;
  return {
    symbol: s.symbol,
    sector: s.sector,
    side,
    price: s.price,
    changePct: s.changePct,
    strength: s.strength,
    avgMovePct: s.avgMovePct,
    day: istDay(bars[0]!.time),
    closes: bars.map((b) => b.close),
    vwap: vwapSeries(bars).map(r2),
    zone: lv.zone
      ? { from: lv.zone.index, low: lv.zone.low, high: lv.zone.high, tested: lv.zone.tested }
      : null,
    stop: lv.stop,
    t1: lv.t1,
    t2: lv.t2,
    profile: { lo, hi, bins: volumeProfile(bars, lo, hi, PROFILE_BINS).map(Math.round) },
  };
}
