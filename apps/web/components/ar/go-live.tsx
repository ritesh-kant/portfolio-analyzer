'use client';

import type { ArStrategyCfg } from '../../lib/tv/ar-strategy';
import { untestedLive } from '../../lib/tv/ar-shared';
import { SETTING } from '../tv/strategy-tester-panel';
import { Dialog, button, plural, primary } from './ui';
import { type LiveState, type Preset, idOf } from './use-ar-presets';

const futuresOf = (live: LiveState | null) => live?.lives.filter((l) => l.market === 'futures') ?? [];

/** Said once a preset is switched off. The version deployed before several could be live falls back to the chart's settings. */
export const offNote = (live: LiveState | null, p: Pick<Preset, 'name' | 'market'>) =>
  live?.trader === 'one' && p.market === 'futures' && futuresOf(live).length === 1
    ? `“${p.name}” is off. The trader now deployed then trades the chart’s settings: turn off “Take new trades” on AR auto to stop it.`
    : `“${p.name}” is off. It takes no new trades; an open one is managed to its exit.`;

/** Asked before a preset starts paper trading. */
export function GoLive({ preset, settings, unsaved, live, busy, onGo, onClose }: {
  preset: Pick<Preset, 'name' | 'market'>;
  settings: Partial<ArStrategyCfg>;
  /** The settings on screen are not saved yet: going live saves them first. */
  unsaved?: boolean;
  live: LiveState | null;
  busy: boolean;
  onGo: () => void;
  onClose: () => void;
}) {
  const first = futuresOf(live)[0];
  const untested = untestedLive(settings);
  return (
    <Dialog title={`Paper trade “${preset.name}” live?`} onClose={onClose}>
      <p className="mt-2 leading-relaxed">
        It trades every {preset.market === 'stocks' ? 'stock' : 'future'} from the next confirmed setup, in its own paper account. Presets already live keep running.
      </p>
      {live && !live.enabled && <p className="mt-2 text-[#f5a623]">“Take new trades” is off on AR auto, so nothing is traded until you turn it on.</p>}
      {live?.trader === 'one' && first && idOf(first) !== idOf(preset) && (
        <p className="mt-2 text-[#f5a623]">The trader now deployed follows only {first.name}. This one starts once the new version is deployed.</p>
      )}
      {untested.length > 0 && (
        <details className="mt-2 text-[#b2b5be]">
          <summary className="cursor-pointer">{plural(untested.length, 'setting')} not run live before</summary>
          <p className="mt-1">{untested.map((k) => SETTING[k as keyof ArStrategyCfg] ?? k).join(', ')}.</p>
        </details>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onClose} className={button}>Cancel</button>
        <button type="button" disabled={busy} onClick={onGo} className={primary}>{unsaved ? 'Save and go live' : 'Go live'}</button>
      </div>
    </Dialog>
  );
}
