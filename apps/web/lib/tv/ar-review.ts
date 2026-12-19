/**
 * The /ar-auto review page's own arithmetic, kept free of React and of imports so `node --test` can run it: the
 * period filter (week / month / all / a custom range that is remembered per account), the list of moments a strategy
 * went live (to start a custom range from), the running-P&L curve with its drawdown and win/loss sums, and the month
 * grid of the daily P&L calendar. All clock maths is on the IST clock, like the rest of the page.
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

export interface Deployment {
  /** The preset's name; null = the chart's own settings. */
  name: string | null;
  at: number;
  /** 'live' = the exact moment the current preset was made live; 'first-trade' = the first trade booked under it. */
  kind: 'live' | 'first-trade' | 'start';
}

/**
 * Moments to start a custom range from, newest first: when the current preset went live (exact), the first trade
 * booked under each earlier run of a preset (trades before 2026-12-17 carry no preset and start no run), and the
 * account's first trade.
 */
export function deployments(
  trades: (TimedTrade & { preset?: string | null })[],
  live: { name: string; appliedAt: number } | null | undefined,
): Deployment[] {
  const sorted = [...trades].sort((a, b) => tradeTimeMs(a) - tradeTimeMs(b));
  const out: Deployment[] = [];
  let prev: string | null | undefined;
  for (const t of sorted) {
    if (t.preset === undefined) continue;
    if (t.preset !== prev) out.push({ name: t.preset, at: tradeTimeMs(t), kind: 'first-trade' });
    prev = t.preset;
  }
  const runs = live ? out.filter((d) => !(d.name === live.name && d.at >= live.appliedAt)) : out;
  if (live) runs.push({ name: live.name, at: live.appliedAt, kind: 'live' });
  const first = sorted[0];
  if (first) runs.push({ name: null, at: tradeTimeMs(first), kind: 'start' });
  return runs.sort((a, b) => b.at - a.at);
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
  /** Net won ÷ net lost; null with no losing trade. */
  profitFactor: number | null;
  avgWin: number | null;
  avgLoss: number | null;
  expectancy: number | null;
  /** Net and closed trades per session day. */
  days: Map<string, { net: number; trades: number }>;
  greenDays: number;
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
  let won = 0;
  let lost = 0;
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
    if (r.net > 0) {
      wins++;
      won += r.net;
    } else if (r.net < 0) {
      losses++;
      lost -= r.net;
    }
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
    profitFactor: lost > 0 ? won / lost : null,
    avgWin: wins ? won / wins : null,
    avgLoss: losses ? -lost / losses : null,
    expectancy: sorted.length ? cum / sorted.length : null,
    days,
    greenDays: [...days.values()].filter((d) => d.net > 0).length,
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

/** "1h 10m", "45m", "2d 3h": how long a trade was held. */
export function holdText(seconds: number): string {
  const min = Math.max(0, Math.round(seconds / 60));
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  if (h < 24) return min % 60 ? `${h}h ${min % 60}m` : `${h}h`;
  return h % 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${Math.floor(h / 24)}d`;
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
