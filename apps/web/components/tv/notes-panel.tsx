'use client';

import { useEffect, useRef, useState } from 'react';
import { load, save } from '../../lib/tv/storage';
import { Icons } from './icons';
import { PANEL_WIDTH_KEY } from './panel-width';

const NOTES_KEY = 'tv:notes';
const GLOBAL_ID = '*'; // not a valid symbol, so it can't collide with one
const SCOPE_KEY = 'tv:notesScope';
const MIN_WIDTH = 260;
const MAX_WIDTH = 640;
const DEFAULT_WIDTH = 300;
const clampWidth = (w: number) => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(w)));

interface Props {
  symbol: string;
  onClose: () => void;
}

/** Per-symbol and global notes in the chart's shared utility panel. */
export function NotesPanel({ symbol, onClose }: Props) {
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [scope, setScope] = useState<'symbol' | 'global'>('symbol');
  const [width, setWidth] = useState(() => clampWidth(load<number>(PANEL_WIDTH_KEY, DEFAULT_WIDTH)));
  const [dragging, setDragging] = useState(false);
  const widthRef = useRef(width);
  widthRef.current = width;

  useEffect(() => {
    setNotes(load<Record<string, string>>(NOTES_KEY, {}));
    setScope(load<string>(SCOPE_KEY, 'symbol') === 'global' ? 'global' : 'symbol');
  }, []);

  const id = scope === 'global' ? GLOBAL_ID : symbol;
  const text = notes[id] ?? '';
  const edit = (value: string) => {
    setNotes((cur) => {
      const next = { ...cur };
      if (value) next[id] = value;
      else delete next[id];
      save(NOTES_KEY, next);
      return next;
    });
  };

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = widthRef.current;
    setDragging(true);
    const move = (ev: MouseEvent) => setWidth(clampWidth(startWidth + startX - ev.clientX));
    const up = () => {
      setDragging(false);
      save(PANEL_WIDTH_KEY, widthRef.current);
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  return (
    <aside
      aria-label="Chart notes"
      className="relative flex min-h-0 shrink-0 flex-col border-l border-[#2a2e39] bg-[#131722]"
      style={{ width }}
      data-tv-ui
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize notes"
        title="Drag to resize · double-click to reset"
        onMouseDown={startResize}
        onDoubleClick={() => {
          setWidth(DEFAULT_WIDTH);
          save(PANEL_WIDTH_KEY, DEFAULT_WIDTH);
        }}
        className={`absolute -left-[3px] top-0 z-20 h-full w-[6px] cursor-col-resize transition-colors hover:bg-[#2962ff]/60 ${
          dragging ? 'bg-[#2962ff]/80' : ''
        }`}
      />
      {dragging ? <div className="fixed inset-0 z-50 cursor-col-resize" /> : null}
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-[#2a2e39] px-3">
        <div className="flex items-center gap-1 text-[12px]">
          {(['symbol', 'global'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setScope(k);
                save(SCOPE_KEY, k);
              }}
              className={`rounded px-2 py-0.5 ${
                scope === k ? 'bg-[#2a2e39] text-white' : 'text-[#787b86] hover:text-[#d1d4dc]'
              }`}
            >
              {k === 'global' ? 'Global' : symbol.replace(/\.(NS|BO)$/, '')}
            </button>
          ))}
        </div>
        <button
          type="button"
          title="Close notes"
          onClick={onClose}
          className="flex h-6 w-6 items-center justify-center rounded text-[#b2b5be] hover:bg-[#2a2e39] hover:text-white"
        >
          <Icons.close size={16} />
        </button>
      </div>
      <textarea
        value={text}
        onChange={(e) => edit(e.target.value)}
        placeholder={
          scope === 'global' ? 'Notes for every symbol…' : 'Write notes for this symbol…'
        }
        spellCheck={false}
        className="min-h-0 flex-1 resize-none bg-transparent p-3 text-[13px] leading-5 text-[#d1d4dc] outline-none placeholder:text-[#5d606b]"
      />
    </aside>
  );
}
