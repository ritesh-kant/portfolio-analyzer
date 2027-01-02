import { SETTING } from '../../components/tv/setting-names.ts';
import { LOCATION_TAGS } from '../../components/tv/location-tags.ts';
import { type ArStrategyCfg, type LocationSource, fvgMode, LOCATION_SOURCES, mtfBiasMode, turnModesOf, weeklyMode } from '../tv/ar-strategy.ts';
import { allDay } from '../tv/delta-market.ts';
import type { PhoneTag } from './tag.ts';

/**
 * A preset's settings in plain words for the phone app: how it trades, and what differs between two versions of it.
 * Read-only: the rules are edited on the website. Pure. `c` is always a full settings object (`resolveCfg`).
 */

export interface PhoneRule {
  name: string;
  text: string;
  tags?: PhoneTag[];
}
export interface PhoneChange {
  name: string;
  text: string;
}

const num = (n: number) => String(Math.round(n * 100) / 100);
const times = (n: number) => `${num(n)} times the risk`;
const hhmm = (at: number, m = ((at % 1440) + 1440) % 1440) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
const and = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

/** Each location: is it on, only inside the Fib zone, and does it need stacked one-sided orders. */
function sources(c: ArStrategyCfg): { id: LocationSource; inFib: boolean; stack: boolean }[] {
  const all: [LocationSource, boolean, boolean, boolean][] = [
    ['gamma', c.gammaLocations, c.gammaInsideFib, c.gammaRequireStack],
    ['session', c.sessionLevels === 'on', c.sessionInsideFib, c.sessionRequireStack],
    ['fib', c.fibZones, false, c.requireStack],
    ['value', c.valueMigration === true, c.valueMigrationInsideFib, c.valueMigrationRequireStack],
    ['stack', c.valueStack === true, c.valueStackInsideFib, c.valueStackRequireStack],
    ['weekly', weeklyMode(c) !== 'off', c.weeklyInsideFib, c.weeklyRequireStack],
    ['ib', c.ibLevels === true, c.ibInsideFib, c.ibRequireStack],
    ['fvg', fvgMode(c) !== 'off', false, c.fvgRequireStack],
    ['eqh', c.equalHighs === true, c.eqhInsideFib, c.eqhRequireStack],
    ['composite', c.compositeLevels === true, c.compositeInsideFib, c.compositeRequireStack],
    ['us', c.usSessionLevels === true, false, false],
    ['old', c.oldLevels === true, false, false],
  ];
  return all.filter(([, on]) => on).map(([id, , inFib, stack]) => ({ id, inFib: inFib === true, stack: stack === true }));
}

function environment(c: ArStrategyCfg, levels: boolean): string {
  const hours = c.structTf / 3600;
  const trend = c.envRule !== 'structure' ? 'main' : Number.isInteger(hours) ? `${hours}-hour` : `${Math.round(c.structTf / 60)}-minute`;
  return [
    `Follows the ${trend} trend${c.sideways === 'block' ? ' and stays out when it is sideways.' : c.sideways === 'edges' ? '. When it is sideways, trades only at the edges.' : ' and trades when it is sideways too.'}`,
    // the rule is about levels: a Fib zone always needs the trend
    !levels
      ? null
      : c.gammaCounter === 'extremes'
        ? `Goes against it only after an unusually big move${c.gammaLocations ? ', or at the gamma flip' : ''}.`
        : c.gammaCounter === 'warn'
          ? 'May go against it at any key level.'
          : 'Never goes against it.',
    mtfBiasMode(c) === 'block' ? 'The bigger and smaller candles must agree.' : null,
    c.minVolume > 0 ? `Skips times with less than ${c.minVolume === 1 ? 'the usual' : `${num(c.minVolume)} times the usual`} volume.` : null,
  ].filter(Boolean).join(' ');
}

function location(c: ArStrategyCfg, on: ReturnType<typeof sources>): string {
  if (!on.length) return 'Every location is off, so it takes no trades.';
  const names = (xs: typeof on) => and(xs.map((s) => LOCATION_TAGS[s.id].text));
  const inFib = on.filter((s) => s.inFib), stack = on.filter((s) => s.stack);
  const used = on.filter((s) => turnModesOf(c, s.id).used === 'block'), vwap = on.filter((s) => turnModesOf(c, s.id).vwap === 'block');
  return [
    `Waits for price to reach ${on.length === 1 ? 'this place' : 'one of these places'}.`,
    inFib.length ? `${inFib.length === on.length ? 'Only' : `${names(inFib)} only`} inside the Fib zone.` : null,
    stack.length ? `${stack.length === on.length ? 'Needs' : `${names(stack)} also needs`} a stack of one-sided orders there.` : null,
    used.length ? `${used.length === on.length ? 'Skips' : `At ${names(used)}, skips`} a trade once most of the main trend’s last move is gone.` : null,
    vwap.length ? `${vwap.length === on.length ? 'Buys' : `At ${names(vwap)}, buys`} only above the day’s average price and shorts only below it.` : null,
    c.levelFailure ? 'When a level breaks, it may trade the break.' : null,
  ].filter(Boolean).join(' ');
}

