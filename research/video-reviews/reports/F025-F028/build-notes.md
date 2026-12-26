# F-025 to F-028: build notes (2026-12-24)

Built as `plan.md` says: four new switches, all off by default. No before/after replay was run and no money was looked at.
Nothing is committed.

Copy: `/Users/ritesh/codebase/ritesh-codebase/portfolio-analyzer/.claude/worktrees/ar-video-F025-F028`. Line numbers are in
`apps/web/lib/tv/ar-strategy.ts` of that copy, function `rangeRead` (4041), unless another file is named. Long side; shorts mirror.

## What each switch does

| Setting | In the code | Lines |
|---|---|---|
| `rangeLeaves` (F-025) | After the other checks of the rule, this candle must close above its open and above `nearEdge(leg)`. Exactly at the edge is not enough | 4118-4125 |
| `rangeEffort` (F-026) | Average volume of the push's candles ÷ `usualVolume` at the push's first candle must be at least `absorbVol`, and net selling ÷ measured volume at least `flipShare` | 4094-4103 |
| `rangeWick` (F-027) | The push is sold minus bought in the rows whose middle (`price + step / 2`) is below the candle's body. The turn is still read from the candle totals, and `rangeShare` compares it with the wick selling | 4053, 4077-4084 |
| `rangeLastPush` (F-028) | The push starts at the latest candle that reached the near edge while the candle before it, later than the first touch, had its low above that edge | 4046-4052 |

`rangePast` (F-025, second reading) needed no code. Types and comments are at 371-399, defaults at 1220-1223.
A row's price is its bottom, in the tick footprint (`tick-footprint.ts`, `add`: `price: r * step`) and in the estimate (`footprint.ts:97`).

Also wired: `CHART_ONLY_KEYS` (`ar-shared.ts:44`), `setting-names.ts:43-46` (the phone app reads its names from there), and
`indicator-dialog.tsx` (both key lists 672 and 2149, summary line 952, checkboxes 2196-2214, shown for the range rule only).
One sentence was added to the copy's `research/specs/orderflow-course-ar-model.md`, where `rangePast` is described.

`rangePast` itself is not in `CHART_ONLY_KEYS`, unlike the four new ones. Left as it was.

## Small points the plan left open

None changes a definition.

1. **Volume for the one-sided share, without `rangeWick`:** the footprint's own total, because the delta comes from it. The average
   volume uses the candle's volume, as `usualVolume` does.
2. **No usual volume** (no candles before the push): refused, as our older volume check does.
3. **Return to the zone:** "wholly outside" is a low above the edge; "reached again" is a low at or below it, as for the first touch.
4. **The "recorded ticks" label** still looks at every candle since the first touch, also with `rangeLastPush`. It cannot matter in the
   nine presets: they all use recorded ticks only.

## Worth knowing before reading the results

- **The stop with `rangeLastPush`:** it stays below the lowest low since the *first* touch. If the new push stops higher, the stop is
  further away than that push's own low. The risk is larger, so fewer trades pass the 2R check. The chart's absorption mark does
  move to the new push's low.
- **His own example gives −231, not −292.** The push ends at the lowest low. The 22:05 low (≈29,883.5) is above the 22:00 low
  (≈29,881.5), so 22:05 counts towards the turn: −27, then +645 with 22:10. It confirms at 22:10 with the switch on.
- **`rangeWick` is not only stricter.** It accepts pushes whose candle totals show buying, so it can add trades. `rangeLastPush` can
  add them too, because the turn is compared with a smaller push. `rangeLeaves` and `rangeEffort` only refuse or delay a
  confirmation, though a later one can still become a different trade.
- **No way around the switches in the nine presets:** all use `flowRule: 'range'`, with `oneCandle` and `continuation` off or absent.

## Tests and checks

- `apps/web/lib/tv/ar-range-push.test.mjs`: 16 tests, all pass, through `runArStrategy`. For each switch: a case it accepts, and
  one it refuses that the switch-off run accepts; long and short mirrored. Also his FLOW-18 example, the two combinations in the
  plan, a missing footprint, the confirmation window, absent / off / odd values, the other flow rules, and chart-only.
- In the FLOW-18 test, his: the three candles' prices and deltas. Ours: volumes, the zone, the lead-in and hourly spacing (he uses 5 minutes).
- All AR tests: 472, of which 465 pass, 0 fail, 7 skipped (they need a local MongoDB).
- `tsc`: no errors. `eslint` on the changed files: no errors.
- Compatibility (`--compat-only`), word for word:

```
191 recorded sessions, 2026-11-30 → 2026-12-23
573 replays run in 33.7 s, 191 taken from the cache

base preset imb_fixedR_against4h (live version)
  backward compatible: yes, identical in 191 of 191 sessions

defaults (compatibility only)
  backward compatible: yes, identical in 191 of 191 sessions
```

The guard only allows runs that start with `cd <copy> &&`, so the tool was started from the copy by its full path. It finds its folders from
its own location, so this makes no difference.

**Not checked:** the other eight presets with the switches off (the tool checks the base preset and the defaults), and the settings
screen in a browser.

## Changed files

- `apps/web/lib/tv/ar-strategy.ts`
- `apps/web/lib/tv/ar-shared.ts`
- `apps/web/lib/tv/ar-range-push.test.mjs` (new)
- `apps/web/components/tv/setting-names.ts`
- `apps/web/components/tv/indicator-dialog.tsx`
- `research/specs/orderflow-course-ar-model.md`

Two links to the main checkout's `node_modules` were added in the copy (top folder and `apps/web`).
