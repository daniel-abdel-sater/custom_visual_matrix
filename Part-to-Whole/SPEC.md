# Build spec — DanBI Part-to-Whole (Power BI custom visual)

> **For Claude Code.** Build a production Power BI custom visual from this spec. Read it fully before scaffolding. Where this spec and the reference prototype disagree, this spec wins. When an SDK API differs from what is written here (names change between `powerbi-visuals-utils-*` versions), use the installed package's actual API and keep the behaviour described here.

## 0. Summary

One visual, two shapes:

- **Donut**: a ring split by the Legend field.
- **Stacked bar**: one horizontal bar split by the Legend field. There is no category axis.

Both shapes share everything else:

- the same data fields
- the same **legend, which doubles as a table** of every item
- the same centre/top **indicator** (total or selection, with change vs comparison)
- the same format pane
- full Power BI interactivity: tooltips, selection, cross-filtering, cross-highlighting, context menu with drillthrough / include / exclude, bookmarks, keyboard focus

Reference prototypes (interactive; press Play), to show look and behaviour:

- Donut: https://claude.ai/code/artifact/0738d7ba-090a-4f02-b0f3-f9330f33b3c6#artboard-Visual-Donut
- Stacked bar: https://claude.ai/code/artifact/0738d7ba-090a-4f02-b0f3-f9330f33b3c6#artboard-Visual-StackedBar

The prototypes draw a title and subtitle inside the card. In Power BI those come from the **native** visual title and subtitle (Format → General). Do **not** draw your own.

---

## 1. Project setup

```bash
npm i -g powerbi-visuals-tools
pbiviz new DanBIPartToWhole          # default template
cd DanBIPartToWhole
npm i d3-selection d3-shape d3-transition \
      powerbi-visuals-utils-formattingmodel \
      powerbi-visuals-utils-formattingutils \
      powerbi-visuals-utils-tooltiputils \
      powerbi-visuals-utils-colorutils
npm i -D @types/d3-selection @types/d3-shape @types/d3-transition
pbiviz start                          # developer visual in Power BI Service
pbiviz package                        # produces dist/*.pbiviz
```

`pbiviz.json`:
- `displayName`: `DanBI Part-to-Whole`
- `guid`: generated
- `description`: `Donut or stacked bar with a legend that doubles as a table.`
- `supportUrl` / `author`: DanBI Studio

**File layout** (create exactly this):

```
src/
  visual.ts              // IVisual: update(), getFormattingModel(), destroy()
  settings.ts            // formatting model (cards + slices)
  model.ts               // dataView → ViewModel (pure, unit-testable)
  layout.ts              // viewport → regions (chart, legend, indicator)
  render/donut.ts        // ring drawing
  render/bar.ts          // stacked bar drawing
  render/legendTable.ts  // legend-as-table drawing
  render/indicator.ts    // centre/top KPI
  interactivity.ts       // selection, highlight, context menu, keyboard, tooltips
  format.ts              // value formatter helpers
style/visual.less
capabilities.json
assets/icon.png          // 20×20 icon
```

Hard rules (required for certification and security):
- No network calls.
- No `innerHTML` / `insertAdjacentHTML` with data. Build DOM with d3 or `document.createElement` and set text via `.text()` / `textContent`.
- No `eval`.
- Wrap rendering in `host.eventService.renderingStarted(options)` and `renderingFinished(options)`. Call `renderingFailed` on errors.

---

## 2. Data roles — `capabilities.json`

| Role (name) | Kind | Max | Required | Purpose |
|---|---|---|---|---|
| `legend` | Grouping | 1 | No | Splits the ring or bar into items. When empty there is one item, the whole value. |
| `values` | Measure | 1 | **Yes** | Size of each item. |
| `comparison` | Measure | 1 | No | Prior-year or other comparison. Drives the change tag and the tooltip "vs" line. |
| `target` | Measure | 1 | No | Used when **no legend**: draws the value on a target track. Also shown in the indicator label. |
| `tooltips` | Measure | many | No | Extra tooltip fields. Also enables report-page tooltips. |

