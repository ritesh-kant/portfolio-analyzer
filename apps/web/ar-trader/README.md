# AR auto paper trader (NSE futures)

An always-on process that runs the chart's **AR Strategy** (`lib/tv/ar-strategy.ts`, Christopher Creamer's
Auction Resolution model) on **twelve NSE front-month futures** for the whole NSE session and paper-trades them:
**NIFTY, BANKNIFTY, RELIANCE, HDFCBANK, ICICIBANK, INFY, TCS, SBIN, AXISBANK, HINDALCO, DIVISLAB and BHARTIARTL**
(`LIVE_SYMBOLS` in `main.ts`; `--symbols` to change). It sends nothing to a broker itself; real orders that follow it are a
separate layer, off by default: [broker/README.md](broker/README.md). The chart shows the account as **AR auto** in the Paper Trading panel, its
status and on/off switch in the AR model panel, and the open position of the future on screen as purple **AR**
lines. Every trade, with its recorded chart, is on the **/ar-auto** page (nav: "AR auto"), filterable by future.

**Several futures, one connection (2026-11-29).** Upstox allows two feed connections and the Mac recorder uses the
other, so one process subscribes to all of them on one connection and runs one book per future (`Trader` per contract):
its own candles, footprints, gamma snapshots (from its own options), trades, session record and heartbeat
(`live:<FUTURE>`). Trade keys are `<FUTURE>:<confirmation time>:<dir>`. The switch, the lot count (1 lot each) and the
AR settings are shared by all. Measured: all seven start in ~5 s, peak 365 MB, one strategy round over all seven
~75 ms on a Mac (the 0.5 vCPU / 1 GB task is kept).

**Five more futures (2026-12-05).** SBIN, AXISBANK, HINDALCO, DIVISLAB and BHARTIARTL were added after measuring every
front-month NSE future on 5-minute candles over 25 Nov–4 Dec: each trades ₹6.4–9.5 Cr per candle (median) and at least
2 lots per footprint price row, as much as TCS, the thinnest of the first seven (₹6.2 Cr, 2.1 lots per row). FINNIFTY
and NIFTYNXT50 stay out (about half their 5-minute candles have no trades); MIDCPNIFTY now trades ~₹4 Cr per candle but
its ₹0.05 tick on a ~14,400 price spreads that over ~380 rows (~0.06 lots per row), too thin a footprint to read. SBIN
and AXISBANK move with BANKNIFTY, HDFCBANK and ICICIBANK, so on a bank-led day several books can take the same bet.
Measured on a Mac (2026-12-05, a Saturday, so no ticks): all twelve start in ~13 s on one feed connection, peak 352 MB.
A full session's ticks are ~80–190 KB gzipped per future, so the 1 GB task is kept; the first live day's memory and
CPU (one strategy round is expected to take ~130 ms over twelve, every 1.5 s) should be checked in CloudWatch. Replays are one future at a time
(`--replay DAY --symbol RELIANCE1!.NFO`); `pnpm ar:check --day … --market RELIANCE` checks one.

## What it does

