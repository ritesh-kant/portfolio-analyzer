'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BookedTrade } from '../../ar-trader/core';
import { ArLivePanel } from '../../components/ar-live-panel';
import { GoLive, offNote } from '../../components/ar/go-live';
import { RefreshButton, Switch, field, link, tone } from '../../components/ar/ui';
import { type Preset, idOf, useArPresets } from '../../components/ar/use-ar-presets';
import { SOURCE_NAMES } from '../../components/tv/location-funnel';
import { LocationTag, TurnTags } from '../../components/tv/location-tag';
import type { ArPrice, ArPricesResponse, ArTradesResponse } from '../../lib/tv/ar-auto';
import { tradeLocation } from '../../lib/tv/ar-location';
import { sumMoney, tradeMoney } from '../../lib/tv/ar-money';
import type { PresetMarket } from '../../lib/tv/ar-presets';
import {
  DEFAULT_PERIOD,
  NO_TOTALS,
  type Period,
  type PeriodMode,
  type PresetTotals,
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
import { EquityCurve, PnlCalendar } from './overview';
import { ReplayBar } from './replay-bar';
import { TradeDetail } from './trade-detail';
import { CHART, type Running, UNKNOWN, cash, groupOf, marketTypeOf, outcomeOf, presetName, priceTime, runningOf, timeOf, whenOf } from './trade-text';

/**
 * AR auto: what the live presets are doing. One row per preset with its switch and its result for the chosen period;
 * picking a row narrows everything below it (result, curve, trades) to that preset.
 */

const REFRESH_MS = 30_000;
/** How often the prices of open trades are read. */
const PRICES_MS = 5000;
const PERIODS: [PeriodMode, string][] = [['week', 'This week'], ['month', 'This month'], ['all', 'All time'], ['custom', 'Choose dates']];
const MARKETS: ['all' | PresetMarket, string][] = [['all', 'All'], ['futures', 'Futures'], ['stocks', 'Stocks']];
const ACCOUNTS: Record<string, string> = { live: 'Live paper', 'nq-paper': 'NQ paper', replay: 'Replay test' };
const accountName = (a: string) => ACCOUNTS[a] ?? a;
const shortDay = (ms: number) => new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });

/** Columns a phone leaves out, so the result always fits. */
const wide = 'hidden sm:table-cell';
const th = 'whitespace-nowrap px-2 py-2 text-left text-[12px] sm:px-2.5 font-normal text-[#9598a1]';
const td = 'whitespace-nowrap px-2 py-2.5 sm:px-2.5';
/** The result column stays in view when the list is wider than its place. */
const pinned = 'sticky right-0';
const focus = 'rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7ea4ff]';
const toggle = (on: boolean) => `min-h-8 rounded px-3 text-[13px] font-semibold ${on ? 'bg-[#2a2e39] text-white' : 'text-[#9598a1] hover:text-white'} ${focus}`;

