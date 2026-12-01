'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { BookedTrade } from '../../ar-trader/core';
import { ArTradeChart } from '../../components/ar-trade-chart';
import { type ArTradeChartResponse, type ArTradesResponse, istClock } from '../../lib/tv/ar-auto';
import { readShared } from '../../lib/tv/ar-shared';
import { AR_STRATEGY_DEFAULTS, type ArStrategyCfg, STEPS } from '../../lib/tv/ar-strategy';

/**
 * Review of every trade the AR auto paper trader took (ar-trader/, NSE futures): grouped by session like the
 * Momentum review, each with its recorded 5-minute chart (footprint, volume, gamma levels as known at confirmation),
 * the 4-step checklist at the confirmation candle, the event log and the settings it was taken with.
 */

/** ₹ for the NSE accounts; the local NQ account's trades carry '$' (ar-trader/nq.ts). */
const money = (v: number | null | undefined, cur = '₹') =>
  v == null ? '—' : `${cur}${Math.abs(v).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const signedMoney = (v: number | null | undefined, cur?: string) => (v == null ? '—' : `${v >= 0 ? '+' : '−'}${money(v, cur)}`);
const currencyOf = (trades: { currency?: string }[]) => trades.find((t) => t.currency)?.currency;
const pts = (v: number | null | undefined) => (v == null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}`);
const px = (v: number | null | undefined) => (v == null ? '—' : v.toFixed(2));
const hhmm = (t: number | null | undefined) => (t == null ? '—' : new Date((t + 19_800) * 1000).toISOString().slice(11, 16));
const dateLabel = (day: string) =>
  new Date(`${day}T12:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
const pnlClass = (v: number | null | undefined) => (v == null ? 'text-ink/55' : v >= 0 ? 'text-emerald-700' : 'text-rose-600');
const stateIcon = { pass: '✓', warn: '!', fail: '✗', wait: '…' } as const;
const stateClass = { pass: 'text-emerald-700', warn: 'text-amber-600', fail: 'text-rose-600', wait: 'text-ink/45' } as const;
const OUTCOMES = ['all', 'target', 'stop', 'breakeven', 'trail', 'time', 'open', 'cancelled'] as const;

function DirBadge({ t }: { t: BookedTrade }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${t.dir === 'long' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
      {t.dir}
    </span>
  );
}

function TradeRow({ t, active, onClick }: { t: BookedTrade; active: boolean; onClick: () => void }) {
  const cancelled = t.status === 'cancelled';
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`w-full border-b border-black/5 px-3 py-3 text-left transition last:border-0 hover:bg-accent/5 ${active ? 'bg-accent/10' : ''} ${cancelled ? 'opacity-60' : ''}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded bg-purple-600 px-1 text-[10px] font-bold text-white">AR</span>
            <span className="font-display font-semibold">{t.market ?? 'NIFTY'}</span>
            <DirBadge t={t} />
            {t.gamma ? (
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${t.gamma.regime === 'positive' ? 'bg-sky-100 text-sky-800' : 'bg-orange-100 text-orange-800'}`}>
                γ {t.gamma.regime === 'positive' ? '+' : '−'}
              </span>
            ) : null}
            {t.flow ? <span className="rounded-full bg-black/5 px-2 py-0.5 text-[10px] font-bold text-ink/60">{t.flow.source === 'ticks' ? 'ticks' : 'est.'}</span> : null}
          </div>
          <p className="mt-1 text-xs text-ink/55">
            {cancelled
              ? `Order ${px(t.limit)} at ${hhmm(t.confirmTime + 300)} · cancelled`
              : `${t.dir === 'long' ? 'Buy' : 'Sell'} ${px(t.entry)} at ${hhmm(t.entryTime)}${t.exit != null ? ` → ${px(t.exit)} at ${hhmm(t.exitTime)}` : ' · open'}`}
          </p>
        </div>
        <div className={`shrink-0 text-right text-sm font-bold ${pnlClass(t.pnl)}`}>
          {cancelled ? <span className="text-ink/45">—</span> : t.pnl == null ? 'Open' : signedMoney(t.pnl, t.currency)}
          <p className="mt-1 whitespace-nowrap text-[11px] font-medium text-ink/45">{cancelled ? 'cancelled' : `${t.outcome ?? 'working'} · ${pts(t.points)} pts`}</p>
        </div>
      </div>
    </button>
  );
}

function TradeDetail({ t, account, onBack }: { t: BookedTrade; account: string; onBack: () => void }) {
  const [chart, setChart] = useState<{ key: string; data?: ArTradeChartResponse; error?: string } | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    setChart({ key: t.key });
    fetch(`/api/chart/ar-auto/trade-chart?account=${encodeURIComponent(account)}&key=${encodeURIComponent(t.key)}`, { signal: ctl.signal, cache: 'no-store' })
      .then(async (r) => {
        const body = (await r.json()) as ArTradeChartResponse & { error?: string };
        setChart(r.ok ? { key: t.key, data: body } : { key: t.key, error: body.error ?? `HTTP ${r.status}` });
      })
      .catch((e: unknown) => {
        if (!ctl.signal.aborted) setChart({ key: t.key, error: e instanceof Error ? e.message : String(e) });
      });
    return () => ctl.abort();
  }, [t.key, account]);
  const cancelled = t.status === 'cancelled';
  const s = t.settings;
  const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  return (
    <section className="space-y-4" id="ar-detail" tabIndex={-1} aria-label="AR trade review">
      <button type="button" onClick={onBack} className="text-sm font-medium text-accent lg:hidden">
        ‹ All trades
      </button>
      <div className="rounded-xl border border-black/10 bg-panel p-4 shadow-card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-center gap-2 font-display text-2xl">
              {t.market ?? 'NIFTY'} futures <DirBadge t={t} />
              <span className="text-base font-medium text-ink/55">· {dateLabel(t.day)}</span>
            </h2>
            <p className="mt-1 text-sm text-ink/60">
              Confirmed on the {hhmm(t.confirmTime)} candle · {t.entryRule === 'mid' ? 'pull-back limit' : t.entryRule === 'lvn' ? 'LVN limit' : 'at the close'} {px(t.limit)} ·
              Stop {px(t.stop)} · Target {px(t.target)} · {t.lots} lot ({t.qty} contracts)
            </p>
          </div>
          <div className="shrink-0 text-right">
            <p className={`font-display text-xl ${pnlClass(t.pnl)}`}>{cancelled ? 'Cancelled' : t.pnl == null ? 'Open' : signedMoney(t.pnl, t.currency)}</p>
            <p className="text-xs text-ink/55">{cancelled ? t.cancelReason : `${pts(t.points)} pts · ${t.r == null ? '—' : `${t.r >= 0 ? '+' : ''}${t.r.toFixed(2)}R`} · gross`}</p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          <span className="rounded-full bg-accent/10 px-2.5 py-1 text-accent">Outcome {cancelled ? 'cancelled' : (t.outcome ?? 'working')}</span>
          <span className="rounded-full bg-black/5 px-2.5 py-1">
            Footprint {t.flow ? (t.flow.source === 'ticks' ? 'recorded ticks' : 'estimated from 1m') : '—'}
            {t.flow ? ` · absorption ${t.flow.volRatio.toFixed(1)}× usual · flip ${(t.flow.flipShare * 100).toFixed(0)}%` : ''}
          </span>
          <span className="rounded-full bg-black/5 px-2.5 py-1">
            Gamma {t.gamma ? `${t.gamma.regime}${t.gamma.flip != null ? ` · flip ${t.gamma.flip.toFixed(2)}` : ''}${t.gamma.level ? ` · target moved to ${t.gamma.level}` : ''}` : 'no snapshot'}
          </span>
          {t.stopMoves.length ? <span className="rounded-full bg-black/5 px-2.5 py-1">Stop moved {t.stopMoves.length}× ({t.stopMoves.map((m) => m.why).join(', ')})</span> : null}
          {t.warnings.map((w) => (
            <span key={w} className="rounded-full bg-amber-100 px-2.5 py-1 text-amber-800">
              {w.split(':')[0]} warned
            </span>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <div>
          <h3 className="font-display text-lg">5-minute chart · footprint · gamma levels</h3>
          <p className="text-xs text-ink/55">
            Rebuilt from what the service recorded that session: the exchange&apos;s 1-minute candles and every trade update it received.
          </p>
        </div>
        {!chart || (!chart.data && !chart.error) ? (
          <div className="metric-chip py-12 text-center text-sm text-ink/55">Loading the recorded session…</div>
        ) : chart.error ? (
          <div className="metric-chip border-rose-200 py-6 text-rose-700">{chart.error}</div>
        ) : (
          <ArTradeChart data={chart.data!} />
        )}
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <div className="rounded-xl border border-black/10 bg-panel p-4 shadow-card">
          <h3 className="font-display text-lg">Checklist at confirmation</h3>
          <p className="mb-2 text-xs text-ink/55">The four steps at the close of the {hhmm(t.confirmTime)} candle.</p>
          {t.checklist ? (
            <ul className="space-y-2 text-sm">
              {STEPS.map(({ key, label }) => {
                const ch = t.checklist![key];
                return (
                  <li key={key} className="flex gap-2">
                    <span className={`w-4 shrink-0 font-bold ${stateClass[ch.state]}`}>{stateIcon[ch.state]}</span>
                    <span>
                      <span className="font-semibold">{label}.</span> <span className="text-ink/70">{ch.text}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-ink/55">Not recorded.</p>
          )}
        </div>
        <div className="rounded-xl border border-black/10 bg-panel p-4 shadow-card">
          <h3 className="font-display text-lg">What happened</h3>
          <p className="mb-2 text-xs text-ink/55">Times IST, as the service acted on them.</p>
          <ol className="space-y-1.5 text-sm">
            {t.events.map((e, i) => (
              <li key={i} className="flex gap-2">
                <span className="w-16 shrink-0 tabular-nums text-ink/50">{istClock(e.at)}</span>
                <span className={e.kind === 'revised' || e.kind === 'vanished' ? 'text-amber-700' : 'text-ink/80'}>{e.text}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <details className="review-disclosure rounded-xl border border-black/10 bg-panel p-4 shadow-card">
        <summary className="cursor-pointer font-semibold">Settings this trade was taken with</summary>
        <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 text-xs sm:grid-cols-3">
          {(
            [
              ['Order flow', s.flowRule],
              ['Range', s.range],
              ['Entry', s.entry],
              ['Min reward ÷ risk', s.minRR],
              ['Breakeven', `${s.breakeven} ${s.breakevenUnit}`],
              ['Trail', s.trail],
              ['Window', `${clock(s.windowStart)}–${clock(s.windowEnd)}`],
              ['Flat at', clock(s.flatAt)],
              ['Environment', s.envRule],
              ['Sideways', s.sideways],
              ['Low volume below', s.minVolume ? `${s.minVolume}×` : 'off'],
              ['Gamma', s.gamma],
              ['Zone', s.zone],
              ['Swing size', `${s.swingMult}× ATR`],
              ['Stop buffer', `${s.stopBuffer}× ATR`],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="flex justify-between gap-2 border-b border-black/5 py-1">
              <dt className="text-ink/55">{k}</dt>
              <dd className="font-medium">{String(v)}</dd>
            </div>
          ))}
        </dl>
      </details>
    </section>
  );
}

interface ReplayJob {
  running: boolean;
  day: string | null;
  days: string[];
  done: string[];
  failed: string[];
  /** Days with no recorded ticks, not replayed in a ticks-only run (absent from an older server). */
  skipped?: string[];
  log: string[];
  finishedAt: number | null;
  error?: string;
}

/** "gamma off · low volume 1×": the two settings the chart's AR panel switches, in words. */
function settingsText(c: Partial<ArStrategyCfg> | null | undefined): string {
  const gamma = c?.gamma ?? AR_STRATEGY_DEFAULTS.gamma;
  const vol = c?.minVolume ?? AR_STRATEGY_DEFAULTS.minVolume;
  return `gamma ${gamma === 'off' ? 'off' : gamma === 'levels' ? 'on' : 'targets only'} · low volume ${vol ? `below ${vol}×` : 'off'}`;
}

/** Which footprints confirmed a replay: 1-minute estimates (exploration) or recorded ticks only (the live rule). */
const footprintText = (f: ArStrategyCfg['footprint'] | undefined) =>
  f === 'estimates' ? 'footprint: 1-minute estimates confirm' : 'footprint: recorded ticks only';

/**
 * The replay account's settings bar: what the replays were run with, what this browser's chart has now, and a button
 * that re-runs every replayed session with the chart's switch and settings (POST /api/chart/ar-auto/replay).
 */
function ReplayBar({ trades, onDone }: { trades: BookedTrade[]; onDone: () => void }) {
  const [job, setJob] = useState<ReplayJob | null>(null);
  const [chart, setChart] = useState<Partial<ArStrategyCfg> | null>(null);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  // the live rule by default (recorded ticks only, the user's call 2026-11-30); a day nobody recorded then books nothing
  const [footprint, setFootprint] = useState<ArStrategyCfg['footprint']>('ticks');
  useEffect(() => {
    setChart(readShared());
    fetch('/api/chart/ar-auto', { cache: 'no-store' })
      .then((r) => r.json() as Promise<{ control?: { enabled: boolean } }>)
      .then((r) => setEnabled(r.control?.enabled ?? null))
      .catch(() => setEnabled(null));
    fetch('/api/chart/ar-auto/replay', { cache: 'no-store' })
      .then((r) => r.json() as Promise<ReplayJob>)
      .then(setJob)
      .catch(() => {});
  }, []);
  const running = !!job?.running;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      fetch('/api/chart/ar-auto/replay', { cache: 'no-store' })
        .then((r) => r.json() as Promise<ReplayJob>)
        .then((j) => {
          setJob(j);
          if (!j.running) onDone();
        })
        .catch(() => {});
    }, 2000);
    return () => clearInterval(timer);
  }, [running, onDone]);
  const start = () => {
    const shared = readShared();
    setChart(shared);
    setJob((j) => ({ ...(j ?? { days: [], done: [], failed: [], log: [], finishedAt: null, day: null }), running: true, error: undefined }));
    fetch('/api/chart/ar-auto/replay', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shared, footprint }),
    })
      .then(async (r) => {
        const body = (await r.json()) as ReplayJob & { error?: string };
        if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
        setJob(body);
      })
      .catch((e: unknown) => setJob((j) => ({ ...(j as ReplayJob), running: false, error: e instanceof Error ? e.message : String(e) })));
  };
  // what the replays on file were run with: the settings stored with their newest trade
  const last = [...trades].sort((a, b) => b.day.localeCompare(a.day))[0];
  const usedText = last ? `${settingsText(last.settings)} · ${footprintText(last.settings.footprint)}` : null;
  // a browser that never opened the chart with the AR Strategy has no settings of its own: the re-run then uses the
  // service's stored settings (the last chart that posted them)
  const chartText = chart ? settingsText(chart) : null;
  const differs = usedText != null && chartText != null && usedText !== `${chartText} · ${footprintText(footprint)}`;
  return (
    <div className="rounded-xl border border-black/10 bg-panel px-4 py-3 text-sm shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <p>
            <span className="text-ink/55">Replays on this page were run with: </span>
            <span className="font-semibold">{usedText ?? '—'}</span>
          </p>
          <p>
            <span className="text-ink/55">Your chart now: </span>
            <span className={`font-semibold ${differs ? 'text-amber-700' : ''}`}>
              {chartText ?? 'not opened in this browser (a re-run uses the service’s stored settings)'}
            </span>
            <span className="text-ink/55"> · auto paper switch {enabled == null ? '—' : enabled ? 'on' : 'off (a replay would book nothing)'}</span>
            {differs ? <span className="text-amber-700"> · different: re-run to match</span> : null}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        <select
          value={footprint}
          disabled={running}
          onChange={(e) => setFootprint(e.target.value as ArStrategyCfg['footprint'])}
          className="rounded-full border border-black/10 bg-transparent px-3 py-1.5 text-xs"
          title="Which footprints may confirm a replayed trade. 'Recorded ticks only' (the live rule) replays just the days the live trader recorded, from their ticks, and skips the rest (clearing their trades). '1-minute estimates' replays every day, for exploration."
        >
          <option value="ticks">Footprint: recorded ticks only (live rule)</option>
          <option value="estimates">Footprint: 1-minute estimates (exploration)</option>
        </select>
        <button
          type="button"
          disabled={running}
          onClick={start}
          className="rounded-full bg-accent px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
          title="Replays every session on this page again with the switch and AR settings your chart has now"
        >
          {running ? `Replaying ${job?.day ?? '…'} (${(job?.done.length ?? 0) + (job?.failed.length ?? 0) + (job?.skipped?.length ?? 0) + 1} of ${job?.days.length || '…'})` : 'Re-run with my chart’s settings'}
        </button>
        </div>
      </div>
      {job?.error ? <p className="mt-1 text-rose-600">{job.error}</p> : null}
      {!running && job?.finishedAt ? (
        <p className="mt-1 text-ink/55">
          Last re-run: {job.done.length} of {job.days.length} sessions replayed
          {job.skipped?.length ? (
            <span title={job.skipped.join(', ')}> · {job.skipped.length} skipped: no recorded ticks (their trades cleared)</span>
          ) : null}
          {job.failed.length ? <span className="text-rose-600"> · failed: {job.failed.join(', ')}</span> : null}
          {job.log.some((l) => /token needs refreshing/.test(l)) ? <span className="text-rose-600"> · the Upstox access token needs refreshing</span> : null}
        </p>
      ) : null}
    </div>
  );
}

export default function ArAutoPage() {
  const [account, setAccount] = useState('live');
  const [res, setRes] = useState<ArTradesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<(typeof OUTCOMES)[number]>('all');
  const [day, setDay] = useState('');
  const [market, setMarket] = useState('');
  const [mobileView, setMobileView] = useState<'list' | 'detail'>('list');
  const [reload, setReload] = useState(0);
  const refetch = useCallback(() => setReload((n) => n + 1), []);

  useEffect(() => {
    setRes(null);
    setError(null);
    fetch(`/api/chart/ar-auto/trades?account=${account}`, { cache: 'no-store' })
      .then(async (r) => {
        const body = (await r.json()) as ArTradesResponse & { error?: string };
        if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
        setRes(body);
        const newest = [...body.trades].reverse().find((t) => t.status !== 'cancelled') ?? body.trades[body.trades.length - 1];
        setSelected(newest?.key ?? null);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [account, reload]);

  const allTrades = useMemo(() => res?.trades ?? [], [res]);
  const markets = useMemo(() => [...new Set(allTrades.map((t) => t.market ?? 'NIFTY'))].sort(), [allTrades]);
  // every number on the page follows the future filter
  const trades = useMemo(() => (market ? allTrades.filter((t) => (t.market ?? 'NIFTY') === market) : allTrades), [allTrades, market]);
  const done = trades.filter((t) => t.status === 'closed');
  const gross = done.reduce((a, t) => a + (t.pnl ?? 0), 0);
  const points = done.reduce((a, t) => a + (t.points ?? 0), 0);
  const wins = done.filter((t) => (t.pnl ?? 0) > 0).length;
  const rs = done.map((t) => t.r ?? 0).sort((a, b) => a - b);
  const medianR = rs.length ? (rs.length % 2 ? rs[(rs.length - 1) / 2]! : (rs[rs.length / 2 - 1]! + rs[rs.length / 2]!) / 2) : null;
  const groups = useMemo(() => {
    const m = new Map<string, BookedTrade[]>();
    for (const t of [...trades].reverse()) m.set(t.day, [...(m.get(t.day) ?? []), t]);
    return [...m.entries()].sort(([a], [b]) => b.localeCompare(a));
  }, [trades]);
  const matches = (t: BookedTrade) => outcome === 'all' || (outcome === 'cancelled' ? t.status === 'cancelled' : t.outcome === outcome);
  const shownGroups = groups.map(([d, items]) => [d, items.filter(matches)] as const).filter(([d, items]) => items.length && (!day || day === d));
  const trade = trades.find((t) => t.key === selected) ?? null;
  const chip = 'metric-chip text-right';

  return (
    <div className="space-y-5">
      <section className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-accent">Paper-trade review</p>
          <h1 className="font-display text-3xl tracking-tight">AR auto trades</h1>
          <p className="mt-1 text-sm text-ink/65">
            Every trade the AR auto paper trader took on NSE futures (NIFTY, BANKNIFTY and five stock futures), with its recorded footprint chart and gamma levels.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {(res?.accounts ?? ['live']).map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => setAccount(a)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold ${account === a ? 'bg-accent text-white' : 'border border-black/10 hover:bg-black/5'}`}
              >
                {a === 'live' ? 'Live account' : `${a[0]!.toUpperCase()}${a.slice(1)} (test)`}
              </button>
            ))}
            <Link href="/chart" className="rounded-full border border-black/10 px-3 py-1.5 text-xs font-semibold hover:bg-black/5">
              Chart →
            </Link>
            <Link href="/momentum" className="rounded-full border border-black/10 px-3 py-1.5 text-xs font-semibold hover:bg-black/5">
              Momentum trades →
            </Link>
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          <div className={chip}>
            <p className="text-xs text-ink/55">Closed trades · win rate</p>
            <p className="font-display text-xl">
              {done.length} · {done.length ? `${Math.round((wins / done.length) * 100)}%` : '—'}
            </p>
          </div>
          <div className={chip}>
            <p className="text-xs text-ink/55">Points · median R</p>
            <p className={`font-display text-xl ${pnlClass(points)}`}>
              {pts(points)} · {medianR == null ? '—' : `${medianR >= 0 ? '+' : ''}${medianR.toFixed(2)}R`}
            </p>
          </div>
          <div className={chip}>
            <p className="text-xs text-ink/55">Gross P&amp;L (before costs)</p>
            <p className={`font-display text-xl ${pnlClass(gross)}`}>{signedMoney(gross, currencyOf(done))}</p>
          </div>
        </div>
      </section>

      {account !== 'live' ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">
          Test account: replays of past sessions. Nobody recorded ticks for those days, so every footprint is estimated from 1-minute candles (the delta mostly repeats each candle&apos;s colour). Replays run with &ldquo;1-minute estimates&rdquo; let those confirm, for exploration; under the live rule (recorded ticks only, since 30 Nov) none of these trades would be taken. Live trades use the real feed.
        </div>
      ) : null}
      {account === 'replay' ? <ReplayBar trades={trades} onDone={refetch} /> : null}

      {groups.length ? (
        <details className="overflow-hidden rounded-xl border border-black/10 bg-panel shadow-card">
          <summary className="cursor-pointer px-4 py-3 font-semibold">Daily P&amp;L · {groups.length} sessions</summary>
          <div className="max-h-80 overflow-auto">
            <table className="w-full text-left text-sm tabular-nums">
              <thead className="sticky top-0 bg-panel text-xs font-bold uppercase tracking-wide text-ink/50">
                <tr>
                  <th className="px-4 py-2">Date</th>
                  <th className="px-4 py-2">Trades</th>
                  <th className="px-4 py-2">Points</th>
                  <th className="px-4 py-2">Gross</th>
                </tr>
              </thead>
              <tbody>
                {groups.map(([d, items]) => {
                  const c = items.filter((t) => t.status === 'closed');
                  const g = c.reduce((a, t) => a + (t.pnl ?? 0), 0);
                  const p = c.reduce((a, t) => a + (t.points ?? 0), 0);
                  return (
                    <tr key={d} className="border-t border-black/5">
                      <td className="px-4 py-2 font-medium">{dateLabel(d)}</td>
                      <td className="px-4 py-2 text-ink/60">
                        {c.length}
                        {items.length > c.length ? ` (+${items.length - c.length} cancelled/open)` : ''}
                      </td>
                      <td className={`px-4 py-2 ${pnlClass(p)}`}>{pts(p)}</td>
                      <td className={`px-4 py-2 font-semibold ${pnlClass(g)}`}>{signedMoney(g, currencyOf(items))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label className="flex items-center gap-1.5">
          <span className="text-ink/60">Outcome</span>
          <select value={outcome} onChange={(e) => setOutcome(e.target.value as (typeof OUTCOMES)[number])} className="rounded border border-black/10 bg-panel px-2 py-1">
            {OUTCOMES.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          <span className="text-ink/60">Future</span>
          <select value={market} onChange={(e) => setMarket(e.target.value)} className="rounded border border-black/10 bg-panel px-2 py-1">
            <option value="">all</option>
            {markets.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          <span className="text-ink/60">Session</span>
          <select value={day} onChange={(e) => setDay(e.target.value)} className="rounded border border-black/10 bg-panel px-2 py-1">
            <option value="">all</option>
            {groups.map(([d]) => (
              <option key={d} value={d}>
                {dateLabel(d)}
              </option>
            ))}
          </select>
        </label>
        <span role="status" className="text-ink/60">
          {shownGroups.reduce((a, [, items]) => a + items.length, 0)} of {trades.length} trades
        </span>
      </div>

      {error ? <div className="metric-chip border-rose-200 py-6 text-rose-700">{error}</div> : null}
      {!res && !error ? <div className="metric-chip py-12 text-center text-sm text-ink/55">Loading AR trades…</div> : null}
      {res && !trades.length ? (
        <div className="metric-chip py-12 text-center text-sm text-ink/55">
          No AR trades on this account yet. The service books trades only while “Auto paper” is on in the chart&apos;s AR model panel.
        </div>
      ) : null}

      {trades.length ? (
        <div className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
          <aside aria-label="Trade list" className={`overflow-hidden rounded-xl border border-black/10 bg-panel shadow-card lg:max-h-[calc(100vh-8rem)] lg:overflow-y-auto ${mobileView === 'detail' ? 'hidden lg:block' : 'block'}`}>
            {shownGroups.map(([d, items]) => (
              <section key={d} className="border-b border-black/5 last:border-0">
                <div className="bg-black/[0.025] px-3 py-2 text-xs font-bold text-ink/60">
                  {dateLabel(d)} <span className="ml-1 font-medium">({items.length})</span>
                </div>
                {items.map((t) => (
                  <TradeRow
                    key={t.key}
                    t={t}
                    active={t.key === selected}
                    onClick={() => {
                      setSelected(t.key);
                      setMobileView('detail');
                    }}
                  />
                ))}
              </section>
            ))}
          </aside>
          <div className={mobileView === 'list' ? 'hidden lg:block' : 'block'}>
            {trade ? <TradeDetail t={trade} account={account} onBack={() => setMobileView('list')} /> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
