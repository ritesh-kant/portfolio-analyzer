# How I Read Stacked Imbalances on a Footprint
`2Ol9UzGh5mQ` · 17:00 · uploaded 2026-08-13 · studied 0:00–end on 2026-12-23 · 62 frames
Kind: teaching (slides, then chart examples; sponsor segment 1:36–2:38; no trade of his own)

Platform: ATAS ([6:56](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=416s)). Every chart is headed MNQU6 5m (micro Nasdaq, September 2026, 5-minute candles).
**Clock:** the time axis is cut in half by the edge of the picture, so times below are marked ≈. They fit US Pacific: volume jumps from 12K to 68K at ≈06:30
([13:04](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=784s)), the New York open. He never states the time zone; that is my reading.
**Prices:** the price scale is outside the picture for the whole video. No price, zone edge in points, or row height can be read.
Footprint rows are written `bid x ask`, as on his chart.

## The exact numbers in one place

| Item | Said | Seen only | Never given |
|---|---|---|---|
| Imbalance ratio | 400%, "four times or more" ([3:15](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=195s), [8:22](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=502s)) | Slide: 4x or more ([2:42](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=162s)). One exact 4.0 is not highlighted, see below | Whether exactly 4.0 counts in his software |
| Rows in a stack | Several, one directly after another; examples of 4 and 5 ([4:10](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=250s), [6:44](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=404s)) | Small slide caption: thin red box = **3+ stacked** ([7:17](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=437s)); the video description also says three or more | He never says the 3 aloud |
| Minimum volume | Nothing | The chart behaves as if there were one of about **10 contracts**, see below | The setting itself |
| Zero on the other side | Nothing as a rule | Counts as an imbalance; slide writes ∞ ([7:17](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=437s)) | How the software handles zero |
| Zone edges | Nothing | The rows holding the imbalances, one band per row | Edges in prices, any buffer |
| How long a zone lives | Nothing | A row's band stops at the first later candle that trades it | The setting, any maximum age |

**No settings window is opened in this video.** He refers to his free ATAS template instead ([3:46](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=226s), [6:56](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=416s)).

### What the highlighted numbers show (my reading of the chart, not his words)
Bold white = imbalance. I compared bold and dim numbers on the diagonal.

| Case | Ratio | Bold? | Where |
|---|---|---|---|
| Ask 25 against bid 6 | 4.17 | yes | [9:25](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=565s) |
| Ask 21 against bid 5 | 4.2 | yes | [0:06](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=6s) |
| Ask 76 against bid 19 | 4.00 | **no** | [10:40](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=640s) |
| Bid 51 against ask 13 | 3.9 | no | [10:40](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=640s) |
| Bid 31 against ask 8 | 3.9 | no | [0:06](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=6s) |
| Ask 10 against bid 2 | 5 | **yes** | [9:25](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=565s) |
| Ask 11 against bid 2 | 5.5 | yes | [10:40](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=640s) |
| Bid 9 against ask 1 | 9 | **no** | [9:25](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=565s) |
| Bid 8 against ask 0 | infinite | no | [9:25](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=565s) |
| Ask 5 against bid 1 | 5 | no | [9:25](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=565s) |
| Bid 13 against ask 0 | infinite | yes | [10:40](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=640s) |

So the stronger side seems to need at least 10 contracts (9 fails, 10 passes), and exactly 4.0 seems not to pass. The second point rests on one case.
All of this is MNQ on 5-minute candles at his unknown row height; nothing says it carries over to another market.

## Rules and techniques

### One imbalance, read on the diagonal
- **What:** Left column = bid = aggressive sellers; right column = ask = aggressive buyers. All of it is volume already traded. Compare the bid of one row with the ask of the row **above** it. Four times or more is an imbalance.
- **Said:** [2:44](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=164s)–[3:46](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=226s)   **Shown:** [3:23](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=203s) slide: bid 140 against ask 20 one row up = 7x, a sell-side imbalance. The ask 5 beside the 140 is not used.
- **How firm:** always; 400% is his own filter.
- **Not said:** the buy side in words. The chart shows it as the mirror: ask of a row against the bid of the row **below** ([12:30](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=750s)). Also not said: minimum volume, row height in ticks, what happens at a candle's top or bottom row where there is no diagonal. (Seen: `19 x 0` on the top row is not bold, [14:10](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=850s).)

### Stacked imbalance
- **What:** Imbalances of the same side on consecutive rows, back to back, inside one candle. It means one side was aggressive through several prices with almost nothing against it.
- **Said:** [1:11](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=71s)–[1:28](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=88s), [4:02](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=242s)–[4:38](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=278s), [8:30](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=510s)   **Shown:** [4:22](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=262s) slide with four sell rows (bids 104, 210, 180, 130). [7:17](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=437s) five rows decoded: 34, 32, 33, 42, 72 against 2, 0, 1, 6, 6, labelled 17x, ∞, 33x, 7x, 12x, with the 3+ caption. [10:40](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=640s) two bold rows in a row (48, 33) get no zone, which fits a minimum above two.
- **How firm:** always, as a definition.
- **Not said:** the minimum of 3 in words; whether one non-imbalanced row may sit inside a stack.

