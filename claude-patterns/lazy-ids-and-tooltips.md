# §P37 — Large row counts: build selection ids and tooltips lazily
[date: 2026-09-18] [scope: PBI]

**Context**: A visual with up to 10,000 rows (e.g. `dataReductionAlgorithm.top.count: 10000`) rebuilt a selection id per row and formatted every row's tooltip lines on every `update()`, then hashed the whole view model into its render key (§P4).

**Problem**: profiling at 10k rows showed Power BI's number formatter dominating the view-model build (~220 ms) and 10,000 `createSelectionIdBuilder()` calls per update, even with nothing selected and nobody hovering.

**Root Cause**: ids and tooltip text are only needed on click, hover, context menu or an active selection, but were computed eagerly for every row.

**Solution**:
- Selection ids: keep the matrix/category node per row key; build the id on first use and cache it for the current update (`rowId(key)`, cleared at the start of each update). Selection dimming only builds ids when a selection exists.
- Tooltips: store a closure `tooltip: () => TooltipLine[]` in the view model and call it on hover. `JSON.stringify` skips functions, so tooltips also leave the render key without a replacer.

**Impact**: at 10k rows, 0 id builds per update (was 10,000) and the view-model build dropped ~37 % (220 → 139 ms). The remaining cost is formatting labels that are actually drawn; beyond that, only row virtualisation helps.
