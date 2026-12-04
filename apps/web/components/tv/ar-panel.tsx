'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ArMarket, AvrDay, Bias, EnvironmentRead, RangeFib } from '../../lib/tv/ar';
import { type ArStrategyCfg, type ArStrategyResult, type ArTrade, type CheckState, STEPS, arSummary } from '../../lib/tv/ar-strategy';
import type { GammaDiff } from '../../lib/tv/ar-gamma-diff';
import type { StackZone } from '../../lib/tv/stacked-imbalance';
import { wallClock } from '../../lib/tv/timeframes';
import { load, save } from '../../lib/tv/storage';
import type { CostBreakdown } from '../../lib/tv/strategy-tester';

const WIDTH_KEY = 'tv.arPanelWidth';
const MIN_WIDTH = 220;
const MAX_WIDTH = 640;
const DEFAULT_WIDTH = 256;
const clampWidth = (w: number) => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(w)));

/** What the panel reads from the chart's AR state (tv-chart.tsx `arState`). */
export interface ArPanelState {
  prefer: Bias;
  ladder: { label: string; bias: Bias | null }[];
  env: EnvironmentRead | null;
  fib: RangeFib | null;
  avr: AvrDay[];
  dailyMissing: boolean;
  /** The chart's market (sessions, window, clock); absent = US. */
  market?: ArMarket;
  /** "Asia Range Levels" is on but the market has no overnight Asia session (NSE). */
  avrNA?: boolean;
  /** "Stacked Imbalances" on: its zones, and how many candles had a footprint (from ticks: `ticks`). */
  stack?: { zones: StackZone[]; showUsed: boolean; covered: number; ticks: number } | null;
  /** The strategy's run, when "AR Strategy" is on. */
  strat: ArStrategyResult | null;
  /** Range Fib Zone draws the "dark pool decoder" stand-in box. */
  decoder?: boolean;
  /** AR Strategy on: how many gamma snapshots are on file (`pnpm bt:gex`). */
  gamma?: { snapshots: number } | null;
  /** AR Strategy on: its gamma setting, and what gamma changes against the other setting (null without snapshots). */
  gammaMode?: ArStrategyCfg['gamma'] | null;
  gammaEffect?: GammaDiff | null;
}

const MARK: Record<CheckState, { glyph: string; color: string }> = {
  pass: { glyph: '✓', color: '#089981' },
  warn: { glyph: '△', color: '#ffb74d' },
  fail: { glyph: '✕', color: '#f23645' },
  wait: { glyph: '…', color: '#787b86' },
};

/** "HH:MM" of a wall-clock timestamp (the chart's exchange-time seconds). */
const hhmm = (wall: number | undefined) => (wall == null ? '' : new Date(wall * 1000).toISOString().slice(11, 16));
const mmdd = (wall: number | undefined) => (wall == null ? '' : new Date(wall * 1000).toISOString().slice(5, 10));

/** γ after a trade that had a gamma snapshot: bright when it was at most 60 min old at the confirmation, dim when older. */
function GammaMark({ t }: { t: ArTrade }) {
  if (!t.gamma) return null;
  return <span style={{ color: t.gamma.fresh ? GAMMA_FRESH : GAMMA_OLD }}> γ</span>;
}
const GAMMA_FRESH = '#b388ff';
const GAMMA_OLD = '#6c6390';
/** The tooltip line for a trade's gamma: when its snapshot was read and whether the strategy used its levels. */
function gammaTip(t: ArTrade, times: number[], chartSecs: number, displayTz: string): string {
  const g = t.gamma;
  if (!g) return 'Gamma: no snapshot covered this trade (none recorded within 4 days before it)';
  const close = (times[t.confirmIndex] ?? 0) + chartSecs;
  const read = wallClock(g.asOf, displayTz);
  const age = Math.max(0, Math.round((close - read) / 60));
  const ageText = age >= 120 ? `${Math.round(age / 60)} h` : `${age} min`;
  return `Gamma: snapshot read ${mmdd(read)} ${hhmm(read)}, ${ageText} before the confirmation close · ${g.regime} gamma${
    g.fresh ? ' · current (60 min or less)' : ' · older than 60 min'
  }${g.at ? ` · taken at ${g.at}` : ''}${g.level ? ` · target ${g.level}` : ''}\nClick: the chart shows this snapshot's levels`;
}

const UP = '#089981';
const DOWN = '#f23645';
const MUTED = '#787b86';
const OPEN_KEY = 'tv:arPanelOpen';

function readOpen(): boolean {
  try {
    return localStorage.getItem(OPEN_KEY) !== '0';
  } catch {
    return true;
  }
}

const biasText: Record<Bias, string> = { bull: 'up', bear: 'down', neutral: 'mixed' };
const biasColor = (b: Bias | null) => (b === 'bull' ? UP : b === 'bear' ? DOWN : MUTED);
const biasArrow = (b: Bias | null) => (b === 'bull' ? '▲' : b === 'bear' ? '▼' : b === 'neutral' ? '◆' : '–');

const ENV: Record<EnvironmentRead['env'], { name: string; color: string; fits: string }> = {
  expansion: {
    name: 'Trending (expansion)',
    color: UP,
    fits: 'Continuation setups work best: buy pullbacks in an uptrend, sell rallies in a downtrend. Fades only at extreme levels.',
  },
  rotation: {
    name: 'Ranging (rotation)',
    color: '#ffb74d',
    fits: 'Fade the edges of the range. Breakouts tend to fail.',
  },
  compression: {
    name: 'Choppy (compression)',
    color: DOWN,
    fits: 'Most setups lose here: small moves, frequent stop-outs. His rule: don’t trade.',
  },
};

