import { arMarket, type SessionSpec, swings } from './ar.ts';
import { aggregateBars, wallClock } from './timeframes.ts';
import type { Bar } from './types';
import { profileOver, VALUE_AREA } from './volume-profile.ts';

/**
 * Levels he marks before the open that come from further away than yesterday's session, as pure functions over finished
 * candles (`usSessionLevels` and `oldLevels` in ar-strategy.ts). Both read only candles before `asOf`: no look-ahead.
 */

export type MarkedName =
  | `${'Asia' | 'London' | 'overnight' | 'weekly' | 'daily' | '4h'} ${'high' | 'low'}`
  | 'oVAH' | 'oPOC' | 'oVAL' | 'rVAH' | 'rPOC' | 'rVAL';

export interface MarkedLevel {
  name: MarkedName;
  price: number;
  /** Where it comes from, in words ("this night, also overnight high", "12-15"). */
  label: string;
}

/** OURS: a night, a regular session or a day shorter than this does not count (as the previous-session levels). */
const MIN_PROFILE_SECS = 3 * 3600;
const DAY = 86400;
/** OURS: the regular session before counts when at least this share of it traded (a US holiday's half session does not). */
const FULL_DAY = 0.75;
/** OURS: Asia or London counts when at least this share of it traded (a stock's pre-market from 04:00 is not London). */
const FULL_BOX = 0.5;
/** OURS: a break this long inside the night starts it afresh (a stock's evening trading is not its pre-market). */
const NIGHT_BREAK = 4 * 3600;

const minuteOf = (t: number, tz: string) => Math.floor((((wallClock(t, tz) % DAY) + DAY) % DAY) / 60);
const inside = (m: number, s: { start: number; end: number }) => (s.start < s.end ? m >= s.start && m < s.end : m >= s.start || m < s.end);
/** Where a day ends at 18:00 New York the next one starts then; in India (NSE, MCX until 23:30) it is the calendar day. */
const eveningShift = (tz: string) => (arMarket(tz).hasAsia ? 6 * 3600 : 0);
/**
 * The trading day a candle belongs to, as a day number. By date, not by the gap between candles: one stray candle in the
 * daily break (NQ, 15 December 2026) hides the gap and runs two days together.
 */
export const tradingDay = (t: number, tz: string) => Math.floor((wallClock(t, tz) + eveningShift(tz)) / DAY);
/** The first candle of each trading day in `bars[0..end)`, oldest first. */
function dayStarts(bars: Bar[], end: number, tz: string): number[] {
  const out: number[] = [];
  let last = NaN;
  for (let j = 0; j < end; j++) {
    const d = tradingDay(bars[j]!.time, tz);
    if (d !== last) out.push(j);
    last = d;
  }
  return out;
}
/** Monday-based week of a trading day. */
const weekOf = (day: number) => Math.floor((day + 3) / 7);
/** "12-15": the trading day a candle belongs to. */
const dateOf = (t: number, tz: string) => new Date((wallClock(t, tz) + eveningShift(tz)) * 1000).toISOString().slice(5, 10);

/** Two levels at one price are one level: the first keeps its name, the others are written beside it. */
function merged(levels: MarkedLevel[]): MarkedLevel[] {
  const out: MarkedLevel[] = [];
  for (const l of levels) {
    if (!Number.isFinite(l.price)) continue;
    const same = out.find((o) => Math.abs(o.price - l.price) < 1e-9);
    if (same) same.label += `, also ${l.name}`;
    else out.push({ ...l });
  }
  return out;
}

/**
 * The levels of a market that trades around the clock, as marked at its day session's open (candle `asOf`, 09:30 New
 * York). HIS list (`gsRDKji_1yU` 12:44): "overnight, Asia and London extremes", and the POC, value area high and low
 * of the prior regular session and of the overnight session.
 * - Asia, London: high and low of this night's candles inside `sessions` (the boxes the chart draws; he never speaks the
 *   hours, they are read off his charts), when at least `FULL_BOX` of the box traded.
 * - overnight: high, low and 70 % value area of everything from the trading day's first candle to `asOf`. On a US stock
 *   that is its pre-market, without a value area when its candles carry no volume; a chart without extended hours has none.
 * - the regular session before (`day`, 09:30–16:00): the last one of which `FULL_DAY` traded, its value area only. Its
 *   high and low are not on that list.
 * Not built: an Asia or London high that price nearly took and that he keeps as a target the next day (`5BVfxjVlwvc` 9:13).
 */
