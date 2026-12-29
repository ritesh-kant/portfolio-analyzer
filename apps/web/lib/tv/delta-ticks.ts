import { gunzipSync } from 'node:zlib';
import type { ArchiveStore } from '../../ar-trader/archive.ts';
import { type RawTick, parseTicks } from './bigtrades.ts';
import type { DeltaServerStatus } from './delta-recorder.ts';
import { MAX_GAP_MS } from './tick-footprint.ts';

/**
 * What the recording server saved in S3 (apps/signal-engine/scripts/upload_delta_ticks.py), in the recorder's own lines:
 *   ticks/delta/<day>/DELTA_<symbol>.jsonl.gz            a finished day
 *   ticks/delta-live/<day>/DELTA_<symbol>/<ms>.jsonl.gz  a running one, a new piece every five minutes
 */
const DONE = 'ticks/delta/';
const LIVE = 'ticks/delta-live/';
const STATUS = 'ticks/delta-status.json';
const DAY_OF = /^ticks\/delta(?:-live)?\/(\d{4}-\d{2}-\d{2})\/(DELTA_[A-Z]{3,10})[./]/;
const LIST_REUSE_MS = 60_000;
/** Ticks kept in memory (~100 bytes each), so the running day is not fetched again at every look. */
const KEEP_TICKS = 1_500_000;

export const deltaFile = (key: string) => key.replace('|', '_');

type Span = [first: number, last: number];

/** The stretches recorded without a hole, by the footprint's own rule (tick-footprint.ts). */
function spans(ticks: RawTick[]): Span[] {
  const out: Span[] = [];
  let prev: RawTick | null = null;
  for (const k of ticks) {
    if (!prev || k.t - prev.t > MAX_GAP_MS || k.v < prev.v) out.push([k.t, k.t]);
    else out[out.length - 1]![1] = k.t;
    prev = k;
  }
  return out;
}

/**
 * Two recordings of one day as one: the server's, with this Mac's wherever the server has a hole (before it existed, a
 * restart, the minutes not saved yet). Every trade is in both while both record, so where one took over from the other
 * without a pause nothing is missing; anywhere else the volume counter falls, which is how the footprint knows a hole.
 */
export function joined(server: RawTick[], mac: RawTick[]): RawTick[] {
  if (!server.length || !mac.length) return server.length ? server : mac;
  const [ours, theirs] = [spans(server), spans(mac)];
  let at = 0;
  const extra = mac.filter((k) => {
    while (at < ours.length && ours[at]![1] < k.t) at += 1;
    return at === ours.length || k.t < ours[at]![0];
  });
  if (!extra.length) return server;
  const all = [...server, ...extra].sort((a, b) => a.t - b.t);
  const covers = (list: Span[]) => {
    let i = 0;
    return (from: number, to: number) => {
      while (i < list.length && list[i]![1] < to) i += 1;
      return i < list.length && list[i]![0] <= from;
    };
  };
  const [byServer, byMac] = [covers(ours), covers(theirs)];
  let v = 0;
  return all.map((k, i) => {
    const [a, b] = [byServer(all[i - 1]?.t ?? -Infinity, k.t), byMac(all[i - 1]?.t ?? -Infinity, k.t)];
    v = i && (a || b) ? v + k.q : i ? Math.min(k.q, v - 1e-6) : k.q;
    return { ...k, v };
  });
}

export class DeltaTickStore {
  private listed: { at: number; days: Promise<{ day: string; key: string }[]> } | null = null;
  private kept = new Map<string, { names: string; ticks: RawTick[] }>();

  private readonly s3: Pick<ArchiveStore, 'get' | 'list'>;

  constructor(s3: Pick<ArchiveStore, 'get' | 'list'>) {
    this.s3 = s3;
  }

  /** Every day the server has something of, oldest first. */
  days(now = Date.now()): Promise<{ day: string; key: string }[]> {
    if (this.listed && now - this.listed.at < LIST_REUSE_MS) return this.listed.days;
    const days = Promise.all([this.s3.list!(DONE), this.s3.list!(LIVE)]).then((lists) => {
      const found = new Set(lists.flat().flatMap((name) => {
        const m = DAY_OF.exec(name);
        return m ? [`${m[1]} ${m[2]!.replace('_', '|')}`] : [];
      }));
      return [...found].sort().map((id) => ({ day: id.slice(0, 10), key: id.slice(11) }));
    });
    this.listed = { at: now, days };
    days.catch(() => {
      this.listed = null;
    });
    return days;
  }

  /**
   * One day's ticks, [] when there are none. A finished day is one file; pieces beside it are from a server that was
   * replaced that day. Everything is put in the order it arrived.
   */
  async ticks(day: string, key: string): Promise<RawTick[]> {
    const file = deltaFile(key);
    const [whole, pieces] = await Promise.all([
      this.s3.list!(`${DONE}${day}/${file}.`),
      this.s3.list!(`${LIVE}${day}/${file}/`),
    ]);
    const names = [...whole, ...pieces.sort()];
    const id = `${day}/${file}`;
    const had = this.kept.get(id);
    if (had?.names === names.join()) return had.ticks;
    // a running day only grows: keep what is here and fetch the new pieces
    const old = had && had.names && names.join().startsWith(`${had.names},`) ? had : null;
    const fresh = old ? names.slice(old.names.split(',').length) : names;
    const parts: RawTick[][] = [];
    for (let i = 0; i < fresh.length; i += 24) {
      parts.push(...(await Promise.all(fresh.slice(i, i + 24).map(async (name) => {
        const gz = await this.s3.get(name);
        // listed a moment ago and gone now: the day has just been put together. The next look finds the whole of it
        if (!gz) throw new Error(`${name} is not in S3 any more`);
        return parseTicks(gunzipSync(gz).toString('utf8'));
      }))));
    }
    parts.sort((a, b) => (a[0]?.t ?? 0) - (b[0]?.t ?? 0));
    const ticks = old ? old.ticks.concat(...parts) : ([] as RawTick[]).concat(...parts);
    this.keep(id, names.join(), ticks);
    return ticks;
  }

  private keep(id: string, names: string, ticks: RawTick[]) {
    this.kept.delete(id);
    if (names) this.kept.set(id, { names, ticks });
    let total = 0;
    for (const [other, { ticks: t }] of [...this.kept].reverse()) {
      total += t.length;
      if (total > KEEP_TICKS && other !== id) this.kept.delete(other);
    }
  }

  async status(): Promise<DeltaServerStatus | null> {
    const body = await this.s3.get(STATUS);
    return body ? (JSON.parse(body.toString('utf8')) as DeltaServerStatus) : null;
  }
}
