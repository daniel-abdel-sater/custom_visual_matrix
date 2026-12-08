# DanBI Part-to-Whole — User Documentation

Version 1.1.1.0

## Contents

- [Quick start](#quick-start)
- [Glossary](#glossary)
- [What it does](#what-it-does)
- [Fields](#fields)
  - [Legend](#legend)
  - [Values](#values)
  - [Comparison](#comparison)
  - [Target](#target)
  - [Tooltips](#tooltips)
- [Sample data model](#sample-data-model)
- [Settings](#settings)
  - [Theme](#theme)
  - [Chart](#chart)
  - [Colors](#colors)
  - [Indicator](#indicator)
  - [Legend (table)](#legend-table)
  - [Bar labels](#bar-labels)
  - [Waffle](#waffle)
  - [Interaction](#interaction)
- [Common gotchas](#common-gotchas)
- [Tips](#tips)
- [Support](#support)

---

## Quick start

Three steps to a working visual. Everything else is optional and explained below.

1. Drag your **category column** (e.g. Region, Product, Channel) into the `Legend` field.
2. Drag your **value measure** (e.g. Revenue) into the `Values` field.
3. A donut appears with a legend table under it. To switch to a stacked bar or a waffle, go to Format pane → Chart → Chart type.

> Want "▲ 9.3% vs PY"? Add a measure to `Comparison`. Want progress toward a goal instead of a split? Leave `Legend` empty and add a `Target`.

---

## Glossary

| Term | Meaning |
|---|---|
| **Item** | One value of the Legend column: one donut slice, one bar segment, one block of waffle cells, one legend row |
| **Share** | An item's value divided by the total of all shown items |
| **Indicator** | The headline number: the total, or the sum of the selected items |
| **Legend table** | The legend with its columns: name, share bar, %, value, plus an optional total row |
| **Track** | The empty background ring, bar or cells behind the filled part, shown in target mode |
| **Cell** | One square of the waffle. With a 10 × 10 grid, 1 cell = 1% |

---

## What it does

- Shows how a total splits into parts as a **donut**, a **stacked bar** (horizontal or vertical) or a **waffle**. Switch the chart type in the format pane without rebinding fields.
- A **legend table** with share bars, %, values and a total row. It doubles as a selector: click a row to cross-filter.
- An **indicator** with the total and an optional change vs a comparison measure.
- **Target mode**: with no Legend, shows a single value as progress toward a target.
- Dark, Light and Transparent modes. Supports cross-filter, cross-highlight, tooltips, report-page tooltips, the right-click menu, keyboard navigation and high contrast.

---

## Fields

Bind these in the Visualizations pane. Required fields are marked ✅; everything else is optional.

### Legend

- **What it is**: the column that splits the total into items, giving one slice, segment or block of cells per value
- **Required**: ⚪ (without it, the visual shows one value, with progress toward a [Target](#target) if you bind one)
- **How to use**: drag a column, e.g. `Geo[Region]`. A measure doesn't work here.
- **Special treatment**: the visual queries up to 1,000 items. [Max items](#legend-table) keeps the largest 30 by default; set it to 0 to show all of them.

### Values

- **What it is**: the size of each item
- **Required**: ✅ (without it the visual shows a landing page)
- **How to use**: bind a numeric measure, e.g. `[Revenue]`
- **Special treatment**: items with a negative or blank value are skipped, and the legend notes how many were skipped. Items with a value of zero are dropped without a note. The measure's format string is used everywhere.

### Comparison

- **What it is**: a reference value, such as prior year, used for the change tag
- **Required**: ⚪
- **How to use**: bind a numeric measure, e.g. `[Revenue PY]`
- **Special treatment**: the indicator shows "▲ 9.3% vs PY" (green when up, red when down). Each item's tooltip also shows its own change.

### Target

- **What it is**: the goal for a single value
- **Required**: ⚪
- **How to use**: bind a numeric measure, e.g. `[Revenue Target]`
- **Special treatment**: used only when Legend is empty. The value fills that share of the track, and the label reads "· 88% of target".

### Tooltips

- **What it is**: extra fields shown on hover
- **Required**: ⚪
- **How to use**: bind any measures, e.g. `[Orders]`
- **Special treatment**: a report-page tooltip (Format → General → Tooltips) replaces the default tooltip

---

## Sample data model

The examples in this guide use:

```
┌──────────────┐        ┌────────────────────────┐
│ Geo          │ 1    * │ Sales                  │
│──────────────│────────│────────────────────────│
│ GeoKey       │        │ GeoKey                 │
│ Region       │        │ Date                   │
└──────────────┘        │ Amount                 │
                        └────────────────────────┘
```

```dax
Revenue        = SUM ( Sales[Amount] )
Revenue PY     = CALCULATE ( [Revenue], SAMEPERIODLASTYEAR ( 'Date'[Date] ) )
Revenue Target = 55000000
Orders         = COUNTROWS ( Sales )
```

Typical binding: Legend = `Geo[Region]`, Values = `[Revenue]`, Comparison = `[Revenue PY]`, Tooltips = `[Orders]`.

---

## Settings

> **Five settings you'll touch most**
> 1. [Chart › Chart type](#chart): Donut, Stacked bar or Waffle
> 2. [Chart › Chart size %](#chart): how much of the visual the chart takes; the legend gets the rest
> 3. [Legend (table) › Position](#legend-table): Bottom, Top, Left or Right
> 4. [Theme › Mode](#theme): Transparent, Dark or Light
> 5. [Legend (table) › Max items](#legend-table): how many items to show (0 = all)

Settings that don't apply to the current chart type or data are hidden. For example, Bar labels only appears for the stacked bar.

### Theme

| Setting | Default | What it does |
|---|---|---|
| Mode | Transparent | **Transparent** removes the visual's own background so it sits on your page design. **Dark** and **Light** draw a filled card |

### Chart

| Setting | Default | What it does |
|---|---|---|
| Chart type | Donut | Donut, Stacked bar or Waffle |
| Orientation | Horizontal | Stacked bar only. **Vertical** draws one column with 0% at the bottom, the scale on its left and the indicator beside it |
| Chart size % | 0 (auto) | The chart's share of the visual when the legend shows; the legend gets the rest. 70 = chart 70%, legend 30%. This sets the width for a Left or Right legend (Legend › Width % is then ignored) and the height for a Top or Bottom legend. 0 sizes the legend to fit its rows |
| Thickness | 46 donut / 44 bar | Ring width, bar height, or column width when vertical |
| Corner radius | 8 donut / 10 bar | Rounds the ends of slices and segments |
| Gap | 4 | Space between slices or segments (donut and bar) |
| Alignment | Middle donut and waffle / Start bar | Moves the chart within its area: Start, Middle or End |
| Inside labels | On | Bar only: shows % inside segments that are big enough |
| Color (no legend) | A theme colour | Fill when Legend is empty. By default it takes a colour from the report theme's palette, picked by the Values field's name, so it may not be the first theme colour |
| Track color | Follows Mode | Colour of the empty track in target mode |

### Colors

One colour picker per item. These default to the report theme's palette and only appear when Legend is bound.

### Indicator

| Setting | Default | What it does |
|---|---|---|
| Show | On | Shows the headline number. It sits in the donut hole, above a horizontal bar, beside a vertical bar, and beside a waffle (above it when the legend is Left or Right). In the donut it only shows when the hole is at least 60 px across. Below 160 × 120 px the indicator and legend are hidden |
| Value | Total | **Selection** sums only the clicked items and lists their names |
| Label | "Total {value field}" | Your own text instead of the default label |
| Show change | On | Shows "▲ x% {suffix}"; needs Comparison |
| Change suffix | vs PY | Text after the change % |
| Value / Label / Change text size | 52 / 15 / 15 | Font sizes; text shrinks to fit small spaces |

### Legend (table)

| Setting | Default | What it does |
|---|---|---|
| Show | On | Shows the legend table |
| Position | Bottom | Bottom, Top, Left or Right |
| Alignment | Middle (bar: Start) | Places the legend along its edge |
| Width % | 60 (bar: 100) | Legend width as % of the visual. Hidden for a Left or Right legend when Chart size % is set |
| Value | Column | **Inline** stacks the name, % and bar in one compact row |
| Share bar / Show % | On / On | Optional columns. A narrow legend hides the share bar first, then %, so names and values stay readable |
| Column headers / Total row | On / On | Column layout only. In a short legend that would otherwise scroll, the total row (then the headers) is hidden if that makes every row fit |
| Name header / Value header | Field names | Your own header text |
| Sort | Value (high to low) | Also Value (low to high) or Data order |
| Max items | 30 | Keeps the largest N items; 0 = all (up to 1,000) |
| Header / Name / % / Value text size | 12 / 17 / 15 / 18 | Font sizes |

### Bar labels

| Setting | Default | What it does |
|---|---|---|
| Inside label text size | 15 | Size of the % inside segments |
| Show scale | On | The "0%" and "100% · total" labels: under a horizontal bar, or to the left of a vertical column |
| Scale text size | 13 | Font size of the scale |

### Waffle

| Setting | Default | What it does |
|---|---|---|
| Columns / Rows | 10 / 10 | Grid size; 10 × 10 means 1 cell = 1% |
| Cell gap / Cell radius % | 6 / 6 | Spacing and rounding; a radius of 50 draws dots |
| Fill direction | Row by row | Also Column by column or Snake |
| Start corner | Top left | Or Bottom left |
| Show empty cells | On | Target mode: draws the unfilled cells |
| Cell caption / Caption text size | On / 13 | Shows "1 cell = 1% of Revenue" |

### Interaction

| Setting | Default | What it does |
|---|---|---|
| Dim opacity % | 28 | How faded the unselected slices, segments or cells are. Unselected legend rows always fade to 40% |
| Hover lift | On | Hovered slices, segments or cells move out slightly |

---

## Common gotchas

- **A measure in Legend shows the landing page.** Legend needs a column such as `Geo[Region]`, not `[Revenue]`.
- **The legend disappeared.** In a short visual with a Top or Bottom legend, there may not be room for even one row, so the visual shows the chart alone. Make the visual taller or move the legend to Left or Right.
- **The legend's Alignment does nothing.** It only has room to move when the legend is shorter than the visual. A legend that fills the height (and scrolls) is already at the top. In waffle mode, use the waffle's Alignment, not the bar's: Chart › Alignment and Legend (table) › Alignment both show the copy for the current chart type.
- **Some items are missing.** Max items keeps the largest 30; set it to 0 to show all. Negative and blank values are skipped (the legend notes how many).
- **Target does nothing.** Target is only used when Legend is empty.
- **The % column vanished.** In a narrow legend it is hidden automatically so the values aren't cut off. Widen the legend, or lower Chart size %.

---

## Tips

- With Chart size % set and the legend on Left or Right, the chart and legend split stays the same when you resize the visual.
- Combine Indicator › Value = Selection with the legend table: click a row, Ctrl+click more rows, and the headline shows the sum of the selected items. Click empty space to clear.
- Keyboard: Tab into the visual, use the arrow keys to move between items, Enter or Space to select, Shift+F10 to open the right-click menu, and Esc to clear.
- For a DanBI page card, turn the Power BI container background off and leave Theme › Mode on Transparent.
- Use Format → General → Title for a heading. The visual doesn't draw its own title.

---

## Support

- Email: support@danbistudio.com
- Website: https://danbistudio.com

DanBI Part-to-Whole is free: every feature is included, with no licence key.
