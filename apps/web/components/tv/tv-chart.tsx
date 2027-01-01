'use client';

import { type ReactNode, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AreaSeries,
  BarSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type ITimeScaleApi,
  LineSeries,
  LineStyle,
  type LineWidth,
  PriceScaleMode,
  type SeriesMarker,
  type SeriesType,
  type Time,
  type UTCTimestamp,
  createChart,
  createSeriesMarkers,
} from 'lightweight-charts';
import {
  DEFAULT_COLOR,
  type Drawing,
  type DrawingKind,
  POINTS_NEEDED,
  FREEHAND,
  DEFAULT_WIDTH,
  PRICE_ONLY,
  type Pt,
  SWATCHES,
  makeTimeAxis,
  newId,
  translate,
  vpOf,
  withAlpha,
  LINE_KINDS,
} from '../../lib/tv/drawings';
import { dragPositionHandle, isPosition, positionPts } from '../../lib/tv/position';
import { autoStep, buildFootprints, footprintSweeps, sessionSteps, stepLadder } from '../../lib/tv/footprint';
import { buildTickFootprints, cutTickSeries, mergeFootprints, type TickFootprint, type TickSeries, withoutSpreadVolume } from '../../lib/tv/tick-footprint';
import { loadTickDays } from '../../lib/tv/tick-days';
import {
  CATALOG,
  DEFAULT_INDICATORS,
  type IndicatorCfg,
  AVP_ROWS,
  AVP_VP,
  SVP_DEFAULTS,
  VOL_DOWN_DEFAULT,
  VOL_MA_DEFAULT,
  VOL_UP_DEFAULT,
  avpOf,
  catalogOf,
  dpdOf,
  indicatorLabel,
  makeIndicator,
  AR_TEMPLATE,
  svpOf,
} from '../../lib/tv/indicator-defs';
import {
  type Series,
  atr,
  bollinger,
  ema,
  macd,
  relativeVolume,
  rsi,
  sma,
  vwap,
} from '../../lib/tv/indicators';
import {
  type CvdCandle,
  anchorKey,
  closingPrintCandles,
  computeCvd,
  nseClosingPrints,
} from '../../lib/tv/cvd';
import { type LayoutSync, loadSync, SYNC_KEY } from '../../lib/tv/layout';

/** A crosshair shared with the other charts of the layout: its moment (unix s), and price for charts of `symbol`. */
type XhairMsg = { t: number; price: number; symbol: string };
import { load, save } from '../../lib/tv/storage';
import { resolveDisplayTz, setDisplayTz, useDisplayTzSetting } from '../../lib/tv/display-tz';

/** The level an opened trade was taken at (previous-session, weekly, gamma …), as a labelled line; a box gets both edges. */
function tradeLevelLines(series: ISeriesApi<SeriesType, Time>, level: TradeLevel | null | undefined): IPriceLine[] {
  if (!level) return [];
  const { title, color } = levelMark(level);
  const line = (price: number, label: string) =>
    series.createPriceLine({ price, color, lineWidth: 2 as LineWidth, lineStyle: LineStyle.LargeDashed, axisLabelVisible: true, title: label });
  return level.to == null ? [line(level.price, title)] : [line(level.price, title), line(level.to, '')];
}

const VIEW_KEY = 'tv:view';

