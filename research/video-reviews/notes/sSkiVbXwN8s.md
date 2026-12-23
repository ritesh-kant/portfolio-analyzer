# This FREE NQ Indicator Changed How I See Daily Range
`sSkiVbXwN8s` · 26:24 · uploaded 2026-02-11 · studied 0:00–end on 2026-12-23 · 126 frames
Kind: teaching (whiteboard slides, then three past days on a replay chart) and promotion of his own free, private indicator

**In one line:** the indicator, **NQ Volatility Range**, freezes the Asia session's high and low and draws five zones on each side, scaled by the 20-day ATR (average true range, the average size of a daily candle). The zones are locations where a move may tire, never entries. **He says there is a calculation but never gives it.** The table and the drawn zones allow one to be worked out; that part is mine and is kept apart below.

Instrument: NQ only (chart `NQ1!`, CME, 5-minute). Zones: Level 1, AVR−, AVR, AVR+, MAX. AVR = average volatility range.
Values marked ≈ are measured by me off the frame. "Shown" means seen on screen only, unless "Said" covers it too.

## What he explains and what is only visible

| Part | Explained in words | Only visible | Missing on both |
|---|---|---|---|
| Name, NQ only | Yes, [0:48](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=48s) | | |
| ATR length 20 | Yes, [8:06](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=486s), [24:44](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=1484s) | | Kind of averaging; whether the unfinished day counts |
| Different sizes up and down | Yes, but not how different, [8:26](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=506s) | "Up Proj" and "Down Proj" values | |
| 15% and 16% of the ATR | No | Follows from the table | |
| Multiples and starting point of the zones | No | Measurable on the chart | |
| Order and meaning of the zones | Yes, [10:29](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=629s)–[13:09](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=789s) | | How often each is reached |
| Session hours | No | Box edges on the time axis | |
| "Change clamping" | Named only, [10:20](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=620s) | | Any limit or formula |
| Settings | Time zone, ATR length, appearance | All other rows | |

## Rules and techniques

### Asia session is the anchor of the day
- **What:** A daily candle is Asia + London + New York. Asia sits near the daily open and sets the first balance; London and New York expand away from it and distribute. Lines: Asia high, low, middle (equilibrium), and the 25% and 75% quarters.
- **Said:** [2:29](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=149s)–[3:52](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=232s), [5:17](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=317s)–[6:10](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=370s)   **Shown:** [3:45](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=225s) Asia, London and New York boxes; [15:25](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=925s) the lines are labelled H, L, EQ and quarters.
- **Session hours, only visible:** at [15:25](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=925s) the boxes span ≈17:00–21:00 (Asia), ≈23:00–02:00 (London), ≈05:00–08:00 (New York) on the chart's axis. The slide pictures are stamped UTC-8, so the axis looks like US Pacific time. That would be 20:00–00:00, 02:00–05:00 and 08:00–11:00 in New York (my conversion).
- **How firm:** "usually", "in most cases"; some days already expand during Asia.
- **Not said:** any session time; what to do when Asia itself is very wide.

### Session rotation
- **What:** Asia makes the range, London often makes the day's wick or a false move out of it, New York makes the true move or continues. He reads Asia and London first and then judges the likeliest New York move.
- **Said:** [6:10](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=370s)–[7:53](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=473s)   **Shown:** [7:10](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=430s) two different days: London below Asia, New York back up through it.
- **How firm:** "often", not every day. Some days all three go one way, some go sideways.
- **Not said:** how often; how to tell the three kinds of day apart in advance.

### When the zones are set
- **What:** At the close of Asia the high and low are locked and the zones are drawn. They do not repaint that day. The next day they are recalculated from the new daily ATR, so they widen and narrow with volatility without manual changes.
- **Said:** [7:53](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=473s)–[9:50](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=590s)   **Shown:** [9:35](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=575s) the same on the slide; [15:25](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=925s) zones run from the end of one Asia box to the start of the next.
- **How firm:** always.
- **Not said:** which daily candles the ATR uses at that moment, and which daily session.

### Size of the zones: what he says
- **What:** Expected volatility is the daily ATR, length 20. From it an up projection and a down projection are calculated. They are deliberately unequal, because in his data the moves below and above Asia are not the same size. They are statistical areas, not Fibonacci levels.
- **Said:** [7:59](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=479s)–[9:08](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=548s), [10:13](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=613s)–[10:37](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=637s)   **Shown:** the table in the chart corner, read at three places:

  | Frame | ATR20 | Up Proj | Down Proj | Up ÷ ATR | Down ÷ ATR |
  |---|---|---|---|---|---|
  | [15:25](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=925s) (also 8:15 left, 10:45) | 278.74 | 41.81 | 44.6 | 0.150 | 0.160 |
  | [3:45](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=225s) | 366.97 | 55.05 | 58.72 | 0.150 | 0.160 |
  | [8:15](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=495s) right | 376.63 | 56.49 | 60.26 | 0.150 | 0.160 |

