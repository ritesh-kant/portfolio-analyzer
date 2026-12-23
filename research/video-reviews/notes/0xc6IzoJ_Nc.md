# How I Actually Use Volume Profile (Orderflow + Execution Explained)
`0xc6IzoJ_Nc` · 16:44 (player) · uploaded 2026-04-26 · studied 0:00–end on 2026-12-23 · 109 frames
Kind: teaching (no trade taken; sponsor segment 0:56–2:00)

**In one line:** three profiles with three jobs. The regular-session profile gives context, a hand-drawn profile over a leg gives location, and the profile inside each 5-minute candle gives the entry. None of them is a signal. **The only number he speaks for a setting is "roughly 70%" for the value area.** What makes a low-volume node (LVN) low, how close is close enough, how long is acceptance: all open.

Instrument: NQ (NASDAQ futures), chart `#NQM6`, day shown 23 April 2026. The price ladder in the middle is MNQM6 (micro contract).
Times: the charts print UTC-7, so 06:30 there is the 09:30 New York open.
Words used: POC = the price row with the most volume. VAH / VAL = upper / lower edge of the value area. HVN / LVN = high / low volume node. RTH = regular trading hours.
Values marked ≈ are measured off the frame by me. "Slide" = text on his slides that he does not say aloud. The slides are scrolled past quickly and partly hidden behind a chart window.

## Every setting and definition

| Item | Said | Only on screen (slide or chart) | Open |
|---|---|---|---|
| Value area percentage | Roughly 70% of the profile's volume ([3:36](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=216s)) | Slide: 70%, "~70%" under the session drawing ([2:30](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=150s), [8:44](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=524s)) | How the area is grown from the POC; the setting in the software is never opened |
| POC | Price level with the highest volume in that profile ([3:11](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=191s)) | One row; yellow line in the session profile, small box in each candle | Ties; a tolerance around it |
| HVN | Area of earlier acceptance, where the market spent time ([3:59](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=239s)) | Nothing marked as one | **No measure** |
| LVN | Area of thin participation that price moved through fast ([4:16](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=256s)) | He boxes three by eye, measured below | **No measure**: no % of the POC, no minimum height, no rule for its edges |
| Session profile | RTH of the New York session, NASDAQ on the 1-hour chart, watched while it builds ([8:47](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=527s)) | One profile per day, labelled "RTH POC / VAH / VAL" with the date. Slide: hours end in "EST)", the start of the line is hidden | **Exact hours not said** (see "Session hours") |
| Fixed range profile | Swing high to swing low of an expansion leg; also a balanced area, or the London or Asia session ([10:51](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=651s)–[11:30](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=690s)) | Slide: drawn by hand. Chart: drawn on the 5-minute chart, right edge pulled to the end of the day | What a swing or a clean leg is; where the range ends in time |
| Candle profile | Every footprint candle; 5-minute mostly, 15-minute maybe, hourly sometimes ([5:03](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=303s)–[5:38](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=338s)) | Profile on the left of each candle, bid x ask numbers when zoomed in | |
| Row size (tick size) | **Never mentioned** | 5-minute chart ≈1 point per row (4 ticks): 80 rows cover the 13:00 hour, whose height is printed as 80.00. 1-hour chart ≈2 points per row (8 ticks): every crosshair price, height and value edge is an even number (my inference) | Whether he picks this on purpose |
| Profile kind | Volume by price ([2:06](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=126s)) | One-coloured total-volume bars, not split into bid and ask; platform is ATAS X | |

### Session hours
He says only "regular trading hours" and "New York open". On screen the profile seems to start at **06:00, not 06:30** (my inference): the seven hourly candles from 06:00 to 12:59 add up to ≈488K contracts (59+75+57+40+143+59+55), and the profile prints **489K Lots** ([0:05](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=5s)). That is 09:00–16:00 New York, so half an hour before the open appears to be counted, probably because the profile is built from whole 1-hour candles. The end at 16:00 New York fits too: on 22 April the profile's top is the 12:00 candle's high and leaves out the higher 13:00 candle ([15:58](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=958s)). He does not comment on this.

## Rules and techniques

