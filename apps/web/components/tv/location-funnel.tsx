import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { RefusalKey } from '../../lib/tv/ar-strategy';
import type { ConfirmedLocation, FunnelRow } from '../../lib/tv/recorded-futures';
import type { LocationSource } from '../../lib/tv/ar-strategy';
import { CounterTag, LocationTag, MtfBiasTag, TurnTags, ValueBiasTag } from './location-tag';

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
export const REFUSALS: Record<RefusalKey, string> = {
  stack: 'no stacked imbalance at the fill',
  trend: 'against the 4h / 1h trend',
  value: 'against value migration',
  mtf: 'timeframes do not agree with it',
  used: '4h trend mostly given back',
  vwap: 'wrong side of the day’s VWAP',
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

/** What each check means, in plain words, for the popup. */
const EXPLAIN: Record<RefusalKey, string> = {
  stack: 'The footprint flipped our way, but the fill candle did not show a stack of three or more imbalanced price rows in our direction, which this variant requires before it enters.',
  trend: 'The 4h (or 1h) trend runs against this direction, and the variant does not trade against the trend.',
  value: 'Value was stepping the other way (a long while value steps down, a short while it steps up), and the variant blocks trades against value migration.',
  mtf: 'The multi-timeframe bias was on: the lower timeframes (5m, 15m, 30m) and the higher ones (1h, 4h, day, week) must both point this way, and at least one group did not, or did not have enough candles to say.',
  used: 'The 4h trend still pointed this way, but price had already given back most of the move it was read from, and the variant refuses such trades.',
  vwap: 'It was a buy below the day’s volume-weighted average price, or a short above it, and the variant refuses such trades.',
  sideways: 'The 4h chart was moving sideways (higher highs and higher lows both missing), and the variant does not trade a sideways market.',
  choppy: 'The day range so far was too small compared with a normal day, so the day was treated as choppy and skipped.',
  volume: 'Volume on the recent candles was too low to trust the footprint.',
  data: 'Too few candles had been recorded to read the market, so the checks could not run.',
  room: 'There was not enough free space between the entry and the next level to reach a target.',
  reward: 'The target was too close compared with the stop, so the reward ÷ risk was below the minimum.',
  location: 'A zone rule said no, for example the zone overlapped the value area where price is busy.',
  time: 'The setup came outside the trade window, or too close to the flat-by time.',
  order: 'The pull-back order was placed but price never came back to fill it.',
  busy: 'The strategy was already in another trade on this future.',
};

const refusalList = (refused: FunnelRow['refused']) =>
  (Object.entries(refused) as [RefusalKey, number][]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);

const HEADS: { text: string; title: string }[] = [
  { text: 'Reached', title: 'Locations price got to and the strategy watched, counted once per session however often price tested them.' },
  { text: 'Footprint confirmed', title: 'Locations where, at least once, the footprint showed the other side failing and the delta flipping our way. Click a number to list them.' },
  { text: 'Trades', title: 'Trades taken (a location can give more than one). Each also passed the trend, the room to the target, reward ÷ risk and the stack check.' },
  { text: 'Won', title: 'Taken trades that made money after costs.' },
  { text: 'Lost', title: 'Taken trades that lost money (or broke even) after costs.' },
  { text: 'Overlapped', title: 'Confirmed setups of this technique that were dropped because another location\u2019s trade was already open (or was the very same trade found by two locations). Click a number to list them and see which trade took their place.' },
];

export const SOURCE_NAMES: Record<LocationSource, string> = { fib: 'Fib zone', gamma: 'Gamma level', session: 'Previous-session level', ib: 'First-hour range (IB)', value: 'Value migration', stack: 'Stacked value area', fvg: 'Thin fair value gap', weekly: 'Weekly value-area level', eqh: 'Broken equal highs', composite: '30-day composite level', us: 'US session level', old: 'Older high or low' };
const money = (n: number) => `${n < 0 ? '−' : '+'}₹${Math.abs(Math.round(n)).toLocaleString('en-IN')}`;

/** The reason a confirmed location did not become a trade (or how it ended when it did), as a small dialog. */
function WhyDialog({ location, when, onClose }: { location: ConfirmedLocation; when: string; onClose: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  const traded = location.outcome === 'traded';
  const where = location.where.replace(/^(gamma level|session level|ib level)\s*/, '');
  return createPortal(
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/55 p-4" onMouseDown={onClose} data-tv-ui>
      <div
        role="dialog"
        aria-label={traded ? 'Why this location was traded' : 'Why this location was not traded'}
        className="w-[min(420px,94vw)] rounded-lg border border-[#363a45] bg-[#1e222d] p-4 text-[12px] text-[#d1d4dc] shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[13px] font-semibold text-white">{traded ? 'Why this was traded' : 'Why this was not traded'}</div>
            <div className="mt-0.5 text-[11px] text-[#787b86]">{when} · {location.session.market} · {location.dir}</div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="text-[#787b86] hover:text-white">✕</button>
        </div>
        <div className="mt-2 flex items-center gap-1.5">
          <LocationTag source={location.source} />
          <CounterTag against={location.against} />
          <ValueBiasTag bias={location.valueBias} />
          <MtfBiasTag bias={location.mtfBias} />
          <TurnTags trade={location} />
          <span className="text-[#9598a1]">{where}</span>
        </div>
        <div className="mt-3 rounded border border-[#2a2e39] bg-[#161a25] p-2.5">
          {traded ? (
            <>
              <div className={(location.net ?? 0) > 0 ? 'font-medium text-[#26a69a]' : 'font-medium text-[#f23645]'}>Traded {money(location.net ?? 0)}</div>
              <p className="mt-1 text-[#9598a1]">Every check passed, so the strategy entered. The number is the net result of its trades here, after costs.</p>
            </>
          ) : (
            <>
              <div className="text-[#7ea4ff]">Stopped by: {REFUSALS[location.outcome as RefusalKey]}</div>
              <p className="mt-1 text-[#9598a1]">{EXPLAIN[location.outcome as RefusalKey]}</p>
              {location.note && <p className="mt-2 border-t border-[#2a2e39] pt-2 text-[#d1d4dc]"><span className="text-[#787b86]">The check said: </span>{location.note}</p>}
            </>
          )}
        </div>
        {!traded && <p className="mt-2 text-[11px] text-[#787b86]">This is the last check that refused it. Footprint had confirmed the location, and a location can be refused several times before it is dropped for good.</p>}
      </div>
    </div>,
    document.body,
  );
}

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
  const [why, setWhy] = useState<ConfirmedLocation | null>(null);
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
              <td className="px-2 py-1.5 text-right">
                {r.refused.busy ? (
                  <Open active={view?.source === r.source && view.why === 'busy'} onClick={() => toggle({ source: r.source, why: 'busy' })} title="List the setups dropped because another trade was open">
                    <span className="text-[#f0b429]">{r.refused.busy}</span>
                  </Open>
                ) : <span className="text-[#787b86]">0</span>}
              </td>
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
              <td className="px-2 py-1.5 text-right">
                {refused.busy ? (
                  <Open active={view?.source === 'all' && view.why === 'busy'} onClick={() => toggle({ source: 'all', why: 'busy' })} title="List the setups dropped because another trade was open">
                    <span className="text-[#f0b429]">{refused.busy}</span>
                  </Open>
                ) : <span className="text-[#787b86]">0</span>}
              </td>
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
                        <CounterTag against={l.against} />
                        <ValueBiasTag bias={l.valueBias} />
                        <MtfBiasTag bias={l.mtfBias} />
                        <TurnTags trade={l} />
                        <span className="truncate text-[#9598a1]">{l.where.replace(/^(gamma level|session level|ib level|value migration|stacked value|weekly level)\s*/, '')}</span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-2 py-1 text-right">
                      {l.outcome === 'traded'
                        ? <span className={(l.net ?? 0) > 0 ? 'text-[#26a69a]' : 'text-[#f23645]'}>Traded {money(l.net ?? 0)}</span>
                        : <span className="text-[#b2b5be]">{REFUSALS[l.outcome]}</span>}
                      <button
                        type="button"
                        onClick={() => setWhy(l)}
                        title={l.outcome === 'traded' ? 'Why this was traded' : 'Why this was not traded'}
                        aria-label="Why this location ended this way"
                        className="ml-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full border border-[#4c525e] align-middle text-[10px] italic leading-none text-[#9598a1] hover:border-[#7ea4ff] hover:text-[#7ea4ff]"
                      >
                        i
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {why && <WhyDialog location={why} when={when(why)} onClose={() => setWhy(null)} />}
    </div>
  );
}
