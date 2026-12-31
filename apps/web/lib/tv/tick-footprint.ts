import type { RawTick, Side } from './bigtrades';
import type { Bar, FootprintCandle, FootprintLevel } from './types';

/**
 * Footprint (bid × ask volume by price) built from the recorded Upstox feed instead of estimated from 1-minute
 * bars. Used for NSE futures and NSE stocks that `apps/signal-engine/scripts/capture_ticks.py` recorded (the chart's
 * "Ticks" chip starts it).
 *
 * What the feed gives (measured on NIFTY / RELIANCE futures, 2026-11-12): an update about every 0.8 s (NIFTY) to
 * 3 s (RELIANCE), each carrying the LAST trade (price, quantity), the best bid/ask and the day's cumulative
 * volume. So:
 *   - the volume between two updates is EXACT (difference of the day volume);
 *   - only ~25–30 % of it is seen as an individual trade, at a known price;
 *   - the rest traded somewhere on the way from the previous update's price to this one (median ₹1 apart on
 *     NIFTY, ₹0.10 on RELIANCE).
 *
 * How each update's volume is placed:
 *   - the seen trade goes on its own price row; buyer when it printed at/above the ask, seller at/below the bid
 *     (this update's quote, else the previous update's: the quote that rides with a trade is often from just
 *     before it), else the tick rule (up from the last price = buyer). `quote` marks which.
 *   - the unseen rest is spread evenly over the rows from the previous price to this one, buyer if price rose,
 *     seller if it fell, and the seen trade's side if it did not move. Always a tick-rule label.
 */

/** Volume that traded between two consecutive feed updates of one instrument. */
export interface VolumeStep {
  /** Last-trade time of this update, ms. */
  t: number;
  /** Last trade price at this update. */
  p: number;
  /** Last trade price at the previous update (= p for the first update after a gap). */
  from: number;
  /** Exact volume since the previous update (the seen trade only, for the first update after a gap). */
  vol: number;
  /** Part of `vol` seen as a single trade at `p`. */
  q: number;
  /** Aggressor of the seen trade; null when nothing tells (first update, no quote). */
  side: Side | null;
  /** The side came from the bid/ask rather than the tick rule. */
  quote: boolean;
}

/** Updates further apart than this are treated as a hole in the recording (recorder stopped, feed dropped). */
export const MAX_GAP_MS = 120_000;
/** Longest quiet spell the day volume may bridge (`TickSeries.full`). */
const MAX_QUIET_MS = 3_600_000;
/** The opening candle's first trade comes a moment after the bell (0–0.3 s, up to 40 s on DIVISLAB): later than this = missed. */
const OPENING_MS = 60_000;
/** ...and the recorded trades must add up to this share of the candle's own volume (measured 2026-12-31: median 1.00). */
const OPENING_SHARE = 0.95;

export interface TickSeries {
  steps: VolumeStep[];
  /** Spans recorded without a hole, [first ms, last ms]. A candle uses ticks only if one span covers it. */
  segments: [number, number][];
  /**
   * The same spans joined over quiet spells (2026-12-31): more than `MAX_GAP_MS` without a trade is no hole when the day's
   * volume grew by no more than the trade that ended it. Read only where a caller asks for every fully recorded candle
   * (`buildTickFootprints`, `full`); absent = as `segments`.
   */
  full?: [number, number][];
}

function quoteSide(p: number, bid: number | null, ask: number | null): Side | null {
  if (ask != null && p >= ask) return 'buy';
  if (bid != null && p <= bid) return 'sell';
  return null;
}

/** One capture file (one instrument, one or more days) → volume per update. */
export function volumeSteps(ticks: RawTick[], maxGapMs = MAX_GAP_MS): TickSeries {
  const sorted = [...ticks]
    .filter((k) => Number.isFinite(k.t) && k.p > 0 && Number.isFinite(k.v))
    .sort((a, b) => a.t - b.t);
  const steps: VolumeStep[] = [];
  const segments: [number, number][] = [];
  const full: [number, number][] = [];
  let prev: RawTick | null = null;
  let prevSide: Side | null = null;
  for (const k of sorted) {
    if (prev && k.t === prev.t) continue; // the same trade twice
    const fresh = !prev || k.t - prev.t > maxGapMs || k.v < prev.v; // hole, or a new day's volume counter
    const quiet = prev != null && k.t - prev.t <= MAX_QUIET_MS && k.v >= prev.v && k.v - prev.v <= k.q;
    if (fresh && !quiet) full.push([k.t, k.t]);
    else full[full.length - 1]![1] = k.t;
    if (fresh) {
      segments.push([k.t, k.t]);
      prevSide = null;
    } else segments[segments.length - 1]![1] = k.t;
    const dv = fresh ? Math.max(0, k.q) : k.v - prev!.v;
    if (dv > 0) {
      let side = quoteSide(k.p, k.bp, k.ap) ?? (fresh ? null : quoteSide(k.p, prev!.bp, prev!.ap));
      const quote = side != null;
      if (!side && !fresh) side = k.p > prev!.p ? 'buy' : k.p < prev!.p ? 'sell' : prevSide;
      if (side) prevSide = side;
      steps.push({
        t: k.t,
        p: k.p,
        from: fresh ? k.p : prev!.p,
        vol: dv,
        q: Math.min(Math.max(0, k.q), dv),
        side,
        quote,
      });
    }
    prev = k;
  }
  return { steps, segments, full };
}

