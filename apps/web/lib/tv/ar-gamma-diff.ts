import type { ArTrade } from './ar-strategy.ts';

/**
 * What gamma changes: the AR Strategy run with the chosen gamma setting compared with the same candles run with the
 * other one (gamma off ↔ on), trade by trade. A trade is matched by its confirmation candle and direction.
 *   removed  taken without gamma, not with it (the trades gamma filtered out)
 *   added    taken only with gamma (a gamma level was the zone, or the setup changed)
 *   changed  taken both ways, but the target, exit or outcome differs (gamma moved the target)
 * `on` / `off` are always the runs WITH and WITHOUT gamma, whichever one the chart shows.
 */
export interface GammaDiff {
  removed: ArTrade[];
  added: ArTrade[];
  changed: { on: ArTrade; off: ArTrade }[];
  /** The two runs' totals in R, for the panel's one-line summary. */
  rOn: number;
  rOff: number;
}

const key = (t: ArTrade) => `${t.confirmIndex}:${t.dir}`;
const sumR = (ts: ArTrade[]) => ts.reduce((a, t) => a + (t.outcome === 'open' ? 0 : (t.r ?? 0)), 0);

export function gammaDiff(on: ArTrade[], off: ArTrade[]): GammaDiff {
  const byOn = new Map(on.map((t) => [key(t), t] as const));
  const byOff = new Map(off.map((t) => [key(t), t] as const));
  const changed: GammaDiff['changed'] = [];
  for (const [k, t] of byOn) {
    const o = byOff.get(k);
    if (o && (o.target !== t.target || o.exit !== t.exit || o.outcome !== t.outcome || o.entry !== t.entry)) changed.push({ on: t, off: o });
  }
  return {
    removed: off.filter((t) => !byOn.has(key(t))),
    added: on.filter((t) => !byOff.has(key(t))),
    changed,
    rOn: sumR(on),
    rOff: sumR(off),
  };
}