### It shows aggression, not the winner
- **What:** A stack says who is aggressive. Whether that side won is only seen from follow-through. Never enter only because a stack is there.
- **Said:** [0:26](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=26s)–[0:39](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=39s), [1:03](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=63s), [8:11](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=491s), [9:05](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=545s)–[9:20](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=560s)   **Shown:** [8:35](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=515s) recap slide, same points.
- **How firm:** always; the main message.
- **Not said:** how far or how fast price must go to count as follow-through.

### Wait for the candle to close
- **What:** A stack can appear while the candle forms and vanish if price trades back through it. Only the closed candle counts. If the rows filled with two-sided volume, there is no imbalance any more.
- **Said:** [5:57](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=357s)–[6:39](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=399s), [8:47](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=527s)   **Shown:** [6:08](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=368s) slide: mid-candle 210 x 8, 180 x 12, 130 x 6; at the close 245 x 233, 300 x 288, 262 x 251, no imbalance.
- **How firm:** most cases, not all ([7:54](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=474s)); the slide at that moment says only after the close. The exception is failed aggression, below.
- **Not said:** nothing missing for the closed-candle case.

### Context, then location, then the stack as confirmation
- **What:** The stack matters only at a level he already cared about. In the middle of the range it means nothing.
- **Said:** [7:42](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=462s)–[8:02](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=482s), [9:11](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=551s)   **Shown:** [7:55](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=475s) slide: context = higher-timeframe bias and draw; location = level marked before the market opens; confirmation = stacked imbalance. The "middle of the range" sentence and the pre-market detail are on the slide only.
- **How firm:** always.
- **Not said:** which levels, how close to the level the stack must be, how the bias is set.

### The stack as a level to watch later
- **What:** When price returns to a stack it can act as support (buy stack) or resistance (sell stack). His ATAS indicator marks sell stacks with a red box and buy stacks with a blue one.
- **Said:** [4:48](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=288s)–[5:17](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=317s), [6:56](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=416s), [13:07](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=787s)–[13:31](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=811s), [16:20](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=980s)   **Shown:** the three examples below.
- **How firm:** frequent but not always, early on; at [16:28](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=988s) he limits his own use of it as support or resistance to very rare cases. Contradictory, see below.
- **Not said:** entry at touch or after a reaction, stop, target, how deep price may go, whether a second touch counts.
- **Zone on the chart (seen only):** [9:25](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=565s) the red band covers exactly the five bold rows (34 down to 72), not the reference row above. The band is a set of one-row strips, and each strip ends at the first candle that trades that price: a stack of four bold rows (50, 36, 41, 16) keeps only the lower three because the next candle's low reached the 50 row ([10:40](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=640s)), and a stack of five (156, 83, 96, 127, 81) keeps the lower four for the same reason ([12:30](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=750s)).

### A real fair value gap has thin volume and a stack inside it
- **What:** Start from the usual three-candle gap between the wicks of candle 1 and candle 3. It is a real gap only if the middle (displacement) candle has thin volume there, a low-volume node, **and** stacked imbalances inside it. If the footprint shows two-sided volume and no imbalances, he does not use that gap.
- **Said:** [5:10](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=310s)–[5:49](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=349s), [8:56](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=536s), [9:40](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=580s)–[10:17](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=617s), [11:21](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=681s)–[12:44](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=764s)   **Shown:** [11:49](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=709s) two gaps boxed on the same up-move; [12:04](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=724s) on the footprint he drops the upper one and keeps the lower one, where the stack is.
- **How firm:** usually; two examples.
- **Not said:** what counts as thin or as a low-volume node, how much of the gap the stack must cover.
- **Edges (seen only):** the gap box is wider than the stack: about 12 rows against 4 at [12:30](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=750s). He then removes it and boxes only the 4 stack rows ([12:58](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=778s)). He does not comment on the change.

### Failed aggression at a level (the exception to waiting)
- **What:** For a long at a support level: (1) price pushes down into the level and bid numbers turn bold; (2) price stalls, no further progress, possible absorption; (3) price turns up and ask numbers turn bold, so buyers are now aggressive and not only passive. With context and location in place, that is information to act on. Here he watches the numbers light up while the candle is still forming.
- **Said:** [7:54](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=474s)–[8:11](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=491s), [13:40](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=820s)–[15:35](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=935s)   **Shown:** an imagined case, drawn with a yellow line and then a box at a low on the chart ([14:10](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=850s), [14:45](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=885s)). The candle there does not show the sequence, and he does not claim it does.
- **How firm:** a possibility only; hypothetical, no real example. Only the long is described.
- **Not said:** how many bold rows, whether single imbalances are enough (he says this is a bit different from stacked ones), how long the stall lasts, entry, stop, target.

