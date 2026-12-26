# How to Avoid Bad Trades Using This Free TradingView Indicator!
`pAtJqUhTb5g` · 15:24 (last frame 15:23) · uploaded 2025-02-24 · studied 0:00–end on 2026-12-23 · about 350 frames
Kind: teaching (his own free indicator: settings, weights, one bar replay; no real trade)

Instrument throughout: MNQ1!, 5 minute, TradingView. PC clock 10:14–10:32; the chart ends at Friday 2025-02-21.
Chart times are as printed on the axis. The opening drops start at 06:30, so they look like US Pacific (worked out; add 3 h for New York).
Prices without ≈ are read from the price label. "Worked out" lines are mine, not his.

## The indicator: "MTF Sentiment Pro [THRAXX]"

### What it calculates
- A table with seven timeframes, each Bullish or Bearish, plus "LTF Overall" and "HTF Overall" ([0:50](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=50s), [1:05](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=65s)).
- Each timeframe gets a weighted point score from six studies: EMA, RSI, MACD, Bollinger Bands, VWAP, on-balance volume ([6:00](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=360s), [6:33](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=393s)).
- He never says what makes one study bullish or bearish, or how many points are needed.
- An older, simpler version ("MTF Sentiment") is not customizable; it is mentioned, not shown ([7:05](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=425s)).

### Settings on screen
These are **his** values. He says the published defaults differ ([7:22](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=442s)); the defaults are never shown. Read at [5:18](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=318s) (status line), [5:26](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=326s), [6:26](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=386s) and [9:28](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=568s).

| Group | Field | His value | Spoken? |
|---|---|---|---|
| Timeframes | 1, 2, 3 (lower) | 5 min, 15 min, 30 min | yes, [11:44](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=704s) |
| | 4, 5, 6, 7 (higher) | 1 hour, 4 hours, 1 day, 1 week | yes, [11:44](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=704s) |
| Visibility | Show Timeframe 1–7 | all on | yes; hiding rows does not change the overall ([5:34](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=334s)) |
| EMA | use / length / weight | on / 21 / **2** | weight only |
| RSI | use / length / weight | on / 14 / **1** | weight only |
| MACD | use / fast, slow, signal / weight | on / 12, 26, 9 / **1.75** | weight only |
| Bollinger | use / length, deviation / weight | on / 20, 2 / **1.25** | weight only |
| VWAP | use / weight | on / **2.5** | the weight is **never mentioned**, though it is the largest |
| OBV | use / weight | on / **2** | weight |
| Visual | table position | bottom, center | that it can be moved |
| | colours | bullish blue, bearish red, header purple, overall background blue | that they can be changed |

The STYLE and VISIBILITY tabs and the "Defaults" menu are not opened. VWAP has no anchor setting. There is no field for a score threshold, a neutral zone or bar-close confirmation.

**Share of each weight (worked out, total 10.5):** VWAP 23.8 %, EMA 19.0 %, OBV 19.0 %, MACD 16.7 %, Bollinger 11.9 %, RSI 9.5 %.

## Rules and techniques

### Lower timeframe overall: two of three
- **What:** Timeframes 1–3. Two or more bullish = bullish, two or more bearish = bearish.
- **Said:** [1:22](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=82s)   **Shown:** holds in every clearly readable replay frame, e.g. [12:22](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=742s).
- **How firm:** always, built in.
- **Not said:** nothing missing for the count itself.

### Higher timeframe overall: three of four
- **What:** Timeframes 4–7. Three bullish = bullish, three bearish = bearish.
- **Said:** [1:37](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=97s)   **Shown:** a **2–2 tie shows Bearish**. Example [11:57](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=717s): 1 h and 4 h bullish, day and week bearish, overall Bearish.
- **How firm:** always, built in.
- **Not said:** the tie. Worked out: all 102 tie samples I could read clearly were Bearish, none bullish or neutral. So in practice bullish needs three votes, bearish needs two.

### Use it as a filter, never as a trigger
- **What:** Trades come from your own strategy and rules. The table only confirms them.
- **Said:** [3:51](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=231s)–[4:22](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=262s), again [14:41](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=881s)   **Shown:** nothing extra on screen.
- **How firm:** always; his firmest point, made twice.
- **Not said:** nothing missing.

### Trade with the table, not against it
- **What:** Everything bearish: no longs. Everything bullish: no shorts. Trading against it is possible but less likely to work, and the move is likely to be smaller.
- **Said:** [3:19](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=199s)–[3:51](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=231s), [9:44](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=584s)–[10:32](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=632s), [11:14](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=674s)   **Shown:** [11:24](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=684s) Friday's sell-off with all rows bearish.
- **How firm:** a strong preference, not a ban: he says "you can".
- **Not said:** what to do when the two overalls disagree; how much less likely; no figures.

### His own way: both overalls agree, then enter at a level
- **What:** Wait until lower and higher overall point the same way. Then look for an entry at a fair value gap or one of his levels (stat map levels, digital time theory levels).
- **Said:** [13:30](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=810s)–[13:53](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=833s)   **Shown:** no level or gap is drawn. Two "OHLC Stat Map [Pro+]" indicators are loaded but hidden ([5:18](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=318s)).
- **How firm:** how he does it himself.
- **Not said:** how the levels are found; how long agreement must last; the order (level first or agreement first); the entry trigger.

