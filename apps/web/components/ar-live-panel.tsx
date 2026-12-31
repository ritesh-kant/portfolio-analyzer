'use client';

import { useCallback, useEffect, useState } from 'react';
import type { LiveControl } from '../ar-trader/broker/guards';
import { type LiveLimits, loosened } from '../ar-trader/broker/limits';
import type { LiveStatus } from '../ar-trader/broker/store';
import { ArLiveLimits, limitsLine } from './ar-live-limits';

interface LiveView extends Pick<LiveControl, 'mode' | 'kill' | 'halt' | 'limits'> {
  armed: { preset: string | null } | null;
  status: LiveStatus | null;
  /** The futures the trader follows. */
  markets: string[];
  now: number;
  trades: { key: string; symbol: string; dir: string; qty: number; state: string; entry: number | null; exit: number | null; net: number | null; why: string }[];
}

const inr = (v: number) => `${v < 0 ? '−' : ''}₹${Math.abs(Math.round(v)).toLocaleString('en-IN')}`;
const URL = '/api/chart/ar-auto/broker';

const istMinute = (ms: number) => Math.floor((ms + 19_800_000) / 60_000) % 1440;

/** The state of real (or shadow) orders, the kill switch and the guardrails. `onMode` hears whether real orders are on. */
export function ArLivePanel({ onMode }: { onMode?: (mode: LiveControl['mode']) => void }) {
  const [v, setV] = useState<LiveView | null>(null);
  const [error, setError] = useState('');
  const [sure, setSure] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState('');

  /** Null = done (and shown); else what went wrong. */
  const call = useCallback(async (init?: RequestInit): Promise<string | null> => {
    try {
      const res = await fetch(URL, { cache: 'no-store', ...init });
      const body = (await res.json()) as LiveView & { error?: string };
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      setV(body);
      setError('');
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  }, []);
  const load = useCallback(async (init?: RequestInit) => {
    const e = await call(init);
    if (e) setError(e);
  }, [call]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [load]);
  const mode = v?.mode;
  useEffect(() => {
    if (mode) onMode?.(mode);
  }, [mode, onMode]);

  const post = (body: object): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const act = (action: 'kill' | 'disarm') => {
    setSure(false);
    void load(post({ action }));
  };
  if (!v) return error ? <section className="ar-panel p-4 text-sm" aria-label="Real orders"><p className="ar-limit-error" role="alert">Real orders: {error}</p></section> : null;
  const save = async (limits: LiveLimits, seen: LiveLimits) => {
    const disarms = v.armed != null && loosened(seen, limits).length > 0;
    const e = await call(post({ action: 'limits', limits, seen }));
    if (e) return e;
    setEditing(false);
    setSaved(disarms ? 'Guardrails saved. No new trades until you approve the day again (pnpm ar:live arm).' : 'Guardrails saved.');
    return null;
  };
  const held = v.trades.some((t) => t.state === 'active');
  const off = v.mode === 'off';
  const alive = v.status != null && v.now - v.status.at < 20_000;
  const real = v.mode === 'live';
  const line = v.kill ? `Killed: ${v.kill.why}` : off ? 'Nothing is sent to Zerodha' : !alive ? 'The trader is not running' : (v.status!.block ?? 'Ready to trade');
  const guardrails = editing ? (
    <ArLiveLimits
      limits={v.limits} markets={v.markets} armed={v.armed != null} onSave={save} onClose={() => setEditing(false)}
      closesNow={(l) => held && ((v.status?.net ?? 0) <= -l.maxLossDay || istMinute(v.now) >= l.hardFlat)}
    />
  ) : (
    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
      <p className="ar-muted min-w-0 flex-1 basis-80"><strong>Guardrails</strong> {limitsLine(v.limits)}</p>
      <button type="button" className="ar-control" onClick={() => { setSaved(''); setEditing(true); }}>Edit guardrails</button>
    </div>
  );
  const savedNote = saved ? <p className="ar-up mt-2" role="status">{saved}</p> : null;
  // nothing at the broker: one quiet line, with the guardrails behind it
  if (off && !held && !v.kill) {
    return (
      <details className="ar-muted text-[13px]">
        <summary className="w-fit cursor-pointer">Real orders are off</summary>
        <section className="ar-panel mt-2 p-4" aria-label="Real orders">
          <p>Nothing is sent to Zerodha. When real orders are turned on, they follow one preset (the first live one) within these guardrails.</p>
          {error ? <p className="ar-limit-error mt-2" role="alert">{error}</p> : null}
          {guardrails}
          {savedNote}
        </section>
      </details>
    );
  }
  return (
    <section className="ar-panel p-4 text-sm" aria-label="Real orders">
      <div className="flex flex-wrap items-center gap-3">
        <strong className={real ? 'text-rose-800' : undefined}>{off ? 'Real orders are off' : real ? 'REAL ORDERS · Zerodha' : 'Shadow orders (simulated)'}</strong>
        <span role="status">{line}</span>
        {v.status && !off ? <span className="ar-muted">{v.status.trades} trade(s) · {v.status.open} open · {inr(v.status.net)} after charges · day limit {inr(-v.limits.maxLossDay)}</span> : null}
        <span className="ml-auto flex gap-2">
          {v.armed && !v.kill ? <button type="button" className="ar-control" onClick={() => act('disarm')}>No new entries</button> : null}
          {off && !held ? null : sure ? (
            <>
              <button type="button" className="ar-control ar-kill" onClick={() => act('kill')}>Yes, close everything</button>
              <button type="button" className="ar-control" onClick={() => setSure(false)}>Cancel</button>
            </>
          ) : (
            <button type="button" className="ar-control ar-kill" onClick={() => setSure(true)}>Kill switch</button>
          )}
        </span>
      </div>
      {error ? <p className="mt-2 text-rose-800" role="alert">{error}. If this was the kill switch, close the positions in the Kite app.</p> : null}
      {v.kill && held && !alive ? (
        <p className="mt-2 text-rose-800" role="alert">The trader is not running, so nothing is closing these positions: close them in the Kite app.</p>
      ) : null}
      {v.trades.length ? (
        <ul className="mt-3 space-y-1">
          {v.trades.map((t) => (
            <li key={t.key}>
              {t.symbol} {t.dir} {t.qty} · {t.state}{t.entry != null ? ` · ${t.entry.toFixed(2)} → ${t.exit?.toFixed(2) ?? '…'}` : ''}{t.net != null ? ` · ${inr(t.net)}` : ''} <span className="ar-muted">{t.why}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {guardrails}
      {savedNote}
    </section>
  );
}
