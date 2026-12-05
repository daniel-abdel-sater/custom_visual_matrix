> Historical spec. The visual is now **Advanced Table** (v2.4.0.0+): the WorkPacks / KENT theme presets below were replaced by one palette with Light / Dark / Transparent modes.

# Power BI Custom Visual Spec — "WorkPacks Table"

A flat, branded table visual for WorkPacks Power BI reports. It is meant to replace the stock Power BI table and adds:

- a search box on every column,
- status pills, data bars and delta cells,
- copy actions,
- client theming.

The design reference is the canvas **"Breakdown Charts Redesign"**, pages **Table · WorkPacks** and **Table · KENT**, boards 1–12.

> **Scope (v1):** a normal table. Every row of the result set is one row in the table.
>
> - **No matrix** and no row grouping or subtotals. A matrix comes later.
> - **Out of scope:**
>   - export (Power BI's own "Export data" still works),
>   - hide column, pin column,
>   - a global search box,
>   - pushing filters to other visuals.

---

## 1. Goal for Claude Code

Build a production-ready custom visual with `pbiviz`. Use TypeScript, a plain DOM table and no heavy UI framework. Deliverables:

1. A `pbiviz` project that builds with `pbiviz package` into `dist/*.pbiviz`.
2. All the behaviour, states and formatting options in this document.
3. A `README.md` covering build, import, field binding, the known limits (§13) and how to add a client theme.

Tooling:

- `npm i -g powerbi-visuals-tools`
- latest `powerbi-visuals-api`
- `powerbi-visuals-utils-formattingmodel` (new format pane)
- `powerbi-visuals-utils-formattingutils` (value formatter)
- `powerbi-visuals-utils-dataviewutils` (dataViewWildcard, used for conditional formatting)
- `powerbi-visuals-utils-tooltiputils`

**Do these first.** Two areas carry the most technical risk. Spike both in a throwaway visual before building the full UI, and write the results into the README:

- **Clipboard (§9):** whether copying works inside Power BI's sandboxed frame.
- **Per-column conditional formatting (§6.3):** whether Power BI's built-in fx works for each column of a table data view.

---

## 2. Data roles & `capabilities.json`

| Role | Kind | Max | Purpose |
|---|---|---|---|
| `values` | GroupingOrMeasure | ∞ | The columns, in field-well order |
| `tooltips` | Measure | 10 | Optional extra fields for the tooltip |

```jsonc
{
  "dataRoles": [
    { "name": "values",   "kind": "GroupingOrMeasure", "displayName": "Columns" },
    { "name": "tooltips", "kind": "Measure",           "displayName": "Tooltips" }
  ],
  "dataViewMappings": [{
    "table": {
      "rows": {
        "select": [ { "for": { "in": "values" } }, { "for": { "in": "tooltips" } } ],
        "dataReductionAlgorithm": { "window": { "count": 30000 } }
      }
    }
  }],
  "sorting": { "custom": {} },
  "supportsHighlight": false,
  "supportsKeyboardFocus": true,
  "supportsLandingPage": true,
  "supportsEmptyDataView": true,
  "supportsMultiVisualSelection": true,
  "tooltips": { "supportedTypes": { "default": true, "canvas": true }, "roles": ["tooltips"] },
  "privileges": []
}
```

- Columns appear in the order of the `values` field well. Column headers use each field's display name, so renaming a field in the well renames the header.
- Turn on `fetchMoreData` for large data (§11).
- Add an `objects` entry for every format card in §14.

---

## 3. Design tokens

Use these tokens only. A client theme replaces **colour tokens only**; sizes and spacing never change.

### 3.1 WorkPacks (default)

| Token | Hex | Token | Hex |
|---|---|---|---|
| `primary` | `#1C75B5` | `lineStrong` | `#C9D6E2` |
| `primaryHover` | `#005E8F` | `border` | `#E2ECF4` |
| `teal` (eyebrows) | `#2196A1` | `gridline` | `#EDF2F7` |
| `ink` | `#14212E` | `canvas` | `#F0F5FA` |
| `text` | `#3A4A5C` | `surface` | `#FFFFFF` |
| `muted` | `#66788A` | `onPrimary` | `#FFFFFF` |

**Status colours.** The solid colour is used for the dot, icon or bar. The tint is the pill or cell background. The text colour is used on the tint.

| Status | Solid | Tint | Text on tint |
|---|---|---|---|
| Positive | `#2E8B6F` | `#E3F2EC` | `#2E8B6F` |
| Warning | `#B07E1F` | `#F8EDD6` | `#8A6216` |
| Negative | `#B8504B` | `#F7E4E2` | `#B8504B` |
| Neutral | `#66788A` | `#EEF1F5` | `#66788A` |
| Not defined | `#C9D6E2` | `#F0F5FA` | `#66788A` |

**Data-viz sequence** (solid / 40% tint):

| Step | Solid | Tint |
|---|---|---|
| 1 | `#1C75B5` | `#A4C8E1` |
| 2 | `#005E8F` | `#99BFD2` |
| 3 | `#2196A1` | `#A6D5D9` |
| 4 | `#57338F` | `#BCADD2` |
| 5 | `#B50069` | `#E199C3` |

> **Contrast note.** Positive and Negative text on their tints is about 4:1, which is below the 4.5:1 guideline. Make the text colour a separate token (`posText`, `negText`) so it can be darkened later, for example to `#226B55` and `#9A3F3B`, without touching the solids.

### 3.2 KENT (client theme)

| Token | Value |
|---|---|
| `primary` | `#211551` |
| `primaryHover` | `#524689` |
| `teal` (eyebrows) | `#524689` |
| `ink`, `text` | `#212322` |
| `muted` | `#8A8D8F` (icons only; it fails contrast as small text) |

Neutral tokens stay the same as WorkPacks.

**KENT status colours.** The solid colour is used for the dot, icon or bar only. All text stays `#212322`.

| Status | Solid | Tint |
|---|---|---|
| Positive | `#2AD2C9` | `#D5F6F4` |
| Warning | `#FED141` | `#FFF5D0` |
| Negative | `#E04F39` | `#FADCD7` |

**KENT data-viz sequence** (solid / tint):

| Step | Solid | Tint |
|---|---|---|
| 1 | `#211551` | `#A6A1B9` |
| 2 | `#2AD2C9` | `#AAEDE9` |
| 3 | `#FED141` | `#FFEDB3` |
| 4 | `#524689` | `#BAB5D0` |
| 5 | `#88DBDF` | `#CFF1F2` |

**Rule:** light brand colours (turquoise, yellow, tints) are used as fills only, never as text on white.

### 3.3 Implementation

- Put the tokens in one `themes.ts`: `{ workpacks: {...}, kent: {...} }`.
- Apply them as CSS custom properties on the root element (`--primary` and so on). All styles read `var(--token)`.
- Add a theme from the format pane: a **Theme** dropdown, plus optional overrides for `primary`, `primaryHover` and `teal`.
- **Font:** `Roboto, Arial, sans-serif`. Custom visuals can't load web fonts, so Roboto only appears where it is installed and everyone else gets Arial. Do not embed the font.
- Every number uses `font-variant-numeric: tabular-nums`.

---

## 4. Anatomy and sizes

```
┌ Card (optional frame): white, 1px border, radius 8, padding 16 ───────────────────────┐
│ CONSTRUCTION (eyebrow 11/700 teal)                                                      │
│ Work packages (16/500 ink) · As of 04 Nov 2026 · 15 packages (12 muted)  [Copy table] [Clear all] │
│ ──────────────────────────────────────────────── 1px border ─────────────────────────── │
│ ┃ ID ⇅ ⋯ │ Description ⇅ ⋯ │ … │ Count ⇅ ⋯ ┃  header 40px, white 13/500 on primary, sticky │
│ ┃[*ab*][Search…]│[*ab*][Search…]│[All ▾]│[≥][…]┃  filter row 36px on canvas, sticky       │
│   rows 40px (compact 32px), 1px border divider, hover = canvas                          │
│ ━ Total row (2px ink rule, 14/700 ink), sticky bottom                                   │
│ Showing 5 of 15 · ↺ Clear column filters           Tip: paste a list… right-click to copy │
└─────────────────────────────────────────────────────────────────────────────────────────┘
```

**Header strip**

- Eyebrow, title and context text all come from the format pane (§14). The context can include `{shown}` and `{total}` placeholders.
- Buttons on the right: **Copy table** and **Clear all**, as ghost buttons in `primary`, 28px high, radius 6.
- When the visual is narrower than 720px, both become 28×28 icon buttons with a 1px `lineStrong` border.

**Table frame**

- 1px `lineStrong` border, radius 6.
- The frame has its own scroll area. Thin scrollbar: a 6px thumb in `lineStrong` (`primary` on hover), transparent track, no arrow buttons, 4px gap, minimum thumb height 32px.

**Header row**

- 40px high, `primary` background, white 13/500 text.
- Text columns are left-aligned, numbers right-aligned, status and icon columns centred.
- On hover the cell background becomes `primaryHover` and two controls appear: a ⋯ column-menu button and a resize handle (§8.3).
- Sort icon: ⇅ at 70% opacity. On the sorted column it becomes ↑ or ↓ at 100%, and the header text turns bold.

**Filter row**

- 36px high (32px compact), `canvas` background, 1px `lineStrong` line underneath.
- Sticky directly under the header.
- The controls are described in §7.

**Rows**

- White background, 1px `border` divider, 12px padding left and right.
- Text is single-line with "…" by default. Wrap is per column (§6.4).
- **Hover:** `canvas` background.
- **Selected:** a 3px `primary` bar on the left edge (`box-shadow: inset 3px 0 0`) and text weight 500. Other rows keep full opacity.
- **Keyboard focus:** a 2px `primary` outline, inset.

**Total row**

- Sticky at the bottom, white background, a 2px `ink` line above, 14/700 `ink`.
- Each column chooses its total: Sum, Average, Min, Max, Count or None (§14).

**Footer**

- 12/400 `muted`.
- Shows `Showing {shown} of {total}`. When any column filter is active, a ghost **↺ Clear column filters** button appears.
- A hint text sits on the right and can be switched off.

**Floating layers** (tooltip, menus, copy confirmation)

- White, 1px `border`, radius 6, shadow `0 4px 12px rgba(20,33,46,.12)`.
- These are the only elements with a shadow.

---

## 5. Cell types

Set per column in the format pane under **Column type**. "Auto" picks Number, Date or Text from the field's data type, and Link when the field's data category is Web URL.

| Type | Rendering |
|---|---|
| **Text** | 14/400 `text`, ellipsis, full text in a native `title` tooltip. Blank values show **–** in `muted` |
| **ID / drill link** | 14/500 `primary`, underlined on hover. Use it for the first column when *Style as link* is on. Clicking it selects the row; right-click opens the menu (§10) |
| **Number** | Right-aligned. Use the model's format string. Negatives use a true minus sign (−), never brackets. Blank shows **–** |
| **Percent** | From the format string (e.g. `0.0%`), right-aligned |
| **Date** | The model's format string. If it has none, use `dd MMM yyyy` |
| **Status** | Text value. Its colour comes from the fx rule (§6.3) and it shows as a pill by default |
| **Delta** | ▲ or ▼, then the formatted value (e.g. `+2.6 pts`). Positive uses the Positive colour and negative the Negative colour. The triangle is in the solid colour; the text uses the status text colour (`ink` in KENT). Zero shows no triangle, in `muted`. The suffix is set in the format pane |
| **Icon flag** | A 16px outline icon in the status solid colour, centred, with a tooltip. Icon set: `hold`, `hse`, `material`, `warning`, `info`, `check`. The text value maps to an icon through the format pane; unknown or blank shows **–** |
| **Link (URL)** | A ↗ icon plus the file name or text in `primary` 500, with ellipsis. Clicking calls `host.launchUrl(url)`; never use `window.open`. Blank shows **–** |

---

## 6. Per-column formatting

Every setting in this section is set **per column** in the format pane. Use the column selector `selector: { metadata: queryName }`. Each card shows an "Apply settings to [column]" dropdown, as in canvas board 11.

### 6.1 Display as

| Option | Allowed for | Rendering |
|---|---|---|
| **None** (default) | all | Plain text. With an fx colour, the **text** takes the colour (status text colour, weight 500) |
| **Pill** | text, status, date, number | Radius 999, 22px high, 0 8px padding, 12/500. Tint background, solid ● dot, text in the status text colour. Colour plus text, never colour alone |
| **Bar** | numbers only (disable the option for others) | A 6px track in `gridline`, radius 3. The fill uses the colour and has square left corners and radius 3 on the right end. The value sits to the right, minimum 48px wide. Width = value ÷ column max of the loaded rows, or a fixed max set in the pane. Percent columns use 0–100% |
| **Background** | all | The **whole cell** gets the tint. Text stays `ink` or `text`. Never fill a cell with a solid colour |

Delta, Icon and Link columns ignore Display-as.

### 6.2 Colour: fixed or fx

- **Fixed colour:** choose a token: Primary, data-viz steps 1–5, or a status colour. Plain hex is not allowed, so theming keeps working.
- **fx (conditional formatting):** use **Power BI's built-in conditional formatting**. Do not build a custom rules editor. Board 11 on the canvas is a reference for the behaviour, not a screen to build.

### 6.3 Implementing fx

1. **Format pane setup.** In the formatting model, give the column's colour slice:
   - `instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule`
   - the selector `dataViewWildcard.createDataViewWildcardSelector(DataViewWildcardMatchingOption.InstancesAndTotals)`, combined with the column's `metadata` selector
   - `altConstantSelector` set to the column's metadata selector

   This puts the native **fx** button next to the colour.
2. **Read the rule results.** Power BI works out the rule for every row and returns the result in the data view's per-row objects. Read it while building rows. Map the colour Power BI returns to the nearest theme token if it matches one exactly. Otherwise use it as the solid colour and derive the tint at 40% on white for pills and backgrounds.
3. **Spike first.** Confirm that per-column rules come through with the `table` mapping. If they don't, document the limitation and fall back to rules on the **Status** column only, using a format-pane mapping from value to token. Report this back before going further.

### 6.4 Wrap, width, alignment

- **Wrap text** (toggle, also in the column ⋯ menu): `white-space: normal`, clamp to 2 lines (`-webkit-line-clamp: 2`), 8px vertical padding. The row grows from its minimum height.
- **Width:** see §8.3.
- **Alignment:** Auto, Left, Centre or Right. Auto follows the defaults in §4.

---

## 7. Column search (filter row)

Every column gets a search control. Searches only filter **this table**: they do **not** apply Power BI filters to other visuals. All searches are combined with AND.

### 7.1 Text and date columns

The control has two parts: a **search-type button** (38px wide) and the input.

| Button | Type | Rule (case-insensitive) |
|---|---|---|
| `*ab*` | Contains (default) | value contains the term |
| `=` | Exact match | value equals the term |
| `ab*` | Starts with | value starts with the term |
| `*ab` | Ends with | value ends with the term |
| `≠ ∅` | Not blank | value is not empty; the input is disabled and shows "Not blank" |
| `∅` | Is empty | value is empty; the input is disabled and shows "Is empty" |

- **Bulk search.** Split the input on `,`, `;` or a new line. A row matches if **any** term matches.
- **Pasting a list.** If the pasted text has line breaks, stop the default paste and add the lines to the box as a comma list.
- **Highlight.** The first matching part of the text is shown bold in `primary`, in the right position for the search type.
- **Button state.** The type button uses `primary` text and border with a `canvas` fill whenever the type isn't Contains.
- **Type menu.** Clicking the button opens a floating menu headed "Search type" (eyebrow style), one radio item per type, with a check on the current one.
- **Active indicator.** One term shows a 6px `primary` dot inside the input on the left. Two or more terms show a `primary` count badge instead (e.g. "3"). Either way, a ✕ appears on the right to clear the column, which also resets the type to Contains.
- **Focus.** 1px `primary` border plus a 2px `primary` ring at 20% opacity.
- **Date columns** search the formatted text (e.g. "Nov 2026").

### 7.2 Number columns

- An operator dropdown (`≥`, `≤`, `=`) in front of the value.
- With `=`, bulk values are allowed: "100, 250" matches either.
- Values are parsed after removing thousand separators. Blank cells never match a number filter.

### 7.3 Status and icon columns

- A dropdown with "All" plus the distinct values found in the loaded rows. Icon columns use the icon names, plus "None".

### 7.4 Format-pane options

- Show filter row (on/off).
- Default search type.
- Show search-type button (on/off).
- Bulk search (on/off).
- Footer hint text (on/off).

---

## 8. Sorting, menus, width

### 8.1 Sorting

- Clicking a header cycles through ascending, descending, and back to ascending. Sorting is single-column, done locally on the loaded rows.
- Use natural ordering: numbers as numbers, dates as dates, and blanks always last.
- Status sorts by the order of its fx rules if that's available, otherwise A→Z.
- Set `aria-sort` on every header cell.

### 8.2 Column ⋯ menu

The menu has three sections, each headed by an eyebrow label:

- **Sort:** Sort ascending · Sort descending · Clear sort
- **Copy:** Copy column
- **Layout:** Wrap text (checkbox) · Reset column width

The last item is **Clear all sorting and filters**.

- Do **not** add Hide column or Pin column; Power BI wouldn't keep them after a refresh.
- Open menus close on an outside click or Esc.
- Keyboard: arrow keys move between items, Enter selects.

### 8.3 Column width (resize)

- A 9px-wide invisible handle sits on the right edge of each header cell. It shows a 1px white line at 40% opacity when the header is hovered, and a full-height 2px white line while dragging.
- **Drag** to resize, minimum 60px. While dragging, divide mouse movement by the visual's zoom level (`getBoundingClientRect().width / offsetWidth`).
- **Double-click** the handle, or choose *Reset column width*, to go back to the default.
- **Keyboard:** the handle can take focus (`role="separator"`). ← and → change the width by 10px.
- **Default widths:** the format pane width (px) if set. Otherwise widths are estimated from the header and sample values; one Text column takes the remaining space.

---

## 9. Copy

| Action | Where | What gets copied |
|---|---|---|
| **Copy value** | Right-click a cell › Copy value; Ctrl+C on the focused cell | The cell's formatted text |
| **Copy column** | Right-click a cell › Copy column; column ⋯ menu | Header, then each value on its own line, for the **currently shown** rows (after filters, in the current sort) |
| **Copy table with headers** | Right-click a cell › Copy table with headers; **Copy table** button | Tab-separated, header row first, then the shown rows, using formatted values. It pastes cleanly into Excel |

- After copying, show a confirmation pinned to the bottom centre for 2.4s: ✓ in the Positive colour plus the message. For example: `Copied column "Count" · 15 values` or `Copied table with headers · 15 rows × 10 columns`. Use `role="status"`.
- **Clipboard strategy** (this is the spike):
  1. Try `navigator.clipboard.writeText()`.
  2. If that fails, put the text in a hidden `<textarea>`, select it, and call `document.execCommand('copy')`.
  3. If both fail, which can happen in the Power BI sandbox, open a small dialog with the text in a read-only textarea, already selected, and the hint "Press Ctrl+C to copy".
- **Large tables.** Above 10,000 rows, ask for confirmation first.
- Each copy action can be switched on or off in the format pane, so tenant admins who restrict data export can turn them off.

---

## 10. Selection, context menu, tooltips

- **Row click:** `selectionManager.select(rowSelectionId)`, which cross-filters other visuals.
  - Build each row's ID with `host.createSelectionIdBuilder().withTable(table, rowIndex).createSelectionId()`.
  - Ctrl/Cmd+click adds to the selection.
  - Clicking the same row again, or empty space, clears it.
  - Restore the selection on `update()`, and register `registerOnSelectCallback` for bookmarks.
- **Right-click a cell:** opens **our** floating menu with:
  - Copy value
  - Copy column
  - Copy table with headers
  - a divider
  - **"More options…"**, which calls `selectionManager.showContextMenu(rowSelectionId, {x, y})` to open Power BI's own menu with drillthrough, *Include*/*Exclude* and so on.

  Shift+right-click goes straight to Power BI's menu. The menu shows "Ctrl+C" next to Copy value.
- **Tooltips:**
  - Hovering a row calls `host.tooltipService.show` with the row's column values plus the `tooltips` fields. Report-page tooltips are supported through `tooltips.supportedTypes.canvas`.
  - Status cells use the design's tooltip layout: ID as the title, then Status, Due date, Schedule note and Progress.
  - Text that's cut off shows its full value in the tooltip.

---

## 11. Large data

- **Data window.** Load in 30,000-row segments with `host.fetchMoreData(true)`, keep fetching until done or until the **row limit** set in the format pane (default 100,000) is reached, and show the Loading state while it runs. Footer while loading: `Loading… 60,000 rows`. When the limit is reached, say so: `Showing first 100,000 rows`.
- **Virtualisation.** Draw only the visible rows plus 20 above and below. Use a fixed row height, which is variable when wrap is on, so measure and cache the heights. The header, filter row and total row stay sticky.
- **Local work.** Search, sort, copy and totals all run on the loaded rows, and the footer counts reflect that.
- **Speed.** Wait 150ms after typing before filtering. Pre-build a lower-case search string for each cell.
- **Budget:** a refresh at 100,000 rows and 10 columns takes less than 300ms after the data arrives, and typing a search filters in less than 100ms.

---

## 12. States

| State | When | Rendering |
|---|---|---|
| Landing | No fields bound | Centred text: "Add fields to **Columns** to build the table." |
| Loading | First load or `fetchMoreData` running | 6 skeleton rows: bars in `gridline`, radius 3, a soft pulse (1.4s, opacity 1→0.45), status cells as pill shapes. Header and filter row stay visible |
| Empty | Data loaded but 0 rows after search, or empty data | Keep the header. Body: a dashed `lineStrong` box with a funnel icon, "No data for the current filters", a `muted` hint, and a ghost **↺ Reset filters** button |
| Error | Exception while drawing or bad data | A panel in the Negative tint with a "!" icon in the Negative solid, "Couldn't load this table", a plain-language reason, a reference code, and an outlined **Retry** button that draws the table again |
| High contrast | `host.colorPalette.isHighContrast` | Use only the host's foreground, background and foregroundSelected colours. Keep borders, the focus ring and the selected bar visible. Pills become outlined. Bars use the foreground colour |

---

## 13. What persists

| Thing | Persists after refresh / save? | How |
|---|---|---|
| Sort column and direction | **Yes** | `host.persistProperties` (hidden object `state.sortKey` and `state.sortDir`) |
| Column widths | **Yes** | `persistProperties` (`state.widths` as JSON keyed by queryName) |
| Wrap per column | **Yes** | It's a format-pane setting |
| Column searches and search types | **No**: they reset on refresh or reopen | Kept only in visual memory |
| Selection | Power BI handles it | The selection manager and bookmarks |

Write `persistProperties` only when the user changes something, never inside `update()`, to avoid an endless update loop.

---

## 14. Format pane (new formatting model)

| Card | Settings |
|---|---|
| **Theme** | Theme (WorkPacks / KENT); overrides for primary, primaryHover and teal |
| **Header strip** | Show; eyebrow text; title text; context text (with `{shown}` and `{total}`); show Copy table; show Clear all |
| **Columns** (per column via "Apply settings to") | Column type (§5); Display as (§6.1); Colour (fixed token **or fx**); Wrap text; Alignment; Width (px, 0 = auto); Bar max (auto/fixed); Total (Sum/Average/Min/Max/Count/None); Delta suffix; Icon mapping (text → icon); Style as link (first column) |
| **Column search** | Show filter row; Default search type; Show search-type button; Bulk search; Footer hint |
| **Copy** | Copy value; Copy column; Copy table with headers; Large copy confirmation threshold |
| **Rows** | Density (Comfortable 40 / Compact 32); Divider on/off; Vertical gridlines (`gridline`) |
| **Total row** | Show; Label text ("Total") |
| **Data** | Row limit (30,000–500,000) |
| **Card frame** | Show border and radius (default off, since Power BI's container usually draws it) |

---

## 15. Responsiveness

| Visual width | Behaviour |
|---|---|
| ≥ 720px | Full header strip and text buttons |
| < 720px | Icon-only buttons; context text hidden; the table scrolls sideways when the columns don't fit. Column widths are kept; Text columns shrink first, to a minimum of 120px |
| < 400px or height < 240px | Hide the filter row (a funnel icon button in the header strip toggles it) |

Canvas board 8 shows the 600×400 side card.

---

## 16. Accessibility

- The visual uses real `<table>`, `<thead>`, `<tbody>` and `<tfoot>`, with header cells marked `scope="col"`.
- Sort and menu controls are real `<button>` elements, and filter inputs have an `aria-label` such as "Search Description (separate values with commas)".
- Rows can take focus. Arrow keys move between cells; Enter selects the row; the Menu key or Shift+F10 opens the cell menu.
- Icons have `role="img"` with an `aria-label`, or `aria-hidden` when decorative.
- Colour is never the only signal: pills and flags carry text or a tooltip.
- Respect `prefers-reduced-motion` by turning off the pulse and transitions.

---

## 17. Project structure

```
workpacksTable/
├─ capabilities.json
├─ pbiviz.json
├─ assets/icon.png
├─ style/visual.less           # layout only; colours via CSS variables
├─ src/
│  ├─ visual.ts                # IVisual: constructor, update, getFormattingModel, persistence
│  ├─ settings.ts              # formatting model cards (§14), per-column containers
│  ├─ themes.ts                # token sets (§3)
│  ├─ dataModel.ts             # DataView → columns + rows + selection IDs + fx colours (pure)
│  ├─ filtering.ts             # search types, bulk terms, number ops, highlight ranges (pure)
│  ├─ sorting.ts               # comparators (pure)
│  ├─ render/table.ts          # virtualised DOM table, sticky header/filter/total
│  ├─ render/cells.ts          # cell types + display modes (§5, §6)
│  ├─ render/menus.ts          # column menu, search-type menu, cell menu, toast
│  ├─ clipboard.ts             # 3-step copy strategy (§9)
│  └─ interactions.ts          # selection, context menu, tooltips, keyboard, resize
├─ test/ (filtering, sorting, dataModel, clipboard TSV)
└─ README.md
```

---

## 18. Test data

These 15 rows match the canvas. "Today" is 04 Nov 2026.

| ID | Description | Discipline | Status | Progress | Δ Week | Due | Flag | Document | Count |
|---|---|---|---|---|---|---|---|---|---|
| CWP-1000-CV-001 | Underground foundations, Zone A | Civil | On track | 100% | 0.0 | 2026-08-14 | | CWP-1000-CV-001-IFC.pdf | 1240 |
| CWP-1000-CV-002 | Paving and drainage | Civil | At risk | 64% | +2.6 | 2026-11-20 | | …-IFC.pdf | 980 |
| CWP-2000-PI-001 | Piperack spools, level 1 | Piping | On track | 72% | +3.1 | 2026-11-28 | | …-IFC.pdf | 2150 |
| CWP-2000-PI-002 | Piperack spools, level 2 | Piping | Late | 38% | −1.4 | 2026-10-30 | | …-IFC.pdf | 2310 |
| CWP-3000-PI-003 | Electrolyzer tie-ins | Piping | No forecast | 0% | 0.0 | 2027-01-15 | | …-IFC.pdf | 1480 |
| CWP-3000-EL-001 | Cable tray installation | Electrical | On track | 81% | +4.2 | 2026-11-12 | | …-IFC.pdf | 1120 |
| CWP-3000-EL-002 | MV cable pulling | Electrical | Late | 22% | −0.8 | 2026-10-22 | hold | …-IFC.pdf | 1640 |
| CWP-4000-EL-003 | Lighting and small power | *(blank)* | Not defined | 0% | 0.0 | 2027-02-05 | | *(blank)* | *(blank)* |
| CWP-2000-ME-001 | Compressor setting | Mechanical | On track | 100% | 0.0 | 2026-09-30 | | …-IFC.pdf | 890 |
| CWP-6000-ME-002 | Hydrogen storage vessels | Mechanical | At risk | 55% | +1.9 | 2026-12-10 | material | …-IFC.pdf | 1380 |
| CWP-4000-IN-001 | Field instruments, demin package | Instrumentation | At risk | 47% | +2.2 | 2026-11-06 | | …-IFC.pdf | 940 |
| CWP-5000-ST-001 | Primary rack steel | Structural | On track | 100% | 0.0 | 2026-07-25 | | …-IFC.pdf | 2020 |
| CWP-3000-IN-002 | Electrolyzer analyser shelters | Instrumentation | No forecast | 12% | +0.6 | 2027-01-08 | | *(blank)* | 610 |
| CWP-6000-PI-004 | Hydrogen header and cable crossings | Piping | Late | 51% | −2.1 | 2026-10-15 | hse | …-IFC.pdf | 1760 |
| CWP-5000-EL-004 | Rack cable ladder and earthing | Electrical | On track | 68% | +3.4 | 2026-12-02 | | …-IFC.pdf | 1290 |

**Expected results** for unit tests:

| Search | Rows returned |
|---|---|
| ID *Starts with* `CWP-3000, CWP-6000` and Count `≥ 1,000` | 5: PI-003, EL-001, EL-002, ME-002, PI-004 |
| Description *Contains* `cable` | 4 |
| Discipline *Is empty* | 1 (EL-003) |
| Discipline *Not blank* | 14 |
| ID *Ends with* `-001` | 6 |
| ID *Exact* `cwp-2000-pi-002` | 1 (search ignores case) |

**Totals** with no filter:

- Count sum = 19,810 (the blank is ignored).
- Progress, weighted by Count = 58%.

**Overdue** (Negative fx on Due date): PI-002, EL-002 and PI-004.

---

## 19. Acceptance criteria

- [ ] `pbiviz package` builds cleanly and the visual imports into Power BI Desktop and the Service.
- [ ] It's a flat table. Columns follow the field-well order and headers follow the display names.
- [ ] The header, filter row and total row stay in place while the body scrolls, and the custom scrollbar matches §4.
- [ ] Every column has a search control. Text and date columns support all six search types and bulk terms (comma, semicolon, new line, pasted list), with highlighting, dot or count badge, and ✕ clear.
- [ ] Searches affect this table only and reset after a refresh.
- [ ] Sort works from the header and the ⋯ menu. Clear sort works per column, and *Clear all* resets sort, searches and selection. Sort and widths survive a refresh.
- [ ] The ⋯ menu has no Hide or Pin items, and there's no Export button.
- [ ] Display as None, Pill, Bar and Background work per column; Bar is offered for numbers only.
- [ ] Colour can be a fixed token or Power BI's **built-in fx**, with the result of the spike in §6.3 written down.
- [ ] Delta, Icon flag and Link cells render as in §5. Links open through `host.launchUrl`.
- [ ] Wrap text clamps at 2 lines. Columns resize by mouse and keyboard, and double-click resets the width.
- [ ] Copy value, Copy column and Copy table with headers work in Desktop and the Service, or fall back to the manual-copy dialog. The confirmation message shows each time.
- [ ] Row click cross-filters other visuals. Right-click shows our menu, and *More options…* opens Power BI's menu with drillthrough.
- [ ] Numbers and dates use the model's format strings. Blanks show –, and negatives use a true minus.
- [ ] Data over 30,000 rows loads in segments with the Loading state, the row limit is respected, and scrolling 100,000 rows stays smooth.
- [ ] The Loading, Empty, Error, Landing and High-contrast states match §12.
- [ ] The WorkPacks and KENT themes switch only colours, and both match the canvas boards.
- [ ] The unit tests in §18 pass.
