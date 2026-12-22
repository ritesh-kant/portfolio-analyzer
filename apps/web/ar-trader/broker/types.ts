/**
 * What the live executor needs from a broker, for index and stock futures on one account. Two implementations:
 * `kite.ts` (Zerodha, real orders) and `sim.ts` (fills from live or recorded quotes: shadow mode, replays, tests).
 */

export type Side = 'BUY' | 'SELL';
/** `SL-M`: a stop-loss-market order, resting at the exchange until its trigger trades. */
export type OrderType = 'MARKET' | 'LIMIT' | 'SL-M';

export interface NewOrder {
  /** Our own id, unique per order (alphanumeric, ≤ 20): how an order is found again when the reply was lost. */
  tag: string;
  /** The broker's trading symbol, e.g. NIFTY26DECFUT. */
  symbol: string;
  side: Side;
  type: OrderType;
  /** Units (lots × lot size). */
  qty: number;
  price?: number;
  trigger?: number;
}

export interface OrderChange {
  type: OrderType;
  qty: number;
  price?: number;
  trigger?: number;
}

export type OrderState =
  /** Accepted by the broker, not at the exchange yet (validation, open pending, modify pending …). */
  | 'pending'
  /** Resting at the exchange; for an SL-M: its trigger has NOT traded. */
  | 'trigger-pending'
  | 'open'
  | 'complete'
  | 'cancelled'
  | 'rejected';

export interface LiveOrder {
  id: string;
  tag: string | null;
  symbol: string;
  side: Side;
  type: OrderType;
  state: OrderState;
  qty: number;
  filled: number;
  avg: number;
  price: number;
  trigger: number;
  /** The broker's own words, for logs and alerts. */
  message: string;
}

export interface LivePosition {
  symbol: string;
  /** Signed units: > 0 long, < 0 short. */
  qty: number;
}

export interface FutureSpec {
  symbol: string;
  lotSize: number;
  tickSize: number;
  /** YYYY-MM-DD. */
  expiry: string;
}

export interface LiveBroker {
  readonly name: string;
  /** Today's orders. */
  orders(): Promise<LiveOrder[]>;
  /** Open intraday futures positions. */
  positions(): Promise<LivePosition[]>;
  place(o: NewOrder): Promise<string>;
  modify(id: string, c: OrderChange): Promise<void>;
  cancel(id: string): Promise<void>;
  /** ₹ this order would block, and ₹ free now. */
  margin(o: NewOrder): Promise<{ required: number; available: number }>;
}

/**
 * `refused`: the broker answered and did not take the request, so nothing happened.
 * `unknown`: no usable answer (timeout, 5xx, network): the order MAY exist. Never resend; look it up by tag.
 * `auth`: today's login is missing or was invalidated.
 */
export type FailKind = 'refused' | 'unknown' | 'auth';

export class LiveBrokerError extends Error {
  readonly kind: FailKind;
  constructor(kind: FailKind, message: string) {
    super(message);
    this.kind = kind;
  }
}
