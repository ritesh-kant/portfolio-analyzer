import { useState } from 'react';
import type { RefusalKey } from '../../lib/tv/ar-strategy';
import type { ConfirmedLocation, FunnelRow } from '../../lib/tv/recorded-futures';
import type { LocationSource } from '../../lib/tv/ar-strategy';
import { LocationTag } from './location-tag';

/** "20" with the share of the stage before it in grey beside it. */
function Stage({ value, of }: { value: number; of?: number }) {
  return (
    <>
      {value}
      {of ? <span className="ml-1 text-[11px] text-[#787b86]">{Math.round((100 * value) / of)}%</span> : null}
    </>
  );
}

/** What stopped a confirmed location, in the words of the checks. */
const REFUSALS: Record<RefusalKey, string> = {
  stack: 'no stacked imbalance at the fill',
  trend: 'against the 4h / 1h trend',
  sideways: '4h sideways',
  choppy: 'choppy day',
  volume: 'low volume',
  data: 'too few candles to read the market',
  room: 'no room to a target',
  reward: 'reward ÷ risk too low',
  location: 'zone rule (e.g. inside the value area)',
  time: 'outside the trade window or flat time',
  order: 'pull-back order never filled',
  busy: 'already in another trade',
};

const refusalList = (refused: FunnelRow['refused']) =>
  (Object.entries(refused) as [RefusalKey, number][]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);

const HEADS: { text: string; title: string }[] = [
  { text: 'Reached', title: 'Locations price got to and the strategy watched, counted once per session however often price tested them.' },
  { text: 'Footprint confirmed', title: 'Locations where, at least once, the footprint showed the other side failing and the delta flipping our way. Click a number to list them.' },
  { text: 'Trades', title: 'Trades taken (a location can give more than one). Each also passed the trend, the room to the target, reward ÷ risk and the stack check.' },
  { text: 'Won', title: 'Taken trades that made money after costs.' },
  { text: 'Lost', title: 'Taken trades that lost money (or broke even) after costs.' },
];

const SOURCE_NAMES: Record<LocationSource, string> = { fib: 'Fib zone', gamma: 'Gamma level', session: 'Previous-session level' };
const money = (n: number) => `${n < 0 ? '−' : '+'}₹${Math.abs(Math.round(n)).toLocaleString('en-IN')}`;

type View = { source: LocationSource | 'all'; why: 'all' | RefusalKey };

/** A count that opens the list of those locations (underlined so it reads as clickable, nothing else changes). */
function Open({ active, onClick, title, children }: { active: boolean; onClick: () => void; title: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={active}
      className={`underline decoration-dotted underline-offset-2 hover:text-white ${active ? 'text-[#7ea4ff]' : ''}`}
    >
      {children}
    </button>
  );
}

/**
 * The variant's locations by technique, one row each: where they drop out, then how the taken ones ended. A confirmed
 * count (or a reason under the table) opens the list of those locations, each one clickable to open it on the chart.
 */
