'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  type ArStrategyCfg,
  type ArStrategyResult,
  type ArTrade,
  STEPS,
  arStrategyDefaults,
  arSummary,
} from '../../lib/tv/ar-strategy';
import { usePanelHeight } from './panel-height';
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
  tradeOverlap,
  tradeResults,
} from '../../lib/tv/strategy-tester';
import { wallClock } from '../../lib/tv/timeframes';
import { FooterPopover } from './footer-popover';
import { ArStrategyFields, NumberField } from './indicator-dialog';

/**
 * Strategy Tester (bottom panel, like TradingView's): the AR Strategy's trades on the loaded candles, after costs.
 * Overview · Trades (click to jump the chart) · Compare (re-run with settings changed, side by side) · Costs.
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
  /** Run the strategy on the same candles with other settings. */
  runVariant: (arStrat: Partial<ArStrategyCfg>) => ArStrategyResult | null;
  onCfg: (cfg: IndicatorCfg) => void;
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

export type StrategyTesterTab = 'overview' | 'trades' | 'compare' | 'costs';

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

/** Plain-word names of the strategy settings, for "what changed" in Compare. */
const SETTING: Record<keyof ArStrategyCfg, string> = {
  entry: 'Entry',
  entryWait: 'Order waits',
  windowStart: 'Window from',
  windowEnd: 'Window to',
  flatAt: 'Flat by',
  minRR: 'Min reward ÷ risk',
  swingMult: 'Swing size',
  confirmWithin: 'Confirm within',
  stopBuffer: 'Stop buffer',
  allowWarnings: 'Take warned setups',
  requireOutsideValue: 'Zone outside value',
  requireStack: 'Fill in a stacked-imbalance zone',
  absorbVol: 'Absorption volume ×',
  flipShare: 'Delta flip share',
  flipVsAgg: 'Tree: flip delta ≥ × failed aggression',
  flipPastAgg: 'Tree: flip closes past the failed candle',
  rangeShare: 'Range: buying after the low ≥ × selling into it',
  rangePast: 'Range: close past the low candle',
  continuation: 'Continuation entry (stacked imbalance)',
  contRows: 'Continuation: stack rows',
  contClose: 'Continuation: stack candle close (share of range)',
  contWithin: 'Continuation: retest within (candles)',
  contEntry: 'Continuation: entry',
  contHold: 'Continuation: retest must hold',
  contSignal: 'Continuation: aggression read',
  contBigX: 'Continuation: big trade (× median 1 s volume)',
  flowRule: 'Order-flow rule',
  footprint: 'Footprint that confirms',
  absorbAt: 'Absorption candle',
  zone: 'Zone',
  gamma: 'Gamma',
  gammaScope: 'Gamma read from',
  gammaBand: 'Gamma level band (× ATR)',
  gammaFresh: 'Gamma snapshot max age (min)',
  gammaStack: 'Stacked strike labels',
  gammaCounter: 'Against the 4h trend at a gamma level',
  gammaPlan: 'Key gamma levels per day',
  gammaPositiveTarget: 'Positive-gamma target',
  valueRows: 'Value-area rows',
  envWindow: 'Environment window (1h candles)',
  envWindow4h: 'Environment window (4h candles)',
  sessionLegs: "Swings start in today's session",
  trendRule: '1h trend rule',
  legRule: 'Intraday leg',
  envRule: 'Market read',
  chopRule: 'Choppy read',
  compress: 'Choppy below (× usual range)',
  chopVolume: 'Choppy also needs volume below (× usual)',
  breakHolds: 'A 4h break holds until a new swing',
  equalSwings: 'Equal highs / lows within (× ATR)',
  minVolume: 'Low volume below (× usual for the time)',
  sideways: 'Sideways market',
  sidewaysWhen: 'Sideways means',
  range: 'Range',
  rangeDays: 'Week range (days)',
  legTrades: 'Trades per week range',
  breakeven: 'Breakeven after',
  breakevenUnit: 'Breakeven unit',
  breakevenRule: 'Breakeven when',
  breakevenCosts: 'Breakeven covers charges',
  breakevenExtraR: 'Breakeven profit cushion (R)',
  targetR: 'Fixed target (R)',
  targetCap: 'Fixed target only when nearer',
  runner: 'Run past the target',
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
            : v === 'fib'
              ? '0.705–0.886'
              : v === 'decoder'
                ? 'decoder (fitted)'
                : v === 'targets'
                  ? 'take profit at gamma levels'
                  : String(v);

function changes(defaults: ArStrategyCfg, a: Partial<ArStrategyCfg> | undefined, b: Partial<ArStrategyCfg>) {
  const fa = { ...defaults, ...a };
  const fb = { ...defaults, ...b };
  return (Object.keys(SETTING) as (keyof ArStrategyCfg)[])
    .filter((k) => fa[k] !== fb[k])
    .map((k) => `${SETTING[k]} ${settingText(k, fa[k])} → ${settingText(k, fb[k])}`);
}

export function StrategyTesterPanel(p: Props) {
  const { tab, onTab } = p;
  const [allTradeColumns, setAllTradeColumns] = useState(false);
  const panel = usePanelHeight({ key: 'tv:testerHeight', initial: 300, label: 'the strategy tester' });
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

  const results = useMemo(() => (p.result ? tradeResults(p.result.trades, costs, p.contract) : []), [p.result, costs, p.contract]);
  const stats = useMemo(() => testerStats(results), [results]);
  const open = p.result?.trades.filter((t) => t.outcome === 'open') ?? [];

  // Compare: B starts as a copy of the chart's settings.
  const [b, setB] = useState<Partial<ArStrategyCfg> | null>(() => tab === 'compare' ? { ...p.cfg?.arStrat } : null);
  useEffect(() => {
    if (tab === 'compare') setB((current) => current ?? { ...p.cfg?.arStrat });
  }, [tab, p.cfg?.arStrat]);
  const { runVariant } = p;
  const bResult = useMemo(() => (tab === 'compare' && b ? runVariant(b) : null), [tab, b, runVariant]);
  const bResults = useMemo(() => (bResult ? tradeResults(bResult.trades, costs, p.contract) : []), [bResult, costs, p.contract]);
  const bStats = useMemo(() => testerStats(bResults), [bResults]);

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
      : `${ins.id} × ${costs.contracts}`;
  const price = p.price ?? 0;

  const tabBtn = (t: StrategyTesterTab, label: string, n?: number) => (
    <button
      type="button"
      onClick={() => {
        onTab(t);
        if (t === 'compare' && !b) setB({ ...p.cfg?.arStrat });
      }}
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
    if (tab === 'compare' && b)
      return (
        <Compare
          a={stats}
          b={bStats}
          aTrades={p.result.trades}
          bTrades={bResult?.trades ?? []}
          changed={changes(arStrategyDefaults(p.timeZone), p.cfg.arStrat, b)}
          money={money}
          editor={
            <ArStrategyFields
              cfg={{ ...p.cfg, arStrat: b }}
              timeZone={p.timeZone}
              baseline={{ cfg: p.cfg.arStrat, label: 'changed vs chart' }}
              onChange={(c) => setB({ ...(c.arStrat ?? {}) })}
            />
          }
          onReset={() => setB({ ...p.cfg?.arStrat })}
          onUse={() => {
            if (p.cfg) p.onCfg({ ...p.cfg, arStrat: { ...b } });
          }}
        />
      );
    return <Overview stats={stats} result={p.result} results={results} money={money} />;
  };

  return (
    <div
      className="relative flex shrink-0 flex-col border-t border-[#2a2e39] bg-[#131722]"
      style={{ height: panel.height }}
      data-tv-ui
      role="region"
      aria-label="Strategy Tester"
    >
      {panel.handle}
      <div className="flex shrink-0 items-center border-b border-[#2a2e39]">
        <nav aria-label="Strategy Tester views" className="scrollbar-none flex min-w-0 flex-1 items-center overflow-x-auto [&>*]:shrink-0">
          <span className="hidden whitespace-nowrap px-3 text-[13px] font-semibold text-white sm:inline">AR Strategy</span>
          {tabBtn('overview', 'Overview')}
          {tabBtn('trades', 'Trades', results.length + open.length)}
          {tabBtn('compare', 'Compare')}
          {tabBtn('costs', 'Costs')}
        </nav>
        {p.result && tab !== 'compare' ? (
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
  const columns = ['Entry time', 'Side', 'Result', 'Net after costs'];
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
                  {t.entryRule === 'lvn' ? ' · LVN' : ''}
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
  const nse = ins.id === 'NSEFUT';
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

function Compare({
  a,
  b,
  aTrades,
  bTrades,
  changed,
  money,
  editor,
  onReset,
  onUse,
}: {
  a: TesterStats;
  b: TesterStats;
  aTrades: ArTrade[];
  bTrades: ArTrade[];
  changed: string[];
  money: Money;
  editor: React.ReactNode;
  onReset: () => void;
  onUse: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const overlap = useMemo(() => tradeOverlap(aTrades, bTrades), [aTrades, bTrades]);
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const r = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2)}R`;
  const show = (s: TesterStats, label: string) =>
    label === 'Trades' || (label === 'Net without the best 3' ? s.trades > 3 : s.trades > 0);
  type Metric = [label: string, get: (s: TesterStats) => number, format: (x: number) => string, colorChange: boolean];
  const headline: Metric[] = [
    ['Net after costs', (s) => s.net, (x) => money(x), true],
    ['Median / trade', (s) => s.medianNet, (x) => money(x), true],
    ['Max drawdown', (s) => -s.maxDrawdown, (x) => money(x), true],
    ['Trades', (s) => s.trades, (x) => String(x), false],
    ['Win rate', (s) => s.winRate, pct, false],
  ];
  const details: Metric[] = [
    ['Average / trade', (s) => s.avgNet, (x) => money(x), true],
    ['Median R', (s) => s.medianR, r, true],
    ['Net without the best 3', (s) => s.netWithoutTop3, (x) => money(x), true],
  ];
  const rows = showDetails ? [...headline, ...details] : headline;
  const secondaryButton = 'rounded border border-[#363a45] px-2 py-1 text-[12px] text-[#d1d4dc] hover:bg-[#1e222d]';
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[#1e222d] px-3 py-1.5">
        <button
          type="button"
          aria-expanded={editing}
          aria-controls="tester-variant-settings"
          onClick={() => setEditing(!editing)}
          className={secondaryButton}
        >
          {editing ? 'Hide settings' : 'Edit variant settings'}
        </button>
        {changed.length > 0 && (
          <>
            <button type="button" onClick={onReset} className={secondaryButton}>
              Reset variant
            </button>
            <button
              type="button"
              onClick={onUse}
              className="rounded bg-[#2962ff] px-2 py-1 text-[12px] font-medium text-white hover:bg-[#1e53e5]"
            >
              Use variant on chart
            </button>
          </>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col tv-scroll overflow-auto lg:flex-row lg:overflow-hidden">
        <div className="min-w-0 shrink-0 px-3 py-1.5 lg:flex-1 tv-scroll lg:overflow-auto">
          <p className="mb-1 text-[12px] text-[#b2b5be]">
            {changed.length > 0 ? changed.join(' · ') : 'The variant matches the chart settings.'}
          </p>
          <div className="tv-scroll overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  {['Metric', 'Chart (A)', 'Variant (B)', 'Change'].map((h) => (
                    <th key={h} scope="col" className={`${th} text-left`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(([label, get, format, colorChange]) => {
                  const showChart = show(a, label);
                  const showVariant = show(b, label);
                  const delta = get(b) - get(a);
                  let change = '–';
                  if (showChart && showVariant) {
                    if (delta === 0) change = 'Same';
                    else if (label === 'Trades') change = `${delta > 0 ? '+' : ''}${delta}`;
                    else if (label === 'Win rate') change = `${delta > 0 ? '+' : '−'}${Math.round(Math.abs(delta) * 100)} pts`;
                    else change = format(delta);
                  }
                  return (
                    <tr key={label} className="border-t border-[#1e222d]">
                      <th scope="row" className={`${td} text-left font-normal`}>
                        {label}
                      </th>
                      <td className={td}>{showChart ? format(get(a)) : '–'}</td>
                      <td className={td}>{showVariant ? format(get(b)) : '–'}</td>
                      <td className={td} style={{ color: showChart && showVariant && colorChange ? tone(delta) : undefined }}>
                        {change}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <button
            type="button"
            aria-expanded={showDetails}
            onClick={() => setShowDetails(!showDetails)}
            className="mt-1.5 py-1 text-[12px] text-[#7ea4ff] hover:underline"
          >
            {showDetails ? 'Fewer metrics' : 'More metrics and trade overlap'}
          </button>
          {showDetails && (
            <div className="pb-1">
              <p className="text-[12px] text-[#b2b5be]">
                Trades in both: {overlap.both} · Chart only: {overlap.onlyA.length} · Variant only: {overlap.onlyB.length}
              </p>
              <p className="mt-1 text-[11px] text-[#787b86]">
                A small trade sample can be noisy. Settings selected on these candles are tuned to this window.
              </p>
            </div>
          )}
        </div>
        <div
          id="tester-variant-settings"
          aria-label="Variant settings"
          role="region"
          hidden={!editing}
          className="shrink-0 border-t border-[#2a2e39] px-3 py-2 lg:w-[min(42%,560px)] tv-scroll lg:overflow-auto lg:border-l lg:border-t-0"
        >
          {editing && editor}
        </div>
      </div>
    </div>
  );
}
