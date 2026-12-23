import { createHash } from 'node:crypto';
import type { RecordedSession } from './recorded-futures.ts';

/**
 * Where a replay result is kept in Mongo (`ar_compare_cache`). The deployed site and a local server use the same key for
 * the same strategy code, so a preset replayed on one is there at once on the other. A result that depends on files only
 * this Mac has goes under a key of its own: the site could not work it out, and must not show it as its own.
 */
const CACHE_SCHEMA = 1;

export const cacheKey = (version: string, id: string, macOnly: boolean) =>
  createHash('sha1').update(`${CACHE_SCHEMA}|${version}|${macOnly ? 'mac|' : ''}${id}`).digest('hex');

/** The files of this Mac that a replay may read besides the trader's own data. */
export interface MacFiles {
  /** Its own tick recordings, '<day>/<file name>'. */
  ticks: Set<string>;
  /** Its own gamma snapshot files ('NIFTY1_.NFO.jsonl'). */
  gamma: string[];
}

const DAY_MS = 86_400_000;

/** Whether this session's replay reads such a file: its ticks, those of the week before (its previous session), or gamma of its underlying. */
export function readsMacFiles({ day, key, market }: RecordedSession, files: MacFiles): boolean {
  const name = `${key.replace('|', '_')}.jsonl`;
  for (let back = 0; back <= 7; back += 1) {
    if (files.ticks.has(`${new Date(Date.parse(day) - back * DAY_MS).toISOString().slice(0, 10)}/${name}`)) return true;
  }
  // 'NIFTY1_.NFO' and 'NIFTY26DECFUT.NFO' are NIFTY's; 'NIFTYNXT501_.NFO' is not
  return files.gamma.some((file) => file.startsWith(market) && /^\d/.test(file.slice(market.length)));
}
