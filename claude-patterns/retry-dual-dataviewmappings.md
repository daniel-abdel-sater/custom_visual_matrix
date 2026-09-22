## 11.1 Dual dataViewMappings Role Collision (CRITICAL)

Two `dataViewMappings` that share ANY data role (even via different access patterns like `categories` vs `group.by`) cause PBI's query engine to crash with `additionalProjections` errors. The `max: 0` constraint approach does NOT prevent the collision — PBI sees the shared role in both mappings regardless. The error message gives no hint that the root cause is the capabilities structure.

**Solution**: Always use a single `dataViewMapping`. Choose the right data shape for the feature:

| Shape | Technique | When to use | Dedup needed? |
|---|---|---|---|
| **Nested containment** | `for.in` + `group.by` | One dimension contains the other (category → sub-rows). PBI produces a nested structure via `grouped()` | No — PBI handles grouping natively |
| **Time-series per entity** | Cross-join (both fields in `categories.select`) | You need `(entity, date, value)` triplets — the Cartesian product IS the right data shape for plotting x/y points per entity | Yes — `parseData()` must aggregate non-chart fields (counts → sum, text → first non-blank, categories → first row value) |

**Rule**: Never use dual dataViewMappings with shared roles. Always collapse to one mapping. The cross-join isn't always a workaround — for time-series it's the correct shape.