### Volume profile is not a signal
- **What:** It shows where business was done. Context, location and confirmation must be there first; before the profile come market structure, bias, the environment and gamma.
- **Said:** [2:00](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=120s)–[3:04](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=184s), [15:19](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=919s)–[15:59](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=959s)   **Shown:** [2:30](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=150s) slide with the same definitions.
- **How firm:** always.
- **Not said:** how the earlier layers are judged (not the subject here).

### One job per profile
- **What:** Session profile = the wider auction, never for the exact entry. Footprint candle = execution, never for the wider picture. Fixed range = narrows the zone inside structure.
- **Said:** [12:08](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=728s)–[12:49](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=769s), [13:25](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=805s)–[13:55](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=835s)   **Shown:** [5:00](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=300s) slide with the three methods side by side.
- **How firm:** always.
- **Not said:** nothing missing.

### Value area: balance inside, imbalance outside
- **What:** Price rotating inside the session's value area = balanced for now. Price leaving it **and being accepted outside** = an imbalance may be developing. A touch of VAH or VAL alone is not a trade.
- **Said:** [9:29](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=569s)–[9:46](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=586s), [10:13](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=613s)–[10:21](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=621s)   **Shown:** [9:10](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=550s) VAH 27,072 and VAL 26,848. A slide line about price coming back in from outside, that it may rotate, is cut off ([8:43](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=523s)).
- **How firm:** "may be developing".
- **Not said:** **what counts as accepted** (closes, minutes, distance); any entry, stop or target at a value edge; a fade back to the other edge.

### Session POC: a reference, not a magnet
- **What:** In balance price may rotate around it a lot; in a trend it may never come back. Do not trade a bounce off it as a signal and do not treat it as a sure target.
- **Said:** [10:16](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=616s)–[10:48](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=648s), [13:55](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=835s)–[14:32](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=872s)   **Shown:** [9:10](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=550s) POC ≈26,915.
- **How firm:** always.
- **Not said:** how to tell balance from trend; whether it may be a target in balance.

### The session profile moves during the day
- **What:** Value and POC are read as they stand at that moment. That day the POC sat higher in the morning; after the large drop it moved down.
- **Said:** [9:46](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=586s)–[10:13](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=613s)   **Shown:** only the finished profile; the earlier one is described, not shown.
- **How firm:** fact of the tool.
- **Not said:** the earlier values; how early in the session it is usable. For software: use only bars up to the decision, never the final profile.

### Levels before the open
- **What:** Before the session, look at the prior session's POC, value area, LVNs and HVNs. During the session, watch the new RTH profile build.
- **Said:** [15:51](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=951s)–[16:06](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=966s); previous days also at [12:16](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=736s)–[12:30](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=750s)   **Shown:** [12:25](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=745s), [15:58](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=958s), values below.
- **How firm:** routine.
- **Not said:** how many days back; when an old level expires.

### LVN: a place to pay attention
- **What:** Price coming back into an LVN can run through fast if the imbalance continues, or react sharply if the move into it fails. It is a candidate only and needs context, location and confirmation. Neither "it will run" nor "it will bounce".
- **Said:** [4:16](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=256s)–[4:57](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=297s), [12:55](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=775s)–[13:33](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=813s)   **Shown:** [9:14](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=554s) he boxes one in the session profile, without naming its prices.
- **How firm:** always.
- **Not said:** the measure of an LVN; what decides between the two outcomes, apart from "imbalance continuing" and "the move fails".

### HVN: expect slowing
- **What:** On return, price may slow down, rotate or spend time there.
- **Said:** [3:59](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=239s)–[4:16](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=256s)   **Shown:** slide only.
- **How firm:** "may".
- **Not said:** the measure; any trade from it.

### Absorption inside a candle: effort versus result
- **What:** Aggressive, high volume at the **extreme of a candle** with little or no follow-through: price stalls or rejects. That means something is happening there, not that a reversal must come. Watch the reaction, and only at a location. If the volume is not there, it is lack of participation or exhaustion, not absorption.
- **Said:** [5:46](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=346s)–[7:14](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=434s)   **Shown:** [5:59](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=359s) his mouse is beside the 13:15 candle: volume 6K, delta −51, bars thickest in the lower part of a long lower wick; the next candle is up. Slide only ([8:43](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=523s)): the reversal version is absorption in a premium zone, 0.705–0.886 Fibonacci, and he then waits for the delta to flip.
- **How firm:** always; the candle is offered as "could be", not as a clean example.
- **Not said:** how much volume is high; how near the extreme; how little movement; over how long. The Fibonacci zone is not spoken here, nor which leg it is measured on.

