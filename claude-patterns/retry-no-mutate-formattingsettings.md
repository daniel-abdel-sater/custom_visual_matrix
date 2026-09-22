### 15.28 Never Mutate formattingSettings — Use Effective Values
[retry-lesson] [date: 2026-04-09]

**Problem**: Toolbar toggle overrides were applied by mutating `s.general.showAsPercent.value` directly. This caused PBI's format pane UI to reflect the toolbar override — the author saw the wrong toggle state and couldn't independently control it.

**Root cause**: `formattingSettings` is the same object PBI's format pane reads. Mutating it makes the format pane and toolbar indistinguishable — they become one control, not two.

**Solution**: Never mutate `s.general.*`. Compute effective values separately:
```typescript
// In update(), after reading format pane + toolbar override:
this._effectivePct = this._tbShowAsPercent !== undefined
    ? this._tbShowAsPercent : s.general.showAsPercent.value === true;

// In ALL rendering/logic — use this._effectivePct, never s.general.showAsPercent.value
// In click handlers — update this._effectivePct, never s.general.showAsPercent.value
```

**Key principle**: Format pane values are read-only from the visual's perspective. The visual can override the EFFECT but must never change the SOURCE. Two separate instance variables:
- `_fpShowAsPercent` — raw format pane value (read once per update, never modified)
- `_effectivePct` — format pane + toolbar override (used everywhere in rendering)

This separation makes toolbar and format pane truly independent controls.
