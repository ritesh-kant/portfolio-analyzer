# F-025 to F-028: plan, fixed before any replay (2026-12-24)

The user asked to build and test these four findings on the eight saved presets of `research/ar-research/presets.md`. The usual base
`imb_fixedR_against4h` (live version) is run too. The nine preset files beside this plan are frozen copies, read on 2026-12-24.

All four change one function, `rangeRead` (`flowRule: 'range'`, the rule in all nine presets), so they are built in one copy:
`.claude/worktrees/ar-video-F025-F028`. Four separate switches, all off by default. Nothing else changes: not the stop, the
target, the entry, `confirmWithin`, or any other flow rule. Long side below; shorts mirror. T = first touch, L = lowest low.

| Finding | Setting | Exactly what it asks | What is ours, not his |
|---|---|---|---|
| F-025 | `rangeLeaves` | The confirming candle closes in the trade's direction (close above open) **and** above the zone's near edge (`nearEdge(leg)`, the edge price reaches first): price has left the level | That "leaves the level" means the whole band and is read at a 5-minute close. He gives no distance |
| F-025, second reading | `rangePast` (exists, no code) | The confirming candle closes above the high of the candle that made the low | The measure |
| F-026 | `rangeEffort` | Over the candles of the push: average volume per candle at least `absorbVol` (1.5) times the usual volume **before the push** (`usualVolume` at its first candle), and net selling at least `flipShare` (0.1) of the volume it is measured on | Both numbers, taken from settings all nine presets already hold, not chosen for this test |
| F-027 | `rangeWick` | The push is the net selling in the footprint rows of the lower wicks (row middle below the candle's body) of the push's candles, instead of the candles' totals. The turn is still read from candle totals | "Extreme" = everything below the body; adding up the wicks of all candles of the push |
| F-028 | `rangeLastPush` | The push starts at the latest candle that came back to the zone after at least one candle that stayed wholly outside it (low above the near edge). Extreme, selling and turn are counted from there; what came before is forgotten | That one candle wholly outside is a "drop back". He gives no depth or length |

Combinations: `rangeEffort` with `rangeWick` measures the one-sided share on the same wick rows (net selling ÷ volume of those rows).
`rangeLastPush` moves the start for all the others.

## His example that must work, as a test

FLOW-18, MNQ 5 minutes, 27 October 2026: candles 22:00 (rows below the body −231, all rows −48), 22:05 (−61, −27), 22:10 (+672).

## The runs, all of them

Six per preset, 54 in all, each against the same code with the switches off, on every recorded session:
`rangeLeaves` · `rangePast` · `rangeEffort` · `rangeWick` · `rangeLastPush` · all four new ones together.
Every run is reported. No other value is tried after seeing a result.

## What this can and cannot show

The eight presets have about 25 trades between them, nearly all winners, and were tuned on these same days. Any rule that refuses trades
must therefore look worse on them. The tool needs 30 changed trades for a verdict. With 54 comparisons, a few will look good by chance.
