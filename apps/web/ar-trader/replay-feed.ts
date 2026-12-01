import { readFileSync } from 'node:fs';
import type { RawTick } from '../lib/tv/bigtrades.ts';
import type { Bar } from '../lib/tv/types';
import { istDay } from './core.ts';
import type { FeedMarket } from './proto.ts';

/** Feed updates for a replayed session (main.ts --replay), in time order. */
export interface ReplayEvent {
  at: number;
  m: FeedMarket;
}

/**
 * 4 price updates per minute candle (open, the near extreme, the far one, the close) with the minute's candle growing
 * with them, so fills, stops and the trail follow the candle as live. By default they carry NO day volume, so the
 * trader records no ticks and every footprint is the 1-minute estimate, exactly what the chart shows for a day nobody
 * recorded. `ticks: true` makes them ticks too (the old plumbing test: footprints from made-up trades).
 */
export function synthesizeFeed(minutes: Bar[], opts: { ticks?: boolean; dayVolumeBefore?: number } = {}): ReplayEvent[] {
  const dayVolumeBefore = opts.dayVolumeBefore ?? 0;
  const out: ReplayEvent[] = [];
  let cum = dayVolumeBefore;
  let prev: Bar | null = null;
  for (const b of minutes) {
    const up = b.close >= b.open;
    const path = [b.open, up ? b.low : b.high, up ? b.high : b.low, b.close];
    let hi = -Infinity;
    let lo = Infinity;
    let vol = 0;
    path.forEach((p, k) => {
      const slice = Math.round((b.volume * (k + 1)) / 4) - Math.round((b.volume * k) / 4);
      vol += slice;
      cum += slice;
      hi = Math.max(hi, p);
      lo = Math.min(lo, p);
      const at = b.time * 1000 + k * 15_000 + 500;
      const ohlc = [{ interval: 'I1', open: b.open, high: hi, low: lo, close: p, vol, ts: b.time * 1000 }];
      if (prev) ohlc.unshift({ interval: 'I1', open: prev.open, high: prev.high, low: prev.low, close: prev.close, vol: prev.volume, ts: prev.time * 1000 });
      out.push({ at, m: { ltpc: { ltp: p, ltt: at, ltq: slice, cp: 0 }, quotes: [], ohlc, vtt: opts.ticks ? cum : null, atp: null } });
    });
    prev = b;
  }
  return out;
}

/** Recorded ticks (the recorder's JSONL) + each minute's exchange candle delivered when the minute ends. */
export function recordedFeed(file: string, minutes: Bar[], day: string): ReplayEvent[] {
  const ticks: RawTick[] = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) if (line.trim()) ticks.push(JSON.parse(line) as RawTick);
  return ticksFeed(ticks, minutes, day);
}

/** The same from ticks already in memory (the live trader's session in Mongo, `--recorded`). */
export function ticksFeed(ticks: RawTick[], minutes: Bar[], day: string): ReplayEvent[] {
  const out: ReplayEvent[] = [];
  for (const k of ticks) {
    if (istDay(k.t / 1000) !== day) continue;
    out.push({
      at: k.t,
      m: {
        ltpc: { ltp: k.p, ltt: k.t, ltq: k.q, cp: 0 },
        quotes: k.bp != null || k.ap != null ? [{ bidP: k.bp ?? 0, bidQ: k.bq ?? 0, askP: k.ap ?? 0, askQ: k.aq ?? 0 }] : [],
        ohlc: [],
        vtt: k.v,
        atp: null,
      },
    });
  }
  for (const b of minutes) {
    out.push({
      at: b.time * 1000 + 60_500,
      m: { ltpc: null, quotes: [], ohlc: [{ interval: 'I1', open: b.open, high: b.high, low: b.low, close: b.close, vol: b.volume, ts: b.time * 1000 }], vtt: null, atp: null },
    });
  }
  return out.sort((a, b) => a.at - b.at);
}

