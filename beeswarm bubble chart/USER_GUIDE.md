# Beeswarm Chart — User Documentation

Category-grouped beeswarm scatter chart for Power BI. Each row (or column) is a category lane; bubbles inside it are individual items distributed along a numeric axis, sized by a measure, colored by an optional legend group. Includes a measure-driven reference line for variance analysis.

## Contents
- [Quick start](#quick-start)
- [Glossary](#glossary)
- [What it does](#what-it-does)
- [Fields](#fields)
  - [Y category](#y-category)
  - [Plotted value](#plotted-value)
  - [Legend](#legend)
  - [X value](#x-value)
  - [X axis min](#x-axis-min)
  - [X axis max](#x-axis-max)
  - [Bubble size](#bubble-size)
  - [Reference line value](#reference-line-value)
  - [Tooltips](#tooltips)
- [Sample data model](#sample-data-model)
- [Conditional formatting with DAX](#conditional-formatting-with-dax)
  - [How it works](#how-it-works)
  - [Bubble color rule](#bubble-color-rule)
- [Settings](#settings)
  - [General](#general)
  - [X axis](#x-axis-card)
  - [Y axis](#y-axis-card)
  - [Bubbles](#bubbles-card)
  - [Layout](#layout-card)
  - [Legend](#legend-card)
  - [Legend colors](#legend-colors-card)
  - [Pan & zoom](#pan--zoom)
  - [Scaling](#scaling-card)
- [Interactions](#interactions)
- [Accessibility](#accessibility)
- [Common gotchas](#common-gotchas)
- [Tips](#tips)
- [Support](#support)

---

## Quick start

1. Drop the visual onto your report and bind **Y category** to a grouping column (e.g., `Projects[ProjectName]`) and **Plotted value** to an item column (e.g., `Tasks[TaskID]`).
2. Bind **X value** to a column (number, date or text, e.g. `Tasks[ActualHours]`) and **Bubble size** to a numeric measure.
3. Optional: bind **Legend** to a categorical column for per-group colors. Right-click any bubble or lane label for drillthrough.

---

## Glossary

- **Lane** — one row (or column) per unique **Y category** value. Holds all bubbles whose category matches.
- **Bubble** — one rendered circle. Identity = **Y category × Plotted value × Legend** (when bound), else **Y category × Plotted value**.
- **Legend group** — a unique value of the **Legend** field. Each group gets its own color slot.
- **Reference line** — vertical (rows) or horizontal (columns) line at a fixed value, drawn perpendicular to the value axis.
- **FX** — rule-based conditional formatting. The lightning-bolt button on a color picker that lets you drive color from a DAX rule.
- **Orientation** — Rows (categories down the left, values along the bottom) or Columns (categories along the bottom, values up the left, axis flipped so high values sit at the top).

---

## What it does

- Plots N items per category lane, packed without overlap (beeswarm relaxation), at their X value.
- **Type-aware X axis** — bind a number, date, or text column. No aggregation menu, no "Sum of…" prefix.
- Sizes each bubble by a measure (sqrt-area scaling).
- Optionally colors bubbles by a legend group, with one persistent color slot per legend value.
- Draws a reference line at a fixed numeric value or measure-driven target.
- Cross-filters siblings on click; supports drillthrough at lane, bubble, and legend-group scopes.

> **Format strings everywhere.** Every bound column's data-model format string (currency, percent, date pattern, decimal precision) flows through to every display site: axis ticks, lane labels, legend names, tooltips, and screen-reader labels.

---

## Fields

### Y category

- **What it is**: the dimension that creates one lane per unique value
- **Required**: ✅
- **How to use**: drag from `Projects[ProjectName]`

### Plotted value

- **What it is**: the dimension that creates one bubble per unique value within each lane
- **Required**: ✅
- **How to use**: drag from `Tasks[TaskID]` (or any per-item identifier)

### Legend

- **What it is**: optional categorical column that color-codes bubbles
- **Required**: ⚪
- **How to use**: drag any text column from any related table — flat tables, star schemas, and snowflake schemas all work
- **Special treatment**:
  - When bound, the [Bubble color picker FX](#bubble-color-rule) is hidden — per-legend slot colors take over.
  - Each unique legend value is assigned a persistent color slot in [Legend colors](#legend-colors-card). New values get the next free slot; existing values keep theirs across data refreshes.

### X value

- **What it is**: position along the value axis. **Accepts any column type — number, date, or text.** No aggregation menu (no "Sum of…" / "First X" prefix).
- **Required**: ✅
- **How to use**: drag a column (number, date or text), e.g. `Tasks[ActualHours]`. **Not a measure**: X value is a grouping field, so a measure there returns no rows and the visual shows its "bind fields to get started" screen. The visual detects the column type at parse time and adapts:

  | Column type | Tick labels | Layout |
  |---|---|---|
  | Number | Numeric ticks (`niceStep` algorithm) | Bubbles spread along the data extent |
  | Date | Formatted dates per column format string (e.g. "MMM yyyy") | Bubbles spread along time |
  | Text | One tick per unique value in column sort order | Bubbles snap to ordinal positions |

- **Special treatment**:
  - The column's data-model format string ($, %, date, decimal precision) flows through to **every** display site — axis ticks, lane labels, legend, tooltip, screen-reader labels.
  - When X is text, [Reference line](#x-axis-card) is hidden and [X axis min](#x-axis-min) / [X axis max](#x-axis-max) are ignored (they're numeric/date concepts).
- **Example**: `Tasks[ActualHours]` (numeric column). Each bubble sits at its own row's value; no DAX needed.

### X axis min

- **What it is**: dynamic lower bound for the value axis (numeric or date)
- **Required**: ⚪
- **How to use**: bind a measure to make the axis adapt to filters. Used only when [X axis max](#x-axis-max) is also bound and min is smaller than max; otherwise the axis falls back to the data extent (with 5% padding).
- **Special treatment**: ignored when [X value](#x-value) is text — the axis spans the full ordinal range of categories.

### X axis max

- **What it is**: dynamic upper bound for the value axis (numeric or date)
- **Required**: ⚪
- **How to use**: bind a measure to make the axis adapt to filters. Used only together with [X axis min](#x-axis-min) (min smaller than max); otherwise the axis falls back to the data extent.
- **Special treatment**: ignored when [X value](#x-value) is text.

### Bubble size

- **What it is**: numeric measure controlling bubble area
- **Required**: ✅
- **How to use**: bind any positive numeric measure. Values are sqrt-scaled between [Bubbles](#bubbles-card) → Min size and Max size, on a scale that starts at 0 (or at the lowest value, if negative). A blank size counts as 1.
- **DAX example**:
  ```dax
  Planned Hours = SUM(Tasks[PlannedHours])
  ```

### Reference line value

- **What it is**: dynamic position for the reference line (numeric or date)
- **Required**: ⚪
- **How to use**: bind a measure (e.g., a target or average); leave unbound to use the static [X axis](#x-axis-card) → Reference value.
- **Special treatment**: hidden when [X value](#x-value) is text — a fixed reference position has no meaningful interpretation against ordinal categories. Also hidden when the value falls outside the visible axis range.
- **DAX example**:
  ```dax
  Avg Planned = AVERAGE(Tasks[PlannedHours])
  ```

### Tooltips

- **What it is**: additional rows shown when hovering a bubble
- **Required**: ⚪
- **How to use**: drop one or more measures into this field. Each row's value is rendered through its column's format string, so currency / percent / date types display correctly.

---

## Sample data model

The DAX examples below assume this schema:

```
┌──────────────────────┐         ┌──────────────────────┐
│ Projects             │         │ Tasks                │
├──────────────────────┤  1   *  ├──────────────────────┤
│ ProjectID    (PK)    │─────────│ TaskID       (PK)    │
│ ProjectName          │         │ ProjectID    (FK)    │
│ Region               │         │ Status               │
└──────────────────────┘         │ PlannedHours         │
                                 │ ActualHours          │
                                 │ CostVariance         │
                                 │ PlannedDate          │
                                 └──────────────────────┘
```

Measures used in this guide (X value takes a column, not one of these):

```dax
Actual Hours    = SUM(Tasks[ActualHours])
Planned Hours   = SUM(Tasks[PlannedHours])
Cost Variance   = SUM(Tasks[CostVariance])
Avg Planned     = AVERAGE(Tasks[PlannedHours])
```

Typical binding:

| Field                | Bound to                              |
|----------------------|---------------------------------------|
| Y category           | `Projects[ProjectName]`               |
| Plotted value        | `Tasks[TaskID]`                       |
| Legend               | `Tasks[Status]`                       |
| X value              | `Tasks[ActualHours]` (column)         |
| Bubble size          | `[Planned Hours]`                     |
| Reference line value | `[Avg Planned]`                       |

---

## Conditional formatting with DAX

> ⚠️ **Advanced — skip unless you want data-driven bubble colors.**
> Most reports either bind **Legend** (one color per group, no DAX) or use the constant **Bubbles → Color** picker. Reach for FX only when the color needs to depend on the value itself.

### How it works

1. The **Bubbles → Color** picker has a lightning-bolt button → **fx** → opens the rule editor.
2. Your DAX measure is evaluated **per bubble** (per `Plotted value` row, in the current filter context for that lane).
3. Return a **hex string** (e.g., `"#22c55e"`). Any non-hex string falls back to the constant color.
4. **Priority chain** (per bubble): FX rule output → Legend slot color (if Legend is bound) → constant **Bubbles → Color** → built-in default.
5. **FX is disabled when Legend is bound.** The slot-based per-legend colors own the fill in that case. Either unbind Legend, or set per-legend colors directly in [Legend colors](#legend-colors-card).

### Bubble color rule

Color a bubble red when its actual hours exceed planned, green otherwise:

```dax
Bubble Color =
VAR Actual  = [Actual Hours]
VAR Planned = [Planned Hours]
RETURN
    SWITCH(TRUE(),
        Actual > Planned * 1.10, "#dc2626",   // 10%+ over
        Actual > Planned,        "#f59e0b",   // any over
        "#22c55e"                              // on or under
    )
```

Apply via **Bubbles → Color** → fx → **Format style: Field value** → bind to `[Bubble Color]`.

> 💡 **Gotcha — "FX rule shows in the format pane but bubbles all use the same color."**
> Legend is bound. Unbind it (or accept the per-legend slot colors and remove the FX rule).

> 💡 **Gotcha — "Some bubbles ignore the rule and use the default color."**
> Your DAX returned a non-hex value (often blank, an aggregation error, or a localized number). Wrap the SWITCH with `IFERROR(..., "#888888")` while debugging to surface the fallback.

---

## Settings

> **Five settings you'll touch most**
>
> The format pane has 9 cards — most users only ever change these.
> 1. **General → Layout orientation** — Rows or Columns. Flips the whole chart with no rebinding.
> 2. **Bubbles → Min/Max size** — controls how dramatic the size dynamic range is.
> 3. **Layout → Auto-fit lane height** — turn off only when you need a fixed dashboard rhythm.
> 4. **Legend → Position** — Right (default) / Top / Bottom / Hidden.
> 5. **Scaling → Scale mode** — set to Fixed if Auto is making text too small on a tile.

### General

- **Theme** — Dark (default), Light, or Transparent. Transparent draws no background so the report page shows through (dark-mode text and lines). Independent of the report theme.
- **Layout orientation** — Rows (default) or Columns. Rows: categories on the left, values along the bottom. Columns: categories along the bottom, values on the left, axis inverted (top = high).

### X axis card

- **Title text** — overrides the auto-derived title (the bound X value column name).
- **Title color** — Default `#6b7280`.
- **Title font size (px)** — Default 11.
- **Show reference line** — Default ON.
- **Reference value** — fallback X position for the reference line when [Reference line value](#reference-line-value) is unbound. Default 0.
- **Reference line color** — Default `#94a3b8`.
- **Reference line thickness (px)** — Default 1.5.
- **Dashed style** — Default ON. OFF = solid line.
- **Axis color** — tick + axis line color. Default `#cfd4dc`.
- **Tick font size** — Default 10.

### Y axis card

- **Label font size (px)** — lane label size. Default 12.
- **Label color** — Default `#1f2937`.
- **Bold** — Default ON.

### Bubbles card

- **Min size (px)** — smallest bubble radius. Default 6.
- **Max size (px)** — largest bubble radius. Default 42.
- **Opacity (0–1)** — Default 0.78.
- **Color** — fill color when [Legend](#legend) is unbound. Default `#2563eb`. Supports FX (see [Conditional formatting with DAX](#conditional-formatting-with-dax)). Hidden when Legend is bound.

### Layout card

- **Auto-fit lane height** — Default ON. Lane height (rows) / strip width (columns) is computed from the bubble count and average diameter.
- **Manual lane height (px)** — Default 110. Visible only when Auto-fit is OFF.
- **Overlap repulsion (0–1)** — beeswarm separation strength. Default 0.7. Higher = bubbles push each other harder.
- **X-anchor strength (0–1)** — how strictly bubbles stay at their X data position. Default 0.85. Lower = more vertical scatter, higher = more horizontal accuracy.

### Legend card

- **Show legend** — Default ON.
- **Position** — Right (default) / Top / Bottom / Hidden.
- **Name font size (px)** — Default 12.
- **Count font size (px)** — bubble-per-group count. Default 11.
- **Swatch size (px)** — color preview square. Default 10.
- **Bold** — Default OFF.

### Legend colors card

Up to 20 per-legend-value color pickers. The card reveals one slot per active legend value (labeled with that value's name). Slot assignments persist inside the .pbix — adding a new legend value gives it the next free slot; existing values keep their slot across data refreshes.

- **Slot 0–19** — color picker per legend value. Default = the host palette color for that value.

> 💡 If you have more than 20 distinct legend values, the extras fall back to the host palette default. Reduce cardinality or split your data into multiple visuals.

### Pan & zoom

- **Drag to pan** — Default ON. Click-drag the plot to scroll; a 3px deadzone prevents accidental drags from blocking bubble clicks.
- **Wheel zoom** — Default ON. Ctrl/⌘ + wheel zooms toward the cursor; plain wheel pans vertically; Shift + wheel pans horizontally.
- **Max zoom level** — Default 10. Upper clamp for zoom factor.

> 💡 If you turn BOTH **Drag to pan** and **Wheel zoom** off, the plot exposes native scrollbars + a default cursor instead. Useful for purely keyboard / screen-reader users.

### Scaling card

- **Scale mode** — Auto (default) or Fixed. Auto: scale = `max(width, height) / Reference size`, clamped between Min and Max. Fixed: ignores container size.
- **Reference size (px)** — container size where Auto scale = 1.0. Default 1200.
- **Min scale** — Auto-mode lower clamp. Default 0.3.
- **Max scale** — Auto-mode upper clamp. Default 5.0.
- **Fixed scale** — Fixed-mode multiplier. Default 1.0.

---

## Interactions

| Gesture | Effect |
|---|---|
| Click bubble | Cross-filter siblings on the bubble's full identity (Y category × Plotted value × Legend if bound) |
| Click lane label | Cross-filter on the Y category only |
| Click legend item | Cross-filter on that legend group (its bubbles stay, other groups dim). Click again to clear |
| Right-click bubble | Drillthrough at the bubble's full scope |
| Right-click lane label | Drillthrough at the Y category scope |
| Right-click legend item | Drillthrough at the legend group scope |
| Hover bubble | Tooltip with formatted Y category, Plotted value, X value, size, legend, and any [Tooltips](#tooltips) rows |
| Drag inside plot | Pan the canvas (when [Drag to pan](#pan--zoom) is ON) |
| Ctrl/⌘ + wheel | Zoom anchored at cursor (when [Wheel zoom](#pan--zoom) is ON) |
| Plain wheel | Pan vertically; Shift+wheel pans horizontally |
| External cross-filter | Bubbles dim using highlight mode |

Empty click on the background or external slicer reset clears the selection.

---

## Accessibility

- **Keyboard navigation** — every bubble, lane label, and legend item is `tabindex=0` with `role="button"` and a screen-reader label (e.g., *"Foundations, T-1042, value 248 hours, size 200 hours, legend Active"*). Tab moves focus, **Enter** or **Space** activates.
- **Focus on a bubble shows its tooltip** so keyboard users get the same value reveal as mouse users.
- **Visible focus rings** use `:focus-visible` (keyboard-only — no noisy outlines on mouse click). Light and dark mode have their own outline colors.
- **High contrast** — both the modern `forced-colors` media query and the legacy `host.colorPalette.isHighContrast` class are wired. System palette colors (CanvasText, Highlight, GrayText) override themed colors.
- **Scrollbar fallback** — if [Drag to pan](#pan--zoom) and [Wheel zoom](#pan--zoom) are both OFF, the plot exposes native scrollbars so off-viewport content stays reachable.

---

## Common gotchas

- **"My X value column shows 'Sum of …' or 'First …' in the field well."** Not anymore — X value is a Grouping field, so no aggregation menu and no prefix. If you do see it, you're on an old version of the visual; reinstall.
- **"Reference line / X axis min / X axis max do nothing."** [X value](#x-value) is text. These three controls only apply to numeric or date X axes; for text X they're silently ignored because a fixed numeric reference has no meaningful interpretation against ordinal categories.
- **"My Legend column shows 'First Status' in the field well."** Not in this visual — the matrix dataView mapping treats Legend as a Grouping field, so no aggregation prefix is applied. If you do see it, double-check you bound to a categorical column, not a measure.
- **"Tick labels overlap."** Either lower [X axis → Tick font size](#x-axis-card), or widen the visual. The gutter is sized for the rendered widest label, but very narrow tiles run out of room.
- **"Text is tiny on a small dashboard tile."** Set [Scaling → Scale mode](#scaling-card) to Fixed and pick a fixed multiplier, or lower the Reference size so Auto reaches 1.0 sooner.
- **"Tooltip shows raw numbers without my $ / % / date format."** The visual reads the format string from the bound column. If it's missing, set it in PBI's "Data format" pane on that column — the visual will pick it up live.
- **"Can't reach a bubble that's outside the viewport."** Either enable [Drag to pan](#pan--zoom) or [Wheel zoom](#pan--zoom), or turn BOTH off and use the native scrollbars that appear.
- **"Lane heights look uneven."** That's [Auto-fit lane height](#layout-card). Lanes with more bubbles get more height. Switch to Manual and pick a fixed pixel value if you need a uniform rhythm.

---

## Tips

- Use a measure on [Reference line value](#reference-line-value) for a dynamic baseline (budget, target, average) instead of the static format-pane number.
- [Layout orientation = Columns](#general) flips the value axis so high values sit at the top — useful when comparing magnitudes (e.g., revenue per region).
- [Wheel zoom](#pan--zoom) is cursor-anchored. Hover over the area you care about before zooming in.
- The [X axis min](#x-axis-min) / [X axis max](#x-axis-max) measures let you drive the axis from a slicer or report parameter without editing the visual.
- [Theme](#general) is independent of the report theme — useful when the visual lives inside a dark app shell but the report uses the default theme.

---

## Support

- **Email**: support@danbistudio.com
- **Website**: https://danbistudio.com
- **Response time**: typically within 1–2 business days.

Beeswarm Chart is free with every feature up to 3 Y categories, 20 plotted values and 2 legend groups; above any of these the chart shows a "Free tier limit" overlay. Pro removes the limits.
