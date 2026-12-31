'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { EquityCurve } from '../../app/ar-auto/overview';
import { istDay, reviewStats } from '../../lib/tv/ar-review';
import type { LocationSource } from '../../lib/tv/ar-strategy';
import { type RecordedComparison, recordedStats } from '../../lib/tv/recorded-futures';
import { replaySessions, tradeFocusOf, whenIst } from '../../lib/tv/recorded-run';
import { type TogetherTrade, sharedSetups, togetherTrades } from '../../lib/tv/recorded-together';
import { type SimTrade, moneyForAll, simulateMoney, sizedTrades } from '../../lib/tv/money-sim';
import { type Sort, sortTrades } from '../../lib/tv/recorded-sort';
import type { TradeFocus } from '../../lib/tv/trade-focus';
import { SOURCE_NAMES } from '../tv/location-funnel';
import { DepositLine, FIRST_TRADES, LocationChips, LotLines, NetHead, OUTCOME, PhoneCharges, ROOM, SMALL_SAMPLE, type Side, SizeCells, SizeHeads, capitalOf, chip, lakh, placeCell, tableBox, td, th, wide } from './results';
import { AmountChart, type MoneySetting, type Need, roundUp } from './money-sim';
import { link, money, plural, tone } from './ui';
import type { Replay } from './use-replay';

/** A live preset as the trader runs it. */
export interface LiveSide extends Side {
  id: string;
  /** When it went live (ms): the older one gets the money when two ask for it at once. */
  since?: number;
  /** "19 Dec, 14:40" when it was saved with other settings since: these results are of the version that is live. */
  version?: string;
}

const pct = (n: number) => `${Math.round(100 * n)}%`;
type Show = 'all' | 'taken' | 'skipped';
/** One more column than the sizes need: only where the table is wide enough for it too. */
const FREE = 'hidden [@container_(min-width:1040px)]:table-cell';
const SkippedCell = ({ count }: { count: number }) => <td className={`${td} text-right ${count ? 'text-[#f5a623]' : 'text-[#9598a1]'}`}>{count || '–'}</td>;

/**
 * The live presets of a market added up over the recorded days. The page's own replay holds the first two (`b`, `a`);
 * the rest are replayed here, two at a time, once that is done.
 */
