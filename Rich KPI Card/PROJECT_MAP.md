# Rich KPI Card — Project Map

## What this is
A fully-featured Power BI custom visual (pbiviz) rendering a single KPI card with gauge, line/bar chart, data table, alert/warning panels, badge, status indicator, and progress bar.

## Key files
- `src/visual.ts` — main visual class; `constructor()` + `update()` → `renderCard()`
- `src/dataParser.ts` — data extraction, `parseData()`, `readRowColor()`
- `src/settings.ts` — FormattingSettingsService API, 14 format-pane cards
- `src/themeTokens.ts` — dark/light theme CSS variable definitions
- `src/utils.ts` — number formatting, DOM helpers, SVG helpers
- `src/fieldTypes.ts` — field type parsing utilities; `detectPercentFormat()` drives the KPI ring auto mode
- `src/icons.ts` — inline SVG icon definitions
- `style/visual.less` — all component styles using `calc(var(--s) * Npx)` pattern
- `capabilities.json` — 23 data roles + objects declaration (API 5.11.0)
- `pbiviz.json` — visual GUID, display name, author metadata

## Architecture
Data flows: `update()` → `parseData()` → data-hash gate (§P4) → `renderCard()`. Settings changes that don't touch data skip `renderCard()` and go straight to `applySettings()` which sets CSS variables. All px values in LESS use `calc(var(--s) * Npx)` for container-aware scaling. Per-series `<clipPath>` handles legend-toggle animations.

## Current state
- Done: gauge, mini line/bar chart, data table, alert/warning panels, badge, status, dark/light theme, FX color pickers, per-series legend toggle, responsive `--s` scaling, dynamic field labels
- In progress: glow + breathing room refinements (branch `feat/glow-breathing-room`)
- Known issues: see Lessons L1–L9 in `.claude/CLAUDE.md`
- Progress bar marker: driven by optional `targetMarker` measure (position = marker / goal); hidden when unbound
- KPI ring: `Hero Content > KPI Value > KPI Value Style`. "Auto (ring for %)" draws a donut when the KPI field is percent-formatted; "Number" forces the plain value. Ring flips `.sc-top-left` to a row (`.sc-ring` + `.sc-left-text`); with ring off the DOM is unchanged
- Hero vertical alignment: `Card Style > Alignment > Vertical Alignment` (Top default / Middle / Bottom). Root classes `sc-va-middle` / `sc-va-bottom` set in `applySettings()` (CSS only, no rebuild). Number mode uses `justify-content: safe center|flex-end` on `.sc-top-left`; ring mode moves the whole `.sc-top-left` box with auto margins. With no chart the top group grows (`flex-grow: 1`) so the block has room. Ring-mode Top keeps its legacy vertically-centred look
- License: `license.ts` holds only SHA-256 hashes of issued keys (`KEY_HASHES`, §P43); the 2026 POC key is still accepted. Never put a plain key in src.
- Indicator Value accepts text measures: `parseIndicatorValue()` in `dataParser.ts` reads a leading signed number / % for direction and keeps the text for display; unparseable text = neutral chip.
- Transparent mode: `Card Style > General > Color Mode = Transparent` (PBIR `cardStyle.colorMode = 'transparent'`). Uses DARK text tokens; `applySettings()` forces `--sc-card-bg-1/2` and hover vars to `transparent` regardless of the background toggles/pickers
- Progress bar height: `Progress Bar > Bar > Bar Height` (default 6) via `--sc-bar-h`; track radius, fill radius, marker height and marker label top all derive from it

## Gotchas
- `ColorPicker` needs `instanceKind: ConstantOrRule` for the FX lightning bolt to appear (L3)
- CSS variable triple fallback required: `var(--sc-x, var(--theme-x, #hardcoded))` (L4)
- Per-series clip-paths required for legend toggle; global clip causes full redraw (L5)
- All JS-rendered elements (gauge SVG, chart SVG) must be represented in the data hash or they go stale on settings-only updates (L4)
- A `%` in a column's format string is native (value is a fraction) unless quoted/escaped (`0"%"`, `0\%`) — conflating them renders 6200% (L11)
- Before exposing a hardcoded size as a setting, grep for literals derived from it; the progress bar had four (L12)
- Vertical-alignment fallback relies on `safe` / auto margins: when the block is taller than its column it lays out exactly like Top. Don't swap to plain `center` / `flex-end` (overflows upward, gets clipped under the header)
- Build: `npx pbiviz package` — cert error in pwsh is harmless, package is produced

## .claudeignore candidates
- `node_modules/`
- `dist/`
- `sample-data/`
- `_others/`
