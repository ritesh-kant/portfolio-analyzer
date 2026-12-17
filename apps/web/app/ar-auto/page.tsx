'use client';

import './ar-review.css';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BookedTrade } from '../../ar-trader/core';
import { ArTradeChart } from '../../components/ar-trade-chart';
import { focusOf } from '../../components/tv/ar-auto-account';
import { chartUrlFor } from '../../lib/tv/trade-focus';
import { type ArTradeChartResponse, type ArTradesResponse, istClock } from '../../lib/tv/ar-auto';
import { MARGIN_RATE, type MoneySum, type TradeMoney, sumMoney, tradeMoney } from '../../lib/tv/ar-money';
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
const pnlClass = (v: number | null | undefined) => (v == null ? 'ar-muted' : v >= 0 ? 'text-emerald-800' : 'text-rose-800');
const stateIcon = { pass: '✓', warn: '!', fail: '✗', wait: '…' } as const;
const stateClass = { pass: 'text-emerald-700', warn: 'text-amber-600', fail: 'text-rose-800', wait: 'text-ink/45' } as const;
const OUTCOMES = {
  all: 'All outcomes',
  target: 'Target hit',
  stop: 'Stopped out',
  breakeven: 'Breakeven',
  trail: 'Trailing stop',
  time: 'Timed exit',
  open: 'Open',
  working: 'Pending order',
  cancelled: 'Cancelled',
} as const;

const accountLabel = (account: string) => {
  if (account === 'live') return 'Live paper account';
  if (account === 'nq-paper') return 'NQ paper account';
  if (account === 'replay') return 'Replay (test)';
  return account;
};

function DirBadge({ t }: { t: BookedTrade }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${t.dir === 'long' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
      {t.dir}
    </span>
  );
}

/** The preset a trade was booked under: shown for a named preset; a trade from the chart's settings (or before this was recorded) shows none. */
function PresetBadge({ t }: { t: BookedTrade }) {
  if (!t.preset) return null;
  return (
    <span
      className="inline-block max-w-[9rem] truncate rounded-full bg-sky-100 px-2 py-0.5 align-middle text-[10px] font-bold tracking-wide text-sky-800"
      title={`Taken under the live preset “${t.preset}”`}
    >
      {t.preset}
    </span>
  );
}

function tradeOutcome(t: BookedTrade) {
  if (t.status !== 'closed') return OUTCOMES[t.status];
  return t.outcome ? OUTCOMES[t.outcome] : 'Closed';
}

function TradeRow({ t, active, onClick }: { t: BookedTrade; active: boolean; onClick: () => void }) {
  const cancelled = t.status === 'cancelled';
  const m = tradeMoney(t);
  const outcome = tradeOutcome(t);

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      data-trade-row
      className="ar-trade-row"
    >
      <span>
        <span className="block font-semibold">{t.market ?? 'NIFTY'}</span>
        <span className="ar-muted mt-1 block text-sm">
          {t.dir === 'long' ? 'Long' : 'Short'} · {hhmm(cancelled ? t.confirmTime + 300 : t.entryTime ?? t.confirmTime)}
          {t.preset ? <> · <PresetBadge t={t} /></> : null}
        </span>
      </span>
      <span className="text-right">
        {m ? <span className={`block font-bold tabular-nums ${pnlClass(m.net)}`}>{signedMoney(m.net, t.currency)}</span> : null}
        <span className="ar-muted block text-sm">{outcome}</span>
      </span>
    </button>
  );
}

