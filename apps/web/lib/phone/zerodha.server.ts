import type { Db } from 'mongodb';
import { KiteFutures, kiteExchange, kiteLoginUrl } from '../../ar-trader/broker/kite';
import { MongoLiveStore, loginExpiry } from '../../ar-trader/broker/store';
import { LiveBrokerError } from '../../ar-trader/broker/types';
import { mongoDb } from '../../ar-trader/store';
import { type LoginCheck, type ZerodhaResponse, buildZerodha } from './zerodha';

/**
 * The day's Zerodha login from the phone. It is the same one `pnpm ar:live login` makes: the token goes, encrypted, to
 * where the trading machine looks for it (`ar_live_control` / 'token'). It never reaches the phone or a log. Logging in
 * turns nothing on: mode and arming stay with `pnpm ar:live` (ar-trader/broker/README.md).
 */

interface Keys {
  apiKey: string;
  apiSecret: string;
  /** AR_BROKER_KEY: encrypts the token; the same value as on the trading machine. */
  seal: string;
}

export function zerodhaKeys(env: NodeJS.ProcessEnv = process.env): Keys | null {
  const { KITE_API_KEY: apiKey, KITE_API_SECRET: apiSecret, AR_BROKER_KEY: seal } = env;
  return apiKey && apiSecret && seal ? { apiKey, apiSecret, seal } : null;
}

const docs = (db: Db) => db.collection<{ _id: string; on?: boolean }>('ar_live_control');
/** Zerodha's own page. `state` comes back with the answer, so an answer we did not ask for is not taken. */
export const loginUrl = (k: Keys, state: string) => `${kiteLoginUrl(k.apiKey)}&${new URLSearchParams({ redirect_params: `state=${state}` })}`;

/** The one-time code → today's login, saved only after Zerodha has answered with it. */
export async function finishLogin(k: Keys, code: string): Promise<void> {
  const accessToken = await kiteExchange(k.apiKey, k.apiSecret, code);
  await new KiteFutures({ apiKey: k.apiKey, accessToken }).profile();
  await (await MongoLiveStore.open('live')).saveToken(accessToken, k.seal);
}

async function check(store: MongoLiveStore, k: Keys): Promise<LoginCheck | null> {
  let accessToken: string | null;
  try {
    accessToken = await store.token(k.seal);
  } catch (e) {
    // a wrong AR_BROKER_KEY, not a database that is away
    if ((e as { name?: string }).name?.startsWith('Mongo')) throw e;
    return { problem: 'unreadable' };
  }
  if (!accessToken) return null;
  try {
    return { account: await new KiteFutures({ apiKey: k.apiKey, accessToken }).profile() };
  } catch (e) {
    return { problem: e instanceof LiveBrokerError && e.kind === 'auth' ? 'ended' : 'silent' };
  }
}

export async function zerodhaState(): Promise<ZerodhaResponse> {
  const k = zerodhaKeys(), nowMs = Date.now();
  const db = await mongoDb(), store = new MongoLiveStore(db, 'live');
  const [control, reminder, found] = await Promise.all([store.control(), docs(db).findOne({ _id: 'reminder' }), k ? check(store, k) : null]);
  return buildZerodha({ configured: !!k, check: found, expiry: loginExpiry(nowMs), mode: control.mode, remind: reminder?.on === true, nowMs });
}

export async function setReminder(on: boolean): Promise<void> {
  await docs(await mongoDb()).updateOne({ _id: 'reminder' }, { $set: { on } }, { upsert: true });
}

/** Forget today's login and end it at Zerodha. False = refused: real orders are on, and an open position needs it. */
export async function logOut(): Promise<boolean> {
  const k = zerodhaKeys(), db = await mongoDb(), store = new MongoLiveStore(db, 'live');
  if ((await store.control()).mode === 'live') return false;
  const accessToken = k ? await store.token(k.seal).catch(() => null) : null;
  await docs(db).deleteOne({ _id: 'token' });
  // best effort: it ends by itself at 06:00
  if (k && accessToken) {
    await fetch(`https://api.kite.trade/session/token?${new URLSearchParams({ api_key: k.apiKey, access_token: accessToken })}`, { method: 'DELETE', headers: { 'X-Kite-Version': '3' }, signal: AbortSignal.timeout(8000) }).catch(() => undefined);
  }
  return true;
}

/** Is a reminder wanted now: switched on, keys set, nobody logged in since 06:00. */
export async function wantsReminder(): Promise<boolean> {
  const k = zerodhaKeys();
  if (!k) return false;
  const db = await mongoDb();
  if ((await docs(db).findOne({ _id: 'reminder' }))?.on !== true) return false;
  return !(await new MongoLiveStore(db, 'live').token(k.seal).catch(() => null));
}
