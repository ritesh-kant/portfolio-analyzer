# How I Use This FREE TradingView Indicator to Unlock More Prop-Firm Payouts
`_tzRTlR0Nxs` · 14:50 (player) · uploaded 2025-06-24 · studied 0:00–end on 2026-12-23 · 147 frames
Kind: teaching (tour of his own indicator on TradingView charts), with some promotion. No real trade, no order flow on screen.

**In one line:** the indicator takes the high and low of a chosen time slot, splits it at 50%, marks a deep zone on each side (0.79–0.89 of the range), marks the first fair value gap after the slot, and projects multiples of the range outside it. His own use: **Asia is the anchor session; price leaves it, often turns near 2.33–2.5 ranges away, and comes back.** The arithmetic is exact and most of it is readable in the source code he scrolls past; entry, stop and the confirming signal are not given.

Instrument: MNQ1!, CME (micro NASDAQ futures, contract label MNQU2025). Recorded 23 June 2025 (desktop clock).
All times are his chart times, **America/Los_Angeles**; New York = +3 hours (my conversion).
"Said" = he says it. "Shown" = only on the screen. Values marked ≈ are measured off the frame by me. FVG = fair value gap, a price gap left by three candles. OTE = optimal trade entry, his name for the deep zone. ORB = opening range breakout.

## Which indicator
- **Said:** it is called Session Range Projections, free, in the TradingView community library, open source ([0:26](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=26s), [13:25](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=805s)). What he shows is an **updated version not yet released**, still to be tested for bugs ([0:35](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=35s)).
- **Shown:** the one in use is named **"Thraxx Range Premium"**; "Session Range Projections" is also loaded but hidden ([3:14](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=194s)). So everything below describes the version on screen; whether the published one is the same is not known. I did not open it.

## Open questions, answered or not

| Question | What this video gives | Measurable? |
|---|---|---|
| Asia session hours | 17:00–21:00 Los Angeles (20:00–00:00 New York), visible only; he says to set your own | **Yes** |
| Which range | Any time slot, or the previous 15m, 1h, 2h, 4h, day, week, month candle. For his own trading he names Asia | **Yes** |
| Deep zone (OTE) | Premium 0.79–0.89 of the range, discount 0.11–0.21, counted from the low. Numbers only in the code, not said | **Yes** |
| Projection levels | Range high + x × range, range low − x × range; he watches 2.33, 2.5, 4, 4.5 | **Yes** |
| First FVG | First three-candle gap after the slot ends, on the chart's timeframe | **Yes** |
| When to enter | Only that it must agree with the rest of his strategy | **No** |
| Stop | Not mentioned | **No** |

## Rules and techniques

### Range from a time slot
- **What:** Take the highest and lowest price in the slot. The levels then run to the right until the next slot begins.
- **Said:** [0:54](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=54s)–[1:27](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=87s), rolling [7:04](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=424s)–[7:48](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=468s), lines last until the next slot [12:35](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=755s)–[12:59](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=779s)   **Shown:** [2:30](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=150s) week from 8 June, high ≈22,305, low ≈21,682. In the code ([13:51](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=831s)): wicks count (high and low, not closes); a candle belongs to the slot if it **starts** before the end time.
- **How firm:** always.
- **Not said:** that a chart timeframe larger than the slot gives a wrong range. It is visible at [9:18](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=558s): on the 4h chart the slot box is as tall as a whole 4h candle; he then goes to 1 minute without comment.

### Premium, discount, equilibrium
- **What:** Above 50% of the range = premium, below = discount. In a trend price often returns to the 50% line, unless the move runs without a pullback.
- **Said:** [1:24](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=84s), [1:59](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=119s)–[2:26](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=146s)   **Shown:** settings labels "Above 50%" / "Below 50%" ([3:14](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=194s)); code: middle = (high + low) / 2 ([13:53](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=833s)).
- **How firm:** definition always; the pullback only sometimes.
- **Not said:** how to know beforehand if a pullback comes.

### Deep premium and deep discount (OTE)
- **What:** One zone on each side for a trade: as support or resistance, or as a good entry when expecting continuation. Taken from the fib levels he uses.
- **Said:** [1:27](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=87s)–[1:59](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=119s), without any number   **Shown:** alert code: premium from low + 0.79 × range to low + 0.89 × range ([13:49](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=829s)); discount from low + 0.11 × range to low + 0.21 × range ([13:48](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=828s)). The drawn boxes agree: ≈0.788–0.891 measured on the May 2025 range ([8:35](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=515s)). The settings offer only colours for them, no way to change the levels ([6:08](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=368s)).
- **How firm:** offered as a possible use; he shows no trade from it.
- **Not said:** the numbers; touch or close; which side to take in which market; what cancels the idea.

