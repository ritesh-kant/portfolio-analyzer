import { marketOf } from '../lib/tv/ar-auto.ts';

/**
 * The futures the live service trades (the operator's choice): NIFTY, BANKNIFTY and ten liquid stock futures. The
 * first seven since 2026-11-29; SBIN, AXISBANK, HINDALCO, DIVISLAB and BHARTIARTL added 2026-12-05. Measured over
 * 25 Nov–4 Dec on 5-minute candles: each trades ₹6.4–9.5 Cr per candle (median) and ≥ 2 lots per footprint price
 * row, at least as much as TCS (₹6.2 Cr, 2.1 lots per row). Left out: FINNIFTY and NIFTYNXT50 (about half their
 * 5-minute candles empty) and MIDCPNIFTY (~0.06 lots per row: a ₹0.05 tick on a ~14,400 price gives ~380 rows a
 * candle, so the footprint is too thin to read).
 */
export const LIVE_SYMBOLS = [
  'NIFTY1!.NFO',
  'BANKNIFTY1!.NFO',
  'RELIANCE1!.NFO',
  'HDFCBANK1!.NFO',
  'ICICIBANK1!.NFO',
  'INFY1!.NFO',
  'TCS1!.NFO',
  'SBIN1!.NFO',
  'AXISBANK1!.NFO',
  'HINDALCO1!.NFO',
  'DIVISLAB1!.NFO',
  'BHARTIARTL1!.NFO',
];

/** Their books' names ("NIFTY", "RELIANCE"). */
export const LIVE_MARKETS: string[] = LIVE_SYMBOLS.map(marketOf);
