'use client';

import type { BigTradesCfg } from '../../lib/tv/bigtrades';

export interface BigTradesUi extends BigTradesCfg {
  on: boolean;
}

export interface BigTradesSettingsProps {
  ui: BigTradesUi;
  onChange: (patch: Partial<BigTradesUi>) => void;
  /** Trades loaded for the symbol / bubbles shown after the size filter. */
  loaded: number;
  shown: number;
  /** Share of volume the sampled ticks account for (0–1), or null. */
  coverage: number | null;
  days: string[];
  /** No recorded tape: the bubbles are 1-minute volume spikes, not trades. */
  estimated: boolean;
  /** 1-minute bars the estimate reads. */
  minuteBars: number;
}

const field =
  'w-16 rounded border border-[#2a2e39] bg-[#1e222d] px-1.5 py-0.5 text-right text-[12px] text-[#d1d4dc] outline-none focus:border-[#2962ff]';

/** The filter and data coverage for the Big Trades overlay. */
export function BigTradesSettings({
  ui,
  onChange,
  loaded,
  shown,
  coverage,
  days,
  estimated,
  minuteBars,
}: BigTradesSettingsProps) {
  return (
    <div className="px-3 pb-2 pt-1 text-[11px] text-[#b2b5be]">
    {estimated ? (
      <>
        <label className="mb-2 flex items-center justify-between gap-2">
          <span>Volume spike (× median)</span>
          <input
            type="number"
            min={1}
            step={0.5}
            className={field}
            value={ui.spikeX}
            onChange={(e) => onChange({ spikeX: Math.max(1, Number(e.target.value) || 1) })}
          />
        </label>
        <p className="leading-snug text-[#787b86]">
          <span className="font-medium text-[#f0b90b]">Estimated</span> · no recorded trades
          for this symbol, so each bubble is a 1-minute bar whose volume is at least{' '}
          {ui.spikeX}× the median of the previous 60 minutes. {shown} marked from {minuteBars}{' '}
          minute bars.
        </p>
        <p className="mt-1 leading-snug text-[#787b86]">
          The number is the whole minute&apos;s volume: one large order or many small ones
          look the same. Green = up candle, red = down candle.
        </p>
      </>
    ) : (
      <>
        <label className="mb-2 flex items-center justify-between gap-2">
          <span>Min trade size</span>
          <input
            type="number"
            min={1}
            className={field}
            value={ui.minQty}
            onChange={(e) => onChange({ minQty: Math.max(1, Number(e.target.value) || 1) })}
          />
        </label>
        <label className="mb-2 flex items-center justify-between gap-2">
          <span>Aggregate period (ms)</span>
          <input
            type="number"
            min={0}
            step={100}
            className={field}
            value={ui.aggMs}
            onChange={(e) => onChange({ aggMs: Math.max(0, Number(e.target.value) || 0) })}
          />
        </label>
        <p className="leading-snug text-[#787b86]">
          {loaded
            ? `${shown} of ${loaded} trades shown · ${days.join(', ')}`
            : 'No captured trades for this symbol. Run scripts/capture_ticks.py during market hours.'}
          {coverage != null
            ? ` · sampled: ~${Math.round(coverage * 100)}% of volume seen`
            : ''}
        </p>
        <p className="mt-1 leading-snug text-[#787b86]">
          The feed is a ~1 s snapshot of the last trade, so some trades are missing. Side
          comes from the best bid/ask, else the tick rule.
        </p>
      </>
    )}
    </div>
  );
}
