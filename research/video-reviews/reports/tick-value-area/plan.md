# Yesterday's value area from real ticks: plan, fixed before any replay (2027-01-01)

**Why:** his session profiles are built from the volume traded at each price. The live preset `previous-session-levels` estimates it: each
5-minute candle's volume is spread evenly over its range, in 30 price rows (`sessionProfile: 'candles'`). The setting `'ticks'` reads the
recorded ticks of the day before, in 200 rows. The user asked for a before/after replay of that preset.

**What changes:** only `sessionProfile`, `candles` → `ticks`. It moves pVAH, pPOC and pVAL. PDH, PDL and the thin spots (pLVN) stay the same.
No other value exists, so nothing is tuned. No code changes, nothing is switched on.

**Bases:** `previous-session-levels` (live version, read again today) is the answer. Beside it, only for more trades, the two other presets that
read the same three levels: `imb_fixedR_against4h` (saved version) and `value-migration` (live version).

**Days:** every recorded session up to 31 December 2026. A session whose future has no recorded ticks in the week before falls back to the candles and
cannot differ; those are counted.

**How it is read**
1. Levels, all sessions: how far each of the three moves, in rupees, and against the zone's half width (0.5 × ATR). This needs no trades.
2. Trades, paired: the same entry in both, an entry moved, added or removed.
3. Better for trading only if total after charges, result per rupee risked (R) and median all improve, with at least 30 changed trades, and not
   through one trade or one day. With fewer changed trades the replay cannot tell, whatever the rupees say.
4. The preset was chosen on these days with `candles`, and nearly all its trades won. So these days favour `candles`; a loss of trades
   is weak evidence against ticks, a gain is no proof for them.
