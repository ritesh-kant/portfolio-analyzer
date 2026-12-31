'use client';

import { type ReactNode, useState } from 'react';
import type { ArStrategyCfg, LocationSource, RefusalKey } from '../../lib/tv/ar-strategy';
import { peakMargin } from '../../lib/tv/recorded-capital';
import {
  type ConfirmedLocation,
  DROP_STEPS,
  type FunnelRow,
  type RecordedComparison,
  type RecordedSession,
  type RecordedTrade,
  overlapOf,
  recordedFunnel,
  recordedLocations,
  recordedPairs,
  recordedStats,
} from '../../lib/tv/recorded-futures';
import { locationFocusOf, tradeFocusOf, whenIst } from '../../lib/tv/recorded-run';
import { COLUMNS, type Sort, type SortColumn, nextSort, sortTrades } from '../../lib/tv/recorded-sort';
import type { TradeFocus } from '../../lib/tv/trade-focus';
import { REFUSALS, SOURCE_NAMES } from '../tv/location-funnel';
import { CounterTag, MtfBiasTag, TurnTags, OverlapTag, ValueBiasTag } from '../tv/location-tag';
import { link, money, plural, tone } from './ui';

export interface Side {
  name: string;
  cfg: Partial<ArStrategyCfg>;
}

/** Under this many trades a win rate or a median is a hint, not a result. */
export const SMALL_SAMPLE = 20;
export const FIRST_TRADES = 50;

export const OUTCOME: Record<string, string> = { target: 'Target', stop: 'Stop', breakeven: 'Breakeven', trail: 'Trailing stop', after: 'Stop after target', time: 'End of day', open: 'Open' };
/** Columns a phone leaves out, so the result always fits. */
export const wide = 'hidden sm:table-cell';
export const th = 'whitespace-nowrap px-2 py-2 text-left text-[12px] font-normal text-[#9598a1]';
export const td = 'whitespace-nowrap px-2 py-2.5';
/** The labels in it wrap, so a narrow table keeps its last columns in sight. */
export const placeCell = `px-2 py-2.5 ${wide}`;
type Row = { session: RecordedSession; trade: RecordedTrade };
/** "225", or "2 × 225" where the same quantity was added at the target. */
const lot = (row: Row) => {
  const n = COLUMNS.size(row);
  return n == null ? '–' : row.trade.add ? `2 × ${(n / 2).toLocaleString('en-IN')}` : n.toLocaleString('en-IN');
};
/** "₹5.68 L": lakhs, short enough for a column. */
export const lakh = (n: number | null) => (n == null ? '–' : `₹${(n / 100_000).toFixed(2)} L`);
const charges = (row: Row) => {
  const cost = COLUMNS.charges(row);
  return cost == null ? '–' : money(cost);
};

/** Around a trade table: its width decides whether the lot's price and deposit are columns or lines in other cells. */
export const tableBox = 'overflow-x-auto [container-type:inline-size]';
const line = 'block text-[12px] font-normal text-[#9598a1]';
/** The width the table needs for those two columns: more with one more column (compared, or the preset). */
export const ROOM = {
  usual: { cell: 'hidden [@container_(min-width:760px)]:table-cell', line: `${line} [@container_(min-width:760px)]:hidden` },
  extra: { cell: 'hidden [@container_(min-width:840px)]:table-cell', line: `${line} [@container_(min-width:840px)]:hidden` },
};
type Room = (typeof ROOM)[keyof typeof ROOM];

interface Sorting {
  sort: Sort;
  onSort: (sort: Sort) => void;
}

/** The heading of a number column: a click sorts by it. The arrow hangs in the cell's padding, so no column gets wider. */
function SortHead({ by, name, className = '', title, sort, onSort, children }: Sorting & { by: SortColumn; name: string; className?: string; title?: string; children?: ReactNode }) {
  const dir = sort?.by === by ? sort.dir : null;
  return (
    <th scope="col" aria-sort={dir ? (dir === 'desc' ? 'descending' : 'ascending') : undefined} className={`${th} ${className} text-right`} title={title}>
      <button
        type="button"
        onClick={() => onSort(nextSort(sort, by))}
        className={`group relative rounded hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#7ea4ff] ${dir ? 'text-white' : ''}`}
      >
        <span aria-hidden className={`absolute right-full mr-0.5 ${dir ? '' : 'opacity-0 group-hover:opacity-60 group-focus-visible:opacity-60'}`}>{dir === 'asc' ? '↑' : '↓'}</span>
        {name}
      </button>
      {children}
    </th>
  );
}

