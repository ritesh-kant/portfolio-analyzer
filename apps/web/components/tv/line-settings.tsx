'use client';

import { useEffect, useState } from 'react';
import {
  DEFAULT_LINE_LABEL,
  type Drawing,
  KIND_LABEL,
  type LineLabel,
  type LineStyle,
  SWATCHES,
} from '../../lib/tv/drawings';
import { Icons } from './icons';

interface Props {
  drawing: Drawing;
  decimals: number;
  onChange: (next: Drawing) => void;
  onClose: () => void;
}

const BOX =
  'rounded border border-[#363a45] bg-[#131722] px-2 py-1 text-[#d1d4dc] outline-none focus:border-[#2962ff]';

type Tab = 'style' | 'text' | 'coordinates';

function Colors({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {SWATCHES.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={`Colour ${c}`}
          onClick={() => onChange(c)}
          className={`h-5 w-5 rounded-sm border ${value.toLowerCase() === c ? 'border-white' : 'border-transparent'}`}
          style={{ background: c }}
        />
      ))}
      <input
        type="color"
        value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#2962ff'}
        onChange={(e) => onChange(e.target.value)}
        className="h-6 w-7 cursor-pointer rounded border border-[#363a45] bg-transparent p-0"
      />
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2 text-[13px] text-[#d1d4dc]">
      <span>{label}</span>
      {children}
    </div>
  );
}

function Num({ value, onCommit }: { value: number; onCommit: (v: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const v = Number(text);
    if (text.trim() !== '' && Number.isFinite(v)) onCommit(v);
    else setText(String(value));
  };
  return (
    <input
      type="number"
      value={text}
      step="any"
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
      className={`${BOX} w-32 text-right`}
    />
  );
}

/** TradingView-style settings for a plain line: Style (colour / width / dash), Text (label + alignment), Coordinates. */
export function LineSettingsDialog({ drawing, decimals, onChange, onClose }: Props) {
  const [tab, setTab] = useState<Tab>('style');
  const label: LineLabel = { ...DEFAULT_LINE_LABEL, ...drawing.label };
  const set = (patch: Partial<Drawing>) => onChange({ ...drawing, ...patch });
  const setLabel = (patch: Partial<LineLabel>) => set({ label: { ...label, ...patch } });
  const style: LineStyle = drawing.lineStyle ?? 'solid';
  const tabs: Tab[] = ['style', 'text', 'coordinates'];

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50" onMouseDown={onClose} data-tv-ui>
      <div
        className="flex max-h-[88vh] w-[min(400px,94vw)] flex-col rounded-lg border border-[#363a45] bg-[#1e222d] p-5 shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
      >
        <div className="mb-3 flex items-center justify-between text-[16px] font-semibold text-[#d1d4dc]">
          {KIND_LABEL[drawing.kind]}
          <button type="button" onClick={onClose} className="text-[#787b86] hover:text-white" aria-label="Close">
            <Icons.close size={20} />
          </button>
        </div>
        <div className="mb-2 flex gap-4 border-b border-[#363a45] text-[13px]">
          {tabs.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`-mb-px border-b-2 pb-1.5 capitalize ${tab === t ? 'border-[#2962ff] text-white' : 'border-transparent text-[#787b86] hover:text-[#d1d4dc]'}`}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
          {tab === 'style' ? (
            <div>
              <Row label="Colour">
                <Colors value={drawing.color} onChange={(color) => set({ color })} />
              </Row>
              <Row label="Thickness">
                <select
                  value={drawing.width}
                  onChange={(e) => set({ width: Number(e.target.value) })}
                  className={BOX}
                >
                  {[1, 2, 3, 4].map((w) => (
                    <option key={w} value={w}>
                      {w}px
                    </option>
                  ))}
                </select>
              </Row>
              <Row label="Line style">
                <select
                  value={style}
                  onChange={(e) => set({ lineStyle: e.target.value as LineStyle })}
                  className={BOX}
                >
                  <option value="solid">Solid</option>
                  <option value="dashed">Dashed</option>
                  <option value="dotted">Dotted</option>
                </select>
              </Row>
            </div>
          ) : tab === 'text' ? (
            <div>
              <Row label="Text colour">
                <Colors value={label.color ?? drawing.color} onChange={(color) => setLabel({ color })} />
              </Row>
              <div className="flex items-center gap-2 py-2">
                <select
                  value={label.size}
                  onChange={(e) => setLabel({ size: Number(e.target.value) })}
                  className={BOX}
                  aria-label="Font size"
                >
                  {[10, 11, 12, 14, 16, 20, 24, 28, 32, 40].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setLabel({ bold: !label.bold })}
                  className={`${BOX} w-9 font-bold ${label.bold ? '!border-[#2962ff] text-white' : ''}`}
                  aria-pressed={label.bold}
                >
                  B
                </button>
                <button
                  type="button"
                  onClick={() => setLabel({ italic: !label.italic })}
                  className={`${BOX} w-9 italic ${label.italic ? '!border-[#2962ff] text-white' : ''}`}
                  aria-pressed={label.italic}
                >
                  I
                </button>
              </div>
              <textarea
                value={drawing.text ?? ''}
                onChange={(e) => set({ text: e.target.value })}
                placeholder="Add text"
                rows={3}
                autoFocus
                className={`${BOX} w-full resize-none !border-[#2962ff]`}
              />
              <Row label="Text alignment">
                <span className="flex gap-2">
                  <select
                    value={label.vAlign}
                    onChange={(e) => setLabel({ vAlign: e.target.value as LineLabel['vAlign'] })}
                    className={BOX}
                  >
                    <option value="top">Top</option>
                    <option value="middle">Middle</option>
                    <option value="bottom">Bottom</option>
                  </select>
                  <select
                    value={label.hAlign}
                    onChange={(e) => setLabel({ hAlign: e.target.value as LineLabel['hAlign'] })}
                    className={BOX}
                  >
                    <option value="left">Left</option>
                    <option value="center">Center</option>
                    <option value="right">Right</option>
                  </select>
                </span>
              </Row>
            </div>
          ) : (
            <div>
              {drawing.pts.map((pt, i) => (
                <div key={i}>
                  {drawing.kind !== 'vline' ? (
                    <Row label={drawing.pts.length > 1 ? `Price ${i + 1}` : 'Price'}>
                      <Num
                        value={+pt.p.toFixed(decimals)}
                        onCommit={(p) => set({ pts: drawing.pts.map((q, k) => (k === i ? { ...q, p } : q)) })}
                      />
                    </Row>
                  ) : null}
                  {drawing.kind !== 'hline' ? (
                    <Row label={drawing.pts.length > 1 ? `Time ${i + 1}` : 'Time'}>
                      <span className="text-[#787b86]">
                        {new Date(pt.t * 1000).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                      </span>
                    </Row>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="mt-3 flex justify-end border-t border-[#363a45] pt-3 text-[13px]">
          <button type="button" onClick={onClose} className="rounded bg-[#2962ff] px-4 py-1.5 text-white hover:bg-[#1e53e5]">
            Ok
          </button>
        </div>
      </div>
    </div>
  );
}
