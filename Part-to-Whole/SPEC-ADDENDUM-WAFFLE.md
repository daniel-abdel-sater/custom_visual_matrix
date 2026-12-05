# Addendum — add **Waffle** to DanBI Part-to-Whole

> **For Claude Code.** This extends `DanBI-PartToWhole-visual-spec.md`. Apply it on top of that spec. Everything not mentioned here (data roles, legend table, indicator, colours, interactions, empty states, formatting) stays exactly as specified there and applies to the waffle unchanged.

## 1. What changes

The visual gets a third shape. `chart.chartType` becomes:

| Value | Display name |
|---|---|
| `donut` | Donut |
| `bar` | Stacked bar |
| `waffle` | Waffle |

A waffle is a grid of cells (10 × 10 by default). Each item gets a number of cells proportional to its share, so one cell = 1% at 10 × 10. It answers the same question as the donut and the bar, "what share is what?", and many readers find it the easiest of the three to read.

Reference look: card **I7** on https://claude.ai/code/artifact/0738d7ba-090a-4f02-b0f3-f9330f33b3c6#artboard-Ideas-Patterns

---

## 2. New format settings

Add a card `waffle`, titled "Waffle". It is visible only when `chartType = waffle`.

| Slice | Type | Default | Range / options | Notes |
|---|---|---|---|---|
| `columns` | Slider | 10 | 5–20 | Cells per row |
| `rows` | Slider | 10 | 5–20 | Cells per column. Total cells = rows × columns. |
| `cellGap` | Slider | 6 | 0–16 px | Space between cells |
| `cellRadius` | Slider | 6 | 0–50 % of cell size | 50% gives circles (dot matrix) |
| `fillDirection` | ItemDropdown | `rows` | Row by row, Column by column, Snake (row by row, alternating) | Order in which items fill the grid |
| `startCorner` | ItemDropdown | Top left | Top left, Bottom left | Bottom left reads like a "filling up" chart |
| `emptyCells` | ToggleSwitch | true | — | With no legend and a target, unfilled cells show in `chart.trackColor`. See §4. |
| `cellCaption` | ToggleSwitch | true | — | Shows the muted caption `1 cell = 1% of {value field}` under the grid. Text adapts to the cell count, e.g. `1 cell = 0.25%`. |
| `captionFontSize` | Slider | 13 | 9–24 | Text size for the caption (the user asked for every text size to be adjustable) |

Existing settings and how they apply to the waffle:
- `chart.thickness`, `chart.cornerRadius` and `chart.gap`: hidden; the waffle uses its own cell settings above.
- `chart.alignment`: applies; it places the grid block on the cross axis, exactly as §4 of the main spec describes.
- `indicator.*`: applies. **Placement:** beside the grid when the legend is at the top or bottom, above the grid when the legend is on the left or right. The value is large, then the label, then the change tag, matching the reference card I7. Font sizes come from the existing indicator sliders.
- `legend.*`: applies unchanged. The legend table is shared by all three shapes.
- `labels.*` (bar labels): hidden for the waffle.
- `interaction.hoverLift`: for the waffle, hover makes every cell of that item 4% larger (`transform: scale(1.04)` from the cell centre) and dims the other items to 70%.

---

## 3. Cell allocation (must add up exactly)

Rounding each share on its own can make the counts add up to 99 or 101. Use the **largest remainder method**:

```ts
function allocateCells(items: Item[], totalCells: number): number[] {
  const exact = items.map(it => it.share * totalCells);
  const base = exact.map(Math.floor);
  let left = totalCells - base.reduce((a, b) => a + b, 0);
  const order = exact
    .map((v, i) => ({ i, rem: v - Math.floor(v) }))
    .sort((a, b) => b.rem - a.rem);
  for (let k = 0; k < left; k++) base[order[k % order.length].i] += 1;
  return base;
}
```

Rules:
- An item with `share > 0` but 0 cells after allocation keeps **0 cells**. It still appears in the legend table with its real %.
- If any item ends up with 0 cells, the caption appends ` · items under {1/totalCells×100}% have no cell`.
- Items fill in the visual's sort order (`legend.sort`), so the largest item fills first by default.

---

## 4. No legend field

There is one item: the whole value.
- **Target bound:** filled cells = `round(value / target × totalCells)`, capped at `totalCells`. The remaining cells use `trackColor` when `emptyCells` is on. If value > target, all cells fill and the indicator label reads `112% of target`.
- **No target:** every cell is filled (100%). Show the caption, and recommend binding a Target in the landing text.

---

## 5. Layout

- **Cell size:**
  `cell = floor(min((chartW − (cols−1)×gap) / cols, (chartH − (rows−1)×gap) / rows))`.
  Grid width = `cols×cell + (cols−1)×gap`; grid height likewise.
- **Minimum cell:** 4 px. If smaller, reduce the grid to 10 × 5 automatically and show `Grid reduced to fit` in the caption.
- **Indicator beside the grid** (legend top/bottom): the grid takes 60% of the chart width and the indicator the remaining 40%, left-aligned and vertically centred against the grid.
- **Caption:** 12 px below the grid, muted (`#8b97aa`), `captionFontSize`.

---

## 6. Rendering — `render/waffle.ts`

- One `<rect>` per cell, keyed `item.key + ':' + n`.
  - `rx = ry = cellRadius% × cell`.
  - Fill = the item colour, or `trackColor` for an empty cell.
- Group the cells per item in `<g data-key=item.key>`. Hit-testing, selection styling and tooltips work per item, not per cell.
- **Fill order index → (row, col):**
  - Row by row: `row = floor(n / cols)`, `col = n % cols`.
  - Column by column: `col = floor(n / rows)`, `row = n % rows`.
  - Snake: as row by row, but odd rows go right to left.
  - Bottom-left start: `row = rows − 1 − row`.
- **Transitions:** on data change, cells change colour in place (150 ms). Don't rebuild the grid. Skip transitions above 400 cells.
- **High contrast:** filled cells use `foreground`, empty cells are outlined only, and the selected item gets a 2 px `foregroundSelected` outline on each of its cells.

---

## 7. Interactivity

These are identical to the main spec §7. The unit is the **item** (all of its cells), never a single cell.
- Click any cell of an item: select that item. Ctrl/⌘ adds to the selection.
- Right-click a cell: `showContextMenu(item.selectionId, …)`, giving drill through, include and exclude.
- Hover a cell: tooltip for the item. Default content plus `Cells: 46 of 100`.
- Selected or highlighted styling: the item's cells at full opacity, all other filled cells at `dimOpacity`. Empty or track cells don't change.
- Keyboard: Tab moves through the items (focus outline drawn around the bounding box of the item's cells), Enter selects, Shift+F10 opens the menu.

---

## 8. Acceptance checks to add

1. Switching Donut → Stacked bar → Waffle keeps every shared setting: legend, indicator, colours, text sizes and selection.
2. The cell counts always add up to rows × columns (for example 3 items at 33.3%: 34 / 33 / 33).
3. Every combination of 5–20 rows and columns, gap 0–16 and radius 0–50% renders without overlaps from 300 × 200 up to 2560 × 1440.
4. All three fill directions and both start corners work.
5. With no legend and a target, filled cells match % of target; values over target fill everything and the label shows the %.
6. Selection, cross-highlighting, context menu and tooltips work on cells exactly as on slices and segments.
