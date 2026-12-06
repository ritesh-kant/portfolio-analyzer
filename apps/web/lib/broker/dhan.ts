import { securityId } from './dhan-instruments';
import { jsonField, socketFeed } from './feed';
import {
  BrokerError,
  type BrokerDefinition,
  type BrokerOrder,
  type BrokerPosition,
  type ModifyOrder,
  type OrderKind,
  type OrderStatus,
  type PlaceOrder,
  type Product,
  type TradingBroker,
} from './types';

/**
 * DhanHQ v2 (https://dhanhq.co/docs/v2/). Login differs from Upstox / Kite: it is a three-step "consent" flow (the
 * server asks Dhan for a consentAppId, the browser logs in with it, Dhan redirects back with only `tokenId`, no
 * `state`). The redirect URL is fixed on the API key in web.dhan.co.
 * Like every Indian broker under SEBI's retail-algo rule, order place / modify / cancel only work from the account's
 * whitelisted static IP; reading orders and positions works from anywhere.
 */
const API = 'https://api.dhan.co/v2';
const AUTH = 'https://auth.dhan.co';

const ORDER_TYPE: Record<OrderKind, string> = { market: 'MARKET', limit: 'LIMIT', stop: 'STOP_LOSS_MARKET' };
const KIND: Record<string, OrderKind> = {
  MARKET: 'market',
  LIMIT: 'limit',
  STOP_LOSS: 'stop',
  STOP_LOSS_MARKET: 'stop',
};
const PRODUCT: Record<Product, string> = { intraday: 'INTRADAY', delivery: 'CNC' };

const env = () => ({
  clientId: process.env.DHAN_CLIENT_ID ?? '',
  appId: process.env.DHAN_API_KEY ?? '',
  appSecret: process.env.DHAN_API_SECRET ?? '',
});

interface DhanError {
  status?: string;
  errorType?: string;
  errorCode?: string;
  errorMessage?: string;
}

interface RawOrder {
  orderId: string;
  exchangeSegment: string;
  tradingSymbol: string;
  transactionType: string;
  orderType: string;
  productType: string;
  quantity: number;
  filledQty?: number;
  price: number;
  averageTradedPrice?: number;
  orderStatus: string;
  omsErrorDescription?: string | null;
  createTime?: string;
}

interface RawPosition {
  exchangeSegment: string;
  tradingSymbol: string;
  productType: string;
  netQty: number;
  buyAvg: number;
  sellAvg: number;
  realizedProfit: number;
  unrealizedProfit: number;
}

function status(raw: string): OrderStatus {
  const s = raw.toUpperCase();
  // CLOSED is a super order whose legs are all done
  if (s === 'TRADED' || s === 'CLOSED') return 'complete';
  if (s === 'REJECTED') return 'rejected';
  if (s === 'CANCELLED' || s === 'EXPIRED') return 'cancelled';
  return 'open';
}

/** Dhan's errors are `{errorType, errorCode, errorMessage}`; DH-901 is an invalid or expired token. */
function toError(body: DhanError, httpStatus: number, what: string): BrokerError {
  const expired = httpStatus === 401 || body.errorCode === 'DH-901' || body.errorType === 'Invalid_Authentication';
  const msg = body.errorMessage ?? `${what} HTTP ${httpStatus}`;
  return new BrokerError(body.errorCode ? `${msg} (${body.errorCode})` : msg, expired ? 401 : 502);
}

const isError = (b: unknown): b is DhanError =>
  !!b && typeof b === 'object' && !Array.isArray(b) && ('errorCode' in b || (b as DhanError).status === 'failure');

/** Dhan's "YYYY-MM-DD HH:MM:SS" timestamps are IST. */
const istSeconds = (t?: string) => {
  const ms = t ? Date.parse(`${t.replace(' ', 'T')}+05:30`) : NaN;
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
};

class Dhan implements TradingBroker {
  constructor(private readonly token: string) {}

  private async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(`${API}${path}`, {
      ...init,
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'access-token': this.token,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
    const text = await res.text();
    let body: unknown = {};
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      /* cancel can answer 202 with no JSON */
    }
    if (!res.ok || isError(body)) throw toError(isError(body) ? body : {}, res.status, 'Dhan');
    return body as T;
  }

  async profile() {
    const d = await this.call<{ dhanClientId?: string }>('/profile');
    return { user: d.dhanClientId ? `Dhan ${d.dhanClientId}` : 'Dhan' };
  }

  async orders(): Promise<BrokerOrder[]> {
    const rows = (await this.call<RawOrder[]>('/orders')) ?? [];
    return rows
      .filter((r) => r.exchangeSegment === 'NSE_EQ')
      .map((r) => ({
        id: r.orderId,
        symbol: r.tradingSymbol,
        side: r.transactionType === 'SELL' ? 'sell' : 'buy',
        kind: KIND[r.orderType] ?? 'limit',
        product: r.productType === 'CNC' ? 'delivery' : 'intraday',
        qty: r.quantity,
        filledQty: r.filledQty ?? 0,
        price: r.price,
        avgPrice: r.averageTradedPrice ?? 0,
        status: status(r.orderStatus),
        rawStatus: r.orderStatus,
        message: r.omsErrorDescription || undefined,
        time: istSeconds(r.createTime),
      }));
  }

