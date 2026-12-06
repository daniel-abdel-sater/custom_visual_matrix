# §2.12 — Full row count while paging (fetchMoreData) needs a measure role
[date: 2026-11-06] [scope: PBI]

**Context**: A visual pages rows with `dataReductionAlgorithm.window` + `host.fetchMoreData`. Users want "Showing 500 of N" with the real N.
**Problem**: The visual only knows how many rows it has loaded, so the count looks complete when it isn't.
**Root Cause**: `dataView.metadata.segment` (`DataViewSegmentMetadata`) is an empty object — it says "more rows exist", never how many. Custom visuals cannot issue their own count query.
**Solution**: Add an optional Measure role (e.g. `totalRows`, max 1) to the same mapping's `select`. The author binds `CALCULATE(COUNTROWS('Fact'), ALLSELECTED())` (or `COUNTROWS(SUMMARIZE(ALLSELECTED(...), <grain columns>))` when rows aren't 1:1 with fact rows). The measure ignores row grouping, so every row carries the same value: read row 0. Exclude that column from the visual's own columns / tooltips.
**Impact**: Honest "of N" counts at zero extra query cost. Totals and search over unloaded rows remain a separate concern.
