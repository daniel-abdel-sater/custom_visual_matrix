# Power BI Custom Visual — Heatmap Design Specification

## Overview

Build a Power BI custom visual that renders a **grid heatmap** — rows on the Y axis, columns on the X axis, and a continuous color scale mapping cell values. The visual should feel like a modern analytics tool: dark background, clean sans-serif typography, and a rich set of optional annotation layers.

Target stack: `powerbi-visuals-tools` (pbiviz), TypeScript, D3 v7, React 18 + ReactDOM as the rendering layer.

---

## Data Roles

| Role | Type | Required | Description |
|---|---|---|---|
| `rowCategory` | Categorical | Yes | Groups rows (e.g. Region, Product) |
| `colCategory` | Categorical | Yes | Groups columns (e.g. Month, Quarter) |
| `values` | Numeric | Yes | The measure to visualize (e.g. Revenue, Units) |

The visual flattens the data view into a 2D matrix: unique `rowCategory` values become rows, unique `colCategory` values become columns, and each (row, col) pair maps to the aggregated `values` measure.

---

## Visual Design System

### Colors

| Token | Hex | Usage |
|---|---|---|
| `bg` | `#0d1117` | Canvas background |
| `surface` | `#161b22` | Card / tooltip background |
| `border` | `#21262d` | Dividers, ghost chip borders |
| `text` | `#e6edf3` | Primary text |
| `muted` | `#8b949e` | Secondary labels |
| `primary` | `#3b82f6` | Accent, totals, active states |
| `outlier-top` | `#f59e0b` | Top 10% corner marker |
| `outlier-bottom` | `#f87171` | Bottom 10% corner marker |
| `delta-positive` | `#34d399` | Positive delta badge |
| `delta-negative` | `#f87171` | Negative delta badge |

### Typography

- **Display font**: Space Grotesk (bold/semibold for headings, row/col labels)
- **Data font**: IBM Plex Mono (cell values, stat chips, delta badges, tooltips)
- Minimum readable size: 11px for labels inside cells

### Color Scales

Four sequential scales selectable via format pane, implemented with `d3-scale-chromatic`:

| Name | d3 Interpolator | Direction |
|---|---|---|
| Sapphire | `interpolateBlues` | light → dark |
| Amethyst | `interpolatePurples` | light → dark |
| Emerald | `interpolateGreens` | light → dark |
| Crimson | `interpolateReds` | light → dark |

One diverging scale:

| Name | d3 Interpolator | Midpoint |
|---|---|---|
| RdBu | `interpolateRdBu` | Dataset arithmetic mean |

**Normalization formula** (prevents pure-white cells at the low end):

```ts
const t = 0.12 + ((value - min) / (max - min)) * 0.88;
const color = interpolator(t);
```

For diverging: normalize so that `mean` maps to `t = 0.5`, then linearly interpolate each side.

---

## Grid Layout

```
┌─────────────────────────────────────────────────────┐
│  [Search/Filter bar — optional]                     │
├──────────────┬──────────────────────────────────────┤
│              │  Col1   Col2   Col3   Col4   Col5    │
│  Row label   │  [cell] [cell] [cell] [cell] [cell]  │ Total │
│  Row label   │  [cell] [cell] [cell] [cell] [cell]  │ Total │
│  Row label   │  [cell] [cell] [cell] [cell] [cell]  │ Total │
├──────────────┼──────────────────────────────────────┤
│  Col totals  │  tot    tot    tot    tot    tot     │
├─────────────────────────────────────────────────────┤
│  [Stats footer: Total · Mean · Median · Min · Max · Peak Cell] │
└─────────────────────────────────────────────────────┘
```

### Sizing Rules

- **Cell height**: `Math.max(36, Math.floor(availableHeight / rowCount))` px, capped at 72px
- **Cell width**: `Math.max(48, Math.floor(availableWidth / colCount))` px
- **Cell gap**: 4px (creates grid seams)
- **Cell border-radius**: 3px
- **Row label column width**: 192px (includes sparkline + text)
- **Total column width**: 72px

### Row Label Area (192px)

Left section of each row. Right-aligned. Contains:
1. **Sparkline** (48px wide SVG) — trend across columns
2. **Label text** — the `rowCategory` value, truncated with ellipsis if needed

