# My DeepCharts Order Flow Setup (Full Walkthrough)
`A9EfGw52UvI` · 21:05 · uploaded 2026-09-06 · studied 0:00–end on 2026-12-23 · 94 frames
Kind: teaching (workspace walkthrough, one real short used as the example; sponsor segment 1:59–3:02)

Platform: DeepCharts. Contract on every execution chart: MNQ-202609 (micro Nasdaq, September 2026). Recorded live on 2026-09-02.
**Clock:** chart times match his PC clock (10:06 at [7:06](https://www.youtube.com/watch?v=A9EfGw52UvI&t=426s)). The regular session starts at 06:30 on it, so it reads as
US Pacific and 07:30 on screen is 10:30 New York. He never states the time zone; that is my reading.
Prices marked ≈ are read off the chart scale. RTH = regular trading hours, ETH = extended (overnight) hours, POC = price with the most volume.

## Settings visible on screen
Only one settings window is ever opened, "Big Trades", on two charts, and only its first tab (Data settings).
The Plot, Zones and Alert tabs are never opened. He says he will not go through every setting and points to the free template ([6:19](https://www.youtube.com/watch?v=A9EfGw52UvI&t=379s)).

| Big Trades, Data settings | 5-minute chart, [8:15](https://www.youtube.com/watch?v=A9EfGw52UvI&t=495s) / [9:16](https://www.youtube.com/watch?v=A9EfGw52UvI&t=556s) | 1-minute chart, [11:14](https://www.youtube.com/watch?v=A9EfGw52UvI&t=674s) |
|---|---|---|
| Chart area | Horizontal, 1 | Horizontal, 1 |
| Days to load | 10 | 10 |
| Input data | Aggregate trades | Aggregate trades |
| Filter mode | Manual | Manual |
| Automatic - Intensity | Low | Low |
| Manual - Filter Min. | **250** (also said) | **150** (also said) |
| Manual - Filter Max. | 0 | 0 |

He says only the two minimums. The other rows are seen, not explained (whether intensity matters in manual mode, or whether a maximum of 0 means "no maximum").

| Chart | Seen on screen | Indicators listed |
|---|---|---|
| Value migration | MNQ 60 m ([1:10](https://www.youtube.com/watch?v=A9EfGw52UvI&t=70s)) | List not opened |
| Auction framing, composite | MNQ 30 m ([3:06](https://www.youtube.com/watch?v=A9EfGw52UvI&t=186s)) | List not opened |
| Aggression | MNQ-202609, "10D - BT", 5 Minute ([7:25](https://www.youtube.com/watch?v=A9EfGw52UvI&t=445s)) | Price, Deep Trades, Big Trades, Deep Print, "DP: Vol,Multiple 1 D" ([8:08](https://www.youtube.com/watch?v=A9EfGw52UvI&t=488s)) |
| Execution | MNQ 1 m ([10:40](https://www.youtube.com/watch?v=A9EfGw52UvI&t=640s)) | Price, Deep Print, Deep Print, Big Trades, "DP: Vol,Multiple 1 D", Bar Poc ([11:12](https://www.youtube.com/watch?v=A9EfGw52UvI&t=672s)) |
| Execution, second version (experiment) | MNQ 5000 v, a second tab ([19:10](https://www.youtube.com/watch?v=A9EfGw52UvI&t=1150s)) | List not opened |
| Stream chart | MNQ-202609, "10D - BT", 5 Minute ([14:45](https://www.youtube.com/watch?v=A9EfGw52UvI&t=885s)) | List not opened |

Row height, measured off the scale, not said: about 1 point per row on the 5-minute delta profile ([13:08](https://www.youtube.com/watch?v=A9EfGw52UvI&t=788s)), about 0.5 point on the 1-minute footprint ([11:00](https://www.youtube.com/watch?v=A9EfGw52UvI&t=660s)).

## Rules and techniques

### Every chart answers one question
- **What:** Higher charts: where is business being done and how is value moving, which gives the location. Execution charts: is this location being accepted or rejected. Stream chart: where volume concentrates inside each 5-minute candle, the weekly profile, and where resting orders cluster.
- **Said:** [0:50](https://www.youtube.com/watch?v=A9EfGw52UvI&t=50s), [18:52](https://www.youtube.com/watch?v=A9EfGw52UvI&t=1132s)–[19:53](https://www.youtube.com/watch?v=A9EfGw52UvI&t=1193s)   **Shown:** the charts in turn; no list or slide.
- **How firm:** always.
- **Not said:** nothing missing.

### Value migration, read every morning
- **What:** A 60-minute chart with the candles hidden, showing one volume profile per RTH session and one per ETH session for the last 6–7 days. Before the open, decide whether value is moving higher, lower, or overlapping (consolidation), and note the overnight and prior-session value area high, value area low and POC.
- **Said:** [1:05](https://www.youtube.com/watch?v=A9EfGw52UvI&t=65s)–[1:52](https://www.youtube.com/watch?v=A9EfGw52UvI&t=112s), [18:07](https://www.youtube.com/watch?v=A9EfGw52UvI&t=1087s)–[18:37](https://www.youtube.com/watch?v=A9EfGw52UvI&t=1117s)   **Shown:** [1:10](https://www.youtube.com/watch?v=A9EfGw52UvI&t=70s) filled profiles are RTH, hollow ones ETH (he says so). Seen only: RTH has a yellow POC and white dashed value edges; ETH has a violet POC and green dashed value edges; green/violet bars sit on the left of each profile. [6:30](https://www.youtube.com/watch?v=A9EfGw52UvI&t=390s) same chart.
- **How firm:** every morning.
- **Not said:** the value area percentage, session start and end times, profile tick size, how much overlap counts as consolidation.

### Composite profile for the broad picture
- **What:** A second, zoomed-out chart built from DeepCharts' own "auction framing" template: one composite profile anchored on the right, white weekly profiles, and small RTH/ETH session profiles. It is his highest-timeframe view in the morning.
- **Said:** [3:02](https://www.youtube.com/watch?v=A9EfGw52UvI&t=182s)–[3:59](https://www.youtube.com/watch?v=A9EfGw52UvI&t=239s)   **Shown:** [3:06](https://www.youtube.com/watch?v=A9EfGw52UvI&t=186s) MNQ 30 m, dates from early August to 02/09; the blue part of the composite looks like its value area. His written outlook calls it the August composite ([4:16](https://www.youtube.com/watch?v=A9EfGw52UvI&t=256s)).
- **How firm:** every morning.
- **Not said:** the composite's exact start and end dates, when it is restarted, its value area percentage. No composite price is labelled on screen.

### A level is where two profile edges sit together
- **What:** He marks an area, not a line, where independent value edges nearly coincide. On 2 Sept: prior RTH value area high plus composite value area low, giving 29,177–29,217 as the "morning ceiling".
- **Said:** [4:06](https://www.youtube.com/watch?v=A9EfGw52UvI&t=246s)–[5:23](https://www.youtube.com/watch?v=A9EfGw52UvI&t=323s), [13:12](https://www.youtube.com/watch?v=A9EfGw52UvI&t=792s)   **Shown:** [4:53](https://www.youtube.com/watch?v=A9EfGw52UvI&t=293s) prior RTH value area high ≈29,195, inside the area. [5:35](https://www.youtube.com/watch?v=A9EfGw52UvI&t=335s) box labelled 29,217.25 to 29,181.25. [12:25](https://www.youtube.com/watch?v=A9EfGw52UvI&t=745s) box labelled 29,220.00 to 29,179.50.
- **How firm:** he maps many, not all, of his key morning levels this way; one worked example.
- **Not said:** how close the edges must be, which edge sets which side of the box, how far beyond it is a break.

### At the level: accept or reject
- **What:** Accepting above the area means price is back in composite value and above prior RTH value, so expansion towards higher prior value is open. Pushing in and failing means rotation or a return to where value was built in the prior RTH and overnight. He wants the decision to happen at the level and does not pre-decide it.
- **Said:** [4:16](https://www.youtube.com/watch?v=A9EfGw52UvI&t=256s)–[4:42](https://www.youtube.com/watch?v=A9EfGw52UvI&t=282s), [5:23](https://www.youtube.com/watch?v=A9EfGw52UvI&t=323s)–[6:19](https://www.youtube.com/watch?v=A9EfGw52UvI&t=379s)   **Shown:** [4:16](https://www.youtube.com/watch?v=A9EfGw52UvI&t=256s) the written plan for the day, both ways. Up: value built above 29,217 and held, then 29,300–29,320 (call wall and internal range highs). Down: failure at 29,176–29,217, then the HVL near 29,100, then 29,000 if price accepts below the HVL; the day's low so far was 28,927. A "Rotational" section starts below the visible part and is unreadable.
- **How firm:** always frames both outcomes; what follows each is only a possibility.
- **Not said:** what counts as acceptance: closes, minutes, or value actually built above.

### Gamma levels are in the plan, not in the talk
- **What:** The written outlook uses the call wall (29,300–29,320 area) and the HVL (29,095–29,100) as targets and decision points beside the profile levels.
- **Said:** nothing in this video about gamma.   **Shown:** [4:16](https://www.youtube.com/watch?v=A9EfGw52UvI&t=256s) the outlook; [19:10](https://www.youtube.com/watch?v=A9EfGw52UvI&t=1150s) a line at 29,095.50 on the 5000 v chart, which matches that HVL but carries no name.
- **How firm:** one example, seen only.
- **Not said:** all of it.

### 5-minute chart: is aggression rewarded?
- **What:** Each 5-minute candle carries its own delta profile. Look for delta clustering at the candle's extremes, then ask whether price progressed. He identifies absorption from the candle, its volume and its delta, not from an absorption indicator. Current RTH and ETH volume profiles are also on the chart.
- **Said:** [7:14](https://www.youtube.com/watch?v=A9EfGw52UvI&t=434s)–[8:03](https://www.youtube.com/watch?v=A9EfGw52UvI&t=483s), [9:37](https://www.youtube.com/watch?v=A9EfGw52UvI&t=577s)–[10:18](https://www.youtube.com/watch?v=A9EfGw52UvI&t=618s)   **Shown:** [7:45](https://www.youtube.com/watch?v=A9EfGw52UvI&t=465s) signed delta per price row, blue positive and red negative, bar length by size; candle body drawn as an outline.
- **How firm:** this is the chart's purpose. How to act on it is left to another video.
- **Not said:** how much delta is a cluster, how many rows are the "extreme", how far price must go to count as progress.

### Big trades: 250 on the 5-minute, 150 on the 1-minute, MNQ only
- **What:** Mark single aggregated trades of at least 250 MNQ contracts on the 5-minute chart and at least 150 on the 1-minute. The lower filter is there because the entry chart needs finer detail. The numbers are for micros; 250 on NQ would almost never print.
- **Said:** [8:12](https://www.youtube.com/watch?v=A9EfGw52UvI&t=492s)–[9:37](https://www.youtube.com/watch?v=A9EfGw52UvI&t=577s), [11:05](https://www.youtube.com/watch?v=A9EfGw52UvI&t=665s)–[11:42](https://www.youtube.com/watch?v=A9EfGw52UvI&t=702s)   **Shown:** settings table above. Bubbles agree with the filters: the smallest legible on the 5-minute is 252 ([7:25](https://www.youtube.com/watch?v=A9EfGw52UvI&t=445s)), and 163 shows on the 1-minute ([11:00](https://www.youtube.com/watch?v=A9EfGw52UvI&t=660s)).
- **How firm:** fixed settings; he got them from years of watching micros.
- **Not said:** an NQ equivalent, whether the filter changes by time of day, how fills are aggregated into one trade.

### Reads micros, not minis
- **What:** He reads order flow on MNQ, knowing others say to use NQ. The reason is familiarity with its numbers, not that it is better.
- **Said:** [8:16](https://www.youtube.com/watch?v=A9EfGw52UvI&t=496s)–[8:58](https://www.youtube.com/watch?v=A9EfGw52UvI&t=538s)   **Shown:** MNQ in every chart header.
- **How firm:** always, as a personal choice.
- **Not said:** nothing missing.

### 1-minute chart: where he executes
- **What:** Footprint with bid and ask, a delta profile and a marked POC in every 1-minute candle, big trades from 150, current RTH and prior ETH volume profiles, VWAP and its deviation bands. He watches where volume builds through each candle's POC, beside the delta.
- **Said:** [10:18](https://www.youtube.com/watch?v=A9EfGw52UvI&t=618s)–[11:58](https://www.youtube.com/watch?v=A9EfGw52UvI&t=718s)   **Shown:** [11:00](https://www.youtube.com/watch?v=A9EfGw52UvI&t=660s) two number columns per candle, POC row boxed in yellow; some numbers are bright, dim or blue, with no explanation. [10:50](https://www.youtube.com/watch?v=A9EfGw52UvI&t=650s) VWAP as a white line with two grey lines above it.
- **How firm:** usually, not always, the chart he executes on.
- **Not said:** VWAP anchor, band multiples, how he uses VWAP or the bands, what the number colours mean.

### Second execution chart, an experiment
- **What:** He is trying another version of the execution chart and promises only to describe the first.
- **Said:** [10:18](https://www.youtube.com/watch?v=A9EfGw52UvI&t=618s)–[10:34](https://www.youtube.com/watch?v=A9EfGw52UvI&t=634s)   **Shown:** [19:10](https://www.youtube.com/watch?v=A9EfGw52UvI&t=1150s) the tab "MNQ 5000 v", probably 5,000-contract volume bars, with the same VWAP, big trades and candle POC marks.
- **How firm:** experiment only.
- **Not said:** what the chart type is, its settings, or why he is trying it.

### Drop to the 1-minute only inside the location
- **What:** Watch the 5-minute and 1-minute side by side. Attention starts when price enters the mapped area; then use the 1-minute for one of his entry models.
- **Said:** [11:58](https://www.youtube.com/watch?v=A9EfGw52UvI&t=718s)–[12:40](https://www.youtube.com/watch?v=A9EfGw52UvI&t=760s), [13:49](https://www.youtube.com/watch?v=A9EfGw52UvI&t=829s)–[14:13](https://www.youtube.com/watch?v=A9EfGw52UvI&t=853s)   **Shown:** [12:25](https://www.youtube.com/watch?v=A9EfGw52UvI&t=745s) the box on the 5-minute chart, the 1-minute beside it.
- **How firm:** his typical screen and order of work.
- **Not said:** the entry models; he says they need a separate video.

### Short confirmation at a ceiling
- **What:** In order: (1) buyers rally into the mapped area; (2) buy-side big trades and positive delta appear at the candle extremes; (3) price makes no further progress; (4) sellers step in with strong negative delta and price leaves the area. Step 4 is the confirmation. Being at a premium supports the short.
- **Said:** [12:32](https://www.youtube.com/watch?v=A9EfGw52UvI&t=752s)–[13:57](https://www.youtube.com/watch?v=A9EfGw52UvI&t=837s)   **Shown:** [13:08](https://www.youtube.com/watch?v=A9EfGw52UvI&t=788s) buy bubbles 278 (07:25) and 567 (07:30), high ≈29,212 in the 07:35 candle, sell bubbles 256 (07:40) and 252 (07:45), the 07:45 candle leaves the area and the 07:50 candle prints 262, 674 and 360.
- **How firm:** one example, given as the confirmation he needs.
- **Not said:** any threshold; what he measures "premium" against; whether he waits for the 5-minute candle to close; the mirrored long.

### Stream chart: volume shape inside the 5-minute candle
- **What:** The same 5-minute candles with volume profiles instead of delta. Look for volume at the candle's extremes: P-shaped or b-shaped profiles, or low-volume nodes. Then go to the delta profiles to see who it was and whether it was really absorption.
- **Said:** [14:21](https://www.youtube.com/watch?v=A9EfGw52UvI&t=861s)–[15:07](https://www.youtube.com/watch?v=A9EfGw52UvI&t=907s)   **Shown:** [14:45](https://www.youtube.com/watch?v=A9EfGw52UvI&t=885s) violet profile and yellow POC mark per candle, big trades with the same bubbles as the other 5-minute chart, weekly profile on the right with POC at ≈29,150.
- **How firm:** always two steps, shape first and delta second.
- **Not said:** how to tell a P or b shape by number; what a low-volume node is used for.

### Resting orders as levels
- **What:** The order book is drawn as horizontal bars beside the weekly profile, in place of a heat map. Watch where large orders cluster and how they build as price moves. A large order may be filled, but may also be pulled.
- **Said:** [15:16](https://www.youtube.com/watch?v=A9EfGw52UvI&t=916s)–[16:15](https://www.youtube.com/watch?v=A9EfGw52UvI&t=975s)   **Shown:** [15:40](https://www.youtube.com/watch?v=A9EfGw52UvI&t=940s) the longest bar is at 29,100, as he says; no size is printed. Price was 29,133.25 and did not reach it on video.
- **How firm:** information, not a trigger.
- **Not said:** the order size that counts as large, depth range, what he does when price arrives.

### At least 20,000 MNQ contracts per 5-minute candle
- **What:** Under the stream chart are volume and delta per 5-minute candle. When volume per candle falls below 20,000 he treats participation as too low and usually does not want to trade. When candles stay in the 10,000–18,000 range, that is his sign that the day is basically over.
- **Said:** [16:15](https://www.youtube.com/watch?v=A9EfGw52UvI&t=975s)–[17:21](https://www.youtube.com/watch?v=A9EfGw52UvI&t=1041s)   **Shown:** the volume row (two rows: grey volume, coloured delta). [14:45](https://www.youtube.com/watch?v=A9EfGw52UvI&t=885s) 61K at 06:30; 25K, 27K, 29K, 21K, 25K, 28K for 07:25–07:50, the period of his short. [17:42](https://www.youtube.com/watch?v=A9EfGw52UvI&t=1062s) 24K at 08:10, then from 08:15 every candle is below 20K, except 08:45 at 20K.
- **How firm:** he calls it a simple rule of his, then softens it to a rough threshold he typically follows.
- **Not said:** whether one candle is enough or several are needed, whether it restarts after lunch, whether it also closes open trades. He admits the low numbers on screen may just be the lunch hour.

### Delta flips count only in location
- **What:** The delta row is used for exhaustion and for delta flips when price is at a mapped location, and to follow buyers' and sellers' aggression there. In the middle of a range or in chop he ignores it, because delta flips constantly.
- **Said:** [17:21](https://www.youtube.com/watch?v=A9EfGw52UvI&t=1041s)–[17:55](https://www.youtube.com/watch?v=A9EfGw52UvI&t=1075s)   **Shown:** [17:42](https://www.youtube.com/watch?v=A9EfGw52UvI&t=1062s) the sign alternates almost every candle: +1.4K, −1.2K, +1.3K, −1K, −1.4K, +128 from 08:15 to 08:40.
- **How firm:** always.
- **Not said:** how big a flip must be, what pattern is exhaustion.

### Context, location and confirmation together
- **What:** The day runs: outlook, then levels, then a check at the level whether a trade makes sense at all. He trades only when context, location and confirmation agree.
- **Said:** [18:37](https://www.youtube.com/watch?v=A9EfGw52UvI&t=1117s)–[18:52](https://www.youtube.com/watch?v=A9EfGw52UvI&t=1132s), [19:53](https://www.youtube.com/watch?v=A9EfGw52UvI&t=1193s)–[20:16](https://www.youtube.com/watch?v=A9EfGw52UvI&t=1216s)   **Shown:** nothing extra.
- **How firm:** always.
- **Not said:** a definition of context for a programmer.

## Trades shown
One, described afterwards on the chart. He says he took it that day on an evaluation account. No order, fill, stop or target is visible.

| When | Side | Level | What confirmed it | Entry | Stop | Target / exit | Result |
|---|---|---|---|---|---|---|---|
| 2 Sept 2026, ≈07:30–07:50 on the chart ([12:55](https://www.youtube.com/watch?v=A9EfGw52UvI&t=775s), [13:08](https://www.youtube.com/watch?v=A9EfGw52UvI&t=788s), [13:56](https://www.youtube.com/watch?v=A9EfGw52UvI&t=836s)) | Short | 29,177–29,220: composite value area low plus prior RTH value area high | Buy big trades 278 and 567 without progress above ≈29,212, then sell delta and price leaving the area | Not given | Not given | Not given | Not stated. The panel shows Daily P/L 1,512.00 $ and balance 51,512.00 $ ([7:06](https://www.youtube.com/watch?v=A9EfGw52UvI&t=426s)), not tied to this trade. After the rejection price fell to ≈29,106 by the 08:00 candle ([7:25](https://www.youtube.com/watch?v=A9EfGw52UvI&t=445s)) |

## Unclear or contradictory
- **The level has five versions.** Said: 29,177–29,217, later 29,177–29,220. Written: 29,176–29,217. Drawn: 29,181.25–29,217.25 and 29,179.50–29,220.00. The differences are a few points and he does not mention them. (The transcript's "29,27" at [5:15](https://www.youtube.com/watch?v=A9EfGw52UvI&t=315s) looks like a caption error for 29,217.)
- **The composite edge cannot be checked.** He says the composite value area low was next to the prior RTH high before the open and has since moved. Only the later state is shown, so the edge moves during the day; he does not say whether he keeps the morning value.
- **Volume rule against the clock.** By his rule the day went quiet from 08:15 on the chart (11:15 New York, if the clock is Pacific), well before lunch, but he partly explains the low numbers by the lunch hour.
- **More tests of the area.** Price came back into it around 08:25–08:30 (high ≈29,208) and 09:00–09:05 ([7:25](https://www.youtube.com/watch?v=A9EfGw52UvI&t=445s)). He does not say whether those were trades.
- **POC changes between charts.** Today's RTH POC is 29,180 on the 1-minute and 5-minute charts, but ≈29,145 on the 5000 v chart a little later ([19:10](https://www.youtube.com/watch?v=A9EfGw52UvI&t=1150s)). Not explained.
- **Order quantity.** The panel shows Qty 10 on the 1-minute chart and 20 on the 5000 v chart; he does not discuss size. An "OCO strategy" (SL/TP) switch is on, with no values readable.
- **Unread or never opened:** "Deep Trades" and "Deep Print" are never named or explained; "10D - BT" is not explained; settings of the profiles, VWAP, order book and statistics are not shown. Single delta numbers in the footprint rows are only partly legible.
- **Sponsor.** 1:59–3:02 is an advert for a prop firm; no rule in it. The workspace file is offered through his community; not opened.

## What was looked at
Whole transcript read, 0:00–end.

| From–to | On screen | Frames at |
|---|---|---|
| 0:00–1:05 | Two execution charts, intro | 0:05, 0:35, 1:00 |
| 1:05–1:59 | 60 m session profiles | 1:10, 1:35, 1:55 |
| 1:59–3:02 | Sponsor website | 2:05, 2:30, 2:55 |
| 3:02–4:50 | 30 m composite chart; written outlook at 4:16 | 3:06, 3:12, 3:30, 3:55, 4:05, 4:16, 4:24, 4:40 |
| 4:50–7:00 | 60 m and 30 m charts, box drawn, candles turned on, then the profiles again | 4:53, 5:10, 5:22, 5:35, 5:46, 6:06, 6:30, 6:55 |
| 7:00–10:20 | 5-minute delta chart, indicator list, Big Trades window | 7:06, 7:25, 7:45, 8:06, 8:08, 8:10, 8:12, 8:15, 8:25, 8:40, 8:53, 9:05, 9:16, 9:26, 9:35, 9:48, 10:00, 10:18 |
| 10:20–11:58 | 1-minute footprint, indicator list, Big Trades window | 10:25, 10:31, 10:40, 10:50, 11:00, 11:08, 11:10, 11:11, 11:12, 11:14, 11:19, 11:27, 11:35, 11:52 |
| 11:58–14:20 | 5-minute and 1-minute side by side, the short | 12:05, 12:15, 12:25, 12:35, 12:45, 12:55, 13:08, 13:20, 13:38, 13:56, 14:05, 14:15 |
| 14:20–17:55 | Stream chart: volume candles, weekly profile, order book, statistics | 14:26, 14:35, 14:45, 15:05, 15:25, 15:40, 16:05, 16:25, 16:42, 17:08, 17:30, 17:42, 17:50 |
| 17:55–21:05 | Recap over the execution charts, 5000 v tab, stream chart, sign-off | 18:10, 18:35, 18:44, 18:52, 19:00, 19:10, 19:25, 19:34, 19:45, 20:10, 20:35, 21:00 |
