import { createHash } from 'node:crypto';
import https from 'node:https';
import type { Collection, Db } from 'mongodb';
import webpush from 'web-push';
import type { BookChange } from './core.ts';
import { type Alert, type AlertPrefs, DEFAULT_PREFS, problemAlert, tradeAlert } from './push-text.ts';
import { mongoDb } from './store.ts';

/**
 * Push alerts to the phone app (public/m), beside Telegram and with the same manners: one at a time in order, never
 * thrown, never holding up the trader. The browser's own push service carries them (Apple's for an iPhone); the text
 * is encrypted for that phone.
 *
 *   ar_push          _id 'vapid': the site's push keys, made on first use. Any other _id: an alert that may be sent only
 *                    once (`once`), e.g. 'day:2026-12-22'
 *   ar_push_devices  one phone: where to send, its keys and its switches
 *
 * A device's `endpoint` lets whoever holds it and the keys reach that phone, so it is never logged.
 */

export interface PushSubscriptionData {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}
export interface PushDevice extends PushSubscriptionData {
  _id: string;
  email: string;
  /** The website's address, which the push service wants to know (an https origin). */
  site: string;
  prefs: AlertPrefs;
  createdAt: number;
}
interface Vapid {
  publicKey: string;
  privateKey: string;
}

/** Only real push services: the server calls this address, so it may not be just any URL. */
const HOSTS = [/(^|\.)push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/];

/** A subscription as the browser gives it, checked; null = not one. */
export function parseSubscription(v: unknown): PushSubscriptionData | null {
  const s = v as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  const { p256dh, auth } = s?.keys ?? {};
  if (typeof s?.endpoint !== 'string' || s.endpoint.length > 2000 || typeof p256dh !== 'string' || typeof auth !== 'string') return null;
  let url: URL;
  try {
    url = new URL(s.endpoint);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.port || url.username || !HOSTS.some((h) => h.test(url.hostname))) return null;
  // an uncompressed P-256 point and a 16-byte secret, base64url
  if (Buffer.from(p256dh, 'base64url').length !== 65 || Buffer.from(auth, 'base64url').length !== 16) return null;
  return { endpoint: s.endpoint, keys: { p256dh, auth } };
}

/** A phone's switches, with the default for one added after it saved them. */
const prefsOf = (saved: Partial<AlertPrefs> | undefined): AlertPrefs => ({ ...DEFAULT_PREFS, ...saved });

export function parsePrefs(v: unknown): AlertPrefs | null {
  if (!v || typeof v !== 'object') return null;
  const keys = Object.keys(DEFAULT_PREFS) as (keyof AlertPrefs)[];
  // `crypto` came later (2026-12-27): a phone still on the page before it does not send it
  const o: Record<string, unknown> = { crypto: DEFAULT_PREFS.crypto, ...v };
  return keys.every((k) => typeof o[k] === 'boolean') ? (Object.fromEntries(keys.map((k) => [k, o[k]])) as unknown as AlertPrefs) : null;
}

const idOf = (endpoint: string) => createHash('sha256').update(endpoint).digest('hex');
const isDuplicate = (e: unknown) => (e as { code?: number }).code === 11000;

export class PushStore {
  private readonly db: Db;
  constructor(db: Db) {
    this.db = db;
  }
  static async open(): Promise<PushStore> {
    return new PushStore(await mongoDb());
  }
  private get state(): Collection<{ _id: string; at: number } & Partial<Vapid>> {
    return this.db.collection('ar_push');
  }
  private get all(): Collection<PushDevice> {
    return this.db.collection('ar_push_devices');
  }

  async vapid(): Promise<Vapid> {
    const read = async () => {
      const d = await this.state.findOne({ _id: 'vapid' });
      return d?.publicKey && d.privateKey ? { publicKey: d.publicKey, privateKey: d.privateKey } : null;
    };
    const had = await read();
    if (had) return had;
    // two first uses at once: the one that inserts wins, and both read that one back
    await this.state.insertOne({ _id: 'vapid', at: Date.now(), ...webpush.generateVAPIDKeys() }).catch((e: unknown) => {
      if (!isDuplicate(e)) throw e;
    });
    const made = await read();
    if (!made) throw new Error('the push keys could not be read back');
    return made;
  }

