'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ArStrategyCfg } from '../../lib/tv/ar-strategy';
import { type PresetMarket, presetId } from '../../lib/tv/ar-presets';

export interface Preset {
  name: string;
  market: PresetMarket;
  settings: Partial<ArStrategyCfg>;
  updatedAt: number;
}

/** What is live, as `/api/chart/ar-auto/live` answers. */
export interface LiveState {
  /** `outdated`: saved with other settings since it went live; `cfg` = the settings it trades with, sent only then. */
  lives: { name: string; market: PresetMarket; appliedAt: number; outdated: boolean; cfg?: Partial<ArStrategyCfg> }[];
  /** The "take new trades" switch. */
  enabled: boolean;
  /** 'one' = the trader's deployed version follows only the first live futures preset. */
  trader: 'several' | 'one';
  /** The version that last ran follows each preset's own choice at the target; false = it always takes the profit. */
  pastTarget: boolean;
  running: boolean;
  /** Markets the trader can trade. */
  traded: PresetMarket[];
}

export const idOf = (p: Pick<Preset, 'name' | 'market'>) => presetId(p.name, p.market);

const PRESETS = '/api/chart/ar-auto/presets';
const LIVE = '/api/chart/ar-auto/live';

async function api<T = unknown>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { cache: 'no-store', headers: { 'Content-Type': 'application/json' }, ...init });
  const body = (await r.json().catch(() => ({}))) as { error?: string };
  if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
  return body as T;
}

/** The saved presets of both markets and which are live. Every change goes to the server first, then shows here. */
export function useArPresets() {
  const [presets, setPresets] = useState<Preset[] | null>(null);
  const [live, setLiveState] = useState<LiveState | null>(null);
  const [error, setError] = useState('');

  // a read that started before a change was made would put the old list back
  const changes = useRef(0);

  /** Reads both again; answers what went wrong, or ''. */
  const reload = useCallback(async (): Promise<string> => {
    const before = changes.current;
    try {
      const [p, l] = await Promise.all([api<{ presets: Preset[] }>(PRESETS), api<LiveState>(LIVE)]);
      if (changes.current !== before) return '';
      // the server lists them by last save: one already shown keeps its place
      setPresets((shown) => {
        const place = new Map((shown ?? []).map((x, i) => [idOf(x), i] as const));
        return [...p.presets].sort((x, y) => (place.get(idOf(x)) ?? Infinity) - (place.get(idOf(y)) ?? Infinity) || 0);
      });
      setLiveState(l);
      setError('');
      return '';
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      setError(text);
      return text;
    }
  }, []);
  useEffect(() => void reload(), [reload]);

  /** Save (or overwrite) a preset; `rename` = the name it had. */
  const save = async (preset: Omit<Preset, 'updatedAt'>, rename?: string) => {
    changes.current++;
    await api(PRESETS, { method: 'POST', body: JSON.stringify({ ...preset, rename }) });
    const next: Preset = { ...preset, updatedAt: Date.now() };
    const old = rename ? presetId(rename, preset.market) : idOf(next);
    setPresets((list) => {
      const all = list ?? [];
      return all.some((p) => idOf(p) === old) ? all.map((p) => (idOf(p) === old ? next : p)) : [...all, next];
    });
    // a live preset saved with other settings now differs from what is trading
    if (live?.lives.some((l) => presetId(l.name, l.market) === idOf(next))) setLiveState(await api<LiveState>(LIVE));
  };
  const remove = async (preset: Preset) => {
    changes.current++;
    await api(`${PRESETS}?name=${encodeURIComponent(preset.name)}&market=${preset.market}`, { method: 'DELETE' });
    setPresets((list) => (list ?? []).filter((p) => idOf(p) !== idOf(preset)));
  };
  const setLive = async (preset: Pick<Preset, 'name' | 'market'>, on: boolean) => {
    changes.current++;
    setLiveState(await api<LiveState>(LIVE, { method: 'POST', body: JSON.stringify({ name: preset.name, market: preset.market, on }) }));
  };

  return { presets, live, error, reload, save, remove, setLive };
}

export type ArPresets = ReturnType<typeof useArPresets>;
