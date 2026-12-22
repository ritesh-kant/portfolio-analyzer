'use client';

import { useEffect, useState } from 'react';
import type { BookedTrade } from '../../ar-trader/core';
import { readShared } from '../../lib/tv/ar-shared';
import { AR_STRATEGY_DEFAULTS, type ArStrategyCfg } from '../../lib/tv/ar-strategy';

interface ReplayJob {
  running: boolean;
  day: string | null;
  days: string[];
  done: string[];
  failed: string[];
  /** Days with no recorded ticks, not replayed in a ticks-only run (absent from an older server). */
  skipped?: string[];
  log: string[];
  finishedAt: number | null;
  error?: string;
}

/** "gamma off · low volume 1×": the two settings the chart's AR panel switches, in words. */
function settingsText(c: Partial<ArStrategyCfg> | null | undefined): string {
  const gamma = c?.gamma ?? AR_STRATEGY_DEFAULTS.gamma;
  const vol = c?.minVolume ?? AR_STRATEGY_DEFAULTS.minVolume;
  return `gamma ${gamma === 'off' ? 'off' : gamma === 'levels' ? 'on' : 'targets only'} · low volume ${vol ? `below ${vol}×` : 'off'}`;
}

/** Which footprints confirmed a replay: 1-minute estimates (exploration) or recorded ticks only (the live rule). */
const footprintText = (f: ArStrategyCfg['footprint'] | undefined) =>
  f === 'estimates' ? 'footprint: 1-minute estimates confirm' : 'footprint: recorded ticks only';

/**
 * The replay account's settings bar: what the replays were run with, what this browser's chart has now, and a button
 * that re-runs every replayed session with the chart's switch and settings (POST /api/chart/ar-auto/replay).
 */
export function ReplayBar({ trades, onDone }: { trades: BookedTrade[]; onDone: () => void }) {
  const [job, setJob] = useState<ReplayJob | null>(null);
  const [chart, setChart] = useState<Partial<ArStrategyCfg> | null>(null);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  // the live rule by default (recorded ticks only, the user's call 2026-11-30); a day nobody recorded then books nothing
  const [footprint, setFootprint] = useState<ArStrategyCfg['footprint']>('ticks');
  useEffect(() => {
    setChart(readShared());
    fetch('/api/chart/ar-auto', { cache: 'no-store' })
      .then((r) => r.json() as Promise<{ control?: { enabled: boolean } }>)
      .then((r) => setEnabled(r.control?.enabled ?? null))
      .catch(() => setEnabled(null));
    fetch('/api/chart/ar-auto/replay', { cache: 'no-store' })
      .then((r) => r.json() as Promise<ReplayJob>)
      .then(setJob)
      .catch(() => {});
  }, []);
  const running = !!job?.running;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      fetch('/api/chart/ar-auto/replay', { cache: 'no-store' })
        .then((r) => r.json() as Promise<ReplayJob>)
        .then((j) => {
          setJob(j);
          if (!j.running) onDone();
        })
        .catch(() => {});
    }, 2000);
    return () => clearInterval(timer);
  }, [running, onDone]);
  const start = () => {
    const shared = readShared();
    setChart(shared);
    setJob((j) => ({ ...(j ?? { days: [], done: [], failed: [], log: [], finishedAt: null, day: null }), running: true, error: undefined }));
    fetch('/api/chart/ar-auto/replay', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shared, footprint }),
    })
      .then(async (r) => {
        const body = (await r.json()) as ReplayJob & { error?: string };
        if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
        setJob(body);
      })
      .catch((e: unknown) => setJob((j) => ({ ...(j as ReplayJob), running: false, error: e instanceof Error ? e.message : String(e) })));
  };
  // what the replays on file were run with: the settings stored with their newest trade
  const last = [...trades].sort((a, b) => b.day.localeCompare(a.day))[0];
  const usedText = last ? `${settingsText(last.settings)} · ${footprintText(last.settings.footprint)}` : null;
  // a browser that never opened the chart with the AR Strategy has no settings of its own: the re-run then uses the
  // service's stored settings (the last chart that posted them)
  const chartText = chart ? settingsText(chart) : null;
  const differs = usedText != null && chartText != null && usedText !== `${chartText} · ${footprintText(footprint)}`;
  return (
    <div className="ar-panel px-4 py-3 text-[13px]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <p>
            <span className="text-ink/55">Replays on this page were run with: </span>
            <span className="font-semibold">{usedText ?? '—'}</span>
          </p>
          <p>
            <span className="text-ink/55">Your chart now: </span>
            <span className={`font-semibold ${differs ? 'text-amber-700' : ''}`}>
              {chartText ?? 'not opened in this browser (a re-run uses the service’s stored settings)'}
            </span>
            <span className="text-ink/55"> · auto paper switch {enabled == null ? '—' : enabled ? 'on' : 'off (a replay would book nothing)'}</span>
            {differs ? <span className="text-amber-700"> · different: re-run to match</span> : null}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Replay footprint source"
          value={footprint}
          disabled={running}
          onChange={(e) => setFootprint(e.target.value as ArStrategyCfg['footprint'])}
          className="ar-control max-w-full"
          title="Which footprints may confirm a replayed trade. 'Recorded ticks only' (the live rule) replays just the days the live trader recorded, from their ticks, and skips the rest (clearing their trades). '1-minute estimates' replays every day, for exploration."
        >
          <option value="ticks">Footprint: recorded ticks only (live rule)</option>
          <option value="estimates">Footprint: 1-minute estimates (exploration)</option>
        </select>
        <button
          type="button"
          disabled={running}
          onClick={start}
          className="ar-control ar-primary"
          title="Replays every session on this page again with the switch and AR settings your chart has now"
        >
          {running ? `Replaying ${job?.day ?? '…'} (${(job?.done.length ?? 0) + (job?.failed.length ?? 0) + (job?.skipped?.length ?? 0) + 1} of ${job?.days.length || '…'})` : 'Re-run with my chart’s settings'}
        </button>
        </div>
      </div>
      {job?.error ? <p className="mt-1 text-rose-800">{job.error}</p> : null}
      {!running && job?.finishedAt ? (
        <p className="mt-1 text-ink/55">
          Last re-run: {job.done.length} of {job.days.length} sessions replayed
          {job.skipped?.length ? (
            <span title={job.skipped.join(', ')}> · {job.skipped.length} skipped: no recorded ticks (their trades cleared)</span>
          ) : null}
          {job.failed.length ? <span className="text-rose-800"> · failed: {job.failed.join(', ')}</span> : null}
          {job.log.some((l) => /token needs refreshing/.test(l)) ? <span className="text-rose-800"> · the Upstox access token needs refreshing</span> : null}
        </p>
      ) : null}
    </div>
  );
}
