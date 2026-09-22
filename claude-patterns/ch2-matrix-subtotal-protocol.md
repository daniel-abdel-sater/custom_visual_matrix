### 2.10 Matrix Subtotal Emission Protocol (CRITICAL)
[date: 2026-05-05]

PBI's matrix `subtotals` API is the ONLY way to get per-category subtotal nodes and a grand-total node in `matrix.rows.root.children`. Without it, `parseData` only sees leaf cells — gauge values for non-additive measures end up as 0, Overall card has no authoritative source. Four traps that all silently break subtotal emission. **All four must be avoided simultaneously** or no subtotal nodes appear.

#### Trap 1 — Two distinct roles in `rows.select` array

```json
"rows": {
    "select": [
        { "for": { "in": "category" } },
        { "for": { "in": "tableCategory" } }
    ]
}
```

PBI does NOT recognize this as a hierarchy. `select` is for `values` (selecting measures), not `rows` (which expects ONE Grouping role). Result: flat tree, no subtotals, no grand total. Fix: use multi-bind on a single role OR split across `rows` + `columns` axes.

#### Trap 2 — Incomplete `subtotals` capability block

The Microsoft "Total and Subtotal API" auto-enables ONLY when ALL 5 switch mappings are declared. Partial declaration silently disables the entire feature.

REQUIRED 5 (per the SampleMatrix reference):

```json
"subtotals": {
    "matrix": {
        "rowSubtotals":            { "propertyIdentifier": { "objectName": "subTotals", "propertyName": "rowSubtotals" },         "defaultValue": true },
        "rowSubtotalsPerLevel":    { "propertyIdentifier": { "objectName": "subTotals", "propertyName": "perRowLevel" },          "defaultValue": false },
        "columnSubtotals":         { "propertyIdentifier": { "objectName": "subTotals", "propertyName": "columnSubtotals" },      "defaultValue": true },
        "columnSubtotalsPerLevel": { "propertyIdentifier": { "objectName": "subTotals", "propertyName": "perColumnLevel" },       "defaultValue": false },
        "levelSubtotalEnabled":    { "propertyIdentifier": { "objectName": "subTotals", "propertyName": "levelSubtotalEnabled" }, "defaultValue": true }
    }
}
```

Plus the matching `objects.subTotals.properties` block declaring the 5 bool properties + a `displayName: "Subtotals"`. Even when the visual uses only the rows axis, declare the column ones — partial declaration kills emission. **Don't include `rowSubtotalsType`** — its ItemDropdown serializes as an object, not the plain string PBI's matrix engine expects.

#### Trap 3 — `defaultValue: true` is NOT enough

PBI reads `dv.metadata.objects.subTotals.rowSubtotals` at query time. If the property is absent (which is the default state for new reports — capability defaults aren't auto-persisted), the matrix engine treats subtotals as not-engaged and emits no subtotal nodes. The user has to manually toggle Row Subtotals ON in the format pane, OR the visual must `persistProperties` once on first load:

```typescript
const _stMeta = (dataView?.metadata?.objects as any)?.subTotals;
if (dataView && (_stMeta == null || _stMeta.rowSubtotals == null)) {
    this.host.persistProperties({
        merge: [{
            objectName: "subTotals",
            properties: { rowSubtotals: true },
            selector: null
        }]
    });
}
```

This makes the visual "always-on" without exposing the SubTotals card to the user. Hide via `(s.subTotals as any).visible = false` in `getFormattingModel`. Bonus: add `expandCollapse + drilldown` declarations — the docs note that expand/collapse forces totals to appear regardless of state.

#### Trap 4 — `dataReductionAlgorithm: { window: ... }` triggers segmented delivery

When the rows axis declares `window`-style data reduction:

```json
"rows": {
    "for": { "in": "category" },
    "dataReductionAlgorithm": { "window": { "count": 500 } }
}
```

PBI splits delivery into segments. With `rowSubtotalsType: "Bottom"` (the default), subtotal nodes are placed in the FINAL segment. The visual's first `update()` call only receives segment 1 — leaf data. Subtotals exist in PBI's engine but never reach the visual unless `host.fetchMoreData(true)` is called.

For most visuals (a few hundred categories), DROP the data reduction entirely:

```json
"rows": { "for": { "in": "category" } }
```

If you genuinely need >30k rows, implement `fetchMoreData` + check `dataView.metadata.segment` in `update()`:

```typescript
if (dataView?.metadata?.segment) {
    this.host.fetchMoreData(true);
    return;
}
```

#### Reading the emitted tree

When all 4 traps are avoided, PBI emits:

```
matrix.rows.root.children:
  ├── catA   (non-leaf, no .values directly)
  │     ├── leaf children
  │     └── (isSubtotal: true)  ← per-category subtotal cell — gauge value lives here
  ├── catB ...
  └── (isSubtotal: true)         ← grand total — Overall card source
```

Reading code:
```typescript
const grandTotal = matrix.rows.root.children.find(c => c.isSubtotal);
const overallVal = grandTotal?.values?.[valueIdx]?.value;

for (const catNode of matrix.rows.root.children) {
    if (catNode.isSubtotal) continue;
    const isLeaf = !catNode.children?.length;
    const sub = isLeaf ? catNode : catNode.children.find(c => c.isSubtotal);
    const categoryVal = sub?.values?.[valueIdx]?.value;
}
```

#### Bonus — rows × columns axes (TWO-slot UX)

When the visual wants two NAMED field-well slots (e.g. "Category" + "Segment"), use both axes:

```json
"matrix": {
    "rows":    { "for": { "in": "category" } },
    "columns": { "for": { "in": "tableCategory" } },
    "values":  { "select": [{ "bind": { "to": "value" } }, ...] }
}
```

Cell indexing: `rowNode.values[k]` where `k = colLeafIdx * numMeasures + measureIdx`. Per-row column subtotal lives at the column-axis `isSubtotal` leaf — that's the per-category gauge value cell. Grand-total row × column-subtotal column = Overall gauge. Grand-total row × per-segment columns = Overall pie / bubble slice values. ISINSCOPE works naturally on both axes — `ISINSCOPE(category) && ISINSCOPE(segment)` for cell, `ISINSCOPE(category)` only for row subtotal, `ISINSCOPE(segment)` only for column subtotal at grand total, neither for the visual-wide grand total.

#### Diagnostic checklist when subtotals don't fire

1. Log `matrix.rows.root.children.length` vs the count of distinct categories. If equal → no grand-total node → trap 1, 2, 3, or 4
2. Log first row node's `.children` and look for `isSubtotal: true` — if missing → traps 2 / 3 / 4
3. Log `matrix.rows.levels` — confirms hierarchy IS recognized (rules out trap 1)
4. Try toggling Row Subtotals manually in format pane (requires SubTotalsCard visible). If subtotals appear after toggle → trap 3 (need persistProperties)
5. Remove `dataReductionAlgorithm` → if subtotals appear → trap 4

#### Sources

- Chart Multiplier matrix migration, 2026-05-05
- Microsoft SampleMatrix: https://github.com/microsoft/Powerbi-Visuals-SampleMatrix
- Total/Subtotal API docs: https://learn.microsoft.com/en-us/power-bi/developer/visuals/total-subtotal-api
