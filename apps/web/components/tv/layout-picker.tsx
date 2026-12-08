'use client';

import { useEffect, useRef, useState } from 'react';
import { type ChartLayout, LAYOUT_GROUPS, type LayoutSync } from '../../lib/tv/layout';

/** Outline drawing of a layout: one rounded cell per chart (TradingView style). */
function Thumb({ layout, selected = false }: { layout: ChartLayout; selected?: boolean }) {
  const many = layout.cells.length > 8;
  return (
    <div
      className={`grid rounded-[5px] border-[1.5px] ${selected ? 'border-[#131722] bg-[#131722]' : 'border-[#9598a1] bg-[#9598a1]'}`}
      style={{
        width: 38,
        height: 30,
        gap: many ? 1 : 1.5,
        gridTemplateColumns: layout.cols,
        gridTemplateRows: layout.rows,
        overflow: 'hidden',
      }}
    >
      {layout.cells.map((cell, i) => (
        <div
          key={i}
          className={selected ? 'bg-white' : 'bg-[#141414]'}
          style={{
            gridColumn: `${cell.col} / span ${cell.colSpan ?? 1}`,
            gridRow: `${cell.row} / span ${cell.rowSpan ?? 1}`,
          }}
        />
      ))}
    </div>
  );
}

function Switch({ on, onClick, label, hint }: { on: boolean; onClick: () => void; label: string; hint: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      aria-description={hint}
      className="relative flex w-full items-center justify-between px-4 py-2.5 text-[15px] text-[#d1d4dc] hover:bg-[#2a2e39]"
    >
      <span className="flex items-center gap-2">
        {label}
        {/* the "i" shows the hint above the row on hover, like TradingView's */}
        <span className="group/hint flex">
          <svg viewBox="0 0 16 16" aria-hidden className="h-4 w-4 text-[#787b86] group-hover/hint:text-[#d1d4dc]">
            <circle cx="8" cy="8" r="7.5" fill="currentColor" />
            <circle cx="8" cy="4.6" r="1.1" fill="#141414" />
            <rect x="7" y="6.8" width="2" height="5.6" rx="1" fill="#141414" />
          </svg>
          <span
            role="tooltip"
            className="pointer-events-none absolute bottom-full left-0 z-10 mb-1 hidden w-max max-w-[340px] whitespace-normal rounded bg-[#2a2e39] px-2 py-1 text-left text-[13px] leading-snug text-[#d1d4dc] shadow-lg group-hover/hint:block"
          >
            {hint}
          </span>
        </span>
      </span>
      <span
        className={`relative h-5 w-9 rounded-full transition-colors ${on ? 'bg-[#2962ff]' : 'bg-[#4c525e]'}`}
      >
        <span
          className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${on ? 'left-[18px]' : 'left-0.5'}`}
        />
      </span>
    </button>
  );
}

export function LayoutPicker({
  layout,
  onChange,
  sync,
  onSync,
  focused,
  onFocus,
}: {
  layout: ChartLayout;
  onChange: (id: string) => void;
  sync: LayoutSync;
  onSync: (patch: Partial<LayoutSync>) => void;
  focused: boolean;
  onFocus: (focused: boolean) => void;
}) {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const open = pos != null;
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: Event) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setPos(null);
    };
    window.addEventListener('mousedown', off);
    return () => window.removeEventListener('mousedown', off);
  }, [open]);
  return (
    <div ref={ref} className="relative flex shrink-0 items-center gap-1">
      <button
        ref={triggerRef}
        type="button"
        title="Chart layout"
        aria-expanded={open}
        onClick={(e) => {
          if (open) return setPos(null);
          const r = e.currentTarget.getBoundingClientRect();
          setPos({
            left: Math.max(8, Math.min(r.left, window.innerWidth - 616)),
            top: r.bottom + 4,
          });
        }}
        className={`flex h-8 items-center rounded px-2 text-[13px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#7ea4ff] ${
          open ? 'bg-[#2a2e39]' : 'hover:bg-[#2a2e39]'
        }`}
      >
        <span className="scale-[0.6]">
          <Thumb layout={layout} />
        </span>
        <span className="xl:hidden">Layout</span>
      </button>
      {focused && (
        <button
          type="button"
          onClick={() => {
            setPos(null);
            onFocus(false);
            triggerRef.current?.focus();
          }}
          className="h-8 rounded border border-[#363a45] px-2 text-[12px] text-[#d1d4dc] hover:bg-[#2a2e39]"
        >
          Restore split
        </button>
      )}
      {pos ? (
        <div
          style={{ left: pos.left, top: pos.top, maxHeight: `min(85dvh, calc(100dvh - ${pos.top + 8}px))` }}
          className="fixed z-[60] w-[min(600px,94vw)] tv-scroll overflow-y-auto rounded-lg border border-[#2a2e39] bg-[#141414] py-1 shadow-2xl"
        >
          {layout.cells.length > 1 && !focused && (
            <button
              type="button"
              onClick={() => {
                setPos(null);
                onFocus(true);
                triggerRef.current?.focus();
              }}
              className="w-full border-b border-[#2a2e39] px-4 py-2.5 text-left text-[13px] font-medium text-[#d1d4dc] hover:bg-[#2a2e39]"
            >
              Focus active chart
            </button>
          )}
          {LAYOUT_GROUPS.map((g) => (
            <div
              key={g.count}
              className="flex items-center gap-3 border-b border-[#2a2e39] px-4 py-2 last:border-b-0"
            >
              <span className="w-6 shrink-0 text-[17px] text-[#787b86]">{g.count}</span>
              <div className="flex flex-wrap gap-2.5">
                {g.layouts.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    title={l.id}
                    onClick={() => {
                      setPos(null);
                      onChange(l.id);
                    }}
                    className={`rounded-md p-[5px] ${l.id === layout.id ? 'bg-white' : 'hover:bg-[#2a2e39]'}`}
                  >
                    <Thumb layout={l} selected={l.id === layout.id} />
                  </button>
                ))}
              </div>
            </div>
          ))}
          <div className="border-t border-[#2a2e39] px-4 pb-1 pt-3 text-[13px] font-semibold tracking-wide text-[#787b86]">
            SYNC IN LAYOUT
          </div>
          <Switch
            label="Symbol"
            hint="Symbol changes on all charts within the layout"
            on={sync.symbol}
            onClick={() => onSync({ symbol: !sync.symbol })}
          />
          <Switch
            label="Interval"
            hint="Interval changes on all charts within the layout"
            on={sync.interval}
            onClick={() => onSync({ interval: !sync.interval })}
          />
          <Switch
            label="Crosshair"
            hint="The crosshair's time shows on all charts within the layout (its price line only on charts of the same symbol)"
            on={sync.crosshair}
            onClick={() => onSync({ crosshair: !sync.crosshair })}
          />
          <Switch
            label="Time"
            hint="Scrolling or zooming one chart in time moves all charts within the layout to the same moments"
            on={sync.time}
            onClick={() => onSync({ time: !sync.time })}
          />
          <Switch
            label="Date range"
            hint="A date range picked on the bottom bar (1D, 5D, 1M …) applies to all charts within the layout"
            on={sync.dateRange}
            onClick={() => onSync({ dateRange: !sync.dateRange })}
          />
        </div>
      ) : null}
    </div>
  );
}
