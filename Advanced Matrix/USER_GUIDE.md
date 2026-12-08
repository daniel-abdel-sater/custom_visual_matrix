# Heatmap Matrix — User Documentation

## Contents

- [Quick start](#quick-start)
- [Glossary](#glossary)
- [What it does](#what-it-does)
- [Fields](#fields)
  - [Row](#row)
  - [Column](#column)
  - [Values](#values)
  - [Alerts](#alerts)
  - [Alerts Description](#alerts-description)
  - [New flag (0/1)](#new-flag-01)
  - [Outlier flag](#outlier-flag)
  - [Animation](#animation)
  - [Animation speed (0-100)](#animation-speed-0-100)
  - [Tooltips](#tooltips)
  - [Filter target columns](#filter-target-columns)
- [Sample data model](#sample-data-model)
- [Conditional formatting with DAX (Advanced)](#conditional-formatting-with-dax-advanced)
  - [How it works](#how-it-works)
  - [Cell background and text colours](#cell-background-and-text-colours)
- [Settings](#settings)
  - [General](#general)
  - [Grid](#grid)
  - [Typography](#typography)
  - [Colors](#colors)
  - [Per Measure Settings](#per-measure-settings)
  - [Binding fields](#binding-fields)
  - [Filter behavior](#filter-behavior)
  - [Features (defaults)](#features-defaults)
  - [Alerts (format card)](#alerts-format-card)
  - [Scaling](#scaling)
- [Toolbar controls](#toolbar-controls)
- [Interaction](#interaction)
- [Common gotchas](#common-gotchas)
- [Tips](#tips)
- [Support](#support)

---

## Quick start

Three steps to a working visual. Everything else is optional and explained below.

1. Drag a **column** for the rows (e.g. `DimStore[Region]`) into `Row`.
2. Drag a **column** for the columns (e.g. `DimDate[Month]`) into `Column`.
3. Drag a **measure** (e.g. `[Revenue]`) into `Values`. Every cell is coloured on the Viridis scale by its value.

> Want cells to flash when something is wrong? Add a status measure to [Alerts](#alerts). Want two or three numbers per cell? Add more measures to [Values](#values) (up to 6).

---

## Glossary

| Term | Meaning |
|---|---|
| **Cell** | One Row × Column intersection |
| **Sub-box** | One measure's box inside a cell when several Values are bound (Split layout) |
| **Colour scale** | The gradient that maps a measure's value to a cell colour (Viridis, Reds, RdYlGn…). 60 scales plus Fixed color |
| **Alert value** | A non-empty value of the Alerts field, e.g. "Critical". Each distinct value gets its own colour and animation in the [Alerts](#alerts-format-card) card |
| **Alerts panel** | The side panel listing every cell with an alert value; click one to jump to it |
| **Outlier marker** | A corner triangle on cells at or above the 90th percentile (top) or at or below the 10th (bottom) |
| **Row-max outline** | An outline on the highest cell of each row |
| **New dot** | A small dot on cells where New flag = 1 |
| **fx** | Power BI's conditional formatting button: colours set by rules, a gradient or a field value |

---

## What it does

- Colours every Row × Column cell on one of 60 colour scales, or per measure with its own scale or a DAX rule
- Shows up to 6 measures per cell, side by side (Split) or in one box (Stack); numbers, text and dates all work
- Flags cells with an Alerts field: 19 animations (pulse, siren, radar sweep, heartbeat…), a colour per alert value, and an Alerts side panel that jumps to each flagged cell
- Outlier markers, row-max outline, new-cell dot, row and column totals
- Toolbar: sort rows and columns, sort by any measure, search with auto-focus, zoom, Excel export, alerts toggle
- Frozen row labels and column header with independent scrolling; cross-filters other visuals and is highlighted by them

---

## Fields

Bind these in the Visualizations pane. **Row, Column and Values** make the matrix; everything else is optional.

### Row

- **What it is**: the category on the left. One row per unique value
- **Required**: ✅ (without it the matrix has a single row)
- **How to use**: drag a column, e.g. `DimStore[Region]`. Dates and numbers sort naturally

### Column

- **What it is**: the category across the top (or bottom). One column per unique value
- **Required**: ✅ (without it the matrix has a single column)
- **How to use**: drag a column, e.g. `DimDate[Month]`

### Values

- **What it is**: what each cell shows and how it's coloured
- **Required**: ✅
- **How to use**: bind up to 6 measures or columns. Numbers, text and dates all work; each keeps its own format string. With several, each gets a sub-box ([Grid](#grid) → Multi-value layout)
- **Special treatment**: the first numeric measure drives colour, totals, outliers and row max by default. Change that in [Binding fields](#binding-fields)
- **DAX example**:
  ```dax
  Revenue = SUM(FactSales[SalesAmount])
  ```

### Alerts

- **What it is**: a status per cell. Any non-empty value (e.g. "Critical", "Warning") marks the cell as an alert
- **Required**: ⚪
- **How to use**: bind a column or a measure that returns text. Return blank for normal cells
- **Special treatment**: each distinct value gets a colour, animation, speed and randomness row in the [Alerts (format card)](#alerts-format-card). Alert cells always show their value and appear in the Alerts panel
- **DAX example**:
  ```dax
  Status =
  SWITCH ( TRUE (),
      [Margin %] < 0.05, "Critical",
      [Margin %] < 0.12, "Warning",
      BLANK () )
  ```

### Alerts Description

- **What it is**: a sentence explaining the alert, shown in the tooltip and the Alerts panel
- **Required**: ⚪
- **How to use**: bind a text column or measure, e.g. `"Margin below 5 %"`

### New flag (0/1)

- **What it is**: marks new cells with a small dot
- **Required**: ⚪
- **How to use**: bind a measure returning 1 for new cells, 0 otherwise. Turn on [Features](#features-defaults) → New dot

### Outlier flag

- **What it is**: forces a cell's outlier marker
- **Required**: ⚪
- **How to use**: return `"top"` or `"bottom"`. Cells with no value fall back to the automatic 90th / 10th percentile rule

### Animation

- **What it is**: per-cell animation that overrides the alert slot and the default animation
- **Required**: ⚪
- **How to use**: return an animation name: `blink`, `pulse`, `bounce`, `shake`, `spin`, `breathe`, `colorshift`, `wobble`, `siren`, `radar`, `ripple`, `strobe`, `heartbeat`, `flicker`, `scanner`, `stripes`, `corner`, `alertCrit`, `alertWarn` or `none`. Friendly labels such as "Radar sweep" or "Pulse + beacon" also work

### Animation speed (0-100)

- **What it is**: per-cell animation speed, 0 slow to 100 fast
- **Required**: ⚪
- **How to use**: bind a measure returning a number from 0 to 100

### Tooltips

- **What it is**: extra lines in the cell tooltip
- **Required**: ⚪
- **How to use**: bind measures. The tooltip already shows Row, Column, each value, Alert and Alert description. Report page tooltips are supported

### Filter target columns

- **What it is**: the column each Values measure should filter by when you click its sub-box
- **Required**: ⚪
- **How to use**: bind one **column** per Values measure, in the same order. Without it, a click cross-filters by the cell's Row and Column. Scope is set in [Filter behavior](#filter-behavior)

---

## Sample data model

The DAX examples use this model:

```
┌──────────────┐     ┌────────────────────┐     ┌──────────────┐
│ DimStore     │     │ FactSales          │     │ DimDate      │
│ Region       │────<│ StoreKey           │>────│ Date         │
│ StoreKey     │     │ DateKey            │     │ Month        │
└──────────────┘     │ SalesAmount        │     └──────────────┘
                     │ TotalCost          │
                     └────────────────────┘
```

```dax
Revenue  = SUM ( FactSales[SalesAmount] )
Margin % = DIVIDE ( [Revenue] - SUM ( FactSales[TotalCost] ), [Revenue] )
```

---

## Conditional formatting with DAX (Advanced)

> **Advanced — skip unless you want data-driven colours.** The colour scales already colour every cell.

### How it works

- In [Per Measure Settings](#per-measure-settings), pick the measure in **Apply settings to**, then set **Background color scale** or **Text color scale** to **Conditional formatting**. A colour picker with the **fx** button appears
- The rule is evaluated per cell, so it can use any measure in the cell's Row × Column context
- Return a hex colour such as `"#ef4444"`
- Priority: a colour picked for an alert value wins, then the measure's own rule or scale, then the global [Colors](#colors) scale

### Cell background and text colours

```dax
Margin Colour =
SWITCH ( TRUE (),
    [Margin %] < 0.05, "#ef4444",
    [Margin %] < 0.12, "#f59e0b",
    "#22c55e" )
```

Each measure keeps its own rule: setting one never overwrites another.

---

## Settings

> **Five settings you'll touch most**
>
> 1. **Colors → Color scale**: the gradient for every cell (default Viridis).
> 2. **Grid → Multi-value layout**: Split (one box per measure) or Stack.
> 3. **Alerts → <value> — animation**: how each alert value moves.
> 4. **Features → Outlier markers** / **Row-max outline**: highlight extremes.
> 5. **General → Theme**: Auto, Dark, Light or Transparent.

The format pane has 10 cards, in this order. Features cards set **defaults**; the toolbar can change them while you read the report.

### General

- **Theme** — Auto (follow report, default), Dark, Light or Transparent
- **Default animation** — applied to every cell: none (default), shimmer or any animation name
- **Shimmer intensity (0-100)** — default 30
- **Default speed (0-100)** — default 50
- **Animation randomness (0-100)** — per-cell timing offset. 0 = in sync, 100 = each cell starts at a random point. Default 30
- **Max animated cells** — default 100

### Grid

- **Cell radius (px)** — default 10
- **Horizontal cell gap (px)** / **Vertical cell gap (px)** — default 4 / 4
- **Cell height (0 = dynamic)** — default 0
- **Cell width (0 = dynamic)** — default 200
- **Cell width mode** — Use cell width (default) or Fit to container (no horizontal scroll)
- **Row label width** — default 192
- **Total col width (0 = dynamic)** — default 0
- **Column header height (0 = dynamic)** — default 0
- **Multi-value layout** — Split — one box per measure (default), or Stack — all measures in one box
- **Group background (multi-value)** — default on
- **Group background padding (px)** — default 2
- **Space between boxes (px)** — default 5
- **Extra space between columns (multi-value, px)** — default 20

### Typography

- **Row label font size (px)** — default 13
- **Row label font color** / **Row label background** — follow the theme until you pick a colour
- **Column label font size (px)** — default 11
- **Column label font color** / **Column label background** — follow the theme until you pick a colour

### Colors

- **Color scale** — Fixed color or one of 60 scales (Viridis default, Reds, Blues, Greens, RdYlGn, Green → Red…)
- **Cell color** — used with Fixed color. Default `#3b82f6`
- **Diverging (RdBu)** — default off
- **Row-max outline** — default `#fcd34d`
- **New dot** — default `#34d399`
- **Outlier top** / **Outlier bottom** — default `#f59e0b` / `#f87171`

### Per Measure Settings

- **Apply settings to** — the bound measure the settings below edit
- **Background color scale** — Use global scale (default), any scale, or Conditional formatting (see [How it works](#how-it-works))
- **Text color scale** — Auto (contrast flip, default), any scale, or Conditional formatting
- **Box width (px, 0 = auto)** — default 0
- **Font size (px, 0 = auto)** — default 0

### Binding fields

Pick which numeric measure drives each feature (default: the first numeric measure):

- **Row total measure** · **Outlier measure** · **Row-max measure** · **Animation glow measure** (colour of the animation glow and rings)
- **Compare delta measure** — listed in the card but has no visible effect in this version

### Filter behavior

- **Scope when clicking cell** — Dependent — AND all enabled (default) or Independent (per-measure). Applies when [Filter target columns](#filter-target-columns) is bound
- **Include <measure> in filter** — one toggle per bound measure. Default on

### Features (defaults)

- **Header (toolbar)** — default on. Off hides the whole top bar
- **Row labels** / **Column labels** — default on
- **Column header position** — Top or Bottom (default)
- **Cell value** — default on
- **Cell value density (0-100)** — share of regular cells that show their value. Alert, new and outlier cells always show, so 0 labels only those. Default 100
- **Row/Col totals** — default off
- **Outlier markers** / **Row-max outline** / **New dot** — default off
- **Alerts side panel** — default on
- **Search bar** — default on
- **Pivot rows↔cols** — default off

### Alerts (format card)

Appears when [Alerts](#alerts) is bound: four settings per distinct alert value, up to 20 values.

- **<value> — color** — empty by default (the cell keeps its scale colour); picking a colour overrides it
- **<value> — animation** — none by default, or any of the 19 animations
- **<value> — speed** — default 50
- **<value> — randomness** — default 0

### Scaling

- **View** — Body (default) or Toolbar: switches the settings below
- **Scale Mode** — Body: Auto (default) or Fixed. Toolbar: Sync with body (default), Auto or Fixed
- **Reference Size (px)** — default 1200
- **Fixed Scale** — default 1
- **Min Scale** / **Max Scale** — default 0.3 / 5

---

## Toolbar controls

- **Rows ▼▲ / Cols ▼▲** — ▼ reverses the natural order, ▲ keeps it (text labels keep data order; numbers and dates run low to high). With **Sort by** set to a measure, Rows ▼ is high to low and ▲ low to high; click the active button again to reset
- **Sort by** — Axis, or any bound measure (rows ordered by that measure)
- **Search** — magnifier opens it. Matches row and column labels, values, alerts and tooltips; other cells fade, a single match scrolls into view and flashes. Esc closes it
- **– 100 % +** — zoom from 10 % to 300 %
- **Excel** — downloads `Matrix.xlsx` with the cells' values and colours (Power BI Desktop and the Service; your admin must allow downloads from custom visuals)
- **Alerts** — shows or hides the Alerts panel. A red dot means alert cells exist

Toolbar changes are saved with the report and survive page navigation.

---

## Interaction

- **Click a cell** — cross-filters other visuals by its Row and Column (or by its filter target columns). Shift+click adds to the selection
- **Click a row or column label** — selects the whole row or column and fades the rest. Ctrl+click adds more
- **Right-click** — Power BI context menu, including drillthrough
- **Hover** — tooltip with Row, Column, values, Alert and Alert description
- **Alerts panel** — click an alert to scroll to its cell and flash it
- **Space + drag** — pan the grid
- Other visuals highlight the matrix: unmatched cells fade

---

## Common gotchas

- **No animations?** Animations need an alert value with an animation picked, the Animation field, or General → Default animation
- **Outlier markers or row-max outline don't show** — turn them on in [Features](#features-defaults) or the toolbar, and make sure a numeric measure is bound
- **Alert colours don't change the cell** — the colour row is empty by default; pick a colour to override the scale
- **Excel button says "Failed"** — hover it for the reason; usually downloads from custom visuals are turned off by your admin
- **Toolbar settings don't follow the format pane** — toolbar clicks override the format-pane values for that report, and later format-pane changes don't undo them; use the toolbar control again to change it back

---

## Tips

- Use **Fit to container** for small matrices so every column fits without scrolling
- **Cell value density** below 100 thins out labels on dense matrices while alert cells stay labelled
- Use a diverging scale (RdYlGn, Green → Red) for measures centred on a target
- Bind Revenue and Margin % together in Split layout and give Margin % its own scale

---

## Support

- **Email**: [support@danbistudio.com](mailto:support@danbistudio.com)
- **Website**: [danbistudio.com](https://danbistudio.com)
- **Response time**: within 2 business days

> Heatmap Matrix is free: every feature is included.
