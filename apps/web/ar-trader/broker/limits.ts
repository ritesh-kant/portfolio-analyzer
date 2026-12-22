/** The operator's guardrails on real orders. No Node import: the trader, `pnpm ar:live` and the /ar-auto editor share it. */

export interface LiveLimits {
  /** Futures that may be traded for real ("RELIANCE"). Empty = none. */
  markets: string[];
  lots: number;
  /** Positions and working entries at once, over all futures. */
  maxOpen: number;
  maxTradesDay: number;
  /** ₹, after charges, realized + open. Reaching it closes everything and stops the day. */
  maxLossDay: number;
  /** Losing trades in a row that stop the day. */
  maxLossesRow: number;
  /** ₹ from entry to stop plus the round trip's charges. */
  maxRiskTrade: number;
  /** An entry may cost at most this share of its risk (entry to stop) more than the paper price. */
  maxSlipR: number;
  /** No new entry at or after this minute of the day (IST). */
  lastEntry: number;
  /** Everything is closed at this minute, whatever the strategy says: before Zerodha's own square-off (15:25–15:26). */
  hardFlat: number;
  /** No quote from the feed for this long (seconds) = it is not trusted for an entry. */
  staleQuote: number;
}

export type LimitKey = Exclude<keyof LiveLimits, 'markets'>;

export const DEFAULT_LIMITS: LiveLimits = {
  markets: [],
  lots: 1,
  maxOpen: 1,
  maxTradesDay: 3,
  maxLossDay: 5000,
  maxLossesRow: 3,
  maxRiskTrade: 2500,
  maxSlipR: 0.25,
  lastEntry: 14 * 60 + 45,
  hardFlat: 15 * 60 + 23,
  staleQuote: 10,
};

/** What no setting can go past: a typo in a limit must not become a large order. */
export const CEILING: Record<LimitKey, number> = { lots: 5, maxOpen: 5, maxTradesDay: 20, maxLossDay: 50_000, maxLossesRow: 10, maxRiskTrade: 15_000, maxSlipR: 0.5, lastEntry: 15 * 60 + 10, hardFlat: 15 * 60 + 24, staleQuote: 30 };
export const LIMIT_KEYS = Object.keys(CEILING) as LimitKey[];
const WHOLE = new Set<LimitKey>(['lots', 'maxOpen', 'maxTradesDay', 'maxLossesRow', 'lastEntry', 'hardFlat']);
const OPEN_MINUTE = 9 * 60 + 15;
const MARKET = /^[A-Z0-9&-]{1,24}$/;

export const hhmm = (m: number): string => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** "14:45" → 885; anything else NaN. */
export const minuteOf = (s: string): number => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};

export const showLimit = (k: LimitKey, v: number): string =>
  k === 'lastEntry' || k === 'hardFlat' ? hhmm(v)
  : k === 'maxLossDay' || k === 'maxRiskTrade' ? `₹${v.toLocaleString('en-IN')}`
  : k === 'maxSlipR' ? `${+(v * 100).toFixed(4)}%`
  : k === 'staleQuote' ? `${v} s`
  : String(v);

/** STORED limits made safe: unknown keys dropped, anything malformed back to its default, all capped. */
export function cleanLimits(v: unknown): LiveLimits {
  const src = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const out: LiveLimits = { ...DEFAULT_LIMITS, markets: [] };
  if (Array.isArray(src.markets)) out.markets = [...new Set(src.markets.filter((m): m is string => typeof m === 'string' && MARKET.test(m)))];
  for (const k of LIMIT_KEYS) {
    const n = src[k];
    if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0 || (WHOLE.has(k) && !Number.isInteger(n))) continue;
    out[k] = Math.min(n, CEILING[k]);
  }
  return out;
}

export type LimitErrors = Partial<Record<keyof LiveLimits, string>>;

/**
 * What is wrong with limits the operator TYPED; empty = nothing. Unlike `cleanLimits` nothing is replaced in silence:
 * a day loss of 0 must be refused, not turned into the default ₹5,000.
 */
export function limitErrors(v: unknown, known?: readonly string[]): LimitErrors {
  const src = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const e: LimitErrors = {};
  if (!Array.isArray(src.markets) || src.markets.some((m) => typeof m !== 'string' || !MARKET.test(m))) e.markets = 'not a list of futures';
  else if (known) {
    const odd = src.markets.filter((m) => !known.includes(m as string));
    if (odd.length) e.markets = `the trader does not follow ${odd.join(', ')}`;
  }
  for (const k of LIMIT_KEYS) {
    const n = src[k];
    if (typeof n !== 'number' || !Number.isFinite(n)) e[k] = k === 'lastEntry' || k === 'hardFlat' ? 'enter a time' : 'enter a number';
    else if (n <= 0) e[k] = 'must be more than 0';
    else if (WHOLE.has(k) && !Number.isInteger(n)) e[k] = 'must be a whole number';
    else if (n > CEILING[k]) e[k] = `at most ${showLimit(k, CEILING[k])}`;
  }
  const l = src as unknown as LiveLimits;
  if (!e.lastEntry && l.lastEntry <= OPEN_MINUTE) e.lastEntry = `must be after ${hhmm(OPEN_MINUTE)}`;
  if (!e.lastEntry && !e.hardFlat && l.hardFlat <= l.lastEntry) e.hardFlat = 'must be after the last entry time';
  if (!e.maxRiskTrade && !e.maxLossDay && l.maxRiskTrade > l.maxLossDay) e.maxRiskTrade = 'must not be more than the daily loss limit';
  return e;
}

/** Which limits `to` makes looser. Every one of them allows more when it is larger (or later). */
export function loosened(from: LiveLimits, to: LiveLimits): (keyof LiveLimits)[] {
  const out: (keyof LiveLimits)[] = LIMIT_KEYS.filter((k) => to[k] > from[k]);
  if (to.markets.some((m) => !from.markets.includes(m))) out.unshift('markets');
  return out;
}

export const sameLimits = (a: LiveLimits, b: LiveLimits): boolean => loosened(a, b).length === 0 && loosened(b, a).length === 0;
