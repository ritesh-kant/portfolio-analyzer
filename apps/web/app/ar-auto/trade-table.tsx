'use client';

import type { BookedTrade } from '../../ar-trader/core';
import { tone } from '../../components/ar/ui';
import { SOURCE_NAMES } from '../../components/tv/location-funnel';
import { LocationTag, TurnTags } from '../../components/tv/location-tag';
import { tradeLocation } from '../../lib/tv/ar-location';
import { tradeMoney } from '../../lib/tv/ar-money';
import { toIstInput } from '../../lib/tv/ar-review';
import { focus, line, panel, pinned, td, th, wide } from './styles';
import { type Running, cash, clockOf, dayText, levelOf, outcomeOf, presetName, priceTime, px, sideOf, timeOf } from './trade-text';

const MUTED = 'text-[#9598a1]';

/** Trades, one per row; picking one shows its chart (the page does that). */
export function TradeTable({ label, trades, running, selected, showDay, onPick }: { label: string; trades: BookedTrade[]; running: Map<string, Running>; selected: string | null; showDay?: boolean; onPick: (key: string) => void }) {
  return (
    <div className={`${panel} overflow-x-auto`}>
      <table aria-label={label} className="w-full tabular-nums">
        <thead>
          <tr className="border-b border-[#2a2e39]">
            {showDay && <th scope="col" className={th}>Day</th>}
            <th scope="col" className={th}>Symbol</th>
            <th scope="col" className={`${th} ${wide}`}>Side</th>
            <th scope="col" className={`${th} ${wide}`}>Price level</th>
            <th scope="col" className={`${th} ${wide}`}>Time and price</th>
            <th scope="col" className={th}>How it ended</th>
            <th scope="col" className={`${th} hidden text-right lg:table-cell`}>Before costs</th>
            <th scope="col" className={`${th} hidden text-right lg:table-cell`}>Costs</th>
            <th scope="col" className={`${th} ${pinned} bg-[#171b26] text-right`}>Net</th>
          </tr>
        </thead>
        <tbody>
          {trades.map((t) => {
            const open = running.get(t.key);
            const m = open?.money ?? tradeMoney(t);
            const on = t.key === selected;
            const at = tradeLocation(t);
            const ended = t.outcome === 'target' ? 'text-[#26a69a]' : t.outcome === 'stop' ? 'text-[#f7525f]' : '';
            return (
              <tr key={t.key} onClick={() => onPick(t.key)} className={line(on)}>
                {showDay && <td className={`${td} ${MUTED}`}>{dayText(t.day)}</td>}
                <th scope="row" className={`${td} text-left font-bold text-white`}>
                  <button type="button" aria-current={on ? 'true' : undefined} aria-label={`${t.market}, show this trade`} title={presetName(t)} className={focus}>{t.market}</button>
                </th>
                <td className={`${td} ${wide}`}>{sideOf(t)}</td>
                <td className={`${td} ${wide} !whitespace-normal`}>
                  {at ? <><span title={at.where} className={`mr-1.5 ${MUTED}`}>{levelOf(t)}</span><LocationTag source={at.source} location={at.where} /></> : '–'}<TurnTags trade={t} />
                </td>
                <td className={`${td} ${wide}`}>
                  {clockOf(timeOf(t))}{t.exitTime != null ? `, ${clockOf(t.exitTime)}` : ''}
                  <span className={`block text-[12px] ${MUTED}`}>{px(t.entry ?? t.limit)}{t.exit != null ? ` → ${px(t.exit)}` : ''}</span>
                </td>
                <td className={`${td} font-semibold ${ended}`}>{outcomeOf(t)}</td>
                <td className={`${td} hidden text-right lg:table-cell`}>{m ? cash(m.gross, t.currency) : '–'}</td>
                <td className={`${td} hidden text-right lg:table-cell`}>{m ? cash(-m.charges.total, t.currency) : '–'}</td>
                <td className={`${td} ${pinned} bg-inherit text-right font-bold ${m ? tone(m.net) : MUTED}`}>
                  {m ? cash(m.net, t.currency) : '–'}
                  {open && <span className={`block text-[11px] font-normal ${MUTED}`}>unrealized{open.price.live ? '' : ` at ${priceTime(open.price)}`}</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The listed trades as a CSV download, one row per trade, with the page's own numbers. */
export function exportCsv(trades: BookedTrade[], account: string) {
  const head = ['date', 'time_ist', 'symbol', 'preset', 'side', 'location', 'level', 'status', 'exit_reason', 'entry', 'exit', 'stop', 'target', 'qty', 'points', 'r', 'gross', 'costs', 'net'];
  const cell = (v: unknown) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const n2 = (v: number | null | undefined) => (v == null ? '' : v.toFixed(2));
  const lines = trades.map((t) => {
    const m = tradeMoney(t);
    const at = tradeLocation(t);
    return [t.day, toIstInput(timeOf(t) * 1000).slice(11), t.market, t.preset ?? '', t.dir, at ? SOURCE_NAMES[at.source] : '', at?.where, t.status, t.outcome, n2(t.entry), n2(t.exit), n2(t.stop), n2(t.target), t.qty * (t.add ? 2 : 1), n2(t.points), n2(t.r), n2(m?.gross), n2(m?.charges.total), n2(m?.net)].map(cell).join(',');
  });
  const url = URL.createObjectURL(new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `ar-auto-${account}-trades.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
