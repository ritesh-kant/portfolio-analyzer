/**
 * NSE trading days. The holiday list is the same hand-maintained one the momentum scanner uses
 * (apps/signal-engine/src/news_trader/market_calendar.py) — known to be incomplete, so the trader ALSO treats the day
 * as closed when the feed reports NSE_FO not open and no trade has printed by 09:25 (`noDataBailout` in trader.ts).
 * Update both lists together when NSE publishes next year's calendar.
 */
const NSE_HOLIDAYS = new Set([
  // 2025
  '2025-02-19', '2025-03-14', '2025-03-31', '2025-04-10', '2025-04-14', '2025-04-18', '2025-05-01', '2025-08-15',
  '2025-08-27', '2025-10-02', '2025-10-24', '2025-10-27', '2025-11-05', '2025-12-25',
  // 2026
  '2026-01-26', '2026-03-03', '2026-03-20', '2026-04-03', '2026-04-14', '2026-05-01', '2026-08-15', '2026-09-14',
  '2026-10-02', '2026-10-20', '2026-11-08', '2026-11-10', '2026-12-25',
]);

/** Weekday and not a listed NSE holiday. `day` is YYYY-MM-DD (IST). */
export function isNseTradingDay(day: string): boolean {
  const dow = new Date(`${day}T12:00:00Z`).getUTCDay();
  return dow >= 1 && dow <= 5 && !NSE_HOLIDAYS.has(day);
}

/** The latest trading day strictly before `day`. */
export function previousTradingDay(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  for (let k = 0; k < 15; k++) {
    d.setUTCDate(d.getUTCDate() - 1);
    const s = d.toISOString().slice(0, 10);
    if (isNseTradingDay(s)) return s;
  }
  return day;
}

/**
 * Session clock, minutes after IST midnight. F&O trades past the cash market's 15:30: the NIFTY future's last 1-minute
 * candle was 15:39 every day 30 Sep–4 Dec 2026 and 15:44 from 7 Dec. The trader runs (and records ticks) to the later
 * close; nothing trades then (the strategy flattens at 15:15), the minutes are recorded for the chart's footprints.
 */
export const OPEN_MIN = 9 * 60 + 15;
export const CLOSE_MIN = 15 * 60 + 45;
/** The earliest F&O close seen (15:40): after it a silent feed may just be the market closed, so no reconnect. */
export const QUIET_FROM_MIN = 15 * 60 + 40;
