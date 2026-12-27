import { createHmac } from 'node:crypto';
import { DELTA_INR, DELTA_MARKETS } from '../tv/delta-market';
import { limits } from './guards';
import {
  BrokerError,
  type BrokerDefinition,
  type BrokerOrder,
  type BrokerPosition,
  type ModifyOrder,
  type PlaceOrder,
  type TradingBroker,
} from './types';

/**
 * The user's own Delta Exchange India account (https://docs.delta.exchange). There is no daily login: every request is
 * signed with a key and secret from the server's environment. `delta` is what the chart's broker panel talks to;
 * `placeDelta` is the one way an order goes out. The AR trader does not use it yet.
 */
const LIVE_API = 'https://api.india.delta.exchange';
/** Delta's demo account: its own keys, no real money. */
const DEMO_API = 'https://cdn-ind.testnet.deltaex.org';

const env = () => ({
  key: process.env.DELTA_API_KEY ?? '',
  secret: process.env.DELTA_API_SECRET ?? '',
  demo: process.env.DELTA_TESTNET === 'true',
});

export const deltaConfigured = () => !!env().key && !!env().secret;
export const deltaDemo = () => env().demo;

/** HMAC-SHA256 of method + seconds + path + query + body, in hex. */
export const deltaSignature = (secret: string, method: string, timestamp: string, path: string, query = '', body = '') =>
  createHmac('sha256', secret).update(method + timestamp + path + query + body).digest('hex');

interface DeltaReply<T> {
  success?: boolean;
  result?: T;
  error?: string | { code?: string; context?: { client_ip?: string } };
}

/** Delta's error codes a user can do something about. */
function explain(code: string, ip: string | undefined): string {
  switch (code) {
    case 'ip_not_whitelisted_for_api_key':
      return `Delta does not allow this key from here. Add ${ip ? `the address ${ip}` : 'this computer’s internet address'} to the key’s allowed list.`;
    case 'invalid_api_key':
    case 'InvalidApiKey':
      return `Delta does not know this key. ${env().demo ? 'DELTA_TESTNET is on, so it must be a key of the demo account.' : 'A key of the demo account needs DELTA_TESTNET=true.'}`;
    case 'UnauthorizedApiAccess':
      return 'This key may not read the account: it needs the Trading permission.';
    case 'SignatureExpired':
    case 'expired_signature':
      return 'This computer’s clock is more than 5 seconds off. Correct it and try again.';
    case 'Signature Mismatch':
    case 'SignatureMismatch':
      return 'The secret does not belong to this key.';
    case 'insufficient_margin':
    case 'insufficient_commission':
      return 'There is not enough money in the Delta account for this order.';
    default:
      return `Delta refused: ${code}`;
  }
}

async function call<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, payload?: object, query = ''): Promise<T> {
  const { key, secret, demo } = env();
  if (!key || !secret) throw new BrokerError('Delta’s API key and secret are not set on the server', 400);
  const body = payload ? JSON.stringify(payload) : '';
  const timestamp = String(Math.floor(Date.now() / 1000));
  let res: Response;
  try {
    res = await fetch(`${demo ? DEMO_API : LIVE_API}${path}${query}`, {
      method,
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
      headers: {
        Accept: 'application/json',
        'User-Agent': 'node',
        'api-key': key,
        timestamp,
        signature: deltaSignature(secret, method, timestamp, path, query, body),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body } : {}),
    });
  } catch {
    throw new BrokerError('Delta did not answer', 502);
  }
  const reply = (await res.json().catch(() => ({}))) as DeltaReply<T>;
  if (!res.ok || reply.success === false || reply.error) {
    const code = typeof reply.error === 'string' ? reply.error : (reply.error?.code ?? `HTTP ${res.status}`);
    const ip = typeof reply.error === 'object' ? reply.error.context?.client_ip : undefined;
    // never 401: to the panel that means "sign in again", and Delta has no sign-in, only a key to correct
    throw new BrokerError(explain(code, ip), 502);
  }
  return reply.result as T;
}

/** The money in the account, in rupees at Delta's fixed rate. Also the test of the connection. */
export async function deltaBalance(): Promise<{ inr: number }> {
  const wallets = await call<{ asset_symbol?: string; balance?: string }[]>('GET', '/v2/wallet/balances');
  const usd = (wallets ?? []).find((w) => w.asset_symbol === 'USD');
  return { inr: Number(usd?.balance ?? 0) * DELTA_INR };
}

export interface DeltaOrder {
  /** "BTCUSD" … */
  symbol: string;
  side: 'buy' | 'sell';
  /** Whole contracts (`DELTA_MARKETS.contractSize`). */
  contracts: number;
  /** Buy or sell at this price or better; absent = at the price on offer. */
  limit?: number;
  /** Where the loss is cut: Delta itself holds this order, so it works with the app switched off. Required unless `closeOnly`. */
  stop?: number;
  target?: number;
  /** Only shrinks or closes a position (reduce-only at Delta): no stop, no cap, any market of the account. */
  closeOnly?: boolean;
  /** The last price, to size the order against the cap. */
  price: number;
  /** The caller's own id (up to 32 characters). */
  clientId: string;
}

