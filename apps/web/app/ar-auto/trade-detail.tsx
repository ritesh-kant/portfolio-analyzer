'use client';

import { type ReactNode, useEffect, useState } from 'react';
import type { BookedTrade } from '../../ar-trader/core';
import { ArTradeChart } from '../../components/ar-trade-chart';
import { button, tone } from '../../components/ar/ui';
import { focusOf } from '../../components/tv/ar-auto-account';
import { SOURCE_NAMES } from '../../components/tv/location-funnel';
import { TurnTags } from '../../components/tv/location-tag';
import { type ArTradeChartResponse, istClock } from '../../lib/tv/ar-auto';
import { tradeLocation } from '../../lib/tv/ar-location';
import { type TradeMoney, tradeMoney } from '../../lib/tv/ar-money';
import { STEPS } from '../../lib/tv/ar-strategy';
import type { TradeFocus } from '../../lib/tv/trade-focus';
import { cash, clockOf, lasted, levelOf, outcomeOf, presetName, px, sideOf, whenOf } from './trade-text';

const hhmm = (t: number) => new Date((t + 19_800) * 1000).toISOString().slice(11, 16);
const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

const STATE = {
  pass: ['✓', 'text-[#26a69a]'],
  warn: ['!', 'text-[#f5a623]'],
  fail: ['✗', 'text-[#f7525f]'],
  wait: ['…', 'text-[#9598a1]'],
} as const;

/** A trade's recorded chart, and the full trade that comes with it (the list carries trades without their bulky detail). */
export function useTradeChart({ key, account, updatedAt }: BookedTrade) {
  const [chart, setChart] = useState<{ key: string; data?: ArTradeChartResponse; error?: string } | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    fetch(`/api/chart/ar-auto/trade-chart?account=${encodeURIComponent(account)}&key=${encodeURIComponent(key)}`, { signal: ctl.signal, cache: 'no-store' })
      .then(async (r) => {
        const body = (await r.json()) as ArTradeChartResponse & { error?: string };
        setChart(r.ok ? { key, data: body } : { key, error: body.error ?? `HTTP ${r.status}` });
      })
      .catch((e: unknown) => {
        if (!ctl.signal.aborted) setChart({ key, error: e instanceof Error ? e.message : String(e) });
      });
    return () => ctl.abort();
    // an open trade changes as it runs: read it again when it does
  }, [key, account, updatedAt]);
  const shown = chart?.key === key ? chart : null;
  return { full: shown?.data?.trade, data: shown?.data, error: shown?.error };
}

export function TradeChart({ data, error }: { data?: ArTradeChartResponse; error?: string }) {
  if (data) return <ArTradeChart data={data} />;
  return (
    <p role={error ? 'alert' : 'status'} className={`grid min-h-[260px] place-items-center rounded-lg bg-[#131722] p-4 text-[13px] ${error ? 'text-[#f7a1a8]' : 'text-[#9598a1]'}`}>
      {error ? `The recorded chart could not be opened: ${error}` : 'Loading the recorded chart…'}
    </p>
  );
}

/** The rest of a trade, folded away. */
export function TradeFolds({ t, loading }: { t: BookedTrade; loading: boolean }) {
  const money = tradeMoney(t);
  return (
    <div>
      <Fold title="Why it was taken"><Why t={t} loading={loading} /></Fold>
      {money && <Fold title="Costs"><Costs m={money} t={t} /></Fold>}
      <Fold title="Log and settings"><LogAndSettings t={t} loading={loading} /></Fold>
    </div>
  );
}

