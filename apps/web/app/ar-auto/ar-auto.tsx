'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LiveControl } from '../../ar-trader/broker/guards';
import { isNseTradingDay } from '../../ar-trader/calendar';
import { ArLivePanel } from '../../components/ar-live-panel';
import { GoLive, offNote } from '../../components/ar/go-live';
import { RefreshButton, Switch, field, link, plural, tone } from '../../components/ar/ui';
import { type Preset, idOf, useArPresets } from '../../components/ar/use-ar-presets';
import type { ArPrice, ArPricesResponse, ArTradesResponse } from '../../lib/tv/ar-auto';
import { type FutureWatch, marketClock, shownDay } from '../../lib/tv/ar-live-view';
import { sumMoney, tradeMoney } from '../../lib/tv/ar-money';
import {
  DEFAULT_PERIOD,
  NO_TOTALS,
  type Period,
  type PeriodMode,
  fromIstInput,
  inRange,
  istDay,
  parsePeriod,
  periodKey,
  periodRange,
  reviewStats,
  sumTotals,
  toIstInput,
  totalsByPreset,
  tradeTimeMs,
} from '../../lib/tv/ar-review';
import { openOnChart } from '../../lib/tv/open-chart';
import type { TradeFocus } from '../../lib/tv/trade-focus';
import { DayBars, DaySummary } from './day';
import { OpenTrades, WaitingList } from './open-trades';
import { EquityCurve, PnlCalendar } from './overview';
import { PresetTable, type PresetRow } from './preset-table';
import { ReplayBar } from './replay-bar';
import { heading, muted, panel, toggle } from './styles';
import { TradeDetail } from './trade-detail';
import { TradeTable, exportCsv } from './trade-table';
import { CHART, UNKNOWN, cash, dayText, groupOf, marketTypeOf, runningOf, timeOf, weekdayText } from './trade-text';

/**
 * AR auto: what the live presets are doing. First the day (its result, the open trades, what the other futures wait
 * for, the trades it closed), then the results so far and every earlier trade. The period and the picked preset
 * narrow the results and the earlier trades only: the day is always whole.
 */

const REFRESH_MS = 30_000;
/** How often the prices of open trades, and what each future waits for, are read. */
const PRICES_MS = 5000;
const PERIODS: [PeriodMode, string][] = [['all', 'All time'], ['week', 'This week'], ['month', 'This month'], ['custom', 'Choose dates']];
const ACCOUNTS: Record<string, string> = { live: 'Live paper', 'nq-paper': 'NQ paper', replay: 'Replay test' };
const accountName = (a: string) => ACCOUNTS[a] ?? a;
const MODES: Record<LiveControl['mode'], [string, string]> = { off: ['Paper money, real orders off', muted], shadow: ['Paper money, shadow orders on', muted], live: ['Real orders on', 'font-semibold text-[#f7525f]'] };
/** How many earlier trades are listed before "Show all". */
const FEW = 10;

