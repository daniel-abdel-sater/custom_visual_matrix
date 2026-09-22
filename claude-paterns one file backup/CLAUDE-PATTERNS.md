# Power BI Custom Visuals — Shared Patterns & Lessons

# PBI_Knowledge

Everything below is Power BI-specific: API behavior, sandbox rules, capabilities schema, selection model, format pane quirks, and debugging. Keep concrete and implementation-focused.

---

## 1. Build & Configuration

### 1.1 Build Errors

| Symptom | Root Cause | Fix |
|---|---|---|
| `Cannot read properties of undefined (reading '0')` | `tsconfig.json` missing `"files"` array | Add `"files": ["src/visual.ts"]` |
| `must have required property 'privileges'` | `"privileges": []` missing from `capabilities.json` | Add empty array even if no web access needed |
| `must NOT have additional properties` | Invalid capability property (e.g. `supportsInteractivity`, `allowMultipleDataRoleInstances`) | Remove — these were removed in API 5.x |
| Tiles work on Desktop, blank on Service | Missing `WebAccess` privilege | Add `"privileges": [{"name":"WebAccess","essential":true,"parameters":[...urls...]}]` in `capabilities.json` |
| `pwsh` not found on `pbiviz package` | Cert warning, harmless | Ignore — packaging still succeeds |
| `selector: null` not assignable | Strict mode TypeScript | Use `selector: {}` (empty object) |
| `VisualConstructorOptions | undefined` | Auto-generated plugin passes optional | `constructor(options?: VisualConstructorOptions) { if (!options) throw ... }` |
| `dependencies.json` missing | pbiviz expects a dependency manifest | Create `{ "JavaScript": [], "CSS": [] }` next to `pbiviz.json` |
| `style` does not exist on `Element` | Generic `Element` type has no `style` | Cast: `element as HTMLElement` or specific SVG type |
| `DataView[]` not assignable to `DataView` | Passed array instead of single item | Use `options.dataViews?.[0]` not `options.dataViews` |

### 1.2 capabilities.json Rules (API 5.5+)

```json
{
  "privileges": [],
  "supportsKeyboardFocus": true,
  "supportsLandingPage": true,
  "supportsMultiVisualSelection": true
}
```

- `"privileges": []` is REQUIRED — omitting causes schema error
- `supportsInteractivity` was REMOVED in API 5.x — do not include
- `allowMultipleDataRoleInstances` is INVALID on tooltip roles in v5
- Every `dataRole` name must appear in BOTH `conditions` AND its matching `select` array
- Data roles: `"kind": "Grouping"` → goes in `categories`; `"kind": "Measure"` → goes in `values`; `"kind": "GroupingOrMeasure"` → for optional fields that can be either dimension or DAX measure

### 1.3 pbiviz.json Checklist

```json
{
  "apiVersion": "5.9.0",
  "supportUrl": "",
  "gitHubUrl": ""
}
```
- Clear `supportUrl` / `gitHubUrl` if they contain email addresses (causes packaging errors)
- `apiVersion` must match `package.json` → `powerbi-visuals-api` version

### 1.4 TypeScript Import Pattern

```typescript
"use strict";
import "core-js/stable";
import "./../style/visual.less";
import powerbi from "powerbi-visuals-api";
import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import ISelectionManager = powerbi.extensibility.ISelectionManager;
import ISelectionId = powerbi.visuals.ISelectionId;
import DataView = powerbi.DataView;
import ITooltipService = powerbi.extensibility.ITooltipService;
```

---

## 2. Data Parsing & DataView Patterns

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

---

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

---

## 3. Format Pane & Settings

### 3.0 metadata.objects Caching Rule

PBI sends the **complete set of all non-default groups** in `dv.metadata.objects` on every `update()` call. If a group is absent, ALL its properties are at default. There is no partial-group scenario at the group level.

**Never merge** cached metadata with incoming — always full-replace:
```typescript
this.lastObjects = { ...(dv.metadata?.objects ?? {}) };
```
Merging (`{...old, ...new}`) preserves stale keys when properties or entire groups are reset to default. "Reset to default" removes keys/groups from metadata — a merge keeps the old values forever.

### 3.1 formattingSettings API 6.x (Newer)

```typescript
import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";

class MyCard extends formattingSettings.SimpleCard {
  slices: formattingSettings.Slice[] = [...];
}
class MyModel extends formattingSettings.Model {
  cards: formattingSettings.Cards[] = [...];
}
```

- `ColorPicker` value type: `ThemeColorData = { value: string }` — NOT `{ solid: { color: string } }`
- `NumUpDown` value: plain number
- `ToggleSwitch` value: boolean
- `ItemDropdown` value: `{ value: string, displayName: string }` — read `.value.value`
- `ItemDropdown` stored as `text` type in capabilities, NOT `enumeration`
- `populateFormattingSettingsModel(Model, dv)` takes a single DataView, not an array
- Always re-parse settings in `update()` from the formatting model — never from stale local state

Reading a color value:
```typescript
function clr(picker: any, fallback: string): string {
  return (picker?.value as { value?: string })?.value ?? fallback;
}
```

### 3.2 DataViewObjectsParser (Older API)

- `VisualSettings.parse(options.dataViews[0])` reads from `dv.metadata.objects`
- Each property in `settings.ts` must have a matching `"objects"` entry in `capabilities.json`
- Color type in objects: `{ "fill": { "solid": { "color": true } } }`
- Enum type: `{ "enumeration": [{ "value": "x", "displayName": "X" }] }`

### 3.3 Color Sentinel Pattern

Format pane color pickers don't support "use default". Use a sentinel value:
```typescript
const COLOR_SENTINEL = "#94a3b8";
const actual = fmtColor !== COLOR_SENTINEL ? fmtColor : computedDefault;
```

### 3.4 Per-Row Field Overrides

```typescript
const color = rowColor ?? settings.defaultColor;  // ?? not ||
const size = rowSize != null ? Math.max(min, Math.min(max, rowSize)) : settings.defaultSize;
```
- Use `??` (nullish coalescing), NOT `||` — so valid falsy values like `"#000000"` or `0` are not skipped
- Priority chain: per-row value \u2192 format pane setting \u2192 hardcoded default

### 3.4b Transparent Fallback for Blank Per-Row Color Override
[date: 2026-04-22]

When a per-row color-override data role returns blank/null, treat it as "no override" (transparent passthrough), NOT as a default visible color. Guard with `??` AND assign the inline style to empty string so any prior override is REMOVED (not kept stale):

```typescript
const override = (row.colorOverride ?? "").trim();   // blank \u2192 ""
el.style.background = override || "";                // "" removes inline style, falls back to CSS class / scale
```

Binding `row.colorOverride` directly without the guard makes blank render as the string `"undefined"` \u2014 breaks the cascade and produces an invisible visual bug. Applies to any optional color-override role (cell color, marker color, bar color).

### 3.4c Split Horizontal + Vertical Gap Inputs for Grid Layouts
[date: 2026-04-22]

CSS `gap: <row> <col>` accepts two values, so expose `cellGap` AND `cellGapV` as separate format-pane inputs when users want dense horizontal + airy vertical (or vice versa) \u2014 common for time-series heatmaps, calendar grids, dashboards.

```less
.hm-grid { gap: var(--hm-gap-v, 2px) var(--hm-gap-h, 2px); }
```

Default both to the same value on first install so the visual looks identical pre/post-feature. Common failure: writing only one var and relying on the single-value shorthand fallback \u2014 CSS silently uses the single value for BOTH axes, so changing one input appears to do nothing.

### 3.5 Dynamic Color Pickers from Data (Slot-Based)

When status values come from data (unknown at build time), PBI requires properties declared in capabilities.json to persist. Two proven approaches:

**Approach A — Simple slot mapping** (fewer statuses, stable set):
- Declare `statusColor0`–`statusColor19` as fill properties in capabilities.json
- Add matching `ColorPicker` properties to a card with an `allSlots` array
- In `update()`: sort unique statuses, map `status[i]` → `slot[i]`, rename `displayName`, show only used slots
- PBI auto-persists. No `persistProperties` needed for colors

**Approach B — Slot mapping with persistent indexMap** (dynamic statuses):
- Declare `s0`–`s17` as fill properties + `indexMap` text property in capabilities.json
- Module-level singleton `StatusColorsCard` — survives `populateFormattingSettingsModel` recreation
- First time a status is seen, assign next free slot. Persist mapping as JSON in `indexMap`
- On load, restore assignments from `indexMap`. Stable — new statuses don't shift existing colors

**What DOES NOT work**:
- Dynamic property names — not in capabilities, PBI can't persist
- Per-instance `$instances` with `getSelector()` — key matching unreliable, `"[object Object]"` coercion bug
- Building slices before `populateFormattingSettingsModel` — populate creates a fresh model, wipes slices
- `supportsMultipleInstances` — pbiviz schema validator (API 5.9) rejects it
- Manual `persistProperties` with stale `dv.metadata.objects` values — causes reset loop
- **Positional iteration to reveal slots** — `names.forEach((name, i) => reveal(slots[i]))` silently cross-wires the UI to the wrong slot whenever `indexMap[name] !== i`. Always pass the mapped `{name, slotIdx}` tuples (or the indexMap itself) to every consumer, so the UI reveal and the render path read the same slot. See P29 for the full case study.

### 3.6 Toolbar Toggle Sync (Visual ↔ Format Pane)

When a setting has both an in-visual toolbar toggle AND a format pane toggle:
- Toolbar click: mutate `this.formattingSettings` directly, re-render from stored data. NO `persistProperties()` — avoids stale round-trips
- Format pane change: `update()` fires, `populateFormattingSettingsModel()` reads from model (authoritative). Toolbar override is reset
- Store parsed data as instance properties so toolbar can trigger re-render without full `update()` cycle

---

## 4. Architecture & Lifecycle

### 4.1 File Structure (Standard)

```
src/visual.ts              — IVisual, update(), state, orchestration
src/settings.ts            — Format pane settings (DataViewObjectsParser or formattingSettings.Model)
src/formattingSettings.ts  — Format pane model (newer API)
src/dataParser.ts          — DataView → typed data array
src/*Manager.ts            — Rendering/interaction managers (pure rendering, no state)
style/visual.less          — All CSS, scoped under root class
capabilities.json          — Data roles, mappings, objects, features
pbiviz.json                — Visual metadata
```

### 4.2 State Management

- `visual.ts` = SINGLE source of truth (data, selectedId, settings)
- Managers = pure rendering layer — receive state as parameters, no business logic
- Never duplicate state across managers — compute derived values on demand
- Settings must always be re-parsed in `update()` — never from stale local state
- Selected state lives in `visual.ts` only; managers receive it as a parameter

### 4.3 update() Lifecycle

```typescript
update(options: VisualUpdateOptions): void {
  this.host.eventService.renderingStarted(options);
  try {
    const dv = options.dataViews?.[0];
    this.settings = dv ? parseSettings(dv) : DEFAULT_SETTINGS;

    if (dv) {
      try {
        const prevCount = this.data.length;
        this.data = parseDataView(dv, this.host);
        if (this.data.length > 0 && prevCount === 0) {
          // First load only — initial layout
        }
      } catch (e) {
        console.error("Data processing error:", e);
      }
    }

    if (options.type & VisualUpdateType.Resize) { /* Invalidate layout */ }

    this.render();  // ALWAYS render — outside any conditional block
  } finally {
    this.host.eventService.renderingFinished(options);
  }
}
```

**Critical**: inner try-catch on data processing. Without it, exceptions skip the render call and the visual appears frozen.

**VisualUpdateType values**:

| Value | Meaning |
|---|---|
| `2` | Data (includes format pane changes persisted to `dv.metadata.objects`) |
| `4` | Resize |
| `16` | Style |
| `32` | ResizeEnd |
| `36` | Resize + ResizeEnd |
| `64` | Field add (first phase) |
| `128` | Field add (second phase) |

Format pane changes arrive as `type=2` (Data). There is NO separate "settings only" bit — see Pattern: Data Hash Gate.

### 4.4 Render Pattern: renderAll() + renderContent()

```typescript
renderAll(): void {
    this.container.innerHTML = "";
    this.renderToolbar();       // toolbar adds a .content-area div
    this.renderContent();
}
renderContent(): void {
    const content = this.container.querySelector(".content-area");
    if (!content) return;
    content.innerHTML = "";     // only wipe content, not the toolbar
}
```

Why: toolbar has event listeners. Nuking the entire container loses focus and flickers.

### 4.5 No-Data Landing Page & Format Pane Hiding

When no data roles are filled, `options.dataViews[0]` is undefined. `populateFormattingSettingsModel` never runs, so `formattingSettings` stays at constructor defaults. If `getFormattingModel()` reports these defaults, PBI overwrites any previously persisted values.

**Pattern**: Show a landing page and hide ALL format pane cards when no data is bound:
```typescript
// In update():
this.hasData = !!(dv?.table?.rows?.length);
if (!this.hasData) {
    this.renderer.renderLandingPage();
    return;
}

// In getFormattingModel():
(s.myCard as any).visible = this.hasData;
```
This eliminates settings persistence issues when no data is bound — settings only exist when the visual has data, which is when `populateFormattingSettingsModel` works correctly.

### 4.6 Empty State Handling

Always handle zero-results in each view renderer:
```typescript
if (data.length === 0) {
    container.appendChild(this.createEmptyState("No items found", "Try adjusting filters"));
    return;
}
```

### 4.6 Constructor Pattern

- Create ONE root element in constructor, never recreate it
- Register `selectionManager.registerOnSelectCallback()` for external slicer interactions
- Register container-level `contextmenu` listener for drillthrough
- Initialize services (`tooltipService`, `formattingSettingsService`)

---

## 5. Selection & Interaction