function marketOf(symbol: string) {
  const market = DELTA_MARKETS.find((m) => m.symbol === symbol);
  if (!market) throw new BrokerError(`${symbol} is not one of the markets traded on Delta`, 400);
  return market;
}

/** To the market's tick: Delta refuses anything finer. */
const toTick = (p: number, tick: number) => String(Number((Math.round(p / tick) * tick).toFixed(6)));

/**
 * Send one order with its stop. Refused unless BROKER_LIVE_ORDERS=true (or the demo account is used), over
 * BROKER_MAX_ORDER_INR, for a market other than the three, without a stop, or with it on the wrong side.
 */
export async function placeDelta(o: DeltaOrder): Promise<{ orderId: string }> {
  const { live, maxNotional } = limits();
  if (!live && !env().demo) throw new BrokerError('Live orders are off. Set BROKER_LIVE_ORDERS=true on the server to enable them.', 403);
  if (o.side !== 'buy' && o.side !== 'sell') throw new BrokerError('bad side', 400);
  if (!Number.isInteger(o.contracts) || o.contracts < 1) throw new BrokerError('contracts must be a whole number', 400);
  if (!/^[A-Za-z0-9_-]{8,32}$/.test(o.clientId)) throw new BrokerError('clientId required', 400);
  if (o.closeOnly) {
    if (o.limit != null || o.stop != null || o.target != null) throw new BrokerError('closing goes at the price on offer', 400);
    const closed = await call<{ id: number | string }>('POST', '/v2/orders', {
      product_symbol: o.symbol,
      size: o.contracts,
      side: o.side,
      order_type: 'market_order',
      reduce_only: true,
      client_order_id: o.clientId,
    });
    return { orderId: String(closed.id) };
  }
  const market = marketOf(o.symbol);
  if (o.stop == null) throw new BrokerError('stop loss required', 400);
  for (const p of [o.price, o.stop, ...(o.limit == null ? [] : [o.limit]), ...(o.target == null ? [] : [o.target])])
    if (!(Number.isFinite(p) && p > 0)) throw new BrokerError('prices must be above zero', 400);
  const at = o.limit ?? o.price;
  const past = (level: number) => (o.side === 'buy' ? level > at : level < at);
  if (o.stop === at || past(o.stop)) throw new BrokerError('the stop is on the wrong side of the price', 400);
  if (o.target != null && !past(o.target)) throw new BrokerError('the target is on the wrong side of the price', 400);
  const inr = Math.max(at, o.price) * o.contracts * market.contractSize * DELTA_INR;
  if (!(inr <= maxNotional)) throw new BrokerError(`order value ₹${Math.round(inr)} is over the cap of ₹${maxNotional}`, 400);
  const tick = (p: number) => toTick(p, market.tick);
  const placed = await call<{ id: number | string }>('POST', '/v2/orders', {
    product_symbol: market.symbol,
    size: o.contracts,
    side: o.side,
    ...(o.limit == null ? { order_type: 'market_order' } : { order_type: 'limit_order', limit_price: tick(o.limit) }),
    bracket_stop_trigger_method: 'last_traded_price',
    bracket_stop_loss_price: tick(o.stop),
    ...(o.target == null ? {} : { bracket_take_profit_price: tick(o.target) }),
    client_order_id: o.clientId,
  });
  return { orderId: String(placed.id) };
}

interface RawOrder {
  id: number;
  product_id: number;
  product_symbol: string;
  size: number;
  unfilled_size: number;
  side: 'buy' | 'sell';
  order_type: string;
  limit_price?: string | null;
  stop_order_type?: string | null;
  stop_price?: string | null;
  average_fill_price?: string | null;
  cancellation_reason?: string | null;
  reduce_only?: boolean;
  bracket_order?: boolean | null;
  state: 'open' | 'pending' | 'closed' | 'cancelled';
  /** Microseconds. */
  created_at: string;
}

interface RawPosition {
  product_symbol: string;
  /** Contracts, below zero for a short. */
  size: number;
  entry_price: string;
  mark_price?: string | null;
  unrealized_pnl?: string | null;
}

const STATUS = { open: 'open', pending: 'open', closed: 'complete', cancelled: 'cancelled' } as const;
const WAITING: Record<string, string> = { stop_loss_order: 'stop loss, waiting', take_profit_order: 'target, waiting' };

