# Yesterday's value area from real ticks: result (2027-01-01)

**Leave `sessionProfile` at `candles`.** `ticks` does not meet the criteria of `plan.md`, and as built it has two faults. Nothing was switched on or changed.

251 recorded sessions, 30 November to 31 December 2026, one lot, rupees after charges, code of commit f4d69ae. In 226 sessions the levels came from ticks.
In 25 they could not (24 without recorded ticks of the same contract in the week before, 1 under 70% covered), so nothing could change there.

## Trades

| Preset | Value area from | Trades / won | Net ₹ | Median ₹ | Added / removed |
|---|---|---|---|---|---|
| **previous-session-levels** (live) | candles | 5 / 5 | 10,359 | 1,738 | |
| | ticks | 5 / 3 | −443 | 148 | 2 / 2 |
| value-migration (live) | candles | 6 / 6 | 11,824 | 1,663 | |
| | ticks | 6 / 4 | 4,561 | 1,545 | 2 / 2 |
| imb_fixedR_against4h (saved, not live) | candles | 34 / 25 | 56,717 | 1,502 | |
| | ticks | 37 / 23 | 43,778 | 913 | 6 / 3 |

Tool's verdict on all three: not enough trades to tell (4, 4 and 9 changed; 30 needed). The presets share trades: 10 different ones changed.
Removed 4 (3 winners, together +5,341). Added 6, all stopped (−9,140).

Changed in `previous-session-levels`:

| | Trade | Level | Net ₹ |
|---|---|---|---|
| removed | ICICIBANK long, 11 Dec 14:35 | pVAH 1678.10 (ticks: 1675.43) | 1,738 |
| removed | TCS long, 18 Dec 09:55 | pPOC 2497.95 (ticks: 2544.94) | 4,909 |
| added | NIFTY long, 9 Dec 14:50 | pVAL 26071.84 (candles: 26113.55) | −1,711 |
| added | BHARTIARTL short, 31 Dec 10:20 | pVAL 1946.84 (candles: 1940.37) | −2,444 |

## Levels (226 sessions)

Distance in half zones (half zone = 0.5 × ATR; above 2 the two zones no longer touch). Median / share above 1 / share above 2:

| Compared | pVAH | pPOC | pVAL |
|---|---|---|---|
| ticks, 200 rows, with candles, 30 rows (the setting) | 0.92 / 48% / 31% | 1.09 / 52% / 36% | 0.94 / 48% / 25% |
| both with 30 rows (only the volume differs) | 0.00 / 21% / 10% | 0.00 / 27% / 15% | 0.46 / 22% / 10% |
| ticks, 200 with 30 rows (only the rows differ) | 0.62 / 35% / 25% | 0.42 / 36% / 28% | 0.63 / 32% / 20% |

Much of the move comes from the finer rows, not from better volume. These comparisons are levels only; no other row count was replayed for trades.

## Two faults of `ticks`

1. **Volume jumps land on one price.** The feed sometimes reports a lot of volume in one update. All of it is booked at the last price. In 17 of 227 sessions one such
   update holds 5% or more of the day, up to 30% (ICICIBANK 23 Dec). TCS 17 Dec: 450,450 in one update (11% of the day) while the trade shown was 4,725. Without that
   one update its levels are 2548.53 / 2499.84 / 2485.30, close to the candles' 2549.93 / 2497.95 / 2485.30, so the removed TCS winner rests on it. The minute's
   candle confirms the volume, not its exact price.
2. **First day of a new contract (trader only).** `ar-trader/main.ts:193-198` loads yesterday's ticks by market, not by contract. Worked out with the trader's functions for
   30 December: 4 of 12 futures (BHARTIARTL, INFY, RELIANCE, TCS) would have got December prices on January candles, squeezed to the bottom of the range and 1.6 to 17.5 half zones
   off. The other 8 fall back to candles. The replay asks for the same contract and falls back, so it does not show this. All live presets use `candles`: no live trade was affected.
   **Fixed 1 January 2027** (`ArStore.priorTicks`): only the same contract's ticks count, otherwise the candles. Checked on the stored sessions: 30 December 12 of 12 futures now have none; 18 and 31 December load exactly the same ticks as before.

## Limits

- The presets were chosen on these days with `candles`. That favours `candles`; the loss of trades is weak evidence against ticks.
- 23 trading days. In `previous-session-levels` only 3 of the 5 trades could change at all (two are on 30 November, without ticks of the day before).
