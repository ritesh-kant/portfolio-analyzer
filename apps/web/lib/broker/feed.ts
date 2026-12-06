import type { BrokerDefinition, OrderFeedHandlers } from './types';

const STABLE_MS = 10_000;

/**
 * A broker order-update WebSocket that reconnects with backoff (1 s → 30 s). It does not parse orders: it only says
 * "something changed", and the chart re-reads the order book, so one REST mapping per broker stays the only truth.
 */
export function socketFeed(
  opts: {
    /** The wss URL; async when the broker hands out a one-time URL (Upstox). */
    url: () => string | Promise<string>;
    /** Sent once the socket opens (Dhan's login message). */
    hello?: () => string;
    isOrderUpdate: (text: string) => boolean;
  },
  h: OrderFeedHandlers,
): () => void {
  let closed = false;
  let ws: WebSocket | null = null;
  let retry = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const schedule = (why: string) => {
    if (closed) return;
    h.onState('down', why);
    timer = setTimeout(() => void connect(), Math.min(30_000, 1000 * 2 ** retry++));
  };

  const connect = async () => {
    if (closed) return;
    let url: string;
    try {
      url = await opts.url();
    } catch (e) {
      schedule((e as Error).message);
      return;
    }
    if (closed) return;
    const sock = new WebSocket(url);
    sock.binaryType = 'arraybuffer';
    ws = sock;
    let openedAt = 0;
    sock.onopen = () => {
      openedAt = Date.now();
      if (opts.hello) sock.send(opts.hello());
      h.onState('live');
    };
    sock.onmessage = (ev: MessageEvent) => {
      // Kite's 1-byte heartbeats and market-data frames are binary; order updates are text everywhere.
      const text =
        typeof ev.data === 'string'
          ? ev.data
          : ev.data instanceof ArrayBuffer && ev.data.byteLength > 1
            ? new TextDecoder().decode(ev.data)
            : '';
      if (text && opts.isOrderUpdate(text)) h.onUpdate();
    };
    sock.onclose = (ev: CloseEvent) => {
      if (ws === sock) ws = null;
      // Dhan accepts the socket and then drops a bad login, so an open alone proves nothing: only a connection that
      // stayed up resets the backoff. Otherwise a dead token would reconnect every second.
      if (openedAt && Date.now() - openedAt >= STABLE_MS) retry = 0;
      schedule(`socket closed (${ev.code}${ev.reason ? ` ${ev.reason}` : ''})`);
    };
  };

  void connect();
  return () => {
    closed = true;
    clearTimeout(timer);
    ws?.close();
  };
}

export const jsonField = (text: string, read: (o: Record<string, unknown>) => unknown): unknown => {
  try {
    const o = JSON.parse(text) as unknown;
    return o && typeof o === 'object' ? read(o as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
};

interface Listener {
  update(): void;
  state(s: 'live' | 'down', why?: string): void;
}
interface Hub {
  close: () => void;
  listeners: Set<Listener>;
  state: 'live' | 'down' | 'connecting';
  why?: string;
}
const hubs = new Map<string, Hub>();

/** One broker socket per (broker, token), shared by every open chart tab; closed when the last tab leaves. */
export function subscribeOrders(broker: BrokerDefinition, token: string, l: Listener): () => void {
  if (!broker.orderFeed) {
    l.state('down', `${broker.name} has no order-update feed`);
    return () => {};
  }
  const key = `${broker.id}:${token}`;
  let hub = hubs.get(key);
  if (!hub) {
    const fresh: Hub = { close: () => {}, listeners: new Set(), state: 'connecting' };
    fresh.close = broker.orderFeed(token, {
      onUpdate: () => fresh.listeners.forEach((x) => x.update()),
      onState: (s, why) => {
        fresh.state = s;
        fresh.why = why;
        fresh.listeners.forEach((x) => x.state(s, why));
      },
    });
    hubs.set(key, fresh);
    hub = fresh;
  }
  hub.listeners.add(l);
  if (hub.state !== 'connecting') l.state(hub.state, hub.why);
  const h = hub;
  return () => {
    h.listeners.delete(l);
    if (h.listeners.size === 0) {
      h.close();
      hubs.delete(key);
    }
  };
}
