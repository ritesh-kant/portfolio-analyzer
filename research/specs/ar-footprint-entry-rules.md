# AR footprint entry: his steps as exact rules

**Status: N1 to N8 approved 2027-01-01. Built as `flowRule: 'footprint'` in the branch `feat/ar-footprint-entry`, off by default, not merged, can't be
made live. Replayed once: version A is not worth switching on, version B has too few trades to judge. See "Result of the test".**

Why: the TCS short of 2027-01-01 was sold at 2507.60 although price had not moved down. Our live rule (`flowRule: 'range'`) counts volume
only. This document writes down what he checks on the footprint before he enters, precisely enough to build.

**How to read it**

- **HIS** = he says or shows it; the link goes to the moment.
- **OURS** = he gives no number, so we had to choose one. These are the ones to approve (N1 to N8, table below).
- **AS TODAY** = already in the live system, not changed here.

Everything is written for a **short** at a level that price reaches from below. A long is the mirror image.

**Not changed:** which levels count, the trend check, the trading hours, the target, the exits, the charges.

## Words

| Word | Meaning |
|---|---|
| Band | The level plus and minus half an average 5-minute candle (AS TODAY, `gammaBand` 0.5 × ATR) |
| Lot | One futures contract |
| Net buying / selling | Volume where the buyer was the aggressive side minus volume where the seller was, or the reverse ("delta") |
| Push | The buyers' current attempt at the level, from its start up to its highest price |
| Turn | The sellers take over **and** price goes their way |
| Normal candle | The median volume of this future's 5-minute candles over the last 20 sessions, without each contract's last 5 sessions up to expiry, when rollover trades inflate the volume. Counted from the contract's own candle history, at least 5 sessions |
| Gap | The distance between the best buy and sell quote |

## The rules

### 0. Can this future be read by the minute? (OURS, N8)

Only futures where the median 1-minute candle has at least **10 lots** and the median gap is at most **half** an average 1-minute candle.

Measured over the recorded sessions of 30 Nov to 31 Dec 2026 (sizes only, no profit looked at):

| Future | Lots per minute | Gap ÷ average 1-minute candle | Readable |
|---|---|---|---|
| NIFTY | 65 | 0.32 | yes |
| HDFCBANK | 34 | 0.38 | yes |
| INFY | 31 | 0.38 | yes |
| RELIANCE | 30 | 0.40 | yes |
| BANKNIFTY | 23 | 0.34 | yes |
| TCS | 18 | 0.49 | yes, just |
| ICICIBANK | 13 | 0.48 | yes, just |
| SBIN | 14 | 0.61 | no |
| AXISBANK | 9 | 0.66 | no |
| BHARTIARTL | 9 | 0.60 | no |
| HINDALCO | 8 | 0.62 | no |
| DIVISLAB | 6 | 0.69 | no |

### 1. Price is at a planned level (HIS, always)

