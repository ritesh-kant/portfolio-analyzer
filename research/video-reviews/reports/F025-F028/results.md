# F-025 to F-028: before and after on nine presets (2026-12-24)

**Read with the table:** the presets were tuned on these same days and nearly all their trades won, so any rule that refuses trades must look worse here. The nine presets share trades (45, only 28 different). Points 1 to 4 of the independent check below change how several rows read.


Every run of plan.md, 191 recorded sessions (18 trading days, 30 November to 23 December 2026), rupees after charges. Old settings unchanged: identical in 191 of 191 sessions in every run, on each preset and on the defaults. The code and definitions are in build-notes.md and plan.md; each added and removed trade is in trades.tsv.

| Preset | Switch | Before: trades / won / net ₹ | After: trades / won / net ₹ | Median ₹ after | Without best trade ₹ after | Added / removed | Tool's verdict |
|---|---|---|---|---|---|---|---|
| imb_fixedR_against4h | rangeLeaves | 20 / 17 / 32349 | 13 / 7 / 8610 | 848 | 3065 | 8 / 15 | not enough trades to tell (23 changed; needs 30) |
| imb_fixedR_against4h | rangePast | 20 / 17 / 32349 | 10 / 5 / 1060 | 370 | -4283 | 7 / 17 | not enough trades to tell (24 changed; needs 30) |
| imb_fixedR_against4h | rangeEffort | 20 / 17 / 32349 | 4 / 3 / 2597 | 1692 | -384 | 0 / 16 | not enough trades to tell (16 changed; needs 30) |
| imb_fixedR_against4h | rangeWick | 20 / 17 / 32349 | 26 / 17 / 20434 | 880 | 14893 | 11 / 5 | not enough trades to tell (16 changed; needs 30) |
| imb_fixedR_against4h | rangeLastPush | 20 / 17 / 32349 | 22 / 17 / 28891 | 1366 | 23982 | 3 / 1 | not enough trades to tell (4 changed; needs 30) |
| imb_fixedR_against4h | all | 20 / 17 / 32349 | 7 / 3 / 765 | -412 | -3253 | 5 / 18 | not enough trades to tell (23 changed; needs 30) |
| fib-his-rules | rangeLeaves | 2 / 2 / 11830 | 1 / 1 / 4988 | 4988 | 0 | 0 / 1 | not enough trades to tell (1 changed; needs 30) |
| fib-his-rules | rangePast | 2 / 2 / 11830 | 2 / 2 / 11830 | 5915 | 4988 | 0 / 0 | no trade changed |
| fib-his-rules | rangeEffort | 2 / 2 / 11830 | 1 / 1 / 6842 | 6842 | 0 | 0 / 1 | not enough trades to tell (1 changed; needs 30) |
| fib-his-rules | rangeWick | 2 / 2 / 11830 | 2 / 2 / 11830 | 5915 | 4988 | 0 / 0 | no trade changed |
| fib-his-rules | rangeLastPush | 2 / 2 / 11830 | 2 / 2 / 10872 | 5436 | 4030 | 1 / 1 | not enough trades to tell (2 changed; needs 30) |
| fib-his-rules | all | 2 / 2 / 11830 | 0 / 0 / 0 | 0 | 0 | 0 / 2 | not enough trades to tell (2 changed; needs 30) |
| value-migration | rangeLeaves | 2 / 2 / 4157 | 1 / 1 / 1462 | 1462 | 0 | 0 / 1 | not enough trades to tell (1 changed; needs 30) |
| value-migration | rangePast | 2 / 2 / 4157 | 0 / 0 / 0 | 0 | 0 | 0 / 2 | not enough trades to tell (2 changed; needs 30) |
| value-migration | rangeEffort | 2 / 2 / 4157 | 0 / 0 / 0 | 0 | 0 | 0 / 2 | not enough trades to tell (2 changed; needs 30) |
| value-migration | rangeWick | 2 / 2 / 4157 | 3 / 2 / -1123 | 322 | -3818 | 2 / 1 | not enough trades to tell (3 changed; needs 30) |
| value-migration | rangeLastPush | 2 / 2 / 4157 | 4 / 3 / -839 | 931 | -3534 | 3 / 1 | not enough trades to tell (4 changed; needs 30) |
| value-migration | all | 2 / 2 / 4157 | 1 / 0 / -4139 | -4139 | 0 | 1 / 2 | not enough trades to tell (3 changed; needs 30) |
| stacked-value-area | rangeLeaves | 0 / 0 / 0 | 0 / 0 / 0 | 0 | 0 | 0 / 0 | no trade changed |
| stacked-value-area | rangePast | 0 / 0 / 0 | 0 / 0 / 0 | 0 | 0 | 0 / 0 | no trade changed |
| stacked-value-area | rangeEffort | 0 / 0 / 0 | 0 / 0 / 0 | 0 | 0 | 0 / 0 | no trade changed |
| stacked-value-area | rangeWick | 0 / 0 / 0 | 1 / 0 / -2972 | -2972 | 0 | 1 / 0 | not enough trades to tell (1 changed; needs 30) |
| stacked-value-area | rangeLastPush | 0 / 0 / 0 | 0 / 0 / 0 | 0 | 0 | 0 / 0 | no trade changed |
| stacked-value-area | all | 0 / 0 / 0 | 0 / 0 / 0 | 0 | 0 | 0 / 0 | no trade changed |
| weekly-value-area | rangeLeaves | 1 / 1 / 3535 | 1 / 1 / 2467 | 2467 | 0 | 1 / 1 | not enough trades to tell (2 changed; needs 30) |
| weekly-value-area | rangePast | 1 / 1 / 3535 | 2 / 2 / 6002 | 3001 | 2467 | 1 / 0 | not enough trades to tell (1 changed; needs 30) |
| weekly-value-area | rangeEffort | 1 / 1 / 3535 | 0 / 0 / 0 | 0 | 0 | 0 / 1 | not enough trades to tell (1 changed; needs 30) |
| weekly-value-area | rangeWick | 1 / 1 / 3535 | 1 / 1 / 3535 | 3535 | 0 | 0 / 0 | no trade changed |
| weekly-value-area | rangeLastPush | 1 / 1 / 3535 | 0 / 0 / 0 | 0 | 0 | 0 / 1 | not enough trades to tell (1 changed; needs 30) |
| weekly-value-area | all | 1 / 1 / 3535 | 0 / 0 / 0 | 0 | 0 | 0 / 1 | not enough trades to tell (1 changed; needs 30) |
| broken-equal-highs | rangeLeaves | 3 / 3 / 7434 | 3 / 3 / 7434 | 3013 | 3721 | 0 / 0 | no trade changed |
| broken-equal-highs | rangePast | 3 / 3 / 7434 | 1 / 1 / 3713 | 3713 | 0 | 0 / 2 | not enough trades to tell (2 changed; needs 30) |
| broken-equal-highs | rangeEffort | 3 / 3 / 7434 | 3 / 3 / 7434 | 3013 | 3721 | 0 / 0 | no trade changed |
| broken-equal-highs | rangeWick | 3 / 3 / 7434 | 3 / 3 / 7434 | 3013 | 3721 | 0 / 0 | no trade changed |
| broken-equal-highs | rangeLastPush | 3 / 3 / 7434 | 3 / 3 / 7434 | 3013 | 3721 | 0 / 0 | no trade changed |
| broken-equal-highs | all | 3 / 3 / 7434 | 3 / 3 / 7434 | 3013 | 3721 | 0 / 0 | no trade changed |
| 30-day-composite | rangeLeaves | 6 / 3 / 2788 | 1 / 1 / 5080 | 5080 | 0 | 0 / 5 | not enough trades to tell (5 changed; needs 30) |
| 30-day-composite | rangePast | 6 / 3 / 2788 | 0 / 0 / 0 | 0 | 0 | 0 / 6 | not enough trades to tell (6 changed; needs 30) |
| 30-day-composite | rangeEffort | 6 / 3 / 2788 | 0 / 0 / 0 | 0 | 0 | 0 / 6 | not enough trades to tell (6 changed; needs 30) |
| 30-day-composite | rangeWick | 6 / 3 / 2788 | 10 / 4 / 912 | -1015 | -4168 | 6 / 2 | not enough trades to tell (8 changed; needs 30) |
| 30-day-composite | rangeLastPush | 6 / 3 / 2788 | 9 / 4 / -9200 | -1055 | -14280 | 4 / 1 | not enough trades to tell (5 changed; needs 30) |
| 30-day-composite | all | 6 / 3 / 2788 | 0 / 0 / 0 | 0 | 0 | 0 / 6 | not enough trades to tell (6 changed; needs 30) |
| gamma | rangeLeaves | 6 / 6 / 13981 | 6 / 5 / 16804 | 3245 | 11259 | 3 / 3 | not enough trades to tell (6 changed; needs 30) |
| gamma | rangePast | 6 / 6 / 13981 | 4 / 3 / 7555 | 1160 | 2212 | 3 / 5 | not enough trades to tell (8 changed; needs 30) |
| gamma | rangeEffort | 6 / 6 / 13981 | 1 / 1 / 2472 | 2472 | 0 | 0 / 5 | not enough trades to tell (5 changed; needs 30) |
| gamma | rangeWick | 6 / 6 / 13981 | 8 / 7 / 11967 | 1268 | 6427 | 4 / 2 | not enough trades to tell (6 changed; needs 30) |
| gamma | rangeLastPush | 6 / 6 / 13981 | 7 / 7 / 18011 | 2472 | 13904 | 1 / 0 | not enough trades to tell (1 changed; needs 30) |
| gamma | all | 6 / 6 / 13981 | 2 / 2 / 5895 | 2947 | 1877 | 1 / 5 | not enough trades to tell (6 changed; needs 30) |
| previous-session-levels | rangeLeaves | 5 / 5 / 11639 | 1 / 1 / 3013 | 3013 | 0 | 0 / 4 | not enough trades to tell (4 changed; needs 30) |
| previous-session-levels | rangePast | 5 / 5 / 11639 | 0 / 0 / 0 | 0 | 0 | 0 / 5 | not enough trades to tell (5 changed; needs 30) |
| previous-session-levels | rangeEffort | 5 / 5 / 11639 | 0 / 0 / 0 | 0 | 0 | 0 / 5 | not enough trades to tell (5 changed; needs 30) |
| previous-session-levels | rangeWick | 5 / 5 / 11639 | 4 / 3 / 7653 | 1861 | 2744 | 1 / 2 | not enough trades to tell (3 changed; needs 30) |
| previous-session-levels | rangeLastPush | 5 / 5 / 11639 | 5 / 5 / 11639 | 1738 | 6729 | 0 / 0 | no trade changed |
| previous-session-levels | all | 5 / 5 / 11639 | 1 / 1 / 3013 | 3013 | 0 | 0 / 4 | not enough trades to tell (4 changed; needs 30) |

