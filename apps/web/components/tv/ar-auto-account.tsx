'use client';

import { useState, type ReactNode } from 'react';
import type { BookedTrade } from '../../ar-trader/core';
import { type ArAutoResponse, istClock } from '../../lib/tv/ar-auto';
import { STEPS } from '../../lib/tv/ar-strategy';
import { tradeLevel } from '../../lib/tv/ar-location';
import type { BookedFocus, TradeFocus } from '../../lib/tv/trade-focus';
import { tradeChartSymbol } from '../../lib/tv/trade-contract';
import { tradeMoney } from '../../lib/tv/ar-money';

const GREEN = '#089981';
const RED = '#f23645';
const PURPLE = '#9c27b0';

const money = (n: number, d = 2) => n.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
const signed = (n: number) => `${n >= 0 ? '+' : '−'}${money(Math.abs(n))}`;
const tone = (n: number) => (n > 0 ? GREEN : n < 0 ? RED : '#b2b5be');
const px = (n: number | null | undefined) => (n == null ? '—' : n.toFixed(2));
const when = (unixS: number | null) => {
  if (unixS == null) return '—';
  const d = new Date((unixS + 19_800) * 1000).toISOString();
  return `${d.slice(5, 10)} ${d.slice(11, 16)}`;
};

type Tab = 'positions' | 'orders' | 'history' | 'account';

/** What the charts need to show a booked AR trade. */
export function focusOf(t: BookedTrade): TradeFocus {
  return {
    symbol: tradeChartSymbol(t.symbol, t.contract),
    t: t.confirmTime,
    entryTime: t.entryTime,
    exitTime: t.exitTime,
    entry: t.entry ?? t.limit,
    exit: t.exit,
    dir: t.dir,
    pnl: t.pnl,
    gammaAsOf: t.gamma?.asOf ?? null,
    gammaFresh: t.gamma?.fresh,
    gammaScope: t.gamma?.scope,
    label: `AR ${t.dir} ${t.market} · ${when(t.entryTime ?? t.confirmTime)}${t.status === 'cancelled' ? ' (cancelled)' : ''}`,
    stop: t.stop,
    target: t.target,
    level: tradeLevel(t),
    booked: bookedFocus(t),
  };
}

function bookedFocus(t: BookedTrade): BookedFocus {
  const m = tradeMoney(t);
  return {
    key: t.key,
    account: t.account,
    market: t.market,
    day: t.day,
    status: t.status,
    outcome: t.outcome,
    cancelReason: t.cancelReason,
    confirmTime: t.confirmTime,
    entryRule: t.entryRule,
    limit: t.limit,
    stopNow: t.stopNow,
    stopMoves: t.stopMoves,
    lots: t.lots,
    qty: t.qty,
    points: t.points,
    r: t.r,
    currency: t.currency,
    money: m ? { invested: m.invested, gross: m.gross, charges: m.charges.total, net: m.net, netPct: m.netPct } : undefined,
    flow: t.flow ? { source: t.flow.source, volRatio: t.flow.volRatio, flipShare: t.flow.flipShare } : null,
    gamma: t.gamma ? { regime: t.gamma.regime, flip: t.gamma.flip ?? null, level: t.gamma.level ?? null, at: t.gamma.at ?? null } : null,
    warnings: t.warnings,
  };
}

/**
 * The "AR auto" paper account in the Paper Trading panel: read-only, kept by the AR auto trader process (ar-trader/)
 * in Mongo, separate from the manual paper accounts in this browser. Every trade is tagged AR.
 */