const STATUS: Record<RangeFib['status'], { text: string; color: string }> = {
  waiting: { text: 'waiting for price to reach the zone', color: MUTED },
  'in zone': { text: 'price is in the zone now: watch order flow for confirmation', color: '#ffb74d' },
  reacted: { text: 'touched the zone and bounced', color: UP },
  'target hit': { text: 'touched the zone, then reached the target', color: UP },
  invalidated: { text: 'a candle closed past 0.886: idea cancelled, expect the 1.1 level', color: DOWN },
  extended: { text: 'price ran past the swing before retracing: a new leg is forming', color: MUTED },
};

/** Where price sits against the latest Asia-range levels, in words. */
function avrPosition(day: AvrDay, price: number): string {
  if (price <= day.asia.high && price >= day.asia.low) return 'inside the Asia range';
  const up = price > day.asia.high;
  const levels = day.levels.filter((l) => l.side === (up ? 'up' : 'down'));
  let passed = 'Asia ' + (up ? 'high' : 'low');
  for (const l of levels) {
    const reached = up ? price >= l.lo : price <= l.hi;
    if (reached) passed = l.label;
  }
  return `${up ? 'above' : 'below'} Asia, past ${passed}`;
}

export function ArPanel({
  state,
  price,
  decimals,
  hoverIndex,
  times,
  displayTz,
  onFocusTrade,
  onGoTo,
  minVolume,
  onMinVolume,
  auto,
  onTradeGamma,
  gammaPin,
  chartSecs = 300,
  tradeMoney,
}: {
  state: ArPanelState;
  price: number | undefined;
  decimals: number;
  /** Candle under the crosshair: the checklist shows that candle instead of the latest. */
  hoverIndex: number | null;
  /** Wall-clock time of each candle, for labels. */
  times: number[];
  /** The chart's display time zone (the clock setting), for times that are not a candle's. */
  displayTz: string;
  onFocusTrade: (id: number | null) => void;
  onGoTo: (index: number) => void;
  /** AR Strategy on: its low-volume threshold (0 = off), shared by every chart; null hides the control. */
  minVolume?: number | null;
  onMinVolume?: (n: number) => void;
  /** The AR auto paper trader (NIFTY futures, ar-trader/): its status line and on/off switch. */
  auto?: { text: string; tone: 'ok' | 'warn' | 'off'; enabled: boolean | null; onToggle: (v: boolean) => void; title?: string };
  /** A trade was clicked: show the gamma levels of its snapshot on the chart (or clear them when it had none). */
  onTradeGamma?: (t: ArTrade) => void;
  /** The gamma levels the chart is showing for a clicked trade, and how to clear them. */
  gammaPin?: { text: string; stale: boolean; onClear: () => void } | null;
  /** The chart's candle length in seconds (a candle's close = its time + this). */
  chartSecs?: number;
  /** A trade's money at the Strategy Tester's costs (size, gross, every charge, net); null when it cannot be priced. */
  tradeMoney?: (t: ArTrade) => TradeMoneyView | null;
}) {
  const [open, setOpenState] = useState(readOpen);
  /** A trade clicked in the list: the checklist shows its confirmation candle until the cursor is on the chart. */
  const [pinnedTrade, setPinnedTrade] = useState<number | null>(null);
  /** The trade whose money breakdown is open (₹ button or double-click on its row). */
  const [moneyOpen, setMoneyOpen] = useState<number | null>(null);
  /** The pin icon on a trade: the checklist stays on that trade while you move around the chart. */
  const [locked, setLocked] = useState(false);
  // Drag the left edge to resize (moving left widens it); the width is remembered. Double-click resets.
  const [width, setWidth] = useState(() => clampWidth(load<number>(WIDTH_KEY, DEFAULT_WIDTH)));
  const [dragging, setDragging] = useState(false);
  const widthRef = useRef(width);
  widthRef.current = width;
  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = widthRef.current;
    setDragging(true);
    const move = (ev: MouseEvent) => setWidth(clampWidth(startWidth + (startX - ev.clientX)));
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      setDragging(false);
      save(WIDTH_KEY, widthRef.current);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };
  const setOpen = (v: boolean) => {
    setOpenState(v);
    try {
      localStorage.setItem(OPEN_KEY, v ? '1' : '0');
    } catch {
      /* private window */
    }
  };
  const fmt = (p: number) => p.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  const env = state.env ? ENV[state.env.env] : null;
  const day = state.avr[state.avr.length - 1];

  if (!open) {
    return (
      <aside data-tv-ui className="flex w-7 shrink-0 flex-col items-center border-l border-[#2a2e39] bg-[#131722]">
        <button
          type="button"
          onClick={() => setOpen(true)}
          title="Show the AR model panel"
          className="mt-2 flex flex-col items-center gap-2 rounded px-1 py-2 text-[11px] text-[#787b86] hover:bg-[#2a2e39] hover:text-[#d1d4dc]"
        >
          <span>◂</span>
          <span className="[writing-mode:vertical-rl]">
            AR ·{' '}
            <span style={{ color: biasColor(state.prefer) }}>trend {biasText[state.prefer]}</span>
          </span>
        </button>
      </aside>
    );
  }

  const section = 'border-t border-[#2a2e39] px-2.5 py-2';
  const head = 'mb-1 text-[10px] font-semibold uppercase tracking-wide text-[#787b86]';
  const strat = state.strat;
  const pinned = pinnedTrade != null ? (strat?.trades.find((t) => t.id === pinnedTrade) ?? null) : null;
  const lockedOn = locked && pinned != null && !!strat?.reads[pinned.confirmIndex];
  const hovering = !lockedOn && hoverIndex != null && !!strat?.reads[hoverIndex];
  const readIndex = strat
    ? hovering
      ? hoverIndex!
      : pinned && strat.reads[pinned.confirmIndex]
        ? pinned.confirmIndex
        : strat.reads.length - 1
    : -1;
  const showingPin = !hovering && pinned != null && readIndex === pinned.confirmIndex;
  const read = strat?.reads[readIndex];
  const skipHere = strat?.skips.filter((k) => k.index === readIndex) ?? [];
  const tradeHere = read?.tradeId != null ? strat?.trades.find((t) => t.id === read.tradeId) : null;
  const sum = strat ? arSummary(strat.trades) : null;
  const fmtR = (r: number | null) => (r == null ? '—' : `${r >= 0 ? '+' : ''}${r.toFixed(2)}R`);
  return (
    <div className="relative flex shrink-0" style={{ width }} data-tv-ui>
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize AR model panel"
      title="Drag to resize · double-click to reset"
      onMouseDown={startResize}
      onDoubleClick={() => {
        setWidth(DEFAULT_WIDTH);
        save(WIDTH_KEY, DEFAULT_WIDTH);
      }}
      className={`absolute -left-[3px] top-0 z-20 h-full w-[6px] cursor-col-resize transition-colors hover:bg-[#2962ff]/60 ${
        dragging ? 'bg-[#2962ff]/80' : ''
      }`}
    />
    {dragging ? <div className="fixed inset-0 z-50 cursor-col-resize" /> : null}
    <aside
      data-tv-ui
      className="w-full min-w-0 select-none overflow-y-auto border-l border-[#2a2e39] bg-[#131722] text-[11px] text-[#b2b5be]"
    >
      <div className="flex items-center justify-between px-2.5 py-2">
        <span className="font-semibold text-[#d1d4dc]">
          AR model
          <span className="ml-1.5 font-normal text-[#787b86]">location, not entries</span>
        </span>
        <button
          type="button"
          onClick={() => setOpen(false)}
          title="Hide the AR model panel"
          className="rounded px-1 text-[#787b86] hover:bg-[#2a2e39] hover:text-[#d1d4dc]"
        >
          ▸
        </button>
      </div>

      {minVolume != null && onMinVolume ? (
        <label
          className="flex items-center justify-between gap-2 border-t border-[#2a2e39] px-2.5 py-1.5 text-[#b2b5be]"
          title={
            'His "low participation": no trade when the last 30 minutes traded less than this × the usual volume for ' +
            'that time of day (median of the previous 20 days). The number is ours; he gives none. 0 = off. ' +
            'Applies to every chart.'
          }
        >
          <span>
            Low volume below <span className="text-[#787b86]">× usual · 0 = off · all charts</span>
          </span>
          <input
            type="number"
            min={0}
            max={3}
            step={0.1}
            value={minVolume}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (e.target.value !== '' && Number.isFinite(n) && n >= 0) onMinVolume(Math.min(3, n));
            }}
            className="w-14 rounded border border-[#363a45] bg-[#131722] px-1.5 py-0.5 text-right tabular-nums text-[#d1d4dc] outline-none focus:border-[#2962ff]"
          />
        </label>
      ) : null}

      {auto ? (
        <div
          className="flex items-center justify-between gap-2 border-t border-[#2a2e39] px-2.5 py-1.5"
          title={
            auto.title ??
            'The AR auto paper trader: an always-on process that runs this strategy on NIFTY futures (front month) with the ' +
              'settings above and paper-trades it (account "AR auto" in the Paper Trading panel). Off = no new orders; an ' +
              'open trade is still managed to its exit.'
          }
        >
          <span className="min-w-0">
            <span className="text-[#b2b5be]">Auto paper: </span>
            <span style={{ color: auto.tone === 'ok' ? '#089981' : auto.tone === 'warn' ? '#ff9800' : '#787b86' }}>{auto.text}</span>
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={!!auto.enabled}
            disabled={auto.enabled == null}
            onClick={() => auto.onToggle(!auto.enabled)}
            className={`relative h-4 w-7 shrink-0 rounded-full transition-colors disabled:opacity-40 ${auto.enabled ? 'bg-[#2962ff]' : 'bg-[#363a45]'}`}
            title={auto.enabled ? 'Auto paper trading is on: click to stop new orders' : 'Auto paper trading is off: click to let the service place orders'}
          >
            <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${auto.enabled ? 'left-3.5' : 'left-0.5'}`} />
          </button>
        </div>
      ) : null}

      {strat && read ? (
        <div className={section}>
          <div className={head}>
            Checklist · {mmdd(times[readIndex])} {hhmm(times[readIndex])}{' '}
            <span className="normal-case tracking-normal">
              {hovering
                ? '(candle under the cursor)'
                : lockedOn
                  ? `(locked to the ${mmdd(times[pinned.entryIndex])} ${hhmm(times[pinned.entryIndex])} trade)`
                  : showingPin
                    ? '(the clicked trade’s confirmation candle)'
                    : '(latest candle)'}
            </span>
            {lockedOn ? (
              <button
                type="button"
                onClick={() => setLocked(false)}
                title="Unlock: the checklist follows the cursor again"
                className="ml-1 rounded px-1 normal-case tracking-normal text-[#2962ff] hover:bg-[#2a2e39]"
              >
                unlock ×
              </button>
            ) : showingPin ? (
              <button
                type="button"
                onClick={() => setPinnedTrade(null)}
                title="Back to the latest candle"
                className="ml-1 rounded px-1 normal-case tracking-normal text-[#2962ff] hover:bg-[#2a2e39]"
              >
                latest ×
              </button>
            ) : null}
          </div>
          <ul className="space-y-1">
            {STEPS.map((s, n) => {
              const c = read.checks[s.key];
              return (
                <li key={s.key} className="flex gap-1.5 leading-snug">
                  <span className="w-3 shrink-0 text-center font-semibold" style={{ color: MARK[c.state].color }}>
                    {MARK[c.state].glyph}
                  </span>
                  <span>
                    <span className="text-[#d1d4dc]">
                      {n + 1} {s.label}
                    </span>{' '}
                    {c.lines ? (
                      <>
                        {c.lines.map((l, j) => (
                          <span key={j} className="flex gap-1.5">
                            <span className="w-3 shrink-0 text-center font-semibold" style={{ color: MARK[l.state].color }}>
                              {MARK[l.state].glyph}
                            </span>
                            <span className="text-[#9598a1]">{l.text}</span>
                          </span>
                        ))}
                        {c.detail ? <span className="block pl-[18px] text-[#787b86]">{c.detail}</span> : null}
                      </>
                    ) : (
                      <span className="text-[#9598a1]">{c.text}</span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
          {state.gamma ? (
            <div
              className="mt-1 flex gap-1.5 leading-snug"
              title="From the newest recorded gamma snapshot read before this candle closed (pnpm bt:gex), from the nearest expiry as on his screen unless set otherwise. Above the flip: positive gamma (he takes profit quickly, skips breakouts); below: negative (hold toward the next major level). Transition: between the flip and the band's edge either side of it."
            >
              <span className="w-3 shrink-0 text-center" style={{ color: read.gamma ? (read.gamma.regime === 'positive' ? UP : DOWN) : MUTED }}>
                γ
              </span>
              <span className="text-[#9598a1]">
                {read.gamma
                  ? `${(read.gamma.zone ?? read.gamma.regime).replace(/^./, (c) => c.toUpperCase())}${(read.gamma.zone ?? '').includes('transition') ? '' : ' gamma'}: ${
                      read.gamma.flip != null
                        ? `${read.gamma.regime === 'positive' ? 'above' : 'below'} the flip ${fmt(read.gamma.flip)}`
                        : 'no flip in range (net GEX sign)'
                    }${read.gamma.scope === 'nearest' ? ' · nearest expiry' : ''} · snapshot ${mmdd(wallClock(read.gamma.asOf, displayTz))}`
                  : state.gamma.snapshots
                    ? 'Gamma: no snapshot covers this candle (recording started later, or it is over 4 days old)'
                    : 'Gamma: no snapshots recorded for this symbol (pnpm bt:gex)'}
              </span>
            </div>
          ) : null}
          {read.keyLevels ? (
            <div
              className="mt-1 flex gap-1.5 leading-snug"
              title="His one or two levels planned before the open: the session's first fresh gamma snapshot picks the major levels with the most labels (then the nearest to price). Only these are gamma locations today; the others are still targets."
            >
              <span className="w-3 shrink-0 text-center" style={{ color: GAMMA_FRESH }}>
                ◆
              </span>
              <span className="text-[#9598a1]">
                Key levels today: <span className="text-[#d1d4dc]">{read.keyLevels.names.join(' · ')}</span> (picked at{' '}
                {new Date(wallClock(read.keyLevels.time, displayTz) * 1000).toISOString().slice(11, 16)})
              </span>
            </div>
          ) : null}
          {skipHere.map((k, n) => (
            <div key={n} className="mt-1 rounded bg-[#2a2e39] px-1.5 py-1 leading-snug text-[#b2b5be]">
              ✕ Skipped {k.dir}: {k.reason}
            </div>
          ))}
          {tradeHere ? (
            <div className="mt-1 rounded bg-[#1e222d] px-1.5 py-1 leading-snug">
              In a {tradeHere.dir} from {fmt(tradeHere.entry)} · stop {fmt(tradeHere.stop)} · target {fmt(tradeHere.target)}
            </div>
          ) : null}
        </div>
      ) : null}

      {strat && sum ? (
        <div className={section}>
          <div className={head}>Trades on this chart · before costs</div>
          {sum.trades ? (
            <div className="mb-1.5 grid grid-cols-3 gap-1 text-center tabular-nums">
              <div className="rounded bg-[#1e222d] py-1">
                <div className="text-[13px] text-[#d1d4dc]">{sum.trades}</div>
                <div className="text-[10px] text-[#787b86]">
                  trades · {Math.round((100 * sum.wins) / sum.trades)}% won
                </div>
              </div>
              <div className="rounded bg-[#1e222d] py-1">
                <div className="text-[13px]" style={{ color: sum.points >= 0 ? UP : DOWN }}>
                  {sum.points >= 0 ? '+' : ''}
                  {fmt(sum.points)}
                </div>
                <div className="text-[10px] text-[#787b86]">points</div>
              </div>
              <div className="rounded bg-[#1e222d] py-1">
                <div className="text-[13px] text-[#d1d4dc]">{fmtR(sum.medianR)}</div>
                <div className="text-[10px] text-[#787b86]">median · avg {fmtR(sum.avgR)}</div>
              </div>
            </div>
          ) : (
            <div className="mb-1 text-[#787b86]">No finished trades in the loaded candles yet.</div>
          )}
          <ul className="max-h-40 space-y-0.5 overflow-y-auto">
            {[...strat.trades].reverse().slice(0, 30).map((t) => (
              <li
                key={t.id}
                className={`group flex items-center rounded hover:bg-[#2a2e39] ${pinned?.id === t.id ? 'bg-[#2a2e39]' : ''} ${
                  lockedOn && pinned?.id === t.id ? 'ring-1 ring-[#2962ff]' : ''
                }`}
              >
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center justify-between px-1 py-0.5 text-left tabular-nums"
                  onMouseEnter={() => onFocusTrade(t.id)}
                  onMouseLeave={() => onFocusTrade(null)}
                  onClick={() => {
                    setPinnedTrade(t.id);
                    onGoTo(t.entryIndex);
                    onTradeGamma?.(t);
                  }}
                  onDoubleClick={() => setMoneyOpen((cur) => (cur === t.id ? null : t.id))}
                  title={[
                    t.warnings.length ? `Taken with warnings:\n${t.warnings.join('\n')}` : 'All four steps passed',
                    t.stack ? `Stacked-imbalance zone at the fill: ${t.stack === 'zone' ? 'yes' : t.stack === 'none' ? 'no' : 'no footprint data'}` : '',
                    t.flow
                      ? `Order flow (${t.flow.source === 'ticks' ? 'recorded ticks' : 'estimated footprint'}): absorption ${t.flow.volRatio.toFixed(1)}× volume, flip ${Math.round(t.flow.flipShare * 100)}% of volume`
                      : '',
                    t.entryRule === 'lvn' ? 'Filled at the confirmation candle’s LVN' : '',
                    strat.trades.some((x) => x.gamma) || state.gamma?.snapshots ? gammaTip(t, times, chartSecs, displayTz) : '',
                  ]
                    .filter(Boolean)
                    .join('\n')}
                >
                  <span>
                    <span style={{ color: t.dir === 'long' ? UP : DOWN }}>{t.dir === 'long' ? '▲' : '▼'}</span>{' '}
                    {mmdd(times[t.entryIndex])} {hhmm(times[t.entryIndex])}
                    {t.warnings.length ? <span className="text-[#ffb74d]"> △</span> : null}
                    {t.stack === 'zone' ? <span className="text-[#4db6ac]"> ≡</span> : null}
                    <GammaMark t={t} />
                  </span>
                  <span>
                    <span className="text-[#787b86]">{t.outcome} </span>
                    <span style={{ color: t.r == null ? MUTED : t.r >= 0 ? UP : DOWN }}>{fmtR(t.r)}</span>
                  </span>
                </button>
                {tradeMoney ? (
                  <button
                    type="button"
                    aria-pressed={moneyOpen === t.id}
                    title="Money breakdown: size, gross, every charge, net (or double-click the trade)"
                    onClick={() => setMoneyOpen((cur) => (cur === t.id ? null : t.id))}
                    className={`shrink-0 px-1 py-0.5 text-[11px] ${
                      moneyOpen === t.id
                        ? 'text-[#2962ff]'
                        : 'text-[#5d606b] opacity-0 hover:text-[#d1d4dc] focus-visible:opacity-100 group-hover:opacity-100'
                    }`}
                  >
                    ₹
                  </button>
                ) : null}
                <button
                  type="button"
                  aria-pressed={lockedOn && pinned?.id === t.id}
                  title={
                    lockedOn && pinned?.id === t.id
                      ? 'Unlock: the checklist follows the cursor again'
                      : 'Lock the checklist on this trade while you move around the chart'
                  }
                  onClick={() => {
                    if (lockedOn && pinned?.id === t.id) {
                      setLocked(false);
                      return;
                    }
                    setPinnedTrade(t.id);
                    setLocked(true);
                    onGoTo(t.entryIndex);
                    onTradeGamma?.(t);
                  }}
                  className={`shrink-0 px-1 py-0.5 ${
                    lockedOn && pinned?.id === t.id
                      ? 'text-[#2962ff]'
                      : 'text-[#5d606b] opacity-0 hover:text-[#d1d4dc] focus-visible:opacity-100 group-hover:opacity-100'
                  }`}
                >
                  <svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                    <path d="M10.5 1.5 14.5 5.5 13 6l-2.5 2.5.5 3.5-1 1-3-3-4 4.5-1-1L6.5 9l-3-3 1-1 3.5.5L10.5 3z" />
                  </svg>
                </button>
              </li>
            ))}
          </ul>
          {moneyOpen != null && tradeMoney
            ? (() => {
                const t = strat.trades.find((x) => x.id === moneyOpen);
                return t ? <TradeMoneyBox t={t} m={tradeMoney(t)} times={times} decimals={decimals} onClose={() => setMoneyOpen(null)} /> : null;
              })()
            : null}
          {gammaPin ? (
            <div className="mt-1 flex items-center justify-between gap-1 rounded bg-[#1e222d] px-1.5 py-1 text-[11px]">
              <span style={{ color: gammaPin.stale ? GAMMA_OLD : GAMMA_FRESH }}>γ</span>
              <span className="min-w-0 flex-1 text-[#b2b5be]">{gammaPin.text}</span>
              <button type="button" onClick={gammaPin.onClear} className="shrink-0 px-1 text-[#787b86] hover:text-[#d1d4dc]" title="Remove these gamma lines">
                ✕
              </button>
            </div>
          ) : null}
          <div className="mt-1 text-[10px] leading-snug text-[#5d606b]">
            {strat.trades.some((x) => x.gamma) ? (
              <>
                <span style={{ color: GAMMA_FRESH }}>γ</span> gamma snapshot 60 min old or less,{' '}
                <span style={{ color: GAMMA_OLD }}>γ</span> older, none = no snapshot; click a trade to draw its
                levels.{' '}
              </>
            ) : null}
            {strat.skips.length} setups skipped (✕ on the chart; hover one to read why).{' '}
            Confirmation reads the footprint (selling or buying at the level fails, then the delta flips): only
            footprints from recorded ticks confirm, unless the AR settings also allow 1-minute estimates (exploration;
            those trades are marked est.).{' '}
            Costs, drawdown and A/B comparisons: Strategy Tester (bottom bar).
          </div>
        </div>
      ) : null}

      {strat && state.gammaEffect ? (
        <GammaEffect
          d={state.gammaEffect}
          on={state.gammaMode !== 'off'}
          times={times}
          fmtR={fmtR}
          section={section}
          head={head}
          onGoTo={onGoTo}
          onTradeGamma={onTradeGamma}
        />
      ) : null}

      {state.ladder.length ? (
        <div className={section}>
          <div className={head}>1 · Trend (market structure)</div>
          <div className="mb-1 flex gap-1.5">
            {state.ladder.map((r) => (
              <span
                key={r.label}
                className="flex-1 rounded bg-[#1e222d] py-1 text-center"
                title={r.bias ? `${r.label}: ${biasText[r.bias]} (last swing high and low)` : `${r.label}: finer than this chart`}
              >
                <span className="text-[#787b86]">{r.label} </span>
                <span style={{ color: biasColor(r.bias) }}>{biasArrow(r.bias)}</span>
              </span>
            ))}
          </div>
          <div className="leading-snug">
            Trend {biasText[state.prefer]}:{' '}
            {state.prefer === 'bull'
              ? 'look for longs in discount only.'
              : state.prefer === 'bear'
                ? 'look for shorts in premium only.'
                : 'no clear direction, so either side, with care.'}
          </div>
        </div>
      ) : null}

      {state.env && env ? (
        <div className={section}>
          <div className={head}>1 · Environment</div>
          <div className="font-semibold" style={{ color: env.color }}>
            {env.name}
          </div>
          <div className="mt-0.5 leading-snug">{env.fits}</div>
          <div
            className="mt-1 text-[10px] text-[#5d606b]"
            title="Our definition (he gives no numbers): efficiency = net move ÷ path over the window; range = window range ÷ its usual size."
          >
            efficiency {state.env.efficiency.toFixed(2)} · range {state.env.rangeRatio.toFixed(2)}× usual
          </div>
        </div>
      ) : null}

      {state.fib ? (
        <div className={section}>
          <div className={head}>2 · Location (range fib zone)</div>
          <div className="font-semibold" style={{ color: state.fib.dir === 'up' ? UP : DOWN }}>
            {state.fib.dir === 'up' ? 'Discount zone → long idea' : 'Premium zone → short idea'}
          </div>
          <div className="mt-0.5 leading-snug" style={{ color: STATUS[state.fib.status].color }}>
            {STATUS[state.fib.status].text}
          </div>
          <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 tabular-nums">
            <dt className="text-[#787b86]">Zone</dt>
            <dd className="text-right">
              {fmt(state.fib.zoneBottom)} – {fmt(state.fib.zoneTop)}
            </dd>
            {state.decoder ? (
              <>
                <dt className="text-[#787b86]" title="Stand-in for his private dark pool decoder: 0.62 / 0.75 / 0.81 of the leg, the median of five boxes measured off his screen. Not his formula.">
                  Decoder 1 · 2 · 3 (fitted)
                </dt>
                <dd className="text-right">
                  {fmt(state.fib.decoder.near)} · {fmt(state.fib.decoder.mid)} · {fmt(state.fib.decoder.far)}
                </dd>
              </>
            ) : null}
            <dt className="text-[#787b86]">Target</dt>
            <dd className="text-right">{fmt(state.fib.target)}</dd>
            <dt className="text-[#787b86]">Cancel if close past</dt>
            <dd className="text-right">{fmt(state.fib.invalidation)}</dd>
            {price != null ? (
              <>
                <dt className="text-[#787b86]">Price</dt>
                <dd className="text-right">{fmt(price)}</dd>
              </>
            ) : null}
          </dl>
          {state.fib.outsideValue != null ? (
            <div className="mt-1 leading-snug" style={{ color: state.fib.outsideValue ? UP : '#ffb74d' }}>
              {state.fib.outsideValue
                ? `✓ zone is outside value (${state.fib.dir === 'up' ? 'below VAL' : 'above VAH'}), as he requires`
                : `△ zone overlaps the value area: weaker location`}
            </div>
          ) : null}
        </div>
      ) : null}

      {state.avrNA ? (
        <div className={section}>
          <div className={head}>3 · Path (Asia range)</div>
          <div className="leading-snug text-[#787b86]">
            Not used on NSE: the levels hang off the overnight Asia session, and NSE only trades 09:15–15:30 India
            time. The strategy’s Path step is skipped (shown as a warning).
          </div>
        </div>
      ) : null}

      {day || state.dailyMissing ? (
        <div className={section}>
          <div className={head}>3 · Path (Asia range)</div>
          {day ? (
            <>
              <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 tabular-nums">
                <dt className="text-[#787b86]">Asia high / low</dt>
                <dd className="text-right">
                  {fmt(day.asia.high)} / {fmt(day.asia.low)}
                </dd>
                <dt className="text-[#787b86]">Daily ATR 20</dt>
                <dd className="text-right">{fmt(day.atr)}</dd>
                <dt className="text-[#787b86]">Unit up / down</dt>
                <dd className="text-right">
                  {fmt(day.up)} / {fmt(day.down)}
                </dd>
              </dl>
              {price != null ? <div className="mt-1 leading-snug">Price is {avrPosition(day, price)}.</div> : null}
              <div className="mt-1 text-[10px] leading-snug text-[#5d606b]">
                Levels are where a move away from Asia tends to tire: use them to take profit or to spot exhaustion
                in the trend’s direction, never to trade against it. Rebuilt from his screen, approximate.
              </div>
            </>
          ) : (
            <div className="text-[#787b86]">Daily candles unavailable, so no levels.</div>
          )}
        </div>
      ) : null}

      {state.stack ? <StackSection stack={state.stack} price={price} fmt={fmt} section={section} head={head} /> : null}

      {!strat ? (
        <div className={`${section} text-[10px] leading-snug text-[#5d606b]`}>
          Add “AR Strategy” for the 4-step checklist, entries and exits. Nothing here is a signal on its own.
        </div>
      ) : null}
    </aside>
    </div>
  );
}