### 5.1 SelectionId Construction

| Context | Builder |
|---|---|
| Categorical row | `createSelectionIdBuilder().withCategory(categories[0], i).createSelectionId()` |
| Table row | `createSelectionIdBuilder().withTable(dv.table, rowIndex).createSelectionId()` |
| Multi-level (primary + secondary) | `.withCategory(cats0, i).withSeries(values, grp).createSelectionId()` |
| Aggregate (no filter) | `createSelectionIdBuilder().createSelectionId()` (empty) |

### 5.2 Selection Behavior

- `selectionManager.select(ids, false)` = replace mode — NEVER use `true` (toggle) for category-level clicks
- `selectionManager.clear()` can trigger `update(Data)` where `dataViews[0]` is temporarily undefined — guard against this
- `selectionManager.hasSelection()` — returns true if any selection is active
- `selectionManager.getSelectionIds()` — returns current selection IDs
- `selectionManager.registerOnSelectCallback(fn)` — fires when external visual changes selection
- `selectionManager.select()` returns `JQueryPromise<ISelectionId[]>` (thenable with `await`)
- Dim non-selected elements with `.dimmed` CSS class (opacity: 0.3)
- `.equals()` is not on the public `ISelectionId` interface — cast as `(sid as any).equals(otherId)`
- Always check `hasSelection()` in `update()` to detect external deselection. If false, clear local selection state

### 5.3 Union Selection for Aggregate Filtering

```typescript
const allIds = allRows.map(r => r.selectionId).filter(Boolean);
selectionManager.select(allIds, false);  // union = dimension-only filter
```

### 5.4 Cross-Component Filter Sync

When multiple UI components filter the same data set, the coordinator (`visual.ts`) must sync filter state between them via setters. Managers never talk to each other directly.

### 5.5 Drillthrough

- `showContextMenu(selectionId)` determines filters ENTIRELY from the passed selectionId
- `withSeries()` alone doesn't work for drillthrough — PBI doesn't recognize series-only identities
- Cannot reuse a data role across multiple `dataViewMappings` in categories
- Right-click handler:
```typescript
element.addEventListener("contextmenu", (e: MouseEvent) => {
    e.preventDefault();
    selectionManager.showContextMenu(selectionId, { x: e.clientX, y: e.clientY });
});
```

### 5.6 Tooltip

- Must call `tooltipService.hide()` on `mouseleave` — stale tooltips otherwise
- Pass `identities: [selectionId]` to enable report tooltip page filtering
- Throttle `tooltipService.show()` to 50ms on `mousemove` (see Pattern: High-Frequency Event Throttling)
- Canvas tooltip capabilities:
```json
"tooltips": {
    "supportedTypes": { "default": true, "canvas": true },
    "roles": ["tooltips"],
    "supportEnhancedTooltips": true
}
```

### 5.7 Deferred selectionManager.clear() After Animation

`selectionManager.clear()` triggers `update(Data)` which can interrupt in-progress animations. Defer until animation completes:
```typescript
setTimeout(() => this.selectionManager.clear(), 1200);
```

---

## 6. Rendering & DOM

### 6.1 SVG Without innerHTML

PBI's linter forbids `innerHTML`. All SVG elements must be built via `document.createElementNS()` and `setAttribute()`:
```typescript
const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
svg.setAttribute("width", String(size));
const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
circle.setAttribute("cx", String(half));
svg.appendChild(circle);
```

### 6.2 Inline SVG Icons

No external files, no HTTP requests:
```typescript
const ICONS = { chevronDown: `<svg ...>...</svg>` };
```
Use `stroke="currentColor"` so CSS `color` property controls icon color.

### 6.3 Canvas Text Measurement

```typescript
const canvas = document.createElement("canvas");
const ctx = canvas.getContext("2d");
ctx.font = `${fontSize}px "Segoe UI", sans-serif`;
const width = ctx.measureText(text).width;
```

### 6.4 HTML Escape

Always escape user data before inserting into innerHTML:
```typescript
private escapeHtml(str: string): string {
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
}
```

### 6.5 DOM Presence Heartbeat (Drillthrough Return Recovery)

PBI does NOT fire `update()` when returning from a drillthrough page. Use a `setInterval` heartbeat to detect missing DOM and re-render:
```typescript
setInterval(() => {
    if (this.data.length === 0) return;
    if (!this.elementsInDom()) this.render();
}, 500);

private elementsInDom(): boolean {
    const el = this.container.querySelector(".my-root-element");
    return el != null && document.contains(el);
}
```

### 6.6 Scroll Sync Between Paired Containers

**One-way sync** (header + body): Set `overflow: hidden` on the dependent container and sync `scrollLeft` programmatically:
```typescript
body.addEventListener("scroll", () => {
    axisContainer.scrollLeft = body.scrollLeft;
});
```

**Multi-card bidirectional sync** (any card can be the source):

When multiple scrollable containers should stay aligned (gauge cards, dashboard tiles, timeline lanes):

```typescript
let syncing = false;
for (const card of allCards) {
    card.addEventListener("scroll", () => {
        if (syncing) return;       // prevent feedback loop
        syncing = true;
        const top = card.scrollTop;
        for (const other of allCards) {
            if (other !== card) other.scrollTop = top;
        }
        syncing = false;
    });
}
```

**Critical rules**:
- `syncing` flag is mandatory — without it, setting `other.scrollTop` fires that card's `scroll` event → sets all cards → infinite loop
- Cards with different content heights still work — shorter cards hit their scroll limit, no error
- Enable/disable via format pane toggle + toolbar toggle (§39 durable state pattern)
- On DOM rebuild, scroll listeners are recreated — save/restore `scrollLeft`/`scrollTop` from instance variable

**Snap sync via custom DOM events**: When cards use `translateY` snap (§15.14), `scrollTop` sync doesn't apply. Instead dispatch custom events:
```typescript
// Card A snaps down → notify siblings
container.querySelectorAll(".card").forEach(c => {
    if (c !== card) c.dispatchEvent(new Event("snap-hide"));
});
// Each card listens:
card.addEventListener("snap-hide", () => {
    // run own snap animation independently
});
```
Only dispatch when sync is enabled. Each card manages its own snap state (`gaugeHidden`, `isSnapping`) but reacts to sibling events.

### 6.7 Auto-Scroll to Filtered/Highlighted Element

When an external filter highlights or adds an element, auto-scroll the container to center it in view.

**Dual diff pattern** (handles PBI filter→highlight mode switch at ~3 values):
```typescript
// Instance fields
private _prevCategorySet = new Set<string>();
private _prevHighlightedSet = new Set<string>();

// In update(), after parsing data + highlights:
const currentCats = new Set(data.map(d => d.category));
const currentHL = new Set(highlightedCategories);

// Category diff (filter mode: 1-2 slicer values, only matching rows sent)
const addedCat = [...currentCats].filter(c => !this._prevCategorySet.has(c));

// Highlight diff (highlight mode: 3+ values, all rows + overlay)
const addedHL = [...currentHL].filter(c => !this._prevHighlightedSet.has(c));

// Scroll target: highlight diff takes priority
const scrollTarget = addedHL.length === 1 ? addedHL[0]
    : addedCat.length === 1 ? addedCat[0] : null;

if (scrollTarget) scrollToElement(scrollTarget);

this._prevCategorySet = new Set(currentCats);
this._prevHighlightedSet = new Set(currentHL);
```

**Why dual diff**: PBI switches from filter mode (fewer rows) to highlight mode (all rows + highlight overlay) at ~3 slicer values. Category diff stops working in highlight mode (all categories present). Highlight diff stops working in filter mode (no highlights array). Both are needed.

**Scroll position preservation**: Save `scrollLeft` before DOM rebuild, restore before animation starts. Animation goes FROM restored position TO target — not from 0.

**Format pane settings**: Toggle (on/off) + speed (pixels per frame, 1-20). Use `setInterval(16ms)` with small pixel steps for controllable, smooth animation.

---

## 7. Styling & Theming

### 7.1 LESS Scoping

All CSS scoped under a root class. Set `box-sizing: border-box` on root and `*`:
```less
.my-visual {
    font-family: "Segoe UI", sans-serif;
    height: 100%; box-sizing: border-box;
    * { box-sizing: border-box; }
    .card { &:hover { ... } &.dimmed { opacity: 0.3; } }
}
```

### 7.2 Dark Mode via CSS Class Toggle

Single boolean Format Pane toggle + CSS class on root + one LESS block:
```typescript
this.container.classList.toggle("my-dark", this.settings.darkMode === true);
```
```less
.my-visual.my-dark {
    background: #0f1117; color: #e2e8f0;
    .toolbar { background: #161b26; }
    .card    { background: #161b26; border-color: #2a3347; }
}
```

### 7.3 Dark Mode Token Hierarchy

Assign color tokens by visual hierarchy layer — never skip levels:

| Layer | Purpose | Example |
|---|---|---|
| Canvas | Page background | Darkest |
| Card / Toolbar | Elevated surfaces | One step lighter |
| Input / Dropdown | Interactive elements | Another step lighter |
| Borders | Dividers, outlines | Subtle contrast |
| Text — primary | Headings, titles | Brightest |
| Text — body | General content | Slightly dimmer |
| Text — secondary | Meta values, labels | Dimmer |
| Text — muted | Filter labels, icons | Dimmer still |
| Text — placeholder | Descriptions, hints | Dimmest |

If the hover state consistently looks better than the default, promote the hover value to default and define a new, subtly brighter hover.

### 7.4 LESS Class Name Mismatch (Silent Failure)

LESS compiles with zero errors even if no selectors match any DOM element. Always verify class names against actual HTML generated by your TypeScript before writing overrides.

### 7.5 Native `<select>` in Dark Mode / Scaled Visuals

- `background: transparent` on `<select>` causes Chromium/WebView2 to fall back to OS white — always set explicit background in dark mode
- Native `<select>` popup positioning breaks with CSS scaling — replace with custom dropdown panels (see Pattern: Transform-Based View Switching for why native controls fail in transformed contexts)

### 7.6 Sticky Header with Negative Top

```less
.sticky-header {
    position: sticky; top: -16px;      // negative of container padding
    margin: -16px -16px 0;             // pull out of padding
    padding: 16px 16px 14px;           // restore inner padding
    z-index: 20; background: inherit;
}
```

### 7.7 Scroll Wrapper for Sticky Elements

`position: sticky` only works relative to the nearest scrolling ancestor. If any parent has `overflow: hidden`, sticky has no effect:
```
.outer-wrapper       overflow: hidden   (for border-radius clipping)
  \u2514\u2500 .scroll-area    overflow-y: auto   (the REAL scroll container)
       \u251c\u2500 .header    position: sticky; top: 0   (works \u2713)
       \u2514\u2500 .body
```

### 7.8 Selection Border Must Win Against Feature Borders
[date: 2026-04-22]

When multiple features draw borders on the same element (selection highlight + row-max outline + outlier marker + hover ring), selection must ALWAYS visually win. Rules:

1. Use `outline` or `box-shadow`, NOT `border`, for selection \u2014 they don't affect layout, so toggling selection doesn't reflow the grid.
2. Selection rule has the HIGHEST specificity AND `!important` on the relevant property \u2014 feature borders set through CSS classes will otherwise win the specificity battle depending on declaration order.
3. Never bind selection to inline `style.border` \u2014 same problem, plus stale-style risk.

```less
.hm-cell.row-max  { box-shadow: inset 0 0 0 2px var(--row-max-color); }
.hm-cell.outlier  { box-shadow: inset 0 0 0 2px var(--outlier-color); }
.hm-cell.selected { box-shadow: inset 0 0 0 3px var(--selected-color) !important; }
```

Rule of thumb: selection is UI state, feature borders are data state. UI state always beats data state visually. Same pattern applies to hover (ephemeral UI state beats feature data too).

---

## 8. persistProperties

```typescript
this.host.persistProperties({
  merge: [{
    objectName: "myObject",
    properties: { myProp: value },
    selector: {}   // use {} not null
  }]
});
```

