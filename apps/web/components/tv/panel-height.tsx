'use client';

import { useEffect, useState } from 'react';
import { load, save } from '../../lib/tv/storage';

/** One remembered height for the bottom trading panel (manual and AR auto accounts), like TradingView's. */
export const PANEL_HEIGHT_KEY = 'tv:paperHeight';
const DEFAULT_HEIGHT = 240;
const MIN = 120;
/** Never taller than this share of the window, so the chart keeps room. */
const MAX_SHARE = 0.8;

const clamp = (h: number) =>
  Math.round(Math.max(MIN, Math.min(h, typeof window === 'undefined' ? h : window.innerHeight * MAX_SHARE)));

/**
 * A bottom panel's height (the trading panel by default; pass `key`/`initial` for another panel)  and a drag handle for its top edge. Drag up to grow, down to shrink; a double-click goes back to
 * the default. The chart above re-fits on its own (it watches its container's size).
 */
export function usePanelHeight(opts?: { key?: string; initial?: number; label?: string }): {
  height: number;
  handle: React.ReactNode;
} {
  const KEY = opts?.key ?? PANEL_HEIGHT_KEY;
  const DEFAULT = opts?.initial ?? DEFAULT_HEIGHT;
  const label = opts?.label ?? 'the trading panel';
  const [height, setHeight] = useState(DEFAULT);
  useEffect(() => setHeight(clamp(load<number>(KEY, DEFAULT))), [KEY, DEFAULT]);

  const onPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = height;
    let last = startH;
    const move = (ev: PointerEvent) => {
      last = clamp(startH + (startY - ev.clientY));
      setHeight(last);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
      save(KEY, last);
    };
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'row-resize';
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const handle = (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label={`Resize ${label}`}
      title="Drag to resize · double-click to reset"
      onPointerDown={onPointerDown}
      onDoubleClick={() => {
        setHeight(DEFAULT);
        save(KEY, DEFAULT);
      }}
      className="group absolute inset-x-0 -top-[3px] z-20 h-[6px] cursor-row-resize"
    >
      <div className="mx-auto h-[2px] w-full translate-y-[2px] bg-transparent transition-colors group-hover:bg-[#2962ff]" />
    </div>
  );
  return { height, handle };
}
