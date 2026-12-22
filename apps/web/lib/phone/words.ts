import type { Check, StepKey } from '../tv/ar-strategy.ts';

/**
 * The strategy's checklist in plain words for the phone. The website shows the full text ("price reached PDL 1078.20
 * (previous session) from below …"); here one short line per step. Reads the texts ar-strategy.ts writes: a wording it
 * does not know falls back to a general line, never to a wrong one. Pure.
 */

export interface PlainStep {
  name: string;
  /** done; wait = not yet; no = it stops the trade; skip = not checked. */
  state: 'done' | 'wait' | 'no' | 'skip';
  text: string;
}
export type StepText = Pick<Check, 'state' | 'text'> & Partial<Pick<Check, 'kind' | 'detail'>>;

const NAMES: Record<StepKey, string> = { environment: 'Environment', location: 'Location', path: 'Path', confirmation: 'Confirmation' };
const px = (s: string) => Number(s).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "PDL" / "C1" and what its text says in brackets → what a level is. */
function levelName(code: string, about: string): string {
  if (/call wall/.test(about)) return 'a call wall';
  if (/put wall/.test(about)) return 'a put wall';
  if (/gamma flip/.test(about)) return 'the gamma flip';
  if (/stacked strike/.test(about)) return 'a big option strike';
  const previous: [RegExp, string][] = [
    [/^PDL$/, 'the previous day’s low'],
    [/^PDH$/, 'the previous day’s high'],
    [/^pPOC$/, 'the previous day’s busiest price'],
    [/^pVAL$/, 'the previous day’s value low'],
    [/^pVAH$/, 'the previous day’s value high'],
    [/^pLVN/, 'the previous day’s thin area'],
  ];
  return previous.find(([re]) => re.test(code))?.[1] ?? 'a key level';
}

/** Which way the step's text points: "(long if sellers fail there)", "discount zone (long)", "gamma level long". */
export function sideOf(text: string): 'long' | 'short' | null {
  const m = /\((long|short)\b|: (long|short) if |level (long|short);/.exec(text);
  return ((m?.[1] ?? m?.[2] ?? m?.[3]) as 'long' | 'short' | undefined) ?? null;
}

function environment(c: StepText): string {
  const trend = /\b(\d+)h (?:trending )?(up|down)\b/.exec(c.text);
  if (c.state === 'pass' || c.state === 'warn') {
    if (/against the trend/.test(c.text)) return `Against the ${trend ? `${trend[1]}-hour` : 'main'} trend, allowed here`;
    if (c.kind === 'sideways' || /sideways, (so|a fade)/.test(c.text)) return 'Sideways, trading the edges';
    return trend ? `The ${trend[1]}-hour trend is ${trend[2]}` : 'The market suits a trade';
  }
  if (c.kind === 'data' || c.state === 'wait') return 'Not enough candles yet';
  if (c.kind === 'volume' || /low participation/.test(c.text)) return 'Too little volume';
  if (c.kind === 'choppy' || /choppy/.test(c.text)) return 'The market is choppy';
  if (c.kind === 'trend' || /against the trend|goes against|points (up|down): no trade/.test(c.text)) return 'Against the main trend';
  if (c.kind === 'sideways' || /sideways/.test(c.text)) return 'The market is sideways';
  return 'The market does not suit a trade';
}

function location(c: StepText): string {
  const inZone = /price reached the (discount|premium) zone/.exec(c.text);
  if (inZone) return `Price is in the ${inZone[1] === 'discount' ? 'buy' : 'sell'} zone`;
  if (c.state === 'pass' || c.state === 'warn') {
    const at = /price reached (\S+(?: \d+)?) ([\d.]+) \(([^)]*)\)/.exec(c.text);
    return at ? `Price is at ${levelName(at[1]!, at[3]!)}, ${px(at[2]!)}` : 'Price is at a key level';
  }
  if (c.state === 'fail') return 'That price no longer counts';
  const zone = /^(discount|premium) zone .*?\((?:long|short)\), ([\d.]+) away/.exec(c.text);
  if (zone) return `${zone[1] === 'discount' ? 'Buy' : 'Sell'} zone is ${px(zone[2]!)} away`;
  const level = /^[^:]*? level .*? fail there, ([\d.]+) away/.exec(c.text);
  if (level) return `The next level is ${px(level[1]!)} away`;
  return 'Waiting for a key price';
}

function path(c: StepText): string {
  if (c.state === 'pass') return 'Clear room to the target';
  if (/^(not checked|no Asia-range)/.test(c.text)) return 'Not checked for this market';
  if (c.state === 'warn') return 'Something sits before the target';
  return c.state === 'wait' ? 'No target yet' : 'No room to the target';
}

function confirmation(c: StepText, dir: 'long' | 'short' | null): string {
  if (c.state === 'pass') {
    if (/^in a (long|short)/.test(c.text)) return 'In a trade';
    const order = /order waiting at ([\d.]+)/.exec(c.text);
    if (order) return `Order waiting at ${px(order[1]!)}`;
    const long = dir ? dir === 'long' : /^\S*selling/.test(c.text);
    return long ? 'Sellers failed, buyers took over' : 'Buyers failed, sellers took over';
  }
  if (c.state === 'fail') return /outside the|no time left/.test(c.text) ? 'Too late or too early in the day' : 'It did not come in time';
  if (/^(no zone yet|no live zone|waiting for price)/.test(c.text)) return 'Waiting for price to arrive';
  return dir ? `Waiting for ${dir === 'long' ? 'buyers' : 'sellers'} to take over` : 'Waiting for the turn';
}

export function plainSteps(list: Partial<Record<StepKey, StepText>> | null | undefined, dir: 'long' | 'short' | null = null): PlainStep[] {
  if (!list) return [];
  const side = dir ?? sideOf(list.location?.text ?? '');
  return (Object.keys(NAMES) as StepKey[]).flatMap((k) => {
    const c = list[k];
    if (!c) return [];
    const text = k === 'environment' ? environment(c) : k === 'location' ? location(c) : k === 'path' ? path(c) : confirmation(c, side);
    const state = k === 'path' && /^Not checked/.test(text) ? 'skip' : c.state === 'pass' || c.state === 'warn' ? 'done' : c.state === 'fail' ? 'no' : 'wait';
    return [{ name: NAMES[k], state, text }];
  });
}

/** The prices the strategy watches now, when its text gives them: a level's band, or a zone still ahead. */
export function zoneOf(c: StepText | null | undefined): { lo: number; hi: number; side: 'long' | 'short' | null } | null {
  if (!c || c.state === 'fail') return null;
  const m = /\((?:band|box) ([\d.]+)–([\d.]+)/.exec(c.detail ?? '') ?? /(?:^(?:discount|premium) zone|\((?:band|box)) ([\d.]+)–([\d.]+)/.exec(c.text);
  if (!m) return null;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return Number.isFinite(a) && Number.isFinite(b) && a !== b ? { lo: Math.min(a, b), hi: Math.max(a, b), side: sideOf(c.text) } : null;
}
