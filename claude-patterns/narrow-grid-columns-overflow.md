# §7.10 — Narrow legend / table panels: drop columns using the real track minimums
[date: 2026-12-06] [scope: PBI]

**Context**: A legend or table panel laid out with CSS grid: a flexible name column, optional columns (share bar, %), and a value column with a fixed width. The panel can be narrow (small tile, side legend, any "chart size %" / "legend width %" setting).
**Problem**: At 200–400 px the values were clipped on the right (`row.scrollWidth > row.clientWidth`), even though the smallest tile size looked fine and the column-drop logic ran.
**Root Cause**: The drop rule used a guessed name minimum (100 px). The name track's real minimum was `min(8em, 40%)` = 136 px at 17 px text. The rule also ignored the ~10 px a scrolling panel loses to its scrollbar. A fixed 120 px floor on the value column used the rest. The grid can't shrink below the sum of the minimums, so it overflows.
**Solution**:
- Compute the content width as `panel width − padding − (scroll ? 10 : 0)`.
- Drop an optional fixed column when `content − value − gaps − that column < min(8 × nameFont, 40% × content)`. That is the same expression as the CSS minimum, so the layout and the drop rule agree.
- Let alignment floors shrink with the panel: `max(min(120, w × 0.35), measured text)`.
- Columns with `minmax(0, …fr)` (a share bar, say) can't cause overflow. Only fixed tracks and min-sized tracks can.
**Impact**: Format-pane toggles stay as set; the columns only hide in that render. Test: in a headless harness, assert `scrollWidth <= clientWidth` for every row at several in-between widths, not just the minimum. Source: Part-to-Whole 1.1.0.0, src/render/legendTable.ts.