---

## Cell Rendering

Each cell is a `<div>` or `<rect>` with:
- Background: computed color from scale
- Optional corner triangle (outlier marker)
- Optional centered text (cell label)
- Optional stacked delta badge (comparison mode)

### Cell Label (toggle)

When enabled, display the formatted measure value centered inside the cell.

**Text color luminance flip**:
```ts
// Convert background hex to relative luminance
// If luminance > 0.4: use rgba(0,0,0,0.7)
// Else: use rgba(255,255,255,0.9)
```

Font: IBM Plex Mono, size = `Math.max(11, cellHeight * 0.28)`px, font-weight 600.

---

## Feature Flags (Format Pane Properties)

All features below are toggleable via the Power BI format pane.

### 1. Cell Labels

- **Property**: `cellLabels` (boolean, default: false)
- Show the formatted measure value centered in each cell
- Text color flips based on background luminance (see above)

### 2. Row / Column Totals

- **Property**: `showTotals` (boolean, default: true)
- **Row total**: Sum of all values in that row, shown in a ghost chip on the far right
  - Style: `background: #0d1117, border: 1px solid #21262d, color: #3b82f6`, font-weight 700
- **Column total**: Sum of all values in that column, shown as a ghost chip below the last data row
  - Style: same as row total but `color: #8b949e`

### 3. Diverging Scale

- **Property**: `divergingScale` (boolean, default: false)
- When enabled, switch from the selected sequential scale to RdBu centered at the dataset mean

### 4. Row Sorting

- **Property**: `sortMode` (enum: `'none' | 'asc' | 'desc'`, default: `'none'`)
- Sorts rows by their total value (sum across all columns)
- Animated sort with a 200ms transition

### 5. Search / Filter

- **Property**: `showSearch` (boolean, default: false)
- Renders a text input above the grid
- Filters rows whose label matches the search string (case-insensitive, partial match)
- Non-matching rows fade out (`opacity: 0.15`) rather than being removed from layout

### 6. Cross-Highlight

- Standard Power BI cross-highlight integration
- When another visual highlights a subset of data, non-highlighted cells dim to `opacity: 0.2`

### 7. Outlier Markers

- **Property**: `outlierMarkers` (boolean, default: true)
- Compute 10th and 90th percentile of all cell values in the current dataset
- **Top 10%** (value >= p90): render a small right-triangle in the upper-right corner, color `#f59e0b`
- **Bottom 10%** (value <= p10): render a small right-triangle in the upper-right corner, color `#f87171`
- Triangle size: `min(cellWidth, cellHeight) * 0.3` px as the leg length
- Implemented as an absolutely-positioned `<div>` with CSS border trick:
  ```css
  border-left: Xpx solid transparent;
  border-top: Xpx solid <color>;
  ```

### 8. Trend Sparklines

- **Property**: `showSparklines` (boolean, default: true)
- Rendered in the row label area, left of the text label
- 48px × (cellHeight - 8px) SVG polyline
- Values are the row's data array in column order
- Style: stroke `#3b82f6`, stroke-width 1.5, no fill, round linecap/linejoin
- Endpoint: filled circle at the last data point, radius 2px, fill `#3b82f6`
- No axes or labels on the sparkline — pure shape

### 9. Comparison Mode

- **Property**: `comparisonMode` (boolean, default: false)
- When enabled, the visual fetches or computes "prior period" values
  - In Power BI, this requires a second measure (e.g. `previousValues`) in the data roles, or use a DAX SAMEPERIODLASTYEAR pattern
  - Fallback for mockup/testing: generate prior period values as `value * (1 + (seededRandom() - 0.5) * 0.3)`
- **Delta badge**: rendered inside the cell, below the value label
  - Format: `+12.4%` or `-8.1%`
  - Positive: `background: rgba(52,211,153,0.2)`, border: `rgba(52,211,153,0.3)`, text: `#34d399`
  - Negative: `background: rgba(248,113,113,0.2)`, border: `rgba(248,113,113,0.3)`, text: `#f87171`
  - Flat (abs delta < 1%): `background: rgba(255,255,255,0.06)`, text: `#8b949e`
  - Font: IBM Plex Mono, size 10px, font-weight 600
  - Border-radius: 3px, padding: 1px 4px

