# Advanced Table — User Documentation

## Contents

- [Quick start](#quick-start)
- [Glossary](#glossary)
- [What it does](#what-it-does)
- [Fields](#fields)
  - [Columns](#columns)
  - [Tooltips](#tooltips)
  - [Total rows](#total-rows)
- [Column types](#column-types)
- [Sample data model](#sample-data-model)
- [Conditional formatting with DAX (Advanced)](#conditional-formatting-with-dax-advanced)
  - [How it works](#how-it-works)
  - [Bar and pill colours](#bar-and-pill-colours)
  - [Flags and font colours](#flags-and-font-colours)
- [Settings](#settings)
  - [Theme](#theme)
  - [Header strip](#header-strip)
  - [Columns (format card)](#columns-format-card)
  - [Column headers](#column-headers)
  - [Column search](#column-search)
  - [Copy](#copy)
  - [Rows](#rows)
  - [Total row](#total-row)
  - [Data](#data)
  - [Card frame](#card-frame)
- [Searching and filtering](#searching-and-filtering)
- [Copy and export](#copy-and-export)
- [Interaction](#interaction)
- [Common gotchas](#common-gotchas)
- [Tips](#tips)
- [Support](#support)

---

## Quick start

Three steps to a working table. Everything else is optional and explained below.

1. Drag your **columns and measures** (e.g. Project, Owner, Status, Budget, Progress %) into the `Columns` field, in the order you want them.
2. Each column picks its type on its own: dates become dates, numbers formatted numbers, a column named "Status" becomes coloured pills, the first column becomes a link-styled ID.
3. That's it: a flat table with a search box on every column, sorting, a total row and copy / export buttons.

> Want a column drawn as bars or pills? Open **Format › Columns**, pick the column in *Apply settings to* and set **Display as**. Want colours driven by your data? See [Conditional formatting with DAX](#conditional-formatting-with-dax-advanced).

---

## Glossary

| Term | Meaning in Advanced Table |
|---|---|
| **Column type** | How a column's values are read and drawn: Text, ID / drill link, Number, Percent, Date, Status, Delta, Icon flag or Link (URL). *Auto* picks one for you. |
| **Display as** | How a number or text value is painted: plain (None), a **Pill** (dot + tinted fill) or a **Bar** inside the cell. |
| **Header strip** | The band above the table with the eyebrow, title, context text and the Copy table / Export / Clear all buttons. |
| **Filter row** | The row of search boxes under the column headers, one per column. |
| **Colour token** | A palette name used in *Value colours*: `primary`, `dv1`–`dv5`, `positive`, `warning`, `negative`, `neutral`, `notDefined`. |
| **Colour slot** | A per-column colour picker (Font, Background, Bar or Pill colour) that also accepts **fx**. |
| **fx** | Power BI's conditional-formatting button next to a colour picker. Advanced Table reads the *Field value* style per row. |
| **Loaded rows** | The rows Power BI has sent so far. Power BI sends 500 at a time; more arrive as you scroll or click *Load all*. |

---

## What it does

- **A search box on every column**, with text, number and date search types, bulk search (paste a list) and a value checklist.
- **Typed cells**: status pills, in-cell data bars, ▲▼ deltas, overdue clocks, icon flags, links and URLs.
- **Copy and export**: copy a value, a column, distinct values or the whole table; export the shown rows to Excel (with formatting) or CSV.
- **Sticky header, frozen columns, header groups and a total row** (Sum, Average, Weighted average, Min, Max or Count).
- **Light, Dark and Transparent modes**, per-column header colours and text sizes, and per-row colours through fx.

---

## Fields

### Columns

**What it does:** Every field you drop here becomes one table column, in well order. Each row of the result is one table row (a flat table: no subtotals, no matrix).

**How to use:** Drag columns and measures into `Columns`. Rename a field in the well to change its header text. Add a unique key (e.g. `Projects[Project ID]`) when Power BI would otherwise merge identical rows, then hide it with **Show column** off.

**Typical binding:** `Projects[Project ID]`, `Projects[Project]`, `Projects[Owner]`, `Projects[Status]`, `Projects[Due date]`, `[Budget]`, `[Progress %]`, `[Variance pts]`.

### Tooltips

**What it does:** Up to 10 extra measures shown in Power BI's tooltip, after the row's own column values.

**How to use:** Drag measures into `Tooltips`. They don't add table columns.

**Typical binding:** `[Spent]`, `[Remaining]`.

### Total rows

**What it does:** Optional. A measure returning the full row count, so the footer can say "Showing 500 of 12,431 rows" while Power BI is still sending rows in batches.

**How to use:** Drag one measure into `Total rows`. Without it the footer says "of first N rows · more on scroll" until every row is loaded.

**Typical binding:** `[Total rows]` (see [Sample data model](#sample-data-model)).

---

## Column types

*Auto* (the default) picks the type from the field. Change it in **Format › Columns › Column type**.

| Type | Auto picks it when | Drawn as |
|---|---|---|
| **ID / drill link** | First visible column (unless *Style as link* is off) | Link-styled text |
| **Text** | Any other text column | Plain text |
| **Number** | Numeric field | Formatted number, true minus sign |
| **Percent** | Numeric field whose format string has `%` | Formatted percent |
| **Date** | Date field | Date in the field's format string, or `19 Oct 2026` (dd MMM yyyy) when it has none; a negative-coloured date gets a clock (overdue) |
| **Status** | Text field whose name contains "status" | Pill: on track = green, at risk = amber, late = red, no forecast = grey |
| **Delta** | Set by hand | ▲ / ▼ by sign, plus an optional suffix (e.g. `+2.6 pts`) |
| **Icon flag** | Set by hand | One icon (Warning, HSE, On hold, Material, Info, Check) on every row with a value |
| **Link (URL)** | Field with the Web URL data category | ↗ link that opens the URL |

**Icon flag:** the icon shows wherever the measure returns a value (any number, 0 included, any text, or true). Blank or false stays empty, so write the measure as `IF ( <condition>, 1 )` with no ELSE.

---

## Sample data model

All examples use one table and a few measures:

```
┌──────────────────────────── Projects ────────────────────────────┐
│ Project ID │ Project │ Owner │ Status │ Due date │ Budget │ Spent │
│ Progress   │ Website                                              │
└──────────────────────────────────────────────────────────────────┘
```

```DAX
Budget        = SUM ( Projects[Budget] )
Spent         = SUM ( Projects[Spent] )
Progress %    = DIVIDE ( SUM ( Projects[Progress] ), COUNTROWS ( Projects ) )
Variance pts  = ( [Progress %] - DIVIDE ( [Spent], [Budget] ) ) * 100
Total rows    = CALCULATE ( COUNTROWS ( Projects ), ALLSELECTED () )
```

`Projects[Status]` holds On track / At risk / Late / No forecast. Bind columns such as `Projects[Owner]` as columns, and the measures above as measures.

---

## Conditional formatting with DAX (Advanced)

> **Advanced — skip unless you want data-driven colours.** Without any DAX, status words, deltas, icon flags and *Value colours* already colour the table.

### How it works

- Every column has colour **slots** in **Format › Columns** (pick the column in *Apply settings to*): **Font colour** and **Background colour** always, plus **Bar colour** when Display as = Bar or **Pill colour** when Display as = Pill.
- Click **fx** on a slot, choose **Format style › Field value** and pick a measure that returns a hex colour (`"#B8504B"`). It is evaluated for every row.
- **Rules** and **Gradient** styles are not delivered to custom table visuals by Power BI; write the rule in DAX and use Field value.
- First match wins per cell: fx value → the slot's constant colour → *Value colours* → the built-in defaults (status words, delta sign, icon role, Primary for bars).
- A **Pill** or **Bar** colour equal to a palette colour (`#2E8B6F` positive, `#B07E1F` warning, `#B8504B` negative) follows that colour into Dark and Transparent mode. Font and Background colours are used exactly as returned.
- Up to 30 columns get colour slots. Slots follow the column's position in the well: moving a field moves its colours.

### Bar and pill colours

Colour each row's bar by a rule:

```DAX
Progress Colour =
SWITCH (
    TRUE (),
    [Variance pts] >= 0, "#2E8B6F",
    [Variance pts] > -8, "#B07E1F",
    "#B8504B"
)
```

With Progress % set to Display as = **Bar**, set its **Bar colour › fx › Field value** to `[Progress Colour]`: on-plan rows turn green, slipping rows amber, late rows red.

Colour a pill by a rule that isn't in the status text itself:

```DAX
Status Colour =
SWITCH (
    TRUE (),
    [Progress %] >= 0.9, "#2E8B6F",
    [Variance pts] < -10, "#B8504B",
    "#B07E1F"
)
```

Set the Status column's **Pill colour › fx › Field value** to `[Status Colour]`. The dot takes the colour and the fill is an automatic light tint of it.

### Flags and font colours

```DAX
Overdue flag = IF ( MAX ( Projects[Due date] ) < TODAY () && [Progress %] < 1, 1 )
Overdue Colour = IF ( [Overdue flag] = 1, "#F7E4E2" )
```

Add `[Overdue flag]` as a column with Column type = **Icon flag**. Use `[Overdue Colour]` (the light negative tint) on the Due date column's **Background colour** fx: those dates get a red tint and the overdue clock. Background colours don't change with Mode, so pick a tint that suits the mode you use.

---

## Settings

> **Five settings you'll touch most**
> 1. **Columns › Display as** — Pill or Bar for the chosen column.
> 2. **Columns › Column type** — fix a column Auto read wrongly (e.g. Delta, Icon flag).
> 3. **Theme › Mode** — Light, Dark or Transparent.
> 4. **Columns › Frozen columns** — keep the first N columns in place while scrolling sideways.
> 5. **Rows › Density** — Comfortable (40 px) or Compact (32 px).

### Theme

- **Mode** — Light (default), Dark or Transparent (the report page shows through).
- **Primary override / Primary hover override** — colour of links, buttons and selection (default near-black in Light, white in Dark).
- **Eyebrow override** — colour of the eyebrow text in the header strip.

### Header strip

- **Show** (on) — the band above the table.
- **Eyebrow**, **Title** — short labels (e.g. PORTFOLIO / Projects).
- **Context text** (`{total} rows`) — `{shown}` = rows after searches, `{total}` = all rows.
- **Copy table button**, **Clear all button**, **Export button (Excel / CSV)** — all on.

### Columns (format card)

Whole table: **Column sizing** (Grow to fit, Equal widths, Fit to content) and **Frozen columns** (0–5).

Per column (*Apply settings to*): **Show column**, **Column type**, **Display as** (Auto, None, Pill, Bar), the colour slots, **Value colours (fallback)** (e.g. `On track=positive; Late=negative`), **Header background / text colour / text size**, **Value text size**, **Header group** (adjacent columns with the same text share a band), **Wrap text (max 2 lines)**, **Alignment**, **Width** (px, 0 = auto).

Numbers also get **Bar max**, **Total** (Auto, None, Sum, Average, Weighted average, Min, Max, Count) and **Weight by**. Text and ID columns get **Link URL** (`https://…/{value}`, other columns as `{Column name}`). Delta columns get **Delta suffix**; Icon flag columns get **Icon**. The first visible column gets **Style as link**.

### Column headers

- **Background**, **Text colour** — one colour for every header (empty = follows Mode).
- **Text size (px)** — 13. Larger text makes the header taller.

### Column search

- **Show filter row** (on), **Default search type** (Contains, Exact match, Starts with, Ends with).
- **Show search-type button** (on), **Bulk search (comma, ; or new line)** (on).
- **Footer hint** (on) and **Hint text**.

### Copy

- **Copy value**, **Copy column**, **Copy table with headers** — all on.
- **Confirm copies above (rows)** — 10,000.

### Rows

- **Density** — Comfortable (40px) or Compact (32px).
- **Value text size (px)** — 14. Larger text makes rows taller.
- **Row dividers** (on), **Vertical gridlines** (off).

### Total row

- **Show** (on) and **Label** (Total). Each column's total comes from its **Total** setting; totals use the rows currently shown.

### Data

- **Row limit** — 100,000 (30,000–500,000): how far *Load all* and scrolling keep fetching.
- **Show fx diagnostics** (off) — a panel that shows which colour slots and fx columns arrived.

### Card frame

- **Show border and radius** (off) — the Power BI visual container usually draws the border.

---

## Searching and filtering

- **Text:** Contains, Does not contain, Equals, Does not equal, Starts with, Ends with, Not blank, Is empty.
- **Numbers:** Equals, Does not equal, Less than, Greater than, ≤, ≥, Between (Min / Max).
- **Dates:** On, On or after, On or before, Between (From / To), Not blank, Is empty, with a date picker.
- **Bulk search:** paste a list or separate terms with commas, `;` or new lines to match any of them.
- **Value checklist:** the filter icon at the end of each search box lists the column's values with counts, a search box, *Select all* and (Blank).
- Searches across columns combine with AND, matches are highlighted, and *Clear column filters* in the footer resets them. Searches stay in this table and reset on refresh.

---

## Copy and export

- **Right-click a cell:** Copy value (Ctrl+C), Copy column, Copy distinct values, Copy table with headers, and More options… (Power BI's own menu).
- **Column ⋯ menu:** Sort ascending / descending, Clear sort, Copy column, Copy distinct values, Wrap text, Reset column width, Clear all sorting and filters.
- **Export** (header strip): **Excel (.xlsx)** keeps header colours, header groups, frozen panes, an AutoFilter, cell colours, number formats, data bars, links and the total row; **CSV** gives raw values. Both export the shown rows and visible columns.
- Export uses Power BI's download service: your tenant admin must allow downloads from custom visuals, and Power BI shows its own confirmation.

---

## Interaction

- **Click a row** to cross-filter the report; Ctrl+click adds rows. Click it again to clear.
- **Sort:** click a header. Power BI sorts the query too, so the first 500 rows are the real top rows. The sort is saved with the report.
- **Resize:** drag a header edge. The width is saved as that column's **Width** setting.
- **Keyboard:** arrow keys, Page Up / Down, Home / End move between cells; Enter or Space selects the row; Shift+F10 opens the cell menu.
- **Load all:** the header-strip button fetches every row up to **Data › Row limit**.

---

## Common gotchas

- **Rows are missing or merged.** Power BI groups identical rows. Add a unique key such as `Projects[Project ID]` and set its **Show column** off.
- **Search or totals miss rows.** They work on loaded rows only. Scroll down or click **Load all**; bind [Total rows](#total-rows) to see the full count.
- **A colour moved to another column.** Colour slots follow well position. Move the field back, or set the colours again.
- **Export says it's not available.** Your tenant admin has disabled downloads from custom visuals.
- **Clicking rows doesn't filter.** Selection needs at least one column (not only measures) in `Columns`.

---

## Tips

- Use **Header group** on adjacent columns (e.g. "Planned" on Budget and Due date) for a two-row header band.
- **Weighted average** totals (e.g. Progress % weighted by Budget) can use a hidden column as the weight.
- **Link URL** templates can build links from other columns, hidden ones included: `https://tracker.example.com/projects/{Project ID}`.
- Keep **Frozen columns** at 1–2 so the ID stays visible while you scroll sideways.
- Transparent mode lets a page background or image show through the table.

---

## Support

- **Email**: [support@danbistudio.com](mailto:support@danbistudio.com)
- **Website**: [danbistudio.com](https://danbistudio.com)
- **Response time**: within 2 business days

> Advanced Table is free: every feature is included.
