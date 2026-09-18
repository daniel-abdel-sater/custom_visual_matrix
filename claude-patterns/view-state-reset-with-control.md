# §P39 — In-visual view state needs a way back when its control disappears
[date: 2026-09-19] [scope: PBI]

**Context**: A visual keeps transient, non-persisted UI state toggled from inside the visual, e.g. a "Show all / Show top N" link that lifts Top N.

**Problem**: A user clicks "Show all" and then turns the link off in the format pane (or clicks stop reaching the visual). The visual stays expanded with no control left to collapse it.

**Root Cause**: The state outlived the control that sets it. Nothing tied the state to that control being available.

**Solution**:
- In the pure model, the state counts only while its control can be used: `expanded = view.expanded && s.showAll && view.interactive`.
- In the visual, reset the stored flag when the control goes away or its meaning changes: `if (topN !== lastTopN || !s.showAll) expanded = false`.
- Handle the control's click before the generic click-to-select / clear handler, so toggling it never fires a selection. Redraw from the last parsed data without waiting for an update(), and keep keyboard focus on the control.

**Impact**: There's never a stuck view the user can't leave. The same rule applies to any in-visual toggle (expanded groups, a zoom level, a search filter).
