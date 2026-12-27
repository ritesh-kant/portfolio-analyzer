import { savedCfg } from '../lib/tv/ar-shared.ts';
import type { ArStrategyCfg } from '../lib/tv/ar-strategy.ts';
import type { RawTick } from '../lib/tv/bigtrades.ts';
import { DELTA_MARKETS, type DeltaMarket, deltaDay, deltaTrades, deltaWindow } from '../lib/tv/delta-market.ts';
import { deltaSession } from '../lib/tv/delta-session.ts';
import type { RecordedTrade } from '../lib/tv/recorded-futures.ts';
import { prepareRecorded, replayRecorded } from '../lib/tv/recorded-replay.ts';
import { priorSteps } from './core.ts';
import type { PushBackend, PushNotifier } from './push.ts';
import { testTradeAlert } from './push-text.ts';
import type { PresetDoc } from './store.ts';

/**
 * "A crypto or gold test trade closed" on the phone, also with the app closed. Nothing trades Bitcoin, Ether or gold: a
 * test trade exists only once the recorded day is replayed, so this replays the running day every ten minutes (on AWS,
 * `crypto-alerts-lambda.ts`) with the preset the phone shows, and tells of each trade once.
 */

/** Only trades that closed this lately: after an outage, another preset or a code change, old ones stay silent. */
const RECENT_S = 2 * 3600;

/** The settings behind the phone's test trades: the newest saved crypto preset (as `presetItems` in lib/phone/presets.ts). */
export function cryptoCfg(presets: Pick<PresetDoc, 'market' | 'settings' | 'updatedAt'>[]): ArStrategyCfg | null {
  const [newest] = presets.filter((p) => p.market === 'crypto').sort((a, b) => b.updatedAt - a.updatedAt);
  return newest ? savedCfg('crypto', newest.settings) : null;
}

export type TicksOf = (day: string, key: string) => Promise<RawTick[]>;

/** The running day's closed test trades in one market; [] when there is nothing to replay yet. */
export async function testTrades(market: DeltaMarket, cfg: ArStrategyCfg, ticksOf: TicksOf, nowS: number): Promise<RecordedTrade[]> {
  const day = deltaDay(nowS);
  if (!deltaTrades(market, day)) return [];
  const loaded = await deltaSession(day, market, await ticksOf(day, market.key));
  if ('skipped' in loaded) return [];
  const prepared = prepareRecorded(loaded.data, Math.min(nowS, deltaWindow(day).close));
  if ('skipped' in prepared) return [];
  return replayRecorded(prepared, market.key, cfg, cfg.sessionProfile === 'ticks' ? await priorOf(market, day, ticksOf) : undefined).trades;
}

/** The volume steps of the last recorded day before this one, within a week. */
async function priorOf(market: DeltaMarket, day: string, ticksOf: TicksOf) {
  for (let back = 1; back <= 7; back += 1) {
    const ticks = await ticksOf(new Date(Date.parse(`${day}T00:00:00Z`) - back * 86_400_000).toISOString().slice(0, 10), market.key);
    if (ticks.length) return priorSteps(ticks);
  }
  return undefined;
}

export interface AlertsDeps {
  presets: () => Promise<Pick<PresetDoc, 'market' | 'settings' | 'updatedAt'>[]>;
  ticksOf: TicksOf;
  once: PushBackend['once'];
  send: PushNotifier['send'];
  log: (line: string) => void;
  trades?: typeof testTrades;
}

/** One look at the three markets. `dry` = replay and say what was found, but alert nobody. Throws when a market failed, after the others. */
export async function checkCrypto(d: AlertsDeps, nowS: number, dry = false): Promise<{ closed: number; sent: number }> {
  const cfg = cryptoCfg(await d.presets());
  if (!cfg) return { closed: 0, sent: 0 };
  let [closed, sent] = [0, 0];
  const failed: string[] = [];
  for (const market of DELTA_MARKETS) {
    try {
      const trades = await (d.trades ?? testTrades)(market, cfg, d.ticksOf, nowS);
      closed += trades.length;
      d.log(`${market.name}: ${trades.length} closed`);
      for (const t of trades) {
        if (dry || t.exit < nowS - RECENT_S || !(await d.once(`crypto:${market.symbol}:${t.entry}:${t.side}`))) continue;
        await d.send(testTradeAlert(market.name, t));
        sent += 1;
      }
    } catch (e) {
      failed.push(market.name);
      d.log(`${market.name}: ${(e as Error).name}`);
    }
  }
  if (failed.length) throw new Error(`could not check ${failed.join(', ')}`);
  return { closed, sent };
}
