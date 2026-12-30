'use client';

import { useEffect, useState } from 'react';
import { DISPLAY_TZ_CHOICES, type DisplayTzSetting, localTz } from '../../lib/tv/display-tz';
import { FooterPopover } from './footer-popover';
import { HistoryChip } from './history-chip';
import { Icons } from './icons';
import { TicksChip } from './ticks-chip';

const QUICK_RANGES = {
  '1D': '1 day',
  '5D': '5 days',
  '1M': '1 month',
} as const;
const RANGE_LABELS = {
  ...QUICK_RANGES,
  '3M': '3 months',
  '6M': '6 months',
  YTD: 'Year to date',
  '1Y': '1 year',
  '5Y': '5 years',
  All: 'All history',
} as const;
const RANGES = Object.keys(RANGE_LABELS) as RangeId[];
export type RangeId = keyof typeof RANGE_LABELS;

const PRICE_SCALES = [
  { id: 'linear', label: 'Linear' },
  { id: 'log', label: 'Logarithmic' },
  { id: 'percent', label: 'Percentage' },
] as const;
export type PriceScale = (typeof PRICE_SCALES)[number]['id'];

interface Props {
  /** Chart symbol: Yahoo futures (NQ=F …) get the saved-history chip, NSE futures and stocks the tick-recorder chip. */
  symbol: string;
  paperOpen: boolean;
  onPaper: () => void;
  testerOpen: boolean;
  onTester: () => void;
  onRange: (r: RangeId) => void;
  /** Zone the axis and clock are drawn in. */
  timeZone: string;
  /** The symbol's exchange zone (for the menu's "Exchange" row). */
  exchangeTz: string;
  tzSetting: DisplayTzSetting;
  onTz: (v: DisplayTzSetting) => void;
  /** Unix seconds when the latest candle closes. */
  lastBarEnd: number | null;
  /** ms epoch of the last successful data pull. */
  updatedAt: number | null;
  /** An expired contract, drawn from its recorded candles: nothing newer will come, so it is not refreshed. */
  expired: boolean;
  loadStatus: 'loading' | 'ok' | 'error';
  intervalSecs: number;
  refreshIntervalMs: number;
  live: boolean;
  priceScale: PriceScale;
  onPriceScale: (scale: PriceScale) => void;
  auto: boolean;
  onAuto: () => void;
}

const b = (active = false) =>
  `rounded px-2 py-1 text-[12px] font-medium transition-colors ${
    active ? 'bg-[#2a2e39] text-[#2962ff]' : 'text-[#b2b5be] hover:bg-[#2a2e39] hover:text-white'
  }`;

function offsetLabel(timeZone: string): string {
  try {
    const part = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' })
      .formatToParts(new Date())
      .find((x) => x.type === 'timeZoneName')?.value;
    return part?.replace('GMT', 'UTC') ?? timeZone;
  } catch {
    return timeZone;
  }
}

