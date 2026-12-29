import { DELTA_SECS, deltaApi } from './delta-candles.ts';
import { type DeltaMarket, deltaBySymbol, deltaChartSymbol, deltaDay, deltaInSession, deltaWindow } from './delta-market.ts';
import { type GammaSnap, snapFromResponse } from './gamma-history.ts';
import { atmIv, computeLevels, expectedMove, type GexConvention, type GexResponse, impliedVol, type OptionRow, yearFraction } from './gex.ts';

/**
 * Gamma levels of Bitcoin, Ether and gold from Delta's own options, as `gex-nse.ts` does for NIFTY: the chart's Gamma
 * Levels, the recorder and the strategy share this maths. No key needed. Two ways to the same snapshot:
 *   - live (`deltaLevels`): Delta's option chain now, recorded every ten minutes on AWS (`ar-trader/crypto-alerts.ts`);
 *   - rebuilt (`rebuildDeltaGamma`): Delta keeps the open interest and mark price of expired options, so a past day's
 *     snapshots can be worked out afterwards (`pnpm gex:delta`). Volatility is solved from the mark price at a rate of 0,
 *     which gives Delta's own back (median error under 0.1%, 2026-12-29).
 *
 * A strike is a price of the coin (Delta's index), so on the perpetual's candles it is moved by perpetual ÷ index.
 * Delta's options are a small part of the market: on 2026-12-29 $0.57bn of Bitcoin options were open there, $15.9bn on
 * Deribit. An expiry settles at 12:00 UTC (gold 16:00), inside the strategy's day: see `GammaSnap.frontExpiry`.
 */

const DAY = 86_400;
/** Every expiry this near, as the NSE recorder and the chart's default. */
export const GAMMA_DAYS = 45;
/** Rebuilt snapshots are this far apart, as the NSE trader's. */
const STEP: number = DELTA_SECS['15m'];
/** A session's first snapshots are read just before it opens. */
const EARLY = 600;

export type DeltaGet = <T>(path: string) => Promise<T>;

/** "BTC", as Delta names the coin its options are on. */
export const deltaCoin = (m: Pick<DeltaMarket, 'symbol'>) => m.symbol.replace(/USD$/, '');
/** The session a snapshot is kept with. */
export const gammaDay = (asOf: number) => deltaDay(asOf + EARLY);
/** Whether snapshots are taken now: from ten minutes before a session until its end. */
export const gammaDue = (m: DeltaMarket, nowS: number) => deltaInSession(m, nowS) || deltaInSession(m, nowS + EARLY);

interface Ticker {
  symbol: string;
  spot_price?: string;
  close?: number;
  mark_price?: string;
  strike_price?: string;
  mark_vol?: string;
  oi?: string;
  volume?: number;
}

const utcHour = (m: DeltaMarket) => (deltaCoin(m) === 'XAUT' ? 16 : 12);
/** "C-BTC-51600-291226" → its expiry (unix seconds), strike and side. */
export function deltaOption(symbol: string, m: DeltaMarket): Pick<OptionRow, 'expiry' | 'strike' | 'kind'> | null {
  const hit = /^([CP])-([A-Z]+)-(\d+(?:\.\d+)?)-(\d{2})(\d{2})(\d{2})$/.exec(symbol);
  if (!hit || hit[2] !== deltaCoin(m)) return null;
  const [, side, , strike, d, mo, y] = hit;
  return { expiry: Date.UTC(2000 + Number(y), Number(mo) - 1, Number(d), utcHour(m)) / 1000, strike: Number(strike), kind: side === 'C' ? 'CE' : 'PE' };
}

const isoDay = (unixS: number) => new Date(unixS * 1000).toISOString().slice(0, 10);

/** The levels of a chain at `now`; `price` = the perpetual's, `index` = the coin's at the same moment. */
function levelsOf(m: DeltaMarket, chain: OptionRow[], spot: number, scale: number, now: number, days: number, convention: GexConvention): GexResponse & { frontExpiry?: number } {
  const rows = chain.filter((r) => r.expiry > now && r.expiry <= now + days * DAY);
  const open = rows.filter((r) => r.oi > 0 && r.iv > 0);
  if (!open.length || !(spot > 0) || !(scale > 0)) return { supported: false, reason: `no open ${deltaCoin(m)} options on Delta` };
  const front = Math.min(...open.map((r) => r.expiry));
  // these options trade every day of the year, not 252 of them
  const range = expectedMove(spot, atmIv(open, spot, now), 252 / 365);
  return {
    supported: true,
    source: 'delta',
    currency: 'USD',
    symbol: deltaCoin(m),
    asOf: Math.floor(now),
    spot,
    futurePrice: spot * scale,
    scale,
    convention,
    expiries: [...new Set(open.map((r) => r.expiry))].sort((a, b) => a - b).map(isoDay),
    all: { ...computeLevels(rows, spot, now, convention), range },
    nearest: { ...computeLevels(rows.filter((r) => r.expiry === front), spot, now, convention), range },
    frontExpiry: front,
  };
}

