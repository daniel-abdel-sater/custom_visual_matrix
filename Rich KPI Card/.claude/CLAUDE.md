# Solo Card Visual — Knowledge Base
> Single KPI dashboard card. API 5.11.0, vanilla TypeScript, dark/light theming.
> Created: 2026-04-13

## Architecture
- Single `renderCard()` function renders one card (future multi-card: call N times)
- Single categorical dataViewMapping with cross-join when lineChartXAxis/tableCategory bound
- CSS variables for theme tokens — no DOM rebuild on settings changes
- Data hash gate (P4) for fast path on settings-only updates
- MappedFields pattern for conditional section visibility
- CSS variable `--s` for container-aware auto-scaling (all px values use `calc(var(--s) * Npx)`)
- Gauge rendered via JS with `scale * 96px` base size (SVG attributes scaled inline)
- Dynamic labels via `resolveLabel()` — field well displayName always wins, hardcoded fallback only

## Data Roles (~31)
- 2 Grouping: lineChartXAxis, tableCategory
- 4 GroupingOrMeasure: tableIcons, subText, tableRowBgColor, tableRowTextColor
- 25 Measure: mainTitle, kpiValue, label1, label2, description, alertCount, alertText, warningCount, warningText, targetLabel, targetValue, targetGoal, targetMarker, barLabel, indicatorValue(×10), identifier, headerTitle, badge, status, lineChartTitle, lineChartYAxis(×3), tableValues(×3), alertItems(×5), warningItems(×5), tooltipData(×4)

## Format Pane Cards (14)
general, headerBar, mainTitle, kpiHero, labels, descriptionCard, indicators, statusCard, badgeCard, progressBar, alertPanel, warningPanel, lineChart, tableSettings, scaling

## Skills Applied
1. **pbi-scaling-feature**: CSS variable `--s` on root, all LESS values use `calc(var(--s) * Npx)`, gauge scaled via JS
2. **pbi-trend-panel**: MiniLineChart with bezier-ready coords, gradient fill, endpoint glow — already matches spec
3. **PBI-CV-DynamicFieldLabels**: `resolveLabel()` helper, `_currentDataView` cached at top of update(), data hash includes displayName

## Lessons

### L1. enumerateObjectInstances must return fill format for color pickers
[retry-lesson] [date: 2026-04-13]

**What was tried**: Returning `textColor: s.textColor || undefined` for fill properties. When the value is empty string (default), this evaluates to `undefined`.

**Why it failed**: PBI's old format pane API requires color properties to be returned in `{ solid: { color: "#hex" } }` format. When `undefined` is returned, PBI **hides the color picker entirely** — no color widget, no FX button, nothing.

**What worked**: Always return the fill object with a fallback default:
```typescript
function fill(c: string, fallback: string): { solid: { color: string } } {
    return { solid: { color: c || fallback } };
}
```

**Key rule**: Never return `undefined` or a plain string for a `fill` property in `enumerateObjectInstances`. Always use `{ solid: { color: value } }`.

### L2. FX buttons are automatic on fill properties — no separate FX properties needed
[date: 2026-04-13]

PBI automatically adds the FX (conditional formatting) button to any property declared with `"type": { "fill": { "solid": { "color": true } } }` in capabilities.json. Creating separate `textColorFx` / `bgColorFx` properties is wrong — they're phantom properties PBI ignores.

### L3. FX button requires instanceKind on ColorPicker (FormattingSettingsService API)
[retry-lesson] [date: 2026-04-13]

**What was tried first**: Declared ColorPicker with just `name`, `displayName`, `value`. Expected FX button to appear automatically since the property is `fill` type in capabilities.json.

**Why it failed**: The new FormattingSettingsService API requires explicit opt-in for conditional formatting via `instanceKind`. Without it, PBI renders the color picker but hides the FX lightning bolt.

**Second attempt**: Used `instanceKindType: [powerbi.VisualEnumerationInstanceKinds.ConstantOrRule]` (array).

**Why that failed**: Wrong property name. The correct property is `instanceKind` (singular), not `instanceKindType`. And it takes a single enum value, not an array.

**What finally worked**:
```typescript
import powerbi from "powerbi-visuals-api";
new formattingSettings.ColorPicker({
    name: "textColor",
    displayName: "Text Color",
    value: { value: "#f1f5f9" },
    instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule
})
```

