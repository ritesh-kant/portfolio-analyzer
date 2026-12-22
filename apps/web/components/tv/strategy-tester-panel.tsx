'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import {
  type ArStrategyCfg,
  type ArStrategyResult,
  type ArTrade,
  STEPS,
  arSummary,
  migrateLocations,
} from '../../lib/tv/ar-strategy';
import { dropGamma } from '../../lib/tv/ar-shared';
import { usePanelHeight } from './panel-height';
import { load, save } from '../../lib/tv/storage';
import type { IndicatorCfg } from '../../lib/tv/indicator-defs';
import {
  COST_DEFAULTS,
  type ContractInfo,
  type CostCfg,
  INSTRUMENTS,
  type TesterStats,
  type TradeResult,
  costPoints,
  groupSkips,
  instrumentFor,
  contractSpec,
  instrumentOf,
  roundTripCost,
  testerStats,
  tradeResults,
} from '../../lib/tv/strategy-tester';
import { wallClock } from '../../lib/tv/timeframes';
import { FooterPopover } from './footer-popover';
import { CounterTag, LocationTag, MtfBiasTag, ValueBiasTag } from './location-tag';
import { NumberField } from './indicator-dialog';

/**
 * Strategy Tester (bottom panel, like TradingView's): the AR Strategy's trades on the loaded candles, after costs.
 * Overview · Trades (click to jump the chart) · Costs. Presets, comparing and recorded sessions are on /ar.
 * Maths in lib/tv/strategy-tester.ts, shared with the command-line runner `pnpm bt:ar`.
 */

interface Props {
  symbol: string;
  /** The chart's exchange time zone: the strategy's default window follows its market. */
  timeZone: string;
  /** The chart's display time zone (the clock setting): times that are not a candle's are written on it. */
  displayTz: string;
  decimals: number;
  /** The chart's quote currency (INR, USD …): money for contracts without a preset. */
  currency?: string;
  /** NSE futures: lot and tick size of the contract (from the exchange's instrument list). */
  contract?: ContractInfo;
  /** Latest price: what the costs line prices a round trip at. */
  price?: number;
  /** Wall-clock seconds of each candle (the chart's exchange time). */
  times: number[];
  /** The AR Strategy indicator on the chart, or null when it is not added. */
  cfg: IndicatorCfg | null;
  /** It is added but hidden, so it is not running. */
  hidden: boolean;
  result: ArStrategyResult | null;
  onAdd: () => void;
  onShow: () => void;
  tab: StrategyTesterTab;
  onTab: (tab: StrategyTesterTab) => void;
  selectedTradeId?: number;
  onSelectTrade: (trade: ArTrade) => void;
  onFocusTrade: (id: number | null) => void;
  costs: CostCfg;
  onCosts: (costs: CostCfg) => void;
  onClose: () => void;
}

export type StrategyTesterTab = 'overview' | 'trades' | 'costs';

const UP = '#089981';
const DOWN = '#f23645';
const MUTED = '#787b86';
const COSTS_KEY = 'tv:testerCosts';
const tone = (x: number) => (x > 0 ? UP : x < 0 ? DOWN : '#d1d4dc');

const th = 'sticky top-0 bg-[#131722] px-3 py-1.5 text-[11px] font-medium text-[#787b86]';
const td = 'whitespace-nowrap px-3 py-1 text-[12px] tabular-nums text-[#d1d4dc]';

const ymd = (wall: number | undefined) => (wall == null ? '' : new Date(wall * 1000).toISOString().slice(0, 10));
const when = (wall: number | undefined) =>
  wall == null ? '' : new Date(wall * 1000).toISOString().slice(5, 16).replace('T', ' ');

/** The Strategy Tester's cost settings for a symbol (saved per symbol), or the instrument's defaults. */
export function loadCosts(symbol: string): CostCfg {
  const fallback = { ...COST_DEFAULTS, instrument: instrumentFor(symbol).id };
  try {
    const all = JSON.parse(localStorage.getItem(COSTS_KEY) ?? '{}') as Record<string, CostCfg>;
    return all[symbol] ? { ...fallback, ...all[symbol] } : fallback;
  } catch {
    return fallback;
  }
}
export function saveCosts(symbol: string, cfg: CostCfg) {
  try {
    const all = JSON.parse(localStorage.getItem(COSTS_KEY) ?? '{}') as Record<string, CostCfg>;
    all[symbol] = cfg;
    localStorage.setItem(COSTS_KEY, JSON.stringify(all));
  } catch {
    /* storage blocked: settings last for this visit only */
  }
}

export function formatTesterMoney(value: number, currency: string, signed = true) {
  const abs = Math.abs(value);
  const amount = abs.toLocaleString('en-US', { maximumFractionDigits: abs >= 1000 ? 0 : 2 });
  return `${value < 0 ? '−' : signed && value > 0 ? '+' : ''}${currency}${amount}`;
}

