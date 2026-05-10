# Beeswarm Chart — Project Knowledge

## Quick Reference
- **Stack**: TypeScript + pbiviz, powerbi-visuals-api 5.11.0, matrix dataView mapping, LESS for styling.
- **Build**: `npx pbiviz package`. The `pwsh` cert error is harmless (parent §1.1) — package still produced. Output: `dist/Beeswarm Chart.pbiviz`.
- **Authoritative parent**: `../CLAUDE.md` (PBI knowledge base + 32 patterns). Read it first for any architectural decision; this file holds Beeswarm-Chart–specific lessons only.
- **Critical constraints** (cause wrong approaches if missed):
  - Matrix dataView, ALL categorical fields are `Grouping` kind — no aggregation, no "First X" prefix.
  - **X value is Grouping at `rows.select[3]`** (not a Measure). Accepts number / date / text natively. Walker is level-index-aware (L5).
  - Legend ↔ FX mutual exclusion on bubble color: `slice.visible = !mappedFields.legend` on the FX picker; AND parser must null `b.color` when legend is bound (L2).
  - Three-tier render pipeline (rebuild / diff / patch). Every `update()` ends in one tier — never exit without rendering (parent §10).
  - **Format-string fidelity at every display site**: lane labels, axis ticks, tooltips, aria-labels all go through `fmtVal(rawValue, columnFormat)` (L10).
  - **Freemium gate**: 3 Y-categories / 20 plotted values / 2 legend groups. Lock fires if ANY exceeded. Dev bypass: flip `DEV_BYPASS` in `src/license.ts`.
  - Dark mode is the default. Format-pane color defaults auto-flip when value still equals the light default (L7).

## Lesson Index
| ID  | Topic | Relevant when... |
|-----|-------|------------------|
| L1  | Three-tier render pipeline | Adding rendering features or diagnosing "have to switch pages for changes to take effect" |
| L2  | FX rule on default-color slice keeps evaluating when legend bound | Touching bubble color logic / legend-vs-FX precedence |
| L3  | Legend role `kind: Measure` (SUPERSEDED 2026-05-05) | Historical only — matrix migration replaced this approach |
| L4  | Migrated to matrix dataView mapping | Designing any new categorical visual with ≥ 2 dimensions |
| L5  | Level-index-aware matrix walker | Touching dataParser when any rows-level Grouping field is optional |
| L6  | Per-instance state for multi-visual safety | Adding state to a manager class that may live in multiple visuals on the same page |
| L7  | Dark-mode flip helper for inline-style CSS vars | Adding new format-pane color settings |
| L8  | Three-threshold freemium gate pattern | Changing free-tier limits or touching the gate logic |
| L9  | X axis any-type Grouping (no aggregation menu) | Adding any axis/field that should accept multiple data types without aggregation |
| L10 | Format-string fidelity at every display site | Adding a new display site that shows a bound-column value |
| L11 | Wholesale removal of diagnostic overlay | Adding in-visual debug UI; planning AppSource submission |
| L12 | Brand mark with pointer-events none + landing-page toggle | Adding any chrome / overlay that should never block bubble clicks |

---

## Lessons

### L1 — Three-tier render pipeline
[date: 2026-05-01]
**Context**: Every `update()` picks one of `rebuild()` / `diffUpdate()` / `patchSettings()`. Closes the "I have to switch pages for changes to take effect" class of bugs.
**Problem**: Naive single-render path either rebuilds the DOM on every settings tweak (loses scroll/animation state, costly) OR fails to reflect changes when the cached path is stale.
**Root Cause**: Format-pane edits and data changes both arrive as `update(VisualUpdateType.Data)`; there's no built-in signal to distinguish them.
**Solution**: `RenderManager` exposes `rebuild` + `diffUpdate` + `patchSettings` + `patchTransforms(panX, panY)`. `structuralHash()` is a deterministic key over (bubble id set + layout-affecting settings + content dimensions). `Visual.render()` dispatches: `forceRebuild || structureChanged || !everRendered` → rebuild; else → patch (with rebuild fallback if patch returns false). Bubble node cache `Map<bubbleId, SVGCircleElement>` populated during rebuild, mutated in place during patch. Heartbeat (DOM presence) calls `render(true)` to force rebuild — patch would no-op against detached nodes. Pan-only fast path uses `patchTransforms` (CSS transform on three SVGs, zero DOM work).
**Impact**: Settings edits apply live, no flicker, no lost state. Tier 2 (diff) currently delegates to rebuild because beeswarm relaxation positions of every bubble depend on the full set; future quadtree layout would unlock true add/remove diff.

