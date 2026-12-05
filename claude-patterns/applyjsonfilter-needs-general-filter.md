# §5.8 — [PBI] `applyJsonFilter` needs `general.filter` declared in capabilities
[date: 2026-12-05] [scope: PBI]

**Context**: Smart Search cross-filters with `selectionManager.select(ids)` and only uses `host.applyJsonFilter(filter, "general", "filter", ...)` to blank the page: a sentinel value nobody has when a search matches nothing, and the Require Selection mode.

**Problem**: `capabilities.json` had no `general` object. The visual still built, and the `applyJsonFilter` calls threw no error. Selection-based cross-filtering worked, which hid the gap.

**Root Cause**: `applyJsonFilter(filter, objectName, propertyName, action)` persists the filter into that object/property. If `general.filter` (type `filter`) isn't declared, the host has nowhere to store it, so other visuals never get the filter. Every slicer of ours whose outbound filter works (Compact Slicer, Advanced Date Slicer) declares it.

**Solution**: Declare it whenever the visual calls `applyJsonFilter`, even as a side path:
```json
"general": {
    "properties": {
        "filter": { "type": { "filter": {} } }
    }
}
```
Use the empty form. `selfFilter: true` blocks the outbound filter (§11.0f).

**Check**: `grep -n applyJsonFilter src/` → if there's a hit, `capabilities.json` must have `general.filter`. In Desktop, after the call, the next `update()` should show `dv.metadata.objects.general.filter` set.

**Impact**: Silent. Only the JSON-filter paths fail, so a visual can look like it filters fine while its "no match" / "empty until selected" behaviour does nothing. Fixed in Smart Search 1.0.1.0. Not yet confirmed in Desktop: the fix comes from comparing with the working slicers and from the API contract.