```json
{
  "dataRoles": [
    { "name": "legend",     "kind": "Grouping", "displayName": "Legend" },
    { "name": "values",     "kind": "Measure",  "displayName": "Values" },
    { "name": "comparison", "kind": "Measure",  "displayName": "Comparison (e.g. prior year)" },
    { "name": "target",     "kind": "Measure",  "displayName": "Target" },
    { "name": "tooltips",   "kind": "Measure",  "displayName": "Tooltips" }
  ],
  "dataViewMappings": [{
    "conditions": [{ "legend": { "max": 1 }, "values": { "max": 1 }, "comparison": { "max": 1 }, "target": { "max": 1 } }],
    "categorical": {
      "categories": {
        "for": { "in": "legend" },
        "dataReductionAlgorithm": { "top": { "count": 30 } }
      },
      "values": {
        "select": [
          { "bind": { "to": "values" } },
          { "bind": { "to": "comparison" } },
          { "bind": { "to": "target" } },
          { "bind": { "to": "tooltips" } }
        ]
      }
    }
  }],
  "supportsHighlight": true,
  "supportsKeyboardFocus": true,
  "supportsLandingPage": true,
  "supportsEmptyDataView": true,
  "supportsMultiVisualSelection": true,
  "tooltips": { "supportedTypes": { "default": true, "canvas": true }, "roles": ["tooltips"] },
  "privileges": [],
  "objects": { "...": "see §5; every formatting property must be declared here with its type" }
}
```

Notes:
- With no `legend` bound, `dataView.categorical.categories` is undefined. Build a single item named after the measure's display name.
- Cap at 30 items (data reduction). If the data is truncated, show a small muted note under the legend: `Showing top 30`.
- Read each measure by its role: `valueColumn.source.roles.values`, `.comparison`, `.target`, `.tooltips`.

---

## 3. View model — `model.ts`

```ts
export interface Item {
  key: string;                 // stable: category value as string
  name: string;                // formatted category value
  value: number;
  comparison?: number;
  target?: number;
  share: number;               // value / total (0..1)
  color: string;
  selectionId: ISelectionId;
  highlighted: boolean | null; // null when no highlight is active
  tooltipExtras: { displayName: string; value: string }[];
}

export interface ViewModel {
  items: Item[];               // sorted per settings
  total: number;
  totalComparison?: number;
  target?: number;             // only meaningful with no legend
  hasLegend: boolean;
  hasHighlights: boolean;
  formatValue: (v: number) => string;   // uses the Values measure's format string
  formatPct: (v: number) => string;     // 0 decimals by default
  legendFieldName: string;     // header for the first legend column
  valueFieldName: string;      // header for the value column
  truncated: boolean;
}
```

Rules:
- **Ignore** negative and null values: drop the item and count it in a `skipped` note. A part-to-whole cannot show negatives.
- `share = value / total`, where `total` is the sum of the visible items.
- **Selection ID:** `host.createSelectionIdBuilder().withCategory(category, index).createSelectionId()`. With no legend, use `withMeasure(queryName)` so the context menu still works.
- **Colours:**
  1. A per-item override from the format pane (`dataPoint.fill` with `selector: selectionId.getSelector()`).
  2. Otherwise `host.colorPalette.getColor(key).value`, so the report theme drives it.
  3. With no legend, use the `chart.singleColor` setting.
- **Highlights:** when `values.highlights` exists, set `hasHighlights = true` and `item.highlighted = highlights[i] != null && highlights[i] !== 0`.
- **Sorting** (setting `legend.sort`): `Value desc` (default), `Value asc`, or `Data order`. The ring, the bar and the legend all use the same order.

---

## 4. Layout — `layout.ts`

All sizes are **CSS px inside the visual viewport**. The visual must look right from about 300×200 up to 2560×1440.

Constants:

| Name | Value |
|---|---|
| `PAD` (outer padding) | 16 |
| `GAP` (between chart and legend) | 24, or 48 when the viewport is wider than 1200 |
| `MIN_CHART` | 120 |

1. **Indicator region (bar only).** If the indicator is shown, it sits above the bar.
   - Height = `indicatorValue fontSize × 1.1 + 12`.
2. **Legend region.**
   - Position `Bottom` or `Top`:
     - width = `legend.width %` × available width
     - height = header + rows × rowHeight + total row
     - rowHeight = `max(nameSize, valueSize, pctSize) + 2 × rowPadding` (rowPadding 14 in Column mode, 12 in Inline mode)
     - if the legend is taller than 45% of the viewport, make it scroll vertically
   - Position `Left` or `Right`:
     - width = `legend.width %` of the viewport width, clamped to between 220 px and (viewport − MIN_CHART − GAP)
     - height = full height; scroll if needed
