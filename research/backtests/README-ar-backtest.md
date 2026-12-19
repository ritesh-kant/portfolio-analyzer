# AR strategy backtest (NQ futures)

The Auction Resolution strategy from the order-flow course (rules: `research/specs/orderflow-course-ar-model.md`,
plan: `research/specs/ar-model-chart-strategy-plan.md`) runs from one TypeScript engine,
`apps/web/lib/tv/ar-strategy.ts`, in two places:

| Where | What it tests | Use it for |
|---|---|---|
| **/chart → bottom bar → Strategy Tester** | the candles loaded on the chart (5 m: last 60 days) | looking at trades, A/B-ing a setting, costs |
| **`pnpm bt:ar`** | every candle saved in `.cache_yahoo_futures/` (5 m since 2026-09-03, 60 m since 2024-06) | the full saved history, saved runs |

Both use the same cost and stat maths (`apps/web/lib/tv/strategy-tester.ts`), so they print the same numbers on
the same candles. The Strategy Tester's tabs:

- **Overview**: net after costs, how trades ended, longs/shorts, and why setups did not trade.
- **Trades**: click a row to jump the chart to that trade.
- **Compare**: change any setting and see A (the chart) beside B, with which trades each run took.
- **Costs**: contract (NQ, MNQ, …, NSE futures), contracts or lots, fees, slippage, and the cost of one round trip
  item by item. NSE futures take their lot and tick size from Upstox's contract list and pay ₹20 brokerage an
  order, STT 0.05 % of the sell value (since 1 April 2026; 0.02 % before), the NSE charge ~0.00183 % a side,
  SEBI ₹10 a crore, stamp duty 0.002 % of the buy value and 18 % GST on the fees: about ₹990 a NIFTY lot round
  trip at 25,300, of which ₹823 is STT.

## Command line

```bash
pnpm bt:ar
```

```bash
pnpm bt:ar --vs entry=close
```

```bash
pnpm bt:ar --set minRR=2 --set windowEnd=12:00 --tag later_window
```

```bash
pnpm bt:ar --interval 60m --contract MNQ --contracts 2 --slip 2
```

Record today's gamma levels (QQQ options scaled to NQ, the chart's Gamma Levels maths). Run it once a day, before
New York opens. The file cannot be re-fetched later, so `gamma_snapshots/` is not git-ignored and should be committed:

```bash
pnpm bt:gex
```

```bash
pnpm bt:gex --show
```

```bash
pnpm bt:ar --from 2026-10-14 --set confirm=orderflow --set entry=lvn
```

- `--set key=value` changes A; `--vs key=value` makes B = A plus that change, printed side by side. Keys are the
  fields of `ArStrategyCfg` (`range` = `both`/`week`/`swing`, `rangeDays`, `legTrades`, `entry` = `pullback`/`close`/`lvn`,
  `entryWait`, `windowStart`, `windowEnd`, `flatAt`,
  `minRR`, `swingMult`, `confirmWithin`, `stopBuffer`, `allowWarnings`, `requireOutsideValue`, `requireStack`,
  `confirm` = `candles`/`orderflow`, `absorbVol`, `flipShare`, `valueRows`, `envRule` = `structure`/`efficiency`,
  `compress`, `sideways` = `warn`/`block`, `envWindow`); times as `HH:MM` New York.
