'use client';

import { type ReactNode, useEffect, useId, useRef, useState } from 'react';

export function FooterPopover({
  label,
  description,
  color,
  maxWidth = 304,
  children,
}: {
  label: ReactNode;
  description: string;
  color?: string;
  maxWidth?: number;
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const [position, setPosition] = useState<{ left: number; bottom: number; width: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const open = position != null;
  const close = () => {
    setPosition(null);
    triggerRef.current?.focus();
  };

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

  return (
    <div
      ref={ref}
      data-tv-ui
      onKeyDown={(event) => {
        if (!open || event.key !== 'Escape') return;
        event.stopPropagation();
        close();
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-label={description}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={(event) => {
          if (open) {
            setPosition(null);
            return;
          }
          const rect = event.currentTarget.getBoundingClientRect();
          const width = Math.min(maxWidth, window.innerWidth - 16);
          setPosition({
            left: Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)),
            bottom: window.innerHeight - rect.top + 4,
            width,
          });
        }}
        className="flex items-center gap-1.5 whitespace-nowrap rounded px-2 py-1 text-[12px] text-[#d1d4dc] hover:bg-[#2a2e39]"
      >
        {color && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: color }} />}
        {label}
      </button>
      {position && (
        <div
          id={panelId}
          style={{ ...position, maxHeight: `calc(100dvh - ${position.bottom + 8}px)` }}
          className="fixed z-50 space-y-2 tv-scroll overflow-y-auto rounded border border-[#363a45] bg-[#1e222d] p-3 text-[12px] text-[#d1d4dc] shadow-lg"
        >
          {typeof children === 'function' ? children(close) : children}
        </div>
      )}
    </div>
  );
}