- `selector: {}` not `null` — null causes TypeScript error in strict mode
- **Toolbar state persistence**: When a toolbar control has a format pane default counterpart, persist the toolbar value under a separate `toolbar` object in capabilities (not the same object as the format pane). In `update()`, read `dv?.metadata?.objects?.["toolbar"]` AFTER `settingsFromModel()` and override. Format pane = initial default, toolbar = durable runtime override. Without this, any format pane change resets the toolbar to defaults.
- Triggers `update()` with `VisualUpdateType.Data` — account for this to avoid double renders
- **Auto-action guard**: any automatic behavior must only fire on genuine first load (`prevCount === 0`), not on `persistProperties` round-trips
- `dv.metadata.objects` is NOT reliably updated after `persistProperties` — the round-trip can return stale values. For toolbar-only properties, preserve in-memory state in `update()`
- **DEPRECATED (old §26)**: ~~Toolbar overrides by mutating `this.settings` directly WITHOUT `persistProperties`~~ → Use §39 pattern instead: persist under `toolbar` object + `storedDefault` tracking for author reset
- **Two persistence mechanisms** — choose based on two questions: (1) Does it need `update()` to apply? (2) Should it survive report close? Both yes → `persistProperties`. Either no → module-level variable.
  - `persistProperties` under a `toolbar` object: user config choices (N, connectionMode, distance, unit, showRadius). Saved in .pbix, survives refresh/close, triggers `update()`. Use separate `toolbar` object — persisting under the format pane object overwrites the user's default.
  - Module-level `let _sessionState = {...}`: transient UI state (panel open, active tab, collapse state). Survives page navigation (PBI keeps JS module in memory), resets on refresh. Never use `sessionStorage`/`localStorage` (requires privileges). Multiple visuals of same type share the state — key by instance ID if needed. `destroy()` should NOT clear it.
  - Never use either for data-dependent state (selected site ID, search text) — recompute from data on each page.
  - **CRITICAL**: `_sessionState` CANNOT protect toolbar values from `update()` overwrites. `update()` reads from the formatting model, not from `_sessionState`. Only `persistProperties` under the `toolbar` object survives `update()`. `_sessionState` only protects at constructor time (page navigation). They protect against different threats — both are needed for full coverage.
  - **Visual Control + Format Pane Default with Author Reset (CRITICAL — standard for every visual control)**: When a visual has a control (toggle, slider, button) with a corresponding format pane setting: persist TWO values under `toolbar` — `{property}` (user's override) and `{property}Default` (last known format pane value). On `update()`: if `storedDefault !== formatPaneValue` → author changed it → clear user override, adopt new value. If `storedDefault === formatPaneValue && userOverride exists` → user wins. First install: persist format pane value as reference. This gives: user override persists across pages/sessions, author reset via format pane clears it. Also applies to controls WITHOUT a format pane setting — just persist the selection under `toolbar`, user's choice survives everything.

---

## 9. Sandbox Constraints

- No `innerHTML` in linted builds — use `document.createElement` / `createElementNS` for SVG
- No external image URLs — use inline SVG or data URIs
- Service enforces `privileges` whitelist — add every external domain to `capabilities.json`
- Add `overflow="visible"` on SVG elements when effects extend beyond the bounding box

---

## 10. Container-Aware Auto-Scaling

Compute a single scale factor from container dimensions in JS, set as CSS variable:

```typescript
const dim = Math.max(container.clientWidth, container.clientHeight);
const scale = Math.max(1, Math.min(2.5, dim / 1200));
container.style.setProperty("--scale", String(scale));
container.style.setProperty("--title-fs", (settings.titleFontSize * scale) + "px");
```

**Three scaling approaches** (complementary, not overlapping):

| Approach | Purpose | Example |
|---|---|---|
| Container-based CSS variable (`--scale`) | DEFAULT. Scales all UI chrome proportionally | Font sizes, padding, gaps, icon sizes |
| Element-ratio (`elementSize / referenceSize`) | Elements inside dynamically-sized parent | SVG text sizing with arc diameter |
| Flex layout (`flex: 1 1 0`) | Space-filling elements that grow/scroll | Tables, content areas below fixed headers |

**Mandatory: Dual Scale Mode** — every visual implements both:
- **Auto**: `max(width, height) / 1200`, clamped 0.7–2.5 (min 0.7 allows shrinking on small containers)
- **Fixed**: user-set value, clamped 0.5–4.0 (format pane toggle)

**Rules**:
- Each element gets ONE scaling approach — never stack two on the same element
- Clamp with min/max to prevent extreme values
- Set font size CSS variables as `setting * scale` so format pane overrides work additively
- Use flex column layout (toolbar `flex-shrink: 0`, content `flex: 1 1 0; min-height: 0`)

**Mandatory: Compact Toolbar Mode** — every visual with a toolbar must implement responsive degradation:

When scale drops below a threshold (e.g., `scale < 0.85`), toggle a CSS class (e.g., `.compact-toolbar`) on the root container. This class drives the following changes via CSS only (no JS layout logic):

| Element | Normal | Compact |
|---|---|---|
| View toggle buttons | Icon + text label | Icon only |
| Search mode buttons | Text label | Icon only (with `title` tooltip) |
| Expand/Collapse All | Icon + text | Icon only |
| Filter labels | Icon + text (e.g., "Status:") | Icon only |
| Container padding | 16px | 8px |
| Toolbar gaps/margins | Standard | Reduced |
| Info/help buttons | Visible | Hidden |

**Implementation pattern**:
```typescript
// In applySettings(), after computing scale:
this.container.classList.toggle("compact-toolbar", scale < 0.85);
```
```less
// In visual.less, scoped under root:
&.compact-toolbar {
    padding: 8px;
    .dashboard-sticky-header { margin: -8px -8px 0; padding: 8px 8px 6px; }
    .view-btn span { display: none; }
    .mode-btn span { display: none; }
    .mode-btn .mode-icon { display: block; }
    .filter-label span { display: none; }
    .expand-all-btn { svg + * { display: none; } }
    // ... reduce gaps, margins, padding proportionally
}
```

**Key principles**:
- All buttons must have both an icon AND text — text is the default, icon is the compact fallback
- Always add `title` attribute on buttons so tooltips explain the icon at small sizes
- Use CSS to toggle between text/icon — no JS DOM manipulation needed
- Collapsible filter bar: add a toggle button that shows/hides the filter row entirely
- The threshold (`0.85`) should be tuned per visual, not hardcoded globally
- Never hide functional controls \u2014 only demote labels to icons

### 10.1 "0 = dynamic" Convention for Size Inputs
[date: 2026-04-22]

When a format-pane number input drives an element size that should also support "auto-fit container", use `0` as the sentinel for dynamic. Reserve positive values for explicit pixel overrides. Keeps one input doing double duty without adding a second toggle:

```typescript
const widthPx = s.grid.cellWidth.value;                           // 0 or >0
const effective = widthPx > 0 ? `${widthPx * scale}px` : "auto";  // scale with zoom
root.style.setProperty("--hm-cell-w", effective);
```
```less
.hm-cell { width: var(--hm-cell-w, auto); }
```

Works for width, height, font-size, radius, gap \u2014 any size property where "auto" is a meaningful default. Scale the pixel override by the same factor as other scaled values so user overrides track zoom.

### 10.2 Scope Zoom to Content Only \u2014 Not Toolbar
[date: 2026-04-22]

When a zoom control should scale ONLY the content area (chart, grid) and leave the toolbar at 100%, expose the zoom variable on the content container \u2014 never on the root. Placing it on the root scales toolbar text/controls too, which is almost never what the user wants.

```less
.hm-root {
    display: flex; flex-direction: column;
    > .toolbar { flex-shrink: 0; /* unaffected by content zoom */ }
    > .content-area {
        flex: 1; overflow: auto;
        transform: scale(var(--zoom-content, 1));
        transform-origin: top left;
    }
}
```

Toolbar's own responsive scaling (auto vs fixed, compact-mode at `< 0.85`) is a SEPARATE system driven by container size, independent of the user-controlled content zoom. Don't conflate them.

### 10.3 Zoom Slider Max Must Exceed 1 for High-DPI Displays
[date: 2026-04-22]

Default auto-scale clamp (e.g., 0.7 \u2013 2.5) is not enough for a user on a 4K/retina display who wants to magnify to read small cells. Fixed-zoom mode should clamp to `[0.5, 4.0]` or higher, AND expose `minScale` / `maxScale` as format-pane inputs so downstream users can tune per-report. Never hardcode the upper bound \u2014 a sane max for one density is restrictive for another.

Rule of thumb: "can the user zoom enough that a 2px element is visible on their display?" If the max doesn't allow it, raise the max.

---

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

---

## 12. Debugging

### 12.1 Quick Debug Checklist

| Symptom | Likely Cause |
|---|---|
| Build error reading '0' | `tsconfig.json` missing `"files"` |
| Schema error on privileges | Missing `"privileges": []` |
| Additional properties error | Invalid capability prop |
| Desktop works, Service blank | Missing WebAccess privilege |
| Visual blank with no error | Missing no-data guard in `update()` |
| Elements disappear on deselect | `clear()` wipes data — guard `update()` |
| Elements gone after drillthrough return | `update()` not fired — add DOM heartbeat |
| Auto-action on every change | `persistProperties` round-trip — use `prevCount === 0` guard |
| Format pane changes ignored | Exception in `if(dv)` block silently kills render — inner try-catch |
| Dark mode override has no effect | LESS class names don't match actual HTML classes |
| Theme color not responding to dark mode | Inline style overrides CSS — replace with CSS class |
| Container has 0 dimensions on startup | Library init before container sized — add ResizeObserver |

### 12.2 Debug Overlay

For diagnosing silent errors in PBI (no browser console in production):
```typescript
private debugLog(msg: string): void {
    if (!this.debugEl) {
        this.debugEl = document.createElement("div");
        Object.assign(this.debugEl.style, {
            position: "absolute", top: "0", right: "0", zIndex: "99999",
            background: "rgba(0,0,0,0.88)", color: "#0f0", fontSize: "10px",
            fontFamily: "monospace", width: "340px", maxHeight: "220px",
            overflowY: "scroll", padding: "3px 6px", pointerEvents: "all",
        });
        this.root.appendChild(this.debugEl);
    }
    const line = document.createElement("div");
    line.textContent = `[${new Date().toISOString().slice(11,23)}] ${msg}`;
    this.debugEl.appendChild(line);
    while (this.debugEl.children.length > 40) this.debugEl.removeChild(this.debugEl.firstChild!);
    this.debugEl.scrollTop = this.debugEl.scrollHeight;
}
```

Log at: (1) `update()` entry with type, (2) after settings parse, (3) after data parse with counts, (4) caught exceptions, (5) before/after render. **Remove before publishing.**

---

## 13. AI Execution Rules

- Never rewrite working logic unless explicitly requested
- Prefer minimal diffs over full rewrites
- Analyze before coding — read relevant files first
- Identify root cause before applying fixes
- Do not touch unrelated modules/files
- Respect architecture and state boundaries
- If a fix fails once, diagnose why before retrying
- Patch only necessary lines — no full-file rewrites

---

## 14. Testing Checklist (After Any Change)

- [ ] Initial load renders correctly
- [ ] Selection works (click to select, click to deselect)
- [ ] Cross-filtering works with other visuals
- [ ] Drillthrough via right-click context menu
- [ ] Drillthrough return restores state (DOM heartbeat fires if needed)
- [ ] Resize redraws correctly (no white space, no misalignment)
- [ ] Format pane changes apply without full reload
- [ ] No unintended auto-actions on persistProperties round-trips
- [ ] No duplicate rendering
- [ ] Tooltips show and hide correctly
- [ ] Empty state handled (no data, no search results)
- [ ] Dark mode toggle works if implemented
- [ ] `pbiviz package` completes with zero TypeScript errors

---
---

# Patterns

Reusable reasoning patterns extracted from real debugging sessions. Each is non-obvious, applicable across multiple features, and framework-agnostic (though discovered in PBI context).

---

## P1. Declarative State Rehydration
**Category**: State

**Context**: Any UI state (selection, expanded/collapsed, scroll position) that must survive DOM rebuilds.

**Core Principle**: State that only exists as DOM attributes (CSS classes, inline styles) is destroyed on every re-render. State must be recorded in a persistent field, and the render path must rehydrate from that field every time.

**Trigger Signals**:
- "It works on first click but not after a re-render"
- "The styling appears then disappears"
- "I have to click twice for it to take effect"

**Implementation Strategy**:
1. Store intent in a persistent field (e.g., `_activeSelection: string | null`)
2. Click handler writes to the field only — never applies DOM changes directly
3. End of every render path checks the field and applies DOM state
4. Field is cleared explicitly (on deselect, on external clear signal)

**Trade-offs**:
- Pro: Works regardless of how many render paths exist (update, toolbar, snap, resize)
- Con: Render function has a "rehydration tail" that runs even when nothing is selected

**Anti-Patterns**:
- Applying CSS classes only in the click handler (imperative one-shot)
- Rehydrating in only one render path (e.g., `update()` but not `renderVisual()`)
- Using a Set when only one value can be active (adds sync complexity)

---

## P2. CSS Variable Settings Pipeline (Zero-Flicker Updates)
**Category**: Performance / Rendering

**Context**: A host calls your `update()` for both data changes and settings changes, but you can't distinguish them via the update type flag.

**Core Principle**: Drive ALL settings through CSS custom properties. Separate `update()` into a "settings path" (just set CSS variables — zero DOM work) and a "data path" (full rebuild). Use a data hash to decide which path to take.

**Trigger Signals**:
- "Every format pane change causes a full re-render"
- "Scroll position resets when I change a color"
- "Animations replay when I toggle a setting"

**Implementation Strategy**:
1. `applySettings()` — sets CSS variables on root element. Called on EVERY update
2. `didDataChange()` — lightweight hash of actual data values
3. If hash matches → skip rebuild, only patch inline styles in-place
4. If hash differs → full `renderAll()` which also calls `applySettings()`

**Trade-offs**:
- Pro: Settings changes are instant, no DOM destruction, no lost state
- Pro: One `setProperty` call propagates to all elements using that variable
- Con: Every settings-driven property must be a CSS variable (no hardcoded px)
- Con: Hash must include ALL settings and highlight state — missing one = silent bug

**Anti-Patterns**:
- Using `VisualUpdateType` bitmask to distinguish data vs settings (unreliable in PBI)
- Hashing only row count + boundaries (fragile under cross-filtering)
- Forgetting to include structural booleans in the hash

---

## P3. Transform-Based View Switching (Bypass Scroll Compositor)
**Category**: Rendering / Animation

**Context**: Animating between two "views" within a container (e.g., gauge view → table view) in an embedded WebView where native scroll is uncontrollable.

**Core Principle**: The browser's scroll compositor thread processes scroll independently of JS. `scrollTop` manipulation fights it. Eliminate the scroll context entirely (`overflow: hidden`) and move content with `transform: translateY()` — a pure paint operation with no scroll system involvement.

**Trigger Signals**:
- "Scroll animation stutters going one direction but not the other"
- "preventDefault on wheel doesn't prevent the first scroll frame"
- "Native scroll-snap CSS doesn't work in WebView2"

**Implementation Strategy**:
1. Container: `overflow: hidden; padding: 0` — zero scroll context
2. Inner wrapper: `display: flex; flex-direction: column; padding: Npx`
3. Animate `transform: translateY()` on inner via rAF with ease-out cubic
4. Wheel events on container — `preventDefault` works immediately since there's no scroll context

**Critical Rules**:
- Never use `display: none` to hide slid-out content — collapses layout
- Never use `will-change: transform` in WebView2 — breaks `overflow: hidden` clipping
- Move padding from container to inner — so `overflow: hidden` clips at the border
- Use `getBoundingClientRect()` for slide distance, not `offsetTop`

**Trade-offs**:
- Pro: Zero-lag animation, works identically in both directions
- Pro: `preventDefault` has full effect from frame zero
- Con: Must manually manage "which view is active" state
- Con: Content outside the viewport still exists in DOM (not unmounted)

**Anti-Patterns**:
- Animating `scrollTop` via rAF (fights compositor going downward)
- `scrollTo({ behavior: "smooth" })` (uncontrollable speed, no intermediate events)
- CSS `scroll-snap-type` in WebView2 (unsupported)

---

## P4. Data Hash Gate (Fast Path vs Full Rebuild)
**Category**: Performance

**Context**: An external system calls your update function for many reasons (data change, settings change, resize, selection change), and you need to avoid expensive rebuilds when nothing meaningful changed.

**Core Principle**: Compute a deterministic fingerprint of all inputs that affect the DOM. If the fingerprint matches the previous call, skip the rebuild entirely. The hash must include EVERYTHING that could change the output.

**Trigger Signals**:
- "Every update triggers a full rebuild even when only a setting changed"
- "Resize causes data re-parse"
- "Selection reconciliation runs on fast path but state is stale"

**Implementation Strategy**:
```typescript
private didDataChange(dv: DataView): boolean {
    const cats = dv.categorical?.categories?.[0]?.values ?? [];
    const hlHash = /* highlight indices */;
    const settingsHash = JSON.stringify({ /* ALL format pane values */ });
    const hash = `${cats.join("|")}_${hlHash}_${settingsHash}`;
    if (hash !== this._lastHash) { this._lastHash = hash; return true; }
    return false;
}
```

**Critical Rules**:
1. Every setting must be in the hash — missing one = silent no-op when changed
2. Include highlight/selection state — visual appearance changes without data change
3. Reconcile selection state in BOTH paths (fast and full)
4. Only cancel animations/timers in the full rebuild path

**Anti-Patterns**:
- Relying on update type flags (frameworks reuse flags for multiple purposes)
- Hashing only array length (cross-filtering changes content, not count)
- Forgetting to add new settings to the hash when creating them

---

## P5. Flex Layout Over JS Measurement
**Category**: Layout

**Context**: An element needs to fill available space within a container, and the instinct is to measure the container then set explicit dimensions.

**Core Principle**: CSS flex layout handles space distribution declaratively. JS measurement of DOM dimensions is fragile — it depends on layout timing, border/padding accounting, and parent constraint propagation. Let the layout engine do the math.

**Trigger Signals**:
- "I'm using `requestAnimationFrame` to measure height and set `maxHeight`"
- "The measurement returns 0 on first render"
- "`clientHeight === scrollHeight` even though content overflows"

**Implementation Strategy**:
1. Parent: `display: flex; flex-direction: column; align-items: stretch`
2. Fixed children (toolbar, header): `flex-shrink: 0`
3. Scrollable child: `flex: 1 1 0; min-height: 0; overflow-y: auto`

**Critical Rule**: When a flex container has `overflow: auto/scroll`, every non-collapsible child needs `flex-shrink: 0`. Only the fill element remains shrinkable.

**Trade-offs**:
- Pro: No JS measurement, no timing issues, no reflow dependency
- Pro: Automatically adapts to container resize
- Con: Requires understanding flex constraints (min-height: 0 is non-obvious)

**Anti-Patterns**:
- `element.style.maxHeight = container.clientHeight - offset + "px"` (fragile, timing-dependent)
- Parent using `align-items: flex-start` (children don't stretch to fill)
- Missing `min-height: 0` on flex child (prevents overflow from activating)

---

## P6. Suppress Click After Drag
**Category**: Event Handling

**Context**: A scrollable/draggable container where `pointerup` fires a `click` event, causing accidental actions (selection, navigation).

**Core Principle**: The browser fires `click` after every `pointerup`, regardless of whether a drag occurred. You must intercept the click in capture phase with a one-time listener that blocks propagation.

**Implementation**:
```typescript
container.addEventListener("pointerup", () => {
    const blockClick = (ev: MouseEvent) => {
        ev.stopPropagation(); ev.preventDefault();
        container.removeEventListener("click", blockClick, true);
    };
    container.addEventListener("click", blockClick, true);
});
```

**Anti-Patterns**:
- Checking drag distance in the click handler (race condition — click fires before your state updates)
- `setPointerCapture` on scrollable containers (blocks ALL child click events)

---

## P7. Blur-Before-Click Race Condition
**Category**: Event Handling

**Context**: A dropdown/autocomplete where clicking an item should select it, but the input's `blur` event hides the dropdown before `click` fires.

**Core Principle**: Browser event order is: `blur` → `click`. If `blur` hides the dropdown immediately, the `click` target is removed from DOM before the event dispatches. A 150ms delay gives `click` time to fire.

**Implementation**:
```typescript
input.addEventListener("blur", () => {
    setTimeout(() => dropdown.classList.remove("visible"), 150);
});
```

---

## P8. Visibility Detection Needs Tolerance
**Category**: Layout

**Context**: Determining if an element is "visible" within a clipped container using `getBoundingClientRect()`.

**Core Principle**: `getBoundingClientRect()` reports layout position, not visual visibility. Padding, border-radius, and `overflow: hidden` clipping are not reflected in the rect values. An element technically "inside" the bounds may be invisible behind rounded corners or padding.

**Implementation**: Add tolerance matching the container's padding:
```typescript
const isVisible = tRect.top < cRect.bottom - TOLERANCE; // TOLERANCE = padding
```

---

## P9. Silent Callback Variant (Recursion Prevention)
**Category**: State

**Context**: A manager fires a callback to the coordinator (e.g., `onClose()` → `visual.ts`), which triggers a state change that calls back into the manager.

**Core Principle**: Any manager method that fires a callback must have a "silent" variant (e.g., `silentClose()`) for use in compound operations where the coordinator handles side effects directly. Without this, compound operations cause callback recursion → stack overflow.

---

## P10. Always Assign Inline Styles (Never Conditionally Skip)
**Category**: Rendering

**Context**: Applying user-controlled values (colors, sizes) as inline styles.

**Core Principle**: `if (color) el.style.background = color` only sets the style when a value exists. On reset (empty value), the stale inline style from the previous render persists. Always assign unconditionally:
```typescript
el.style.background = color || "";  // empty string removes inline override
```

---

## P11. Overlay Panel (Don't Resize Third-Party Containers)
**Category**: Layout

**Context**: Showing a side panel alongside a third-party component (map, chart, complex layout).

**Core Principle**: CSS `right`/`width` changes on third-party containers during transitions cause rendering failures — libraries can't recalculate during CSS animations. Make the main container always full-width and slide panels as overlays:

```css
.main-content { position: absolute; left: 0; right: 0; top: 0; bottom: 0; }
.side-panel {
    position: absolute; right: 0; z-index: 900;
    transform: translateX(100%);
    transition: transform 0.45s cubic-bezier(0.4, 0, 0.2, 1);
}
.side-panel.open { transform: translateX(0); }
```

---

## P12. CSS `contain: layout paint` (Not `strict`)
**Category**: Performance

**Context**: Isolating repaint on scroll containers.

**Core Principle**: `contain: strict` includes `contain: size` which forces explicit dimensions. Elements using flex/auto height collapse to 0. Use `contain: layout paint` instead — isolates repaint without requiring explicit height.

---

## P13. High-Frequency Event Throttling
**Category**: Performance

**Context**: `mousemove`, `scroll`, `resize` handlers that call expensive APIs.

**Core Principle**: Even cheap-per-call APIs become expensive at 60fps. Use a timer-based throttle:
```typescript
let timer = 0;
el.addEventListener("mousemove", (e) => {
    if (timer) return;
    timer = window.setTimeout(() => { timer = 0; }, 50);
    expensiveCall(e);
});
```

---

## P14. scrollIntoView Bubbles — Use scrollTo on Container
**Category**: Layout

**Context**: Scrolling to a specific element within a nested container.

**Core Principle**: `element.scrollIntoView({ behavior: "smooth" })` scrolls the entire page, not just the intended container. Use `container.scrollTo({ top: element.offsetTop, behavior: "smooth" })` instead — scoped to the specific scroll container.

---

## P15. Wheel Event Detects Intent at scrollTop=0
**Category**: Event Handling

**Context**: Detecting upward scroll intent when the container is already at the top (`scrollTop = 0`).

**Core Principle**: The `scroll` event only fires when `scrollTop` actually changes. At 0, scrolling up changes nothing, so no event fires. Use `wheel` event instead — `deltaY < 0` detects upward intent regardless of scroll position.

---

## Animation Reference

### Decision Table

| Scenario | Technique | Why |
|---|---|---|
| Scroll snap between sections | `transform: translateY()` via rAF | Bypasses scroll compositor |
| Smooth auto-scroll to target | `setInterval(16ms)` with pixel steps | Fires scroll events for sync |
| Horizontal wheel inertia | rAF with `diff * factor` | Accumulates target, glides to rest |
| CSS transitions (hover, select) | CSS `transition` property | GPU composited, zero JS |
| Element fade-in/out | `opacity` + `transition: 250ms ease` | Cheapest, no layout thrash |
| Scroll position restore | Direct `scrollLeft = value` | Instant, no animation needed |

### Easing Functions

```typescript
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);       // snap animations
const easeInOut = (t: number) => t < 0.5 ? 2*t*t : -1+(4-2*t)*t; // general
// Inertia: position += (target - position) * factor
// 0.08 = heavy glide, 0.12 = medium, 0.2 = light, 0.5 = snappy
```

### rAF Animation Template

```typescript
const animate = (from: number, to: number, duration: number, apply: (v: number) => void, onDone: () => void) => {
    const diff = to - from;
    const start = performance.now();
    const ease = (t: number) => 1 - Math.pow(1 - t, 3);
    const step = (now: number) => {
        const p = Math.min((now - start) / duration, 1);
        apply(from + diff * ease(p));
        if (p < 1) requestAnimationFrame(step);
        else { apply(to); onDone(); }
    };
    requestAnimationFrame(step);
};
```

### Duration Guide

| Duration | Use Case |
|----------|----------|
| 0.12s | Tiny elements, color/bg changes |
| 0.15s | Medium controls, multi-property |
| 0.25s | Card-level state changes, hover shadows |
| 0.30s | Structural transforms (chevron rotation) |
| 0.35s | Content reveal/hide |
| 0.50s | Container-level scroll snap |

### Easing CSS

- Material Standard `cubic-bezier(0.4,0,0.2,1)` — expand/collapse, transforms
- Ease-out `cubic-bezier(0,0,0.2,1)` — elements entering view
- Ease-in `cubic-bezier(0.4,0,1,1)` — elements leaving view

### Critical Animation Rules

1. Never use `scrollTo({ behavior: "smooth" })` in WebView2 for controlled animations — uncontrollable speed, no intermediate events
2. Never use `will-change: transform` in WebView2 — breaks `overflow: hidden` clipping
3. Never animate `scrollTop` on `overflow-y: auto` downward — compositor fights JS
4. Always cancel RAF/setInterval on DOM rebuild
5. Use `{ passive: false }` on wheel handlers that call `preventDefault`
6. CSS transitions for simple state changes — don't over-engineer with JS

---

## P16. Double requestAnimationFrame for Transition on New Elements
**Category**: Rendering / Animation

**Context**: Creating a DOM element and immediately toggling a CSS class to trigger a transition (e.g., slide-in panel, fade-in card).

**Core Principle**: A single `requestAnimationFrame` runs before the browser has *painted* the element in its initial state. The browser batches "add element" + "add class" into the same paint, so it never sees the starting position and skips the transition entirely.

**Implementation**:
```typescript
container.appendChild(element);
requestAnimationFrame(() => {
    requestAnimationFrame(() => {
        element.classList.add("animate-in");
    });
});
```

**When it doesn't apply**: If the element is persistent (created once, kept in DOM, toggled via class), single rAF is sufficient — the browser already knows the element's painted initial state. Prefer persistent elements when the panel is reused frequently.

**Anti-Patterns**:
- Single rAF on dynamically created elements (snaps to final position)
- `setTimeout(0)` (unreliable timing, not frame-aligned)

---

## P17. DOM Removal Timeout Must Match CSS Transition Duration
**Category**: Animation

**Context**: Removing an element from the DOM after triggering a CSS exit transition (e.g., slide-out, fade-out).

**Core Principle**: If `setTimeout(() => el.remove(), N)` uses a value shorter than the CSS `transition` duration, the element is yanked from the DOM mid-animation, causing a snap/disappear instead of a smooth exit.

**Implementation**:
```typescript
// CSS: transition: transform 0.75s ...
element.classList.remove("visible");
setTimeout(() => element.remove(), 800); // ≥ transition duration + small buffer
```

**Rule**: Always grep for the `setTimeout` when changing CSS transition durations, and vice versa. They must stay in sync.

**Alternative**: Don't remove the element — keep it in the DOM and toggle a CSS class. The exit transition plays naturally, no timeout needed. Avoids the sync problem entirely.

---

## P18. CSS Animation Shorthand Must Include animation-name
**Category**: Rendering / Animation

**Context**: Defining CSS animations using `@keyframes` and separate class selectors.

**Core Principle**: Splitting animation properties across grouped selectors (`animation-timing-function`, `animation-iteration-count`) while omitting `animation-name` produces zero errors and zero visual effect. The animation silently does nothing.

**Trigger Signals**:
- "I defined keyframes and added the class but nothing animates"
- "No CSS errors, no JS errors, but the element doesn't move"

**Implementation**: Always use the `animation` shorthand — it forces inclusion of `animation-name`:
```css
.my-anim { animation: my-keyframes 1.5s ease-in-out infinite; }
```

**Anti-Patterns**:
- Grouping classes with shared timing/iteration but no `animation-name` per class
- Relying on `animation-name` being "inherited" from the keyframes proximity (it isn't)

---

## P20. Z-Index Tie Broken by DOM Paint Order
**Category**: Rendering / Layout

**Context**: Two sibling elements with equal `z-index` values, where a hover state on one must NOT cover the other (e.g., sticky column + hoverable chart bars in the same scroll container).

**Core Principle**: When two elements share the same `z-index` in the same stacking context, the later one in DOM order paints on top. A "hovered bar rises to z-index: 10" over a "sticky column at z-index: 10" will visually cover the column, because the chart container is rendered after the column container.

**Trigger Signals**:
- "On hover the element goes in front of another thing that should stay on top"
- "They have the same z-index but paint order is wrong"
- "I increased z-index to N to beat the hover, but now it covers the sticky header"

**Implementation Strategy**:
1. Grep ALL `z-index` values in the feature's stacking context
2. Map the desired stacking: what must always be above what?
3. Pick values that satisfy ALL pairwise constraints
4. Leave room between tiers (e.g., 5 / 10 / 15 / 20) so future elements can slot in

**Anti-Patterns**:
- Bumping to an arbitrary large value (e.g., 999) without checking what else uses it
- Assuming `position: relative` creates a stacking context — it doesn't unless combined with `z-index: <non-auto>`, or `opacity < 1`, `transform`, `filter`, etc.
- Fixing one z-index bug and causing another at a different overlap point (sticky header vs sticky column intersections are classic)

**Stacking context quick reference**:
- Creates new context: `position` + `z-index: <number>`, `opacity < 1`, `transform`, `filter`, `will-change: transform`, `isolation: isolate`
- Does NOT create context: `position: relative` alone, `overflow: hidden` alone

---

## P19. Inner Wrapper for Animations on Positioned Elements
**Category**: Rendering / Layout

**Context**: Applying CSS `transform`-based animations (bounce, spin, shake) to elements whose position is managed by a library via `transform: translate3d()`.

**Core Principle**: CSS `transform` is a single computed value — an animation that sets `transform: rotate(360deg)` completely replaces `transform: translate3d(x,y,0)`, breaking positioning. The element snaps to `(0,0)` during animation.

**Trigger Signals**:
- "Animated elements jump to the top-left corner"
- "Animation works but the element loses its position"
- "Library uses transform for positioning and my animation fights it"

**Implementation**: Add an inner wrapper element; apply animations to the wrapper, not the positioned element:
```html
<div style="transform: translate3d(...)">   <!-- library-controlled, untouched -->
  <div class="anim-target">                 <!-- animation applied here -->
    [content]
  </div>
</div>
```

**Applies to**: Leaflet markers, D3 positioned elements, drag-and-drop libraries, any system using CSS `transform` for layout.

**Anti-Patterns**:
- Applying transform animations directly to positioned containers
- Using `will-change: transform` thinking it isolates the animation (it doesn't — same property, same conflict)

### 15.28 Never Mutate formattingSettings — Use Effective Values
[retry-lesson] [date: 2026-04-09]

**Problem**: Toolbar toggle overrides were applied by mutating `s.general.showAsPercent.value` directly. This caused PBI's format pane UI to reflect the toolbar override — the author saw the wrong toggle state and couldn't independently control it.

**Root cause**: `formattingSettings` is the same object PBI's format pane reads. Mutating it makes the format pane and toolbar indistinguishable — they become one control, not two.

**Solution**: Never mutate `s.general.*`. Compute effective values separately:
```typescript
// In update(), after reading format pane + toolbar override:
this._effectivePct = this._tbShowAsPercent !== undefined
    ? this._tbShowAsPercent : s.general.showAsPercent.value === true;

// In ALL rendering/logic — use this._effectivePct, never s.general.showAsPercent.value
// In click handlers — update this._effectivePct, never s.general.showAsPercent.value
```

**Key principle**: Format pane values are read-only from the visual's perspective. The visual can override the EFFECT but must never change the SOURCE. Two separate instance variables:
- `_fpShowAsPercent` — raw format pane value (read once per update, never modified)
- `_effectivePct` — format pane + toolbar override (used everywhere in rendering)

This separation makes toolbar and format pane truly independent controls.

---

## 11.0 FX Conditional Formatting Silently Fails for withSeries / Inner-Grain Identities (CRITICAL)
[retry-lesson] [date: 2026-04-20]

**Context**: A categorical dataview using `for.in` + `group.by` (separated identity axes). Per-data-point identity for the inner grain is built with `.withCategory(cats, i).withSeries(values, grp).createSelectionId()`. FX Mode 2/3 is wired up per the `SampleBarChart` pattern — `dataViewWildcard` + `altConstantSelector`, `instanceKind: ConstantOrRule`, Container/ContainerItem pickers.

**Problem**: FX lightning-bolt displays. Rule editor accepts measures/rules. No error. But nothing persists — `dv.metadata.objects` shows no `$instances`, per-row `col.objects?.[i]?.[card]?.[prop]` is undefined everywhere, visual renders fallback color forever.

**Root cause**: PBI exposes series identity as `{ identityIndex: N }` (index-based pointer into `valueGroups`), NOT a resolvable `DataViewScopeIdentity` with an expression. The FX rule resolver requires a full identity expression to key per-instance storage. With only an index, it cannot map evaluated output back to `cat.values[i].objects[j]` — output silently dropped. Inspecting `grp.identity` directly confirms shape is `{ identityIndex: N }`. Confirmed in PBI Desktop + Service as of API 5.x.

**No code-side fix exists.** Platform limitation. Mode 2 `altConstantSelector` and Mode 3 raw `altConstantValueSelector` fail identically — same resolver.

**Solution — Mode 0 (data role)**:
1. Add a `Measure` data role in `capabilities.json` (e.g., `sliceColor`)
2. Bind inside `values.group.select` — PBI evaluates at (category × series) natively
3. Read in `parseDataView` via `grp.values.find(v => v.source.roles?.["X"]).values[i]`
4. Include measure values in Data Hash Gate (P4) for live updates
5. Author writes DAX `SWITCH(...)` as the color measure — that DAX IS the conditional rule

**Keep FX for category-only identities** (`withCategory(cats, i)` alone) — those produce proper `DataViewScopeIdentity` and work correctly.

**Diagnostic signature**:
- FX editor visibly works in format pane
- `selectionId.getSelector()` returns `{ data: [{ identityIndex: N }] }` (bad) vs `{ data: [{ identity: ..., kind: 1 }] }` (good)
- `readRowColor(dv, i, card, prop)` returns `null` for every row after user sets a rule
- No `$instances` key under `dv.metadata.objects.<card>`

**First attempts that failed**:
- `selector: ["category", "tableCategory"]` on capability rule → multi-role selectors silently invalid
- `selector: ["tableCategory"]` single-role → FX engine still dropped output because per-series identity was index-only
- Building altConstantSelector from `withSeries(...).createSelectionId().getSelector()` → selector shape is `{identityIndex:N}`, engine can't persist to it

**What finally worked**: Abandon FX entirely for per-segment scope. Add `sliceColor` Measure data role. User binds their DAX color measure directly. Zero FX plumbing, works reliably.

**Impact**: Any visual with `for.in` + `group.by` needing per-segment/per-slice/per-bubble color must use a Measure data role, NOT FX. Applies to: multi-gauge with inner table pills, sliced pie/bubble charts, grouped bar per-bar override, heatmap cell color, any sliced chart built on category+series dataviews.

**Sources**: MultiGaugeVisual per-slice pie/bubble color, 2026-04-20. Skills updated: `PBI-add-fx-conditional-formatting-segmented`, `add-fx-conditional-formatting`.

---

## 11.0b Table DataView Per-Slot FX \u2014 Full Protocol (CRITICAL)
[retry-lesson] [date: 2026-04-22]

**Context**: A `table` dataViewMapping visual with N capability slot properties (`m0_bgFx`..`m5_bgFx` + text equivalents), each driving an independent ColorPicker FX rule per bound measure. `instanceKind: ConstantOrRule` is set on every slice. User sets different DAX rules on different slots; expects each slot's rule to evaluate per-row-per-column and paint only its own measure's cells.

**Full story across three bugs, solved in order**:

### Bug 1: FX rule accepted in UI but rows[i] never gains color values

**Symptom**: `dv.table.columns.length` grows by one per active rule (synthetic column appears with `roles: {}`, `type.text: true`, queryName like `"__Measures.<M> Background Color"`), but `dv.table.rows[i].length` stays unchanged \u2014 the synthetic column has no per-row values. Reading `row.objects[colIdx]` / `column.objects[rowIdx]` returns null every time.

**Root cause**: Capability missing the `rule` metadata block. `instanceKind: ConstantOrRule` on the slice makes the lightning bolt APPEAR; `rule` metadata on the capability makes PBI actually EMIT values. Both are required and they are independent switches.

**Fix**: each FX-capable property needs:
```json
"m0_bgFx": {
  "type": { "fill": { "solid": { "color": true } } },
  "rule": {
    "inputRole": "values",
    "output": { "property": "m0_bgFx", "selector": ["values"] }
  }
}
```

After this, `rows[i].length === columns.length` and the color hex strings appear at the synthetic column's positional index.

### Bug 2: Name-matching synthetic columns to slots is unreliable

**Symptom** (after Bug 1 fix): Measure 1's FX works. Measure 2/3+ do not \u2014 cells still paint the fallback constant. Diagnostic shows the synthetic column IS being emitted and contains per-row colors, but our parser can't identify which slot it belongs to.

**Root cause**: PBI names the synthetic column after the measure the rule's DAX REFERENCES, not after the slot's "base" measure. A rule on `m1_bgFx` (M2's slot) whose DAX evaluates `IF [PWP Finish Plan Skyline] > X, red, default` produces a column named `"PWP Finish Plan Skyline Background Color"` \u2014 even when that measure isn't bound to Values at all. Name-matching `baseName + " Background Color"` misses everything except the degenerate case where the user's rule happens to reference the slot's own base measure.

**Fix**: PBI encodes the owning capability property on the synthetic column's `relatedObjects` field:
```
col.relatedObjects = { colorsByMeasure: { m1_bgFx: [null] } }
```
Match by `col.relatedObjects.<cardName>.<slotProperty>`, NOT by displayName. This is bulletproof regardless of what the rule DAX references.

```typescript
for(let j = 0; j < cols.length; j++){
  const related: any = (cols[j] as any)?.relatedObjects?.colorsByMeasure;
  if(!related) continue;
  for(const prop of Object.keys(related)){
    const m = /^m(\d+)_(bg|text)Fx$/.exec(prop);
    if(!m) continue;
    const slotIdx = Number(m[1]);
    const kind    = m[2] as "bg" | "text";
    if(kind === "bg") fxColIndex[slotIdx].bgIdx   = j;
    else              fxColIndex[slotIdx].textIdx = j;
  }
}
```

Also verified: `col.expr.ref` holds the display-name-like string; `col.isMeasure: true`; `col.rolesIndex: {}`. Only `relatedObjects` carries the slot identity.

### Bug 3: Editing an FX rule doesn't update the visual live

**Symptom** (after Bugs 1 & 2 fixed): FX rules paint correctly when first applied. But editing an existing rule (changing threshold, color, condition) does nothing until the user navigates pages or reloads. Cells remain painted per the OLD rule's output.

**Root cause**: Data Hash Gate (P4) misses the FX color value stream. `fxColIndex` structure is unchanged when a rule is edited (same slot, same synthetic column index), and cell-level data is unchanged (the underlying measure values haven't changed). Only the synthetic column's per-row values change. Not hashed \u2192 fast path \u2192 no re-render.

**Fix**: include a sampled signature of each synthetic column's per-row values in the data hash:
```typescript
fxSig: ((): string => {
  const rows: any[] = dv?.table?.rows ?? [];
  const step = Math.max(1, Math.floor(rows.length / 256) || 8);
  return fxColIndex.map((e, k) => {
    const sample = (idx: number) => {
      if(idx < 0) return "";
      const out: string[] = [];
      for(let i = 0; i < rows.length; i += step) out.push(String(rows[i]?.[idx] ?? ""));
      return out.join("|");
    };
    return `${k}:${e.bgIdx}:${sample(e.bgIdx)}:${e.textIdx}:${sample(e.textIdx)}`;
  }).join(";");
})()
```
Samples every Nth row (~256 samples per column) \u2014 strong signal, bounded cost. Any rule edit changes some sampled rows' output \u2192 hash differs \u2192 full rebuild fires.

### Full checklist for per-slot FX on table dataviews

1. **Capability**: per-slot property with BOTH `type: fill.solid.color` AND `rule: { inputRole, output: { property, selector } }`.
2. **Slice**: `instanceKind: ConstantOrRule` on the ColorPicker.
3. **Visibility**: toggle `slice.visible` per-slot based on the measure-picker selection (standard \u00a73.5 pattern).
4. **Parser**: build `fxColIndex[slotIdx] = { bgIdx, textIdx }` by scanning `col.relatedObjects.<cardName>.<slotProp>` \u2014 never by name.
5. **Renderer**: `readRowFxColor(dv, rowIdx, fxColIdx)` returns `dv.table.rows[rowIdx][fxColIdx]` as string (or null when rule returned "default"). Fallback chain: FX output \u2192 slot's constant ColorPicker value \u2192 hardcoded default.
6. **Hash**: include both `fxColIndex` structure AND a sampled signature of per-row synthetic column values. Both are needed \u2014 neither alone covers rule edits.
7. **Migration**: capability changes CAN invalidate persisted rules. After changing `rule` metadata, users may need to re-set rules on existing reports. Acceptable during development; plan migration for production.

**Do NOT use for**:
- Per-segment / per-slice / per-bubble scope in categorical dataviews \u2014 see \u00a711.0 (Mode 0 data role is the only reliable path).
- ItemDropdown / NumUpDown / ToggleSwitch properties \u2014 `ConstantOrRule` is ColorPicker-only.

**Impact**: Unlocks native-matrix-grade conditional formatting in custom table visuals, with per-slot independence (each measure's rule stands alone, no overwrites), live editing, and correct evaluation in row\u00d7column filter context.

**Sources**: HeatMap per-measure FX, 2026-04-22. Three sequential diagnostic sessions established the full protocol. Verified with 3 measures \u00d7 bg+text FX rules on each, independently editable.

---

## 11.0c populateFormattingSettingsModel Does Not Reliably Bind Text-Typed ItemDropdowns (CRITICAL)
[retry-lesson] [date: 2026-04-22]

**Context**: A format-pane `ItemDropdown` slice whose capability property is declared as `"type": { "text": true }` (the standard way to store dynamic enum selections that aren't known at build time \u2014 e.g., a "which measure" picker whose items are bound field names). `populateFormattingSettingsModel` is called each update.

**Symptom**: User picks a value in the dropdown. `dv.metadata.objects.<card>.<picker> = "val:2"` (correctly persisted). But on the next `update()` call, `s.<card>.<picker>.value` is either `undefined` or stuck on the default. Switching selections in the dropdown does nothing \u2014 the visual never responds. Adding `console.log(s.<card>.<picker>.value)` shows `undefined` right after `populateFormattingSettingsModel` runs, even though `dv.metadata.objects.<card>.<picker>` contains the correct string.

**Root cause**: `populateFormattingSettingsModel` (formattingSettingsService, `powerbi-visuals-utils-formattingmodel` 6.x) reliably binds primitive-typed slices (`ToggleSwitch` \u2192 bool, `NumUpDown` \u2192 number, `ColorPicker` \u2192 `{value:string}`) but has a gap for `ItemDropdown` whose capability is stored as `text`. The service expects an `enumeration` capability type, which doesn't fit dynamic item lists. It silently does not populate the slice's `.value` field.

**Solution**: skip the formattingSettings API for dynamic text dropdowns. Read the persisted value directly from `dv.metadata.objects`:

```typescript
private configureCard(dv: DataView): void {
  // Build the dropdown items from runtime data (e.g. bound measure names)
  const items = this.buildItemsFromData();
  card.picker.items = items;

  // Read the persisted selection DIRECTLY \u2014 don't trust s.card.picker.value
  const metaPicker = (dv?.metadata?.objects as any)?.card?.picker;
  const persisted = typeof metaPicker === "string" ? metaPicker : "";
  const selected  = items.find(i => i.value === persisted)?.value
                 ?? items[0]?.value
                 ?? "";

  // Write back into the slice so the format pane reflects the resolved selection
  card.picker.value = { value: selected, displayName: items.find(i => i.value === selected)?.displayName ?? "" };
}
```

**Alternative that also works**: subscribe to picker changes via a `persistProperties` hook in the dropdown's `onChange`, but that requires a round-trip through PBI and has the same staleness problem if you read from `formattingSettings` after.

**Applies to**:
- Dynamic "which measure / which field" dropdowns whose items come from bound data roles
- Severity/status dropdowns whose values come from observed data (when not using the \u00a73.5 indexed slot pattern)
- Any `ItemDropdown` where the capability is `text` (not `enumeration`)

**Does NOT apply to**: static `enumeration` dropdowns declared entirely in capabilities.json. Those bind correctly through the service.

**Detection signature**:
- `metaPicker` in `dv.metadata.objects` is a string like `"val:2"` (correct)
- `s.<card>.<picker>.value` is `undefined` or the default (incorrect)
- Debug log in the slice's change handler never fires, but format pane shows correct selection visually

**Impact**: unlocks dynamic dropdowns that drive per-measure / per-field UI. Without this fix, any text-typed ItemDropdown stays frozen and the user thinks the picker is broken.

**Sources**: HeatMap per-measure color picker (colorsByMeasure.measurePicker) and Binding Fields card (bindingFields.*Measure), 2026-04-09 \u2192 2026-04-22.

---

## 11.0d Per-Row FX on Categorical Visuals \u2014 Wildcard Selector + Slot-Aware Reader (CRITICAL)
[retry-lesson] [date: 2026-04-27]

**Context**: A categorical visual (`categorical.categories.for.in: <role>`) wants the format pane FX (lightning-bolt / conditional formatting) to evaluate the author's DAX rule **per row of the bound role**, so each rendered datum (toggle button, bar, marker, \u2026) gets its own value-driven color. Standard pattern from CLAUDE.md \u00a7P25 (`instanceKind: ConstantOrRule`) is necessary but NOT sufficient \u2014 and there are two non-obvious gotchas, both of which silently produce "FX applies one color to everything" behavior.

### Gotcha 1: Wildcard selector on the slice is required for per-row emission

`instanceKind: ConstantOrRule` alone makes the FX UI appear, but PBI evaluates the rule **once per visual** in the overall filter context and returns a single resolved color. Per-row outputs do NOT land in `cat.objects[i]` \u2014 `cat.objects` is `undefined` / empty.

The fix: add a `dataViewWildcard` selector to the slice. PBI's tooling exposes `dataViewWildcard.createDataViewWildcardSelector(dataViewWildcard.DataViewWildcardMatchingOption.InstancesAndTotals)` (from `powerbi-visuals-utils-dataviewutils`). The shape is plain JSON, so it can be inlined to avoid the extra dependency:

```typescript
const FX_SELECTOR = {
    data: [{ dataViewWildcard: { matchingOption: 0 } }]   // 0 = InstancesAndTotals
} as unknown as powerbi.data.Selector;

new formattingSettings.ColorPicker({
    name: "thumbGlowColor",
    value: { value: "#60A5FA" },
    instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule,
    selector: FX_SELECTOR
});
```

Plus the matching capability `rule` metadata:

```jsonc
"thumbGlowColor": {
    "type": { "fill": { "solid": { "color": true } } },
    "rule": {
        "inputRole": "<roleName>",
        "output": { "property": "thumbGlowColor", "selector": ["<roleName>"] }
    }
}
```

After both pieces are in place, PBI emits per-row resolved colors to `cat.objects[i].<card>.<prop>.solid.color`.

**Diagnostic**: dump `cat.objects` in `update()`. If it shows `NONE`, the slice is missing the wildcard selector. If it shows `r0={"thumb":{...}}`, emission is working \u2014 move to gotcha #2.

### Gotcha 2: Slot-aware reading when using the Apply-to / per-instance slot pattern

If the visual uses CLAUDE.md \u00a73.5's slot pattern for per-instance overrides \u2014 `prop`, `prop_0`, `prop_1`, \u2026 with an `indexMap` \u2014 PBI keys the per-row FX output under **whichever property the author was editing**:

| Author edits FX from\u2026                                  | Output keyed under         |
|---------------------------------------------------------|----------------------------|
| "All toggles" / "All categories" view                   | `prop` (unprefixed)        |
| Per-instance view (e.g. "Toggle 1") with slotIdx = 1    | `prop_1`                   |

A naive reader that only looks at the unprefixed `prop` misses the slot variant \u2014 the rule fires, the per-row colors are in `cat.objects[i]`, but the visual reads `null` and falls back to the constant. Symptom is identical to gotcha #1 (one color cascades to everything), but `cat.objects` IS populated.

The fix: the per-row reader must check the slot variant first, then fall back to the unprefixed name:

```typescript
private colorForRow(state, rowIdx, cardName, propName, fallback): string {
    if (state.cat?.objects && rowIdx >= 0) {
        const row     = state.cat.objects[rowIdx];
        const cardObj = row?.[cardName];
        if (cardObj) {
            const slotIdx = this.cardIndexMaps[cardName]?.[state.queryName];
            const keys = (typeof slotIdx === "number")
                ? [`${propName}_${slotIdx}`, propName]    // slot first, then all-default
                : [propName];
            for (const key of keys) {
                const c = cardObj[key]?.solid?.color;
                if (typeof c === "string" && c !== "") return c;
            }
        }
    }
    return this.resolveColor(cardName, propName, state.queryName, fallback);
}
```

Priority order matches the Apply-to UX: per-instance override wins over all-default, both win over constant.

### Combined diagnostic flow

```
[ ] Cat-level: instanceKind: ConstantOrRule on the slice               (FX icon shows)
[ ] Capability: "rule": { inputRole, output: { property, selector } }   (rule registered)
[ ] Slice: selector: FX_SELECTOR (wildcard)                            (per-row emission)
[ ] Reader: try `prop_<slotIdx>` first, then `prop`                    (slot-aware lookup)
```

Skipping any one of the four produces "FX applies one color to all rows" with subtly different symptoms. The diagnostic order is exactly that list \u2014 dump `cat.objects` first; if empty the issue is upstream (slice/capability), if populated the issue is reader.

**Generalized rule**: per-row FX on categorical visuals is a **four-piece protocol**, not the two-piece pattern documented in \u00a7P25. Document them together when adding FX to any new visual.

**Sources**: Toggle Button thumbGlowColor + 4 text colors per-toggle FX, 2026-04-27.

---

## 11.0e applyJsonFilter Requires Native Typed Values, Never Stringified (CRITICAL)
[retry-lesson] [date: 2026-04-28]

**Context**: A custom visual uses `host.applyJsonFilter` with `IBasicFilter` to cross-filter sibling visuals. The visual stores user-facing display values as **strings** (for rendering, comparison, persistence) and naively passes them as the filter's `values[]`.

**Problem**: filter silently no-ops for non-text columns (integer, decimal, date, boolean). Text columns work. The filter object is structurally valid; PBI's filter engine just won't match strings against non-string column types. No error, no warning, just nothing happens.

**Symptom signature**:
- Cross-filter to other visuals works when bound field is text (`"completed"` matches `"completed"` ✓).
- Cross-filter is a no-op when bound field is numeric / date / bool (`["1"]` ≠ `Day=1<int>` ✗).
- The visual's own internal cascade still works (because its cascade compares stringified values on both sides, not the typed value the filter engine sees).

**Root cause**: `cat.values[]` arrives **pre-typed** by PBI (`number | Date | string | boolean | null`). If the visual stringifies for display (`String(v)`) and uses that string in the filter, the type info is lost. PBI's matcher does strict type compare.

**Solution**: round-trip through `cat.values[idx]` to get the column's native entry before sending.

```typescript
const idx = (cat.values as powerbi.PrimitiveValue[]).findIndex(v =>
    (v == null ? "(blank)" : String(v)) === selectedValueDisplay);
if (idx < 0) return null;
const rawValue = cat.values[idx];   // native: number / Date / string / boolean
return {
    $schema: "http://powerbi.com/product/schema#basic",
    target: { table, column },
    operator: "In",
    values: [rawValue],              // typed — NOT stringified
    filterType: 1
};
```

**Diagnostic**: log `value=${v}<${typeof v}>` in the filter builder. If you see `<string>` for a column you know is integer/date, that's the bug.

**Generalized rule**: `cat.values` arrives typed. The display layer can stringify for rendering and comparison, but anything handed back to PBI's data engine — `applyJsonFilter` values, persisted-property typed values, expression scopes — **must** carry the native type. The same caveat applies to bound role measures whose output types feed downstream code.

**Sources**: Toggle Button Year + Month + Day cross-filter, 2026-04-28. Text fields filtered fine; integer Year/Day silently no-op'd until the round-trip-via-cat-values fix.

---

## 11.1 Dual dataViewMappings Role Collision (CRITICAL)

Two `dataViewMappings` that share ANY data role (even via different access patterns like `categories` vs `group.by`) cause PBI's query engine to crash with `additionalProjections` errors. The `max: 0` constraint approach does NOT prevent the collision — PBI sees the shared role in both mappings regardless. The error message gives no hint that the root cause is the capabilities structure.

**Solution**: Always use a single `dataViewMapping`. Choose the right data shape for the feature:

| Shape | Technique | When to use | Dedup needed? |
|---|---|---|---|
| **Nested containment** | `for.in` + `group.by` | One dimension contains the other (category → sub-rows). PBI produces a nested structure via `grouped()` | No — PBI handles grouping natively |
| **Time-series per entity** | Cross-join (both fields in `categories.select`) | You need `(entity, date, value)` triplets — the Cartesian product IS the right data shape for plotting x/y points per entity | Yes — `parseData()` must aggregate non-chart fields (counts → sum, text → first non-blank, categories → first row value) |

**Rule**: Never use dual dataViewMappings with shared roles. Always collapse to one mapping. The cross-join isn't always a workaround — for time-series it's the correct shape.

---

## P21. Startup Animation Suppression — setTimeout(0) Pattern
**Category**: Rendering / Animation

**Context**: Elements that should render in their final state on initial load (e.g., already-expanded panels) briefly animate when CSS transitions are active.

**Core Principle**: `element.style.transition = "none"` → set final styles → `element.offsetHeight` (force reflow) → `element.style.transition = ""` does NOT work. The browser batches all style changes in the same synchronous context into one paint frame, seeing only the final state with transitions re-enabled.

**Implementation**:
```typescript
element.style.transition = "none";
// set all final-state styles
element.style.maxHeight = "none";
element.style.opacity = "1";
setTimeout(() => { element.style.transition = ""; }, 0);
```

**Why**: `setTimeout(0)` defers transition re-enable to the next event loop tick, giving the browser one paint frame with `transition: none`. The `offsetHeight` force-reflow trick is insufficient because the browser's style resolution still batches within the same task.

**Anti-Patterns**:
- `offsetHeight` force reflow between `transition: none` and `transition: ""` (same paint frame)
- `requestAnimationFrame` alone (may still batch in same compositing frame)

---

## P22. Never Bulk-Clear Saved State Between Render Cycles
**Category**: State / Animation

**Context**: Saving DOM state (e.g., SVG elements for animation) before destruction, then consuming it during rebuild. A `.clear()` at the end of the render cleans up unconsumed entries.

**Core Principle**: The host system (PBI, or any framework) may fire rapid consecutive update calls (e.g., sort-by-column resolution, two-phase field binding, cross-filter cascade). A bulk `.clear()` at the end of render cycle N destroys state before render cycle N+1 can consume it.

**Trigger Signals**:
- "Animation works for most columns but not for Column X" (where X has sort-by-column enabled)
- "The saved state is empty when the second render runs"
- "It works if I add a setTimeout delay"

**Implementation**:
- Delete consumed entries individually: `savedState.delete(key)` in the consumer
- Never `.clear()` the entire map at end of render
- Unconsumed entries persist harmlessly — overwritten on next save cycle for the same key
- For change-detection hashes: don't update to empty/null values (`if (hash !== "") lastHash = hash`), so intermediate empty updates don't poison the comparison

**Anti-Patterns**:
- `savedState.clear()` at end of render (destroys entries needed by rapid follow-up renders)
- Updating a comparison hash to empty string on intermediate data (prevents real change detection)

---

## P23. Persist-Skip Guard Must Use Timestamp, Not Boolean
**Category**: State / Event Handling

**Context**: A component calls a host API that triggers a round-trip callback (e.g., `persistProperties()` → `update()`). A boolean flag is set before the call to skip the expected round-trip.

**Core Principle**: External events (user interactions, cross-component communication) can race ahead of the round-trip. A boolean flag doesn't distinguish "our own round-trip" from "real external event" — it swallows whichever arrives first.

**Trigger Signals**:
- "The first interaction after [action] is ignored"
- "It works on the second try but not the first"
- "Adding a console log shows the update was SKIPPED"

**Implementation**:
```typescript
private _persistTime: number = 0;
private _persistPending: boolean = false;

// Before persist:
this._persistPending = true;
this._persistTime = performance.now();

// In update:
if (this._persistPending) {
    this._persistPending = false;
    if (performance.now() - this._persistTime < 500) return; // genuine round-trip
    // else: stale flag, external event arrived — process normally
}
```

**Anti-Patterns**:
- Blind boolean cleared on next callback (races with external events)
- Counter-based (same race — external event increments counter unexpectedly)
- No guard at all (double-render on every persist)

---

## P24. Unconditional Save + Conditional Restore for DOM-Rebuilding Frameworks
**Category**: State / Rendering

**Context**: A framework rebuilds the entire DOM on every update cycle. Expensive-to-create elements (charts, SVGs, canvases) are destroyed and must be restored. An animation should play only when underlying data changes.

**Core Principle**: Gating the *save* on "did data change?" means non-data updates (selection, resize, style) destroy the element without saving it. The restore path finds nothing and re-renders from scratch — with potentially stale data — creating a flash.

**Implementation**: Save unconditionally, restore conditionally:
```typescript
// SAVE: always, on every render cycle (guarded only by element health)
if (element && !element.dataset.erasing) savedElements.set(key, element);

// RESTORE: branch on what changed
if (hasSaved && !dataChanged) {
    container.appendChild(saved);           // re-append as-is
} else if (hasSaved && dataChanged) {
    container.appendChild(saved);
    animateTransition(saved, renderNew);    // erase → redraw
} else {
    renderNew();                            // first time
}
```

**Anti-Patterns**:
- Gating save on data-change flag (non-data updates lose the element)
- Always re-rendering when saved element exists (unnecessary work + flash)
- Saving mid-animation elements (stale/partial state restored)

---

---

## P25. FormattingSettingsService ColorPicker Requires instanceKind for FX
**Category**: Format Pane / API

**Context**: Using `FormattingSettingsService` (powerbi-visuals-utils-formattingmodel 6.x) with `ColorPicker` slices.

**Core Principle**: The FX button does NOT appear automatically on `ColorPicker` in the new API. You must set `instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule` on every ColorPicker.

**Critical**: Property is `instanceKind` (singular, single value), NOT `instanceKindType` (wrong name) or `[ConstantOrRule]` (wrong — not an array). Only `ColorPicker` needs it; `NumUpDown`/`ToggleSwitch`/`ItemDropdown` don't.

---

## P26. Format Pane Values Must Be Piped to CSS Variables
**Category**: State / Rendering

**Context**: Format pane values parsed but UI doesn't respond to changes.

**Core Principle**: Two paths to the DOM:
1. **CSS elements**: `applySettings()` sets per-property CSS vars. LESS uses `var(--format-override, var(--theme-default))`. Zero DOM rebuild.
2. **JS/SVG elements**: Read from model in render methods. Include settings in data hash so gate triggers rebuild.

**Anti-pattern**: Only setting theme CSS vars, not format pane overrides → color pickers do nothing.

---

## P27. Per-Series Clip-Path for Legend Toggle Animation
**Category**: Rendering / Animation

**Context**: Multi-series chart (line/area/bar) with a legend that toggles series visibility. Naive re-render on legend click erases ALL lines and redraws the remaining ones.

**Core Principle**: A single global clip-path on the chart can only animate the whole chart at once. To animate ONE series independently, each series must own its own `<clipPath>` + wrapping `<g data-series="name">`. Legend click sets a pending-toggle flag; the render entry short-circuits the normal erase/redraw branch and animates only the target clip rect.

**Trigger Signals**:
- "All lines erase together when I hide one"
- "Only one line should animate, others should stay put"
- "Legend toggle feels heavy / redraws everything"

**Implementation Strategy**:
1. Each series renders inside `<g class="series" data-series="X" clip-path="url(#clip-X)">`; each clip in defs has a `<rect data-series-clip="X" width={plotW} .../>`.
2. Instance state: `_pendingLegendToggle: { name, action: "hide"|"show" } | null`.
3. Legend click: update hidden set, set pending flag, call full re-render.
4. Render entry: if pending is set, skip the normal full-erase branch.
   - **Hide**: re-attach saved SVG, animate target clip rect width → 0, remove group on done.
   - **Show**: render fresh with `skipAnimation=true`, set new series' clip width=0, animate to plotW.
5. Do NOT include the hidden-set in the data hash — keeps the normal branch stable across toggles.

**Anti-Patterns**:
- Single global clip-path for draw animation (forces all-or-nothing)
- Including `hiddenMeasures` in data hash (legend toggles look like data changes)
- Re-rendering chart container on legend click without per-series animation hooks
- Endpoint glow / decorators outside the first series' group (orphaned when that series hidden)

---

## P28. Defensive Text Normalization for Cross-Table Rolled-Up Fields
**Category**: Data Parsing
**Date**: 2026-04-19
**Source**: HeatMap visual (severity field bound from related `tasks` table)

**Context**: A PBI visual binds a categorical text field (severity label, status code, region name, animation name) that lives in a different table than the Row/Column dimensions. At the visual's grain, multiple source rows roll up into one cell and PBI aggregates the text.

**Problem**: Lookup against a known set of values (e.g. `"critical"`, `"warning"`, `"Red Alert"`) silently fails — no color/animation/preset matches — even though the data visibly contains the expected values.

**Root cause**: PBI's default text aggregation is inconsistent. Depending on the column type (calculated column vs measure), relationship direction, and summarization setting, the rolled-up value can arrive as:
- `" critical "` (leading/trailing whitespace)
- `"critical,critical,critical"` (comma-joined duplicates)
- `"critical;warning"` (semicolon-joined distinct values)
- `"Red Alert | Red Alert"` (pipe-joined)
- Empty string when nothing matches

Strict `value === "critical"` misses all of the above.

**Solution**: Normalize at parse time with an **all-identical** guard. Only collapse delimited parts when they are ALL the same value (the PBI rollup signature). Canonical implementation lives in the **/GENERIC:PBI-RolledUpText-Audit** skill.

```typescript
function normalizeRolledUpText(raw: any): string {
  const s = raw == null ? "" : String(raw).trim();
  if(!s) return "";
  const parts = s.split(/[,;|]\s*/).map(p => p.trim()).filter(p => p.length > 0);
  if(parts.length <= 1) return s;
  const allSame = parts.every(p => p === parts[0]);
  return allSame ? parts[0] : s;
}
// "Active,Active,Active" \u2192 "Active"     (rollup \u2014 collapsed)
// "Acme, Inc."           \u2192 "Acme, Inc." (real comma \u2014 preserved)
// "A;B"                  \u2192 "A;B"        (mixed values \u2014 visual displays composite)
```

**DO NOT use the aggressive version** `return (parts.find(p => p.trim().length > 0) || s).trim();` \u2014 it corrupts legitimate `"Acme, Inc." \u2192 "Acme"`. The all-identical check is safe because PBI rollups always produce N copies of the same value.

Apply at the parser layer (never at comparison sites) so the rest of the visual sees only canonical values.

**Also**: log distinct observed values at parse time so authors can diagnose mismatches quickly:
```typescript
console.log("[Visual] <field> distinct values:", [...valueSet], "raw sample:", rawSample.slice(0,5));
```

**Better long-term fix** (recommend to authors): make the field a **DAX measure**, not a calculated column. A measure evaluates once per visual cell and returns a single scalar — no aggregation ambiguity. The parser normalization stays as a safety net.

**Impact**: Unlocks related-table bindings for any visual that matches text against known sets (severity, status, category, animation, region). Without this the visual appears broken whenever the author binds cross-table, even though the data is correct.

---

## P29. Slot-Based Pattern Cross-Wiring: Format Pane and Render Must Read Same Slot Index
**Category**: Format Pane / State
**Date**: 2026-04-20
**Source**: HeatMap visual (severity slot assignment from related table)
**Tag**: [retry-lesson]

**Context**: A slot-based format pane card (\u00a73.5 pattern \u2014 fixed `s0_*`...`s19_*` properties with a persisted `indexMap` JSON mapping name \u2192 slot index) has two consumers:
1. UI reveal: which slots to show and how to label them in the format pane
2. Render path: for each observed name, look up its slot's color/anim/speed

**Problem**: Configuring a severity in the format pane has no effect on the rendered cells \u2014 UI controls appear to work, user picks a color, but cells stay at their default. Binding the same field from the primary table may "work" by coincidence; rebinding from a related table exposes the bug.

**Root cause**: The UI reveal used **positional iteration** over observed names: `names.forEach((name, i) => reveal slot[i])`. This works only when the observed names map to sequential slot indices starting at 0 \u2014 true on first binding (indexMap builds 0,1,2\u2026) but false once the indexMap has accumulated assignments across sessions. If `indexMap["Red Alert"] = 5` and current data has `names = ["Red Alert"]`, the UI reveals `slot[0]` labeled "Red Alert" while the renderer reads `slot[5]`. Writes land on the wrong slot; reads return defaults.

**First attempt (wrong)**: Assumed the normalizer (\u00a7P28) was the culprit because the bug surfaced after changing severity bindings. Spent a cycle tightening the normalizer's edge cases. Diagnostic logging revealed the normalizer was fine \u2014 preset map had the right entries, cells had the right `cell.severity` strings \u2014 but the slot values themselves were untouched defaults.

**Why it fooled early testing**: On a fresh visual, indexMap builds in insertion order matching observed order, so `i === indexMap[name]` for every name. Tests pass. The mismatch only appears after:
- Other severities configured in a prior session persisted into indexMap
- Current data's severity list is a SUBSET (or reorder) of previously-seen names
- The persisted indexMap's slot indices no longer match the current array's positional indices

The eye also lies: when you change a color picker and "some cells light up", confirmation bias says "works". The cells that lit up were a different severity than the one labeled. Only side-by-side with a distinct severity name does the mismatch show.

**Solution**: Pass the full `{ name, slotIdx }` tuple (or pass the indexMap directly) to every consumer. Never reconstruct slot index from positional iteration.

```typescript
// WRONG
configureSlots(names: string[]) {
  names.forEach((name, i) => reveal(this.slots[i]));
}

// CORRECT
configureSlots(assignments: { name: string; slotIdx: number }[]) {
  assignments.forEach(({ name, slotIdx }) => reveal(this.slots[slotIdx]));
}

// Caller derives from indexMap:
const assignments = names
  .filter(n => indexMap[n] !== undefined)
  .map(n => ({ name: n, slotIdx: indexMap[n] }))
  .sort((a, b) => a.slotIdx - b.slotIdx);
```

**Impact**: Any visual using the \u00a73.5 slot pattern is at risk. The symptom is silent \u2014 no errors, format pane looks right, cells just don't honor configured values. Update the \u00a73.5 pattern docs to spell out this constraint explicitly.

**Generalized rule**: Whenever UI and render paths share a name\u2194index mapping, **pass the mapping through**. Never let one path iterate positionally while the other looks up by name \u2014 the two paths must read from the same source of truth.

---

## P30. Preserve Scroll Position Across DOM Rebuilds in Scroll-Containing Roots
**Category**: Rendering / Scroll
**Date**: 2026-04-21
**Source**: HeatMap visual (search-driven auto-scroll)
**Tag**: [retry-lesson]

**Context**: A manager/renderer whose root element is itself the scroll container (`overflow: auto`) and that rebuilds its children on every render pass (`clear(root) \u2192 append fresh rows`). A higher layer (search, auto-focus, filter) calls the render repeatedly (e.g. on every keystroke) and then issues a `scrollBy({behavior: "smooth"})` to reframe the view.

**Problem**: Every keystroke the viewport appears to "rewind to the top" before sliding to the target. Cumulative scroll animations never feel continuous. The user reads it as "the scroll restarts from top on each char".

**Root cause**: When `clear(root)` wipes children, the scroll container is momentarily empty. Browsers **clamp `scrollTop`/`scrollLeft` to 0** when the scrollable content is smaller than the viewport. By the time the fresh children are re-appended, the scroll position has been silently reset. The subsequent `scrollBy` animates from 0 to target, which looks like a full rewind instead of a continuation from the user's current vantage point.

**Why it's subtle**: The root element is never removed from the DOM; naive intuition says scroll state should survive. It doesn't, because the clamp happens as a side effect of the intermediate "zero content" state, not as a reaction to element removal. Saving `scrollTop` AFTER `clear()` reads 0; saving in a `requestAnimationFrame` after append works but adds a visible flicker.

**Solution**: Snapshot scroll position **before** `clear()`, restore it **after** children are re-appended, inside the same synchronous render function.

```typescript
render(data, settings) {
  const prevScrollLeft = this.root.scrollLeft;
  const prevScrollTop  = this.root.scrollTop;
  clear(this.root);
  // \u2026 build and append fresh children \u2026
  this.root.scrollLeft = prevScrollLeft;
  this.root.scrollTop  = prevScrollTop;
}
```

Subsequent `scrollBy({behavior: "smooth"})` calls then compute delta from the preserved position and animate from there. Rapid keystrokes look like one continuous pan, not a sequence of rewind-and-scrolls.

**Applies to**: any PBI visual where the grid/table/list manager owns its scroll container AND rebuilds children per render \u2014 HeatMap, dashboards, scrollable lists, timeline lanes. Also applies to search/filter/auto-focus flows that issue smooth scrolls during a stream of updates.

**Anti-patterns**:
- Saving scroll position AFTER `clear()` (reads 0)
- Restoring in `setTimeout(0)` / `requestAnimationFrame` (adds a visible flash to top)
- Using `scrollIntoView` on the target cell instead of `scrollBy` delta \u2014 doesn't help here, the rebuild still zeroed the position; `scrollIntoView` ends up centering in a freshly-zeroed container (works by luck if content height > viewport but drops to 0 for short content)
- Persisting scroll position across the full `update()` cycle without accounting for data changes (stale position when rows fundamentally change)

**Related**: P22 (Never Bulk-Clear Saved State Between Render Cycles) \u2014 same class of bug, different state (SVG vs scroll). P4 (Data Hash Gate) \u2014 reduces but doesn't eliminate the need; even data-free re-renders triggered by selection/search still rebuild.

---

## P31. Force-Replay Animation-Only Settings via Live-Update Tracking
**Category**: State / Animation / Live updates
**Date**: 2026-04-25
**Source**: InteractiveMap (line draw timing in nearest-site mode)
**Tag**: [retry-lesson]

**Context**: A visual has format-pane settings whose effect is observable ONLY during a fresh animation run (stroke duration, easing curve, stagger amount, total animation length, fade-in time). The visual implements the \u00a7P4 Data Hash Gate / three-tier render pipeline correctly. User changes the setting \u2192 no visible effect \u2192 assumes it's broken.

**Core Principle**: The three-tier render pipeline (rebuild / diff / patch) optimizes for the case where most settings are observable on rendered elements (color, size, opacity) and don't need re-animation. But "animation-only" settings \u2014 those whose effect is visible ONLY while the animation is in flight \u2014 get silently swallowed by the patch path, because the elements have already finished animating and the patch updates final state, not the run.

**Trigger Signals**:
- "I changed the duration / delay / easing / stagger and nothing happens"
- "It works the first time but every subsequent change is ignored"
- "Reselecting / refreshing makes the new value take effect"
- Verified the wiring (capability \u2192 parser \u2192 animation code) is correct, but the user can't see the change

**Implementation Strategy**: at the live-update branch where the patch path is normally chosen, track previous values of the animation-only settings and force the rebuild/redraw branch when any of them changed:

```typescript
// instance fields
private _lastTimingA: number | null = null;
private _lastTimingB: number | null = null;

// in update(), at the patch-vs-rebuild branch:
const animationSettingsChanged =
  this._lastTimingA !== null && this._lastTimingB !== null && (
    this._lastTimingA !== settings.animation.timingA ||
    this._lastTimingB !== settings.animation.timingB
  );
this._lastTimingA = settings.animation.timingA;
this._lastTimingB = settings.animation.timingB;

if (entityChanged || animationSettingsChanged) {
  rebuildAndAnimate();
} else {
  patchInPlace();
}
```

**Critical guard**: comparison MUST gate on `_last* !== null` so the very first update doesn't trigger a false-positive rebuild. The first call's job is to record values, not detect changes.

**Generalization**: Any setting falls into one of two categories:
- **Observable on final state** (color, size, opacity, weight, position, label text) \u2192 patch path is correct
- **Observable only during animation** (duration, delay, easing, stagger, fade time, draw direction) \u2192 MUST track and force rebuild on change

The patch path is the right default because it's cheap and avoids re-animation flash. The track-and-force pattern is the surgical exception for animation-only settings.

**Anti-patterns**:
- Always rebuild on any settings change \u2192 loses the \u00a7P4 fast-path benefit, animations re-flash whenever the user tweaks any unrelated setting
- Compare against a default value instead of last seen \u2192 first edit fires correctly but subsequent ones don't (last seen drifts away from default)
- Use a data-hash that includes the timing value \u2192 triggers full rebuild including parsing, not just animation replay (overkill)

---

## P32. Cache Fallback for Transient State Needs an Input-Change Gate
**Category**: State / Cascade
**Date**: 2026-04-28
**Source**: Toggle Button Year/Month/Day cascade
**Tag**: [retry-lesson]

**Context**: A visual maintains a per-element cache (rendered button list, displayed N items, item ordering, \u2026) and supports a cascade where downstream items depend on upstream selection. The cache may be reused when current data shows fewer items than cached, to avoid flicker from PBI's transient row pruning (filter\u2192highlight at 3+ values, BLANK measure pruning).

**Trigger Signals**:
- "Switching upstream A\u2192B works once but B\u2192A leaves stale downstream items."
- "Going from a longer downstream set to a shorter one keeps the longer one's items visible."
- "After a sequence of clicks the visual gets 'stuck' at the largest set seen."

**Core Principle**: a cache fallback that fires whenever `current.length < cache.length` cannot distinguish **transient** shrinkage (PBI artifact, want fallback) from **intentional** shrinkage (user changed upstream, want rebuild). Both look identical to a length comparison. The disambiguator is the **input** \u2014 has the upstream that determines the valid downstream set changed?

**Implementation Strategy**:

1. Per-element state field: `lastUpstreamKey: string`.
2. Each parse: build a signature of the upstream cascade inputs, compare to last, store new.
3. Gate the cache fallback on `!upstreamChanged`.

```typescript
interface ElementState {
    cachedItems: Item[];
    lastUpstreamKey: string;
    /* \u2026 */
}

// In parse(elementIdx, upstreamConstraints):
const upstreamKey = upstreamConstraints.map(v => v ?? "").join("\u241f");
const upstreamChanged = upstreamKey !== state.lastUpstreamKey;
state.lastUpstreamKey = upstreamKey;

if (!upstreamChanged && current.length < state.cachedItems.length && state.cachedItems.length >= 2) {
    state.items = state.cachedItems;     // safe fallback (transient)
    return;
}
// upstream changed OR length grew \u2192 fresh rebuild (intentional)
state.items = buildFromCurrent(current);
state.cachedItems = state.items;
```

**Concrete failure mode** (Toggle Button, before fix):
- User selects Dec \u2192 Day toggle cache=[1..31].
- User clicks Feb. Day's distinct.n=28. `28 < 31` \u2192 fallback fires \u2192 cache stays 31 \u2192 UI shows 31 buttons.
- Bug only surfaces on cascade-driven shrinkage; pure text fields with no downstream variability never hit it.

**Trade-offs**:
- Pro: cache fallback still protects against PBI's transient pruning (the original reason it exists).
- Pro: cascade behavior is correct without sacrificing flicker prevention.
- Con: requires per-element `lastUpstreamKey` storage and signature computation per parse (cheap).

**Anti-Patterns**:
- Length-only fallback (`current.length < cache.length`) without input-change gate.
- Removing the fallback entirely \u2014 reintroduces flicker on PBI's transient pruning.
- Using `current.length === cache.length` as a "same set" signal \u2014 different upstream values may produce sets of the same length but different members.

**Generalized**: any cache that reuses a previous "more-complete" view of state needs to know whether the **input that determines what's complete** has changed. Without that, you can't tell intentional state changes from transient artifacts. Same shape applies to selection state, scroll position state, layout caches, derived computed state \u2014 anywhere a "preserve previous when current looks smaller" optimization is in play.

*Last updated: 2026-04-28*
*Sources: MultiGaugeVisual, InteractiveMap, ProjectInfo, SoloCardVisual, HeatMap, Toggle Button*


---

## P32. Cache-Fallback Refinement: Cascade-Input Gate Is Necessary But Not Sufficient
**Category**: State / Cascade
**Date**: 2026-04-29
**Source**: Toggle Button, external-visual cross-filter (map marker click)
**Tag**: [retry-lesson]

**Context**: P32's cascade-input gate (`!upstreamChanged`) was added to distinguish "upstream toggle changed → rebuild" from "PBI transient pruning → preserve cache". It works for multi-toggle cascades. But for **single-input** visuals (no cascade) AND when **external visuals** cross-filter our dataView, the gate is structurally blind — there's no "internal input" change to flag, so `!upstreamChanged` is always true and the fallback fires on every external filter, over-preserving stale items.

**Trigger Signals** (this is what the bug looks like in the wild):
- "Native slicer reduces other visuals' rows; my visual still shows everything"
- "I clicked a marker on a map; my filter visual didn't update"
- "Cross-filter from chart click is ignored by my visual"
- Diagnostic logs show: `cat[i] len=2` (PBI reduced correctly) BUT `CACHE-FALLBACK n=2 < cache=N → keep cached items` (cache overrode the reduction)

**Core Principle**: a cache-fallback that fires on the rule "current shrunk AND known internal inputs unchanged" is **structurally insufficient**. External cross-filters change the dataView WITHOUT touching any internal input the visual is aware of. A "no internal change" gate cannot distinguish "PBI transient artifact" from "external visual cross-filtered our data". The fix: restrict the fallback to the **exact transient pattern** observed in the wild (e.g., off-by-one in a known cascade), so any other shrinkage falls through to a real rebuild.

**Implementation**:

```typescript
// WRONG (catches external-filter shrinkage too):
if (!upstreamChanged && n < cachedItems.length && cachedItems.length >= 2) {
    items = cachedItems;
    return;
}

// RIGHT (narrow to the specific cascade off-by-one transient):
const hasUpstream = togIdx > 0;
if (hasUpstream && !upstreamChanged
    && n === cachedItems.length - 1   // off-by-one (e.g., Dec=31 → Feb=28? no — that's -3, not transient)
    && cachedItems.length >= 2) {
    items = cachedItems;
    return;
}
// Anything else (n=0, n diff > 1, no upstream, real shrinkage) → rebuild from `distinct`
```

**Diagnostic checklist** (when investigating "my visual ignores external cross-filter"):
1. Log `dv.categorical.categories[i].values.length` — is PBI sending a reduced dataView? If yes, the cross-filter is reaching us. If no, the issue is data-model (relationships, table mismatches) — different bug.
2. Log `dv.categorical.values[i].highlights` — is PBI using highlight mode instead? If yes, parser must honor highlights. (Filter mode reduces `.values`; highlight mode keeps `.values` full and populates `.highlights[r]`.)
3. Log every `CACHE-FALLBACK fired` decision with `n`, `cache.length`, and the gate variables. If you see "fallback fired" when you expected rebuild, the cache logic is too broad.
4. Verify `parseX` count after fallback decision — `items.length` should match what's rendered. Mismatch = cache-fallback overrode a legitimate reduction.

**Anti-Patterns**:
- "Detect transient shrinkage by absence of internal input changes" — external filters violate this assumption.
- "Always preserve cache when smaller" — over-caches, breaks any external filter propagation.
- "Detect transient by checking `dv.metadata.objects.general.filter`" — that's THIS visual's own filter, not other visuals'. Doesn't help.
- "Use a generous `n diff <= K` window" — same broadness problem; some external filters reduce by exactly the same amount as a cascade transient.

**The narrow gate**: the only reliable signal that shrinkage is transient (not a real external filter) is matching the **exact known transient pattern** for your visual's cascade. For multi-toggle cascade off-by-one (Dec→Feb during transition), `n === cache - 1`. For other transient patterns observed in the wild, document them and gate on the specific signature. If you can't identify a specific transient pattern, **don't have a cache-fallback at all** — trust PBI's dataView and rebuild every time.

**Generalized to**: any visual that displays "available options" derived from a dataView (slicers, filter chips, segmented controls, dropdown lists, legend lists). External cross-filter is a first-class input to these visuals; the cache layer must always defer to PBI's reduced dataView unless a precisely-identified transient pattern is detected.

**Related**: P32 (the original cascade-input gate) — this is the necessary refinement.

*Last updated: 2026-04-29*
*Sources: MultiGaugeVisual, InteractiveMap, ProjectInfo, SoloCardVisual, HeatMap, Toggle Button*

---