### Entry: two candles, pullback into the LVN of the first
- **What:**
  1. The setup is already there (location, plus for example absorption).
  2. A **confirmation candle** closes.
  3. The next candle, the **entry candle**, opens and pulls back into the confirmation candle **straight away**.
  4. The entry is at an LVN inside the confirmation candle. Stacked imbalances in the same area make it better, but are not required.
  5. The summary adds a second place: a pullback into the **POC of the previous candle**.
- **Said:** [7:33](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=453s)–[8:43](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=523s), [15:03](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=903s)–[15:19](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=919s)   **Shown:** [7:36](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=456s) two LVN boxes on the 10:45 candle, measured below. Slide repeats the steps ([7:18](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=438s)).
- **How firm:** "usually" two candles; the LVN "sometimes" gives a cleaner entry.
- **Not said:** what makes a candle a confirmation; order type; which LVN when there are two; edge, middle or far side of it; how many seconds "immediately" is; what to do when no pullback comes; LVN or POC first; **stop, target and size are not mentioned at all**; what a stacked imbalance is.

### Fixed range profile over an expansion leg
- **What:** Draw a profile from the swing high to the swing low of a clean expansion leg and extend it, to see where volume was thick and thin and where that leg's POC is. Use it when price later pulls back into the leg. It narrows the zone; it does not replace context.
- **Said:** [10:48](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=648s)–[12:08](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=728s)   **Shown:** [11:14](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=674s)–[11:24](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=684s), measured below. Slide only ([5:00](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=300s)): LVNs inside the leg are for continuation setups.
- **How firm:** "sometimes"; for legs "usually" a clean expansion leg.
- **Not said:** which swing; minimum length or speed; how the pullback is traded; the up-leg version.

## What he boxed as LVN, measured
He gives no number. These are the three areas he drew by eye; prices and volumes are my readings of small, soft digits.

| Box | Height | Volume per row against the POC row | Notes |
|---|---|---|---|
| Session profile ([9:14](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=554s)) | ≈26,943–26,985, ≈42 points | ≈10–35% in most rows, thicker at the lower edge | Between the 26,915 and 27,000–27,050 clusters, **inside** the value area |
| 10:45 candle, upper box ([8:30](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=510s)) | 12 rows, ≈12 points | ≈325–700 against ≈1,261: 26–56%, middle value ≈31% | Between the POC cluster and a second cluster; several rows are not thin at all |
| 10:45 candle, lower box ([8:30](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=510s)) | 17 rows, ≈17 points | ≈102–629: 8–50%, middle value ≈13%; the two thickest rows are at the top edge | The clearest thin zone |

The 10:45 candle: 5 minutes, down, ≈93 points high, volume 45K, delta +112, POC ≈592 x 669 contracts. He says it is only a stand-in for a confirmation candle and that it has no stacked imbalances. Not commented by him: the next candle (10:50, 48K, delta about +4K) opens at the 10:45 close, dips through the upper box and ≈10 rows into the lower one (≈37 points under its open), then closes ≈86 points above its open.

## Session profiles shown
Lots are printed on the chart. Only the 23 April value edges are printed as numbers; the rest is read off the scale.

| Day | VAH | POC | VAL | Lots | Frame |
|---|---|---|---|---|---|
| 23 Apr 2026 | 27,072 | ≈26,915 | 26,848 | 489K | [9:10](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=550s) |
| 22 Apr 2026 | ≈27,074 | ≈26,990 | ≈26,933 | 375K | [15:58](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=958s) |
| 21 Apr 2026 | ≈26,805 | ≈26,726 | ≈26,657 | 492K | [12:25](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=745s) |

## Fixed range drawing, measured (23 Apr 2026)
The leg is the drop from the day's high (≈27,157, about 08:35 on the chart) to its low (≈26,680, about 10:45).

| Step | Range in time | POC | Value area |
|---|---|---|---|
| First drawing ([11:14](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=674s)) | ≈08:30 to 11:10 | **≈27,098** | ≈26,883 to ≈27,155 |
| Pulled to the last candle before the daily break ([11:17](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=677s), [11:24](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=684s)) | ≈08:30 to the end of the day | **≈26,918** | ≈26,780 to ≈27,061 |

