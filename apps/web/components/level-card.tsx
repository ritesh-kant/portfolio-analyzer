'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';

/**
 * One instrument at a glance: side, price, a mini chart with its zone, stop and targets, and the stop → target
 * progress bar. Dark, for the trading screens (/board now; meant for /ar-auto "Live now" and the momentum watchlist).
 * Pure display: every level is computed by the caller.
 */
export interface LevelCardProps {
  symbol: string;
  sub?: string;
  side: 'long' | 'short';
  price: number;
  changePct?: number;
  /** Small grey text beside the side badge, e.g. "2.6× avg move · 5m". */
  note?: string;
  closes: readonly number[];
  vwap?: readonly number[];
  zone?: { from: number; low: number; high: number; tested?: boolean } | null;
  stop?: number | null;
  t1?: number | null;
  t2?: number | null;
  profile?: { lo: number; hi: number; bins: readonly number[] };
  href?: string;
  footer?: ReactNode;
}

const G = '#26a69a';
const R = '#ef5350';
const T = '#d1d4dc';
const M = '#787b86';

export const fmtPrice = (p: number) => (p >= 1000 ? p.toFixed(1) : p.toFixed(2));

export function LevelCard(p: LevelCardProps) {
  const long = p.side === 'long';
  const col = long ? G : R;
  const rgb = long ? '38,166,154' : '239,83,80';
  const W = 255;
  const H = 104;
  const levels = [p.stop, p.t1, p.t2, p.zone?.low, p.zone?.high, ...p.closes].filter(
    (x): x is number => x != null && Number.isFinite(x),
  );
  const lo = Math.min(...levels);
  const hi = Math.max(...levels);
  const pad = (hi - lo) * 0.06 || 1;
  const y = (v: number) => 5 + ((hi + pad - v) / (hi - lo + 2 * pad)) * (H - 10);
  const n = Math.max(2, p.closes.length);
  const x = (i: number) => (i / (n - 1)) * W;
  const path = (s: readonly number[]) =>
    s.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');

  const risk = p.stop != null ? (Math.abs(p.price - p.stop) / p.price) * 100 : null;
  const rr =
    p.stop != null && p.t1 != null && p.price !== p.stop
      ? Math.abs(p.t1 - p.price) / Math.abs(p.price - p.stop)
      : null;
  const pos =
    p.stop != null && p.t1 != null && p.t1 !== p.stop
      ? Math.max(0, Math.min(1, (p.price - p.stop) / (p.t1 - p.stop)))
      : null;
  const maxBin = p.profile ? Math.max(1, ...p.profile.bins) : 1;

  // level labels within one text line of each other step left, so SL / T1 / T2 never print on top of one another
  const labelX = new Map<string, number>();
  {
    const marks: { l: string; y: number }[] = [];
    if (p.stop != null) marks.push({ l: 'SL', y: y(p.stop) });
    if (p.t1 != null) marks.push({ l: 'T1', y: y(p.t1) });
    if (p.t2 != null) marks.push({ l: 'T2', y: y(p.t2) });
    marks.sort((a, b) => a.y - b.y);
    marks.forEach((m, i) => {
      const prev = marks[i - 1];
      const shift = prev && m.y - prev.y < 12 ? (labelX.get(prev.l) ?? W - 2) - 22 : W - 2;
      labelX.set(m.l, shift);
    });
  }
  const hline = (v: number, stroke: string, dash: string, label: string) => (
    <g key={label}>
      <line
        x1={0}
        x2={W}
        y1={y(v)}
        y2={y(v)}
        stroke={stroke}
        strokeDasharray={dash}
        strokeWidth={0.8}
      />
      <text
        x={labelX.get(label) ?? W - 2}
        y={y(v) - 3}
        fill={stroke}
        fontSize={11}
        textAnchor="end"
      >
        {label}
      </text>
    </g>
  );

  const body = (
    <div className="rounded-lg border border-[#2a2e39] bg-[#1a1e2a] px-3 py-2.5 text-[#d1d4dc] transition hover:border-[#434651]">
      <div className="flex items-baseline justify-between gap-2">
        <div className="min-w-0 truncate">
          <span className="text-[15px] font-semibold">{p.symbol}</span>
          {p.sub ? <span className="ml-1.5 text-[11px] text-[#787b86]">{p.sub}</span> : null}
        </div>
        <div className="shrink-0 text-[13px] tabular-nums">
          {fmtPrice(p.price)}
          {p.changePct != null ? (
            <span className="ml-1.5" style={{ color: col }}>
              {p.changePct > 0 ? '+' : ''}
              {p.changePct.toFixed(2)}%
            </span>
          ) : null}
        </div>
      </div>
      <div className="mb-1.5 mt-1 flex items-center gap-2">
        <span
          className="rounded px-2 py-px text-[11px]"
          style={{ background: `rgba(${rgb},0.15)`, color: col }}
        >
          {long ? 'Long' : 'Short'}
        </span>
        {p.note ? <span className="text-[11px] text-[#787b86]">{p.note}</span> : null}
      </div>
      <svg
        viewBox={`0 0 300 ${H}`}
        className="block w-full"
        role="img"
        aria-label={`${p.symbol} 5-minute chart`}
      >
        {p.profile
          ? p.profile.bins.map((v, b) => {
              const bh = (p.profile!.hi - p.profile!.lo) / p.profile!.bins.length;
              const top = y(p.profile!.lo + (b + 1) * bh);
              const mid = p.profile!.lo + (b + 0.5) * bh;
              const inZone = p.zone != null && mid >= p.zone.low && mid <= p.zone.high;
              return (
                <rect
                  key={b}
                  x={298 - (v / maxBin) * 36}
                  y={top + 0.5}
                  width={(v / maxBin) * 36}
                  height={Math.max(1, y(p.profile!.lo + b * bh) - top - 1)}
                  fill={inZone ? `rgba(${rgb},0.55)` : '#363a45'}
                />
              );
            })
          : null}
        {p.zone ? (
          <rect
            x={x(p.zone.from) - 2}
            y={y(p.zone.high)}
            width={Math.max(4, W - x(p.zone.from) + 2)}
            height={Math.max(3, y(p.zone.low) - y(p.zone.high))}
            fill={`rgba(${rgb},${p.zone.tested ? 0.16 : 0.26})`}
            stroke={`rgba(${rgb},0.6)`}
            strokeWidth={0.6}
          />
        ) : null}
        {p.stop != null ? hline(p.stop, R, '3 3', 'SL') : null}
        {p.t1 != null ? hline(p.t1, G, '1 3', 'T1') : null}
        {p.t2 != null ? hline(p.t2, 'rgba(38,166,154,0.55)', '1 4', 'T2') : null}
        {p.vwap?.length ? (
          <path
            d={path(p.vwap)}
            fill="none"
            stroke="#5b9cf6"
            strokeWidth={0.8}
            strokeDasharray="2 2"
            opacity={0.7}
          />
        ) : null}
        <path d={path(p.closes)} fill="none" stroke={T} strokeWidth={1.2} />
        {p.closes.length ? (
          <circle cx={x(p.closes.length - 1)} cy={y(p.price)} r={3} fill={col} />
        ) : null}
      </svg>
      <div className="mt-1.5 grid grid-cols-6 gap-1">
        <Cell
          label="Stop"
          value={p.stop != null ? fmtPrice(p.stop) : '—'}
          color={p.stop != null ? R : M}
        />
        <Cell
          label={p.zone?.tested ? 'Zone · tested' : 'Zone'}
          value={p.zone ? `${fmtPrice(p.zone.low)}–${fmtPrice(p.zone.high)}` : 'none'}
          wide
        />
        <Cell label="T1" value={p.t1 != null ? fmtPrice(p.t1) : '—'} color={p.t1 != null ? G : M} />
        <Cell label="Risk" value={risk != null ? `${risk.toFixed(2)}%` : '—'} />
        <Cell label="R:R" value={rr != null ? `1:${rr.toFixed(1)}` : '—'} />
      </div>
      {pos != null ? (
        <>
          <div className="relative mb-1 mt-2 h-1 rounded bg-[#2a2e39]">
            <div
              className="h-1 rounded"
              style={{ width: `${pos * 100}%`, background: `rgba(${rgb},0.6)` }}
            />
            <div
              className="absolute -top-[3px] h-2.5 w-2 rounded-sm bg-[#d1d4dc]"
              style={{ left: `calc(${pos * 100}% - 4px)` }}
            />
          </div>
          <div className="flex justify-between text-[11px] text-[#787b86]">
            <span>Stop</span>
            <span>{Math.round(pos * 100)}% of the way to T1</span>
            <span>T1</span>
          </div>
        </>
      ) : (
        <p className="mt-2 text-[11px] text-[#787b86]">
          {p.zone == null
            ? 'No live zone on its side of the price.'
            : 'No swing level ahead: at the day’s extreme.'}
        </p>
      )}
      {p.footer ? (
        <div className="mt-1.5 border-t border-[#2a2e39] pt-1.5 text-[11px] text-[#787b86]">
          {p.footer}
        </div>
      ) : null}
    </div>
  );

  return p.href ? (
    <Link href={p.href} className="block" title={`Open ${p.symbol} on the chart`}>
      {body}
    </Link>
  ) : (
    body
  );
}

function Cell({
  label,
  value,
  color,
  wide,
}: {
  label: string;
  value: string;
  color?: string;
  wide?: boolean;
}) {
  return (
    <div className={`min-w-0 ${wide ? 'col-span-2' : ''}`}>
      <div className="truncate text-[11px] text-[#787b86]">{label}</div>
      <div className="truncate text-xs tabular-nums" style={{ color: color ?? T }} title={value}>
        {value}
      </div>
    </div>
  );
}
