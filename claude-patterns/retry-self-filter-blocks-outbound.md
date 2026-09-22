# G — Slicer/filter visual: `selfFilter:true` silently blocks outbound cross-filtering
[date: 2026-05-14] [retry-lesson] [scope: PBI]

**Context**: Built a custom slicer visual (Compact Slicer) that should filter other visuals on the page via `host.applyJsonFilter()`. Following the Microsoft-documented spec, declared the filter capability with `selfFilter: true` so the slicer's own data view isn't reduced by its own filter (preventing the "boundary collapse" self-filter loop).

**Problem**: Everything looked correct in the visual:
- Filter JSON well-formed (`filterType: 0`, valid `$schema`, correct `target`, correct `conditions`)
- `host.applyJsonFilter()` called with `("general", "filter", FilterAction.merge)` matching the capability declaration
- PBI's internal pipeline reached: `applyJsonFilter` → `persistJsonFilter` → `applyPropertyChanges` → `persistProperties`
- Other visuals on the page were **never filtered**
- `dv.metadata.objects.general.filter` came back `undefined` on the next update (the filter wasn't persisted as a cross-visual filter)

**Root Cause**: The declaration `"type": { "filter": { "selfFilter": true } }` in capabilities.json **prevents the filter from propagating to other visuals on certain PBI versions / report contexts**. PBI accepts the `applyJsonFilter` call, runs it through internal persistence, but does not route the filter as a live cross-visual filter. The visual essentially talks to itself.

Production slicers (e.g. Advanced Date Slicer) use the empty form `"type": { "filter": {} }` — no `selfFilter` — and rely on application-level logic to prevent the self-filter shrink instead.

The pasted-analysis claim that `text` vs `filter` was wrong was a red herring (the declaration was already `filter`). The actual delta vs working slicers was `selfFilter: true` + missing top-level filter-state flags.

**Solution**: Three coordinated changes:

1. **Remove `selfFilter: true`** from the filter capability:
   ```json
   "filter": { "type": { "filter": {} } }
   ```

2. **Add top-level filter-sync flags** to capabilities root (these register the visual with PBI's filter-state pipeline):
   ```json
   "supportsSynchronizingFilterState": true,
   "supportsHighlight": false,
   "supportsMultiVisualSelection": false
   ```

3. **Handle the self-filter shrink in JS** (replacing what `selfFilter:true` used to do): maintain a per-column `domainSnapshot` and hold it stable while the user's own filter is active. Refresh the snapshot only when:
   - the bound column changes (different `queryName`), OR
   - the user has no active filter (state.a and state.b both empty)
   
   This is the same approach the Advanced Date Slicer uses with its `widestMin/widestMax` tracker.

**Diagnostic that pinpoints this bug**: When the visual's `update()` receives a dataView, log `dv.metadata.objects.general.filter`. If your visual just called `applyJsonFilter` with a valid filter but the next update shows `general.filter = undefined`, PBI accepted the call but didn't propagate it. That's the `selfFilter` blocker. (If `general.filter` shows the filter back, the visual is correct and the issue is downstream — either Edit Interactions or a model relationship gap.)

**Companion gotchas** that often co-occur:

- **Edit Interactions defaults to "none"** for custom visuals in PBI Desktop (unlike native slicers). User must select the Compact Slicer → Format ribbon → Edit interactions → pick the **filter icon** (not highlight, not the slash) for every target visual.
- **`applyJsonFilter` doesn't fire for empty values**. If state has an unset bound (e.g. `{op: between, a: '', b: '4'}`), code must apply an open-bound fallback: missing `a` → `domainMin`, missing `b` → `domainMax`. Otherwise the slicer silently calls `clearFilter` (because `parseFloat('') === NaN`), and the user sees no filter applied even though they dragged a thumb.
- **`queryName` parsing**: use FIRST dot (`indexOf(".")`), not last. Microsoft's documented filter-target pattern is `table = queryName.substring(0, queryName.indexOf("."))`, `column = source.displayName`. Last-dot variants break for some column query names.
- **Filter persisted in PBI metadata is in Tuple/SQExpr format** (`filterType: 6`, `fromValue`, `whereItems`), NOT the Advanced filter format you sent. PBI converts internally. This is normal — don't try to "fix" it.

**Impact**: This bug is silent — the visual builds, runs, calls the right APIs, and looks correct in DevTools all the way down. Without comparing capability declarations against a known-working slicer, it's nearly impossible to diagnose. Cost ~6 retry attempts to discover.

**Reference repo**: `Compact Slicer/capabilities.json` after the fix is a clean template for any numeric/date range slicer.
