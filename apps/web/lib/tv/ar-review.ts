/**
 * The /ar-auto review page's own arithmetic, kept free of React and of imports so `node --test` can run it: the
 * period filter (week / month / all / a custom range that is remembered per account), what each preset's
 * trades add up to, the running-P&L curve with its largest fall, and the month grid of the daily P&L calendar. All clock maths is on the IST clock, like the rest of the page.
 */

const IST_MS = 19_800_000;
const DAY_MS = 86_400_000;

export type PeriodMode = 'week' | 'month' | 'all' | 'custom';

export interface Period {
  mode: PeriodMode;
  /** Custom range start, unix ms; null = not chosen yet (the page then shows everything). */
  from: number | null;
  /** Custom range end, unix ms; null = "now": the range keeps taking new trades. */
  to: number | null;
}

export const DEFAULT_PERIOD: Period = { mode: 'all', from: null, to: null };

/** The localStorage key a period is remembered under: one per account, so the replay account keeps its own. */
export const periodKey = (account: string) => `ar-auto:period:${account}`;

const MODES: readonly PeriodMode[] = ['week', 'month', 'all', 'custom'];
const msOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

/** What was stored, or the default when it is missing, unreadable or not a period. */
export function parsePeriod(raw: string | null | undefined): Period {
  if (!raw) return DEFAULT_PERIOD;
  try {
    const p = JSON.parse(raw) as Partial<Period> | null;
    if (!p || typeof p !== 'object' || !MODES.includes(p.mode as PeriodMode)) return DEFAULT_PERIOD;
    const from = msOrNull(p.from);
    const to = msOrNull(p.to);
    // an end before the start would show nothing for ever: drop the end
    return { mode: p.mode as PeriodMode, from, to: from != null && to != null && to <= from ? null : to };
  } catch {
    return DEFAULT_PERIOD;
  }
}

/** "2026-12-18" on the IST calendar. */
export const istDay = (ms: number) => new Date(ms + IST_MS).toISOString().slice(0, 10);

/** IST midnight of an IST day, unix ms. */
export const istMidnight = (day: string) => Date.parse(`${day}T00:00:00+05:30`);

