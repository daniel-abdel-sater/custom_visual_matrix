## 4. Architecture & Lifecycle

### 4.1 File Structure (Standard)

```
src/visual.ts              — IVisual, update(), state, orchestration
src/settings.ts            — Format pane settings (DataViewObjectsParser or formattingSettings.Model)
src/formattingSettings.ts  — Format pane model (newer API)
src/dataParser.ts          — DataView → typed data array
src/*Manager.ts            — Rendering/interaction managers (pure rendering, no state)
style/visual.less          — All CSS, scoped under root class
capabilities.json          — Data roles, mappings, objects, features
pbiviz.json                — Visual metadata
```

### 4.2 State Management

- `visual.ts` = SINGLE source of truth (data, selectedId, settings)
- Managers = pure rendering layer — receive state as parameters, no business logic
- Never duplicate state across managers — compute derived values on demand
- Settings must always be re-parsed in `update()` — never from stale local state
- Selected state lives in `visual.ts` only; managers receive it as a parameter

### 4.3 update() Lifecycle

```typescript
update(options: VisualUpdateOptions): void {
  this.host.eventService.renderingStarted(options);
  try {
    const dv = options.dataViews?.[0];
    this.settings = dv ? parseSettings(dv) : DEFAULT_SETTINGS;

    if (dv) {
      try {
        const prevCount = this.data.length;
        this.data = parseDataView(dv, this.host);
        if (this.data.length > 0 && prevCount === 0) {
          // First load only — initial layout
        }
      } catch (e) {
        console.error("Data processing error:", e);
      }
    }

    if (options.type & VisualUpdateType.Resize) { /* Invalidate layout */ }

    this.render();  // ALWAYS render — outside any conditional block
  } finally {
    this.host.eventService.renderingFinished(options);
  }
}
```

**Critical**: inner try-catch on data processing. Without it, exceptions skip the render call and the visual appears frozen.

**VisualUpdateType values**:

| Value | Meaning |
|---|---|
| `2` | Data (includes format pane changes persisted to `dv.metadata.objects`) |
| `4` | Resize |
| `16` | Style |
| `32` | ResizeEnd |
| `36` | Resize + ResizeEnd |
| `64` | Field add (first phase) |
| `128` | Field add (second phase) |

Format pane changes arrive as `type=2` (Data). There is NO separate "settings only" bit — see Pattern: Data Hash Gate.

### 4.4 Render Pattern: renderAll() + renderContent()

```typescript
renderAll(): void {
    this.container.innerHTML = "";
    this.renderToolbar();       // toolbar adds a .content-area div
    this.renderContent();
}
renderContent(): void {
    const content = this.container.querySelector(".content-area");
    if (!content) return;
    content.innerHTML = "";     // only wipe content, not the toolbar
}
```

Why: toolbar has event listeners. Nuking the entire container loses focus and flickers.

### 4.5 No-Data Landing Page & Format Pane Hiding

When no data roles are filled, `options.dataViews[0]` is undefined. `populateFormattingSettingsModel` never runs, so `formattingSettings` stays at constructor defaults. If `getFormattingModel()` reports these defaults, PBI overwrites any previously persisted values.

**Pattern**: Show a landing page and hide ALL format pane cards when no data is bound:
```typescript
// In update():
this.hasData = !!(dv?.table?.rows?.length);
if (!this.hasData) {
    this.renderer.renderLandingPage();
    return;
}

// In getFormattingModel():
(s.myCard as any).visible = this.hasData;
```
This eliminates settings persistence issues when no data is bound — settings only exist when the visual has data, which is when `populateFormattingSettingsModel` works correctly.

### 4.6 Empty State Handling

Always handle zero-results in each view renderer:
```typescript
if (data.length === 0) {
    container.appendChild(this.createEmptyState("No items found", "Try adjusting filters"));
    return;
}
```

### 4.6 Constructor Pattern

- Create ONE root element in constructor, never recreate it
- Register `selectionManager.registerOnSelectCallback()` for external slicer interactions
- Register container-level `contextmenu` listener for drillthrough
- Initialize services (`tooltipService`, `formattingSettingsService`)
