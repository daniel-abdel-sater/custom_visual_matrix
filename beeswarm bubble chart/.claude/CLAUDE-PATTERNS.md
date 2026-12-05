# Bubble Chart — Patterns & Lessons

## Design rules

### Legend ↔ FX mutual exclusion on bubble color
- **Legend role mapped** → bubble color driven by series grouping → **FX disabled** on bubble color picker
- **Legend role unmapped** → bubble color picker exposes FX (rule-based per-bubble color via §11.0d four-piece protocol)
- Implementation: `slice.visible = !mappedFields.legend` on the FX color picker in `getFormattingModel()`

---

## L1 — Three-Tier Render Pipeline
[date: 2026-05-01]

**Pattern**: every `update()` picks one of `rebuild()` / `diffUpdate()` / `patchSettings()`. Every conditional render gate has an `else` branch calling the in-place patch. Settings and data re-parsed on every update. Closes the "I have to switch pages for changes to take effect" class of bugs.

**Implementation**:
- `RenderManager` exposes the trio plus `patchTransforms(panX, panY)` for pan-only updates
- `RenderManager.structuralHash()` returns a deterministic key over (bubble id set + layout-affecting settings + content dimensions). Visual.ts compares to last-rendered hash to choose tier
- `LegendManager` exposes `rebuild` + `patchSettings`. `structuralKey()` keys on group set + display name
- `Visual.render()` dispatches: `forceRebuild || structureChanged || !everRendered` → rebuild; else → patch (with rebuild fallback if patch returns false)
- Bubble node cache: `Map<bubbleId, SVGCircleElement>` populated during rebuild, walked + mutated in place during patch
- Heartbeat (DOM presence) calls `render(true)` to force rebuild — patch would no-op against detached nodes
- Pan-only fast path uses `patchTransforms` (CSS transform on three SVGs, zero DOM work). Zoom triggers `render()` so the structural hash picks rebuild (content width changes)

**Diff tier (Tier 2)**: currently delegates to `rebuild()` because beeswarm layout positions of every bubble depend on the full set — adding/removing one bubble would shift siblings. Future optimization: switch to quadtree layout, then implement true add/remove diff that preserves un-affected siblings.

## L2 — FX rule on default-color slice keeps evaluating even when legend is bound
[retry-lesson] [date: 2026-05-01]

**Context**: Bubbles card has `defaultColor` with `instanceKind: ConstantOrRule` + capability `rule` block (per §11.0d). When Legend role is bound, `getFormattingModel()` removes `defaultColor` from the slices array so the picker is hidden in UI. Bubble color is now expected to come from the per-legend slot pickers.

**Problem**: User binds Legend, sets per-legend slot colors. Bubbles all render with the SAME color (whatever was last set on the FX rule before legend was bound). Per-legend slot colors are ignored.

**Root cause**: Hiding the slice in `getFormattingModel()` only removes the UI control. The capability still has the `rule` block, the persisted `$instances` rule still exists, and PBI's FX engine continues to evaluate the rule on every render and write the resolved color into `dv.categorical.categories[0].objects[i].bubbles.defaultColor.solid.color`. The dataParser was reading this regardless of legend binding, and `colorFor()` checked `b.color` (FX-resolved) BEFORE the legend slot color in its priority chain.

**Solution**: In dataParser, gate the per-row FX color read on `!legendRoleBound`:
```typescript
const fxColor: string | null = legendRoleBound
    ? null   // ignore stale FX rule when legend owns the color
    : ((cat.objects?.[i] as any)?.bubbles?.defaultColor?.solid?.color ?? null);
```

Now `b.color` is always null when legend is bound, so `colorFor()` falls through to the legend slot color. The stale FX rule remains persisted (no harm) and resumes effect when legend is unbound.

**Generalized rule**: Whenever a visual has BOTH (a) an FX-enabled default color picker AND (b) a separate categorical color source (legend, status field, group), the parser must explicitly null out the FX-resolved color when the categorical source is bound. UI-hiding the picker is necessary but NOT sufficient — the FX engine ignores UI visibility.

## L3 — Legend role must be `kind: Measure` in `for.in + group.by` mappings
[retry-lesson] [date: 2026-05-01]

**Context**: Bubble Chart uses `categorical` mapping with `for.in: yCategory + group.by: plottedValue`. The `legend` data role is declared so authors can bind a categorical color column (e.g., `Status`) and color bubbles by group.

**Problem**: User binds `Status` to Legend role. PBI shows the binding (`metadata.columns[N]: roles={"legend":true}`) but `dv.categorical.values` only contains the xValue measure replicated across the 50 IWP groups. `grp.values` has length 1 (just xValue). Per-row legend is `null` everywhere; legend panel renders empty; bubbles all use the default color.

**Root cause**: PBI does NOT replicate `Grouping`-kind columns into the per-cell value block of a `for.in + group.by` mapping. Only `Measure`-kind data roles get evaluated at (yCat × plotted) cell granularity. `kind: "GroupingOrMeasure"` is also rejected because PBI defaults to Grouping semantics for categorical text columns. This is exactly the failure mode described in parent §11.0 retry-lesson — the `withSeries`/inner-grain identity problem in disguise.

