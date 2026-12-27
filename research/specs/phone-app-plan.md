# AR trades on the phone: plan

Written 2026-12-22. Replaces the paid iPhone-app route in `ios-app-plan.md`: there is no Apple Developer account, and
the app is for one person. It is a **web app on the iPhone's Home Screen** (iOS 16.4 or later), at `/m` on the website.
Web apps on the Home Screen can receive push alerts without a developer account
([WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)).

| Part | State |
| --- | --- |
| Trades screen (`public/m/index.html`, `/api/phone/home`) | live 2026-12-22 |
| Google sign-in | the website's own |
| Push alerts | built 2026-12-22 |
| Charts, Strategy, one-trade screen (`/api/phone/chart`, `/strategy`, `/trade`) | built 2026-12-22 |
| Auto on/off from the phone (asks first; `/api/chart/ar-auto/control`) | built 2026-12-22 |
| Presets under Strategy: results, rules, start, stop, trade the saved version (`/api/phone/presets`) | built 2026-12-23 |
| Zerodha login and its 8:45 reminder (`/api/phone/zerodha`) | built 2026-12-26; waits for the operator's Kite keys |

## Rules

- One light static page, no framework. The service worker keeps it on the phone, so opening it waits for nothing.
  It looks for a new version of itself at opening and on coming back from the background, and switches to it on its own.
- Nothing runs when the app is closed. It refreshes only while it is on screen: 5 s with a trade open, 30 s otherwise,
  never after the session.
- Few options. Editing rules, comparing, renaming and deleting presets, stocks, footprint and gamma stay on the website.
- `/m` holds no data. Every number needs the sign-in.

## Screens

- **Trade**: the candles of its session, entry, stop and target, and the four steps in one plain line each.
- **Charts**: one future at a time, 5m / 15m / 1h / 1D, from Upstox's public candles (so the newest candle can be up to a
  minute behind; the price tag is the trader's last tick). The band is the price the strategy watches now. Drag to go
  back, pinch to zoom.
- **Strategy**: the switch, the future closest to a trade with its steps, then the others with how far each got.
  Crypto & gold side: the preset that makes the test trades and the three prices; no switch, as auto does not trade them.
- **Strategy, Presets**: the live preset(s) with their real paper result, then the others with what each would have made on
  the recorded days. One preset adds a bar per day (muted before it went live), where the trades were, and its rules in
  plain words. Starting, stopping and "Trade the saved version" ask first and use the website's own switch
  (`POST /api/chart/ar-auto/live`): paper money, from the next setup.
  - A live preset is replayed with the settings that are trading, not the ones saved since. The website's AR Strategy page
    replays the saved ones, so the two differ while a preset has changes that are not live.
  - The replays run on the server (`lib/phone/replays.server.ts`, the website's own replay code) and only totals reach the
    phone. They are kept session by session in `ar_compare_cache` (`_id` `phone:site:…`, 30 days), so the phone shows the
    last ones at once and `?run=1` works on what is missing. The deployed site replays about two sessions a second: a new
    recorded day is under a minute, but everything (191 sessions, 9 presets) takes minutes. So they start over only when
    `lib/tv` or `ar-trader` changed (`STRATEGY_VERSION`, worked out in `next.config.mjs`), not on every deploy.
  - The rule sentences are `lib/phone/rules.ts`: a new location or exit setting needs its words there, and every new
    setting a name in `components/tv/setting-names.ts`.
- The plain lines of the four steps come from `lib/phone/words.ts`, which reads the texts `lib/tv/ar-strategy.ts` writes. A wording it does
  not know becomes a general line. If those texts change, change it too (`lib/phone/screens.test.mjs`).

## Alerts

The trader sends them itself, beside Telegram (`ar-trader/push.ts`, texts in `push-text.ts`), to the phone's push
service. Telegram is unchanged.

| Alert | Telegram | Phone |
| --- | --- | --- |
| Auto started | yes | switch, on |
| Trade closed, net of charges | yes | switch, on |
| Day result | yes | switch, on |
| Trade opened, stop moved to breakeven | verbose only | switch, off |
| Real-order messages | when real orders are on | always |
| Auto could not start, or stopped with an error | no | always |
| Auto did not start, or went silent | no | always |

- The last one cannot come from the trader. An AWS schedule (`infrastructure/ar-trader-watch.yml`, its own stack
  `ar-trader-watch-prod`) calls `/api/phone/watch` every ten minutes, 09:17 to 15:07; it reads the heartbeats and sends at
  most one alert of each kind a day. If the website or the database is down the check fails quietly: the failure is only
  in the log `/aws/lambda/ar-trader-watch-prod`. Until 2026-12-23 this was a GitHub schedule, which never ran.
- The push keys are made on first use and kept in Mongo (`ar_push`, `_id: 'vapid'`); phones are in `ar_push_devices`.
  Replacing the keys means turning alerts on again on each phone. A phone the push service calls gone is removed.
- Live account only. The deploy's smoke run after the close does not announce a start, and a day's result is sent once.
- A web app cannot show a live card on the lock screen; the "trade opened" switch is what there is instead.

## Zerodha

A login every trading day (Zerodha ends it at about 06:00), and logging in does not turn on real orders: mode and arming
stay with `pnpm ar:live`, and orders need a machine with a static IP (`apps/web/ar-trader/broker/README.md`).

- `/api/phone/zerodha/login` leaves for Zerodha's own page with a one-use state (a cookie and `redirect_params`);
  `/callback` takes the answer only if both match, swaps the code for the token, asks Zerodha whose it is and only then
  saves it, encrypted, where the executor looks (`MongoLiveStore.saveToken`). The phone never holds the token.
- The website needs `KITE_API_KEY`, `KITE_API_SECRET` and `AR_BROKER_KEY`; without them the screen says "Not set up yet".
  The Kite app's redirect address is `https://www.raptguru.in/api/phone/zerodha/callback`.
- These keys also make "Zerodha Kite" look set up in the chart's trade dialog on the website. It cannot log in there (its
  callback is another address) and orders from it stay refused without `BROKER_LIVE_ORDERS`.
