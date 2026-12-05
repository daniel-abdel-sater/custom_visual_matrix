# Smart Search — Project Map

## What this is
A Power BI search slicer: users type or paste terms (chips) matched with Contains / Exact / Fuzzy (free) or an AI webhook (Pro), and matching rows cross-filter the report.

## Key files
- src/visual.ts — everything: update loop, parsing, filtering, DOM, chips, suggestions, persistence
- src/settings.ts — format pane cards (Pro, Search Settings, Selection, Appearance, Mode Buttons, Scale)
- src/FilterEngine.ts — contains / exact / fuzzy (fuse.js) matching, multi-term + negation
- src/license.ts — AppSource plan check + owner backdoor key + hashed offline `SS-` keys
- src/ApiService.ts — AI webhook POST `{ query, fields }` → `{ values }`
- capabilities.json — roles (Search Fields, Default Selection), objects, table mapping
- style/visual.less — all styling
- USER_GUIDE.md — client docs (Settings section is out of date)

## Architecture
update() → Pro reject pass → reconcile mode / per-value / chips from `toolbar` persisted objects → parseData (table rows → selection ids) → executeFilter → selectionManager.select(ids). No-match uses a sentinel applyJsonFilter. UI state (chips, mode, per-value) persists in the `toolbar` object.

## Current state
- Done: 4 match modes, chips, bulk paste, negation, default-selection measure, per-value mode, inline ghost / condensed layouts (Pro), license bar, Selection card (Single / Multi select, Require Selection = page empty until something is selected).
- Known issues: 4 pre-existing lint errors; `npm audit` reports 7 advisories (5 moderate, 2 high) from the pbiviz tooling.

## Gotchas
- Chip add paths are three (Enter, paste, suggestion click) — any new rule on chips must be applied to all three.
- `renderDynamic()` does not re-render chip badges; call `renderChips()` when chips change inside update().
- Chips survive mode switches, including AI mode (hidden, not cleared).

## .claudeignore candidates
- node_modules/, dist/, .tmp/, webpack.statistics.*.html, n8n - workflow/, plan drats/
