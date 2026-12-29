import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebStream } from 'node:stream/web';
import { createGunzip } from 'node:zlib';

const INSTRUMENTS_URL = 'https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz';
const DAY_MS = 86_400_000;

interface MasterRow {
  segment?: string;
  instrument_type?: string;
  trading_symbol?: string;
  instrument_key?: string;
  underlying_symbol?: string;
  name?: string;
  expiry?: number;
  lot_size?: number;
  /** MCX: the quote unit is this many units of the lot's unit (GOLDM: price per 10 g, lot in grams → 10). */
  qty_multiplier?: number;
  /** In paise: 10 = ₹0.10. */
  tick_size?: number;
}

interface Master {
  at: number;
  rows: MasterRow[];
  bySymbol: Map<string, string>;
  /** NSE_EQ instrument key → trading symbol and price step (rupees). */
  equities: Map<string, { symbol: string; tickSize: number }>;
}

const [QUOTE, BACKSLASH, OPEN, CLOSE, END] = [0x22, 0x5c, 0x7b, 0x7d, 0x5d];

/**
 * The rows `keep` accepts out of a gzipped JSON array of objects, read piece by piece. The NSE list unzips to ~44 MB for
 * the ~4% of its rows used here; parsing it whole left the process ~200 MB larger for the rest of its life.
 * Works on bytes: no byte of a multi-byte UTF-8 character can be a quote or a bracket.
 */
export async function gzippedRows<T>(gz: Readable, keep: (row: T) => boolean): Promise<T[]> {
  const out: T[] = [];
  await pipeline(gz, createGunzip(), async (chunks: AsyncIterable<Buffer>) => {
    let depth = 0;
    let inString = false;
    let escaped = false;
    let ended = false;
    let head: Buffer[] = []; // the row's bytes from earlier chunks
    for await (const chunk of chunks) {
      let start = depth ? 0 : -1;
      for (let i = 0; i < chunk.length; i++) {
        const c = chunk[i];
        if (inString) {
          if (escaped) escaped = false;
          else if (c === BACKSLASH) escaped = true;
          else if (c === QUOTE) inString = false;
        } else if (c === QUOTE) inString = true;
        else if (c === OPEN) {
          if (depth++ === 0) start = i;
        } else if (c === CLOSE && --depth === 0) {
          const row = JSON.parse(Buffer.concat([...head, chunk.subarray(start, i + 1)]).toString('utf8')) as T;
          if (keep(row)) out.push(row);
          head = [];
          start = -1;
        } else if (c === END && depth === 0) ended = true;
      }
      if (start >= 0) head.push(chunk.subarray(start));
    }
    if (!ended) throw new Error('instrument master: the list is cut short');
  });
  return out;
}

const bodyOf = (res: Response) => Readable.fromWeb(res.body as WebStream);

let master: Master | null = null;
let inflight: Promise<Master> | null = null;

