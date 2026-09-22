# L11 — KPI percent ring: auto mode + layout flip
[date: 2026-09-22] [retry-lesson: no] [scope: PBI]

**Context**: The KPI hero rendered the value as a bare number. Requirement: draw a donut
with the value inside when the KPI is a percentage, auto-detected, with an escape hatch
back to the plain number.

**Problem**: Two things that look simple and are not.
1. "Is this a percent?" cannot be answered from the value. `0.62` and `62` are both
   plausible, and the correct arc differs by 100x.
2. Putting the ring beside the text means the left column stops being a column. Done
   naively (always emit the wrapper, toggle it with CSS) every existing report's DOM
   changes, and any rule keyed on `.sc-top-left > *` silently shifts.

**Root Cause**: The only reliable percent signal is `col.format`, and PBI's percent
formats store a *fraction* (`0.00%` displays `0.62` as `62%`). A `%` inside quotes or
behind a backslash (`0"%"`, `0\%`) is a literal suffix — those columns already store `62`.
Treating all `%` the same gives a 6200% ring on the literal-suffix case.

**Solution**:
- `detectPercentFormat()` in `fieldTypes.ts` walks the format string tracking quote/escape
  state and returns `{ isPercent, valueIsFraction }`. Parser sets `kpiIsPercent` +
  `kpiPercent` (always 0-100) in **both** parse paths — categorical and table/matrix.
- `useRing()` = style `"auto"` AND `kpiIsPercent` AND `kpiPercent != null`.
- Layout: `renderTopGroup` keeps a `textCol` local that **is** `left` when the ring is off.
  Only ring mode adds `.sc-has-ring` and creates `.sc-left-text`. Ring off = byte-for-byte
  the original DOM, so no existing report can regress.
- Arc: `stroke-dashoffset = circumference * (1 - pct/100)`, rotated `-90deg`. Clamp pct to
  0-100 so 100% offsets to exactly 0 (a round `stroke-linecap` otherwise leaves a hairline
  gap) while the label still prints the honest value (`150%` on a full ring).

**Impact**: Percent KPIs get the ring with zero configuration. Verified in Desktop.
See [[bar-height-coupled-geometry]] for the sibling "expose a hardcoded dimension" lesson.
