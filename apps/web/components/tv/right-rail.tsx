'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Icons } from './icons';

const SCANNERS = [
  { id: 'screener', label: 'Stock screener', icon: 'screener' },
  { id: 'poc', label: 'POC retest scanner (volume profile)', icon: 'poc' },
  { id: 'delta', label: 'Delta divergence (estimated)', icon: 'delta' },
  { id: 'cvd', label: 'CVD divergences (estimated)', icon: 'cvd' },
  { id: 'fvg', label: 'Fair value gaps (volumetric)', icon: 'fvg' },
] as const;

type ScannerPanel = typeof SCANNERS[number]['id'];
export type UtilityPanel = ScannerPanel | 'watchlist' | 'notes' | 'gamma';
type RightPanel = UtilityPanel | 'review';

interface Props {
  panel: RightPanel | null;
  onPanel: (panel: RightPanel) => void;
  tradeReviewAvailable: boolean;
  gammaAvailable: boolean;
  hideDivs: boolean;
  onHideDivs: () => void;
}

const button = (open: boolean) =>
  `flex h-[38px] w-[38px] items-center justify-center rounded-md transition-colors ${
    open ? 'bg-[#2a2e39] text-[#2962ff]' : 'text-[#b2b5be] hover:bg-[#2a2e39] hover:text-white'
  }`;

function ScannerPicker({ panel, onPanel }: Pick<Props, 'panel' | 'onPanel'>) {
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const pickerId = useId();
  const [position, setPosition] = useState<{ right: number; top: number } | null>(null);
  const open = position !== null;
  const active = SCANNERS.find(({ id }) => panel === id);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setPosition(null);
    };
    const resize = () => setPosition(null);
    window.addEventListener('pointerdown', outside);
    window.addEventListener('resize', resize);
    return () => {
      window.removeEventListener('pointerdown', outside);
      window.removeEventListener('resize', resize);
    };
  }, [open]);

  const close = () => {
    setPosition(null);
    triggerRef.current?.focus();
  };

  return (
    <div
      ref={ref}
      className="shrink-0"
      onKeyDown={(event) => {
        if (!open || event.key !== 'Escape') return;
        event.stopPropagation();
        close();
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-label="Scanners"
        aria-description={active ? `${active.label} is open` : undefined}
        aria-expanded={open}
        aria-controls={open ? pickerId : undefined}
        title={active ? `Scanners · ${active.label}` : 'Scanners'}
        className={button(open || !!active)}
        onClick={(event) => {
          if (open) {
            close();
            return;
          }
          const rect = event.currentTarget.getBoundingClientRect();
          setPosition({
            right: window.innerWidth - rect.left + 4,
            top: Math.max(8, Math.min(rect.top, window.innerHeight - 200)),
          });
        }}
      >
        <Icons.screener size={22} />
      </button>
      {position && (
        <div
          id={pickerId}
          style={{ ...position, maxHeight: `calc(100dvh - ${position.top + 8}px)` }}
          className="fixed z-50 w-64 max-w-[calc(100vw-64px)] space-y-0.5 tv-scroll overflow-y-auto rounded-md border border-[#363a45] bg-[#1e222d] p-1 shadow-xl"
        >
          {SCANNERS.map(({ id, label, icon }) => {
            const Icon = Icons[icon];
            return (
              <button
                key={id}
                type="button"
                aria-pressed={panel === id}
                onClick={() => {
                  onPanel(id);
                  close();
                }}
                className={`flex min-h-8 w-full items-center gap-2 rounded px-2 py-1 text-left text-xs hover:bg-[#2a2e39] ${panel === id ? 'bg-[#2a2e39] text-[#a3baff]' : 'text-[#d1d4dc]'}`}
              >
                <span className="shrink-0"><Icon size={16} /></span>
                {label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** The chart's controls for the shared utility panel and indicator visibility. */
export function RightRail({ panel, onPanel, tradeReviewAvailable, gammaAvailable, hideDivs, onHideDivs }: Props) {
  return (
    <div className="scrollbar-none flex min-h-0 w-[48px] shrink-0 flex-col items-center gap-1 overflow-y-auto border-l border-[#2a2e39] bg-[#131722] py-1.5 [&>button]:shrink-0">
      {tradeReviewAvailable && (
        <button
          type="button"
          title="Trade review"
          aria-pressed={panel === 'review'}
          onClick={() => onPanel('review')}
          className={button(panel === 'review')}
        >
          <Icons.long size={22} />
        </button>
      )}
      {gammaAvailable && (
        <button
          type="button"
          title="Live gamma"
          aria-pressed={panel === 'gamma'}
          onClick={() => onPanel('gamma')}
          className={button(panel === 'gamma')}
        >
          <Icons.vprofile size={22} />
        </button>
      )}
      <button
        type="button"
        title="Watchlist"
        aria-pressed={panel === 'watchlist'}
        onClick={() => onPanel('watchlist')}
        className={button(panel === 'watchlist')}
      >
        <Icons.list size={22} />
      </button>
      <ScannerPicker panel={panel} onPanel={onPanel} />
      <button
        type="button"
        title={hideDivs ? 'Show all indicators on the chart' : 'Hide all indicators on the chart'}
        onClick={onHideDivs}
        className={`${button(hideDivs)} mt-1`}
      >
        {hideDivs ? <Icons.eyeOff size={22} /> : <Icons.eye size={22} />}
      </button>
      <button
        type="button"
        title="Notes"
        aria-pressed={panel === 'notes'}
        onClick={() => onPanel('notes')}
        className={`${button(panel === 'notes')} mt-auto`}
      >
        <Icons.notes size={22} />
      </button>
    </div>
  );
}
