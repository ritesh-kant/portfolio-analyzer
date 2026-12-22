import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Collection, Db } from 'mongodb';
import { mongoDb } from '../store.ts';
import type { LiveStore, LiveTrade } from './executor.ts';
import { DEFAULT_LIVE, type LiveControl, type LiveMode } from './guards.ts';
import { type LiveLimits, cleanLimits, loosened, sameLimits } from './limits.ts';

/**
 * Real-order state in Mongo, apart from the paper account's collections:
 *   ar_live_control  _id 'control': mode, today's arming, kill, halt, limits · 'lease:<mode>': which process may send
 *                    orders · 'status:<mode>': that process's last word · 'token': today's Zerodha login, encrypted
 *   ar_live_trades   _id '<mode>:<paper trade key>': one LiveTrade, its orders and events
 */

const LEASE_TTL_MS = 30_000;

type Doc = { _id: string } & Record<string, unknown>;

export interface LiveStatus {
  at: number;
  mode: LiveMode;
  /** Why nothing new may be opened now; null = entries are allowed. */
  block: string | null;
  trades: number;
  open: number;
  net: number;
}

/** The last 06:00 IST: Zerodha ends every login then. */
export function loginExpiry(nowMs: number): number {
  const ist = nowMs + 19_800_000;
  const six = ist - (ist % 86_400_000) + 6 * 3_600_000;
  return (six > ist ? six - 86_400_000 : six) - 19_800_000;
}

const keyBytes = (secret: string) => createHash('sha256').update(secret).digest();

export function seal(text: string, secret: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', keyBytes(secret), iv);
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}

export function unseal(sealed: string, secret: string): string {
  const b = Buffer.from(sealed, 'base64');
  const d = createDecipheriv('aes-256-gcm', keyBytes(secret), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}

export class MongoLiveStore implements LiveStore {
  private readonly db: Db;
  private readonly mode: 'shadow' | 'live';
  private readonly owner = randomUUID();
  constructor(db: Db, mode: 'shadow' | 'live') {
    this.db = db;
    this.mode = mode;
  }
  static async open(mode: 'shadow' | 'live'): Promise<MongoLiveStore> {
    return new MongoLiveStore(await mongoDb(), mode);
  }

  private get docs(): Collection<Doc> {
    return this.db.collection<Doc>('ar_live_control');
  }
  private get trades(): Collection<LiveTrade> {
    return this.db.collection<LiveTrade>('ar_live_trades');
  }

  async control(): Promise<LiveControl> {
    const d = (await this.docs.findOne({ _id: 'control' })) as unknown as Partial<LiveControl> | null;
    return { ...DEFAULT_LIVE, ...(d ?? {}), limits: cleanLimits(d?.limits) };
  }

  async patch(p: Partial<LiveControl>): Promise<LiveControl> {
    await this.docs.updateOne({ _id: 'control' }, { $set: p }, { upsert: true });
    return this.control();
  }

  /**
   * New guardrails, in force within seconds. A LOOSER one takes the day's arming away (the operator armed other limits);
   * a tighter one does not. `seen` = the limits the editor started from; null = someone changed them since.
   */
  async setLimits(next: LiveLimits, seen?: LiveLimits): Promise<LiveControl | null> {
    const now = (await this.control()).limits;
    if (seen && !sameLimits(seen, now)) return null;
    return this.patch(loosened(now, next).length ? { limits: next, armed: null } : { limits: next });
  }

  async halt(why: string): Promise<void> {
    if (!(await this.control()).halt) await this.patch({ halt: { at: Date.now(), why } });
  }

  async kill(by: string, why: string): Promise<void> {
    await this.patch({ kill: { at: Date.now(), by, why }, armed: null });
  }

  async load(mode: LiveMode, day: string): Promise<LiveTrade[]> {
    return this.trades.find({ mode, $or: [{ day }, { state: 'active' }] }).sort({ openedAt: 1 }).toArray();
  }

  async save(t: LiveTrade): Promise<void> {
    await this.trades.replaceOne({ _id: t._id }, t, { upsert: true, writeConcern: { w: 'majority' } });
  }

  /** A real clock on purpose: two processes must agree on it. */
  async lease(): Promise<boolean> {
    const now = Date.now();
    const _id = `lease:${this.mode}`;
    try {
      const r = await this.docs.updateOne(
        { _id, $or: [{ owner: this.owner }, { until: { $lt: now } }] },
        { $set: { owner: this.owner, until: now + LEASE_TTL_MS } },
        { upsert: true },
      );
      return r.matchedCount + r.upsertedCount > 0;
    } catch (e) {
      if ((e as { code?: number }).code === 11000) return false; // the document exists and is someone else's
      throw e;
    }
  }

  async release(): Promise<void> {
    await this.docs.deleteOne({ _id: `lease:${this.mode}`, owner: this.owner });
  }

  async writeStatus(s: LiveStatus): Promise<void> {
    await this.docs.updateOne({ _id: `status:${s.mode}` }, { $set: { ...s } }, { upsert: true });
  }

  async status(mode: LiveMode): Promise<LiveStatus | null> {
    return (await this.docs.findOne({ _id: `status:${mode}` })) as unknown as LiveStatus | null;
  }

  async saveToken(token: string, secret: string): Promise<void> {
    await this.docs.updateOne({ _id: 'token' }, { $set: { sealed: seal(token, secret), at: Date.now() } }, { upsert: true });
  }

  /** Today's access token; null when nobody has logged in since 06:00. Throws when the key is wrong. */
  async token(secret: string, nowMs = Date.now()): Promise<string | null> {
    const d = (await this.docs.findOne({ _id: 'token' })) as unknown as { sealed: string; at: number } | null;
    return d && d.at >= loginExpiry(nowMs) ? unseal(d.sealed, secret) : null;
  }
}