### Reversal: wait until both overalls have flipped
- **What:** In a bearish phase expect continuation until both overalls turn bullish. Only then look for a long, on a pullback into an imbalance, a fair value gap or support.
- **Said:** [12:01](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=721s)–[12:34](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=754s)   **Shown:** both turn bullish at [12:23](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=743s), price 22,172.75.
- **How firm:** "you don't really want to" take longs earlier; allowed if you are sure.
- **Not said:** bar close or intrabar; how deep the pullback; what cancels the idea.

### The higher timeframe overall counts more
- **What:** Watch it more than the lower one, which can fake you out. How to read the table depends on the timeframe you trade.
- **Said:** [12:58](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=778s)–[13:22](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=802s)   **Shown:** nothing pointed at.
- **How firm:** general advice.
- **Not said:** how it should change per trading timeframe; whether the higher overall alone is enough.

### Exit when the table turns against the position
- **What:** In a long, start getting out once everything is bearish. Otherwise a stop at break-even will eventually be hit if both overalls stay bearish.
- **Said:** [12:34](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=754s)–[13:06](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=786s)   **Shown:** all nine rows bearish at [12:44](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=764s), price 22,277.25.
- **How firm:** a suggestion, one example.
- **Not said:** all rows, both overalls or one; all at once or in parts.

### Trail the stop until the sentiment changes
- **What:** Keep trailing the stop until the sentiment flips against the trade; same for shorts.
- **Said:** [13:44](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=824s)–[14:01](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=841s)   **Shown:** no stop is drawn.
- **How firm:** how he does it himself.
- **Not said:** first stop, trailing distance, what it trails behind, any target.

### Set the weights for your own strategy
- **What:** His weights are for reversals at key levels. EMA and OBV are high because they validate moves there. RSI and Bollinger are low because his footprint charts already show exhaustion and absorption. MACD is in the middle, to confirm momentum away from a level.
- **Said:** [7:29](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=449s)–[8:57](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=537s)   **Shown:** the values in the table above, [8:20](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=500s), [8:40](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=520s).
- **How firm:** he calls the settings make-or-break ([14:09](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=849s)), and also says you can skip them by using the first version.
- **Not said:** weights for trend trading; why VWAP is highest; any test behind the numbers. His method is to ask ChatGPT for settings, then backtest "a little bit" ([8:57](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=537s)–[9:26](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=566s)).

### Practical: table in a separate pane
- **What:** If it loads below the chart, use the three dots and move it to the pane above.
- **Said:** [10:40](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=640s)–[11:05](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=665s)   **Shown:** [11:01](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=661s).
- **How firm:** display only, not a trading rule.
- **Not said:** nothing missing.

## Trades shown
No real trade. One spoken, hypothetical long during the replay; nothing is drawn.

| When | Side | Level | What confirmed it | Entry | Stop | Target / exit | Result |
|---|---|---|---|---|---|---|---|
| 2025-02-18, 5 minute ([12:23](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=743s)–[12:50](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=770s)) | Long | None drawn; the low before it is ≈22,104 | Both overalls bullish | Only "down here", no price. Price at the flip 22,172.75, ≈12:15 | Not given; break-even is mentioned | No target. Exit idea when all is bearish: 22,277.25, ≈20:10 | He states none. Flip to flip = +104.5 points (worked out) |

After that exit price falls to 22,134.50 the next morning ([13:09](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=789s)). A break-even stop at 22,172.75 would have been hit, as he says.

### The rest of the replay (worked out; he does not comment on any of it)
The replay runs from 02-18 ≈06:15 to 02-21 ≈09:50 while he talks. This is every longer stretch with both overalls bullish. Flickers of about a second are left out. The entry is the price at the flip, not one of his entries.

| Both bullish from | Lower overall turns bearish | Both bearish | Points at lower / both |
|---|---|---|---|
| 02-18 ≈12:15, 22,172.75 ([12:23](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=743s)) | with the higher one | ≈20:10, 22,277.25 ([12:44](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=764s)) | +104.5 / +104.5 |
| 02-19 ≈08:45, 22,224.50 ([13:14](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=794s)) | 22,265.50 ([13:26](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=806s)) | ≈13:25, 22,221.50 ([13:29](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=809s)) | +41 / −3 |
| 02-20 ≈02:35, 22,211.75 ([14:09](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=849s)) | 22,193.00 ([14:12](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=852s)) | ≈05:35, 22,193.50 ([14:19](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=859s)) | −18.75 / −18.25 |
| 02-20 ≈16:30, 22,155.25 ([14:33](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=873s)) | 22,139.00 ([14:36](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=876s)) | ≈20:30, 22,132.75 ([14:47](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=887s)) | −16.25 / −22.5 |
| 02-21 ≈00:50, 22,145.00 ([14:59](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=899s)) | ≈06:40, 22,120.50 ([15:18](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=918s)) | ≈07:10, 22,090.25 ([15:19](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=919s)) | −24.5 / −54.75 (high in between ≈22,246) |

