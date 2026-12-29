# The Delta recorder's server

Records Delta Exchange's Bitcoin, Ether, gold and five US stock tokens, and the five real stocks from Yahoo, day and
night. Public market data: no Delta account. $5 a month plus a few cents of S3.

| Piece | Where |
| --- | --- |
| Server | Lightsail `delta-recorder-prod` (Mumbai, 512 MB), stack `delta-recorder-prod` ([template](../delta-recorder.yml)) |
| Recording | `capture_delta_ticks.py`, systemd `delta-recorder.service`, restarted 2 s after any crash |
| Saving | `upload_delta_ticks.py`, every five minutes; the stocks once an hour |
| Files | S3 archive bucket: `ticks/delta/<day>/<name>.jsonl.gz` (finished days), `ticks/delta-live/…` (today), `ticks/delta-status.json` |
| Alerts | Lambda `delta-recorder-watch-prod`, outside the server, every five minutes: Telegram when recording stops and when it is back |
| Readers | AR Strategy's Crypto & gold tab and the chart (`apps/web/lib/tv/delta-ticks.ts`), wherever `AR_ARCHIVE_BUCKET` is set |

A day is 18:00 to 18:00 New York. The server keeps seven days of its own files. Security updates and the restart they
sometimes need run between 17:00 and 18:00 New York, when the trading day has a break.

```bash
pnpm ticks:delta:deploy --status
```

```bash
pnpm ticks:delta:deploy
```

The first only looks. The second installs a new version; recording stops for two or three seconds.

To stop it and its cost, delete the stack. The recorded files stay in S3. The access key must be deleted first (IAM user
`delta-recorder-prod`), or the stack cannot delete that user.

## Days from before the recorder

Delta publishes its past trades at <https://www.delta.exchange/app/trade_history> (sign in; Futures, year, contract):
Bitcoin and Ether since April 2024, gold since April 2026, up to two weeks late. The "CSV" button of a month gives the
whole month in one file (gold's November 2026: 135 MB); the month's own page lists its days. Download either to
`~/Downloads`, then:

```bash
pnpm ticks:delta:import
```

Each trading day (18:00 to 18:00 New York) needs its own date **and the day before**, so the first of a month needs the
month before it. A month of gold takes about half a minute. Days are saved as `data/ticks/<day>/DELTA_<symbol>.jsonl.gz`;
AR Strategy's "Crypto & gold" tab replays any preset on them: pick "Downloaded data" as the days. "All recorded and
downloaded days" holds both kinds. A recorded day always wins over an imported one.
Imported days are on this Mac only: the deployed site does not have them.

**A month's file can be incomplete.** It holds what Delta had when it was made: gold's September 2026 file has the 1st
only, and July's stops on the 26th. The importer names the days it had to leave out; their daily files fill the gap.

**Delta's files can hold trades twice.** Gold's do from July until 25 November 2026: a copy of each trade about 30 ms
later, 99.9% of its size, always marked as a sell. The importer leaves the copies out, and saves a day only when its
minutes together are within 1% of Delta's own candles (24 November 2026 is not, so it is missing).

## Gamma levels

They come from Delta's options on the three, not from the trades, so this recorder has no part in them:
`crypto-alerts-prod` (AWS, `infrastructure/crypto-alerts.yml`) reads the option chain every ten minutes and keeps the
levels in Mongo (`ar_delta_gamma`). Delta also publishes the past open interest and price of every option, so days nobody
recorded can be rebuilt, and gaps filled:

```bash
pnpm gex:delta
```

It works out one snapshot every 15 minutes for each day with ticks that has none yet (gold: from 24 July 2026, when Delta
listed its first gold options). A day of Bitcoin is about 1,300 requests. Unlike the imported ticks, the levels are in
Mongo, so the deployed site has them too.