/** Levels for a Delta chart ("BTCUSD.DELTA") from its option chain now. */
export async function deltaLevels(symbol: string, days: number, convention: GexConvention, get: DeltaGet = deltaApi, now = Date.now() / 1000): Promise<GexResponse & { frontExpiry?: number }> {
  const m = deltaBySymbol(symbol);
  if (!m) return { supported: false, reason: `${symbol} has no options on Delta` };
  const [chain, perp] = await Promise.all([
    get<Ticker[]>(`/tickers?contract_types=call_options,put_options&underlying_asset_symbols=${deltaCoin(m)}`),
    get<Ticker>(`/tickers/${m.symbol}`),
  ]);
  const rows = chain.flatMap((t): OptionRow[] => {
    const o = deltaOption(t.symbol, m);
    return o ? [{ ...o, oi: Number(t.oi) || 0, iv: Number(t.mark_vol) || 0, r: 0, volume: Number(t.volume) || 0 }] : [];
  });
  const index = Number(perp.spot_price);
  return levelsOf(m, rows, index, Number(perp.close ?? perp.mark_price) / index, now, days, convention);
}

/** A response as the line that is recorded. */
function snapOf(m: DeltaMarket, res: GexResponse & { frontExpiry?: number }): GammaSnap | null {
  const snap = snapFromResponse(res, GAMMA_DAYS, deltaChartSymbol(m));
  return snap && { ...snap, ...(res.frontExpiry ? { frontExpiry: res.frontExpiry } : {}) };
}

/** One snapshot of the chain now, stamped when it was complete; null when there is nothing to work out. */
export async function deltaGammaNow(m: DeltaMarket, get: DeltaGet = deltaApi, clock: () => number = Date.now): Promise<GammaSnap | null> {
  const snap = snapOf(m, await deltaLevels(deltaChartSymbol(m), GAMMA_DAYS, 'dealer_long_calls', get, clock() / 1000));
  // a candle that closed while the chain was being read was decided without it
  return snap && { ...snap, asOf: Math.floor(clock() / 1000) + 1 };
}

/** Recorded snapshots with rebuilt ones only where nothing was recorded for a quarter of an hour, oldest first. */
export function filledIn(recorded: GammaSnap[], rebuilt: GammaSnap[]): GammaSnap[] {
  const have = recorded.map((s) => s.asOf).sort((a, b) => a - b);
  let i = 0;
  const gaps = [...rebuilt].sort((a, b) => a.asOf - b.asOf).filter((s) => {
    while (i < have.length && have[i]! < s.asOf - STEP) i += 1;
    return i === have.length || have[i]! > s.asOf + STEP;
  });
  return [...recorded, ...gaps].sort((a, b) => a.asOf - b.asOf);
}

// ── past days ────────────────────────────────────────────────────────────────

interface Product {
  symbol: string;
  launch_time: string;
  settlement_time: string;
  contract_value: string;
}
interface Candle {
  time: number;
  close: number;
  volume: number | null;
}
/** Candles of one request (4,000 worked). */
const CANDLES = 2000;

/** What rebuilding several days reads, each thing once: neighbouring days share most of their options. */
export interface DeltaPast {
  get: DeltaGet;
  /** Everything is read for this stretch, unix seconds. */
  from: number;
  to: number;
  products: Map<string, Promise<Product[]>>;
  series: Map<string, Promise<Candle[]>>;
}
export const deltaPast = (from: number, to: number, get: DeltaGet = deltaApi): DeltaPast => ({ get, from: from - DAY, to, products: new Map(), series: new Map() });

const once = <T>(map: Map<string, Promise<T>>, key: string, read: () => Promise<T>) => {
  let hit = map.get(key);
  if (!hit) {
    hit = read();
    hit.catch(() => map.delete(key));
    map.set(key, hit);
  }
  return hit;
};

/** A symbol's 15-minute candles between two times, oldest first, with zeros (an open interest can fall to nothing). */
const candlesOf = (past: DeltaPast, symbol: string, from: number, to: number) =>
  once(past.series, symbol, async () => {
    const out: Candle[] = [];
    for (let start = Math.floor(from / STEP) * STEP; start <= to; start += CANDLES * STEP) {
      const end = Math.min(to, start + CANDLES * STEP - 1);
      out.push(...((await past.get<Candle[]>(`/history/candles?resolution=15m&symbol=${encodeURIComponent(symbol)}&start=${start}&end=${end}`)) ?? []));
    }
    return out.sort((a, b) => a.time - b.time);
  });

