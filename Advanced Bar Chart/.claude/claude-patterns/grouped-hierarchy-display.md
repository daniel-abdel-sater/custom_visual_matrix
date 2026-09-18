# L8 — Grouped hierarchy display (a bar per level, like a matrix compact layout)
[date: 2026-09-19] [retry-lesson? no] [scope: PBI]

**Context**: The user confirmed in Power BI Desktop (2026-09-19 screenshot) that "Expand all down one level" renders with path labels ("Catalog › Contoso Catalog Store"; see L7). They then asked for a matrix-like layout: each parent with its own bar and labels, children indented below, a Grouped / Flat choice, and per-level show / hide.

**Problem**: A tree view needs parent values, per-group ranking and a separate scale per level. A single global list, rank and scale can't give that.

**Root Cause**: The Flat pipeline ranks, cuts Top N and scales one list of leaves.

**Solution**:
- **Parser**: each parent is emitted as a group row (`isGroup`, `depth`, `parentKey`). Its cells come from the parent's `isSubtotal` child (Power BI's exact group total), else from the node's own values, else blank (a header row). This isn't a sum, so it's right for any measure.
- **Model**: `arrange(siblings)` = rank + rank by Compare to + Top N / "Other" + sort within one sibling set. Flat: `arrange(allLeaves)`. Grouped: `emit(parentKey)` recursion, where each parent is pushed right before its arranged children. Groups without drawn leaves are dropped. Scale and the "visible rows" % base are per level (`levelOf = grouped ? depth : 0`), and each row carries its own `zero`.
- **Render**: `--rb-depth` × `--rb-indent`. The "above" layout indents the whole row; the inline layout indents only the label (subgrid columns must stay aligned, and a part a level hides leaves an empty cell). Parents are bold. A header-only row gets `rb-nobar`.
- **Settings**: `category.hierarchy` (default Grouped) + `indent`. A Levels CompositeCard has 5 static groups (see parent §3.8). The average line is disabled in Grouped with the reason (levels have different scales).
- **Perf**: parents are emitted before their children, so the screen-reader path extends the parent's path, and tooltip level lines are lazy. That keeps one axis format per row. 10k leaves: Grouped 357 ms vs Flat 351 ms.

**Impact**: The visual works like a matrix compact layout. **To confirm in Desktop**: that parents get values (a per-group subtotal node is emitted with rowSubtotals on), and that a click on a parent / child filters by its level / path.
