'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ArStrategyCfg } from '../../lib/tv/ar-strategy';
import type { PresetMarket } from '../../lib/tv/ar-presets';
import { type RecordedComparison, type RecordedInventory, recordedStats } from '../../lib/tv/recorded-futures';
import { type DayRange, downloadedText, rangeDays, recordedInventory, replaySessions, sessionsIn, sessionsStamp } from '../../lib/tv/recorded-run';
import { load, save } from '../../lib/tv/storage';
import { useReturn } from './use-return';

type Settings = Partial<ArStrategyCfg>;

export interface Replay {
  /** The last finished replay; kept (dimmed) while the next one runs. */
  items: RecordedComparison[] | null;
  /** `items` are of other settings or days than the ones on screen. */
  stale: boolean;
  running: boolean;
  done: number;
  total: number;
  error: string;
}

/** What a preset made in the chosen days, for the list on the left. */
export interface Tally {
  net: number;
  count: number;
  /** Share of the trades that made money, 0–1. */
  winRate: number;
}

const TALLIES = 'ar:tallies';
const MAX_TALLIES = 200;
/** The list of recordings is read again when the page is returned to after this long. */
const INVENTORY_MS = 10 * 60_000;
const NOTHING = { items: null, key: '', running: false, done: 0, total: 0, error: '' };

const hash = (text: string) => {
  let h = 5381;
  for (const ch of text) h = (Math.imul(h, 33) ^ ch.charCodeAt(0)) >>> 0;
  return h.toString(36);
};

const covered = (items: RecordedComparison[]) => items.filter((i): i is Extract<RecordedComparison, { a: unknown }> => 'a' in i);

/**
 * Replays the preset on screen (`b`) against the one it is compared with (`a`), again whenever either, the days or the
 * recordings change. When that is done, `others` (the rest of the list) are replayed two at a time to fill in their
 * totals: the server has every settled session cached, so only a first visit or an edited preset takes long.
 */
