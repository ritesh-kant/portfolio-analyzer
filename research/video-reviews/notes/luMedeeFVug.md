# How I Use Gamma and Gex Levels in Futures Trading
`luMedeeFVug` · 35:41 (player) · uploaded 2026-04-15 · studied 0:00–end on 2026-12-23 · 267 frames
Kind: teaching (slides 0:24–23:47, then the gamma page and one past day; sponsor segment 1:41–2:46; affiliate offer for the gamma platform 34:05–34:52). One own trade is described afterwards, not shown live.

**In one line:** gamma tells him what kind of day to prepare for (positive = compression and rotation, negative = expansion) and where to pay attention; it never triggers an entry, and when order flow says something else, order flow wins. **He gives no threshold for anything**: not for level width, strike size, stacking, or acceptance.

Instrument: NASDAQ futures (NQ), with gamma taken from QQQ options. Example day: Friday 10 April 2026, recorded the day after.
Times: his NQ chart runs on UTC-7, so 06:30 there is the 09:30 New York open. NY = New York time. The gamma page shows New York time.
Values marked ≈ are measured off the frame by me. "Shown" means on screen only, unless "Said" covers it too. GEX = gamma exposure, DEX = delta exposure, OI = open interest, 0 DTE = options expiring that day, HVL = the level he treats as the gamma flip.

## Open questions, answered or not

| Question | What this video gives | Measurable? |
|---|---|---|
| Source | Tanuki Trade, "GEX Live" table and chart, "Net GEX", QQQ selected, levels printed as NQ prices | **Yes, on screen.** He names the platform and QQQ / NQ |
| Which expiry | Never said. On screen the nearest one: 0 DTE on Friday 10 April; on the Saturday, Monday 13 April (slot "0", 2 days away) | **Only on screen.** Orally just "short-dated, near the money" |
| Fixed before the open or followed | He plans on the pre-open picture, keeps the page open all day, and says positioning keeps changing. On Friday the second call wall later became the call wall | **Partly.** No rule for when a moved level replaces the drawn one |
| Width of a level | Never said. He draws a single line per strike | **No.** Strikes are ≈40–45 NQ points apart on the page |
| How large or thin gamma must be | "Dead" = little OI or volume behind it; "active" = a real node with volume or OI | **No number** |
| Transition levels (cTrans, pTrans) | Never mentioned. They stand on the page, and its text explains one zone | **He gives no use.** See "Transition levels" |
| Secondary walls | C2 (second call wall) was the level of his trade, because it sat close to price and later became the call wall. C3–C6, P2–P6 are not discussed | **One example** |
| Effect on entry | Filters the type: fewer breakout trades, more fade / rotation in positive gamma. The trigger stays order flow | **Direction yes, number no** |
| Effect on stop | Only "more ready to trail" in positive gamma. Initial stop never mentioned | **No** |
| Effect on target / holding | Positive: take profit sooner. Negative: hold longer | **Direction yes, number no** |
| Gamma against order flow | Order flow wins | **Yes** |
| Gamma against higher-timeframe bias | **Not answered.** On the example day he wrote that he had no long or short bias | **No** |

## Rules and techniques

