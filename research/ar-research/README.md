# Research: ideas to improve the AR strategy

Started with `/ar-research`, or by the video study once the whole channel is learned. The agent changes no code and switches nothing on.

1. **Reason first.** The idea, its reason and what would prove it wrong are written down (`ideas/R-….md`).
2. **Lock.** Settings, neighbours, base preset and code version are frozen (`ideas.json`), before any test.
3. **Old days can only reject**, even on a handful of trades: that can throw away a good idea, never bless a bad one. The code tested is the last commit, not unsaved edits. Rejected if it loses, if one day made all the gain, if it loses in either half of the days, with a slightly different number, or on the engine's standard settings.
4. **New days decide, once.** At least 30 changed trades on 20 trading days recorded after the lock; the money stays hidden until then. Undecided after 120 days.
   The limit for luck starts at 5 % and is divided by the number of ideas that got this far.
5. **You decide.** Proven ideas are reported; nothing is switched on by itself.

Limits: 3 new ideas a week, 5 waiting at once, a number is tried once. Every idea stays in the list, also the rejected ones. All numbers here are ours.

**Which presets an idea may be tested on:** `presets.md`, the usual base and eight saved ones (`lock … --base <preset>`). The limits above count over all of them together.

`tools/research.mjs` (status, lock, screen, judge) · `tools/selftest.mjs` (does luck get through? 2026-12-23: 0 of 150 worthless ideas proven, 97 of 150 good ones)
