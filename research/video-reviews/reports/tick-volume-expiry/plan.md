# Calendar-spread volume in the recorded ticks (`dropSpreadVolume`): plan, fixed before the replay (2026-12-30)

**The problem:** the day volume the feed sends with each tick includes calendar-spread trades (December swapped for January in one order). They are not trades at the
December price and are not in the candles. Our footprint books them as buying or selling by the last price step.

**`dropSpreadVolume`** (off by default; only a real `true` counts): per minute, the volume of the ticks may not exceed the volume of that minute's candle.

- The trades the feed showed one by one stay as they are. Only the unseen rest is cut, the largest blocks first, down to one common height, until the minute fits.
- Room the minute before left unused is added: a trade just before the minute's end is often reported in the next one.
- A minute without a candle stays as it is. No number is chosen by us.

**How the method was picked:** on 74 clean sessions (30 Nov to 14 Dec) with spread volume added by us in known amounts, by how often net buying or selling kept its true side. Not by profit.

**The one replay:** `dropSpreadVolume=true` against the live version of `imb_fixedR_against4h`, every recorded session (239), after charges. No other value or combination is tried after seeing it.
The preset was chosen on these days with the spread volume in, so the result cannot say which version earns more. It shows how many trades rest on that volume.
