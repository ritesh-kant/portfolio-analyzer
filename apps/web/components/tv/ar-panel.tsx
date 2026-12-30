'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ArMarket, AvrDay, Bias, EnvironmentRead, RangeFib } from '../../lib/tv/ar';
import { type ArStrategyCfg, type ArStrategyResult, type ArTrade, type CheckState, STEPS } from '../../lib/tv/ar-strategy';
import type { GammaDiff } from '../../lib/tv/ar-gamma-diff';
import type { StackZone } from '../../lib/tv/stacked-imbalance';
import { wallClock } from '../../lib/tv/timeframes';
import { load, save } from '../../lib/tv/storage';
import { formatTesterMoney, type StrategyTesterTab } from './strategy-tester-panel';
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

const CHECK_STATUS: Record<CheckState, string> = {
  pass: 'Passed',
  warn: 'Warning',
  fail: 'Failed',
  wait: 'Waiting',
};

const OUTCOME: Record<ArTrade['outcome'], string> = {
  target: 'Target hit',
  stop: 'Stopped out',
  breakeven: 'Breakeven stop',
  trail: 'Trailing stop',
  after: 'Stopped after the target',
  time: 'End of day',
  open: 'Open',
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
const UP = '#089981';
const DOWN = '#f23645';
const MUTED = '#787b86';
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
  visible,
  onClose,
  selectedTrade,
  onClearSelection,
  showTradeList,
  onSelectTrade,
  onShowTester,
  onGoTo,
  minVolume,
  onMinVolume,
  auto,
  onTradeGamma,
  tradeMoney,
  topCard,
}: {
  /** Shown first, under the header: the booked AR auto trade the chart was opened on. */
  topCard?: React.ReactNode;
  state: ArPanelState;
  price: number | undefined;
  decimals: number;
  /** Candle under the crosshair: the checklist shows that candle instead of the latest. */
  hoverIndex: number | null;
  /** Wall-clock time of each candle, for labels. */
  times: number[];
  /** The chart's display time zone (the clock setting), for times that are not a candle's. */
  displayTz: string;
  visible: boolean;
  onClose: () => void;
  selectedTrade: ArTrade | null;
  onClearSelection: () => void;
  showTradeList: boolean;
  onSelectTrade: (trade: ArTrade) => void;
  onShowTester: (tab: StrategyTesterTab) => void;
  onGoTo: (index: number) => void;
  /** AR Strategy on: its low-volume threshold (0 = off), shared by every chart; null hides the control. */
  minVolume?: number | null;
  onMinVolume?: (n: number) => void;
  /** The AR auto paper trader (NIFTY futures, ar-trader/): its status line and on/off switch. */
  auto?: { text: string; tone: 'ok' | 'warn' | 'off'; enabled: boolean | null; onToggle: (v: boolean) => void; title?: string };
  /** A trade was clicked: show the gamma levels of its snapshot on the chart (or clear them when it had none). */
  onTradeGamma?: (t: ArTrade) => void;
  /** A trade's money at the Strategy Tester's costs (size, gross, every charge, net); null when it cannot be priced. */
  tradeMoney?: (t: ArTrade) => TradeMoneyView | null;
}) {
  const [moneyOpen, setMoneyOpen] = useState<number | null>(null);
  const [followCursor, setFollowCursor] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const selectedEntryTime = selectedTrade ? times[selectedTrade.entryIndex] : undefined;
  useEffect(() => {
    if (visible && selectedEntryTime != null && panelRef.current) panelRef.current.scrollTop = 0;
  }, [visible, selectedEntryTime]);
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
  const fmt = (p: number) => p.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  const env = state.env ? ENV[state.env.env] : null;
  const day = state.avr[state.avr.length - 1];

  const section = 'border-t border-[#2a2e39] px-2.5 py-2';
  const head = 'mb-1 text-[10px] font-semibold uppercase tracking-wide text-[#787b86]';
  const disclosure = 'cursor-pointer rounded py-0.5 text-[#d1d4dc] hover:bg-[#1e222d]';
  const strat = state.strat;
  const pinned = selectedTrade;
  const lockedOn = !followCursor && pinned != null && !!strat?.reads[pinned.confirmIndex];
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
  const reviewedTrade = pinned ?? tradeHere;
  const recentTrades = showTradeList ? (strat?.trades.slice(-5).reverse() ?? []) : [];
  const reviewedMoney = reviewedTrade ? tradeMoney?.(reviewedTrade) : null;
  // the reviewed one first: a trade of a compared version is not in the chart's own run
  const moneyTrade = moneyOpen == null ? null : (reviewedTrade?.id === moneyOpen ? reviewedTrade : strat?.trades.find((t) => t.id === moneyOpen));
  const fmtR = (r: number | null) => (r == null ? '—' : `${r >= 0 ? '+' : ''}${r.toFixed(2)}R`);
  const tradeSummary = reviewedTrade && (
    <div className={`${section} ${pinned ? 'bg-[#171e2c]' : ''}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <h3 className="font-semibold text-[#d1d4dc]">{pinned ? 'Selected trade' : 'Trade at candle'}</h3>
        {pinned && (
          <button
            type="button"
            onClick={() => {
              setFollowCursor(false);
              onClearSelection();
            }}
            className="rounded px-1 py-0.5 text-[#7ea4ff] hover:bg-[#2a2e39]"
          >
            Clear selection
          </button>
        )}
      </div>
      <p className="mt-0.5 tabular-nums">
        <span className="capitalize" style={{ color: reviewedTrade.dir === 'long' ? UP : DOWN }}>{reviewedTrade.dir}</span>
        {' · '}{mmdd(times[reviewedTrade.entryIndex])} {hhmm(times[reviewedTrade.entryIndex])}
        {' · '}{OUTCOME[reviewedTrade.outcome]}
      </p>
      {reviewedMoney && (
        <p className="my-1 tabular-nums">
          <strong className="mr-1 text-[15px] font-medium" style={{ color: reviewedMoney.net < 0 ? DOWN : reviewedMoney.net > 0 ? UP : undefined }}>
            {formatTesterMoney(reviewedMoney.net, reviewedMoney.currency)}
          </strong>
          <span className="text-[#9598a1]">net after costs</span>
        </p>
      )}
      <dl className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1.5 tabular-nums">
        <div className="flex-1">
          <dt>Entry</dt>
          <dd className="whitespace-nowrap font-medium text-[#d1d4dc]">{fmt(reviewedTrade.entry)}</dd>
        </div>
        <div className="flex-1">
          <dt className="whitespace-nowrap">Initial stop</dt>
          <dd className="whitespace-nowrap font-medium text-[#d1d4dc]">{fmt(reviewedTrade.stop)}</dd>
        </div>
        <div className="flex-1">
          <dt>Target</dt>
          <dd className="whitespace-nowrap font-medium text-[#d1d4dc]">{fmt(reviewedTrade.target)}</dd>
        </div>
      </dl>
      <div className="mt-1 flex flex-wrap gap-x-2">
        {tradeMoney && (
          <button
            type="button"
            onClick={() => setMoneyOpen(reviewedTrade.id)}
            className="rounded py-0.5 text-[#7ea4ff] hover:underline"
          >
            Trade breakdown
          </button>
        )}
        {pinned && (
          <button
            type="button"
            aria-pressed={followCursor}
            onClick={() => setFollowCursor((follow) => !follow)}
            className="rounded py-0.5 text-[#7ea4ff] hover:underline"
          >
            Follow cursor
          </button>
        )}
      </div>
    </div>
  );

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
      ref={panelRef}
      aria-label="AR model"
      data-tv-ui
      className="tv-scroll w-full min-w-0 select-none overflow-y-auto border-l border-[#2a2e39] bg-[#131722] text-[11px] text-[#b2b5be]"
    >
      <div className="flex items-center justify-between px-2.5 py-2">
        <h2 className="flex-1 font-semibold text-[#d1d4dc]">{strat ? 'Trade review' : 'AR model'}</h2>
        {strat && (
          <Link href="/ar" className="mr-1 rounded px-1 py-0.5 text-[#7ea4ff] hover:bg-[#2a2e39]">
            Compare
          </Link>
        )}
        <button
          type="button"
          onClick={onClose}
          title="Hide the AR model panel"
          className="rounded px-1 text-[#787b86] hover:bg-[#2a2e39] hover:text-[#d1d4dc]"
        >
          ▸
        </button>
      </div>

      {topCard}

      {pinned && tradeSummary}

      {strat && showTradeList && (
        <div className={section}>
          <div className="mb-1 flex items-center justify-between gap-2">
            <h3 className="font-medium text-[#d1d4dc]">Recent trades</h3>
            <button type="button" onClick={() => onShowTester('trades')} className="rounded px-1 py-0.5 text-[#7ea4ff] hover:bg-[#2a2e39]">
              Full tester
            </button>
          </div>
          {recentTrades.length ? (
            <ul className="space-y-0.5">
              {recentTrades.map((trade) => {
                const money = tradeMoney?.(trade);
                return (
                  <li key={trade.id}>
                    <button
                      type="button"
                      aria-pressed={pinned?.id === trade.id}
                      onClick={() => onSelectTrade(trade)}
                      className={`flex w-full flex-wrap items-center justify-between gap-x-2 rounded px-1.5 py-1 text-left tabular-nums hover:bg-[#1e222d] ${pinned?.id === trade.id ? 'bg-[#252f43] text-white' : ''}`}
                    >
                      <span>{mmdd(times[trade.entryIndex])} {hhmm(times[trade.entryIndex])}</span>
                      <span className="text-[#9598a1]">{OUTCOME[trade.outcome]}</span>
                      {money && (
                        <span aria-label={`${formatTesterMoney(money.net, money.currency)} net after costs`} style={{ color: money.net < 0 ? DOWN : money.net > 0 ? UP : undefined }}>
                          {formatTesterMoney(money.net, money.currency)}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : <p className="text-[#9598a1]">No trades on the loaded candles.</p>}
        </div>
      )}

      {!pinned && tradeSummary}

      {strat && read ? (
        <div className={section}>
          <details>
            <summary className={disclosure}>
              AR checklist · {mmdd(times[readIndex])} {hhmm(times[readIndex])}{' '}
              <span className="normal-case tracking-normal">
                {hovering ? '· hovered candle' : showingPin ? '· trade confirmation' : '· latest candle'}
              </span>
            </summary>
            <ul className="space-y-1">
              {STEPS.map((s) => {
                const c = read.checks[s.key];
                return (
                  <li key={s.key}>
                    <details>
                      <summary className={disclosure}>
                        {s.label}{' '}
                        <span className="ml-1" style={{ color: MARK[c.state].color }}>{CHECK_STATUS[c.state]}</span>
                      </summary>
                      <div className="mb-1 space-y-0.5 pl-3 leading-snug text-[#9598a1]">
                        {c.lines ? c.lines.map((line, index) => (
                          <div key={index} className="flex gap-1.5">
                            <span style={{ color: MARK[line.state].color }} aria-label={CHECK_STATUS[line.state]}>
                              {MARK[line.state].glyph}
                            </span>
                            <span>{line.text}</span>
                          </div>
                        )) : <p>{c.text}</p>}
                        {c.detail && <p>{c.detail}</p>}
                      </div>
                    </details>
                  </li>
                );
              })}
            </ul>
          </details>
          {(state.gamma || read.keyLevels) && (
            <details className="mt-1 border-t border-[#2a2e39] pt-1">
              <summary className={disclosure}>{showingPin ? 'Gamma at confirmation' : 'Gamma at candle'}</summary>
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
                        : 'Gamma: no snapshots recorded for this symbol (pnpm bt:gex; Bitcoin, Ether and gold: pnpm gex:delta)'}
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
                    Session levels · {mmdd(times[readIndex])}{' '}
                    <span className="text-[#d1d4dc]">{read.keyLevels.names.join(' · ')}</span> (picked at{' '}
                    {hhmm(wallClock(read.keyLevels.time, displayTz))})
                  </span>
                </div>
              ) : null}
            </details>
          )}
          {skipHere.map((k, n) => (
            <div key={n} className="mt-1 rounded bg-[#2a2e39] px-1.5 py-1 leading-snug text-[#b2b5be]">
              ✕ Skipped {k.dir}: {k.reason}
            </div>
          ))}
        </div>
      ) : null}

      {auto || (minVolume != null && onMinVolume) ? (
        <div className={section}>
          {auto && (
            <p className="mb-1">
              Auto paper{' '}
              <span style={{ color: auto.tone === 'ok' ? UP : auto.tone === 'warn' ? '#ff9800' : MUTED }}>
                {auto.text}
              </span>
            </p>
          )}
          <details>
            <summary className={disclosure}>Settings</summary>
            {minVolume != null && onMinVolume && (
              <label
                className="flex items-center justify-between gap-2 py-1.5"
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
            )}
            {auto && (
              <div
                className="flex items-center justify-between gap-2 py-1.5"
                title={auto.title ?? 'Disabling auto paper trading stops new orders. The service still manages an open position to its exit.'}
              >
                <span>Auto paper trading</span>
                <button
                  type="button"
                  role="switch"
                  aria-label="Auto paper trading"
                  aria-checked={!!auto.enabled}
                  disabled={auto.enabled == null}
                  onClick={() => auto.onToggle(!auto.enabled)}
                  className={`relative h-4 w-7 shrink-0 rounded-full transition-colors disabled:opacity-40 ${auto.enabled ? 'bg-[#2962ff]' : 'bg-[#363a45]'}`}
                  title={auto.enabled ? 'Auto paper trading is on: click to stop new orders' : 'Auto paper trading is off: click to let the service place orders'}
                >
                  <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${auto.enabled ? 'left-3.5' : 'left-0.5'}`} />
                </button>
              </div>
            )}
          </details>
        </div>
      ) : null}

      {moneyTrade && tradeMoney && (
        <TradeMoneyBox t={moneyTrade} m={tradeMoney(moneyTrade)} times={times} decimals={decimals} onClose={() => setMoneyOpen(null)} />
      )}

      {!!strat?.skips.length && (
        <p className={`${section} leading-snug text-[#9598a1]`}>
          {strat.skips.length} skipped setups. Hover a chart marker for its reason.
        </p>
      )}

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
                ? `✓ ${state.fib.dir === 'up' ? 'discount: the zone below the range\'s VAL' : 'premium: the zone above the range\'s VAH'} (profile from the range's first swing to now), as he requires`
                : `△ the range's value area covers the whole zone: not ${state.fib.dir === 'up' ? 'discount' : 'premium'}`}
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
    <details className={section}>
      <summary className={`${head} cursor-pointer`}>{on ? 'What gamma changed' : 'What gamma would change (if on)'}</summary>
      <div className="text-[#b2b5be]">
        With gamma {fmtR(d.rOn)} · without {fmtR(d.rOff)}{' '}
        <span className="text-[#787b86]">(closed trades, before costs)</span>
      </div>
      {none ? <div className="mt-1 text-[#787b86]">No trade differs: gamma changes nothing on these candles.</div> : null}
      {d.removed.length ? (
        <>
          <div className={sub}>{on ? 'Filtered out by gamma' : 'Gamma would filter out'} · {d.removed.length}</div>
          <ul className="max-h-32 space-y-0.5 tv-scroll overflow-y-auto">{d.removed.map((t) => row(t, <span className="opacity-80">would have been {rText(t)}</span>, `r${t.id}`))}</ul>
        </>
      ) : null}
      {d.added.length ? (
        <>
          <div className={sub}>{on ? 'Taken only because of gamma' : 'Gamma would add'} · {d.added.length}</div>
          <ul className="max-h-32 space-y-0.5 tv-scroll overflow-y-auto">{d.added.map((t) => row(t, rText(t), `a${t.id}`))}</ul>
        </>
      ) : null}
      {d.changed.length ? (
        <>
          <div className={sub}>Target or exit moved by gamma · {d.changed.length}</div>
          <ul className="max-h-32 space-y-0.5 tv-scroll overflow-y-auto">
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
    </details>
  );
}

export interface TradeMoneyView {
  /** Units traded (lots × lot size; contracts for NQ). */
  qty: number;
  /** What one price point is worth for the whole position. */
  perPoint: number;
  /** 2 when a second lot was taken at the target (`ArTrade.add`): `qty` and `perPoint` are one lot's. */
  lots: number;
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
      <div role="dialog" aria-modal="true" aria-label="Trade money breakdown" className="max-h-[90vh] w-full max-w-[420px] tv-scroll overflow-y-auto rounded-lg border border-[#363a45] bg-[#1e222d] p-4 text-[13px] text-[#d1d4dc] shadow-2xl">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[15px] font-semibold">
              <span style={{ color: t.dir === 'long' ? UPC : DNC }}>{t.dir === 'long' ? '▲ Long' : '▼ Short'}</span> · {at(t.entryIndex)}
            </div>
            <div className="text-[12px] text-[#9598a1]">
              exit {at(t.exitIndex)} · {OUTCOME[t.outcome].toLowerCase()}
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
        {t.add ? row(t.dir === 'long' ? 'Bought again' : 'Sold again', px(t.add.price), { sub: `same quantity, ${at(t.add.index)}` }) : null}
        {t.stopMoves.length ? row('Stop moved', `${t.stopMoves.length}× · last ${px(t.stopNow)}`) : null}
        {row('Exit', px(t.exit))}
        {row('Result', `${t.points == null ? '–' : `${t.points >= 0 ? '+' : ''}${t.points.toFixed(2)} pts`} · ${t.r == null ? '–' : `${t.r >= 0 ? '+' : ''}${t.r.toFixed(2)}R`}`)}
        {m && c ? (
          <>
            {section('Size')}
            {row('Quantity', `${(m.qty * m.lots).toLocaleString('en-IN')} units`, { sub: m.lots > 1 ? `${m.lots} × ${m.qty.toLocaleString('en-IN')}, ${money(m.perPoint * m.lots)} a point` : `${money(m.perPoint)} a point` })}
            {row('Position value', money(m.invested))}
            {section('Charges')}
            {row('Brokerage', money(-c.commission), { sub: m.lots > 1 ? 'both sides, both lots' : 'both sides' })}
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
