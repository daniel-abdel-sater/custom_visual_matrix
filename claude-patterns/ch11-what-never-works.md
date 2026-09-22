## 11. What Never Works (PBI-Specific)

- **`categories.select: [fieldA, fieldB]` for independent selection** — cross-join creates composite identities. Use `for.in` + `group.by`
- **`select(ids, true)` (toggle mode) for category clicks** — unpredictable toggling
- **Reading aggregate values from a single row in cross-joined view** — PBI evaluates measures in per-row filter context
- **`withSeries()` alone for drillthrough** — PBI doesn't recognize series-only identities
- **Reusing a data role across multiple `dataViewMappings` in categories**
- **Calling `selectionManager.select()` from inside `update()` for external filter** — creates feedback loop
- **Reusing `selectionId` references across `update()` cycles** — filtered DataView has incomplete identity expressions. Always use fresh `selectionId`
- **Using `String(rowIndex)` as element ID with cross-filtering** — PBI reassigns row indices when filters change. Use content-based keys
- **`selectionManager.select().then(() => renderAll())` without updating `selectedIndices`** — render runs but no elements get dimmed/selected classes
- **`VisualUpdateType` bitmask to distinguish data vs settings changes** — PBI fires `type=2` for both. Use Data Hash Gate pattern
- **`Number(val) || default` for numeric settings** — treats `0` as falsy. Use `val != null ? Number(val) : default`
