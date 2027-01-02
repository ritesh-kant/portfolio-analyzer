import {
  type ArMarket,
  type AvrDay,
  type Bias,
  type EnvironmentRead,
  DECODER_LEVELS,
  FIB_LEVELS,
  type Pivot,
  type StructureRead,
  type RelVolume,
  type ChopRead,
  arMarket,
  candlesPerDay,
  chopReader,
  choppiness,
  dayRangeRatio,
  RANGE_ROWS,
  relativeVolumeReader,
  environment,
  sessionAnchoredFrom,
  structureLeg,
  withSessionOpen,
  structureReads,
  structureTrend,
  swingTrend,
  swings,
  weekPivots,
  weekRanges,
} from './ar.ts';
import { type FlowRule, type FlowSide, absorption, deltaFlip, failedAggression, lvnPrice, pocPrice, usualVolume } from './ar-orderflow.ts';
import {
  type GammaLevelInfo,
  type GammaRegime,
  type GammaScope,
  type GammaSnap,
  type GammaZone,
  GAMMA_MAX_AGE,
  firstLevelBefore,
  gammaLevelInfo,
  gammaRegime,
  wallZoneEdge,
  isMajor,
  snapAt,
} from './gamma-history.ts';
import { type MinuteFlow, minuteFlow, minuteFrom, minuteRead } from './ar-minute.ts';
import { atr, ema } from './indicators.ts';
import { givenBack, trendMoves, wrongSideOfVwap } from './market-turn.ts';
import { type MtfRead, mtfGroupWords, mtfReader, mtfSide } from './mtf-sentiment.ts';
import { type StackZone, zoneAt } from './stacked-imbalance.ts';
import { aggregateBars, wallClock } from './timeframes.ts';
import type { Bar, FootprintCandle } from './types';
import { tickSessionProfile } from './tick-profile.ts';
import { type MarkedLevel, type MarkedName, oldLevelsAt, priorRegularValueAt, tradingDay, usSessionLevelsAt } from './marked-levels.ts';
import { VALUE_AREA, type VolumeProfile, buildProfile, profileOver, valueAreaOf } from './volume-profile.ts';

/**
 * The Auction Resolution strategy (phase 2 of research/specs/ar-model-chart-strategy-plan.md): his four steps
 * applied candle by candle, then an entry, stop, target and exit.
 *
 * Walks the candles in order and never reads a candle after the one it is deciding on, so the chart, a replay and
 * the backtest all see the same trades. Where the course is discretionary the rule here is OURS and says so:
 *
 *   1 Environment  `envRule: 'structure'` (default since 2026-11-26, his step 1a/1b): market structure on 4-hour
 *                  candles (`structureReads`): higher highs + higher lows (or a close above the last swing high) =
 *                  trending up, the mirror = trending down, overlapping swings = sideways. A close past a swing
 *                  keeps its read until a later swing is confirmed (`breakHolds`), and highs or lows within
 *                  `equalSwings` × ATR of each other are equal, not a step (both OURS, 2026-11-28). Choppy
 *                  (`chopRule: 'hour'`, default since 2026-11-28) = the last hour's range under `compress` × the
 *                  usual for that hour of the day AND its volume under `chopVolume` × the usual (`chopReads`): no
 *                  trade. `chopRule: 'day'` (older) = the last trading day's 1-hour range under `compress` × a
 *                  normal day's (`dayRangeRatio`). Trending against
 *                  the zone's direction fails; sideways fails too since 2026-11-30 (the user's call: no trade without a
 *                  trend; `sideways: 'warn'` = before, his "fade the extremes"). The 1h structure is shown, never decides (during a pull-back it points the other way).
 *                  `envRule: 'efficiency'` (the older rule): trend on 1-hour candles (the chart's own when it is 1h+): by default up / down / unclear from the
 *                  latest swings (`swingTrend`: higher high + higher low = up, lower high + lower low = down, anything
 *                  else unclear; a close through the latest swing drops it to unclear), or break of structure
 *                  (`trendRule: 'break'`, `structureTrend`, never unclear once set). Expansion / rotation / compression
 *                  from `environment()` on the last `envWindow` 1-hour and `envWindow4h` 4-hour candles (`envAsOf`);
 *                  sideways = both read rotation (`sidewaysWhen: 'either'`: either one). An unclear trend, compression
 *                  on either timeframe, or sideways fails (sideways only warns with `sideways: 'warn'`). Longs only in
 *                  an up trend (discount zone), shorts only in a down trend (premium zone).
 *                  With the week range (his rule from the condensed course) the trend is the week
 *                  range's own direction instead (see Location): down when its high came first, up when its low did,
 *                  unclear once a candle closes past its 0.886 until a new high or low resets the range.
 *   2 Location     `range: 'both'` (default 2026-11-26 → 12-19; since then, `locVersion` 2, 'week'): the week range below AND the latest swing leg on the
 *                  chart's candles in the 4h trend's direction (none while the 4h is sideways; with the older
 *                  efficiency rule, the 1h trend's), each followed every candle; the zone price reaches first is
 *                  traded (the week range when both), else the checklist shows the one nearer to price and names the
 *                  other. `range: 'week'`: his "most active range", the highest high and lowest low of the last
 *                  `rangeDays` days (`weekRanges`), drawn from the earlier extreme to the later one; while price is in
 *                  its zone the setup re-arms after each confirmation window, up to `legTrades` trades per range.
 *                  `range: 'swing'` (the older rule): the latest swing leg in the trend's direction (on NSE it starts
 *                  inside today's session: `sessionLegs`). Either way price must reach the 0.705–0.886 zone. A close
 *                  past 0.886 cancels it, price beyond the leg's end before any retracement retires it. A zone
 *                  inside the leg's value area warns (fails when `requireOutsideValue`). `zone: 'decoder'` uses the
 *                  "dark pool decoder" stand-in instead (0.62–0.81, fitted to his screen; `DECODER_LEVELS`).
 *   3 Path         from the day's Asia-range levels: an AVR+ / Max band between entry and target warns (the move
 *                  tends to tire there), price already past Max in the trade's direction fails.
 *   4 Confirmation always from the footprint, as in every example of his (candle patterns were removed
 *                  2026-11-27 at the user's request: he never confirms from candles alone). `flowRule: 'tree'` (default:
 *                  his decision tree, aggression at the level failed, then the delta flipped), 'video' or 'ours' (see
 *                  lib/tv/ar-orderflow.ts). Needs a footprint built from RECORDED TICKS on both candles it reads (the
 *                  failed push / absorption and the flip): a base rule since 2026-11-30 (the user's call, after a live
 *                  short confirmed on a 1-minute estimate, where the "delta" is only the candle's colour). Estimated
 *                  footprints still draw on the chart but never confirm, so setups without ticks skip as "no recorded
 *                  footprint" — in live trading, replays and backtests alike. `footprint: 'estimates'` lets estimates confirm again
 *                  (exploration only; the live trader always uses ticks). Inside the window (New York
 *                  09:30–16:00; NSE 09:15–15:15, see `arMarket`). Entry (default `'lvn'` since 2026-11-30): a
 *                  pull-back within a few candles into the confirmation candle's low-volume node, his "entry candle
 *                  pulls back into the confirmation candle's LVN" (the middle of the candle when its footprint has no
 *                  usable row); `'pullback'` = the middle of the candle (before), or `'close'`. Each trade says whether its footprint was recorded
 *                  ticks or estimated from 1-minute bars (`flow.source`).
 *
 * Optional (off by default, his "stacked imbalances at that spot make it better"): the fill must sit in a stacked-
 * imbalance zone on the trade's side (lib/tv/stacked-imbalance.ts) that stood when the order was placed. Every trade
 * records whether it did (`stack`), so the two groups can be compared.
 *
 * Gamma (phase 5, lib/tv/gamma-history.ts): given recorded snapshots, every trade and every candle's read carries the
 * regime as known at that candle's close (price vs the gamma flip of the newest snapshot read before it), read from
 * the nearest expiry as on his screen (`gammaScope`), with TanukiTrade's four zones when the snapshot has cT / pT.
 * What he does with it in the 4-hour course (2:08–2:46 and the live trades 3:30–3:50; notes: "Gamma in his
 * decisions" in research/specs/orderflow-course-ar-model.md), and how each part is codified:
 *   - `gamma: 'targets'`: the target is the next gamma level, in BOTH regimes (all five of his live targets were a
 *     put wall or P-level, on negative-gamma days, and he exited at the wall "because there is a chance we bounce off
 *     of it"). Positive gamma ("take profit quickly"): the first level of any kind between entry and the leg's end.
 *     Negative gamma ("hold toward the targets"): the first MAJOR level (HVL, C1, P1, a stacked strike), so it holds
 *     through C2/P2…. Which levels count in which regime is OUR split.
 *   - positive gamma also tightens the management ("more inclined to be prepared to trail my stop"): `gammaBreakeven`
 *     can bring breakeven (and with it the trail) sooner, as a share of the usual distance. Default 1 = no change
 *     since 2026-12-01: he gives no sooner breakeven (0.5 before, our number).
 *   - `gamma: 'levels'` adds his "location map": the HVL, C1, P1 and stacked strikes are locations of their
 *     own, as on 18 May (short under the HVL after buyers failed to reclaim it, target the put wall) and 28 Apr
 *     (longs off the put wall; short from a 4-label strike back to the put wall). The side price comes from sets the
 *     idea (from below = short if buyers fail, from above = long if sellers fail), the footprint confirms as for any
 *     zone, a close through the level's band cancels it ("acceptance"), and the target is the next major level
 *     beyond. The band (`gammaBand` × ATR) and the freshness limit (`gammaFresh` minutes: his levels move during the
 *     day, so a stale snapshot is not a location) are OUR numbers. A level inside the Fib zone is named there
 *     (his "location within location"). A 4h trend the other way blocks it since 2026-11-30 (`gammaCounter`, the
 *     course rule; his 18 May / 28 Apr live trades went against it, which 'warn' keeps). Only his "one or two key
 *     levels" are locations: the session's first fresh snapshot picks them (`gammaPlan`), and in positive gamma the
 *     target is the first level past the entry (`gammaPositiveTarget`), his "take profit quickly". Since 2026-11-29 ("as he trades it"): a wall's zone reaches the strike beside it on the far side
 *     when that strike carries two or more labels (`wallZoneEdge`, his P1 "zone" of 22 Jul), and the location is the
 *     zone price is in now: a reached location price has left gives way to another live zone this candle trades in
 *     (a Fib zone first). Before, a touched HVL stayed the location until it expired (26 Nov).
 *   - Since 2026-11-29 `'levels'` ("as he trades it") is fixed: the chart's Gamma switch was removed at the operator's
 *     request and saved `gamma` settings are ignored (`dropGamma`). The footprint still confirms every entry.
 *   - `gamma: 'off'` (the default for part of 2026-11-29, now only for comparisons such as "What gamma changed"):
 *     gamma decides nothing. Trades and candles still carry the regime
 *     and the snapshot's freshness, and the location line names a major level inside the Fib zone and the nearest
 *     major level, as context only.
 * Without snapshots none of this does anything. The reward ÷ risk check uses the target the trade will have.
 *
 * Stop: beyond the extreme since the touch, plus a small buffer. Target: the leg's end. One trade at a time, flat by
 * the end of the session. Results are in points, before costs.
 *
 * Trade management, his live trades (4 h course 3:33–3:48: "we're 25 points in profit, stop's going to break even",
 * "stop is going to actually trail behind this 5-minute candle", "right above … the POC of the last 15-minute
 * candle"). OUR codification:
 *   - breakeven: once a COMPLETED candle has gone `breakeven` points (or R, `breakevenUnit`) past the entry, the stop
 *     moves to the entry from the NEXT candle on;
 *   - trail ('candle', default): after breakeven (from the first candle after the fill when breakeven is off), the stop
 *     follows each completed candle, just past its low (long) / high (short) by `stopBuffer` × ATR; 'poc15' uses the
 *     POC of the last completed 15-minute block from the footprint instead (the candle when there is none);
 *   - a stop only ever tightens, never moves past the candle's close (no stop order could rest there), and a candle
 *     never moves the stop it is itself tested against: no same-candle look-ahead. The fill candle moves nothing (its
 *     high/low may come before the fill).
 * His other trailing references (large resting orders on the DOM, tighter where buyers already defended once,
 * tighter in positive gamma) need data we don't have. R stays measured against the initial stop.
 */

/**
 * Every way the strategy finds a location. A new one is added here: its own market-turn settings (`LocationTurnCfg`:
 * defaults, names, chart-only list) come with it, and the type checker and `ar-market-turn.test.mjs` name what is still
 * missing (its pill, the settings in its card).
 */
export const LOCATION_SOURCES = ['fib', 'gamma', 'session', 'ib', 'value', 'stack', 'fvg', 'weekly', 'eqh', 'composite', 'us', 'old'] as const;
type Source = (typeof LOCATION_SOURCES)[number];
/**
 * Two signs that the market has turned against the trade (`market-turn.ts`, 2026-12-23, OURS), set for each location by
 * itself: no location reads another's. Measured on gamma and previous-session levels.
 * - `<source>TrendUsed`, the trend is mostly given back: the structure timeframe (4h) still points the trade's way, but
 *   price has given back at least `<source>TrendUsedShare` of that trend's last confirmed move, so the read is old news
 *   (TCS 2026-12-23 13:15: "4h up" from the swings of 3 and 9 December, 97% of the move gone). A trade taken against the
 *   4h trend (`gammaCounter`) is never marked: it does not lean on the trend.
 * - `<source>VwapSide`, the wrong side of the day's average price: the confirming candle closes below the session VWAP for
 *   a long, above it for a short. Marks nothing without volume.
 * 'off' (default): not read, trades exactly as before. 'tag': trades are unchanged and carry `trendUsed` / `wrongVwap`.
 * 'block': refused (`RefusalKey` 'used' / 'vwap').
 */
export type LocationTurnCfg = Record<`${Source}TrendUsed` | `${Source}VwapSide`, ValueBiasMode> & Record<`${Source}TrendUsedShare`, number>;
export type LocationTurnKey = keyof LocationTurnCfg;
/** 0.886 = the far edge of his Fib zone, past which his own range read says "structure may be turning"; using it here is OURS. */
const TREND_USED_SHARE = 0.886;
const LOCATION_TURN_DEFAULTS = Object.fromEntries(
  LOCATION_SOURCES.flatMap((s) => [[`${s}TrendUsed`, 'off'], [`${s}TrendUsedShare`, TREND_USED_SHARE], [`${s}VwapSide`, 'off']]),
) as LocationTurnCfg;
export const LOCATION_TURN_KEYS = Object.keys(LOCATION_TURN_DEFAULTS) as readonly LocationTurnKey[];

export interface ArStrategyCfg extends LocationTurnCfg {
  /** Swing size, × ATR 14 of the chart's candles. */
  swingMult: number;
  /**
   * Swing size for the 4h structure read (environment), × ATR 14 of the 4h candles; 0 = `swingMult` (default, as
   * before). At 2× a 4h swing needs ~100 points on TCS: the lower highs of 11 and 15 Dec 2026 (60–75-point bounces)
   * never counted, so the 4h read stayed "up" through a 2,759 → 2,566 fall; at 1× it reads down from 14 Dec. Our
   * number (he never sizes a swing). Chart only (backtests).
   */
  swing4hMult: number;
  /**
   * The candles the structure read (trend / sideways) is made on, in seconds; 14400 = 4 hours, his timeframe (default).
   * OURS: on NQ a 4h candle is a sixth of his 23-hour session, but an NSE session (6h15m) holds one 4h candle and one of
   * 2h15m, so the read can change only at 09:20 and 13:15. 4500 (75 minutes) cuts an NSE session into five equal
   * candles, 3600 into six and a stub. The checklist names the timeframe it used. Chart only (backtests).
   */
  structTf: number;
  /** Rows of the leg's volume profile (value area). */
  valueRows: number;
  /**
   * Expansion / rotation / compression is read on 1-hour AND 4-hour candles (built from the chart's; the chart's own
   * when it is that coarse or coarser), completed candles only: this many 1h candles …
   */
  envWindow: number;
  /** … and this many 4h candles. */
  envWindow4h: number;
  /**
   * Confirmation candles must START inside this window, minutes after midnight on the market's clock (`arMarket`). An end
   * or a flat time before the start is the next day's: 18:00–17:00 is Delta's whole session (`tradeClock`).
   */
  windowStart: number;
  windowEnd: number;
  /** Close any open trade at the close of the candle that ends at or after this minute (market's clock). */
  flatAt: number;
  /**
   * Always on, no setting (the user's choice, 2026-12-31); kept here so a trade records what it was taken on, and any saved
   * value is ignored (`dropGamma`, `resolveCfg`). Close at the flat minute itself instead of the close of the candle that reaches it: at the close of the 1-minute
   * candle ending at `flatAt` (a 15:22 flat on 5-minute candles: 15:22, not the 15:20 candle's close at 15:25). Stops and
   * targets are then read only up to that minute. Needs the 1-minute candles (`minutes`); without them the candle's
   * close is used, as before.
   */
  flatExact: boolean;
  /** Skip setups whose reward ÷ risk to the target is below this. */
  minRR: number;
  /**
   * Fixed target at this many R from the entry (0 = off: the level target). Creamer's continuation videos target a plain
   * 2R ("target whatever you're targeting … let's say 2R", raCTiS4RNno 12:37). `minRR` is still checked against the level
   * target, so the same setups are taken. OURS to test (2026-12-04).
   */
  targetR: number;
  /** With `targetR`: the nearer of the fixed-R and the level target, instead of always the fixed one. */
  targetCap: boolean;
  /**
   * The nearest level as the target, whatever kind it is (F-024; "the next mapped level in the direction of the
   * scenario", zT5jcvUM6iU 15:03): today's high / low so far, the previous session's levels, the weekly ones when they
   * are on, the gamma level the regime allows, and the setup's own target (`nearestTarget`). Wins over `targetR`.
   * 'off' (default): as before. 'exit': the same setups (`minRR` is still checked against the setup's own target), but the
   * trade exits at the nearest level at least `NEAR_TARGET_MIN_R` away. 'both': `minRR` is measured to the very nearest
   * level too, so a setup with a level closer than that is refused. His FVG and equal-highs trades keep their own target.
   * Which levels count is OURS. A test (2026-12-30): the chart's own edits never send it to the trader (`CHART_ONLY_KEYS`).
   */
  nearTarget: 'off' | 'exit' | 'both';
  /**
   * The levels on the way to the target move the stop (F-039). His short of 31 July 2026: the full target stays, and once
   * the Asia low on the way was taken the stop went "to the open of the 5-minute candle" (GfyeI6OozqA 8:43); his long
   * from C2 of 1 June: "we need to start trailing the stop. We just took the highs" (0sM2WnM8Jvc 0:33). When price trades
   * at a level between `NEAR_TARGET_MIN_R` and the target (those `nearTarget` can aim at, as known at the confirmation), the
   * stop goes to the open of the running candle, or to that level where the candle opened past it. Never loosens.
   * 'off' (default); 'all'; 'positive' = only in positive gamma, the case he words as his habit (0sM2WnM8Jvc 1:16).
   * Which levels count, the 1R and every level (not only the first) are OURS. A test (2026-12-30), chart and replay only:
   * `resolveCfg` keeps the trader on 'off' and `refusedLive` stops a preset with it from going live.
   */
  stations: 'off' | 'positive' | 'all';
  /**
   * What happens when price reaches the target. 'exit' (default): the profit is taken, or `runner` below decides where
   * a preset still has it on. 'add': the same quantity is bought again at the target and the trade goes on with both
   * lots (YouTube Short dmzjcqTsHxc, The Funded Room; not Thraxx). 'keep': the trade goes on with the one lot (OURS).
   * Either way the stop of the whole position goes to `afterTargetStop` once and stays (unless `afterTargetTrail` moves
   * it on): no breakeven, no trail and no new target, so it ends at that stop or the flat time (the Short names no exit). It starts on a touch, as the exit it
   * replaces; a target reached on the candle of the flat time is taken. His FVG and equal-highs trades (entry 'poc') keep
   * their own exit. Chart and replay only from 2026-12-30; since 2027-01-02 a live preset trades its own choice (the user's).
   */
  afterTarget: 'exit' | 'keep' | 'add';
  /**
   * With `afterTarget`: where the stop goes at the target. 'entry' (default) = the first entry, as the Short draws it: a
   * second lot then loses the whole way back, 2.2R with a 2.2R target. The others are OURS: 'costs' = where the whole
   * position nets about ₹0 after every charge (`opts.costPoints`): past the entry with one lot, past halfway with two.
   * 'middle' = halfway from the entry to the target, where two lots come out even before charges. 'distance' =
   * `afterTargetStopR` from the entry. Never loosens the stop. Where the new stop would be at the target or past it (no
   * order could rest there), the profit is taken as usual.
   */
  afterTargetStop: 'entry' | 'costs' | 'middle' | 'distance';
  /** `afterTargetStop: 'distance'`: that many R from the entry towards the target; below 0 = on the initial stop's side. */
  afterTargetStopR: number;
  /**
   * With `afterTarget` 'keep' or 'add': from the target on, the stop follows the 9 or 21 EMA of the chart's candles
   * (YouTube Short 6gQ0lq7U7Qs, Booming Bulls; not Thraxx). He uses 5-minute candles, does not trail before the target
   * ("kharab risk reward", 0:38-0:41), and after it takes the 9 EMA for a quick exit or the 21 EMA to sit through bigger
   * pull-backs (0:42-0:59). He shows no exact stop price. OURS: the stop rests on the EMA as it stood at the last completed
   * candle's close, from the next candle on; it only tightens, never goes past that close, and until the EMA is past
   * `afterTargetStop` that stop holds. 'off' (default). 2027-01-02.
   */
  afterTargetTrail: 'off' | 'ema9' | 'ema21';
  /**
   * The older way past the target (off the settings screen since `afterTarget`; kept so presets that use it trade as before).
   * Runner: when a candle reaches the target AND closes beyond it, keep the trade, move the stop to the target (the
   * target's profit locked) and trail behind each candle from then on (whatever `trail` says). A candle that reaches
   * the target but closes back inside still exits at the target. OURS to test (2026-12-04, user's idea).
   */
  runner: boolean;
  /**
   * With `runner`: where the stop goes when a candle closes beyond the target, in R from the entry (e.g. 2 with a 2.2R
   * target keeps 2R and leaves 0.2R of room). 0 = at the target itself (the default). Never past the target. OURS to
   * test (2026-12-18, user's idea after TCS 9 Dec: the stop sat on the target and a 2.2-point dip stopped it out
   * before a move to 2,744).
   */
  runnerLockR: number;
  /**
   * With `runner`: how the stop trails once the target is passed. 'follow' (default) = as `trail` says, behind each
   * candle when that is off (what the runner always did); or 'candle', 'poc15', or 'off' (the stop stays where the
   * target put it). OURS to test (2026-12-18).
   */
  runnerTrail: 'follow' | 'candle' | 'poc15' | 'off';
  /**
   * With `runner`: start the runner as soon as a candle reaches the target, whatever it closes at, instead of only when
   * it closes beyond it. A candle that touches the target and closes back inside then no longer exits at the target:
   * the stop is moved as `runnerLockR` says and the trade can be stopped out there on the next candle. OURS to test
   * (2026-12-21, user's idea).
   */
  runnerOnTouch: boolean;
  /**
   * With `runner`: when the run starts, also raise the target by this many R (e.g. 0.5 turns a 2.2R target into 2.7R).
   * The trade then exits at the new target or at the stop; the trail keeps working meanwhile. 0 = no new target (the
   * trade runs until the stop or the flat time). OURS to test (2026-12-21, user's idea).
   */
  runnerExtendR: number;
  /**
   * How to enter after confirmation: 'lvn' (default since 2026-11-30, his "entry candle pulls back into the
   * confirmation candle's low-volume node" [S+V 3:21–3:22]; the middle of the candle when its footprint has no usable
   * row), 'pullback' (before: the middle of the confirmation candle, ours), or the close.
   */
  entry: 'pullback' | 'close' | 'lvn';
  /** Pull-back / LVN entry: candles the order waits before it is cancelled. */
  entryWait: number;
  /** Candles after the first touch that a confirmation may still come in. */
  confirmWithin: number;
  /** Stop buffer beyond the extreme, × ATR 14. */
  stopBuffer: number;
  /**
   * Fib zone: a zone inside the value area of its own leg fails instead of warning; the same test decides whether a
   * Fib zone is a frame for the levels inside it. Default true since `locVersion` 2 (his premium / discount is past
   * the value area); false in settings saved before.
   */
  requireOutsideValue: boolean;
  /**
   * Fib zone: which volume profile decides "outside value", and how.
   * - 'range' (his, default since 2026-12-21): a fixed-range profile from the range's first swing, "extended to the
   *   right so that we can see all the volume from this existing range" (`4m4htKEe5jc` 5:30; drawn that way on every
   *   chart he shows: `y11pylpC-5M` 9:52, `PkzTQ2_0vpw` 8:40, `WEHgjZhg5bI` 19:10), grown candle by candle up to the
   *   candle before this one. His discount is the part of 0.705–0.886 below its value area low ("I'm using this area
   *   for discount that is below value area", `PkzTQ2_0vpw` 9:20), premium the part above its value area high. With
   *   `requireOutsideValue` the zone is reached where price is in the zone AND past value; a zone wholly inside value
   *   fails when reached. Frozen at the touch.
   * - 'leg' (before 2026-12-21; settings saved before `locVersion` 2 keep it): the profile of the leg's own candles,
   *   and the whole zone must lie past value.
   */
  fibValue: 'range' | 'leg';
  /** Gamma levels: the level's zone must sit outside the previous session's value area. */
  gammaRequireOutside: boolean;
  /** Previous-session levels: the level's zone must sit outside the previous session's value area. */
  sessionRequireOutside: boolean;
  /** Value migration (`valueMigration`): the zone must sit outside the 30-day composite's value area (its own switch, not the previous-session one). */
  valueMigrationRequireOutside: boolean;
  /** Stacked value-area highs / lows (`valueStack`): the same, its own switch. */
  valueStackRequireOutside: boolean;
  /** Weekly value-area levels (`weeklyLevels`): the zone must sit outside the 30-day composite's value area (OURS: the zone is the week's own value edge). */
  weeklyRequireOutside: boolean;
  /** Broken equal highs (`equalHighs`): the zone must sit outside the previous session's value area (OURS, as for a previous-session level). */
  eqhRequireOutside: boolean;
  /**
   * 30-day composite levels (`compositeLevels`): the zone must sit outside the PREVIOUS SESSION's value area (OURS, as
   * for a previous-session level). Not the composite's own value area, which the other profile locations read: cVAH and
   * cVAL are its edges, so every zone would overlap it and every setup would be refused.
   */
  compositeRequireOutside: boolean;
  /** Take a setup even when a step only warns (never when one fails). */
  allowWarnings: boolean;
  /** Fib zone: only fill inside a same-side stacked-imbalance zone (needs footprint data on the confirmation candle). */
  requireStack: boolean;
  /** Gamma levels: the same stacked-imbalance fill filter. */
  gammaRequireStack: boolean;
  /** Previous-session levels: the same stacked-imbalance fill filter. */
  sessionRequireStack: boolean;
  /** First-hour range (`ibLevels`): the same stacked-imbalance fill filter. */
  ibRequireStack: boolean;
  /** Value migration (`valueMigration`): the same stacked-imbalance fill filter, its own switch. */
  valueMigrationRequireStack: boolean;
  /** Stacked value-area highs / lows (`valueStack`): the same stacked-imbalance fill filter, its own switch. */
  valueStackRequireStack: boolean;
  /** Weekly value-area levels (`weeklyLevels`): the same stacked-imbalance fill filter, its own switch. */
  weeklyRequireStack: boolean;
  /** Broken equal highs (`equalHighs`): the same stacked-imbalance fill filter, its own switch. */
  eqhRequireStack: boolean;
  /** 30-day composite levels (`compositeLevels`): the same stacked-imbalance fill filter, its own switch. */
  compositeRequireStack: boolean;
  /** Order flow: the absorption candle trades at least this × the usual volume. */
  absorbVol: number;
  /** Order flow: the flip candle's delta is at least this share of its volume on the trade's side. */
  flipShare: number;
  /**
   * Order flow: his decision tree ('tree', default: aggression at the level failed, then the delta flipped), one
   * absorption candle by his signs ('video': POC in the wick, close against the push), or our thresholds ('ours').
   */
  flowRule: FlowRule;
  /**
   * 'tree' only, ours to test 2026-12-02 (his "shift of dominance: the other party steps in aggressively and gets a
   * result" [O 18:04–19:00]): the flip candle's delta on our side must be at least this × the failed aggression's
   * pushing delta. 0 = any delta our way (the default).
   */
  flipVsAgg: number;
  /** 'tree' only, ours to test 2026-12-02: the flip candle must also close past the failed-aggression candle's close (above it for a long). */
  flipPastAgg: boolean;
  /**
   * `flowRule: 'range'`, ours to test 2026-12-02 (his two steps read over stretches of candles, not single ones
   * [O 18:04–19:00]): the buying summed from the candle after the low to now must be at least this × the net selling
   * summed from the touch to the low.
   */
  rangeShare: number;
  /** `flowRule: 'range'`: the confirming candle must also close past the low candle's high (the result). */
  rangePast: boolean;
  /**
   * `flowRule: 'range'`, chart-only test, off by default (2026-12-24, F-025): the confirming candle must also have left
   * the level: it closes our way (above its open for a long) and past the zone's near edge, the edge price reaches
   * first. His "aggressive and gets a result" (`CG5Lf8MGjt0` 6:03, `eFWFD_fpW1Q` 17:44; the close back past the level:
   * `CG5Lf8MGjt0` 3:20). OURS: that "the level" is the whole band, read at the candle's close; he gives no distance.
   */
  rangeLeaves: boolean;
  /**
   * `flowRule: 'range'`, chart-only test, off by default (2026-12-24, F-026): the failed push must have been hard. Its
   * candles trade on average at least `absorbVol` × the usual volume before its first candle, and its net selling is at
   * least `flipShare` of the volume it is measured on (`CG5Lf8MGjt0` 14:31, `WEHgjZhg5bI` 9:19: without heavy
   * participation it is exhaustion, not absorption). Both numbers are OURS; he gives none.
   */
  rangeEffort: boolean;
  /**
   * `flowRule: 'range'`, chart-only test, off by default (2026-12-24, F-027): the push is the net selling in the
   * footprint rows of the lower wicks (a row's middle below the candle's body) of the push's candles, not the candles'
   * totals (`WEHgjZhg5bI` 10:11, `A9EfGw52UvI` 14:21). The turn is still read from the totals. OURS: that "the extreme"
   * is everything past the body, and adding up the wicks of all the push's candles.
   */
  rangeWick: boolean;
  /**
   * `flowRule: 'range'`, chart-only test, off by default (2026-12-24, F-028): each push at the level is judged by itself.
   * The push starts at the latest candle that came back to the zone after a candle that stayed wholly outside it; what
   * came before is forgotten (`CG5Lf8MGjt0` 12:42, the drop back 2:05). `confirmWithin` still counts from the first
   * touch, and the stop stays past the extreme since the first touch. OURS: that one candle outside is a "drop back".
   */
  rangeLastPush: boolean;
  /**
   * Always on for NSE futures, no setting (the user's choice, 2026-12-31); kept here so a trade records what it was taken
   * on, and any saved value is ignored (`dropGamma`, `resolveCfg`): leave calendar-spread volume out of the recorded-tick footprint. The feed's day volume
   * includes it, the candles do not; in the last days before expiry it is several times the real volume. Read where the
   * footprint is built (`withoutSpreadVolume`), not in this file. OURS: a data repair, nothing he teaches.
   */
  dropSpreadVolume: boolean;
  /**
   * Always on, no setting (the user's choice, 2026-12-31); kept here so a trade records what it was taken on, and any saved
   * value is ignored (`dropGamma`, `resolveCfg`): also use the recorded footprints of the session's opening candle and of candles beside a
   * quiet spell. The recording holds them completely (their trades add up to the candle's volume), but they were treated as
   * not recorded, in the opening candle's case in every session. Read
   * where the footprint is built (`buildTickFootprints`), not in this file. OURS: a data repair, nothing he teaches.
   */
  fullTicks: boolean;
  /**
   * `flowRule: 'range2'` (v2 of 'range', built 2026-12-20 after checking 'range' against [O 17:36–22:04]): both of his
   * conditions with the result measured. Absorption = the net selling of the candles ending at the low over which
   * price closed at most `range2Move` × ATR 14 lower (effort that got no result; selling on the way down that WAS
   * rewarded is left out). The shift = the buying summed after the low, at least `range2Share` × that selling, on a
   * candle that closes our way and past the low candle's high (the other side "getting result"). Both numbers are OURS.
   * `flowRule: 'minute'` (2026-12-23, lib/tv/ar-minute.ts) asks the same two things of the 1-minute candles since the
   * touch, with these two numbers and the 1-minute ATR.
   */
  range2Share: number;
  range2Move: number;
  /**
   * `flowRule: 'range2'`, how to enter (OURS, 2026-12-20): 'entry' = as the `entry` setting says (the confirming close
   * is already past the low candle's high, which leaves little reward ÷ risk); 'level' = a limit at the low candle's
   * high (a short: its low), the level the buyers just closed above, waiting `entryWait` candles for the pull-back.
   * The stop stays beyond the low, so the risk is smaller than at the close.
   */
  range2Entry: 'entry' | 'level';
  /**
   * Any `flowRule`, every location, off by default (2026-12-22): the two steps may also happen inside ONE candle, as in
   * his 13 Aug NQ trade (`XEQGkLfirgo` 10:45–11:32: the opening candle "immediately pushed down … aggressive selling",
   * then "the candle begins to flip bullish … aggressive participation of buyers through the delta" with "the
   * concentration of sellers being aggressive at the extremes of this candle below"). For a long: the candle makes the
   * low since the touch, sellers win the lowest third of its range and that third lies below its open, and it closes
   * green with its whole delta on the buy side. The third is OURS. Tried only when `flowRule` itself does not confirm.
   */
  oneCandle: boolean;
  /**
   * Level failure (OURS to test, 2026-12-20, from his real NQ short `KYzWjSurVqE` 10:00–12:20): when a gamma or
   * previous-session level was touched and price then closed through its far edge, the defenders (buyers at a
   * support) failed: instead of cancelling the idea, the same band becomes a location for the OTHER side, already
   * touched, read by the usual confirmation. His words: buyers "step in, delta building, price isn't going
   * anywhere", sellers "re-engage, push below the level": short there, stop above the buyers' failure, the idea is
   * dead if price gets back above it. The attempt starts the candle after the touch; the stop goes beyond the
   * failure's extreme as for any trade.
   */
  levelFailure: boolean;
  /**
   * `levelFailure`, his "one or two levels marked before the open" (OURS to test, 2026-12-20): only the key levels
   * (PDH, PDL, pVAH, pPOC, pVAL and the gamma levels, never a low-volume node) and only the first touch of each in a
   * session; a level tested again later is not a failed defence. Off: every touched level that is closed through.
   */
  levelFailureKey: boolean;
  /**
   * Creamer's stacked-imbalance continuation entry ("2 Continuation Entry Models", YouTube raCTiS4RNno 15:19–24:08) as a
   * second way to pass step 4, inside the same environment, location and path: a candle at the zone prints a same-side
   * stacked imbalance inside its body and closes strongly our way; the next candle pulls back into the stack, does not
   * trade through it, and flips back (closes our way with delta our way). Stop past the stack candle. 'also' = his
   * decision tree first, then this; 'only' = this alone (to see its trades); 'off' (default). Chart-only test
   * (2026-12-05): the AR auto trader always runs with 'off'.
   */
  continuation: 'off' | 'also' | 'only';
  /** Continuation: rows the stack needs (he: "only when the imbalance is extreme"; the number is ours). */
  contRows: number;
  /** Continuation: the stack candle closes at least this far up its range (long; mirror for shorts). Ours. */
  contClose: number;
  /** Continuation: candles after the stack candle that may give the retest (1 = the next one only, his rule). */
  contWithin: number;
  /** Continuation entry: at the retest candle's close ('close'), or a limit at the stack's near edge ('stack'). */
  contEntry: 'close' | 'stack';
  /**
   * Continuation: what the retest must hold. 'stack' (default, his words: "I don't want to see it get past this"):
   * not past the stack's far edge; 'candle' (ours, looser): not past the stack candle's own extreme, where the stop
   * goes ("the stop goes on the other side of the candle that created that stacked imbalance"), still closing back
   * beyond the stack.
   */
  contHold: 'stack' | 'candle';
  /**
   * Continuation: which aggression the retest is read against. 'stack' (default): a stacked imbalance; 'bigTrade':
   * Creamer's other model ("big trade acceptance", raCTiS4RNno 1:25–5:30): a big trade inside the candle's body, not
   * at its extreme; 'either': a stack, else a big trade. NSE big trades come from the recorded volume steps (exact
   * volume per ~1 s update at the last-trade price), not a full tape: see `bigTradesByCandle`.
   */
  contSignal: 'stack' | 'bigTrade' | 'either';
  /** Continuation, big trade: a 1-second volume step at one price at least this × the median step before it. Ours. */
  contBigX: number;
  /**
   * Stacked imbalances (continuation stacks, `requireStack`): one side at least this × the other on the diagonal.
   * 3 = ours (the AR trader's fixed ratio); 4 = Creamer's 400 % filter (2Ol9UzGh5mQ 3:15). Read by the caller that
   * builds `opts.stacks` (the chart); the AR trader always uses 3. Tested 2026-12-10 on the 35 recorded sessions:
   * 4× finds 24 % fewer stacks and the same trades.
   */
  stackRatio: number;
  /**
   * The stacked-imbalance ratio of each location's own fill filter (`requireStack`, `gammaRequireStack`,
   * `sessionRequireStack`, `valueMigrationRequireStack`, `valueStackRequireStack`, `ibRequireStack`), each read only
   * for its own location's zones (`fillRatioOf`). 0 (default) = the same as `stackRatio`, so a saved preset (and the
   * trader's control doc) with only the old `stackRatio` loads unchanged. `stackRatio` itself is now the
   * continuation's ratio and what these inherit. The caller supplies zones per ratio (`opts.stacksFor`).
   */
  fibFillRatio: number;
  gammaFillRatio: number;
  sessionFillRatio: number;
  valueMigrationFillRatio: number;
  valueStackFillRatio: number;
  ibFillRatio: number;
  /** Weekly value-area levels (`weeklyLevels`): its fill filter's ratio; 0 = `stackRatio`. */
  weeklyFillRatio: number;
  /** Broken equal highs (`equalHighs`): its fill filter's ratio; 0 = `stackRatio`. */
  eqhFillRatio: number;
  /** 30-day composite levels (`compositeLevels`): its fill filter's ratio; 0 = `stackRatio`. */
  compositeFillRatio: number;
  /**
   * Fib zones (week range / intraday swing, `range`) as locations of their own. false: a Fib zone is not traded by
   * itself; the legs are still followed, so the week range still sets the trend and each level's "only inside the Fib
   * zone" (`gammaInsideFib` …) still reads them. Default true: his premium / discount zone is itself a location ("we
   * touched into the 705. And now we can say the location is here. Let's look for confirmation", `y11pylpC-5M` 28:19;
   * without the decoder "we're just going to be looking at this area. That's it", 30:17), and the levels inside it
   * narrow it (his "location within location"). False 2026-12-19 → 12-21 (levels inside the zone only). Chart only.
   */
  fibZones: boolean;
  /**
   * "Location within location" (condensed course `WEHgjZhg5bI` 19:30–24:05; premium & discount `y11pylpC-5M`
   * 4:38–10:02, 11:29–15:05), one switch per location source. He frames the trade in premium / discount first: the Fib
   * 0.705–0.886 of the range, drawn one side only in the bias direction, past the value area, a close past 0.886
   * cancelling it. Then he narrows to the levels that stack INSIDE that zone (weekly / session VAH-POC-VAL, the call or
   * put wall, the composite, value migration); the target is the range's other end, his draw on liquidity (`[V 1:36,
   * 2:43]`, 23:41–23:52 of `y11pylpC-5M`).
   * True (default with `locVersion` 2): the source's zones count only while the level lies inside a live Fib zone of the
   * same direction (a long level in the discount zone, a short one in the premium zone; the week range and/or the swing
   * as `range` says, `requireOutsideValue` honoured, known by then, not cancelled or run past). Price reaching the level
   * is the touch; the Fib zone closing past its 0.886 cancels a level setup on it; the target is the Fib leg's end (then
   * gamma's take-profit-early rule, as for a Fib zone). A level reached outside any Fib zone is marked once and skipped.
   * False: the source's zones are locations of their own, as before. Chart only.
   */
  gammaInsideFib: boolean;
  sessionInsideFib: boolean;
  valueMigrationInsideFib: boolean;
  valueStackInsideFib: boolean;
  ibInsideFib: boolean;
  /** Weekly value-area levels (`weeklyLevels`): only inside a live Fib zone of the same direction (his weekly VAH in premium, `WEHgjZhg5bI` 19:45, 20:28). */
  weeklyInsideFib: boolean;
  /** Broken equal highs (`equalHighs`): only inside a live Fib zone of the same direction. Default false: he marks no Fib zone for this trade. */
  eqhInsideFib: boolean;
  /**
   * 30-day composite levels (`compositeLevels`): only inside a live Fib zone of the same direction. Default true, also
   * for old settings without the key: the one place he lists the composite as a level is the finer map inside premium
   * (`WEHgjZhg5bI` 20:28–21:07).
   */
  compositeInsideFib: boolean;
  /**
   * Which location model the settings were saved under. 2 (default, 2026-12-19): Fib zones off by themselves, levels
   * inside the Fib zone. Absent (every preset, chart setting and trader control saved before): the keys of
   * `LEGACY_LOCATIONS` that are missing take their old values, so old settings trade exactly as before.
   */
  locVersion: number;
  /**
   * Gamma levels (HVL, C1, P1, stacked strikes) as locations of their own. false: gamma still sets targets and the
   * positive-gamma management (as `gamma: 'targets'`) but is no longer a place to trade. Chart only; default true.
   */
  gammaLocations: boolean;
  /**
   * Run the location sources side by side instead of one at a time. Off (default, as the live trader): one zone is
   * the location at a time, a Fib zone before a gamma or previous-session level, so a Fib zone that is waiting can hide
   * a level's setup (ICICIBANK 11 Dec: the week-range short zone held from 14:05 and the pVAH long at 14:35 was never
   * read). On: each enabled source (Fib zones, gamma levels, previous-session levels) is run as its own strategy and the
   * trades are merged, one position at a time: the earlier entry wins and a later one must enter after it exits. A
   * source's own trade that the merge drops can still have kept that source from a later setup (an approximation).
   * Chart only (backtests); default false.
   */
  parallelZones: boolean;
  /**
   * With `parallelZones`: keep every location's trades, even when they overlap in time or enter the same candle as
   * another location's (the same trade found by two locations then counts twice in the P&L). Off (default): one
   * position at a time, the setup that loses is counted as "already in another trade". Chart only (2026-12-21).
   */
  allowOverlap: boolean;
  /**
   * Which footprints may confirm: 'ticks' (default, the base rule since 2026-11-30) only those built from recorded
   * ticks; 'estimates' also those estimated from 1-minute bars, whose delta mostly repeats the candle's colour (an
   * exploration switch for symbols nobody records, e.g. NQ; such trades say `flow.source: 'estimated'`). The live
   * trader always uses 'ticks'.
   */
  footprint: 'ticks' | 'estimates';
  /**
   * Order flow: read absorption on the candle holding the extreme since the touch ('extreme', ours), or on any
   * candle at the level since the touch that price has not gone past since ('zone', his "at the level").
   */
  absorbAt: 'extreme' | 'zone';
  /**
   * Which zone is the location: his 0.705–0.886, or the "dark pool decoder" stand-in (0.62–0.81 of the leg, fitted
   * to his screen, see `DECODER_LEVELS`). Either way a close past the far edge cancels it.
   */
  zone: 'fib' | 'decoder';
  /**
   * Gamma (needs recorded snapshots, `opts.gamma`): 'levels' (default, fixed on the chart and the service since
   * 2026-11-29) trades as he does (see the header); 'off' is context only: it labels trades and the
   * checklist with the regime and the levels nearby and decides nothing; 'targets' takes profit at the next gamma
   * level (any level in positive gamma, a major one in negative) and manages tighter in positive gamma; 'levels' also
   * trades at the HVL, C1, P1 and stacked strikes. See the header.
   */
  gamma: 'off' | 'targets' | 'levels';
  /** Which options the regime and levels are read from: the nearest expiry (his screen: 0 DTE) or every expiry recorded. */
  gammaScope: GammaScope;
  /** `gamma: 'levels'`: a level's zone is this × ATR 14 either side of it; a close beyond the far side cancels it. OUR number. */
  gammaBand: number;
  /** Levels and targets only use a snapshot at most this many minutes old (his levels move during the day). OUR number. */
  gammaFresh: number;
  /** A strike is "stacked" (a location and a major target) with this many TanukiTrade labels; his examples have 4 and 5. */
  gammaStack: number;
  /**
   * A trade at a level (gamma or previous-session) against the 4h trend:
   * - 'block' (default since 2026-11-30): the course rule "never against the bias at any level" [S 1:21, 1:57, 2:04].
   * - 'extremes' (2026-12-18, the course's reversal-in-a-trend rule [S 1:05:06–1:05:47]: "only valid at higher time
   *   frame extremes, after an extended move relative to the session, with clear acceptance failure"), as in his two
   *   live days: on 28 Apr he bought the put wall after a 470-point drop [S 3:40–3:44]; on 18 May, with the higher
   *   time frame "still bullish", he shorted the HVL when buyers failed to reclaim it [S 3:30–3:40]. So a counter-trend
   *   trade is taken at the HVL (the day's decision level), or at a wall / previous-session high, low or value edge once
   *   the day has moved at least `counterMove` × a normal day's move that way. Never at pPOC (the middle of value).
   *   The footprint confirmation is the acceptance failure, as for every trade.
   * - 'warn': any level (the engine before 2026-11-30).
   */
  gammaCounter: 'block' | 'extremes' | 'warn';
  /**
   * `gammaCounter: 'extremes'`: "an extended move" = the move from the previous session's close to today's low (for a
   * long) or high (for a short) is at least this × the average of that move over the last 14 sessions. OURS, by
   * analogy with his AVR ("the average expansion"; past it he watches for exhaustion [S 1:54:37–1:55:07]), which needs
   * an overnight session NSE does not have.
   */
  counterMove: number;
  /**
   * `gammaCounter: 'extremes'`: what today's move is compared with. All OURS (he gives no number):
   * - 'side' (default, as before): the average of the same one-sided move over the last 14 sessions. That average
   *   counts the sessions that went the other way too, so it is about half a full day's range: on 621 NQ sessions
   *   40% dropped at least 1× it, and his 28 Apr example was 3.2×.
   * - 'adr': the average high-low range of the last 14 sessions (the usual "average daily range").
   * - 'rank': the share of the last 40 sessions (at least 10) whose move that way was smaller than today's; it passes
   *   at `counterRank` or more, and `counterMove` is not used.
   */
  counterMeasure: 'side' | 'adr' | 'rank';
  /**
   * `gammaCounter: 'extremes'`: where the move is measured from: 'close' = the previous session's close (default, as
   * before; counts the opening gap), 'open' = today's open, 'extreme' = the day's high before its low for a drop
   * (the low before its high for a rally), which is how he words it ("after a 470-point drop"). OURS.
   */
  counterAnchor: 'close' | 'open' | 'extreme';
  /** `counterMeasure: 'rank'`: today's move must be larger than this share (0–1) of recent sessions'. OUR number. */
  counterRank: number;
  /**
   * His "one or two key levels" planned before the open: each session, the first fresh snapshot picks this many major
   * levels (most labels first, then nearest to price) and only those are gamma locations that day. 0 = every major
   * level all day (before 2026-11-30). The count is his ("one or two"); the ranking is OURS.
   */
  gammaPlan: number;
  /**
   * Target from a gamma-level zone in POSITIVE gamma: 'first' (default since 2026-11-30, his "take profit quickly")
   * the first level of any kind past the entry; 'major' (before) the next major level, as in negative gamma.
   */
  gammaPositiveTarget: 'first' | 'major';
  /**
   * A gamma level past the entry, but too near to pay `minRR`: 'skip' (default since 2026-12-22) it is not the target;
   * the next level that pays is, else the zone's own target. 'refuse' (before, and the live trader) it is the target,
   * so reward ÷ risk refuses the trade, even with a fixed `targetR` that never uses the level. He names no such refusal;
   * both are OURS. A zone whose own target is too near is still refused. Chart only.
   */
  gammaNearLevel: 'skip' | 'refuse';
  /**
   * The gamma flip (HVL) is always one of the day's `gammaPlan` levels, the rest ranked as before. It is one of his
   * three key levels (`luMedeeFVug` 14:36) and "the most key decision area today" on 18 May, but it carries no labels, so
   * the ranking by labels all but never picks it. It moves through the day and its zone follows it until touched. Which
   * of his levels make the day's one or two is OURS either way. Default false (the ranking alone, as before).
   */
  gammaPlanHvl: boolean;
  /**
   * Dead strikes: a gamma level whose strike has under this share of the busiest strike's open interest OR of its
   * volume is ignored (location, target, a wall's wider zone) for as long as that holds. 0 = every level counts.
   * Ignoring it outright is OURS and stricter than his "we have to take that into account". The
   * rule is his (`luMedeeFVug` 12:14–13:42: "thin open interest or volume at that node"); the number is OURS
   * (`deadStrike`). The day's plan (`gammaPlan`) looks at open interest only, also OURS: it is made minutes after the
   * open, and a level that is quiet then may be busy when price gets there, which is when he looks at it. Default 0.1:
   * on eight NSE chains on 22 Dec 2026 it left every C1, P1 and stacked strike in. Snapshots recorded before
   * 2026-12-22 have no sizes: nothing is dead in them.
   */
  gammaDeadShare: number;
  /**
   * `runner` for a trade confirmed in POSITIVE gamma (fresh snapshot). "Quicker" as "at the target" is OURS: he also
   * says "more inclined to be prepared to trail my stop" there, for which see `trail` and `gammaBreakeven`. false (default since 2026-12-22): no runner, it
   * exits at its target: "we're in a positive gamma environment … I'm more inclined to take profits quicker"
   * (`luMedeeFVug` 33:23); in negative gamma he is "more inclined to actually hold that trade" (33:55), so the runner
   * stays. true: the runner ignores gamma (before). Without a fresh snapshot the runner runs as set.
   */
  gammaPositiveRunner: boolean;
  /**
   * The previous session's levels as locations of their own (channel videos read 2026-12-08: `k41nIqVZaTg` 10:04
   * "previous day high/low", `0xc6IzoJ_Nc` 15:51 the prior session's POC and value area marked before the open,
   * `eFWFD_fpW1Q` 12:13 hold above prior value / sellers fail to reclaim it). 'on': PDH, PDL, and the previous session's
   * VAH, POC and VAL are zones like a gamma level: the band is `gammaBand` × ATR either side, the side price is on
   * decides the idea (above = long if sellers fail there), a close through the band cancels it, and the target is the
   * next of these levels past the entry, else today's high / low so far (OURS). 'off' (default) = not locations.
   */
  sessionLevels: 'off' | 'on';
  /**
   * Weekly value-area levels as locations (2026-12-20). His words: the condensed course (`WEHgjZhg5bI` 19:45, 20:28)
   * puts "the weekly value area high" and the 0DTE call wall inside premium as "levels that are beginning to stack"
   * ("location within location"), and builds the map from "the volume profile levels for the electronic trading hours,
   * the regular trading hours, the composite of the past 30 days, and the weekly profiles" (20:50–21:07, 23:50). In
   * "Order Flow + DeepCharts" (`KYzWjSurVqE`) the profile on the right "is the weekly volume profile … where weekly
   * value area high is sitting, where the POC is sitting, and … weekly value area low … this is a developing profile.
   * It's the profile for this week" (2:01–2:18); his one level for the day, marked before the open, is the weekly VAH
   * (6:34–9:01): "we'd want us to stay above weekly value area high … if we … can't actually hold outside of weekly
   * value area high … we come back into the value area where we've been building value all week" (7:37–8:10). The
   * footprint decides (buyers stepped in at it and failed: he shorted, 11:32; that is `levelFailure`), target ~1:1
   * on a funded account (12:09).
   * 'developing' (his DeepCharts profile): the current week's FINISHED sessions before today, as his profile stood at
   * the open (no look-ahead: nothing after the open is ever in it; NQ's week starts on Sunday evening and holds the
   * overnight session at 09:30 ET, as his does); with nothing finished yet (NSE's Monday), the last finished week (OURS). 'last': the last finished week (a week = `VM_WEEK_SESSIONS`, 3, full sessions,
   * OURS, as `valueMigration` uses). Either way wVAH, wPOC and wVAL are zones as a previous-session level (`gammaBand`
   * × ATR either side, OURS), the side price is on decides the idea (above = long if sellers fail there), a close
   * through the band cancels it. Target (OURS: his is "back into the value area" / 1:1): the next weekly level past
   * the entry, else as a previous-session level (the next of those, else today's high / low so far).
   * 'off' (default, and any preset or trader control without the key) = not read, trades exactly as before. Chart only.
   */
  weeklyLevels: WeeklyMode;
  /**
   * Broken equal highs retested from above (`k41nIqVZaTg` 18:53–22:57, his second absorption example, 15-minute chart):
   * "our area of interest … are these equal highs that was acting as a resistance and we eventually broke through and we
   * are looking to see if price comes down and respects this". A long location only (he shows no broken equal lows).
   * HIS, from his words and the frames at 18:53–22:22 (NQ, 25 Mar 2025): one line at 20,372 across the peaks of the
   * day before and the night, on the 15-minute chart; it runs along the tops of the candle BODIES (about 20,371, 20,374,
   * 20,367, 20,372 and 20,368), while wicks reach 20,381, 20,392 and 20,410 through it without counting as the break; price
   * then closes above, runs to 20,448, comes back, and "sellers try and push past this area but they can't"; the target
   * is the high made since the break ("these highs up here or London highs"), "at least a one to two".
   * OURS (`brokenEqualHighs`): two peaks are enough; a peak = a body top not passed by the `EQH_SWING` candles either
   * side; equal = within `EQH_TOL` × the average 15-minute range; `EQH_PULLBACK` × that range of pull-back between two
   * peaks; broken = a 15-minute close past that tolerance; both peaks in today's or the previous session; the zone is
   * their average ± `gammaBand` × ATR, armed once price is above it; a 15-minute close back below the peaks ends the
   * level, as does the shared close-through-the-band cancel, for good (it would need a new break).
   * How the trade is taken: `eqhTrade`. false (default, and any preset or trader control without the key) = not read,
   * trades exactly as before. Chart only.
   */
  equalHighs: boolean;
  /**
   * The 30-day composite profile's value-area high and low as locations (2026-12-22).
   * HIS: inside the ~200-point premium zone he looks for "location within location or finer levels", and that "is when I
   * start looking at the volume profile levels for the electronic trading hours, the regular trading hours, the
   * composite of the past 30 days, and the weekly profiles … we begin to mark these levels out" (`WEHgjZhg5bI`
   * 20:28–21:15). It is "a composite profile that looks over the past 30 days" (`eFWFD_fpW1Q` 10:48; also 21:30 of the
   * course). On his chart of 28 Oct 2026 (frame 21:36) it holds every session, overnight and regular: POC about
   * 29,840, value about 29,000–30,830; our NQ bars up to the same minute (30 calendar days, 70 %, 200 rows) give 29,835
   * and 29,000–30,815. A two-humped month is unstable: the same read at that morning's 09:30 is 30,637 and 29,789–31,617.
   * One entry at a composite edge is shown (corrected 2026-12-31; this said there was none): the short of 2 Sep 2026 at the
   * composite's VAL where it met the VAH of the regular session before (`A9EfGw52UvI` 4:06–6:12, 13:12), see
   * `compositeMeet`. No entry at a composite edge on its own. In another trade the VAH is friction: long from
   * 28,040–28,080 on 31 Jul 2026, "we're approaching basically the composite profile value area high. So, I need to be
   * careful … I trail the stop right below the open of this one minute candle" (`GfyeI6OozqA` 13:58–14:13). The POC and
   * its high-volume node are context: "all the business is being done in this area" (`eFWFD_fpW1Q` 10:56–11:13), hence
   * `compositePoc`, off.
   * OURS (`compositeLevelsAt`): trading an edge on its own, the long from above (he shows the short from below, buyers
   * failing), the band (`gammaBand` × ATR), a close through the band cancelling it, sessions
   * finished before today only (his includes today so far; NQ adds the overnight at 09:30 ET), at least
   * `COMPOSITE_MIN_SESSIONS` sessions, and the target of a level traded on its own: the nearer of the next composite
   * level and a previous-session level's target. Inside the Fib zone the target is the leg's end, as for every nested level.
   * false (default, and any preset or trader control without the key) = not read, trades exactly as before. Chart only.
   */
  compositeLevels: boolean;
  /**
   * `compositeLevels`: its POC is a location too. false (default): he only uses it as context and never trades from it.
   * It is still a target for the other two.
   */
  compositePoc: boolean;
  /**
   * `compositeLevels`: only where an edge of the composite's value area nearly meets one of the previous session's, as one
   * zone (2026-12-31). HIS, one worked example (`A9EfGw52UvI`, 2 Sep 2026): "a level between 29,217 and 29,177 … we had
   * the prior RTH value area high … we also had value area low of the composite profile … they're basically right next to
   * each other" (4:06–5:23), marked before the regular session. Up into it and failing = back to where value was built;
   * accepted past it = open to higher value (5:23–6:12). He took the short: buyers aggressive without progress, then
   * sellers push price out of the area, "also being that this is also premium" (12:40–13:49).
   * OURS (`compositeMeetsAt`): how near is near. The number is the largest gap between the two edges, as a share of the
   * previous session's value-area height. He gives none; `COMPOSITE_MEET` (0.25) is his 40-point box over that session's
   * height of about 158 points (our hourly NQ bars), and what `valueStackSpread` uses. Also ours: any pair of value edges
   * (he shows composite low with session high), both directions, the zone from edge to edge but never thinner than a single
   * level's band, and a close through it cancelling it. The previous session is the regular one, on NQ too
   * (09:30–16:00). The POC is no edge, so `compositePoc` adds nothing here; `compositeRequireOutside` is not asked, since
   * the zone sits on that session's value edge. The accepted-past-it trade is not built.
   * 0 (default, and any preset without the key or with a stray value) = every composite edge on its own, as before.
   */
  compositeMeet: number;
  /**
   * The levels of a market that trades around the clock, as locations (2026-12-24): high and low of the Asia, London and
   * overnight sessions, the overnight value area, and the value area of the regular session before (09:30–16:00 New York).
   * HIS list for location (`gsRDKji_1yU` 12:44, `WEHgjZhg5bI` 20:50). `sessionLevels` cannot give them: on NQ its
   * "previous session" is the whole 23-hour day. Read once, at the day session's open, from finished candles
   * (`usSessionLevelsAt`), so nothing is traded at them before 09:30.
   * Does nothing on NSE, which has no overnight session (`arMarket().hasAsia`). A US stock has no Asia or London session:
   * with extended hours its "overnight" is the pre-market, without them only the regular session's value area is left.
   * OURS: the session hours (read off his charts, the boxes the chart draws), trading each level from both sides with the
   * band, cancel rule and footprint of a previous-session level, and the target (`markedTarget`).
   * false (default, and any preset or trader control without the key) = not read, trades exactly as before. Chart only.
   */
  usSessionLevels: boolean;
  /**
   * Older highs and lows as locations, on every market (2026-12-24): the nearest untaken high above and low below the open
   * on the weekly, daily and 4-hour chart. HIS: he marks them before every week (`5BVfxjVlwvc` 4:21, `QXMq5b1jVzs`
   * 11:41). OURS: taking trades at them (he uses them as the week's areas and targets), what counts as a high (`oldLevelsAt`: he
   * never says how large it must be), and the rest as for `usSessionLevels`. They are targets only for each other. Read once a day: at the session's open, on a market with an overnight session at 09:30 New York.
   * false (default, and any preset or trader control without the key) = not read, trades exactly as before. Chart only.
   */
  oldLevels: boolean;
  /**
   * How a trade at broken equal highs (`equalHighs`) is taken. 'k41n' (default, and a missing key): his, from the same
   * example (`k41nIqVZaTg` 19:19–22:57, re-read 2026-12-22):
   * - absorption candle at the level: "the POC when this candle closed is below the body of the candle" (19:44), on the
   *   bid (frame 20:00: 1K × 987, the row just above his line), the POC row itself in the zone;
   * - delta flip "from a negative 2,000 … to a positive 2,000" on that candle (19:53–20:07), or on the next one, which
   *   closes green without breaking it ("in the previous example … the candle following the absorption candle");
   * - a buy limit just above the POC, waiting for price "to come down and tag us" (20:15): the top of its row;
   * - stop "right below the absorption candle" (20:21, 20:52), the usual `stopBuffer` below it;
   * - target the high made since the break ("these highs up here or London highs", 20:21), "at least a one to two"
   *   (20:52): nearer than 2R = no trade. `minRR`, `targetR` and `entryWait` are not used;
   * - held to the target or the stop: breakeven and trailing are "however you like" and "there was no need" (21:47,
   *   22:18), so none; no runner ("full TP").
   * The candle is the chart's: his is the 15-minute one, and a 3-minute one "did the exact same thing" (23:36).
   * OURS: the zone's width, one footprint row for "just above", the order ends at the flat time, the flip candle is the
   * next one, and refusing a high nearer than 2R rather than aiming past it.
   * 'strategy': like every location (`flowRule`, `entry`, `targetR` / `minRR`, the stop below the low since the touch).
   */
  eqhTrade: EqhTrade;
  /**
   * Value migration (2026-12-19, `eFWFD_fpW1Q` 10:02–13:16: "the first thing that we're looking at is where is value
   * and how is it moving … value up structure, value down structure, value moving sideways"). THE READ is his:
   * read before each session from finished sessions only (`valueMigrationAt`): the weekly value areas (his four boxed
   * weeks plus the week in progress) and the last two full sessions' value areas, each pair stepping up, stepping down
   * or overlapping (sideways: any shared price, as in his frame at 11:37), with the 30-day composite as context. In
   * the video it is a higher-time-frame BIAS (22:59 "understand value migration in higher time frame bias") and one
   * of the levels he stacks for confluence (14:51–15:05, 17:04); he never makes it a location of its own.
   * WHAT THIS SWITCH DOES WITH IT IS OURS (the operator's choice, 2026-12-19): when value is stepping up, the top of
   * the previous session's value area (pVAH) is a long location while price is above it (his "hold above prior
   * value … sellers fail to reclaim back into prior value", 12:44–13:07, which he says of a breakout above a cluster
   * of VAHs: `valueStack` is the closer match); when it is stepping down, the bottom (pVAL) is a short location while
   * price is below it. Sideways value adds no location.
   * The zone, cancel rule and target are those of a previous-session level (`sessionLevels`, band and target OURS).
   * Its fill filters are its own: `valueMigrationRequireStack`, and `valueMigrationRequireOutside`, which reads the
   * 30-day composite's value area (OURS; the zone always touches the previous session's value area, being its edge).
   * The sessions' step decides the direction, the weeks' step when the sessions overlap, the two disagreeing = none
   * (OURS: he gives no combination rule). The read and the 30-day composite profile's POC and value area are written
   * on the location line (context, as he uses the composite).
   * False (default) = not read, so a saved preset (and the trader's control doc, which has no such key) trades exactly
   * as before.
   */
  valueMigration: boolean;
  /**
   * How the weekly value areas are read, wherever value migration is used (`valueMigration`, `…ValueBias`, `…ValueFlip`).
   * 'pair' (default; absent or any odd value): the newest week against the one before it, and any shared price is
   * sideways. That is his 26 Sep 2026 chart only. On two later charts his weeks overlap and he still calls value lower:
   * `WEHgjZhg5bI` 21:37 (8 Nov; neighbours share 41 % and 25 % of the narrower week) and `4m4htKEe5jc` 3:10 (22 Nov;
   * 92 % and 55 %). No percentage separates them from the sideways month (`eFWFD_fpW1Q` 11:13; 22 %, 50 %, 99 %).
   * 'run': a newest week that shares no price with the one before it decides, as in 'pair' (`eFWFD_fpW1Q` 11:45: sideways
   * weeks, then the week that makes the move up). When those two overlap, the last `VM_RUN_WEEKS` finished weeks do: both
   * edges lower at every step = down, both higher = up, anything else = sideways (`weekRun`).
   * OURS: the both-edges test and the three weeks (both charts show three finished weeks; he reads them by eye and gives
   * no number). How sessions and weeks are combined is unchanged (`migrationBias`). Chart only.
   */
  valueWeeks: ValueWeeksMode;
  /**
   * Value migration as a BIAS (2026-12-19), which is how he uses it: "understand value migration in higher time frame
   * bias" (`eFWFD_fpW1Q` 22:59), one read among the levels he stacks (14:51–15:05, 17:04). The same read as
   * `valueMigration` (weekly + session value areas, up / down / sideways), set per location, as the fill filters are:
   * `fibValueBias` (Fib zones), `gammaValueBias`, `sessionValueBias` (previous-session levels), `valueStackValueBias`,
   * `ibValueBias` (first-hour range). A trade whose direction goes against the read (a long while value steps down, a
   * short while it steps up) is the "against value" trade.
   * 'off' (default): not read, so a saved preset (and the trader's control doc, which has no such key) trades exactly as
   * before. 'tag': trades are unchanged and carry `valueBias` ('with' / 'against'), shown beside the location. 'block':
   * an against-value trade is refused (`RefusalKey` 'value'). Sideways value tags and blocks nothing. The value-migration
   * location has none: it only ever points with the read. OURS: one setting per location (his read is one for his whole
   * map) and blocking (he gives no rule for refusing trades by it: "reacting to what we're seeing, not necessarily
   * predicting", 17:36). The read is the morning one unless the location's `…ValueFlip` is on. Chart only.
   */
  fibValueBias: ValueBiasMode;
  gammaValueBias: ValueBiasMode;
  sessionValueBias: ValueBiasMode;
  valueStackValueBias: ValueBiasMode;
  ibValueBias: ValueBiasMode;
  /**
   * His condition after a break higher (`eFWFD_fpW1Q` 12:44–13:07, the same idea at 6:02–6:47): "if we are going to be
   * successful in searching for value higher … then we would realistically want to hold above prior value. In the
   * event that we actually accept below prior value and we build value down here, we build participation down here,
   * then we may consolidate or we may even move lower." He says it of a LOCATION ("that's how the location is
   * determined using volume profiles", 13:16), the multi-session ceiling price has just broken (5:45–6:02: the VAHs of
   * several sessions), not of the morning bias. On: from `VM_FLIP_MINUTES` into the session, the first candle whose
   * close sees today's developing POC (where today's volume has built, from its finished candles) at or below the
   * previous session's VAH turns a value-up read sideways to the session's end (he gives no way back); a value-down
   * read, the POC at or above the previous session's VAL (the mirror: OURS, he shows only the move up). Sideways = the
   * bias tags and blocks nothing; the value-migration location adds no new zone and refuses a confirmed one.
   * OURS: the POC as "built value", the previous session's value area as "prior value", the 30-minute wait, the mirror,
   * and applying it to the bias (his use is the location's). One switch per location, as the bias is: `fibValueFlip`,
   * `gammaValueFlip`, `sessionValueFlip`, `valueStackValueFlip`, `ibValueFlip`, and `valueMigrationFlip` for the
   * value-migration location.
   * False (default) = the morning read all session, as before. Chart only.
   */
  fibValueFlip: boolean;
  gammaValueFlip: boolean;
  sessionValueFlip: boolean;
  valueStackValueFlip: boolean;
  ibValueFlip: boolean;
  valueMigrationFlip: boolean;
  /**
   * Stacked value-area highs / lows as a location (2026-12-19; `eFWFD_fpW1Q` 5:45–9:53 and 11:54–13:24,
   * `XEQGkLfirgo` 9:36–11:52). His words: "value area high of the regular trading hours … of the extended trading
   * hours … then the following day, value area high of the prior RTH"; "we created a ceiling here over multiple
   * sessions that are clustering around the same area … over the past three sessions … we were having trouble breaking
   * above it"; then price breaks through, and "we should be trying to hold above it … sellers fail to reclaim back
   * into prior value"; "in the event that we actually accept below prior value … we may consolidate or even move
   * lower". On his chart (frame 12:18) the location is a BOX drawn around the clustered highs, 30,795.00–30,822.25.
   * His two examples: `eFWFD` — the overnight session broke above the ceiling, then price comes back down to it and
   * sellers fail to get back below it ("the candle closes above", 8:38; the footprint he shows is an illustration, "a
   * little bit higher up than what I'm pointing at", 13:16); `XEQ` (his real trade, 13 Aug, frame 11:12) — box
   * 29,900–29,950, price rose into it overnight and opened right at it; the 5-minute opening candle opened 29,912, sold
   * off to 29,863 and closed 29,947; long 29,901.75, stop 29,861.50, and only then did price push above the area
   * (11:41). Both are longs; he never shows a floor or a short.
   * True: read before each session (`valueStackAt`). When the value-area highs of the last `VS_SESSIONS` (3) full
   * sessions cluster, the box from the lowest to the highest of them, as he draws it, is the ceiling. It is a LONG
   * location from the open when the session opens at or above the box's bottom (the opening candle can be the touch),
   * else once a candle closes there (price has come up to the ceiling, or has broken through it); price trading in the
   * box is the touch; the footprint confirms sellers failing, as at every location; a candle closing below the box
   * cancels it ("back below that ceiling"; ONE close is OURS: he says "accept below prior value and … build value down
   * here", 12:59), and a later close back at or above its bottom makes it a location again (`legTrades`).
   * His stack is the three sessions BEFORE the session that broke out ("the past three sessions before last night's
   * overnight session"), so when the last three do not cluster, the three before the previous session are read, and
   * used when that previous session closed at or above their box (it was his overnight session: OURS, NSE has none).
   * The target is the monthly ceiling past the entry (`XEQ` 9:59 "a monthly ceiling target … around 30,100"), read
   * here as the high of the last 30 days' sessions (OURS: he does not say how it is built); when price is already past
   * it, the next previous-session level, else today's high. With `valueStackInsideFib` (the default of new settings, from
   * his premium / discount videos, not from these two) the box counts only inside a Fib zone and the target is that
   * zone's leg end instead.
   * OURS: NSE has no overnight session, so his three profiles (RTH, ETH, prior RTH) are three regular sessions;
   * "clustering" = the highs lie within `VS_SPREAD` (0.25) of those sessions' average value-area height (his box is
   * 27 points against value areas about 140–245 tall). The fill filters are its own (`valueStackRequireStack`,
   * `valueStackRequireOutside`, which reads the 30-day composite's value area as for `valueMigration`).
   * False (default) = not read, so a saved preset (and the trader's control doc, which has no such key) trades exactly
   * as before.
   */
  valueStack: boolean;
  /**
   * `valueStack` tuning (all OURS except the 3: he gives no numbers, so these are the knobs for a test). The defaults
   * are the video's rule, so a preset without these keys behaves as before.
   * `valueStackSessions`: how many sessions' value-area highs must cluster (his 3).
   */
  valueStackSessions: number;
  /** How many recent sessions to pick them from: the tightest `valueStackSessions` of the last N. 0 = just the last ones (his rule). */
  valueStackLookback: number;
  /** "Clustered" = the highs lie within this share of those sessions' average value-area height (0.25). */
  valueStackSpread: number;
  /** Widen a thinner box to at least this % of the price, around its middle (0 = his exact box). */
  valueStackMinBand: number;
  /** Also read the three sessions before the previous one when it closed through their box (his overnight breakout). */
  valueStackPrior: boolean;
  /** Also read clustered value-area LOWS, a short location below a floor (our mirror: he shows only the ceiling). */
  valueStackShort: boolean;
  /**
   * Thin fair value gaps as a location (2026-12-20; `34MhSJsRF_M` "You Are Trading the Wrong Fair Value Gaps"). His
   * words: a gap is "a three candle pattern, the gap between candle one and candle three" (1:08), but most are not
   * worth trading: a high-quality one is a fast displacement where "volume is very thin within this candle … parts of
   * this candle where it looks like volume barely exists" (4:29), "a low volume node, thin participation in the move"
   * (5:38); a low-quality one has "volume … present through the entire move … two-sided participation" (6:19) and
   * "markets do not rebalance candlestick patterns, they rebalance inefficiency" (8:47). Stacked imbalances there are
   * typical but "not required" (5:05). The 50 % line (CE) "is not special on its own … it's only going to matter if it
   * actually aligns with a low volume node" (10:29): what counts is the LVN, "price might return into that low volume
   * zone" (10:05), and order flow confirms. The first gap printed in the range gets priority (`_tzRTlR0Nxs` 2:21, "the
   * first presented fair value gap … I just pay a little bit more attention to these"), and a gap price closes through
   * cancels the idea (`k41nIqVZaTg` 12:02).
   * Built here (`thinFvg`): on the chart's own candles, a gap completed by a finished candle c3 whose three candles lie
   * in today's session; it is thin when the recorded footprint of c2 (the displacement candle, data finished at c2's
   * close) has an "air pocket" inside the gap: a run of its price rows (rows it skipped counted as 0) each at most
   * `FVG_POCKET` (0.1, OURS) of the candle's busiest row. The location is that pocket (the one nearest the CE when there
   * are several), "price returning into that low volume zone": touched when price comes back to its near edge, for a
   * long in a bullish gap (a short in a bearish one); a close through the gap's far edge cancels it ("inverses this fair
   * value gap on the five minute … our trade setup is invalid", `k41n` 12:02). (First version, same day: a single-row
   * valley at `LVN_DEPTH` 0.6 of the peaks either side; it passed 59 % of all recorded gaps and would pass his own
   * low-quality example, so it was replaced.) 'first': only the first gap, either way, printed after the range
   * completes (his indicator, `_tzR` 2:21; the range = the opening range `ibMinutes`, OURS for his Asia range), used only
   * when it is thin (his priority read strictly: OURS); 'all': every thin gap. A touch counts only while the thin part is
   * still thin, counting what traded there since the gap ("if price already traded heavily there … no mechanical basis
   * for a rejection", 34Mh 9:34): else the gap is 'filled'. A later return is still watched (no first-touch rule in
   * 34Mh; "price has been using it", `_tzR` 8:24; `raCTiS4RNno` 18:12 says the same of stacked-imbalance areas, not
   * gaps), the gap re-arms like a level up to `legTrades` trades, and it lives on across sessions until it is cancelled, filled or
   * used ("price has been using it" all month, `_tzR` 8:24; the k41n gap was made at 13:55 and traded the next session,
   * 10:04; since 2026-12-21): a touch from the last session ends at the new session's start, as the week range's does.
   * He gives no age limit, so there is none.
   * OURS: the target (he gives none) is the move's extreme since the gap formed, else a previous-session level's target;
   * a gap needs a tick footprint (no footprint = not judged, not a location; a later candle in the thin part without one
   * ends it, since its thinness can no longer be read); not
   * nested in a Fib zone; `fvgRequireOutside` reads the previous session's value area.
   * 'off' (default, and any preset without the key) = not read, so saved presets and the trader trade exactly as before.
   */
  fvg: FvgMode;
  /** Thin FVGs (`fvg`): the zone must sit outside the previous session's value area. */
  fvgRequireOutside: boolean;
  /** Thin FVGs (`fvg`): the fill must sit in a same-side stacked-imbalance zone. */
  fvgRequireStack: boolean;
  /** Thin FVGs (`fvg`): the stacked-imbalance ratio its fill filter reads; 0 = `stackRatio`. */
  fvgFillRatio: number;
  /**
   * How a trade at a thin FVG is taken. 'strategy' (default, and any other value): like every location (`flowRule`,
   * `entry`, `targetR` / `minRR`, the stop below the extreme since the touch). 'k41n': his FVG entry model from
   * `k41nIqVZaTg` (10:04–18:30, read 2026-12-21):
   * - absorption candle in the gap: "the POC to be in the wick below the close of the candle" and "on the bid or the
   *   left side" for a long (above the body, on the ask, for a short) (10:50–11:14), the POC itself inside the gap
   *   ("absorbed by the buyers somewhere in this area", 11:54); its colour is not a condition (his is red, 13:38);
   * - delta flip: "the Delta goes from being in the negative … to being in the positive" (11:22): the next candle closes
   *   green with positive delta (13:30–13:55), or the absorption candle itself flipped it from the candle before
   *   (19:44–20:07); the flip candle may not break the absorption candle ("breaks past this candle … invalid", 15:16);
   * - entry: a limit "one or two points above the POC" of the absorption candle, waiting for the retest, no chasing
   *   (14:12–14:53): here the top of its POC row (the bottom for a short). It rests until the flat time, not
   *   `entryWait` candles: he gives no limit ("we need to be patient") and was filled 4 candles after the flip;
   * - stop "right below the candle that we are watching" (15:32), the usual `stopBuffer` below it;
   * - target 1:2 ("we are only going to target a one to two on all these examples", 15:40): 2R, `minRR` / `targetR`
   *   not used;
   * - after the fill, buyer absorption (POC above the candle's body, on the ask, inside that gap; mirrored for a short) in an opposing gap
   *   overhead, "this fair value gap that was on the way down", moves the stop to breakeven (16:05–16:54, 18:14; frame
   *   16:41: that candle is above his trade's gap). Which gaps: opposite-direction 3-candle gaps completed after the
   *   trade's gap and before the fill, past the entry, not closed through (OURS: that window).
   * - "we just hold our trade" (18:22): no other breakeven, no trail, no runner.
   * OURS: one footprint row for "one or two points"; the order ends at the flat time; the flip candle must be
   * the next one; no size for the flip's "big difference in change".
   */
  fvgTrade: FvgTrade;
  /**
   * With `sessionLevels: 'on'`: also the previous session's low-volume nodes (LVNs) as locations (`0xc6IzoJ_Nc` 15:51,
   * "a location candidate", 13:19): every valley of its profile with a thicker peak on both sides (`lvnLevels`,
   * threshold `LVN_DEPTH` OURS), named pLVN 1, 2, … from the lowest. They are zones only, never a target (price moves
   * fast through a thin area).
   * False (default) = no LVN levels, so a saved preset behaves exactly as before.
   */
  sessionLvn: boolean;
  /**
   * The first hour's range ("initial balance", IB) as a location, OFF by default (2026-12-18, from the "boring
   * strategy" video `LfSeAMzKjwM` 10:48–17:46: the IB high, low and middle, two setups). The footprint confirms both,
   * as every trade here:
   * - failed auction: price breaks outside the IB, cannot hold, and the confirming candle closes back inside; long at
   *   the IB low / short at the IB high, the target is the IB middle. The zone is the area just outside the edge, as
   *   deep as half the IB's range (OURS): a close past that is a real breakout and cancels the idea;
   * - continuation: the first hour trended (closed in the top or bottom third of its range, OURS), price pulls back to
   *   the IB middle; trade the way the hour went, the target is the far edge. The band is `gammaBand` × ATR.
   * The 4h environment rules apply as for every level (`gammaCounter`, `sideways`).
   */
  ibLevels: boolean;
  /** Minutes in the initial balance: 60 in the video (09:15–10:15 on NSE). */
  ibMinutes: number;
  /**
   * IB continuation: the session VWAP (anchored at the open) must sit near the IB middle, within a quarter of the IB's
   * range (OURS). Her "extra layer of confluence"; off by default, since she also takes the trade without it.
   */
  ibVwap: boolean;
  /**
   * Where the previous session's value area (pVAH, pPOC, pVAL) comes from. 'candles' (default): its 5-minute candles,
   * each candle's volume spread evenly over its range (the same on the chart, the trader and the replay). 'ticks':
   * the volume that really traded at each price, from recorded ticks (`tickSessionProfile`); a session the ticks
   * do not cover (under 70 % of its candles) falls back to the candles, and the level's name says which was used.
   * PDH and PDL are the same either way.
   */
  sessionProfile: 'candles' | 'ticks';
  /**
   * Legs may not cross an overnight gap: a leg starts at the extreme of its end swing's own session
   * (`sessionAnchoredFrom`). OUR adaptation, on by default where the market closes overnight (NSE).
   */
  sessionLegs: boolean;
  /**
   * How the 1h trend is read: 'swings' = up / down / unclear from the latest swing high and low (`swingTrend`);
   * 'break' = the older break-of-structure rule (`structureTrend`), which flips straight between up and down.
   */
  trendRule: 'swings' | 'break';
  /**
   * How the environment is read: 'structure' = 4h swings (trending / sideways) plus the last day's range (choppy),
   * his step 1a/1b; 'efficiency' = the older net-move ÷ path-length read on `envWindow` 1h and `envWindow4h` 4h candles.
   */
  envRule: 'structure' | 'efficiency';
  /**
   * Multi-timeframe bias (2026-12-22; `pAtJqUhTb5g`, his free "MTF Sentiment Pro" script): a weighted vote of EMA, OBV,
   * MACD, Bollinger Bands, RSI, VWAP and price action on 5m / 15m / 30m (lower, 2 of 3) and 1h / 4h / day / week
   * (higher, 3 of 4). "I'm basically looking for the lower time frame and higher time frame overall sentiments to align
   * and then I'm looking for an entry" (13:30). It gives a direction, not a price, so it is part of the market read and
   * applies to every location. The votes, weights and where his script differs from his words: `mtf-sentiment.ts`.
   * 'off' (default): not read, so settings without the key trade exactly as before. 'tag': trades are unchanged and
   * carry `mtfBias`. 'block': a trade is refused (`RefusalKey` 'mtf') unless both groups point its way. OURS: a hard
   * refusal, since he calls the other side "lower probabilities" (3:26–3:44), then "you don't really want to be
   * looking at long positions" (12:18). His exit when the sentiment flips (12:41–13:06, 13:44) is not built. Chart only.
   */
  mtfBias: MtfBiasMode;
  /**
   * Structure rule, how choppy is read: 'hour' = the last hour's range AND volume against the usual for that hour of
   * the day (`chopReads`; his "tight … slow tape", read on the session being traded); 'day' = the older rule, the
   * last trading day's range against a normal day's (`dayRangeRatio`), which describes yesterday; 'index' = the
   * Choppiness Index of the chart's last 14 candles (`chopIndex`), an outside measure to try against ours.
   */
  chopRule: 'hour' | 'day' | 'index';
  /**
   * `chopRule: 'index'`: choppy (no trade) when the Choppiness Index of the chart's last 14 candles is at or above
   * this. 61.8 is the indicator's usual level (a convention, not a measured constant). An outside measure, not his.
   */
  chopIndex: number;
  /** Structure rule: choppy (no trade) when the range is below this × the usual (the hour's, or a normal day's). */
  compress: number;
  /**
   * `chopRule: 'hour'`: choppy also needs the last hour's volume below this × the usual for that hour. OUR number
   * (0.8, the lower of the two `minVolume` levels tried on 2026-11-27). 0 = a tight range alone is choppy; so is a
   * day with too few earlier days to compare volume with.
   */
  chopVolume: number;
  /**
   * Structure rule: a close past the last 4h swing keeps its read until a later swing is confirmed or a candle
   * closes past the opposite swing. Off = the read lapses on the next candle that closes back inside (the older rule).
   */
  breakHolds: boolean;
  /**
   * Structure rule: swing highs (lows) within this × ATR of each other are equal, not higher or lower, so they read
   * sideways. OUR number, the same 0.25 a close must clear a swing by. 0 = a one-tick difference counts (older rule).
   */
  equalSwings: number;
  /**
   * His "low participation … slow tape, thin liquidity": no trade when the last 30 minutes traded less than this ×
   * the usual volume for that time of day (`relativeVolume`, median of up to 20 earlier days). OUR number; he gives
   * none. 0 = off (default).
   */
  minVolume: number;
  /**
   * A sideways (rotation) environment: no trade ('block', default since 2026-11-30: no trade without a trend), or only
   * a warning ('warn', before: fade the range's edge). Applies to Fib zones and gamma levels alike.
   * 'edges' (2026-12-18, structure read only): his "fade the extremes" made a rule. A gamma or previous-session level
   * is traded while the structure timeframe is sideways only when it sits at the edge of that range: a long in the
   * lowest `edgeShare` of the span between the latest swing low and swing high (or below it), a short in the highest.
   * Fib zones still need a trend, and so does everything under the older efficiency read. The share is OURS.
   */
  sideways: 'block' | 'edges' | 'warn';
  /** `sideways: 'edges'`: the share of the sideways range that counts as its edge, from each end. OUR number. */
  edgeShare: number;
  /**
   * Show the first hour's range (`ibMinutes`) next to the usual for the last 20 sessions on the environment line. Words
   * only, it refuses nothing. Dalton: a narrow first hour is easily broken, a wide one tends to hold the day's range;
   * under 0.75× and over 1.25× are OUR cut-offs for those two words.
   */
  ibRead: boolean;
  /** Sideways means 1h AND 4h both read rotation ('both'), or either of them does ('either', stricter). */
  sidewaysWhen: 'both' | 'either';
  /**
   * Which leg the Fib is drawn on: 'week' = his "most active range", the highest high and lowest low of the last
   * `rangeDays` days, which also sets the trend (condensed course, 17:59); 'swing' = the latest swing leg of
   * `swingMult` × ATR in the trend's direction (4h structure, or the 1h trend with `envRule: 'efficiency'`;
   * `sessionLegs` applies only to it); 'both' (default) = watch both, trade the zone price reaches first.
   */
  range: 'week' | 'swing' | 'both';
  /** Week range: how many calendar days back it reaches (his "past week" on the hourly). */
  rangeDays: number;
  /**
   * Week range: 'swing' (his, default since 2026-12-22) = its older end is a swing high / low, kept while the 7-day
   * window cuts through the move behind it; 'window' (before; settings saved before `locVersion` 2 keep it) = the
   * extreme of exactly `rangeDays` days, which slides along a slope as days drop out. See `weekRanges` `toSwing`.
   */
  rangeAnchor: 'swing' | 'window';
  /**
   * Which swing leg is the intraday leg: 'structure' = the leg today's swings are building (internal pull-backs
   * inside it do not replace it; `structureLeg`), 'latest' = the most recent swing leg (the older rule).
   */
  legRule: 'structure' | 'latest';
  /** Week range: at most this many trades per range (he re-takes the same idea after a stop-out). */
  legTrades: number;
  /** Move the stop to the entry once a completed candle has gone this far our way (0 = never). */
  breakeven: number;
  /** … in price points (his "25 points" on NQ) or in R (multiples of the initial risk). */
  breakevenUnit: 'points' | 'R';
  /**
   * What arms breakeven: 'distance' (default), a completed candle `breakeven` points/R past the entry; 'prevCandle', a
   * completed candle after the fill that takes out the previous candle's high (long) / low (short), as Creamer does
   * ("continuation entry models" video raCTiS4RNno 13:09: "wait until we actually take the lows of the previous
   * 5-minute candle"). With 'prevCandle', `breakeven` 0 still turns breakeven off.
   */
  breakevenRule: 'distance' | 'prevCandle';
  /**
   * The breakeven stop covers the round trip's charges: entry + charges (long) / entry − charges (short), in points
   * (`opts.costPoints`), so a "breakeven" exit nets about ₹0 instead of −charges. User's ask (2026-12-04).
   */
  breakevenCosts: boolean;
  /** A profit cushion on top: the breakeven stop goes this many R past the entry (after the charges). 0 = none. */
  breakevenExtraR: number;
  /**
   * A swing leg allows one trade ('never', the default); 'breakeven' re-arms it when that trade ends at breakeven,
   * up to `legTrades` trades, as the week range and gamma levels re-arm. OURS to test (2026-12-01): he re-takes an idea
   * after a stop-out, but never says how often a swing leg can be traded.
   */
  swingRearm: 'never' | 'breakeven';
  /**
   * Positive gamma (fresh snapshot): breakeven (and so the trail) starts at this share of the usual distance; 1 = no
   * change. OUR number: he only says "trail tighter" in positive gamma, never a sooner breakeven.
   */
  gammaBreakeven: number;
  /** Trail the stop after breakeven: past each completed candle, past the last 15-minute POC, or not at all. */
  trail: 'candle' | 'poc15' | 'off';
}

/**
 * Positive gamma: the default share of the usual breakeven distance. 1 since 2026-12-01 (it was 0.5, our number):
 * the course only trails tighter in positive gamma, and the halving changed 2 of 10 positive-gamma trades by +0.07R
 * net on the recorded sessions to 1 Dec.
 */
export const POSITIVE_GAMMA_BREAKEVEN = 1;

/** His defaults (US: New York clock). For a chart, use `arStrategyDefaults(timeZone)`. */
export const AR_STRATEGY_DEFAULTS: ArStrategyCfg = {
  swingMult: 2,
  swing4hMult: 0,
  structTf: 14400,
  valueRows: 30,
  envWindow: 12,
  envWindow4h: 6,
  windowStart: 9 * 60 + 30,
  windowEnd: 16 * 60,
  flatAt: 16 * 60,
  flatExact: true,
  minRR: 1.5,
  targetR: 0,
  targetCap: false,
  nearTarget: 'off',
  stations: 'off',
  afterTarget: 'exit',
  afterTargetStop: 'entry',
  afterTargetStopR: 1,
  afterTargetTrail: 'off',
  runner: false,
  runnerLockR: 0,
  runnerTrail: 'follow',
  runnerOnTouch: false,
  runnerExtendR: 0,
  entry: 'lvn',
  entryWait: 3,
  confirmWithin: 6,
  stopBuffer: 0.1,
  // his premium / discount is outside value AND in 0.705–0.886 (`y11pylpC-5M` 4:38–7:50): required since `locVersion` 2
  requireOutsideValue: true,
  // his profile runs from the range's first swing to now, and his zone is the part of 0.705–0.886 past value (2026-12-21)
  fibValue: 'range',
  gammaRequireOutside: false,
  sessionRequireOutside: false,
  valueMigrationRequireOutside: false,
  valueStackRequireOutside: false,
  weeklyRequireOutside: false,
  eqhRequireOutside: false,
  compositeRequireOutside: false,
  sessionLvn: false,
  valueMigration: false,
  valueWeeks: 'pair',
  fibValueBias: 'off',
  gammaValueBias: 'off',
  sessionValueBias: 'off',
  valueStackValueBias: 'off',
  ibValueBias: 'off',
  ...LOCATION_TURN_DEFAULTS,
  fibValueFlip: false,
  gammaValueFlip: false,
  sessionValueFlip: false,
  valueStackValueFlip: false,
  ibValueFlip: false,
  valueMigrationFlip: false,
  valueStack: false,
  valueStackSessions: 3,
  valueStackLookback: 0,
  valueStackSpread: 0.25,
  valueStackMinBand: 0,
  valueStackPrior: true,
  valueStackShort: false,
  fvg: 'off',
  fvgRequireOutside: false,
  fvgRequireStack: false,
  fvgFillRatio: 0,
  fvgTrade: 'strategy',
  allowWarnings: true,
  requireStack: false,
  gammaRequireStack: false,
  sessionRequireStack: false,
  valueMigrationRequireStack: false,
  valueStackRequireStack: false,
  weeklyRequireStack: false,
  eqhRequireStack: false,
  compositeRequireStack: false,
  ibRequireStack: false,
  absorbVol: 1.5,
  flipShare: 0.1,
  flowRule: 'tree',
  flipVsAgg: 0,
  flipPastAgg: false,
  rangeShare: 0.25,
  rangePast: false,
  rangeLeaves: false,
  rangeEffort: false,
  rangeWick: false,
  rangeLastPush: false,
  dropSpreadVolume: true,
  fullTicks: true,
  oneCandle: false,
  range2Share: 0.25,
  range2Move: 0.5,
  range2Entry: 'entry',
  levelFailure: false,
  levelFailureKey: false,
  continuation: 'off',
  contRows: 3,
  contClose: 0.7,
  contWithin: 1,
  contEntry: 'close',
  contHold: 'stack',
  contSignal: 'stack',
  contBigX: 20,
  stackRatio: 3,
  fibFillRatio: 0,
  gammaFillRatio: 0,
  sessionFillRatio: 0,
  valueMigrationFillRatio: 0,
  valueStackFillRatio: 0,
  ibFillRatio: 0,
  weeklyFillRatio: 0,
  eqhFillRatio: 0,
  compositeFillRatio: 0,
  // the Fib zone is a location by itself, and the frame for the levels inside it (y11pylpC-5M 28:19, 30:17)
  fibZones: true,
  gammaInsideFib: true,
  sessionInsideFib: true,
  valueMigrationInsideFib: true,
  valueStackInsideFib: true,
  ibInsideFib: true,
  weeklyInsideFib: true,
  eqhInsideFib: false,
  compositeInsideFib: true,
  locVersion: 2,
  gammaLocations: true,
  parallelZones: false,
  allowOverlap: false,
  footprint: 'ticks',
  absorbAt: 'extreme',
  zone: 'fib',
  gamma: 'levels',
  gammaScope: 'nearest',
  gammaBand: 0.5,
  gammaFresh: 60,
  gammaStack: 4,
  gammaCounter: 'block',
  counterMove: 1,
  counterMeasure: 'side',
  counterAnchor: 'close',
  counterRank: 0.8,
  gammaPlan: 2,
  gammaPositiveTarget: 'first',
  gammaNearLevel: 'skip',
  gammaPlanHvl: false,
  gammaDeadShare: 0.1,
  gammaPositiveRunner: false,
  sessionLevels: 'off',
  weeklyLevels: 'off',
  ibLevels: false,
  equalHighs: false,
  eqhTrade: 'k41n',
  compositeLevels: false,
  compositePoc: false,
  compositeMeet: 0,
  usSessionLevels: false,
  oldLevels: false,
  ibMinutes: 60,
  ibVwap: false,
  sessionProfile: 'candles',
  sessionLegs: false,
  trendRule: 'swings',
  envRule: 'structure',
  mtfBias: 'off',
  chopRule: 'hour',
  compress: 0.6,
  chopVolume: 0.8,
  chopIndex: 61.8,
  breakHolds: true,
  equalSwings: 0.25,
  minVolume: 0,
  sideways: 'block',
  edgeShare: 0.25,
  ibRead: false,
  sidewaysWhen: 'both',
  // his "most active range" (condensed course 17:59–18:59): the week's hourly high and low; 'both' adds the latest
  // intraday swing (ours). 'week' since `locVersion` 2; settings saved before keep 'both' (`LEGACY_LOCATIONS`)
  range: 'week',
  rangeDays: 7,
  rangeAnchor: 'swing',
  legRule: 'structure',
  legTrades: 3,
  breakeven: 25,
  breakevenUnit: 'points',
  breakevenRule: 'distance',
  breakevenCosts: false,
  breakevenExtraR: 0,
  swingRearm: 'never',
  gammaBreakeven: POSITIVE_GAMMA_BREAKEVEN,
  trail: 'candle',
};

/** The location settings as they were before `locVersion` 2 (2026-12-19): Fib zones traded, every level on its own. */
export const LEGACY_LOCATIONS = {
  range: 'both',
  requireOutsideValue: false,
  fibValue: 'leg',
  rangeAnchor: 'window',
  fibZones: true,
  gammaInsideFib: false,
  sessionInsideFib: false,
  valueMigrationInsideFib: false,
  valueStackInsideFib: false,
  ibInsideFib: false,
  weeklyInsideFib: false,
  // not locations, but the same promise: settings saved before 2026-12-22 (the trader's live preset) trade as they did
  gammaDeadShare: 0,
  gammaPositiveRunner: true,
  gammaNearLevel: 'refuse',
} as const satisfies Partial<ArStrategyCfg>;

/**
 * Saved settings (a preset, a chart's settings, the trader's control) with no `locVersion` predate the nested location
 * model: each `LEGACY_LOCATIONS` key they do not set takes its old value, so they trade exactly as before. Settings
 * with a `locVersion` pass unchanged. Use it on saved settings BEFORE merging them over the defaults.
 */
export function migrateLocations<T extends Partial<ArStrategyCfg> | null | undefined>(saved: T): T {
  if (!saved || saved.locVersion != null) return saved;
  const out: Record<string, unknown> = { ...saved };
  for (const [k, v] of Object.entries(LEGACY_LOCATIONS)) if (out[k] === undefined) out[k] = v;
  return out as T;
}

/**
 * Settings about to be edited, made explicit: absent (never saved, today's defaults) → stamped `locVersion` 2;
 * saved before the nested model → its old location values written out and stamped, so it trades exactly as before;
 * already stamped → unchanged. The settings dialog writes every edit on top of this.
 */
export function stampLocations(saved: Partial<ArStrategyCfg> | null | undefined): Partial<ArStrategyCfg> {
  if (!saved) return { locVersion: AR_STRATEGY_DEFAULTS.locVersion };
  if (saved.locVersion != null) return saved;
  return { ...migrateLocations(saved), locVersion: AR_STRATEGY_DEFAULTS.locVersion };
}

/** The defaults for a chart's market: the trade window and flat time follow `arMarket`. */
export function arStrategyDefaults(timeZone: string): ArStrategyCfg {
  const m = arMarket(timeZone);
  return {
    ...AR_STRATEGY_DEFAULTS,
    windowStart: m.window.start,
    windowEnd: m.window.end,
    flatAt: m.flatAt,
    sessionLegs: !m.hasAsia,
    // NSE: "25 points" means very different things on a ₹300 stock and on NIFTY, so breakeven is in R there
    ...(m.hasAsia ? {} : { breakeven: 0.6, breakevenUnit: 'R' as const }),
  };
}

export type CheckState = 'pass' | 'warn' | 'fail' | 'wait';
/** Why an environment check is not a pass: the trend, a sideways market, a choppy day, low volume, too few candles. */
export type EnvKind = 'trend' | 'sideways' | 'choppy' | 'volume' | 'data';
export interface Check {
  state: CheckState;
  /** An environment check that did not pass: which part of it. */
  kind?: EnvKind;
  /** The whole read in one line (logs, tooltips, tests). */
  text: string;
  /** An environment check that let a trade go against the 4h trend (`gammaCounter`): why, in a few words. */
  counter?: string;
  /** Optional split of `text` for the panel: one marked line per part, then an unmarked detail line. */
  lines?: { state: CheckState; text: string }[];
  detail?: string;
}
export type StepKey = 'environment' | 'location' | 'path' | 'confirmation';
export const STEPS: { key: StepKey; label: string }[] = [
  { key: 'environment', label: 'Environment' },
  { key: 'location', label: 'Location' },
  { key: 'path', label: 'Path' },
  { key: 'confirmation', label: 'Confirmation' },
];

/** The checklist as it stood at the close of one candle. */
export interface ArRead {
  index: number;
  checks: Record<StepKey, Check>;
  /** The trade open at this candle, if any. */
  tradeId: number | null;
  /** Gamma regime at this candle's close; null without a snapshot that covers it (absent when the run had none). */
  gamma?: GammaRead | null;
  /**
   * `gammaPlan`: the session's key gamma levels (the only gamma locations that day) and the time (unix s) of the
   * candle whose snapshot picked them; absent before the session's first fresh snapshot, or with `gammaPlan: 0`.
   */
  keyLevels?: { names: string[]; time: number };
}

export interface GammaRead {
  regime: GammaRegime;
  /** TanukiTrade's four zones (the transition band around the flip); the regime itself when the snapshot has no cT / pT. */
  zone: GammaZone;
  /** The options it was read from: the nearest expiry or every expiry ('all' also when the snapshot has no nearest set). */
  scope: GammaScope;
  /** 'flip': price vs the gamma flip; 'net': no flip in range, the sign of the net GEX. */
  basis: 'flip' | 'net';
  /** The flip in chart prices, when there is one. */
  flip: number | null;
  /** When the snapshot behind it was read (unix seconds). */
  asOf: number;
}

export interface TradeGamma extends GammaRead {
  /** The leg's end: the target without the gamma rule. */
  legTarget: number;
  /** The gamma level the target moved to (`gamma: 'targets'` / 'levels'), else null. */
  level: string | null;
  /** The gamma level the trade was taken at (`gamma: 'levels'`), else null: the location was a Fib zone. */
  at: string | null;
  /** The snapshot was at most `gammaFresh` minutes old: only then are its levels used and the management tightened. */
  fresh: boolean;
}

export interface ArTrade {
  id: number;
  dir: 'long' | 'short';
  /** First candle into the zone, the confirmation candle, the fill. */
  touchIndex: number;
  confirmIndex: number;
  entryIndex: number;
  entry: number;
  stop: number;
  target: number;
  exitIndex: number | null;
  exit: number | null;
  /**
   * 'breakeven' / 'trail': stopped out after the stop was moved (`stopMoves`); 'stop': at the initial stop; 'after': at the
   * stop set at the target (`afterTarget`).
   */
  outcome: 'target' | 'stop' | 'breakeven' | 'trail' | 'after' | 'time' | 'open';
  /** `afterTarget: 'add'`: the second lot, bought (sold, for a short) at the target. It leaves with the first, at `exit`. */
  add?: { index: number; price: number };
  /** `afterTarget` 'keep' / 'add': the candle that reached the target, from which the trade has no target any more. */
  kept?: number;
  /**
   * Unix seconds of a flat-time exit made at the flat minute (`flatExact`): the exit is the close of the 1-minute candle
   * ending then. Absent for every other exit, which is at a candle (`exitIndex`).
   */
  exitAt?: number;
  /** The stop in force now (moves with breakeven and the trail); `stop` stays the initial one, which R is measured against. */
  stopNow: number;
  /** Every move of the stop: the candle whose close decided it (it applies from the next candle), the new price, why. */
  stopMoves: StopMove[];
  /** Candle at whose close the stop went to breakeven, or null. */
  breakevenAt: number | null;
  /**
   * Result in price points (positive = profit) and in R (multiples of the initial risk). Before costs. With a second lot
   * (`add`), the points of both together, so × one lot's quantity is the money.
   */
  points: number | null;
  r: number | null;
  /** Steps that only warned when the trade was taken. */
  warnings: string[];
  /**
   * The fill was inside a same-side stacked-imbalance zone ('zone'), was not ('none'), or the confirmation candle had
   * no footprint to tell ('no data'). Null when the run got no stacked-imbalance data at all.
   */
  stack: StackFlag | null;
  /** Where the order rested: mid-candle, the close, or the confirmation candle's LVN ('mid' when it had none). */
  entryRule: 'mid' | 'close' | 'lvn' | 'stack' | 'level' | 'poc';
  /** The order-flow confirmation that took the trade. */
  flow: TradeFlow | null;
  /** Gamma regime when it was confirmed; null when no snapshot covers it (or the run had none). */
  gamma: TradeGamma | null;
  /** The location it was taken at, in words: "week range …", "swing …", a gamma level or a previous-session level. */
  location?: string;
  /** Taken at a level inside a Fib zone ("location within location", `gammaInsideFib` …): that zone, in words. */
  insideFib?: string;
  /** Which technique found that location: a Fib zone (swing or week range), a gamma level or a previous-session level. */
  source?: LocationSource;
  /** Taken against the 4h trend (`gammaCounter`): the trend and why it was allowed, e.g. "4h up · at the HVL". */
  against?: string;
  /** `…ValueBias` 'tag' / 'block' (its location's): with or against the value-migration read of the day (absent: off, or value sideways). */
  valueBias?: 'with' | 'against';
  /** `mtfBias` 'tag' / 'block': the lower and higher timeframes both its way, both the other way, or disagreeing (absent: off, or no read). */
  mtfBias?: 'with' | 'against' | 'mixed';
  /** `…TrendUsed` 'tag': the share of the 4h trend's last move already given back at the confirming close (only when it counts). */
  trendUsed?: number;
  /** `…VwapSide` 'tag': the session VWAP the confirming close was on the wrong side of. */
  wrongVwap?: number;
  /** Taken at a thin fair value gap (`fvg`): the gap, its CE and the thin part, for the chart to draw. */
  fvg?: TradeFvg;
}

/** A trade's thin fair value gap: c1's index (c2 = c1 + 1, c3 = c1 + 2), the gap's edges, its CE and the air pocket. */
export interface TradeFvg {
  c1: number;
  bullish: boolean;
  top: number;
  bottom: number;
  ce: number;
  pocket: { lo: number; hi: number };
}

/** The ways the strategy finds a location (`LOCATION_SOURCES`). */
export type LocationSource = (typeof LOCATION_SOURCES)[number];

/** `weeklyLevels`: off, the developing week (his), or the last finished week. */
export type WeeklyMode = 'off' | 'developing' | 'last';
/** `weeklyLevels` as a mode: anything but 'developing' / 'last' (absent, false, an old preset) is 'off'. */
export const weeklyMode = (c: Partial<Pick<ArStrategyCfg, 'weeklyLevels'>>): WeeklyMode => (c.weeklyLevels === 'developing' || c.weeklyLevels === 'last' ? c.weeklyLevels : 'off');

/** `fvg`: off, the first gap either way after the opening range (if thin), or every thin gap. */
export type FvgMode = 'off' | 'first' | 'all';

/** `fvgTrade`: how a trade at a thin FVG is taken (see the setting). */
export type FvgTrade = 'strategy' | 'k41n';

/** `fvgTrade: 'k41n'`: his FVG target, "a one to two" (k41n 15:40). */
export const FVG_K41N_R = 2;

/** `eqhTrade`: how a trade at broken equal highs is taken (see the setting). */
export type EqhTrade = 'strategy' | 'k41n';

/** `nearTarget: 'exit'`: levels nearer than this many R are passed over. His floor, "above 1R in most cases" (XEQGkLfirgo 7:41). */
export const NEAR_TARGET_MIN_R = 1;
/** `eqhTrade: 'k41n'`: "we want to target at least a one to two" (k41n 20:52). */
export const EQH_MIN_R = 2;

export interface StopMove {
  index: number;
  price: number;
  /** 'after': set when price reached the target (`afterTarget`). */
  why: 'breakeven' | 'trail' | 'after';
}

export interface TradeFlow {
  /** Recorded ticks on both the absorption and the flip candle, else estimated from 1-minute bars. */
  source: 'ticks' | 'estimated';
  absorbIndex: number;
  /** The absorption candle's extreme: its low for a long, its high for a short. */
  absorbPrice: number;
  /** Absorption candle volume ÷ usual. */
  volRatio: number;
  /** Flip candle delta as a share of its volume, on the trade's side. */
  flipShare: number;
  /** `flowRule: 'minute'`: the 1-minute candle that turned it (its start, unix s) and its close; the trade is decided at the chart candle's close. */
  minute?: { time: number; close: number };
  /**
   * Set when the continuation entry took the trade (`cfg.continuation`): then `absorbIndex` / `absorbPrice` are the
   * stack candle and its extreme, and `stack` the stacked-imbalance band that was retested.
   */
  model?: 'continuation';
  /** The band that was retested: a stacked imbalance (`rows`), or the big trades' prices (`rows` 0, `bigVol` their volume). */
  stack?: { lo: number; hi: number; rows: number; bigVol?: number };
}

export type StackFlag = 'zone' | 'none' | 'no data';

/** A zone touch that did not become a trade, and the first reason why. */
export interface ArSkip {
  index: number;
  /** Close of that candle: where the chart marks it. */
  price: number;
  dir: 'long' | 'short';
  step: StepKey | 'entry';
  reason: string;
}

export interface ArStrategyResult {
  reads: ArRead[];
  trades: ArTrade[];
  skips: ArSkip[];
  /**
   * The pull-back / LVN order still resting after the last candle (confirmed, not filled yet), or null. Output only:
   * the live paper trader shows it as a working order.
   */
  pending?: ArPendingOrder | null;
  /** Setups the strategy watched that ended without a trade (see `ArSetupEnd`); the funnel in the tester counts them. */
  ends?: ArSetupEnd[];
}

/**
 * One setup that ended without a trade: price reached a location and the strategy watched it, then the footprint
 * never confirmed it (`flipped: false`) or something later refused it (`flipped: true`: the trend, the room to the
 * target, reward ÷ risk, a stack at the fill, the time window, or an order that never filled). Trades are the other
 * way a setup ends.
 */
/** What stopped a setup the footprint had confirmed. */
/** A location's value-migration bias (`fibValueBias` …). */
export type ValueBiasMode = 'off' | 'tag' | 'block';

/** `valueWeeks`: the weekly read, the newest pair of weeks or a run of finished weeks. */
export type ValueWeeksMode = 'pair' | 'run';
/** `mtfBias`: the multi-timeframe sentiment as a bias. */
export type MtfBiasMode = 'off' | 'tag' | 'block';
/** `mtfBias` as a mode: anything but 'tag' / 'block' (absent, an old preset) is 'off'. */
export const mtfBiasMode = (c: Partial<Pick<ArStrategyCfg, 'mtfBias'>>): MtfBiasMode => (c.mtfBias === 'tag' || c.mtfBias === 'block' ? c.mtfBias : 'off');

export type RefusalKey = EnvKind | 'value' | 'mtf' | 'used' | 'vwap' | 'location' | 'room' | 'reward' | 'stack' | 'time' | 'order' | 'busy';

export interface ArSetupEnd {
  index: number;
  dir: 'long' | 'short';
  source: LocationSource;
  /** The location in words, as a trade on it would carry them (`ArTrade.location`): one location, however often it was tested. */
  where: string;
  flipped: boolean;
  /** For a confirmed setup (`flipped`): the check that stopped it. */
  why?: RefusalKey;
  /** Its words, as the checklist put them (when there are any beyond `why`). */
  note?: string;
}

export interface ArPendingOrder {
  dir: 'long' | 'short';
  limit: number;
  stop: number;
  target: number;
  confirmIndex: number;
  /** Last candle the order may fill on; it is cancelled after that one. */
  until: number;
  rule: ArTrade['entryRule'];
  warnings: string[];
  /** The order-flow confirmation, as the trade will carry it once filled (so an order that never fills keeps it too). */
  flow: TradeFlow | null;
  /** Gamma regime when it was confirmed, as the trade will carry it; null when no snapshot covers it. */
  gamma: TradeGamma | null;
}

interface Leg {
  key: string;
  from: Pivot;
  to: Pivot;
  dir: 'up' | 'down';
  zoneNear: number; // 0.705 (decoder: 0.62): the edge price reaches first
  zoneFar: number; // 0.886 (decoder: 0.81): the cancel level
  /** Name of the far edge in the checklist: "0.886" or "the decoder's far edge". */
  farName: string;
  /** What the checklist calls it: a swing leg, the week range, a gamma level, or a previous-session level. */
  noun: 'swing' | 'week range' | 'gamma level' | 'session level' | 'ib level' | 'fvg';
  /** A previous-session level that is the `valueMigration` location (pVAH long in value up, pVAL short in value down). */
  vm?: boolean;
  /** The `valueStack` location: the box around the clustered value-area highs (a long location). */
  vs?: boolean;
  /** A `weeklyLevels` zone: wVAH, wPOC or wVAL. */
  wk?: boolean;
  /** The `equalHighs` location: broken equal highs, retested from above (long only). */
  eq?: EqualHighs;
  /** A `compositeLevels` zone: cVAH, cVAL or (with `compositePoc`) cPOC. */
  cp?: boolean;
  /** `compositeMeet`: the two value edges this composite zone lies between. */
  meet?: { lo: number; hi: number };
  /** A marked level: 'us' = `usSessionLevels`, 'old' = `oldLevels`. */
  mk?: 'us' | 'old';
  /** A weekly zone reached outside any Fib zone (`weeklyInsideFib`): when, for `levelFailure` (the touch itself is cleared). */
  outsideTouch?: number;
  /** The `fvg` location: the thin gap it is built on (c1's index, edges, CE and the LVN the zone sits on). */
  fvg?: ThinFvg;
  /**
   * The `fvg` location: volume traded on each thin row (`fvg.rows`) since the gap formed, from the candles after c3,
   * the touch candle's own included (so a later touch counts an earlier visit). Re-read at every touch (`fvgFilled`).
   */
  fvgSince?: number[];
  /** The `fvg` location: the first candle after the gap that traded in its thin part with no footprint to measure. */
  fvgBlind?: number;
  /**
   * "Only inside the Fib zone" (`gammaInsideFib` …): the live Fib zone (week range or swing leg) this level lies in at
   * the latest candle, else undefined. Its end is the target.
   */
  fibHost?: Leg;
  /** An IB zone (`ibLevels`): today's first-hour range and the session VWAP at the latest candle. */
  ib?: { hi: number; lo: number; mid: number; vwap: number | null };
  /** A level-failure zone (`levelFailure`): the mirror of a touched level that price closed through. */
  fail?: boolean;
  /** The level this zone is built on (a gamma or previous-session level): its name, chart price, strike and labels. */
  level?: { name: string; price: number; strike: number; kind: LevelKind; labels: string[]; single?: boolean };
  /** Trades taken on it (the week range allows `legTrades`). */
  trades: number;
  /** Last candle its state was advanced to (`bring`), so a leg picked again later catches up first. */
  seen: number;
  /** `valueStack`: the session's first candle, when it opened at or past the box: that candle itself can be the touch. */
  fromOpen?: number;
  target: number;
  /** Gamma-level zones: the name of the level the target sits on. */
  targetName?: string;
  insideValue: boolean | null;
  /**
   * `fibValue: 'range'`: the range profile's value-area edge on the zone's side (its VAL for a discount zone, its VAH
   * for a premium zone) as of the candle before the latest one, and the profile kept to grow it. Frozen at the touch.
   */
  valueEdge?: number;
  rangeProfile?: RangeProfile;
  /**
   * `fibValue: 'range'` with `requireOutsideValue`: the price at which the zone counts as reached, the nearer of its
   * 0.705 and the value edge (his discount is the part of the zone below value). Undefined: the 0.705.
   */
  touchEdge?: number;
  touchIndex: number | null;
  /**
   * A swing or week-range leg: the candle at whose close it became known (its swing confirmed). Candles before it are
   * replayed for "ran past its end" and the 0.886 cancel, but a touch counts only from here: he cannot have reached a
   * zone he could not yet draw (2026-12-09: the swing high's confirming fall alone often reaches the 0.705).
   */
  knownAt?: number;
  /** Candle with the extreme since the touch (the "absorption" candle). */
  extremeIndex: number | null;
  /** Order flow: the last check lacked a footprint. */
  flowNoData: boolean;
  /** 'filled': a thin gap whose thin part has been traded through since it formed (`fvgFilled`). */
  dead: 'invalidated' | 'extended' | 'used' | 'expired' | 'filled' | null;
  /** Candle at which it died. */
  deadAt: number | null;
}

/**
 * The trade hours on one clock. Hours that cross midnight count their minutes from the window's start, so that evening
 * comes before the morning after it; hours inside one day keep the plain minute of the day.
 */
export function tradeClock({ windowStart, windowEnd, flatAt }: Pick<ArStrategyCfg, 'windowStart' | 'windowEnd' | 'flatAt'>) {
  const crosses = windowEnd < windowStart || flatAt < windowStart;
  const at = (minute: number) => (crosses ? (minute - windowStart + 1440) % 1440 : minute);
  const [start, end] = [at(windowStart), at(windowEnd)];
  return {
    /** A minute of the day (0–1439) on this clock. */
    at,
    /** Whether a candle starting at that minute of the day may confirm. */
    open: (minute: number) => at(minute) >= start && at(minute) < end,
    /** The flat time on this clock; from 1440 it is never reached. */
    flat: crosses && flatAt < 1440 ? at(flatAt) || 1440 : flatAt,
  };
}

const minuteOf = (t: number, tz: string) => Math.floor((((wallClock(t, tz) % 86400) + 86400) % 86400) / 60);
const fmtTime = (t: number, tz: string) => {
  const m = minuteOf(t, tz);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
/** "11-25 09:15" on the clock `tz`. */
const fmtWhen = (t: number, tz: string) => new Date(wallClock(t, tz) * 1000).toISOString().slice(5, 16).replace('T', ' ');

/** What the checklist needs to name a leg in words. */
interface LegCtx {
  bars: Bar[];
  /** The clock times are written in (the chart's). */
  tz: string;
  /** Index of the first candle of candle i's session (a gap over an hour starts one). */
  sessionStart: number;
  /** A major gamma level inside this Fib zone, in words (shown once price is in the zone). */
  stacked?: string;
  /** The nearest gamma level being watched as a location of its own, in words. */
  watching?: string;
}

/** A gamma level's kind, or 'session': a previous-session level (`sessionLevels`). */
type LevelKind = GammaLevelInfo['kind'] | 'session' | 'session ticks' | 'session fallback' | 'session stack' | 'ib' | 'fvg' | 'weekly' | 'equal highs' | 'composite' | 'us session' | 'old';
const KIND_WORD: Record<LevelKind, string> = {
  flip: 'gamma flip',
  wall: 'wall',
  wall2: 'wall',
  stack: 'stacked strike',
  'gamma wall': 'gamma wall',
  session: 'previous session',
  'session ticks': 'previous session, from ticks',
  'session fallback': 'previous session, from candles: ticks do not cover it',
  'session stack': 'stacked value-area edges',
  ib: 'first-hour range',
  fvg: 'thin fair value gap',
  weekly: 'weekly value area',
  'equal highs': 'broken equal highs',
  composite: '30-day composite',
  'us session': 'US session',
  old: 'older high or low',
};
/** "HVL 29270.00 (gamma flip)", "P1 28860.00 (put wall, also Ab1·PV)", "Ab1·P2·nCV·CV 27265.00 (stacked strike)". */
const levelName = (l: { name: string; price: number; kind: LevelKind; labels: string[] }) => {
  // `valueStack`: "stacked VAH 30795.00–30822.25 (3 sessions' value-area highs 30795.00 · 30815.00 · 30822.25)"
  if (l.kind === 'session stack') return `${l.name} ${l.labels[0] ?? l.price.toFixed(2)}${l.labels[1] ? ` (${l.labels[1]})` : ''}`;
  // `fvg`: "FVG LVN 25860.00 (bearish gap 25850.00–25875.00, CE 25862.50, 2.50 from the LVN)"
  if (l.kind === 'fvg') return `${l.name} ${l.price.toFixed(2)}${l.labels[0] ? ` (${l.labels[0]})` : ''}`;
  // `weeklyLevels`: "wVAH 25890.00 (weekly value area, developing week of 12-15, 3 sessions)"
  if (l.kind === 'weekly') return `${l.name} ${l.price.toFixed(2)} (weekly value area${l.labels[0] ? `, ${l.labels[0]}` : ''})`;
  // `compositeLevels`: "cVAH 25890.00 (30-day composite, 21 sessions)"
  // with `compositeMeet`: "cVAL + pVAH 29177.00–29195.00 (30-day composite edge meets the previous session's, 21 sessions)"
  if (l.kind === 'composite' && l.labels[1]) return `${l.name} ${l.labels[1]} (30-day composite edge meets the previous session's, ${l.labels[0]})`;
  if (l.kind === 'composite') return `${l.name} ${l.price.toFixed(2)} (30-day composite${l.labels[0] ? `, ${l.labels[0]}` : ''})`;
  // `usSessionLevels`: "Asia high 25439.00 (this night, also overnight high)"; `oldLevels`: "weekly low 24217.50 (12-04)"
  if (l.kind === 'us session' || l.kind === 'old') return `${l.name} ${l.price.toFixed(2)}${l.labels[0] ? ` (${l.labels[0]})` : ''}`;
  // `equalHighs`: "EQH 20371.25 (4 equal highs 20371.00 · 20374.00 · 20372.00 · 20368.00, broken 03-25 02:30)"
  if (l.kind === 'equal highs') return `${l.name} ${l.price.toFixed(2)}${l.labels[0] ? ` (${l.labels[0]})` : ''}`;
  const what = l.kind === 'wall' ? (l.name.startsWith('C') ? 'call wall' : 'put wall') : KIND_WORD[l.kind];
  const extra = l.kind !== 'stack' ? l.labels.filter((x) => x !== l.name && x !== 'HVL') : [];
  return `${l.name} ${l.price.toFixed(2)} (${what}${extra.length ? `, also ${extra.join('·')}` : ''})`;
};

/** "swing 25730.00 (11-25 09:15) → 26114.10 (11-25 11:45)": written once per leg and clock, read every candle. */
const legNames = new WeakMap<Leg, { tz: string; text: string }>();
const legName = (leg: Leg, c: LegCtx) => {
  const hit = legNames.get(leg);
  if (hit && hit.tz === c.tz) return hit.text;
  if (leg.level) return levelName(leg.level);
  const text = `${leg.noun} ${leg.from.price.toFixed(2)} (${fmtWhen(c.bars[leg.from.index]!.time, c.tz)}) → ${leg.to.price.toFixed(2)} (${fmtWhen(c.bars[leg.to.index]!.time, c.tz)})`;
  legNames.set(leg, { tz: c.tz, text });
  return text;
};

/**
 * The value-area edges of a leg's own candles. A leg's candles are all finished before the leg exists, so the edges
 * never change: kept across runs (the chart re-runs the strategy on every live update) under the candles' times and
 * a checksum of their prices and volume, so a corrected candle is recomputed.
 */
const valueAreas = new Map<string, { val: number; vah: number } | null>();
function legValueArea(bars: Bar[], from: number, to: number, rows: number): { val: number; vah: number } | null {
  const a = Math.max(0, Math.min(from, to));
  const b = Math.min(bars.length - 1, Math.max(from, to));
  let sum = 0;
  for (let j = a; j <= b; j++) {
    const x = bars[j]!;
    sum += x.open + x.high * 3 + x.low * 7 + x.close * 11 + x.volume * 13;
  }
  const key = `${bars[a]?.time}|${bars[b]?.time}|${b - a}|${rows}|${sum}`;
  if (valueAreas.has(key)) return valueAreas.get(key)!;
  const profile = buildProfile(bars, from, to, rows);
  const area = profile ? { val: profile.val, vah: profile.vah } : null;
  if (valueAreas.size > 2000) valueAreas.clear();
  valueAreas.set(key, area);
  return area;
}

/**
 * His fixed-range profile "extended to the right" (`fibValue: 'range'`): candles `a`…`b`, bucketed as `buildProfile`
 * does (rows over the candles' own low–high), grown one candle at a time and rebuilt only when a candle trades past
 * the rows' span. Only the row totals are kept.
 */
interface RangeProfile {
  a: number;
  b: number;
  lo: number;
  hi: number;
  step: number;
  vol: number[];
}

/** A range profile of candles a…b, grown from `prev` when it covers a…(b-1) within the same span. */
export function growRangeProfile(bars: Bar[], a: number, b: number, rows: number, prev?: RangeProfile): RangeProfile | null {
  const add = (p: RangeProfile, x: Bar) => {
    if (x.volume <= 0) return;
    const range = x.high - x.low;
    const count = p.vol.length;
    if (range <= 0 || count === 1) {
      p.vol[Math.min(count - 1, Math.max(0, Math.floor((x.close - p.lo) / p.step)))]! += x.volume;
      return;
    }
    const first = Math.max(0, Math.floor((x.low - p.lo) / p.step));
    const last = Math.min(count - 1, Math.floor((x.high - p.lo) / p.step));
    for (let r = first; r <= last; r++) {
      const bottom = p.lo + r * p.step;
      const overlap = Math.min(x.high, bottom + p.step) - Math.max(x.low, bottom);
      if (overlap > 0) p.vol[r]! += x.volume * (overlap / range);
    }
  };
  if (prev && prev.a === a && prev.b <= b) {
    let ok = true;
    for (let j = prev.b + 1; j <= b; j++) if (bars[j]!.low < prev.lo || bars[j]!.high > prev.hi) ok = false;
    if (ok && prev.hi > prev.lo) {
      for (let j = prev.b + 1; j <= b; j++) add(prev, bars[j]!);
      prev.b = b;
      return prev;
    }
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (let j = a; j <= b; j++) {
    lo = Math.min(lo, bars[j]!.low);
    hi = Math.max(hi, bars[j]!.high);
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return null;
  const count = hi > lo ? Math.max(1, Math.round(rows)) : 1;
  const step = hi > lo ? (hi - lo) / count : Math.max(Math.abs(hi) * 0.001, 0.01);
  const p: RangeProfile = { a, b, lo, hi, step, vol: new Array(count).fill(0) };
  for (let j = a; j <= b; j++) add(p, bars[j]!);
  return p;
}

/** `rangeValueAt`: the value area of candles a…b, by a and b, for the side-by-side runs that follow the same legs. */
type RangeValues = Map<number, { val: number; vah: number }>;

/** Where a leg's location starts: past value inside the zone (`touchEdge`, `fibValue: 'range'`), else its 0.705. */
const nearEdge = (l: Leg): number => l.touchEdge ?? l.zoneNear;

/**
 * `fibValue: 'range'`: bring a Fib leg's value edge up to the candle before `i` (the profile from the range's first
 * swing to then, never less than the leg itself), and with it `insideValue` and, under `requireOutsideValue`, the
 * price at which the zone counts as reached. A touched leg keeps what it had at the touch.
 */
export function rangeValueAt(leg: Leg, bars: Bar[], i: number, cfg: Pick<ArStrategyCfg, 'valueRows' | 'requireOutsideValue'>, seen?: RangeValues) {
  if (leg.touchIndex != null || leg.dead) return;
  const a = Math.min(leg.from.index, leg.to.index);
  const b = Math.max(leg.from.index, leg.to.index, Math.min(i - 1, bars.length - 1));
  const key = a * bars.length + b;
  let area = seen?.get(key);
  if (!area) {
    // a profile left behind by an edge read from `seen` catches up here, candle by candle: the same sums either way
    const p = growRangeProfile(bars, a, b, Math.max(cfg.valueRows, RANGE_ROWS), leg.rangeProfile);
    if (!p) return;
    leg.rangeProfile = p;
    const { vaLo, vaHi } = valueAreaOf(p.vol);
    area = { val: p.lo + vaLo * p.step, vah: p.lo + (vaHi + 1) * p.step };
    seen?.set(key, area);
  }
  const { val, vah } = area;
  const up = leg.dir === 'up';
  const edge = up ? val : vah;
  leg.valueEdge = edge;
  // the part of the zone past value: below VAL for a discount (long) zone, above VAH for a premium (short) zone
  const part = up ? edge > leg.zoneFar : edge < leg.zoneFar;
  const whole = up ? edge >= leg.zoneNear : edge <= leg.zoneNear;
  if (cfg.requireOutsideValue) {
    leg.insideValue = !part;
    leg.touchEdge = part && !whole ? edge : undefined;
  } else {
    // only a warning: any overlap with value warns, the zone is reached at its 0.705 as before
    leg.insideValue = !whole;
    leg.touchEdge = undefined;
  }
}

/** The start of a `…ValueBias: 'block'` refusal's reason, which `refusalOf` reads back. */
const VALUE_BIAS_REFUSAL = 'against value migration';
/** The start of a `mtfBias: 'block'` refusal's reason, read back the same way. */
const MTF_REFUSAL = 'multi-timeframe bias';
/** The start of a `…TrendUsed` / `…VwapSide` 'block' refusal's reason, read back the same way. */
const USED_REFUSAL = 'trend mostly given back';
const VWAP_REFUSAL = 'wrong side of the day’s VWAP';

/** Which check stopped a setup, from the skip it left. */
const refusalOf = (k: ArSkip, env: Check): RefusalKey =>
  k.step === 'environment' && k.reason.startsWith(VALUE_BIAS_REFUSAL) ? 'value' : k.step === 'environment' && k.reason.startsWith(MTF_REFUSAL) ? 'mtf' : k.step === 'environment' && k.reason.startsWith(USED_REFUSAL) ? 'used' : k.step === 'environment' && k.reason.startsWith(VWAP_REFUSAL) ? 'vwap' : k.step === 'environment' ? (env.kind ?? 'trend') : k.step === 'location' ? 'location' : k.step === 'path' ? 'room' : k.step === 'confirmation' ? 'time' : /reward ÷ risk/.test(k.reason) ? 'reward' : 'stack';

/** Which location technique a leg comes from. */
/**
 * The stacked-imbalance ratio a leg's fill reads: its location's own `…FillRatio`, or `stackRatio` when that is 0.
 * Which location a leg belongs to is the same test `stackSkip` uses.
 */
export function fillRatioOf(cfg: ArStrategyCfg, leg: Pick<Leg, 'noun' | 'vm' | 'vs' | 'fvg' | 'wk' | 'eq' | 'cp' | 'mk'>): number {
  const own = leg.mk ? 0 : leg.fvg ? (cfg.fvgFillRatio ?? 0) : leg.cp ? (cfg.compositeFillRatio ?? 0) : leg.eq ? (cfg.eqhFillRatio ?? 0) : leg.wk ? (cfg.weeklyFillRatio ?? 0) : leg.vs ? cfg.valueStackFillRatio : leg.vm ? cfg.valueMigrationFillRatio : leg.noun === 'gamma level' ? cfg.gammaFillRatio : leg.noun === 'session level' ? cfg.sessionFillRatio : leg.noun === 'ib level' ? cfg.ibFillRatio : cfg.fibFillRatio;
  return own > 0 ? own : cfg.stackRatio;
}

/** A location's own market-turn settings (`LocationTurnCfg`). */
export function turnModesOf(cfg: Partial<ArStrategyCfg>, source: LocationSource): { used: ValueBiasMode; share: number; vwap: ValueBiasMode } {
  const mode = (m: unknown): ValueBiasMode => (m === 'tag' || m === 'block' ? m : 'off');
  return { used: mode(cfg[`${source}TrendUsed`]), share: cfg[`${source}TrendUsedShare`] ?? TREND_USED_SHARE, vwap: mode(cfg[`${source}VwapSide`]) };
}

/** The value-migration bias a leg's location uses (`fibValueBias` …); the value-migration location has none. */
export function valueBiasOf(cfg: ArStrategyCfg, leg: Pick<Leg, 'noun' | 'vm' | 'vs' | 'fvg' | 'wk' | 'eq' | 'cp' | 'mk'>): ValueBiasMode {
  const m = leg.fvg || leg.wk || leg.eq || leg.cp || leg.mk ? 'off' : leg.vs ? cfg.valueStackValueBias : leg.vm ? 'off' : leg.noun === 'gamma level' ? cfg.gammaValueBias : leg.noun === 'session level' ? cfg.sessionValueBias : leg.noun === 'ib level' ? cfg.ibValueBias : cfg.fibValueBias;
  return m === 'tag' || m === 'block' ? m : 'off';
}

/** Does a leg's location re-read value migration during the session (`fibValueFlip` …, `valueMigrationFlip`)? */
export function valueFlipOf(cfg: ArStrategyCfg, leg: Pick<Leg, 'noun' | 'vm' | 'vs' | 'fvg' | 'wk' | 'eq' | 'cp' | 'mk'>): boolean {
  const f = leg.fvg || leg.wk || leg.eq || leg.cp || leg.mk ? false : leg.vs ? cfg.valueStackValueFlip : leg.vm ? cfg.valueMigrationFlip : leg.noun === 'gamma level' ? cfg.gammaValueFlip : leg.noun === 'session level' ? cfg.sessionValueFlip : leg.noun === 'ib level' ? cfg.ibValueFlip : cfg.fibValueFlip;
  return f === true;
}

/** A leg's noun as written in the checklist and on a trade: a `valueMigration` zone says so. */
const nounOf = (l: Pick<Leg, 'noun' | 'vm' | 'vs' | 'fvg' | 'wk' | 'eq' | 'cp' | 'mk'>): string => (l.mk ? (l.mk === 'us' ? 'US session level' : 'older level') : l.fvg ? 'thin FVG' : l.cp ? 'composite level' : l.eq ? 'broken equal highs' : l.wk ? 'weekly level' : l.vs ? 'stacked value' : l.vm ? 'value migration' : l.noun);
const sourceOf = (l: Pick<Leg, 'noun' | 'vm' | 'vs' | 'fvg' | 'wk' | 'eq' | 'cp' | 'mk'>): LocationSource => (l.mk ? l.mk : l.fvg ? 'fvg' : l.cp ? 'composite' : l.eq ? 'eqh' : l.wk ? 'weekly' : l.vs ? 'stack' : l.vm ? 'value' : l.noun === 'gamma level' ? 'gamma' : l.noun === 'session level' ? 'session' : l.noun === 'ib level' ? 'ib' : 'fib');

/** Does this leg's location count only inside a Fib zone ("location within location", `gammaInsideFib` …)? */
export function insideFibOf(cfg: ArStrategyCfg, leg: Pick<Leg, 'noun' | 'vm' | 'vs' | 'fvg' | 'wk' | 'eq' | 'cp' | 'mk'>): boolean {
  const src = sourceOf(leg);
  return src === 'gamma'
    ? cfg.gammaInsideFib
    : src === 'session'
      ? cfg.sessionInsideFib
      : src === 'value'
        ? cfg.valueMigrationInsideFib
        : src === 'stack'
          ? cfg.valueStackInsideFib
          : src === 'ib'
            ? cfg.ibInsideFib
            : src === 'weekly'
              ? cfg.weeklyInsideFib !== false
              : src === 'eqh'
                ? cfg.eqhInsideFib === true
                : src === 'composite'
                  ? cfg.compositeInsideFib !== false
                  : false;
}

/** "the week range discount zone 25610.40–25702.10": a Fib zone in words. */
const fibZoneText = (h: Leg) =>
  `the ${h.noun} ${h.dir === 'up' ? 'discount' : 'premium'} zone ${Math.min(h.zoneNear, h.zoneFar).toFixed(2)}–${Math.max(h.zoneNear, h.zoneFar).toFixed(2)}`;

function makeLeg(bars: Bar[], from: Pivot, to: Pivot, rows: number, zone: ArStrategyCfg['zone'], noun: Leg['noun'] = 'swing'): Leg {
  const span = to.price - from.price;
  const at = (lvl: number) => to.price - lvl * span;
  const decoder = zone === 'decoder';
  const zoneNear = at(decoder ? DECODER_LEVELS.near : FIB_LEVELS[2]);
  const zoneFar = at(decoder ? DECODER_LEVELS.far : FIB_LEVELS[4]);
  const dir = to.kind === 'H' ? 'up' : 'down';
  // value area of the leg's own candles (all before the leg ended: no look-ahead)
  const profile = legValueArea(bars, from.index, to.index, rows);
  const insideValue = profile
    ? dir === 'up'
      ? zoneNear > profile.val
      : zoneNear < profile.vah
    : null;
  return {
    key: `${from.index}-${to.index}`,
    from,
    to,
    dir,
    zoneNear,
    zoneFar,
    farName: decoder ? "the decoder's far edge" : '0.886',
    noun,
    trades: 0,
    seen: to.index,
    target: to.price,
    insideValue,
    touchIndex: null,
    extremeIndex: null,
    flowNoData: false,
    dead: null,
    deadAt: null,
  };
}

/** Trend on 1-hour candles as known at each chart candle's close (the chart's own swings when it is 1h or coarser). */
function biasAsOf(bars: Bar[], chartSecs: number, timeZone: string, mult: number, rule: ArStrategyCfg['trendRule']): Bias[] {
  const out: Bias[] = new Array(bars.length).fill('neutral');
  if (!bars.length) return out;
  let tfBars = bars;
  let tfSecs = chartSecs;
  if (chartSecs < 3600) {
    tfBars = aggregateBars(bars, 3600, timeZone);
    tfSecs = 3600;
  }
  const piv = swings(tfBars, mult).pivots;
  const trend = rule === 'break' ? structureTrend(tfBars, piv) : swingTrend(tfBars, piv);
  // each 1h value is known at that 1h candle's close
  let k = -1;
  for (let i = 0; i < bars.length; i++) {
    const close = bars[i]!.time + chartSecs;
    while (k + 1 < tfBars.length && tfBars[k + 1]!.time + tfSecs <= close) k++;
    out[i] = k >= 0 ? trend[k]! : 'neutral';
  }
  return out;
}

/**
 * Expansion / rotation / compression as known at each chart candle's close, read on `tfSecs` candles built from the
 * chart's (the chart's own when it is that coarse or coarser) over the last `window` completed ones, so it judges the
 * market rather than the pull-back itself (a pull-back and turn always reads as rotation on a couple of hours of
 * 5-minute candles).
 */
function envAsOf(bars: Bar[], chartSecs: number, timeZone: string, tfSecs: number, window: number): (EnvironmentRead | null)[] {
  if (chartSecs >= tfSecs) return bars.map((_, i) => environment(bars, window, i + 1));
  const tf = aggregateBars(bars, tfSecs, timeZone);
  const byCount: (EnvironmentRead | null)[] = [];
  for (let k = 0; k <= tf.length; k++) byCount.push(environment(tf, window, k));
  const out: (EnvironmentRead | null)[] = new Array(bars.length).fill(null);
  let done = 0; // tfSecs candles completed by this chart candle's close
  for (let i = 0; i < bars.length; i++) {
    const close = bars[i]!.time + chartSecs;
    while (done < tf.length && tf[done]!.time + tfSecs <= close) done++;
    out[i] = byCount[done]!;
  }
  return out;
}

/**
 * A per-candle read made on `tfSecs` candles (built from the chart's; the chart's own when it is that coarse or
 * coarser), mapped to each chart candle as known at its close: the read of the last COMPLETED `tfSecs` candle.
 */
function tfAsOf<T>(bars: Bar[], chartSecs: number, timeZone: string, tfSecs: number, read: (tf: Bar[]) => (T | null)[]): (T | null)[] {
  if (chartSecs >= tfSecs) return read(bars);
  const tf = aggregateBars(bars, tfSecs, timeZone);
  const byTf = read(tf);
  const out: (T | null)[] = new Array(bars.length).fill(null);
  let done = 0; // tfSecs candles completed by this chart candle's close
  for (let i = 0; i < bars.length; i++) {
    const close = bars[i]!.time + chartSecs;
    while (done < tf.length && tf[done]!.time + tfSecs <= close) done++;
    out[i] = done > 0 ? byTf[done - 1]! : null;
  }
  return out;
}

/** The AVR day whose levels are live at candle i. */
function avrAt(days: AvrDay[], i: number): AvrDay | null {
  for (let k = days.length - 1; k >= 0; k--) {
    const d = days[k]!;
    if (d.from <= i && i <= d.to) return d;
    if (d.to < i) return null;
  }
  return null;
}

/** One recorded volume step (`VolumeStep` in tick-footprint.ts): the volume traded since the previous ~1 s update. */
export interface TapeStep {
  t: number;
  p: number;
  from: number;
  vol: number;
  side: 'buy' | 'sell' | null;
  /** The part of `vol` seen as a single trade at `p` (`flowRule: 'minute'` splits a step as the footprint does). */
  q?: number;
}

export interface BigTrade {
  t: number;
  p: number;
  vol: number;
  side: 'buy' | 'sell';
  /** vol ÷ the median step volume before it. */
  x: number;
}

/**
 * Big trades per candle from recorded volume steps: a step whose volume traded at one price (`from` = `p`: not a sweep
 * across rows) and is at least `minX` × the median volume of the `window` steps before it in the same session (no
 * look-ahead; the first 50 steps of a session only build the median). The feed
 * sends an update about once a second, so a "big trade" is the volume of one second at one price, from one order or a
 * cluster: the tape cannot tell them apart. Side: the step's aggressor (bid/ask, else the tick rule); unknown → skipped.
 */
export function bigTradesByCandle(bars: Bar[], chartSecs: number, tape: TapeStep[], minX: number, window = 600): BigTrade[][] {
  const out: BigTrade[][] = bars.map(() => []);
  if (!bars.length) return out;
  const hist: number[] = [];
  const sorted: number[] = [];
  const lb = (v: number) => {
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (sorted[m]! < v) lo = m + 1;
      else hi = m;
    }
    return lo;
  };
  let bi = 0;
  let lastT = -Infinity;
  for (const st of tape) {
    if (!(st.vol > 0)) continue;
    // a new session (a break of over 30 minutes): start the median afresh, so a chart holding many days of ticks
    // and the trader holding only today's read the same "usual" volume
    if (st.t - lastT > 30 * 60_000) {
      hist.length = 0;
      sorted.length = 0;
    }
    lastT = st.t;
    if (sorted.length >= 50 && st.side && st.p === st.from) {
      const m = sorted.length >> 1;
      const med = sorted.length % 2 ? sorted[m]! : (sorted[m - 1]! + sorted[m]!) / 2;
      if (med > 0 && st.vol >= minX * med) {
        const ts = st.t / 1000;
        while (bi + 1 < bars.length && bars[bi + 1]!.time <= ts) bi++;
        const b = bars[bi]!;
        if (ts >= b.time && ts < b.time + chartSecs) out[bi]!.push({ t: st.t, p: st.p, vol: st.vol, side: st.side, x: st.vol / med });
      }
    }
    hist.push(st.vol);
    sorted.splice(lb(st.vol), 0, st.vol);
    if (hist.length > window) sorted.splice(lb(hist.shift()!), 1);
  }
  return out;
}

type ArRunOpts = Parameters<typeof runArStrategyOne>[1];

/**
 * The AR strategy over `bars`. With `parallelZones` and two or more location sources enabled, each source runs as its
 * own strategy and the results are merged (`mergeZoneRuns`); otherwise one run, one location at a time.
 */
export function runArStrategy(bars: Bar[], opts: ArRunOpts): ArStrategyResult {
  const c = { ...arStrategyDefaults(opts.timeZone), ...migrateLocations(opts.cfg) };
  if (!c.parallelZones) return runArStrategyOne(bars, opts);
  const only = (fib: boolean, gamma: boolean, sess: boolean, ib = false, fvg = false): Partial<ArStrategyCfg> => ({
    fibZones: fib,
    gammaLocations: gamma,
    sessionLevels: sess && c.sessionLevels === 'on' ? 'on' : 'off',
    valueMigration: sess && c.valueMigration === true,
    valueStack: sess && c.valueStack === true,
    weeklyLevels: sess ? weeklyMode(c) : 'off',
    equalHighs: false,
    compositeLevels: false,
    usSessionLevels: false,
    oldLevels: false,
    ibLevels: ib,
    fvg: fvg ? c.fvg : 'off',
    levelFailure: false,
    parallelZones: false,
  });
  const sources: Partial<ArStrategyCfg>[] = [];
  if (c.fibZones) sources.push(only(true, false, false));
  if (c.gamma === 'levels' && c.gammaLocations) sources.push(only(false, true, false));
  if (c.sessionLevels === 'on' || c.valueMigration === true || c.valueStack === true) sources.push({ ...only(false, false, true), weeklyLevels: 'off' });
  // the weekly levels are their own location: bundled with the previous-session levels they displaced those trades (one location at a time per run)
  if (weeklyMode(c) !== 'off') sources.push({ ...only(false, false, false), weeklyLevels: weeklyMode(c) });
  if (c.equalHighs === true) sources.push({ ...only(false, false, false), equalHighs: true });
  if (c.compositeLevels === true) sources.push({ ...only(false, false, false), compositeLevels: true });
  if (c.usSessionLevels === true && arMarket(opts.timeZone).hasAsia) sources.push({ ...only(false, false, false), usSessionLevels: true });
  if (c.oldLevels === true) sources.push({ ...only(false, false, false), oldLevels: true });
  if (c.ibLevels) sources.push(only(false, false, false, true));
  if (fvgMode(c) !== 'off') sources.push(only(false, false, false, false, true));
  // `levelFailure`: its own run, so its zones never compete with another location's (the levels it reads are not traded in it)
  const gammaOn = c.gamma === 'levels' && c.gammaLocations;
  // weekly levels fail as previous-session levels do (his DeepCharts short at the weekly VAH is exactly that)
  const sessOrWeek = c.sessionLevels === 'on' || weeklyMode(c) !== 'off';
  const failure = c.levelFailure && (gammaOn || sessOrWeek);
  if (failure) sources.push({ ...only(false, gammaOn, sessOrWeek), valueMigration: false, valueStack: false, levelFailure: true });
  if (sources.length < 2) return runArStrategyOne(bars, opts);
  // the sources differ only in which locations they trade: the trend, the swings and the profiles are the same for all of them
  const shared = new Map<string, unknown>();
  return mergeZoneRuns(
    bars,
    sources.map((p, k) => runArStrategyOne(bars, { ...opts, shared, cfg: { ...opts.cfg, ...p }, failureOnly: failure && k === sources.length - 1, compositeNote: c.compositeLevels === true, mapped: { session: c.sessionLevels === 'on', weekly: weeklyMode(c) } })),
    { allowOverlap: c.allowOverlap === true },
  );
}

const STATE_RANK: Record<CheckState, number> = { pass: 3, warn: 2, wait: 1, fail: 0 };

/**
 * `parallelZones`: merge one run per location source. Trades in entry order, one position at a time (the earlier entry
 * wins; a later one must enter on or after the candle it exits; an open trade blocks the rest), renumbered. Each candle's checklist is
 * the run holding the merged trade open there, else the run furthest along (confirmation, then location). A trade the
 * merge drops becomes a skip, as an entry refused while another trade was open.
 */
export function mergeZoneRuns(bars: Bar[], runs: ArStrategyResult[], opts: { allowOverlap?: boolean } = {}): ArStrategyResult {
  const all = runs.flatMap((r, run) => r.trades.map((t) => ({ t, run }))).sort((a, b) => a.t.entryIndex - b.t.entryIndex || a.run - b.run);
  const trades: ArTrade[] = [];
  const idOf = new Map<string, number>();
  const skips: ArSkip[] = [];
  const ends: ArSetupEnd[] = runs.flatMap((r) => r.ends ?? []);
  let busyUntil = -1;
  /** The kept trade that is open when a later one is refused: named in the refusal. */
  let holder: ArTrade | null = null;
  for (const { t, run } of all) {
    // `>=`: one run lets a trade enter on the very candle the last one exited (a re-entry at the same level, e.g.
    // TCS 9 Dec: out at 12:50, back in at 12:50), so the merge must too, or gamma 3 + previous-session 4 shows 6
    if (opts.allowOverlap || t.entryIndex >= busyUntil) {
      const id = trades.length + 1;
      idOf.set(`${run}:${t.id}`, id);
      holder = { ...t, id };
      trades.push(holder);
      busyUntil = Math.max(busyUntil, t.exitIndex ?? Infinity);
    } else {
      const same = holder != null && holder.entryIndex === t.entryIndex;
      const note = holder
        ? `${same ? 'The same trade (entered on the same candle)' : 'Another trade was open'}: taken as ${holder.location ?? 'another location'}${same ? '' : `, in since candle ${holder.entryIndex}`}.`
        : undefined;
      ends.push({ index: t.confirmIndex, dir: t.dir, source: t.source ?? 'fib', where: t.location ?? '', flipped: true, why: 'busy', ...(note ? { note } : {}) });
      skips.push({
        index: t.confirmIndex,
        price: bars[t.confirmIndex]?.close ?? t.entry,
        dir: t.dir,
        step: 'entry',
        reason: `already in a trade from another location (locations side by side): ${t.location ?? 'this setup'} not taken`,
      });
    }
  }
  const seen = new Set<string>();
  for (const r of runs)
    for (const k of r.skips) {
      const key = `${k.index}|${k.dir}|${k.step}|${k.reason}`;
      if (!seen.has(key)) {
        seen.add(key);
        skips.push(k);
      }
    }
  skips.sort((a, b) => a.index - b.index);
  // checklists per candle
  const byIndex = runs.map((r) => new Map(r.reads.map((rd) => [rd.index, rd])));
  const indices = [...new Set(runs.flatMap((r) => r.reads.map((rd) => rd.index)))].sort((a, b) => a - b);
  const reads: ArRead[] = indices.map((i) => {
    let best: ArRead | null = null;
    let bestScore = -Infinity;
    byIndex.forEach((m, run) => {
      const rd = m.get(i);
      if (!rd) return;
      const merged = rd.tradeId != null ? idOf.get(`${run}:${rd.tradeId}`) : undefined;
      // holding the merged trade > furthest along > a run whose own (dropped) trade is open
      const score =
        merged != null
          ? 100
          : rd.tradeId != null
            ? -1
            : STATE_RANK[rd.checks.confirmation.state] * 10 + STATE_RANK[rd.checks.location.state] - run * 0.01;
      if (score > bestScore) {
        bestScore = score;
        best = { ...rd, tradeId: merged ?? null };
      }
    });
    return best!;
  });
  // the resting order: the earliest one that would not overlap the merged trades
  const pending =
    runs
      .map((r) => r.pending)
      .filter((p): p is ArPendingOrder => p != null && p.confirmIndex > busyUntil)
      .sort((a, b) => a.confirmIndex - b.confirmIndex)[0] ?? null;
  return { reads, trades, skips, pending, ends };
}

/** A check nobody asked for (`decisionsOnly`). */
const UNREAD: Check = { state: 'wait', text: '' };

function runArStrategyOne(
  bars: Bar[],
  opts: {
    timeZone: string;
    chartSecs: number;
    avr?: AvrDay[];
    /** The last candle is still forming (live): it may not confirm anything yet. */
    formingLast?: boolean;
    /**
     * `levelFailure` as its own run of the side-by-side locations: the gamma and previous-session levels are followed
     * only to see which were touched and closed through; only their failure zones are traded, so they cannot displace
     * another location's setup.
     */
    failureOnly?: boolean;
    /**
     * Trades, skips and ends only, exactly as without it: `reads` stays empty, and a candle's checklist is built only
     * when an entry is decided on it. For replays, which show no checklists.
     */
    decisionsOnly?: boolean;
    /** Side by side: what the runs read alike (swings, trend, profiles), worked out by the first that asks. Set by `runArStrategy`. */
    shared?: Map<string, unknown>;
    /** Side by side: write the 30-day composite on this run's location line though another run trades it (`compositeLevels`). */
    compositeNote?: boolean;
    /** `nearTarget` with side-by-side locations: which levels the whole preset has on, since each run has the others switched off. */
    mapped?: { session: boolean; weekly: WeeklyMode };
    /** Stacked-imbalance zones and which candles had a footprint to find them in (index-aligned with `bars`). */
    stacks?: { zones: StackZone[]; covered: boolean[] };
    /**
     * The same zones at another ratio (`stackedZones(..., { ratio })`, built once per ratio by the caller): what a
     * location's own fill ratio (`fibFillRatio` …) asks for. Without it every location reads `stacks`, as before.
     */
    stacksFor?: (ratio: number) => { zones: StackZone[]; covered: boolean[] } | undefined;
    /**
     * Recorded volume steps (`volumeSteps(ticks).steps`, oldest first) for the big-trade continuation
     * (`contSignal`). Only steps before a candle's close are read for it.
     */
    tape?: TapeStep[];
    /** Footprint per candle (index-aligned with `bars`, null where none): needed for every confirmation and `entry: 'lvn'`. */
    footprints?: (FootprintCandle | null)[];
    /** Recorded gamma snapshots for this symbol, oldest first (`parseSnapshots`); levels are scaled to the chart. */
    gamma?: GammaSnap[];
    /**
     * The clock the chart shows (its display time zone): times written in the checklist use it, so they match the
     * chart's time axis. The rules themselves (trade window, flat time) stay on the market's clock. Default: market's.
     */
    displayTimeZone?: string;
    /**
     * `minVolume`: earlier days before this (unix s) are not compared with. For an NSE future, the previous monthly
     * expiry: before it the contract was the quiet next-month one.
     */
    volumeSince?: number;
    /**
     * Round-trip charges (brokerage, taxes, fees; plus slippage if the caller counts it) in price points per unit, at
     * a price. With `breakevenCosts`, the breakeven stop sits this far past the entry so a breakeven exit nets ~₹0.
     */
    costPoints?: (price: number) => number;
    /**
     * 1-minute candles (oldest first), for the previous session's value area with `sessionLevels`: built from them
     * when they cover the whole session, as the chart's own volume profiles are, else from the chart's candles. On
     * 15-minute candles alone the value area spreads each candle's volume evenly over its range and can land far from
     * the 1-minute one (NIFTY 19 Nov: VAL 190 points lower).
     */
    fineBars?: Bar[];
    /**
     * COMPLETE 1-minute candles of the day (oldest first), for `flatExact`: the flat-time exit is read from the minute
     * ending at `flatAt`. A candle still forming must not be in it. `flowRule: 'minute'` confirms on them, with `tape`.
     */
    minutes?: Bar[];
    /**
     * Volume per update of the day(s) before the first candle's session, for `sessionProfile: 'ticks'` when `tape`
     * starts at today (the trader and the recorded replay hold only today's ticks). The chart's `tape` already
     * spans days and needs none.
     */
    priorTape?: TapeStep[];
    cfg?: Partial<ArStrategyCfg>;
  },
): ArStrategyResult {
  const cfg0 = { ...arStrategyDefaults(opts.timeZone), ...migrateLocations(opts.cfg) };
  // gamma levels switched off as locations: gamma keeps only its targets and management ('targets')
  const cfg: ArStrategyCfg = cfg0.gamma === 'levels' && !cfg0.gammaLocations ? { ...cfg0, gamma: 'targets' } : cfg0;
  const { timeZone, chartSecs } = opts;
  const market = arMarket(timeZone);
  // the window, flat time and every time shown are on the market's clock, not the chart's
  const tz = market.tz;
  // …but times written in the checklist are on the chart's clock
  const shownTz = opts.displayTimeZone ?? tz;
  const avr = opts.avr ?? [];
  const hours = tradeClock(cfg);
  const minuteMap = (cfg.flatExact || cfg.afterTarget !== 'exit' || cfg.stations !== 'off') && opts.minutes?.length ? new Map(opts.minutes.map((m) => [m.time, m])) : null;
  const minuteAt = cfg.flatExact ? minuteMap : null;
  /** `flowRule: 'minute'`: the 1-minute candles with their recorded buying and selling. */
  const mins: MinuteFlow | null = cfg.flowRule === 'minute' && opts.minutes?.length && opts.tape?.length ? minuteFlow(opts.minutes, opts.tape) : null;
  const reads: ArRead[] = [];
  const trades: ArTrade[] = [];
  /** The leg each trade was taken on (`swingRearm`). */
  const tradeLegs = new Map<number, Leg>();
  const skips: ArSkip[] = [];
  const ends: ArSetupEnd[] = [];
  /** A location in words: a trade on it carries the same text, so setups and trades on one location can be matched. */
  const locName = (l: Leg): string => (l.level ? `${nounOf(l)} ${levelName(l.level)}${l.fail ? ' (failed defence)' : ''}` : legName(l, { bars, tz: shownTz, sessionStart: 0 }));
  if (bars.length < 3) return { reads, trades, skips };

  const shared = opts.shared ?? new Map<string, unknown>();
  /** A read every side-by-side run makes alike: it may not depend on a setting `only` changes, and nothing may edit it. */
  const once = <T>(key: string, make: () => T): T => {
    if (!shared.has(key)) shared.set(key, make());
    return shared.get(key) as T;
  };
  const rangeValues = once<RangeValues>('rangeValues', () => new Map());
  const pivots = once('pivots', () => swings(bars, cfg.swingMult).pivots);
  const bias = once('bias', () => biasAsOf(bars, chartSecs, timeZone, cfg.swingMult, cfg.trendRule));
  // his week range at each candle (null with range: 'swing')
  const weeks = cfg.range !== 'swing' ? once('weeks', () => weekRanges(bars, cfg.rangeDays, cfg.rangeAnchor === 'swing')) : null;
  const swingLegs = cfg.range !== 'week';
  const structural = cfg.envRule === 'structure';
  const env1hAt = (i: number) => (structural ? null : once('env1h', () => envAsOf(bars, chartSecs, timeZone, 3600, cfg.envWindow))[i]!);
  const env4hAt = (i: number) => (structural ? null : once('env4h', () => envAsOf(bars, chartSecs, timeZone, 14400, cfg.envWindow4h))[i]!);
  const structOn = (mult: number) => (tf: Bar[]) =>
    structureReads(tf, swings(tf, mult).pivots, 0.25, 14, { hold: cfg.breakHolds, equalMult: cfg.equalSwings });
  // the structure timeframe: 4h (his) unless `structTf` says otherwise; the 1h is shown beside it when it is another one
  const structSecs = cfg.structTf > 0 ? cfg.structTf : 14400;
  const tf = tfName(structSecs);
  const struct4h = structural ? once('struct', () => tfAsOf(bars, chartSecs, timeZone, structSecs, structOn(cfg.swing4hMult > 0 ? cfg.swing4hMult : cfg.swingMult))) : null;
  // `…TrendUsed`: the structure timeframe's last confirmed move, read only when a location asks for it
  const usedOn = LOCATION_SOURCES.some((s) => turnModesOf(cfg, s).used !== 'off');
  const moves4h = structural && usedOn ? once('moves', () => tfAsOf(bars, chartSecs, timeZone, structSecs, (b) => trendMoves(b, swings(b, cfg.swing4hMult > 0 ? cfg.swing4hMult : cfg.swingMult).pivots))) : null;
  const struct1hAt = (i: number) => (structural && structSecs !== 3600 ? (once('struct1h', () => tfAsOf(bars, chartSecs, timeZone, 3600, structOn(cfg.swingMult)))[i] ?? null) : null);
  const dayRangeAt = (i: number) =>
    structural && cfg.chopRule === 'day'
      ? (once('dayRange', () => tfAsOf(bars, chartSecs, timeZone, 3600, (tf) => dayRangeRatio(tf, candlesPerDay(tf, timeZone))))[i] ?? null)
      : null;
  const chop = structural && cfg.chopRule === 'hour' ? once('chop', () => chopReader(bars, tz, chartSecs, 3600, 20, 5, opts.volumeSince ?? 0)) : null;
  /** Structure rule: why candle i is choppy (no trade), or null. */
  const chopIx = structural && cfg.chopRule === 'index' ? once('chopIndex', () => choppiness(bars, 14, Math.max(3600, chartSecs))) : null;
  const chopNote = (i: number): string | null =>
    chop
      ? hourChop(chop(i), cfg, bars[i]!.time, chartSecs, shownTz)
      : chopIx
        ? indexChop(chopIx[i] ?? null, cfg)
        : dayChop(dayRangeAt(i), cfg);
  const a14 = once('atr', () => atr(bars, 14));
  /** `afterTargetTrail`: the EMA the stop of a trade kept past its target follows, or null. */
  const trailEma =
    cfg.afterTarget === 'exit' ? null
    : cfg.afterTargetTrail === 'ema9' ? once('ema9', () => ema(bars.map((b) => b.close), 9))
    : cfg.afterTargetTrail === 'ema21' ? once('ema21', () => ema(bars.map((b) => b.close), 21))
    : null;
  const rvol = cfg.minVolume > 0 ? once('volume', () => relativeVolumeReader(bars, tz, chartSecs, 1800, 20, 5, opts.volumeSince ?? 0)) : null;
  const legs = new Map<string, Leg>();
  let known = 0; // pivots confirmed so far
  let active: Leg | null = null;
  let open: ArTrade | null = null;
  let pending: {
    /** `ArTrade.against`, carried to the fill. */
    against?: string;
    /** `ArTrade.valueBias`, carried to the fill. */
    valueBias?: 'with' | 'against';
    /** `ArTrade.mtfBias`, carried to the fill. */
    mtfBias?: ArTrade['mtfBias'];
    /** `ArTrade.trendUsed` / `wrongVwap`, carried to the fill. */
    turn: Pick<ArTrade, 'trendUsed' | 'wrongVwap'>;
    leg: Leg;
    dir: 'long' | 'short';
    limit: number;
    stop: number;
    target: number;
    confirmIndex: number;
    until: number;
    warnings: string[];
    rule: ArTrade['entryRule'];
    flow: TradeFlow | null;
    gamma: TradeGamma | null;
    /** The zone touch this order came from (the week range re-arms, so the leg's own touch moves on). */
    touch: number;
  } | null = null;
  // only footprints from recorded ticks can confirm (base rule, see step 4 above): an estimate is treated as no footprint,
  // unless the `footprint: 'estimates'` exploration switch is on
  const ticksOnly = cfg.footprint !== 'estimates';
  const fps = ticksOnly ? opts.footprints?.map((f) => (f?.source === 'ticks' ? f : null)) : opts.footprints;
  /** What a missing footprint is called in the checklist. */
  const noFp = ticksOnly ? 'no recorded-tick footprint' : 'no footprint';
  // big trades per candle for the continuation's big-trade model (only when it can be used)
  const bigTrades =
    cfg.continuation !== 'off' && cfg.contSignal !== 'stack' && opts.tape?.length ? bigTradesByCandle(bars, chartSecs, opts.tape, cfg.contBigX) : null;
  const snaps = opts.gamma;
  /** The newest snapshot read by candle i's close, and the regime it gives at that close. */
  const snapFor = (i: number) => (snaps ? snapAt(snaps, bars[i]!.time + chartSecs) : null);
  const scopeOf = (snap: GammaSnap): GammaScope => (cfg.gammaScope === 'nearest' && snap.nearest ? 'nearest' : 'all');
  const readOf = (snap: GammaSnap | null, price: number): GammaRead | null =>
    snap ? { ...gammaRegime(snap, price, cfg.gammaScope), scope: scopeOf(snap), asOf: snap.asOf } : null;
  /** The snapshot for levels and targets: read by candle i's close and at most `gammaFresh` minutes old. */
  const freshSnap = (i: number) => (snaps ? snapAt(snaps, bars[i]!.time + chartSecs, Math.min(cfg.gammaFresh * 60, GAMMA_MAX_AGE)) : null);
  /** A snapshot's levels, worked out once per snapshot. */
  const infoMemo: { snap: GammaSnap | null; all: GammaLevelInfo[]; dead: GammaLevelInfo[] } = { snap: null, all: [], dead: [] };
  const levelsOf = (snap: GammaSnap) => {
    if (infoMemo.snap !== snap) {
      infoMemo.snap = snap;
      const every = gammaLevelInfo(snap, cfg.gammaScope, cfg.gammaStack, cfg.gammaDeadShare);
      infoMemo.all = every.filter((l) => !l.dead);
      infoMemo.dead = every.filter((l) => l.dead);
    }
    return infoMemo.all;
  };
  /** The next major level past `from` in the trade's direction (not the level at `skip`); null when there is none. */
  const majorBeyond = (snap: GammaSnap, dir: 'long' | 'short', from: number, skip?: number): GammaLevelInfo | null => {
    let best: GammaLevelInfo | null = null;
    for (const l of levelsOf(snap)) {
      if (!isMajor(l) || (skip != null && Math.abs(l.price - skip) < 1e-9)) continue;
      if (dir === 'long' ? l.price <= from : l.price >= from) continue;
      if (!best || (dir === 'long' ? l.price < best.price : l.price > best.price)) best = l;
    }
    return best;
  };
  /** Gamma-level zones (`gamma: 'levels'`), by session, strike and side. */
  const gLegs = new Map<string, Leg>();
  /** `sessionLevels`: the previous session's levels, by the start of the session they apply to; their zones by level and side. */
  const sLevels = new Map<number, SessionLevel[]>();
  const sLegs = new Map<string, Leg>();
  /** A level's two keys in `sLegs`, written once: a level object belongs to one session, and is looked up at every candle of it. */
  const levelKeys = new Map<object, { up: string; down: string }>();
  const levelKey = (l: { name: string }, start: string, at: number, dir: 'up' | 'down') => {
    let k = levelKeys.get(l);
    if (!k) levelKeys.set(l, (k = { up: `${start}${at}|${l.name}|up`, down: `${start}${at}|${l.name}|down` }));
    return k[dir];
  };
  /** `levelFailure`: the mirror zones, by the key of the level zone they came from. */
  const failLegs = new Map<string, Leg>();
  /** Those of `failLegs` still alive (a level's zone never comes back to life), oldest first. */
  let liveFails: Leg[] = [];
  /** `levelFailureKey`: the zone that first touched each level in a session. */
  const firstTouch = new Map<string, string>();
  /** `ibLevels`: the zones on today's first-hour range, by session and setup. */
  const ibLegMap = new Map<string, Leg>();
  /** `gammaPlan`: the strikes picked from the session's first fresh snapshot, by session start. */
  const gPlans = new Map<number, { strikes: Set<number>; names: string[]; at: number; front?: number }>();
  /** Levels outside the plan that price already reached this session (one skip mark each, per side). */
  const offPlanNoted = new Set<string>();
  /** "Only inside the Fib zone": levels already marked as reached outside any Fib zone (one mark each). */
  const outsideFibNoted = new Set<string>();
  let nextId = 1;
  /** Trades whose breakeven distance has been reached (applied once the entry is a placeable stop). */
  const beArmed = new Set<number>();
  // `fvgTrade: 'k41n'`: each trade's opposing gaps overhead (`opposingGaps`), found once
  const oppGapCache = new Map<number, FvgGap[]>();
  /** Trades that passed their target with a close beyond it (`runner`): no target any more, the stop trails. */
  const runners = new Set<number>();
  const extended = new Set<number>();
  /** Trades kept past their target (`afterTarget`): no target any more, and the stop stays where the target put it. */
  const held = new Set<number>();
  /** `stations`: per trade, the levels on the way that price has not traded at yet. */
  const stationsOf = new Map<number, number[]>();

  const lastDecidable = opts.formingLast ? bars.length - 2 : bars.length - 1;

  // `footprint: 'ticks'` (the base rule): only stacks printed on recorded-tick footprints count, as the continuation's
  // and the AR trader's (which builds no estimates). The chart's footprints mix in estimates from 1-minute bars, and an
  // estimated stack used to pass the stack-zone fill (2026-12-16).
  const fillSets = new Map<number, { zones: StackZone[]; covered: boolean[] } | null>();
  /** The zones a location's fill reads: at its own ratio when the caller can give them, else the one set given. */
  const fillSet = (leg: Leg) => {
    const ratio = fillRatioOf(cfg, leg);
    if (!fillSets.has(ratio)) {
      const src = opts.stacksFor && ratio !== cfg.stackRatio ? opts.stacksFor(ratio) : (opts.stacks ?? (opts.stacksFor ? opts.stacksFor(ratio) : undefined));
      fillSets.set(ratio, src ? { zones: ticksOnly ? src.zones.filter((z) => !z.estimated) : src.zones, covered: src.covered } : null);
    }
    return fillSets.get(ratio)!;
  };
  /** Was a same-side zone standing at the close of `asOf` holding the fill `price` (± about one footprint row)? */
  const stackAt = (dir: 'long' | 'short', price: number, confirmIndex: number, asOf: number, leg: Leg): StackFlag | null => {
    const set = fillSet(leg);
    if (!set) return null;
    if (!set.covered[confirmIndex] || (ticksOnly && fps && fps[confirmIndex] == null)) return 'no data';
    // about one footprint row of slack: 0.1 × ATR 14
    const tol = (a14[asOf] ?? 0) * 0.1;
    return zoneAt(set.zones, dir === 'long' ? 'buy' : 'sell', price, asOf, tol) ? 'zone' : 'none';
  };
  const stackSkip = (flag: StackFlag | null, leg: Leg) =>
    !(leg.mk ? false : leg.fvg ? cfg.fvgRequireStack === true : leg.cp ? cfg.compositeRequireStack === true : leg.eq ? cfg.eqhRequireStack === true : leg.wk ? cfg.weeklyRequireStack === true : leg.vs ? cfg.valueStackRequireStack : leg.vm ? cfg.valueMigrationRequireStack : leg.noun === 'gamma level' ? cfg.gammaRequireStack : leg.noun === 'session level' ? cfg.sessionRequireStack : leg.noun === 'ib level' ? cfg.ibRequireStack : cfg.requireStack)
      ? null
      : flag === 'zone'
        ? null
        : flag === 'none'
          ? 'no stacked-imbalance zone at the fill'
          : 'no footprint data to check for stacked imbalances';

  let sessionStart = 0;
  let prevSessionStart = 0;
  // `gammaCounter: 'extremes'`: today's move from the previous close, and the same move on earlier sessions
  let dayHi = -Infinity;
  let dayLo = Infinity;
  let dayOpen = 0;
  // the fall from the day's high to its low, the high first (and the rally from its low to its high), for `counterAnchor: 'extreme'`
  let dayDrop = 0;
  let dayRally = 0;
  const dayMoves: Record<ArStrategyCfg['counterAnchor'], DayMove>[] = [];
  /** The session's move so far from each anchor (previous close `pc`, its open, its own extreme). */
  const movesNow = (pc: number | null): Record<ArStrategyCfg['counterAnchor'], DayMove> | null => {
    if (pc == null || !Number.isFinite(dayHi)) return null;
    const range = dayHi - dayLo;
    return {
      close: { up: dayHi - pc, down: pc - dayLo, range },
      open: { up: dayHi - dayOpen, down: dayOpen - dayLo, range },
      extreme: { up: dayRally, down: dayDrop, range },
    };
  };
  // `ibRead`: earlier sessions' first-hour ranges
  const ibRanges: number[] = [];
  // `ibLevels`: today's first-hour range (null until it is complete) and the session VWAP sums
  let ibRange: { hi: number; lo: number; open: number; close: number; doneAt: number } | null = null;
  let ibHi = -Infinity;
  let ibLo = Infinity;
  let vwapPv = 0;
  let vwapVol = 0;
  /** Every session's first candle, oldest first (`sessionLevels` looks back past short special sessions). */
  const sessionStarts: number[] = [0];
  const structMemo: { key: string; pair: [Pivot, Pivot] | null } = { key: '', pair: null };
  // a gap longer than this between candles starts a new session: an hour, or one candle on a chart coarser than that
  // (on 4-hour candles consecutive candles are 4 hours apart without any break)
  const sessionGap = Math.max(3600, chartSecs);
  /** `sessionProfile: 'ticks'`: the tape of the days before today then today's, oldest first (built once). */
  let mergedTape: TapeStep[] | null = null;
  const profileTape = (): TapeStep[] => {
    if (!mergedTape) {
      const today = opts.tape ?? [];
      const prior = opts.priorTape ?? [];
      mergedTape = prior.length && today.length && prior[prior.length - 1]!.t > today[0]!.t ? [...prior, ...today].sort((a, b) => a.t - b.t) : [...prior, ...today];
    }
    return mergedTape;
  };
  /** The previous session's levels as seen from the session starting at `ss` (memoised). */
  const levelsAt = (ss: number): SessionLevel[] => {
    let lv = sLevels.get(ss);
    if (!lv) {
      // the last full session before this one: a short special session (Diwali Muhurat, ~75 minutes) is skipped,
      // so Monday after it reads Friday's levels (operator's call 2026-12-09)
      let from = -1;
      let to = -1;
      for (let k = sessionStarts.length - 2; k >= 0; k--) {
        const a = sessionStarts[k]!;
        const z = sessionStarts[k + 1]! - 1;
        if (bars[z]!.time + chartSecs - bars[a]!.time >= MIN_LEVEL_SESSION_SECS) {
          [from, to] = [a, z];
          break;
        }
      }
      lv = from >= 0 ? once(`session ${ss}`, () => previousSessionLevels(bars, opts.fineBars ?? null, chartSecs, from, to, cfg.valueRows, cfg.sessionProfile === 'ticks' ? profileTape() : undefined, cfg.sessionLvn === true)) : [];
      sLevels.set(ss, lv);
    }
    return lv;
  };
  const mtfMode = mtfBiasMode(cfg);
  /** `mtfBias`: the read at a candle's close (closed candles of every timeframe only). */
  const mtfAt = mtfMode === 'off' ? null : (i: number) => once('mtf', () => mtfReader(bars, chartSecs, timeZone))(i);
  const vmOn = cfg.valueMigration === true;
  /** `valueMigration`: the read for the session starting at `ss`, from the finished sessions before it (memoised). */
  const migrations = new Map<number, ValueMigration | null>();
  const migrationAt = (ss: number): ValueMigration | null => {
    if (!migrations.has(ss)) migrations.set(ss, once(`migration ${ss}`, () => valueMigrationAt(bars, opts.fineBars ?? null, chartSecs, tz, sessionStarts.filter((k) => k < ss), ss, cfg.valueRows, cfg.valueWeeks === 'run')));
    return migrations.get(ss)!;
  };
  const vsOn = cfg.valueStack === true;
  /** `valueStack`: the read for the session starting at `ss`, from the finished sessions before it (memoised). */
  const stacks = new Map<number, ValueStack | null>();
  const valueStackOf = (ss: number): ValueStack | null => {
    if (!stacks.has(ss)) stacks.set(ss, valueStackAt(bars, opts.fineBars ?? null, chartSecs, sessionStarts.filter((k) => k < ss), ss, cfg.valueRows, stackOptsOf(cfg)));
    return stacks.get(ss)!;
  };
  /**
   * `valueStack`: the monthly ceiling past `from`, his target (a short, never built, would read the floor); when price is already past it, a
   * previous-session level's target (the next of those levels, else today's high / low so far).
   */
  const stackTarget = (dir: 'long' | 'short', from: number, i: number, skip?: number): { name: string; price: number } | null => {
    const m = valueStackOf(sessionStart)?.month;
    if (m && (dir === 'long' ? m.high > from : m.low < from))
      return { name: `${m.sessions}-session ${dir === 'long' ? 'high' : 'low'} (monthly ${dir === 'long' ? 'ceiling' : 'floor'})`, price: dir === 'long' ? m.high : m.low };
    return sessionTarget(levelsAt(sessionStart), dir, from, bars, sessionStart, i, skip);
  };
  const wkMode = weeklyMode(cfg);
  const wkOn = wkMode !== 'off';
  /** `nearTarget`: the levels it may aim at, from the whole preset and not from this location's own run. */
  const nearSess = opts.mapped?.session ?? cfg.sessionLevels === 'on';
  const nearWk: WeeklyMode = cfg.nearTarget === 'exit' || cfg.nearTarget === 'both' || cfg.stations === 'all' || cfg.stations === 'positive' ? (opts.mapped?.weekly ?? wkMode) : 'off';
  const cpOn = cfg.compositeLevels === true;
  const cpNote = cpOn || opts.compositeNote === true;
  /**
   * `weeklyLevels` / `compositeLevels`: the candle today's levels were read at: the session's first, then, where a session starts the
   * evening before (NQ, 18:00 ET), the day session's first (09:30), so the week's profile holds the overnight trading he
   * sees when he marks his levels "before the market ever opened". NSE has no overnight: always the session's first.
   */
  let wkAsOf = 0;
  /** `weeklyLevels`: the week's value area as read at candle `asOf` of the session starting at `ss`, from finished candles only (memoised). */
  const weekVas = new Map<number, WeeklyLevels | null>();
  const weekAt = (ss: number, asOf: number): WeeklyLevels | null => {
    if (!weekVas.has(asOf)) {
      const mode = wkOn ? wkMode : nearWk;
      weekVas.set(asOf, mode !== 'off' ? once(`week ${asOf}`, () => weeklyLevelsAt(bars, opts.fineBars ?? null, chartSecs, tz, sessionStarts.filter((k) => k < ss), ss, Math.max(cfg.valueRows, RANGE_ROWS), mode, asOf)) : null);
    }
    return weekVas.get(asOf)!;
  };
  /**
   * `weeklyLevels` target (OURS): the next weekly level past `from` (wPOC from wVAH going down: "back into the value
   * area where we've been building value all week"), else a previous-session level's target.
   */
  const weeklyTarget = (dir: 'long' | 'short', from: number, i: number, skip?: number): { name: string; price: number } | null => {
    const long = dir === 'long';
    let best: { name: string; price: number } | null = null;
    for (const l of weekAt(sessionStart, wkAsOf)?.levels ?? []) {
      if (skip != null && Math.abs(l.price - skip) < 1e-9) continue;
      if (long ? l.price <= from : l.price >= from) continue;
      if (!best || (long ? l.price < best.price : l.price > best.price)) best = { name: l.name, price: l.price };
    }
    return best ?? sessionTarget(sessionStart > 0 ? levelsAt(sessionStart) : [], dir, from, bars, sessionStart, i, skip);
  };
  /**
   * `nearTarget`: the nearest level past `from`, at least `minDist` away, as known at the close of candle `i`: the setup's
   * own target, today's high / low so far, the previous session's levels, the weekly ones when they are on, and the gamma
   * levels of a fresh snapshot (any in positive gamma, else a major one, as every gamma target). Not the level at `skip`.
   */
  const nearestTarget = (
    dir: 'long' | 'short', from: number, i: number, own: { name?: string; price: number }, skip: number | undefined, minDist: number, regime: GammaRead['regime'] | undefined,
  ): { name?: string; price: number } | null => {
    const long = dir === 'long';
    let best: { name?: string; price: number } | null = null;
    for (const l of [own, ...levelsAhead(dir, i, regime)]) {
      const away = long ? l.price - from : from - l.price;
      if (!(away > 0) || away < minDist - 1e-9 || (skip != null && Math.abs(l.price - skip) < 1e-9)) continue;
      if (!best || (long ? l.price < best.price : l.price > best.price)) best = { name: l.name, price: l.price };
    }
    return best;
  };
  /** Every level `nearestTarget` and `stations` may use for a trade in `dir`, as known at the close of candle `i`. */
  const levelsAhead = (dir: 'long' | 'short', i: number, regime: GammaRead['regime'] | undefined): { name?: string; price: number }[] => {
    const long = dir === 'long';
    let ext = long ? -Infinity : Infinity;
    for (let j = sessionStart; j <= i; j++) ext = long ? Math.max(ext, bars[j]!.high) : Math.min(ext, bars[j]!.low);
    const out: { name?: string; price: number }[] = [{ name: long ? "today's high" : "today's low", price: ext }];
    // a low-volume node is a location, never a target
    if (nearSess && sessionStart > 0) for (const l of levelsAt(sessionStart)) if (!l.name.startsWith('pLVN')) out.push(l);
    if (nearWk !== 'off') out.push(...(weekAt(sessionStart, wkAsOf)?.levels ?? []));
    const snap = cfg.gamma === 'off' ? null : freshSnap(i);
    if (snap) for (const l of levelsOf(snap)) if (regime === 'positive' || isMajor(l)) out.push(l);
    return out;
  };
  /** `compositeLevels`: the composite as read at candle `asOf` of the session starting at `ss`, finished candles only (memoised). */
  const composites = new Map<number, CompositeRead>();
  const compositeAt = (ss: number, asOf: number): CompositeRead => {
    if (!composites.has(asOf)) composites.set(asOf, once(`composite ${asOf}`, () => compositeLevelsAt(bars, opts.fineBars ?? null, chartSecs, sessionStarts.filter((k) => k < ss), ss, Math.max(cfg.valueRows, COMPOSITE_ROWS), asOf)));
    return composites.get(asOf)!;
  };
  /**
   * `compositeLevels` target (OURS, he gives none): the nearer of the next composite level past `from` (the POC
   * included) and a previous-session level's target. The composite's levels lie weeks of trading apart, so alone they
   * would often be out of reach for a trade closed the same day.
   */
  const compositeTarget = (dir: 'long' | 'short', from: number, i: number, skip: number, meet?: Leg['meet']): { name: string; price: number } | null => {
    const long = dir === 'long';
    // `compositeMeet`: neither edge of the zone is a target of a trade at it
    const own = (p: number) => meet != null && p >= meet.lo - 1e-9 && p <= meet.hi + 1e-9;
    const prior = sessionStart > 0 ? levelsAt(sessionStart) : [];
    let best = sessionTarget(meet ? prior.filter((l) => !own(l.price)) : prior, dir, from, bars, sessionStart, i, skip);
    for (const l of compositeAt(sessionStart, wkAsOf).levels) {
      if (own(l.price)) continue;
      if (Math.abs(l.price - skip) < 1e-9 || (long ? l.price <= from : l.price >= from)) continue;
      if (!best || (long ? l.price < best.price : l.price > best.price)) best = { name: l.name, price: l.price };
    }
    return best;
  };
  const meetMax = compositeMeetOf(cfg);
  /** `compositeMeet`: the previous session's value edges: its regular hours on a market that trades around the clock. */
  const priorValues = new Map<number, { vah: number; val: number } | null>();
  const priorValueAt = (asOf: number): { vah: number; val: number } | null => {
    if (!priorValues.has(asOf)) {
      const at = (n: SessionLevel['name']) => levelsAt(sessionStart).find((l) => l.name === n)?.price;
      const [vah, val] = market.hasAsia ? [] : [at('pVAH'), at('pVAL')];
      priorValues.set(asOf, market.hasAsia ? priorRegularValueAt(bars, opts.fineBars ?? null, chartSecs, tz, market.window, asOf, cfg.valueRows) : vah != null && val != null ? { vah, val } : null);
    }
    return priorValues.get(asOf)!;
  };
  const usOn = cfg.usSessionLevels === true && market.hasAsia;
  const oldOn = cfg.oldLevels === true;
  /** `usSessionLevels` / `oldLevels`: the candle today's levels were marked at; -1 before the day session opens. */
  let mkAsOf = -1;
  /** The trading day they were marked for: once a day, whatever gaps its candles have. */
  let mkDay = NaN;
  const marks = new Map<number, (MarkedLevel & { set: 'us' | 'old' })[]>();
  /** The levels marked at candle `asOf`, from finished candles only (memoised). */
  const marksAt = (asOf: number) => {
    if (!marks.has(asOf)) {
      marks.set(asOf, [
        ...(usOn ? usSessionLevelsAt(bars, opts.fineBars ?? null, chartSecs, tz, market.sessions, market.window, asOf, cfg.valueRows).map((l) => ({ ...l, set: 'us' as const })) : []),
        ...(oldOn ? oldLevelsAt(bars, chartSecs, tz, asOf, bars[asOf]!.open, cfg.swing4hMult > 0 ? cfg.swing4hMult : cfg.swingMult).map((l) => ({ ...l, set: 'old' as const })) : []),
      ]);
    }
    return marks.get(asOf)!;
  };
  /**
   * Target from a marked level: the nearest of the next level of its own kind past `from` and a previous-session level's
   * target. HIS: "the next mapped level in the direction of the scenario" (`zT5jcvUM6iU`); which levels are mapped is OURS.
   */
  const markedTarget = (set: 'us' | 'old', dir: 'long' | 'short', from: number, i: number, skip: number): { name: string; price: number } | null => {
    const long = dir === 'long';
    let best = sessionTarget(sessionStart > 0 ? levelsAt(sessionStart) : [], dir, from, bars, sessionStart, i, skip);
    for (const l of mkAsOf >= 0 ? marksAt(mkAsOf) : []) {
      if (l.set !== set || Math.abs(l.price - skip) < 1e-9 || (long ? l.price <= from : l.price >= from)) continue;
      if (!best || (long ? l.price < best.price : l.price > best.price)) best = { name: l.name, price: l.price };
    }
    return best;
  };
  const eqOn = cfg.equalHighs === true;
  /** `equalHighs`: the run's 15-minute candles, and the levels standing after each finished one (memoised per session). */
  const eqBars = eqOn ? equalHighBars(bars, chartSecs, tz) : null;
  const eqMemo = new Map<string, EqualHighs[]>();
  /** Broken equal highs known at the close of candle `at`, from the previous session and the one starting at `ss`. */
  const equalHighsAt = (ss: number, prev: number, at: number): EqualHighs[] => {
    const n = finishedAt(eqBars!, bars, chartSecs, at);
    const key = `${ss}|${n}`;
    if (!eqMemo.has(key)) eqMemo.set(key, brokenEqualHighs(eqBars!, prev, n));
    return eqMemo.get(key)!;
  };
  /** `equalHighs`: every zone made, by session and level, and the levels a close cancelled (a cancelled one stays cancelled). */
  const eqLegs = new Map<string, Leg>();
  const eqCancelled = new Set<number>();
  /**
   * `equalHighs` target, his "these highs up here": the high made since the break, past `from`; else a previous-session
   * level's target (OURS).
   */
  const equalHighsTarget = (e: EqualHighs, from: number, i: number): { name: string; price: number } | null => {
    let ext = -Infinity;
    for (let j = e.brokenIndex; j <= i; j++) ext = Math.max(ext, bars[j]!.high);
    if (ext > from) return { name: 'the high since the break', price: ext };
    return sessionTarget(sessionStart > 0 ? levelsAt(sessionStart) : [], 'long', from, bars, sessionStart, i);
  };
  const fvgOn = fvgMode(cfg) !== 'off';
  /** `fvg`: every thin-gap zone made so far, and the sessions/directions whose first gap was already seen ('first'). */
  const fvgLegMap = new Map<string, Leg>();
  const fvgFirstSeen = new Set<string>();
  /**
   * `fvg` target (OURS: he gives none): the displacement's extreme since the gap formed (its c1) up to candle `i`, past
   * `from`; else a previous-session level's target (the next of those levels, else today's high / low so far).
   */
  const fvgTarget = (leg: Leg, dir: 'long' | 'short', from: number, i: number): { name: string; price: number } | null => {
    const long = dir === 'long';
    let ext = long ? -Infinity : Infinity;
    for (let j = leg.fvg!.c1; j <= i; j++) ext = long ? Math.max(ext, bars[j]!.high) : Math.min(ext, bars[j]!.low);
    if (long ? ext > from : ext < from) return { name: `the move's ${long ? 'high' : 'low'} since the gap`, price: ext };
    return sessionTarget(sessionStart > 0 ? levelsAt(sessionStart) : [], dir, from, bars, sessionStart, i);
  };
  /** `valueMigration`: does the zone [near, far] overlap the 30-day composite's value area (null when there is none)? */
  const insideComposite = (near: number, far: number): boolean | null => {
    const c = migrationAt(sessionStart)?.composite;
    return c ? Math.min(near, far) < c.vah && Math.max(near, far) > c.val : null;
  };
  /** Does the zone [near, far] overlap the previous session's value area (null when there is none)? */
  const insidePriorValue = (near: number, far: number): boolean | null => {
    const lv = levelsAt(sessionStart);
    const vah = lv.find((l) => l.name === 'pVAH')?.price;
    const val = lv.find((l) => l.name === 'pVAL')?.price;
    return vah == null || val == null ? null : Math.min(near, far) < vah && Math.max(near, far) > val;
  };
  /** `…ValueFlip`: today's developing POC from the session's finished candles up to `i` (memoised); null too early. */
  const devPocs = new Map<number, number | null>();
  const devPocAt = (i: number): number | null => {
    if (!devPocs.has(i)) {
      const long = bars[i]!.time + chartSecs - bars[sessionStart]!.time >= VM_FLIP_MINUTES * 60;
      const p = long ? once(`day ${i}`, () => profileOver(bars, opts.fineBars ?? null, chartSecs, sessionStart, i, cfg.valueRows, VALUE_AREA)) : null;
      devPocs.set(i, p ? p.pocPrice : null);
    }
    return devPocs.get(i)!;
  };
  /**
   * `…ValueFlip`: the first candle of this session whose close saw today's POC back inside prior value (null: not yet).
   * Scanned forward once per session, candle by candle, so each answer uses only candles up to the one asked about.
   */
  const flipScan = { ss: -1, next: 0, at: null as number | null };
  const acceptedBack = (i: number, morning: 'up' | 'down', edge: number): number | null => {
    if (flipScan.ss !== sessionStart) Object.assign(flipScan, { ss: sessionStart, next: sessionStart, at: null });
    while (flipScan.at == null && flipScan.next <= i) {
      const poc = devPocAt(flipScan.next);
      if (poc != null && (morning === 'up' ? poc <= edge : poc >= edge)) flipScan.at = flipScan.next;
      flipScan.next++;
    }
    return flipScan.at != null && flipScan.at <= i ? flipScan.at : null;
  };
  /**
   * The value-migration read at the close of `i`: the morning read, or with `flip` sideways from the candle today's
   * POC is first back inside prior value to the session's end (he gives no way back).
   */
  const readAt = (i: number, flip: boolean): ValueRead => {
    const morning = migrationAt(sessionStart)?.bias ?? 'balance';
    if (!flip || morning === 'balance') return { bias: morning, morning, poc: null, edge: null };
    const edge = levelsAt(sessionStart).find((l) => l.name === (morning === 'up' ? 'pVAH' : 'pVAL'))?.price ?? null;
    if (edge == null) return { bias: morning, morning, poc: null, edge: null };
    const at = acceptedBack(i, morning, edge);
    return { bias: at != null ? 'balance' : morning, morning, poc: devPocAt(at ?? i), edge };
  };
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]!;
    const newSession = i > 0 && b.time - bars[i - 1]!.time > sessionGap;
    if (newSession) {
      // the finished session's move away from the close before it (gap included), for `counterMove`
      const pc = sessionStart > 0 ? bars[sessionStart - 1]!.close : null;
      const done = movesNow(pc);
      if (done) {
        for (const m of Object.values(done)) [m.up, m.down] = [Math.max(0, m.up), Math.max(0, m.down)];
        dayMoves.push(done);
      }
      if (ibRange) ibRanges.push(ibRange.hi - ibRange.lo);
      dayOpen = b.open;
      dayDrop = 0;
      dayRally = 0;
      prevSessionStart = sessionStart;
      sessionStarts.push(i);
      sessionStart = i;
      dayHi = -Infinity;
      dayLo = Infinity;
      ibRange = null;
      ibHi = -Infinity;
      ibLo = Infinity;
      vwapPv = 0;
      vwapVol = 0;
    }
    {
      // the session VWAP (anchored at the open) and the first hour's range, both as known at this candle's close
      const v = b.volume ?? 0;
      vwapPv += ((b.high + b.low + b.close) / 3) * v;
      vwapVol += v;
      const ibEnd = bars[sessionStart]!.time + cfg.ibMinutes * 60;
      if (!ibRange && b.time < ibEnd) {
        ibHi = Math.max(ibHi, b.high);
        ibLo = Math.min(ibLo, b.low);
        if (b.time + chartSecs >= ibEnd && ibHi > ibLo)
          ibRange = { hi: ibHi, lo: ibLo, open: bars[sessionStart]!.open, close: b.close, doneAt: i };
      }
    }
    if (i === 0) dayOpen = b.open;
    // a new low: the fall into it from the high before it (this candle's own high counts as before); mirrored for a new high
    if (b.low < dayLo) dayDrop = Math.max(dayHi, b.high) - b.low;
    if (b.high > dayHi) dayRally = b.high - Math.min(dayLo, b.low);
    dayHi = Math.max(dayHi, b.high);
    dayLo = Math.min(dayLo, b.low);
    const minute = minuteOf(b.time, tz);
    // when this candle starts and closes on the trade hours' own clock, which `hours.flat` is on too
    const startsAt = hours.at(minute);
    const closesAt = startsAt + chartSecs / 60;
    while (known < pivots.length && pivots[known]!.confirmedAt <= i) known++;
    let trend = bias[i]!;

    // ── a session break (gap over an hour, e.g. after an early close) flattens at the last candle before it ──
    if (open && i > open.entryIndex && newSession) {
      closeTrade(open, i - 1, bars[i - 1]!.close, 'time');
      open = null;
    }

    // ── manage the open trade ──
    if (open) {
      const long = open.dir === 'long';
      // the stop in force: moved only by candles before this one
      const stopPx = open.stopNow;
      // `flatExact`: on the candle that holds the flat minute the trade closes at that minute's close, and only the
      // minutes up to it count for the stop and the target; the rest of the candle is after the flat time
      let hi = b.high;
      let lo = b.low;
      let flatPx: number | null = null;
      let flatTime: number | null = null;
      let flatWait = false;
      if (minuteAt && closesAt >= hours.flat && startsAt < hours.flat) {
        const last = b.time + (hours.flat - 1 - startsAt) * 60;
        const m = minuteAt.get(last);
        if (m) {
          flatPx = m.close;
          flatTime = last + 60;
          let h = -Infinity;
          let l = Infinity;
          for (let t = b.time; t <= last; t += 60) {
            const k = minuteAt.get(t);
            if (k) [h, l] = [Math.max(h, k.high), Math.min(l, k.low)];
          }
          if (h >= l) [hi, lo] = [h, l];
        } else if (opts.formingLast && i === bars.length - 1) flatWait = true; // that minute has not closed yet
      }
      const flatNow = closesAt >= hours.flat && !flatWait;
      const hitStop = long ? lo <= stopPx : hi >= stopPx;
      const hitTarget = long ? hi >= open.target : lo <= open.target;
      const onEntryBar = i === open.entryIndex;
      // `afterTarget`: where the stop goes if the trade is kept past the target now; null = it is not
      const keepAt = hitTarget && !onEntryBar && cfg.afterTarget !== 'exit' && !flatNow && !flatWait && open.entryRule !== 'poc' && !held.has(open.id) ? stopPastTarget(open, i) : null;
      let exit: number | null = null;
      // `stations`: price reached a level on the way, so the stop moves now; it can end the trade later in this same candle
      const station = hitStop || onEntryBar || held.has(open.id) || runners.has(open.id) ? null : passStation(open, i, hi, lo, flatNow ? (flatPx ?? b.close) : b.close, flatTime ?? b.time + chartSecs);
      if (station != null) {
        exit = station;
        open.outcome = 'trail';
      } else if (hitStop) {
        exit = long ? Math.min(stopPx, b.open) : Math.max(stopPx, b.open);
        if (onEntryBar) exit = stopPx;
        open.outcome = held.has(open.id) ? 'after' : open.stopMoves.length ? open.stopMoves[open.stopMoves.length - 1]!.why : 'stop';
      } else if (keepAt != null) {
        // kept past the target: only the new stop, hit later in this same candle, can end it now
        exit = passTarget(open, i, keepAt);
        if (exit != null) open.outcome = 'after';
      } else if (hitTarget && !onEntryBar && !held.has(open.id) && (!runners.has(open.id) || extended.has(open.id))) {
        // his FVG trade (`fvgTrade: 'k41n'`, entry 'poc') takes the 1:2 and is out: never a runner
        // positive gamma: he takes profit quickly, so no runner there unless `gammaPositiveRunner`
        const quick = !cfg.gammaPositiveRunner && cfg.gamma !== 'off' && open.gamma?.fresh === true && open.gamma.regime === 'positive';
        if (cfg.runner && cfg.afterTarget === 'exit' && !quick && open.entryRule !== 'poc' && !runners.has(open.id) && (cfg.runnerOnTouch || (long ? b.close > open.target : b.close < open.target))) {
          // closed beyond the target (or just reached it, `runnerOnTouch`): lock it in as the stop and let the trade run (manageStop trails from here)
          runners.add(open.id);
          // the stop goes to the target (its profit locked), or `runnerLockR` R from the entry when that is nearer
          const risk = Math.abs(open.entry - open.stop);
          const lock = cfg.runnerLockR > 0 ? (long ? open.entry + cfg.runnerLockR * risk : open.entry - cfg.runnerLockR * risk) : open.target;
          const to = long ? Math.min(lock, open.target) : Math.max(lock, open.target);
          if (long ? to > open.stopNow : to < open.stopNow) {
            open.stopNow = to;
            open.stopMoves.push({ index: i, price: to, why: 'trail' });
          }
          // the stop above was set against the old target; only now does the target move up
          if (cfg.runnerExtendR > 0) {
            open.target += (long ? 1 : -1) * cfg.runnerExtendR * Math.abs(open.entry - open.stop);
            extended.add(open.id);
          }
          if (flatNow) {
            exit = flatPx ?? b.close;
            open.outcome = 'time';
          }
        } else {
          exit = long ? Math.max(open.target, b.open) : Math.min(open.target, b.open);
          open.outcome = 'target';
        }
      } else if (flatNow) {
        exit = flatPx ?? b.close;
        open.outcome = 'time';
      }
      if (exit != null) {
        if (open.outcome === 'time' && flatTime != null) open.exitAt = flatTime;
        closeTrade(open, i, exit, open.outcome as ArTrade['outcome']);
        open = null;
      } else if (i > open.entryIndex) {
        // still open at this close: breakeven / trail for the candles after it
        manageStop(open, i);
      }
    }

    // ── fill a pending pull-back order ──
    if (!open && pending) {
      const long = pending.dir === 'long';
      if (i > pending.until) {
        ends.push({ index: pending.confirmIndex, dir: pending.dir, source: sourceOf(pending.leg), where: locName(pending.leg), flipped: true, why: 'order' });
        skips.push({ index: pending.confirmIndex, price: bars[pending.confirmIndex]!.close, dir: pending.dir, step: 'entry', reason: `pull-back to ${pending.limit.toFixed(2)} never came` });
        retire(pending.leg, 'expired', i);
        pending = null;
      } else if (closesAt >= hours.flat || newSession) {
        // a fill now would be flattened at this candle's close (or the order would carry over into the next session):
        // the order is cancelled instead (2026-12-05: a BANKNIFTY long filled at 15:10 and was flattened at 15:15)
        ends.push({ index: pending.confirmIndex, dir: pending.dir, source: sourceOf(pending.leg), where: locName(pending.leg), flipped: true, why: 'order' });
        skips.push({
          index: pending.confirmIndex,
          price: bars[pending.confirmIndex]!.close,
          dir: pending.dir,
          step: 'entry',
          reason: newSession
            ? `pull-back to ${pending.limit.toFixed(2)} had not come by the end of the session`
            : `pull-back to ${pending.limit.toFixed(2)} had not come by the ${hhmm(cfg.flatAt)} ${market.clock} flat time`,
        });
        retire(pending.leg, 'expired', i);
        pending = null;
      } else if (long ? b.low <= pending.limit : b.high >= pending.limit) {
        const fill = long ? Math.min(pending.limit, b.open) : Math.max(pending.limit, b.open);
        // zones known when the order was resting: at the previous candle's close
        const flag = stackAt(pending.dir, fill, pending.confirmIndex, i - 1, pending.leg);
        const why = stackSkip(flag, pending.leg);
        if (why) {
          ends.push({ index: pending.confirmIndex, dir: pending.dir, source: sourceOf(pending.leg), where: locName(pending.leg), flipped: true, why: 'stack' });
          skips.push({ index: i, price: fill, dir: pending.dir, step: 'entry', reason: why });
          pending = null;
        } else {
          open = openTrade(pending.leg, pending.touch, pending.dir, fill, pending.stop, pending.target, pending.confirmIndex, i, pending.warnings, flag, pending.rule, pending.flow, pending.gamma);
          if (pending.against) open.against = pending.against;
          if (pending.valueBias) open.valueBias = pending.valueBias;
          if (pending.mtfBias) open.mtfBias = pending.mtfBias;
          Object.assign(open, pending.turn);
          pending = null;
          // the fill candle can still stop out (conservatively, never reach the target on the same candle); a candle that
          // opened past the stop filled the order at its open, already beyond the stop, so it exits there, not at the stop
          const hitStop = long ? b.low <= open.stop : b.high >= open.stop;
          if (hitStop) {
            closeTrade(open, i, long ? Math.min(open.stop, fill) : Math.max(open.stop, fill), 'stop');
            open = null;
          }
        }
      }
    }

    // ── choose the active leg: sticky once touched, else the week range and/or the latest swing leg ──
    let keepActive = active && !active.dead && active.touchIndex != null;
    /** Advance a leg's state to this candle (catching up on candles it was not followed for). */
    const bring = (l: Leg) => {
      for (let j = l.seen + 1; j <= i; j++) {
        // the confirmation window ends with the session it was touched in: a touch from the last session does not
        // carry over the overnight gap (2026-12-09: touched 8 Dec 15:15, "confirmed" 9 Dec 09:30 off the 09:15 candle).
        // As a window that ran out: a week range re-arms (a new touch today), a swing zone retires. A gamma or
        // previous-session level belongs to its own session (today has its own, rebuilt from today's snapshot and
        // yesterday's levels): it ends here, touched or not (2026-12-09: 25 Nov's POC, a level for 26 Nov, stayed
        // the location into 27 Nov and was traded there).
        // A thin FVG lives on across sessions ("price has been using it" all month, `_tzR` 8:24; his k41n gap was made
        // at 13:55 and traded the next session, 10:04): like the week range, only a touch from the last session ends.
        if (j === sessionStart && l.fromOpen !== j && !l.dead && (l.fvg ? l.touchIndex != null && l.touchIndex < j : l.level != null || (l.touchIndex != null && l.touchIndex < j))) {
          const touched = l.touchIndex;
          let rearmed = false;
          if (l.level != null && !l.fvg) {
            l.dead = 'expired';
            l.deadAt = j;
          } else rearmed = retire(l, 'expired', j);
          if (!rearmed && touched != null && l === active) {
            ends.push({ index: j - 1, dir: l.dir === 'up' ? 'long' : 'short', source: sourceOf(l), where: locName(l), flipped: false });
            skips.push({
              index: j - 1,
              price: bars[j - 1]!.close,
              dir: l.dir === 'up' ? 'long' : 'short',
              step: 'confirmation',
              reason: `the session ended before a confirmation (touched ${fmtTime(bars[touched]!.time, shownTz)}): the window does not carry over to the next session`,
            });
          }
        }
        const wasDead = l.dead != null;
        const fvgUntouched = l.fvg != null && !wasDead && l.touchIndex == null;
        // his range profile grows with every candle until the zone is reached (`fibValue: 'range'`)
        if (cfg.fibValue === 'range' && (l.noun === 'swing' || l.noun === 'week range') && !l.level) rangeValueAt(l, bars, j, cfg, rangeValues);
        stepLeg(l, bars, j);
        if (l.fvg && !wasDead) {
          // "checking whether this area is actually inefficient or if price already traded heavily there" (34Mh 9:25):
          // a touch counts only while the thin part is still thin, counting what traded there since the gap formed
          if (fvgUntouched && l.touchIndex === j && !l.dead) {
            const why = fvgFilled(l);
            if (why) {
              l.dead = 'filled';
              l.deadAt = j;
              l.touchIndex = null;
              l.extremeIndex = null;
              skips.push({ index: j, price: bars[j]!.close, dir: l.dir === 'up' ? 'long' : 'short', step: 'location', reason: why });
            }
          }
          if (!l.dead) fvgAdd(l, j);
        }
        // a touched location that price then closed through (accepted beyond its far edge) was reached and is over:
        // the funnel counts it (it used to vanish, 2026-12-19: stacked value reached on 3 of 155 recorded sessions, 0 shown)
        if (!wasDead && l.dead === 'invalidated' && l.touchIndex != null && l.trades === 0 && !(opts.failureOnly && !l.fail)) {
          ends.push({ index: j, dir: l.dir === 'up' ? 'long' : 'short', source: sourceOf(l), where: locName(l), flipped: false });
        }
      }
      l.seen = Math.max(l.seen, i);
      // a zone touched while another was the location, and not confirmed within the window since: its touch is over
      // (2026-12-09: a swing zone touched 7 Dec stayed "reached" and became the location on 8 Dec, 316 points above it)
      if (l !== active && !l.dead && l.touchIndex != null && i - l.touchIndex > cfg.confirmWithin) retire(l, 'expired', i);
    };
    /** `fvg`: add candle j's volume on the gap's thin rows (a candle that traded there with no footprint is noted). */
    const fvgAdd = (l: Leg, j: number) => {
      const g = l.fvg!;
      const b = bars[j]!;
      if (b.low > g.pocket.hi || b.high < g.pocket.lo) return;
      const f = fps?.[j];
      if (!f) {
        l.fvgBlind ??= j;
        return;
      }
      const since = (l.fvgSince ??= g.rows.map(() => 0));
      for (const r of f.levels) {
        const x = g.rows.findIndex((row) => row.key === Math.round(r.price / g.step));
        if (x >= 0) since[x]! += r.ask + r.bid;
      }
    };
    /** `fvg`: why the thin part no longer counts at this touch (filled since the gap, or unmeasured), else null. */
    const fvgFilled = (l: Leg): string | null => {
      const g = l.fvg!;
      const where = `the thin part ${g.pocket.lo.toFixed(2)}–${g.pocket.hi.toFixed(2)} of ${locName(l)}`;
      if (l.fvgBlind != null)
        return `${where}: the ${fmtTime(bars[l.fvgBlind]!.time, shownTz)} candle traded there with no recorded ticks, so whether it is still thin cannot be read; not a location (ours)`;
      const since = l.fvgSince ?? g.rows.map(() => 0);
      if (g.rows.some((r, x) => r.vol + since[x]! <= g.cut)) return null;
      const traded = since.reduce((a, v) => a + v, 0);
      const busiest = g.cut / FVG_POCKET;
      return `${where} has filled since the gap: every row of it now holds over ${Math.round(FVG_POCKET * 100)}% of the gap candle's busiest row (${Math.round(traded)} traded there since, ${(traded / busiest).toFixed(2)}× that row), "if price already traded heavily there, then there's really no mechanical basis for a rejection" (34Mh 9:34)`;
    };
    let weekLeg: Leg | null = null;
    if (weeks) {
      const r = weeks[i];
      if (r) {
        const key = `w${r.from}-${r.to}`;
        weekLeg = legs.get(key) ?? null;
        if (!weekLeg) {
          const [from, to] = weekPivots(bars, r, i);
          weekLeg = makeLeg(bars, from, to, cfg.valueRows, cfg.zone, 'week range');
          weekLeg.knownAt = to.confirmedAt;
          if (cfg.fibValue === 'range') rangeValueAt(weekLeg, bars, weekLeg.seen + 1, cfg, rangeValues);
          legs.set(key, weekLeg);
        }
      }
    }
    // the swing leg follows the 4h structure (structure rule; none while it is sideways) or the 1h trend (older rule)
    const legTrend: Bias = structural ? (struct4h![i]?.dir ?? 'neutral') : trend;
    let swingLeg: Leg | null = null;
    if (swingLegs && !(structural && legTrend === 'neutral')) {
      let pair: [Pivot, Pivot] | null = null;
      if (cfg.legRule === 'structure' && legTrend !== 'neutral') {
        // the leg today's swings are building (a lower high inside an up leg is a pull-back, not a new leg);
        // before today has one, yesterday's
        const dir = legTrend === 'bull' ? 'up' : 'down';
        // NSE (`sessionLegs`): a session that ran straight from the open starts its leg at the opening extreme
        const inRange = (from: number, to: number) => {
          const ps = pivots.slice(0, known).filter((p) => p.index >= from && p.index < to);
          return cfg.sessionLegs ? withSessionOpen(bars, from, ps) : ps;
        };
        // the same until a swing is confirmed or a session starts: worked out once, not every candle
        const memoKey = `${dir}|${sessionStart}|${prevSessionStart}|${known}`;
        if (memoKey !== structMemo.key) {
          structMemo.key = memoKey;
          structMemo.pair = once(
            `leg ${memoKey}`,
            () =>
              structureLeg(inRange(sessionStart, Infinity), dir) ??
              (sessionStart > 0 ? structureLeg(inRange(prevSessionStart, sessionStart), dir) : null),
          );
        }
        pair = structMemo.pair;
      } else {
        for (let k = known - 1; k >= 1; k--) {
          const to = pivots[k]!;
          const dir = to.kind === 'H' ? 'up' : 'down';
          if (legTrend === 'bull' && dir !== 'up') continue;
          if (legTrend === 'bear' && dir !== 'down') continue;
          // NSE: the leg starts inside today's session, not across the overnight gap
          const from = cfg.sessionLegs
            ? sessionAnchoredFrom(bars, pivots[k - 1]!, to, (a14[to.index] ?? 0) * cfg.swingMult)
            : pivots[k - 1]!;
          pair = [from, to];
          break;
        }
      }
      if (pair) {
        const key = `${pair[0].index}-${pair[1].index}`;
        let l = legs.get(key);
        if (!l) {
          l = makeLeg(bars, pair[0], pair[1], cfg.valueRows, cfg.zone);
          // known from its end swing's confirmation (it may be picked up later, e.g. when the trend turns)
          l.knownAt = Math.max(pair[0].confirmedAt, pair[1].confirmedAt);
          if (cfg.fibValue === 'range') rangeValueAt(l, bars, l.seen + 1, cfg, rangeValues);
          legs.set(key, l);
        }
        swingLeg = l;
      }
    }
    // ── gamma levels as locations (`gamma: 'levels'`): the HVL, C1, P1 and stacked strikes of a fresh snapshot ──
    const gSnap = cfg.gamma !== 'off' ? freshSnap(i) : null;
    const gammaLegs: Leg[] = [];
    const band = (a14[i] ?? 0) * cfg.gammaBand;
    if (cfg.gamma === 'levels' && gSnap && band > 0) {
      const strikeOf = (l: GammaLevelInfo) => Math.round((l.price / gSnap.scale) * 100) / 100;
      // his plan: the session's first fresh snapshot picks the key levels for the day (most labels, then nearest)
      // only a snapshot read after the open: a pre-open one carries the previous close's basis (30 Nov: BANKNIFTY's
      // 09:05 levels sat ~650 points off the 09:20 ones)
      // Delta's options expire during the day (`frontExpiry`): the levels picked from them are gone, so pick again
      const expired = gSnap.asOf >= (gPlans.get(sessionStart)?.front ?? Infinity);
      if (cfg.gammaPlan > 0 && (!gPlans.has(sessionStart) || expired) && gSnap.asOf >= bars[sessionStart]!.time) {
        const hvl = (l: GammaLevelInfo) => (cfg.gammaPlanHvl && l.kind === 'flip' ? 1 : 0);
        const picked = [...levelsOf(gSnap), ...infoMemo.dead.filter((l) => l.dead === 'volume')]
          .filter(isMajor)
          .sort((x, y) => hvl(y) - hvl(x) || y.labels.length - x.labels.length || Math.abs(x.price - b.close) - Math.abs(y.price - b.close))
          .slice(0, cfg.gammaPlan);
        gPlans.set(sessionStart, { strikes: new Set(picked.map(strikeOf)), names: picked.map((l) => `${l.name} ${l.price.toFixed(2)}`), at: i, front: gSnap.frontExpiry });
      }
      // before the plan is made (no post-open snapshot yet) no gamma level is a location
      const plan = cfg.gammaPlan > 0 ? (gPlans.get(sessionStart) ?? { strikes: new Set<number>(), names: [], at: i }) : null;
      const live = levelsOf(gSnap);
      // price reached a major level whose strike is dead (`gammaDeadShare`): say so once, as for a level off the plan
      for (const l of infoMemo.dead) {
        if (!isMajor(l) || i === 0 || b.low > l.price + band || b.high < l.price - band) continue;
        const dir = bars[i - 1]!.close >= l.price ? 'long' : 'short';
        const key = `${sessionStart}|dead ${strikeOf(l)}`;
        if (offPlanNoted.has(key)) continue;
        offPlanNoted.add(key);
        skips.push({
          index: i,
          price: b.close,
          dir,
          step: 'location',
          reason: `price reached ${l.name} ${l.price.toFixed(2)}, a dead strike: its ${l.dead === 'oi' ? 'open interest' : 'volume so far'} is under ${Math.round(cfg.gammaDeadShare * 100)}% of the busiest strike's (our number), so it is ignored`,
        });
      }
      for (const l of live) {
        if (!isMajor(l)) continue;
        const strike = strikeOf(l);
        // the HVL as a planned level is one level that moves, not a new one at every snapshot
        const planHvl = cfg.gammaPlan > 0 && cfg.gammaPlanHvl && l.kind === 'flip';
        if (plan && !plan.strikes.has(strike) && !(planHvl && plan.names.length)) {
          // price reached a gamma level that is not one of today's key levels: say so once, so a quiet chart explains itself
          if (b.low <= l.price + band && b.high >= l.price - band && i > 0) {
            const from = bars[i - 1]!.close;
            const dir = from >= l.price ? 'long' : 'short';
            // the HVL moves strike through the day: one mark for it per side, not one per strike
            const key = `${sessionStart}|${l.kind === 'flip' ? 'flip' : strike}|${dir}`;
            if (!offPlanNoted.has(key)) {
              offPlanNoted.add(key);
              skips.push({
                index: i,
                price: b.close,
                dir,
                step: 'location',
                reason: plan.names.length
                  ? `price reached ${l.name} ${l.price.toFixed(2)}, which is not one of today's key gamma levels (${plan.names.join(' · ')}): he trades only the one or two levels he planned`
                  : `price reached ${l.name} ${l.price.toFixed(2)} before today's key gamma levels were picked (no snapshot since the open yet)`,
              });
            }
          }
          continue;
        }
        // the side price is on decides the idea: above the level = a long if sellers fail there, below = a short
        const side = b.close > l.price + band ? 'up' : b.close < l.price - band ? 'down' : null;
        for (const dir of ['up', 'down'] as const) {
          const key = `g${sessionStart}|${planHvl ? 'HVL' : strike}|${dir}`;
          let g = gLegs.get(key) ?? null;
          // a wall's zone reaches to the labelled strike next to it on the far side (his P1 "zone"), else the band
          const edge = l.kind === 'wall' ? wallZoneEdge(gSnap, cfg.gammaScope, strike, dir, 2, cfg.gammaDeadShare) : null;
          const far = dir === 'up' ? Math.min(l.price - band, edge ?? Infinity) : Math.max(l.price + band, edge ?? -Infinity);
          // decided or cancelled earlier, and price is back outside the band on this side: a new test may come
          const again = g?.dead && g.deadAt != null && g.deadAt < i && g.trades < cfg.legTrades;
          if ((!g || again) && side === dir) {
            const made = makeGammaLeg(l, strike, dir, band, i, far);
            if (cfg.gammaRequireOutside) made.insideValue = insidePriorValue(made.zoneNear, made.zoneFar);
            made.trades = g?.trades ?? 0;
            g = made;
            gLegs.set(key, g);
          }
          if (!g || g.dead) continue;
          const next = majorBeyond(gSnap, dir === 'up' ? 'long' : 'short', l.price, l.price);
          if (next) [g.target, g.targetName] = [next.price, next.name];
          if (g.touchIndex == null) {
            // not reached yet: follow the level as the snapshots refresh (touched, it stays where it was reached)
            g.level = { name: l.name, price: l.price, strike, kind: l.kind, labels: l.labels, ...(l.single ? { single: true } : {}) };
            g.zoneNear = dir === 'up' ? l.price + band : l.price - band;
            g.zoneFar = far;
            // back on the list after a gap in the snapshots: do not replay the candles in between
            if (g.seen < i - 1) g.seen = i - 1;
          }
          gammaLegs.push(g);
        }
      }
    }
    // ── previous-session levels as locations (`sessionLevels: 'on'`): PDH, PDL and the prior VAH / POC / VAL ──
    const sessLegs: Leg[] = [];
    const sBand = (a14[i] ?? 0) * cfg.gammaBand;
    if ((cfg.sessionLevels === 'on' || vmOn) && sessionStart > 0 && sBand > 0) {
      const lv = levelsAt(sessionStart);
      const side = (p: number) => (b.close > p + sBand ? 'up' : b.close < p - sBand ? 'down' : null);
      // `valueMigration` alone: only the edge of prior value that value is migrating away from, in that direction
      const vmBias = vmOn ? readAt(i, cfg.valueMigrationFlip === true).bias : 'balance';
      const isVm = (name: SessionLevel['name'], dir: 'up' | 'down') =>
        (vmBias === 'up' && name === 'pVAH' && dir === 'up') || (vmBias === 'down' && name === 'pVAL' && dir === 'down');
      for (const l of lv) {
        for (const dir of ['up', 'down'] as const) {
          if (cfg.sessionLevels !== 'on' && !isVm(l.name, dir)) continue;
          const key = levelKey(l, 's', sessionStart, dir);
          let s = sLegs.get(key) ?? null;
          const again = s?.dead && s.deadAt != null && s.deadAt < i && s.trades < cfg.legTrades;
          if ((!s || again) && side(l.price) === dir) {
            const made = makeSessionLeg(l, dir, sBand, i);
            if (isVm(l.name, dir)) made.vm = true;
            // a value-migration zone sits on the edge of the previous value area by construction, so its "outside
            // value" filter reads the 30-day composite's value area instead (where "all the business is being done")
            if (made.vm ? cfg.valueMigrationRequireOutside : cfg.sessionRequireOutside) made.insideValue = made.vm ? insideComposite(made.zoneNear, made.zoneFar) : insidePriorValue(made.zoneNear, made.zoneFar);
            made.trades = s?.trades ?? 0;
            s = made;
            sLegs.set(key, s);
          }
          if (!s || s.dead) continue;
          if (s.touchIndex == null) {
            // the band follows ATR until price reaches it
            s.zoneNear = dir === 'up' ? l.price + sBand : l.price - sBand;
            s.zoneFar = dir === 'up' ? l.price - sBand : l.price + sBand;
          }
          // provisional target from the level (the decision re-measures it from the entry)
          const t = sessionTarget(lv, dir === 'up' ? 'long' : 'short', l.price, bars, sessionStart, i);
          [s.target, s.targetName] = t ? [t.price, t.name] : [NaN, undefined];
          sessLegs.push(s);
        }
      }
    }
    // ── stacked value-area highs (`valueStack`): the box around the sessions' clustered highs, a long location (and,
    // with `valueStackShort`, the lows' box, a short one) ──
    const st = vsOn && sessionStart > 0 ? valueStackOf(sessionStart) : null;
    for (const dir of ['up', 'down'] as const) {
      const edge = dir === 'up' ? st?.ceiling : st?.floor;
      if (!edge) continue;
      // `valueStackMinBand`: a thinner box is widened to this % of the price, around its middle (OURS)
      const need = (cfg.valueStackMinBand ?? 0) / 100 * ((edge.lo + edge.hi) / 2);
      const mid = (edge.lo + edge.hi) / 2;
      const box: StackedEdge = edge.hi - edge.lo >= need ? edge : { ...edge, lo: mid - need / 2, hi: mid + need / 2 };
      const key = `v${sessionStart}|${dir}`;
      let s = sLegs.get(key) ?? null;
      const again = s?.dead && s.deadAt != null && s.deadAt < i && s.trades < cfg.legTrades;
      // the box is known before the open, so a session that opens at the ceiling or above it has the location from its
      // first candle: on 13 Aug (`XEQ` 10:40–11:32) price opened right at the level and that opening candle alone was the
      // sell-off, its failure and the flip (open 29,912, low 29,863, close 29,947; box 29,900–29,950)
      const atOpen = i === sessionStart && (dir === 'up' ? b.open >= box.lo : b.open <= box.hi);
      // later: price up at the ceiling or through it, a close at or above the box's bottom ("push above this level and
      // … hold outside of it"). The floor mirrors it.
      if ((!s || again) && (atOpen || (dir === 'up' ? b.close >= box.lo : b.close <= box.hi))) {
        const made = makeStackLeg(box, dir, i);
        if (atOpen) {
          made.fromOpen = i;
          made.seen = i - 1; // `bring` reads this candle too
        }
        if (cfg.valueStackRequireOutside) made.insideValue = insideComposite(made.zoneNear, made.zoneFar);
        made.trades = s?.trades ?? 0;
        s = made;
        sLegs.set(key, s);
      }
      if (s && !s.dead) {
        // provisional target from the box (the decision re-measures it from the entry)
        const t = stackTarget(dir === 'up' ? 'long' : 'short', s.zoneNear, i);
        [s.target, s.targetName] = t ? [t.price, t.name] : [NaN, undefined];
        sessLegs.push(s);
      }
    }
    // ── weekly value-area levels (`weeklyLevels`): wVAH, wPOC, wVAL, each a zone as a previous-session level ──
    if (wkOn || cpNote || nearWk !== 'off') {
      const dayOpens = arMarket(tz).hasAsia && i > sessionStart && minute >= arMarket(tz).window.start && minuteOf(bars[i - 1]!.time, tz) < arMarket(tz).window.start;
      if (i === sessionStart || dayOpens) wkAsOf = i;
      // the overnight read's zones end where the day session's read takes over (not one a waiting entry came from)
      if (dayOpens)
        for (const l of [...sLegs.values(), ...failLegs.values()])
          if ((l.wk || l.cp) && !l.dead && pending?.leg !== l) {
            l.dead = 'expired';
            l.deadAt = i;
          }
    }
    const wk = wkOn && sessionStart > 0 && sBand > 0 ? weekAt(sessionStart, wkAsOf) : null;
    if (wk) {
      // the levels are marked before the open, so on the first candle the open says which side price is on: an opening
      // candle that comes straight back to the level has reached it (as `valueStack` reads its box)
      const ref = i === wkAsOf ? b.open : b.close;
      const side = (p: number) => (ref > p + sBand ? 'up' : ref < p - sBand ? 'down' : null);
      for (const l of wk.levels) {
        for (const dir of ['up', 'down'] as const) {
          const key = levelKey(l, 'w', wkAsOf, dir);
          let s = sLegs.get(key) ?? null;
          const again = s?.dead && s.deadAt != null && s.deadAt < i && s.trades < cfg.legTrades;
          if ((!s || again) && side(l.price) === dir) {
            const made = makeSessionLeg(l, dir, sBand, i);
            made.wk = true;
            if (i === wkAsOf) {
              made.fromOpen = i;
              made.seen = i - 1; // `bring` reads this candle too
            }
            made.level = { ...made.level!, kind: 'weekly', labels: [wk.label] };
            if (cfg.weeklyRequireOutside === true) made.insideValue = insideComposite(made.zoneNear, made.zoneFar);
            made.trades = s?.trades ?? 0;
            s = made;
            sLegs.set(key, s);
          }
          if (!s || s.dead) continue;
          if (s.touchIndex == null) {
            s.zoneNear = dir === 'up' ? l.price + sBand : l.price - sBand;
            s.zoneFar = dir === 'up' ? l.price - sBand : l.price + sBand;
          }
          const t = weeklyTarget(dir === 'up' ? 'long' : 'short', l.price, i, l.price);
          [s.target, s.targetName] = t ? [t.price, t.name] : [NaN, undefined];
          sessLegs.push(s);
        }
      }
    }
    // ── 30-day composite levels (`compositeLevels`): cVAH and cVAL (and cPOC), each a zone as a previous-session level ──
    if (cpOn && sessionStart > 0 && sBand > 0) {
      const cp = compositeAt(sessionStart, wkAsOf);
      // marked before the open, so on the first candle the open says which side price is on (as `weeklyLevels`)
      const ref = i === wkAsOf ? b.open : b.close;
      // `compositeMeet`: one zone per pair of edges that meet, instead of each edge on its own
      const meets = meetMax > 0 ? compositeMeetsAt(cp.levels, priorValueAt(wkAsOf), meetMax).meets : null;
      const zones: (SessionLevel & Partial<CompositeMeet>)[] = meets ?? cp.levels;
      for (const l of zones) {
        if (l.name === 'cPOC' && cfg.compositePoc !== true) continue;
        const meet = l.lo != null && l.hi != null ? { lo: l.lo, hi: l.hi } : undefined;
        // the zone: the level's band, and with two edges at least from the one to the other
        const top = Math.max(l.price + sBand, meet?.hi ?? -Infinity);
        const bottom = Math.min(l.price - sBand, meet?.lo ?? Infinity);
        for (const dir of ['up', 'down'] as const) {
          const key = `c${wkAsOf}|${l.name}|${dir}`;
          let s = sLegs.get(key) ?? null;
          const again = s?.dead && s.deadAt != null && s.deadAt < i && s.trades < cfg.legTrades;
          if ((!s || again) && (dir === 'up' ? ref > top : ref < bottom)) {
            const made = makeSessionLeg(l, dir, sBand, i);
            made.cp = true;
            if (meet) made.meet = meet;
            if (i === wkAsOf) {
              made.fromOpen = i;
              made.seen = i - 1; // `bring` reads this candle too
            }
            made.level = { ...made.level!, kind: 'composite', labels: [`${cp.sessions} sessions`, ...(meet ? [`${meet.lo.toFixed(2)}–${meet.hi.toFixed(2)}`] : [])] };
            if (cfg.compositeRequireOutside === true && !meet) made.insideValue = insidePriorValue(made.zoneNear, made.zoneFar);
            made.trades = s?.trades ?? 0;
            s = made;
            sLegs.set(key, s);
          }
          if (!s || s.dead) continue;
          if (s.touchIndex == null) {
            // the band follows ATR until price reaches it
            s.zoneNear = dir === 'up' ? top : bottom;
            s.zoneFar = dir === 'up' ? bottom : top;
          }
          const t = compositeTarget(dir === 'up' ? 'long' : 'short', l.price, i, l.price, meet);
          [s.target, s.targetName] = t ? [t.price, t.name] : [NaN, undefined];
          sessLegs.push(s);
        }
      }
    }
    // ── levels marked before the day session (`usSessionLevels`, `oldLevels`), each a zone as a previous-session level ──
    if (usOn || oldOn) {
      const today = tradingDay(b.time, tz);
      if (today !== mkDay) {
        mkDay = today;
        mkAsOf = -1;
        // yesterday's marks end here, also when a stray candle hid the break between the two days (not one an order came from)
        for (const l of sLegs.values())
          if (l.mk && !l.dead && pending?.leg !== l) {
            l.dead = 'expired';
            l.deadAt = i;
          }
      }
      if (mkAsOf < 0 && (!market.hasAsia || (minute >= market.window.start && minute < market.window.end))) mkAsOf = i;
    }
    if (mkAsOf >= 0 && sessionStart > 0 && sBand > 0) {
      // marked before the open, so on the first candle the open says which side price is on (as `weeklyLevels`)
      const ref = i === mkAsOf ? b.open : b.close;
      for (const l of marksAt(mkAsOf)) {
        for (const dir of ['up', 'down'] as const) {
          const key = `m${mkAsOf}|${l.set}|${l.name}|${dir}`;
          let s = sLegs.get(key) ?? null;
          const again = s?.dead && s.deadAt != null && s.deadAt < i && s.trades < cfg.legTrades;
          if ((!s || again) && (dir === 'up' ? ref > l.price + sBand : ref < l.price - sBand)) {
            const made = makeSessionLeg(l, dir, sBand, i);
            made.mk = l.set;
            if (i === mkAsOf) {
              made.fromOpen = i;
              made.seen = i - 1; // `bring` reads this candle too
            }
            made.level = { ...made.level!, kind: l.set === 'us' ? 'us session' : 'old', labels: [l.label] };
            made.trades = s?.trades ?? 0;
            s = made;
            sLegs.set(key, s);
          }
          if (!s || s.dead) continue;
          if (s.touchIndex == null) {
            // the band follows ATR until price reaches it
            s.zoneNear = dir === 'up' ? l.price + sBand : l.price - sBand;
            s.zoneFar = dir === 'up' ? l.price - sBand : l.price + sBand;
          }
          const t = markedTarget(l.set, dir === 'up' ? 'long' : 'short', l.price, i, l.price);
          [s.target, s.targetName] = t ? [t.price, t.name] : [NaN, undefined];
          sessLegs.push(s);
        }
      }
    }
    // ── broken equal highs (`equalHighs`): the old resistance as a long location once price has broken it and is above it ──
    if (eqOn && sessionStart > 0 && sBand > 0) {
      for (const l of eqLegs.values()) if (l.dead === 'invalidated') eqCancelled.add(l.eq!.lastPeak);
      // a level broken before the open is marked by then, so on the first candle the open says which side price is on
      const atOpen = i === sessionStart;
      const standing = equalHighsAt(sessionStart, prevSessionStart, atOpen ? i - 1 : i);
      for (const e of standing) {
        if (eqCancelled.has(e.lastPeak)) continue;
        const key = `q${sessionStart}|${e.lastPeak}`;
        let s = eqLegs.get(key) ?? null;
        const again = s?.dead && s.deadAt != null && s.deadAt < i && s.trades < cfg.legTrades;
        if ((!s || again) && (atOpen ? b.open : b.close) > e.price + sBand) {
          const made = makeSessionLeg({ name: 'EQH', price: e.price }, 'up', sBand, i);
          made.key = `${key}|${i}`;
          made.eq = e;
          if (atOpen) {
            made.fromOpen = i;
            made.seen = i - 1; // `bring` reads this candle too
          }
          const what = `${e.tops.length} equal highs ${e.tops.map((p) => p.toFixed(2)).join(' · ')}, broken ${fmtWhen(e.brokenTime, shownTz)}`;
          made.level = { ...made.level!, kind: 'equal highs', labels: [what] };
          if (cfg.eqhRequireOutside === true) made.insideValue = insidePriorValue(made.zoneNear, made.zoneFar);
          made.trades = s?.trades ?? 0;
          s = made;
          eqLegs.set(key, s);
        }
        if (!s || s.dead) continue;
        if (s.touchIndex == null) {
          // the band follows ATR until price reaches it
          s.zoneNear = e.price + sBand;
          s.zoneFar = e.price - sBand;
        }
        const t = equalHighsTarget(e, e.price, i);
        [s.target, s.targetName] = t ? [t.price, t.name] : [NaN, undefined];
        sessLegs.push(s);
      }
      // closed back below its peaks (or out of the two sessions) before it was reached: no longer a level to retest
      for (const [key, l] of eqLegs)
        if (!l.dead && l.touchIndex == null && key.startsWith(`q${sessionStart}|`) && !standing.some((e) => e.lastPeak === l.eq!.lastPeak)) {
          l.dead = 'invalidated';
          l.deadAt = i;
        } else if (!l.dead && l.touchIndex != null && key.startsWith(`q${sessionStart}|`) && !sessLegs.includes(l)) sessLegs.push(l);
    }
    // ── thin fair value gaps (`fvg`): a gap completed by this candle, thin when the displacement candle has an LVN in it ──
    const fvgLegs: Leg[] = [];
    if (fvgOn) {
      const gap = i - 2 >= sessionStart ? fvgGapAt(bars, i) : null;
      // 'first': the first gap printed after the range completes, either way (his indicator: `sessionComplete and not
      // fvgDetected and time >= endTime`, `_tzR` 2:21); the range here is the opening range (`ibMinutes`), the NSE
      // stand-in for his Asia range (ours). 'all': every thin gap from the open.
      const first = fvgMode(cfg) === 'first';
      if (gap && (!first || (ibRange != null && i > ibRange.doneAt))) {
        const firstKey = `${sessionStart}`;
        const counts = !first || !fvgFirstSeen.has(firstKey);
        if (first) fvgFirstSeen.add(firstKey);
        const thin = counts ? thinFvg(gap, fps?.[i - 1]) : null;
        if (thin) {
          const made = makeFvgLeg(thin, i);
          if (cfg.fvgRequireOutside === true) made.insideValue = sessionStart > 0 ? insidePriorValue(made.zoneNear, made.zoneFar) : null;
          fvgLegMap.set(made.key, made);
        }
      }
      for (const l of fvgLegMap.values()) {
        if (l.dead) continue;
        // provisional target from the LVN (the decision re-measures it from the entry)
        const t = fvgTarget(l, l.dir === 'up' ? 'long' : 'short', l.zoneNear, i);
        [l.target, l.targetName] = t ? [t.price, t.name] : [NaN, undefined];
        fvgLegs.push(l);
      }
    }
    // ── the first hour's range as locations (`ibLevels`): failed auction at its edges, continuation at its middle ──
    const ibLegs: Leg[] = [];
    if (cfg.ibLevels && ibRange && i > ibRange.doneAt && sBand > 0) {
      const { hi, lo } = ibRange;
      const mid = (hi + lo) / 2;
      const span = hi - lo;
      const vwap = vwapVol > 0 ? vwapPv / vwapVol : null;
      const pos = (ibRange.close - lo) / span;
      const trendDir: 'up' | 'down' | null = pos >= 2 / 3 ? 'up' : pos <= 1 / 3 ? 'down' : null;
      const setups: { name: 'IBL' | 'IBH' | 'IBM'; price: number; dir: 'up' | 'down'; near: number; far: number; target: number; targetName: string }[] = [
        // failed auction: the zone is just outside the edge (a trade there is a break); the target is the middle
        { name: 'IBL', price: lo, dir: 'up', near: lo, far: lo - span / 2, target: mid, targetName: 'IB middle' },
        { name: 'IBH', price: hi, dir: 'down', near: hi, far: hi + span / 2, target: mid, targetName: 'IB middle' },
      ];
      if (trendDir)
        setups.push({
          name: 'IBM',
          price: mid,
          dir: trendDir,
          near: trendDir === 'up' ? mid + sBand : mid - sBand,
          far: trendDir === 'up' ? mid - sBand : mid + sBand,
          target: trendDir === 'up' ? hi : lo,
          targetName: trendDir === 'up' ? 'IB high' : 'IB low',
        });
      for (const e of setups) {
        const key = `ib${sessionStart}|${e.name}`;
        let l = ibLegMap.get(key) ?? null;
        const again = l?.dead && l.deadAt != null && l.deadAt < i && l.trades < cfg.legTrades;
        // armed from the inner side: inside the range for the edges, the trend's side of the middle for the middle
        const inner = e.dir === 'up' ? b.close > e.near : b.close < e.near;
        if ((!l || again) && inner) {
          const made = makeIbLeg(e.name, e.price, e.dir, e.near, e.far, i, e.target, e.targetName);
          made.trades = l?.trades ?? 0;
          l = made;
          ibLegMap.set(key, l);
        }
        if (!l || l.dead) continue;
        if (e.name === 'IBM' && l.touchIndex == null) {
          // the middle's band follows ATR until price reaches it
          l.zoneNear = e.near;
          l.zoneFar = e.far;
        }
        l.ib = { hi, lo, mid, vwap };
        ibLegs.push(l);
      }
    }
    const baseLevelLegs = [...gammaLegs, ...sessLegs, ...ibLegs, ...fvgLegs];
    // a failure-only run trades no level itself: its zones are followed to see which were closed through
    const allLevelLegs = opts.failureOnly ? [] : [...baseLevelLegs];
    if (liveFails.length) {
      liveFails = liveFails.filter((m) => !m.dead);
      allLevelLegs.push(...liveFails);
    }
    // one that is in two of these lists is brought twice, and the second time does nothing
    if (keepActive) bring(active!);
    if (weekLeg) bring(weekLeg);
    if (swingLeg) bring(swingLeg);
    for (const l of baseLevelLegs) bring(l);
    for (const l of allLevelLegs) bring(l);
    // `levelFailure`: a level touched and closed through this candle, after at least one candle of defence, becomes
    // a location for the other side (the defenders failed)
    if (cfg.levelFailure) {
      for (const l of [...gammaLegs, ...sessLegs]) {
        if (l.level && l.touchIndex != null && !l.fail) {
          const lk = `${sessionStart}|${l.noun}|${l.level.name}`;
          if (!firstTouch.has(lk)) firstTouch.set(lk, l.key);
        }
      }
      for (const l of [...gammaLegs, ...sessLegs]) {
        if (cfg.levelFailureKey && l.level && (l.level.name.startsWith('pLVN') || firstTouch.get(`${sessionStart}|${l.noun}|${l.level.name}`) !== l.key)) continue;
        const touched = l.outsideTouch != null && i - l.outsideTouch <= cfg.confirmWithin ? l.outsideTouch : l.touchIndex;
        if (l.dead !== 'invalidated' || l.deadAt !== i || touched == null || touched >= i) continue;
        if (l.trades > 0 || !l.level || l.vm || l.vs || l.fvg || l.eq || l.cp || l.mk || l.fail || failLegs.has(`${l.key}|fail`)) continue;
        const m = makeFailureLeg({ ...l, touchIndex: touched, outsideTouch: undefined }, bars, i);
        failLegs.set(m.key, m);
        liveFails.push(m);
        allLevelLegs.push(m);
      }
    }
    // ── "location within location" (`gammaInsideFib` …): such a level counts only inside a live Fib zone of its
    // direction (premium for a short, discount for a long), and aims at that zone's leg end, his draw on liquidity ──
    const fibHosts = [cfg.range !== 'swing' ? weekLeg : null, cfg.range !== 'week' ? swingLeg : null];
    const hostOf = (l: Leg): Leg | null => {
      const p = l.level?.price ?? l.zoneNear;
      for (const h of fibHosts) {
        if (!h || h.dead === 'invalidated' || h.dead === 'extended' || h.dir !== l.dir) continue;
        if (h.knownAt != null && h.knownAt > i) continue;
        if (cfg.requireOutsideValue && h.insideValue) continue;
        // the part of the zone past value (`touchEdge`), else the whole zone
        const hn = nearEdge(h);
        if (p >= Math.min(hn, h.zoneFar) && p <= Math.max(hn, h.zoneFar)) return h;
      }
      return null;
    };
    const levelLegs: Leg[] = [];
    for (const l of allLevelLegs) {
      // a failed weekly level is a location on its own: his short of 19 Nov (`KYzWjSurVqE` 11:32) was at the weekly VAH,
      // about 40% up the range, and he never asks for premium there. The Fib nesting is the course's, for a level that holds
      if (!insideFibOf(cfg, l) || (l.wk && l.fail)) {
        l.fibHost = undefined;
        levelLegs.push(l);
        continue;
      }
      const h = l.dead ? null : hostOf(l);
      if (h) {
        l.fibHost = h;
        l.target = h.target;
        l.targetName = `the ${h.noun}'s end (his draw on liquidity)`;
        levelLegs.push(l);
        continue;
      }
      if (!l.dead && l.touchIndex != null && !(pending && pending.leg === l)) {
        const idea = l.dir === 'up' ? 'long' : 'short';
        if (l.fibHost) {
          // its Fib zone closed past the 0.886 (or a new range replaced it): the setup at this level ends with it
          skips.push({ index: i, price: b.close, dir: idea, step: 'location', reason: `${fibZoneText(l.fibHost)} is no longer live: the ${idea} at ${locName(l)} inside it is cancelled` });
          l.dead = 'invalidated';
          l.deadAt = i;
        } else {
          // reached outside any Fib zone: marked once; a touch counts again once a Fib zone covers the level
          const key = `${sessionStart}|${sourceOf(l)}|${l.level?.name ?? l.key}|${l.dir}`;
          if (!outsideFibNoted.has(key)) {
            outsideFibNoted.add(key);
            skips.push({
              index: i,
              price: b.close,
              dir: idea,
              step: 'location',
              reason: `price reached ${locName(l)}, which is not inside a ${l.dir === 'up' ? 'discount' : 'premium'} Fib zone: only a level inside one is traded (his "location within location")`,
            });
          }
          // the defence of a weekly level starts here whatever the Fib zone: `levelFailure` reads it
          if (l.wk && (l.outsideTouch == null || i - l.outsideTouch > cfg.confirmWithin)) l.outsideTouch = l.touchIndex;
          l.touchIndex = null;
          l.extremeIndex = null;
        }
      }
      l.fibHost = undefined;
    }
    // the session break ended it (above, in `bring`): choose afresh on the session's first candle, so today's zones are
    // read from 09:15. (A zone cancelled during the session stays shown on the candle that cancelled it.)
    if (keepActive && i === sessionStart && (active!.dead || active!.touchIndex == null)) keepActive = false;
    if (!keepActive) {
      const live = (l: Leg | null) => (l && !l.dead ? l : null);
      const touched = (l: Leg | null) => (l && !l.dead && l.touchIndex != null ? l : null);
      if (cfg.range === 'week') active = weekLeg;
      else if (cfg.range === 'swing') active = swingLeg;
      else {
        // both: a zone price has reached wins (the week range first); otherwise show the live one nearer to price
        const w = live(weekLeg);
        const s = live(swingLeg);
        const dist = (l: Leg) => Math.abs(b.close - l.zoneNear);
        active =
          touched(weekLeg) ?? touched(swingLeg) ?? (w && s ? (dist(s) < dist(w) ? s : w) : (w ?? s ?? weekLeg ?? swingLeg));
      }
      // Fib zones switched off as locations (`fibZones`): the legs are still followed (the week range's trend), never traded
      if (!cfg.fibZones) active = null;
    }
    // a gamma or previous-session level price has reached is the location, unless a Fib zone already is; with no live
    // Fib zone, the nearest
    if (!keepActive && levelLegs.length && !(active && !active.dead && active.touchIndex != null)) {
      const near = (l: Leg) => Math.abs(b.close - l.zoneNear);
      // a level-failure zone yields to any other location price has reached (it is an extra, not a replacement)
      const byNear = levelLegs.filter((l) => !l.dead).sort((x, y) => (x.fail ? 1 : 0) - (y.fail ? 1 : 0) || near(x) - near(y));
      const hit = byNear.find((l) => l.touchIndex != null);
      if (hit) active = hit;
      else if ((!active || active.dead) && byNear[0]) active = byNear[0];
    }
    // `gamma: 'levels'`, "the place to trade is the one price is in now": a location price reached and has since left,
    // while this candle trades in another live zone that price has reached, gives way to that one (26 Nov: the HVL
    // short stayed the location for an hour after price had dropped into the Fib zone and the put wall)
    if ((cfg.gamma === 'levels' || cfg.sessionLevels === 'on' || vmOn || vsOn || wkOn || eqOn || cpOn || usOn || oldOn || cfg.ibLevels || fvgOn) && active && !active.dead && active.touchIndex != null && !inZone(active, b)) {
      const others = [...(cfg.fibZones ? [weekLeg, swingLeg] : []), ...levelLegs].filter(
        (l): l is Leg => l != null && l !== active && !l.dead && l.touchIndex != null && inZone(l, b),
      );
      // a Fib zone first (a gamma level inside it is named there), then the gamma level nearest the close
      const pick = others.find((l) => !l.level) ?? others.sort((x, y) => Math.abs(b.close - x.zoneNear) - Math.abs(b.close - y.zoneNear))[0];
      if (pick) active = pick;
    }
    const leg = active;
    // the week range sets its own trend: its direction, unclear once a candle closed past its 0.886
    const weekTrend: Bias = !weekLeg || weekLeg.dead === 'invalidated' ? 'neutral' : weekLeg.dir === 'up' ? 'bull' : 'bear';
    if (cfg.range === 'week') trend = weekTrend;
    else if (leg?.noun === 'week range' || (!leg && cfg.range === 'both')) trend = weekTrend;
    else if (structural) trend = legTrend;

    // ── the four steps at this candle ── (built now, or with `decisionsOnly` only once an entry is decided on it)
    let mtf = null as MtfRead | null;
    const buildChecks = (): Record<StepKey, Check> => {
      // gamma notes for a Fib zone's location line: a major level inside the zone, and the nearest level being watched
      let stacked: string | undefined;
      let watching: string | undefined;
      // gamma 'off' is context only: the same fresh snapshot names levels in the location line, and decides nothing
      const ctxSnap = gSnap ?? (cfg.gamma === 'off' ? freshSnap(i) : null);
      if (ctxSnap && leg && !leg.level && !leg.dead) {
        const [lo, hi] = [Math.min(leg.zoneNear, leg.zoneFar), Math.max(leg.zoneNear, leg.zoneFar)];
        const inside = levelsOf(ctxSnap).filter((l) => isMajor(l) && l.price >= lo && l.price <= hi);
        if (inside.length) stacked = `${inside.map(levelName).join(', ')} inside the zone: his "location within location"`;
      }
      if (cfg.gamma === 'off' && ctxSnap) {
        const near = levelsOf(ctxSnap)
          .filter(isMajor)
          .sort((x, y) => Math.abs(b.close - x.price) - Math.abs(b.close - y.price))[0];
        if (near)
          watching = `gamma context: ${levelName(near)} ${Math.abs(b.close - near.price).toFixed(2)} ${near.price >= b.close ? 'above' : 'below'}`;
      }
      if (levelLegs.length && !leg?.level) {
        const g = levelLegs.filter((l) => !l.dead).sort((x, y) => Math.abs(b.close - x.zoneNear) - Math.abs(b.close - y.zoneNear))[0];
        if (g?.level)
          watching = `${nounOf(g)} ${levelName(g.level)}: ${g.dir === 'up' ? 'long if sellers' : 'short if buyers'} fail there, ${Math.abs(b.close - g.level.price).toFixed(2)} away`;
      }
      const gammaEnv = (l: Leg): Check => {
        const ext = extendedMove(l, movesNow(sessionStart > 0 ? bars[sessionStart - 1]!.close : null), dayMoves, cfg);
        if (structural) {
          const s4 = struct4h![i];
          const choppy = chopNote(i);
          return gammaEnvCheck(l, s4 ? s4.dir : null, s4 ? `${tf} ${dirWord[s4.dir]} (${s4.why})` : '', choppy, cfg, ext, s4 ?? null);
        }
        const [e1, e4] = [env1hAt(i), env4hAt(i)];
        const choppy = e1?.env === 'compression' || e4?.env === 'compression' ? 'choppy on the 1h/4h, no trade' : null;
        return gammaEnvCheck(l, e1 && e4 ? trend : null, `1h trend ${trendWord[trend]}`, choppy, cfg, ext);
      };
      const checks: Record<StepKey, Check> = {
        environment: leg?.level
          ? gammaEnv(leg)
          : structural
            ? structureCheck(struct4h![i] ?? null, struct1hAt(i), chopNote(i), trend, leg, cfg, tf)
            : envCheck(env1hAt(i)!, env4hAt(i)!, trend, leg, cfg),
        location: alsoWatching(locationCheck(leg, b, cfg, { bars, tz: shownTz, sessionStart, stacked, watching }), leg, weekLeg, swingLeg),
        path: pathCheck(leg, b.close, avrAt(avr, i), market),
        confirmation: !leg
          ? { state: 'wait', text: 'no zone yet' }
          : leg.dead
            ? { state: 'wait', text: 'no live zone (see Location)' }
            : { state: 'wait', text: 'waiting for price to reach the zone' },
      };
      if (leg?.fibHost && !leg.dead) {
        const where = `inside ${fibZoneText(leg.fibHost)}: his "location within location"`;
        const c = checks.location;
        checks.location = { ...c, text: `${c.text} · ${where}`, ...(c.lines ? { lines: [...c.lines, { state: 'pass' as CheckState, text: where }] } : {}) };
      }
      if (rvol) checks.environment = volumeCheck(checks.environment, rvol(i), cfg.minVolume, b.time, chartSecs, shownTz);
      if (cfg.ibRead && ibRange) checks.environment = firstHourNote(checks.environment, ibRange.hi - ibRange.lo, ibRanges);
      mtf = mtfAt ? mtfAt(i) : null;
      if (cpNote) checks.location = compositeNote(checks.location, sessionStart > 0 ? compositeAt(sessionStart, wkAsOf) : null, b.close, sessionStart > 0 && meetMax > 0 ? compositeMeetsAt(compositeAt(sessionStart, wkAsOf).levels, priorValueAt(wkAsOf), meetMax) : null);
      if (vmOn) checks.location = migrationNote(checks.location, migrationAt(sessionStart), b.close, cfg.valueMigrationFlip === true ? readAt(i, true) : null);
      if (vsOn) checks.location = stackNote(checks.location, valueStackOf(sessionStart), b.close, stackOptsOf(cfg));
      return checks;
    };
    const checks: Record<StepKey, Check> = opts.decisionsOnly ? { environment: UNREAD, location: UNREAD, path: UNREAD, confirmation: UNREAD } : buildChecks();
    if (open) {
      checks.confirmation = { state: 'pass', text: `in a ${open.dir} from ${open.entry.toFixed(2)}` };
    } else if (pending) {
      checks.confirmation = { state: 'pass', text: `confirmed; order waiting at ${pending.limit.toFixed(2)}` };
    } else if (leg && !leg.dead && leg.touchIndex != null && leg.extremeIndex != null) {
      const long = leg.dir === 'up';
      const side: FlowSide = long ? 'long' : 'short';
      const ext = bars[leg.extremeIndex]!;
      const read = stepFour(i, leg, side);
      const flow = read.flow;
      const flips = flow != null;
      const waitText = read.text;
      const inWindow = hours.open(minute);
      if (i - leg.touchIndex > cfg.confirmWithin) {
        const rearmed = retire(leg, 'expired', i);
        ends.push({ index: i, dir: long ? 'long' : 'short', source: sourceOf(leg), where: locName(leg), flipped: false });
        const reason = leg.flowNoData
          ? `${noFp} for the order-flow check`
          : `no absorption + delta flip within ${cfg.confirmWithin} candles of the touch`;
        if (rearmed) {
          // the week range: price may still be in the zone, so watch again (not a decision, so no skip mark)
          checks.confirmation = { state: 'wait', text: `no confirmation within ${cfg.confirmWithin} candles; watching the zone again` };
        } else {
          skips.push({ index: i, price: bars[i]!.close, dir: long ? 'long' : 'short', step: 'confirmation', reason });
          checks.confirmation = { state: 'fail', text: 'no confirmation came in time' };
        }
      } else if (!flips || i > lastDecidable) {
        checks.confirmation = { state: 'wait', text: waitText };
      } else if (!inWindow) {
        checks.confirmation = { state: 'fail', text: `confirmed at ${fmtTime(b.time, tz)} ${market.clock}, outside the ${windowText(cfg)} ${market.clock} window` };
        ends.push({ index: i, dir: long ? 'long' : 'short', source: sourceOf(leg), where: locName(leg), flipped: true, why: 'time' });
        skips.push({ index: i, price: bars[i]!.close, dir: long ? 'long' : 'short', step: 'confirmation', reason: `confirmation outside ${windowText(cfg)} ${market.clock} time` });
        retire(leg, 'used', i);
      } else if (closesAt >= hours.flat) {
        // confirmed by a candle that closes at the flat time: any entry would be flattened at once
        checks.confirmation = { state: 'fail', text: `confirmed by the candle closing at ${hhmm(Math.min(minute + chartSecs / 60, 1439))} ${market.clock}: no time left before the ${hhmm(cfg.flatAt)} flat` };
        ends.push({ index: i, dir: long ? 'long' : 'short', source: sourceOf(leg), where: locName(leg), flipped: true, why: 'time' });
        skips.push({ index: i, price: bars[i]!.close, dir: long ? 'long' : 'short', step: 'confirmation', reason: `confirmed at the ${hhmm(cfg.flatAt)} ${market.clock} flat time: no time left for the trade` });
        retire(leg, 'used', i);
      } else {
        if (opts.decisionsOnly) Object.assign(checks, buildChecks());
        checks.confirmation = { state: 'pass', text: waitText };
        const decision = decide(checks, cfg);
        const dir = long ? 'long' : 'short';
        // `…ValueBias`: this direction against the day's value-migration read (up / down; sideways says nothing)
        const vMode = valueBiasOf(cfg, leg);
        const vFlip = valueFlipOf(cfg, leg);
        const vr = vMode !== 'off' || (leg.vm && vFlip) ? readAt(i, vFlip) : null;
        const vRead = vMode !== 'off' && vr ? vr.bias : 'balance';
        const vBias: 'with' | 'against' | null = vRead === 'balance' ? null : (vRead === 'up') === long ? 'with' : 'against';
        // `valueMigrationFlip`: the zone came from a read that has since gone sideways (today's value is back in prior value)
        const vmFlipped = leg.vm === true && vFlip && vr != null && vr.bias !== (long ? 'up' : 'down');
        // `mtfBias`: this direction against the lower and higher timeframes' sentiment
        const mSide = mtf ? mtfSide(mtf, dir) : null;
        // `…TrendUsed`: the 4h read points this way, but most of the move it was read from is gone
        const turnModes = turnModesOf(cfg, sourceOf(leg));
        const back = turnModes.used !== 'off' && struct4h?.[i]?.dir === (long ? 'bull' : 'bear') ? givenBack(moves4h?.[i], dir, b.close) : null;
        const used = back != null && back >= turnModes.share ? back : null;
        // `…VwapSide`: this close against the session's volume-weighted average price so far
        const dayVwap = turnModes.vwap !== 'off' && vwapVol > 0 ? vwapPv / vwapVol : null;
        const badVwap = wrongSideOfVwap(dir, b.close, dayVwap) ? dayVwap : null;
        const turn: Pick<ArTrade, 'trendUsed' | 'wrongVwap'> = { ...(used != null ? { trendUsed: used } : {}), ...(badVwap != null ? { wrongVwap: badVwap } : {}) };
        const buffer = (a14[i] ?? Math.abs(ext.high - ext.low)) * cfg.stopBuffer;
        // continuation: the stop goes past the stack candle, the entry is the retest's close or the stack's edge
        const cont = read.cont;
        // `fvgTrade: 'k41n'`: limit at the absorption candle's POC row edge, stop past that candle, 2R (see the setting)
        const k41n = !cont && leg.fvg != null && fvgTradeOf(cfg) === 'k41n' && flow != null && fps?.[flow.absorbIndex] != null;
        // `eqhTrade: 'k41n'`: the same limit and stop at broken equal highs; the target is the high since the break, 2R at least
        const eqHis = !cont && leg.eq != null && eqhTradeOf(cfg) === 'k41n' && flow != null && fps?.[flow.absorbIndex] != null;
        const absBar = k41n || eqHis ? bars[flow!.absorbIndex]! : null;
        const stop = cont ? (long ? cont.ext - buffer : cont.ext + buffer) : absBar ? (long ? absBar.low - buffer : absBar.high + buffer) : long ? ext.low - buffer : ext.high + buffer;
        const lvn = !cont && cfg.entry === 'lvn' ? lvnPrice(b, fps?.[i], side) : null;
        // `range2Entry: 'level'`: a limit at the low candle's high (a short: its low), the level the shift closed past
        const lowCandle = !cont && cfg.flowRule === 'range2' && cfg.range2Entry === 'level' && flow && flow.absorbIndex < i ? bars[flow.absorbIndex] : null;
        const absFp = k41n || eqHis ? fps![flow!.absorbIndex]! : null;
        const rule: ArTrade['entryRule'] = k41n || eqHis
          ? 'poc'
          : cont
          ? cfg.contEntry === 'stack'
            ? 'stack'
            : 'close'
          : lowCandle
            ? 'level'
            : cfg.entry === 'close'
            ? 'close'
            : lvn != null
              ? 'lvn'
              : 'mid';
        const entryPx =
          rule === 'poc' ? (long ? pocPrice(absFp!) + absFp!.step / 2 : pocPrice(absFp!) - absFp!.step / 2) : rule === 'close' ? b.close : rule === 'stack' ? cont!.edge : rule === 'level' ? (long ? lowCandle!.high : lowCandle!.low) : (lvn ?? (b.high + b.low) / 2);
        // gamma: the regime at this close, and the target (levels only from a fresh snapshot)
        const snap = snapFor(i);
        const g = readOf(snap, b.close);
        let target = leg.target;
        let gamma: TradeGamma | null = null;
        let lvl: string | null = null;
        // `gammaNearLevel: 'skip'`: a level nearer than this cannot pay `minRR`, so it is no target (k41n has no `minRR`)
        const near = cfg.gammaNearLevel === 'skip' && !k41n ? cfg.minRR * Math.abs(entryPx - stop) : 0;
        if (leg.noun === 'ib level') {
          // an IB zone: its target was set with it (the middle for a failed auction, the far edge for a continuation)
          target = leg.target;
        } else if (k41n) {
          // his FVG target: 1:2 (k41n 15:40)
          target = long ? entryPx + FVG_K41N_R * (entryPx - stop) : entryPx - FVG_K41N_R * (stop - entryPx);
          leg.targetName = `${FVG_K41N_R}R (k41n)`;
        } else if (leg.fvg) {
          // a thin FVG: the move's extreme since the gap past the entry (OURS), else as a previous-session level
          const t = fvgTarget(leg, dir, entryPx, i);
          target = t ? t.price : NaN;
          leg.targetName = t?.name;
        } else if (leg.eq) {
          // broken equal highs: the high made since the break, his "these highs up here"
          const t = equalHighsTarget(leg.eq, entryPx, i);
          target = t ? t.price : NaN;
          leg.targetName = t?.name;
        } else if (leg.wk && leg.level) {
          // a weekly level: the next weekly level past the entry, else as a previous-session level (OURS)
          const t = weeklyTarget(dir, entryPx, i, leg.level.price);
          target = t ? t.price : NaN;
          leg.targetName = t?.name;
        } else if (leg.cp && leg.level) {
          // a composite level traded on its own (OURS); inside a Fib zone the leg's end replaces it below
          const t = compositeTarget(dir, entryPx, i, leg.level.price, leg.meet);
          target = t ? t.price : NaN;
          leg.targetName = t?.name;
        } else if (leg.mk && leg.level) {
          // a marked level: the next mapped level past the entry
          const t = markedTarget(leg.mk, dir, entryPx, i, leg.level.price);
          target = t ? t.price : NaN;
          leg.targetName = t?.name;
        } else if (leg.vs && leg.level) {
          // stacked value: the monthly ceiling past the entry (his target), else as a previous-session level
          const t = stackTarget(dir, entryPx, i);
          target = t ? t.price : NaN;
          leg.targetName = t?.name;
        } else if (leg.noun === 'session level' && leg.level) {
          // a previous-session level: the next one past the entry, else today's high / low so far (OURS)
          const t = sessionTarget(sLevels.get(sessionStart) ?? [], dir, entryPx, bars, sessionStart, i, leg.level.price);
          target = t ? t.price : NaN;
          leg.targetName = t?.name;
        } else if (leg.level) {
          // a gamma-level zone: the next major level past the entry; in positive gamma ("take profit quickly") the
          // first level of any kind before it (`gammaPositiveTarget: 'first'`)
          let next = gSnap ? majorBeyond(gSnap, dir, entryPx, leg.level.price) : null;
          if (gSnap && g?.regime === 'positive' && cfg.gammaPositiveTarget === 'first') {
            const bound = next?.price ?? (long ? Infinity : -Infinity);
            const first = firstLevelBefore(gSnap, dir, entryPx, bound, cfg.gammaScope, 'any', cfg.gammaStack, cfg.gammaDeadShare, near);
            if (first && Math.abs(first.price - leg.level.price) > 1e-9) next = first;
          }
          if (next) target = next.price;
          lvl = next?.name ?? leg.targetName ?? null;
        } else if (gSnap && g) {
          // a Fib zone: positive gamma takes profit at the first level on the way, negative holds to the first major one
          const hit = firstLevelBefore(gSnap, dir, entryPx, leg.target, cfg.gammaScope, g.regime === 'positive' ? 'any' : 'major', cfg.gammaStack, cfg.gammaDeadShare, near);
          if (hit) target = hit.price;
          lvl = hit?.name ?? null;
        }
        // a level inside a Fib zone: the Fib leg's end (his draw on liquidity), then gamma's take-profit-early rule as
        // for a Fib zone, never the level the trade is taken at
        if (leg.fibHost && !eqHis) {
          target = leg.fibHost.target;
          lvl = null;
          if (gSnap && g) {
            const hit = firstLevelBefore(gSnap, dir, entryPx, target, cfg.gammaScope, g.regime === 'positive' ? 'any' : 'major', cfg.gammaStack, cfg.gammaDeadShare, near);
            if (hit && (!leg.level || Math.abs(hit.price - leg.level.price) > 1e-9)) {
              target = hit.price;
              lvl = hit.name;
            }
          }
        }
        // fresh: within `gammaFresh` at this close, whatever the mode (gamma 'off' still says whether it was current)
        const gLevel = leg.noun === 'gamma level';
        if (snap && g) gamma = { ...g, legTarget: gLevel ? target : leg.target, level: lvl, at: gLevel ? (leg.level?.name ?? null) : null, fresh: freshSnap(i) != null };
        // `nearTarget: 'both'`: the nearest level of any kind is the target, and `minRR` is measured to it
        const nearOn = !k41n && !eqHis && (cfg.nearTarget === 'exit' || cfg.nearTarget === 'both');
        if (nearOn && cfg.nearTarget === 'both') {
          const t = nearestTarget(dir, entryPx, i, { name: lvl ?? leg.targetName, price: target }, leg.level?.price, 0, g?.regime);
          target = t ? t.price : NaN;
          lvl = t?.name ?? null;
          leg.targetName = t?.name;
          if (gamma) gamma.level = lvl;
        }
        // no level past the entry to aim at: the reward is unknown, so the rr check below refuses it
        const rr = Number.isFinite(target) ? Math.abs(target - entryPx) / Math.max(1e-9, Math.abs(entryPx - stop)) : 0;
        /** `nearTarget`: where the taken trade exits; `own` = the target its reward ÷ risk was checked against. */
        const exitTarget = (own: number): number =>
          cfg.nearTarget === 'both' ? own : (nearestTarget(dir, entryPx, i, { price: own }, leg.level?.price, NEAR_TARGET_MIN_R * Math.abs(entryPx - stop), g?.regime)?.price ?? own);
        const touch = leg.touchIndex ?? i;
        retire(leg, 'used', i);
        const skipsBefore = skips.length;
        if (decision.fail) {
          skips.push({ index: i, price: bars[i]!.close, dir, step: decision.fail.step, reason: decision.fail.text });
        } else if (vMode === 'block' && vBias === 'against') {
          skips.push({ index: i, price: bars[i]!.close, dir, step: 'environment', reason: `${VALUE_BIAS_REFUSAL} (value is stepping ${vRead}): no ${dir}` });
        } else if (vmFlipped) {
          skips.push({ index: i, price: bars[i]!.close, dir, step: 'environment', reason: `${VALUE_BIAS_REFUSAL}: ${flipWords(vr!)}: no ${dir}` });
        } else if (mtf && mtfMode === 'block' && mSide !== 'with') {
          skips.push({ index: i, price: bars[i]!.close, dir, step: 'environment', reason: `${MTF_REFUSAL}: ${mtfGroupWords(mtf, 'lower')}, ${mtfGroupWords(mtf, 'higher')}: no ${dir}` });
        } else if (turnModes.used === 'block' && used != null) {
          skips.push({ index: i, price: bars[i]!.close, dir, step: 'environment', reason: `${USED_REFUSAL}: price is back over ${Math.round(used * 100)}% of the last ${tf} ${long ? 'rise' : 'fall'}: no ${dir}` });
        } else if (turnModes.vwap === 'block' && badVwap != null) {
          skips.push({ index: i, price: bars[i]!.close, dir, step: 'environment', reason: `${VWAP_REFUSAL}: close ${b.close.toFixed(2)} is ${long ? 'below' : 'above'} ${badVwap.toFixed(2)}: no ${dir}` });
        } else if (!Number.isFinite(target)) {
          skips.push({ index: i, price: bars[i]!.close, dir, step: 'path', reason: `no level ${long ? 'above' : 'below'} the entry ${entryPx.toFixed(2)} to target: no trade` });
        } else if (long ? target <= entryPx : target >= entryPx) {
          // a target the entry is already past (rr measures the distance either way): nothing left to aim at
          skips.push({ index: i, price: bars[i]!.close, dir, step: 'path', reason: `target ${target.toFixed(2)} is ${long ? 'below' : 'above'} the entry ${entryPx.toFixed(2)}: no trade` });
        } else if (eqHis && rr < EQH_MIN_R) {
          skips.push({ index: i, price: bars[i]!.close, dir, step: 'entry', reason: `reward ÷ risk ${rr.toFixed(2)} below ${EQH_MIN_R}, his least at broken equal highs (target ${leg.targetName ?? ''} ${target.toFixed(2)})` });
        } else if (!k41n && !eqHis && rr < cfg.minRR) {
          const why = gamma?.level
            ? ` (target ${gamma.level} ${target.toFixed(2)}: ${gamma.regime} gamma)`
            : leg.noun === 'session level' && leg.targetName
              ? ` (target ${leg.targetName} ${target.toFixed(2)})`
              : '';
          skips.push({ index: i, price: bars[i]!.close, dir, step: 'entry', reason: `reward ÷ risk ${rr.toFixed(2)} below ${cfg.minRR}${why}` });
        } else if (rule === 'close') {
          if (nearOn) target = exitTarget(target);
          else if (cfg.targetR > 0) target = fixedTarget(dir, b.close, stop, target);
          // market order at this (complete) close: managed from the next candle
          const flag = stackAt(dir, b.close, i, i, leg);
          const why = stackSkip(flag, leg);
          if (why) skips.push({ index: i, price: b.close, dir, step: 'entry', reason: why });
          else {
            open = openTrade(leg, touch, dir, b.close, stop, target, i, i, decision.warnings, flag, rule, flow, gamma);
            if (checks.environment.counter) open.against = checks.environment.counter;
            if (vBias) open.valueBias = vBias;
            if (mSide) open.mtfBias = mSide;
            Object.assign(open, turn);
          }
        } else {
          if (nearOn) target = exitTarget(target);
          else if (cfg.targetR > 0 && !k41n && !eqHis) target = fixedTarget(dir, entryPx, stop, target);
          // his FVG order has no time limit ("we want to see it come back, we need to be patient", k41n 14:44): it rests
          // until the flat time. His own fill came 4 candles after the flip (17:40 → 18:00), past the usual 3
          const wait = k41n || eqHis ? Math.max(1, Math.ceil(((hours.flat - closesAt) * 60) / chartSecs)) : cfg.entryWait;
          pending = { leg, dir, limit: entryPx, stop, target, confirmIndex: i, until: i + wait, warnings: decision.warnings, rule, flow, gamma, touch, turn, against: checks.environment.counter, ...(vBias ? { valueBias: vBias } : {}), ...(mSide ? { mtfBias: mSide } : {}) };
        }
        // the footprint confirmed it, and something after that refused it: the trend, the room to the target, reward ÷ risk, a stack
        if (skips.length > skipsBefore) ends.push({ index: i, dir, source: sourceOf(leg), where: locName(leg), flipped: true, why: refusalOf(skips[skips.length - 1]!, checks.environment), note: skips[skips.length - 1]!.reason });
      }
    }

    if (opts.decisionsOnly) continue;
    // written last, so another check's refusal never quotes it
    if (mtf) checks.environment = mtfNote(checks.environment, mtf, mtfMode);
    const planNow = cfg.gamma === 'levels' && cfg.gammaPlan > 0 ? gPlans.get(sessionStart) : undefined;
    const keyLevels = planNow ? { keyLevels: { names: planNow.names, time: bars[planNow.at]!.time } } : {};
    reads.push(
      snaps
        ? { index: i, checks, tradeId: open?.id ?? null, gamma: readOf(snapFor(i), b.close), ...keyLevels }
        : { index: i, checks, tradeId: open?.id ?? null },
    );
  }
  const resting: ArPendingOrder | null = pending
    ? { dir: pending.dir, limit: pending.limit, stop: pending.stop, target: pending.target, confirmIndex: pending.confirmIndex, until: pending.until, rule: pending.rule, warnings: pending.warnings, flow: pending.flow, gamma: pending.gamma }
    : null;
  return { reads, trades, skips, pending: resting, ends };

  /**
   * A setup on this leg is over (confirmation expired, decided, or its order never filled). The week range and a
   * gamma level re-arm, since price may still be in the zone (he re-took the HVL and the put wall the same day),
   * until they have had `legTrades` trades; a swing leg is done. True = re-armed.
   */
  function retire(leg: Leg, why: 'expired' | 'used', i: number): boolean {
    if (leg.noun !== 'swing' && leg.trades < cfg.legTrades) {
      leg.touchIndex = null;
      leg.extremeIndex = null;
      leg.flowNoData = false;
      return true;
    }
    leg.dead = why;
    leg.deadAt = i;
    return false;
  }

  /** His absorption entry (`k41nIqVZaTg`) is how this leg trades: a thin FVG (`fvgTrade`) or broken equal highs (`eqhTrade`). */
  function k41nLeg(leg: Leg): boolean {
    return leg.fvg ? fvgTradeOf(cfg) === 'k41n' : leg.eq != null && eqhTradeOf(cfg) === 'k41n';
  }

  /**
   * `fvgTrade: 'k41n'` (see the setting; broken equal highs, `eqhTrade`, read the level's zone as the gap): candle j in the gap since the touch is absorption when its POC is in the wick
   * past its body at the rejection end and on the absorbed side's quote (the bid for a long); the delta flips on j
   * itself (from the candle before) or on the next candle, which then also closes our way without breaking j.
   */
  function k41nAbsorb(j: number, leg: Leg, side: FlowSide): { ok: boolean; why: string } | null {
    const f = fps?.[j];
    const c = bars[j]!;
    if (!f || !f.levels.length) return null;
    const long = side === 'long';
    const g = leg.fvg ?? { top: Math.max(leg.zoneNear, leg.zoneFar), bottom: Math.min(leg.zoneNear, leg.zoneFar) };
    const place = leg.fvg ? 'gap' : 'level';
    if (long ? c.low > g.top : c.high < g.bottom) return { ok: false, why: `did not trade into the ${place}` };
    const row = f.levels[f.poc]!;
    const poc = pocPrice(f);
    // "the POC to be in the wick below the close of the candle" (10:50; "above or below the body", 6:07): the whole POC
    // row [price, price + step] below the body for a long (above it for a short), not one that straddles the body's edge
    const body = long ? Math.min(c.open, c.close) : Math.max(c.open, c.close);
    if (long ? !(row.price + f.step <= body) : !(row.price >= body))
      return { ok: false, why: `POC row ${row.price.toFixed(2)}–${(row.price + f.step).toFixed(2)} is not wholly in the ${long ? 'lower' : 'upper'} wick (body ${long ? 'from' : 'to'} ${body.toFixed(2)})` };
    // "sellers to get absorbed by the buyers somewhere in this area" (11:54), "a POC at the key area" (6:59): the
    // absorption is in the gap itself, not in a wick above it that only dipped in (his: POC ~20,862, gap 20,787–20,878)
    if (!rowInGap(row.price, f.step, g))
      return { ok: false, why: `POC row ${row.price.toFixed(2)}–${(row.price + f.step).toFixed(2)} is outside the ${place} ${g.bottom.toFixed(2)}–${g.top.toFixed(2)}` };
    if (long ? !(row.bid > row.ask) : !(row.ask > row.bid)) return { ok: false, why: `POC ${poc.toFixed(2)} is on the ${long ? 'ask' : 'bid'}, not the ${long ? 'bid' : 'ask'} (${long ? 'buyers' : 'sellers'} were the aggressor)` };
    return { ok: true, why: '' };
  }
  function k41nRead(i: number, leg: Leg, side: FlowSide): { flow: TradeFlow | null; text: string } {
    const long = side === 'long';
    const at0 = leg.fvg ? 'in the gap' : 'at the broken equal highs';
    const sign = (d: number) => `${d >= 0 ? '+' : '−'}${Math.abs(Math.round(d)).toLocaleString('en-US')}`;
    const ours = (d: number) => (long ? d > 0 : d < 0);
    const f = fps?.[i];
    if (!f || !(f.total > 0)) {
      leg.flowNoData = true;
      return { flow: null, text: `${at0}; ${noFp} for this candle` };
    }
    leg.flowNoData = false;
    const done = (j: number, how: string): { flow: TradeFlow; text: string } => {
      const ticks = fps?.[j]?.source === 'ticks' && f.source === 'ticks';
      return {
        flow: {
          source: ticks ? 'ticks' : 'estimated',
          absorbIndex: j,
          absorbPrice: long ? bars[j]!.low : bars[j]!.high,
          volRatio: usualVolume(bars, j) > 0 ? bars[j]!.volume / usualVolume(bars, j) : 0,
          flipShare: (long ? f.delta : -f.delta) / f.total,
        },
        text: `absorption at ${fmtTime(bars[j]!.time, shownTz)} (POC in the ${long ? 'lower' : 'upper'} wick, on the ${long ? 'bid' : 'ask'}), ${how} (${ticks ? 'recorded ticks' : 'estimated footprint'}) (k41n)`,
      };
    };
    // the absorption candle flipped the delta itself (19:44–20:07)
    const a = k41nAbsorb(i, leg, side);
    const prev = i - 1 >= 0 ? fps?.[i - 1] : null;
    if (a?.ok && ours(f.delta) && prev && !ours(prev.delta) && prev.delta !== 0) return done(i, `delta ${sign(prev.delta)} → ${sign(f.delta)} on it`);
    // the next candle flips it and closes our way, without breaking the absorption candle (13:30–13:55, 15:16)
    const j = i - 1;
    const pa = j >= (leg.touchIndex ?? i) ? k41nAbsorb(j, leg, side) : null;
    if (pa?.ok && prev) {
      const at = fmtTime(bars[j]!.time, shownTz);
      const b = bars[i]!;
      if (ours(prev.delta)) return { flow: null, text: `absorption at ${at}, but its delta ${sign(prev.delta)} is already on our side and did not flip from the candle before (k41n)` };
      if (!ours(f.delta)) return { flow: null, text: `absorption at ${at} (delta ${sign(prev.delta)}); waiting for the flip: this candle's delta ${sign(f.delta)} (k41n)` };
      if (long ? !(b.close > b.open) : !(b.close < b.open)) return { flow: null, text: `absorption at ${at}; delta flipped but this candle closed ${long ? 'red' : 'green'} (k41n)` };
      if (long ? b.low < bars[j]!.low : b.high > bars[j]!.high) return { flow: null, text: `absorption at ${at}; this candle broke past it, the setup is invalid (k41n 15:16)` };
      return done(j, `delta ${sign(prev.delta)} → ${sign(f.delta)} on the next candle`);
    }
    return { flow: null, text: `${at0}; waiting for absorption (POC in the ${long ? 'lower' : 'upper'} wick on the ${long ? 'bid' : 'ask'}): this candle ${a ? (a.ok ? 'is absorption, no delta flip yet' : a.why) : `has ${noFp}`} (k41n)` };
  }

  /**
   * `flowRule: 'tree'`, his decision tree: aggression at the level that failed to produce a result
   * (`failedAggression`), then a candle whose delta flips to our side and closes our way without trading past the
   * aggression candle. POC in the wick is shown when it is there, never required.
   */
  function treeRead(i: number, leg: Leg, side: FlowSide): { flow: TradeFlow | null; text: string } {
    const long = side === 'long';
    const who = long ? 'selling' : 'buying';
    const past = long ? 'lower low' : 'higher high';
    const r = failedAggression(bars, fps, leg.touchIndex!, i, side, nearEdge(leg));
    if (r.noData) {
      leg.flowNoData = true;
      return { flow: null, text: `in the zone; ${noFp} for ${r.missing} of the candles at the level to read the ${who}` };
    }
    leg.flowNoData = false;
    if (!r.agg) return { flow: null, text: `in the zone; waiting for ${who} at the level that fails (no ${past} after it)` };
    const j = r.agg.index;
    const d = Math.round(r.agg.delta);
    const wick = absorption(bars, fps?.[j], j, side, 0, 'video')?.ok ? ', POC in the wick' : '';
    const aggText = `${who} at ${fmtTime(bars[j]!.time, shownTz)} (delta ${d >= 0 ? '+' : '−'}${Math.abs(d).toLocaleString('en-US')} on ${Math.round(r.agg.volume).toLocaleString('en-US')}${wick}) failed: no ${past} since`;
    const flip = deltaFlip(bars, fps?.[i], i, j, side, 0, 'video');
    if (!flip) {
      leg.flowNoData = true;
      return { flow: null, text: `${aggText}; ${noFp} for this candle` };
    }
    if (!flip.ok) return { flow: null, text: `${aggText}; waiting for the flip: ${flip.why}` };
    const fd = Math.round(fps![i]!.delta);
    const ours = long ? fd : -fd;
    const pushed = Math.abs(r.agg.delta);
    if (cfg.flipVsAgg > 0 && ours < cfg.flipVsAgg * pushed) {
      return { flow: null, text: `${aggText}; waiting for the flip: delta ${fd >= 0 ? '+' : '−'}${Math.abs(fd).toLocaleString('en-US')} is under ${cfg.flipVsAgg}× the failed ${who} (${Math.round(pushed).toLocaleString('en-US')})` };
    }
    if (cfg.flipPastAgg && (long ? !(bars[i]!.close > bars[j]!.close) : !(bars[i]!.close < bars[j]!.close))) {
      return { flow: null, text: `${aggText}; waiting for the flip: delta flipped but the candle did not close ${long ? 'above' : 'below'} the ${who} candle's close` };
    }
    // "recorded ticks" only when every candle the read looked at had them: each candle at the level since the touch (the
    // aggression was chosen among them) and the flip candle (2026-12-09: it checked only the aggression and flip candles)
    let ticks = fps?.[i]?.source === 'ticks';
    for (let k = leg.touchIndex!; ticks && k < i; k++) {
      const atLevel = long ? bars[k]!.low <= nearEdge(leg) : bars[k]!.high >= nearEdge(leg);
      if (atLevel && fps?.[k]?.source !== 'ticks') ticks = false;
    }
    const usual = usualVolume(bars, j);
    return {
      flow: {
        source: ticks ? 'ticks' : 'estimated',
        absorbIndex: j,
        absorbPrice: long ? bars[j]!.low : bars[j]!.high,
        volRatio: usual > 0 ? bars[j]!.volume / usual : 0,
        flipShare: flip.share,
      },
      text: `${aggText}, delta flipped ${fd >= 0 ? '+' : '−'}${Math.abs(fd).toLocaleString('en-US')} at ${fmtTime(bars[i]!.time, shownTz)} (${ticks ? 'recorded ticks' : 'estimated footprint'})`,
    };
  }

  /**
   * `flowRule: 'range'`: both steps over stretches. Absorption = the candles from the touch to the lowest low since
   * (highest high for a short), whose summed delta is selling: effort that ended without a lower low after it. The
   * shift = the candles after that low up to this one: summed delta on our side, at least `rangeShare` × that selling,
   * and (`rangePast`) this candle closes past the low candle's high: the other side is aggressive and gets a result.
   * Tests, each off by default (see the settings): `rangeLastPush` moves the start from the touch to the latest return to
   * the zone, `rangeWick` reads the push from the wick rows, `rangeEffort` asks that it was hard, `rangeLeaves` that this
   * candle closed our way and out of the zone.
   */
  function rangeRead(i: number, leg: Leg, side: FlowSide): { flow: TradeFlow | null; text: string } {
    const long = side === 'long';
    const who = long ? 'selling' : 'buying';
    const t0 = leg.touchIndex!;
    const near = nearEdge(leg);
    // `rangeLastPush`: the latest candle that reached the zone again after one since the touch wholly outside it
    let s = t0;
    if (cfg.rangeLastPush === true) {
      for (let k = i; k > t0 + 1 && s === t0; k--) {
        if (long ? bars[k]!.low <= near && bars[k - 1]!.low > near : bars[k]!.high >= near && bars[k - 1]!.high < near) s = k;
      }
    }
    const wick = cfg.rangeWick === true;
    let e = s;
    // a strictly lower low (higher high) moves the extreme: an equal low is the low holding, as in stepLeg and the tree
    // rule (2026-12-09: 23 Nov 5m, 11:00 and 11:05 both 25640.00 made the 11:05 recovery candle count as selling)
    for (let k = s + 1; k <= i; k++) if (long ? bars[k]!.low < bars[e]!.low : bars[k]!.high > bars[e]!.high) e = k;
    let missing = 0;
    for (let k = t0; k <= i; k++) if (!fps?.[k]) missing++;
    if (missing) {
      leg.flowNoData = true;
      return { flow: null, text: `in the zone; ${noFp} for ${missing} of the candles since the touch` };
    }
    leg.flowNoData = false;
    let push = 0;
    let pushVol = 0;
    // the volume the push's delta was measured on: the candles' footprints, or (`rangeWick`) their wick rows
    let measured = 0;
    for (let k = s; k <= e; k++) {
      const f = fps![k]!;
      pushVol += bars[k]!.volume;
      if (!wick) {
        push += long ? -f.delta : f.delta;
        measured += f.total;
        continue;
      }
      const body = long ? Math.min(bars[k]!.open, bars[k]!.close) : Math.max(bars[k]!.open, bars[k]!.close);
      for (const r of f.levels) {
        // a row's price is its bottom
        const mid = r.price + f.step / 2;
        if (long ? !(mid < body) : !(mid > body)) continue;
        push += long ? r.bid - r.ask : r.ask - r.bid;
        measured += r.bid + r.ask;
      }
    }
    const sgn = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
    const span = (a: number, b: number) => (a === b ? fmtTime(bars[a]!.time, shownTz) : `${fmtTime(bars[a]!.time, shownTz)}–${fmtTime(bars[b]!.time, shownTz)}`);
    const extText = long ? 'low' : 'high';
    const inWicks = wick ? ` in the ${long ? 'lower' : 'upper'} wicks` : '';
    const again = s > t0 ? `back in the zone since ${fmtTime(bars[s]!.time, shownTz)}, a new push` : 'in the zone';
    if (!(push > 0)) return { flow: null, text: `${again}; no net ${who}${inWicks} into the ${extText} (${span(s, e)}: delta ${sgn(long ? -push : push)})` };
    const aggText = `${s > t0 ? 'new push: ' : ''}${who}${inWicks} ${span(s, e)} (delta ${sgn(long ? -push : push)} on ${Math.round(wick ? measured : pushVol).toLocaleString('en-US')}) held the ${extText} ${(long ? bars[e]!.low : bars[e]!.high).toFixed(2)}`;
    if (i === e) return { flow: null, text: `${again}; ${who} ${span(s, e)} still making a new ${extText}${s > t0 ? ' of this push' : ''}` };
    if (cfg.rangeEffort === true) {
      const before = usualVolume(bars, s);
      const times = before > 0 ? pushVol / (e - s + 1) / before : 0;
      const share = measured > 0 ? push / measured : 0;
      const weak = [
        times >= cfg.absorbVol ? null : `its candles traded ${times.toFixed(2)}× the usual volume, needs ${cfg.absorbVol}×`,
        share >= cfg.flipShare ? null : `net ${who} was ${(share * 100).toFixed(1)}% of the volume${inWicks}, needs ${Math.round(cfg.flipShare * 1000) / 10}%`,
      ].filter((x) => x != null);
      if (weak.length) return { flow: null, text: `${aggText}, but the push was not hard enough: ${weak.join('; ')}` };
    }
    let shift = 0;
    let total = 0;
    for (let k = e + 1; k <= i; k++) {
      shift += long ? fps![k]!.delta : -fps![k]!.delta;
      total += fps![k]!.total;
    }
    const after = span(e + 1, i);
    if (!(shift > 0) || shift < cfg.rangeShare * push) {
      return { flow: null, text: `${aggText}; waiting for the shift: ${after} delta ${sgn(long ? shift : -shift)}, needs ${cfg.rangeShare}× the ${who} (${Math.round(cfg.rangeShare * push).toLocaleString('en-US')})` };
    }
    const lvl = long ? bars[e]!.high : bars[e]!.low;
    if (cfg.rangePast && (long ? !(bars[i]!.close > lvl) : !(bars[i]!.close < lvl))) {
      return { flow: null, text: `${aggText}; ${after} delta ${sgn(long ? shift : -shift)}, waiting for a close ${long ? 'above' : 'below'} ${lvl.toFixed(2)}` };
    }
    if (cfg.rangeLeaves === true) {
      const c = bars[i]!;
      const wants = [
        (long ? c.close > c.open : c.close < c.open) ? null : `a candle that closes ${long ? 'up' : 'down'}`,
        (long ? c.close > near : c.close < near) ? null : `a close ${long ? 'above' : 'below'} the zone's edge ${near.toFixed(2)}`,
      ].filter((x) => x != null);
      if (wants.length) return { flow: null, text: `${aggText}; ${after} delta ${sgn(long ? shift : -shift)}, but price has not left the level: waiting for ${wants.join(' and ')}` };
    }
    // "recorded ticks" only when every candle summed, from the touch to this one, had them (2026-12-09: it checked only
    // the low candle and this one)
    let ticks = true;
    for (let k = t0; ticks && k <= i; k++) if (fps![k]!.source !== 'ticks') ticks = false;
    const usual = usualVolume(bars, e);
    return {
      flow: {
        source: ticks ? 'ticks' : 'estimated',
        absorbIndex: e,
        absorbPrice: long ? bars[e]!.low : bars[e]!.high,
        volRatio: usual > 0 ? bars[e]!.volume / usual : 0,
        flipShare: total > 0 ? shift / total : 0,
      },
      text: `${aggText}, then ${after} delta ${sgn(long ? shift : -shift)} (${ticks ? 'recorded ticks' : 'estimated footprint'})`,
    };
  }

  /**
   * `flowRule: 'range2'`, v2 of the stretch rule: his two conditions [O 17:36–22:04] with the result measured.
   *   1 Absorption ("aggression not resulting in any type of price progression"): the stretch s..e ends at the lowest
   *     low since the touch (highest high for a short) and starts at the earliest candle from whose open price has
   *     closed, at the low candle, at most `range2Move` × ATR lower. Its summed delta must be selling. Selling before
   *     s moved price ("rewarded with price movement lower") and is not counted; when even the low candle alone closed
   *     further down than that, there is no absorption yet.
   *   2 Shift of dominance ("stepping in aggressively and actually getting result for their effort"): the delta summed
   *     after the low is on our side and at least `range2Share` × the absorbed selling, and this candle closes our way
   *     and past the low candle's high.
   * 'range' (v1) is left as it was: it sums the selling from the touch and does not ask for the result.
   */
  function range2Read(i: number, leg: Leg, side: FlowSide): { flow: TradeFlow | null; text: string } {
    const long = side === 'long';
    const who = long ? 'selling' : 'buying';
    const other = long ? 'buying' : 'selling';
    const extText = long ? 'low' : 'high';
    const t0 = leg.touchIndex!;
    let e = t0;
    for (let k = t0 + 1; k <= i; k++) if (long ? bars[k]!.low < bars[e]!.low : bars[k]!.high > bars[e]!.high) e = k;
    let missing = 0;
    for (let k = t0; k <= i; k++) if (!fps?.[k]) missing++;
    if (missing) {
      leg.flowNoData = true;
      return { flow: null, text: `in the zone; ${noFp} for ${missing} of the candles since the touch` };
    }
    leg.flowNoData = false;
    const sgn = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
    const span = (a: number, b: number) => (a === b ? fmtTime(bars[a]!.time, shownTz) : `${fmtTime(bars[a]!.time, shownTz)}–${fmtTime(bars[b]!.time, shownTz)}`);
    // how far price closed against us from candle k's open to the low candle's close: the result that effort got
    const cap = (a14[e] ?? 0) * cfg.range2Move;
    const moved = (k: number) => (long ? bars[k]!.open - bars[e]!.close : bars[e]!.close - bars[k]!.open);
    let s = -1;
    for (let k = t0; k <= e; k++) {
      if (moved(k) <= cap) {
        s = k;
        break;
      }
    }
    const extPx = (long ? bars[e]!.low : bars[e]!.high).toFixed(2);
    if (s < 0) {
      return {
        flow: null,
        text: `in the zone; the ${who} is still being rewarded: the ${extText} candle (${span(e, e)}) closed ${moved(e).toFixed(2)} ${long ? 'lower' : 'higher'}, more than ${cfg.range2Move} × ATR (${cap.toFixed(2)}): no absorption yet`,
      };
    }
    let push = 0;
    let pushVol = 0;
    for (let k = s; k <= e; k++) {
      push += long ? -fps![k]!.delta : fps![k]!.delta;
      pushVol += bars[k]!.volume;
    }
    if (!(push > 0)) return { flow: null, text: `in the zone; no net ${who} at the ${extText} (${span(s, e)}: delta ${sgn(long ? -push : push)})` };
    const aggText = `${who} ${span(s, e)} (delta ${sgn(long ? -push : push)} on ${Math.round(pushVol).toLocaleString('en-US')}) moved price only ${Math.max(0, moved(s)).toFixed(2)} and held the ${extText} ${extPx}`;
    if (i === e) return { flow: null, text: `in the zone; ${who} ${span(s, e)} still making a new ${extText}` };
    let shift = 0;
    let total = 0;
    for (let k = e + 1; k <= i; k++) {
      shift += long ? fps![k]!.delta : -fps![k]!.delta;
      total += fps![k]!.total;
    }
    const after = span(e + 1, i);
    if (!(shift > 0) || shift < cfg.range2Share * push) {
      return { flow: null, text: `${aggText}; waiting for the shift: ${after} delta ${sgn(long ? shift : -shift)}, needs ${cfg.range2Share}× the ${who} (${Math.round(cfg.range2Share * push).toLocaleString('en-US')})` };
    }
    const b = bars[i]!;
    const lvl = long ? bars[e]!.high : bars[e]!.low;
    const ourWay = long ? b.close > b.open : b.close < b.open;
    if (!ourWay || (long ? !(b.close > lvl) : !(b.close < lvl))) {
      return { flow: null, text: `${aggText}; ${other} ${after} (delta ${sgn(long ? shift : -shift)}) has no result yet: waiting for a ${long ? 'green' : 'red'} close ${long ? 'above' : 'below'} ${lvl.toFixed(2)}` };
    }
    let ticks = true;
    for (let k = s; ticks && k <= i; k++) if (fps![k]!.source !== 'ticks') ticks = false;
    const usual = usualVolume(bars, e);
    return {
      flow: {
        source: ticks ? 'ticks' : 'estimated',
        absorbIndex: e,
        absorbPrice: long ? bars[e]!.low : bars[e]!.high,
        volRatio: usual > 0 ? bars[e]!.volume / usual : 0,
        flipShare: total > 0 ? shift / total : 0,
      },
      text: `${aggText}, then ${other} ${after} (delta ${sgn(long ? shift : -shift)}) closed past ${lvl.toFixed(2)} (${ticks ? 'recorded ticks' : 'estimated footprint'})`,
    };
  }

  /**
   * `flowRule: 'minute'` (lib/tv/ar-minute.ts): the push that gets nowhere and the turn, read on the 1-minute candles from
   * the first one at the level. Decided at candle i's close like every rule: the turn must have come inside candle i and
   * still stand at its close. Every candle since the touch needs recorded ticks (never estimates, whatever `footprint` says).
   */
  function minuteConfirm(i: number, leg: Leg, side: FlowSide): { flow: TradeFlow | null; text: string } {
    const long = side === 'long';
    const who = long ? 'selling' : 'buying';
    const other = long ? 'buying' : 'selling';
    const t0 = leg.touchIndex!;
    let missing = 0;
    for (let k = t0; k <= i; k++) if (fps?.[k]?.source !== 'ticks') missing++;
    const end = bars[i]!.time + chartSecs;
    const to = mins ? minuteFrom(mins, end) - 1 : -1;
    const fresh = mins ? minuteFrom(mins, bars[i]!.time) : 0;
    // the first minute that reached the level; the whole touch candle when the minutes and the candle disagree
    let from = mins ? minuteFrom(mins, bars[t0]!.time) : 0;
    const near = nearEdge(leg);
    for (let k = from; mins && k <= to && mins.bars[k]!.time < bars[t0]!.time + chartSecs; k++) {
      if (long ? mins.bars[k]!.low <= near : mins.bars[k]!.high >= near) {
        from = k;
        break;
      }
    }
    if (!mins || missing || to < fresh) {
      leg.flowNoData = true;
      return { flow: null, text: `in the zone; no recorded ticks by the minute for ${missing || 1} of the candles since the touch` };
    }
    leg.flowNoData = false;
    const r = minuteRead(mins, from, to, fresh, side, { move: cfg.range2Move, share: cfg.range2Share });
    const at = (k: number) => fmtTime(mins.bars[k]!.time, shownTz);
    const span = r.start === r.ext ? at(r.ext) : `${at(r.start)}–${at(r.ext)}`;
    const sgn = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
    const extPx = long ? mins.bars[r.ext]!.low : mins.bars[r.ext]!.high;
    const extText = long ? 'low' : 'high';
    const lvl = r.level.toFixed(2);
    if (r.state === 'rewarded') return { flow: null, text: `1-minute: the ${who} is still being rewarded (the ${at(r.ext)} candle closed ${r.moved.toFixed(2)} ${long ? 'lower' : 'higher'}): no failure yet` };
    if (r.state === 'no push' || r.state === 'none') return { flow: null, text: `1-minute: no net ${who} into the ${extText} (${span}: delta ${sgn(long ? -r.push : r.push)})` };
    const pushText = `1-minute: ${who} ${span} (delta ${sgn(long ? -r.push : r.push)}) moved price only ${r.moved.toFixed(2)} and held the ${extText} ${extPx.toFixed(2)}`;
    if (r.state === 'pushing') return { flow: null, text: `1-minute: ${who} ${span} still making a new ${extText}` };
    const shiftText = `delta ${sgn(long ? r.shift : -r.shift)}`;
    if (r.state === 'no shift') return { flow: null, text: `${pushText}; waiting for the ${other}: ${shiftText} since, needs ${cfg.range2Share}× the ${who}` };
    if (r.state === 'no result') return { flow: null, text: `${pushText}; ${other} since (${shiftText}) has no fresh result: waiting for a ${long ? 'green' : 'red'} minute to close ${long ? 'above' : 'below'} ${lvl}` };
    if (r.state === 'undone') return { flow: null, text: `${pushText}; turned at ${at(r.flip)}, but price was back ${long ? 'under' : 'over'} ${lvl} by the candle's close` };
    let e = t0;
    while (e < i && bars[e + 1]!.time <= mins.bars[r.ext]!.time) e++;
    const usual = usualVolume(bars, e);
    return {
      flow: {
        source: 'ticks',
        absorbIndex: e,
        absorbPrice: extPx,
        volRatio: usual > 0 ? bars[e]!.volume / usual : 0,
        flipShare: r.shiftVol > 0 ? r.shift / r.shiftVol : 0,
        minute: { time: mins.bars[r.flip]!.time, close: mins.bars[r.flip]!.close },
      },
      text: `${pushText}, then ${other} (${shiftText}) closed past ${lvl} at ${at(r.flip)} (recorded ticks)`,
    };
  }

  /** The reversal read: `flowRule`, else (`oneCandle`) both steps inside candle i. */
  function reversalRead(i: number, leg: Leg, side: FlowSide): { flow: TradeFlow | null; text: string } {
    const r = flowRead(i, leg, side);
    // the k41n gap trade is its own recipe, with its own confirmation
    if (r.flow || cfg.oneCandle !== true || k41nLeg(leg)) return r;
    const one = oneCandleRead(i, leg, side);
    if (one.flow) leg.flowNoData = false;
    return one.flow ? one : { flow: null, text: `${r.text} · inside one candle: ${one.text}` };
  }

  /** `oneCandle`: sellers aggressive at the candle's low and beaten within the same candle (mirror for a short). */
  function oneCandleRead(i: number, leg: Leg, side: FlowSide): { flow: TradeFlow | null; text: string } {
    const long = side === 'long';
    const b = bars[i]!;
    const f = fps?.[i];
    const end = long ? 'low' : 'high';
    const who = long ? 'sellers' : 'buyers';
    const no = (text: string) => ({ flow: null, text });
    if (!f || !(f.total > 0)) return no(`${noFp} for this candle`);
    if (leg.extremeIndex !== i) return no(`this candle did not make the ${end}`);
    const third = (b.high - b.low) / 3;
    if (!(third > 0)) return no('the candle has no range');
    // pushed away from the open by at least that third, and back past it
    if (long ? !(b.close > b.open && b.open >= b.low + third) : !(b.close < b.open && b.open <= b.high - third)) {
      return no(`not a push ${long ? 'down' : 'up'} that came back past the open`);
    }
    let push = 0;
    let vol = 0;
    for (const r of f.levels) {
      const mid = r.price + f.step / 2;
      if (long ? mid > b.low + third : mid < b.high - third) continue;
      push += long ? r.bid - r.ask : r.ask - r.bid;
      vol += r.bid + r.ask;
    }
    const sgn = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
    if (!(push > 0)) return no(`no ${who} at the ${end} (delta ${sgn(long ? -push : push)} there)`);
    const ours = long ? f.delta : -f.delta;
    if (!(ours > 0)) return no(`${who} at the ${end}, but the whole candle's delta ${sgn(f.delta)} did not flip`);
    const usual = usualVolume(bars, i);
    return {
      flow: {
        source: f.source === 'ticks' ? 'ticks' : 'estimated',
        absorbIndex: i,
        absorbPrice: long ? b.low : b.high,
        volRatio: usual > 0 ? b.volume / usual : 0,
        flipShare: ours / f.total,
      },
      text: `inside the ${fmtTime(b.time, shownTz)} candle ${who} hit the ${end} (delta ${sgn(long ? -push : push)} on ${Math.round(vol).toLocaleString('en-US')} in its ${long ? 'lowest' : 'highest'} third) and failed: it closed ${long ? 'up' : 'down'} with delta ${sgn(f.delta)} (${f.source === 'ticks' ? 'recorded ticks' : 'estimated footprint'})`,
    };
  }

  /**
   * Step 4 at candle i: the reversal read (`reversalRead`), and/or the continuation entry (`cfg.continuation`). `cont` is
   * set when the continuation took it: the stack candle's extreme (for the stop) and the stack's near edge (entry).
   */
  function stepFour(i: number, leg: Leg, side: FlowSide): { flow: TradeFlow | null; text: string; cont?: { ext: number; edge: number } } {
    if (cfg.continuation === 'off') return reversalRead(i, leg, side);
    if (cfg.continuation === 'only') return contRead(i, leg, side);
    const rev = reversalRead(i, leg, side);
    if (rev.flow) return rev;
    const noData = leg.flowNoData;
    const c = contRead(i, leg, side);
    if (c.flow) return c;
    // no-data means neither read could look (a missing footprint stops both)
    leg.flowNoData = noData && leg.flowNoData;
    return { flow: null, text: `${rev.text} · continuation: ${c.text}` };
  }

  /**
   * `cfg.continuation`: Creamer's stacked-imbalance continuation (raCTiS4RNno 15:19–24:08). Candle a (since the
   * touch, trading at the zone) prints a same-side stacked imbalance of `contRows`+ rows inside its body and closes in
   * the top `1 − contClose` of its range with delta our way ("strong closure ... aggressive participation"); candle i,
   * at most `contWithin` after it, pulls back into the stack ("immediately pull back towards the stacked
   * imbalances"), does not trade through it ("I don't want to see it get past this"), and flips back: closes our way,
   * above the stack, with delta our way. No candle between them closed back through the stack.
   */
  function contRead(i: number, leg: Leg, side: FlowSide): { flow: TradeFlow | null; text: string; cont?: { ext: number; edge: number } } {
    const long = side === 'long';
    const t0 = leg.touchIndex!;
    const zones = cfg.contSignal === 'bigTrade' ? null : (opts.stacks?.zones ?? null);
    const signalWord = cfg.contSignal === 'bigTrade' ? 'big trades' : cfg.contSignal === 'either' ? 'stacked imbalances or big trades' : 'stacked imbalances';
    if ((!zones && !bigTrades) || !fps?.[i]) {
      leg.flowNoData = true;
      return { flow: null, text: `in the zone; ${noFp} to read ${signalWord}` };
    }
    leg.flowNoData = false;
    const zoneTop = Math.max(nearEdge(leg), leg.zoneFar);
    const zoneBot = Math.min(nearEdge(leg), leg.zoneFar);
    const sgn = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
    let lastWhy = 'no strong candle at the zone yet';
    /** With `contWithin` > 1: the nearest stack candle's reason, when its retest failed and an older one is tried. */
    let nearest: string | undefined;
    for (let a = i - 1; a >= Math.max(t0, i - cfg.contWithin); a--) {
      const A = bars[a]!;
      const fa = fps[a];
      if (!fa) continue;
      const range = A.high - A.low;
      if (!(range > 0)) continue;
      const at = fmtTime(A.time, shownTz);
      if (long ? A.low > zoneTop : A.high < zoneBot) {
        lastWhy = `the ${at} candle did not trade at the zone`;
        continue;
      }
      const pos = (A.close - A.low) / range;
      const strong = long ? A.close > A.open && pos >= cfg.contClose : A.close < A.open && 1 - pos >= cfg.contClose;
      if (!strong) {
        lastWhy = `the ${at} candle did not close strongly ${long ? 'up' : 'down'}`;
        continue;
      }
      if (long ? !(fa.delta > 0) : !(fa.delta < 0)) {
        lastWhy = `the ${at} candle closed ${long ? 'up' : 'down'} but its delta ${sgn(fa.delta)} was not ${long ? 'buying' : 'selling'}`;
        continue;
      }
      const [bodyLo, bodyHi] = [Math.min(A.open, A.close), Math.max(A.open, A.close)];
      const stacks = (zones ?? [])
        .filter((z) => z.index === a && z.side === (long ? 'buy' : 'sell') && z.rows >= cfg.contRows && !(ticksOnly && z.estimated))
        .filter((z) => (z.lo + z.hi) / 2 >= bodyLo && (z.lo + z.hi) / 2 <= bodyHi)
        // the one a pull-back reaches first
        .sort((x, y) => (long ? y.hi - x.hi : x.lo - y.lo));
      // big trades on our side inside the body, not at the candle's far end ("deeper into the body of the candle"):
      // below the top 20% of its range for a long (ours)
      const bigs = (bigTrades?.[a] ?? []).filter(
        (x) => x.side === (long ? 'buy' : 'sell') && x.p >= bodyLo && x.p <= bodyHi && (long ? (x.p - A.low) / range <= 0.8 : (A.high - x.p) / range <= 0.8),
      );
      let z: { lo: number; hi: number; rows: number; bigVol?: number } | undefined = stacks[0];
      let stackText: string;
      const closed = `closed ${Math.round((long ? pos : 1 - pos) * 100)}% ${long ? 'up' : 'down'} its range, delta ${sgn(fa.delta)}`;
      if (z) {
        stackText = `${z.rows}-row ${long ? 'buy' : 'sell'} stack ${z.lo.toFixed(2)}–${z.hi.toFixed(2)} in the ${at} candle (${closed})`;
      } else if (bigs.length) {
        const vol = bigs.reduce((t, x) => t + x.vol, 0);
        const lo = Math.min(...bigs.map((x) => x.p));
        const hi = Math.max(...bigs.map((x) => x.p));
        z = { lo, hi, rows: 0, bigVol: vol };
        const maxX = Math.max(...bigs.map((x) => x.x));
        stackText = `${bigs.length} big ${long ? 'buy' : 'sell'} trade${bigs.length > 1 ? 's' : ''} (${Math.round(vol).toLocaleString('en-US')}, up to ${Math.round(maxX)}× usual) at ${lo === hi ? lo.toFixed(2) : `${lo.toFixed(2)}–${hi.toFixed(2)}`} in the ${at} candle (${closed})`;
      } else {
        const what = cfg.contSignal === 'bigTrade' ? `big ${long ? 'buy' : 'sell'} trade (${cfg.contBigX}× usual) inside its body` : cfg.contSignal === 'either' ? `${cfg.contRows}+ row stack or big trade in its body` : `${cfg.contRows}+ row ${long ? 'buy' : 'sell'} stack in its body`;
        lastWhy = `the ${at} candle closed strongly ${long ? 'up' : 'down'} but has no ${what}`;
        continue;
      }
      // nothing between closed back through the stack
      // the line the retest must hold: the stack's far edge, or (`contHold: 'candle'`) the stack candle's extreme
      const holdLine = cfg.contHold === 'candle' ? (long ? A.low : A.high) : long ? z.lo : z.hi;
      let broke = false;
      for (let k = a + 1; k < i; k++) if (long ? bars[k]!.close < holdLine : bars[k]!.close > holdLine) broke = true;
      if (broke) {
        nearest ??= `${stackText}; price closed back through it`;
        continue;
      }
      const B = bars[i]!;
      const fb = fps[i]!;
      const slack = cfg.contHold === 'candle' ? 0 : (fa.step ?? 0);
      if (long ? !(B.low <= z.hi) : !(B.high >= z.lo)) {
        nearest ??= `${stackText}; waiting for a pull-back into it`;
        continue;
      }
      if (long ? B.low < holdLine - slack : B.high > holdLine + slack) {
        nearest ??= `${stackText}; the pull-back traded through ${cfg.contHold === 'candle' ? "the stack candle's " + (long ? 'low' : 'high') : 'it'}`;
        continue;
      }
      const flipped = long ? B.close > B.open && B.close > z.hi && fb.delta > 0 : B.close < B.open && B.close < z.lo && fb.delta < 0;
      if (!flipped) {
        nearest ??= `${stackText}; pulled back into it at ${fmtTime(B.time, shownTz)}, waiting for the flip (close ${long ? 'up, above' : 'down, below'} the stack with delta ${long ? 'buying' : 'selling'}: delta ${sgn(fb.delta)})`;
        continue;
      }
      const usual = usualVolume(bars, a);
      return {
        flow: {
          source: 'ticks' === fa.source && fb.source === 'ticks' ? 'ticks' : 'estimated',
          absorbIndex: a,
          absorbPrice: long ? A.low : A.high,
          volRatio: usual > 0 ? A.volume / usual : 0,
          flipShare: fb.total > 0 ? (long ? fb.delta : -fb.delta) / fb.total : 0,
          model: 'continuation',
          stack: z.bigVol != null ? { lo: z.lo, hi: z.hi, rows: 0, bigVol: z.bigVol } : { lo: z.lo, hi: z.hi, rows: z.rows },
        },
        text: `continuation: ${stackText}; ${fmtTime(B.time, shownTz)} pulled back into it, held, and flipped (delta ${sgn(fb.delta)})`,
        cont: { ext: long ? A.low : A.high, edge: long ? z.hi : z.lo },
      };
    }
    return { flow: null, text: nearest ?? lastWhy };
  }

  /**
   * Which candle to read as the absorption: the one holding the extreme since the touch ('extreme'), or
   * (`absorbAt: 'zone'`, his "at the level") the latest candle since the touch that traded into the zone, that is
   * absorption, and that no candle since (this one included) has traded past ("next candle fails to continue").
   * Falls back to the extreme candle, so the checklist explains that one when none qualifies.
   */
  function absorbIndex(i: number, leg: Leg, side: FlowSide): number {
    const e = leg.extremeIndex!;
    if (cfg.absorbAt !== 'zone' || leg.touchIndex == null) return e;
    const long = side === 'long';
    for (let j = i - 1; j >= leg.touchIndex; j--) {
      const c = bars[j]!;
      if (!(long ? c.low <= nearEdge(leg) : c.high >= nearEdge(leg))) continue;
      let held = true;
      for (let k = j + 1; k <= i && held; k++) if (long ? bars[k]!.low < c.low : bars[k]!.high > c.high) held = false;
      if (!held) continue;
      if (absorption(bars, fps?.[j], j, side, cfg.absorbVol, cfg.flowRule)?.ok) return j;
    }
    return e;
  }

  /** POC of the last 15-minute block completed by candle i's close, from the footprint; null without one. */
  function poc15(i: number): number | null {
    if (!fps) return null;
    if (chartSecs >= 900) {
      const f = fps[i];
      return f ? (f.levels[f.poc]?.price ?? null) : null;
    }
    const start = Math.floor((bars[i]!.time + chartSecs) / 900) * 900 - 900;
    const vol = new Map<number, number>();
    for (let j = i; j >= 0 && bars[j]!.time >= start; j--) {
      if (bars[j]!.time >= start + 900) continue;
      const f = fps[j];
      if (!f) return null;
      for (const l of f.levels) vol.set(l.price, (vol.get(l.price) ?? 0) + l.bid + l.ask);
    }
    let best: number | null = null;
    let most = -1;
    for (const [price, v] of vol) if (v > most) [best, most] = [price, v];
    return best;
  }

  /**
   * `fvgTrade: 'k41n'`: the gaps "on the way down" into a long's gap (mirrored for a short): opposite-direction
   * 3-candle gaps (candlestick only: he does not read their footprint) completed after the trade's gap and before the
   * fill, lying past the entry (overhead for a long). OURS: that window; he only points at the one on his chart.
   */
  function opposingGaps(t: ArTrade): FvgGap[] {
    let out = oppGapCache.get(t.id);
    if (out) return out;
    const long = t.dir === 'long';
    out = [];
    for (let k = t.fvg!.c1 + 3; k < t.entryIndex; k++) {
      const g = fvgGapAt(bars, k);
      if (g && g.bullish !== long && (long ? g.bottom > t.entry : g.top < t.entry)) out.push(g);
    }
    oppGapCache.set(t.id, out);
    return out;
  }
  /** A close through the gap's far side before candle i: it was inversed ("inverses this FVG", k41n 12:02), no longer a gap. */
  function inversedBefore(g: FvgGap, i: number): boolean {
    for (let k = g.c1 + 3; k < i; k++) if (g.bullish ? bars[k]!.close < g.bottom : bars[k]!.close > g.top) return true;
    return false;
  }

  /** The price t's target is dealt at on candle i: the target, or the open where price jumped past it. */
  function targetFill(t: ArTrade, i: number): number {
    return t.dir === 'long' ? Math.max(t.target, bars[i]!.open) : Math.min(t.target, bars[i]!.open);
  }

  /** `afterTargetStop`: the stop of a trade kept past the target it reached on candle i, or null where none could rest. */
  function stopPastTarget(t: ArTrade, i: number): number | null {
    const price = targetFill(t, i);
    const side = t.dir === 'long' ? 1 : -1;
    // the position's average price: one lot's entry, or halfway once the second lot is on
    const average = cfg.afterTarget === 'add' ? (t.entry + price) / 2 : t.entry;
    let to = t.entry;
    if (cfg.afterTargetStop === 'middle') to = (t.entry + price) / 2;
    // each lot's own round trip, at the dearer of its two prices so the exit does not end a few paise short
    else if (cfg.afterTargetStop === 'costs') to = average + side * Math.max(0, opts.costPoints?.(Math.max(t.entry, price)) ?? 0);
    else if (cfg.afterTargetStop === 'distance') to = t.entry + side * cfg.afterTargetStopR * Math.abs(t.entry - t.stop);
    return (price - to) * side > 1e-9 ? to : null;
  }

  /**
   * `afterTarget`: candle i reached t's target. Adds the second lot there, moves the stop `to`, and answers the price it was
   * stopped at when that new stop was hit later in the same candle: in a 1-minute candle after the one that reached the
   * target, or, where those are not there to tell, when the candle closes beyond the stop (it must then have crossed it).
   */
  function passTarget(t: ArTrade, i: number, to: number): number | null {
    const b = bars[i]!;
    const long = t.dir === 'long';
    held.add(t.id);
    t.kept = i;
    if (cfg.afterTarget === 'add') t.add = { index: i, price: targetFill(t, i) };
    if (long ? to > t.stopNow : to < t.stopNow) {
      t.stopNow = to;
      t.stopMoves.push({ index: i, price: to, why: 'after' });
    }
    const past = (p: number) => (long ? p <= t.stopNow : p >= t.stopNow);
    let reached = false;
    for (let at = b.time; minuteMap && at < b.time + chartSecs; at += 60) {
      const m = minuteMap.get(at);
      if (!m) continue;
      if (reached && past(long ? m.low : m.high)) return long ? Math.min(t.stopNow, m.open) : Math.max(t.stopNow, m.open);
      reached ||= long ? m.high >= t.target : m.low <= t.target;
    }
    return past(b.close) ? t.stopNow : null;
  }

  /**
   * `stations`: candle i traded at one or more of t's levels on the way (up to `hi` / down to `lo`). Moves the stop to the
   * candle's open, or to the farthest level it opened past, and answers the price t was stopped at when that new stop was
   * hit later in the same candle, before the target: by its 1-minute candles (until `end`), or, where those are not there
   * to tell, when it closes beyond the stop without having reached the target.
   */
  function passStation(t: ArTrade, i: number, hi: number, lo: number, close: number, end: number): number | null {
    const left = stationsOf.get(t.id);
    if (!left) return null;
    const b = bars[i]!;
    const long = t.dir === 'long';
    const past = (p: number, level: number) => (long ? p >= level : p <= level);
    const got = left.filter((p) => past(long ? hi : lo, p));
    if (!got.length) return null;
    stationsOf.set(t.id, left.filter((p) => !got.includes(p)));
    // reached during the candle: its open is the stop. All of them behind the open: the farthest of those is
    const during = got.filter((p) => !past(b.open, p));
    const to = during.length ? b.open : long ? Math.max(...got) : Math.min(...got);
    if (long ? to <= t.stopNow + 1e-9 : to >= t.stopNow - 1e-9) return null;
    t.stopNow = to;
    t.stopMoves.push({ index: i, price: to, why: 'trail' });
    const first = long ? Math.min(...during) : Math.max(...during);
    let reached = !during.length;
    let seen = false;
    for (let at = b.time; minuteMap && at < end; at += 60) {
      const m = minuteMap.get(at);
      if (!m) continue;
      seen = true;
      // the stop before the target when one minute holds both: the worse of the two
      if (reached && (long ? m.low <= to : m.high >= to)) return long ? Math.min(to, m.open) : Math.max(to, m.open);
      if (past(long ? m.high : m.low, t.target)) return null;
      reached ||= past(long ? m.high : m.low, first);
    }
    if (!seen && past(long ? hi : lo, t.target)) return null;
    return (long ? close <= to : close >= to) ? to : null;
  }

  /**
   * After candle i closed with trade t still open: breakeven, then the trail. Each move applies from candle i + 1 on
   * (the caller tests candle i against the stop that stood before it). Only tightens, and never past i's close.
   */
  function manageStop(t: ArTrade, i: number) {
    const b = bars[i]!;
    const long = t.dir === 'long';
    const tighter = (p: number) => (long ? p > t.stopNow + 1e-9 : p < t.stopNow - 1e-9);
    const placeable = (p: number) => (long ? p < b.close : p > b.close);
    const move = (p: number, why: StopMove['why']) => {
      t.stopNow = p;
      t.stopMoves.push({ index: i, price: p, why });
    };
    // `fvgTrade: 'k41n'`: after a long's fill, buyers absorbed (POC above the body, on the ask; mirrored for a short) in
    // an opposing gap overhead, "this fair value gap that was on the way down" (k41n 16:05–16:54, frame 16:41: the
    // candle at ~20,905 is above his trade's gap, whose top is ~20,878), moves the stop to breakeven. POC there on the
    // bid = "the wrong side … we do not care" (15:56).
    if (t.entryRule === 'poc' && t.fvg && t.breakevenAt == null && i > t.entryIndex) {
      const f = fps?.[i];
      const gaps = f && f.levels.length ? opposingGaps(t) : [];
      // the buyers are absorbed "in this fair value gap" (16:47): the POC row itself is in it (his: ~20,915 in a gap
      // of ~20,904–20,922), not just some part of the candle
      const inGap = gaps.find((g) => rowInGap(f!.levels[f!.poc]!.price, f!.step, g) && !inversedBefore(g, i));
      if (inGap) {
        // the whole POC row above the body, on the ask, for a long (below it, on the bid, for a short)
        const row = f!.levels[f!.poc]!;
        const against = long
          ? row.price >= Math.max(b.open, b.close) && row.ask > row.bid
          : row.price + f!.step <= Math.min(b.open, b.close) && row.bid > row.ask;
        if (against && placeable(t.entry)) {
          t.breakevenAt = i;
          if (tighter(t.entry)) move(t.entry, 'breakeven');
        }
      }
    }
    // his FVG trade is otherwise held to the 1:2 ("then we just hold our trade", k41n 18:22): no other breakeven, no trail
    if (t.entryRule === 'poc') return;
    // kept past the target: the stop stays where the target put it (`afterTargetStop`), or follows the EMA from there
    if (held.has(t.id)) {
      const line = trailEma?.[i];
      if (line != null && tighter(line) && placeable(line)) move(line, 'trail');
      return;
    }
    if (cfg.breakeven > 0 && t.breakevenAt == null) {
      // positive gamma (fresh snapshot): he takes profit quicker and trails sooner, so breakeven comes at a shorter distance
      const tight = cfg.gamma !== 'off' && t.gamma?.fresh && t.gamma.regime === 'positive' ? cfg.gammaBreakeven : 1;
      const need = (cfg.breakevenUnit === 'R' ? cfg.breakeven * Math.abs(t.entry - t.stop) : cfg.breakeven) * tight;
      // armed by any completed candle since the fill that went far enough; applied once the entry is placeable
      const prev = bars[i - 1];
      const armedNow =
        cfg.breakevenRule === 'prevCandle'
          ? i > t.entryIndex && !!prev && (long ? b.high > prev.high : b.low < prev.low)
          : (long ? b.high - t.entry : t.entry - b.low) >= need;
      if (!beArmed.has(t.id) && armedNow) beArmed.add(t.id);
      // with `breakevenCosts`, past the entry by the round trip's charges so the exit nets ~0
      const fee =
        (cfg.breakevenCosts && opts.costPoints ? Math.max(0, opts.costPoints(t.entry)) : 0) +
        Math.max(0, cfg.breakevenExtraR) * Math.abs(t.entry - t.stop);
      const be = long ? t.entry + fee : t.entry - fee;
      if (beArmed.has(t.id) && placeable(be)) {
        t.breakevenAt = i;
        if (tighter(be)) move(be, 'breakeven');
      }
    }
    const runner = runners.has(t.id);
    // a runner trails as `runnerTrail` says ('follow': as `trail`, behind each candle when that is off)
    const mode = runner ? (cfg.runnerTrail === 'follow' ? (cfg.trail === 'poc15' ? 'poc15' : 'candle') : cfg.runnerTrail) : cfg.trail;
    const trailing = runner ? mode !== 'off' : cfg.trail !== 'off' && (cfg.breakeven <= 0 || t.breakevenAt != null);
    if (!trailing) return;
    const buf = (a14[i] ?? 0) * cfg.stopBuffer;
    const poc = mode === 'poc15' ? poc15(i) : null;
    const p = poc != null ? (long ? poc - buf : poc + buf) : long ? b.low - buf : b.high + buf;
    if (tighter(p) && placeable(p)) move(p, 'trail');
  }

  /** `targetR`: entry ± targetR × risk; with `targetCap`, the nearer of that and the level target. */
  function fixedTarget(dir: 'long' | 'short', entry: number, stop: number, level: number): number {
    const fixed = dir === 'long' ? entry + cfg.targetR * Math.abs(entry - stop) : entry - cfg.targetR * Math.abs(entry - stop);
    if (!cfg.targetCap) return fixed;
    return dir === 'long' ? Math.min(fixed, level) : Math.max(fixed, level);
  }

  function closeTrade(t: ArTrade, index: number, exit: number, outcome: ArTrade['outcome']) {
    t.exitIndex = index;
    t.exit = exit;
    t.outcome = outcome;
    const risk = Math.abs(t.entry - t.stop);
    const won = (from: number) => (t.dir === 'long' ? exit - from : from - exit);
    t.points = won(t.entry) + (t.add ? won(t.add.price) : 0);
    t.r = risk > 0 ? t.points / risk : null;
    // `swingRearm: 'breakeven'`: a swing leg whose trade came out at breakeven is watched again
    const leg = tradeLegs.get(t.id);
    if (cfg.swingRearm === 'breakeven' && outcome === 'breakeven' && leg?.noun === 'swing' && leg.dead === 'used' && leg.trades < cfg.legTrades) {
      leg.dead = null;
      leg.deadAt = null;
      leg.touchIndex = null;
      leg.extremeIndex = null;
      leg.flowNoData = false;
    }
  }

  function openTrade(
    leg: Leg,
    touch: number,
    dir: 'long' | 'short',
    entry: number,
    stop: number,
    target: number,
    confirmIndex: number,
    entryIndex: number,
    warnings: string[],
    stack: StackFlag | null,
    entryRule: ArTrade['entryRule'],
    flow: TradeFlow | null,
    gamma: TradeGamma | null,
  ): ArTrade {
    const t: ArTrade = {
      id: nextId++,
      dir,
      touchIndex: touch,
      confirmIndex,
      entryIndex,
      entry,
      stop,
      target,
      exitIndex: null,
      exit: null,
      outcome: 'open',
      stopNow: stop,
      stopMoves: [],
      breakevenAt: null,
      points: null,
      r: null,
      warnings,
      stack,
      entryRule,
      flow,
      gamma,
      location: locName(leg),
      source: sourceOf(leg),
      ...(leg.fibHost ? { insideFib: fibZoneText(leg.fibHost) } : {}),
      ...(leg.fvg ? { fvg: { c1: leg.fvg.c1, bullish: leg.fvg.bullish, top: leg.fvg.top, bottom: leg.fvg.bottom, ce: leg.fvg.ce, pocket: { ...leg.fvg.pocket } } } : {}),
    };
    trades.push(t);
    tradeLegs.set(t.id, leg);
    // his FVG and equal-highs trades keep their own management
    if ((cfg.stations === 'all' || (cfg.stations === 'positive' && gamma?.regime === 'positive')) && entryRule !== 'poc') {
      const side = dir === 'long' ? 1 : -1;
      const least = NEAR_TARGET_MIN_R * Math.abs(entry - stop) - 1e-9;
      const on = levelsAhead(dir, confirmIndex, gamma?.regime).map((l) => l.price).filter((p) => (p - entry) * side >= least && (target - p) * side > 1e-9);
      if (on.length) stationsOf.set(t.id, on);
    }
    leg.trades++;
    if (leg.noun !== 'swing' && leg.trades >= cfg.legTrades && !leg.dead) {
      leg.dead = 'used';
      leg.deadAt = entryIndex;
    }
    return t;
  }

  /**
   * Order-flow confirmation at candle i (lib/tv/ar-orderflow.ts): is the extreme candle since the touch absorption,
   * and does candle i flip the delta? `flow` is set only when both hold; `text` is the checklist line either way.
   */
  function flowRead(i: number, leg: Leg, side: FlowSide): { flow: TradeFlow | null; text: string } {
    if (k41nLeg(leg)) return k41nRead(i, leg, side);
    if (cfg.flowRule === 'tree') return treeRead(i, leg, side);
    if (cfg.flowRule === 'range') return rangeRead(i, leg, side);
    if (cfg.flowRule === 'range2') return range2Read(i, leg, side);
    if (cfg.flowRule === 'minute') return minuteConfirm(i, leg, side);
    const e = absorbIndex(i, leg, side);
    const end = side === 'long' ? 'low' : 'high';
    const at = fmtTime(bars[e]!.time, shownTz);
    const abs = absorption(bars, fps?.[e], e, side, cfg.absorbVol, cfg.flowRule);
    if (!abs) {
      leg.flowNoData = true;
      return { flow: null, text: `in the zone; ${noFp} for the ${end} candle (${at}) to check for absorption` };
    }
    leg.flowNoData = false;
    if (!abs.ok) return { flow: null, text: `in the zone; the ${end} candle (${at}) is not absorption: ${abs.why.join(', ')}` };
    const absText =
      cfg.flowRule === 'video'
        ? `absorption at ${at} (POC in the ${side === 'long' ? 'lower' : 'upper'} wick, ${abs.volRatio.toFixed(1)}× volume)`
        : `absorption at ${at} (${abs.volRatio.toFixed(1)}× volume, POC at the ${end})`;
    if (i <= e) return { flow: null, text: `${absText}; waiting for the delta to flip` };
    const flip = deltaFlip(bars, fps?.[i], i, e, side, cfg.flipShare, cfg.flowRule);
    if (!flip) {
      leg.flowNoData = true;
      return { flow: null, text: `${absText}; ${noFp} for this candle` };
    }
    if (!flip.ok) return { flow: null, text: `${absText}; waiting for the flip: ${flip.why}` };
    const ticks = fps?.[e]?.source === 'ticks' && fps[i]?.source === 'ticks';
    const d = fps![i]!.delta;
    return {
      flow: {
        source: ticks ? 'ticks' : 'estimated',
        absorbIndex: e,
        absorbPrice: side === 'long' ? bars[e]!.low : bars[e]!.high,
        volRatio: abs.volRatio,
        flipShare: flip.share,
      },
      text: `${absText}, delta flipped ${d >= 0 ? '+' : '−'}${Math.abs(Math.round(d))} at ${fmtTime(bars[i]!.time, shownTz)} (${ticks ? 'recorded ticks' : 'estimated footprint'})`,
    };
  }
}

/** Advance a leg's state by one candle: touch, extreme since touch, cancel, retire. */
/** The candle traded inside the leg's zone (between its near and far edges). */
const inZone = (l: Leg, b: Bar) =>
  b.low <= Math.max(l.zoneNear, l.zoneFar) && b.high >= Math.min(l.zoneNear, l.zoneFar);

function stepLeg(leg: Leg, bars: Bar[], i: number) {
  if (leg.dead) return;
  const b = bars[i]!;
  const up = leg.dir === 'up';
  if (leg.touchIndex == null) {
    if (!leg.level && (up ? b.high > leg.to.price : b.low < leg.to.price)) {
      leg.dead = 'extended';
      leg.deadAt = i;
      return;
    }
    // reached where price is in the zone AND past value (`touchEdge`, `fibValue: 'range'`), else at its 0.705
    const near = nearEdge(leg);
    if ((leg.knownAt == null || i >= leg.knownAt) && (up ? b.low <= near : b.high >= near)) {
      leg.touchIndex = i;
      leg.extremeIndex = i;
    }
  } else {
    // touched, then price ran past the leg's end: the pull-back is over and the target behind it (a Fib leg only)
    if (!leg.level && (up ? b.high > leg.to.price : b.low < leg.to.price)) {
      leg.dead = 'extended';
      leg.deadAt = i;
      return;
    }
    if (leg.extremeIndex != null && (up ? b.low < bars[leg.extremeIndex]!.low : b.high > bars[leg.extremeIndex]!.high)) leg.extremeIndex = i;
  }
  if (leg.touchIndex != null && (up ? b.close < leg.zoneFar : b.close > leg.zoneFar)) {
    leg.dead = 'invalidated';
    leg.deadAt = i;
  }
}

/** Minutes after midnight as "15:15". */
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const windowText = (cfg: ArStrategyCfg) => `${hhmm(cfg.windowStart)}–${hhmm(cfg.windowEnd)}`;

const trendWord: Record<Bias, string> = { bull: 'up', bear: 'down', neutral: 'unclear' };

const envWord: Record<EnvironmentRead['env'], string> = { expansion: 'trending', rotation: 'sideways', compression: 'choppy' };

function envCheck(
  env1h: EnvironmentRead | null,
  env4h: EnvironmentRead | null,
  trend: Bias,
  leg: Leg | null,
  cfg: ArStrategyCfg,
): Check {
  const week = leg ? leg.noun === 'week range' : cfg.range !== 'swing';
  const t = week ? `week range ${trendWord[trend]}` : `1h trend ${trendWord[trend]}`;
  if (!env1h || !env4h) return { state: 'wait', kind: 'data', text: `${t}; not enough 1h/4h candles to read the market yet` };
  const m = `1h ${envWord[env1h.env]}, 4h ${envWord[env4h.env]}`;
  if (env1h.env === 'compression' || env4h.env === 'compression') return { state: 'fail', kind: 'choppy', text: `${t}; ${m}: choppy, no trade` };
  if (trend === 'neutral')
    return {
      state: 'fail',
      kind: week ? 'trend' : 'sideways',
      text: week
        ? `${t}: no week range yet, or price closed past its 0.886 (structure may be turning), so no trade until a new high or low · ${m}`
        : `${t}: the latest swings show no clear direction, so no trade · ${m}`,
    };
  const side1 = env1h.env === 'rotation';
  const side4 = env4h.env === 'rotation';
  const sideways = cfg.sidewaysWhen === 'either' ? side1 || side4 : side1 && side4;
  if (sideways)
    return cfg.sideways === 'block'
      ? { state: 'fail', kind: 'sideways', text: `${t}; ${m}: sideways, no trade` }
      : { state: 'warn', kind: 'sideways', text: `${t}; ${m}: sideways, so pullbacks follow through less` };
  const aligned = leg && ((trend === 'bull' && leg.dir === 'up') || (trend === 'bear' && leg.dir === 'down'));
  if (leg && !aligned) return { state: 'fail', kind: 'trend', text: `${t}; this swing goes against it: no trade` };
  return { state: 'pass', text: `${t}; ${m}` };
}

const dirWord: Record<Bias, string> = { bull: 'up', bear: 'down', neutral: 'sideways' };

/** The structure timeframe in the checklist's words: 4h, 2h, 75m, 1h. */
function tfName(secs: number): string {
  return secs % 3600 === 0 ? `${secs / 3600}h` : `${Math.round(secs / 60)}m`;
}

/** `chopRule: 'index'`: the Choppiness Index of the chart's last 14 candles, at or above `chopIndex`. An outside measure. */
function indexChop(ci: number | null, cfg: ArStrategyCfg): string | null {
  return ci != null && ci >= cfg.chopIndex
    ? `choppy: Choppiness Index ${ci.toFixed(1)} over the last 14 candles (${cfg.chopIndex} or more = going nowhere), no trade`
    : null;
}

/** `ibRead`: the first hour's range next to the usual (median of up to 20 earlier sessions, at least 5). Words only. */
function firstHourNote(check: Check, range: number, earlier: number[]): Check {
  if (earlier.length < 5) return check;
  const past = earlier.slice(-20).sort((x, y) => x - y);
  const usual = past.length % 2 ? past[past.length >> 1]! : (past[(past.length >> 1) - 1]! + past[past.length >> 1]!) / 2;
  if (!(usual > 0)) return check;
  const x = range / usual;
  const word = x < 0.75 ? ' (narrow: easily broken)' : x > 1.25 ? " (wide: tends to hold the day's range)" : '';
  return { ...check, text: `${check.text} · first hour ${x.toFixed(2)}× usual${word}` };
}

/** `mtfBias`: write the seven votes on the environment line. The check's own verdict is unchanged; a refusal is made at the entry. */
export function mtfNote(check: Check, read: MtfRead, mode: MtfBiasMode): Check {
  const agree = read.lower != null && read.lower === read.higher;
  const verdict = agree ? `${read.lower === 1 ? 'longs' : 'shorts'} only` : read.lower == null || read.higher == null ? 'no read' : 'timeframes disagree';
  const words = [`multi-timeframe bias: ${verdict}${mode === 'tag' ? ' (tag only)' : agree ? '' : ', no trade'}`, mtfGroupWords(read, 'lower'), mtfGroupWords(read, 'higher')];
  const state: CheckState = agree ? 'pass' : 'warn';
  return { ...check, text: `${check.text} · ${words.join(' · ')}`, lines: [...(check.lines ?? [{ state: check.state, text: check.text }]), ...words.map((text) => ({ state, text }))] };
}

/** `chopRule: 'day'`: the last trading day's range next to a normal day's. */
function dayChop(day: number | null, cfg: ArStrategyCfg): string | null {
  return day != null && day < cfg.compress
    ? `choppy: the last day's range is ${day.toFixed(2)}× a normal day's, no room for the reward, no trade`
    : null;
}

/**
 * `chopRule: 'hour'`: the last hour is tight (range under `compress` × the usual for that hour) and slow (volume under
 * `chopVolume` × the usual). Both thresholds are OURS. Without enough earlier days to compare volume, tight alone.
 */
function hourChop(c: ChopRead | null, cfg: ArStrategyCfg, t: number, chartSecs: number, tz: string): string | null {
  if (!c || c.range >= cfg.compress) return null;
  if (cfg.chopVolume > 0 && c.volume != null && c.volume >= cfg.chopVolume) return null;
  const span = `${fmtTime(t + chartSecs - (c.toMin - c.fromMin) * 60, tz)}–${fmtTime(t + chartSecs, tz)}`;
  const vol =
    cfg.chopVolume <= 0 ? '' : c.volume == null ? ' (volume not compared: too few earlier days)' : ` and traded ${c.volume.toFixed(2)}×`;
  return `choppy: ${span} ranged ${c.range.toFixed(2)}×${vol} the usual for that hour, no room for the reward, no trade`;
}

/**
 * Step 1 with `envRule: 'structure'`: the structure timeframe (`tf`, 4h unless `structTf` says otherwise) decides, the
 * 1h is shown, `choppy` (a reason, or null) refuses.
 */
function structureCheck(
  s4: StructureRead | null,
  s1: StructureRead | null,
  choppy: string | null,
  trend: Bias,
  leg: Leg | null,
  cfg: ArStrategyCfg,
  tf = '4h',
): Check {
  const week = leg ? leg.noun === 'week range' : cfg.range !== 'swing';
  const t = week ? `week range ${trendWord[trend]}` : leg ? `intraday swing ${leg.dir}` : 'no intraday swing';
  const one = s1 ? ` · 1h ${dirWord[s1.dir]}` : '';
  if (choppy) return { state: 'fail', kind: 'choppy', text: `${t}; ${choppy}${one}` };
  if (!s4) return { state: 'wait', kind: 'data', text: `${t}; not enough ${tf} swings yet to read the market` };
  if (trend === 'neutral')
    return {
      state: 'fail',
      kind: week ? 'trend' : 'sideways',
      text: week
        ? `${t}: no week range yet, or price closed past its 0.886 (structure may be turning), so no trade until a new high or low · ${tf} ${dirWord[s4.dir]}`
        : `${tf} sideways (${s4.why}): an intraday swing needs a ${tf} trend to follow, so no trade${one}`,
    };
  const legDir: Bias = leg ? (leg.dir === 'up' ? 'bull' : 'bear') : trend;
  if (s4.dir === 'neutral') {
    return cfg.sideways === 'warn'
      ? { state: 'warn', kind: 'sideways', text: `${t}; ${tf} sideways: ${s4.why}, so only a fade of the range's edge${one}` }
      : { state: 'fail', kind: 'sideways', text: `${t}; ${tf} sideways: ${s4.why}, no trade${cfg.sideways === 'edges' ? ' (the edges are for levels; a Fib zone needs a trend)' : ''}${one}` };
  }
  if (legDir !== s4.dir)
    return {
      state: 'fail',
      kind: 'trend',
      text: `${t}; ${tf} trending ${dirWord[s4.dir]} (${s4.why}) but the ${leg ? 'zone' : 'trend'} points ${dirWord[legDir]}: no trade${one}`,
    };
  if (!week && leg && trend !== legDir) return { state: 'fail', kind: 'trend', text: `${t}; this swing goes against it: no trade` };
  return { state: 'pass', text: `${t}; ${tf} trending ${dirWord[s4.dir]}: ${s4.why}${one}` };
}

/**
 * Step 1 for a gamma-level zone. Choppy still means no trade. The 4h trend is shown but only warns when it points
 * the other way: on 18 May he shorted under the HVL three times with "higher time frame in general still bullish",
 * and on 28 Apr bought the put wall after a 470-point drop. (For Fib zones the trend still decides.)
 */
/** The environment step for a level zone (gamma, session, IB, value, weekly, FVG). Exported for its tests. */
export function gammaEnvCheck(
  leg: Leg,
  dir: Bias | null,
  read: string,
  choppy: string | null,
  cfg: ArStrategyCfg,
  ext: number | null = null,
  range: { high: number; low: number } | null = null,
): Check {
  const idea = leg.dir === 'up' ? 'long' : 'short';
  const t = `${leg.vs || leg.wk || leg.eq || leg.cp || leg.mk ? nounOf(leg) : leg.noun} ${idea}`;
  if (choppy) return { state: 'fail', kind: 'choppy', text: `${t}; ${choppy}` };
  if (dir == null) return { state: 'wait', kind: 'data', text: `${t}; not enough 1h/4h candles to read the market yet` };
  const legDir: Bias = leg.dir === 'up' ? 'bull' : 'bear';
  if (dir === 'neutral') {
    if (cfg.sideways === 'warn') return { state: 'warn', kind: 'sideways', text: `${t}; ${read}: sideways, so a fade of the level only` };
    if (cfg.sideways === 'edges') return edgeCheck(leg, t, read, range, cfg);
    return { state: 'fail', kind: 'sideways', text: `${t}; ${read}: sideways, no trade` };
  }
  if (dir !== legDir) {
    // the trend it goes against, on the timeframe that read it (the read's first word): the structure timeframe's
    // swings (4h unless `structTf` says otherwise), or the older 1h efficiency read
    const trend = `${read.split(' ')[0]} ${dir === 'bull' ? 'up' : 'down'}`;
    // a thin FVG only with the bias ("if the bias was still for price to go down", 34Mh 11:28; going "against the higher
    // time frame analysis" is when it fails, k41n 18:45): `gammaCounter` is his gamma-level rule (28 Apr / 18 May), not this
    if (leg.fvg) return { state: 'fail', kind: 'trend', text: `${t}; ${read}: against the trend, no trade (his FVG trades go with the bias)` };
    if (cfg.gammaCounter === 'warn')
      return {
        state: 'warn',
        kind: 'trend',
        text: `${t}; ${read}: against the trend, which he took at a gamma level on 18 May / 28 Apr`,
        counter: `${trend} · any level`,
      };
    if (cfg.gammaCounter === 'extremes') {
      const c = counterCheck(leg, t, read, ext, cfg);
      return c.counter ? { ...c, counter: `${trend} · ${c.counter}` } : c;
    }
    return { state: 'fail', kind: 'trend', text: `${t}; ${read}: against the trend, no trade (the course: never against the bias, at any level)` };
  }
  return { state: 'pass', text: `${t}; ${read}` };
}

/** One session's move from an anchor: the largest rally and drop, and its whole high-low range. */
interface DayMove {
  up: number;
  down: number;
  range: number;
}

/**
 * `gammaCounter: 'extremes'`: how far the day has already moved the way the counter-trend trade fades (down for a
 * long, up for a short), from `counterAnchor`, next to earlier sessions (`counterMeasure`): as a multiple of the
 * average of that same move ('side') or of the average high-low range ('adr') over up to 14 earlier sessions, or
 * ('rank') as the share of up to 40 earlier sessions that moved less. Null with fewer than 5 earlier sessions (10 for
 * 'rank') or no previous close.
 */
function extendedMove(
  leg: Leg,
  today: Record<ArStrategyCfg['counterAnchor'], DayMove> | null,
  earlier: Record<ArStrategyCfg['counterAnchor'], DayMove>[],
  cfg: ArStrategyCfg,
): number | null {
  if (!today || earlier.length < 5) return null;
  const long = leg.dir === 'up';
  const side = (m: DayMove) => (long ? m.down : m.up);
  const now = side(today[cfg.counterAnchor]);
  const moves = earlier.map((m) => m[cfg.counterAnchor]);
  if (cfg.counterMeasure === 'rank') {
    const recent = moves.slice(-40);
    return recent.length < 10 ? null : recent.filter((m) => side(m) < now).length / recent.length;
  }
  const recent = moves.slice(-14);
  const usual = recent.reduce((s, m) => s + (cfg.counterMeasure === 'adr' ? m.range : side(m)), 0) / recent.length;
  if (!(usual > 0)) return null;
  return now / usual;
}

/**
 * `sideways: 'edges'`: while the structure timeframe is sideways a level is traded only at the edge of its range, the
 * span between the latest confirmed swing low and swing high: a long in the lowest `edgeShare` of it (or below), a
 * short in the highest (or above). OUR reading of his "fade the extremes".
 */
function edgeCheck(leg: Leg, t: string, read: string, range: { high: number; low: number } | null, cfg: ArStrategyCfg): Check {
  const price = leg.level?.price;
  if (price == null || !range || !(range.high > range.low))
    return { state: 'fail', kind: 'sideways', text: `${t}; ${read}: sideways, and no swing range to find its edge: no trade` };
  const long = leg.dir === 'up';
  const pos = (price - range.low) / (range.high - range.low);
  const share = `${Math.round(cfg.edgeShare * 100)}%`;
  const span = `${range.low.toFixed(2)}–${range.high.toFixed(2)}`;
  const name = leg.level?.name ?? 'the level';
  if (long ? pos <= cfg.edgeShare : pos >= 1 - cfg.edgeShare)
    return { state: 'pass', text: `${t}; ${read}: sideways, a fade of the range's edge: ${name} is in the ${long ? 'lowest' : 'highest'} ${share} of ${span}` };
  return {
    state: 'fail',
    kind: 'sideways',
    text: `${t}; ${read}: sideways, and ${name} is not at the range's edge (a ${long ? 'long' : 'short'} needs the ${long ? 'lowest' : 'highest'} ${share} of ${span}): no trade`,
  };
}

/** The course's reversal in a trend [S 1:05:06–1:05:47], at a level against the 4h trend (`gammaCounter: 'extremes'`). */
function counterCheck(leg: Leg, t: string, read: string, ext: number | null, cfg: ArStrategyCfg): Check {
  const name = leg.level?.name ?? '';
  const fade = leg.dir === 'up' ? 'drop' : 'rally';
  if (leg.level?.kind === 'flip')
    return {
      state: 'pass',
      text: `${t}; ${read}: against the trend at the HVL, the day's decision level (18 May: higher time frame bullish, he shorted when buyers failed to reclaim the HVL)`,
      counter: 'at the HVL',
    };
  if (name === 'pPOC' || name === 'oPOC' || name === 'rPOC')
    return { state: 'fail', kind: 'trend', text: `${t}; ${read}: against the trend, and ${name} is the middle of value, not an extreme: no trade` };
  if (ext == null)
    return { state: 'fail', kind: 'trend', text: `${t}; ${read}: against the trend, and too few earlier sessions to tell an extended move: no trade` };
  const from = cfg.counterAnchor === 'open' ? ' from the open' : cfg.counterAnchor === 'extreme' ? ` from the day's ${leg.dir === 'up' ? 'high' : 'low'}` : '';
  const rank = cfg.counterMeasure === 'rank';
  const need = rank ? cfg.counterRank : cfg.counterMove;
  const x = rank
    ? `the day's ${fade}${from} is larger than ${Math.round(ext * 100)}% of recent sessions'`
    : `the day's ${fade}${from} is ${ext.toFixed(2)}× ${cfg.counterMeasure === 'adr' ? "a normal day's whole range" : "a normal day's"}`;
  if (ext < need)
    return { state: 'fail', kind: 'trend', text: `${t}; ${read}: against the trend, ${x} (needs ${rank ? `${Math.round(need * 100)}%` : `${need}×`}): not extended, no trade` };
  return {
    state: 'pass',
    text: `${t}; ${read}: against the trend at an extreme after an extended move: ${x} (28 Apr: he bought the put wall after a 470-point drop)`,
    counter: rank ? `after a ${fade} larger than ${Math.round(ext * 100)}% of sessions` : `after a ${ext.toFixed(2)}× ${fade}`,
  };
}

/** A zone around a gamma level: `band` either side, reached from above (a long idea) or from below (a short one). */
function makeGammaLeg(l: GammaLevelInfo, strike: number, dir: 'up' | 'down', band: number, i: number, far?: number): Leg {
  const at: Pivot = { index: i, price: l.price, kind: dir === 'up' ? 'H' : 'L', confirmedAt: i };
  return {
    key: `g${strike}|${dir}|${i}`,
    from: at,
    to: at,
    dir,
    zoneNear: dir === 'up' ? l.price + band : l.price - band,
    zoneFar: far ?? (dir === 'up' ? l.price - band : l.price + band),
    farName: far != null && Math.abs(far - (dir === 'up' ? l.price - band : l.price + band)) > 1e-9 ? `${l.name}'s zone (to the next labelled strike)` : `${l.name}'s band`,
    noun: 'gamma level',
    level: { name: l.name, price: l.price, strike, kind: l.kind, labels: l.labels, ...(l.single ? { single: true } : {}) },
    trades: 0,
    seen: i,
    target: NaN,
    insideValue: null,
    touchIndex: null,
    extremeIndex: null,
    flowNoData: false,
    dead: null,
    deadAt: null,
  };
}

/**
 * `sessionLvn`: a valley is a low-volume node when it holds at most this share of the lower of the two peaks either
 * side of it (OURS: he gives no number, only "thin participation ... the market moved quickly").
 */
export const LVN_DEPTH = 0.6;
/** A high-volume node besides the POC: a local peak holding at least this share of the POC row (OURS). Chart only. */
export const HVN_SHARE = 0.6;

/**
 * The profile's low-volume nodes (`0xc6IzoJ_Nc` 4:16, 9:10: thin areas anywhere "inside of this profile for the day"):
 * every valley, a row thinner than the row below it and no thicker than the row above, that has a thicker peak on both
 * sides and holds at most `LVN_DEPTH` of the lower of those peaks. The profile's top and bottom rows thin out by
 * nature and are never nodes (no peak beyond them). Named pLVN 1, 2, … from the lowest price; the price is the row's middle.
 */
export function lvnLevels(p: VolumeProfile, src?: 'ticks' | 'fallback'): SessionLevel[] {
  const v = p.rows.map((r) => r.up + r.down);
  const n = v.length;
  // highest row volume below / above each row
  const below: number[] = new Array(n).fill(0);
  const above: number[] = new Array(n).fill(0);
  for (let i = 1; i < n; i++) below[i] = Math.max(below[i - 1]!, v[i - 1]!);
  for (let i = n - 2; i >= 0; i--) above[i] = Math.max(above[i + 1]!, v[i + 1]!);
  const out: SessionLevel[] = [];
  for (let i = 1; i < n - 1; i++) {
    if (!(v[i]! < v[i - 1]! && v[i]! <= v[i + 1]!)) continue;
    const peak = Math.min(below[i]!, above[i]!);
    if (peak > 0 && v[i]! <= peak * LVN_DEPTH) out.push({ name: `pLVN ${out.length + 1}`, price: p.rows[i]!.price + p.step / 2, src });
  }
  return out;
}

/** The profile's high-volume nodes besides the POC: local peaks of at least `HVN_SHARE` of the POC row (row middles). Chart only. */
export function hvnPrices(p: VolumeProfile): number[] {
  const v = p.rows.map((r) => r.up + r.down);
  const out: number[] = [];
  for (let i = 0; i < v.length; i++) {
    if (i === p.poc || v[i]! < p.maxRow * HVN_SHARE) continue;
    if (v[i]! > (v[i - 1] ?? -1) && v[i]! >= (v[i + 1] ?? -1)) out.push(p.rows[i]!.price + p.step / 2);
  }
  return out;
}

/**
 * `sessionLevels`: a session shorter than this does not give the previous-session levels; the one before it does.
 * 3 hours (OURS): NSE's regular session is 6¼ h, a half day or late open still passes, the Muhurat hour does not.
 */
const MIN_LEVEL_SESSION_SECS = 3 * 3600;

/** A previous-session level (`sessionLevels`): PDH, PDL, pVAH, pPOC or pVAL. */
export interface SessionLevel {
  name: 'PDH' | 'PDL' | 'pVAH' | 'pPOC' | 'pVAL' | `pLVN ${number}` | 'wVAH' | 'wPOC' | 'wVAL' | 'EQH' | 'cVAH' | 'cPOC' | 'cVAL' | `${'cVAH' | 'cVAL'} + ${'pVAH' | 'pVAL'}` | MarkedName;
  price: number;
  /** Where a value-area level came from when `sessionProfile` is 'ticks': the ticks, or the candles (not covered). */
  src?: 'ticks' | 'fallback';
}

/**
 * The previous session's high and low, and its value area (70 %, `rows` rows, as the legs' value area) from its
 * 1-minute candles when `fine` covers the whole session, else from the chart's candles. All of them are finished
 * before the session these levels apply to, so there is no look-ahead.
 */
function previousSessionLevels(
  bars: Bar[],
  fine: Bar[] | null,
  secs: number,
  from: number,
  to: number,
  rows: number,
  /** `sessionProfile: 'ticks'`: the tape to build the value area from; undefined = from the candles. */
  tape?: readonly TapeStep[],
  /** `sessionLvn`: add the thin-volume levels just outside the value area. */
  lvn = false,
): SessionLevel[] {
  if (to < from) return [];
  let hi = -Infinity;
  let lo = Infinity;
  for (let j = from; j <= to; j++) {
    hi = Math.max(hi, bars[j]!.high);
    lo = Math.min(lo, bars[j]!.low);
  }
  const out: SessionLevel[] = [
    { name: 'PDH', price: hi },
    { name: 'PDL', price: lo },
  ];
  // from the recorded ticks when asked and they cover the session
  const t = tape ? tickSessionProfile(bars, from, to, secs, tape, VALUE_AREA) : null;
  if (t) {
    out.push({ name: 'pVAH', price: t.vah, src: 'ticks' }, { name: 'pPOC', price: t.pocPrice, src: 'ticks' }, { name: 'pVAL', price: t.val, src: 'ticks' });
    // the tick profile has no rows to search: LVNs come from the candles' profile
    if (lvn) {
      const pc = profileOver(bars, fine, secs, from, to, rows, VALUE_AREA);
      if (pc) out.push(...lvnLevels(pc));
    }
    return out.filter((l) => Number.isFinite(l.price));
  }
  // from the 1-minute candles when they cover the whole session (`profileOver`), else the chart's candles
  const p = profileOver(bars, fine, secs, from, to, rows, VALUE_AREA);
  const src = tape ? 'fallback' : undefined;
  if (p) out.push({ name: 'pVAH', price: p.vah, src }, { name: 'pPOC', price: p.pocPrice, src }, { name: 'pVAL', price: p.val, src });
  if (p && lvn) out.push(...lvnLevels(p, src));
  return out.filter((l) => Number.isFinite(l.price));
}

/**
 * Target from a previous-session level: the nearest other level past `from` in the trade's direction, else today's
 * high (long) / low (short) so far when it is past `from` (OURS: his target is "the next level" of his plan, and the
 * opposite liquidity). Null when there is none.
 */
function sessionTarget(
  levels: SessionLevel[],
  dir: 'long' | 'short',
  from: number,
  bars: Bar[],
  sessionStart: number,
  i: number,
  skip?: number,
): { name: string; price: number } | null {
  const long = dir === 'long';
  let best: { name: string; price: number } | null = null;
  for (const l of levels) {
    if (skip != null && Math.abs(l.price - skip) < 1e-9) continue;
    // a low-volume node is a location, never a target
    if (l.name.startsWith('pLVN')) continue;
    if (long ? l.price <= from : l.price >= from) continue;
    if (!best || (long ? l.price < best.price : l.price > best.price)) best = { name: l.name, price: l.price };
  }
  if (best) return best;
  let ext = long ? -Infinity : Infinity;
  for (let j = sessionStart; j <= i; j++) ext = long ? Math.max(ext, bars[j]!.high) : Math.min(ext, bars[j]!.low);
  return (long ? ext > from : ext < from) ? { name: long ? "today's high" : "today's low", price: ext } : null;
}

/** An IB zone (`ibLevels`): near and far edges as the setup sets them; the target comes with it. */
function makeIbLeg(name: string, price: number, dir: 'up' | 'down', near: number, far: number, i: number, target: number, targetName: string): Leg {
  const at: Pivot = { index: i, price, kind: dir === 'up' ? 'H' : 'L', confirmedAt: i };
  return {
    key: `ib${name}|${dir}|${i}`,
    from: at,
    to: at,
    dir,
    zoneNear: near,
    zoneFar: far,
    farName: name === 'IBM' ? 'the IB middle\'s band' : 'half the IB range past the edge',
    noun: 'ib level',
    level: { name, price, strike: price, kind: 'ib', labels: [] },
    trades: 0,
    seen: i,
    target,
    targetName,
    insideValue: null,
    touchIndex: null,
    extremeIndex: null,
    flowNoData: false,
    dead: null,
    deadAt: null,
  };
}

/** A zone around a previous-session level: `band` either side, reached from above (a long idea) or from below. */
/**
 * `levelFailure`: the other side of a level zone price touched and then closed through. Same band, opposite direction,
 * already touched (from the candle after the touch: the defence is the candles that followed), its extreme the
 * defenders' failure (the highest high since for a short, the lowest low for a long). Stepped from the closing candle on.
 */
export function makeFailureLeg(l: Leg, bars: Bar[], i: number): Leg {
  const dir = l.dir === 'up' ? 'down' : 'up';
  const lo = Math.min(l.zoneNear, l.zoneFar);
  const hi = Math.max(l.zoneNear, l.zoneFar);
  const touch = l.touchIndex! + 1;
  let ex = touch;
  for (let k = touch; k <= i; k++) if (dir === 'down' ? bars[k]!.high > bars[ex]!.high : bars[k]!.low < bars[ex]!.low) ex = k;
  return {
    ...l,
    key: `${l.key}|fail`,
    dir,
    zoneNear: dir === 'down' ? lo : hi,
    zoneFar: dir === 'down' ? hi : lo,
    farName: `${l.level!.name}'s band`,
    fail: true,
    trades: 0,
    seen: i,
    target: NaN,
    targetName: undefined,
    touchIndex: touch,
    extremeIndex: ex,
    flowNoData: false,
    fibHost: undefined,
    dead: null,
    deadAt: null,
  };
}

function makeSessionLeg(l: SessionLevel, dir: 'up' | 'down', band: number, i: number): Leg {
  const kind: LevelKind = l.src === 'ticks' ? 'session ticks' : l.src === 'fallback' ? 'session fallback' : 'session';
  const at: Pivot = { index: i, price: l.price, kind: dir === 'up' ? 'H' : 'L', confirmedAt: i };
  return {
    key: `s${l.name}|${dir}|${i}`,
    from: at,
    to: at,
    dir,
    zoneNear: dir === 'up' ? l.price + band : l.price - band,
    zoneFar: dir === 'up' ? l.price - band : l.price + band,
    farName: `${l.name}'s band`,
    noun: 'session level',
    level: { name: l.name, price: l.price, strike: l.price, kind, labels: [] },
    trades: 0,
    seen: i,
    target: NaN,
    insideValue: null,
    touchIndex: null,
    extremeIndex: null,
    flowNoData: false,
    dead: null,
    deadAt: null,
  };
}

/**
 * `valueMigration`: two value areas count as overlapping (sideways) when they share more than this share of the
 * narrower one. 0 = any shared price is overlapping, as he draws it (`eFWFD_fpW1Q` frame 11:37: four weekly value
 * areas boxed, ≈29,712–30,100, 29,354–29,830, 29,656–29,933, 29,365–29,928; the first two share only about 30 % of
 * the narrower one and he still calls all four "overlapping … sideways"; the week he calls the move up, ≈30,600–31,000,
 * shares nothing with them).
 */
export const VM_OVERLAP = 0;
/** `…ValueFlip`: today's profile must span this long before its POC can turn the read sideways (OURS: he gives no time). */
export const VM_FLIP_MINUTES = 30;
/** The value-migration read at one candle: `morning` is the session's read, `bias` that read after `…ValueFlip`. */
export interface ValueRead {
  bias: 'up' | 'down' | 'balance';
  morning: 'up' | 'down' | 'balance';
  /** Today's developing POC (null with the flip off, or before `VM_FLIP_MINUTES`) and the prior-value edge it is held against. */
  poc: number | null;
  edge: number | null;
}
/** A flipped read in words: today's POC back inside prior value. */
export function flipWords(r: ValueRead): string {
  const edge = r.morning === 'up' ? 'pVAH' : 'pVAL';
  return `today's POC ${r.poc?.toFixed(2)} is back inside prior value (${r.morning === 'up' ? 'at or below' : 'at or above'} ${edge} ${r.edge?.toFixed(2)}), so value ${r.morning} is read as sideways`;
}
/** `valueMigration`: a finished week needs this many full sessions to be compared (OURS: skips a partial first week of data). */
const VM_WEEK_SESSIONS = 3;
/** `valueMigration`: weekly value areas compared, newest last: the four he boxes, plus the week in progress. */
const VM_WEEKS = 5;
/** `valueWeeks: 'run'`: finished weeks that must all step the same way (OURS: what his two charts show). */
const VM_RUN_WEEKS = 3;
/** `valueMigration`: the composite profile's look-back, his "composite profile that looks over the past 30 days". */
const VM_COMPOSITE_DAYS = 30;

export type VaStep = 'up' | 'down' | 'overlap';
export interface ValueArea {
  vah: number;
  val: number;
  poc: number;
}
export interface ValueMigration {
  /**
   * The newest weekly value area against the one before it; null with fewer than two weeks. The newest is the week in
   * progress once it has a finished session (his chart shows the developing week's profile), else the last full week.
   */
  week: VaStep | null;
  /** `valueWeeks: 'run'`, when the newest two weeks overlap: how the last finished weeks step (absent: not asked). */
  run?: VaStep | null;
  /** Each weekly value area against the one before it, oldest first (up to `VM_WEEKS` weeks): all 'overlap' = his sideways month. */
  weeks: VaStep[];
  /** The last full session's value area against the one before it; null with fewer than two full sessions. */
  session: VaStep | null;
  bias: 'up' | 'down' | 'balance';
  /** The composite profile over the sessions of the last 30 days (context, refuses nothing). */
  composite: (ValueArea & { sessions: number }) | null;
}

/** How the newer value area sits against the older: up, down, or overlapping (more than `VM_OVERLAP` shared). */
export function vaStep(older: ValueArea, newer: ValueArea, overlap = VM_OVERLAP): VaStep {
  const shared = Math.min(older.vah, newer.vah) - Math.max(older.val, newer.val);
  const narrower = Math.min(older.vah - older.val, newer.vah - newer.val);
  if (shared > 0 && (narrower <= 0 || shared / narrower > overlap)) return 'overlap';
  const mid = (a: ValueArea) => (a.vah + a.val) / 2;
  return mid(newer) > mid(older) ? 'up' : mid(newer) < mid(older) ? 'down' : 'overlap';
}

/**
 * `valueWeeks: 'run'`: the last `VM_RUN_WEEKS` finished weekly value areas, oldest first. Both edges lower at every step =
 * down, both higher = up, else overlapping; null with fewer weeks. Overlap itself does not matter here.
 */
export function weekRun(weeks: (ValueArea | null)[]): VaStep | null {
  const last = weeks.slice(-VM_RUN_WEEKS);
  if (last.length < VM_RUN_WEEKS || last.some((w) => !w)) return null;
  const all = (sign: 1 | -1) =>
    last.every((w, k) => k === 0 || ((w!.vah - last[k - 1]!.vah) * sign > 0 && (w!.val - last[k - 1]!.val) * sign > 0));
  return all(1) ? 'up' : all(-1) ? 'down' : 'overlap';
}

/** Combine the two steps into a bias (the sessions first, the weeks when the sessions overlap; disagreeing = balance). */
export function migrationBias(week: VaStep | null, session: VaStep | null): ValueMigration['bias'] {
  const w = week === 'up' || week === 'down' ? week : null;
  const s = session === 'up' || session === 'down' ? session : null;
  if (w && s && w !== s) return 'balance';
  return s ?? w ?? 'balance';
}

/** Monday-based week number of a unix time on `tz`'s calendar. */
function weekOf(t: number, tz: string): number {
  const day = Math.floor(wallClock(t, tz) / 86400);
  // 1 Jan 1970 was a Thursday: +3 puts each Monday at the start of a week
  return Math.floor((day + 3) / 7);
}

/**
 * The trading week of a session starting at `t`: the calendar week six hours later, so a futures session that opens on
 * Sunday 18:00 ET belongs to the week it opens, as on his chart (`KYzWjSurVqE` 7:43: the weekly profile and its lines
 * start at Sunday evening's session). A day session (NSE, MCX) is in the same week either way.
 */
const tradingWeekOf = (t: number, tz: string) => weekOf(t + 6 * 3600, tz);

/**
 * `valueMigration` as seen at the start of the session starting at `ss`: from the full sessions (`starts`, each at
 * least `MIN_LEVEL_SESSION_SECS` long) that finished before it. Only finished candles, so no look-ahead. Value areas
 * are 70 % with `rows` rows, from the 1-minute candles when they cover the range (`profileOver`), else the chart's.
 */
export function valueMigrationAt(
  bars: Bar[],
  fine: Bar[] | null,
  secs: number,
  tz: string,
  starts: number[],
  ss: number,
  rows: number,
  /** `valueWeeks: 'run'`. */
  byRun = false,
): ValueMigration | null {
  const full: [number, number][] = [];
  for (let k = 0; k < starts.length; k++) {
    const a = starts[k]!;
    const z = (k + 1 < starts.length ? starts[k + 1]! : ss) - 1;
    if (z >= a && bars[z]!.time + secs - bars[a]!.time >= MIN_LEVEL_SESSION_SECS) full.push([a, z]);
  }
  if (full.length < 2) return null;
  const va = (a: number, z: number): ValueArea | null => {
    const p = profileOver(bars, fine, secs, a, z, rows, VALUE_AREA);
    return p ? { vah: p.vah, val: p.val, poc: p.pocPrice } : null;
  };
  const [s1, s2] = [full[full.length - 2]!, full[full.length - 1]!];
  const [v1, v2] = [va(s1[0], s1[1]), va(s2[0], s2[1])];
  const session = v1 && v2 ? vaStep(v1, v2) : null;
  // the weekly value areas: the finished weeks, then this week's finished sessions (the developing week on his chart)
  const thisWeek = tradingWeekOf(bars[ss]!.time, tz);
  const byWeek = new Map<number, [number, number][]>();
  for (const s of full) {
    const w = tradingWeekOf(bars[s[0]]!.time, tz);
    byWeek.set(w, [...(byWeek.get(w) ?? []), s]);
  }
  const compared = [...byWeek.entries()]
    .filter(([w, list]) => w === thisWeek || list.length >= VM_WEEK_SESSIONS)
    .sort((x, y) => x[0] - y[0])
    .slice(-VM_WEEKS);
  const weekVas = compared.map(([, list]) => va(list[0]![0], list[list.length - 1]![1]));
  const weeks: VaStep[] = [];
  for (let k = 1; k < weekVas.length; k++) if (weekVas[k - 1] && weekVas[k]) weeks.push(vaStep(weekVas[k - 1]!, weekVas[k]!));
  const week = weeks.length ? weeks[weeks.length - 1]! : null;
  // `valueWeeks: 'run'`: overlapping newest weeks leave it to the finished weeks (the week in progress is not one)
  const run = byRun && week === 'overlap' ? weekRun(weekVas.filter((_, k) => compared[k]![0] !== thisWeek)) : undefined;
  // the composite: the full sessions that started in the last 30 days
  const since = bars[ss]!.time - VM_COMPOSITE_DAYS * 86400;
  const recent = full.filter((s) => bars[s[0]]!.time >= since);
  const c = recent.length ? va(recent[0]![0], recent[recent.length - 1]![1]) : null;
  return { week, weeks, ...(run !== undefined ? { run } : {}), session, bias: migrationBias(run ?? week, session), composite: c ? { ...c, sessions: recent.length } : null };
}

/** `weeklyLevels`: the week whose value area gives wVAH / wPOC / wVAL, as seen at a session's start. */
export interface WeeklyLevels {
  levels: SessionLevel[];
  /** True: the developing week (this week's finished sessions); false: a finished week. */
  developing: boolean;
  sessions: number;
  /** First candle of the week's first session and last candle of its last (finished) session. */
  from: number;
  to: number;
  /** "developing week of 12-15, 3 sessions" for the level's name. */
  label: string;
}

/**
 * `weeklyLevels` as seen at the start of the session starting at `ss`: the full sessions (at least
 * `MIN_LEVEL_SESSION_SECS` long) that finished before it, grouped by Monday-based week on `tz`'s calendar, as
 * `valueMigrationAt` groups them. 'developing': this week's finished sessions (any number, his developing profile at
 * the open), else (the week's first session) the last finished week; 'last': the last finished week. A finished week
 * needs `VM_WEEK_SESSIONS` full sessions (OURS); the newest such week is used. 70 % value area with `rows` rows, from
 * the 1-minute candles when they cover the range (`profileOver`). Only finished candles: no look-ahead. `asOf` (default
 * `ss`): the candle the read is made at; past `ss`, the developing week also holds the session's candles before it (NQ's
 * overnight session at 09:30 ET). Checked on his chart of Thu 19 Nov 2026: VAH 27,517 / VAL 26,878 against his 27,507 /
 * 26,863, with the same candles and 100 rows.
 */
export function weeklyLevelsAt(
  bars: Bar[],
  fine: Bar[] | null,
  secs: number,
  tz: string,
  starts: number[],
  ss: number,
  rows: number,
  mode: Exclude<WeeklyMode, 'off'>,
  asOf: number = ss,
): WeeklyLevels | null {
  const full: [number, number][] = [];
  for (let k = 0; k < starts.length; k++) {
    const a = starts[k]!;
    const z = (k + 1 < starts.length ? starts[k + 1]! : ss) - 1;
    if (z >= a && bars[z]!.time + secs - bars[a]!.time >= MIN_LEVEL_SESSION_SECS) full.push([a, z]);
  }
  // the overnight part of the session in progress, once the day session opens (`asOf` past the session's start)
  if (mode === 'developing' && asOf > ss && bars[asOf - 1]!.time + secs - bars[ss]!.time >= MIN_LEVEL_SESSION_SECS) full.push([ss, asOf - 1]);
  if (!full.length) return null;
  const thisWeek = tradingWeekOf(bars[ss]!.time, tz);
  const byWeek = new Map<number, [number, number][]>();
  for (const s of full) {
    const w = tradingWeekOf(bars[s[0]]!.time, tz);
    byWeek.set(w, [...(byWeek.get(w) ?? []), s]);
  }
  let pick: [number, [number, number][]] | null = null;
  if (mode === 'developing' && byWeek.get(thisWeek)?.length) pick = [thisWeek, byWeek.get(thisWeek)!];
  if (!pick) {
    const done = [...byWeek.entries()].filter(([w, list]) => w < thisWeek && list.length >= VM_WEEK_SESSIONS).sort((x, y) => x[0] - y[0]);
    if (done.length) pick = done[done.length - 1]!;
  }
  if (!pick) return null;
  const [w, list] = pick;
  const from = list[0]![0];
  const to = list[list.length - 1]![1];
  const p = profileOver(bars, fine, secs, from, to, rows, VALUE_AREA);
  if (!p) return null;
  const developing = w === thisWeek;
  const monday = new Date((w * 7 - 3) * 86400000).toISOString().slice(5, 10);
  const levels: SessionLevel[] = [
    { name: 'wVAH', price: p.vah },
    { name: 'wPOC', price: p.pocPrice },
    { name: 'wVAL', price: p.val },
  ];
  return {
    levels: levels.filter((l) => Number.isFinite(l.price)),
    developing,
    sessions: list.length,
    from,
    to,
    label: `${developing ? 'developing ' : ''}week of ${monday}, ${list.length} session${list.length === 1 ? '' : 's'}`,
  };
}

/**
 * `compositeLevels`: fewer finished sessions than this in the last 30 days give no levels (OURS). 30 calendar days hold
 * about 21 NSE sessions; half of that is the least that still says more than the weekly and previous-session profiles.
 */
export const COMPOSITE_MIN_SESSIONS = 10;
/** `compositeLevels`: profile rows. A month's range is several times a week's, so twice the range profile's 100 (OURS). */
export const COMPOSITE_ROWS = 200;
/** `compositeLevels`: history starting this long after the 30 days do still counts as covering them: a weekend plus a holiday. */
const COMPOSITE_START_SLACK = 4 * 86400;

/** `compositeLevels`: the 30-day composite as seen at a session's open. */
export interface CompositeRead {
  /** cVAH, cPOC and cVAL; empty with fewer than `COMPOSITE_MIN_SESSIONS` sessions. */
  levels: SessionLevel[];
  /** Finished sessions it is built from (the overnight part of today's, on NQ, not counted). */
  sessions: number;
  /** False: the chart's history starts later than the 30 days do, so the profile covers fewer days than his. */
  covers: boolean;
  /** "21 sessions" / "14 sessions: the chart's history is shorter than 30 days". */
  label: string;
}

/**
 * `compositeLevels` as seen at the start of the session starting at `ss`: one profile over the full sessions (at least
 * `MIN_LEVEL_SESSION_SECS` long) that started in the `VM_COMPOSITE_DAYS` calendar days before it and finished before it,
 * overnight trading included where there is any, 70 % value area, from the 1-minute candles when they cover the range
 * (`profileOver`), else the chart's. `asOf` past `ss`: also the session's own candles before it (NQ's overnight at 09:30
 * ET, as `weeklyLevelsAt`). Only finished candles: no look-ahead.
 */
export function compositeLevelsAt(bars: Bar[], fine: Bar[] | null, secs: number, starts: number[], ss: number, rows: number, asOf: number = ss): CompositeRead {
  const since = bars[ss]!.time - VM_COMPOSITE_DAYS * 86400;
  const recent: [number, number][] = [];
  for (let k = 0; k < starts.length; k++) {
    const a = starts[k]!;
    const z = (k + 1 < starts.length ? starts[k + 1]! : ss) - 1;
    if (z >= a && bars[a]!.time >= since && bars[z]!.time + secs - bars[a]!.time >= MIN_LEVEL_SESSION_SECS) recent.push([a, z]);
  }
  const covers = bars[0]!.time <= since + COMPOSITE_START_SLACK;
  const n = recent.length;
  const label = `${n} session${n === 1 ? '' : 's'}${covers ? '' : ": the chart's history is shorter than 30 days"}`;
  if (n < COMPOSITE_MIN_SESSIONS) return { levels: [], sessions: n, covers, label };
  const p = profileOver(bars, fine, secs, recent[0]![0], Math.max(recent[n - 1]![1], asOf - 1), rows, VALUE_AREA);
  const levels: SessionLevel[] = p
    ? [
        { name: 'cVAH', price: p.vah },
        { name: 'cPOC', price: p.pocPrice },
        { name: 'cVAL', price: p.val },
      ]
    : [];
  return { levels: levels.filter((l) => Number.isFinite(l.price)), sessions: n, covers, label };
}

/** `compositeMeet`: the share the settings screen switches on (OURS, from his one example; see the setting). */
export const COMPOSITE_MEET = 0.25;
/** `compositeMeet` as a number; 0 = off, also for an absent or stray value. */
export const compositeMeetOf = (cfg: Pick<ArStrategyCfg, 'compositeMeet'>): number =>
  typeof cfg.compositeMeet === 'number' && Number.isFinite(cfg.compositeMeet) && cfg.compositeMeet > 0 ? cfg.compositeMeet : 0;

/** `compositeMeet`: a value edge of the composite beside one of the previous session; `price` is the middle. */
export interface CompositeMeet extends SessionLevel {
  lo: number;
  hi: number;
}

/**
 * `compositeMeet`: the pairs of value-area edges, one of the 30-day composite and one of the previous session, at most
 * `max` × the previous session's value-area height apart; each composite edge with its nearest one. `words` say it on the
 * location line, with the nearest pair when none meets.
 */
export function compositeMeetsAt(levels: SessionLevel[], prior: { vah: number; val: number } | null, max: number): { meets: CompositeMeet[]; words: string } {
  const edges = levels.filter((l): l is SessionLevel & { name: 'cVAH' | 'cVAL' } => l.name === 'cVAH' || l.name === 'cVAL');
  if (!edges.length || !prior || !(prior.vah > prior.val)) return { meets: [], words: 'its edges cannot be compared with the previous session’s value area' };
  const limit = max * (prior.vah - prior.val);
  const pairs = edges.map((l): CompositeMeet => {
    const high = Math.abs(prior.vah - l.price) <= Math.abs(prior.val - l.price);
    const other = high ? prior.vah : prior.val;
    return { name: `${l.name} + ${high ? 'pVAH' : 'pVAL'}`, price: (l.price + other) / 2, lo: Math.min(l.price, other), hi: Math.max(l.price, other) };
  });
  const meets = pairs.filter((p) => p.hi - p.lo <= limit + 1e-9);
  const near = pairs.reduce((a, b) => (b.hi - b.lo < a.hi - a.lo ? b : a));
  const words = meets.length
    ? `meets the previous session’s value edge: ${meets.map((m) => `${m.name} ${m.lo.toFixed(2)}–${m.hi.toFixed(2)}`).join(', ')}`
    : `no edge meets the previous session’s: nearest ${near.name}, ${(near.hi - near.lo).toFixed(2)} apart (limit ${limit.toFixed(2)}, ours)`;
  return { meets, words };
}

/** `compositeLevels`: write the composite on the location line, with the sessions behind it. Words only. */
export function compositeNote(check: Check, cp: CompositeRead | null, price: number, meet: { words: string } | null = null): Check {
  const at = (n: SessionLevel['name']) => cp?.levels.find((l) => l.name === n)?.price;
  const [vah, poc, val] = [at('cVAH'), at('cPOC'), at('cVAL')];
  const words =
    vah != null && poc != null && val != null
      ? `30-day composite (${cp!.label}): value ${val.toFixed(2)}–${vah.toFixed(2)}, POC ${poc.toFixed(2)}, price ${price > vah ? 'above' : price < val ? 'below' : 'inside'} it${meet ? `; ${meet.words}` : ''}`
      : `30-day composite not read: ${cp?.label ?? '0 sessions'} (at least ${COMPOSITE_MIN_SESSIONS} finished sessions needed, our minimum)`;
  return { ...check, text: `${check.text} · ${words}`, ...(check.lines ? { lines: [...check.lines, { state: 'pass' as CheckState, text: words }] } : {}) };
}

/** `equalHighs`: his chart for this example is the 15-minute one (`k41nIqVZaTg` 18:53); a slower chart uses its own candles. */
export const EQH_SECS = 900;
/** `equalHighs`: candles either side whose body tops must not pass a peak's (OURS). */
export const EQH_SWING = 2;
/** `equalHighs`: peaks are equal within this share of the average 15-minute range (OURS; his body tops span ~7 points, wicks up to 38 more). */
export const EQH_TOL = 0.5;
/** `equalHighs`: price must fall this many average 15-minute ranges below the peaks between two of them, or they are one high (OURS). */
export const EQH_PULLBACK = 1;
/** `equalHighs`: candles in the average 15-minute range (high − low, so an overnight gap does not widen it; OURS). */
const EQH_RANGE = 14;

/** Two or more equal highs that were broken, as they stand after a finished 15-minute candle. */
export interface EqualHighs {
  /** The line: the average of the peaks' body tops. */
  price: number;
  /** The peaks' body tops, oldest first. */
  tops: number[];
  /** Time of the last peak's candle: the level's identity (a peak belongs to one level). */
  lastPeak: number;
  /** The 15-minute candle that closed past them, and its last chart candle. */
  brokenTime: number;
  brokenIndex: number;
}

/** The 15-minute candles of a run, the last chart candle in each, and the 15-minute candle each chart candle is in. */
export interface EqualHighBars {
  q: Bar[];
  last: number[];
  of: number[];
  secs: number;
}
export function equalHighBars(bars: Bar[], secs: number, tz: string): EqualHighBars {
  const q = secs >= EQH_SECS ? bars : aggregateBars(bars, EQH_SECS, tz);
  const last: number[] = new Array(q.length).fill(-1);
  const of: number[] = new Array(bars.length).fill(0);
  let k = 0;
  for (let i = 0; i < bars.length; i++) {
    while (k + 1 < q.length && q[k + 1]!.time <= bars[i]!.time) k++;
    of[i] = k;
    last[k] = i;
  }
  return { q, last, of, secs: Math.max(secs, EQH_SECS) };
}

/** How many of the 15-minute candles are finished at the close of chart candle `i` (the one it is in only when `i` completes it). */
export function finishedAt(e: EqualHighBars, bars: Bar[], secs: number, i: number): number {
  const k = e.of[i]!;
  return bars[i]!.time + secs >= e.q[k]!.time + e.secs ? k + 1 : k;
}

/**
 * `equalHighs`: the broken equal highs standing after the first `n` 15-minute candles, with every peak at or after chart
 * candle `from` (the previous session's first). Walked candle by candle: a peak is known `EQH_SWING` candles after it,
 * so nothing later than the `n`th candle is read. A wick through the highs is not a break (his 20,392 and 20,410).
 */
export function brokenEqualHighs(e: EqualHighBars, from: number, n: number): EqualHighs[] {
  const { q } = e;
  const top = (k: number) => Math.max(q[k]!.open, q[k]!.close);
  const first = e.of[from] ?? 0;
  interface Group {
    peaks: number[];
    lo: number;
    hi: number;
    tol: number;
    range: number;
    broken: number | null;
  }
  let groups: Group[] = [];
  for (let c = first; c < n; c++) {
    const close = q[c]!.close;
    groups = groups.filter((g) => {
      // broken, then closed back below every peak: the old resistance did not hold as support
      if (g.broken != null) return close >= g.lo;
      if (close <= g.lo + g.tol) return true;
      if (g.peaks.length < 2) return false; // a single high taken out
      g.broken = c;
      return true;
    });
    const p = c - EQH_SWING;
    if (p < first || p < EQH_SWING) continue;
    const t = top(p);
    let peak = true;
    for (let d = 1; d <= EQH_SWING; d++) if (top(p - d) >= t || top(p + d) > t) peak = false;
    if (!peak) continue;
    const a = Math.max(0, p - EQH_RANGE + 1);
    let range = 0;
    for (let k = a; k <= p; k++) range += q[k]!.high - q[k]!.low;
    range /= p - a + 1;
    if (!(range > 0)) continue;
    const mid = (g: Group) => (g.lo + g.hi) / 2;
    const g = groups
      .filter((x) => x.broken == null && Math.max(x.hi, t) - Math.min(x.lo, t) <= x.tol)
      .sort((x, y) => Math.abs(mid(x) - t) - Math.abs(mid(y) - t))[0];
    if (!g) {
      groups.push({ peaks: [p], lo: t, hi: t, tol: EQH_TOL * range, range, broken: null });
      continue;
    }
    let low = Infinity;
    for (let k = g.peaks[g.peaks.length - 1]! + 1; k < p; k++) low = Math.min(low, q[k]!.low);
    // no real pull-back since the last peak: the same high, still being tested
    if (low > Math.min(g.lo, t) - EQH_PULLBACK * g.range) continue;
    g.peaks.push(p);
    g.lo = Math.min(g.lo, t);
    g.hi = Math.max(g.hi, t);
  }
  return groups
    .filter((g) => g.broken != null)
    .map((g) => {
      const tops = g.peaks.map(top);
      return {
        price: tops.reduce((x, y) => x + y, 0) / tops.length,
        tops,
        lastPeak: q[g.peaks[g.peaks.length - 1]!]!.time,
        brokenTime: q[g.broken!]!.time,
        brokenIndex: e.last[g.broken!]!,
      };
    });
}

/** `valueStack`: sessions whose value-area highs must cluster: his "over the past three sessions". */
export const VS_SESSIONS = 3;
/**
 * `valueStack`: the highs cluster when they lie within this share of those sessions' average value-area height
 * (OURS: he gives no number; his box at `eFWFD_fpW1Q` 12:18 is 30,795.00–30,822.25, 27 points, against value areas
 * about 140–245 points tall, so 0.11–0.19 of one).
 */
export const VS_SPREAD = 0.25;

/** The box around clustered value-area highs: from the lowest to the highest of them, oldest session first. */
export interface StackedEdge {
  lo: number;
  hi: number;
  prices: number[];
}
export interface ValueStack {
  /** The sessions' VAHs cluster: a ceiling. Null when they do not. */
  ceiling: StackedEdge | null;
  /** Clustered value-area lows (`valueStackShort` only): a floor. */
  floor: StackedEdge | null;
  /** Which sessions the floor was read from (as `from`, which is the ceiling's). */
  floorFrom?: 'last' | 'before';
  /** The value areas read, oldest first, and their average height (the measure of "clustering"). */
  areas: ValueArea[];
  height: number;
  /**
   * 'last': the latest sessions; 'before': the sessions before the previous one, which closed through their box
   * (his overnight session that moved up into or through the ceiling).
   */
  from: 'last' | 'before';
  /** High and low of the full sessions of the last 30 days: the monthly ceiling he targets. */
  month: { high: number; low: number; sessions: number } | null;
}

/** `valueStack` tuning (`valueStackSessions` …); the defaults are his rule. */
export interface StackOpts {
  sessions: number;
  lookback: number;
  spread: number;
  prior: boolean;
  short: boolean;
}
export const STACK_DEFAULTS: StackOpts = { sessions: VS_SESSIONS, lookback: 0, spread: VS_SPREAD, prior: true, short: false };
export const stackOptsOf = (c: Partial<ArStrategyCfg>): StackOpts => ({
  sessions: Math.max(2, Math.round(c.valueStackSessions ?? VS_SESSIONS)),
  lookback: Math.max(0, Math.round(c.valueStackLookback ?? 0)),
  spread: c.valueStackSpread != null && c.valueStackSpread > 0 ? c.valueStackSpread : VS_SPREAD,
  prior: c.valueStackPrior !== false,
  short: c.valueStackShort === true,
});

type Cluster = { areas: ValueArea[]; height: number; edge: StackedEdge | null };

/** The tightest `n` of these value areas' edges (their highs, or their lows), the latest on a tie; null when they do not cluster. */
function clusterOf(pool: readonly ValueArea[], n: number, spread: number, key: 'vah' | 'val'): Cluster {
  const idx = pool.map((_, k) => k).sort((x, y) => pool[x]![key] - pool[y]![key] || x - y);
  let best: number[] | null = null;
  let bestRange = Infinity;
  for (let k = 0; k + n <= idx.length; k++) {
    const pick = idx.slice(k, k + n);
    const range = pool[pick[n - 1]!]![key] - pool[pick[0]!]![key];
    const recency = pick.reduce((a, b) => a + b, 0);
    if (range < bestRange - 1e-12 || (Math.abs(range - bestRange) <= 1e-12 && best && recency > best.reduce((a, b) => a + b, 0))) {
      best = pick;
      bestRange = range;
    }
  }
  const chosen = (best ?? []).sort((x, y) => x - y).map((k) => pool[k]!);
  const height = chosen.length ? chosen.reduce((sum, a) => sum + (a.vah - a.val), 0) / chosen.length : 0;
  const prices = chosen.map((a) => a[key]);
  const [lo, hi] = [Math.min(...prices), Math.max(...prices)];
  return { areas: chosen, height, edge: chosen.length === n && height > 0 && hi - lo <= spread * height ? { lo, hi, prices } : null };
}

/**
 * The box from value areas (oldest first) and the last session's closing price: the clustered value-area highs
 * (`edge: 'vah'`, a ceiling) or lows (`'val'`, a floor) of the latest `sessions` sessions (or the tightest of the last
 * `lookback`); else the sessions before the last one, when it closed through that box (it moved up into or through a
 * ceiling, or down into or through a floor: his "overnight session"). Null with too few areas.
 */
export function stackedBox(
  areas: readonly ValueArea[],
  lastClose: number | null,
  o: StackOpts = STACK_DEFAULTS,
  edge: 'vah' | 'val' = 'vah',
): (Omit<ValueStack, 'month' | 'floor' | 'ceiling'> & { box: StackedEdge | null }) | null {
  const n = o.sessions;
  if (areas.length < n) return null;
  const pool = (list: readonly ValueArea[]) => list.slice(-Math.max(o.lookback, n));
  const last = clusterOf(pool(areas), n, o.spread, edge);
  if (last.edge) return { areas: last.areas, height: last.height, box: last.edge, from: 'last' };
  if (o.prior && areas.length > n && lastClose != null) {
    const before = clusterOf(pool(areas.slice(0, -1)), n, o.spread, edge);
    const through = before.edge && (edge === 'vah' ? lastClose >= before.edge.lo : lastClose <= before.edge.hi);
    if (before.edge && through) return { areas: before.areas, height: before.height, box: before.edge, from: 'before' };
  }
  return { areas: last.areas.length ? last.areas : areas.slice(-n), height: last.height, box: null, from: 'last' };
}

/** The ceiling alone, his rule (kept for the chart box and the tests). */
export function stackedCeiling(
  areas: readonly ValueArea[],
  lastClose: number | null = null,
  sessions = VS_SESSIONS,
  spread = VS_SPREAD,
): Omit<ValueStack, 'month' | 'floor'> | null {
  const r = stackedBox(areas, lastClose, { ...STACK_DEFAULTS, sessions, spread });
  return r ? { ceiling: r.box, areas: r.areas, height: r.height, from: r.from } : null;
}

/**
 * `valueStack` as seen at the start of the session starting at `ss`: from the full sessions (`starts`, each at least
 * `MIN_LEVEL_SESSION_SECS` long) that finished before it. Only finished candles, so no look-ahead. Value areas are
 * 70 % with `rows` rows, from the 1-minute candles when they cover the session (`profileOver`), else the chart's.
 * Null with fewer than `VS_SESSIONS` full sessions, or when one of them has no profile.
 */
export function valueStackAt(bars: Bar[], fine: Bar[] | null, secs: number, starts: number[], ss: number, rows: number, o: StackOpts = STACK_DEFAULTS): ValueStack | null {
  const full: [number, number][] = [];
  for (let k = 0; k < starts.length; k++) {
    const a = starts[k]!;
    const z = (k + 1 < starts.length ? starts[k + 1]! : ss) - 1;
    if (z >= a && bars[z]!.time + secs - bars[a]!.time >= MIN_LEVEL_SESSION_SECS) full.push([a, z]);
  }
  if (full.length < o.sessions) return null;
  const areas: ValueArea[] = [];
  for (const [a, z] of full.slice(-(Math.max(o.lookback, o.sessions) + 1))) {
    const p = profileOver(bars, fine, secs, a, z, rows, VALUE_AREA);
    if (!p) {
      // a session without a profile: only the sessions after it count
      areas.length = 0;
      continue;
    }
    areas.push({ vah: p.vah, val: p.val, poc: p.pocPrice });
  }
  const lastClose = bars[full[full.length - 1]![1]]!.close;
  const up = stackedBox(areas, lastClose, o, 'vah');
  if (!up) return null;
  const down = o.short ? stackedBox(areas, lastClose, o, 'val') : null;
  const read = { ceiling: up.box, floor: down?.box ?? null, ...(down?.box ? { floorFrom: down.from } : {}), areas: up.areas, height: up.height, from: up.from };
  const since = bars[ss]!.time - VM_COMPOSITE_DAYS * 86400;
  const recent = full.filter((s) => bars[s[0]]!.time >= since);
  let high = -Infinity;
  let low = Infinity;
  for (const [a, z] of recent)
    for (let j = a; j <= z; j++) {
      high = Math.max(high, bars[j]!.high);
      low = Math.min(low, bars[j]!.low);
    }
  return { ...read, month: recent.length ? { high, low, sessions: recent.length } : null };
}

/** `valueStack` in words for the location line. */
function stackWords(st: ValueStack, price: number, o: StackOpts): string {
  const which = (from: ValueStack['from']) =>
    from === 'before' ? `the ${o.sessions} sessions before the last one (which closed through them)` : `${o.sessions} of the last ${Math.max(o.lookback, o.sessions)} sessions`;
  const parts: string[] = [];
  if (st.ceiling) {
    const e = st.ceiling;
    const where = price > e.hi ? 'above' : price < e.lo ? 'below' : 'inside';
    const idea = where === 'below' ? 'a long location once a candle closes at or above it' : 'long if sellers fail to push back below it';
    parts.push(`${which(st.from)}: ceiling ${e.lo.toFixed(2)}–${e.hi.toFixed(2)} (value-area highs ${e.prices.map((p) => p.toFixed(2)).join(' · ')}), price ${where} it: ${idea}`);
  } else {
    const ps = st.areas.map((a) => a.vah);
    parts.push(`${which(st.from)}: value-area highs do not cluster (${(Math.max(...ps) - Math.min(...ps)).toFixed(2)} apart, over ${(o.spread * st.height).toFixed(2)})`);
  }
  if (st.floor) {
    const e = st.floor;
    const where = price > e.hi ? 'above' : price < e.lo ? 'below' : 'inside';
    const idea = where === 'above' ? 'a short location once a candle closes at or below it' : 'short if buyers fail to push back above it';
    parts.push(`${which(st.floorFrom ?? 'last')}: floor ${e.lo.toFixed(2)}–${e.hi.toFixed(2)} (value-area lows ${e.prices.map((p) => p.toFixed(2)).join(' · ')}), price ${where} it: ${idea}`);
  }
  return `stacked value, ${parts.join('; ')}`;
}

/** `valueStack`: write the read on the location line. Words only: the check's verdict is unchanged. */
export function stackNote(check: Check, st: ValueStack | null, price: number, o: StackOpts = STACK_DEFAULTS): Check {
  const words = st ? stackWords(st, price, o) : `stacked value not read: fewer than ${o.sessions} full sessions before this one`;
  return { ...check, text: `${check.text} · ${words}`, ...(check.lines ? { lines: [...check.lines, { state: 'pass' as CheckState, text: words }] } : {}) };
}

/** The `valueStack` zone: his box [lo, hi] around the clustered value-area highs, a long location (lows: a short one). */
function makeStackLeg(edge: StackedEdge, dir: 'up' | 'down', i: number): Leg {
  const price = (edge.lo + edge.hi) / 2;
  const up = dir === 'up';
  const at: Pivot = { index: i, price, kind: up ? 'H' : 'L', confirmedAt: i };
  const name = up ? 'stacked VAH' : 'stacked VAL';
  const labels = [`${edge.lo.toFixed(2)}–${edge.hi.toFixed(2)}`, `${edge.prices.length} sessions' value-area ${up ? 'highs' : 'lows'} ${edge.prices.map((p) => p.toFixed(2)).join(' · ')}`];
  return {
    key: `v${name}|${dir}|${i}`,
    from: at,
    to: at,
    dir,
    zoneNear: up ? edge.hi : edge.lo,
    zoneFar: up ? edge.lo : edge.hi,
    farName: `the box's ${up ? 'bottom' : 'top'}`,
    noun: 'session level',
    vs: true,
    level: { name, price, strike: price, kind: 'session stack', labels },
    trades: 0,
    seen: i,
    target: NaN,
    insideValue: null,
    touchIndex: null,
    extremeIndex: null,
    flowNoData: false,
    dead: null,
    deadAt: null,
  };
}

/** `fvg` read from a config that may predate it: anything but 'first' / 'all' is off (a preset without the key, a stray value). */
export function fvgMode(cfg: Partial<ArStrategyCfg>): FvgMode {
  return cfg.fvg === 'first' || cfg.fvg === 'all' ? cfg.fvg : 'off';
}

/** `fvgTrade`, read safely: only the exact 'k41n' switches his FVG entry model on. */
export function fvgTradeOf(cfg: Partial<ArStrategyCfg>): FvgTrade {
  return cfg.fvgTrade === 'k41n' ? 'k41n' : 'strategy';
}

/** `eqhTrade`, read safely: his entry unless it is exactly 'strategy' (a preset without the key has `equalHighs` off). */
export function eqhTradeOf(cfg: Partial<ArStrategyCfg>): EqhTrade {
  return cfg.eqhTrade === 'strategy' ? 'strategy' : 'k41n';
}

/** A three-candle gap completed by candle `i` (c3): bullish when c1's high is below c3's low, bearish the other way. */
export interface FvgGap {
  /** Index of c1; c2 = c1 + 1 is the displacement candle, c3 = c1 + 2. */
  c1: number;
  bullish: boolean;
  /** Gap edges: top > bottom. */
  top: number;
  bottom: number;
}

/** A thin gap (`thinFvg`): its CE (50 % line) and the low-volume node(s) of the displacement candle inside it. */
export interface ThinFvg extends FvgGap {
  ce: number;
  /** The thinnest row of the pocket nearest the CE. */
  lvn: number;
  /** That air pocket: the run of thin rows (clipped to the gap) the zone is built on. */
  pocket: { lo: number; hi: number };
  /** The thinnest row of every pocket in the gap, low to high. */
  lvns: number[];
  /** The chosen pocket's rows: `key` = round(row price / `step`), `vol` = the displacement candle's volume there. */
  rows: { key: number; vol: number }[];
  /** Footprint row height. */
  step: number;
  /** A row is thin at or under this: `FVG_POCKET` × the displacement candle's busiest row. */
  cut: number;
}

/** Does the footprint row [price, price + step] lie in the gap, at least partly? */
function rowInGap(price: number, step: number, g: Pick<FvgGap, 'top' | 'bottom'>): boolean {
  return price + step > g.bottom + 1e-9 && price < g.top - 1e-9;
}

/** "a three candle pattern, the gap between candle one and candle three" (`34MhSJsRF_M` 1:08), on finished candles. */
export function fvgGapAt(bars: Bar[], i: number): FvgGap | null {
  if (i < 2) return null;
  const c1 = bars[i - 2]!;
  const c3 = bars[i]!;
  if (c1.high < c3.low) return { c1: i - 2, bullish: true, top: c3.low, bottom: c1.high };
  if (c1.low > c3.high) return { c1: i - 2, bullish: false, top: c1.low, bottom: c3.high };
  return null;
}

/**
 * `fvg`: a row is part of an "air pocket" when it traded at most this share of the displacement candle's busiest row
 * (OURS: he gives no number, only "parts of this candle where it looks like volume barely exists", 4:29, and "no clean
 * air pocket where price rushed through uncontested" for the low-quality gap, slide at 6:19–7:35).
 */
export const FVG_POCKET = 0.1;

/**
 * The displacement candle's air pockets inside the gap, from its footprint: rows sorted by price, rows it skipped (no
 * trade at all) counted as 0; a pocket is a run of rows, each at most `FVG_POCKET` of the candle's busiest row, whose
 * middles lie inside the gap ("a clear low volume node inside the candle body … thin participation through part of the
 * move", slide at 5:38). The candle's first and last rows are thin by nature and never count. Null (not thin) when there
 * is no pocket: volume through the whole gap is "displacement with acceptance" (7:35); also when there is no footprint.
 * The pocket used is the one nearest the CE; `lvn` is its thinnest row (nearest the CE on a tie).
 */
export function thinFvg(gap: FvgGap, fp: FootprintCandle | null | undefined): ThinFvg | null {
  if (!fp || !(fp.step > 0) || fp.levels.length < 2) return null;
  const rows = [...fp.levels].sort((a, b) => a.price - b.price);
  const p0 = rows[0]!.price;
  const n = Math.round((rows[rows.length - 1]!.price - p0) / fp.step) + 1;
  if (n < 3 || n > 5000) return null;
  const v: number[] = new Array(n).fill(0);
  for (const r of rows) {
    const k = Math.round((r.price - p0) / fp.step);
    if (k >= 0 && k < n) v[k]! += r.ask + r.bid;
  }
  const max = Math.max(...v);
  if (!(max > 0)) return null;
  const ce = (gap.top + gap.bottom) / 2;
  const mid = (k: number) => p0 + k * fp.step + fp.step / 2;
  const pockets: { lo: number; hi: number; lvn: number; rows: { key: number; vol: number }[] }[] = [];
  let from = -1;
  for (let k = 1; k <= n - 1; k++) {
    const thin = k < n - 1 && v[k]! <= max * FVG_POCKET && mid(k) > gap.bottom && mid(k) < gap.top;
    if (thin && from < 0) from = k;
    if (!thin && from >= 0) {
      let best = from;
      for (let j = from; j < k; j++) if (v[j]! < v[best]! || (v[j] === v[best] && Math.abs(mid(j) - ce) < Math.abs(mid(best) - ce))) best = j;
      const rows = Array.from({ length: k - from }, (_, x) => ({ key: Math.round((p0 + (from + x) * fp.step) / fp.step), vol: v[from + x]! }));
      pockets.push({ lo: Math.max(gap.bottom, p0 + from * fp.step), hi: Math.min(gap.top, p0 + k * fp.step), lvn: mid(best), rows });
      from = -1;
    }
  }
  if (!pockets.length) return null;
  const dist = (p: { lo: number; hi: number }) => (ce < p.lo ? p.lo - ce : ce > p.hi ? ce - p.hi : 0);
  const pocket = pockets.reduce((x, y) => (dist(y) < dist(x) ? y : x));
  return { ...gap, ce, lvn: pocket.lvn, pocket: { lo: pocket.lo, hi: pocket.hi }, lvns: pockets.map((p) => p.lvn), rows: pocket.rows, step: fp.step, cut: max * FVG_POCKET };
}

/** The `fvg` zone: from the air pocket's near edge (touched when price comes back into it) to the gap's far edge (a close past it cancels). */
function makeFvgLeg(g: ThinFvg, i: number): Leg {
  const dir = g.bullish ? 'up' : 'down';
  const at: Pivot = { index: i, price: g.lvn, kind: g.bullish ? 'H' : 'L', confirmedAt: i };
  const labels = [
    `${g.bullish ? 'bullish' : 'bearish'} gap ${g.bottom.toFixed(2)}–${g.top.toFixed(2)}, thin ${g.pocket.lo.toFixed(2)}–${g.pocket.hi.toFixed(2)}, CE ${g.ce.toFixed(2)} ${g.ce >= g.pocket.lo && g.ce <= g.pocket.hi ? 'inside it' : `${Math.min(Math.abs(g.ce - g.pocket.lo), Math.abs(g.ce - g.pocket.hi)).toFixed(2)} outside it`}`,
  ];
  return {
    key: `f${i}|${dir}`,
    from: at,
    to: at,
    dir,
    // "price returning into that low volume zone" (10:05): touched at the pocket's near edge
    zoneNear: g.bullish ? g.pocket.hi : g.pocket.lo,
    zoneFar: g.bullish ? g.bottom : g.top,
    farName: `the gap's far edge`,
    noun: 'fvg',
    fvg: g,
    level: { name: 'FVG LVN', price: g.lvn, strike: g.lvn, kind: 'fvg', labels },
    trades: 0,
    seen: i,
    target: NaN,
    insideValue: null,
    touchIndex: null,
    extremeIndex: null,
    flowNoData: false,
    dead: null,
    deadAt: null,
  };
}

/** `valueMigration` in words for the location line. */
function migrationWords(vm: ValueMigration, price: number): string {
  const step = (s: VaStep | null) => (s == null ? 'not enough data' : s === 'overlap' ? 'overlapping' : `stepping ${s}`);
  const read =
    vm.bias === 'balance'
      ? 'sideways, no location from it'
      : vm.bias === 'up'
        ? 'value up: long at the top of prior value (pVAH) while price holds above it'
        : 'value down: short at the bottom of prior value (pVAL) while price holds below it';
  const c = vm.composite;
  const where = c ? (price > c.vah ? 'above' : price < c.val ? 'below' : 'inside') : null;
  const comp = c ? ` · ${c.sessions}-session composite POC ${c.poc.toFixed(2)}, price ${where} its value ${c.val.toFixed(2)}–${c.vah.toFixed(2)}` : '';
  const chain = vm.weeks.length > 1 ? ` (last ${vm.weeks.length + 1} weeks: ${vm.weeks.join(' → ')})` : '';
  const run = vm.run === undefined ? '' : vm.run == null ? `, fewer than ${VM_RUN_WEEKS} finished weeks to follow` : `, the last ${VM_RUN_WEEKS} finished weeks ${vm.run === 'overlap' ? 'without one direction' : `both edges ${vm.run === 'up' ? 'higher' : 'lower'} each week`}`;
  return `value migration: ${read}; weekly ${step(vm.week)}${chain}${run}, sessions ${step(vm.session)}${comp}`;
}

/** `valueMigration`: write the read on the location line. Words only: the check's verdict is unchanged. */
export function migrationNote(check: Check, vm: ValueMigration | null, price: number, read: ValueRead | null = null): Check {
  let words = vm ? migrationWords(vm, price) : 'value migration not read: fewer than two full sessions before this one';
  if (vm && read && read.morning !== 'balance')
    words +=
      read.bias === 'balance'
        ? ` · flipped: ${flipWords(read)}`
        : read.poc != null
          ? ` · holding: today's POC ${read.poc.toFixed(2)} is ${read.morning === 'up' ? 'above pVAH' : 'below pVAL'} ${read.edge?.toFixed(2)}`
          : read.edge != null
            ? ` · today's POC read from ${VM_FLIP_MINUTES} minutes in`
            : '';
  return { ...check, text: `${check.text} · ${words}`, ...(check.lines ? { lines: [...check.lines, { state: 'pass' as CheckState, text: words }] } : {}) };
}

/**
 * `minVolume` (OUR threshold for his "low participation"): fails a passing environment when the last 30 minutes
 * traded less than `min` × the usual for that time of day; warns when there are too few earlier days to compare.
 */
function volumeCheck(check: Check, rv: RelVolume | null, min: number, t: number, chartSecs: number, tz: string): Check {
  if (check.state === 'fail' || check.state === 'wait') return check;
  if (!rv) return { state: 'warn', kind: 'volume', text: `${check.text} · volume not checked: fewer than 5 earlier days to compare` };
  const span = `${fmtTime(t + chartSecs - (rv.toMin - rv.fromMin) * 60, tz)}–${fmtTime(t + chartSecs, tz)}`;
  const read = `volume ${rv.ratio.toFixed(2)}× usual for ${span}`;
  if (rv.ratio < min)
    return { state: 'fail', kind: 'volume', text: `${check.text} · ${read}: low participation (below ${min}×, our threshold), no trade` };
  return { ...check, text: `${check.text} · ${read}` };
}

/** `range: 'both'`: name the other live zone too, so the checklist shows every zone being watched. */
function alsoWatching(check: Check, leg: Leg | null, weekLeg: Leg | null, swingLeg: Leg | null): Check {
  const other = leg === weekLeg ? swingLeg : leg === swingLeg ? weekLeg : null;
  if (!other || other.dead || other === leg) return check;
  const [lo, hi] = [Math.min(other.zoneNear, other.zoneFar), Math.max(other.zoneNear, other.zoneFar)];
  const what = other.noun === 'week range' ? 'week range' : 'intraday swing';
  return { ...check, text: `${check.text} · also watching the ${what} ${other.dir === 'up' ? 'discount' : 'premium'} zone ${lo.toFixed(2)}–${hi.toFixed(2)}` };
}

/** The location line for a gamma-level zone (`gamma: 'levels'`). */
function gammaLocationCheck(leg: Leg, b: Bar, cfg: ArStrategyCfg, c: LegCtx): Check {
  const lv = leg.level!;
  const long = leg.dir === 'up';
  const idea = long ? 'long' : 'short';
  const who = long ? 'sellers' : 'buyers';
  const name = levelName(lv);
  const when = leg.deadAt != null ? fmtWhen(c.bars[leg.deadAt]!.time, c.tz) : '';
  const bandText = `${Math.min(leg.zoneNear, leg.zoneFar).toFixed(2)}–${Math.max(leg.zoneNear, leg.zoneFar).toFixed(2)}`;
  if (leg.dead === 'invalidated') {
    const text = `price closed through ${name} at ${when} (accepted ${long ? 'below' : 'above'} it): ${idea} idea cancelled`;
    return { state: leg.deadAt != null && leg.deadAt >= c.sessionStart ? 'fail' : 'wait', text };
  }
  if (leg.dead === 'used') return { state: 'wait', text: `${name} has had its ${cfg.legTrades} trades (last at ${when}): waiting for another level` };
  if (leg.dead) return { state: 'wait', text: `the setup at ${name} ran out of time at ${when}: waiting for another test` };
  if (leg.touchIndex == null)
    return { state: 'wait', text: `${nounOf(leg)} ${name}: ${idea} if ${who} fail there, ${Math.abs(b.close - (leg.vs || leg.fvg ? leg.zoneNear : lv.price)).toFixed(2)} away (${leg.vs ? 'box' : leg.fvg ? 'thin part to the gap’s far edge' : 'band'} ${bandText})` };
  const insideFail =
    leg.insideValue && (leg.fvg ? cfg.fvgRequireOutside === true : leg.cp ? cfg.compositeRequireOutside === true : leg.eq ? cfg.eqhRequireOutside === true : leg.wk ? cfg.weeklyRequireOutside === true : leg.vs ? cfg.valueStackRequireOutside : leg.vm ? cfg.valueMigrationRequireOutside : leg.noun === 'gamma level' ? cfg.gammaRequireOutside : cfg.sessionRequireOutside)
      ? leg.vm || leg.vs || leg.wk
        ? 'zone overlaps the 30-day composite’s value area: where most of the business was done'
        : 'zone overlaps the previous session’s value area: a busy price'
      : null;
  if (insideFail) return { state: 'fail', text: `price reached ${name}; ${insideFail}` };
  // his decision vs reaction read (`luMedeeFVug` 16:33–19:34): stacking raises the odds of chop and retests, no more, and
  // "you can't necessarily know in advance", so it is words here and changes no rule
  const stack =
    leg.noun !== 'gamma level' || lv.kind === 'flip'
      ? null
      : lv.labels.length >= 2
        ? `${lv.labels.length} labels on this strike (${lv.labels.join('·')}): a stacked level, so chop and several tests are more likely before it resolves`
        : lv.single
          ? 'one gamma label only: a quicker reaction is more likely, unless price structure overlaps here too'
          : null;
  // a stacked-value box is reached from above (a retest after a breakout) or from below (price rising into it, as on 13 Aug)
  const reached = leg.vs
    ? `price is in ${name} (long if sellers fail to push it back below)`
    : leg.fvg
      ? `price is back at the thin part of the gap, ${name} (${idea} if ${who} fail there)`
      : `price reached ${name} from ${long ? 'above' : 'below'} (${idea} if ${who} fail there)`;
  return {
    state: 'pass',
    text: `${reached}${stack ? `; ${stack}` : ''}`,
    lines: [
      { state: 'pass', text: reached },
      ...(stack ? [{ state: 'pass' as CheckState, text: stack }] : []),
    ],
    detail: leg.fvg
      ? `${nounOf(leg)} as the location: the gap's air pocket, where price barely traded on the way ${long ? 'up' : 'down'}; a close past the gap's far edge cancels it; the footprint decides`
      : leg.vs
      ? `${nounOf(leg)} as the location (his box ${bandText}, from the lowest to the highest of the clustered value-area highs); the footprint decides`
      : `${nounOf(leg)} as the location (band ${bandText}, ${cfg.gammaBand} × ATR: our number); the footprint decides`,
  };
}

/**
 * An IB zone (`ibLevels`): the level check, then the setup's own rule. A failed auction needs the confirming candle
 * to close back inside the first hour's range; a continuation at the middle can ask for the session VWAP there too.
 */
function ibLocationCheck(leg: Leg, b: Bar, cfg: ArStrategyCfg, c: LegCtx): Check {
  const base = gammaLocationCheck(leg, b, cfg, c);
  const ib = leg.ib;
  if (base.state !== 'pass' || !ib || !leg.level) return base;
  const long = leg.dir === 'up';
  if (leg.level.name !== 'IBM') {
    const inside = long ? b.close > ib.lo : b.close < ib.hi;
    const edge = long ? `the IB low ${ib.lo.toFixed(2)}` : `the IB high ${ib.hi.toFixed(2)}`;
    if (!inside) return { state: 'wait', text: `price broke ${long ? 'below' : 'above'} ${edge}: a failed auction needs a close back inside` };
    return {
      ...base,
      text: `failed auction: price broke ${long ? 'below' : 'above'} ${edge} and closed back inside (${long ? 'long' : 'short'} to the IB middle ${ib.mid.toFixed(2)})`,
    };
  }
  const near = ib.vwap != null && Math.abs(ib.vwap - ib.mid) <= (ib.hi - ib.lo) / 4;
  const vw = ib.vwap == null ? 'no volume for a VWAP' : `session VWAP ${ib.vwap.toFixed(2)}, ${Math.abs(ib.vwap - ib.mid).toFixed(2)} from the middle`;
  if (cfg.ibVwap && !near) return { state: 'fail', text: `pull-back to the IB middle ${ib.mid.toFixed(2)}, but ${vw}: no VWAP confluence` };
  return {
    ...base,
    text: `continuation: the first hour went ${long ? 'up' : 'down'}, price pulled back to the IB middle ${ib.mid.toFixed(2)}; ${vw}${near ? ' (confluence)' : ''}`,
  };
}

/** `gamma: 'levels'`: append the nearest gamma level being watched to a Fib zone's location line. */
const withWatching = (check: Check, c: LegCtx): Check => (c.watching ? { ...check, text: `${check.text} · ${c.watching}` } : check);

function locationCheck(leg: Leg | null, b: Bar, cfg: ArStrategyCfg, c: LegCtx): Check {
  if (leg?.noun === 'ib level') return ibLocationCheck(leg, b, cfg, c);
  if (leg?.level) return gammaLocationCheck(leg, b, cfg, c);
  return withWatching(fibLocationCheck(leg, b, cfg, c), c);
}

function fibLocationCheck(leg: Leg | null, b: Bar, cfg: ArStrategyCfg, c: LegCtx): Check {
  if (!leg)
    return {
      state: 'wait',
      text: cfg.range !== 'swing' ? `building the week range (needs ${cfg.rangeDays} days of candles)` : 'no swing in the trend’s direction yet',
    };
  const next = leg.noun === 'week range' ? 'a new high or low' : 'a new swing';
  const side = leg.dir === 'up' ? 'discount' : 'premium';
  const idea = leg.dir === 'up' ? 'long' : 'short';
  const name = legName(leg, c);
  const when = leg.deadAt != null ? fmtWhen(c.bars[leg.deadAt]!.time, c.tz) : '';
  if (leg.dead === 'invalidated') {
    // cancelled in this session: a red mark; an older cancel is just history, so wait for the next swing
    if (leg.deadAt != null && leg.deadAt >= c.sessionStart)
      return { state: 'fail', text: `closed past ${leg.farName} (${leg.zoneFar.toFixed(2)}) at ${when}: ${idea} zone cancelled · ${name}` };
    return { state: 'wait', text: `the last ${idea} zone was cancelled on ${when} (${name}): waiting for ${next}` };
  }
  if (leg.dead === 'extended')
    return { state: 'wait', text: `price ran past the ${leg.dir === 'up' ? 'high' : 'low'} ${leg.to.price.toFixed(2)} at ${when} before pulling back: waiting for ${next}` };
  if (leg.dead === 'used')
    return {
      state: 'wait',
      text:
        leg.noun === 'week range'
          ? `this week range has had its ${cfg.legTrades} trades (last at ${when}, ${name}): waiting for ${next}`
          : `this swing’s setup was decided at ${when} (${name}): waiting for ${next}`,
    };
  if (leg.dead === 'expired') return { state: 'wait', text: `this ${leg.noun}’s setup ran out of time at ${when} (${name}): waiting for ${next}` };
  // `fibValue: 'range'`: his profile from the range's first swing to now, and the part of the zone past its value area
  const edgeName = leg.dir === 'up' ? 'value area low' : 'value area high';
  const ranged = cfg.fibValue === 'range' && leg.valueEdge != null;
  const value = leg.insideValue
    ? {
        state: (cfg.requireOutsideValue ? 'fail' : 'warn') as CheckState,
        note: ranged
          ? cfg.requireOutsideValue
            ? `the range's value area (from its first swing to now) covers the whole zone (${edgeName} ${leg.valueEdge!.toFixed(2)}): not ${side}`
            : `zone overlaps the range's value area (${edgeName} ${leg.valueEdge!.toFixed(2)}): a busy price, less ideal`
          : 'zone overlaps the value area: a busy price, less ideal',
      }
    : {
        state: 'pass' as CheckState,
        note: ranged
          ? leg.touchEdge != null
            ? `${leg.dir === 'up' ? 'below' : 'above'} the range's ${edgeName} ${leg.valueEdge!.toFixed(2)} and inside the zone: his ${side}`
            : `zone is ${leg.dir === 'up' ? 'below' : 'above'} the range's value area (${edgeName} ${leg.valueEdge!.toFixed(2)}), as he prefers`
          : `zone is ${leg.dir === 'up' ? 'below' : 'above'} the value area, as he prefers`,
      };
  if (leg.touchIndex == null) {
    const near = nearEdge(leg);
    const away = Math.abs(b.close - near);
    const part = leg.touchEdge != null ? ` (${side} from ${leg.touchEdge.toFixed(2)}, past the range's ${edgeName})` : '';
    return { state: 'wait', text: `${side} ${leg.farName === '0.886' ? 'zone' : 'decoder box'} ${Math.min(leg.zoneNear, leg.zoneFar).toFixed(2)}–${Math.max(leg.zoneNear, leg.zoneFar).toFixed(2)}${part} (${idea}), ${away.toFixed(2)} away · ${name}` };
  }
  return {
    state: value.state,
    text: `price reached the ${side} zone (${idea}); ${value.note}${c.stacked ? `; ${c.stacked}` : ''} · ${name}`,
    lines: [
      { state: 'pass', text: `price reached the ${side} zone (${idea})` },
      { state: value.state, text: value.note },
      ...(c.stacked ? [{ state: 'pass' as CheckState, text: c.stacked }] : []),
    ],
    detail: `Fib drawn on ${name}`,
  };
}

function pathCheck(leg: Leg | null, price: number, day: AvrDay | null, market: ArMarket): Check {
  if (!leg) return { state: 'wait', text: 'no target yet' };
  if (leg.level && !Number.isFinite(leg.target))
    return {
      state: 'fail',
      text: `no ${leg.noun === 'session level' || leg.noun === 'fvg' ? 'level' : 'major gamma level'} beyond ${leg.level.name} to target (${leg.dir === 'up' ? 'above' : 'below'} it): no trade`,
    };
  if (!market.hasAsia) return { state: 'warn', text: 'not checked: Asia-range levels need an overnight session, which NSE does not have' };
  if (!day) return { state: 'warn', text: 'no Asia-range levels for today (needs daily candles)' };
  const up = leg.dir === 'up';
  const max = day.levels.find((l) => l.key === 'max' && l.side === (up ? 'up' : 'down'));
  if (max && (up ? price > max.hi : price < max.lo)) return { state: 'fail', text: 'already past the Max level: an outlier day' };
  const lo = Math.min(price, leg.target);
  const hi = Math.max(price, leg.target);
  const block = day.levels.find(
    (l) => (l.key === 'avrPlus' || l.key === 'max') && l.side === (up ? 'up' : 'down') && l.hi > lo && l.lo < hi,
  );
  if (block) return { state: 'warn', text: `${block.label} sits before the target: the move may tire there` };
  return { state: 'pass', text: `clear run to the target ${leg.target.toFixed(2)}` };
}

function decide(checks: Record<StepKey, Check>, cfg: ArStrategyCfg): { fail: { step: StepKey; text: string } | null; warnings: string[] } {
  const warnings: string[] = [];
  for (const { key } of STEPS) {
    const c = checks[key];
    if (c.state === 'fail' || c.state === 'wait') return { fail: { step: key, text: c.text }, warnings };
    if (c.state === 'warn') {
      if (!cfg.allowWarnings) return { fail: { step: key, text: c.text }, warnings };
      warnings.push(`${key}: ${c.text}`);
    }
  }
  return { fail: null, warnings };
}

/** Totals for the panel: trades closed, wins, points and R (before costs). */
export function arSummary(trades: ArTrade[]) {
  const closed = trades.filter((t) => t.outcome !== 'open');
  const wins = closed.filter((t) => (t.points ?? 0) > 0).length;
  const points = closed.reduce((s, t) => s + (t.points ?? 0), 0);
  const rs = closed.map((t) => t.r ?? 0).sort((a, b) => a - b);
  const median = rs.length ? (rs.length % 2 ? rs[(rs.length - 1) / 2]! : (rs[rs.length / 2 - 1]! + rs[rs.length / 2]!) / 2) : null;
  return {
    trades: closed.length,
    open: trades.length - closed.length,
    wins,
    points,
    avgR: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null,
    medianR: median,
  };
}
