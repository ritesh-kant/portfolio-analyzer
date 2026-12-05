'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { BoardResponse, CardData } from '../lib/board/data.server';
import { useMarketRefresh } from '../lib/use-market-refresh';
import { LevelCard } from './level-card';

const G = '#26a69a';
const R = '#ef5350';
const M = '#787b86';

const hhmm = (unix: number) =>
  new Date(unix * 1000).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

/** /board: where the F&O market is moving, phone first. A view of the market, not a list of trades. */
export function BoardView() {
  const [data, setData] = useState<BoardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<'long' | 'short' | 'sectors'>('long');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/board', { cache: 'no-store' });
      const body = (await res.json()) as BoardResponse | { error: string };
      if (!res.ok || 'error' in body)
        throw new Error('error' in body ? body.error : `HTTP ${res.status}`);
      setData(body);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the board');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  const { marketOpen } = useMarketRefresh(load, 60_000);

  return (
    <div className="mx-auto max-w-[1200px] space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-3xl tracking-tight">Board</h1>
          <p className="text-xs text-ink/60">
            Where the F&amp;O market is moving. Not trade picks: the ranking has shown no edge after
            costs.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-ink/60">
          {data ? (
            <span>
              {marketOpen ? 'Live' : 'Market closed'} · as of {hhmm(data.asOf)}
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="rounded-full border border-black/10 bg-panel px-3 py-1 font-medium text-ink/70 shadow-card hover:text-ink disabled:opacity-50"
          >
            {loading ? 'Loading…' : 'Refresh'}
          </button>
        </div>
      </div>

      {error ? (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>
      ) : null}
      {!data && !error ? (
        <p className="text-sm text-ink/60">
          Loading ~220 F&amp;O stocks… the first load takes a few seconds.
        </p>
      ) : null}

      {data ? (
        <div className="space-y-3 rounded-xl bg-[#131722] p-3 text-[#d1d4dc] sm:p-4">
          <Overview data={data} />

          <div className="sticky top-[104px] z-10 -mx-1 flex gap-1 bg-[#131722] px-1 py-1 sm:top-[72px] lg:hidden">
            {(
              [
                ['long', `Long ${data.long.length}`],
                ['short', `Short ${data.short.length}`],
                ['sectors', 'Sectors'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                aria-pressed={tab === id}
                className={`flex-1 rounded-md border px-2 py-1.5 text-xs ${tab === id ? 'border-[#5b9cf6] bg-[#1e222d] text-[#d1d4dc]' : 'border-[#2a2e39] text-[#787b86]'}`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <div className={tab === 'long' ? '' : 'hidden lg:block'}>
              <Column title="Strongest up" color={G} cards={data.long} />
            </div>
            <div className={tab === 'short' ? '' : 'hidden lg:block'}>
              <Column title="Strongest down" color={R} cards={data.short} />
            </div>
          </div>
          <div className={tab === 'sectors' ? 'lg:hidden' : 'hidden'}>
            <Sectors data={data} />
          </div>

          <p className="text-[11px] leading-relaxed text-[#787b86]">
            Strength = today’s move ÷ the stock’s average daily move over ~35 sessions. Zone = the
            last opposite candle before a 5-minute close through a swing (order block); stop = its
            far edge; T1/T2 = the next swing levels. All our definitions, from finished 5-minute
            bars. Tap a card to open it on the chart.
            {data.notes.length ? ` ${data.notes.join(' ')}` : ''}
          </p>
        </div>
      ) : null}
    </div>
  );
}

function Column({ title, color, cards }: { title: string; color: string; cards: CardData[] }) {
  return (
    <section>
      <h2 className="mb-2 hidden text-sm font-medium lg:block" style={{ color }}>
        {title}
      </h2>
      {cards.length ? (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          {cards.map((c) => (
            <LevelCard
              key={c.symbol}
              symbol={c.symbol}
              sub={c.sector}
              side={c.side}
              price={c.price}
              changePct={c.changePct}
              note={`${c.strength.toFixed(1)}× avg move · 5m`}
              closes={c.closes}
              vwap={c.vwap}
              zone={c.zone}
              stop={c.stop}
              t1={c.t1}
              t2={c.t2}
              profile={c.profile}
              href={`/chart?symbol=${encodeURIComponent(`${c.symbol}.NS`)}`}
            />
          ))}
        </div>
      ) : (
        <p className="text-xs text-[#787b86]">No stock on this side moved more than 0.5%.</p>
      )}
    </section>
  );
}

function Overview({ data }: { data: BoardResponse }) {
  const o = data.overview;
  const lead = o.sectors[0];
  const lag = o.sectors[o.sectors.length - 1];
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap gap-1.5 text-xs">
        <Chip>Moved over 1%: {o.trendPct}%</Chip>
        {lead ? (
          <Chip color={lead.changePct >= 0 ? G : R}>
            Leading: {lead.name} {signed(lead.changePct)}
          </Chip>
        ) : null}
        {lag ? (
          <Chip color={lag.changePct >= 0 ? G : R}>
            Lagging: {lag.name} {signed(lag.changePct)}
          </Chip>
        ) : null}
      </div>
      <div>
        <div className="flex h-1.5 overflow-hidden rounded">
          <div style={{ width: `${(o.up / Math.max(1, o.total)) * 100}%`, background: G }} />
          <div className="flex-1" style={{ background: R }} />
        </div>
        <div className="mt-1 flex justify-between text-xs">
          <span style={{ color: G }}>Up {o.up}</span>
          <span className="text-[#787b86]">{o.total} F&amp;O stocks</span>
          <span style={{ color: R }}>Down {o.down}</span>
        </div>
      </div>
      <DotStrip dots={data.dots} />
      <div className="hidden lg:block">
        <Sectors data={data} />
      </div>
    </section>
  );
}

function DotStrip({ dots }: { dots: [string, number][] }) {
  // drawn at the container's own pixel width (not a scaled viewBox), so 11px text stays 11px on a phone
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(652);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) =>
      setWidth(Math.max(300, Math.round(e!.contentRect.width))),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const half = width / 2 - 26;
  const X = (c: number) => width / 2 + (Math.max(-5, Math.min(5, c)) / 5) * half;
  // bin width tracks the space: about one dot column per 6px
  const step = Math.max(0.2, Math.ceil((10 / ((2 * half) / 6)) * 20) / 20);
  const Y0 = 78;
  const sorted = [...dots].sort((a, b) => b[1] - a[1]);
  const named = new Set([...sorted.slice(0, 3), ...sorted.slice(-3)].map((d) => d[0]));
  const stack = new Map<number, number>();
  // labels near each other on the same side step outward one line each, so names never print on top of one another
  const placed: { x: number; up: boolean }[] = [];
  const labelStep = (x: number, up: boolean) => {
    const level = placed.filter((p) => p.up === up && Math.abs(p.x - x) < 70).length;
    placed.push({ x, up });
    return level * 13;
  };
  return (
    <div ref={ref}>
      <svg
        viewBox={`0 0 ${width} 160`}
        width={width}
        height={160}
        className="block w-full"
        role="img"
        aria-label="Every F&O stock by today's % change"
      >
        <line x1={20} x2={width - 20} y1={Y0} y2={Y0} stroke="#2a2e39" />
        {[-4, -2, 0, 2, 4].map((p) => (
          <g key={p}>
            <line x1={X(p)} x2={X(p)} y1={Y0 - 3} y2={Y0 + 3} stroke="#363a45" />
            <text x={X(p)} y={156} fill={M} fontSize={11} textAnchor="middle">
              {p > 0 ? '+' : ''}
              {p}%
            </text>
          </g>
        ))}
        {dots.map(([sym, c]) => {
          const b = Math.round(c / step);
          const k = stack.get(b) ?? 0;
          stack.set(b, k + 1);
          if (k > 12 && !named.has(sym)) return null;
          const cx = X(b * step);
          const cy = c >= 0 ? Y0 - 6 - Math.min(k, 12) * 5.4 : Y0 + 6 + Math.min(k, 12) * 5.4;
          const fill = Math.abs(c) < 0.5 ? '#4a4e59' : c > 0 ? G : R;
          return (
            <g key={sym}>
              <circle cx={cx} cy={cy} r={2.3} fill={fill}>
                <title>{`${sym} ${signed(c)}`}</title>
              </circle>
              {named.has(sym) ? (
                <>
                  <circle cx={cx} cy={cy} r={5} fill="none" stroke="#d1d4dc" strokeWidth={1.2} />
                  <text
                    x={Math.max(30, Math.min(width - 30, cx))}
                    y={
                      c > 0
                        ? Math.max(11, cy - 9 - labelStep(cx, true))
                        : Math.min(146, cy + 16 + labelStep(cx, false))
                    }
                    fill="#d1d4dc"
                    fontSize={11}
                    textAnchor="middle"
                  >
                    {sym}
                  </text>
                </>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function Sectors({ data }: { data: BoardResponse }) {
  return (
    <div className="grid gap-x-6 gap-y-0.5 border-t border-[#2a2e39] pt-2 sm:grid-cols-2">
      {data.overview.sectors.map((s) => (
        <div
          key={s.name}
          className="grid grid-cols-[110px_52px_1fr_40px] items-center gap-2 py-1 text-xs"
        >
          <span className="truncate">{s.name}</span>
          <span className="text-right tabular-nums" style={{ color: s.changePct >= 0 ? G : R }}>
            {signed(s.changePct)}
          </span>
          <div className="flex h-1.5 overflow-hidden rounded">
            <div
              style={{ width: `${(s.up / Math.max(1, s.up + s.down)) * 100}%`, background: G }}
            />
            <div className="flex-1" style={{ background: R }} />
          </div>
          <span className="text-[11px] text-[#787b86]">
            {s.up}/{s.up + s.down}
          </span>
        </div>
      ))}
    </div>
  );
}

function Chip({ children, color }: { children: React.ReactNode; color?: string }) {
  return (
    <span
      className="rounded border border-[#2a2e39] bg-[#1e222d] px-2 py-0.5"
      style={{ color: color ?? '#d1d4dc' }}
    >
      {children}
    </span>
  );
}

const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`;
