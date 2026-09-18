# §3.8 — Settings for a variable number of things (levels, slots): fixed static groups
[date: 2026-09-19] [scope: PBI]

**Context**: The format pane needs one settings group per data-driven thing whose count varies: hierarchy levels, measures, series slots. The obvious move is to build `CompositeCard.groups` from the data in `update()`.

**Problem**: Groups created after `populateFormattingSettingsModel()` never receive saved values. Every edit "works" in the pane but reverts to the default on the next update.

**Root Cause**: `populateFormattingSettingsModel(VisualSettings, dv)` builds a fresh `new VisualSettings()` and only fills the groups and slices that exist at construction. `CompositeCard` slices are stored under the **card** name (§11.0h), so every slice needs a distinct property name.

**Solution**:
- Declare a fixed maximum (e.g. 5) of static groups in the card class. Name the slices with a numeric suffix (`bar1…bar5`, `value1…value5`), with matching capability properties under one object.
- Per update, only change presentation: `group.visible = i < count`, and `group.displayName = "Level 2 · StoreName"` (from the data). `buildFormattingModel` skips groups with `visible === false`.
- Items beyond the maximum follow the last group (say so in its name: "Level 5 and deeper").
- When the whole card doesn't apply, hide it in `getFormattingModel()` after any loop that sets every card visible.

**Impact**: Saved values bind reliably for any count up to the maximum, with no dynamic-selector tricks.