/** The last candle that had closed by `t`; null before the first. Asked with rising times, so it walks along. */
function closedBy(list: Candle[]) {
  let i = -1;
  return (t: number) => {
    while (i + 1 < list.length && list[i + 1]!.time + STEP <= t) i += 1;
    return i < 0 ? null : list[i]!;
  };
}
/** Contracts traded in the 24 hours before `t`, as the live chain counts volume. */
function volume24h(list: Candle[]) {
  let [head, tail, sum] = [0, 0, 0];
  return (t: number) => {
    for (; head < list.length && list[head]!.time + STEP <= t; head += 1) sum += list[head]!.volume ?? 0;
    for (; tail < head && list[tail]!.time < t - DAY; tail += 1) sum -= list[tail]!.volume ?? 0;
    return sum;
  };
}

/**
 * A past (or the running) day's snapshots, every 15 minutes from its open, each from candles that had closed by then.
 * [] when Delta listed no options on it yet.
 */
export async function rebuildDeltaGamma(m: DeltaMarket, day: string, past: DeltaPast, nowS = Date.now() / 1000): Promise<GammaSnap[]> {
  const { open, close } = deltaWindow(day);
  const until = Math.min(close, nowS);
  if (until < open) return [];
  const dates = Array.from({ length: GAMMA_DAYS + 2 }, (_, i) => isoDay(open + i * DAY));
  const listed = (await Promise.all(dates.map((expiry) => once(past.products, `${m.symbol} ${expiry}`, () =>
    past.get<Product[]>(`/products?contract_types=call_options,put_options&states=live,expired&underlying_asset_symbols=${deltaCoin(m)}&expiry=${expiry}&page_size=1000`))))).flat();
  const alive = listed.filter((p) => Date.parse(p.launch_time) / 1000 < until && Date.parse(p.settlement_time) / 1000 > open);
  if (!alive.length) return [];
  const [index, perp] = await Promise.all([`.DE${deltaCoin(m)}USD`, m.symbol].map((s) => candlesOf(past, indexName(s), past.from, past.to)));

  const options = (await Promise.all(alive.map(async (p) => {
    const o = deltaOption(p.symbol, m);
    if (!o) return [];
    const [from, to] = [Math.max(past.from, Date.parse(p.launch_time) / 1000), Math.min(past.to, Date.parse(p.settlement_time) / 1000)];
    const oi = await candlesOf(past, `OI:${p.symbol}`, from, to);
    if (!oi.some((c) => c.close > 0)) return [];
    const [mark, trades] = await Promise.all([candlesOf(past, `MARK:${p.symbol}`, from, to), candlesOf(past, p.symbol, from, to)]);
    return [{ ...o, expiry: Date.parse(p.settlement_time) / 1000, size: Number(p.contract_value), oi: closedBy(oi), mark: closedBy(mark), volume: volume24h(trades) }];
  }))).flat();

  const [indexAt, perpAt] = [closedBy(index!), closedBy(perp!)];
  const out: GammaSnap[] = [];
  for (let t = open; t <= until; t += STEP) {
    const [spot, price] = [indexAt(t)?.close, perpAt(t)?.close];
    const rows = options.flatMap((o): OptionRow[] => {
      const [oi, mark, volume] = [o.oi(t)?.close ?? 0, o.mark(t)?.close ?? 0, o.volume(t) * o.size];
      if (!spot || o.expiry <= t || !(oi > 0)) return [];
      return [{ expiry: o.expiry, strike: o.strike, kind: o.kind, oi, volume, r: 0, iv: impliedVol(mark, spot, o.strike, yearFraction(t, o.expiry), o.kind, 0) ?? 0 }];
    });
    if (!spot || !price) continue;
    // deep in the money the price hardly depends on the volatility: there the other side of the strike has it
    const ivs = new Map(rows.filter((r) => r.iv > 0).map((r) => [`${r.expiry}|${r.strike}`, r.iv]));
    for (const r of rows) r.iv ||= ivs.get(`${r.expiry}|${r.strike}`) ?? 0;
    const snap = snapOf(m, levelsOf(m, rows, spot, price / spot, t, GAMMA_DAYS, 'dealer_long_calls'));
    if (snap) out.push({ ...snap, asOf: t + 1, rebuilt: true });
  }
  return out;
}

/** Delta names the indexes ".DEXBTUSD" (Bitcoin), ".DEETHUSD" and ".DEXAUTUSD" (gold). */
const indexName = (s: string) => (s === '.DEBTCUSD' ? '.DEXBTUSD' : s);
