# Rich KPI Card — Walkthrough storyboard

Companion to `walkthrough.html` (open it by double-click; it autoplays and loops).

- **Format**: 16:9, 1280 × 720 design size, scaled to fit the window
- **Runtime**: **148 s (2:28)**, 14 scenes, then it loops
- **Look**:
  - DanBI house style: dark navy stage `#020617`, slow blue / green glows, faint 40 px grid
  - The visual itself drawn with its real tokens (`style/visual.less`, `src/themeTokens.ts`): card surface `#0f1620 → #0a1118`, resting / hover colour `#2dd4bf`, KPI text `#f1f5f9`, up `#4ade80`, down `#ef4444`, label blue `#60a5fa`, progress `#3b82f6` with the `#f97316` marker, alerts `#f87171`, warnings `#fbbf24`, Segoe UI
- **Layout**: caption column on the left (eyebrow, headline, one supporting line), a mock Power BI window on the right (the card on its canvas, plus a Build / Format pane or another visual)
- **Motion**: transform and opacity only (Web Animations API). Moves use `cubic-bezier(0.2, 0.8, 0.2, 1)`; the card's hover lift is the visual's 200 ms ease; the scroll-snap move keeps its ease-out cubic. The chart line draws with a transform-only wipe (no stroke animation). With *prefers-reduced-motion* every move becomes a short cross-fade
- **Narrative arc**: hook (a KPI story spread over seven visuals → one tile) → the basics (quick start, header and hero, indicators) → the story features (alerts, progress, chart) → depth (table, row hover) → the report context (filtering, drillthrough, tooltips) → style and scale → brand close
- **Sample data**: the project's own sample model (`sample-data/SalesData.csv` + `DAX_Measures.dax`, table "Sales"): FY25 Q3 Enterprise Quota — EMEA, REP-087, On Track, Closed Won YTD €1.25M against a €1.73M quota (72 %), London, UK / Enterprise SaaS, the sample description, alert "Budget exceeded by €45K", two warnings, monthly Closed Won and deal counts Apr–Sep 2025, and the three Departments (Open Pipeline, Closed Won YTD, At-Risk Deals). Two tweaks so the header fits a 490 px tile without truncating: Header Title "W. Europe" (sample: "Western Europe") and the badge measure named "Confidence" (sample: "Forecast Confidence"). The fourth indicator (At-Risk, −€340K), the Deals and vs Prior Month table columns and the "Deals by Country" visual are derived from the same CSV or invented for the demo.

## Claims

- **Source of truth**: USER_GUIDE.md. Setting names are copied from `src/settings.ts`, field-well names from `capabilities.json`. The "37 arrow styles" count comes from `settings.ts` (`ARROW_STYLE_ITEMS`, None included); USER_GUIDE only says "Triangles / Carets / Chevrons / Filled SVG variants"
- **Left out on purpose** (the exclusion list, passed to the verifier with `--forbid`):
  - AppSource / Microsoft Marketplace availability: the Pro offer is not live (`src/license.ts`: stub verifier, empty `PLAN_IDS`, placeholder Marketplace URL, "until the AppSource offer is live")
  - Pro pricing ($1.35 / user / month) and the unlock flow (Get more visuals, License Key): both depend on that unpublished offer. The chart, table and row-hover scenes are tagged "Pro" (true per USER_GUIDE) with no price or purchase path
  - Conditional formatting (fx) on table colours: not confirmed in Power BI Desktop (skill default; per-row fx on a matrix dataView is officially unsupported, and nothing in the project records a Desktop test)
  - Features only in stale notes, not in USER_GUIDE: a gauge and a forecast band (PROJECT_MAP / landing-page draft; the renderer draws the KPI as plain text), multi-card layout (`.claude/CLAUDE.md`, "Future")
  - The Subtotals card (documented in USER_GUIDE, but `settings.ts` always hides it)
  - The name "KPI Hub" (`pbiviz.json` display name and the USER_GUIDE title): the brief names the product "Rich KPI Card", so the video never shows the other name
  - Performance numbers (none measured)

---

## Scenes

### 01 · Hook: seven visuals, one card — 10.0 s (0:00–0:10)

