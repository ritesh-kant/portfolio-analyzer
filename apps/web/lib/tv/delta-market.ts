import { usDst } from './mcx-hours.ts';

/**
 * Bitcoin, Ether and gold perpetual futures on Delta Exchange India (public market data; recorded by
 * apps/signal-engine/scripts/capture_delta_ticks.py). Pure: the browser, the server and the replay threads share it.
 *
 * Delta never closes, but the strategy needs days: a previous session, a session open, a time to be flat. OURS, not
 * from the course: the day is the US futures day he trades (NQ, gold), 18:00 to 17:00 New York, named after the date
 * it ends on. The hour in between is left out of the candles, as on CME: that gap is how the strategy sees a new day.
 */

export const NEW_YORK = 'America/New_York';

export interface DeltaMarket {
  /** Delta's own symbol. */
  symbol: string;
  /** The recorded instrument, and what its tick file is named after. */
  key: string;
  name: string;
  /** Coins (gold: troy ounces) in one contract. */
  contractSize: number;
  tick: number;
  /** Its charges in `INSTRUMENTS` (strategy-tester.ts). */
  costs: 'DELTACRYPTO' | 'DELTAGOLD';
  /** Gold follows COMEX: its weekend trades are too few to read, so those days are recorded but not replayed. */
  weekends: boolean;
}

/** From Delta's product list, 2026-12-27. Gold is XAUT, a token backed by one ounce: it moves with COMEX gold, a little below it. */
export const DELTA_MARKETS: readonly DeltaMarket[] = [
  { symbol: 'BTCUSD', key: 'DELTA|BTCUSD', name: 'Bitcoin', contractSize: 0.001, tick: 0.5, costs: 'DELTACRYPTO', weekends: true },
  { symbol: 'ETHUSD', key: 'DELTA|ETHUSD', name: 'Ether', contractSize: 0.01, tick: 0.05, costs: 'DELTACRYPTO', weekends: true },
  { symbol: 'XAUTUSD', key: 'DELTA|XAUTUSD', name: 'Gold', contractSize: 0.001, tick: 0.01, costs: 'DELTAGOLD', weekends: false },
];

/** Delta counts every dollar as this many rupees, in deposits and in profit. */
export const DELTA_INR = 85;

export const isDeltaKey = (key: string | null | undefined): key is `DELTA|${string}` => !!key && key.startsWith('DELTA|');
export const deltaByKey = (key: string | null | undefined) => DELTA_MARKETS.find((m) => m.key === key);

/** The chart's symbol: "BTCUSD.DELTA". */
export const deltaChartSymbol = (m: Pick<DeltaMarket, 'symbol'>) => `${m.symbol}.DELTA`;
export const isDeltaSymbol = (symbol: string) => /\.DELTA$/i.test(symbol);
export const deltaBySymbol = (symbol: string) => DELTA_MARKETS.find((m) => deltaChartSymbol(m) === symbol.toUpperCase());

const pad = (n: number) => String(n).padStart(2, '0');
/** An afternoon or evening hour in New York on `date`, unix seconds (the clocks change at 02:00, so never in between). */
const newYork = (date: string, hour: number) => Date.parse(`${date}T${pad(hour)}:00:00${usDst(date) ? '-04:00' : '-05:00'}`) / 1000;
const dayBefore = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** The whole trading day as the strategy's hours, minutes of the New York clock: entries at any time, flat at its end. */
export const DELTA_HOURS = { windowStart: 18 * 60, windowEnd: 17 * 60, flatAt: 17 * 60 };
/** Whether these hours are that whole day. */
export const allDay = (c: { windowStart: number; windowEnd: number }) => c.windowStart === DELTA_HOURS.windowStart && c.windowEnd === DELTA_HOURS.windowEnd;

/** The trading day's first second and the end of its last, unix seconds. */
export const deltaWindow = (day: string) => ({ open: newYork(dayBefore(day), 18), close: newYork(day, 17) });

const nyDate = new Intl.DateTimeFormat('en-CA', { timeZone: NEW_YORK, year: 'numeric', month: '2-digit', day: '2-digit' });
/** The trading day a moment belongs to: from 18:00 New York it is the next date's. */
export const deltaDay = (unixS: number) => {
  // a day starts on a full hour, so one look-up per hour is enough (formatting is slow, and a chart asks for every candle)
  const hour = Math.floor(unixS / 3600);
  let day = dayOfHour.get(hour);
  if (day === undefined) {
    if (dayOfHour.size > 100_000) dayOfHour.clear();
    dayOfHour.set(hour, (day = nyDate.format((unixS + 6 * 3600) * 1000)));
  }
  return day;
};
const dayOfHour = new Map<number, string>();

const weekend = (day: string) => [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());
/** Whether `day` is a session of this market (gold: Monday to Friday). */
export const deltaTrades = (m: Pick<DeltaMarket, 'weekends'>, day: string) => m.weekends || !weekend(day);

/** Whether a candle starting then is inside a session: not in the hour between two days, nor on gold's weekend. */
export function deltaInSession(m: Pick<DeltaMarket, 'weekends'>, unixS: number): boolean {
  const day = deltaDay(unixS);
  return deltaTrades(m, day) && unixS < deltaWindow(day).close;
}

/** What one replayed trade is worth: about ₹1 lakh, so the three can be compared and added up. */
export const DELTA_TRADE_INR = 100_000;

/** Coins (ounces) a replayed trade buys at this price: whole contracts worth about `DELTA_TRADE_INR`. */
export const deltaTradeSize = (m: Pick<DeltaMarket, 'contractSize'>, price: number) =>
  Number((Math.max(1, Math.round(DELTA_TRADE_INR / DELTA_INR / price / m.contractSize)) * m.contractSize).toFixed(6));
