'use client';

import Link from 'next/link';
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { type PresetMarket, isPresetMarket, presetId } from '../../lib/tv/ar-presets';
import { arDefaults, arTimeZone, cfgFor, dropGamma, onShared, readShared, sameCfg, writeShared } from '../../lib/tv/ar-shared';
import { type ArStrategyCfg, migrateLocations } from '../../lib/tv/ar-strategy';
import { makeIndicator } from '../../lib/tv/indicator-defs';
import { openOnChart } from '../../lib/tv/open-chart';
import { sumTallies } from '../../lib/tv/recorded-together';
import { DEFAULT_DAYS, DEFAULT_RANGE, type DayRange } from '../../lib/tv/recorded-run';
import { load, save as store } from '../../lib/tv/storage';
import type { TradeFocus } from '../../lib/tv/trade-focus';
import { ArStrategyFields } from '../tv/indicator-dialog';
import { changes } from '../tv/strategy-tester-panel';
import { Brokers } from './brokers';
import { DeltaRecorder } from './delta-recorder';
import { GoLive, UpdateLive, appliedOn, offNote } from './go-live';
import { Results, type Side } from './results';
import { type LiveSide, Together } from './together';
import { Dialog, RefreshButton, Switch, button, field, goLive, link, money, plural, primary, tone } from './ui';
import { type Preset, idOf, useArPresets } from './use-ar-presets';
import { type Tally, useReplay } from './use-replay';
import { useReturn } from './use-return';

/**
 * The AR Strategy page: the presets of one market on the left, the open one replayed over the recorded sessions on the
 * right, compared with another. Futures, stocks, and crypto and gold (Delta Exchange) each have their own presets; any
 * number of futures presets can paper trade live.
 */

type Settings = Partial<ArStrategyCfg>;

/** Every setting written out, as a replay (recorded ticks only) of that market runs it. */
const fullOf = (market: PresetMarket, cfg: Settings): Settings => ({ ...dropGamma({ ...arDefaults(market), ...migrateLocations(cfg) }), footprint: 'ticks' });

/** What the page remembers in this browser. */
interface View {
  market: PresetMarket;
  /** The open preset, and what it is compared with ('none', 'chart' or a preset), per market. */
  open: Partial<Record<PresetMarket, string>>;
  compare: Partial<Record<PresetMarket, string>>;
  /** Showing all live presets added up instead of the open one, per market. */
  together?: Partial<Record<PresetMarket, boolean>>;
  range: DayRange;
  settings: boolean;
  /** The long explanation under each setting. */
  explain: boolean;
  /** Edits not saved yet, by preset. */
  drafts: Record<string, Settings>;
}
const VIEW = 'ar:view';
const NEW_VIEW: View = { market: 'futures', open: {}, compare: {}, range: DEFAULT_RANGE, settings: false, explain: false, drafts: {} };

/** `one` counts them ("7 futures"), `presets` names their presets, `copy` a preset taken there. */
const MARKETS: { id: PresetMarket; label: string; one: string; presets: string; copy: string }[] = [
  { id: 'futures', label: 'Futures', one: 'future', presets: 'Futures', copy: 'futures' },
  { id: 'stocks', label: 'Stocks', one: 'stock', presets: 'Stock', copy: 'stocks' },
  { id: 'crypto', label: 'Crypto & gold', one: 'market', presets: 'Crypto & gold', copy: 'crypto & gold' },
];
/** How far back the chart loads 5-minute candles (`timeframes.ts`). */
const CHART_DAYS = 60;
const NOT_LIVE: Partial<Record<PresetMarket, { switch: string; note: string }>> = {
  stocks: {
    switch: 'Stocks are recorded, but the trader cannot trade them yet',
    note: 'Stock presets can’t go live yet: the trader records stocks but doesn’t trade them.',
  },
  crypto: {
    switch: 'Bitcoin, Ether and gold are recorded, but the trader cannot trade them yet',
    note: 'For testing only: the trader can’t trade these yet. They trade day and night (18:00 to 17:00 New York time), and each trade is worth about ₹1 lakh.',
  },
};

/** The name offered for a copy: its own for crypto and gold, as a site without that tab lists them all under Futures. */
const copyName = (name: string, to: PresetMarket) => (to === 'crypto' && !name.startsWith('crypto-') ? `crypto-${name}` : name);
const COPY = Object.fromEntries(MARKETS.map((m) => [m.id, m.copy])) as Record<PresetMarket, string>;