Of 54 comparisons 4 earned more, 14 changed no trade and 36 earned less. No run reached the 30 changed trades the tool needs for a verdict.

## Independent check (2026-12-24)

The code does what plan.md defines and every number I re-ran is right. The table alone is easy to misread, though: points 1 to 4 belong beside it.
Times below are India time.

### What I ran

| Check | Result |
|---|---|
| 18 runs again with `--fresh` (six each on `imb_fixedR_against4h`, `gamma`, `30-day-composite`), saved as `check-*.json` | Same trades and figures as the `run-*` files and all 18 table rows. No wrong cached result. Old settings identical in 191 of 191 sessions, on the preset and on the defaults |
| The other 36 rows | Not re-run. They match their `run-*.json`; `trades.tsv` has the right number of trades for all 54 |
| Anything run or tuned beyond the plan | No sign of it. Every result cached between the build and results.md (14:37 to 14:46) belongs to one of the 54 runs or its switch-off run. Seven later ones I could not match; another copy (`ar-session-levels`) was in use then |
| Tests | The 16 new ones pass. AR tests by file name: 444, of which 437 pass, 0 fail, 7 skipped. The build notes say 472; I did not find out which files they counted |
| Type check and eslint | No errors |
| Looking ahead | None found. All four switches read only candles up to the one that has just closed; entry, stop and target code is untouched |
| Old settings and the live trader | Absent, off and odd values change nothing (only a real `true` counts). All four are in `CHART_ONLY_KEYS`, so chart edits do not reach the trader. A saved preset can carry them live only if the user makes it live, and they are then listed for confirmation |