/** A `<input type="datetime-local">` value on the IST clock ("2026-12-17T21:39"), and back. */
export const toIstInput = (ms: number) => new Date(ms + IST_MS).toISOString().slice(0, 16);
export function fromIstInput(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return null;
  const ms = Date.parse(`${value.slice(0, 16)}:00+05:30`);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * The period as [from, to] in unix ms. Week = Monday 00:00 IST of this week onward; month = the 1st, 00:00 IST,
 * onward; all and an unset custom range are unbounded.
 */
export function periodRange(p: Period, nowMs: number): { from: number; to: number } {
  if (p.mode === 'week') {
    const today = istMidnight(istDay(nowMs));
    // getUTCDay of the IST-shifted date: 0 = Sunday … 6 = Saturday; Monday starts the week
    const dow = new Date(nowMs + IST_MS).getUTCDay();
    return { from: today - ((dow + 6) % 7) * DAY_MS, to: Infinity };
  }
  if (p.mode === 'month') return { from: istMidnight(`${istDay(nowMs).slice(0, 7)}-01`), to: Infinity };
  if (p.mode === 'custom') return { from: p.from ?? -Infinity, to: p.to ?? Infinity };
  return { from: -Infinity, to: Infinity };
}

export interface TimedTrade {
  confirmTime: number;
  entryTime: number | null;
}

/** When a trade happened, unix ms: its fill, or the confirmation candle for an order that never filled. */
export const tradeTimeMs = (t: TimedTrade) => (t.entryTime ?? t.confirmTime) * 1000;

export const inRange = (t: TimedTrade, r: { from: number; to: number }) => {
  const at = tradeTimeMs(t);
  return at >= r.from && at <= r.to;
};

/** What a preset's trades add up to in the shown period. */
export interface PresetTotals {
  open: number;
  /** What the open trades would make if closed now, after costs; null while the price of one of them is not known. */
  unrealized: number | null;
  /** Closed trades. */
  trades: number;
  wins: number;
  net: number;
  /** Its newest trade, unix ms (0 = none). */
  last: number;
}

export const NO_TOTALS: PresetTotals = { open: 0, unrealized: 0, trades: 0, wins: 0, net: 0, last: 0 };

const plus = (a: number | null, b: number | null) => (a == null || b == null ? null : a + b);

/**
 * Totals per preset id. `net` is null for a trade with no result yet; a win is a trade that made money after costs.
 * `unrealized` is an open trade's result at the last price: it never counts into net, trades or wins.
 */
export function totalsByPreset(trades: { id: string; at: number; open: boolean; net: number | null; unrealized?: number | null }[]): Map<string, PresetTotals> {
  const out = new Map<string, PresetTotals>();
  for (const t of trades) {
    const s = out.get(t.id) ?? { ...NO_TOTALS };
    if (t.open) {
      s.open++;
      s.unrealized = plus(s.unrealized, t.unrealized ?? null);
    }
    if (t.net != null) {
      s.trades++;
      s.net += t.net;
      if (t.net > 0) s.wins++;
    }
    s.last = Math.max(s.last, t.at);
    out.set(t.id, s);
  }
  return out;
}

export function sumTotals(list: Iterable<PresetTotals>): PresetTotals {
  const s = { ...NO_TOTALS };
  for (const t of list) {
    s.open += t.open;
    s.unrealized = plus(s.unrealized, t.unrealized);
    s.trades += t.trades;
    s.wins += t.wins;
    s.net += t.net;
    s.last = Math.max(s.last, t.last);
  }
  return s;
}

export interface NetRow {
  key: string;
  day: string;
  /** Unix ms. */
  at: number;
  net: number;
}

export interface ReviewStats {
  /** One point per closed trade, oldest first: its own net and the running total after it. */
  curve: (NetRow & { cum: number })[];
  /** Lowest running total (≤ 0) and the trade it was reached on. */
  low: number;
  lowKey: string | null;
  /** Largest fall from a running peak (≤ 0); the peak starts at 0. */
  maxDrawdown: number;
  wins: number;
  losses: number;
  /** Net and closed trades per session day. */
  days: Map<string, { net: number; trades: number }>;
}

/** Everything the overview draws, from the closed trades' net results. A trade at exactly 0 counts as neither. */
export function reviewStats(rows: NetRow[]): ReviewStats {
  const sorted = [...rows].sort((a, b) => a.at - b.at);
  const curve: ReviewStats['curve'] = [];
  const days: ReviewStats['days'] = new Map();
  let cum = 0;
  let peak = 0;
  let maxDrawdown = 0;
  let low = 0;
  let lowKey: string | null = null;
  let wins = 0;
  let losses = 0;
  for (const r of sorted) {
    cum += r.net;
    curve.push({ ...r, cum });
    peak = Math.max(peak, cum);
    maxDrawdown = Math.min(maxDrawdown, cum - peak);
    if (cum < low) {
      low = cum;
      lowKey = r.key;
    }
    if (r.net > 0) wins++;
    else if (r.net < 0) losses++;
    const d = days.get(r.day) ?? { net: 0, trades: 0 };
    days.set(r.day, { net: d.net + r.net, trades: d.trades + 1 });
  }
  return {
    curve,
    low,
    lowKey,
    maxDrawdown,
    wins,
    losses,
    days,
  };
}

/**
 * The weeks of a month ("2026-12") as rows of day strings, Monday first: five columns (Mon–Fri), or seven with
 * `weekend`. Days of the neighbouring months that share a week are included, so every row is full.
 */
export function calendarWeeks(month: string, weekend = false): string[][] {
  const first = Date.parse(`${month}-01T00:00:00Z`);
  const [y, m] = month.split('-').map(Number) as [number, number];
  const last = Date.UTC(y, m, 0);
  const cols = weekend ? 7 : 5;
  // Monday of the first week that has one of the month's shown weekdays
  let monday = first - ((new Date(first).getUTCDay() + 6) % 7) * DAY_MS;
  if (!weekend && new Date(first).getUTCDay() % 6 === 0) monday += 7 * DAY_MS;
  const weeks: string[][] = [];
  for (; monday <= last; monday += 7 * DAY_MS) {
    weeks.push(Array.from({ length: cols }, (_, i) => new Date(monday + i * DAY_MS).toISOString().slice(0, 10)));
  }
  return weeks;
}

/** The month before or after ("2026-12", +1 → "2027-01"). */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}

/** Axis ticks covering [lo, hi] in round steps (1/2/5 × 10ⁿ), about `count` of them, always including 0. */
export function niceTicks(lo: number, hi: number, count = 5): number[] {
  const min = Math.min(lo, 0);
  const max = Math.max(hi, 0);
  const span = max - min || 1;
  const raw = span / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5, 10].find((k) => k * pow >= raw) ?? 10) * pow;
  const ticks: number[] = [];
  for (let v = Math.floor(min / step) * step; v <= max + step * 0.5; v += step) ticks.push(Math.round(v / step) * step);
  if (ticks[ticks.length - 1]! < max) ticks.push(ticks[ticks.length - 1]! + step);
  return ticks;
}
