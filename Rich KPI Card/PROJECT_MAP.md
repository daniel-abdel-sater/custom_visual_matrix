# Rich KPI Card — Project Map

## What this is
A fully-featured Power BI custom visual (pbiviz) rendering a single KPI card with gauge, line/bar chart, data table, alert/warning panels, badge, status indicator, and progress bar.

## Key files
- `src/visual.ts` — main visual class; `constructor()` + `update()` → `renderCard()`
- `src/dataParser.ts` — data extraction, `parseData()`, `readRowColor()`
- `src/settings.ts` — FormattingSettingsService API, 14 format-pane cards
- `src/themeTokens.ts` — dark/light theme CSS variable definitions
- `src/utils.ts` — number formatting, DOM helpers, SVG helpers
- `src/fieldTypes.ts` — field type parsing utilities
- `src/icons.ts` — inline SVG icon definitions
- `style/visual.less` — all component styles using `calc(var(--s) * Npx)` pattern
- `capabilities.json` — 31 data roles + objects declaration (API 5.11.0)
- `pbiviz.json` — visual GUID, display name, author metadata

## Architecture
Data flows: `update()` → `parseData()` → data-hash gate (§P4) → `renderCard()`. Settings changes that don't touch data skip `renderCard()` and go straight to `applySettings()` which sets CSS variables. All px values in LESS use `calc(var(--s) * Npx)` for container-aware scaling. Per-series `<clipPath>` handles legend-toggle animations.

## Current state
- Done: gauge, mini line/bar chart, data table, alert/warning panels, badge, status, dark/light theme, FX color pickers, per-series legend toggle, responsive `--s` scaling, dynamic field labels
- In progress: glow + breathing room refinements (branch `feat/glow-breathing-room`)
- Known issues: see Lessons L1–L9 in `.claude/CLAUDE.md`

## Gotchas
- `ColorPicker` needs `instanceKind: ConstantOrRule` for the FX lightning bolt to appear (L3)
- CSS variable triple fallback required: `var(--sc-x, var(--theme-x, #hardcoded))` (L4)
- Per-series clip-paths required for legend toggle; global clip causes full redraw (L5)
- All JS-rendered elements (gauge SVG, chart SVG) must be represented in the data hash or they go stale on settings-only updates (L4)
- Build: `npx pbiviz package` — cert error in pwsh is harmless, package is produced

## .claudeignore candidates
- `node_modules/`
- `dist/`
- `sample-data/`
- `_others/`