### First fair value gap of the range
- **What:** Mark the first FVG after the slot, on the timeframe of the open chart. He gives these gaps a bit more attention than others and uses them a lot. Can be switched off.
- **Said:** [2:21](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=141s)–[3:12](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=192s); May example on 4h [8:15](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=495s)–[8:40](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=520s)   **Shown:** code ([13:49](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=829s)): bullish when a candle's low is above the high two candles back, bearish when its high is below the low two candles back; the box spans those two prices, the dashed line is the middle. Searched only **after the slot has ended**, first one wins, never replaced. The same week gives a different gap on 15m (≈21,850–21,861, [2:30](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=150s)) and on 1h (≈21,918–21,925, [3:00](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=180s)).
- **How firm:** a matter of attention, no fixed rule.
- **Not said:** minimum size (the code shows none), what to do at the gap, when it is used up. The two earlier candles may still lie inside the slot (follows from the code).

### Projections outside the range
- **What:** Lines at multiples of the range beyond its high and low. Use them as places for a reversal, or as profit targets after a breakout.
- **Said:** [4:42](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=282s)–[5:11](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=311s), [5:46](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=346s)–[6:01](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=361s); he looks at **−2.33, −2.5, −4 and −4.5** [6:17](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=377s)–[6:26](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=386s)   **Shown:** default list −0.5, −1, −2, −2.33, −2.5, −3, −4, −4.5, −6, −7, −8, with his four in orange ([6:12](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=372s)). All printed with a minus sign, above and below.
- **How firm:** he says he uses them constantly; a reversal only if it fits the rest of his strategy.
- **Not said:** the formula. Measured on three ranges: above = high + x × range, below = low − x × range. Also not said: which of the four to pick, how close counts as reached, a stop.

### Asia as the anchor session
- **What:** Price moves away from the Asia range and eventually comes back to touch it. Look for the turn at 2.33–2.5; the Asia range is where it returns to.
- **Said:** [5:13](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=313s)–[5:46](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=346s)   **Shown:** [5:28](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=328s) 20 June, [5:36](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=336s) 23 June, both on 1 minute, measured below.
- **How firm:** one of several ways he trades; the return is stated as a general expectation; two days shown, no failing day.
- **Not said:** how long the return may take; what if price goes on past 2.5; what confirms the turn; stop; whether to leave at the near edge, the middle or the far edge.

### Opening range breakout with it
- **What:** Set a custom slot 06:30–06:45 (09:30–09:45 New York) for the 15-minute ORB and use a 1-minute chart. Price breaks out, returns into the first 1-minute FVG, goes on, and stops at the −1 projection.
- **Said:** [9:04](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=544s)–[10:04](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=604s)   **Shown:** [9:32](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=572s), [9:45](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=585s), measured below.
- **How firm:** offered to people who trade the ORB; he does not say he does. One example.
- **Not said:** entry, stop, whether a close outside is needed.

### Sweep of the session high or low
- **What:** With sessions you can wait until price sweeps the Asia low and then go long.
- **Said:** [10:13](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=613s)–[10:28](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=628s)   **Shown:** nothing on the chart. In the alert code a sweep is any price beyond the high or low after the slot; a wick is enough, no close back inside ([13:49](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=829s)).
- **How firm:** named as a possible use.
- **Not said:** what must follow the sweep before buying.

### Alerts
- **What:** One for a sweep (high, low, both, none), one for entering the deep zone (premium, discount, both, none); then create the alert in TradingView.
- **Said:** [11:24](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=684s)–[12:07](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=727s)   **Shown:** [11:44](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=704s), [11:52](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=712s), [12:00](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=720s). In the code each fires **once per range and side**; the zone alert fires as soon as a candle overlaps the zone.
- **How firm:** a function, not a trading rule.
- **Not said:** that it fires only once.

## The settings window
He says the levels are the defaults ([6:08](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=368s)). For the other values it is not said whether they are defaults or his own.

