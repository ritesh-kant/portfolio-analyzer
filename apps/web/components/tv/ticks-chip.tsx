'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  chipState,
  isMcxKey,
  isTickRecordable,
  type ChipState,
  type TickRecordStatus,
} from '../../lib/tv/tick-recorder';
import { FooterPopover } from './footer-popover';

/**
 * Bottom-bar chip for NSE and MCX futures and NSE stocks: is the live feed being recorded (it feeds the footprint, see
 * lib/tv/tick-footprint.ts), with a button that starts or stops the recorder (/api/chart/ticks/record). Hidden for
 * other symbols and when the app is not running locally.
 */

const COLOR: Record<ChipState, string> = {
  recording: '#089981',
  waiting: '#2962ff',
  stalled: '#f23645',
  idle: '#ffb74d',
  closed: '#787b86',
};

function dayLabel(iso: string): string {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${iso}T00:00:00Z`),
  );
}

export function TicksChip({ symbol }: { symbol: string }) {
  const [status, setStatus] = useState<TickRecordStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const eligible = isTickRecordable(symbol);

  useEffect(() => {
    setStatus(null);
    setError(null);
    if (!eligible) return;
    let dead = false;
    const pull = () =>
      fetch(`/api/chart/ticks/record?symbol=${encodeURIComponent(symbol)}`, { cache: 'no-store' })
        .then((r) => (r.ok ? (r.json() as Promise<TickRecordStatus>) : null))
        .then((s) => {
          if (s && !dead) setStatus(s);
        })
        .catch(() => {});
    void pull();
    const id = window.setInterval(pull, 15_000);
    return () => {
      dead = true;
      window.clearInterval(id);
    };
  }, [symbol, eligible]);

  const act = useCallback(
    async (method: 'POST' | 'DELETE') => {
      setBusy(true);
      setError(null);
      try {
        const r = await fetch('/api/chart/ticks/record', {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ symbol }),
        });
        const s = (await r.json()) as TickRecordStatus & { error?: string };
        if (s.clock) setStatus(s);
        if (!r.ok) setError(s.error ?? `HTTP ${r.status}`);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    },
    [symbol],
  );

  if (!eligible || !status?.available || !status.key) return null;

  const state = chipState(status);
  const labels: Record<ChipState, string> = {
    recording: 'Recording ticks',
    waiting: 'Recorder ready',
    stalled: 'Ticks stalled',
    idle: 'Ticks off',
    closed: 'Ticks off',
  };
  const label = error ? 'Tick recorder error' : labels[state];
  const lastDay = status.days.at(-1);
  const canStart = (state === 'idle' || state === 'stalled') && status.clock.canRecord && !status.running;
  const canStop = status.running;

  return (
    <FooterPopover label={label} description={`Tick recorder: ${label}`} color={error ? '#f23645' : COLOR[state]}>
      {error && <p role="alert" className="break-words text-[#ff8a8a]">{error}</p>}
      {state === 'waiting' && <p>Waiting for the {isMcxKey(status.key) ? '09:00' : '09:15'} IST open.</p>}
      {state === 'stalled' && <p>The recorder is running. No updates arrived in the last minute.</p>}
      {state === 'closed' && <p>Recording is closed for this session.</p>}
      <dl className="space-y-1 tabular-nums">
        <div className="flex justify-between gap-2">
          <dt className="text-[#b2b5be]">Updates today</dt>
          <dd>{status.updatesToday.toLocaleString()}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-[#b2b5be]">Recorded days</dt>
          <dd>{status.days.length}{lastDay ? ` · last ${dayLabel(lastDay)}` : ''}</dd>
        </div>
      </dl>
      {canStart || canStop ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => void act(canStop ? 'DELETE' : 'POST')}
          className="rounded border border-[#363a45] px-1.5 py-0.5 text-[11px] font-medium text-[#b2b5be] transition-colors hover:bg-[#2a2e39] hover:text-white disabled:opacity-50"
          title={canStop ? 'Stop recording this symbol' : `Record this symbol's feed until ${status.until}`}
        >
          {busy ? 'Updating…' : canStop ? 'Stop recording' : `Record until ${status.until} IST`}
        </button>
      ) : null}
      <details className="text-[#b2b5be]">
        <summary className="cursor-pointer text-[#d1d4dc]">About tick recording</summary>
        <p className="mt-1">
          The footprint uses recorded Upstox volume at roughly one-second intervals. Buy and sell sides are inferred
          from quotes and price moves. Recording stops at {status.until} IST and uses a shared Upstox connection.
        </p>
        {status.days.length > 0 && <p className="mt-1">Dates recorded {status.days.join(', ')}</p>}
      </details>
      {status.log && (state === 'stalled' || error || state === 'idle') && (
        <details>
          <summary className="cursor-pointer">Recorder log</summary>
          <pre className="mt-1 whitespace-pre-wrap break-words text-[11px] text-[#b2b5be]">{status.log}</pre>
        </details>
      )}
    </FooterPopover>
  );
}