/** Stacked imbalances: what stands nearest above and below price, and how far the footprint data reaches. */
function StackSection({
  stack,
  price,
  fmt,
  section,
  head,
}: {
  stack: NonNullable<ArPanelState['stack']>;
  price: number | undefined;
  fmt: (v: number) => string;
  section: string;
  head: string;
}) {
  // not yet traded through as of the latest candle
  const standing = stack.zones.filter((z) => z.usedAt == null);
  const below = price == null ? [] : standing.filter((z) => z.side === 'buy' && z.hi <= price).sort((a, b) => b.hi - a.hi);
  const above = price == null ? [] : standing.filter((z) => z.side === 'sell' && z.lo >= price).sort((a, b) => a.lo - b.lo);
  const row = (label: string, z: StackZone | undefined, color: string) => (
    <>
      <dt className="text-[#787b86]">{label}</dt>
      <dd className="text-right" style={{ color: z ? color : MUTED }}>
        {z ? `${fmt(z.lo)} – ${fmt(z.hi)} · ${z.rows} rows` : 'none'}
      </dd>
    </>
  );
  return (
    <div className={section}>
      <div className={head}>Stacked imbalances</div>
      {!stack.covered ? (
        <div className="leading-snug text-[#787b86]">
          No footprint data on these candles yet: it needs 1-minute bars (about the last 4 weeks) or recorded ticks.
        </div>
      ) : (
        <>
          <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 tabular-nums">
            {row('Sellers above', above[0], DOWN)}
            {row('Buyers below', below[0], UP)}
            <dt className="text-[#787b86]">Standing</dt>
            <dd className="text-right">
              {standing.filter((z) => z.side === 'buy').length} buy · {standing.filter((z) => z.side === 'sell').length} sell
            </dd>
          </dl>
          <div className="mt-1 text-[10px] leading-snug text-[#5d606b]">
            A zone holds until price trades through it. His use: an entry that pulls back into one is better, never a
            signal alone. Found on {stack.covered} candle{stack.covered === 1 ? '' : 's'} with a footprint
            {stack.ticks
              ? `, ${stack.ticks} from recorded ticks, the rest estimated from 1-minute bars`
              : ', all estimated from 1-minute bars (buyers vs sellers guessed from each minute’s close)'}
            .
          </div>
        </>
      )}
    </div>
  );
}

