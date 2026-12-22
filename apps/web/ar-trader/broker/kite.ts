import { createHash } from 'node:crypto';
import {
  type FutureSpec,
  type LiveBroker,
  LiveBrokerError,
  type LiveOrder,
  type LivePosition,
  type NewOrder,
  type OrderChange,
  type OrderState,
  type OrderType,
} from './types.ts';

/**
 * Zerodha Kite Connect v3, NSE futures (NFO), intraday (MIS). Separate from the chart's order ticket
 * (`lib/broker/kite.ts`), which is NSE cash only.
 *
 * MIS on purpose: if everything here fails, Zerodha itself squares the position off near the close.
 *
 * Facts this relies on (kite.trade/docs/connect/v3, read 2026-12-22):
 *   - MARKET and SL-M need `market_protection`; -1 = the exchange's automatic band.
 *   - A placement reply only says the request was registered: the outcome is read from GET /orders.
 *   - At most 25 modifications per order; 10 orders a second.
 *   - The access token dies at 06:00 the next day.
 *   - Since 1 April 2026 orders are accepted only from the static IP registered in the developer profile.
 */

const API = 'https://api.kite.trade';
const TIMEOUT_MS = 6000;

interface Envelope<T> {
  status?: string;
  data?: T;
  message?: string;
  error_type?: string;
}

interface RawOrder {
  order_id: string;
  exchange: string;
  product: string;
  tradingsymbol: string;
  transaction_type: string;
  order_type: string;
  quantity: number;
  filled_quantity: number;
  price: number;
  trigger_price: number;
  average_price: number;
  status: string;
  status_message?: string | null;
  tag?: string | null;
}

export function kiteState(raw: string): OrderState {
  const s = raw.toUpperCase();
  if (s === 'COMPLETE') return 'complete';
  if (s === 'REJECTED') return 'rejected';
  if (s.startsWith('CANCELLED')) return 'cancelled';
  if (s === 'TRIGGER PENDING') return 'trigger-pending';
  if (s === 'OPEN') return 'open';
  return 'pending'; // PUT ORDER REQ RECEIVED, VALIDATION PENDING, OPEN PENDING, MODIFY …, CANCEL PENDING
}

const orderType = (s: string): OrderType => (s === 'MARKET' || s === 'LIMIT' ? s : 'SL-M');

export interface KiteAuth {
  apiKey: string;
  accessToken: string;
}

export class KiteFutures implements LiveBroker {
  readonly name = 'Zerodha';
  private readonly auth: KiteAuth;
  private readonly fetcher: typeof fetch;
  constructor(auth: KiteAuth, fetcher: typeof fetch = fetch) {
    this.auth = auth;
    this.fetcher = fetcher;
  }

