# DanBI Part-to-Whole — Project Knowledge

> Patterns folder: see claude-patterns/

## Quick Reference
- Stack: TypeScript + pbiviz (tools 7.2.x), API 5.11, categorical mapping (1 Grouping `legend`, top 1000), d3-shape only (arc / pie), plain DOM + SVG, LESS.
- Build: `npx pbiviz package` → dist/DanBIPartToWhole.<ver>.pbiviz. Tests: `npm test` (node:test on pure modules + capabilities check). Visual check: `test/harness.html` after a package (headless Edge `--screenshot` works).
- guid `DanBIPartToWhole` must never change. Version lives in 3 places: pbiviz.json, package.json, `VERSION` in src/visual.ts.
- Keep formattingutils ~6.1.2 (parent §1.5). package.json overrides `uuid` and `websocket-driver` (dev-only audit chain).
- Object names are `legendTable` / `barLabels` (NOT `legend` / `labels`): the DanBI report theme sets `*.*.legend.position = "TopRight"`.
- Per-shape settings: chart.{donut,bar}Thickness / CornerRadius, chart.{donut,bar,waffle}Alignment, legendTable.{donut,bar,waffle}Alignment / Width. Read through `VisualSettings.thickness()` etc., never the raw slice.
- Dropdown items live in src/enums.ts; capabilities.json enumerations must match (test enforces it).
- Theme › Mode default = transparent (dark / light also).

## Lesson Index
| ID | Topic | File | Relevant when... |
|----|-------|------|-----------------|
| L2 | [PBI] Short legend scrolls / ignores alignment: drop total row, then headers, if that makes it fit; inline gap = rows × 4 | claude-patterns/short-legend-drop-rows.md | Legend height / scroll / vertical alignment; small tiles |
| L1 | [PBI] Legend columns collapse in a narrow legend: drop share bar, then %, before names | claude-patterns/narrow-legend-columns.md | Changing legend table columns, widths or font sizes |
