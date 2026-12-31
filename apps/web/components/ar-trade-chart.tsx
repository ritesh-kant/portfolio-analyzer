'use client';

import { useEffect, useRef, useState } from 'react';
import {
  type AutoscaleInfo,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  LineStyle,
  type SeriesMarker,
  type SeriesType,
  type Time,
  type UTCTimestamp,
  type WhitespaceData,
  createChart,
  createSeriesMarkers,
} from 'lightweight-charts';
import type { ArTradeChartResponse } from '../lib/tv/ar-auto';
import type { FootprintCandle } from '../lib/tv/types';
import { DEFAULT_FOOTPRINT_SETTINGS, type FootprintData, FootprintView } from './tv/footprint-series';

/**
 * One AR auto trade, drawn from what the service recorded that session: 5-minute candles of the trade's day and the
 * day before, the footprint of every candle (recorded ticks where the service's feed covered the candle, else the
 * estimate from 1-minute candles: "est."), volume, the trade's entry / stop / target / stop moves / exit, and the
 * gamma levels as known when it was confirmed. TradingView's dark theme, like the /chart page.
 */

const IST = 19_800;
const TV = {
  background: '#131722',
  grid: 'rgba(42, 46, 57, 0.6)',
  border: '#2a2e39',
  text: '#b2b5be',
  crosshair: '#9598a1',
  label: '#363a45',
  up: '#089981',
  down: '#f23645',
  blue: '#2962ff',
  orange: '#ff9800',
  green: '#22c55e',
  white: '#d1d4dc',
  flip: '#22d3ee',
  wall: '#facc15',
  purple: '#ab47bc',
};
const FONT = '-apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif';
const CLEAR = 'rgba(0,0,0,0)';
/** Candles an open trade's chart starts with. */
const OPEN_CANDLES = 14;

