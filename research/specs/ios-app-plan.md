# AR trades: iPhone app plan

Written 2026-12-22. **Replaced the same day by `phone-app-plan.md`** (a Home Screen web app: no Apple Developer account). Nothing here was built.
Mockup (sample data): https://claude.ai/artifact/AXKJSwZab5uMnUzHpfJ9a8

## The idea in one line

The trader already runs on AWS from 09:05 IST on trading days. The phone shows what it did and receives its alerts. It
never runs the strategy, keeps a connection open or works in the background.

## Scope

Three tabs (Trades, Charts, Strategy), Google sign-in, and Settings (Zerodha login, alert switches).
Left on the website: strategy settings, guardrails, presets, replays, footprint and gamma panels.
Not included: momentum (NSE/US) trades and their Telegram alerts, iPad, Android, placing orders by hand.

## Alerts

iOS does not allow an app to run a permanent service, and it does not need one: Apple's push service (APNs) wakes the
screen, not the app. Telegram works the same way.

| Alert | Telegram today | App |
| --- | --- | --- |
| Auto started (09:05) | yes | on |
| Trade closed: won/lost, net of charges | yes | on |
| Day result after the close | yes | on |
| Trade opened | only with `TELEGRAM_AR_VERBOSE=1` | switch, off |
| Real-order messages (`LIVE`) | yes, when real orders are on | always on |
| Auto stopped with an error | **no, only the log and the heartbeat** | always on |
| Auto did not start | **no** | always on |
| Zerodha login needed (08:45) | no | switch, on |

- `apps/web/ar-trader/push.ts` beside `telegram.ts`: same events, same ordered queue, one retry, never throws, never
  holds up the trader. HTTP/2 to APNs from Node, signed with an Apple `.p8` key kept in SSM. No Firebase or other
  third party. Telegram keeps running unchanged.
- Alerts are normal visible pushes, priority 10. Silent pushes are not used for them: Apple says they are low priority,
  not guaranteed, and not to send more than two or three an hour.
- "Did not start" cannot come from the trader itself. A small scheduled check at 09:12 IST on trading days reads the
  heartbeat and sends the alert if there is none. The 08:45 reminder is the same scheduled job.
- `app_devices` in Mongo: push token, user, alert switches. A token Apple reports as gone is removed.
- `account === 'live'` only, as with Telegram: replays and smoke tests stay quiet.

### Regular updates while a trade is open

A Live Activity: one card on the lock screen with profit, price, stop and target. The trader starts it by push at the
fill, updates it at most once a minute at low priority (5, does not count toward Apple's hourly budget), sends stop moves
and the exit at priority 10, then ends it. Apple's limit is 8 hours; a session is 6 h 15 min.

## Battery and data rules

1. Nothing runs when the app is closed: no background refresh, sockets, location or audio.
2. Refresh only while a screen is visible: every 5 s with a trade open, every 30 s otherwise, once when the market is
   closed. The website polls every 3 s.
3. Leaving the app cancels every request.
4. One small response per screen, and closed trades and old candles are cached on the phone.
5. Charts are drawn natively, not in a web view.
6. Check with Xcode's energy report over a full session before calling it done.

## Google sign-in

Today `currentUser()` reads a browser cookie only, so the app needs its own door with the same rules.

- Google's iOS SDK gives an ID token. `POST /api/app/session` verifies its signature, audience and `email_verified`, then
  asks the existing `maySignIn` / `ALLOWED_EMAILS`.
- It returns a 1-hour access token and a long-lived refresh token (iOS Keychain; stored hashed in Mongo; replaced at each
  use). Signing out or leaving `ALLOWED_EMAILS` ends access.
- `currentUser()` and the middleware also accept `Authorization: Bearer`. A bearer request carries no cookie, so
  `requireSameOrigin` must let it through without weakening the cookie path. Tests cover both.
- Face ID to turn auto on or off.

## Zerodha

- **Every trading day.** Zerodha ends each login at about 06:00, with no way to renew it silently. The phone can only make
  it quick: 08:45 alert, tap, log in on Zerodha's page in the system browser sheet, back in the app.
- The server swaps the one-time code for the token and stores it encrypted where the executor already looks
  (`MongoLiveStore.saveToken`, `ar_live_control` / `token`). The phone never holds the token or the API secret.
- The website's own broker login cannot be reused: `lib/broker/session-store.ts` writes a local file, which does not
  survive on Vercel.
- The callback arrives without a session, so `redirect_params` carries a one-use state tied to the signed-in user.
- Vercel would need `KITE_API_KEY`, `KITE_API_SECRET` and `AR_BROKER_KEY`.
- A Kite app has one redirect address. Pointing it at the site affects `pnpm ar:live login` and the local chart login, so
  decide then between a second Kite app and moving both to the new callback.
- **Logging in does not turn on real orders.** That still needs all four locks and a static IP
  (`apps/web/ar-trader/broker/README.md`); the Fargate task has no static IP. Until then the login has no visible effect,
  which is why it is built last.

## App

SwiftUI, one target plus the Live Activity widget, in `apps/ios`. No third-party packages except Google Sign-In.
Distribution through TestFlight, not the App Store: no public listing and no full review, but each build expires after
90 days. An App Store release would also need Sign in with Apple or an equivalent.

## Order

1. **Server door:** `/api/app/session`, bearer support, slim `/api/app/home`, tests.
2. **App, read only:** sign-in, Trades, Trade, Charts, Strategy.
3. **Alerts:** device registration, `push.ts`, switches, the 09:12 check.
4. **Open trade on the lock screen.**
5. **Auto switch** with Face ID.
6. **Zerodha login** and the 08:45 reminder.

Steps 1 and 3 change the live website and the trader. A push to `main` under `apps/web/ar-trader/**` deploys the trader,
so step 3 lands outside market hours and gets a smoke run.

## Needed first

- Apple Developer Program membership (paid, yearly). A free Apple ID cannot use push notifications.
- Xcode on this Mac (only the command line tools are installed).
- An iOS client ID in the existing Google Cloud project.

## Sources

- Apple: [background pushes](https://developer.apple.com/documentation/usernotifications/pushing-background-updates-to-your-app),
  [Live Activity limits](https://developer.apple.com/documentation/activitykit/displaying-live-data-with-live-activities),
  [Live Activity pushes](https://developer.apple.com/documentation/activitykit/starting-and-updating-live-activities-with-activitykit-push-notifications)
- Google: [verify the ID token on the server](https://developers.google.com/identity/sign-in/ios/backend-auth)
- Zerodha: [API FAQ](https://support.zerodha.com/category/trading-and-markets/general-kite/kite-api/articles/kite-connect-api-faqs),
  [static IP](https://support.zerodha.com/category/trading-and-markets/general-kite/kite-api/articles/static-ip)
