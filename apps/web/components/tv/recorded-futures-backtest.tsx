'use client';

import { Fragment, type ReactNode, type SetStateAction, useMemo, useSyncExternalStore } from 'react';
import type { ArStrategyCfg } from '../../lib/tv/ar-strategy';
import { CounterTag, LocationCounts, LocationTag, OverlapTag, sourceCounts } from './location-tag';
import { LocationFunnel, REFUSALS } from './location-funnel';
import type { TradeFocus } from '../../lib/tv/trade-focus';
import {
  type ConfirmedLocation,
  type DropStage,
  type FunnelRow,
  type RecordedComparison,
  type RecordedInventory,
  type RecordedSession,
  type RecordedTrade,
  recordedDropOff,
  recordedFunnel,
  recordedLocations,
  overlapOf,
  recordedPairs,
  recordedStats,
} from '../../lib/tv/recorded-futures';

const endpoint = '/api/chart/backtest/recorded-futures';
type Settings = Partial<ArStrategyCfg>;
/** What Compare replays besides "This chart": the recorded NSE futures, or the recorded NSE cash stocks. */
export type RecordedKind = 'futures' | 'stocks';
const inventoryUrl = (kind: RecordedKind) => (kind === 'stocks' ? `${endpoint}?kind=stocks` : endpoint);

interface Backtest {
  inventory?: RecordedInventory;
  completed: number;
  comparisons?: RecordedComparison[];
  error?: string;
  settings: string[];
  /** The variant settings this run used, to tell when they have changed since. */
  settingsKey: string;
  /** The last finished run's results, shown (dimmed) while a newer run replays. */
  previous?: RecordedComparison[];
}

/** A run that shows no sign of life for this long is aborted and reported (the slowest normal gap is ~5 s). */
const STALL_MS = 30_000;

/** Days replayed by default. */
export const DEFAULT_DAYS = 60;

/** Today (IST) and `DEFAULT_DAYS` days before it, as YYYY-MM-DD. */
export function defaultRange(now = Date.now()): { from: string; to: string } {
  const ist = (ms: number) => new Date(ms + 19_800_000).toISOString().slice(0, 10);
  return { from: ist(now - DEFAULT_DAYS * 86_400_000), to: ist(now) };
}

/**
 * A session that is still running (or closed under 10 minutes ago, 15:40 IST): its data keeps growing, so the server
 * can never cache it and each run reloads it from Mongo (~40 s per session). Left out unless "Live" is ticked.
 */
export function isLiveDay(day: string, now = Date.now()): boolean {
  const ist = new Date(now + 19_800_000);
  return day === ist.toISOString().slice(0, 10) && ist.getUTCHours() * 60 + ist.getUTCMinutes() < 15 * 60 + 40;
}

/**
 * The recorded-futures run lives in a module-level store, not in React state. The strategy tester is rendered (through a
 * portal) by whichever chart of a multi-chart layout is active, so clicking the other chart unmounts it and mounts a new
 * one: with the state inside the component, that threw the results away and restarted the whole replay (60 days of
 * sessions) on every click. Here the results, the chosen kind, the day range and the expanded rows survive the re-mount;
 * a mounting panel whose settings are unchanged just shows them, and one whose settings differ re-runs as before.
 */
interface StoreState {
  backtest: Backtest | null;
  kind: RecordedKind;
  /** The days to replay (YYYY-MM-DD, inclusive; '' leaves that end open). Default: the last 60 days up to today (IST). */
  range: { from: string; to: string };
  /** The span of everything recorded. */
  bounds: { first: string; last: string } | null;
  live: boolean;
  expanded: string[];
  selected: string | null;
}

let state: StoreState = {
  backtest: null,
  kind: 'futures',
  range: defaultRange(),
  bounds: null,
  live: false,
  expanded: [],
  selected: null,
};
const listeners = new Set<() => void>();
const run: {
  active: AbortController | null;
  last: RecordedComparison[] | undefined;
  inventory: Partial<Record<RecordedKind, RecordedInventory>>;
  idle: ReturnType<typeof setTimeout> | undefined;
} = { active: null, last: undefined, inventory: {}, idle: undefined };

function patch(next: Partial<StoreState>) {
  state = { ...state, ...next };
  listeners.forEach((notify) => notify());
}
const setBacktest = (backtest: Backtest | null) => patch({ backtest });
const setBounds = (bounds: StoreState['bounds']) => patch({ bounds });

function subscribe(notify: () => void) {
  listeners.add(notify);
  clearTimeout(run.idle);
  return () => {
    listeners.delete(notify);
    // A re-mount (the other chart became active) subscribes again within the same tick, and the run goes on. Only when
    // nothing is listening any more (the tester closed, the page left) is the run dropped, as it was when the state
    // lived in the component: the recordings grow, so reopening Compare replays them afresh.
    if (listeners.size === 0) {
      run.idle = setTimeout(() => {
        if (listeners.size === 0) closeBacktest();
      }, 2_000);
    }
  };
}
const getSnapshot = () => state;

