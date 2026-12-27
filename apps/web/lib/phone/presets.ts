import { resolveCfg } from '../../ar-trader/core.ts';
import { LOCATION_TAGS } from '../../components/tv/location-tags.ts';
import { type LiveSettings, type PresetMarket, liveId, livePresets, presetId } from '../tv/ar-presets.ts';
import { type MoneyTrade, tradeMoney } from '../tv/ar-money.ts';
import { savedCfg, untestedLive } from '../tv/ar-shared.ts';
import type { ArStrategyCfg, LocationSource } from '../tv/ar-strategy.ts';
import { DELTA_MARKETS, deltaDay } from '../tv/delta-market.ts';
import type { RecordedTrade } from '../tv/recorded-futures.ts';
import { istAhead } from './crypto.ts';
import { istDayOf, refreshOf } from './home.ts';
import { type PhoneChange, type PhoneRule, plainChanges, plainRules } from './rules.ts';
import type { PhoneTag } from './tag.ts';

/**
 * The phone app's presets (GET /api/phone/presets): each saved preset's paper result, what it would have made on
 * the recorded days, and how it trades. The phone gets totals only, never the trades. Pure: the replays are run and kept
 * by `replays.server.ts`.
 */

export interface PresetRow {
  _id: string;
  name: string;
  market?: PresetMarket;
  settings: Partial<ArStrategyCfg>;
  updatedAt: number;
}

/** One replayed trade, as kept: when (unix seconds), its session's IST day and future, ₹ after charges, where. */
export interface RunTrade {
  at: number;
  day: string;
  key: string;
  net: number;
  source?: LocationSource;
  /** Bitcoin, Ether and gold only: the trade itself, for its own screen (`crypto.ts`). */
  full?: RecordedTrade;
}
/** A preset's replay over the recorded days. */
export interface Run {
  days: string[];
  trades: RunTrade[];
}

export interface Total {
  net: number;
  trades: number;
  won: number;
}
export interface PhonePreset {
  id: string;
  name: string;
  live: boolean;
  /** The first day its live settings could trade (IST), null when it is not live. */
  since: string | null;
  /** Its real paper trades, whether or not it is live now; `since` = the earlier of going live and its first trade; `earlier`: all were taken before its live settings. */
  paper: (Total & { since: string; earlier: boolean }) | null;
  /** null while it is being worked out. */
  run: (Total & {
    /** [day, ₹, trades], oldest first; every recorded day. */
    days: [string, number, number][];
    /** Split where this version went live; null when it is not live, or all days are on one side. */
    before: Total | null;
    after: Total | null;
    places: (PhoneTag & Total)[];
    /** Crypto and gold: each market's part. */
    markets?: (Total & { name: string })[];
  }) | null;
  rules: PhoneRule[];
  /** Live only: what the saved version sets differently. */
  changes: PhoneChange[];
  /** Settings the trader has never run live, for the question before starting it. */
  untested: number;
}
export interface PresetsResponse {
  at: number;
  refreshMs: number | null;
  enabled: boolean;
  /** Replays still to be worked out (or worked out again with the newest day): ask with ?run=1. */
  pending: number;
  /** Live first, then the newest saved. */
  presets: PhonePreset[];
}

const total = (nets: number[]): Total => ({ net: nets.reduce((s, n) => s + n, 0), trades: nets.length, won: nets.filter((n) => n > 0).length });

/** The settings a preset is replayed with: what is trading for a live one, else as the website's AR Strategy page does. */
export function replayCfg(saved: Partial<ArStrategyCfg>, live?: Pick<LiveSettings, 'cfg'>, market: PresetMarket = 'futures'): ArStrategyCfg {
  if (live) return resolveCfg(live.cfg, true);
  return savedCfg(market, saved);
}

