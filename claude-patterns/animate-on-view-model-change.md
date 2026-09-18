# §P38 — Re-rank / reorder animation: FLIP only when the view model changed
[date: 2026-09-19] [scope: PBI]

**Context**: A visual that rebuilds its DOM behind a render key (§P4) wants rows to slide to their new position and bars to resize when the data changes (sorted lists, leaderboards).

**Problem**: The render key also changes on resize and on every style edit. Animating on every rebuild makes rows wobble while the user drags the tile or changes a font size. And widths written as `max(var(--min), X%)` don't transition reliably.

**Root Cause**: One key mixes "what is drawn" (view model) with "how / where it is drawn" (settings, viewport), so the renderer can't tell a data change from a layout change.

**Solution**:
- Split the key: `vmKey = JSON.stringify(vm)`, full key = `vmKey + "|" + JSON.stringify([settings, width, height])`. Animate only when `vmKey !== lastVmKey`. Reset `lastVmKey` when a landing page or message replaces the rows, so the next data draw starts fresh.
- FLIP in the renderer: snapshot each row's `getBoundingClientRect().top` and bar `left` / `width` by row key before `replaceChildren`. After the rebuild, read all the new tops first, then write the start state: `translateY(old - new)`, the old bar geometry, `opacity: 0` for new rows, and a bar of width 0 at the zero line on the very first draw. Set inline `transition: none` on each row for that start state (rows usually carry an opacity transition for selection dimming, which would otherwise fire), force a reflow (`void rows.offsetHeight`), add an `animating` class that holds the transitions, clear the inline styles to the final values, and remove the class after the duration (§P17).
- Bar width as a plain `%` plus CSS `min-width`, never `max()`, so `width` interpolates.
- Skip the animation above a few hundred rows (measuring every row costs more than it shows), and add a `prefers-reduced-motion` guard with `transition: none !important`.
- Offer a format toggle ("Animate changes", default on).

**Impact**: Rows glide on cross-filter, slicer and sort changes, and stay still on resize and style edits. The first draw grows the bars from the zero line.