/** What was recorded before `cutMs`, for a chart replay. */
export function cutTickSeries({ steps, segments, full }: TickSeries, cutMs: number): TickSeries {
  const cut = (spans: [number, number][]) => spans.filter(([a]) => a < cutMs).map(([a, b]) => [a, Math.min(b, cutMs)] as [number, number]);
  return { steps: steps.filter((x) => x.t < cutMs), segments: cut(segments), ...(full ? { full: cut(full) } : {}) };
}

/**
 * The steps without calendar-spread volume (`dropSpreadVolume`, 2026-12-30). The feed's day volume includes spread
 * trades (one month swapped for the next in one order): both months' counters grow by the same amount, but no candle has
 * it, since nothing traded at this contract's price. Near expiry that is several times the real volume, and the "unseen
 * rest" of a step would book it as buying or selling. So per minute the steps may add up to no more than that minute's
 * candle, plus what the minute before left unused (a trade just before its end is reported in the next). The seen trades
 * stay; the largest unseen parts are cut first, down to one height. A minute without a candle is left as it is.
 */
export function withoutSpreadVolume(steps: VolumeStep[], minutes: readonly Bar[]): VolumeStep[] {
  const volumeOf = new Map(minutes.map((m) => [m.time, m.volume]));
  const out = steps.slice();
  let carry = 0;
  let before: number | null = null;
  for (let a = 0; a < steps.length; ) {
    const minute = Math.floor(steps[a]!.t / 60_000) * 60;
    let b = a;
    let seen = 0;
    while (b < steps.length && Math.floor(steps[b]!.t / 60_000) * 60 === minute) seen += steps[b++]!.q;
    const candle = volumeOf.get(minute);
    if (candle == null) before = null;
    else {
      const height = cutHeight(steps, a, b, Math.max(0, candle + (before === minute - 60 ? carry : 0) - seen));
      let used = 0;
      for (let k = a; k < b; k += 1) {
        const x = steps[k]!;
        const vol = x.q + Math.min(x.vol - x.q, height);
        if (vol < x.vol) out[k] = { ...x, vol };
        used += vol;
      }
      carry = Math.max(0, candle - used);
      before = minute;
    }
    a = b;
  }
  return out;
}

/** The height the unseen parts of steps a..b are cut to so that they add up to at most `room`; Infinity = they fit. */
function cutHeight(steps: VolumeStep[], a: number, b: number, room: number): number {
  const rest = steps.slice(a, b).map((x) => x.vol - x.q).sort((x, y) => x - y);
  let left = room;
  for (let k = 0; k < rest.length; k += 1) {
    const share = left / (rest.length - k);
    if (rest[k]! > share) return share;
    left -= rest[k]!;
  }
  return Infinity;
}

const rowIndex = (price: number, step: number) => Math.floor(price / step + 1e-9);

/** Per-candle footprint with where its numbers came from. */
export interface TickFootprint extends FootprintCandle {
  source: 'ticks';
  /** Share of the candle's volume whose side came from the bid/ask (the rest: tick rule). */
  quoteShare: number;
  /** Share of the candle's volume seen as individual trades at a known price. */
  seenShare: number;
  /** Only `full` finds this candle complete: the session's opening candle, or one beside a quiet spell. */
  recovered?: true;
}

function add(rows: Map<number, FootprintLevel>, r: number, step: number, buy: number, sell: number) {
  let level = rows.get(r);
  if (!level) {
    level = { price: r * step, bid: 0, ask: 0 };
    rows.set(r, level);
  }
  level.ask += buy;
  level.bid += sell;
}

function split(vol: number, side: Side | null): [number, number] {
  if (side === 'buy') return [vol, 0];
  if (side === 'sell') return [0, vol];
  return [vol / 2, vol / 2];
}

/**
 * One footprint per chart candle from the recorded volume steps; null where no recorded span covers the whole
 * candle (the caller falls back to the 1-minute estimate there). The last candle counts as covered once the
 * recording reached its start, so the forming candle updates live. Bar times are seconds, step times ms.
 * `step`: the row height, or one per candle (`sessionSteps`).
 *
 * `full` (2026-12-31) adds the candles the recording holds completely although no span covers them, marked `recovered`:
 *   - the session's opening candle. Its first trade comes a moment after the bell, so no span ever reached back to its
 *     start and not one of 239 recorded sessions had it. It counts when the recorded trades add up to the candle's volume.
 *   - candles beside a quiet spell that the day's volume proves empty (`TickSeries.full`).
 * The chart draws them and the strategy counts them; only a trade from before then is checked without (`withoutRecovered`).
 */
