import { marginRate } from './recorded-capital.ts';
import type { TogetherTrade } from './recorded-together.ts';
import { INSTRUMENTS } from './strategy-tester.ts';

/**
 * What recorded trades would have made with a given amount of money, all presets sharing it. A trade locks its deposit
 * while it is open; when it closes the deposit is free again and its net joins the balance. One whose deposit is more
 * than the free money is skipped. Not modelled: a broker also takes an open trade's running loss off the free money.
 */

export interface SimTrade extends TogetherTrade {
  /** `trade` with the money of all its lots; `one` is the replayed trade itself. */
  one: TogetherTrade['trade'];
  deposit: number;
  /** Money not locked in other trades just before the entry (below 0 after losses). */
  free: number;
  /** Markets of the trades that held the rest. */
  holding: string[];
}

export interface MoneyRun {
  taken: SimTrade[];
  skipped: SimTrade[];
  /** The balance after the last trade. */
  end: number;
  /** The most the stops of the trades open together could have cost, after charges; null when a stop is unknown. */
  risk: number | null;
}

/** The part of a trade's charges that is per order, not per unit: the second lot of the same order does not pay it. */
const flatFee = (key: string) => {
  if (key.startsWith('DELTA|')) return 0;
  const { commission, levies } = INSTRUMENTS.find((i) => i.id === 'NSEFUT')!;
  return 2 * commission * (1 + (levies?.gst ?? 0));
};

/** Every trade with `lots` lots, in the order they ask for the money: entry time, then the preset that went live first. Null when a deposit is not known. */
export function sizedTrades(trades: TogetherTrade[], lots: number, since: number[] = []): SimTrade[] | null {
  const out: SimTrade[] = [];
  for (const t of trades) {
    const { entryPrice, qty, add, cost, net, size } = t.trade;
    const rate = marginRate(t.session);
    if (rate == null || entryPrice == null || qty == null) return null;
    const saved = (lots - 1) * (cost == null ? 0 : flatFee(t.session.key));
    out.push({
      ...t,
      one: t.trade,
      trade: { ...t.trade, qty: qty * lots, net: net * lots + saved, ...(cost == null ? {} : { cost: cost * lots - saved }), ...(size == null ? {} : { size: size * lots }) },
      // a second lot taken at the target needs its money by then: kept ready from the start
      deposit: rate * (entryPrice + (add?.price ?? 0)) * qty * lots,
      free: 0,
      holding: [],
    });
  }
  return out.sort((x, y) => x.trade.entry - y.trade.entry || (since[x.preset] ?? 0) - (since[y.preset] ?? 0) || x.preset - y.preset);
}

/** As in `peakMargin`: a trade ending on the candle another starts on has freed its money, one ending on its own entry candle still needed it. */
const freedAt = ({ entry, exit }: SimTrade['trade']) => Math.max(exit, entry + 1);
const lossAtStop = ({ trade: t }: SimTrade) => (t.stop == null || t.entryPrice == null || t.qty == null ? NaN : Math.abs(t.entryPrice - t.stop) * t.qty + (t.cost ?? 0));

/** `sized` from `sizedTrades`. */
export function simulateMoney(sized: SimTrade[], start: number): MoneyRun {
  let balance = start;
  let open: SimTrade[] = [];
  let risk = 0;
  const taken: SimTrade[] = [];
  const skipped: SimTrade[] = [];
  for (const t of sized) {
    const now = t.trade.entry;
    for (const o of open) if (freedAt(o.trade) <= now) balance += o.trade.net;
    open = open.filter((o) => freedAt(o.trade) > now);
    const free = balance - open.reduce((sum, o) => sum + o.deposit, 0);
    const row = { ...t, free, holding: [...new Set(open.map((o) => o.session.market))] };
    if (t.deposit > free) {
      skipped.push(row);
      continue;
    }
    open.push(row);
    taken.push(row);
    risk = Math.max(risk, open.reduce((sum, o) => sum + lossAtStop(o), 0));
  }
  return { taken, skipped, end: open.reduce((sum, o) => sum + o.trade.net, balance), risk: Number.isNaN(risk) ? null : risk };
}

/** The least money that takes every trade: earlier results help pay for later deposits, or eat into them. */
export function moneyForAll(sized: SimTrade[]): number {
  return Math.max(0, ...simulateMoney(sized, 1e12).taken.map((t) => t.deposit - (t.free - 1e12)));
}

/** "₹2,50,000", "2.5 L", "3 lakh" or "1 cr" as rupees; null when it is no amount. */
export function parseMoney(text: string): number | null {
  const m = /^₹?\s*([\d,]*\.?\d+)\s*(l|lakhs?|lacs?|cr|crores?|k)?$/i.exec(text.trim());
  if (!m) return null;
  const unit = m[2]?.toLowerCase();
  const n = Math.round(Number(m[1]!.replace(/,/g, '')) * (!unit ? 1 : unit.startsWith('l') ? 1e5 : unit.startsWith('c') ? 1e7 : 1e3));
  return n > 0 && n <= 1e10 ? n : null;
}
