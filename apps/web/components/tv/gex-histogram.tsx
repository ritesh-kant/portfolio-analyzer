'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { fmtGex, type GexHistogramMode } from '../../lib/tv/gex';
import { GEX_STRIP_WIDTH, type GexHistogramRow, type GexProfilePrimitive } from './gex-profile-primitive';

export function GexHistogramField({ mode, onChange }: {
  mode: GexHistogramMode;
  onChange: (mode: GexHistogramMode) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-2 px-3 py-1.5 text-[13px] text-[#d1d4dc]">
      Gamma histogram
      <select
        value={mode}
        onChange={(event) => onChange(event.target.value as GexHistogramMode)}
        className="rounded border border-[#363a45] bg-[#131722] px-2 py-0.5 text-[12px]"
      >
        <option value="off">Off</option>
        <option value="compact">Compact</option>
        <option value="full">Full</option>
      </select>
    </label>
  );
}

export function GexHistogramProbe({ primitive, currency, axisWidth }: {
  primitive: GexProfilePrimitive;
  currency: 'USD' | 'INR';
  axisWidth: number;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const tooltipId = useId();
  const [row, setRow] = useState<GexHistogramRow | null>(null);
  const showTooltip = row != null;

  useEffect(() => {
    if (!showTooltip) return;
    const dismiss = (event: PointerEvent) => {
      if (!buttonRef.current?.contains(event.target as Node)) setRow(null);
    };
    window.addEventListener('pointerdown', dismiss);
    return () => window.removeEventListener('pointerdown', dismiss);
  }, [showTooltip]);

  const inspectAt = (clientY: number) => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const y = clientY - rect.top;
    let nearest: GexHistogramRow | null = null;
    let distance = 10;
    for (const candidate of primitive.histogramRows(rect.height)) {
      const gap = Math.abs(candidate.y - y);
      if (gap >= distance) continue;
      nearest = candidate;
      distance = gap;
    }
    setRow(nearest);
  };

  const rowsFromTop = () => primitive.histogramRows(buttonRef.current?.clientHeight ?? 0).sort((a, b) => a.y - b.y);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        data-tv-ui
        aria-label="Inspect gamma by strike"
        aria-description="Use the up and down arrow keys to inspect visible strikes."
        aria-describedby={row ? tooltipId : undefined}
        style={{ width: GEX_STRIP_WIDTH.compact }}
        className="pointer-events-auto absolute inset-y-0 right-0 cursor-crosshair focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#7ea4ff]"
        onPointerMove={(event) => {
          if (event.pointerType !== 'touch') inspectAt(event.clientY);
        }}
        onPointerLeave={(event) => {
          if (event.pointerType !== 'touch') setRow(null);
        }}
        onBlur={() => setRow(null)}
        onClick={(event) => {
          if (event.detail) {
            inspectAt(event.clientY);
          } else {
            const rows = rowsFromTop();
            setRow(row ? null : rows[Math.floor(rows.length / 2)] ?? null);
          }
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && row) {
            event.stopPropagation();
            setRow(null);
          }
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
          event.preventDefault();
          event.stopPropagation();
          const rows = rowsFromTop();
          const index = rows.findIndex((candidate) => candidate.strike === row?.strike);
          const next = index < 0
            ? (event.key === 'ArrowUp' ? rows.length - 1 : 0)
            : Math.max(0, Math.min(rows.length - 1, index + (event.key === 'ArrowUp' ? -1 : 1)));
          setRow(rows[next] ?? null);
        }}
      />
      {row && (
        <div
          id={tooltipId}
          role="tooltip"
          className="pointer-events-none absolute z-10 -translate-y-1/2 whitespace-nowrap rounded border border-[#363a45] bg-[#1e222d] px-2 py-1 text-[11px] text-[#d1d4dc] shadow-lg"
          style={{ right: axisWidth + 4, top: `clamp(24px, ${row.y}px, calc(100% - 24px))` }}
        >
          <div>Strike {row.strike.toLocaleString(currency === 'INR' ? 'en-IN' : 'en-US')}</div>
          <div className={row.net > 0 ? 'text-[#5dd5bd]' : 'text-[#ff8a93]'}>
            Net GEX {fmtGex(row.net, currency)}
          </div>
        </div>
      )}
    </>
  );
}
