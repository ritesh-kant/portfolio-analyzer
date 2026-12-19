'use client';

import { useState } from 'react';

import { type ReviewStats, calendarWeeks, niceTicks, shiftMonth } from '../../lib/tv/ar-review';

/**
 * The drawn parts of the /ar-auto overview: the running-P&L curve, the daily P&L calendar and the small gauge tiles.
 * They only draw what `reviewStats` worked out; nothing here knows about a trade beyond its net result.
 */

const abs0 = (v: number) => Math.abs(v).toLocaleString('en-IN', { maximumFractionDigits: 0 });
export const signed = (v: number, cur = '₹') => `${v > 0 ? '+' : v < 0 ? '−' : ''}${cur}${abs0(v)}`;
/** "+₹2.5K", "−₹376": a day's result in a calendar cell. */
export const compact = (v: number, cur = '₹') => {
  const a = Math.abs(v);
  const text = a >= 100_000 ? `${(a / 100_000).toFixed(1)}L` : a >= 1000 ? `${(a / 1000).toFixed(1)}K` : a.toFixed(0);
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${cur}${text}`;
};
const axis = (v: number) => (v === 0 ? '0' : Math.abs(v) >= 1000 ? `${v < 0 ? '−' : ''}${(Math.abs(v) / 1000).toFixed(Math.abs(v) % 1000 ? 1 : 0)}k` : `${v < 0 ? '−' : ''}${Math.abs(v)}`);
export const toneOf = (v: number) => (v > 0 ? 'ar-up' : v < 0 ? 'ar-down' : 'ar-muted');
const dayMonth = (ms: number) => new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
const weekdayDate = (ms: number) => new Date(ms).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' });

const W = 640;
const H = 450;
const PAD = { l: 10, r: 78, t: 16, b: 28 };

/** Running net P&L after each closed trade: a filled dot for a winner, a hollow ring for a loser. */
export function EquityCurve({
  stats,
  cur,
  labels,
  selected,
  onSelect,
}: {
  stats: ReviewStats;
  cur?: string;
  /** What each trade is called in its tooltip ("TCS long"), by key. */
  labels: Map<string, string>;
  selected: string | null;
  onSelect: (key: string) => void;
}) {
  const { curve } = stats;
  // the point under the pointer (or the last one tapped): its tooltip is drawn over the chart
  const [hover, setHover] = useState<number | null>(null);
  if (!curve.length) return <p className="ar-muted py-10 text-center text-sm">No closed trades in this period.</p>;
  const ticks = niceTicks(Math.min(...curve.map((p) => p.cum)), Math.max(...curve.map((p) => p.cum)));
  const lo = ticks[0]!;
  const hi = ticks[ticks.length - 1]!;
  const x = (i: number) => PAD.l + ((W - PAD.l - PAD.r) * i) / curve.length;
  const y = (v: number) => PAD.t + ((H - PAD.t - PAD.b) * (hi - v)) / (hi - lo || 1);
  const dense = curve.length > 60;
  const last = curve[curve.length - 1]!;
  const lowIndex = curve.findIndex((p) => p.key === stats.lowKey);
  // a few dates under the axis: first, last and up to two between
  const spread = [...new Set([0, Math.floor((curve.length - 1) / 3), Math.floor(((curve.length - 1) * 2) / 3), curve.length - 1])];
  // one label per session: several trades on a day would repeat its date
  const marks = spread.filter((i, n) => spread.slice(0, n).every((j) => curve[j]!.day !== curve[i]!.day));
  const final = signed(last.cum, cur);
  const tip = hover != null ? curve[hover] : undefined;
  const tipX = hover != null ? x(hover + 1) : 0;
  const tipY = tip ? y(tip.cum) : 0;
  return (
    <div className="ar-equity-wrap" onPointerLeave={() => setHover(null)}>
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Running net P&L after each of ${curve.length} closed trades, ending at ${final}${stats.low < 0 ? `, lowest ${signed(stats.low, cur)}` : ''}`}
      className="ar-equity"
    >
      {ticks.map((v) => (
        <g key={v}>
          <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} className={v === 0 ? 'ar-grid-zero' : 'ar-grid'} />
          <text x={W - PAD.r + 8} y={y(v) + 4} className="ar-axis">{axis(v)}</text>
        </g>
      ))}
      <polyline fill="none" className="ar-curve" points={[`${x(0)},${y(0)}`, ...curve.map((p, i) => `${x(i + 1)},${y(p.cum)}`)].join(' ')} />
      {curve.map((p, i) => {
        const on = p.key === selected;
        return (
          <circle
            key={p.key}
            cx={x(i + 1)}
            cy={y(p.cum)}
            r={on || i === hover ? 6 : dense ? 2.5 : p.net > 0 ? 4.5 : 3.5}
            className={`ar-dot ${p.net > 0 ? 'ar-dot-win' : 'ar-dot-loss'} ${on ? 'ar-dot-on' : ''}`}
          />
        );
      })}
      {/* a wider invisible target over each dot, so the tooltip does not need a pixel-exact hover */}
      {curve.map((p, i) => (
        <circle
          key={p.key}
          cx={x(i + 1)}
          cy={y(p.cum)}
          r={Math.max(6, Math.min(14, (W - PAD.l - PAD.r) / curve.length / 2))}
          className="ar-dot-hit"
          onPointerEnter={() => setHover(i)}
          onClick={() => {
            setHover(i);
            onSelect(p.key);
          }}
        />
      ))}
      {lowIndex >= 0 && lowIndex < curve.length - 1 ? (
        <text x={x(lowIndex + 1) - 9} y={y(stats.low) + 4} textAnchor="end" className="ar-axis ar-axis-strong">low {signed(stats.low, cur)}</text>
      ) : null}
      <g transform={`translate(${Math.min(x(curve.length) + 8, W - PAD.r + 2)} ${y(last.cum) - 11})`}>
        <rect width={final.length * 7.6 + 10} height={22} rx={4} className={last.cum >= 0 ? 'ar-flag-up' : 'ar-flag-down'} />
        <text x={(final.length * 7.6 + 10) / 2} y={15.5} textAnchor="middle" className="ar-flag-text">{final}</text>
      </g>
      {marks.map((i, n) => (
        <text key={i} x={x(i + 1)} y={H - 6} textAnchor={n === 0 ? 'start' : n === marks.length - 1 ? 'end' : 'middle'} className="ar-axis">{dayMonth(curve[i]!.at)}</text>
      ))}
    </svg>
      {tip ? (
        <div
          className={`ar-tip ${tipX > W * 0.6 ? 'ar-tip-left' : ''} ${tipY < H * 0.3 ? 'ar-tip-below' : ''}`}
          style={{ left: `${(tipX / W) * 100}%`, top: `${(tipY / H) * 100}%` }}
          role="status"
        >
          <span className="ar-muted">{weekdayDate(tip.at)} · {clock(tip.at)}</span>
          <span className="ar-tip-main">
            <strong className={toneOf(tip.net)}>{tip.net > 0 ? '● Won' : tip.net < 0 ? '○ Lost' : 'Flat'} <span className="ar-num">{signed(tip.net, cur)}</span></strong>
          </span>
          <span>{labels.get(tip.key) ?? ''} · trade {hover! + 1} of {curve.length}</span>
          <span className="ar-muted">Running total <span className={`ar-num ${toneOf(tip.cum)}`}>{signed(tip.cum, cur)}</span></span>
        </div>
      ) : null}
    </div>
  );
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** One cell per session day, a weekly total at the end of each row; a day with trades filters the log to it. */
export function PnlCalendar({
  month,
  onMonth,
  days,
  cur,
  day,
  onDay,
}: {
  month: string;
  onMonth: (m: string) => void;
  days: ReviewStats['days'];
  cur?: string;
  /** The session the log is filtered to ('' = none). */
  day: string;
  onDay: (d: string) => void;
}) {
  const weekend = [...days.keys()].some((d) => new Date(`${d}T00:00:00Z`).getUTCDay() % 6 === 0);
  const weeks = calendarWeeks(month, weekend);
  const title = new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const cols = weekend ? 7 : 5;
  return (
    <div className="ar-cal">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold" aria-live="polite">{title}</h3>
        <div className="flex gap-1">
          <button type="button" className="ar-control ar-icon" aria-label="Previous month" onClick={() => onMonth(shiftMonth(month, -1))}>
            <span aria-hidden="true">‹</span>
          </button>
          <button type="button" className="ar-control ar-icon" aria-label="Next month" onClick={() => onMonth(shiftMonth(month, 1))}>
            <span aria-hidden="true">›</span>
          </button>
        </div>
      </div>
      <div className="ar-cal-grid ar-cal-head" style={{ gridTemplateColumns: `repeat(${cols + 1}, minmax(0, 1fr))` }} aria-hidden="true">
        {WEEKDAYS.slice(0, cols).map((d) => <span key={d}>{d}</span>)}
        <span>Week</span>
      </div>
      <div className="ar-cal-grid" style={{ gridTemplateColumns: `repeat(${cols + 1}, minmax(0, 1fr))` }}>
        {weeks.map((week, w) => {
          const traded = week.map((d) => days.get(d)).filter((d) => d != null);
          const net = traded.reduce((sum, d) => sum + d.net, 0);
          return [
            ...week.map((d) => {
              const v = days.get(d);
              const num = Number(d.slice(8));
              const outside = d.slice(0, 7) !== month;
              if (!v) return <div key={d} className={`ar-cal-cell ${outside ? 'ar-cal-out' : ''}`}><span className="ar-cal-num">{num}</span></div>;
              const label = `${new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}: ${signed(v.net, cur)}, ${v.trades} trade${v.trades === 1 ? '' : 's'}. ${day === d ? 'Showing only this session; press to show all' : 'Press to show only this session'}`;
              return (
                <button key={d} type="button" aria-pressed={day === d} aria-label={label} onClick={() => onDay(day === d ? '' : d)} className={`ar-cal-cell ${v.net > 0 ? 'ar-cal-up' : v.net < 0 ? 'ar-cal-down' : 'ar-cal-flat'}`}>
                  <span className="ar-cal-num">{num}</span>
                  <span>
                    <span className={`ar-cal-net ar-num ${toneOf(v.net)}`}>{compact(v.net, cur)}</span>
                    <span className="ar-cal-sub">{v.trades} trade{v.trades === 1 ? '' : 's'}</span>
                  </span>
                </button>
              );
            }),
            <div key={`w${w}`} className={`ar-cal-cell ar-cal-week ${traded.length ? '' : 'ar-cal-out'}`}>
              <span className="ar-cal-num"><span aria-hidden="true">W</span><span className="ar-cal-wk">eek </span>{w + 1}</span>
              {traded.length ? (
                <span>
                  <span className={`ar-cal-net ar-num ${toneOf(net)}`}>{compact(net, cur)}</span>
                  <span className="ar-cal-sub">{traded.length} day{traded.length === 1 ? '' : 's'}</span>
                </span>
              ) : null}
            </div>,
          ];
        })}
      </div>
    </div>
  );
}

/** A half-circle showing a share (0–1); decorative, the number beside it says the same. */
function Gauge({ share }: { share: number }) {
  const f = Math.min(1, Math.max(0, share));
  const a = Math.PI * (1 - f);
  return (
    <svg viewBox="0 0 72 42" aria-hidden="true" className="ar-gauge">
      <path d="M6 36 A30 30 0 0 1 66 36" className="ar-gauge-rest" />
      {f > 0 ? <path d={`M6 36 A30 30 0 0 1 ${(36 + 30 * Math.cos(a)).toFixed(1)} ${(36 - 30 * Math.sin(a)).toFixed(1)}`} className="ar-gauge-fill" /> : null}
    </svg>
  );
}

export function Tile({ label, value, sub, share }: { label: string; value: React.ReactNode; sub: string; share?: number | null }) {
  return (
    <div className="ar-tile ar-panel">
      <div>
        <h3 className="ar-muted text-xs font-normal">{label}</h3>
        <p className="ar-num mt-1 text-xl font-bold">{value}</p>
        <p className="ar-muted mt-0.5 text-xs">{sub}</p>
      </div>
      {share != null ? <Gauge share={share} /> : null}
    </div>
  );
}