export function ArAuto() {
  const { presets, live, error: presetError, reload, setLive } = useArPresets();
  const [account, setAccount] = useState<string | null>(null);
  const [res, setRes] = useState<ArTradesResponse | null>(null);
  const [prices, setPrices] = useState<Record<string, ArPrice>>({});
  const [error, setError] = useState('');
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<Preset | null>(null);
  const [period, setPeriodState] = useState<Period>(DEFAULT_PERIOD);
  /** The chosen preset row; null = all presets. */
  const [picked, setPicked] = useState<string | null>(null);
  const [view, setView] = useState<'curve' | 'calendar'>('calendar');
  const [month, setMonth] = useState<string | null>(null);
  const [day, setDay] = useState('');
  const [cancelled, setCancelled] = useState(false);
  const [everything, setEverything] = useState(false);
  /** The trade picked in each list: an open one, one of the day's closed ones, an earlier one. */
  const [chosen, setChosen] = useState<{ open: string | null; day: string | null; earlier: string | null }>({ open: null, day: null, earlier: null });
  const [mode, setMode] = useState<LiveControl['mode'] | null>(null);
  const [watch, setWatch] = useState<FutureWatch[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const openPart = useRef<HTMLDivElement>(null);
  const dayPart = useRef<HTMLDivElement>(null);
  const earlierPart = useRef<HTMLDivElement>(null);

  const loadTrades = useCallback(async (acc: string) => {
    const r = await fetch(`/api/chart/ar-auto/trades?account=${encodeURIComponent(acc)}`, { cache: 'no-store' });
    const body = (await r.json()) as ArTradesResponse & { error?: string };
    if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
    return body;
  }, []);

  // ?account= and ?key= (a link from the chart) name an account and a trade
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const acc = q.get('account') || 'live';
    setAccount(acc);
    const key = q.get('key');
    // whichever list it is in
    setChosen({ open: key, day: key, earlier: key });
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(periodKey(acc));
    } catch {
      // storage blocked: the period just lasts for this visit
    }
    // the linked trade must be on the page, whatever period was left here
    setPeriodState(q.get('key') ? DEFAULT_PERIOD : parsePeriod(stored));
  }, []);

  const refresh = useCallback(async () => {
    if (!account) return;
    try {
      setRes(await loadTrades(account));
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [account, loadTrades]);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void refresh();
      void reload();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh, reload]);

  useEffect(() => {
    if (!account) return;
    const ctl = new AbortController();
    const read = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const r = await fetch(`/api/chart/ar-auto/prices?account=${encodeURIComponent(account)}`, { cache: 'no-store', signal: ctl.signal });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const body = (await r.json()) as ArPricesResponse;
        setPrices(body.prices);
        setWatch(body.watch);
      } catch {
        // keep the last ones, shown with their time instead of as live
        if (!ctl.signal.aborted) setPrices((old) => Object.fromEntries(Object.entries(old).map(([m, p]) => [m, { ...p, live: false }])));
      }
      if (!ctl.signal.aborted) setNow(Date.now());
    };
    void read();
    const timer = setInterval(() => void read(), PRICES_MS);
    return () => {
      ctl.abort();
      clearInterval(timer);
    };
  }, [account]);

  const setPeriod = (p: Period) => {
    setPeriodState(p);
    setDay('');
    setMonth(null);
    try {
      window.localStorage.setItem(periodKey(account ?? 'live'), JSON.stringify(p));
    } catch {
      // storage blocked or full: keep it for this visit
    }
  };

  const isLive = account === 'live';
  const all = useMemo(() => res?.trades ?? [], [res]);
  const currency = all.find((t) => t.currency)?.currency;
  /** The open trades whose price is known, by key. */
  const running = useMemo(() => new Map(all.flatMap((t) => { const r = runningOf(t, prices); return r ? [[t.key, r] as const] : []; })), [all, prices]);

  // the day: open trades, the ones it closed
  const openTrades = useMemo(() => all.filter((t) => t.status === 'open').sort((a, b) => timeOf(b) - timeOf(a)), [all]);
  const working = useMemo(() => all.filter((t) => t.status === 'working'), [all]);
  const today = istDay(now);
  // another account (a replay, the NQ one) has no "today": its last session opens the page
  const focusDay = shownDay(now, all.filter((t) => t.status !== 'cancelled').map((t) => t.day), isLive ? isNseTradingDay : () => false);
  const dayTrades = useMemo(() => all.filter((t) => t.status === 'closed' && t.day === focusDay).sort((a, b) => timeOf(b) - timeOf(a)), [all, focusDay]);
  const dayTrade = dayTrades.find((t) => t.key === chosen.day) ?? dayTrades[0] ?? null;
  const dayName = focusDay === today ? `Today, ${weekdayText(focusDay)}` : weekdayText(focusDay);

  const rows = useMemo<PresetRow[]>(() => {
    const totals = totalsByPreset(all.map((t) => ({ id: groupOf(t), at: tradeTimeMs(t), open: t.status === 'open', net: tradeMoney(t)?.net ?? null })));
    const saved = new Map((presets ?? []).map((p) => [idOf(p), p]));
    const lives = isLive ? (live?.lives ?? []) : [];
    const liveRows = lives.map((l): PresetRow => ({ id: idOf(l), name: l.name, market: l.market, since: l.appliedAt, totals: totals.get(idOf(l)) ?? NO_TOTALS, preset: saved.get(idOf(l)) }));
    const past = [...totals]
      .filter(([id]) => !liveRows.some((r) => r.id === id))
      .sort(([, a], [, b]) => b.last - a.last)
      .map(([id, sums]): PresetRow => {
        const t = all.find((x) => groupOf(x) === id)!;
        const name = id === UNKNOWN ? 'Preset not recorded' : id === CHART ? 'The chart’s settings' : t.preset!;
        return { id, name, market: marketTypeOf(t), since: null, totals: sums, preset: isLive ? saved.get(id) : undefined };
      });
    return [...liveRows, ...past];
  }, [all, presets, live, isLive]);
  const row = rows.find((r) => r.id === picked) ?? null;

  // the results: the chosen period, of the picked preset or of all
  const inPeriod = useMemo(() => {
    const range = periodRange(period, Date.now());
    return all.filter((t) => inRange(t, range));
  }, [all, period]);
  const mine = useMemo(() => (row ? inPeriod.filter((t) => groupOf(t) === row.id) : inPeriod), [inPeriod, row]);
  const closed = useMemo(() => mine.flatMap((t) => { const m = tradeMoney(t); return m ? [{ t, m }] : []; }), [mine]);
  const sum = useMemo(() => sumMoney(closed.map((c) => c.m)), [closed]);
  const stats = useMemo(() => reviewStats(closed.map(({ t, m }) => ({ key: t.key, day: t.day, at: tradeTimeMs(t), net: m.net }))), [closed]);
  const labels = useMemo(() => new Map(mine.map((t) => [t.key, `${t.market} ${t.dir}`])), [mine]);
  // the bars follow the picked preset, else the live one: how it does by itself is what the page is for
  const barsOf = row ?? rows.find((r) => r.since != null) ?? null;
  const barDays = useMemo(
    () => (barsOf ? reviewStats(inPeriod.flatMap((t) => { const m = groupOf(t) === barsOf.id ? tradeMoney(t) : null; return m ? [{ key: t.key, day: t.day, at: tradeTimeMs(t), net: m.net }] : []; })).days : stats.days),
    [barsOf, inPeriod, stats],
  );
  const name = row?.name ?? 'All presets';

  // earlier trades: everything the day above does not show, or one session picked in the calendar
  const listed = useMemo(
    () => mine
      .filter((t) => (day ? t.day === day : t.status !== 'open' && t.status !== 'working' && !(t.status === 'closed' && t.day === focusDay)) && (cancelled || t.status !== 'cancelled' || t.key === chosen.earlier))
      .sort((a, b) => timeOf(b) - timeOf(a)),
    [mine, day, focusDay, cancelled, chosen.earlier],
  );
  const cancelledCount = mine.filter((t) => t.status === 'cancelled' && (!day || t.day === day)).length;
  const earlier = listed.find((t) => t.key === chosen.earlier) ?? null;
  // a trade picked from the curve can be far down the list
  const shownRows = everything ? listed : listed.filter((t, i) => i < FEW || t === earlier);

  const pickEarlier = (key: string) => {
    // picking the shown one again puts its chart away
    const next = key === chosen.earlier ? null : key;
    setChosen((c) => ({ ...c, earlier: next }));
    if (next) requestAnimationFrame(() => earlierPart.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };
  /** A trade picked on the curve: shown in the list it is in. */
  const showTrade = (key: string) => {
    const part = openTrades.some((t) => t.key === key) ? 'open' : dayTrades.some((t) => t.key === key) ? 'day' : 'earlier';
    if (part === 'earlier' && day && all.find((t) => t.key === key)?.day !== day) setDay('');
    setChosen((c) => ({ ...c, [part]: key }));
    const place = { open: openPart, day: dayPart, earlier: earlierPart }[part];
    requestAnimationFrame(() => place.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  };
  const showOnChart = (f: TradeFocus) => {
    if (openOnChart(f)) setMessage(null);
    else setMessage({ text: 'The browser blocked the chart tab. Allow pop-ups for this site, then try again.', bad: true });
  };
  const act = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await work();
      setMessage(done ? { text: done } : null);
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : String(e), bad: true });
    } finally {
      setAsking(null);
      setBusy(false);
    }
  };
  const takeTrades = (enabled: boolean) =>
    act(async () => {
      const r = await fetch('/api/chart/ar-auto/control', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled }) });
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}`);
      await reload();
    }, enabled ? '' : 'No new trades from any preset. Open ones are managed to their exit.');


  const clock = marketClock(now, isNseTradingDay);
  const nextOpen = clock.next ? `opens ${weekdayText(clock.next)}, 09:15` : '';
  const newest = Math.max(0, ...Object.values(prices).filter((p) => p.live).map((p) => p.at));
  // stopped during market hours is a fault; stopped outside them is normal
  const [status, statusTone, statusNote] = !live
    ? ['', '', '']
    : !live.enabled ? ['Paused', 'text-[#f5a623]', 'no new trades']
    : live.running ? ['Running', 'text-[#26a69a]', newest ? `last price ${Math.max(0, Math.round((now - newest) / 1000))} s ago` : 'no price yet']
    : clock.open ? ['Not running', 'text-[#f5a623]', 'the market is open, but the trader is not answering']
    : ['Market closed', muted, nextOpen];
  const waiting = live?.trader === 'one' ? rows.filter((r) => r.since != null && r.market === 'futures').slice(1) : [];
  const others = (res?.accounts ?? []).filter((a) => a !== account);
  const calendarMonth = month ?? ([...stats.days.keys()].sort().pop() ?? today).slice(0, 7);
  const dot = statusTone.replace('text-', 'bg-');

  return (
    <div className="ar-page ar-review px-4 py-5 text-[13px] lg:px-10">
      <header className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <h1 className="text-[20px] font-bold text-white">AR auto{account && !isLive ? <span className="ml-2 text-[14px] font-semibold text-[#9598a1]">{accountName(account)}</span> : null}</h1>
        {isLive && status && (
          <p className="flex items-center gap-2">
            <span aria-hidden="true" className={`h-2 w-2 rounded-full ${dot}`} />
            <span role="status" className={`font-semibold ${statusTone}`}>{status}</span>
            <span className={muted}>{statusNote}</span>
          </p>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-x-5 gap-y-2">
          {isLive && mode && <span className={`basis-full sm:basis-auto ${MODES[mode][1]}`}>{MODES[mode][0]}</span>}
          {isLive && live && (
            <span className="flex items-center gap-2.5">
              <span aria-hidden="true">Take new trades</span>
              <Switch on={live.enabled} label="Take new trades" disabled={busy} onChange={(on) => void takeTrades(on)} />
            </span>
          )}
          <RefreshButton onRefresh={() => Promise.all([refresh(), reload()])} />
        </div>
      </header>

      {message && (
        <p role={message.bad ? 'alert' : 'status'} className={`mt-3 flex items-start justify-between gap-3 rounded-md border px-3 py-2 ${message.bad ? 'border-[#f7525f]/50 text-[#f7a1a8]' : 'border-[#26a69a]/40 text-[#8fd3ca]'}`}>
          {message.text}
          <button type="button" aria-label="Dismiss" onClick={() => setMessage(null)} className="px-1">×</button>
        </p>
      )}
      {(error || presetError) && (
        <p role="alert" className="mt-3 text-[#f7a1a8]">
          {error ? `The trades could not be loaded: ${error}` : `The presets could not be loaded: ${presetError}`}{' '}
          <button type="button" onClick={() => { void refresh(); void reload(); }} className={link}>Try again</button>
        </p>
      )}
      {waiting.length > 0 && (
        <p role="status" className="mt-3 text-[#f5a623]">
          The trader now deployed follows one preset only. {waiting.map((r) => r.name).join(', ')} will start once the new version is deployed.
        </p>
      )}

      {account === 'replay' && <div className="mt-4"><ReplayBar trades={all} onDone={() => void refresh()} /></div>}

      {!res && !error ? (
        <p role="status" className="mt-6 text-[#9598a1]">Loading trades…</p>
      ) : (
        <>
          {(isLive || all.length > 0) && (
            <DaySummary title={dayName} closed={dayTrades.flatMap((t) => tradeMoney(t) ?? [])} open={openTrades} running={running} currency={currency} />
          )}
          {(isLive || openTrades.length > 0) && (
            <div ref={openPart} className="scroll-mt-20">
              <OpenTrades trades={openTrades} working={working} running={running} picked={chosen.open} now={now} onPick={(key) => setChosen((c) => ({ ...c, open: key }))} onOpen={showOnChart} />
            </div>
          )}

          <div className="mt-6 grid items-start gap-x-5 gap-y-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,480px)]">
            <div ref={dayPart} className="min-w-0 scroll-mt-20">
              <section aria-label="Closed trades of the day">
                <div className="flex flex-wrap items-baseline gap-x-3">
                  <h2 className={heading}>Closed {focusDay === today ? 'today' : `on ${dayText(focusDay)}`}</h2>
                  {dayTrades.length > 1 && <span className={muted}>pick a trade to see its chart</span>}
                </div>
                <div className="mt-3 space-y-3">
                  {dayTrades.length ? (
                    <TradeTable label="Closed trades of the day" trades={dayTrades} running={running} selected={dayTrade?.key ?? null} onPick={(key) => setChosen((c) => ({ ...c, day: key }))} />
                  ) : (
                    <p className={`${panel} px-5 py-4 ${muted}`}>{all.length ? 'No trade has closed yet.' : 'No trades yet.'}</p>
                  )}
                  {dayTrade && <aside aria-label="Selected trade" className={`${panel} p-5`}><TradeDetail key={dayTrade.key} trade={dayTrade} onOpen={showOnChart} /></aside>}
                </div>
              </section>
            </div>
            <div className="min-w-0 space-y-6">
              {isLive && <WaitingList watch={watch} prices={prices} status={live?.running ? 'Reading the futures…' : clock.next ? `The trader is not running. The market ${nextOpen}.` : 'The trader is not running.'} />}
              <section aria-label="Presets">
                <div className="mb-3 flex items-baseline gap-3"><h2 className={heading}>Presets</h2><span className={muted}>all time</span></div>
                <PresetTable rows={rows} total={sumTotals(rows.map((r) => r.totals))} picked={row?.id ?? null} currency={currency} live={isLive}
                  canTrade={(m) => live?.traded.includes(m) ?? false} busy={busy}
                  onPick={(id) => { setPicked(id); setDay(''); }}
                  onSwitch={(r, on) => {
                    if (!on) void act(() => setLive(r, false), offNote(live, r));
                    else if (r.preset) setAsking(r.preset);
                  }}
                />
                {isLive && <div className="mt-3"><ArLivePanel onMode={setMode} /></div>}
              </section>
            </div>
          </div>

          <section aria-label="Results so far" className="mt-8">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div className="flex flex-wrap items-baseline gap-x-3"><h2 className={heading}>Results so far</h2><span className={muted}>closed trades, net after costs</span></div>
              <div className="flex flex-wrap items-center gap-2">
                <select aria-label="Period" value={period.mode} onChange={(e) => setPeriod({ ...period, mode: e.target.value as PeriodMode, ...(e.target.value === 'custom' && period.from == null ? { from: Date.now() - 7 * 86_400_000 } : {}) })} className={field}>
                  {PERIODS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
                {period.mode === 'custom' && (
                  <span className="flex flex-wrap items-center gap-2 text-[#9598a1]">
                    <input type="datetime-local" aria-label="From" value={period.from != null ? toIstInput(period.from) : ''} max={period.to != null ? toIstInput(period.to) : undefined} onChange={(e) => setPeriod({ ...period, from: fromIstInput(e.target.value) })} className={field} />
                    to
                    <input type="datetime-local" aria-label="To (empty is now)" title="Leave empty for now" value={period.to != null ? toIstInput(period.to) : ''} min={period.from != null ? toIstInput(period.from) : undefined} onChange={(e) => setPeriod({ ...period, to: fromIstInput(e.target.value) })} className={field} />
                  </span>
                )}
              </div>
            </div>
            {!closed.length && !barDays.size ? (
              <p className={`${panel} mt-3 px-5 py-4 ${muted}`}>No closed trades in this period{row ? ` for ${row.name}` : ''}.</p>
            ) : (
              <div className="mt-3 grid items-start gap-5 xl:grid-cols-[minmax(0,480px)_minmax(0,1fr)]">
                <div className="min-w-0 space-y-5">
                  {barDays.size > 0 && <DayBars title={barsOf?.name ?? 'All trades'} days={barDays} today={today} currency={currency} />}
                  <div className={`${panel} p-5`}>
                    <div className="flex items-baseline justify-between gap-3">
                      <h3 className="min-w-0 truncate text-[14px] font-bold text-white">{name}</h3>
                      <p className={`text-[22px] font-bold tabular-nums ${tone(sum.net)}`}>{cash(sum.net, currency)}</p>
                    </div>
                    <dl className="mt-2">
                      {([
                        ['Before costs', cash(sum.gross, currency)],
                        ['Costs', cash(-sum.charges, currency)],
                        ['Won', closed.length ? `${Math.round((100 * stats.wins) / closed.length)}% of ${closed.length}` : '–'],
                        ['Largest fall', cash(stats.maxDrawdown, currency)],
                      ] as const).map(([label, value]) => (
                        <div key={label} className="flex justify-between gap-3 border-t border-[#2a2e39] py-2" title={label === 'Largest fall' ? 'From the highest running net to the lowest point after it' : undefined}>
                          <dt className={muted}>{label}</dt>
                          <dd className="font-semibold tabular-nums">{value}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                </div>
                <div className={`${panel} min-w-0 p-5`}>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="text-[14px] font-bold text-white">{view === 'curve' ? 'Running net' : 'Net by day'} <span className={`font-medium ${muted}`}>{row ? row.name : 'all presets'}</span></h3>
                    <div role="group" aria-label="View" className="flex">
                      {(['curve', 'calendar'] as const).map((v) => (
                        <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={toggle(view === v)}>{v === 'curve' ? 'Curve' : 'Calendar'}</button>
                      ))}
                    </div>
                  </div>
                  {!closed.length ? (
                    <p className={muted}>No closed trades in this period.</p>
                  ) : view === 'curve' ? (
                    <EquityCurve stats={stats} cur={currency} labels={labels} selected={chosen.earlier} onSelect={showTrade} />
                  ) : (
                    <PnlCalendar month={calendarMonth} onMonth={setMonth} days={stats.days} cur={currency} day={day} onDay={(d) => { setDay(d); if (d) requestAnimationFrame(() => earlierPart.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })); }} />
                  )}
                </div>
              </div>
            )}
          </section>

          <section aria-label="Earlier trades" className="mt-8">
            <div ref={earlierPart} className="flex scroll-mt-20 flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 className={heading}>{day ? `Trades on ${dayText(day)}` : 'Earlier trades'}</h2>
              <span className={muted}>{plural(listed.length, 'trade')}{row ? ` of ${row.name}` : ''}</span>
              {day && <button type="button" onClick={() => setDay('')} className={link}>Show all days</button>}
            </div>
            <div className="mt-3 space-y-3">
              {earlier && <aside aria-label="Selected earlier trade" className={`${panel} p-5`}><TradeDetail key={earlier.key} trade={earlier} onOpen={showOnChart} /></aside>}
              {listed.length ? (
                <TradeTable label="Earlier trades" trades={shownRows} running={running} selected={earlier?.key ?? null} showDay onPick={pickEarlier} />
              ) : (
                <p className={`${panel} px-5 py-4 ${muted}`}>None in this period.</p>
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1">
              {listed.length > shownRows.length && <button type="button" onClick={() => setEverything(true)} className={link}>Show all {listed.length}</button>}
              {cancelledCount > 0 && (
                <button type="button" aria-pressed={cancelled} onClick={() => setCancelled(!cancelled)} className={link}>
                  {cancelled ? 'Hide' : 'Show'} {cancelledCount} order{cancelledCount === 1 ? '' : 's'} that never filled
                </button>
              )}
              {mine.length > 0 && <button type="button" onClick={() => exportCsv(mine.filter((t) => cancelled || t.status !== 'cancelled'), account!)} className={link}>Download CSV</button>}
            </div>
          </section>

          {others.length > 0 && (
            <p className="mt-6 text-[12px] text-[#9598a1]">
              Other accounts:{' '}
              {others.map((a, i) => (
                // a full load: the page reads its account from the address once
                <span key={a}>{i ? ' · ' : ''}<a href={a === 'live' ? '/ar-auto' : `/ar-auto?account=${encodeURIComponent(a)}`} className={link}>{accountName(a)}</a></span>
              ))}
            </p>
          )}
        </>
      )}

      {asking && (
        <GoLive preset={asking} settings={asking.settings} live={live} busy={busy} onClose={() => setAsking(null)} onGo={() => void act(() => setLive(asking, true), `“${asking.name}” is live.`)} />
      )}
    </div>
  );
}
