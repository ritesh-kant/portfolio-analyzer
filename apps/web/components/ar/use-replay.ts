'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ArStrategyCfg } from '../../lib/tv/ar-strategy';
import type { PresetMarket } from '../../lib/tv/ar-presets';
import { type RecordedComparison, type RecordedInventory, recordedStats } from '../../lib/tv/recorded-futures';
import { type DayRange, rangeDays, recordedInventory, replaySessions, sessionsIn } from '../../lib/tv/recorded-run';
import { load, save } from '../../lib/tv/storage';

type Settings = Partial<ArStrategyCfg>;

export interface Replay {
  /** The last finished replay; kept (dimmed) while the next one runs. */
  items: RecordedComparison[] | null;
  running: boolean;
  done: number;
  total: number;
  error: string;
}

/** What a preset made in the chosen days, for the list on the left. */
export interface Tally {
  net: number;
  count: number;
}

const TALLIES = 'ar:tallies';
const MAX_TALLIES = 200;

/** One set of settings over one set of days. */
export const tallyKey = (market: PresetMarket, range: DayRange, cfg: Settings) => {
  const { from, to, live } = rangeDays(range);
  let h = 5381;
  for (const ch of JSON.stringify(cfg)) h = (Math.imul(h, 33) ^ ch.charCodeAt(0)) >>> 0;
  return `${market}|${from}|${to}|${live ? 1 : 0}|${h.toString(36)}`;
};

const covered = (items: RecordedComparison[]) => items.filter((i): i is Extract<RecordedComparison, { a: unknown }> => 'a' in i);

/**
 * Replays the preset on screen (`b`) against the one it is compared with (`a`), again whenever either or the days
 * change. When that is done, `others` (the rest of the list) are replayed two at a time to fill in their totals: the
 * server has every settled session cached, so only a first visit or an edited preset takes long.
 */
export function useReplay(market: PresetMarket, range: DayRange, a: Settings | null, b: Settings | null, others: Settings[]) {
  const [replay, setReplay] = useState<Replay>({ items: null, running: false, done: 0, total: 0, error: '' });
  const [tallies, setTallies] = useState<Record<string, Tally>>({});
  const talliesRef = useRef(tallies);
  const inventory = useRef<Partial<Record<PresetMarket, RecordedInventory>>>({});
  const [again, setAgain] = useState({ n: 0, fresh: false });
  const usedAgain = useRef(0);

  useEffect(() => {
    const saved = load<Record<string, Tally>>(TALLIES, {});
    talliesRef.current = { ...saved, ...talliesRef.current };
    setTallies(talliesRef.current);
  }, []);
  const note = useCallback((key: string, items: RecordedComparison[], side: 'a' | 'b') => {
    const { net, count } = recordedStats(covered(items).flatMap((i) => i[side]));
    const { [key]: _old, ...rest } = talliesRef.current;
    void _old;
    talliesRef.current = Object.fromEntries([...Object.entries(rest), [key, { net, count }] as const].slice(-MAX_TALLIES));
    setTallies(talliesRef.current);
    save(TALLIES, talliesRef.current);
  }, []);

  // another market's results are not "the previous run"
  useEffect(() => setReplay({ items: null, running: false, done: 0, total: 0, error: '' }), [market]);

  const othersRef = useRef(others);
  othersRef.current = others;
  const rangeKey = JSON.stringify(range);
  const aKey = JSON.stringify(a);
  const bKey = JSON.stringify(b);
  const othersKey = others.map((o) => tallyKey(market, range, o)).join();
  const [mainDone, setMainDone] = useState('');
  const mainKey = `${market}|${rangeKey}|${aKey}|${bKey}|${again.n}`;

  useEffect(() => {
    if (!b) return;
    const ctl = new AbortController();
    const run = async () => {
      const fresh = again.fresh && again.n !== usedAgain.current;
      const refresh = again.n !== usedAgain.current;
      usedAgain.current = again.n;
      setReplay((r) => ({ ...r, running: true, done: 0, total: 0, error: '' }));
      try {
        if (refresh || !inventory.current[market]) inventory.current[market] = await recordedInventory(market, ctl.signal);
        if (ctl.signal.aborted) return;
        const sessions = sessionsIn(inventory.current[market]!.sessions, range);
        setReplay((r) => ({ ...r, total: sessions.length }));
        const items = await replaySessions(sessions, a ?? b, b, {
          signal: ctl.signal,
          fresh,
          onProgress: (done) => !ctl.signal.aborted && setReplay((r) => ({ ...r, done })),
        });
        if (ctl.signal.aborted) return;
        setReplay({ items, running: false, done: sessions.length, total: sessions.length, error: '' });
        note(tallyKey(market, range, b), items, 'b');
        if (a) note(tallyKey(market, range, a), items, 'a');
        setMainDone(mainKey);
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

  useEffect(() => {
    if (mainDone !== mainKey) return;
    const ctl = new AbortController();
    void (async () => {
      const sessions = sessionsIn(inventory.current[market]?.sessions ?? [], range);
      const missing = othersRef.current.filter((o) => !talliesRef.current[tallyKey(market, range, o)]);
      for (let i = 0; i < missing.length && !ctl.signal.aborted; i += 2) {
        const [x, y] = [missing[i]!, missing[i + 1] ?? missing[i]!];
        try {
          const items = await replaySessions(sessions, x, y, { signal: ctl.signal });
          note(tallyKey(market, range, x), items, 'a');
          note(tallyKey(market, range, y), items, 'b');
        } catch {
          return; // the list keeps a dash; opening the preset replays it with its own message
        }
      }
    })();
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the keys stand for the objects
  }, [mainDone, mainKey, othersKey]);

  return {
    replay,
    tallyOf: (cfg: Settings): Tally | undefined => tallies[tallyKey(market, range, cfg)],
    /** Replay again; `fresh` = without the server's saved results. */
    runAgain: (fresh = false) => setAgain((x) => ({ n: x.n + 1, fresh })),
    skipped: inventory.current[market]?.unidentified ?? 0,
  };
}
