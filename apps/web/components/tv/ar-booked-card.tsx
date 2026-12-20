'use client';

import type { TradeFocus } from '../../lib/tv/trade-focus';

const UP = '#089981';
const DOWN = '#f23645';

/** IST clock of a unix-seconds moment, "11:10" (NSE futures: the trader books in IST). */
const ist = (s: number | null | undefined) => (s == null ? '—' : new Date((s + 19_800) * 1000).toISOString().slice(11, 16));
const RULE: Record<string, string> = { mid: 'pull-back limit', close: 'at the close', lvn: 'LVN limit', stack: 'stack retest limit', level: 'low-candle level limit' };

/**
 * The booked AR auto trade a chart was opened on (/ar-auto → "Open in /chart", or the trading panel's AR account):
 * what the service recorded for it, so the chart can be checked against it without going back to /ar-auto.
 */
export function ArBookedCard({ focus, decimals, onClose }: { focus: TradeFocus; decimals: number; onClose: () => void }) {
  const b = focus.booked;
  if (!b) return null;
  const px = (n: number | null | undefined) =>
    n == null ? '—' : n.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  const cur = b.currency ?? '₹';
  const money = (n: number, signed = false) =>
    `${signed ? (n >= 0 ? '+' : '−') : n < 0 ? '−' : ''}${cur}${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
  const tone = (n: number | null | undefined) => (n == null || n === 0 ? undefined : n > 0 ? UP : DOWN);
  const cancelled = b.status === 'cancelled';
  const risk = focus.entry != null && focus.stop != null ? Math.abs(focus.entry - focus.stop) : null;
  const reward = focus.entry != null && focus.target != null ? Math.abs(focus.target - focus.entry) : null;
  const rows: [string, React.ReactNode, string?][] = [
    ['Confirmed', `${ist(b.confirmTime)} candle`],
    ['Order', `${RULE[b.entryRule] ?? b.entryRule} ${px(b.limit)}`],
    cancelled
      ? ['Filled', <span key="c" className="text-[#f7a600]">never · {b.cancelReason ?? 'cancelled'}</span>]
      : ['Filled', focus.entryTime ? `${ist(focus.entryTime)} @ ${px(focus.entry)}` : 'not yet'],
    ['Stop', `${px(focus.stop)}${risk != null ? ` · risk ${risk.toFixed(2)} pts` : ''}`],
    ...b.stopMoves.map((m, i): [string, React.ReactNode] => [i === 0 ? 'Stop moves' : '', `${ist(m.time)} → ${px(m.price)} (${m.why})`]),
    ['Target', `${px(focus.target)}${reward != null ? ` · ${reward.toFixed(2)} pts` : ''}${risk ? ` · ${(reward! / risk).toFixed(2)}R` : ''}`],
  ];
  if (!cancelled)
    rows.push([
      'Exit',
      focus.exitTime ? `${ist(focus.exitTime)} @ ${px(focus.exit)} · ${b.outcome ?? ''}` : 'open',
    ]);
  if (b.points != null)
    rows.push([
      'Result',
      <span key="r" style={{ color: tone(b.points) }}>
        {b.points >= 0 ? '+' : ''}
        {b.points.toFixed(2)} pts{b.r != null ? ` · ${b.r >= 0 ? '+' : ''}${b.r.toFixed(2)}R` : ''}
      </span>,
    ]);
  rows.push(['Size', `${b.lots} lot · ${b.qty} contracts`]);
  if (b.money) {
    rows.push(['Position value', money(b.money.invested)]);
    rows.push(['Gross', <span key="g" style={{ color: tone(b.money.gross) }}>{money(b.money.gross, true)}</span>]);
    rows.push(['Charges', `−${money(b.money.charges)}`]);
    rows.push([
      'Net',
      <span key="n" className="font-semibold" style={{ color: tone(b.money.net) }}>
        {money(b.money.net, true)} ({b.money.netPct >= 0 ? '+' : ''}
        {b.money.netPct.toFixed(3)}%)
      </span>,
    ]);
  }
  if (b.flow)
    rows.push([
      'Footprint',
      `${b.flow.source === 'ticks' ? 'recorded ticks' : 'estimated from 1m'} · absorption ${b.flow.volRatio.toFixed(1)}× · flip ${(b.flow.flipShare * 100).toFixed(0)}%`,
    ]);
  rows.push([
    'Gamma',
    b.gamma
      ? `${b.gamma.regime}${b.gamma.flip != null ? ` · flip ${b.gamma.flip.toFixed(2)}` : ''}${b.gamma.at ? ` · at ${b.gamma.at}` : ''}${b.gamma.level ? ` · target → ${b.gamma.level}` : ''}`
      : 'no snapshot',
  ]);
  if (focus.gammaAsOf != null) rows.push(['Gamma read', `${ist(focus.gammaAsOf)}${focus.gammaFresh === false ? ' · stale' : ''}`]);
  const back = `/ar-auto?account=${encodeURIComponent(b.account)}&key=${encodeURIComponent(b.key)}`;
  return (
    <div className="border-t border-[#2a2e39] bg-[#171e2c] px-2.5 py-2 text-[11px] text-[#b2b5be]" aria-label="AR auto trade">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2">
        <h3 className="font-semibold text-[#d1d4dc]">
          AR auto trade ·{' '}
          <span style={{ color: focus.dir === 'short' ? DOWN : UP }}>{focus.dir === 'short' ? 'Short' : 'Long'}</span> {b.market} · {b.day}
        </h3>
        <div className="flex gap-1">
          <a href={back} className="rounded px-1 py-0.5 text-[#7ea4ff] hover:bg-[#2a2e39]" title="This trade on the AR auto review page">
            /ar-auto
          </a>
          <button type="button" onClick={onClose} className="rounded px-1 py-0.5 text-[#7ea4ff] hover:bg-[#2a2e39]" title="Back to the live chart">
            Close
          </button>
        </div>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 tabular-nums">
        {rows.map(([k, v], i) => (
          <div key={i} className="contents">
            <dt className="text-[#787b86]">{k}</dt>
            <dd className="text-right text-[#d1d4dc]">{v}</dd>
          </div>
        ))}
      </dl>
      {b.warnings.length ? (
        <p className="mt-1 text-[#f7a600]">Warned: {b.warnings.map((w) => w.split(':')[0]).join(', ')}</p>
      ) : null}
      <p className="mt-1 text-[#787b86]">As recorded by the AR auto trader. Times IST.</p>
    </div>
  );
}
