import type { BookedTrade, Contract } from '../../ar-trader/core';
import { type ContractHistory, contractHistory } from './contract-candles';
import { contractExpired, isDatedFuture } from './trade-contract';

/**
 * The NSE futures contracts the AR trader has recorded (ar_auto_sessions, account 'live'): which contract an instrument
 * key was, and an expired contract's candles, which Upstox no longer serves. Mongo unreachable = nothing known.
 */
export interface RecordedContract {
  contract: Contract;
  /** The underlying ("TCS"). */
  market: string;
  /** Its last recorded session. */
  lastDay: string;
}

// loaded lazily, so the routes still work where the trader's code or Mongo is not there
const openStore = async () => (await import('../../ar-trader/store')).ArStore.open();

const FRESH_MS = 10 * 60_000;
let known: { at: number; rows: Promise<RecordedContract[]> } | null = null;

async function readContracts(): Promise<RecordedContract[]> {
  const store = await openStore();
  const rows = await store.sessions
    .aggregate<RecordedContract>([
      { $match: { account: 'live', mode: 'live', 'contract.key': /^NSE_FO\|/ } },
      { $project: { contract: 1, market: 1, day: 1 } },
      { $group: { _id: '$contract.key', contract: { $first: '$contract' }, market: { $first: '$market' }, lastDay: { $max: '$day' } } },
    ])
    .toArray();
  return rows.map(({ contract, market, lastDay }) => ({ contract, market, lastDay }));
}

/** Every recorded contract, looked up again after ten minutes; [] when Mongo cannot be read. */
export async function recordedContracts(): Promise<RecordedContract[]> {
  if (!process.env.MONGODB_URI) return [];
  if (!known || Date.now() - known.at > FRESH_MS) {
    const rows = readContracts();
    const mine = { at: Date.now(), rows };
    known = mine;
    rows.catch(() => {
      if (known === mine) known = null;
    });
  }
  return known.rows.catch(() => []);
}

/** The recorded contract of a dated chart symbol (`TCS26DECFUT.NFO`), once it has expired; else undefined. */
export async function expiredContract(symbol: string): Promise<RecordedContract | undefined> {
  if (!isDatedFuture(symbol)) return undefined;
  const s = symbol.toUpperCase();
  return (await recordedContracts()).find((c) => c.contract.symbol === s && contractExpired(c.contract.expiry));
}

/** The same, from the instrument key a booked trade carries. */
export const expiredByKey = async (key: string): Promise<RecordedContract | undefined> =>
  (await recordedContracts()).find((c) => c.contract.key === key && contractExpired(c.contract.expiry));

/** An expired contract's candles never change: kept once read (a few MB each, so only the last few). */
const histories = new Map<string, Promise<ContractHistory | null>>();
const KEEP = 12;

export function expiredHistory({ contract, market, lastDay }: RecordedContract): Promise<ContractHistory | null> {
  const hit = histories.get(contract.key);
  if (hit) return hit;
  const reading = (async () => {
    const saved = await (await openStore()).loadSession('live', lastDay, market);
    if (!saved || saved.data.contract.key !== contract.key || !saved.data.bars5.length) return null;
    return contractHistory(saved.data);
  })();
  histories.set(contract.key, reading);
  const drop = () => histories.delete(contract.key);
  reading.then((h) => h ?? drop(), drop);
  if (histories.size > KEEP) histories.delete(histories.keys().next().value!);
  return reading;
}

/** Booked trades with the contract each was on, so the chart can open an old one on its own candles. */
export async function withContracts(trades: BookedTrade[]): Promise<BookedTrade[]> {
  const byKey = new Map((await recordedContracts()).map((c) => [c.contract.key, { symbol: c.contract.symbol, expiry: c.contract.expiry }]));
  return trades.map((t) => {
    const contract = byKey.get(t.instrumentKey);
    return contract ? { ...t, contract } : t;
  });
}
