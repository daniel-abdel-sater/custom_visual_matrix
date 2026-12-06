# §2.13 — Table mapping: a Grouping column from a table the row key doesn't filter cross-joins
[date: 2026-12-05] [scope: PBI]

**Context**: Table-mapped visual. Row key = a column of dimension table A (e.g. `Sites[SiteName]`) plus measures/columns of A. An optional `GroupingOrMeasure` role (e.g. Status) is bound to a text column of another table B that sits on the MANY side of B → A (single-direction filter A → B).

**Problem**: The visual gets rows for every (A key × B value) combination, e.g. 20 sites × 4 statuses = 80 rows, each site repeated with every status.

**Root Cause**: Grouping columns from different tables are combined by Power BI's auto-exist only through measures. A measure that only reads A (`AVERAGE(A[Latitude])`) is non-blank for every combination, because B values don't filter A. So every combination survives.

**Solution**: Pick one:
- Bind the B column with aggregation **First / Min** (in PBIR, a column projection with an aggregation instead of a plain column). It's then evaluated per A row: correct, one row per site.
- Or bind a measure (`SELECTEDVALUE(B[Status])`) to the role.
- Only use a B column as a real Grouping when a cross product is intended, as in edge/route roles. The parser must then skip "padding" rows where every edge metric is blank.

Tell the POC/report builder which optional roles need "First" aggregation. It's invisible in the field well until rows multiply.

**Impact**: Applies to every table-mapped visual with optional text roles bound from a snowflaked table: status, owner or category tables keyed by the same ID. Symptom: duplicated markers or rows, wrong colors, counts × N.
