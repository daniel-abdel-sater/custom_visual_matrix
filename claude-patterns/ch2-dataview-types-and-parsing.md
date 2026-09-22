### 2.1 DataView Mapping Types

**Categorical with cross-join** (`categories.select: [A, B]`):
- Both fields go into `categories` array, one row per (A × B) combination
- Every row identity is composite (contains both fields)
- Cannot build a pure single-field selectionId

**Categorical with category + series** (`for.in: A` + `group.by: B`):
- A goes into `categories[0]` (one entry per unique value)
- B becomes a series grouper in `values`
- `withCategory(cats0, i)` = A only; `withCategory(cats0, i).withSeries(values, grp)` = A + B
- Access grouped data via `cat.values.grouped()`

**Table** (`table.rows.select`):
- Flat row access via `dv.table.columns` + `dv.table.rows`
- Use a `colIdx()` helper to find column indices by role name:
```typescript
function colIdx(cols: any[], role: string): number {
  return cols.findIndex((c) => c.roles?.[role]);
}
```

### 2.2 Separated Identity Axes

When a visual needs two grouping fields with **independent** selection and drillthrough, use `for.in` + `group.by`:

```json
"categorical": {
    "categories": { "for": { "in": "primaryGrouping" } },
    "values": {
        "group": {
            "by": "secondaryGrouping",
            "select": [ ...measures... ]
        }
    }
}
```

Reading grouped values:
```typescript
const valueGroups = cat.values.grouped();
for (let i = 0; i < cats0.values.length; i++) {
    for (const grp of valueGroups) {
        const vSeries = grp.values.find(v => v.source.roles["value"]);
        const val = vSeries.values[i];
    }
}
```

### 2.3 Aggregation Across Grouped Values

Sum measures across all series groups per category for category-level totals. Never read from a single row index — PBI evaluates measures in per-row filter context, so a single row only reflects one sub-group.

### 2.4 group.by Creates Global Groups

PBI's `group.by` mapping creates one group per unique secondary value across ALL categories globally. Non-matching (category, secondary) combinations have null measure values but still appear as groups. Filter in `parseData()`:
```typescript
if (tblVal == null && (v === 0 || !isFinite(v))) continue;
```

### 2.5 Percentage Measures Cannot Be Summed Across Groups

Percentage measures are evaluated at (category × secondary) filter context. The denominator changes per context, so per-group values cannot be meaningfully summed/averaged. Keep count-based measures in the data model. Add a "Show as %" toggle in the visual that computes `value/max × 100%` from correctly-summed counts.

### 2.6 MappedFields Pattern

Track which data roles are actually connected so UI can conditionally show/hide elements:
```typescript
interface MappedFields { fieldA: boolean; fieldB: boolean; }
if (role in this.mappedFields) (this.mappedFields as any)[role] = true;
```

### 2.7 Date Handling

- PBI sends date column values as JavaScript `Date` objects, NOT strings
- Always check: `if (val instanceof Date) return formatDate(val);`
- Beware timezone shifts on UTC dates — use `getMonth()`, `getDate()`, `getFullYear()` directly

### 2.8 dataReductionAlgorithm

Set `"top": { "count": N }` in capabilities on the `categories` block. Default is 1000. Use 500 for complex visuals with heavy per-row rendering. Use up to 30000 for simple table/list views.

### 2.9 Highlight Mode: Cross-Filter Data

PBI sends cross-filter highlights via `dataView.categorical.values[].highlights[]`. Each value column has a parallel `highlights` array — `highlights[i]` is non-null if category `i` is highlighted, null if not.

```typescript
const catValues = dataView.categorical?.values;
let hasHighlights = false;
const highlighted = new Set<string>();
if (catValues) {
    for (const col of catValues) {
        if (col.highlights) {
            hasHighlights = true;
            for (let i = 0; i < cats0.values.length; i++) {
                if (col.highlights[i] != null) {
                    highlighted.add(String(cats0.values[i]));
                }
            }
        }
    }
}
```

- `"supportsHighlight": true` must be in capabilities.json
- Highlight data only appears when another visual cross-filters this one
- Apply dimming AFTER render (DOM must exist)
- **PBI filter→highlight mode switch**: at ~3 slicer values, PBI switches from sending only filtered rows to sending ALL rows with a highlight overlay. Use highlight set diff as the alternative signal.