/** Bar times are exchange UTC; the chart shows the IST wall clock, passed as if it were UTC. */
const wall = (t: number) => (t + IST) as UTCTimestamp;
const hhmm = (t: number) => new Date((t + IST) * 1000).toISOString().slice(11, 16);
const fmtAge = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);
const fmtVol = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(1)}K` : `${Math.round(v)}`);

function gammaStyle(name: string): { color: string; style: LineStyle; title: string } {
  if (name === 'gamma flip') return { color: TV.flip, style: LineStyle.Dashed, title: 'γ flip' };
  if (name === 'gamma wall') return { color: TV.wall, style: LineStyle.Dashed, title: 'γ wall' };
  if (name.startsWith('C')) return { color: TV.green, style: LineStyle.Dotted, title: `call wall ${name.slice(1)}` };
  return { color: TV.down, style: LineStyle.Dotted, title: `put wall ${name.slice(1)}` };
}

export function ArTradeChart({ data }: { data: ArTradeChartResponse }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [footprint, setFootprint] = useState(true);
  const [gamma, setGamma] = useState(true);
  const [fitAllLevels, setFitAllLevels] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  /** Full screen: the browser's own when it allows it, else a fixed overlay over the page. */
  const [full, setFull] = useState(false);
  useEffect(() => {
    const sync = () => {
      if (!document.fullscreenElement) setFull(false);
    };
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  useEffect(() => {
    if (!full) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.fullscreenElement) setFull(false);
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [full]);
  const toggleFull = () => {
    if (full) {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      setFull(false);
      return;
    }
    setFull(true);
    void wrapRef.current?.requestFullscreen?.().catch(() => undefined);
  };
  const parts = useRef<{
    fp: ISeriesApi<'Custom', Time, FootprintData | WhitespaceData<Time>>;
    candles: ISeriesApi<'Candlestick'>;
    markers: ISeriesMarkersPluginApi<Time>;
    lines: IPriceLine[];
    fitTradeTime: () => void;
  } | null>(null);
  /** What was in view when the chart was last taken down, to put it back for the same trade. */
  const inView = useRef<{ key: string; range: { from: number; to: number }; bars: number } | null>(null);
  const { trade, chart: c } = data;
  const bars = c.bars;
  const long = trade.dir === 'long';
  /** Index of the candle holding unix time `t`. */
  const candleOf = (t: number | null): number | null => {
    if (t == null || !bars.length) return null;
    let lo = 0;
    let hi = bars.length - 1;
    let best = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (bars[mid]!.time <= t) {
        best = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return best < 0 ? null : best;
  };

  // the chart: built once per trade
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !bars.length) return;
    const chart = createChart(host, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: TV.background },
        textColor: TV.text,
        fontSize: 11,
        fontFamily: FONT,
        attributionLogo: true,
        panes: { separatorColor: TV.border, enableResize: true },
      },
      grid: { vertLines: { color: TV.grid }, horzLines: { color: TV.grid } },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: TV.crosshair, style: LineStyle.Dashed, labelBackgroundColor: TV.label },
        horzLine: { color: TV.crosshair, style: LineStyle.Dashed, labelBackgroundColor: TV.label },
      },
      rightPriceScale: { borderColor: TV.border },
      timeScale: { borderColor: TV.border, timeVisible: true, secondsVisible: false, rightOffset: 3, minBarSpacing: 2, lockVisibleTimeRangeOnResize: true },
      localization: {
        timeFormatter: (t: Time) =>
          typeof t === 'number'
            ? new Date(t * 1000).toLocaleString('en-GB', { timeZone: 'UTC', weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
            : String(t),
      },
    });
    const view = new FootprintView();
    view.setChart(chart);
    view.setSettings({ ...DEFAULT_FOOTPRINT_SETTINGS, showDelta: true });
    const fp = chart.addCustomSeries(view, { priceLineVisible: false, lastValueVisible: false }, 0);
    const candles = chart.addSeries(CandlestickSeries, {
      priceLineVisible: false,
      lastValueVisible: false,
      borderVisible: false,
      priceFormat: { type: 'price', precision: 2, minMove: 0.05 },
    });
    candles.priceScale().applyOptions({ scaleMargins: { top: 0.08, bottom: 0.08 } });
    candles.setData(bars.map((b) => ({ time: wall(b.time), open: b.open, high: b.high, low: b.low, close: b.close })));
    const markers = createSeriesMarkers(candles as unknown as ISeriesApi<SeriesType, Time>, []);
    const timeScale = chart.timeScale();
    const first = candleOf(trade.confirmTime) ?? bars.length - 1;
    const open = trade.status === 'open';
    const last = (open ? bars.length - 1 : candleOf(trade.exitTime ?? trade.entryTime ?? trade.confirmTime)) ?? first;
    const fitTradeTime = () => {
      const from = Math.max(-1, Math.min(first, last) - 3);
      timeScale.setVisibleLogicalRange({
        // an open trade is about now: its latest candles, few enough to read their footprint; the entry is a scroll away
        from: open ? Math.max(from, last - OPEN_CANDLES) : from,
        to: Math.min(bars.length + 2, Math.max(first, last) + 3),
      });
    };
    // an open trade is read again as it runs, which draws the chart anew: stay where the user had it
    const kept = inView.current?.key === trade.key ? inView.current : null;
    const place = () => {
      if (!kept) return fitTradeTime();
      // looking at the newest candle: follow it
      const moved = kept.range.to >= kept.bars - 1 ? bars.length - kept.bars : 0;
      timeScale.setVisibleLogicalRange({ from: kept.range.from + moved, to: kept.range.to + moved });
    };
    // On mobile the chart starts inside the hidden trade detail. Fit when the pane first receives a width.
    const fitWhenVisible = (width: number) => {
      if (width <= 0) return;
      timeScale.unsubscribeSizeChange(fitWhenVisible);
      place();
    };
    parts.current = { fp, candles, markers, lines: [], fitTradeTime };
    chart.subscribeCrosshairMove((p) => setHover(p.logical == null ? null : Math.round(p.logical)));
    if (timeScale.width() > 0) place();
    else timeScale.subscribeSizeChange(fitWhenVisible);
    // until the chart has drawn once its range is not the one asked for: nothing worth keeping
    let drawn = false;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        drawn = true;
      });
    });
    return () => {
      timeScale.unsubscribeSizeChange(fitWhenVisible);
      cancelAnimationFrame(frame);
      const range = drawn && timeScale.width() > 0 ? timeScale.getVisibleLogicalRange() : null;
      if (range) inView.current = { key: trade.key, range: { from: range.from, to: range.to }, bars: bars.length };
      chart.remove();
      parts.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  // footprint on/off: the footprint series draws the candles itself; the plain candles then only carry the markers
  useEffect(() => {
    const p = parts.current;
    if (!p) return;
    p.fp.setData(footprint ? bars.map((b, i) => ({ time: wall(b.time), open: b.open, high: b.high, low: b.low, close: b.close, fp: c.footprints[i] ?? null })) : []);
    p.candles.applyOptions(
      footprint
        ? { upColor: CLEAR, downColor: CLEAR, wickUpColor: CLEAR, wickDownColor: CLEAR }
        : { upColor: TV.up, downColor: TV.down, wickUpColor: TV.up, wickDownColor: TV.down },
    );
  }, [footprint, data, bars, c.footprints]);

  const fittedGamma = fitAllLevels && gamma ? data.gamma?.levels : undefined;
  useEffect(() => {
    const p = parts.current;
    if (!p) return;
    if (fitAllLevels) {
      const prices = [
        trade.entry ?? trade.limit, trade.stop, trade.stopNow, trade.target, trade.exit,
        ...trade.stopMoves.map((move) => move.price),
        ...(fittedGamma ?? []).map((level) => level.price),
      ].filter((price): price is number => price != null && Number.isFinite(price));
      p.candles.applyOptions({
        autoscaleInfoProvider: (original: () => AutoscaleInfo | null) => {
          const base = original();
          if (!base?.priceRange || !prices.length) return base;
          return {
            ...base,
            priceRange: {
              minValue: Math.min(base.priceRange.minValue, ...prices),
              maxValue: Math.max(base.priceRange.maxValue, ...prices),
            },
          };
        },
      });
    } else {
      p.candles.applyOptions({ autoscaleInfoProvider: undefined });
    }
    p.candles.priceScale().setAutoScale(true);
  }, [data, trade, fitAllLevels, fittedGamma]);

  // the trade's levels, its markers and the gamma levels
  useEffect(() => {
    const p = parts.current;
    if (!p) return;
    for (const l of p.lines) p.candles.removePriceLine(l);
    p.lines = [];
    const line = (price: number, color: string, title: string, style = LineStyle.Solid, width: 1 | 2 = 1) =>
      p.lines.push(p.candles.createPriceLine({ price, color, title, lineStyle: style, lineWidth: width, axisLabelVisible: true }));
    if (trade.entry != null) line(trade.entry, TV.blue, `Entry ${long ? 'long' : 'short'}`, LineStyle.Solid, 2);
    else line(trade.limit, TV.blue, `Order ${long ? 'buy' : 'sell'} limit`, LineStyle.Dashed, 2);
    line(trade.stop, TV.orange, 'Stop', LineStyle.Dashed);
    if (trade.stopMoves.length) line(trade.stopNow, TV.orange, `Stop · ${trade.stopMoves[trade.stopMoves.length - 1]!.why}`, LineStyle.Dotted);
    line(trade.target, TV.green, 'Target', LineStyle.Dashed);
    if (trade.exit != null) line(trade.exit, TV.white, `Exit · ${trade.outcome}`, LineStyle.Dotted);
    if (gamma && data.gamma) {
      for (const g of data.gamma.levels) {
        const s = gammaStyle(g.name);
        // a snapshot older than the strategy's limit is shown for context only, and says so
        line(g.price, s.color, data.gamma.used ? s.title : `${s.title} (stale)`, data.gamma.used ? s.style : LineStyle.SparseDotted);
      }
    }
    const ms: SeriesMarker<Time>[] = [];
    const at = (t: number | null) => {
      const i = candleOf(t);
      return i == null ? null : wall(bars[i]!.time);
    };
    const ct = at(trade.confirmTime);
    if (ct) ms.push({ time: ct, position: long ? 'belowBar' : 'aboveBar', shape: 'circle', color: TV.purple, text: 'Confirmed' });
    const et = at(trade.entryTime);
    if (et && trade.entry != null)
      ms.push({ time: et, position: long ? 'belowBar' : 'aboveBar', shape: long ? 'arrowUp' : 'arrowDown', color: TV.blue, text: `${long ? 'Buy' : 'Sell'} ${trade.entry.toFixed(2)}` });
    for (const m of trade.stopMoves) {
      const t = at(m.time);
      if (t) ms.push({ time: t, position: long ? 'belowBar' : 'aboveBar', shape: 'square', color: TV.orange, text: m.why === 'breakeven' ? 'BE' : 'trail', size: 0.6 });
    }
    const xt = at(trade.exitTime);
    if (xt && trade.exit != null)
      ms.push({ time: xt, position: long ? 'aboveBar' : 'belowBar', shape: long ? 'arrowDown' : 'arrowUp', color: (trade.points ?? 0) >= 0 ? TV.up : TV.down, text: `${trade.outcome} ${trade.exit.toFixed(2)}` });
    if (gamma) for (const r of data.gammaReads) {
      const t = at(r);
      if (t) ms.push({ time: t, position: 'aboveBar', shape: 'circle', color: TV.flip, text: 'γ', size: 0.4 });
    }
    ms.sort((a, b) => Number(a.time) - Number(b.time));
    p.markers.setMarkers(ms);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gamma, data]);

  const shown = hover != null && hover >= 0 && hover < bars.length ? hover : (candleOf(trade.confirmTime) ?? bars.length - 1);
  const b = bars[shown];
  const fpShown: FootprintCandle | null = c.footprints[shown] ?? null;
  const fromTicks = !!fpShown && (fpShown as FootprintCandle & { source?: string }).source === 'ticks';
  const btn = (on: boolean) =>
    `min-h-9 rounded px-2 py-1 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-60 ${on ? 'bg-[#2962ff] text-white' : 'border border-[#747b8c] text-[#d1d4dc] hover:text-white'}`;

  return (
    <div
      ref={wrapRef}
      className={full ? 'fixed inset-0 z-[100] flex flex-col bg-[#131722]' : 'flex flex-col overflow-hidden rounded-xl border border-black/10 bg-[#131722] shadow-card'}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[#2a2e39] px-3 py-2 text-[11px] tabular-nums text-[#b2b5be]">
        <span className="font-semibold text-[#d1d4dc]">{trade.symbol.replace('1!.NFO', '1!')} · 5m</span>
        {b ? (
          <>
            <span>{hhmm(b.time)}</span>
            <span>O {b.open.toFixed(2)}</span>
            <span>H {b.high.toFixed(2)}</span>
            <span>L {b.low.toFixed(2)}</span>
            <span>C {b.close.toFixed(2)}</span>
            <span>Vol {fmtVol(b.volume)}</span>
            {fpShown ? (
              <span style={{ color: fpShown.delta >= 0 ? TV.up : TV.down }}>
                Δ {fpShown.delta >= 0 ? '+' : '−'}
                {fmtVol(Math.abs(fpShown.delta))}
              </span>
            ) : null}
            <span className={fromTicks ? 'text-[#22d3ee]' : 'text-[#aeb5c3]'}>{fpShown ? (fromTicks ? 'recorded ticks' : 'estimated from 1m') : 'no footprint'}</span>
          </>
        ) : null}
        <span className="flex-1" />
        <button type="button" className={btn(footprint)} aria-pressed={footprint} onClick={() => setFootprint((v) => !v)} title="Bid × ask volume at each price inside every candle">
          Footprint
        </button>
        <button type="button" className={btn(gamma)} aria-pressed={gamma} onClick={() => setGamma((v) => !v)} disabled={!data.gamma && !data.gammaReads.length} title="Gamma flip and walls as known when the trade was confirmed">
          Gamma
        </button>
        <button
          type="button"
          className={btn(fitAllLevels)}
          aria-pressed={fitAllLevels}
          disabled={!bars.length}
          title="Include the stop, target and any visible gamma levels in the price range"
          onClick={() => {
            parts.current?.fitTradeTime();
            setFitAllLevels((fit) => !fit);
          }}
        >
          Fit all levels
        </button>
        <button type="button" className={btn(false)} onClick={toggleFull} title={full ? 'Exit full screen (Esc)' : 'Full screen'} aria-label={full ? 'Exit full screen' : 'Full screen'}>
          {full ? '✕ Exit' : '⛶ Full screen'}
        </button>
      </div>
      <div ref={hostRef} className={full ? 'min-h-0 w-full flex-1' : 'h-[400px] w-full sm:h-[520px]'} />
      <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-[#2a2e39] px-3 py-2 text-[11px] text-[#aeb5c3]">
        <span>
          Footprint row {c.step} pts · {c.tickCandles} of {bars.length} candles from recorded ticks, the rest estimated from 1-minute candles
        </span>
        <span>
          {data.gamma
            ? `Gamma read ${hhmm(data.gamma.asOf)} IST, ${fmtAge(data.gamma.ageMin)} before the confirmation candle closed: ${data.gamma.regime} gamma (${data.gamma.basis === 'flip' ? `price vs flip ${data.gamma.flip?.toFixed(2)}` : 'no flip in range: net GEX sign'}). ${data.gamma.used ? 'The strategy used these levels.' : `Older than the strategy's ${data.gamma.freshMin}-min limit, so it did NOT use these levels (shown for context).`}`
            : 'No gamma snapshot covered this trade'}
        </span>
        <span>Scroll to pan, pinch or drag the price axis to zoom</span>
      </div>
    </div>
  );
}
