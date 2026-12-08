# Advanced Date Slicer — User Documentation

## Contents
- [Quick start](#quick-start)
- [Glossary](#glossary)
- [What it does](#what-it-does)
- [Fields](#fields)
  - [Date](#date)
  - [Default Selection](#default-selection)
  - [Week Start (Field)](#week-start-field)
  - [Custom Label](#custom-label)
  - [Bar Value](#bar-value)
- [Sample data model](#sample-data-model)
- [Conditional formatting with DAX](#conditional-formatting-with-dax)
- [Settings](#settings)
  - [Five settings you'll touch most](#five-settings-youll-touch-most)
  - [Container](#container)
  - [Header](#header)
  - [Range Readout](#range-readout)
  - [Track](#track)
  - [Thumbs](#thumbs)
  - [Tick Marks](#tick-marks)
  - [Axis Labels](#axis-labels)
  - [Tooltip](#tooltip)
  - [Predefined Selections](#predefined-selections)
  - [Granularity Control](#granularity-control)
  - [Behavior](#behavior)
  - [Scaling](#scaling)
- [Toolbar controls](#toolbar-controls)
- [Out-of-scope handling](#out-of-scope-handling)
- [Common gotchas](#common-gotchas)
- [Tips](#tips)
- [Support](#support)

---

## Quick start

1. Drag a Date column from your date dimension table to the **Date** field.
2. (Optional) Bind a measure such as `COUNTROWS(Sales)` to **Bar Value** to turn the track into a histogram.
3. Click any preset chip, drag the thumbs, or use the granularity buttons (Y/Q/M/W/D) to filter the page.

That's it — the slicer is now driving filters for every other visual on the page.

---

## Glossary

- **Bucket** — One slot on the track at the current granularity. At Day, one bucket = one day; at Month, one bucket = one calendar month. Selection always snaps to bucket boundaries.
- **Granularity** — The bucket size: Year / Quarter / Month / Week / Day. Switch via the in-visual Y/Q/M/W/D buttons.
- **Drill / Drill-down** — Switching to a finer granularity automatically scopes the track to your current selection. Year → Day re-bounds the track to that year's days.
- **Magnifier** — Hover popup that shows surrounding date cells; click any cell to set that date as the active thumb.
- **Preset chip** — Clickable shortcut row above the track (Today, This Week, YTD, Last 30 Days, etc.). Click an active chip again to revert.
- **Out-of-scope** — A selection (from a preset or Default Selection) that falls partly or fully outside the bound calendar data. See [Out-of-scope handling](#out-of-scope-handling).
- **Reference 'Today'** — Anchor used by rolling-window presets ("Today", "Last 7 Days", "YTD"). System Today (default) or Most Recent Date in Data.
- **FX** — Lightning-bolt button on a color picker that lets you drive that color from a DAX measure instead of a fixed value.

---

## What it does

- Two-thumb date range slider with drag, click-to-pick magnifier, and full keyboard navigation.
- Histogram bars across the track encoding a bound `Bar Value` measure (or a uniform band when unbound) — lit within the selection, dim outside.
- Granularity drill-down — Year, Quarter, Month, Week, Day on the fly, with auto-scope on each step finer.
- 21 toggleable preset chips (Today, YTD, Last 30 Days, This Quarter, etc.) plus configurable Reference 'Today' anchor.
- Three-mode out-of-scope handling for selections that fall partly or fully outside the bound calendar data.
- Wave shimmer animation across the lit bars (color, duration, opacity all configurable; FX-enabled for measure-driven coloring).
- Light / dark / transparent themes, container-aware scaling, and Windows high-contrast mode support.

---

## Fields

Bind a Date column to drive the slicer; the other roles are optional inputs that customize startup state, week boundaries, the on-screen caption, and the histogram bar heights.

### Date

- **What it is**: The single date column that drives the slider's bounds and ticks.
- **Required**: yes
- **How to use**: Drag a Date / DateTime column from your date dimension table (e.g. `Calendar[Date]`).
- **Special treatment**: Non-date columns are rejected at render time with a landing-page message. The slicer caches the **widest** range ever seen for the bound column so its own filter can't shrink the track on subsequent updates.

### Default Selection

- **What it is**: A measure or column whose **dates** define the startup selection range. The slicer takes `[min, max]` of the returned dates as the default range.
- **Required**: no
- **How to use**: Bind a calculated column or DAX measure that returns a Date for rows you want pre-selected, BLANK for the rest. Numeric flag-style measures (1/0) are also accepted — the slicer reads the underlying date for any row where the measure returns truthy / 1.
- **Special treatment**: The first time this field is bound in a session, its range is applied **live** — overriding any stale persisted filter from a prior save. After that, the saved filter wins until the user clicks Reset. If the resolved range falls outside the bound calendar data, the visual enters [out-of-scope mode](#out-of-scope-handling). If the field is bound but produces no dates at all, the slicer applies a logically unsatisfiable filter so sibling visuals show no rows — signaling intent.
- **DAX example (date-returning)**:
  ```dax
  DefaultRange =
  IF (
      Calendar[Date] >= DATE ( 2026, 1, 1 ) && Calendar[Date] <= TODAY (),
      Calendar[Date]
  )
  ```
- **DAX example (flag-style)**:
  ```dax
  IsDefault =
  IF (
      Calendar[Date] >= DATE ( 2026, 1, 1 ) && Calendar[Date] <= TODAY (),
      1, 0
  )
  ```

### Week Start (Field)

- **What it is**: A column or measure returning a day name (Monday, Tuesday, … Sunday). Overrides the Format-pane Week Starts On dropdown.
- **Required**: no
- **How to use**: Bind a config table column or a measure that returns the desired week-start name. Case-insensitive — `"mon"`, `"Monday"`, `"MONDAY"` all work.
- **Special treatment**: First non-blank value wins. Useful when the week-start convention is stored in a config table rather than hardcoded.

### Custom Label

- **What it is**: A column or measure returning text. The first non-blank string is shown as a small caption between the presets row and the track.
- **Required**: no
- **How to use**: Bind any column / measure. With a per-day calculated column the caption shows `first - last` across the selection; with a single-value measure it shows that value.
- **Special treatment**: Reactive to the slicer's selection — the value updates as the thumbs move. For per-row evaluation across the selection, prefer a **calculated column** over a measure (a measure inside the slicer's own visual evaluates in the slicer's filter context and tends to collapse to a single row's value).

### Bar Value

- **What it is**: A measure that drives the histogram bar heights along the track. One bar is rendered per granularity bucket.
- **Required**: no
- **How to use**: Bind a stable activity proxy that's meaningful at the day level — e.g. `COUNTROWS ( Sales )`, `DISTINCTCOUNT ( Sales[OrderID] )`. The slicer evaluates the measure per day and aggregates into each bucket.
- **Special treatment**: When unbound, every bar renders at uniform height as a flat band — the histogram still acts as a visual anchor for the selection. Use a stable measure that doesn't depend on what other visuals on the page are filtering by, otherwise bars redraw whenever the rest of the dashboard changes.

---

## Sample data model

```
┌─────────────────────────┐         ┌─────────────────────────┐
│ Calendar                │         │ Sales                   │
│   • Date         (Date) │ 1 ─── *│   • OrderDate    (Date) │
│   • Week_Number  (Int)  │         │   • Amount       ($)    │
│   • Week_Start   (Date) │         └─────────────────────────┘
│   • Week_End     (Date) │
└─────────────────────────┘
```

| Table | Key columns |
|---|---|
| `Calendar` | `Date`, `Week_Number`, `Week_Start`, `Week_End` |
| `Sales` | `OrderDate`, `Amount` |

Relationships: `Calendar[Date]` → `Sales[OrderDate]` (one-to-many).

```dax
DefaultRange =
IF (
    Calendar[Date] >= DATE ( YEAR ( TODAY () ), 1, 1 )
        && Calendar[Date] <= TODAY (),
    Calendar[Date]
)

ActivityCount = COUNTROWS ( Sales )

ShimmerColor =
SWITCH (
    TRUE (),
    [ActivityCount] > 1000, "#22c55e",
    [ActivityCount] > 500,  "#f59e0b",
                            "#ef4444"
)
```

Mental model: the slicer binds a single Date column from `Calendar`. Its filter propagates to every other visual on the page through the relationship.

---

## Conditional formatting with DAX

> ⚠️ **Advanced — skip unless you want data-driven colors.**

The **Animation Color** setting (Track card) is FX-enabled — click the lightning-bolt button next to its color picker to drive the wave-shimmer color from a DAX measure.

### How it works

The measure is evaluated **once per render** in the slicer's current filter context and must return a **hex string** like `"#22c55e"` (with the `#`). When the slicer's selection changes the upstream filter context, the shimmer color follows.

```dax
ShimmerByActivity =
SWITCH (
    TRUE (),
    [ActivityCount] > 1000, "#22c55e",   // green
    [ActivityCount] > 500,  "#f59e0b",   // amber
                            "#ef4444"    // red
)
```

Bind the measure to **Track → Animation Color** via the FX (lightning-bolt) button.

**Priority chain**: FX measure (when bound and returning a valid hex) → Animation Color picker → theme default. If the FX measure returns BLANK or an invalid string, the picker / theme value wins — so this is always safe to add.

---

## Settings

Each card listed below maps directly to a section in the Format pane.

### Five settings you'll touch most

1. **Container → Theme** (Dark / Light / Transparent) — sets the entire color palette in one move.
2. **Track → Track Height** — controls how tall the histogram bars grow.
3. **Behavior → Apply Filter On Release** — turn off if you want live filtering as you drag.
4. **Predefined Selections → per-preset toggles** — show only the chips your audience actually uses.
5. **Scaling → Scale Mode** — Auto for responsive containers, Fixed for an explicit multiplier.

### Container

- **Theme** — Dark, Light or Transparent (dark palette without the container, chip and granularity background fills). Default: Dark. Drives every color picker's fallback palette; user-customized colors persist across theme switches.
- **Background** — Shell background color. Default: theme-driven.
- **Border Color** — Outer hairline. Default: theme-driven.
- **Corner Radius** — Outer border radius (px). Default: 18.
- **Padding** — Inner padding (px). Default: 22.

### Header

- **Show** — Toggle the entire header row (label + scope + readout). Default: on.
- **Label Text** — Text on the left of the header. Default: `RANGE`.
- **Label Color** / **Label Font Size** — Color + size for the label. Defaults: theme-driven, 11 px.
- **Scope Label (auto if blank)** — Override the auto-computed scope (`· 2026`). Leave blank to compute from the bound column.
- **Scope Color** / **Scope Font Size** — Color + size for the scope. Defaults: theme-driven, 11 px.

### Range Readout

- **Show** — Toggle the start → end date readout. Default: on.
- **Date Format** — Auto / Short Date / Long Date / ISO. Default: Auto. Auto respects the bound column's native format string.
- **Date Value Color** / **Font Size** — Defaults: theme-driven, 13 px.
- **Separator Color** / **Font Size** — The `→` between dates. Defaults: theme-driven, 13 px.
- **Span Counter Color** / **Font Size** — The `· 87D` count to the right. Defaults: theme-driven, 12 px.

### Track

- **Track Color** — Empty track background. Default: theme-driven.
- **Fill Color** — Selected range fill. Default: theme-driven.
- **Fill Glow Color** / **Glow Size** — Outer glow on the fill. Defaults: theme-driven, 14 px.
- **Track Height** — Height of the bars area inside the track (px). Default: 50. The histogram bars grow up to this height; the thumb stem extends independently above and below.
- **Animation Color** — Color of the shimmer wave that sweeps across the lit bars. Supports FX (lightning bolt) for measure-driven coloring — see [Conditional formatting with DAX](#conditional-formatting-with-dax). Default: theme-driven white.
- **Animation Duration (s)** — How long one full left-to-right sweep takes. Default: 2.6. Lower is faster.
- **Animation Opacity (0-1)** — Peak opacity of the shimmer. Default: 0.7. Set to 0 to hide the shimmer without disabling the animation.

### Thumbs

- **Fill Color** / **Border Color** / **Glow Color** — Defaults: theme-driven.
- **Glow Size** — Outer halo size (px). Default: 18.
- **Size** — Knob radius (px). Default: 6.
- **Border Width** — Knob stroke (px). Default: 1.
- **Stem Height (px)** — Vertical extent of the thumb stem. Default: 70. The stem is independent of [Track Height](#track) so the knobs can sit above and below the bars area.

### Tick Marks

- **Show** — Toggle ticks on the track. Default: on.
- **Minor Color** / **Major Color** — Defaults: theme-driven.
- **Major Every (Nth)** — Every N-th tick is rendered taller. Default: 5.

### Axis Labels

- **Show** — Toggle date labels under the track. Default: on.
- **Color** / **Font Size** — Defaults: theme-driven, 10 px.

### Tooltip

- **Show** — Toggle the hover magnifier. Default: on.
- **Background** / **Border Color** / **Text Color** — Defaults: theme-driven.
- **Font Size** — Default: 11 px.
- **Magnifier Cells (3-10)** — Number of date cells shown side-by-side. Default: 5.

### Predefined Selections

- **Show Presets** — Master toggle for the chip row. Default: on.
- **Per-preset toggles** — Today, Yesterday, This Week, This Month, This Quarter, This Year, Last Week, Last Month, Last Quarter, Last Year, MTD, QTD, YTD, Last 7 / 14 / 30 / 60 / 90 Days, Last 3 / 6 / 12 Months. Defaults vary; the most common ones (Today, Yesterday, This Week, This Month, This Year, Last Week, Last Month, YTD, Last 7/14/30 Days) are on by default.
- **Week Starts On** — Sunday or Monday. Default: Monday. Overridden by the [Week Start (Field)](#week-start-field) data role when bound.
- **Reference 'Today'** — System Today or Most Recent Date in Data. Default: System Today.
- **Chip Background / Background (Active) / Border / Text / Text (Active) / Font Size** — Chip styling. Defaults: theme-driven, 10 px font.

### Granularity Control

- **Show** — Toggle the in-visual Y/Q/M/W/D segmented control. Default: on.
- **Position** — Left of header or Right of readout. Default: Left of Header.
- **Background / Background (Active) / Border / Text / Text (Active) / Glow Color** — Defaults: theme-driven.
- **Glow Size** — Active-segment outer glow (px). Default: 10.
- **Font Size** / **Segment Width** — Defaults: 11 px, 24 px.

### Behavior

- **Apply Filter On Release** — When on, the filter applies on `pointerup`. When off, applies live during drag (more re-query churn). Default: on.
- **Anchor Min To Data** — Use the earliest bound date as the slider's lower bound. Off → today minus one year. Default: on.
- **Anchor Max To Data** — Use the latest bound date as the upper bound. Off → system today. Default: on.
- **Selection Mode (Default)** — Range (two thumbs) or Single Value (one thumb). User overrides at runtime via the in-visual Mode toggle. Default: Range.
- **Granularity (Default)** — Day / Week / Month / Quarter / Year. User overrides at runtime via the Y/Q/M/W/D control. Default: Day.

### Scaling

- **Scale Mode** — Auto (container-relative) or Fixed (explicit multiplier). Default: Auto.
- **Reference Size (px)** — Container size where scale = 1.0. Smaller values make the visual scale up more aggressively on small containers. Default: 1200. *Auto mode only.*
- **Fixed Scale Value** — Explicit multiplier (clamped 0.5 – 4.0). Default: 1. *Fixed mode only.*
- **Min Scale** / **Max Scale** — Clamps for Auto mode. Defaults: 0.3, 5.0. *Auto mode only.*

---

## Toolbar controls

| Control | What it does |
|---|---|
| **Y / Q / M / W / D** | Switches granularity. Drilling from a coarser to a finer level (e.g. Year → Day) auto-captures the currently selected period as the new track bounds. Preserves out-of-scope, partial, and neutral state across the change. |
| **Reset** (↺) | **Left-click** — re-applies the current default. Priority chain: [Default Selection](#default-selection) (if bound) → published filter (the state captured the first time the report opened this session) → full data range. Always re-emits the filter so sibling visuals re-sync. A **"Reset to default"** toast confirms the action. **Right-click** — opens a context menu with two options: **Reset to default** (same as left-click) and **Reset to full range** (bypasses the priority chain and goes straight to the entire data range regardless of any Default Selection or published filter). Each option shows a confirming toast. |
| **Expand** (⤢) | Clears the drill range while keeping the current thumb positions — restores the full data range as the track bounds. Disabled when no drill is active. |
| **Mode** (○ / ◐─◐) | Toggles between single-value and range selection. Default comes from the Behavior card. With no real selection active, switching modes does **not** fabricate one — the visual stays in its "no selection" state. |

Clicking the **active preset chip** a second time deselects it and reverts to the previous selection (the range you had immediately before clicking the chip), or to the default if no prior selection exists.

The **track-hover magnifier** is more than a tooltip: hover anywhere on the track to see surrounding dates, then **click any cell** to set that date as the active thumb. No drag required.

---

## Out-of-scope handling

The slicer classifies every requested range against the bound calendar data and reacts in one of three ways:

- **INSIDE** — range fully overlaps the data → normal selection with thumbs and lit bars.
- **PARTIAL** — range partially overlaps → selection clamped to the data window. A red note `· N days outside data range` appears in the readout. The filter applied to sibling visuals is the user's natural (un-clamped) range.
- **OUTSIDE** — range fully before or fully after the data → no thumb selection. Thumbs blend into the track, no bars are lit, and the readout shows `Your selection is outside the scope of your calendar data` in red italic. The filter still applies the chosen period so sibling visuals see the user's intent.

Out-of-scope state is preserved across granularity, mode, and expand changes — switching from Year to Day on an outside selection does not silently snap the slicer back into the data window.

The state is exited automatically when the user drags a thumb, clicks a track cell, picks an in-data preset, or clicks Reset.

When **Default Selection** is bound but produces no dates at all, the slicer applies a logically unsatisfiable filter so sibling visuals show no rows — clearly signaling "no matching data".

---

## Common gotchas

- **"Default Selection isn't applying"** — The measure must return **dates** for the rows to include, BLANK for the rest. Numeric `1`/`0` is also accepted as a flag (the slicer reads the row's underlying date when the measure returns 1). If your measure has no matching rows the slicer enters [out-of-scope mode](#out-of-scope-handling) instead of selecting nothing — that's by design.
- **"My measure for Custom Label keeps showing the same value across all dates"** — A measure inside the slicer's own visual evaluates per-row in the slicer's filter context. Use a calculated **column** instead, or wrap MIN/MAX in `ALLSELECTED ( <other table> )` and bind the slicer to a separate Calendar table. See [Custom Label](#custom-label).
- **"My histogram bars redraw when I change other visuals"** — `Bar Value` evaluates against the page's current filter context. Use a stable activity proxy (e.g. `COUNTROWS ( Sales )` against an unfiltered fact table, or a measure with `ALLSELECTED` on the other dimensions) so the bars don't shift whenever a sibling visual re-filters.
- **"Reset doesn't go back to the original report state"** — Reset's priority chain is: [Default Selection](#default-selection) field → published filter → full range. If you have a Default Selection bound, Reset applies that. To reset to the report's published state, unbind Default Selection first. To jump straight to the full data range bypassing everything, **right-click the Reset button** and choose **Reset to full range**.
- **"MTD reverts to This Month at coarse granularity"** — Resolved automatically: at Month / Quarter / Year, several presets collapse to the same bucket selection. The slicer prefers the previously-clicked active preset so MTD stays MTD until you explicitly switch.
- **"The active preset chip won't deselect"** — Click it a second time. Toggling the active chip reverts to whatever you had selected immediately before clicking it.

---

## Tips

- **Precision selection**: hover the track → the magnifier follows your cursor → click any cell to set that date as the active thumb.
- **Drill-then-zoom**: select a year, switch granularity to Day. The slider re-bounds to that year's days. Use the Expand button to return to full data range while keeping your selection.
- **Chip-to-revert**: clicking the active preset chip a second time reverts to the previous selection (or the default if no prior selection exists).
- **Theme + custom colors**: the Theme dropdown sets the **fallback** palette. Any color picker you've explicitly set persists across theme switches, so you can build a partial light/dark variant.
- **Keyboard navigation**: tab to a thumb → arrow keys move it ±1 bucket (Shift+Arrow for ±7).
- **External cross-filter**: when another visual filters the page, this slicer's selection updates to reflect the active range automatically.
- **Stable bar measure**: bind `COUNTROWS ( Sales )` (or your activity-count of choice) to `Bar Value` so the histogram acts as an activity heatmap at every granularity.
- **High-contrast**: the slicer auto-detects Windows High Contrast mode (`forced-colors: active`) and adapts colors automatically — no setting required.

---

## Support

This visual is **free**. If you run into issues or have feature requests:

- **Email**: danielabdelsater@gmail.com
- **Documentation**: https://danbistudio.com/advanced-date-slicer/docs
- **Response time**: typically within 1–2 business days
