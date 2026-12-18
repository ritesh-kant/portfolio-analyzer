'use client';

import Link from 'next/link';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { TIMEFRAMES, timeframeById } from '../../lib/tv/timeframes';
import type { GexHistogramMode } from '../../lib/tv/gex';
import type { FootprintStyle } from './footprint-series';
import { GexHistogramField } from './gex-histogram';
import { Icons } from './icons';
import { BigTradesSettings, type BigTradesSettingsProps } from './big-trades-control';
import { APP_NAV_LINKS } from '../nav-links';

export type ChartType = 'candles' | 'hollow' | 'bars' | 'line' | 'area' | 'ha';

const CHART_TYPES: {
  id: ChartType;
  label: string;
  icon: (p: { size?: number }) => ReactNode;
}[] = [
  { id: 'candles', label: 'Candles', icon: Icons.candles },
  { id: 'hollow', label: 'Hollow candles', icon: Icons.candles },
  { id: 'ha', label: 'Heikin Ashi', icon: Icons.candles },
  { id: 'bars', label: 'Bars', icon: Icons.bars },
  { id: 'line', label: 'Line', icon: Icons.line },
  { id: 'area', label: 'Area', icon: Icons.area },
];

export interface FootprintUi {
  on: boolean;
  auto: boolean;
  step: number;
  imbalance: number;
  showDelta: boolean;
  valueAreaPct: number;
  highlight: boolean;
  stackedLevels: number;
  style: FootprintStyle;
  sweepX: number;
}

const FAVORITES = ['1m', '5m', '15m', '1h', '1D'];

const tbtn = (active = false) =>
  `flex h-8 items-center gap-1.5 rounded px-2.5 text-[13px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#7ea4ff] ${
    active ? 'bg-[#2a2e39] text-[#2962ff]' : 'text-[#d1d4dc] hover:bg-[#2a2e39]'
  }`;

function Menu({
  trigger,
  children,
}: {
  trigger: (open: boolean, panelId: string) => ReactNode;
  children: (close: () => void) => ReactNode;
}) {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const open = pos != null;
  const close = () => {
    setPos(null);
    ref.current?.querySelector('button')?.focus();
  };
  useEffect(() => {
    if (!open) return;
    const off = (e: Event) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setPos(null);
    };
    window.addEventListener('mousedown', off);
    window.addEventListener('touchstart', off);
    return () => {
      window.removeEventListener('mousedown', off);
      window.removeEventListener('touchstart', off);
    };
  }, [open]);
  return (
    <div
      ref={ref}
      className="relative shrink-0"
      onKeyDown={(event) => {
        if (!open || event.key !== 'Escape') return;
        event.stopPropagation();
        close();
      }}
    >
      <div
        onClick={(e) => {
          if (open) return setPos(null);
          // Use viewport coordinates so the toolbar’s overflow cannot clip the menu.
          const rect = e.currentTarget.getBoundingClientRect();
          setPos({
            left: Math.max(8, Math.min(rect.left, window.innerWidth - 272)),
            top: rect.bottom + 4,
          });
        }}
      >
        {trigger(open, panelId)}
      </div>
      {pos ? (
        <div
          id={panelId}
          className="fixed z-50 min-w-44 tv-scroll overflow-y-auto rounded-md border border-[#363a45] bg-[#1e222d] py-1 shadow-xl"
          style={{ left: pos.left, top: pos.top, maxHeight: `min(70dvh, calc(100dvh - ${pos.top + 8}px))` }}
        >
          {children(close)}
        </div>
      ) : null}
    </div>
  );
}

const Sep = () => <div className="mx-1 hidden h-5 w-px shrink-0 bg-[#2a2e39] xl:block" />;