### L2 — FX rule on default-color slice keeps evaluating when legend is bound
[retry-lesson] [date: 2026-05-01]
**Context**: Bubbles card has `defaultColor` with `instanceKind: ConstantOrRule` + capability `rule` block (parent §11.0d). When Legend role is bound, `getFormattingModel()` removes `defaultColor` from the slices array so the picker is hidden in UI; bubble color is now expected to come from per-legend slot pickers.
**Problem**: User binds Legend, sets per-legend slot colors. Bubbles all render with the SAME color (whatever was last set on the FX rule before legend was bound). Per-legend slot colors are ignored.
**Root Cause**: Hiding the slice in `getFormattingModel()` only removes the UI control. The capability still has the `rule` block, the persisted `$instances` rule still exists, PBI's FX engine continues to evaluate the rule on every render and writes the resolved color into `leafNode.objects.bubbles.defaultColor.solid.color`. The dataParser was reading this regardless of legend binding, and `colorFor()` checked `b.color` (FX-resolved) BEFORE the legend slot color in its priority chain.
**Solution**: In dataParser, gate the per-row FX color read on `!legendRoleBound`:
```typescript
const fxColor: string | null = legendRoleBound
    ? null   // ignore stale FX rule when legend owns the color
    : ((leafNode as any).objects?.bubbles?.defaultColor?.solid?.color ?? null);
```
**Impact**: Whenever a visual has BOTH (a) an FX-enabled default color picker AND (b) a separate categorical color source (legend, status field, group), the parser must explicitly null out the FX-resolved color when the categorical source is bound. UI-hiding the picker is necessary but NOT sufficient — the FX engine ignores UI visibility.

### L3 — Legend role `kind: Measure` in `for.in + group.by` mappings (SUPERSEDED)
[retry-lesson] [date: 2026-05-01] [scope: HISTORICAL — superseded 2026-05-05 by L4]
**Context**: Original Beeswarm Chart used `categorical for.in: yCategory + group.by: plottedValue`. Legend was `kind: GroupingOrMeasure` initially.
**Problem**: User binds `Status` to Legend. PBI shows the binding but `dv.categorical.values` only contains the xValue measure replicated across plottedValue groups. `grp.values` has length 1 (just xValue). Per-row legend is `null` everywhere; bubbles all use default color.
**Root Cause**: PBI does NOT replicate `Grouping`-kind columns into the per-cell value block of `for.in + group.by`. Only `Measure`-kind data roles get evaluated at (yCat × plotted) cell granularity. `kind: GroupingOrMeasure` defaults to Grouping semantics for text columns.
**Solution**: Declare `legend` as `kind: "Measure"`. PBI auto-aggregates the bound text column ("First" by default) and replicates it across every group's `grp.values`. Parser reads via `grp.values[legendColIdx].values[i]`.
**Impact**: Worked, but field-well shows "First Status" prefix; star/snowflake schemas still fragile. **Replaced 2026-05-05 by matrix migration (L4)** — new visuals should default to matrix per parent §2.0 and never need this workaround.

