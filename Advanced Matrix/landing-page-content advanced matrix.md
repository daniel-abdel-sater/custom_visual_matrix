# HeatMap Matrix — Landing Page Content

Draft answers for the visual's landing page. Edit anything that doesn't match the branding direction.

---

## 1. Visual name + tagline (≤ 80 chars)

**HeatMap Matrix** — *A native-matrix replacement built for multi-measure storytelling.*

Alternates if "HeatMap Matrix" feels too generic:

- **Skyline Matrix** — *Multi-measure heatmap with built-in alerts and per-measure styling.*
- **Smart Matrix** — *Per-measure conditional formatting, alerts, and animated insights.*

---

## 2. Elevator pitch (2–3 sentences)

A high-performance matrix visual for Power BI that shows row × column × multiple-measure data with **independent conditional formatting per measure**, built-in alert/severity indicators, and a frozen Excel-style scroll layout. Designed for analysts and PMs who need to spot patterns and exceptions at a glance across hundreds of rows × columns × multiple KPIs — without the limitations of the native matrix. Every styling decision (color scales, thresholds, alert rules, animations) is data-driven via DAX, not buried in the format pane.

---

## 3. Category

**Matrix** (with Comparison + KPI overlap)

---

## 4. Three problems with default Power BI this visual solves

1. **Native conditional formatting is shallow per-measure.** Power BI's matrix lets you color one measure at a time, but it's painful to set up independent rules for 4+ measures in the same cell — and the FX UI doesn't compose across them. You end up with one measure colored and the rest plain.

2. **No first-class alert / severity system.** When a cell needs attention (critical late, threshold breach, anomaly), the native matrix has no way to flag it visually beyond color — no animated indicators, no badges, no "look at this" affordance. Authors hack it with icon measures and unicode characters.

3. **Frozen panes and large-dataset scrolling are clunky.** The native matrix's sticky headers stutter on scroll, search is non-existent, and there's no way to auto-focus to a cross-filtered row or column. Users get lost in big matrices.

---

## 5. Three things this visual delivers

1. **True per-measure conditional formatting** — each bound measure has its own independent DAX-driven background and text color rules (lightning-bolt FX), with no overwrites between measures. Rules are evaluated live and edits update instantly.

2. **Built-in alert + severity system** — bind a severity field and the matrix paints animated indicators (pulse, siren, radar ripple, glow) on flagged cells. Pair with an alert side panel that lists every flagged cell + reason, with one-click navigation.

3. **Frozen Excel-style layout with polished UX** — independent row + column scrollbars, frozen headers, smart search across both axes with auto-focus, smooth diagonal animation when the user re-sorts, and a fully-themed toolbar for sort / zoom / search / alerts.

---

## 6. How it works (3 steps)

1. **Drop your fields** — pick a Row dimension, a Column dimension, and one or more Value measures. Optional: bind Severity, Alert reason, Outlier flag, New flag, Animation type, or Tooltip extras.

2. **Pick your scales** — set a default color scale (Reds, Blues, Greens, Diverging, custom) or let each measure use its own. Drop DAX rules into the lightning-bolt FX for any measure that needs threshold-based coloring.

3. **Tune the experience** — adjust cell size, gap, font, severity slot colors + animations, frozen-pane behavior, and theme. Everything responds live.

---

## 7. Benefit bullets

- 🎨 **Per-measure conditional formatting** — independent DAX rules, no overwrites
- 🔔 **Built-in alerts** — animated severity indicators and a side panel
- 🧊 **Frozen Excel-style panes** — true row + column freeze, smooth scroll
- 🔍 **Smart search with auto-focus** — find any row or column instantly
- ✨ **Diagonal cascade animation** — polished feedback on sort / pivot
- 📊 **Multi-measure cells** — side-by-side or stacked, each independently styled
- 🌗 **Light + dark theming** — automatic via report theme or manual override
- ⚡ **GPU-accelerated** — handles tens of thousands of cells without stuttering

---

## 8. Demo description (1–2 sentences)

A construction PM looking at a HeatMap Matrix where rows are CWP codes, columns are months, and each cell shows Plan / Actual / Forecast side-by-side with a heat gradient — green for on-track, amber for at-risk, red for late, with critical items pulsing a soft siren animation. The user types "0421" in the search bar and the matrix smoothly auto-scrolls and highlights the matching row, while a side panel lists every late item across the project.

---

## 9. Real-world use case

**Construction / engineering project management** — track CWP (Construction Work Package) completion across months, with cell colors driven by % complete vs. plan, animated alerts on late milestones, and one-click drill-through to the underlying activities. The same pattern fits **sales pipeline tracking** (accounts × months × stage value), **operations dashboards** (sites × KPI × period), and **portfolio management** (initiatives × quarter × health score).

---

## 10. Privacy

**No external calls. No data leaves Power BI.** All rendering, color computation, search, and animation runs entirely in the visual's sandboxed iframe. No third-party services, no analytics, no telemetry, no network requests of any kind. Your data stays where Power BI puts it.

---

## Optional extras the user might want on the landing page

- **Browser/host requirements**: Power BI Desktop (latest) and Power BI Service. AppSource-ready.
- **Data limits**: up to 30,000 rows handled smoothly; tested with 50k.
- **Field-well slots**: Row, Column, Values (1–6 measures), Severity, Alert reason, Outlier flag, New flag, Animation type, Animation speed, Tooltips, Filter targets.
- **Themes**: respects PBI report theme; manual light/dark toggle in the toolbar.
- **Accessibility**: keyboard-navigable toolbar, ARIA labels, supports high-contrast mode.