| When | What |
| --- | --- |
| Start (09:05 IST) | Exit at once on an NSE holiday. Resolve `NIFTY1!.NFO` → the front-month contract, as the chart does. Load the history: 60 days of 5-minute candles, the contract's 1-minute candles back to its listing (fetched ≤ 8 days at a time), and 2 years of daily candles for the AVR levels. Then open **one** Upstox feed connection (full mode). |
| Every feed update | Store the exchange's 1-minute candle (`I1`) and, for each new last trade, one tick in the tick recorder's format. A trade through a level the book is waiting on (an order's limit, the stop, the target) triggers a run straight away. |
| Every ~1.5 s | Run `runArStrategy` on the candles so far, with the newest candle still forming. This keeps the 4-step checklist current, and fills, stops, targets, the breakeven move and the trail follow the forming candle as trades arrive. |
| Each 5-minute close, once its last 1-minute candle is in (at least 3 s; the feed sends it with the next update, and REST is asked after 25 s) | The same run with that candle complete. Only now can a new trade be **confirmed**, because confirmation is on the candle close only. |
| An open trade the strategy no longer shows (a candle was revised after the entry) | The book holds it to its own stop, target and flat time (`exitOf`), so it always gets an exit. Real orders do not wait for that: they are closed at market 30 s after the strategy drops a trade. |
| Every 15 min (09:05–15:30) | A NIFTY gamma snapshot from the option chain, with the chart's Gamma Levels code (every expiry within 45 days), saved to `ar_auto_gamma` and used by the strategy from the next candle that closes after it. |
| Every 4 s / 60 s | Heartbeat to Mongo / session snapshot to Mongo (and a gzipped local copy). |
| 15:46 IST | Final run, save, exit. F&O trades to 15:40–15:45 (after the cash close), so the last minutes' ticks are recorded for the chart; the strategy itself flattens at its `flatAt` (the candle closing at 15:15). |

The strategy's inputs are built **exactly as the chart builds them** for `NIFTY1!.NFO` on 5 minutes:
- **Footprints.** Recorded ticks are used where they cover the whole candle, and the estimate from 1-minute candles is used elsewhere.
- **Stacked-imbalance zones** at 3× / 3 rows.
- **AVR** from the 20-day daily ATR.
- **`volumeSince`** = the previous monthly expiry.

Checks that this matches: today's 5-minute candles built from the 1-minute ones equal Upstox's own 5-minute candles (3,019 of 3,019 over the contract's life), and the cached history footprints equal a full rebuild.

**Settings.** The service uses your AR Strategy settings. The chart posts them to `/api/chart/ar-auto/settings` whenever they change. The shared settings can come from any chart. The per-market ones (trade window, flat time, session legs, breakeven) come only from a chart on an NSE symbol. Everything you have not changed stays at the chart's NSE defaults. Each trade stores the full settings it was taken with.

**The switch** (AR model panel → "Auto paper") governs **new orders only**. With it off, a confirmed setup is logged as "not booked: auto paper trading was off". A trade that is already open is still managed to its exit. It is **off** until you turn it on.

**Size**: 1 lot (65 contracts on the December contract) per trade; ₹5,00,000 starting capital (both stored in
`ar_auto_control`, changeable through `/api/chart/ar-auto/control`).

## Run it

From the repo root (do not put `--` after a pnpm script):

```bash
pnpm ar:trader
```
Live. It needs `UPSTOX_ANALYTICS_TOKEN` and `MONGODB_URI` (read from `apps/web/.env.local` / the root `.env`). It exits at once on a weekend or holiday; `--any-day` overrides that to test the feed.

```bash
pnpm ar:trader --replay 2026-11-26
```
Replays a past session of the **current** front-month contract through the same code on a virtual clock, written to the separate `replay` account. Add `--speed 120` to watch it, `--pause-at 14:08 --pause-secs 300` to hold it, or `--no-mongo` to keep it local.

A replay uses the chart's **auto paper switch and AR settings** (gamma, low volume, every shared setting) as stored in `ar_auto_control` when it starts, and keeps them for the whole day: with the switch off it books nothing. On `/ar-auto` → **Replay (test)**, the bar at the top shows the settings the replays were run with and the ones this browser's chart has now, and **Re-run with my chart's settings** saves this browser's chart settings as the service's settings and replays every session of the replay account again (`POST /api/chart/ar-auto/replay`, local dev server only, about 40 s a session).

```bash
pnpm ar:check --day 2026-12-01
```
The replay check, against the live account's session in Mongo. Use `--account replay`, or `--file <session.json.gz>` for a local copy.

The chart shows the `replay` account (badge **AR AUTO · REPLAY**) only while a replay is running and the live service is not.

### Replay check

`replay-check.ts` re-runs the strategy **once** on everything the session recorded: the history it started with, the session's 1-minute candles and its ticks. That is what the chart or a backtest would do after the close. It then compares the result with the trades the service booked live, candle by candle, field by field: direction, confirmation candle, entry, initial stop, target, every stop move, exit and outcome. Run on 7 replayed sessions (2026-11-04, -09, -18, -23, -25, -26, -27, plus -25 again at the live 1.5 s cadence), all identical (7 trades and 2 cancelled orders).

## Where things are

| | |
| --- | --- |
| `main.ts` | CLI: live loop (feed + 0.5 s clock, holiday / stale-feed / auth handling) and `--replay` |
| `trader.ts` | One session: feed → candles + ticks, when to run, book, heartbeat, saves |
| `core.ts` | Pure: `buildRun` (the chart's inputs → `runArStrategy`), `Book` (the paper account), `accountView` |
| `feed.ts`, `proto.ts` | Upstox V3 feed: authorize, ONE socket, reconnect with backoff; protobuf decoder (no dependency) |
| `history.ts` | Public candle API: 5m / 1m since listing / daily |
| `store.ts` | Mongo: `ar_auto_control`, `ar_auto_heartbeat`, `ar_auto_trades`, `ar_auto_sessions`, `ar_auto_gamma` |
| `archive.ts`, `archive-cli.ts` | The S3 session archive: upload after each session, trim old payloads in Mongo (`pnpm ar:archive`) |
| `../app/ar-auto/page.tsx`, `../components/ar-trade-chart.tsx` | The trade review page and its chart |
| `../app/api/chart/ar-auto/trades`, `…/trade-chart` | Every trade of an account; one trade's chart rebuilt from its recorded session (`sessionChart` in `core.ts`) |
| `replay-check.ts`, `replay-feed.ts` | The replay check; the replayed feed |
| `Dockerfile`, `container-package.json` | The Fargate image (Node 24 runs the TypeScript directly) |
| `../app/api/chart/ar-auto/` | `GET` state · `POST settings` · `POST control` |
| `../components/tv/ar-auto-account.tsx`, `use-ar-auto.ts` | The AR auto account, polling, settings sync |
| `../../../infrastructure/ecs-ar-trader.yml` | Fargate + EventBridge Scheduler (separate stack, **not deployed**) |

Tests: `lib/tv/ar-trader.test.mjs` (the feed decoder, the candles, the book, the replay check, the calendar, the status line).

## Verified before building

1. **Can the read-only token open the feed?** Yes. `UPSTOX_ANALYTICS_TOKEN` authorized the V3 market-data feed from this Mac (`wsfeeder-api.upstox.com`), and the socket opened and returned the segment status. **From AWS:** this task reads the token from SSM (`/portfolio-analyzer/<stage>/UPSTOX_ANALYTICS_TOKEN`).
2. **The 2-connection limit.** The service opens exactly one socket. A reconnect closes the old socket first, and retries wait from 5 s up to 60 s. An auth refusal is not retried: the service exits with code 3 and the heartbeat reads "token needs refreshing". The AR trader plus your Mac recorder use exactly the 2 connections: a third user of the feed during market hours will be refused.
3. **Holidays.** The NSE holiday list is `calendar.ts`, hand-maintained and incomplete. There is also a no-data bailout: if nothing has traded by 09:25 and the feed reports NSE_FO not open, the service treats the market as closed today. The strategy flattens at `flatAt` (15:15), and a session break of over an hour flattens too.

## Limits (read before trusting the numbers)

- **P&L is gross.** Brokerage, STT and exchange charges are not deducted, and the strategy's own results are "before costs".
- **Fill rules are the strategy's**, so the account equals the replay:
  - The pull-back limit fills at the limit, or at the candle's open if the candle opens beyond it.
  - The stop fills at the stop, or at the open when price gaps through it.
  - The target is never hit on the fill candle.
  
  Each trade also records `liveFillAt` / `liveExitAt`: when the service first saw the trade print through that level.
- **What the forming candle can change.** Fills, stops and targets on the forming candle are acted on immediately, but the candle's close is final. If a target printed and then the stop on the same candle, the strategy calls it a stop. The trade is then revised, and the revision is logged as an event. A stop move proposed by the forming candle only counts once that candle closes.
- **Tick footprints start with the service.** Only candles that the service's own feed covered end to end use recorded ticks. The first candle (09:15) and everything before the service started use the 1-minute estimate. The feed is a ~1 s snapshot, so the same ~25–30 % "seen" share as the tick recorder applies (see `lib/tv/tick-footprint.ts`).
- **The footprint row size is fixed per session.** It is the chart's auto step, computed from the history at start. The chart's own auto step drifts with each candle, so a footprint can differ slightly from the chart's.
- **Gamma is the service's own.** It records a snapshot every 15 minutes, so a trade's gamma regime and the review chart's levels come from those, not from your Mac recorder. Since 2026-11-29 the strategy's default is `gamma: 'off'`, **context only** (the operator's call: the volume footprint decides, gamma doesn't): trades carry the regime and whether the snapshot was 60 minutes old or less, and the checklist names the gamma levels near price, but no level is a location, a target or a reason to tighten the stop. The chart's Gamma switch turns on `gamma: 'levels'` (the gamma flip, the first call and put wall and stacked strikes as locations and targets, from a snapshot at most 60 minutes old; see "Gamma" in `research/backtests/README-ar-backtest.md`). With it on, the chart only has the Mac recorder's snapshots, so the chart and the service can take different gamma-level trades. A snapshot is stamped one second after the step that asked for it, so the replay check never gives a candle a snapshot the live run decided it without. Replays use the Mac's `research/backtests/gamma_snapshots/` files.
- **Only recorded ticks confirm (since 2026-11-30).** A footprint estimated from 1-minute candles never confirms a trade, live or replayed (base rule in `lib/tv/ar-strategy.ts`): a candle the trader's tick recording did not fully cover (the first candles after a restart, a feed drop) cannot be the failed push or the flip. A replay without `--ticks` therefore books nothing, and neither does `--synthetic-ticks` (the plumbing test, 4 made-up ticks per minute); replay a real recording with `--ticks FILE`. The Upstox candle API does not serve expired contracts, so recordings of older contracts cannot be replayed with their history.
- **Restarts mid-session.** The service resumes the session's recorded candles and ticks from Mongo and keeps what was already booked. Trades confirmed while it was down are **not** booked; they are listed as "confirmed before the service started".
- One lot, one trade at a time: the strategy's own rule.

## Telegram alerts

The live account sends a Telegram message, on the bot and chat set in SSM (`TELEGRAM_BOT_TOKEN` /
`TELEGRAM_CHAT_ID`, given to the task by the stack), for: a new order, a fill, a stop moved to breakeven, an exit (points,
R, ₹ gross) and a cancelled order, plus one "started" line each morning. Trailing-stop moves and candle-close revisions
are not sent. Other accounts (`replay`, `smoke`) stay quiet. Code: `telegram.ts`; a failed send is logged without the
token, tried again after 3, 10 and 30 s, and never stops the trader. Each address gets 5 s to connect (Node's 250 ms is
too short for Telegram from India, and the task has no IPv6 to fall back on).

## Deploying

Deployed 2026-11-28 (`ar-trader-prod`, schedule ENABLED, 09:05 IST Mon–Fri); the image was updated 2026-11-29 with
gamma recording every 15 minutes, gamma fixed to "as he trades it" (the chart's switch was removed; a stored `gamma`
setting is ignored) and replays that use the chart's settings. The task definition pulls `:latest` at each start.

**Updates deploy from GitHub** (since 2026-12-03): a push to `main` that touches `apps/web/ar-trader/**`,
`apps/web/lib/tv/**` or `lib/broker/upstox-instruments.ts` runs the `deploy-ar-trader` job in
`.github/workflows/deploy.yml`. It builds the image, runs the trader tests inside it, pushes `:<sha>` and `:latest`, then
smoke-tests one task run, but only when no trader task is running and it is after 15:50 IST on a weekday (or a weekend),
so a test run never trades beside the real session. Otherwise the next 09:05 start is the test. A task already running
keeps its old image until it restarts. The stack itself (`infrastructure/ecs-ar-trader.yml`) is still deployed by hand
(step 2). The manual steps below still work.

**Cost** (ap-south-1, ARM64 Fargate, ~6.5 h × ~21 sessions ≈ 140 h/month):

| Item | Cost per month |
| --- | --- |
| 0.5 vCPU / 1 GB | ≈ $2.8 |
| Public IPv4 | ≈ $0.7 |
| Logs + ECR | < $0.2 |
| **Total** | **≈ $3.5–4** |

Keep 1 GB. Measured 2026-12-28 in the Linux image, twelve futures with a full recorded day loaded, at a real day's pace:
~700 MB (~800 MB when run non-stop), and it runs out of memory with a 200 MB JavaScript heap. Nearly all of it is the
strategy re-running over the day. Upstox's instrument list was only the start-up peak (~330 MB, now ~170 MB: it is read
piece by piece).

Steps, each one yours to approve:
1. **Start Docker**, then build and push the image from the repo root:
   ```bash
   docker buildx build --platform linux/arm64 -f apps/web/ar-trader/Dockerfile -t <ecr-uri>:latest --push .
   ```
   The repository `portfolio-analyzer-ar-trader` is created by the stack. Deploy the stack first, then push.
2. **Deploy the stack.** The schedule is created **DISABLED**:
   ```bash
   aws cloudformation deploy --region ap-south-1 --stack-name ar-trader-prod --template-file infrastructure/ecs-ar-trader.yml --capabilities CAPABILITY_NAMED_IAM --parameter-overrides Stage=prod ImageUri=<ecr-uri>:latest SubnetIds=<public subnets> SecurityGroupId=<sg>
   ```
   Use the subnet and security group in the live stack's parameters (`aws cloudformation describe-stacks --stack-name ar-trader-prod`). The SSM parameters `MONGODB_URI` and `UPSTOX_ANALYTICS_TOKEN` already exist. The cluster comes from `infrastructure/ecs-cluster.yml` (stack `mt-scanner-prod`; deleting that stack stops the trader).
3. **Smoke test** (a green deploy does not mean the task starts): `aws ecs run-task …` (the stack's `RunNow` output, with the stack's network configuration), then read its exit code and the log group `/ecs/portfolio-analyzer/ar-trader-prod`. On a market day it should log `feed open` and `segments: NSE_FO NORMAL_OPEN`. This is also the proof that the token works from AWS.
4. **Enable the schedule**: redeploy with `ScheduleState=ENABLED`. It runs at 09:05 IST, Mon–Fri.
5. **Turn on "Auto paper"** in the AR model panel when you want it to place orders.

## Session archive (S3)

Atlas's free tier holds 512 MB, and each recorded session is ~0.3 MB (on 2026-12-18: 218 sessions, 59 MB of the
database's 97 MB). Twelve futures a day would fill it within months. So after each session the trader copies every
session not yet archived to S3 (`archive.ts`), and trims old ones in Mongo:

- **Where:** `s3://portfolio-analyzer-ar-archive-<account>-prod/sessions/<account>/<day>/<market>.json.gz`. Each file
  is the Mongo document with its payloads unpacked, so `zcat` reads it. The bucket is versioned, private, and kept if
  the stack is deleted.
- **When:** at the end of a full session ("session over"), not after a stop by a signal. A crashed day is archived the
  next evening.
- **Trimming:** once a session is archived and its day is older than `ArchiveKeepDays` (stack parameter, 0 = never),
  its `history` and `live` payloads are removed from Mongo. The ~0.4 KB metadata stays, so every list of sessions
  works as before, and `ArStore.loadSession` reads the payloads back from S3. A payload is removed only after the S3
  copy is read back and matches (size + SHA-256), and only if the session was not saved again since it was archived.
  Nothing is ever deleted from S3.
- **Reading old days elsewhere** (the chart on Vercel, a Mac): attach the stack's `ArchiveReadPolicyArn` to an IAM
  user and give its key as `AR_ARCHIVE_ACCESS_KEY_ID` / `AR_ARCHIVE_SECRET_ACCESS_KEY`, with `AR_ARCHIVE_BUCKET` (Vercel
  reserves the `AWS_*` names). Without them a trimmed day loads with no ticks, like a day nobody recorded.

```bash
pnpm ar:archive status
```
Mongo only: per account, how many sessions are archived, out of date, not archived and trimmed, and the MB they hold.

```bash
pnpm ar:archive sweep --dry-run
```
What a sweep would do. `sweep` alone uploads; `sweep --keep-days 21` also trims. It needs `AR_ARCHIVE_BUCKET` and AWS
credentials.

**Turning it on:** deploy the stack with the default `ArchiveKeepDays=0` (archive only), let one session end, check that
`pnpm ar:archive status` shows every session archived, then redeploy with `ArchiveKeepDays=21`.

## The review page (/ar-auto)

Like the Momentum review: trades grouped by session with totals (closed trades, win rate, points, median R, gross ₹), a day-wise P&L table, and filters by outcome and session. **Live account** is the real paper account; **Replay (test)** holds replayed past sessions.

Each trade shows:
- **Its chart, rebuilt from the session the service recorded:** the 5-minute candles of that day and the day before; the footprint of every candle (bid × ask at each price, with delta and volume underneath; "recorded ticks" or "estimated from 1m" per candle); a volume pane; entry, initial stop, moved stop, target and exit as lines; markers for the confirmation, the fill, each stop move and the exit; and the gamma flip and walls as known when it was confirmed, with a γ mark at each snapshot read. Footprint and Gamma can be switched off.
- **The checklist at the confirmation candle, the event log, and the settings it was taken with.**

The chart is built from `ar_auto_sessions`, the same data the replay check uses. It needs that session's record, so do not prune sessions you want to look back at.

## NQ paper trading (local only, 2026-11-30)

The operator asked for NQ paper trading on the Mac only. Nothing here is deployed: the AWS trader stays NSE.

```bash
pnpm ticks:nq
```

```bash
pnpm ar:nq
```

Run both from the repo root, with the dev server (`pnpm dev`, :3000) up.

- **`pnpm ticks:nq`** (`apps/signal-engine/scripts/capture_yahoo_futures_ticks.py`) records Yahoo's live stream for
  the NQ front month (NQZ26 until the 10 Dec roll) into `data/ticks/<IST day>/CME_FUT_NQ.jsonl`, in the Upstox
  recorder's format. The chart reads it under `NQ=F` (footprint, Big Trades), like the NSE recordings.
- **`pnpm ar:nq`** (`ar-trader/nq.ts`) runs the AR strategy exactly as the NQ=F 5-minute chart does, on the chart's
  own data read from the dev server, and books the trades on the paper account **`nq-paper`** (Mongo; pick it on
  `/ar-auto`). 1 contract, $20 a point, gross. Auto trading is on while it runs; Ctrl-C stops it. Settings: NQ's
  defaults (America/New_York) + the AR settings shared by every chart. Status: `data/ticks/ar-trader/nq-paper-status.json`.
- **Only recorded ticks confirm**, as on NSE. A candle the recorder did not fully cover never confirms a trade, so
  nothing trades until the recorder has been running for a candle or two.

What the data is (measured 2026-11-30):

- ⚠ **Yahoo's CME data is exactly 10 minutes late**, ticks and candles alike (QQQ on the same socket is ~1 s). The
  trader runs on the data's own clock (the newest tick), so its decisions and fills are what it would have done in
  real time, but each happens 10 minutes after the market did. Its trades cannot be acted on live.
- An update every ~2 s (last trade, size, day volume). The volume between two updates is exact.
- **No bid/ask**: every update's buyer/seller side comes from the tick rule (price up = buyer). On NSE ~25–40 % of
  the side comes from the quote.
- The bars API appends Yahoo's live quote as an extra candle at an odd time (10:10:50); the trader drops it.

Limits: the `/ar-auto` review chart is built from a recorded session, which this runner does not save, so an NQ
trade's chart there is empty (the NQ=F chart shows the same trades). No Telegram alerts (they would be 10 minutes
late). A real-time NQ feed (IBKR) would remove the delay and add the bid/ask.

## Crypto and gold alerts

The phone hears about a closed crypto or gold test trade from this same image, with another command:
`crypto-alerts-lambda.ts`, the Lambda `crypto-alerts-prod` ([template](../../../infrastructure/crypto-alerts.yml)), every
ten minutes. It never trades. The deploy job gives it each new image and runs it once with `{"dry":true}`, which alerts
nobody. To pause it, deploy its stack with `--parameter-overrides ScheduleState=DISABLED`.
