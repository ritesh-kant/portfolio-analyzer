'use client';

import type { ArStrategyCfg } from '../../lib/tv/ar-strategy';
import { refusedLive, untestedLive } from '../../lib/tv/ar-shared';
import { SETTING } from '../tv/setting-names';
import { Dialog, button, caution, plural, primary } from './ui';
import { type LiveState, type Preset, idOf } from './use-ar-presets';

const futuresOf = (live: LiveState | null) => live?.lives.filter((l) => l.market === 'futures') ?? [];

/** Said once a preset is switched off. The version deployed before several could be live falls back to the chart's settings. */
export const offNote = (live: LiveState | null, p: Pick<Preset, 'name' | 'market'>) =>
  live?.trader === 'one' && p.market === 'futures' && futuresOf(live).length === 1
    ? `“${p.name}” is off. The trader now deployed then trades the chart’s settings: turn off “Take new trades” on AR auto to stop it.`
    : `“${p.name}” is off. It takes no new trades; an open one is managed to its exit.`;

export const appliedOn = (ms: number) =>
  new Date(ms).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** Asked before the version a live preset trades with is replaced by the one saved since. */
export function UpdateLive({ preset, running, changed, unsaved, live, busy, onGo, onClose }: {
  preset: Preset;
  /** The version live now. */
  running: LiveState['lives'][number] | undefined;
  /** What differs, live → saved. */
  changed: string[];
  /** There are edits on screen that are not in the saved version. */
  unsaved: boolean;
  live: LiveState | null;
  busy: boolean;
  onGo: () => void;
  onClose: () => void;
}) {
  const untested = untestedLive(preset.settings);
  const refused = refusedLive(preset.settings);
  return (
    <Dialog title={`Replace the live version of “${preset.name}”?`} onClose={onClose}>
      <p className="mt-2 leading-relaxed">
        The live trader switches {running ? `from the version of ${appliedOn(running.appliedAt)} ` : ''}to the one saved {appliedOn(preset.updatedAt)}, within about 10 seconds if it is running.
      </p>
      {running?.cfg && changed.length > 0 && (
        <div className="mt-3">
          <h3 className="font-semibold text-white">{plural(changed.length, 'setting')} will change</h3>
          <ul className="mt-1.5 max-h-48 space-y-1 overflow-auto rounded-md bg-[#131722] px-3 py-2 text-[12px]">
            {changed.map((c) => <li key={c}>{c}</li>)}
          </ul>
        </div>
      )}
      <p className="mt-3 leading-relaxed">
        Only setups confirmed after the switch use the new settings. A trade already open keeps the settings it was taken with until it exits.
      </p>
      {unsaved && <p className="mt-2 text-[#f5a623]">Your unsaved changes are not included. Save them first if you want them live.</p>}
      {live && !live.enabled && <p className="mt-2 text-[#f5a623]">“Take new trades” is off on AR auto, so nothing is traded until you turn it on.</p>}
      {refused ? <p className="mt-2 text-[#f5a623]">{refused}</p> : untested.length > 0 && <Untested keys={untested} />}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onClose} className={button}>Cancel</button>
        <button type="button" disabled={busy || refused != null} onClick={onGo} className={caution}>Replace live version</button>
      </div>
    </Dialog>
  );
}

function Untested({ keys }: { keys: string[] }) {
  return (
    <details className="mt-2 text-[#b2b5be]">
      <summary className="cursor-pointer">{plural(keys.length, 'setting')} not run live before</summary>
      <p className="mt-1">{keys.map((k) => SETTING[k as keyof ArStrategyCfg] ?? k).join(', ')}.</p>
    </details>
  );
}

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
  const refused = refusedLive(settings);
  return (
    <Dialog title={`Paper trade “${preset.name}” live?`} onClose={onClose}>
      <p className="mt-2 leading-relaxed">
        It trades every {preset.market === 'stocks' ? 'stock' : 'future'} from the next confirmed setup, in its own paper account. Presets already live keep running.
      </p>
      {live && !live.enabled && <p className="mt-2 text-[#f5a623]">“Take new trades” is off on AR auto, so nothing is traded until you turn it on.</p>}
      {live?.trader === 'one' && first && idOf(first) !== idOf(preset) && (
        <p className="mt-2 text-[#f5a623]">The trader now deployed follows only {first.name}. This one starts once the new version is deployed.</p>
      )}
      {refused ? <p className="mt-2 text-[#f5a623]">{refused}</p> : untested.length > 0 && <Untested keys={untested} />}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onClose} className={button}>Cancel</button>
        <button type="button" disabled={busy || refused != null} onClick={onGo} className={primary}>{unsaved ? 'Save and go live' : 'Go live'}</button>
      </div>
    </Dialog>
  );
}
