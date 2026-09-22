# Rich KPI Card — Landing Page Content

> Draft answers for the marketing/landing page. Edit freely.

---

## 1. Visual name + tagline (≤ 80 chars)

**Rich KPI Card** — One card. Every KPI signal you need, at a glance.

*(78 chars)*

Alternates:
- *The dashboard card Power BI's default Card should have been.* (60)
- *KPIs, gauges, trends, and alerts in a single executive-ready card.* (66)

---

## 2. Elevator pitch (2–3 sentences)

Rich KPI Card replaces the flat single-value card with a fully composable executive dashboard tile — hero KPI, target gauge, indicators, trend chart, status, alerts, and a mini data table, all in one visual. Drop in only the fields you need; sections appear and disappear automatically. Built for PMOs, finance teams, and operations leads who need to communicate the *whole* status of a KPI without stitching ten visuals together.

---

## 3. Category

**KPI** *(primary)* — also fits **Card**.

---

## 4. 3 problems with default Power BI this visual solves

1. **Flat cards waste space.** The native Card visual shows one number. Communicating context (target, trend, alerts, sub-metrics) means stacking 6–10 visuals and aligning them by hand every time the page resizes.
2. **No conditional structure.** Native cards can't grow or shrink based on which fields are bound — you either build for the maximal case and look empty, or build for the minimum and lose detail.
3. **No room for narrative.** Status, forecast confidence, alerts, and warnings have nowhere to live on a standard card, so dashboards either omit them or push them into tooltips users never open.

---

## 5. 3 things this visual delivers

1. **One tile, full story.** Title, hero KPI, gauge vs. target, 4 indicators, status pill, forecast band, progress bar, alerts/warnings panel, trend chart, and mini table — all in a single composable card.
2. **Drop-in modularity.** ~31 data role slots; bind only what you need and the card auto-rearranges. Every section is opt-in via the field well.
3. **Executive-grade design out of the box.** Container-aware auto-scaling, dark/light theme tokens, FX (conditional formatting) on every color, dynamic field labels — looks polished from the first drop.

---

## 6. 3-step "How it works"

1. **Drop in your fields.** Pick from 31 slots — KPI value, target, indicators, trend, alerts, table rows. Only bound sections render.
2. **Map your buckets.** Numbers go to measures, categories go to groupings. The card builds the layout automatically.
3. **Format to taste.** 14 format-pane cards control colors, sizes, gauges, panels, and the trend chart — with FX rules on every color picker.

---

## 7. Benefit bullets (4–6, short phrase each)

- 🎯 **One card replaces ten visuals** — KPI + gauge + trend + alerts in one tile
- 🧩 **Modular by design** — sections appear only when fields are bound
- 🎨 **FX on every color** — rule-based conditional formatting throughout
- 📐 **Auto-scaling** — looks right from a phone tile to a TV dashboard
- 🌗 **Dark / light themes** — respects report theme tokens automatically
- 📊 **Built-in trend chart** — multi-series mini line chart with legend toggle

---

## 8. Demo description (1–2 sentences)

A single card showing a project's headline KPI (e.g. *"Project Alpha — 78%"*) with a target gauge, four sub-metric indicators, a status pill, a sparkline trend, and a collapsible alerts panel — all responding live to slicers and cross-filters. Resize the visual and every element scales proportionally; toggle dark mode and the whole card re-themes instantly.

---

## 9. Real-world use case

**Construction PMO weekly status board.** Each card represents one project: hero KPI shows % complete, gauge compares actual vs. baseline, indicators show budget / schedule / safety / quality, alerts list overdue tasks, and the trend chart tracks weekly progress — replacing a 12-visual project dashboard with a single tile that scales to any number of projects.

Other strong fits: finance variance cards, manufacturing OEE tiles, sales pipeline status, IT incident severity boards.

---

## 10. Privacy

**No external service. No data leaves Power BI.**

The visual is fully sandboxed — no `WebAccess` privileges, no external JS, no analytics, no telemetry. All rendering is local; data stays inside the report's existing Power BI security boundary.
