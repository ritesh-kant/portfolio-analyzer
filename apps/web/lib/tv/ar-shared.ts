import type { PresetMarket } from './ar-presets.ts';
import { AR_STRATEGY_DEFAULTS, type ArStrategyCfg, LEGACY_LOCATIONS, LOCATION_TURN_KEYS, arStrategyDefaults, migrateLocations } from './ar-strategy.ts';
import { DELTA_HOURS, NEW_YORK } from './delta-market.ts';

/**
 * AR Strategy settings shared by every chart (every pane of a layout, and other tabs): change one on any chart and
 * the others follow. The settings that differ by market on purpose stay with each chart, so NIFTY's session window
 * never lands on NQ: the trade window, the flat time, legs starting in the day's session, and breakeven (points on
 * NQ, R on NSE). See `arStrategyDefaults`.
 */
export const AR_PER_MARKET = ['windowStart', 'windowEnd', 'flatAt', 'sessionLegs', 'breakeven', 'breakevenUnit'] as const;

type Cfg = Partial<ArStrategyCfg>;
const perMarket = new Set<string>(AR_PER_MARKET);

/** Settings with one fixed value: whatever was saved for them is ignored. */
const FIXED_KEYS: readonly string[] = ['gamma', 'dropSpreadVolume', 'fullTicks', 'flatExact'];

/**
 * Gamma is fixed since 2026-11-29 ('levels', "as he trades it"; the switch was removed): a `gamma` saved before then,
 * in a chart's settings or the service's, is ignored so it cannot override the default. So are the data
 * repairs `dropSpreadVolume` and `fullTicks`, and the exit at the exact flat-by minute
 * (`flatExact`), always on since 2026-12-31 (their checkboxes were removed).
 */
export function dropGamma(cfg: Cfg | null | undefined): Cfg {
  const out: Record<string, unknown> = { ...(cfg ?? {}) };
  delete out.gamma;
  delete out.dropSpreadVolume;
  delete out.fullTicks;
  delete out.flatExact;
  return out as Cfg;
}

/** The shared part of a chart's settings (everything but the per-market ones, and never `gamma`). */
export function sharedPart(cfg: Cfg | undefined): Cfg {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(cfg ?? {})) if (!perMarket.has(k) && !FIXED_KEYS.includes(k) && v !== undefined) out[k] = v;
  return out as Cfg;
}

/** The clock a market's trade window and flat time are on: New York for Bitcoin, Ether and gold, as the course trades. */
export const arTimeZone = (market: PresetMarket) => (market === 'crypto' ? NEW_YORK : 'Asia/Kolkata');

/**
 * A market's default settings. Bitcoin, Ether and gold trade their whole day, as they never close (the operator's
 * choice, 2026-12-27; his own hours are 9:30 to 16:00 New York), and breakeven is in R as on NSE: his "25 points" on NQ
 * is a tenth of a percent, on gold it would be seven times that.
 */
export const arDefaults = (market: PresetMarket): ArStrategyCfg =>
  market === 'crypto' ? { ...arStrategyDefaults(NEW_YORK), ...DELTA_HOURS, breakeven: 0.6, breakevenUnit: 'R' } : arStrategyDefaults(arTimeZone(market));

/** A saved preset's settings in full, as it is replayed. */
export const savedCfg = (market: PresetMarket, saved: Cfg): ArStrategyCfg => ({ ...arDefaults(market), ...migrateLocations(dropGamma(saved)), footprint: 'ticks' });

/**
 * Settings taken to another market: between two clocks the hours start from its defaults. Breakeven goes along when it
 * is off or in R; a distance in points means nothing at another price.
 */
export function cfgFor(cfg: Cfg, from: PresetMarket, to: PresetMarket): Cfg {
  if (arTimeZone(from) === arTimeZone(to)) return cfg;
  const { breakeven, breakevenUnit } = { ...arDefaults(from), ...cfg };
  const own = Object.fromEntries(AR_PER_MARKET.map((k) => [k, arDefaults(to)[k]])) as Cfg;
  return { ...own, ...sharedPart(cfg), ...(breakeven === 0 || breakevenUnit === 'R' ? { breakeven, breakevenUnit } : {}) };
}

