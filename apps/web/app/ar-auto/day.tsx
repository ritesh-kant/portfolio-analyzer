'use client';

import type { ReactNode } from 'react';
import type { BookedTrade } from '../../ar-trader/core';
import { plural, tone } from '../../components/ar/ui';
import { mainDay } from '../../lib/tv/ar-live-view';
import { type TradeMoney, openMoney, sumMoney } from '../../lib/tv/ar-money';
import { muted, panel } from './styles';
import { type Running, cash, dayText } from './trade-text';

/** The numbers of /ar-auto: the day at the top, and the last days of a preset as bars. */

const Money = ({ v, cur }: { v: number; cur?: string }) => <span className={tone(v)}>{cash(v, cur)}</span>;

/** The day's result, and where it ends if the open trades hit their stops or their targets. */
export function DaySummary({ title, closed, open, running, currency }: {
  title: string;
  /** The day's closed trades. */
  closed: TradeMoney[];
  open: BookedTrade[];
  running: Map<string, Running>;
  currency?: string;
}) {
  const done = sumMoney(closed);
  const prices = open.flatMap((t) => running.get(t.key) ?? []);
  // unknown while one of them has no price: a part would read as the whole
  const unrealized = prices.length === open.length ? prices.reduce((a, r) => a + r.money.net, 0) : null;
  const total = done.net + (unrealized ?? 0);
  const won = closed.filter((m) => m.net > 0).length;
  const ends = (at: (t: BookedTrade) => number) => done.net + open.reduce((a, t) => a + (openMoney(t, at(t))?.net ?? 0), 0);
  const who = open.length === 1 ? open[0]!.market : 'every open trade';
  const what: [string, ReactNode, string][] = [
    ['Open now', !open.length ? 'None' : unrealized == null ? '–' : <Money v={unrealized} cur={currency} />, !open.length ? 'no trade is running' : `${plural(open.length, 'trade')}, ${open.map((t) => t.market).join(', ')}`],
    ['Closed', closed.length ? <Money v={done.net} cur={currency} /> : 'None', closed.length ? `${plural(closed.length, 'trade')}: ${won} won, ${closed.length - won} lost` : 'no trade has closed'],
    ...(open.length
      ? ([
          [`If ${who} hits its target`, <Money key="t" v={ends((t) => t.target)} cur={currency} />, 'the day’s total'],
          [`If ${who} hits its stop`, <Money key="s" v={ends((t) => t.stopNow)} cur={currency} />, 'the day’s total'],
        ] as [string, ReactNode, string][])
      : closed.length
        ? ([['Before costs', cash(done.gross, currency), `costs ${cash(done.charges, currency)}`]] as [string, ReactNode, string][])
        : []),
  ];
  return (
    <section aria-label={title} className={`${panel} mt-5 flex flex-wrap items-center gap-x-10 gap-y-5 p-5`}>
      <div className="flex-1 basis-60">
        <h2 className={muted}>{title}</h2>
        <p className={`text-[40px] font-extrabold leading-[46px] tabular-nums ${tone(total)}`}>{cash(total, currency)}</p>
        <p className={muted}>{unrealized == null ? 'closed trades only: an open trade has no price yet' : `net after costs${open.length ? `, open trade${open.length === 1 ? '' : 's'} included` : ''}`}</p>
      </div>
      <dl className="grid min-w-0 flex-[3] basis-[min(100%,560px)] grid-cols-2 gap-x-8 gap-y-4 lg:grid-cols-4">
        {what.map(([label, value, note]) => (
          <div key={label} className="min-w-0">
            <dt className={muted}>{label}</dt>
            <dd className="text-[20px] font-bold tabular-nums">{value}</dd>
            <dd className={`truncate ${muted}`} title={note}>{note}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const UP_PX = 130;
const DOWN_PX = 60;

/** The last days with a trade as bars, each with its result written on it. */
export function DayBars({ title, days, today, currency }: { title: string; days: Map<string, { net: number; trades: number }>; today: string; currency?: string }) {
  const total = [...days.values()].reduce((a, d) => a + d.net, 0);
  const shown = [...days].sort(([a], [b]) => (a < b ? -1 : 1)).slice(-7);
  const main = mainDay(days);
  const up = Math.max(0, ...shown.map(([, d]) => d.net));
  const down = Math.max(0, ...shown.map(([, d]) => -d.net));
  // one scale for both directions, so bars compare
  const px = Math.min(up ? UP_PX / up : Infinity, down ? DOWN_PX / down : Infinity);
  return (
    <div className={`${panel} p-5`}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="min-w-0 flex-1 basis-56">
          <h3 className="truncate text-[14px] font-bold text-white" title={title}>{title}, by day</h3>
          <p className={muted}>{main ? `${cash(main.net, currency)} of the ${cash(total, currency)} came from ${dayText(main.day)} (${plural(main.trades, 'trade')})` : days.size > shown.length ? `the last ${shown.length} of ${days.size} days with a trade` : 'days with a trade'}</p>
        </div>
        <p className={`text-[22px] font-bold tabular-nums ${tone(total)}`}>{cash(total, currency)}</p>
      </div>
      <ol className="mt-4 grid gap-2" style={{ gridTemplateColumns: `repeat(${shown.length}, minmax(0, 1fr))` }}>
        {shown.map(([day, d]) => {
          const label = <span className={`whitespace-nowrap text-[12px] font-semibold tabular-nums ${tone(d.net)}`}>{cash(d.net, currency)}</span>;
          const bar = <span aria-hidden="true" className={`w-[70%] max-w-14 ${d.net >= 0 ? 'rounded-t-[3px] bg-[#26a69a]' : 'rounded-b-[3px] bg-[#f7525f]'}`} style={{ height: Math.max(2, Math.abs(d.net) * px) }} />;
          return (
            <li key={day} className="min-w-0" title={`${dayText(day)}: ${plural(d.trades, 'trade')}`}>
              <div className="flex flex-col items-center justify-end gap-1 border-b border-[#434651]" style={{ height: (up ? up * px : 0) + 24 }}>{d.net >= 0 && <>{label}{bar}</>}</div>
              {down > 0 && <div className="flex flex-col items-center gap-0.5" style={{ height: down * px + 22 }}>{d.net < 0 && <>{bar}{label}</>}</div>}
              <p className={`text-center text-[12px] ${muted}`}>{day === today ? 'Today' : dayText(day)}</p>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
