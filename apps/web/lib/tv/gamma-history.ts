import type { GexLevels, GexResponse, GexSizes } from './gex.ts';

/**
 * Recorded gamma snapshots (phase 5 of research/specs/ar-model-chart-strategy-plan.md): the course's gamma regime and
 * levels, as they were known at each candle. No free source keeps history of the levels, so they are recorded going
 * forward by `pnpm bt:gex` (research/backtests/gex_snapshot.mjs), one JSON line per snapshot, in
 * research/backtests/gamma_snapshots/<SYMBOL>.jsonl. Pure helpers: the file reading is in the recorder and the route.
 *
 * NQ's levels come from QQQ's option chain (Yahoo has no options on futures), stored in QQQ prices with the
 * NQ ÷ QQQ ratio at the time (`scale`), the way the chart's Gamma Levels indicator draws them. NIFTY futures work
 * the same way: NIFTY index options from Upstox, stored in index prices with futures ÷ index (`proxy: 'NIFTY'`).
 * Bitcoin, Ether and gold on Delta too, and there past days can be rebuilt (delta-gamma.ts).
 *
 * His rule (course notes §1e): price above the gamma flip ("HVL") = positive gamma = compression, mean reversion,
 * take profit quickly; below = negative gamma = expansion, hold winners toward the targets.
 */

export interface GammaSet {
  /** Gamma flip, in the proxy's prices; null when the total never changes sign within ±20 % (±8 % before 2026-11-21). */
  flip: number | null;
  callWalls: number[];
  putWalls: number[];
  gammaWall: number | null;
  /** $ per 1 % move, summed over every contract in the set. */
  netGex: number;
  /**
   * TanukiTrade's walls (C1… / P1…: largest positive net GEX above the HVL, largest negative below it), the ones his
   * screen shows; absent in snapshots recorded before 2026-11-28 (then `callWalls` / `putWalls` stand in).
   */
  tw?: { calls: number[]; puts: number[] };
  /** The transition band around the flip, cT above and pT below (`transitionEdges`); absent before 2026-11-28. */
  cT?: number | null;
  pT?: number | null;
  /** Strikes carrying two or more TanukiTrade labels (his "stacked" levels), with the labels; absent before 2026-11-28. */
  stacks?: { strike: number; labels: string[] }[];
  /**
   * Open interest and today's volume at each level's strike, and the busiest strike's of each (`deadStrike`); absent
   * before 2026-12-22, when no strike can be called dead.
   */
  sizes?: GexSizes;
}

export interface GammaSnap {
  /** When the option chain was read, unix seconds. A candle may use it only if it closes at or after this. */
  asOf: number;
  symbol: string;
  /** Whose options (QQQ for NQ); absent = the symbol's own. */
  proxy?: string;
  /** The proxy's price then (put–call parity), and chart price ÷ proxy price (1 when there is no proxy). */
  spot: number;
  scale: number;
  convention: string;
  days: number;
  expiries: string[];
  /** Every expiry within `days`, and the nearest expiry only. */
  all: GammaSet;
  nearest: GammaSet | null;
  /**
   * When the options behind `nearest` expire, unix seconds; only on a market where that happens during a session (Delta).
   * The day's key levels are then picked again from the next expiry's options: OURS, his expire with the session.
   */
  frontExpiry?: number;
  /** Worked out afterwards from the exchange's history (`delta-gamma.ts`), not read at the time. */
  rebuilt?: true;
}

/** The levels a snapshot draws, in the chart's prices. */
export interface GammaLevel {
  name: string;
  price: number;
}

export type GammaRegime = 'positive' | 'negative';

/**
 * TanukiTrade's four profile states, as its sidebar names them on his screens: above cT = positive gamma, HVL to cT =
 * positive transition, pT to HVL = negative transition, below pT = negative gamma. Without cT / pT (older snapshots)
 * only the two outer ones are used.
 */
export type GammaZone = 'positive' | 'positive transition' | 'negative transition' | 'negative';

/**
 * Which options the regime and levels come from: the nearest expiry only (his screen: 0 DTE on NQ; on NIFTY the
 * nearest weekly expiry), or every expiry in the recorder's window.
 */
export type GammaScope = 'nearest' | 'all';

