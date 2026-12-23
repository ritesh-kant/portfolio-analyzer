# Order Flow + DeepCharts = My $10K Months
`KYzWjSurVqE` · 22:24 · uploaded 2026-12-13 (US Pacific; the page shows 14 Dec) · studied 0:00–end on 2026-12-23 · 236 frames
Kind: teaching (workspace tour, one real short of his own, one hypothetical losing long; promotion at 0:00–0:47, 17:43–18:13 and 21:22–end)

Recorded 2026-11-19, 13:14–13:50 on the PC clock. The trade is from that morning.
Chart times: the 5-minute bar labelled 13:20 has just opened when the PC clock shows 1:20 PM ([3:50](https://www.youtube.com/watch?v=KYzWjSurVqE&t=230s)), so labels mark the **start** of a bar here. His TradingView shows UTC-8 ([19:45](https://www.youtube.com/watch?v=KYzWjSurVqE&t=1185s)), so times are US Pacific: add 3 h for New York.
Prices marked ≈ are read off the chart scale (about ±1 point). "Worked out" lines are mine, not his.

## Settings on screen

### Big Trades: the only settings window he opens
Both windows show the DATA SETTINGS tab. PLOT, ZONES and ALERT SETTINGS are listed but never opened.

| Field | NQ, 1 minute ([3:37](https://www.youtube.com/watch?v=KYzWjSurVqE&t=217s)) | NQ, 5 minute ([3:46](https://www.youtube.com/watch?v=KYzWjSurVqE&t=226s)) | Spoken? |
|---|---|---|---|
| Indicator switch | on | on | no |
| Chart area | Horizontal, 1 | Horizontal, 1 | no |
| Days to load | 10 | 10 | no |
| Input data | Aggregate trades | Aggregate trades | no |
| Filter mode | Manual | Manual | no |
| Automatic - Intensity | Low (filter mode is Manual) | Low (same) | no |
| Manual - Filter Min. | **75** | **150** | yes, both ([3:30](https://www.youtube.com/watch?v=KYzWjSurVqE&t=210s), [3:39](https://www.youtube.com/watch?v=KYzWjSurVqE&t=219s)) |
| Manual - Filter Max. | 0 | 0 | no |
| Protected | off | off | no |

Both windows belong to the **NQ** tabs. The charts he then reads and trades from are **MNQ**, and the MNQ threshold is neither shown nor said.

### Charts in the workspace
| Chart | What is on it | Spoken or only visible |
|---|---|---|
| 5 minute, tabs "MNQ 5 m" and "NQ 5 m" ([1:23](https://www.youtube.com/watch?v=KYzWjSurVqE&t=83s)) | Per candle: body, delta profile (blue = buyers, red = sellers), grey volume profile with a yellow point-of-control tick. Up candles blue, down candles near white. Weekly developing volume profile on the right. | Spoken, except the colours |
| Same, bubbles ([1:58](https://www.youtube.com/watch?v=KYzWjSurVqE&t=118s)) | Circles for big trades; some prints are only a small diamond. Example tooltip: aggressive sell 367, average 1.3, range 26,645.25–26,631.25, VWAP 26,637.5 | Bubbles spoken, diamonds not |
| Same, weekly lines ([2:22](https://www.youtube.com/watch?v=KYzWjSurVqE&t=142s)) | Value area high ≈27,507, point of control ≈27,260, value area low ≈26,848, as they stood at recording time | Names spoken, prices not |
| Same, bottom table ([1:23](https://www.youtube.com/watch?v=KYzWjSurVqE&t=83s), [2:26](https://www.youtube.com/watch?v=KYzWjSurVqE&t=146s)) | Two rows, labelled "Σ V" (volume) and "Δ NT" (blue/red) | He names three: volume, delta, cumulative delta |
| 1 minute, tabs "MNQ 1 m", "MNQ 2000 v", "MNQ 5000 v", "NQ 1 m" ([2:48](https://www.youtube.com/watch?v=KYzWjSurVqE&t=168s)) | Same reading, other colours: delta blue / grey-white, volume profile purple. Teal circles = big buys, red = big sells, some with a horizontal line to the right. Separate volume profiles for regular and overnight sessions ([3:00](https://www.youtube.com/watch?v=KYzWjSurVqE&t=180s)); the regular one starts at 06:30 (09:30 New York). | Profiles spoken; colours, volume-bar tabs and lines not |
| Same, curved lines ([3:00](https://www.youtube.com/watch?v=KYzWjSurVqE&t=180s)) | One white line with two thin lines on each side, looking like VWAP with bands | Never mentioned |
| 30 minute, MNQ-202612, "30D - BT" ([5:34](https://www.youtube.com/watch?v=KYzWjSurVqE&t=334s), [6:46](https://www.youtube.com/watch?v=KYzWjSurVqE&t=406s)) | Composite profile (large, right side), weekly profiles (white), overnight and regular-session profiles (blue) | Spoken |

The footer has template buttons, among them "OF-VP" and "OF-B/A" ([1:04](https://www.youtube.com/watch?v=KYzWjSurVqE&t=64s)); none is opened. The data feed label is dxFeed.

### Thresholds that do not exist in this video
He gives **no** number for imbalance ratio, stacked rows, absorption, minimum delta, minimum volume or value area percentage, and none is visible. He uses neither "imbalance" nor "absorption". The only order flow numbers are 75 and 150.

## Rules and techniques

### Three questions in a fixed order: where, who, did it work
- **What:** (1) Is price at a level marked before the open? (2) Which side is getting aggressive there? (3) Did that aggression get a result in price? The first two only tell him to pay attention; only the third gives a trade. No clear answer means no trade.
- **Said:** [18:13](https://www.youtube.com/watch?v=KYzWjSurVqE&t=1093s)–[19:46](https://www.youtube.com/watch?v=KYzWjSurVqE&t=1186s), [21:46](https://www.youtube.com/watch?v=KYzWjSurVqE&t=1306s)   **Shown:** [19:45](https://www.youtube.com/watch?v=KYzWjSurVqE&t=1185s) typed list: "Before every trade i check 3 things", then Where, Who, Did it work.
- **How firm:** always, before every trade.
- **Not said:** any numeric test for question 2 or 3; how long to wait for the answer; when the setup expires.

### Where: map one key level before the session, order flow elsewhere is ignored
- **What:** The level is chosen before the open. If price is not there he waits, whatever order flow is doing. A level is an area to watch, not a place for a resting limit order.
- **Said:** [8:54](https://www.youtube.com/watch?v=KYzWjSurVqE&t=534s)–[9:46](https://www.youtube.com/watch?v=KYzWjSurVqE&t=586s), [11:06](https://www.youtube.com/watch?v=KYzWjSurVqE&t=666s), [13:15](https://www.youtube.com/watch?v=KYzWjSurVqE&t=795s), [18:37](https://www.youtube.com/watch?v=KYzWjSurVqE&t=1117s)   **Shown:** [8:39](https://www.youtube.com/watch?v=KYzWjSurVqE&t=519s) the shaded band on the 1-minute chart.
- **How firm:** always.
- **Not said:** how near counts as "at the level"; how wide the band is. The label prices differ between his drawings: 27,497.00–27,519.50 ([6:46](https://www.youtube.com/watch?v=KYzWjSurVqE&t=406s)), then 27,500.50–27,512.25 on the 30-minute chart and 27,501.75–27,516.50 on the 1-minute chart ([8:39](https://www.youtube.com/watch?v=KYzWjSurVqE&t=519s)).

### Choosing the level: follow where value is being built
- **What:** Compare volume profiles session to session, week to week and over about 30 days. First look: where has this week built value? In this case value had moved lower for weeks and then sideways, and the overnight session broke above it. So the weekly value area high becomes the level: to keep searching higher, price should stay above it.
- **Said:** [5:44](https://www.youtube.com/watch?v=KYzWjSurVqE&t=344s)–[7:46](https://www.youtube.com/watch?v=KYzWjSurVqE&t=466s); the round number 27,500 as an extra reason at [8:23](https://www.youtube.com/watch?v=KYzWjSurVqE&t=503s)   **Shown:** [5:44](https://www.youtube.com/watch?v=KYzWjSurVqE&t=344s) all profiles without candles; [6:46](https://www.youtube.com/watch?v=KYzWjSurVqE&t=406s) band over the weekly value area high line (≈27,507).
- **How firm:** the weekly value is what he checks first "a lot of the time"; the level itself is one example.
- **Not said:** value area percentage; what to do when several levels compete. He admits the profile is developing and may have been elsewhere that morning ([6:25](https://www.youtube.com/watch?v=KYzWjSurVqE&t=385s)).

### Two scenarios are written before price arrives
- **What:** (a) Price holds above the value area high: the move higher can continue. (b) Price cannot hold outside it: it may go back into the week's value area.
- **Said:** [7:46](https://www.youtube.com/watch?v=KYzWjSurVqE&t=466s)–[8:18](https://www.youtube.com/watch?v=KYzWjSurVqE&t=498s), [8:45](https://www.youtube.com/watch?v=KYzWjSurVqE&t=525s)   **Shown:** [8:10](https://www.youtube.com/watch?v=KYzWjSurVqE&t=490s) both paths drawn. Path (b) drops through the band to ≈27,370, comes back to its underside ≈27,500, then falls to ≈27,190.
- **How firm:** his plan for that day, worded as a general habit.
- **Not said:** whether the retest in the drawing is required. His actual entry did not wait for one.

### Who: what the big trade bubble means and does not mean
- **What:** A bubble says only that size above the filter was executed there. It gives no direction. The same bubble can be followed by continuation or by a full reversal, so never copy it.
- **Said:** [4:12](https://www.youtube.com/watch?v=KYzWjSurVqE&t=252s)–[5:06](https://www.youtube.com/watch?v=KYzWjSurVqE&t=306s)   **Shown:** [4:14](https://www.youtube.com/watch?v=KYzWjSurVqE&t=254s) MNQ 1 minute, bar 09:01: aggressive buy 307, average 1.19, range 26,983.5–26,996.5, VWAP 26,990.75. That bar closes ≈26,918 and the next one keeps falling.
- **How firm:** always.
- **Not said:** nothing missing about the principle; the MNQ filter size is missing.

### Did it work: effort against result
- **What:** At the level, compare the aggression (bubbles, delta building) with what price does. Rewarded = price moves in the direction of the aggression. Not rewarded = buyers step in and delta builds, but price makes no further progress.
- **Said:** [9:46](https://www.youtube.com/watch?v=KYzWjSurVqE&t=586s)–[11:32](https://www.youtube.com/watch?v=KYzWjSurVqE&t=692s), [16:37](https://www.youtube.com/watch?v=KYzWjSurVqE&t=997s)–[17:12](https://www.youtube.com/watch?v=KYzWjSurVqE&t=1032s)   **Shown:** [9:58](https://www.youtube.com/watch?v=KYzWjSurVqE&t=598s) red bubbles on the way down with price following (sellers rewarded); [12:37](https://www.youtube.com/watch?v=KYzWjSurVqE&t=757s) and [15:20](https://www.youtube.com/watch?v=KYzWjSurVqE&t=920s) the buy bubbles at the level.
- **How firm:** always; he calls it the most important question.
- **Not said:** how many points or bars separate "rewarded" from "not rewarded"; what "delta building" is in numbers; whether a bubble is mandatory.

### Entry: after the failure, when the other side is rewarded
- **What:** Two steps after reaching the level. First the defending side visibly fails. Then the other side steps in and does move price. In his short: buyers fail at the level, sellers re-engage and push through it, and he enters as they push through.
- **Said:** [11:24](https://www.youtube.com/watch?v=KYzWjSurVqE&t=684s)–[11:45](https://www.youtube.com/watch?v=KYzWjSurVqE&t=705s), [16:54](https://www.youtube.com/watch?v=KYzWjSurVqE&t=1014s)–[17:12](https://www.youtube.com/watch?v=KYzWjSurVqE&t=1032s)   **Shown:** [11:42](https://www.youtube.com/watch?v=KYzWjSurVqE&t=702s) entry drawn at ≈27,516, the **top** edge of the band, in the 07:18 bar. The sketch at [17:08](https://www.youtube.com/watch?v=KYzWjSurVqE&t=1028s) shows the mirror idea: push into a level from below, no progress, turn down.
- **How firm:** the sequence is what he repeats every day; the exact entry point is one example.
- **Not said:** whether he waits for a bar close; order type; how far through the level; what proves the sellers are back.

### Confirmation for a long at the same level
- **What:** Buying should lift price first. Then sellers should attack, and fail at a **higher** price than their first failure. Then buyers re-engage.
- **Said:** [13:56](https://www.youtube.com/watch?v=KYzWjSurVqE&t=836s)–[14:38](https://www.youtube.com/watch?v=KYzWjSurVqE&t=878s)   **Shown:** [14:30](https://www.youtube.com/watch?v=KYzWjSurVqE&t=870s) sketched path up to ≈27,580 and back; line at 27,486.75 for the first seller failure and at 27,540.50 for the higher one.
- **How firm:** the full version is "further confirmation"; he does not say whether the first step alone is enough.
- **Not said:** how much higher; the exact entry point.

### Never enter on the first bubble or on the touch
- **What:** Two losing habits. Trader A places a limit order at the level (where only). Trader B buys when the first buy bubble appears there (where and who). Trader C waits for the third answer.
- **Said:** [12:26](https://www.youtube.com/watch?v=KYzWjSurVqE&t=746s)–[13:56](https://www.youtube.com/watch?v=KYzWjSurVqE&t=836s), [19:46](https://www.youtube.com/watch?v=KYzWjSurVqE&t=1186s)–[20:58](https://www.youtube.com/watch?v=KYzWjSurVqE&t=1258s)   **Shown:** [20:05](https://www.youtube.com/watch?v=KYzWjSurVqE&t=1205s) limit line at 27,510.75; [20:29](https://www.youtube.com/watch?v=KYzWjSurVqE&t=1229s) the premature long.
- **How firm:** always.
- **Not said:** nothing missing.

### Stop beyond the failure
- **What:** For a short, above the area where buyers failed. If price gets back past it, the idea is probably wrong.
- **Said:** [11:45](https://www.youtube.com/watch?v=KYzWjSurVqE&t=705s)–[12:09](https://www.youtube.com/watch?v=KYzWjSurVqE&t=729s)   **Shown:** [11:56](https://www.youtube.com/watch?v=KYzWjSurVqE&t=716s) stop dragged to ≈27,561, about 3 points above the 07:17 high (≈27,558).
- **How firm:** one example; he words it as having to put it there.
- **Not said:** the buffer. The ≈3 points are only visible, never stated.

### Target
- **What:** About 1:1, because this was a funded account where he only needed winning days. He gives no general target rule.
- **Said:** [12:09](https://www.youtube.com/watch?v=KYzWjSurVqE&t=729s)–[12:16](https://www.youtube.com/watch?v=KYzWjSurVqE&t=736s)   **Shown:** [12:21](https://www.youtube.com/watch?v=KYzWjSurVqE&t=741s) target drawn at ≈27,459.
- **How firm:** one example, tied to the account type.
- **Not said:** the target on other accounts; partial exits; moving the stop.

### Few trades
- **What:** The setup may come once a day or not at all. He does not take ten trades a day.
- **Said:** [17:20](https://www.youtube.com/watch?v=KYzWjSurVqE&t=1040s)–[17:43](https://www.youtube.com/watch?v=KYzWjSurVqE&t=1063s)   **Shown:** price drifting below the level in the sketch at [17:32](https://www.youtube.com/watch?v=KYzWjSurVqE&t=1052s).
- **How firm:** usual pattern.
- **Not said:** a maximum number of trades; trading hours, apart from the New York session.

### Review exercise
- **What:** Go through the last 20 or so trades and mark which ones answered only "where", or only "where" and "who".
- **Said:** [20:58](https://www.youtube.com/watch?v=KYzWjSurVqE&t=1258s)–[21:22](https://www.youtube.com/watch?v=KYzWjSurVqE&t=1282s)   **Shown:** the example chart, unchanged.
- **How firm:** advice.
- **Not said:** not a trading rule.

## Trades shown
All on MNQ, 1 minute, 2026-11-19. Entry, stop and target are his drawings, prices read off the scale.
He never states a result for the short; the result column is my reading of the chart.

| When | Side | Level | What confirmed it | Entry | Stop | Target / exit | Result |
|---|---|---|---|---|---|---|---|
| His own trade, 07:18 bar = 10:18 New York ([11:32](https://www.youtube.com/watch?v=KYzWjSurVqE&t=692s), [11:56](https://www.youtube.com/watch?v=KYzWjSurVqE&t=716s), [12:21](https://www.youtube.com/watch?v=KYzWjSurVqE&t=741s)) | Short | Weekly value area high, band 27,501.75–27,516.50, plus 27,500 | Buyers step in and fail, then sellers push back through the level | ≈27,516 | ≈27,561 (≈45 points) | ≈27,459 (≈57 points, about 1.3 times the risk) | Target price touched in the 07:19 bar (low ≈27,457). High after entry ≈27,518, so the stop is not touched |
| Hypothetical premature long, drawn after the 07:16 buy bubble ([12:36](https://www.youtube.com/watch?v=KYzWjSurVqE&t=756s), [12:50](https://www.youtube.com/watch?v=KYzWjSurVqE&t=770s)) | Long | Same | Only a buy bubble at the level: 195, average 6.96 | ≈27,531 | ≈27,481 (≈50 points), under the 07:15 low | ≈27,632 (≈101 points, about 2 times the risk) | Stopped out in the 07:19 bar; best price before that ≈27,558 |
| "Trader A", hypothetical limit order ([20:05](https://www.youtube.com/watch?v=KYzWjSurVqE&t=1205s)) | Long | Same | Nothing | 27,510.75 | none drawn | none drawn | He says it is run over |
| "Trader B", hypothetical, 07:16 bar ([20:29](https://www.youtube.com/watch?v=KYzWjSurVqE&t=1229s)) | Long | Same | Buy bubble only | ≈27,520 | ≈27,482 (≈38 points) | ≈27,612 (≈92 points, about 2.4 times the risk) | Stopped out in the 07:19 bar |

### The bars of the short (worked out from the picture at [10:47](https://www.youtube.com/watch?v=KYzWjSurVqE&t=647s) and [12:21](https://www.youtube.com/watch?v=KYzWjSurVqE&t=741s))
| Bar | High | Low | Close | Bubbles |
|---|---|---|---|---|
| 07:14 | above ≈27,650 | ≈27,563 | ≈27,565 | big sell ≈27,598 |
| 07:15 | ≈27,566 | ≈27,482 | ≈27,491 | sells ≈27,549 and ≈27,499, buy ≈27,529 (sizes not opened) |
| 07:16 | ≈27,541 | ≈27,490 | ≈27,521 | buy 195, average 6.96, range 27,527.75–27,529, VWAP 27,529 |
| 07:17 | ≈27,558 | ≈27,513 | ≈27,533 | buy 301, average 1.1, range 27,544–27,549.5, VWAP 27,547 ([15:20](https://www.youtube.com/watch?v=KYzWjSurVqE&t=920s)) |
| 07:18 | ≈27,535 | ≈27,492 | ≈27,498 | none; his entry is drawn in this bar |
| 07:19 | ≈27,518 | ≈27,457 | ≈27,459 | buy ≈27,470 (size not opened) |

## Unclear or contradictory
- **"Going nowhere" is not flat.** He says the buying gets no progress, but the 07:16 and 07:17 bars both close up and the 07:17 high is ≈17 points above the previous one. The failure is visible only once 07:18 falls back. He gives no rule for calling it earlier.
- **Price had already been through the level.** The 07:15 bar traded ≈20 points below the band and closed below it. He does not say why that was not the break.
- **Entry through the level, or at its top.** He says he entered once sellers were pushing through. The drawing puts the entry at the band's upper edge, before the band is broken. The 07:18 bar later closes ≈4 points below the band.
- **No big sell trade at the entry.** There is no red bubble on the 07:18 or 07:19 bar; the next is on 07:20. The sellers' return shows only in the delta profile and in price. He does not mention this.
- **About 1:1.** The final drawing is ≈57 points against ≈45. Before that the box stood at ≈25 points target and at ≈60. The real fill, stop and exit of his trade are not shown.
- **75 and 150: of what?** He says orders. The field is only called "Manual - Filter Min." and the input is aggregate trades, with tooltips giving a total and an average. How Deepcharts groups trades is not explained.
- **NQ filter, MNQ chart.** See the settings table. The smallest MNQ total he opens is 195, which does not prove what the filter is.
- **Cumulative delta** is named for the 5-minute table, but only two rows are visible. What "NT" means in "Δ NT" is not explained.
- **Which chart decides.** He calls the 5-minute chart his main execution chart ([1:21](https://www.youtube.com/watch?v=KYzWjSurVqE&t=81s)), yet reads and draws the whole trade on the 1-minute chart.
- **Hindsight.** The weekly profile includes the rest of that day. He says so himself ([6:25](https://www.youtube.com/watch?v=KYzWjSurVqE&t=385s)).
- **Not readable or not shown:** delta per price level (bars without numbers), total delta of the 1-minute bars, plot, zone and alert settings, profile settings, bubble size scaling. He says the remaining settings are in his downloadable workspace, which was not opened.

## What was looked at
Whole transcript read, 0:00–end.

| From–to | On screen | Frames at |
|---|---|---|
| 0:00–0:47 | Animated intro, face, payout certificates | 0:01, 0:04, 0:08, 0:15, 0:22, 0:28, 0:35, 0:40, 0:46 |
| 0:47–1:19 | Workspace, two charts side by side | 0:52, 0:55, 1:00, 1:04, 1:10, 1:16 |
| 1:19–2:34 | MNQ 5 minute: profiles, bubbles, weekly lines, bottom table | 1:19, 1:23, 1:30, 1:35, 1:40, 1:46, 1:52, 1:58, 2:04, 2:08, 2:11, 2:16, 2:18, 2:22, 2:26, 2:30 |
| 2:34–3:30 | NQ 1 minute: session profiles | 2:36, 2:48, 2:56, 3:00, 3:02, 3:06, 3:10, 3:16, 3:20, 3:24, 3:26 |
| 3:30–4:01 | Big Trades settings, NQ 1 minute and NQ 5 minute | 3:31–3:37 each second, 3:39–3:42 each second, 3:44, 3:45, 3:46, 3:50, 3:52, 3:56, 4:00 |
| 4:01–5:26 | MNQ 1 minute, buy bubbles that fail | 4:02, 4:04, 4:09, 4:14, 4:20, 4:28, 4:36, 4:44, 4:52, 5:00, 5:06, 5:14, 5:22 |
| 5:26–8:18 | 30 minute profiles, the band, two scenarios | 5:28, 5:29, 5:33, 5:34, 5:38, 5:44, then every 8 s from 5:50 to 8:14, plus 8:00 and 8:10 |
| 8:18–9:50 | 30 minute and 1 minute side by side | 8:22, 8:30, 8:36, 8:38, 8:39, 8:46, 8:54, 9:02, 9:10, 9:18, 9:26, 9:34, 9:42, 9:48 |
| 9:50–11:32 | MNQ 1 minute, buyers at the level | 9:52, then every 6 s from 9:58 to 11:28, plus 10:47 |
| 11:32–12:26 | His short: entry, stop, target | 11:34, 11:38, 11:42, 11:46, 11:50, 11:54, 11:56, 12:00, 12:06, 12:08, 12:12, 12:15, 12:18, 12:21, 12:24 |
| 12:26–13:56 | Premature long | 12:28, 12:30, 12:36, 12:37, 12:42, 12:48, 12:50, 12:56, then every 8 s from 13:04 to 13:52 |
| 13:56–15:21 | Proper long confirmation, recap | 14:00, 14:06, 14:10, 14:16, 14:22, 14:28, 14:30, 14:34, 14:40, then every 8 s from 14:48 to 15:20 |
| 15:21–16:05 | Same chart, talk about payouts | 15:28, 15:36, 15:44, 15:52, 16:00, 16:04 |
| 16:05–17:58 | Freehand sketch of level, failure, turn | 16:10, 16:16, 16:22, then every 6–8 s from 16:30 to 17:56 |
| 17:58–18:13 | Face, sponsor | 18:04, 18:12 |
| 18:13–19:50 | Typed list of the three questions | 18:20, 18:28, 18:36, 18:44, 18:52, 19:00, 19:10, 19:18, 19:26, 19:34, 19:40, 19:45, 19:46, 19:50 |
| 19:50–21:22 | MNQ 1 minute, traders A, B and C | 19:54, 20:00, 20:05, 20:06, 20:12, 20:18, 20:24, 20:29, 20:30, 20:36, 20:42, 20:48, 20:54, 21:00, 21:10, 21:20 |
| 21:22–22:24 | Same chart, closing promotion, course clip | 21:30, 21:40, 21:50, 21:58, 22:06, 22:14, 22:23 |
