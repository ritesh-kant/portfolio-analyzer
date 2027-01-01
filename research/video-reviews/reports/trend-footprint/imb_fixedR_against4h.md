# Trend + footprint rule on `imb_fixedR_against4h`

Run 2027-01-01 on the preset as saved that day. Nothing was switched on or changed.

## How the numbers are made

1. Recorded sessions of 12 NSE futures, 30 Nov 2026 to 1 Jan 2027 (263 sessions): every price update with its volume, saved on those days.
2. The preset's own code runs through each day, candle by candle, and takes its trades. One lot each.
3. Result = price difference × lot size − charges (brokerage, taxes and one tick of slippage).
4. The same days run again with the extra rule. Example: TCS short, 1 Jan 15:00: sold 2507.60, stopped 2509.14 = −1.54 × 250 = −₹385, charges ₹452, result −₹837.

**The rule:** once the preset's turn has shown, keep checking every 5-minute candle. Enter only when the 4-hour trend points the trade's way and that candle has both its
net volume (buys minus sells) and its price going the trade's way. A new high or low of the push starts over. The preset's own waiting limit ends it.

## Result

| | Trades | Won | Before charges | Charges | Result |
|---|---|---|---|---|---|
| Preset as it is, to 31 Dec | 34 | 25 | +₹76,836 | −₹20,119 | **+₹56,717** |
| With the rule, to 31 Dec | 23 | 12 | +₹27,930 | −₹12,669 | **+₹15,261** |
| Only removing trades, adding none, to 31 Dec | 17 | 11 | +₹30,332 | −₹10,285 | **+₹20,048** |
| Preset as it is, 1 Jan | 4 | 0 | −₹4,043 | −₹2,684 | **−₹6,727** |
| With the rule, 1 Jan | 3 | 0 | −₹3,678 | −₹2,233 | **−₹5,911** |

The preset was tuned on many of these days, so its own result is flattered. Two skipped winners (RELIANCE 3 Dec, SBIN 30 Dec, ₹4,222 together) did meet the rule.
They were lost because the system was still watching an earlier level.

## Every trade of the preset

Time = entry. Net volume and price move are those of the 5-minute candle before the entry.

