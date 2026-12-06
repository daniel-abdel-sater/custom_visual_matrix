# §5.9 — Declaring `general.filter` makes Power BI ignore selections [retry-lesson]
[date: 2026-12-06] [retry-lesson: yes] [scope: PBI]

**Context**: A selection-based visual (table mapping, `selectionManager.select` with `withTable` ids) also declared `"general": { "filter": { "type": { "filter": true } } }` for an optional `applyJsonFilter` path.

**Problem**: Clicks never cross-filtered other visuals. An on-visual diagnostic showed `select()` resolving, `hasSelection=true`, valid identities, `allowInteractions=true`, no persisted JSON filter — and still nothing filtered.

**What was tried first (and failed)**:
1. Clearing a leftover JSON filter before `select()` — no effect.
2. Header clicks selecting the union of their cells' ids (§5.3) — selection worked, still no filtering.

**Root Cause**: The `filter`-typed property in capabilities makes Power BI treat the visual as a filter / slicer visual. For those, only JSON filters (`applyJsonFilter`) reach other visuals; selection-based cross-filtering is ignored.

**Solution**: Pick ONE mechanism per visual.
- Selection-driven (cell / point clicks): do NOT declare `general.filter`.
- Filter-driven (slicers, search, `applyJsonFilter`): declare it (§5.8) and don't rely on `select()` to filter the page.
If both are needed, the JSON-filter path has to carry the cross-filter on its own (watch §11.0f self-filtering).

**Impact**: Matrix 1.0.14.0 — removing the declaration fixed cross-filtering immediately (confirmed in Desktop).
