import type { ArStrategyCfg } from './ar-strategy.ts';

/**
 * Saved AR Strategy presets and which of them are live. A preset belongs to one market (NSE futures, cash stocks, or
 * Delta's Bitcoin, Ether and gold), any
 * number can be live at once, and each live preset paper trades in its own book. No Mongo here: the browser uses it too.
 */
export type PresetMarket = 'futures' | 'stocks' | 'crypto';

export const PRESET_MARKETS: readonly PresetMarket[] = ['futures', 'stocks', 'crypto'];

export const isPresetMarket = (v: unknown): v is PresetMarket => (PRESET_MARKETS as readonly unknown[]).includes(v);

/** A preset made live: a snapshot of its settings, so saving the preset again changes nothing live until it is updated. */
export interface LiveSettings {
  name: string;
  /** Absent on one made live before presets had a market: futures. */
  market?: PresetMarket;
  cfg: Partial<ArStrategyCfg>;
  appliedAt: number;
}

/** The preset's id: its lower-cased name, with the market in front (futures presets keep their old ids). */
export const presetId = (name: string, market: PresetMarket = 'futures') => (market === 'futures' ? name.toLowerCase() : `${market}:${name.toLowerCase()}`);

export const liveId = (l: Pick<LiveSettings, 'name' | 'market'>) => presetId(l.name, l.market ?? 'futures');

/**
 * The presets live now, of one market when given. `lives` is the list since several can be live; before it was first
 * written, `live` (one futures preset) is the whole list.
 */
export function livePresets(c: { live?: LiveSettings | null; lives?: LiveSettings[] | null }, market?: PresetMarket): LiveSettings[] {
  const all = c.lives ?? (c.live ? [c.live] : []);
  return market ? all.filter((l) => (l.market ?? 'futures') === market) : all;
}

/** The live list with one preset switched on (`cfg` = its settings) or off (null). One already live is replaced in place. */
export function withLive(
  c: Parameters<typeof livePresets>[0],
  name: string,
  market: PresetMarket,
  cfg: Partial<ArStrategyCfg> | null,
  nowMs: number,
): (LiveSettings & { market: PresetMarket })[] {
  const id = presetId(name, market);
  const list = livePresets(c).map((l) => ({ ...l, market: l.market ?? 'futures' }));
  if (!cfg) return list.filter((l) => liveId(l) !== id);
  const next = { name, market, cfg, appliedAt: nowMs };
  return list.some((l) => liveId(l) === id) ? list.map((l) => (liveId(l) === id ? next : l)) : [...list, next];
}

/** What a preset's trades carry at the end of their key, so two presets taking the same setup book two trades. */
export function presetKeySuffix(id: string): string {
  if (!id) return '';
  let h = 0x811c9dc5;
  for (const ch of new TextEncoder().encode(id)) h = Math.imul(h ^ ch, 0x01000193) >>> 0;
  return `~${h.toString(16).padStart(8, '0')}`;
}

/** A trade's key without the preset part: `<market>:<confirmation candle time>:<dir>`. */
export const baseTradeKey = (key: string) => key.replace(/~[0-9a-f]{8}$/, '');
