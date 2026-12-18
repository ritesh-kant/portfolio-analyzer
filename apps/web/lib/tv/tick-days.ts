/**
 * Loading the chart's recorded ticks one day at a time (app/api/chart/ticks): a past day never changes, so it is
 * fetched once per page (and kept by the browser's HTTP cache across reloads: the route sends it as cacheable for a
 * year); every pull after that asks only for the list of days and today's, and today's is revalidated (`no-cache` +
 * ETag), so an unchanged day costs a 304 with no body. Before 2026-12-18 every 5-second pull
 * re-downloaded all 30 days (~5 MB for one stock future).
 */

/** Bump when a day's response changes shape: the browser keeps past days under URLs that include it. */
export const TICKS_FORMAT = 1;

export type TickView = 'steps' | 'trades';

interface TickIndex {
  days: string[];
  /** The server's IST date: days before it are settled. */
  today: string;
}

const base = (symbol: string, view: TickView) =>
  `/api/chart/ticks?symbol=${encodeURIComponent(symbol)}${view === 'steps' ? '&view=steps' : ''}`;

/** Settled days already fetched this page, by URL (parsed once; the browser's cache covers reloads). */
const settled = new Map<string, Promise<unknown>>();
const SETTLED_LIMIT = 400;

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

function settledDay<T>(url: string): Promise<T> {
  let hit = settled.get(url);
  if (!hit) {
    // the default cache mode: a day the browser already has is not fetched again
    hit = json<T>(url);
    hit.catch(() => settled.delete(url));
    settled.set(url, hit);
    if (settled.size > SETTLED_LIMIT) settled.delete(settled.keys().next().value!);
  }
  return hit as Promise<T>;
}

/**
 * Every recorded day of `symbol` for this view (oldest first), each day's response as the route sends it.
 * A day that fails to load is left out, so one bad day never hides the rest.
 */
export async function loadTickDays<T>(symbol: string, view: TickView): Promise<{ days: string[]; parts: { day: string; body: T }[] }> {
  const index = await json<TickIndex>(`${base(symbol, view)}&index=1`, { cache: 'no-store' });
  const parts = await Promise.all(
    index.days.map(async (day): Promise<{ day: string; body: T } | null> => {
      const url = `${base(symbol, view)}&day=${day}&v=${TICKS_FORMAT}`;
      try {
        const body: T = day < index.today ? await settledDay<T>(url) : await json<T>(url, { cache: 'no-cache' });
        return { day, body };
      } catch {
        return null;
      }
    }),
  );
  const ok = parts.filter((p): p is { day: string; body: T } => p != null);
  return { days: ok.map((p) => p.day), parts: ok };
}
