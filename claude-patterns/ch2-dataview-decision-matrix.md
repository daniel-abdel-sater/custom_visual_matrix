### 2.0 Decision matrix — pick the right dataView mapping FIRST (CRITICAL)
[date: 2026-05-05]

**Default to `matrix` mapping any time the visual has more than one categorical dimension.** Only reach for `categorical` when the visual is genuinely 1-category + 1-measure (line chart, single-axis bar, simple gauge).

#### Decision table

| Visual shape | Mapping | Why |
|---|---|---|
| Single category × single measure | `single` | Cheapest — visual just reads a scalar |
| Flat list of rows, no hierarchy needed, full-row drillthrough is OK | `table` | Works for any schema; identities are full-row only |
| 1 category + 1 series + measures, NO per-segment cross-filter or per-row FX | `categorical` (`for.in + group.by`) | Legacy/simple cases — accept the constraints below |
| **2+ category levels** OR per-segment FX OR per-level drillthrough OR schema-agnostic | **`matrix`** | All Grouping kinds (no aggregation), per-level identities, FX works at every level |
| Time-series with category breakdown, no per-axis identity needed | `categorical` cross-join | Composite identity only (parent §2.1 caveat) |

#### Why categorical breaks for multi-dimensional visuals

1. **`for.in + group.by` allows ONE series grouper, not multiple** — if you need yCategory AND plottedValue AND legend as independent dimensions, categorical can't express it cleanly.
2. **Categorical text columns inside `values.group.select` get auto-aggregated** — PBI forces them to `Measure` kind ("First X" prefix), which is fragile across schemas (especially star/snowflake where the column lives in a dim table).
3. **Inner-grain (`withSeries`) identities are index-only** `{identityIndex: N}` (parent §11.0). FX rules can't persist per-instance output, drillthrough scope is murky, cross-filter from outer visuals breaks.
4. **Cross-join in `categories.select` makes single-field identities impossible** (parent §2.1) — lane/category-only drillthrough is gone.
5. **Star/snowflake compatibility is conditional** on aggregation choice + relationship traversal — silently breaks for some users.

#### Why matrix solves all of these

1. **Row hierarchy supports N levels of `Grouping` fields** — no aggregation needed, no "First X" prefix.
2. **Each node carries a real identity expression** (not index-only). FX rules attach cleanly per leaf via `node.objects`.
3. **`host.createSelectionIdBuilder().withMatrixNode(node, levels)` chained** from root → target node builds level-precise identities. Calling once at level 0 = level-0-only filter; chaining to level 2 = full path filter.
4. **PBI handles relationships natively** — works in flat / star / snowflake / hybrid schemas without special handling.
5. **`dataReductionAlgorithm` supported on `rows`** (and `columns`).
6. **`supportsHighlight` works** via `leaf.values[idx].highlight` per leaf.

#### Symptoms that mean "you should have used matrix from the start"

If 2+ of these are present in a categorical-mapped visual, plan a migration to matrix:
- Field-well shows "First X" / "Min X" prefix on a column the user expects to be categorical
- Cross-filter from a sibling visual fails to dim correctly
- Drillthrough from a "category-only" right-click filters by more than just that category
- FX rule UI accepts the rule but no per-row output appears (parent §11.0 retry-lesson)
- Star / snowflake schema users complain the dim-table column isn't propagating
- You're writing per-row workarounds (Mode 0 measure roles) that wouldn't be needed otherwise

#### Matrix implementation cheat sheet

Capabilities:
```json
"dataViewMappings": [{
    "matrix": {
        "rows": {
            "select": [
                { "for": { "in": "level0Role" } },
                { "for": { "in": "level1Role" } },
                { "for": { "in": "level2Role" } }
            ],
            "dataReductionAlgorithm": { "top": { "count": 5000 } }
        },
        "values": {
            "select": [
                { "for": { "in": "measure1" } },
                { "for": { "in": "measure2" } }
            ]
        }
    }
}]
```

