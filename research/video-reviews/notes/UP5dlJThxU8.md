# My Exact ATAS Footprint Settings for Futures Order Flow Trading
`UP5dlJThxU8` · 16:18 · uploaded 2025-09-15 · studied 0:00–end on 2026-12-23 · 98 frames
Kind: teaching (platform settings walkthrough; no trade is taken or planned)

Platform: ATAS 7.0.9.341. Both charts on screen show **MNQU5@CME** (micro Nasdaq, September 2025). Left chart 3 minutes, right chart 5 minutes.
**Clock:** the cursor label prints "UTC −7" ([1:56](https://www.youtube.com/watch?v=UP5dlJThxU8&t=116s)), so 06:30 on the chart is 09:30 New York. The data is Friday 12 Sept 2025; his PC shows Sunday 14 Sept.
Bid is the left number, ask the right number. POC = the price row with the most volume. Values marked ≈ are measured off the picture.

## The values asked for first

| Setting | Value | Said or seen |
|---|---|---|
| Imbalance ratio | **400** (percent, four times the other side) | Said [7:02](https://www.youtube.com/watch?v=UP5dlJThxU8&t=422s), [9:36](https://www.youtube.com/watch?v=UP5dlJThxU8&t=576s), [10:16](https://www.youtube.com/watch?v=UP5dlJThxU8&t=616s) and seen, in the footprint ([6:52](https://www.youtube.com/watch?v=UP5dlJThxU8&t=412s)) and in the stack indicator ([10:20](https://www.youtube.com/watch?v=UP5dlJThxU8&t=620s)) |
| Minimum volume for an imbalance | **10** contracts | Said [7:58](https://www.youtube.com/watch?v=UP5dlJThxU8&t=478s), [10:16](https://www.youtube.com/watch?v=UP5dlJThxU8&t=616s) and seen, in both places |
| Rows in a stack | **3** ("Imbalance Range") | **Seen only**, never mentioned: [10:20](https://www.youtube.com/watch?v=UP5dlJThxU8&t=620s), and in the indicator name "400, 3, 10, True" ([10:12](https://www.youtube.com/watch?v=UP5dlJThxU8&t=612s)) |
| Row height | **≈0.50 point = 2 MNQ ticks** on both charts | **Measured only.** No window showing it is opened and he does not mention it. Five rows per 2.50 points at [8:12](https://www.youtube.com/watch?v=UP5dlJThxU8&t=492s) (3 m), ten per 5 points at [9:50](https://www.youtube.com/watch?v=UP5dlJThxU8&t=590s) (5 m) |
| Candle timeframe | 3 m and 5 m on this screen; 15 m and 1 h on another screen | Said [5:37](https://www.youtube.com/watch?v=UP5dlJThxU8&t=337s); 3 m and 5 m also seen, the other two never shown |
| Instrument | MNQU5 | **Seen only**, he names no instrument |
| Big-trade filter | **Not given.** No big trades on either chart | "Big trades" is only in his favourites list, not among the three added indicators ([11:38](https://www.youtube.com/watch?v=UP5dlJThxU8&t=698s)); its settings are never opened |
| Diamond (delta in the wick) threshold | **Not given.** No diamonds on the charts and none mentioned | "Cluster Search" is also a favourite that is not added ([11:38](https://www.youtube.com/watch?v=UP5dlJThxU8&t=698s)); never opened |

## Every settings window, tab by tab
"Said" = he states the value. "Seen" = only visible. All windows belong to the 3-minute chart; the 5-minute chart's own settings are never opened. In the colour codes B and 8 are easy to confuse.

### Chart settings, tab "Visual Settings" ([1:20](https://www.youtube.com/watch?v=UP5dlJThxU8&t=80s))
Everything here is seen; he skips the tab as a matter of taste. The list goes on below "Show horizontal grid" but is never scrolled.

| Group | Rows |
|---|---|
| Main | Background: dark, no value readable · OHLC Color on, #FFABAEB8 · Indicator Labels Color #FFB2B5BE · Indicator Labels Background #00000000 · Indicator separators Solid 1px |
| Crosshair | Crosshair Dash 1px · Background #FF363A45 · Text #FFF1F1F1 |
| Current price | Color off (#FF363A45 greyed) · Line style Dash · Width 1 · Extend price line on |
| Grid | Grid style Solid 1px · Show horizontal grid on |

### Chart settings, tab "Clusters Settings" (scrolled to the end)

| Group, frame | Setting | Value | Said or seen |
|---|---|---|---|
| Clusters content, [4:56](https://www.youtube.com/watch?v=UP5dlJThxU8&t=296s) | Content | Bid x Ask | Said [1:42](https://www.youtube.com/watch?v=UP5dlJThxU8&t=102s) |
| | Mode | Volume profile | Said [2:41](https://www.youtube.com/watch?v=UP5dlJThxU8&t=161s) |
| | Draw borders | off | Seen |
| Color scheme, [4:56](https://www.youtube.com/watch?v=UP5dlJThxU8&t=296s) | Color scheme | Volume proportion | Said [3:40](https://www.youtube.com/watch?v=UP5dlJThxU8&t=220s) |
| | Background of clusters | #00FFFFFF | Seen |
| | Main color | #FF2962FF | "Blue" said, code seen ([1:42](https://www.youtube.com/watch?v=UP5dlJThxU8&t=102s)) |
| | Bid Color / Ask Color | #FF932320 / #FF225490, greyed out | Seen |
| | Heatmap, Upper cut-off %, Contrast | greyed out; sliders without numbers, unreadable | Seen |
| Additional footprint, [4:56](https://www.youtube.com/watch?v=UP5dlJThxU8&t=296s) | Additional footprint | off | Seen |
| Outer border and direction indicator, [1:42](https://www.youtube.com/watch?v=UP5dlJThxU8&t=102s), [5:05](https://www.youtube.com/watch?v=UP5dlJThxU8&t=305s) | Border Type | Candle | Seen |
| | Border color by direction | on | Seen |
| | Border | Solid 2px | Seen |
| | Direction indicator width | off; slider without a number | Seen |
| Text, [5:05](https://www.youtube.com/watch?v=UP5dlJThxU8&t=305s) | Show Text | on | Seen |
| | Text Color | #FFABAEB8 | Seen |
| | Auto Size | on (Font Size 12 greyed out) | Seen |
| | Clusters values divider | 1 | Seen |
| | Width to show text | 40 | Seen |
| Maximum Level, [5:05](https://www.youtube.com/watch?v=UP5dlJThxU8&t=305s) | Maximum Volume Type | Volume | Said [5:03](https://www.youtube.com/watch?v=UP5dlJThxU8&t=303s) |
| | Border color | #88FFFF00 | "Yellow" said [9:27](https://www.youtube.com/watch?v=UP5dlJThxU8&t=567s), code seen |
| | Border width | slider, no number, unreadable | Seen |
| | Text Color / Bold Text | #FFBFBFBF / on | Seen |
| Value Area, [5:50](https://www.youtube.com/watch?v=UP5dlJThxU8&t=350s) | Color | off (#64C8D8FF greyed) | Seen |
| Proportion Settings, [5:50](https://www.youtube.com/watch?v=UP5dlJThxU8&t=350s) | Mode | Visible region | Seen |
| | Custom proportion value | 400, greyed out (not the imbalance ratio) | Seen |
| | Upper cut-off, % | slider at its left end, no number | Seen |
| **Bid/Ask Imbalance settings**, [5:50](https://www.youtube.com/watch?v=UP5dlJThxU8&t=350s), [6:52](https://www.youtube.com/watch?v=UP5dlJThxU8&t=412s) | Enabled | on | Said [5:45](https://www.youtube.com/watch?v=UP5dlJThxU8&t=345s) |
| | Bid Color / Ask Color | White / White | Said [6:18](https://www.youtube.com/watch?v=UP5dlJThxU8&t=378s) |
| | **Imbalance Rate** | **400** | Said [7:02](https://www.youtube.com/watch?v=UP5dlJThxU8&t=422s) |
| | **Volume filter** | **10** | Said [7:58](https://www.youtube.com/watch?v=UP5dlJThxU8&t=478s) |
| | Minimum difference | 0 | Seen |
| | Ignore zero values | off | Seen |
| | Bold text | on | Said [6:36](https://www.youtube.com/watch?v=UP5dlJThxU8&t=396s) |
| Filters, [5:50](https://www.youtube.com/watch?v=UP5dlJThxU8&t=350s) | Filters | Count: 0 | Seen |

Other choices in the lists. Content ([1:48](https://www.youtube.com/watch?v=UP5dlJThxU8&t=108s)): Volume, Trades, Volume and trades, Volume and delta, Delta, Delta (centered), Bid x Ask, Bid/Ask (centered), Bid & Ask, None. Mode ([2:18](https://www.youtube.com/watch?v=UP5dlJThxU8&t=138s)): Full row, Bid/Ask profile, Volume profile, Trades profile, Delta profile, Bid/Ask ladder, Positive/Negative delta profile. Maximum Volume Type ([5:25](https://www.youtube.com/watch?v=UP5dlJThxU8&t=325s)): Volume, Trades, Bids, Ask, Negative Delta, Positive delta.

### Chart settings, tabs "Trading Settings" and "Templates"
- **Trading Settings:** never opened.
- **Templates** ([0:39](https://www.youtube.com/watch?v=UP5dlJThxU8&t=39s)): a list of saved templates, only "OG MAIN" has a filled star. He imports from here and shows his own cluster-settings file ([0:42](https://www.youtube.com/watch?v=UP5dlJThxU8&t=42s)), then goes back to the chart without showing it load. The offered file was not opened for this note.

### Indicators window
Three added to the 3-minute chart ([10:12](https://www.youtube.com/watch?v=UP5dlJThxU8&t=612s)): Bar Timer, Cluster Statistic, Stacked Imbalance. Favourites, not added ([11:38](https://www.youtube.com/watch?v=UP5dlJThxU8&t=698s)): Big trades, Cluster Search, DOM Levels/Heatmap, Market profile & TPO. (Cluster Statistic is a favourite too.)

**Stacked Imbalance**, complete ([10:20](https://www.youtube.com/watch?v=UP5dlJThxU8&t=620s), again [10:42](https://www.youtube.com/watch?v=UP5dlJThxU8&t=642s))

| Setting | Value | Said or seen |
|---|---|---|
| Ignore zero values | off | Seen |
| **Imbalance Ratio** | **400** | Said |
| **Imbalance Range** | **3** | Seen |
| **Imbalance Volume** | **10** | Said |
| Signal alert / Approximation alert / Alert File | off / off / alert1 | Seen |
| Line till touch | on | Said [10:16](https://www.youtube.com/watch?v=UP5dlJThxU8&t=616s) |
| Ask/Bid Imbalance colour | #FF225490, blue = buyers | Colour said [10:50](https://www.youtube.com/watch?v=UP5dlJThxU8&t=650s), code seen |
| Bid/Ask Imbalance colour | #FFC30101, red = sellers | Colour said [10:50](https://www.youtube.com/watch?v=UP5dlJThxU8&t=650s), code seen |
| Line width | 10 | Seen |
| Print line for X bars | 20 | Seen |
| Days look back | 20 | Seen |

**Bar Timer**, seen only ([11:25](https://www.youtube.com/watch?v=UP5dlJThxU8&t=685s), scrolled down [11:45](https://www.youtube.com/watch?v=UP5dlJThxU8&t=705s)): Time format Auto · Mode Time until bar closes · Time Zone 0 · OffsetX 10 · Offset Y 15 · Size 15 · Location Bottom right · Color Black · Background #9DDCDCDC · Alert on new candle: off, alert1, text White, area Black · Change color before new candle: off, alert1, 5 seconds, Show area off, area #FFFFEB3B, text #FFFF5252.

**Cluster Statistic** ([12:22](https://www.youtube.com/watch?v=UP5dlJThxU8&t=742s), scrolled down [12:28](https://www.youtube.com/watch?v=UP5dlJThxU8&t=748s), [14:00](https://www.youtube.com/watch?v=UP5dlJThxU8&t=840s))

| Group | Value | Said or seen |
|---|---|---|
| Rows, on | **Delta, Volume** | Said [12:18](https://www.youtube.com/watch?v=UP5dlJThxU8&t=738s) |
| Rows, off | Show asks, Show bids, Show Delta/Volume, Session delta, Session delta/volume, Maximum delta, Minimum delta, Delta change, Volume/second, Session volume, Trades count, Height, Time, Show duration | He says only two are on; names seen |
| Visualization | Background #4F0C0C0C · Transparency 10 · Grid #FF21252F · "Proportion by visible…" on (name cut off) · Volume #FF434651 · Ask Color #FF74A6E2 · Bid Color #FFAA3A37 | Grey, blue and red said; the rest seen |
| Text | Color White · Font Arial 9px · Center align on | Seen; the list goes on below and is never scrolled to |

## Rules and techniques

### Footprint content: bid x ask, read diagonally
- **What:** Each row shows contracts traded at the bid (left) and at the ask (right). Compare the numbers diagonally, not across the same row.
- **Said:** [1:42](https://www.youtube.com/watch?v=UP5dlJThxU8&t=102s)–[2:08](https://www.youtube.com/watch?v=UP5dlJThxU8&t=128s)   **Shown:** [1:56](https://www.youtube.com/watch?v=UP5dlJThxU8&t=116s) the numbers when zoomed in.
- **How firm:** always.
- **Not said:** which diagonal; he refers to his previous video. The marked rows answer it, see the next rule.

### Imbalance: four times the other side, at least 10 contracts
- **What:** Mark a row in bold white when one side is at least 400% of the other side and at least 10 contracts traded. The volume filter keeps thin candles from filling up with meaningless marks. 300, 400 or 500 are all usable; 400 is his. It tells him who is in control and where direction is going.
- **Said:** [5:45](https://www.youtube.com/watch?v=UP5dlJThxU8&t=345s)–[8:25](https://www.youtube.com/watch?v=UP5dlJThxU8&t=505s), [9:36](https://www.youtube.com/watch?v=UP5dlJThxU8&t=576s)   **Shown:** the bold rows fit this reading in every case I checked:
  - **Sellers:** bid of a row against the ask **one row above**. In the 12:54 candle ([8:12](https://www.youtube.com/watch?v=UP5dlJThxU8&t=492s)) he reads out 126 to 0, 122 to 10, 36 to 1, 35 to 1, 32 to 0, 42 to 0, 18 to 0: these are the diagonal pairs. On the same rows the asks are 10, 18, 17, 0, 0, 0, 0.
  - **Buyers:** ask of a row against the bid **one row below**. In the 12:48 candle 87 is bold in the row 35 x 87, with 21 as the bid below (4.1 times; only 2.5 times across the row).
  - **Just under the ratio is not marked:** 113 against 30 (3.8 times), 12:54 candle.
  - **Exactly 10 passes, 7 does not:** 10 against 2 is bold (13:42 candle), 7 against 0 is not (13:30 candle), both at [1:56](https://www.youtube.com/watch?v=UP5dlJThxU8&t=116s).
  - **Zero counts as the other side:** 35 x 0 and similar rows are marked; "Ignore zero values" is off.
- **How firm:** his fixed setting, given as a personal choice.
- **Not said:** whether the 10 is measured on the larger side or on both numbers together (the cases above fit the larger side); a different minimum for NQ, for other timeframes or for quiet hours.

### Stacked imbalance: a box from three rows, valid until touched
- **What:** The Stacked Imbalance indicator uses the same 400 and 10. When imbalances of one side sit on consecutive rows it draws a zone to the right, red for sellers, blue for buyers. The zone is an area of possible support or resistance. It stays until price runs through it, then stops. He uses a zone once and typically not again.
- **Said:** [8:25](https://www.youtube.com/watch?v=UP5dlJThxU8&t=505s), [9:50](https://www.youtube.com/watch?v=UP5dlJThxU8&t=590s)–[10:57](https://www.youtube.com/watch?v=UP5dlJThxU8&t=657s)   **Shown:** three rows is the setting. [8:12](https://www.youtube.com/watch?v=UP5dlJThxU8&t=492s): 35, 32, 42, 18 in a row give a red zone, the pair 126 and 122 gives none, five buy rows give a blue zone. [1:56](https://www.youtube.com/watch?v=UP5dlJThxU8&t=116s): each row is its own line and ends by itself. The 13:15 stack covers ≈24,110.0–24,111.0; its two upper rows end at the 13:30 candle, the lowest at 13:39, each at the first candle that trades there.
- **How firm:** zones as support or resistance "sometimes"; single use typically.
- **Not said:** the number three; an entry, stop or target at a zone; which colour is support; whether a touch or a close through ends it (he says "runs through", the setting says "touch", the picture shows touch).

### Mark the POC of every candle
- **What:** Set the maximum level to volume. The row with the most volume then gets a yellow box, on any timeframe. Negative delta or another type would mark something else, not the POC.
- **Said:** [5:03](https://www.youtube.com/watch?v=UP5dlJThxU8&t=303s)–[5:37](https://www.youtube.com/watch?v=UP5dlJThxU8&t=337s), [9:17](https://www.youtube.com/watch?v=UP5dlJThxU8&t=557s)   **Shown:** [8:12](https://www.youtube.com/watch?v=UP5dlJThxU8&t=492s) for example 212 x 282 boxed in the 12:48 candle.
- **How firm:** always.
- **Not said:** which row wins a tie.

### Volume clouds inside the candle, not delta
- **What:** Mode "volume profile" with colouring "volume proportion": the more volume in a row, the brighter the blue. The purpose is to see where most of the candle's volume traded, even when zoomed out. He leaves delta out of the candle because it is in the row below the chart.
- **Said:** [2:41](https://www.youtube.com/watch?v=UP5dlJThxU8&t=161s)–[3:29](https://www.youtube.com/watch?v=UP5dlJThxU8&t=209s), [3:36](https://www.youtube.com/watch?v=UP5dlJThxU8&t=216s)–[4:55](https://www.youtube.com/watch?v=UP5dlJThxU8&t=295s)   **Shown:** [2:52](https://www.youtube.com/watch?v=UP5dlJThxU8&t=172s), [8:12](https://www.youtube.com/watch?v=UP5dlJThxU8&t=492s).
- **How firm:** his current choice for the way he trades; others are free to differ.
- **Not said:** that the brightness is relative to the candles on screen. The setting "Visible region" suggests it, so the same candle may look brighter or duller after scrolling.

### The older look: bid/ask ladder with delta colours
- **What:** In mode "Bid/Ask ladder" the POC is boxed only on the side, bid or ask, that had the volume. With the delta colour scheme the candle is shaded by delta. This is how the chart looked in his earlier reversal-setup video. He no longer uses it.
- **Said:** [2:17](https://www.youtube.com/watch?v=UP5dlJThxU8&t=137s)–[2:41](https://www.youtube.com/watch?v=UP5dlJThxU8&t=161s), [3:57](https://www.youtube.com/watch?v=UP5dlJThxU8&t=237s)–[4:30](https://www.youtube.com/watch?v=UP5dlJThxU8&t=270s), [8:58](https://www.youtube.com/watch?v=UP5dlJThxU8&t=538s)   **Shown:** [2:35](https://www.youtube.com/watch?v=UP5dlJThxU8&t=155s) ladder; [4:15](https://www.youtube.com/watch?v=UP5dlJThxU8&t=255s) ladder with delta colours.
- **How firm:** past setting, valid for that earlier video.
- **Not said:** the date of the change.

### Delta and volume per candle, read by colour
- **What:** Two rows under the chart: delta (blue positive, red negative) and volume (grey). Stronger delta or more volume gives a brighter cell, a balanced candle stays almost dark. This saves reading numbers during fast 15–25 point trades; he reads the numbers only when he wants detail.
- **Said:** [11:43](https://www.youtube.com/watch?v=UP5dlJThxU8&t=703s)–[14:52](https://www.youtube.com/watch?v=UP5dlJThxU8&t=892s)   **Shown:** [13:10](https://www.youtube.com/watch?v=UP5dlJThxU8&t=790s) −1K, −735 and −552 bright red, 0 dark, all on 3-minute candles.
- **How firm:** always on his chart.
- **Not said:** any delta or volume level that would count as strong. The brightness looks relative to the visible candles ("Proportion by visible…" is on).

### Timeframes and bar timer
- **What:** 3-minute and 5-minute footprints side by side, 15-minute and hourly on another screen. A timer shows how long the current candle has left, because time matters in a trade.
- **Said:** [5:37](https://www.youtube.com/watch?v=UP5dlJThxU8&t=337s), [11:06](https://www.youtube.com/watch?v=UP5dlJThxU8&t=666s)–[11:34](https://www.youtube.com/watch?v=UP5dlJThxU8&t=694s)   **Shown:** [9:50](https://www.youtube.com/watch?v=UP5dlJThxU8&t=590s) both charts; the timer reads 00:00 because the market is closed.
- **How firm:** always; the timer is optional for others.
- **Not said:** what each timeframe is for, whether he waits for a candle to close, whether 15 m and 1 h use the same settings.

## Trades shown
None. All candles are used only to explain settings.

## Unclear or contradictory
- **Applies to MNQ as shown.** The description speaks of NQ, ES and more; the picture shows only MNQ and he names no instrument. A minimum of 10 contracts and 2-tick rows are therefore only shown for MNQ.
- **Row height is a measurement.** It is the same at every zoom level I looked at and on both charts, but no setting confirms it.
- **5-minute chart.** Its settings are never opened. Its rows, bold numbers, boxes and statistics look the same; that is not proof that all values are equal.
- **Last candle.** The 13:57 candle has five sell imbalances in a row at its low (41, 20, 25, 12, 15 against 1, 0, 0, 0, 0) but no red zone ([1:56](https://www.youtube.com/watch?v=UP5dlJThxU8&t=116s)). It is the last candle on the chart; he does not comment.
- **"Print line for X bars" 20.** Untouched red zones run ≈22 candles to the edge of the picture at [11:05](https://www.youtube.com/watch?v=UP5dlJThxU8&t=665s), so with "Line till touch" on, 20 does not seem to be a limit. Not explained.
- **Same-coloured numbers.** Both sides' imbalances are white; only the column (left or right) tells sellers from buyers. The POC row is also in bold, so bold text in a yellow box is not by itself an imbalance.
- **A few candles are outlined in white** (13:30 and 13:33 at [1:56](https://www.youtube.com/watch?v=UP5dlJThxU8&t=116s)). Not explained.
- **Unreadable or never opened:** the slider values (contrast, cut-offs, border width, direction indicator width), the background colour, the lower part of Visual Settings and of Cluster Statistic, the Trading Settings tab, all settings of the 5-minute chart, Big trades and Cluster Search.

## What was looked at
Whole transcript read, 0:00–end.

| From–to | On screen | Frames at |
|---|---|---|
| 0:00–1:09 | Both charts, Templates tab, file dialog | 0:05, 0:18, 0:30, 0:38, 0:39, 0:40, 0:42, 0:48, 1:02 |
| 1:09–1:35 | Context menu, Visual Settings | 1:10, 1:15, 1:20, 1:28 |
| 1:35–3:35 | Clusters Settings: content and mode; footprint zoomed in; ladder shown | 1:40, 1:42, 1:48, 1:56, 1:58, 2:07, 2:18, 2:35, 2:52, 3:08, 3:20, 3:30 |
| 3:35–5:45 | Color scheme, delta colours, Text and Maximum Level | 3:42, 4:05, 4:15, 4:30, 4:42, 4:56, 4:59, 5:01, 5:02, 5:03, 5:05, 5:15, 5:25, 5:32, 5:40 |
| 5:45–8:40 | Imbalance settings, 12:54 candle read out | 5:47, 5:50, 5:54, 6:12, 6:30, 6:40, 6:52, 7:10, 7:25, 7:42, 7:58, 8:12, 8:23, 8:31, 8:38 |
| 8:40–9:47 | Recap of the cluster settings | 9:00, 9:20, 9:36 |
| 9:47–11:06 | Stacked Imbalance window, older zones on the chart | 9:50, 9:57, 10:04, 10:12, 10:20, 10:30, 10:42, 10:45, 10:58, 11:05 |
| 11:06–11:43 | Bar Timer window | 11:08, 11:22, 11:25, 11:32, 11:38 |
| 11:43–14:04 | Cluster Statistic window, delta and volume rows | 11:45, 11:52, 12:04, 12:15, 12:22, 12:24, 12:26, 12:28, 12:40, 12:55, 13:10, 13:24, 13:38, 13:55, 14:00 |
| 14:04–16:18 | Recap on the charts, where to learn more, sign-off | 14:10, 14:22, 14:33, 14:40, 14:48, 15:05, 15:20, 15:35, 15:55, 16:15 |
