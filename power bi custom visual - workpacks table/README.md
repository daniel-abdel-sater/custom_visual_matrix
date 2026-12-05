# Advanced Table (Power BI custom visual)

A flat table that replaces the stock Power BI table. Renamed from "WorkPacks Table" in v2.4.0.0 (GUID unchanged). Original spec: [`workpacks-table-visual-spec.md`](workpacks-table-visual-spec.md). Design reference: canvas *Breakdown Charts Redesign*, Table boards 1–12.

- GUID **`WorkPacksTable`** (short on purpose, see below), version **2.0.0.0**. Before v2.0 the GUID was `workpacksTableD5854E3C822A43369DFC72AF61B2491D`
- Tools: `powerbi-visuals-tools` 7.2.1, API 5.11.1, TypeScript, plain DOM (no UI framework)

## Build

```bash
npm install
npm test            # 43 unit tests: spec §18 searches, checklists, dates, totals, sorting, colours, copy text
npm run package     # = pbiviz package --all-locales → dist/*.pbiviz
```

`--all-locales` is required. Without it the localization loader fails on `powerbi-visuals-utils-formattingutils`.

## Import

- **Desktop:** Visualizations › … › *Import a visual from a file* › `dist/WorkPacksTable.2.0.0.0.pbiviz`.
- **PBIP (file edit):** unzip the `.pbiviz` into `<Report>/CustomVisuals/WorkPacksTable/` (`package.json`, `resources/<guid>.pbiviz.json`), add a `CustomVisual` entry in `definition/report.json › resourcePackages`, and set the visual's `visualType` to the GUID. Close Desktop before editing the files. Bump the version on every change.

### Why the GUID is short (v2.0)
Power BI saves an embedded visual as `<Report>\CustomVisuals\<GUID>\resources\<GUID>.pbiviz.json`, so the GUID appears **twice** in the path. With the old 46-character GUID, the KENT report path reached 259 characters, and Desktop failed to save (Windows path limit). `WorkPacksTable` brings it to about 195.
- **A new GUID is a new visual to Power BI.** Reports built with the old GUID keep working, but to benefit they must be **swapped**: replace `visualType` in each table's `visual.json` and in bookmarks, the `report.json` resource package and the `CustomVisuals` folder. All column and format settings carry over, because the property names are unchanged.

## Field binding

| Well | What goes in it |
|---|---|
| **Columns** | Any columns and measures, in display order. Header = the field's display name (rename it in the well) |
| **Tooltips** | Up to 10 extra measures, shown in Power BI's built-in tooltip after the row's columns |
| **Total rows** | Optional measure with the full row count, shown as "of N" while rows load 500 at a time (v2.2) |

Each row of the result set is one table row (flat table, no matrix, no subtotals).

## Format pane

| Card | Settings |
|---|---|
| Theme | Mode (Light / Dark / Transparent), plus optional Primary, Primary hover and Eyebrow overrides. The WorkPacks / KENT presets were removed in v2.4.0.0 |
| Column headers | Background, Text colour and Text size (13 px) for every header (empty colour = follows Mode). Per column: Columns › Header background / Header text colour / Header text size (v2.5–2.6) |
| Rows › Value text size | Text size for every value (14 px); per column: Columns › Value text size (0 = all values). Rows grow with larger text (v2.6.0.0) |
| Header strip | Eyebrow, title, context text (`{shown}`, `{total}`), Copy table, Clear all |
| **Columns** | *Apply settings to* one column: Column type, Display as (None / Pill / Bar / Background), Colour token, **Colour (fx)**, Value colours (fallback), Wrap, Alignment, Width, Bar max, Total, Weight by, Delta suffix, **Icon** (dropdown, Icon flag columns), Style as link (first column) |
| Column search | Filter row, default search type, type button, bulk search, footer hint |
| Copy | Copy value / column / table, large-copy confirmation threshold |
| Rows | Density (40 / 32 px), dividers, vertical gridlines |
| Total row | Show, label |
| Data | Row limit (30,000–500,000, default 100,000) |
| Card frame | Border and radius (off by default: the Power BI container draws it) |

### Column types (Auto)
- Web URL data category → **Link (URL)**.
- Date → **Date**.
- Numbers → **Number** (or **Percent** when the format string has `%`).
- Text whose name contains "status" → **Status**, shown as a pill.
- The first column → **ID / drill link**, unless *Style as link* is off.
- Set **Delta** and **Icon flag** by hand.
- **Icon flag (v1.10):** pick the icon in the **Icon** dropdown (Warning, HSE, On hold, Material, Info, Check; default Warning).
  - It shows in every row where the field **has a value**: any number (0 included), any text, or true. Rows where the measure returns **blank** stay empty, and so does boolean false.
  - So the measure only needs `IF ( <condition>, <anything> )`, with no `ELSE`. Don't add `+ 0`, because that gives every row a value.
  - Colour it with **Font colour (fx)**.
  - A text *Icon mapping* saved by v1.7 or older still wins for the values it names.
  - (v1.8 showed the icon only for the value 1.)