Parser scaffold:
```typescript
const matrix = dv?.matrix;
if (!matrix?.rows?.root?.children?.length) return EMPTY;
const rowsLevels = matrix.rows.levels ?? [];
const valueSources = matrix.valueSources ?? [];

// Detect role → level index
let level0Idx = -1, level1Idx = -1, level2Idx = -1;
rowsLevels.forEach((level, idx) => {
    for (const s of (level.sources ?? [])) {
        if (s.roles?.["level0Role"]) level0Idx = idx;
        if (s.roles?.["level1Role"]) level1Idx = idx;
        if (s.roles?.["level2Role"]) level2Idx = idx;
    }
});

// Detect role → valueSource index
let measure1Idx = -1, measure2Idx = -1;
valueSources.forEach((src, idx) => {
    if (src.roles?.["measure1"]) measure1Idx = idx;
    if (src.roles?.["measure2"]) measure2Idx = idx;
});

// Walk tree
for (const lvl0 of matrix.rows.root.children ?? []) {
    const lvl0OnlyId = host.createSelectionIdBuilder()
        .withMatrixNode(lvl0, rowsLevels).createSelectionId();   // level-0-only scope

    for (const lvl1 of lvl0.children ?? []) {
        for (const lvl2 of lvl1.children ?? []) {
            const vals = (lvl2 as any).values as Record<string, {value: PrimitiveValue, highlight?: any}>;
            const m1 = vals?.[String(measure1Idx)]?.value;

            const fullId = host.createSelectionIdBuilder()
                .withMatrixNode(lvl0, rowsLevels)
                .withMatrixNode(lvl1, rowsLevels)
                .withMatrixNode(lvl2, rowsLevels)
                .createSelectionId();                             // full-path scope

            const fxColor = (lvl2 as any).objects?.<card>?.<prop>?.solid?.color ?? null;
            const isHighlighted = vals?.[String(measure1Idx)]?.highlight !== undefined;
        }
    }
}
```

Drillthrough scope by level:
- yCategory (lane) right-click → `withMatrixNode(yCatNode, levels)` once → `WHERE yCategory = X` only
- (yCategory × plottedValue) right-click → 2-deep chain
- Full leaf (yCategory × plottedValue × legend) right-click → 3-deep chain

#### Migration playbook (validated 2026-05-05 in Bubble Axis refactor)

When migrating an existing categorical visual to matrix:
1. Branch from main: `matrix-mapping-refactor`
2. Capabilities — swap `dataViewMappings` block; revert any `Measure`-kind workarounds for grouping fields back to `Grouping`
3. dataParser — replace `cat.values[i]` + `grp.values.find(roles.X)` with the tree-walk + per-level identity pattern above. Keep the parsed output shape (e.g., flat array of `Bubble`/`Cell` objects) so downstream consumers don't change.
4. FX color reads — `cat.objects[i]` → `leafNode.objects`
5. Highlight detection — `col.highlights[]` → `leaf.values[idx].highlight !== undefined`
6. Display names — read from `rowsLevels[idx].sources[0].displayName` and `valueSources[idx].displayName` (no `stripAggPrefix` needed — Grouping fields have no aggregation prefix)
7. Identity reuse — if downstream code stored `selectionId` and `categoryOnlySelectionId` on parsed objects, keep the same field names — only the construction changes
8. Test against: flat table, star schema, snowflake, drillthrough at each scope, FX rule, external highlight cross-filter
9. **Sibling code (visual.ts, render managers, formatting settings, LESS) should not need changes** if the parsed-data shape is preserved

Estimated effort: 1–2 hours per visual. No feature regressions when done correctly. Net wins: schema-agnostic, no aggregation prefixes, FX works at every level, all drillthrough scopes preserved.

**Generalized rule**: every new PBI custom visual with ≥ 2 categorical dimensions should start with matrix. The historical "categorical with for.in + group.by" pattern in this codebase is legacy — prefer matrix for new work and migrate when retry-lessons §11.0 / §11.0d / star-schema fragility surface.
