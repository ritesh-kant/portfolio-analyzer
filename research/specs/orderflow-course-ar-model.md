# Orderflow course ("AR Model") — extracted rules

Source: *Complete Orderflow Trading Course (AR Model)*, Christopher Creamer ("Thraxx Trades"), YouTube
`PkzTQ2_0vpw`, 4 h 25 min, ~4 months old as of 2026-11-12.

**How this was extracted (full pass, 2026-11-12):** the whole auto-generated transcript (2,024 timestamped lines)
was read, except the closing psychology section (3:58–4:25), which was keyword-scanned for concrete risk numbers.
About 55 frames were captured at the moments he points at a chart or slide, with zoomed reads where numbers mattered.
Timestamps `[h:mm]` point into the video.

Each rule is tagged by **source**: `[S]` said out loud, `[V]` only visible on screen, `[S+V]` both. It is also tagged
by **testability**: `[M]` mechanical as stated, `[P]` partly (needs a definition he doesn't give), `[D]`
discretionary.

---

## What "AR" is

**AR = "Auction Resolution Model"** `[V 0:06 title slide]`. A four-step framework, in this order:

**1 Environment & Context → 2 Location → 3 Path → 4 Confirmation**, then execute. A "no" at any step = pass.
`[S+V 0:06–0:16, 0:59, 1:09]`

| | |
|---|---|
| Instruments | **NQ/MNQ** (Nasdaq-100 futures) and **GC/MGC** (gold futures) `[S+V 0:06]` |
| Session | **Only the New York AM session: the first ~90 minutes after the 09:30 ET open** `[S 0:14]` |
| Platforms | ATAS and DeepCharts (footprint, execution), TradingView (charting), Tanuki Trade (gamma) `[S+V 0:06]` |
| Timeframes | Structure on 4 h / 1 h / 15 m / 5 m; ranges on 5 m–1 h; execution on **5 m footprint candles** `[S 0:07, 3:19]` |

---

## Step 1 — Environment & context

### 1a. Market structure and bias `[S 0:07, 1:20–1:21, 1:35]` **[P]**
- Plain structure on 4 h, 1 h, 15 m and 5 m: higher highs/higher lows = bullish, lower highs/lower lows = bearish,
  or sideways.
- **Bias = the higher-timeframe direction.** Example `[S+V 1:35]`: 1 h "lower high, lower high, lower high" → short
  bias → the target ("draw") is the prior lows.
- **Never trade against the bias** at any level (fib zone, Asia-range level, gamma level). `[S 1:21, 1:57, 2:04]`

### 1b. Three environments `[S+V 0:59–1:02]` **[P]**

| Environment | What it looks like |
|---|---|
| **Initiative expansion** (trend) | Higher-timeframe alignment, breaks hold and extend, pullbacks resolve, acceptance outside the prior range, follow-through after imbalance |
| **Balance rotation** (range) | Repeated rejection at extremes, mean reversion, failed breakouts, overlapping structure, both sides active |
| **Low participation / compression** (chop) | Tight overlapping candles, repeated failed micro-breakouts, imbalances with no continuation, slow tape, thin liquidity |

### 1c. Model ↔ environment fit `[S+V 1:03–1:08, slide at 1:03:30]` **[M once 1b is defined]**

| Model | Expansion | Rotation | Compression |
|---|---|---|---|
| Continuation | **Strong** | Weak (breakouts fail) | Poor ("frequent small stop-outs") |
| Reversal | Selective: only at higher-TF extremes, after an extended move, with clear acceptance failure | **Strong at range extremes** | Weak |
| Scalp / micro | Moderate | Moderate (capped by range width) | Worst ("high frequency + low displacement = death by friction") |

### 1d. No-trade rule `[S+V 1:09, slide at 1:09:20]` **[P]**
Pass when **2–3** of these hold: several failed breakouts in a row; overlapping structure with no expansion; repeated
return to value; no higher-timeframe alignment; no clean location; can't define a continuation path.

### 1e. Gamma regime `[S+V 2:08–2:45]` **[M if GEX data exists]**
- **Positive gamma** (price above the gamma flip / "HVL"): dealers hedge against the move → expect compression,
  pinning, mean reversion. **Don't take breakouts; fade failed breakouts; take profit quickly and trail tight.**
  `[S 2:37–2:41]`
- **Negative gamma** (below the flip): hedging adds to moves → expect expansion. **Hold winners toward the targets.**
  `[S 2:41–2:43]` (Apr 7 example: ~200 points in 15 minutes.)
- Levels: **call wall** (C1), **put wall** (P1), **gamma flip / HVL**. "Stacked" levels (several option metrics at
  one strike) → slower, two-sided "decision-style" trade. None of them is automatic support/resistance.
  `[S+V 2:21–2:26]`
- **If gamma and order flow disagree, order flow wins.** `[S+V 2:28, slide at 2:28:30]`

## Step 2 — Location

### 2a. Range + value area + Fibonacci zone `[S+V 0:08–0:10, 1:14–1:43]`
1. **Range** = the most significant swing low and swing high on 5 m–1 h. **[P]** He never defines
   "significant". `[V]`: in every example it's the extreme of the latest clear leg.
2. **Fixed-range volume profile** from that swing low to swing high → value area high (VAH), POC, value area low
   (VAL). **Above VAH = premium, below VAL = discount.** **[M]** `[S+V]` **Corrected 2026-12-21:** the profile starts
   at the range's first swing and is **extended to the right, to now** (`4m4htKEe5jc` 5:30, and every chart he shows);
   see "Fib zone checked against the videos" below.
3. **Fibonacci levels:** 0.5, 0.62, **0.705, 0.788, 0.886**, 1.1. **[M]** `[S+V slide 1:20]`
4. **Zone = 0.705–0.886, and it has to sit outside the value area:** below VAL for longs, above VAH for shorts.
   `[S 0:09–0:10, V 0:09 chart]`
5. **Draw one side only, in the bias direction.** Bullish → swing low→high, buy the lower zone. Bearish → swing
   high→low, sell the upper zone. `[S 1:23]` **[D bias]**
6. **Invalidation: a candle close beyond 0.886** on the working timeframe (5 m / 15 m / 1 h) cancels the reversal
   idea **and flips the expectation to continuation toward 1.1.** `[S+V slide 1:20]` **[M]**
7. **What the chart examples show `[V 1:35, 1:37, 1:40, 1:42, 3:43]`:** in the replay days he picks (Nov 20,
   Oct 14, and others), price **reacted at the near edge of the zone, around 0.62–0.705**, often without reaching
   0.788. He says the same at 1:37 ("came into premium in the 62 … our zone at the first level and we dropped").
   So in practice the trigger area is the zone's *first* touch.
8. **Target = the opposite liquidity:** the swing low/high the range was drawn from, labelled **"DOL"** (draw on
   liquidity) on his charts. `[V 1:36, 2:43 plan drawing]` **[M]**
9. A private indicator ("darkpool decoder") narrows the zone to three internal levels. A close through those
   levels invalidates them. Not reproducible. `[S+V 1:24–1:27]` Details below.

### 2a′. The "Dark Pool Decoder" — what the frames show `[S+V 1:24:00–1:27:30, V 1:34:40, 1:42]` (read 2026-11-12)

His slide, "The Dark Pool Decoder Tool and Zone Logic", says:
- *Purpose:* find a focus zone **inside the 0.705–0.886 region** and narrow attention to **three internal levels**.
- *How he uses it:* draw it from swing high to swing low for a premium zone, or from swing low to swing high for a
  discount zone. The decoder levels are reaction zones. A close through them invalidates them.
- *Interpretation:* if the zone holds, keep expecting a reversal. A close through it means expect continuation.
- At the bottom of the slide: "The tool does not predict. It helps structure expectations."

Out loud he adds: he uses it because on a large range the 0.705–0.886 band can be 100–200 NQ points wide. He calls
it optional ("you don't need this, but I love it"). He uses it only in the bias direction. It is better when the zone
sits beyond a previous swing high (for shorts) or swing low (for longs).

**What the indicator draws.** A scan of the whole video (every 20 s, then every 4 s near hits, looking for its
magenta colour) found it at **1:25–1:28** (two worked examples on a slide) and **1:34:40** and **1:41:56–1:42:48**
(used live on NQ charts). Each time he drags it from one swing to the other, like a Fib tool. It draws a box that
starts at the second swing and runs to the right. A **darker band** sits on the near side and a **brighter band**
(≈ 27–33 % of the box) sits on the far side.

The **three levels** are the near edge, the line where the shading changes, and the far edge. At 1:34:40 his drawing
shows a grab handle on each of the three. He says "if you ever see my other charts, you may see boxes on it … this is
where it's coming from."

The levels were measured pixel by pixel on the 1080p frames against the Fib labels on the same chart (±0.005 of
the leg). The fractions are retracements measured from the second swing, the same scale as his Fib tool:

| Where | Side | Leg | Near edge | Shade change | Far edge | Box ÷ leg |
|---|---|---|---|---|---|---|
| 1:25:20 slide | discount | 25,536 → 26,051 (515 pts) | 0.728 (25,676) | 0.832 (25,622) | 0.870 (25,603) | 14 % |
| 1:27:05 slide | premium | 26,051 → ≈ 25,654 (≈ 397, low read off his arrow) | ≈ 0.60 (25,891) | ≈ 0.74 (25,947) | ≈ 0.80 (25,972) | 20 % |
| 1:34:40, NQ 28 Jan → 1 Feb 2026 | premium | 26,349 → 25,181 (1,168) | 0.619 (25,904) | 0.749 (26,055) | 0.812 (26,129) | 19 % |
| 1:42:00, NQ 11 → 16 Sep 2025 | discount | 24,327 → 24,887 (560) | 0.544 (24,582) | 0.707 (24,491) | 0.774 (24,453) | 23 % |
| 1:42:32, NQ 4 → 5 Sep 2025 | discount | 23,899 → 24,391 (492) | 0.625 (24,084) | 0.763 (24,016) | 0.818 (23,988) | 19 % |
| **median of 5** | | | **0.62** | **0.75** | **0.81** | **19 %** |

A sixth use, at 1:42:12 (3 September 2025), has no Fib on screen, so it could not be measured.

**What this shows:**
- **Contrary to his slide,** the box usually does **not** sit inside 0.705–0.886. In 4 of 5 examples its near edge
  is at 0.54–0.63, which is above 0.705 for a short and below it for a long. Its far edge is at 0.77–0.82, short of
  0.886. Only the 1:25 slide example sits inside. This matches §2a item 7: price usually reacts around 0.62–0.705.
- **It is not a fixed Fib ratio.** The near edge ranges 0.54–0.73 and the box is 14–23 % of the leg, and both vary
  far more than the ±0.005 reading error. Some other input moves it (volume and volatility are both guesses; the
  name suggests volume). Five examples cannot pin down which.
- In all three live examples, price touched the box and turned. These are examples he chose, so this says nothing
  about how often it works.

**Watching him draw it (1:34:23–1:35:00, read 2026-11-14).** Frames every 0.2 s through the drag:
- He drags an arrow from the swing high to the swing low. An on-screen widget branded "QUANTLABUSA.COM" shows the
  drag angle (−51.5° at the end). He gives no name or source for it.
- The box is drawn **live while he drags** and **scales with the drag**. With the arrow start at y = 206 px, the
  box's far edge stayed at 0.811–0.814 of the dragged distance at four cursor positions (arrow tip at 756, 774, 794
  and 830 px). Two short trial drags before that (1:34:30–1:34:33) made thin boxes in the same place relative to
  the drag. So on this chart it is a **fixed ratio of the two points he drags**, like a Fib tool: about
  **0.61 / 0.75 / 0.81** measured from the second point.
- After the drag, it becomes a static rectangle. It starts at the second point's candle (Sun 1 Feb 20:00) and
  extends right. When selected, it has handles at its corners and edge midpoints, like any rectangle drawing. The
  inner line (0.75) is labelled **"DLP"**. The bright band is 0.75–0.81 and the darker band is 0.61–0.75. When not
  selected, it shows only its outline.
- His words over it: take "the swing high to the swing low and we now create a zone … this is essentially where in
  premium I'm looking for us to potentially turn around if my bias is that we're going to go lower". His bias
  "would have flipped if we got above this area".
- **The 1:42 drags, checked against his own arrow ends (read 2026-11-14).** Pixel rows on the 1080p frames; the
  fractions are measured from the second point:

  | Drag | Arrow start → end (px) | Fib anchors (px) | Near · split · far | When the box appears |
  |---|---|---|---|---|
  | 1:34:36 short, 1 h chart | 206 → 756 | 205 → 759 | 0.613 · 0.751 · 0.811 | live, scales during the drag |
  | 1:42:18 long, 15 m | 632 → 25 | 631 → 24 | 0.618 · 0.755 · 0.817 | live, scales during the drag |
  | 1:41:50 long, 15 m | 741 → 31–38 | 741 → 31 | 0.546–0.550 · 0.702–0.705 · 0.775–0.777 | ~2.6 s after he lets go |

  - **Anchoring does not explain the spread.** In all three drags, his arrow ends sit within about 1 % of the leg
    from his Fib's anchors, so the Fib-based readings in the table above were right.
  - Two of the three drags give the **same ratios, about 0.62 / 0.75 / 0.81**. The 1:27 slide (≈ 0.60 / 0.74 / 0.80)
    agrees with them. Within each of those two drags, the box scaled with the cursor at a fixed ratio.
  - **The 1:41:50 drag is a real exception, at 0.55 / 0.70 / 0.78.** That box did not follow the drag: it appeared
    2.6 s after he let go, with no other drag before it. The 1:25 slide (0.73 / 0.83 / 0.87) is the other outlier.
  - **The inside split lands at about 0.68–0.73 of the box height** in every example, so the box keeps its shape
    when it moves.
  - **Best reading:** a fixed-ratio tool at about 0.62 / 0.75 / 0.81 (the values our stand-in uses), with a second
    mode or setting we cannot see. Five frames cannot say what that mode is.

