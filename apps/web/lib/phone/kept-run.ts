import { isDeltaKey } from '../tv/delta-market.ts';
import type { RecordedComparison, RecordedSession } from '../tv/recorded-futures.ts';
import type { Run, RunTrade } from './presets.ts';

/**
 * A preset's replay as kept between visits, session by session, so a new recorded day replays that day only. Pure.
 */
export interface KeptRun {
  /** The strategy code that worked it out: another version starts over. */
  version: string;
  /** `sessionKey` of every session replayed, with or without trades. */
  done: string[];
  /** Sessions that could not be replayed (a failed fetch), and when: tried again after a while. */
  failed: string[];
  at: number;
  /** Sessions replayed while they were still running, and when: not done, their trades are replaced by the next replay. */
  live?: Record<string, number>;
  trades: RunTrade[];
}

const RETRY_MS = 10 * 60_000;
/** Skips that are an answer, not a failure (`lasting` in recorded-futures.server.ts). */
const EMPTY = ['No recorded ticks', 'No full 5-minute candles covered by ticks'];

export const sessionKey = (s: Pick<RecordedSession, 'day' | 'key'>) => `${s.day}:${s.key}`;

/** The sessions still to replay for a kept run (none kept, or by other code: all of them). */
export function missing(kept: KeptRun | undefined, sessions: RecordedSession[], version: string, nowMs: number): RecordedSession[] {
  if (kept?.version !== version) return sessions;
  const have = new Set([...kept.done, ...(nowMs - kept.at < RETRY_MS ? kept.failed : [])]);
  return sessions.filter((s) => !have.has(sessionKey(s)));
}

/** `kept` with the answers of one side of a replay put in; sessions no longer in `sessions` are dropped. `running` = the answered sessions that had not ended. */
export function withAnswers(kept: KeptRun | undefined, sessions: RecordedSession[], lines: RecordedComparison[], side: 'a' | 'b', version: string, nowMs: number, running: ReadonlySet<string> = new Set()): KeptRun {
  const old = kept?.version === version ? kept : undefined;
  const now = new Set(sessions.map(sessionKey)), fresh = new Set(lines.map((l) => sessionKey(l.session)));
  const stays = (k: string) => now.has(k) && !fresh.has(k);
  const ended = lines.filter((l) => !running.has(sessionKey(l.session)));
  const live = Object.fromEntries([...Object.entries(old?.live ?? {}).filter(([k]) => stays(k)), ...[...running].filter((k) => fresh.has(k)).map((k) => [k, nowMs] as const)]);
  const bad = (l: RecordedComparison) => 'skipped' in l && !EMPTY.includes(l.skipped);
  return {
    version,
    at: nowMs,
    done: [...(old?.done ?? []).filter(stays), ...ended.filter((l) => !bad(l)).map((l) => sessionKey(l.session))],
    failed: [...(old?.failed ?? []).filter(stays), ...ended.filter(bad).map((l) => sessionKey(l.session))],
    ...(Object.keys(live).length ? { live } : {}),
    trades: [
      ...(old?.trades ?? []).filter((t) => stays(sessionKey(t))),
      ...lines.flatMap((l) => ('skipped' in l ? [] : l[side].map((t) => ({ at: t.entry, day: l.session.day, key: l.session.key, net: t.net, source: t.source, ...(isDeltaKey(l.session.key) ? { full: t } : {}) })))),
    ],
  };
}

/** What the phone shows of it: the days it covers (a day counts once any of its sessions is in). */
export function runOfKept(kept: KeptRun): Run {
  return { days: [...new Set([...kept.done, ...kept.failed, ...Object.keys(kept.live ?? {})].map((k) => k.slice(0, 10)))].sort(), trades: kept.trades };
}
