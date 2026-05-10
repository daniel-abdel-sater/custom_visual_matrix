# Beeswarm Chart — Project Map

## What this is
Power BI custom visual: a category-grouped beeswarm scatter chart. Each row in the data becomes one bubble in a category lane, distributed along a numeric / date / text X axis, sized by a measure, optionally colored by a legend group.

## Key files
- `src/visual.ts` — `IVisual` entry point, `update()` orchestration, rendering pipeline dispatch, freemium gate, brand mark, lock overlay
- `src/dataParser.ts` — matrix dataView → `BubblePoint[]`, type-aware X axis (`number` / `date` / `string`), level-index-aware recursive walker, format-string capture per role, raw-value lookup maps
- `src/format.ts` — `fmtVal(v, format)` helper using `valueFormatter`; the single contract for honoring column format strings everywhere
- `src/license.ts` — freemium gate constants (`FREE_TIER_Y_CATEGORIES = 3`, `FREE_TIER_PLOTTED_VALUES = 20`, `FREE_TIER_LEGEND_VALUES = 2`), `verifyLicenseOffline` stub with `DEV_BYPASS` toggle for local dev
- `src/formattingSettings.ts` — format-pane model (XAxisCard, YAxisCard, BubblesCard, LayoutCard, LegendCard, LegendColorsCard, PanZoomCard, ScalingCard, GeneralCard); dark mode default ON
- `src/debug.ts` — `DEBUG = false` flag (must stay false in committed releases — parent §appsource cert)
- `src/managers/RenderManager.ts` — three-tier pipeline (rebuild / diff / patchSettings / patchTransforms), `applyCssVariables` with dark-flip helper, type-aware tick generation, structural hash
- `src/managers/LayoutManager.ts` — beeswarm relaxation (rows + columns orientations), `valueToPx`, lane height + width auto-fit
- `src/managers/LegendManager.ts` — legend panel rebuild + patch, format-aware item names
- `src/managers/LegendColorsManager.ts` — slot-based per-legend color assignment, indexMap persistence (per-instance state, not module-level)
- `src/managers/PanZoomManager.ts` — drag-to-pan (with click-after-drag suppression), wheel zoom, keyboard nav
- `capabilities.json` — matrix dataView mapping (rows: `[yCategory, plottedValue, legend, xValue]` all Grouping; values: `[size, xMin, xMax, referenceLine, tooltips]`); `supportsKeyboardFocus`, `supportsHighlight`, `supportsLandingPage`, `supportsMultiVisualSelection`
- `style/visual.less` — root class `.bubble-axis-visual`; dark / light theme tokens; `.lic-overlay` lock chrome; brand mark; accessibility outlines; freemium walkthrough animations
- `pbiviz.json` — visual metadata (Beeswarm Chart, version 1.1.0.x, Daniel Abdel Sater)
- `assets/icon.svg` — brand icon (also embedded as string constant in `visual.ts` for the install walkthrough scene 3)
- `USER_GUIDE.md` — client-facing docs (per `/generic-pbi-user-guide` skill structure)
- `PRIVACY_POLICY.md` — AppSource-ready privacy policy
- `landing-page-content - bubble chart.md` — copy for the danbistudio.com landing page

## Architecture
`update(options)` parses the matrix dataView via `parseDataView` → produces `ParsedData` with `BubblePoint[]`, format strings, raw-value maps, X-axis type detection. `LegendColorsManager.configure` assigns slot indices to legend values. `RenderManager` dispatches one of rebuild / diff / patch based on `structuralHash` comparison; `applyCssVariables` writes per-update theme + format-pane values. `applyLicenseGate(dv)` runs after every render — locks the visual if any free-tier cap is exceeded.

## Current state
- **Done**: matrix dataView migration · three-tier render pipeline · type-aware X axis (number / date / text) · format-string fidelity at every display site · per-legend slot colors · drag-to-pan + cursor-anchored wheel zoom · two layout orientations (rows / columns) · container-aware FILL scaling · dark + light + high-contrast modes · keyboard navigation · freemium gate (3 / 20 / 2 caps) · install walkthrough overlay · brand mark · level-index-aware walker fix · USER_GUIDE.md · PRIVACY_POLICY.md · AppSource readiness Phases 1, 2, 3 (1, 2 fully; 3 has scrollbar fallback + per-instance legend state).
- **In progress**: nothing on master. Detail Panel Add-on parked on branch `feature/detail-panel-addon` with mockup + IMPLEMENTATION_PLAN.md.
- **Known issues**: Phase 5 (pre-submission cleanup) deferred — `DEV_BYPASS` flag must stay false; `MARKETPLACE_URL` slug needs replacement once Partner Center listing is approved. Phase 2 of freemium (swap `verifyLicenseOffline` body for `host.licenseManager.getAvailableServicePlans()`) deferred until offer is live.

## Gotchas
- **Build**: `npx pbiviz package`. The `pwsh` cert error is harmless — package still produced. Output at `dist/Beeswarm Chart.pbiviz`.
- **Reinstall after every build**: PBI Desktop caches the imported `.pbiviz`. Stale installs preserve old behavior — always reimport via *Build → Import a custom visual → From file* after rebuilding.
- **Matrix walker MUST be level-index-aware** (L5). Don't hardcode the descent — yCategory is optional, breaks every assumption.
- **Format strings flow everywhere via `fmtVal`** (L10). When adding a new display site, route value through `fmtVal(rawValue, format)` — never `String(value)`.
- **DEV_BYPASS in `license.ts`** must be `false` in any committed code. Microsoft AppSource cert scans for committed bypasses.
- **No in-visual debug overlay** (L11). The diagnostic overlay was removed wholesale; do not reintroduce it gated behind a flag — stale `.pbiviz` files in users' installations preserve the old gated behavior.
- **Dark mode is default**. New visuals open dark. Format-pane defaults auto-flip to dark equivalents only when value still equals the light default (L7).
- **The skill `generic-pbi-freemium-gate` template uses one threshold** (`FREE_TIER_LIMIT`). This visual uses three (Y / plotted / legend) — see L8.
- **Per-instance state for managers** (L6). `LegendColorsManager._indexMap` is an instance field, never module-level — safe across multiple visual instances on the same page.

## Branches
- `master` — shippable. All AppSource readiness work landed.
- `feature/detail-panel-addon` — deferred Detail Panel Add-on (mockup HTML + IMPLEMENTATION_PLAN.md). Ready for future implementation when scoped.
- Older branches retained for history: `appsource-readiness`, `matrix-mapping-refactor`, `format-pane-reorg`, `feat-text-scaling`.

## .claudeignore candidates
- `node_modules/`
- `dist/`
- `.tmp/`
- `webpack.statistics.*.html`