export function Together({ sides, replay, setting, onSetting, onNeed, onOpen, onPreset }: {
  sides: LiveSide[];
  /** The money simulator: which trades that money could take, and what is left of the results. */
  setting: MoneySetting;
  onSetting: (patch: Partial<MoneySetting>) => void;
  /** The least money that takes every trade; null while it is not known. */
  onNeed: (need: Need | null) => void;
  replay: Replay;
  onOpen: (focus: TradeFocus) => void;
  onPreset: (id: string) => void;
}) {
  const [rest, setRest] = useState<{ of: RecordedComparison[]; runs: RecordedComparison[][] } | null>(null);
  const [error, setError] = useState('');
  const [tries, setTries] = useState(0);
  const items = replay.stale ? null : replay.items;
  const extra = sides.slice(2);
  const extraKey = JSON.stringify(extra.map((s) => s.cfg));
  const now = useRef(extra);
  now.current = extra;
  useEffect(() => {
    if (!items || !now.current.length) return;
    const ctl = new AbortController();
    setError('');
    void (async () => {
      const cfgs = now.current.map((s) => s.cfg);
      const runs: RecordedComparison[][] = [];
      try {
        for (let i = 0; i < cfgs.length; i += 2) runs.push(await replaySessions(items.map((x) => x.session), cfgs[i + 1] ?? cfgs[i]!, cfgs[i]!, { signal: ctl.signal }));
        if (!ctl.signal.aborted) setRest({ of: items, runs });
      } catch (e) {
        if (!ctl.signal.aborted) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => ctl.abort();
  }, [items, extraKey, tries]);

  const runs = !items ? null : !extra.length ? [items] : rest?.of === items ? [items, ...rest.runs] : null;
  if (error) return <p role="alert" className="mt-4 text-[13px] text-[#f7a1a8]">{error} <button type="button" onClick={() => setTries((n) => n + 1)} className={link}>Try again</button></p>;
  // unlike one preset's results, the last ones are not kept meanwhile: they could be another preset's
  if (!runs) return replay.error ? null : <p role="status" className="mt-6 text-[13px] text-[#9598a1]">Adding up {plural(sides.length, 'preset')}…</p>;
  return <Totals sides={sides} runs={runs} setting={setting} onSetting={onSetting} onNeed={onNeed} onOpen={onOpen} onPreset={onPreset} />;
}

function Totals({ sides, runs, setting, onSetting, onNeed, onOpen, onPreset }: { sides: LiveSide[]; runs: RecordedComparison[][]; setting: MoneySetting; onSetting: (patch: Partial<MoneySetting>) => void; onNeed: (need: Need | null) => void; onOpen: (focus: TradeFocus) => void; onPreset: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const [place, setPlace] = useState<LocationSource | null>(null);
  const [sort, setSort] = useState<Sort>(null);
  const [show, setShow] = useState<Show>('all');
  const every = useMemo(() => togetherTrades(runs, sides.length), [runs, sides.length]);
  const sinceKey = sides.map((s) => s.since ?? 0).join();
  const lots = setting.money == null ? 1 : setting.lots;
  const sized = useMemo(() => sizedTrades(every, lots, sinceKey.split(',').map(Number)), [every, lots, sinceKey]);
  const need = useMemo(() => (sized?.length ? roundUp(moneyForAll(sized)) : null), [sized]);
  useEffect(() => {
    onNeed(need == null ? null : { money: need, trades: every.length });
    return () => onNeed(null);
  }, [need, every.length, onNeed]);
  const start = setting.money;
  const sim = useMemo(() => (start != null && sized?.length ? simulateMoney(sized, start) : null), [sized, start]);
  // with money typed in, everything below is of the trades it could take
  const trades: (TogetherTrade | SimTrade)[] = sim ? sim.taken : every;
  const curve = useMemo(() => {
    // on the curve a trade counts when it closes
    const rows = trades.map((t, i) => ({ key: String(i), day: istDay(t.trade.entry * 1000), at: (t.trade.exit ?? t.trade.entry) * 1000, net: t.trade.net }));
    return reviewStats(rows);
  }, [trades]);
  if (!runs[0]!.some((i) => 'a' in i)) return <p className="mt-6 text-[13px] text-[#b2b5be]">No recorded sessions in these days.</p>;

  const total = recordedStats(trades.map((t) => t.trade));
  const shared = sharedSetups(trades);
  // over every preset's trades at once: two presets in the same setup need the deposit twice
  const capital = capitalOf(every.map((t) => ({ session: t.session, trades: [t.trade] })), total.net);
  const rows = sides.map((side, i) => ({ side, stats: recordedStats(trades.filter((t) => t.preset === i).map((t) => t.trade)) }));
  const open = (t: TogetherTrade | SimTrade) => onOpen(tradeFocusOf(t.session, 'one' in t ? t.one : t.trade, sides[t.preset]!.name, sides[t.preset]!.cfg));
  const cards: { name: string; value: string; note?: string; color?: string; hint?: string }[] = [
    ...(sim && start != null ? [{ name: 'Money at the end', value: money(sim.end), note: `from ${money(start)}` }] : []),
    { name: 'Net after costs', value: money(total.net), color: tone(total.net), note: sim && start != null ? `${((100 * total.net) / start).toFixed(1)}% on your money` : undefined },
    ...(sim ? [] : [{
      name: 'Money needed (est.)',
      value: capital.value,
      note: capital.back && `${capital.back} return`,
      hint: 'The deposit (margin) needed for the trades of all live presets open at the same time, at its highest, one lot each, if they share one pool of money. It is locked while a trade is open and freed when it closes. The return is the net as a share of it. Uses typical margin rates: check the current one with your broker',
    }]),
    sim
      ? { name: 'Trades taken', value: `${total.count} of ${every.length}`, note: sim.skipped.length ? `${sim.skipped.length} skipped, not enough money` : 'None skipped' }
      : { name: 'Trades', value: String(total.count) },
    { name: 'Median per trade', value: total.count ? money(total.median) : '–', color: total.count ? tone(total.median) : undefined, hint: 'Half the trades made more than this, half made less' },
    { name: 'Win rate', value: total.count ? pct(total.winRate) : '–', note: total.count ? `${curve.wins} won · ${curve.losses} lost` : undefined },
    { name: 'Largest fall', value: money(curve.maxDrawdown), color: curve.maxDrawdown < 0 ? tone(curve.maxDrawdown) : undefined, hint: 'The most the running net fell from its highest point, over closed trades' },
  ];
  const skipped = new Set<TogetherTrade>(sim?.skipped);
  const pool: (TogetherTrade | SimTrade)[] = !sim || show === 'taken' ? trades : show === 'skipped' ? sim.skipped : [...sim.taken, ...sim.skipped].sort((x, y) => x.trade.entry - y.trade.entry);
  const at = place && pool.some((t) => t.trade.source === place) ? place : null;
  const listed = sortTrades(pool.filter((t) => !at || t.trade.source === at).reverse(), sort);

  const shown = all ? listed : listed.slice(0, FIRST_TRADES);
  const num = `${td} text-right`;
  const cost = (n: number | null) => (n == null ? '–' : money(n));
  return (
    <>
      {start != null && every.length > 0 && !sized && <p className="mt-2 text-[12px] text-[#f5a623]">Your money is not used here: the deposit of some of these trades is not known.</p>}
      {sim && !sim.taken.length && <p role="status" className="mt-2 text-[13px] text-[#f5a623]">Too little for any trade: the smallest deposit was {money(Math.min(...sim.skipped.map((t) => t.deposit)))}.</p>}
      <dl className="mt-4 grid grid-cols-2 gap-y-4 rounded-lg border border-[#2a2e39] bg-[#171b26] px-4 py-3 sm:grid-cols-3 xl:grid-cols-6">
        {cards.map((c) => (
          <div key={c.name} title={c.hint}>
            <dt className="text-[12px] text-[#9598a1]">{c.name}</dt>
            <dd className={`text-[22px] font-bold leading-8 tabular-nums ${c.color ?? 'text-[#d1d4dc]'}`}>{c.value}</dd>
            {c.note && <dd className="text-[12px] tabular-nums text-[#9598a1]">{c.note}</dd>}
          </div>
        ))}
      </dl>
      {sim && sim.taken.length > 0 && start != null && (
        <p className="mt-2 text-[12px] text-[#9598a1]">
          {sim.risk != null && <>If every stop open at one moment had been hit, you could have lost up to <strong className="text-[#f5a623]">{money(sim.risk)}</strong> ({((100 * sim.risk) / start).toFixed(1)}% of your money). </>}
          {curve.losses === 0 && 'No trade lost in these days, so this cannot show what a losing run does to your balance. '}
          Deposits are estimates.
        </p>
      )}
      {total.count < SMALL_SAMPLE && (
        <p className="mt-2 text-[12px] text-[#f5a623]">
          {total.count ? `Only ${plural(total.count, 'trade')}. Under ${SMALL_SAMPLE} is too few to judge.` : 'No trades in these days.'}
        </p>
      )}

      {sim && sized && need != null && start != null && (
        <section aria-label="Other amounts" className="ar-review mt-5">
          <h3 className="text-[14px] font-semibold text-white">What other amounts would have made <span className="ml-1.5 text-[12px] font-normal text-[#9598a1]">Net after costs, by the money you start with. Click to try one</span></h3>
          <AmountChart sized={sized} need={need} start={start} net={total.net} onPick={(amount) => onSetting({ money: amount })} />
        </section>
      )}

      <section aria-label="By preset" className="mt-5">
        <h3 className="text-[14px] font-semibold text-white">By preset</h3>
        <table className="w-full text-[13px] tabular-nums">
          <thead>
            <tr className="border-b border-[#363a45]">
              <th scope="col" className={th}>Preset</th>
              <th scope="col" className={`${th} text-right`}>{sim ? 'Taken' : 'Trades'}</th>
              {sim && <th scope="col" className={`${th} text-right`}>Skipped</th>}
              <th scope="col" className={`${th} ${wide} text-right`}>Win rate</th>
              <th scope="col" className={`${th} ${wide} text-right`}>Before costs</th>
              <th scope="col" className={`${th} text-right`}>Costs</th>
              <th scope="col" className={`${th} text-right`}>Net</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ side, stats }, i) => (
              <tr key={side.id} className="border-b border-[#1f2430]">
                <th scope="row" className="max-w-0 px-2 py-2.5 text-left font-semibold sm:w-2/5">
                  <button type="button" onClick={() => onPreset(side.id)} title={side.name} className={`${link} max-w-full text-left [overflow-wrap:anywhere]`}>{side.name}</button>
                  {side.version && <span className="block text-[12px] font-normal text-[#9598a1]" title="Saved with other settings since; these are the results of the version that is live">{side.version} version</span>}
                </th>
                <td className={num}>{stats.count}</td>
                {sim && <SkippedCell count={sim.skipped.filter((t) => t.preset === i).length} />}
                <td className={`${num} ${wide}`}>{stats.count ? pct(stats.winRate) : '–'}</td>
                <td className={`${num} ${wide}`}>{cost(stats.gross)}</td>
                <td className={num}>{cost(stats.costs)}</td>
                <td className={`${num} ${tone(stats.net)}`}>{money(stats.net)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-bold text-white">
              <th scope="row" className={`${td} text-left`}>Together</th>
              <td className={num}>{total.count}</td>
              {sim && <SkippedCell count={sim.skipped.length} />}
              <td className={`${num} ${wide}`}>{total.count ? pct(total.winRate) : '–'}</td>
              <td className={`${num} ${wide}`}>{cost(total.gross)}</td>
              <td className={num}>{cost(total.costs)}</td>
              <td className={`${num} ${tone(total.net)}`}>{money(total.net)}</td>
            </tr>
          </tfoot>
        </table>
        {shared > 0 && (
          <p className="mt-1 text-[12px] text-[#9598a1]">
            {plural(shared, 'setup')} {shared === 1 ? 'was' : 'were'} taken by more than one preset. {sim ? 'Each needs its own deposit from your money.' : 'Each counts, because each preset trades its own account.'}
          </p>
        )}
      </section>

      {curve.curve.length > 1 && (
        <section aria-label="Running net" className="ar-review mt-5">
          <h3 className="mb-1 text-[14px] font-semibold text-white">{sim ? 'My balance' : 'Running net'}</h3>
          <EquityCurve
            stats={curve}
            balance={sim ? start ?? undefined : undefined}
            labels={new Map(trades.map((t, i) => [String(i), `${t.session.market} ${t.trade.side} · ${sides[t.preset]!.name}`]))}
            selected={null}
            onSelect={(key) => {
              open(trades[Number(key)]!);
            }}
          />
        </section>
      )}

      {every.length > 0 && (
        <section aria-label="Trades" className="mt-5">
          <h3 className="text-[14px] font-semibold text-white">
            Trades <span className="ml-1.5 text-[12px] font-normal text-[#9598a1]">Click one to open it on the chart</span>
          </h3>
          {sim && (
            <div role="group" aria-label="Trades shown" className="mt-1.5 flex gap-1.5 text-[12px] text-[#d1d4dc]">
              {([['all', 'Taken and skipped', every.length], ['taken', 'Taken', sim.taken.length], ['skipped', 'Skipped', sim.skipped.length]] as const).map(([id, name, count]) => (
                <button key={id} type="button" aria-pressed={show === id} onClick={() => setShow(id)} className={chip(show === id)}>{name} {count}</button>
              ))}
            </div>
          )}
          <LocationChips trades={pool.map((t) => (skipped.has(t) ? { ...t.trade, net: 0 } : t.trade))} picked={at} onPick={setPlace} />
          <div className={tableBox}>
            <table className="w-full text-[13px] tabular-nums">
              <thead>
                <tr className="border-b border-[#363a45]">
                  {['Time', 'Symbol', 'Preset', 'Side', 'Location', 'Exit'].map((h) => (
                    <th key={h} scope="col" className={['Preset', 'Side', 'Location'].includes(h) ? `${th} ${wide}` : th}>{h}</th>
                  ))}
                  <SizeHeads room={ROOM.extra} many={lots > 1} sort={sort} onSort={setSort} />
                  {sim && <th scope="col" className={`${th} ${FREE} text-right`} title="Your money not locked in other trades, just before this one">Free money</th>}
                  <NetHead sort={sort} onSort={setSort} />
                </tr>
              </thead>
              <tbody>
                {shown.map((t, i) => (
                  <tr key={i} onClick={() => open(t)} className={`cursor-pointer border-b border-[#1f2430] hover:bg-[#1e222d] ${skipped.has(t) ? 'text-[#9598a1]' : ''}`}>
                    <td className={td}>
                      <button type="button" onClick={(e) => { e.stopPropagation(); open(t); }} aria-label={`Open ${t.session.market} ${whenIst(t.trade.entry)} on the chart`} className="rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#7ea4ff]">
                        {whenIst(t.trade.entry)}
                      </button>
                    </td>
                    <td className={`${td} font-semibold`}>
                      {t.session.market}
                      <span className="block max-w-20 truncate text-[12px] font-normal text-[#9598a1] sm:hidden">{sides[t.preset]!.name}</span>
                      <LotLines session={t.session} trade={t.trade} room={ROOM.extra} many={lots > 1} />
                    </td>
                    <td className={`${td} ${wide} max-w-48 truncate text-[#9598a1]`} title={sides[t.preset]!.name}>{sides[t.preset]!.name}</td>
                    <td className={`${td} ${wide}`}>{t.trade.side === 'long' ? 'Long' : 'Short'}</td>
                    <td className={placeCell} title={t.trade.location}>{t.trade.source ? SOURCE_NAMES[t.trade.source] : '–'}</td>
                    <td className={td}>{OUTCOME[t.trade.outcome] ?? t.trade.outcome}<DepositLine session={t.session} trade={t.trade} room={ROOM.extra} /></td>
                    <SizeCells session={t.session} trade={t.trade} room={ROOM.extra} />
                    {'free' in t && <td className={`${num} ${FREE}`}>{lakh(t.free)}</td>}
                    {'free' in t && skipped.has(t)
                      ? <td className="px-2 py-2.5 text-right text-[12px] text-[#f5a623]" title={`Its deposit was ${money(t.deposit)}, ${money(t.free)} was free. It would have made ${money(t.trade.net)}`}><span className="sm:whitespace-nowrap">Skipped, {lakh(t.deposit - t.free)} short</span>{t.holding.length > 0 && <span className="block text-[#9598a1]">{t.holding.join(', ')} open</span>}</td>
                      : <td className={`${num} ${tone(t.trade.net)}`}>{money(t.trade.net)}<PhoneCharges session={t.session} trade={t.trade} /></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {listed.length > shown.length && (
            <button type="button" onClick={() => setAll(true)} className={`${link} mt-2 text-[13px]`}>Show all {listed.length}</button>
          )}
        </section>
      )}
    </>
  );
}
