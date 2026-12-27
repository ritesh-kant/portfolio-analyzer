/** One broker-neutral order model, the way TradingView's Broker API hides each broker behind the same calls. */
export type BrokerId = 'upstox' | 'kite' | 'dhan' | 'delta';
export type Side = 'buy' | 'sell';
/** `stop` is a stop-loss-market order: nothing rests on the book until the trigger trades. */
export type OrderKind = 'market' | 'limit' | 'stop';
/** `intraday` squares off the same day (Upstox I / Kite MIS / Dhan INTRADAY); `delivery` is held (D / CNC). */
export type Product = 'intraday' | 'delivery';

export interface PlaceOrder {
  /** Caller-generated id; a repeat inside a couple of minutes is refused, so a double click cannot send two orders. */
  clientId: string;
  /** NSE trading symbol without the .NS suffix. */
  symbol: string;
  side: Side;
  kind: OrderKind;
  qty: number;
  /** Limit price (limit orders). */
  price?: number;
  /** Trigger price (stop orders). */
  trigger?: number;
  product: Product;
  /** Last chart price, used only to size a market order against the notional cap. */
  refPrice?: number;
  /** Futures brokers only: where the loss is cut, held by the broker itself. Required to open a position there. */
  stopLoss?: number;
  /** Futures brokers only: may shrink or close a position, never open or grow one. */
  closeOnly?: boolean;
}

/** A change to a still-open order: the whole new shape, so every broker gets every field it requires. */
export interface ModifyOrder {
  orderId: string;
  kind: OrderKind;
  qty: number;
  price?: number;
  trigger?: number;
  /** Last chart price, used only to size a market order against the notional cap. */
  refPrice?: number;
}

export type OrderStatus = 'open' | 'complete' | 'cancelled' | 'rejected';

export interface BrokerOrder {
  id: string;
  symbol: string;
  side: Side;
  kind: OrderKind;
  product: Product;
  qty: number;
  filledQty: number;
  price: number;
  avgPrice: number;
  status: OrderStatus;
  /** The broker's own status string, kept because it explains rejections. */
  rawStatus: string;
  message?: string;
  /** Unix seconds. */
  time: number;
}

export interface BrokerPosition {
  symbol: string;
  product: Product;
  /** Signed: > 0 long, < 0 short. */
  qty: number;
  avg: number;
  ltp: number;
  pnl: number;
}

/** What the chart needs from a broker; an implementation is bound to one day's access token. */
export interface TradingBroker {
  profile(): Promise<{ user: string }>;
  orders(): Promise<BrokerOrder[]>;
  positions(): Promise<BrokerPosition[]>;
  place(order: PlaceOrder): Promise<{ orderId: string }>;
  modify(order: ModifyOrder): Promise<void>;
  cancel(orderId: string): Promise<void>;
  /** Money in the account, in rupees. */
  balance?(): Promise<number>;
}

/** A broker of leveraged futures: quantities are contracts, and every opening order carries a stop loss. */
export interface FuturesRules {
  /** Rupees one contract is worth per unit of price; refuses a symbol it does not trade. */
  inrPerPoint(symbol: string): number;
  /** A practice account: no real money, so BROKER_LIVE_ORDERS does not have to be on. */
  demo(): boolean;
}

/** Signals from a broker's order-update push feed; the payload is not parsed, the chart re-reads the order book. */
export interface OrderFeedHandlers {
  onUpdate(): void;
  onState(state: 'live' | 'down', why?: string): void;
}

export interface BrokerDefinition {
  id: BrokerId;
  name: string;
  /** API key and secret are present in the environment. */
  configured(): boolean;
  /** Brokers with no daily login (Delta signs every request with its key): the session while the key is set, else null. */
  session?(): string | null;
  futures?: FuturesRules;
  /** Where to send the browser to log in; may first ask the broker for a login session (Dhan). */
  loginUrl(state: string): string | Promise<string>;
  /**
   * false when the broker's redirect cannot carry our `state` back (Dhan returns only `tokenId`). The callback then
   * checks only that this browser started a login in the last 10 minutes, and `exchange` must pin the account.
   */
  redirectHasState?: boolean;
  /** Trade the redirect's query for an access token. */
  exchange(query: URLSearchParams): Promise<string>;
  connect(token: string): TradingBroker;
  /** Open the broker's order-update WebSocket; returns a close function. */
  orderFeed?(token: string, h: OrderFeedHandlers): () => void;
  /** Load anything the first order would otherwise wait for (instrument master). */
  warm?(): Promise<void>;
}

export class BrokerError extends Error {
  constructor(
    message: string,
    readonly status = 502,
  ) {
    super(message);
  }
}