### v1.7 features

**Export** (header strip, next to *Clear all*; switch: Header strip › Export button)
- **Excel (.xlsx), with formatting.** The workbook is written by the visual itself (`src/exporter.ts`: OOXML + `fflate` zip, no Excel library). It keeps:
  - header fill and font, group bands as merged cells, and solo headers merged across both header rows;
  - frozen panes (frozen columns + header rows) and an AutoFilter on the header;
  - per-cell fill and font colour (fx Field value, constants, pill tints, status / delta colours);
  - real numbers and dates with Excel number formats (true minus, `▲ +0.0 pts` deltas);
  - Excel **data bars** for Bar columns (column bar colour, 0–1 for percents);
  - `HYPERLINK()` for URL and Link-URL cells;
  - a bold total row with a top rule, and column widths.
  - It doesn't carry: bar shapes inside cells, icon artwork (exported as names), hover or selection.
- **CSV, raw values:** numbers unformatted, dates `yyyy-mm-dd`, UTF-8 with BOM, CRLF.
- **Scope:** the shown rows (after column searches, in the current sort) and the visible columns.
- **Mechanism:** Power BI's file download API (`host.downloadService.exportVisualsContent`; xlsx as base64), with privilege `ExportContent` (essential: false). It needs the tenant admin switch **"allow downloads from custom visuals"**, works in Desktop and the Service only, and has a 30 MB limit.
  - Power BI shows its own "trusted visual" confirmation.
  - `exportStatus()` is checked first, and the user is told why when exports are disabled.
  - Oversized files are stopped with a message.
- Verified: the sample workbook (`npm test` writes `.tmp/sample-export.xlsx`) opens cleanly in openpyxl, with all formatting read back.

**Frozen columns** (Format › Columns › Frozen columns, 0–5): `position: sticky; left` on the header, filter, body and total cells of the first N visible columns, with a divider after the last one. A header group band freezes only if all its columns are frozen.

**Header group** (per column, text): adjacent visible columns with the same text share a band (two-row header). Ungrouped columns get `rowSpan=2`. The same label on non-adjacent columns makes separate bands. Logic: `groupSpans()` in `src/layoutHelpers.ts`.

**Link URL** (per text / ID column)
- A template with `{value}` and `{Other column name}` placeholders. Any field in the Columns well, hidden ones too, is matched by display name, case-insensitive.
- Values are URL-encoded. The result must be http/https, and a blank placeholder means no link.
- A small ↗ after the value opens it via `host.launchUrl`; the value itself still selects the row.

**Copy distinct values** (cell right-click menu and column ⋯ menu): the unique non-blank values of the shown rows, in shown order, one per line.

### Show column (v1.6)
Format › Columns › *Apply settings to* › **Show column** (on by default) hides a field without removing it from the Columns well.

**Use it for** a unique key (an ID) that stops Power BI grouping or merging rows, but means nothing to the business.

**A hidden column still:**
- shapes the rows, so every key stays its own row;
- keeps cross-filter and drillthrough identity;
- can be the **Weight by** column of a weighted average.

**A hidden column is left out of:** the header, cells, filter row, widths, totals, Copy column / Copy table, and the tooltip.

**Other behaviour:**
- **Colour slots keep their well position**, so hiding a column never shifts other columns' colours or fx rules.
- The first **visible** column takes the automatic ID-link style and the *Style as link* switch.
- A hidden column stays in *Apply settings to* as "\<name\> (hidden)", with only its Show switch.
- If every column is hidden, the table shows a hint instead of an empty frame.

### Colours (v1.5): slots with fx
Each column has colour **slots**, shown under *Apply settings to* in Format › Columns, each a picker with **fx**:
- **Font colour** and **Background colour** on every column.
- **Bar colour** when Display as = Bar.
- **Pill colour** when Display as = Pill. The dot uses the colour and the fill is an automatic light tint of it.

**Per cell, the first match wins:**
1. **fx rule output** for that row (Rules, Gradient or Field value, e.g. a hex measure).
2. The slot's **constant** picker colour.
3. **Value colours** (no DAX): `On track=positive; At risk=warning; Late=negative`.
   - Tokens: `primary`, `dv1`–`dv5`, `positive`, `warning`, `negative`, `neutral`, `notDefined`.
   - Aliases also work: good, bad, red, amber, green, grey.
   - The mapping order is also the Status sort order.
