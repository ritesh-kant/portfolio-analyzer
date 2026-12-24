# Presets an idea may be tested on

Written 2026-12-24, at the user's request: "I want the agent to make note of these presets in which it can replay and test for the
improvements." A preset is a saved set of settings for the AR strategy. Next to the usual base, `imb_fixedR_against4h`, these
eight saved futures presets are **allowed bases for an idea**. How: "How to lock an idea on one of them", at the end.

## The rules that keep this honest

- **These trades prove nothing.** 0 to 6 per preset, 25 in all, only 22 different ones. Almost all won, because the presets were
  tuned on these same days. Never quote the baseline as a sign that a preset is good, and never start an idea from it.
- **Eight more bases are eight more chances to be fooled.** All limits count over all presets together: 3 new ideas a week, 5 waiting
  at once, locked before any test, old days only reject. There is one list (`ideas.json`), so the tool counts that way by itself.
- **One idea, one base.** Choose the base from the reason, before the lock, and write in the idea file which one and why. Rejected there
  is rejected. The same idea is not tried on one preset after another until one works, also not in other words or with a second
  setting added. This holds for R-001 (last entry time) and R-002 (stack at yesterday's levels) too.
- **If the reason holds everywhere, use the usual base.** Take one of the eight only when the idea is about its kind of level.
- **Do not look for the preset with the best numbers,** and do not combine presets because each looked good alone.

## What all eight share

R = the money lost if the stop is hit. "4-hour trend" = the direction read from 4-hour candles.

Each has only one kind of level switched on. The rest is nearly the usual base: entry at the close of the confirming 5-minute candle,
new trades 09:15 to 15:15, target 2.2R, at least 2R of room to the next level, no trade while the 4-hour trend is sideways, stop never
moved before the target, everything closed at the end of the day.

These also differ from the usual base, so comparing the two never shows the effect of the level alone:

| Setting | Usual base | The eight | Meaning |
|---|---|---|---|
| `runnerTrail` | `follow` | `candle` | how the stop follows once a trade has passed its target |
| `gammaPositiveRunner` | true | false | in positive gamma a trade ends at its target instead of running on |
| `gammaDeadShare` | 0 | 0.1 | option strikes with hardly any interest are ignored (sizes recorded only since 22 and 23 December) |
| `gammaNearLevel` | `refuse` | `skip`; `fib-his-rules` has `refuse` | a gamma level very close to the entry no longer refuses the trade |

## The eight

Settings as saved on 2026-12-24, only what makes a preset different. "Tested before" is in
`research/specs/orderflow-course-ar-model.md`: read that part first, and do not propose it again.

### fib-his-rules
- **Trades:** the deep pullback into the week's big move (70.5 to 88.6% of the way back), the trader's "premium and discount".
- **Different:** `fibZones: true`, `range: week` (others `both`), `requireOutsideValue: true` (outside the price area with 70% of the
  volume), `requireStack: false`, `minVolume: 0.7` (others 1). `fibValueFlip: true` does nothing, because `fibValueBias` is off.
- **An idea could be about:** when such a pullback has gone too far to trust the trend (`fibTrendUsed`, off here).
- **Tested before:** sideways markets, the volume floor, the range, the level as target, the near gamma level.

### value-migration
- **Trades:** the top edge of yesterday's value area (where 70% of the volume traded) while value moves up day by day, the bottom edge
  while it moves down.
- **Different:** `valueMigration: true`, no stack demanded.
- **An idea could be about:** reading the morning's direction again during the day (`valueMigrationFlip`, off here).
- **Tested before:** the level itself; the second reading, but only for other kinds of level.

### stacked-value-area
- **Trades:** a price area where the top edges of three sessions' value areas lie close together; long above it.
- **Different:** `valueStack: true`, `valueStackShort: true` (also the mirror, a short; the trader never shows one).
- **An idea could be about:** hardly anything yet. With 0 trades only an idea that adds trades can show an effect.
- **Tested before:** number of sessions, how close together, a wider area, shorts (on stocks, with estimated order flow).

### weekly-value-area
- **Trades:** the edges and the busiest price of this week's value area, from the finished days of the week.
- **Different:** `weeklyLevels: developing`, `weeklyRequireOutside: true` (outside the 30-day value area), `weeklyRequireStack: true`.
- **An idea could be about:** trading only the top edge, the only one the trader trades in the videos. **Needs code.**
- **Tested before:** this week or last week, inside the pullback zone or not, both filters together.

### broken-equal-highs
- **Trades:** several highs at about the same price that were broken; long when price comes back to them from above.
- **Different:** `equalHighs: true`, `eqhTrade: strategy` (our normal entry, not his), `gammaCounter: block` (never against the
  4-hour trend).
- **An idea could be about:** the target. He aims at the high made since the break, we at 2.2R (`targetR: 0` aims at the level).
- **Tested before:** his own entry (`eqhTrade: k41n`), 0 trades.

### 30-day-composite
- **Trades:** the top and bottom edge of the value area of the last 30 days.
- **Different:** `compositeLevels: true`, `compositeInsideFib: false`, `compositePoc: false`.
- **An idea could be about:** using these edges as he does, to protect an open trade near one, not to enter. **Needs code.** He never
  shows an entry there.
- **Tested before:** the busiest price as a level too, inside the pullback zone or not.

### gamma
- **Trades:** the day's two chosen option strikes with large positions behind them.
- **Different:** `gammaLocations: true`, `gammaTrendUsed: block` (no trade with the 4-hour trend once 88.6% of its last move is gone).
- **An idea could be about:** which strikes count, or how a trade there is left. The usual base trades these levels too, so an idea
  tried there counts as tried here.
- **Tested before:** always including the price where gamma changes sign, the runner in positive gamma, the near level.

### previous-session-levels
- **Trades:** yesterday's high, low, value area edges, busiest price and thin spots.
- **Different:** `sessionLevels: on`, `sessionVwapSide: block` (no long below today's volume-weighted average price, no short above
  it), `sessionRequireStack: true`, `sessionLvn: true`.
- **An idea could be about:** the middle of yesterday's value area against its edges (F-014 in `research/video-reviews/findings.md`).
  The usual base trades these levels too, so an idea tried there counts as tried here.
- **Tested before:** the stack demand (R-002, rejected on the usual base).

## Baseline

192 recorded sessions (one future on one day), 30 November to 23 December 2026, 18 trading days, 1 session skipped, nothing from the
cache, code `cb87b8d1`, rupees after charges and slippage. Replayed by the main session through the AR Strategy page's own server; the
totals equal those the user sees on that page.

| Preset | Trades | Won | Net ₹ | Without its best trade ₹ | Trades in 120 days at this pace |
|---|---|---|---|---|---|
| fib-his-rules | 2 | 2 | +11,830 | +4,988 | 13 |
| value-migration | 2 | 2 | +4,157 | +1,462 | 13 |
| stacked-value-area | 0 | – | – | – | 0 |
| weekly-value-area | 1 | 1 | +3,535 | 0 | 7 |
| broken-equal-highs | 3 | 3 | +7,434 | +3,721 | 20 |
| 30-day-composite | 6 | 3 | +2,788 | −2,292 | 40 |
| gamma | 6 | 6 | +13,981 | +9,875 | 40 |
| previous-session-levels | 5 | 5 | +11,639 | +6,729 | 33 |

The same trade in two presets: ICICIBANK long of 11 December (30-day-composite and previous-session-levels); BANKNIFTY long of
30 November and INFY long of 9 December (previous-session-levels and broken-equal-highs).

**Most of these can hardly ever be decided.** New days decide only with 30 changed trades within 120 trading days. An idea that only
leaves trades out would have to refuse 30: impossible on five of the eight, and most of the trades on the other three. An idea that
changes the exit counts each trade twice in `research.mjs` (old one removed, new one added), so 30 changes can be only 15 trades.
Work this out before the lock, and say so in the idea.

## How to lock an idea on one of them

`node research/ar-research/tools/research.mjs lock R-… --set key=value [--near …] --base <preset>` (since 2026-12-24)

- Without `--base` the idea is tested on the usual base, `imb_fixedR_against4h`. Only the eight names above are accepted besides it.
- The idea's text has to name the base, and say why this one, or the lock is refused.
- The preset is read as it is **saved** at that moment (database read only) and frozen with the idea (`results/R-…-base.json`). Changing the
  preset later changes nothing for the idea. The usual base file is not touched.
- `lock` and `status` print the base.
- Checked on 2026-12-24: all eight, read this way and replayed with nothing changed, give the trades and money of the table above.

**What the tool refuses, whatever the base:** a second number for a setting tried before (`windowEnd`), and exactly the same settings again
(`sessionRequireStack=false`). That is wanted, not a gap. It does not notice the same idea with a second setting added, or in another
setting: there "one idea, one base" is up to the agent.

**A weaker check on these bases:** the screen also tries the idea on the engine's standard settings, where only the pullback zone and gamma
levels inside it are on. A setting that belongs to another kind of level changes nothing there, so that check cannot reject it.
