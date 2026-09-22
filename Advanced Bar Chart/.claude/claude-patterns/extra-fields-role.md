# L12 — A repeatable "Extra fields" role: n columns from one well, each with its own settings
[date: 2026-09-22]

**Context**: v1.7.0.0. The owner wanted a well that takes up to four columns or measures, each drawn as its own column before or after the bar, with full per-field control (position, header, colour, size, alignment, width).

**Problem**: A role bound several times has no per-item place to hang settings — capabilities properties are flat, and a format group created per bound field never receives saved values (§3.8). The values also have to be found among the matrix value sources without assuming an order, and a text column and a measure must both survive the same code path.

**Root Cause / constraints**:
- `capabilities.json` has no notion of "the third field in this well", so per-slot settings must be flat properties with the slot number in the name (`position3`, `color3`, …), read back into a fixed-length array.
- A repeated role arrives as several entries in `matrix.valueSources`, identified only by `roles["extra"]`; their positions interleave with every other measure role.
- Per-row inline styles for four columns × 10k rows is the kind of work §P37 exists to prevent.

**Solution**:
1. **Role**: `kind: "Measure"` (it then accepts a text column too, aggregated as First), `"extra": { "max": 4 }` in the mapping conditions, and `{ "for": { "in": "extra" } }` in `matrix.values.select` — exactly the `tooltips` pattern.
2. **Parser**: `sources.map((s, i) => s.roles?.["extra"] ? i : -1).filter(i => i >= 0).slice(0, MAX)` gives the slots in well order; each row reads them with the same `cell()` helper as every other measure, so the legend-leaf mapping is shared.
3. **Settings**: a `CompositeCard` with `MAX` **static** groups (§3.8 / L9), shown and renamed per update from the bound columns' `displayName`. Slot n's slices are named `position${n}`, `header${n}`, … matching the capability properties one for one.
4. **Model**: format a number with the column's own format string (`columnFormatter(col, culture, 1, null, maxAbs(...))`), show a string as it arrives, and mark the column `numeric` only when no cell is text — that flag drives Auto alignment. The "Other" row leaves the cells blank: summing a text column or an average would lie. Every value is repeated in the tooltip, so an ellipsis never hides data.
5. **Renderer**: the extras split into `before` and `after` arrays and become grid tracks around the bar — `[name][before…][1fr][built-ins…][after…]`. Per-slot CSS variables (`--rb-x3-c`, `-s`, `-j`, `-t`) are set **once on the rows container**, with one class per slot (`.rb-x3`), so no row carries inline styles.
6. Width `0` = `fit-content(20%)`; a number = `minmax(0, Npx)`. `min-width: 0` + ellipsis on the cell, and the full text in `title`.

**Impact**: The card can carry its own small table without a second visual. The same shape works for any "n of a kind" well (extra tooltips, extra targets, series rules). Watch for: the slot count lives in three places (capability max, `MAX_EXTRAS`, `MAX_EXTRA_FIELDS`) — keep them equal; and a bound Extra field forces the one-line row, so it greys out Category → Label position exactly like a label moved right (L11).