async function loadMaster(): Promise<Master> {
  if (master && Date.now() - master.at <= DAY_MS) return master;
  inflight ??= (async () => {
    const res = await fetch(INSTRUMENTS_URL);
    if (!res.ok) throw new Error(`instrument master HTTP ${res.status}`);
    const rows = await gzippedRows<MasterRow>(
      bodyOf(res),
      (r) => (r.segment === 'NSE_EQ' && r.instrument_type === 'EQ') || (r.segment === 'NSE_FO' && r.instrument_type === 'FUT'),
    );
    const bySymbol = new Map<string, string>();
    const equities = new Map<string, { symbol: string; tickSize: number }>();
    for (const r of rows) {
      if (r.segment === 'NSE_EQ' && r.trading_symbol && r.instrument_key) {
        bySymbol.set(r.trading_symbol, r.instrument_key);
        equities.set(r.instrument_key, { symbol: r.trading_symbol, tickSize: (r.tick_size ?? 5) / 100 });
      }
    }
    const fresh: Master = { at: Date.now(), rows, bySymbol, equities };
    master = fresh;
    return fresh;
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

/** Upstox addresses a stock by instrument key, not symbol; this is the NSE equity master, refreshed daily. */
export async function instrumentKey(symbol: string): Promise<string | undefined> {
  return (await loadMaster()).bySymbol.get(symbol);
}

/** An NSE stock by its instrument key (NSE_EQ|<ISIN>): trading symbol and price step in rupees. */
export async function equityByKey(key: string): Promise<{ symbol: string; tickSize: number } | undefined> {
  return (await loadMaster()).equities.get(key);
}

export interface FutureContract {
  /** Chart symbol, e.g. NIFTY26NOVFUT.NFO or GOLDM27JANFUT.MCX */
  symbol: string;
  underlying: string;
  name: string;
  key: string;
  expiry: number;
  /**
   * Units per one price point of move, so `lotSize × price change` is the rupee P&L of one lot. NSE: the lot size.
   * MCX: Upstox quotes some metals per 10 g / per kg (`qty_multiplier`), so GOLDM (100 g lot, price per 10 g) is 10.
   */
  lotSize: number;
  /** Smallest price step in rupees. */
  tickSize: number;
  exchange: 'NSE' | 'MCX';
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
/** Chart-symbol suffix of each exchange's futures. */
export const FUTURE_SUFFIX = /\.(NFO|MCX)$/i;

const MCX_URL = 'https://assets.upstox.com/market-quote/instruments/exchange/MCX.json.gz';
let mcx: { at: number; rows: MasterRow[] } | null = null;
let mcxInflight: Promise<MasterRow[]> | null = null;

/** MCX futures (commodity options are left out). A failed download is an empty list, so NSE keeps working. */
async function loadMcx(): Promise<MasterRow[]> {
  if (mcx && Date.now() - mcx.at <= DAY_MS) return mcx.rows;
  mcxInflight ??= (async () => {
    try {
      const res = await fetch(MCX_URL);
      if (!res.ok) throw new Error(`MCX instrument master HTTP ${res.status}`);
      const rows = await gzippedRows<MasterRow>(bodyOf(res), (r) => r.segment === 'MCX_FO' && r.instrument_type === 'FUT');
      mcx = { at: Date.now(), rows };
      return rows;
    } catch {
      return mcx?.rows ?? [];
    }
  })().finally(() => {
    mcxInflight = null;
  });
  return mcxInflight;
}

/** Unexpired NSE and MCX futures, nearest expiry first. */
export async function futureContracts(): Promise<FutureContract[]> {
  const now = Date.now();
  const [nse, mcxRows] = await Promise.all([loadMaster().then((m) => m.rows), loadMcx()]);
  const out: FutureContract[] = [];
  for (const r of [...nse, ...mcxRows]) {
    const exchange = r.segment === 'NSE_FO' ? 'NSE' : r.segment === 'MCX_FO' ? 'MCX' : null;
    if (!exchange || !r.underlying_symbol || !r.instrument_key || !r.expiry || r.expiry < now) continue;
    const d = new Date(r.expiry + 19_800_000);
    const yy = String(d.getUTCFullYear()).slice(2);
    out.push({
      symbol: `${r.underlying_symbol}${yy}${MONTHS[d.getUTCMonth()]}FUT.${exchange === 'NSE' ? 'NFO' : 'MCX'}`,
      underlying: r.underlying_symbol,
      // Upstox names GOLDM "GOLD": the underlying says which contract it is
      name: exchange === 'MCX' ? `${r.name ?? r.underlying_symbol} (${r.underlying_symbol})` : (r.name ?? r.underlying_symbol),
      key: r.instrument_key,
      expiry: r.expiry,
      lotSize: exchange === 'MCX' ? (r.lot_size ?? 0) / (r.qty_multiplier || 1) : (r.lot_size ?? 0),
      tickSize: (r.tick_size ?? 5) / 100,
      exchange,
    });
  }
  return out.sort((a, b) => a.expiry - b.expiry);
}

/** NSE stocks with a listed future (indices excluded: they have no NSE_EQ row), with their equity instrument keys. */
export async function fnoStocks(): Promise<{ symbol: string; key: string }[]> {
  const m = await loadMaster();
  const now = Date.now();
  const seen = new Set<string>();
  const out: { symbol: string; key: string }[] = [];
  for (const r of m.rows) {
    const u = r.underlying_symbol;
    if (r.segment !== 'NSE_FO' || !u || !r.expiry || r.expiry < now || seen.has(u)) continue;
    seen.add(u);
    const key = m.bySymbol.get(u);
    if (key) out.push({ symbol: u, key });
  }
  return out.sort((a, b) => a.symbol.localeCompare(b.symbol));
}

/**
 * Resolve a `.NFO` / `.MCX` chart symbol: `NIFTY26NOVFUT.NFO` or `GOLDM27JANFUT.MCX` exactly, or `NIFTY1!.NFO` /
 * `GOLDM1!.MCX` / `NIFTY1!` for the front month. The suffix picks the exchange; a bare `X1!` is NSE.
 */
export async function futureBySymbol(symbol: string): Promise<FutureContract | undefined> {
  const s = symbol.toUpperCase();
  const exchange = s.endsWith('.MCX') ? 'MCX' : 'NSE';
  const all = (await futureContracts()).filter((c) => c.exchange === exchange);
  const base = s.replace(FUTURE_SUFFIX, '');
  const front = /^(.+?)1!$/.exec(base);
  if (front) return all.find((c) => c.underlying === front[1]);
  return all.find((c) => c.symbol === `${base}.${exchange === 'NSE' ? 'NFO' : 'MCX'}`);
}