export function usSessionLevelsAt(
  bars: Bar[],
  fine: Bar[] | null,
  secs: number,
  tz: string,
  sessions: SessionSpec[],
  day: { start: number; end: number },
  asOf: number,
  rows: number,
): MarkedLevel[] {
  const out: MarkedLevel[] = [];
  const starts = dayStarts(bars, asOf + 1, tz);
  /** The night's first candle: the trading day's, or the first after a long break inside it. */
  let ss = starts.pop()!;
  for (let j = ss + 1; j < asOf; j++) if (bars[j]!.time - bars[j - 1]!.time > NIGHT_BREAK) ss = j;
  if (asOf > ss && bars[asOf]!.time - bars[asOf - 1]!.time > NIGHT_BREAK) ss = asOf;
  const range = (what: 'Asia' | 'London' | 'overnight', take: (b: Bar) => boolean) => {
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = ss; j < asOf; j++) if (take(bars[j]!)) [hi, lo] = [Math.max(hi, bars[j]!.high), Math.min(lo, bars[j]!.low)];
    if (hi > lo) out.push({ name: `${what} high`, price: hi, label: 'this night' }, { name: `${what} low`, price: lo, label: 'this night' });
  };
  for (const [key, what] of [['asia', 'Asia'], ['london', 'London']] as const) {
    const s = sessions.find((x) => x.key === key);
    if (!s) continue;
    const take = (b: Bar) => inside(minuteOf(b.time, s.tz ?? tz), s);
    let traded = 0;
    for (let j = ss; j < asOf; j++) if (take(bars[j]!)) traded += secs;
    if (traded >= FULL_BOX * ((s.end - s.start + 1440) % 1440 || 1440) * 60) range(what, take);
  }
  range('overnight', () => true);
  const value = (from: number, to: number, least: number) => {
    if (to < from || bars[to]!.time + secs - bars[from]!.time < least) return null;
    // no volume, no value area (Yahoo's pre-market candles carry none; a profile of zeros names its lowest row)
    let volume = 0;
    for (let j = from; j <= to; j++) volume += bars[j]!.volume ?? 0;
    return volume > 0 ? profileOver(bars, fine, secs, from, to, rows, VALUE_AREA) : null;
  };
  const night = value(ss, asOf - 1, MIN_PROFILE_SECS);
  if (night) out.push({ name: 'oVAH', price: night.vah, label: 'overnight value area' }, { name: 'oPOC', price: night.pocPrice, label: 'overnight value area' }, { name: 'oVAL', price: night.val, label: 'overnight value area' });
  // the last finished day whose regular session is full enough
  for (let k = starts.length - 1; k >= 0; k--) {
    const end = (starts[k + 1] ?? ss) - 1;
    let from = -1;
    let to = -1;
    for (let j = starts[k]!; j <= end; j++)
      if (inside(minuteOf(bars[j]!.time, tz), day)) {
        if (from < 0) from = j;
        to = j;
      }
    const p = from >= 0 ? value(from, to, FULL_DAY * (day.end - day.start) * 60) : null;
    if (!p) continue;
    const label = `regular session of ${dateOf(bars[from]!.time, tz)}`;
    out.push({ name: 'rVAH', price: p.vah, label }, { name: 'rPOC', price: p.pocPrice, label }, { name: 'rVAL', price: p.val, label });
    break;
  }
  return merged(out);
}

/**
 * Value-area high and low of the last full regular session (`day`, 09:30–16:00 New York) before candle `asOf`: the rVAH
 * and rVAL of `usSessionLevelsAt`, under their own names also where they share a price with another level.
 */
export function priorRegularValueAt(bars: Bar[], fine: Bar[] | null, secs: number, tz: string, day: { start: number; end: number }, asOf: number, rows: number): { vah: number; val: number } | null {
  const levels = usSessionLevelsAt(bars, fine, secs, tz, [], day, asOf, rows);
  const at = (n: MarkedName) => (levels.find((l) => l.name === n) ?? levels.find((l) => l.label.split(', ').includes(`also ${n}`)))?.price;
  const [vah, val] = [at('rVAH'), at('rVAL')];
  return vah != null && val != null ? { vah, val } : null;
}

/**
 * The nearest older high above `price` and the nearest older low below it, on the weekly, the daily and the 4-hour chart.
 * HIS: before every week he marks "the nearest highs and lows on the daily, weekly and 4-hour chart" (`5BVfxjVlwvc`
 * 4:21), as the areas and targets of that week. He does not say how large a high must be.
 * OURS: taking trades at them, marking them every day instead of every week, one per side and chart (his post names two), and on the weekly and daily chart a high counts when it is above the high of the candle before it, on the 4-hour
 * chart when it is a swing of the strategy's own 4h structure (`mult` × ATR); price has not traded at or beyond it since;
 * and it is older than the previous session, whose own high and low are `sessionLevels` (so on Monday last week's high is
 * left to those when it was made on Friday). Lows mirrored. A chart that loads only a few days (1- and 3-minute) has no
 * finished weeks to read.
 */