- Opening the screen asks Zerodha whether the login still works. Logging out is refused while the real-order mode is on.
- The reminder is off until switched on. `ar-trader-watch-prod` asks at 08:45; it goes to every phone with alerts on.

## Crypto and gold (built 2026-12-27)

Trades and Presets have a switch, **Futures | Crypto & gold**. The phone remembers the side. Bitcoin, Ether and gold are
also in the chart's market list, with prices in dollars. Results are in rupees, after charges.

- **Test trades only.** Nothing trades crypto or gold. The trades shown are what the newest crypto preset would have made
  on the recorded Delta days (`lib/phone/crypto.ts`), so the phone says "test trades" and has no start or stop there.
- **Worked out on the website, not on the Mac.** `/api/phone/crypto?run=1` replays the recorded days and keeps the results,
  as the futures presets do. The running day is replayed every 5 minutes during the preset's hours, once more after them,
  and only while the screen is open.
- **Day and night** since 2026-12-27 (the operator's choice; before, his 9:30 to 16:00 New York hours). Open trades are closed
  when the day ends, 3:30 am Indian time (2:30 in summer), and the next one starts an hour later. Gold rests at the weekend.
- **A day** runs 18:00 to 17:00 New York time, so a trade at 1:00 in the night belongs to the evening before.
- **Alerts** come when a test trade closes, with the app closed too: a Lambda (`infrastructure/crypto-alerts.yml`) replays
  the running day every ten minutes with the preset the phone shows (`ar-trader/crypto-alerts.ts`). The recordings are
  saved every five minutes, so an alert can be about 15 minutes late. It runs on AWS because the replays would use up the
  website plan's computing time. One switch, "Crypto & gold", on by default.
- **"Not recording"** (amber) shows only when the recorders are known to be silent for 15 minutes. The newest of the AWS
  server's status and this Mac's counts (`recorder.server.ts`).
- **One trade** is simpler for futures too: result, chart, entry and exit. The four reasons open from "Why it traded".

The website needs `AR_ARCHIVE_BUCKET`, `AR_ARCHIVE_ACCESS_KEY_ID` and `AR_ARCHIVE_SECRET_ACCESS_KEY` to read the
recordings. Without them the crypto side works but stays empty.