/** Plain-word names of the strategy settings, for "what changed" on the AR Strategy page (/ar). */
export const SETTING: Record<keyof ArStrategyCfg, string> = {
  entry: 'Entry',
  entryWait: 'Order waits',
  windowStart: 'Window from',
  windowEnd: 'Window to',
  flatAt: 'Flat by',
  flatExact: 'Flat at the exact minute',
  minRR: 'Min reward ÷ risk',
  swingMult: 'Swing size',
  confirmWithin: 'Confirm within',
  stopBuffer: 'Stop buffer',
  allowWarnings: 'Take warned setups',
  requireOutsideValue: 'Fib: zone outside value',
  fibValue: 'Fib: value area (range to now / leg)',
  requireStack: 'Fib: fill in a stacked-imbalance zone',
  gammaRequireOutside: 'Gamma: zone outside value',
  gammaRequireStack: 'Gamma: fill in a stacked-imbalance zone',
  sessionRequireOutside: 'Previous-session: zone outside value',
  valueMigrationRequireOutside: 'Value migration: zone outside the 30-day composite value area',
  valueStackRequireOutside: 'Stacked value-area highs: zone outside the 30-day composite value area',
  sessionRequireStack: 'Previous-session: fill in a stacked-imbalance zone',
  valueMigrationRequireStack: 'Value migration: fill in a stacked-imbalance zone',
  valueStackRequireStack: 'Stacked value-area highs: fill in a stacked-imbalance zone',
  absorbVol: 'Absorption volume ×',
  flipShare: 'Delta flip share',
  flipVsAgg: 'Tree: flip delta ≥ × failed aggression',
  flipPastAgg: 'Tree: flip closes past the failed candle',
  rangeShare: 'Range: buying after the low ≥ × selling into it',
  rangePast: 'Range: close past the low candle',
  oneCandle: 'Also confirm inside a single candle',
  range2Share: 'Stretches v2: buying after the low ≥ × absorbed selling',
  range2Move: 'Stretches v2: absorbed selling moved price at most (× ATR)',
  range2Entry: 'Stretches v2: entry',
  levelFailure: 'Level failure: trade through a level the defenders fail at',
  levelFailureKey: 'Level failure: key levels and first touch only',
  continuation: 'Continuation entry (stacked imbalance)',
  contRows: 'Continuation: stack rows',
  contClose: 'Continuation: stack candle close (share of range)',
  contWithin: 'Continuation: retest within (candles)',
  contEntry: 'Continuation: entry',
  contHold: 'Continuation: retest must hold',
  contSignal: 'Continuation: aggression read',
  contBigX: 'Continuation: big trade (× median 1 s volume)',
  stackRatio: 'Stacked imbalance ratio (continuation; the others follow it unless set)',
  fibFillRatio: 'Fib zone: stacked imbalance ratio',
  gammaFillRatio: 'Gamma: stacked imbalance ratio',
  sessionFillRatio: 'Previous-session: stacked imbalance ratio',
  valueMigrationFillRatio: 'Value migration: stacked imbalance ratio',
  valueStackFillRatio: 'Stacked value-area highs: stacked imbalance ratio',
  ibFillRatio: 'First-hour range: stacked imbalance ratio',
  fibZones: 'Location: Fib zones',
  gammaLocations: 'Location: gamma levels',
  gammaInsideFib: 'Gamma levels: only inside the Fib zone',
  sessionInsideFib: 'Previous-session levels: only inside the Fib zone',
  valueMigrationInsideFib: 'Value migration: only inside the Fib zone',
  valueStackInsideFib: 'Stacked value area: only inside the Fib zone',
  ibInsideFib: 'First-hour range: only inside the Fib zone',
  locVersion: 'Location model',
  parallelZones: 'Locations side by side',
  allowOverlap: 'Allow overlapping / duplicate trades',
  swing4hMult: '4h swing size',
  structTf: 'Trend read on (candles)',
  flowRule: 'Order-flow rule',
  footprint: 'Footprint that confirms',
  absorbAt: 'Absorption candle',
  zone: 'Zone',
  gamma: 'Gamma',
  gammaScope: 'Gamma read from',
  gammaBand: 'Gamma level band (× ATR)',
  gammaFresh: 'Gamma snapshot max age (min)',
  gammaStack: 'Stacked strike labels',
  gammaCounter: 'Against the 4h trend (gamma and previous-session levels)',
  counterMove: 'Against the trend: extended move (× a normal day’s)',
  counterMeasure: 'Against the trend: move compared with',
  counterAnchor: 'Against the trend: move measured from',
  counterRank: 'Against the trend: larger than (share of sessions)',
  gammaPlan: 'Key gamma levels per day',
  gammaPositiveTarget: 'Positive-gamma target',
  gammaPlanHvl: 'Gamma flip always a key level',
  gammaDeadShare: 'Dead strikes: ignore below (share of the busiest)',
  gammaPositiveRunner: 'Runner in positive gamma',
  gammaNearLevel: 'Gamma level too close',
  sessionLevels: 'Previous-session levels as locations',
  ibLevels: 'First-hour range (IB) as a location',
  ibMinutes: 'First-hour range: minutes',
  ibVwap: 'IB middle: needs the session VWAP near it',
  ibRequireStack: 'First-hour range: fill in a stacked-imbalance zone',
  sessionProfile: 'Previous-session value area from',
  sessionLvn: 'Previous-session low-volume nodes (LVN) as locations',
  fibValueBias: 'Fib zone: trades against value migration',
  gammaValueBias: 'Gamma: trades against value migration',
  sessionValueBias: 'Previous-session: trades against value migration',
  valueStackValueBias: 'Stacked value-area highs: trades against value migration',
  ibValueBias: 'First-hour range: trades against value migration',
  fibValueFlip: 'Fib zone: value read flips during the session',
  gammaValueFlip: 'Gamma: value read flips during the session',
  sessionValueFlip: 'Previous-session: value read flips during the session',
  valueStackValueFlip: 'Stacked value-area highs: value read flips during the session',
  ibValueFlip: 'First-hour range: value read flips during the session',
  valueMigrationFlip: 'Value migration: read flips during the session',
  valueMigration: 'Value migration: the edge of prior value as a location',
  valueStack: 'Stacked value-area highs as a location',
  valueStackSessions: 'Stacked value area: sessions that must cluster',
  valueStackLookback: 'Stacked value area: pick them from the last N sessions',
  valueStackSpread: 'Stacked value area: clustering tolerance (share of a value area’s height)',
  valueStackMinBand: 'Stacked value area: minimum box width (% of price)',
  valueStackPrior: 'Stacked value area: also read the sessions before the previous one',
  valueStackShort: 'Stacked value area: also trade value-area lows (short)',
  weeklyLevels: 'Weekly value-area levels (wVAH / wPOC / wVAL) as locations',
  weeklyRequireOutside: 'Weekly levels: zone outside the 30-day composite value area',
  weeklyRequireStack: 'Weekly levels: fill in a stacked-imbalance zone',
  weeklyFillRatio: 'Weekly levels: stacked imbalance ratio',
  weeklyInsideFib: 'Weekly levels: only inside the Fib zone',
  equalHighs: 'Broken equal highs, retested from above, as a location',
  eqhTrade: 'Broken equal highs: how to trade them',
  eqhRequireOutside: 'Broken equal highs: zone outside the previous value area',
  eqhRequireStack: 'Broken equal highs: fill in a stacked-imbalance zone',
  eqhFillRatio: 'Broken equal highs: stacked imbalance ratio',
  eqhInsideFib: 'Broken equal highs: only inside the Fib zone',
  compositeLevels: '30-day composite value-area high / low as locations',
  compositePoc: '30-day composite: its POC is a location too',
  compositeRequireOutside: '30-day composite: zone outside the previous session’s value area',
  compositeRequireStack: '30-day composite: fill in a stacked-imbalance zone',
  compositeFillRatio: '30-day composite: stacked imbalance ratio',
  compositeInsideFib: '30-day composite: only inside the Fib zone',
  fvg: 'Thin fair value gaps as a location',
  fvgRequireOutside: 'Thin FVGs: zone outside the previous value area',
  fvgRequireStack: 'Thin FVGs: fill in a stacked-imbalance zone',
  fvgFillRatio: 'Thin FVGs: stacked imbalance ratio',
  fvgTrade: 'Thin FVGs: how to trade them',
  valueRows: 'Value-area rows',
  envWindow: 'Environment window (1h candles)',
  envWindow4h: 'Environment window (4h candles)',
  sessionLegs: "Swings start in today's session",
  trendRule: '1h trend rule',
  legRule: 'Intraday leg',
  envRule: 'Market read',
  mtfBias: 'Multi-timeframe bias',
  chopRule: 'Choppy read',
  compress: 'Choppy below (× usual range)',
  chopVolume: 'Choppy also needs volume below (× usual)',
  chopIndex: 'Choppy at Choppiness Index',
  breakHolds: 'A 4h break holds until a new swing',
  equalSwings: 'Equal highs / lows within (× ATR)',
  minVolume: 'Low volume below (× usual for the time)',
  sideways: 'Sideways market',
  edgeShare: 'Sideways: edge of the range (share)',
  ibRead: 'Show the first hour vs usual',
  sidewaysWhen: 'Sideways means',
  range: 'Range',
  rangeDays: 'Week range (days)',
  rangeAnchor: 'Week range: older end (swing / window)',
  legTrades: 'Trades per week range',
  breakeven: 'Breakeven after',
  breakevenUnit: 'Breakeven unit',
  breakevenRule: 'Breakeven when',
  breakevenCosts: 'Breakeven covers charges',
  breakevenExtraR: 'Breakeven profit cushion (R)',
  targetR: 'Fixed target (R)',
  targetCap: 'Fixed target only when nearer',
  runner: 'Run past the target',
  runnerLockR: 'Stop after the target (R)',
  runnerTrail: 'Trail after the target',
  runnerOnTouch: 'Run past the target on a touch',
  runnerExtendR: 'Raise the target after the run starts (R)',
  gammaBreakeven: 'Positive gamma: breakeven share',
  swingRearm: 'Swing leg: re-arm after breakeven',
  trail: 'Trailing stop',
};
const settingText = (k: keyof ArStrategyCfg, v: unknown) =>
  k === 'windowStart' || k === 'windowEnd' || k === 'flatAt'
    ? `${String(Math.floor(Number(v) / 60)).padStart(2, '0')}:${String(Number(v) % 60).padStart(2, '0')}`
    : typeof v === 'boolean'
      ? v
        ? 'on'
        : 'off'
      : v === 'pullback'
        ? 'pull-back'
        : v === 'orderflow'
          ? 'order flow'
          : v === 'lvn'
            ? 'LVN'
            : v === 'k41n'
              ? 'his FVG entry (k41n)'
            : v === 'fib'
              ? '0.705–0.886'
              : v === 'decoder'
                ? 'decoder (fitted)'
                : v === 'targets'
                  ? 'take profit at gamma levels'
                  : String(v);