### Trades followed by hand

For every trade changed by a single switch I rebuilt the push, turn, volume and wick figures from the first touch with my own code. The edge of the zone
I took from the engine's own text. These I followed candle by candle or through the engine's reasons:

| Trade | Is the switch the true reason? |
|---|---|
| Added, `rangeLastPush`, AXISBANK 8 Dec 14:25, −₹1,818 | Yes. The 14:15 candle stayed above the zone. The new push sold 11,875 net and the turn bought 10,000. Counted from the first touch there was net buying, so no push |
| Added, `rangeWick`, NIFTY 30 Nov 10:25, +₹5,540 | Yes, but on very little: 829 net sold in the wick of a candle that traded 20,345 and was bought by 9,685 overall |
| Removed, `rangeLeaves`, TCS 30 Nov 10:40, +₹1,270 | Yes. Close 2582.30, edge of the zone 2584.87 |
| Removed, `rangeEffort`, RELIANCE 10 Dec 12:05, +₹2,695 | Yes, by a hair: 1.498 times the usual volume, 1.5 needed |
| Removed, `rangeEffort`, INFY 9 Dec 15:00 (+₹708) and BANKNIFTY 30 Nov 14:45 (+₹3,013) | **No.** See point 1 |
| Added, `rangeLastPush` and `rangeLeaves`, ICICIBANK 15 Dec 12:00, +₹4,030 | **No.** See point 2 |