4. **Defaults:**
   - Status words: on track → positive · at risk → warning · late → negative · no forecast → neutral · not defined.
   - Delta: ▲▼ by sign.
   - Icon flags: hold / material / warning → warning; hse → negative; info → primary; check → positive.
   - Bars: Primary.

**Other colour rules:**
- Font colour overrides delta, icon, link and URL colours.
- A hex that exactly matches a palette token uses that role's colours, so a rule written with palette colours re-themes in Dark / Transparent mode.
- A Date cell whose colour (pill, bar or background) is the negative token shows a clock icon (overdue).

**How fx is wired** (table mapping, `generic-pbi-table-fx-per-slot`):
1. **Slot properties.** `capabilities.json › columnFormat` declares `c{k}_font`, `c{k}_bg` and `c{k}_accent` for k = 0…29, where k is the column's position in the Columns well.
   - Each is a solid fill **plus a `rule` block**: `{ inputRole: "values", output: { property: <same name>, selector: ["values"] } }`.
   - The `rule` block is in the official capabilities schema (`substitutionRule`).
2. **Pickers.** The format-pane pickers are those slot properties, with `instanceKind: ConstantOrRule` and no selector.
   - Switching *Apply settings to* only changes which slots are visible, so slots never overwrite each other.
   - Constants are stored in `metadata.objects.columnFormat.c{k}_*`.
3. **Extra columns.** For every active rule, Power BI returns an extra column in `table.columns` with `relatedObjects.columnFormat.<slot>`.
   - `relatedObjects` isn't in the API typings; this is observed behaviour.
   - The model matches that key, hides the column from the table, search, totals, copy and tooltips, and reads the colour from `rows[sourceRow][thatColumn]`.
   - Sorting and filtering keep each source row, so colours follow their values.
4. **Repaint on edit.** Every new data view rebuilds the model, so editing one rule repaints that column straight away.

**Limits:**
- 30 columns get colour slots. Columns beyond 30 get only Value colours and the defaults.
- **Slots follow position.** Moving a field in the well moves its colours with the position.
- **Capability change:** reports built with v1.4 or older lose their old colour settings (`color` / `colorToken` / Display as Background). After the update, re-create the visual if the fx button or extra columns don't appear.

**Diagnostics:** Format › Data › **Show fx diagnostics** shows a panel with:
1. The slot constants.
2. Every column with `relatedObjects`, plus its first 5 row values.
3. Visible column → slot → extra-column index.
4. The colours applied to the first 5 rows.

This shows where the chain stops: no fx button / no extra column / extra column without values / values not drawn.

### Column header and search (v1.3)
- **Header:** name · sort, and the ⋯ column menu on hover, always at the right edge.
- **Search box:** type icon · search · ✕ · **filter icon**.
  - The type icon shows a magnifier for the default type, and the type's symbol once it's changed. Click opens the menu, which always ends with **Reset**.
  - The filter icon at the right end opens the value checklist: counts, a search inside the list, *Select all* and (Blank). It shows the first 500 matches; search to narrow it. The icon turns Primary with a dot while values are ticked.
  - **Text:** Contains, Does not contain, Equals, Does not equal, Starts with, Ends with, Not blank, Is empty.
    - Bulk terms: comma, `;`, new line or a pasted list.
    - "Does not …" types match rows that match none of the terms, including blanks.
  - **Numbers:** Equals and Does not equal (both bulk), Less than, Greater than, ≤, ≥, and Between (Min / Max panel, either end open).
  - **Dates:** On, On or after, On or before, Between (From / To panel), Not blank, Is empty, with a native date picker. Dates are compared by day.
- The checklist and the typed search combine with AND. Checklist counts follow the other columns' searches. All searches stay in this table and reset on refresh.
- **Default alignment:** every column left. Override per column in Format › Columns › Alignment.

### Column sizing (Format › Columns › Column sizing, whole table)
| Mode | Behaviour |
|---|---|
| **Grow to fit** (default) | Set width or content estimate, then leftover space is spread across all columns in proportion to their width. Too wide: automatic text columns shrink to 120px, then the table scrolls |
| **Equal widths** | Set columns keep their width; the others split the remaining width equally (minimum 120px, then scroll) |
| **Fit to content** | Set width or the widest value (header included, max 600px, sampled from the first 2,000 rows). No stretching: leftover space stays blank |