Five stretches over four days, before costs: an illustration, not a test. His own example is the best of the five.

### Claims about results
- No win rate, no sample, no backtest and no P&L are given.
- He says only that agreement improves the odds ([3:19](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=199s)) and that no indicator makes you profitable ([3:51](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=231s)).
- The written description says it can raise the win rate. Nothing in the video backs that.

## Unclear or contradictory
- **Do the day and week rows really measure the day and the week?** He says so. On screen they flip many times a day.
  - The week row changes at least 32 times in the replay (counted at one frame per second).
  - [12:01](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=721s): when a new 5-minute bar opens, day and week turn from bearish to bullish with price unchanged at 22,315.00.
  - [12:44](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=764s): between 22,278.50 and 22,277.25 the 15 min, 30 min, 1 h, 4 h and week rows all turn bearish together.
  - Week is bullish at 22,172.75 and bearish at 22,277.25 on the same day.
  - So the week row is not a function of the current price alone. Whether some studies run on the chart's timeframe, on unfinished higher bars, or behave differently in replay cannot be told from the picture. He does not mention it.
- **Late before large drops.** All nine rows are bullish at 22,305.00, just before the 02-18 opening drop ([12:02](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=722s)); both overalls are bearish at 22,257.75. On 02-21 all rows are bullish at 22,223.50 ([15:17](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=917s)); both overalls are bearish only at 22,090.25.
- **20 %.** He says a weight of 2 is 20 % of the total. His weights add up to 10.5, so it is 19 %.
- **Exit rule not followed literally.** Both overalls were already bearish for a moment at [12:38](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=758s) (22,279.25) and bullish again a second later. He names only the later turn.
- **Reversal trader, trend filter.** He says he mostly looks for reversals, sometimes against the trend, but the rule forbids longs until both overalls have turned. In the example the flip comes ≈69 points above the low.
- **Filter or signal.** He says never to trade from it alone, yet it decides the exit and how long to trail.
- **"Price action"** is listed as an input ([4:46](https://www.youtube.com/watch?v=pAtJqUhTb5g&t=286s)); no such setting exists.
- **Undefined for a programmer:** bullish/bearish rule per study, the score threshold, a study with no clear answer, VWAP anchor on the day and week rows, OBV comparison, bar close or live, repainting, the published defaults, minimum duration of agreement.
- **Not opened:** the script page and its setup guide, linked in the description.

## What was looked at
Whole transcript read, 0:00–end. Besides the frames below, the table's colours were read by script four times a second from 11:42 to 15:23; about a third of those samples were too faint to use and were left out.

| From–to | On screen | Frames at |
|---|---|---|
| 0:00–0:48 | MNQ 5 minute after the Friday sell-off, table all bearish, face in the corner | 0:02, 0:15, 0:30, 0:45 |
| 0:48–2:10 | Same chart, the overall rules | 0:48, 0:56, 1:04, 1:12, 1:20, 1:28, 1:36, 1:46, 1:56, 2:06 |
| 2:10–5:14 | Same chart, unchanged, why he made it | 2:16, 2:26, 2:38, 2:50, then every 12 s from 3:02 to 4:38, 4:46, 4:54, 5:02, 5:08, 5:14 |
| 5:14–6:00 | Settings: timeframes, visibility | 5:18, 5:22, 5:26, 5:32, 5:38, every 2 s from 5:40 to 5:56 |
| 6:00–9:26 | Settings: studies and weights | every 6 s from 6:02 to 6:32, every 10 s from 6:40 to 9:10, 9:18, 9:24 |
| 9:26–10:46 | Visual settings, then the window stays open while he explains the use | 9:28, 9:32, 9:36, 9:40, 9:46, 9:54, every 6 s from 10:00 to 10:42, 10:46 |
| 10:46–11:08 | Adding the indicator, moving it to the chart pane | 10:48, 10:50, 10:54, 10:55, 10:57–11:01 each second, 11:03, 11:06 |
| 11:08–11:42 | Back in time on the chart, replay start picked | 11:12, 11:18, 11:24, 11:30, 11:34, 11:37, 11:38, 11:39, 11:41 |
| 11:42–12:01 | Replay paused at 22,315.00 | table every second; whole screen every 4 s |
| 12:01–14:00 | Replay running, 02-18 to 02-19 | table every second; whole screen every 4 s to 12:58, then every 6 s; prices also at 12:01.25, 12:02.5, 12:14.75, 12:20.5, 12:28.5, 12:29.25, 12:43.5, 13:14.75, 13:27.75 |
| 14:00–15:23 | Replay running, 02-20 to 02-21, closing words | table every second; whole screen at 14:01, 14:10, 14:19, 14:22, 14:26, 14:30, 14:36, 14:47, 14:50, 15:04, 15:17, 15:21, 15:22, 15:23; prices also at 14:09.25, 14:18.5, 14:19.5, 14:46.5, 15:17.75, 15:18.25, 15:19.25 |
