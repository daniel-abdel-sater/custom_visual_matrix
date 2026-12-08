# KPI Hub — User Guide

A single-card visual that combines a header bar, hero metrics, indicator chips, alert/warning panels, a line/bar chart, a progress bar, and a category table — all in one tile.

### Free vs Pro

- 🆓 **Free** — the core card: header bar, hero KPI, labels, description, indicators, alerts & warnings, and the progress bar. No license required.
- 🔒 **Pro** — the **Line/Bar Chart** and the **Table** (and all their format-pane settings). Unlock with a KPI Hub license ($1.35 / user / month).

Badges below mark each section. The free card works fully on its own; Pro features show a small unlock prompt in-canvas until licensed.

---

## Contents

- [Quick start](#quick-start)
- [Visual anatomy (overview)](#visual-anatomy-overview)
- [1. The Card](#1-the-card) 🆓 Free
- [2. Adding a Line Chart](#2-adding-a-line-chart) 🔒 Pro
- [3. Adding a Progress Bar](#3-adding-a-progress-bar) 🆓 Free
- [4. Adding a Table](#4-adding-a-table) 🔒 Pro
- [Common gotchas](#common-gotchas)
- [Tips](#tips)
- [Support](#support)

---

## Quick start

1. Drop the visual onto your report canvas.
2. Bind **Main Title** and **KPI Value** in the field well — the card renders immediately.
3. Add any of these to flesh out the card:
   - **Target Value** + **Target Goal** → progress bar appears 🆓
   - **Line Chart X-Axis** + **Line Chart Y-Axis** → chart appears 🔒 Pro
   - **Table Category** + **Table Values** → table appears 🔒 Pro

That's it — every other field is optional and the card hides empty regions automatically. Pro features (chart, table) render an unlock prompt until a license is entered.

---

## Visual anatomy (overview)

```
┌─────────────────────────────────────────────────────────────────────┐
│ HEADER BAR                                                          │
│ [Identifier]   Header Title              [Badge]   ●  Status        │
├─────────────────────────────────────────────────────────────────────┤
│ HERO                                                                │
│   Main Title                                                        │
│   1.2M                            ← KPI Value                       │
│   Label 1 │ Label 2                                                 │
│   Description                                                       │
│                                                                     │
│   INDICATORS                                                        │
│   [▲ Ind 1]  [▼ Ind 2]  [▲ Ind 3]  …       (× 10 slots)             │
│                                                                     │
│   ⚠ Alerts panel                ⚡ Warnings panel                   │
├─────────────────────────────────────────────────────────────────────┤
│ CHART                                          PROGRESS BAR         │
│ Line Chart Title                               Target Label         │
│ ┌──────────────────────────────┐               Target Value / Goal  │
│ │      ╱╲       ╱─╲            │               ████████░░░░░░       │
│ │  ───╱  ╲────╱   ╲──          │               ↑ marker             │
│ └──────────────────────────────┘                                    │
│ X: Line Chart X-Axis                                                │
│ Y: Line Y-Axis (×4) + Bar Y-Axis (×4)                               │
├─────────────────────────────────────────────────────────────────────┤
│ TABLE                                                               │
│ Table Category │ Value 1 │ Value 2 │ Value 3 │ …   (× 10 slots)     │
└─────────────────────────────────────────────────────────────────────┘
```

🆓 Header, Hero, Indicators, Alerts/Warnings, Progress Bar &nbsp;•&nbsp; 🔒 Chart, Table

### Matrix shape note

Under the hood, the visual uses a PBI matrix dataView:

- **Rows** = `Table Category` (your row dimension)
- **Columns** = `Line Chart X-Axis` (your date/time dimension)
- **Values** = every measure-typed field (KPI, indicators, Y-axis, table values, etc.)

Three read patterns:

- **Scalar fields** (KPI Value, Main Title, Indicators, Badge, Status, etc.) read the **grand total** — aggregated across all rows × all dates.
- **Chart Y values** read the **column subtotal** — aggregated across all rows, one value per date.
- **Table values** read the **row subtotal** — aggregated across all dates, one value per category.

Practical implication: if you bind both `Table Category` and `Line Chart X-Axis`, PBI cross-joins them. The visual handles aggregation automatically — your KPI never sums per-date or per-category, it always shows the overall total.

---

## 1. The Card

🆓 **Free** — included in every install, no license needed.

### Card anatomy

```
┌─────────────────────────────────────────────────────────────────────┐
│ [Identifier]   Header Title              [Badge]   ●  Status        │
├─────────────────────────────────────────────────────────────────────┤
│  Main Title                                                         │
│  1.2M           ← KPI Value                                         │
│  Label 1 │ Label 2                                                  │
│  Description                                                        │
│                                                                     │
│  [▲ Ind 1]  [▼ Ind 2]  [▲ Ind 3]  …       (Indicator Value × 10)    │
│                                                                     │
│  ⚠ Alerts panel                ⚡ Warnings panel                    │
└─────────────────────────────────────────────────────────────────────┘
```

---

### Card appearance — `Card Style` format card

Fields used: none (chrome only).

Settings (bulleted by group):

- **Alignment** — left / center / right (hero content)
- **Vertical Alignment** — Top (default) / Middle / Bottom. Moves the left block (title, KPI value, labels, description, indicator chips) up or down as one unit. The chart keeps its own column and full height. With no chart, the progress bar and table sit at the bottom of the card. When the card is too short for the choice, the block stays at the top so nothing overlaps. Stacked chart layout (chart below the KPI) leaves no spare height, so the setting has no effect there.
- **Background** — on-rest toggle + color, on-hover toggle + color
- **Color Mode** — Auto / Dark / Light / Transparent. Transparent removes the card background (rest and hover) so the report page shows through, and keeps the dark-theme text colours; borders, glow, chips and data colours stay. It overrides On Rest / On Hover Background.
- **Border** — radius, width (rest), width (hover), intensity (rest/hover), spread (rest/hover)
- **Position** — top / bottom / left / right / corner (which edge the hover hairline runs along)
- **Resting / Hover Color** — drives the card's gradient, hairline edge, and follow-glow
- **Gradient** — intensity (rest/hover), distance/width (rest/hover)
- **Glow** — intensity (rest/hover)

---

### Header bar — `Header` format card

Fields used:

- **Identifier** — small left-side text/icon (e.g. account ID, SKU)
- **Header Title** — main label of the card
- **Badge** — pill on the right (e.g. "NEW", category tag)
- **Status** — status text + dot indicator

Settings:

- **Per-element font size + color**: Identifier, Title, Badge (+ background), Status (+ indicator color)
- **Container padding** (top/right/bottom/left)
- **Per-element padding** (top/right/bottom/left for each of: Identifier, Title, Badge, Status)

---

### Hero — `Hero Content` format card

Fields used:

- **Main Title** — large title text under the header
- **KPI Value** — the big number
- **Label 1**, **Label 2** — two small labels under the KPI
- **Description** — multi-line text below the labels

Settings:

- **Per-element font size + color** — Main Title, KPI, Label 1, Label 2, Description
- **Display units** — Auto / None / Thousands (K) / Millions (M) / Billions (B) / Trillions (T) for KPI, Main Title, Label 1, Label 2
- **Per-element padding** (top/right/bottom/left)

---

### Indicators — `Indicators` format card

Field used:

- **Indicator Value × 10 slots** — each indicator is one measure (positive = up arrow, negative = down arrow)
  - **Number measures** (recommended) are formatted with the measure's format string, e.g. `0.0%`.
  - **Text measures** also work. A leading number is read for the direction: `+12.3%` → up, `▼ 4%` or `-0.8` → down (▲ ▼ ↑ ↓ + - give the sign, a `%` right after the number makes it a percent). The chip shows your text with the sign or arrow removed, since the chip draws its own arrow.
  - Text with no leading number (e.g. `n/a`, `Up 5%`) is shown as-is in a neutral chip, with no arrow.

Settings:

- **Configure Indicator** — "All Indicators" or a specific slot (1–10) to expose per-slot overrides
- **Color by Direction** — auto-color green (up) / red (down) / neutral (zero)
- **Arrow Style** — 37 styles: static glyphs (triangles, chevrons, arrows, carets, plus/minus, circles, stars, flags, check/cross, …), animated SVG variants, or None
- **Per-indicator**: font size, text color, label color, background, invert direction, show label, display units
- **Columns** — 1–10 (grid columns for chip layout)
- **Per-column width** — pin a specific column to N px (`0` = auto)
- **Row gap / Column gap** — spacing between chips
- **Fit to Column** — stretch chips to fill their column

---

### Alerts & Warnings — `Notifications` format card

Fields used:

- **Alerts** — measure returning alert text (or count)
- **Warnings** — measure returning warning text (or count)

Settings:

- **Alert indicator** — font size, count color, alert background, text color, panel bg, panel header, row label
- **Warning indicator** — same set of settings, separate values

---

### Zoom — `Behavior` format card

- **Zoom %** — single control; chrome (padding/icons/spacing) and text both scale together (25–400%)
- **Enable Scroll Snap** — snap to indicator/table rows when scrolling
- **Enable Snap Tolerance** + **Snap Tolerance (px)** — distance threshold before snap engages

---

## 2. Adding a Line Chart

🔒 **Pro** — requires a KPI Hub license. Until licensed, the chart region shows an unlock prompt and the `Chart` format card is hidden.

### Chart anatomy

```
┌─────────────────────────────────────────────────────────────────────┐
│ Line Chart Title                                                    │
│ ┌─────────────────────────────────────────────────────────────────┐ │
│ │ 1.5M ┤             ╱──╲                                         │ │
│ │      │      ╱╲   ╱     ╲     ── line series (Line Y-Axis × 4)   │ │
│ │ 1.0M ┤    ╱   ╲╱        ╲                                       │ │
│ │      │  ╱╱     ▓▓▓▓▓     ╲   ▓▓ bar series (Bar Y-Axis × 4)     │ │
│ │ 0.5M ┤▓▓▓▓▓                                                     │ │
│ │      └──────────────────────────────                            │ │
│ │       Jan   Feb   Mar   Apr      ← X-Axis (Line Chart X-Axis)   │ │
│ └─────────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────────┘
```

---

### Fields

- **Line Chart Title** — title rendered above the chart
- **Line Chart X-Axis** — date or category (max 1 column)
- **Line Chart Y-Axis × 4** — line series (one measure per series; per-series styling covers series 1–3)
- **Bar Chart Y-Axis × 4** — bar series (rendered alongside lines; per-series styling covers series 1–3)

> X and Y can be mixed: bind only lines, only bars, or both. The X-axis is shared.

---

### Title & axes — `Chart` format card

- **Title** — font size, color
- **Show X-Axis / Y-Axis** — independent toggles
- **Show X labels / Y labels** — independent toggles
- **X Label Size**, **Y Label Size**
- **Show Data Points** + **Point Radius** — dots at each (x, y)
- **Upper / Lower Radius** — corner radius of the top and bottom of each bar (per-bar overrides in Bar series settings)

---

### Line series settings

Per series (1–3, plus a global "All Series" mode):

- **Line Color**
- **Line Style** — solid / dashed / dotted
- **Area Opacity %** — fill below the line (0 = no fill)
- **Second Y-Axis** — toggle to plot this series on the secondary axis
- **Follow Glow Color** — sync the follow-glow underline to this series's color
- **Display Units** — Auto / None / K / M / B / T

---

### Bar series settings

Per bar series (1–3, plus global "All Bars"):

- **Bar Color**, **Bar Opacity %**, **Bar Width %**
- **Bar Type** — Clustered / Stacked / Mix
- **Mix Pattern** — when Bar Type = Mix, group sizes in bar order (e.g. `2 1 1` stacks bars 1–2 and keeps 3 and 4 side by side)
- **Upper Radius / Lower Radius** — top / bottom corner radius for this bar series
- **Category Space %**, **Bar Overlap %** — spacing when multiple bars share an X value
- **Secondary Y-Axis** + **Show Second Y-Axis Label / Line**
- **Follow Glow Color**
- **Display Units**

---

### Placement & animation

- **Placement** — Right of the card content / Below it
- **Chart Height (0 = fill)** — fixed px height, or 0 to fill the remaining vertical space
- **Horizontal / Vertical Spacing** — gap between chart and surrounding regions
- **Enable Drill** — allow drill-down via PBI's standard drill controls
- **Enable Animation** — toggle line draw / bar resize animation
- **Line Draw Speed**, **Line Erase Speed**, **Bar Resize Speed**

---

### Date formatting

The X-axis label respects the format string set in PBI's **Data format** dropdown on the X column:

- Standard tokens: `yyyy`, `yy`, `MMMM`, `MMM`, `MM`, `M`, `dd`, `d`, `HH`, `mm`, `ss`
- Backslash escape: `yyyy\-MM` renders as `2026-01` (the `\-` is a literal `-`)
- Quoted literal: `yyyy' Q'Q` renders as `2026 Q1`
- Single-letter .NET specs: `D`, `d`, `M`, `y`, `T`, `t`, etc. expand to their standard pattern

Dates with no Y values across any line/bar series are filtered automatically — no orphan ticks.

---

## 3. Adding a Progress Bar

🆓 **Free** — included in every install, no license needed.

### Progress bar anatomy

```
┌─────────────────────────────────────────────────────────────────────┐
│ Target Label                       Target Value / Target Goal       │
│ ┌─────────────────────────────────────────────────────────────────┐ │
│ │ █████████████████████░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░│ │
│ └─────────────────────────────────────────────────────────────────┘ │
│                                  ↑ marker (Target Marker vs goal)   │
└─────────────────────────────────────────────────────────────────────┘
```

---

### Fields

- **Target Label** — left-side label (e.g. "Sales YTD")
- **Target Value** — current value, drives the fill width
- **Target Goal** — full-bar reference (100% point)
- **Target Marker** — *optional* checkpoint value in the same units as Target Value / Goal (e.g. a pace-to-date or budget target). Draws a tick at `Target Marker / Target Goal` with the value as its label (e.g. `8.5M target`). No tick when unbound or blank.
- **Bar Color Gradient** — *optional* text measure listing color stops as `"#color|threshold, …, #color"`, thresholds in the same units as Target Goal (e.g. `"#ef4444|500000, #f59e0b|1000000, #22c55e"`)

> Fill percentage = `Target Value / Target Goal`, clamped to 0–100%. Marker position = `Target Marker / Target Goal`, clamped the same way.

---

### Settings — `Progress Bar` format card

- **Text** — Target Label font/color, Target Value font/color, Target Goal font/color
- **Display Units** — Auto / None / K / M / B / T for Target Goal and the Target Marker label
- **Bar** — Bar Color, Bar Background, **Smooth Blend** toggle (gradient interpolation when Bar Color Gradient is bound)
- **Marker** — Marker Font Size, Marker Color (the tick and its label). Shown only when **Target Marker** is bound.

---

## 4. Adding a Table

🔒 **Pro** — requires a KPI Hub license. Until licensed, the table region shows an unlock prompt and the `Table` format card is hidden.

### Table anatomy

```
┌─────────────────────────────────────────────────────────────────────┐
│ HEADER       │ Col 1     │ Col 2       │ Col 3       │   …          │
├──────────────┼───────────┼─────────────┼─────────────┼──────────────┤
│ Category A   │ $1,250    │ ████ 82%    │ ▲ +12.4     │   …          │
│ Category B   │ $980      │ ███  60%    │ ▼ -3.1      │   …          │
│ Category C   │ $440      │ ██   25%    │ ▲ +0.9      │   …          │
└──────────────┴───────────┴─────────────┴─────────────┴──────────────┘

Rows:   Table Category   (your row dimension)
Cols:   Table Values × 10 slots   (each can be Number, Bar, or Indicator)
```

---

### Fields

- **Table Category** — row dimension (max 1 grouping column)
- **Table Values × 10 slots** — measures rendered as columns (the order in the field well = the order of columns in the table)

> Rows where every value is blank are filtered automatically.

---

### Row appearance — `Table` format card

- **Row Background Color** + **Alt. Row Background Color** — even/odd striping (both support per-row FX)
- **Horizontal / Vertical Gridline Color** (both support per-row FX)
- **Row Gap** — space between rows
- **Space Inside Row** — vertical padding inside each row
- **Show Tooltips** — toggle row hover tooltips
- **Row Hover Glow** + **Glow Color** + **Hover Style** — Refined / Aurora / Terminal / Inline

> Card colors and table row colors are fully independent — FX on the card resting/hover color won't bleed into the table.

---

### Header

- **Configure Column** — "All Columns" or a specific column (1–3, where 1 is the category column) for per-column overrides
- **Alignment** — left / center / right
- **Header Font Size**, **Header Text Color**, **Header Background**
- **Per-column overrides (1–3)** — font size + text + background

---

### Category column

- **Category Alignment** — left / center / right (per-row override available)
- **Category Font Size**, **Category Color** (FX supported)
- **Category Background** (FX supported) + **Opacity %**, **Border Radius**, **Border Width**

---

### Values columns

- **Configure Value** — "All Values" or a specific slot (1–10) for per-column overrides
- **Values Alignment** — left / center / right
- **Switch Columns to Rows** — transpose the table (values stack vertically per category)
- **Per-column** (global default + slot 1–10):
  - Font size, text color (FX), background (FX), opacity %, border radius, border width
  - Display Units

---

### Value types

Per column (global + per-slot 1–10) — pick one of three types:

- **Number** — formatted value text (default)
- **Bar** — horizontal gradient bar with optional value + % text above
  - **Bar Max Value** (FX supported) — defines 100%
  - **Bar Color** (FX), **Track Color** (FX)
  - **Show Value**, **Value Size**, **% Size**
- **Indicator** — arrow chip with value
  - **Arrow Style** — 37 styles: static glyphs (triangles, chevrons, arrows, carets, plus/minus, circles, stars, flags, check/cross, …), animated SVG variants, or None
  - **Position** — left or right of value
  - **Invert Direction** — flip up/down logic (e.g. cost where lower is better)
  - **Indicator Color** (FX), **Show Value**, **Indicator Size**

---

### Subtotals (hidden)

This card never appears in the Format pane. The visual keeps the settings below on by itself.


- **Row Subtotals** — emit a grand-total row at the bottom (always required for matrix reads to work)
- **Per Row Level** — toggle per row hierarchy level (only relevant with multi-level categories)
- **Column Subtotals** — emit a grand-total column across dates
- **Per Column Level** — toggle per column hierarchy level
- **Level Subtotal** — master toggle

> Row Subtotals must stay **on** — the visual reads scalar KPIs and table values from the row subtotal node. Only a hand-edited report can turn it off, which blanks the KPI hero.

---

### Conditional formatting (FX)

Most table colors expose the lightning-bolt button for per-row conditional formatting. Bind a DAX measure that returns a hex color string, and the visual evaluates it per `Table Category` row.

**FX-enabled properties:**

- Row Background, Alt. Row Background, Gridline (H/V), Glow Color
- Category Color, Category Background
- Values Color (global + per-column 1–10)
- Values Background (global + per-column 1–10)
- Bar Color, Bar Track Color, Bar Max Value (global + per-column 1–10)
- Indicator Color (global + per-column 1–10)

**Example DAX measure** (returns red when sales drop below target, green otherwise):

```dax
Row Color =
VAR _Sales  = SELECTEDVALUE( YourTable[Sales] )
VAR _Target = [Target]
RETURN
    IF( _Sales < _Target, "#ef4444", "#22c55e" )
```

Then in the format pane: Table → Values Color → click the **fx** button → set "Format style" to "Field value" and pick `[Row Color]`.

---

## Common gotchas

- **Blank visual after binding only `Table Category`** — bind at least one measure too (e.g. `KPI Value` or `Table Values`). Categories alone don't show rows.
- **Cross-join confusion** — binding both `Table Category` AND `Line Chart X-Axis` creates a category × date matrix. The visual auto-aggregates; you don't need to write a SUMX.
- **KPI shows 0 / blank** — check that the report file has not set the hidden Row Subtotals setting to off. The visual reads scalar values from the row-subtotal node.
- **X-axis labels render as `2026\-01`** — that's the literal backslash in your format string. The visual now treats `\X` as escape; if you still see the slash, the column is type "Text" instead of "Date" — change it in the model.
- **FX color doesn't apply per row** — make sure `Table Category` is bound (the rule needs a row dimension to evaluate against).

---

## Tips

- Set `Zoom = 100` for crisp text; higher values upscale the entire card uniformly.
- Use `Configure Indicator` / `Configure Column` dropdowns to flip between "edit all" and "edit one slot" modes — the format pane reveals only the relevant controls.
- The Header bar hides itself when no Header/Identifier/Badge/Status fields are bound. Same for Alerts, Warnings, Progress Bar, Chart, Table — every region is opt-in by field binding.
- For dynamic chart colors per bar/line, use the per-series `Follow Glow Color` toggle so the chart tracks the card's resting color.
- Drillthrough and cross-filter work on both the table rows and chart points — no extra config required.

---

## Support

- **Email** — support@danbistudio.com
- **Pricing** — Free core card (header, hero, indicators, alerts/warnings, progress bar). The **Line/Bar Chart** and **Table** are Pro at **$1.35 / user / month** via the Microsoft Marketplace.
- **Unlock Pro** — install KPI Hub from the Visualizations pane → **⋯ → Get more visuals → Add** (so your subscription is detected), then paste your license key in **Format pane → License → License Key**. Sideloaded copies can't validate licensing.
- **Response time** — within 2 business days

---