function setKind(next: RecordedKind) {
  // the other kind's results are not "the previous run" of this one
  if (next !== state.kind) run.last = undefined;
  patch({ kind: next });
}
const setRange = (range: { from: string; to: string }) => patch({ range });
const setLive = (live: boolean) => patch({ live });
const setExpanded = (next: SetStateAction<string[]>) =>
  patch({ expanded: typeof next === 'function' ? next(state.expanded) : next });
const setSelected = (selected: string | null) => patch({ selected });

function closeBacktest() {
  run.active?.abort();
  run.active = null;
  run.last = undefined;
  setBacktest(null);
}

export async function startBacktest(chart: Settings, variant: Settings, settings: string[], settingsKey: string, refresh = false, fresh = false) {
  run.active?.abort();
  const controller = new AbortController();
  run.active = controller;
  const { signal } = controller;
  const previous = run.last;
  setBacktest({ completed: 0, settings, settingsKey, previous });
  // Stall guard: a request that goes quiet (dev server recompiling, dropped connection) would leave the progress bar
  // frozen for ever. Every sign of life re-arms the timer; STALL_MS of silence aborts the run and shows an error.
  let stalled = false;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  const arm = () => {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => {
      stalled = true;
      controller.abort();
    }, STALL_MS);
  };
  arm();
  try {
    // The list of recorded sessions only changes when a new one is recorded: reuse it for live updates.
    const which = state.kind;
    if (refresh || !run.inventory[which]) run.inventory[which] = await fetch(inventoryUrl(which), { signal }).then(json);
    arm();
    const everything = run.inventory[which]!;
    const days = everything.sessions.map((session) => session.day);
    setBounds(days.length ? { first: days.reduce((a, b) => (a < b ? a : b)), last: days.reduce((a, b) => (a > b ? a : b)) } : null);
    const { from, to } = state.range;
    const sessions = everything.sessions.filter(
      (session) => (!from || session.day >= from) && (!to || session.day <= to) && (state.live || !isLiveDay(session.day)),
    );
    const inventory = { ...everything, sessions };
    if (signal.aborted) return;
    setBacktest({ inventory, completed: 0, settings, settingsKey, previous });
    const order = new Map(sessions.map((session, index) => [`${session.key}:${session.day}`, index]));
    const comparisons: RecordedComparison[] = new Array(sessions.length);
    let completed = 0;
    let shown = 0;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessions, chart, variant, ...(fresh ? { fresh: true } : {}) }),
      signal,
    });
    if (!response.ok || !response.body) throw new Error('Backtest request failed');
    arm();
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      arm();
      buffer += value;
      const lines = buffer.split('\n');
      buffer = lines.pop()!;
      for (const line of lines) {
        if (!line.trim()) continue;
        const item = JSON.parse(line) as RecordedComparison;
        const index = order.get(`${item.session.key}:${item.session.day}`);
        if (index == null || comparisons[index]) continue;
        comparisons[index] = item;
        completed += 1;
      }
      // one re-render per network chunk, not per session
      if (completed !== shown && !signal.aborted) {
        shown = completed;
        setBacktest({ inventory, completed, settings, settingsKey, previous });
      }
    }
    if (signal.aborted) return;
    sessions.forEach((session, index) => {
      comparisons[index] ??= { session, skipped: 'Could not replay this session' };
    });
    run.last = comparisons;
    setBacktest({ inventory, completed: sessions.length, comparisons, settings, settingsKey });
  } catch {
    if (stalled && run.active === controller) {
      setBacktest({
        completed: 0,
        error: `The backtest stopped responding for ${STALL_MS / 1000} seconds. Click "Run again" to retry.`,
        settings,
        settingsKey,
      });
    } else if (!signal.aborted) {
      setBacktest({ completed: 0, error: `Could not open the recorded ${state.kind} backtest.`, settings, settingsKey });
    }
  } finally {
    clearTimeout(watchdog);
  }
}


export function useRecordedFuturesBacktest() {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return {
    backtest: snapshot.backtest,
    start: startBacktest,
    close: closeBacktest,
    expanded: snapshot.expanded,
    setExpanded,
    selected: snapshot.selected,
    setSelected,
    range: snapshot.range,
    setRange,
    live: snapshot.live,
    setLive,
    bounds: snapshot.bounds,
    kind: snapshot.kind,
    setKind,
  };
}

function json(response: Response) {
  if (!response.ok) throw new Error('Backtest request failed');
  return response.json();
}

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const money = (value: number) => (value < 0 ? `−${rupees.format(-value)}` : rupees.format(value));
const signed = (value: number, format: (n: number) => string = String) =>
  value > 0 ? `+${format(value)}` : value < 0 ? `−${format(-value)}` : format(0);
const percent = (value: number) => `${Math.round(100 * value)}%`;
const points = (value: number) => `${Math.round(100 * value)} pts`;
const tone = (value: number) => value > 0 ? 'text-[#26a69a]' : value < 0 ? 'text-[#f23645]' : 'text-[#787b86]';
const clock = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const shortDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });

