import { marginRate } from './recorded-capital.ts';
import type { RecordedSession, RecordedTrade } from './recorded-futures.ts';

/** The number columns of a recorded-trades table, and sorting by one of them. */

type Row = { session: RecordedSession; trade: RecordedTrade };

/** Everything bought or sold to open: one lot, or both where a second was taken at the target. */
const lotPrice = (t: RecordedTrade) => (t.entryPrice == null || t.qty == null ? null : (t.entryPrice + (t.add?.price ?? 0)) * t.qty);
const units = (t: RecordedTrade) => t.size ?? t.qty ?? null;

/** What each column shows, as a number; null = not known ("–"). */
export const COLUMNS = {
  /** Units bought or sold: a Delta trade is a part of a coin or ounce. */
  size: ({ trade }: Row) => (units(trade) == null ? null : units(trade)! * (trade.add ? 2 : 1)),
  price: ({ trade }: Row) => lotPrice(trade),
  /** The deposit (margin) of the trade; the "Money needed" card is the most of these open at one time. */
  deposit: ({ session, trade }: Row) => {
    const [price, rate] = [lotPrice(trade), marginRate(session)];
    return price == null || rate == null ? null : price * rate;
  },
  charges: ({ trade }: Row) => trade.cost ?? null,
  net: ({ trade }: Row) => trade.net,
};
export type SortColumn = keyof typeof COLUMNS;
/** Null = as the table comes, newest first. */
export type Sort = { by: SortColumn; dir: 'desc' | 'asc' } | null;

/** A click on a heading: highest first, then lowest first, then back to newest first. */
export const nextSort = (sort: Sort, by: SortColumn): Sort =>
  sort?.by !== by ? { by, dir: 'desc' } : sort.dir === 'desc' ? { by, dir: 'asc' } : null;

/** Equal trades keep their order; ones without the number come last both ways. */
export function sortTrades<T extends Row>(rows: T[], sort: Sort): T[] {
  if (!sort) return rows;
  const value = COLUMNS[sort.by];
  const sign = sort.dir === 'asc' ? 1 : -1;
  return [...rows].sort((x, y) => {
    const [a, b] = [value(x), value(y)];
    if (a == null || b == null) return Number(a == null) - Number(b == null);
    return sign * (a - b);
  });
}
