'use client';

import { type PointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import { niceTicks } from '../../lib/tv/ar-review';
import { type SimTrade, parseMoney, simulateMoney } from '../../lib/tv/money-sim';
import { load, save } from '../../lib/tv/storage';
import { field, link, money, plural } from './ui';

/** "₹2.5 L": short enough for an axis or a link. */
export const lakhs = (n: number) => (Math.abs(n) < 100_000 ? money(n) : `${n < 0 ? '−' : ''}₹${Number((Math.abs(n) / 100_000).toFixed(2))} L`);
/** What everything needs, rounded up to a figure one would type. */
export const roundUp = (n: number) => Math.ceil(n / 5_000) * 5_000;

/** The money typed in (null = no simulation: one lot of everything) and the lots of each trade; kept in this browser. */
export interface MoneySetting {
  money: number | null;
  lots: number;
}
/** The least money that takes all `trades`. */
export interface Need {
  money: number;
  trades: number;
}
const KEY = 'ar:money';
const MAX_LOTS = 3;

export function useMoney() {
  const [setting, setSetting] = useState<MoneySetting>({ money: null, lots: 1 });
  useEffect(() => {
    const s = load<Partial<MoneySetting>>(KEY, {});
    setSetting({ money: typeof s.money === 'number' && s.money > 0 ? s.money : null, lots: Math.min(MAX_LOTS, Math.max(1, Math.floor(Number(s.lots)) || 1)) });
  }, []);
  const change = (patch: Partial<MoneySetting>) =>
    setSetting((s) => {
      const next = { ...s, ...patch };
      save(KEY, next);
      return next;
    });
  return [setting, change] as const;
}

const typed = (n: number | null) => (n == null ? '' : `₹${n.toLocaleString('en-IN')}`);

export function MoneyControls({ setting, need, onChange }: { setting: MoneySetting; need: Need | null; onChange: (patch: Partial<MoneySetting>) => void }) {
  const [text, setText] = useState('');
  const [bad, setBad] = useState(false);
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setText(typed(setting.money));
  }, [setting.money]);
  return (
    <>
      <label htmlFor="ar-money" className="sm:ml-3">My money</label>
      <input
        id="ar-money"
        value={text}
        inputMode="decimal"
        autoComplete="off"
        placeholder="e.g. 2,50,000"
        aria-invalid={bad}
        aria-describedby="ar-money-error"
        title="All live presets share this money. A trade whose deposit is more than what is free is skipped. Leave it empty to count every trade"
        onFocus={() => (editing.current = true)}
        onChange={(e) => {
          const next = e.target.value;
          const amount = parseMoney(next);
          setText(next);
          setBad(false);
          if (amount != null || !next.trim()) onChange({ money: amount });
        }}
        onBlur={() => {
          editing.current = false;
          if (text.trim() && parseMoney(text) == null) setBad(true);
          else setText(typed(setting.money));
        }}
        className={`${field} w-32 font-semibold ${setting.money != null ? 'border-[#2962ff] text-white' : ''}`}
      />
      <span id="ar-money-error" aria-live="polite" className={bad ? 'text-[#f7a1a8]' : 'sr-only'}>{bad ? 'Type an amount, like 2,50,000 or 2.5 L' : ''}</span>
      {setting.money != null && (
        <>
          <span className="inline-flex items-center gap-2 sm:ml-2">
          <span id="ar-lots">Lots per trade</span>
          <span role="group" aria-labelledby="ar-lots" className="inline-flex overflow-hidden rounded-md border border-[#363a45]">
            {Array.from({ length: MAX_LOTS }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={n === setting.lots}
                onClick={() => onChange({ lots: n })}
                className={`min-h-[34px] min-w-9 border-r border-[#363a45] last:border-r-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#7ea4ff] ${n === setting.lots ? 'bg-[#2962ff]/30 font-semibold text-white' : 'text-[#d1d4dc] hover:bg-[#1e222d]'}`}
              >
                {n}
              </button>
            ))}
          </span>
          </span>
          <button type="button" onClick={() => onChange({ money: null })} title="Count every trade again, one lot each" className={link}>Clear</button>
        </>
      )}
      {need && need.money !== setting.money && (
        <button type="button" onClick={() => onChange({ money: need.money })} title="The least money that takes every trade, if profits are used for later deposits. Click to try it" className={`${link} sm:ml-1`}>
          {lakhs(need.money)} takes all {plural(need.trades, 'trade')}
        </button>
      )}
    </>
  );
}

