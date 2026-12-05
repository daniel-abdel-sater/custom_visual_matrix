# Advanced Date Slicer — Project Map

## What this is
Two-thumb date range slicer (histogram bars, Y/Q/M/W/D granularity, presets) that filters other visuals via `applyJsonFilter`.

## Key files
- src/visual.ts — update(), render, drag/magnifier, filter commit
- src/settings.ts — format-pane model + `sanitizeSettings`
- src/dataParser.ts — reads date / defaultSelection / weekStartField / customLabel / barValue
- src/filterBuilder.ts — advanced date-range filter build / read
- src/presets.ts, src/buckets.ts — preset ranges, granularity buckets
- capabilities.json — roles + objects

## Architecture
update(): populate + sanitize settings → parseDataView → bounds/buckets → resolve selection (existing filter > default selection > full range) → render(). Colours resolve at render time from the dark/light palette unless the user set a picker.

## Current state
- Done: 1.0.1.0 — theme-wildcard sanitize, no console calls in src. 1.0.2.0 — Transparent theme.
- Known issues: none open.

## Gotchas
- Slicer caches the widest range seen so its own filter doesn't shrink the track.
- `dist/` also holds an old 1.0.0.0 under the previous long guid; ignore it.

## .claudeignore candidates
- node_modules/, dist/, .tmp/, webpack.statistics.*.html
