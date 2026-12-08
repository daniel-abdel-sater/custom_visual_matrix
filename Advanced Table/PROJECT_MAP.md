# Advanced Table — Project Map

## What this is
Flat branded Power BI table visual (table dataView): per-column search, status pills, data bars, deltas, copy/export, per-column fx colour slots, light / dark / transparent modes. Renamed from "WorkPacks Table" in 2.4.0.0; guid `WorkPacksTable` and class kept so reports keep working. Source folder renamed `power bi custom visual - workpacks table` → `Advanced Table`.

## Key files
- src/visual.ts — update(): paging (fetchMoreData, 500-row window), model cache, Total rows measure, fx diagnostics text
- src/dataModel.ts — table dataView → columns + rows + slot colours (fx carriers matched by `relatedObjects.columnFormat.c{k}_*`)
- src/settings.ts — format cards + runtime "Columns" card (Apply settings to container, slot pickers with ConstantOrRule)
- src/modelCache.ts — cellSignature / sameRows (when rows can be reused)
- src/render/table.ts — virtualised DOM table, header, footer counts, Load all
- src/render/cells.ts, src/cellColors.ts — how a cell's font / bg / accent are drawn
- capabilities.json — roles (values, tooltips, totalRows), window 500, 90 fx slot properties with `rule` blocks
- USER_GUIDE.md — client-facing guide (source of visuals.danbistudio.com/visuals/advanced-table/docs); PRIVACY_POLICY.md — privacy policy. Keep both in sync with settings.ts
- README.md — feature history + Desktop spike results (fx Field value ✅, Rules ❌ in v1.5.1)
- workpacks-table-visual-spec.md — original spec (pre-rename; WorkPacks / KENT themes there are gone)

## Architecture
update() → populate settings → buildModel (or reuse rows when cellSignature + rows unchanged) → TableView.setData.
Rows arrive 500 at a time; scroll / Load all call fetchMoreData(true) up to Data › Row limit. Search, totals, copy work on loaded rows only.

## Current state
- Done: v2.2.0.0 — optional Total rows measure → footer "Showing 500 of N rows · 500 loaded".
- In progress: fx colours never arrive (diagnostics: no relatedObjects column). Wiring matches the table-fx-per-slot skill and Advanced Matrix; awaiting Desktop experiments.
- v2.2.1.0: restored `ExportContent` privilege (2.2.0.0 had dropped it → export said "doesn't declare the export permission"); `sanitizeSettings` after populate (parent §3.9).
- v2.3.0.0: Theme › Mode = light (default) / dark / transparent (`resolveTheme(name, overrides, mode)`; `--card` = table/card background, transparent only in transparent mode; too-dark brand colours lifted to 3:1 on the dark surface). Excel export stays light.
- v2.4.0.0: renamed to Advanced Table; WorkPacks / KENT theme presets removed (`theme.theme` property dropped from capabilities, saved values are ignored). One palette (`BASE` in themes.ts) + Mode.
- v2.5.0.0: no default blue — UI chrome (`theme.primary`: links, actions, eyebrow, selection) is near-black in Light, white in Dark / Transparent; data role "primary" (bars) keeps brand blue `seq[0]`. Column headers: `headerRow.background / fontColor` (empty = follows Mode: surface, or canvas in Transparent) + per-column `columnFormat.headerBg / headerFont` (CSS vars `--hdrBg/--hdrFg/--hdrHover/--hdrLine` set on the th). Excel export always uses the Light palette (`exportTheme`).
- v2.6.0.0: text sizes — `rows.fontSize` (values, 14) + `headerRow.fontSize` (13), per column `columnFormat.valueFontSize / headerFontSize` (0 = inherit). Row / header height grow 2 px per px above the defaults (`rowH` / `hdrH` getters → `--rowH` / `--hdrH`); pills scale in em.
- Known issues: transparent mode keeps opaque `--surface` on sticky totals, frozen cells, inputs and menus.

## Gotchas
- powerbi-visuals-utils-formattingutils must stay ~6.1.2 (7.0.0 breaks `pbiviz package`, parent §1.5).
- fetchMoreData appends into the SAME rows array → row-count change must force a rebuild.
- Capability changes need the visual removed and re-added in the report.

## .claudeignore candidates
- node_modules/, dist/, .tmp/, webpack.statistics.prod.html