export function changes(defaults: ArStrategyCfg, a: Partial<ArStrategyCfg> | undefined, b: Partial<ArStrategyCfg>) {
  // gamma is fixed (saved values are ignored by every run), so it is never a difference
  // settings saved before the nested location model read as they run (`migrateLocations`); the model's stamp itself
  // is not a difference
  const fa = { ...defaults, ...migrateLocations(dropGamma(a)) };
  const fb = { ...defaults, ...migrateLocations(dropGamma(b)) };
  return (Object.keys(SETTING) as (keyof ArStrategyCfg)[])
    .filter((k) => k !== 'locVersion' && fa[k] !== fb[k])
    .map((k) => `${SETTING[k]} ${settingText(k, fa[k])} → ${settingText(k, fb[k])}`);
}

export function StrategyTesterPanel(p: Props) {
  const { tab, onTab } = p;
  const [allTradeColumns, setAllTradeColumns] = useState(false);
  const panel = usePanelHeight({ key: 'tv:testerHeight', initial: 300, label: 'the strategy tester' });
  // Full screen: the panel covers the whole page (above the chart and side panels, below popovers and dialogs).
  // it survives a page refresh (`tv:testerFull`), read after mount so the server render matches
  const [full, setFullState] = useState(false);
  const setFull = (on: boolean) => {
    setFullState(on);
    save('tv:testerFull', on);
  };
  useEffect(() => setFullState(load<boolean>('tv:testerFull', false)), []);
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest('input, textarea, select, [contenteditable="true"], dialog, [role="dialog"]')) return;
      setFull(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [full]);
  const { costs } = p;
  const updateCosts = (patch: Partial<CostCfg>) => p.onCosts({ ...costs, ...patch });
  const ins = instrumentOf(costs);
  const money = useMemo(() => {
    const code = ins.id === 'custom' ? p.currency : ins.currency;
    const cur = code === 'USD' ? '$' : code === 'INR' ? '₹' : '';
    return (x: number, signed = true) => {
      return formatTesterMoney(x, cur, signed);
    };
  }, [ins.id, ins.currency, p.currency]);

  const shownTrades = useMemo<ArTrade[]>(() => p.result?.trades ?? [], [p.result]);
  const results = useMemo(() => (p.result ? tradeResults(shownTrades, costs, p.contract) : []), [p.result, shownTrades, costs, p.contract]);
  const stats = useMemo(() => testerStats(results), [results]);
  const open = shownTrades.filter((t) => t.outcome === 'open');
  const first = p.times[0];
  const last = p.times[p.times.length - 1];
  const sessions = useMemo(() => new Set(p.times.map((t) => Math.floor(t / 86400))).size, [p.times]);
  const confirmations = useMemo(() => {
    let ticks = 0;
    let estimates = 0;
    for (const trade of p.result?.trades ?? []) {
      if (trade.flow?.source === 'ticks') ticks += 1;
      if (trade.flow?.source === 'estimated') estimates += 1;
    }
    return { ticks, estimates };
  }, [p.result]);
  const unitsPerContract = contractSpec(costs, p.contract).pointValue;
  const units = costs.contracts * unitsPerContract;
  const positionSize = ins.id === 'custom'
    ? `${units} unit${units === 1 ? '' : 's'}`
    : ins.id === 'NSEFUT'
      ? `${costs.contracts} lot${costs.contracts === 1 ? '' : 's'} of ${unitsPerContract}`
      : ins.id === 'NSEEQ'
        ? `${units} share${units === 1 ? '' : 's'}`
        : `${ins.id} × ${costs.contracts}`;
  const price = p.price ?? 0;

  const tabBtn = (t: StrategyTesterTab, label: string, n?: number) => (
    <button
      type="button"
      onClick={() => onTab(t)}
      aria-pressed={tab === t}
      className={`whitespace-nowrap px-2 py-2 text-[13px] font-medium sm:px-3 ${
        tab === t ? 'border-b-2 border-[#2962ff] text-white' : 'text-[#b2b5be] hover:text-white'
      }`}
    >
      {label}
      {n ? <span className="ml-1 text-[#787b86]">{n}</span> : null}
    </button>
  );
  const metrics: { label: string; value: string; color?: string; title?: string }[] = [
    { label: 'Net after costs', value: money(stats.net), color: tone(stats.net), title: `Before costs ${money(stats.gross)}` },
    { label: 'Trades', value: String(stats.trades) },
    { label: 'Win rate', value: stats.trades ? `${Math.round(stats.winRate * 100)}%` : '–' },
    {
      label: 'Median / trade',
      value: stats.trades ? money(stats.medianNet) : '–',
      color: tone(stats.medianNet),
      title: `Average ${money(stats.avgNet)}`,
    },
    { label: 'Max drawdown', value: stats.trades ? money(-stats.maxDrawdown) : '–', color: stats.maxDrawdown ? DOWN : undefined },
  ];

  const body = () => {
    if (!p.cfg)
      return (
        <Empty>
          The tester runs a strategy over the candles on this chart.{' '}
          <button type="button" onClick={p.onAdd} className="text-[#7ea4ff] hover:underline">
            Add the AR Strategy
          </button>
        </Empty>
      );
    if (p.hidden)
      return (
        <Empty>
          The AR Strategy is hidden, so it is not running.{' '}
          <button type="button" onClick={p.onShow} className="text-[#7ea4ff] hover:underline">
            Show it
          </button>
        </Empty>
      );
    if (!p.result)
      return <Empty>The AR Strategy needs an intraday chart (1h or shorter), with at least a few days loaded.</Empty>;
    if (tab === 'trades')
      return (
        <TradesTable
          results={results}
          open={open}
          times={p.times}
          displayTz={p.displayTz}
          decimals={p.decimals}
          money={money}
          allColumns={allTradeColumns}
          selectedTradeId={p.selectedTradeId}
          onSelect={p.onSelectTrade}
          onFocus={p.onFocusTrade}
        />
      );
    if (tab === 'costs')
      return (
        <CostsForm
          costs={costs}
          onChange={updateCosts}
          contract={p.contract}
          price={p.price ?? 0}
          money={money}
          gross={arSummary(p.result.trades)}
        />
      );
    return <Overview stats={stats} result={p.result} results={results} money={money} />;
  };

  return (
    <div
      className={full
        ? 'fixed inset-0 z-[45] flex flex-col bg-[#131722]'
        : 'relative flex shrink-0 flex-col border-t border-[#2a2e39] bg-[#131722]'}
      style={full ? undefined : { height: panel.height }}
      data-tv-ui
      role="region"
      aria-label="Strategy Tester"
    >
      {!full && panel.handle}
      <div className="flex shrink-0 items-center border-b border-[#2a2e39]">
        <nav aria-label="Strategy Tester views" className="scrollbar-none flex min-w-0 flex-1 items-center overflow-x-auto [&>*]:shrink-0">
          <span className="hidden whitespace-nowrap px-3 text-[13px] font-semibold text-white sm:inline">AR Strategy</span>
          {tabBtn('overview', 'Overview')}
          {tabBtn('trades', 'Trades', results.length + open.length)}
          {tabBtn('costs', 'Costs')}
          <Link href="/ar" className="whitespace-nowrap px-2 py-2 text-[13px] font-medium text-[#7ea4ff] hover:underline sm:px-3">
            Compare presets
          </Link>
        </nav>
        {p.result ? (
          <>
            <dl className="hidden shrink-0 items-center lg:flex">
              {metrics.map(({ label, value, color, title }) => (
                <div key={label} className="flex flex-col px-3" title={title}>
                  <dt className="text-[10px] uppercase tracking-wide text-[#787b86]">{label}</dt>
                  <dd className="text-[13px] font-semibold tabular-nums" style={{ color: color ?? '#d1d4dc' }}>{value}</dd>
                </div>
              ))}
            </dl>
            <div className="shrink-0 lg:hidden">
              <FooterPopover label="Summary" description="Summary of strategy results" maxWidth={230}>
                <dl className="space-y-1 tabular-nums">
                  {metrics.map(({ label, value, color, title }) => (
                    <div key={label} className="flex justify-between gap-2" title={title}>
                      <dt className="text-[#b2b5be]">{label}</dt>
                      <dd className="font-medium" style={{ color }}>{value}</dd>
                    </div>
                  ))}
                </dl>
              </FooterPopover>
            </div>
          </>
        ) : null}
        <button
          type="button"
          aria-label={full ? 'Exit full screen' : 'Full screen'}
          aria-pressed={full}
          title={full ? 'Exit full screen (Esc)' : 'Full screen'}
          onClick={() => setFull(!full)}
          className="flex shrink-0 items-center px-2 text-[#b2b5be] hover:text-white"
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
            {full
              ? <path d="M5 1v4H1M9 1v4h4M5 13V9H1M9 13V9h4" />
              : <path d="M1 5V1h4M13 5V1H9M1 9v4h4M13 9v4H9" />}
          </svg>
        </button>
        <button
          type="button"
          aria-label="Close Strategy Tester"
          onClick={p.onClose}
          className="shrink-0 px-3 text-[16px] text-[#b2b5be] hover:text-white"
        >
          ×
        </button>
      </div>
      {p.result && (
        <div className="flex shrink-0 items-center gap-x-2 border-b border-[#1e222d] px-3 py-0.5 text-[11px] text-[#9598a1]">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
            <span>{ymd(first)} → {ymd(last)}</span>
            <span>{money(roundTripCost(costs, 'long', price, price, p.contract).total, false)} per round trip</span>
            {ins.id === 'custom' && !costs.commission ? (
              <button type="button" onClick={() => onTab('costs')} className="text-[#f23645] hover:underline">
                No fees set for this contract
              </button>
            ) : null}
            <FooterPopover label="Exploratory" description="Exploratory results and run details" color="#ffb74d">
              <p>These exploratory results use the candles loaded on the chart. No hypothesis was pre-registered for this run.</p>
              <dl className="space-y-1 tabular-nums">
                <div className="flex justify-between gap-2">
                  <dt className="text-[#b2b5be]">Days with candles</dt>
                  <dd>{sessions}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[#b2b5be]">Position size</dt>
                  <dd>{positionSize}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[#b2b5be]">Round trip in points</dt>
                  <dd>{costPoints(costs, price, p.contract).toFixed(2)}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[#b2b5be]">Chart confirmations from ticks</dt>
                  <dd>{confirmations.ticks}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[#b2b5be]">Chart confirmations from 1m estimates</dt>
                  <dd>{confirmations.estimates}</dd>
                </div>
              </dl>
            </FooterPopover>
          </div>
          {tab === 'trades' && p.cfg && !p.hidden && results.length + open.length > 0 && (
            <button
              type="button"
              aria-pressed={allTradeColumns}
              onClick={() => setAllTradeColumns((all) => !all)}
              className={`shrink-0 rounded border border-[#363a45] px-2 py-0.5 hover:bg-[#2a2e39] ${allTradeColumns ? 'bg-[#1e222d] text-[#7ea4ff]' : 'text-[#d1d4dc]'}`}
            >
              All columns
            </button>
          )}
        </div>
      )}
      <div className="min-h-0 flex-1 tv-scroll overflow-auto">{body()}</div>
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="p-4 text-[13px] text-[#b2b5be]">{children}</div>;
}

type Money = (x: number, signed?: boolean) => string;

function Overview({
  stats: s,
  result,
  results,
  money,
}: {
  stats: TesterStats;
  result: ArStrategyResult;
  results: TradeResult<ArTrade>[];
  money: Money;
}) {
  const r = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2)}R`;
  const pf = s.profitFactor === Infinity ? '∞' : s.profitFactor.toFixed(2);
  const rows: [string, string, string?][] = [
    ['Before costs', money(s.gross), tone(s.gross)],
    ['Costs', money(-s.cost), s.cost ? DOWN : undefined],
    ['Net after costs', money(s.net), tone(s.net)],
    ['Average / median per trade', `${money(s.avgNet)} / ${money(s.medianNet)}`],
    ['Average / median in R', s.trades ? `${r(s.avgR)} / ${r(s.medianR)}` : '–'],
    ['Profit factor', s.trades ? pf : '–'],
    ['Average win / loss', `${money(s.avgWin)} / ${money(s.avgLoss)}`],
    ['Best / worst trade', s.trades ? `${money(s.best)} / ${money(s.worst)}` : '–'],
    ['Net without the best 3', s.trades > 3 ? money(s.netWithoutTop3) : '–', s.trades > 3 ? tone(s.netWithoutTop3) : undefined],
  ];
  // Why setups did not trade: grouped by step and reason, numbers taken out.
  const skips = useMemo(() => groupSkips(result.skips), [result.skips]);
  // Gamma regime when each trade was confirmed (only when snapshots covered any of them)
  const byGamma = useMemo(() => {
    if (!results.some((x) => x.trade.gamma)) return null;
    return (['positive', 'negative', null] as const)
      .map((regime) => {
        const rs = results.filter((x) => (x.trade.gamma?.regime ?? null) === regime);
        return { regime, n: rs.length, net: rs.reduce((a, x) => a + x.net, 0) };
      })
      .filter((g) => g.n);
  }, [results]);
  const stepLabel = (k: string) => STEPS.find((x) => x.key === k)?.label ?? 'Entry';
  return (
    <div className="flex min-h-full flex-wrap gap-x-6 gap-y-3 p-3">
      <div className="min-w-[260px] flex-[2]">
        <div className="mb-1 text-[11px] uppercase tracking-wide text-[#787b86]">Net after costs, trade by trade</div>
        <Equity values={s.equity} money={money} />
      </div>
      <table className="flex-1 self-start">
        <tbody>
          {rows.map(([k, v, c]) => (
            <tr key={k}>
              <td className="py-0.5 pr-4 text-[12px] text-[#b2b5be]">{k}</td>
              <td className="py-0.5 text-right text-[12px] font-medium tabular-nums" style={{ color: c ?? '#d1d4dc' }}>
                {v}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="min-w-[220px] flex-1 self-start">
        <div className="mb-1 text-[11px] uppercase tracking-wide text-[#787b86]">How trades ended</div>
        {(['target', 'stop', 'time'] as const).map((o) => (
          <div key={o} className="flex justify-between text-[12px] text-[#b2b5be]">
            <span>{o === 'target' ? 'Target hit' : o === 'stop' ? 'Stopped out' : 'Closed at end of day'}</span>
            <span className="tabular-nums">
              {s.byOutcome[o]?.n ?? 0} ·{' '}
              <span style={{ color: tone(s.byOutcome[o]?.net ?? 0) }}>{money(s.byOutcome[o]?.net ?? 0)}</span>
            </span>
          </div>
        ))}
        {byGamma?.map((g) => (
          <div
            key={g.regime ?? 'none'}
            className="flex justify-between text-[12px] text-[#b2b5be]"
            title="Gamma regime when the trade was confirmed, from the newest recorded snapshot read before that candle closed"
          >
            <span>{g.regime === 'positive' ? 'Positive gamma' : g.regime === 'negative' ? 'Negative gamma' : 'No gamma snapshot'}</span>
            <span className="tabular-nums">
              {g.n} · <span style={{ color: tone(g.net) }}>{money(g.net)}</span>
            </span>
          </div>
        ))}
        {(['long', 'short'] as const).map((d) => (
          <div key={d} className="flex justify-between text-[12px] text-[#b2b5be]">
            <span>{d === 'long' ? 'Longs' : 'Shorts'}</span>
            <span className="tabular-nums">
              {s.byDir[d].n} · {s.byDir[d].n ? `${Math.round((s.byDir[d].wins / s.byDir[d].n) * 100)}% won · ` : ''}
              <span style={{ color: tone(s.byDir[d].net) }}>{money(s.byDir[d].net)}</span>
            </span>
          </div>
        ))}
      </div>
      <div className="min-w-[260px] flex-[1.5] self-start">
        <div className="mb-1 text-[11px] uppercase tracking-wide text-[#787b86]">
          Setups that did not trade ({result.skips.length})
        </div>
        {skips.length ? (
          skips.slice(0, 7).map((k) => (
            <div key={`${k.step}|${k.reason}`} className="flex justify-between gap-3 text-[12px] text-[#b2b5be]">
              <span className="truncate" title={k.reason}>
                <span className="text-[#787b86]">{stepLabel(k.step)}:</span> {k.reason}
              </span>
              <span className="tabular-nums">{k.n}</span>
            </div>
          ))
        ) : (
          <div className="text-[12px] text-[#787b86]">None</div>
        )}
      </div>
    </div>
  );
}

/** Running net total after each trade, with the zero line. */
function Equity({ values, money }: { values: number[]; money: Money }) {
  if (!values.length) return <div className="py-6 text-[12px] text-[#787b86]">No closed trades yet.</div>;
  const W = 600;
  const H = 150;
  const pts = [0, ...values];
  const lo = Math.min(0, ...pts);
  const hi = Math.max(0, ...pts);
  const span = hi - lo || 1;
  const x = (i: number) => (i / Math.max(1, pts.length - 1)) * W;
  const y = (v: number) => 6 + (1 - (v - lo) / span) * (H - 12);
  const end = pts[pts.length - 1]!;
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-[150px] w-full">
        <line x1={0} x2={W} y1={y(0)} y2={y(0)} stroke="#363a45" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
        <polyline
          fill="none"
          stroke={end >= 0 ? UP : DOWN}
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
          points={pts.map((v, i) => `${x(i)},${y(v)}`).join(' ')}
        />
        {pts.slice(1).map((v, i) => (
          <circle key={i} cx={x(i + 1)} cy={y(v)} r={3} fill={end >= 0 ? UP : DOWN} vectorEffect="non-scaling-stroke">
            <title>{`after trade ${i + 1}: ${money(v)}`}</title>
          </circle>
        ))}
      </svg>
      <span className="absolute right-1 top-0 text-[11px] tabular-nums" style={{ color: tone(hi) }}>
        {money(hi)}
      </span>
      <span className="absolute bottom-0 right-1 text-[11px] tabular-nums" style={{ color: tone(lo) }}>
        {money(lo)}
      </span>
    </div>
  );
}

function TradesTable({
  results,
  open,
  times,
  displayTz,
  decimals,
  money,
  allColumns,
  selectedTradeId,
  onSelect,
  onFocus,
}: {
  results: TradeResult<ArTrade>[];
  open: ArTrade[];
  times: number[];
  displayTz: string;
  decimals: number;
  money: Money;
  allColumns: boolean;
  selectedTradeId?: number;
  onSelect: (trade: ArTrade) => void;
  onFocus: (id: number | null) => void;
}) {
  const px = (x: number | null) => (x == null ? '–' : x.toFixed(decimals));
  const rows = [
    ...open.map((t) => ({ t, r: null as TradeResult<ArTrade> | null })),
    ...[...results].reverse().map((r) => ({ t: r.trade, r })),
  ];
  if (!rows.length) return <Empty>No trades on the loaded candles. The Overview lists why setups were skipped.</Empty>;
  const OUT: Record<ArTrade['outcome'], string> = {
    target: 'Target',
    stop: 'Stop',
    breakeven: 'Breakeven',
    trail: 'Trailing stop',
    time: 'End of day',
    open: 'Open',
  };
  const columns = ['Entry time', 'Side', 'Location', 'Result', 'Net after costs'];
  if (allColumns) {
    columns.push('Trade #', 'Net R', 'Entry', 'Stop', 'Target', 'Exit time', 'Exit', 'Points', 'Confirmation', 'Gamma', 'Warnings');
  }
  return (
    <table className="w-full" onMouseLeave={() => onFocus(null)}>
      <thead>
        <tr>
          {columns.map((column) => (
            <th
              key={column}
              scope="col"
              className={`${th} whitespace-nowrap ${column === 'Net after costs' ? 'text-right' : 'text-left'}`}
            >
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(({ t, r }) => (
          <tr
            key={t.id}
            className={`cursor-pointer border-t border-[#1e222d] hover:bg-[#1e222d] ${selectedTradeId === t.id ? 'bg-[#1e222d]' : ''}`}
            onMouseEnter={() => onFocus(t.id)}
            onClick={() => onSelect(t)}
          >
            <td className={td}>
              <button
                type="button"
                aria-label={`Review trade ${t.id}, ${t.dir}, ${when(times[t.entryIndex])}`}
                aria-pressed={selectedTradeId === t.id}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelect(t);
                }}
                className={selectedTradeId === t.id ? 'font-semibold text-[#7ea4ff]' : 'hover:underline'}
              >
                {when(times[t.entryIndex])}
              </button>
            </td>
            <td className={td} style={{ color: t.dir === 'long' ? UP : DOWN }}>
              {t.dir === 'long' ? 'Long' : 'Short'}
            </td>
            <td className={`${td} whitespace-nowrap`}><LocationTag source={t.source} location={t.location} /><CounterTag against={t.against} /><ValueBiasTag bias={t.valueBias} /><MtfBiasTag bias={t.mtfBias} /></td>
            <td className={td}>{OUT[t.outcome]}</td>
            <td className={`${td} text-right font-medium`} style={{ color: r ? tone(r.net) : MUTED }}>
              {r ? money(r.net) : '–'}
            </td>
            {allColumns && (
              <>
                <td className={td}>{t.id}</td>
                <td className={td} style={{ color: r ? tone(r.netR) : MUTED }}>
                  {r ? `${r.netR >= 0 ? '+' : '−'}${Math.abs(r.netR).toFixed(2)}` : '–'}
                </td>
                <td className={td}>{px(t.entry)}</td>
                <td className={td}>{px(t.stop)}</td>
                <td className={td}>{px(t.target)}</td>
                <td className={td}>{t.exitIndex != null ? when(times[t.exitIndex]) : '–'}</td>
                <td className={td}>{px(t.exit)}</td>
                <td className={td} style={{ color: r ? tone(r.grossPts) : MUTED }}>
                  {r ? `${r.grossPts >= 0 ? '+' : '−'}${Math.abs(r.grossPts).toFixed(2)}` : '–'}
                </td>
                <td
                  className={`${td} text-[#787b86]`}
                  title={[
                    t.flow
                      ? `Absorption ${t.flow.volRatio.toFixed(1)}× usual volume, delta flip ${Math.round(t.flow.flipShare * 100)}% of volume, from ${t.flow.source === 'ticks' ? 'recorded ticks' : 'a footprint estimated from 1-minute bars'}`
                      : 'Order flow',
                    t.stack === 'zone' ? 'Filled in a stacked-imbalance zone' : '',
                    t.stack === 'none' ? 'No stacked-imbalance zone at the fill' : '',
                    t.stack === 'no data' ? 'No footprint data to check for stacked imbalances at the fill' : '',
                  ].filter(Boolean).join('\n')}
                >
                  {`order flow${t.flow && t.flow.source !== 'ticks' ? ' (est.)' : ''}`}
                  {t.entryRule === 'lvn' ? ' · LVN' : t.entryRule === 'poc' ? ' · POC (k41n)' : ''}
                </td>
                <td
                  className={td}
                  style={{ color: t.gamma ? (t.gamma.regime === 'positive' ? UP : DOWN) : MUTED }}
                  title={
                    t.gamma
                      ? `${(t.gamma.zone ?? t.gamma.regime).replace(/^./, (c) => c.toUpperCase())}${(t.gamma.zone ?? '').includes('transition') ? '' : ' gamma'}: ${
                          t.gamma.flip != null ? `price ${t.gamma.regime === 'positive' ? 'above' : 'below'} the flip ${px(t.gamma.flip)}` : 'no flip in range, net GEX sign'
                        }${t.gamma.scope === 'nearest' ? ' (nearest expiry)' : ''}. Snapshot ${when(wallClock(t.gamma.asOf, displayTz))}${
                          t.gamma.fresh === false ? ' (too old for levels)' : ''
                        }.${t.gamma.at ? ` Taken at the gamma level ${t.gamma.at}.` : ''}${
                          t.gamma.level
                            ? t.gamma.at
                              ? ` Target: ${t.gamma.level}.`
                              : ` Target moved from the leg's end ${px(t.gamma.legTarget)} to ${t.gamma.level}.`
                            : ''
                        }`
                      : 'No gamma snapshot covers this trade (recording started 2026-11-14)'
                  }
                >
                  {t.gamma ? `${t.gamma.regime === 'positive' ? '+' : '−'}${t.gamma.at ? ` @${t.gamma.at}` : ''}${t.gamma.level ? ` → ${t.gamma.level}` : ''}` : '–'}
                </td>
                <td className={`${td} max-w-[280px] truncate text-[#787b86]`} title={t.warnings.join('\n')}>
                  {t.warnings.length ? t.warnings.map((w) => w.split(':')[0]).join(', ') : ''}
                </td>
              </>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function CostsForm({
  costs,
  onChange,
  contract,
  price,
  money,
  gross,
}: {
  costs: CostCfg;
  onChange: (patch: Partial<CostCfg>) => void;
  contract?: ContractInfo;
  price: number;
  money: Money;
  gross: ReturnType<typeof arSummary>;
}) {
  const spec = contractSpec(costs, contract);
  const { ins } = spec;
  // NSE futures and NSE stocks: lots of a size, a flat brokerage per order and the exchange's levies
  const nse = ins.id === 'NSEFUT' || ins.id === 'NSEEQ';
  const c = roundTripCost(costs, 'long', price, price, contract);
  const pct = (x: number) => `${+(x * 100).toFixed(5)}%`;
  const parts: [string, number][] = nse
    ? [
        ['Slippage', c.slippage],
        ['Brokerage', c.commission],
        ['STT (sell side)', c.stt],
        ['Exchange charge', c.exchange],
        ['SEBI fee', c.sebi],
        ['Stamp duty (buy side)', c.stamp],
        ['GST', c.gst],
      ]
    : [
        ['Slippage', c.slippage],
        ['Commission + fees', c.commission],
      ];
  return (
    <div className="flex flex-wrap gap-x-10 p-3">
      <div className="w-[340px]">
        <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
          Contract
          <select
            value={costs.instrument}
            onChange={(e) => onChange({ instrument: e.target.value, commission: null, lot: null })}
            className="w-48 rounded border border-[#363a45] bg-[#131722] px-2 py-1 text-[#d1d4dc] outline-none focus:border-[#2962ff]"
          >
            {INSTRUMENTS.map((i) => (
              <option key={i.id} value={i.id}>
                {i.label}
              </option>
            ))}
          </select>
        </label>
        <NumberField
          label={nse ? 'Lots' : 'Contracts'}
          value={costs.contracts}
          min={1}
          onChange={(n) => onChange({ contracts: Math.round(n) })}
        />
        {nse || ins.id === 'custom' ? (
          <NumberField
            label={nse ? `Lot size (units)${contract?.lotSize && costs.lot == null ? ' · from the contract' : ''}` : 'Units'}
            value={spec.pointValue}
            min={1}
            onChange={(n) => onChange({ lot: Math.round(n) })}
          />
        ) : null}
        <NumberField
          label={nse ? 'Brokerage per order (₹)' : `Commission + fees per side${ins.currency ? ` (${ins.currency})` : ''}`}
          value={spec.commission}
          min={0}
          onChange={(n) => onChange({ commission: n })}
        />
        <NumberField
          label="Slippage per side (ticks)"
          value={costs.slipTicks}
          min={0}
          onChange={(n) => onChange({ slipTicks: n })}
        />
        <button
          type="button"
          onClick={() => onChange({ ...COST_DEFAULTS, instrument: costs.instrument, lot: null })}
          className="mt-1 text-[12px] text-[#7ea4ff] hover:underline"
        >
          Reset to defaults
        </button>
      </div>
      <div className="max-w-[460px] text-[12px] leading-relaxed text-[#b2b5be]">
        <p>
          Every trade pays these on the way in and on the way out, whether it hit the target or the stop. One round
          trip{price ? ` at ${price.toLocaleString('en-US')}` : ''}: <b className="text-white">{money(c.total, false)}</b> (
          {costPoints(costs, price, contract).toFixed(2)} points).
        </p>
        <table className="mt-1">
          <tbody>
            {parts.map(([k, v]) => (
              <tr key={k}>
                <td className="pr-6">{k}</td>
                <td className="text-right tabular-nums">{money(v, false)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {gross.trades > 0 && (
          <details className="mt-2">
            <summary className="cursor-pointer text-[#d1d4dc]">Totals before costs</summary>
            <p className="pl-3 tabular-nums">
              {gross.trades} closed · {Math.round((100 * gross.wins) / gross.trades)}% won ·{' '}
              {gross.points > 0 ? '+' : ''}{gross.points.toFixed(2)} points · median {gross.medianR?.toFixed(2)}R · avg {gross.avgR?.toFixed(2)}R
            </p>
          </details>
        )}
        <p className="mt-2 text-[#787b86]">
          {nse ? (
            <>
              Lot {spec.pointValue} units, price step ₹{spec.tick}
              {contract?.lotSize ? ' (from the exchange’s contract list)' : ' (no contract data: set the lot size)'}.
              Rates since 1 April 2026: STT {pct(ins.levies!.sttSell)} of the sell value (it was 0.02 % before the
              2026 budget), exchange {pct(ins.levies!.exchange)} a side, SEBI ₹10 a crore, stamp duty{' '}
              {pct(ins.levies!.stampBuy)} of the buy value, GST 18 % on brokerage + exchange + SEBI. Brokerage is your
              broker&apos;s (₹20 an order at most discount brokers).
            </>
          ) : (
            <>
              One {ins.id === 'custom' ? 'unit' : ins.id} point is worth {spec.pointValue} {ins.currency} per contract;
              the price step is {spec.tick}. Default fees approximate IBKR&apos;s all-in rate (commission, exchange and
              regulatory fees).
            </>
          )}{' '}
          Slippage of one tick a side is the minimum this repo assumes; stop orders in a fast market usually lose more.
        </p>
      </div>
    </div>
  );
}