3. **Chart region** = what is left.
   - **Donut:** diameter = `min(chartW, chartH)`, centred inside its region, then placed by **Chart alignment** along the cross axis.
     - Legend left/right: alignment is vertical (Start = top).
     - Legend top/bottom: alignment is horizontal (Start = left).
   - **Bar:** width = chart region width. Height = indicator + thickness + 16 (hover lift room) + scale row (scaleSize + 10).
     - Chart alignment places that block on the cross axis, as for the donut.
4. **Legend alignment** places the legend block inside its own region on the cross axis.
   - Left/right legend: alignment is vertical.
   - Top/bottom legend: alignment is horizontal.
   - **Position applies only to the legend.** The chart has alignment only.
5. **No legend field:** hide the legend. The chart takes the full area.

---

## 5. Format pane — `settings.ts` + `capabilities.json → objects`

Use `powerbi-visuals-utils-formattingmodel` (`FormattingSettingsService`, `formattingSettings.Model`, cards and slices). Every slice must be mirrored in `capabilities.json → objects.<card>.properties.<slice>` with the matching type:
- Slider / NumUpDown → `{ "type": { "numeric": true } }`
- ToggleSwitch → `{ "type": { "bool": true } }`
- ItemDropdown → `enumeration`
- ColorPicker → `{ "type": { "fill": { "solid": { "color": true } } } }`
- TextInput → `{ "type": { "text": true } }`

Defaults below match the prototypes. **Bold** marks what the user explicitly asked for.

### Card `chart` — "Chart"

| Slice | Type | Default | Range / options | Notes |
|---|---|---|---|---|
| `chartType` | ItemDropdown | `donut` | **Donut, Stacked bar** | The one switch between the two shapes. |
| `thickness` | Slider | 46 (donut), 44 (bar) | **8–160 (donut), 8–120 (bar)** | Ring width or bar height in px. Donut: clamp to radius − 30. |
| `cornerRadius` | Slider | 8 (donut), 10 (bar) | **0–60** | Clamp to thickness / 2 and to half the segment length. |
| `gap` | Slider | 4 | **0–24** | Space between slices or segments in px. Donut: `padAngle = gap / midRadius`. |
| `alignment` | ItemDropdown | Middle (donut), Start (bar) | **Start, Middle, End** | Chart's own alignment (see §4). |
| `insideLabels` | ToggleSwitch | true | — | Bar only. Shows % inside a segment when it is wide enough (> 70 px) and the bar is thick enough (≥ font + 8). |
| `singleColor` | ColorPicker | theme colour 1 | — | Used when no legend field is bound. |
| `trackColor` | ColorPicker | `#2a3343` | — | Empty track: the donut background ring or the bar target track. |

### Card `dataPoint` — "Colors"
One ColorPicker per item, created dynamically (`selector = item.selectionId.getSelector()`). Defaults to the theme colour. Show only when a legend field is bound.

### Card `indicator` — "Indicator"

| Slice | Type | Default | Options |
|---|---|---|---|
| `show` | ToggleSwitch | true | **Show / hide** |
| `valueMode` | ItemDropdown | `total` | **Total, Selection**. Selection = sum of selected items; falls back to Total when nothing is selected. |
| `label` | TextInput | `""` → uses `Total {value field}` | Custom label. With selection, the label becomes the selected names joined by " + ". |
| `showChange` | ToggleSwitch | true | Needs `comparison`. Hidden automatically if comparison isn't bound. |
| `changeSuffix` | TextInput | `vs PY` | Text after the change %. |
| `valueFontSize` | Slider | 52 | **16–120** |
| `labelFontSize` | Slider | 15 | **10–32** |
| `changeFontSize` | Slider | 15 | **10–32** |

Placement:
- **Donut:** centred in the hole. If the hole is narrower than the text, scale the value down until it fits; the label truncates with an ellipsis. Hide the indicator if the hole is under 60 px.
- **Bar:** above the bar, left-aligned with it. Value, then label above the change tag.

### Card `legend` — "Legend (table)"

