'use client';

import type { BookedTrade } from '../../ar-trader/core';
import { button, plural, tone } from '../../components/ar/ui';
import { focusOf } from '../../components/tv/ar-auto-account';
import type { ArPrice } from '../../lib/tv/ar-auto';
import { type FutureWatch, trackOf } from '../../lib/tv/ar-live-view';
import { openMoney } from '../../lib/tv/ar-money';
import type { TradeFocus } from '../../lib/tv/trade-focus';
import { heading, muted, panel } from './styles';
import { Facts, Location, TradeChart, TradeFolds, useTradeChart } from './trade-detail';
import { type Running, cash, clockOf, lasted, presetName, priceTime, px, sideOf } from './trade-text';

/** The live part of /ar-auto: the trades that are open now, and what the other futures are waiting for. */

/** Every open trade with its result at the last price; one of them (the first, until another is picked) with its chart. */
export function OpenTrades({ trades, working, running, picked, now, onPick, onOpen }: {
  trades: BookedTrade[];
  /** Orders resting in the market, not filled yet. */
  working: BookedTrade[];
  running: Map<string, Running>;
  picked: string | null;
  now: number;
  onPick: (key: string) => void;
  onOpen: (f: TradeFocus) => void;
}) {
  const shown = trades.find((t) => t.key === picked) ?? trades[0];
  return (
    <section aria-label="Open now" className="mt-6">
      <div className="flex items-baseline gap-3">
        <h2 className={heading}>Open now</h2>
        {trades.length > 0 && <span className={muted}>{plural(trades.length, 'trade')}</span>}
      </div>
      <div className="mt-3 space-y-3">
        {trades.map((t) => <OpenTrade key={t.key} trade={t} running={running.get(t.key) ?? null} expanded={t === shown} now={now} onExpand={() => onPick(t.key)} onOpen={onOpen} />)}
        {working.map((t) => (
          <p key={t.key} className={`${panel} px-5 py-4`}>
            <span className="font-bold text-white">{t.market}</span> <span className="font-semibold text-[#f5a623]">{sideOf(t)}</span> order waiting at {px(t.limit)}
            <span className={muted}>, by {presetName(t)}</span>
          </p>
        ))}
        {!trades.length && !working.length && (
          <div className={`${panel} px-5 py-4`}>
            <p className="font-semibold">No open trades</p>
            <p className={muted}>New trades show here as soon as they fill, with their profit or loss.</p>
          </div>
        )}
      </div>
    </section>
  );
}

function OpenTrade({ trade: t, running, expanded, now, onExpand, onOpen }: { trade: BookedTrade; running: Running | null; expanded: boolean; now: number; onExpand: () => void; onOpen: (f: TradeFocus) => void }) {
  const track = running && t.entry != null ? trackOf({ entry: t.entry, stopNow: t.stopNow, target: t.target, dir: t.dir }, running.price.price) : null;
  return (
    <article aria-label={`${t.market} ${t.dir}`} className={`${panel} space-y-5 p-5`}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h3 className="text-[22px] font-bold leading-7 text-white">{t.market} <span className="font-semibold text-[#f5a623]">{sideOf(t)}</span></h3>
          <p className={muted}>{t.dir === 'long' ? 'Bought' : 'Sold'} {clockOf(t.entryTime ?? t.confirmTime)} by {presetName(t)}</p>
          <Location t={t} />
        </div>
        <div className="sm:text-right">
          <p className={`text-[28px] font-bold leading-9 tabular-nums ${running ? tone(running.money.net) : muted}`} title="What it would make if closed at the last price, after costs">{running ? cash(running.money.net, t.currency) : '–'}</p>
          <p className={muted}>{!running ? 'No price yet' : `${track?.text ?? 'after costs'}${running.price.live ? '' : `, price at ${priceTime(running.price)}`}`}</p>
        </div>
      </div>
      {track && <PriceTrack t={t} track={track} price={running!.price} />}
      {expanded ? <OpenBody t={t} now={now} onOpen={onOpen} /> : <button type="button" onClick={onExpand} className={button}>Show chart</button>}
    </article>
  );
}

/** Stop on the left, target on the right, the price between them. */
function PriceTrack({ t, track, price }: { t: BookedTrade; track: NonNullable<ReturnType<typeof trackOf>>; price: ArPrice }) {
  const at = (p: number) => openMoney(t, p)?.net ?? 0;
  const { entryPct, nowPct, winning } = track;
  const color = winning ? '#26a69a' : '#f7525f';
  // the label stays inside the panel when price is near an end
  const nowAt = Math.min(94, Math.max(6, nowPct));
  // under the bar the entry shares its line with the two ends
  const entryAt = Math.min(72, Math.max(28, entryPct));
  return (
    <div className="tabular-nums">
      <div className="relative h-7"><span className="absolute -translate-x-1/2 whitespace-nowrap font-bold text-white" style={{ left: `${nowAt}%` }}>{price.live ? 'Now' : priceTime(price)} {px(price.price)}</span></div>
      <div role="img" aria-label={track.text} className="relative h-2.5 rounded-full bg-[#2a2e39]">
        <span className="absolute inset-y-0" style={{ left: `${Math.min(entryPct, nowPct)}%`, width: `${Math.abs(nowPct - entryPct)}%`, background: color }} />
        <span className="absolute -inset-y-1 w-0.5 bg-[#d1d4dc]" style={{ left: `${entryPct}%` }} />
        <span className="absolute -top-1 h-[18px] w-[18px] -translate-x-1/2 rounded-full border-4 bg-white" style={{ left: `${nowPct}%`, borderColor: color }} />
      </div>
      <div className="relative mt-3 flex justify-between text-[13px]">
        <p><span className={muted}>Stop</span><br />{px(t.stopNow)}<br /><Result v={at(t.stopNow)} cur={t.currency} /></p>
        <p className="absolute -translate-x-1/2 text-center" style={{ left: `${entryAt}%` }}><span className={muted}>Entry</span><br />{px(t.entry)}</p>
        <p className="text-right"><span className={muted}>Target</span><br />{px(t.target)}<br /><Result v={at(t.target)} cur={t.currency} /></p>
      </div>
    </div>
  );
}