### Gamma is context, not a signal
- **What:** Gamma classifies the environment and shows where a response is more likely. It does not replace structure, location or order flow, and no trade is taken because price touches a gamma level.
- **Said:** [1:14](https://www.youtube.com/watch?v=luMedeeFVug&t=74s)–[1:37](https://www.youtube.com/watch?v=luMedeeFVug&t=97s), [4:06](https://www.youtube.com/watch?v=luMedeeFVug&t=246s)–[4:44](https://www.youtube.com/watch?v=luMedeeFVug&t=284s), [19:50](https://www.youtube.com/watch?v=luMedeeFVug&t=1190s)–[20:14](https://www.youtube.com/watch?v=luMedeeFVug&t=1214s)   **Shown:** [4:40](https://www.youtube.com/watch?v=luMedeeFVug&t=280s) slide; [19:50](https://www.youtube.com/watch?v=luMedeeFVug&t=1190s) slide: dealer map → price at location → footprint, and no confirmation means no trade from gamma alone.
- **How firm:** always; the slide calls it non-negotiable.
- **Not said:** nothing missing for the principle itself.

### Place in the stack
- **What:** The order every morning: higher-timeframe structure (bias, road map) → session context and location → gamma → order flow / footprint as the last confirmation. Footprint is only looked at once price nears an area he had already chosen.
- **Said:** [21:17](https://www.youtube.com/watch?v=luMedeeFVug&t=1277s)–[21:59](https://www.youtube.com/watch?v=luMedeeFVug&t=1319s)   **Shown:** [21:20](https://www.youtube.com/watch?v=luMedeeFVug&t=1280s) slide with the same four layers.
- **How firm:** always ("typically" for the morning order).
- **Not said:** whether gamma may add a trade location that structure did not give.

### Four steps with gamma
- **What:**
  1. Classify the session: positive or negative, compression or expansion.
  2. Mark where dealer hedging may matter: walls, flip line, dense strikes.
  3. Frame the behaviour: mean reversion or breakout.
  4. Decide where to pay attention, so he is ready at the obvious zones.
- **Said:** [20:04](https://www.youtube.com/watch?v=luMedeeFVug&t=1204s)–[20:44](https://www.youtube.com/watch?v=luMedeeFVug&t=1244s)   **Shown:** [20:20](https://www.youtube.com/watch?v=luMedeeFVug&t=1220s) slide, same steps.
- **How firm:** always.
- **Not said:** what makes a strike dense; how to classify when price sits near the flip.

### Positive gamma: expect compression
- **What:** Dealers hedge against price (sell rises, buy dips), which dampens moves. Expect a tight range, two-way trade, rotation around strong strikes. Trends can still happen.
- **Said:** [8:38](https://www.youtube.com/watch?v=luMedeeFVug&t=518s)–[9:17](https://www.youtube.com/watch?v=luMedeeFVug&t=557s), [9:32](https://www.youtube.com/watch?v=luMedeeFVug&t=572s)–[9:48](https://www.youtube.com/watch?v=luMedeeFVug&t=588s), [10:19](https://www.youtube.com/watch?v=luMedeeFVug&t=619s)–[10:34](https://www.youtube.com/watch?v=luMedeeFVug&t=634s)   **Shown:** [8:40](https://www.youtube.com/watch?v=luMedeeFVug&t=520s), [10:20](https://www.youtube.com/watch?v=luMedeeFVug&t=620s) slides.
- **How firm:** a tendency; probabilistic, "not a guarantee".
- **Not said:** a test for "positive". His written outlook for the example day ties it to **price above the HVL** ([27:36](https://www.youtube.com/watch?v=luMedeeFVug&t=1656s), shown). No range size in points for compression.

### Negative gamma: expect expansion
- **What:** Hedging goes with price and can amplify moves. Expect faster, cleaner directional travel and ranges that break more easily.
- **Said:** [9:08](https://www.youtube.com/watch?v=luMedeeFVug&t=548s)–[9:56](https://www.youtube.com/watch?v=luMedeeFVug&t=596s), [10:26](https://www.youtube.com/watch?v=luMedeeFVug&t=626s)–[10:42](https://www.youtube.com/watch?v=luMedeeFVug&t=642s)   **Shown:** [8:55](https://www.youtube.com/watch?v=luMedeeFVug&t=535s) slide: higher potential, not a guaranteed trend day.
- **How firm:** a tendency. No negative-gamma day is shown.
- **Not said:** any measure of expansion.

### Dead and active gamma
- **What:** Dead: a strike on the board with thin OI or volume and no relevance to the session; price may drift through it. Active: a real gamma node **plus** real interest (volume, OI) at the same strike; watch it for a reaction, two-way trade or a decision. Active means worth watching, not proven. Real size gets attention first.
- **Said:** [12:00](https://www.youtube.com/watch?v=luMedeeFVug&t=720s)–[13:53](https://www.youtube.com/watch?v=luMedeeFVug&t=833s); price running straight through a big node means the auction never engaged there, [22:28](https://www.youtube.com/watch?v=luMedeeFVug&t=1348s)–[22:47](https://www.youtube.com/watch?v=luMedeeFVug&t=1367s)   **Shown:** [12:30](https://www.youtube.com/watch?v=luMedeeFVug&t=750s), [13:45](https://www.youtube.com/watch?v=luMedeeFVug&t=825s) slides.
- **How firm:** always as an idea; he says the words are his own, not options vocabulary.
- **Not said:** any size, share of the largest node, or volume figure; whether both volume and OI are needed. The slide promises to separate dead from active on the live page, but the walkthrough never does ([23:12](https://www.youtube.com/watch?v=luMedeeFVug&t=1392s)).

### Call wall, put wall, flip
- **What:** Call wall (C1): largest call-side reference above; can act as a magnet, as friction, or as a place where going higher costs more. Watch for failed continuation or acceptance. Put wall (P1): the mirror below. HVL / flip: a likely border between regimes, not a switch that decides the day. All are reference zones; price can go through, retest or ignore them.
- **Said:** [13:57](https://www.youtube.com/watch?v=luMedeeFVug&t=837s)–[16:33](https://www.youtube.com/watch?v=luMedeeFVug&t=993s), on the page [24:07](https://www.youtube.com/watch?v=luMedeeFVug&t=1447s)–[24:31](https://www.youtube.com/watch?v=luMedeeFVug&t=1471s)   **Shown:** [15:55](https://www.youtube.com/watch?v=luMedeeFVug&t=955s), [16:25](https://www.youtube.com/watch?v=luMedeeFVug&t=985s) slides.
- **How firm:** always as reference zones, never automatic support or resistance.
- **Not said:** width in points, how acceptance is recognised. He calls the HVL both "gamma flip" and "high volume line".

### Reaction or decision
- **What:** Reaction: quick, clean response (rejection, continuation, acceptance). Decision: slower work at the level, chop, several tests, absorption, then a result. Which one it is **cannot be known in advance**; pace, participation and follow-through show it. The more that lines up at a level, the likelier the decision type.
- **Said:** [16:23](https://www.youtube.com/watch?v=luMedeeFVug&t=983s)–[17:40](https://www.youtube.com/watch?v=luMedeeFVug&t=1060s), [18:19](https://www.youtube.com/watch?v=luMedeeFVug&t=1099s)–[19:42](https://www.youtube.com/watch?v=luMedeeFVug&t=1182s)   **Shown:** [17:05](https://www.youtube.com/watch?v=luMedeeFVug&t=1025s) slide, what can stack: prior highs / lows, session structure or balance edge, gamma level, options data at the same strike.
- **How firm:** always observed, never declared beforehand.
- **Not said:** time, number of tests or distance separating the two.

### Stacked level
- **What:** One strike or zone with several option measures: wall, highest absolute gamma, heaviest call OI, heaviest put volume, largest net put or call flow. Stacking gives heavier context, not an outcome.
- **Said:** [17:40](https://www.youtube.com/watch?v=luMedeeFVug&t=1060s)–[18:19](https://www.youtube.com/watch?v=luMedeeFVug&t=1099s), [25:05](https://www.youtube.com/watch?v=luMedeeFVug&t=1505s)–[26:05](https://www.youtube.com/watch?v=luMedeeFVug&t=1565s), [27:50](https://www.youtube.com/watch?v=luMedeeFVug&t=1670s)–[28:06](https://www.youtube.com/watch?v=luMedeeFVug&t=1686s)
- **Shown:** two real examples.
  - 25,240 on the 13 April expiry: **5 tags** (C2, Ab1, COI, PV, D+), graded "5x, exceptional confluence" by the page ([25:48](https://www.youtube.com/watch?v=luMedeeFVug&t=1548s)).
  - 25,450 on 10 April: **4 tags** (C1, Ab2, nCOI, COI) ([27:45](https://www.youtube.com/watch?v=luMedeeFVug&t=1665s)).
- **How firm:** always as weight.
- **Not said:** a minimum number of tags. The fewest he calls stacked is the 4 at 25,450; his written outlook lists only two of them, call wall and net call OI ([27:36](https://www.youtube.com/watch?v=luMedeeFVug&t=1656s)).

### Levels change during the day
- **What:** Gamma and dealer positions change through the session. He keeps the chart open and watches the levels all day. On the example day the second call wall later turned into the call wall, and he watched it as such.
- **Said:** [24:31](https://www.youtube.com/watch?v=luMedeeFVug&t=1471s)–[25:13](https://www.youtube.com/watch?v=luMedeeFVug&t=1513s), [29:13](https://www.youtube.com/watch?v=luMedeeFVug&t=1753s)–[29:30](https://www.youtube.com/watch?v=luMedeeFVug&t=1770s), [29:45](https://www.youtube.com/watch?v=luMedeeFVug&t=1785s)–[29:53](https://www.youtube.com/watch?v=luMedeeFVug&t=1793s)   **Shown:** the page says it updates every minute on weekdays, 6:40 AM–4:00 PM ET on the table ([23:50](https://www.youtube.com/watch?v=luMedeeFVug&t=1430s)) and 6:30 AM–4:00 PM ET on the chart ([25:15](https://www.youtube.com/watch?v=luMedeeFVug&t=1515s)). The later picture of Friday, with the wall at the new strike, is **not shown**.
- **How firm:** always that they change; one example of using it.
- **Not said:** when the change came, whether an old level stays on the chart, what happens if the regime itself flips. In the example only the **rank** changed; the strike he had drawn stayed where it was.

### Positive gamma filters breakouts
- **What:** When the environment says compression, be less willing to take breakouts, distrust them, and lean to rotation: a failed push through a level, back into the range.
- **Said:** [30:10](https://www.youtube.com/watch?v=luMedeeFVug&t=1810s)–[32:06](https://www.youtube.com/watch?v=luMedeeFVug&t=1926s), [32:36](https://www.youtube.com/watch?v=luMedeeFVug&t=1956s)–[33:08](https://www.youtube.com/watch?v=luMedeeFVug&t=1988s)   **Shown:** [31:20](https://www.youtube.com/watch?v=luMedeeFVug&t=1880s), [31:26](https://www.youtube.com/watch?v=luMedeeFVug&t=1886s) he points at the attempts to trade the edges of the range.
- **How firm:** "less likely" to take them, not a ban.
- **Not said:** what would make a breakout in positive gamma acceptable, other than acceptance above the wall (next item).

### At the call wall: absorption or acceptance
- **What:** Buyers push into the wall without result → possible rejection and rotation back into the range. Acceptance above it → a delayed expansion becomes possible.
- **Said:** [28:23](https://www.youtube.com/watch?v=luMedeeFVug&t=1703s)–[29:06](https://www.youtube.com/watch?v=luMedeeFVug&t=1746s)   **Shown:** [27:36](https://www.youtube.com/watch?v=luMedeeFVug&t=1656s) his written outlook says the same and calls the area high-friction, not a clean magnet.
- **How firm:** "potential" for both.
- **Not said:** definition of acceptance or absorption. For what the chart did, see "Measured".

### Gamma changes how long he holds
- **What:** Positive gamma: take profit sooner, be readier to trail the stop. Negative gamma: more willing to let the trade breathe and run.
- **Said:** [33:08](https://www.youtube.com/watch?v=luMedeeFVug&t=1988s)–[34:05](https://www.youtube.com/watch?v=luMedeeFVug&t=2045s)   **Shown:** only the chart of the example day.
- **How firm:** "more inclined", both ways.
- **Not said:** points, reward to risk, partial or full exit, how he trails, where the first stop goes.

### Order flow beats gamma
- **What:** Footprint and tape confirm or veto the gamma map. If they disagree, he trades the tape and does not defend a level.
- **Said:** [20:44](https://www.youtube.com/watch?v=luMedeeFVug&t=1244s)–[21:14](https://www.youtube.com/watch?v=luMedeeFVug&t=1274s), [22:47](https://www.youtube.com/watch?v=luMedeeFVug&t=1367s)–[23:03](https://www.youtube.com/watch?v=luMedeeFVug&t=1383s)   **Shown:** [20:50](https://www.youtube.com/watch?v=luMedeeFVug&t=1250s), [22:50](https://www.youtube.com/watch?v=luMedeeFVug&t=1370s) slides.
- **How firm:** always.
- **Not said:** any order-flow number. What to do when gamma and the higher-timeframe **bias** disagree is not covered.

### Mistakes he lists
- **What:** Using gamma levels as automatic support / resistance; treating every strike cluster as equally live; chasing dead strikes; letting gamma override price, location or footprint. Only on the slide: building a heavier dashboard instead of better execution.
- **Said:** [22:06](https://www.youtube.com/watch?v=luMedeeFVug&t=1326s)–[22:55](https://www.youtube.com/watch?v=luMedeeFVug&t=1375s)   **Shown:** [22:20](https://www.youtube.com/watch?v=luMedeeFVug&t=1340s).
- **How firm:** always. **Not said:** nothing missing.

## What the gamma page shows

### Settings
"Net GEX" with the preset name "Daytrader", QQQ selected, "Key only" switched on, a single expiry selected (box marked in blue). Other columns: Net DEX, Abs GEX, Net Volume ([24:00](https://www.youtube.com/watch?v=luMedeeFVug&t=1440s)). He says absolute GEX and net volume per level are important to note, without saying how ([23:58](https://www.youtube.com/watch?v=luMedeeFVug&t=1438s)). A small line on the page says every level is computed from the visible gamma range **of the selected expiry** ([25:48](https://www.youtube.com/watch?v=luMedeeFVug&t=1548s)). The settings windows are never opened.

### Tags (the page's own text, [25:48](https://www.youtube.com/watch?v=luMedeeFVug&t=1548s))

| Tag | Meaning |
|---|---|
| C2 | Second-highest positive net GEX. The green bars confirm the ranking by size from C1 to C6 |
| Ab1 | Strike with the most total gamma, calls plus puts |
| COI | Highest call open interest |
| PV | Highest put volume of the session; **before 9:30 ET these are the previous day's values** |
| D+ | Highest positive net **delta** exposure. He reads it out as a net "deck" strike |
| nCOI, nCV, CV, nPV, POI, AbOI, D−, Ab2, Ab3 | On the page, not explained there. He names nCOI as net call OI |

### Transition levels
He never says cTrans or pTrans. What the page shows:

| Day | Price | cTrans | HVL | pTrans | Page label |
|---|---|---|---|---|---|
| 10 April, pre-open ([27:45](https://www.youtube.com/watch?v=luMedeeFVug&t=1665s)) | 25,321.28 | ≈25,240 | 25,115 | ≈25,035 = put wall | Above HVL, beyond cTrans: "Positive Gamma" |
| 11 April, for 13 April ([23:50](https://www.youtube.com/watch?v=luMedeeFVug&t=1430s)) | 25,282.28 | 25,570 = C3 | 25,115 | 25,035 = put wall | Above HVL, below cTrans: "Positive Transition" |

The page describes the stretch from HVL to cTrans (25,115–25,570) as weakly positive: price may stay fairly compressed there, and a move below the HVL enters negative gamma with stronger amplification ([25:48](https://www.youtube.com/watch?v=luMedeeFVug&t=1548s)). **This is the vendor's text, not his rule.** The lower zone is not opened.

### Sizes that happen to be visible
Values appear where his pointer rests on the 13 April table; he does not comment on them, so they are **no threshold**.

| Strike | Net GEX | Abs GEX | Frame |
|---|---|---|---|
| 25,240 (C2) | 5.44M | 13.38M | [24:09](https://www.youtube.com/watch?v=luMedeeFVug&t=1449s) |
| 25,615 (no tag) | 1.12M | 1.12M | [24:00](https://www.youtube.com/watch?v=luMedeeFVug&t=1440s) |
| 25,075 (no tag) | 613.25K | 6.44M | [24:24](https://www.youtube.com/watch?v=luMedeeFVug&t=1464s) |
| 24,785 (no tag) | negative, tens of thousands; first digit unreadable at 24:03 | 1.34M | [24:03](https://www.youtube.com/watch?v=luMedeeFVug&t=1443s) |

By bar length: C1 ≈6.3M, and the smallest bar with a C tag (C6) ≈54% of C1. On Friday C2 was ≈44% of C1 ([29:28](https://www.youtube.com/watch?v=luMedeeFVug&t=1768s)). Net GEX of the whole expiry: 155.51M on Friday (0 DTE), 20.80M for 13 April.

## The example day, 10 April 2026

### Outlook written before the open ([27:36](https://www.youtube.com/watch?v=luMedeeFVug&t=1656s))
Posted at 5:54 AM his time (08:54 NY), after the 08:30 CPI release. He reads out the gamma half; the first half is only on screen.
- No long or short bias; the first moves after the open decide.
- Lower: momentum out of the range of the CPI candle → pre-market low, then 25,200. The low is written as 24,261; the chart has it at ≈25,264, so probably a typing error.
- Higher: through the CPI high and 25,386 → final draw 25,450–25,467.
- He watches how price reacts at the two ends of the CPI candle on the **5-minute** chart.
- Gamma: positive, above the HVL, so compression is the baseline. Stacked decision zone around 25,450. Failure to accept above it → back into the range.

### Levels

| Level | Price | Frame |
|---|---|---|
| C3 / **C1 call wall** / C4 | ≈25,490 / **25,450** / ≈25,405 | [27:45](https://www.youtube.com/watch?v=luMedeeFVug&t=1665s) |
| **C2, later the call wall** | he says and draws **25,360**; the page line is at ≈25,365 | [29:28](https://www.youtube.com/watch?v=luMedeeFVug&t=1768s) |
| C5 | ≈25,325 | [29:28](https://www.youtube.com/watch?v=luMedeeFVug&t=1768s) |
| cTrans / Ab3 | ≈25,240 / ≈25,160 | [27:45](https://www.youtube.com/watch?v=luMedeeFVug&t=1665s) |
| **HVL** / **put wall** (with pTrans) | **25,115** / **25,035** | same |
| P3 / stacked put strike (POI, AbOI, nPV, D+) | ≈24,950 / ≈24,825 | same |

### Measured
5-minute candles, times NY. Scale taken from his two lines (25,450 and 25,360); the price axis itself is not in the picture. Frames [30:26](https://www.youtube.com/watch?v=luMedeeFVug&t=1826s), [31:20](https://www.youtube.com/watch?v=luMedeeFVug&t=1880s), [33:14](https://www.youtube.com/watch?v=luMedeeFVug&t=1994s).

| Candle | What it does at 25,360 | What he says |
|---|---|---|
| 08:30 (CPI) | Wick to ≈25,386, closes below | Not part of a trade |
| 09:35 | Wick ≈9 points over, closes below | One of the places where a bounce off the level would have worked ([30:22](https://www.youtube.com/watch?v=luMedeeFVug&t=1822s)–[30:39](https://www.youtube.com/watch?v=luMedeeFVug&t=1839s)); that is not how he uses it |
| 09:30–11:05 | Range ≈25,268–25,374, about 106 points | Compression, as expected ([29:30](https://www.youtube.com/watch?v=luMedeeFVug&t=1770s)–[30:10](https://www.youtube.com/watch?v=luMedeeFVug&t=1810s)) |
| 10:30 | Wick ≈14 points over, closes below | same kind of touch |
| 11:10, 11:15, 11:20 | **Three closes above**: ≈25,370, ≈25,370, ≈25,389; high ≈25,393 | Popped above, waiting to see whether higher prices are accepted ([32:12](https://www.youtube.com/watch?v=luMedeeFVug&t=1932s)) |
| 11:25 | Falls from ≈25,389 to a close of ≈25,348, 12 points under the level | Slammed back down, failed to accept, goes short after this candle ([32:20](https://www.youtube.com/watch?v=luMedeeFVug&t=1940s)–[33:15](https://www.youtube.com/watch?v=luMedeeFVug&t=1995s)) |
| to 11:55 | Low ≈25,245, ≈148 points under the high | A move of roughly 150 points ([33:30](https://www.youtube.com/watch?v=luMedeeFVug&t=2010s)) |
| to 12:40 | Low ≈25,222 | Did not hold for it |

Reading (mine): three 5-minute closes and up to 33 points above the level were **not** acceptance for him, and one close back below ended the question. He states neither as a rule.

## Trades shown

| When | Side | Level | What confirmed it | Entry | Stop | Target / exit | Result |
|---|---|---|---|---|---|---|---|
| Fri 10 April 2026, after the 11:25 NY candle ([33:08](https://www.youtube.com/watch?v=luMedeeFVug&t=1988s)) | Short NQ | 25,360, second call wall, by then the call wall (his words) | Push above fails, price slams back under; read on the footprint, which is **not shown**; positive gamma ([32:12](https://www.youtube.com/watch?v=luMedeeFVug&t=1932s)–[33:08](https://www.youtube.com/watch?v=luMedeeFVug&t=1988s)) | Price not given; candle close ≈25,348 | Not given | Out "pretty quickly" because of positive gamma; price not given ([33:15](https://www.youtube.com/watch?v=luMedeeFVug&t=1995s)–[33:55](https://www.youtube.com/watch?v=luMedeeFVug&t=2035s)) | Profit taken, amount not given; caught only part of the ≈150 points |

The trade is told on the finished chart. No order, fill or account statement is shown.

## Unclear or contradictory
- **Which level counted.** The plan names 25,450 as the decision zone; the trade came at 25,360, a level the written outlook does not mention. Price stopped ≈57 points short of 25,450.
- **"Later became the call wall"** is only said. The one Friday picture is from before the open and shows 25,360 as C2.
- **24,450 or 25,450.** At [28:32](https://www.youtube.com/watch?v=luMedeeFVug&t=1712s) he says 24,450; the page, the outlook and his next mention ([29:06](https://www.youtube.com/watch?v=luMedeeFVug&t=1746s)) say 25,450.
- **Stacked = decision or reaction.** He links stacking with slow, decision-type behaviour; the page he reads aloud calls the 5-tag strike a possible reaction zone ([25:48](https://www.youtube.com/watch?v=luMedeeFVug&t=1548s)).
- **Flip as the change of sign.** He explains the HVL as the point where positive turns to negative. On the table the bar at the HVL (25,115) is already negative and the next strike **below** it (25,075) is positive again ([24:24](https://www.youtube.com/watch?v=luMedeeFVug&t=1464s)). So it is not a simple first change of sign.
- **Every tick against price.** At [29:53](https://www.youtube.com/watch?v=luMedeeFVug&t=1793s)–[30:10](https://www.youtube.com/watch?v=luMedeeFVug&t=1810s) dealers are said to counter every move; the slides say on average, not every tick ([8:23](https://www.youtube.com/watch?v=luMedeeFVug&t=503s)). After the failed push price fell ≈150 points in about half an hour, in positive gamma.
- **Expiry.** On the day itself 0 DTE was selected. Whether he ever looks at a later or summed expiry is not said; the later ones on the bar show much larger totals.
- **The update start time** differs on the page itself: 6:40 AM on the table, 6:30 AM on the chart.
- **Unreadable or missing:** NQ price axis throughout; Friday's side-panel numbers (cropped); the lower part of the page's note on futures conversion (behind his camera circle); first digit of the net GEX at 24,785; Friday values per strike.

## What was looked at
Whole transcript read, 0:00–end. The video id was checked on every step; no advert appeared. The player was muted and paused throughout.

| From–to | On screen | Frames at |
|---|---|---|
| 0:00–0:24 | Gamma table (13 April expiry) with his camera circle | 0:02, 0:05, 0:15 |
| 0:24–1:41 | Title slide | 0:30, 0:45, 1:00, 1:15, 1:30, 1:40 |
| 1:41–2:46 | Sponsor (prop firm comparison site), no rule | 1:41, 1:50, 2:10, 2:30, 2:44 |
| 2:46–4:44 | Slide: why futures traders should care | 2:55, 3:10, 3:25, 3:40, 3:55, 4:10, 4:25, 4:40 |
| 4:44–6:28 | Slide: what gamma is | 4:55, 5:10, 5:25, 5:40, 5:55, 6:10, 6:25 |
| 6:28–8:13 | Slide: dealer hedging | 6:40, 6:55, 7:10, 7:25, 7:40, 7:55, 8:10 |
| 8:13–10:09 | Slide: positive and negative gamma | 8:25, 8:40, 8:55, 9:10, 9:25, 9:40, 9:55, 10:08 |
| 10:09–12:00 | Slide: compression and expansion | 10:20, 10:35, 10:50, 11:05, 11:20, 11:35, 11:50 |
| 12:00–13:55 | Slide: dead and active gamma | 12:02, 12:15, 12:30, 12:45, 13:00, 13:15, 13:30, 13:45 |
| 13:55–16:33 | Slide: call wall, flip, put wall | 13:57, 14:10, 14:25, 14:40, 14:55, 15:10, 15:25, 15:40, 15:55, 16:10, 16:25 |
| 16:33–19:42 | Slide: decision and reaction, stacking | 16:35, 16:50, 17:05, 17:20, 17:35, 17:50, 18:05, 18:20, 18:35, 18:50, 19:05, 19:20, 19:35 |
| 19:42–22:03 | Slide: how he uses gamma, his stack | 19:50, 20:05, 20:20, 20:35, 20:50, 21:05, 21:20, 21:35, 21:50 |
| 22:03–23:09 | Slide: common mistakes | 22:05, 22:20, 22:35, 22:50, 23:05 |
| 23:09–23:47 | Slides: on to the platform, closing note | 23:10, 23:12, 23:14, 23:16, 23:20, 23:32, 23:42, 23:45 |
| 23:47–24:32 | Gamma table, pointer on several strikes | 23:50, 23:55, 24:00, 24:03, 24:05, 24:09, 24:10, 24:15, 24:17, 24:20, 24:24, 24:25, 24:28, 24:30 |
| 24:32–25:42 | Gamma chart (15m), tags at 25,240 | 24:35, 24:37, then every 5 s 24:40–25:40 |
| 25:42–26:22 | Side panel for 25,240, back to the chart | 25:45, 25:48, then every 5 s 25:50–26:20 |
| 26:22–27:28 | NQ chart (5m), higher timeframe with draws above and below, back to 5m | every 5 s 26:25–27:10, 27:14, 27:18, 27:22, 27:26 |
| 27:28–27:38 | His written outlook for 10 April | 27:30, 27:35, 27:36 |
| 27:38–28:08 | Gamma chart of 10 April before the open (5m) | 27:40, 27:45, 27:50, 27:55, 28:00, 28:05 |
| 28:08–29:07 | Outlook, short look at the gamma chart | every 5 s 28:10–29:05, 28:39, 28:42, 28:43 |
| 29:07–29:34 | 25,450 drawn on NQ, gamma chart zoomed at C2 | 29:10, 29:15, 29:16, 29:17, 29:18, 29:19, 29:20, 29:22, 29:25, 29:26, 29:28, 29:30, 29:31 |
| 29:34–32:06 | NQ 5m with both lines; compression and breakout attempts | every 5 s 29:35–32:05, 30:24, 30:26, 30:28, 30:31, 31:26 |
| 32:06–34:11 | Same chart: the short and its management | every 5 s 32:10–34:10, 32:19, 33:14, 33:18, 33:37 |
| 34:11–35:41 | Gamma chart and table, platform offer, summary | 34:20, 34:30, 34:40, 34:50, 35:05, 35:20, 35:32, 35:40 |
