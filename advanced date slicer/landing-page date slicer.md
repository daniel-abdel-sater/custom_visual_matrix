# Advanced Date Slicer — Landing Page Copy

## 1. Name + Tagline
**Advanced Date Slicer** — A date range slider with histogram, drill-down, presets, and click-to-pick magnifier.

## 2. Elevator Pitch
A themeable replacement for Power BI's native date slicer. Built for analysts who navigate long time spans and want to see activity volume at a glance. Drag the thumbs, click a preset, drill from year to day, hover the track to magnify nearby dates and click to pick — all without leaving the visual. A histogram across the track encodes any measure you bind, so the slider doubles as an activity heatmap. Selections that fall outside the bound calendar data are flagged and handled explicitly rather than silently clamped.

## 3. Category
**Slicer** (with Date as a primary axis)

## 4. Three Problems With the Default Power BI Date Slicer
1. **Imprecise drag** — at year-wide ranges, each day is a few pixels on the track, making single-day selection nearly impossible.
2. **No drill / zoom** — locked to one granularity; switching from "this year" to "the second week of March" means typing dates into a calendar popup.
3. **Static visual chrome** — limited theming, no dark mode, no per-region typography or color control, no animation, no preset chips, no activity context.

## 5. Three Things This Visual Delivers
1. **Histogram across the track + click-to-pick magnifier** — bars encode a bound measure (sales count, ticket volume, anything per-day) so you can see where the activity is. Hover any spot, click any cell.
2. **Granularity drill-down** (Y → Q → M → W → D) with auto-capture of the selected period and one-click reset / expand.
3. **21 presets + a Default Selection field** — Today, YTD, Last 30 Days, This Quarter, etc., toggleable per visual; an optional DAX measure binds the visual's startup range to your data and applies live the moment it's bound.

## 6. How It Works (3 Steps)
1. **Drop a Date column** into the field well. Optional: a `Bar Value` measure to drive the histogram, a Default Selection measure for the startup range, a Custom Label measure, a Week Start field.
2. **Pick a granularity** (Y/Q/M/W/D) using the in-visual segmented control.
3. **Drag the thumbs, click a preset chip, or hover the track and click a date in the magnifier** — the filter applies the moment you release.

## 7. Benefit Bullets
- **Histogram on the track** — bind any measure to see activity volume at every granularity
- **Hover-and-click precision** — magnifier follows the cursor, every cell is one click away from being the new boundary
- **Drill any preset deeper** without losing your reference period
- **Wave shimmer animation** sweeps across lit bars; tint via FX (DAX-driven)
- **Dark / Light themes** + per-region color and font controls (header, readout, presets, ticks, thumbs, glow, animation)
- **21 toggleable presets** + a default-range measure that applies live the first time it's bound
- **Out-of-scope handling** — partial selections show how many days fall outside data; fully-outside selections are flagged explicitly rather than silently clamped
- **Container-aware scaling** — toolbar, fonts, and thumbs all grow proportionally with the visual

## 8. Demo Description
A horizontal track with a histogram of bars stretches across two thumbs. Bars within the selected range light up, the rest dim. A wave shimmer pulses left-to-right across the lit bars. The user hovers the track — a magnifier slides above the cursor showing five surrounding dates with the active one boxed. They click "MAR 22" and the active thumb snaps there; the page filters update instantly. Presets like "Last 30 Days" and "YTD" sit above the track as click-to-toggle chips.

## 9. Real-World Use Case
**Project tracking.** A construction PM views a 3-year roadmap. The histogram shows ticket-creation volume per day, with peaks during the design and commissioning phases. The PM clicks "This Quarter" to brief the steering committee, then drills into "Week" granularity and drags the thumbs around a peak to isolate a specific milestone window for variance analysis — all without leaving the dashboard or opening a calendar popup.

## 10. Privacy
**No external services. No data leaves Power BI.** The visual reads only the bound Date column (plus the optional Default Selection, Week Start, Custom Label, and Bar Value fields). All computation runs inside the Power BI sandbox; no network calls, no telemetry, no third-party scripts. Filter application uses Power BI's standard `applyJsonFilter` API — same channel as native slicers.

---

## Pricing

### Free
This visual is **free**. Single tier — every feature listed above is included with no paywall, no license key, no usage limits, no time-bombed trial. Drop it into any Power BI report and use it.

---

## Contact

- **Email**: danielabdelsater@gmail.com
- **Response time**: typically within 1–2 business days