The logic is in `src/layout.ts` (pure, unit-tested). A dragged or typed width is a *set* width in every mode.

### Totals
Sum, Average, **Weighted average** (pick the weight column in *Weight by*), Min, Max, Count or None. Auto means Sum for numbers, Average for percents and None otherwise. Totals use the rows currently shown (after column searches).

## What persists
| Thing | Persists? |
|---|---|
| Sort column and direction | Yes, in the hidden `state.sortKey` / `state.sortDir` |
| Column widths | Yes. Dragging an edge writes the column's **Width** setting (`columnFormat.width`, per column), so it shows in the format pane. Reset sets it back to 0 (auto) |
| Wrap per column | Yes, as a format setting (also from the ⋯ menu) |
| Column searches | No. They reset on refresh or reopen |
| Selection | Power BI (selection manager, bookmarks) |

State is only written when the user changes something, never inside `update()`.

## Performance (v1.9 quick wins)
Power BI calls `update()` for every saved setting (sort, width, wrap, Format pane), resize and data change. v1.9 avoids redoing work that hasn't changed.

**What v1.9 does:**
1. **Model cache** (`src/modelCache.ts`). When a new dataView carries the **same rows** (exact value comparison) and no **cell-affecting** setting changed, the built rows are reused and only the column settings are refreshed.
   - Display-only settings: width, wrap, alignment, bar max, total, weight by, header group, link URL, sizing, frozen.
   - Everything else, including colour slots, value mapping, type, Display as, Show column, icon settings, fx tags and row limit, still triggers a full rebuild.
2. **Cached view and totals.** The filtered + sorted order and the totals are reused until rows, searches, sort or column kinds change.
3. **Light resize.** Same rows + same settings + same width breakpoint means only the widths are re-fitted and the visible rows redrawn.
4. **Loading.** While further segments load, the rows already received are shown, with "Loading…" in the footer. Column widths are estimated once per load, not per segment.
5. **Scrolling.** Rows are only redrawn when the visible window leaves the drawn buffer (20 rows each side). The bottom spacer is only measured for short tables.
6. **Tooltips.** Items are built once per hovered row; moves are throttled to one per frame.
7. **Width estimate** from an even sample of 500 rows across the data (was the first 2,000).
8. **Clear all** no longer saves an empty sort (no extra round-trip).

**Mock-host timings, 100k rows × 11 columns, new dataView with the same values (as Desktop sends):**

| Action | v1.8 | v1.9 |
|---|---|---|
| Format-pane change / setting saved | 960–985 ms | **~80 ms** |
| Resize (Power BI re-sends data) | 93–1,008 ms | **25–47 ms** |
| Resize with a sort active | 607–1,936 ms | **24–47 ms** |
| Sort click (local + round-trip) | 526 + 1,760 ms | **695 + 98 ms** |
| Search (with a sort active) | 260–840 ms | **160–500 ms** |
| Real data change (full rebuild) | ~1.7 s | ~1.7 s (unchanged, by design) |

**Not done yet (structural):** precomputed sort keys (the local sort is still ~0.5–0.7 s on text IDs), incremental segment build, row recycling. To measure in Desktop, use Performance Analyzer: *DAX query* vs *Visual display* for this visual, and compare Data › Row limit 30,000 against 100,000.

## On-demand loading and query sort (v2.1)

- Power BI sends **500 rows** per query (`dataReductionAlgorithm.window.count = 500`), the same batch size as its own table. Before v2.1 the visual asked for 30,000-row segments and kept fetching to the row limit, which loaded the Fabric capacity.
- **Scroll:** within ~10 rows of the bottom, the visual calls `fetchMoreData(true)` for the next 500.
- **Load all:** header button (only while Power BI has more rows). Keeps fetching 500 at a time up to Data › Row limit. A new query (slicer, filter) resets to 500; a query caused by our own sort keeps "Load all".
- **Sort:** clicking a header calls `host.applyCustomSort` with the column's `queryName`, so Power BI sorts in the query and the first 500 rows are the real top rows. The loaded rows are also sorted locally (same order). Reports saved with a v2.0-or-older local sort get the sort sent to Power BI once on first load.
- **Loaded rows only:** search, value filters, totals, Copy and Export work on the rows already loaded. The footer says "Showing X of first N rows · more on scroll" until all rows are in.
- **Total rows (v2.2):** Power BI never tells a visual the full row count while it pages (`metadata.segment` is an empty object). Bind an optional measure to the **Total rows** well, e.g. `Total rows = CALCULATE(COUNTROWS('Fact'), ALLSELECTED())` (one fact row per table row; otherwise count `SUMMARIZE` of the visible columns). The footer then reads "Showing 500 of 12,431 rows · 500 loaded, more on scroll" and `{total}` in the header context uses it.
- **v2.1.1 fix:** Power BI appends each batch into the same dataView and rows array, so the model cache must also compare the row count (otherwise it keeps the first 500).
- To verify in Desktop: Performance Analyzer should show one small DAX query per batch; sort should re-query.

