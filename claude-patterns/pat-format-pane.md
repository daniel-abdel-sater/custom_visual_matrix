## P25. FormattingSettingsService ColorPicker Requires instanceKind for FX
**Category**: Format Pane / API

**Context**: Using `FormattingSettingsService` (powerbi-visuals-utils-formattingmodel 6.x) with `ColorPicker` slices.

**Core Principle**: The FX button does NOT appear automatically on `ColorPicker` in the new API. You must set `instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule` on every ColorPicker.

**Critical**: Property is `instanceKind` (singular, single value), NOT `instanceKindType` (wrong name) or `[ConstantOrRule]` (wrong — not an array). Only `ColorPicker` needs it; `NumUpDown`/`ToggleSwitch`/`ItemDropdown` don't.

---

## P26. Format Pane Values Must Be Piped to CSS Variables
**Category**: State / Rendering

**Context**: Format pane values parsed but UI doesn't respond to changes.

**Core Principle**: Two paths to the DOM:
1. **CSS elements**: `applySettings()` sets per-property CSS vars. LESS uses `var(--format-override, var(--theme-default))`. Zero DOM rebuild.
2. **JS/SVG elements**: Read from model in render methods. Include settings in data hash so gate triggers rebuild.

**Anti-pattern**: Only setting theme CSS vars, not format pane overrides → color pickers do nothing.