  private async call<T>(method: string, path: string, body?: URLSearchParams | object): Promise<T> {
    let res: Response;
    let env: Envelope<T>;
    try {
      const form = body instanceof URLSearchParams;
      res = await this.fetcher(`${API}${path}`, {
        method,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          'X-Kite-Version': '3',
          Authorization: `token ${this.auth.apiKey}:${this.auth.accessToken}`,
          ...(body ? { 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json' } : {}),
        },
        body: body == null ? undefined : form ? body : JSON.stringify(body),
      });
      env = (await res.json()) as Envelope<T>;
    } catch (e) {
      throw new LiveBrokerError('unknown', `no answer from Kite (${e instanceof Error ? e.name : 'error'})`);
    }
    if (res.ok && env.status !== 'error') return env.data as T;
    const why = env.message ?? `HTTP ${res.status}`;
    if (res.status === 403 && (env.error_type === 'TokenException' || !env.error_type)) throw new LiveBrokerError('auth', why);
    // the OMS did not answer Kite, or Kite could not read it: the request may have gone through
    if (res.status >= 500 || env.error_type === 'NetworkException' || env.error_type === 'DataException') throw new LiveBrokerError('unknown', why);
    throw new LiveBrokerError('refused', why);
  }

  async orders(): Promise<LiveOrder[]> {
    const rows = (await this.call<RawOrder[] | null>('GET', '/orders')) ?? [];
    return rows
      .filter((r) => r.exchange === 'NFO')
      .map((r) => ({
        id: r.order_id,
        tag: r.tag ?? null,
        symbol: r.tradingsymbol,
        side: r.transaction_type === 'SELL' ? 'SELL' : 'BUY',
        type: orderType(r.order_type),
        state: kiteState(r.status),
        qty: r.quantity,
        filled: r.filled_quantity,
        avg: r.average_price,
        price: r.price,
        trigger: r.trigger_price,
        message: [r.status, r.status_message].filter(Boolean).join(': '),
      }));
  }

  async positions(): Promise<LivePosition[]> {
    const d = await this.call<{ net?: { exchange: string; product: string; tradingsymbol: string; quantity: number }[] }>('GET', '/portfolio/positions');
    return (d.net ?? []).filter((p) => p.exchange === 'NFO' && p.product === 'MIS' && p.quantity !== 0).map((p) => ({ symbol: p.tradingsymbol, qty: p.quantity }));
  }

  private shape(form: URLSearchParams, o: { type: OrderType; price?: number; trigger?: number }) {
    form.set('order_type', o.type);
    if (o.type === 'LIMIT') form.set('price', String(o.price));
    if (o.type === 'SL-M') form.set('trigger_price', String(o.trigger));
    if (o.type !== 'LIMIT') form.set('market_protection', '-1');
    return form;
  }

  async place(o: NewOrder): Promise<string> {
    const form = this.shape(
      new URLSearchParams({ exchange: 'NFO', tradingsymbol: o.symbol, transaction_type: o.side, quantity: String(o.qty), product: 'MIS', validity: 'DAY', tag: o.tag }),
      o,
    );
    const d = await this.call<{ order_id?: string } | null>('POST', '/orders/regular', form);
    if (!d?.order_id) throw new LiveBrokerError('unknown', 'Kite answered without an order id');
    return d.order_id;
  }

  async modify(id: string, c: OrderChange): Promise<void> {
    await this.call('PUT', `/orders/regular/${encodeURIComponent(id)}`, this.shape(new URLSearchParams({ quantity: String(c.qty), validity: 'DAY' }), c));
  }

  async cancel(id: string): Promise<void> {
    await this.call('DELETE', `/orders/regular/${encodeURIComponent(id)}`);
  }

  async margin(o: NewOrder): Promise<{ required: number; available: number }> {
    const [need, funds] = await Promise.all([
      this.call<{ total: number }[]>('POST', '/margins/orders', [
        { exchange: 'NFO', tradingsymbol: o.symbol, transaction_type: o.side, variety: 'regular', product: 'MIS', order_type: o.type, quantity: o.qty, price: o.price ?? 0, trigger_price: o.trigger ?? 0 },
      ]),
      this.call<{ net: number }>('GET', '/user/margins/equity'),
    ]);
    const required = need?.[0]?.total;
    if (!(typeof required === 'number' && required > 0) || typeof funds?.net !== 'number') throw new LiveBrokerError('unknown', 'Kite gave no margin figures');
    return { required, available: funds.net };
  }

  async profile(): Promise<string> {
    const d = await this.call<{ user_id?: string }>('GET', '/user/profile');
    return d.user_id ?? 'unknown';
  }

  /** The contracts Kite lists on NFO, so ours can be checked against them before the first order of the day. */
  async futures(): Promise<Map<string, FutureSpec>> {
    const res = await this.fetcher(`${API}/instruments/NFO`, {
      signal: AbortSignal.timeout(30_000),
      headers: { 'X-Kite-Version': '3', Authorization: `token ${this.auth.apiKey}:${this.auth.accessToken}` },
    });
    if (!res.ok) throw new LiveBrokerError(res.status === 403 ? 'auth' : 'unknown', `instrument list: HTTP ${res.status}`);
    return parseInstruments(await res.text());
  }
}

/** Kite's instruments CSV → its futures by trading symbol. */
export function parseInstruments(csv: string): Map<string, FutureSpec> {
  const [head = '', ...lines] = csv.trim().split(/\r?\n/);
  const cols = head.split(',');
  const at = (name: string) => cols.indexOf(name);
  const [sym, type, lot, tick, exp] = [at('tradingsymbol'), at('instrument_type'), at('lot_size'), at('tick_size'), at('expiry')];
  const out = new Map<string, FutureSpec>();
  if ([sym, type, lot, tick, exp].some((i) => i < 0)) return out;
  for (const line of lines) {
    const f = line.split(',');
    if (f[type] !== 'FUT') continue;
    out.set(f[sym]!, { symbol: f[sym]!, lotSize: Number(f[lot]), tickSize: Number(f[tick]), expiry: f[exp]! });
  }
  return out;
}

export const kiteLoginUrl = (apiKey: string) => `https://kite.zerodha.com/connect/login?${new URLSearchParams({ v: '3', api_key: apiKey })}`;

/** The one-time `request_token` from the login redirect → today's access token. */
export async function kiteExchange(apiKey: string, apiSecret: string, requestToken: string, fetcher: typeof fetch = fetch): Promise<string> {
  const checksum = createHash('sha256').update(apiKey + requestToken + apiSecret).digest('hex');
  const res = await fetcher(`${API}/session/token`, {
    method: 'POST',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { 'X-Kite-Version': '3', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ api_key: apiKey, request_token: requestToken, checksum }),
  });
  const body = (await res.json().catch(() => ({}))) as Envelope<{ access_token?: string }>;
  if (!res.ok || !body.data?.access_token) throw new LiveBrokerError('auth', body.message ?? `token exchange: HTTP ${res.status}`);
  return body.data.access_token;
}
