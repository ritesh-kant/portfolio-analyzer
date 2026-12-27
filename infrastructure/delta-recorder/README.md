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