/** A level he treats as a decision point: the flip, the first wall on each side, or a strike with this many labels. */
export interface GammaLevelInfo extends GammaLevel {
  /** 'flip' | 'wall' (C1/P1) | 'wall2' (C2…, P2…) | 'stack' (a non-wall strike with several labels) | 'gamma wall'. */
  kind: 'flip' | 'wall' | 'wall2' | 'stack' | 'gamma wall';
  /** TanukiTrade labels on that strike (empty when the snapshot has none). */
  labels: string[];
  /** Too thin to matter (`deadStrike`): in open interest, or only in today's volume so far. Absent = live. */
  dead?: 'oi' | 'volume';
  /** One label or none on a strike whose snapshot does record labels: a "single" level. Absent = stacked, or unknown. */
  single?: true;
}

/**
 * His "dead gamma": "a strike that is on the board … but it's not backed by meaningful interest … thin open interest or
 * volume at that node" (`luMedeeFVug` 12:14–12:39), and "a strike with a gamma tag but dead volume can still behave like
 * noise" (13:34): EITHER one being thin is enough. He gives no number; OURS: thin = under `share` of the busiest
 * strike's. Compared with the busiest strike, so volume starting from zero each morning does not by itself make a level
 * dead. Returns which one is thin ('oi' first), or null: live, no sizes (snapshots before 2026-12-22), nothing traded yet.
 */
export function deadStrike(g: GammaSet, strike: number, share: number): 'oi' | 'volume' | null {
  const z = g.sizes;
  const s = share > 0 ? z?.levels.find((x) => x.strike === strike) : undefined;
  if (!z || !s) return null;
  if (s.oi < share * z.maxOi) return 'oi';
  return s.vol < share * z.maxVol ? 'volume' : null;
}

/** Snapshots older than this (4 days: a Friday read still covers Monday) are not used. */
export const GAMMA_MAX_AGE = 4 * 86_400;

const set = (l: GexLevels | undefined): GammaSet | null =>
  l
    ? {
        flip: l.flip,
        callWalls: l.callWalls.slice(0, 3),
        putWalls: l.putWalls.slice(0, 3),
        gammaWall: l.gammaWall ?? null,
        netGex: l.netGex,
        ...(l.walls ? { tw: { calls: l.walls.calls.slice(0, 7), puts: l.walls.puts.slice(0, 7) } } : {}),
        ...(l.cTrans !== undefined ? { cT: l.cTrans } : {}),
        ...(l.pTrans !== undefined ? { pT: l.pTrans } : {}),
        ...(l.tags ? { stacks: l.tags.filter((t) => t.labels.length >= 2) } : {}),
        ...(l.sizes ? { sizes: l.sizes } : {}),
      }
    : null;

/**
 * A `/api/chart/gex` (`usLevels` / `nseLevels`) response → one snapshot line; null when it has no levels.
 * `chartSymbol` names the chart the line is for when the response names the underlying instead (NSE: NIFTY for
 * NIFTY1!.NFO); a futures chart then stores the index as the proxy and futures ÷ index as the scale.
 */
export function snapFromResponse(res: GexResponse, days: number, chartSymbol?: string): GammaSnap | null {
  const all = set(res.all);
  if (!res.supported || !all || !res.asOf || !res.spot || !res.symbol) return null;
  const proxy = res.proxy ?? (chartSymbol && chartSymbol !== res.symbol && res.scale ? res.symbol : undefined);
  // an NSE futures chart needs futures ÷ index; without it the levels would sit a whole basis away
  if (!proxy && /(\.NFO|1!)$/i.test(chartSymbol ?? '')) return null;
  return {
    asOf: res.asOf,
    symbol: chartSymbol ?? res.symbol,
    ...(proxy ? { proxy } : {}),
    spot: res.spot,
    scale: proxy ? (res.scale ?? NaN) : 1,
    convention: res.convention ?? 'dealer_long_calls',
    days,
    expiries: res.expiries ?? [],
    all,
    nearest: set(res.nearest),
  };
}

/**
 * The snapshot file for a chart symbol: `NQ=F` → `NQ_F.jsonl`, `NIFTY1!.NFO` → `NIFTY1_.NFO.jsonl`. Null for
 * anything that is not a plain ticker (no paths).
 */
export function snapshotFileName(symbol: string): string | null {
  if (!/^[A-Z0-9^.=!-]{1,24}$/i.test(symbol) || symbol.includes('..')) return null;
  return `${symbol.toUpperCase().replace(/[=!]/g, '_')}.jsonl`;
}