export function Facts({ facts }: { facts: [string, string][] }) {
  return (
    <dl className="flex flex-wrap gap-x-8 gap-y-3">
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt className="text-[12px] text-[#9598a1]">{label}</dt>
          <dd className="text-[14px] font-semibold tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const ENDED: Record<string, string> = { target: 'hit its target', stop: 'hit its stop', breakeven: 'closed at breakeven', trail: 'closed by the trailing stop', time: 'closed at the end of the day' };

/** One trade that is over: its result, its recorded chart, its prices, and the rest folded away. */
export function TradeDetail({ trade: listed, onOpen }: { trade: BookedTrade; onOpen: (focus: TradeFocus) => void }) {
  const { full, data, error } = useTradeChart(listed);
  const t = full ?? listed;
  const money = tradeMoney(t);
  const ended = t.status === 'closed' ? (ENDED[t.outcome ?? ''] ?? 'closed') : outcomeOf(t).toLowerCase();
  const facts: [string, string][] = [
    [t.entry == null ? 'Order price' : 'Entry', px(t.entry ?? t.limit)],
    ['Exit', px(t.exit)],
    ['Stop', px(t.stop)],
    ['Target', px(t.target)],
    ['Quantity', `${t.add ? '2 × ' : ''}${t.qty} (${t.add ? '2 × ' : ''}${t.lots} lot${t.lots === 1 ? '' : 's'})`],
    ...(t.add ? [['Added at', px(t.add.price)] as [string, string]] : []),
    ...(t.entryTime != null && t.exitTime != null ? [['In the trade', lasted((t.exitTime - t.entryTime) * 1000)] as [string, string]] : []),
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-72">
          <h3 className="text-[18px] font-bold text-white">
            {t.market} <span className="font-semibold text-[#f5a623]">{sideOf(t)}</span> <span className={`font-semibold ${money ? tone(money.net) : 'text-[#9598a1]'}`}>{ended}</span>
          </h3>
          <p className="text-[#9598a1]">{whenOf(t)}{t.exitTime != null ? ` to ${clockOf(t.exitTime)}` : ''}, by {presetName(t)}</p>
          <Location t={t} />
        </div>
        <div className="flex items-center gap-4">
          {money && <span className={`text-[22px] font-bold tabular-nums ${tone(money.net)}`}>{cash(money.net, t.currency)}</span>}
          <button type="button" onClick={() => onOpen(focusOf(t))} className={`${button} shrink-0`}>Open on chart</button>
        </div>
      </div>
      <TradeChart data={data} error={error} />
      <Facts facts={facts} />
      {t.status === 'cancelled' && t.cancelReason && <p className="text-[#b2b5be]">Cancelled: {t.cancelReason.replace(/\.$/, '')}.</p>}
      <TradeFolds t={t} loading={!full && !error} />
    </div>
  );
}

/** The technique and the level a trade was taken at, with the strategy's own words behind it. */
export function Location({ t }: { t: BookedTrade }) {
  const at = tradeLocation(t);
  if (!at) return null;
  return <p className="text-[#9598a1]" title={at.where}>{SOURCE_NAMES[at.source]}: <span className="text-[#d1d4dc]">{levelOf(t)}</span> <TurnTags trade={t} /></p>;
}

function Fold({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="border-t border-[#2a2e39] text-[13px]">
      <summary className="cursor-pointer py-2.5 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#7ea4ff]">{title}</summary>
      <div className="pb-3">{children}</div>
    </details>
  );
}

const loadingText = <p className="text-[#9598a1]">Loading…</p>;

function Why({ t, loading }: { t: BookedTrade; loading: boolean }) {
  if (loading) return loadingText;
  if (!t.checklist) return <p className="text-[#9598a1]">Not recorded.</p>;
  return (
    <>
      <ul className="space-y-2">
        {STEPS.map(({ key, label }) => {
          const check = t.checklist![key];
          const [icon, color] = STATE[check.state];
          return (
            <li key={key} className="flex gap-2">
              <span className={`w-4 shrink-0 font-bold ${color}`} aria-hidden="true">{icon}</span>
              <span>
                <span className="font-semibold">{label}.</span> <span className="sr-only">{check.state}. </span>
                <span className="text-[#b2b5be]">{check.text}</span>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[12px] text-[#9598a1]">As it stood at {hhmm(t.confirmTime)}, when the setup was confirmed.</p>
    </>
  );
}

function Costs({ m, t }: { m: TradeMoney; t: BookedTrade }) {
  const c = m.charges;
  const exact = (v: number) => `${t.currency ?? '₹'}${v.toFixed(2)}`;
  const lines: [string, number][] = [
    ['Brokerage', c.commission],
    ['STT', c.stt],
    ['Exchange charges', c.exchange],
    ['SEBI fee', c.sebi],
    ['Stamp duty', c.stamp],
    ['GST', c.gst],
  ];
  const row = 'flex justify-between gap-3 py-0.5 tabular-nums';
  return (
    <dl className="max-w-[360px]">
      <div className={row}><dt>Before costs</dt><dd>{cash(m.gross, t.currency)}</dd></div>
      {lines.filter(([, v]) => v > 0).map(([label, v]) => <div key={label} className={`${row} text-[#9598a1]`}><dt>{label}</dt><dd>−{exact(v)}</dd></div>)}
      <div className={`${row} mt-1 border-t border-[#2a2e39] pt-1.5 font-semibold`}><dt>Net after costs</dt><dd className={tone(m.net)}>{cash(m.net, t.currency)}</dd></div>
    </dl>
  );
}

function LogAndSettings({ t, loading }: { t: BookedTrade; loading: boolean }) {
  if (loading) return loadingText;
  const s = t.settings;
  const settings: [string, string | number][] = [
    ['Quantity', `${t.add ? '2 × ' : ''}${t.qty} (${t.add ? '2 × ' : ''}${t.lots} lot${t.lots === 1 ? '' : 's'})`],
    ['Footprint', t.flow ? (t.flow.source === 'ticks' ? 'recorded ticks' : 'estimated') : '–'],
    ['Order flow', s.flowRule],
    ['Entry', s.entry],
    ['Minimum reward to risk', s.minRR],
    ['Breakeven', `${s.breakeven} ${s.breakevenUnit}`],
    ['Trail', s.trail],
    ['Trading hours', `${clock(s.windowStart)}–${clock(s.windowEnd)}`],
    ['Closed at', clock(s.flatAt)],
    ['Range', s.range],
    ['Gamma', s.gamma],
  ];
  return (
    <>
      <ol className="space-y-1.5">
        {t.events.map((e, i) => (
          <li key={i} className="flex gap-3">
            <span className="w-16 shrink-0 tabular-nums text-[#9598a1]">{istClock(e.at)}</span>
            <span className={e.kind === 'revised' || e.kind === 'vanished' ? 'text-[#f5a623]' : ''}>{e.text}</span>
          </li>
        ))}
      </ol>
      <dl className="mt-3 grid gap-x-6 sm:grid-cols-2">
        {settings.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3 border-b border-[#1f2430] py-1">
            <dt className="text-[#9598a1]">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