  /** Add or refresh a phone; its switches stay as they were unless new ones are given. */
  async save(s: PushSubscriptionData, email: string, site: string, prefs: AlertPrefs | null): Promise<AlertPrefs> {
    const d = await this.all.findOneAndUpdate(
      { _id: idOf(s.endpoint) },
      { $set: { ...s, email, site, ...(prefs ? { prefs } : {}) }, $setOnInsert: { createdAt: Date.now(), ...(prefs ? {} : { prefs: DEFAULT_PREFS }) } },
      { upsert: true, returnDocument: 'after' },
    );
    return prefsOf(d?.prefs ?? prefs ?? undefined);
  }
  async remove(endpoint: string): Promise<void> {
    await this.all.deleteOne({ _id: idOf(endpoint) });
  }
  async devices(): Promise<PushDevice[]> {
    return this.all.find({}).toArray();
  }
  /** True the first time it is asked for this id, false ever after. */
  async once(id: string): Promise<boolean> {
    try {
      await this.state.insertOne({ _id: id, at: Date.now() });
      return true;
    } catch (e) {
      if (isDuplicate(e)) return false;
      throw e;
    }
  }
}

export type PushBackend = Pick<PushStore, 'vapid' | 'devices' | 'remove' | 'once'>;
export type PushSend = (d: PushDevice, payload: string, vapid: Vapid, ttl: number) => Promise<void>;

// Node gives each address of a host only 250 ms to answer, which a busy trader can miss
const agent = new https.Agent({ keepAlive: false, autoSelectFamilyAttemptTimeout: 3000 } as https.AgentOptions);

const sendWebPush: PushSend = async (d, payload, vapid, TTL) => {
  await webpush.sendNotification({ endpoint: d.endpoint, keys: d.keys }, payload, {
    vapidDetails: { subject: d.site, ...vapid },
    TTL,
    urgency: 'high',
    timeout: 10_000,
    agent,
  });
};

export interface PushNotifier {
  /** The trader's book changes (TraderDeps.notify). */
  (c: BookChange): Promise<void>;
  /** Queue one alert; resolves when it (and all before it) went out or was given up. */
  send(a: Alert): Promise<void>;
  /** Auto could not start or stopped: always sent, and the watcher (lib/phone/watch.ts) then keeps quiet that day. */
  problem(title: string, detail: string, day: string): Promise<void>;
}

/** One alert to one phone. True = delivered to its push service. */
export async function deliver(store: PushBackend, d: PushDevice, a: Alert, log: (line: string) => void, send: PushSend = sendWebPush, waits = [2000, 8000]): Promise<boolean> {
  const payload = JSON.stringify({ title: a.title, body: a.body, ...(a.open ? { open: a.open } : {}) });
  for (let i = 0; ; i++) {
    try {
      await send(d, payload, await store.vapid(), a.ttl);
      return true;
    } catch (e) {
      const err = e as { statusCode?: number; body?: string; code?: string; name?: string };
      if (err.statusCode === 404 || err.statusCode === 410) {
        log('push: a phone turned alerts off or removed the app; forgotten');
        await store.remove(d.endpoint).catch(() => undefined);
        return false;
      }
      // refused for good (a bad key, a bad request): trying again changes nothing
      const final = err.statusCode != null && err.statusCode < 500 && err.statusCode !== 429;
      const wait = final ? undefined : waits[i];
      // never the message itself: it can hold the phone's address
      log(`push: ${err.statusCode ? `HTTP ${err.statusCode} ${String(err.body ?? '').replace(/\s+/g, ' ').slice(0, 80)}` : (err.code ?? err.name ?? 'error')}${wait == null ? '' : '; retrying'}`);
      if (wait == null) return false;
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}

export function pushNotifier(store: PushBackend, log: (line: string) => void, send: PushSend = sendWebPush, waits?: number[]): PushNotifier {
  let chain: Promise<void> = Promise.resolve();
  const queue = (a: Alert) =>
    (chain = chain.then(async () => {
      try {
        // read each time: a switch flipped on the phone counts from the next alert
        const to = (await store.devices()).filter((d) => a.kind === 'always' || prefsOf(d.prefs)[a.kind]);
        await Promise.all(to.map((d) => deliver(store, d, a, log, send, waits)));
      } catch (e) {
        log(`push: ${(e as Error).name ?? 'error'}: the phones could not be read`);
      }
    }));
  const notify = (c: BookChange) => {
    for (const e of c.events) {
      const a = tradeAlert(c.trade, e);
      if (a) void queue(a);
    }
    return chain;
  };
  return Object.assign(notify, {
    send: queue,
    problem: async (title: string, detail: string, day: string) => {
      await store.once(`stopped:${day}`).catch(() => false);
      await queue(problemAlert(title, detail));
    },
  });
}
