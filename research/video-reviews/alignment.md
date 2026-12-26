# Does our strategy trade the way the videos teach?

This compares every rule of `playbook.md` (state 2026-12-24) with what our AR strategy really does. "Our strategy" means the code's
defaults for NSE with the base preset `imb_fixedR_against4h` on top (`apps/signal-engine/data/ticks/ar-sessions/base-preset.json`,
put together by `resolveCfg`, `apps/web/ar-trader/core.ts:137`). It is judged by the code, not by comments or names of settings.
Differences worth a decision are in `findings.md`, with an F-number.

## In short

All 224 rules compared on 2026-12-24. Nothing was changed and no new replay was run.

| Result | Rules | What it says |
|---|---|---|
| matches | 31 | We do the same |
| differs | 60 | We do it another way |
| missing | 12 | He does it, we do not |
| built, off | 21 | The switch exists and is off in the live preset |
| unclear | 45 | He says too little to program it, often one example |
| conflicts | 2 | He gives two answers himself (FLOW-13, STOP-4) |
| not testable here | 53 | Needs New York, Asia or London, the order book, or is about a person or prop firms |

Of the 126 rules that could be decided (the first four lines and the two conflicts), 31 match. **The skeleton is his, much of the detail is not.**

**The same:** market first, then the level, then order flow. No trade on a mere touch, none without the other side taking over, gamma never as a trigger. The stop sits behind the failed push and is never moved farther away. Never adding to a loser.

**The differences that matter most, along one trade:**

1. **The confirmation is softer than his** (F-025, F-026, F-027, F-028). He wants a hard push that gets nowhere, and then price that moves his way. We accept any net selling and do not ask whether price has moved.
2. **Our order flow is partly guessed** (F-030). For about three quarters of the volume the feed does not show who bought and who sold; we take it from the direction of price. That limits every rule about order flow, his too.
3. **The moment of entry** (F-029, F-033, F-034). He acts inside the candle or on the pullback of the next one and lets a missed trade go. We buy at the close, however far price has run.
4. **The way out** (F-024, F-038, F-039). He aims at a level of his plan, typically secures the trade at break-even and trails when something happens. We do nothing until 2.2 times the risk.
5. **Which places** (F-003, F-011, F-014, F-019). He plans one or two levels before the open. We trade every level we know, the middle of yesterday's value as well, and almost never the price where gamma changes sign.
6. **When it is over** (F-001, F-045, F-046). He stops after about 90 minutes, after two losses, at his loss limit, or once the plan is used up. On paper we have only the clock, at the end of the day.
7. **One kind of trade in every market** (F-002, F-008, F-042). He picks it by the kind of day. The continuation entry we built is not his: a candle that breaks through a level can never be its signal.

**Demanded by us, not by him:** a stack at the entry price at yesterday's levels (F-015, never tested on its own), 2R of room (F-041), and refusing a trade because the next gamma level is near (F-020).

**Before believing any test result quoted here:**

- The live preset has 12 to 17 trades in about 180 to 190 recorded sessions, almost all winners, and it was chosen on those same sessions. That is no proof that it works.
- The records give different baselines for it: 12 trades, +₹29,231 and 16 trades, +₹33,026, both on 179 sessions, and 17 trades, +₹25,720 on 191. Why is not explained. Before a change is measured, the baseline has to be run again on the same day with the same code.
- Several of his versions gave fewer trades or less money in past replays (F-008, F-012, F-019, F-021, F-025, F-029). With so few trades that is a hint, no verdict. On most points his version was never tested on this preset.
- His numbers are for the Nasdaq future. NSE futures need their own.

## What each status means

- **matches**: the same rule.
- **differs**: we do it another way.
- **missing**: he does it, we do not.
- **built, off**: it exists as a setting, but the base preset does not switch it on.
- **unclear**: he does not say enough to build it. The row says what is missing.
- **conflicts**: the playbook itself says "not settled": two answers in the same video or on the same date.
- **not testable here**: it needs a market, session or data we do not have, or it is not a rule for trades at all.

His numbers in contracts and points are for MNQ and NQ. Ours are never called wrong only because they are other numbers; NSE futures need their own.

## Settings in force, for all tables

Read by hand from `resolveCfg`, the NSE defaults and the preset file, not printed by a run.

- **The preset has no `locVersion`,** so it also takes the old location values (`LEGACY_LOCATIONS`, `ar-strategy.ts:1288`): levels do not have to lie
  inside a premium or discount zone, and the runner (keeping a trade past its target) also works in positive gamma.
- **Where it trades:** gamma levels and the previous session's levels, side by side (`parallelZones`). Premium and discount zones are off (`fibZones: false`, `ar-strategy.ts:3525`).
- **The target in force is always 2.2R** (2.2 times the risk): `targetR: 2.2` with `targetCap: false` (`ar-strategy.ts:3813`, `4528`). The level target, also the nearer one
  in positive gamma, only decides whether the trade passes the minimum of 2R (`ar-strategy.ts:3805`).
- **No break-even and no trailing** before the target (`breakeven: 0`, `trail: 'off'`), so `gammaBreakeven` does nothing.
- **"Closed at 15:22" means the close of the 5-minute candle that contains 15:22,** so the price of 15:25, because `flatExact` is off in the preset and in the defaults (`ar-strategy.ts:1117`, `:2799`, `:2837`).
- **The trader and the chart can differ.** The trader always confirms on recorded ticks and never runs the continuation entry (`core.ts:146`). It keeps the preset's footprint rule
  `range` only because the preset is live; without a live preset it uses `tree`. A chart on its own defaults trades premium and discount zones, has no volume floor (`minVolume: 0`),
  refuses every trade against the 4-hour trend (`gammaCounter: 'block'`) and is flat at 15:15 instead of 15:22.

File names without a folder are in `apps/web/lib/tv/`.

## Markets and session (MARKET)

Checked 2026-12-24.

| Rule | Status | Our code and setting | What the base preset does | The difference in one sentence |
|---|---|---|---|---|
| MARKET-1 Nasdaq futures | not testable here | `ar-trader/symbols.ts` `LIVE_SYMBOLS`; a local NQ paper trader exists in `ar-trader/nq.ts` | Trades 12 NSE futures: NIFTY, BANKNIFTY and ten stocks | He trades NQ or MNQ; our NQ version is local only, 10 minutes late, and has to guess who was the buyer or the seller, because Yahoo gives no bid and ask. |
| MARKET-2 Times of trades | differs | `ar.ts:77-85` (NSE session), window check `ar-strategy.ts:3626`; `windowStart`, `windowEnd`, `flatAt` | Entries 09:15 to 15:15, closed with the candle that contains 15:22, at its 15:25 price | He typically trades only the first 1 hour 30 minutes after the open and has a hard stop; we take entries all day. The window is a setting, so 09:15 to 10:45 can be set, but it was never replayed on this preset (F-001). That the NSE open behaves like New York's is an assumption. |
| MARKET-3 Gold now and then | not testable here | none in the trader; replays can read an MCX recording (`recorded-futures.server.ts:25`) | Does not trade gold | He gives a setup for one week and single examples for stop and target; we have three MCX recordings from two days, too few to test. The fade of a range is ENTRY-18, see also ENV-10. |
| MARKET-4 Silver in early 2026 | not testable here | none | Does not trade silver | One month of his own practice, with no entry reason, size, stop or target given. |
| MARKET-5 Gold in Asia when NQ does not work | not testable here | none; the market list is fixed | The same 12 futures every day | It needs an Asian session and gold, and his three signs for switching have no number. |

### Ours, not his (MARKET)

- **Twelve markets at once,** ten of them stock futures. He watches one, sometimes two. How many trades a day this gives belongs to SKIP-7 and RISK-30.
- **Closed at the end of the day whatever happens** (`flatAt: 922`, `ar-strategy.ts:2799`), at the 15:25 price of the candle that contains 15:22. He does not say whether an open trade is closed at his cut-off (RISK-15). No row in `findings.md`, because NSE positions
  must be closed for the day anyway.

## Environment and bias (ENV)

Checked 2026-12-24.