| Setting | Value | Explained or only visible | Frame |
|---|---|---|---|
| Range Preset | Custom, Asia, London, NY AM, NY PM, Previous 15m / 1hr / 2hr / 4hr / Day / Week / Month | explained | [4:02](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=242s) |
| Asia Session | 17:00–21:00 (New York 20:00–00:00) | hours only visible | [3:14](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=194s) |
| London Session | 00:00–06:00 (03:00–09:00) | hours only visible | same |
| NY AM Session | 06:30–09:00 (09:30–12:00) | hours only visible | same |
| NY PM Session | 10:00–12:00 (13:00–15:00) | hours only visible | same |
| Range start / end | Hour and minute; first 18:00–19:00, then 03:33–09:00 as a random example, then 06:30–06:45 for the ORB | explained, except 18:00–19:00 | [3:14](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=194s), [4:22](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=262s), [9:21](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=561s) |
| Time Zone | America/Los_Angeles; 10 others in the list | explained: must match your own | [4:35](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=275s) |
| Show Range Box; box opacity | on; 90 | visible, colours mentioned | [3:14](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=194s) |
| High / Low line opacity | 50 / 50 | visible | same |
| Show Internal Range Levels; OTE box opacity; internal lines opacity | on; 90; 40 | visible | [6:08](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=368s) |
| Show Labels; size; texts | on; tiny; HIGH, LOW | visible | same |
| Show Fibonacci Projections; line style; line opacity; labels; label size | on; dotted; 50; on; small | on/off explained | [6:12](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=372s) |
| Fibonacci levels 1–11 | −0.5, −1, −2, **−2.33, −2.5**, −3, **−4, −4.5**, −6, −7, −8, all ticked | explained; bold = orange | same |
| Show First Presented FVG; box opacity; middle line | on; 80; dashed | on/off explained | [10:56](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=656s) |
| FVG Historical Lookback | 1 (tries 2 and 3; up to 10) | explained | [11:04](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=664s), [11:12](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=672s) |
| FVG label; text; size; position | on; FVG; small; right | visible | [10:56](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=656s) |
| Historical Ranges to Show | 1 (up to 10) | explained | [11:28](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=688s) |
| Sweep Alert Type; OTE Alert Type | Both Sweeps; Both | explained | [11:44](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=704s) |

Not readable: Label Position, Label Vertical Position and Low Label Text Color (behind his face at [6:08](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=368s), not shown again). The Style and Visibility tabs are never opened.

## What price did in his examples, measured
Distance = multiples of the range beyond its edge. All ≈.

| Example | Range | What he says | What the frame shows |
|---|---|---|---|
| Asia of 19 June, traded on 20 June, 1m ([5:28](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=328s)) | 21,846–21,928 (81) | Reached 2.33–2.5, then back into Asia | Top 22,129 at 06:41 = **2.49**. Back inside about an hour later, and straight through: later lows 0.86 and 1.05 ranges **below** Asia |
| Asia of 22 June, traded on 23 June, 1m ([5:36](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=336s)) | 21,707–21,773 (66) | Reached 2.33–2.5, back into Asia, away again, back again | Top 1 at 01:14 = **2.60**. First pullback (04:46) stops about 3 points **above** Asia; real return at 06:36. Top 2 at 07:46 = **3.7**, at none of his four levels. Return at 09:38 down to just past 50%. At recording time price is up again at 4.7, past his 4 and 4.5; he does not mention it |
| ORB 23 June 06:30–06:45, 1m ([9:45](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=585s)) | 21,759–21,885 (127) | Breakout, back into the first FVG, on to −1, turn | FVG 21,885–21,896, formed about 06:48; the pullback wick goes about a third into it, not to its middle. −1 = 22,012. Top 1 (07:20) 22,010, top 2 (07:46) 22,018. Then down through the whole ORB to 21,738 |
| Week 8–15 June, 15m ([2:30](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=150s)) | 21,682–22,305 (623) | Explains the parts only | Top on 16 June 22,222 = inside the premium zone (22,174–22,236), then down. Low on 17 June at the upper edge of the FVG. He does not point this out |
| May 2025, 4h ([8:35](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=515s)) | 19,886–22,064 (2,178) | June price keeps using the first 4h FVG and moves sideways | FVG 21,690–21,770, inside the premium zone. Several wicks turn in or near it; on 22 June one goes below, to 21,560 |

All examples were already finished when he explained them.

## Trades shown
None. No position, order or account on screen. The two Asia days and the ORB are after-the-fact examples without entry, stop or size.

## Claims about results
- Title: the indicator helps to get more payouts from prop firms (companies that let you trade their account).
- He says he has used it a lot lately, that it helped him to another payout, and that he is about to take one more from Topstep ([12:11](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=731s)–[12:26](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=746s)); again that it helps his trading ([14:16](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=856s)).
- **Evidence on screen: none.** No payout, balance, trade list or test. At these moments the chart and the settings window are visible.