/** One line of the preset table. */
interface Row {
  id: string;
  name: string;
  market: PresetMarket;
  /** When it went live; null = not live. */
  since: number | null;
  totals: PresetTotals;
  /** The saved preset, when it still exists: what its switch turns on. */
  preset?: Preset;
}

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
  const [market, setMarket] = useState<'all' | PresetMarket>('all');
  /** The chosen preset row; null = all presets. */
  const [picked, setPicked] = useState<string | null>(null);
  const [view, setView] = useState<'curve' | 'calendar'>('curve');
  const [month, setMonth] = useState<string | null>(null);
  const [day, setDay] = useState('');
  const [cancelled, setCancelled] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const detail = useRef<HTMLElement>(null);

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
    setSelected(q.get('key'));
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

  // prices only matter while something is open
  const anyOpen = res?.trades.some((t) => t.status === 'open') ?? false;
  useEffect(() => {
    if (!account || !anyOpen) return;
    const ctl = new AbortController();
    const read = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const r = await fetch(`/api/chart/ar-auto/prices?account=${encodeURIComponent(account)}`, { cache: 'no-store', signal: ctl.signal });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        setPrices(((await r.json()) as ArPricesResponse).prices);
      } catch {
        // keep the last ones, shown with their time instead of as live
        if (!ctl.signal.aborted) setPrices((old) => Object.fromEntries(Object.entries(old).map(([m, p]) => [m, { ...p, live: false }])));
      }
    };
    void read();
    const timer = setInterval(() => void read(), PRICES_MS);
    return () => {
      ctl.abort();
      clearInterval(timer);
    };
  }, [account, anyOpen]);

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
  const inPeriod = useMemo(() => {
    const range = periodRange(period, Date.now());
    return all.filter((t) => inRange(t, range) && (market === 'all' || marketTypeOf(t) === market));
  }, [all, period, market]);

  /** The open trades whose price is known, by key. */
  const running = useMemo(() => new Map(inPeriod.flatMap((t) => { const r = runningOf(t, prices); return r ? [[t.key, r] as const] : []; })), [inPeriod, prices]);

  const rows = useMemo<Row[]>(() => {
    const totals = totalsByPreset(inPeriod.map((t) => ({ id: groupOf(t), at: tradeTimeMs(t), open: t.status === 'open', net: tradeMoney(t)?.net ?? null, unrealized: running.get(t.key)?.money.net ?? null })));
    const saved = new Map((presets ?? []).map((p) => [idOf(p), p]));
    const lives = isLive ? (live?.lives ?? []).filter((l) => market === 'all' || l.market === market) : [];
    const liveRows = lives.map((l): Row => ({ id: idOf(l), name: l.name, market: l.market, since: l.appliedAt, totals: totals.get(idOf(l)) ?? NO_TOTALS, preset: saved.get(idOf(l)) }));
    const past = [...totals]
      .filter(([id]) => !liveRows.some((r) => r.id === id))
      .sort(([, a], [, b]) => b.last - a.last)
      .map(([id, sums]): Row => {
        const t = inPeriod.find((x) => groupOf(x) === id)!;
        const name = id === UNKNOWN ? 'Preset not recorded' : id === CHART ? 'The chart’s settings' : t.preset!;
        return { id, name, market: marketTypeOf(t), since: null, totals: sums, preset: isLive ? saved.get(id) : undefined };
      });
    return [...liveRows, ...past];
  }, [inPeriod, running, presets, live, isLive, market]);
  const row = rows.find((r) => r.id === picked) ?? null;

  const mine = useMemo(() => (row ? inPeriod.filter((t) => groupOf(t) === row.id) : inPeriod), [inPeriod, row]);
  const currency = mine.find((t) => t.currency)?.currency;
  const closed = useMemo(() => mine.flatMap((t) => { const m = tradeMoney(t); return m ? [{ t, m }] : []; }), [mine]);
  const sum = useMemo(() => sumMoney(closed.map((c) => c.m)), [closed]);
  const openTrades = useMemo(() => mine.filter((t) => t.status === 'open'), [mine]);
  const openNow = openTrades.flatMap((t) => running.get(t.key) ?? []);
  // unknown while one of them has no price: a part would read as the whole
  const unrealized = openNow.length === openTrades.length ? openNow.reduce((a, r) => a + r.money.net, 0) : null;
  const oldPrice = openNow.filter((r) => !r.price.live).sort((a, b) => a.price.at - b.price.at)[0]?.price;
  const stats = useMemo(() => reviewStats(closed.map(({ t, m }) => ({ key: t.key, day: t.day, at: tradeTimeMs(t), net: m.net }))), [closed]);
  const labels = useMemo(() => new Map(mine.map((t) => [t.key, `${t.market} ${t.dir}`])), [mine]);

  // orders that never filled stay out of the list unless asked for (or linked to)
  const linkedKey = selected;
  const listed = useMemo(
    () => mine
      .filter((t) => (!day || t.day === day) && (cancelled || t.status !== 'cancelled' || t.key === linkedKey))
      .sort((a, b) => timeOf(b) - timeOf(a)),
    [mine, day, cancelled, linkedKey],
  );
  const cancelledCount = mine.filter((t) => t.status === 'cancelled' && (!day || t.day === day)).length;
  const trade = listed.find((t) => t.key === selected) ?? listed[0] ?? null;

  const open = (key: string) => {
    if (day && all.find((t) => t.key === key)?.day !== day) setDay('');
    setSelected(key);
    // stacked under the list on a small screen: bring it into view
    if (!window.matchMedia('(min-width: 1280px)').matches) requestAnimationFrame(() => detail.current?.scrollIntoView({ block: 'start' }));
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

  const status = !live ? null : !live.enabled ? (['Paused', 'text-[#f5a623]'] as const) : live.running ? (['Running', 'text-[#26a69a]'] as const) : (['Not running now', 'text-[#9598a1]'] as const);
  const waiting = live?.trader === 'one' ? rows.filter((r) => r.since != null && r.market === 'futures').slice(1) : [];
  const others = (res?.accounts ?? []).filter((a) => a !== account);
  const calendarMonth = month ?? ([...stats.days.keys()].sort().pop() ?? istDay(Date.now())).slice(0, 7);

  return (
    <div className="ar-page ar-review px-4 py-4 text-[13px] lg:px-10">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-[20px] font-bold text-white">AR auto{account && !isLive ? <span className="ml-2 text-[14px] font-semibold text-[#9598a1]">{accountName(account)}</span> : null}</h1>
        <div role="group" aria-label="Market" className="flex rounded-md border border-[#363a45]">
          {MARKETS.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={market === id} onClick={() => { setMarket(id); setPicked(null); setDay(''); }} className={toggle(market === id)}>{label}</button>
          ))}
        </div>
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
        <div className="ml-auto flex items-center gap-3">
          {isLive && live && status && (
            <>
              <span role="status" className={status[1]} title={live.enabled && !live.running ? 'The trader starts by itself on market days' : undefined}>{status[0]}</span>
              <span aria-hidden="true">Take new trades</span>
              <Switch on={live.enabled} label="Take new trades" disabled={busy} onChange={(on) => void takeTrades(on)} />
            </>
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
          <PresetTable rows={rows} market={market} total={sumTotals(rows.map((r) => r.totals))} picked={row?.id ?? null} currency={all.find((t) => t.currency)?.currency} live={isLive}
            canTrade={(m) => live?.traded.includes(m) ?? false} busy={busy}
            onPick={(id) => { setPicked(id); setDay(''); }}
            onSwitch={(r, on) => {
              if (!on) void act(() => setLive(r, false), offNote(live, r));
              else if (r.preset) setAsking(r.preset);
            }}
          />
          {isLive && <div className="mt-3"><ArLivePanel /></div>}

          {(closed.length > 0 || openTrades.length > 0) && (
            <section aria-label="Result" className="mt-5 grid rounded-lg border border-[#2a2e39] bg-[#171b26] md:grid-cols-[minmax(240px,28%)_minmax(0,1fr)]">
              <div className="border-b border-[#2a2e39] p-4 md:border-b-0 md:border-r">
                <p className="truncate text-[12px] text-[#9598a1]">{row?.name ?? 'All presets'}</p>
                <p className={`text-[28px] font-bold leading-9 tabular-nums ${tone(sum.net)}`}>{cash(sum.net, currency)}</p>
                <p className="text-[12px] text-[#9598a1]">realized, net after costs</p>
                {openTrades.length > 0 && (
                  <p className="mt-2" title="What the open trades would make if closed at the last price, after costs">
                    <span className={`text-[18px] font-bold tabular-nums ${unrealized == null ? 'text-[#9598a1]' : tone(unrealized)}`}>{unrealized == null ? '–' : cash(unrealized, currency)}</span>
                    <span className="ml-2 text-[12px] text-[#9598a1]">unrealized, {openTrades.length} open{unrealized == null ? ', no price yet' : oldPrice ? `, price at ${priceTime(oldPrice)}` : ''}</span>
                  </p>
                )}
                <dl className="mt-2">
                  {([
                    ['Before costs', cash(sum.gross, currency)],
                    ['Costs', cash(-sum.charges, currency)],
                    ['Win rate', closed.length ? `${Math.round((100 * stats.wins) / closed.length)}% of ${closed.length}` : '–'],
                    ['Largest fall', cash(stats.maxDrawdown, currency)],
                  ] as const).map(([label, value]) => (
                    <div key={label} className="flex justify-between gap-3 border-t border-[#2a2e39] py-2" title={label === 'Largest fall' ? 'From the highest running net to the lowest point after it' : undefined}>
                      <dt className="text-[#9598a1]">{label}</dt>
                      <dd className="tabular-nums">{value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div className="min-w-0 p-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h2 className="text-[14px] font-semibold text-white">{view === 'curve' ? 'Running net' : 'Net by day'}</h2>
                  <div role="group" aria-label="View" className="flex">
                    {(['curve', 'calendar'] as const).map((v) => (
                      <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={toggle(view === v)}>{v === 'curve' ? 'Curve' : 'Calendar'}</button>
                    ))}
                  </div>
                </div>
                {!closed.length ? (
                  <p className="text-[#9598a1]">No closed trades yet.</p>
                ) : view === 'curve' ? (
                  <EquityCurve stats={stats} cur={currency} labels={labels} selected={trade?.key ?? null} onSelect={open} />
                ) : (
                  <PnlCalendar month={calendarMonth} onMonth={setMonth} days={stats.days} cur={currency} day={day} onDay={setDay} />
                )}
              </div>
            </section>
          )}

          <div className="mt-5 grid items-start gap-5 xl:grid-cols-2">
            <section aria-label="Trades" className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <h2 className="text-[14px] font-semibold text-white">Trades</h2>
                {day && <button type="button" onClick={() => setDay('')} className={link}>Only {shortDay(Date.parse(`${day}T12:00:00+05:30`))} · show all</button>}
              </div>
              {listed.length ? (
                <TradeTable trades={listed} running={running} selected={trade?.key ?? null} onOpen={open} />
              ) : (
                <p className="mt-2 text-[#9598a1]">{!all.length ? 'No trades yet.' : market === 'all' && !row ? 'No trades in this period.' : 'None in this period.'}</p>
              )}
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px]">
                {cancelledCount > 0 && (
                  <button type="button" aria-pressed={cancelled} onClick={() => setCancelled(!cancelled)} className={link}>
                    {cancelled ? 'Hide' : 'Show'} {cancelledCount} order{cancelledCount === 1 ? '' : 's'} that never filled
                  </button>
                )}
                {listed.length > 0 && <button type="button" onClick={() => exportCsv(listed, account!)} className={link}>Download CSV</button>}
              </div>
            </section>
            {trade && (
              <aside ref={detail} aria-label="Selected trade" className="min-w-0 scroll-mt-20 rounded-lg border border-[#2a2e39] bg-[#171b26] p-4">
                <TradeDetail key={trade.key} trade={trade} running={running.get(trade.key) ?? null} onOpen={showOnChart} />
              </aside>
            )}
          </div>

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

const share = (t: PresetTotals) => (t.trades ? `${Math.round((100 * t.wins) / t.trades)}%` : '–');

function PresetTable({ rows, market, total, picked, currency, live, canTrade, busy, onPick, onSwitch }: {
  rows: Row[];
  market: 'all' | PresetMarket;
  total: PresetTotals;
  picked: string | null;
  currency?: string;
  /** The live account: rows say since when they run, and carry a switch. */
  live: boolean;
  canTrade: (market: PresetMarket) => boolean;
  busy: boolean;
  onPick: (id: string | null) => void;
  onSwitch: (row: Row, on: boolean) => void;
}) {
  const cells = (t: PresetTotals) => (
    <>
      <td className={`${td} ${wide} text-right`}>{t.open || '–'}</td>
      <td className={`${td} ${wide} text-right ${t.open && t.unrealized != null ? tone(t.unrealized) : ''}`}>{t.open && t.unrealized != null ? cash(t.unrealized, currency) : '–'}</td>
      <td className={`${td} text-right`}>{t.trades}</td>
      <td className={`${td} ${wide} text-right`}>{share(t)}</td>
      <td className={`${td} text-right font-semibold ${t.trades ? tone(t.net) : ''}`}>{t.trades ? cash(t.net, currency) : '–'}</td>
    </>
  );
  const line = (on: boolean) => `cursor-pointer border-b border-[#1f2430] last:border-0 ${on ? 'bg-[#1e2a4a]' : 'hover:bg-[#1e222d]'}`;
  return (
    <div className="mt-4 overflow-x-auto rounded-lg border border-[#2a2e39] bg-[#171b26]">
      <table className="w-full tabular-nums sm:min-w-[720px]">
        <caption className="sr-only">Presets. Picking one shows only its trades below.</caption>
        <thead>
          <tr className="border-b border-[#2a2e39]">
            <th scope="col" className={th}>Preset</th>
            <th scope="col" className={`${th} ${wide}`}>Market</th>
            {live && <th scope="col" className={`${th} ${wide}`}>Live since</th>}
            <th scope="col" className={`${th} ${wide} text-right`}>Open</th>
            <th scope="col" className={`${th} ${wide} text-right`} title="What the open trades would make if closed at the last price, after costs">Unrealized</th>
            <th scope="col" className={`${th} text-right`}>Trades</th>
            <th scope="col" className={`${th} ${wide} text-right`}>Win rate</th>
            <th scope="col" className={`${th} text-right`}>Net<span className="hidden sm:inline"> after costs</span></th>
            {live && <th scope="col" className={`${th} text-right`}>Live</th>}
          </tr>
        </thead>
        <tbody>
          <tr className={line(picked == null)} onClick={() => onPick(null)}>
            <th scope="row" className={`${td} text-left font-semibold text-white`}><button type="button" aria-current={picked == null ? 'true' : undefined} className={focus}>All presets</button></th>
            <td className={`${td} ${wide}`} />
            {live && <td className={`${td} ${wide}`} />}
            {cells(total)}
            {live && <td className={td} />}
          </tr>
          {rows.map((r) => (
            <tr key={r.id} className={line(picked === r.id)} onClick={() => onPick(r.id)}>
              <th scope="row" className={`${td} max-w-[150px] truncate sm:max-w-[320px] text-left font-semibold ${live && r.since == null ? 'text-[#9598a1]' : 'text-[#d1d4dc]'}`}>
                <button type="button" aria-current={picked === r.id ? 'true' : undefined} className={focus} title={r.name}>{r.name}</button>
              </th>
              <td className={`${td} ${wide} text-[#9598a1]`}>{MARKETS.find(([id]) => id === r.market)?.[1] ?? 'Crypto & gold'}</td>
              {live && <td className={`${td} ${wide} text-[#9598a1]`}>{r.since != null ? shortDay(r.since) : `Off, last trade ${shortDay(r.totals.last)}`}</td>}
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
        </tbody>
      </table>
      {live && !rows.some((r) => r.since != null) && (
        <p className="border-t border-[#2a2e39] px-2.5 py-2.5 text-[#9598a1]">
          {market === 'stocks' && !canTrade('stocks')
            ? 'The trader records stocks but can’t trade them yet.'
            : <>No {market === 'all' ? '' : market === 'stocks' ? 'stock ' : 'futures '}preset is live. <Link href="/ar" className={link}>Choose one on AR Strategy</Link></>}
        </p>
      )}
    </div>
  );
}

function TradeTable({ trades, running, selected, onOpen }: { trades: BookedTrade[]; running: Map<string, Running>; selected: string | null; onOpen: (key: string) => void }) {
  return (
    <div className="mt-1 max-h-[780px] overflow-auto">
      <table className="w-full tabular-nums">
        <thead className="sticky top-0 z-[1] bg-[#131722]">
          <tr className="border-b border-[#363a45]">
            <th scope="col" className={th}>Time</th>
            <th scope="col" className={th}>Symbol</th>
            <th scope="col" className={`${th} ${wide}`}>Preset</th>
            <th scope="col" className={`${th} ${wide}`}>Side</th>
            <th scope="col" className={`${th} ${wide}`}>Location</th>
            <th scope="col" className={th}>Exit</th>
            <th scope="col" className={`${th} ${pinned} bg-[#131722] text-right`}>Net</th>
          </tr>
        </thead>
        <tbody>
          {trades.map((t) => {
            const open = running.get(t.key);
            const m = open?.money ?? tradeMoney(t);
            const on = t.key === selected;
            const at = tradeLocation(t);
            return (
              <tr key={t.key} onClick={() => onOpen(t.key)} className={`cursor-pointer border-b border-[#1f2430] ${on ? 'bg-[#1e2a4a]' : 'bg-[#131722] hover:bg-[#1e222d]'}`}>
                <td className={`${td} text-[#9598a1]`}>{whenOf(t)}</td>
                <th scope="row" className={`${td} text-left font-semibold`}>
                  <button type="button" aria-current={on ? 'true' : undefined} aria-label={`${t.market}, show this trade`} className={focus}>{t.market}</button>
                </th>
                <td className={`${td} ${wide} max-w-[180px] truncate text-[#9598a1]`} title={presetName(t)}>{t.preset === undefined ? '–' : presetName(t)}</td>
                <td className={`${td} ${wide}`}>{t.dir === 'long' ? 'Long' : 'Short'}</td>
                <td className={`${td} ${wide} !whitespace-normal`}>{at ? <LocationTag source={at.source} location={at.where} /> : '–'}<TurnTags trade={t} /></td>
                <td className={td}>{outcomeOf(t)}</td>
                <td className={`${td} ${pinned} bg-inherit text-right ${m ? tone(m.net) : 'text-[#9598a1]'}`}>{m ? cash(m.net, t.currency) : '–'}{open && <span className="block text-[11px] text-[#9598a1]">unrealized{open.price.live ? '' : ` at ${priceTime(open.price)}`}</span>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The listed trades as a CSV download, one row per trade, with the page's own numbers. */
function exportCsv(trades: BookedTrade[], account: string) {
  const head = ['date', 'time_ist', 'symbol', 'preset', 'side', 'location', 'level', 'status', 'exit_reason', 'entry', 'exit', 'stop', 'target', 'qty', 'points', 'r', 'gross', 'costs', 'net'];
  const cell = (v: unknown) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const n2 = (v: number | null | undefined) => (v == null ? '' : v.toFixed(2));
  const lines = trades.map((t) => {
    const m = tradeMoney(t);
    const at = tradeLocation(t);
    return [t.day, toIstInput(timeOf(t) * 1000).slice(11), t.market, t.preset ?? '', t.dir, at ? SOURCE_NAMES[at.source] : '', at?.where, t.status, t.outcome, n2(t.entry), n2(t.exit), n2(t.stop), n2(t.target), t.qty, n2(t.points), n2(t.r), n2(m?.gross), n2(m?.charges.total), n2(m?.net)].map(cell).join(',');
  });
  const url = URL.createObjectURL(new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `ar-auto-${account}-trades.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