export function buildTickFootprints(
  chartBars: Bar[],
  series: TickSeries,
  candleSecs: number,
  rowSize: number | readonly number[],
  allowPartialLast = true,
  full = false,
): (TickFootprint | null)[] {
  const out: (TickFootprint | null)[] = new Array(chartBars.length).fill(null);
  const { steps, segments } = series;
  if (!steps.length || !chartBars.length) return out;
  const joined = full ? (series.full ?? segments) : segments;
  let s = 0;
  for (let i = 0; i < chartBars.length; i += 1) {
    const start = chartBars[i]!.time * 1000;
    const nextStart = i + 1 < chartBars.length ? chartBars[i + 1]!.time * 1000 : Infinity;
    const end = Math.min(nextStart, start + candleSecs * 1000);
    const last = i === chartBars.length - 1;
    const step = typeof rowSize === 'number' ? rowSize : (rowSize[i] ?? 0);
    const reaches = (b: number) => b >= end || (allowPartialLast && last && b >= start);
    const covered = segments.some(([a, b]) => a <= start && reaches(b));
    while (s < steps.length && steps[s]!.t < start) s += 1;
    if (!(step > 0)) continue;
    if (!covered) {
      if (!full) continue;
      if (!joined.some(([a, b]) => a <= start && reaches(b))) {
        // the first candle after a break of at least an hour, recorded from its first trade on
        const opens = i > 0 && chartBars[i]!.time - chartBars[i - 1]!.time >= Math.max(3600, candleSecs) + candleSecs;
        if (!opens || !joined.some(([a, b]) => a > start && a <= start + OPENING_MS && a < end && reaches(b))) continue;
        let vol = 0;
        for (let k = s; k < steps.length && steps[k]!.t < end; k += 1) vol += steps[k]!.vol;
        if (!(vol >= OPENING_SHARE * chartBars[i]!.volume)) continue;
      }
    }
    const rows = new Map<number, FootprintLevel>();
    let total = 0;
    let quoted = 0;
    let seen = 0;
    let e = s;
    while (e < steps.length && steps[e]!.t < end) {
      const x = steps[e]!;
      e += 1;
      total += x.vol;
      seen += x.q;
      if (x.quote) quoted += x.q;
      if (x.q > 0) {
        const [b, sl] = split(x.q, x.side);
        add(rows, rowIndex(x.p, step), step, b, sl);
      }
      const rest = x.vol - x.q;
      if (rest <= 0) continue;
      const restSide: Side | null = x.p > x.from ? 'buy' : x.p < x.from ? 'sell' : x.side;
      const r0 = rowIndex(Math.min(x.p, x.from), step);
      const r1 = rowIndex(Math.max(x.p, x.from), step);
      const per = rest / (r1 - r0 + 1);
      const [b, sl] = split(per, restSide);
      for (let r = r0; r <= r1; r += 1) add(rows, r, step, b, sl);
    }
    if (!rows.size || !(total > 0)) continue;
    const levels = [...rows.entries()].sort(([a], [b]) => a - b).map(([, level]) => level);
    let poc = 0;
    let delta = 0;
    levels.forEach((level, idx) => {
      delta += level.ask - level.bid;
      if (level.ask + level.bid > levels[poc]!.ask + levels[poc]!.bid) poc = idx;
    });
    out[i] = {
      poc,
      levels,
      delta,
      total,
      step,
      source: 'ticks',
      quoteShare: quoted / total,
      seenShare: seen / total,
      ...(covered ? {} : { recovered: true as const }),
    };
  }
  return out;
}

/** The footprints without the candles only `full` found (`recovered`): what every strategy setting read until 2026-12-31. */
export function withoutRecovered(footprints: (TickFootprint | null)[]): (TickFootprint | null)[] {
  return footprints.some((f) => f?.recovered) ? footprints.map((f) => (f?.recovered ? null : f)) : footprints;
}

/** Recorded footprints where they exist, the 1-minute estimate elsewhere. */
export function mergeFootprints<T>(estimated: (T | null)[], recorded: (T | null)[]): (T | null)[] {
  if (!recorded.length) return estimated;
  return estimated.map((fp, i) => recorded[i] ?? fp);
}

/** Wire format of the ticks route's `steps` view: [t, p, from, vol, q, side (1 buy, -1 sell, 0 none), quote 0/1]. */
export type PackedStep = [number, number, number, number, number, number, number];

export function packSteps(steps: VolumeStep[]): PackedStep[] {
  return steps.map((x) => [
    x.t,
    x.p,
    x.from,
    x.vol,
    x.q,
    x.side === 'buy' ? 1 : x.side === 'sell' ? -1 : 0,
    x.quote ? 1 : 0,
  ]);
}

export function unpackSteps(rows: PackedStep[]): VolumeStep[] {
  return rows.map(([t, p, from, vol, q, side, quote]) => ({
    t,
    p,
    from,
    vol,
    q,
    side: side === 1 ? 'buy' : side === -1 ? 'sell' : null,
    quote: quote === 1,
  }));
}
