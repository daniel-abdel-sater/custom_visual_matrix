# PowerChat — Power BI Custom Visual
**Date**: 2026-04-07
**Tech Stack**: TypeScript, Power BI Visuals API 5.11, formattingSettings API 6.x, LESS

## Overview
Messaging/notification visual for Power BI reports. Shows bell (notifications) and envelope (compose) icon buttons. Clicking opens slide panels. Double-click marks messages as read via Power Automate HTTP trigger. Compose panel sends messages via a second flow. All colors configurable in Format pane. Reads host dark/light theme.

## Architecture
- `visual.ts` — IVisual shell, data extraction from table DataView, color extraction with theme fallback
- `renderer.ts` — Vanilla DOM UI (no React). Manages panel state, renders toolbar/notification list/message detail/compose form
- `settings.ts` — Format pane model: ColorSettings (13 color pickers) + FlowTriggerSettings (2 text inputs)
- `interfaces.ts` — Message, Colors, FlowUrls interfaces
- `style/visual.less` — All styling via CSS custom properties (set by renderer.ts)

## Data Model
Table DataView mapping. One data role `messages` (GroupingOrMeasure). Columns looked up by `queryName.split(".").pop().toLowerCase()`: id, subject, message, sender_name, sender_email, is_read, created_at.

## Key Decisions
- **Vanilla DOM over React**: Project was scaffolded with default template (no React). Vanilla keeps bundle small and avoids adding dependencies.
- **CSS variables pipeline**: All colors set as CSS custom properties on root. Format pane changes only update variables, no DOM rebuild needed if data unchanged.
- **Local read state**: `localReadIds: Set<number>` in Renderer merges with DataView `is_read` to show immediate feedback after mark-read flow call.
- **No innerHTML**: All SVG icons built with `document.createElementNS()` to pass PBI lint (powerbi-visuals/no-inner-outer-html rule).

## Lessons

### Context: capabilities.json schema validation
**Problem**: `supportsSortingByGroups` as top-level property caused `must NOT have additional properties` error
**Root cause**: Not a valid capability property in current schema version
**Solution**: Removed it — only use documented top-level properties
**Impact**: Build succeeds
[retry-lesson] [date: 2026-04-07]

### Context: Privilege name for fetch() calls
**Problem**: Plan referenced `ExternalLink` privilege but schema uses `WebAccess`
**Root cause**: Different API versions use different privilege names
**Solution**: Use `WebAccess` with `essential: true` and URL patterns
**Impact**: fetch() to Power Automate flows works in PBI Service

### Context: pbiviz.json author/supportUrl requirements
**Problem**: Empty author and supportUrl fields block packaging
**Root cause**: pbiviz tools v7 enforces metadata completeness
**Solution**: Provide non-empty values for author name/email and supportUrl
**Impact**: Package builds successfully

### Context: Container-aware auto-scaling implementation
**Problem**: Need all UI elements to scale proportionally with container size
**Solution**: CSS variable `--s` set on root from computed scale factor. All px values in LESS use `calc(var(--s) * Npx)`. Dual mode: Auto (dim/ref clamped) and Fixed (user value). ScalingCard in format pane with conditional slice visibility (auto shows ref/min/max, fixed shows fixedScale only).
**Impact**: Visual scales smoothly from 400px to 3000px containers
[date: 2026-04-07]

### Context: Format pane settings reset when no data columns are mapped
**Problem**: All format pane settings reset to defaults when no columns are dragged into the visual's data wells. `options.dataViews[0]` is undefined → `populateFormattingSettingsModel` never runs → formattingSettings stays at constructor defaults → `getFormattingModel()` reports defaults → PBI overwrites persisted values.
**Root cause**: PBI does not provide a DataView when no data roles are filled. The visual must handle this gracefully.
**Solution**: (1) Show a landing page when no data is bound. (2) Hide ALL format pane cards via `(card as any).visible = hasData` in `getFormattingModel()`. (3) Cache metadata.objects with merge pattern so settings survive partial updates. This eliminates the no-data persistence problem entirely — settings only exist when data is bound.
**Impact**: No confusing format pane when visual has no data. Settings persist correctly once columns are mapped.
[retry-lesson] [date: 2026-04-07]

### Context: metadata.objects caching — full replacement, not merge
**Problem**: "Reset to default" in the format pane was not reflecting live. Stale cached values persisted.
**What was tried first**: Shallow merge per group `{...oldGroup, ...newGroup}`. This preserved stale keys when individual properties were reset (key removed from group). Then tried full group replacement `lastObjects[key] = incoming[key]`. This fixed single-property resets but not full-group resets — when ALL properties in a group are default, PBI removes the entire group key from `metadata.objects`.
**Root cause**: PBI sends the complete set of all non-default groups on every `update()`. There is no partial-group scenario at the group level. If a group is absent, everything in it is at default.
**What finally worked**: `this.lastObjects = { ...(dv.metadata?.objects ?? {}) }` — full replacement of the entire cache on every update. No merge at any level.
**Why the first attempts were wrong**: Assumed PBI might send partial metadata (only the changed group). In reality PBI always sends the full picture — absent groups mean fully-default.
[retry-lesson] [date: 2026-04-07]

### Context: Multiple dataViewMappings with table type causes rendering error
**Problem**: Tried two `dataViewMappings` entries (both table type) to read Messages and People as separate DataViews. PBI threw "Something went wrong" rendering error.
**Root cause**: PBI custom visuals do not support multiple `dataViewMappings` with table type. Only one table mapping is allowed.
**Solution**: Single `dataViewMappings` with all roles. Use an unrelated table copy (Power Query Reference) for People so PBI cross-joins without filter leakage. Visual partitions rows by checking which columns have values (messageId → message, personEmail → person).
**Impact**: Autocomplete gets all people, messages display correctly.
[retry-lesson] [date: 2026-04-08]
