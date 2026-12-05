# L2 — [PBI] Sanitize settings after populate (theme wildcards)
[date: 2026-12-05] [retry-lesson? no] [scope: PBI]

**Context**: Review for the shareable POC (DanBI dark theme with `visualStyles["*"]["*"]` values such as `legend.position = "TopRight"`). Parent lesson: §3.9.

**Problem**: `populateFormattingSettingsModel` sets an ItemDropdown to `undefined` when the incoming value isn't one of its items. NumUpDowns get any value as-is. Readers such as `themeMode.value.value` then throw, and before 1.0.1.0 `update()` had no try/catch, so the visual froze.

**Root Cause**: Any report theme (or stale persisted value) can send any value for a matching object/property name. Today the DanBI wildcard objects don't match this visual's names (`appearance`, `slicerMode`, `scaling`, …), but a theme that styles any of them would crash it.

**Solution**: `sanitizeSettings()` in `src/settings.ts`, applied in `visual.ts:render()` right after populate. It resets out-of-items dropdowns and non-finite NumUpDowns to the defaults from a fresh `new VisualSettings()`, keyed by `card.name.slice.name`. All cards are SimpleCards, so there's no group walk. `update()` now calls `render()` inside try/catch and shows the error on the landing page (§4.3).
Verified by populating `appearance.themeMode = "TopRight"`, `size = "x"`, `scaling.referenceSize = "abc"`: before → `undefined` / `"abc"`, after → `auto` / `md` / `36`.

**Impact**: Every new dropdown or number setting is covered automatically. Fix bad values there, not in each reader. If a CompositeCard is ever added, extend the walk to its groups.