export function BottomBar(p: Props) {
  const [now, setNow] = useState('');
  const scaleLabel = `Scale: ${PRICE_SCALES.find(({ id }) => id === p.priceScale)!.label}`;
  useEffect(() => {
    const tick = () => {
      try {
        setNow(
          new Intl.DateTimeFormat('en-GB', {
            timeZone: p.timeZone,
            hour12: false,
            timeStyle: 'medium',
          }).format(new Date()),
        );
      } catch {
        setNow('');
      }
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [p.timeZone]);

  return (
    <div className="scrollbar-none flex h-9 shrink-0 items-center gap-0.5 overflow-x-auto border-t border-[#2a2e39] bg-[#131722] px-2 [&>*]:shrink-0">
      <button
        type="button"
        className={`${b(p.paperOpen)} border border-[#363a45] sm:mr-2`}
        onClick={p.onPaper}
        aria-label="Paper Trading"
        title="Paper trading: practise with a simulated account on this chart"
      >
        Paper<span className="hidden sm:inline"> Trading</span>
      </button>
      <button
        type="button"
        className={`${b(p.testerOpen)} border border-[#363a45] sm:mr-2`}
        onClick={p.onTester}
        aria-label="Strategy Tester"
        title="Strategy Tester: the AR Strategy's trades on this chart, after costs"
      >
        <span className="hidden sm:inline">Strategy </span>Tester
      </button>
      <div className="hidden gap-0.5 sm:flex">
        {(Object.keys(QUICK_RANGES) as (keyof typeof QUICK_RANGES)[]).map((r) => (
          <button key={r} type="button" className={b()} onClick={() => p.onRange(r)}>
            {r}
          </button>
        ))}
      </div>
      <FooterPopover
        label={<><span className="sm:hidden">Ranges</span><span className="hidden sm:inline">More ranges</span></>}
        description="More ranges"
        maxWidth={174}
      >
        {(close) => (
          <div className="-m-2">
            {RANGES.map((r) => (
              <button
                key={r}
                type="button"
                className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left hover:bg-[#2a2e39] focus-visible:bg-[#2a2e39] ${r in QUICK_RANGES ? 'sm:hidden' : ''}`}
                onClick={() => {
                  p.onRange(r);
                  close();
                }}
              >
                <span>{RANGE_LABELS[r]}</span>
                <span aria-hidden="true" className="text-[#9598a1]">{r}</span>
              </button>
            ))}
          </div>
        )}
      </FooterPopover>
      <FooterPopover label={scaleLabel} description={scaleLabel} maxWidth={174}>
        {(close) => (
          <div className="-m-2">
            {PRICE_SCALES.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                aria-pressed={p.priceScale === id}
                onClick={() => {
                  p.onPriceScale(id);
                  close();
                }}
                className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left hover:bg-[#2a2e39] focus-visible:bg-[#2a2e39]"
              >
                {label}
                {p.priceScale === id && <span aria-hidden="true" className="text-[#a3baff]"><Icons.check size={14} /></span>}
              </button>
            ))}
            <div className="mt-1 border-t border-[#363a45] pt-1">
              <button
                type="button"
                aria-description={p.auto ? 'Auto-fit is on' : 'The price range is set manually'}
                onClick={() => {
                  p.onAuto();
                  close();
                }}
                className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left hover:bg-[#2a2e39] focus-visible:bg-[#2a2e39]"
              >
                Auto-fit prices
                <span aria-hidden="true" className="text-[#9598a1]">{p.auto ? 'On' : 'Manual'}</span>
              </button>
            </div>
          </div>
        )}
      </FooterPopover>
      <div className="flex-1" />
      <Freshness
        lastBarEnd={p.lastBarEnd}
        updatedAt={p.updatedAt}
        expired={p.expired}
        loadStatus={p.loadStatus}
        intervalSecs={p.intervalSecs}
        refreshIntervalMs={p.refreshIntervalMs}
        live={p.live}
      />
      <TicksChip symbol={p.symbol} />
      <HistoryChip symbol={p.symbol} />
      <TzMenu now={now} {...p} />
    </div>
  );
}

const ago = (secs: number) =>
  secs < 90
    ? `${Math.max(0, Math.round(secs))}s`
    : secs < 5400
      ? `${Math.round(secs / 60)}m`
      : `${(secs / 3600).toFixed(1)}h`;

function Freshness({
  lastBarEnd,
  updatedAt,
  expired,
  loadStatus,
  intervalSecs,
  refreshIntervalMs,
  live,
}: Pick<Props, 'lastBarEnd' | 'updatedAt' | 'expired' | 'loadStatus' | 'intervalSecs' | 'refreshIntervalMs' | 'live'>) {
  const now = Date.now();
  const pullAge = updatedAt == null ? null : (now - updatedAt) / 1000;
  const candleAge = lastBarEnd == null ? null : now / 1000 - lastBarEnd;
  const late = !expired && pullAge != null && pullAge > Math.max(15, (3 * refreshIntervalMs) / 1000);
  const older = candleAge != null && candleAge > Math.max(300, intervalSecs);
  let label = 'Data current';
  let color = '#089981';
  if (!live) {
    label = 'Replay data';
    color = '#7ea4ff';
  } else if (loadStatus === 'error') {
    label = 'Data unavailable';
    color = '#f23645';
  } else if (loadStatus === 'loading') {
    label = 'Loading candles';
    color = '#9598a1';
  } else if (expired) {
    label = 'Recorded candles';
    color = '#7ea4ff';
  } else if (late) {
    label = 'Refresh delayed';
    color = '#ffb74d';
  } else if (candleAge == null || pullAge == null || older) {
    label = candleAge == null ? 'No candles' : pullAge == null ? 'Awaiting refresh' : `Last candle ${ago(candleAge)} ago`;
    color = '#9598a1';
  }

  return (
    <FooterPopover
      label={<><span className="sm:hidden">Data</span><span className="hidden sm:inline">{label}</span></>}
      description={`Chart data: ${label}`}
      color={color}
    >
      <p className="font-medium sm:hidden">{label}</p>
      <dl className="space-y-1 tabular-nums">
        <div className="flex justify-between gap-2">
          <dt className="text-[#b2b5be]">Last successful pull</dt>
          <dd>{!live ? 'Paused in replay' : pullAge == null ? 'None yet' : `${ago(pullAge)} ago`}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-[#b2b5be]">Latest candle</dt>
          <dd>
            {candleAge == null ? 'None loaded' : !live ? 'At replay position'
              : candleAge < 0 ? `Closes in ${ago(-candleAge)}` : `Closed ${ago(candleAge)} ago`}
          </dd>
        </div>
      </dl>
      {live && loadStatus === 'ok' && (
        <p className="text-[#b2b5be]">
          {expired
            ? 'This contract has expired: these are the candles recorded while it traded.'
            : late
            ? 'No recent refresh succeeded. Refresh checks pause while the chart tab is hidden.'
            : 'A recent pull can still return an older candle between sessions or when the data provider is behind.'}
        </p>
      )}
    </FooterPopover>
  );
}

/** TradingView's bottom-right clock: shows the chart's time zone, click to change it (shared by every pane). */
function TzMenu(p: { now: string; timeZone: string; exchangeTz: string; tzSetting: DisplayTzSetting; onTz: (v: DisplayTzSetting) => void }) {
  const zoneOf = (id: DisplayTzSetting) => (id === 'exchange' ? p.exchangeTz : id === 'local' ? localTz() : id);
  const clock = `${p.now} ${offsetLabel(p.timeZone)}`.trim();
  return (
    <FooterPopover
      label={<><span className="sm:hidden">Time zone</span><span className="hidden tabular-nums sm:inline">{clock}</span></>}
      description={`Time zone, ${clock}`}
      maxWidth={240}
    >
      {(close) => (
        <div className="-m-2">
          {DISPLAY_TZ_CHOICES.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={p.tzSetting === c.id}
              className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left hover:bg-[#2a2e39] ${
                p.tzSetting === c.id ? 'text-[#a3baff]' : 'text-[#d1d4dc]'
              }`}
              onClick={() => {
                p.onTz(c.id);
                close();
              }}
            >
              <span>{c.label}</span>
              <span className="shrink-0 text-[#9598a1]">{offsetLabel(zoneOf(c.id))}</span>
            </button>
          ))}
          <p className="mx-2 mt-1 border-t border-[#363a45] pb-1 pt-2 text-[11px] text-[#b2b5be]">
            The time axis and crosshair use this zone. Sessions use the exchange’s zone.
          </p>
        </div>
      )}
    </FooterPopover>
  );
}