/** What one closed trade put in, earned and paid: gross → every charge → net. */
function MoneyCard({ m, t }: { m: TradeMoney; t: BookedTrade }) {
  const cur = t.currency;
  const c = m.charges;
  const lines: [string, number][] = [
    ['Brokerage (2 orders)', c.commission],
    ['STT (sell side)', c.stt],
    ['Exchange charges', c.exchange],
    ['SEBI fee', c.sebi],
    ['Stamp duty (buy side)', c.stamp],
    ['GST on brokerage + exchange + SEBI', c.gst],
  ];
  return (
    <div className="px-4 pb-4">
      <div className="mt-3 grid gap-4 md:grid-cols-[1fr_1fr]">
        <dl className="space-y-1.5 text-sm">
          <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
            <dt className="text-ink/60">Position value</dt>
            <dd className="font-semibold">{money(m.invested, cur)}</dd>
            <dd className="basis-full text-xs text-ink/45">
              {t.dir === 'long' ? 'Bought' : 'Sold'} {t.qty} × {px(t.entry)}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-ink/60">Margin used (est. {MARGIN_RATE * 100}%)</dt>
            <dd className="font-semibold">{money(m.margin, cur)}</dd>
          </div>
          <div className="flex justify-between gap-3 border-t border-black/5 pt-1.5">
            <dt className="text-ink/60">Gross P&amp;L ({pts(t.points)} pts × {t.qty})</dt>
            <dd className={`font-semibold ${pnlClass(m.gross)}`}>{signedMoney(m.gross, cur)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-ink/60">Charges and taxes</dt>
            <dd className="font-semibold text-rose-800">−{money(c.total, cur)}</dd>
          </div>
          <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 border-t border-black/10 pt-1.5 text-base">
            <dt className="font-semibold">Net P&amp;L</dt>
            <dd className={`font-display text-lg ${pnlClass(m.net)}`}>{signedMoney(m.net, cur)}</dd>
            <dd className="basis-full text-xs text-ink/45">{m.netPct >= 0 ? '+' : '−'}{Math.abs(m.netPct).toFixed(3)}% of the position value</dd>
          </div>
        </dl>
        <div>
          <h4 className="mb-2 font-semibold">Itemised charges</h4>
          <dl className="space-y-1 text-sm">
            {lines.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 border-b border-black/5 py-0.5">
                <dt className="text-ink/60">{k}</dt>
                <dd className="tabular-nums">{cur && cur !== '₹' ? `${cur}${v.toFixed(2)}` : `₹${v.toFixed(2)}`}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </div>
  );
}

const PART_LABELS: [keyof MoneySum['parts'], string][] = [
  ['commission', 'Brokerage'],
  ['stt', 'STT (sell side)'],
  ['exchange', 'Exchange charges'],
  ['sebi', 'SEBI fee'],
  ['stamp', 'Stamp duty (buy side)'],
  ['gst', 'GST'],
];

/** The net amount as a button; clicking it opens gross − each charge = net for whatever it sums (a day, the total). */
function NetButton({ s, cur, title }: { s: MoneySum; cur?: string; title: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const sign = cur ?? '₹';
  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        className="min-h-8 underline decoration-dotted underline-offset-4"
        aria-label={`${signedMoney(s.net, cur)} net P&L. Show charges for ${title}`}
        aria-haspopup="dialog"
      >
        {signedMoney(s.net, cur)}
      </button>
      <dialog ref={dialog} aria-label="Charges breakdown" className="ar-charges-dialog">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-xl">Charges breakdown</h3>
            <p className="ar-muted text-sm">{title} · {s.trades} trade{s.trades === 1 ? '' : 's'}</p>
          </div>
          <form method="dialog">
            <button type="submit" className="ar-control" autoFocus>Close</button>
          </form>
        </div>
        <dl className="mt-3 space-y-1 tabular-nums">
          <div className="flex justify-between gap-3">
            <dt className="font-semibold">Gross P&amp;L</dt>
            <dd className={`font-semibold ${pnlClass(s.gross)}`}>{signedMoney(s.gross, cur)}</dd>
          </div>
          {PART_LABELS.map(([k, label]) => (
            <div key={k} className="flex justify-between gap-3 border-b border-black/5 py-0.5">
              <dt className="text-ink/60">{label}</dt>
              <dd>−{sign}{s.parts[k].toFixed(2)}</dd>
            </div>
          ))}
          <div className="flex justify-between gap-3 pt-1">
            <dt className="text-ink/60">Total charges</dt>
            <dd className="font-semibold text-rose-800">−{money(s.charges, cur)}</dd>
          </div>
          <div className="flex justify-between gap-3 border-t border-black/10 pt-1.5 text-base">
            <dt className="font-semibold">Net P&amp;L</dt>
            <dd className={`font-display text-lg ${pnlClass(s.net)}`}>{signedMoney(s.net, cur)}</dd>
          </div>
        </dl>
      </dialog>
    </>
  );
}

function Stat({ label, value, tone, sub }: { label: string; value: React.ReactNode; tone?: string; sub?: string }) {
  return (
    <div className="ar-stat">
      <dt className="ar-muted text-sm font-semibold">{label}</dt>
      <dd className={`ar-stat-value font-display text-2xl ${tone ?? ''}`}>{value}</dd>
      {sub ? <dd className="ar-muted text-sm">{sub}</dd> : null}
    </div>
  );
}

function DailyTable({ groups, total, closed }: { groups: (readonly [string, BookedTrade[]])[]; total: MoneySum; closed: BookedTrade[] }) {
  const rows = groups.map(([d, items]) => {
    const s = sumMoney(items.map(tradeMoney));
    return { d, items, s, cur: currencyOf(items) };
  });
  const cur = currencyOf(groups.flatMap(([, i]) => i));
  const points = closed.reduce((sum, t) => sum + (t.points ?? 0), 0);
  const ratios = closed.map((t) => t.r ?? 0).sort((a, b) => a - b);
  const middle = Math.floor(ratios.length / 2);
  const medianR = ratios.length ? (ratios[middle]! + ratios[Math.floor((ratios.length - 1) / 2)]!) / 2 : null;
  const th = 'px-4 py-2 text-right first:text-left';
  const td = 'whitespace-nowrap px-3 py-2 text-right first:text-left';
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-3 pb-2 pt-3">
        <h3 className="font-semibold">Daily P&amp;L</h3>
        <p className="ar-muted text-sm">
          {groups.length} {groups.length === 1 ? 'session' : 'sessions'}
          {closed.length ? ` · ${pts(points)} total points · Median ${pts(medianR)}R` : ''}
        </p>
      </div>
      <div className="max-h-[28rem] overflow-auto" role="region" aria-label="Daily P&L table, scroll for more columns" tabIndex={0}>
        <table className="w-full text-sm tabular-nums">
          <thead className="sticky top-0 bg-panel text-xs font-bold uppercase tracking-wide text-ink/50">
            <tr>
              <th scope="col" className={th}>Date</th>
              <th scope="col" className={th}>Trades</th>
              <th scope="col" className={th}>Position value</th>
              <th scope="col" className={th} title={`Estimated at ${MARGIN_RATE * 100}% of position value`}>Margin used (est.)</th>
              <th scope="col" className={th}>Gross</th>
              <th scope="col" className={th}>Charges</th>
              <th scope="col" className={th}>Net</th>
              <th scope="col" className={th}>Net %</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ d, items, s, cur: c }) => (
              <tr key={d} className="border-t border-black/5">
                <th scope="row" className={`${td} font-medium`}>{dateLabel(d)}</th>
                <td className={`${td} text-ink/60`}>
                  {s.trades}
                  {items.length > s.trades ? ` (+${items.length - s.trades} cancelled/open)` : ''}
                </td>
                <td className={`${td} text-ink/70`}>{s.trades ? money(s.invested, c) : '—'}</td>
                <td className={`${td} text-ink/70`}>{s.trades ? money(s.margin, c) : '—'}</td>
                <td className={`${td} ${pnlClass(s.gross)}`}>{s.trades ? signedMoney(s.gross, c) : '—'}</td>
                <td className={`${td} text-ink/60`}>{s.trades ? `−${money(s.charges, c)}` : '—'}</td>
                <td className={`${td} font-semibold ${pnlClass(s.net)}`}>{s.trades ? <NetButton s={s} cur={c} title={dateLabel(d)} /> : '—'}</td>
                <td className={`${td} ${pnlClass(s.net)}`}>{s.invested ? `${s.net >= 0 ? '+' : '−'}${Math.abs((s.net / s.invested) * 100).toFixed(2)}%` : '—'}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="sticky bottom-0 border-t-2 border-black/10 bg-panel font-semibold">
            <tr>
              <th scope="row" className={td}>Total</th>
              <td className={td}>{total.trades}</td>
              <td className={td}>{money(total.invested, cur)}</td>
              <td className={td}>{money(total.margin, cur)}</td>
              <td className={`${td} ${pnlClass(total.gross)}`}>{signedMoney(total.gross, cur)}</td>
              <td className={td}>−{money(total.charges, cur)}</td>
              <td className={`${td} ${pnlClass(total.net)}`}><NetButton s={total} cur={cur} title="All sessions for the selected symbols" /></td>
              <td className={`${td} ${pnlClass(total.net)}`}>{total.invested ? `${total.net >= 0 ? '+' : '−'}${Math.abs((total.net / total.invested) * 100).toFixed(2)}%` : '—'}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

function TradeDetail({ t, account }: { t: BookedTrade; account: string }) {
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
  const m = tradeMoney(t);
  const s = t.settings;
  const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  const outcome = tradeOutcome(t);
  return (
    <div className="space-y-3">
      <div className="ar-panel p-3 sm:p-4">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div>
            <h3 id="ar-detail-title" className="font-display text-xl font-bold sm:text-2xl">{t.market ?? 'NIFTY'} futures</h3>
            <p className="ar-muted mt-1 flex flex-wrap items-center gap-2 text-sm">
              {dateLabel(t.day)} <DirBadge t={t} />
              {t.preset !== undefined ? (
                t.preset ? <PresetBadge t={t} /> : <span className="text-xs" title="No saved preset was live: the trader ran the chart's own settings">chart settings</span>
              ) : null}
            </p>
          </div>
          <Link href={chartUrlFor(focusOf(t))} target="_blank" rel="noopener noreferrer" className="ar-control">
            Open full chart <span aria-hidden="true">↗</span><span className="sr-only"> (opens in a new tab)</span>
          </Link>
        </div>
        <p className="ar-muted mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
          <strong className={`text-base tabular-nums ${m ? pnlClass(m.net) : 'text-ink'}`}>{m ? signedMoney(m.net, t.currency) : outcome}</strong>
          {m ? <span>Net P&amp;L · {outcome} · {pts(t.points)} pts · {pts(t.r)}R</span> : null}
          {cancelled && t.cancelReason ? <span>{t.cancelReason}</span> : null}
        </p>
        <dl className="ar-trade-facts my-3 border-t border-black/10 pt-2 text-sm">
          {[
            [t.entry != null ? 'Entry' : 'Order price', t.entry != null ? `${px(t.entry)} at ${hhmm(t.entryTime)}` : px(t.limit)],
            ['Exit', t.exit == null ? '—' : `${px(t.exit)} at ${hhmm(t.exitTime)}`],
            ['Stop', px(t.stop)],
            ['Target', px(t.target)],
            ['Size', `${t.lots} lot${t.lots === 1 ? '' : 's'} · ${t.qty} contracts`],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="ar-muted">{label}</dt>
              <dd className="mt-1 font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        <div role="region" aria-label="Recorded 5-minute chart">
          {!chart || (!chart.data && !chart.error) ? (
            <p role="status" className="ar-muted py-10 text-center text-sm">Loading the recorded session…</p>
          ) : chart.error ? (
            <p role="alert" className="py-5 text-rose-800">{chart.error}</p>
          ) : chart.data ? (
            <ArTradeChart data={chart.data} />
          ) : null}
        </div>
      </div>
      {m ? (
        <details className="ar-disclosure ar-panel">
          <summary>Trade costs and position value</summary>
          <MoneyCard m={m} t={t} />
        </details>
      ) : null}
      <details className="ar-disclosure ar-panel">
        <summary>Confirmation, checklist and activity</summary>
        <div className="px-4 pb-4">
          <p className="ar-muted text-sm">
            Confirmed at {hhmm(t.confirmTime)} IST · {t.entryRule === 'mid' ? 'Pullback limit' : t.entryRule === 'lvn' ? 'LVN limit' : 'At the close'} {px(t.limit)}
          </p>
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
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
          <div className="mt-4 grid gap-5 xl:grid-cols-2">
            <div>
              <h4 className="font-display text-lg">Checklist at confirmation</h4>
              <p className="mb-2 text-xs text-ink/55">The four steps at the close of the {hhmm(t.confirmTime)} candle.</p>
              {t.checklist ? (
                <ul className="space-y-2 text-sm">
                  {STEPS.map(({ key, label }) => {
                    const ch = t.checklist![key];
                    return (
                      <li key={key} className="flex gap-2">
                        <span className={`w-4 shrink-0 font-bold ${stateClass[ch.state]}`} aria-hidden="true">{stateIcon[ch.state]}</span>
                        <span>
                          <span className="font-semibold">{label}.</span> <span className="sr-only">{ch.state}. </span><span className="text-ink/70">{ch.text}</span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-sm text-ink/55">Not recorded.</p>
              )}
            </div>
            <div>
              <h4 className="font-display text-lg">Activity log</h4>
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
        </div>
      </details>
      <details className="ar-disclosure ar-panel">
        <summary>Trade settings</summary>
        <dl className="grid gap-x-6 gap-y-1 px-4 pb-4 text-sm sm:grid-cols-2 xl:grid-cols-3">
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
    </div>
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
          aria-label="Replay footprint source"
          value={footprint}
          disabled={running}
          onChange={(e) => setFootprint(e.target.value as ArStrategyCfg['footprint'])}
          className="ar-control max-w-full"
          title="Which footprints may confirm a replayed trade. 'Recorded ticks only' (the live rule) replays just the days the live trader recorded, from their ticks, and skips the rest (clearing their trades). '1-minute estimates' replays every day, for exploration."
        >
          <option value="ticks">Footprint: recorded ticks only (live rule)</option>
          <option value="estimates">Footprint: 1-minute estimates (exploration)</option>
        </select>
        <button
          type="button"
          disabled={running}
          onClick={start}
          className="ar-control ar-primary"
          title="Replays every session on this page again with the switch and AR settings your chart has now"
        >
          {running ? `Replaying ${job?.day ?? '…'} (${(job?.done.length ?? 0) + (job?.failed.length ?? 0) + (job?.skipped?.length ?? 0) + 1} of ${job?.days.length || '…'})` : 'Re-run with my chart’s settings'}
        </button>
        </div>
      </div>
      {job?.error ? <p className="mt-1 text-rose-800">{job.error}</p> : null}
      {!running && job?.finishedAt ? (
        <p className="mt-1 text-ink/55">
          Last re-run: {job.done.length} of {job.days.length} sessions replayed
          {job.skipped?.length ? (
            <span title={job.skipped.join(', ')}> · {job.skipped.length} skipped: no recorded ticks (their trades cleared)</span>
          ) : null}
          {job.failed.length ? <span className="text-rose-800"> · failed: {job.failed.join(', ')}</span> : null}
          {job.log.some((l) => /token needs refreshing/.test(l)) ? <span className="text-rose-800"> · the Upstox access token needs refreshing</span> : null}
        </p>
      ) : null}
    </div>
  );
}

export default function ArAutoPage() {
  const [account, setAccount] = useState('live');
  const [accounts, setAccounts] = useState(['live']);
  const list = useRef<HTMLElement>(null);
  const symbolField = useRef<HTMLSelectElement>(null);
  const detail = useRef<HTMLElement>(null);
  const [res, setRes] = useState<ArTradesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<keyof typeof OUTCOMES>('all');
  const [day, setDay] = useState('');
  const [market, setMarket] = useState('');
  const [performanceOpen, setPerformanceOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [mobileView, setMobileView] = useState<'list' | 'detail'>('list');
  const [reload, setReload] = useState(0);
  const refetch = useCallback(() => setReload((n) => n + 1), []);
  const [live, setLive] = useState<{ name: string; appliedAt: number } | null | undefined>(undefined);
  useEffect(() => {
    fetch('/api/chart/ar-auto/live', { cache: 'no-store' })
      .then((r) => (r.ok ? (r.json() as Promise<{ live: { name: string; appliedAt: number } | null }>) : null))
      .then((b) => setLive(b ? b.live : undefined))
      .catch(() => setLive(undefined));
  }, [reload]);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const a = params.get('account');
    if (a) setAccount(a);
    if (params.has('key')) setMobileView('detail');
  }, []);

  useEffect(() => {
    setRes(null);
    setError(null);
    let stale = false;
    fetch(`/api/chart/ar-auto/trades?account=${encodeURIComponent(account)}`, { cache: 'no-store' })
      .then(async (r) => {
        const body = (await r.json()) as ArTradesResponse & { error?: string };
        if (stale) return;
        if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
        setRes(body);
        setAccounts(body.accounts);
        const newest = [...body.trades].reverse().find((t) => t.status !== 'cancelled') ?? body.trades[body.trades.length - 1];
        // a link from the chart names the trade (?key=)
        const wanted = new URLSearchParams(window.location.search).get('key');
        setSelected(body.trades.some((t) => t.key === wanted) ? wanted : (newest?.key ?? null));
      })
      .catch((e: unknown) => {
        if (!stale) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      stale = true;
    };
  }, [account, reload]);

  const allTrades = useMemo(() => res?.trades ?? [], [res]);
  const markets = useMemo(() => [...new Set(allTrades.map((t) => t.market ?? 'NIFTY'))].sort(), [allTrades]);
  // every number on the page follows the future filter
  const trades = useMemo(() => (market ? allTrades.filter((t) => (t.market ?? 'NIFTY') === market) : allTrades), [allTrades, market]);
  const done = trades.filter((t) => t.status === 'closed');
  const total = sumMoney(done.map(tradeMoney));
  const wins = done.filter((t) => (t.pnl ?? 0) > 0).length;
  const groups = useMemo(() => {
    const m = new Map<string, BookedTrade[]>();
    for (const t of [...trades].reverse()) m.set(t.day, [...(m.get(t.day) ?? []), t]);
    return [...m.entries()].sort(([a], [b]) => b.localeCompare(a));
  }, [trades]);
  const matches = (t: BookedTrade) => outcome === 'all' || (t.status === outcome || t.outcome === outcome);
  const shownGroups = groups.map(([d, items]) => [d, items.filter(matches)] as const).filter(([d, items]) => items.length && (!day || day === d));
  const shownTrades = shownGroups.flatMap(([, items]) => items);
  const trade = shownTrades.find((t) => t.key === selected)
    ?? shownTrades.find((t) => t.status !== 'cancelled')
    ?? shownTrades[0];
  const cur = currencyOf(trades);
  const activeFilters = Number(!!market) + Number(!!day) + Number(outcome !== 'all');

  function resetFilters() {
    setMarket('');
    setDay('');
    setOutcome('all');
    setMobileView('list');
  }

  return (
    <div className="ar-review">
      <header className="ar-page-header">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight">AR auto trades</h1>
          {live !== undefined && account === 'live' ? (
            <p className="ar-muted mt-1 text-sm" title="The saved preset the AR auto trader runs (made live from the chart's Strategy Tester, Compare tab)">
              Live settings:{' '}
              {live ? (
                <>
                  <strong className="rounded-full bg-sky-100 px-2 py-0.5 text-xs text-sky-800">{live.name}</strong>
                  <span> since {new Date(live.appliedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })}</span>
                </>
              ) : (
                <strong>the chart&apos;s own settings</strong>
              )}
            </p>
          ) : null}
        </div>
        <div className="ar-field ar-account">
          <label htmlFor="ar-account">Account</label>
          <select
            id="ar-account"
            value={account}
            onChange={(e) => {
              setAccount(e.target.value);
              resetFilters();
              setFiltersOpen(false);
            }}
          >
            {[...new Set([...accounts, account])].map((a) => <option key={a} value={a}>{accountLabel(a)}</option>)}
          </select>
        </div>
      </header>

      {account === 'replay' ? (
        <details className="ar-disclosure ar-panel">
          <summary>Replay settings and controls</summary>
          <p className="ar-muted px-4 pb-3 text-sm">Replay sessions without recorded ticks use estimated footprints when estimates are enabled.</p>
          <ReplayBar trades={trades} onDone={refetch} />
        </details>
      ) : null}

      {error ? (
        <div className="ar-panel flex flex-wrap items-center gap-3 p-4">
          <p role="alert" className="text-rose-800">Couldn’t load trades. {error}</p>
          <button type="button" className="ar-control" onClick={refetch}>Try again</button>
        </div>
      ) : null}
      {!res && !error ? <p role="status" className="ar-panel ar-muted p-5">Loading AR trades…</p> : null}

      {res && allTrades.length === 0 ? (
        <div className="ar-panel p-5">
          <h2 className="font-display text-xl">No trades on this account yet</h2>
          <p className="ar-muted mt-1 text-sm">Turn on Auto paper in the chart’s AR model panel to book paper trades.</p>
          <Link href="/chart" className="ar-control mt-3">Open chart</Link>
        </div>
      ) : null}

      {res && allTrades.length > 0 ? (
        <>
          <section aria-label="Performance" className="ar-panel ar-performance">
            <dl className="ar-stats ar-headline-stats">
              <Stat label="Net P&L" value={total.trades ? <NetButton s={total} cur={cur} title="All sessions for the selected symbols" /> : '—'} tone={total.trades ? pnlClass(total.net) : undefined} />
              <Stat label="Closed trades" value={done.length} />
              <Stat label="Win rate" value={done.length ? `${Math.round((wins / done.length) * 100)}%` : '—'} sub="Before charges" />
            </dl>
            <div className="ar-performance-action">
              <p className="ar-muted text-sm">{market ? `${market} · all sessions` : 'All symbols · all sessions'}</p>
              <button
                type="button"
                className="ar-control ar-performance-toggle"
                aria-controls="ar-performance-details"
                aria-expanded={performanceOpen}
                onClick={() => setPerformanceOpen((open) => !open)}
              >
                Performance details <span aria-hidden="true">{performanceOpen ? '▴' : '▾'}</span>
              </button>
            </div>
            <div id="ar-performance-details" className="ar-performance-details" hidden={!performanceOpen}>
              {performanceOpen ? (
                <>
                  <dl className="ar-stats ar-breakdown-stats">
                    <Stat label="Gross P&L" value={total.trades ? signedMoney(total.gross, cur) : '—'} tone={total.trades ? pnlClass(total.gross) : undefined} />
                    <Stat label="Charges and taxes" value={total.trades ? `−${money(total.charges, cur)}` : '—'} />
                    <Stat label="Position value" value={total.trades ? money(total.invested, cur) : '—'} sub={total.trades ? `Est. margin ${money(total.margin, cur)}` : undefined} />
                  </dl>
                  {groups.length ? <DailyTable groups={groups} total={total} closed={done} /> : null}
                </>
              ) : null}
            </div>
          </section>

          <section aria-labelledby="ar-trades" className="space-y-3">
            <div className="ar-history-header">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <div className="lg:flex lg:flex-wrap lg:items-baseline lg:gap-x-4 xl:block">
                  <h2 id="ar-trades" className="font-display text-xl font-semibold">Trade history</h2>
                  <p className="ar-muted text-sm"><span role="status">{shownTrades.length} of {allTrades.length} trades</span> · Times in IST</p>
                </div>
                <button
                  type="button"
                  className="ar-control ar-mobile-filters"
                  aria-controls="ar-trade-filters"
                  aria-expanded={filtersOpen}
                  onClick={() => setFiltersOpen((open) => !open)}
                >
                  Filters{activeFilters > 0 ? ` (${activeFilters} active)` : ''} <span aria-hidden="true">{filtersOpen ? '▴' : '▾'}</span>
                </button>
              </div>
              <fieldset id="ar-trade-filters" className={`ar-filters ar-panel ${filtersOpen ? 'ar-filters-open' : ''}`}>
                <legend className="sr-only">Filter trade history</legend>
                <div className="ar-field">
                  <label htmlFor="ar-filter-symbol">Symbol</label>
                  <select id="ar-filter-symbol" ref={symbolField} value={market} onChange={(e) => { setMarket(e.target.value); setDay(''); setMobileView('list'); }}>
                    <option value="">All symbols</option>
                    {markets.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
                <div className="ar-field">
                  <label htmlFor="ar-filter-session">Session</label>
                  <select id="ar-filter-session" value={day} onChange={(e) => { setDay(e.target.value); setMobileView('list'); }}>
                    <option value="">All sessions</option>
                    {groups.map(([d]) => <option key={d} value={d}>{dateLabel(d)}</option>)}
                  </select>
                </div>
                <div className="ar-field">
                  <label htmlFor="ar-filter-outcome">Outcome</label>
                  <select id="ar-filter-outcome" value={outcome} onChange={(e) => { setOutcome(e.target.value as keyof typeof OUTCOMES); setMobileView('list'); }}>
                    {Object.entries(OUTCOMES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </div>
                {activeFilters > 0 ? (
                  <button type="button" className="ar-control" onClick={() => { resetFilters(); symbolField.current?.focus(); }}>Clear filters</button>
                ) : null}
              </fieldset>
            </div>

            {!trade ? (
              <div className="ar-panel p-5">
                <h3 className="font-semibold">No trades match these filters</h3>
                <p className="ar-muted mt-1 text-sm">Change or clear the filters to see more trades.</p>
              </div>
            ) : (
              <div className="ar-workspace">
                <aside ref={list} aria-label="Trade list" className={`ar-list ar-panel ${mobileView === 'detail' ? 'hidden lg:block' : ''}`}>
                  {shownGroups.map(([d, items]) => (
                    <div key={d}>
                      <h3 className="ar-date">{dateLabel(d)}</h3>
                      <ul>
                        {items.map((t) => (
                          <li key={t.key}>
                            <TradeRow
                              t={t}
                              active={t.key === trade.key}
                              onClick={() => {
                                setSelected(t.key);
                                setMobileView('detail');
                                setFiltersOpen(false);
                                requestAnimationFrame(() => detail.current?.focus());
                              }}
                            />
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </aside>
                <section ref={detail} tabIndex={-1} aria-labelledby="ar-detail-title" className={`ar-detail ${mobileView === 'list' ? 'hidden lg:block' : ''}`}>
                  <div className="mb-3 lg:hidden">
                    <button type="button" className="ar-control" onClick={() => {
                      setMobileView('list');
                      requestAnimationFrame(() => list.current?.querySelector<HTMLElement>('[data-trade-row][aria-pressed="true"]')?.focus());
                    }}>
                      ← Back to trades
                    </button>
                  </div>
                  <TradeDetail key={`${account}:${trade.key}`} t={trade} account={account} />
                </section>
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