export function LocationFunnel({ rows, locations, when, onOpen }: {
  rows: FunnelRow[];
  locations: ConfirmedLocation[];
  when: (location: ConfirmedLocation) => string;
  onOpen: (location: ConfirmedLocation) => void;
}) {
  const [view, setView] = useState<View | null>(null);
  if (!rows.length) return null;
  const total = rows.reduce(
    (sum, r) => ({ reached: sum.reached + r.reached, confirmed: sum.confirmed + r.confirmed, taken: sum.taken + r.taken, won: sum.won + r.won, lost: sum.lost + r.lost }),
    { reached: 0, confirmed: 0, taken: 0, won: 0, lost: 0 },
  );
  const refused: FunnelRow['refused'] = {};
  for (const r of rows) for (const [k, n] of Object.entries(r.refused) as [RefusalKey, number][]) refused[k] = (refused[k] ?? 0) + n;
  const refusals = refusalList(refused);
  const stopped = refusals.reduce((sum, [, n]) => sum + n, 0);
  const toggle = (next: View) => setView(view && view.source === next.source && view.why === next.why ? null : next);
  const shown = view
    ? locations.filter((l) => (view.source === 'all' || l.source === view.source) && (view.why === 'all' || l.outcome === view.why))
    : [];
  const heading = view
    ? `${view.source === 'all' ? 'All techniques' : SOURCE_NAMES[view.source]} · ${view.why === 'all' ? 'every confirmed location' : `stopped by ${REFUSALS[view.why]}`}`
    : '';
  return (
    <div className="mt-4 max-w-[720px]">
      <h4 className="text-[12px] font-semibold">Where setups drop out</h4>
      <p className="mb-1 text-[11px] text-[#787b86]">
        {'The variant\u2019s locations by the technique that found them, each counted once a session. Hover a heading for what it counts; click a confirmed number to list them.'}
      </p>
      <table className="w-full tabular-nums">
        <thead><tr className="text-[12px] text-[#9598a1]">
          <th scope="col" className="px-2 py-1 text-left font-normal">Location</th>
          {HEADS.map((h) => <th key={h.text} scope="col" title={h.title} className="px-2 py-1 text-right font-normal">{h.text}</th>)}
        </tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.source} className="border-t border-[#2a2e39]">
              <th scope="row" className="px-2 py-1.5 text-left font-normal"><LocationTag source={r.source} /></th>
              <td className="px-2 py-1.5 text-right"><Stage value={r.reached} /></td>
              <td className="px-2 py-1.5 text-right">
                <Open active={view?.source === r.source && view.why === 'all'} onClick={() => toggle({ source: r.source, why: 'all' })} title="List these locations">
                  {r.confirmed}
                </Open>
                <span className="ml-1 text-[11px] text-[#787b86]">{r.reached ? Math.round((100 * r.confirmed) / r.reached) : 0}%</span>
              </td>
              <td className="px-2 py-1.5 text-right" title={refusalList(r.refused).map(([k, n]) => `${n} ${REFUSALS[k]}`).join('\n') || undefined}>
                <Stage value={r.taken} />
              </td>
              <td className={`px-2 py-1.5 text-right ${r.won ? 'text-[#26a69a]' : 'text-[#787b86]'}`}>{r.won}</td>
              <td className={`px-2 py-1.5 text-right ${r.lost ? 'text-[#f23645]' : 'text-[#787b86]'}`}>{r.lost}</td>
            </tr>
          ))}
        </tbody>
        {rows.length > 1 && (
          <tfoot>
            <tr className="border-t-2 border-[#2a2e39] font-medium">
              <th scope="row" className="px-2 py-1.5 text-left font-medium">All</th>
              <td className="px-2 py-1.5 text-right"><Stage value={total.reached} /></td>
              <td className="px-2 py-1.5 text-right">
                <Open active={view?.source === 'all' && view.why === 'all'} onClick={() => toggle({ source: 'all', why: 'all' })} title="List these locations">
                  {total.confirmed}
                </Open>
                <span className="ml-1 text-[11px] text-[#787b86]">{total.reached ? Math.round((100 * total.confirmed) / total.reached) : 0}%</span>
              </td>
              <td className="px-2 py-1.5 text-right"><Stage value={total.taken} /></td>
              <td className="px-2 py-1.5 text-right text-[#26a69a]">{total.won}</td>
              <td className="px-2 py-1.5 text-right text-[#f23645]">{total.lost}</td>
            </tr>
          </tfoot>
        )}
      </table>
      {stopped > 0 && (
        <p className="mt-1.5 text-[11px] text-[#9598a1]" title="Each confirmed location that did not become a trade, by the check that stopped it last. Click a reason to list them; hover a row's Trades number for that technique alone.">
          <span className="text-[#787b86]">Confirmed but not traded ({stopped}), stopped by:</span>{' '}
          {refusals.map(([k, n], i) => (
            <span key={k}>
              {i > 0 ? ' · ' : ''}
              <Open active={view?.source === 'all' && view.why === k} onClick={() => toggle({ source: 'all', why: k })} title={`List the ${n} stopped by this`}>
                <span className="text-[#d1d4dc]">{n}</span> {REFUSALS[k]}
              </Open>
            </span>
          ))}
        </p>
      )}
      {view && (
        <div className="mt-2 rounded border border-[#2a2e39] bg-[#161a25]">
          <div className="flex items-center justify-between gap-2 border-b border-[#2a2e39] px-2 py-1 text-[11px] text-[#9598a1]">
            <span>{heading} · {shown.length}</span>
            <span className="flex gap-2">
              {view.why !== 'all' && <button type="button" className="hover:text-white" onClick={() => setView({ source: view.source, why: 'all' })}>All reasons</button>}
              <button type="button" className="hover:text-white" onClick={() => setView(null)}>Close</button>
            </span>
          </div>
          <div className="max-h-[260px] overflow-y-auto">
            <table className="w-full text-[12px] tabular-nums">
              <tbody>
                {shown.map((l, i) => (
                  <tr key={`${l.session.key}:${l.session.day}:${l.source}:${l.dir}:${l.where}:${i}`} className="border-t border-[#2a2e39] first:border-t-0 hover:bg-[#1e222d]">
                    <td className="whitespace-nowrap px-2 py-1">
                      <button type="button" onClick={() => onOpen(l)} title="Open on the chart" className="text-left hover:text-white">{when(l)}</button>
                    </td>
                    <td className="px-2 py-1">{l.session.market}</td>
                    <td className="px-2 py-1 text-[#b2b5be]">{l.dir}</td>
                    <td className="max-w-[240px] px-2 py-1" title={l.where}>
                      <div className="flex items-center gap-1 whitespace-nowrap">
                        <LocationTag source={l.source} />
                        <span className="truncate text-[#9598a1]">{l.where.replace(/^(gamma level|session level)\s*/, '')}</span>
                      </div>
                    </td>
                    <td className="px-2 py-1 text-right" title={l.note}>
                      {l.outcome === 'traded'
                        ? <span className={(l.net ?? 0) > 0 ? 'text-[#26a69a]' : 'text-[#f23645]'}>Traded {money(l.net ?? 0)}</span>
                        : <span className="text-[#b2b5be]">{REFUSALS[l.outcome]}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