## Known limits and spike results (spec §1, §6.3, §9)

> **Status: to be confirmed in Desktop and the Service.** These two behaviours can only be proven inside Power BI. The harness (mock host) covers everything else.

1. **Per-column fx.**
   - **v1.4 result (Desktop, 5 Nov 2026):** one wildcard + metadata colour per column, with no `rule` block. The fx dialog worked, but there was **no per-row colour**: the whole column took one colour. Microsoft's docs also list table visuals as unsupported for fx.
   - **v1.5** uses the per-slot protocol above.
   - **Desktop results, v1.5.1 (KENT › Table demo (QA), 5 Nov 2026, verified with the diagnostics panel):**
     | fx format style | Result |
     |---|---|
     | **Field value** (a measure returning a hex) | ✅ **Works.** Power BI adds one extra column per measure, tagged with every slot that uses it (e.g. `c0_bg`, `c4_bg`, `c4_accent`, `c4_font`). Colours arrive per row and paint on text columns, pills, bars, font and background |
     | **Rules** | ❌ **Not delivered.** Power BI sends only the rule's *input* values (e.g. Demo Progress 0.05, 0.23…). The conditions and colours stay in the report file and never reach the visual (`rows[i].objects`, column objects and `metadata.objects` are all empty) |
     | **Gradient** | Not tested. Expected to behave like Rules |
     | Constant pickers | ✅ Work |
   - **Use fx › Format style › Field value with a colour measure** (rules written in DAX, e.g. `Demo Status Colour`).
   - If a rule is *based on* a field that's already in Columns, Power BI tags that column instead of adding one. It stays visible (fixed in v1.5.1).
2. **Clipboard (§9).** The visual tries `navigator.clipboard.writeText`, then `document.execCommand('copy')`, then a dialog with the text selected and "Press Ctrl+C to copy". In the mock harness (no user gesture) the dialog path was used, which confirms the fallback. Record which path Desktop and the Service use. Tenant admins who restrict exports can switch each copy action off.
3. **Fonts.** Custom visuals can't load web fonts. Roboto shows where it is installed; otherwise the visual uses Arial.
4. **Selection** works only when the table has identity columns (at least one grouping column). Measures-only tables can't cross-filter.
5. **Performance** (mock harness, 100,000 rows × 11 columns, browser pane): about 275–380 ms per full refresh, search about 55 ms, sort about 100 ms, and only about 55 rows are in the DOM while scrolling.

## Add a client theme
1. Add a token set to `src/themes.ts` (`THEMES.<client>`). Change colours only.
   - Light brand colours (turquoise, yellow, tints) are fills only, never text on white.
   - Set the status `text` to the client's dark text colour when the solids are light.
2. Add the client to the `theme` enumeration in `capabilities.json` and to `THEMES` in `src/settings.ts`.
3. Bump the version, then run `npm test` and `npm run package`.

## Test harness
`test/harness.html` is a mock Power BI host with the spec §18 data, in three views: light 1840 × 680, narrow 600 × 400 and dark. To use it:
1. Copy `content.js` / `content.css` out of the packaged `.pbiviz` (`resources/<guid>.pbiviz.json`) as `visual.js` / `visual.css` next to it.
2. Serve the folder on `127.0.0.1`.

The harness logs selection, context-menu, persist and launchUrl calls.

## Project layout
```
src/visual.ts           IVisual: update, fetchMoreData, selection, tooltips, persistence, format model
src/settings.ts         format cards + the per-column "Columns" card (container, fx slice)
src/themes.ts           palette, Light / Dark / Transparent modes, CSS variables, colour maths
src/dataModel.ts        DataView → columns, rows, colours (pure)
src/filtering.ts        search types, bulk terms, number ops, highlight (pure)
src/sorting.ts          comparators, totals (pure)
src/format.ts           minus sign, dates, delta text, mappings (pure)
src/copyText.ts         TSV / column text (pure)
src/clipboard.ts        3-step copy strategy
src/render/table.ts     virtualised table, sticky header / filter row / totals, menus, keyboard, resize
src/render/cells.ts     cell types and display modes
src/render/menus.ts     menus, toast, dialogs
src/render/dom.ts       DOM helpers and outline icons
```