- **How firm:** always.
- **Not said:** the two percentages (the last two columns are my division), which side is larger, the multiples, the starting point, the clamping.

### Size of the zones: measured by me, not taught
Not one word of this is his. Measured in points on 2025-10-01 and 2026-01-02, the two days whose ATR the table shows; it fits within a point or two (MAX less exactly). On 2025-09-30 and on the right-hand slide at 8:15 only the proportions between the zones could be checked; they agree.

- **U** = 0.15 × ATR20 (Up Proj), **D** = 0.16 × ATR20 (Down Proj).
- **Upper zones are counted up from the Asia low, lower zones down from the Asia high**, so the Asia range is already inside the distance. This is not what his words suggest ("above Asia high, below Asia low").

  | Zone | Upper: Asia low + … | Lower: Asia high − … | Share of ATR, up / down |
  |---|---|---|---|
  | Level 1 | 2.0 to 2.5 U | 2.0 to 2.5 D | 30–37.5% / 32–40% |
  | (its red part) | outer third, ≈2.35 to 2.5 U | outer third | |
  | AVR− (dotted line) | 3.0 U | 3.0 D | 45% / 48% |
  | AVR | 4.0 to 4.5 U | 4.0 to 4.5 D | 60–67.5% / 64–72% |
  | AVR+ | 6.0 to 6.5 U | 6.0 to 6.5 D | 90–97.5% / 96–104% |
  | MAX | ≈7.8 to ≈8.5 U | ≈7.8 to ≈8.5 D | ≈117–127% / ≈125–136% |

- Worked check at [3:45](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=225s): Asia low ≈25,509.5, high ≈25,638. Upper AVR drawn ≈25,730–25,757, formula 25,729.7–25,757.2. Lower AVR+ drawn ≈25,256–25,286, formula 25,256–25,286.
- At [15:25](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=925s) the table's ATR (278.74) fits the last day only. The two earlier days are drawn with slightly larger ATRs (≈284 and ≈287), so each day keeps its own.
- **Level 1 is missing on two days** ([3:45](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=225s) and the right-hand chart at [8:15](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=495s)). On both, Asia is wider than 2 U and 2 D, so Level 1 would begin inside the Asia range. Presumably it is hidden then. He does not mention it.

### What each zone means
- **What:**

  | Zone | In his words, restated |
  |---|---|
  | Level 1 | First expansion area, usually reached first by London. The red strip is its preferred part (he compares it to an OTE, "optimal trade entry") |
  | AVR− | Quiet or sideways days typically stay between the upper and lower AVR−. Slide: transitional reference |
  | AVR | The average expected expansion |
  | AVR+ | Extended expansion on a big day; watch here for exhaustion or a turn, depending on context and higher timeframe |
  | MAX | Statistically stretched. Price should not pass it; if it does, something happened that day |

- **Said:** [10:52](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=652s)–[13:09](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=789s)   **Shown:** [10:45](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=645s) list and two days.
- **How firm:** "typically"; passing MAX is "very rare". On outlier days the tool has to be used differently: with an average day of 300 to 400 points he names 600 to 800, elsewhere about 1,000 ([4:19](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=259s), [12:40](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=760s)).
- **Not said:** any hit rate or sample size per zone; touch, close or time needed to count as reached; how it is used differently on an outlier day.

### Return to Asia
- **What:** After leaving the Asia range, price often comes back to it some time that day: to the high, the low, the middle or a quarter.
- **Said:** [15:54](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=954s)–[16:27](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=987s)   **Shown:** [16:20](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=980s) he draws the way out and back.
- **How firm:** "typically", "oftentimes", not every day.
- **Not said:** a percentage, and which of the lines to expect.

### Bias first, zone second
- **What:** Decide the day's direction before looking at the zones, from higher-timeframe structure and the market environment. Then use only the zones that agree: bias up → no shorts at the upper zones; bias down → no longs at the lower ones. A touch is never an entry. Inside a zone that agrees with the bias he still needs his other tools: order flow, or levels to the left.
- **Said:** [13:11](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=791s)–[14:32](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=872s), [16:27](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=987s)–[17:35](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=1055s), [18:02](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=1082s)–[18:48](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=1128s)   **Shown:** [14:05](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=845s) slide: zones are location and exhaustion, not entries.
- **How firm:** always; he calls context "a non-negotiable".
- **Not said:** how the bias is made, what the order-flow confirmation is, entry, stop.