type Ask =
  | { kind: 'name'; title: string; action: string; name: string; settings: Settings; market: PresetMarket; rename?: Preset; from?: Preset }
  | { kind: 'live'; preset: Preset; settings: Settings; unsaved: boolean }
  | { kind: 'update'; preset: Preset }
  | { kind: 'delete'; preset: Preset };

/** A hairline along the top of the results while a replay runs: it takes no room, and stays in sight when scrolled. */
function ReplayLine({ done, total }: { done: number; total: number }) {
  return (
    <div className="pointer-events-none sticky top-[65px] z-10 -mx-4 -mt-3 mb-3 h-0 lg:-mx-5">
      <div role="progressbar" aria-label="Replaying" aria-valuemin={0} aria-valuemax={total || undefined} aria-valuenow={total ? done : undefined} className="ar-line h-0.5 overflow-hidden">
        <div
          className={`h-full origin-left bg-[#2962ff] transition-transform duration-300 ${total ? '' : 'animate-pulse'}`}
          style={{ transform: `scaleX(${total ? done / total : 1})` }}
        />
      </div>
    </div>
  );
}

export function ArStrategyPage() {
  const store$ = useArPresets();
  const { presets, live } = store$;
  const [view, setViewState] = useState<View | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [busy, setBusy] = useState(false);
  const [brokers, setBrokers] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [chartCfg, setChartCfg] = useState<Settings | null>(null);
  /** What an unsaved preset is compared with, when that was picked while editing it: else its own saved version. */
  const [against, setAgainst] = useState<{ id: string; pick: string } | null>(null);
  const setView = (patch: Partial<View> | ((v: View) => Partial<View>)) =>
    setViewState((v) => {
      const next = { ...v!, ...(typeof patch === 'function' ? patch(v!) : patch) };
      store(VIEW, next);
      return next;
    });

  // where this browser left off; the address (?tab=stocks&preset=…) wins
  useEffect(() => {
    const saved = { ...NEW_VIEW, ...load<Partial<View>>(VIEW, {}) };
    const q = new URLSearchParams(window.location.search);
    const tab = q.get('tab');
    const market = isPresetMarket(tab) ? tab : saved.market;
    const name = q.get('preset');
    const asked = q.get('view') === 'live' ? true : name ? false : undefined;
    setViewState({ ...saved, market, ...(asked == null ? {} : { together: { ...saved.together, [market]: asked } }), open: name ? { ...saved.open, [market]: presetId(name, market) } : saved.open });
    setChartCfg(readShared());
    return onShared(() => setChartCfg(readShared()));
  }, []);
  // presets saved, or switched live, in another tab (or by a script) since this one was last looked at
  const readAt = useRef(Date.now());
  useReturn(() => {
    if (Date.now() - readAt.current < 5_000) return;
    readAt.current = Date.now();
    void store$.reload();
  });

  const market = view?.market ?? 'futures';
  const { one, presets: presetsOf } = MARKETS.find((m) => m.id === market)!;
  const full = (cfg: Settings) => fullOf(market, cfg);
  const mine = useMemo(() => (presets ?? []).filter((p) => p.market === market), [presets, market]);
  const liveOf = (p: Pick<Preset, 'name' | 'market'>) => live?.lives.find((l) => presetId(l.name, l.market) === idOf(p));
  const canTrade = live?.traded.includes(market) ?? false;
  const selected = mine.find((p) => idOf(p) === view?.open[market]) ?? mine.find((p) => liveOf(p)) ?? mine[0] ?? null;
  const draft = selected ? view?.drafts[idOf(selected)] : undefined;
  const settings = draft ?? selected?.settings ?? null;
  const unsaved = !!selected && !!draft && !sameCfg(full(draft), full(selected.settings));

  // compared with: an edited preset's own saved version, so the page shows what the edit did; otherwise what was picked,
  // else another preset that is live, else nothing
  const others = mine.filter((p) => p !== selected);
  const picked = unsaved ? (against?.id === idOf(selected) ? against.pick : 'saved') : view?.compare[market];
  const compareId =
    picked === 'none' || picked === 'saved' && unsaved || (picked === 'chart' && chartCfg) || others.some((p) => idOf(p) === picked)
      ? picked!
      : (others.find((p) => liveOf(p)) ? idOf(others.find((p) => liveOf(p))!) : 'none');
  const comparePreset = others.find((p) => idOf(p) === compareId);
  const compared: Side | null =
    compareId === 'saved' ? { name: `${selected!.name} (saved)`, cfg: full(selected!.settings) }
      : compareId === 'chart' ? { name: 'The chart’s settings', cfg: full(chartCfg!) } : comparePreset ? { name: comparePreset.name, cfg: full(comparePreset.settings) } : null;
  const side: Side | null = selected && settings ? { name: selected.name, cfg: full(settings) } : null;

  // Delta's day ends at 03:30 IST: the one running now is always part of it
  const range = useMemo<DayRange>(() => {
    const r = view?.range ?? DEFAULT_RANGE;
    // only Delta's trade history can be downloaded
    return market === 'crypto' ? { ...r, mode: r.mode === 'today' ? 'recent' : r.mode, live: true } : r.mode === 'downloaded' ? { ...r, mode: 'recent' } : r;
  }, [view?.range, market]);
  const setRange = (patch: Partial<DayRange>) => setView((v) => ({ range: { ...v.range, ...patch } }));
  // the live presets as the trader runs them: a preset saved again since is still live with its older version
  const liveSides: LiveSide[] = mine.flatMap((p) => {
    const l = liveOf(p);
    return l ? [{ id: idOf(p), name: p.name, cfg: full(l.cfg ?? p.settings), ...(l.outdated && l.cfg ? { version: appliedOn(l.appliedAt) } : {}) }] : [];
  });
  const together = liveSides.length > 1 && !!view?.together?.[market];
  const { replay, downloaded, tallyOf, runAgain, refresh } = useReplay(
    market,
    range,
    together ? liveSides[1]!.cfg : (compared?.cfg ?? null),
    !view ? null : together ? liveSides[0]!.cfg : (side?.cfg ?? null),
    [...mine.map((p) => full(p.settings)), ...(liveSides.length > 1 ? liveSides.filter((s) => s.version).map((s) => s.cfg) : [])],
  );

  useEffect(() => {
    if (!view || !presets) return;
    const q = new URLSearchParams({ tab: market, ...(together ? { view: 'live' } : selected ? { preset: selected.name } : {}) });
    window.history.replaceState(window.history.state, '', `/ar?${q}`);
  }, [view, presets, market, selected, together]);

  if (!view || (!presets && !store$.error)) return <div className="ar-page p-6 text-[13px] text-[#9598a1]">Opening your presets…</div>;
  if (!presets) {
    return (
      <div className="ar-page p-6 text-[13px]" role="alert">
        Your presets could not be opened: {store$.error}{' '}
        <button type="button" onClick={() => void store$.reload()} className={link}>Try again</button>
      </div>
    );
  }

  const act = async (work: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await work();
      setAsk(null);
      if (done) setMessage({ text: done });
    } catch (e) {
      setAsk(null);
      setMessage({ text: e instanceof Error ? e.message : String(e), bad: true });
    } finally {
      setBusy(false);
    }
  };
  const refreshAll = async () => {
    readAt.current = Date.now();
    const [failed] = await Promise.all([store$.reload(), refresh().catch(() => setMessage({ text: 'The recorded sessions could not be read again.', bad: true }))]);
    if (failed) setMessage({ text: `The presets could not be refreshed: ${failed}`, bad: true });
  };
  const open = (id: string) => setView((v) => ({ open: { ...v.open, [market]: id }, together: { ...v.together, [market]: false } }));
  const dropDraft = (id: string) => setView((v) => ({ drafts: Object.fromEntries(Object.entries(v.drafts).filter(([k]) => k !== id)) }));
  const edit = (next: Settings) => selected && setView((v) => ({ drafts: { ...v.drafts, [idOf(selected)]: next } }));
  const resetToSaved = (p: Preset) => {
    dropDraft(idOf(p));
    setMessage({ text: `“${p.name}” is back to its saved settings.` });
  };
  const saveNow = async (p: Preset, next: Settings) => {
    await store$.save({ name: p.name, market: p.market, settings: full(next) });
    dropDraft(idOf(p));
  };
  const showOnChart = (focus: TradeFocus) => {
    // it would be drawn on the oldest candles the chart has, months away from the trade
    if ((focus.entryTime ?? focus.t) < Date.now() / 1000 - CHART_DAYS * 86_400) {
      setMessage({ text: `The chart’s 5-minute candles go back ${CHART_DAYS} days, and this trade is older, so it can’t be opened there yet.`, bad: true });
      window.scrollTo({ top: 0 });
    } else if (openOnChart(focus)) setMessage(null);
    else setMessage({ text: 'The browser blocked the chart tab. Allow pop-ups for this site, then click the trade again.', bad: true });
  };
  const askName = (title: string, action: string, name: string, cfg: Settings, to: PresetMarket = market, more: { rename?: Preset; from?: Preset } = {}) =>
    setAsk({ kind: 'name', title, action, name, settings: cfg, market: to, ...more });
  const submitName = (name: string) => {
    if (ask?.kind !== 'name') return;
    const { rename, from } = ask;
    const next = { name, market: ask.market, settings: rename ? rename.settings : fullOf(ask.market, ask.settings) };
    void act(async () => {
      await store$.save(next, rename?.name);
      setView((v) => {
        const old = rename && v.drafts[idOf(rename)];
        const drafts = { ...v.drafts, ...(old ? { [idOf(next)]: old } : {}) };
        if (rename && idOf(rename) !== idOf(next)) delete drafts[idOf(rename)];
        if (from) delete drafts[idOf(from)]; // its unsaved changes are the new preset's now
        return { market: next.market, open: { ...v.open, [next.market]: idOf(next) }, together: { ...v.together, [next.market]: false }, drafts };
      });
    }, `${rename ? 'Renamed to' : 'Saved'} “${name}”.`);
  };
  const toggleLive = (p: Preset, on: boolean) => {
    if (on) {
      const d = view.drafts[idOf(p)];
      setAsk({ kind: 'live', preset: p, settings: d ?? p.settings, unsaved: !!d && !sameCfg(full(d), full(p.settings)) });
    } else void act(() => store$.setLive(p, false), offNote(live, p));
  };

  const liveCount = live?.lives.length ?? 0;
  const liveHere = selected && liveOf(selected);
  const outdated = !!liveHere && liveHere.outdated;
  const diff = side && compared ? changes(arDefaults(market), compared.cfg, side.cfg) : [];
  const symbols = replay.items ? new Set(replay.items.map((i) => i.session.market)).size : 0;
  const livesFutures = live?.lives.filter((l) => l.market === 'futures') ?? [];

  /** The days to replay, and how far that is. */
  const days = (
    <>
      <select id="ar-days" value={range.mode} onChange={(e) => setRange({ mode: e.target.value as DayRange['mode'] })} className={field}>
        <option value="recent">Last {DEFAULT_DAYS} days</option>
        {market !== 'crypto' && <option value="today">Last {DEFAULT_DAYS} days and today (slower)</option>}
        <option value="all">{downloaded ? 'All recorded and downloaded days' : 'All recorded days'}</option>
        {(downloaded || range.mode === 'downloaded') && <option value="downloaded">Downloaded data</option>}
        <option value="dates">Choose dates</option>
      </select>
      {range.mode === 'dates' && (
        <>
          <input type="date" aria-label="From" value={range.from} max={range.to || undefined} onChange={(e) => setRange({ from: e.target.value })} className={field} />
          <input type="date" aria-label="To" value={range.to} min={range.from || undefined} onChange={(e) => setRange({ to: e.target.value })} className={field} />
        </>
      )}
      {range.mode === 'downloaded' && downloaded !== undefined && <span>{downloaded ?? 'Nothing downloaded on this computer'}</span>}
      {/* always there and always as wide, so nothing below moves when a replay starts or ends */}
      <span className="min-h-5 min-w-40 tabular-nums sm:ml-auto sm:text-right">
        {replay.running ? (replay.total ? `Replaying ${replay.done} of ${replay.total}` : 'Finding sessions…')
          : replay.items && !replay.error && `${plural(symbols, one)}, ${plural(replay.items.length, 'session')}`}
      </span>
    </>
  );

  return (
    <div className="ar-page flex min-h-[calc(100vh-4rem)] flex-col">
      <h1 className="sr-only">AR Strategy</h1>
      <div className="flex flex-wrap items-center justify-between gap-x-4 border-b border-[#2a2e39] px-4">
        <nav aria-label="Market" className="flex">
          {MARKETS.map((m) => (
            <button
              key={m.id}
              type="button"
              aria-current={m.id === market ? 'page' : undefined}
              onClick={() => {
                setMessage(null);
                setView({ market: m.id });
              }}
              className={`min-h-11 whitespace-nowrap border-b-2 px-3 text-[14px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#7ea4ff] ${m.id === market ? 'border-[#2962ff] text-white' : 'border-transparent text-[#9598a1] hover:text-white'}`}
            >
              {m.label}
            </button>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <button type="button" onClick={() => setBrokers(true)} className={`${link} min-h-9 px-1 text-[13px]`}>Brokers</button>
          {live && (
            <Link href="/ar-auto" className="rounded text-[13px] text-[#42bda8] hover:underline">
              {liveCount ? `${liveCount} live · see ${liveCount === 1 ? 'its' : 'their'} trades` : 'Nothing live · see past trades'}
            </Link>
          )}
          <RefreshButton onRefresh={refreshAll} />
        </div>
      </div>

      <div className="flex flex-1 flex-col lg:flex-row">
        <aside aria-label={`${market} presets`} className="shrink-0 border-b border-[#2a2e39] py-3 lg:w-[264px] lg:border-b-0 lg:border-r">
          {market === 'crypto' && <DeltaRecorder />}
          <div className="flex items-center justify-between px-3.5">
            <h2 className="text-[14px] font-semibold text-white">{presetsOf} presets</h2>
            <button type="button" onClick={() => askName('New preset', 'Create', '', {})} className={`${link} min-h-8 px-1 text-[13px]`}>+ New</button>
          </div>
          {mine.length > 0 && (
            <div className="mt-1 flex justify-between px-3.5 text-[12px] text-[#9598a1]"><span>Net after costs</span><span>Live</span></div>
          )}
          <ul className="mt-1 max-h-[40vh] overflow-auto lg:max-h-none">
            {liveSides.length > 1 && (
              <li className={`border-b border-[#2a2e39] ${together ? 'bg-[#1e2a4a]' : 'hover:bg-[#1a1e29]'}`}>
                <button type="button" aria-current={together ? 'true' : undefined} onClick={() => setView((v) => ({ together: { ...v.together, [market]: true } }))} className="w-full px-3.5 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#7ea4ff]">
                  <span className="block text-[13px] font-semibold text-[#d1d4dc]">All live presets</span>
                  <TallyLine tally={sumTallies(liveSides.map((s) => tallyOf(s.cfg)))} />
                </button>
              </li>
            )}
            {mine.map((p) => {
              const shownHere = p === selected && !together;
              const t = tallyOf(full(p.settings));
              const on = !!liveOf(p);
              return (
                <li key={idOf(p)} className={`flex items-center gap-2 pr-3.5 ${shownHere ? 'bg-[#1e2a4a]' : 'hover:bg-[#1a1e29]'}`}>
                  <button type="button" aria-current={shownHere ? 'true' : undefined} onClick={() => open(idOf(p))} className="min-w-0 flex-1 px-3.5 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#7ea4ff]">
                    <span className="block truncate text-[13px] font-semibold text-[#d1d4dc]" title={p.name}>{p.name}</span>
                    <TallyLine tally={t} />
                  </button>
                  <Switch
                    on={on}
                    label={`${p.name} live`}
                    disabled={busy || (!canTrade && !on)}
                    title={canTrade || on ? undefined : NOT_LIVE[market]?.switch}
                    onChange={(next) => toggleLive(p, next)}
                  />
                </li>
              );
            })}
          </ul>
          <p className="mt-3 px-3.5 text-[12px] leading-snug text-[#9598a1]">
            {canTrade
              ? `Live presets paper trade every ${one} at the same time, each in its own account.`
              : NOT_LIVE[market]?.note}
          </p>
          {market === 'futures' && live?.trader === 'one' && livesFutures.length > 1 && (
            <p role="status" className="mt-2 px-3.5 text-[12px] leading-snug text-[#f5a623]">
              The trader now deployed follows one preset only: {livesFutures[0]!.name}. The others start once the new version is deployed.
            </p>
          )}
        </aside>

        <div className="min-w-0 flex-1 px-4 py-3 lg:px-5">
          {replay.running && <ReplayLine done={replay.done} total={replay.total} />}
          {message && (
            <p role={message.bad ? 'alert' : 'status'} className={`mb-3 flex items-start justify-between gap-3 rounded-md border px-3 py-2 text-[13px] ${message.bad ? 'border-[#f7525f]/50 text-[#f7a1a8]' : 'border-[#26a69a]/40 text-[#8fd3ca]'}`}>
              {message.text}
              <button type="button" aria-label="Dismiss" onClick={() => setMessage(null)} className="px-1">×</button>
            </p>
          )}
          {together ? (
            <>
              <h2 className="text-[18px] font-bold text-white">All live presets</h2>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-[#9598a1]">
                <label htmlFor="ar-days">Replayed over</label>
                {days}
              </div>
              {replay.error && (
                <p role="alert" className="mt-4 text-[13px] text-[#f7a1a8]">{replay.error} <button type="button" onClick={() => runAgain()} className={link}>Try again</button></p>
              )}
              <Together key={market} sides={liveSides} replay={replay} onOpen={showOnChart} onPreset={open} />
            </>
          ) : !selected || !settings || !side ? (
            <Empty
              market={market}
              futures={presets.filter((p) => p.market === 'futures')}
              onNew={() => askName('New preset', 'Create', '', {})}
              onCopy={(p) => askName(`Copy “${p.name}” to ${COPY[market]}`, 'Copy', copyName(p.name, market), cfgFor(p.settings, 'futures', market), market)}
            />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 sm:flex-nowrap">
                <h2 className="min-w-0 truncate text-[18px] font-bold text-white" title={selected.name}>{selected.name}</h2>
                {unsaved ? (
                  <span className="shrink-0 text-[13px] text-[#f5a623]" title="The results below include your changes; the preset list on the left shows the saved version">Not saved</span>
                ) : outdated && (
                  <span className="shrink-0 text-[13px] text-[#9598a1]" title="Your saved version is not live yet">Live: {appliedOn(liveHere!.appliedAt)} version</span>
                )}
                <div className="ml-auto flex shrink-0 items-center gap-2">
                  {/* the one next step: save the edits, then make what is saved live */}
                  {unsaved ? (
                    <button type="button" disabled={busy} onClick={() => void act(() => saveNow(selected, settings), `Saved “${selected.name}”.`)} className={primary}>Save</button>
                  ) : outdated && (
                    <button
                      type="button"
                      disabled={busy}
                      title={`Live still trades the version from ${appliedOn(liveHere!.appliedAt)}. Shows what will change before anything is replaced.`}
                      onClick={() => setAsk({ kind: 'update', preset: selected })}
                      className={goLive}
                    >
                      Update live…
                    </button>
                  )}
                  <button type="button" aria-pressed={view.settings} onClick={() => setView({ settings: !view.settings })} className={`${button} ${view.settings ? 'bg-[#2a2e39]' : ''}`}>Settings</button>
                  <More
                    items={[
                      ...(unsaved ? [['Reset to saved', () => resetToSaved(selected)] as const] : []),
                      ...(unsaved && outdated ? [['Make saved version live…', () => setAsk({ kind: 'update', preset: selected })] as const] : []),
                      ['Save as new', () => askName('Save as a new preset', 'Save', `${selected.name} 2`, settings, market, { from: selected })],
                      ['Rename', liveHere ? null : () => askName('Rename preset', 'Rename', selected.name, selected.settings, market, { rename: selected })],
                      ...MARKETS.filter((m) => m.id !== market).map((m) => [`Copy to ${m.copy}`, () => askName(`Copy to ${m.copy}`, 'Copy', copyName(selected.name, m.id), cfgFor(settings, market, m.id), m.id)] as const),
                      ['Use on the chart', () => {
                        writeShared(full(settings));
                        setChartCfg(readShared());
                        setMessage({ text: 'The chart’s AR Strategy now uses these settings.' });
                      }],
                      ['Run again', () => runAgain(true)],
                      ['Delete', liveHere ? null : () => setAsk({ kind: 'delete', preset: selected })],
                    ]}
                    note={liveHere ? 'Switch it off to rename or delete it.' : undefined}
                  />
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-[#9598a1]">
                <label htmlFor="ar-compare">Compare with</label>
                <select id="ar-compare" value={compareId} onChange={(e) => {
                  const pick = e.target.value;
                  // a pick made while editing lasts for that edit
                  if (unsaved) setAgainst({ id: idOf(selected), pick });
                  else setView((v) => ({ compare: { ...v.compare, [market]: pick } }));
                }} className={`${field} max-w-[220px]`}>
                  {unsaved && <option value="saved">Its saved version</option>}
                  <option value="none">Nothing</option>
                  {others.map((p) => <option key={idOf(p)} value={idOf(p)}>{p.name}{liveOf(p) ? ' (live)' : ''}</option>)}
                  {chartCfg && <option value="chart">The chart’s settings</option>}
                </select>
                <label htmlFor="ar-days">over</label>
                {days}
              </div>
              {compared && <Different items={diff} label={compareId === 'saved' ? 'Changed:' : 'Different:'} />}

              {replay.error && (
                <p role="alert" className="mt-4 text-[13px] text-[#f7a1a8]">{replay.error} <button type="button" onClick={() => runAgain()} className={link}>Try again</button></p>
              )}
              {replay.items && !(replay.stale && replay.error) && (
                // the last results, until the new ones are in: not to be opened as this preset's
                <div className={replay.stale ? 'pointer-events-none opacity-50' : ''} inert={replay.stale} aria-busy={replay.running}>
                  <Results items={replay.items} preset={side} compared={compared} was={compareId === 'saved' ? 'saved' : 'compared'} onOpen={showOnChart} />
                </div>
              )}
            </>
          )}
        </div>

        {view.settings && selected && settings && !together && (
          <aside aria-label="Settings" className="fixed inset-y-0 right-0 z-30 flex w-[min(420px,100vw)] flex-col border-l border-[#2a2e39] bg-[#131722] shadow-2xl xl:sticky xl:inset-auto xl:top-16 xl:z-0 xl:h-[calc(100vh-4rem)] xl:shrink-0 xl:shadow-none">
            <div className="flex items-center justify-between border-b border-[#2a2e39] px-4 py-2.5">
              <h2 className="text-[14px] font-semibold text-white">Settings</h2>
              <label className="ml-auto mr-3 flex cursor-pointer items-center gap-1.5 text-[12px] text-[#9598a1]">
                <input type="checkbox" checked={view.explain} onChange={(e) => setView({ explain: e.target.checked })} className="accent-[#2962ff]" />
                Explain each setting
              </label>
              <button type="button" aria-label="Close settings" onClick={() => setView({ settings: false })} className="min-h-8 rounded px-2 text-[18px] text-[#b2b5be] hover:text-white">×</button>
            </div>
            {unsaved && (
              <div className="flex items-center justify-between gap-3 border-b border-[#2a2e39] px-4 py-2 text-[13px] text-[#f5a623]">
                Changes not saved
                <button type="button" disabled={busy} onClick={() => resetToSaved(selected)} className={`${link} min-h-8 px-1`}>Reset to saved</button>
              </div>
            )}
            <div className={`min-h-0 flex-1 overflow-auto px-4 py-2 ${view.explain ? '' : 'ar-brief'}`} data-tv-ui>
              <ArStrategyFields
                key={idOf(selected)}
                cfg={{ ...makeIndicator('arstrat', []), arStrat: settings }}
                timeZone={arTimeZone(market)}
                baseline={compared && compareId !== 'saved' ? { cfg: compared.cfg, label: 'different' } : { cfg: selected.settings, label: 'changed' }}
                onChange={(c) => edit({ ...(c.arStrat ?? {}) })}
              />
            </div>
          </aside>
        )}
      </div>

      {brokers && <Brokers onClose={() => setBrokers(false)} />}
      {ask?.kind === 'name' && (
        <NameDialog
          title={ask.title}
          action={ask.action}
          initial={ask.name}
          busy={busy}
          taken={(name) => presets.some((p) => idOf(p) === presetId(name, ask.market) && !(ask.rename && idOf(p) === idOf(ask.rename)))}
          onClose={() => setAsk(null)}
          onSubmit={submitName}
        />
      )}
      {ask?.kind === 'live' && (
        <GoLive
          preset={ask.preset}
          settings={ask.settings}
          unsaved={ask.unsaved}
          live={live}
          busy={busy}
          onClose={() => setAsk(null)}
          onGo={() => void act(async () => {
            if (ask.unsaved) await saveNow(ask.preset, ask.settings);
            await store$.setLive(ask.preset, true);
          }, `“${ask.preset.name}” is live.`)}
        />
      )}
      {ask?.kind === 'update' && (
        <UpdateLive
          preset={ask.preset}
          running={liveOf(ask.preset)}
          changed={changes(arDefaults(market), full(liveOf(ask.preset)?.cfg ?? {}), full(ask.preset.settings))}
          unsaved={!!view.drafts[idOf(ask.preset)] && !sameCfg(full(view.drafts[idOf(ask.preset)]!), full(ask.preset.settings))}
          live={live}
          busy={busy}
          onClose={() => setAsk(null)}
          onGo={() => void act(() => store$.setLive(ask.preset, true), `The saved version of “${ask.preset.name}” is now live.`)}
        />
      )}
      {ask?.kind === 'delete' && (
        <Dialog title={`Delete “${ask.preset.name}”?`} onClose={() => setAsk(null)}>
          <p className="mt-2">Its settings are removed for good. Trades it took stay on AR auto.</p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => setAsk(null)} className={button}>Cancel</button>
            <button type="button" disabled={busy} onClick={() => void act(async () => { await store$.remove(ask.preset); dropDraft(idOf(ask.preset)); }, `Deleted “${ask.preset.name}”.`)} className={`${primary} bg-[#c62f3b] hover:bg-[#a82630]`}>Delete</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

/** "₹32,349 · 20 trades · 85% won" under a name in the list. */
function TallyLine({ tally: t }: { tally: Pick<Tally, 'net' | 'count' | 'winRate'> | undefined }) {
  return (
    <span className="block text-[12px] tabular-nums text-[#9598a1]">
      {t ? <><span className={tone(t.net)}>{money(t.net)}</span> · {plural(t.count, 'trade')}{t.count > 0 && <> · <span title="Win rate">{Math.round(100 * t.winRate)}% won</span></>}</> : '–'}
    </span>
  );
}

const FIRST_CHIPS = 6;

/** The settings that differ from the compared preset, before → after. */
function Different({ items, label }: { items: string[]; label: string }) {
  const [all, setAll] = useState(false);
  if (!items.length) return <p className="mt-2 text-[13px] text-[#9598a1]">Same settings as the preset it is compared with.</p>;
  const shown = all ? items : items.slice(0, FIRST_CHIPS);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[12px]">
      <span className="text-[13px] text-[#9598a1]">{label}</span>
      {shown.map((item) => <span key={item} className="rounded bg-[#1e222d] px-2 py-1">{item}</span>)}
      {items.length > FIRST_CHIPS && (
        <button type="button" onClick={() => setAll(!all)} className={`${link} px-1 py-1`}>{all ? 'Fewer' : `${items.length - FIRST_CHIPS} more`}</button>
      )}
    </div>
  );
}

function Empty({ market, futures, onNew, onCopy }: { market: PresetMarket; futures: Preset[]; onNew: () => void; onCopy: (p: Preset) => void }) {
  const copies = market !== 'futures' && futures.length > 0;
  return (
    <div className="max-w-[520px] py-6 text-[14px]">
      <h2 className="text-[18px] font-bold text-white">No {market === 'stocks' ? 'stock' : COPY[market]} presets yet</h2>
      <p className="mt-2 text-[#b2b5be]">
        {copies ? `Start from the standard settings, or copy a futures preset and change it for ${COPY[market]}.` : 'Start from the standard settings and change what you want to test.'}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={onNew} className={primary}>New preset</button>
        {copies && (
          <select
            aria-label="Copy a futures preset"
            value=""
            onChange={(e) => {
              const p = futures.find((x) => idOf(x) === e.target.value);
              if (p) onCopy(p);
            }}
            className={field}
          >
            <option value="">Copy a futures preset…</option>
            {futures.map((p) => <option key={idOf(p)} value={idOf(p)}>{p.name}</option>)}
          </select>
        )}
      </div>
    </div>
  );
}

function More({ items, note }: { items: readonly (readonly [string, (() => void) | null])[]; note?: string }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: Event) => {
      const el = ref.current;
      if (!el?.open) return;
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !el.contains(e.target as Node)) el.open = false;
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, []);
  return (
    <details ref={ref} className="relative">
      <summary aria-label="More" className={`${button} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>•••</summary>
      <div className="absolute right-0 top-full z-20 mt-1 w-52 rounded-md border border-[#363a45] bg-[#1e222d] py-1 text-[13px] shadow-xl">
        {items.map(([label, run]) => (
          <button
            key={label}
            type="button"
            disabled={!run}
            onClick={() => {
              if (ref.current) ref.current.open = false;
              run?.();
            }}
            className="block min-h-9 w-full px-3 text-left hover:bg-[#2a2e39] disabled:text-[#5d606b] disabled:hover:bg-transparent"
          >
            {label}
          </button>
        ))}
        {note && <p className="px-3 py-1.5 text-[12px] text-[#9598a1]">{note}</p>}
      </div>
    </details>
  );
}

function NameDialog({ title, action, initial, busy, taken, onClose, onSubmit }: {
  title: string;
  action: string;
  initial: string;
  busy: boolean;
  taken: (name: string) => boolean;
  onClose: () => void;
  onSubmit: (name: string) => void;
}) {
  const [name, setName] = useState(initial);
  const trimmed = name.trim();
  const problem = trimmed && taken(trimmed) ? 'That name is already used.' : '';
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (trimmed && !problem) onSubmit(trimmed);
  };
  return (
    <Dialog title={title} onClose={onClose}>
      <form onSubmit={submit}>
        <label htmlFor="ar-name" className="mt-3 block text-[#b2b5be]">Name</label>
        <input id="ar-name" autoFocus maxLength={60} value={name} onChange={(e) => setName(e.target.value)} aria-describedby="ar-name-problem" className={`${field} mt-1 w-full`} />
        <p id="ar-name-problem" aria-live="polite" className="mt-1 min-h-5 text-[12px] text-[#f7a1a8]">{problem}</p>
        <div className="mt-3 flex justify-end gap-2">
          <button type="button" onClick={onClose} className={button}>Cancel</button>
          <button type="submit" disabled={!trimmed || !!problem || busy} className={primary}>{action}</button>
        </div>
      </form>
    </Dialog>
  );
}
