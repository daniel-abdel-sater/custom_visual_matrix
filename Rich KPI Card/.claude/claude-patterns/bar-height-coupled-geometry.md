# L12 — Progress bar height: find every coupled value first
[date: 2026-09-22] [retry-lesson: no] [scope: PBI]

**Context**: Request was "add a control for the bar height." The progress track was
hardcoded `calc(var(--s) * 6px)`.

**Problem**: Making the track height a setting is one line. Doing only that line produces
a visibly broken bar at any non-default height: at 20px the marker tick (fixed 12px) floats
inside the track instead of straddling it, the marker label lands *on* the bar, and the
3px radius reads as a rectangle instead of a pill.

**Root Cause**: Four other values were silently derived from the 6px track by a previous
author and written as literals:
`track radius 3px` (= h/2), `fill radius 3px` (= h/2), `marker height 12px` (= h + 6),
`marker label top 10px` (= h + 4). Nothing named the dependency, so it only surfaces when
the base value moves.

**Solution**: One `--sc-bar-h` variable piped via the existing `fv()` helper (value x scale).
Every coupled value expressed as an arithmetic function of it:

| Rule | Was | Now | At h=6 |
|---|---|---|---|
| `.sc-prog-track` height | `6px` | `var(--sc-bar-h, ...)` | 6 |
| `.sc-prog-track` radius | `3px` | `calc(var(--sc-bar-h, ...) / 2)` | 3 |
| `.sc-prog-fill` radius | `3px` | `calc(var(--sc-bar-h, ...) / 2)` | 3 |
| `.sc-prog-target` height | `12px` | `calc(var(--sc-bar-h, ...) + var(--s) * 6px)` | 12 |
| `.sc-prog-target-lbl` top | `10px` | `calc(var(--sc-bar-h, ...) + var(--s) * 4px)` | 10 |

Marker `top: -3px` is left alone — paired with height `h + 6` it keeps the tick 3px proud
on both edges at any height, and the label keeps a constant 1px gap below it.

**Impact**: Every derived value is pixel-identical at the default, so existing reports do
not shift. Pure CSS-variable change, so it applies live with no DOM rebuild (parent P2/P26)
and `computeSettingsSig()` already covers it in the data hash.

**Rule**: before exposing a hardcoded dimension as a setting, grep the stylesheet for every
literal that is an arithmetic function of it. See [[percent-ring-auto-mode]].
