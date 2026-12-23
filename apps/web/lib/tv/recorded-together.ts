import type { RecordedComparison, RecordedSession, RecordedTrade } from './recorded-futures.ts';

/**
 * Several presets' replays of the same recorded sessions, added up: what they would have made side by side, each in
 * its own account (as the trader books them), so a setup two of them take is two trades.
 */

export interface TogetherTrade {
  /** Which preset took it: its place in the list the replays were asked for. */
  preset: number;
  session: RecordedSession;
  trade: RecordedTrade;
}

/**
 * The server replays two sets of settings at a time (`a` and `b`): `runs[k]` holds presets 2k (`b`) and 2k + 1 (`a`) of
 * `count`. A last run with one preset has it on both sides; it is counted once.
 */
export function togetherTrades(runs: RecordedComparison[][], count: number): TogetherTrade[] {
  return runs
    .flatMap((items, k) =>
      items.flatMap((item) => {
        if (!('a' in item)) return [];
        const of = (preset: number, trades: RecordedTrade[]) => (preset < count ? trades.map((trade) => ({ preset, session: item.session, trade })) : []);
        return [...of(2 * k, item.b), ...of(2 * k + 1, item.a)];
      }),
    )
    .sort((x, y) => x.trade.entry - y.trade.entry || x.preset - y.preset);
}

/** Setups more than one preset took: the same contract, side and entry candle. */
export function sharedSetups(trades: TogetherTrade[]): number {
  const takers = new Map<string, Set<number>>();
  for (const { preset, session, trade } of trades) {
    const id = `${session.key}|${trade.entry}|${trade.side}`;
    takers.set(id, (takers.get(id) ?? new Set()).add(preset));
  }
  return [...takers.values()].filter((s) => s.size > 1).length;
}

/** Totals of several presets as one: the net and trades add up, the win rate is over all their trades. */
export function sumTallies<T extends { net: number; count: number; winRate: number }>(list: (T | undefined)[]): { net: number; count: number; winRate: number } | undefined {
  if (!list.length || list.some((t) => !t)) return undefined;
  const all = list as T[];
  const count = all.reduce((n, t) => n + t.count, 0);
  return { net: all.reduce((n, t) => n + t.net, 0), count, winRate: count ? all.reduce((n, t) => n + t.winRate * t.count, 0) / count : 0 };
}