function exit(c: ArStrategyCfg): string {
  const near = c.nearTarget === 'exit' || c.nearTarget === 'both';
  const at = near ? 'At the nearest level' : c.targetR > 0 ? `At ${times(c.targetR)}` : 'At the next level';
  const cushion = c.breakevenExtraR > 0 ? ` plus ${times(c.breakevenExtraR)}` : c.breakevenCosts ? ' plus charges' : '';
  const trail = c.trail === 'candle' ? 'The stop follows each candle.' : c.trail === 'poc15' ? 'The stop follows the busiest price of each 15 minutes.' : null;
  const away = c.afterTargetStopR;
  const stopTo = {
    entry: 'to the entry price',
    costs: 'to where it breaks even after charges',
    middle: 'halfway back to the entry',
    distance: away === 0 ? 'to the entry price' : `to ${times(Math.abs(away))} ${away > 0 ? 'past' : 'short of'} the entry price`,
  }[c.afterTargetStop];
  const line = c.afterTargetTrail === 'ema9' ? '9 EMA' : c.afterTargetTrail === 'ema21' ? '21 EMA' : null;
  const kept = c.afterTarget !== 'exit'
    ? `${at} it ${c.afterTarget === 'add' ? 'takes the same quantity again' : 'keeps the trade'}, moves the stop ${stopTo} and ${line ? `then along the ${line}, until that stop` : 'holds until that stop'} or the closing time.`
    : null;
  const lock = c.runnerLockR > 0 ? `to ${times(c.runnerLockR)}` : 'up to that price';
  return [
    c.breakeven > 0
      ? `${c.breakevenRule === 'prevCandle' ? 'Once a candle breaks the one before' : `At ${c.breakevenUnit === 'R' ? times(c.breakeven) : `${num(c.breakeven)} points`}`}, the stop moves to the entry price${cushion}.`
      : null,
    trail,
    !near && (c.stations === 'all' || c.stations === 'positive')
      ? `When price reaches a level on the way${c.stations === 'positive' ? ' in positive gamma' : ''}, the stop moves to where that candle opened.`
      : null,
    kept ?? (c.runner ? `${at} the stop moves ${lock} and ${c.runnerTrail === 'off' ? 'stays there' : 'follows from there'}.` : `${at} it takes the profit.`),
    !kept && c.runner && !c.gammaPositiveRunner ? 'In positive gamma it takes the profit there instead.' : null,
  ].filter(Boolean).join(' ');
}

/** `ahead` = minutes Indian time is ahead of the clock the settings are on (New York for crypto and gold). */
export function plainRules(c: ArStrategyCfg, ahead = 0): PhoneRule[] {
  const on = sources(c);
  // "his" entries bring their own stop, target and exit
  const own = [fvgMode(c) !== 'off' && c.fvgTrade === 'k41n' ? 'fvg' : null, c.equalHighs === true && c.eqhTrade === 'k41n' ? 'eqh' : null].filter((x) => x != null);
  const only = own.length > 0 && own.length === on.length;
  const ownText = `${and(own.map((id) => LOCATION_TAGS[id as LocationSource].text))} trades are held to the target or the stop.`;
  const enter = c.entry === 'close' ? '' : ' Then it waits for a small pull-back to enter.';
  return [
    { name: 'Environment', text: environment(c, on.some((s) => s.id !== 'fib')) },
    { name: 'Location', text: location(c, on), tags: on.map(({ id }) => ({ text: LOCATION_TAGS[id].text, color: LOCATION_TAGS[id].color })) },
    { name: 'Path', text: `Needs room for at least ${times(only ? 2 : c.minRR)}.` },
    { name: 'Confirmation', text: `The other side must take over in real order flow, within ${c.confirmWithin} candles.${only ? '' : enter}` },
    { name: 'Exit', text: only ? ownText : [exit(c), own.length ? ownText : null].filter(Boolean).join(' ') },
    { name: 'Hours', text: allDay(c) ? `Day and night. Open trades close at ${hhmm(c.flatAt + ahead)}.` : `Enters from ${hhmm(c.windowStart + ahead)} to ${hhmm(c.windowEnd + ahead)} and is out by ${hhmm(c.flatAt + ahead)}.` },
  ];
}

// ---- what changed between two versions

