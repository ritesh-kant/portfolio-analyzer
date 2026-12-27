'use client';

import { useCallback, useEffect, useState } from 'react';
import type { BrokerSetup, BrokerSetupResponse } from '../../lib/broker/setup';
import { Dialog, button, link, primary } from './ui';

const STATE: Record<BrokerSetup['state'], { text: string; color: string }> = {
  connected: { text: 'Connected', color: 'text-[#26a69a]' },
  login: { text: 'Not signed in today', color: 'text-[#f5a623]' },
  keys: { text: 'Not set up', color: 'text-[#9598a1]' },
  problem: { text: 'Not connected', color: 'text-[#f7a1a8]' },
};

/** Which broker trades what, and whether each is connected. Keys are typed into a file on the Mac, never into the page. */
export function Brokers({ onClose }: { onClose: () => void }) {
  const [setup, setSetup] = useState<BrokerSetupResponse | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const check = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const r = await fetch('/api/broker/setup', { cache: 'no-store' });
      const body = (await r.json()) as BrokerSetupResponse & { error?: string };
      if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
      setSetup(body);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => void check(), [check]);

  return (
    <Dialog title="Brokers" onClose={onClose}>
      {error && <p role="alert" className="mt-3 text-[#f7a1a8]">The brokers could not be checked: {error}</p>}
      {!setup && !error && <p className="mt-3 text-[#9598a1]">Checking…</p>}
      {setup && (
        <>
          <ul className="mt-3 divide-y divide-[#2a2e39] border-y border-[#2a2e39]">
            {setup.brokers.map((b) => (
              <li key={b.id} className="py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[14px] font-semibold text-white">{b.name}</span>
                  <span className={STATE[b.state].color}>{STATE[b.state].text}</span>
                </div>
                <p className="mt-0.5 text-[#9598a1]">{b.trades}</p>
                {b.note && <p className={`mt-1 ${b.state === 'problem' ? 'text-[#f7a1a8]' : 'text-[#9598a1]'}`}>{b.note}</p>}
                {b.state === 'login' && <a href={`/api/broker/${b.id}/login?from=ar`} className={`${button} mt-2`}>Sign in to {b.name}</a>}
                {b.state === 'keys' && (setup.local ? (
                  <p className="mt-1 leading-relaxed text-[#b2b5be]">
                    To connect, add {b.keys.map((k, i) => <span key={k}>{i > 0 && ' and '}<code className="rounded bg-[#131722] px-1 py-0.5 text-[12px]">{k}</code></span>)} to <code className="rounded bg-[#131722] px-1 py-0.5 text-[12px]">apps/web/.env.local</code>, then check again.
                  </p>
                ) : <p className="mt-1 text-[#b2b5be]">Connect it from the app on your Mac.</p>)}
              </li>
            ))}
          </ul>
          <p className="mt-3 leading-relaxed text-[#9598a1]">
            Connecting does not start any trading: AR Strategy places no real orders from this page.
          </p>
        </>
      )}
      <div className="mt-5 flex items-center justify-end gap-3">
        <button type="button" disabled={busy} onClick={() => void check()} className={`${link} min-h-9 px-1 disabled:opacity-50`}>{busy && setup ? 'Checking…' : 'Check again'}</button>
        <button type="button" onClick={onClose} className={primary}>Done</button>
      </div>
    </Dialog>
  );
}