- **On screen**: seven plain tiles on the canvas (Card, Text box, Multi-row card, Line chart, Text box, Shape, Table) tagged "7 visuals for one KPI". They fold into the centre and the fully bound Rich KPI Card rises in their place; a spotlight then tours its regions.
- **Caption**: *Power BI custom visual* / **One card. The whole KPI story.** / Header, KPI, indicators, alerts, progress, a chart and a table in one tile, instead of a stack of visuals.
- **Voice-over**: "A KPI story in Power BI usually means a stack of visuals lined up by hand. Rich KPI Card puts it in one tile."
- **Beats**:
  - 0.1 s: the tiles rise in, 60 ms stagger; 0.9 s: tag "7 visuals for one KPI"
  - 2.3 s: tag out; the tiles slide to the centre, shrink and fade (650 ms, 40 ms stagger)
  - 2.8 s: the card rises in top to bottom: header, hero, chips pop, the chart line draws while its bars grow, the progress bar fills, table rows rise
  - 4.2 / 4.95 / 5.7 / 6.45 / 7.2 / 7.95 s: spotlight walks Header bar → Hero KPI → Indicators → Line and bar chart → Progress bar → Table
  - 8.8 s: spotlight out; hold

### 02 · Quick start — 11.0 s (0:10–0:21)

- **On screen**: the visual's own no-data preview (every region filled with its field name, "◌ Preview" chip) and the Build pane.
- **Caption**: *Quick start* / **Two fields. A working card.** / Bind Main Title and KPI Value and the card renders. Until then, a preview shows where every field goes.
- **Voice-over**: "Drop it on the page and a preview shows where everything goes. Bind a title and a KPI, and you're live."
- **Beats**:
  - 0.8 s: spotlight on the preview chip, "Preview: every field in place"; 2.3 s: out
  - 2.6–4.1 s: drag **Main Title** into Main Title. The preview regions fade out where they were; the title slides to the top and becomes "FY25 Q3 Enterprise Quota — EMEA"
  - 4.8–6.3 s: drag **KPI Value** into KPI Value; "€1.25M" pops in
  - 6.8 s: cursor parks; hold

### 03 · Header bar, labels and description — 11.0 s (0:21–0:32)

- **On screen**: the minimal card; Build pane with Identifier, Header Title, Badge, Status, Label 1, Label 2, Description.
- **Caption**: *Header and hero* / **Context around the number.** / Identifier, header title, badge and status up top; two labels and a description under the KPI.
- **Voice-over**: "Give the number its context: who, where, how confident, and a line of explanation."
- **Beats**:
  - 0.6–2.1 s: drag **Status** into Status; the header bar slides in with "● On Track" and the hero moves down
  - 2.4 / 2.75 / 3.1 s: Identifier, Header Title and Badge fill: "REP-087 | W. Europe … Confidence: Medium"
  - 3.8–5.3 s: drag **Label 1**: "London, UK"; 5.6 s: Label 2 "Enterprise SaaS"; 5.95 s: the Description
  - 6.9 s: spotlight "Header bar"; 8.1 s: "Labels and description"; 9.6 s: out

### 04 · Indicators — 12.0 s (0:32–0:44)

- **On screen**: the card; Build pane, then Format → Indicators.
- **Caption**: *Indicators* / **Direction at a glance.** / Up to 10 indicator chips, coloured by direction, with 37 arrow styles including animated ones.
- **Voice-over**: "Add up to ten indicators. Each one picks its arrow and colour from its sign."
- **Beats**:
  - 0.4 s: four measures highlight in the Data list (multi-select)
  - 0.6–2.1 s: drag them into **Indicator Value**; chips pop in two columns, 70 ms apart: vs Last Qtr ▲ €127K, vs Forecast ▲ €267K, Close Slip ▼ 15d, At-Risk ▼ €340K
  - 2.9 s: Format tab; 3.4 s: cursor to Arrow Style
  - 4.0–7.0 s: Arrow Style steps through Chevrons, Arrows, Solid Arrow (anim), Trend Arrow (anim), Glow Trend (anim), one every 0.75 s; the note counts "4 / 5 / 26 / 32 / 33 of 37 styles"
  - 8.8 s: **Color by Direction** off: plain chips, no arrows; 10.3 s: back on

