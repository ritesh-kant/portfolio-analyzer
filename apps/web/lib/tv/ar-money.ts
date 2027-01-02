import { type CostBreakdown, grossPoints, tradeCost } from './strategy-tester.ts';

/**
 * Money view of one AR paper trade for the /ar-auto review: what the position was worth, what it earned gross, every
 * charge itemised, and what is left net. The trader books gross only (ar-trader/core.ts), so the charges are worked out
 * here with the Strategy Tester's own model (`tradeCost`): ₹20 brokerage a side + STT, exchange, SEBI, stamp duty
 * and GST for NSE futures; no slippage (a paper fill is already at the price it was booked at).
 */

export interface MoneyTrade {
  dir: 'long' | 'short';
  qty: number;
  entry: number | null;
  exit: number | null;
  pnl: number | null;
  pointValue?: number;
  currency?: string;
  /** A second lot of `qty` taken at the target; it leaves with the first and pays its own charges. */
  add?: { price: number };
  status: string;
}

/** Estimated futures margin (SPAN + exposure) as a share of position value; brokers differ, ~10-15% for index and stock futures. */
export const MARGIN_RATE = 0.12;

export interface TradeMoney {
  /** Position value at entry: entry price × quantity (× point value). What the trade put in. */
  invested: number;
  /** Estimated margin blocked: `MARGIN_RATE` × invested. */
  margin: number;
  gross: number;
  charges: CostBreakdown;
  net: number;
  /** Net ÷ invested, in %. */
  netPct: number;
}

/** null for a cancelled or still-open trade: there is no result to price. */
export function tradeMoney(t: MoneyTrade): TradeMoney | null {
  if (t.status !== 'closed' || t.entry == null || t.exit == null || t.pnl == null) return null;
  const pv = t.pointValue ?? 1;
  const nse = t.currency == null || t.currency === '₹';
  const cfg = nse
    ? { instrument: 'NSEFUT', contracts: 1, commission: null, slipTicks: 0, lot: t.qty }
    : { instrument: 'NQ', contracts: t.qty, commission: null, slipTicks: 0 };
  const charges = tradeCost(cfg, { dir: t.dir, entry: t.entry, add: t.add }, t.exit);
  const invested = (t.entry + (t.add?.price ?? 0)) * t.qty * pv;
  return { invested, margin: invested * MARGIN_RATE, gross: t.pnl, charges, net: t.pnl - charges.total, netPct: invested > 0 ? ((t.pnl - charges.total) / invested) * 100 : 0 };
}

/** What a filled trade makes at `price`, before charges; 0 without a fill. */
export function grossAt(t: Pick<MoneyTrade, 'dir' | 'qty' | 'entry' | 'pointValue' | 'add'>, price: number): number {
  return t.entry == null ? 0 : grossPoints({ dir: t.dir, entry: t.entry, add: t.add }, price) * t.qty * (t.pointValue ?? 1);
}

/** What an open trade would make if it were closed at `price`, with the same charges as a closed one; null when it is not open. */
export function openMoney(t: MoneyTrade, price: number): TradeMoney | null {
  if (t.status !== 'open' || t.entry == null) return null;
  return tradeMoney({ ...t, status: 'closed', exit: price, pnl: grossAt(t, price) });
}

export interface MoneySum {
  trades: number;
  invested: number;
  margin: number;
  gross: number;
  charges: number;
  /** The charges split: brokerage, STT, exchange, SEBI, stamp duty, GST. */
  parts: Omit<CostBreakdown, 'slippage' | 'total'>;
  net: number;
}

export function sumMoney(ms: (TradeMoney | null)[]): MoneySum {
  const s: MoneySum = { trades: 0, invested: 0, margin: 0, gross: 0, charges: 0, parts: { commission: 0, stt: 0, exchange: 0, sebi: 0, stamp: 0, gst: 0 }, net: 0 };
  for (const m of ms) {
    if (!m) continue;
    s.trades++;
    s.invested += m.invested;
    s.margin += m.margin;
    s.gross += m.gross;
    s.charges += m.charges.total;
    for (const k of Object.keys(s.parts) as (keyof MoneySum['parts'])[]) s.parts[k] += m.charges[k];
    s.net += m.net;
  }
  return s;
}