### L4 — Migrated to matrix dataView mapping
[retry-lesson] [date: 2026-05-05]
**Context**: After shipping with `categorical for.in + group.by` and Mode 0 legend (Measure-kind text column), users hit star-schema fragility ("legend doesn't split when Status is in a dim table") and the cosmetic "First Status" prefix.
**Problem**: Categorical mapping required workarounds (Mode 0 measure-kind for legend, FX coercion etc.) that didn't generalize cleanly across schemas.
**Root Cause**: Categorical `for.in + group.by` enforces `Measure`-kind on inner-grain fields; `Grouping`-kind doesn't propagate to cell-level values. Matrix dataView treats all rows-level fields as `Grouping` natively with no aggregation.
**Solution**: Switched `dataViewMappings` to matrix with row hierarchy `[yCategory, plottedValue, legend]` (and later `xValue` at depth 3 — see L9), all `Grouping` kind. Values block: `[size, xMin, xMax, referenceLine, tooltips]`. Parser walks `dv.matrix.rows.root.children` tree; per-bubble identity via `host.createSelectionIdBuilder().withMatrixNode(node, rowsLevels)` chained root → leaf; per-lane identity is single-level `withMatrixNode(yCatNode, levels)`.
**Impact**: Star/snowflake schemas work natively. "First Status" prefix gone. Drillthrough scopes preserved (yCategory-only via single-level node, full leaf via deep chain). FX color rule still works (per-leaf `objects` field). External cross-filter preserved via `leaf.values[idx].highlight`. Three-tier render pipeline, layout, scaling, format-pane settings — zero changes (parsed-data shape preserved). **Takeaway: when designing any new PBI visual with ≥ 2 categorical dimensions, start with matrix.**

### L5 — Level-index-aware matrix walker
[retry-lesson] [date: 2026-05-09]
**Context**: After L4 migration, the tree walker hardcoded the descent `yCat (lvl 0) → plotted (lvl 1) → [legend (lvl 2)] → xValue (lvl 3)`.
**Problem**: With Legend bound (e.g. `status`), the Legend Colors format-pane card opened but was empty — no per-status color pickers revealed. Manifested when Y category was left unbound.
**Root Cause**: When yCategory is unbound, PBI emits `matrix.rows.levels = [plotted, legend, xValue]` (no yCategory level). `matrix.rows.root.children` are then plottedValue nodes, but the hardcoded walker treated them as yCategory nodes, descended one level too shallow, and never reached the legend nodes — so processLeaf was called zero times, `legendBubbleIds` stayed empty, `parsed.legendGroups` empty, `LegendColorsManager.configure` revealed zero slots.
**Solution**: Replaced the hardcoded nested-for walker with a recursive `walk(node, levelIdx, state)` that uses the role-detected level indices (`yCategoryLevelIdx`, `plottedLevelIdx`, `legendLevelIdx`, `xValueLevelIdx`) to classify each node. Captures the node's value into the appropriate role slot of state; processes leaf when `levelIdx === deepestBoundLevel` or no children. Synthesizes `"(all)"` fallbacks for unbound Grouping roles so per-lane bookkeeping still works.
**Impact**: Walker is correct for ANY combination of bound/unbound Grouping fields (yCat unbound, legend unbound, xValue unbound, or any subset). Generalizes: any matrix-mapped visual with optional Grouping fields must descend by detected level index, never by hardcoded depth.

### L6 — Per-instance state for multi-visual safety
[date: 2026-05-09]
**Context**: `LegendColorsManager` originally held `_state.indexMap` and `_state.loaded` as module-level constants, shared across all instances of the visual.
**Problem**: Module-level state corrupts indexMap when multiple Beeswarm Chart visuals exist on the same report page — slot assignments leak between instances.
**Root Cause**: PBI loads the visual's JS bundle once per page, so module-level state is process-global; instance state must live on `this`, not on module top-level.
**Solution**: Refactored `LegendColorsManager` to hold `private _indexMap: Record<string, number>` and `private _loaded: boolean` as instance fields. `configure()` became an instance method (was static).
**Impact**: Generalizes — any manager class that holds persistent state across `update()` calls must use instance fields, never module constants. Applies to indexMap, color caches, animation timers, render flags.

