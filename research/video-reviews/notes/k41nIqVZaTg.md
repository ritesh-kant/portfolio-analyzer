# How I Time Reversals Using Footprint Absorption (Most Accurate Entry Setup)
`k41nIqVZaTg` · 27:10 · uploaded 2025-04-01 · studied 0:00–end on 2026-12-23 · about 300 frames
Kind: teaching (one entry model, two replay examples; short platform promotion at 25:38–26:52)

Recorded 2025-03-26, about 11:38–12:06 on the PC clock. The charts are **market replay in ATAS**, not live trades. Order lines are drawn in the replay, 1 lot.
Chart times are UTC−7 and mark the **start** of a bar. New York time = chart + 2 h in example 1 (2 March 2025, before the clock change) and chart + 3 h in example 2 (25 March 2025).
Open, high, low, close and volume come from the chart header when his cursor is on the bar. The header rounds to whole points and volume to thousands. Values marked ≈ are read off the scale (±1 point). "Worked out" lines are mine, not his.

**Short version of his model:** key level → a candle closes with its point of control (POC) in the **wick** at the level, printed on the side of the traders who attacked → delta flips → limit order 1–2 points in front of that POC → stop just beyond that candle → at least 1:2.

## All numbers in one place

| Number | What it is | Spoken or only visible |
|---|---|---|
| 1 point | Distance of the order in front of the POC, whiteboard | spoken ([7:15](https://www.youtube.com/watch?v=k41nIqVZaTg&t=435s)) |
| 1–2 points | The same, example 1 | spoken ([14:12](https://www.youtube.com/watch?v=k41nIqVZaTg&t=852s)) |
| ≈2 points | The same, as finally placed in both examples | only visible ([14:26](https://www.youtube.com/watch?v=k41nIqVZaTg&t=866s), [20:20](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1220s)) |
| 2 points | Stop beyond the absorption candle's low, both examples | only visible ([15:00](https://www.youtube.com/watch?v=k41nIqVZaTg&t=900s), [20:54](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1254s)) |
| 1:2 | Minimum reward to risk | spoken ([10:41](https://www.youtube.com/watch?v=k41nIqVZaTg&t=641s)) |
| 80 % | How often a POC sits in the body; his rough figure | spoken ([5:58](https://www.youtube.com/watch?v=k41nIqVZaTg&t=358s)) |
| −915 → +156 | Delta flip, example 1; he calls it not massive, but big for the Asia session | both ([13:55](https://www.youtube.com/watch?v=k41nIqVZaTg&t=835s)) |
| −2K → +2K | Delta flip, example 2 (exact values never shown) | both ([19:44](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1184s)) |
| 5, 15, 3 minutes | Timeframes used for the pattern | both |

There is **no** number for: minimum delta, size of the flip, minimum volume, bid/ask ratio, stacked rows, wick length, how close price must be to the level, how long the order stays, or trading hours. None of the numbers above is presented as a tested threshold.

## Settings on screen
No indicator or settings window is opened. Visible only:

| Item | What is seen |
|---|---|
| Platform | ATAS replay; MNQH5 5 minute ([10:00](https://www.youtube.com/watch?v=k41nIqVZaTg&t=600s)), MNQM5 15 minute ([18:58](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1138s)), MNQM5 3 minute ([23:15](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1395s)) |
| Candle | Bid × ask footprint: bid left, ask right; blue frame up, red frame down. Zoomed out, only colours are left |
| Row size | Worked out: 1 row = 1 point (4 ticks). Not mentioned |
| POC mark | Boxed cell: orange on the bid, green on the ask. Worked out: always on the larger side of the busiest row |
| Bold white numbers | Some cells; probably an imbalance highlight. Never explained |
| Bottom table | Delta and volume per bar |

## Definitions, in his meaning

### Absorption
- **What:** Large resting orders take the aggressive market orders and price does not move much. Buyers hit the ask and price does not rise = **sell-side** absorption. Sellers hit the bid and price does not fall = **buy-side** absorption. Short form: one side attacks **and** fails; both parts are needed, and that is the trap.
- **Said:** [1:59](https://www.youtube.com/watch?v=k41nIqVZaTg&t=119s)–[3:18](https://www.youtube.com/watch?v=k41nIqVZaTg&t=198s), [9:16](https://www.youtube.com/watch?v=k41nIqVZaTg&t=556s)–[9:39](https://www.youtube.com/watch?v=k41nIqVZaTg&t=579s)   **Shown:** [3:24](https://www.youtube.com/watch?v=k41nIqVZaTg&t=204s) and [9:35](https://www.youtube.com/watch?v=k41nIqVZaTg&t=575s) slides with the same text.
- **How firm:** always as a definition. What follows depends on context: reversal, but also continuation or breakout.
- **Not said:** how much volume is aggressive, how little movement is "not moving".

### Exhaustion
- **What:** Not a separate idea here. He names it once together with absorption, as the same sign: buyers run out of steam, then price reverses.
- **Said:** [6:33](https://www.youtube.com/watch?v=k41nIqVZaTg&t=393s)–[6:51](https://www.youtube.com/watch?v=k41nIqVZaTg&t=411s)   **Shown:** [7:20](https://www.youtube.com/watch?v=k41nIqVZaTg&t=440s) the slide joins both words.
- **How firm:** mentioned in passing.
- **Not said:** any separate test (falling volume, falling delta).

### The turn
- **What:** The delta flip: control passes from the side that was absorbed to the other side.
- **Said:** [4:13](https://www.youtube.com/watch?v=k41nIqVZaTg&t=253s), [24:17](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1457s)–[24:41](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1481s)   **Shown:** [3:24](https://www.youtube.com/watch?v=k41nIqVZaTg&t=204s) point 5 of the list.
- **How firm:** wanted, see the rule below.
- **Not said:** a size.

### Point of control (of a candle)
- **What:** The price in one candle with the most volume. It is drawn on one side only, bid or ask.
- **Said:** [3:57](https://www.youtube.com/watch?v=k41nIqVZaTg&t=237s)–[4:13](https://www.youtube.com/watch?v=k41nIqVZaTg&t=253s), [5:10](https://www.youtube.com/watch?v=k41nIqVZaTg&t=310s)–[5:26](https://www.youtube.com/watch?v=k41nIqVZaTg&t=326s)   **Shown:** [4:52](https://www.youtube.com/watch?v=k41nIqVZaTg&t=292s) small boxes in the drawing.
- **How firm:** always.
- **Not said:** row size; what decides the side.

## Rules and techniques

### Absorption or a normal strong move?
- **What:** He separates them with four checks; he gives no delta or volume test.
  1. **Place:** at a key level. In the middle of nowhere it means little.
  2. **POC position:** outside the body, in the wick (above the body for a short, below for a long). Normally it is in the body.
  3. **POC side:** on the side of the attackers. Long: bid. Short: ask.
  4. **Failure:** price does not get through the level.
- **Wrong side:** short wanted but POC on the bid = buyers are not the aggressors, sellers already have control. Long wanted but POC on the ask = buyers are the aggressors, so it may not be absorption at all.
- **Said:** [3:25](https://www.youtube.com/watch?v=k41nIqVZaTg&t=205s)–[3:57](https://www.youtube.com/watch?v=k41nIqVZaTg&t=237s), [5:26](https://www.youtube.com/watch?v=k41nIqVZaTg&t=326s)–[6:33](https://www.youtube.com/watch?v=k41nIqVZaTg&t=393s), [7:48](https://www.youtube.com/watch?v=k41nIqVZaTg&t=468s)–[9:25](https://www.youtube.com/watch?v=k41nIqVZaTg&t=565s)   **Shown:** [9:20](https://www.youtube.com/watch?v=k41nIqVZaTg&t=560s) long and short setup side by side.
- **How firm:** level and correct side: always. Wick: what he looks for, called important.
- **Not said:** how far outside the body, how much bigger one side must be, how far price may go through the level.
- **Worked out:** the 17:10 bar of example 1 shows the contrast: delta −1K on 6K volume, but it closes at ≈20,897, near its low, with the POC in the body. He does not discuss it.

### Order of steps
- **What:** (1) Mark the key level. (2) Watch how price reacts as it reaches the level. (3) Look for one side that attacks and fails. (4) Wait for the candle to **close**, then check the POC. (5) Look for the delta flip. (6) Limit order at the pullback to the POC, stop beyond the absorption zone.
- **Said:** [3:25](https://www.youtube.com/watch?v=k41nIqVZaTg&t=205s)–[4:45](https://www.youtube.com/watch?v=k41nIqVZaTg&t=285s)   **Shown:** [3:24](https://www.youtube.com/watch?v=k41nIqVZaTg&t=204s) six-point list.
- **How firm:**

| Step | Required or optional |
|---|---|
| Key level | Required; without it the chance drops sharply ([24:10](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1450s)) |
| Candle closed | Required; the POC moves until then ([6:07](https://www.youtube.com/watch?v=k41nIqVZaTg&t=367s)) |
| POC in the wick, right side | Required in both examples |
| Delta flip | **Preferred, not required**: without it the entry is aggressive and less likely to work ([12:39](https://www.youtube.com/watch?v=k41nIqVZaTg&t=759s), [24:41](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1481s)) |
| Opposite-colour candle | Wanted with the flip ([13:21](https://www.youtube.com/watch?v=k41nIqVZaTg&t=801s)), not demanded in example 2 |
| Pullback to the POC | Required; no chasing, let the move go ([14:37](https://www.youtube.com/watch?v=k41nIqVZaTg&t=877s)) |
| Several absorption candles | Not required. His drawing has two in a row, the examples start from one |

- **Not said:** whether steps may be spread over several bars, and over how many.

### Key level
- **What:** His own levels, marked before the open: previous day high or low, fair value gaps (he likes these; higher timeframe or 5 minute), old equal highs that were broken. He combines the model with his normal strategy and never trades absorption alone.
- **Said:** [10:04](https://www.youtube.com/watch?v=k41nIqVZaTg&t=604s)–[10:34](https://www.youtube.com/watch?v=k41nIqVZaTg&t=634s), [18:53](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1133s), [24:56](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1496s)–[25:29](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1529s)   **Shown:** [10:12](https://www.youtube.com/watch?v=k41nIqVZaTg&t=612s), [18:58](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1138s).
- **How firm:** always.
- **Not said:** a list of valid levels, tolerance, whether a level can be used twice.

### Delta flip
- **What:** Delta of one candle is negative, then positive (long), with a big change; reverse for a short. Two versions:
  - Example 1: absorption candle still negative → wait for the **next** candle.
  - Example 2: absorption candle is already positive and the one before it negative → the flip is done, order at once.
- **Said:** [11:14](https://www.youtube.com/watch?v=k41nIqVZaTg&t=674s)–[11:36](https://www.youtube.com/watch?v=k41nIqVZaTg&t=696s), [13:21](https://www.youtube.com/watch?v=k41nIqVZaTg&t=801s)–[14:12](https://www.youtube.com/watch?v=k41nIqVZaTg&t=852s), [19:53](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1193s)–[20:15](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1215s)   **Shown:** [13:46](https://www.youtube.com/watch?v=k41nIqVZaTg&t=826s), [20:00](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1200s) bottom table.
- **How firm:** see the table above.
- **Not said:** a minimum; how it should scale with volume or session; how many bars he would wait.
- **Worked out:** the flips are small against volume: −915 is about 13 % of 7K, +156 about 4 % of 4K, ±2K about 2–3 % of 99K and 69K.

### Entry
- **What:** Limit order in front of the POC of the **absorption** candle, about 1–2 points on the near side, not exactly at the POC. Then wait for the retest.
- **Said:** [4:21](https://www.youtube.com/watch?v=k41nIqVZaTg&t=261s), [7:07](https://www.youtube.com/watch?v=k41nIqVZaTg&t=427s)–[7:31](https://www.youtube.com/watch?v=k41nIqVZaTg&t=451s), [14:12](https://www.youtube.com/watch?v=k41nIqVZaTg&t=852s)   **Shown:** [14:26](https://www.youtube.com/watch?v=k41nIqVZaTg&t=866s) 20,864 against POC ≈20,862; [20:20](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1220s) 20,375 against POC ≈20,373.
- **How firm:** always a limit on the pullback.
- **Not said:** when to cancel; what to do when price has already travelled far or nearly reached the target before the retest.

### Stop and invalidation
- **What:** Stop just beyond the absorption candle. If price breaks past that candle, the setup is invalid; it may still work, but he does not want to be in it. Before entry: if price breaks and inverts the fair value gap on the 5 minute, no trade.
- **Said:** [4:30](https://www.youtube.com/watch?v=k41nIqVZaTg&t=270s), [7:31](https://www.youtube.com/watch?v=k41nIqVZaTg&t=451s)–[7:54](https://www.youtube.com/watch?v=k41nIqVZaTg&t=474s), [12:02](https://www.youtube.com/watch?v=k41nIqVZaTg&t=722s), [15:08](https://www.youtube.com/watch?v=k41nIqVZaTg&t=908s)–[15:32](https://www.youtube.com/watch?v=k41nIqVZaTg&t=932s)   **Shown:** [15:00](https://www.youtube.com/watch?v=k41nIqVZaTg&t=900s), [20:54](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1254s), 2 points below the low each time.
- **How firm:** always.
- **Not said:** the distance as a rule; with several absorption candles, which one counts.

### Target
- **What:** At least 1:2. Alternatives: recent highs, another fair value gap, session highs. Example 1 uses exactly 1:2 to keep it simple, example 2 the London high.
- **Said:** [10:41](https://www.youtube.com/watch?v=k41nIqVZaTg&t=641s), [15:08](https://www.youtube.com/watch?v=k41nIqVZaTg&t=908s)–[15:49](https://www.youtube.com/watch?v=k41nIqVZaTg&t=949s), [20:52](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1252s)–[21:21](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1281s)   **Shown:** +$116 / −$58 and +$148 / −$28.
- **How firm:** 1:2 is the minimum; the rest is free.
- **Not said:** whether to skip a trade when a level stands before 1:2.

### Managing the open trade
- **What:** After entry, read each new candle's POC the same way.
  - POC above the body but on the **bid** (long trade): wrong side, ignore.
  - New candle with sellers absorbed (POC in the lower wick, bid): more confirmation; hold, adding at its retest is possible.
  - Buyers absorbed (POC in the upper wick, ask), here inside an opposite fair value gap: move the stop to break even or below the last candle where sellers were absorbed.
  - Lower timeframes may be used for the same reading.
- **Said:** [15:56](https://www.youtube.com/watch?v=k41nIqVZaTg&t=956s)–[17:09](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1029s), [17:58](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1078s)–[18:29](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1109s), [21:47](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1307s)–[22:10](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1330s)   **Shown:** [17:06](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1026s) stop at 20,879.
- **How firm:** optional ("if you want to").
- **Not said:** size of an add-on; which of the two stop places to prefer.

### No trade against the plan
- **What:** Absorption of buyers just above the watched long zone is not a short, because it would sell into the area of interest.
- **Said:** [11:36](https://www.youtube.com/watch?v=k41nIqVZaTg&t=696s)–[12:02](https://www.youtube.com/watch?v=k41nIqVZaTg&t=722s)   **Shown:** [11:45](https://www.youtube.com/watch?v=k41nIqVZaTg&t=705s) bars 17:20 and 17:25 with the POC above the body on the ask.
- **How firm:** clear for this case.
- **Not said:** minimum room to the next level.

### Limits he names
- **What:** Does not work every time; discretion is needed; fails when trading against the higher timeframe. The pattern appears all day on small timeframes, so only levels count. He recommends backtesting but shows no statistics.
- **Said:** [18:38](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1118s), [23:13](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1393s)–[24:17](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1457s), [25:29](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1529s)   **Shown:** 3-minute chart.
- **How firm:** always.
- **Not said:** hit rate, number of trades.

## Trades shown
Two replay trades, both winners and picked for that reason in his own words. Plus one drawing and four patterns he only points at.

| When | Side | Level | What confirmed it | Entry | Stop | Target / exit | Result |
|---|---|---|---|---|---|---|---|
| Example 1: MNQH5 5 minute, 2 March 2025, absorption bar 17:35 ([12:21](https://www.youtube.com/watch?v=k41nIqVZaTg&t=741s)) | Long | Bullish 5-minute fair value gap ≈20,786.5–20,877.5 from 28 Feb | 17:35: POC ≈20,862 in the lower wick, bid, delta −915. 17:40: blue, delta +156 | Limit 20,864 ([14:26](https://www.youtube.com/watch?v=k41nIqVZaTg&t=866s)), filled in the 18:00 bar ([14:58](https://www.youtube.com/watch?v=k41nIqVZaTg&t=898s)) | 20,835, later 20,867 for a moment, then 20,879 ([17:02](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1022s)) | 20,922, hit in the 18:45 bar ([17:13](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1033s)) | +58 points, +$116, 2R, about 45 minutes after the fill |
| Example 2: MNQM5 15 minute, 25 March 2025, absorption bar 06:45 = 09:45 New York ([19:52](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1192s)) | Long | 20,372, broken equal highs ([18:58](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1138s)) | 06:45: POC ≈20,373 in the lower wick, bid; delta +2K after −2K at 06:30 | Limit 20,375 ([20:20](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1220s)), filled in the 07:00 bar ([20:46](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1246s)) | 20,361, not moved | 20,449, above the London high of the 05:30 bar (≈20,448); hit in the 07:15 bar ([22:17](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1337s)) | +74 points, +$148 against $28 risk, ≈5.3R |
| Drawing ([7:20](https://www.youtube.com/watch?v=k41nIqVZaTg&t=440s)) | Short | "Key area" line | Two candles with the POC above the body on the ask; delta flip assumed | Just below the second POC, at the retest | Above both wicks | Free; drawn box ≈3.8R (worked out) | Drawn as a winner |
| 3 minute, 25 March, 06:48 ([23:46](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1426s)) | Long | Same 20,372 | POC ≈20,373 just below the body, bid; delta colour red, next bar blue | none given | none | none | Rises to ≈20,497 at 08:06 |
| 3 minute, 25 March, 08:03–08:09 ([23:57](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1437s)) | Short | None named | POC on the ask above the body at 08:03 (≈20,493) and 08:09 (≈20,490) | none | none | none | Falls to ≈20,417 around 09:33 |
| 3 minute, 25 March, 10:09 ([24:00](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1440s)) | Short | None named | POC ≈20,478 on the ask above the body | none | none | none | Falls to ≈20,401 at 10:27 |
| 3 minute, 25 March, 11:06 ([24:03](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1443s)) | Long | None named | POC ≈20,407 on the bid below the body | none | none | none | Rises to ≈20,457 within about 15 minutes |

**Failed examples: none.** He announces some ([9:48](https://www.youtube.com/watch?v=k41nIqVZaTg&t=588s)) but only says that they exist.

### Example 1, bar by bar (5 minute)

| Bar | Open | High | Low | Close | Volume | Delta | POC | Note |
|---|---|---|---|---|---|---|---|---|
| 17:15 | 20,898 | 20,904 | 20,851 | 20,876 | 10K | −299 | ≈20,875, **ask**, just below the body | First touch of the gap, 25-point wick. No signal for him, no comment |
| 17:20 | 20,876 | 20,893 | 20,874 | 20,883 | 4K | −77 | ≈20,887, ask, above the body | Buyers absorbed, no short |
| 17:25 | 20,884 | 20,891 | ≈20,876 | 20,882 | 3K | −169 | ≈20,889, ask, above the body | same |
| 17:30 | ≈20,882 | ≈20,891 | ≈20,863 | ≈20,883 | 4K | −8 | ≈20,883, ask, in the body | Long lower wick, no comment |
| **17:35** | 20,882 | 20,882 | 20,837 | 20,877 | 7K | −915 | ≈20,862, **bid**, in the wick; row ≈222 × 171 | **Absorption candle** |
| 17:40 | 20,877 | ≈20,896 | ≈20,872 | ≈20,888 | 4K | +156 | ≈20,886, ask, in the body | Delta flip, order placed after the close |
| 17:45 | 20,889 | 20,906 | 20,884 | 20,905 | 4K | +364 | ≈20,896, ask | Runs without him |
| 17:50 | 20,905 | ≈20,908 | ≈20,891 | ≈20,897 | 3K | −285 | ≈20,897, bid | |
| 17:55 | ≈20,897 | ≈20,901 | ≈20,873 | ≈20,885 | 3K | −414 | ≈20,887, ask | |
| **18:00** | 20,886 | ≈20,913 | 20,864 | ≈20,901 | 7K | +174 | ≈20,898, bid | **Fill**; at the fill delta was about −394 |
| 18:05 | 20,901 | 20,919 | 20,893 | 20,904 | 4K | +88 | ≈20,910, bid, above the body | Wrong side, ignored |
| 18:10 | 20,904 | ≈20,913 | ≈20,892 | ≈20,898 | 3K | −229 | ≈20,898, bid | |
| 18:15 | ≈20,898 | ≈20,899 | ≈20,882 | ≈20,895 | 3K | −45 | ≈20,889, bid, in the wick | Sellers absorbed again |
| 18:20 | 20,895 | 20,905 | 20,888 | 20,904 | 2K | +312 | ≈20,901, bid | Retest of ≈20,889 |
| 18:25 | 20,904 | ≈20,921 | 20,899 | ≈20,912 | 2K | +455 | ≈20,915, ask, above the body | Buyers absorbed; ends 1 point below the target; stop moved afterwards |
| 18:30 | 20,912 | ≈20,916 | 20,898 | 20,911 | 3K | −161 | ≈20,905, ask | |
| 18:35 | 20,912 | 20,915 | ≈20,890 | ≈20,902 | 3K | −469 | ≈20,900, bid | |
| 18:40 | 20,901 | ≈20,904 | ≈20,887 | ≈20,903 | 2K | −21 | ≈20,897, ask | |
| **18:45** | 20,903 | ≈20,929 | 20,895 | ≈20,924 | 3K | ≈+700 | ≈20,923 | **Target** |

- Worked out: the absorption candle has a range of 45 points, a body of 5 and a lower wick of 40. Its POC is about 15 points below the close and 25 above the low, so **not at the extreme**.
- Worked out: price first went ≈44 points above the order (1.5R), then came back 25 minutes after the start of the absorption bar. The low of the fill bar equals the limit price: a bare touch.
- Worked out: the gap had already been touched on 28 Feb (14:05 bar, low ≈20,868) and at 17:15 and 17:30. He does not mention it.
- The recording stops shortly after the target; what happened later is not shown.

### Example 2, bar by bar (15 minute)

| Bar | Open | High | Low | Close | Volume | Delta | POC | Note |
|---|---|---|---|---|---|---|---|---|
| 06:15 | 20,426 | 20,432 | 20,395 | 20,401 | 16K | −673 | ≈20,427, ask | |
| 06:30 | 20,402 | 20,429 | 20,369 | 20,394 | 99K | −2K | ≈20,405, bid, just above the body | Regular session opens; first touch of the level |
| **06:45** | 20,395 | 20,424 | 20,363 | 20,413 | 69K | **+2K** | ≈20,373, **bid**, in the lower wick; row 1K × ≈0.99K | **Absorption candle**, closes up |
| **07:00** | 20,414 | 20,445 | 20,371 | ≈20,426 | 78K | +4K | ≈20,413, ask | Up to 20,445 first, then down to the order: **fill** at about −1K delta |
| **07:15** | 20,425 | ≈20,455 | 20,416 | ≈20,454 | 52K | +2K | ≈20,431, ask | **Target** |
| 07:30 (unfinished) | 20,454 | 20,457 | ≈20,421 | ≈20,429 | 18K | −2K | ≈20,454, ask | |

- Worked out: range 61, body 18, lower wick 32. The low went 9 points **through** the level. The POC is 1 point above the level, 22 below the body and 10 above the low.
- Worked out: at the POC row bid and ask are almost equal, so the "right side" was decided by a very small margin.
- Worked out: before the fill, price came within 4 points of the later target.
- Afterwards the 3-minute chart shows ≈20,497 at 08:06, ≈20,401 at 10:27 and 20,518 near the end of the day ([23:15](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1395s)).

### The same moment on 3 minutes

| Bar | Open | High | Low | Close | Volume | Delta colour | POC |
|---|---|---|---|---|---|---|---|
| 06:48 | 20,388 | 20,392 | 20,363 | 20,376 | 19K | red | ≈20,373, bid, just below the body |
| 06:51 | 20,375 | 20,399 | 20,364 | 20,398 | 15K | blue | ≈20,380, ask |
| 07:03 | 20,381 | 20,406 | 20,371 | 20,403 | 16K | blue | ≈20,388, bid |

He only says that the same entry was possible. Worked out: after the 06:51 close, the next touch of ≈20,375 is the 07:03 bar.

## What a programmer would have to choose
1. **Delta flip:** minimum size, absolute or relative to volume; whether it is required at all; how many bars it may take. His own words allow "same candle", "next candle" and "none".
2. **POC side:** minimum margin between bid and ask. Example 2 passes with almost none.
3. **POC in the wick:** minimum distance to the body. His cases: ≈3 (3 minute), ≈15 and ≈22 points.
4. **Wick or body size:** no rule; he describes example 1 as long wick, small body.
5. **At the level:** how near, how deep through. Example 2 goes 9 points through; example 1 is inside a zone of ≈91 points.
6. **Failure:** how it is tested when the candle closes. In example 1 the close is only at the edge of the zone.
7. **Colour of the absorption candle:** red in example 1, blue in example 2, both in the drawing.
8. **Row size** for the POC: 1 point here, never mentioned.
9. **Order:** 1, 2 or 3 points in front of the POC; fill on a touch or a trade through; expiry; cancel when price ran far first.
10. **Which candle's POC** when there are several absorption candles.
11. **Stop distance** beyond the candle: 2 points shown, never said.
12. **Timeframe:** 3, 5 or 15 minutes; no rule for choosing.
13. **Fair value gap:** no definition given; the drawn box fits the usual three-candle gap (high of 13:45 to low of 13:55).
14. **Hours, size, daily limit, higher-timeframe filter:** nothing usable.

## Unclear or contradictory
- **Which POC to use.** Spoken: the previous candle's ([4:30](https://www.youtube.com/watch?v=k41nIqVZaTg&t=270s)). Slide: the confirming candle's ([3:24](https://www.youtube.com/watch?v=k41nIqVZaTg&t=204s)). In example 1 the confirming candle would be 17:40 (POC ≈20,886), but he uses the absorption candle (≈20,862).
- **Is the flip needed?** He tells viewers to make sure of it ([24:17](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1457s)) and then says it can be ignored at a lower chance ([24:41](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1481s)).
- **Sellers aggressive with positive delta.** In example 2 the absorption candle has +2K delta. Only the POC side says that sellers attacked.
- **Wick or body.** Spoken: the POC must be outside the body. Slide: near the top of the wicks **or bodies** ([7:20](https://www.youtube.com/watch?v=k41nIqVZaTg&t=440s)).
- **Names change.** At first the name follows the passive side (sell-side absorption = sellers absorb). Later "seller absorption" means that sellers **are** absorbed ([16:37](https://www.youtube.com/watch?v=k41nIqVZaTg&t=997s), [18:22](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1102s)).
- **Order price.** In example 1 he first parks the order at 20,865, about 3 points in front ([12:57](https://www.youtube.com/watch?v=k41nIqVZaTg&t=777s)), and places it at 20,864 after the flip.
- **Equal highs.** The line at 20,372 is not an exact high: wicks reach ≈20,381, ≈20,392 and ≈20,410 on 24 March. He does not explain where he puts it.
- **"This fair value gap on the way down"** ([16:47](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1007s)) is not drawn. Worked out: probably ≈20,904–20,923, between the 17:05 low and the 17:15 high.
- **25 points for 1:2** in example 2 ([20:59](https://www.youtube.com/watch?v=k41nIqVZaTg&t=1259s)). With 14 points of risk it would be 28; he says "about".
- **Not readable or not shown:** exact deltas behind "1K", "2K" and "4K"; the first digits of the bid number in the 17:35 POC row (≈222); single digits in many rows; delta of the 18:45 bar (≈+700); deltas on the 3-minute chart (colours only); all platform settings.

## What was looked at
Whole transcript read, 0:00–end.

| From–to | On screen | Frames at |
|---|---|---|
| 0:00–1:53 | Face, stock clips, title words | 0:00, then every 10 s to 1:40, 1:48, 1:52 |
| 1:53–4:46 | Whiteboard: definition and six-point list | 2:00, 2:12, 2:24, 2:36, 2:50, 3:02, 3:15, 3:24, 3:25, 3:35, 3:45, 3:55, 4:05, 4:15, 4:24, 4:32, 4:40, 4:46 |
| 4:46–7:52 | Whiteboard: drawn short example | 4:52, 5:00, 5:10, 5:20, 5:32, 5:42, 5:52, 6:05, 6:20, 6:35, 6:50, then every 10 s to 7:50 |
| 7:52–9:56 | Whiteboard: long and short setup, wrong side | every 10 s from 8:00 to 9:50, plus 9:35, 9:55 |
| 9:56–12:15 | MNQH5 5 minute, price comes into the gap | 9:57, 10:00, 10:12, then every 9 s from 10:06 to 12:12, plus 11:12, 11:30, 11:40, 11:45, 11:51, 12:08 |
| 12:15–14:25 | Absorption candle, first order, delta flip | every 9 s from 12:21 to 13:51, plus 12:28, 13:00, 13:04, 13:08, 13:12, 13:18, 13:21, 13:30, 13:36, 13:46, 13:52, then every 5 s from 13:55 |
| 14:25–15:50 | Order, fill, stop and target | every 5 s to 15:30, plus 14:26, 14:48, 14:54, 14:58, 15:03, 15:36, 15:42, 15:48 |
| 15:50–17:15 | Managing the trade, target | every 6 s from 15:54 to 17:12, plus 15:58, 16:10, 16:22, 16:32, 16:44, 17:02, 17:09, 17:13 |
| 17:15–18:50 | Recap of example 1 | every 10 s from 17:20 to 18:40, plus 18:46, 18:48 |
| 18:50–20:42 | MNQM5 15 minute: level, absorption candle, order | 18:53, 18:58, 19:03, 19:04, 19:08, 19:10, 19:13, 19:16, 19:18, 19:23, then every 7 s from 19:30 to 20:40, plus 19:46, 19:52, 20:00, 20:20 |
| 20:42–22:21 | Fill, stop, target reached | every 7 s from 20:47 to 21:50, plus 20:46, 21:05, 21:40, 21:58, 22:06, 22:11, 22:16, 22:17, 22:21 |
| 22:21–23:08 | Recap of example 2 | 22:22, 22:30, 22:40, 22:44, 22:50, 22:55, 23:00, 23:05–23:08 each second |
| 23:08–24:10 | MNQM5 3 minute, further patterns | 23:10, 23:15, 23:20, 23:28, 23:32, 23:38, 23:40–23:50 about each second, 23:51, 23:54, 23:56, 23:57, 24:00, 24:02, 24:03, 24:06, 24:08 |
| 24:10–27:10 | Same chart, summary, platform promotion, goodbye | 24:16, 24:24, 24:32, 24:40, then every 10 s from 24:50 to 26:00, 26:15, 26:30, 26:40, then every 5 s from 26:45 to 27:00, 27:03, 27:06, 27:08, 27:09 |
