import { AR_AUTO_STALE_MS } from '../tv/ar-auto.ts';
import type { Heartbeat } from '../../ar-trader/store.ts';
import { type HomeResponse, autoState, istDayOf, refreshOf, stepsDone } from './home.ts';
import { type PlainStep, plainSteps } from './words.ts';

/** The phone app's Strategy screen (GET /api/phone/strategy): is auto on, and how close is each future. Pure. */

export type StrategyBeat = Pick<Heartbeat, '_id' | 'at' | 'status' | 'lastPrice' | 'checklist' | 'openTrades'>;

export interface StrategyResponse {
  at: number;
  refreshMs: number | null;
  /** The switch. */
  enabled: boolean;
  title: string;
  note: string;
  tone: HomeResponse['auto']['tone'];
  /** The live presets' names; null = the chart's own settings trade (no preset was ever made live). */
  trading: string[] | null;
  /** Closest to a trade first; `steps` is empty when the trader is not running. */
  futures: { name: string; price: number | null; inTrade: boolean; done: number; of: number; steps: PlainStep[] }[];
}

export function buildStrategy(a: { beats: StrategyBeat[]; enabled: boolean; lives: string[] | null; markets: string[]; nowMs: number }): StrategyResponse {
  const { beats, nowMs } = a;
  const trades = a.enabled && a.lives?.length !== 0;
  const auto = autoState(trades, beats, nowMs, istDayOf(nowMs));
  const futures = a.markets
    .map((name) => {
      const b = beats.find((x) => x._id === `live:${name}`);
      const live = !!b && nowMs - b.at < AR_AUTO_STALE_MS && !['stopped', 'error', 'holiday'].includes(b.status);
      const steps = live ? plainSteps(b.checklist) : [];
      const inTrade = live && b.openTrades > 0;
      return { name, price: b?.lastPrice ?? null, inTrade, done: inTrade ? 4 : live && b.checklist ? stepsDone(b) : 0, of: 4, steps };
    })
    .sort((x, y) => Number(y.inTrade) - Number(x.inTrade) || y.done - x.done);
  const watching = futures.filter((f) => f.steps.length).length;
  return {
    at: nowMs,
    refreshMs: refreshOf(nowMs, futures.some((f) => f.inTrade)),
    enabled: a.enabled,
    title: a.enabled ? 'Auto is on' : 'Auto is off',
    note: !a.enabled
      ? 'No new trades. Open ones still run to their exit.'
      : a.lives?.length === 0
        ? 'No preset is live, so nothing trades. Start one under Presets.'
        : auto.tone === 'warn'
          ? 'But the trader is not running.'
          : watching
            ? `Watching ${watching} futures`
            : 'The market is closed',
    tone: auto.tone,
    trading: a.lives,
    futures,
  };
}
