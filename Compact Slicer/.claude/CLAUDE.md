# Compact Slicer — Project Knowledge

> Patterns folder: see claude-patterns/

## Quick Reference
- **Stack**: TypeScript + pbiviz, `powerbi-visuals-api` 5.x, LESS for styling
- **Build**: `npx pbiviz package` (run from project root)
- **Visual type**: Custom slicer — compact / space-efficient filter control for Power BI reports
- **Status**: v1.0 complete — builds clean, .pbiviz produced
- **Build cmd**: `npx pbiviz package` (run from project root — pwsh cert warning is harmless)
- **Entry point**: `src/visual.ts` → `NumericSlicer` class in `src/slicer.ts`
- **Key constraint**: `populateFormattingSettingsModel(VisualSettings, dv)` not `createFormattingSettings`
- **Filter target**: derived from `cat.source.queryName` in `filter.ts:getFilterTarget()` (first dot for table, `displayName` for column — Microsoft's documented pattern)
- **Outbound filter capability**: `"filter": { "type": { "filter": {} } }` — **NO `selfFilter:true`** (it silently blocks outbound cross-filter; see parent §11.0f)
- **Required capability root flags** for slicers: `supportsSynchronizingFilterState:true`, `supportsHighlight:false`, `supportsMultiVisualSelection:false`
- **Self-filter shrink prevention**: handled in JS via `domainSnapshot` (held while filter active, refreshed when cleared or column changes) — NOT via `selfFilter:true`
- **Open-bound fallback**: in `between` mode, missing `a` → `domainMin`, missing `b` → `domainMax` (applied in `applySlicerFilter`). Without this, dragging only one thumb silently calls `clearFilter` because `parseFloat('')` is NaN.
- **Initial state hydration**: when no persisted state and no `Default Selection` measure, `state.a`/`state.b` are filled from `domainSnapshot` so inputs never render empty
- **Column-rebind invalidation**: persisted state is tagged with the column's `queryName` (saved as `colKey`); on read the saved state is restored only if its `colKey` matches the current binding. Otherwise it's ignored and the slicer re-hydrates from the new column's domain. On column change, `defaults`, `defaultsCaptured`, `lastAppliedKey`, and `domainSnapshot` are all reset. Without this, switching the Field binding kept the previous column's values in the inputs until a page switch.
- **Three-tier render in slicer.update()**: `update()` compares prev/new `mode + op + hasValue + menuOpen` to decide rebuild vs patch. Patch path updates input values, calls `positionSlider`, and toggles `nsl-sm` / `nsl-invalid` classes — no DOM destruction. Without this, every filter commit triggered a full DOM rebuild via the PBI update round-trip, causing a visible blink on drag and intermittent double-rebuild on operator cycle (local `render()` + commit-driven `render()`).

## Lesson Index
| ID | Topic | File | Relevant when… |
|----|-------|------|-----------------|
| L1 | Cross-filter pipeline (full stack) | claude-patterns/cross-filter-pipeline.md | Anything touching `applyJsonFilter`, filter target, or capability filter declaration. See parent §11.0f for the retry-lesson. |
| L2 | [PBI] Sanitize settings after populate (theme wildcard → `undefined` dropdown) | claude-patterns/theme-wildcard-sanitize.md | Adding/changing any format-pane dropdown or number; theme-related crashes. Parent §3.9. |