/** Shorter names than the website's, which have a whole column to themselves. */
const SHORT: Partial<Record<keyof ArStrategyCfg, string>> = {
  valueMigration: 'Value migration levels',
  valueWeeks: 'Weekly value read',
  weeklyLevels: 'Weekly value levels',
  weeklyRequireOutside: 'Weekly levels: outside value only',
  weeklyRequireStack: 'Weekly levels: stacked orders',
  allowOverlap: 'Trades that overlap',
  levelFailure: 'Trade a level that breaks',
  gammaPositiveRunner: 'Run on in positive gamma',
  gammaDeadShare: 'Ignore quiet gamma strikes below',
  runnerTrail: 'Stop after the target',
  afterTargetStop: 'New stop at the target',
  afterTargetStopR: 'New stop: distance (times the risk)',
  afterTargetTrail: 'Stop follows after the target',
  fibValue: 'Fib value area',
  rangeAnchor: 'Week range starts at',
  sessionLevels: 'Previous-day levels',
  gammaLocations: 'Gamma levels',
  fibZones: 'Fib zones',
  ibLevels: 'First-hour range',
  valueStack: 'Stacked value areas',
  equalHighs: 'Broken equal highs',
  compositeLevels: '30-day value levels',
  usSessionLevels: 'US session levels',
  oldLevels: 'Older highs and lows',
  fvg: 'Fair value gaps',
  gammaCounter: 'Against the trend',
  targetR: 'Target (times the risk)',
  minRR: 'Room needed (times the risk)',
  requireStack: 'Fib: stacked orders',
  gammaRequireStack: 'Gamma: stacked orders',
  sessionRequireStack: 'Previous-day: stacked orders',
};

const SHARES = new Set<string>(['gammaDeadShare', 'flipShare', 'rangeShare', 'range2Share', 'edgeShare', 'counterRank', 'valueStackSpread', 'compositeMeet', 'gammaBreakeven', ...LOCATION_SOURCES.map((s) => `${s}TrendUsedShare`)]);
const CLOCKS = new Set<string>(['windowStart', 'windowEnd', 'flatAt']);
/** Settings the trader never uses: the location model's stamp, fixed ones, and the continuation test. */
const UNUSED = /^(locVersion|gamma|footprint|continuation|cont[A-Z].*|ibRead)$/;
const WORDS: Partial<Record<keyof ArStrategyCfg, Record<string, string>>> = {
  nearTarget: { exit: 'on', both: 'on, skips trades with too little room' },
  stations: { all: 'on', positive: 'on, only in positive gamma' },
  afterTarget: { exit: 'take the profit', keep: 'keep the trade', add: 'add a second lot' },
  afterTargetStop: { entry: 'at the entry', costs: 'breakeven with charges', middle: 'halfway', distance: 'own distance' },
  afterTargetTrail: { ema9: '9 EMA', ema21: '21 EMA' },
  runnerTrail: { follow: 'as before the target', candle: 'each candle', poc15: '15-minute busiest price' },
  fibValue: { range: 'range to now', leg: 'the leg' },
  rangeAnchor: { swing: 'the swing', window: 'a week back' },
  gammaNearLevel: { skip: 'skip it', refuse: 'no trade' },
  weeklyLevels: { developing: 'on', last: 'last week' },
  valueWeeks: { pair: 'newest two weeks', run: 'run of three weeks' },
  fvg: { first: 'the first', all: 'all' },
  gammaCounter: { block: 'never', extremes: 'after a big move', warn: 'allowed' },
  sideways: { block: 'no trade', edges: 'at the edges', warn: 'allowed' },
  entry: { close: 'at the close', pullback: 'on a pull-back', lvn: 'on a pull-back to thin volume' },
  trail: { candle: 'each candle', poc15: '15-minute busiest price' },
  breakevenRule: { distance: 'at a distance', prevCandle: 'candle breaks the last' },
};

function word(k: keyof ArStrategyCfg, v: unknown): string {
  if (v === true) return 'on';
  if (v == null || v === false || v === 'off') return 'off';
  if (CLOCKS.has(k)) return hhmm(Number(v));
  if (typeof v === 'number') return SHARES.has(k) ? `${num(v * 100)}%` : num(v);
  return WORDS[k]?.[String(v)] ?? String(v);
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** What `b` sets differently from `a`, on and off first (they matter most), in the settings' own order. */
export function plainChanges(a: ArStrategyCfg, b: ArStrategyCfg): PhoneChange[] {
  const rows = (Object.keys(SETTING) as (keyof ArStrategyCfg)[]).flatMap((k) => {
    if (UNUSED.test(k)) return [];
    const [from, to] = [word(k, a[k]), word(k, b[k])];
    if (from === to) return [];
    const flip = ['on', 'off'].includes(from) && ['on', 'off'].includes(to);
    // two long values do not fit beside the name: the new one says enough
    return [{ flip, name: SHORT[k] ?? SETTING[k], text: cap(from.length + to.length > 14 ? to : `${from} to ${to}`) }];
  });
  return rows.sort((x, y) => Number(y.flip) - Number(x.flip)).map(({ name, text }) => ({ name, text }));
}