**Solution**: Declare `legend` as `kind: "Measure"` in capabilities.json. PBI auto-aggregates the bound text column (default "First" for text) and replicates it across every group's `grp.values`. The parser then reads it via `grp.values[legendColIdx].values[i]`.

**Caveats**:
- The field-well slot looks like a measure slot (Σ icon). Add a clear description telling authors to bind a category column.
- If PBI defaults to "Count" instead of "First", the value comes back as a number — parser should detect this and either fall back gracefully or tell the user to change aggregation.
- For drillthrough on legend value, the identity must still come through `withSeries(values, grp)` where `grp` is the plottedValue group — legend itself is no longer a series grouper, so legend-only drillthrough is implemented as a union of all bubbles matching that legend value.

**Impact**: This is the canonical resolution for any categorical color/grouping field in a `for.in + group.by` mapping. Apply Mode 0 (Measure data role) per parent §11.0 — never `Grouping` or `GroupingOrMeasure` inside `values.group.select`.

**SUPERSEDED 2026-05-05**: this whole class of workaround is gone — visual was migrated to **matrix dataView mapping** where all categorical fields are `Grouping` kind natively, no aggregation, no "First" prefix, schema-agnostic. Keep this lesson for historical reference; new visuals should default to matrix per parent §2.0.

## L4 — Migrated to matrix dataView mapping
[retry-lesson] [date: 2026-05-05]

**Context**: After shipping with `categorical for.in: yCategory + group.by: plottedValue` and Mode 0 legend (Measure-kind text column), users hit star-schema fragility ("legend doesn't split when Status is in a dim table") and the cosmetic "First Status" prefix in the field-well chrome. Documented in parent §2.0.

**Solution**: Switched dataViewMappings to matrix with row hierarchy `[yCategory, plottedValue, legend]`, all `Grouping` kind. Values block: `[xValue, size, xMin, xMax, referenceLine, tooltips]`. Parser walks `dv.matrix.rows.root.children` tree; per-bubble identity built via `host.createSelectionIdBuilder().withMatrixNode(node, rowsLevels)` chained root → leaf; per-lane identity is single-level `withMatrixNode(yCatNode, levels)`.

**Outcome (verified 2026-05-05)**:
- Star/snowflake schemas now work natively — no DAX measure workaround needed
- "First Status" cosmetic prefix gone — Grouping fields carry their raw column name
- "Don't summarize" available everywhere it should be
- All drillthrough scopes preserved (yCategory-only via single-level node, full leaf via 3-deep chain)
- FX color rule (per-bubble color when legend unbound) still works — PBI emits per-leaf `objects` field on matrix nodes, same code path with one read-site swap (`cat.objects[i]` → `leafNode.objects`)
- External cross-filter (highlights from sibling visuals) preserved via `leaf.values[idx].highlight`
- Three-tier render pipeline, layout orientation, scaling, all format pane settings — zero changes (parsed-data shape preserved across the refactor)

**Beeswarm Chart takeaway**: when designing a new PBI visual with ≥ 2 categorical dimensions, start with matrix. Don't repeat the categorical → migration loop.

**Code locations**:
- `capabilities.json` — `dataViewMappings[0].matrix`
- `src/dataParser.ts` — tree walk, identity construction
- `src/visual.ts` — drillthrough handlers untouched (BubblePoint shape preserved)

---

## L5 — License key unlock (1.2.0.0)
[date: 2026-12-05] [retry-lesson: no] [PBI]

**Context**: The Beeswarm POC (6 lanes, 150 bubbles, 4 legend groups) is past all three free-tier caps, and `verifyLicenseOffline()` had no key path, only `DEV_BYPASS`.

**Solution**: Parent §P43 recipe. Prefix `BS`, regex `/^BS(-[A-Z2-9]{4}){4}$/`, hashes in `KEY_HASHES` in `src/license.ts`. `applyLicenseGate(dv)` reads `dv.metadata.objects.license.licenseKey` and runs after every render path, so typing a key unlocks live. `DEV_BYPASS` is still checked first and must stay `false`.

**Impact**: One issued key (POC demo, 2026-12). Free-tier caps unchanged for users without a key.

---

## L6 — Theme mode + X axis tick spacing (1.3.0.0)
[date: 2026-12-05] [retry-lesson: no] [PBI]

**Theme**: `general.themeMode` = dark | light | transparent replaces the `darkMode` slice. `darkMode` stays declared in capabilities so old reports still load: `resolveThemeMode(dv)` reads metadata directly; saved `themeMode` wins, else `darkMode === false` → light, else dark. The resolved value is written back into the dropdown so the pane shows it. Transparent = `.dark.transparent` on the root: `--bg`, `--panel` and `--lane-alt` become transparent, borders and text keep the dark palette, the lock overlay keeps its own colors.

**Ticks**: see parent §P44. Check: `node test/ticks.check.js`.