| Day | Time | Future | Side | Entry | Exit | Result | Net volume (lots) | Price move | With 4h trend | With the rule |
|---|---|---|---|---|---|---|---|---|---|---|
| 11-30 | 10:45 | TCS | long | 2582.3 | 2589.82 (target) | +₹1,270 | +4 | +0.6 | yes | taken |
| 11-30 | 14:50 | BANKNIFTY | long | 64211 | 64325.80 (time) | +₹2,294 | +54 | +85 | yes | taken |
| 12-03 | 14:15 | RELIANCE | short | 1348.6 | 1344.62 (target) | +₹1,462 | -45 | -1 | yes | skipped |
| 12-04 | 11:30 | RELIANCE | short | 1353.4 | 1345.27 (target) | +₹3,535 | -106 | -1.8 | yes | taken |
| 12-07 | 11:20 | RELIANCE | short | 1348.6 | 1342.50 (time) | +₹2,522 | -348 | -3.4 | yes | taken |
| 12-08 | 12:10 | TCS | short | 2688.5 | 2686.10 (time) | +₹106 | -52 | -1.3 | no | skipped |
| 12-09 | 12:35 | TCS | long | 2714.5 | 2723.30 (target) | +₹1,541 | +1 | -0.6 | yes | skipped |
| 12-09 | 12:50 | TCS | long | 2722.7 | 2742.91 (target) | +₹4,107 | +75 | -0.6 | yes | skipped |
| 12-09 | 15:05 | INFY | long | 1256.2 | 1257.60 (time) | +₹148 | +201 | +2.3 | yes | taken |
| 12-10 | 12:10 | RELIANCE | short | 1315.6 | 1309.17 (target) | +₹2,695 | -38 | -0.9 | yes | taken |
| 12-11 | 14:40 | ICICIBANK | long | 1678.6 | 1682.30 (target) | +₹1,738 | +32 | +0 | yes | skipped |
| 12-14 | 12:25 | NIFTY | long | 25885 | 25946.45 (target) | +₹2,981 | +332 | +1 | yes | taken |
| 12-18 | 10:00 | TCS | long | 2498.7 | 2522.35 (target) | +₹4,909 | +66 | -0.3 | yes | skipped |
| 12-18 | 12:00 | BHARTIARTL | long | 2009.3 | 2018.50 (time) | +₹3,686 | +57 | +1.1 | no | skipped |
| 12-21 | 10:25 | HDFCBANK | long | 873.35 | 875.55 (target) | +₹995 | +941 | -0.25 | yes | skipped |
| 12-21 | 14:30 | TCS | long | 2509.5 | 2511.50 (time) | +₹38 | +4 | -1.3 | yes | skipped |
| 12-22 | 11:20 | TCS | long | 2509.2 | 2514.80 (target) | +₹848 | +33 | -1.1 | yes | skipped |
| 12-22 | 14:00 | SBIN | short | 1075.1 | 1079.25 (stop) | −₹3,768 | -38 | -3.1 | yes | taken |
| 12-23 | 11:10 | TCS | long | 2504 | 2509.89 (target) | +₹913 | +85 | -1.3 | yes | skipped |
| 12-23 | 13:20 | TCS | long | 2505.4 | 2499.05 (stop) | −₹1,840 | +36 | +0.7 | yes | taken |
| 12-24 | 14:20 | NIFTY | long | 25332.1 | 25325.00 (time) | −₹1,453 | +329 | +12.1 | no | skipped |
| 12-28 | 10:15 | AXISBANK | long | 1381.3 | 1390.65 (target) | +₹5,177 | +305 | +2.5 | no | skipped |
| 12-28 | 11:35 | HINDALCO | short | 911.55 | 913.63 (stop) | −₹1,933 | -85 | -1.2 | yes | taken |
| 12-28 | 12:35 | AXISBANK | long | 1382.8 | 1393.90 (target) | +₹6,274 | +472 | +0.7 | no | skipped |
| 12-28 | 13:15 | HDFCBANK | short | 857.15 | 858.19 (stop) | −₹1,100 | -106 | -0.5 | yes | taken |
| 12-29 | 13:40 | TCS | short | 2461.7 | 2452.84 (target) | +₹1,588 | -16 | -2.6 | yes | taken |
| 12-29 | 13:50 | SBIN | long | 1081.9 | 1080.14 (stop) | −₹1,974 | +62 | +0.9 | no | skipped |
| 12-30 | 10:20 | DIVISLAB | long | 13154 | 13286.00 (time) | +₹12,202 | +125 | +93 | yes | taken |
| 12-30 | 12:25 | DIVISLAB | long | 13085 | 13190.84 (target) | +₹9,591 | +23 | -22 | yes | skipped |
| 12-30 | 14:55 | SBIN | short | 1084.3 | 1079.74 (target) | +₹2,760 | -44 | -0.7 | yes | skipped |
| 12-31 | 10:00 | RELIANCE | short | 1226.6 | 1231.31 (stop) | −₹2,848 | -141 | -2.2 | yes | taken |
| 12-31 | 10:20 | TCS | short | 2505.7 | 2511.88 (stop) | −₹1,996 | -8 | +0.1 | yes | skipped |
| 12-31 | 11:05 | HINDALCO | short | 921.2 | 917.41 (target) | +₹2,169 | -22 | +0.15 | yes | skipped |
| 12-31 | 14:50 | SBIN | short | 1085.5 | 1087.18 (stop) | −₹1,919 | -7 | -0.5 | yes | taken |
| 01-01 | 10:05 | BANKNIFTY | short | 63038.2 | 63121.31 (stop) | −₹3,622 | -36 | -40.6 | yes | taken |
| 01-01 | 13:25 | SBIN | short | 1075.6 | 1076.53 (stop) | −₹1,350 | -4 | -0.8 | yes | taken |
| 01-01 | 14:25 | TCS | short | 2498 | 2499.87 (stop) | −₹918 | -15 | +0.3 | yes | skipped |
| 01-01 | 15:00 | TCS | short | 2507.6 | 2509.14 (stop) | −₹837 | -19 | +0.2 | yes | skipped |

## Trades only the rule takes

| Day | Time | Future | Side | Entry | Exit | Result |
|---|---|---|---|---|---|---|
| 12-08 | 12:20 | RELIANCE | short | 1345 | 1339.01 (target) | +₹2,467 |
| 12-09 | 12:45 | TCS | long | 2721.8 | 2745.54 (target) | +₹4,900 |
| 12-21 | 10:40 | HDFCBANK | long | 874 | 874.25 (time) | −₹271 |
| 12-21 | 14:35 | TCS | long | 2514.3 | 2511.50 (time) | −₹1,042 |
| 12-22 | 11:25 | TCS | long | 2518.7 | 2506.62 (stop) | −₹3,128 |
| 12-23 | 11:15 | TCS | long | 2512.8 | 2501.31 (stop) | −₹2,996 |
| 12-31 | 10:30 | TCS | short | 2506.5 | 2511.79 (stop) | −₹1,773 |
| 12-31 | 11:15 | HINDALCO | short | 921.75 | 919.24 (target) | +₹1,278 |
| 01-01 | 14:30 | TCS | short | 2497.9 | 2499.85 (stop) | −₹939 |