Price trades inside the band of a level that was known before price got there. Away from a level the footprint is
[ignored](https://www.youtube.com/watch?v=KYzWjSurVqE&t=803s). AS TODAY.

### 2. Enough is being traded (HIS the idea, OURS the number, N1)

The last **closed** 5-minute candle traded at least **half a normal candle**.

- He usually stays out [below 20,000 contracts per 5-minute candle](https://www.youtube.com/watch?v=A9EfGw52UvI&t=992s). That is for MNQ.
- "Half" is worked out by us: in his [replayed short](https://www.youtube.com/watch?v=Y8CtNKWtu0o&t=684s) the candles at the level traded 35,000 to 39,000, so his limit is about half of that.
- A new contract uses the old contract's figures, so the check also works right after expiry. **Today's check does not:** see "Found on the way".

### 3. The buyers really pushed, and did it at the top

**Start of the push (OURS, N2):** the first 1-minute candle in the band after at least **3** traded 1-minute candles in a row completely
outside it. Each push must [fail by itself](https://www.youtube.com/watch?v=CG5Lf8MGjt0&t=762s) (HIS); how pushes are separated he only describes.

All three must be true for the push, measured from its start to its highest price:

| | Rule | Source |
|---|---|---|
| 3a | It traded at least **half a normal candle** | HIS: without heavy participation [it isn't absorption](https://www.youtube.com/watch?v=bXNlCwsit80&t=454s). OURS: the number (N1 again) |
| 3b | The top **third** of its price range holds at least **a third** of its volume | HIS: volume should [build at the extreme](https://www.youtube.com/watch?v=A9EfGw52UvI&t=879s). OURS: both thirds (N3, N4) |
| 3c | In that top third, net buying is at least **10%** of the volume there | HIS: [who was at the extreme](https://www.youtube.com/watch?v=Y8CtNKWtu0o&t=539s) is the second question. OURS: 10% (N5) |

### 4. The push failed (HIS, always)

No trade above the push's highest price since. A new high means the buyers are
[still being paid](https://www.youtube.com/watch?v=CG5Lf8MGjt0&t=736s): steps 3 to 5 start again with the new high.

### 5. The turn: sellers step in and get paid (HIS, always)

Checked at the close of each **1-minute** candle. All three must be true at the same close:

| | Rule | Source |
|---|---|---|
| 5a | Net selling since the high is at least **1.0 ×** the push's net buying (if the push had none: any net selling) | HIS: dominance [shifts to the sellers](https://www.youtube.com/watch?v=Y8CtNKWtu0o&t=682s). OURS: 1.0 (N6); today it is 0.25 |
| 5b | The candle closes **below the band** | HIS: sellers [push price out of the location](https://www.youtube.com/watch?v=A9EfGw52UvI&t=783s), and that is his confirmation. The band's width is AS TODAY |
| 5c | This candle closes down and its own net volume is selling | HIS: sellers must be [the ones getting rewarded](https://www.youtube.com/watch?v=KYzWjSurVqE&t=1022s). OURS: reading it on this one candle |

5b is the check that is missing today. One bar of opposing volume without price progress
[is not enough](https://www.youtube.com/watch?v=fzk9MJwAl5Y&t=1830s).

The **first** 1-minute close where 5a to 5c hold decides. If step 2 or 3 is missing at that moment, this push is used up: he
[doesn't chase](https://www.youtube.com/watch?v=CG5Lf8MGjt0&t=968s).

### 6. The entry: two versions, because he uses both

| | Version A: on the turn | Version B: on the pullback |
|---|---|---|
| Rule | Sell at market right after the 1-minute close of step 5 | Wait for the **very next** 1-minute candle. It must trade at least **one gap** above its own open, then back below its open: sell at that moment. No pullback in that candle: no trade |
| Source | HIS: enter once the failing candle has [closed back below the level](https://www.youtube.com/watch?v=CG5Lf8MGjt0&t=200s), a "maybe" | HIS: ["a lot of the time"](https://www.youtube.com/watch?v=CG5Lf8MGjt0&t=387s) the next candle pulls back and he enters as it turns |
| OURS | Waiting for the minute to close. In several real trades he sells inside it | One gap as the size of the pullback (N7). "Below its own open" is read off his replays |
| Called off | – | Price trades back above the level: [he is wrong](https://www.youtube.com/watch?v=CG5Lf8MGjt0&t=404s) |

### 7. The stop (HIS the place, AS TODAY the distance)

[Just beyond the failed push](https://www.youtube.com/watch?v=CG5Lf8MGjt0&t=372s): its highest price plus 0.1 × ATR. The existing check for enough room to
the target stays. Entering later makes the stop wider, so some trades will fail that check.

### 8. What ends the wait

- A 5-minute close above the band: the level is off (AS TODAY).
- 7 five-minute candles without a turn (AS TODAY, and ours: he names no time limit).

### Shown, but never deciding

| | Why not a condition |
|---|---|
| POC (the price row with the most volume) | In the wick it ["can be" a sign](https://www.youtube.com/watch?v=WEHgjZhg5bI&t=611s) of failure. He never makes it a must. Rule 3b covers the idea behind it |
| Stacked imbalances | They show [heavy pressure](https://www.youtube.com/watch?v=WEHgjZhg5bI&t=818s), not who wins |
| Big trades | They show size and [give no direction](https://www.youtube.com/watch?v=KYzWjSurVqE&t=252s) |

## The numbers that are ours

| | Number | Why this one | Looser / stricter |
|---|---|---|---|
| N1 | Half a normal candle (steps 2 and 3a) | His 20,000 is about half of the candles in his own example. 17 to 24% of our recorded candles fall below it | 0.33 / 0.75 |
| N2 | 3 minutes outside the band separate two pushes | In his example of 20 Dec 2026, about 3 bars lie between the second and third push (times read off the chart) | 2 / 5 |
| N3 | The top third is "the extreme" | Our system already uses a third for this elsewhere (`oneCandle`) | half / quarter |
| N4 | A third of the volume in that third | Its fair share: less means trading dried up towards the top. His example: about 42% | 25% / 40% |
| N5 | 10% net buying there | His example: about 12% | 5% / 15% |
| N6 | Sellers take back 1.0 × the buying | His example: 1.3 × when he says one could look for the short, 2.2 × at the close | 0.5 / 1.5 |
| N7 | Pullback of one gap (version B) | Smaller than that is only the quote jumping | – |
| N8 | 10 lots a minute, gap at most half a candle | The 12 futures split by themselves: 0.49 and below, 0.60 and above | – |

Smaller choices that are ours too:

- Everything is decided at the **close** of a 1-minute candle, never inside it (steps 5 and 6).
- Selling is counted from the push's high, and the last minute must itself be net selling (5a, 5c).
- The first close that completes the turn decides; a missing step 2 or 3 uses the push up until there is a new high (step 5).
- The last 5 sessions up to expiry don't count towards a normal candle.

None of these was chosen by looking at profit. N4, N5 and N6 rest on **one** example of his. They were written down after seeing the three
losing trades of 1 January, so refusing those three proves nothing.

## Checked against his own charts

| His short | Do the rules accept it? |
|---|---|
| [22 Jun 2026, replay](https://www.youtube.com/watch?v=Y8CtNKWtu0o&t=684s), level 30,945 | 3b about 42% yes · 3c about 12% yes · 5a 2.2 × yes · 5b **borderline**: it closed at 30,910, about where a band of our width would end. Steps 3b and 3c were counted by us from the rows on screen |
| [19 Nov 2026, entry video](https://www.youtube.com/watch?v=CG5Lf8MGjt0&t=236s), band 27,798 to 27,828 | 5b yes: the 1-minute candle closed at 27,788 and he enters at the next one (version A). 3 and 5a can't be read: no row numbers on screen |
| [19 Nov 2026, real trade](https://www.youtube.com/watch?v=KYzWjSurVqE&t=702s), band 27,502 to 27,517 | **Not covered.** Price came from above and broke through a level that buyers defended. That is another setup (`levelFailure`, off). He also entered inside the running candle, earlier than these rules would |

## The three losing shorts of 1 January

State at the last 1-minute close before our real entry. "Needs" is half a normal candle: 43 lots for SBIN, 46.5 for TCS. **Bold** = the rule says no.
(Before the build these were 40 and 44.5, from the recorded sessions only. No answer in the table changes.)

| | SBIN 13:20 | TCS 14:20 | TCS 14:55 |
|---|---|---|---|
| Minute checked | 13:24 | 14:24 | 14:59 |
| 0 Readable | **no** | yes | yes |
| 2 Last 5-minute candle, lots | 44, yes | **18** | 54, yes |
| 3a Push, lots | **32** | **16** | **16** |
| 3b Share of its volume at the top | **28%** | 44%, yes | 38%, yes |
| 3c Net buying at the top | yes | yes | yes |
| 5a Lots sold back, of lots bought | **5 of 10** | 17 of 16, yes | 21 of 14, yes |
| 5b Closed below the band | **no** | **no** (2498.0, needs below 2497.95) | **no** (2507.6, needs below 2506.04) |
| 5c Selling in the last minute | **no** | **no** | **no** (10 lots net buying) |
| Result | no trade | no trade | no trade |

- **TCS 14:55:** the selling was there (5a), the result was not (5b, 5c). That is what he looks for and what our live rule skips.
- **Later at that level:** TCS never closed a minute below the band before 15:30, so no later trade there either.
- **SBIN without step 0** turned at 13:34, after a second, bigger push. The build shows that the existing room check would have refused it there
  (reward 0.11 × the risk; 2 is needed).

## Found on the way

**Our volume check was off on 1 January.** All three trades carry the note "volume not checked: fewer than 5 earlier days to compare". The check
compares only with days since the last expiry, so it is skipped for about the first 5 sessions of every contract. That day was very quiet: TCS traded
25 lots per median 5-minute candle, against 93 normally. Step 2 closes this hole for the new rule. The live rule has it until someone changes it.

## What can't be copied

- **He reads it live and by eye.** He says himself that discretion remains. These rules are a fixed version of it.
- **Our footprint is partly a guess.** Only 23 to 41% of the volume has a known buyer or seller from the quotes. For the rest we call it buying when price rose.
- **Fewer updates.** The readable futures get about 7 to 19 updates a minute, so a 1-minute candle is coarse next to MNQ.

## What speaks against it

Earlier tries in this direction did worse than today's rule on recorded days (live presets, to 31 Dec 2026, after charges):

| Rule | Trades | Won | Result |
|---|---|---|---|
| `range` (live) | 23 | 23 | +₹81,915 |
| `range2` (price must move, 5-minute close) | 8 | 7 | +₹32,829 |
| `minute` (1-minute candles, enters at the 5-minute close) | 24 | 10 | +₹2,341 |

The live presets were tuned on many of these days, so the first row is flattered. `minute` failed because a short pause counted as a failed push. Steps
2, 3a to 3c, 5a and 5b are meant to prevent that. Whether they do is not known. Expect **few** trades.

## The test, as locked before the run

1. Built as a new rule, off by default, in a separate copy. The live trader is not touched.
2. Versions A and B are replayed once each against `range` on all recorded sessions. No number is changed after seeing a result.
3. Reported: trades, winners, rupees after charges, the median and the result without the best trade. Days after 1 January 2027 separately.
4. The old days can only **reject** it. Worse than `range` there is expected and not final; losing money after charges rejects that version.
5. Switching it on needs new days: at least 30 trades on days recorded after the build (our number), positive after charges, also without the best trade.

## Result of the test (run 2027-01-01)

251 sessions of 12 futures, 30 Nov to 31 Dec 2026, after charges. "Live presets" = the six live ones, a trade taken by several counted once. "Usual base" =
`imb_fixedR_against4h`, which watches the most levels.

| | Trades | Won | Result | Median trade | Without the best trade |
|---|---|---|---|---|---|
| Live presets, `range` (today) | 23 | 23 | +₹81,915 | +₹2,498 | +₹68,013 |
| Live presets, **version A** | 11 | 7 | +₹3,901 | +₹609 | +₹168 |
| Live presets, **version B** | 3 | 3 | +₹4,511 | +₹1,640 | +₹1,749 |
| Usual base, `range` (today) | 34 | 25 | +₹56,717 | +₹1,502 | +₹44,515 |
| Usual base, **version A** | 23 | 10 | **−₹2,161** | −₹877 | −₹8,051 |
| Usual base, **version B** | 6 | 3 | +₹4,682 | +₹395 | −₹1,496 |

- **Version A: rejected.** It loses on the usual base, and on the live presets one trade carries the result. Filled at the next recorded price instead of the
  minute's close, the live presets make +₹3,218, or −₹515 without the best trade. Step 4 did not say which set of presets decides. This is the stricter reading.
- **Version B: not rejected, not proven.** 3 and 6 trades say nothing either way.
- **`range` is flattered:** its presets were tuned on many of these days. Of its 23 live trades, A also took 3 and B 2.
- **1 January 2027:** `range` lost all 3 (−₹3,105). A and B took none of them. On the usual base, A took one other trade that day and lost ₹767. The rules were
  written from this day, so it proves nothing.

**Why so few trades** (live presets, the 7 readable futures, version A): the turns that were refused had a push that was too small (818), traded too little near the
extreme (460) or came in a quiet market (437). Only 32 failed on net buying at the extreme, and about 110 more on the trend or the room to the target. These counts
were made after the run and must not be used to change a number without a new test on new days.

**Checks:** with the rule off, all 263 recorded days give the same trades as before. 18 new tests and the 837 existing ones pass. Sessions cut at 323 moments gave
the same trades as the whole day in all 4,522 comparisons, so no later data is used. One trade was recounted from the raw ticks by hand.
The settings screen was type-checked, not opened.

### What the build had to settle (ours)

- The session's first 5-minute candle is never read: today's levels are only built at its close.
- Levels, trend and ATR are those of the last closed 5-minute candle. A trade is followed by the minute for the rest of its entry candle.
- Fewer than 5 earlier sessions: no normal candle, no trade. That covers 30 Nov and 1 Dec 2026 (`range` won 3 trades, ₹6,062, on those days).
- Version B is also called off when price trades above the push's high (step 4).
- The stacked-imbalance condition of some presets is not asked (see "Shown, but never deciding").
- On the chart and in Compare the rule only knows the current contract, so it starts about a week after an expiry. The replay script uses the old contract too.

Run it again on new days:

```bash
node --experimental-strip-types --no-warnings research/video-reviews/reports/footprint-entry/replay.ts --from 2027-01-04
```

It runs in the branch's copy of the project.

## Still open

- The gap in the live volume check: fix it separately or leave it.
