# L7 — Drill down on a matrix-mapped Axis
[date: 2026-09-19] [retry-lesson? no] [scope: PBI]

**Context**: v1.1 added `"drilldown": { "roles": ["axis"] }` to a matrix visual whose rows are `for: { in: "axis" }`.

**Problem**: With several Axis fields, "expand all down one level" delivers nested row nodes (parent → children, plus per-parent `isSubtotal` children). The v1.0 parser only read `rows.root.children`, so it would have drawn the parents.

**Root Cause**: The matrix keeps the hierarchy as a tree. Only the deepest expanded level holds the bars.

**Solution**:
- Remove `max: 1` from the axis condition, or Power BI won't accept a second field.
- Walk the tree down to nodes without children. Skip every `isSubtotal` node; only the top-level one is the grand total.
- Each row keeps `path` (parent values) and `nodes` (top level → leaf). Key = `JSON.stringify(path.map(axisKey))` when the path is non-empty, else `axisKey(raw)` as before. Label = every level formatted with its own level's column, joined with " › ".
- Selection id: chain `withMatrixNode(node, rowLevels)` over the whole path (`withRowPath`), then the column node for segments.
- Sort by Axis with a hierarchy: keep Power BI's row order (it already applies each level's sort-by column).
- `{axis}` = the deepest level shown.

**Impact**: Drill mode, expand all and drilling into one member all render correctly in the Node tests. **To confirm in Power BI Desktop**: that a click in drill mode drills (the id must match Power BI's own), and that cross-filtering from an expanded leaf filters by both levels.