/** `many`: each trade is several lots (the money simulator). */
export function SizeHeads({ room, many = false, ...sorting }: Sorting & { room: Room; many?: boolean }) {
  return (
    <>
      <SortHead {...sorting} by="size" name={many ? 'Quantity' : 'Lot size'} className={wide} title={many ? 'Units bought or sold: all lots of the trade' : 'Units in one lot: what each trade bought or sold'} />
      <SortHead {...sorting} by="price" name={many ? 'Full price' : 'Lot price'} className={room.cell} title={`The full price of ${many ? 'all lots: entry price × quantity' : 'one lot: entry price × lot size'} (1 L = ₹1,00,000)`} />
      <SortHead {...sorting} by="deposit" name="You pay" className={room.cell} title="The deposit (margin) for the trade, estimated from typical rates. It is locked while the trade is open and freed when it closes. Your broker shows the exact amount" />
      <SortHead {...sorting} by="charges" name="Charges" className={wide} title="Brokerage, taxes and exchange fees for the buy and the sell, plus one tick of slippage on each. Already taken off the net" />
    </>
  );
}

export function SizeCells({ room, ...row }: Row & { room: Room }) {
  return (
    <>
      <td className={`${td} ${wide} text-right`}>{lot(row)}</td>
      <td className={`${td} ${room.cell} text-right`}>{lakh(COLUMNS.price(row))}</td>
      <td className={`${td} ${room.cell} text-right`}>{lakh(COLUMNS.deposit(row))}</td>
      <td className={`${td} ${wide} text-right`}>{charges(row)}</td>
    </>
  );
}

const small = `${line} sm:hidden`;
/** These columns where they do not fit: lines under the symbol, the exit and the net (named in the net's heading). */
export const LotLines = ({ room, many = false, ...row }: Row & { room: Room; many?: boolean }) => (
  <>
    <span className={small}>{many ? 'Qty' : 'Lot'} {lot(row)}</span>
    <span className={room.line}>Price {lakh(COLUMNS.price(row))}</span>
  </>
);
export const DepositLine = ({ room, ...row }: Row & { room: Room }) => <span className={room.line}>Pay {lakh(COLUMNS.deposit(row))}</span>;
export const PhoneCharges = (row: Row) => <span className={small}>{charges(row)}</span>;
export const NetHead = (sorting: Sorting) => <SortHead {...sorting} by="net" name="Net"><span className="block sm:hidden">Charges</span></SortHead>;
export const chip = (on: boolean) =>
  `min-h-7 rounded px-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#7ea4ff] ${on ? 'bg-[#2962ff]/30 text-white' : 'bg-[#1e222d] hover:bg-[#2a2e39]'}`;

/** How a trade differs from the other side's; the rest are the same. */
const CHANGES = { added: 'New', dropped: 'Not taken', altered: 'Different result' };
type Change = keyof typeof CHANGES;
const changeOf = (p: { chart?: unknown; variant?: unknown; same: boolean }): Change | null =>
  !p.chart ? 'added' : !p.variant ? 'dropped' : p.same ? null : 'altered';
const signed = (n: number) => `${Math.round(n) > 0 ? '+' : ''}${money(n)}`;

/** How many trades each location found and their net, most first; a click lists only those. Hidden with one location. */
export function LocationChips({ trades, picked, onPick }: { trades: { source?: LocationSource; net: number }[]; picked: LocationSource | null; onPick: (place: LocationSource | null) => void }) {
  const places = new Map<LocationSource, { count: number; net: number }>();
  for (const { source, net } of trades) {
    if (!source) continue;
    const p = places.get(source) ?? { count: 0, net: 0 };
    places.set(source, { count: p.count + 1, net: p.net + net });
  }
  if (places.size < 2) return null;
  return (
    <div role="group" aria-label="Location" className="mb-1 mt-2 flex flex-wrap gap-1.5 text-[12px] tabular-nums">
      <button type="button" aria-pressed={!picked} onClick={() => onPick(null)} className={chip(!picked)}>All <b>{trades.length}</b></button>
      {[...places].sort(([, x], [, y]) => y.count - x.count).map(([source, p]) => (
        <button key={source} type="button" aria-pressed={picked === source} onClick={() => onPick(picked === source ? null : source)} className={chip(picked === source)}>
          {SOURCE_NAMES[source]} <b>{p.count}</b> <span className={tone(p.net)}>{money(p.net)}</span>
        </button>
      ))}
    </div>
  );
}