**Key rule**: Every `ColorPicker` that should support FX needs `instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule`. `ToggleSwitch` and `ItemDropdown` do NOT support it. `NumUpDown` DOES support it — but the FX it enables is **direct measure binding** (the measure's scalar value replaces the constant), NOT gradient/rule-based color FX. See L10 for the NumUpDown FX pattern.

### L4. Format pane values must be piped to CSS variables AND included in the data hash
[retry-lesson] [date: 2026-04-13]

**What was tried**: Parsed format settings in `update()` but only set theme CSS variables in `applySettings()`. Render methods used hardcoded theme colors. Data hash gate checked only data values.

**Why it failed**: Two cascading failures:
1. `applySettings()` set `--sc-text1` (theme) but never `--sc-mainTitle-color` (format pane override). CSS elements had no way to receive user-picked colors.
2. Data hash didn't change on settings-only updates → `renderCard()` never re-ran → JS-rendered elements (gauge SVG, chart SVG, indicator inline styles) stayed stale.

**What worked**: 
- `applySettings()` pipes ALL format pane ColorPicker values to dedicated CSS variables (`--sc-mainTitle-color`, `--sc-desc-fs`, etc.) using a helper that sets if non-empty, removes if empty (so theme default wins).
- LESS uses `color: var(--sc-mainTitle-color, var(--sc-text1, #f1f5f9))` — format pane > theme > hardcoded.
- JS-rendered elements (gauge, chart, indicators) read `clrVal(fmtSettings.x.textColor)` and fall back to theme.
- Data hash includes key settings values so JS-rendered elements rebuild on format changes.

**Architecture rule**: CSS-styled elements get format pane values via CSS variables (zero DOM rebuild). JS-rendered SVG elements read format pane values in render methods AND must be included in the data hash to trigger rebuild.

### L5. Per-series legend toggle needs per-series clipPath
[date: 2026-04-14]

**Problem**: Clicking legend to hide one series triggered a full chart erase + redraw of all remaining series, instead of the intuitive "only the toggled line animates."

**Root cause**: The chart wrapped all series in a single `<g>` with one global clip-path for the draw animation. Legend click → `renderCard()` → `saveChartSvg` captured the whole SVG → restoreOrRenderChart routed through the normal erase/redraw branch (because the saved structure no longer matched the now-visible series set).

**Solution**: Each series rendered inside its own `<clipPath id="sc-s-clip-<idx>">` + `<g data-series="<name>" clip-path="…">`. Added `_pendingLegendToggle: { name, action }` state — legend click sets it, then the chart renderer short-circuits:
- **Hide**: re-attach saved SVG, animate target series' clip rect width → 0, remove group.
- **Show**: render fresh with `skipAnimation=true`, set new series' clip width to 0, animate 0 → plotW.

`hiddenMeasures` is NOT in the data hash — keeps the normal branch stable across toggles.

**Key rule**: any multi-series chart with legend toggling needs per-series clip-paths from the start. A single global clip can only animate the whole chart.

Skill updated: `/pbi-trend-panel` section G.1 documents the full pattern.

## Lesson Index
| ID | Topic | File | Relevant when… |
|----|-------|------|----------------|
| L6 | [retry] Chart height: use flex-basis not height prop | claude-patterns/chart-flex-height-not-height-prop.md | Setting a fixed px height on a flex item via JS |
| L7 | [retry] SVG preserveAspectRatio stale viewBox = centering/zoom | claude-patterns/svg-preserve-aspect-ratio-stale-viewbox.md | Chart SVG save/restore pattern; chart appears narrow/centered or zoomed |
| L8 | Chart fill-height: definite height chain through flex | claude-patterns/chart-fill-height-flex-chain.md | Chart should fill remaining vertical space after below-siblings |
| L9 | [retry] CompositeCard objectName = card name not group name | claude-patterns/compositecard-fx-objectname.md | readRowColor / cat.objects lookup on any CompositeCard property |
| L10 | [retry] NumUpDown FX: scalar binding + per-row 4-piece protocol | claude-patterns/numupdown-fx-measure-binding.md | Adding FX lightning-bolt to any numeric input; per-row evaluation; stale render after FX change |
| L11 | KPI percent ring: auto mode + layout flip | claude-patterns/percent-ring-auto-mode.md | Auto-detecting a % measure; drawing a donut; adding a sibling element beside the hero text |
| L12 | Bar height: find every coupled value first | claude-patterns/bar-height-coupled-geometry.md | Exposing any hardcoded dimension (height, size, radius) as a format-pane setting |
| L13 | Vertical alignment: `safe` keyword = no-overlap fallback | claude-patterns/vertical-align-safe-fallback.md | Adding Top/Middle/Bottom alignment to a flex column that can be shorter than its content |

## Future: Multi-Card Conversion
- Add `cardCategory` Grouping role to `categories.select`
- `parseData()` returns `SoloCardData[]` grouped by category
- `renderCard()` called N times in a scroll container
- Per-card selectionId from category value
- Effort: ~2-4 hours