### Zones as take-profit areas with the trend
- **What:** With a long bias the upper zones are places to watch for the move to fade. At AVR+ in the last hour of the day it may be good to take profit, not to go short.
- **Said:** [21:34](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=1294s)–[22:38](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=1358s)   **Shown:** [22:23](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=1343s) AVR and AVR+ circled on 2025-10-01.
- **How firm:** "may be a good area"; one example.
- **Not said:** full or partial, near edge or far edge, and what to do at AVR on the way.

### Settings
- **What:** Change only the time zone, the ATR length and the looks. Keep the length at 20, the value he has tested. It may be lowered after a sudden regime change (his example: tariffs), so that recent candles count more.
- **Said:** [24:41](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=1481s)–[25:54](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=1554s)   **Shown:** [25:00](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=1500s)–[25:06](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=1506s) he scrolls through the whole Inputs page. Only the first two rows are spoken about:

  | Section | Rows and values |
  |---|---|
  | Time range settings | Time Zone "America…" (**rest cut off, unreadable**) |
  | Projection mode configuration | ATR Length 20 |
  | Range box settings | Show on, colour (dark/transparent swatch), opacity 85 |
  | Range level lines | High/low, quarter (Q1/Q3) and equilibrium lines on; opacity 0 each; high/low yellow-green, quarters and equilibrium red; labels on, size small |
  | **Fibonacci zone settings** | Level 1 on, outer opacity 80, inner shade opacity 80; AVR, AVR+ and MAX on, opacity 80 each; AVR− on, line opacity 0, width 1, dotted |
  | Zone label settings | Labels on, all white |
  | Display settings | Historical sessions to show: 4 |
  | Information table | On, top right, text size normal |

- **How firm:** "My recommendation" is to keep 20.
- **Not said:** a value for the lowered length. The page has **no input for session hours, percentages, multiples or clamping**, so these are fixed in the code. The Style and Visibility tabs and the info tooltips are never opened.

### Where the numbers come from
- **What:** A script measured how far price usually goes beyond Asia, normalised by volatility. He also has an older indicator with plain Fibonacci projections of the session and considers this one more accurate because of the data.
- **Said:** [1:04](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=64s)–[1:37](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=97s), [8:42](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=522s)–[9:08](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=548s), [9:50](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=590s)–[10:29](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=629s)   **Shown:** [10:10](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=610s) slide: about 8 years of NQ data. No results table, chart or test is shown.
- **How firm:** stated as fact.
- **Not said:** years covered, bar size, number of days, averages, spread, any out-of-sample check.

## Trades shown
None is taken. Three past days are explained on a paused replay chart; levels are ≈ from [15:25](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=925s), scale 0.9 points per pixel. Times are the chart's axis.

| When | Side | Level | What confirmed it | Entry | Stop | Target / exit | Result |
|---|---|---|---|---|---|---|---|
| 2025-09-29 ([17:35](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=1055s)–[18:55](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=1135s)) | Short idea, "if" the bias is down | Upper AVR ≈25,182–25,202 | Would need order flow or a level to the left; none shown | Not given | Not given | Asia range and London low; done for the day there | London tired near AVR−; New York peaked ≈25,222, ≈18 points **above** AVR, below AVR+; then back into the Asia range |
| 2025-09-30 ([18:55](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=1135s)–[19:42](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=1182s)) | None | Between the two AVR− lines | Example of a sideways day | – | – | – | Stayed inside; New York's low stopped just short of the lower AVR− |
| 2025-10-01 ([19:42](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=1182s)–[22:38](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=1358s)) | Long idea, "let's say" the bias is up | Previous day's lows swept into lower AVR ≈24,883–24,904 | Sweep, stall in the zone, turn, back in Asia before New York | Not given | Not given | Upper AVR+ ≈25,261–25,282, last hour | London low ≈24,879; high ≈25,281, inside AVR+ |

The slide day 2026-01-02 ([3:45](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=225s)) is no trade either: high 25,803.75 (≈47 points above the upper AVR), low 25,265.25 (inside lower AVR+). He says himself that it was picked to look good ([4:11](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=251s)).

