'use client';

import { useCallback, useEffect, useState } from 'react';
import { DELTA_MARKETS } from '../../lib/tv/delta-market';
import { type DeltaRecorderStatus, LATE_S, RECORDED_STOCKS, serverProblem, worstDelay } from '../../lib/tv/delta-recorder';
import { Switch } from './ui';

const URL = '/api/chart/ticks/delta';
const count = new Intl.NumberFormat('en-IN');
const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });

type Source = Pick<DeltaRecorderStatus, 'tokensConnected' | 'yahooConnected' | 'markets' | 'stocks'>;

/** What the page says about the real stocks, and whether it needs attention. */
function stockNote(s: Source): [text: string, warn: boolean] {
  if (!s.tokensConnected) return ['Connecting to Delta again…', true];
  if (!s.yahooConnected) return ['Connecting to Yahoo again…', true];
  const late = worstDelay(s.stocks);
  if (late == null) return ['For testing later. Real stocks trade in US hours.', false];
  if (late > LATE_S) return [`Real stocks arrive ${Math.round(late / 60) || 1} min late: good for backtests only`, true];
  return [`Real stocks arrive ${late.toFixed(0)} s after the trade`, false];
}

/**
 * The recorder of Bitcoin, Ether, gold and five US stocks: what the server on AWS has of today. The switch to record on
 * this Mac shows only when that server has a problem or cannot be read, and while the Mac records, so it can be stopped.
 */
export function DeltaRecorder() {
  const [status, setStatus] = useState<DeltaRecorderStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const send = useCallback(async (method: 'GET' | 'POST' | 'DELETE') => {
    const r = await fetch(URL, { method, cache: 'no-store' });
    const body = (await r.json()) as DeltaRecorderStatus & { error?: string };
    if (body.markets) setStatus(body);
    if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
  }, []);
  useEffect(() => {
    const pull = () => void (document.hidden ? null : send('GET').catch(() => {}));
    pull();
    const id = window.setInterval(pull, 10_000);
    return () => window.clearInterval(id);
  }, [send]);

  if (!status) return null;
  const { server } = status;
  if (!status.available && !server) return <p className="px-3.5 pb-3 text-[12px] leading-snug text-[#9598a1]">Bitcoin, Ether, gold and US stocks are recorded on your Mac. Open this page there to test on them.</p>;
  const problem = server && serverProblem(server);
  // the server's numbers while it works: it never sleeps
  const from: Source | null = server && !(problem && status.running)
    ? { tokensConnected: !!server.tokensConnected, yahooConnected: !!server.yahooConnected, markets: server.markets ?? {}, stocks: server.stocks ?? {} }
    : status.running ? status : null;
  const [note, warn] = from && !problem ? stockNote(from) : ['', false];
  const flip = async (on: boolean) => {
    setBusy(true);
    setError('');
    try {
      await send(on ? 'POST' : 'DELETE');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-label="Recorder" className="mb-3 border-b border-[#2a2e39] px-3.5 pb-3 text-[12px] text-[#9598a1]">
      <div className="flex items-center justify-between">
        <h2 className="text-[14px] font-semibold text-white">Recorder</h2>
        {!server && <Switch on={status.running} label="Record Bitcoin, Ether, gold and US stocks" disabled={busy} onChange={(on) => void flip(on)} />}
      </div>
      {server && (
        <p role="status" className={`mt-1 leading-snug ${problem ? 'text-[#f5a623]' : ''}`}>
          {problem ? `${problem}. Last saved ${clock.format(server.savedAt)}.` : `Recording on AWS day and night. Last saved ${clock.format(server.savedAt)}.`}
        </p>
      )}
      {!server && <p role="status" className={`mt-1 leading-snug ${status.running && !status.connected ? 'text-[#f5a623]' : ''}`}>
        {busy ? (status.running ? 'Stopping…' : 'Starting…')
          : !status.running ? 'Off. Trades made now are missed for good.'
            : status.connected ? 'Recording live trades while this Mac is awake' : 'Connecting to Delta again…'}
      </p>}
      {from && (
        <dl className="mt-1.5 space-y-0.5 tabular-nums">
          {DELTA_MARKETS.map((m) => (
            <div key={m.symbol} className="flex justify-between"><dt>{m.name}</dt><dd>{count.format(from.markets[m.symbol]?.trades ?? 0)} trades today</dd></div>
          ))}
        </dl>
      )}
      {from && (
        <>
          <table className="mt-2.5 w-full tabular-nums">
            <caption className="sr-only">US stock trades recorded today</caption>
            <thead>
              <tr className="[&>th]:pb-0.5 [&>th]:font-normal">
                <th scope="col" className="text-left text-[#d1d4dc]">US stocks</th>
                <th scope="col" className="text-right">Delta token</th>
                <th scope="col" className="text-right">Real stock</th>
              </tr>
            </thead>
            <tbody>
              {RECORDED_STOCKS.map((s) => (
                <tr key={s.ticker} className="[&>td]:py-px [&>td]:text-right">
                  <th scope="row" className="text-left font-normal">{s.name}</th>
                  <td>{count.format(from.markets[s.token]?.trades ?? 0)}</td>
                  <td>{count.format(from.stocks[s.ticker]?.trades ?? 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {note && <p className={`mt-1 leading-snug ${warn ? 'text-[#f5a623]' : ''}`}>{note}</p>}
        </>
      )}
      {server && status.available && (problem || status.running) && (
        <div className="mt-2.5 flex items-center justify-between text-[#d1d4dc]">
          <span>{busy ? (status.running ? 'Stopping…' : 'Starting…') : 'Record on this Mac'}</span>
          <Switch on={status.running} label="Record on this Mac" disabled={busy} onChange={(on) => void flip(on)} />
        </div>
      )}
      {error && <p role="alert" className="mt-1.5 leading-snug text-[#f7a1a8]">{error}</p>}
    </section>
  );
}