## Unclear or contradictory
- **Deep zone numbers.** Here 0.79–0.89. In his later video `y11pylpC-5M` (February 2026) he works in 0.705–0.886. Not the same zone; no explanation in this video.
- **Which gap is the first.** At [2:29](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=149s) he speaks of the gap of the marked range; the chart and the code take the first gap **after** it. At [10:53](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=653s) the gap at the start of the displayed week belongs, by the code, to the week before.
- **Weekend gap as FVG.** With the previous-day preset on 1m, and the previous-week preset on 5m, the FVG box is the opening gap of the new week, about 195 points tall on 1m ([7:47](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=467s)). He notices it and suggests less opacity or switching it off ([7:48](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=468s)–[8:03](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=483s)); he does not say whether to trade it.
- **Reversal or target.** The same projection line is a place to turn against and a place to take profit. What decides is left to the rest of his strategy, which he says he will mostly not cover here ([0:17](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=17s)).
- **Minus signs above the range.** The −1 at the ORB is **above** the range high. The sign means "outside", not "down".
- **Opacity 90** looks faint on the chart, so it seems to work as transparency. My observation; he says nothing.
- **Code seen only in part.** He scrolls from line 875 to about 561 without explaining it ([13:48](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=828s)–[14:05](https://www.youtube.com/watch?v=_tzRTlR0Nxs&t=845s)); a few lines in between were skipped. Lines 1–560, which include the drawing of the zones and projections, are never visible; those two formulas are checked by measuring only.

## What was looked at
Whole transcript read, 0:00–end. The video id was checked on every step; no advert appeared. Largest picture size available: 1280×720.

| From–to | On screen | Frames at |
|---|---|---|
| 0:00–0:54 | 15m chart with the weekly range; name of the indicator | 0:05, 0:16, 0:30, 0:42 |
| 0:54–3:12 | Weekly range on 15m, then 1h: zones, 50% line, FVG | 0:55, 1:12, 1:25, 1:35, 1:48, 2:02, 2:14, 2:30, 2:45, 3:00, 3:10 |
| 3:12–4:42 | Settings window; custom slot 03:33–09:00 on 1m; presets; time zone | 3:14, 3:20, 3:32, 3:42, 3:52, 4:02, 4:12, 4:22, 4:35 |
| 4:42–6:01 | Asia ranges of 19 and 22 June on 1m with projections | 4:43, 4:50, 4:58, 5:06, 5:16, 5:28, 5:36, 5:43, 5:52 |
| 6:01–6:46 | Settings: internal levels, labels, fib levels, FVG; back to the chart | 6:02, 6:07, 6:08, 6:08.7, 6:09.4, 6:10.1, 6:10.8, 6:12, 6:20, 6:30, 6:40 |
| 6:46–8:03 | Presets: previous 15m, 1h, day, week | 6:50, 7:00, 7:12, 7:21, 7:22, 7:32, 7:42, 7:47, 7:51, 7:55 |
| 8:03–9:04 | Previous month on 1h and 4h | 8:03, 8:12, 8:20, 8:35, 8:50 |
| 9:04–10:04 | ORB: settings, then 1m chart | 9:05, 9:18, 9:21, 9:25, 9:32, 9:38, 9:42, 9:45, 9:52, 9:56, 10:00 |
| 10:04–11:24 | Settings again: colours, FVG lookback, historical ranges; weekly range on 1h | 10:12, 10:25, 10:32, 10:40, 10:42, 10:43.5, 10:45, 10:46.5, 10:48, 10:56, 11:04, 11:08, 11:12, 11:20 |
| 11:24–12:07 | Alert settings and the alert window | 11:24, 11:28, 11:36, 11:44, 11:52, 12:00 |
| 12:07–13:01 | Payout remark; replay on 5m with the previous-hour range | 12:08, 12:20, 12:26, 12:32, 12:38, 12:42, 12:46, 12:56 |
| 13:01–13:48 | Same 5m chart; free and open source | 13:10, 13:25, 13:38, 13:42, 13:45, 13:47 |
| 13:48–14:06 | Source code, scrolled from the end upwards | 39 frames from 13:48 to 14:05, mostly 0.1–0.4 s apart until 13:54 |
| 14:06–14:50 | 5m chart, sign-off | 14:10, 14:20, 14:35, 14:48 |
