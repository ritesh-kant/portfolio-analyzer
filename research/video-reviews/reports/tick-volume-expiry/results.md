# Too much tick volume before expiry: the cause and what it did (2026-12-30)

**Cause: calendar spreads.** Near expiry traders swap the December contract for January in one order. Each swap raises the day volume of both contracts. It is not a trade at the December
price, so it is in no candle. The feed's volume counter includes it, and our footprint books it as buying or selling by the last price step.

Nothing is wrong with the recorder, the decoder or the candles.

## Evidence

| Check | Result |
|---|---|
| Tick counter against the exchange's own daily volume, 21 to 28 Dec | the same to within 0.4% (SBIN 28 Dec: both 4.88 times the candles) |
| Candles against the 5-minute history loaded later | the same (1.00, twice 0.98 and 0.99) |
| Daily volume minus candles, December against January contract, same day | the same surplus in both, often to the share: SBIN 28 Dec 23,730,000 and 23,730,000; HINDALCO 21 Dec 30,321,200 and 30,321,200; NIFTY 24 Dec 1,715,935 and 1,715,935 |
| Why TCS, HDFCBANK and INFY have none | their lot sizes change from December to January (225 → 250, 650 → 750, 400 → 500). The other nine keep theirs |

NSE does not offer the December–January spread for such contracts:
[Fyers on the October 2026 revision](https://fyers.in/notice-board/revision-in-lot-size-for-stock-derivative-contracts/),
[TradingQnA, naming circular NSE/FAOP/76657](https://tradingqna.com/t/nse-revises-market-lots-for-stock-derivatives-effective-october-28-2026/199164). Read from search summaries; the list of stocks in the circular itself was not checked.

**So it comes back every month.** For the January expiry it can also hit TCS, HDFCBANK and INFY, if their February lots equal the January ones.

## How much was affected

- 47 of the 239 recorded sessions have over 120% of the candle volume in their ticks: one on 17 Dec, 4 on 21 Dec, 6 on 22 Dec, and nine of twelve on each of 23, 24, 28 and 29 Dec.
- From 21 to 29 Dec, 651 of 5,129 candles change from net buying to net selling or back once the spread volume is out.

**Live paper trades** on the nine contracts from 16 to 29 Dec (results before charges):

| Trade | Spread volume in the candles that confirmed it | Same trade without it? |
|---|---|---|
| AXISBANK 16 Dec, +₹1,280 | none | not affected |
| AXISBANK 17 Dec, −₹754 | none | not affected |
| RELIANCE 17 Dec, −₹1,123 | almost none | no side changes |
| SBIN 22 Dec, −₹3,115 | up to 1.1 times | yes, the same |
| **AXISBANK 28 Dec, +₹6,000** | 1.5 to 2.7 times | no: other entries at that level, at 10:10 and 12:30 |
| **BHARTIARTL 29 Dec, −₹668** | up to 1.9 times (6.9 half an hour before) | no trade |

The first three were taken with older settings, so for them only the candles were compared. TCS and HDFCBANK trades are not touched.

## A way to handle it: `dropSpreadVolume` (built, off by default)

Per minute, the ticks may add up to no more than that minute's candle, plus what the minute before left unused. The trades the feed showed one by one stay; the largest unseen blocks are cut first.
No number is chosen by us.

**How well it works** (74 clean sessions, spread volume added by us as seen on 21 to 29 Dec; about 3,880 candles):

| Method | Net buying or selling on the right side (one block a minute / three) | Median error, share of volume |
|---|---|---|
| As today | 68% / 74% | 63% / 37% |
| Count only the trades the feed showed | 76% / 76% | 15% / 15% |
| Shrink all unseen volume alike | 84% / 87% | 8% / 6% |
| **Cut the largest blocks first (used)** | **91% / 88%** | **4% / 6%** |

On clean days with nothing added it moves 169 of 8,126 candles by more than 2% of their volume, and 25 change side.

**Replay** (`replay.json`; live version of `imb_fixedR_against4h`, 239 sessions, after charges; the only run made):

| | Trades | Won | Net ₹ | Median ₹ | Net without the best |
|---|---|---|---|---|---|
| Off (today) | 27 | 21 | +58,703 | +1,541 | +45,102 |
| On | 29 | 22 | +61,731 | +1,541 | +48,129 |

- Off: identical in 239 of 239 sessions, on the preset and on the defaults.
- 5 trades added, 3 removed, all from 24 to 29 Dec. The tool's verdict: **not enough trades to tell (8 changed; needs 30)**. The extra ₹3,027 is no reason to use it. The reason is that the volume is not trading in this contract.

## Limits

- Inside a minute the split stays a guess: about one candle in ten still has the wrong side.
- The forming minute is left as it is, on the chart and in the strategy run, since its candle can be behind the ticks.
- No independent review of this code was done.
- The review chart on /ar-auto still draws the raw ticks.
- The live trader does not have this code. It would need a merge, a push, a deploy and the user's choice.
- Conclusions of earlier replays that rest on 21 to 29 Dec carry this error, also those on `rangeAside` and `valueWeeks`. On clean dates nothing changes.

Tests: `lib/tv/tick-spread-volume.test.mjs`. AR and phone tests: 574 pass, 7 skipped, none fail; the other chart tests: 255 pass. Type check clean. Seen on the settings screen, with the same replay result; nothing saved.