/** What gamma changed: trades it filtered out, added, or whose target / exit it moved (vs the same run the other way). */
function GammaEffect({
  d,
  on,
  times,
  fmtR,
  section,
  head,
  onGoTo,
  onTradeGamma,
}: {
  d: GammaDiff;
  /** Gamma is on on this chart (else the lists say what it WOULD do). */
  on: boolean;
  times: number[];
  fmtR: (r: number | null) => string;
  section: string;
  head: string;
  onGoTo: (index: number) => void;
  onTradeGamma?: (t: ArTrade) => void;
}) {
  const none = !d.removed.length && !d.added.length && !d.changed.length;
  const when = (t: ArTrade) => `${mmdd(times[t.entryIndex])} ${hhmm(times[t.entryIndex])}`;
  const row = (t: ArTrade, right: React.ReactNode, key: string) => (
    <li key={key}>
      <button
        type="button"
        onClick={() => {
          onGoTo(t.entryIndex);
          onTradeGamma?.(t);
        }}
        className="flex w-full items-center justify-between rounded px-1 py-0.5 text-left tabular-nums hover:bg-[#2a2e39]"
        title="Go to this trade on the chart"
      >
        <span>
          <span style={{ color: t.dir === 'long' ? UP : DOWN }}>{t.dir === 'long' ? '▲' : '▼'}</span> {when(t)}
          <GammaMark t={t} />
        </span>
        {right}
      </button>
    </li>
  );
  const rText = (t: ArTrade) => (
    <span>
      <span className="text-[#787b86]">{t.outcome} </span>
      <span style={{ color: t.r == null ? MUTED : t.r >= 0 ? UP : DOWN }}>{fmtR(t.r)}</span>
    </span>
  );
  const sub = 'mt-1.5 text-[10px] font-semibold uppercase tracking-wide text-[#787b86]';
  return (
    <div className={section}>
      <div className={head}>{on ? 'What gamma changed' : 'What gamma would change (if on)'}</div>
      <div className="text-[#b2b5be]">
        With gamma {fmtR(d.rOn)} · without {fmtR(d.rOff)}{' '}
        <span className="text-[#787b86]">(closed trades, before costs)</span>
      </div>
      {none ? <div className="mt-1 text-[#787b86]">No trade differs: gamma changes nothing on these candles.</div> : null}
      {d.removed.length ? (
        <>
          <div className={sub}>{on ? 'Filtered out by gamma' : 'Gamma would filter out'} · {d.removed.length}</div>
          <ul className="max-h-32 space-y-0.5 overflow-y-auto">{d.removed.map((t) => row(t, <span className="opacity-80">would have been {rText(t)}</span>, `r${t.id}`))}</ul>
        </>
      ) : null}
      {d.added.length ? (
        <>
          <div className={sub}>{on ? 'Taken only because of gamma' : 'Gamma would add'} · {d.added.length}</div>
          <ul className="max-h-32 space-y-0.5 overflow-y-auto">{d.added.map((t) => row(t, rText(t), `a${t.id}`))}</ul>
        </>
      ) : null}
      {d.changed.length ? (
        <>
          <div className={sub}>Target or exit moved by gamma · {d.changed.length}</div>
          <ul className="max-h-32 space-y-0.5 overflow-y-auto">
            {d.changed.map((c) =>
              row(
                c.on,
                <span>
                  <span className="text-[#787b86]">{c.off.outcome} {fmtR(c.off.r)} → </span>
                  {rText(c.on)}
                </span>,
                `c${c.on.id}`,
              ),
            )}
          </ul>
        </>
      ) : null}
      <div className="mt-1 text-[10px] leading-snug text-[#5d606b]">
        The same candles run with gamma {on ? 'off' : 'on (levels)'}, trade by trade. Each candle only sees gamma snapshots read
        before it closed.
      </div>
    </div>
  );
}

