'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AR_AUTO_POLL_MS, type ArAutoResponse } from '../../lib/tv/ar-auto';
import type { ArStrategyCfg } from '../../lib/tv/ar-strategy';

/**
 * The AR auto paper trader as the chart sees it: polls GET /api/chart/ar-auto every few seconds while `on`, and
 * offers the panel's switch (POST /api/chart/ar-auto/control).
 */
export function useArAuto(on: boolean, market = 'NIFTY'): {
  data: ArAutoResponse | null;
  setEnabled: (v: boolean) => Promise<string | null>;
  refresh: () => void;
} {
  const [data, setData] = useState<ArAutoResponse | null>(null);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (!on) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const ctl = new AbortController();
    const poll = async () => {
      try {
        const r = await fetch(`/api/chart/ar-auto?market=${encodeURIComponent(market)}`, { cache: 'no-store', signal: ctl.signal });
        const body = (await r.json()) as ArAutoResponse;
        if (!stop) setData(body);
      } catch {
        // keep the last state; a fetch error is usually the dev server reloading
      }
      if (!stop) timer = setTimeout(poll, document.hidden ? AR_AUTO_POLL_MS * 5 : AR_AUTO_POLL_MS);
    };
    void poll();
    return () => {
      stop = true;
      ctl.abort();
      if (timer) clearTimeout(timer);
    };
  }, [on, nonce, market]);
  const refresh = useCallback(() => setNonce((n) => n + 1), []);
  const setEnabled = useCallback(
    async (enabled: boolean) => {
      try {
        const r = await fetch('/api/chart/ar-auto/control', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled }),
        });
        const body = (await r.json()) as { error?: string };
        refresh();
        return r.ok ? null : (body.error ?? `HTTP ${r.status}`);
      } catch (e) {
        return e instanceof Error ? e.message : String(e);
      }
    },
    [refresh],
  );
  return { data, setEnabled, refresh };
}

let lastPosted = '';
/** Set by `markArSettingsEdited` when the user edits an AR setting on this page; the next change is posted. */
let userEdited = false;

/**
 * Call right before applying an AR Strategy setting the user changed on this chart (the settings dialog, the AR
 * panel). Only such a change reaches the AR auto trader: loading a chart, or another tab's / pane's change arriving
 * here, never does, so the trader does not follow whichever chart was opened last (2026-12-03).
 */
export function markArSettingsEdited(): void {
  userEdited = true;
  // an edit that changes nothing posted (a colour, the same value) must not let a later load or sync through
  setTimeout(() => {
    userEdited = false;
  }, 2000);
}

/**
 * Keep the service's copy of the AR Strategy settings current: post the chart's settings when the user changes one
 * (the per-market ones only from an NSE chart). One post per distinct value per page.
 */
export function useArAutoSettingsSync(cfg: Partial<ArStrategyCfg> | undefined | null, nse: boolean, on: boolean): void {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const json = on && cfg ? JSON.stringify({ cfg, nse }) : '';
  useEffect(() => {
    if (!json || json === lastPosted) return;
    if (!userEdited) {
      // loaded or synced from elsewhere: remember it, so only a later edit here is sent
      lastPosted = json;
      return;
    }
    userEdited = false;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const prev = lastPosted;
      lastPosted = json;
      void fetch('/api/chart/ar-auto/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: json }).catch(() => {
        lastPosted = prev;
      });
    }, 800);
  }, [json]);
}
