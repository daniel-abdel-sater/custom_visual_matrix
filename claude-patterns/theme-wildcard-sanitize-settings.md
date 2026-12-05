# §3.9 — Report-theme wildcard values reach custom-visual settings: sanitize after populate
[date: 2026-12-05] [scope: PBI]

**Context**: A report theme's `visualStyles["*"]["*"].<object>` applies to every visual, custom ones included, wherever the object and property names match the visual's capabilities. Common names: `legend` (`position`, `fontSize`, `show`), `title`, `labels`, `categoryAxis`, `valueAxis`, `subTotals`, `background`, `border`.

**Problem**: Ranked Bar Card crashed with "Cannot read properties of undefined (reading 'value')" in a report whose theme set `legend.position = "TopRight"`. The visual's `legend.position` dropdown only had `right` / `below` / `bottom`. Crashed even with no Legend bound.

**Root Cause**: `populateFormattingSettingsModel` → `getPropertyValue` does `items.find(i => i.value == value)` for an ItemDropdown. A value outside the items returns `undefined`, so `slice.value` is `undefined` and every `slice.value.value` read throws. NumUpDown values are copied as-is: no min/max clamp, no type check.

**Solution**: One pass right after populate, before anything reads the model:
```ts
this.formattingSettings = sanitizeSettings(this.formattingSettingsService.populateFormattingSettingsModel(VisualSettings, dv));
```
`sanitizeSettings` walks every card's slices (CompositeCard → groups → slices), finds the matching slice in a fresh `new VisualSettings()` by `card.name + slice.name`, and:
- ItemDropdown whose value isn't one of its items → the default item.
- NumUpDown → default when not a finite number, else clamped to `options.minValue` / `options.maxValue`.
Fix it there, not in each reader: setState / getFormattingModel / helper functions all read `.value.value` directly.

Also: the error message is drawn when the crash happens before the style vars are set, so give the error panel its own fixed background + text colours (it was dark-on-dark in a dark report).

**Impact**: Any external theme can send any value for a matching name. Test it: a dataView with `metadata.objects.legend.position = "TopRight"` plus an unknown value on another dropdown and an out-of-range number must render with defaults. Note that a theme can also change behaviour without crashing (e.g. `subTotals.rowSubtotals = false`); pick object names a theme is unlikely to style when that matters.
