import { createHash } from 'node:crypto';
import type { RecordedSession } from './recorded-futures.ts';

/**
 * Where a replay result is kept in Mongo (`ar_compare_cache`). The deployed site and a local server use the same key for
 * the same strategy code, so a preset replayed on one is there at once on the other. A result that depends on ticks only
 * this Mac has goes under a key of its own: the site could not work it out, and must not show it as its own.
 */
const CACHE_SCHEMA = 1;

export const cacheKey = (version: string, id: string, macOnly: boolean) =>
  createHash('sha1').update(`${CACHE_SCHEMA}|${version}|${macOnly ? 'mac|' : ''}${id}`).digest('hex');

const DAY_MS = 86_400_000;

/**
 * Whether this session's replay reads ticks only this Mac has, recorded or imported (`files`: '<day>/<file name>'): its own, or those of
 * the week before, where its previous session is. Gamma needs no check: this Mac's is only read with such ticks.
 */
export function readsMacTicks({ day, key }: Pick<RecordedSession, 'day' | 'key'>, files: Set<string>): boolean {
  const name = `${key.replace('|', '_')}.jsonl`;
  for (let back = 0; back <= 7; back += 1) {
    const file = `${new Date(Date.parse(day) - back * DAY_MS).toISOString().slice(0, 10)}/${name}`;
    if (files.has(file) || files.has(`${file}.gz`)) return true; // .gz: imported from Delta's files (import_delta_history.py)
  }
  return false;
}
