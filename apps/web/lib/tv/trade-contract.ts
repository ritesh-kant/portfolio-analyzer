/**
 * Which contract a past trade is drawn on. A futures chart is normally opened as the front month (`TCS1!.NFO`), which
 * is whatever contract is current *today*: after the monthly expiry it draws another contract's candles, ₹10–15 away
 * for TCS, so an old trade's fill seems never to have been reached (2026-12-30). A trade on an expired contract opens
 * on that contract instead (`TCS26DECFUT.NFO`), whose candles are the recorded ones (recorded-contracts.server.ts).
 */
export interface TradeContract {
  /** Chart symbol of the contract, e.g. TCS26DECFUT.NFO. */
  symbol: string;
  /** Expiry day, YYYY-MM-DD (IST). */
  expiry: string;
}

/** A dated NSE future, "TCS26DECFUT.NFO" (not the front month, "TCS1!.NFO"). */
export const isDatedFuture = (symbol: string) => /^[A-Z0-9&-]+\d{2}[A-Z]{3}FUT\.NFO$/i.test(symbol);

/** Expired from the day after the expiry day (IST), when the exchange's contract list drops it too. */
export const contractExpired = (expiry: string, nowMs = Date.now()) =>
  /^\d{4}-\d{2}-\d{2}$/.test(expiry) && expiry < new Date(nowMs + 19_800_000).toISOString().slice(0, 10);

/** The symbol to open a trade on: `front` while its contract is still trading (or not known), else the contract itself. */
export const tradeChartSymbol = (front: string, contract?: TradeContract | null, nowMs = Date.now()) =>
  contract && isDatedFuture(contract.symbol) && contractExpired(contract.expiry, nowMs) ? contract.symbol : front;