/** Every preset of a market to show: a live one stays even after its saved copy was deleted. */
export function presetItems(presets: PresetRow[], control: Parameters<typeof livePresets>[0], market: PresetMarket = 'futures') {
  const lives = livePresets(control, market);
  const saved = presets.filter((p) => (p.market ?? 'futures') === market).sort((a, b) => b.updatedAt - a.updatedAt);
  const row = (id: string, name: string, p: PresetRow | undefined, live: LiveSettings | undefined) => ({ id, name, market, saved: p, live, cfg: replayCfg(p?.settings ?? {}, live, market) });
  return [
    ...lives.map((l) => row(liveId(l), l.name, saved.find((p) => p._id === liveId(l)), l)),
    ...saved.filter((p) => !lives.some((l) => liveId(l) === p._id)).map((p) => row(p._id, p.name, p, undefined)),
  ];
}
export type PresetItem = ReturnType<typeof presetItems>[number];

/** Settings put live after the futures close (15:30) trade from the next day. */
const CLOSE_MS = 15.5 * 3_600_000, DAY_MS = 86_400_000;
const liveFrom = (at: number) => istDayOf((at + 5.5 * 3_600_000) % DAY_MS >= CLOSE_MS ? at + DAY_MS : at);

export type PaperTrade = MoneyTrade & { day: string; preset?: string | null };

function runOf(run: Run, live: LiveSettings | undefined, market: PresetMarket): NonNullable<PhonePreset['run']> {
  const nets = (keep: (t: RunTrade) => boolean) => run.trades.filter(keep).map((t) => t.net);
  const places = new Map<LocationSource, number[]>();
  for (const t of run.trades) if (t.source) places.set(t.source, [...(places.get(t.source) ?? []), t.net]);
  const from = live && Math.floor(live.appliedAt / 1000), day = live && liveFrom(live.appliedAt);
  const split = day != null && run.days.length > 0 && run.days[0]! < day;
  return {
    ...total(nets(() => true)),
    days: run.days.map((d) => { const t = total(nets((x) => x.day === d)); return [d, Math.round(t.net), t.trades]; }),
    before: split ? total(nets((t) => t.at < from!)) : null,
    after: split ? total(nets((t) => t.at >= from!)) : null,
    places: [...places].map(([id, xs]) => ({ text: LOCATION_TAGS[id].text, color: LOCATION_TAGS[id].color, ...total(xs) })).sort((a, b) => b.trades - a.trades || b.net - a.net),
    ...(market === 'crypto' ? { markets: DELTA_MARKETS.map((m) => ({ name: m.name, ...total(nets((t) => t.key === m.key)) })) } : {}),
  };
}

export function buildPresets(a: { items: PresetItem[]; trades: PaperTrade[]; runs: Map<string, Run>; enabled: boolean; pending: number; nowMs: number }): PresetsResponse {
  const presets = a.items.map(({ id, name, market, saved, live, cfg }): PhonePreset => {
    const mine = a.trades.flatMap((t) => { const m = t.preset && presetId(t.preset) === id ? tradeMoney(t) : null; return m ? [{ day: t.day, net: m.net }] : []; });
    const since = live ? liveFrom(live.appliedAt) : null;
    const first = mine.reduce<string | null>((d, t) => (d == null || t.day < d ? t.day : d), null);
    const run = a.runs.get(id);
    return {
      id,
      name,
      live: !!live,
      since,
      paper: first ? { ...total(mine.map((t) => t.net)), since: since && since < first ? since : first, earlier: since != null && mine.every((t) => t.day < since) } : null,
      run: run ? runOf(run, live, market) : null,
      rules: plainRules(cfg, market === 'crypto' ? istAhead(deltaDay(a.nowMs / 1000)) : 0),
      changes: live && saved ? plainChanges(cfg, resolveCfg(saved.settings, true)) : [],
      untested: untestedLive(saved?.settings ?? live?.cfg ?? {}).length,
    };
  });
  // trades close at any time in a session, but nothing here is urgent
  const session = refreshOf(a.nowMs, false);
  return { at: a.nowMs, refreshMs: a.pending ? 1_000 : session && 60_000, enabled: a.enabled, pending: a.pending, presets };
}