| Slice | Type | Default | Options |
|---|---|---|---|
| `show` | ToggleSwitch | true | — |
| `position` | ItemDropdown | **Bottom** | **Right, Left, Top, Bottom** (legend only) |
| `alignment` | ItemDropdown | Middle (donut), Start (bar) | **Start, Middle, End** (legend's own) |
| `width` | Slider | 60% (donut), 100% (bar) | 20–100 % of the viewport width (or height share for left/right, see §4) |
| `valueMode` | ItemDropdown | **Column** | **Inline** (value at row end, % under name), **Column** (separate aligned columns) |
| `shareBar` | ToggleSwitch | true | **Show / hide the "% of total" bar** |
| `showPercent` | ToggleSwitch | true | % text |
| `showHeaders` | ToggleSwitch | true | Column mode only |
| `showTotal` | ToggleSwitch | true | Column mode only |
| `nameHeader` | TextInput | `""` → legend field display name, upper-cased | — |
| `valueHeader` | TextInput | `""` → value field display name, upper-cased | — |
| `sort` | ItemDropdown | Value desc | Value desc, Value asc, Data order |
| `headerFontSize` | Slider | 12 | **9–24** |
| `nameFontSize` | Slider | 17 | **11–36** |
| `percentFontSize` | Slider | 15 | **10–32** |
| `valueFontSize` | Slider | 18 | **11–44** |

### Card `labels` — "Bar labels" (visible only when `chartType = bar`)

| Slice | Type | Default | Range |
|---|---|---|---|
| `insideFontSize` | Slider | 15 | **10–32** |
| `showScale` | ToggleSwitch | true | Shows `0%` and `100% · {total}` under the bar (`100% · target {target}` with no legend). |
| `scaleFontSize` | Slider | 13 | **10–28** |

### Card `interaction` — "Interaction"

| Slice | Type | Default | Notes |
|---|---|---|---|
| `dimOpacity` | Slider | 28 | 10–60 %. Opacity of unselected or unhighlighted items. |
| `hoverLift` | ToggleSwitch | true | Donut: slice moves 10 px out along its mid-angle. Bar: segment moves up 4 px. 150 ms. |

Hide slices that don't apply to the current shape or state, using `visible = false` in the formatting model:
- the `labels` card when the chart type is donut
- `insideLabels` on the donut
- `showHeaders` and `showTotal` in Inline mode
- `showChange` when no comparison is bound

---

## 6. Rendering

Use one root `<div class="ptw">` that holds:
- an SVG for the shape
- an HTML block for the legend table (real elements, so keyboard and screen readers work)
- an HTML block for the indicator

### 6.1 Donut — `render/donut.ts`
- Use `d3.pie().value(d => d.value).sort(null)` and `.padAngle(gap / midRadius)`.
- Use `d3.arc().innerRadius(r - thickness).outerRadius(r).cornerRadius(cornerRadius)`.
- Draw the track ring (`trackColor`, full circle, no padding) underneath only when it would show, i.e. when a single item has value < target, or when there is no data.
- A single item draws a full ring (no padding).
- Fill = item colour. `opacity` = 1, or `dimOpacity` when the item is not selected or not highlighted (§7).
- Hover: if `hoverLift` is on, `transform: translate(dx, dy)` with `(dx, dy) = 10 × (sin θ, −cos θ)` at the mid-angle. Transition 150 ms.

### 6.2 Stacked bar — `render/bar.ts`
- One row at y = 8 (leave 8 px above for the hover lift), height = `thickness`.
- **With a legend:** scale max = total, so the bar fills 100%.
- **Without a legend:**
  - If a target is bound, scale max = target and a track rect is drawn underneath (`trackColor`, full width, same radius).
  - If not, scale max = value (a full bar).
- Each segment is a `<rect>`:
  - `x` = cumulative width plus half the gap. The first segment has no left gap and the last has no right gap.
  - `rx = min(cornerRadius, thickness/2, segmentWidth/2)`.
- Inside labels, when on and they fit:
  - `% of total`, or `% of target` with no legend.
  - Centred, 700 weight, `insideFontSize`.
  - Text colour picked by contrast: white on dark fills; `#0b1220` when the fill's luminance is above 0.45.
- Scale row: `0%` on the left, `100% · {total}` on the right, muted (`#8b97aa`), `scaleFontSize`.

### 6.3 Legend table — `render/legendTable.ts`
Every legend row is a focusable element: a `<div role="row" tabindex="0">` inside `<div role="table">`. Its structure depends on the value mode.

**Column mode.** The grid is built from the enabled columns, in this order:

| Column | Width | Shown when | Content |
|---|---|---|---|
| Name | `minmax(0, 1.4fr)` | always | 12 px dot + name (ellipsis) |
| Share | `minmax(0, 2fr)` | `shareBar` on | bar, 8 px high, radius 4. Track `#2a3343`, fill = item colour, width = share % |
| % | `90px` | `showPercent` on | right-aligned |
| Value | `minmax(120px, auto)` | always | right-aligned, Sora/heading 700 |

- Header row (`showHeaders`): uppercase, letter-spacing 0.1em, `#8b97aa`, `headerFontSize`, 1 px bottom border.
- Rows: 14 px vertical padding, 1 px bottom border `rgba(42,51,67,0.7)`.
- Total row (`showTotal`): bold, the word "Total", `100%`, total value.

**Inline mode:**
- Columns are `minmax(0,1fr) auto`. Each row has 12 px padding and a 12 px radius, and no borders.
- Left: dot, then name; under it the `% of total` text (`showPercent`) and a 6 px share bar (`shareBar`).
- Right: value.

**States:**
- Hover background: `rgba(148,163,184,0.06)`.
- Selected: background `rgba(accent,0.10)` with an inset 1 px ring `rgba(accent,0.7)`.
- Unselected while something is selected, or unhighlighted: opacity 0.4 on legend rows (rows stay readable).

### 6.4 Visual tokens (dark default; take from the theme where possible)

| Token | Value | Use |
|---|---|---|
| Text | `#e6ebf2` | names, values |
| Muted | `#a3adbd` | %, labels |
| Label | `#8b97aa` | headers, scale |
| Line | `#2a3343` | tracks, borders |
| Good | `#34d399` on `rgba(52,211,153,0.14)` | change tag ≥ 0 |
| Bad | `#f87171` on `rgba(248,113,113,0.14)` | change tag < 0 |
| Tooltip bg | `#0e1520`, border `#2f3a4c`, radius 12 | native tooltip is used in Power BI; these are prototype-only |
| Fonts | headings Sora → fallback `Segoe UI Semibold`; body DM Sans → fallback `Segoe UI` | Power BI does not ship Sora/DM Sans. Use `"Segoe UI", wf_segoe-ui_normal, sans-serif` in production and keep the sizes. |

**Light themes and high contrast:**
- When `host.colorPalette.isHighContrast` is true:
  - use `foreground` for all text and strokes and `background` for fills of the track
  - draw each item with a `foregroundSelected` 2 px outline instead of colour fills
  - drop opacity dimming in favour of the outline
- Otherwise, read text colours from the theme `foreground` when available, so light report themes work automatically.

---

## 7. Interactivity — `interactivity.ts`

All of this is mandatory.

1. **Selection manager.** Create `selectionManager = host.createSelectionManager()` once in the constructor.
2. **Click** on a slice, segment or legend row: `selectionManager.select(item.selectionId, multi)` with `multi = event.ctrlKey || event.metaKey`.
   - Clicking the only selected item again clears the selection, as Power BI convention requires.
   - Then re-apply opacities from `selectionManager.getSelectionIds()`.
3. **Click on empty space** (root background): `selectionManager.clear()`.
4. **Cross-filtering** of other visuals happens through `select()`. Nothing more is needed.
5. **Cross-highlighting from other visuals.** When `ViewModel.hasHighlights`, items with `highlighted === false` get `dimOpacity` on the shape and 0.4 on legend rows. Highlights take precedence over the visual's own selection styling.
6. **Context menu** (right-click on a shape or a legend row, plus Shift+F10 / the context menu key on a focused row):
   ```ts
   selectionManager.showContextMenu(item.selectionId, { x: event.clientX, y: event.clientY });
   event.preventDefault();
   ```
   - This provides Power BI's native **Drill through**, **Include**, **Exclude**, **Show as table**, **Copy**, etc.
   - Drillthrough appears automatically when a report page has the Legend field as a drillthrough field.
   - On empty space, call `showContextMenu({} as ISelectionId, ...)` so the visual-level menu still opens.
7. **Tooltips.** Use `createTooltipServiceWrapper(host.tooltipService, rootElement)`.
   - **Default tooltip** (data items):
     - Item name with its colour swatch
     - Values: formatted value
     - Share: % of total
     - Comparison line, when comparison is bound: `+12.4% vs PY` (uses the `changeSuffix` text)
     - Target and % of target, when target is bound and there is no legend
     - Every `tooltips` role field (formatted)
   - Pass `identities: [item.selectionId]` so **report-page tooltips** work.
   - Show on hover over shapes and legend rows; move on mousemove; hide on mouseleave.
8. **Bookmarks and persisted selection.**
   - `selectionManager.registerOnSelectCallback(ids => { applySelection(ids); })`.
   - On every `update`, re-apply `selectionManager.getSelectionIds()`.
9. **`host.hostCapabilities.allowInteractions`.** When false (for example in a dashboard tile), skip selection and the context menu but keep tooltips.
10. **Keyboard** (`supportsKeyboardFocus`):
    - Each legend row and each shape has `tabindex="0"`, `role="option"`, `aria-selected` and `aria-label="{name}, {value}, {share} of total"`.
    - Enter / Space selects (Ctrl+Enter adds to the selection).
    - Shift+F10 opens the context menu.
    - Arrow keys move between items.
    - Esc clears the selection.
    - Focus ring: 2 px `rgba(accent,0.7)`.
11. **Hover.** Applies the lift (§6) and a light row highlight in the legend. The shape and its legend row hover together.

Selection styling (no highlights active):
- Selected items: opacity 1.
- Others: `dimOpacity` on the shape and 0.4 on legend rows.
- Indicator in `Selection` mode: shows the sum of the selected items and their joined names.
- Comparison change: computed on the selected items' comparison sum.

---

## 8. Empty, landing and error states

- No `values` bound: landing page (`supportsLandingPage`). Show centred muted text: "Add a measure to **Values**. Optionally add a **Legend** field to split it."
- All values zero, null or negative: draw only the track and show "No positive values to show".
- Truncated to 30 items: muted note under the legend.
- Viewport smaller than 160 × 120: hide the legend and the indicator, and draw the shape only.

---

## 9. Number formatting — `format.ts`

- Use `valueFormatter.create({ format: valuesColumn.source.format, value: total, precision: 1, cultureSelector: host.locale })`. This gives display units such as `$48.2M`.
- **% values:** `Math.round(share * 100) + '%'`. Use 1 decimal when the value is under 1%.
- **Change:**
  - `▲`/`▼` + `abs(change %)` to 1 decimal + `changeSuffix`
  - green when ≥ 0, red when < 0
  - if comparison is 0 or missing, hide the tag

---

## 10. Performance

- Re-render only what changed:
  - Data change: everything.
  - Formatting change: layout plus styles.
  - Selection or highlight change: opacity only, with no rebuild.
- Use d3 data joins keyed by `item.key`, so transitions are stable.
- Keep transitions at 150 ms or less. Skip them when the item count is above 30 or `prefers-reduced-motion` is set.

---

## 11. Acceptance checklist

Run each check in Power BI Desktop with the developer visual (`pbiviz start`), on a 2560 × 1440 report page with the DanBI dark theme.

1. Chart type switches between Donut and Stacked bar, and every other setting keeps its value.
2. Thickness, corner radius and gap change the shape live within the ranges in §5, and never produce broken paths. Test: radius 60 with thickness 8, and gap 24 with 20 items.
3. The indicator shows the total. In Selection mode it shows the selected sum and names, and its change tag matches the comparison measure.
4. Legend position Right / Left / Top / Bottom works. Chart alignment and legend alignment work independently in every position.
5. Value mode Inline and Column, and the share bar, %, headers and total toggles, all work. The table columns stay aligned.
6. Every text-size slider affects only its own object.
7. Click selects and cross-filters other visuals; Ctrl+click multi-selects; a click on empty space clears.
8. Another visual's selection cross-highlights this one.
9. Right-click opens the native context menu. With a drillthrough page set up on the Legend field, **Drill through** navigates and passes the right value. Include and Exclude filter the visual.
10. The tooltip shows value, share, comparison and the tooltip fields. A report-page tooltip works when assigned.
11. Bookmarks restore the selection.
12. With no legend field, there is one bar on the target track (bar) or a full ring (donut), and the indicator shows `% of target` in its label.
13. Keyboard-only use: tab to the items, select them, open the context menu, clear.
14. High-contrast mode is readable.
15. The visual resizes from 300 × 200 up to 2560 × 1440 without overlaps.
16. `pbiviz package` succeeds with no lint errors.

---

## 12. Build order for the session

1. Scaffold (§1), add `capabilities.json` data roles (§2), run `pbiviz start`, and confirm data arrives.
2. `model.ts` with unit tests: legend / no legend, highlights, negatives, sorting.
3. `settings.ts` and the `capabilities.json` objects (§5). Check the format pane shows every card.
4. `layout.ts` (§4), then the donut, bar, legend table and indicator renderers (§6).
5. `interactivity.ts` (§7).
6. Empty states (§8), formatting (§9), high contrast and keyboard.
7. Go through the acceptance checklist (§11), then `pbiviz package`.
