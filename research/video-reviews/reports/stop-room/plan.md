# More room behind the stop: plan, fixed before any replay (2027-01-01)

**Why:** on 1 January 2027 the SBIN short of `previous-session-levels` was stopped at 1076.53 (high of the failed push 1076.40 + 0.1 × ATR).
Price went to about 1076.70 and later through the target. The user asked to test more room. He (Thraxx) gives no number for the room
(STOP-1), and no earlier test changed ours.

**What changes:** only `stopBuffer`, the room beyond the failed push in average 5-minute candles (ATR). Today's value 0.1.
Values, all ours: **0.2, 0.3, 0.5**. No other value is tried after seeing a result. No code changes.

**What moves with it:** the target is 2.2 times the distance to the stop, so it moves farther away, and the check for 2R of room to the next
level refuses more trades. One lot risks more money, so results are also given per rupee risked (R), not only in rupees.

**Bases:** the usual base `imb_fixedR_against4h` with the engine's defaults beside it (`--wide`, for more trades), and the six futures presets live on
2027-01-01: previous-session-levels, gamma, fib-his-rules, stacked-value-area, broken-equal-highs, value-migration. Frozen copies are in this folder.

**Days:** every recorded session up to 31 December 2026. 1 January 2027 is left out on purpose: its trade suggested the test.

**How it is read**
- Paired: the same entry (day, future, direction, candle) with 0.1 and with more room. What counts: stopped trades that are rescued, winners
  that no longer reach the farther target, trades refused or added.
- More room is worth following up only if the total after charges, the result in R and the median all improve, in at least two neighbouring values,
  and not through one trade or one day. Otherwise: leave 0.1.
- The presets were tuned on these days with 0.1 and nearly all their trades won. So these days can reject more room, but not prove it, and a
  rejection is weaker than usual because few losers are left to rescue.