function OverlaySwitch({
  label, on, onToggle, hint,
}: {
  label: string;
  on: boolean;
  onToggle: () => void;
  hint: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      title={hint}
      onClick={onToggle}
      className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-[13px] hover:bg-[#2a2e39]"
    >
      {label}
      <span aria-hidden="true" className={on ? 'text-[#7ea4ff]' : 'text-[#9598a1]'}>{on ? 'On' : 'Off'}</span>
    </button>
  );
}

interface Props {
  symbol: string;
  onOpenSearch: () => void;
  tfId: string;
  onTf: (id: string) => void;
  chartType: ChartType;
  onChartType: (t: ChartType) => void;
  onIndicators: () => void;
  news: boolean;
  newsUnavailableReason?: string;
  sessions: boolean;
  onSessions: () => void;
  onNews: () => void;
  replay: boolean;
  onReplay: () => void;
  layoutControl?: ReactNode;
  /** Auto-hide the whole bar (the chart gets the room); the bar returns on hover. */
  autoHide?: { onHide: () => void };
  bigTrades: BigTradesSettingsProps;
  gammaAxisLabels?: { all: boolean; onToggle: () => void };
  gammaHistogram?: { mode: GexHistogramMode; onChange: (mode: GexHistogramMode) => void };
  footprint: FootprintUi;
  onFootprint: (patch: Partial<FootprintUi>) => void;
  onFootprintStep: (dir: 1 | -1) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onScreenshot: () => void;
  onFullscreen: () => void;
  trade: boolean;
  onTrade: () => void;
  /** Phones have no right rail, so the watchlist opens from here. */
  watchlistOpen?: boolean;
  onWatchlist?: () => void;
}

export function TopBar(p: Props) {
  const [moreOpen, setMoreOpen] = useState(false);
  const moreId = useId();
  const moreButton = useRef<HTMLButtonElement>(null);
  const currentType = CHART_TYPES.find((c) => c.id === p.chartType)!;
  const TypeIcon = currentType.icon;
  const overlaysOn = p.news || p.sessions || p.bigTrades.ui.on;
  const favs = TIMEFRAMES.filter((t) => FAVORITES.includes(t.id));
  const currentInterval = timeframeById(p.tfId);
  const showExtraInterval = !FAVORITES.includes(currentInterval.id);
  return (
    <div
      role="group"
      aria-label="Chart controls"
      className="scrollbar-none flex min-h-11 shrink-0 flex-wrap items-center gap-0.5 border-b border-[#2a2e39] bg-[#131722] px-2 py-1 text-[#d1d4dc] xl:flex-nowrap xl:overflow-x-auto"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !moreOpen || !moreButton.current?.getClientRects().length) return;
        event.stopPropagation();
        setMoreOpen(false);
        moreButton.current.focus();
      }}
    >
      <Menu
        trigger={(open, panelId) => (
          <button
            type="button"
            aria-label="Main navigation"
            aria-expanded={open}
            aria-controls={open ? panelId : undefined}
            title="Main navigation"
            className="mr-1 flex h-9 w-9 items-center justify-center rounded-md bg-[#2962ff] text-white hover:bg-[#1e4fd6] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white"
          >
            <Icons.appGrid size={20} />
          </button>
        )}
      >
        {(close) => (
          <nav aria-label="Main" className="min-w-48 px-1">
            {APP_NAV_LINKS.map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                aria-current={href === '/chart' ? 'page' : undefined}
                onClick={(event) => {
                  if (href === '/chart' && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
                    event.preventDefault();
                  }
                  close();
                }}
                className="flex min-h-11 items-center rounded px-3 text-sm font-semibold hover:bg-[#2a2e39] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#7ea4ff] aria-[current=page]:bg-[#2a2e39] aria-[current=page]:text-[#a9c0ff]"
              >
                {label}
              </Link>
            ))}
          </nav>
        )}
      </Menu>
      <button
        type="button"
        className="flex h-8 min-w-0 flex-1 items-center gap-2 xl:flex-none rounded border border-[#363a45] bg-[#1e222d] px-2.5 text-[13px] font-semibold hover:border-[#787b86] hover:bg-[#2a2e39] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#7ea4ff]"
        onClick={p.onOpenSearch}
        aria-label={`Search symbols, current symbol ${p.symbol}`}
        aria-haspopup="dialog"
        title="Search symbols"
      >
        <span className="shrink-0 text-[#9598a1]"><Icons.search size={16} /></span>
        <span className="truncate">{p.symbol}</span>
      </button>
      <Sep />
      <div className="hidden shrink-0 items-center gap-0.5 xl:flex">
        {favs.map((t) => (
          <button
            key={t.id}
            type="button"
            className={tbtn(p.tfId === t.id)}
            aria-pressed={p.tfId === t.id}
            onClick={() => p.onTf(t.id)}
          >
            {t.label}
          </button>
        ))}
        {showExtraInterval && (
          <button type="button" className={tbtn(true)} aria-pressed onClick={() => p.onTf(currentInterval.id)}>
            {currentInterval.label}
          </button>
        )}
      </div>
      <Menu
        trigger={(open, panelId) => (
          <button
            type="button"
            className={`${tbtn(open)} px-2 xl:px-1`}
            aria-label={`Time interval, ${currentInterval.label}`}
            aria-expanded={open}
            aria-controls={open ? panelId : undefined}
            title="Time interval"
          >
            <span className="xl:hidden">{currentInterval.label}</span>
            <Icons.chevron size={16} />
          </button>
        )}
      >
        {(close) =>
          TIMEFRAMES.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={p.tfId === t.id}
              onClick={() => {
                p.onTf(t.id);
                close();
              }}
              className={`flex w-full px-4 py-1.5 text-left text-[13px] hover:bg-[#2a2e39] ${p.tfId === t.id ? 'text-[#2962ff]' : ''}`}
            >
              {t.label === 'D'
                ? '1 day'
                : t.label === 'W'
                  ? '1 week'
                  : t.label === 'M'
                    ? '1 month'
                    : t.label.replace(/^(\d+)([mh])$/, (_, count, unit) =>
                        `${count} ${unit === 'm' ? 'minute' : 'hour'}${count === '1' ? '' : 's'}`,
                      )}
            </button>
          ))
        }
      </Menu>
      <Sep />
      <button type="button" className={tbtn()} onClick={p.onIndicators} aria-label="Indicators" title="Indicators">
        <Icons.indicators size={20} />
        <span className="hidden sm:inline">Indicators</span>
      </button>
      <button
        ref={moreButton}
        type="button"
        className={`${tbtn(moreOpen)} shrink-0 border border-[#363a45] xl:hidden`}
        aria-expanded={moreOpen}
        aria-controls={moreId}
        onClick={() => setMoreOpen((open) => !open)}
      >
        More <Icons.chevron size={14} />
      </button>
      <div
        id={moreId}
        role="group"
        aria-label="More chart controls"
        className={`${moreOpen ? 'flex' : 'hidden'} w-full flex-wrap items-center gap-1 border-t border-[#2a2e39] pt-1 xl:flex xl:w-auto xl:flex-1 xl:flex-nowrap xl:gap-0.5 xl:border-0 xl:pt-0 [&>*]:shrink-0`}
      >
        <Sep />
        <Menu
          trigger={(open, panelId) => (
            <button
              type="button"
              className={tbtn(open)}
              aria-label="Chart type"
              title="Chart type"
              aria-expanded={open}
              aria-controls={open ? panelId : undefined}
            >
              <TypeIcon size={20} />
              <span className="xl:hidden">Chart type</span>
            </button>
          )}
        >
          {(close) =>
            CHART_TYPES.map((c) => {
              const I = c.icon;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    p.onChartType(c.id);
                    p.onFootprint({ on: false });
                    close();
                  }}
                  className={`flex w-full items-center gap-3 px-4 py-1.5 text-left text-[13px] hover:bg-[#2a2e39] ${!p.footprint.on && p.chartType === c.id ? 'text-[#2962ff]' : ''}`}
                >
                  <I size={18} />
                  {c.label}
                </button>
              );
            })
          }
        </Menu>
        <Sep />
        <div className="flex items-center">
          <button
            type="button"
            className={`${tbtn(p.footprint.on)} ${p.footprint.on ? 'rounded-e-none' : ''}`}
            aria-label="Footprint"
            aria-pressed={p.footprint.on}
            onClick={() => p.onFootprint({ on: !p.footprint.on })}
            title="Toggle Footprint on this chart"
          >
            <Icons.footprint size={18} />
            <span>Footprint</span>
          </button>
          {p.footprint.on ? (
            <Menu
              trigger={(open, panelId) => (
                <button
                  type="button"
                  className={`${tbtn(true)} w-7 justify-center rounded-s-none border-s border-[#363a45] px-0 text-[#d1d4dc] ${open ? 'bg-[#363a45]' : 'hover:bg-[#363a45]'}`}
                  title="Footprint settings"
                  aria-expanded={open}
                  aria-controls={open ? panelId : undefined}
                >
                  <Icons.chevron size={16} />
                </button>
              )}
            >
              {() => (
                <div
                  className="w-64 space-y-3 px-4 py-3 text-[13px]"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="font-semibold">Footprint settings</div>
                  <div className="flex items-center justify-between">
                    <span>Row size</span>
                    <span className="flex items-center gap-1">
                      <button
                        type="button"
                        className="h-6 w-6 rounded bg-[#2a2e39] hover:bg-[#363a45]"
                        onClick={() => p.onFootprintStep(-1)}
                      >
                        −
                      </button>
                      <span className="w-14 text-center tabular-nums">{p.footprint.step}</span>
                      <button
                        type="button"
                        className="h-6 w-6 rounded bg-[#2a2e39] hover:bg-[#363a45]"
                        onClick={() => p.onFootprintStep(1)}
                      >
                        +
                      </button>
                    </span>
                  </div>
                  <label className="flex items-center justify-between">
                    Style
                    <select
                      value={p.footprint.style}
                      onChange={(e) => p.onFootprint({ style: e.target.value as FootprintStyle })}
                      className="rounded border border-[#363a45] bg-[#131722] px-2 py-0.5"
                    >
                      <option value="profile">Bid x Ask + profile</option>
                      <option value="split">Split (TradingView)</option>
                    </select>
                  </label>
                  <label
                    className="flex items-center justify-between"
                    title="Estimate: a 1-minute bar with at least this many times the last hour's median volume. Its price range is coloured yellow (up minute) or red (down minute), with its volume in a bubble. It may be one large order or many small ones: there is no trade tape here."
                  >
                    Big orders (est.)
                    <select
                      value={p.footprint.sweepX}
                      disabled={p.footprint.style === 'split'}
                      onChange={(e) => p.onFootprint({ sweepX: Number(e.target.value) })}
                      className="rounded border border-[#363a45] bg-[#131722] px-2 py-0.5 disabled:opacity-40"
                    >
                      <option value={0}>Off</option>
                      {[3, 4, 5, 6].map((n) => (
                        <option key={n} value={n}>
                          {n}× minute volume
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center justify-between">
                    Auto row size
                    <input
                      type="checkbox"
                      checked={p.footprint.auto}
                      onChange={(e) => p.onFootprint({ auto: e.target.checked })}
                    />
                  </label>
                  <label className="flex items-center justify-between">
                    Imbalance
                    <select
                      value={p.footprint.imbalance}
                      onChange={(e) => p.onFootprint({ imbalance: Number(e.target.value) })}
                      className="rounded border border-[#363a45] bg-[#131722] px-2 py-0.5"
                    >
                      {[2, 3, 4, 5].map((n) => (
                        <option key={n} value={n}>
                          {n * 100}%
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center justify-between">
                    Highlight imbalances
                    <input
                      type="checkbox"
                      checked={p.footprint.highlight}
                      onChange={(e) => p.onFootprint({ highlight: e.target.checked })}
                    />
                  </label>
                  <label className="flex items-center justify-between">
                    Stacked levels
                    <select
                      value={p.footprint.stackedLevels}
                      disabled={!p.footprint.highlight}
                      onChange={(e) => p.onFootprint({ stackedLevels: Number(e.target.value) })}
                      className="rounded border border-[#363a45] bg-[#131722] px-2 py-0.5 disabled:opacity-40"
                    >
                      <option value={0}>Off</option>
                      {[2, 3, 4, 5].map((n) => (
                        <option key={n} value={n}>
                          {n}+ rows
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center justify-between">
                    Value area
                    <span className="flex items-center gap-1">
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={p.footprint.valueAreaPct}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v)) {
                            p.onFootprint({ valueAreaPct: Math.min(100, Math.max(1, Math.round(v))) });
                          }
                        }}
                        className="w-14 rounded border border-[#363a45] bg-[#131722] px-2 py-0.5 text-right"
                      />
                      %
                    </span>
                  </label>
                  <label className="flex items-center justify-between">
                    Delta &amp; volume strip (bottom)
                    <input
                      type="checkbox"
                      checked={p.footprint.showDelta}
                      onChange={(e) => p.onFootprint({ showDelta: e.target.checked })}
                    />
                  </label>
                  <p className="text-[11px] leading-snug text-[#787b86]">
                    Where recorded ticks are unavailable, the footprint spreads each 1-minute bar&apos;s volume across its
                    price range. See the coverage label for the data used on this chart.
                  </p>
                  <p className="text-[11px] leading-snug text-[#787b86]">
                    <span className="text-[#e879f9]">Magenta</span> Delta cell: the candle and its delta
                    disagree (green candle, negative delta, or red candle, positive delta).
                  </p>
                  <p className="text-[11px] leading-snug text-[#787b86]">
                    Big orders (Bid x Ask style, estimated): a minute that traded far more than the last hour&apos;s
                    usual, its price range in <span className="text-[#f5d90a]">yellow</span> when it went up or{' '}
                    <span className="text-[#f23645]">red</span> when it went down, the bubble its volume. Real
                    large-order sweeps need a trade tape this data source does not have.
                  </p>
                </div>
              )}
            </Menu>
          ) : null}
        </div>
        <Menu
          trigger={(open, panelId) => (
            <button
              type="button"
              className={tbtn(open || overlaysOn)}
              aria-label="Overlays"
              aria-expanded={open}
              aria-controls={open ? panelId : undefined}
              title="Chart overlays"
            >
              <Icons.eye size={18} />
              <span>Overlays</span>
              <Icons.chevron size={14} />
            </button>
          )}
        >
          {() => (
            <div className="w-64">
              <OverlaySwitch
                label="News"
                on={p.news}
                onToggle={p.onNews}
                hint="Company filings (NSE announcements / SEC EDGAR)"
              />
              {p.news && p.newsUnavailableReason && (
                <p className="px-3 pb-1.5 text-[11px] leading-snug text-[#9598a1]">
                  News unavailable for this symbol. {p.newsUnavailableReason}
                </p>
              )}
              <OverlaySwitch
                label="Sessions"
                on={p.sessions}
                onToggle={p.onSessions}
                hint="Shade extended hours and mark the start of each trading day"
              />
              <OverlaySwitch
                label={p.bigTrades.estimated ? 'Big Trades (est.)' : 'Big Trades'}
                on={p.bigTrades.ui.on}
                onToggle={() => p.bigTrades.onChange({ on: !p.bigTrades.ui.on })}
                hint="Show large trades or, when tick data is unavailable, 1-minute volume spikes"
              />
              {p.bigTrades.ui.on && (
                <details className="mt-1 border-t border-[#363a45]">
                  <summary className="cursor-pointer px-3 py-1.5 text-[12px] text-[#d1d4dc] hover:bg-[#2a2e39]">
                    Big Trades settings
                  </summary>
                  <BigTradesSettings {...p.bigTrades} />
                </details>
              )}
              {p.gammaAxisLabels && (
                <OverlaySwitch
                  label="All gamma axis labels"
                  on={p.gammaAxisLabels.all}
                  onToggle={p.gammaAxisLabels.onToggle}
                  hint="Show every gamma level’s price label. The compact view labels HVL, C1, P1, and gamma levels used by the selected trade."
                />
              )}
              {p.gammaHistogram && <GexHistogramField {...p.gammaHistogram} />}
            </div>
          )}
        </Menu>
        <button
          type="button"
          className={tbtn(p.replay)}
          onClick={p.onReplay}
          aria-pressed={p.replay}
          title="Replay: step through history candle by candle"
        >
          <Icons.replay size={20} />
          <span>Replay</span>
        </button>
        {p.layoutControl}
        <Sep />
        <button
          type="button"
          className={`${tbtn()} disabled:opacity-35`}
          onClick={p.onUndo}
          disabled={!p.canUndo}
          title="Undo (Ctrl+Z)"
        >
          <Icons.undo size={20} />
          <span className="xl:hidden">Undo</span>
        </button>
        <button
          type="button"
          className={`${tbtn()} disabled:opacity-35`}
          onClick={p.onRedo}
          disabled={!p.canRedo}
          title="Redo (Ctrl+Shift+Z)"
        >
          <Icons.redo size={20} />
          <span className="xl:hidden">Redo</span>
        </button>
        <div className="hidden flex-1 xl:block" />
        <button
          type="button"
          className={`mr-1 h-8 shrink-0 rounded-full border px-4 text-[14px] font-medium transition-colors ${
            p.trade ? 'border-[#2962ff] bg-[#2962ff] text-white' : 'border-[#363a45] text-[#d1d4dc] hover:bg-[#2a2e39]'
          }`}
          onClick={p.onTrade}
          title="Trade with your broker"
        >
          Trade
        </button>
        {p.onWatchlist ? (
          <button
            type="button"
            className={`${tbtn(!!p.watchlistOpen)} md:hidden`}
            onClick={p.onWatchlist}
            title="Watchlist"
          >
            <Icons.list size={20} /> Watchlist
          </button>
        ) : null}
        <button type="button" className={tbtn()} onClick={p.onFullscreen} aria-label="Fullscreen" title="Fullscreen">
          <Icons.fullscreen size={20} />
          <span className="xl:hidden">Fullscreen</span>
        </button>
        <button
          type="button"
          className={tbtn()}
          onClick={p.onScreenshot}
          aria-label="Screenshot (download chart image)"
          title="Download chart image"
        >
          <Icons.camera size={20} />
          <span className="xl:hidden">Screenshot</span>
        </button>
        {p.autoHide ? (
          <button
            type="button"
            className={tbtn()}
            onClick={p.autoHide.onHide}
            aria-label="Auto-hide top bar"
            title="Auto-hide this bar for more chart area (hover the top edge to bring it back)"
          >
            <span className="rotate-180"><Icons.chevron size={20} /></span>
            <span className="xl:hidden">Auto-hide bar</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}