### Problems

1. **Medium, how the results read: a refused setup keeps its place and hides the next one.** The engine follows one setup at a time per kind of level, for up to 10 candles (`ar-strategy.ts:3660`). A setup the new rule refuses therefore stays, and a good push after it is missed or added to the old one.
   INFY's push had 2.5 times the usual volume and was 19% one-sided, BANKNIFTY's 1.8 times and 30%. Both pass `rangeEffort`, yet both vanish on `imb_fixedR_against4h` and `previous-session-levels`. On `broken-equal-highs` the same two entries stay. That is 2 of the 16 trades `rangeEffort` removed on the base preset and 2 of 5 on `previous-session-levels`.
   `rangeLeaves` loses RELIANCE 3 Dec 14:10 on the base preset in a similar way and keeps it on `value-migration`. The engine did this before; the report has to say it.
2. **Medium, words: two of the four "earned more" rows rest on one accidental trade.** On `gamma`, ICICIBANK 15 Dec is the whole gain of `rangeLastPush` (+₹4,030). Without it `rangeLeaves` is ₹1,208 worse instead of ₹2,822 better.
   Neither rule chose it. The earlier setup ran out one candle later, so the next count began at 11:55 instead of 11:50 and missed the real selling. What was left was a push of 2,800 (4 lots) at 0.3 times the usual volume.
3. **Medium, against the video: `rangeWick` tests only half of F-027, and plan.md does not say so.** He looks first whether volume clusters in the wick, then who traded there. The switch skips the first step: any net selling above zero counts (`ar-strategy.ts:4077-4091`). DIVISLAB 7 Dec was let in on 125 net sold, about one lot.
   The turn is read from whole candles but needs only a quarter of the wick's selling, so it is often a very low bar: RELIANCE 7 Dec needed about 4,000 instead of 65,125. In the other direction, 3 of the 7 different trades it removed had no footprint row in the wick at all; that is so for 13% of all candle ends. These results do not speak against his way of reading the wick.
4. **Medium, words: the rows are not 54 separate tests.** The nine presets start with 45 trades, but only 28 different ones, so the same trades are counted again and again in "36 earned less". Of the 14 rows without a change, 5 are `stacked-value-area`, which has no trades to lose.
   The report also leaves out the plan's own warning: these presets were tuned on the same days and nearly all their trades won, so a rule that refuses trades must look worse here.
5. **Low, "ours" labels missing in plan.md.** F-025: that the confirming candle must close up. F-026: comparing with the middle value of the 12 candles before the push (`ar-orderflow.ts:117`), which in the first hour are partly yesterday's, and averaging over the push. F-028: the stop stays behind the first push and the 10 candles count from the first touch; this is in the build notes only.
6. **Low, screen text.** The refusal can read "traded 1.50× the usual volume, needs 1.5×" (`ar-strategy.ts:4099`), because of rounding. The older note beside the new boxes, that the trader keeps his decision tree (`indicator-dialog.tsx:2214`), is not true for a preset that was made live with this rule.

### What the numbers allow

Nothing here shows that any of the four rules helps, and nothing shows that his ideas are wrong. No number supports switching one on for the live trader. I did not look at the settings screen in a browser.

**ready for you to decide**, with points 1 to 4 read together with the table. None of them needs a code change to correct the numbers.
