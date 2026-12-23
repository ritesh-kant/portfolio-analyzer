'use client';

import { type ReactNode, useEffect, useRef, useState } from 'react';

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
export const money = (value: number) => (Math.round(value) < 0 ? `−${rupees.format(-value)}` : rupees.format(Math.abs(Math.round(value))));
export const tone = (value: number) => (Math.round(value) > 0 ? 'text-[#26a69a]' : Math.round(value) < 0 ? 'text-[#f7525f]' : 'text-[#d1d4dc]');
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const focusRing = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7ea4ff]';
export const button = `inline-flex min-h-9 items-center rounded-md border border-[#363a45] px-3 text-[13px] font-semibold text-[#d1d4dc] hover:bg-[#1e222d] disabled:cursor-not-allowed disabled:opacity-50 ${focusRing}`;
export const primary = `inline-flex min-h-9 items-center rounded-md bg-[#2962ff] px-4 text-[13px] font-semibold text-white hover:bg-[#1e53e5] disabled:cursor-not-allowed disabled:opacity-50 ${focusRing}`;
/** Opens a step towards live: the green of the live switches, dark enough for white text. */
export const goLive = `inline-flex min-h-9 shrink-0 items-center rounded-md bg-[#1b7f75] px-4 text-[13px] font-semibold text-white hover:bg-[#166b62] disabled:cursor-not-allowed disabled:opacity-50 ${focusRing}`;
/** The click that changes the live trader: amber, so it never looks like an ordinary save. */
export const caution = `inline-flex min-h-9 shrink-0 items-center rounded-md bg-[#f5a623] px-4 text-[13px] font-semibold text-[#131722] hover:bg-[#ffb84a] disabled:cursor-not-allowed disabled:opacity-50 ${focusRing}`;
export const field = `min-h-9 rounded-md border border-[#363a45] bg-[#1e222d] px-2.5 text-[13px] text-[#d1d4dc] [color-scheme:dark] ${focusRing}`;
export const link = `rounded text-[#7ea4ff] hover:underline ${focusRing}`;

export function Switch({ on, label, title, disabled, onChange }: { on: boolean; label: string; title?: string; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      title={title}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${on ? 'bg-[#26a69a]' : 'bg-[#434651]'} ${focusRing}`}
    >
      <span className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white transition-transform ${on ? 'translate-x-4' : ''}`} />
    </button>
  );
}

/** The round arrow that reads everything on the page again; it turns while `onRefresh` works. */
export function RefreshButton({ onRefresh }: { onRefresh: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  const refresh = async () => {
    setBusy(true);
    // a quick answer still shows that something happened
    await Promise.allSettled([onRefresh(), new Promise((done) => setTimeout(done, 600))]);
    setBusy(false);
  };
  return (
    <button
      type="button"
      aria-label={busy ? 'Refreshing' : 'Refresh'}
      title="Refresh"
      aria-disabled={busy}
      onClick={() => !busy && void refresh()}
      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[#9598a1] hover:bg-[#1e222d] hover:text-white ${focusRing}`}
    >
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={busy ? 'animate-spin' : ''}>
        <path d="M20 12a8 8 0 1 1-2.34-5.66L20 8.7M20 4v4.7h-4.7" />
      </svg>
    </button>
  );
}

/** A modal dialog (the browser's own: focus stays inside, Escape closes). */
export function Dialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className="w-[min(440px,92vw)] rounded-lg border border-[#363a45] bg-[#1e222d] p-0 text-[13px] text-[#d1d4dc] shadow-2xl backdrop:bg-black/60"
    >
      <div className="p-5">
        <h2 className="text-[16px] font-semibold text-white">{title}</h2>
        {children}
      </div>
    </dialog>
  );
}