  async positions(): Promise<BrokerPosition[]> {
    const rows = (await this.call<RawPosition[]>('/positions')) ?? [];
    return rows
      .filter((r) => r.exchangeSegment === 'NSE_EQ' && r.netQty !== 0)
      .map((r) => {
        const avg = r.netQty > 0 ? r.buyAvg : r.sellAvg;
        return {
          symbol: r.tradingSymbol,
          product: r.productType === 'CNC' ? 'delivery' : 'intraday',
          qty: r.netQty,
          avg,
          // Dhan's positions carry no LTP; back it out of the open P&L (long: (ltp−avg)·q, short: (avg−ltp)·|q|).
          ltp: avg + r.unrealizedProfit / r.netQty,
          pnl: r.realizedProfit + r.unrealizedProfit,
        };
      });
  }

  async place(o: PlaceOrder) {
    const id = await securityId(o.symbol);
    if (!id) throw new BrokerError(`no NSE equity instrument for ${o.symbol}`, 404);
    const d = await this.call<{ orderId: string }>('/orders', {
      method: 'POST',
      body: JSON.stringify({
        dhanClientId: env().clientId,
        // Dhan correlation ids: at most 30 of [A-Za-z0-9_-]
        correlationId: o.clientId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 30),
        transactionType: o.side === 'buy' ? 'BUY' : 'SELL',
        exchangeSegment: 'NSE_EQ',
        productType: PRODUCT[o.product],
        orderType: ORDER_TYPE[o.kind],
        validity: 'DAY',
        securityId: id,
        quantity: o.qty,
        disclosedQuantity: 0,
        price: o.kind === 'limit' ? o.price : 0,
        triggerPrice: o.kind === 'stop' ? o.trigger : 0,
        afterMarketOrder: false,
      }),
    });
    return { orderId: d.orderId };
  }

  async modify(m: ModifyOrder) {
    await this.call(`/orders/${encodeURIComponent(m.orderId)}`, {
      method: 'PUT',
      body: JSON.stringify({
        dhanClientId: env().clientId,
        orderId: m.orderId,
        orderType: ORDER_TYPE[m.kind],
        quantity: m.qty,
        price: m.kind === 'limit' ? m.price : 0,
        disclosedQuantity: 0,
        triggerPrice: m.kind === 'stop' ? m.trigger : 0,
        validity: 'DAY',
      }),
    });
  }

  async cancel(orderId: string) {
    await this.call(`/orders/${encodeURIComponent(orderId)}`, { method: 'DELETE' });
  }
}

async function authCall<T>(path: string): Promise<T> {
  const { appId, appSecret } = env();
  const res = await fetch(`${AUTH}${path}`, {
    method: 'POST',
    cache: 'no-store',
    headers: { Accept: 'application/json', app_id: appId, app_secret: appSecret },
  });
  const body = (await res.json().catch(() => ({}))) as T & DhanError;
  if (!res.ok || isError(body)) throw toError(body, res.status === 401 ? 502 : res.status, 'Dhan login');
  return body;
}

export const dhan: BrokerDefinition = {
  id: 'dhan',
  name: 'Dhan',
  configured: () => {
    const { clientId, appId, appSecret } = env();
    return Boolean(clientId && appId && appSecret);
  },
  redirectHasState: false,
  async loginUrl() {
    const d = await authCall<{ consentAppId?: string }>(
      `/app/generate-consent?client_id=${encodeURIComponent(env().clientId)}`,
    );
    if (!d.consentAppId) throw new BrokerError('Dhan returned no consentAppId', 502);
    return `${AUTH}/login/consentApp-login?${new URLSearchParams({ consentAppId: d.consentAppId })}`;
  },
  async exchange(query) {
    const tokenId = query.get('tokenId');
    if (!tokenId) throw new BrokerError('Dhan returned no tokenId', 400);
    const d = await authCall<{ accessToken?: string; dhanClientId?: string }>(
      `/app/consumeApp-consent?tokenId=${encodeURIComponent(tokenId)}`,
    );
    if (!d.accessToken) throw new BrokerError('Dhan returned no access token', 502);
    // The redirect carries no state, so this is what stops someone logging this app into *their* Dhan account.
    if (String(d.dhanClientId ?? '') !== env().clientId) {
      throw new BrokerError('Dhan login was for a different client id than DHAN_CLIENT_ID', 403);
    }
    return d.accessToken;
  },
  connect: (token) => new Dhan(token),
  // Live Order Update: JSON over wss, login message first, every update has Type "order_alert".
  orderFeed: (token, h) =>
    socketFeed(
      {
        url: () => 'wss://api-order-update.dhan.co',
        hello: () => JSON.stringify({ LoginReq: { MsgCode: 42, ClientId: env().clientId, Token: token }, UserType: 'SELF' }),
        isOrderUpdate: (t) => jsonField(t, (o) => o.Type) === 'order_alert',
      },
      h,
    ),
  warm: async () => {
    await securityId('');
  },
};