/** JSON lines → snapshots sorted by time (bad lines and proxies without a scale are dropped). */
export function parseSnapshots(text: string): GammaSnap[] {
  const out: GammaSnap[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const s = JSON.parse(line) as GammaSnap;
      if (Number.isFinite(s.asOf) && Number.isFinite(s.scale) && s.scale > 0 && s.all) out.push(s);
    } catch {
      /* a half-written line */
    }
  }
  return out.sort((a, b) => a.asOf - b.asOf);
}

/** Two lists of snapshots as one, oldest first; the same read (symbol and time) is kept once. */
export function mergeSnapshots(a: GammaSnap[], b: GammaSnap[]): GammaSnap[] {
  const by = new Map<string, GammaSnap>();
  for (const s of [...a, ...b]) by.set(`${s.symbol}|${s.asOf}`, s);
  return [...by.values()].sort((x, y) => x.asOf - y.asOf);
}

/** The newest snapshot read at or before `t` (unix seconds), if it is at most `maxAge` old. */
export function snapAt(snaps: GammaSnap[], t: number, maxAge = GAMMA_MAX_AGE): GammaSnap | null {
  let lo = 0;
  let hi = snaps.length - 1;
  let best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (snaps[mid]!.asOf <= t) {
      best = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  if (best < 0) return null;
  const s = snaps[best]!;
  return t - s.asOf <= maxAge ? s : null;
}

/** The set a scope reads: the nearest expiry when the snapshot has it, else every expiry. */
export function gammaSet(s: GammaSnap, scope: GammaScope = 'all'): GammaSet {
  return scope === 'nearest' && s.nearest ? s.nearest : s.all;
}

/** Flip, walls and the gamma wall in chart prices (the 'all' set unless `scope` says otherwise). */
export function gammaLevels(s: GammaSnap, scope: GammaScope = 'all'): GammaLevel[] {
  const k = s.scale;
  const g = gammaSet(s, scope);
  const out: GammaLevel[] = [];
  if (g.flip != null) out.push({ name: 'gamma flip', price: g.flip * k });
  (g.tw?.calls ?? g.callWalls).slice(0, 3).forEach((p, i) => out.push({ name: `C${i + 1}`, price: p * k }));
  (g.tw?.puts ?? g.putWalls).slice(0, 3).forEach((p, i) => out.push({ name: `P${i + 1}`, price: p * k }));
  if (g.gammaWall != null) out.push({ name: 'gamma wall', price: g.gammaWall * k });
  return out;
}

/**
 * Every level with what it is, in chart prices: the flip (HVL), C1/P1 ('wall'), the other walls ('wall2'), strikes
 * with at least `stackMin` TanukiTrade labels that are not already a wall ('stack'), and the gamma wall. One entry
 * per price: a stacked wall stays a wall and carries its labels. With `deadShare`, thin strikes are flagged `dead`
 * (the caller leaves them out); the HVL never is, being the price where the total changes sign, not a strike.
 */
export function gammaLevelInfo(s: GammaSnap, scope: GammaScope = 'all', stackMin = 3, deadShare = 0): GammaLevelInfo[] {
  const k = s.scale;
  const g = gammaSet(s, scope);
  const labelsAt = new Map((g.stacks ?? []).map((t) => [t.strike, t.labels]));
  const out = new Map<number, GammaLevelInfo>();
  const add = (strike: number, name: string, kind: GammaLevelInfo['kind']) => {
    if (out.has(strike)) return;
    const labels = labelsAt.get(strike) ?? [];
    const dead = deadStrike(g, strike, deadShare);
    // `stacks` keeps strikes with two or more labels, so a strike missing from it has one at most; no `stacks`, unknown
    const single = g.stacks != null && labels.length < 2;
    out.set(strike, { name, price: strike * k, kind, labels, ...(dead ? { dead } : {}), ...(single ? { single: true as const } : {}) });
  };
  if (g.flip != null) out.set(g.flip, { name: 'HVL', price: g.flip * k, kind: 'flip', labels: [] });
  // Snapshots from before 2026-11-28 only have the older walls (call gamma above spot, put gamma below it). On his
  // screen a call wall is never below the HVL nor a put wall above it, so those are left out here.
  const calls = g.tw?.calls ?? g.callWalls.filter((p) => g.flip == null || p >= g.flip);
  const puts = g.tw?.puts ?? g.putWalls.filter((p) => g.flip == null || p <= g.flip);
  if (calls[0] != null) add(calls[0], 'C1', 'wall');
  if (puts[0] != null) add(puts[0], 'P1', 'wall');
  for (const t of g.stacks ?? []) if (t.labels.length >= stackMin) add(t.strike, t.labels.join('·'), 'stack');
  calls.slice(1, 3).forEach((p, i) => add(p, `C${i + 2}`, 'wall2'));
  puts.slice(1, 3).forEach((p, i) => add(p, `P${i + 2}`, 'wall2'));
  if (g.gammaWall != null) add(g.gammaWall, 'gamma wall', 'gamma wall');
  return [...out.values()].sort((a, b) => a.price - b.price);
}

/**
 * His wall zones: "here is the put wall … and then we had net put volume, put volume and absolute open interest sitting
 * right below it, so I treated this more so as a zone" (P1 29,980 to the next strike 29,940; daily recap 22 Jul). The
 * strike next to a wall on its far side (`dir` 'up' = a long at a wall below price, so the strike below it), in chart
 * prices, when that strike carries at least `minLabels` TanukiTrade labels; else null. The strike step is the
 * smallest gap between the set's strikes. `minLabels` 2 is OUR number (his example had three).
 */
export function wallZoneEdge(s: GammaSnap, scope: GammaScope, strike: number, dir: 'up' | 'down', minLabels = 2, deadShare = 0): number | null {
  const g = gammaSet(s, scope);
  const strikes = [...new Set([...(g.tw?.calls ?? g.callWalls), ...(g.tw?.puts ?? g.putWalls), ...(g.stacks ?? []).map((t) => t.strike)])].sort((a, b) => a - b);
  let step = Infinity;
  for (let k = 1; k < strikes.length; k += 1) step = Math.min(step, strikes[k]! - strikes[k - 1]!);
  if (!Number.isFinite(step) || step <= 0) return null;
  const next = dir === 'up' ? strike - step : strike + step;
  const hit = (g.stacks ?? []).find((t) => Math.abs(t.strike - next) < step * 1e-6);
  return hit && hit.labels.length >= minLabels && !deadStrike(g, hit.strike, deadShare) ? next * s.scale : null;
}

/** The levels he trades at and holds toward: the HVL, C1, P1 and stacked strikes (not C2/P2… or the gamma wall). */
export const isMajor = (l: GammaLevelInfo) => l.kind === 'flip' || l.kind === 'wall' || l.kind === 'stack';

/**
 * The regime at a price: above the flip = positive, below = negative. With no flip in range, the sign of the net
 * GEX decides (`basis: 'net'`). `zone` adds TanukiTrade's transition band when the snapshot has cT / pT.
 */
export function gammaRegime(
  s: GammaSnap,
  price: number,
  scope: GammaScope = 'all',
): { regime: GammaRegime; zone: GammaZone; basis: 'flip' | 'net'; flip: number | null } {
  const g = gammaSet(s, scope);
  if (g.flip != null) {
    const flip = g.flip * s.scale;
    const regime: GammaRegime = price >= flip ? 'positive' : 'negative';
    const cT = g.cT != null ? g.cT * s.scale : null;
    const pT = g.pT != null ? g.pT * s.scale : null;
    const zone: GammaZone =
      regime === 'positive'
        ? cT != null && price < cT
          ? 'positive transition'
          : 'positive'
        : pT != null && price > pT
          ? 'negative transition'
          : 'negative';
    return { regime, zone, basis: 'flip', flip };
  }
  const regime: GammaRegime = g.netGex >= 0 ? 'positive' : 'negative';
  return { regime, zone: regime, basis: 'net', flip: null };
}

/**
 * The first gamma level a trade meets on its way to the target: strictly between entry and target, nearest the
 * entry. `which: 'major'` only counts the HVL, C1, P1 and stacked strikes; `deadShare` skips dead strikes. Null when
 * none lies in between. `minDist`: a level nearer to the entry than this is passed over for the next one.
 */
export function firstLevelBefore(
  s: GammaSnap,
  dir: 'long' | 'short',
  entry: number,
  target: number,
  scope: GammaScope = 'all',
  which: 'any' | 'major' = 'any',
  stackMin = 3,
  deadShare = 0,
  minDist = 0,
): GammaLevelInfo | null {
  const long = dir === 'long';
  let best: GammaLevelInfo | null = null;
  for (const l of gammaLevelInfo(s, scope, stackMin, deadShare)) {
    if (l.dead) continue;
    if (which === 'major' && !isMajor(l)) continue;
    const between = long ? l.price > entry && l.price < target : l.price < entry && l.price > target;
    if (!between || Math.abs(l.price - entry) < minDist) continue;
    if (!best || (long ? l.price < best.price : l.price > best.price)) best = l;
  }
  return best;
}
