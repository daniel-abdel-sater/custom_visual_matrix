# Smart Search — User Documentation

## Contents
- [What it does](#what-it-does)
- [Sample data model](#sample-data-model)
- [Fields](#fields)
  - [Search Fields](#search-fields)
  - [Default Selection](#default-selection)
- [Settings](#settings)
  - [Pro Settings](#pro-settings)
  - [Search Settings](#search-settings)
  - [Selection](#selection)
  - [Appearance](#appearance)
  - [Mode Buttons](#mode-buttons)
  - [Scale](#scale)
- [Toolbar controls](#toolbar-controls)
- [Common gotchas](#common-gotchas)
- [Tips](#tips)
- [Support](#support)

---

## What it does

- A drop-in Power BI **slicer** with four matching modes — Contains, Exact, Fuzzy, and AI.
- **AI mode** (Pro) sends the typed query to a webhook URL you configure; the webhook returns matching values that filter the report.
- Supports **multi-term chips**, **bulk paste** (comma or newline), **negation** (`!term`, `-term`), and **chip editing** (double-click).
- A **Default Selection** measure can pre-filter the report on first load.
- All non-AI matching runs locally inside the Power BI sandbox — no external service calls.

---

## Sample data model

```
┌─────────────────┐         ┌──────────────┐
│  Customers (D)  │ 1 ──── ∞│   Sales (F)  │
│  CustomerID     │         │  CustomerID  │
│  CustomerName   │         │  ProductID   │
│  Region         │         │  OrderDate   │
│  Industry       │         │  Amount      │
└─────────────────┘         │  Status      │
                            └──────────────┘
                                    ∞
                                    │
                                    1
                            ┌──────────────┐
                            │ Products (D) │
                            │  ProductID   │
                            │  ProductName │
                            │  Category    │
                            └──────────────┘
```

| Table | Role | Key columns |
|---|---|---|
| Customers | Dimension | CustomerName, Region, Industry |
| Products | Dimension | ProductName, Category |
| Sales | Fact | CustomerID, ProductID, Amount, Status, OrderDate |

Relationships: `Customers[CustomerID] 1→∞ Sales[CustomerID]`, `Products[ProductID] 1→∞ Sales[ProductID]` — both single-direction.

Measures used in the examples below:

```dax
Total Sales = SUM(Sales[Amount])

Is Top Customer =
VAR TotalForCustomer = [Total Sales]
VAR Threshold = 100000
RETURN IF(TotalForCustomer >= Threshold, 1, 0)

Has Issues =
VAR IssueRows = CALCULATE(COUNTROWS(Sales), Sales[Status] = "Disputed")
RETURN IF(IssueRows > 0, 1, 0)
```

Mental model: drag a column into the slicer, type or paste values, and the other visuals on the page filter to matching rows.

---

## Fields

The slicer has two field wells. Only **Search Fields** is required.

### Search Fields
- **What it is**: one or more text columns the slicer searches across.
- **Required**: ✅
- **How to use**: drag any text column (e.g. `Customers[CustomerName]`, `Customers[Region]`). Drag multiple columns to search across all of them simultaneously — a row matches if any of its column values match the chip.
- **Special treatment**: when 2+ columns are bound, the suggestion dropdown groups results by column with clickable pill tabs at the top. Click a pill to jump to that column's section.
- **DAX example**: typically a plain column reference. To search a calculated column, define it on the table:
  ```dax
  Customers[FullDisplayName] = Customers[CustomerName] & " (" & Customers[Region] & ")"
  ```
  Then drag `FullDisplayName` into Search Fields.

### Default Selection
- **What it is**: an optional Boolean measure that returns 1 for rows that should be pre-selected on first load.
- **Required**: ⚪
- **How to use**: drag a measure that evaluates to 1 (selected) or 0 (not selected) for each row in the categorical view (one row per unique Search Fields value).
- **Special treatment**: applies on first load only. If the user adds, removes, or edits chips, their state is persisted and the default does NOT re-apply on page navigation. If the measure's output changes between report sessions AND the user hasn't diverged from the previous default, the new default is adopted.
- **DAX example**: pre-select top customers
  ```dax
  Is Top Customer =
  VAR TotalForCustomer = [Total Sales]
  RETURN IF(TotalForCustomer >= 100000, 1, 0)
  ```
  Drag `Is Top Customer` into Default Selection. On first load, the slicer pre-selects every customer with sales ≥ 100K.

---

## Settings

The format pane has six cards: Pro Settings, Search Settings, Selection, Appearance, Mode Buttons, Scale. Settings marked 🔒 need a Pro licence; without one their group is greyed out with "Requires Pro subscription".

### Pro Settings
Three groups:
- **Per-Value Indicator**
  - **Per-Value Default 🔒** — enables per-value mode tracking. Default: off.
  - **Dot Color (On)** / **Dot Color (Off)** — colour of the per-value dot when active / inactive. Default: theme.
  - **Halo Animation** — breathing halo animation on the dot when active. Default: on.
- **AI Mode**
  - **AI Mode 🔒** — turns on AI search and shows the AI mode button. Default: off.
  - **AI Webhook URL** — POST endpoint that receives `{ query, fields }` and returns `{ values: string[] }`. Default: empty. Required for AI mode.
  - **AI Button Background** — background colour of the AI mode button. Default: transparent.
- **Search Appearance**
  - **Inline Search 🔒** — ghost autocomplete inside the input. Default: off.
  - **Condensed Layout 🔒** — compact single-row layout with a cycling mode pill. Default: off.

### Search Settings
- **Default Search Mode** — which mode is active when the visual first loads. Default: Contains. Options: Contains, Exact, Fuzzy (AI is added when Pro is unlocked).
- **Fuzzy Match Threshold** — strictness for fuzzy matching. Default: 0.35. Range 0–1: 0 = match everything, 1 = exact only.
- **Max Rows to Process** — caps how many data rows the slicer scans. Default: 10000. Range 100–30000.

### Selection
- **Selection Mode** — Multi select keeps every chip. Single select keeps one chip: each new term replaces the last. Default: Multi select.
- **Require Selection** — when nothing is selected, the visuals on the page stay empty until the user selects or excludes a value; the slicer shows "Select a value to populate the page". Default: off.

### Appearance
- **Theme** — Light / Dark colour scheme. Transparent: dark text with no input or button fills, so the report background shows through. Default: Light. Reports saved with the old Dark Mode toggle on open in Dark.
- **Search Background** — background colour of the search input.
- **Focus Border** — border colour of the search box when focused.
- **Input Text Color** — colour of typed text.
- **Chip Text Color** / **Chip Background** — text and background colour of the search term chips.
- **Included Header / Indicator** — background of the Included values title and the positive count badge.
- **Excluded Header / Indicator** — background of the Excluded values title and the negative count badge.
- **Status Text Color** — colour of the row-count and error text below the slicer.
- **Mode Button Background** / **Mode Button Text** — mode buttons (Contains / Exact / Fuzzy) in both layouts. Default: transparent / black.
- **Mode Button Hover Background** / **Mode Button Hover Text** — on hover (does not affect AI mode).
- **Mode Button Selected Background** / **Mode Button Selected Text** — the selected mode button (does not affect AI mode). Default: transparent / inherits.

Colours left empty follow the theme. The visual canvas background is controlled by Power BI's built-in **Background** setting under *Format → Size and Style* — not by this card.

### Mode Buttons
- **Show Contains** — show or hide the Contains mode button. Default: on.
- **Show Exact** — show or hide the Exact mode button. Default: on.
- **Show Fuzzy** — show or hide the Fuzzy mode button. Default: on.
- **Enable Negation (!term or -term)** — when on, chips prefixed with `!` or `-` exclude matching rows from the result. When off, those characters are treated as literal text. Default: off.

The AI button has no toggle here: it appears when **Pro Settings → AI Mode** is on. If every mode button is hidden, the mode row collapses entirely. If the active mode is hidden, the slicer switches to the first visible mode.

### Scale
- **Scale Mode** — Auto (scales with container size) or Fixed (manual value). Default: Auto.
- **Reference Size** — container size in px at which scale = 1.0. Default: 600.
- **Min Scale** — lower bound for auto scaling. Default: 0.7.
- **Max Scale** — upper bound for auto scaling. Default: 2.5.
- **Fixed Scale** — manual scale value when Scale Mode is Fixed. Default: 1.0.

When the container width drops below ~280px, mode buttons collapse to icon-only with hover tooltips.

---

## Toolbar controls

The slicer's in-visual controls are inline with the search input.

| Control | What it does |
|---|---|
| **Mode buttons** | Switch between Contains, Exact, Fuzzy, AI. User selection persists across page navigation. |
| **Clear (×)** | One-click reset — clears all chips and the selection, so the other visuals show all rows again. |
| **Counter badges** | Two small pills inside the input: blue = positive chip count, red = negative chip count. Click a badge to open a popover listing those chips. Each row has remove (×) and double-click to edit. |
| **Search button** (AI mode only) | Triggers the webhook call. AI mode does not filter while typing — only when the button is clicked. |

---

## Common gotchas

- **AI mode requires WebAccess** — the visual is shipped with `WebAccess` privilege, but the host environment (PBI Desktop, Service, embed) must allow the webhook URL. Localhost URLs typically fail in PBI Service due to CORS; use a public HTTPS endpoint or a tunnel.
- **Other visuals don't filter when I select a value** — Power BI's per-visual interactions setting may be set to "Highlight" instead of "Filter." Click the Smart Search visual → Format ribbon → Edit interactions → set the target visual to the filter icon. See [Search Fields](#search-fields).
- **Fuzzy threshold = 1 returns nothing** — that's intentional: 1 means "exact match only." Set to ~0.3 for typo tolerance.
- **Pasting a list creates one chip, not multiple** — bulk paste only triggers when the clipboard text contains `\n` or `,`. Single terms get pasted as plain input. AI mode never splits.
- **My default selection isn't appearing** — verify the measure returns exactly `1` (number, not text) for the rows you want pre-selected. The visual reads `Number(value) === 1`. See [Default Selection](#default-selection).
- **Negation `!term` doesn't seem to do anything** — the [Mode Buttons](#mode-buttons) → Enable Negation toggle must be ON. When off, `!term` is treated as a literal substring.

---

## Tips

- **Pre-fill chips fast**: enable Negation, then paste a comma-separated exclusion list like `!cwp-001,!cwp-002,!cwp-003` to exclude many values in one step.
- **Combine positive + negative**: type `Active` then `!Disputed` for "active sales but not disputed ones."
- **Suggestions while typing negation**: when negation is on, the dropdown ignores the leading `!` so suggestions match the underlying value. Click any suggestion and the `!` prefix is preserved.
- **Edit a chip without losing it**: double-click any chip in the popover list to rename it inline. Enter to save, Escape to cancel.
- **Multi-column search with grouped suggestions**: drag `CustomerName` and `Region` together — focus the input, scroll the dropdown, and use the pill tabs at the top to jump between Customer and Region values.
- **Lock the slicer to one mode**: turn off the modes you don't want in the [Mode Buttons](#mode-buttons) card. The remaining mode becomes the only option.

---

## Support

- **Email**: support@danbistudio.com
- **License**: Free core features. Per-Value Indicator, AI Mode, Inline Search and Condensed Layout (🔒) need Pro
- **Privacy**: Local matching modes (Contains / Exact / Fuzzy) never call any external service. AI mode sends only the typed query and the *names* of bound columns to the webhook URL you configure. The visual bundles no third-party AI keys and no telemetry.
