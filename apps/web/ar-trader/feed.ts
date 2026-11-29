import { decodeFeed, type FeedMarket, type FeedMessage } from './proto.ts';

/**
 * ONE connection to Upstox's market-data feed V3 for the trader's instrument(s), in "full" mode (last trade, best
 * bid/ask, day volume and the exchange's 1-minute candle).
 *
 * A normal Upstox account gets 2 feed connections and the Mac tick recorder may hold one, so this class never opens a
 * second: a reconnect first closes the old socket, and it waits (5 s, doubling to 60 s) between attempts.
 * An authorization refusal (401/403 on /authorize) is not retried: the token needs refreshing, and the caller is told.
 */

export const AUTHORIZE_URL = 'https://api.upstox.com/v3/feed/market-data-feed/authorize';

export class FeedAuthError extends Error {}

export type FeedStatus = 'connecting' | 'open' | 'closed' | 'auth-failed' | 'stopped';

export interface FeedHandlers {
  onMarket: (key: string, m: FeedMarket, recvMs: number, msg: FeedMessage) => void;
  onStatus?: (status: FeedStatus, detail?: string) => void;
  onSegments?: (segments: Record<string, string>) => void;
}

/** The one-time wss:// URL for this session. Throws FeedAuthError when the token is refused. */
export async function authorizeFeed(token: string, fetcher: typeof fetch = fetch): Promise<string> {
  if (!token) throw new FeedAuthError('no UPSTOX_ANALYTICS_TOKEN / UPSTOX_ACCESS_TOKEN configured');
  const res = await fetcher(AUTHORIZE_URL, {
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
    redirect: 'manual',
  });
  if (res.status === 401 || res.status === 403) throw new FeedAuthError(`authorize refused (HTTP ${res.status}): the token needs refreshing`);
  if (!res.ok) throw new Error(`authorize failed: HTTP ${res.status}`);
  const body = (await res.json()) as { data?: { authorized_redirect_uri?: string; authorizedRedirectUri?: string } };
  const uri = body.data?.authorized_redirect_uri ?? body.data?.authorizedRedirectUri;
  if (!uri) throw new Error('authorize: no redirect uri in the reply');
  return uri;
}

export class UpstoxFeed {
  private ws: WebSocket | null = null;
  private stopped = false;
  private backoff = 5000;
  private timer: ReturnType<typeof setTimeout> | null = null;
  status: FeedStatus = 'closed';
  /** Connections opened so far (1 + reconnects). */
  connects = 0;
  lastMessageMs = 0;

  private readonly token: string;
  private readonly keys: string[];
  private readonly h: FeedHandlers;

  constructor(token: string, keys: string[], h: FeedHandlers) {
    this.token = token;
    this.keys = keys;
    this.h = h;
  }

  private set(status: FeedStatus, detail?: string) {
    this.status = status;
    this.h.onStatus?.(status, detail);
  }

  start(): void {
    this.stopped = false;
    void this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.ws?.close();
    this.ws = null;
    this.set('stopped');
  }

  private schedule(detail: string) {
    if (this.stopped || this.timer) return;
    const wait = this.backoff;
    this.backoff = Math.min(60_000, this.backoff * 2);
    this.set('closed', `${detail}; reconnecting in ${Math.round(wait / 1000)} s`);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.connect();
    }, wait);
  }

  private async connect(): Promise<void> {
    if (this.stopped) return;
    // never two sockets: close whatever is left of the previous one first
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try {
        old.close();
      } catch {
        /* already closed */
      }
    }
    this.set('connecting');
    let url: string;
    try {
      url = await authorizeFeed(this.token);
    } catch (e) {
      if (e instanceof FeedAuthError) {
        this.stopped = true;
        this.set('auth-failed', e.message);
        return;
      }
      this.schedule(e instanceof Error ? e.message : String(e));
      return;
    }
    if (this.stopped) return;
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.connects += 1;
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.backoff = 5000;
      this.set('open');
      const req = { guid: `ar-${Date.now()}`, method: 'sub', data: { mode: 'full', instrumentKeys: this.keys } };
      // V3 wants the request as a binary frame
      ws.send(new TextEncoder().encode(JSON.stringify(req)));
    };
    ws.onmessage = (ev: MessageEvent) => {
      if (this.ws !== ws) return;
      const recv = Date.now();
      this.lastMessageMs = recv;
      if (!(ev.data instanceof ArrayBuffer)) return;
      let msg: FeedMessage;
      try {
        msg = decodeFeed(new Uint8Array(ev.data));
      } catch {
        return; // a frame we cannot read: skip it, never kill the feed
      }
      if (Object.keys(msg.segmentStatus).length) this.h.onSegments?.(msg.segmentStatus);
      for (const [key, m] of Object.entries(msg.feeds)) {
        try {
          this.h.onMarket(key, m, recv, msg);
        } catch (e) {
          console.error('onMarket failed:', e);
        }
      }
    };
    ws.onerror = () => {
      /* followed by onclose */
    };
    ws.onclose = (ev: CloseEvent) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.schedule(`socket closed (${ev.code}${ev.reason ? ` ${ev.reason}` : ''})`);
    };
  }

  /** Close and reopen (e.g. no message for a minute while the market is open). */
  reconnect(why: string): void {
    if (this.stopped) return;
    const old = this.ws;
    this.ws = null;
    try {
      old?.close();
    } catch {
      /* ignore */
    }
    this.schedule(why);
  }
}
