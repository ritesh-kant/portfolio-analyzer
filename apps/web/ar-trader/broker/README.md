# Real orders for the AR auto trader (Zerodha)

The paper trader decides; this folder carries its trades out at a broker and keeps them protected. It is **off** until
you turn it on, and it needs four separate things before one real order can leave:

1. `AR_LIVE_ORDERS=true` on the trading machine (without it everything here is a **shadow**: same code, simulated fills)
2. today's Zerodha login (the phone app's Zerodha screen, or `pnpm ar:live login`)
3. mode `live` and at least one future on the live list
4. `pnpm ar:live arm`, valid for **one day** and for the settings running at that moment

## What happens to a trade

| Paper trade | Real order |
| --- | --- |
| entry at the candle close | LIMIT that crosses the spread, paying at most `maxSlipR` of the risk; cancelled after 10 s |
| pull-back order resting | LIMIT at the same price; cancelled with the paper order |
| filled | SL-M stop at the exchange for exactly what was filled |
| breakeven, trail, runner lock | the same stop order modified, only ever tighter |
| target, flat time, cancelled | the same stop order turned into a MARKET order |

There is never a second closing order beside the stop, so two can never both fill. Every AR Strategy setting reaches
the broker this way, because all of them end up in the paper trade's stop, target or status.

Real results will differ from paper: a target is a market order once price touches it, an entry pays the spread, and a
paper exit "undone at the candle close" stays closed for real.

## Guardrails

Change them with **Edit guardrails** on `/ar-auto`, or `pnpm ar:live limits`. A change is in force within seconds, for an
open trade too. A **tighter** one keeps the day armed (and closes the open trade at once if it is already past the new
limit); a **looser** one stops new entries until you `arm` again. Each has a ceiling in `limits.ts` that no setting can
pass, and a value outside it is refused, not adjusted. The page cannot turn real orders on or arm a day.

The defaults:

| | |
| --- | --- |
| Futures allowed | **none** until you list them |
| Size | 1 lot, 1 position at once, 3 trades a day |
| Risk | ₹2,500 a trade with charges, ₹5,000 a day (open loss included: it closes everything), 3 losses in a row |
| Entry | slippage ≤ 0.25R, quote ≤ 10 s old, margin checked with 10% kept back, none from 14:45 |
| End of day | everything closed at 15:23, before Zerodha's own square-off (15:25–15:26, ₹50 + GST an order) |
| Settings | changing them after arming blocks new entries until you arm again |

It also halts new entries by itself when: a position does not match the account, something was closed by hand, an unknown
bot order is found, or the login dies. A lost reply is never answered by sending again: the order is looked up by its tag.
Only one process can hold the right to send orders.

## Stopping

- **Kill switch**: the red button on `/ar-auto`, or `pnpm ar:live kill`. Closes everything, opens nothing until armed again.
- `pnpm ar:live disarm`: no new entries; open positions stay managed.
- **If this machine or Mongo is down, neither works.** The stop is still at the exchange, and positions are intraday
  (MIS). Close them in the Kite app. Keep the app logged in on your phone.

Do not trade the same futures by hand (MIS) in this account while it is armed: it will see a mismatch and halt.

## Before the first real order

1. **A machine with a static IP.** Zerodha has rejected API orders from unregistered addresses since 1 April 2026, and the
   address can be changed only once a week. **The present Fargate task gets a new address every day, so it cannot send
   orders.** Run the same image on a small EC2 instance with an Elastic IP (ap-south-1), and stop the Fargate schedule so
   two traders do not run. Register the address under Profile → IP Whitelist on developers.kite.trade.
2. **Kite Connect app.** On the trading machine set `KITE_API_KEY`, `KITE_API_SECRET` and `AR_BROKER_KEY` (any long random
   string; it encrypts the daily login in Mongo). For the login from the phone, set the same three on the website (Vercel,
   then redeploy) and make the Kite app's redirect address `https://www.raptguru.in/api/phone/zerodha/callback`. A Kite app
   has one redirect address: with that one, log in on the phone, not with `pnpm ar:live login` (the website takes the
   code out of the address you would paste). The free Personal plan has orders and margins; market data comes from Upstox.
   Not yet checked: that this plan also serves the list of futures the executor compares contracts with.
3. **Shadow first.** With `AR_LIVE_ORDERS` unset: `pnpm ar:live mode shadow`, `limits`, `arm` each morning. Compare the
   shadow result with paper on `/ar-auto`.
4. **First real day**: one future, one lot, at the screen, Kite app open. Watch one full trade: entry, stop visible in
   Kite's order book, stop move, exit. Not yet proven against the real Zerodha: that it accepts turning an SL-M into a
   MARKET order (if refused, the code cancels it and sends a market order once the cancel is confirmed).

## Each trading morning

Log in to Zerodha in the phone app (Trades, at the bottom: Zerodha), then:

```bash
pnpm ar:live check
```
```bash
pnpm ar:live arm
```

## Code

`limits.ts` the guardrails, their defaults and ceilings · `guards.ts` refusals (pure) · `executor.ts` the order state machine · `kite.ts` Zerodha · `sim.ts` simulated
broker · `store.ts` Mongo (`ar_live_control`, `ar_live_trades`) · `service.ts` the loop beside the paper traders ·
`cli.ts` `pnpm ar:live`. Tests: `lib/tv/ar-live.test.mjs`;
`lib/tv/ar-live-store.test.mjs` runs the store against a local MongoDB (how: its first lines).
