'use client';

import Link from 'next/link';
import { Switch, link, tone } from '../../components/ar/ui';
import type { Preset } from '../../components/ar/use-ar-presets';
import type { PresetMarket } from '../../lib/tv/ar-presets';
import type { PresetTotals } from '../../lib/tv/ar-review';
import { focus, line, muted, panel, td, th } from './styles';
import { cash } from './trade-text';

/** One line of the preset table. */
export interface PresetRow {
  id: string;
  name: string;
  market: PresetMarket;
  /** When it was last applied (applying it again moves this); null = not live. */
  since: number | null;
  totals: PresetTotals;
  /** The saved preset, when it still exists: what its switch turns on. */
  preset?: Preset;
}

const shortDay = (ms: number) => new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });

/** Every preset with its all-time result and its live switch. Picking one narrows the results and the earlier trades to it. */
export function PresetTable({ rows, total, picked, currency, live, canTrade, busy, onPick, onSwitch }: {
  rows: PresetRow[];
  total: PresetTotals;
  picked: string | null;
  currency?: string;
  /** The live account: rows say when they were applied, and carry a switch. */
  live: boolean;
  canTrade: (market: PresetMarket) => boolean;
  busy: boolean;
  onPick: (id: string | null) => void;
  onSwitch: (row: PresetRow, on: boolean) => void;
}) {
  const cells = (t: PresetTotals) => (
    <>
      <td className={`${td} text-right`}>{t.trades}</td>
      <td className={`${td} text-right`}>{t.trades ? `${Math.round((100 * t.wins) / t.trades)}%` : '–'}</td>
      <td className={`${td} text-right font-bold ${t.trades ? tone(t.net) : ''}`}>{t.trades ? cash(t.net, currency) : '–'}</td>
    </>
  );
  return (
    <div className={`${panel} overflow-x-auto`}>
      <table className="w-full tabular-nums">
        <caption className="sr-only">Presets. Picking one shows only its results and earlier trades below.</caption>
        <thead>
          <tr className="border-b border-[#2a2e39]">
            <th scope="col" className={th}>Preset</th>
            <th scope="col" className={`${th} text-right`}>Trades</th>
            <th scope="col" className={`${th} text-right`}>Won</th>
            <th scope="col" className={`${th} text-right`}>Net</th>
            {live && <th scope="col" className={`${th} text-right`}>Live</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={line(picked === r.id)} onClick={() => onPick(picked === r.id ? null : r.id)}>
              <th scope="row" className={`${td} max-w-[190px] text-left font-semibold ${live && r.since == null ? muted : 'text-white'}`}>
                <button type="button" aria-current={picked === r.id ? 'true' : undefined} className={`${focus} block max-w-full truncate`} title={r.name}>{r.name}</button>
                {live && <span className={`block truncate text-[12px] font-normal ${muted}`}>{r.since != null ? `Live, last applied ${shortDay(r.since)}` : `Off, last trade ${shortDay(r.totals.last)}`}</span>}
              </th>
              {cells(r.totals)}
              {live && (
                <td className={`${td} text-right`} onClick={(e) => e.stopPropagation()}>
                  {(r.preset || r.since != null) && (
                    <Switch on={r.since != null} label={`${r.name} live`} disabled={busy || (r.since == null && !canTrade(r.market))} onChange={(on) => onSwitch(r, on)} />
                  )}
                </td>
              )}
            </tr>
          ))}
          <tr className={line(picked == null)} onClick={() => onPick(null)}>
            <th scope="row" className={`${td} text-left font-semibold text-white`}><button type="button" aria-current={picked == null ? 'true' : undefined} className={focus}>All presets</button></th>
            {cells(total)}
            {live && <td className={td} />}
          </tr>
        </tbody>
      </table>
      {live && !rows.some((r) => r.since != null) && (
        <p className={`border-t border-[#2a2e39] px-2.5 py-2.5 ${muted}`}>No preset is live. <Link href="/ar" className={link}>Choose one on AR Strategy</Link></p>
      )}
    </div>
  );
}