So "extend" here is not just longer lines: the hours after the leg are added to the profile, and the POC moves ≈180 points.

## Trades shown
None. No entry, stop, target or result on any chart, and he says he will not look for a perfect example.

## Unclear or contradictory
- **RTH start.** Called regular trading hours, yet the volume sum points to 06:00 on the chart (09:00 New York). A profile built from 1-minute bars starting 09:30 will probably not match his levels exactly.
- **Fixed range.** Spoken as swing high to swing low of the leg; the drawing he keeps runs to the end of the day.
- **LVN boxes.** Two of the three hold rows with about half the POC's volume, so "thin" is judged against the neighbours, not against a fixed share. My reading; he says nothing about it.
- **LVN wording.** His session slide labels the thin zones as fast travel, while he says they must not be read as automatic continuation.
- **POC wording.** Not a signal and not a sure target, yet the previous candle's POC is one of his two pullback places.
- **LVN in the session profile** has no stated use for an entry; he says the session profile is not for that.
- **Unreadable or hidden:** the hours line, the value area and LVN lines of the session slide (behind the chart, [8:43](https://www.youtube.com/watch?v=0xc6IzoJ_Nc&t=523s)); the "Method one, deep dive" slide except its last lines; most of the fixed range slide; the price scale of the footprint chart (outside the picture), so prices there come from matching it with the 1-hour chart.
- **On screen, never explained:** white histogram on the right of the footprint chart, red and blue horizontal bands, trade bubbles, the ladder.
- **Not covered:** composite profiles over several days, delta profiles, untouched old POCs, any statistics.

## What was looked at
Whole transcript read, 0:00–end. The video id was checked on every frame, no advert appeared.

| From–to | On screen | Frames at |
|---|---|---|
| 0:00–0:56 | 1-hour chart with the session profile, ladder, 5-minute footprint | 0:05, 0:20, 0:35, 0:45, 0:52 |
| 0:56–2:00 | Sponsor website, no rule | 1:00, 1:15, 1:45, 1:58 |
| 2:00–4:58 | Slide: what a volume profile is | 2:05, 2:30, 3:00, 3:30, 4:00, 4:30, 4:53, 4:56, 4:58 |
| 4:58–5:06 | Slide: three ways; desktop while he switches window | 4:59, 5:00, 5:01, 5:02, 5:03 |
| 5:06–7:14 | 5-minute footprint next to the slide, 13:15 candle | 5:08, 5:12, 5:20, 5:40, 5:59, 6:04, 6:12, 6:30, 6:46, 7:05, 7:12, 7:14 |
| 7:14–8:41 | Method one slide; 10:45 candle, two LVN boxes, bid x ask numbers | 7:18, 7:20, 7:22, 7:29, 7:33, 7:36, 7:44, 7:54, 8:04, 8:10, 8:16, 8:25, 8:30, 8:35, 8:38, 8:40, 8:41 |
| 8:41–8:46 | Fast scroll through the slides | 8:41.4, 8:41.8, 8:42.2, 8:42.6, 8:42.8, 8:42.9, 8:43, 8:44, 8:45.5 |
| 8:46–10:48 | 1-hour chart: session profile, LVN box | 8:47, 8:55, 9:10, 9:14, 9:16, 9:20, 9:25, 9:32, 9:42, 9:57, 10:08, 10:22, 10:40 |
| 10:48–12:08 | 5-minute chart: fixed range profile drawn | 10:55, 11:02, 11:08, 11:10.5, 11:14, 11:15.5, 11:17, 11:20, 11:24, 11:35, 11:48, 11:58 |
| 12:08–12:50 | Previous days' session profiles; fixed range removed | 12:10, 12:25, 12:32, 12:40, 12:46 |
| 12:50–14:32 | Session profile and footprint, nothing new drawn | 12:55, 13:10, 13:30, 13:48, 13:58, 14:10, 14:25 |
| 14:32–16:44 | Summary; scrolls to 22 April and back, sign-off | 14:40, 14:55, 15:10, 15:25, 15:42, 15:52, 15:58, 16:04, 16:12, 16:28, 16:42 |