## Unclear or contradictory
- **8 years or 15.** The slide and [1:12](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=72s) say 8 years; at [9:56](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=596s) he says about 15 years were downloaded, with more weight on recent ones. What was used is not clear.
- **"Not Fibonacci".** Slide and speech say so, yet the settings call the zones "Fibonacci Zone Settings". The measured multiples (2, 2.5, 3, 4, 4.5, 6, 6.5) are round numbers, not classic ratios.
- **Distance from where.** He speaks of expansion beyond the Asia high or low; the drawn zones fit a distance from the **opposite** end of the range. A narrow Asia therefore leaves the zones further away from it, a wide one closer or even inside.
- **Asymmetry.** He makes much of it; the visible difference is 15% against 16% of ATR.
- **"Average" expansion.** AVR is presented as the average, with no figure to check it.
- **Clamping.** "Prevents erratic behaviour through change clamping" is all there is. The three tables show exact percentages, so no clamping is visible in them.
- **Exact stops.** On 2025-09-29 price went ≈18 points through AVR and on 2025-10-01 ≈3 points through it, although he says it did not get past AVR. No tolerance is given.
- **Hindsight.** All examples are finished days with the bias supposed afterwards. No failed zone and no day beyond MAX is shown.
- **ATR value in speech.** At [8:12](https://www.youtube.com/watch?v=sSkiVbXwN8s&t=492s) the caption once has "28 ATR"; table and settings show 20.
- **Unreadable:** full time-zone name; month of the right-hand slide day at 8:15 (a 17th). The lower edge of MAX on the last replay day is cut off by the time axis at 15:25; MAX was measured on other days and is the least certain row.

## What was looked at
Whole transcript read, 0:00–end. The video id was checked on every frame, no advert appeared. The indicator link was not opened. The settings page and the measured charts were enlarged.

| From–to | On screen | Frames at |
|---|---|---|
| 0:00–0:48 | Replay chart with the indicator, introduction | 0:20, 0:40 |
| 0:48–2:29 | Slide: title, why range is misunderstood | 0:55, 1:15, 1:40, 1:58, 2:15 |
| 2:29–3:33 | Slide: one day split into sessions | 2:40, 3:05, 3:25 |
| 3:33–5:17 | Slide: the same day with the zones | 3:45, 4:00, 4:15, 4:33, 4:50, 5:10 |
| 5:17–6:50 | Slide: Asia as anchor | 5:30, 5:52, 6:15, 6:40 |
| 6:50–7:53 | Slide: session rotation, two days | 7:10, 7:20, 7:35 |
| 7:53–9:50 | Slide: what the indicator does | 7:55, 8:15, 8:32, 8:50, 9:12, 9:35 |
| 9:50–10:37 | Slide: statistical foundation | 9:52, 10:10, 10:28 |
| 10:37–13:11 | Slide: zone meaning, two days | 10:45, 11:00, 11:15, 11:27, 11:40, 11:55, 12:10, 12:28, 12:45, 13:02 |
| 13:11–15:18 | Slides: context, what it is and is not | 13:20, 13:42, 14:05, 14:25, 14:45, 15:00, 15:15, 15:17 |
| 15:18–17:35 | Replay chart: three days, return to Asia, bias | 15:20, 15:25, 15:40, 15:55, 16:08, 16:20, 16:35, 16:50, 17:02, 17:15, 17:30 |
| 17:35–19:01 | Replay chart: 2025-09-29 | 17:48, 17:58, 18:06, 18:18, 18:30, 18:41, 18:52 |
| 19:01–19:42 | Replay chart: 2025-09-30 | 19:05, 19:18, 19:32 |
| 19:42–22:38 | Replay chart: 2025-10-01 | 19:45, 19:57, 20:10, 20:22, 20:35, 20:48, 20:55, 21:02, 21:16, 21:30, 21:44, 21:58, 22:06, 22:10, 22:23, 22:36 |
| 22:38–24:41 | Replay chart: summary, how to get the indicator | 22:43, 22:50, 23:05, 23:12, 23:20, 23:35, 23:50, 24:05, 24:20, 24:35 |
| 24:41–25:54 | Table, then the settings page | 24:44, 24:48, 24:52, 24:56, 25:00, 25:01, 25:02, 25:03, 25:04, 25:05, 25:06, 25:07, 25:08, 25:12, 25:20, 25:24, 25:30, 25:36, 25:42, 25:48, 25:54 |
| 25:54–26:24 | Replay chart, sign-off | 26:00, 26:04, 26:08, 26:12, 26:16, 26:20, 26:22, 26:23 |
