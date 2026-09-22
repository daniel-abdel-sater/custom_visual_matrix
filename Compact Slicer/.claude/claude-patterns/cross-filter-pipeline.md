# L1 — Compact Slicer: Cross-filter pipeline (project-specific notes)
[date: 2026-05-14] [scope: PBI]

**See also**: parent `claude-patterns/retry-self-filter-blocks-outbound.md` (§11.0f) — the generalized retry-lesson for slicer-shaped visuals.

**Context**: This visual's whole purpose is to filter other visuals. The filter pipeline spans three files and one capability declaration.

**Files involved**:
- `capabilities.json` — declares `general.filter` (type `{ "filter": {} }`, NO selfFilter) + root flags
- `src/filter.ts` — `buildNumericFilter`, `buildDateFilter`, `applyFilter`, `clearFilter`, `getFilterTarget`, `readExistingFilter`
- `src/visual.ts` — `applySlicerFilter()` orchestrator (state validation, open-bound fallback, dispatch)
- `src/slicer.ts` — user interaction → debounced `onFilter` callback

**Pipeline (outbound — this visual filters others)**:
```
slicer.ts: user drags thumb / types value
  → debounce 200ms (scheduleFilter)
  → commitFilter → onFilter callback
visual.ts: applySlicerFilter(state)
  → de-dupe via lastAppliedKey
  → handle "all empty" → clearFilter
  → handle open-bound (between with one missing) → fill from domainSnapshot
  → buildNumericFilter / buildDateFilter (filter.ts)
  → applyFilter → host.applyJsonFilter(filter, "general", "filter", merge)
```

**Pipeline (inbound — others filter this visual)**:
```
PBI: cross-filter or filter-pane change
  → dataView contracts (values array shrinks)
visual.ts: update()
  → readExistingFilter (reflect any persisted filter in state)
  → snapshot logic: hold domain if user's own filter active, else refresh
  → slicer renders with thumbs clamped to current domain
```

**Filter target derivation** (the bit that determines which model column gets filtered):
```typescript
queryName  = src.queryName   // e.g. "dimdate.Day"
displayName = src.displayName // e.g. "Day"
firstDot   = queryName.indexOf(".")
table  = queryName.substring(0, firstDot)  // "dimdate"
column = displayName                        // "Day"
```
Use **first dot** (`indexOf`), not last — this matches Microsoft's documented pattern. Last-dot variants break for some sources.

**Why this works (and the alternatives that don't)**:
- We do NOT use `selfFilter:true` — that flag silently blocks outbound filter propagation on current PBI versions. The self-filter shrink it would prevent is handled in JS via `domainSnapshot` instead.
- We DO use `supportsSynchronizingFilterState:true` at the capabilities root — without it, PBI doesn't register the visual with its filter-state pipeline, and `applyJsonFilter` calls reach `persistJsonFilter` internally but never propagate to other visuals.

**Common user-side gotcha** (NOT a code issue): in PBI Desktop, Edit Interactions defaults to **none** for custom visuals. User must select the slicer → Format ribbon → Edit interactions → click the filter icon (not the highlight icon, not the slash icon) above each target visual.

**Diagnostic**: if the filter chain looks correct but other visuals don't respond, log `dv.metadata.objects.general.filter` on the next `update()`. If it's `undefined`, PBI rejected the filter at the propagation layer (almost always `selfFilter` or missing sync flag). If it's defined (in Tuple format — `fromValue`/`whereItems`), PBI accepted it and the issue is downstream (Edit Interactions or relationship gap).

**Column-rebind invalidation** (live-update pipeline pattern):
`persistProperties` writes `general.state` as a column-agnostic JSON blob. When the user rebinds the Field role to a different column, the persisted state from the previous column is still there in `dv.metadata.objects.general.state` — without invalidation, the slicer would render the previous column's values against the new column's domain. The fix:
- Persisted state is tagged with `colKey: this.lastColKey` on every write
- On read, only restore if `parsed.colKey === colKey` (the current column)
- On column change (detected via `this.lastColKey !== colKey`), reset `this.defaults`, `this.defaultsCaptured`, `this.lastAppliedKey`, and `this.domainSnapshot` so nothing column-specific leaks into the new render

This is the **stale-cache-after-rebind** flavor of the three-tier render pipeline antipattern: managers (or `this`) holding state that survives an input change. Per `generic-pbi-live-update-pipeline` §4, the input-change signature (here: `queryName`) gates the cache.
