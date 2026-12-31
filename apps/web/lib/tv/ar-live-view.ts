import type { Check, StepKey } from './ar-strategy';

/**
 * What /ar-auto shows of the running trader, worked out free of React and of runtime imports so `node --test` can run
 * it: what each future is waiting for (from the checklist in its heartbeat), how far an open trade is between its
 * stop and its target, a level's name in plain words, and which day the page opens on.
 */

const IST_MS = 19_800_000;
const DAY_MS = 86_400_000;
/** The trader starts at 09:05 IST; from then the page is about today, even before the first trade. */
const DAY_FROM_MIN = 9 * 60 + 5;
const OPEN_MIN = 9 * 60 + 15;
const CLOSE_MIN = 15 * 60 + 45;

const dayOf = (ms: number) => new Date(ms + IST_MS).toISOString().slice(0, 10);
const minuteOf = (ms: number) => Math.floor((ms + IST_MS) / 60_000) % 1440;

export type WatchState =
  /** It has an open trade, or an order resting in the market. */
  | 'trade'
  | 'order'
  /** Price is at a level it would trade from, waiting for the order flow to confirm. */
  | 'level'
  /** A level is named, price is not there yet. */
  | 'away'
  /** A step rules a trade out for now. */
  | 'blocked'
  /** No checklist yet (the first candle, or the trader has not started). */
  | 'none';

/** What one future is doing. */
export interface FutureWatch {
  market: string;
  state: WatchState;
  dir: 'long' | 'short' | null;
  /** The level's price, or its zone ("1130.10–1133.40"), as the trader wrote it. */
  level: string | null;
  /** How far price is from it, in % of the price. */
  awayPct: number | null;
  /** Why it cannot trade, for a blocked one. */
  why: string | null;
  /** The trader's own words for the step that decides. */
  detail: string;
}

type Checks = Partial<Record<StepKey, Pick<Check, 'state' | 'text' | 'kind'>>>;

const ENV_WHY: Record<string, string> = {
  trend: 'Against the trend',
  sideways: 'Sideways',
  choppy: 'Choppy',
  volume: 'Low volume',
  data: 'Not enough data',
};

export function watchOf(market: string, hb: { checklist: Checks | null; openTrades: number; working: number; lastPrice: number | null }): FutureWatch {
  const at = hb.checklist?.location;
  // "price reached PDL 1078.00 (previous session) from below (short if …" / "gamma level C1 923.47 (call wall): short if …, 6.02 away"
  const text = at?.text.split(' · ')[0] ?? '';
  const dir = /\b(long|short) if\b|\((long|short)\)/.exec(text);
  const level = /(\d+\.\d{2}(?:–\d+\.\d{2})?)(?= \(|$)/.exec(text)?.[1] ?? null;
  const away = /(\d+(?:\.\d+)?) away/.exec(text)?.[1];
  const base = {
    market,
    dir: ((dir?.[1] ?? dir?.[2]) as 'long' | 'short' | undefined) ?? null,
    level,
    awayPct: away != null && hb.lastPrice ? (Number(away) / hb.lastPrice) * 100 : null,
    why: null,
  };
  if (hb.openTrades > 0) return { ...base, state: 'trade', detail: hb.checklist?.confirmation?.text ?? '' };
  if (hb.working > 0) return { ...base, state: 'order', detail: hb.checklist?.confirmation?.text ?? '' };
  if (!hb.checklist || !at) return { ...base, state: 'none', detail: '' };
  const { environment, path, confirmation } = hb.checklist;
  if (environment?.state === 'fail') return { ...base, state: 'blocked', why: ENV_WHY[environment.kind ?? ''] ?? 'Market conditions', detail: environment.text };
  if (at.state === 'fail') return { ...base, state: 'blocked', why: 'Level no longer valid', detail: at.text };
  // the later steps only count once price is at the level
  if (at.state === 'wait') return { ...base, state: 'away', detail: at.text };
  if (path?.state === 'fail') return { ...base, state: 'blocked', why: 'No clear path to a target', detail: path.text };
  return { ...base, state: 'level', detail: confirmation?.text ?? at.text };
}

/** Names of levels the strategy writes short. Gamma levels say what they are in their own brackets. */
const LEVELS: Record<string, string> = {
  PDH: 'Previous day high',
  PDL: 'Previous day low',
  pVAH: 'Previous day value high',
  pVAL: 'Previous day value low',
  pPOC: 'Previous day most traded price',
  wVAH: 'Weekly value high',
  wVAL: 'Weekly value low',
  wPOC: 'Weekly most traded price',
  cVAH: '30-day value high',
  cVAL: '30-day value low',
  cPOC: '30-day most traded price',
  IBH: 'First hour high',
  IBL: 'First hour low',
  EQH: 'Equal highs',
};

const inr = (v: string) => Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "C1 924.43 (call wall, also Ab1·COI)" → "Call wall 924.43"; "PDL 1078.20 (previous session)" → "Previous day low 1,078.20". */
export function levelWords(where: string): string {
  const m = /^(.+?) (\d+\.\d{2})(?:–(\d+\.\d{2}))?(?: \(([^,)]+)|$)/.exec(where);
  // a Fib zone names the swing it was drawn on, not a level
  if (!m || /^(swing|week range)\b|→/.test(where)) return where.replace(/ \([^)]*\)/g, '').replace(/\d+\.\d{2}/g, inr);
  const [, name, price, to, note] = m;
  const own = LEVELS[name!] ?? (note && /wall|strike|flip/.test(note) ? note[0]!.toUpperCase() + note.slice(1) : name!);
  return `${own} ${inr(price!)}${to ? `–${inr(to)}` : ''}`;
}