### 05 · Alerts and warnings — 10.0 s (0:44–0:54)

- **On screen**: the card; Build pane with Alerts and Warnings.
- **Caption**: *Alerts and warnings* / **Flag what needs attention.** / Bind alert and warning text: counts appear in the header, and a click opens the full list.
- **Voice-over**: "Alerts and warnings sit in the header as counts. One click opens the list."
- **Beats**:
  - 0.6–2.1 s: drag **Alert Text** into Alerts: a red "1 Alert" chip pops into the header; 2.45 s: Warnings fills: a yellow "2 Warnings" chip (if the header gets tight, the visual's own rule hides the chip labels first)
  - 3.3 s: cursor to the warnings chip; 3.7 s: the card lifts with its hover glow; 3.9 s: click. The body cross-fades (900 ms) to the panel: "‹ Back · Warnings 2" and the two items
  - 6.5 s: cursor to Back; 7.1 s: click, the card body fades back
  - 8.3 s: cursor leaves, the glow fades

### 06 · Progress bar — 10.0 s (0:54–1:04)

- **On screen**: the card; Build pane, then Format → Progress Bar.
- **Caption**: *Progress bar* / **Progress toward the goal.** / Target value against goal, with colour stops from a measure and a Smooth Blend toggle.
- **Voice-over**: "Bind a target and a goal for a progress bar. A colour-stop measure turns it red, amber or green."
- **Beats**:
  - 0.6–2.1 s: drag **Target Value**; Target Goal and Target Label fill; the bar rises in and fills to 72 % ("Quota Attainment · 72% of €1.73M", marker "80% target")
  - 3.4–4.9 s: drag **Bar Color Stops** into Bar Color Gradient: the fill cross-fades to red / orange / green bands
  - 5.8 s: Format tab; 6.9 s: **Smooth Blend** on: the bands blend

### 07 · Line and bar chart (Pro) — 12.0 s (1:04–1:16)

- **On screen**: the card; Build pane with Line Chart Title and Line Chart X-Axis = Month already bound.
- **Caption**: *Line and bar chart · Pro* / **The trend beside the number.** / Up to 4 line and 4 bar series on a shared X-axis, with a second Y-axis, a legend and a hover crosshair.
- **Voice-over**: "Add the trend right beside the KPI: lines, bars, or both on a shared axis."
- **Beats**:
  - 0.6–2.1 s: drag **Closed Won** into Line Chart Y-Axis. The hero column narrows, the chart column opens ("VALUE OVER TIME") and the line draws in with its glow and end point
  - 3.2–4.7 s: drag **Deals** into Bar Chart Y-Axis: bars grow from the baseline, the legend appears (■ Deals ● Closed Won), the line redraws over them
  - 5.6 s: cursor to August; 6.0 s: card hover; 6.3 s: crosshair, highlight dot and tooltip (Month Aug 2025 · Closed Won €1.15M · Deals 27)
  - 8.2 s: slide to September; 8.7 s: tooltip updates (€1.25M · 23); 10.3 s: out

### 08 · Legend and placement (Pro) — 10.0 s (1:16–1:26)

- **On screen**: the card with the combo chart; Format → Chart.
- **Caption**: *Chart layout · Pro* / **Beside the KPI, or below it.** / Click the legend to hide a series. Placement puts the chart right of the KPI or under the progress bar.
- **Voice-over**: "Hide a series from the legend, and move the chart under the progress bar when the tile is narrow."
- **Beats**:
  - 0.8 s: cursor to "Deals" in the legend (1.2 s: card hover); 1.45 s: click: the bars drop away, the legend item dims to 35 %, the line redraws; 3.0 s: click again, they grow back
  - 4.3 s: cursor to Placement; 4.9 s: **Below**: the chart leaves the right column and redraws under the progress bar at full width; the hero widens
  - 7.4 s: back to **Right**

### 09 · Table and value types (Pro) — 12.0 s (1:26–1:38)

- **On screen**: the card (chart on the right); Build pane, then Format → Table.
- **Caption**: *Table · Pro* / **A breakdown inside the card.** / Up to 10 value columns per category. Show each one as a number, a bar or an indicator.
- **Voice-over**: "Break the KPI down by category, and pick how each column reads: a number, a bar, or an indicator."
- **Beats**:
  - 0.6–2.1 s: drag **Department** into Table Category (nothing yet: rows need a measure too)
  - 2.3 s: three measures highlight; 2.5–4.0 s: drag into **Table Values**; the table rises in row by row (Open Pipeline, Closed Won YTD, At-Risk Deals × Amount, Deals, vs Prior Month)
  - 4.9 s: Format tab; 5.6 s: Configure Value → Deals (Value Type shows "Use Global"); 6.9 s: **Value Type → Bar** (80 %, 53 %, 20 % bars grow)
  - 8.3 s: Configure Value → vs Prior Month; 9.6 s: **Value Type → Indicator** (▼ 12.7 %, ▲ 8.7 %, — 0.0 % chips pop)

### 10 · Row hover styles (Pro) — 11.0 s (1:38–1:49)

- **On screen**: the card with the typed table; Format → Table.
- **Caption**: *Row hover · Pro* / **Rows that light up on hover.** / Turn on Row Hover Glow and pick a style: Refined dark, Aurora bloom, Terminal or Inline.
- **Voice-over**: "Rows can glow on hover, in four styles."
- **Beats** (each time the cursor comes back to the card, the card hover glow comes with it):
  - 0.6 s: cursor to **Row Hover Glow**; 1.1 s: on
  - 1.6 s: cursor onto "Closed Won YTD"; 2.2 s: Refined dark (accent strip + wash)
  - 3.0 / 3.5 / 4.0 / 4.6 s: to the pane, Hover Style → **Aurora bloom**, back to the row (pill rows, bloom ring)
  - 5.4 / 5.9 / 6.4 / 7.0 s: → **Terminal / trading-desk** (strip always visible, strong wash)
  - 7.8 / 8.3 / 8.8 / 9.4 s: → **Inline visualization** (strip, wash, inner ring)

### 11 · Filters, drillthrough, tooltips — 13.0 s (1:49–2:02)

- **On screen**: the card and a second visual on the page, "Deals by Country" (United Kingdom, Germany, France, Spain).
- **Caption**: *Interaction* / **Works like a native visual.** / Click a table row or a chart point to filter the page. Right-click to drill through; hover for tooltips.
- **Voice-over**: "It behaves like a built-in visual: tooltips on hover, click to filter the page, right-click to drill through."
- **Beats**:
  - 0.7 s: cursor on "Open Pipeline" (1.1 s: card hover); 1.3 s: tooltip (Amount €890K, Deals 12, vs Prior Month −12.7 %)
  - 2.7 s: tooltip out, cursor to "Closed Won YTD"; 3.3 s: click. The row is selected, the others dim to 30 %; Deals by Country is filtered (3 / 2 / 2 / 1)
  - 5.0 s: right-click: Drill through ›, Include, Exclude, Copy ›; 6.0 s: submenu "Department details"; 7.0 s: click. Toast: "Drill through → Department details, filtered to Department = Closed Won YTD"
  - 8.9 s: click the row again: selection and filter cleared
  - 10.0 s: cursor to the August point; 10.7 s: click. Crosshair on August; Deals by Country filtered to Month = Aug 2025 (9 / 7 / 7 / 4)

### 12 · Card style and colour mode — 12.0 s (2:02–2:14)

- **On screen**: the card; Format → Card Style.
- **Caption**: *Card style* / **Styled to match your report.** / Resting and hover colours drive the gradient, edge line and glow. Colour mode: Auto, Dark or Light.
- **Voice-over**: "Hover and the card lifts with a glow in your colour. Move the edge line, or switch the whole card to light."
- **Beats**:
  - 0.8 s: cursor onto the card; 1.3 s: hover. The card lifts 2 px; the teal glow, wash and thicker top edge line fade in
  - 2.9 s: cursor leaves (glow out) to **Hover Color**; 3.5 s: swatch → violet
  - 4.3 s: back onto the card; 4.9 s: violet hover glow
  - 6.4 s: **Position → Top Left**: the edge line becomes a corner arc
  - 8.4 s: **Color Mode → Light**: the card and the page cross-fade to light
  - 10.1 s: hover on the light card

### 13 · Zoom and scroll snap — 10.0 s (2:14–2:24)

- **On screen**: the card with chart and table; Format → Behavior.
- **Caption**: *Zoom and scroll snap* / **Size it once, snap between views.** / Zoom % scales text and spacing together (25–400 %). Scroll snap jumps between the KPI and the table.
- **Voice-over**: "Zoom scales everything together. With scroll snap on, one notch of the wheel jumps to the table."
- **Beats**:
  - 0.8 s: cursor to Zoom %; 1.4 s: 100 → 130: everything grows together from the top-left, and the table now runs past the bottom of the tile
  - 3.0 s: cursor to **Enable Scroll Snap**; 3.6 s: on. Gesture dots fade in at the left edge
  - 4.6 s: cursor onto the card (5.0 s: hover); 5.3 s: "scroll ↓" cue; 5.4 s: the content snaps up to the table, the dots swap
  - 7.4 s: "scroll ↑"; 7.5 s: snaps back

### 14 · Close — 4.0 s (2:24–2:28)

- **On screen**: the Power BI window and caption fade away; brand end card centred on the stage.
- **Text**: **Rich KPI Card** / The whole KPI story in one tile / danbistudio.com
- **Voice-over**: "Rich KPI Card. The whole KPI story in one tile. danbistudio.com."
- **Beats** (danbistudio §14 popIn):
  - 0.0 s: a soft cyan bloom opens behind the centre
  - 0.05 s: the icon (the visual's own "K" mark, redrawn as SVG from `assets/icon.png`) punches in from scale 0 with a −18° twist and a slight overshoot
  - 0.22 s: the name slams up from below; 0.55 s: the promise drifts in
  - 0.62 s: a shimmer sweeps across the icon
  - 0.78 s: the accent line draws out from the centre; 0.9 s: the URL fades up
  - 4.0 s: the window fades back in and the loop restarts at scene 01

---

## What is a mock-up

- The Power BI window, Build / Format panes, tooltip, context menu, toast, the seven "before" tiles and the "Deals by Country" visual are drawings, not Power BI.
- The drillthrough page "Department details" does not exist; the toast stands in for it.
- Sample values beyond the project's sample model (fourth indicator, table columns, sibling visual) are invented for the demo.
- The card is a DOM port of `src/visual.ts` + `style/visual.less`. Liberties taken:
  - with the chart on the right, the hero column is capped at 56 % of the width (the visual sizes it to its content, which a long description would widen)
  - one chart drawing covers lines, bars and combo (the visual has three renderers); axes and labels stay off, as in the visual's defaults
  - the progress marker is drawn at 80 % with "80% target", exactly as `renderProgressBar` does (it is not tied to a field)
  - pseudo-elements that animate (hover wash, edge line, hover glow) are real elements so they can fade

## Recording tips

- **Browser**: open `walkthrough.html` in Chrome or Edge, full screen (F11), page zoom 100 %. A 1920 × 1080 screen renders the stage at a crisp 1.5×.
- **Hide the controls**: press **H** (also hides the mouse pointer).
- **Keys**: Space pauses, ← / → change scene, R restarts. The Scenes button jumps to any scene.
- **OBS Studio**: record a 1920 × 1080 canvas at 60 fps (Window Capture or Display Capture); the stage scales to fill it with letterboxing kept black.
- **Windows "Animation effects" must be on** (Settings → Accessibility → Visual effects). When it's off, browsers report reduced motion and the video falls back to cross-fades.
- **Loop**: it loops after the close, so stop at 2:28 or trim at the loop point.
- **Short cuts for LinkedIn**: each scene stands on its own. Scenes 01, 04, 07 and 12 make the strongest 10–15 s teasers. LinkedIn autoplays muted, so the captions carry the message; the voice-over lines above run at about 2.3 words per second if you add audio.