const H = 210;
const PAD = { l: 8, r: 68, t: 14, b: 26 };
const STEPS = 160;

/** The net by the money one starts with; a click tries that amount. */
export function AmountChart({ sized, need, start, net, onPick }: { sized: SimTrade[]; need: number; start: number; net: number; onPick: (money: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const o = new ResizeObserver(() => setW(Math.max(260, el.clientWidth)));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  const points = useMemo(() => {
    const lo = Math.floor(Math.min(...sized.map((t) => t.deposit)) / 5_000) * 5_000;
    const hi = Math.max(lo + 50_000, need * 1.15);
    return Array.from({ length: STEPS + 1 }, (_, i) => {
      const at = lo + ((hi - lo) * i) / STEPS;
      const run = simulateMoney(sized, at);
      return { at, net: run.end - at, count: run.taken.length };
    });
  }, [sized, need]);
  const [lo, hi] = [points[0]!.at, points.at(-1)!.at];
  const ticks = niceTicks(Math.min(net, ...points.map((p) => p.net)), Math.max(net, ...points.map((p) => p.net)), 3);
  const [bottom, top] = [ticks[0]!, ticks.at(-1)!];
  const x = (v: number) => PAD.l + ((W - PAD.l - PAD.r) * (Math.min(hi, Math.max(lo, v)) - lo)) / (hi - lo);
  const y = (v: number) => PAD.t + ((H - PAD.t - PAD.b) * (top - v)) / (top - bottom || 1);
  const amounts = niceTicks(0, hi, W < 500 ? 4 : 10).filter((v) => v >= lo && v <= hi);
  const near = (e: PointerEvent<SVGSVGElement> | React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.min(STEPS, Math.max(0, Math.round(((((e.clientX - r.left) * W) / r.width - PAD.l) / (W - PAD.l - PAD.r)) * STEPS)));
  };
  const tip = hover == null ? null : points[hover]!;
  const right = x(start) > W * 0.7;
  return (
    <div ref={box} className="ar-equity-wrap">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Net by starting money: ${money(net)} with ${lakhs(start)}, ${money(points.at(-1)!.net)} with ${lakhs(need)} or more, which takes every trade`}
        className="ar-equity cursor-pointer"
        onPointerMove={(e) => setHover(near(e))}
        onPointerLeave={() => setHover(null)}
        onClick={(e) => onPick(Math.round(points[near(e)]!.at / 5_000) * 5_000)}
      >
        {ticks.map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} className={v === 0 ? 'ar-grid-zero' : 'ar-grid'} />
            <text x={W - PAD.r + 8} y={y(v) + 4} className="ar-axis">{lakhs(v)}</text>
          </g>
        ))}
        {amounts.map((v) => <text key={v} x={x(v)} y={H - 6} textAnchor={x(v) < 30 ? 'start' : 'middle'} className="ar-axis">{lakhs(v)}</text>)}
        <line x1={x(need)} x2={x(need)} y1={PAD.t} y2={H - PAD.b} stroke="#9598a1" strokeDasharray="6 4" />
        <text x={x(need) - 6} y={H - PAD.b - 8} textAnchor="end" className="ar-axis">{lakhs(need)} takes every trade</text>
        <path fill="none" className="ar-curve" d={points.map((p, i) => (i ? `H${x(p.at)}V${y(p.net)}` : `M${x(p.at)} ${y(p.net)}`)).join('')} />
        {tip && <circle cx={x(tip.at)} cy={y(tip.net)} r={4} fill="#7ea4ff" />}
        <circle cx={x(start)} cy={y(net)} r={6} fill="#fff" stroke="#131722" strokeWidth={2} />
        <text x={x(start) + (right ? -10 : 10)} y={y(net) + (y(net) > H - PAD.b - 40 ? -12 : 20)} textAnchor={right ? 'end' : 'start'} className="ar-axis ar-axis-strong">You: {money(net)}</text>
      </svg>
      {tip && (
        <div className={`ar-tip ar-tip-below ${x(tip.at) > W * 0.6 ? 'ar-tip-left' : ''}`} style={{ left: `${(x(tip.at) / W) * 100}%`, top: 0 }}>
          <span className="ar-muted">With {lakhs(tip.at)}</span>
          <strong>{money(tip.net)}</strong>
          <span>{tip.count} of {plural(sized.length, 'trade')}</span>
        </div>
      )}
    </div>
  );
}