type Stats = ReturnType<typeof recordedStats>;

/** One headline number: the variant's value large, the chart's beside it, and the change. */
function Card({ name, a, b, format, change, better = 'higher', hint, detail, single, weak }: {
  name: string;
  /** The variant is the chart: no second number to compare with. */
  single?: boolean;
  /** Too few trades for this number to mean anything: shown muted, with these words under it. */
  weak?: string;
  /** Under the number: the variant's trades by location technique. */
  detail?: ReactNode;
  a: number | null;
  b: number | null;
  format: (n: number) => string;
  change?: (n: number) => string;
  better?: 'higher' | 'none';
  hint?: string;
}) {
  const delta = a != null && b != null ? b - a : null;
  return (
    <div className="min-w-[150px] flex-1 rounded border border-[#2a2e39] bg-[#161a25] px-3 py-2" title={hint}>
      <div className="text-[11px] text-[#787b86]">{name}</div>
      <div className="mt-0.5 flex items-baseline gap-2 tabular-nums">
        <span className={`text-[16px] font-semibold ${weak ? 'text-[#787b86]' : 'text-[#d1d4dc]'}`}>{b == null ? '–' : format(b)}</span>
        {delta != null && delta !== 0 && (
          <span className={`text-[12px] ${better === 'higher' ? tone(delta) : 'text-[#b2b5be]'}`}>
            {signed(delta, change ?? format)}
          </span>
        )}
      </div>
      {detail}
      {weak && <div className="text-[11px] text-[#f5a623]">{weak}</div>}
      {!single && <div className="text-[11px] tabular-nums text-[#787b86]">chart {a == null ? '–' : format(a)}</div>}
    </div>
  );
}

/** Under this many trades a win rate or a median is a hint, not a result. */
const SMALL_SAMPLE = 20;

function verdict(a: Stats, b: Stats) {
  const delta = b.net - a.net;
  if (Math.abs(delta) < 1) return { text: 'The variant changed some trades but made the same after costs as the chart settings.', tone: 'neutral' as const };
  const more = delta > 0;
  const sample = a.count + b.count < 60 ? ` Only ${b.count} variant trades, so treat this as a hint, not a result.` : '';
  const top3 = b.count > 3 && b.withoutTop3 < 0 ? ' Without its best 3 trades the variant still loses money.' : '';
  return {
    text: `The variant made ${money(Math.abs(delta))} ${more ? 'more' : 'less'} after costs (${money(a.net)} → ${money(b.net)}).${top3}${sample}`,
    tone: more ? 'good' as const : 'bad' as const,
  };
}

export type RecordedFutures = ReturnType<typeof useRecordedFuturesBacktest>;

/** The chart symbol a recorded session opens on: the front-month future, as the AR trader books it, or the NSE stock. */
const chartSymbol = (session: Pick<RecordedSession, 'market' | 'key'>) =>
  session.key.startsWith('NSE_EQ|') ? `${session.market}.NS` : `${session.market}1!.NFO`;

function focusFor(session: RecordedSession, trade: RecordedTrade, side: 'Chart' | 'Variant'): TradeFocus {
  return {
    symbol: chartSymbol(session),
    t: trade.entry,
    entryTime: trade.entry,
    exitTime: trade.exit,
    entry: trade.entryPrice ?? null,
    exit: trade.exitPrice ?? null,
    dir: trade.side,
    pnl: trade.net,
    stop: trade.stop ?? null,
    target: trade.target ?? null,
    label: `${side} ${trade.side} ${session.market} · ${shortDay(session.day)} ${clock.format(trade.entry * 1000)} · ${trade.outcome} ${money(trade.net)}`,
    strategy: { which: side },
    ...(trade.fvg ? { fvg: trade.fvg } : {}),
  };
}

/** A footprint-confirmed location opened on the chart: a trade as the strategy draws it, else just centred on the candle. */
function locationFocus(location: ConfirmedLocation): TradeFocus {
  const { session, at, dir } = location;
  const when = `${shortDay(session.day)} ${clock.format(at * 1000)}`;
  const traded = location.outcome === 'traded';
  return {
    symbol: chartSymbol(session),
    t: at,
    dir,
    label: `Variant ${dir} ${session.market} · ${when} · ${location.where} · ${traded ? `traded ${money(location.net ?? 0)}` : 'not traded'}`,
    ...(traded ? { entryTime: at, strategy: { which: 'Variant' as const } } : {}),
  };
}

interface TradeLinks {
  onShowTrade?: (focus: TradeFocus) => void;
  selected: string | null;
  onSelect: (id: string) => void;
}

const DROP_HINT: Record<DropStage['key'], string> = {
  reached: '',
  confirmed: 'the footprint never confirmed them (Confirmation settings)',
  market: 'the market read refused them (Market settings: trend, sideways, choppy, volume)',
  path: 'there was no room or reward to a target (Path settings)',
  entry: 'the entry did not happen (stack, trade window, unfilled order or already in a trade)',
};

