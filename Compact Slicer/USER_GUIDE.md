# Compact Slicer — User Documentation

## Contents

- [Quick start](#quick-start)
- [Glossary](#glossary)
- [What it does](#what-it-does)
- [Fields](#fields)
  - [Field](#field)
  - [Default Selection](#default-selection)
- [Sample data model](#sample-data-model)
- [Settings](#settings)
  - [Appearance](#appearance)
  - [Slicer mode](#slicer-mode)
  - [Operator pill](#operator-pill)
  - [Slider area](#slider-area)
  - [Track](#track)
  - [Thumbs](#thumbs)
  - [Ticks](#ticks)
  - [Text](#text)
  - [Scaling](#scaling)
- [Interaction](#interaction)
  - [Operators](#operators)
  - [Slider and inputs](#slider-and-inputs)
  - [Clear and reset menu](#clear-and-reset-menu)
- [Common gotchas](#common-gotchas)
- [Tips](#tips)
- [Support](#support)

---

## Quick start

Three steps to a working slicer. Everything else is optional and explained below.

1. Drag a **numeric or date column** (e.g. `Products[Unit Price]` or `Sales[Order Date]`) into the `Field` well.
2. Resize the visual to one row — the slicer is designed for a strip about 36 px high.
3. That's it: click the operator pill to pick **Between**, **Greater than**, **Less than** or **Equals**, then drag a thumb or type a value. The report filters as you go.

> Want the slicer to open on a sensible range (e.g. the last 30 days)? Add a measure to [Default Selection](#default-selection). No bookmarks or extra slicers are needed.

---

## Glossary

| Term | Meaning |
|---|---|
| **Operator pill** | The button on the left (e.g. `⇄ Between ⇅`). Click it to cycle through the operators |
| **Input** | A value box. Between shows two (lower and upper bound), every other operator shows one |
| **Track** | The thin line between the inputs; the active part is filled in the accent colour |
| **Thumb** | A small vertical handle on the track. Drag it to change a bound |
| **Ticks** | Small marks along the track. Ticks inside the selected range are highlighted |
| **Discrete mode** | When the column has 50 unique values or fewer, thumbs snap to those exact values and there is one tick per value |
| **Default Selection** | An optional measure that sets the range the slicer opens with and returns to on Reset to default |
| **Reset menu** | The three-button menu that replaces the × when you right-click it |

---

## What it does

- Filters a **numeric or date column** from one compact row: operator pill, input(s), dual-thumb slider and a clear button.
- Six operators: **Between**, **Greater than**, **Greater than or equal**, **Less than**, **Less than or equal**, **Equals**. On a date column they read **Between**, **After**, **On or after**, **Before**, **On or before**, **On**.
- **Live filtering**: the report updates while you drag or type (about 200 ms after the last change).
- **Default Selection** measure: open on a DAX-driven range and restore it from the reset menu.
- **Themes**: Auto (follows the report background), Dark, Light or Transparent, with a colour picker for every part.

---

## Fields

### Field

- **What it is**: the column the slicer filters. Its minimum and maximum set the ends of the track
- **Required**: ✅
- **How to use**: drag a numeric or date **column**, e.g. `Products[Unit Price]` or `Sales[Order Date]`. A measure can't be used here
- **Special treatment**: a text column shows "Bind a numeric or date field to filter by." Date columns get date inputs with a calendar picker and filter whole days. When you bind a different column, the old column's saved values are discarded

### Default Selection

- **What it is**: an optional measure that marks the range the slicer opens with
- **Required**: ⚪
- **How to use**: bind a measure that returns one of two shapes, evaluated per value of the Field:
  - **Flag**: `1` (or TRUE) for values to pre-select, `0` / blank otherwise. The slicer uses the smallest and largest flagged values
  - **Direct**: the field value itself for matching rows, blank otherwise. A measure that returns only 0 and 1 is read as Flag
- **Special treatment**: the lowest value becomes the lower bound and the highest the upper bound. The inputs and thumbs show this range while no filter is set, and **Reset to default** in the [reset menu](#clear-and-reset-menu) applies it as a Between filter. It is re-evaluated on every refresh, so relative-date measures stay current. A default outside the current data range is ignored
- **DAX example**: see [Sample data model](#sample-data-model) (`Default Last 30 Days`, `Default Mid Price`)

---

## Sample data model

The examples use one fact table and one product table:

```
┌──────────────────────┐        ┌──────────────────────┐
│ Sales                │        │ Products             │
│  Order Date (date)   │ *───1  │  Product             │
│  Product             │        │  Unit Price (number) │
│  Amount              │        │                      │
└──────────────────────┘        └──────────────────────┘
```

Flag pattern — pre-select the last 30 days on a date slicer (`Field` = `Sales[Order Date]`):

```dax
Default Last 30 Days =
IF ( MAX ( Sales[Order Date] ) >= TODAY () - 30, 1, 0 )
```

Direct pattern — pre-select prices from 20 to 80 on a numeric slicer (`Field` = `Products[Unit Price]`):

```dax
Default Mid Price =
VAR p = MAX ( Products[Unit Price] )
RETURN IF ( p >= 20 && p <= 80, p )
```

---

## Settings

> **Five settings you'll touch most**
>
> 1. **Slicer mode → Default operator**: the operator the slicer starts on.
> 2. **Slicer mode → Show …** toggles: hide operators your readers don't need.
> 3. **Appearance → Theme**: Auto, Dark, Light or Transparent.
> 4. **Appearance → Accent color**: the colour of the symbol, active track and ticks.
> 5. **Appearance → Size**: Default (36 px) or Compact (30 px).

The format pane has 9 cards, in this order. Every colour picker is empty by default, which means "follow the theme".

### Appearance

- **Size** — Default (36 px) or Compact (30 px). Default: Default (36 px)
- **Allow decimals** — numeric inputs accept decimals. Default: on. Off rounds typed values to whole numbers
- **Accent color** — symbol, active track, active ticks and hovered thumb. Default: the report theme's first data colour
- **Border color (rest)** — the slicer's outer border. The red ring for an invalid range always wins
- **Theme** — Auto (follow report), Dark, Light or Transparent. Default: Auto. Auto reads the report background; Transparent removes the slicer's backgrounds so it blends into the canvas

### Slicer mode

- **Default operator** — Between, Greater than, Greater than or equal, Less than, Less than or equal or Equals. Default: Between. Used on first load when nothing is saved yet
- **Show Between / Show Greater than / Show Greater than or equal / Show Less than / Show Less than or equal / Show Equals** — which operators the pill cycles through. Default: all on. The default operator always stays available, even if its toggle is off

### Operator pill

- **Background** — fill of the operator pill
- **Text color** — the operator name on the pill (e.g. "Between"). [Text → Operator label color](#text) overrides it when set

### Slider area

- **Background** — fill behind the inputs and the track. Default: transparent

### Track

- **Inactive color** — the unselected part of the track
- **Active fill color** — the selected part. Default: accent colour

### Thumbs

- **Color** — the thumbs at rest
- **Hover / active color** — while hovered or dragged. Default: accent colour

### Ticks

- **Inactive color** — ticks outside the selected range
- **Active color** — ticks inside it. Default: accent colour

### Text

- **Input value color** — the numbers or dates in the inputs
- **Operator label color** — the operator name on the pill (e.g. "Between"); wins over [Operator pill → Text color](#operator-pill)

### Scaling

- **Scale mode** — Auto or Fixed. Default: Auto. Auto scales padding, thumbs and icons with the visual's height
- **Reference height (px)** — Auto only. The height where scale = 1. Default: 36
- **Text scaling (0-100%)** — Auto only. 0 keeps text at its normal size, 100 scales it fully with the height. Default: 0
- **Min scale** / **Max scale** — Auto only. Limits for the scale. Defaults: 0.5 and 8
- **Fixed scale value** — Fixed only. One multiplier for everything (0.5 to 4). Default: 1

---

## Interaction

### Operators

- Click the operator pill (or focus it and press Enter or Space) to move to the next enabled operator.
- **Between** shows two inputs and two thumbs. Every other operator shows one input and one thumb.
- The track fill shows what's kept: between the thumbs for Between, right of the thumb for Greater than, left of it for Less than, none for Equals.

### Slider and inputs

- **Drag a thumb**, or **click the track** to jump the nearest thumb there. The filter applies when you let go.
- **Type in an input**; the report updates about 200 ms after you stop typing. Date inputs open the calendar picker.
- **Keyboard**: on a thumb, Arrow keys step and Home / End jump to the ends. In an input, Arrow Up / Down step; hold Shift for 10 steps.
- **Step size**: 1 day for dates; for numbers 10, 1 or 0.01 depending on the column's range. In [discrete mode](#glossary) every step is the next real value.
- In Between, if you set only one bound, the other uses the value its empty input shows: the Default Selection value when it lies inside the data, otherwise the column's min or max.
- If the lower bound of Between is above the upper bound, the slicer shows a red ring and sends no filter until you fix it.

### Clear and reset menu

- The **×** appears once a value is set. Click it to clear the filter.
- **Right-click the ×** to open the reset menu: three icon buttons, named on hover. **Reset values** clears, keeping the operator. **Reset to default** switches to Between and applies the [Default Selection](#default-selection) range (the hover text shows it); with no Default Selection bound it just clears the values. **Cancel** closes the menu. Esc or a click outside also closes it.

---

## Common gotchas

- **The Default Selection range isn't filtering the report.** It is shown, not applied. Drag, type, or choose **Reset to default** to apply it.
- **The track doesn't shrink when I filter.** By design: the track keeps the full range while your own filter is active, so you can widen it again. Filters from other visuals do refresh the range.
- **A text column shows a message instead of the slicer.** Only numeric and date columns are supported.
- **The slicer looks stretched in a tall tile.** Auto scaling grows the slicer with the tile height. Make the tile one row high or switch [Scaling](#scaling) to Fixed.
- **My saved values disappeared after rebinding.** Saved values belong to the column they were set on; a different column starts fresh.
- **The inputs don't show my currency or thousands separators.** Inputs show plain numbers; the column's format string isn't applied.
- **The range looks cut off on a very large column.** The slicer reads up to 30,000 distinct values of the Field.

---

## Tips

- Turn off the operators you don't need in [Slicer mode](#slicer-mode). A price slicer may only need Between and Less than.
- Use **Transparent** theme to place the slicer directly on a coloured header band.
- Pair a relative-date **Default Selection** measure with **Reset to default** to give readers a one-click "back to last 30 days".
- The slicer works with Power BI's **Sync slicers** pane and keeps its value when the report is saved.

---

## Support

- **Email**: [support@danbistudio.com](mailto:support@danbistudio.com)
- **Website**: [visuals.danbistudio.com](https://visuals.danbistudio.com/)
- **Response time**: within 2 business days

> Compact Slicer is free: every feature is included.
