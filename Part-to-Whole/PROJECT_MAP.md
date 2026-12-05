# DanBI Part-to-Whole — Project Map

## What this is
Power BI custom visual: one item split drawn as a donut, a single stacked bar or a waffle, with a legend that doubles as a table, a KPI indicator, and full PBI interactivity. Free (no licence key). Spec: SPEC.md + SPEC-ADDENDUM-WAFFLE.md.

## Key files
- src/visual.ts — update(): populate + sanitize settings, buildVm, mode classes, render-key gate, layout → renderers, tooltip items, getFormattingModel (runtime dataPoint colour pickers)
- src/model.ts — categorical → ViewModel (pure): skip negatives/blanks, maxItems, sort, shares, highlights, indicatorValues()
- src/layout.ts — regions (legend / chart), placeBlock, legend row heights, waffle allocateCells / cellPosition / waffleGrid (pure)
- src/settings.ts — format cards, per-shape getters, sanitizeSettings (§3.9), applyVisibility
- src/enums.ts — dropdown items (source of truth for capabilities enumerations)
- src/interactivity.ts — delegated click / context menu / hover tooltip / keyboard listbox, opacity-only apply()
- src/render/{donut,bar,waffle,legendTable,indicator,dom}.ts — drawing
- style/visual.less — mode palettes (dark / light / transparent), high contrast, hover lift
- test/model.test.ts — unit tests; test/harness.html — browser harness on .tmp/drop/visual.js

## Architecture
update → settings → buildModel → computeLayout (legend region first, chart = rest) → shape renderer + legend + indicator → Interactivity.setState (selection / highlight / focus styling). Same render key (viewport + settings + data) → only setState.

## Current state
- Done: v1.0.0.0 — all of SPEC §0–§10 + waffle addendum; harness renders every shape / mode / no-legend+target / HC / landing without errors.
- Not verified in Power BI Desktop yet (drillthrough, bookmarks, report-page tooltips, real theme).
- Known limits: legend hidden when its region can't fit header + 1 row; bar block is aligned vertically only (full width).

## Gotchas
- Transparent mode = `--bg: transparent`; dark/light paint #121821 / #fff.
- Donut paths set both attribute `d` (Safari) and CSS `d` (Chromium transition).
- Capability changes need the visual removed and re-added in a report.

## .claudeignore candidates
- node_modules/, dist/, .tmp/, webpack.statistics.prod.html
