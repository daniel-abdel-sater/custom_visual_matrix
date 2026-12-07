# L2 — Short legend: drop total row, then headers, before scrolling
[date: 2026-12-07] [retry-lesson? no] [scope: PBI]

**Context**: The Retail report had a waffle with a right-hand legend at 520×240 (inner height 208).
**Problem**: Reported as "the legend never starts at the top; Start alignment does nothing; there's a scrollbar and the last row is cut off".
**Root Cause**:
- The legend box did start at the top. Its content (header 36 + 3 rows × 51 + total 51 = 240) overflowed the 208 px box, so the box filled the full height and alignment had no room to act.
- The header row read as "empty space above the first row".
- In inline mode, a separate cause added a 4 px phantom scroll: `legendContentHeight` counted `(rows − 1) × 4`, but the CSS gives every row `margin-bottom: 4px`.
**Solution**:
- In `render()`, if `lay.legend.scroll`, retry the layout without the total row, then without total + headers. Keep the first variant that fits; otherwise keep everything and scroll, so long lists keep their headers.
- Count the inline gaps as `rows × 4`.
**Impact**:
- Format-pane toggles are unchanged; the rows only hide for that render.
- Default tiles that used to scroll a little now fit (e.g. the 900×520 waffle drops its header and total rows).
- Harness tile: `waffle-520x240-legend-right-start-fits`. Check `clientHeight === scrollHeight` on every short legend.