/** Index of the last candle starting at or before `t` (unix s); 0 when every candle is later. */
function lastBarAtOrBefore(bars: readonly { time: unknown }[], t: number): number {
  let lo = 0;
  let hi = bars.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((bars[mid]!.time as number) <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}
const REPLAY_KEY = 'tv:replay';
const PRICE_LEGEND_KEY = 'tv:priceLegendOpen';
const GAMMA_AXIS_LABELS_KEY = 'tv:allGammaAxisLabels';
const UTILITY_PANEL_KEY = 'tv:workspaceUtilityPanel';
const OLD_UTILITY_PANELS: [UtilityPanel, string][] = [
  ['delta', 'tv:deltaOpen'],
  ['cvd', 'tv:cvdOpen'],
  ['fvg', 'tv:fvgOpen'],
  ['poc', 'tv:pocOpen'],
  ['screener', 'tv:screenerOpen'],
  ['notes', 'tv:notesOpen'],
  ['watchlist', 'tv:watchOpen'],
];


/** The pieces of the chart that a multi-chart layout hosts once for all panes (see chart-layout.tsx). */
export interface TvEmbed {
  /** 0 = the main chart (keeps the plain storage keys); others keep their own symbol / timeframe / indicators. */
  pane: number;
  active: boolean;
  onActivate: () => void;
  /** More than one chart on screen: outline the active one. */
  multi: boolean;
  topSlot: HTMLElement | null;
  leftSlot: HTMLElement | null;
  railSlot: HTMLElement | null;
  bottomSlot: HTMLElement | null;
}

const NO_FOOTPRINTS: (TickFootprint | null)[] = [];
const paneKey = (key: string, pane: number) => (pane > 0 ? `${key}:p${pane}` : key);
/** The contract trading now, for an expired one: TCS26DECFUT.NFO → TCS1!.NFO. */
const currentContract = (symbol: string) => `${marketOf(symbol)}1!.NFO`;
/**
 * True when a live merge changed nothing, so the old array can be kept and nothing downstream rebuilds (footprints,
 * indicators, the AR strategy). Compares the same length and every bar of the last `n` (the poll's own window, so a
 * correction to an earlier candle in it is not dropped).
 */
function sameTail(cur: Bar[], merged: Bar[], n = 1): boolean {
  if (merged.length !== cur.length) return false;
  for (let k = 1; k <= Math.min(n, merged.length); k++) {
    const a = merged[merged.length - k]!;
    const b = cur[cur.length - k]!;
    if (
      a.time !== b.time ||
      a.open !== b.open ||
      a.close !== b.close ||
      a.high !== b.high ||
      a.low !== b.low ||
      a.volume !== b.volume
    )
      return false;
  }
  return true;
}
/** Saved chart window. Pinned = candle times at both edges; live = width and right padding in bars, so the chart keeps following the newest candle. */
type SavedView = { from: number; to: number } | { live: true; span: number; pad: number };
import {
  TIMEFRAMES,
  aggregateBars,
  formatCrosshairTime,
  heikinAshi,
  mergeBars,
  pricePrecision,
  sessionDay,
  timeframeById,
  wallClock,
} from '../../lib/tv/timeframes';
import type { Bar, BarsResponse, SymbolMeta } from '../../lib/tv/types';
import { RightRail, type UtilityPanel } from './right-rail';
import { NotesPanel } from './notes-panel';
import { WatchlistPanel, type WatchItem } from './watchlist-panel';
import { useCompact } from '../../lib/tv/use-compact';
import { BottomBar, type PriceScale, type RangeId } from './bottom-bar';
import { ScreenerPanel } from '../screener/screener-panel';
import type { ScreenerRow } from '../../lib/screener/types';
import {
  bestSetup,
  liveRank,
  pocCandidates,
  POC_DEFAULTS,
  type PocConfig,
} from '../../lib/screener/poc-retest';
import { zoneClock } from '../../lib/screener/relvol';
import { PocSettingsDialog, POC_VIEW_DEFAULTS, type PocView } from './poc-settings';
import { PocScannerPanel } from './poc-scanner-panel';
import type { TradeMarks } from '../../lib/screener/poc-eval';
import { DrawingsPrimitive } from './drawings-primitive';
import { NewsPrimitive } from './news-primitive';
import { foldTrailingTick, intervalSecs } from '../../lib/tv/clean-bars';
import { DeltaPrimitive, type DeltaMark } from './delta-primitive';
import { CvdDivPrimitive, type CvdDivMark } from './cvd-div-primitive';
import {
  CVD_DIV_DEFAULTS,
  type CvdDivergence,
  findCvdDivergences,
  divergenceSize,
  intrabarUsable,
  nearSetup,
} from '../../lib/tv/cvd-divergence';
import { DeltaPanel } from './delta-panel';
import { CvdPanel, type CvdFilter, type CvdItem } from './cvd-panel';
import { FvgPrimitive, type FvgMark } from './fvg-primitive';
import { PocPrimitive } from './poc-primitive';
import { BigTradesPrimitive, type BigTradeDot } from './big-trades-primitive';
import type { BigTradesUi } from './big-trades-control';
import {
  aggregate as aggregateTrades,
  estimateFromBars,
  BIG_TRADES_DEFAULTS,
  type Trade as TapeTrade,
} from '../../lib/tv/bigtrades';
import { FvgPanel, FVG_VIEW_DEFAULTS, type FvgView } from './fvg-panel';
import { FVG_ATR_LEN, FVG_DEFAULTS, type FvgConfig, findFvgs } from '../../lib/tv/fvg';
import {
  DELTA_DEFAULTS,
  type DeltaConfig,
  type DeltaView,
  DELTA_VIEW_DEFAULTS,
  inDeltaView,
  deltaDepthDays,
  type PlacedDivergence,
  barContaining,
  findDeltaDivergences,
} from '../../lib/tv/delta-divergence';
import { deltaBySymbol, deltaDay, isDeltaSymbol } from '../../lib/tv/delta-market';
import { deltaStep } from '../../lib/tv/delta-session';
import { SessionsPrimitive } from './sessions-primitive';
import { SessionProfilePrimitive } from './session-profile-primitive';
import { GexPanel } from './gex-panel';
import { GexHistogramProbe } from './gex-histogram';
import { ArPrimitive } from './ar-primitive';
import { ArPanel } from './ar-panel';
import { StrategyTesterPanel, type StrategyTesterTab, loadCosts, saveCosts } from './strategy-tester-panel';
import { contractSpec, costPoints as testerCostPoints, type CostCfg, grossPoints, tradeCost } from '../../lib/tv/strategy-tester';
import {
  avrDays,
  biasLadder,
  dailyAtrByDay,
  type DecoderZone,
  decoderZones,
  environment,
  rangeFib,
  weekPivots,
  RANGE_ROWS,
  weekRanges,
  sessionBoxes,
  structureTrend,
  structureLabels,
  swings,
  arMarket,
  nseFrontMonthSince,
} from '../../lib/tv/ar';
import { AR_STRATEGY_DEFAULTS, type ArStrategyCfg, type ArTrade, runArStrategy } from '../../lib/tv/ar-strategy';
import { gammaDiff } from '../../lib/tv/ar-gamma-diff';
import { dropGamma, onShared, readShared, sameCfg, sharedPart, withShared, writeShared } from '../../lib/tv/ar-shared';
import { type GammaScope, type GammaSnap, gammaLevelInfo, gammaSet } from '../../lib/tv/gamma-history';
import { type TradeLevel, tradeLevel } from '../../lib/tv/ar-location';
import { type TradeFocus, parseTradeParam } from '../../lib/tv/trade-focus';
import { whenIst } from '../../lib/tv/recorded-run';
import { chartChannel } from '../../lib/tv/open-chart';
import { endWithSession, stackedZones } from '../../lib/tv/stacked-imbalance';
import { GEX_STRIP_WIDTH, GexProfilePrimitive } from './gex-profile-primitive';
import {
  extendedMask,
  hasExtendedBars,
  runs,
  sessionBreaks,
  sessionFor,
} from '../../lib/tv/sessions';
import { ReplayBar } from './replay-bar';
import { ArBookedCard } from './ar-booked-card';
import { levelMark } from './location-tag';
import { type TradeFocusMark, TradeFocusPrimitive } from './trade-focus-primitive';
import {
  PaperOrderDialog,
  DEFAULT_PREFS,
  PaperPanel,
  PaperTicket,
  type DialogInit,
  type OrderRequest,
  type TradingPrefs,
} from './paper-panel';
import { ArAutoLevels, PaperOverlay, type QuickOrder } from './paper-overlay';
import { useArAuto, markArSettingsEdited, useArAutoSettingsSync } from './use-ar-auto';
import { arAutoStatusLine, chartMarket, marketOf } from '../../lib/tv/ar-auto';
import { isDatedFuture } from '../../lib/tv/trade-contract';
import { BrokerPanel } from './broker-panel';
import { TradeDialog } from './trade-dialog';
import {
  cancelOrder as paperCancel,
  closePosition as paperClose,
  OLD_DEFAULT_CAPITAL,
  accountCurrency,
  equityOf,
  newAccount,
  newAccounts,
  splitAccount,
  type Accounts,
  placeMarket,
  placePending,
  moveOrder as paperMove,
  updateOrder as paperUpdate,
  reversePosition as paperReverse,
  closePart as paperClosePart,
  breakevenStop as paperBreakeven,
  cancelOrders as paperCancelOrders,
  flattenSymbol as paperFlatten,
  setBracket as paperBracket,
  step as paperStep,
  updateSettings as paperSettings,
  marginRule as paperMarginRule,
  pointValue as paperPointValue,
  type PaperState,
} from '../../lib/tv/paper';
import { DEFAULT_ROWS } from '../../lib/tv/volume-profile';
import { completedCount, formingCandle, nextReplayEnd, startReplayEnd } from '../../lib/tv/replay';
import { groupByBar } from '../../lib/tv/news-markers';
import type { NewsItem, NewsResponse } from '../../lib/tv/news-types';
import { GEX_LINES, type GexResponse, fmtGex, gexHistogramMode, gexLineColor, gexLineOn } from '../../lib/tv/gex';
import { FootprintView, STRIP_ROW, type FootprintData } from './footprint-series';
import { FootprintCoverage } from './footprint-coverage';
import { useTickSteps } from './use-tick-steps';
import { Icons } from './icons';
import { IndicatorPicker, IndicatorSettings } from './indicator-dialog';
import { LeftToolbar, type Tool, SVP_KEY, ZOOM_IN_KEY, toolForKey } from './left-toolbar';
import { HotkeySettingsDialog } from './hotkey-settings';
import {
  DEFAULT_HOTKEYS,
  actionFor,
  mergeHotkeys,
  passiveLimit,
  type HotkeyAction,
  type HotkeySettings,
} from '../../lib/tv/hotkeys';
import { FibSettingsDialog } from './fib-settings';
import { LineSettingsDialog } from './line-settings';
import { VpSettingsDialog } from './vp-settings';
import { PositionSettings } from './position-settings';
import { SymbolSearch } from './symbol-search';
import { type ChartType, type FootprintUi, TopBar } from './top-bar';

const FONT = '-apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif';
const UP = '#089981';
const DOWN = '#f23645';
/** Right price axis width without the GEX column. */
const PRICE_AXIS_WIDTH = 72;
const VOL_UP = 'rgba(8, 153, 129, 0.5)';
const VOL_DOWN = 'rgba(242, 54, 69, 0.5)';
const CLEAR = 'rgba(0,0,0,0)';

interface Settings {
  symbol: string;
  tfId: string;
  chartType: ChartType;
  indicators: IndicatorCfg[];
  fp: FootprintUi;
  news: boolean;
  sessions: boolean;
}

const DEFAULT_SETTINGS: Settings = {
  symbol: 'RELIANCE.NS',
  tfId: '5m',
  chartType: 'candles',
  indicators: DEFAULT_INDICATORS,
  fp: {
    on: false,
    auto: true,
    step: 0.05,
    imbalance: 3,
    showDelta: true,
    valueAreaPct: 70,
    highlight: true,
    stackedLevels: 0,
    style: 'profile',
    sweepX: 4,
  },
  news: true,
  sessions: true,
};

// ── indicator computation ────────────────────────────────────────────────

interface Line {
  key: string;
  label?: string;
  color: string;
  /** For a candle line: the close of each candle (what the legend and the axis follow). */
  values: Series;
  kind: 'line' | 'hist' | 'candle';
  ohlc?: CvdCandle[];
}

interface Computed {
  cfg: IndicatorCfg;
  /** Pane index the indicator draws in (0 = price pane). */
  pane: number;
  lines: Line[];
}

function computeIndicators(
  indicators: IndicatorCfg[],
  bars: Bar[],
  timeZone: string,
  sub: Bar[],
  secs: number,
  regular?: (time: number) => boolean,
  prints?: { sub: boolean[]; bars: boolean[] },
): Computed[] {
  const closes = bars.map((b) => b.close);
  const volumes = bars.map((b) => b.volume);
  let nextPane = 1;
  return indicators.map((cfg) => {
    const where = catalogOf(cfg.type).where;
    const pane = where === 'pane' ? nextPane++ : 0;
    let lines: Line[] = [];
    switch (cfg.type) {
      case 'volume':
        lines = [{ key: 'vol', color: VOL_UP, values: volumes, kind: 'hist' }];
        if (cfg.volMa) {
          lines.push({
            key: 'ma',
            color: cfg.volMaColor ?? VOL_MA_DEFAULT,
            values: sma(volumes, cfg.length),
            kind: 'line',
          });
        }
        break;
      case 'rvol':
        lines = [
          {
            key: 'rvol',
            color: '#26a69a',
            values: relativeVolume(volumes, cfg.length),
            kind: 'hist',
          },
        ];
        break;
      case 'ema':
        lines = [{ key: 'ema', color: cfg.color, values: ema(closes, cfg.length), kind: 'line' }];
        break;
      case 'sma':
        lines = [{ key: 'sma', color: cfg.color, values: sma(closes, cfg.length), kind: 'line' }];
        break;
      case 'vwap':
        lines = [
          {
            key: 'vwap',
            color: cfg.color,
            values: vwap(bars, (t) => sessionDay(t, timeZone)),
            kind: 'line',
          },
        ];
        break;
      case 'bb': {
        const bb = bollinger(closes, cfg.length, cfg.mult ?? 2);
        lines = [
          { key: 'basis', color: '#ff6d00', values: bb.basis, kind: 'line' },
          { key: 'upper', color: cfg.color, values: bb.upper, kind: 'line' },
          { key: 'lower', color: cfg.color, values: bb.lower, kind: 'line' },
        ];
        break;
      }
      case 'macd': {
        const m = macd(closes, cfg.length, cfg.length2 ?? 26, cfg.length3 ?? 9);
        lines = [
          { key: 'hist', color: '#26a69a', values: m.hist, kind: 'hist' },
          { key: 'macd', color: '#2962ff', values: m.macd, kind: 'line' },
          { key: 'signal', color: '#ff6d00', values: m.signal, kind: 'line' },
        ];
        break;
      }
      case 'atr':
        lines = [{ key: 'atr', color: '#f23645', values: atr(bars, cfg.length), kind: 'line' }];
        break;
      case 'rsi':
        lines = [{ key: 'rsi', color: '#7e57c2', values: rsi(closes, cfg.length), kind: 'line' }];
        break;
      case 'svp':
      case 'avp':
      case 'gex':
      case 'arsess':
      case 'avr':
      case 'arfib':
      case 'arstruct':
      case 'arenv':
      case 'arstrat':
      case 'arstack':
      case 'ardpd':
        // Drawn by SessionProfilePrimitive / DrawingsPrimitive / ArPrimitive / price lines, not as a series.
        lines = [];
        break;
      case 'cvd': {
        const anchor = cfg.anchor ?? 'session';
        const ohlc = computeCvd(
          bars,
          sub,
          secs,
          (t) => anchorKey(sessionDay(t, timeZone), anchor),
          regular,
          prints,
        );
        lines = [{ key: 'cvd', color: UP, values: ohlc.map((c) => c.close), kind: 'candle', ohlc }];
        break;
      }
    }
    return { cfg, pane, lines };
  });
}

const fmtVolume = (v: number) =>
  v >= 1e7
    ? `${(v / 1e6).toFixed(2)}M`
    : v >= 1e6
      ? `${(v / 1e6).toFixed(2)}M`
      : v >= 1e3
        ? `${(v / 1e3).toFixed(2)}K`
        : `${Math.round(v)}`;

/** A signed volume as TradingView prints it: 1.23K, −45.6K, 2.1M. */
const fmtDelta = (v: number) => {
  const a = Math.abs(v);
  const s =
    a >= 1e6
      ? `${(a / 1e6).toFixed(2)}M`
      : a >= 1e3
        ? `${(a / 1e3).toFixed(2)}K`
        : `${Math.round(a)}`;
  return v < 0 ? `−${s}` : s;
};

const histColor = (cur: number, prev: number | null) =>
  cur >= 0
    ? prev != null && cur >= prev
      ? '#26a69a'
      : '#b2dfdb'
    : prev != null && cur <= prev
      ? '#ff5252'
      : '#ffcdd2';

// ── main component ───────────────────────────────────────────────────────

interface Latest {
  tool: Tool;
  magnet: boolean;
  keep: boolean;
  lockAll: boolean;
  drawings: Drawing[];
  selectedId: string | null;
  bars: Bar[];
  /** Which right-hand lists are showing, so a click on the chart can pick the matching row. */
  deltaOpen: boolean;
  cvdOpen: boolean;
  fvgOpen: boolean;
}

type Drag =
  | { mode: 'create'; startX: number; startY: number; moved: boolean }
  | {
      mode: 'move';
      id: string;
      pane: string | null;
      orig: Drawing;
      startLogical: number;
      startPrice: number;
      moved: boolean;
    }
  | { mode: 'handle'; id: string; pane: string | null; handle: number; moved: boolean };

export function TvChart({
  layoutSlot,
  embed,
}: { layoutSlot?: React.ReactNode; embed?: TvEmbed } = {}) {
  const pane = embed?.pane ?? 0;
  const activeRef = useRef(true);
  activeRef.current = embed ? embed.active : true;
  /** Chrome shared by every chart of a layout (top bar, drawing tools, side panels) is shown once, for the active chart. */
  const chrome = (slot: HTMLElement | null | undefined, node: ReactNode): ReactNode =>
    !embed ? node : embed.active && slot ? createPortal(node, slot) : null;
  const rootRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainRef = useRef<{ key: string; series: ISeriesApi<SeriesType, Time> } | null>(null);
  const footRef = useRef<ISeriesApi<'Custom', Time> | null>(null);
  const footViewRef = useRef<FootprintView | null>(null);
  const primRef = useRef<DrawingsPrimitive | null>(null);
  /** Drawing layers of the indicator panes, by indicator id; rebuilt with the indicator series. */
  const subPrimsRef = useRef<
    Map<string, { prim: DrawingsPrimitive; series: ISeriesApi<SeriesType, Time> }>
  >(new Map());
  const newsPrimRef = useRef<NewsPrimitive | null>(null);
  const sessionsPrimRef = useRef<SessionsPrimitive | null>(null);
  const svpPrimRef = useRef<SessionProfilePrimitive | null>(null);
  const gexPrimRef = useRef<GexProfilePrimitive | null>(null);
  const arPrimRef = useRef<ArPrimitive | null>(null);
  const deltaPrimRef = useRef<DeltaPrimitive | null>(null);
  const fvgPrimRef = useRef<FvgPrimitive | null>(null);
  const btPrimRef = useRef<BigTradesPrimitive | null>(null);
  const pocPrimRef = useRef<PocPrimitive | null>(null);
  const tradePrimRef = useRef<TradeFocusPrimitive | null>(null);
  /** The POC retest indicator: every recent untested POC on whatever chart is open (the scanner pick has its own). */
  const pocIndPrimRef = useRef<PocPrimitive | null>(null);
  /** CVD divergence layers: one on the price pane, one in each CVD pane (by indicator id). */
  const cvdDivMainRef = useRef<CvdDivPrimitive | null>(null);
  const cvdDivSubRef = useRef<Map<string, CvdDivPrimitive>>(new Map());
  const indStructRef = useRef<{
    key: string;
    entries: { line: Line; cfgId: string; series: ISeriesApi<SeriesType, Time> }[];
  }>({
    key: '',
    entries: [],
  });
  const intradayRef = useRef(true);
  const viewKeyRef = useRef('');

  // persisted settings
  const [ready, setReady] = useState(false);
  const [symbol, setSymbol] = useState(DEFAULT_SETTINGS.symbol);
  const [localTesterCosts, setLocalTesterCosts] = useState<{ symbol: string; costs: CostCfg } | null>(null);
  const testerCosts = useMemo(
    () => localTesterCosts?.symbol === symbol ? localTesterCosts.costs : loadCosts(symbol),
    [localTesterCosts, symbol],
  );
  useEffect(() => {
    if (embed && !embed.active) setLocalTesterCosts(null);
    else setLocalTesterCosts({ symbol, costs: loadCosts(symbol) });
  }, [symbol, embed?.active]);
  const updateTesterCosts = (costs: CostCfg) => {
    setLocalTesterCosts({ symbol, costs });
    saveCosts(symbol, costs);
  };
  const [tfId, setTfId] = useState(DEFAULT_SETTINGS.tfId);
  const [chartType, setChartType] = useState<ChartType>(DEFAULT_SETTINGS.chartType);
  const [indicators, setIndicators] = useState<IndicatorCfg[]>(DEFAULT_SETTINGS.indicators);
  const [fp, setFp] = useState<FootprintUi>(DEFAULT_SETTINGS.fp);
  const [newsOn, setNewsOn] = useState(DEFAULT_SETTINGS.news);
  const [sessionsOn, setSessionsOn] = useState(DEFAULT_SETTINGS.sessions);
  const [news, setNews] = useState<{ symbol: string; res: NewsResponse } | null>(null);
  const [newsHover, setNewsHover] = useState<number | null>(null);
  const [newsPinned, setNewsPinned] = useState<number | null>(null);
  const [bigTradeTip, setBigTradeTip] = useState<BigTradeDot | null>(null);
  const [deltaTip, setDeltaTip] = useState<number | null>(null);
  const [newsExpanded, setNewsExpanded] = useState(false);
  // replay: `replayEnd` is the cut-off instant (unix s); null = live chart
  const [replayEnd, setReplayEnd] = useState<number | null>(null);
  const [replayPick, setReplayPick] = useState(false);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState(3);
  const [replayStartTick, setReplayStartTick] = useState(0);
  const replayEndRef = useRef<number | null>(null);
  /** The symbol the active replay belongs to. */
  const replaySymbolRef = useRef<string | null>(null);
  const replayPickRef = useRef(false);
  /** Set each render once the paper account exists: handles a trading hotkey, true when it did. */
  const hotkeyRef = useRef<((e: KeyboardEvent) => boolean) | null>(null);
  const fullTimesRef = useRef<number[]>([]);
  const fineTimesRef = useRef<number[]>([]);
  const tfSecsRef = useRef(300);

  // scale
  const [priceScale, setPriceScale] = useState<PriceScale>('linear');
  const [autoScale, setAutoScale] = useState(true);

  // data
  const [raw, setRaw] = useState<{ key: string; bars: Bar[] }>({ key: '', bars: [] });
  const [subRaw, setSubRaw] = useState<Bar[]>([]);
  const firstWallRef = useRef<{ key: string; time: number } | null>(null);
  // View to put back after a refresh: the candle times at the chart's edges (not indices: older bars arrive later).
  const pendingViewRef = useRef<SavedView | null>(null);
  // NSE stocks: chart bars older than Yahoo's intraday history (60 days), from Upstox, while the delta panel is open
  const [older, setOlder] = useState<{ key: string; bars: Bar[] }>({ key: '', bars: [] });
  // Bars under the delta panel's 15-minute candles, tagged with the symbol they belong to: 1-minute (four 7-day
  // windows, ~4 weeks) and 5-minute (60 days, used where 1-minute bars do not reach)
  const [deltaSub, setDeltaSub] = useState<{ symbol: string; bars: Bar[]; bars5: Bar[] }>({
    symbol: '',
    bars: [],
    bars5: [],
  });
  const [meta, setMeta] = useState<SymbolMeta | null>(null);
  /** The details are this symbol's (they arrive with its candles). */
  const metaHere = meta?.symbol === symbol;
  /** An expired contract (an old trade's own): its last candle. It has no live price. */
  const endedAt = metaHere ? (meta?.endedAt ?? null) : null;
  /** When this symbol's candles end is known: at once, except for a dated contract, which may have expired. */
  const endKnown = metaHere || !isDatedFuture(symbol);
  const [status, setStatus] = useState<'loading' | 'ok' | 'error'>('loading');
  const [error, setError] = useState('');

  // interaction
  const [tool, setTool] = useState<Tool>('cursor');
  const [magnet, setMagnet] = useState(false);
  const [keep, setKeep] = useState(false);
  const [lockAll, setLockAll] = useState(false);
  const [hideAll, setHideAll] = useState(false);
  const [drawState, setDrawState] = useState<{ symbol: string; list: Drawing[] }>({
    symbol: '',
    list: [],
  });
  const [draft, setDraft] = useState<Drawing | null>(null);
  const [measure, setMeasure] = useState<Drawing | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** Inline label editor for the text tool (replaces window.prompt): position in wrap pixels. */
  const [textEdit, setTextEdit] = useState<{ x: number; y: number; value: string } | null>(null);
  const textCommitRef = useRef<((value: string) => void) | null>(null);
  const textValueRef = useRef('');
  const [posEditId, setPosEditId] = useState<string | null>(null);
  const [fibEditId, setFibEditId] = useState<string | null>(null);
  const [lineEditId, setLineEditId] = useState<string | null>(null);
  const [vpEditId, setVpEditId] = useState<string | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [histTick, setHistTick] = useState(0);
  const history = useRef<{ past: Drawing[][]; future: Drawing[][] }>({ past: [], future: [] });

  // dialogs / panes
  const [showSearch, setShowSearch] = useState<false | 'chart' | 'watchlist'>(false);
  const compact = useCompact();
  const [utilityPanel, setUtilityPanel] = useState<UtilityPanel | null>('watchlist');
  const [compactWatchOpen, setCompactWatchOpen] = useState(false);
  const watchOpen = compact ? compactWatchOpen : utilityPanel === 'watchlist';
  const screenerOpen = utilityPanel === 'screener';
  const pocOpen = utilityPanel === 'poc';
  const deltaOpen = utilityPanel === 'delta';
  const cvdOpen = utilityPanel === 'cvd';
  const fvgOpen = utilityPanel === 'fvg';
  const [pendingWatch, setPendingWatch] = useState<WatchItem | null>(null);
  const clearPendingWatch = useCallback(() => setPendingWatch(null), []);
  /** The setup picked in the POC scanner: drawn on the chart while its symbol is shown and the panel is open. */
  const [pocPick, setPocPick] = useState<ScreenerRow | null>(null);
  /** With a pick from the Tracked tab: that setup's fill and exit, drawn over its zone. */
  const [pocTrade, setPocTrade] = useState<TradeMarks | null>(null);
  /** The pick the chart last centred on, so a refresh of the bars does not yank the view back. */
  const pocJumped = useRef<ScreenerRow | null>(null);
  /** First bar's time when it centred, and when the pick was clicked: see the pick effect. */
  const pocJumpedFirst = useRef(0);
  const pocOpenedAt = useRef(0);
  // POC retest indicator: on the chart (legend row) with its own eye, settings and dialog.
  /** Auto-hide the top bar to give the chart the room; it slides back in when the pointer touches the top edge. */
  const [topBarHidden, setTopBarHidden] = useState(false);
  /** Right after hiding, the pointer is still over the bar; it must leave once before hovering can bring the bar back. */
  const [topBarPeek, setTopBarPeek] = useState(true);
  useEffect(() => {
    setTopBarHidden(load<boolean>('tv:topBarHidden', false));
  }, []);
  const [pocOn, setPocOn] = useState(false);
  const [pocMarks, setPocMarks] = useState(true);
  const [pocCfg, setPocCfg] = useState<PocConfig>(POC_DEFAULTS);
  const [pocView, setPocView] = useState<PocView>(POC_VIEW_DEFAULTS);
  const [pocSettings, setPocSettings] = useState(false);
  useEffect(() => {
    setPocOn(load<boolean>('tv:pocOn', false));
    setPocMarks(load<boolean>('tv:pocMarks', true));
    setPocCfg({ ...POC_DEFAULTS, ...load<Partial<PocConfig>>('tv:pocCfg', {}) });
    setPocView({ ...POC_VIEW_DEFAULTS, ...load<Partial<PocView>>('tv:pocView', {}) });
  }, []);
  const [deltaCfg, setDeltaCfg] = useState<DeltaConfig>(DELTA_DEFAULTS);
  const [deltaMarks, setDeltaMarks] = useState(true);
  const [deltaView, setDeltaView] = useState<DeltaView>(DELTA_VIEW_DEFAULTS);
  const [deltaPick, setDeltaPick] = useState<number | null>(null);
  const [cvdFilter, setCvdFilter] = useState<CvdFilter>('all');
  const [cvdShowFailed, setCvdShowFailed] = useState(true);
  const [cvdPick, setCvdPick] = useState<number | null>(null);
  // One switch that takes every delta- and CVD-divergence tag and line off the chart (the side panels still list them).
  const [hideDivs, setHideDivs] = useState(false);
  // While everything is hidden, the indicators the user brought back one by one (indicator ids, 'delta-div', 'fvg').
  const [revealed, setRevealed] = useState<string[]>([]);
  const hiddenAll = (id: string) => hideDivs && !revealed.includes(id);
  // "On chart" (the indicator is listed in the legend and keeps drawing) is separate from its side panel being open.
  const [deltaOn, setDeltaOn] = useState(false);
  const [fvgOn, setFvgOn] = useState(false);
  const deltaActive = deltaOn || deltaOpen;
  const fvgActive = fvgOn || fvgOpen;
  const [fvgCfg, setFvgCfg] = useState<FvgConfig>(FVG_DEFAULTS);
  const [fvgView, setFvgView] = useState<FvgView>(FVG_VIEW_DEFAULTS);
  const [fvgMarks, setFvgMarks] = useState(true);
  const [fvgPick, setFvgPick] = useState<number | null>(null);
  // Big Trades bubbles: a sampled tape from scripts/capture_ticks.py (see lib/tv/bigtrades.ts).
  const [btUi, setBtUi] = useState<BigTradesUi>({ on: false, ...BIG_TRADES_DEFAULTS });
  const [btTape, setBtTape] = useState<{
    trades: TapeTrade[];
    coverage: number | null;
    days: string[];
  }>({ trades: [], coverage: null, days: [] });
  useEffect(() => {
    setBtUi((u) => ({ ...u, ...load<Partial<BigTradesUi>>('tv:bigTrades', {}) }));
  }, []);
  useEffect(() => {
    const savedPanel = load<UtilityPanel | null | undefined>(UTILITY_PANEL_KEY, undefined);
    if (savedPanel === undefined) {
      const previous = load<UtilityPanel | null | undefined>('tv:utilityPanel', undefined);
      const migrated = previous === undefined
        ? OLD_UTILITY_PANELS.find(([, key]) => load<boolean>(key, false))?.[0] ?? null
        : previous;
      const active = migrated === 'watchlist' ? null : migrated;
      setUtilityPanel(active);
      save(UTILITY_PANEL_KEY, active);
      if (load<boolean>('tv:deltaOpen', false)) save('tv:deltaOn', true);
      if (load<boolean>('tv:fvgOpen', false)) save('tv:fvgOn', true);
    } else {
      setUtilityPanel(savedPanel);
    }

    const saved = load<Partial<DeltaConfig>>('tv:deltaCfg', {});
    setDeltaCfg({
      delta: saved.delta ?? DELTA_DEFAULTS.delta,
      wick: saved.wick ?? DELTA_DEFAULTS.wick,
      dominance: saved.dominance ?? DELTA_DEFAULTS.dominance,
      rvol: saved.rvol ?? DELTA_DEFAULTS.rvol,
      within: saved.within ?? DELTA_DEFAULTS.within,
      closeBreak: saved.closeBreak ?? DELTA_DEFAULTS.closeBreak,
      missed: saved.missed ?? DELTA_DEFAULTS.missed,
    });
    setDeltaView({ ...DELTA_VIEW_DEFAULTS, ...load<Partial<DeltaView>>('tv:deltaView', {}) });
    setDeltaMarks(load<boolean>('tv:deltaMarks', true));
    setCvdFilter(load<CvdFilter>('tv:cvdFilter', 'all'));
    setCvdShowFailed(load<boolean>('tv:cvdShowFailed', true));
    setHideDivs(load<boolean>('tv:hideDivs', false));
    setDeltaOn(load<boolean>('tv:deltaOn', false));
    setFvgOn(load<boolean>('tv:fvgOn', false));
    setFvgCfg({ ...FVG_DEFAULTS, ...load<Partial<FvgConfig>>('tv:fvgCfg', {}) });
    setFvgView({ ...FVG_VIEW_DEFAULTS, ...load<Partial<FvgView>>('tv:fvgView', {}) });
    setFvgMarks(load<boolean>('tv:fvgMarks', true));
  }, []);
  const [showIndicators, setShowIndicators] = useState(false);
  const [settingsId, setSettingsId] = useState<string | null>(null);
  /** Indicator whose pane is maximized (every other pane shrunk to its legend row); not persisted. */
  const [maxPaneId, setMaxPaneId] = useState<string | null>(null);
  const [paneEls, setPaneEls] = useState<(HTMLElement | null)[]>([]);
  const [priceLegendOpen, setPriceLegendOpen] = useState(false);
  useEffect(() => setPriceLegendOpen(load<boolean>(paneKey(PRICE_LEGEND_KEY, pane), false)), [pane]);
  const [candleDetailsOpen, setCandleDetailsOpen] = useState(false);
  const candleDetailsId = useId();
  /** The price pane's legend (title, OHLC, ticket, indicator rows); canvas labels keep clear of its rows. */
  const legendRef = useRef<HTMLDivElement>(null);

  const tf = timeframeById(tfId);
  const timeZone = meta?.timezone ?? 'UTC';
  const displayTzSetting = useDisplayTzSetting();
  // Axis / crosshair / clock zone. Daily and longer candles keep the exchange's dates, as TradingView does.
  const displayTz = tf.intraday ? resolveDisplayTz(displayTzSetting, timeZone) : timeZone;
  intradayRef.current = tf.intraday;

  // ── derived data ──────────────────────────────────────────────────────
  const rawBars = useMemo(() => {
    const first = raw.bars[0]?.time;
    if (
      !deltaActive ||
      first == null ||
      older.key !== `${symbol}|${tf.source}` ||
      !raw.key.startsWith(`${symbol}|${tf.source}|`)
    ) {
      return raw.bars;
    }
    const before = older.bars.filter((b) => b.time < first);
    return before.length ? [...before, ...raw.bars] : raw.bars;
  }, [raw.bars, raw.key, older, deltaActive, symbol, tf.source]);
  const fullBars = useMemo(
    () => (tf.aggregateSecs ? aggregateBars(rawBars, tf.aggregateSecs, timeZone) : rawBars),
    [rawBars, tf.aggregateSecs, timeZone],
  );
  // The footprint's own 1-minute fetch reaches 7 days back; with the delta panel open, or CVD on the chart, the
  // ~4-week 1-minute bars (same symbol) are used instead, so the older candles have real intrabars too.
  // Replay builds the forming candle from 1-minute bars, so it wants them too.
  const replayWanted = replayEnd != null || replayPick;
  const cvdOn = indicators.some((i) => i.type === 'cvd');
  // Stacked imbalances (and the AR strategy's optional check on them) read the footprint, so they want the ~4-week
  // 1-minute bars and footprints even with the footprint display off.
  const stackWanted = indicators.some((i) => i.type === 'arstack' || i.type === 'arstrat');
  const fpData = fp.on || stackWanted;
  // On 1D and above the SVP is one profile per candle, built from the minute bars underneath (as TradingView does).
  const svpDaily = !tf.intraday && indicators.some((i) => i.type === 'svp' && !i.hidden);
  const subBars =
    tf.source === '1m'
      ? rawBars
      : (deltaActive || cvdOn || svpDaily || replayWanted || stackWanted) &&
          deltaSub.symbol === symbol &&
          deltaSub.bars.length > subRaw.length
        ? deltaSub.bars
        : subRaw;
  // Replay: only candles complete at the cut-off exist as far as every indicator, drawing and badge is concerned.
  // The candle still forming at the cut-off is rebuilt from the 1-minute bars played so far.
  const fineTimes = useMemo(() => subBars.map((b) => b.time), [subBars]);
  const fullTimes = useMemo(() => fullBars.map((b) => b.time), [fullBars]);
  const bars = useMemo(() => {
    if (replayEnd == null) return fullBars;
    const n = completedCount(fullTimes, tf.secs, replayEnd);
    const done = fullBars.slice(0, n);
    const next = fullBars[n];
    const forming = next ? formingCandle(next, tf.secs, subBars, fineTimes, replayEnd) : null;
    return forming ? [...done, forming] : done;
  }, [fullBars, fullTimes, subBars, fineTimes, replayEnd, tf.secs]);
  fullTimesRef.current = fullTimes;
  fineTimesRef.current = fineTimes;
  tfSecsRef.current = tf.secs;
  replayEndRef.current = replayEnd;
  replayPickRef.current = replayPick;
  const replayAtEnd =
    replayEnd != null && nextReplayEnd(fullTimes, tf.secs, fineTimes, replayEnd) == null;
  // Chart x values: each candle's clock time in the display zone, passed as if UTC (lightweight-charts draws UTC).
  const wall = useMemo(
    () => bars.map((b) => wallClock(b.time, displayTz) as UTCTimestamp),
    [bars, displayTz],
  );
  // The same candles on the exchange's clock, for anything that reasons about the trading session.
  const exWall = useMemo(
    () => (displayTz === timeZone ? wall : bars.map((b) => wallClock(b.time, timeZone) as UTCTimestamp)),
    [bars, wall, displayTz, timeZone],
  );
  const decimals = pricePrecision(bars[bars.length - 1]?.close ?? meta?.price ?? 0);
  // 1-minute candles for volume profiles (never past the replay cut-off); none when the chart already is 1-minute.
  const profileFine = useMemo(() => {
    if (tf.secs <= 60 || !subBars.length) return null;
    return replayEnd == null ? subBars : subBars.filter((b) => b.time < replayEnd);
  }, [subBars, tf.secs, replayEnd]);
  // The footprint's row height. NSE, MCX and Delta: one per session, from the candles before it, as the AR trader and the
  // recorded replays choose it, so the strategy here reads the footprints those trade on (until 2026-12-31 it read them at
  // the newest candles' size, or whatever −/+ had set, and showed other trades). Elsewhere: the newest candles', as the NQ
  // trader's. "Auto" draws these rows; −/+ changes only the drawing.
  const autoSteps = useMemo(() => {
    const delta = deltaBySymbol(symbol);
    if (!tf.intraday || !(delta || timeZone === 'Asia/Kolkata')) return autoStep(bars);
    return delta ? sessionSteps(bars, deltaDay, (before) => deltaStep(delta, before)) : sessionSteps(bars, (t) => sessionDay(t, timeZone));
  }, [bars, symbol, tf.intraday, timeZone]);
  /** The session of a candle where the trader works one session at a time; null elsewhere. */
  const sessionAt = useMemo(() => {
    if (typeof autoSteps === 'number') return null;
    const days = bars.map((b) => (isDeltaSymbol(symbol) ? deltaDay(b.time) : sessionDay(b.time, timeZone)));
    return (i: number) => days[i]!;
  }, [autoSteps, bars, symbol, timeZone]);
  const effectiveStep = fp.auto ? (typeof autoSteps === 'number' ? autoSteps : (autoSteps.at(-1) ?? autoStep(bars))) : fp.step;
  const drawnSteps = fp.auto ? autoSteps : fp.step;
  // Delta divergences on 15-minute candles, using the footprint's own delta for each. Where 1-minute bars cover a
  // candle its delta is built from them; older candles (to ~60 days) fall back to 5-minute bars, flagged as
  // coarser. Stays empty until the bars load, and never uses another symbol's.
  const deltaOk = deltaSub.symbol === symbol;
  const deltaFirst = deltaOk
    ? Math.min(deltaSub.bars[0]?.time ?? Infinity, deltaSub.bars5[0]?.time ?? Infinity)
    : Infinity;
  const deltaLast = deltaOk
    ? Math.max(
        deltaSub.bars[deltaSub.bars.length - 1]?.time ?? 0,
        deltaSub.bars5[deltaSub.bars5.length - 1]?.time ?? 0,
      )
    : 0;
  const setups = useMemo<PlacedDivergence[]>(() => {
    const fine = deltaSub.symbol === symbol ? deltaSub.bars : [];
    const mid = deltaSub.symbol === symbol ? deltaSub.bars5 : [];
    if (!fine.length && !mid.length) return [];
    // the chart's own candles when it is on 15m, otherwise 15m candles built from the 5-minute bars
    const all = tf.id === '15m' ? bars : aggregateBars(mid.length ? mid : fine, 900, timeZone);
    // only candles whose last bar is known (and, in replay, already played)
    const known = Math.max(
      fine.length ? fine[fine.length - 1]!.time + 60 : 0,
      mid.length ? mid[mid.length - 1]!.time + 300 : 0,
    );
    const until = replayEnd == null ? known : Math.min(known, replayEnd);
    const candles = all.filter((c) => c.time + 900 <= until);
    const step = autoStep(candles);
    const fineFrom = fine.length ? fine[0]!.time : Infinity;
    const fineFps = fine.length ? buildFootprints(candles, fine, 900, step) : [];
    const midFps = mid.length ? buildFootprints(candles, mid, 900, step) : [];
    const deltas: (number | null)[] = [];
    const coarse: boolean[] = [];
    candles.forEach((c, i) => {
      const f = c.time >= fineFrom ? fineFps[i] : null; // a candle only partly covered by 1-minute bars is coarse
      if (f) {
        deltas.push(f.delta);
        coarse.push(false);
        return;
      }
      const m = midFps[i];
      deltas.push(m ? m.delta : null);
      coarse.push(!!m);
    });
    const times = bars.map((b) => b.time);
    return findDeltaDivergences(candles, deltas, deltaCfg, coarse).flatMap((d) => {
      if (d.status === 'missed' && !deltaCfg.missed) return [];
      // the chart bar that holds a candle's last minute: when that candle was known
      const chartIndex = barContaining(times, d.time + 840, tf.secs);
      // ...and the one holding its first minute (a 15-minute candle spans three bars on a 5m chart)
      const startChartIndex = barContaining(times, d.time, tf.secs);
      const confirmChartIndex =
        d.confirmTime == null ? null : barContaining(times, d.confirmTime + 840, tf.secs);
      return chartIndex < 0
        ? []
        : [
            {
              ...d,
              chartIndex,
              startChartIndex: startChartIndex < 0 ? chartIndex : startChartIndex,
              confirmChartIndex: confirmChartIndex === -1 ? null : confirmChartIndex,
            },
          ];
    });
  }, [tf.id, tf.secs, deltaSub, symbol, bars, timeZone, replayEnd, deltaCfg]);
  // What the list and the badges show: the chosen date range and minimum |delta| (relative to the newest candle).
  const divergences = useMemo(() => {
    const newest = bars[bars.length - 1]?.time ?? 0;
    return setups.filter((d) => inDeltaView(d, deltaView, newest, (t) => sessionDay(t, timeZone)));
  }, [setups, deltaView, bars, timeZone]);
  // Fair value gaps on the chart's own candles, shown while the panel is open.
  const fvgAll = useMemo(
    () =>
      fvgActive
        ? findFvgs(bars, fvgCfg, fvgCfg.filter === 'atr' ? atr(bars, FVG_ATR_LEN) : [])
        : [],
    [fvgActive, bars, fvgCfg],
  );
  const fvgShown = useMemo(
    () =>
      fvgAll.filter(
        (g) =>
          (fvgView.filter === 'all' || (fvgView.filter === 'bullish') === g.bullish) &&
          (fvgView.invalidated || g.status !== 'invalidated') &&
          (g.against == null || g.against <= fvgView.maxAgainst),
      ),
    [fvgAll, fvgView],
  );
  // NSE futures and stocks: candles the tick recorder covered get a footprint from recorded volume (exact per ~1 s) instead
  // of the 1-minute estimate. See lib/tv/tick-footprint.ts.
  const tickSteps = useTickSteps(symbol, fpData, replayEnd == null);
  // NSE futures: the ticks without calendar-spread volume, for the AR strategy's rules and the footprint drawn (always)
  // (the newest minute's candle may still be behind the ticks, so that minute stays as it is)
  const dropSpreads = symbol.endsWith('.NFO');
  const tickSeries: TickSeries = useMemo(
    () => (dropSpreads ? { ...tickSteps.series, steps: withoutSpreadVolume(tickSteps.series.steps, subBars.slice(0, -1)) } : tickSteps.series),
    [dropSpreads, tickSteps.series, subBars],
  );
  // Every candle the ticks hold completely, and the 1-minute estimate of all of them (replay: only the minutes played so
  // far, the forming candle's footprint must not see its future minutes).
  const buildAt = useCallback(
    (rows: number | readonly number[]) => ({
      ticks: tickSeries.steps.length
        ? buildTickFootprints(bars, replayEnd == null ? tickSeries : cutTickSeries(tickSeries, replayEnd * 1000), tf.secs, rows, true, true)
        : ([] as (TickFootprint | null)[]),
      estimates: buildFootprints(bars, replayEnd == null ? subBars : subBars.filter((b) => b.time < replayEnd), tf.secs, rows, replayEnd == null),
    }),
    [bars, tickSeries, replayEnd, tf.secs, subBars],
  );
  const drawn = useMemo(() => (fpData ? buildAt(drawnSteps) : null), [fpData, buildAt, drawnSteps]);
  const tickFootprints = drawn?.ticks ?? NO_FOOTPRINTS;
  const footprints = useMemo(() => (drawn ? mergeFootprints(drawn.estimates, drawn.ticks) : []), [drawn]);
  // what the AR strategy reads: the same candles at the trader's row height, whatever is drawn
  const stratOn = indicators.some((i) => i.type === 'arstrat' && !i.hidden);
  const stratParts = useMemo(
    () => (!drawn || fp.auto || !stratOn ? drawn : buildAt(autoSteps)),
    [drawn, fp.auto, stratOn, buildAt, autoSteps],
  );
  // Estimated big-order sweeps: 1-minute volume spikes, marked in the footprint (lib/tv/footprint.ts).
  const fpSweeps = useMemo(
    () =>
      fp.on && fp.style !== 'split' && fp.sweepX > 0 && tf.secs > 60
        ? footprintSweeps(
            bars.map((b) => b.time),
            tf.secs,
            replayEnd == null ? subBars : subBars.filter((b) => b.time < replayEnd),
            fp.sweepX,
          )
        : [],
    [fp.on, fp.style, fp.sweepX, bars, subBars, tf.secs, replayEnd],
  );
  const tickFpStats = useMemo(() => {
    let n = 0;
    let vol = 0;
    let quoted = 0;
    for (const f of tickFootprints) {
      if (!f) continue;
      n += 1;
      vol += f.total;
      quoted += f.quoteShare * f.total;
    }
    return { n, quoteShare: vol > 0 ? quoted / vol : 0 };
  }, [tickFootprints]);
  // US stocks: Yahoo reports no volume before 09:30 or after 16:00 (bar for bar, apart from the closing cross
  // stamped 16:00), so CVD only counts regular hours there.
  const regularHours = useMemo(() => {
    const def =
      meta &&
      hasExtendedBars({ symbol, instrumentType: meta.instrumentType, timezone: meta.timezone })
        ? sessionFor({ symbol, instrumentType: meta.instrumentType, timezone: meta.timezone })
        : null;
    if (!def) return undefined;
    return (t: number) => {
      const minute = Math.floor((wallClock(t, timeZone) % 86400) / 60);
      return minute >= def.start && minute < def.end;
    };
  }, [meta, symbol, timeZone]);
  // NSE: Yahoo's last bar of the day is often one flat print at the closing price, not trading (see cvd.ts).
  const closingPrints = useMemo(() => {
    if (timeZone !== 'Asia/Kolkata') return undefined;
    const minuteOf = (t: number) => Math.floor((wallClock(t, timeZone) % 86400) / 60);
    const dayOf = (t: number) => sessionDay(t, timeZone);
    const sub = nseClosingPrints(subBars, minuteOf, dayOf);
    return { sub, bars: closingPrintCandles(bars, subBars, sub, tf.secs, minuteOf, dayOf) };
  }, [bars, subBars, tf.secs, timeZone]);
  const computed = useMemo(
    () =>
      computeIndicators(indicators, bars, timeZone, subBars, tf.secs, regularHours, closingPrints),
    [indicators, bars, timeZone, subBars, tf.secs, regularHours, closingPrints],
  );
  // Price/CVD divergences of each CVD indicator, with the delta-divergence setups they sit next to.
  const cvdDivs = useMemo(() => {
    const out = new Map<string, { div: CvdDivergence; near: boolean }[]>();
    const setupRefs = divergences.map((d) => ({
      chartIndex: d.chartIndex,
      confirmChartIndex: d.confirmChartIndex,
      kind: d.kind,
    }));
    for (const c of computed) {
      if (c.cfg.type !== 'cvd' || (c.cfg.divMode ?? 'regular') === 'off') continue;
      const ohlc = c.lines[0]?.ohlc;
      if (!ohlc || ohlc.length !== bars.length) continue;
      const anchor = c.cfg.anchor ?? 'session';
      const keys = bars.map((b) => anchorKey(sessionDay(b.time, timeZone), anchor));
      const found = findCvdDivergences(
        bars,
        ohlc,
        keys,
        intrabarUsable(bars, subBars, tf.secs),
        {
          ...CVD_DIV_DEFAULTS,
          pivot: c.cfg.divPivot ?? CVD_DIV_DEFAULTS.pivot,
          maxGap: c.cfg.divGap ?? CVD_DIV_DEFAULTS.maxGap,
          hidden: c.cfg.divMode === 'all',
        },
        closingPrints?.bars,
      );
      out.set(
        c.cfg.id,
        found.map((div) => ({ div, near: nearSetup(div, setupRefs, 3) != null })),
      );
    }
    return out;
  }, [computed, bars, subBars, tf.secs, timeZone, divergences, closingPrints]);
  // The list's rows (and what the chart draws): the divergences with their times, minus failed ones when hidden.
  const cvdItems = useMemo<CvdItem[]>(() => {
    const out: CvdItem[] = [];
    for (const [id, list] of cvdDivs) {
      for (const { div, near } of list) {
        if (!cvdShowFailed && div.status === 'failed') continue;
        const t = bars[div.i2]?.time;
        if (t == null) continue;
        const ct = div.confirmIndex == null ? null : bars[div.confirmIndex]?.time;
        const ohlc = computed.find((c) => c.cfg.id === id)?.lines[0]?.ohlc;
        out.push({
          size: ohlc ? divergenceSize(div, bars, ohlc) : null,
          key: `${id}:${div.kind}:${div.i1}:${div.i2}`,
          div,
          near,
          time: t,
          confirmTime: ct == null ? null : ct + tf.secs,
        });
      }
    }
    return out;
  }, [cvdDivs, cvdShowFailed, bars, tf.secs, computed]);
  const axis = useMemo(
    () =>
      makeTimeAxis(
        bars.map((b) => b.time),
        tf.secs,
      ),
    [bars, tf.secs],
  );
  // The mouse handlers read the axis through a ref: depending on it would tear their effect down on every candle
  // refresh (each live poll, each replay step), dropping a half-drawn drawing and leaving its tool armed.
  const axisRef = useRef(axis);
  axisRef.current = axis;
  const cancelDraftRef = useRef<() => void>(() => {});
  const drawings = useMemo(
    () => (drawState.symbol === symbol ? drawState.list : []),
    [drawState, symbol],
  );
  const footprintCoverage = useMemo(() => ({
    candles: bars.length,
    recorded: tickFpStats.n,
    estimated: footprints.filter((f) => f && f.source !== 'ticks').length,
    quoteShare: tickFpStats.quoteShare,
  }), [bars.length, footprints, tickFpStats]);

  const listOpen = {
    deltaOpen: deltaOpen && !compact,
    cvdOpen: cvdOpen && !compact,
    fvgOpen: fvgOpen && !compact,
  };
  const latest = useRef<Latest>({
    tool,
    magnet,
    keep,
    lockAll,
    drawings,
    selectedId,
    bars,
    ...listOpen,
  });
  latest.current = { tool, magnet, keep, lockAll, drawings, selectedId, bars, ...listOpen };
  const symbolRef = useRef(symbol);
  symbolRef.current = symbol;
  /** A trade named in the page URL (?trade=), shown once the chart is ready. */
  const urlTradeRef = useRef<TradeFocus | null>(null);
  /** A trade's moment the chart was sent to: kept centred while its candles load (beats the remembered view). */
  const focusTimeRef = useRef<{ t: number; until: number } | null>(null);

  // ── settings load / save ──────────────────────────────────────────────
  useEffect(() => {
    // A chart that was never configured starts from the main chart's settings.
    const saved = load<Partial<Settings>>(
      paneKey('tv:settings', pane),
      pane > 0 ? load<Partial<Settings>>('tv:settings', {}) : {},
    );
    const qs = pane === 0 ? new URLSearchParams(window.location.search) : null;
    // A trade opened from another page (/ar-auto's "Open in /chart"): ?trade=<TradeFocus JSON>&tf=5m
    urlTradeRef.current = qs ? parseTradeParam(qs.get('trade')) : null;
    const fromUrl = urlTradeRef.current?.symbol ?? qs?.get('symbol') ?? null;
    setSymbol((fromUrl || saved.symbol || DEFAULT_SETTINGS.symbol).toUpperCase());
    const tfUrl = qs?.get('tf');
    if (tfUrl && TIMEFRAMES.some((t) => t.id === tfUrl)) setTfId(tfUrl);
    else if (saved.tfId && TIMEFRAMES.some((t) => t.id === saved.tfId)) setTfId(saved.tfId);
    if (saved.chartType) setChartType(saved.chartType);
    if (saved.indicators) setIndicators(saved.indicators);
    if (saved.fp) setFp({ ...DEFAULT_SETTINGS.fp, ...saved.fp });
    if (typeof saved.news === 'boolean') setNewsOn(saved.news);
    if (typeof saved.sessions === 'boolean') setSessionsOn(saved.sessions);
    // A replay survives a refresh: same symbol, same cut-off instant.
    const rp = load<{ symbol: string; end: number } | null>(paneKey(REPLAY_KEY, pane), null);
    if (rp && rp.symbol === (fromUrl || saved.symbol || DEFAULT_SETTINGS.symbol).toUpperCase()) {
      replaySymbolRef.current = rp.symbol;
      setReplayEnd(rp.end);
    }
    setReady(true);
  }, []);

  // keep the address bar on the symbol being shown (main chart only), so a refresh or a shared link opens the same one
  useEffect(() => {
    if (!ready || pane !== 0) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('symbol') === symbol) return;
    url.searchParams.set('symbol', symbol);
    window.history.replaceState(null, '', url);
  }, [ready, pane, symbol]);

  useEffect(() => {
    if (ready)
      save(paneKey('tv:settings', pane), {
        // an expired contract is only visited for an old trade: the next chart starts on the current one
        symbol: endedAt == null ? symbol : currentContract(symbol),
        tfId,
        chartType,
        indicators,
        fp,
        news: newsOn,
        sessions: sessionsOn,
      });
  }, [ready, symbol, endedAt, tfId, chartType, indicators, fp, newsOn, sessionsOn]);

  // AR Strategy settings are shared by every chart (lib/tv/ar-shared.ts), except the per-market ones (trade window,
  // flat time, breakeven…). A chart that gains the strategy (on load or when added) takes the shared settings; after
  // that, a change on this chart is published and a change on any other chart is followed.
  const arSeen = useRef(false);
  useEffect(() => {
    if (!ready) return;
    const ind = indicators.find((i) => i.type === 'arstrat');
    if (!ind) {
      arSeen.current = false;
      return;
    }
    const shared = readShared();
    if (!arSeen.current) {
      arSeen.current = true;
      if (shared && !sameCfg(sharedPart(ind.arStrat), shared)) {
        setIndicators((list) => list.map((i) => (i.type === 'arstrat' ? { ...i, arStrat: withShared(i.arStrat, shared) } : i)));
        return;
      }
    }
    if (!shared || !sameCfg(sharedPart(ind.arStrat), shared)) writeShared(ind.arStrat ?? {});
  }, [ready, indicators]);
  useEffect(
    () =>
      onShared((shared) =>
        setIndicators((list) => {
          let changed = false;
          const next = list.map((i) => {
            if (i.type !== 'arstrat' || sameCfg(sharedPart(i.arStrat), shared)) return i;
            changed = true;
            return { ...i, arStrat: withShared(i.arStrat, shared) };
          });
          return changed ? next : list;
        }),
      ),
    [],
  );

  // Multi-chart layout: panes tell each other about symbol / interval changes (the flags are the layout menu's).
  const chanRef = useRef<BroadcastChannel | null>(null);
  const goToTimeRef = useRef<(t: number, sym: string) => void>(() => {});
  const showTradeRef = useRef<(f: TradeFocus, broadcast?: boolean) => void>(() => {});
  const goLiveRef = useRef<(broadcast?: boolean) => void>(() => {});
  /** the crosshair moved: its candle (null: it left the chart) and whether the mouse moved it (or another chart did) */
  const xhairOutRef = useRef<(logical: number | null, y: number | null, fromMouse: boolean) => void>(() => {});
  // the layout menu's crosshair / time / date-range sync (see the handlers next to the crosshair and range code)
  const xhairInRef = useRef<(m: XhairMsg | null) => void>(() => {});
  const viewInRef = useRef<(m: { from: number; to: number }) => void>(() => {});
  const rangeInRef = useRef<(id: RangeId) => void>(() => {});
  const syncedOnce = useRef(false);
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel(chartChannel(window.name));
    chanRef.current = ch;
    ch.onmessage = (
      e: MessageEvent<{
        symbol: string;
        tfId: string;
        symbolChanged: boolean;
        tfChanged: boolean;
        goTo?: number;
        trade?: TradeFocus;
        live?: boolean;
        xhair?: XhairMsg | null;
        view?: { from: number; to: number };
        range?: RangeId;
      }>,
    ) => {
      const sync = loadSync(() => load<Partial<LayoutSync>>(SYNC_KEY, {}));
      if (e.data.xhair !== undefined) {
        if (sync.crosshair) xhairInRef.current(e.data.xhair);
        return;
      }
      if (e.data.view) {
        if (sync.time) viewInRef.current(e.data.view);
        return;
      }
      if (e.data.range) {
        if (sync.dateRange) rangeInRef.current(e.data.range);
        return;
      }
      // a trade was picked in another pane's trade list: this pane shows the same trade (symbol, moment, gamma)
      if (e.data.trade) {
        showTradeRef.current(e.data.trade, false);
        return;
      }
      if (e.data.live) {
        goLiveRef.current(false);
        return;
      }
      // a trade was clicked in another pane: centre this one on the same moment (see goToBar)
      if (typeof e.data.goTo === 'number') {
        goToTimeRef.current(e.data.goTo, e.data.symbol);
        return;
      }
      const m = e.data;
      if (sync.symbol && m.symbolChanged) setSymbol(m.symbol);
      if (sync.interval && m.tfChanged && TIMEFRAMES.some((t) => t.id === m.tfId)) setTfId(m.tfId);
    };
    return () => ch.close();
  }, []);
  const lastSent = useRef({ symbol: '', tfId: '' });
  useEffect(() => {
    if (!ready) return;
    if (!syncedOnce.current) {
      syncedOnce.current = true;
      lastSent.current = { symbol, tfId };
      return;
    }
    const symbolChanged = symbol !== lastSent.current.symbol;
    const tfChanged = tfId !== lastSent.current.tfId;
    lastSent.current = { symbol, tfId };
    if (symbolChanged || tfChanged)
      chanRef.current?.postMessage({ symbol, tfId, symbolChanged, tfChanged });
  }, [ready, symbol, tfId]);

  // Drawings are stored per symbol.
  useEffect(() => {
    if (!ready) return;
    setDrawState({ symbol, list: load<Drawing[]>(`tv:drawings:${symbol}`, []) });
    history.current = { past: [], future: [] };
    setHistTick((n) => n + 1);
    setSelectedId(null);
    setDraft(null);
    setMeasure(null);
  }, [ready, symbol]);

  useEffect(() => {
    if (drawState.symbol && drawState.symbol === symbol)
      save(`tv:drawings:${symbol}`, drawState.list);
  }, [drawState, symbol]);

  // Anchored profiles used to be saved as drawings; they are indicators now, so move any found into the indicator list.
  const migratedAvp = useRef(new Set<string>());
  useEffect(() => {
    if (!drawState.symbol || drawState.symbol !== symbol) return;
    const old = drawState.list.filter(
      (d) => d.kind === 'avprofile' && !migratedAvp.current.has(d.id),
    );
    if (!old.length) return;
    old.forEach((d) => migratedAvp.current.add(d.id));
    setDrawState((cur) => ({
      symbol: cur.symbol,
      list: cur.list.filter((d) => d.kind !== 'avprofile'),
    }));
    setIndicators((list) => {
      let next = list;
      for (const d of old)
        next = [
          ...next,
          {
            ...makeIndicator('avp', next),
            length: d.rows ?? DEFAULT_ROWS,
            vp: d.vp,
            anchors: { [symbol]: d.pts[0]!.t },
          },
        ];
      return next;
    });
  }, [drawState, symbol]);

  const setDrawings = useCallback((next: Drawing[], record = true) => {
    setDrawState((cur) => {
      if (record) {
        history.current.past.push(cur.list);
        if (history.current.past.length > 100) history.current.past.shift();
        history.current.future = [];
      }
      return { symbol: cur.symbol, list: next };
    });
    setHistTick((n) => n + 1);
  }, []);

  const undo = useCallback(() => {
    const prev = history.current.past.pop();
    if (!prev) return;
    setDrawState((cur) => {
      history.current.future.push(cur.list);
      return { symbol: cur.symbol, list: prev };
    });
    setSelectedId(null);
    setHistTick((n) => n + 1);
  }, []);

  const redo = useCallback(() => {
    const next = history.current.future.pop();
    if (!next) return;
    setDrawState((cur) => {
      history.current.past.push(cur.list);
      return { symbol: cur.symbol, list: next };
    });
    setSelectedId(null);
    setHistTick((n) => n + 1);
  }, []);

  // ── sessions ──────────────────────────────────────────────────────────
  const sessionInfo = useMemo(
    () => (meta ? { symbol, instrumentType: meta.instrumentType, timezone: meta.timezone } : null),
    [meta, symbol],
  );
  // US stocks only have pre/post-market bars to shade when asked for them.
  const wantPrepost = sessionsOn && !!sessionInfo && hasExtendedBars(sessionInfo);

  // ── data fetching ─────────────────────────────────────────────────────
  // A date window rather than a named range (1-minute history older than 7 days).
  const fetchWindow = useCallback(
    async (
      sym: string,
      interval: string,
      from: number,
      to: number,
      signal?: AbortSignal,
      prepost = false,
    ) => {
      const res = await fetch(
        `/api/chart/bars?symbol=${encodeURIComponent(sym)}&interval=${interval}&period1=${from}&period2=${to}${prepost ? '&prepost=1' : ''}`,
        { signal, cache: 'no-store' },
      );
      const body = (await res.json()) as BarsResponse & { error?: string };
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      return foldTrailingTick(body.bars, intervalSecs(interval));
    },
    [],
  );
  const fetchBars = useCallback(
    async (sym: string, interval: string, range: string, signal?: AbortSignal, prepost = false) => {
      const res = await fetch(
        `/api/chart/bars?symbol=${encodeURIComponent(sym)}&interval=${interval}&range=${range}${prepost ? '&prepost=1' : ''}`,
        { signal, cache: 'no-store' },
      );
      const body = (await res.json()) as BarsResponse & { error?: string };
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      return { ...body, bars: foldTrailingTick(body.bars, intervalSecs(interval)) };
    },
    [],
  );

  // NSE stocks: exchange candles from Upstox, one ≤28-day window per request, a few at a time.
  const fetchUpstox = useCallback(
    async (sym: string, interval: string, from: number, to: number, signal?: AbortSignal) => {
      const step = 28 * 86400;
      const spans: [number, number][] = [];
      for (let end = to; end > from; end -= step) spans.push([Math.max(from, end - step), end]);
      const byTime = new Map<number, Bar>();
      let failed = 0;
      let next = 0;
      const worker = async () => {
        while (next < spans.length && !signal?.aborted) {
          const [a, b] = spans[next++]!;
          try {
            const res = await fetch(
              `/api/chart/upstox?symbol=${encodeURIComponent(sym)}&interval=${interval}&from=${a}&to=${b}`,
              { signal },
            );
            const body = (await res.json()) as { bars?: Bar[]; error?: string };
            if (!res.ok || !body.bars) throw new Error(body.error ?? `HTTP ${res.status}`);
            for (const bar of body.bars) byTime.set(bar.time, bar);
          } catch {
            failed += 1;
          }
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      if (failed && !byTime.size) throw new Error('upstox unavailable');
      return [...byTime.values()].sort((x, y) => x.time - y.time);
    },
    [],
  );

  const refreshKey = `${symbol}|${tf.source}|${tf.range}`;
  const [lastRefresh, setLastRefresh] = useState<{ key: string; at: number } | null>(null);
  const updatedAt = lastRefresh?.key === refreshKey ? lastRefresh.at : null;
  useEffect(() => {
    if (!ready) return;
    const ctl = new AbortController();
    setStatus('loading');
    setError('');
    fetchBars(symbol, tf.source, tf.range, ctl.signal, wantPrepost)
      .then((res) => {
        if (ctl.signal.aborted) return;
        setRaw({ key: refreshKey, bars: res.bars });
        setMeta(res.meta);
        setStatus('ok');
        setLastRefresh({ key: refreshKey, at: Date.now() });
      })
      .catch((e: unknown) => {
        if (ctl.signal.aborted) return;
        setStatus('error');
        setError(e instanceof Error ? e.message : 'Failed to load');
      });
    return () => ctl.abort();
  }, [ready, symbol, tf.source, tf.range, wantPrepost, fetchBars, refreshKey]);

  // Footprint needs 1-minute bars underneath coarser candles; so do volume profiles, the POC retest's included.
  const svpOn =
    indicators.some((i) => i.type === 'svp' || i.type === 'avp') ||
    drawings.some((d) => d.kind === 'vprofile' || d.kind === 'avprofile');
  const pocFits = tf.intraday && tf.secs <= 900;
  const pocFine = pocOn && pocFits;
  const fineOn = fpData || svpOn || cvdOn || pocFine;
  useEffect(() => {
    if (
      !ready ||
      (!fpData && !svpOn && !cvdOn && !pocFine && !replayWanted && !btUi.on) ||
      tf.source === '1m'
    )
      return;
    const ctl = new AbortController();
    fetchBars(symbol, '1m', '7d', ctl.signal, wantPrepost)
      .then((res) => setSubRaw(res.bars))
      .catch(() => setSubRaw([]));
    return () => ctl.abort();
  }, [
    ready,
    fpData,
    svpOn,
    cvdOn,
    pocFine,
    replayWanted,
    btUi.on,
    symbol,
    tf.source,
    wantPrepost,
    fetchBars,
  ]);

  // Delta divergence reads 1-minute bars further back than the footprint does. NSE stocks: Upstox's exchange
  // candles, as far back as the view needs (3 months at least). Everything else: Yahoo serves them ~4 weeks back,
  // 7 days per request, so four date windows are stitched together, with 5-minute bars (60 days) behind them.
  const nse = symbol.endsWith('.NS');
  const deltaDays = deltaDepthDays(deltaView, Math.floor(Date.now() / 1000));
  useEffect(() => {
    if (!ready || (!deltaActive && !cvdOn && !svpDaily && !replayWanted && !stackWanted)) return;
    const ctl = new AbortController();
    const now = Math.floor(Date.now() / 1000);
    const yahoo = () => {
      const week = 7 * 86400;
      // older windows on whole hours, so reloading asks for the same (finished) windows and the server's cache
      // answers them; the newest one still runs to now
      const hour = Math.floor(now / 3600) * 3600;
      const windows = Promise.allSettled(
        [0, 1, 2, 3].map((k) =>
          fetchWindow(symbol, '1m', hour - week * (k + 1), k === 0 ? now : hour - week * k, ctl.signal, wantPrepost),
        ),
      );
      // 5-minute bars reach 60 days: they carry the delta for candles older than the 1-minute bars (panel only)
      const mid = deltaActive
        ? fetchBars(symbol, '5m', '60d', ctl.signal, wantPrepost)
            .then((res) => res.bars)
            .catch(() => [] as Bar[])
        : Promise.resolve([] as Bar[]);
      void Promise.all([windows, mid]).then(([results, bars5]) => {
        if (ctl.signal.aborted) return;
        const byTime = new Map<number, Bar>();
        for (const r of results) {
          if (r.status === 'fulfilled') for (const b of r.value) byTime.set(b.time, b);
        }
        if (!byTime.size && !bars5.length) return;
        setDeltaSub({
          symbol,
          bars: [...byTime.values()].sort((a, b) => a.time - b.time),
          bars5,
        });
      });
    };
    // NSE futures: Upstox has the contract's 1-minute bars from its listing (~3 months before expiry), but the bars
    // route takes at most 8 days per request. Walk back a week at a time (4 at once) up to the view's depth, and stop
    // at the first empty week older than one with bars: the contract had not started trading yet.
    // An expired contract is walked back from its last candle, known once its bars are in.
    const until = endedAt ?? now;
    const futures = async () => {
      const week = 7 * 86400;
      const weeks = Math.ceil(deltaDays / 7);
      const byTime = new Map<number, Bar>();
      let next = 0;
      let start = weeks; // the oldest week with bars before an empty one (no older week is asked for)
      const worker = async () => {
        while (next < Math.min(weeks, start) && !ctl.signal.aborted) {
          const k = next++;
          try {
            const got = await fetchWindow(symbol, '1m', until - week * (k + 1), until - week * k, ctl.signal);
            for (const b of got) byTime.set(b.time, b);
            if (!got.length && k > 0) start = Math.min(start, k);
          } catch {
            // a failed week leaves a gap; the footprint is simply missing there
          }
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      if (ctl.signal.aborted) return;
      if (!byTime.size) return yahoo();
      setDeltaSub({ symbol, bars: [...byTime.values()].sort((a, b) => a.time - b.time), bars5: [] });
    };
    if (/\.NFO$/i.test(symbol) || /1!$/.test(symbol)) {
      if (endKnown) void futures();
    } else if (!nse) {
      yahoo();
    } else {
      fetchUpstox(symbol, '1m', now - deltaDays * 86400, now, ctl.signal)
        .then((bars) => {
          if (ctl.signal.aborted) return;
          if (bars.length) setDeltaSub({ symbol, bars, bars5: [] });
          else yahoo();
        })
        .catch(() => {
          if (!ctl.signal.aborted) yahoo();
        });
    }
    return () => ctl.abort();
  }, [
    ready,
    deltaActive,
    cvdOn,
    svpDaily,
    replayWanted,
    stackWanted,
    symbol,
    nse,
    endKnown,
    endedAt,
    deltaDays,
    wantPrepost,
    fetchWindow,
    fetchBars,
    fetchUpstox,
  ]);

  // The chart's own bars only go back as far as Yahoo's intraday history (60 days for 5m/15m/30m, 7 days for
  // 1m), so older setups would have nowhere to be drawn: fill in the earlier bars from Upstox.
  const rawFirst = raw.bars[0]?.time;
  useEffect(() => {
    const upstoxInterval = ['1m', '5m', '15m', '30m'].includes(tf.source);
    if (!ready || !deltaActive || !nse || !upstoxInterval || rawFirst == null) return;
    if (!raw.key.startsWith(`${symbol}|${tf.source}|`)) return;
    const from = Math.floor(Date.now() / 1000) - deltaDays * 86400;
    if (rawFirst <= from) return;
    const ctl = new AbortController();
    fetchUpstox(symbol, tf.source, from, rawFirst - 1, ctl.signal)
      .then((bars) => {
        if (!ctl.signal.aborted) setOlder({ key: `${symbol}|${tf.source}`, bars });
      })
      .catch(() => undefined);
    return () => ctl.abort();
  }, [ready, deltaActive, nse, symbol, tf.source, deltaDays, rawFirst, raw.key, fetchUpstox]);

  // Live: re-pull the tail and merge it in. Yahoo caches each reply ~10 s, so polling faster than
  // every few seconds gains nothing; intraday polls at 3 s, longer timeframes at 30 s.
  const refreshIntervalMs = tf.intraday ? 3000 : 30000;
  useEffect(() => {
    if (!ready || replayEnd != null || endedAt != null) return;
    let stopped = false;
    let busy = false;
    // Consecutive failures (e.g. Upstox throttling the IP): wait 3 s, 6 s … up to 60 s between tries instead of hammering.
    let fails = 0;
    let nextAt = 0;
    const base = refreshIntervalMs;
    const timer = setInterval(
      async () => {
        if (document.hidden || busy || Date.now() < nextAt) return;
        busy = true;
        try {
          const res = await fetchBars(
            symbol,
            tf.source,
            tf.intraday ? '1d' : '5d',
            undefined,
            wantPrepost,
          );
          if (stopped) return;
          fails = 0;
          setLastRefresh({ key: refreshKey, at: Date.now() });
          setRaw((cur) => {
            if (!cur.key.startsWith(`${symbol}|`)) return cur;
            const merged = mergeBars(cur.bars, res.bars);
            // Nothing new: keep the same array so no indicator or series is rebuilt.
            return sameTail(cur.bars, merged, res.bars.length + 1) ? cur : { key: cur.key, bars: merged };
          });
          // The 1-minute bars under the volume profiles / footprint go stale otherwise: new volume would not reach them.
          if (tf.intraday && tf.source !== '1m' && (fineOn || deltaActive)) {
            const fineRes = await fetchBars(symbol, '1m', '1d', undefined, wantPrepost);
            if (stopped) return;
            setSubRaw((cur) => {
              if (!cur.length) return cur;
              const merged = mergeBars(cur, fineRes.bars);
              // same array when nothing changed: a new one re-ran the footprints and the AR strategy every poll
              return sameTail(cur, merged, fineRes.bars.length + 1) ? cur : merged;
            });
            // With CVD, the delta panel or stacked imbalances on, the footprint reads the ~4-week 1-minute bars
            // instead (see subBars); they were fetched once, so new candles had no footprint until a reload.
            setDeltaSub((cur) => {
              if (cur.symbol !== symbol || !cur.bars.length) return cur;
              const merged = mergeBars(cur.bars, fineRes.bars);
              return sameTail(cur.bars, merged, fineRes.bars.length + 1) ? cur : { ...cur, bars: merged };
            });
          }
        } catch {
          fails += 1;
          nextAt = Date.now() + Math.min(60_000, base * 2 ** Math.min(fails, 5));
        } finally {
          busy = false;
        }
      },
      base,
    );
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [ready, replayEnd, symbol, tf.source, tf.intraday, wantPrepost, fetchBars, fineOn, deltaActive, refreshKey, refreshIntervalMs, endedAt]);

  // ── Auction Resolution (AR) model ─────────────────────────────────────
  // Sessions, Asia-range levels, range fib zone, structure and environment (lib/tv/ar.ts). Intraday charts only.
  // hidden one by one, or by the right rail's "hide all indicators" (unless revealed on its own)
  const arOn = (t: IndicatorCfg['type']) => indicators.find((i) => i.type === t && !i.hidden && !hiddenAll(i.id));
  const arSessCfg = arOn('arsess');
  const arAvrCfg = arOn('avr');
  const arFibCfg = arOn('arfib');
  const arStructCfg = arOn('arstruct');
  const arEnvCfg = arOn('arenv');
  const arStratCfg = arOn('arstrat');
  const arStackCfg = arOn('arstack');
  const arDpdCfg = arOn('ardpd');
  const arAny = !!(arSessCfg || arAvrCfg || arFibCfg || arStructCfg || arEnvCfg || arStratCfg || arStackCfg || arDpdCfg);
  // AVR needs daily candles for its 20-day ATR (the chart's own candles rarely reach back 20 days).
  const [arDaily, setArDaily] = useState<{ symbol: string; bars: Bar[] }>({ symbol: '', bars: [] });
  useEffect(() => {
    if (!ready || !(arAvrCfg || arStratCfg) || arDaily.symbol === symbol) return;
    const ctl = new AbortController();
    fetchBars(symbol, '1d', '2y', ctl.signal)
      .then((res) => setArDaily({ symbol, bars: res.bars }))
      .catch(() => {
        if (!ctl.signal.aborted) setArDaily({ symbol, bars: [] });
      });
    return () => ctl.abort();
  }, [ready, arAvrCfg, arStratCfg, symbol, arDaily.symbol, fetchBars]);
  // Recorded gamma snapshots (`pnpm bt:gex`): the AR strategy's gamma regime on past candles (phase 5).
  const [arGamma, setArGamma] = useState<{ symbol: string; snaps: GammaSnap[] }>({ symbol: '', snaps: [] });
  // Gamma snapshots: read when the strategy is switched on or the symbol changes, then every 5 minutes, because gamma
  // levels are trade locations and targets and only a fresh snapshot counts. State changes only when a snapshot is new.
  const arStratOn = !!arStratCfg;
  // a past trade shown on the chart: Bitcoin, Ether and gold load the snapshots around it (theirs are kept by the day)
  const [arGammaAt, setArGammaAt] = useState<{ symbol: string; at: number } | null>(null);
  // several trades can be open, each in its own tab: the tab says which one it shows
  useEffect(() => {
    if (pane !== 0 || arGammaAt?.symbol !== symbol) return;
    const usual = document.title;
    const title = `${marketOf(symbol)} · ${whenIst(arGammaAt.at)}`;
    const keep = () => {
      if (document.title !== title) document.title = title;
    };
    keep();
    // Next puts the page's own title back whenever the address changes (the trade leaves it once shown)
    const watch = new MutationObserver(keep);
    watch.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => {
      watch.disconnect();
      document.title = usual;
    };
  }, [pane, arGammaAt, symbol]);
  const gammaAt = arGammaAt && arGammaAt.symbol === symbol && isDeltaSymbol(symbol) ? `&at=${arGammaAt.at}` : '';
  useEffect(() => {
    if (!ready || !arStratOn) return;
    const ctl = new AbortController();
    const load = () =>
      fetch(`/api/chart/gex/history?symbol=${encodeURIComponent(symbol)}${gammaAt}`, { signal: ctl.signal })
        .then((r) => r.json() as Promise<{ snaps: GammaSnap[] }>)
        .then((res) => {
          const snaps = res.snaps ?? [];
          setArGamma((cur) =>
            cur.symbol === symbol && cur.snaps.length === snaps.length && cur.snaps[cur.snaps.length - 1]?.asOf === snaps[snaps.length - 1]?.asOf
              ? cur
              : { symbol, snaps },
          );
        })
        .catch(() => {
          if (!ctl.signal.aborted) setArGamma((cur) => (cur.symbol === symbol ? cur : { symbol, snaps: [] }));
        });
    void load();
    const timer = setInterval(load, 5 * 60_000);
    return () => {
      clearInterval(timer);
      ctl.abort();
    };
  }, [ready, arStratOn, symbol, gammaAt]);
  const arState = useMemo(() => {
    if (!arAny || !tf.intraday || bars.length < 2) return null;
    const needSessions = !!(arSessCfg || arAvrCfg || arStratCfg);
    const boxes = needSessions ? sessionBoxes(bars, timeZone) : [];
    const daily = arDaily.symbol === symbol ? arDaily.bars : [];
    const avrAll =
      (arAvrCfg || arStratCfg) && daily.length
        ? avrDays(bars, boxes, dailyAtrByDay(daily, timeZone, arAvrCfg?.length || 20))
        : [];
    const avr = arAvrCfg ? avrAll : [];
    // The newest candle may still be forming (live, or replay's partial candle): it may not confirm a setup.
    const lastBar = bars[bars.length - 1]!;
    const formingLast = lastBar.time + tf.secs > (replayEnd ?? Date.now() / 1000);
    // Stacked-imbalance zones from the footprint (estimated from 1-minute bars unless recorded ticks exist).
    const covered = footprints.length === bars.length ? footprints.map((f) => f != null) : [];
    const stackZones =
      arStackCfg && covered.some(Boolean)
        ? stackedZones(bars, footprints, { ratio: arStackCfg.mult ?? 3, minRows: arStackCfg.length || 3 })
        : [];
    // The strategy reads stacks at its own `stackRatio` (3:1 by default, as the AR trader's fixed 3:1 in core.ts) × 3
    // rows, whatever the drawing is set to; each ratio is computed once, so another preset can use another one.
    const drawRatio = arStackCfg?.mult ?? 3;
    const drawRows = arStackCfg?.length || 3;
    // Read at the trader's row height, whatever is drawn.
    const read = !stratParts || stratParts === drawn ? footprints : mergeFootprints(stratParts.estimates, stratParts.ticks);
    const readCovered = read === footprints ? covered : read.map((f) => f != null);
    const anyRead = readCovered.length === bars.length && readCovered.some(Boolean);
    const zonesByRatio = new Map<number, ReturnType<typeof stackedZones>>();
    const stacksFor = (ratio: number) => {
      if (!anyRead) return undefined;
      let zones = zonesByRatio.get(ratio);
      if (!zones) {
        const same = arStackCfg && read === footprints && drawRatio === ratio && drawRows === 3;
        zones = same ? stackZones : stackedZones(bars, read, { ratio, minRows: 3 });
        if (sessionAt) zones = endWithSession(zones, bars, sessionAt);
        zonesByRatio.set(ratio, zones);
      }
      return { zones, covered: readCovered };
    };
    const gammaSnaps = arGamma.symbol === symbol && arGamma.snaps.length ? arGamma.snaps : undefined;
    // NSE futures: compare volume only with days since the previous expiry (this contract as the front month)
    const expiry = /\.NFO$|1!$/i.test(symbol) ? /· (\d{4}-\d{2}-\d{2})$/.exec(meta?.name ?? '')?.[1] : undefined;
    const volumeSince = expiry ? nseFrontMonthSince(expiry) : null;
    // stops that cover the charges (`breakevenCosts`, `afterTargetStop: 'costs'`): the Strategy Tester's own cost settings, so
    // its net agrees. Always given: a compared version run here may use them when the chart's own settings do not
    const contract = meta?.lotSize ? { lotSize: meta.lotSize, tickSize: meta.tickSize } : undefined;
    const costPts = (price: number) => testerCostPoints(testerCosts, price, contract);
    const tapeCut = replayEnd == null ? Infinity : replayEnd * 1000;
    const tapeSteps = tickSeries.steps.length ? tickSeries.steps.filter((x) => x.t < tapeCut) : undefined;
    // the closed 1-minute candles, for the flat-by exit at its exact minute (`flatExact`)
    const nowS = replayEnd ?? Date.now() / 1000;
    const minutes = (tf.secs <= 60 ? bars : subBars).filter((b) => b.time + 60 <= nowS);
    const runStrat = (cfg: Partial<ArStrategyCfg> | undefined) => {
      return runArStrategy(bars, {
        costPoints: costPts,
        minutes,
        timeZone,
        displayTimeZone: displayTz,
        chartSecs: tf.secs,
        avr: avrAll,
        formingLast,
        stacks: stacksFor(cfg?.stackRatio ?? AR_STRATEGY_DEFAULTS.stackRatio),
        stacksFor,
        footprints: readCovered.length === bars.length ? read : undefined,
        gamma: gammaSnaps,
        volumeSince: volumeSince ?? undefined,
        // recorded volume steps for the continuation's big-trade model (replay: only those before its end)
        tape: tapeSteps,
        // No `fineBars`: the previous session's value area (`sessionLevels`) is built from the 5-minute candles, as the AR
        // trader and the recorded-futures replay build it (they have no 1-minute history of the day before). From 1-minute
        // candles pVAL / pVAH moved by up to ~6 points (TCS 27 Nov: pVAL 2580.63 vs 2586.27), so the same setup was
        // taken in the trader and missed on the chart.
        cfg,
      });
    };
    // gamma is fixed ('levels', "as he trades it") since 2026-11-29: a saved `gamma` is ignored
    const stratCfg = arStratCfg ? dropGamma(arStratCfg.arStrat) : undefined;
    const strat = arStratCfg ? runStrat(stratCfg) : null;
    // What gamma changes: the same candles run with gamma the other way (off ↔ levels), trade by trade. Only when
    // snapshots exist; without them the two runs are the same.
    const gammaMode = AR_STRATEGY_DEFAULTS.gamma;
    const gammaOther = strat && gammaSnaps ? runStrat({ ...stratCfg, gamma: 'off' }) : null;
    const gammaEffect =
      strat && gammaOther
        ? gammaMode === 'off'
          ? gammaDiff(gammaOther.trades, strat.trades)
          : gammaDiff(strat.trades, gammaOther.trades)
        : null;
    const structMult = arStructCfg?.mult ?? 2;
    const fibMult = arFibCfg?.mult ?? 2;
    const dpd = arDpdCfg ? dpdOf(arDpdCfg) : null;
    const dpdMult = arDpdCfg?.mult ?? 2;
    const structSwings = arStructCfg || arFibCfg || dpd?.side === 'trend' ? swings(bars, structMult) : null;
    const fibSwings = arFibCfg ? (fibMult === structMult && structSwings ? structSwings : swings(bars, fibMult)) : null;
    const ladder =
      arStructCfg || arFibCfg || dpd?.side === 'trend' ? biasLadder(bars, tf.secs, timeZone, structMult) : [];
    // His rule: draw the range in the direction of the higher-timeframe trend (1h, else the chart's own).
    const prefer =
      ladder.find((r) => r.label === '1h')?.bias ?? (structSwings ? (structureTrend(bars, structSwings.pivots).at(-1) ?? 'neutral') : 'neutral');
    // NSE closes overnight: the zone's leg starts inside its end swing's session (same rule as the strategy)
    const fibAtr = !arMarket(timeZone).hasAsia ? atr(bars, 14) : null;
    const fibSession = fibAtr ? { minSpanAt: (i: number) => (fibAtr[i] ?? 0) * fibMult } : undefined;
    // his "most active range" (default): the last week's high and low, the same range the AR Strategy uses
    const fibWeek = arFibCfg && arFibCfg.arRange !== 'swing' ? weekRanges(bars, arFibCfg.arRangeDays ?? 7, true).at(-1) : null;
    const fib = fibWeek
      ? rangeFib(bars, weekPivots(bars, fibWeek, bars.length - 1), 'neutral', Math.max(arFibCfg?.length || 0, RANGE_ROWS), undefined, true)
      : fibSwings && arFibCfg?.arRange === 'swing'
        ? rangeFib(bars, fibSwings.pivots, prefer ?? 'neutral', Math.max(arFibCfg?.length || 0, RANGE_ROWS), fibSession, true)
        : null;
    const labels = arStructCfg && structSwings ? structureLabels(structSwings.pivots) : [];
    // Dark Pool Decoder: its own swing size; "trend" keeps the legs in the 1-hour trend's direction (his rule)
    let decoders: DecoderZone[] = [];
    if (dpd) {
      const piv =
        dpdMult === structMult && structSwings
          ? structSwings.pivots
          : dpdMult === fibMult && fibSwings
            ? fibSwings.pivots
            : swings(bars, dpdMult).pivots;
      const side =
        dpd.side === 'trend' ? (prefer === 'bull' ? 'up' : prefer === 'bear' ? 'down' : 'both') : dpd.side;
      decoders = decoderZones(bars, piv, {
        levels: { near: dpd.near, mid: dpd.mid, far: dpd.far },
        count: arDpdCfg?.length || 3,
        side,
      });
      if (!dpd.showDone) decoders = decoders.filter((z) => z.endAt == null);
    }
    return {
      boxes,
      // boxes on 1 h and above are one or two candles wide and repeat every day: clutter, so draw them below 1 h only
      sessions: arSessCfg && tf.secs < 3600 ? boxes : [],
      avr,
      fib,
      decoder: !!arFibCfg && arFibCfg.arDecoder === true,
      decoders,
      prefer: prefer ?? 'neutral',
      ladder: arStructCfg ? ladder : [],
      swings: arStructCfg && structSwings ? structSwings.pivots.map((pivot, k) => ({ pivot, label: labels[k] ?? null })) : [],
      env: arEnvCfg ? environment(bars, arEnvCfg.length || 24) : null,
      dailyMissing: !!arAvrCfg && !daily.length && arMarket(timeZone).hasAsia,
      market: arMarket(timeZone),
      avrNA: !!arAvrCfg && !arMarket(timeZone).hasAsia,
      stack: arStackCfg
        ? {
            zones: stackZones,
            showUsed: !!arStackCfg.stackUsed,
            covered: covered.filter(Boolean).length,
            ticks: footprints.filter((f) => f?.source === 'ticks').length,
          }
        : null,
      strat,
      /** Gamma snapshots on file and the regime at the latest candle (null without one that covers it). */
      gamma: arStratCfg
        ? { snapshots: gammaSnaps?.length ?? 0, read: strat?.reads[strat.reads.length - 1]?.gamma ?? null }
        : null,
      /** Gamma's mode and what it changes compared with the other mode (null without snapshots). */
      gammaMode: arStratCfg ? gammaMode : null,
      gammaEffect,
      /** A trade opened from /ar: the same candles and levels, other settings. */
      runStrat,
    };
  }, [
    arAny,
    arSessCfg,
    arAvrCfg,
    arFibCfg,
    arStructCfg,
    arEnvCfg,
    arStratCfg,
    arStackCfg,
    arDpdCfg,
    testerCosts,
    footprints,
    drawn,
    stratParts,
    sessionAt,
    tf.intraday,
    tf.secs,
    bars,
    timeZone,
    displayTz,
    arDaily,
    arGamma,
    symbol,
    meta?.name,
    meta?.lotSize,
    meta?.tickSize,
    replayEnd,
    tickSeries,
    subBars,
  ]);

  // ── gamma levels (GEX) ────────────────────────────────────────────────
  // A snapshot of the live option chain, refreshed every 2 minutes. It describes current open interest
  // only, so it is not drawn while replaying history.
  const gexCfg = indicators.find((i) => i.type === 'gex');
  const gexDays = gexCfg?.length ?? 45;
  const gexConvention = gexCfg?.gexConvention ?? 'dealer_long_calls';
  const gexStyle = gexCfg?.gexStyle;
  const gexKey = gexCfg ? `${symbol}|${gexDays}|${gexConvention}` : '';
  const [gex, setGex] = useState<{ key: string; res: GexResponse } | null>(null);
  useEffect(() => {
    if (!ready || !gexKey) return;
    const ctl = new AbortController();
    const load = () =>
      fetch(
        `/api/chart/gex?symbol=${encodeURIComponent(symbol)}&days=${gexDays}&convention=${gexConvention}`,
        { signal: ctl.signal, cache: 'no-store' },
      )
        .then((r) => r.json() as Promise<GexResponse>)
        .then((res) => setGex({ key: gexKey, res }))
        .catch(() => {
          if (!ctl.signal.aborted)
            setGex({ key: gexKey, res: { supported: false, reason: 'GEX request failed' } });
        });
    void load();
    const timer = setInterval(load, 120_000);
    return () => {
      ctl.abort();
      clearInterval(timer);
    };
  }, [ready, gexKey, symbol, gexDays, gexConvention]);
  const gexRes = gex && gex.key === gexKey ? gex.res : null;
  // A past trade picked in the trading panel (see showTradeRef): while it is shown, today's gamma levels are hidden so
  // the only gamma on the chart is the snapshot that trade was taken with. "Go live" brings them back.
  // A clicked AR trade's gamma: the levels of the snapshot the strategy read at that trade's confirmation (not today's),
  // as price lines, until cleared or another trade is clicked. Dotted when it was too old for the strategy's levels.
  // `snap`: carried with the pin when it came from the trade list (the strategy's snapshots may not be loaded)
  const [arGammaPin, setArGammaPin] = useState<{
    symbol: string;
    asOf: number;
    scope: GammaScope;
    fresh: boolean;
    close: number;
    snap?: GammaSnap;
    /** Gamma levels used by the trade's location and target. */
    tradeLevels?: string[];
    /** The trade had no gamma snapshot: nothing to draw, but today's levels still go (they did not exist then). */
    none?: boolean;
  } | null>(null);
  const [tradeFocus, setTradeFocus] = useState<TradeFocus | null>(null);
  const pastTradeShown = !!tradeFocus && tradeFocus.symbol === symbol;
  // a trade selected in Strategy Tester pins its gamma too: today's levels must go, or the chart mixes two reads
  // (1 Dec: the 13:05 trade's C3/HVL beside an HVL·Ab3 line from the 18:36 read)
  const tradeGammaPinned = !!arGammaPin && arGammaPin.symbol === symbol;
  const gexShown =
    !!gexCfg &&
    !gexCfg.hidden &&
    !hiddenAll(gexCfg.id) &&
    replayEnd == null &&
    !!gexRes?.supported &&
    !pastTradeShown &&
    !tradeGammaPinned;

  const gexStatus = (): ReactNode => {
    // Reviewing a trade: its gamma is the snapshot pinned to it, not the newest one (2026-12-17: the legend kept showing
    // 17 Dec 15:20 beside a 30 Nov 14:45 trade).
    if (tradeGammaPinned && arGammaPin && !arGammaPin.none && arGammaPinSnap) {
      const snap = arGammaPinSnap;
      const set = gammaSet(snap, arGammaPin.scope);
      const when = new Date(snap.asOf * 1000).toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Kolkata',
      });
      // the same "futures minus spot" the live label shows, from the snapshot's own prices
      const shift = !gexRes?.proxy && snap.scale ? snap.spot * (snap.scale - 1) : null;
      const shiftTxt = shift != null ? `${shift >= 0 ? '+' : ''}${shift.toFixed(1)}` : '';
      return (
        <span
          className="whitespace-nowrap tabular-nums"
          style={{ color: set.netGex >= 0 ? UP : DOWN }}
          title={`Net GEX at the reviewed trade (${arGammaPin.scope === 'nearest' ? 'nearest expiry' : 'every expiry'}), from the snapshot of ${when} IST: not the live one. Positive = dealer hedging damps moves; negative = it amplifies them. An estimate built on an assumed dealer position.`}
        >
          {fmtGex(set.netGex, gexRes?.currency)}
          <span className="text-[#787b86]">
            {shift != null ? ` · ${shiftTxt} fut` : ''} · {when} · trade
          </span>
        </span>
      );
    }
    if (!gexRes) return <span className="text-[#787b86]">loading…</span>;
    if (!gexRes.supported) return <span className="text-[#787b86]">{gexRes.reason}</span>;
    if (replayEnd != null)
      return <span className="text-[#787b86]">live snapshot only, hidden in replay</span>;
    const all = gexRes.all!;
    const at = new Date((gexRes.asOf ?? 0) * 1000).toLocaleString('en-IN', {
      ...(gexRes.stale ? { weekday: 'short' as const } : {}),
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Kolkata',
    });
    const shift =
      !gexRes.proxy && gexRes.scale && gexRes.futurePrice && gexRes.spot
        ? gexRes.futurePrice - gexRes.spot
        : null;
    const shiftTxt = shift != null ? `${shift >= 0 ? '+' : ''}${shift.toFixed(1)}` : '';
    return (
      <span
        className="whitespace-nowrap tabular-nums"
        style={{ color: all.netGex >= 0 ? UP : DOWN }}
        title="Net GEX: money of hedging per 1% move (₹ crore for NSE, $ for US). Positive = dealer hedging damps moves; negative = it amplifies them. An estimate built on an assumed dealer position."
      >
        {fmtGex(all.netGex, gexRes.currency)}
        {/* Kept to one short line so it never wraps over the chart: the long form of each part is its tooltip. */}
        <span
          className="text-[#787b86]"
          title={
            (gexRes.proxy
              ? `Built from ${gexRes.proxy} options${gexRes.scale ? `, strikes scaled ×${gexRes.scale.toFixed(gexRes.scale > 2 ? 2 : 4)} to this contract` : ''}. `
              : shift != null
                ? `${gexRes.source === 'delta' ? "Built from the options on Delta only, a small part of this market. " : ''}Strikes moved ${shiftTxt} to the futures price. `
                : '') +
            `Snapshot ${at} IST${gexRes.source === 'yahoo' && !gexRes.stale ? ' (Yahoo, ~15 min delayed)' : ''}.`
          }
        >
          {gexRes.proxy
            ? ` · ${gexRes.proxy}${gexRes.scale ? ` ×${gexRes.scale.toFixed(gexRes.scale > 2 ? 2 : 4)}` : ''}`
            : shift != null
              ? ` · ${shiftTxt} fut`
              : ''}{' '}
          · {at}
          {gexRes.source === 'yahoo' && !gexRes.stale ? ' ~15m late' : ''}
        </span>
        {gexRes.stale ? (
          <span
            className="text-[#ff9800]"
            title={`Showing the last full snapshot. ${gexRes.stale}`}
          >
            {' '}
            · stale
          </span>
        ) : null}
      </span>
    );
  };

  // Company filings (NSE announcements / SEC EDGAR) across the loaded history.
  const firstBarTime = bars[0]?.time;
  useEffect(() => {
    if (!ready || !newsOn || !firstBarTime || status !== 'ok') return;
    const ctl = new AbortController();
    const day = (sec: number) => new Date(sec * 1000).toISOString().slice(0, 10);
    const cap = Date.now() / 1000 - 3 * 365 * 86400;
    const from = day(Math.max(firstBarTime - 86400, cap));
    const to = day(Date.now() / 1000 + 86400);
    fetch(`/api/chart/news?symbol=${encodeURIComponent(symbol)}&from=${from}&to=${to}`, {
      signal: ctl.signal,
      cache: 'no-store',
    })
      .then((r) => r.json() as Promise<NewsResponse>)
      .then((res) => {
        if (!Array.isArray(res.items)) throw new Error('bad news response');
        setNews({ symbol, res });
      })
      .catch(() => {
        if (!ctl.signal.aborted)
          setNews({
            symbol,
            res: { source: 'none', supported: false, reason: 'news request failed', items: [] },
          });
      });
    return () => ctl.abort();
  }, [ready, newsOn, symbol, firstBarTime, status]);

  // Routine paperwork (trading-window notices, investor-call schedules) is not a catalyst: only news and offerings get a badge.
  const newsByBar = useMemo(() => {
    if (!newsOn || !news || news.symbol !== symbol) return new Map<number, NewsItem[]>();
    const cutoff = replayEnd == null ? Infinity : replayEnd * 1000;
    const items = news.res.items.filter(
      (i) => i.kind !== 'filing' && Date.parse(i.published_at) <= cutoff,
    );
    return groupByBar(
      items,
      bars.map((b) => b.time),
      tf.secs,
    );
  }, [newsOn, news, symbol, bars, tf.secs, replayEnd]);

  // ── replay controls ───────────────────────────────────────────────────
  const exitReplay = useCallback(() => {
    setReplayPick(false);
    setReplayPlaying(false);
    setReplayEnd(null);
  }, []);

  const startReplayAt = useCallback((index: number) => {
    const times = fullTimesRef.current;
    if (!times.length) return;
    replaySymbolRef.current = symbolRef.current;
    setReplayEnd(startReplayEnd(times, tfSecsRef.current, fineTimesRef.current, index));
    setReplayPick(false);
    setReplayPlaying(false);
    setSelectedId(null);
    setNewsPinned(null);
    setReplayStartTick((n) => n + 1);
  }, []);

  const stepReplay = useCallback(() => {
    const cur = replayEndRef.current;
    if (cur == null) return false;
    const next = nextReplayEnd(fullTimesRef.current, tfSecsRef.current, fineTimesRef.current, cur);
    if (next == null) {
      setReplayPlaying(false);
      return false;
    }
    setReplayEnd(next);
    return true;
  }, []);

  const beginPick = () => {
    setReplayPlaying(false);
    setReplayPick(true);
    setTool('cursor');
  };

  const weeksBack = (weeks: number) => {
    const times = fullTimesRef.current;
    if (!times.length) return;
    const target = times[times.length - 1]! - weeks * 7 * 86400;
    const i = times.findIndex((t) => t >= target);
    startReplayAt(i < 0 ? 0 : i);
  };

  const randomBar = () => {
    const n = fullTimesRef.current.length;
    if (n < 30) return;
    startReplayAt(Math.floor(20 + Math.random() * (n - 40)));
  };

  // Playback timer: one candle per tick.
  const replayActive = replayEnd != null;
  useEffect(() => {
    if (!replayPlaying || !replayActive) return;
    const timer = setInterval(() => {
      stepReplay();
    }, 1000 / replaySpeed);
    return () => clearInterval(timer);
  }, [replayPlaying, replayActive, replaySpeed, stepReplay]);

  // A different symbol is a different history: leave replay (not while settings are still loading, which may
  // restore the saved replay).
  useEffect(() => {
    if (!ready) return;
    if (replaySymbolRef.current !== symbol) exitReplay();
  }, [ready, symbol, exitReplay]);
  useEffect(() => {
    if (!ready) return;
    save(
      paneKey(REPLAY_KEY, pane),
      replayEnd == null ? null : { symbol: replaySymbolRef.current, end: replayEnd },
    );
  }, [ready, replayEnd]);

  // ── chart lifecycle ───────────────────────────────────────────────────
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: '#131722' },
        textColor: '#b2b5be',
        fontFamily: FONT,
        fontSize: 12,
        panes: {
          separatorColor: '#2a2e39',
          separatorHoverColor: 'rgba(41,98,255,0.3)',
          enableResize: true,
        },
      },
      grid: {
        vertLines: { color: 'rgba(42,46,57,0.6)' },
        horzLines: { color: 'rgba(42,46,57,0.6)' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: '#9598a1',
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: '#363a45',
        },
        horzLine: {
          color: '#9598a1',
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: '#363a45',
        },
      },
      rightPriceScale: {
        borderColor: '#2a2e39',
        scaleMargins: { top: 0.08, bottom: 0.08 },
        minimumWidth: PRICE_AXIS_WIDTH,
      },
      timeScale: {
        borderColor: '#2a2e39',
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 8,
        barSpacing: 9,
        minBarSpacing: 0.4,
      },
      localization: {
        timeFormatter: (t: Time) => formatCrosshairTime(Number(t), intradayRef.current),
      },
    });
    chartRef.current = chart;

    const view = new FootprintView();
    footViewRef.current = view;
    view.setChart(chart);
    footRef.current = chart.addCustomSeries(
      view,
      { priceLineVisible: false, lastValueVisible: false },
      0,
    );
    primRef.current = new DrawingsPrimitive();
    newsPrimRef.current = new NewsPrimitive();
    deltaPrimRef.current = new DeltaPrimitive();
    fvgPrimRef.current = new FvgPrimitive();
    btPrimRef.current = new BigTradesPrimitive();
    pocPrimRef.current = new PocPrimitive();
    pocIndPrimRef.current = new PocPrimitive();
    cvdDivMainRef.current = new CvdDivPrimitive(true);
    sessionsPrimRef.current = new SessionsPrimitive();
    svpPrimRef.current = new SessionProfilePrimitive();
    gexPrimRef.current = new GexProfilePrimitive();
    arPrimRef.current = new ArPrimitive();
    tradePrimRef.current = new TradeFocusPrimitive();

    chart.subscribeCrosshairMove((param) => {
      const dot = param.point && param.sourceEvent ? btPrimRef.current?.dotAt(param.point.x, param.point.y) ?? null : null;
      setBigTradeTip((previous) => previous?.x === dot?.x && previous?.y === dot?.y && previous?.quantity === dot?.quantity
        && previous?.buyQuantity === dot?.buyQuantity && previous?.count === dot?.count ? previous : dot);
      setHoverIdx(param.logical == null ? null : Math.round(param.logical));
      xhairOutRef.current(param.point ? (param.logical ?? null) : null, param.point?.y ?? null, !!param.sourceEvent);
    });

    return () => {
      chart.remove();
      chartRef.current = null;
      mainRef.current = null;
      footRef.current = null;
      indStructRef.current = { key: '', entries: [] };
      subPrimsRef.current = new Map();
    };
  }, []);

  // Main price series: rebuilt only when its kind changes.
  useEffect(() => {
    const chart = chartRef.current;
    const prim = primRef.current;
    if (!chart || !prim) return;
    const effective: ChartType = fp.on ? 'candles' : chartType;
    const key = `${effective}|${fp.on}`;
    if (mainRef.current?.key !== key) {
      if (mainRef.current) chart.removeSeries(mainRef.current.series);
      const common = {
        lastValueVisible: true,
        priceLineVisible: true,
        priceLineColor: '#787b86',
        priceLineStyle: LineStyle.Dotted,
      };
      let series: ISeriesApi<SeriesType, Time>;
      if (effective === 'line') {
        series = chart.addSeries(LineSeries, { ...common, color: '#2962ff', lineWidth: 2 }, 0);
      } else if (effective === 'area') {
        series = chart.addSeries(
          AreaSeries,
          {
            ...common,
            lineColor: '#2962ff',
            topColor: 'rgba(41,98,255,0.35)',
            bottomColor: 'rgba(41,98,255,0.02)',
            lineWidth: 2,
          },
          0,
        );
      } else if (effective === 'bars') {
        series = chart.addSeries(BarSeries, { ...common, upColor: UP, downColor: DOWN }, 0);
      } else {
        const ghost = fp.on;
        series = chart.addSeries(
          CandlestickSeries,
          {
            ...common,
            upColor: ghost ? CLEAR : effective === 'hollow' ? CLEAR : UP,
            downColor: ghost ? CLEAR : DOWN,
            borderUpColor: ghost ? CLEAR : UP,
            borderDownColor: ghost ? CLEAR : DOWN,
            wickUpColor: ghost ? CLEAR : UP,
            wickDownColor: ghost ? CLEAR : DOWN,
            borderVisible: true,
          },
          0,
        );
      }
      series.attachPrimitive(prim);
      if (newsPrimRef.current) series.attachPrimitive(newsPrimRef.current);
      if (deltaPrimRef.current) series.attachPrimitive(deltaPrimRef.current);
      if (fvgPrimRef.current) series.attachPrimitive(fvgPrimRef.current);
      if (btPrimRef.current) series.attachPrimitive(btPrimRef.current);
      if (pocIndPrimRef.current) series.attachPrimitive(pocIndPrimRef.current);
      if (pocPrimRef.current) series.attachPrimitive(pocPrimRef.current);
      if (cvdDivMainRef.current) series.attachPrimitive(cvdDivMainRef.current);
      if (sessionsPrimRef.current) series.attachPrimitive(sessionsPrimRef.current);
      if (svpPrimRef.current) series.attachPrimitive(svpPrimRef.current);
      if (gexPrimRef.current) series.attachPrimitive(gexPrimRef.current);
      if (arPrimRef.current) series.attachPrimitive(arPrimRef.current);
      if (tradePrimRef.current) series.attachPrimitive(tradePrimRef.current);
      mainRef.current = { key, series };
    }
  }, [chartType, fp.on]);

  // Gamma levels as price lines on the main series (after it is built, so a rebuild re-attaches them).
  const [allGammaAxisLabels, setAllGammaAxisLabels] = useState(false);
  useEffect(() => setAllGammaAxisLabels(load<boolean>(paneKey(GAMMA_AXIS_LABELS_KEY, pane), false)), [pane]);
  /** TanukiTrade chips at the strike lines' left ends (on by default). */
  const chipsOn = gexCfg?.gexChips !== false;
  const gexLinesRef = useRef<{ series: ISeriesApi<SeriesType, Time>; lines: IPriceLine[] } | null>(
    null,
  );
  useEffect(() => {
    const main = mainRef.current;
    const old = gexLinesRef.current;
    if (old) {
      // The main series may have been rebuilt (chart type change); its lines went with it.
      try {
        for (const l of old.lines) old.series.removePriceLine(l);
      } catch {
        /* series already removed */
      }
      gexLinesRef.current = null;
    }
    if (!main || !gexShown || !gexRes?.all) return;
    // Same price for two levels → one line, both labels (e.g. "CR 0DTE | GW 0DTE").
    const byPrice = new Map<
      number,
      { titles: string[]; primaryTitles: string[]; color: string; style: LineStyle; width: number }
    >();
    // Futures charts: strikes are cash prices, so move them up by the futures premium.
    const scale = gexRes.scale ?? 1;
    const add = (
      price: number | null | undefined,
      title: string,
      color: string,
      style: LineStyle,
      width: number,
      primary: boolean,
    ) => {
      if (price == null || !Number.isFinite(price)) return;
      const k = Math.round(price * scale * 100) / 100;
      const hit = byPrice.get(k);
      if (hit) {
        hit.titles.push(title);
        if (primary) hit.primaryTitles.push(title);
        hit.width = Math.max(hit.width, width);
      } else byPrice.set(k, { titles: [title], primaryTitles: primary ? [title] : [], color, style, width });
    };
    const { all, nearest } = gexRes;
    const lineStyle = {
      solid: LineStyle.Solid,
      dashed: LineStyle.Dashed,
      dotted: LineStyle.Dotted,
    };
    for (const def of GEX_LINES) {
      if (!gexLineOn(def, gexStyle)) continue;
      add(
        def.price(all, nearest),
        def.title,
        gexLineColor(def, gexStyle),
        lineStyle[def.style],
        def.width ?? 1,
        def.key === 'hvl' || def.key === 'cr' || def.key === 'ps',
      );
    }
    // TanukiTrade confluence: how many labels share the strike (hidden ones included), shown as "5×".
    const stack = new Map(
      (all.tags ?? []).map((t) => [Math.round(t.strike * scale * 100) / 100, t.labels.length]),
    );
    const lines = [...byPrice].map(([price, l]) => {
      const n = stack.get(price) ?? 0;
      return main.series.createPriceLine({
        price,
        color: l.color,
        lineWidth: l.width as LineWidth,
        lineStyle: l.style,
        axisLabelVisible: !pastTradeShown && (allGammaAxisLabels || l.primaryTitles.length > 0),
        // With the chips on, the labels already sit at the line's left end; a second copy at the right end ran
        // across the legend's OHLC row whenever a strike was near the top of the pane.
        title: chipsOn || pastTradeShown ? '' : allGammaAxisLabels
          ? `${l.titles.join(' | ')}${n >= 2 ? `  ${n}×` : ''}`
          : l.primaryTitles.join(' | '),
      });
    });
    gexLinesRef.current = { series: main.series, lines };
  }, [gexShown, gexRes, gexStyle, chartType, fp.on, chipsOn, allGammaAxisLabels, pastTradeShown]);

  const arGammaPinSnap =
    arGammaPin && arGammaPin.symbol === symbol && !arGammaPin.none
      ? (arGammaPin.snap ?? (arGamma.symbol === symbol ? (arGamma.snaps.find((g) => g.asOf === arGammaPin.asOf) ?? null) : null))
      : null;
  const arGammaStack = arStratCfg?.arStrat?.gammaStack ?? AR_STRATEGY_DEFAULTS.gammaStack;
  const pinnedGammaLevels = useMemo(
    () => arGammaPin && arGammaPinSnap ? gammaLevelInfo(arGammaPinSnap, arGammaPin.scope, arGammaStack) : [],
    [arGammaPin, arGammaPinSnap, arGammaStack],
  );
  const arGammaLinesRef = useRef<{ series: ISeriesApi<SeriesType, Time>; lines: IPriceLine[] } | null>(null);
  useEffect(() => {
    const old = arGammaLinesRef.current;
    if (old) {
      try {
        for (const l of old.lines) old.series.removePriceLine(l);
      } catch {
        /* series already removed */
      }
      arGammaLinesRef.current = null;
    }
    const main = mainRef.current;
    if (!main || !arGammaPin || !arGammaPinSnap) return;
    const color = { flip: '#ffb74d', wall: '', wall2: '', stack: '#b388ff', 'gamma wall': '#7e57c2' } as const;
    const tradeLevels = new Set(arGammaPin.tradeLevels);
    const lines = pinnedGammaLevels.map((l) => {
      const major = l.kind === 'flip' || l.kind === 'wall' || l.kind === 'stack';
      const relevant = l.kind === 'flip' || l.kind === 'wall' || tradeLevels.has(l.name) || l.labels.some((label) => tradeLevels.has(label));
      const c = color[l.kind] || (l.name.startsWith('C') ? UP : DOWN);
      return main.series.createPriceLine({
        price: l.price,
        color: c,
        lineWidth: (major ? 2 : 1) as LineWidth,
        lineStyle: arGammaPin.fresh ? (major ? LineStyle.Solid : LineStyle.Dashed) : LineStyle.Dotted,
        // Reviewing a past trade used to blank both, leaving unnamed lines (2026-12-17: the 64,000 stack sat there
        // with no label). The names stay; the price tags go on the levels that matter so they don't crowd the
        // trade's own entry, stop and target tags.
        axisLabelVisible: allGammaAxisLabels || relevant || (pastTradeShown && major),
        title: `γ ${l.name}`,
      });
    });
    arGammaLinesRef.current = { series: main.series, lines };
  }, [arGammaPin, arGammaPinSnap, pinnedGammaLevels, chartType, fp.on, allGammaAxisLabels, pastTradeShown]);

  // Net GEX by strike, as a histogram on the right edge (all expiries in the window).
  const histogramMode = gexHistogramMode(gexCfg?.gexProfile);
  const visibleHistogramMode = gexShown && gexRes?.all?.strikes.length ? histogramMode : 'off';
  const histogramAxisWidth = PRICE_AXIS_WIDTH + GEX_STRIP_WIDTH[visibleHistogramMode];
  useEffect(() => {
    const prim = gexPrimRef.current;
    if (!prim) return;
    const all = gexRes?.all;
    chartRef.current
      ?.priceScale('right')
      .applyOptions({ minimumWidth: histogramAxisWidth });
    if (visibleHistogramMode === 'off' || !all) {
      prim.setHistogram([], 'off');
      return;
    }
    const scale = gexRes.scale ?? 1;
    prim.setHistogram(
      all.strikes.map((k) => ({ strike: k.strike, price: k.strike * scale, net: k.net })),
      visibleHistogramMode,
      gexRes.currency ?? 'INR',
    );
  }, [histogramAxisWidth, visibleHistogramMode, gexRes, chartType, fp.on]);

  // TanukiTrade label chips at the left edge, with a band where two or more stack (confluence).
  const gexChipsOn = gexCfg?.gexChips !== false;
  useEffect(() => {
    const tags = gexRes?.all?.tags;
    const scale = gexRes?.scale ?? 1;
    gexPrimRef.current?.setTags(
      gexShown && gexChipsOn && tags
        ? tags.map((t) => ({ price: t.strike * scale, labels: t.labels }))
        : [],
    );
  }, [gexShown, gexChipsOn, gexRes, chartType, fp.on]);

  // Regime background: above the gamma flip dealers damp moves (green), below it they chase them (red).
  const gexZonesOn = gexCfg?.gexZones !== false;
  // While a past trade's gamma is pinned, the regime is that snapshot's (its HVL), not today's.
  const pinnedFlip = (() => {
    if (!tradeGammaPinned || !arGammaPin || !arGammaPinSnap) return null;
    const f = gammaSet(arGammaPinSnap, arGammaPin.scope).flip;
    return f == null ? null : f * arGammaPinSnap.scale;
  })();
  useEffect(() => {
    const flip = gexRes?.all?.flip;
    const live = gexShown && flip != null ? flip * (gexRes?.scale ?? 1) : null;
    gexPrimRef.current?.setFlip(gexZonesOn ? (pinnedFlip ?? live) : null, (gexCfg?.gexZoneOpacity ?? 100) / 100);
  }, [gexShown, gexZonesOn, gexCfg?.gexZoneOpacity, gexRes, chartType, fp.on, pinnedFlip]);

  // Price data → main series (+ default view on a fresh load).
  useEffect(() => {
    const chart = chartRef.current;
    const main = mainRef.current;
    if (!chart || !main || !bars.length) return;
    const shown = chartType === 'ha' && !fp.on ? heikinAshi(bars) : bars;
    // Footprint builds a candlestick series even if the underlying chart style is Line or Area.
    const seriesType = main.series.seriesType();
    const isValue = seriesType === 'Line' || seriesType === 'Area';
    const data = shown.map((b, i) =>
      isValue
        ? { time: wall[i]!, value: b.close }
        : { time: wall[i]!, open: b.open, high: b.high, low: b.low, close: b.close },
    );
    main.series.applyOptions({
      priceFormat: { type: 'price', precision: decimals, minMove: 1 / 10 ** decimals },
    });
    const viewKey = `${raw.key}|${tfId}`;
    // Earlier bars arriving in front of the same series shift every logical index: carry the view over by as many
    // bars as now precede the old first bar, so it stays on the same candles.
    const keptRange =
      viewKeyRef.current === viewKey ? chart.timeScale().getVisibleLogicalRange() : null;
    const prevFirst = firstWallRef.current;
    firstWallRef.current = { key: viewKey, time: wall[0]! };
    main.series.setData(data as never);
    if (keptRange && prevFirst && prevFirst.key === viewKey && wall[0]! < prevFirst.time) {
      const shift = wall.findIndex((t) => t >= prevFirst.time);
      if (shift > 0) {
        chart
          .timeScale()
          .setVisibleLogicalRange({ from: keptRange.from + shift, to: keptRange.to + shift });
      }
    }
    if (viewKeyRef.current !== viewKey) {
      viewKeyRef.current = viewKey;
      const n = bars.length;
      const saved = load<Record<string, SavedView>>(paneKey(VIEW_KEY, pane), {})[
        `${symbol}|${tfId}`
      ];
      // (entries from the first version stored `to: null` for live: ignore anything that is not one of the two shapes)
      const ok = saved && ('live' in saved ? saved.span > 0 : typeof saved.to === 'number');
      pendingViewRef.current = ok ? saved : null;
      // Stop re-applying after a while even if the user never touches the chart.
      if (pendingViewRef.current) setTimeout(() => (pendingViewRef.current = null), 20000);
      chart.timeScale().setVisibleLogicalRange({ from: Math.max(-2, n - 140), to: n + 7 });
      chart.priceScale('right').applyOptions({ autoScale: true });
    }
    // Put the remembered window back. The bars are swapped and extended a few times while loading, which moves the
    // view each time, so re-apply it on every change until the user takes over (or 20 s have passed).
    const pending = pendingViewRef.current;
    if (pending && 'live' in pending) {
      const to = wall.length - 1 + pending.pad;
      chart.timeScale().setVisibleLogicalRange({ from: to - pending.span, to });
    } else if (pending) {
      const i0 = wall.findIndex((t) => t >= pending.from);
      const i1 = wall.findIndex((t) => t >= pending.to);
      if (i0 >= 0 && i1 >= 0) {
        chart.timeScale().setVisibleLogicalRange({ from: i0, to: i1 });
      }
    }
    // A trade opened on this chart (trade list, /ar-auto link): its candles stay in the middle while the bars are
    // swapped and extended, until the user moves the chart or 20 s have passed.
    const focus = focusTimeRef.current;
    if (focus && Date.now() < focus.until) {
      pendingViewRef.current = null;
      const i = lastBarAtOrBefore(bars, focus.t);
      const r = chart.timeScale().getVisibleLogicalRange();
      const half = r ? Math.max(20, (r.to - r.from) / 2) : 60;
      chart.timeScale().setVisibleLogicalRange({ from: i - half, to: i + half });
    }
  }, [bars, wall, chartType, fp.on, decimals, symbol, raw.key, tfId]);

  // Remember where the chart is looking (per symbol + timeframe) so a refresh lands on the same candles. Only
  // the user's own moves are saved: while loading, data swaps shift the range by themselves and must not count.
  const userMoveRef = useRef(0);
  // Read through refs so the subscription survives live-poll / data-swap re-renders: a re-subscribe cancelled the
  // pending save and a quick scroll to the live edge was never stored.
  const viewCtxRef = useRef({ wall, symbol, tfId });
  viewCtxRef.current = { wall, symbol, tfId };
  const hasBars = wall.length > 0;
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !hasBars) return;
    const el = chart.chartElement();
    const touch = () => {
      userMoveRef.current = Date.now();
      pendingViewRef.current = null;
      focusTimeRef.current = null;
    };
    const evs = ['wheel', 'pointerdown', 'keydown'] as const;
    evs.forEach((e) => el.addEventListener(e, touch, { capture: true, passive: true }));
    let timer: ReturnType<typeof setTimeout> | undefined;
    let frame = 0;
    const onRange = () => {
      if (Date.now() - userMoveRef.current > 3000) return;
      // Sync in layout → Time: the other charts show the same moments (not while this chart follows one of them)
      if (!frame && Date.now() - remoteViewAtRef.current > 250 && loadSync(() => load<Partial<LayoutSync>>(SYNC_KEY, {})).time)
        frame = requestAnimationFrame(() => {
          frame = 0;
          const r = chart.timeScale().getVisibleLogicalRange();
          const from = r ? timeAtRef.current(r.from) : null;
          const to = r ? timeAtRef.current(r.to) : null;
          if (from != null && to != null) chanRef.current?.postMessage({ view: { from, to } });
        });
      clearTimeout(timer);
      timer = setTimeout(() => {
        const { wall: w, symbol: sym, tfId: tf } = viewCtxRef.current;
        const r = chart.timeScale().getVisibleLogicalRange();
        if (!w.length || !r) return;
        const at = (i: number) => w[Math.min(w.length - 1, Math.max(0, Math.round(i)))]!;
        const all = load<Record<string, SavedView>>(paneKey(VIEW_KEY, pane), {});
        // Near the newest candle counts as live, whatever the exact padding: new candles must keep being followed.
        all[`${sym}|${tf}`] =
          r.to >= w.length - 12
            ? { live: true, span: r.to - r.from, pad: r.to - (w.length - 1) }
            : { from: at(r.from), to: at(r.to) };
        save(paneKey(VIEW_KEY, pane), all);
      }, 400);
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(onRange);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      evs.forEach((e) => el.removeEventListener(e, touch, { capture: true }));
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRange);
    };
  }, [hasBars]);

  // Replay: recentre when a replay starts; follow the newest candle while stepping; show the live edge on exit.
  const wasReplaying = useRef(false);
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || replayStartTick === 0) return;
    const n = bars.length;
    chart.timeScale().setVisibleLogicalRange({ from: Math.max(-2, n - 120), to: n + 8 });
    chart.priceScale('right').applyOptions({ autoScale: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replayStartTick]);
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    if (replayEnd == null) {
      if (wasReplaying.current) chart.timeScale().scrollToRealTime();
      wasReplaying.current = false;
      return;
    }
    wasReplaying.current = true;
    const range = chart.timeScale().getVisibleLogicalRange();
    if (range && range.to >= bars.length - 2) chart.timeScale().scrollToRealTime();
  }, [replayEnd, bars.length]);

  // Footprint series.
  useEffect(() => {
    const series = footRef.current;
    const view = footViewRef.current;
    if (!series || !view) return;
    view.setSettings({
      imbalance: fp.imbalance,
      showDelta: fp.showDelta,
      valueAreaPct: fp.valueAreaPct,
      highlight: fp.highlight,
      stackedLevels: fp.stackedLevels,
      style: fp.style,
      sweepX: fp.sweepX,
    });
    series.applyOptions({
      priceFormat: { type: 'price', precision: decimals, minMove: 1 / 10 ** decimals },
    } as never);
    if (!fp.on || !bars.length) {
      series.setData([]);
      return;
    }
    const data: FootprintData[] = bars.map((b, i) => ({
      time: wall[i]!,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      fp: footprints[i] ?? null,
      sweeps: fpSweeps[i],
    }));
    series.setData(data);
  }, [
    fp.on,
    fp.imbalance,
    fp.showDelta,
    fp.valueAreaPct,
    fp.highlight,
    fp.stackedLevels,
    fp.style,
    fp.sweepX,
    fpSweeps,
    bars,
    wall,
    footprints,
    decimals,
  ]);

  // Indicator series structure: rebuilt only when the indicator set / params change.
  const structKey = JSON.stringify(
    indicators.map((cfg) => ({
      ...cfg,
      hidden: undefined,
      collapsed: undefined,
      anchors: undefined,
    })),
  );
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const st = indStructRef.current;
    if (st.key === structKey) return;
    for (const entry of st.entries) chart.removeSeries(entry.series);
    const entries: typeof st.entries = [];
    const flags = {
      lastValueVisible: false,
      priceLineVisible: false,
      crosshairMarkerVisible: false,
    };
    for (const c of computed) {
      for (const line of c.lines) {
        let series: ISeriesApi<SeriesType, Time>;
        if (c.cfg.type === 'volume') {
          const labels = c.cfg.volLabels ?? false;
          series =
            line.kind === 'hist'
              ? chart.addSeries(
                  HistogramSeries,
                  {
                    priceFormat: { type: 'volume' },
                    priceScaleId: 'vol',
                    lastValueVisible: labels,
                    priceLineVisible: false,
                  },
                  0,
                )
              : chart.addSeries(
                  LineSeries,
                  {
                    ...flags,
                    color: line.color,
                    lineWidth: 1,
                    priceFormat: { type: 'volume' },
                    priceScaleId: 'vol',
                    lastValueVisible: labels,
                  },
                  0,
                );
          series.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
        } else if (line.kind === 'candle') {
          series = chart.addSeries(
            CandlestickSeries,
            {
              upColor: UP,
              downColor: DOWN,
              borderUpColor: UP,
              borderDownColor: DOWN,
              wickUpColor: UP,
              wickDownColor: DOWN,
              priceFormat: { type: 'volume' },
              lastValueVisible: true,
              priceLineVisible: false,
            },
            c.pane,
          );
        } else if (line.kind === 'hist') {
          series = chart.addSeries(
            HistogramSeries,
            {
              priceFormat: {
                type: 'price',
                precision: c.cfg.type === 'rvol' ? 2 : 3,
                minMove: 0.001,
              },
              lastValueVisible: false,
              priceLineVisible: false,
            },
            c.pane,
          );
        } else {
          series = chart.addSeries(
            LineSeries,
            {
              ...flags,
              color: line.color,
              lineWidth: 1,
              lastValueVisible: c.pane > 0,
              priceFormat:
                c.pane > 0
                  ? { type: 'price', precision: c.cfg.type === 'rsi' ? 2 : 3, minMove: 0.001 }
                  : undefined,
            },
            c.pane,
          );
        }
        if (c.cfg.type === 'rsi') {
          for (const level of [70, 50, 30]) {
            series.createPriceLine({
              price: level,
              color: '#363a45',
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: false,
            });
          }
        }
        if (c.cfg.type === 'rvol') {
          series.createPriceLine({
            price: 1,
            color: '#363a45',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: false,
          });
        }
        entries.push({ line, cfgId: c.cfg.id, series });
      }
    }
    indStructRef.current = { key: structKey, entries };
    // Each indicator pane gets its own drawing layer, attached to one of its series so it reads that pane's scale.
    const subs: typeof subPrimsRef.current = new Map();
    for (const c of computed) {
      if (c.pane <= 0) continue;
      const host = entries.find((e) => e.cfgId === c.cfg.id);
      if (!host) continue;
      const prim = new DrawingsPrimitive(c.cfg.id);
      host.series.attachPrimitive(prim);
      subs.set(c.cfg.id, { prim, series: host.series });
    }
    subPrimsRef.current = subs;
    // CVD panes also get the divergence layer (drawn in CVD terms), fed by the effect further down.
    const divSubs = new Map<string, CvdDivPrimitive>();
    for (const c of computed) {
      if (c.cfg.type !== 'cvd') continue;
      const host = entries.find((e) => e.cfgId === c.cfg.id);
      if (!host) continue;
      const prim = new CvdDivPrimitive(false);
      host.series.attachPrimitive(prim);
      divSubs.set(c.cfg.id, prim);
    }
    cvdDivSubRef.current = divSubs;
    // Pane DOM nodes host the per-pane legends; they exist only after the first layout, so retry briefly.
    let attempts = 0;
    const syncPanes = () => {
      const live = chartRef.current;
      if (!live) return;
      const els = live.panes().map((pane) => pane.getHTMLElement());
      if (els.some((node) => !node) && attempts < 150) {
        attempts += 1;
        window.setTimeout(syncPanes, 100);
        return;
      }
      // The chart library rebuilds a pane's cells, but keeps the pane row itself. React validates portals
      // against their container's tag, so each pane gets a plain <div> host rather than portaling into the row.
      const hosts = els.map((node) => {
        if (!node) return null;
        node.style.position = 'relative';
        let host = node.querySelector<HTMLElement>(':scope > [data-tv-legend-host]');
        if (!host) {
          host = document.createElement('div');
          host.dataset.tvLegendHost = '';
          host.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:3';
          node.appendChild(host);
        }
        return host;
      });
      setPaneEls(hosts);
    };
    syncPanes();
  }, [structKey, computed]);

  // Pane heights: price pane 4 shares, indicator panes 1 each, a collapsed pane just its legend row.
  // Stretch factors are relative, so a collapsed pane's factor is re-derived whenever the chart resizes.
  const maxPane = computed.find((c) => c.cfg.id === maxPaneId && c.pane > 0)?.pane ?? null;
  const collapsedKey = (
    maxPane != null
      ? [0, ...computed.map((c) => c.pane)].filter(
          (i, k, all) => i !== maxPane && all.indexOf(i) === k,
        )
      : computed.filter((c) => c.pane > 0 && c.cfg.collapsed).map((c) => c.pane)
  ).join(',');
  useEffect(() => {
    const chart = chartRef.current;
    const el = containerRef.current;
    if (!chart || !el) return;
    const collapsed = new Set(collapsedKey ? collapsedKey.split(',').map(Number) : []);
    const COLLAPSED_PX = 26;
    const layout = () => {
      const panes = chart.panes();
      const open = panes.reduce((sum, _p, i) => sum + (collapsed.has(i) ? 0 : i === 0 ? 4 : 1), 0);
      const total = panes.reduce((sum, p) => sum + p.getHeight(), 0);
      const free = Math.max(1, total - COLLAPSED_PX * collapsed.size);
      const tiny = (COLLAPSED_PX * open) / free;
      panes.forEach((pane, i) => pane.setStretchFactor(collapsed.has(i) ? tiny : i === 0 ? 4 : 1));
    };
    layout();
    if (!collapsed.size) return;
    const ro = new ResizeObserver(layout);
    ro.observe(el);
    return () => ro.disconnect();
  }, [collapsedKey, structKey]);

  // Indicator visibility (eye toggle in the legend); runs after the rebuild above on a structure change.
  useEffect(() => {
    for (const entry of indStructRef.current.entries) {
      const cfg = indicators.find((i) => i.id === entry.cfgId);
      entry.series.applyOptions({
        visible: !cfg?.hidden && !(hideDivs && !revealed.includes(entry.cfgId)),
      });
    }
  }, [indicators, structKey, hideDivs, revealed]);

  // Indicator data.
  useEffect(() => {
    const entries = indStructRef.current.entries;
    let i = 0;
    for (const c of computed) {
      for (const line of c.lines) {
        const entry = entries[i];
        i += 1;
        if (!entry || entry.cfgId !== c.cfg.id) continue;
        if (c.cfg.type === 'volume' && line.kind === 'hist') {
          const up = withAlpha(c.cfg.volUp ?? VOL_UP_DEFAULT, 0.5);
          const down = withAlpha(c.cfg.volDown ?? VOL_DOWN_DEFAULT, 0.5);
          entry.series.setData(
            bars.map((b, idx) => {
              const rising = c.cfg.volPrevClose
                ? b.close >= (bars[idx - 1]?.close ?? b.open)
                : b.close >= b.open;
              return { time: wall[idx]!, value: b.volume, color: rising ? up : down };
            }) as never,
          );
        } else if (c.cfg.type === 'rvol') {
          const out: { time: UTCTimestamp; value: number; color: string }[] = [];
          line.values.forEach((v, idx) => {
            if (v == null) return;
            const b = bars[idx]!;
            out.push({ time: wall[idx]!, value: v, color: b.close >= b.open ? VOL_UP : VOL_DOWN });
          });
          entry.series.setData(out as never);
        } else if (line.kind === 'candle') {
          // A candle with no volume data is a gap, not a flat line at the running total
          entry.series.setData(
            (line.ohlc ?? []).map((k, idx) =>
              k.missing
                ? { time: wall[idx]! }
                : { time: wall[idx]!, open: k.open, high: k.high, low: k.low, close: k.close },
            ) as never,
          );
        } else if (line.kind === 'hist') {
          const out: { time: UTCTimestamp; value: number; color: string }[] = [];
          let prev: number | null = null;
          line.values.forEach((v, idx) => {
            if (v == null) return;
            out.push({ time: wall[idx]!, value: v, color: histColor(v, prev) });
            prev = v;
          });
          entry.series.setData(out as never);
        } else {
          const out: { time: UTCTimestamp; value: number }[] = [];
          line.values.forEach((v, idx) => {
            if (v != null) out.push({ time: wall[idx]!, value: v });
          });
          entry.series.setData(out as never);
        }
      }
    }
  }, [computed, bars, wall, structKey]);

  // Price scale mode.
  useEffect(() => {
    const modes = {
      linear: PriceScaleMode.Normal,
      log: PriceScaleMode.Logarithmic,
      percent: PriceScaleMode.Percentage,
    };
    chartRef.current?.priceScale('right').applyOptions({ mode: modes[priceScale] });
  }, [priceScale]);

  // Session volume profile indicator → primitive: one candle range per trading session (intraday only).
  useEffect(() => {
    const prim = svpPrimRef.current;
    if (!prim) return;
    const cfg = indicators.find((i) => i.type === 'svp');
    if (!cfg || cfg.hidden || (hideDivs && !revealed.includes(cfg.id)) || !bars.length) {
      prim.setState([], []);
      return;
    }
    // Intraday: one profile per trading session. 1D and above: one per candle, only where minute bars cover it.
    const starts = tf.intraday
      ? [
          0,
          ...sessionBreaks(
            bars.map((b) => b.time),
            tf.secs,
          ),
        ]
      : bars.map((_, i) => i);
    const sessions = starts.map((s, i): [number, number] => [
      s,
      tf.intraday ? (starts[i + 1] ?? bars.length) - 1 : s,
    ]);
    // Never let minutes after the replay cut-off into a profile.
    const fine = profileFine;
    prim.setState(bars, sessions, {
      rows: cfg.length,
      vp: svpOf(cfg),
      decimals,
      secs: tf.secs,
      fine: fine && fine.length ? fine : null,
      fineOnly: !tf.intraday,
    });
  }, [
    indicators,
    hideDivs,
    revealed,
    tf.intraday,
    tf.secs,
    bars,
    profileFine,
    chartType,
    fp.on,
    decimals,
  ]);

  // Session shading + day-start lines → primitive (intraday charts of instruments with a defined session).
  useEffect(() => {
    const prim = sessionsPrimRef.current;
    if (!prim) return;
    if (!sessionsOn || !tf.intraday || !bars.length) {
      prim.setState([], []);
      return;
    }
    const def = sessionInfo ? sessionFor(sessionInfo) : null;
    const shade = def ? runs(extendedMask(exWall as number[], def)) : [];
    prim.setState(
      shade,
      sessionBreaks(
        bars.map((b) => b.time),
        tf.secs,
      ),
    );
  }, [sessionsOn, tf.intraday, tf.secs, bars, exWall, sessionInfo, chartType, fp.on]);

  // AR model layers → primitive. `arFocus`: the trade hovered in the Strategy Tester.
  const [arFocus, setArFocus] = useState<number | null>(null);
  const [arReview, setArReview] = useState<{ symbol: string; tfId: string; entryTime: number; dir: ArTrade['dir'] } | null>(null);
  // A trade the chart's own run does not hold (a preset's, from /ar), drawn like the others: re-found from the
  // preset's settings on this chart's data. Its id is -1.
  const [arExtraReq, setArExtraReq] = useState<{
    symbol: string; tfId: string; entryTime: number; dir: ArTrade['dir']; cfg: Partial<ArStrategyCfg>;
  } | null>(null);
  const arExtra = useMemo(() => {
    const r = arExtraReq;
    if (!r || r.symbol !== symbol || r.tfId !== tfId) return null;
    const trade = arState?.runStrat?.(r.cfg)?.trades.find((t) => t.dir === r.dir && bars[t.entryIndex]?.time === r.entryTime);
    return trade ? { ...trade, id: -1 } : null;
  }, [arExtraReq, arState, bars, symbol, tfId]);
  const selectedArTrade = arReview?.symbol === symbol && arReview.tfId === tfId
    ? (arExtra && arExtra.dir === arReview.dir && bars[arExtra.entryIndex]?.time === arReview.entryTime ? arExtra : null)
      ?? arState?.strat?.trades.find((trade) => trade.dir === arReview.dir && bars[trade.entryIndex]?.time === arReview.entryTime)
      ?? null
    : null;
  useEffect(() => {
    setArReview(null);
    setArExtraReq(null);
  }, [symbol, tfId]);

  const focusedArTrade = selectedArTrade?.id ?? arFocus;
  // A highlight that stays on the candle a trade list opened, until another trade is opened, the chart goes back to
  // live, or the symbol / timeframe changes: a soft vertical band plus a slowly pulsing ring. It is keyed by the
  // candle's time (not its index, which shifts when earlier bars load) and re-positioned every frame so it follows
  // scrolling, zooming and price-scale changes.
  const pulseElRef = useRef<HTMLDivElement>(null);
  const pulseRafRef = useRef(0);
  const pulseTimeRef = useRef<number | null>(null);
  const barsRef = useRef(bars);
  barsRef.current = bars;
  const clearPulse = () => {
    pulseTimeRef.current = null;
    cancelAnimationFrame(pulseRafRef.current);
    if (pulseElRef.current) pulseElRef.current.style.opacity = '0';
  };
  const pulseBar = (index: number) => {
    const t = bars[index]?.time;
    if (typeof t !== 'number') return;
    pulseTimeRef.current = t;
    cancelAnimationFrame(pulseRafRef.current);
    const frame = () => {
      const el = pulseElRef.current;
      const chart = chartRef.current;
      const series = mainRef.current?.series;
      const time = pulseTimeRef.current;
      if (!el || !chart || !series || time == null) return;
      const list = barsRef.current;
      const i = list.findIndex((b) => b.time === time);
      const bar = i >= 0 ? list[i] : undefined;
      const x = bar ? chart.timeScale().logicalToCoordinate(i as never) : null;
      const y = bar ? series.priceToCoordinate((bar.high + bar.low) / 2) : null;
      if (x == null || y == null) {
        el.style.opacity = '0';
      } else {
        const w = Math.max(10, (chart.timeScale().options().barSpacing ?? 8) * 1.6);
        el.style.opacity = '1';
        el.style.transform = `translate(${x}px, 0)`;
        const band = el.firstElementChild as HTMLElement | null;
        const ring = el.lastElementChild as HTMLElement | null;
        if (band) {
          band.style.width = `${w}px`;
          band.style.left = `${-w / 2}px`;
        }
        if (ring) ring.style.top = `${y - 16}px`;
      }
      pulseRafRef.current = requestAnimationFrame(frame);
    };
    pulseRafRef.current = requestAnimationFrame(frame);
  };
  useEffect(() => () => cancelAnimationFrame(pulseRafRef.current), []);
  useEffect(() => {
    clearPulse();
  }, [symbol, tfId]);
  /** Centre the chart on candle `index` and re-fit prices to it (AR panel and Strategy Tester trade lists). */
  const goToBar = (index: number, broadcast = true, zoom = false) => {
    const ts = chartRef.current?.timeScale();
    if (!ts) return;
    // every other open chart jumps to the same moment (their own timeframe / bar grid)
    const t = bars[index]?.time;
    if (broadcast && typeof t === 'number')
      chanRef.current?.postMessage({ goTo: t, symbol, tfId, symbolChanged: false, tfChanged: false });
    if (zoom) {
      // A trade opened from a list: a fixed window of ~4 h around its timestamp (40–120 candles, a little more after
      // the entry than before it), whatever the chart was zoomed to before, so the candles are big enough to read.
      const span = Math.min(120, Math.max(40, Math.round((4 * 3600) / tf.secs)));
      ts.setVisibleLogicalRange({ from: index - span * 0.4, to: index + span * 0.6 });
      pulseBar(index);
    } else {
      const r = ts.getVisibleLogicalRange();
      const half = r ? (r.to - r.from) / 2 : 60;
      ts.setVisibleLogicalRange({ from: index - half, to: index + half });
    }
    // re-fit prices to the trade's candles, like the bottom bar's "auto"
    chartRef.current?.priceScale('right').applyOptions({ autoScale: true });
    setAutoScale(true);
  };
  // ── Sync in layout: crosshair and time (the layout menu's switches; each chart maps moments onto its own candles) ──
  /** A moment (unix s) as a logical index on this chart: inside a candle, past the last, or before the first. */
  const indexAt = (t: number): number | null => {
    const n = bars.length;
    if (!n) return null;
    const first = bars[0]!.time as number;
    const last = bars[n - 1]!.time as number;
    if (t >= last) return n - 1 + (t - last) / tf.secs;
    if (t < first) return (t - first) / tf.secs;
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((bars[mid]!.time as number) <= t) lo = mid;
      else hi = mid - 1;
    }
    return lo + Math.min(0.999, (t - (bars[lo]!.time as number)) / tf.secs);
  };
  /** The moment (unix s) at a logical index, the inverse of indexAt. */
  const timeAt = (i: number): number | null => {
    const n = bars.length;
    if (!n) return null;
    if (i >= n - 1) return (bars[n - 1]!.time as number) + (i - (n - 1)) * tf.secs;
    if (i < 0) return (bars[0]!.time as number) + i * tf.secs;
    const k = Math.floor(i);
    return (bars[k]!.time as number) + (i - k) * tf.secs;
  };
  const xhairMineRef = useRef(false);
  const horzHiddenRef = useRef(false);
  const showHorzLine = (on: boolean) => {
    if (horzHiddenRef.current === !on) return;
    horzHiddenRef.current = !on;
    chartRef.current?.applyOptions({ crosshair: { horzLine: { visible: on, labelVisible: on } } });
  };
  xhairOutRef.current = (logical, y, fromMouse) => {
    if (fromMouse && logical != null) {
      showHorzLine(true);
      const k = Math.round(logical);
      const t = bars[k]?.time;
      const price = y != null ? mainRef.current?.series.coordinateToPrice(y) : null;
      if (typeof t !== 'number' || price == null) return;
      xhairMineRef.current = true;
      chanRef.current?.postMessage({ xhair: { t, price, symbol } });
    } else if (logical == null && xhairMineRef.current) {
      xhairMineRef.current = false;
      chanRef.current?.postMessage({ xhair: null });
    }
  };
  // Another chart's crosshair: the candle holding that moment, at its price on the same symbol; on another symbol
  // only the time line shows (that price means nothing here), like TradingView.
  xhairInRef.current = (m) => {
    const chart = chartRef.current;
    const series = mainRef.current?.series;
    xhairMineRef.current = false;
    if (!chart || !series) return;
    const i = m ? indexAt(m.t) : null;
    if (!m || i == null || i < 0 || i > bars.length - 1 + 1e-9) {
      chart.clearCrosshairPosition();
      return;
    }
    const k = Math.floor(i);
    const same = m.symbol === symbol;
    showHorzLine(same);
    chart.setCrosshairPosition(same ? m.price : bars[k]!.close, wall[k]!, series);
  };
  // Time: another chart was scrolled or zoomed; show the same moments here (see the range subscription below).
  const remoteViewAtRef = useRef(0);
  viewInRef.current = (m) => {
    const ts = chartRef.current?.timeScale();
    const from = indexAt(m.from);
    const to = indexAt(m.to);
    if (!ts || from == null || to == null || to <= from) return;
    remoteViewAtRef.current = Date.now();
    ts.setVisibleLogicalRange({ from, to });
  };
  const timeAtRef = useRef(timeAt);
  timeAtRef.current = timeAt;

  // Every open chart goes to the moment, whatever its symbol (a NIFTY trade also centres a BANKNIFTY pane on its time).
  goToTimeRef.current = (t) => {
    if (!bars.length) return;
    goToBar(lastBarAtOrBefore(bars, t), false, true);
  };

  // A trade picked in the trading panel's lists (manual paper history, AR auto trades): this chart switches to its
  // symbol, centres on its entry, draws its entry / exit and the gamma levels known at that moment, and every other
  // open chart does the same (each on its own timeframe).
  const pendingTradeRef = useRef<TradeFocus | null>(null);
  const pendingReviewRef = useRef<{ f: TradeFocus; since: number } | null>(null);
  const [reviewTick, setReviewTick] = useState(0);
  showTradeRef.current = (f, broadcast = true) => {
    if (broadcast) chanRef.current?.postMessage({ trade: f, symbol: f.symbol, tfId, symbolChanged: false, tfChanged: false });
    setArReview(null);
    setArExtraReq(null);
    setArGammaPin(null);
    pendingTradeRef.current = f;
    setArGammaAt({ symbol: f.symbol, at: f.entryTime ?? f.t });
    if (f.strategy) {
      // drawn as the AR Strategy draws a trade once the symbol's run is in (see the effect below)
      setTradeFocus(null);
      pendingReviewRef.current = { f, since: Date.now() };
      setReviewTick((n) => n + 1);
      // only the AR Strategy can draw it: a chart without it (or with it hidden) gets it
      const strat = indicators.find((i) => i.type === 'arstrat');
      if (!strat) setIndicators((list) => (list.some((i) => i.type === 'arstrat') ? list : [...list, makeIndicator('arstrat', list)]));
      else if (strat.hidden || hiddenAll(strat.id)) {
        setRevealed((list) => (list.includes(strat.id) ? list : [...list, strat.id]));
        setIndicators((list) => list.map((i) => (i.type === 'arstrat' ? { ...i, hidden: false } : i)));
      }
    } else {
      pendingReviewRef.current = null;
      setTradeFocus(f);
    }
    if (f.symbol !== symbol) setSymbol(f.symbol);
    else setTradeJumpTick((n) => n + 1);
  };
  // back to now on every open chart: today's gamma levels return, the trade's lines and gamma go, latest candles in
  // view (on the current contract, when the trade's own has expired)
  goLiveRef.current = (broadcast = true) => {
    if (broadcast) chanRef.current?.postMessage({ live: true, symbol, tfId, symbolChanged: false, tfChanged: false });
    setArGammaAt(null);
    pendingTradeRef.current = null;
    pendingReviewRef.current = null;
    clearPulse();
    focusTimeRef.current = null;
    setTradeFocus(null);
    setArReview(null);
    setArExtraReq(null);
    setArGammaPin(null);
    if (endedAt != null) setSymbol(currentContract(symbol));
    chartRef.current?.timeScale().scrollToRealTime();
    chartRef.current?.priceScale('right').applyOptions({ autoScale: true });
    setAutoScale(true);
  };
  const [tradeJumpTick, setTradeJumpTick] = useState(0);
  // the trade named in the URL: shown once the chart is ready, then the param leaves the address bar (a refresh
  // returns to the plain chart on the same symbol)
  useEffect(() => {
    const f = urlTradeRef.current;
    if (!ready || !f) return;
    urlTradeRef.current = null;
    showTradeRef.current(f);
    const url = new URL(window.location.href);
    url.searchParams.delete('trade');
    url.searchParams.delete('tf');
    url.searchParams.set('symbol', f.symbol);
    window.history.replaceState(null, '', url);
  }, [ready]);
  const tradeBarsReady = raw.key.startsWith(`${symbol}|${tf.source}|`) && bars.length > 0;
  useEffect(() => {
    const f = pendingTradeRef.current;
    if (!f || f.symbol !== symbol || !tradeBarsReady) return;
    pendingTradeRef.current = null;
    const at = f.entryTime ?? f.t;
    focusTimeRef.current = { t: at, until: Date.now() + 20000 };
    pendingViewRef.current = null;
    // after the chart has set this symbol's data (that effect scrolls to the latest candles)
    const id = window.setTimeout(() => goToTimeRef.current(at, f.symbol), 50);
    return () => window.clearTimeout(id);
  }, [symbol, tradeBarsReady, tradeJumpTick, raw.key]);
  // A trade opened "as the strategy draws it" (the AR Strategy page's replays): find it in the chart's own run, or in a run
  // of the variant's settings; the footprints may still be loading, so keep looking for a few seconds, then fall back
  // to the paper-trade review.
  useEffect(() => {
    const pending = pendingReviewRef.current;
    if (!pending || pending.f.symbol !== symbol || !tradeBarsReady) return;
    const { f } = pending;
    const entryTime = f.entryTime ?? f.t;
    const dir = f.dir ?? 'long';
    const cfg = f.strategy?.cfg;
    const match = (t: ArTrade) => t.dir === dir && bars[t.entryIndex]?.time === entryTime;
    const found = !arStratCfg ? null : cfg ? arState?.runStrat?.(cfg)?.trades.find(match) : arState?.strat?.trades.find(match);
    if (found) {
      pendingReviewRef.current = null;
      setArReview({ symbol, tfId, entryTime, dir });
      setArExtraReq(cfg ? { symbol, tfId, entryTime, dir, cfg } : null);
      if (!compact) showArPanel(true);
      setArGammaPin(tradeGamma(found));
      return;
    }
    if (arStratCfg && Date.now() - pending.since < 12000) {
      const id = window.setTimeout(() => setReviewTick((n) => n + 1), 700);
      return () => window.clearTimeout(id);
    }
    pendingReviewRef.current = null;
    setTradeFocus(f);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tradeGamma / showArPanel are plain closures
  }, [symbol, tfId, tradeBarsReady, arState, arStratCfg, reviewTick]);
  // the gamma levels known at the trade's entry: the last snapshot read at or before it
  useEffect(() => {
    if (!tradeFocus) return;
    const ctl = new AbortController();
    const at = tradeFocus.entryTime ?? tradeFocus.t;
    const pick = (snaps: GammaSnap[]) => {
      if (ctl.signal.aborted) return;
      let best: GammaSnap | null = null;
      // an AR trade names the snapshot it was taken with; otherwise the last one read at or before the entry
      if (tradeFocus.gammaAsOf != null) best = snaps.find((g) => g.asOf === tradeFocus.gammaAsOf) ?? null;
      if (!best) for (const g of snaps) if (g.asOf <= at && (!best || g.asOf > best.asOf)) best = g;
      if (!best) {
        setArGammaPin(null);
        return;
      }
      const scope = arStratCfg?.arStrat?.gammaScope ?? AR_STRATEGY_DEFAULTS.gammaScope;
      const freshMin = arStratCfg?.arStrat?.gammaFresh ?? AR_STRATEGY_DEFAULTS.gammaFresh;
      const fresh = tradeFocus.gammaAsOf === best.asOf && tradeFocus.gammaFresh != null ? tradeFocus.gammaFresh : at - best.asOf <= freshMin * 60;
      setArGammaPin({ symbol: tradeFocus.symbol, asOf: best.asOf, scope: tradeFocus.gammaScope ?? scope, fresh, close: at, snap: best });
    };
    if (arGamma.symbol === tradeFocus.symbol && arGamma.snaps.length) pick(arGamma.snaps);
    else
      fetch(`/api/chart/gex/history?symbol=${encodeURIComponent(tradeFocus.symbol)}${isDeltaSymbol(tradeFocus.symbol) ? `&at=${at}` : ''}`, { signal: ctl.signal })
        .then((r) => r.json() as Promise<{ snaps?: GammaSnap[] }>)
        .then((res) => pick(res.snaps ?? []))
        .catch(() => {
          if (!ctl.signal.aborted) setArGammaPin(null);
        });
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per picked trade
  }, [tradeFocus]);
  // its entry and exit as price lines
  const tradeLinesRef = useRef<{ series: ISeriesApi<SeriesType, Time>; lines: IPriceLine[] } | null>(null);
  useEffect(() => {
    const old = tradeLinesRef.current;
    if (old) {
      try {
        for (const l of old.lines) old.series.removePriceLine(l);
      } catch {
        /* series already removed */
      }
      tradeLinesRef.current = null;
    }
    const main = mainRef.current;
    if (!main || !tradeFocus || tradeFocus.symbol !== symbol) return;
    const lines: IPriceLine[] = tradeLevelLines(main.series, tradeFocus.level);
    const side = tradeFocus.dir === 'short' ? 'Short' : 'Long';
    if (tradeFocus.entry != null)
      lines.push(main.series.createPriceLine({ price: tradeFocus.entry, color: '#2962ff', lineWidth: 2 as LineWidth, lineStyle: LineStyle.Solid, axisLabelVisible: true, title: tradeFocus.booked && tradeFocus.entryTime == null ? 'Order' : `${side} entry` }));
    if (tradeFocus.exit != null)
      lines.push(
        main.series.createPriceLine({
          price: tradeFocus.exit,
          color: (tradeFocus.pnl ?? 0) >= 0 ? UP : DOWN,
          lineWidth: 2 as LineWidth,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: 'Exit',
        }),
      );
    if (tradeFocus.stop != null)
      lines.push(main.series.createPriceLine({ price: tradeFocus.stop, color: '#ff9800', lineWidth: 1 as LineWidth, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: 'Stop' }));
    const stopNow = tradeFocus.booked?.stopNow;
    if (stopNow != null && tradeFocus.stop != null && Math.abs(stopNow - tradeFocus.stop) > 1e-9)
      lines.push(main.series.createPriceLine({ price: stopNow, color: '#ff9800', lineWidth: 1 as LineWidth, lineStyle: LineStyle.Dotted, axisLabelVisible: false }));
    if (tradeFocus.target != null)
      lines.push(main.series.createPriceLine({ price: tradeFocus.target, color: UP, lineWidth: 1 as LineWidth, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: 'Target' }));
    tradeLinesRef.current = { series: main.series, lines };
  }, [tradeFocus, symbol, chartType, fp.on, bars.length > 0]);
  // A reviewed strategy trade (no paper-trade review) gets its target and exit on the price axis too.
  const reviewLinesRef = useRef<{ series: ISeriesApi<SeriesType, Time>; lines: IPriceLine[] } | null>(null);
  useEffect(() => {
    const old = reviewLinesRef.current;
    if (old) {
      try {
        for (const l of old.lines) old.series.removePriceLine(l);
      } catch {
        /* series already removed */
      }
      reviewLinesRef.current = null;
    }
    const main = mainRef.current;
    const t = selectedArTrade;
    if (!main || !t || tradeFocus) return;
    const lines: IPriceLine[] = tradeLevelLines(main.series, tradeLevel(t));
    if (Number.isFinite(t.target))
      lines.push(main.series.createPriceLine({ price: t.target, color: UP, lineWidth: 1 as LineWidth, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: 'Target' }));
    if (t.exit != null && t.exitIndex != null) {
      const gain = grossPoints(t, t.exit);
      lines.push(main.series.createPriceLine({ price: t.exit, color: gain >= 0 ? UP : DOWN, lineWidth: 2 as LineWidth, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: 'Exit' }));
    }
    reviewLinesRef.current = { series: main.series, lines };
  }, [selectedArTrade, tradeFocus, symbol, chartType, fp.on, bars.length > 0]);
  // ...and when it happened, on the candles: confirmation, fill, each stop move, exit (as on /ar-auto's chart)
  const tradeMarksRef = useRef<{ series: ISeriesApi<SeriesType, Time>; api: ISeriesMarkersPluginApi<Time> } | null>(null);
  useEffect(() => {
    const main = mainRef.current;
    const old = tradeMarksRef.current;
    if (old && (!main || old.series !== main.series)) {
      try {
        old.api.detach();
      } catch {
        /* series already removed */
      }
      tradeMarksRef.current = null;
    }
    const f = tradeFocus && tradeFocus.symbol === symbol ? tradeFocus : null;
    if (!main || (!f && !tradeMarksRef.current)) return;
    const ms: SeriesMarker<Time>[] = [];
    if (f && bars.length) {
      const long = f.dir !== 'short';
      const first = bars[0]!.time as number;
      const last = (bars[bars.length - 1]!.time as number) + tf.secs;
      // the candle holding moment t, in the chart's display time
      const at = (t: number | null | undefined) =>
        t == null || t < first || t >= last ? null : (wall[lastBarAtOrBefore(bars, t)] as Time | undefined) ?? null;
      const ct = f.booked ? at(f.booked.confirmTime) : null;
      if (ct) ms.push({ time: ct, position: long ? 'belowBar' : 'aboveBar', shape: 'circle', color: '#9c27b0', text: 'Confirmed' });
      for (const m of f.booked?.stopMoves ?? []) {
        const t = at(m.time);
        if (t) ms.push({ time: t, position: long ? 'belowBar' : 'aboveBar', shape: 'square', color: '#ff9800', text: m.why === 'breakeven' ? 'BE' : 'trail', size: 0.6 });
      }
      ms.sort((a, b) => Number(a.time) - Number(b.time));
    }
    // the fill → exit box (the confirmation and stop moves stay markers)
    let mark: TradeFocusMark | null = null;
    if (f && bars.length && f.entry != null && f.entryTime != null && f.entryTime >= (bars[0]!.time as number)) {
      const long = f.dir !== 'short';
      const fix = (n: number) => n.toFixed(decimals);
      const clock = (t: number) => new Date(wallClock(t, displayTz) * 1000).toISOString().slice(11, 16);
      const open = f.exit == null || f.exitTime == null;
      const lastClose = bars[bars.length - 1]!.close;
      const exitPrice = open ? lastClose : f.exit!;
      const r = f.booked?.r;
      const outcome = f.booked?.outcome;
      mark = {
        long,
        fillIndex: lastBarAtOrBefore(bars, f.entryTime),
        exitIndex: open ? bars.length - 1 : lastBarAtOrBefore(bars, f.exitTime!),
        fillPrice: f.entry,
        exitPrice,
        open,
        stop: f.stop ?? null,
        target: f.target ?? null,
        ...(f.fvg && f.fvg.time >= (bars[0]!.time as number)
          ? { fvg: { c1Index: lastBarAtOrBefore(bars, f.fvg.time), bullish: f.fvg.bullish, top: f.fvg.top, bottom: f.fvg.bottom, ce: f.fvg.ce, pocketLo: f.fvg.pocket.lo, pocketHi: f.fvg.pocket.hi } }
          : {}),
        fillText: `${long ? '▲ Bought' : '▼ Sold'} ${fix(f.entry)} · ${clock(f.entryTime)}`,
        exitText: open
          ? `Open · now ${fix(exitPrice)}`
          : `${outcome ? outcome[0]!.toUpperCase() + outcome.slice(1) : 'Exit'} ${fix(exitPrice)} · ${clock(f.exitTime!)}${r != null ? ` · ${r >= 0 ? '+' : '−'}${Math.abs(r).toFixed(2)}R` : ''}`,
      };
    }
    tradePrimRef.current?.setMark(mark);
    if (!tradeMarksRef.current) tradeMarksRef.current = { series: main.series, api: createSeriesMarkers(main.series, []) };
    tradeMarksRef.current.api.setMarkers(ms);
  }, [tradeFocus, symbol, chartType, fp.on, bars, wall, tf.secs, decimals, displayTz]);
  const stratInd = indicators.find((i) => i.type === 'arstrat') ?? null;
  const lotSize = meta?.lotSize;
  const tickSize = meta?.tickSize;
  const testerContract = useMemo(() => (lotSize ? { lotSize, tickSize } : undefined), [lotSize, tickSize]);
  useEffect(() => {
    arPrimRef.current?.setState(
      arState
        ? {
            sessions: arState.sessions,
            avr: arState.avr,
            fib: arState.fib,
            decoder: arState.decoder,
            decoders: arState.decoders,
            lastIndex: bars.length - 1,
            swings: arState.swings,
            // the variant's trade replaces the chart's own at the same entry, so the two never overlap
            trades: arExtra
              ? [...(arState.strat?.trades ?? []).filter((t) => !(t.dir === arExtra.dir && t.entryIndex === arExtra.entryIndex)), arExtra]
              : arState.strat?.trades ?? [],
            skips: arState.strat?.skips ?? [],
            stacks: arState.stack?.zones ?? [],
            stackUsed: arState.stack?.showUsed ?? false,
            focusTrade: focusedArTrade,
            decimals,
          }
        : null,
    );
  }, [arState, arExtra, focusedArTrade, bars.length, decimals, chartType, fp.on]);

  // News badges → primitive.
  useEffect(() => {
    newsPrimRef.current?.setState([...newsByBar.keys()], newsPinned ?? newsHover);
  }, [newsByBar, newsPinned, newsHover, chartType, fp.on]);

  // Absorption setups → badges on the candles (hidden while the panel's "Mark on chart" is off).
  const deltaMark = useCallback(
    (d: PlacedDivergence): DeltaMark => ({
      startIndex: d.startChartIndex,
      index: d.chartIndex,
      // the 15-minute candle's own extremes, so the badge sits at the wick tip even on a 5m or 1m chart
      high: d.high,
      low: d.low,
      kind: d.kind,
      confirmed: d.status === 'confirmed',
      confirmIndex: d.confirmChartIndex,
      // buyers trapped → the signal candle's low is what gets broken; sellers trapped → its high
      level: d.status === 'confirmed' ? (d.kind === 'buyers' ? d.low : d.high) : null,
    }),
    [bars],
  );
  useEffect(() => {
    deltaPrimRef.current?.setState(
      deltaMarks && !hiddenAll('delta-div') ? divergences.map(deltaMark) : [],
      // the footprint's Delta / Volume sit in a strip at the bottom now, not under each candle; badges stay above it
      false,
      fp.on && fp.showDelta ? 2 * STRIP_ROW : 0,
    );
  }, [
    divergences,
    deltaMarks,
    hideDivs,
    revealed,
    deltaMark,
    bars,
    chartType,
    fp.on,
    fp.showDelta,
  ]);
  // Fair value gaps → zones on the price pane (hidden while the panel's "Mark on chart" is off or it is closed).
  useEffect(() => {
    const marks: FvgMark[] =
      fvgActive && fvgMarks && !hiddenAll('fvg')
        ? fvgShown.map((g) => ({
            i1: g.index - 2,
            i2: g.index,
            endIndex: g.invalidIndex,
            top: g.top,
            bottom: g.bottom,
            bullish: g.bullish,
            tested: g.status !== 'open',
            volume: g.volume,
            against: g.against,
            focus: g.index === fvgPick,
          }))
        : [];
    fvgPrimRef.current?.setState(marks);
  }, [fvgShown, fvgActive, fvgMarks, hideDivs, revealed, bars, chartType, fvgPick]);
  useEffect(() => setFvgPick(null), [symbol, tfId]);
  // Big Trades: load the captured tape for this symbol (every 5 s while on, unless replaying).
  useEffect(() => {
    if (!btUi.on || !symbol) {
      setBtTape({ trades: [], coverage: null, days: [] });
      return;
    }
    let dead = false;
    const pull = async () => {
      try {
        // one request per day: past days come from the cache, only the list of days and today's are fetched again
        const { parts } = await loadTickDays<{ trades?: TapeTrade[]; coverage?: number | null }>(symbol, 'trades');
        if (dead) return;
        const withTrades = parts.filter((p) => p.body.trades?.length);
        const trades = withTrades.flatMap((p) => p.body.trades ?? []).slice(-60_000);
        const covs = withTrades.map((p) => p.body.coverage).filter((c): c is number => c != null);
        const coverage = covs.length ? covs.reduce((a, b) => a + b, 0) / covs.length : null;
        const days = withTrades.map((p) => p.day);
        // nothing new on the tape: keep the same object so the bubbles are not rebuilt every 5 s
        setBtTape((cur) =>
          cur.trades.length === trades.length &&
          JSON.stringify(cur.trades[cur.trades.length - 1]) === JSON.stringify(trades[trades.length - 1]) &&
          cur.coverage === coverage &&
          cur.days.join() === days.join()
            ? cur
            : { trades, coverage, days },
        );
      } catch {
        /* the tape is optional; the chart works without it */
      }
    };
    void pull();
    const id = replayEnd == null ? window.setInterval(pull, 5000) : 0;
    return () => {
      dead = true;
      if (id) window.clearInterval(id);
    };
  }, [btUi.on, symbol, replayEnd]);
  // No recorded tape (NQ and other CME futures have no tick feed): estimate from 1-minute volume spikes instead.
  const btEstimated = btUi.on && !btTape.trades.length;
  const btBubbles = useMemo(() => {
    if (!btUi.on) return [];
    const upTo = replayEnd == null ? Infinity : replayEnd * 1000;
    if (btEstimated)
      return estimateFromBars(subBars, btUi.spikeX).filter((b) => b.t + 60_000 <= upTo);
    return aggregateTrades(
      btTape.trades.filter((t) => t.t < upTo),
      btUi,
    );
  }, [btUi, btTape, replayEnd, btEstimated, subBars]);
  useEffect(() => {
    btPrimRef.current?.setState(
      btBubbles,
      bars.map((b) => b.time),
      tf.secs,
    );
  }, [btBubbles, bars, tf.secs, chartType]);
  // POC scanner pick → its zone on the price pane; the first time its bars are in, centre on it and pulse.
  // It ignores "hide all indicators": the pick is an explicit request and has no legend row to reveal it from.
  useEffect(() => {
    const p = pocPick;
    const shown =
      p &&
      pocOpen &&
      // the indicator's eye hides the scanner pick's zone too
      (!pocOn || pocMarks) &&
      bars.length > 0 &&
      meta?.symbol?.toUpperCase() === p.symbol.toUpperCase() &&
      p.pocFrom != null &&
      p.pocZoneLo != null &&
      p.pocZoneHi != null &&
      p.pocPrice != null;
    if (!shown) {
      pocPrimRef.current?.setState(null);
      pocPrimRef.current?.setTrade(null);
      return;
    }
    // the tracked trade: fill and exit on the candles that contain them (the last one starting at or before)
    const upTo = (t: number) => {
      let i = -1;
      for (let k = 0; k < bars.length && bars[k]!.time <= t; k += 1) i = k;
      return i < 0 ? null : i;
    };
    const clockOf = (t: number) =>
      new Date(t * 1000).toLocaleString('en-GB', {
        timeZone,
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
    const tr = pocTrade;
    const fillIndex = tr ? upTo(tr.fillTime) : null;
    const tradeMark =
      tr && fillIndex != null
        ? {
            long: tr.long,
            outcome: tr.outcome,
            fillIndex,
            fillPrice: tr.fillPrice,
            exitIndex: tr.exitTime == null ? bars.length - 1 : (upTo(tr.exitTime) ?? fillIndex),
            exitPrice: tr.exitPrice,
            stop: tr.stop,
            target: tr.target,
            r: tr.r,
            fillAt: clockOf(tr.fillTime),
            exitAt: tr.exitTime == null ? null : clockOf(tr.exitTime),
          }
        : null;
    pocPrimRef.current?.setTrade(tradeMark);
    const at = (t: number | null | undefined) => {
      if (t == null) return null;
      const i = bars.findIndex((b) => b.time >= t);
      return i < 0 ? null : i;
    };
    const fromIndex = at(p.pocFrom);
    if (fromIndex == null) {
      pocPrimRef.current?.setState(null);
      return;
    }
    const long = p.pocStage?.startsWith('Long')
      ? true
      : p.pocStage?.startsWith('Short')
        ? false
        : null;
    const departIndex = at(p.pocDepartAt);
    const touchIndex = at(p.pocTouchAt);
    const extremeIndex = at(p.pocExtremeAt);
    pocPrimRef.current?.setState({
      fromIndex,
      departIndex,
      touchIndex,
      lastIndex: bars.length - 1,
      zoneLo: p.pocZoneLo!,
      zoneHi: p.pocZoneHi!,
      poc: p.pocPrice!,
      entry: p.pocEntry ?? null,
      stop: p.pocStop ?? null,
      extremeIndex,
      extreme: p.pocExtreme ?? null,
      sessionsAgo: p.pocSessionsAgo ?? null,
      long,
    });
    // Older candles can arrive a few seconds after the stock loads (prepended, so every bar index shifts): soon
    // after the click, centre again on them; later, a user who has scrolled away is left alone.
    const firstTime = bars[0]?.time ?? 0;
    const shifted =
      pocJumpedFirst.current !== firstTime && Date.now() - pocOpenedAt.current < 20_000;
    if (pocJumped.current === p && !shifted) return;
    const ts = chartRef.current?.timeScale();
    const range = ts?.getVisibleLogicalRange();
    if (!ts || !range) return;
    pocJumped.current = p;
    pocJumpedFirst.current = firstTime;
    const last = bars.length - 1;
    if (tradeMark) {
      // a tracked trade: the trade itself, with some candles before the fill and after the exit
      showRange(
        ts,
        tradeMark.fillIndex - 30,
        Math.min(last + 6, Math.max(tradeMark.exitIndex, tradeMark.fillIndex) + 60),
      );
    } else {
      // show the whole story: the profile's session through the last bar, with a little room on the right
      const span = Math.max(range.to - range.from, last - fromIndex + 10);
      showRange(ts, last + 6 - span, last + 6);
    }
    pocPrimRef.current?.pulse();
  }, [pocPick, pocTrade, pocOpen, pocOn, pocMarks, bars, meta, chartType, timeZone]);
  // POC retest indicator: the same detection as the scanner, run on this chart's regular-hours bars. A POC built
  // from candles longer than 15 minutes is too coarse, so it draws nothing there (the legend says so).
  const pocLevels = useMemo(() => {
    if (!pocOn || !pocFits || bars.length < 2) return [];
    const regular = regularHours ? bars.filter((b) => regularHours(b.time)) : bars;
    // the session profile's own 1-minute bars, so the POC here is the one the SVP draws
    const fine =
      profileFine && regularHours ? profileFine.filter((b) => regularHours(b.time)) : profileFine;
    return pocCandidates(regular, zoneClock(timeZone), null, pocCfg, fine);
  }, [pocOn, pocFits, bars, regularHours, timeZone, pocCfg, profileFine]);
  useEffect(() => {
    const prim = pocIndPrimRef.current;
    if (!prim) return;
    if (!pocOn || !pocMarks || hiddenAll('poc') || !pocLevels.length) {
      prim.setMarks([]);
      return;
    }
    const index = new Map(bars.map((b, i) => [b.time, i]));
    const at = (t: number | null) => (t == null ? null : (index.get(t) ?? null));
    // the scanner's pick of this symbol is drawn by its own layer: leave that zone to it
    const pickFrom =
      pocOpen && pocPick && meta?.symbol?.toUpperCase() === pocPick.symbol.toUpperCase()
        ? pocPick.pocFrom
        : null;
    const best = bestSetup(pocLevels);
    const marks = pocLevels.flatMap((p) => {
      const live = liveRank(p.stage) != null;
      if (!live && !(pocView.showTested && p.touchTime != null)) return [];
      if (p.fromTime === pickFrom) return [];
      const fromIndex = at(p.fromTime);
      if (fromIndex == null) return [];
      const long = p.stage.startsWith('Long')
        ? true
        : p.stage.startsWith('Short')
          ? false
          : p.entry == null
            ? null
            : p.entry > (p.stop ?? p.entry);
      return [
        {
          fromIndex,
          departIndex: at(p.departTime),
          touchIndex: at(p.touchTime),
          lastIndex: bars.length - 1,
          zoneLo: p.zoneLo,
          zoneHi: p.zoneHi,
          poc: p.poc,
          entry: p.entry,
          stop: p.stop,
          extremeIndex: at(p.extremeTime),
          extreme: p.extreme,
          sessionsAgo: p.sessionsAgo,
          long,
          // with a scanner pick on the chart, that pick is the one full setup: the rest stay quiet levels
          primary: p === best && pickFrom == null,
          stage: live ? (p.stage.split(' · ')[1] ?? p.stage) : p.stage.toLowerCase(),
          // a used-up POC only runs to where price came back to it
          endIndex: live ? null : at(p.touchTime),
        },
      ];
    });
    prim.setMarks(marks);
  }, [
    pocLevels,
    pocOn,
    pocMarks,
    pocView,
    hideDivs,
    revealed,
    bars,
    chartType,
    pocOpen,
    pocPick,
    meta,
  ]);
  useEffect(() => setDeltaPick(null), [symbol, tfId]);
  useEffect(() => setDeltaTip(null), [symbol, tfId]);
  useEffect(() => setCvdPick(null), [symbol, tfId]);

  // Price/CVD divergences → a layer in each CVD pane (CVD values) and on the price pane (prices).
  useEffect(() => {
    const onPrice: CvdDivMark[] = [];
    for (const c of computed) {
      if (c.cfg.type !== 'cvd') continue;
      const list =
        c.cfg.hidden || (hideDivs && !revealed.includes(c.cfg.id))
          ? []
          : (cvdDivs.get(c.cfg.id) ?? []).filter((x) => cvdShowFailed || x.div.status !== 'failed');
      const mark = (
        x: { div: CvdDivergence; near: boolean },
        i1: number,
        i2: number,
        v1: number,
        v2: number,
      ): CvdDivMark => ({
        i1,
        i2,
        v1,
        v2,
        bullish: x.div.bullish,
        hidden: x.div.hidden,
        status: x.div.status,
        confirmIndex: x.div.confirmIndex,
        level: x.div.level,
        near: x.near,
        focus: x.div.i2 === cvdPick,
      });
      cvdDivSubRef.current
        .get(c.cfg.id)
        ?.setState(list.map((x) => mark(x, x.div.ci1, x.div.ci2, x.div.c1, x.div.c2)));
      onPrice.push(...list.map((x) => mark(x, x.div.i1, x.div.i2, x.div.p1, x.div.p2)));
    }
    cvdDivMainRef.current?.setState(onPrice);
  }, [cvdDivs, computed, chartType, structKey, cvdShowFailed, cvdPick, hideDivs, revealed]);

  // Drawings → primitive.
  useEffect(() => {
    // Anchored volume profile indicators are drawn as `avprofile` drawings (id `avp:<indicator id>`) fed only to the primitive.
    const last = bars[bars.length - 1];
    const sessionStart = (() => {
      if (!bars.length) return 0;
      if (!tf.intraday) return Math.max(0, bars.length - 20);
      const br = sessionBreaks(
        bars.map((b) => b.time),
        tf.secs,
      );
      return br[br.length - 1] ?? 0;
    })();
    const anchored: Drawing[] =
      last == null
        ? []
        : indicators
            .filter((i) => i.type === 'avp' && !i.hidden)
            .map((i) => ({
              id: `avp:${i.id}`,
              kind: 'avprofile' as const,
              pts: [{ t: i.anchors?.[symbol] ?? bars[sessionStart]!.time, p: last.close }],
              color: i.color,
              width: 2,
              rows: i.length,
              vp: avpOf(i),
            }));
    const all = [...drawings, ...anchored, ...(measure ? [measure] : [])];
    const next = {
      drawings: all,
      draft,
      selectedId,
      hidden: hideAll,
      axis,
      decimals,
      bars,
      fine: profileFine,
      secs: tf.secs,
    };
    primRef.current?.setState(next);
    for (const { prim } of subPrimsRef.current.values()) prim.setState(next);
  }, [
    drawings,
    measure,
    draft,
    selectedId,
    hideAll,
    axis,
    decimals,
    bars,
    profileFine,
    tf.secs,
    tf.intraday,
    structKey,
    indicators,
    symbol,
  ]);

  // ── pointer interaction with drawings ─────────────────────────────────
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    let drag: Drag | null = null;
    let draftRef: Drawing | null = null;

    const local = (e: MouseEvent) => {
      const rect = wrap.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };
    /** A pane's plot area in wrap coordinates: `key` is null for the price pane, else the indicator's id. */
    type Loc = { key: string | null; top: number; w: number; h: number };
    const seriesFor = (key: string | null) =>
      key == null ? mainRef.current?.series : subPrimsRef.current.get(key)?.series;
    const primFor = (key: string | null) =>
      key == null ? primRef.current : subPrimsRef.current.get(key)?.prim;
    const paneLoc = (key: string | null): Loc | null => {
      const chart = chartRef.current;
      const series = seriesFor(key);
      if (!chart || !series) return null;
      // A series whose pane was just removed (indicator toggled off, symbol switch) still sits in
      // subPrimsRef for a moment; its pane index then points past chart.panes() and paneSize() asserts.
      let index: number;
      try {
        index = series.getPane().paneIndex();
      } catch {
        return null;
      }
      const pane = chart.panes()[index];
      if (!pane) return null;
      const el = pane.getHTMLElement();
      let size: { width: number; height: number };
      try {
        size = chart.paneSize(index);
      } catch {
        return null;
      }
      const top = el ? el.getBoundingClientRect().top - wrap.getBoundingClientRect().top : 0;
      return { key, top, w: size.width, h: size.height };
    };
    const locate = (x: number, y: number): Loc | null => {
      for (const key of [null, ...subPrimsRef.current.keys()]) {
        const loc = paneLoc(key);
        if (loc && x >= 0 && x <= loc.w && y >= loc.top && y <= loc.top + loc.h) return loc;
      }
      return null;
    };
    const toPt = (x: number, y: number, snap: boolean, loc: Loc): Pt | null => {
      const chart = chartRef.current;
      const series = seriesFor(loc.key);
      if (!chart || !series) return null;
      const yl = y - loc.top;
      const logical = chart.timeScale().coordinateToLogical(x);
      const raw = series.coordinateToPrice(yl);
      if (logical == null || raw == null) return null;
      let price: number = raw;
      let t = axisRef.current.toTime(logical);
      if (snap && latest.current.magnet) {
        const idx = Math.max(0, Math.min(latest.current.bars.length - 1, Math.round(logical)));
        const b = latest.current.bars[idx];
        if (b) {
          if (loc.key != null) {
            // An indicator pane has no candle prices to snap to, only the candle's time.
            t = b.time;
          } else {
            let best: { dy: number; p: number } = { dy: Infinity, p: price };
            for (const v of [b.open, b.high, b.low, b.close]) {
              const vy = series.priceToCoordinate(v);
              if (vy != null && Math.abs(vy - yl) < best.dy) best = { dy: Math.abs(vy - yl), p: v };
            }
            if (best.dy < 30) {
              price = best.p;
              t = b.time;
            }
          }
        }
      }
      return { t, p: price };
    };
    /** A freehand stroke grows by one point per move; every other drawing just moves its second anchor. */
    const nextPts = (d: Drawing, pt: Pt): Pt[] => {
      if (!FREEHAND.has(d.kind)) return [d.pts[0]!, pt];
      const last = d.pts[d.pts.length - 1]!;
      return last.t === pt.t && last.p === pt.p ? d.pts : [...d.pts, pt];
    };
    const finishDraft = () => {
      const d = draftRef;
      draftRef = null;
      setDraft(null);
      if (!d) return;
      if (d.kind === 'measure') {
        setMeasure(d);
      } else if (d.kind === 'avprofile') {
        // The anchored profile is an indicator (legend, settings, hide, remove); the tool just sets its anchor.
        const at = d.pts[0]!.t;
        const sym = symbolRef.current;
        setIndicators((list) => [
          ...list,
          { ...makeIndicator('avp', list), anchors: { [sym]: at } },
        ]);
        setSelectedId(null);
      } else {
        setDrawings([...latest.current.drawings, d]);
        setSelectedId(d.id);
      }
      if (!latest.current.keep) setTool('cursor');
    };
    const cancelDraft = () => {
      draftRef = null;
      setDraft(null);
      drag = null;
    };
    cancelDraftRef.current = cancelDraft;

    const onDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      if ((e.target as HTMLElement).closest('[data-tv-ui]')) return;
      if (textCommitRef.current) {
        // mousedown below is preventDefault-ed, so the open text editor never blurs: place it now.
        const commit = textCommitRef.current;
        textCommitRef.current = null;
        if (textValueRef.current.trim()) commit(textValueRef.current);
        setTextEdit(null);
        if (latest.current.tool === 'text') return;
      }
      const { x, y } = local(e);
      const here = locate(x, y);
      if (!here) return;
      const L = latest.current;

      if (replayPickRef.current) {
        e.stopImmediatePropagation();
        e.preventDefault();
        const logical = chartRef.current?.timeScale().coordinateToLogical(x);
        if (logical != null) {
          const last = fullTimesRef.current.length - 1;
          startReplayAt(Math.max(0, Math.min(last, Math.round(logical))));
        }
        return;
      }

      if (L.tool === 'cursor' && here.key == null) {
        const dBar = deltaPrimRef.current?.findBar(x, y) ?? null;
        if (dBar != null) {
          e.stopImmediatePropagation();
          e.preventDefault();
          setDeltaTip((cur) => (cur === dBar ? null : dBar));
          // with the list open, point at the badge's row too
          if (L.deltaOpen) setDeltaPick(dBar);
          return;
        }
        setDeltaTip(null);
        // a click on a fair value gap or a CVD divergence line picks its row (the click still goes on to the chart)
        if (L.fvgOpen) {
          const g = fvgPrimRef.current?.findAt(x, y) ?? null;
          if (g != null) {
            setFvgPick(g);
            fvgPrimRef.current?.pulse(g);
          }
        }
        if (L.cvdOpen) {
          // each pane's primitive hit-tests in its own coordinates (the price pane sits at the top of the wrap)
          const c =
            here.key == null
              ? (cvdDivMainRef.current?.findAt(x, y) ?? null)
              : (cvdDivSubRef.current.get(here.key)?.findAt(x, y - here.top) ?? null);
          if (c != null) {
            setCvdPick(c);
            cvdDivMainRef.current?.pulse(c);
            for (const prim of cvdDivSubRef.current.values()) prim.pulse(c);
          }
        }
        const bar = newsPrimRef.current?.findBar(x, y) ?? null;
        if (bar != null) {
          e.stopImmediatePropagation();
          e.preventDefault();
          setNewsExpanded(false);
          setNewsPinned((cur) => (cur === bar ? null : bar));
          return;
        }
        setNewsPinned(null);
      }

      if (L.tool !== 'cursor') {
        e.stopImmediatePropagation();
        e.preventDefault();
        const kind = L.tool as DrawingKind;
        // A second click stays in the pane the drawing started in, wherever the cursor has wandered.
        const loc = (draftRef ? paneLoc(draftRef.pane ?? null) : null) ?? here;
        if (!draftRef && loc.key != null && PRICE_ONLY.has(kind)) return;
        const pt = toPt(x, y, true, loc);
        if (!pt) return;
        setMeasure(null);
        if (draftRef) {
          // second click of a click-click drawing
          draftRef = { ...draftRef, pts: [draftRef.pts[0]!, pt] };
          finishDraft();
          drag = null;
          return;
        }
        const need = POINTS_NEEDED[kind];
        let pts: Pt[] = need === 1 ? [pt] : [pt, pt];
        if (isPosition(kind)) {
          // One click drops the whole tool: ~1/5 of the screen wide, stop 55px away and a 2R target.
          const chart = chartRef.current;
          const main = mainRef.current?.series;
          const range = chart?.timeScale().getVisibleLogicalRange();
          const above = main?.coordinateToPrice(y - loc.top - 55);
          const spanBars = range ? Math.max(8, (range.to - range.from) * 0.2) : 20;
          if (above == null) return;
          const riskDist = Math.abs(above - pt.p);
          const widthSecs = axisRef.current.toTime(axisRef.current.toLogical(pt.t) + spanBars) - pt.t;
          pts = positionPts(kind, pt, widthSecs, riskDist, riskDist * 2);
        }
        const d: Drawing = {
          id: kind === 'measure' ? 'm_live' : newId(),
          kind,
          pts,
          color: DEFAULT_COLOR[kind],
          width: DEFAULT_WIDTH[kind] ?? 2,
          text: kind === 'text' ? 'Text' : undefined,
          rows: kind === 'vprofile' || kind === 'avprofile' ? DEFAULT_ROWS : undefined,
          pane: loc.key ?? undefined,
        };
        if (kind === 'text') {
          textCommitRef.current = (value) => {
            d.text = value.trim() || 'Text';
            draftRef = d;
            finishDraft();
          };
          textValueRef.current = '';
          setTextEdit({ x, y, value: '' });
          return;
        }
        draftRef = d;
        setDraft(d);
        if (need === 1) {
          finishDraft();
          return;
        }
        drag = { mode: 'create', startX: x, startY: y, moved: false };
        return;
      }

      setMeasure(null);
      const hit = primFor(here.key)?.findHit(x, y - here.top) ?? null;
      if (!hit) {
        setSelectedId(null);
        return;
      }
      if (hit.drawingId.startsWith('avp:') && hit.handle === 'body') {
        // An anchored profile's box covers most of the pane: a click in it selects the profile but
        // still reaches the chart, so dragging there pans the candles.
        setSelectedId(hit.drawingId);
        return;
      }
      e.stopImmediatePropagation();
      e.preventDefault();
      setSelectedId(hit.drawingId);
      if (hit.drawingId.startsWith('avp:')) {
        // An anchored profile indicator: its left line moves the anchor.
        if (!L.lockAll)
          drag = { mode: 'handle', id: hit.drawingId, pane: here.key, handle: 0, moved: false };
        return;
      }
      const d = L.drawings.find((v) => v.id === hit.drawingId);
      if (!d || d.locked || L.lockAll) return;
      const chart = chartRef.current;
      const paneSeries = seriesFor(here.key);
      if (!chart || !paneSeries) return;
      if (hit.handle === 'body') {
        const logical = chart.timeScale().coordinateToLogical(x);
        const price = paneSeries.coordinateToPrice(y - here.top);
        if (logical == null || price == null) return;
        drag = {
          mode: 'move',
          id: d.id,
          pane: here.key,
          orig: d,
          startLogical: logical,
          startPrice: price,
          moved: false,
        };
      } else {
        drag = { mode: 'handle', id: d.id, pane: here.key, handle: hit.handle, moved: false };
      }
    };

    const onMove = (e: MouseEvent) => {
      const { x, y } = local(e);
      if (draftRef) {
        const dloc = paneLoc(draftRef.pane ?? null);
        const pt = dloc ? toPt(x, y, !FREEHAND.has(draftRef.kind), dloc) : null;
        if (pt) {
          draftRef = { ...draftRef, pts: nextPts(draftRef, pt) };
          setDraft(draftRef);
        }
        if (drag?.mode === 'create' && Math.hypot(x - drag.startX, y - drag.startY) > 6)
          drag.moved = true;
        return;
      }
      if (drag && (drag.mode === 'move' || drag.mode === 'handle')) {
        const chart = chartRef.current;
        const dloc = paneLoc(drag.pane);
        const paneSeries = seriesFor(drag.pane);
        if (!chart || !dloc || !paneSeries) return;
        drag.moved = true;
        if (drag.mode === 'move') {
          const logical = chart.timeScale().coordinateToLogical(x);
          const price = paneSeries.coordinateToPrice(y - dloc.top);
          if (logical == null || price == null) return;
          const dl = logical - drag.startLogical;
          const dp = price - drag.startPrice;
          const moved: Drawing = {
            ...drag.orig,
            pts: drag.orig.pts.map((pt) => ({
              t: axisRef.current.toTime(axisRef.current.toLogical(pt.t) + dl),
              p: pt.p + dp,
            })),
          };
          const id = drag.id;
          setDrawState((cur) => ({
            symbol: cur.symbol,
            list: cur.list.map((v) => (v.id === id ? moved : v)),
          }));
        } else {
          const pt = toPt(x, y, true, dloc);
          if (!pt) return;
          const { id, handle } = drag;
          if (id.startsWith('avp:')) {
            const sym = symbolRef.current;
            setIndicators((list) =>
              list.map((i) =>
                `avp:${i.id}` === id ? { ...i, anchors: { ...i.anchors, [sym]: pt.t } } : i,
              ),
            );
            return;
          }
          setDrawState((cur) => ({
            symbol: cur.symbol,
            list: cur.list.map((v) => {
              if (v.id !== id) return v;
              if (isPosition(v.kind)) return dragPositionHandle(v, handle, pt);
              // A volume profile's lines only move in time; its price anchors are irrelevant.
              const pts = v.pts.map((q, i) =>
                i === handle
                  ? v.kind === 'vprofile' || v.kind === 'avprofile'
                    ? { t: pt.t, p: q.p }
                    : pt
                  : q,
              );
              return { ...v, pts };
            }),
          }));
        }
        return;
      }
      if (latest.current.tool === 'cursor') {
        const here = locate(x, y);
        const bar = here?.key === null ? (newsPrimRef.current?.findBar(x, y) ?? null) : null;
        setNewsHover(bar);
        const hit =
          here && bar == null ? (primFor(here.key)?.findHit(x, y - here.top) ?? null) : null;
        const layers: [string | null, DrawingsPrimitive | null][] = [
          [null, primRef.current],
          ...[...subPrimsRef.current].map(([k, v]): [string, DrawingsPrimitive] => [k, v.prim]),
        ];
        for (const [key, p] of layers) {
          const next = hit && here?.key === key ? hit.drawingId : null;
          if (p && p.hoverId !== next) p.setState({ hoverId: next });
        }
        wrap.classList.toggle('tv-over-drawing', !!hit || bar != null);
      }
    };

    const onUp = (e: MouseEvent) => {
      if (draftRef && drag?.mode === 'create') {
        if (drag.moved) {
          const { x, y } = local(e);
          const uloc = paneLoc(draftRef.pane ?? null);
          const pt = uloc ? toPt(x, y, !FREEHAND.has(draftRef.kind), uloc) : null;
          if (pt) draftRef = { ...draftRef, pts: nextPts(draftRef, pt) };
          finishDraft();
        }
        drag = null;
        return;
      }
      if (drag && (drag.mode === 'move' || drag.mode === 'handle')) {
        if (drag.moved) {
          // The live edits were applied without history; record the pre-drag state once.
          const before =
            drag.mode === 'move'
              ? drag.orig
              : latest.current.drawings.find((v) => v.id === (drag as Drag & { id: string }).id);
          if (before) {
            const snapshot = latest.current.drawings.map((v) => (v.id === before.id ? before : v));
            history.current.past.push(snapshot);
            history.current.future = [];
            setHistTick((n) => n + 1);
          }
        }
        drag = null;
      }
      const chart = chartRef.current;
      if (chart) setAutoScale(chart.priceScale('right').options().autoScale);
    };

    const onDbl = (e: MouseEvent) => {
      const { x, y } = local(e);
      const here = locate(x, y);
      const hit = here ? primFor(here.key)?.findHit(x, y - here.top) : null;
      if (!hit) return;
      if (hit.drawingId.startsWith('avp:')) {
        setSelectedId(hit.drawingId);
        setSettingsId(hit.drawingId.slice(4));
        return;
      }
      const d = latest.current.drawings.find((v) => v.id === hit.drawingId);
      if (d && isPosition(d.kind)) {
        setSelectedId(d.id);
        setPosEditId(d.id);
        return;
      }
      if (d?.kind === 'vprofile' || d?.kind === 'avprofile') {
        setSelectedId(d.id);
        setVpEditId(d.id);
        return;
      }
      if (d?.kind === 'fib') {
        setSelectedId(d.id);
        setFibEditId(d.id);
        return;
      }
      if (d && LINE_KINDS.has(d.kind)) {
        setSelectedId(d.id);
        setLineEditId(d.id);
        return;
      }
      if (d?.kind !== 'text') return;
      textCommitRef.current = (value) => {
        const next = value.trim();
        if (!next) return;
        setDrawings(latest.current.drawings.map((v) => (v.id === d.id ? { ...v, text: next } : v)));
      };
      setSelectedId(d.id);
      textValueRef.current = d.text ?? '';
      setTextEdit({ x, y, value: d.text ?? '' });
    };

    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (!activeRef.current) return;
      if (e.shiftKey && e.key === 'ArrowRight' && replayEndRef.current != null) {
        e.preventDefault();
        stepReplay();
        return;
      }
      if (e.shiftKey && e.key === 'ArrowDown' && replayEndRef.current != null) {
        e.preventDefault();
        setReplayPlaying((v) => !v);
        return;
      }
      if (e.key === 'Escape' && replayPickRef.current) {
        setReplayPick(false);
        return;
      }
      // trading hotkeys win over drawing-tool keys (the hotkey dialog flags the clash)
      if (hotkeyRef.current?.(e)) return;
      if (!e.ctrlKey && !e.metaKey && e.shiftKey && e.code === SVP_KEY.code) {
        e.preventDefault();
        setIndicators((list) =>
          list.some((i) => i.type === 'svp')
            ? list.filter((i) => i.type !== 'svp')
            : [...list, makeIndicator('svp', list)],
        );
        return;
      }
      const keyTool = toolForKey(e);
      if (keyTool) {
        e.preventDefault();
        setTool(keyTool);
        setMeasure(null);
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === ZOOM_IN_KEY.code) {
        e.preventDefault();
        zoomIn();
        return;
      }
      // Arrow keys nudge the selected drawing: left/right by one bar, up/down by one pixel of its
      // pane's price scale (Shift = 10x). Shift+Right / Shift+Down stay with replay while it runs.
      const nudge = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[
        e.key
      ] as [number, number] | undefined;
      if (nudge && !e.ctrlKey && !e.metaKey && !e.altKey && latest.current.selectedId) {
        const d = latest.current.drawings.find((v) => v.id === latest.current.selectedId);
        const series = d ? seriesFor(d.pane ?? null) : undefined;
        if (d && !d.locked && series) {
          e.preventDefault();
          const k = e.shiftKey ? 10 : 1;
          const y0 = series.priceToCoordinate(d.pts[0]?.p ?? 0) ?? 100;
          const p0 = series.coordinateToPrice(y0);
          const p1 = series.coordinateToPrice(y0 - 1);
          const dp = p0 != null && p1 != null ? (p1 - p0) * nudge[1] * k : 0;
          const dl = nudge[0] * k;
          const moved: Drawing = {
            ...d,
            pts: d.pts.map((pt) => ({
              t: dl ? axisRef.current.toTime(axisRef.current.toLogical(pt.t) + dl) : pt.t,
              p: pt.p + dp,
            })),
          };
          setDrawings(latest.current.drawings.map((v) => (v.id === d.id ? moved : v)));
          return;
        }
      }
      if (e.key === 'Escape') {
        setNewsPinned(null);
        cancelDraft();
        setTool('cursor');
        setSelectedId(null);
        setMeasure(null);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && latest.current.selectedId) {
        const id = latest.current.selectedId;
        if (id.startsWith('avp:')) {
          setIndicators((list) => list.filter((i) => `avp:${i.id}` !== id));
          setSelectedId(null);
          return;
        }
        const d = latest.current.drawings.find((v) => v.id === id);
        if (d && !d.locked) {
          setDrawings(latest.current.drawings.filter((v) => v.id !== id));
          setSelectedId(null);
        }
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      }
    };

    // Touch: the same handlers, fed by the first finger. A touch that grabs a drawing, or any touch
    // while a drawing tool is active, is claimed (so the chart does not pan under it); otherwise the
    // chart's own touch pan / pinch / long-press crosshair run untouched.
    const asMouse = (t: TouchEvent): MouseEvent | null => {
      const touch = t.changedTouches[0];
      if (!touch) return null;
      return {
        clientX: touch.clientX,
        clientY: touch.clientY,
        button: 0,
        target: t.target,
        stopImmediatePropagation: () => t.stopImmediatePropagation(),
        preventDefault: () => {
          if (t.cancelable) t.preventDefault();
        },
      } as unknown as MouseEvent;
    };
    const onTouchStart = (t: TouchEvent) => {
      if (t.touches.length !== 1) return;
      const m = asMouse(t);
      if (m) onDown(m);
    };
    const onTouchMove = (t: TouchEvent) => {
      if (!draftRef && !(drag && (drag.mode === 'move' || drag.mode === 'handle'))) return;
      const m = asMouse(t);
      if (!m) return;
      t.stopImmediatePropagation();
      if (t.cancelable) t.preventDefault();
      onMove(m);
    };
    const onTouchEnd = (t: TouchEvent) => {
      const m = asMouse(t);
      if (m) onUp(m);
    };
    wrap.addEventListener('touchstart', onTouchStart, { capture: true, passive: false });
    wrap.addEventListener('touchmove', onTouchMove, { capture: true, passive: false });
    wrap.addEventListener('touchend', onTouchEnd, true);
    // The library ignores a vertical drag while the price scale auto-fits; drop auto-fit as soon as a pane drag
    // turns vertical (this runs in the capture phase, before the library starts its scroll).
    let panStart: { x: number; y: number } | null = null;
    const panDown = (e: MouseEvent) => {
      const { x, y } = local(e);
      panStart =
        e.button === 0 && !(e.target as HTMLElement).closest('[data-tv-ui]') && locate(x, y)
          ? { x, y }
          : null;
    };
    const panMove = (e: MouseEvent) => {
      if (!panStart || !(e.buttons & 1) || drag || draftRef || latest.current.tool !== 'cursor')
        return;
      const { x, y } = local(e);
      const dy = Math.abs(y - panStart.y);
      if (dy < 3 || dy < Math.abs(x - panStart.x)) return;
      panStart = null;
      const chart = chartRef.current;
      if (chart?.priceScale('right').options().autoScale) {
        chart.priceScale('right').applyOptions({ autoScale: false });
        setAutoScale(false);
      }
    };
    wrap.addEventListener('mousedown', panDown, true);
    wrap.addEventListener('mousemove', panMove, true);
    wrap.addEventListener('mousedown', onDown, true);
    wrap.addEventListener('mousemove', onMove, true);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    wrap.addEventListener('dblclick', onDbl, true);
    window.addEventListener('keydown', onKey);
    return () => {
      wrap.removeEventListener('touchstart', onTouchStart, true);
      wrap.removeEventListener('touchmove', onTouchMove, true);
      wrap.removeEventListener('touchend', onTouchEnd, true);
      wrap.removeEventListener('mousedown', panDown, true);
      wrap.removeEventListener('mousemove', panMove, true);
      wrap.removeEventListener('mousedown', onDown, true);
      wrap.removeEventListener('mousemove', onMove, true);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      wrap.removeEventListener('dblclick', onDbl, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [setDrawings, undo, redo, startReplayAt, stepReplay]);

  // Drop an unfinished draft when the tool changes (the handlers' own copy too, or the next move revives it).
  useEffect(() => {
    if (tool === 'cursor') cancelDraftRef.current();
  }, [tool]);

  // ── toolbar actions ───────────────────────────────────────────────────
  const rangeTo = (id: RangeId, broadcast = true) => {
    // Sync in layout → Date range: every chart applies the same button (each on its own candles). A range applied
    // for another chart is not this chart's own move, so it is neither remembered nor sent on as a Time sync.
    if (broadcast) {
      userMoveRef.current = Date.now();
      chanRef.current?.postMessage({ range: id });
    }
    const chart = chartRef.current;
    if (!chart || !bars.length) return;
    const n = bars.length;
    if (id === 'All') {
      chart.timeScale().fitContent();
      return;
    }
    const last = bars[n - 1]!;
    let fromTime: number;
    if (id === '1D' || id === '5D') {
      const days = id === '1D' ? 1 : 5;
      const seen: string[] = [];
      let idx = n - 1;
      for (; idx >= 0; idx -= 1) {
        const d = sessionDay(bars[idx]!.time, timeZone);
        if (!seen.includes(d)) {
          if (seen.length === days) break;
          seen.push(d);
        }
      }
      chart.timeScale().setVisibleLogicalRange({ from: idx + 1 - 1, to: n + 5 });
      return;
    }
    if (id === 'YTD') {
      const year = new Date(wallClock(last.time, timeZone) * 1000).getUTCFullYear();
      fromTime = Date.UTC(year, 0, 1) / 1000;
      const idx = exWall.findIndex((t) => t >= fromTime);
      chart.timeScale().setVisibleLogicalRange({ from: Math.max(-2, idx - 1), to: n + 5 });
      return;
    }
    const days = { '1M': 30, '3M': 91, '6M': 182, '1Y': 365, '5Y': 1826 }[id];
    fromTime = wall[n - 1]! - days * 86400;
    const idx = wall.findIndex((t) => t >= fromTime);
    chart.timeScale().setVisibleLogicalRange({ from: Math.max(-2, idx - 1), to: n + 5 });
  };

  rangeInRef.current = (id) => rangeTo(id, false);

  /**
   * Show bars [from, to] (logical indices) for a side-list click. The price scale goes back to auto-fit as well:
   * after a manual price-axis drag it would keep its old range and the bars would sit off-screen vertically.
   */
  const showRange = (ts: ITimeScaleApi<Time>, from: number, to: number) => {
    const chart = chartRef.current;
    if (chart && !chart.priceScale('right').options().autoScale) {
      chart.priceScale('right').applyOptions({ autoScale: true });
      setAutoScale(true);
    }
    ts.setVisibleLogicalRange({ from, to });
  };

  /** Centre the chart on a bar, keeping the current zoom, and pulse its badge for a moment so it is easy to spot. */
  const jumpToBar = (index: number) => {
    const ts = chartRef.current?.timeScale();
    const range = ts?.getVisibleLogicalRange();
    if (!ts || !range) return;
    const half = (range.to - range.from) / 2;
    const d = divergences.find((x) => x.chartIndex === index);
    // centre on the middle of the 15-minute candle (several bars wide on a 5m or 1m chart)
    const mid = d ? (d.startChartIndex + d.chartIndex) / 2 : index;
    showRange(ts, mid - half, mid + half);
    setDeltaPick(index);
    if (d && bars[index]) deltaPrimRef.current?.focus(deltaMark(d));
  };

  /** Centre the chart on a fair value gap, keeping the zoom, and pulse its zone. */
  const jumpToFvg = (index: number) => {
    const ts = chartRef.current?.timeScale();
    const range = ts?.getVisibleLogicalRange();
    if (!ts || !range) return;
    const half = (range.to - range.from) / 2;
    showRange(ts, index - 1 - half, index - 1 + half);
    setFvgPick(index);
    fvgPrimRef.current?.pulse(index);
  };

  /** Centre the chart on a CVD divergence's second swing, keeping the zoom, and highlight it. */
  const jumpToCvd = (index: number) => {
    const ts = chartRef.current?.timeScale();
    const range = ts?.getVisibleLogicalRange();
    if (!ts || !range) return;
    const half = (range.to - range.from) / 2;
    showRange(ts, index - half, index + half);
    setCvdPick(index);
    cvdDivMainRef.current?.pulse(index);
    for (const prim of cvdDivSubRef.current.values()) prim.pulse(index);
  };

  const zoomIn = () => {
    const ts = chartRef.current?.timeScale();
    const range = ts?.getVisibleLogicalRange();
    if (!ts || !range) return;
    ts.setVisibleLogicalRange({ from: range.to - (range.to - range.from) / 1.6, to: range.to });
  };

  const screenshot = () => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.takeScreenshot(true).toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${symbol}-${tfId}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
  };

  const fullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void rootRef.current?.requestFullscreen?.();
  };

  const removeAll = () => {
    if (!drawings.length) return;
    if (window.confirm(`Remove all ${drawings.length} drawings on ${symbol}?`)) {
      setDrawings([]);
      setSelectedId(null);
    }
  };

  const selected = drawings.find((d) => d.id === selectedId) ?? null;
  const patchSelected = (patch: Partial<Drawing>) => {
    if (!selected) return;
    setDrawings(drawings.map((d) => (d.id === selected.id ? { ...d, ...patch } : d)));
  };

  // ── legends ───────────────────────────────────────────────────────────
  const idx =
    hoverIdx != null && hoverIdx >= 0 && hoverIdx < bars.length ? hoverIdx : bars.length - 1;
  const bar = bars[idx];
  const prevClose = idx > 0 ? bars[idx - 1]!.close : (meta?.prevClose ?? bar?.open ?? 0);
  const change = bar ? bar.close - prevClose : 0;
  const changePct = prevClose ? (change / prevClose) * 100 : 0;
  const changeText = `${change > 0 ? '+' : ''}${change.toFixed(decimals)}`;
  const changePctText = `${changePct > 0 ? '+' : ''}${changePct.toFixed(2)}%`;
  const changeColor = change > 0 ? 'text-[#5dd5bd]' : change < 0 ? 'text-[#ff8a93]' : 'text-[#b2b5be]';

  const valueText = (c: Computed, line: Line) => {
    const v = line.values[idx];
    if (v == null) return '';
    if (c.cfg.type === 'cvd') return fmtDelta(v);
    if (c.cfg.type === 'volume') return fmtVolume(v);
    if (c.cfg.type === 'rvol' || c.cfg.type === 'rsi') return v.toFixed(2);
    if (c.cfg.type === 'atr') return v.toFixed(decimals);
    if (c.cfg.type === 'macd') return v.toFixed(3);
    return v.toFixed(decimals);
  };

  // Clicking an eye while everything is hidden: bring back just that one; the rail eye still brings back the rest.
  const revealOnly = (which: string) => {
    setRevealed((list) => [...list, which]);
    setIndicators((list) => list.map((i) => (i.id === which ? { ...i, hidden: false } : i)));
    if (which === 'delta-div') {
      setDeltaMarks(true);
      save('tv:deltaMarks', true);
    }
    if (which === 'fvg') {
      setFvgMarks(true);
      save('tv:fvgMarks', true);
    }
    if (which === 'poc') {
      setPocMarks(true);
      save('tv:pocMarks', true);
    }
  };

  const legendRow = (c: Computed): ReactNode => (
    <div
      key={c.cfg.id}
      className="group pointer-events-auto flex w-fit max-w-full items-center gap-2 text-[12px] leading-5"
      data-tv-ui
    >
      <span className={c.cfg.hidden || hiddenAll(c.cfg.id) ? 'text-[#5d606b]' : 'text-[#b2b5be]'}>
        {indicatorLabel(c.cfg)}
      </span>
      {c.cfg.hidden || hiddenAll(c.cfg.id) || (c.cfg.type === 'volume' && c.cfg.volStatus === false)
        ? null
        : c.lines.map((l) => {
            const k = l.ohlc?.[idx];
            if (k?.missing) {
              return (
                <span
                  key={l.key}
                  className="text-[#787b86]"
                  title="Yahoo reports no volume outside regular hours"
                >
                  n/a
                </span>
              );
            }
            if (k) {
              // CVD candle: open / high / low / close of the running total, in the candle's colour
              return (
                <span
                  key={l.key}
                  className="flex items-center gap-2 tabular-nums"
                  style={{ color: k.close >= k.open ? UP : DOWN }}
                >
                  {(['open', 'high', 'low', 'close'] as const).map((f) => (
                    <span key={f}>
                      {f[0]!.toUpperCase()}
                      <b className="ml-0.5 font-medium">{fmtDelta(k[f])}</b>
                    </span>
                  ))}
                </span>
              );
            }
            return (
              <span
                key={l.key}
                style={{
                  color:
                    c.cfg.type === 'volume' && l.key === 'vol'
                      ? bar &&
                        (c.cfg.volPrevClose
                          ? bar.close >= (bars[idx - 1]?.close ?? bar.open)
                          : bar.close >= bar.open)
                        ? (c.cfg.volUp ?? UP)
                        : (c.cfg.volDown ?? DOWN)
                      : l.color,
                }}
              >
                {valueText(c, l)}
              </span>
            );
          })}
      {c.cfg.type === 'gex' && !c.cfg.hidden && !hiddenAll(c.cfg.id) ? gexStatus() : null}
      <span
        className={`flex gap-1 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 ${c.cfg.hidden || hiddenAll(c.cfg.id) ? 'opacity-100' : 'opacity-0'}`}
      >
        <button
          type="button"
          title={c.cfg.hidden || hiddenAll(c.cfg.id) ? 'Show' : 'Hide'}
          onClick={() =>
            hiddenAll(c.cfg.id)
              ? revealOnly(c.cfg.id)
              : setIndicators((list) =>
                  list.map((i) => (i.id === c.cfg.id ? { ...i, hidden: !i.hidden } : i)),
                )
          }
          className="text-[#787b86] hover:text-white"
        >
          {c.cfg.hidden || hiddenAll(c.cfg.id) ? (
            <Icons.eyeOff size={14} />
          ) : (
            <Icons.eye size={14} />
          )}
        </button>
        {c.cfg.type !== 'vwap' ? (
          <button
            type="button"
            title="Settings"
            onClick={() => setSettingsId(c.cfg.id)}
            className="text-[#787b86] hover:text-white"
          >
            <Icons.gear size={14} />
          </button>
        ) : null}
        <button
          type="button"
          title="Remove"
          onClick={() => setIndicators((list) => list.filter((i) => i.id !== c.cfg.id))}
          className="text-[#787b86] hover:text-[#f23645]"
        >
          <Icons.close size={14} />
        </button>
      </span>
    </div>
  );

  const showUtilityPanel = (panel: UtilityPanel | null) => {
    setUtilityPanel(panel);
    save(UTILITY_PANEL_KEY, panel);
  };
  const toggleUtilityPanel = (panel: UtilityPanel) => {
    const next = utilityPanel === panel ? null : panel;
    showUtilityPanel(next);
    if (next === 'delta') {
      setDeltaOn(true);
      save('tv:deltaOn', true);
    } else if (next === 'fvg') {
      setFvgOn(true);
      save('tv:fvgOn', true);
    }
  };
  const toggleDelta = () => toggleUtilityPanel('delta');
  const toggleFvg = () => toggleUtilityPanel('fvg');

  const panelLegendRow = (
    key: string,
    label: string,
    marksOn: boolean,
    setMarks: (on: boolean) => void,
    marksKey: string,
    panelOpen: boolean,
    openPanel: () => void,
    remove: () => void,
  ): ReactNode => {
    const shown = marksOn && !hiddenAll(key);
    return (
      <div
        key={key}
        className="group pointer-events-auto flex w-fit max-w-full items-center gap-2 text-[12px] leading-5"
        data-tv-ui
      >
        <span className={shown ? 'text-[#b2b5be]' : 'text-[#5d606b]'}>{label}</span>
        <span
          className={`flex gap-1 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 ${shown ? 'opacity-0' : 'opacity-100'}`}
        >
          <button
            type="button"
            title={shown ? 'Hide' : 'Show'}
            onClick={() => {
              if (hiddenAll(key)) return revealOnly(key);
              setMarks(!marksOn);
              save(marksKey, !marksOn);
            }}
            className="text-[#787b86] hover:text-white"
          >
            {shown ? <Icons.eye size={14} /> : <Icons.eyeOff size={14} />}
          </button>
          <button
            type="button"
            title={panelOpen ? 'Panel is open' : 'Settings'}
            onClick={() => {
              if (!panelOpen) openPanel();
            }}
            className="text-[#787b86] hover:text-white"
          >
            <Icons.gear size={14} />
          </button>
          <button
            type="button"
            title="Remove"
            onClick={remove}
            className="text-[#787b86] hover:text-[#f23645]"
          >
            <Icons.close size={14} />
          </button>
        </span>
      </div>
    );
  };
  const panelLegendRows = [
    deltaActive
      ? panelLegendRow(
          'delta-div',
          'Delta Divergence',
          deltaMarks,
          setDeltaMarks,
          'tv:deltaMarks',
          deltaOpen,
          toggleDelta,
          () => {
            setDeltaOn(false);
            save('tv:deltaOn', false);
            if (deltaOpen) toggleDelta();
          },
        )
      : null,
    fvgActive
      ? panelLegendRow(
          'fvg',
          'Fair Value Gap',
          fvgMarks,
          setFvgMarks,
          'tv:fvgMarks',
          fvgOpen,
          toggleFvg,
          () => {
            setFvgOn(false);
            save('tv:fvgOn', false);
            if (fvgOpen) toggleFvg();
          },
        )
      : null,
    pocOn
      ? panelLegendRow(
          'poc',
          pocFits ? 'POC Retest' : 'POC Retest (needs 1–15m)',
          pocMarks,
          setPocMarks,
          'tv:pocMarks',
          false,
          () => setPocSettings(true),
          () => {
            setPocOn(false);
            save('tv:pocOn', false);
          },
        )
      : null,
  ];

  const priceIndicators = computed.filter((c) => c.pane === 0);
  const hasPriceLegend = maxPane == null && (priceIndicators.length > 0 || panelLegendRows.some(Boolean));
  // A function: the ticket row reads paper state declared further down.
  const priceLegend = () => (
    <div
      ref={legendRef}
      className="pointer-events-none absolute left-2 top-1.5 z-10 select-none"
      // Keep the readout clear of the price axis in narrow panes.
      style={{ fontFamily: FONT, right: (chartRef.current?.priceScale('right').width() ?? 64) + 6 }}
    >
      <div className="flex flex-wrap items-center gap-x-2 text-[13px]">
        <span className="font-semibold text-[#d1d4dc]">{meta?.name ?? symbol}</span>
        <span className="text-[#787b86]">
          · {tf.label}{meta?.exchange ? ` · ${meta.exchange}` : ''}
        </span>
        {endedAt != null && (
          <button
            type="button"
            data-tv-ui
            onClick={() => goLiveRef.current()}
            title={`This contract has expired. Its candles are the ones recorded while it traded. Click for the current contract, ${marketOf(symbol)}1!`}
            className="pointer-events-auto rounded border border-[#4a5060] px-1.5 text-[11px] text-[#f0b90b] hover:bg-[#2a2e39]"
          >
            Expired contract
          </button>
        )}
        {bar && (
          <button
            type="button"
            aria-expanded={candleDetailsOpen}
            aria-controls={candleDetailsOpen ? candleDetailsId : undefined}
            title={candleDetailsOpen ? 'Hide candle details' : 'Show candle details'}
            data-tv-ui
            onClick={() => setCandleDetailsOpen((open) => !open)}
            className="pointer-events-auto flex items-center gap-1.5 rounded px-1 text-[12px] tabular-nums text-[#d1d4dc] hover:bg-[#2a2e39]"
          >
            <span className="text-[#b2b5be]">Close</span>
            <span className="font-medium">{bar.close.toFixed(decimals)}</span>
            <span className={changeColor}>{changePctText}</span>
            <span aria-hidden="true" className={candleDetailsOpen ? 'rotate-180' : ''}><Icons.chevron size={14} /></span>
          </button>
        )}
        {hasPriceLegend && (
          <button
            type="button"
            aria-label="Indicator legend"
            aria-expanded={priceLegendOpen}
            title="Show or hide indicator readings and controls"
            data-tv-ui
            onClick={() => {
              const next = !priceLegendOpen;
              setPriceLegendOpen(next);
              save(paneKey(PRICE_LEGEND_KEY, pane), next);
            }}
            className="pointer-events-auto flex items-center gap-0.5 rounded px-1 text-[11px] text-[#b2b5be] hover:bg-[#2a2e39] hover:text-white"
          >
            Legend
            <span aria-hidden="true" className={priceLegendOpen ? 'rotate-180' : ''}><Icons.chevron size={14} /></span>
          </button>
        )}
        {/* Where the footprint's numbers come from: in the title line, clear of the candles. */}
        {fp.on && bars.length > 0 && (
          <span className="pointer-events-auto">
            <FootprintCoverage {...footprintCoverage} />
          </span>
        )}
      </div>
      {bar && candleDetailsOpen && (
        <dl id={candleDetailsId} className="flex flex-wrap gap-x-3 text-[12px] tabular-nums text-[#d1d4dc]">
          <div className="flex gap-1">
            <dt className="text-[#b2b5be]">Open</dt>
            <dd>{bar.open.toFixed(decimals)}</dd>
          </div>
          <div className="flex gap-1">
            <dt className="text-[#b2b5be]">High</dt>
            <dd>{bar.high.toFixed(decimals)}</dd>
          </div>
          <div className="flex gap-1">
            <dt className="text-[#b2b5be]">Low</dt>
            <dd>{bar.low.toFixed(decimals)}</dd>
          </div>
          <div className="flex gap-1">
            <dt className="text-[#b2b5be]">Change</dt>
            <dd className={changeColor}>{changeText}</dd>
          </div>
        </dl>
      )}
      {/* TradingView: the Sell / Buy ticket sits on its own row under the title, never over the OHLC. */}
      {paperOpen && prefs.showButtons ? (
        <PaperTicket
          price={lastPrice}
          decimals={decimals}
          qty={paperQty}
          onQty={(v) => {
            setPaperQty(v);
            save('tv:paperQty', v);
          }}
          oneClick={oneClick}
          onSide={(side) => {
            if (oneClick) {
              const err = placeOrder({ side, type: 'market', qty: Number(paperQty) });
              if (err) window.alert(err);
            } else setOrderDlg({ side, type: 'market' });
          }}
          onDialog={() => setOrderDlg({ side: 'buy', type: 'market' })}
        />
      ) : null}
      {hasPriceLegend && priceLegendOpen && priceIndicators.map(legendRow)}
      {hasPriceLegend && priceLegendOpen && panelLegendRows}
    </div>
  );

  // Every render (OHLC text changes width on hover): the legend rows' boxes, in price-pane pixels, so the
  // GEX chips drawn at the pane's left edge start past them instead of writing over the title.
  useLayoutEffect(() => {
    const legend = legendRef.current;
    const pane = paneEls[0] ?? chartRef.current?.panes()[0]?.getHTMLElement() ?? null;
    const prim = gexPrimRef.current;
    if (!prim) return;
    if (!legend || !pane) {
      prim.setAvoid([]);
      return;
    }
    const origin = pane.getBoundingClientRect();
    const rects: { x: number; y: number; w: number; h: number }[] = [];
    for (const row of Array.from(legend.children) as HTMLElement[]) {
      // A wrapping row is full width; its own items say how far the text really reaches.
      const items = row.children.length ? (Array.from(row.children) as HTMLElement[]) : [row];
      for (const el of items) {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        rects.push({
          x: Math.round(r.left - origin.left),
          y: Math.round(r.top - origin.top),
          w: Math.round(r.width),
          h: Math.round(r.height),
        });
      }
    }
    prim.setAvoid(rects);
  });

  const portals = paneEls.map((el, paneIdx) => {
    if (!el || paneIdx === 0) return null;
    const rows = computed.filter((c) => c.pane === paneIdx);
    if (!rows.length) return null;
    const maximized = paneIdx === maxPane;
    const collapsed = !maximized && rows.every((c) => c.cfg.collapsed);
    const ids = new Set(rows.map((c) => c.cfg.id));
    const paneBtn =
      'flex h-5 w-5 items-center justify-center rounded border border-[#363a45] bg-[#1e222d] text-[#b2b5be] hover:text-white';
    // Pane order follows the order of own-pane indicators in the list: swap with the pane above.
    const above = computed.find((c) => c.pane === paneIdx - 1 && paneIdx > 1);
    const moveUp = () =>
      setIndicators((list) => {
        if (!above) return list;
        const a = list.findIndex((i) => i.id === above.cfg.id);
        const b = list.findIndex((i) => ids.has(i.id));
        if (a < 0 || b < 0) return list;
        const next = [...list];
        [next[a], next[b]] = [next[b]!, next[a]!];
        return next;
      });
    return createPortal(
      <>
        <div
          className="pointer-events-none absolute left-2 top-1 z-10 select-none"
          style={{ fontFamily: FONT }}
        >
          {rows.map(legendRow)}
        </div>
        <div
          className="pointer-events-auto absolute top-0.5 z-10 flex gap-1 opacity-60 transition-opacity hover:opacity-100"
          style={{ right: (chartRef.current?.priceScale('right').width() ?? 64) + 6 }}
          data-tv-ui
        >
          {above ? (
            <button type="button" title="Move pane up" onClick={moveUp} className={paneBtn}>
              <Icons.arrowUp size={14} />
            </button>
          ) : null}
          <button
            type="button"
            title={collapsed ? 'Expand pane' : 'Collapse pane'}
            onClick={() => {
              if (maximized) setMaxPaneId(null);
              setIndicators((list) =>
                list.map((i) => (ids.has(i.id) ? { ...i, collapsed: !collapsed } : i)),
              );
            }}
            className={paneBtn}
          >
            {collapsed ? <Icons.expand size={14} /> : <Icons.collapse size={14} />}
          </button>
          <button
            type="button"
            title={maximized ? 'Restore pane' : 'Maximize pane'}
            onClick={() => setMaxPaneId(maximized ? null : rows[0]!.cfg.id)}
            className={paneBtn}
          >
            {maximized ? <Icons.restore size={14} /> : <Icons.fullscreen size={14} />}
          </button>
          <button
            type="button"
            title="Delete pane"
            onClick={() => setIndicators((list) => list.filter((i) => !ids.has(i.id)))}
            className={`${paneBtn} hover:!text-[#f23645]`}
          >
            <Icons.trash size={14} />
          </button>
        </div>
      </>,
      el,
      `pane-${paneIdx}`,
    );
  });

  // ── paper trading ──────────────────────────────────────────────────────
  // Two accounts: the live one persists; the replay one is a sandbox that starts fresh with every replay.
  const [paperOpen, setPaperOpen] = useState(false);
  const [testerOpen, setTesterOpen] = useState(false);
  const [testerTab, setTesterTabState] = useState<StrategyTesterTab>('overview');
  // the open tab survives a page refresh (with the drawer itself, `tv:testerDrawerOpen`)
  const setTesterTab = (tab: StrategyTesterTab) => {
    setTesterTabState(tab);
    save('tv:testerTab', tab);
  };
  const [arPanelOpen, setArPanelOpen] = useState(true);
  const tradeReviewAvailable = !compact && !!arState && !!(arStructCfg || arEnvCfg || arFibCfg || arAvrCfg || arStratCfg);
  const liveGamma = !compact && gexShown && gexCfg?.gexPanel !== false && gexRes?.all ? gexRes : null;
  const activeUtility = utilityPanel === 'gamma' && !liveGamma ? null : utilityPanel;
  const reviewVisible = tradeReviewAvailable && arPanelOpen && activeUtility == null;
  useEffect(() => {
    setTesterOpen(load<boolean>('tv:testerDrawerOpen', false));
    const savedTab = load<string>('tv:testerTab', 'overview');
    if (savedTab === 'overview' || savedTab === 'trades' || savedTab === 'costs') setTesterTabState(savedTab);
    setArPanelOpen(load<number>('tv:arPanelOpen', 1) !== 0);
  }, []);
  const showTester = (open: boolean) => {
    setTesterOpen(open);
    save('tv:testerDrawerOpen', open);
    if (!open) {
      setTesterTab('overview');
      setArFocus(null);
    }
  };
  const showArPanel = (open: boolean) => {
    if (open) showUtilityPanel(null);
    setArPanelOpen(open);
    save('tv:arPanelOpen', open ? 1 : 0);
  };

  const tradeMoney = useCallback((trade: ArTrade) => {
    if (trade.exit == null) return null;
    const spec = contractSpec(testerCosts, testerContract);
    const perPoint = spec.pointValue * testerCosts.contracts;
    const charges = tradeCost(testerCosts, trade, trade.exit, testerContract);
    const gross = (trade.points ?? 0) * perPoint;
    const qty = spec.ins.id === 'NSEFUT' || spec.ins.id === 'custom' ? perPoint : testerCosts.contracts;
    const currencyCode = spec.ins.id === 'custom' ? meta?.currency : spec.ins.currency;
    const currency = currencyCode === 'INR' ? '₹' : currencyCode === 'USD' ? '$' : '';
    return { qty, perPoint, lots: trade.add ? 2 : 1, currency, invested: (trade.entry + (trade.add?.price ?? 0)) * perPoint, gross, charges, net: gross - charges.total, chargesPts: perPoint > 0 ? charges.total / perPoint : 0 };
  }, [testerCosts, testerContract, meta?.currency]);

  const tradeGamma = (trade: ArTrade) => {
    const candle = bars[trade.confirmIndex];
    if (!candle) return null;
    const close = candle.time + tf.secs;
    return trade.gamma
      ? {
          symbol, close, asOf: trade.gamma.asOf, scope: trade.gamma.scope, fresh: trade.gamma.fresh,
          tradeLevels: [trade.gamma.at, trade.gamma.level].filter((name): name is string => name != null),
        }
      : { symbol, close, asOf: 0, scope: 'nearest' as const, fresh: false, none: true };
  };
  const showArTradeGamma = (trade: ArTrade) => {
    pendingTradeRef.current = null;
    pendingReviewRef.current = null;
    setTradeFocus(null);
    setArReview(null);
    setArExtraReq(null);
    const next = tradeGamma(trade);
    setArGammaPin((cur) =>
      next && cur?.symbol === next.symbol && cur.close === next.close && cur.asOf === next.asOf ? null : next,
    );
  };
  const reviewArTrade = (trade: ArTrade) => {
    const entryTime = bars[trade.entryIndex]?.time;
    if (entryTime == null) return;
    pendingTradeRef.current = null;
    pendingReviewRef.current = null;
    setTradeFocus(null);
    setArExtraReq(null);
    setArReview({ symbol, tfId, entryTime, dir: trade.dir });
    if (!compact) showArPanel(true);
    setArGammaPin(tradeGamma(trade));
    goToBar(trade.entryIndex, true, true);
  };
  const [brokerOpen, setBrokerOpen] = useState(false);
  const [brokerSel, setBrokerSel] = useState<string | null>(null);
  const [tradeOpen, setTradeOpen] = useState(false);
  // two paper accounts, never mixed: Indian symbols trade the INR one, everything else the USD one
  const [liveAccounts, setLiveAccounts] = useState<Accounts>(() => newAccounts());
  const initialLiveAccounts = useRef(liveAccounts);
  const paperCcy = accountCurrency(
    symbol,
    meta?.symbol?.toUpperCase() === symbol.toUpperCase() ? meta.currency : null,
  );
  const livePaper = liveAccounts[paperCcy];
  const setLivePaper = useCallback(
    (u: PaperState | ((s: PaperState) => PaperState)) =>
      setLiveAccounts((a) => {
        const next = typeof u === 'function' ? u(a[paperCcy]) : u;
        return next === a[paperCcy] ? a : { ...a, [paperCcy]: next };
      }),
    [paperCcy],
  );
  const [replayPaper, setReplayPaper] = useState<PaperState>(() => newAccount());
  const paperHydrated = useRef(false);
  useEffect(() => {
    setPaperOpen(load<boolean>('tv:paperOpen', false));
    const fix = (s: PaperState): PaperState => ({ ...newAccount(), ...s, log: s.log ?? [] });
    const valid = (s: PaperState | null | undefined): s is PaperState =>
      !!s && !!s.positions && !!s.orders && !!s.history;
    const accounts = load<Partial<Accounts> | null>('tv:paperAccounts', null);
    if (accounts && valid(accounts.USD) && valid(accounts.INR)) {
      setLiveAccounts({ USD: fix(accounts.USD), INR: fix(accounts.INR) });
    } else {
      // before the split: one account held every currency; it is split by symbol, the old key is left alone
      const saved = load<PaperState | null>('tv:paper', null);
      if (valid(saved)) {
        const untouched =
          saved.initial === OLD_DEFAULT_CAPITAL &&
          saved.cash === OLD_DEFAULT_CAPITAL &&
          !saved.history.length &&
          !saved.orders.length &&
          !Object.keys(saved.positions).length;
        setLiveAccounts(
          untouched ? newAccounts(saved.commissionPct) : splitAccount(fix(saved)),
        );
      }
    }
    paperHydrated.current = true;
  }, []);
  useEffect(() => {
    // never write the blank starter accounts: on mount (twice under StrictMode) they would overwrite the saved ones before they are read
    if (paperHydrated.current && liveAccounts !== initialLiveAccounts.current)
      save('tv:paperAccounts', liveAccounts);
  }, [liveAccounts]);
  useEffect(() => {
    // Another tab of the chart saved the accounts: take its copy. Every tab re-saves on each price tick, so without
    // this a second open tab would overwrite a change (a new balance, a trade) with its stale copy.
    const onStorage = (e: StorageEvent) => {
      if (e.key !== 'tv:paperAccounts' || !e.newValue) return;
      try {
        const a = JSON.parse(e.newValue) as Partial<Accounts>;
        if (a.USD?.positions && a.INR?.positions) {
          const next = { USD: a.USD, INR: a.INR } as Accounts;
          // mark it as already saved, so it is not written straight back
          initialLiveAccounts.current = next;
          setLiveAccounts(next);
        }
      } catch {
        // a malformed value from elsewhere: keep ours
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
  const paper = replayActive ? replayPaper : livePaper;
  const setPaper = replayActive ? setReplayPaper : setLivePaper;
  const wasReplayPaper = useRef(false);
  useEffect(() => {
    if (replayActive && !wasReplayPaper.current)
      setReplayPaper({
        ...newAccount(livePaper.initial, livePaper.commissionPct),
        futuresMargin: livePaper.futuresMargin,
        nseFutMarginPct: livePaper.nseFutMarginPct,
      });
    wasReplayPaper.current = replayActive;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replayActive]);
  const barsReady = raw.key.startsWith(`${symbol}|${tf.source}|`);
  useEffect(() => {
    if (!barsReady || !bars.length) return;
    setPaper((s) => paperStep(s, symbol, bars, tf.secs));
  }, [bars, barsReady, symbol, tf.secs, setPaper]);
  const lastBar = bars[bars.length - 1];
  const lastPrice = barsReady && lastBar && endedAt == null ? lastBar.close : null;
  // a fill happens at the last close, i.e. when that candle ends
  const paperNow = lastBar ? lastBar.time + tf.secs : 0;
  // money per point per unit of paper qty: NQ $20 a contract, NIFTY futures one lot (65 units), else 1
  const paperPv = paperPointValue(symbol, meta?.lotSize);
  const placeOrder = useCallback(
    (o: OrderRequest): string | null => {
      if (lastPrice == null) return 'No price yet';
      const bracket = { sl: o.sl, tp: o.tp };
      const res =
        o.type === 'market'
          ? placeMarket(paper, symbol, o.side, o.qty, lastPrice, paperNow, bracket, paperPv)
          : placePending(
              paper,
              symbol,
              o.side,
              o.type,
              o.qty,
              o.price ?? 0,
              lastPrice,
              paperNow,
              bracket,
              o.tif,
              paperPv,
            );
      if (res.error) return res.error;
      setPaper(res.state);
      return null;
    },
    [paper, symbol, lastPrice, paperNow, setPaper, paperPv],
  );
  // TradingView's trading layer: quantity, one-click mode and the order dialog
  const [paperQty, setPaperQty] = useState('1');
  const [prefs, setPrefs] = useState<TradingPrefs>(DEFAULT_PREFS);
  const oneClick = prefs.instant;
  const [orderDlg, setOrderDlg] = useState<DialogInit | null>(null);
  useEffect(() => {
    setPaperQty(load<string>('tv:paperQty', '1'));
    setPrefs({ ...DEFAULT_PREFS, ...load<Partial<TradingPrefs>>('tv:paperPrefs', {}) });
  }, []);
  const updatePrefs = useCallback((next: TradingPrefs) => {
    setPrefs(next);
    save('tv:paperPrefs', next);
  }, []);
  const getMainSeries = useCallback(() => mainRef.current?.series ?? null, []);
  // The AR auto paper trader (ar-trader/: NIFTY, BANKNIFTY and five stock futures, front month): polled while the AR
  // Strategy or the paper panel is on, for this chart's future (NIFTY on any other chart); this chart's AR Strategy
  // settings are posted for it (the per-market ones only from an NSE chart).
  const chartFuture = chartMarket(symbol);
  const arAuto = useArAuto(ready && (!!arStratCfg || paperOpen), chartFuture ?? 'NIFTY');
  useArAutoSettingsSync(arStratCfg ? (arStratCfg.arStrat ?? {}) : null, timeZone === 'Asia/Kolkata', ready && !!arStratCfg);
  // this chart shows a future the trader books: its front month or that contract itself, unless it has expired
  const arAutoHere = chartFuture != null && endedAt == null && arAuto.data?.market === chartFuture;
  // a replayed session's prices are not today's: its open P&L uses the replay's own last price
  const arAutoPrice = arAuto.data?.account === 'live' ? (arAutoHere ? lastPrice : null) : (arAuto.data?.heartbeat?.lastPrice ?? null);
  const arAutoLive = arAutoHere
    ? (arAuto.data?.trades ?? []).filter((t) => (t.status === 'open' || t.status === 'working') && (t.market ?? 'NIFTY') === chartFuture)
    : [];
  const quickOrder = useCallback(
    (o: QuickOrder): string | null =>
      placeOrder({ side: o.side, type: o.type, qty: Number(paperQty), price: o.price }),
    [placeOrder, paperQty],
  );
  const lastPriceRef = useRef(lastPrice);
  lastPriceRef.current = lastPrice;

  // Trading hotkeys (paper account): bindings, the settings dialog and a short toast for each action.
  const [hotkeys, setHotkeys] = useState<HotkeySettings>(DEFAULT_HOTKEYS);
  const [hotkeyDlg, setHotkeyDlg] = useState(false);
  const [toast, setToast] = useState<{ text: string; err: boolean; n: number } | null>(null);
  useEffect(() => setHotkeys(mergeHotkeys(load<unknown>('tv:hotkeys', null))), []);
  const updateHotkeys = useCallback((next: HotkeySettings) => {
    setHotkeys(next);
    save('tv:hotkeys', next);
  }, []);
  const notify = useCallback(
    (text: string, err = false) => setToast((t) => ({ text, err, n: (t?.n ?? 0) + 1 })),
    [],
  );
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), toast.err ? 4000 : 2500);
    return () => window.clearTimeout(id);
  }, [toast]);
  const shortSym = symbol.replace(/\.(NS|BO)$|=[FX]$/, '');
  const runHotkey = (a: HotkeyAction) => {
    if (lastPrice == null) return notify('No price yet', true);
    const fix = (n: number) => n.toFixed(decimals);
    const qty = Number(paperQty);
    const apply = (r: { state: PaperState; error?: string }, ok: string) => {
      if (r.error) return notify(r.error, true);
      setPaper(r.state);
      notify(ok);
    };
    switch (a) {
      case 'buyMarket':
      case 'sellMarket':
      case 'buyLimit':
      case 'sellLimit': {
        const side = a.startsWith('buy') ? 'buy' : 'sell';
        const type = a.endsWith('Market') ? 'market' : 'limit';
        const price = type === 'limit' ? passiveLimit(side, lastPrice, hotkeys.limitTicks, decimals) : undefined;
        if (!oneClick) {
          setOrderDlg({ side, type, price });
          return;
        }
        const err = placeOrder({ side, type, qty, price });
        if (err) return notify(err, true);
        return notify(
          `${side.toUpperCase()} ${qty} ${shortSym} @ ${type === 'market' ? `${fix(lastPrice)} MKT` : `${fix(price!)} LMT`}`,
        );
      }
      case 'flatten': {
        const r = paperFlatten(paper, symbol, lastPrice, paperNow);
        const parts = [
          r.closed ? `closed ${r.closed} @ ${fix(lastPrice)}` : '',
          r.cancelled ? `cancelled ${r.cancelled} order${r.cancelled > 1 ? 's' : ''}` : '',
        ].filter(Boolean);
        return apply(r, `Flatten ${shortSym}: ${parts.join(', ')}`);
      }
      case 'reverse':
        return apply(paperReverse(paper, symbol, lastPrice, paperNow), `Reversed ${shortSym} @ ${fix(lastPrice)}`);
      case 'closeHalf': {
        const pos = paper.positions[symbol];
        const half = pos ? Math.floor(Math.abs(pos.qty) / 2) : 0;
        return apply(
          paperClosePart(paper, symbol, 0.5, lastPrice, paperNow),
          `Closed ${half} of ${shortSym} @ ${fix(lastPrice)}`,
        );
      }
      case 'breakeven': {
        const pos = paper.positions[symbol];
        return apply(
          paperBreakeven(paper, symbol, lastPrice),
          `Stop to breakeven ${pos ? fix(pos.avg) : ''} on ${shortSym}`,
        );
      }
      case 'cancelSymbol':
      case 'cancelAll': {
        const r = paperCancelOrders(paper, a === 'cancelAll' ? null : symbol, paperNow);
        if (!r.n) return notify('No working orders', true);
        setPaper(r.state);
        return notify(`Cancelled ${r.n} order${r.n > 1 ? 's' : ''}${a === 'cancelAll' ? ' (all symbols)' : ` on ${shortSym}`}`);
      }
    }
  };
  hotkeyRef.current = (e: KeyboardEvent) => {
    if (hotkeyDlg || orderDlg || replayPick) return false;
    const a = actionFor(e, hotkeys);
    if (!a) return false;
    e.preventDefault();
    // a held key auto-repeats: never turn that into a burst of orders
    if (!e.repeat) runHotkey(a);
    return true;
  };
  const setBrackets = useCallback(
    (sl: number | undefined | null, tp: number | undefined | null): string | null => {
      const r = paperBracket(paper, symbol, sl ?? undefined, tp ?? undefined);
      if (!r.error) setPaper(r.state);
      return r.error ?? null;
    },
    [paper, symbol, setPaper],
  );

  const canUndo = histTick >= 0 && history.current.past.length > 0;
  const canRedo = histTick >= 0 && history.current.future.length > 0;

  const paperTrade = pastTradeShown ? tradeFocus : null;
  const bookedCard = paperTrade?.booked ? (
    <ArBookedCard focus={paperTrade} decimals={decimals} onClose={() => goLiveRef.current()} />
  ) : null;
  const reviewGamma = tradeGammaPinned ? arGammaPin : null;
  const gammaTime = reviewGamma && !reviewGamma.none
    ? new Date(wallClock(reviewGamma.asOf, displayTz) * 1000).toISOString().slice(5, 16).replace('T', ' ')
    : null;
  const gammaLabel = reviewGamma && arGammaPinSnap && gammaTime
    ? `Gamma snapshot ${gammaTime}${reviewGamma.fresh ? '' : ' · stale'}`
    : 'No historical gamma levels';
  const gammaAge = reviewGamma && gammaTime
    ? Math.max(0, Math.round((reviewGamma.close - reviewGamma.asOf) / 60))
    : null;
  const gammaDetail = gammaAge == null
    ? 'No historical gamma levels are shown during this review.'
    : `${gammaLabel} · ${gammaAge >= 120 ? `${Math.round(gammaAge / 60)} h` : `${gammaAge} min`} before the trade ${paperTrade ? 'entry' : 'confirmation'}${reviewGamma?.scope === 'nearest' ? ' · nearest expiry' : ''}`;
  const reviewedEntry = selectedArTrade ? bars[selectedArTrade.entryIndex]?.time : undefined;
  const reviewLabel = paperTrade?.label ?? (reviewedEntry == null
    ? 'Trade gamma'
    : `${selectedArTrade?.id === -1 ? 'Variant trade' : 'AR trade'} · ${new Date(wallClock(reviewedEntry, displayTz) * 1000).toISOString().slice(5, 16).replace('T', ' ')}`);
  const reviewPnl = paperTrade?.booked?.money?.net ?? paperTrade?.pnl;
  const reviewCurrency = paperTrade?.booked?.money ? paperTrade.booked.currency ?? '₹' : '';
  const reviewPriceFormat = useMemo(
    () => new Intl.NumberFormat('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }),
    [decimals],
  );
  const tradeLevels: [string, number | null | undefined][] = paperTrade ? [
    [paperTrade.booked && paperTrade.entryTime == null ? 'Order price' : 'Entry', paperTrade.entry],
    ['Exit', paperTrade.exit],
    ['Initial stop', paperTrade.stop],
    ...(paperTrade.booked?.stopMoves ?? []).map((move): [string, number] => [`Stop moved · ${move.why}`, move.price]),
    ['Target', paperTrade.target],
  ] : [];

  return (
    <div
      ref={rootRef}
      className={
        embed
          ? `relative flex h-full min-h-0 w-full min-w-0 flex-col bg-[#131722] text-[#d1d4dc] ${
              embed.multi && embed.active
                ? 'outline outline-2 -outline-offset-2 outline-[#7e57c2]'
                : ''
            }`
          : 'fixed inset-0 z-50 flex flex-col bg-[#131722] text-[#d1d4dc]'
      }
      style={{ fontFamily: FONT }}
      onMouseDownCapture={embed && !embed.active ? embed.onActivate : undefined}
    >
      <style>{`.tv-over-drawing, .tv-over-drawing * { cursor: pointer !important; } .tv-tool, .tv-tool * { cursor: crosshair !important; } @keyframes tv-pulse-ping { 0% { transform: scale(0.6); opacity: 1; } 100% { transform: scale(2.2); opacity: 0; } } .tv-pulse-ring { animation: tv-pulse-ping 1.8s ease-out infinite; }`}</style>
      {chrome(
        embed?.topSlot,
        <div className="group/tb relative z-40 shrink-0 bg-[#131722]" onMouseLeave={() => setTopBarPeek(true)}>
          <div
            className={
              topBarHidden
                ? `pointer-events-none invisible absolute inset-x-0 top-full z-50 shadow-lg ${
                    topBarPeek
                      ? 'group-focus-within/tb:pointer-events-auto group-focus-within/tb:visible group-hover/tb:pointer-events-auto group-hover/tb:visible'
                      : ''
                  }`
                : undefined
            }
          >
        <TopBar
          layoutControl={layoutSlot}
          autoHide={{ onHide: () => { save('tv:topBarHidden', true); setTopBarPeek(false); setTopBarHidden(true); } }}
          bigTrades={{
            ui: btUi,
            onChange: (patch) => setBtUi((ui) => {
              const next = { ...ui, ...patch };
              save('tv:bigTrades', next);
              return next;
            }),
            loaded: btTape.trades.length,
            shown: btBubbles.length,
            estimated: btEstimated,
            minuteBars: subBars.length,
            coverage: btTape.coverage,
            days: btTape.days,
          }}
          symbol={symbol.replace(/\.(NS|BO)$|=[FX]$/, '')}
          onOpenSearch={() => setShowSearch('chart')}
          tfId={tfId}
          onTf={setTfId}
          chartType={chartType}
          onChartType={setChartType}
          onIndicators={() => setShowIndicators(true)}
          news={newsOn}
          newsUnavailableReason={news?.symbol === symbol && !news.res.supported ? news.res.reason : undefined}
          onNews={() => setNewsOn((v) => !v)}
          gammaAxisLabels={!pastTradeShown && (gexShown || arGammaPinSnap) ? {
            all: allGammaAxisLabels,
            onToggle: () => {
              const next = !allGammaAxisLabels;
              setAllGammaAxisLabels(next);
              save(paneKey(GAMMA_AXIS_LABELS_KEY, pane), next);
            },
          } : undefined}
          gammaHistogram={gexShown && gexCfg && gexRes?.all ? {
            mode: histogramMode,
            onChange: (mode) => setIndicators((list) => list.map((indicator) =>
              indicator.id === gexCfg.id ? { ...indicator, gexProfile: mode } : indicator,
            )),
          } : undefined}
          sessions={sessionsOn}
          onSessions={() => setSessionsOn((v) => !v)}
          replay={replayActive || replayPick}
          onReplay={() => (replayActive || replayPick ? exitReplay() : beginPick())}
          footprint={{ ...fp, step: effectiveStep }}
          onFootprint={(patch) =>
            setFp((cur) => ({
              ...cur,
              ...patch,
              ...(patch.auto === false ? { step: effectiveStep } : {}),
            }))
          }
          onFootprintStep={(dir) =>
            setFp((cur) => ({ ...cur, auto: false, step: stepLadder(effectiveStep, dir) }))
          }
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={undo}
          onRedo={redo}
          onScreenshot={screenshot}
          onFullscreen={fullscreen}
          trade={tradeOpen || brokerOpen}
          onTrade={() => setTradeOpen(true)}
          watchlistOpen={compactWatchOpen}
          onWatchlist={() => setCompactWatchOpen((open) => !open)}
        />
          </div>
          {topBarHidden ? (
            <button
              type="button"
              aria-label="Pin top bar"
              title="Top bar is auto-hidden: hover to show, click to pin"
              onClick={() => { save('tv:topBarHidden', false); setTopBarHidden(false); }}
              className="flex h-4 w-full items-center justify-center border-b border-[#2a2e39] text-[#787b86] hover:text-white"
            >
              <Icons.chevron size={12} />
            </button>
          ) : null}
        </div>,
      )}
      <div className="flex min-h-0 flex-1">
        {chrome(
          embed?.leftSlot,
          <LeftToolbar
            tool={tool}
            onTool={(t) => {
              setTool(t);
              setMeasure(null);
            }}
            magnet={magnet}
            onMagnet={() => setMagnet((v) => !v)}
            keepDrawing={keep}
            onKeepDrawing={() => setKeep((v) => !v)}
            lockAll={lockAll}
            onLockAll={() => setLockAll((v) => !v)}
            hideAll={hideAll}
            onHideAll={() => setHideAll((v) => !v)}
            onRemoveAll={removeAll}
            onZoomIn={zoomIn}
            svpOn={indicators.some((i) => i.type === 'svp')}
            onToggleSvp={() =>
              setIndicators((list) =>
                list.some((i) => i.type === 'svp')
                  ? list.filter((i) => i.type !== 'svp')
                  : [...list, makeIndicator('svp', list)],
              )
            }
          />,
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          {(paperTrade || reviewGamma) && (
            <div data-tv-ui className="relative shrink-0 border-b border-[#363a45] bg-[#1e222d] px-2.5 py-1 text-xs">
              {/* One line, so the chart keeps its height; the levels open as a dropdown over the chart. */}
              <div className="flex items-center gap-2 whitespace-nowrap">
                <div role="status" className="flex min-w-0 flex-1 items-baseline gap-x-2 overflow-hidden">
                  <span className="shrink-0 font-semibold text-[#a9c0ff]">{paperTrade ? 'Reviewing' : 'Trade gamma'}</span>
                  <span className="min-w-0 truncate font-semibold text-[#d1d4dc]" title={reviewLabel}>{reviewLabel}</span>
                  {reviewPnl != null && (
                    <span className={`shrink-0 tabular-nums ${reviewPnl >= 0 ? 'text-[#5dd5bb]' : 'text-[#ff8d96]'}`}>
                      {reviewPnl >= 0 ? '+' : '−'}{reviewCurrency}{Math.abs(reviewPnl).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                      {paperTrade?.booked?.money ? ' net' : paperTrade?.booked ? ' gross' : ''}
                    </span>
                  )}
                  {!paperTrade && <span className="min-w-0 truncate text-[#b2b5be]" title={gammaDetail}>{gammaLabel}</span>}
                </div>
                {paperTrade && (
                  <details key={paperTrade.booked?.key ?? `${paperTrade.symbol}:${paperTrade.t}`} className="group shrink-0">
                    <summary
                      title="Trade prices and the gamma levels at the time"
                      className="flex cursor-pointer list-none items-center gap-1 rounded px-1.5 py-0.5 text-[#b2b5be] hover:bg-[#2a2e39] hover:text-[#d1d4dc] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#7ea4ff] [&::-webkit-details-marker]:hidden"
                    >
                      Levels <span aria-hidden className="text-[10px] transition-transform group-open:rotate-180">▾</span>
                    </summary>
                    <div
                      className="tv-scroll absolute inset-x-2 top-full z-30 mt-1 grid max-h-[50dvh] grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-4 overflow-y-auto whitespace-normal rounded-md border border-[#363a45] bg-[#1e222d] p-3 shadow-xl"
                      role="region"
                      aria-label="Trade and gamma prices"
                      tabIndex={0}
                    >
                      <div>
                        <h3 className="mb-1 font-semibold">Trade prices</h3>
                        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 tabular-nums">
                          {tradeLevels.map(([label, value], i) => (
                            <div key={i} className="contents">
                              <dt className="text-[#b2b5be]">{label}</dt>
                              <dd className="text-right">{value == null ? '—' : reviewPriceFormat.format(value)}</dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                      <div>
                        <h3 className="mb-1 font-semibold">Historical gamma levels</h3>
                        <p className="mb-1 text-[#b2b5be]">{gammaDetail}</p>
                        {pinnedGammaLevels.length > 0 && (
                          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 tabular-nums">
                            {pinnedGammaLevels.map(({ price, name }) => (
                              <div key={`${price}:${name}`} className="contents">
                                <dt className="text-[#b2b5be]">{name}</dt>
                                <dd className="text-right">{reviewPriceFormat.format(price)}</dd>
                              </div>
                            ))}
                          </dl>
                        )}
                      </div>
                    </div>
                  </details>
                )}
                <button
                  type="button"
                  onClick={paperTrade ? () => goLiveRef.current() : () => setArGammaPin(null)}
                  title={paperTrade ? 'Return to live chart' : 'Show today’s gamma'}
                  className="shrink-0 rounded border border-[#4a5060] px-2 py-0.5 text-[#f0f3fa] hover:bg-[#2a2e39] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#7ea4ff]"
                >
                  {paperTrade ? '× Live chart' : 'Today’s gamma'}
                </button>
              </div>
            </div>
          )}
          <div
            ref={wrapRef}
            className={`relative min-h-0 flex-1 ${tool !== 'cursor' || replayPick ? 'tv-tool' : ''}`}
          >
            <div
              ref={containerRef}
              // the TradingView attribution logo sits bottom-left: lift it above the footprint's Delta / Volume strip
              className={`absolute inset-0 ${fp.on && fp.showDelta ? '[&_#tv-attr-logo]:!bottom-[52px]' : ''}`}
            />
            <div
              ref={pulseElRef}
              className="pointer-events-none absolute inset-y-0 left-0 z-10 opacity-0"
              style={{ willChange: 'transform, opacity' }}
            >
              <div className="absolute inset-y-0 bg-[#f5c542]/15 shadow-[0_0_0_1px_rgba(245,197,66,0.45)]" />
              <div className="tv-pulse-ring absolute -left-4 h-8 w-8 rounded-full border-2 border-[#f5c542]" />
            </div>
            {textEdit ? (
              <input
                data-tv-ui
                autoFocus
                value={textEdit.value}
                placeholder="Type text, Enter to place"
                onChange={(e) => {
                  textValueRef.current = e.target.value;
                  setTextEdit({ ...textEdit, value: e.target.value });
                }}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') {
                    const commit = textCommitRef.current;
                    textCommitRef.current = null;
                    commit?.(textEdit.value);
                    setTextEdit(null);
                  } else if (e.key === 'Escape') {
                    textCommitRef.current = null;
                    setTextEdit(null);
                  }
                }}
                onBlur={() => {
                  const commit = textCommitRef.current;
                  textCommitRef.current = null;
                  if (commit && textEdit.value.trim()) commit(textEdit.value);
                  setTextEdit(null);
                }}
                style={{
                  left: Math.max(
                    4,
                    Math.min(textEdit.x, (wrapRef.current?.clientWidth ?? 800) - 224),
                  ),
                  top: Math.max(4, textEdit.y - 14),
                }}
                className="absolute z-30 w-52 rounded border border-sky-500 bg-neutral-900 px-2 py-1 text-sm text-neutral-100 shadow-lg outline-none placeholder:text-neutral-500"
              />
            ) : null}
            {priceLegend()}
            {portals}
            {visibleHistogramMode === 'compact' && paneEls[0] && gexPrimRef.current &&
              createPortal(
                <GexHistogramProbe
                  key={symbol}
                  primitive={gexPrimRef.current}
                  currency={gexRes?.currency ?? 'INR'}
                  axisWidth={histogramAxisWidth}
                />,
                paneEls[0],
              )}
            {/* the on-chart "+" / right-click menu works whether or not the paper panel is open */}
            <>
              {prefs.showPositions && !replayActive ? (
                <ArAutoLevels chartRef={chartRef} getSeries={getMainSeries} decimals={decimals} last={arAutoPrice} trades={arAutoLive} />
              ) : null}
              <PaperOverlay
                chartRef={chartRef}
                getSeries={getMainSeries}
                wrap={wrapRef.current}
                state={paper}
                symbol={symbol}
                last={lastPrice}
                decimals={decimals}
                qty={Number(paperQty) > 0 ? Number(paperQty) : 1}
                enabled={tool === 'cursor' && !replayPick}
                showPositions={prefs.showPositions}
                showOrders={prefs.showOrders}
                onModifyOrder={(id) => {
                  const o = paper.orders.find((x) => x.id === id);
                  if (o)
                    setOrderDlg({
                      side: o.side,
                      type: o.type,
                      price: o.price,
                      edit: { id: o.id, qty: o.qty, tp: o.tp, sl: o.sl, tif: o.tif },
                    });
                }}
                onHLine={(price) =>
                  setDrawings([
                    ...drawings,
                    {
                      id: newId(),
                      kind: 'hline',
                      pts: [
                        {
                          t: bars.length ? bars[bars.length - 1]!.time : Date.now() / 1000,
                          p: price,
                        },
                      ],
                      color: DEFAULT_COLOR.hline,
                      width: 1,
                    },
                  ])
                }
                onMoveOrder={(id, price) => {
                  if (lastPrice == null) return 'No price yet';
                  const r = paperMove(paper, id, price, lastPrice);
                  if (!r.error) setPaper(r.state);
                  return r.error ?? null;
                }}
                onCancelOrder={(id) => setPaper(paperCancel(paper, id, paperNow))}
                onUpdateOrder={(id, patch) => {
                  if (lastPrice == null) return 'No price yet';
                  const r = paperUpdate(paper, id, patch, lastPrice);
                  if (!r.error) setPaper(r.state);
                  return r.error ?? null;
                }}
                onOrderMarket={(id) => {
                  const o = paper.orders.find((x) => x.id === id);
                  if (!o || lastPrice == null) return 'No price yet';
                  const r = placeMarket(
                    paperCancel(paper, id, paperNow),
                    symbol,
                    o.side,
                    o.qty,
                    lastPrice,
                    paperNow,
                    {
                      sl: o.sl,
                      tp: o.tp,
                    },
                    o.pv ?? paperPv,
                  );
                  if (!r.error) setPaper(r.state);
                  return r.error ?? null;
                }}
                onBracket={setBrackets}
                onClosePos={() => {
                  if (lastPrice != null) setPaper(paperClose(paper, symbol, lastPrice, paperNow));
                }}
                onReverse={() => {
                  if (lastPrice == null) return 'No price yet';
                  const r = paperReverse(paper, symbol, lastPrice, paperNow);
                  if (!r.error) setPaper(r.state);
                  return r.error ?? null;
                }}
                onQuick={quickOrder}
                onDialog={(price) =>
                  setOrderDlg({
                    side: lastPrice != null && price < lastPrice ? 'buy' : 'sell',
                    type: 'limit',
                    price,
                  })
                }
              />
              {orderDlg && lastPrice != null ? (
                <PaperOrderDialog
                  key={`${orderDlg.edit?.id ?? ''}${orderDlg.side}${orderDlg.type}${orderDlg.price ?? ''}`}
                  init={orderDlg}
                  symbol={symbol}
                  last={lastPrice}
                  decimals={decimals}
                  currency={paperCcy}
                  qty={paperQty}
                  oneClick={oneClick}
                  equity={equityOf(paper)}
                  pv={paperPv}
                  rule={paperMarginRule(paper, symbol)}
                  onModify={(id, patch) => {
                    if (lastPrice == null) return 'No price yet';
                    const r = paperUpdate(paper, id, patch, lastPrice);
                    if (!r.error) setPaper(r.state);
                    return r.error ?? null;
                  }}
                  onOneClick={(v) => updatePrefs({ ...prefs, instant: v })}
                  onSubmit={(o, q) => {
                    setPaperQty(q);
                    save('tv:paperQty', q);
                    return placeOrder(o);
                  }}
                  onClose={() => setOrderDlg(null)}
                />
              ) : null}
              {hotkeyDlg ? (
                <HotkeySettingsDialog
                  value={hotkeys}
                  onChange={updateHotkeys}
                  onClose={() => setHotkeyDlg(false)}
                />
              ) : null}
              {toast ? (
                <div
                  key={toast.n}
                  role="status"
                  className={`pointer-events-none absolute bottom-10 left-1/2 z-30 max-w-[90%] -translate-x-1/2 truncate rounded px-3 py-1.5 text-[12px] font-medium shadow-lg ${
                    toast.err ? 'bg-[#4a1a1f] text-[#ff8a8a]' : 'bg-[#1e222d] text-[#d1d4dc] ring-1 ring-[#363a45]'
                  }`}
                >
                  {toast.text}
                </div>
              ) : null}
            </>
            {status === 'loading' ? (
              <div className="pointer-events-none absolute right-16 top-2 z-10 rounded bg-[#1e222d] px-2 py-1 text-xs text-[#b2b5be]">
                Loading {symbol}…
              </div>
            ) : null}
            {status === 'error' ? (
              <div
                className="absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-lg border border-[#363a45] bg-[#1e222d] px-6 py-5 text-center"
                data-tv-ui
              >
                <div className="text-sm font-semibold text-[#f23645]">Couldn’t load {symbol}</div>
                <div className="mt-1 max-w-xs text-xs text-[#9598a1]">{error}</div>
                <button
                  type="button"
                  onClick={() => setShowSearch('chart')}
                  className="mt-3 rounded bg-[#2962ff] px-3 py-1 text-xs font-semibold text-white"
                >
                  Pick another symbol
                </button>
              </div>
            ) : null}
            {status === 'ok' && !bars.length ? (
              <div className="pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 text-sm text-[#787b86]">
                No data for {symbol} on {tf.label}.
              </div>
            ) : null}
            {btUi.on && bigTradeTip && (
              <div
                className="pointer-events-none absolute z-20 rounded border border-[#363a45] bg-[#131722] px-2 py-1 text-[11px] tabular-nums text-[#d1d4dc] shadow"
                style={{
                  left: Math.max(4, Math.min(bigTradeTip.x + 10, (wrapRef.current?.clientWidth ?? 200) - 168)),
                  top: bigTradeTip.y > 45 ? bigTradeTip.y - 30 : bigTradeTip.y + 10,
                }}
              >
                <div>{bigTradeTip.quantity.toLocaleString('en-IN')} volume{bigTradeTip.count > 1 ? ` · ${bigTradeTip.count} marks` : ''}</div>
                {bigTradeTip.buyQuantity > 0 && (
                  <div>{btEstimated ? 'Up' : 'Buy'} {bigTradeTip.buyQuantity.toLocaleString('en-IN')}</div>
                )}
                {bigTradeTip.quantity > bigTradeTip.buyQuantity && (
                  <div>{btEstimated ? 'Down' : 'Sell'} {(bigTradeTip.quantity - bigTradeTip.buyQuantity).toLocaleString('en-IN')}</div>
                )}
              </div>
            )}
            {(() => {
              const d =
                deltaTip != null ? divergences.find((v) => v.chartIndex === deltaTip) : undefined;
              const pos = d ? deltaPrimRef.current?.position(d.chartIndex) : null;
              if (!d || !pos) return null;
              const buyers = d.kind === 'buyers';
              const W = 210;
              const cw = wrapRef.current?.clientWidth ?? 800;
              const ch = wrapRef.current?.clientHeight ?? 600;
              const left = Math.max(8, Math.min(pos.x - W / 2, cw - W - 72));
              // prefer the side away from the candle, but flip when that side has no room
              const H = 130;
              const above = pos.below ? ch - pos.y < H + 16 : pos.y >= H + 16;
              const status =
                d.status === 'confirmed'
                  ? 'confirmed'
                  : d.status === 'pending'
                    ? 'waiting for confirmation'
                    : 'no follow-through';
              return (
                <div
                  className="absolute z-30 rounded-lg border border-[#e879f9]/60 bg-[#1e222d] p-3 text-[12px] text-[#d1d4dc] shadow-2xl"
                  style={{
                    left,
                    width: W,
                    ...(above ? { bottom: ch - pos.y + 16 } : { top: pos.y + 16 }),
                  }}
                  data-tv-ui
                >
                  <div className="mb-1 flex items-center justify-between">
                    <span className="font-semibold text-[#e879f9]">
                      Δ {buyers ? 'buyers trapped' : 'sellers trapped'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setDeltaTip(null)}
                      className="text-[#787b86] hover:text-white"
                    >
                      <Icons.close size={12} />
                    </button>
                  </div>
                  <div
                    className={`text-[18px] font-semibold tabular-nums ${d.delta >= 0 ? 'text-[#089981]' : 'text-[#f23645]'}`}
                  >
                    {d.delta >= 0 ? '+' : '−'}
                    {Math.abs(Math.round(d.delta)).toLocaleString('en-IN')}
                  </div>
                  <div className="text-[#787b86]">
                    {d.pct.toFixed(1)}% of volume · {buyers ? 'upper' : 'lower'} wick{' '}
                    {d.wick.toFixed(0)}%{d.rvol != null ? ` · RVOL ${d.rvol.toFixed(1)}×` : ''}
                  </div>
                  <div className="mt-1 text-[#787b86]">
                    {status}
                    {d.coarse ? ' · 5m estimate' : ''}
                  </div>
                </div>
              );
            })()}
            {(() => {
              const idx = newsPinned ?? newsHover;
              const items = idx != null ? newsByBar.get(idx) : undefined;
              const pos = idx != null ? newsPrimRef.current?.position(idx) : null;
              if (!items?.length || !pos) return null;
              const pinned = newsPinned != null;
              const latestFirst = [...items].reverse();
              const shown = pinned && newsExpanded ? latestFirst : latestFirst.slice(0, 1);
              const fmt = (iso: string) =>
                new Intl.DateTimeFormat('en-US', {
                  month: 'short',
                  day: 'numeric',
                  timeZone,
                }).format(new Date(iso));
              const width = Math.min(320, (wrapRef.current?.clientWidth ?? 800) - 16);
              const left = Math.max(
                8,
                Math.min(pos.x - 24, (wrapRef.current?.clientWidth ?? 800) - width - 64),
              );
              return (
                <div
                  className={`absolute z-30 rounded-xl border-l-4 border-[#9c27b0] bg-[#1e222d] p-4 shadow-2xl ${pinned ? '' : 'pointer-events-none'}`}
                  style={{
                    left,
                    bottom: (wrapRef.current?.clientHeight ?? 600) - pos.y + 16,
                    width,
                    maxHeight: '60%',
                    overflowY: 'auto',
                  }}
                  data-tv-ui
                >
                  <div className="mb-3 flex items-center gap-2 text-[16px] font-semibold text-[#d1d4dc]">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#9c27b0] text-white">
                      <Icons.bolt size={16} />
                    </span>
                    Latest updates
                  </div>
                  {shown.map((item) => (
                    <div key={`${item.published_at}-${item.headline}`} className="mb-3 last:mb-0">
                      <div className="text-[12px] text-[#787b86]">
                        {fmt(item.published_at)} · {item.publisher}
                        {item.kind === 'offering' ? (
                          <span className="ml-2 rounded bg-[#f23645]/20 px-1.5 text-[#ff8a96]">
                            share offering
                          </span>
                        ) : null}
                      </div>
                      {pinned && item.url ? (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-0.5 block text-[14px] font-medium leading-snug text-[#d1d4dc] hover:text-[#7ea4ff]"
                        >
                          {item.headline}
                        </a>
                      ) : (
                        <div className="mt-0.5 line-clamp-4 text-[14px] font-medium leading-snug text-[#d1d4dc]">
                          {item.headline}
                        </div>
                      )}
                    </div>
                  ))}
                  {pinned && !newsExpanded && items.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => setNewsExpanded(true)}
                      className="text-[13px] text-[#b2b5be] hover:text-white"
                    >
                      See all ({items.length}) ›
                    </button>
                  ) : null}
                  {!pinned && items.length > 1 ? (
                    <div className="text-[13px] text-[#b2b5be]">See all ({items.length}) ›</div>
                  ) : null}
                </div>
              );
            })()}
            {replayActive || replayPick ? (
              <ReplayBar
                picking={replayPick}
                playing={replayPlaying}
                speed={replaySpeed}
                label={wall.length ? formatCrosshairTime(wall[wall.length - 1]!, tf.intraday) : ''}
                atEnd={replayAtEnd}
                onPlay={() => setReplayPlaying((v) => !v)}
                onStep={() => stepReplay()}
                onSpeed={setReplaySpeed}
                onSelect={beginPick}
                onRandom={randomBar}
                onWeeksBack={weeksBack}
                onExit={exitReplay}
              />
            ) : null}
            {selected ? (
              <div
                className="scrollbar-none absolute left-1/2 top-2 z-20 flex max-w-[calc(100%-16px)] -translate-x-1/2 items-center gap-1.5 overflow-x-auto rounded-md border border-[#363a45] bg-[#1e222d] px-2 py-1 shadow-lg"
                data-tv-ui
              >
                {selected.kind === 'fib' ||
                selected.kind === 'measure' ||
                selected.kind === 'vprofile' ||
                selected.kind === 'avprofile' ||
                isPosition(selected.kind)
                  ? null
                  : SWATCHES.map((c) => (
                      <button
                        key={c}
                        type="button"
                        aria-label={`Colour ${c}`}
                        onClick={() => patchSelected({ color: c })}
                        className={`h-4 w-4 rounded-full ${selected.color === c ? 'ring-2 ring-white ring-offset-1 ring-offset-[#1e222d]' : ''}`}
                        style={{ background: c }}
                      />
                    ))}
                {selected.kind === 'vprofile' || selected.kind === 'avprofile' ? (
                  <label className="flex items-center gap-1.5 px-1 text-[12px] text-[#b2b5be]">
                    Rows
                    <select
                      value={selected.rows ?? DEFAULT_ROWS}
                      onChange={(e) => patchSelected({ rows: Number(e.target.value) })}
                      className="rounded border border-[#363a45] bg-[#131722] px-1.5 py-0.5 text-[#d1d4dc] outline-none"
                    >
                      {[12, 24, 48, 96].map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      title="Settings"
                      className="ml-1 rounded p-1 text-[#b2b5be] hover:bg-[#2a2e39]"
                      onClick={() => setVpEditId(selected.id)}
                    >
                      <Icons.gear size={16} />
                    </button>
                  </label>
                ) : selected.kind === 'fib' ? (
                  <button
                    type="button"
                    title="Settings"
                    className="rounded p-1 text-[#b2b5be] hover:bg-[#2a2e39]"
                    onClick={() => setFibEditId(selected.id)}
                  >
                    <Icons.gear size={16} />
                  </button>
                ) : LINE_KINDS.has(selected.kind) ? (
                  <>
                    {[1, 2, 3, 4].map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => patchSelected({ width: w })}
                        title={`${w}px`}
                        className={`flex h-6 w-6 items-center justify-center rounded hover:bg-[#2a2e39] ${selected.width === w ? 'bg-[#2a2e39]' : ''}`}
                      >
                        <span className="block w-3.5 bg-[#d1d4dc]" style={{ height: w }} />
                      </button>
                    ))}
                    <button
                      type="button"
                      title="Settings (text, style, coordinates)"
                      className="rounded p-1 text-[#b2b5be] hover:bg-[#2a2e39]"
                      onClick={() => setLineEditId(selected.id)}
                    >
                      <Icons.gear size={16} />
                    </button>
                  </>
                ) : isPosition(selected.kind) ? (
                  <button
                    type="button"
                    title="Settings"
                    className="rounded p-1 text-[#b2b5be] hover:bg-[#2a2e39]"
                    onClick={() => setPosEditId(selected.id)}
                  >
                    <Icons.gear size={16} />
                  </button>
                ) : (
                  [1, 2, 3, 4].map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => patchSelected({ width: w })}
                      title={`${w}px`}
                      className={`flex h-6 w-6 items-center justify-center rounded hover:bg-[#2a2e39] ${selected.width === w ? 'bg-[#2a2e39]' : ''}`}
                    >
                      <span className="block w-3.5 bg-[#d1d4dc]" style={{ height: w }} />
                    </button>
                  ))
                )}
                <button
                  type="button"
                  title="Clone"
                  className="rounded p-1 text-[#b2b5be] hover:bg-[#2a2e39]"
                  onClick={() => {
                    const copy = {
                      ...translate(selected, 0, 0),
                      id: newId(),
                      pts: selected.pts.map((p) => ({ t: p.t + tf.secs * 3, p: p.p })),
                    };
                    setDrawings([...drawings, copy]);
                    setSelectedId(copy.id);
                  }}
                >
                  <Icons.copy size={16} />
                </button>
                <button
                  type="button"
                  title={selected.locked ? 'Unlock' : 'Lock'}
                  className="rounded p-1 text-[#b2b5be] hover:bg-[#2a2e39]"
                  onClick={() => patchSelected({ locked: !selected.locked })}
                >
                  {selected.locked ? <Icons.lock size={16} /> : <Icons.unlock size={16} />}
                </button>
                <button
                  type="button"
                  title="Delete"
                  className="rounded p-1 text-[#b2b5be] hover:bg-[#2a2e39] hover:text-[#f23645]"
                  onClick={() => {
                    setDrawings(drawings.filter((d) => d.id !== selected.id));
                    setSelectedId(null);
                  }}
                >
                  <Icons.trash size={16} />
                </button>
              </div>
            ) : null}
          </div>
          {chrome(
            embed?.bottomSlot,
            <>
              {testerOpen ? (
                <StrategyTesterPanel
                  symbol={symbol}
                  timeZone={timeZone}
                  displayTz={displayTz}
                  decimals={decimals}
                  currency={meta?.currency ?? ''}
                  contract={testerContract}
                  price={bars[bars.length - 1]?.close}
                  times={wall as number[]}
                  cfg={stratInd}
                  hidden={!!stratInd && (!!stratInd.hidden || hiddenAll(stratInd.id))}
                  result={arState?.strat ?? null}
                  onAdd={() =>
                    setIndicators((list) =>
                      list.some((i) => i.type === 'arstrat') ? list : [...list, makeIndicator('arstrat', list)],
                    )
                  }
                  onShow={() => {
                    // hidden on its own (the eye) and/or by the rail's "hide all indicators": bring back just this one
                    if (stratInd) setRevealed((list) => (list.includes(stratInd.id) ? list : [...list, stratInd.id]));
                    setIndicators((list) => list.map((i) => (i.type === 'arstrat' ? { ...i, hidden: false } : i)));
                  }}
                  tab={testerTab}
                  onTab={(tab) => {
                    setTesterTab(tab);
                    if (tab !== 'trades') setArFocus(null);
                  }}
                  selectedTradeId={selectedArTrade?.id}
                  onSelectTrade={reviewArTrade}
                  onFocusTrade={setArFocus}
                  costs={testerCosts}
                  onCosts={updateTesterCosts}
                  onClose={() => showTester(false)}
                />
              ) : null}
              {paperOpen ? (
                <PaperPanel
                  state={paper}
                  symbol={symbol}
                  replay={replayActive}
                  prices={lastPrice != null ? { [symbol]: lastPrice } : {}}
                  decimals={decimals}
                  currency={paperCcy}
                  tz={timeZone}
                  onClose={() => {
                    setPaperOpen(false);
                    save('tv:paperOpen', false);
                  }}
                  onClosePos={(sym) => {
                    if (sym === symbol && lastPrice != null)
                      setPaper(paperClose(paper, sym, lastPrice, paperNow));
                  }}
                  onCancel={(id) => setPaper(paperCancel(paper, id, paperNow))}
                  onBracket={(sym, sl, tp) => {
                    const r = paperBracket(paper, sym, sl, tp);
                    if (!r.error) setPaper(r.state);
                    return r.error ?? null;
                  }}
                  onSettings={(i, c, m) => setPaper(paperSettings(paper, i, c, m))}
                  onReset={() =>
                    setPaper({
                      ...newAccount(paper.initial, paper.commissionPct),
                      futuresMargin: paper.futuresMargin,
                      nseFutMarginPct: paper.nseFutMarginPct,
                    })
                  }
                  prefs={prefs}
                  onPrefs={updatePrefs}
                  onHotkeys={() => setHotkeyDlg(true)}
                  onShowTrade={(f) => showTradeRef.current(f)}
                  arAuto={{ data: arAuto.data, price: arAutoPrice }}
                />
              ) : null}
              <BottomBar
                symbol={symbol}
                paperOpen={paperOpen}
                testerOpen={testerOpen}
                onTester={() => showTester(!testerOpen)}
                onPaper={() => {
                  const next = !paperOpen;
                  setPaperOpen(next);
                  save('tv:paperOpen', next);
                }}
                onRange={(r) => rangeTo(r)}
                lastBarEnd={bars.length ? bars[bars.length - 1]!.time + tf.secs : null}
                updatedAt={updatedAt}
                expired={endedAt != null}
                loadStatus={status}
                intervalSecs={tf.secs}
                refreshIntervalMs={refreshIntervalMs}
                live={replayEnd == null}
                timeZone={displayTz}
                exchangeTz={timeZone}
                tzSetting={displayTzSetting}
                onTz={setDisplayTz}
                priceScale={priceScale}
                onPriceScale={setPriceScale}
                auto={autoScale}
                onAuto={() => {
                  chartRef.current?.priceScale('right').applyOptions({ autoScale: true });
                  setAutoScale(true);
                }}
              />
            </>,
          )}
        </div>
        {brokerOpen ? (
          <BrokerPanel
            selected={brokerSel}
            symbol={symbol}
            lastPrice={lastPrice}
            onClose={() => setBrokerOpen(false)}
          />
        ) : null}
        {chrome(
          embed?.railSlot,
          <>
            {liveGamma && activeUtility === 'gamma' && (
              <GexPanel
                res={liveGamma}
                price={bars[bars.length - 1]?.close}
                symbol={symbol}
                onClose={() => showUtilityPanel(null)}
              />
            )}
            {bookedCard && !reviewVisible && activeUtility == null && (
              <aside data-tv-ui className="tv-scroll w-[280px] shrink-0 overflow-y-auto border-l border-[#2a2e39] bg-[#131722]">
                {bookedCard}
              </aside>
            )}
            {tradeReviewAvailable && arState && (
              <div className={reviewVisible ? 'flex min-h-0 shrink-0' : 'hidden'}>
                <ArPanel
                  key={`${symbol}|${tfId}`}
                  state={arState}
                  price={bars[bars.length - 1]?.close}
                  decimals={decimals}
                  hoverIndex={hoverIdx != null && hoverIdx >= 0 && hoverIdx < bars.length ? hoverIdx : null}
                  times={wall as number[]}
                  displayTz={displayTz}
                  visible={reviewVisible}
                  onClose={() => showArPanel(false)}
                  selectedTrade={selectedArTrade}
                  onClearSelection={() => {
                    setArReview(null);
                    setArGammaPin(null);
                  }}
                  showTradeList={!testerOpen || testerTab !== 'trades'}
                  onSelectTrade={reviewArTrade}
                  onShowTester={(tab) => {
                    showTester(true);
                    setTesterTab(tab);
                  }}
                  onGoTo={goToBar}
                  tradeMoney={tradeMoney}
                  topCard={bookedCard}
                  onTradeGamma={showArTradeGamma}
                  minVolume={arStratCfg ? (arStratCfg.arStrat?.minVolume ?? AR_STRATEGY_DEFAULTS.minVolume) : null}
                  onMinVolume={(n) => {
                    markArSettingsEdited();
                    setIndicators((list) =>
                      list.map((i) => (i.type === 'arstrat' ? { ...i, arStrat: { ...i.arStrat, minVolume: n } } : i)),
                    )
                  }}
                  auto={
                    arStratCfg
                      ? {
                          ...arAutoStatusLine(arAuto.data, Date.now()),
                          enabled: arAuto.data?.available ? arAuto.data.control.enabled : null,
                          onToggle: (v) => {
                            void arAuto.setEnabled(v);
                          },
                        }
                      : undefined
                  }
                />
              </div>
            )}
            {deltaOpen && !compact ? (
              <DeltaPanel
                symbol={meta?.symbol ?? symbol}
                items={divergences}
                chartTf={tf.label}
                chartIs15m={tf.secs === 900}
                hasData={deltaOk && (deltaSub.bars.length > 0 || deltaSub.bars5.length > 0)}
                cfg={deltaCfg}
                view={deltaView}
                onView={(patch) =>
                  setDeltaView((cur) => {
                    const next = { ...cur, ...patch };
                    save('tv:deltaView', next);
                    return next;
                  })
                }
                dataFrom={Number.isFinite(deltaFirst) ? deltaFirst : null}
                dataTo={deltaLast > 0 ? deltaLast : null}
                fineFrom={deltaOk ? (deltaSub.bars[0]?.time ?? null) : null}
                onCfg={(patch) =>
                  setDeltaCfg((cur) => {
                    const next = { ...cur, ...patch };
                    save('tv:deltaCfg', next);
                    return next;
                  })
                }
                marksOn={deltaMarks}
                onMarks={(on) => {
                  setDeltaMarks(on);
                  save('tv:deltaMarks', on);
                }}
                intraday={tf.intraday}
                timeZone={timeZone}
                active={deltaPick}
                onJump={jumpToBar}
              />
            ) : null}
            {cvdOpen && !compact ? (
              <CvdPanel
                symbol={meta?.symbol ?? symbol}
                items={cvdItems}
                enabled={computed.some(
                  (c) => c.cfg.type === 'cvd' && (c.cfg.divMode ?? 'regular') !== 'off',
                )}
                missing={
                  !indicators.some((i) => i.type === 'cvd')
                    ? 'indicator'
                    : indicators.every((i) => i.type !== 'cvd' || i.divMode === 'off')
                      ? 'off'
                      : null
                }
                onAddIndicator={() =>
                  setIndicators((list) => [...list, makeIndicator('cvd', list)])
                }
                filter={cvdFilter}
                onFilter={(f) => {
                  setCvdFilter(f);
                  save('tv:cvdFilter', f);
                }}
                showFailed={cvdShowFailed}
                onShowFailed={(on) => {
                  setCvdShowFailed(on);
                  save('tv:cvdShowFailed', on);
                }}
                intraday={tf.intraday}
                timeZone={timeZone}
                active={cvdPick}
                onJump={jumpToCvd}
              />
            ) : null}
            {fvgOpen && !compact ? (
              <FvgPanel
                symbol={meta?.symbol ?? symbol}
                items={fvgShown}
                detected={fvgAll.length}
                cfg={fvgCfg}
                onCfg={(patch) =>
                  setFvgCfg((cur) => {
                    const next = { ...cur, ...patch };
                    save('tv:fvgCfg', next);
                    return next;
                  })
                }
                view={fvgView}
                onView={(patch) =>
                  setFvgView((cur) => {
                    const next = { ...cur, ...patch };
                    save('tv:fvgView', next);
                    return next;
                  })
                }
                marksOn={fvgMarks}
                onMarks={(on) => {
                  setFvgMarks(on);
                  save('tv:fvgMarks', on);
                }}
                intraday={tf.intraday}
                timeZone={timeZone}
                active={fvgPick}
                onJump={jumpToFvg}
              />
            ) : null}
            {pocOpen && !compact ? (
              <PocScannerPanel
                active={symbol}
                onOpen={(row, trade) => {
                  pocJumped.current = null;
                  pocOpenedAt.current = Date.now();
                  setPocPick(row);
                  setPocTrade(trade ?? null);
                  setSymbol(row.symbol);
                  // the zone is built from 5-minute bars: on a daily chart it would be one candle wide
                  if (!tf.intraday || tf.secs > 900) setTfId('5m');
                }}
              />
            ) : null}
            {screenerOpen && !compact ? (
              <ScreenerPanel
                mode="side"
                activeSymbol={symbol}
                onOpenSymbol={(row) => setSymbol(row.symbol)}
                onAddWatch={(row) => setPendingWatch({ symbol: row.symbol, name: row.name })}
                onClose={() => showUtilityPanel(null)}
              />
            ) : null}
            {watchOpen ? (
              <WatchlistPanel
                active={symbol}
                overlay={compact}
                onClose={() => compact ? setCompactWatchOpen(false) : showUtilityPanel(null)}
                onSelect={(sym) => {
                  setSymbol(sym);
                  if (compact) setCompactWatchOpen(false);
                }}
                onAdd={() => setShowSearch('watchlist')}
                pending={pendingWatch}
                onPendingHandled={clearPendingWatch}
              />
            ) : null}
            {utilityPanel === 'notes' && !compact && (
              <NotesPanel symbol={meta?.symbol ?? symbol} onClose={() => showUtilityPanel(null)} />
            )}
            {!compact && (
              <RightRail
                panel={reviewVisible ? 'review' : activeUtility}
                tradeReviewAvailable={tradeReviewAvailable}
                gammaAvailable={liveGamma != null}
                onPanel={(panel) => {
                  if (panel === 'review') showArPanel(!reviewVisible);
                  else toggleUtilityPanel(panel);
                }}
                hideDivs={hideDivs}
                onHideDivs={() => {
                  const next = !hideDivs;
                  setRevealed([]);
                  setHideDivs(next);
                  save('tv:hideDivs', next);
                }}
              />
            )}
          </>,
        )}
      </div>
      {tradeOpen ? (
        <TradeDialog
          onClose={() => setTradeOpen(false)}
          onPaper={() => {
            setPaperOpen(true);
            save('tv:paperOpen', true);
          }}
          onBroker={(id) => {
            setBrokerSel(id);
            setBrokerOpen(true);
          }}
        />
      ) : null}
      {showSearch ? (
        <SymbolSearch
          onPick={(sym, name) =>
            showSearch === 'watchlist'
              ? setPendingWatch({ symbol: sym, name: name ?? sym })
              : setSymbol(sym)
          }
          onClose={() => setShowSearch(false)}
        />
      ) : null}
      {showIndicators ? (
        <IndicatorPicker
          active={indicators}
          panels={[
            {
              id: 'delta',
              name: 'Delta Divergence',
              description: 'Price vs footprint delta divergences, with the setups they sit next to',
              open: deltaActive,
              onToggle: () => {
                const next = !deltaActive;
                setDeltaOn(next);
                save('tv:deltaOn', next);
                if (!next && deltaOpen) toggleDelta();
              },
            },
            {
              id: 'fvg',
              name: 'Fair Value Gap',
              description: 'Volumetric fair value gaps, drawn on the chart and listed in a panel',
              open: fvgActive,
              onToggle: () => {
                const next = !fvgActive;
                setFvgOn(next);
                save('tv:fvgOn', next);
                if (!next && fvgOpen) toggleFvg();
              },
            },
            {
              id: 'poc',
              name: 'POC Retest',
              description:
                'Untested points of control from recent sessions: moved away, pulling back, first touch',
              open: pocOn,
              onToggle: () => {
                setPocOn(!pocOn);
                save('tv:pocOn', !pocOn);
              },
            },
          ]}
          onAdd={(type) => {
            if (type === 'volume' && indicators.some((i) => i.type === 'volume')) return;
            setIndicators((list) => [...list, makeIndicator(type, list)]);
          }}
          onAddTemplate={() =>
            setIndicators((list) =>
              AR_TEMPLATE.reduce(
                (acc, type) => (acc.some((i) => i.type === type) ? acc : [...acc, makeIndicator(type, acc)]),
                list,
              ),
            )
          }
          onRemove={(id) => setIndicators((list) => list.filter((i) => i.id !== id))}
          onClose={() => setShowIndicators(false)}
        />
      ) : null}
      {posEditId && drawings.find((d) => d.id === posEditId) ? (
        <PositionSettings
          drawing={drawings.find((d) => d.id === posEditId)!}
          bars={bars}
          decimals={decimals}
          onChange={(next) => setDrawings(drawings.map((d) => (d.id === next.id ? next : d)))}
          onClose={() => setPosEditId(null)}
        />
      ) : null}
      {vpEditId && drawings.find((d) => d.id === vpEditId) ? (
        <VpSettingsDialog
          vp={vpOf(drawings.find((d) => d.id === vpEditId)!)}
          rows={drawings.find((d) => d.id === vpEditId)!.rows ?? DEFAULT_ROWS}
          widthLabel={
            drawings.find((d) => d.id === vpEditId)!.kind === 'avprofile'
              ? 'Width (% of pane)'
              : undefined
          }
          onChange={({ vp, rows }) =>
            setDrawings(drawings.map((d) => (d.id === vpEditId ? { ...d, vp, rows } : d)))
          }
          onClose={() => setVpEditId(null)}
        />
      ) : null}
      {lineEditId && drawings.find((d) => d.id === lineEditId) ? (
        <LineSettingsDialog
          drawing={drawings.find((d) => d.id === lineEditId)!}
          decimals={decimals}
          onChange={(next) => setDrawings(drawings.map((d) => (d.id === next.id ? next : d)))}
          onClose={() => setLineEditId(null)}
        />
      ) : null}
      {fibEditId && drawings.find((d) => d.id === fibEditId) ? (
        <FibSettingsDialog
          drawing={drawings.find((d) => d.id === fibEditId)!}
          onChange={(next) => setDrawings(drawings.map((d) => (d.id === next.id ? next : d)))}
          onClose={() => setFibEditId(null)}
        />
      ) : null}
      {settingsId && indicators.find((i) => i.id === settingsId)?.type === 'avp' ? (
        <VpSettingsDialog
          title="Anchored volume profile"
          vp={avpOf(indicators.find((i) => i.id === settingsId)!)}
          rows={indicators.find((i) => i.id === settingsId)!.length}
          defaults={AVP_VP}
          defaultRows={AVP_ROWS}
          widthLabel="Width (% of pane)"
          onChange={({ vp, rows }) =>
            setIndicators((list) =>
              list.map((i) => (i.id === settingsId ? { ...i, vp, length: rows } : i)),
            )
          }
          onClose={() => setSettingsId(null)}
        />
      ) : settingsId && indicators.find((i) => i.id === settingsId)?.type === 'svp' ? (
        <VpSettingsDialog
          title="Session volume profile"
          vp={svpOf(indicators.find((i) => i.id === settingsId)!)}
          rows={indicators.find((i) => i.id === settingsId)!.length}
          defaults={SVP_DEFAULTS}
          widthLabel="Width (% of session)"
          prior
          onChange={({ vp, rows }) =>
            setIndicators((list) =>
              list.map((i) => (i.id === settingsId ? { ...i, vp, length: rows } : i)),
            )
          }
          onClose={() => setSettingsId(null)}
        />
      ) : settingsId && indicators.find((i) => i.id === settingsId) ? (
        <IndicatorSettings
          timeZone={timeZone}
          cfg={indicators.find((i) => i.id === settingsId)!}
          onChange={(next) => {
            if (next.type === 'arstrat') markArSettingsEdited();
            setIndicators((list) => list.map((i) => (i.id === next.id ? next : i)));
          }}
          onClose={() => setSettingsId(null)}
        />
      ) : null}
      {pocSettings ? (
        <PocSettingsDialog
          cfg={pocCfg}
          view={pocView}
          onChange={(next) => {
            setPocCfg(next);
            save('tv:pocCfg', next);
          }}
          onView={(next) => {
            setPocView(next);
            save('tv:pocView', next);
          }}
          onClose={() => setPocSettings(false)}
        />
      ) : null}
      {/* keeps CATALOG referenced for tree-shaken dev builds */}
      <span hidden>{CATALOG.length}</span>
    </div>
  );
}
