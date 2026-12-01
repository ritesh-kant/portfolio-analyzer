'use client';

import { useEffect, useState } from 'react';
import {
  unpackSteps,
  volumeSteps,
  type PackedStep,
  type TickSeries,
} from '../../lib/tv/tick-footprint';
import { hasTickFiles } from '../../lib/tv/tick-recorder';

const EMPTY: TickSeries = volumeSteps([]);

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
        const res = await fetch(`/api/chart/ticks?symbol=${encodeURIComponent(symbol)}&view=steps`, {
          cache: 'no-store',
        });
        if (!res.ok || dead) return;
        const j = (await res.json()) as {
          steps?: PackedStep[];
          segments?: [number, number][];
          days?: string[];
        };
        if (dead) return;
        const steps = unpackSteps(j.steps ?? []);
        const segments = j.segments ?? [];
        const days = j.days ?? [];
        // Nothing recorded since the last pull: keep the same series, or the footprints and every reader of them
        // (stacked imbalances, the AR strategy) would rebuild every 5 s for nothing.
        setState((cur) =>
          cur.symbol === symbol &&
          cur.series.steps.length === steps.length &&
          JSON.stringify(cur.series.steps[cur.series.steps.length - 1]) === JSON.stringify(steps[steps.length - 1]) &&
          JSON.stringify(cur.series.segments) === JSON.stringify(segments) &&
          cur.days.join() === days.join()
            ? cur
            : { symbol, series: { steps, segments }, days },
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