- **Order flow (phase 4).** `confirm=orderflow` replaces the candle rule with his footprint read
  (`apps/web/lib/tv/ar-orderflow.ts`): absorption on the extreme candle (≥ `absorbVol` × usual volume, POC at the
  rejection end, closed in the other half), then a delta flip (≥ `flipShare` of a later candle's volume on the
  trade's side). `entry=lvn` rests the order at the confirmation candle's low-volume row. The runner builds the
  footprint from the saved 1-minute bars (only ~4 weeks; it prints how many candles have one), exactly as the chart
  does, so on NQ it is **estimated**: each minute's volume is called buying or selling by where that minute closed.
  The chart uses recorded ticks instead where they exist (NSE futures), and every trade says which (`flow_source`).
  Extra CSV columns: `confirm`, `flow_source`, `absorb_time`, `absorb_vol_x`, `flip_share`, `entry_rule`, `stack`.
- **Decoder zone.** `zone=decoder` swaps his 0.705–0.886 zone for the "dark pool decoder" stand-in: touch at 0.62
  of the leg, cancel on a close past 0.81 (`DECODER_LEVELS` in `apps/web/lib/tv/ar.ts`). The levels are the median
  of five boxes measured off his screen, not his formula (`research/specs/orderflow-course-ar-model.md` §2a′).
- **Gamma (phase 5).** Every run reads the recorded gamma snapshots in `gamma_snapshots/<SYMBOL>.jsonl`
  (`pnpm bt:gex`, below). Each candle uses the newest snapshot read before it closed, if it is at most 4 days old.
  Every trade records its regime: price above the gamma flip is positive gamma, below it is negative. The run also
  prints a by-regime split. Since 2026-11-28 the default is `gamma=levels`: gamma levels are trade locations and
  targets, as in his live trades (see "Gamma as he uses it" below); `gamma=targets` keeps only the targets and the
  tighter management, `gamma=off` only labels trades. Extra CSV columns: `gamma_regime`, `gamma_zone`, `gamma_flip`,
  `gamma_at`, `gamma_level`, `leg_target`. **Recording started 2026-11-14** (NQ, one snapshot so far), so earlier
  candles have no regime, and levels are only used from a snapshot at most 60 minutes old: on the saved NQ history
  gamma changes nothing yet.
- `--from` / `--to` (YYYY-MM-DD) cut the window; `--interval` is `5m` (default, his timeframe), `15m` or `60m`.
- Costs default to NQ × 1, one tick of slippage per side, ~IBKR all-in fees: 0.725 points a round trip.
- Every run is saved to `ar_runs/<id>/` (`run.json` with the exact settings, `trades.csv`, `trades_b.csv` with
  `--vs`) and counted in `ar_runs/ledger.jsonl`, like the Lab. `--no-save` skips that.

`trades.csv` uses bt17 column names where they apply (`date, symbol, entry_time, exit_time, entry, stop, target,
exit, exit_reason, qty, gross_pct, net_pct, setup`), plus `side`, `gross_pts`, `net_pts`, `net_r`, `gross_usd`,
`net_usd` and `warnings`. Money is in USD, so there are no `_inr` columns, and times are New York time. The backtest
dashboard does not list these runs: it charts NSE longs only. The chart's Strategy Tester is the viewer.

## Check the trades

`node research/backtests/ar_validate.mjs` (same `--interval/--from/--to/--set` as `bt:ar`) re-checks every trade
from the raw candles with its own maths. **engine** lines test the engine against its own rules: real swing prices,
0.705/0.886, first touch, no close past 0.886, confirmation candle, fill, stop, target, exit, points. A FAIL there is
a bug. **course** lines test the trade against the video: 1h higher highs/lows, 09:30–11:00 New York, zone outside the
leg's value area. A NO there is a place where our defaults differ from the course.
First run (2026-11-26, 5 m, 09-03 → 11-24, the old swing rule): 6 trades, every engine check passed. All 6 were
confirmed after 11:00, and 4 of 6 had the zone inside the value area. In his 09:30–11:00 window: 0 trades.

## The week range (default since 2026-11-26)

His condensed course (`WEHgjZhg5bI`, notes: `research/specs/orderflow-course-ar-model.md` "Second source") draws the
Fib on the hourly "most active range". `range=week` codifies it:
- **The range** is the highest high and lowest low of the last `rangeDays` (7) days, drawn from the earlier one to
  the later one.
- **The trend** comes from the same range: high first = down (sell the premium), low first = up (buy the discount).
  A close past its 0.886 makes the trend unclear until a new high or low.
- **Re-arming:** while price sits in the zone, the setup is watched again after each confirmation window, up to
  `legTrades` (3) trades per range.

It reproduces his 20–28 Oct 2026 zone (29,781–29,985 against his 29,781–29,983). `range=swing` is the older rule
(latest swing of `swingMult` × ATR, with `trendRule`). The Range Fib Zone indicator draws the same week range by
default.

First look (exploratory, 5 m, 09-03 → 11-24, NQ × 1, `ar_runs/20261126-122039_5m_week_vs_swing/`):

| | week range (A) | swing (B) |
|---|---|---|
| Trades | 11 (0 targets / 8 stops / 3 flat at 16:00) | 6 (1 / 5 / 0) |
| Net after costs | −$5,936 | −$1,540 |
| Median per trade | −$862 | −$805 |
| Average / median R | +0.00R / −1.01R | −0.56R / −1.02R |

No trade is in both runs. Week-range targets are 500–2,600 pts away, so no target was hit inside a day: the two
winners (+6.25R, +2.31R) were closed at 16:00. In his 09:30–11:00 window the week range takes 1 trade (11-23, −0.31R
at 16:00). Every engine check in `ar_validate.mjs` passed on all 11 trades.

Known edge: the window rolls. When the week's high or low turns 8 days old, the range moves to the next extreme. On
28 Oct the 21 Oct high aged out during the day, and the range became a slightly lower one that had already been
closed through, so the trend read "unclear" a few hours before the real break at 16:00.

## Breakeven and trailing stop (default since 2026-11-26)

His live trades (4 h course 3:33–3:48, `research/specs/orderflow-course-ar-model.md` "Trade management"): "we're 25
points in profit, stop's going to break even", then "stop is going to actually trail behind this 5-minute candle",
or "right above … the POC of the last 15-minute candle". Settings:
- **`breakeven`** (25), **`breakevenUnit`** (`points`; `R` on NSE, default 0.6 there): once a completed candle has
  gone that far past the entry, the stop moves to the entry.
- **`trail`** = `candle` (default), `poc15` (POC of the last 15-minute block, from the footprint) or `off`. It starts
  after breakeven; with `breakeven=0` it starts right after the fill.

**No look-ahead:**
- Every move is decided at a candle's close and used from the next candle.
- The fill candle moves nothing.
- A stop only tightens and is never placed past the close.
- Exits at a moved stop are labelled `breakeven` or `trail`, and R is still measured against the initial stop.
- `ar_validate.mjs` replays the moves with its own code; the `poc15` trail is not re-checked there.

Not modelled: his DOM references (trailing above "large sellers") and trailing tighter where buyers already defended
once. Positive gamma does tighten the management since 2026-11-28: breakeven, and so the trail, comes at half the
usual distance (see "Gamma as he uses it").

First look (exploratory, 5 m, 09-03 → 11-24, week range, `ar_runs/20261126-131905_5m_manage_vs_none/`):

| | breakeven 25 + candle trail (A) | none (B) |
|---|---|---|
| Trades | 14 (7 stop / 2 breakeven / 4 trail / 1 end of day) | 11 (8 stop / 3 end of day) |
| Win rate | 29 % | 18 % |
| Net after costs | −$6,910 | −$5,936 |
| Median per trade | −$496 | −$862 |
| Average / median R | −0.29R / −0.66R | +0.00R / −1.01R |

On the 11 trades both took:
- **Rescued:** two losers (10-01 −$1,206 → −$14; his 10-27 short −$862 → +$701).
- **Cut:** the only two big winners (09-30 +$2,966 → +$151; 10-21 +$1,368 → +$114).
- **Re-entries:** the 3 extra trades it allowed add +$339.

Net −$974. The same pattern this repo has seen before: on a signal with no measured edge, management that raises the
win rate and the median tends to cut the few large winners (`project_pv_overlay_falsebreak_coststop`, BT46). n = 14:
nothing is settled; a believable test needs a BT number.

## Environment from 4h structure (default since 2026-11-26)

The older read (`envRule: 'efficiency'`) called a market trending when net move ÷ distance travelled ≥ 0.35 over the
last 12 one-hour and 6 four-hour candles. That fails in three ways:
- a staircase trend (rally, pause, rally) travels far back and forth, so it reads sideways;
- 12 hourly candles are half a day on NQ but 2 sessions on NSE;
- longer windows read sideways almost everywhere (NIFTY 0.08, NQ 0.10 over 5 sessions).

The new read (`envRule: 'structure'`, `structureReads` / `dayRangeRatio` in `ar.ts`) follows his steps 1a/1b:
- **Trending:** on 4-hour candles, higher highs and higher lows (or a close more than 0.25 × ATR past the last swing
  high) = up; the mirror = down. A zone against it fails.
- **Sideways:** the swings overlap (a higher high with a lower low, or the reverse). This warns: his condensed
  course says to fade the range's extremes there, not to stand aside. `sideways: 'block'` refuses it.
- **Choppy:** the last trading day's range (counted in 1-hour candles, so a day means the same on NSE and NQ) is
  under `compress` (0.6) × a normal day's. No trade.
- **The 1h** is shown but does not decide. During a pull-back into the zone it usually points the other way.

Labelled moments (`envRule` old → new):

| Moment | Old | New |
|---|---|---|
| NIFTY 1h, 11-23 13:15 (you: up) | fail, 1h + 4h sideways | pass, 4h up: higher highs and higher lows |
| NQ 5m, 11-24 21:45 IST (you: down) | pass | pass, 4h down: lower highs and lower lows |
| His MNQ short, 27 Oct 10:00 ET | fail, sideways | warn, 4h sideways (he took it) |
| His MNQ short, 28 Oct 10:00 ET | fail, choppy | warn, 4h sideways |

NQ 5m, 2026-09-03 → 11-24 (`pnpm bt:ar --vs envRule=efficiency --vs sideways=block`, run
`20261126-154307_5m_env_structure_vs_efficiency`):

| | Structure (new) | Efficiency + block (old) |
|---|---|---|
| Trades | 15 | 14 |
| Win rate | 20% | 29% |
| Net after costs | −$6,524 | −$6,910 |
| Average / median per trade | −$435 / −$15 | −$494 / −$496 |

10 trades are the same in both. The change is about reading the market correctly; with 15 trades it says nothing
about edge.

## Location: week range + latest intraday swing (default since 2026-11-26)

The week range alone misses the pull-back you'd trade inside a trend. Example, NQ 24 Nov (IST):
- the leg was 26,509.75 (20:30) → 25,998 (21:40), with its premium zone at 26,359–26,451;
- price touched the zone at 23:00, peaked at 26,401.50, then fell to 25,027.50 the next day;
- the week range's zone (26,994–27,512) was 960 points away.

`range: 'both'` watches two zones, each followed every candle:
- **Week range:** as before, his zone.
- **Latest intraday swing:** the latest swing leg on the chart's own candles (`swingMult` × ATR, 2 by default) in
  the 4h trend's direction. There is none while the 4h is sideways.

Whichever zone price reaches first is traded (the week range if both). Otherwise the checklist shows the zone nearer
to price and names the other ("also watching …"). `range: 'week'` and `range: 'swing'` keep one of them only.

On 24 Nov the leg is confirmed as a swing at 22:35 IST, before the 23:00 touch, so there is no look-ahead. The
checklist passes Environment and Location there. It did **not** trade: the candle confirmation (a red candle closing
below the extreme candle's low within 6 candles) never fired, because price drifted down instead.

NQ 5m, 2026-09-03 → 11-24 (`pnpm bt:ar --set range=both --vs range=week`, run `20261126-155110_5m_loc_both_vs_week`):

| | Both (new) | Week only |
|---|---|---|
| Trades | 29 | 15 |
| Win rate | 31% | 20% |
| Net after costs | −$6,656 | −$6,524 |
| Average / median per trade | −$230 / −$15 | −$435 / −$15 |
| Net without the best 3 | −$10,255 | −$8,312 |

The 15 week-range trades are the same in both. The 14 intraday-leg trades together lose $132 after costs: no edge
either way, n tiny. NIFTY 1h (3 months of bars) has only 1 trade in either mode.

## Confirmation: why the 24 Nov setup did not trade (2026-11-26)

The candle rule (`candleRule: 'beyond'`, default) needs a candle in the trade's direction to close past the far end
of the candle that made the extreme, within `confirmWithin` (6) candles of the touch. On 24 Nov (IST):
- **Touch and extreme:** the touch was at 23:00; the extreme was the 23:15 candle (high 26,401.50, low 26,291.75).
- **Too late:** a red close below 26,291.75 came only at 23:45 (26,290.00), 9 candles after the touch.
- **Near miss:** the 23:15 close was 0.75 points short of the 23:10 candle's low.
- **His order flow** (estimated from 1-minute bars): delta flipped (+1,254, then −1,025 and −940), but the 23:15
  candle was not absorption: 0.9× the usual volume (the rule needs 1.5×), POC near its low. `confirm=orderflow`
  refuses it too.
- **Looser rule** (`candleRule: 'midpoint'`, a close past the extreme candle's middle, his "closes away from the
  level"): it enters at 23:10 (26,333.63) and is stopped at 23:15 (stop 26,391.84) by the spike to 26,401.50. The
  intraday leg is then used up.

NQ 5m, 2026-09-03 → 11-24 (the saved cache ends before the 24 Nov setup):

| | Default | `confirmWithin=12` | `candleRule=midpoint` |
|---|---|---|---|
| Trades | 29 | 35 | 39 |
| Win rate | 31% | 40% | 38% |
| Net after costs | −$6,656 | −$5,400 | −$1,470 |
| Average / median per trade | −$230 / −$15 | −$154 / −$15 | −$38 / −$15 |
| Net without the best 3 | −$10,255 | −$9,223 | −$6,656 |

- **What `midpoint` changes:** it adds 19 trades (+$5,324, median +$194, 11 wins) and drops 9 (+$543).
- **Why this is weak evidence:** it is the same 69-day window that the environment and location rules were reworked
  on today, so it is in-sample and exploratory. A believable result needs a pre-registered BT number and a window
  not used for tuning.
- The default stays `beyond`.

## Order flow by his words only (`flowRule: 'video'`, the order-flow default since 2026-11-26)

Our order-flow thresholds (absorption volume ≥ 1.5× the median of 12 candles, POC in the outer third of the
candle, flip ≥ 10% of volume) are not in either video. `flowRule: 'video'` keeps only what he says:
- **Absorption:** the candle holding the extreme has its POC in the wick at the rejection end (beyond its body)
  and closed against the push ("closed bearish" in his example). No volume threshold: he says "heavy volume" but
  gives no number.
- **Flip:** a later candle whose delta is on the trade's side at all, and that closes in the trade's direction. It
  cannot have made a new extreme ("next candle fails to continue").

On 24 Nov both versions refuse the setup. The 23:15 candle's POC is 26,302.50 (estimated), in the lower wick,
below its body (26,332.25–26,368.50). Your footprint shows the same row (912 × 553 near 26,305).

NQ 5m, 2026-10-14 → 11-24 (the only stretch with a footprint, estimated from 1-minute bars):

| | Candles (default) | Order flow, ours | Order flow, video | Ours, no volume test | Video + LVN entry |
|---|---|---|---|---|---|
| Trades | 14 | 0 | 3 | 1 | 5 |
| Net after costs | −$1,729 | $0 | +$813 | −$396 | −$422 |

46 setups failed the video rule, nearly all on the POC-in-the-wick condition. Three trades say nothing about
edge. The footprint for NQ is an estimate (each minute's volume spread over that minute's range), so the POC
position is approximate. Only recorded ticks (NSE) give a measured one.

## Order flow is the default confirmation (since 2026-11-26)

`confirm: 'orderflow'` with `flowRule: 'video'` is now the default, his step 4 in his words. The candle rule
(`confirm: 'candles'`) is our stand-in and stays available.
- **Needs a footprint.** The chart builds one whenever the AR Strategy is on: from recorded ticks where they exist
  (NSE), else estimated from 1-minute bars, which Yahoo keeps for only about 4 weeks. Older setups skip with
  "no footprint data for the order-flow check".
- **NQ 5m, all saved candles** (`pnpm bt:ar --vs confirm=candles`, run
  `20261126-165455_5m_default_orderflow_vs_candles`):

| | Order flow, video (new default) | Candles |
|---|---|---|
| Trades | 5 | 29 |
| Win rate | 60% | 31% |
| Net after costs | +$61 | −$6,656 |
| Median per trade | +$347 | −$15 |
| Net without the best 3 | −$1,494 | −$10,255 |

  56 setups before 2026-10-14 could not be checked: no footprint. Five trades say nothing about edge.

## Which swing is the intraday leg (`legRule`, 2026-11-27)

**The problem.** The intraday leg used to be the *latest* swing leg (2 × ATR zigzag). A pull-back inside a leg
produces a smaller swing, and that replaced the leg the trader is watching. NIFTY futures, 26 Nov:
- **Your leg:** 25,834.40 (09:45) → 26,093.00 (10:55), zone 25,863.88–25,910.69.
- **12:50:** an inner swing confirmed, 25,981.00 → 26,069.90 (a lower high). It replaced your leg.
- **13:10:** that inner swing's zone was cancelled, so nothing was watched when price reached your zone (13:50).

Rules tried on your two examples (NIFTY 26 Nov 13:50, NQ 24 Nov 23:00 IST):

| Rule | NIFTY | NQ |
|---|---|---|
| A latest swing, 2 × ATR (old) | 25,981 → 26,069.90 ✗ | 26,509.75 → 25,998 ✓ |
| A latest swing, 3 × ATR | ✓ | ✓ (a tuned number, fragile) |
| B structure leg, any day | 25,480 → 26,114.10 (2-day leg) ✗ | ✓ |
| C largest unbroken leg, last 6 h | ✓ | ✓ (6 h is a tuned number; misses staircases) |
| **D structure leg within today's session** | **✓** | **✓** |

**D, `legRule: 'structure'` (default),** `structureLeg` in `ar.ts`:
- A swing beyond the leg's end (a higher high for an up leg) starts or extends the leg, from the lowest low since
  the previous leg end.
- A swing that stays inside the leg (a lower high) is an internal pull-back and changes nothing.
- A low under the leg's origin ends it.
- Only today's swings count (a gap over an hour starts a session). Before today has a leg, yesterday's is used.
  Longer legs are the week range's job.

It adds no new number and follows his "latest clear leg" and "higher highs and higher lows".

NQ 5m, all data: with order-flow confirmation the same 5 trades either way (confirmation decides); with candle
confirmation 25 trades, −$5,728, vs 29 trades, −$6,656 with `latest`.

**26 Nov after the fix.** Your zone is watched and the touch at 13:50 registers. Order flow then refused it because
of three rules that are ours, not his:
- **Absorption only on the extreme candle.** 13:55 (the low) is not absorption: POC in the body, closed red. 14:15
  is: POC in the lower wick, closed green. `absorbAt: 'zone'` reads any candle at the level that price has not gone
  past since.
- **Confirmation within 6 candles.** The flip came at 14:25 (+4,912), 7 candles after the touch.
- **Reward ÷ risk ≥ 1.5.** With both the above relaxed it confirms, but RR is 1.35. The stop is under the 13:55 low.

NQ 5m, all data (exploratory, n tiny):

| | Default | `absorbAt=zone` | + `confirmWithin=12` | + `minRR=0` |
|---|---|---|---|---|
| Trades | 5 | 7 | 7 | 12 |
| Net after costs | +$61 | −$699 | +$190 | −$4,620 |
| Median per trade | +$347 | −$351 | +$347 | −$183 |

With all three relaxed, 26 Nov trades: long 25,969 at 14:30, trailed out at 26,022.61 (14:50).

## Order flow by his decision tree (`flowRule: 'tree'`, default since 2026-11-27)

The one-candle rule (`flowRule: 'video'`) made two of his signs mandatory on a single candle: POC in the wick and a
close against the push. He lists the signs of absorption (heavy volume, strong delta, the next candle fails to
continue, POC at the rejection end) but never says one candle must show them all. His decision tree is
"aggression failed to produce a result? pressure flipped?" `[S+V 3:09–3:10]`. `flowRule: 'tree'` codes that, with
no numbers of ours (`failedAggression` in `ar-orderflow.ts`):
1. **Aggression at the level:** a candle since the touch that traded into the zone, with delta on the pushing side
   (sellers for a long). Of those, the one with the most pushing delta.
2. **Failed:** no candle after it has traded past its low (high for a short).
3. **Pressure flipped:** a later candle whose delta is on our side and that closes our way, still without a new low.

POC in the wick is shown in the checklist when present, never required.

**NIFTY futures, 26 Nov** (estimated footprint, as on your chart):
- Selling at 13:55 (delta −27,245 on 53,105) failed: 14:00 made no lower low.
- Delta flipped +20,051 at 14:05.
- Long 25,925.60 at 14:10, stop 25,877.62, trailed out at 26,022.61 (14:50), +97.0 points.

**NQ, 24 Nov:** buying at 23:00 failed and delta flipped at 23:05, so it shorted at 26,333.63 (23:10). The 23:15
spike to 26,401.50 stopped it.

**NQ 5m, all data** (footprint only from 2026-10-14):

| | Decision tree (new) | One candle | Candles |
|---|---|---|---|
| Trades | 12 | 5 | 25 |
| Win rate | 58% | 60% | 40% |
| Net after costs | +$2,439 | +$61 | −$5,728 |
| Median per trade | +$334 | +$347 | −$15 |
| Net without the best 3 | −$161 | −$1,494 | −$7,878 |

**NIFTY futures 5m, 2026-09-30 → 11-27** (footprint from 10-27; one lot of 65; costs from the Strategy Tester's NSE
futures model, ~₹975 a round trip; script in the session scratchpad, not the repo):

| | Decision tree (new) | One candle | Candles |
|---|---|---|---|
| Trades | 5 | 1 | 5 |
| Winners | 1 | 1 | 2 |
| Gross points | −24.4 | +35.3 | +104.1 |
| Net after costs | −₹6,550 | +₹1,296 | +₹1,786 |
| Median per trade | −₹2,150 | +₹1,296 | −₹988 |

On NIFTY the decision tree's only winner is 26 Nov; the other four were stopped. 12 + 5 trades are far too few to
tell the rules apart; the decision tree is the default because it is his rule, not because of these numbers.

## A session that runs from the open: the leg starts at the opening low (NSE, 2026-11-27)

**The miss.** NIFTY futures 25 Nov: gap up to 25,730 at 09:15, straight rally to 26,114.10 at 11:45, pull-back
into the 0.705–0.886 zone (25,773.79–25,843.31) at 12:55–13:15. The strategy watched only the week range. The
swing finder (ZigZag of 2 × ATR) had no swing low on 25 Nov: it carried the 23 Nov 15:20 low (25,480) across
the overnight gap, so the morning's low was never a swing. The session's only swing was the 11:45 high, and
`structureLeg` needs a swing low before it. The fallback (23 Nov's leg) was also gone: 25,480 broke that leg's
origin.

**The fix (OUR rule, NSE only via `sessionLegs`).** `withSessionOpen` puts the session's opening extreme in front
of the session's swings: the lowest low before a first swing high (the highest high before a first swing low),
counted from when that swing is confirmed. It applies only where the market closes overnight; NQ is unchanged.

**25 Nov now.** The zone is touched at 12:55. Selling at 13:15 (delta −13,700 on 100,165, POC in the wick) fails,
and delta flips +11,039 at 13:20. Long 25,825.20 at 13:25, stop 25,763.58, trailed out at 25,863.34 at 13:35:
+38.1 points.

**NIFTY futures 5m, 30 Sep → 27 Nov** (footprint from 27 Oct; 1 lot of 65 assumed; Strategy Tester NSE costs):

| | Decision tree | One absorption candle | Candle rule |
|---|---|---|---|
| Before | 5 trades, 1 win, −₹6,550, median −₹2,150 | 1 trade, +₹1,296 | 5 trades, +₹1,786, median −₹988 |
| After | 6 trades, 3 wins, +₹5,219, median −₹259, without best 3 −₹9,696 | 3 trades, 3 wins, +₹10,915, median +₹1,475 | 8 trades, 4 wins, +₹2,577, median −₹340 |

The decision tree gains 25 Nov (+₹1,475) and 4 Nov (+₹8,145, target); 11 Nov drops out. Six trades: exploratory.

## NSE futures: footprints from the contract's start (2026-11-27)

The chart asked for only 4 weeks of 1-minute bars on NSE futures (four 7-day windows), so order flow could confirm
only from 27 Oct. Upstox serves the contract's 1-minute bars from its listing (Dec contract: 30 Sep), so the chart
now walks back a week at a time up to the delta view's depth (93 days). The note now reads "~58 days (100% of
candles covered)".

The trades did not change (still 6, +₹5,219): every October candle fails at the environment step, "not enough 4h
swings yet to read the market", until 27 Oct. The 4h structure is read from the contract's own candles, and a
contract that started on 30 Sep needs about four weeks of them. Trading October would need the 4h read from a longer
series (older contracts joined, or the NIFTY index).

## Low volume: his "low participation" (`minVolume`, 2026-11-27, off by default)

**His words** (notes from the full transcript): the third environment is "low participation / compression": "slow
tape, thin liquidity", tight overlapping candles; in it he does not trade ("there isn't even room for a decent
reward-to-risk"). "A level without participation is not a trade." He gives no number.

**OUR codification** (`relativeVolume` in lib/tv/ar.ts): at each candle, the volume of the candles in the last 30
minutes ÷ the median volume in the same clock window on up to 20 earlier days (at least 5, else "volume not
checked", a warning). Same clock window because volume follows the clock (busy open, quiet lunch). Below
`minVolume` × usual fails the environment. Thresholds tested, fixed before running: 1.0 and 0.8.

**NSE futures:** a contract's own volume before the previous monthly expiry is the quiet next-month contract's, so
the chart compares only with days since then (`volumeSince`, `nseFrontMonthSince`: the day after the previous
month's last Tuesday). The Dec contract has 3 such days, so on NIFTY it reads "not checked" and changes nothing yet.

**NQ 5m, all saved data** (`pnpm bt:ar --vs minVolume=…`; runs `ar_runs/20261127-141223_5m_minvol_*`):

| | Off (default) | 0.8 | 1.0 |
|---|---|---|---|
| Decision tree | 12 trades, 58% won, +$2,439, median +$334, without best 3 −$161 | 10, 70%, **+$3,846**, median +$432, without best 3 +$1,245 | 7, 71%, **+$3,317**, median +$709, without best 3 +$717 |
| Candle rule | 25 trades, 40% won, −$5,728, median −$15 | 24, 38%, −$6,433 | 22, 45%, −$4,704 |

On the decision tree both levels remove only losing or flat trades (0.8 removes two stop-outs). On the candle rule
the effect is mixed (0.8 worse by $705, 1.0 better by $1,024; the filter also lets a few different setups through
later). Twelve and 25 trades: exploratory, not a result. Off by default until a pre-registered test.

## Candle confirmation removed (2026-11-27)

At the user's request, following the video: he always confirms on the footprint, never on a candle pattern. The
`confirm` setting (`'candles' | 'orderflow'`) and `candleRule` are gone; confirmation is always order flow
(`flowRule`: his decision tree by default, or 'video' / 'ours'). Candles without a footprint cannot confirm and skip as
"no footprint data". The candle-rule numbers earlier in this file (and the "Candle rule" rows in the tables above) are
history: `pnpm bt:ar --vs confirm=candles` is now refused as an unknown setting. The default results do not change
(NQ: 12 trades, +$2,439), since order flow was already the default. The strategy tests now give their synthetic
candles a footprint whose delta follows each candle's colour.

## Environment read: three fixes (2026-11-28)

A review of step 1 on the saved NQ candles (1-hour: 2024-06-23 → 2026-11-24, ~600 sessions; 5-minute: 2026-09-03 →
11-24). All three rules are OURS (he gives no numbers), each has a setting that restores the older behaviour, and
all three are on by default.

**1. A 4h break holds (`breakHolds`, default on).** "Closed past the last swing" used to lapse on the next candle
that closed back inside the tolerance. The read then fell back to swings that had all formed before the break, so it
could flip up → down with no break downwards. Now the break stands until a later swing is confirmed or a candle
closes past the opposite swing.

**2. Equal highs and lows (`equalSwings`, default 0.25 × ATR, 0 = off).** A high one tick above the last one counted
as a higher high. Now a swing high (low) is higher or lower only when it differs by more than 0.25 × the 4h ATR, the
same margin a close must clear a swing by. Inside that the swings are equal, which reads sideways.

Effect on the 4h read (NQ, 3,731 four-hour candles):

| | Older | New |
|---|---|---|
| Up / down / sideways | 46% / 31% / 24% | 44% / 27% / 29% |
| States lasting one candle | 66 of 356 (18.5%) | 23 of 312 (7.4%) |
| Median state | 0.8 days | 1.2 days |
| Up ↔ down flips with no break the other way | 13 | 0 |

**3. Choppy from the last hour (`chopRule: 'hour'`, default; `'day'` = the older rule).** The older rule compared the
last trading day's range with a normal day's, which describes yesterday. The new rule (`chopReads` in `ar.ts`)
compares the last hour with the same clock hour on up to 20 earlier days (at least 5):
- **tight:** its high-low is under `compress` (0.6) × the usual for that hour, and
- **slow:** its volume is under `chopVolume` (0.8) × the usual for that hour. With too few earlier days to compare
  volume (an NSE future just after expiry), or `chopVolume: 0`, tight alone.

It needs half an hour of the session's own candles, so it does not read the first 30 minutes after an open.

How well each sign anticipated the next hour (NQ 1-hour candles closing 09:30–15:00 New York, 3,570 hours on 597
days; "tight next hour" = its range under 0.6 × the usual for that hour, which happens 15.5% of the time):

| Flag | Hours flagged | Next hour tight after the flag / without | Median next-hour range (× usual) |
|---|---|---|---|
| Older: last day's range < 0.6 | 12.9% | 33% / 13% | 0.72 vs 1.03 |
| Last hour's range < 0.6 | 15.0% | 36% / 12% | 0.68 vs 1.05 |
| Last hour's volume < 0.8 | 18.9% | 34% / 11% | 0.71 vs 1.05 |
| **New: tight AND slow** | 8.8% | **43% / 13%** | **0.64** vs 1.03 |

Tested and left out: **candle overlap** (the share of each candle's range inside the one before) and **efficiency**
(net move ÷ path). On 5-minute NQ the next hour was tight 4.6% of the time after high overlap and 5.1% without, and
4.1% vs 5.5% for low efficiency: no information. `environment()` still computes both for the `efficiency` rule.

**Trades.** `pnpm bt:ar --vs chopRule=day --vs breakHolds=off --vs equalSwings=0` (run
`20261128-105641_5m_env_fixes_vs_old`): the same 12 trades either way (+$2,439, 58% won, median +$334). The
environment line changed on 294 of the 4,445 candles inside 09:30–16:00, but none of them held a confirmed setup.
The new chop rule flags 97 candles on 13 days; the older one 96 candles on 3 days.

**What this does not show.** These fixes make the read steadier and closer to his words. They are not evidence of
an edge: on the same 600 sessions a 4h "up" read was followed by a higher close one candle later 54.6% of the time
against 53.3% for any candle, and "down" by a lower close 45.5% of the time. The thresholds were looked at on this
same data, so the table above is in-sample.

Still missing from his step 1: the no-trade vote (2–3 of six signs), failed-breakout counting, value migration
(session and weekly value areas, the overnight VAL), and the gamma regime as part of the environment line.

## Gamma as he uses it (default since 2026-11-28)

From the 4-hour course's gamma lesson (2:08–2:46) and both live-trading days (3:30–3:50), re-read with the frames
(notes: "Gamma in his decisions" in `research/specs/orderflow-course-ar-model.md`). He never enters because of a gamma
level: "gamma is going to suggest, but order flow in my system always is the one that decides". What changed:

| | Before | Now |
|---|---|---|
| Regime read from | every expiry recorded | **the nearest expiry** (`gammaScope: 'nearest'`; his screen has 0 DTE selected; on NIFTY the nearest weekly). `'all'` is the old read |
| Zones | positive / negative | **four**, with TanukiTrade's transition band: positive, positive transition (HVL → cT), negative transition (pT → HVL), negative. Shown in the panel and on each trade; the rules below use only positive / negative |
| Target | positive gamma only: the first level before the leg's end | **both regimes**. Positive: the first level of any kind (take profit quickly). Negative: the first **major** level, so it holds through C2/P2… (all five of his live targets were a put wall or P-level, and he exited at the wall) |
| Management | same in both regimes | positive gamma: breakeven, and so the trail, at **half** the usual distance |
| Location | Fib zones only | `gamma: 'levels'`: a **major level is a location of its own**, and a major level inside a Fib zone is named there (his "location within location") |

**Major levels:** the gamma flip (HVL), the first call wall (C1), the first put wall (P1), and a strike carrying at
least `gammaStack` (4) of TanukiTrade's labels: a "stacked" level. His two examples have 4 and 5 labels.

**A gamma level as a location** (18 May: three shorts under the HVL toward the put wall; 28 Apr: two longs off the put
wall, then a short from a 4-label strike back to it):
- The zone is the level ± `gammaBand` × ATR 14 (0.5).
- The side price comes from sets the idea: from below, a short if buyers fail there; from above, a long if sellers
  fail.
- Confirmation is the same footprint read as for any zone. The stop goes beyond the extreme since the touch.
- A close through the far side of the band is acceptance: the idea is cancelled, and the level becomes a location
  for the other side.
- The target is the next major level beyond the entry. With none there, no trade.
- A level that has been reached stays where it was reached, even if a later snapshot moves it (his "where the put
  wall used to be"). It can be traded up to `legTrades` times a session.
- The 4h trend the other way only warns for these trades, because he took them that way on both days. For Fib zones
  the trend still decides.
- A Fib zone that price has already reached keeps priority over a gamma level.

**Freshness:** levels and targets only come from a snapshot at most `gammaFresh` minutes old (60). His levels move
during the day ("P1 then switched to this level"), so a morning snapshot is not an afternoon location. The regime
label alone still uses a snapshot up to 4 days old.

**What is ours, not his:** the band (0.5 × ATR), the 60 minutes, the half-distance breakeven, which levels count in
which regime, and the reading of cT / pT (TanukiTrade's docs give only "walk from the wall toward the HVL"; ours stops
at the first strike whose net gamma has the other sign, which reproduces his 13 Apr screen).

**Data:** new snapshots carry TanukiTrade's walls, cT / pT and the stacked strikes. The eight recorded before
2026-11-28 only have the older walls: from those, a call wall below the flip or a put wall above it is ignored, and
there are no stacked strikes or transition zones. The chart reads the recorder's snapshots **and** the AR auto
trader's (one every 15 minutes of the NSE session, from Mongo), and re-reads them every 5 minutes.

**Evidence: none yet.** The rules are tested on built scenarios (`ar-strategy.test.mjs`, including no look-ahead).
On real data, four saved NIFTY sessions (18, 25, 26, 27 Nov) give the same trades as before at the default 60
minutes, because the recorder's snapshots that week were hours apart. With 240 minutes allowed, the one trade on
26 Nov is skipped (a put wall sat between entry and target: reward ÷ risk 1.21). There is not one real gamma-level
trade to look at until the service has recorded some sessions.

## Read the numbers honestly

- **Exploratory.** Confirmation is estimated from candles or from a footprint built from 1-minute bars (no bid/ask
  data for NQ), the trend is our codification of a
  discretionary read, and no window here is held out. A result to believe or trade needs a pre-registered BT
  number first (AGENTS.md step 1).
- **Few trades.** On ~60 days of 5-minute NQ, his defaults take 2–3 trades: most zone touches happen overnight,
  outside his 09:30–11:00 New York window. Nothing can be judged from that; the cache grows by ~21 sessions a
  month (save it from the chart's History chip or `pnpm bt:nq`).
- **60-minute candles** reach back ~2.4 years, but the window then admits only the 10:00 candle, so they are not his
  method.
- Prices are not rounded to the 0.25 tick, and fills are conservative: a stop on the entry candle counts, a target
  on it does not.

## First looks (exploratory, not BT-numbered)

**Decoder box vs his zone, 2026-11-12** (`pnpm bt:ar --vs zone=decoder`, NQ 5 m, 2026-09-03 → 11-12, NQ × 1,
0.725 pts a round trip):

| | his zone 0.705–0.886 | decoder 0.62–0.81 |
|---|---|---|
| His window 09:30–11:00 | 2 trades, −$1,865 | 2 trades, −$1,645 |
| All day (window 00:00–23:59) | 58 trades, −$7,194, median −$457, PF 0.72 | 59 trades, −$13,023, median −$479, PF 0.54 |

All day, 41 trades are the same in both, with the same result (−$11,388). The difference is entirely in the trades
only one of them takes:
- **only his zone**, 17 trades: +$4,194 (median +$366, 6 targets);
- **only the decoder**, 18 trades: −$1,635 (median −$432, 4 targets).

So on this window, touching the shallower 0.62 edge added losing trades, and cancelling at 0.81 instead of 0.886
dropped winning ones. This is one 70-day window on bar-estimated confirmation, with a 17-vs-18 trade difference:
far too small to settle anything, and the all-day window is not his method. Runs:
`ar_runs/20261112-163638_5m_decoder_vs_fib_5m/` and `ar_runs/20261112-163644_5m_decoder_vs_fib_5m_allday/`.


## Only recorded-tick footprints confirm (2026-11-30, base rule)

At the user's request, after the live BANKNIFTY short of 30 Nov (confirmed 10:05, −1R, −₹4,747) went through on a
footprint ESTIMATED from 1-minute bars: the trader had restarted with the feed-decoder fix just before, so neither
candle was covered by its tick recording and both fell back to the estimate. An estimate calls each minute's whole
volume buying or selling by where that minute closed, so its "failed push, then delta flip" was a green candle followed
by a red one, not order flow.

- `runArStrategy` now drops every footprint that is not `source: 'ticks'` before the order-flow check, for all three
  `flowRule`s and on both candles it reads (the failed push / absorption candle and the flip candle). Estimates still
  draw on the chart; they never confirm. Setups without ticks skip as "no recorded-tick footprint for the order-flow
  check". It applies everywhere the engine runs: the live trader, its replays, the chart's AR Strategy and this backtest.
- `ar-trader/main.ts --replay DAY --synthetic-ticks` (made-up ticks, a plumbing test) loses the tick mark too, so it
  books nothing; only `--ticks FILE` (a real recording) replays trades.
- **This backtest (`pnpm bt:ar`, NQ from Yahoo 1-minute bars) now books no trades**: Yahoo has no ticks. Every earlier
  result in this file and in `ar_runs/` was confirmed on estimates and is history, not evidence of order flow.
- The 36 trades on the `replay` account (4–27 Nov, replays without ticks) were all estimates too.
- 30 Nov live, re-run under the rule (`ar-trader/replay-check.ts --day 2026-11-30`): NIFTY identical (1 trade);
  BANKNIFTY drops the 10:05 short and takes a 14:20 short instead (recorded ticks, breakeven), which live had refused
  only because the 10:05 trade had used one of the level's 3 trades (`legTrades`).
- Not changed: stacked-imbalance zones (a location/annotation, off as a requirement by default) are still built from
  whatever footprint the candle has, estimate included.

## Market read: more options to try (2026-12-18)

A review of step 1 (trend, sideways, chop, low volume, against the trend). All of these are OURS or outside measures,
none is his, every default is the behaviour from before, and all are chart-only (`CHART_ONLY_KEYS`). Settings live in
the dialog under Market (environment).

| Setting | Values | What it does |
|---|---|---|
| `structTf` | 14400 (4h, default), 7200, 4500, 3600 | The candles the trend / sideways read is made on. An NSE session holds one 4h candle and one of 2h15m, so the 4h read can change only at 09:20 and 13:15; 75 minutes cuts the session into five equal candles. The checklist names the timeframe it used. |
| `counterMeasure` | `side` (default), `adr`, `rank` | `gammaCounter: 'extremes'`: today's move next to the average one-sided move, the average daily range, or its rank among the last 40 sessions (`counterRank`, 0.8). |
| `counterAnchor` | `close` (default), `open`, `extreme` | Where that move is measured from: the previous close, today's open, or the day's own high (low). |
| `sideways` | `block` (default), `edges`, `warn` | `edges`: a gamma or previous-session level is traded in a sideways market only in the outer `edgeShare` (0.25) of the span between the latest swing low and high. Fib zones still need a trend. |
| `chopRule` | `hour` (default), `index`, `day` | `index`: the Choppiness Index (Dreiss) of the chart's last 14 candles at or above `chopIndex` (61.8, a convention). |
| `ibRead` | off (default), on | Words only: the first hour's range next to the median of the last 20 sessions. Refuses nothing. |

**Why the extended move needed options.** "A normal day's move" averages the one-sided move over every session,
the ones that went the other way included, so it is about half a day's range (NQ: 202 against 398 points). On 621 NQ
sessions (60m candles, 2024-07 → 2026-11) 40% dropped at least 1× it and 77% reached 1× one way or the other; his
28 Apr 2026 drop was 3.2× (1.1× the average daily range).

**Why `minVolume: 1` matters.** On NQ 5m (2026-09-03 → 11-24, 09:30–16:00) the last 30 minutes are under 1× the usual
in 35% of candles and under 0.8× in 9.4%. Every candle the chop rule flags (2.4%) is already under the 1× floor, so
with the floor at 1 the two chop numbers change nothing.

**Replay.** Preset `stack-imb-fixed-r` on all 155 recorded NSE futures sessions (2026-11-30 → 12-18, 12 futures,
recorded ticks), each option against the preset, net after costs. Preset: **8 trades, 8 won, +₹23,823, median
+₹2,742, without the best 3 +₹9,225**. The engine with every new option at its default reproduces that exactly.

| Change to the preset | Trades | Won | Net ₹ | Median ₹ | Without best 3 ₹ | Added / removed |
|---|---|---|---|---|---|---|
| Against the trend: at extremes, 1× usual move | 9 | 9 | +24,671 | +2,472 | +10,073 | +1 (TCS short, "1.04× rally", +848) |
| … 2× or 3× usual, 0.75× or 1× daily range, from the open, from the day's high/low at 2×, rank 80% | 8 | 8 | +23,823 | +2,742 | +9,225 | none: each refuses that one trade |
| Against the trend: any level (older) | 18 | 12 | +14,566 | +1,499 | −67 | +10 (4 won, −9,257) |
| Trend read on 2h | 5 | 4 | +6,186 | +1,515 | −2,108 | +2 (1 won, −1,887), −5 (5 won, +15,750) |
| Trend read on 75m | 6 | 6 | +14,725 | +2,088 | +3,706 | +2 (2 won, +5,943), −4 (4 won, +15,042) |
| Trend read on 1h | 10 | 9 | +23,336 | +2,088 | +9,407 | +5 (4 won, +9,173), −3 (3 won, +9,661) |
| Sideways: levels at the edge (25%) | 12 | 9 | +21,451 | +2,105 | +5,733 | +4 (1 won, −2,372) |
| Sideways: levels at the edge (35%) | 13 | 10 | +22,688 | +1,738 | +6,969 | +5 (2 won, −1,135) |
| Sideways: warn only (older) | 18 | 13 | +23,687 | +1,496 | +7,968 | +10 (5 won, −136) |
| Volume floor 0.8 | 8 | 8 | +23,823 | +2,742 | +9,225 | none |
| Volume floor off | 15 | 10 | +20,182 | +1,294 | +4,904 | +7 (2 won, −3,641) |
| Volume floor off, chop on range alone | 15 | 10 | +20,182 | +1,294 | +4,904 | the same 7: the chop rule refused nothing |
| Chop: Choppiness Index 61.8 | 7 | 7 | +22,085 | +3,013 | +7,487 | −1 (a winner, +1,738) |
| First hour shown | 8 | 8 | +23,823 | +2,742 | +9,225 | none (words only) |

**What this shows, and what it does not.** Eight trades in 15 days: every row is a handful of trades, so none of it
is evidence for or against an edge, and the preset itself was tuned on these days. Read as bookkeeping:
- No option beats the preset here. The counter-trend "extremes" rule at 1× let one trade through, and "any level" shows
  what it holds back (10 trades, −₹9,257).
- A shorter trend timeframe changes which trades are taken (6 to 8 of them), not obviously for the better.
- The volume floor is the filter doing the work (7 trades, −₹3,641 held back); 0.8 and 1.0 are the same here, and the
  chop rule refused nothing even with the floor off.
- "Levels at the edge" sits between block and warn, as intended, and its four extra trades lost.

Not built: his own step-1 signs still missing (the no-trade vote, failed-breakout counting, value migration, the gamma
regime on the environment line), and comparing volume across the expiry roll.
