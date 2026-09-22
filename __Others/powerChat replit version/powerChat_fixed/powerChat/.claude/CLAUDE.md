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