export interface TradeMoneyView {
  /** Units traded (lots × lot size; contracts for NQ). */
  qty: number;
  /** What one price point is worth for the whole position. */
  perPoint: number;
  currency: string;
  /** Position value at entry. */
  invested: number;
  gross: number;
  charges: CostBreakdown;
  net: number;
  /** The charges as price points per unit (what breakeven would need to cover them). */
  chargesPts: number;
}

/**
 * One AR trade's money in a modal over the page: prices, size, gross, each charge, net. Opened by the ₹ button or a
 * double-click on the trade; closed by ✕, Esc or a click outside. Portalled to <body> so the panel's scroll and
 * overflow cannot clip it.
 */
function TradeMoneyBox({ t, m, times, decimals, onClose }: { t: ArTrade; m: TradeMoneyView | null; times: number[]; decimals: number; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const px = (v: number | null) => (v == null ? '–' : v.toFixed(decimals));
  const cur = m?.currency ?? '';
  const money = (v: number) => `${v < 0 ? '−' : ''}${cur}${Math.abs(v).toLocaleString('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`;
  const at = (i: number | null) => {
    const w = i == null ? undefined : times[i];
    return w == null ? '–' : new Date(w * 1000).toISOString().slice(5, 16).replace('T', ' ');
  };
  const row = (k: string, v: string, opts?: { tone?: string; bold?: boolean; sub?: string }) => (
    <div className={`flex items-baseline justify-between gap-4 py-0.5 ${opts?.bold ? 'font-semibold' : ''}`}>
      <span className={opts?.bold ? 'text-[#d1d4dc]' : 'text-[#9598a1]'}>
        {k}
        {opts?.sub ? <span className="ml-1 text-[11px] text-[#5d606b]">{opts.sub}</span> : null}
      </span>
      <span className="tabular-nums" style={opts?.tone ? { color: opts.tone } : undefined}>
        {v}
      </span>
    </div>
  );
  const c = m?.charges;
  const UPC = '#26a69a';
  const DNC = '#ef5350';
  const section = (title: string) => <div className="mb-1 mt-3 text-[10px] font-semibold uppercase tracking-wide text-[#787b86]">{title}</div>;
  return createPortal(
    <div
      data-tv-ui
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/55 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label="Trade money breakdown" className="max-h-[90vh] w-full max-w-[420px] overflow-y-auto rounded-lg border border-[#363a45] bg-[#1e222d] p-4 text-[13px] text-[#d1d4dc] shadow-2xl">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[15px] font-semibold">
              <span style={{ color: t.dir === 'long' ? UPC : DNC }}>{t.dir === 'long' ? '▲ Long' : '▼ Short'}</span> · {at(t.entryIndex)}
            </div>
            <div className="text-[12px] text-[#9598a1]">
              exit {at(t.exitIndex)} · {t.outcome}
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded px-2 py-0.5 text-[#9598a1] hover:bg-[#2a2e39] hover:text-[#d1d4dc]" title="Close (Esc)" autoFocus>
            ✕
          </button>
        </div>
        {m ? (
          <div className="mt-3 grid grid-cols-2 gap-2">
            <div className="rounded bg-[#131722] px-3 py-2">
              <div className="text-[11px] text-[#787b86]">Gross</div>
              <div className="text-[16px] font-semibold tabular-nums" style={{ color: m.gross >= 0 ? UPC : DNC }}>{money(m.gross)}</div>
            </div>
            <div className="rounded bg-[#131722] px-3 py-2">
              <div className="text-[11px] text-[#787b86]">Net after charges</div>
              <div className="text-[16px] font-semibold tabular-nums" style={{ color: m.net >= 0 ? UPC : DNC }}>{money(m.net)}</div>
            </div>
          </div>
        ) : null}
        {section('Trade')}
        {row('Entry', px(t.entry))}
        {row('Initial stop', px(t.stop))}
        {row('Target', px(t.target))}
        {t.stopMoves.length ? row('Stop moved', `${t.stopMoves.length}× · last ${px(t.stopNow)}`) : null}
        {row('Exit', px(t.exit))}
        {row('Result', `${t.points == null ? '–' : `${t.points >= 0 ? '+' : ''}${t.points.toFixed(2)} pts`} · ${t.r == null ? '–' : `${t.r >= 0 ? '+' : ''}${t.r.toFixed(2)}R`}`)}
        {m && c ? (
          <>
            {section('Size')}
            {row('Quantity', `${m.qty.toLocaleString('en-IN')} units`, { sub: `${money(m.perPoint)} a point` })}
            {row('Position value', money(m.invested))}
            {section('Charges')}
            {row('Brokerage', money(-c.commission), { sub: 'both sides' })}
            {c.stt ? row('STT', money(-c.stt), { sub: 'on the sell' }) : null}
            {c.exchange ? row('Exchange charge', money(-c.exchange)) : null}
            {c.sebi ? row('SEBI fee', money(-c.sebi)) : null}
            {c.stamp ? row('Stamp duty', money(-c.stamp), { sub: 'on the buy' }) : null}
            {c.gst ? row('GST', money(-c.gst), { sub: '18% of brokerage + fees' }) : null}
            {c.slippage ? row('Slippage', money(-c.slippage), { sub: 'Strategy Tester setting' }) : null}
            <div className="my-1 border-t border-[#2a2e39]" />
            {row('Total charges', money(-c.total), { bold: true, sub: `${m.chargesPts.toFixed(2)} pts` })}
            <div className="mt-3 border-t border-[#2a2e39] pt-2">
              {row('Gross', money(m.gross))}
              {row('− Charges', money(-c.total))}
              {row('Net', money(m.net), { bold: true, tone: m.net >= 0 ? UPC : DNC })}
            </div>
          </>
        ) : (
          <div className="mt-3 text-[#787b86]">{t.exit == null ? 'Still open: no result to price yet.' : 'No cost model for this symbol.'}</div>
        )}
      </div>
    </div>,
    document.body,
  );
}