export function useReplay(market: PresetMarket, range: DayRange, a: Settings | null, b: Settings | null, others: Settings[]) {
  const [replay, setReplay] = useState<Omit<Replay, 'stale'> & { key: string }>(NOTHING);
  const [inventory, setInventory] = useState<Partial<Record<PresetMarket, RecordedInventory & { at: number }>>>({});
  const [again, setAgain] = useState({ n: 0, fresh: false });
  const usedAgain = useRef(0);

  const [tallies, setTallies] = useState<Record<string, Tally>>({});
  const talliesRef = useRef(tallies);
  useEffect(() => {
    // totals saved without a win rate (before 'v3') are left behind
    const saved = Object.fromEntries(Object.entries(load<Record<string, Tally>>(TALLIES, {})).filter(([k]) => k.startsWith('v3|')));
    talliesRef.current = { ...saved, ...talliesRef.current };
    setTallies(talliesRef.current);
  }, []);
  const note = useCallback((key: string, items: RecordedComparison[], side: 'a' | 'b') => {
    const { net, count, winRate } = recordedStats(covered(items).flatMap((i) => i[side]));
    const { [key]: _old, ...rest } = talliesRef.current;
    void _old;
    talliesRef.current = Object.fromEntries([...Object.entries(rest), [key, { net, count, winRate }] as const].slice(-MAX_TALLIES));
    setTallies(talliesRef.current);
    // a session still running changes all day: its totals last for this visit only
    save(TALLIES, Object.fromEntries(Object.entries(talliesRef.current).filter(([k]) => !k.includes('|live'))));
  }, []);

  // the recordings of this market, read when first needed and again on "Try again" / "Run again" or a later return
  const readInventory = useCallback(async (signal?: AbortSignal) => {
    const list = await recordedInventory(market, signal);
    if (!signal?.aborted) setInventory((all) => ({ ...all, [market]: { ...list, at: Date.now() } }));
  }, [market]);
  const listed = inventory[market];
  useReturn(() => {
    if (listed && Date.now() - listed.at > INVENTORY_MS) void readInventory().catch(() => {});
  });
  const sessions = listed ? sessionsIn(listed.sessions, range) : null;
  const days = rangeDays(range);
  const scope = sessions && `${market}|${range.mode === 'downloaded' ? 'downloaded|' : ''}${days.from}|${days.to}|${days.live ? `live${again.n}|` : ''}${sessionsStamp(sessions, listed!.version)}`;
  /** One set of settings over exactly these sessions. */
  const tallyKey = (cfg: Settings) => `v3|${scope}|${hash(JSON.stringify(cfg))}`;

  // another market's results are not "the previous run"
  useEffect(() => setReplay(NOTHING), [market]);

  const now = useRef({ sessions, others, tallyKey });
  now.current = { sessions, others, tallyKey };
  const aKey = JSON.stringify(a);
  const bKey = JSON.stringify(b);
  const othersKey = others.map(tallyKey).join();
  const mainKey = `${scope}|${aKey}|${bKey}|${again.n}`;

  useEffect(() => {
    if (!b) return;
    const ctl = new AbortController();
    const { sessions, tallyKey } = now.current;
    const run = async () => {
      setReplay((r) => ({ ...r, running: true, done: 0, total: sessions?.length ?? 0, error: '' }));
      try {
        if (!sessions) return await readInventory(ctl.signal); // the list arriving starts the replay
        const fresh = again.fresh && again.n !== usedAgain.current;
        usedAgain.current = again.n;
        const items = await replaySessions(sessions, a ?? b, b, {
          signal: ctl.signal,
          fresh,
          onProgress: (done) => !ctl.signal.aborted && setReplay((r) => ({ ...r, done })),
        });
        if (ctl.signal.aborted) return;
        note(tallyKey(b), items, 'b');
        if (a) note(tallyKey(a), items, 'a');
        setReplay({ items, key: mainKey, running: false, done: sessions.length, total: sessions.length, error: '' });
      } catch (e) {
        if (!ctl.signal.aborted) setReplay((r) => ({ ...r, running: false, error: e instanceof Error ? e.message : String(e) }));
      }
    };
    // edits come in bursts: replay once they pause
    const timer = setTimeout(() => void run(), 350);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the keys stand for the objects
  }, [mainKey]);

  const stale = replay.key !== mainKey;
  useEffect(() => {
    if (stale) return;
    const ctl = new AbortController();
    void (async () => {
      const { sessions, others, tallyKey } = now.current;
      const missing = others.filter((o) => !talliesRef.current[tallyKey(o)]);
      for (let i = 0; i < missing.length && !ctl.signal.aborted; i += 2) {
        const [x, y] = [missing[i]!, missing[i + 1] ?? missing[i]!];
        try {
          const items = await replaySessions(sessions!, x, y, { signal: ctl.signal });
          note(tallyKey(x), items, 'a');
          note(tallyKey(y), items, 'b');
        } catch {
          return; // the list keeps a dash; opening the preset replays it with its own message
        }
      }
    })();
    return () => ctl.abort();
  }, [stale, mainKey, othersKey, note]);

  return {
    /** The days downloaded from the exchange, in words; null = none, undefined = the list is not read yet. */
    downloaded: listed && downloadedText(listed.sessions),
    replay: useMemo<Replay>(() => ({ ...replay, stale }), [replay, stale]),
    tallyOf: (cfg: Settings): Tally | undefined => tallies[tallyKey(cfg)],
    /** Look for new recordings, keeping what is shown: only what changed is replayed (and a session still running). */
    refresh: async () => {
      if (replay.error || !listed) return setAgain((x) => ({ n: x.n + 1, fresh: false }));
      await readInventory();
      if (days.live) setAgain((x) => ({ n: x.n + 1, fresh: false }));
    },
    /** Replay again; `fresh` = without the server's saved results. */
    runAgain: (fresh = false) => {
      setInventory((all) => ({ ...all, [market]: undefined })); // a recording may have been added
      setAgain((x) => ({ n: x.n + 1, fresh }));
    },
  };
}