### L7 — Dark-mode flip helper for inline-style CSS vars
[date: 2026-05-09]
**Context**: Format-pane color defaults are applied via `r.style.setProperty("--lane-label-color", value)` (inline style — wins over `.dark` CSS class overrides).
**Problem**: When dark mode toggled on, text rendered black because the format-pane defaults (e.g., `--lane-label-color: #1f2937`) shadowed the `&.dark` block's overrides. User had to manually change every color picker to switch themes.
**Root Cause**: Inline `style.setProperty` has higher CSS specificity than class-based selectors. Setting an inline value defeats any `.dark { --lane-label-color: ... }` rule.
**Solution**: `flip(current, lightDefault, darkValue, isDark)` helper inside `applyCssVariables`. When dark mode is on AND the value still equals the light default → swap to a dark equivalent. If the user picked a custom color, both modes keep that custom color verbatim.
```typescript
const flip = (current: string, lightDefault: string, darkValue: string): string =>
    isDark && current === lightDefault ? darkValue : current;
```
**Impact**: Auto-flip applies to lane label, axis title, axis line, reference line. Class-bound vars (`--ink-dim`, `--tick`, `--ink`) flip via the existing `&.dark` block — no change needed. Generalized rule: when a CSS variable is set inline AND has a class-based dark override, prefer the flip helper over the class override.

### L8 — Three-threshold freemium gate pattern
[date: 2026-05-09]
**Context**: User wanted independent caps on Y categories, plotted values, and legend groups for the free tier.
**Problem**: Single threshold pattern (per generic-pbi-freemium-gate skill default) wasn't expressive enough — user wanted "free if ALL three are within limits".
**Root Cause**: The skill template assumes one threshold metric. Multi-cap freemium needs the gate logic to evaluate every cap and lock if ANY exceeded.
**Solution**: `license.ts` exports three constants: `FREE_TIER_Y_CATEGORIES = 3`, `FREE_TIER_PLOTTED_VALUES = 20`, `FREE_TIER_LEGEND_VALUES = 2`. `applyLicenseGate(dv)` reads all three counts off `this.parsed`, computes `overY || overP || overL`. Lock overlay body shows a 3-row checklist with ✓/✗ marks per cap so the user immediately sees which limit they hit. License key field removed; `DEV_BYPASS` boolean in `license.ts` is the only unlock path until Phase B (`host.licenseManager`).
**Impact**: Generalizes to any visual with multiple natural metrics. Document each cap in the lock overlay body so users can see which one tripped. Always show counts (not just ✗) so the user can plan how to fit within free tier.

### L9 — X axis any-type via Grouping at rows.select[3]
[date: 2026-05-09]
**Context**: Original X value was `kind: Measure` in `values.select`, forcing aggregation menu and "Sum of TaskID" / "First Unit" prefix. Text and date columns got force-aggregated.
**Problem**: User wanted X axis to accept number / date / text without aggregation, no "Don't summarize" workarounds.
**Root Cause**: `values.select` requires Measure semantics. Grouping-kind in values gets coerced or rejected per parent §11.0c.
**Solution**: Move xValue from `values.select` to `rows.select[3]` (after yCategory, plottedValue, legend), kind = `Grouping`. Walker descends one extra level — leaves at depth 3 (no legend) or 4 (with legend). `bubbleId` includes `xKey` so bubbles stay unique when one plottedValue has multiple X values. Parser detects type via `detectXType(sample)` (number / date / string) and maps to numeric layout position via `xPositionFor`: identity for numbers, `Date.getTime()` for dates, ordinal index for strings (built in matrix-walk order — respects column "Sort by"). `BubblePoint.x` always finite number (the layout position); raw value preserved as `xRaw: PrimitiveValue` for tooltip / hash.
**Impact**: X value field-well shows column name with no "Sum of" / "First" prefix. RenderManager branches tick generation on `parsed.xType` (niceStep for number, niceDateStep for date, one tick per unique value for string). Reference line + xMin/xMax silently ignored when X is text. Generalizes to any axis that should accept polymorphic types without aggregation.