export interface Track {
  /** Where entry and price sit from the stop (0) to the target (100), kept inside the bar. */
  entryPct: number;
  nowPct: number;
  winning: boolean;
  /** "53% of the way to target". */
  text: string;
}

const clamp = (v: number) => Math.min(100, Math.max(0, v));

/** An open trade between the stop in force and its target; null when those do not span a range. */
export function trackOf(t: { entry: number; stopNow: number; target: number; dir: 'long' | 'short' }, price: number): Track | null {
  const side = t.dir === 'long' ? 1 : -1;
  const span = (t.target - t.stopNow) * side;
  if (!(span > 0)) return null;
  const at = (p: number) => clamp((((p - t.stopNow) * side) / span) * 100);
  const gain = (price - t.entry) * side;
  const reward = (t.target - t.entry) * side;
  const risk = (t.entry - t.stopNow) * side;
  const part = (a: number, b: number) => (b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 100);
  const text = gain >= 0 ? (gain >= reward ? 'At or past the target' : `${part(gain, reward)}% of the way to target`) : risk > 0 ? `${part(-gain, risk)}% of the way to the stop` : 'At or past the stop';
  return { entryPct: at(t.entry), nowPct: at(price), winning: gain >= 0, text };
}

/**
 * The day the page opens on: today once the trader is up (or has traded), else the last day with a trade, so an
 * evening or a weekend shows the last session instead of an empty day.
 */
export function shownDay(nowMs: number, days: string[], isTradingDay: (day: string) => boolean): string {
  const today = dayOf(nowMs);
  if (days.includes(today) || (isTradingDay(today) && minuteOf(nowMs) >= DAY_FROM_MIN)) return today;
  return days.reduce((a, d) => (d > a ? d : a), '') || today;
}

/** Whether NSE futures trade now; when not, the day they open next. */
export function marketClock(nowMs: number, isTradingDay: (day: string) => boolean): { open: boolean; next: string | null } {
  const today = dayOf(nowMs);
  const minute = minuteOf(nowMs);
  if (isTradingDay(today)) {
    if (minute < OPEN_MIN) return { open: false, next: today };
    if (minute < CLOSE_MIN) return { open: true, next: null };
  }
  for (let k = 1; k <= 15; k++) {
    const day = dayOf(nowMs + k * DAY_MS);
    if (isTradingDay(day)) return { open: false, next: day };
  }
  return { open: false, next: null };
}

/** The one day most of a profit came from, when a single day made over half of it. */
export function mainDay(days: Map<string, { net: number; trades: number }>): { day: string; net: number; trades: number } | null {
  const total = [...days.values()].reduce((a, d) => a + d.net, 0);
  if (!(total > 0) || days.size < 3) return null;
  const [day, best] = [...days].reduce((a, b) => (b[1].net > a[1].net ? b : a));
  return best.net > total / 2 ? { day, ...best } : null;
}