export function ArAutoAccount({
  r,
  price,
  switcher,
  onClose,
  onShowTrade,
  panel,
}: {
  r: ArAutoResponse | null;
  /** The chart's last price when it shows the traded contract (fresher than the heartbeat's). */
  price: number | null;
  switcher: ReactNode;
  onClose: () => void;
  /** A row was clicked: every open chart shows that trade (its symbol, entry, gamma then). */
  onShowTrade?: (f: TradeFocus) => void;
  /** The trading panel's resizable height and its drag handle (shared with the manual account). */
  panel?: { height: number; handle: ReactNode };
}) {
  const [tab, setTab] = useState<Tab>('positions');
  const [open, setOpen] = useState<string | null>(null);
  const trades = r?.trades ?? [];
  const pos = trades.filter((t) => t.status === 'open');
  const orders = trades.filter((t) => t.status === 'working');
  const history = [...trades.filter((t) => t.status === 'closed' || t.status === 'cancelled')].reverse();
  const view = r?.view;
  const last = price ?? r?.heartbeat?.lastPrice ?? null;
  // the account books several futures; the last price known here is this chart's future's only
  const here = (t: BookedTrade) => (t.market ?? 'NIFTY') === (r?.market ?? 'NIFTY');
  const lastOf = (t: BookedTrade) => (here(t) ? last : null);
  const upl = (t: BookedTrade) => {
    const l = lastOf(t);
    return t.entry != null && l != null ? (l - t.entry) * (t.dir === 'long' ? 1 : -1) * t.qty : 0;
  };
  const openPnl = pos.reduce((a, t) => a + upl(t), 0);
  const closed = trades.filter((t) => t.status === 'closed');
  const wins = closed.filter((t) => (t.pnl ?? 0) > 0).length;
  const pts = closed.reduce((a, t) => a + (t.points ?? 0), 0);
  const tabBtn = (t: Tab, label: string, n?: number) => (
    <button
      type="button"
      onClick={() => setTab(t)}
      className={`px-3 py-2 text-[13px] font-medium ${tab === t ? 'border-b-2 border-[#2962ff] text-white' : 'text-[#b2b5be] hover:text-white'}`}
    >
      {label}
      {n ? <span className="ml-1 text-[#787b86]">{n}</span> : null}
    </button>
  );
  const cell = (label: string, value: string, color?: string) => (
    <div className="flex flex-col px-3">
      <span className="text-[10px] uppercase tracking-wide text-[#787b86]">{label}</span>
      <span className="text-[13px] font-semibold tabular-nums" style={{ color: color ?? '#d1d4dc' }}>
        {value}
      </span>
    </div>
  );
  const tag = <span className="mr-1.5 rounded px-1 text-[10px] font-bold text-white" style={{ background: PURPLE }}>AR</span>;
  const th = 'px-3 py-1.5 text-left font-medium';
  const td = 'px-3 py-1.5 tabular-nums';
  const dirCell = (t: BookedTrade) => (
    <td className={td}>
      {tag}
      <span className="text-[#d1d4dc]">{t.market ?? 'NIFTY'}</span>{' '}
      <span style={{ color: t.dir === 'long' ? GREEN : RED }}>{t.dir === 'long' ? 'Long' : 'Short'}</span> {t.qty}
    </td>
  );
  const detail = (t: BookedTrade) =>
    open === t.key ? (
      <tr key={`${t.key}-d`} className="bg-[#1e222d] text-[12px] text-[#b2b5be]">
        <td colSpan={9} className="px-3 py-2">
          <div className="mb-1 text-[11px] font-semibold uppercase text-[#787b86]">Checklist at confirmation ({when(t.confirmTime)} candle)</div>
          {t.checklist
            ? STEPS.map((s) => (
                <div key={s.key}>
                  <span className="text-[#787b86]">{s.label}:</span> {t.checklist![s.key].state} · {t.checklist![s.key].text}
                </div>
              ))
            : '—'}
          {t.warnings.length ? <div className="mt-1 text-[#ff9800]">warnings: {t.warnings.join('; ')}</div> : null}
          <div className="mt-1 text-[11px] font-semibold uppercase text-[#787b86]">Events (IST)</div>
          {t.events.map((e, k) => (
            <div key={k}>
              {istClock(e.at)} · {e.text}
            </div>
          ))}
          <div className="mt-1 text-[#787b86]">
            Settings: flow {t.settings.flowRule}, range {t.settings.range}, entry {t.settings.entry}, min R:R {t.settings.minRR}, breakeven {t.settings.breakeven}{' '}
            {t.settings.breakevenUnit}, trail {t.settings.trail}, window {Math.floor(t.settings.windowStart / 60)}:{String(t.settings.windowStart % 60).padStart(2, '0')}–
            {Math.floor(t.settings.windowEnd / 60)}:{String(t.settings.windowEnd % 60).padStart(2, '0')}
            {t.flow ? ` · footprint ${t.flow.source}` : ''}
          </div>
        </td>
      </tr>
    ) : null;
  const row = (t: BookedTrade, cells: ReactNode) => [
    <tr
      key={t.key}
      onClick={() => {
        setOpen(open === t.key ? null : t.key);
        onShowTrade?.(focusOf(t));
      }}
      title="Show this trade on every open chart, with the gamma levels known at its entry"
      className="cursor-pointer border-b border-[#2a2e39] text-[#d1d4dc] hover:bg-[#1e222d]"
    >
      {cells}
    </tr>,
    detail(t),
  ];
  const hb = r?.heartbeat;
  const badge = !r?.available ? 'unavailable' : r.account === 'replay' ? 'AR auto · REPLAY' : 'AR auto';

  return (
    <div className="relative flex shrink-0 flex-col border-t border-[#2a2e39] bg-[#131722]" style={{ height: panel?.height ?? 240 }} data-tv-ui>
      {panel?.handle}
      <div className="scrollbar-none flex shrink-0 items-center overflow-x-auto border-b border-[#2a2e39] [&>*]:shrink-0">
        {switcher}
        {tabBtn('positions', 'Positions', pos.length)}
        {tabBtn('orders', 'Orders', orders.length)}
        {tabBtn('history', 'History', history.length)}
        {tabBtn('account', 'Account')}
        <div className="flex-1" />
        <a href="/ar-auto" target="_blank" rel="noreferrer" className="mr-2 text-[12px] text-[#2962ff] hover:underline" title="Every AR trade with its recorded footprint chart and gamma levels">
          All trades ↗
        </a>
        <span className="mr-2 rounded px-2 py-0.5 text-[11px] font-semibold uppercase text-white" style={{ background: PURPLE }}>
          {badge} · INR
        </span>
        {view ? (
          <>
            {cell('Account balance', `${money(view.cash)} INR`)}
            {cell('Equity', `${money(view.cash + openPnl)} INR`)}
            {cell('Open P&L', signed(openPnl), tone(openPnl))}
            {cell('Realized', signed(view.realized), tone(view.realized))}
          </>
        ) : null}
        <button type="button" aria-label="Close panel" onClick={onClose} className="px-3 text-[16px] text-[#b2b5be] hover:text-white">
          ×
        </button>
      </div>
      {!r?.available ? <div className="bg-[#2a1215] px-3 py-1 text-[12px] text-[#f23645]">{r?.error ?? 'loading…'}</div> : null}
      <div className="min-h-0 flex-1 tv-scroll overflow-auto text-[13px]">
        {tab === 'positions' ? (
          pos.length ? (
            <table className="w-full">
              <thead className="sticky top-0 bg-[#131722] text-[12px] text-[#787b86]">
                <tr>
                  <th className={th}>Symbol</th>
                  <th className={th}>Side</th>
                  <th className={th}>Entry</th>
                  <th className={th}>Stop now</th>
                  <th className={th}>Target</th>
                  <th className={th}>Since</th>
                  <th className={th}>Last</th>
                  <th className={th}>Open P&L ₹</th>
                </tr>
              </thead>
              <tbody>
                {pos.flatMap((t) =>
                  row(
                    t,
                    <>
                      <td className={td}>{t.symbol}</td>
                      {dirCell(t)}
                      <td className={td}>{px(t.entry)}</td>
                      <td className={td}>
                        {px(t.stopNow)}
                        {t.stopMoves.length ? <span className="ml-1 text-[#787b86]">({t.stopMoves.at(-1)!.why})</span> : null}
                      </td>
                      <td className={td}>{px(t.target)}</td>
                      <td className={td}>{when(t.entryTime)}</td>
                      <td className={td}>{px(lastOf(t))}</td>
                      <td className={td} style={{ color: tone(upl(t)) }}>
                        {signed(upl(t))}
                      </td>
                    </>,
                  ),
                )}
              </tbody>
            </table>
          ) : (
            <div className="p-4 text-[#787b86]">No open AR position. {r?.heartbeat ? '' : 'The AR auto trader has not run yet.'}</div>
          )
        ) : null}
        {tab === 'orders' ? (
          orders.length ? (
            <table className="w-full">
              <thead className="sticky top-0 bg-[#131722] text-[12px] text-[#787b86]">
                <tr>
                  <th className={th}>Side</th>
                  <th className={th}>Type</th>
                  <th className={th}>Price</th>
                  <th className={th}>Stop</th>
                  <th className={th}>Target</th>
                  <th className={th}>Confirmed</th>
                  <th className={th}>Cancels after</th>
                </tr>
              </thead>
              <tbody>
                {orders.flatMap((t) =>
                  row(
                    t,
                    <>
                      {dirCell(t)}
                      <td className={td}>limit ({t.entryRule})</td>
                      <td className={td}>{px(t.limit)}</td>
                      <td className={td}>{px(t.stop)}</td>
                      <td className={td}>{px(t.target)}</td>
                      <td className={td}>{when(t.confirmTime)}</td>
                      <td className={td}>{t.orderUntil ? `the ${when(t.orderUntil).slice(6)} candle` : '—'}</td>
                    </>,
                  ),
                )}
              </tbody>
            </table>
          ) : (
            <div className="p-4 text-[#787b86]">No working AR order.</div>
          )
        ) : null}
        {tab === 'history' ? (
          history.length ? (
            <table className="w-full">
              <thead className="sticky top-0 bg-[#131722] text-[12px] text-[#787b86]">
                <tr>
                  <th className={th}>Side</th>
                  <th className={th}>Entry</th>
                  <th className={th}>Exit</th>
                  <th className={th}>Outcome</th>
                  <th className={th}>Points</th>
                  <th className={th}>R</th>
                  <th className={th}>P&L ₹ (gross)</th>
                  <th className={th}>Opened</th>
                  <th className={th}>Closed</th>
                </tr>
              </thead>
              <tbody>
                {history.flatMap((t) =>
                  row(
                    t,
                    <>
                      {dirCell(t)}
                      <td className={td}>{t.status === 'cancelled' ? `order ${px(t.limit)}` : px(t.entry)}</td>
                      <td className={td}>{px(t.exit)}</td>
                      <td className={td}>{t.status === 'cancelled' ? `cancelled: ${t.cancelReason ?? ''}` : t.outcome}</td>
                      <td className={td} style={{ color: tone(t.points ?? 0) }}>
                        {t.points == null ? '—' : signed(t.points)}
                      </td>
                      <td className={td}>{t.r == null ? '—' : `${t.r >= 0 ? '+' : ''}${t.r.toFixed(2)}`}</td>
                      <td className={td} style={{ color: tone(t.pnl ?? 0) }}>
                        {t.pnl == null ? '—' : signed(t.pnl)}
                      </td>
                      <td className={td}>{when(t.entryTime ?? t.confirmTime)}</td>
                      <td className={td}>{when(t.exitTime)}</td>
                    </>,
                  ),
                )}
              </tbody>
            </table>
          ) : (
            <div className="p-4 text-[#787b86]">No closed AR trades yet.</div>
          )
        ) : null}
        {tab === 'account' ? (
          <div className="grid grid-cols-2 gap-x-6 gap-y-1 p-3 text-[12px] text-[#b2b5be] md:grid-cols-3">
            <div>Starting capital: ₹{money(r?.control.initial ?? 0, 0)}</div>
            <div>Size: {r?.control.lots ?? 1} lot{(r?.control.lots ?? 1) > 1 ? 's' : ''} per trade</div>
            <div>Auto trading: {r?.control.enabled ? 'on' : 'off'} (AR model panel)</div>
            <div>Closed trades: {closed.length} · wins {wins}</div>
            <div>Net points: {signed(pts)}</div>
            <div>Realized ₹: {signed(view?.realized ?? 0)}</div>
            <div className="col-span-full mt-1 text-[#787b86]">
              Gross P&L: brokerage, STT and exchange charges are not deducted. Filled by the AR strategy&apos;s own rules on the 5-minute candles
              (pull-back limit, stop at the stop or the candle&apos;s open when it gaps through, target never on the fill candle), acted on as
              trades arrive. Futures traded: {r?.markets.length ? r.markets.join(', ') : '—'} (1 lot each); this chart: {hb?.contract ? `${hb.contract.symbol} (lot ${hb.contract.lotSize})` : '—'}.
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
