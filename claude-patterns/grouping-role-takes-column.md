# §2.14 — [PBI] A `Grouping` role takes a column, never a measure (docs and demos must say so)
[date: 2026-12-05] [scope: PBI]

**Context**: Beeswarm Chart's X value is `kind: Grouping` (each bubble's own value, no aggregation). Its USER_GUIDE told users to bind a measure (`[Actual Hours]`), and the Beeswarm POC was built from that.

**Problem**: With a measure in X value, the visual showed its "bind fields to get started" landing page even though every well was filled. No error.

**Root Cause**: A measure in a Grouping role produces no grouping rows. The visual sees an empty dataView and correctly takes the no-data path. Power BI accepts the drop, so nothing warns the user.

**Solution**: Bind a column (number, date or text), e.g. `Tasks[ActualHours]`. Before writing any user-facing binding text (USER_GUIDE Quick start, field "How to use", Typical binding table, landing page hints, walkthrough video, POC generator), read each role's `kind` in `capabilities.json`: `Grouping` = column, `Measure` = measure. In docs, write Grouping fields as `Table[Column]`, never `[Measure]`.

**Diagnose**: "Fields are bound but I see the landing page" → check every Grouping role holds a column.

**Impact**: Docs, POCs and demos for any visual with a per-row numeric Grouping role (beeswarm X, scatter coordinates, map lat/long). Skills updated: generic-pbi-user-guide (rule 17 + field template), pbi-visual-walkthrough-video, generic-pbi-no-data-landing-page (rule 7).
