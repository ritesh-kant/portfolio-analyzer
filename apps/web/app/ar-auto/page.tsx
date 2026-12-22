'use client';

import './ar-review.css';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BookedTrade } from '../../ar-trader/core';
import { ArLivePanel } from '../../components/ar-live-panel';
import { ArTradeChart } from '../../components/ar-trade-chart';
import { focusOf } from '../../components/tv/ar-auto-account';
import { chartUrlFor } from '../../lib/tv/trade-focus';
import { type ArTradeChartResponse, type ArTradesResponse, istClock } from '../../lib/tv/ar-auto';
import {
  DEFAULT_PERIOD,
  type Deployment,
  type Period,
  type PeriodMode,
  deployments,
  fromIstInput,
  holdText,
  inRange,
  istDay,
  parsePeriod,
  periodKey,
  periodRange,
  reviewStats,
  toIstInput,
  tradeTimeMs,
} from '../../lib/tv/ar-review';
import { MARGIN_RATE, type MoneySum, type TradeMoney, sumMoney, tradeMoney } from '../../lib/tv/ar-money';
import { readShared } from '../../lib/tv/ar-shared';
import { EquityCurve, PnlCalendar, Tile } from './overview';
import { AR_STRATEGY_DEFAULTS, type ArStrategyCfg, STEPS } from '../../lib/tv/ar-strategy';