/** The variant's locations as one funnel through his steps, with the step that drops the most marked. */
function DropOff({ rows, sessions }: { rows: FunnelRow[]; sessions: number }) {
  const funnel = recordedDropOff(rows);
  if (!funnel) return null;
  const { stages, biggest } = funnel;
  const reached = stages[0]!.left;
  const last = stages[stages.length - 1]!;
  return (
    <div className="mt-3 max-w-[720px]">
      <h4 className="text-[12px] font-semibold">From location to trade</h4>
      <ol className="mt-1 flex flex-wrap items-stretch gap-1 tabular-nums" aria-label="Locations left after each step">
        {stages.map((stage, i) => {
          const worst = stage === biggest;
          return (
            <li key={stage.key}
              title={i === 0 ? `Locations price got to in ${sessions} sessions, each counted once a session` : `${stage.dropped} dropped here, by the check that refused them last`}
              className={`min-w-[104px] flex-1 rounded border px-2 py-1.5 ${worst ? 'border-[#f5a623]/60 bg-[#f5a623]/10' : 'border-[#2a2e39] bg-[#161a25]'}`}>
              <div className="text-[11px] text-[#787b86]">{i === stages.length - 1 ? 'Entry → traded' : stage.name}</div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-[15px] font-semibold text-[#d1d4dc]">{stage.left}</span>
                {stage.dropped > 0 && <span className={`text-[11px] ${worst ? 'text-[#f5a623]' : 'text-[#787b86]'}`}>−{stage.dropped}</span>}
              </div>
            </li>
          );
        })}
      </ol>
      <p className="mt-1 text-[11px] text-[#9598a1]">
        {reached === 0 ? `Price reached no location in ${sessions} sessions.` : biggest ? (
          <>Of {reached} locations reached in {sessions} sessions, {last.left} were traded. Biggest drop: {biggest.dropped}, because {DROP_HINT[biggest.key]}.</>
        ) : `All ${reached} locations reached were traded.`}
      </p>
    </div>
  );
}

function Results({ comparisons, open, setOpen, links, matches }: {
  /** The variant has the chart's settings, so there is nothing to compare. */
  matches: boolean;
  comparisons: RecordedComparison[];
  open: string[];
  setOpen: (markets: string[]) => void;
  links: TradeLinks;
}) {
  const covered = comparisons.filter((item): item is Extract<RecordedComparison, { a: unknown }> => 'a' in item);
  const a = recordedStats(covered.flatMap((item) => item.a));
  const b = recordedStats(covered.flatMap((item) => item.b));
  const groups = new Map<string, typeof covered>();
  for (const item of covered) {
    const market = item.session.market;
    if (!groups.has(market)) groups.set(market, []);
    groups.get(market)!.push(item);
  }
  const rows = [...groups].map(([market, items]) => {
    const a = recordedStats(items.flatMap((item) => item.a));
    const b = recordedStats(items.flatMap((item) => item.b));
    const trades = items.flatMap((item) => recordedPairs(item.a, item.b).map((pair) => ({
      ...pair, day: item.session.day, contract: item.session.key, session: item.session, overlap: overlapOf(pair.variant, item.b),
    }))).sort((x, y) => x.trade.entry - y.trade.entry);
    const changes = trades.filter((pair) => !pair.same);
    const drop = recordedDropOff(recordedFunnel(items));
    const reached = drop?.stages[0]!.left ?? 0;
    const confirmed = drop?.stages[1]!.left ?? 0;
    const blocker = !drop ? '' : !reached ? 'price reached no location'
      : !confirmed ? `${reached} reached, none confirmed by the footprint`
      : `${reached} reached, ${confirmed} confirmed${drop.top ? `, mostly stopped by ${REFUSALS[drop.top]}` : ''}`;
    return { market, sessions: items.length, a, b, changes, trades, blocker };
  }).sort((x, y) => Math.abs(y.b.net - y.a.net) - Math.abs(x.b.net - x.a.net) || x.market.localeCompare(y.market));
  if (!covered.length) return <p className="py-2">No recorded sessions could be replayed.</p>;
  const changed = rows.filter((row) => row.changes.length > 0 || row.b.net !== row.a.net);
  const same = rows.filter((row) => !changed.includes(row));
  // nothing differs: one set of numbers, not two identical columns
  const single = changed.length === 0;
  const sum = (list: typeof rows, side: 'a' | 'b', field: 'count' | 'net') => list.reduce((t, row) => t + row[side][field], 0);
  // Every replayed symbol is in the table, so the total visibly adds up: changed ones first, then the unchanged
  // ones that traded (muted), then one line naming those that never traded.
  const unchangedTraded = same.filter((row) => row.a.count || row.b.count);
  const neverTraded = same.filter((row) => !row.a.count && !row.b.count);
  const expandable = [...changed, ...unchangedTraded].filter((row) => row.trades.length > 0).map((row) => row.market);
  const allOpen = expandable.length > 0 && expandable.every((market) => open.includes(market));
  const total = {
    ta: sum(rows, 'a', 'count'), tb: sum(rows, 'b', 'count'), na: sum(rows, 'a', 'net'), nb: sum(rows, 'b', 'net'),
  };
  type TradeRow = (typeof rows)[number]['trades'][number];
  const tradeRow = ({ trade, day, contract, session, chart, variant, net, same, overlap }: TradeRow, at: number) => {
  const id = `${contract}:${trade.entry}:${trade.side}`;
  const show = (which: 'Chart' | 'Variant') => {
    const picked = which === 'Variant' ? variant : chart;
    if (!picked || !links.onShowTrade) return;
    links.onSelect(`${id}:${which}`);
    links.onShowTrade(focusFor(session, picked, which));
  };
  const cellButton = (which: 'Chart' | 'Variant', picked: RecordedTrade | undefined) => picked ? (
    <button
      type="button"
      onClick={() => show(which)}
      disabled={!links.onShowTrade}
      title={`Show the ${which.toLowerCase()}'s trade on the chart`}
      className={`rounded px-1 hover:bg-[#2a2e39] hover:text-white ${links.selected === `${id}:${which}` ? 'bg-[#2962ff]/25 text-white' : ''}`}
    >
      <span className={single ? tone(picked.net) : ''}>{money(picked.net)}</span> <span className="text-[#9598a1]">{picked.outcome}</span>
    </button>
  ) : <span className="px-1 text-[#9598a1]">no trade</span>;
  const rowSelected = links.selected?.startsWith(`${id}:`);
  return (
    <tr
      key={`${id}:${at}`}
      className={`text-[12px] ${same ? 'text-[#b2b5be]' : 'text-[#d1d4dc]'} ${rowSelected ? 'bg-[#1c2333]' : 'bg-[#161a25]'}`}
      title={same ? 'The variant took this trade exactly as the chart settings did' : undefined}
    >
      <td className="py-1 pl-6 pr-2 text-left">
        <button
          type="button"
          onClick={() => show(variant && !same ? 'Variant' : 'Chart')}
          disabled={!links.onShowTrade}
          title="Show this trade on the chart"
          className={`rounded px-1 py-0.5 text-left text-[#7ea4ff] hover:bg-[#2a2e39] hover:underline disabled:text-[#b2b5be] disabled:no-underline`}
        >
          {shortDay(day)} {clock.format(trade.entry * 1000)} · {trade.side}
        </button>
        <span className="ml-1.5 whitespace-nowrap"><LocationTag source={(variant ?? chart)?.source} location={(variant ?? chart)?.location} /><CounterTag against={(variant ?? chart)?.against} />
          {overlap && <span className="ml-1"><OverlapTag kind={overlap} /></span>}
        </span>
      </td>
      <td />
      <td className="px-1 py-1 text-right">{cellButton('Chart', chart)}</td>
      {!single && <td className="px-1 py-1 text-right">{cellButton('Variant', variant)}</td>}
      {!single && <td className={`px-2 py-1 text-right ${same ? '' : tone(net)}`}>{same ? 'Same' : signed(net, money)}</td>}
    </tr>
  );
};
  const summary = verdict(a, b);
  const small = b.count < SMALL_SAMPLE;
  const funnelRows = recordedFunnel(covered);
  // trades held at the same time as another of the variant's trades (only with "Allow overlapping / duplicate trades"), and setups dropped for that reason (off)
  const overlapping = covered.reduce((sum, item) => sum + item.b.filter((t, i) => item.b.some((o, j) => j !== i && t.entry < (o.exit ?? Infinity) && o.entry < (t.exit ?? Infinity))).length, 0);
  const sameCandle = covered.reduce((sum, item) => sum + item.b.filter((t, i) => item.b.some((o, j) => j < i && o.entry === t.entry && o.side === t.side)).length, 0);
  const dropped = funnelRows.reduce((sum, row) => sum + (row.refused.busy ?? 0), 0);
  const days = covered.map((item) => item.session.day).sort();
  return (
    <>
      <p className="text-[#787b86]">
        {groups.size} symbols · {covered.length} sessions · {shortDay(days[0]!)} – {shortDay(days[days.length - 1]!)}
        {covered.some((item) => item.inProgress) && (
          <span className="ml-2 rounded border border-[#f5a623]/40 px-1.5 py-px text-[11px] text-[#f5a623]"
            title="Today's session is still running: it is replayed as of now and a trade that is still open is not counted until it closes. Run again to refresh it.">
            today in progress
          </span>
        )}
      </p>
      {single ? !matches && (
        <p className="mt-2 rounded border-l-2 border-[#363a45] bg-[#161a25] px-3 py-2">
          The variant&apos;s settings changed no trade: it took the same {b.count} as the chart settings.
        </p>
      ) : (
        <p className={`mt-2 rounded border-l-2 bg-[#161a25] px-3 py-2 ${
          summary.tone === 'good' ? 'border-[#26a69a]' : summary.tone === 'bad' ? 'border-[#f23645]' : 'border-[#363a45]'
        }`}>{summary.text}</p>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        <Card name="Net after costs" a={a.net} b={b.net} format={money} single={single}
          hint="What the trades made before charges and slippage, what those took, and what is left"
          detail={b.gross != null && b.costs != null && b.count > 0 && (
            <div className="text-[11px] tabular-nums text-[#9598a1]">gross {money(b.gross)} − costs {money(b.costs)}</div>
          )} />
        <Card name="Trades" a={a.count} b={b.count} format={String} better="none" single={single}
          weak={small ? `under ${SMALL_SAMPLE}: too few to judge` : undefined}
          detail={(
            <>
              <LocationCounts counts={sourceCounts(covered.flatMap((item) => item.b))} />
              {(overlapping > 0 || dropped > 0) && (
                <div className="mt-1 flex flex-wrap gap-1">
                  {overlapping > 0 && <OverlapTag kind="overlap" count={overlapping} title="Trades that were open at the same time as another of these trades. Each location's setup counts as its own trade, so net and trade count include them all." />}
                  {sameCandle > 0 && <OverlapTag kind="duplicate" count={sameCandle} title="Trades that entered the same candle on the same side as another: the same trade found by two locations, counted once for each." />}
                  {dropped > 0 && <OverlapTag kind="dropped" count={dropped} />}
                </div>
              )}
            </>
          )}
          hint="The variant's trades, by the technique that found each location (Fib zone, gamma level, previous-session level)" />
        <Card name="Median / trade" a={a.count ? a.median : null} b={b.count ? b.median : null} format={money} single={single}
          weak={small && b.count ? `of ${b.count} trades` : undefined}
          hint="The typical trade: half made more, half made less" />
        <Card name="Win rate" a={a.count ? a.winRate : null} b={b.count ? b.winRate : null} format={percent} change={points} single={single}
          weak={small && b.count ? `${Math.round(b.winRate * b.count)} of ${b.count} trades` : undefined} />
        {(a.count > 3 || b.count > 3) && (
          <Card name="Net without best 3" a={a.count > 3 ? a.withoutTop3 : null} b={b.count > 3 ? b.withoutTop3 : null} single={single}
            format={money} hint="Net after removing the 3 most profitable trades: does the result depend on a few lucky ones?" />
        )}
      </div>

      <DropOff rows={funnelRows} sessions={covered.length} />

      <LocationFunnel
        rows={funnelRows}
        locations={recordedLocations(covered)}
        when={(location) => `${shortDay(location.session.day)} ${clock.format(location.at * 1000)}`}
        onOpen={(location) => links.onShowTrade?.(locationFocus(location))}
      />

      <div className="mb-1 mt-4 flex max-w-[720px] items-center justify-between">
        <h4 className="text-[12px] font-semibold">By symbol</h4>
        {expandable.length > 1 && (
          <button
            type="button"
            onClick={() => setOpen(allOpen ? [] : expandable)}
            className="rounded border border-[#363a45] px-2 py-0.5 text-[12px] text-[#b2b5be] hover:bg-[#2a2e39] hover:text-[#d1d4dc]"
          >
            {allOpen ? 'Collapse all' : 'Expand all'}
          </button>
        )}
      </div>
      {(
        <table className="w-full max-w-[720px] tabular-nums">
          <thead><tr className="text-[12px] text-[#9598a1]">
            <th scope="col" className="px-2 py-1 text-left font-normal">Symbol</th>
            <th scope="col" className="px-2 py-1 text-right font-normal">Trades</th>
            <th scope="col" className="px-2 py-1 text-right font-normal">{single ? 'Net after costs' : 'Chart'}</th>
            {!single && <th scope="col" className="px-2 py-1 text-right font-normal">Variant</th>}
            {!single && <th scope="col" className="px-2 py-1 text-right font-normal">Change</th>}
          </tr></thead>
          <tbody>
            {changed.map(({ market, sessions, a, b, changes, trades }) => {
              const delta = b.net - a.net;
              const expanded = open.includes(market);
              return <Fragment key={market}>
                <tr className="border-t border-[#2a2e39] hover:bg-[#1e222d]">
                  <th scope="row" className="px-2 py-1.5 text-left font-normal">
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() => setOpen(expanded ? open.filter((m) => m !== market) : [...open, market])}
                      className="flex items-center gap-1.5 text-left disabled:cursor-default"
                      title={`${sessions} sessions`}
                    >
                      <span className={`inline-block w-3 text-[#9598a1] transition-transform ${expanded ? 'rotate-90' : ''}`}>
                        ›
                      </span>
                      {market}
                      {changes.length > 0 && <span className="text-[12px] text-[#9598a1]">{changes.length} changed</span>}
                    </button>
                  </th>
                  <td className="px-2 py-1.5 text-right text-[#b2b5be]">{a.count === b.count ? a.count : `${a.count} → ${b.count}`}</td>
                  <td className={`px-2 py-1.5 text-right ${single ? tone(a.net) : 'text-[#b2b5be]'}`}>{money(a.net)}</td>
                  <td className="px-2 py-1.5 text-right">{money(b.net)}</td>
                  <td className={`px-2 py-1.5 text-right ${tone(delta)}`}>{delta ? signed(delta, money) : 'Same'}</td>
                </tr>
                {expanded && trades.map(tradeRow)}
              </Fragment>;
            })}
            {unchangedTraded.length > 0 && !single && (
              <tr className="border-t border-[#2a2e39]">
                <td colSpan={5} className="px-2 pb-1 pt-3 text-[12px] text-[#9598a1]">Unchanged by the variant</td>
              </tr>
            )}
            {unchangedTraded.map(({ market, sessions, a, trades }) => {
              const expanded = open.includes(market);
              return <Fragment key={market}>
                <tr className={`hover:bg-[#1e222d] ${single ? 'border-t border-[#2a2e39]' : 'text-[#b2b5be]'}`}>
                  <th scope="row" className="px-2 py-1 text-left font-normal">
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() => setOpen(expanded ? open.filter((m) => m !== market) : [...open, market])}
                      className="flex items-center gap-1.5 text-left"
                      title={`${sessions} sessions`}
                    >
                      <span className={`inline-block w-3 transition-transform ${expanded ? 'rotate-90' : ''}`}>›</span>
                      {market}
                    </button>
                  </th>
                  <td className="px-2 py-1 text-right">{a.count}</td>
                  <td className={`px-2 py-1 text-right ${single ? tone(a.net) : ''}`}>{money(a.net)}</td>
                  {!single && <td className="px-2 py-1 text-right">{money(a.net)}</td>}
                  {!single && <td className="px-2 py-1 text-right">Same</td>}
                </tr>
                {expanded && trades.map(tradeRow)}
              </Fragment>;
            })}
            {neverTraded.length > 0 && (
              <tr className="border-t border-[#2a2e39]">
                <td colSpan={5} className="px-2 pb-1 pt-3 text-[12px] text-[#9598a1]">{single ? 'No trades, and why' : 'No trades either way, and why'}</td>
              </tr>
            )}
            {neverTraded.some((row) => row.blocker) ? neverTraded.map((row) => (
              <tr key={row.market} className="text-[12px] text-[#9598a1]" title={`${row.sessions} sessions`}>
                <th scope="row" className="py-0.5 pl-7 pr-2 text-left font-normal text-[#b2b5be]">{row.market}</th>
                <td colSpan={4} className="px-2 py-0.5 text-left">{row.blocker}</td>
              </tr>
            )) : neverTraded.length > 0 && (
              <tr className="text-[12px] text-[#9598a1]">
                <td colSpan={5} className="py-1 pl-7 pr-2">{neverTraded.map((row) => row.market).join(', ')}</td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-[#363a45] font-semibold">
              <th scope="row" className="py-1.5 pl-7 pr-2 text-left font-[inherit]">Total · {rows.length} symbols</th>
              <td className="px-2 py-1.5 text-right">{total.ta === total.tb ? total.ta : `${total.ta} → ${total.tb}`}</td>
              <td className={`px-2 py-1.5 text-right ${single ? tone(total.na) : ''}`}>{money(total.na)}</td>
              {!single && <td className="px-2 py-1.5 text-right">{money(total.nb)}</td>}
              {!single && (
                <td className={`px-2 py-1.5 text-right ${tone(total.nb - total.na)}`}>
                  {total.nb !== total.na ? signed(total.nb - total.na, money) : 'Same'}
                </td>
              )}
            </tr>
          </tfoot>
        </table>
      )}
    </>
  );
}

export function RecordedFuturesBacktest({ recorded, onShowTrade }: {
  recorded: RecordedFutures;
  onShowTrade?: (focus: TradeFocus) => void;
}) {
  const backtest = recorded.backtest!;
  const links: TradeLinks = { onShowTrade, selected: recorded.selected, onSelect: recorded.setSelected };
  const resultsProps = { open: recorded.expanded, setOpen: recorded.setExpanded, links, matches: backtest.settings.length === 0 };
  const { inventory, completed, comparisons, error } = backtest;
  const skipped = useMemo(() => comparisons?.filter((item) => 'skipped' in item) ?? [], [comparisons]);
  const total = inventory?.sessions.length ?? 0;
  const stocks = recorded.kind === 'stocks';
  return (
    <section aria-label={stocks ? 'Recorded NSE stocks backtest' : 'Recorded NSE futures backtest'} className="text-[12px] text-[#d1d4dc]">
      {error ? <p role="alert" className="py-2 text-[#f23645]">{error}</p> : comparisons ? (
        <Results comparisons={comparisons} {...resultsProps} />
      ) : backtest.previous ? (
        <div className="relative">
          <div role="status" className="absolute right-0 top-0 z-10 flex items-center gap-2 rounded bg-[#1e222d] px-2 py-1 text-[11px] text-[#b2b5be]">
            Updating… {completed} of {total || '–'}
            <span className="h-1 w-20 overflow-hidden rounded bg-[#2a2e39]">
              <span className="block h-full bg-[#2962ff] transition-all" style={{ width: total ? `${(100 * completed) / total}%` : '0%' }} />
            </span>
          </div>
          <div className="pointer-events-none opacity-50 transition-opacity"><Results comparisons={backtest.previous} {...resultsProps} /></div>
        </div>
      ) : (
        <div role="status" className="py-2 text-[#b2b5be]">
          {inventory ? `Replaying recorded sessions… ${completed} of ${total}` : 'Finding recorded sessions…'}
          <div className="mt-1.5 h-1 max-w-[320px] overflow-hidden rounded bg-[#2a2e39]">
            <div className="h-full bg-[#2962ff] transition-all" style={{ width: total ? `${(100 * completed) / total}%` : '0%' }} />
          </div>
        </div>
      )}
      <details className="mt-3 text-[11px] text-[#787b86]">
        <summary className="cursor-pointer hover:text-[#b2b5be]">How this is measured</summary>
        {stocks ? (
          <p className="mt-1">
            Exploratory. NSE cash stock sessions the AR trader recorded (kept in S3, and the Mac recorder&apos;s files where
            it recorded a stock), replayed on 5-minute candles with recorded tick confirmations. Each trade is sized at the
            stock future&apos;s lot, so a result here and the same trade in Recorded futures move the same shares; NSE intraday
            equity costs (₹20 per order, STT 0.025% on the sell, exchange, SEBI, stamp and GST), one tick of slippage each side.
          </p>
        ) : (
          <p className="mt-1">
            Exploratory. Completed NSE futures sessions from the recorder and the AR trader, replayed on 5-minute candles with
            recorded tick confirmations, one lot per trade, after costs.
          </p>
        )}
        {(skipped.length > 0 || !!inventory?.unidentified) && (
          <>
            <p className="mt-1">Excluded recordings: {skipped.length + (inventory?.unidentified ?? 0)}</p>
            {inventory?.unidentified ? <p>{inventory.unidentified} recorder files have no matching {stocks ? 'NSE stock' : 'futures contract'} metadata.</p> : null}
            <ul className="pl-2">
              {skipped.map(({ session, skipped }) => <li key={`${session.key}:${session.day}`}>{session.market} · {session.day} · {skipped}</li>)}
            </ul>
          </>
        )}
        {inventory?.traderUnavailable && <p className="mt-1">{stocks ? 'The S3 archive of stock ticks was unavailable.' : 'AR trader recordings were unavailable.'}</p>}
        {inventory?.recorderUnavailable && <p className="mt-1">Local recorder files were unavailable.</p>}
      </details>
    </section>
  );
}

/** Which recorded days to replay: two dates in the Compare toolbar (not a strategy setting, so not in the variant). */
export function SessionRange({ recorded, bounds: own }: { recorded: RecordedFutures; bounds?: { first: string; last: string } | null }) {
  const { range, setRange } = recorded;
  const bounds = own ?? recorded.bounds;
  const today = defaultRange().to;
  const input = 'w-[116px] rounded border border-[#2a2e39] bg-[#1e222d] px-1.5 py-0.5 text-[12px] text-[#d1d4dc] outline-none [color-scheme:dark] focus:border-[#2962ff]';
  return (
    <div className="flex items-center gap-1.5 text-[12px] text-[#787b86]"
      title={`Only days the tick recorder or the AR trader captured can be replayed. Starts as the last ${DEFAULT_DAYS} days up to today; All replays every recorded day.`}>
      <span>Days</span>
      <input type="date" aria-label="From date" value={range.from || bounds?.first || ''} max={range.to || today}
        onChange={(e) => setRange({ ...range, from: e.target.value })} className={input} />
      <span>→</span>
      <input type="date" aria-label="To date" value={range.to || bounds?.last || ''} min={range.from || undefined} max={today}
        onChange={(e) => setRange({ ...range, to: e.target.value })} className={input} />
      {(range.from || range.to) && (
        <button type="button" onClick={() => setRange({ from: '', to: '' })} className="text-[#7ea4ff] hover:underline">All</button>
      )}
      {!range.from && !range.to && (
        <button type="button" onClick={() => setRange(defaultRange())} className="text-[#7ea4ff] hover:underline">Last {DEFAULT_DAYS} days</button>
      )}
      <label className="flex items-center gap-1 pl-1" title="Today's session is still running, so it cannot be cached and adds about 40 s per session to every run. Off: only settled sessions are replayed.">
        <input type="checkbox" checked={recorded.live} onChange={(e) => recorded.setLive(e.target.checked)} className="accent-[#2962ff]" />
        <span>Live</span>
      </label>
    </div>
  );
}