export function oldLevelsAt(bars: Bar[], secs: number, tz: string, asOf: number, price: number, mult: number): MarkedLevel[] {
  const first = dayStarts(bars, asOf + 1, tz);
  const ss = first.pop()!;
  // finished days, without a short special session (its candles still count as "since")
  const spans = first.map((a, k): [number, number] => [a, (first[k + 1] ?? ss) - 1]).filter(([a, z]) => bars[z]!.time + secs - bars[a]!.time >= MIN_PROFILE_SECS);
  if (!spans.length) return [];
  const prev = spans[spans.length - 1]![0];
  // the highest high / lowest low from candle j up to `asOf`
  const top: number[] = new Array(asOf + 1).fill(-Infinity);
  const bottom: number[] = new Array(asOf + 1).fill(Infinity);
  for (let j = asOf - 1; j >= 0; j--) [top[j], bottom[j]] = [Math.max(top[j + 1]!, bars[j]!.high), Math.min(bottom[j + 1]!, bars[j]!.low)];
  type Candle = { to: number; hi: number; hiAt: number; lo: number; loAt: number };
  const candle = (from: number, to: number): Candle => {
    const c: Candle = { to, hi: -Infinity, hiAt: from, lo: Infinity, loAt: from };
    for (let j = from; j <= to; j++) {
      if (bars[j]!.high > c.hi) [c.hi, c.hiAt] = [bars[j]!.high, j];
      if (bars[j]!.low < c.lo) [c.lo, c.loAt] = [bars[j]!.low, j];
    }
    return c;
  };
  const days = spans.map(([a, z]) => candle(a, z));
  const byWeek = new Map<number, [number, number]>();
  for (const [a, z] of spans) {
    const w = weekOf(tradingDay(bars[a]!.time, tz));
    byWeek.set(w, [byWeek.get(w)?.[0] ?? a, z]);
  }
  byWeek.delete(weekOf(tradingDay(bars[ss]!.time, tz))); // the running week is not finished
  const weeks = [...byWeek.values()].map(([a, z]) => candle(a, z));

  const found: MarkedLevel[] = [];
  /** `highs` / `lows`: price, the chart candle it was made at, and the candle from which "since" counts. */
  const nearest = (tf: 'weekly' | 'daily' | '4h', highs: [number, number, number][], lows: [number, number, number][]) => {
    const hi = highs.filter(([p, at, since]) => at < prev && p > price && top[since]! < p).sort((x, y) => x[0] - y[0])[0];
    const lo = lows.filter(([p, at, since]) => at < prev && p < price && bottom[since]! > p).sort((x, y) => y[0] - x[0])[0];
    if (hi) found.push({ name: `${tf} high`, price: hi[0], label: dateOf(bars[hi[1]]!.time, tz) });
    if (lo) found.push({ name: `${tf} low`, price: lo[0], label: dateOf(bars[lo[1]]!.time, tz) });
  };
  for (const [tf, list] of [['weekly', weeks], ['daily', days]] as const)
    nearest(
      tf,
      list.flatMap((c, k) => (k > 0 && c.hi > list[k - 1]!.hi ? [[c.hi, c.hiAt, c.to + 1] as [number, number, number]] : [])),
      list.flatMap((c, k) => (k > 0 && c.lo < list[k - 1]!.lo ? [[c.lo, c.loAt, c.to + 1] as [number, number, number]] : [])),
    );
  const h4secs = 4 * 3600;
  const h4 = aggregateBars(bars.slice(0, asOf), h4secs, tz).filter((c) => c.time + h4secs <= bars[asOf]!.time);
  const at4h = (kind: 'H' | 'L') =>
    swings(h4, mult)
      .pivots.filter((p) => p.kind === kind)
      .map((p): [number, number, number] => {
        let since = bars.findIndex((b) => b.time >= h4[p.index]!.time);
        // the chart candle that made it: a 4-hour candle can hold the end of one trading day and the start of the next
        let at = since;
        for (; since < asOf && bars[since]!.time < h4[p.index]!.time + h4secs; since++) if ((kind === 'H' ? bars[since]!.high : bars[since]!.low) === p.price) at = since;
        return [p.price, at, since];
      });
  if (secs < h4secs) nearest('4h', at4h('H'), at4h('L'));
  return merged(found);
}
