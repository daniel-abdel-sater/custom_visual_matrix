# L11 — Labels right of the bar: one-line rows, subgrid columns, sticky headers
[date: 2026-09-21]

**Context**: v1.6.0.0. The owner wanted the value label off the top of the bar and into a column at the right, headed "Total", and the same choice for Percent, Detail, Target and Compare to — each shown or hidden.

**Problem**: The card had two layouts hard-wired to one setting (Category → Label position): *above* = head line (name + every number) with the bar below, *inline* = a grid `[name][bar][value][pct][detail]`. Per-label positions cut across both, and the columns have to line up across every row plus a header row.

**Root Cause / constraints**:
- Rows are grid items of `.rb-rows` with `grid-template-columns: subgrid`, so any new cell has to be a direct child of the row, in a fixed order, with a placeholder when a level hides it (Grouped display) — otherwise the columns shear.
- `Category → Label position` and a per-label position can contradict each other: a column means one line per bar, which is what "Inline left" already meant.
- Reports already saved with *Inline left* have no `position` in `metadata.objects`, and the new default is "Above bar", so a naive default would silently relayout them.

**Solution**:
1. **Per-label `position`** (`above` / `right`) on Value, Percent, Detail, plus `showValue` + `position` on Target and Compare. `labelPlan()` in `renderer.ts` returns the labels that are on, in card order, each flagged `right`.
2. **One grid, two homes**: the row is a grid when any label is right (or the name is inline). Its cells are `[name][.rb-barcell][…columns]`; labels left "Above bar" render in `.rb-abovebar` *inside* the bar cell, above the track. Nothing changes when no label is right — the old head-line markup is untouched.
3. **Legacy migration through `isSet`** (parent §3.0): `posOf()` returns "right" for a label whose `position` is absent from `metadata.objects` while the category is inline — so old inline reports keep their columns, and any explicit choice wins. `showThemeDefaults()` mirrors the same value into the pane so the dropdown shows what is drawn.
4. **Header row**: a `.rb-colhead` sibling of the rows, also `grid-template-columns: subgrid`, with two empty cells for name and bar. `position: sticky; top: 0` keeps it while the rows scroll (the rows container is the scroller). Text = the author's "Column header" else the field's `displayName`, resolved in the model as `vm.columnHeaders`.
5. **Name column**: `fit-content(45%)` until the author sets Category → Label width (0 = auto), so names stay full-length without starving the bar.
6. **Disabled, never hidden** (project rule): a column greys out Category → Label position ("a column puts the name on the bar's line") unless the category is already inline — that exception matters, or an inline report with migrated columns could never switch back.

**Impact**: The card can be a matrix-like table without a second visual. Watch for: Target/Compare columns format with their own format string and auto display units (`columnFormatter(col, culture, 1, null, maxAbs)`), and they are only formatted when `showValue` is on — formatting 10k rows twice more is not free (§P37).