const Result = ({ v, cur }: { v: number; cur?: string }) => <span className={`font-semibold ${tone(v)}`}>{cash(v, cur)}</span>;

function OpenBody({ t: listed, now, onOpen }: { t: BookedTrade; now: number; onOpen: (f: TradeFocus) => void }) {
  const { full, data, error } = useTradeChart(listed);
  const t = full ?? listed;
  const flatAt = full?.settings.flatAt;
  const facts: [string, string][] = [
    ['Quantity', `${t.add ? '2 × ' : ''}${t.qty} (${t.add ? '2 × ' : ''}${t.lots} lot${t.lots === 1 ? '' : 's'})`],
    ['In the trade', lasted(now - (t.entryTime ?? t.confirmTime) * 1000)],
    ...(flatAt ? [['If neither is hit', `Closes at ${String(Math.floor(flatAt / 60)).padStart(2, '0')}:${String(flatAt % 60).padStart(2, '0')}`] as [string, string]] : []),
  ];
  return (
    <>
      <TradeChart data={data} error={error} />
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <Facts facts={facts} />
        <button type="button" onClick={() => onOpen(focusOf(t))} className={button}>Open on chart</button>
      </div>
      <TradeFolds t={t} loading={!full && !error} />
    </>
  );
}

const byAway = (a: FutureWatch, b: FutureWatch) => (a.awayPct ?? Infinity) - (b.awayPct ?? Infinity);
const levelText = (level: string) => level.split('–').map((v) => px(Number(v))).join(' to ');

/** What the futures without a trade are waiting for, the nearest to a trade first. */
export function WaitingList({ watch, prices, status }: { watch: FutureWatch[]; prices: Record<string, ArPrice>; /** Shown when the trader is not running. */ status: string }) {
  const free = watch.filter((w) => w.state !== 'trade' && w.state !== 'order');
  const at = free.filter((w) => w.state === 'level');
  const away = free.filter((w) => w.state === 'away').sort(byAway);
  const blocked = free.filter((w) => w.state === 'blocked').sort((a, b) => (a.why ?? '').localeCompare(b.why ?? ''));
  const none = free.filter((w) => w.state === 'none');
  const price = (w: FutureWatch) => px(prices[w.market]?.price);
  const idea = (w: FutureWatch) => `${w.dir === 'long' ? 'Long' : w.dir === 'short' ? 'Short' : 'Trade'}${w.level ? ` at ${levelText(w.level)}` : ''}`;
  const group = 'text-[13px] font-bold text-[#d1d4dc]';
  const row = 'flex justify-between gap-3 border-t border-[#1f2430] py-2';
  return (
    <section aria-label="Waiting for a trade">
      <div className="flex items-baseline gap-3">
        <h2 className={heading}>Waiting for a trade</h2>
        {free.length > 0 && <span className={muted}>{plural(free.length, 'future')}</span>}
      </div>
      <div className={`${panel} mt-3 space-y-5 p-5`}>
        {!free.length && <p className={muted}>{status}</p>}
        {at.length > 0 && (
          <div>
            <h3 className={group}>At its price level <span className={`font-medium ${muted}`}>could trade next</span></h3>
            <ul className="mt-1.5">
              {at.map((w) => (
                <li key={w.market} title={w.detail} className={row}>
                  <span className="min-w-0"><span className="font-bold text-white">{w.market}</span><span className="block text-[#f5a623]">{idea(w)}{w.dir && `, needs ${w.dir === 'long' ? 'sellers' : 'buyers'} to fail there`}</span></span>
                  <span className="tabular-nums">{price(w)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {away.length > 0 && (
          <div>
            <h3 className={group}>Price not there yet</h3>
            <ul className="mt-1.5">
              {away.map((w) => (
                <li key={w.market} title={w.detail} className={row}>
                  <span className="min-w-0"><span className="font-bold text-white">{w.market}</span><span className={`block ${muted}`}>{w.level ? idea(w) : 'Waiting for a new level'}{w.awayPct != null ? `, ${w.awayPct.toFixed(1)}% away` : ''}</span></span>
                  <span className="tabular-nums">{price(w)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {blocked.length + none.length > 0 && (
          <div>
            <h3 className={group}>No trade for now</h3>
            <ul className="mt-1.5">
              {[...blocked, ...none].map((w) => (
                <li key={w.market} title={w.detail} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_auto] gap-2 border-t border-[#1f2430] py-1.5">
                  <span className="truncate font-semibold">{w.market}</span>
                  <span className={muted}>{w.why ?? 'Not read yet'}</span>
                  <span className="text-right tabular-nums">{price(w)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
