/**
 * MCX non-agri futures hours (gold, silver, crude …), pure so the chart and the server share them. Open 09:00 IST;
 * close 23:30, or 23:55 while the US is on daylight saving (MCX follows it so the session covers the COMEX close:
 * assumed from the exchange's circulars, not read from a feed).
 */

export const MCX_OPEN_MIN = 9 * 60;

/** The nth (1-based) Sunday of a month (0-based), as a UTC date number. */
const nthSunday = (year: number, month: number, n: number) => {
  const first = new Date(Date.UTC(year, month, 1)).getUTCDay();
  return Date.UTC(year, month, 1 + ((7 - first) % 7) + (n - 1) * 7);
};

/** US daylight saving on `day` (YYYY-MM-DD): second Sunday of March up to the first Sunday of November. */
export function usDst(day: string): boolean {
  const t = Date.parse(`${day}T00:00:00Z`);
  const year = Number(day.slice(0, 4));
  return t >= nthSunday(year, 2, 2) && t < nthSunday(year, 10, 1);
}

/** The session's close, minutes after IST midnight. */
export const mcxCloseMinute = (day: string) => (usDst(day) ? 23 * 60 + 55 : 23 * 60 + 30);

/** HH:MM for a minute of the day. */
export const hhmmOf = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
