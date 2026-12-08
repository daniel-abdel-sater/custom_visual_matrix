# Compact Slicer — Project Map

## What this is
A compact single-row Power BI custom visual that filters a numeric or date column by one of four operators (Between, Greater than, Less than, Equals). Includes an inline dual-thumb slider, live filtering, format-pane color controls, dark mode auto-detection, and a right-click restore menu.

## Key files
- `src/visual.ts` — IVisual entry point. update(), dark mode detection, CSS variable pipeline, filter dispatch, persistProperties
- `src/slicer.ts` — NumericSlicer class. Full DOM render, operator cycle, slider drag (pointer events), inputs sync, inline reset menu
- `src/filter.ts` — buildNumericFilter(), buildDateFilter(), applyFilter(), clearFilter(), getFilterTarget(), readExistingFilter(), date helpers (toMs/toIso/snapToDay)
- `src/settings.ts` — VisualSettings (7 format pane cards)
- `src/types.ts` — Op, FieldMode, SlicerState, Defaults, OP_CYCLE, OP_LABEL, OP_LABEL_DATE, OP_SYM
- `style/visual.less` — CSS variables (light + dark), all component styles, inline reset menu, landing page
- `USER_GUIDE.md` — client-facing guide (source of visuals.danbistudio.com/visuals/compact-slicer/docs); keep in sync with settings.ts
- `PRIVACY_POLICY.md` — AppSource privacy policy
- `capabilities.json` — 2 data roles: field (Grouping), defaultSelection (GroupingOrMeasure optional)

## Architecture
`visual.ts:update()` → derives domain + mode (numeric/date) from dataView → constructs SlicerOptions → calls `slicer.update()`. Slicer renders imperatively (createElement) and fires onFilter/onPersist callbacks. Visual dispatches filters via `applyJsonFilter` with `FilterAction.merge`. State persisted via `persistProperties` as JSON string in `general.state`.

## Current state
- Done: v1.0.2.0 — transparent mode also clears the reset popup; tooltip text no longer transparent. v1.0.1.0 — theme-wildcard sanitize (§3.9), update() try/catch (§4.3)
- In progress: —
- Known issues: none

## Gotchas
- `FormattingSettingsService` method is `populateFormattingSettingsModel(VisualSettings, dv)` — NOT `createFormattingSettings`
- `IFilterColumnTarget` is imported from `powerbi-models`, not from `powerbi` namespace
- Date filter values must be native `Date` objects, not ISO strings (§11.0e)
- Dark mode auto-detected from `host.colorPalette.background?.value` luminance — no format pane toggle
- Accent picked from `host.colorPalette.getColor("data-1")` unless user overrides in format pane
- `pwsh` cert error on build is harmless — package still produced

## .claudeignore candidates
- node_modules/
- dist/
- .tmp/
