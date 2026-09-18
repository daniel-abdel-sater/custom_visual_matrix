# Advanced Bar Chart (Ranked Bar Card) — Project Map

## What this is
Power BI custom visual "Ranked Bar Card": sorted horizontal bars with value, % of total, Detail chip (any measure + indicator library), target tick, Top N + Other, legend segments, two-way cross-filtering and drillthrough. It replaces the helper-DAX "phantom bar" pattern. Free visual.

## Key files
- capabilities.json — 11 data roles, matrix mapping (rows = axis, columns = legend), subtotals block, interaction flags
- src/visual.ts — IVisual lifecycle; persists matrix subtotal switches on first load; Phase 0 renders a scaffold smoke test
- src/settings.ts — formattingSettings model (hidden subTotals card so far)
- style/visual.less — styles scoped under `.rb`
- pbiviz.json — name `rankedBarCard`, API 5.11.1
- mockup-full-visual.html — approved design: every feature on, Power BI-like frame (field wells + format pane); not shipped
- mockup-ranked-bar.html — the two design cards, playground and state variants; not shipped

## Architecture
Matrix dataView → dataParser (roles by valueSource index, row/column nodes, grand total + subtotals) → model (sort / Top N / % base / scale / detail state) → DOM renderer. Format pane via `getFormattingModel()`. FX via `node.objects`, highlights via `node.values[i].highlight`, selection via `withMatrixNode`.

## Current state
- Done: design approved (2026-09-18); Phase 0 scaffold builds, lints and packages
- In progress: Phase 0 smoke test in Power BI Desktop (user), then commit
- Next: Phase 1 core card
- Known issues: none

## Gotchas
- `npx pbiviz package` prints a `pwsh` certificate error: harmless, the package is still produced.
- Static format objects are persisted with `STATIC_OBJECT` (`null` cast) in visual.ts: `null` is the proven runtime value; the typings reject it under `strict`.
- formattingmodel 7.x: slices must be created with `new X({...})`; methods are required on the types.
- Matrix subtotals need all 5 switches declared AND persisted once (parent §2.10); never use `window` data reduction.

## .claudeignore candidates
- node_modules/, dist/, .tmp/, webpack.statistics.*.html
