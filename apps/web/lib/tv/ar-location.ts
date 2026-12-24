import type { ArTrade, Check, LocationSource, StepKey } from './ar-strategy';

/** What names a booked trade's location: the strategy's own words, or the checklist of trades booked before those were kept. */
export interface Located {
  source?: ArTrade['source'];
  location?: string;
  checklist?: Partial<Record<StepKey, Pick<Check, 'detail' | 'lines'>>> | null;
}

/** The nouns the checklist opens a level's `detail` with ("gamma level as the location (band …"). */
const NOUNS: Record<string, LocationSource> = {
  'gamma level': 'gamma',
  'session level': 'session',
  'ib level': 'ib',
  'value migration': 'value',
  'stacked value': 'stack',
  'thin FVG': 'fvg',
  'weekly level': 'weekly',
  'broken equal highs': 'eqh',
  'composite level': 'composite',
  'US session level': 'us',
  'older level': 'old',
};

/**
 * Where a booked trade was taken: which technique found the location, and the level or range it was ("PDL 1078.20
 * (previous session)", "swing 1250.00 (12-17 09:35) → 1231.80 (12-17 10:30)"). Null when the trade does not say.
 *
 * The checklist is a fallback: with overlapping trades it can be that of another trade already open on the candle.
 */
export function tradeLocation(t: Located): { source: LocationSource; where: string } | null {
  if (t.source) {
    // "gamma level C1 2504.99 (call wall)": the technique is named beside it, so only the level is kept
    const noun = Object.keys(NOUNS).find((n) => t.location?.startsWith(`${n} `));
    return { source: t.source, where: (noun ? t.location!.slice(noun.length + 1) : t.location) ?? '' };
  }
  const { detail = '', lines } = t.checklist?.location ?? {};
  const fib = /^Fib drawn on (.+)$/.exec(detail);
  if (fib) return { source: 'fib', where: fib[1]! };
  const noun = /^(.+?) as the location\b/.exec(detail)?.[1];
  const source = noun ? NOUNS[noun] : undefined;
  if (!source) return null;
  const reached = /^price (?:reached|is in|is back at the thin part of the gap,) (.+?)(?: from (?:above|below))? \((?:long|short) if /.exec(lines?.[0]?.text ?? '');
  return { source, where: reached?.[1] ?? '' };
}

/** The price level a trade was taken at, for the chart to mark. */
export interface TradeLevel {
  source: LocationSource;
  /** "PDL", "pVAH", "wPOC", "C1" … */
  name: string;
  price: number;
  /** The other edge, for a level that is a box (stacked value-area highs). */
  to?: number;
}

/**
 * The level behind a trade, read from its location's words ("PDL 1078.20 (previous session)", "stacked VAH
 * 30795.00–30822.25 (…)"), so trades booked before this was drawn have it too. Null for a Fib zone (a range, not a
 * level), a fair value gap (drawn as its own box), and a trade that does not name its level.
 */
export function tradeLevel(t: Located): TradeLevel | null {
  const at = tradeLocation(t);
  if (!at || at.source === 'fib' || at.source === 'fvg') return null;
  const m = /^(.+?) (\d+\.\d{2})(?:–(\d+\.\d{2}))?(?= \(|$)/.exec(at.where);
  if (!m) return null;
  return { source: at.source, name: m[1]!, price: Number(m[2]), ...(m[3] ? { to: Number(m[3]) } : {}) };
}
