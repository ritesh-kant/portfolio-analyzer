# More room behind the stop: result (2027-01-01)

**Leave `stopBuffer` at 0.1.** None of 0.2, 0.3 and 0.5 meets the criteria of `plan.md`. Nothing was switched on or changed.

251 recorded sessions (23 trading days, 30 November to 31 December 2026), one lot, rupees after charges, code of commit f4d69ae.
Net R = result after charges divided by the money risked. Old setting identical in 251 of 251 sessions in all 21 runs.

| Trades of | Room (× ATR) | Trades / won | Net ₹ | Median ₹ | Net R | Median risk ₹ |
|---|---|---|---|---|---|---|
| usual base `imb_fixedR_against4h` (saved version, not live) | **0.1** | 34 / 25 | 56,717 | 1,502 | 22.4 | 1,503 |
| | 0.2 | 33 / 24 | 57,437 | 1,640 | 21.2 | 1,600 |
| | 0.3 | 33 / 24 | 60,302 | 1,748 | 20.8 | 1,770 |
| | 0.5 | 30 / 20 | 39,235 | 765 | 11.1 | 2,107 |
| the six live presets, each different trade once | **0.1** | 23 / 23 | 81,915 | 2,498 | 30.7 | 2,419 |
| | 0.2 | 22 / 22 | 78,716 | 2,510 | 29.6 | 2,169 |
| | 0.3 | 22 / 22 | 80,725 | 2,289 | 27.5 | 2,351 |
| | 0.5 | 20 / 19 | 81,927 | 2,713 | 20.2 | 3,417 |
| engine defaults (other rules, more trades) | **0.1** | 69 / 16 | −43,119 | −540 | −40.7 | 1,451 |
| | 0.2 | 66 / 19 | −39,000 | −510 | −29.3 | 1,549 |
| | 0.3 | 65 / 16 | −46,078 | −635 | −30.1 | 1,727 |
| | 0.5 | 59 / 14 | −29,155 | −540 | −18.1 | 2,024 |

The tool's verdict: "no clear difference" on the base and the defaults at every size, "not enough trades to tell" on each live preset.

## What became of the trades stopped with 0.1

| | Room | Stopped with 0.1 | Stopped again | Extra loss on those ₹ | Turned into a profit | Refused |
|---|---|---|---|---|---|---|
| usual base | 0.2 / 0.3 / 0.5 | 8 | 8 / 8 / 6 | 1,283 / 2,567 / 3,907 | 0 / 0 / 0 | 0 / 0 / 1 |
| engine defaults | 0.2 / 0.3 / 0.5 | 25 | 22 / 21 / 13 | 4,106 / 8,005 / 9,726 | 1 / 1 / 2 | 1 / 1 / 4 |

The rest ended at breakeven, on the trailing stop or at the end of the day, without a profit. The live presets had no stopped trade to rescue.

Where the rupees rise on the base (0.2, 0.3), it is because winners run to a target that is farther away, with more money at risk. Per rupee risked it is less.

## The trade that suggested the test (SBIN, 1 January 2027, 13:20, not counted above)

With any of the three sizes it would not have been taken: today's low 1073.70 was the next level, and reward ÷ risk falls from 2.04 to
1.79 / 1.60 / 1.31, below the 2 we ask for. Price reached 1076.70 after the entry, 0.17 past the stop.

## Limits

- The presets were tuned on these days with 0.1, and nearly all their trades won. This can reject more room, not prove 0.1 is best.
- The 23 live-preset trades include no loser, so they say nothing about rescued stops. That answer rests on the 8 and 25 stops above.
- The runs share trades and days; they are not 21 separate tests. Only 0.2, 0.3 and 0.5 were tried. Smaller room was not.
