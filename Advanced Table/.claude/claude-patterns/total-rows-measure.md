# L1 — [PBI] Full row count while paging needs a measure role
[date: 2026-11-06] [retry-lesson? no] [scope: PBI]

**Context**: v2.1 loads 500 rows per query (window reduction). Footer said "Showing 500 of first 500 rows", which clients read as the full count.
**Problem**: The visual cannot know the real total.
**Root Cause**: `dataView.metadata.segment` is typed as an empty interface (`DataViewSegmentMetadata {}`): it only signals "more rows exist". A visual cannot run its own count query.
**Solution**: Optional `totalRows` Measure role in the table `select`; author binds e.g. `CALCULATE(COUNTROWS('Fact'), ALLSELECTED())`. Same value on every row → read `rows[0][idx]`. `buildColumns` skips columns that are not in `values` / `tooltips`. Footer: "Showing 500 of 12,431 rows · 500 loaded, more on scroll"; `{total}` in the header context uses it.
**Impact**: Honest counts with no extra query; the measure must match the table grain (one fact row per table row, else count a SUMMARIZE of the visible columns).