/**
 * Review of every trade the AR auto paper trader took (ar-trader/, NSE futures). An overview for the chosen period
 * (net P&L and where it went, the running-P&L curve, a daily P&L calendar), then the trade log as a table beside the
 * selected trade: its recorded 5-minute chart (footprint, volume, gamma levels as known at confirmation), the 4-step
 * checklist at the confirmation candle, the event log and the settings it was taken with. The period (week, month,
 * all, or a custom range such as "since this strategy went live") is remembered per account in the browser.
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
    <span className={`ar-badge ${t.dir === 'long' ? 'ar-badge-long' : 'ar-badge-short'}`}>
      {t.dir}
    </span>
  );
}

/** The preset a trade was booked under: shown for a named preset; a trade from the chart's settings (or before this was recorded) shows none. */
function PresetBadge({ t }: { t: BookedTrade }) {
  if (!t.preset) return null;
  return (
    <span
      className="ar-preset inline-block max-w-[12rem] truncate align-middle"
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


const shortDay = (day: string) =>
  new Date(`${day}T12:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
const stamp = (ms: number) =>
  new Date(ms).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' });
/** The clock time a row is listed under: the fill, or the candle after confirmation for an order that never filled. */
const rowTime = (t: BookedTrade) => (t.status === 'cancelled' ? t.confirmTime + 300 : t.entryTime ?? t.confirmTime);
const rText = (v: number | null | undefined) => (v == null ? '—' : `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}R`);
const chipClass = (t: BookedTrade) =>
  t.status === 'closed' && t.outcome === 'target' ? 'ar-chip ar-chip-up' : t.status === 'closed' && t.outcome === 'stop' ? 'ar-chip ar-chip-down' : 'ar-chip';

const LOG_COLS = [9, 15, 8, 13, 13, 19, 10, 13];
const LOG_COLS_DATED = [11, 8, 14, 7, 12, 12, 17, 8, 11];
/** Columns (by position without the date) a phone leaves out, so the result fits without sideways scrolling. */
const NARROW_HIDDEN = new Set([0, 3, 4, 6]);

/** The trade log as a table: one row per trade, the selected one marked; a row (or its symbol button) opens it. */
function LogTable({ items, selected, onSelect, dated, caption }: { items: BookedTrade[]; selected: string; onSelect: (key: string) => void; dated?: boolean; caption: string }) {
  return (
    <div className="ar-log-scroll">
      <table className="ar-log-table">
        <caption className="sr-only">{caption}</caption>
        <colgroup>
          {(dated ? LOG_COLS_DATED : LOG_COLS).map((w, i) => (
            <col key={i} className={NARROW_HIDDEN.has(dated ? i - 1 : i) ? 'ar-wide' : undefined} style={{ width: `${w}%` }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {dated ? <th scope="col">Date</th> : null}
            <th scope="col" className="ar-wide">Time</th>
            <th scope="col">Symbol</th>
            <th scope="col">Side</th>
            <th scope="col" className="ar-r ar-wide">Entry</th>
            <th scope="col" className="ar-r ar-wide">Exit</th>
            <th scope="col">Exit reason</th>
            <th scope="col" className="ar-r ar-wide"><abbr title="Result as a multiple of the amount risked">R</abbr></th>
            <th scope="col" className="ar-r">Net P&amp;L</th>
          </tr>
        </thead>
        <tbody>
          {items.map((t) => {
            const m = tradeMoney(t);
            const on = t.key === selected;
            return (
              <tr key={t.key} data-on={on || undefined} data-trade-row onClick={() => onSelect(t.key)}>
                {dated ? <td className="ar-num ar-muted">{shortDay(t.day)}</td> : null}
                <td className="ar-num ar-muted ar-wide">{hhmm(rowTime(t))}</td>
                <th scope="row">
                  <button type="button" className="ar-symbol" aria-current={on ? 'true' : undefined} title={t.preset ? `Taken under the live preset “${t.preset}”` : undefined}>
                    {t.market ?? 'NIFTY'}<span className="sr-only">, open this trade</span>
                  </button>
                </th>
                <td className={t.dir === 'long' ? 'ar-long' : 'ar-short'}>{t.dir === 'long' ? 'Long' : 'Short'}</td>
                <td className={`ar-num ar-r ar-wide ${t.entry == null ? 'ar-muted' : ''}`} title={t.entry == null ? 'Order price: it never filled' : undefined}>{px(t.entry ?? t.limit)}</td>
                <td className="ar-num ar-r ar-wide">{px(t.exit)}</td>
                <td><span className={chipClass(t)}>{tradeOutcome(t)}</span></td>
                <td className={`ar-num ar-r ar-wide ${t.status === 'closed' ? pnlClass(t.r) : 'ar-muted'}`}>{t.status === 'closed' ? rText(t.r) : '—'}</td>
                <td className={`ar-num ar-r font-bold ${m ? pnlClass(m.net) : 'ar-muted'}`}>{m ? signedMoney(m.net, t.currency) : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The shown trades as a CSV download, one row per trade, with the same numbers as the page. */
function exportCsv(trades: BookedTrade[], account: string) {
  const head = ['date', 'time_ist', 'symbol', 'side', 'status', 'outcome', 'entry', 'exit', 'stop', 'target', 'qty', 'points', 'r', 'gross', 'charges', 'net', 'preset'];
  const cell = (v: unknown) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const n2 = (v: number | null | undefined) => (v == null ? '' : v.toFixed(2));
  const rows = trades.map((t) => {
    const m = tradeMoney(t);
    return [t.day, hhmm(rowTime(t)), t.market ?? 'NIFTY', t.dir, t.status, t.outcome ?? '', n2(t.entry), n2(t.exit), n2(t.stop), n2(t.target), t.qty, n2(t.points), n2(t.r),
      m ? m.gross.toFixed(2) : '', m ? m.charges.total.toFixed(2) : '', m ? m.net.toFixed(2) : '', t.preset ?? ''].map(cell).join(',');
  });
  const url = URL.createObjectURL(new Blob([[head.join(','), ...rows].join('\n')], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `ar-auto-${account}-trades.csv`;
  a.click();
  URL.revokeObjectURL(url);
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
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 pb-2">
        <p className="ar-muted text-sm">
          {groups.length} {groups.length === 1 ? 'session' : 'sessions'}
          {closed.length ? ` · ${pts(points)} total points · Median ${pts(medianR)}R` : ''}
        </p>
      </div>
      <div className="ar-daily-scroll max-h-[28rem] overflow-auto" role="region" aria-label="Daily P&L table, scroll for more columns" tabIndex={0}>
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

const OUTCOME_STORY: Record<string, string> = {
  target: 'The target was hit',
  stop: 'The stop was hit',
  breakeven: 'It was stopped at breakeven',
  trail: 'The trailing stop closed it',
  time: 'It was closed at the flat time',
};

/** One plain sentence for a trade: what it risked for what, and how it ended. */
function tradeStory(t: BookedTrade): string {
  const cur = t.currency;
  const pv = t.pointValue ?? 1;
  const price = t.entry ?? t.limit;
  const risk = money(Math.abs(price - t.stop) * t.qty * pv, cur);
  const reward = money(Math.abs(t.target - price) * t.qty * pv, cur);
  if (t.status === 'cancelled') return t.cancelReason ? `Order cancelled: ${t.cancelReason.replace(/\.$/, '')}.` : 'Order cancelled before it filled.';
  if (t.status === 'working') return `Order resting at ${px(t.limit)}: it would risk ${risk} to make ${reward}.`;
  if (t.status === 'open') return `Risking ${risk} to make ${reward}. Still open.`;
  const held = t.entryTime != null && t.exitTime != null ? ` after ${holdText(t.exitTime - t.entryTime)}` : '';
  return `Risked ${risk} to make ${reward}. ${(t.outcome && OUTCOME_STORY[t.outcome]) ?? 'It was closed'}${held}.`;
}

function TradeDetail({ t: listTrade, account, index, count, onPrev, onNext }: { t: BookedTrade; account: string; index: number; count: number; onPrev?: () => void; onNext?: () => void }) {
  const [chart, setChart] = useState<{ key: string; data?: ArTradeChartResponse; error?: string } | null>(null);
  // the list carries trades without their bulky detail; the chart response has the full trade
  const t = chart?.key === listTrade.key && chart.data ? chart.data.trade : listTrade;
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
  const m = tradeMoney(t);
  const s = t.settings;
  const cur = t.currency;
  const pv = t.pointValue ?? 1;
  const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  const outcome = tradeOutcome(t);
  const price = t.entry ?? t.limit;
  const facts: [string, string, string, string?][] = [
    [t.entry != null ? 'Entry' : 'Order price', px(price), t.entry != null ? `at ${hhmm(t.entryTime)}` : 'not filled'],
    ['Exit', px(t.exit), t.exit == null ? ' ' : `at ${hhmm(t.exitTime)}`],
    ['Stop', px(t.stop), `risk ${money(Math.abs(price - t.stop) * t.qty * pv, cur)}${t.stopMoves.length ? ` · moved to ${px(t.stopNow)}` : ''}`, 'ar-down'],
    ['Target', px(t.target), `reward ${money(Math.abs(t.target - price) * t.qty * pv, cur)}`, 'ar-up'],
    ['Size', `${t.lots} lot${t.lots === 1 ? '' : 's'}`, `${t.qty} contracts`],
    ['Result', t.status === 'closed' ? rText(t.r) : '—', t.points == null ? ' ' : `${pts(t.points)} pts`, m ? pnlClass(m.net) : undefined],
  ];
  return (
    <div className="ar-panel ar-trade">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1 basis-72">
          <h3 id="ar-detail-title" className="flex flex-wrap items-center gap-2 font-display text-xl font-bold sm:text-2xl">
            {t.market ?? 'NIFTY'} futures <DirBadge t={t} /> <span className={chipClass(t)}>{outcome}</span>
          </h3>
          <p className="ar-muted mt-1 flex flex-wrap items-center gap-2 text-sm">
            {dateLabel(t.day)}
            {t.preset !== undefined ? (
              t.preset ? <PresetBadge t={t} /> : <span className="text-xs" title="No saved preset was live: the trader ran the chart's own settings">chart settings</span>
            ) : null}
          </p>
          <p className="mt-2 text-sm">{tradeStory(t)}</p>
        </div>
        <div className="ar-trade-side">
          <div className="ar-muted flex items-center gap-1.5 text-xs">
            <span className="mr-1">Trade {index} of {count}</span>
            <button type="button" className="ar-control ar-icon" aria-label="Previous (older) trade" disabled={!onPrev} onClick={onPrev}><span aria-hidden="true">‹</span></button>
            <button type="button" className="ar-control ar-icon" aria-label="Next (newer) trade" disabled={!onNext} onClick={onNext}><span aria-hidden="true">›</span></button>
            <Link href={chartUrlFor(focusOf(t))} target="_blank" rel="noopener noreferrer" className="ar-control">
              Full chart <span aria-hidden="true">↗</span><span className="sr-only"> (opens in a new tab)</span>
            </Link>
          </div>
          {m ? (
            <div className="text-right">
              <p className={`ar-num text-2xl font-bold ${pnlClass(m.net)}`}>{signedMoney(m.net, cur)}</p>
              <p className="ar-muted text-xs">net · gross {signedMoney(m.gross, cur)} · charges −{money(m.charges.total, cur)}</p>
            </div>
          ) : null}
        </div>
      </div>
      <dl className="ar-trade-facts">
        {facts.map(([label, value, sub, tone]) => (
          <div key={label}>
            <dt className="ar-label">{label}</dt>
            <dd className={`ar-num mt-1 font-semibold ${tone ?? ''}`}>{value}</dd>
            <dd className="ar-muted mt-0.5 text-xs">{sub}</dd>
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
      <div>
        <p className="ar-muted text-sm">
          Confirmed at {hhmm(t.confirmTime)} IST · {t.entryRule === 'mid' ? 'Pullback limit' : t.entryRule === 'lvn' ? 'LVN limit' : 'At the close'} {px(t.limit)}
        </p>
        <div className="mt-2 flex flex-wrap gap-2 text-xs">
          <span className="ar-chip">
            Footprint {t.flow ? (t.flow.source === 'ticks' ? 'recorded ticks' : 'estimated from 1m') : '—'}
            {t.flow ? ` · absorption ${t.flow.volRatio.toFixed(1)}× usual · flip ${(t.flow.flipShare * 100).toFixed(0)}%` : ''}
          </span>
          <span className="ar-chip">
            Gamma {t.gamma ? `${t.gamma.regime}${t.gamma.flip != null ? ` · flip ${t.gamma.flip.toFixed(2)}` : ''}${t.gamma.level ? ` · target moved to ${t.gamma.level}` : ''}` : 'no snapshot'}
          </span>
          {t.stopMoves.length ? <span className="ar-chip">Stop moved {t.stopMoves.length}× ({t.stopMoves.map((mv) => mv.why).join(', ')})</span> : null}
          {t.warnings.map((w) => (
            <span key={w} className="ar-chip ar-chip-warn">
              {w.split(':')[0]} warned
            </span>
          ))}
        </div>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <div>
          <h4 className="font-semibold">Checklist at confirmation</h4>
          <p className="ar-muted mb-2 text-xs">The four steps at the close of the {hhmm(t.confirmTime)} candle.</p>
          {t.checklist ? (
            <ul className="space-y-2 text-sm">
              {STEPS.map(({ key, label }) => {
                const ch = t.checklist![key];
                return (
                  <li key={key} className="flex gap-2">
                    <span className={`w-4 shrink-0 font-bold ${stateClass[ch.state]}`} aria-hidden="true">{stateIcon[ch.state]}</span>
                    <span>
                      <span className="font-semibold">{label}.</span> <span className="sr-only">{ch.state}. </span><span className="ar-muted">{ch.text}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="ar-muted text-sm">Not recorded.</p>
          )}
        </div>
        <div>
          <h4 className="font-semibold">Activity log</h4>
          <p className="ar-muted mb-2 text-xs">Times IST, as the service acted on them.</p>
          <ol className="space-y-1.5 text-sm">
            {t.events.map((e, i) => (
              <li key={i} className="flex gap-2">
                <span className="ar-num ar-muted w-16 shrink-0">{istClock(e.at)}</span>
                <span className={e.kind === 'revised' || e.kind === 'vanished' ? 'text-amber-700' : ''}>{e.text}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
      <div className="ar-trade-more">
        {m ? (
          <details className="ar-disclosure">
            <summary>Charges breakdown and position value</summary>
            <MoneyCard m={m} t={t} />
          </details>
        ) : null}
        <details className="ar-disclosure">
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

const PERIODS: [PeriodMode, string][] = [['week', 'Week'], ['month', 'Month'], ['all', 'All'], ['custom', 'Custom']];

function periodText(p: Period): string {
  if (p.mode === 'week') return 'This week';
  if (p.mode === 'month') return 'This month';
  if (p.mode === 'custom' && p.from != null) return `From ${stamp(p.from)} to ${p.to != null ? stamp(p.to) : 'now'}`;
  return 'All sessions';
}

function deploymentLabel(d: Deployment): string {
  if (d.kind === 'live') return `${d.name} went live · ${stamp(d.at)}`;
  if (d.kind === 'start') return `First trade on this account · ${stamp(d.at)}`;
  return `${d.name ?? 'Chart settings'}: first trade · ${stamp(d.at)}`;
}

/**
 * Week / Month / All / Custom. Custom is a start (and optionally an end) on the IST clock, or a start picked from the
 * moments a strategy went live; the page remembers the choice per account in this browser.
 */
function PeriodButtons({ period, onChange, options }: { period: Period; onChange: (p: Period) => void; options: Deployment[] }) {
  const custom = period.mode === 'custom';
  const pick = (mode: PeriodMode) => {
    // the first time, a custom range starts at the newest deployment; later it comes back as it was left
    if (mode === 'custom') onChange({ mode, from: period.from ?? options[0]?.at ?? null, to: period.to });
    else onChange({ ...period, mode });
  };
  return (
      <div role="group" aria-label="Period" className="ar-segment">
        {PERIODS.map(([mode, label]) => (
          <button key={mode} type="button" className="ar-control" aria-pressed={period.mode === mode} aria-controls={mode === 'custom' ? 'ar-custom-period' : undefined} aria-expanded={mode === 'custom' ? custom : undefined} onClick={() => pick(mode)}>
            {label}
          </button>
        ))}
      </div>
  );
}

function CustomPeriod({ period, onChange, options }: { period: Period; onChange: (p: Period) => void; options: Deployment[] }) {
  const matched = options.find((d) => d.at === period.from);
  return (
        <fieldset id="ar-custom-period" className="ar-panel ar-period">
          <legend className="sr-only">Custom period, times in IST</legend>
          <div className="ar-inline-field">
            <label htmlFor="ar-period-from">From</label>
            <input
              id="ar-period-from"
              type="datetime-local"
              value={period.from != null ? toIstInput(period.from) : ''}
              max={period.to != null ? toIstInput(period.to) : undefined}
              onChange={(e) => onChange({ ...period, from: fromIstInput(e.target.value) })}
            />
          </div>
          <div className="ar-inline-field">
            <label htmlFor="ar-period-to">to</label>
            <select
              id="ar-period-to"
              value={period.to == null ? 'now' : 'pick'}
              onChange={(e) => onChange({ ...period, to: e.target.value === 'now' ? null : Math.floor(Date.now() / 60_000) * 60_000 })}
            >
              <option value="now">Now (keeps updating)</option>
              <option value="pick">A date and time</option>
            </select>
            {period.to != null ? (
              <input
                type="datetime-local"
                aria-label="Period end"
                value={toIstInput(period.to)}
                min={period.from != null ? toIstInput(period.from) : undefined}
                onChange={(e) => {
                  const to = fromIstInput(e.target.value);
                  if (to != null && (period.from == null || to > period.from)) onChange({ ...period, to });
                }}
              />
            ) : null}
          </div>
          {options.length ? (
            <div className="ar-inline-field">
              <label htmlFor="ar-period-deploy">or start from a deployment</label>
              <select
                id="ar-period-deploy"
                value={matched ? String(matched.at) : ''}
                onChange={(e) => {
                  if (e.target.value) onChange({ ...period, from: Number(e.target.value), to: null });
                }}
              >
                <option value="">Choose…</option>
                {options.map((d) => <option key={`${d.kind}:${d.at}`} value={d.at}>{deploymentLabel(d)}</option>)}
              </select>
            </div>
          ) : null}
          <p className="ar-muted ar-period-note text-sm">
            <span><span aria-hidden="true" className="ar-up">✓ </span>Saved in this browser · stays after refresh</span>
            <button type="button" className="ar-link" onClick={() => onChange(DEFAULT_PERIOD)}>Reset to All</button>
          </p>
        </fieldset>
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
  const [linked, setLinked] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<keyof typeof OUTCOMES>('all');
  const [day, setDay] = useState('');
  const [market, setMarket] = useState('');
  const [period, setPeriodState] = useState<Period>(DEFAULT_PERIOD);
  const [showCancelled, setShowCancelled] = useState(false);
  const [layout, setLayout] = useState<'day' | 'flat'>('day');
  const [daily, setDaily] = useState<'calendar' | 'table'>('calendar');
  const [calMonth, setCalMonth] = useState<string | null>(null);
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
    if (params.has('key')) {
      setLinked(params.get('key'));
      setMobileView('detail');
    }
  }, []);
  // the period is remembered per account in this browser, so a refresh (or coming back tomorrow) keeps it
  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(periodKey(account));
    } catch {
      // storage blocked: the period just lasts for this visit
    }
    setPeriodState(parsePeriod(stored));
    setCalMonth(null);
  }, [account]);
  const setPeriod = useCallback(
    (p: Period) => {
      setPeriodState(p);
      setDay('');
      setCalMonth(null);
      try {
        window.localStorage.setItem(periodKey(account), JSON.stringify(p));
      } catch {
        // storage blocked or full: keep it for this visit
      }
    },
    [account],
  );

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
        // a link from the chart names the trade (?key=); otherwise the newest shown trade is opened
        const wanted = body.trades.find((t) => t.key === new URLSearchParams(window.location.search).get('key'));
        if (wanted?.status === 'cancelled') setShowCancelled(true);
        setSelected(wanted?.key ?? null);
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
  const options = useMemo(() => deployments(allTrades, account === 'live' ? live : null), [allTrades, account, live]);
  // every number on the page follows the period and the symbol filter
  const trades = useMemo(() => {
    const range = periodRange(period, Date.now());
    return allTrades.filter((t) => (!market || (t.market ?? 'NIFTY') === market) && inRange(t, range));
  }, [allTrades, market, period]);
  const done = useMemo(() => trades.filter((t) => t.status === 'closed'), [trades]);
  const total = useMemo(() => sumMoney(done.map(tradeMoney)), [done]);
  const stats = useMemo(
    () =>
      reviewStats(
        done.flatMap((t) => {
          const m = tradeMoney(t);
          return m ? [{ key: t.key, day: t.day, at: tradeTimeMs(t), net: m.net }] : [];
        }),
      ),
    [done],
  );
  const curveLabels = useMemo(() => new Map(done.map((t) => [t.key, `${t.market ?? 'NIFTY'} ${t.dir}`])), [done]);
  const groups = useMemo(() => {
    const m = new Map<string, BookedTrade[]>();
    for (const t of [...trades].sort((a, b) => rowTime(b) - rowTime(a))) m.set(t.day, [...(m.get(t.day) ?? []), t]);
    return [...m.entries()].sort(([a], [b]) => b.localeCompare(a));
  }, [trades]);
  // cancelled orders never traded: they stay out of the log unless asked for
  const matches = (t: BookedTrade) => (outcome === 'all' ? showCancelled || t.status !== 'cancelled' : t.status === outcome || t.outcome === outcome);
  const shownGroups = groups.map(([d, items]) => [d, items.filter(matches)] as const).filter(([d, items]) => items.length && (!day || day === d));
  const shownTrades = shownGroups.flatMap(([, items]) => items);
  const cancelledCount = trades.filter((t) => t.status === 'cancelled' && (!day || t.day === day)).length;
  const trade = shownTrades.find((t) => t.key === selected) ?? shownTrades.find((t) => t.status !== 'cancelled') ?? shownTrades[0];
  const at = trade ? shownTrades.indexOf(trade) : -1;
  const cur = currencyOf(trades);
  const activeFilters = Number(!!market) + Number(!!day) + Number(outcome !== 'all');
  const linkedHidden = linked != null && allTrades.some((t) => t.key === linked) && !shownTrades.some((t) => t.key === linked);
  const month = calMonth ?? ([...stats.days.keys()].sort().pop() ?? istDay(Date.now())).slice(0, 7);
  const closedN = stats.curve.length;
  const grossWins = done.filter((t) => (t.pnl ?? 0) > 0).length;
  const tradingShare = total.gross < 0 && total.net < 0 ? Math.round((total.gross / total.net) * 100) : null;

  // keep the open trade's row in view inside the scrolling log (wide screens only: the log is its own scroller there)
  const tradeKey = trade?.key;
  useEffect(() => {
    if (!tradeKey || !window.matchMedia('(min-width: 1280px)').matches) return;
    const row = list.current?.querySelector<HTMLElement>('tr[data-on]');
    const box = list.current;
    if (!row || !box) return;
    const r = row.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    if (r.top < b.top + 40 || r.bottom > b.bottom) box.scrollTop += r.top - b.top - b.height / 2;
  }, [tradeKey, layout]);

  function resetFilters() {
    setMarket('');
    setDay('');
    setOutcome('all');
    setMobileView('list');
  }

  function openTrade(key: string, focus = true) {
    // a trade picked from the curve may be filtered out of the log: lift the log's filters to show it
    if (!shownTrades.some((t) => t.key === key)) {
      setDay('');
      setOutcome('all');
    }
    setSelected(key);
    setMobileView('detail');
    if (focus) requestAnimationFrame(() => detail.current?.focus());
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
                  <strong className="ar-preset">{live.name}</strong>
                  <span> since {stamp(live.appliedAt)}</span>
                </>
              ) : (
                <strong>the chart&apos;s own settings</strong>
              )}
            </p>
          ) : null}
        </div>
        <div className="ar-header-controls">
          {res && allTrades.length > 0 ? <PeriodButtons period={period} onChange={setPeriod} options={options} /> : null}
          <div className="ar-inline-field">
            <label htmlFor="ar-account">Account</label>
            <select
              id="ar-account"
              value={account}
              onChange={(e) => {
                setAccount(e.target.value);
                setLinked(null);
                resetFilters();
              }}
            >
              {[...new Set([...accounts, account])].map((a) => <option key={a} value={a}>{accountLabel(a)}</option>)}
            </select>
          </div>
        </div>
      </header>
      {account === 'live' ? <ArLivePanel /> : null}
      {res && allTrades.length > 0 && period.mode === 'custom' ? <CustomPeriod period={period} onChange={setPeriod} options={options} /> : null}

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
          {linkedHidden ? (
            <div className="ar-panel flex flex-wrap items-center gap-3 p-4 text-sm">
              <p>The trade you followed a link to is outside the period or filters shown.</p>
              <button
                type="button"
                className="ar-control"
                onClick={() => {
                  resetFilters();
                  setShowCancelled(true);
                  setPeriod(DEFAULT_PERIOD);
                  setSelected(linked);
                  setMobileView('detail');
                }}
              >
                Show it
              </button>
            </div>
          ) : null}

          <section aria-labelledby="ar-overview" className="space-y-3">
            <h2 id="ar-overview" className="ar-eyebrow">
              Overview <span className="ar-eyebrow-sub">{periodText(period)}{market ? ` · ${market}` : ''}</span>
            </h2>
            {closedN === 0 ? (
              <div className="ar-panel p-5">
                <h3 className="font-semibold">No closed trades in this period</h3>
                <p className="ar-muted mt-1 text-sm">{trades.length ? 'The orders in it are still open or were cancelled.' : 'Pick a longer period, or an earlier start, to see results.'}</p>
              </div>
            ) : (
              <>
                <div className="ar-overview">
                  <div className="ar-panel ar-keys">
                    <dl className="ar-key-list">
                      <div>
                        <dt className="ar-muted text-xs">Net P&amp;L</dt>
                        <dd className={`ar-num text-2xl font-bold ${pnlClass(total.net)}`}><NetButton s={total} cur={cur} title={`${periodText(period)}${market ? ` · ${market}` : ''}`} /></dd>
                        <dd className="ar-muted text-xs">
                          {closedN} closed trade{closedN === 1 ? '' : 's'}{stats.expectancy != null ? ` · ${signedMoney(Math.round(stats.expectancy), cur)} a trade` : ''}
                        </dd>
                      </div>
                      <div>
                        <dt className="ar-muted text-xs">{tradingShare != null ? 'Where the loss came from' : 'Before and after charges'}</dt>
                        {tradingShare != null ? (
                          <dd
                            className="ar-split"
                            role="img"
                            aria-label={`Trading lost ${money(total.gross, cur)}, ${tradingShare} percent of the loss. Charges and taxes cost ${money(total.charges, cur)}, ${100 - tradingShare} percent.`}
                          >
                            <span className="ar-split-trading" style={{ flexGrow: -total.gross }} />
                            <span className="ar-split-charges" style={{ flexGrow: total.charges }} />
                          </dd>
                        ) : null}
                        <dd className="ar-split-line">
                          <span>{tradingShare != null ? <span className="ar-swatch ar-split-trading" aria-hidden="true" /> : null}Trading (gross)</span>
                          <span className={`ar-num ${pnlClass(total.gross)}`}>{signedMoney(total.gross, cur)}{tradingShare != null ? ` · ${tradingShare}%` : ''}</span>
                        </dd>
                        <dd className="ar-split-line">
                          <span>{tradingShare != null ? <span className="ar-swatch ar-split-charges" aria-hidden="true" /> : null}Charges and taxes</span>
                          <span className="ar-num">−{money(total.charges, cur)}{tradingShare != null ? ` · ${100 - tradingShare}%` : ''}</span>
                        </dd>
                      </div>
                      <div>
                        <dt className="ar-muted text-xs">Max drawdown</dt>
                        <dd className={`ar-num text-xl font-bold ${stats.maxDrawdown < 0 ? 'ar-down' : ''}`}>{stats.maxDrawdown < 0 ? signedMoney(stats.maxDrawdown, cur) : `${cur ?? '₹'}0`}</dd>
                        <dd className="ar-muted text-xs">largest fall from a peak</dd>
                      </div>
                    </dl>
                    <div className="ar-keys-chart">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="font-semibold">Equity curve</h3>
                          <p className="ar-muted text-xs">Running net P&amp;L after each closed trade · select a dot to open it</p>
                        </div>
                        <p className="ar-muted flex items-center gap-3 text-xs">
                          <span><span className="ar-legend-win" aria-hidden="true" />winning trade</span>
                          <span><span className="ar-legend-loss" aria-hidden="true" />losing trade</span>
                        </p>
                      </div>
                      <EquityCurve stats={stats} cur={cur} labels={curveLabels} selected={trade?.key ?? null} onSelect={(key) => openTrade(key, false)} />
                    </div>
                  </div>
                  <div className="ar-panel ar-daily">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-semibold">Daily P&amp;L</h3>
                      <div role="group" aria-label="Daily P&L view" className="ar-segment">
                        <button type="button" className="ar-control" aria-pressed={daily === 'calendar'} onClick={() => setDaily('calendar')}>Calendar</button>
                        <button type="button" className="ar-control" aria-pressed={daily === 'table'} onClick={() => setDaily('table')}>Table</button>
                      </div>
                    </div>
                    {daily === 'calendar' ? (
                      <PnlCalendar month={month} onMonth={setCalMonth} days={stats.days} cur={cur} day={day} onDay={(d) => { setDay(d); setMobileView('list'); }} />
                    ) : (
                      <DailyTable groups={groups} total={total} closed={done} />
                    )}
                  </div>
                </div>
                <div className="ar-tiles">
                  <Tile label="Win rate after charges" value={`${Math.round((stats.wins / closedN) * 100)}%`} sub={`${stats.wins} won · ${stats.losses} lost · ${Math.round((grossWins / closedN) * 100)}% before charges`} share={stats.wins / closedN} />
                  <Tile label="Green days" value={`${Math.round((stats.greenDays / stats.days.size) * 100)}%`} sub={`${stats.greenDays} green day${stats.greenDays === 1 ? '' : 's'} of ${stats.days.size}`} share={stats.greenDays / stats.days.size} />
                  <Tile label="Profit factor" value={stats.profitFactor != null ? stats.profitFactor.toFixed(2) : '—'} sub={`${cur ?? '₹'} won ÷ ${cur ?? '₹'} lost · below 1.00 loses money`} />
                  <Tile
                    label="Avg win / avg loss"
                    value={<><span className="ar-up">{stats.avgWin != null ? signedMoney(Math.round(stats.avgWin), cur) : '—'}</span><span className="ar-muted"> / </span><span className="ar-down">{stats.avgLoss != null ? signedMoney(Math.round(stats.avgLoss), cur) : '—'}</span></>}
                    sub="typical winner against typical loser"
                  />
                </div>
              </>
            )}
          </section>

          <section aria-labelledby="ar-trades" className="space-y-3">
            <h2 id="ar-trades" className="ar-eyebrow">Trades</h2>
            <div className="ar-workspace">
              <aside ref={list} aria-label="Trade log" className={`ar-log ar-panel ${mobileView === 'detail' && trade ? 'hidden xl:block' : ''}`}>
                <div className="ar-log-head">
                  <div>
                    <h3 className="font-semibold">Trade log</h3>
                    <p className="ar-muted text-xs">
                      <span role="status">{shownTrades.length} shown</span> · {done.length} closed in this period · times in IST
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <div role="group" aria-label="Log layout" className="ar-segment">
                      <button type="button" className="ar-control" aria-pressed={layout === 'day'} onClick={() => setLayout('day')}>Day wise</button>
                      <button type="button" className="ar-control" aria-pressed={layout === 'flat'} onClick={() => setLayout('flat')}>Flat list</button>
                    </div>
                    <button type="button" className="ar-control" disabled={!shownTrades.length} onClick={() => exportCsv(shownTrades, account)}>Export CSV</button>
                  </div>
                </div>
                <fieldset className="ar-filters">
                  <legend className="sr-only">Filter the trade log</legend>
                  <select aria-label="Symbol" ref={symbolField} value={market} onChange={(e) => { setMarket(e.target.value); setDay(''); setMobileView('list'); }}>
                    <option value="">All symbols</option>
                    {markets.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                  <select aria-label="Session" value={day} onChange={(e) => { setDay(e.target.value); setMobileView('list'); }}>
                    <option value="">All sessions</option>
                    {groups.map(([d]) => <option key={d} value={d}>{dateLabel(d)}</option>)}
                  </select>
                  <select aria-label="Outcome" value={outcome} onChange={(e) => { setOutcome(e.target.value as keyof typeof OUTCOMES); setMobileView('list'); }}>
                    {Object.entries(OUTCOMES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                  {activeFilters > 0 ? (
                    <button type="button" className="ar-link" onClick={() => { resetFilters(); symbolField.current?.focus(); }}>Clear filters</button>
                  ) : null}
                </fieldset>

                {!trade ? (
                  <div className="px-3 py-5">
                    <h4 className="font-semibold">No trades match</h4>
                    <p className="ar-muted mt-1 text-sm">Change the period or the filters to see more trades.</p>
                  </div>
                ) : layout === 'flat' ? (
                  <LogTable items={shownTrades} selected={trade.key} onSelect={openTrade} dated caption="Trades, newest first" />
                ) : (
                  shownGroups.map(([d, items]) => {
                    const sum = sumMoney(items.map(tradeMoney));
                    return (
                      <section key={d} aria-label={dateLabel(d)}>
                        <div className="ar-day-head">
                          <h4>{dateLabel(d)}</h4>
                          <p className="ar-muted text-xs">
                            {items.length} trade{items.length === 1 ? '' : 's'}
                            {sum.trades ? <> · <span className={`ar-num font-bold ${pnlClass(sum.net)}`}>{signedMoney(sum.net, currencyOf(items))}</span></> : null}
                          </p>
                        </div>
                        <LogTable items={items} selected={trade.key} onSelect={openTrade} caption={`Trades on ${dateLabel(d)}`} />
                      </section>
                    );
                  })
                )}

                <div className="ar-log-foot">
                  {outcome === 'all' && cancelledCount > 0 ? (
                    <button type="button" className="ar-link" aria-pressed={showCancelled} onClick={() => setShowCancelled((v) => !v)}>
                      {showCancelled ? 'Hide' : 'Show'} {cancelledCount} cancelled order{cancelledCount === 1 ? '' : 's'}
                    </button>
                  ) : null}
                  <p className="ar-muted text-xs">R = the result as a multiple of the amount risked. −1.00R is a full stop-out; +2.00R made twice the risk.</p>
                </div>
              </aside>

              {trade ? (
                <section ref={detail} tabIndex={-1} aria-labelledby="ar-detail-title" className={`ar-detail ${mobileView === 'list' ? 'hidden xl:block' : ''}`}>
                  <div className="mb-3 xl:hidden">
                    <button type="button" className="ar-control" onClick={() => {
                      setMobileView('list');
                      requestAnimationFrame(() => list.current?.querySelector<HTMLElement>('[aria-current="true"]')?.focus());
                    }}>
                      ← Back to trades
                    </button>
                  </div>
                  <TradeDetail
                    key={`${account}:${trade.key}`}
                    t={trade}
                    account={account}
                    index={shownTrades.length - at}
                    count={shownTrades.length}
                    onPrev={at < shownTrades.length - 1 ? () => openTrade(shownTrades[at + 1]!.key, false) : undefined}
                    onNext={at > 0 ? () => openTrade(shownTrades[at - 1]!.key, false) : undefined}
                  />
                </section>
              ) : null}
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
