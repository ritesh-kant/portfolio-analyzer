# Volume check after an expiry: closing the gap

Tested 1 January 2027 in a scratch copy. No project code or setting changed.

**The gap.** Our volume check (ours, not his number) refuses a trade when the last 30 minutes traded less than the preset's
minimum (1x usual for every preset here except fib-his-rules, 0.7x). "Usual" is the median of the same half hour on up to
20 earlier days of the same contract, and it needs at least 5. After an expiry it has fewer, so it only warns and the trade goes ahead.

**The fix tested.** The missing earlier days come from the previous month's contract while it was the main one, without its
last 5 sessions before expiry (volume was moving to the new contract). Fixed in writing before the run. No threshold changed.

**Testable days:** 30 and 31 December and 1 January. The same gap on 30 November and 1 December can't be tested: the
November contract's volumes were not recorded.

## Result, after charges (distinct trades)

| | Now | Gap closed |
|---|---|---|
| Real paper trades, 3 gap days | 9, 3 won, +15,507 | 2, 2 won, +23,206 |
| Replay, six live presets | 7, 4 won, +27,188 | 2, 2 won, +26,104 |
| Replay, imb_fixedR_against4h | 11, 4 won, +13,231 | 2, 2 won, +21,793 |

For the real trades, "gap closed" means: volume at the confirming candle was at least the preset's minimum.

Does the check earn its place when it works? Replay 2 to 29 December:

| | With the check | Check switched off |
|---|---|---|
| Six live presets | 16, 16 won, +45,559 | 26, 17 won, +26,103 |
| imb_fixedR_against4h | 25, 19 won, +33,195 | 40, 23 won, +27,004 |

The 21 distinct trades it refused: 6 won, -23,576. These presets were tuned on many of the same days with the check on, so this flatters it.

## Every replayed trade on the three gap days

| Time | Future | Side | Entry | Volume against usual | Exit | Net, rupees | Gap closed | Presets |
|---|---|---|---|---|---|---|---|---|
| 12-30 10:20 | DIVISLAB | long | 13154 | 5.02x | time | 12,202 | taken | gamma, imb_fixedR_against4h |
| 12-30 10:45 | RELIANCE | short | 1237.2 | 0.59x | target | 1,430 | refused | fib-his-rules |
| 12-30 11:50 | DIVISLAB | long | 13137 | 2.92x | time | 13,902 | taken | stacked-value-area |
| 12-30 12:25 | DIVISLAB | long | 13085 | 3.21x | target | 9,591 | taken | imb_fixedR_against4h |
| 12-30 14:55 | SBIN | short | 1084.3 | 0.48x | target | 2,760 | refused | imb_fixedR_against4h, value-migration |
| 12-31 10:00 | RELIANCE | short | 1226.6 | 0.87x | stop | -2,848 | refused | imb_fixedR_against4h |
| 12-31 10:20 | TCS | short | 2505.7 | 0.52x | stop | -1,996 | refused | imb_fixedR_against4h |
| 12-31 11:05 | HINDALCO | short | 921.2 | 0.87x | target | 2,169 | refused | imb_fixedR_against4h |
| 12-31 14:50 | SBIN | short | 1085.5 | 0.71x | stop | -1,919 | refused | imb_fixedR_against4h |
| 01-01 10:05 | BANKNIFTY | short | 63038.2 | 0.39x | stop | -3,622 | refused | imb_fixedR_against4h |
| 01-01 13:25 | SBIN | short | 1075.6 | 0.73x | stop | -1,350 | refused | imb_fixedR_against4h, previous-session-levels |
| 01-01 14:25 | TCS | short | 2498 | 0.33x | stop | -918 | refused | imb_fixedR_against4h, previous-session-levels |
| 01-01 15:00 | TCS | short | 2507.6 | 0.21x | stop | -837 | refused | gamma, imb_fixedR_against4h |

## Limits
- Three days, and everything kept is one stock on one day (DIVISLAB, 30 December).
- Year-end days were quiet: 15% of half hours on 1 January reached 1x usual, 54% on 30 December.
- Leaving out the last 5 sessions is our choice. Keeping them would let HINDALCO (31 December) through: 1.16x instead of 0.87x.
- Giving the same days to the "choppy" check changed no trade.
