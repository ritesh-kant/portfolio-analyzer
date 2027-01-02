'use client';

import Link from 'next/link';
import { type FormEvent, type KeyboardEvent as ReactKeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
import { MoneyControls, type Need, useMoney } from './money-sim';
import { GoLive, UpdateAllLive, UpdateLive, appliedOn, offNote } from './go-live';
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

/** The name offered for a copy: "stocks-fib" from "fib", "futures-fib", "stock_fib" or "crypto-fib". */
const copyName = (name: string, to: PresetMarket) => `${to}-${baseName(name)}`;
/** A preset's name without its market in front: "fib" and "stock-fib" are the same preset in two markets. */
const baseName = (name: string) => name.replace(/^(futures?|stocks?|crypto)[-_]/i, '');
const COPY = Object.fromEntries(MARKETS.map((m) => [m.id, m.copy])) as Record<PresetMarket, string>;

type Ask =
  | { kind: 'name'; title: string; action: string; name: string; settings: Settings; market: PresetMarket; rename?: Preset; from?: Preset; /** Asked from the list: what is open stays open. */ stay?: boolean; /** A name already used there is synced (overwritten), not refused. */ sync?: boolean }
  | { kind: 'live'; preset: Preset; settings: Settings; unsaved: boolean }
  | { kind: 'update'; preset: Preset }
  | { kind: 'updateAll' }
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
  const [money$, setMoney] = useMoney();
  /** The least money that takes every trade of the live presets, once they are added up. */
  const [need, setNeed] = useState<Need | null>(null);
  const [busy, setBusy] = useState(false);
  const [brokers, setBrokers] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [chartCfg, setChartCfg] = useState<Settings | null>(null);
  /** The menu of a preset in the list, and where it opens. */
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  /** The preset whose settings are shown while another one stays open: nothing is replayed for it. */
  const [aside, setAside] = useState<string | null>(null);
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
  /** As the list shows them: the live ones first, each group by name. */
  const listed = [...mine].sort((a, b) => Number(!!liveOf(b)) - Number(!!liveOf(a)) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  const canTrade = live?.traded.includes(market) ?? false;
  const selected = mine.find((p) => idOf(p) === view?.open[market]) ?? mine.find((p) => liveOf(p)) ?? mine[0] ?? null;
  /** A preset's settings with the edits not saved yet. */
  const editedOf = (p: Preset): Settings => view?.drafts[idOf(p)] ?? p.settings;
  const unsavedOf = (p: Preset) => !!view?.drafts[idOf(p)] && !sameCfg(full(editedOf(p)), full(p.settings));
  const settings = selected && editedOf(selected);
  const unsaved = !!selected && unsavedOf(selected);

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
    return l ? [{ id: idOf(p), name: p.name, cfg: full(l.cfg ?? p.settings), since: l.appliedAt, ...(l.outdated && l.cfg ? { version: appliedOn(l.appliedAt) } : {}) }] : [];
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
  const open = (id: string) => {
    setAside(null);
    setView((v) => ({ open: { ...v.open, [market]: id }, together: { ...v.together, [market]: false } }));
  };
  /** Its settings, without opening it: what is on the right stays, and nothing is replayed. */
  const showSettings = (p: Preset) => {
    setAside(p === selected && !together ? null : idOf(p));
    setView({ settings: true });
  };
  const closeSettings = () => {
    setAside(null);
    setView({ settings: false });
  };
  const dropDraft = (id: string) => setView((v) => ({ drafts: Object.fromEntries(Object.entries(v.drafts).filter(([k]) => k !== id)) }));
  const edit = (p: Preset, next: Settings) => setView((v) => ({ drafts: { ...v.drafts, [idOf(p)]: next } }));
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
  const askName = (title: string, action: string, name: string, cfg: Settings, to: PresetMarket = market, more: { rename?: Preset; from?: Preset; stay?: boolean; sync?: boolean } = {}) =>
    setAsk({ kind: 'name', title, action, name, settings: cfg, market: to, ...more });
  const presetAt = (name: string, at: PresetMarket) => presets.find((p) => idOf(p) === presetId(name, at));
  /** A copy to stocks or crypto & gold overwrites the preset of that name there, once ("Sync"); a futures preset is never overwritten by one. */
  const canSync = (to: PresetMarket) => to !== 'futures';
  const copyTo = (p: Preset, to: PresetMarket, stay: boolean): MenuItem => {
    const name = copyName(p.name, to);
    const same = (q: Preset) => q.market === to && baseName(q.name).toLowerCase() === baseName(p.name).toLowerCase();
    const there = canSync(to) ? (presetAt(name, to) ?? presets.find(same)) : undefined;
    return [`${there ? 'Sync to' : 'Copy to'} ${COPY[to]}`, () => askName(`Copy to ${COPY[to]}`, 'Copy', there?.name ?? name, cfgFor(editedOf(p), market, to), to, { stay, sync: canSync(to) })];
  };
  /** What syncing these settings to a preset does to it, in a line. */
  const syncNote = (there: Preset, cfg: Settings) => {
    const n = changes(arDefaults(there.market), fullOf(there.market, there.settings), fullOf(there.market, cfg)).length;
    const draft = view.drafts[idOf(there)];
    const edits = draft && !sameCfg(fullOf(there.market, draft), fullOf(there.market, there.settings));
    return `Already in ${COPY[there.market]}${n ? `. Syncing now will change ${plural(n, 'setting')}` : ' with the same settings'}.${edits ? ' Its unsaved edits will be dropped.' : ''}`;
  };
  const submitName = (typed: string) => {
    if (ask?.kind !== 'name') return;
    const { rename, from, stay } = ask;
    const there = ask.sync ? presetAt(typed, ask.market) : undefined;
    const name = there?.name ?? typed;
    const next = { name, market: ask.market, settings: rename ? rename.settings : fullOf(ask.market, ask.settings) };
    void act(async () => {
      await store$.save(next, rename?.name);
      setView((v) => {
        const old = rename && v.drafts[idOf(rename)];
        const drafts = { ...v.drafts, ...(old ? { [idOf(next)]: old } : {}) };
        if (rename && idOf(rename) !== idOf(next)) delete drafts[idOf(rename)];
        if (from) delete drafts[idOf(from)]; // its unsaved changes are the new preset's now
        if (there) delete drafts[idOf(there)]; // edits of the version just replaced
        if (rename) {
          const renamed = (id: string | undefined) => (id === idOf(rename) ? idOf(next) : id);
          return { open: { ...v.open, [market]: selected === rename ? idOf(next) : v.open[market] }, compare: { ...v.compare, [market]: renamed(v.compare[market]) }, drafts };
        }
        if (stay) return { drafts };
        return { market: next.market, open: { ...v.open, [next.market]: idOf(next) }, together: { ...v.together, [next.market]: false }, drafts };
      });
      if (!stay) setAside(null);
      else if (rename) setAside((id) => (id === idOf(rename) ? idOf(next) : id));
    }, `${rename ? 'Renamed to' : there ? 'Synced to' : 'Saved'} “${name}”${next.market === market ? '' : ` in ${COPY[next.market]}`}.`);
  };
  const toggleLive = (p: Preset, on: boolean) => {
    if (on) setAsk({ kind: 'live', preset: p, settings: editedOf(p), unsaved: unsavedOf(p) });
    else void act(() => store$.setLive(p, false), offNote(live, p));
  };

  /** The live presets here that were saved with other settings since they went live. */
  const behind = mine.filter((p) => liveOf(p)?.outdated);
  /** Makes the saved version of each live; one that fails does not stop the others. */
  const updateAll = (list: Preset[]) => act(async () => {
    const failed: string[] = [];
    for (const p of list) {
      try {
        await store$.setLive(p, true);
      } catch (e) {
        failed.push(`“${p.name}”: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    if (failed.length) throw new Error(`${list.length - failed.length} of ${plural(list.length, 'live preset')} updated. Not updated: ${failed.join('; ')}`);
  }, `${plural(list.length, 'live preset')} updated to the saved version.`);

  const liveCount = live?.lives.length ?? 0;
  const liveHere = selected && liveOf(selected);
  const outdated = !!liveHere && liveHere.outdated;
  const diff = side && compared ? changes(arDefaults(market), compared.cfg, side.cfg) : [];
  const symbols = replay.items ? new Set(replay.items.map((i) => i.session.market)).size : 0;
  const livesFutures = live?.lives.filter((l) => l.market === 'futures') ?? [];

  /** What can be done with a preset; from the list (`stay`) without opening it, or what comes of it. */
  const actionsOf = (p: Preset, stay = false): MenuItem[] => {
    const [on, edited, dirty] = [liveOf(p), editedOf(p), unsavedOf(p)];
    const shown = p === selected && !together;
    return [
      ...(stay ? [['Settings', () => showSettings(p)] as const] : []),
      ...(dirty ? [['Reset to saved', () => resetToSaved(p)] as const] : []),
      // beside the open preset's name this has its own button, once nothing is left to save
      ...(on?.outdated && (stay || dirty) ? [[dirty ? 'Make saved version live…' : 'Update live…', () => setAsk({ kind: 'update', preset: p })] as const] : []),
      ['Save as new', () => askName('Save as a new preset', 'Save', `${p.name} 2`, edited, market, { from: p, stay })],
      ['Rename', on ? null : () => askName('Rename preset', 'Rename', p.name, p.settings, market, { rename: p, stay })],
      ...MARKETS.filter((m) => m.id !== market).map((m) => copyTo(p, m.id, stay)),
      ['Use on the chart', () => {
        writeShared(full(edited));
        setChartCfg(readShared());
        setMessage({ text: 'The chart’s AR Strategy now uses these settings.' });
      }],
      ...(shown ? [['Run again', () => runAgain(true)] as const] : []),
      ['Delete', on ? null : () => setAsk({ kind: 'delete', preset: p })],
    ];
  };
  const noteOf = (p: Preset) => (liveOf(p) ? 'Switch it off to rename or delete it.' : undefined);
  const menuOf = menu && mine.find((p) => idOf(p) === menu.id);

  // the settings on the right: of a preset picked in the list's menu, else of the open one
  const beside = mine.find((p) => idOf(p) === aside);
  const target = beside ?? (together ? null : selected);
  const besideLive = beside && liveOf(beside);

  /** The days to replay, and how far that is. */
  const pickDays = (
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
    </>
  );
  // always there and always as wide, so nothing below moves when a replay starts or ends
  const covered = (
    <span className="min-h-5 min-w-40 tabular-nums sm:ml-auto sm:text-right">
      {replay.running ? (replay.total ? `Replaying ${replay.done} of ${replay.total}` : 'Finding sessions…')
        : replay.items && !replay.error && `${plural(symbols, one)}, ${plural(replay.items.length, 'session')}`}
    </span>
  );
  const days = <>{pickDays}{covered}</>;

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
                setAside(null);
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
        <aside aria-label={`${market} presets`} className="shrink-0 border-b border-[#2a2e39] py-3 lg:w-[288px] lg:border-b-0 lg:border-r">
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
                <button type="button" aria-current={together ? 'true' : undefined} onClick={() => { setAside(null); setView((v) => ({ together: { ...v.together, [market]: true } })); }} className="w-full px-3.5 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#7ea4ff]">
                  <span className="block text-[13px] font-semibold text-[#d1d4dc]">All live presets</span>
                  <TallyLine tally={sumTallies(liveSides.map((s) => tallyOf(s.cfg)))} />
                </button>
              </li>
            )}
            {listed.map((p) => {
              const shownHere = p === selected && !together;
              const t = tallyOf(full(p.settings));
              const on = !!liveOf(p);
              return (
                <li
                  key={idOf(p)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setMenu({ id: idOf(p), x: e.clientX, y: e.clientY });
                  }}
                  className={`flex items-center gap-1.5 pr-3.5 ${shownHere ? 'bg-[#1e2a4a]' : menuOf === p ? 'bg-[#1a1e29]' : 'hover:bg-[#1a1e29]'}`}
                >
                  <button type="button" aria-current={shownHere ? 'true' : undefined} onClick={() => open(idOf(p))} className="min-w-0 flex-1 py-2 pl-3.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#7ea4ff]">
                    <span className="flex items-center gap-1.5 text-[13px] font-semibold text-[#d1d4dc]">
                      <span className="truncate" title={p.name}>{p.name}</span>
                      {unsavedOf(p) && <span role="img" aria-label="Changes not saved" title="Changes not saved" className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#f5a623]" />}
                    </span>
                    <TallyLine tally={t} />
                  </button>
                  <button
                    type="button"
                    aria-label={`${p.name}: settings and more`}
                    aria-haspopup="menu"
                    aria-expanded={menuOf === p}
                    title="Settings and more (or right-click)"
                    onClick={(e) => {
                      const at = e.currentTarget.getBoundingClientRect();
                      setMenu(menuOf === p ? null : { id: idOf(p), x: at.left, y: at.bottom + 4 });
                    }}
                    className="flex h-7 w-6 shrink-0 items-center justify-center rounded text-[#9598a1] hover:bg-[#2a2e39] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#7ea4ff]"
                  >
                    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><circle cx="8" cy="3" r="1.4" /><circle cx="8" cy="8" r="1.4" /><circle cx="8" cy="13" r="1.4" /></svg>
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
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-[18px] font-bold text-white">All live presets</h2>
                <button
                  type="button"
                  disabled={busy || !canTrade || !behind.length}
                  title={behind.length ? `Saved since they went live: ${behind.map((p) => p.name).join(', ')}. Shows what will change first.` : 'Every live preset already trades its saved version'}
                  onClick={() => setAsk({ kind: 'updateAll' })}
                  className={behind.length ? goLive : button}
                >
                  {behind.length ? `Update live (${behind.length})…` : 'Live is up to date'}
                </button>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-[#9598a1]">
                <label htmlFor="ar-days">Replayed over</label>
                {pickDays}
                <MoneyControls setting={money$} need={need} onChange={setMoney} />
                {covered}
              </div>
              {replay.error && (
                <p role="alert" className="mt-4 text-[13px] text-[#f7a1a8]">{replay.error} <button type="button" onClick={() => runAgain()} className={link}>Try again</button></p>
              )}
              <Together key={market} setting={money$} onSetting={setMoney} onNeed={setNeed} sides={liveSides} replay={replay} onOpen={showOnChart} onPreset={open} />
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
                  <button type="button" aria-pressed={view.settings && !beside} onClick={() => (view.settings && !beside ? closeSettings() : showSettings(selected))} className={`${button} ${view.settings && !beside ? 'bg-[#2a2e39]' : ''}`}>Settings</button>
                  <More items={actionsOf(selected)} note={noteOf(selected)} />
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

        {view.settings && target && (
          <aside aria-label="Settings" className="fixed inset-y-0 right-0 z-30 flex w-[min(420px,100vw)] flex-col border-l border-[#2a2e39] bg-[#131722] shadow-2xl xl:sticky xl:inset-auto xl:top-16 xl:z-0 xl:h-[calc(100vh-4rem)] xl:shrink-0 xl:shadow-none">
            <div className="flex items-center justify-between border-b border-[#2a2e39] px-4 py-2.5">
              <h2 className="min-w-0 truncate text-[14px] font-semibold text-white" title={beside?.name}>{beside ? beside.name : 'Settings'}</h2>
              <label className="ml-auto mr-3 flex shrink-0 pl-3 cursor-pointer items-center gap-1.5 text-[12px] text-[#9598a1]">
                <input type="checkbox" checked={view.explain} onChange={(e) => setView({ explain: e.target.checked })} className="accent-[#2962ff]" />
                Explain each setting
              </label>
              <button type="button" aria-label="Close settings" onClick={closeSettings} className="min-h-8 rounded px-2 text-[18px] text-[#b2b5be] hover:text-white">×</button>
            </div>
            {unsavedOf(target) ? (
              <div className="flex items-center gap-3 border-b border-[#2a2e39] px-4 py-2 text-[13px] text-[#f5a623]">
                <span className="mr-auto">Changes not saved</span>
                <button type="button" disabled={busy} onClick={() => resetToSaved(target)} className={`${link} min-h-8 px-1`}>Reset to saved</button>
                {/* the open preset is saved beside its name */}
                {beside && <button type="button" disabled={busy} onClick={() => void act(() => saveNow(beside, editedOf(beside)), `Saved “${beside.name}”.`)} className={primary}>Save</button>}
              </div>
            ) : beside && besideLive?.outdated && (
              <div className="flex items-center justify-between gap-3 border-b border-[#2a2e39] px-4 py-2 text-[13px] text-[#9598a1]">
                Live: {appliedOn(besideLive.appliedAt)} version
                <button type="button" disabled={busy} onClick={() => setAsk({ kind: 'update', preset: beside })} className={goLive}>Update live…</button>
              </div>
            )}
            <div className={`min-h-0 flex-1 overflow-auto px-4 py-2 ${view.explain ? '' : 'ar-brief'}`} data-tv-ui>
              <ArStrategyFields
                key={idOf(target)}
                cfg={{ ...makeIndicator('arstrat', []), arStrat: editedOf(target) }}
                timeZone={arTimeZone(market)}
                baseline={!beside && compared && compareId !== 'saved' ? { cfg: compared.cfg, label: 'different' } : { cfg: target.settings, label: 'changed' }}
                onChange={(c) => edit(target, { ...(c.arStrat ?? {}) })}
              />
            </div>
          </aside>
        )}
      </div>

      {menu && menuOf && <PresetMenu key={`${menu.id}:${menu.x}:${menu.y}`} name={menuOf.name} x={menu.x} y={menu.y} items={actionsOf(menuOf, true)} note={noteOf(menuOf)} onClose={() => setMenu(null)} />}
      {brokers && <Brokers onClose={() => setBrokers(false)} />}
      {ask?.kind === 'name' && (
        <NameDialog
          title={ask.title}
          action={ask.action}
          initial={ask.name}
          busy={busy}
          taken={(name) => {
            const there = presetAt(name, ask.market);
            return !ask.sync && !!there && !(ask.rename && idOf(there) === idOf(ask.rename));
          }}
          syncs={(name) => {
            const there = ask.sync && presetAt(name, ask.market);
            return there ? { title: `Sync to ${COPY[ask.market]}`, note: syncNote(there, ask.settings) } : null;
          }}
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
          unsaved={unsavedOf(ask.preset)}
          live={live}
          busy={busy}
          onClose={() => setAsk(null)}
          onGo={() => void act(() => store$.setLive(ask.preset, true), `The saved version of “${ask.preset.name}” is now live.`)}
        />
      )}
      {ask?.kind === 'updateAll' && (
        <UpdateAllLive
          items={behind.map((p) => ({ preset: p, running: liveOf(p), changed: changes(arDefaults(market), full(liveOf(p)?.cfg ?? {}), full(p.settings)) }))}
          unsaved={mine.filter((p) => liveOf(p) && unsavedOf(p)).map((p) => p.name)}
          live={live}
          busy={busy}
          onClose={() => setAsk(null)}
          onGo={(list) => void updateAll(list)}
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

/** A label and what it does; null = not now. */
type MenuItem = readonly [string, (() => void) | null];
const menuBox = 'w-52 rounded-md border border-[#363a45] bg-[#1e222d] py-1 text-[13px] shadow-xl';
const menuItem = 'block min-h-9 w-full px-3 text-left hover:bg-[#2a2e39] disabled:text-[#5d606b] disabled:hover:bg-transparent';

/** The menu of a preset in the list, at the pointer or under its button: over the page, as the list itself scrolls. */
function PresetMenu({ name, x, y, items, note, onClose }: { name: string; x: number; y: number; items: MenuItem[]; note?: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ left: x, top: y });
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const el = ref.current!;
    const before = document.activeElement;
    setAt({ left: Math.max(8, Math.min(x, window.innerWidth - el.offsetWidth - 8)), top: Math.max(8, Math.min(y, window.innerHeight - el.offsetHeight - 8)) });
    el.focus({ preventScroll: true });
    const away = (e: Event) => {
      const on = e.target instanceof Element ? e.target : null;
      // its own button closes it by itself
      if (!on || !(el.contains(on) || on.closest('[aria-haspopup="menu"]'))) close.current();
    };
    const gone = () => close.current();
    document.addEventListener('mousedown', away);
    window.addEventListener('scroll', away, true);
    window.addEventListener('resize', gone);
    return () => {
      document.removeEventListener('mousedown', away);
      window.removeEventListener('scroll', away, true);
      window.removeEventListener('resize', gone);
      if (el.contains(document.activeElement) && before instanceof HTMLElement) before.focus({ preventScroll: true });
    };
  }, [x, y]);
  const keys = (e: ReactKeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      return onClose();
    }
    const all = [...ref.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    const now = all.indexOf(document.activeElement as HTMLButtonElement);
    const next = { ArrowDown: now + 1, ArrowUp: now < 0 ? all.length - 1 : now - 1, Home: 0, End: all.length - 1 }[e.key];
    if (next == null) return;
    e.preventDefault();
    all[(next + all.length) % all.length]?.focus();
  };
  return (
    <div ref={ref} role="menu" aria-label={name} tabIndex={-1} onKeyDown={keys} onContextMenu={(e) => e.preventDefault()} style={at} className={`fixed z-40 outline-none ${menuBox}`}>
      {items.map(([label, run]) => (
        <button
          key={label}
          type="button"
          role="menuitem"
          disabled={!run}
          onClick={() => {
            onClose();
            run?.();
          }}
          className={`${menuItem} focus-visible:bg-[#2a2e39] focus-visible:outline-none`}
        >
          {label}
        </button>
      ))}
      {note && <p className="px-3 py-1.5 text-[12px] text-[#9598a1]">{note}</p>}
    </div>
  );
}

function More({ items, note }: { items: MenuItem[]; note?: string }) {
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
      <div className={`absolute right-0 top-full z-20 mt-1 ${menuBox}`}>
        {items.map(([label, run]) => (
          <button
            key={label}
            type="button"
            disabled={!run}
            onClick={() => {
              if (ref.current) ref.current.open = false;
              run?.();
            }}
            className={menuItem}
          >
            {label}
          </button>
        ))}
        {note && <p className="px-3 py-1.5 text-[12px] text-[#9598a1]">{note}</p>}
      </div>
    </details>
  );
}

function NameDialog({ title, action, initial, busy, taken, syncs, onClose, onSubmit }: {
  title: string;
  action: string;
  initial: string;
  busy: boolean;
  taken: (name: string) => boolean;
  /** The preset of that name is overwritten: what the dialog says then. */
  syncs: (name: string) => { title: string; note: string } | null;
  onClose: () => void;
  onSubmit: (name: string) => void;
}) {
  const [name, setName] = useState(initial);
  const trimmed = name.trim();
  const problem = trimmed && taken(trimmed) ? 'That name is already used.' : '';
  const sync = trimmed ? syncs(trimmed) : null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (trimmed && !problem) onSubmit(trimmed);
  };
  return (
    <Dialog title={sync?.title ?? title} onClose={onClose}>
      <form onSubmit={submit}>
        <label htmlFor="ar-name" className="mt-3 block text-[#b2b5be]">Name</label>
        <input id="ar-name" autoFocus maxLength={60} value={name} onChange={(e) => setName(e.target.value)} aria-describedby="ar-name-problem" className={`${field} mt-1 w-full`} />
        <p id="ar-name-problem" aria-live="polite" className={`mt-1 min-h-5 text-[12px] ${problem ? 'text-[#f7a1a8]' : 'text-[#b2b5be]'}`}>{problem || sync?.note}</p>
        <div className="mt-3 flex justify-end gap-2">
          <button type="button" onClick={onClose} className={button}>Cancel</button>
          <button type="submit" disabled={!trimmed || !!problem || busy} className={primary}>{sync ? 'Sync' : action}</button>
        </div>
      </form>
    </Dialog>
  );
}