### Read the bold numbers, not the values
- **What:** He does not read or calculate the numbers live. The software makes imbalances bold; he asks whether that aggression produced progress in price or not, and decides from that.
- **Said:** [7:25](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=445s)–[7:42](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=462s), [15:42](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=942s)–[16:46](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=1006s)   **Shown:** [16:13](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=973s) the zoomed-out chart he says he trades from.
- **How firm:** always.
- **Not said:** a measure of progress in price.

## Trades shown
None of his own: no entry, stop, target, size or result in the video. Three examples of price returning to a stack:

| When (chart clock) | Side of stack | Rows | Return | What followed |
|---|---|---|---|---|
| Mon 10 Aug 2026, stack ≈02:35 ([6:40](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=400s), [9:25](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=565s)) | Sell | 5 (bids 34, 32, 33, 42, 72) | ≈03:00, five candles later. It traded all five rows and closed inside the zone | Next two candles fell, the second far below. He calls it continuation down |
| Sun 9 Aug 2026, stack ≈18:35 ([10:25](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=625s), [10:40](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=640s)) | Buy | 4 bold (asks 50, 36, 41, 16), 3 left in the zone | ≈19:15. The wick went about 5 rows below the zone, the candle closed above it | Three more candles in and around the zone; the last of them, ≈19:30, closed about 2 rows below it. Then a strong rise from ≈19:35. He calls it almost like a support |
| Fri 7 Aug 2026, stack ≈11:55 ([11:20](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=680s), [12:30](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=750s)) | Buy | 5 bold (asks 156, 83, 96, 127, 81), 4 left in the zone | Mon 10 Aug ≈06:40, ten minutes after the open ([13:04](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=784s)). The wick ended on the lowest zone row (7 x 0) | Price turned up. He says it was treated as support, then warns that this is not always so |

In the third example the first candle also carries a large buyer (yellow bubble, "1K"); he points it out and sets it aside ([11:17](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=677s)).

## Unclear or contradictory
- **How often it works as a level.** Frequently at [4:48](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=288s) (and on the slide), but very rarely in his own use at [16:28](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=988s).
- **Four times "or more".** Said and on the slide, but 76 against 19 is exactly 4.0 and is not bold ([10:40](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=640s)). One case only.
- **The "hold" in the Sunday example is loose.** Price went several rows through the zone, and one candle closed below it, before rising.
- **Which rows are the zone.** For the Friday stack he reads out four rows; the 156 above them is bold too, but the next candle had already traded it and the indicator does not draw it.
- **The biggest stack is not discussed.** The chart for the last part has 11 bold bid rows in a row (53, 42, 45, 50, 52, 47, 41, 29, 30, 25, 38) in the ≈12:50 candle of Mon 10 Aug, just before the 13:00 stock market close on this clock. The red zone is still untouched at the end; price stopped just under it ([14:10](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=850s), [16:29](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=989s)). He only hints that such levels may be revisited.
- **His own Friday remark on volume.** He says volume was tapering and then built with the buyers. Seen: 13K, 20K, 14K contracts on the three rising candles after 9K–11K before ([11:20](https://www.youtube.com/watch?v=2Ol9UzGh5mQ&t=680s)). No threshold given.
- **Unreadable:** all prices; row height; full date and time labels (lower half cut off).
- **Sponsor.** 1:36–2:38 is an advert for a prop firm; no rule in it.

## What was looked at
Whole transcript read, 0:00–end. No settings or indicator window appears in any frame, and none is mentioned as being opened.

| From–to | On screen | Frames at |
|---|---|---|
| 0:00–0:20 | Footprint with the first example | 0:05, 0:06, 0:12 |
| 0:20–1:36 | Title slide, one-sentence definition | 0:25, 0:50, 1:15, 1:32 |
| 1:36–2:38 | Sponsor pages | 1:50, 2:15, 2:35 |
| 2:38–4:02 | Slide: read on the diagonal | 2:42, 3:00, 3:23, 3:42, 4:00 |
| 4:02–5:50 | Slides: stacked; three things it tells you | 4:22, 4:42, 5:12, 5:42 |
| 5:50–6:36 | Slide: mid-candle against close | 6:08, 6:30 |
| 6:36–7:42 | Slides: real chart, decoded red box | 6:40, 6:55, 7:04, 7:17, 7:35 |
| 7:42–9:20 | Slides: context first; recap | 7:55, 8:18, 8:35, 9:05 |
| 9:20–10:17 | First example on the chart, gap box, candle view | 9:25, 9:42, 9:58, 10:10 |
| 10:17–10:55 | Sunday example | 10:25, 10:40, 10:48, 10:54 |
| 10:55–13:31 | Friday example, two gaps compared, return on Monday | 11:06, 11:20, 11:35, 11:49, 12:04, 12:18, 12:30, 12:45, 12:55, 12:58, 13:04, 13:23 |
| 13:31–15:35 | Live chart near the close, imagined level | 13:36, 13:55, 14:10, 14:24, 14:45, 15:05, 15:30 |
| 15:35–17:00 | Why he uses a footprint, zoomed-out chart, sign-off | 15:55, 16:13, 16:29, 16:45, 16:57 |
