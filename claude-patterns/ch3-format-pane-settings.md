## 3. Format Pane & Settings

### 3.0 metadata.objects Caching Rule

PBI sends the **complete set of all non-default groups** in `dv.metadata.objects` on every `update()` call. If a group is absent, ALL its properties are at default. There is no partial-group scenario at the group level.

**Never merge** cached metadata with incoming — always full-replace:
```typescript
this.lastObjects = { ...(dv.metadata?.objects ?? {}) };
```
Merging (`{...old, ...new}`) preserves stale keys when properties or entire groups are reset to default. "Reset to default" removes keys/groups from metadata — a merge keeps the old values forever.

### 3.1 formattingSettings API 6.x (Newer)

```typescript
import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";

class MyCard extends formattingSettings.SimpleCard {
  slices: formattingSettings.Slice[] = [...];
}
class MyModel extends formattingSettings.Model {
  cards: formattingSettings.Cards[] = [...];
}
```

- `ColorPicker` value type: `ThemeColorData = { value: string }` — NOT `{ solid: { color: string } }`
- `NumUpDown` value: plain number
- `ToggleSwitch` value: boolean
- `ItemDropdown` value: `{ value: string, displayName: string }` — read `.value.value`
- `ItemDropdown` stored as `text` type in capabilities, NOT `enumeration`
- `populateFormattingSettingsModel(Model, dv)` takes a single DataView, not an array
- Always re-parse settings in `update()` from the formatting model — never from stale local state

Reading a color value:
```typescript
function clr(picker: any, fallback: string): string {
  return (picker?.value as { value?: string })?.value ?? fallback;
}
```

### 3.2 DataViewObjectsParser (Older API)

- `VisualSettings.parse(options.dataViews[0])` reads from `dv.metadata.objects`
- Each property in `settings.ts` must have a matching `"objects"` entry in `capabilities.json`
- Color type in objects: `{ "fill": { "solid": { "color": true } } }`
- Enum type: `{ "enumeration": [{ "value": "x", "displayName": "X" }] }`

### 3.3 Color Sentinel Pattern

Format pane color pickers don't support "use default". Use a sentinel value:
```typescript
const COLOR_SENTINEL = "#94a3b8";
const actual = fmtColor !== COLOR_SENTINEL ? fmtColor : computedDefault;
```

### 3.4 Per-Row Field Overrides

```typescript
const color = rowColor ?? settings.defaultColor;  // ?? not ||
const size = rowSize != null ? Math.max(min, Math.min(max, rowSize)) : settings.defaultSize;
```
- Use `??` (nullish coalescing), NOT `||` — so valid falsy values like `"#000000"` or `0` are not skipped
- Priority chain: per-row value → format pane setting → hardcoded default

### 3.4b Transparent Fallback for Blank Per-Row Color Override
[date: 2026-04-22]

When a per-row color-override data role returns blank/null, treat it as "no override" (transparent passthrough), NOT as a default visible color. Guard with `??` AND assign the inline style to empty string so any prior override is REMOVED (not kept stale):

```typescript
const override = (row.colorOverride ?? "").trim();   // blank → ""
el.style.background = override || "";                // "" removes inline style, falls back to CSS class / scale
```

Binding `row.colorOverride` directly without the guard makes blank render as the string `"undefined"` — breaks the cascade and produces an invisible visual bug. Applies to any optional color-override role (cell color, marker color, bar color).

### 3.4c Split Horizontal + Vertical Gap Inputs for Grid Layouts
[date: 2026-04-22]

CSS `gap: <row> <col>` accepts two values, so expose `cellGap` AND `cellGapV` as separate format-pane inputs when users want dense horizontal + airy vertical (or vice versa) — common for time-series heatmaps, calendar grids, dashboards.

```less
.hm-grid { gap: var(--hm-gap-v, 2px) var(--hm-gap-h, 2px); }
```

Default both to the same value on first install so the visual looks identical pre/post-feature. Common failure: writing only one var and relying on the single-value shorthand fallback — CSS silently uses the single value for BOTH axes, so changing one input appears to do nothing.

### 3.5 Dynamic Color Pickers from Data (Slot-Based)

When status values come from data (unknown at build time), PBI requires properties declared in capabilities.json to persist. Two proven approaches:

**Approach A — Simple slot mapping** (fewer statuses, stable set):
- Declare `statusColor0`–`statusColor19` as fill properties in capabilities.json
- Add matching `ColorPicker` properties to a card with an `allSlots` array
- In `update()`: sort unique statuses, map `status[i]` → `slot[i]`, rename `displayName`, show only used slots
- PBI auto-persists. No `persistProperties` needed for colors

**Approach B — Slot mapping with persistent indexMap** (dynamic statuses):
- Declare `s0`–`s17` as fill properties + `indexMap` text property in capabilities.json
- Module-level singleton `StatusColorsCard` — survives `populateFormattingSettingsModel` recreation
- First time a status is seen, assign next free slot. Persist mapping as JSON in `indexMap`
- On load, restore assignments from `indexMap`. Stable — new statuses don't shift existing colors

**What DOES NOT work**:
- Dynamic property names — not in capabilities, PBI can't persist
- Per-instance `$instances` with `getSelector()` — key matching unreliable, `"[object Object]"` coercion bug
- Building slices before `populateFormattingSettingsModel` — populate creates a fresh model, wipes slices
- `supportsMultipleInstances` — pbiviz schema validator (API 5.9) rejects it
- Manual `persistProperties` with stale `dv.metadata.objects` values — causes reset loop
- **Positional iteration to reveal slots** — `names.forEach((name, i) => reveal(slots[i]))` silently cross-wires the UI to the wrong slot whenever `indexMap[name] !== i`. Always pass the mapped `{name, slotIdx}` tuples (or the indexMap itself) to every consumer, so the UI reveal and the render path read the same slot. See P29 for the full case study.

### 3.6 Toolbar Toggle Sync (Visual ↔ Format Pane)

When a setting has both an in-visual toolbar toggle AND a format pane toggle:
- Toolbar click: mutate `this.formattingSettings` directly, re-render from stored data. NO `persistProperties()` — avoids stale round-trips
- Format pane change: `update()` fires, `populateFormattingSettingsModel()` reads from model (authoritative). Toolbar override is reset
- Store parsed data as instance properties so toolbar can trigger re-render without full `update()` cycle
