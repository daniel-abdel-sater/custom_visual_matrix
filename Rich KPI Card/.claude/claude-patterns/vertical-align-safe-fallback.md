# L13 — Vertical alignment with a no-overlap fallback
[date: 2026-12-05] [retry-lesson? no] [scope: PBI]

**Context**: Card Style > Vertical Alignment (Top/Middle/Bottom) for the left hero block, beside a chart that owns the full height.
**Problem**: Plain `justify-content: center|flex-end` on a column that is shorter than its content pushes content *up*, past the column top (clipped under the header). First try with auto margins on `.sc-top-left` avoided that, but on short cards the block then kept its natural height while Top squashes children. Short cards did not match Top.
**Root Cause**: Overflow behaviour differs between stretch + justify (Top) and a content-sized box (auto margins).
**Solution**: Number mode: `justify-content: safe center` / `safe flex-end` on the stretched column. `safe` falls back to start on overflow, so a short card lays out exactly like Top. Browsers that don't know `safe` drop the declaration, which also gives Top. Ring mode (a row): auto margins on the whole `.sc-top-left`, so ring and text stay centred on each other. No chart: let `.sc-top-group` grow (`flex-grow: 1`) so the block has room to move. Default Top adds no rules, so existing reports are unchanged.
**Impact**: Check by measuring, in a harness that loads the packaged bundle with a mock host: chart rect, header and progress bar must be identical across all three values, and with overflow the Middle/Bottom child rects must equal Top's.