/** Order-flow rules the AR auto trader confirms with; others (e.g. 'range', 2026-12-02) are chart-only tests. */
export const TRADER_FLOW_RULES: readonly string[] = ['tree', 'video', 'ours'];

/** The shared part as the AR auto trader may receive it: a chart-only `flowRule` is left out (the trader's default applies). */
export function traderPart(cfg: Cfg | undefined): Cfg {
  const out = sharedPart(cfg) as Record<string, unknown>;
  if (out.flowRule !== undefined && !TRADER_FLOW_RULES.includes(out.flowRule as string)) delete out.flowRule;
  // chart-only test settings never reach the trader through the chart's own edits
  for (const k of CHART_ONLY_KEYS) delete out[k];
  return out as Cfg;
}

/** Settings only the chart's tests used until a saved preset can be made the trader's live settings (2026-12-17). */
export const CHART_ONLY_KEYS: readonly string[] = ['oneCandle', 'rangeLeaves', 'rangeEffort', 'rangeWick', 'rangeLastPush', 'continuation', 'contRows', 'contClose', 'contWithin', 'contEntry', 'contHold', 'contSignal', 'contBigX', 'stackRatio', 'fibZones', 'gammaLocations', 'parallelZones', 'swing4hMult', 'nearTarget', 'stations', 'afterTarget', 'afterTargetStop', 'afterTargetStopR', 'runnerLockR', 'runnerTrail', 'runnerOnTouch', 'runnerExtendR', 'structTf', 'counterMeasure', 'counterAnchor', 'counterRank', 'chopIndex', 'edgeShare', 'ibRead', 'ibLevels', 'ibMinutes', 'ibVwap', 'ibRequireStack', 'valueMigration', 'valueWeeks', 'fibValueBias', 'gammaValueBias', 'sessionValueBias', 'valueStackValueBias', 'ibValueBias', 'fibValueFlip', 'gammaValueFlip', 'sessionValueFlip', 'valueStackValueFlip', 'ibValueFlip', 'valueMigrationFlip', 'valueStack', 'valueStackSessions', 'valueStackLookback', 'valueStackSpread', 'valueStackMinBand', 'valueStackPrior', 'valueStackShort', 'valueMigrationRequireOutside', 'valueMigrationRequireStack', 'valueStackRequireOutside', 'valueStackRequireStack', 'fibFillRatio', 'gammaFillRatio', 'sessionFillRatio', 'valueMigrationFillRatio', 'valueStackFillRatio', 'ibFillRatio', 'gammaPlanHvl', 'gammaDeadShare', 'gammaPositiveRunner', 'gammaNearLevel', 'gammaInsideFib', 'sessionInsideFib', 'valueMigrationInsideFib', 'valueStackInsideFib', 'ibInsideFib', 'fvg', 'fvgRequireOutside', 'fvgRequireStack', 'fvgFillRatio', 'fvgTrade', 'levelFailure', 'levelFailureKey', 'locVersion', 'allowOverlap', 'weeklyLevels', 'weeklyRequireOutside', 'weeklyRequireStack', 'weeklyFillRatio', 'weeklyInsideFib', 'equalHighs', 'eqhRequireOutside', 'eqhRequireStack', 'eqhFillRatio', 'eqhInsideFib', 'eqhTrade', 'compositeLevels', 'compositePoc', 'compositeMeet', 'compositeRequireOutside', 'compositeRequireStack', 'compositeFillRatio', 'compositeInsideFib', 'usSessionLevels', 'oldLevels', 'fibValue', 'rangeAnchor', 'mtfBias', ...LOCATION_TURN_KEYS];

/**
 * The settings of a preset the trader has not run live before (chart-only tests set to something other than their
 * default), for the confirmation before it is made live. The trader still confirms on recorded ticks only and never
 * runs the continuation test, whatever the preset says.
 */