### 10. Zoom Controls

- **Property**: `zoomLevel` (number, default: 1.0, range: 0.5–2.0)
- Scale the entire grid with `transform: scale(zoomLevel)` from the top-left
- Two icon buttons rendered in the visual toolbar area (Power BI `IVisualHost.createSelectionManager` UI zone or a custom overlay)

### 11. CSV Export

- A small export icon button (bottom-right corner of the visual)
- On click: generate a CSV string from the current matrix (including row/col labels and values), then trigger a browser download using `URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))`

---

## Tooltip

Rendered as an absolutely-positioned `<div>` on `mouseover` events. Use Power BI's `ITooltipService` for proper Power BI tooltip integration, or a custom HTML tooltip for dev/mockup.

### Tooltip content:

```
┌──────────────────────┐
│  Asia Pacific / Dec  │  ← muted, IBM Plex Mono, 11px uppercase
│  792                 │  ← hero value, Space Grotesk bold, 28px
│  $792K               │  ← formatted label, IBM Plex Mono, 14px, muted
│  ─────────────────   │  ← 1px divider
│  Top 10% outlier     │  ← conditional, color #f59e0b
└──────────────────────┘
```

Tooltip styles:
- `background: #1c2128`
- `border: 1px solid #30363d`
- `border-radius: 8px`
- `padding: 14px 16px`
- `min-width: 160px`
- `box-shadow: 0 8px 24px rgba(0,0,0,0.4)`

---

## Stats Footer

A horizontal strip pinned to the bottom of the visual. Always visible. Six stat chips, space-between layout.

### Stats:

| Chip | Value | Highlight |
|---|---|---|
| Total | Sum of all cells | Yes — `color: #3b82f6` |
| Mean | Arithmetic mean | No |
| Median | 50th percentile | No |
| Min | Lowest cell value | `color: #f87171` |
| Max | Highest cell value | `color: #34d399` |
| Peak Cell | Max row label + col label | Yes — `color: #3b82f6` |

### Chip style:

```css
background: #161b22;
border: 1px solid #21262d;
border-radius: 8px;
padding: 8px 14px;
font-family: IBM Plex Mono;
font-size: 12px;
```

Label: muted, 10px uppercase. Value: 18px bold, Space Grotesk.

---

## Component Architecture (React)

```
<HeatmapVisual>
  ├── <SearchBar />                  (conditional)
  ├── <HeatmapGrid>
  │     ├── <ColHeaderRow />
  │     ├── <DataRows>
  │     │     └── <HeatmapRow>
  │     │           ├── <RowLabel>
  │     │           │     ├── <Sparkline />
  │     │           │     └── <LabelText />
  │     │           ├── <Cell />  ×n
  │     │           │     ├── [CellLabel]
  │     │           │     ├── [DeltaBadge]
  │     │           │     └── [OutlierMarker]
  │     │           └── <RowTotal />
  │     └── <ColTotalsRow />
  └── <StatsFooter />
```

---

## Power BI Integration Notes

- Visual class: extends `powerbi.extensibility.visual.IVisual`
- `update(options)`: receives `DataView`, extracts matrix, re-renders React tree
- `enumerateObjectInstances()`: returns format pane property definitions for all feature flags
- Use `host.createSelectionManager()` for cross-highlight and click-to-drill
- Use `host.tooltipService` for native Power BI tooltip integration
- For CSV export, check `host.downloadService` if available, else use the Blob/URL approach

### capabilities.json excerpt

```json
{
  "dataRoles": [
    { "name": "rowCategory", "kind": "Grouping", "displayName": "Row" },
    { "name": "colCategory", "kind": "Grouping", "displayName": "Column" },
    { "name": "values", "kind": "Measure", "displayName": "Values" }
  ],
  "dataViewMappings": [
    {
      "matrix": {
        "rows": { "for": { "in": "rowCategory" } },
        "columns": { "for": { "in": "colCategory" } },
        "values": { "for": { "in": "values" } }
      }
    }
  ]
}
```

---

## Build Commands

```bash
pbiviz new heatmap-visual --template react
cd heatmap-visual
npm install d3 d3-scale-chromatic @types/d3
pbiviz start          # dev server with live reload
pbiviz package        # produces .pbiviz file for Power BI import
```