**If we build a stand-in,** the honest version is a **fixed-ratio box at the median readings: 0.62 / 0.75 / 0.81 of
the leg, brighter band from 0.75 to 0.81**. It is labelled "fitted to 5 screen readings, not his formula" (as we did
for AVR) and tested as an optional filter against the plain 0.705–0.886 zone. **Built 2026-11-12:** Range Fib Zone draws it (setting "Show the
decoder box", on by default), and AR Strategy's "Zone" setting / `pnpm bt:ar --set zone=decoder` uses it. First look
on NQ 5 m (all-day window, exploratory): worse than his zone, −$13,023 vs −$7,194 over ~59 trades, all of the
difference in the 17–18 trades only one of them took (`research/backtests/README-ar-backtest.md`). Frames saved during the read:
1:25:10, 1:27:05, 1:34:44, 1:42:00, 1:42:32.

**Own indicator, 2026-11-14:** "Dark Pool Decoder (fitted)" (AR Model group, `ardpd`; `decoderZones` in
`apps/web/lib/tv/ar.ts`). It draws a box on each of the last N swing legs (default 3; swing size 2 × ATR 14, editable).
The near edge, "DLP" line and far edge are editable (default 0.62 / 0.75 / 0.81). Legs can be every leg, only the
1-hour trend's direction (his rule), longs only or shorts only. Each box is followed candle by candle:
- **waiting:** price has not reached it yet.
- **in box:** price has reached it and nothing is decided.
- **held:** price went back to the leg's end.
- **broken:** a candle closed past the far edge.
- **extended:** price ran past the leg's end first.

Decided boxes end at that candle and are drawn faded. Range Fib Zone's own decoder box is now off by default
(`arDecoder` absent = off) so the two do not overlap.

### 2b. Other location references `[S 0:10–0:12, 0:29–0:30]`
Gamma levels (above); resting limit-order clusters on the DOM/heatmap (round numbers, prior highs/lows); prior
session highs/lows; higher-timeframe levels; session volume-profile POC/VAH/VAL/LVNs. Any of these can be
"location". He says a level without participation is not a trade.

## Step 3 — Path: Asia-range volatility levels ("AVR") `[S+V 1:43–2:08]`

NQ-only indicator built from his own 8–15 years of NQ daily statistics.

1. Mark the **Asia session** high, low, midpoint (EQ) and quarters. They are fixed when Asia closes and do not
   repaint. **[M]**
2. Session model `[S+V slide 1:50]`: **Asia defines the range → London often makes the daily wick or a fake-out away
   from Asia → New York makes the real move or continues.** Price often returns to the Asia range later in the day.
3. Projections are sized from the **20-day daily ATR** (the average daily range). **Numbers read off the indicator's
   on-screen table `[V]`:**

   | Day | ATR(20) | Up projection | Down projection | Up / ATR | Down / up |
   |---|---|---|---|---|---|
   | ~1:57 example | 278.74 | 41.81 | 44.6 | 15.0 % | 1.067 |
   | 3:30 live day (May 18) | 485.69 | 63.0 | 67.2 | 13.0 % | 1.067 |

   The **down projection is consistently 1.067× the up projection** (his "asymmetric" levels). The projection as a
   share of ATR **shrinks as ATR rises**, which matches his "volatility normalization / change clamping".
4. **Level offsets measured from the price axis on one day `[V 2:04, ±5 pts]`** (ATR 278.74):

   | Level | Above Asia high | ≈ × ATR | Below Asia low | ≈ × ATR |
   |---|---|---|---|---|
   | Level 1 (band) | +10 to +31 | 0.04–0.11 | −12 to −40 | 0.04–0.14 |
   | AVR− (dotted) | +52 | 0.19 | −60 | 0.22 |
   | AVR (band, "average expansion") | +94 to +115 | 0.34–0.41 | −105 to −125 | 0.38–0.45 |
   | AVR+ (band, "extended") | ~+188 | 0.67 | ~−215 | 0.77 |
   | Max ("outlier days only") | ~+267 | 0.96 | — | — |

   These are approximate pixel readings, good enough to rebuild something similar, not his exact formula.
5. Use `[S 1:56–2:05]`: **context only, never an entry.** Trade only in the bias direction. In the bias direction,
   these levels are where to **take profit** or watch for exhaustion. With a short bias, never buy a zone. Non-trending
   days tend to stay inside AVR− on both sides. `[S 2:02]`

## Step 4 — Confirmation and entry (footprint)

### 4a. What absorption is `[S+V 2:58–3:14]`
"High effort, low result": heavy aggressive volume into a level while price fails to extend. On the footprint
`[S 3:05]`: heavy volume at the level, aggressive imbalances into it, **candle POC stuck at the rejection end / in
the wick**, strong delta, repeated pushes that fail, and **the next candle fails to continue**. Exhaustion (low
effort, low result, participation drying up) is a different thing. `[S+V 3:03–3:04]`

**The one real example, read from the screen `[V 3:12, delta row zoomed]`:** the breakout candles had delta +649
(5K contracts), +14 (6K), +814 (10K). The **absorption candle had delta +15 on 12K contracts**, the highest volume
of the sequence (2–4× its 3–6K neighbours). It closed **bearish** with its POC at the top, above the level. The next
candles printed **−337 and −273** delta: the pressure flip. **[P]** (needs bid/ask volume)

### 4b. Confirmation checklist `[V 3:09–3:10, on-screen list]`
After absorption is suspected, wait for: **delta flips direction · next candle fails to continue · candle closes away
from the absorbed level · price accepts back inside the prior range · order-flow pressure starts to shift ·
opposite-side liquidity becomes the target.**
Decision tree `[S+V 3:09–3:10]`: meaningful location? → no: ignore. Aggression failed to produce a result? → no:
no trade. Pressure flipped? → no: **wait**; yes: trade idea valid.

### 4c. Delta flip rule `[S 2:52–2:54]`
A delta flip counts **only** at a structural inflection point, **after** failed initiative pressure, **and** with a
measurable change in price behaviour after it. Inside balance it's noise ("on a one-minute you'll see delta flips
all over the place").

### 4d. The entry trigger: two candles `[S+V 3:21–3:22, slide at 3:22]` **[P]**
1. **Confirmation candle** (5 m): shows the absorption plus the pressure flip, and closes.
2. **Entry candle:** opens and **immediately pulls back into the confirmation candle's low-volume node (LVN)**, or
   into the previous candle's POC `[S 3:29]`. **Stacked imbalances at that spot make it better.**
The LVN is not the signal, only where he refines the fill.

### 4e. Stop `[S 3:14, 3:34, 3:43, 3:46–3:47; V 3:47]`
Beyond the far side of the absorption / the swing extreme ("stop at the lows", "stop right above these highs").

## Trade management (live trades, 3:30–3:50)

- **Targets:** the next structural or gamma level: the put/call wall, P1/P2, the opposite end of the range, a
  prior-session high/low, an unfilled gap. `[S+V]`
- **One measured trade `[V 3:48, position tool]`:** **stop 40.75 pts (0.151%), target 71 pts (0.262%),
  reward:risk 1.74**, hit for +71 pts.
- **Breakeven** after roughly +25 pts, or once the move clears a large resting order. `[S 3:37, 3:47]`
- **Trail** just past the last 5 m candle, the POC of the last 15 m candle, or a large resting order on the DOM.
  Tighter in positive gamma and when buyers/sellers have already defended an area once. `[S 3:33–3:35, 3:47–3:48]`
- **His words in the live trades (transcript re-read 2026-11-26):**
  - 3:33: "trailing my stop … right above the POC of this candle", "right above these large sellers".
  - 3:37: "we're 25 points in profit. If it stops going to break even … we are going to have to trail stop even
    tighter".
  - 3:47: "moving my stop to break even … I'm going to tighten stop right above this 5-minute candle … right here is
    the POC of the last 15-minute candle", then "Stop's now at break even", then "Stop is going to actually trail
    behind this 5-minute candle", and tighter near areas buyers defended.
  - Built as `breakeven` / `trail` in the strategy (README-ar-backtest.md).
- **Re-entry:** he re-takes the same idea after a stop-out (three shorts toward the same P1 on one day). `[S 3:38]`
- **Stop for the day** once the idea has played out, when the market starts compressing, or when the 5 m ATR is very
  large for the account (an 81-pt 5 m ATR made him cut size and quit). `[S 3:38–3:39]`
- **Risk rules** `[S 4:00–4:22, keyword scan]`: a hard daily loss limit, trade limits, cut size after emotional
  escalation. No numbers given.

## Gamma in his decisions: frame-by-frame (re-read 2026-11-28)

Transcript (2:08–2:46, 3:29–3:50) re-read in full, and ~20 frames read at 1080p, zoomed where numbers mattered.

**What his gamma screen shows `[V 2:31–2:33, 3:31, 3:44]`.** TanukiTrade "GEX Live":
- **Source:** QQQ options, converted to NQ prices.
- **Expiry:** the **0 DTE expiry is selected** in every frame; the HVL label reads "0DTE (05/18)".
- **Levels:** C1…C6 (call walls), P1…P6 (put walls), HVL (the flip), and **cTrans / pTrans**, the edges of a transition band either side of the HVL.
- **Four zones, not two:**

  | Zone | Where price is |
  |---|---|
  | positive gamma | above cTrans |
  | positive transition | HVL → cTrans |
  | negative transition | pTrans → HVL |
  | negative gamma | below pTrans |

  May 18 was "Negative Transition" (price 29,199, HVL 29,270, pTrans 29,190). On his TradingView chart the zone shows as a teal/red column beside price.
- **Tags on each strike:** Ab1–3 (largest absolute GEX), COI/POI (call/put open interest), CV/PV (call/put volume), nCV/nPV (net call/put volume), D+/D− (net dealer delta). Clicking a strike counts the tags ("4 levels converge: exceptional confluence … may function as a reaction zone"). That count is his **"stacked level"**.

**The rule he states, with the regime deciding how long to hold:**
- Gamma never triggers an entry, and order flow overrides it. `[S 2:27–2:28]`
- **Positive gamma:**
  - Expect compression and pinning.
  - **Skip breakouts.** Fade a failed acceptance above a call wall.
  - **Take profit quickly and trail tight.**
  - Example, Fri 10 Apr: the call wall at 25,360 later became C1, with a stacked 25,450 above it. Price popped above it, slammed back, he shorted and got out early, though price then fell ~150 pts. `[S+V 2:34–2:41]`
- **Negative gamma:**
  - Expect expansion.
  - **Hold toward the target.**
  - Example, 7 Apr: price opened below the HVL. The plan was drawn before the open: a pop into the Fib 0.705–0.886 zone, then expansion to the draw-on-liquidity line at ~23,981. It fell ~200 pts in 15 min. **That target was a liquidity line, not a gamma level.** `[S+V 2:41–2:44]`

**What the live trades show that the slides don't `[S+V 3:30–3:50]`.**
- **The HVL is location.**
  - May 18 plan: "the most key decision area today is the HVL (29,270)". Hold above it → target C1 29,475 and Friday's high. Fail → target P2, then the put wall 28,860.
  - Trade 1: buyers wicked above the HVL to ~29,310 and closed back below, with a red big trade on the footprint.
  - **Short 29,245.75, stop 29,314.50** (above the rejection wick, 69 pts), **target 28,990.50** (P4 / Fib 1.1).
  - Trailed above a big trade and the candle POC. Out by trailing stop, ~+50 pts.
- **An old wall is still location.** "Where the put wall used to be today" (~29,120–29,150, P2/Ab3) was drawn as an orange band.
  - Trade 2: buyers absorbed under it. **Short 29,083.50, stop 29,124.50** (41 pts, just under the band), **target 28,861.75 = P1, the put wall.**
  - Trail tightened, out ~+50 pts.
  - Trade 3: a short at ~29,130 (~47-pt stop), again targeting P1. Breakeven at +25, stopped at breakeven.
- **The levels move during the day, and he follows them.**
  - "P1 then switched to this level" (May 18).
  - "this is the new put wall, it moved from down here back to up here" (Apr 28).
  - He reads them live; they are not fixed at the open.
- **The put wall is location, stacked with the Fib zone.** Apr 28 was negative gamma, after a 470-pt overnight drop to the put wall at 27,060.
  - Pre-market long off the put wall: +71.
  - At the open, a long at ~27,078: Fib 0.705 of the 5-minute leg, inside the put-wall band. Stop at the lows, +84.
- **Stacked level → short back to the wall.**
  - 27,265 was stacked: Ab1 + P2 + nCV + CV, and it was the previous put wall. 27,224 was a second level.
  - He waited for an attempt higher, the buyers' failure, and a big sell trade (487).
  - **Short ~27,160: stop 37 pts (0.14%), target 76 pts (0.28%), reward:risk ≈ 2.**
  - Breakeven, then "risking about 25 points" above the last 5-minute candle and the POC of the last 15-minute candle, then trailing behind each 5-minute candle and above the large seller.
  - **Exit at the put wall 27,060**, "because there is a chance we bounce off of it": +104.
- **Targets come from gamma in both regimes.** All five live targets were a put wall or P-level, and both days were negative gamma. Negative gamma did not mean "hold past the wall": he still exited at the wall. What it changed was his willingness to keep re-shorting toward it.

**How our strategy compared, and what was built the same day (`gamma` in `ar-strategy.ts`, `gamma-history.ts`;
details in `research/backtests/README-ar-backtest.md`, "Gamma as he uses it"):**

| His use | Ours before | Built 2026-11-28 |
|---|---|---|
| Regime from the **0 DTE** chain | every expiry in the horizon | `gammaScope: 'nearest'` (default): the nearest expiry |
| Four zones (cTrans / pTrans) | two (price vs flip) | `transitionEdges` (our reading of TanukiTrade's walk) and `zone` on every read and trade |
| HVL, walls and stacked strikes as **location** | only the leg's value area and Fib zone | `gamma: 'levels'` (default 2026-11-28, back to `'off'` = context only on 2026-11-29 by the operator: the footprint decides): the HVL, C1, P1 and strikes with 4+ labels are zones of their own |
| Target = next gamma level in **both** regimes; exit at the wall | positive gamma only | both: any level in positive gamma, a major one in negative |
| Positive gamma → take profit fast **and trail tight** | the trail did not tighten | breakeven (and the trail) at half the usual distance; **back to the usual distance 2026-12-01** (`gammaBreakeven: 1`: not his rule; halving changed 2 of 10 trades, +0.07R net) |
| Levels re-read during the session | snapshots hours apart on the Mac recorder | levels only from a snapshot ≤ 60 min old; the chart also reads the trader's 15-minute snapshots |

Still not built: his DOM references, the "dead vs active" check on a level's volume and open interest before treating
it as live, and the if/then plan he writes before the open.

## Second source: the condensed course `[C]` (YouTube `WEHgjZhg5bI`, 2026-11-08, 32 min)

Same author ("The Complete Orderflow Trading Course (Beginner to Advanced)"), billed as the condensed version of
the 4-hour video. Read 2026-11-26: the full transcript plus the frames at 19:10. `[C m:ss]` points into this
video. Mostly the same rules. What it adds or makes sharper:

- **Structure timeframes and their windows** `[C 14:23–14:54, 16:27–16:58]`:
  - **4 h** = roughly the last 30 days.
  - **1 h** = roughly the last week.
  - **15 m** = roughly the last 24 hours.
  The bias is the 4 h/1 h direction. A 15 m move against it is "just pulling back into premium for the higher
  time frame". The bias stays bearish while "we haven't made higher highs and higher lows yet on the higher time
  frame".
- **The range is the hourly "most active range"** `[C 17:59–18:59]`: the swing high and swing low on the hourly,
  with a fixed-range volume profile and a Fib on the same two points. His premium is "about 200 points"
  `[C 20:32]`, so the range is about 1,100 pts, a multi-day leg. **This settles the "significant swing" gap in
  §2a.1:** it is the week's hourly range, not the latest small swing.
- **A dated example, checked against our data (frame 19:10):**
  - Chart: MNQ, 20–28 Oct 2026.
  - Range: high 30,117 (21 Oct) → low 28,994 (23 Oct); labels 70.5 % 29,780.57, 78.8 % 29,873.47,
    88.6 % 29,983.16.
  - Bias: the higher timeframe was bearish, and the 15 m was pushing up into premium.
  - Our Yahoo NQ: 30,113 (21 Oct) → 28,987 (23 Oct). The "highest and lowest of the last 7 days of 1 h candles"
    rule gives the zone **29,781–29,985**, his zone to within 2 pts.
  - What happened: price sat inside the zone on 27–28 Oct, then closed above 0.886 and the range high (30,178 at
    16:00 on 28 Oct). That is his "push past it = structure shifting bullish" case.
- **Location within location** `[C 19:30–24:05]`: inside the ~200-pt zone, he narrows to levels that stack there:
  - weekly VAH/VAL;
  - the 0DTE call or put wall;
  - session profiles (overnight and regular-hours VAH/POC/VAL);
  - the 30-day composite profile;
  - value migration (weekly and session value areas moving with the trend).
  The early clues for a session are the **overnight VAL** and the **prior regular session's levels**: acceptance
  back through them means value is migrating the other way. He writes if/then scenarios before the open.
- **Environments** `[C 26:08–27:41]`:
  - **trending:** continuation models;
  - **rotational:** fade the extremes, look for reversals (breakouts and continuation are "not ideal", but he does
    not say no trade);
  - **compression/chop:** don't trade, since there isn't even room for a decent reward-to-risk.
  Continuation models die in ranges, and reversal models get run over in trends unless the location is extreme and
  the confirmation is very good. "Not trading is a position"; some days have zero trades.
- **Confirmation** `[C 7:13–11:19, 24:36–25:37]`: the same effort-vs-result read:
  - aggression at the level or in the wick with no progress;
  - the candle's POC in the wick, on the side that failed;
  - a delta flip (example: −1,800 then +1,700 on 5 m candles).
  A delta flip counts only at a structural level, and in chop flips are noise. Stacked imbalances are 3 levels at
  ≥ 300–400 %. "The signal in order flow always comes last."
- **Not in this video:** the 09:30–11:00 window (he only says "every New York session"), Asia-range/AVR levels, the
  decoder, numbers for stops and targets.

## Third source: "5,000 hours of orderflow" `[F]` (YouTube `fzk9MJwAl5Y`, 2026-09-20, 35 min)

Transcript read in full on 2026-11-29 (no frames). Ten short lessons; it restates the course in his newer words.

**What it says, with timestamps:**
- **Footprint basics** `[F 2:00–11:20]`: bid side = aggressive sellers, ask side = aggressive buyers; delta = ask −
  bid, "a record of who was aggressive, not of who won".
- **Absorption** `[F 16:00–21:20]`: heavy aggression, little progress (delta can be strongly one-sided while price
  stalls). **Exhaustion**: aggression fading, delta tapering. Both are *conditions*, not signals: "location, opposing
  aggression and follow-through determine whether it becomes a setup".
- **Location** `[F 21:20–25:00]`: volume profile, **he prioritises the edges of value** (VAH/VAL); inside value he
  needs a clear reason. HVN = rotation; LVN = rejected or crossed fast, watch which. "Location is more important than
  any order-flow signal; if it's not at location I don't care about it" `[F 32:50]`.
- **Gamma** `[F 25:00–28:40]`: dealer hedging dampens moves in positive gamma and amplifies them in negative gamma.
  **It is about volatility, not direction.** "These levels are used as context. Call walls and put walls mark
  areas that I like to watch, and you're using structure and order flow to assess direction." Re-check the regime
  through the session, because positioning changes.
- **The stack** `[F 28:40–29:40]`: higher-timeframe direction → gamma regime → sessions and session extremes →
  premium / discount relative to value → mark the zone → wait for price → footprint confirms or you pass.
- **The entry model** `[F 29:40–31:10, 33:40]`: price pushes into the level and stalls, pulls back, **makes a second
  attempt that fails lower** (a lower high for a short), then the opposing side follows through. **Stop beyond the
  failed pushes: "where you're wrong", not how much you want to lose.**
- **Trapped participants** `[F 31:10–32:20]`: aggressive buying at the level that gets no follow-through leaves new
  longs offside; their exits add to the move. An inference, not something the footprint shows.

**Against the strategy as of 2026-11-29:**

| His rule | Ours | Aligned? |
|---|---|---|
| Footprint confirms, location first | 4 steps; nothing trades outside a location | yes |
| Aggressive side fails at the level, then opposing aggression follows through | `flowRule: 'tree'` (default): a candle at the level with pushing delta and no new extreme after it, then a candle whose delta flips and closes our way | yes |
| The failed attempt is the **second** push, failing **lower** | one failed push is enough | **no** (stricter rule not built) |
| Exhaustion (fading delta) as a condition | not read | no |
| Stop beyond the failed pushes | beyond the setup's extreme + 0.1 × ATR | yes |
| Edges of value as location; middle needs a reason | Fib 0.705–0.886 of the week range / swing; a zone overlapping value only warns | partly |
| Gamma = context; walls are areas to watch; order flow decides direction | `gamma: 'off'` labels trades and names nearby levels; no targets or regime management | partly: the regime's effect on management (course: take profit fast / trail tight in positive gamma) and wall targets (all 5 live targets) are off |
| Re-check gamma through the day | snapshots as of each candle, levels only from one 60 min or newer | yes |

## Fourth source: three live daily recaps `[R]` (YouTube, read 2026-11-29: transcripts in full + ~30 frames)

`xaaKabrd9lM` 22 Jul (1W 1L 1BE), `ARUBelnCD3A` 28 Jul (2W), `GfyeI6OozqA` 31 Jul (3W). NQ/MNQ, 8 trades.

**His day, the same every time:**
1. **A written pre-market plan** (posted ~05:55 ET in Discord `[V]`): the context (value-down auction, balancing in HTF
   premium, gamma regime, FOMC eve), then **Upside / Downside / Rotational scenarios**, each = a trigger level + what
   must happen there + a target. E.g. 28 Jul: "if buyers fail to reclaim 28,050 and we lose 27,880 taking London
   lows → accelerated move to 27,690 where the put wall sits; confirmation is acceptance and buyers failing to
   reclaim 27,880. We need acceptance, not just a wick."
2. **Levels are horizontal and pre-marked** `[V]`: balance / range highs and lows, Asia and London highs/lows and the
   middle of Asia's range, previous cash-session VAH, composite VAH, the week's most-tested level ("tested six
   times"), round numbers (29,300), gamma HVL and put wall (P1 widened into a zone with the next strike, 29,980–940).
   A Fib 0.705 / 0.786 / 0.886 band is drawn on 22 Jul's chart, but no trade in these recaps is taken off it.
3. **The trigger is acceptance or failure at a level**: "close above 620 isn't acceptance; sellers must try to
   reclaim it and fail". Both reversals (failed push at a level) and **continuations** (break, retest, failed reclaim:
   "this is a continuation style entry") are traded.
4. **Entry on the 1-minute footprint, at the flip, immediately** `[S+V]`: aggression (often one large order: 243,
   487, 580 contracts) hits the level and gets rejected; "the moment this candle flips bearish, I go short".
   **Stop just beyond the failure** (~40 pts on NQ, 170 ticks on 31 Jul's third trade `[V position tool]`).
5. **Target = the plan's next level**: the HVL (31 Jul plan), the put wall 27,690 (28 Jul, hit), the middle of
   Asia's range / 29,250 (22 Jul, hit). A counter-trend trade at a key level gets no hard target: trail, take 50.
6. **Management**: trail to the open of the 5-minute candle once a friction level (Asia low) is taken; to the open of
   the 1-minute candle near composite VAH (31 Jul, 13:58–14:13); breakeven after ~40 pts (22 Jul, then stopped at breakeven).
7. **Timing**: most trades in the first 15–20 minutes after the 09:30 open. **Done once the plan's scenario has
   played out; no new plan mid-session; do not trade chop** (22 Jul: "no one should be trading this").
8. **Gamma**: the regime is volatility context ("negative gamma: more volatility; FOMC eve: could coil"); HVL and the
   put wall are levels and targets; he re-reads them ("the put wall adjusted itself to 29,190").

**Against the strategy as of 2026-11-29:**

| His practice | Ours | Aligned? |
|---|---|---|
| Fail-then-flip at a level, stop beyond the failure | `flowRule: 'tree'`, stop beyond the setup extreme + 0.1 ATR | yes |
| Confirmation timed on the **1-minute** footprint, entry **at the flip** (market) | 5-minute candles only; a limit at the confirmation candle's middle, waiting up to 3 candles (orders get cancelled when price runs) | **no** |
| Locations = pre-marked horizontal levels (range edges, Asia/London/prior-session H/L, VAH, most-tested level, round numbers, HVL / put wall) | Fib 0.705–0.886 of the week range / latest swing only | **no** (biggest gap; NSE has no Asia/London, the analogues are previous day H/L, opening range, prior VAH/VAL/POC) |
| Continuation trades: break, retest, failed reclaim | not built | **no** |
| Target = the plan's next level, often gamma (HVL, put wall) | the leg's end; gamma 'off' since 11-29 | **no** |
| Trail to the open of the 5m / 1m candle at friction levels; breakeven ~40 pts | breakeven 0.6R, then trail behind each 5m candle | partly |
| Trades the first 15–60 min, stops when the plan is done, avoids chop | 09:15–15:15 window, up to 3 trades per range; sideways only warns | **no** |
| Gamma regime as volatility context; walls as levels/targets, re-read | labels only (`gamma: 'off'`) | partly |

**Built 2026-11-29 ("as he trades it" = the chart's Gamma switch on, `gamma: 'levels'`):** wall zones to the next
labelled strike (`wallZoneEdge`), the location is the zone price is in now (fixes 26 Nov), targets at the next gamma
level, positive gamma brings breakeven sooner, stops unchanged (beyond the failure). Later the same day the operator removed
the switch: "as he trades it" is fixed on the chart and the service (saved `gamma` settings are ignored); "What gamma
changed" still compares it with gamma off. On the history to 27 Nov both give the same 6 trades
(no snapshot was fresh at a confirmation).

## Fifth source: the rest of the channel, location only `[L]` (read 2026-12-08, transcripts only, no frames)

The channel has 56 videos. The 11 below were read in full for location, premium/discount and level rules. The others
are P&L recaps, prop-firm talks and motivational videos.

`y11pylpC-5M` premium & discount, `0xc6IzoJ_Nc` volume profile, `zT5jcvUM6iU` pre-market mapping,
`34MhSJsRF_M` FVGs, `eFWFD_fpW1Q` "one strategy 2026", `XEQGkLfirgo`, `4m4htKEe5jc`, `luMedeeFVug` gamma,
`pAtJqUhTb5g` + `_tzRTlR0Nxs` (his two free TradingView scripts), `k41nIqVZaTg` absorption reversals.

**Premium/discount restated** (`y11pylpC-5M`, `4m4htKEe5jc`):
- The rules are the same as §2a.
- "Discount" means **below the range's value area AND inside 0.705–0.886**.
- The trigger is a close beyond 0.886, not a wick.
- 0.5 is the equilibrium between premium and discount.
- A zone is **better when it sits beyond a previous swing high/low**.
- LVNs just past VAH/VAL are where the probe rejects.
- He re-anchors the range when price makes a new high or low, but only after it is confirmed.
- The range anchor is where the move went "from balance to imbalance" (the start of the impulse).
- Timeframes: 4h range, 1h direction, 15m internal range, whose discount he trades.

**Location types not in §2a/§2b:**
1. **Multi-session value ceiling/floor** (`eFWFD 5:45–13:07`, `XEQ 9:36–11:41`).
   - VAHs (or VALs) of about 3 sessions cluster: RTH, ETH and prior RTH.
   - After a breakout, the location is the retest. The trigger is sellers failing to reclaim back into prior value.
   - The target is the next higher-timeframe level (a monthly ceiling).
2. **Value migration as bias** (`eFWFD 10:16–12:13`): weekly and session value areas stepping up, stepping down or overlapping (sideways), plus the 30-day composite profile and its main HVN.
3. **Prior session POC / VA / LVN / HVN** marked before the open (`0xc6 15:51`). The session POC is a reference, not a magnet.
4. **FVG only if it was a thin auction** (`34Mh 4:12–11:54`).
   - Fast displacement with an LVN inside the candle, ideally with stacked imbalances there.
   - The 50% midpoint matters only when it coincides with that LVN.
   - The "first presented FVG" of a range gets priority (`_tzR 2:21`).
   - A 5m FVG that price closes through (inverted) invalidates the idea (`k41n 12:02`).
5. **Previous day high/low; broken equal highs retested from above** (`k41n 18:53–22:57`, corrected 2026-12-22: 10:04 is his fair-value-gap example; built as `equalHighs`, below). London high as a target.
6. **Session-range projections** (`_tzR 4:50–6:17`, his free "Session Range Projections" script).
   - Inputs: Asia, London or NY range, or the previous 15m/1h/4h/D/W/M candle.
   - It draws high/low, 50%, and "deep premium/discount" OTE boxes.
   - Fib projections outside the range at −1, −2.33/−2.5 and −4/−4.5. Asia is the anchor: it deviates to about −2.33/−2.5, then returns.
   - 15m opening-range example: price stopped at −1.
7. **Gamma refinements** (`luMe`, `zT5j`).
   - A **stacked strike** (several GEX/OI/volume metrics at one strike) is a "decision zone": expect chop and retests.
   - A single level gives a fast reaction.
   - A "dead" strike (thin OI/volume) is ignored.
   - Positive gamma: no breakouts, take profit quickly.
   - Negative gamma: hold winners.
   - When gamma and order flow disagree, order flow wins.
   - Re-read 2026-12-22, and what was built: "Gamma refinements" at the end of this file.
8. **Bias gate** (`pAtJ`, his free "MTF Sentiment Pro" script): a weighted vote of EMA/OBV/MACD/BB/RSI **and VWAP** (the heaviest; missed in the first note) on 5m/15m/30m and 1h/4h/D/W. He enters only when the lower and higher timeframes agree. Built as `mtfBias`, at the end of this file.

**Session rules said here:** stop after 2 losses; hard stop about 1.5 h after the open (`4m4h 17:47–18:19`). He marks two levels before the open and watches the footprint only there (`XEQ 14:30`).

## Not rules

- `[0:17–0:52]`: why patterns fail, auction theory (initiative vs. responsive traders), depth of market, footprint
  anatomy, delta arithmetic. Background only.
- `[0:16]`: sponsor read (a prop-firm comparison site). `[2:44]`: affiliate code for the gamma platform.
- `[3:50–4:25]`: psychology and a pitch for his paid mentorship.

---

## What carries over to this repo, and what doesn't

Checked against what this project has already built and tested (memory and `research/hypotheses/INDEX.md`).

| Course idea | Can we test it here? | Already tested? |
|---|---|---|
| **Absorption → confirmation → two-candle LVN entry** (his core trigger) | **Codified 2026-11-12** in `apps/web/lib/tv/ar-orderflow.ts` (AR Strategy `confirm: 'orderflow'`, `entry: 'lvn'`), but **not with real data** for NQ. The 1-minute cache has no bid/ask split, and the per-candle LVN needs volume-at-price inside a 5 m candle. The Lab's `delta_divergence` / `cvd_divergence` (`btlab/orderflow.py`) **sign each minute's volume by its candle body**, which only approximates delta. A real test needs tick or bid/ask data, which `apps/signal-engine/scripts/capture_ticks.py` (untracked, in progress) may start collecting. | Approximate versions: **CVD divergence lost at real costs** in the Lab (2026: −₹125/−₹113/−₹75 per trade). **BT35 absorption base**: unresolved (net +0.021%/trade, n=111, not significant). |
| **Fib 0.705–0.886 zone outside value area, close-beyond-0.886 invalidation, target = opposite swing** | **Yes.** Mechanical once "significant swing" is defined (e.g. the Lab's structural swing points). One Lab `Plugin` for the entry zone, one for the invalidation exit. The visuals suggest also testing a "first touch at 0.62–0.705" variant. | **Not tested.** |
| Value-area premium/discount (VAH/VAL/POC of a fixed-range profile) | Yes (1-minute bars give volume at approximate prices). | **BT37/38 volume shelves KILLED**, but that was a different construct; the project's VP has no POC/value area yet. **Untested.** |
| Regime filter / model-fit / no-trade rule | Partly. Needs our own definitions (overlap ratio, failed-breakout count, range vs. ATR). | Related levers killed on the momentum strategy (volatility, ATR band; 9 entry-side levers killed). |
| Only the first 90 minutes after the open | Yes. | The live rule already ran an 11:00 cap (BT53 tested removing it: KILLED 1/4; operator moved it to 14:00 anyway). |
| Asia-range AVR levels | **Reconstructable** (≈13–15 % of ATR(20) per unit, down = 1.067× up, offsets above), but **doesn't transfer to NSE stocks**: NSE cash trades only 09:15–15:30 IST, with no Asia/London/New York cycle within one stock's day. An NSE analogue would be an opening-range ± ATR projection: a new hypothesis, not his indicator. | Not tested. |
| Gamma regime (positive → fade, take profit fast; negative → hold) | Only going forward. The GEX indicator exists (`3e9c073`), but there is no **historical** GEX data to backtest with. NSE single stocks have thin options books, so this mainly applies to the index. Recording NQ (QQQ-proxy) snapshots began 2026-11-14 (`pnpm bt:gex`). The strategy labels every trade's regime, and `gamma: 'targets'` takes profit at the first gamma level in positive gamma. | Not tested: no history yet. |
| Breakeven at ~+25 pts, tight trail behind the last 5 m candle | Yes. | **BT46 breakeven KILLED**; **removing the trailing stop changed nothing** (2026-09-20). Stop tweaks have been P&L-neutral on this signal. |
| Prior session high/low as target | Yes. | **BT50** session-high target cap: null (+₹4.32/trade, p=0.66). |

**Bottom line:** the core of AR is discretionary (bias + location + live footprint read). Two mechanical pieces are
new to this repo and testable on our data: **(1) the Fibonacci 0.705–0.886 zone outside the value area with the
close-beyond-0.886 invalidation and a target at the opposite swing**, and **(2) value-area premium/discount**. The
piece he leans on most, **real footprint absorption with the two-candle LVN entry**, can't be tested honestly until
we have bid/ask tick data. Lab runs are exploratory; anything worth believing still needs a pre-registered BT number.

---

## Where our engine differs from the course (keep this current)

The engine is `apps/web/lib/tv/ar-strategy.ts` (chart, live trader, replays and `pnpm bt:ar` all run it). Every
setting that is a number of ours, not his, is labelled "our number" in the chart's checklist. This list is what to read
before changing a rule, so a change moves us toward the course, never away from it by accident. Update it with every
rule change (date + why).

**His order, which the engine follows** (re-read 2026-11-30, `[F 28:40–29:40]`): higher-timeframe bias → gamma regime
(context: how to manage, not where) → sessions → location (premium/discount, VP edges, Fib zone, **gamma levels count
as locations**) → wait for price → footprint confirmation → stop where the idea is wrong, target the next level. Gamma
never triggers an entry; order flow overrides it.

| Rule | Course | Engine | Status |
|---|---|---|---|
| Confirmation data | Live footprint (real order flow) | **Only footprints from recorded ticks confirm** (2026-11-30). 1-minute estimates only with the chart's exploration switch / replay `--footprint estimates`; never live | Matches him (a data rule) |
| Trading against the bias | "Never against the bias at any level (Fib zone, Asia level, gamma level)" `[S 1:21, 1:57, 2:04]`. ⚠️ His own 18 May / 28 Apr live trades went against it | **Blocked** (`gammaCounter: 'block'`, 2026-11-30, the user's call: follow the course rule). `'warn'` = before. **2026-12-18: `'extremes'`** = his reversal-in-a-trend rule `[S 1:05:06–1:05:47]` ("only at higher time frame extremes, after an extended move relative to the session, with clear acceptance failure"): at the HVL (18 May), or at a wall / PDH / PDL / pVAH / pVAL once the day has moved `counterMove` (1×, ours) a normal day's move that way from the previous close (28 Apr); never pPOC. Replay of 155 sessions (live preset): 1 extra trade (+₹893); `'warn'` added 10 counter-trend trades that lost ₹8,528 | Aligned with the course rule; `'extremes'` follows both |
| Which levels | One or two key levels planned before the open | **The session's first fresh snapshot picks 2 major levels** (`gammaPlan: 2`; most labels first, then nearest price: the ranking is ours); only those are locations that day. Targets still use every level. 0 = every level all day (before) | Aligned (2026-11-30). Band 0.5 × ATR still ours |
| Positive gamma management | Take profit quickly, trail tight, skip breakouts | **Target = the first level of any kind past the entry** (`gammaPositiveTarget: 'first'`, 2026-11-30); breakeven at the usual distance since 2026-12-01 (was sooner). Negative gamma still holds to the next major level | Aligned (2026-11-30) |
| Sideways market | No-trade rule for unclear conditions `[S+V 1:09]`; "fade the extremes" in rotation | **No trade when the 4h reads sideways** (`sideways: 'block'`, 2026-11-30, the user's call: never without a trend). `'warn'` = before. 30 Nov replays (estimated footprints, 49 sessions): 26 trades +2.72R → 21 trades −4.40R, i.e. the 5 sideways fades it removes made +7.12R; live 30 Nov unchanged (0 either way under the other rules). Small sample, estimates only | Aligned with "no trade without a trend" |
| Confirmation rule | Decision tree: aggression at the level fails, pressure flips `[S+V 3:09–3:10]` | `flowRule: 'tree'` default; absorption-on-one-candle (`'video'`) is optional | Matches; the chart's "absorbed" label marks the failed-push candle under 'tree' |
| Entry | The entry candle pulls back into the **confirmation candle's low-volume node** (or the previous candle's POC) `[S+V 3:21–3:22]` | **Limit at the confirmation candle's LVN** (`entry: 'lvn'`, 2026-11-30): the thinnest footprint row between its close and its far end; the middle of the candle when no row is usable. `'pullback'` (the middle, ours) = before | Aligned (2026-11-30). 24 Nov 23:05 NQ short: entry 26,352.50 vs 26,333.63, 1R 39.3 vs 58.2 pts, still −1R (same stop); NQ's LVN is from an estimated footprint |
| Session window | New York 09:30–11:00 | NSE 09:15–15:15 (our choice) | Deviation by market |
| Path (Asia-range AVR levels) | Checks the path to target | Not checked on NSE (no overnight session) | Not applicable |
| Numbers he never gave | — | `legTrades` 3 per range, `confirmWithin` 6 candles, `minRR` 1.5, `minVolume` (low-volume skip), stop buffer | Ours, labelled in the UI |

**2026-11-30 before/after of the three alignments** (the only data with gamma snapshots AND recorded ticks is 30 Nov
live; the replay days have no gamma snapshots, so their 28 trades are identical old vs new):

| 30 Nov live (5 trades before) | Trades left | R |
|---|---|---|
| Before (warn, every level, major target) | 5 | +0.52R (BANKNIFTY +1.06, −1.00, 0.00, +0.29; NIFTY +0.17) |
| Block counter-trend only | 1 (BANKNIFTY 15:05 long) | +0.29R |
| Key levels only | 0: every traded strike (e.g. C7·Ab3·D+·CV·PV) became stacked after the open; at 09:15 the top levels were C1 65,537 and C3·Ab2 64,544 | 0 |
| Positive-gamma target only | 5, same outcomes (no level lay between entry and the old target) | +0.52R |
| All three (new default) | 0 | 0 |

One day decides nothing. Note for the plan rule: the 09:05 pre-open snapshot's level prices sit ~650 points below the
09:20 one on BANKNIFTY (the basis/scale before the open), so plan by strike (as coded), never by price.

## Absorption reversal over stretches of candles (tested 2026-12-02, not adopted)

Source `[O]`: "I Make A Living Day Trading This ONE Orderflow Strategy (2026)" (YouTube `eFWFD_fpW1Q`, 26 Sep 2026),
17:36–23:18, transcript + frames. An absorption reversal needs **two things**: (1) the aggressive side is absorbed
(effort, no result), and (2) **dominance shifts**: the other side steps in aggressively *and gets a result*. Absorption
alone is predicting ("pause before continuation"); waiting for both is reacting. If sellers in the zone keep getting
rewarded with lower prices: pass. MNQ example 25 Sep 09:19–09:25, zone 30,866.50–30,833.25.

`flowRule: 'tree'` (the default) reads both steps **one candle at a time**: the heaviest single failed-selling candle,
then any single candle with delta our way and a green close. So a +910 candle after −9,295 confirmed NIFTY 1 Dec 13:15.

`flowRule: 'range'` (ours) reads both over stretches: selling summed from the touch to the low; buying summed from
the candle after the low to now, ≥ `rangeShare` × that selling (optional `rangePast`: close above the low candle's high).
Four more options, all off and chart only (2026-12-24, video-review findings F-025 to F-028): `rangeLeaves` (close our way and out of
the zone), `rangeEffort` (the failed push was hard: `absorbVol`, `flipShare`), `rangeWick` (the push read from the wick rows),
`rangeLastPush` (only the push since price last came back to the zone).
21 recorded-tick sessions (30 Nov–2 Dec), `footprint: 'ticks'`:

| Rule | Trades | Total R | Median | Stops | Breakevens |
|---|---|---|---|---|---|
| tree (live) | 9 | +4.10 | 0.00 | 1 | 6 |
| range, share 0 | 7 | −0.69 | 0.00 | 2 | 3 |
| **range, share 0.25** | 5 | **+6.64** | 1.19 | 1 | 1 |
| range, share 0.5 / 1 | 1 | +2.58 | — | 0 | 0 |
| range + close past the low candle (any share) | 1–4 | −0.07 to +0.93 | | | |
| confirmWithin 12 instead of 6 | no gain on either rule | | | | |

What it changed (share 0.25): skipped NIFTY 09:40 (−1R: sellers kept making new lows), NIFTY 13:15 (net −13,000 after
the 12:50 low), both BANKNIFTY breakevens (+570 / +300 after −6,690 / −16,350); took RELIANCE 11:50 (+3.87R, buying
+66,000 after −253,500) and NIFTY 2 Dec 12:20 (+2.58R); added one stop (RELIANCE 10:10). Not adopted: 16 variants on
~9 trades, and 0.25 → 0.5 collapses to one trade, so the threshold is fit to these days. Re-test as recorded days
accumulate. The tree's single-candle strength settings (`flipVsAgg`, `flipPastAgg`) were also tried and cut both
RELIANCE winners (4.10R → 0–0.19R); they stay off.

## Breakeven on breaking the previous candle, then hold to target (tested 2026-12-04, not adopted)

Source: Christopher Creamer, "2 Continuation Entry Models I Trade Using Orderflow" (YouTube `raCTiS4RNno`), 13:09–13:35
and 22:31–23:14. Stop behind the aggression; ONE move to breakeven when a candle takes out the previous 5-minute
candle's low (short) / high (long), or on a fresh push of aggression; then "let it run to full TP" (2R in both
examples), maybe trailing only near the target. This differs from the course's own live trades (trail behind each
candle, our default `trail: 'candle'`). Built as `breakevenRule: 'prevCandle'` (default `'distance'`), chart option
"Breakeven when". 28 recorded-tick sessions (30 Nov–3 Dec), live settings (minVolume 1, LVN entry):

| Arm | tree: n / total R / median | range 0.25: n / total R / median |
|---|---|---|
| A 0.6R BE + candle trail (now) | 10 / **+4.75** / 0.00 | 5 / **+6.64** / 1.19 |
| B 0.6R BE, hold to target | 10 / −1.00 / 0.00 | 3 / +5.06 / 1.95 |
| C prev-candle BE, hold (his) | 10 / −1.00 / 0.00 | 3 / +5.06 / 1.95 |
| D prev-candle BE + candle trail | 10 / +4.81 / 0.00 | 5 / +6.64 / 1.19 |

Holding to our targets gives back every RELIANCE winner (+3.91R, +1.19R → breakeven) and BANKNIFTY 3 Dec (+0.65R →
0); it only wins NIFTY 2 Dec 12:20 (2.58R → 4.12R target) and holds RELIANCE 11:50 to the close (+1.95R), which then
blocks two later trades. Our targets are far (week-range / swing ends, often 3–12R) where his are 2R; a fixed 2R target
is not built, so his full management is not tested. The breakeven trigger alone (D vs A) is a wash (+0.06R, one trade).
Not adopted; re-test as recorded days accumulate, and with a fixed-R target if one is built.

### With his fixed 2R target (tested 2026-12-04, not adopted)

Built `targetR` (0 = off) and `targetCap` (nearer of fixed-R and the level target); `minRR` is still checked against the
level target, so every arm takes the same setups. Same 28 sessions:

| Arm | tree: n / total R | range 0.25: n / total R |
|---|---|---|
| A now: 0.6R BE, candle trail, level target | 10 / +4.75 | 5 / **+6.64** |
| B his: prev-candle BE, hold, 2R | 10 / +5.16 | 5 / +3.00 |
| C 0.6R BE, hold, 2R | 10 / +5.16 | 5 / +3.00 |
| D B, but nearer of 2R and level | 10 / +5.16 | 5 / +3.00 |
| E 0.6R BE, candle trail, 2R cap | 10 / **+5.80** | 5 / +4.19 |
| his with 1.5R / 3R | 10 / +4.16 / +5.00 | 5 / +2.00 / +5.00 |

Median 0.00 in every tree arm. 2R turns RELIANCE 1 Dec 10:00 and 13:00 into +2R targets but caps 12:05 (3.91R → 2.16R)
and NIFTY 2 Dec (2.58 → 2.00); holding loses the trailed BANKNIFTY 3 Dec / RELIANCE 13:05 gains. The breakeven trigger
never mattered (B = C), nor did the cap (our level targets were always beyond 2R). Differences are one or two trades
and flip sign between the two confirmation rules: noise at n = 10. Kept as chart options, defaults unchanged.

## Runner: past the target, stop to the target and trail (tested 2026-12-04, not adopted as default)

User's idea. `runner: true`: a candle that reaches the target AND closes beyond it keeps the trade; the stop moves to
the target (its profit locked) and trails behind each candle from then on, whatever `trail` says. A candle that reaches
the target but closes back inside still exits at the target. 35 recorded-tick sessions (30 Nov–4 Dec), live settings:

| Arm | tree: total R (n 10) | range 0.25: total R (n 5) |
|---|---|---|
| level target (default) ± runner, any stop management | unchanged | unchanged |
| 2R target, no trail → + runner | +5.16 → **+6.91** | +3.00 → **+4.79** |
| 2R target, candle trail → + runner | +5.80 → **+7.56** | +4.19 → **+5.99** |
| 1.5R target, no trail → + runner | +4.16 → +5.91 | +2.00 → +4.37 |
| for reference: default (level target, 0.6R BE, candle trail) | +4.75 | +6.64 |

With the level targets it never fires: the only target hit (NIFTY 2 Dec 12:15, 25,754) came on a candle that closed
back below it (12:45 close 25,729). With 2R targets it fires on RELIANCE 1 Dec 12:00 / 11:45 (2.16 → 3.91R, 2.00 →
3.87R) and on smaller targets RELIANCE 09:55 / 12:55; NIFTY 2 Dec at 2R gave 2.00 → 1.92R (the next candle opened below
the locked target). So it is near-free (worst −0.08R) and helps only when targets are close; all the gain is three
RELIANCE trades on one day. Chart option "Run past the target"; default off.

## Breakeven that covers the charges (built 2026-12-04, off by default)

User's ask: a "breakeven" exit nets −charges (₹20×2 brokerage + STT 0.05% of the sell + exchange, SEBI, stamp, GST:
~₹440 a RELIANCE lot, ~₹1,000–1,100 a NIFTY/BANKNIFTY lot). `breakevenCosts: true` puts the breakeven stop at
entry ± round-trip charges in points (`opts.costPoints`: the trader uses the NSE charges without slippage, as /ar-auto
prices trades; the chart uses the Strategy Tester's cost settings for the symbol). 35 recorded sessions, net ₹ after
charges:

| Rule · settings | now | covers charges |
|---|---|---|
| tree · live (LVN, 0.6R BE, candle trail) | 10 trades, −₹3,419 | 10, −₹3,612 |
| tree · user's chart (close entry, 0.9R BE, no trail) | 5, −₹14,145 | 7, −₹13,335 |
| range · live | 5, +₹4,254 | 5, +₹4,691 |
| range · user's chart | 5, +₹3,089 | 5, −₹1 |

Every breakeven exit now nets ~₹0 (RELIANCE 3 × −₹437 → ₹0), but the stop sits higher: on RELIANCE the charges are
~0.9 pts, 0.3–1.2R of the risk, so it is often not placeable until later, and a dip to just above the entry now
stops the trade. That turned BANKNIFTY 1 Dec 13:05 from breakeven (−₹1,142) into a full stop (−₹4,406) and NIFTY 2 Dec
12:15 from its +4.03R target (+₹3,992) into +0.80R (−₹1). Sum over the four rows −₹2,036: the same trade-off as BT43's
cost-aware stop (saves scratches, cuts winners). Kept as a chart option.

### Breakeven profit cushion (tested 2026-12-04)

`breakevenExtraR`: the breakeven stop goes this many R past entry + charges. Net ₹ over the four rule × settings rows
(35 sessions): stop at entry −₹10,221 · at charges −₹12,257 · +0.1R −₹10,567 · **+0.2R −₹2,588 · +0.3R −₹385** ·
+0.5R −₹5,465. Not monotonic, and the gain is mostly NOT the cushion's profit: a higher breakeven price is often above
the candle's close, so it is placed later and the trade survives the dip that a lower stop would have taken
(NIFTY 1 Dec 13:05 breakeven → target, NIFTY 2 Dec 12:15 back to its target, RELIANCE 11:35 → trail +₹3,336).
NIFTY's charges alone are ~15 pts ≈ 0.8R of its risk, so with breakeven at 0.6–0.9R the charges-covering stop is
already only just placeable. Three trades decide it: chart option, default 0, re-test as days accumulate.

## Stacked-imbalance continuation as a second step 4 (built 2026-12-05, chart-only, not adopted)

Source: Christopher Creamer, "2 Continuation Entry Models I Trade Using Orderflow" (YouTube `raCTiS4RNno`), 15:19–24:08.
He says the entry model comes last, after context, environment, location and bias, so it is built as a second way to
pass step 4 inside the same checklist (same environment, Fib-zone location and path). `continuation: 'off' | 'also' |
'only'` (default off; `traderPart` and `resolveCfg` keep it out of the AR auto trader):

- **Stack candle** (since the touch, trading at the zone): closes our way in the top 30% of its range (`contClose` 0.7,
  ours), delta our way, with a same-side stacked imbalance of `contRows` (3, ours: "only when the imbalance is extreme")
  rows inside its body, from recorded ticks.
- **Retest** (the next candle, `contWithin` 1, his rule): trades back into the stack, not past its far edge (one row of
  slack: "I don't want to see it get past this"), and flips: closes our way, beyond the stack, with delta our way.
- **Entry** at the retest's close (`contEntry: 'close'`; he enters mid-candle on the flip, which 5-minute candles cannot
  time) or a limit at the stack's near edge (`'stack'`). **Stop** past the stack candle + 0.1 ATR.

35 recorded-tick sessions (30 Nov–4 Dec, 7 futures, `live` sessions), live settings (minVolume 1, LVN entry, tree):

| Arm | n / total R / median |
|---|---|
| now (reversal only) | 10 / +4.75 / 0.00 |
| `also` | 10 / +4.75 / 0.00 (identical: no continuation trade) |
| `only` (and rows 4, within 2, stack limit) | 0 |

Why none: 18 stack candles at the zone got a retest candle. In 15 the retest traded through the stack; 3 confirmed and
were all skipped by the rest of the checklist (NIFTY 30 Nov 10:25: reward ÷ risk 1.07 to the C2 gamma target; NIFTY 1
Dec 10:20 and RELIANCE 2 Dec 09:40: shorts at gamma levels against the 4h uptrend). Most of the traded-through cases were
also in a failing environment. Not adopted; re-test as recorded days accumulate.

**Looser retest, `contHold: 'candle'`** (ours, tested the same day): the retest only has to hold the stack candle's own
low/high (where the stop goes) and close back beyond the stack. Same 35 sessions: 7 confirmations (from 3), still 0
trades, so `also` stays identical to now (10 / +4.75R). Every one was blocked by the rest of the checklist: 4 shorts at
gamma levels against the 4h uptrend (NIFTY 1 Dec 10:20, 12:30, 12:40; RELIANCE 2 Dec 09:40), 2 longs in low volume
(BANKNIFTY 2 Dec 11:00 at 0.79×, 12:35 at 0.62×, below `minVolume` 1), 1 reward ÷ risk 1.07 (NIFTY 30 Nov 10:25). Retest
within 2 candles and the stack-limit entry also give 0. The retest rule is not the bottleneck on these days. The big-trade variant was built later the same day
(below).

### Big-trade continuation (`contSignal`, built 2026-12-05, not adopted)

His other model ("big trade acceptance", `raCTiS4RNno` 1:25–5:30, live short 6:45–13:35): a big trade inside the candle's
body (not at its extreme: "I don't really want to see the big trade printing right at the top of the candle"), a strong
close beyond it, then the retest holds and flips; stop past the big trades / their candle. `contSignal: 'stack' |
'bigTrade' | 'either'` (default 'stack'), chart-only like the rest of the continuation.

**Data:** the Upstox feed sends an update about once a second with only the last trade, so single trades between updates
are lost. The recorded *volume steps* (day-volume change per update, `volumeSteps`) are exact, so a big trade here is a
1-second step traded at one price (`from` = `p`, not a sweep across rows) whose volume is at least `contBigX` (20, ours)
× the median of the 600 steps before it (no look-ahead). One order or a cluster in that second look the same. Medians
on 3 Dec: NIFTY 130 (2 lots), BANKNIFTY 30, RELIANCE 500, HDFCBANK 650; the 99th percentile is ~20–25× the median, so
20× ≈ the biggest 1%. His "300 on MNQ" does not translate to NSE lots, hence a relative threshold. The big-trade price
must be in the body and below the candle's top 20% (bottom 20% for a short; ours).

Same 35 sessions, live settings:

| Arm | Trades |
|---|---|
| now / `also` big trade 20× / `also` either | 10 / +4.75R (identical) |
| `only` big trade 10× / 20× / 40×, with or without `contHold: 'candle'` | 0 |

Big trades inside strong zone candles are rare: 38 strong candles at the zone had none. Two setups confirmed, both
shorts blocked by the environment: ICICIBANK 1 Dec 09:50 (3 big sells, 158,900 shares, up to 147× the median, at
1661.70; 4h sideways) and NIFTY 1 Dec 12:30 (sells up to 122× at 26,110–26,125; against the 4h uptrend). As with the
stack version, the rest of the checklist is the binding filter on these days. Re-test as recorded days accumulate.

### Continuation validation (2026-12-05)

- **By hand vs engine:** ICICIBANK 1 Dec 09:45, recomputed from the raw ticks with separate code: the same three big
  sells (16,800 / 102,900 / 39,200 at 1661.70, 24× / 147× / 56× the median 700). NIFTY 30 Nov 10:20, recomputed from
  the footprint rows: the same 4-row buy stack 25,904–25,912 (ask ≥ 3× the bid one row below), delta +9,685, close at
  94% of the range; the 10:25 retest (low 25,910, close 25,927.7, delta +11,700) matches the engine's read.
- **No look-ahead:** five sessions × every candle, each read from a run cut 15 s after that candle closed vs the full
  day: identical, except one BANKNIFTY candle where no tick arrived from 11:54:55 to 11:55:17, so its footprint was not
  complete at the cut (the reversal read shows the same).
- **Fixed:** (1) with `contWithin` > 1 a failed retest of the nearest stack candle returned early instead of trying the
  older one; (2) the big-trade median now restarts each session (a break of over 30 minutes), so the chart (30 days of
  ticks) and the trader (today's only) read the same "usual" volume; (3) the chart's strategy reads stacks at the
  trader's fixed 3:1 × 3 rows even when the stacked-imbalance drawing is set otherwise. Results on the 35 sessions are
  unchanged.
- **Still differs between chart and trader (pre-existing, footprints too):** on a day the Mac recorder captured, the
  chart reads the recorder's ticks and the trader its own feed's.

## Previous-session levels as locations (built 2026-12-08, off by default, not adopted)

Source: the channel notes above (`[L]` items 3 and 5): the previous day's high/low and the prior session's POC and value
area, marked before the open. `sessionLevels: 'on'` (chart: Location → "Previous session's high, low and value area")
makes **PDH, PDL, pVAH, pPOC and pVAL** zones of their own, handled exactly like a gamma level:
- The band is `gammaBand` (0.5) × ATR either side. Ours.
- The side price is on decides the idea: above the level = long if sellers fail there.
- A close through the band cancels it.
- Confirmation, stop and entry are unchanged.
- The target is the next of these levels past the entry, else today's high/low so far. Ours.
- The previous session's value area is 70 % over `valueRows` rows of its 5 m candles, all finished before today (no look-ahead).
- Trades now carry a `location` text, e.g. "session level PDH 64099.00 (previous session)".

**Replay, every recorded live session (59 sessions, 30 Nov–8 Dec, ticks, the live settings), off vs on:**

| | Trades | R | Gross ₹ | Net ₹ (after charges) | Median net ₹ | Winners |
|---|---|---|---|---|---|---|
| Off (live) | 11 | +5.00 | +4,382 | −3,588 | −437 | 3 |
| On | 23 | +17.62 | +14,233 | −753 | −376 | 9 |

The headline improvement is not the new levels' own result:
- **The 16 trades taken at a session level:** net −₹1,824, median −₹408, 6/16 winners.
  - One BANKNIFTY PDH long (+7.48R, +₹4,097) carries the total. Drop it: −₹5,921. Drop the top two: −₹8,848.
  - By level: PDH 5 trades −₹3,002; PDL 3 −₹740; pPOC 4 +₹1,311; pVAL 4 +₹607; pVAH none.
  - 14 of the 16 come after 11:00, outside his first ~1.5 hours.
- **Two losing trades disappeared** (NIFTY 1 Dec 09:35 C1 long −₹2,639; RELIANCE 1 Dec 13:55 week-range long −₹437).
  - A session level price had reached became the location first, so those setups never armed.
  - That is displacement, not a filter. As BT37 found, a level type that changes which zone is active cannot be judged as a filter on the old trades.

Not adopted: 7 days, one outlier, and the new trades lose at the median. Re-test as recorded days accumulate. A
morning-only variant (his window) is the obvious next arm.

**Validation, 2026-12-09.** Re-checked on NIFTY futures, 30 Sep – 9 Dec, at 15m and 5m, against levels recomputed
independently from the bars:

- PDH and PDL were correct, and so was the zone of 0.5 × ATR either side.
- The target was always the nearest other previous-session level past the entry (else today's high or low).
- The stop was always on the right side. There were 0 problems across 11 session-level trades.
- The chart reproduces the 23 Nov 11:15 trade exactly: pVAL 25660, entry 25740, stop 25632.39, target 25922.50.

One defect was fixed. pVAH, pPOC and pVAL were built from the chart's own candles. A 15m candle's volume was spread
evenly over its range, so the value area:

- moved with the timeframe (20 Nov pPOC: 25922.5 on 15m, 25937.5 on 5m);
- missed the 1-minute profile by a median of 7.5 points, at worst 190 (19 Nov pVAL: 25266 on 15m, 25456 on 1m).

They now come from the 1-minute candles when those cover the session (`profileOver`, as the chart's own profiles
do), through the new `fineBars` option of `runArStrategy`. The AR trader does not pass `fineBars` yet. It never
enables `sessionLevels` anyway: the control doc's shared settings hold only `minVolume`.

Special sessions, fixed the same day (operator's call). A session shorter than 3 hours (`MIN_LEVEL_SESSION_SECS`,
our number) no longer gives the previous-session levels; the last full session before it does. Before the fix, Monday
9 Nov read its levels from the 75-minute Diwali Muhurat session (8 Nov 14:20–15:35). It now reads Friday 6 Nov's, and
gets one new 5m trade (pVAH 25010.88 → target Friday's PDH 25192.8). A partial first day of loaded data is skipped the
same way. Re-checked: 0 problems on 15m (5 trades) and 5m (15 trades).

**Low-volume nodes and chart lines, 2026-12-19 (built, off by default, not replayed).** From `0xc6IzoJ_Nc`, transcript
re-read in full:

- His words: before the session he looks at the prior session's POC, value area, LVNs and HVNs (15:51). LVNs are
  anywhere "inside of this profile for the day" (9:10). An LVN is "a location candidate" that still needs context and
  confirmation (13:19); price can cross it fast or react sharply (4:23). The POC is a reference, not a target (14:04).
- `sessionLvn` (needs `sessionLevels: 'on'`): every valley of the previous session's profile with a thicker peak on
  both sides, holding at most 0.6 of the lower peak (`LVN_DEPTH`, ours). Named pLVN 1, 2, … from the lowest. The thin
  top and bottom of the profile are never nodes. Zones only: an LVN is never a target.
- A first version searched only 3 rows outside VAH / VAL (the premium/discount video's wording). It was replaced the
  same day: it missed nodes inside value and could mark the profile's tail.
- Chart, session volume profile settings → "Previous session, carried forward": POC / VAH / VAL, PDH / PDL, LVNs and
  HVNs (local peaks of at least 0.6 of the POC row, ours), dashed across the next session and to the right edge.
- The chart's lines use the 1-minute profile where it has one; the strategy uses the 5-minute candles, so they can
  differ by a few points. HVNs are lines only, not locations.
- Not replayed. The earlier session-level replay above was negative, so this stays a test setting.

## Value migration as a bias (built 2026-12-19, off by default, not adopted)

**What existed before:** previous-session VAH/POC/VAL as locations (`sessionLevels`), the "zone overlaps the value
area" warning (`requireOutsideValue`), session/fixed-range profiles on the chart. Nothing compared value areas across
sessions or weeks, and there was no 30-day composite in the strategy.

**What he says** (`eFWFD_fpW1Q`, transcript and frames read 2026-12-19):
- 10:02–10:16: "the first thing that we're looking at is where is value and how is it moving … are we in a value up
  structure, a value down structure, is value moving sideways?" He reads it on profiles alone, no candles.
- 10:33–10:56: small profiles = each RTH and ETH session; white = the weekly profiles; the large one = a composite
  over the past 30 days.
- 10:56–11:13: the composite's big HVN is "where all the business is being done" (context).
- 11:13–11:45: he boxes four weekly value areas in a row: "they are overlapping … value is migrating sideways" over
  the past month. **Frame 11:37** (MNQ, read off the axis): ≈29,712–30,100, 29,354–29,830, 29,656–29,933,
  29,365–29,928. The first two share only about 30 % of the narrower one and still count as overlapping. The week in
  progress, ≈30,600–31,000, shares nothing with them: "now we finally start making a move to the upside".
- 11:45–12:13 (frame 11:57, session profiles with VAH/VAL lines): the auction finds value "higher and higher", now
  "consolidating sideways"; three sessions cluster their VAHs into a ceiling.
- 12:44–13:07: to keep searching higher, price should "hold above prior value"; accepting below it and building value
  there means consolidation or lower.
- 14:51–15:05: "when you combine premium and discount with volume profile levels and watching how value is migrating
  session to session, day over day, week over week, now we can start stacking levels on top of each other" (with the
  GEX levels). 17:04: he checks "how value's been migrating", the gamma profile and premium / discount, "how these
  levels stack together and create confluence". 22:59: "understand value migration in higher time frame bias, looking
  at gamma, looking at premium and discount".
- He judges by value areas (VAH/VAL), not the POC. He gives no rule for combining weeks and sessions, and does not
  say he refuses trades against it. **So in the video value migration is a higher-time-frame bias and one of the levels
  stacked for confluence. It is never a location of its own.** The location he describes (12:44–13:07, 6:02–6:18) is the
  retest of a cluster of VAHs after a breakout, which is the stacked value-area location.

**Review against the video (2026-12-19):** the read (weekly + session value areas, overlap by any shared price, the
30-day composite as context) follows him. Making value up → pVAH a long location and value down → pVAL a short one is
**ours**: the operator asked for it under Location, but he uses value migration as a bias and as confluence, not as a
location. The closer builds are the stacked value-area location, and using the read as a bias or a confluence tag on
the other locations.

**What was built** (`valueMigration: boolean`, a Location source, `valueMigrationAt` in `lib/tv/ar-strategy.ts`).
First built the same day as an Environment bias with 'warn' / 'gate' modes; the operator moved it to Location (where
he puts it: "that's how the location is determined using volume", 13:16; condensed course 19:30–24:05) and the bias
modes were removed. The bias was then rebuilt, separately from the location, as `valueBias` (next section).
- Read once per session from finished sessions only (no look-ahead). 70 % value area, `valueRows` rows, from 1-minute
  candles when they cover the range.
- **Overlapping = the two value areas share any price** (`VM_OVERLAP` 0, from his frame); a step up or down is a value
  area wholly above or below the one before.
- **Weeks:** up to five weekly value areas, newest last: his four boxed weeks plus the week in progress (its finished
  sessions only). The newest pair is the weekly read; the chain is written out ("overlap → overlap → overlap → up").
  A finished week needs 3 full sessions (**ours**).
- **Sessions:** the last two full sessions' value areas. NSE has no ETH, so a "session" is the regular day.
- Direction: the sessions' step; the weeks' step when the sessions overlap; the two disagreeing = none (**ours**).
- **The location** (12:44–13:07, "hold above prior value … sellers fail to reclaim back into prior value"): value up
  → the top of the previous session's value area (pVAH) is a long location while price is above it; value down → the
  bottom (pVAL) is a short location while price is below it; sideways → no location. The zone (band `gammaBand` × ATR),
  the cancel on a close through it and the target (next previous-session level, else today's high / low) are those of
  `sessionLevels` (**ours**). With `sessionLevels` on as well, those two zones already exist and this adds only words.
- Its own location source ('value', tag "Value mig.", named "value migration pVAH …" on trades and in the funnel),
  not "previous-session level".
- Filters: its own pair, `valueMigrationRequireStack` and `valueMigrationRequireOutside` (separate from the
  previous-session level switches, and from the stacked-value location's). For these zones "outside value" reads the **30-day composite's** value area (**ours**): the zone is
  the edge of the previous session's value area, so against that one it would refuse every setup. Not replayed.
- The read and the 30-day composite (POC, value area, price above / inside / below) are written on the Location line.
  Context only, as he uses the composite.
- His multi-session ceiling (VAHs of ~3 sessions clustering) was built the same day as `valueStack` (section below).
  Still not built: the intraday "acceptance back into prior value" flipping the read during the session.
- Stacked-imbalance ratio per location (2026-12-19): `fibFillRatio`, `gammaFillRatio`, `sessionFillRatio`,
  `valueMigrationFillRatio`, `valueStackFillRatio`, `ibFillRatio`. 0 (default) = follow `stackRatio`, which is now the
  continuation's ratio and what the others inherit, so a preset with only the old `stackRatio` (3 or 4) is unchanged.
  Callers pass `stacksFor(ratio)` beside `stacks`. Replay of every recorded live session with the live settings,
  before (HEAD) and after: the same 22 trades, net −₹12,730, none added or removed.
- Backward compatible: default false; `resolveCfg` and `runArStrategy` spread the defaults under the saved config, so
  a preset or the trader's control doc without the key gets false. Chart-only (`CHART_ONLY_KEYS`): the chart's own
  edits never carry it to the live trader. Test: `lib/tv/ar-value-migration.test.mjs`.

**Replay** (2026-12-19, every recorded `live` session in Mongo, 155 session × future, live control settings, 1 lot,
`tradeMoney` charges). "HEAD" = the code before this change, in a separate worktree.

| Variant | Trades | Winners | Net ₹ | Median net ₹ | Net ₹ drop top 1 |
| --- | ---: | ---: | ---: | ---: | ---: |
| HEAD (before) | 22 | 5 | −12,730 | −514 | −15,755 |
| new, no key (= false) | 22 | 5 | −12,730 | −514 | −15,755 |
| new, on | 25 | 7 | −10,018 | −440 | −13,324 |
| the 3 added trades alone | 3 | 2 | +2,712 | +1,497 | −595 |

- No key gives exactly HEAD's 22 trades (same day, future, time, side, entry, exit).
- On keeps all 22 and adds 3: RELIANCE short at pVAL 3 Dec (+₹1,497), RELIANCE short at pVAL 10 Dec (−₹2,092), and
  TCS long 9 Dec at the gamma call wall (+₹3,307). The TCS trade is not a value-migration location: one location is
  watched at a time, so the extra zone changed which zone was active later. The two real value-migration trades net
  −₹595. **Two trades: no evidence either way. Not adopted.**
- Read at the open over the 155 session × future: sideways 82, value up 37, value down 36. So a location was on offer
  on 73 of them and the footprint confirmed on 2.
- The earlier bias gate (removed) refused 4 of the 22 trades, +₹4,392; also too few to believe.

## Stacked value-area highs as a location (built 2026-12-19, off by default, not adopted)

**What existed before:** one previous session's VAH as a location (`sessionLevels`, `valueMigration`). Nothing compared
the VAHs of several sessions, drew them as one level, or asked for a breakout before the retest.

**What he says** (transcripts and frames re-read 2026-12-19):
- `eFWFD_fpW1Q` 5:45–6:02: "You have value area high of the regular trading hours. You have value area high of the
  extended trading hours. Then the following day, we have value area high of the prior RTH." Then the overnight
  session "started breaking to the upside".
- 6:10–6:27: "this area becomes pretty important … we should be trying to hold above it … sellers fail to reclaim back
  into prior value and then we can start searching for higher prices."
- 6:27–9:53: the confirmation, shown on a footprint as an illustration ("let's just imagine for the sake of … the
  argument", 6:54; it is "a little bit higher up than what I'm pointing at", 13:16), not a trade at this box. Price comes down into the location, sellers are aggressive at the candle's extremes and get no
  further, the candle closes above, buyers step in: "sellers fail to get back below where that ceiling was that we
  built for value area".
- 12:04–12:29: "we created a ceiling here over multiple sessions that are clustering around the same area … over the
  past three sessions before last night's overnight session, we were having trouble breaking above it."
- **Frame 12:18** (MNQ): he draws a box around the clustered highs, 30,795.00–30,822.25 (27 points), from one
  session's VAH (30,795) to another's (30,822). The value areas behind it are about 140–245 points tall. The session
  after them (his overnight breakout) has value far higher (VAH ≈ 30,926). The box, not a line, is the location.
- 12:44–13:07: hold above prior value to keep searching higher; "in the event that we actually accept below prior value
  and we build value down here … we may consolidate or we may even move lower".
- `XEQGkLfirgo` 9:36–11:52 (13 Aug 2026): "price had been struggling to get past that level for weeks. Value area highs
  kept stacking in the same area and past that we did have a monthly ceiling target … if buyers are able to push above
  this level and we can actually hold outside of it and if we see sellers try and reclaim it … and they fail", it opens
  the way to the monthly ceiling. **Frames 10:00–11:40:** the level is a red box 29,900–29,950; price rose into it
  overnight and "opened up right at this level". The 5-minute OPENING candle alone is the setup: open ≈ 29,912, low 29,863
  (big sell orders at the extreme), close ≈ 29,947, delta +2,616 in total. Long 29,901.75, stop 29,861.50, box target
  30,010.25; the monthly-ceiling zone starts at 30,000. (The first notes said low ≈ 29,880 and box 29,898–29,952.)
  "After the entry … we start pushing above this area": **no breakout before the entry** in this trade.
- He gives no number for "clustering", does not say how the monthly ceiling is built, and shows only the ceiling and
  longs: no floor, no short.

**What was built** (`valueStack: boolean`, a Location source, `valueStackAt` / `stackedCeiling` in
`lib/tv/ar-strategy.ts`; chart: Location → "Stacked value-area highs (test)"). Reviewed against both videos' frames the
same day and corrected (see "Review" below).
- Read once per session from finished candles only (no look-ahead). Value areas as everywhere else: 70 %, `valueRows`
  rows, 1-minute candles when they cover the session.
- **Ceiling:** the value-area highs of 3 full sessions (`VS_SESSIONS`) cluster → the box from the lowest to the
  highest of them, exactly his box (not widened).
- **Which three sessions:** his are the three "before last night's overnight session", the one that broke out. So the
  last three are read; when they do not cluster, the three before the previous session are read, and used when that
  session closed at or above their box (it moved up into or through the ceiling, his overnight session). **Ours:** NSE
  has no overnight session, so his three profiles (RTH, ETH, prior RTH) are three regular sessions.
- **Long location:** from the open when the session opens at or above the box's bottom (since 2026-12-22: the opening
  candle can itself be the touch, as on 13 Aug), else once a candle closes there. Price trading in the box is the touch.
- **Confirmation, entry, stop:** the model's own footprint rules, unchanged (sellers aggressive, no result, dominance
  shifts; "the candle closes above").
- **Cancel:** a candle closing below the box ("back below that ceiling"). **Ours:** ONE close; he says "accept below prior
  value and … build value down here" (12:59). A later close back at or above its bottom makes it a location again.
- **Target:** the monthly ceiling past the entry. **Ours:** read as the high of the last 30 days' full sessions; when
  price is already past it, the next previous-session level, else today's high.
- **Ours:** "clustering" = the highs lie within 0.25 (`VS_SPREAD`) of those sessions' average value-area height. His
  box is 0.11–0.19 of one.
- Filters: its own `valueStackRequireStack` / `valueStackRequireOutside` (the latter reads the 30-day composite's value
  area, as `valueMigration`). The 4h trend rules apply as to every level.
- Its own location source ('stack', tag "Stacked VA"), named "stacked value stacked VAH lo–hi (3 sessions' value-area
  highs …)" on trades and in the funnel. The read is written on the Location line every day, cluster or not.
- Chart drawing: session volume profile settings → "Previous session, carried forward" → "Stacked value-area highs":
  the box across the next session, same session choice. It uses that indicator's own rows and value-area %, so it can
  differ from the strategy's by a few points.
- Backward compatible: default false; a preset or the trader's control doc without the key gets false. Chart-only
  (`CHART_ONLY_KEYS`). Test: `lib/tv/ar-value-stack.test.mjs` (13 tests, including "no key = false: same trades, skips
  and reads", his frame's numbers, his two trades' shapes).

**Review against the videos (2026-12-19), three corrections to the first version:**
1. It required a candle to close ABOVE the box first. His 13 Aug trade had no breakout before the entry (price rose
   into the box and opened at it). Now: a close at or above the box's bottom.
2. It widened a thin box to 0.5 × ATR either side (ours). Removed: the box is his, lowest to highest VAH.
3. It also traded a floor of clustered value-area lows, short (our mirror). Removed: he shows only the ceiling and
   longs.
Added: the three sessions before a breakout session (his structure: stack → overnight breakout → retest), which the
first version lost the day after a breakout.

**Replay** (2026-12-19, every recorded session, 155 session × future, 30 Nov–18 Dec, the chart's default settings,
ticks, charges included), off vs on, corrected version:

| Variant | Trades | Winners | Net ₹ | Median net ₹ |
| --- | ---: | ---: | ---: | ---: |
| Off | 48 | 11 | −32,026 | −563 |
| On | 48 | 11 | −32,026 | −563 |

- The same 48 trades, trade for trade. A per-session check (2026-12-19) found a stacked ceiling in 6 of the 155
  sessions (SBIN 11 and 14 Dec, BANKNIFTY 14 and 15 Dec, AXISBANK and ICICIBANK 16 Dec); the other 149 had value-area
  highs spread 0.3–5× a value-area height apart (median 1.6×). Price reached the box in 3 (SBIN 11 Dec, BANKNIFTY
  14 Dec, BANKNIFTY 15 Dec twice) and each time the next 5-minute candle closed below it, which cancels the long
  before any confirmation; SBIN 11 Dec and BANKNIFTY 14 Dec were also 4h sideways. So no trade is the rule working.
- **With estimated footprints on stocks (2026-12-19, Upstox 1-minute cache, 80 most-traded of the 235 symbols,
  Jan–23 Sep 2026, 5-minute candles, footprint = `estimates`, no costs):** the box was reached on 101 symbol-days in 40
  symbols and it took **23 trades** (18 symbol-days), all long. 6 winners (4 closed by the trailing stop, best +2.7R
  LEMONTREE 7 Jul 14:30, +1.1R TATACHEM 21 Apr 10:25), 4 breakeven, 13 stopped out; mean −0.31R, median −1.0R, mean
  gross −0.05 % per trade (before costs). Boxes are very thin (1–2 points, often 0.1 % of price), so stops are 0.03–0.7 %
  away and costs would dominate. One cleaner example per shape: `TATACHEM` 21 Apr 2026, box 709.69–711.07 (VAHs 709.69 ·
  711.07 · 710.75), long 710.63 stop 709.02, trailed out +1.1R. Estimates are a test switch, not the base rule (it
  confirms from recorded ticks only). Not adopted: negative on this sample.
- **Final check against the videos (2026-12-22).** Mistake found and fixed: the location was created only at a candle's
  close, so the opening candle could never be the touch, and his own 13 Aug trade was missed. Now a session opening at
  or above the box's bottom has it from the first candle. Effect: box reached on 110 stock-days instead of 105 (`test`
  preset, 80 stocks), the same 10 trades; the 155 recorded sessions are unchanged (48 trades, 3 boxes reached).
  Still different from the videos:
  - His 13 Aug flip is inside ONE 5-minute candle. The shared footprint rules need the selling and the shift in
    separate candles, at every location, so that exact candle confirms at the earliest on the next one. Since the same
    day `oneCandle` (next bullet, off by default) reads it.
  - `valueStackInsideFib` is on for new settings (the nested model, from his premium / discount videos): the box then
    counts only inside a Fib zone and the target is the Fib leg's end, not the monthly ceiling. Neither video does this;
    "volume profile levels, gamma levels, or premium and discount" (`eFWFD` 22:27). Off = his rule here.
  - The chart's box (volume profile settings) always uses his 3-session rule, not the tuning knobs.
- **`oneCandle`: both steps inside one candle (2026-12-22, off by default, chart-only, every location and `flowRule`).**
  From `XEQ` 10:45–11:32. Long: the candle makes the low since the touch; net selling in the lowest third of its range,
  which lies below its open; it closes green with its whole delta positive. The third is **ours**. Tried only when the
  `flowRule` does not confirm; not for the k41n gap recipe. It enters after the candle closes, he entered inside it
  (29,901.75; the close was about 29,947), so `entry: 'mid'` is nearer to his fill. Replay, off → on (nothing tuned):
  - 155 recorded sessions, default settings: 48 → 56 trades, net −₹32,026 → −₹34,859, median −₹563 → −₹623.
  - The same with `entry: 'mid'`: 49 → 57 trades, net −₹27,179 → −₹33,523, median −₹613 both.
  - `test` preset as saved 2026-12-22 10:41 (Fib zones, week range), same sessions: footprint confirmed 17 → 20, still 1
    trade; the same with the stacked box on.
  - 80 stocks, estimated footprints, `test` preset as of 2026-12-21 with the stacked box, no shorts, no costs: 10 → 14 trades, mean
    −0.63R → −0.67R; with `entry: 'mid'` 11 → 14, −0.56R → −0.43R. Median −1R everywhere. Too few trades to judge.
- **Tuning knobs (2026-12-21, all OURS, defaults = his rule, chart-only):** `valueStackSessions` (3), `valueStackLookback`
  (0: the tightest N of the last M sessions), `valueStackSpread` (0.25), `valueStackMinBand` (% of price, 0),
  `valueStackPrior` (true), `valueStackShort` (false: clustered lows, a short). Stock sweep on the user's `test`
  preset with estimated footprints (80 stocks, Jan–Sep 2026, gross, no costs): default 10 trades (mean −0.63R);
  2 sessions 80 (−0.26R); tightest 3 of last 5, 46 (0.00R); spread 0.5, 64 (−0.04R); min band 0.3 %, 11; plus shorts
  20; 2 sessions + lookback 5 + spread 0.5 + band 0.3 %, 399 (−0.03R); the same plus shorts 849 (+0.06R, median −1R).
  More trades, no edge before costs; the median trade is a full stop in every setting.
- **Funnel fix (2026-12-19):** the Compare funnel used to miss a location that price reached and then closed through
  (never confirmed, never timed out), for every source. Such a location now ends as "reached, not confirmed"
  (`ArSetupEnd`, `flipped: false`), only when it was not traded. Re-run on the 155 sessions: trades unchanged (48 vs 48);
  stacked value now shows 3 reached, 0 confirmed.

### Value migration as a bias, per location — `…ValueBias` (built 2026-12-19, off by default, not adopted)

How he uses it in the video: "understand value migration in higher time frame bias" (`eFWFD_fpW1Q` 22:59), one read among
the levels he stacks for confluence (14:51–15:05, 17:04). So this is the closest build to him; the location above is the
operator's choice and stays, independent of it.

- One setting per location, as the fill filters are: `fibValueBias`, `gammaValueBias`, `sessionValueBias`,
  `valueStackValueBias`, `ibValueBias`, each `'off' | 'tag' | 'block'`, default `'off'`, chart-only (`CHART_ONLY_KEYS`).
  A preset or the trader's control doc without the keys resolves to `'off'`. Dialog: "Trades against value migration"
  in each location's own section, beside its fill filters (`valueBiasOf` picks the leg's). First built the same day as
  one `valueBias` for every location; the operator asked for one per location, and the single key was removed before
  it was committed. The value-migration location has none: it only ever points with the read.
- The read is the one the location uses (`migrationAt`, weekly + session value areas, up / down / sideways), taken at the
  session start from finished sessions only. No read (fewer than two full sessions) or sideways value = nothing happens.
- A trade is **with value** (long while value steps up, short while it steps down) or **against value**. Direction
  only: it does not look at the 4h trend (`gammaCounter` and the orange "Counter" tag keep that job).
- **'tag':** nothing changes; `ArTrade.valueBias` is `'with'` / `'against'` and the trade list, the funnel's traded
  rows and its popup show "↗ With value" (green) or "↘ Against value" (red) beside the location tag.
- **'block':** an against-value trade is refused after the footprint confirms it: skip step `environment`, reason
  "against value migration (value is stepping up|down): no long|short", funnel key `'value'` ("against value migration").
  **Blocking is ours**: he gives no rule for refusing trades by it.
- **Review against the video (2026-12-19, transcript re-read):** matches him: the read is made before the session ("an
  important area that we map out in the morning", 13:07) from weekly and session value areas, and it is a higher-time-
  frame bias (22:59). Ours: one setting per location (his read is one for his whole map), and 'block' (he never says he
  refuses trades by it; "reacting to what we're seeing, not necessarily predicting", 17:36), so 'tag' is the closer mode.
  **Not built, and differs from him:** his read is conditional during the day (12:44–13:07): after the break higher, value
  should "hold above prior value"; if price "accepts below prior value and we build value down here … we may consolidate
  or we may even move lower". Built afterwards as the per-location `…ValueFlip` switch (next section); off, the read is
  fixed at the session's start.
- Tests (`lib/tv/ar-value-migration.test.mjs`): default off and chart-only, each location reads its own setting
  (another location's leaves a Fib trade alone); value up tags with and refuses nothing; value
  down tags against (tag keeps the trade) and refuses it in block with the reason and the funnel key; no read / sideways
  change nothing; a config without the key equals `'off'` (trades, skips, reads).

**Replay** (2026-12-19, every recorded `live` session, 155 session × future, live control settings, 1 lot,
`tradeMoney` charges; same code, only the setting changes):

| Variant | Trades | Winners | Net ₹ | Median net ₹ | Net ₹ drop top 1 | vs off |
| --- | --- | --- | --- | --- | --- | --- |
| off | 22 | 5 | −12,730 | −514 | −15,755 | — |
| tag | 22 | 5 | −12,730 | −514 | −15,755 | identical trades |
| block | 18 | 4 | −8,338 | −439 | −11,363 | 4 refused: net −4,392 (3 losers, 1 winner) |
| location only (`valueMigration`) | 25 | 7 | −10,018 | −440 | −13,324 | 3 added: net +2,712 |

The four refused trades: BANKNIFTY long 3 Dec (+₹774), TCS long 17 Dec (−₹2,497), BHARTIARTL short 18 Dec (−₹589),
AXISBANK long 18 Dec (−₹2,080). It is the same four the first, Environment-bias version refused, so the read did not
change. Four trades are far too few to call an edge, and the live rule still loses ₹/trade either way; **not adopted**.
Not replayed: the location and the bias together, and any variant on the trader (the setting is chart-only).
Re-run after the split into per-location settings (all five 'tag' / all five 'block'): identical to the table above.
By location, from the 'tag' run (the live settings trade Fib zones and gamma levels only): Fib with value 6 trades
+₹42, Fib against 4 trades −₹4,392 (all four refused trades), Fib on sideways value 11 trades −₹5,742, gamma with
value 1 trade −₹2,639. So only `fibValueBias` changed anything here.

### Value migration flips during the session — `…ValueFlip` (built 2026-12-20, off by default, not adopted)

His condition after a break higher (`eFWFD_fpW1Q` 12:44–13:07; the same idea at 6:02–6:47): "if we are going to be
successful in searching for value higher … then we would realistically want to hold above prior value. In the event
that we actually accept below prior value and we build value down here, we build participation down here, then we may
consolidate or we may even move lower."

- One switch per location, beside its bias: `fibValueFlip`, `gammaValueFlip`, `sessionValueFlip`,
  `valueStackValueFlip`, `ibValueFlip`, and `valueMigrationFlip` for the value-migration location. Default false,
  chart-only (`CHART_ONLY_KEYS`). Off, the morning read holds all session, exactly as before.
- On: from `VM_FLIP_MINUTES` (30) into the session, the first candle whose close sees today's developing POC (from the
  session's finished candles) at or below the previous session's VAH turns a value-up read **sideways for the rest of
  the session**; for a value-down read, the POC at or above the previous session's VAL. Sideways means the bias tags and
  blocks nothing; the value-migration location adds no new zone and refuses a confirmed one (skip step `environment`,
  reason "against value migration: today's POC … is back inside prior value …", funnel key `'value'`). With the
  value-migration location the Location line says "holding: today's POC … above pVAH …" or "flipped: …".
- Matches him: what triggers it (value built back inside prior value) and what it means (consolidation or lower, so
  sideways, not down). It latches because he gives no way back.
- **Ours:** the POC as "built value"; the previous session's value area as "prior value" (his is the ceiling of several
  sessions' VAHs, 5:45–6:02); the 30-minute wait; the value-down mirror (he shows only the move up); and applying it to
  the bias. He says it of a location ("that's how the location is determined using volume profiles", 13:16), so the
  value-migration location is its closest use.
- Tests (`lib/tv/ar-value-migration.test.mjs`): defaults off and chart-only, each location reads its own switch; value
  up with today's POC below pVAH drops the tag; value down holding below pVAL keeps the block; value down with today's
  POC back above pVAL lifts it; the location line says flipped; the flip latches when today's POC later rises above pVAH.

**Replay** (2026-12-20, same 155 recorded `live` session × future, live control settings, 1 lot, `tradeMoney` charges;
the flip on for all five bias locations, or for the value-migration location):

| Variant | Trades | Winners | Net ₹ | Median net ₹ | Net ₹ drop top 1 | vs the same without the flip |
| --- | --- | --- | --- | --- | --- | --- |
| off | 22 | 5 | −12,730 | −514 | −15,755 | — |
| tag + flip | 22 | 5 | −12,730 | −514 | −15,755 | same trades; 7 of the 22 lose their tag (read sideways) |
| block + flip | 20 | 5 | −8,152 | −439 | −11,178 | 2 of the 4 refused come back: BANKNIFTY long 3 Dec +₹774, BHARTIARTL short 18 Dec −₹589 |
| location + flip | 22 | 5 | −12,730 | −514 | −15,755 | all 3 location trades gone (RELIANCE short 3 Dec +₹1,497, TCS long 9 Dec +₹3,307, RELIANCE short 10 Dec −₹2,092): identical to off |

With the flip the value-migration location traded nothing: on each of its three days today's POC was already back
inside prior value when price came to the edge. A retest of pVAH from above usually happens on a day that has traded
inside prior value, so on these sessions the flip and the location almost exclude each other. Too few trades to judge
either way; **not adopted**.

## Location within location: levels only inside the Fib zone (built 2026-12-19, the new default)

Source: premium & discount (`y11pylpC-5M` 4:38–10:02, 11:29–15:05) and the condensed course (`WEHgjZhg5bI`
19:30–24:05). His order is a funnel:
1. bias;
2. premium or discount, meaning past the value area of the range's own profile **and** in the Fib 0.705–0.886, drawn
   one side only in the bias direction ("a location filter, not a signal");
3. the levels stacked **inside** that zone (weekly / session VAH-POC-VAL, call or put wall, composite, value
   migration);
4. the footprint decides.

The target is the range's other end, his draw on liquidity. A close past 0.886 cancels the zone.

**Settings** (chart: Location; each location card has its own "Only inside the Fib zone (premium / discount)" box):
- `gammaInsideFib`, `sessionInsideFib`, `valueMigrationInsideFib`, `valueStackInsideFib`, `ibInsideFib`. When true:
  - The level counts only while it lies inside a live Fib zone of the same direction: the week range and/or the
    swing, as `range` says; known by then; not cancelled or run past; `requireOutsideValue` honoured.
  - Price reaching the level itself is the touch.
  - The Fib zone closing past 0.886 cancels a setup at a level inside it (skip: "… is no longer live").
  - The target is the Fib leg's end, then gamma's take-profit-early rule as for a Fib zone. It is never the level the
    trade is taken at.
  - A level reached outside any Fib zone is marked once a session ("not inside a premium Fib zone") and skipped.
  - The trade carries `insideFib` (e.g. "the swing premium zone 170.50–188.60").
- `fibZones` now only means "also trade a Fib zone by itself". The Fib card stays open as the frame while any location
  is nested.
- `requireOutsideValue` is the outside-value half of his premium/discount.
- **New defaults** (`locVersion: 2`): `fibZones: false`, every `…InsideFib: true`, `requireOutsideValue: true`, and
  `range: 'week'`. The week range is his hourly "most active range" (`[C 17:59–18:59]`); the intraday swing that
  'both' adds is ours.

**Old settings are unchanged.** Presets, chart settings and the trader's control doc saved before have no `locVersion`.
- `migrateLocations` gives each missing key in `LEGACY_LOCATIONS` its old value: `fibZones: true`, `…InsideFib: false`,
  `requireOutsideValue: false`, `range: 'both'`.
- It runs wherever saved settings meet the defaults: the engine, `resolveCfg` (trader), the recorded replay, NQ, the
  dialog and Compare.
- An edit in the dialog first writes those old values out (`stampLocations`), so editing a different setting changes
  nothing here.
- The new keys are chart-only (`CHART_ONLY_KEYS`), so chart edits never reach the trader.
- A preset is "untested live" only where it leaves the old values.
- A new AR Strategy indicator, or "Reset to his defaults", starts on the new model.
- Old settings show a "Use his model" button in the Location group. It does not change `requireOutsideValue` or
  `range`, which the live trader shares.

**Replay, every recorded live session (155 sessions, 30 Nov–18 Dec, 12 futures, recorded ticks).**

*Backward compatibility:* the trader's control and all 6 saved presets, on the committed code and on this change,
give byte-identical trades (1,084 session runs).

*Old vs new model,* on the trader's control settings with the decision tree:

| | Trades | Net ₹ | Median ₹ | Winners | Net without best |
|---|---|---|---|---|---|
| Old (Fib zone by itself, levels on their own) | 12 | +13,103 | +841 | 7 | +6,163 |
| New defaults (levels inside the Fib zone, outside value required, week range) | 0 | 0 | — | — | — |
| New + previous-session levels | 0 | | | | |
| New, outside value only warns | 2 | +3,692 | +1,846 | 1 | −3,248 |
| New, gamma on its own (others nested) | 6 | +8,844 | +1,435 | 4 | +1,903 |
| Fib zone by itself on + levels nested | 0 | | | | |

*Why the Fib zone hardly trades, even before this change* (control settings, Fib zones switched on, levels off):
- Old rules (week + swing, outside value only warns): **1 trade in 155 sessions**.
- Of the Fib setups price reached, 155 were confirmed by the footprint. Every one of them except that trade was then
  refused:

  | Refused by | Setups |
  |---|---|
  | 4h sideways = no trade | 45 |
  | volume floor | 33 |
  | against the 4h trend | 21 |
  | reward ÷ risk under 1.5 | 20 |
  | fill not in a stacked imbalance | 19 |
  | outside the trade window | 13 |
  | choppy | 4 |

- 173 more setups were never confirmed.
- So the binding filters are the live settings' own: sideways block, `requireStack` and the volume floor.
- Week range only: 0 trades. Requiring outside value: 0.
- The week zone was fully outside its range's value area in 67 of 155 sessions (at 10:15). The test works; it just
  removes the few setups the other filters leave.
- The trader's control has `fibZones: false` (from its live preset). On Compare, Fib zones therefore show as
  "reached" but never confirmed.

**Not adopted for the trader.** Zero trades over 155 sessions is no evidence either way. The new model is the
chart's default; the trader keeps its settings.

Tests: `lib/tv/ar-location-nest.test.mjs` (7). The existing suites are unchanged (ar-strategy 91, value-stack 14,
value-migration 19, trader 25, …).

## Thin fair value gaps as a location — `fvg` (built 2026-12-20, off by default, not adopted)

**What existed before:** the chart already had a *volumetric FVG indicator* (`lib/tv/fvg.ts`, right-rail panel
"Fair value gaps (volumetric)", after Flux Charts: 3-candle gaps filtered by ATR size or by candle volume). It is a
drawing only: nothing in `ar-strategy.ts`, `ar-trader/` or `research/backtests/btlab/plugins.py` used gaps, and nothing
anywhere read the volume *inside* the gap's candle.

**What he says** (`34MhSJsRF_M` "You Are Trading the Wrong Fair Value Gaps", read 2026-12-20, transcript + frames at
4:25, 5:52, 11:20):
- A gap is "a three candle pattern, the gap between candle one and candle three" (0:00, 1:08). Most are noise:
  "displacement does not automatically mean that it's an inefficiency" (1:47).
- High quality (4:12–6:04, frame 4:25 / 5:52: an NQ footprint, one big down candle with almost no volume in its
  middle, circled): price "displaces very quickly … no rotation … no acceptance"; "volume is very thin within this
  candle … parts of this candle where it looks like volume barely exists"; "a low volume node, thin participation in the
  move, strong initiative buying or selling, and often stacked … imbalances near the low volume area". Stacked
  imbalances: "they're not required, but you'll typically find them here" (5:05).
- Low quality (6:12–8:13): "volume is present through the entire move … two-sided participation … no true low volume
  nodes": "displacement with acceptance", "much less reason for price to … come back and rebalance".
- "Markets do not rebalance candlestick patterns. They rebalance inefficiency" (8:47).
- Order flow "does not create entries, it just is going to filter the bad ones" (9:49); better trades: "price might
  return into that low volume zone … participation is going to build on that revisit … stacked or clustered imbalances"
  (10:05).
- **The 50 % line (CE)** (10:21–11:54, frame 11:20: a bearish gap, CE line, the footprint's thin middle): "not special
  on its own … it's only going to matter if it actually aligns with a low volume node, if it sits inside of the
  inefficient part of the move, and if order flow is going to confirm"; "it just so happens that the middle of this fair
  value gap is where this low volume node is sitting". He gives **no distance** for "aligns".
- Not in this video, from the channel notes: "the first presented FVG" of a range gets priority (`_tzRTlR0Nxs` 2:21,
  re-read 2026-12-20: "the first presented fair value gap of the range that we have marked out … whatever time frame
  you're on … I just pay a little bit more attention to these"; the range is his session-range box: Asia, London, NY or
  a custom time slot); a 5m FVG price closes through invalidates the idea (`k41nIqVZaTg` 12:02).
- **He does not say:** a timeframe in this video (his footprint candles look like 1–5 minutes; `_tzR` says "whatever
  time frame you're on"), a target, or how thin "thin" is.

**Built** (`fvg: 'off' | 'first' | 'all'`, `lib/tv/ar-strategy.ts`: `fvgGapAt`, `thinFvg`, `makeFvgLeg`, location
source `'fvg'`, tag "FVG"):
- Gap: on the strategy's own candles (5 minutes on NSE), c1.high < c3.low (bullish) or c1.low > c3.high (bearish), all
  three candles **finished and in today's session** (ours: the overnight gap is not an auction gap). Known at c3's
  close; a touch counts from the next candle.
- Thin: the **recorded-tick footprint of c2** (the displacement candle, finished before c3 exists, so no look-ahead)
  has an **air pocket inside the gap**: a run of its price rows, rows it skipped counted as 0, each at most
  `FVG_POCKET` (0.1, **ours**) of the candle's busiest row ("volume barely exists"); the candle's first and last rows
  never count. No tick footprint = not judged, no location (with `footprint: 'estimates'` the estimate is read).
- The location is **that pocket** (the one nearest the CE when several): "price returning into that low volume zone".
  Touch = price back at the pocket's near edge; the footprint confirms as at every location; a candle closing past the
  gap's far edge cancels ("if price breaks below this fair value gap and it inverses this fair value gap on the five
  minute then our trade setup is invalid", `k41n` 12:02). The CE is not a filter: the label says whether it is inside
  the pocket ("thin 875.30–875.50, CE 875.95 0.45 outside it").
- Long in a bullish gap, short in a bearish one.
- `'first'` (**changed 2026-12-20**, see below): only the first gap, **either direction**, whose c3 closes **after the
  opening range** (`ibMinutes`, 60), and only when that gap is thin (his priority read strictly; **ours**: the opening
  range stands in for his Asia range, NSE has no Asia/London). `'all'`: every thin gap from the open.
- **Still thin at the touch** (**added 2026-12-20**): the volume traded on the pocket's rows after c3 is added to c2's;
  a touch counts only while at least one pocket row is still ≤ `FVG_POCKET` of c2's busiest row. Else the gap is
  `filled` (skip "the thin part … has filled since the gap: N traded there (x× the gap candle's busiest row)"). A candle
  that traded in the thin part with no tick footprint ends the gap at the next touch (its thinness cannot be read; ours).
  The touch candle's own volume is the revisit he wants and is counted only for later touches.
- Target (**ours**, he gives none): the move's high (low) since the gap's c1, when past the entry; else the next
  previous-session level, else today's high / low. Not nested in a Fib zone.
- Re-arming (**corrected 2026-12-20**; this said "one test per gap (no re-arming)", which the code never did): like every
  level, an unconfirmed touch re-arms the gap until it has had `legTrades` (3) trades. That matches him (a later return
  is watched, `raCTiS4RNno` 18:12–18:37); the still-thin check above is what stops a gap price has already filled.
- Own filters: `fvgRequireOutside` (previous session's value area, ours), `fvgRequireStack`, `fvgFillRatio` (0 =
  `stackRatio`), like the other locations.
- Settings → Location → "Thin fair value gaps (test)"; strategy-tester labels; funnel and location tag. A trade taken
  at a gap draws it on the chart when reviewed (box c1 → exit, thin band, dashed CE, c1/c2/c3 tags); gaps that never
  traded are not drawn (the existing FVG panel still draws all gaps).
- Backward compatible: default 'off'; a missing key, `true` or any other value reads as off (`fvgMode`); no existing
  default changed; chart-only (`CHART_ONLY_KEYS`: the chart's edits never reach the trader). Test
  `lib/tv/ar-fvg.test.mjs` (18 tests, including his low-quality profile shape and the touch inside the pocket; gap/thin
  rules, 'first' vs 'all', 'first' after the opening range and either way, a later return while still thin / after it
  filled / with an unmeasured candle, overnight, and "no keys = same trades, skips, reads and ends" for keys absent,
  'off' with filters set, `fvg: true`, and an old preset).

**Validation against the videos (2026-12-20, same day, frames re-read at 4:10, 5:30, 6:06, 6:25, 7:00, 8:25,
10:12, 11:40, 12:40; `k41nIqVZaTg` 10:04–13:30 re-read):**

| His rule | Where | Built | Verdict |
| --- | --- | --- | --- |
| Gap = c1 and c3 wicks do not overlap | 34Mh 1:08 | `fvgGapAt` | as he says |
| 5-minute gap ("a 5 minute fair value gap") | k41n 10:19 | strategy's 5m candles | as he says |
| High quality: "a clear low volume node inside the candle body … thin participation through part of the move" (slide); "volume barely exists" (4:29) | 34Mh 4:29, 5:38 | air pocket ≤ 10 % of the busiest row, inside the gap | **corrected**: v1 took any single-row dip ≤ 60 % of its neighbours, which his own low-quality frame (6:19, lumpy profile all through the move) would pass; it passed 59 % of all recorded gaps. Now 45 %. The 10 % is ours |
| Low quality: "heavy volume throughout the candle, two-sided trade inside the move, signs of absorption … no clean air pocket" (slide) | 34Mh 6:12–8:13 | no pocket = not a location | as he says (two-sided / absorption not read separately) |
| "Strong initiative buying or selling" (slide) | 34Mh 5:38 | not read | not built: listed under "often show", like the stacks; c2's delta points the gap's way in 83 % of recorded gaps anyway |
| Stacked imbalances near the LVN: "not required" | 34Mh 5:05 | optional `fvgRequireStack` (at the fill) | as he says (optional) |
| "Price returning into that low volume zone" | 34Mh 10:05 (slide) | touch at the pocket's near edge | **corrected**: v1 needed price to reach the pocket's single thinnest row |
| CE matters only if it "aligns with the low volume node / sits inside the inefficient part" | 34Mh 10:29 (slide) | CE not used; label shows CE inside / outside the pocket | as he says; no distance given |
| Order flow confirms ("participation building on the revisit") | 34Mh 10:05; k41n 10:34–13:30 | the strategy's footprint confirmation | as he says |
| Direction: rejection "if the bias was still for price to go down" | 34Mh 11:28 | long in an up gap / short in a down gap; the 4h environment step as for every level | as he says |
| Close through the gap ("inverses this FVG on the five minute") invalidates | k41n 12:02 | close past the far edge cancels | as he says |
| "First presented FVG of the range" gets more attention | _tzR 2:21 | 'first' = only that gap (and only if thin) | **ours, stricter**: he says priority, not exclusivity; 'all' is the other reading. **Corrected 2026-12-20**: was the first gap each way from the open; his indicator takes the first gap either way after the range completes |
| Target: "a minimum of a one to two risk reward" | k41n 10:41 | with `fvgTrade` 'strategy' (default): the move's extreme since the gap, else a previous-session level, must be ≥ `minRR` (the live preset's 2) away, then the fixed `targetR` (live 2.2R) is the exit; with `fvgTrade: 'k41n'`: a plain 2R | **ours** in 'strategy' (a level filter he does not use); his in 'k41n' (corrected 2026-12-21: this row said `minRR` 1.5) |

Limits: on stock futures a 5-minute candle has few prints per tick row, so near-empty rows are common; 45 % of gaps
still pass. His NQ footprints are far denser. He gives no number to tune this against.

**Replay** (2026-12-20, corrected rule; every recorded live session: 155 session × future, 30 Nov–18 Dec, the trader's
live preset from the control doc via `resolveCfg(controlCfg(ctl))`, ticks, charges from `tradeMoney`, 1 lot):

| Variant | Trades | Winners | Net ₹ | Median net ₹ | Net without best ₹ | FVG trades (net ₹) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Off | 10 | 10 | 28,222 | 2,783 | 22,796 | — |
| First | 13 | 10 | 20,016 | 1,878 | 14,589 | 3 (−8,206) |
| All | 18 | 12 | 18,567 | 1,323 | 13,141 | 8 (−9,655) |

- The 10 trades of Off are unchanged in both variants; FVG only adds trades. 'First' read a thin gap in 59 sessions,
  'all' in 138; most reached gaps were never confirmed (185 / 863 funnel ends).
- 'First': 0 of 3 won (DIVISLAB 8 Dec −5,600, HDFCBANK −1,286, RELIANCE −1,321). 'All': 2 of 8 won.
- First version (single-row LVN, touch at that row), for the record: First 14 trades / +28,432 (FVG 4, +210), All 22 /
  +20,940 (FVG 12, −7,282).
- Not adopted: 3 and 8 trades are too few to judge, and both lose after charges.

**Retested gaps (2026-12-20, the user: "that gap has been retested").** Research before changing anything:
- **No "first touch only" in his videos.** `raCTiS4RNno` 18:12–18:37 (stacked-imbalance retest): "if … price pulls back
  into that area, let's say later on … I'll be watching to see if the buyers who showed up here step back in"; his
  indicator (Session Range Projections, Pine source read) never removes the first FVG, the box runs to the next session;
  `_tzR` 8:24–8:40: the month's first 4h FVG, "price has been using it". The main course (`PkzTQ2_0vpw`) mentions FVGs
  only once, in a list of pattern tools (21:04); its "repeated return to value" (1:09:20) is an environment no-trade
  condition, not a gap rule.
- **Invalidation is a close back through** (`k41n` 12:02; `raCTiS4RNno` 17:28–17:36 "if … we push back through it, then
  I'm wrong"): already built. His live `k41n` example trades a gap price had not been back to.
- **What was missing** (34Mh): "if participation was already there, then there is nothing for price to fix" (8:56);
  traders are "not really checking whether this area is actually inefficient or if price already traded heavily
  there" (9:25–9:42). We judged thinness once, from c2 only.
- The trade that raised it (HDFCBANK 8 Dec, preset `test` + 'first', −₹1,286): between the 09:25 gap and the 10:45
  touch, 136,554 traded on the two thin rows (2.6× c2's busiest row); 11 candles traded inside the gap first; the
  09:55 and 10:10 touches were refused for volume and the gap re-armed.
- His "first presented FVG" (Pine: `sessionComplete and not fvgDetected and time >= endTime`, `bullishGap` or
  `bearishGap`) is the first gap **either way after the range completes**; ours was the first each way from the open.
  The indicator's default range is "Custom" 17:00–21:00 Los Angeles, i.e. Asia.

Built (both): the still-thin check at every touch and the new 'first' (see Built above). Replay, same 155 sessions and
live preset:

| Variant | Trades | Winners | Net ₹ | Median net ₹ | Net without best ₹ | FVG trades (net ₹) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Off | 10 | 10 | 28,222 | 2,783 | 22,796 | — |
| First | 10 | 10 | 28,222 | 2,783 | 22,796 | 0 |
| All | 15 | 11 | 19,932 | 1,751 | 14,506 | 5 (−8,290) |

- 'All' lost exactly the 3 trades that entered after price had traded in the thin part: RELIANCE 1 Dec (+1,307, 0.74×
  c2's busiest row traded there before the touch), RELIANCE 9 Dec (−1,819, 0.8×), TCS 15 Dec (−853, 0.36×). The 5 left
  were on gaps price had not been back to: DIVISLAB 8 Dec −5,600, INFY 8 Dec −2,165, BANKNIFTY 15 Dec +1,751, INFY 15
  Dec −956, RELIANCE 17 Dec −1,321.
- Touches the still-thin check refused: 'all' 106 as filled + 9 for a candle with no recorded ticks; 'first' 18 + 1.
- 'First' now trades nothing: its gaps were read in 37 sessions (79 funnel ends), none confirmed. Its old 3 trades
  (DIVISLAB, HDFCBANK, RELIANCE) were all on gaps that closed inside the opening range.
- HDFCBANK 8 Dec, preset `test`: no trade either way. 'all' reads the 09:15 gap at 09:50 and refuses the 10:00 re-touch
  ("has filled since the gap: 71,933 traded there (1.4× the gap candle's busiest row)"); 'first' reads the first gap
  after 10:15 (875.70–877.45), touched 10:40, not confirmed.
- Verdict unchanged: the fixes make it follow him, not profitable. Fresh thin gaps lost −₹8,290 over 5 trades. Stays
  off, chart only.

### His FVG trade — `fvgTrade: 'k41n'` and the preset `fvg-k41n` (built 2026-12-21, chart-only, not replayed)

Re-read in full: `k41nIqVZaTg` 10:04–24:41 (his FVG + absorption example and the second example after it). With
`fvgTrade: 'k41n'` a trade at a thin FVG ignores `flowRule`, `entry`, `minRR`, `targetR`, `breakeven`, `trail` and the
runner, and is taken his way:

| His rule | Where | Built |
| --- | --- | --- |
| Absorption candle: "POC to be in the wick below the close of the candle" and "on the bid or the left side" | 10:50–11:14, 12:24 | a candle in the gap since the touch whose footprint POC is below its body (above, for a short) and whose POC row has bid > ask (ask > bid); colour not checked (his is red, −9,915, 13:38) |
| Delta flip: "goes from being in the negative … to being in the positive" | 11:22, 13:30–13:55 | the next candle: delta positive, closes green, does not trade below the absorption candle; absorption delta must be negative |
| … or the absorption candle itself flips it | 19:44–20:07 | absorption candle with positive delta after a candle with negative delta: confirmed on its own close |
| Breaking the absorption candle invalidates the setup | 15:16, 20:29 | a flip candle that trades past it does not confirm |
| Entry: a limit "one or two points above the POC", wait for the retest, don't chase | 14:12–14:53 | limit at the top of the absorption candle's POC row (bottom, for a short), rests until the flat time (since 2026-12-22, was `entryWait` candles; **ours**: one footprint row, ending at the flat time) |
| Stop "right below the candle" | 14:20, 15:32 | the absorption candle's low − `stopBuffer` × ATR (the buffer is **ours**) |
| Target "a one to two on all these examples" | 15:40 | 2R (`FVG_K41N_R`); no level filter |
| Buyers absorbed after entry (POC above the body, on the ask) "in this fair value gap that was on the way down" → stop to breakeven; POC there on the bid = "we do not care" | 15:56–16:54, 18:14; frame 16:41 | that candle, in an opposing gap overhead (a bearish 3-candle gap made after the trade's gap and before the fill, above the entry, not closed through), moves the stop to the entry; otherwise held to the target or the stop. Corrected 2026-12-21: first built as "in the trade's own gap", which the frame contradicts (the candle he acts on, ~20,905, is above his gap's top ~20,878). The window of gaps is **ours** |

**Ours / not in the video:** the flip candle must be the very next candle; no size for "a big difference in change";
his second example's London-high target (20:59) is not modelled. Needs recorded-tick footprints (no footprint = no read).

**Preset `fvg-k41n`** (saved to `ar_presets` 2026-12-21): the user's preset `test` with every location off except
`fvg: 'all'` (fibZones, gammaLocations, sessionLevels, ibLevels, valueMigration, valueStack, weeklyLevels,
levelFailure, continuation off), `fvgTrade: 'k41n'`, `runner: false`. The rest of `test` is kept (4h structure
environment, sideways block, `minVolume` 1, window 09:15–15:15). The control doc and the live trader are untouched;
`fvgTrade` is in `CHART_ONLY_KEYS`.

**Tests:** `lib/tv/ar-fvg.test.mjs`, 23 (5 new: the full trade to the 2R target; POC on the ask / in the body refused;
no flip / a flip candle that breaks the absorption candle refused; self-flip; breakeven on buyer absorption vs a POC on
the bid). Old presets without the key are unchanged (the backward-compat test runs `fvgTrade: 'k41n'` with `fvg` off).

**Replay:** not run; the operator stopped it to run it later (first 60 of 155 sessions only, not reported).

### Review against both videos (2026-12-21) and two fixes

Both transcripts re-read in full (`34MhSJsRF_M`, `k41nIqVZaTg`) with frames at k41n 10:06, 16:08, 16:41. Matches: the
3-candle gap, thin only, the return into the low-volume part, the still-thin check, CE never an entry, the 5-minute
close through cancels, no trade against the gap, the absorption candle, the flip, the POC limit, the stop, 1:2.
Fixed:
1. **Breakeven trigger** (row above): buyer absorption in an opposing gap overhead, not in the trade's own gap.
2. **Gaps live across sessions.** Before, every FVG zone died at the next session's open (it carries a `level`, and
   levels end with their session). His k41n gap was made by the 13:55 candle (frame 10:06) and traded in the next
   session's Asia hours; `_tzR` 8:24: "price has been using it" all month. Now a thin gap lives until it is closed
   through, filled or used; a touch from the last session ends at the open (the confirmation window does not carry
   over), as the week range's does. No age limit (he gives none). Its three candles must still be in one session (ours).
Also: his FVG trade now never becomes a runner, whatever `runner` says (he takes the 1:2, 18:22).

Not changed, our rules that could refuse his k41n example (no data to settle it):
- **Touch at the thin part** (34Mh 10:05) vs **the whole gap** (k41n: his absorption candles wicked only into the top of
  a ~90-point gap, 20,787–20,878; the gap was marked on candlesticks, so its thin part cannot be seen).
- **`confirmWithin`**: this section first said he sat in the gap ~11–12 candles before the absorption candle. Wrong: read
  off his delta strip it is 4 (17:15 → 17:35), so 10 (and the default 6) allows his example. See the third review below.
- Strategy-wide steps he does not show (window, 4h trend, sideways block, `minVolume`); his second example's London-high
  target (21:12, discretion).

Tests: `lib/tv/ar-fvg.test.mjs` 27 (new: breakeven in the gap left on the way down; none inside the trade's own gap;
yesterday's gap is today's location; yesterday's touch does not carry over; no runner). `lib/tv` 475/475, tsc clean.

### Second review, all four videos (2026-12-21) and three more fixes

Re-read in full: `34MhSJsRF_M`, `k41nIqVZaTg`, `_tzRTlR0Nxs`, `raCTiS4RNno`; every code path an FVG setup goes through
(gap, thin test, zone, still-thin, environment, path, confirmation, entry, stop, target, management); two real trades
traced candle by candle (BANKNIFTY and TCS, 30 Nov, preset `fvg-k41n`). Fixed:
1. **No counter-trend FVG.** An FVG zone shares the level environment check (`gammaEnvCheck`), whose `gammaCounter`
   ('extremes' in the presets `test` / `fvg-k41n') let a level be traded against the 4h trend after an extended move:
   his gamma-level rule (28 Apr put wall, 18 May HVL). His FVG trades go with the bias ("if the bias was still for price
   to go down", 34Mh 11:28; failures come from "going against the higher time frame analysis", k41n 18:45). Now an FVG
   against the trend always fails, whatever `gammaCounter` says.
2. **The whole POC row in the wick.** The absorption test compared the POC row's middle with the body; on BANKNIFTY 30
   Nov 12:55 the row 64,300–64,305 straddled the close 64,303.6 and passed. Now the whole row must be below the body (a
   long; above it for a short), as must the buyer-absorption row for the breakeven move (above the body). That trade is
   gone; the day's other setup (11:10 absorption, 11:15 flip) was refused because the limit at 63,985 was never reached.
3. **Citation.** "A later return is still watched" cited `raCTiS4RNno` 18:12, which is about stacked-imbalance areas
   (his continuation model), not gaps. Now cited to 34Mh (no first-touch rule) and `_tzR` 8:24.
Also: the "filled" refusal now says what is checked ("every row of it now holds over 10 % of the gap candle's busiest
row"); before, it printed the total as a ratio rounded to one decimal, which read "0.1×" when it was 0.14×.

Corrected statement: the option `fvgRequireStack` ("Fill must be in a stacked-imbalance zone") checks a stack at the
fill price, not his stacked imbalances. His are (a) in the gap's middle candle near the low-volume node, "often" (5:38),
and (b) on the return, showing control (10:05). Neither is required in his videos and neither is checked.

Checked and fine: the path step cannot refuse an FVG zone (the move's extreme since the gap is always past the thin
part); volume traded during the return is the revisit's participation (10:05), not "already traded heavily" (9:34), so
the still-thin check reads only what traded before the touch.

Tests: `ar-fvg.test.mjs` 29 (new: a straddling POC row is refused; FVG against the trend fails under 'block', 'warn' and
'extremes' while a gamma level keeps its own rules). `lib/tv` 477, tsc clean (one timing test,
`ar-stock-recorder.test.mjs`, failed once under full-suite load and passes alone 3/3; not FVG code).

### Third review, against his chart frames (2026-12-22) and two more fixes

`34MhSJsRF_M` and `k41nIqVZaTg` re-read in full; k41n frames at 12:18, 14:26, 15:03, 16:48 read candle by candle
(5-minute, delta strip): first dip into the gap 17:15 → absorption 17:35 (delta −915, POC ~20,862, gap 20,787–20,878) →
flip 17:40 (+156) → fill **18:00** → buyer absorption 18:25 (POC ~20,915, on the ask, above the body) in the gap left on
the way down (~20,904–20,922). Our rules on that sequence differed in two places, both fixed for `fvgTrade: 'k41n'` only:
1. **The order rests until the flat time.** It was cancelled after `entryWait` (3) candles; his filled on the 4th after
   the flip, so his own trade would have been missed. He gives no limit ("we want to see it come back, we need to be
   patient", 14:44). OURS: ending it at the flat time, and keeping it even if price first runs to where the target is.
2. **The POC itself must be in the gap** (its row at least partly): "absorbed by the buyers somewhere in this area" (11:54),
   "a POC at the key area" (6:59). Before, a candle that only dipped into the gap passed with its POC above or below it.
   Same for the breakeven candle: "absorbed a little bit in this fair value gap" (16:47). OURS: read strictly, so a POC
   one row under the gap's edge is refused.

Before / after, 14 recorded sessions (30 Nov + 8 Dec, 7 futures, preset `fvg-k41n`): 1 trade → 0. RELIANCE 30 Nov long
(+2R before charges) is gone, its POC row 1387.00–1387.25 being under the gap 1387.40–1389.60; BANKNIFTY 30 Nov's unfilled order is
gone too (POC 63,980–63,985 under 64,000–64,040). Far too few to judge profit; the 155-session replay is still to run.

Still open: a touch needs the thin part nearest the CE (34Mh 10:05), while his k41n absorption low (~20,837) stopped above
the CE (~20,832). His frames do not show which rows of that gap were thin, so whether we would take it is unknown.

Tests: `ar-fvg.test.mjs` 32 (3 new), `lib/tv` 489/489, tsc clean.

## Whole-model calculation audit (2026-12-09)

**Method.** Each step was recomputed independently, without the engine's helpers, from NIFTY futures bars (30 Sep – 9 Dec;
15m, 5m and 1m) and compared with `runArStrategy`. Runs used the chart's config and the defaults, with gamma
snapshots and the front-month volume cut-off.

**Correct, matching exactly:**
- **Environment.** The 1h and 4h candles are anchored 09:15 / 13:15, as TradingView does, and use closed candles
  only. The 4h structure, the choppy-hour rule and relative volume matched on all 1,228 15m candles; 0 mismatches.
- **Location.**
  - ATR is Wilder's (the TradingView method), with 0 differences.
  - Swing pivots and their confirmation candles match (127 on 15m, 344 on 5m).
  - The 0.705 / 0.886 zone edges match, as do the week range, touch (by wick) and cancellation (by close past
    0.886).
  - Gamma bands are 0.5 × ATR. Previous-session levels were validated separately (section above).
- **Footprint.** Estimated footprints keep every 1-minute bar's volume, and each candle's total equals its volume.
  Delta, the `range` and `tree` sums, LVN, stops and `flipShare` match on all 33 trades. Shorts mirror longs.
- **Trade mechanics.** On 33 closed trades the entry, gap fills, stop before target on the same candle, runner,
  breakeven (0.9R, charges + 0.5R) and flat time all matched an independent simulator: exit candle, price and outcome.
- **Charges.** The rates are statutory for NSE futures from 1 Apr 2026: STT 0.05% on the sell side, exchange
  0.00183%, SEBI ₹10 per crore, stamp duty 0.002% on the buy side, GST 18%. ₹ per trade matched to the rupee.

**Fixed (2026-12-09):**
1. **`flowRule: 'range'` treated an equal low as a new low.** On 23 Nov 5m, 11:00 and 11:05 both made 25640.00, and
   the 11:05 recovery candle counted as selling. It is now strict, as in `stepLeg` and the tree rule. Test added.
2. **A touched zone stayed "reached" forever.** Once touched, a Fib leg never ended when price ran past its end, and
   a touched leg that was not the location never aged.
   - Example: a swing zone touched on 7 Dec became the location on 8 Dec, 316 points above it.
   - Now a touched Fib leg ends ('extended') when price passes the leg's end.
   - A touched leg that isn't the location expires after `confirmWithin` candles. A week range re-arms instead.
   - A target already behind the entry is refused; `rr` used `Math.abs`, so it could not catch it.
3. **The touch was backdated before the swing was confirmed** (operator's call, same day). On 15 of 126 legs on 15m
   (47 of 343 on 5m) the zone was reached before the swing counted, so the order-flow tally started at candles before
   the leg could be drawn. A swing or week-range leg now carries `knownAt`, its end swing's confirmation candle. A
   touch counts only from there; "ran past its end" and the 0.886 cancel still replay from the swing's end.
   - Example: 23 Nov 5m, swing 25712.5 → 25848.3, confirmed 10:10. The touch is now 10:10 (was 10:00) and the selling
     tally is 10:10 only (was 10:00–10:10). It still confirms at 10:15 with the same entry and stop.
   - Effect: 0 trades changed in any of the 8 runs (15m and 5m × chart config, no session levels, defaults,
     defaults + range).
4. **The tree rule read around gaps in the recorded ticks** (operator's call, same day). Under `footprint: 'ticks'` a
   candle at the level with no recorded ticks was skipped, and the failed aggression was picked from the others.
   `failedAggression` now refuses when any candle at the level is unread, reporting how many ("no recorded-tick
   footprint for 2 of the candles at the level"), as `range` already did. Test added.
   - Example: ticks only on 18 Nov 13:00 and 13:15. It used to confirm; it is now refused.
   - Effect: 0 trades changed in the 8 runs, and the trader's replay-check for 30 Nov – 9 Dec is unchanged.
   - Matters live: a gap in the feed (e.g. 30 Nov until 10:05) can no longer feed a half-read confirmation.
5. **The "recorded ticks" label checked only two candles** (same day). `range` now says recorded ticks only when
   every candle it summed (touch → confirming candle) had them. `tree` does so only when every candle at the level
   since the touch, plus the flip candle, had them. `flow.source` follows the label.
   - The older rules and the continuation entry read exactly the two candles they check, so they are unchanged.
   - Test added; it fails on the old check. Label only: 0 trades changed, replay-check unchanged.
6. **The confirmation window crossed the session break** (same day). A zone touched at 15:15 on 8 Dec "confirmed" at
   09:30 on 9 Dec, off the 09:15 candle; its range read summed delta across the overnight gap. Now a session's first
   candle ends the window of any zone touched in the previous session, as a window that ran out does.
   - A week range re-arms and can be touched again today.
   - A swing zone retires; the skip says "the session ended before a confirmation".
   - Found with it: gamma and previous-session level zones belong to their own session, but a touched one stayed
     the location into the next day. 25 Nov's POC (the pPOC for 26 Nov) was still the location on 27 Nov, and
     summed delta from 14:30 the day before. Such zones now end at the break, touched or not.
   - The first candle of the session then chooses afresh, so today's zones are read from 09:15.
   - Effect:
     - With gamma and the volume cut-off (the chart's runs): 0 trades changed.
     - Without them: the cross-session trade (8 Dec 15:15 → 9 Dec 09:30, 26117.5) is gone in the defaults runs.
     - No run now confirms a touch from an earlier session.
     - Test added; it fails without the fix. Trader replay-check unchanged.
- **Bars after 15:30: not a bug, left as they are** (checked 2026-12-09). They are real trading, not junk.
  - The NIFTY future traded to 15:40 on every day from 30 Sep to 4 Dec (last 1m bar 15:39), and to 15:45 from 7 Dec
    (last bar 15:44).
  - The bars have real ranges and volume, about 2% of the day's volume (median).
  - The cash market has no such tail: large stocks stop at 15:14 apart from the flat closing print (`cvd.ts`).
  - The engine anchors its 1h and 4h candles at 09:15 (1h: 09:15 … 15:15; 4h: 09:15 and 13:15), as TradingView does.
    So the last minutes belong in the 15:15 1h and 13:15 4h candles. Dropping them would make the candles wrong.
  - The real gap is in recording. The live trader stops at 15:31 (`CLOSE_MIN` 15:30 in `ar-trader/calendar.ts`; 9 Dec's
    last stored tick is 15:31:00), and so does the Mac recorder (`RECORD_UNTIL` in `tick-recorder.ts`). The last
    10–15 minutes have no recorded ticks, so their footprints are estimated (or missing with ticks only).
  - That does not reach a decision: entries stop and positions flatten at 15:15. The next day's history comes from
    Upstox REST, which has the full tail, on the chart and in the trader alike.
  - **Fixed 2026-12-10 (operator: "record to 15:45"):**
    - The trader's `CLOSE_MIN` is now 15:45, so it exits at 15:46. Its reconnect-on-silence check stops at 15:40
      (`QUIET_FROM_MIN`), the earliest close seen.
    - The Mac recorder's `RECORD_UNTIL` is now 15:45. The chip still calls a silent recorder "stalled" only before
      the cash close at 15:30.
    - The deploy smoke test now waits until 15:50.
    - A replay of 9 Dec now stores 390 minutes to the 15:44 candle (was 376, to 15:30).
    - Replay-check is unchanged.
7. **Replay leaked future minutes into the forming candle's footprint.** Display only: `formingLast` blocked
   confirming on that candle.

Effect on trades: 15m chart config lost the 18 Nov 13:15 week-range long (+₹1,304). It had counted selling from a
touch 3 hours old; re-touched at 12:30, it confirmed at 13:30 into a choppy hour. 5m gained two trades (12-01
10:10 pPOC −₹2,881 for the chart config; 11-18 11:05 +₹306 for defaults). The live trader's replay-check for
1–9 Dec is unchanged.

**Open design questions (not changed):**
- **The week-range trend label** comes from the current week range, not from the (sticky) older one being judged.
  Display only so far.
- **Pre-existing, not from these fixes:** replay-check 30 Nov and 1 Dec differ from the live bookings. 30 Nov is
  the live feed's frame loss until 10:05. On 1 Dec the live booking differs from the replay. Breakeven moved one candle
  later in replay, then trailed. Committed HEAD shows the same difference.

## Stretch rule v2, `flowRule: 'range2'` (built 2026-12-20, chart-only, not adopted)

Why: checked against the video again (`eFWFD_fpW1Q` 17:36–22:04), `flowRule: 'range'` (v1) does what its text says but
(1) counts ALL selling from the touch to the low as absorbed, also the selling that was moving price down ("rewarded"),
and (2) never asks whether the buyers got a result unless `rangePast` is ticked. v1 is unchanged.

v2 (`range2Read`), long side, shorts mirror:
- **Absorption:** the stretch ends at the lowest low since the touch and starts at the earliest candle from whose open
  price closed, at the low candle, at most `range2Move` × ATR 14 lower. Its summed delta must be selling. If even the
  low candle alone closed further down, there is no absorption yet.
- **Shift:** delta summed after the low ≥ `range2Share` × that selling, on a candle that closes green AND above the low
  candle's high.
- `range2Move` 0.5 and `range2Share` 0.25 are OURS; he gives no numbers.

Replay, 155 recorded sessions (30 Nov–17 Dec, ticks, live settings, `confirmWithin` 10 for the stretch rules), net of charges:

| Rule | Trades | R | Net ₹ | Median net ₹ | Net winners | Stops | Net without the best trade |
|---|---|---|---|---|---|---|---|
| tree (live) | 22 | +1.82 | −12,730 | −514 | 5 | 7 | −15,755 |
| v1 (share 0.25) | 12 | +8.95 | +9,510 | +370 | 7 | 2 | +6,154 |
| v1 + close past the low candle | 8 | +3.98 | +8,121 | +911 | 5 | 2 | +4,765 |
| v2 move 0.25 / share 0.25 | 5 | +2.50 | +1,454 | −396 | 2 | 1 | −1,569 |
| **v2 move 0.5 / share 0.25 (default)** | 7 | +3.30 | +3,974 | −135 | 3 | 2 | +667 |
| v2 move 0.5 or 1 / share 0.5 | 5 | +4.07 | +5,501 | +1,101 | 3 | 1 | +2,195 |
| v2 move 1 / share 0.25 | 6 | +3.07 | +4,369 | +483 | 3 | 2 | +1,063 |
| v2 move 2 / share 0.25 | 8 | +4.10 | +8,072 | +724 | 5 | 2 | +4,716 |

v2 is closer to his words and did worse than v1 here. At the default it keeps one v1 trade as it was (ICICIBANK 15 Dec),
confirms four one candle later (two then stop out or earn less: NIFTY 2 Dec +2.58R → +0.93R), drops seven (among them
RELIANCE 1 Dec +3.87R and DIVISLAB +0.67R) and adds two (TCS 9 Dec +1.69R, NIFTY 16 Dec +0.23R). Waiting for the close
past the low candle costs entry price; the stricter absorption removes winners and losers alike. 5–12 trades per arm
and 11 arms: nothing here is decided. Not adopted; re-test as recorded days accumulate.

### Stretch rule v2 with a pull-back entry, `range2Entry: 'level'` (built 2026-12-20, chart-only, not adopted)

`range2Entry: 'level'` puts a limit at the low candle's high (a short: its low) instead of entering at the confirming
close, and keeps the stop beyond the low. Replay on the operator's preset `imb_fixedR_against4h` (entry at the close, min
reward ÷ risk 2, 2.2R target, stacked-imbalance at the fill, `confirmWithin` 10, 155 recorded sessions), net of charges:

| Rule | Trades | R | Net ₹ | Winners | Stops | Net without the best trade |
|---|---|---|---|---|---|---|
| v1 (stretch rule) | 12 | +26.05 | +32,579 | 12 | 0 | +27,153 |
| v2, enter at the close (0.5 ATR, 25%) | 2 | +2.51 | +6,483 | 2 | 0 | +893 |
| v2, limit at the low candle's high (0.5 ATR, 25%) | 5 | +1.40 | −1,451 | 2 | 3 | −4,426 |
| v2, limit at the level (1 ATR, 25%) | 7 | −0.60 | −4,104 | 2 | 5 | −7,079 |

The limit adds trades (the reward ÷ risk gate now passes) but 14 of the orders never filled ("pull-back never came"),
and the fills it got were the pull-backs that kept falling: 3 of 5 stopped out. Not adopted; v1 stays the stronger
reading on these days, and 2–7 trades is not enough to decide anything else.

### The confirmation on 1-minute candles, `flowRule: 'minute'` (built 2026-12-23, chart-only, not adopted)

Why: in his entry video (`CG5Lf8MGjt0`, both examples on a 1-minute footprint) the failure and the turn happen within
minutes; every rule of ours needs a later 5-minute candle. `lib/tv/ar-minute.ts` asks the two questions of `range2` on the
1-minute candles since the first one that reached the level:
- **Push gets no result:** net buying (a short) over the minutes ending at the highest high, over which price closed at
  most `range2Move` × the 1-minute ATR 14 higher.
- **The other side gets one:** a LATER minute closes red and below that minute's low, with net selling since the high of at
  least `range2Share` × the push. He never takes absorption alone (6:03–6:20).
- The turn must come inside the 5-minute candle being decided and still stand at its close.

His: the order (level, failure, turn), the 1-minute candles. **Ours:** both numbers (0.5 and 0.25, he gives none), "closes past
that minute" as the meaning of "rewarded", and **entering at the 5-minute close** (he enters on the minute). Deciding inside
the candle would need the level, trend and stop as they stood at that minute; read from the finished candle they would be
look-ahead. Recorded ticks only, never estimates. The trader maps it to his decision tree unless a preset is made live on purpose.

Replay, 191 recorded sessions (30 Nov–23 Dec), net of estimated charges. "His location" = `imb_fixedR_against4h` with Fib zones on,
levels only inside them, outside value, no volume floor and no required stack (range stays week + intraday).

| Settings | Rule | Trades | Net winners | Net ₹ | Median ₹ |
|---|---|---|---|---|---|
| `imb_fixedR_against4h` | range (live) | 17 | 14 | +25,720 | +1,312 |
| | **minute** | 13 | 7 | +3,990 | +374 |
| His location | range2 | 6 | 2 | −4,409 | −2,016 |
| | **minute** | 31 | 9 | −37,049 | −1,654 |
| His location, 4h sideways warns | range2 | 11 | 5 | −3,482 | −1,349 |
| | **minute** | 41 | 10 | −53,013 | −1,725 |
| Strategy defaults | tree | 13 | 5 | −9,542 | −1,131 |
| | **minute** | 6 | 1 | −6,001 | −958 |

It confirms far more setups and most of them stop out: on 1-minute candles a small pause passes for a failure. The SBIN
short of 22 Dec is still taken. The live preset was chosen on many of these days, so its own row is flattered. **Not adopted.**
Presets with any other rule are unchanged: 3 presets × 191 sessions gave the same trades, skips and checklists as before.

## Sixth source: "Order Flow + DeepCharts = My $10K Months" (`KYzWjSurVqE`, read 2026-12-20) and `levelFailure` (chart-only, not adopted)

His method here is three questions: **Where** (a level marked before the open: weekly VAH ≈ 27,500 NQ, also a round number),
**Who** (big trades / delta at it; NQ big trade = 75 contracts on 1m, 150 on 5m, 2:01–4:20), **Did it work** (the only
question that gives the trade, 19:30). His real trade (10:00–12:20): price fell to the level, buyers stepped in and the delta
built but price went nowhere, sellers re-engaged and pushed below: SHORT on the push through, stop above the buyers' failure,
~1:1 (funded account). The mistake he shows: buying the first buy bubble at the level. His long confirmation (14:04): buyers
push up, sellers fail HIGHER than the first time, buyers re-engage (a second leg with a higher low). Charts are MNQ 1m,
2000- and 5000-volume bars and NQ 1m, 5m for execution.

Matches ours: Where/Who/Did-it-work = Location/Confirmation; no footprint reading away from the level; skip when unclear.
Differs: we CANCEL a touched level that price closes through (`ar-strategy.ts` "accepted beyond it … idea cancelled"), so his
shown trade was one we never took; no higher-low second-leg confirmation; levels armed all day, not 1–2 pre-market; time bars.

`levelFailure` (new, off by default): a gamma or previous-session level price touched and then closed through becomes the
same band for the other side, already touched (the defence = candles after the touch), read by the configured footprint rule;
stop beyond the failure's extreme. Replay, 155 recorded sessions, preset `imb_fixedR_against4h`, rules tree / v1 / v2, off vs on:
**no trade came from it under any rule.** It created about 24,700 mirror setups (≈160 per session: with pLVN/pPOC/pVAH… on, every
crossing of any level is a "failed defence"), 160 passed the footprint and all 160 were refused by the other steps (4h sideways
48, against the trend 53, volume 32, choppy 16, outside the window 11). The only change was side effects of the mirror zone
becoming the active location: v1 12 → 11 trades (R 26.05 → 20.65, net ₹32,579 → ₹29,898), tree 14 → 15 (₹17,460 → ₹20,101).
Reading: the definition is far too loose for his one-or-two pre-marked levels. Next test would be restricting it to the
key levels only (PDH/PDL/pVAH/pVAL/pPOC and the session's key gamma levels, no LVN/HVN nodes) and the first touch of the day.

`levelFailureKey` (added 2026-12-20, off by default): only PDH / PDL / pVAH / pPOC / pVAL and the gamma levels (no pLVN nodes), and
only the first touch of each level per session. Same replay, same preset, tree / v1 / v2, off vs on: **still no trade from a failed
defence on any recorded day** (the setups reached are counted over the earlier days loaded for context too, so ~8,000 is inflated).
Confirmed by the footprint but refused by the other steps: tree 158, v1 94, v2 45 (4h sideways and against the trend most, then not
enough room to the target, volume, choppy, outside the window). Side effect only: v1 12 → 12 trades with one swapped (R 26.05 → 22.85,
net ₹32,579 → ₹30,201); tree and v2 unchanged. Reading: on these 15 days the failed-defence read never passes the environment and
room checks, so it adds nothing; a trade like his needs the 4h to agree and room to a target, which the preset's 2R minimum asks for.
Not adopted.

**Level failure as its own run (2026-12-20).** Under `parallelZones` the mirror zones used to share a run with the gamma and previous-session
zones and displaced one trade (v1 12 → 12 with one winner swapped for a loser, ₹32,579 → ₹30,201). They now run as a separate source
(`failureOnly`: the levels are followed, only their failure zones traded) and yield to any other reached location when there is one run:
trades and profit are identical to off under tree / v1 / v2. Checked the same way for the previous-session bundle (session levels + value
migration + stacked value share one run): together 8 trades, R 20.75 = the same trades as the three alone (6 + 2 + 0). No interference there.

## Weekly value-area levels as a location — `weeklyLevels` (built 2026-12-20, off by default, chart-only, not adopted)

**Checked first: nothing did this before.** Weekly value areas existed only inside the value-migration bias
(`valueMigrationAt` / `vaStep` in `apps/web/lib/tv/ar-strategy.ts`: up to five weekly value areas compared up / down /
overlap, a bias, never a zone). `sessionLevels` (`previousSessionLevels`, `makeSessionLeg`, `sessionTarget`) reads ONE
previous session; `valueStack` reads three daily sessions. No weekly VAH / POC / VAL was ever a place to trade.

**What he says** (re-read 2026-12-20, transcripts):
- Condensed course `WEHgjZhg5bI` 19:45 and 20:28: "sitting in this area is maybe the weekly value area high and we also
  have the call wall … levels that are beginning to stack inside of premium" — the weekly VAH as a level *inside* the Fib
  premium zone ("location within location"). 20:50–21:30: he marks levels from the ETH and RTH profiles, the 30-day
  composite "and the weekly profiles" (the white ones). 23:50: "looking at volume profile levels, looking at the weekly
  levels as well as … premium and discount".
- "Order Flow + DeepCharts" `KYzWjSurVqE` 2:01–2:18: "this is the weekly volume profile … where weekly value area high is
  sitting, where the POC is sitting, and … weekly value area low. Now, this is a developing profile. It's the profile for
  this week." 6:17–6:34: "the first thing that I look at is where has the week been building value … these are developing
  profiles". 7:37–8:10: "we'd want us to stay above weekly value area high … if we … can't actually hold outside of weekly
  value area high, then … we come back into the value area where we've been building value all week." 8:54–9:01: "This is
  the most important level I'm watching the entire day … we thought about that before the market ever opened." His trade
  (10:00–12:20): buyers stepped in at it and failed, he SHORTED on the push back through, stop above the buyers' failure,
  target ~1:1 (funded account) — the failure case, which `levelFailure` models.
- `eFWFD_fpW1Q` 10:33–11:45 (weekly profiles boxed for value migration) is the bias, already built; not duplicated.

**Settled:**
- *Which week*: his profile is the **developing** week (this week so far). At the open that is the current week's finished
  sessions. On NSE's Monday nothing of the week has finished, so we use the last finished week (OURS: his Sunday-evening
  Globex session has no NSE match). A "last finished week" option is there too.
- *Levels*: he names all three (VAH, POC, VAL); his trades use the VAH. All three are built.
- *Direction / invalidation*: above the level = long if sellers fail there ("hold above"), below = short if buyers fail; a
  close through the band cancels ("can't hold outside … back into the value area"). With `levelFailure` on, that close
  through becomes his short.
- *Target*: his is "back into the value area" / ~1:1. OURS: the next weekly level past the entry (wPOC from wVAH going
  down), else as a previous-session level (next of those, else today's high / low).

**Built** (`apps/web/lib/tv/ar-strategy.ts`): `weeklyLevels: 'off' | 'developing' | 'last'` (default 'off'; `weeklyMode`
reads anything else as off), `weeklyLevelsAt` (full sessions ≥ 3 h, Monday-based weeks as `valueMigrationAt`, a finished
week = 3+ full sessions, 70 % value area from 1-minute candles when they cover it; only sessions finished before today, so
no look-ahead), zones made with `makeSessionLeg` (band `gammaBand` × ATR, OURS) and flagged `wk`, source `'weekly'`, their
own `weeklyRequireOutside` (reads the 30-day composite's value area, as `valueMigration` / `valueStack` do: OURS),
`weeklyRequireStack`, `weeklyFillRatio` (0 = `stackRatio`), `weeklyInsideFib` (default true with `locVersion` 2, false in
`LEGACY_LOCATIONS`). No value bias / flip of its own. Parallel runs give it a run of its own; level failure
includes it. UI: "Weekly value-area levels (test)" card in `indicator-dialog.tsx`, labels in `strategy-tester-panel.tsx`,
tag "Weekly VA" (`location-tag.tsx`), funnel row (`location-funnel.tsx`, `recorded-futures.ts`), all keys in
`CHART_ONLY_KEYS` (the trader's control is never given them by the chart). Not drawn on the chart yet.
Tests: `lib/tv/ar-weekly-levels.test.mjs` (6): defaults / stray values off, own switches, last vs developing week and
Monday fallback, no look-ahead, location lines, funnel end, and keys absent = off = old preset (no `locVersion`) =
off with every other weekly key set, single run and side by side: identical trades, skips, reads and funnel ends.

**Replay, 155 recorded live sessions (2026-11-30 → 12-18), config `resolveCfg(controlCfg(ctl), !!ctl.live)` = the trader's
own (live preset `imb_fixedR_against4h`: flowRule 'range', session levels on, Fib zones off, parallel, minRR 2, targetR
2.2, runner, breakeven off), priced with `tradeMoney`, 1 lot:**

| Variant | Trades | Winners | Net ₹ | Median ₹ | Net without best | Weekly trades (won) | Weekly net ₹ |
|---|---|---|---|---|---|---|---|
| off (baseline) | 10 | 10 | +28,222 | +2,783 | +22,796 | — | — |
| developing week, on its own | 13 | 8 | +11,712 | +893 | +6,758 | 7 (2) | −5,392 |
| developing week, only inside the Fib zone | 11 | 10 | +27,431 | +2,572 | +22,005 | 1 (0) | −791 |
| last finished week, on its own | 16 | 9 | +11,756 | +841 | +6,802 | 8 (1) | −8,014 |

On their own, weekly zones were reached in ~90–100 of 155 sessions and the footprint confirmed ~100 of them; 7–8 became
trades, mostly losers, and they displaced baseline winners (the parallel merge takes one position at a time). Nested in
the Fib zone (his "location within location"; note this preset has Fib zones off as a location but the frame is still
read) only 1 trade, a −₹791 loser. **Not adopted.** Small n: 1–8 trades decide nothing either way.

**Baseline finding: why two replays of the same sessions disagreed.** `controlCfg(ctl)` = `{...nse, ...shared,
...live.cfg}`: it includes the saved preset made live, which `trader.ts:187` uses (`resolveCfg(controlCfg(control),
!!control.live)`), so it IS what the live trader trades today. `resolveCfg({...ctl.nse, ...ctl.shared})` drops the live
preset (93 keys); the control's own nse/shared hold almost nothing (0 and 1 keys), so it is essentially the defaults, 21
settings apart (flowRule tree vs range, Fib zones on vs off, session levels off vs on, minRR 1.5 vs 2, targetR 0 vs 2.2,
entry lvn vs close, parallel, breakeven 0.6 R vs off, trail candle vs off, …). The FVG session's 10 / +₹28,222 is the
trader's config (reproduced exactly here); the value-migration session's 22 / −₹12,730 replayed the defaults (also
reproduced exactly: 22 trades, 5 winners, −₹12,730, median −₹514, 21 of them Fib zones). Weekly levels on that config
(developing week, on its own): 30 trades, 10 winners, −₹7,011 (median −₹437, without the best −₹10,250); the 11 weekly
trades 5 won, +₹2,051 — the one config where they did not lose, but on a config the trader does not run. (That run read
167 sessions: today's 12-21 sessions were being recorded while it ran.) Note
`flowRule: 'range'` survives only because the preset is live (`keepFlowRule`). The booked live record is older: 26 closed
live trades 11-30 → 12-18, −₹18,940 net, 25 of them under earlier chart settings and 1 (12-18) under preset
`stack-imb-fixed-r`; none under today's `imb_fixedR_against4h`, so no live trade has yet used the config being replayed.

**10 of 10 winners, checked.** Traced BANKNIFTY 11-30, INFY 12-09, RELIANCE 12-07 candle by candle: entry at the confirming
candle's close, stop beyond its extreme (− 0.1 ATR), no stop moves (breakeven 0 = off, trail off); the stretch rule reads
only candles up to the confirming one. No look-ahead found. The 10 exits: 5 at the 2.2 R target, 4 at the 15:22 flat time
with a smaller gain, 1 runner past target; **0 stops**. Why it looks perfect: several entries come late (14:45, 15:00), so
little time to be stopped, and the wide 2.2 R target turns into a time exit in profit. It is 10 trades over 15 days from a
rule ('range' v1) that already showed 12/12 on these days and has never traded live; treat it as an in-sample fit, not an
edge. Report only, the trader was not changed.

### Weekly levels re-checked against his real trade day (2026-12-22)

The replay table above is from before these fixes. Both transcripts were read in full again and his chart of
**Thu 19 Nov 2026** (`KYzWjSurVqE`, frames 6:42, 7:43, 8:25, 11:50; screen clock in Pacific time) rebuilt on our NQ bars.
His weekly lines read about VAH 27,507 / VAL 26,863 (box 27,501-27,516; short about 27,516, stop 27,541, target about 1:1).

| | His | Ours before | Ours now |
|---|---|---|---|
| Same candles as his screen (to 16:27 ET), 100 rows | 27,507 / 26,863 | - | 27,517 / 26,878 |
| wVAH the strategy used that morning | about 27,507 on screen (he says it may have moved since the open) | 27,324 | 27,453 |

**Fixed:**
1. *NQ's week started a day late.* The Sunday 18:00 ET session was put in the week before. His weekly lines start at
   Sunday evening. `tradingWeekOf` (start + 6 h). NSE is not affected.
2. *NQ's levels ignored the overnight session.* Read again at 09:30 ET with the overnight candles in it.
3. *30 rows were too few.* At least 100 (`RANGE_ROWS`), as for the range profile. This one moves NSE levels too.
4. *His own trade was refused.* It was about 42% up the range, not in premium, so "only inside the Fib zone" (on by default)
   blocked it, and also erased the touch the failure needs. A failed weekly level now needs no Fib zone.
5. *The first candle could miss a level.* The open now decides which side price is on, since he marks levels before it.

**Still not his:** wPOC and wVAL as places to trade (he shows them; both videos only trade the VAH), the band, the target,
NSE's Monday fallback. On 19 Nov the short zone now appears (10:22 on 1m, 10:25 on 5m, estimated footprint; he was in by
about 10:18) but the confirmation rule does not fire on it, so **his trade is still not reproduced**. `valueMigrationAt`
had the same Sunday grouping on NQ; fixed the same day with `tradingWeekOf`. On the NQ cache (Sep-Nov) the weekly read or the
bias changed on 11 of 46 sessions; NSE and MCX day sessions read exactly the same.

**Replay after the fixes** (same 155 sessions and config; weekly keys off = identical trades to the code before, 155 of 155):

| Variant | Trades | Winners | Net Rs | Weekly trades (won) | Weekly net Rs |
|---|---|---|---|---|---|
| off | 10 | 10 | +28,222 | - | - |
| developing, before the fixes | 21 | 13 | +11,333 | 11 (3) | -16,889 |
| developing | 20 | 13 | +17,168 | 10 (3) | -11,054 |
| developing, only inside the Fib zone | 11 | 10 | +26,781 | 1 (0) | -1,440 |
| last finished week | 17 | 11 | +21,949 | 7 (1) | -6,273 |
| developing + level failure | 20 | 13 | +17,168 | 10 (3), none from a failure | -11,054 |
| developing, outside composite + stacked fill | 11 | 11 | +31,857 | 1 (1) | +3,635 |

Still not adopted: the one good row is a single trade.

## Fib zone checked against the videos (2026-12-21, the new default)

Watched frame by frame: `y11pylpC-5M` (premium & discount, full transcript + 2:50, 3:50, 9:52, 21:40–28:20),
`PkzTQ2_0vpw` (course 8:00–10:40, 1:20, 1:36–1:42), `WEHgjZhg5bI` (condensed 18:00–20:40), `4m4htKEe5jc` (5:00–6:40).

| His rule | Where | Our code before | Now |
|---|---|---|---|
| Levels 0.5, 0.62, 0.705, 0.788, 0.886, 1.1; zone 0.705–0.886 | y11 7:13, slide 7:05 | same | same |
| Range = significant swing high/low; hourly ≈ last week | y11 2:26, C 17:59, 19:10 frame | 7-day high/low (his 28 Oct zone to 2 pts) | **approximation**, see "Second check"; its older end is now a swing (`rangeAnchor`) |
| One side only, in the higher-timeframe bias | y11 8:05–8:42, 10:19–11:19 | week range direction must agree with the 4h structure | same |
| **Profile from the range's first swing, extended right to now** | 4m4ht 5:30 ("extend … to the right so that we can see all the volume from this existing range"); frames y11 9:52, course 8:40, C 19:10, 4m4ht 6:15 | the leg's own candles only | **`fibValue: 'range'`**: grown candle by candle to the candle before now, frozen at the touch |
| **Discount = the part of the zone below VAL** (premium above VAH) | course 9:20 ("I'm using this area for discount that is below value area"), 9:50 ("break out of value area high to then fail in my zone") | the whole zone had to lie past value, else refused | **part**: with `requireOutsideValue` the zone is reached where price is in it AND past value (the nearer of 0.705 and VAL); wholly inside value fails |
| Touch at the 0.705 | y11 28:19 ("We touched into the 705. And now we can say the location is here") | same | same (or at VAL when VAL is inside the zone) |
| **The zone itself is a location** (the decoder / levels only narrow it) | y11 28:19, 30:17 ("imagine we don't have it … we're just going to be looking at this area. That's it") | `fibZones: false` since 12-19 (only levels inside it) | **`fibZones: true`** (levels inside it still count) |
| A close beyond 0.886 cancels; expect 1.1 | y11 8:49–9:18 | same | same |
| …on the working timeframe (5m / 15m / 1h) | y11 13:19 | the chart's candle; the trader runs 5m | same |
| New low before the zone is reached → extend the range | y11 14:06 | the week range re-reads its extremes each candle | same |
| Target = the range's other end (draw on liquidity) | y11 23:41 | same | same |
| Better beyond a previous swing high/low | y11 14:24 | not built | not built (a preference, not a rule) |

**Settings.** `fibValue: 'range' | 'leg'` (new; chart: Location → Fib zone → "Value area"). Defaults now `fibValue:
'range'`, `fibZones: true`, with `requireOutsideValue: true`, `range: 'week'`, `zone: 'fib'` unchanged. Settings
saved without `locVersion` (the trader's control and its live preset `imb_fixedR_against4h`) take `fibValue: 'leg'`
from `LEGACY_LOCATIONS` and keep their own `fibZones: false`, so **the live trader is unchanged**. `fibValue` is
chart-only (`CHART_ONLY_KEYS`); a preset that would take it live is listed by `untestedLive`. Chart settings saved with
`locVersion` 2 that never set these keys pick up the new defaults. The chart's Range Fib overlay and the AR panel use
the same extended profile.

Code: `growRangeProfile` / `rangeValueAt` (ar-strategy.ts), `touchEdge` in `stepLeg` and the Fib host test,
`rangeFib(…, valueToNow)` (ar.ts). Tests: `lib/tv/ar-fib-value.test.mjs` (5: the grown profile equals
`buildProfile` candle by candle; part / whole / inside value; grows to the candle before now and freezes at the
touch; defaults and migration).

**Not replayed.** The operator stopped the before/after replay and will run it.

### Second check (2026-12-22): his dated charts rebuilt on our NQ bars

Added sources: `zT5jcvUM6iU` 9:39–16:40 (frames 12:10, 13:17, 13:42, 16:25) and `0xc6IzoJ_Nc` (transcript). Both agree
with the rules above: 0xc6 11:08 "draw a volume profile from swing high to swing low and extend it"; 0xc6 3:36 value
area = 70% of volume (ours too); zT5 13:05 "Discount is below value area"; zT5 15:44 a new high moves the anchor.

Value-area edge on the zone's side, his chart against ours (100 rows, NQ=F from Yahoo; his June, Jan lines read off the
frame, so ± ~10 points):

| His chart | His edge | Ours, to now | Leg's own candles (old) |
|---|---|---|---|
| 28 Oct week range, short (C 19:10) | VAH 29,570 | 29,573 at 09:00 PT (29,584 at 10:30) | 29,494 |
| 18 Jun, long (course 8:40) | VAL ~30,492 | 30,494 | 30,479 |
| 29 Jun, short (zT5 12:10) | VAH ~29,806 | 29,772 | 29,877 |
| 29 Jun, long (zT5 13:17) | VAL ~29,371 | 29,346 | same (the leg ends about now) |
| 30 Jan, long (y11 9:52) | VAL ~25,687 | 25,654 | 25,613 |

**Three faults found and fixed:**
1. **The anchor slid.** A plain 7-day window cuts through moves: after his 30,113 high of 21 Oct turned 7 days old the
   range started at 30,093, 30,088, 30,056…, none a swing. On 12% of the 5m candles (11% of 1h) the older end was not a
   swing; now 0%. New `rangeAnchor: 'swing' | 'window'` (default 'swing'; legacy and the trader 'window';
   chart-only). OURS: a swing has nothing beyond it in the 4 hours of candles before it, at most 14 days back.
2. **Too few rows.** 30 rows put the 28 Oct VAH 41 points off; his histogram shows about 110. The range profile and the
   Range Fib overlay now use at least 100 (`RANGE_ROWS`). Other locations keep `valueRows`.
3. **The confirmation ignored the value edge.** Where part of the zone is inside value, the touch waited for the value
   edge but the footprint rules still accepted a candle anywhere inside the 0.705. They now use the same edge
   (`nearEdge`). Also the dialog's "Use his model" button still switched the Fib zone off; it now sets his settings.

**Not exact, and cannot be made so by a rule: which swing he picks.** He takes the "most significant" one by eye. Of
the five charts above, 7 days gives his range on one (28 Oct); 1, 3, 4 and 5 days give one each, none gives more. On
29 Jun ours starts at 30,968 (22 Jun), his at ~30,277 (25 Jun). 7 days stays, because it is the only length he states
("the past week" on the hourly). Not tuned to the five.

**Saved settings win over defaults.** The operator's own chart (saved 12-22) holds `fibZones: false`, `range: 'both'`
and `requireOutsideValue: false` explicitly, so it does not follow him until those three are changed by hand.

### Why the Fib zone alone gives one trade (2026-12-22)

The operator's preset `test` (only the Fib zone on, `range: 'week'`, `flowRule: 'range'`, `minVolume: 1`, `minRR: 2`,
fixed 2.2R target), 179 recorded sessions 30 Nov–22 Dec, 7 futures + stocks, recorded ticks only:
**50 zones reached → 18 confirmed by the footprint → 1 trade.** The location is not what stops it. The 40 refusals
(a zone can be refused several times): 4h sideways 21, against the 4h trend 9, volume floor 6, reward ÷ risk 2, other 2.

| Rule | His words | Ours | Stricter than him? |
|---|---|---|---|
| 4h sideways | rotation: "maybe we fade the extremes and we look for reversals" (C 26:47); draws both sides when "we have been ranging for a very long time" (y11 11:05); only chop is not traded (C 27:13) | no trade (`sideways: 'block'`, the operator's call of 2026-11-30) | **yes** |
| Low volume | chop = tight, overlapping candles, no distance | `minVolume: 1` (a candle must have the usual volume; default 0) | **yes**, the number is ours |
| First gamma level as target, then reward ÷ risk | positive gamma: take profit quickly | a level 0.0–0.3R from the entry refuses the trade, even where a fixed 2.2R target is set | **yes, ours**: he never refuses a zone for a level at the entry |
| Against the 4h trend | "you're just going to get wrecked" (y11 8:42) | no trade | no. But he reads the 4h over "the past 30 days or so" (C 14:36); our swings are smaller |
| Range | 1h past week, 15m past 24 hours (C 14:44); one side on a 5m / 15m chart "more often than not" (y11 11:12) | `range: 'week'` only | **yes**: 'both' reaches 217 zones instead of 50. The 2026-12-22 advice to set week only was too narrow as a reading of him |

Each change on the same 179 sessions, net after charges:

| Variant | Trades | Winners | Net ₹ | Median ₹ | Net without the best |
|---|---|---|---|---|---|
| `test` as saved | 1 | 1 | +4,030 | +4,030 | 0 |
| sideways warns | 6 | 4 | +8,241 | +2,725 | −734 |
| no volume floor | 2 | 2 | +11,830 | +6,842 | +4,988 |
| week + intraday range | 10 | 4 | −6,021 | −1,351 | −10,051 |
| **sideways warns, no floor, value rule on, week** | **10** | **6** | **+9,844** | **+927** | **+869** |
| the same, week + intraday range | 25 | 9 | −3,409 | −930 | −12,384 |
| the same, `flowRule: 'tree'` | 37 | 12 | −34,243 | −1,559 | −43,217 |

Ten trades in three and a half weeks prove nothing about profit, and the variants were compared on the same sessions.
The 4h trend read with bigger swings (3×: 8 trades +898; 4×: not enough candles, 0 trades) or on the 1h (10 trades
+21,157) is noted, not adopted. No code or default changed: `sideways: 'block'` is the operator's decision to reverse.

#### A gamma level next to the entry no longer refuses the trade (`gammaNearLevel`, 2026-12-22, operator's request)

Before, the nearest gamma level past the entry was the target for the reward check, so a level 0.0–0.3R away refused the
setup, even with a fixed `targetR` that never aims at it. Now (`'skip'`, default) a level too near to pay `minRR` is passed
over for the next one that pays, else the zone's own target; in positive gamma a level that does pay is still the target
("take profit quickly"). A zone whose own target is too near is still refused. `'refuse'` = before; settings saved
without `locVersion`, the trader's live copy included, keep it. **Both are ours: he gives no rule for a level at the
entry.** Not used by the k41n and broken-equal-highs entries, which have their own targets.

179 recorded sessions (30 Nov–22 Dec), net after charges:

| Preset | Trades | Winners | Net ₹ | Median ₹ | Net without the best |
|---|---|---|---|---|---|
| `test`, refuse → skip | 1 → 3 | 1 → 1 | +4,030 → −6,033 | +4,030 → −3,284 | 0 → −10,063 |
| `fib-his-rules`, refuse → skip | 10 → 15 | 6 → 7 | +9,844 → +1,135 | +927 → −461 | +869 → −7,840 |
| the same with the level target (`targetR: 0`) | 9 → 13 | 6 → 6 | +10,655 → −1 | +1,452 → −1,308 | +2,835 → −7,821 |
| `imb_fixedR_against4h`, refuse → skip | 16 → 17 | 15 → 16 | +33,026 → +37,044 | +1,738 → +1,738 | +28,117 → +32,135 |
| `fvg-k41n` | 10 → 10 | same trades | −7,806 | −761 | −8,608 |

In `fib-his-rules` 7 trades are new (2 winners, 5 stopped out, −₹12,735) and 2 old ones drop out (−₹4,026). So the near
levels were turning away mostly bad entries in this sample. Too few trades to decide.

Decision (operator, 2026-12-22): the `fib-his-rules` preset is saved with `gammaNearLevel: 'refuse'`. The chart default stays
`skip`, and `test` has no value of its own, so it follows that default.

## Gamma refinements (`luMedeeFVug` re-read, built 2026-12-22)

What he says, and what the engine now does:

| His words | Built | Default (new settings) | Settings saved before, live trader |
|---|---|---|---|
| Dead strike: "a strike with a gamma tag but dead volume can still behave like noise"; thin open interest or volume (12:14–13:42). No number | `gammaDeadShare`: a level is ignored (location, target, wall zone) while its strike has under this share of the busiest strike's open interest **or** of its volume so far. The day's plan looks at open interest only. The HVL is never dead: it is a computed price, not a strike | 0.1 | 0 (off) |
| Positive gamma: "more inclined to take profits quicker"; negative: "more inclined to actually hold that trade" (33:23–33:55) | `gammaPositiveRunner: false`: a trade confirmed in positive gamma exits at its target even with `runner` on. Negative gamma, or no fresh snapshot: the runner stays | false | true (runner ignores gamma) |
| Stacked = higher odds of chop and several tests; a single level = a faster read. "You can't necessarily know in advance" (16:33–19:34) | Words on the Location line only; no rule. "One gamma label only" adds "unless price structure overlaps here too", because he counts both sides (17:24) | on | on |
| The gamma flip is one of three key levels (14:36) | `gammaPlanHvl`: the HVL is always one of the day's `gammaPlan` levels and stays so as it moves. It has no labels, so the ranking all but never picks it | false | false |

- **OURS:** the 10%; ignoring a dead strike outright (he: "we have to take that into account"); the plan reading open
  interest only (it is made minutes after the open; a level quiet then is still refused if it is quiet when price gets
  there); "quicker" as "at the target"; and which levels fill his one or two. On eight NSE chains (22 Dec, late morning) 10%
  left every C1, P1 and stacked strike in; seven of the outer P2 / P3 levels were dead.
- **Corrected the same day, on review against the transcript:** the first version needed open interest **and** volume to
  be thin, on the argument that volume starts from zero each morning. That was wrong: he says "or", and the comparison is
  with the busiest strike of the same moment, which starts from zero too. Also, a snapshot from before labels were
  recorded (2026-11-28) was described as "a single level"; it now says nothing.
- **Who gets the new defaults:** only settings with a `locVersion` (an indicator added or edited since the nested model).
  The operator's own chart held empty saved settings on 12-22, which count as "saved before"; dead strikes were set to
  10% on it by hand that day, at the operator's request. Its other settings, and the live trader, are unchanged.
- **Data:** snapshots now store `sizes` (open interest and volume at each level's strike, and the busiest strike's).
  Older ones have none, so the filter does nothing in them and **cannot be replayed on past days**. The AWS trader
  stores sizes only once it is redeployed.
- **Not built:** a breakout ban in positive gamma (he says "less likely", and the live trader has no breakout entry); a
  tighter trailing stop in positive gamma ("more inclined to be prepared to trail my stop", 33:30; no distance given).
  The existing `gammaBreakeven` (an earlier breakeven there) is the nearest thing, and its default changes nothing;
  "session relevance" as part of a dead strike (12:23; not defined).

**Replay, every recorded live session (179, 30 Nov–22 Dec), the live preset `imb_fixedR_against4h`, 1 lot, after charges:**

| | Trades | Winners | Net | Median | Without the best trade |
|---|---|---|---|---|---|
| As live | 12 | 11 | ₹29,231 | ₹2,225 | ₹23,804 |
| No runner in positive gamma | 12 | 11 | ₹25,166 | ₹1,732 | ₹20,212 |
| HVL always planned | 12 | 9 | ₹22,148 | ₹1,608 | ₹16,722 |

- No runner: all 12 trades were in positive gamma. The −₹4,065 is one trade (TCS 30 Nov, 7.55R → 2.2R, −₹4,111); the
  rest net out to about zero. So his rule costs money here, on the strength of a single trade.
- HVL planned: it replaced two winners (RELIANCE 7 Dec, HDFCBANK 21 Dec) with two losers (NIFTY 30 Nov, 11 Dec). Off.
- 12 trades decide nothing, and these days are the ones the preset was chosen on.

## Broken equal highs, retested from above, as a location — `equalHighs` (built 2026-12-22, off by default, chart-only, not adopted)

**Was it built?** No. `equalSwings` / `equalMult` (`ar.ts`, `structureReads`) only decide how the 4h trend is read;
`levelFailure` turns a gamma / session / weekly level that failed into the other side's location; `cvd-divergence.ts`
only skips equal highs. Nothing found equal highs or traded their retest.

**Source:** `k41nIqVZaTg`, transcript read in full, frames at 18:53, 19:08, 19:26, 19:50, 20:26, 21:30, 22:22 (NQ, 25 Mar
2025). Our old note said 10:04; that is his fair-value-gap example. This is his second example, 18:53–22:57.

| Question | What he says or shows | Where |
|---|---|---|
| The idea | "these equal highs that was acting as a resistance and we eventually broke through and we are looking to see if price comes down and respects this" | 19:01 |
| Timeframe | 15 minutes; the same retest also gave the entry on a 3-minute chart | 18:53, 23:36 |
| How many, how close | one line at 20,372 over the peaks: body tops ≈ 20,371, 20,374, 20,367, 20,372, 20,368 (four clear ones and a smaller one). No number given | frame 19:26 |
| Bodies or wicks | the line runs along the **bodies**; wicks reach 20,381, 20,392 and 20,410 through it and he still calls it unbroken resistance | frame 19:26 |
| How far back | about 22 hours: the previous day's session and the night | frame 19:26 |
| Broken | "eventually broke through"; candles close above it, then run to 20,448 | frame 19:26 |
| Retest | price falls back; one candle's low is just under the line, the next goes to ≈20,363 and closes at 20,413 | 19:10–19:36 |
| Long if | "sellers try and push past this area but they can't": busiest price below the body, delta −2,000 → +2,000 | 19:27–19:53 |
| Entry, stop | limit just above that busiest price (20,375); stop below the absorption candle (20,361) | 20:07–20:21 |
| Cancelled | price breaks below the absorption candle | 20:29, 21:21 |
| Target | "these highs up here or London highs" (20,449, the high made since the break), at least 1:2 | 20:21, 20:52 |
| Broken equal lows, short | **not shown**, so not built | |

**Built** (`equalHighBars`, `brokenEqualHighs` in ar-strategy.ts): a long-only zone that goes through the shared touch,
cancel and footprint confirmation code, source `eqh`, tag "Equal highs", its own funnel row, and its own run with
"side by side". Settings: `equalHighs` (false), `eqhInsideFib` (false: he marks no Fib zone here), `eqhRequireOutside`
(the previous session's value area), `eqhRequireStack`, `eqhFillRatio`. Target: the high since the break, else as a
previous-session level. All chart-only (`CHART_ONLY_KEYS`).

**Ours, not his:**
- two highs are enough;
- a peak = a candle whose body top the 2 candles either side do not pass;
- equal = body tops within 0.5 × the average 15-minute range (last 14 candles), with a pull-back of 1 × that range between two;
- broken = a 15-minute close past that tolerance;
- both peaks lie in today's or the previous session;
- the line is the average of the body tops, the zone ± `gammaBand` × ATR, armed once price is above it;
- a 15-minute close back below the highs, or a close through the band, ends the level for good;
- (until the re-check below) the entry was the strategy's own rule, not his limit at the busiest price.

No look-ahead: a peak counts 2 finished 15-minute candles later, and a 15-minute candle still forming is never read. On
his chart, redrawn from the frame, the code gives a line within 2 points of his 20,372 and does not count the 20,410
wick as the break.

**Old presets:** keys absent, off, or a stray value give identical trades, skips, reads and funnel ends (tested, with
and without `locVersion`, and side by side). No default changed. Tests: `lib/tv/ar-equal-highs.test.mjs`.

**First replay (entry by the shared rules, now `eqhTrade: 'strategy'`), 167 recorded live sessions, 30 Nov → 21 Dec 2026**, after charges (`tradeMoney`, 1 lot):

| Config | | Trades | Winners | Net ₹ | Median ₹ | Net without best |
|---|---|---|---|---|---|---|
| Trader's own | off | 12 | 11 | +29,231 | +2,225 | +23,804 |
| | on | 13 | 12 | +32,956 | +2,572 | +27,530 |
| | equal-highs trades | 1 | 1 | +3,726 | +3,726 | 0 |
| Defaults | off | 25 | 7 | −7,202 | −437 | −10,720 |
| | on | 28 | 8 | −8,323 | −439 | −12,085 |
| | equal-highs trades | 3 | 1 | −1,121 | −1,255 | −4,883 |

- *Trader's own* = `resolveCfg(controlCfg(ctl), !!ctl.live)`, live preset `imb_fixedR_against4h`. *Defaults* =
  `resolveCfg({...ctl.nse, ...ctl.shared})`, one location at a time.
- Every other trade was identical with the setting on: none lost, none changed.
- On the trader's config a level was on the location line in 32 of 167 sessions and reached 66 times; 21 were confirmed by
  the footprint and 1 became a trade. The rest were mostly refused by the environment step (4h sideways, or against the trend).
- The trades: NIFTY 1 Dec 11:35 (both configs, +₹3,726 / +₹3,762) and BANKNIFTY 30 Nov 14:20 and 14:30 (defaults only,
  −₹3,628, −₹1,255). All came from two-peak levels.

**Not adopted.** One trade on the trader's config and three on the defaults decide nothing, and these are the days that
preset was chosen on.

### Re-checked against the video (2026-12-22): the location matched, the trade did not — `eqhTrade`

Transcript 18:45–24:49 re-read, frames 18:55, 19:28, 20:00, 20:25, 20:45, 23:38, 23:50 zoomed. The first build took the
trade with the shared footprint rule, entry, stop and minimum reward. He takes it with his absorption entry, so that is
now how this location trades (`eqhTrade: 'k41n'`, the default once `equalHighs` is on; `'strategy'` = the first build).

| Step | Video | Code now | |
|---|---|---|---|
| Level, break, retest | one line on the body tops, broken, price comes back (19:01) | unchanged; his chart redrawn gives 20,372 | same |
| Absorption candle | closed, POC below its body (19:44), on the bid (frame 20:00: 1K × 987, a row above the line) | whole POC row in the lower wick, on the bid, in the level's band | was different |
| Delta flip | −2,000 → +2,000 on that candle, else the next one (19:53–20:07) | the same | was different |
| Entry | buy limit there, wait to be tagged (20:15); 20,375 | limit at the top of the POC row; 20,374 on his numbers | was different |
| Stop | right below the absorption candle (20:21) | below that candle's low + `stopBuffer` | was the low since the touch |
| Target | "these highs up here or London highs" (20:21) | the high since the break; 20,448 against his 20,449 | same |
| Least reward | "at least a one to two" (20:52) | nearer than 2R = no trade | was `minRR` |
| Afterwards | breakeven / trailing optional, not needed (21:47, 22:18) | none, no runner | was the shared exits |
| Candle | 15-minute; a 3-minute one gave the same entry (23:36) | the chart's candle | same idea |
| Short | not shown | not built | same |

Still **ours**: the numbers in the list above (two highs, tolerance, pull-back, look-back, band, cancel closes), one
footprint row for "just above", the order ending at the flat time, refusing under 2R rather than aiming past the high.
The strategy's own trend, choppy, volume and time-window steps also still apply; he does not mention them in this example.

Tests: his 25 Mar trade end to end (prices read off the frames, volumes partly made up), flip on the next candle, POC on
the ask / in the body / off the level, a broken absorption candle, under 2R; `eqhTrade` changes nothing with `equalHighs` off.

**Replay with his entry, same 167 sessions and configs:** **0 equal-highs trades** in all four runs, and no other trade
lost or changed.

| Config, candle | Total, off = on | Level reached | Confirmed his way | Traded |
|---|---|---|---|---|
| Trader's own, 5-minute | 12 trades, +₹29,231 | 60 | 6 | 0 |
| Defaults, 5-minute | 25 trades, −₹7,202 | 59 | 6 | 0 |
| Trader's own, 15-minute (scratch copy) | 5 trades, −₹4,027 | 26 | 1 | 0 |
| Defaults, 15-minute (scratch copy) | 7 trades, −₹5,615 | 28 | 2 | 0 |

The trader's six: 4 refused as 4h sideways, 1 for low volume, 1 limit never came back (HDFCBANK 30 Nov 11:50). The
trades in the first replay are the shared rules', not his. **Not adopted**: there is nothing here to judge it on.

## Multi-timeframe bias — `mtfBias` (built 2026-12-22, off by default, chart-only, not adopted)

Source: `pAtJqUhTb5g` ("How to Avoid Bad Trades Using This Free TradingView Indicator!"), transcript read in full, the
settings window (5:32, 6:12, 8:02) and his replay (11:40–13:20, every 4 s) read off the frames; and the public Pine source
of "MTF Sentiment Pro" (tradingview.com/script/WFjlfPUB, dated 2 Mar 2025, a week after the video). Our code is our own.

It gives a direction, not a price, so it is part of the **Environment** step and applies to every location. The video agrees:
the location is a separate step after it, "a fair value gap or one of my other levels" (13:37).

**What he says**
- Seven timeframes, each bullish or bearish (0:56). Lower = 5m / 15m / 30m, 2 of 3; higher = 1h / 4h / day / week, 3 of 4 (1:22–1:53).
- Indicators are scored by weight (6:25–7:00). His settings, "specifically for my strategy" (7:29), differ from the script's defaults.
- Use: "I'm basically looking for the lower time frame and higher time frame overall sentiments to align and then I'm looking for
  an entry" (13:30). The other side is "lower probabilities" (3:26–3:44), later "you don't really want to be looking at long
  positions" (12:18). Never a trade on its own (4:07, 14:41). The higher group matters more (13:22).
- Also an exit: get out, or trail, until the sentiment flips (12:41–13:06, 13:44). **Not built.**

| Vote (OBV = on-balance volume, a running total that adds a candle's volume when it closes up) | His weight | Bullish when | Where from |
|---|---|---|---|
| VWAP (the session's volume-weighted average price) | 2.5 | close above it | weight: frame 6:12; rule: source |
| EMA 21 (average that favours recent candles) | 2 | close above it | 7:54; source |
| OBV | 2 | higher than one candle before | 8:02; source |
| MACD 12/26/9 (momentum: gap between two averages) | 1.75 | histogram above 0 | 8:34; source |
| Bollinger 20/2 (average with a band either side) | 1.25 | close above the middle (on it: 0) | 8:18; source |
| RSI 14 (0–100 strength of recent rises) | 1 | above 50 | 8:10; source |
| Price action | 1 | higher high and higher low | source only ("price action", 4:46) |

Total above 0 = bullish, anything else bearish; no neutral. Fewer than 3 bullish higher timeframes = bearish, so 2–2 is
bearish: in the source, and on his screen at 11:44–12:00.

**An exact copy of his table is not possible, because the script does not do what he describes.** It asks TradingView only for
each timeframe's prices, then runs EMA, RSI, MACD, Bollinger and VWAP over the *chart's* candles; OBV ignores the timeframe
altogether. So the rows mostly repeat the chart (5m) reading. His own replay shows it: the weekly row is bullish with price at
22,203 (18 Feb) and bearish at 22,240 the next day, and turns over several times in about a day. While a candle is forming the
script uses its current price, and closed history uses the last closed one, so the table also depends on when the chart was opened.
We built what he *says*: each timeframe judged on its own candles. **Our rows will not always match his indicator.**

**Ours**
- Each timeframe on its own candles, and only **closed** ones: an hour votes when it ends, a day from the next session, a week from
  the next week. No look-ahead and no changing afterwards.
- No vote before 34 closed candles (what MACD 12/26/9 needs). Pine counts the gap as bearish. A group with missing votes is read
  only when they could not change the answer; otherwise "no read". 'block' refuses on "no read".
- VWAP sits out on a session's first candle, so on every day and week candle (each is its own session VWAP); OBV sits out on a
  candle without volume.
- 'block' as a hard refusal (he words it as odds), and 'tag'. The weights are fixed at his; they are not settings.

**Data limits.** NSE futures: a recorded session has 39–42 trading days of 5-minute candles, so 5m … day all vote (day only
just) and the **week never does** (8–9 closed candles of 34; a contract does not live that long). In effect a long needs 1h, 4h
and day all bullish; a short needs two of them bearish. A chart timeframe coarser than a row, or one that does not divide it, gives that
row no vote. Each missing vote is named, with its count, on the Environment line. Early candles of a contract are thinly traded, which weakens VWAP and OBV.

**Where it shows:** Settings → Market read → "Multi-timeframe bias"; all seven votes on the Environment line of the checklist; a pill on
each trade; refusals as "timeframes do not agree with it" (`RefusalKey` 'mtf'). Code: `apps/web/lib/tv/mtf-sentiment.ts`,
`mtfBias` in `ar-strategy.ts`; tests `ar-mtf-bias.test.mjs` (18: each vote alone, group rules, no look-ahead, old settings identical).

**Replay, 167 recorded live sessions, 30 Nov → 21 Dec 2026**, after charges (`tradeMoney`, 1 lot):

| Config | | Trades | Winners | Net ₹ | Median ₹ | Net without best |
|---|---|---|---|---|---|---|
| Trader's own | off = tag | 12 | 11 | +29,231 | +2,225 | +23,804 |
| | block | 4 | 4 | +9,505 | +2,182 | +5,152 |
| Defaults | off = tag | 25 | 7 | −7,202 | −437 | −10,720 |
| | block | 5 | 1 | −1,513 | −589 | −4,539 |

| Off trades by their tag | With | Against | Groups disagree | No read |
|---|---|---|---|---|
| Trader's own | 4, +9,505 | 4, +6,856 | 0 | 4, +12,870 |
| Defaults | 5, −1,513 | 8, −7,419 | 5, +515 | 7, +1,215 |

- Off is identical (trades, skips, reads, ends) to the code before this change on 167/167 sessions under both configs.
- 'block' let **no** new trade through on either config; it only removed trades.
- **Trader's own: it refused 8 trades, 7 of them winners, worth +₹19,726.** By day: 30 Nov TCS +5,426; 7 Dec RELIANCE +2,572; 8 Dec TCS +893;
  11 Dec ICICIBANK +1,878; 14 Dec NIFTY +2,994; 18 Dec TCS +4,954; 21 Dec HDFCBANK +1,060 and TCS −52.
- Defaults: it refused 20 (6 winners, −₹5,689), so it lost less by trading less. Per trade it is no better: −₹303 against −₹288.
- Why it refuses so much: this strategy buys pull-backs, and in a pull-back the lower timeframes (5m–30m) point the other way.
  On the trader's config the read was both-long 16% of the time, both-short 34%, disagreeing 23%, no read 27%.
- His script's literal maths, approximated on the same trades (every row at the chart's current price): 5 of 12 "with" on the
  trader's config, 3 of 25 on the defaults. It would refuse most trades too.

**Not adopted.** The trader's preset was chosen on these same days, and 12 and 25 trades decide nothing; but nothing here
supports blocking. 'tag' costs nothing and collects the evidence. The settings control was type-checked, not looked at in the browser.

## 30-day composite levels as a location — `compositeLevels` (built 2026-12-22, off by default, chart-only, not adopted)

**Was it built?** No. The composite (one volume profile over the last 30 days) was only calculated inside `valueMigrationAt`:
words on the Location line, and the reference of three "outside value" filters. No setting made price reaching one of its
levels start a setup.

**Sources**, all read 2026-12-22: `WEHgjZhg5bI` 18:00–28:15 with frames 21:36, 22:55, 23:45; `eFWFD_fpW1Q` 9:26–15:00 with frame 11:00;
the recaps `xaaKabrd9lM`, `ARUBelnCD3A`, `GfyeI6OozqA` in full, with frames 14:05 and 14:18 of the last.

| Question | What he says or shows | Where |
|---|---|---|
| Is it a level? | Premium is about 200 points wide, so he looks for "location within location or finer levels": the session profiles, "the composite of the past 30 days, and the weekly profiles … we begin to mark these levels out" | `WEHgjZhg5bI` 20:37–21:15 |
| Which level? | Not said there. In that example he then boxes the overnight VAL and the day session's POC, **nothing at the composite**. His software draws lines at the session profiles' levels but none at the composite's | frames 21:36, 22:55; `eFWFD_fpW1Q` 11:00 |
| **VAH** in a real trade | 31 Jul, long from 28,040–28,080: "we're approaching basically the composite profile value area high. So, I need to be careful … I trail the stop right below the open of this one minute candle". Out for about 50 points; price went on up | `GfyeI6OozqA` 13:58–14:21 |
| **POC** | Context only: the big high-volume node is where "all the business is being done" | `eFWFD_fpW1Q` 10:56–11:13 |
| **VAL** | *Corrected 2026-12-31.* 2 Sep 2026: beside the prior regular session's VAH, together his "morning ceiling" 29,177–29,217 | `A9EfGw52UvI` 4:06–5:23 |
| Entry at any of them | *Corrected 2026-12-31.* **One:** the short of 2 Sep 2026 in that area. None at a composite edge on its own. The 22 and 28 Jul recaps do not mention the composite | `A9EfGw52UvI` 12:40–13:49 |
| Only inside the Fib zone? | That is the one setting in which he lists it as a level | `WEHgjZhg5bI` 20:28–21:07 |
| Direction, cancel, target | Not said for the composite. In general: accepted past the level = off; the range's other end is the draw | 23:01–23:33 |
| What it covers | 30 days, overnight and regular sessions together, up to now | `eFWFD_fpW1Q` 10:48; frame 21:36 |

So a composite level is a place where he is **careful with an open trade**, and one of the things he may stack inside
premium / discount. Entering at an edge on its own is our reading, not something he shows. (`A9EfGw52UvI` was studied the day after
this was built, so its trade was missing here; see "Where a composite edge meets yesterday's" below.)

**The calculation matches his chart.** 28 Oct 2026, 14:09 ET, read off frame 21:36, against our Yahoo NQ bars to the same minute:

| | VAH | POC | VAL |
|---|---|---|---|
| His | ≈ 30,830 | ≈ 29,840 | ≈ 29,000 |
| Ours (30 calendar days, 70 %, 200 rows) | 30,815 | 29,835 | 29,000 |
| Ours, read at 09:30 that morning | 31,617 | 30,637 | 29,789 |

The last row is a warning: that month had two busy areas, and a few hours of volume tipped the value area from one to the
other, about 800 points. On our NSE sessions the levels usually move little from day to day (median 0.05 % VAH, 0.01 %
POC, 0.15 % VAL; nine in ten under 1 %), but the largest jumps were 6–11 %.

**Built** (`compositeLevelsAt`, `compositeNote` in ar-strategy.ts): cVAH and cVAL as zones through the shared touch, cancel
and footprint code, source `composite`, tag "30d composite", its own funnel row, and its own run with "side by side".
Settings, all in `CHART_ONLY_KEYS`: `compositeLevels` (false), `compositePoc` (false: he does not trade from it),
`compositeInsideFib` (true, also for old presets without the key), `compositeRequireOutside`, `compositeRequireStack`,
`compositeFillRatio` (0 = `stackRatio`). Like the weekly levels: no value bias or flip of its own, and no chart lines.

**Ours, not his:**
- entering at a composite level at all, both directions (from above = long if sellers fail, from below = short if buyers fail), and the VAL;
- the band (`gammaBand` × ATR), and a close through it cancelling the idea;
- target inside the Fib zone = the leg's end, as for every nested level; on its own = the nearer of the next composite
  level (POC included) and a previous-session level's target;
- only sessions finished before today (his includes today so far); NQ adds the overnight at 09:30 ET;
- at least 10 finished sessions, else no levels. The Location line always says how many were used, and when the chart holds less than 30 days;
- "outside value" reads the **previous session's** value area. The other profile locations read the composite's own; cVAH
  and cVAL are its edges, so that would refuse every setup;
- 200 rows (`COMPOSITE_ROWS`). The value-migration context line keeps its own row count, so its numbers can differ slightly;
- `levelFailure` does not use these levels: he shows no failure trade at one.

**Old presets:** absent, off, or a stray value give identical trades, skips, reads and funnel ends (tests, and 167 of 167
recorded sessions on both configs against the code before this change). Tests: `lib/tv/ar-composite-levels.test.mjs` (13).

**Replay, 167 recorded live sessions, 30 Nov → 21 Dec 2026**, after charges (`tradeMoney`, 1 lot). Every session had the
full 30 days (18–21 finished sessions).

| Config | | Trades | Winners | Net ₹ | Median ₹ | Net without best |
|---|---|---|---|---|---|---|
| Trader's own | off | 12 | 11 | +29,231 | +2,225 | +23,804 |
| | on, inside the Fib zone | 13 | 11 | +26,155 | +1,878 | +20,729 |
| | on, standalone | 16 | 12 | +25,589 | +1,608 | +20,163 |
| | on, standalone + POC | 19 | 12 | +18,857 | +1,060 | +13,430 |
| Defaults | off | 25 | 7 | −7,202 | −437 | −10,720 |
| | on, inside the Fib zone | 26 | 7 | −7,912 | −439 | −11,430 |
| | on, standalone | 32 | 9 | −7,844 | −439 | −11,361 |
| | on, standalone + POC | 34 | 10 | −6,693 | −514 | −10,210 |

| Trades at a composite level | Reached | Confirmed | Trades | Winners | Net ₹ | Median ₹ | Net without best |
|---|---|---|---|---|---|---|---|
| Trader's own, inside the Fib zone | 140 | 9 | 1 | 0 | −3,075 | −3,075 | 0 |
| Trader's own, standalone | 299 | 95 | 5 | 2 | +1,313 | −990 | −3,812 |
| Defaults, inside the Fib zone | 134 | 7 | 1 | 0 | −710 | −710 | 0 |
| Defaults, standalone | 305 | 114 | 7 | 2 | −642 | −683 | −3,570 |

"Confirmed" counts setups that did not become a trade; most were refused as sideways or against the trend.

- *Trader's own* = `resolveCfg(controlCfg(ctl), !!ctl.live)`, live preset `imb_fixedR_against4h`. *Defaults* =
  `resolveCfg({...ctl.nse, ...ctl.shared})`, one location at a time.
- **Side effect, one trade:** standalone on the trader's config, the TCS long of 18 Dec (09:55, previous-session level, +₹4,954)
  is replaced by the same move entered 5 minutes earlier at cVAL (+₹5,125). Without that swap the four really new trades lost
  ₹3,812. With the POC on the defaults, a RELIANCE long of 1 Dec (−₹437) also gave way to a cPOC one (−₹1,508). Nothing else was lost or changed.
- The one trade inside the Fib zone is ICICIBANK 8 Dec, long at cVAH, on both configs, a loss on both.

**Not adopted.** It made the trader's config worse in every form, and the +₹509 for the POC version on the defaults rests
on one NIFTY trade (+₹3,239) at a level he does not trade. The numbers are far too small to prove anything (1–11 trades), and the
trader's preset was chosen on these same days. But he shows no entry here either, so there is no case for switching it on.
(He does show one, where two edges meet: next section.) What he also shows, tightening the stop as an open trade nears the composite VAH, is an exit rule and is **not built**.
The settings card was type-checked, not looked at in the browser.

## Where a composite edge meets yesterday's — `compositeMeet` (built 2026-12-31, off by default, chart-only, not adopted)

**His example**, one, `A9EfGw52UvI` (uploaded 6 Sep 2026, trade of 2 Sep), transcript re-read 2026-12-31. The value-area low of the 30-day
composite sat "basically right next to" the value-area high of the regular session before; he marked both as one area, 29,177–29,217
(4:06–5:23). Up into it and failing: back to where value was built. Accepted past it: open to higher value (5:23–6:12). Buyers were
aggressive without progress, sellers pushed price out, and he took the short, "also being that this is also premium" (12:40–13:49).

**Built:** with `compositeLevels` on, `compositeMeet` > 0 replaces the single edges by one zone per pair of edges that meet
(`compositeMeetsAt`). Touch, footprint confirmation, cancel and stop are the shared ones. The Location line names the zone, or the
nearest pair and how far apart it is. On NQ the previous session is the regular one, 09:30–16:00 (`priorRegularValueAt`).

**Ours, not his:** how near is near (he gives no number): at most 0.25 of the previous value area's height. That is his 40-point box
over about 158 points, and `valueStackSpread`'s number; it was fixed before the first replay and no other was tried. Any pair of
edges (he shows composite low with session high), the long from above, the zone from edge to edge but at least a single level's band,
one close through it cancelling it, the target (the next level outside the zone). `compositeRequireOutside` is not asked for these zones.
**Not built:** the trade for higher prices once price is accepted past the area.

**Against his chart:** our hourly NQ bars give the composite low at 29,171–29,186 the evening before (his box starts at 29,177), but the
prior regular high at 29,223–29,242 (≈29,195 on his screen), so on hourly bars the two are about 40–60 points apart and mostly miss the limit
of about 40. Finer NQ bars for that day are not recorded. Read at 09:00 the composite low moves between 29,115 and 29,186 with the row count.

**Replay**, `imb_fixedR_against4h` (live version), 239 recorded sessions, 30 Nov – 30 Dec 2026, after charges:

| | Trades | Winners | Net ₹ | Median ₹ | Net without best |
|---|---|---|---|---|---|
| Off | 30 | 24 | +61,312 | +1,565 | +49,110 |
| **Meeting zone, inside premium / discount (as his)** | 30 | 24 | +61,312 | +1,565 | +49,110 |
| Meeting zone, anywhere | 31 | 25 | +63,050 | +1,588 | +50,848 |
| Single edges, inside premium / discount | 32 | 25 | +73,326 | +1,565 | +58,097 |
| Single edges, anywhere | 37 | 27 | +63,490 | +1,541 | +51,288 |

The one extra trade is no new trade: ICICIBANK, 11 Dec 14:35, long, is already taken at yesterday's value high with the same entry, stop
and target, and is booked a second time (+₹1,738). Single edges inside premium / discount: two trades, −₹3,215 and +₹15,229.

| Meeting zones, 239 sessions | |
|---|---|
| Sessions with one | 70 (both highs 31, both lows 24, composite low with session high as in his example 9, composite high with session low 6) |
| Sessions in which price reached one, inside premium / discount / anywhere | 37 / 50 |
| Trades | 0 / 1 |

Anywhere, 32 confirmed setups were refused: 14 sideways, 7 against the trend, 4 volume, 3 time, 3 choppy, 1 reward.

**No verdict:** not one new trade. Nothing speaks for or against it, so it stays off. Settings without the key: identical in 239 of 239 sessions,
on the preset and on the defaults. Tests: `lib/tv/ar-composite-meet.test.mjs` (8). The settings card was type-checked, not looked at in the browser.

## Four confirmation switches, F-025 to F-028 (built 2026-12-24, kept off by default 2026-12-29)

`rangeLeaves`, `rangeEffort`, `rangeWick` and `rangeLastPush` change only `flowRule: 'range'`. The definitions and what in them is ours
are in `research/video-reviews/reports/F025-F028/plan.md`, every run and the independent check in `results.md` beside it.

191 recorded sessions (30 Nov–23 Dec), eight saved presets added up (trades shared between presets count more than once), net of charges:

| Switch | Trades | Winners | Net ₹ |
|---|---|---|---|
| All off | 25 | 22 | +55,365 |
| `rangeLeaves` (F-025) | 14 | 13 | +41,248 |
| `rangePast` (F-025, existing check) | 9 | 8 | +29,101 |
| `rangeEffort` (F-026) | 5 | 5 | +16,748 |
| `rangeWick` (F-027) | 32 | 22 | +39,236 |
| `rangeLastPush` (F-028) | 30 | 24 | +37,916 |
| The four new ones together | 7 | 6 | +12,203 |

**Not adopted, and no verdict:** no run changed the 30 trades one needs, and the presets were tuned on these same days, so a stricter rule
must look worse here. Two limits: `rangeWick` leaves out his first step (does volume cluster in the wick?), and a setup a stricter rule
refuses keeps its place for up to `confirmWithin` candles and can hide the next one. Fix the second before testing stricter rules again.

## Weekly value read as a run of weeks — `valueWeeks` (built 2026-12-30, off by default, chart-only, not adopted)

**The mismatch.** `vaStep` calls two weeks sideways when they share any price. That came from one chart (`eFWFD_fpW1Q` 11:13, 26 Sep
2026). On two later charts his neighbouring weeks overlap and he still calls value lower. No percentage separates the three:

| Video | Overlap of neighbouring finished weeks (share of the narrower) | He says | 'pair' (before) | 'run' |
|---|---|---|---|---|
| `WEHgjZhg5bI` 21:37 (8 Nov 2026) | 41 %, 25 % | lower | sideways | down |
| `4m4htKEe5jc` 3:10 (22 Nov 2026) | 92 %, 55 % | lower | sideways | down |
| `eFWFD_fpW1Q` 11:13 (26 Sep 2026) | 22 %, 50 %, 99 % | sideways | sideways | sideways |

The 8 November boxes were checked on the chart; the prices of the other two come from the video notes.

**`valueWeeks: 'run'`** (`weekRun`): a newest week that shares no price with the one before it decides, as before (`eFWFD_fpW1Q` 11:45:
sideways weeks, then the move up). When they overlap, the last three **finished** weeks do: both edges lower at every step = down, both
higher = up, else sideways. With fewer than three finished weeks the read stays as it was. It is one setting for everything that uses value migration. 'pair' (default, absent, odd value) = as before.

**Ours, not his:** the both-edges test and the three weeks; he reads the weeks by eye and gives no number. The week in progress does not
count in the run. **Not changed, still ours:** sessions decide first, disagreement with the weeks = sideways; only the last two
sessions are read; the edge of prior value as a location.

**Replay** (`compare.mjs`, live version of `imb_fixedR_against4h`, 239 recorded sessions, 30 Nov–30 Dec, net of charges; the rule was fixed
before the first replay and is the only one tried):

| | Trades | Winners | Net ₹ | Median ₹ | Net without the best |
|---|---|---|---|---|---|
| 'pair' | 27 | 21 | +58,703 | +1,541 | +45,102 |
| 'run' | 27 | 20 | +52,541 | +1,541 | +38,939 |

- Backward compatible: identical in 239 of 239 sessions, on the preset and on the defaults.
- Added: BANKNIFTY long 15 Dec at pVAH, stopped, −₹4,701. Removed: RELIANCE short 3 Dec at pVAL, target, +₹1,462 (sessions down, weeks now
  up, so our combination rule makes it sideways).
- The read changes in 72 of 239 sessions: sideways → up 38, sideways → down 20, down → sideways 12, up → sideways 2. Sideways falls from 119 to 75.
- The tool's verdict: **not enough trades to tell (2 changed; needs 30)**. The preset was also chosen on most of these days. The setting is
  closer to his charts; nothing here says it earns more. Not adopted.

Tests: `lib/tv/ar-value-weeks.test.mjs`. The settings screen was type-checked, not looked at in the browser.

## Calendar-spread volume in the recorded ticks — `dropSpreadVolume` (built 2026-12-30; always on for NSE futures since 2026-12-31, no setting)

**The problem.** The feed's day volume counts calendar spreads (December swapped for January in one order); the candles do not. Before expiry that is several times the
real volume (SBIN 28 Dec: 4.9 times), and the footprint books it as buying or selling by the last price step. Proof: the surplus is the same, often to the share, in both
contracts. TCS, HDFCBANK and INFY had none, because their January lot size differs and NSE offers no spread there. It returns every month.

**`dropSpreadVolume: true`** (`withoutSpreadVolume`, `lib/tv/tick-footprint.ts`): each minute's ticks are cut back to its candle, plus the room the minute before left; seen trades stay, the
largest unseen blocks go first. With spread volume added to clean days, net buying or selling keeps its side in about 90% of candles, against about 70% as it is. **Ours, a data repair, nothing he teaches.**

**Replay** (live version of `imb_fixedR_against4h`, 239 sessions, 30 Nov to 30 Dec, net of charges, one run): 27 trades, +₹58,703 → 29 trades, +₹61,731; 5 added, 3 removed, all 24 to 29 Dec.
Verdict: **not enough trades to tell (8 changed; needs 30)**. Off: identical in 239 of 239 sessions.

Details, the live paper trades it touched and limits: `research/video-reviews/reports/tick-volume-expiry/results.md`. Tests: `lib/tv/tick-spread-volume.test.mjs`.

**Always on (2026-12-31, the user's choice).** It repairs wrong data, so the checkbox is gone and a saved off is ignored. NSE futures only: cash stocks have no spreads, MCX was not measured. Replays of 24 to 29 Dec
change with it, for every preset. `pnpm ar:check` and the review chart still read an older trade on the volume it was taken on.

**On the live trader (checked 2026-12-31).** The deployed trader has had this code since the evening of 30 Dec; the live preset has used it since 31 Dec, 12:12. The 72 sessions of 21 to 29 Dec were run through the
trader's own loop, each minute's candle arriving late: the trades booked are those of the replay in 72 of 72, on and off, and none vanished. Recorded volume goes from 1.68 to 1.00 times the candles. Six of them again with
candles 9 seconds late: the same. The review chart on /ar-auto now draws the volume a trade was taken on (`sessionChart`, needs a push for the website). Eight minutes in the 72 sessions have ticks but no candle; they stay uncut (0.02% of the volume).
In the replay above, one of the three trades removed is counted twice (BHARTIARTL 29 Dec, the same entry at two levels); the live trader books it once.

## The footprint that is drawn and the footprint that is traded (2026-12-31)

**What was wrong, chart only.** The chart's strategy read the drawn row height (from the newest candles, or changed with − / +); trader and replay use one height per session, from the candles before it. It also let stacks of
earlier days back a fill; the trader ends them with the session. Both now follow the trader for NSE, MCX and Delta (`sessionSteps`, `lib/tv/footprint.ts`; `endWithSession`, `lib/tv/stacked-imbalance.ts`). − / + changes only the
drawing. Against the 24 trades the trader's code takes in the recorded sessions, live preset: 20 the same, 4 missing, 3 extra → 21, 3, 2. NQ is as before: chart and NQ trader both use the newest candles' height.

**What was missing, everywhere.** The 09:15 candle never had a recorded footprint (0 of 239 sessions), though 210 sessions hold at least 95% of its volume, and 199 candles were dropped after more than two minutes without a
trade although nothing was missed. The chart now draws them.

**`fullTicks`: they confirm trades too, always (the user's choice, 2026-12-31).** Built the same day as a setting that was off; its checkbox is gone and a saved off is ignored, for every preset and market, the live trader and the
NQ paper trader included. **Ours, a data repair, nothing he teaches.** It does not set up yesterday's levels before the first candle closes (F-036). On NSE futures the 95% is measured after calendar-spread volume is taken
out, which could otherwise hide a hole. `pnpm ar:check` and the review chart still read an older trade without these candles.
Replay (239 sessions, 30 Nov to 30 Dec, net of charges, spread repair on in both): live settings 29 trades, +₹61,731 → 30, +₹64,491, one trade added (SBIN 30 Dec). Chart defaults 64, −₹40,998 → 65, −₹42,405. **Not enough trades to tell.**

**`pnpm ar:check`** compared only trades after the service's last start, so a restart after the close (28 and 30 Dec) made it report good trades as "the replay does not take it". Fixed. 21 to 31 Dec, 12 futures: 14 of 15 booked
trades identical; the other (TCS 22 Dec) has the same exit price under another name, because its saved settings are older than `gammaPositiveRunner`.

Tests: `lib/tv/tick-full.test.mjs`, `lib/tv/replay-check.test.mjs`.

## The flat-by time is the minute it says — `flatExact` (always on since 2026-12-31, no setting)

A flat-by time of 15:22 used to close trades at 15:25, with the 5-minute candle that reached it. An open trade now closes at the 1-minute close ending at the flat-by time, and a stop or target after it no longer counts. The checkbox is
gone and a saved off is ignored (the user's choice). Ours: he gives no such rule. Without 1-minute candles, and for the NQ paper trader (which passes none), the candle's close is used.
Replay (239 sessions, 30 Nov to 30 Dec, net of charges), live settings: the same 30 trades, 8 with another exit price, +₹64,491 → +₹61,312. The older trades keep their record: `pnpm ar:check` reads each as it was taken.
