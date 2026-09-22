# Swimlane Bubbles — Landing Page Content

## 1. Visual name + tagline

**Swimlane Bubbles**
*Beeswarm distribution across category lanes — spot variance at a glance.* (74 chars)

> Alternate taglines if you prefer a different angle:
> - *Bubbles in lanes — see distribution, variance, and outliers per category.* (74)
> - *Categorical beeswarm with reference-line analysis for Power BI.* (62)

---

## 2. Elevator pitch (2–3 sentences)

Swimlane Bubbles plots individual items as a beeswarm scatter inside per-category lanes (or columns), so you see the full distribution across every group on one screen — not just the average. Each bubble is sized by a measure, colored by an optional legend group, and positioned along a numeric axis with a reference line you can drive from a measure or a fixed value. Built for analysts and PMs who need to see *where every item lands* — not just rolled-up totals.

---

## 3. Category

**Comparison** *(primary)* — the visual's core job is comparing the distribution of items across multiple categories side-by-side.
*Secondary fit: KPI / Variance — anything where individual items deviate from a reference line.*

---

## 4. Three problems with default Power BI this visual solves

1. **Native scatter charts can't group by category lane.** Everything piles into a single plot; you can't compare distributions across categories without splitting into multiple visuals.
2. **Bar/column charts only show aggregates.** You see totals or averages — never the underlying spread of individual items, which is exactly where outliers and patterns hide.
3. **Variance/deviation analysis usually takes 3+ visuals stitched together** (bar + reference line + drill-through table). There's no single native view that shows distribution + reference + categorization in one frame.

---

## 5. Three things this visual delivers (the solution)

1. **Beeswarm scatter inside category swimlanes.** Every item is plotted as a separate bubble, intelligently scattered to avoid overlap, grouped under its parent category. Distribution patterns become obvious at first glance.
2. **Measure-driven reference line.** Bind a DAX measure (or set a static value) to anchor a reference line on the value axis — instantly see which items fall above/below target, and watch the line track live as filters change.
3. **Switchable rows ↔ columns orientation, with zoom and pan.** One click reorients categories from horizontal lanes to vertical strips. Dense data? Wheel-zoom into a region; drag to pan. Fits both wide dashboards and narrow tile layouts.

---

## 6. Three-step "How it works"

1. **Drop your fields.** Y category (e.g., `Project`), Plotted value (e.g., `Task ID`), X value (e.g., `Variance Days`), Bubble size (e.g., `Scope Hours`).
2. **Optional: bind Legend and Reference line.** Add a Status column to Legend for per-value coloring; bind an Average/Target measure to "Reference line value" to anchor the reference line dynamically.
3. **Format and orient.** Tweak bubble sizes, lane height, legend position, axis titles. Switch the layout between **Rows** and **Columns** in the General card to match your dashboard space.

---

## 7. Benefit bullets

- 🐝 **Beeswarm scatter** — every item visible, no overlap
- 🛣️ **Swimlanes per category** — distributions compared side by side
- 🎯 **Reference line from a measure or static value** — variance vs target at a glance
- 🔄 **Rows ↔ columns orientation toggle** — adapts to any dashboard layout
- 🎨 **Per-legend color pickers** — match your brand or status palette exactly
- 🔍 **Cross-filter on bubble, lane, or legend click** — slice the rest of your report
- 🔭 **Drag-to-pan + cursor-anchored zoom** — drill into dense regions
- 🌗 **Dark mode & theme-aware** — looks native in any report

---

## 8. Demo description (1–2 sentences)

Five horizontal swimlanes labelled `CWP-01` through `CWP-05`, each holding 10 colored bubbles distributed across a `−30 to +50` variance axis: yellow bubbles cluster on the early (left) side, red bubbles trail off to the late (right) side, blue bubbles sit close to the dashed reference line at zero. One glance tells you which packages are slipping and by how much.

---

## 9. Real-world use case

**Construction project management — IWP start-date variance vs CWP baseline.** A scheduler binds CWP IDs to Y category, individual IWP IDs to Plotted value, the IWP's start-date variance (in days) to the X axis, and Status (Early / On Time / Late) to Legend. Each CWP becomes a swimlane; each IWP a bubble. The reference line at `0` marks the planned baseline. The team immediately spots which packages have heavy late-start tails and drills into the specific IWPs causing the drift — without ever leaving the dashboard.

> Adapts equally well to: schedule variance, budget variance, KPI deviation across teams/regions, quality-control measurements per batch, employee performance distribution per department, sensor readings per site, A/B test result distributions per cohort.

---

## 10. Privacy

**No external services. No data ever leaves Power BI.**

- The visual runs entirely inside Power BI's sandboxed iframe.
- `capabilities.json` declares `"privileges": []` — zero network access requested.
- No telemetry, no analytics, no third-party scripts, no font CDN, no external image URLs.
- All rendering, layout computation, and interaction logic execute locally on the client.
- Selection / cross-filter / drillthrough use Power BI's native APIs only — selection identities are passed back to the host, not transmitted anywhere.

In short: your data stays in your tenant. The visual is a self-contained `.pbiviz` package with no network footprint.