| Rule | Status | Our code and setting | What the base preset does | The difference in one sentence |
|---|---|---|---|---|
| ENV-1 Same order of work | matches | `STEPS` `ar-strategy.ts:1359`, `decide` `:6175`, called at `:3655` | Environment, location, path, then the footprint; a confirmed footprint is still refused when an earlier step fails | The order and "a confirmation never overrides the context" are the same; what each step contains is judged in the rows below. Like him, we let the 4-hour structure rank above gamma. |
| ENV-2 Know the environment first, it can reverse the trade | differs | 4-hour read `ar.ts:1037`, gamma regime only at `ar-strategy.ts:3752` and `:4497` | The same trade, a failed push at a level, in positive and in negative gamma; the regime only changes which level is used for the 2R check | For him the same break of a high is potentially a fade in positive gamma and potentially a runner in negative gamma; for us the regime never changes the side or the kind of trade (F-002). We also read the market anew at every candle, he settles it before the open. The "draw" (an old high or low not taken yet) is not read; he gives two examples and no rule. |
| ENV-3 Plan the click, compare afterwards | not testable here | none in the strategy | – | An exercise for a person, not a rule for trades. |
| ENV-4 Written plan, a path for each side | differs | `gammaPlan: 2` `ar-strategy.ts:3064-3070`; previous-session levels `:3151-3180`, `:5043` | Two gamma levels a day, picked from the first reading **after** the open; beside them the previous day's high, low, value area edges, its busiest price and every thin spot of its profile, all live all day | Both sides do exist in ours (above a level a long, below it a short), but on his planned days one level or zone decides and off the plan he is done, while we trade any level that is reached (F-003). How he picks among several levels stays open, so that part is unclear. |
| ENV-5 A bias needs an invalidation | differs | level: `ar-strategy.ts:4680-4681`; trend: `ar.ts:1068-1077` | One 5-minute close beyond the level's band (0.5 × ATR, the average candle size) ends the idea; one 4-hour close 0.25 × ATR past the last swing turns the trend | An invalidation exists, but for him a break counts only after the other side has tried to get the level back **and failed**; a close alone is not enough (F-004). His other line, a close past 0.886, is the same in our code but not in use, because premium and discount zones are off. How far and how long the attempt may go he never says. |
| ENV-6 Where value is moving | built, off | `gammaValueBias`, `sessionValueBias`, `fibValueBias` (all `'off'`), read by `valueMigrationAt` `ar-strategy.ts:5290` | Not read at all | He compares the value areas (where 70% of the volume traded) of sessions, weeks and about 30 days every morning. Tested only on the old default settings, 155 sessions: refusing trades against value gave 18 instead of 22 trades, −₹8,338 instead of −₹12,730; four trades, not adopted (spec, "Value migration as a bias, per location"). Our version asks the sessions first and the week only when they overlap; he looks at this week first "a lot of the time". For him the bias is only "potentially", so labelling is closer than refusing. |
| ENV-7 Higher-timeframe structure | differs | `structureReads` `ar.ts:1037`; `ar-strategy.ts:2342`, `:2348`, `:3578-3583`, `gammaEnvCheck` `:4828` | The 4-hour swings alone decide; for a level trade the 1-hour is not used and the 15-minute is never read; 4 hours sideways means no trade | Higher highs and higher lows is his rule too, and the 4-hour also leads for him. But when his 4-hour had no direction, the 1-hour gave it (one example, F-005), and a failed break of the larger range gives him a lean back into it (F-006); we have neither. Trades against the trend are allowed by our own test (F-010). How large a swing must be he does not say; ours is 2 × ATR. |
| ENV-8 Mark the areas before the week | missing | nearest: `weekRanges` `ar.ts:761` (7-day high and low, only for the premium and discount zones, which are off) and `weeklyLevels: 'off'` `ar-strategy.ts:5359` (last or running week's value area, not its highs and lows) | Levels come from one session back only, plus gamma | He marks the nearest highs and lows of the daily, weekly and 4-hour chart every week; we have no level older than the previous session (F-007). The "decision point" between them is one example out of four weeks, and how he measured it is not said. |
| ENV-9 After a very large move, first a pause | unclear | none; the nearest is `counterMove: 1` (`ar-strategy.ts:4929`), which **allows** a trade against the trend after a large day | Nothing special after a large day or night | He gives no size for "very large", no length for the pause, and does not say what he trades in it on gold; for NQ it is only the remark that a very large night is often followed by a choppy open. |
| ENV-10 Three environments | differs | trend and sideways `ar.ts:1068-1097`; sideways refused `ar-strategy.ts:4842-4845` (`sideways: 'block'`); choppy `:4771` (`chopRule: 'hour'`); volume `:5978` (`minVolume: 1`) | Trades only while the 4-hour trends; no trade when sideways, choppy or in low volume | Expansion and chop are treated as he does (trade with it, stay out). In a balanced rotation he may fade the extremes, we refuse everything (F-008); the setting `sideways: 'edges'` exists and is off. He gives no number for any state. Our volume test is another kind of test than his (F-009). The board of March, "sit out or reduce size" in chop, is replaced; we sit out, which is his newest version. |
| ENV-11 Which trade fits which environment | differs | one kind of entry: `flowRule: 'range'` `ar-strategy.ts:4005`; `continuation: 'off'`, forced off in `core.ts:146` | The same entry in every environment we trade in: a push against the 4-hour trend that fails at a level | He rates continuation strongest in an expansion and reversals strongest at the edges of a rotation; we have no continuation entry there and no trade in a rotation (F-002, F-008). Nothing in compression is the same. The continuation entries were built and tested: on 35 sessions they added no trade at all (spec, "Stacked-imbalance continuation" and "Big-trade continuation"). |

### Ours, not his (ENV)

- **Volume against the usual:** no trade when the last 30 minutes traded less than the median of the same clock time on up to 20 earlier days (`minVolume: 1`, `ar.ts:1308`). F-009.
  In the first days of each contract month there are fewer than 5 days to compare with; then it only warns and the trade is taken (`ar-strategy.ts:5980`).
- **Against the 4-hour trend only at the HVL** (the price where gamma changes sign), or once the day has moved at least as far as an average one-sided day; never at the previous day's busiest price
  (`gammaCounter: 'extremes'`, `counterMove: 1`, `ar-strategy.ts:4929-4953`). F-010.
- **Choppy** = the last hour's range below 0.6 × and its volume below 0.8 × the usual (`compress`, `chopVolume`). The idea is his, the numbers are ours. No row for the numbers (how he sees chop instead: F-043): in the
  replay of 2026-12-18 it refused no trade, even without the volume floor. It can still refuse one: while there are too few earlier days to compare volume, a tight hour alone is enough.
- **How the 4-hour trend is measured:** swings of 2 × ATR, a break needs 0.25 × ATR, swings within 0.25 × ATR count as equal, and a break holds until a new swing (`swingMult`, `equalSwings`, `breakHolds`).
  This decides many trades, but there is no row, because he names nothing to put in its place.
- **"4 hours" on NSE** is one full candle and one of 2 hours 15 minutes a day, so the trend can change only at 09:20 and 13:15. On NQ the day has about six. Shorter candles were tested (`structTf`):
  no clear gain on 5 to 10 trades (`research/backtests/README-ar-backtest.md`, "Market read: more options to try").

## Levels and location (LEVEL)

Checked 2026-12-24.

Words used here: the **value area** is the price zone that held 70% of a session's volume; its **edges** are its high and low; the **POC** (point of control) is the single price with the most volume;
a **node** is a spot in that profile with clearly less (thin) or more (thick) volume than around it; a **stack** is three or more price rows in a row inside one candle where one side traded at least 3 times the other.

| Rule | Status | Our code and setting | What the base preset does | The difference in one sentence |
|---|---|---|---|---|
| LEVEL-1 The level comes first | matches | the footprint is read only once price has touched a level: `ar-strategy.ts:3615-3622`, touch in `stepLeg` `:4655` | Watches its levels and reads order flow only from the touch on; never a resting order at the level (`entry: 'close'`) | Same rule. He gives no distance for "at the level"; ours is half the average candle size (0.5 × ATR) on each side. He marks the level before the open, our gamma levels are picked after it (F-003). |
| LEVEL-2 Which levels he looks at | differs | `sessionLevels`, `gammaLocations` on; `fibZones`, `weeklyLevels`, `compositeLevels`, `…ValueBias` off; one run per kind `ar-strategy.ts:2131-2134` | Gamma levels, and the previous session's high, low, value area edges, POC and thin spots | Of his list we trade gamma and the previous regular session. Premium and discount (F-011) and the week's and 30-day value edges (F-012) are built but off; how value moves is not read (ENV-6). Asia, London and overnight levels do not exist on NSE. A chart on its own defaults is the other way round: premium and discount on, previous session off, a gamma level only inside such a zone. |
| LEVEL-3 The trade is where the layers stack | matches | `decide` `ar-strategy.ts:6175`; `allowWarnings: true` | Any step that fails or is still waiting means no trade; the footprint comes last | One "no" is a pass, as for him. Three limits: on NSE the path step never says no, it only reports "not checked" (`:6161`, see PATH); he prefers places where several levels agree, we do not count that; and a gamma level closer than 2R ahead refuses a trade the footprint confirmed (`:3754`, `:3805`), while he lets order flow win over gamma. How near is too near he leaves open (GAMMA-2). |
| LEVEL-4 A level is an area | matches | `gammaBand: 0.5`, `ar-strategy.ts:3058`, `:3151`; `wallZoneEdge` `gamma-history.ts:256` | A band of 0.5 × ATR on each side; at the call or put wall it reaches to the next strike when that one carries at least 2 gamma labels; a close past the far edge ends the idea | Same idea, also for two gamma strikes side by side, where the far edge counts for him too. How wide a band is he never says, so our number needs its own calibration. We merge only at a wall; he merged two other neighbouring strikes once. |
| LEVEL-5 A key level is where two value edges nearly meet | built, off | `valueStack: false`, `stackedCeiling` `ar-strategy.ts:5696`, `valueStackAt` `:5712` | Each edge is its own level; two edges close together count no more than one | The September example (the value area highs of three sessions at one price) is built; the other one (yesterday's high edge with the 30-day low edge) is not. Test on the old default settings, 155 sessions: the same 48 trades with and without it, price reached such a zone in 3 sessions (spec, "Stacked value-area highs as a location"). He does not require such a meeting. |
| LEVEL-6 Accepted or rejected, both paths planned | differs | cancel `ar-strategy.ts:4680`; both sides of each level `:3118-3132`, `:3158-3171` | One 5-minute close beyond the band ends the idea; from then on the same level is watched from the other side | Both paths exist: after a close below a level we look for a short when price comes back up and buyers fail, which is his break and failed attempt to get it back. But the first idea is dropped after one close, and for him a close is usually not enough (F-004). He gives no number of closes, minutes or points. |
| LEVEL-7 Premium and discount of the last impulse | built, off | `fibZones: false` `ar-strategy.ts:3525`; `rangeValueAt` `:1832`, `makeLeg` `:1931`, `weekRanges` `ar.ts:761` | Not traded, and not used as a frame for the other levels either | His deep zone of the last big swing (0.705 to 0.886 of it, outside the value area) is one of his three kinds of location; we do not use it (F-011, with the tests). Two warnings: switching on only `fibZones` in this preset gives our older version (an overlap with the value area only warns, and small intraday swings count too). And which swing he takes he picks by eye; ours is the high and low of 7 days, which fitted one of five dated charts of his. His turn towards 1.1 after a close past 0.886 is not built; he gives no entry for it. |
| LEVEL-8 Large resting orders are information | not testable here | the recorder keeps only the best bid and the best ask (`RawTick`, `bigtrades.ts:12`) | Not read | He watches how large orders build and get filled in the order book; we have no recording of the book. It is information for him, never a trigger. |
| LEVEL-9 A stack or big trade can matter again | built, off | `continuation: 'off'`, forced off in `core.ts:146`; `contRead` `ar-strategy.ts:4285` | Not used as a place to trade; a stack is only demanded as an extra at the previous session's levels (F-015) | The first pullback into a stack or a big trade is built, a return much later is not. Test, 35 sessions: no trade was added (spec, "Stacked-imbalance continuation", "Big-trade continuation"). He says it works only "in certain cases" and does not name them. |
| LEVEL-10 A fair value gap needs thin volume | built, off | `fvg: 'off'`, `fvgGapAt` `ar-strategy.ts:5854`, `thinFvg` `:5878` | Not used | A gap between the first and third of three candles is a level for him only where the middle candle traded very little. Test on this preset, 155 sessions: every thin gap gave 5 more trades, −₹8,290; only the first gap of the day gave none (spec, "Thin fair value gaps as a location"). He gives no number for thin (ours is 10% of the busiest row), no stop and no target. |
| LEVEL-11 Volatility zones around the Asia range | not testable here | `avrUnits` `ar.ts:157`, `pathCheck` `ar-strategy.ts:6154`; NSE has `hasAsia: false` (`ar.ts:84`) | Not used | It needs an Asian session. For NQ a copy measured from his screen exists and only warns, except past the outermost zone, where it refuses. |
| LEVEL-12 With a long plan, levels overhead are checkpoints | matches | `gammaEnvCheck` `ar-strategy.ts:4828`, `counterCheck` `:4929` | While the 4-hour trend is up, a level above price is not sold; after a close above it, it is watched for a long | Same rule, with the 4-hour trend standing in for his written plan. Our exceptions, shorts at the HVL and after a large day, are F-010; "not necessarily" a short leaves room for one. |
| LEVEL-13 Three volume profiles, one job each | differs | previous session `ar-strategy.ts:5043`, 70% `volume-profile.ts:30`; swing profile `:1832` (off); today's profile only in `devPocAt` `:2682` (off) | One profile: the finished previous session, as levels; the candle's footprint confirms | The 70% and the footprint for the entry are the same. Today's session profile, which he watches while it builds, is not read (F-013), and the profile over the last swing is off with premium and discount (F-011). |
| LEVEL-14 Inside value is balance, outside may be imbalance; the POC is no magnet | differs | `ar-strategy.ts:5043`, `:5090`; `sessionRequireOutside: false` | Yesterday's edges, POC and thin spots all count the same; today's value area is not read | No trade on a touch alone is the same. But he reads whether price is inside or accepted outside today's value area (F-013), and he usually looks at the edges first and wants a really clear reason in the middle, while for us the middle is as good as an edge with the trend (F-014). |
| LEVEL-15 Low- and high-volume nodes | matches | `sessionLvn: true`, `lvnLevels` `ar-strategy.ts:4996` | Every thin spot of yesterday's profile is a place to watch, with the same confirmation as any level, and never a target | A thin spot is only a candidate, as for him; he used one of a daily profile for one real short. How thin it must be he never says; ours (at most 60% of the lower peak beside it) is our number. He plans around the edges of the spot, we use its middle row and a band. Thick spots are not used. |
| LEVEL-16 Optional "decoder" zone | built, off | `zone: 'fib'`; stand-in `DECODER_LEVELS` `ar.ts:517` | Not used | It is optional for him too, and his tool is paid and its formula unknown; ours is fitted to his screen. Test on NQ with estimated footprints, all day: 59 trades, −$13,023, against 58 trades, −$7,194 with the plain zone (README-ar-backtest, "First looks"). |
| LEVEL-17 Multiples of a range outside it | not testable here | none | Not used | He measures it from the Asia range, which NSE does not have; said in one video of June 2025, without a rule for which of the four lines to take. |
| LEVEL-18 A large weekend gap is a target | missing | none | Not read | He expects a large gap between Friday and Sunday to fill in steps from Wednesday to Friday and uses it as a target; we have no gap level at all (F-016). NSE has a gap every morning, so the weekend one may mean less here. |
| LEVEL-19 A sweep of stops proves nothing | matches | `stepLeg` `ar-strategy.ts:4655-4684` | Running past the previous day's high or low does nothing by itself; a wick beyond keeps the idea alive, a close beyond the band ends it | Same view: only what price does next counts. That one close is enough to count as holding beyond is the difference of F-004. |
| LEVEL-20 Two levels under price that show whether value turns | not testable here | none; `…ValueFlip` (off, `ar-strategy.ts:2682`) is the nearest | Not read | The first of the two levels is the low edge of the overnight session, which NSE does not have. It is a map for him, not an entry. |

### Ours, not his (LEVEL)

- **A stack at the entry price for every trade at a previous-session level** (`sessionRequireStack: true`, `ar-strategy.ts:2477`, `:3816`). F-015. At gamma levels it is not asked for (`gammaRequireStack: false`).
- **The middle of yesterday's value counts like its edges** (POC and thin spots, `ar-strategy.ts:5043`). F-014.
- **Up to three trades at the same level, side and day** (`legTrades: 3`, `ar-strategy.ts:3164`, `:3858`); a touch that is not confirmed does not count. He says only of a stack that he typically uses it once. No row:
  how many trades a day he takes belongs to SKIP-7 and RISK-30.
- **A touch stays good for 10 candles, 50 minutes, however far price has moved from the level by then** (`confirmWithin: 10`, `ar-strategy.ts:3627`). Left to ENTRY and SKIP-1 (no chasing).
- **How the profile is made:** 30 price rows from 5-minute candles, each candle's volume spread evenly over its range (`valueRows: 30`, `sessionProfile: 'candles'`). He never mentions a row size. No row; an edge can lie some points
  away from one made of 1-minute candles or ticks.
- **When several levels are touched, the nearest to price is used** (`ar-strategy.ts:3533`). He gives no ranking.
- **A session shorter than 3 hours gives no levels** (`ar-strategy.ts:2531-2541`). It only skips special sessions such as Muhurat.

## Path to target (PATH)

Checked 2026-12-24.

His path step asks what the Asian and the London session have already done before New York opens. NSE has neither, so on NSE our path step (`pathCheck`, `ar-strategy.ts:6154`) always answers "not checked", and with
`allowWarnings: true` the trade goes on. It refuses only when there is no level ahead to aim at. The room to that level is checked later (at least 2R, `ar-strategy.ts:3805`); that belongs to TARGET-3.

| Rule | Status | Our code and setting | What the base preset does | The difference in one sentence |
|---|---|---|---|---|
| PATH-1 What Asia, London and New York tend to do | not testable here | session boxes `ar.ts:39-40`, for NQ only; NSE `hasAsia: false` `ar.ts:84` | Not asked | NSE trades one session a day. His questions (has London taken a side of Asia, is the move already done, is an objective left) are not asked in our NQ version either. |
| PATH-2 Example: the path he likes for a long | not testable here | none | Not read | It needs Asia, London and the New York open; it is an example, not a required picture. |
| PATH-3 Price often comes back to the Asia range | not testable here | none; also on NQ the Asia range is no target | Not read | There is no Asia range on NSE. |
| PATH-4 Small Asia, small London, then a large New York move | not testable here | none | Not read | It compares the size of two overnight sessions that NSE does not have; he gives no number for small or large. A large move before the open is SKIP-9. |
| PATH-5 Example: after a strong London move, first a pullback | not testable here | none | Not read | One day, one plan that worked only partly, and it needs a London session. |
| PATH-6 Favour the direction with the least in its way | missing | nearest: the next level ahead, `ar-strategy.ts:3703-3758`, `:5090` | After the confirmation it looks only at the trade's own way: the next level must be at least 2R off | He counts before the open what stands in the way of **both** sides and prefers the freer one; we never compare the two (F-017). One day's reasoning, not worded as a rule. |

### Ours, not his (PATH)

- **Nothing that is not already named above.** The 2R of room to the next level is ours in its size (he tries for more than 1R in most cases); it is left to TARGET-3.

## Gamma (GAMMA)

Checked 2026-12-24.

Words used here: **gamma** estimates how much the firms that sold options ("dealers") must buy or sell to stay covered when price moves. In **positive** gamma their orders slow price, in **negative** gamma they push it further.
The **HVL** is the price where the sign changes; the **call wall** (C1) and the **put wall** (P1) are the option strikes with the most positive and the most negative gamma; C2, P2 and so on are the next ones by size.
A **label** marks a strike that leads in one measure (most open interest, most volume and so on).

**What our gamma is made of, against his:**

| | He | We |
|---|---|---|
| Options | QQQ, converted to NQ prices | Each future's own index or stock options, multiplied by future ÷ spot (`gex-nse.ts:150`) |
| Expiry | Today's, on nearly every screen | The nearest one (`gammaScope: 'nearest'`, `gex-nse.ts:135`). NIFTY has one every week, so it is today's only once a week. The recorded BANKNIFTY and RELIANCE sessions of 7 December used 29 December, 22 days away (F-022) |
| Who holds what | The platform's choice; he does not explain it | Dealers are assumed to have bought all calls and sold all puts (`dealer_long_calls`, `gex.ts:247`). We found no check of this for NSE |
| How fresh | The page refreshes about every minute | A reading every 15 minutes from 09:05 on (`ar-trader/trader.ts:355`). Levels need one that is at most 60 minutes old (`gammaFresh`, `ar-strategy.ts:2405`) |

| Rule | Status | Our code and setting | What the base preset does | The difference in one sentence |
|---|---|---|---|---|
| GAMMA-1 Context, never the trigger | matches | `ar-strategy.ts:3055-3148` (levels), footprint only after the touch `:3615`; `gamma: 'levels'` fixed in `core.ts:138` | A gamma level is a place like any other; without a failed push and a turn on the footprint there is no trade | Same rule, and he too allows gamma to give the place. One thing works against "order flow wins": at a gamma level a confirmed trade is refused when the next gamma level is closer than 2R (F-020). Structure ranks above gamma in ours as well. |
| GAMMA-2 Positive gamma: distrust breakouts, take profit sooner | differs | `gammaPositiveTarget: 'first'` `ar-strategy.ts:3752`; `gammaPositiveRunner: true` (old value, `:1302`), `:2811` | No breakout entry in any market; the target is 2.2R and a trade that closes past it runs on, also in positive gamma | Not buying breakouts is the same. But we do not take profit sooner (F-021), and we do not fade the edges of a sideways market (F-002, F-008). A chart on its own defaults does leave at the target in positive gamma. How much sooner, and how large gamma must be, he does not say. |
| GAMMA-3 Negative gamma: go with the move, hold on | differs | the same entry `ar-strategy.ts:4005`; runner `:2801-2830` | A failed push at a level, usually in the direction of the 4-hour trend; past 2.2R the stop goes to the target and then trails behind each candle | Holding on past the target exists, but it is the same in both kinds of gamma (F-021), and there is no entry that joins the running move (F-002). "Stop fading" is a tendency for him too: he bought pushes down in negative gamma on two days. |
| GAMMA-4 Speed, not direction | matches | `gammaRegime` `gamma-history.ts:274`; used only at `ar-strategy.ts:2811`, `:3752`, `:3761`, `:3771`, `:4497` | The sign never chooses long or short | Same. |
| GAMMA-5 The HVL is the flip line | differs | `gammaFlip` `gex.ts:295`, `gammaRegime` `gamma-history.ts:274`; `gammaPlanHvl: false` | Positive above, negative below, decided by the close of the confirming candle; the HVL is almost never one of the day's two levels | The line means the same. But he ranks it among the most important lines, while our choice counts labels and the HVL has none (F-019). A cross needs "above and hold" for him, one close for us (F-004); today that only changes which level the 2R check uses. Our middle band around the line is computed and only shown. |
| GAMMA-6 Call wall: ceiling or magnet | differs | `gex.ts:540`, `gamma-history.ts:240`; both sides `ar-strategy.ts:3118-3136` | Short if buyers fail below it, long if sellers fail above it, but only when it is one of the two levels picked | Same strike and the same uses as a place. In positive gamma it is his highest-ranked level; ours can leave it out when other strikes have more labels (F-019), a wall that moves is not followed (F-018), and it is never the target itself (F-024). |
| GAMMA-7 Put wall | differs | `gex.ts:546`; `gammaInsideFib: false` (old value, `ar-strategy.ts:1294`); `counterCheck` `:4929` | Long at it after a failed push down, when the 4-hour trend is up or the day has already fallen far; discount is not asked for | Never buying because of the label is the same. His general long scenario also wants price in discount at a session low (added to F-011); his own long of 28 April did not name it. Not followed when it moves (F-018), not used as the target (F-024). |
| GAMMA-8 C2 and C3 | differs | `isMajor` `gamma-history.ts:268`, `gammaStack: 4` | A C2, C3 or lower put strike is a place only when it carries at least 4 labels; otherwise it counts only in the 2R check in positive gamma | The definition is the same. He says a strike with real size deserves attention first; we count labels, not size (F-019). His uses of C2, C3 and a fifth put strike are one example each. |
| GAMMA-9 How much gamma, not only its sign | built, off | `gammaDeadShare: 0` (old value, `ar-strategy.ts:1301`), `deadStrike` `gamma-history.ts:99` | Every labelled strike counts, however little open interest or volume it has | Leaving out "dead" strikes is built and on by default on the chart (under 10% of the busiest strike, our number), not in the trader (F-023). Not tested: the sizes are recorded only since 22 and 23 December. The thin stretch between HVL and wall is not read; for him it is a caution without a number. |
| GAMMA-10 Example: fade at the call wall in positive gamma | differs | `ar-strategy.ts:3118`, stop `:3683`, `:4842-4845` | The same short exists at a planned call wall, with the stop behind the failed buyers, but only when the 4-hour trend is down or the day has already risen far; never when the 4-hour is sideways | Place, failed push and stop are the same. He takes it as a fade back into value; we refuse it in the sideways market where it fits (F-008, F-002), and our target is 2.2R instead of value. One real trade and one idea. |
| GAMMA-11 Example: follow the break of the put wall in negative gamma | differs | the level from the other side `ar-strategy.ts:3118-3132`; `continuation: 'off'` | After a 5-minute close below the wall's band we wait for price to come back into the band and sell if buyers fail there | His real trade also sold a push up after the break, though about 30 points or more below the wall, which may lie outside our band. Going with sellers who are rewarded is not there (F-002). A break counts for him when price is accepted below **and** sellers follow through (F-004). |
| GAMMA-12 Examples: buy a pullback to a positive gamma level | matches | `ar-strategy.ts:3118-3148` | Price comes down to a planned call wall or stacked strike, sellers fail, long | Same trade. A C2 with fewer than 4 labels is not a place for us (GAMMA-8). |
| GAMMA-13 A tendency; big news overrides it | unclear | none; the strategy reads no news and no calendar | Trades through every announcement | He says only that the news must be big enough: no list, no size and no minutes before or after. Of the two mistakes gamma should prevent, forcing breakouts cannot happen (no such entry); fading a strong move in negative gamma is not checked. Standing aside for news is SKIP-16. |
| GAMMA-14 Written plans, a path for each side | differs | `gammaPlan: 2` `ar-strategy.ts:3064-3070`; both sides `:3119`; next level `:3135` | Two gamma levels, a long above and a short below each, with an end to the idea | A path for each side exists. But his plan is made before the open and one level decides (F-003), and each path has a level as its goal, while ours always aims at 2.2R (F-024). Eighteen examples, no worded rule. |
| GAMMA-15 A stacked strike carries more weight | matches | `strikeTags` `gex.ts:383`; `gammaStack: 4`; ranking `ar-strategy.ts:3068`; text `:6020-6031` | Strikes with 4 or more labels become places, and more labels rank first; nothing is concluded about direction | Same idea. The 4 is ours: he gives no minimum, and the fewest seen on a strike he treats as stacked is three. That such a level takes longer to decide is only written in the checklist, as for him. |
| GAMMA-16 Levels move during the day | differs | plan fixed `ar-strategy.ts:3064-3073`, others refused `:3095-3115`; reading every 15 minutes | The two strikes picked after the open stay the day's only gamma places; a new wall is refused with "not one of today's key gamma levels" | He watches the levels all day and traded a put wall that had moved, minutes after naming it (F-018). An old wall can stay in use for him (two examples); ours stays only while it is still a wall or keeps 4 labels, unless price had already reached it. |
| GAMMA-17 Examples: buy at the put wall when the push stalls | matches | `ar-strategy.ts:3118-3148`, `counterCheck` `:4929` (built after this day) | A long at the planned put wall after a failed push down, also against the trend once the day has fallen far enough | The trade exists. We ask for more, a closed candle with the turn on the footprint, which is what he teaches and what he does not name here. In the first 10 minutes we could not take it: no gamma level is known yet. One day. |
| GAMMA-18 Example: a lost put wall turns into resistance | matches | `ar-strategy.ts:3118-3132` | While price is below the wall, the way back up to it is watched for a short if buyers fail; a close above the band ends it | Same trade, also when price is already below the wall at the open. Ours adds the 4-hour trend and needs the wall among the day's two levels. |
| GAMMA-19 Day: 12 March 2026 | not testable here | none; NQ day without recorded ticks | – | He sold at 600 before the candle closed and lost; our code cannot do that. His long at 598, a lower-ranked strike, we would leave out unless it had 4 labels. |
| GAMMA-20 Day: 16 November 2026 | not testable here | none | – | Gamma plays almost no part. Eleven longs, some with buy stops above the market and most without a named level; our code has no such entry and would have to refuse them. |
| GAMMA-21 Day: 31 July 2026 | not testable here | none | – | None of the three trades is at a gamma level he names. The third goes against the trend at the week's key level, which we do not know (F-007, F-010). The HVL moved by 335 points that morning, so a level fixed for the day goes stale (F-018). |
| GAMMA-22 Day: 28 July 2026 | not testable here | none | – | Both shorts came at places we do not trade: a stack of the candle before the open and the lost London low. His target was the put wall; ours would have been 2.2R (F-024). |
| GAMMA-23 Day: 22 July 2026 | not testable here | none | – | The third long is at the put wall that had moved during the morning; our code would refuse it unless that strike had been picked after the open (F-018). |
| GAMMA-24 Day: 7 April 2026 | not testable here | none | – | A short after two failed pushes up, just under the HVL and before his premium zone. We would have a place there only if the HVL were one of the two levels (F-019). |
| GAMMA-25 Written only: near the flip, the flip decides | built, off | `gammaPlanHvl: false` `ar-strategy.ts:3065`; middle band `transitionEdges` `gex.ts:465`, only shown | The HVL is a place only when the ranking picks it, almost never; the band around it changes nothing | The setting that always keeps the HVL is built. Test on this preset, 179 sessions: 12 trades both ways, 9 won instead of 11, +₹22,148 instead of +₹29,231 (spec, "Gamma refinements"; F-019). Not a rule he teaches, and "near" has no distance. |
| GAMMA-26 Day: 28 April 2026 | not testable here | none | – | The first long came before the open, the second 1 to 2 minutes after it: our code can do neither. The short was sold below the stacked strike once price slipped away, and closed exactly at the put wall, about 2.9 times the drawn risk; ours aims at 2.2R (F-024). |
| GAMMA-27 Day: 18 May 2026 | not testable here | none | – | The first short is at the HVL, which our choice almost never keeps (F-019); if it did, the trade would be allowed against the trend. The other two are at a level that had been the put wall for a while, which we would refuse unless it had been picked (F-018). |

### Ours, not his (GAMMA)

- **How the day's two levels are picked:** most labels first, then nearest to price (`ar-strategy.ts:3068`). F-019. Example, the last recorded reading of RELIANCE on 18 December: the rule would pick 1,300 and 1,350, both call strikes above price, and
  leave out the put wall 1,200. (The day's real choice comes from the first reading after the open.)
- **A gamma level closer than 2R refuses a confirmed trade** (`gammaNearLevel: 'refuse'`, `ar-strategy.ts:3710`, `:3754`, `:3805`), though the trade never aims at that level. Only for trades taken at a gamma level; a trade at yesterday's levels does not
  look at gamma at all (`:3743`). F-020. The chart's own default passes over such a level.
- **Options that expire weeks later are used like his same-day ones** (`gex-nse.ts:135`). F-022.
- **No gamma level in the first 10 minutes:** the day's levels come from the first reading after the open, about 09:20, and are used from the candle that closes at 09:25 (`ar-strategy.ts:3064`). The reading of 09:05 is not used, because its prices
  were off by about 650 points on BANKNIFTY one day. Part of F-003.
- **The dealer assumption** (bought calls, sold puts) decides the sign, the HVL and both walls. No row: he names no other one, and we have no data that shows who holds the options. It matters: all 12 trades of the live preset in one
  recorded test were in positive gamma, so our recordings say nothing yet about negative gamma.
- **`gammaBreakeven` does nothing,** because break-even is off in the preset.

## Order flow: failure, absorption, flip (FLOW)

Checked 2026-12-24.

Words used here: the **footprint** shows for every price row inside a candle how much was bought and sold aggressively, by traders who took the waiting order instead of placing one. **Delta** is that buying minus that selling. **Absorption** is hard
buying or selling that does not move price. The **flip** (or turn) is the moment the other side takes over. An **imbalance** is a row where one side traded several times as much as the other, a **stack** is three or more of them in a row.

**What our confirmation asks** (`flowRule: 'range'`, `rangeRead`, `ar-strategy.ts:4005-4062`), for a long; a short is the mirror. Closed 5-minute candles only:

1. **The push:** the delta of all candles from the first touch of the level to the lowest low since is added up. It must be selling, by any amount above zero (`:4029`).
2. **The low holds:** the candle being judged must come after the candle with that low (`:4031`).
3. **The turn:** the delta of all candles after the low is added up. It must be buying, at least 25% of the selling in step 1 (`rangeShare: 0.25`, `:4039`).
4. **Limits:** no close beyond the far edge of the level's band (`:4680`), and all of it within 10 candles of the touch (`:3627`). Then we buy at that candle's close.

It does **not** ask how much volume traded, where inside a candle it traded, or whether price has risen.

**Which settings are really read:** `rangeShare`, `rangePast` (off), `confirmWithin`, `footprint: 'ticks'`; and `stackRatio`, only for the stack check at yesterday's levels. **Not read under this rule:** `absorbVol`, `flipShare`, `absorbAt`, `flipVsAgg`,
`flipPastAgg`. The chart on its own defaults, and the trader without a live preset, use another rule, `tree`: one candle with selling at the level, then one candle that has buying delta and closes up, without a new low.

| Rule | Status | Our code and setting | What the base preset does | The difference in one sentence |
|---|---|---|---|---|
| FLOW-1 A failure is effort without result | differs | `ar-strategy.ts:4020-4031`; volume only printed, `:4024`, `:4050` | Any net selling above zero into a low that then holds counts as a failed push | A push that stops is the same idea. But he wants it hard (heavy volume, strong delta), we accept the smallest (F-026); and he reads who failed from the rows at the candle's extreme, we from the totals of whole candles (F-027). In several of his own examples the failing candle's total points the other way; judged alone, we would refuse such a candle. He gives no number for any of it. |
| FLOW-2 The failure must happen on the current push | differs | `ar-strategy.ts:4008-4023`, `:3627` | Everything from the first touch to the low is one push, for up to 10 candles, however often price left the level in between | He starts anew after each drop back; we add an earlier push to the newest one, and when a second push stops above the first low, the first one still counts as the failure (F-028). How deep the drop back must be he does not say. |
| FLOW-3 Absorption is not enough; wait for the flip | differs | `ar-strategy.ts:4032-4045`; `rangePast: false` | After the low, buying of at least 25% of the selling, over one or more closed candles | That a turn is needed is the same (his older version, where it was only preferred, is not ours). But for him the new side must also be paid with movement; we check only its delta, so a candle that closes down can confirm a long (F-025). His single pair of candles, clearly negative then clearly positive, is a sum over several candles for us. The 25% is ours. |
| FLOW-4 Aggression that is rewarded is not faded | matches | `ar-strategy.ts:4031`, `:4680` | No trade while the push still makes new lows, and none after a close beyond the band | Same rule. The limit is coarse: selling that did move price, from the near to the far side of the band (one average candle, 1 × ATR), still counts as part of the failed push. He gives no measure for "rewarded". Going with the rewarded side is F-002; he has no general answer there either. |
| FLOW-5 A real breakout is aggression plus acceptance | differs | `ar-strategy.ts:3118-3132`, `:3158-3171`, `:4680`; `continuation: 'off'` | No trade on a break itself. After a 5-minute close above the band, the level is watched for a long when price comes back and sellers fail | The part he calls more important, sellers who fail to get back below, is what we trade. But one close is enough for us to call the level broken (F-004), and whether buyers were aggressive at the break is not read. He gives no size for that. |
| FLOW-6 Shape first, delta second | differs | none in `rangeRead`; the footprint rows are not looked at | Only the totals of whole candles | He looks first where the volume sits inside the 5-minute candle, then who it was. We skip the first step (F-027). The order is how he describes it in four videos, not an "always". |
| FLOW-7 An imbalance is four to one | differs | `diagonalImbalances` `stacked-imbalance.ts:24-40`; `stackRatio: 3`; 3 rows fixed in `core.ts:230` | 3 to 1, no smallest size; read only for the stack check at yesterday's levels | The diagonal and the three rows are the same. He keeps 4 to 1 on his own footprint and at least 10 micro contracts in a row; we take 3 to 1, and one single lot against nothing is enough (F-031). Zeros count for us, as on his ATAS charts; on Deepcharts that switch is off, and he does not explain it. |
| FLOW-8 A stack shows who is aggressive, not who wins | matches | `flagRuns` `stacked-imbalance.ts:43`; `ar-strategy.ts:2477` | Three rows back to back in one candle; a stack alone never opens a trade | Same. But at yesterday's levels we refuse a confirmed trade without one (F-015), and what counts as a stack is looser than his (F-031). |
| FLOW-9 A stack counts only once the candle has closed | matches | `lastDecidable` `ar-strategy.ts:2453`; `zoneActive` `stacked-imbalance.ts:148` | Only closed 5-minute candles decide | Same rule. His one exception, watching bold numbers appear at a level while the candle is open, we do not have (part of F-029). |
| FLOW-10 Diamonds mark who held in a wick | unclear | none | Not read | Missing: how much delta over how many rows prints one. It is a mark of his software and a hint, not absorption. Reading the delta in the wick at all is F-027. |
| FLOW-11 Effort against result; volume separates absorption from exhaustion | differs | `volRatio` only stored, `ar-strategy.ts:4056`; `absorbVol: 1.5` not read | A push that dries up confirms just like one that is absorbed | Without heavy participation it is not absorption for him, but exhaustion, a push running out of fuel, on which he shows no trade. We do not look at volume in this step (F-026); the only volume test is the one for the last 30 minutes (F-009). |
| FLOW-12 Delta shows who is aggressive; price shows whether it works | differs | `tick-footprint.ts:52-56`, `:163`; `ar-strategy.ts:4039` | Delta as he defines it, from recorded trades, but the buyer or seller is known from the bid and ask for only about a quarter of the volume | Same definition. Two differences: we do not wait for the price that follows (F-025), and for about three quarters of the volume we call it buying when price rose and selling when it fell, so our delta partly repeats what price did (F-030). Like him we read 5-minute candles. |
| FLOW-13 The kind of day changes what order flow is worth | conflicts | `ar-strategy.ts:4845`, `:4771`, `:5978` | A confirmation in a sideways, choppy or low-volume market is refused | His main point, no trust in order flow in the wrong environment, is the same in ours. Not settled is the balanced market, in one video: order flow gets less reliable there ([6:05](https://www.youtube.com/watch?v=UA672zg7RSU&t=365s)), yet a reversal at its edges is strong ([9:33](https://www.youtube.com/watch?v=UA672zg7RSU&t=573s)). We follow the first and refuse all (F-008). His volume limit is F-009. |
| FLOW-14 Know whether you are with initiative or responsive traders | differs | `ar-strategy.ts:4005` | Always the same side: against a push that failed, with the traders who stopped it | Which side we are on is always clear. Whether it is winning he judges by effort that moves price; we judge it by delta and a low that holds (F-025). He gives no measure for winning. |
| FLOW-15 Read effort and result while the candle forms | differs | `lastDecidable` `ar-strategy.ts:2453`, `:4031`; `flowRule: 'minute'`, `oneCandle: false` | Decides at the close of a 5-minute candle, and the turn must come in a later candle than the low | He reads it live, does not act on the stalled push alone (neither do we), and in several single trades acts inside the running candle once the other side steps in (F-029). He also waited for closes on one day, and gives no rule. |
| FLOW-16 For a long, a second failure of the sellers at a higher price | missing | none | Not looked for | "Further confirmation" for him, not a condition: buyers lift price, sellers fail again higher up, buyers return (F-032). |
| FLOW-17 A big-trade bubble gives no direction | matches | `bigTrades` is null, `ar-strategy.ts:2396-2397`; the bubbles are only drawn | Big trades play no part in any decision | Same: a bubble never opens a trade. He names big trades beside delta in some failures and leaves them out in others, so not needing one breaks no rule. |
| FLOW-18 The point of control in the wick | built, off | `flowRule: 'video'`, `ar-orderflow.ts:130-157`; with the side of the attackers `k41nAbsorb`, `ar-strategy.ts:3879` | Not looked at | The price with the most volume lying in the wick "can be" a sign of absorption for him, never a condition. The built rule makes it one, together with a close the other way, which the first candle of his own measured example does not have. Tests only on estimated footprints: NQ 5 trades, +$61, against 12, +$2,439 with `tree`; NIFTY 1 trade, +₹1,296, against 5, −₹6,550 (README-ar-backtest, "Order flow by his decision tree"). See F-027. |
| FLOW-19 Trapped traders are an inference | matches | none; the turn is asked for at `ar-strategy.ts:4039` | Nothing assumes trapped traders; real opposite volume must come first | Same. That price has fallen back from the level, as in his short, we do not ask (F-025). |
| FLOW-20 When both sides struggle, the failure against his bias counts more | matches | `gammaEnvCheck` `ar-strategy.ts:4828-4845`, `counterCheck` `:4929` | In a rising 4-hour trend only failed sellers give a trade; without a trend there is none | Same preference, stricter: failed buyers do not count at all for us, while he finds them worrying and waits. Exceptions against the trend are F-010. How many failed pushes he wants he does not say; ours is one. |

### Ours, not his (FLOW)

- **The 25%** (`rangeShare`, `ar-strategy.ts:4039`). He gives no size for the turn. On 21 recorded sessions the result hung on it: 25% gave 5 trades, +6.64R, 50% gave one trade, 0% gave 7 trades, −0.69R (spec, "Absorption reversal over stretches of candles").
  No row, because he names nothing to put in its place.
- **The buyer or seller is guessed from the direction of price for about three quarters of the volume** (`tick-footprint.ts:163`). F-030. Trades between bid and ask are counted the same way: up from the last price is buying, down is selling, unchanged
  takes the side before it. None is dropped.
- **The first candle counts whole.** The selling is added up from the start of the 5-minute candle that touched the level, also what traded before price got there (`:4022`). Part of F-028.
- **Ten candles to confirm** (`confirmWithin: 10`, `:3627`). He names no time limit; only price ends his wait. Left to ENTRY.
- **How tall a footprint row is:** about one fourteenth of an average candle, fixed at the start of the day (`autoStep`, `footprint.ts:49`, `trader.ts:193`). He never says how he chooses it; it decides which rows form a stack.
- **No tick recording, no trade:** if one candle since the touch has no recorded ticks, nothing is confirmed (`:4015`). A data rule, in his spirit.

## Entry (ENTRY)

Checked 2026-12-24.

Words used here: the **push** is one side attacking the level; it **fails** when price gets nowhere; the **turn** is the other side taking over. A **pullback** is the short move back against the new direction. A **market order** buys at once at the
current price, a **limit order** waits at a better price, a **buy stop** waits above the market and buys only if price rises to it.

**His order against ours,** for a long:

| Step | He | We |
|---|---|---|
| 1. Level | Marked before the open | Known before price gets there; gamma levels only from about 09:20 on (F-003) |
| 2. Push | Sellers attack hard and get nowhere | Net selling from the first touch to the low, any amount (F-026, F-028) |
| 3. Turn | Buyers step in **and** price follows | Net buying after the low, at least 25% of that selling; price need not follow (F-025) |
| 4. Click | Version 1: when the failing candle has closed back past the level. Version 2, "exactly" when he gets in: the next candle pulls back and turns again. In many real trades: inside the running candle | Always a market order at the close of the 5-minute candle that shows the turn, at least one candle after the one with the low (`ar-strategy.ts:3702`, `:3812-3819`) |

**Where the price of a paper trade comes from:** the strategy sets it to the close of the confirming candle, and the paper book copies that number (`ar-trader/core.ts:523`, `:542`). No waiting time and no slippage (a worse price than planned) is added
(`core.ts:235`). How many seconds after the close the service decides was not checked.

**Chart and trader differ here:** the chart's own default, and the trader without a live preset, use `entry: 'lvn'`, a limit order in the confirming candle. The live preset uses `entry: 'close'`, so its `entryWait: 3` does nothing.

| Rule | Status | Our code and setting | What the base preset does | The difference in one sentence |
|---|---|---|---|---|
| ENTRY-1 Level, failure, flip, in this order | differs | order `ar-strategy.ts:3618-3622`, `decide` `:6175`; push and turn `:4020-4045`; what ends it `:4680`, `:3627` | The same three steps in the same order; if one is missing there is no trade | The order is the same. But the push need not be hard (F-026) and the new side need not be paid with movement (F-025), which he always asks for. He lets price end the wait; we also end it after 10 candles (F-035). He gives no size for any step; the 25% is ours. |
| ENTRY-2 Never on the touch, nor on the first bubble | matches | `ar-strategy.ts:4031`, `:3640`; giving up `:4680`; a later return `retire` `:3857` | No order waits at a level, the candle that makes the low can never confirm, and big trades are not read | Same rule. A level whose attackers keep being paid is dropped by a close beyond its band, and a later return is a new setup that needs a new push and a new turn, as in his examples. Whether a zone may be traded after price has gone clean through it he leaves open; we then watch it from the other side. |
| ENTRY-3 Version 1: once the failing candle has closed back past the level | differs | `ar-strategy.ts:3702`, `:4031`; nearest setting `oneCandle: false` `:4220` | Enters at a candle's close, which is the start of the next one, but never at the close of the failing candle itself | Entering right after a close is the same. But he can enter after the failing candle, we wait for at least one more (F-029). And we do not check on which side of the level that candle closes: a long can be confirmed by a close still below it, inside the band (F-025). For him the close is a "maybe"; firm are the failure and the follow-through. The line or the whole band he does not say. |
| ENTRY-4 Version 2: pullback on the next candle, then the second turn | differs | `entry: 'close'` `ar-strategy.ts:3696`; built and off: `'lvn'` `:3684`, `lvnPrice` `ar-orderflow.ts:201`, order `:2850-2897` | Buys at the close, before any pullback | He waits for the next candle to pull back and enters as it turns again; no pullback, no trade, usually (F-033). Our limit order knows one of his places (a thin spot in the confirming candle) but not the second turn: it fills while price is still falling. It waits 3 candles, he speaks of the very next one. He gives no measure for the turn. |
| ENTRY-5 Examples: short a push up at the open once it turns | differs | `makeSessionLeg` `ar-strategy.ts:5174` (`seen: i`), `bring` `:2904`; first gamma level `:3064` | The opening candle does nothing. Earliest entry at yesterday's levels 09:30, at gamma levels about 09:35 | He sells inside the opening candle as it turns red (28 July, 3 June 2026). We cannot act inside a candle (F-029), and a push that reaches a level in the first candle does not even count as a touch (F-036). Only two of his seven trades name a level; without one we never trade, which is what he teaches. |
| ENTRY-6 5 minutes judge, 1 minute executes | differs | 5-minute candles only, `CANDLE_SECS` `core.ts:40`; `flowRule: 'minute'` (`ar-minute.ts`), off | Judges and enters on 5 minutes | He typically makes the entry on the 1-minute chart, inside the location. Ours exists as a rule that confirms on 1-minute candles but still enters at the 5-minute close; in its test it did worse than today's rule (F-029). Whether the 5-minute candle must close he leaves open. Never a 15-second chart: the same. |
| ENTRY-7 Short a rally that fails in premium while value steps down | built, off | `fibZones: false` `ar-strategy.ts:3525`; `…ValueBias: 'off'` `:3658` | Not traded | The parts are built (his premium zone, the read of where value moves, the failed push), but the first two are off, and they were never tested together on this preset. The zone alone: 1 trade in 179 sessions; other tests in F-011. The break of the climb's structure, for him a sign to get ready, is not read. |
| ENTRY-8 Examples: buy a push to the lows that fails | differs | `ar-strategy.ts:4005`, `counterCheck` `:4929`, target `:4528` | A long at one of our levels once the selling stops and turns; stop just under the low | The idea and the place of the stop are the same, and like him we do not ask that a low is taken. Different: on 22 and 31 July he reads the turn on 1 minute (F-029), three times he waits for the next candle to dip first (F-033), and against the trend he takes only a small gain, while we aim at 2.2R (F-010). |
| ENTRY-9 Examples: short at a low-volume node | unclear | nearest: `sessionLvn: true`, `ar-strategy.ts:4996` | A thin spot of yesterday's profile is a place, with the usual confirmation | Missing: what counts as rolling over, whose profile the newer trade used, and stop and target. The newer example rests limit orders at the level, which his own teaching forbids (ENTRY-2); our confirmation follows the teaching. |
| ENTRY-10 Example: long because the candle has no wick | unclear | none | Not read | He does not explain the reason. In a later trade the aim is the open of a candle without an upper wick, together with a level and a stall. One trade each. |
| ENTRY-11 Examples: a second try in the same direction | matches | `retire` `ar-strategy.ts:3857-3867`, count `:4597`; `legTrades: 3` | After a trade the same level can be traded again, only after a new push and a new turn; at most 3 trades per level, side and day | The two conditions, the idea still stands and there is a new confirmation, are the same. The limit of 3 is ours, he names none. On normal accounts he typically takes one trade and rides it; how many losses end the day is RISK-14. |
| ENTRY-12 Examples: short when a high is not taken or a breakout fails | differs | cancel and new watch `ar-strategy.ts:4680`, `:3158-3171`; `sideways: 'block'` `:4845` | The same short exists at yesterday's high and at gamma levels. After a close above the band we need a close back below it and then a new failed push up | That is how he traded on 31 July 2026; on 10 April the fall back into the range was enough for him. The larger difference is the place: the edges of a range and the highs of the same day are no levels for us (F-007), and we do not trade while the 4-hour chart is sideways (F-008). |
| ENTRY-13 Examples: enter on a pullback, 2025 | unclear | none | – | Nine trades told in a sentence each: no depth, no sign that ends the pullback, no order flow. What he teaches about pullbacks today is ENTRY-4. |
| ENTRY-14 Examples: wait until price has reached a marked area | unclear | touch `ar-strategy.ts:4667` | Waits until price is within half an average candle (0.5 × ATR) of the level; the level itself need not be taken | Not acting before the area is reached is the same. In three lessons, all in hindsight, he adds: wait until the marked lows have been **taken**. Missing: how the areas are found, how far below the low, and what he does when price turns first. |
| ENTRY-15 Examples: a candle closes beyond an area, then long on the pullback | matches | `ar-strategy.ts:3118-3132`, `:3158-3171` | After a 5-minute close above a level's band, the way back into it is watched for a long | Same path. We also ask that sellers fail there, which these five trades do not name but his newer version does (CONT-6). How his areas are found is not said. |
| ENTRY-16 Example: long after a news drop | unclear | none; no news is read | – | Missing: which news, how long to wait, what triggers the entry, how much of the drop must come back. One trade. |
| ENTRY-17 Examples: sell a push back up into a level once buyers fail | matches | `ar-strategy.ts:3118-3132`, `:4005`, cancel `:4680` | After a close below a level, price must come back up to it, buyers must fail and sellers return; then a short. The break itself is never sold | Same trade, also in what ends it: the buyers take the level back. He sells mostly inside the running candle (F-029); and a session low broken on the same day is no level for us. He sold about 28 to 68 MNQ points below the level; for how far is too far see F-034. |
| ENTRY-18 Fade the edges of a balanced range (gold) | built, off | `sideways: 'block'`; `'edges'` `ar-strategy.ts:4844`, `edgeCheck` `:4910` | No trade while the 4-hour chart is sideways | Fading the edges is built, with the outer 25% of the range as our own number for "edge" and the usual 2.2R instead of the middle of the range as the target. Test on another preset, 155 sessions: the 4 added trades lost ₹2,372 (F-008). He gives no number for "balanced" and no stop. |
| ENTRY-19 Examples: sell the push up of a new candle, not the drop | missing | none; `continuation: 'off'` is another model | Enters at the close and does not look at the next candle | In a falling market he lets the next 5-minute candle open and push up, and sells as it turns down; no push up, no entry. We have nothing that waits for the next candle (F-033). Two examples on one day, no size for the push. |
| ENTRY-20 Examples: long once the London low is swept | not testable here | none | – | NSE has no London session. The nearest, a wick through yesterday's low, is allowed but not asked for. His entry at 50% of the up candle names no failed sellers and no turn. |
| ENTRY-21 Example: "SIF", back into a marked 5-minute range | unclear | none | – | Missing: what SIF means, which candle qualifies, which line counts, stop and target. |
| ENTRY-22 Example: long at the middle of the weekly opening gap | missing | none | No gap level | One trade, a loss, with a limit order near the 50% line and no confirmation. Part of F-016. |
| ENTRY-23 Example: two ways into an up idea at the open | differs | `ar-strategy.ts:3118-3132`, `:3158-3171` | Both ways exist at our levels: a long when price drops to one and sellers fail, and a long on the way back after a close above one | The second way starts from the nearest **high**, which is a level for us only when it is yesterday's (F-007), and the aim is the next session high, not 2.2R (F-024). The plan of one day. |
| ENTRY-24 Examples: a buy stop above the market | unclear | none; the code has market and limit orders only | – | He gives no reason for its price, so it cannot be built from his words. The idea, in only if price really turns, is part of F-033. One day: one win, two losses. |
| ENTRY-25 Example: long from the lower AMRP zone | unclear | none | – | Missing: what AMRP is and how the zone is made. A place first, then the footprint, is our order as well. |
| ENTRY-26 Example: short at the weekly value area high | built, off | `weeklyLevels: 'off'`, `weeklyLevelsAt` `ar-strategy.ts:5359` | The level is not used | The level is built. Tested on this preset, the weekly levels lost: 10 trades, 3 won, −₹11,054 (F-012). He sold inside a running 1-minute bar, we would wait for a 5-minute close (F-029). His stop, about 3 points past the high, is the same kind of place as ours. |
| ENTRY-27 The second failed push | missing | none | The first turn after the push is taken | For this model he requires a second push that fails lower than the first (F-032). In his newest general rule (ENTRY-1) no second push is asked for. |
| ENTRY-28 Older version: limit order in front of the point of control in the wick | built, off | `fvgTrade`, `eqhTrade: 'k41n'`, `ar-strategy.ts:3679-3702`, `k41nAbsorb` `:3879` | Not used; it exists only for two kinds of place that are off (price gaps and broken equal highs), not for our levels | Built after his video of April 2025. Tests: at gaps, 179 sessions, 10 trades, −₹7,806 (spec, "A gamma level next to the entry"); at broken equal highs, 167 sessions, no trade (spec, "Re-checked against the video"). Only his "flip preferred" is replaced; we always require the turn, his newer rule. Whether he still uses a limit order there he does not say. |
| ENTRY-29 What he does against what he teaches | not testable here | `lastDecidable` `ar-strategy.ts:2453` | – | A comparison, not a rule. Four of his six trades came without a closed confirmation candle, ours always has one (F-029). None of the six was on a pullback, and neither are ours (F-033). |

### Ours, not his (ENTRY)

- **No limit on how far price has run from the level when we enter** (`ar-strategy.ts:3812-3819`). Only the check for 2R of room to the next level stands in the way. F-034.
- **The wait for the turn ends after 10 candles** (`confirmWithin: 10`, `:3627`). Price may touch the level again right away, but the earlier push is forgotten. F-035.
- **The day's first candle never counts as reaching one of yesterday's levels** (`:5188`, `:2904`). F-036.
- **Three trades per level, side and day** (`legTrades: 3`, `:3858`), wins and losses alike. A setup that was confirmed and then refused does not count, but its push is used up (`:3784`). No row: he names no number.
- **One position at a time** (`:2175`). A setup confirmed while another trade is open in the same future is lost. No row: he typically takes one trade too; adding to a winner is MANAGE-3.
- **The paper price is the exact close** (`core.ts:235`). A real order would go in a little later and at another price. That changes the result on paper, not the rule, so there is no row.

## Stop (STOP)

Checked 2026-12-24.

Words used here and in the next two sections: **R** is the risk of a trade, the distance from entry to first stop; a gain of 2R is twice that distance. **ATR** is the size of an average candle. **Break-even** means moving the stop to the
entry price. **Trailing** means moving the stop along behind price. A **runner** is a trade that is kept open past its target.

**His whole trade after the entry against ours:**

| Step | He | We |
|---|---|---|
| 1. First stop | Behind the outer end of the failed push, and beyond the level too; no number for the room | Behind the outer end of everything since the first touch, plus 0.1 × ATR; it can end up short of the level (F-037) |
| 2. Break-even | Typically once price takes the low (short) of the previous 5-minute candle | Never (F-038) |
| 3. On the way | Gives the trade room, trails behind it when something happens | Nothing moves between the entry and 2.2R (F-039) |
| 4. Target | A level of the plan, named before the entry | Always 2.2R (F-024) |
| 5. At the target | All of it goes, in the one filled example of 2026 | A candle that closes past it moves the stop to the target and the trade runs on; a candle that only touches it ends the trade there (`ar-strategy.ts:2808-2834`) |

**Chart and trader differ here:** the chart's own default, and the trader without a live preset, go to break-even at 0.6R, then trail behind every closed candle (`trail: 'candle'`), aim at the next level (`targetR: 0`), ask for 1.5R instead of 2R of room and have no runner
(`ar-strategy.ts:1118-1123`, `:1277-1284`, `:1339`).

| Rule | Status | Our code and setting | What the base preset does | The difference in one sentence |
|---|---|---|---|---|
| STOP-1 The stop goes on the far side of the failure | differs | `ar-strategy.ts:3683`; extreme since the touch `:4679`; touch at the edge of the band `:4666`; `stopBuffer: 0.1`; hit `:2800` | For a long: 0.1 × ATR under the lowest low since the first touch. A touch is enough to be out | The place is the same, the outer end of the failed push, also with a second, weaker push; so is the touch. But when the push stops short of the level, his stop lies beyond the level too (said in one video, for one model); ours can lie up to about 0.4 × ATR short of it (F-037). The room beyond is 0.1 × ATR for us and has no number from him, so that part stays open. A stop that is too far away we do not pull closer either; the check for 2R of room refuses such a trade, and he usually lets it go. |
| STOP-2 A later entry does not move the stop | matches | `ar-strategy.ts:3683` | The stop stays behind the push, however late the turn confirms | Same rule. One limit: after 10 candles the push is forgotten, and an entry after a new touch gets its stop behind the newer push (F-035). |
| STOP-3 Never move the stop farther away | matches | `tighter` `ar-strategy.ts:4465`, `:2819` | A stop only ever moves in the trade's favour | Same rule, and kept without exception. His own moves the other way, seconds after three entries in November 2026, are practice, and he does not settle them. |
| STOP-4 Continuation entries: behind the print or stack, or its whole candle | conflicts | `cont.ext` `ar-strategy.ts:4387`, `:3683`; `continuation: 'off'`, forced off in `core.ts:146` | No continuation entry, so no such stop | Not settled, both in one video: behind the candle that made the stack ([17:19](https://www.youtube.com/watch?v=raCTiS4RNno&t=1039s)), right below the stack itself ([21:08](https://www.youtube.com/watch?v=raCTiS4RNno&t=1268s)); he leans to the second, the tighter one. The built entry uses the whole candle plus 0.1 × ATR and has no setting for the other place. It changes no trade while that entry is off; part of F-042 (see CONT). |
| STOP-5 Enter with a bracket just in case | matches | `openTrade` `ar-strategy.ts:3819`, `core.ts:523` | Every paper trade has its stop and its target from the moment of entry | Same. For him it is a lesson of one week, "just in case", and he usually does without. How real orders are sent was not looked at here. |

### Ours, not his (STOP)

- **0.1 × ATR of room beyond the extreme** (`stopBuffer`, `ar-strategy.ts:3675`). He says only "just" or "right" on the other side. No recorded test changes this number. No row, because he names nothing to put in its place.
- **One push is everything since the first touch,** up to 10 candles, so the stop can lie behind a low that is 50 minutes old. F-028.
- **If stop and target are both reached inside one candle, the stop counts** (`:2804`). A careful way of counting in replays, not a rule for trades.

## Target and reward/risk (TARGET)

Checked 2026-12-24.

| Rule | Status | Our code and setting | What the base preset does | The difference in one sentence |
|---|---|---|---|---|
| TARGET-1 The target belongs to the idea, not to the entry | differs | `fixedTarget` `ar-strategy.ts:4528`, called at `:3813`; `targetR: 2.2`, `targetCap: false` | 2.2 times the risk, measured from the entry | For him all entries on one idea share one target, a level from the plan, so a later entry earns less. For us a later entry with a larger risk gets a target farther away (F-024, F-034). How he picks the level in the plan he does not say. |
| TARGET-2 What he has aimed at | unclear | levels for the 2R check: `sessionTarget` `ar-strategy.ts:5090`, `majorBeyond` `:3748` | The next of yesterday's levels, else today's high or low so far; at a gamma level the next gamma level. Never the order itself | A collection, not a rule: missing is which level to take when several lie ahead, and whether to leave at it or in front of it. Of the kinds he names we know yesterday's levels, today's high or low and the gamma levels; highs and lows of earlier days and weeks we do not (F-007). That ours is no level at all is F-024. |
| TARGET-3 Reward/risk above 1R in most cases | differs | `minRR: 2`, check `ar-strategy.ts:3805`, `rr` `:3782` | Refuses a confirmed trade when the next level is less than 2R away | He tries for more than 1R to the real target, and very rarely takes less; we refuse everything below 2R (F-041). He says it about a continuation with a big stop. His older "at least 1:2" belongs to a limit order with a tight stop and was never taken back; which of the two covers an entry like ours he does not say. For trades at gamma levels see also F-020. |
| TARGET-4 The next mapped level in the direction of the scenario | differs | `ar-strategy.ts:3706-3777` finds the level, `:3813` replaces it | The next level only decides whether the trade is allowed; the order goes to 2.2R, which can lie beyond that level | He aims at the level itself, and moves the stop at the stations before it. We do neither (F-024, F-039). Not settled by him: exactly at the level or in front of it, once each. At his full target all of it goes, we may run on (F-021). |
| TARGET-5 Example: the untested POC of an earlier candle | unclear | none | Not read | One trade, stopped out. Missing: when that price (the one with the most volume in a candle) stops being untested, how old the candle may be, how far in front of it to leave. |
| TARGET-6 Example: a quick short back to the volume imbalance | unclear | none | Not read | One winning trade; the two other shorts of that day lost. Missing: how the band is defined and what confirms the short. |
| TARGET-7 Highs and lows of Asia and London | not testable here | nearest: yesterday's high and low, today's high or low so far, `sessionTarget` `ar-strategy.ts:5090` | Used only for the 2R check | NSE has no Asia or London session. That a high which was nearly reached stays the target is one example. |
| TARGET-8 Example: a short down to the fill of a gap | unclear | none | No gap level | One trade that was out before the target. Missing: the price and the side of the gap, how large it must be and how long it counts. His rule for a large weekend gap is F-016. |

### Ours, not his (TARGET)

- **The fixed 2.2R** (`targetR: 2.2`, `ar-strategy.ts:4528`). F-024. The 2R in his two continuation replays of June 2026 is only for the example, he says; the 1:2 of April 2025 is a least reward, not a place for the target.
- **The runner with the stop on the target** (`runner: true`, `:2812`). Once a candle has closed past 2.2R, the stop sits exactly at 2.2R and then 0.1 × ATR behind every closed candle (`:4518`). He never describes it; that he trails on after the target is seen once, in November 2025. F-021.
- **Which level the 2R is measured to:** the nearest of yesterday's levels, but never a thin spot of the profile, although we trade at those (`:5104`). He gives no ranking.
- **A trade without any level ahead is refused** (`:3798`). In his spirit, because his target is a level.

## Managing the trade (MANAGE)

Checked 2026-12-24.

| Rule | Status | Our code and setting | What the base preset does | The difference in one sentence |
|---|---|---|---|---|
| MANAGE-1 Trail the stop as the trade works | differs | `manageStop` `ar-strategy.ts:4462-4526`; `breakeven: 0`, `trail: 'off'` | Nothing until 2.2R. After that the stop follows 0.1 × ATR behind every closed candle | His normal way is break-even, room, trail, one trade to the target. We have only the room and the one trade (F-038, F-039), and we start to trail where he is usually done (F-021). His reasons to move the stop are events, never points or minutes; the distance he never says. |
| MANAGE-2 Scaling out in some trades | unclear | none | The whole position leaves at once | No rule stated. Missing: where a first part comes off, and why. His normal way today is one trade to the target, so not scaling out breaks no rule. With one lot, the smallest size, it is not possible either. |
| MANAGE-3 Adding as price moves his way | unclear | none; one position at a time, `ar-strategy.ts:3614`, `:2175` | Never adds | Seen in 32 trades, with no rule for normal trading. Missing: how far away the added order stands, how many adds, how large the total. |
| MANAGE-4 Examples: get out if the move is not fast | unclear | none | Holds to the stop, the target or the end of the day | One trade in each of ten videos. Missing: how long he waits, and a number for slow or weak. The idea behind it is in F-040. |
| MANAGE-5 Example: close by hand when a big trade at the target is rejected | unclear | none; big trades are not read, `ar-strategy.ts:2396` | Not read | One trade. Missing: how big the trade must be and how quick the rejection. |
| MANAGE-6 Never average down | matches | `ar-strategy.ts:3614`, `:2175` | While a trade is open no other one is opened in the same future | Same rule, and stricter: we never add to a winner either. |
| MANAGE-7 Competition only: add to a winner | not testable here | none | – | Only for trading competitions, and by his words not how he usually manages an account. |
| MANAGE-8 Example: trail tighter at a large block of resting orders | not testable here | none; the recordings hold only the best bid and ask, `bigtrades.ts:12` | – | Needs the resting orders at many prices, which we do not record. One example, and the condition was never met. |
| MANAGE-9 Break-even once the previous 5-minute candle's low (short) is taken | built, off | `breakevenRule: 'prevCandle'`, `ar-strategy.ts:4501-4504`; off because `breakeven: 0` (`:4495`) | The stop stays at its first place | His typical way (F-038). Ours acts only when the 5-minute candle has closed, he moves while it is still running. Tested on older settings, 28 sessions: it gave the same as break-even at 0.6R apart from one trade; against no break-even at all it was never tested on NSE. The second half, not wanting the trade any more when price pushes back hard before that, is not built and has no measure. For stacks he uses another trigger. |
| MANAGE-10 Check that your side is still rewarded | missing | none; the footprint is not read while a trade is open, `ar-strategy.ts:3614` | Not checked | He looks at it every day, but calls it the secondary use of that chart. What he then does is one example each: a closer stop, or out at once (F-040). No number for "drying up". |
| MANAGE-11 Example: the stop just below a block of large buy orders | unclear | none | Not read | One trade. Missing: how large the orders must be and how far below. Part of F-039. |
| MANAGE-12 Examples: a stop tightened too early costs a good trade | matches | `ar-strategy.ts:4495`, `:4519` | Full room to the target, the stop is never tightened before it | His lesson is only a direction, enough room while the planned target is valid, and we give that. No rule of his says when tightening is right. It speaks against going too far with F-038 and F-039. |
| MANAGE-13 On shorts, trail just above the newest large sellers | missing | none; big trades exist only for the continuation entry, `ar-strategy.ts:2396` | Not read | Done on two real days, not at every large seller, no rule stated (F-039). Missing: what size counts, how far price must be past it, and the distance. |
| MANAGE-14 Examples: break-even at about 25 points | built, off | `breakeven: 25`, `breakevenUnit: 'points'`, `ar-strategy.ts:4498`, default `:1277` | Off | Two single trades, no rule. The chart's own default on NQ does use the 25 points and on NSE 0.6R, a number of ours; both rest on these examples and not on his typical trigger, which is MANAGE-9. Test with trailing on NQ: see F-039. |
| MANAGE-15 Example: break-even once the Asia low is swept | not testable here | none | – | NSE has no Asia session. One trade of April 2025. |
| MANAGE-16 Exception: while the loss limit follows open profit | not testable here | none | – | A rule for one kind of funded account. We trade paper money without such a limit. |
| MANAGE-17 Examples: the stop at the open of the running candle, near a place where price may turn | unclear | none; `trail: 'candle'` goes behind a closed candle's low or high, not its open, `ar-strategy.ts:4523` | Not done | One example each. Missing: when this place is right, and how near the turning point price must be. Part of F-039. |
| MANAGE-18 Older version: read the point of control of each new candle | built, off | `ar-strategy.ts:4475-4491`, only for `fvgTrade: 'k41n'` | Not used | Optional for him, told once in April 2025. Of the three cases in his table one is built, buyers absorbed in a gap overhead moves the stop to break-even, and only for trades at price gaps. That preset (`fvg-k41n`), 179 sessions: 10 trades, −₹7,806 (spec, "A gamma level next to the entry"); the stop move was not tested on its own. |

### Ours, not his (MANAGE)

- **Doing nothing between the entry and 2.2R** (`breakeven: 0`, `trail: 'off'`). F-038, F-039.
- **Every stop move waits for the close of a 5-minute candle** and counts from the next one (`ar-strategy.ts:2846`). He moves it inside the running candle. Part of F-038 and F-039.
- **Two leftovers in the preset:** `breakevenCosts: true` and `breakevenExtraR: 0.5` do nothing now. If break-even is switched on without changing them, the stop goes to the entry plus the charges plus half the risk, not to the entry (`:4507-4510`).
- **An open trade is closed at the end of the day,** and later than the setting suggests. `flatAt` is 15:22, but `flatExact` is off, so the exit is the close of the candle that contains 15:22, which is 15:25 (`:2799`, `:2837`). No row: he does not say what happens to an open trade
  at his cut-off (RISK-15).

## Continuation entries (CONT)

Checked 2026-12-24.

A **continuation entry** joins a move that is already running, on its first step back (the **pullback**). Our normal trade is the other kind: it goes against a push that failed at a level.
A continuation entry is built (`contRead`, `ar-strategy.ts:4285-4391`), but the trader always switches it off (`core.ts:146`). On the chart it can be switched on. The `cont…` values in the preset do nothing.

| Rule | Status | Our code and setting | What the base preset does | The difference in one sentence |
|---|---|---|---|---|
| CONT-1 The only way back into a missed move | built, off | `continuation: 'off'`, forced off in `core.ts:146`; `contRead` `ar-strategy.ts:4285` | A missed move stays missed. One of the real trades he calls a continuation, the failed return to a broken level, is our normal trade (CONT-6) | He allows it when a lot of distance to the target is left, best when the market expands in one direction (F-002). Test of the built entry, 35 sessions, older settings: no trade added (spec, "Stacked-imbalance continuation", "Big-trade continuation"). "Valid" and "a lot of distance" have no measure. |
| CONT-2 Example: the breakout area supports a later pullback | unclear | nearest: `equalHighs: false`, `ar-strategy.ts:3308`, with `eqhTrade: 'k41n'` | Not used | Missing for this box: its edges, the entry, the stop and the target. The older relative with all three, broken equal highs of April 2025, is built and off; tested his way on this preset, 167 sessions, it gave no trade (spec, "Re-checked against the video"). |
| CONT-3 Pullback into a big trade that was rewarded | built, off | `contSignal: 'bigTrade'` or `'either'`, `contBigX: 20`, `ar-strategy.ts:4330`, `bigTradesByCandle` `:2064` | Not used | The two candles are built, but not the way he teaches them, see the comparison below (F-042). His 300 contracts are for MNQ; ours is 20 times the usual one-second volume, our own number. |
| CONT-4 Pullback into an extreme stack | built, off | `contSignal: 'stack'`, `contRows: 3`, `stackRatio: 3`, `ar-strategy.ts:4323` | Not used | Nearer to his than the big trade: the very next candle must come back into the stack and not past it. Different are the moment of entry, the stop and what counts as extreme (F-042). He gives no number of rows for it. |
| CONT-5 Example: short after earlier lows are taken | unclear | none; a break is never sold, `ar-strategy.ts:3154-3171` | Waits until price comes back to the broken level and buyers fail | One winning trade. Missing: what the close must look like, stop and target. In a newer trade he waits for one more candle and the failure of the buyers, which is CONT-6. |
| CONT-6 Break and hold: sellers fail to take the level back | differs | `ar-strategy.ts:3118-3132`, `:3154-3171`, push and turn `:4020-4045`, end `:4680` | After a 5-minute close above a level's band: a long when price comes back, sellers push, the low holds and buying returns. Stop behind the sellers' failure | The path is the same, also that a wick through the level does not cancel it and that a 5-minute close back does (he used that on one day). Different: he enters as the candle turns, we at its close (F-029); much selling is part of his story, any amount is enough for us (F-026); his target is a level of the plan, ours 2.2R (F-024). |
| CONT-7 Example: opening range breakout, back into the first gap | unclear | nearest: `fvg: 'first'`, off, `ar-strategy.ts:3354` (first gap after the first 60 minutes, 5-minute candles) | Not used | Offered to others, he does not say he trades it. Missing: the entry inside the gap, its trigger and the stop. Our nearest setting gave no trade (spec, "Thin fair value gaps as a location"). |
| CONT-8 From balance to imbalance: follow the move (gold) | unclear | none; `continuation: 'off'` | Never enters on a break. A 4-hour close past the last swing turns the trend, and then we look for a failed push against it | Missing: entry, stop, and from what speed a move counts. One move on gold. The general idea, go with the move in an expansion, is F-002. |
| CONT-9 Example: long on the first pullback of a rise | unclear | none | Without a level there is no trade | One winning trade without a named place. Missing: how large the sellers are, how deep the pullback may go and into which area. |

**If you want to switch the built continuation entry on: his two models against our code**

| Step, for a long | He (CONT-3, CONT-4) | The built version | Same? |
|---|---|---|---|
| Where the strong candle starts | Direction and place already speak for it; in his big-trade example the candle **breaks out** of a range | It must trade at one of our levels that price had already come back to from above (`:4286`, `:4301`, `:4308`). A candle that breaks up through a level can never be the strong candle for that level | No, the main difference |
| The strong candle | Closes strongly beyond the big trade or stack | Closes in the top 30% of its range with more buying than selling (`contClose: 0.7`, `:4313`) | Same idea, our number |
| The big trade | Typically at least 300 MNQ, inside the body, not at the end | At least 20 × the usual volume of one second, inside the body, not in the top 20% of the range (`:4330`). Our feed cannot tell one order from several in that second | Same idea, our numbers |
| The stack | "Only when extreme", no number | 3 rows at 3 to 1 (`contRows`, `stackRatio`) | Ours is loose; his own footprint uses 4 to 1 (F-031) |
| When the pullback comes | Big trade: at once is best, later is allowed. Stack: the next candle | Next candle only, for both (`contWithin: 1`); a larger number allows a later one, for both | Stack yes, big trade no |
| How far back | Big trade: at least to its area, not all the way back into the old range (said on his example). Stack: into it, not past it | Into the print or stack and at most one price row past it (`:4366`). With a single big trade that is a window of one row. `contHold: 'candle'` allows as far as the strong candle's low | Stack yes, big trade far too narrow |
| The sellers fail | They push and get nowhere | Only that price holds; whether anyone sold is not checked | Partly |
| Entry | The moment the candle starts to turn; in both examples its delta (buying minus selling) still pointed the other way | At the close, which must be up, beyond the stack and with more buying (`:4370`). `contEntry: 'stack'` places a limit order at the stack after that close | No |
| Stop | Behind the print or the stack, or behind the whole candle; he leans to the first | Always behind the whole candle plus 0.1 × ATR (`:4387`, `:3683`), no setting for the tighter place. In his stack example that is ≈78 points of risk instead of 28.75 | Only one of his two places |
| Target | None taught | 2.2R, and 2R of room to the next level, as for every trade. The larger stop makes that harder to pass | Ours |

**Two side effects in the code, also only when it is on:**

- **At yesterday's levels it can hardly ever trade.** There we also demand that the entry price lies in a stack (`sessionRequireStack: true`, `:3815`), while this entry needs a close *above* its stack. It passes only when the close is
  at most 0.1 × ATR above it, when another stack is there, or with `contEntry: 'stack'`.
- **With `'also'` the normal entry goes first** (`:4268`). It often confirms on the strong candle itself. If that trade is then refused, the touch is wiped (`:3784`) and the pullback into that candle is no longer seen.

### Ours, not his (CONT)

- **All numbers of the built version:** 30% of the range, 20 × the usual volume, 3 rows, 20% at the end of the candle. He gives only the 300 MNQ. No effect while it is off.

## When not to trade (SKIP)

Checked 2026-12-24.

**Chop** is a market that goes back and forth without getting anywhere. Nothing in the strategy reads news, holidays, or how many trades of the day were lost.

| Rule | Status | Our code and setting | What the base preset does | The difference in one sentence |
|---|---|---|---|---|
| SKIP-1 Do not chase a missed entry | differs | `ar-strategy.ts:3627`, `:3812-3819`; room `:3805` | Enters whenever the turn is confirmed within 10 candles of the touch, wherever price is by then | He lets a move go that has left without him; we have no limit on the distance (F-034). Only the check for 2R of room can stop it. How far is too far he does not say. |
| SKIP-2 Stay out below 20,000 MNQ per candle | differs | `volumeCheck` `ar-strategy.ts:5978`, `relativeVolume` `ar.ts:1308`; `minVolume: 1` | No trade when the last 30 minutes traded less than usual for that time of day; judged again at every candle | Same idea, another test: his is a fixed number per 5-minute candle (F-009), and ours must be set for each future. When every candle is below it, the day is more or less over for him; for us trading goes on as soon as volume is back. |
| SKIP-3 Do not trade a range as if each touch were a breakout | differs | no entry on a break `ar-strategy.ts:3154-3171`; sideways `:4845`; chop `hourChop` `:4771` | A break is never traded; nothing is traded while the 4-hour chart is sideways, or when the last hour was both narrow **and** slow | The main point is the same. But he sees chop in price itself: overlapping candles, small breakouts that fail, no clear edges. We need low volume as well, so a narrow hour with normal volume passes while the 4-hour trend stands (F-043). In his stretch of 22 July 2026 volume was not low (measured). Trading the edges of a clean range is F-008. |
| SKIP-4 Example: not in the middle of the HVL/pTrans zone | unclear | none | A level of yesterday inside such a zone is traded like any other | Written in one day's plan, never said. Missing: how wide the zone is and when it counts as resolved. |
| SKIP-5 Example: careful in a holiday week | unclear | none; only the volume floor reacts | No calendar is read | One week, no list of days. Missing: which days, smaller size or none. |
| SKIP-6 A chart pattern alone is no reason | matches | `ar-strategy.ts:3615-3622`, `decide` `:6175` | A level and the footprint are both needed | Same rule; no pattern is read at all. |
| SKIP-7 Few trades | matches | no daily maximum; at most 3 per level, side and day, `legTrades: 3` `ar-strategy.ts:3164`, `:4597` | 12 trades in 179 recorded sessions (one session is one future on one day), so most days have none | Same result, and he sets no hard maximum either. Those are also the days on which the preset was chosen. |
| SKIP-8 No plan, no trade | differs | `ar-strategy.ts:3064`, `:3151`; end of day only by `windowEnd` | Any known level counts all day; reaching a target or leaving the area ends nothing | When price leaves the planned area, or the last goal is reached, he is done for the day; we go on to the next level (F-003). A new plan during the session we do not make either: the levels are fixed at the open. |
| SKIP-9 Stay out after a very large overnight move | unclear | none; nearest `hourChop` `ar-strategy.ts:4771` | The size of the night or of the opening gap is not read | Missing: how large is very large, whether the night alone is enough, a measure for the chop after it. NSE futures have no Asian or London session; here it could only be the opening gap. |
| SKIP-10 Examples: which test of a range edge he sells | unclear | `legTrades: 3`, `ar-strategy.ts:3164` | Every test of a level counts the same, up to 3 trades | One day, and his two halves do not fit together. Missing: when a second test is skipped, and whether 100 points is a minimum. |
| SKIP-11 Spring 2026: distrust the first move at the open | unclear | first candle skipped `ar-strategy.ts:5188`, `:2904` | Earliest entry 09:30 at yesterday's levels, about 09:35 at gamma levels | His view of six weeks, not a permanent rule. Missing: how long to wait. As in his later example, we buy after a strong first push only once sellers have come back and failed. |
| SKIP-12 Not against a move only because it has gone far | matches | `gammaEnvCheck` `ar-strategy.ts:4828`, `counterCheck` `:4929` | Against the 4-hour trend a trade needs a level, a failed push and a turn as well | Distance alone never opens a trade, the same rule. Distance is, though, what lifts our ban on trades against the trend (F-010). |
| SKIP-13 Leave a wicky range without clear edges alone | unclear | none | Wicks and the clearness of edges are not read | Judged by eye on finished days. Missing: a measure for a large wick and a clear edge. |
| SKIP-14 No short where the plan looks for a bounce | differs | one level `ar-strategy.ts:3154-3171`; separate runs `:2131-2150`; `sessionTarget` `:5090` | At one level the same: a short only after a close below its band and a failed return. But gamma levels and yesterday's levels do not know of each other | He does not sell inside an area where he expects a rise. We can sell at one of yesterday's levels while price stands in the zone of a put wall or another key gamma level (F-044). One example, put as a rule after he had broken it. |
| SKIP-15 Examples: candles too large for his stop | unclear | none; no largest stop | The stop goes behind the push, however far | Three days of April 2025. Missing: the candle size at which he stays out. His newer answer is a smaller size (RISK-2). |
| SKIP-16 Examples: around scheduled news | unclear | none; no news and no calendar | Trades through every release | Single days and two lessons after losses, no rule. Missing: which news, how long before and after. His lesson "look first whether news is due" we do not follow in any form. |
| SKIP-17 Six warning signs, pass at two or three | missing | see the table below | No sign is counted | Two of his signs refuse a trade by themselves for us, the others are read partly or not at all (F-043). He gives no measure for any of them. |
| SKIP-18 Against an expansion only with three things | differs | `counterCheck` `ar-strategy.ts:4929-4953`; `gammaCounter: 'extremes'`, `counterMove: 1` | At the HVL always; at other levels once the day has moved as far as an average one-sided day | The second (an extended day) and the third (a failure) we have in our own form, except that the HVL needs no extended day. The first, an extreme of a **higher timeframe**, we do not check: also a thin spot in the middle of yesterday's profile passes, only yesterday's busiest price is refused (`:4938`) (F-010). |
| SKIP-19 Example: not at all-time highs | unclear | none; a long with no level ahead is refused, `ar-strategy.ts:3798` | All-time highs are not known | A preference of one day in 2024 that he did not keep. Too thin for a program. |

**The six warning signs of SKIP-17, one by one**

| # | His sign | Do we have something like it? |
|---|---|---|
| 1 | Several failed breakouts in a row | No. Nothing counts them. |
| 2 | Structure overlaps without expansion | Partly. Overlapping swings on the 4-hour chart refuse every trade (`ar.ts:1097`, `ar-strategy.ts:4845`). On the 5-minute chart only an hour that is narrow **and** slow does (`:4771`). Overlap of candles was measured once and left out (`ar.ts:1199`). |
| 3 | Price keeps returning to value | No. Today's value area is not read (F-013). |
| 4 | Higher timeframes do not agree | Partly. Only the 4-hour decides; for a trade at a level the 1-hour is not compared and the 15-minute is not read. A read of several timeframes exists and is off (`mtfBias`). Tested on this preset, it refused 8 of 12 trades, 7 of them winners (spec, "Multi-timeframe bias"). |
| 5 | No clean location | Yes, and like him one "no" is enough: without a level there is no trade. But the middle of yesterday's value counts as a place too (F-014). |
| 6 | He cannot say how the move would continue | No. Nearest: a trade without a level at least 2R ahead is refused (`:3798`, `:3805`). |

### Ours, not his (SKIP)

- **Volume against the usual for the time of day** (`minVolume: 1`). F-009. In a contract's first days it only warns (`ar-strategy.ts:5980`).
- **Chop needs low volume too** (`chopVolume: 0.8`), and its numbers are ours (`compress: 0.6`). F-043. While the volume floor above is on, this test can refuse something new only on days when volume cannot be compared.
- **Three trades per level, side and day** (`legTrades: 3`). No row: he names no number.

## Risk and daily limits (RISK)

Checked 2026-12-24.

Words used here: a **prop firm** lets people trade its accounts after a paid test, the **evaluation**; a passed one is a **funded account**, and a **payout** is profit taken out of it. **Tilt** is trading out of anger or frustration.
A **lot** is the smallest number of contracts an NSE future can be traded in. All his amounts belong to his own accounts, and he says himself that they cannot be copied.

**Many of these rules are about a person or about the business with prop firms.** A program has no tilt, so those rows say "not testable here", with the part that software could hold, if there is one.

**What ends his day, and what ends ours:**

| What can end the day | He | Our paper trader | Real orders (built, switched off) |
|---|---|---|---|
| Losses | Two (RISK-14) | Nothing | A limit for losses in a row, and one for trades a day |
| Money lost | A limit set every morning, no amount named (RISK-5) | Nothing | A daily loss limit that closes everything and stops the day |
| The planned target is reached | Done for the day (RISK-30) | Nothing | Nothing found |
| Clock | About 1.5 hours after the open (RISK-15) | No entry after 15:15, all closed at the 15:25 price | A time for the last entry and one for closing everything |
| Size | Changes with candle size and execution (RISK-2) | Always the same number of lots, 1 by default | Lots per trade, and a largest risk per trade: a riskier trade is skipped |

The last column is read from the page where these limits are shown and edited (`components/ar-live-limits.tsx:9-33`), not from the order code. They act on real orders only, never on a paper trade. A paper trade is refused for four reasons only: it was confirmed before
the start, it was confirmed before a change of settings, trading is switched off, or a trade from before such a change is still open (`ar-trader/core.ts:431-438`).

| Rule | Status | Our code and setting | What the base preset does | The difference in one sentence |
|---|---|---|---|---|
| RISK-1 Hard loss limits, stop when decisions get worse | missing | none in `ar-strategy.ts`; `ar-trader/core.ts:431-438`, `trader.ts:229-232` | Goes on all day, whatever was lost | He always has hard limits; for paper trades we have none, neither a number of losses (F-045) nor an amount (F-046). Limits exist only for real orders, which are switched off. Decisions that get worse are a person's problem. |
| RISK-2 Cut the size when execution slips; smaller when candles are large | differs | `lots: 1` `ar-trader/store.ts:65`, used at `trader.ts:491`, `core.ts:455-456` | The same number of lots on every trade | Never larger after a loss is the same. But he goes smaller when candles are large (in February 2026 from his usual 10 micros to 3 to 5), while ours never changes (F-047). With one lot, smaller can only mean no trade. He gives no candle size at which he cuts. Slipping execution does not apply to a program. How long to stay small is **not settled**: one to two weeks ([15:33](https://www.youtube.com/watch?v=kcxlD8aeyIY&t=933s)) or a few weeks ([19:33](https://www.youtube.com/watch?v=kcxlD8aeyIY&t=1173s)), both in one video. |
| RISK-3 Examples: stop once the day is good | unclear | none | A good day ends nothing | Having no daily profit target is the same. That he stops on a good day is seen in 47 videos, mostly for the sake of a payout, and never as a rule. Missing: when a day is good enough. A planned price target that ends the day is RISK-30. |
| RISK-4 Size and first stop seen in real trades | unclear | `core.ts:456`; the capital of ₹5,00,000 (`store.ts:65`) is shown and never used for size or stop | One lot; the rupees at risk follow from the stop distance and the lot size of each future | Missing: the arithmetic. He names three parts, candle size, execution and distance to the stop (the last only on a slide), and no amount or percentage in any video. Ours looks at none of the three (F-047). |
| RISK-5 Set the loss limit where you can still walk away | not testable here | none | – | How a person finds the amount; he refuses to name it for others. What software can hold is the limit itself, fixed before the session, and our paper trader has none (F-046). |
| RISK-6 Every stop condition has a trigger and an action | differs | `windowEnd: 915`, `flatAt: 922`, `ar-strategy.ts:2799`; `legTrades: 3` `:3164` | One of his four triggers exists, the clock, together with what happens to open trades | The clock ends our day much later than his (F-001). Missing are the loss limit (F-046) and the number of trades or losses (F-045); three trades per level and side is no limit for the day. Warning behaviour does not apply to a program. |
| RISK-7 Tilt shows in behaviour | not testable here | – | – | A program has no tilt. His three signs cannot happen in ours: a trade that misses a criterion is refused, the size never grows after losses, and the stop is always carried out. |
| RISK-8 Grade the execution, not the result | not testable here | each trade is stored with its checklist, events and settings, `core.ts:282-348` | – | A person's exercise; by his grades a program only makes A trades. Not settled in one of his talks: a forced trade is a B ([4:17:19](https://www.youtube.com/watch?v=PkzTQ2_0vpw&t=15439s)) or, in chop, a C ([4:17:34](https://www.youtube.com/watch?v=PkzTQ2_0vpw&t=15454s)). |
| RISK-9 Make the limit harder to break than to follow | not testable here | – | – | About a person who is tempted to go on. On paper there is no limit yet that could be broken (F-046). For real orders, loosening a limit stops new trades until the day is approved again (`ar-live-limits.tsx`). |
| RISK-10 Funded account and competition | not testable here | – | – | Two kinds of account we do not have. |
| RISK-11 Examples: done after one or two losses | unclear | none | Goes on after any loss | Decisions for single days. Missing: whether the number or the amount decided. His later rule is RISK-14. |
| RISK-12 Example: the rest of an account on one news trade | not testable here | – | – | One gamble with the rest of a paid-out account, not a method. |
| RISK-13 Example: cap how much profit may be given back | unclear | none | Not limited | Two days that differ, a part of the profit against all of it. Missing: the share or amount. |
| RISK-14 His own limit: stop after two losses | missing | none; nearest `legTrades: 3` `ar-strategy.ts:3164`, `:4597` | After two losses the next confirmed trade is taken, even at the same level | A hard rule for himself, which he says cannot be copied (F-045). The rule says only "two losses", his reasoning points to two in a row. An outside source, his own words on another channel, says [in a row](https://www.youtube.com/watch?v=PL7LKUsCgIQ&t=2797s). |
| RISK-15 His own cut-off, 11:00 New York | differs | `windowEnd: 915`, `ar-strategy.ts:3626` | Entries until 15:15, six hours after the open | He stops about 1.5 hours after the open, because his trades get worse and the market usually goes sideways then (F-001). The first reason is about him, the second about NQ; whether NSE does the same we do not know. Whether he closes an open trade then he does not say. |
| RISK-16 Examples: the loss at which a day should end | unclear | none | Not limited | $500, $650 per account, more than 10% and once $100, each for one day or one small account. Missing: how such an amount is found and whether open losses count (F-046). |
| RISK-17 His resolutions after a losing month | not testable here | – | – | About his accounts. Nearest in ours: every live preset books its own copy of the same trade, see below. |
| RISK-18 Pay for evaluations out of payouts | not testable here | – | – | Business with prop firms. |
| RISK-19 Judge by money paid in and paid out | not testable here | – | – | Business with prop firms. |
| RISK-20 Examples: when he asks for a payout | not testable here | – | – | Business with prop firms. |
| RISK-21 Example: a wrong order type, against himself | not testable here | one book per preset, `trader.ts:447-472` | One preset cannot be long and short in the same future | One accident. With several presets live, their paper books can stand against each other in one future; by the text on the page, real orders follow only one preset. |
| RISK-22 Winning days larger than losing days | unclear | `targetR: 2.2` | A planned win is 2.2 times the planned loss, and no day is ended early for a small profit | Missing: how much larger, and a limit for the losing day (F-046). His example, stopping at $200 while risking $500, cannot happen here, but a day with several losses can be larger than any win. |
| RISK-23 Do not trade to keep a streak alive | not testable here | – | – | A program does not know yesterday's result; neither size nor rules depend on it. |
| RISK-24 Prop accounts may not trade at the 2% line | not testable here | – | – | A rule of some firms, told once in April 2025. |
| RISK-25 Example: when the order software fails, close and stop | unclear | reconnect after 60 seconds of silence `ar-trader/main.ts:276`; missing minutes `trader.ts:399` | Reconnects and goes on; candles without recorded ticks confirm nothing, an open paper trade stays open | One day. Missing: whether he would close at a loss too. How real orders behave was not looked at. |
| RISK-26 Example: one contract a day after passing | not testable here | – | – | A condition of one firm. |
| RISK-27 Know how the loss limit moves | not testable here | – | – | Only for prop accounts. |
| RISK-28 Review the last 20 to 30 sessions | not testable here | `/ar-auto` lists every trade by session, preset and period (`lib/tv/ar-review.ts`) | – | A person's review; the records for it exist. Days with too large a size or trades outside the plan do not occur in a program. |
| RISK-29 Journal what happened step by step | not testable here | events, checklist and settings per trade, `core.ts:282-348` | Written down by the software for every booked trade | A person's exercise. What he wants noted, the order of events and why the trade was taken, is stored; the feelings he leaves out are not there either. |
| RISK-30 One plan, one target, then the day is over | differs | none; the next touch counts again, `ar-strategy.ts:3154`, `:4597` | A trade that reaches its target ends nothing, the next setup is taken | He is done when the planned target is reached; we go on until 15:15 (F-003). His normal process by his words, though on 28 April 2026 he took two more trades after it. That one loss does not end the day is the same. |
| RISK-31 Always keep one funded account | not testable here | – | – | Business with prop firms. |
| RISK-32 The order of learning | not testable here | – | – | A study plan, nothing to program. |
| RISK-33 Example: the "$500 into $10k" account | not testable here | – | – | The story of one account; he draws no rule from it. |
| RISK-34 Prop evaluations: full size in one or two trades | not testable here | – | – | Only for prop firm tests, and he warns most people off. |
| RISK-35 Scale only after surviving | not testable here | lots are changed by hand, 1 to 10, `app/api/chart/ar-auto/control/route.ts:24` | One lot until someone changes it | A decision of the person who runs the program. He gives no number of trades or days; nothing in ours checks a condition before the lots go up. |

### Ours, not his (RISK)

- **One lot in every future, whatever the risk** (`store.ts:65`, `core.ts:455-456`). The lot size and the stop distance decide how many rupees are at stake, and nobody compares that with anything. F-047.
- **Up to twelve positions at once.** Each future has its own book, and nothing on paper limits the total. Our own notes say that SBIN and AXISBANK move with BANKNIFTY, so several books can take the same bet (`ar-trader/README.md`, "Five more futures").
  He watches one market, sometimes two. No row: he says nothing about several markets that move together. A daily limit (F-045, F-046) would count across all of them.
- **Each live preset takes the same trade again in its own book** (`trader.ts:246-271`). Meant for comparing presets. No row.
- **Settings can change in the middle of the session.** They are read again every 10 seconds, and the next setup follows the new ones (`trader.ts:334-343`); a trade already open keeps its own. He makes no new plan during a session (SKIP-8). No row: this is up to the
  person who runs it, not to the strategy.

## Chart settings and tools (CHART)

Checked 2026-12-24.

Words used here: a **footprint** shows, for each price row inside a candle, how much was bought and how much was sold; **delta** is bought minus sold; **VWAP** is the average price of the day, weighted by volume.

**His settings against ours:**

| | He, on MNQ | We |
|---|---|---|
| Candles for the footprint | 5 minutes to judge, 1 minute for the click | 5 minutes for both (`CANDLE_SECS`, `ar-trader/core.ts:40`) |
| Height of a price row | About 1 point on 5 minutes, only measured; he never mentions it. With candles of 40 to 60 points, as he names them for early 2026, that is 40 to 60 rows (worked out) | An average candle is cut into at most 14 rows, rounded up to a round number, so 7 to 14; fixed at the start of the day (`autoStep`, `footprint.ts:49`) |
| Imbalance | 400% on his own footprint; on Deepcharts 300%, then 400% | 300% (`stackRatio: 3`) |
| Smallest row | 10 contracts (September 2025) | None |
| Rows in a stack | 3, no gap | 3, no gap |
| A zero on the other side | Counts on ATAS, does not on Deepcharts; he does not explain it | Counts, as if one unit had traded there (`stacked-imbalance.ts:33`) |
| How long a stack stays | Drawn until price touches it | Until price has traded through all of it (`stacked-imbalance.ts:130-140`) |
| Big trade | From 150 (1 minute) and 250 (5 minutes) | Not read. The switched-off continuation entry takes 20 times the usual volume of one feed update, about one second |
| Options for gamma | QQQ, today's expiry | Each future's own options, the nearest expiry (F-022) |
| Option strike to futures price | One factor for the whole day, rounded to 5 points; only worked out | Future ÷ spot, new with every reading (`gex-nse.ts:150`), not rounded |

| Rule | Status | Our code and setting | What the base preset does | The difference in one sentence |
|---|---|---|---|---|
| CHART-1 Footprint, 1 or 5 minutes | differs | `CANDLE_SECS` `ar-trader/core.ts:40`; `autoStep` `footprint.ts:49`, called at `trader.ts:193` | Judges and enters on 5-minute candles | He typically clicks on the 1-minute chart (F-029). Our rows are several times taller, compared with the candle, so three of them in a row are a much larger piece of it (added to F-031). He never says how high a row should be, so that part is unclear. |
| CHART-2 Gamma source | differs | `nseLevels` `gex-nse.ts:111`; `gammaScope: 'nearest'`; conversion `gex-nse.ts:150`, `gamma-history.ts:223` | The nearest expiry of each future's own options, a new reading every 15 minutes | He uses today's expiry on nearly every screen; ours is same-day only when an option happens to expire that day (F-022). The conversion is the same idea. His factor stands still all day, ours follows the market, so our level moves a little with the gap between future and spot. That his is fixed is only worked out on three days, so there is no row. |
| CHART-3 Bubbles and other overlays | unclear | big trades `ar-strategy.ts:2396-2397`; VWAP `:2739-2746`, `gammaVwapSide` and `sessionVwapSide` `'off'` | None of them is read | He states no rule for the overlays. Missing: when VWAP or resting orders decide anything. That a bubble gives no direction is the same (FLOW-17). His uses of big trades: failure F-026, entry F-042, trailing F-039. The setting that refuses trades on the wrong side of VWAP is our own idea; we found no test result for it. |
| CHART-4 Big-trade filter | built, off | `contBigX: 20` `ar-strategy.ts:1201`, `bigTradesByCandle` `:2064`; bubbles on the chart `bigtrades.ts:57` | No big trade is read | His filters are fixed numbers for MNQ and NQ and need other values for each NSE future. Ours exists only inside the switched-off continuation entry and measures against the usual volume; tested there, it added no trade in 35 sessions (F-042). Our feed cannot show single orders, only the volume of about one second. |
| CHART-5 Every chart answers one question | differs | previous session `ar-strategy.ts:5043`; VWAP from the open `:2739-2746`, used by nothing in force | Reads one profile, the finished previous session, and the 5-minute footprint | The layout is a person's. Behind it stand five questions; today's running profile (F-013), the week and 30 days (F-012), where value moves (ENV-6) and the 1-minute chart (F-029) are not in force. VWAP starts anew at the open for both of us; the bands around his are not said and have no rule. |
| CHART-6 Clean charts, no CVD | differs | `rangeRead` `ar-strategy.ts:4022-4037` | No CVD indicator is read, but delta is added up over all candles from the touch to the low, and again after it | He prefers to work without a running total of delta (CVD); our confirmation is a small one that starts at the touch. He says that it works for others, so this is a preference and no ban. The effect is described in F-028 and F-027. |
| CHART-7 His NQ Volatility Range indicator | not testable here | `avrUnits` `ar.ts:157`, `AVR_LEVELS` `:168`; NSE `hasAsia: false` `ar.ts:84` | Not used | Needs an Asian session. **Our NQ copy follows an older measurement** and does not fit the newer one: it counts the zones from the near end of the Asia range instead of the far one, and its unit keeps growing above a daily ATR of 420. At his ATR of 680.84 (22 July 2026) it gives ≈82 points instead of 63. No effect on NSE trades. |
| CHART-8 His ATAS footprint settings | differs | `stackRatio: 3`; `stacked-imbalance.ts:33`; 3 rows `core.ts:230` | 3 to 1, no smallest row | Diagonal reading, three rows and counting zeros are the same. The ratio, the smallest row (F-031) and how long a stack stays valid (added to F-015) are not. Settings of September 2025. |
| CHART-9 His free session-range indicator | not testable here | none | Not used | Built on Asia, London and New York; NSE has one session. A tool and not a trading rule, he says, and since February 2026 he prefers the newer one (CHART-7). |
| CHART-10 Shown only: entry-and-target labels, trend table | unclear | none | – | Missing: what the labels measure and what AMRP is; he never explains them. |
| CHART-11 The delta row "Δ NT" | unclear | `tick-footprint.ts:173-181` | Delta counts contracts: bought minus sold, over all rows of the candle | Missing: he never says what NT stands for. An outside source, the maker of the software, says it counts [trades, not contracts](https://www.deepcharts.com/helpcenter/article/deep-stats). Our feed brings about one update a second, so trades could not be counted. His figures for a turn cannot be compared with ours one to one. |
| CHART-12 Table of bullish and bearish timeframes | built, off | `mtfBias: 'off'` `ar-strategy.ts:1258`, `mtf-sentiment.ts` | Not read | A side tool of February 2025, last seen in July 2025. Built as he describes it, not as his script works. Tested on this preset, 167 sessions: refusing trades against it left 4 of 12 trades, +₹9,505 instead of +₹29,231; 7 of the 8 refused ones had won (spec, "Multi-timeframe bias"). On NSE the weekly row never has enough candles. His own trades did not follow it either (CHART-10). |

### Ours, not his (CHART)

- **7 to 14 rows per average candle** (`footprint.ts:49`). It decides what counts as a stack and where the thin spot of a candle lies. In F-031.
- **Bubbles on the chart** use one number for all timeframes (500 units, trades within one second added up, `bigtrades.ts:57`). Only drawn, no effect on trades, so there is no row.
- **The two VWAP settings** (`gammaVwapSide`, `sessionVwapSide`), off. No effect, no row.