### L10 — Format-string fidelity at every display site
[date: 2026-05-09]
**Context**: Phase 2 of AppSource readiness required column format strings (currency, percent, date, decimal precision) to flow into every value rendered in the visual.
**Problem**: Tooltips and tick labels showed raw `String(value)` — currency columns rendered as `1234.5` instead of `$1,234.50`, dates as ISO strings instead of `MMM yyyy`.
**Root Cause**: Capturing the format string at parse time isn't enough — every display site must call `valueFormatter.create({ format }).format(value)`. Missing one display site silently breaks the contract for that column.
**Solution**: `src/format.ts` exports `fmtVal(v: PrimitiveValue, format?: string): string`. Parser captures format strings for ALL bound roles (yCategory, plottedValue, legend, xValue, size, xMin, xMax, referenceLine, tooltipExtra) into `parsed.formats`. Every display site uses `fmtVal(rawValue, formats.<role>)`:
- X-axis tick labels (RenderManager.renderTickLabel)
- Lane labels (rows + columns mode, with `formats.yCategory`)
- Legend item names + aria-labels (LegendManager)
- Bubble tooltip rows (yCategory, plottedValue, legend, xValue, size, plus tooltipExtra each formatted with its own column format)
- Bubble screen-reader aria-label (RenderManager.bubbleAriaLabel)
**Impact**: `computeDataHash` MUST include `JSON.stringify(parsed.formats ?? {})` so format-pane "Data format" edits trigger live re-render — the silent live-update bug per parent §P2. Generalized rule: when adding any new display site, ask "does this show a bound column value?" — if yes, route through `fmtVal` with the captured format string.

### L11 — Wholesale removal of diagnostic overlay (DEBUG flag insufficient)
[date: 2026-05-09]
**Context**: AppSource cert requires a silent visual in production. Initial approach: gate the in-visual diagnostic overlay behind `DEBUG = false` so it wouldn't render in release builds.
**Problem**: User reported the green "DIAGNOSTICS" overlay still appearing in their installed visual — even though `DEBUG = false`.
**Root Cause**: Their installed `.pbiviz` predated the DEBUG gate. Every time they reinstall a new build, they have to manually replace the cached version. A flag-gated overlay can survive in users' installations from a previous build.
**Solution**: Removed the diagnostic overlay infrastructure WHOLESALE: deleted DOM creation, instance fields (`debugOverlay`, `debugBody`, `debugVisible`), the `dblclick` listener, the `updateDebugOverlay` method + call site, the `getDebugLines` ring buffer + export, and the `.debug-*` LESS rules. Kept `dbg()` as a console-only no-op when `DEBUG=false` (used at parse-time call sites — harmless).
**Impact**: Generalizes: any in-visual debug UI for a visual heading to AppSource should be removed at submission, not gated. Reasoning: stale `.pbiviz` files in users' PBI Desktop installations can preserve the old gated behavior even after a release.

### L12 — Brand mark with pointer-events none + landing-page hidden toggle
[date: 2026-05-09]
**Context**: Wanted a small "Beeswarm Chart" label pinned top-right of the visual area, visible only when data is bound.
**Problem**: A naive overlay element risks blocking bubble clicks (z-index above content) or showing during the no-data landing-page state.
**Root Cause**: Default-positioned divs with text intercept pointer events; without explicit visibility tied to `hasData`, the mark would render over the landing page.
**Solution**: `.brand-mark` with `position: absolute; top: 6px; right: 10px; z-index: 5; pointer-events: none;`. Class `.hidden` toggled by `renderLandingPage()` (adds) and `hideLandingPage()` (removes). Color via `var(--ink-muted)` at 0.55 opacity (visible but unobtrusive), `aria-hidden="true"` for screen readers, scales with `--s` like other chrome. High-contrast / forced-colors block switches to `GrayText` at full opacity.
**Impact**: Generalizes to any chrome / overlay / decoration that should never block content interactions. Always: `pointer-events: none` on decorative overlays. Always: tie visibility to `hasData` via the same hooks that show/hide the landing page. Always: provide a high-contrast variant.