const toOrder = (r: RawOrder): BrokerOrder => ({
  id: String(r.id),
  symbol: r.product_symbol,
  side: r.side,
  // a stop loss and a target both wait for their trigger price
  kind: r.stop_order_type ? 'stop' : r.order_type === 'market_order' ? 'market' : 'limit',
  product: 'delivery', // perpetual: nothing is squared off at the end of the day
  qty: r.size,
  filledQty: r.size - r.unfilled_size,
  price: Number((r.stop_order_type ? r.stop_price : r.limit_price) ?? 0),
  avgPrice: Number(r.average_fill_price ?? 0),
  status: STATUS[r.state] ?? 'open',
  rawStatus: (r.state === 'pending' && WAITING[r.stop_order_type ?? '']) || (r.state === 'closed' ? 'filled' : r.state),
  message: r.cancellation_reason ?? undefined,
  time: Math.floor(Number(r.created_at) / 1e6) || 0,
});

class Delta implements TradingBroker {
  async profile() {
    // /v2/profile takes no API key (since 19.08.26); the orders and positions read with it prove the key
    return { user: env().demo ? 'Delta demo account' : 'Delta Exchange' };
  }

  async balance() {
    return (await deltaBalance()).inr;
  }

  async orders() {
    const since = (Date.now() - 86_400_000) * 1000;
    const [waiting, past] = await Promise.all([
      call<RawOrder[]>('GET', '/v2/orders', undefined, '?states=open,pending&page_size=50'),
      call<RawOrder[]>('GET', '/v2/orders/history', undefined, `?start_time=${since}&page_size=20`),
    ]);
    const open = waiting ?? [];
    const ids = new Set(open.map((r) => r.id));
    return [...open, ...(past ?? []).filter((r) => !ids.has(r.id))].map(toOrder);
  }

  /** Delta says this list can lag up to 10 seconds behind a fill. */
  async positions(): Promise<BrokerPosition[]> {
    return ((await call<RawPosition[]>('GET', '/v2/positions/margined')) ?? [])
      .filter((r) => r.size !== 0)
      .map((r) => ({
        symbol: r.product_symbol,
        product: 'delivery',
        qty: r.size,
        avg: Number(r.entry_price),
        ltp: Number(r.mark_price ?? 0),
        pnl: Number(r.unrealized_pnl ?? 0) * DELTA_INR,
      }));
  }

  place(o: PlaceOrder) {
    if (o.kind === 'stop') throw new BrokerError('Delta orders here are limit or market, with a stop loss', 400);
    return placeDelta({
      symbol: o.symbol,
      side: o.side,
      contracts: o.qty,
      ...(o.kind === 'limit' ? { limit: o.price } : {}),
      price: Number(o.refPrice ?? o.price),
      stop: o.stopLoss,
      closeOnly: o.closeOnly,
      clientId: o.clientId,
    });
  }

  private raw(orderId: string) {
    return call<RawOrder>('GET', `/v2/orders/${encodeURIComponent(orderId)}`);
  }

  async modify(m: ModifyOrder) {
    const { live, maxNotional } = limits();
    if (!live && !env().demo) throw new BrokerError('Live orders are off. Set BROKER_LIVE_ORDERS=true on the server to enable them.', 403);
    const r = await this.raw(m.orderId);
    if (toOrder(r).kind !== m.kind || m.kind === 'market') throw new BrokerError('Delta changes an order’s price or size, not its type', 400);
    const market = marketOf(r.product_symbol);
    const price = Number(m.kind === 'stop' ? m.trigger : m.price);
    if (!(price > 0)) throw new BrokerError('price required', 400);
    const inr = price * m.qty * market.contractSize * DELTA_INR;
    // a stop loss, a target or a closing order can always be moved: it only leads out
    const wayOut = r.reduce_only || (r.bracket_order && r.stop_order_type);
    if (!wayOut && inr > maxNotional) throw new BrokerError(`order value ₹${Math.round(inr)} is over the cap of ₹${maxNotional}`, 400);
    await call('PUT', '/v2/orders', {
      id: r.id,
      product_id: r.product_id,
      ...(m.qty === r.size ? {} : { size: m.qty }),
      [m.kind === 'stop' ? 'stop_price' : 'limit_price']: toTick(price, market.tick),
    });
  }

  async cancel(orderId: string) {
    const r = await this.raw(orderId);
    await call('DELETE', '/v2/orders', { id: r.id, product_id: r.product_id });
  }
}

const noLogin = () => {
  throw new BrokerError('Delta has no sign-in: its key is set on the server', 400);
};

export const delta: BrokerDefinition = {
  id: 'delta',
  name: 'Delta Exchange',
  configured: deltaConfigured,
  session: () => (deltaConfigured() ? (env().demo ? 'demo' : 'live') : null),
  futures: { inrPerPoint: (symbol) => marketOf(symbol).contractSize * DELTA_INR, demo: deltaDemo },
  loginUrl: noLogin,
  exchange: noLogin,
  connect: () => new Delta(),
};
