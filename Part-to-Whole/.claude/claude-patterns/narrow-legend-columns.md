# L1 — Narrow legend: drop columns before names vanish
[date: 2026-12-06] [retry-lesson? no] [scope: PBI]

**Context**: Column-mode legend uses the spec's grid `minmax(0,1.4fr) minmax(0,2fr) 90px <value>`.
**Problem**: At 300 px (60% of a 500 px tile) the fixed % (90 px) + value (≥120 px) columns plus gaps took everything; the name column collapsed to 0 and only dots showed. At 460 px names truncated to "Nor…".
**Root Cause**: Two `minmax(0, …fr)` tracks have no minimum, so the fixed tracks win.
**Solution**: Name track `minmax(min(8em,40%),1.4fr)` (row font-size = name size, so 8em scales with it). In `renderLegend`, auto-drop the share bar when it would get < 150 px, then the % column when the name would get < 100 px.
**Impact**: Format-pane toggles stay as set; the columns only hide for that render. Check with the harness `hc-donut 500×400` tile.

**Update 2026-12-06 (1.1.0.0)**: the "< 100 px" % rule still overflowed (values clipped) at ~400 px with a scrollbar: the name track's real minimum is `min(8em, 40%)` (136 px at 17 px names), and a scrolling legend loses ~10 px. Drop % when name space < that minimum, scrollbar included. The value column's 120 px floor also shrinks to 35% of the legend width, otherwise a 230 px side legend overflows. Harness tiles: `waffle-size70-legend-bottom`, `bar-vertical-legend-right-size70`.