export function untestedLive(cfg: Cfg): string[] {
  // the trader has only ever run the location settings as they were before the nested model (`LEGACY_LOCATIONS`), so
  // those are compared with their old values, whatever today's defaults say; the model's stamp is never listed
  const defaults = { ...AR_STRATEGY_DEFAULTS, ...LEGACY_LOCATIONS } as unknown as Record<string, unknown>;
  const own = { ...LEGACY_LOCATIONS, ...(cfg.locVersion != null ? AR_STRATEGY_DEFAULTS : {}), ...cfg } as unknown as Record<string, unknown>;
  const keys = CHART_ONLY_KEYS.filter((k) => !k.startsWith('cont') && k !== 'locVersion' && own[k] !== undefined && JSON.stringify(own[k]) !== JSON.stringify(defaults[k]));
  if (cfg.flowRule !== undefined && !TRADER_FLOW_RULES.includes(cfg.flowRule)) keys.push('flowRule');
  return keys;
}

/**
 * Why a preset may not be made live, or null. Keeping or adding to a trade at its target (`afterTarget`) is for the
 * chart and replay only (the user's choice, 2026-12-30): the trader books one fixed quantity per trade. So is moving the
 * stop at the levels on the way (`stations`, a test; same day).
 */
export function refusedLive(cfg: Cfg): string | null {
  if (cfg.stations === 'all' || cfg.stations === 'positive')
    return 'This preset moves the stop at levels on the way. That is for the chart and replay only: untick “Move the stop at levels on the way” to trade it live.';
  return (cfg.afterTarget ?? 'exit') === 'exit'
    ? null
    : `This preset ${cfg.afterTarget === 'add' ? 'buys a second lot' : 'keeps the trade'} at the target. That is for the chart and replay only: set “At the target” to “Take the profit” to trade it live.`;
}

/** Only known settings with the default's type (a posted settings object is not trusted); never `gamma`. */
export function cleanCfg(cfg: Record<string, unknown>): Cfg {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(cfg)) {
    const def = (AR_STRATEGY_DEFAULTS as unknown as Record<string, unknown>)[k];
    if (def === undefined || FIXED_KEYS.includes(k) || typeof v !== typeof def) continue;
    if (typeof v === 'number' && !Number.isFinite(v)) continue;
    out[k] = v;
  }
  return out as Cfg;
}

/** A chart's settings with the shared ones replaced: its own per-market settings kept, every other one from `shared`. */
export function withShared(own: Cfg | undefined, shared: Cfg): Cfg {
  const out: Record<string, unknown> = { ...sharedPart(shared) };
  for (const [k, v] of Object.entries(own ?? {})) if (perMarket.has(k) && v !== undefined) out[k] = v;
  return out as Cfg;
}

/** Same settings, whatever the key order. */
export function sameCfg(a: Cfg | undefined, b: Cfg | undefined): boolean {
  const norm = (c: Cfg | undefined) =>
    JSON.stringify(
      Object.entries(c ?? {})
        .filter(([, v]) => v !== undefined)
        .sort(([x], [y]) => (x < y ? -1 : 1)),
    );
  return norm(a) === norm(b);
}

// ── the store: localStorage (survives a refresh), listeners in this page, a BroadcastChannel to other tabs ──

const KEY = 'tv:arStratShared';
const listeners = new Set<(cfg: Cfg) => void>();
let channel: BroadcastChannel | null = null;

function chan(): BroadcastChannel | null {
  if (channel || typeof BroadcastChannel === 'undefined') return channel;
  channel = new BroadcastChannel('tv-arstrat');
  channel.onmessage = (e: MessageEvent<Cfg>) => {
    for (const fn of listeners) fn(e.data);
  };
  return channel;
}

/** The shared settings, or null when no chart has saved any yet. */
export function readShared(): Cfg | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Cfg) : null;
  } catch {
    return null;
  }
}

/** Save the shared part of `cfg` and tell every chart (this page and other tabs). */
export function writeShared(cfg: Cfg): void {
  const part = sharedPart(cfg);
  try {
    localStorage.setItem(KEY, JSON.stringify(part));
  } catch {
    // storage blocked: the charts in this page still follow
  }
  for (const fn of listeners) fn(part);
  chan()?.postMessage(part);
}

/** Call `fn` whenever any chart changes the shared settings. Returns the unsubscribe. */
export function onShared(fn: (cfg: Cfg) => void): () => void {
  chan();
  listeners.add(fn);
  return () => listeners.delete(fn);
}
