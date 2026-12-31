'use client';

import { useEffect, useState } from 'react';
import {
  unpackSteps,
  volumeSteps,
  type PackedStep,
  type TickSeries,
  type VolumeStep,
} from '../../lib/tv/tick-footprint';
import { loadTickDays } from '../../lib/tv/tick-days';
import { hasTickFiles } from '../../lib/tv/tick-recorder';

const EMPTY: TickSeries = volumeSteps([]);

type DaySteps = { steps?: PackedStep[]; segments?: [number, number][]; full?: [number, number][] };
/** A settled day's response is the same object every pull, so it is unpacked once. */
const unpacked = new WeakMap<DaySteps, VolumeStep[]>();
const stepsOf = (body: DaySteps) => {
  let hit = unpacked.get(body);
  if (!hit) {
    hit = unpackSteps(body.steps ?? []);
    unpacked.set(body, hit);
  }
  return hit;
};

/**
 * Volume per feed update recorded by capture_ticks.py for an NSE future or stock, or by capture_yahoo_futures_ticks.py
 * for NQ (see lib/tv/tick-footprint.ts), refreshed
 * every 5 s while `live`. Empty for every other symbol, or when nothing was recorded.
 */
export function useTickSteps(symbol: string, enabled: boolean, live: boolean) {
  const [state, setState] = useState<{ symbol: string; series: TickSeries; days: string[] }>({
    symbol: '',
    series: EMPTY,
    days: [],
  });
  const wanted = enabled && hasTickFiles(symbol);
  useEffect(() => {
    if (!wanted) return;
    let dead = false;
    const pull = async () => {
      try {
        // one request per day: past days come from the cache, only the list of days and today's are fetched again
        const { parts } = await loadTickDays<DaySteps>(symbol, 'steps');
        if (dead) return;
        const withTicks = parts.filter((p) => p.body.steps?.length);
        const steps = withTicks.flatMap((p) => stepsOf(p.body));
        const segments = withTicks.flatMap((p) => p.body.segments ?? []);
        const full = withTicks.flatMap((p) => p.body.full ?? p.body.segments ?? []);
        const days = withTicks.map((p) => p.day);
        // Nothing recorded since the last pull: keep the same series, or the footprints and every reader of them
        // (stacked imbalances, the AR strategy) would rebuild every 5 s for nothing.
        setState((cur) =>
          cur.symbol === symbol &&
          cur.series.steps.length === steps.length &&
          JSON.stringify(cur.series.steps[cur.series.steps.length - 1]) === JSON.stringify(steps[steps.length - 1]) &&
          JSON.stringify(cur.series.segments) === JSON.stringify(segments) &&
          JSON.stringify(cur.series.full) === JSON.stringify(full) &&
          cur.days.join() === days.join()
            ? cur
            : { symbol, series: { steps, segments, full }, days },
        );
      } catch {
        /* recorded ticks are optional; the footprint falls back to the 1-minute estimate */
      }
    };
    void pull();
    const id = live ? window.setInterval(pull, 5000) : 0;
    return () => {
      dead = true;
      if (id) window.clearInterval(id);
    };
  }, [wanted, symbol, live]);
  return wanted && state.symbol === symbol ? state : { symbol, series: EMPTY, days: [] as string[] };
}