/** What the account had to hold, and the net as a share of it. */
export function capitalOf(items: Parameters<typeof peakMargin>[0], net: number): { value: string; back: string } {
  const peak = peakMargin(items);
  return { value: peak ? money(Math.round(peak / 1000) * 1000) : '–', back: peak ? `${net < 0 ? '−' : ''}${Math.abs((100 * net) / peak).toFixed(1)}%` : '' };
}

/** The preset's replay: four numbers, its trades, and where the other setups stopped. */
export function Results({ items, preset, compared, was, onOpen }: {
  items: RecordedComparison[];
  preset: Side;
  /** Null = nothing to compare with. */
  compared: Side | null;
  /** The word before the other side's numbers. */
  was: 'saved' | 'compared';
  onOpen: (focus: TradeFocus) => void;
}) {
  const [all, setAll] = useState(false);
  /** The location whose trades are listed; null = every one. */
  const [place, setPlace] = useState<LocationSource | null>(null);
  /** The kind of change whose trades are listed; null = every trade. */
  const [change, setChange] = useState<Change | null>(null);
  const [sort, setSort] = useState<Sort>(null);
  const covered = items.filter((i): i is Extract<RecordedComparison, { a: unknown }> => 'a' in i);
  const skipped = items.filter((i) => 'skipped' in i);
  if (!covered.length) return <p className="mt-6 text-[13px] text-[#b2b5be]">No recorded sessions in these days.</p>;
  const a = recordedStats(covered.flatMap((i) => i.a));
  const b = recordedStats(covered.flatMap((i) => i.b));
  const pct = (n: number) => `${Math.round(100 * n)}%`;
  const won = covered.flatMap((i) => i.b).filter((t) => t.net > 0).length;
  const lost = covered.flatMap((i) => i.b).filter((t) => t.net < 0).length;
  const capital = (side: 'a' | 'b', net: number) => capitalOf(covered.map((i) => ({ session: i.session, trades: i[side] })), net);
  const [capitalWas, capitalNow] = [capital('a', a.net), capital('b', b.net)];
  const cards: { name: string; value: string; note?: string; was: string; color?: string; hint?: string }[] = [
    { name: 'Net after costs', value: money(b.net), was: money(a.net), color: tone(b.net), hint: b.gross != null && b.costs != null ? `${money(b.gross)} before costs, ${money(b.costs)} costs` : undefined },
    {
      name: 'Money needed (est.)',
      value: capitalNow.value,
      note: capitalNow.back && `${capitalNow.back} return`,
      was: capitalWas.back ? `${capitalWas.value} · ${capitalWas.back}` : '–',
      hint: 'The deposit (margin) your account needs for the trades open at the same time, at its highest, one lot each. It is locked while a trade is open and freed when it closes. The return is the net as a share of it. Uses typical margin rates: check the current one with your broker',
    },
    { name: 'Trades', value: String(b.count), was: String(a.count) },
    { name: 'Median per trade', value: b.count ? money(b.median) : '–', was: a.count ? money(a.median) : '–', color: b.count ? tone(b.median) : undefined, hint: 'Half the trades made more than this, half made less' },
    { name: 'Win rate', value: b.count ? pct(b.winRate) : '–', note: b.count ? `${won} won · ${lost} lost` : undefined, was: a.count ? pct(a.winRate) : '–' },
  ];
  const trades = covered
    .flatMap((item) => recordedPairs(item.a, item.b).map((pair) => ({ ...pair, session: item.session, overlap: overlapOf(pair.variant, item.b) })))
    .sort((x, y) => y.trade.entry - x.trade.entry);
  const own = covered.flatMap((i) => i.b);
  const at = place && own.some((t) => t.source === place) ? place : null;
  // what the preset does differently from the one it is compared with, and what each kind is worth
  const kinds = compared
    ? (Object.keys(CHANGES) as Change[]).flatMap((kind) => {
        const pairs = trades.filter((t) => changeOf(t) === kind);
        return pairs.length ? [{ kind, count: pairs.length, net: pairs.reduce((sum, p) => sum + p.net, 0) }] : [];
      })
    : [];
  const only = kinds.some((k) => k.kind === change) ? change : null;
  const listed = sortTrades(trades.filter((t) => (!at || t.trade.source === at) && (!only || changeOf(t) === only)), sort);
  const shown = all ? listed : listed.slice(0, FIRST_TRADES);
  const room = compared ? ROOM.extra : ROOM.usual;
  return (
    <>
      <dl className="mt-4 grid grid-cols-2 gap-y-4 rounded-lg border border-[#2a2e39] bg-[#171b26] px-4 py-3 sm:grid-cols-5">
        {cards.map((c) => (
          <div key={c.name} title={c.hint}>
            <dt className="text-[12px] text-[#9598a1]">{c.name}</dt>
            <dd className={`text-[22px] font-bold leading-8 tabular-nums ${c.color ?? 'text-[#d1d4dc]'}`}>{c.value}</dd>
            {c.note && <dd className="text-[12px] tabular-nums text-[#9598a1]">{c.note}</dd>}
            {compared && <dd className="text-[12px] tabular-nums text-[#9598a1]">{was}: {c.was}</dd>}
          </div>
        ))}
      </dl>
      {b.count < SMALL_SAMPLE && (
        <p className="mt-2 text-[12px] text-[#f5a623]">
          {b.count ? `Only ${plural(b.count, 'trade')}. Under ${SMALL_SAMPLE} is too few to judge.` : 'No trades in these days.'}
        </p>
      )}

      {trades.length > 0 && (
        <section aria-label="Trades" className="mt-5">
          <div className="flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1.5">
            <h3 className="text-[14px] font-semibold text-white" title="Click a trade to open it on the chart">Trades</h3>
            {!compared ? <span className="text-[12px] text-[#9598a1]">Click one to open it on the chart</span> : (
              <div role="group" aria-label="What changed" className="flex flex-wrap items-center gap-1.5 text-[12px] tabular-nums sm:ml-auto">
                {kinds.length ? (
                  <>
                    <span className="mr-1 text-[#9598a1]"><b className={tone(b.net - a.net)}>{signed(b.net - a.net)}</b> against {was === 'saved' ? 'saved' : compared.name}</span>
                    {kinds.map((k) => (
                      <button key={k.kind} type="button" aria-pressed={only === k.kind} onClick={() => setChange(only === k.kind ? null : k.kind)} className={chip(only === k.kind)}>
                        {CHANGES[k.kind]} <b>{k.count}</b> <span className={tone(k.net)}>{signed(k.net)}</span>
                      </button>
                    ))}
                  </>
                ) : <span className="text-[#9598a1]">Same trades, same results as {was === 'saved' ? 'the saved version' : compared.name}</span>}
              </div>
            )}
          </div>
          <LocationChips trades={own} picked={at} onPick={setPlace} />
          <div className={tableBox}>
            <table className="w-full text-[13px] tabular-nums sm:min-w-[640px]">
              <thead>
                <tr className="border-b border-[#363a45]">
                  {['Time', 'Symbol', 'Side', 'Location', 'Exit'].map((h) => <th key={h} scope="col" className={h === 'Side' || h === 'Location' ? `${th} ${wide}` : th}>{h}</th>)}
                  <SizeHeads room={room} sort={sort} onSort={setSort} />
                  <NetHead sort={sort} onSort={setSort} />
                  {compared && <th scope="col" className={`${th} ${wide} text-right`}>Compared</th>}
                </tr>
              </thead>
              <tbody>
                {shown.map(({ trade, chart, variant, same, session, overlap }, i) => {
                  const side = variant ? preset : compared!;
                  const open = () => onOpen(tradeFocusOf(session, trade, side.name, side.cfg));
                  return (
                    <tr key={`${session.key}:${trade.entry}:${trade.side}:${i}`} onClick={open} className={`cursor-pointer border-b border-[#1f2430] hover:bg-[#1e222d] ${variant ? '' : 'text-[#868993]'}`}>
                      <td className={td}>
                        <button type="button" onClick={(e) => { e.stopPropagation(); open(); }} aria-label={`Open ${session.market} ${whenIst(trade.entry)} on the chart`} className="rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#7ea4ff]">
                          {whenIst(trade.entry)}
                        </button>
                      </td>
                      <td className={`${td} font-semibold`}>{session.market}<LotLines session={session} trade={trade} room={room} /></td>
                      <td className={`${td} ${wide}`}>{trade.side === 'long' ? 'Long' : 'Short'}</td>
                      <td className={placeCell} title={trade.location}>
                        {trade.source ? SOURCE_NAMES[trade.source] : '–'}
                        <CounterTag against={trade.against} />
                        <ValueBiasTag bias={trade.valueBias} />
                        <MtfBiasTag bias={trade.mtfBias} />
                        <TurnTags trade={trade} />
                        {overlap && <span className="ml-1"><OverlapTag kind={overlap} /></span>}
                      </td>
                      <td className={td}>{OUTCOME[trade.outcome] ?? trade.outcome}<DepositLine session={session} trade={trade} room={room} /></td>
                      <SizeCells session={session} trade={trade} room={room} />
                      <td className={`${td} text-right ${variant ? tone(trade.net) : ''}`}>{money(trade.net)}<PhoneCharges session={session} trade={trade} /></td>
                      {compared && (
                        <td className={`${td} ${wide} text-right ${!chart ? 'text-[#7ea4ff]' : 'text-[#9598a1]'}`}>
                          {!chart ? 'New' : !variant ? 'Not taken' : same ? 'Same' : `Was ${money(chart.net)}`}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {listed.length > shown.length && (
            <button type="button" onClick={() => setAll(true)} className={`${link} mt-2 text-[13px]`}>Show all {listed.length}</button>
          )}
        </section>
      )}

      <Stops rows={recordedFunnel(covered)} locations={recordedLocations(covered)} onOpen={(l) => onOpen(locationFocusOf(l, preset.name, preset.cfg))} />

      {skipped.length > 0 && (
        <details className="mt-5 text-[12px] text-[#9598a1]">
          <summary className="cursor-pointer">{plural(skipped.length, 'recording')} left out</summary>
          <ul className="mt-1 pl-3">
            {skipped.map((i) => <li key={`${i.session.key}:${i.session.day}`}>{i.session.market} · {i.session.day} · {'skipped' in i ? i.skipped : ''}</li>)}
          </ul>
        </details>
      )}
    </>
  );
}

/** Per location: how many setups were left after each of his steps; under it, what refused the confirmed ones. */
function Stops({ rows, locations, onOpen }: { rows: FunnelRow[]; locations: ConfirmedLocation[]; onOpen: (l: ConfirmedLocation) => void }) {
  const [picked, setPicked] = useState<RefusalKey | null>(null);
  if (!rows.length) return null;
  const refused = new Map<RefusalKey, number>();
  for (const l of locations) if (l.outcome !== 'traded') refused.set(l.outcome, (refused.get(l.outcome) ?? 0) + 1);
  const list = locations.filter((l) => l.outcome === picked).reverse();
  const heads = ['Price reached', 'Footprint confirmed', 'Market allowed', 'Room to target', 'Traded'];
  return (
    <section aria-label="Where setups stop" className="mt-6">
      <h3 className="text-[14px] font-semibold text-white">Where setups stop</h3>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-[13px] tabular-nums">
          <thead>
            <tr className="border-b border-[#363a45]">
              <th scope="col" className={th}>Location</th>
              {heads.map((h) => <th key={h} scope="col" className={`${th} text-right`}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              let left = row.confirmed;
              const after = DROP_STEPS.map((step) => (left -= step.checks.reduce((n, c) => n + (row.refused[c] ?? 0), 0)));
              return (
                <tr key={row.source} className="border-b border-[#1f2430]">
                  <th scope="row" className={`${td} text-left font-semibold`}>{SOURCE_NAMES[row.source]}</th>
                  {[row.reached, row.confirmed, ...after].map((n, i) => (
                    <td key={i} className={`${td} text-right ${i === 4 ? 'font-bold text-white' : ''}`}>{n}</td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {refused.size > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[12px]">
          <span className="text-[#9598a1]">Confirmed, then refused by:</span>
          {[...refused].sort((x, y) => y[1] - x[1]).map(([key, n]) => (
            <button
              key={key}
              type="button"
              aria-pressed={picked === key}
              onClick={() => setPicked(picked === key ? null : key)}
              className={chip(picked === key)}
            >
              <b>{n}</b> {REFUSALS[key]}
            </button>
          ))}
        </div>
      )}
      {picked && list.length > 0 && (
        <ul className="mt-2 max-h-72 overflow-auto rounded-md border border-[#2a2e39] text-[13px]">
          {list.map((l, i) => (
            <li key={i} className="border-b border-[#1f2430] last:border-0">
              <button type="button" onClick={() => onOpen(l)} className="flex w-full flex-wrap gap-x-4 px-3 py-2 text-left hover:bg-[#1e222d]">
                <span className="w-28 tabular-nums">{whenIst(l.at)}</span>
                <span className="w-28 font-semibold">{l.session.market}</span>
                <span className="w-12">{l.dir === 'long' ? 'Long' : 'Short'}</span>
                <span className="min-w-0 flex-1 text-[#9598a1]">{l.note || l.where}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
