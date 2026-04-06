# Power BI Custom Visuals — Global Knowledge Base
> Consolidated cross-project learnings: structural patterns, code logic, and constraints.
> This file is read at the start of every new Power BI custom visual session.
> Every entry is GENERIC — applicable to any custom visual, not tied to specific features.
> APPEND ONLY after initial creation — never overwrite existing content.
> Sources: MultiGaugeVisual, InteractiveMap, ProjectInfo

---

## 1. Build & Configuration

### 1.1 Build Errors

| Symptom | Root Cause | Fix |
|---|---|---|
| `Cannot read properties of undefined (reading '0')` | `tsconfig.json` missing `"files"` array | Add `"files": ["src/visual.ts"]` |
| `must have required property 'privileges'` | `"privileges": []` missing from `capabilities.json` | Add empty array even if no web access needed |
| `must NOT have additional properties` | Invalid capability property (e.g. `supportsInteractivity`, `allowMultipleDataRoleInstances`) | Remove — these were removed in API 5.x |
| Tiles work on Desktop, blank on Service | Missing `WebAccess` privilege | Add `"privileges": [{"name":"WebAccess","essential":true,"parameters":[...urls...]}]` in `capabilities.json` |
| `pwsh` not found on `pbiviz package` | Cert warning, harmless | Ignore — packaging still succeeds |
| `selector: null` not assignable | Strict mode TypeScript | Use `selector: {}` (empty object) |
| `VisualConstructorOptions | undefined` | Auto-generated plugin passes optional | `constructor(options?: VisualConstructorOptions) { if (!options) throw ... }` |
| `dependencies.json` missing | pbiviz expects a dependency manifest | Create `{ "JavaScript": [], "CSS": [] }` next to `pbiviz.json` |
| `style` does not exist on `Element` | Generic `Element` type has no `style` | Cast: `element as HTMLElement` or specific SVG type |
| `DataView[]` not assignable to `DataView` | Passed array instead of single item | Use `options.dataViews?.[0]` not `options.dataViews` |

### 1.2 capabilities.json Rules (API 5.5+)

```json
{
  "privileges": [],
  "supportsKeyboardFocus": true,
  "supportsLandingPage": true,
  "supportsMultiVisualSelection": true
}
```

- `"privileges": []` is REQUIRED — omitting causes schema error
- `supportsInteractivity` was REMOVED in API 5.x — do not include
- `allowMultipleDataRoleInstances` is INVALID on tooltip roles in v5
- Every `dataRole` name must appear in BOTH `conditions` AND its matching `select` array
- Data roles: `"kind": "Grouping"` → goes in `categories`; `"kind": "Measure"` → goes in `values`; `"kind": "GroupingOrMeasure"` → for optional fields that can be either dimension or DAX measure

### 1.3 pbiviz.json Checklist

```json
{
  "apiVersion": "5.9.0",
  "supportUrl": "",
  "gitHubUrl": ""
}
```
- Clear `supportUrl` / `gitHubUrl` if they contain email addresses (causes packaging errors)
- `apiVersion` must match `package.json` → `powerbi-visuals-api` version

### 1.4 TypeScript Import Pattern

```typescript
"use strict";
import "core-js/stable";
import "./../style/visual.less";
import powerbi from "powerbi-visuals-api";
import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import ISelectionManager = powerbi.extensibility.ISelectionManager;
import ISelectionId = powerbi.visuals.ISelectionId;
import DataView = powerbi.DataView;
import ITooltipService = powerbi.extensibility.ITooltipService;
```

---

## 2. Data Parsing & DataView Patterns

### 2.1 DataView Mapping Types

**Categorical with cross-join** (`categories.select: [A, B]`):
- Both fields go into `categories` array, one row per (A × B) combination
- Every row identity is composite (contains both fields)
- Cannot build a pure single-field selectionId

**Categorical with category + series** (`for.in: A` + `group.by: B`):
- A goes into `categories[0]` (one entry per unique value)
- B becomes a series grouper in `values`
- `withCategory(cats0, i)` = A only; `withCategory(cats0, i).withSeries(values, grp)` = A + B
- Access grouped data via `cat.values.grouped()`

**Table** (`table.rows.select`):
- Flat row access via `dv.table.columns` + `dv.table.rows`
- Use a `colIdx()` helper to find column indices by role name:
```typescript
function colIdx(cols: any[], role: string): number {
  return cols.findIndex((c) => c.roles?.[role]);
}
```

### 2.2 Separated Identity Axes Pattern

When a visual needs two grouping fields with **independent** selection and drillthrough, use `for.in` + `group.by`:

```json
"categorical": {
    "categories": { "for": { "in": "primaryGrouping" } },
    "values": {
        "group": {
            "by": "secondaryGrouping",
            "select": [ ...measures... ]
        }
    }
}
```

Reading grouped values:
```typescript
const valueGroups = cat.values.grouped();
for (let i = 0; i < cats0.values.length; i++) {
    for (const grp of valueGroups) {
        const vSeries = grp.values.find(v => v.source.roles["value"]);
        const val = vSeries.values[i];
    }
}
```

### 2.3 Aggregation Across Grouped Values

When displaying category-level totals, sum measures across all series groups per category. Never read from a single row index — Power BI evaluates measures in per-row filter context, so a single row only reflects one sub-group.

### 2.4 MappedFields Pattern

Track which data roles are actually connected so UI can conditionally show/hide elements:
```typescript
interface MappedFields { fieldA: boolean; fieldB: boolean; /* etc */ }
// Set to true only if the role was found in the data view
if (role in this.mappedFields) (this.mappedFields as any)[role] = true;
```
Use case: only show a filter dropdown when its backing field is mapped.

### 2.5 Date Handling

- Power BI sends date column values as JavaScript `Date` objects, NOT strings
- Always check: `if (val instanceof Date) return formatDate(val);`
- Beware timezone shifts on UTC dates — use `getMonth()`, `getDate()`, `getFullYear()` directly

### 2.6 dataReductionAlgorithm

Set `"top": { "count": N }` in capabilities on the `categories` block. Default is 1000. Use 500 for complex visuals with heavy per-row rendering. Use up to 30000 for simple table/list views.

---

## 3. Format Pane & Settings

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

When a data field should override a format pane default on a per-row basis:
```typescript
const color = rowColor ?? settings.defaultColor;  // ?? not ||
const size = rowSize != null ? Math.max(min, Math.min(max, rowSize)) : settings.defaultSize;
```
- Use `??` (nullish coalescing), NOT `||` — so valid falsy values like `"#000000"` or `0` are not skipped
- Priority chain: per-row value → format pane setting → hardcoded default

### 3.5 Dynamic Color Pickers from Data (Slot-Based)

When status values come from data (unknown at build time), PBI requires properties declared in capabilities.json to persist. Two proven approaches:

**Approach A — Simple slot mapping** (fewer statuses, stable set):
- Declare `statusColor0`–`statusColor19` as fill properties in capabilities.json
- Add matching `ColorPicker` properties to a card with an `allSlots` array
- In `update()`: sort unique statuses, map `status[i]` → `slot[i]`, rename `displayName`, show only used slots
- PBI auto-persists. No `persistProperties` needed for colors
- Con: adding a new status shifts slot assignments, swapping colors

**Approach B — Slot mapping with persistent indexMap** (dynamic statuses):
- Declare `s0`–`s17` as fill properties + `indexMap` text property in capabilities.json
- Module-level singleton `StatusColorsCard` — survives `populateFormattingSettingsModel` recreation
- First time a status is seen, assign next free slot. Persist mapping as JSON in `indexMap`
- On load, restore assignments from `indexMap`. Stable — new statuses don't shift existing colors
- Con: more complex, extra `persistProperties` for indexMap, singleton pattern

**What DOES NOT work** (tried and failed):
- Dynamic property names (`color_active`) — not in capabilities, PBI can't persist
- Per-instance `$instances` with `getSelector()` — key matching unreliable for table DataView, `"[object Object]"` coercion bug
- Building slices before `populateFormattingSettingsModel` — populate creates a fresh model, wipes slices
- `supportsMultipleInstances` — pbiviz schema validator (API 5.9) rejects it
- Manual `persistProperties` with stale `dv.metadata.objects` values on Style updates — causes reset loop

---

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

### 4.3 update() Lifecycle Pattern

```typescript
update(options: VisualUpdateOptions): void {
  this.host.eventService.renderingStarted(options);
  try {
    const dv = options.dataViews?.[0];
    // 1. Parse settings (always)
    this.settings = dv ? parseSettings(dv) : DEFAULT_SETTINGS;

    // 2. Data processing — INNER try-catch so rendering always runs
    if (dv) {
      try {
        const prevCount = this.data.length;
        this.data = parseDataView(dv, this.host);
        if (this.data.length > 0 && prevCount === 0) {
          // First load only — do initial layout (e.g., fit view)
        }
      } catch (e) {
        console.error("Data processing error:", e);
      }
    }

    // 3. Resize handling
    if (options.type & VisualUpdateType.Resize) {
      // Invalidate layout
    }

    // 4. Always render (outside any conditional block)
    this.render();
  } finally {
    this.host.eventService.renderingFinished(options);
  }
}
```

**Critical**: wrap data processing in an inner try-catch. Without it, any exception inside `if(dv)` propagates to `finally`, skipping the render call. The visual appears frozen — settings changes and data updates never reflect.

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

Format pane changes arrive as `type=2` (Data). You do NOT need to check `VisualUpdateType.Style` separately — just always re-render on every `update()`.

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
    // render into content
}
```

**Why the split**: toolbar has event listeners (search input, dropdowns). Nuking the entire container on every filter change loses focus and flickers. Only the content area is re-rendered.

### 4.5 Empty State Handling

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

---

## 5. Selection & Interaction

### 5.1 SelectionId Construction

| Context | Builder |
|---|---|
| Categorical row | `createSelectionIdBuilder().withCategory(categories[0], i).createSelectionId()` |
| Table row | `createSelectionIdBuilder().withTable(dv.table, rowIndex).createSelectionId()` |
| Multi-level (primary + secondary) | `.withCategory(cats0, i).withSeries(values, grp).createSelectionId()` |
| Aggregate (no filter) | `createSelectionIdBuilder().createSelectionId()` (empty) |

### 5.2 Selection Behavior

- `selectionManager.select(ids, false)` = replace mode (deterministic) — NEVER use `true` (toggle) for category-level clicks
- `selectionManager.clear()` can trigger `update(Data)` where `dataViews[0]` is temporarily undefined — guard against this
- `selectionManager.hasSelection()` — returns true if any selection is active. Public API.
- `selectionManager.getSelectionIds()` — returns current selection IDs. Public API. Use for reconciling visual state after `select()`.
- `selectionManager.registerOnSelectCallback(fn)` — fires when external visual changes selection. Public API.
- `selectionManager.select()` returns `JQueryPromise<ISelectionId[]>` (thenable with `await` in modern toolchains)
- Dim non-selected elements with `.dimmed` CSS class (opacity: 0.3)
- `.equals()` is not on the public `ISelectionId` interface — cast as `(sid as any).equals(otherId)`

### 5.3 Union Selection for Aggregate Filtering

When clicking an aggregate element should filter by one dimension across all values of another:
```typescript
const allIds = allRows.map(r => r.selectionId).filter(Boolean);
selectionManager.select(allIds, false);  // union = dimension-only filter
```

### 5.4 Suppress Click After Drag

After a pointer drag on a scrollable container, a `click` event fires on `pointerup`. Prevent accidental selection with a one-time capture-phase listener:
```typescript
const blockClick = (ev: MouseEvent) => {
    ev.stopPropagation();
    ev.preventDefault();
    container.removeEventListener("click", blockClick, true);
};
container.addEventListener("click", blockClick, true);
```

### 5.5 Cross-Component Filter Sync

When multiple UI components filter the same data set, the coordinator (`visual.ts`) must sync filter state between them via setters (e.g., `setActiveFilter(value)`). Managers never talk to each other directly. Without this, one component's suggestions will include items outside another component's active filter scope.

### 5.6 Drillthrough

- `showContextMenu(selectionId)` determines filters ENTIRELY from the passed selectionId
- `withSeries()` alone doesn't work for drillthrough — PBI doesn't recognize series-only identities
- Cannot reuse a data role across multiple `dataViewMappings` in categories — PBI assigns each role to one mapping only
- Right-click handler:
```typescript
element.addEventListener("contextmenu", (e: MouseEvent) => {
    e.preventDefault();
    selectionManager.showContextMenu(selectionId, { x: e.clientX, y: e.clientY });
});
```

### 5.7 Tooltip

- Must call `tooltipService.hide()` on `mouseleave` — stale tooltips otherwise
- Pass `identities: [selectionId]` to enable report tooltip page filtering
- Canvas tooltip capabilities:
```json
"tooltips": {
    "supportedTypes": { "default": true, "canvas": true },
    "roles": ["tooltips"],
    "supportEnhancedTooltips": true
}
```
- Register `mouseover` (show), `mousemove` (update coordinates), `mouseleave` (hide)

---

## 6. Rendering & DOM Patterns

### 6.1 SVG Without innerHTML

Power BI's linter forbids `innerHTML`. All SVG elements must be built via `document.createElementNS()` and `setAttribute()`:
```typescript
const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
svg.setAttribute("width", String(size));
const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
circle.setAttribute("cx", String(half));
svg.appendChild(circle);
```

### 6.2 Inline SVG Icons

No external files, no HTTP requests:
```typescript
const ICONS = { chevronDown: `<svg ...>...</svg>` };
```
Use `stroke="currentColor"` so CSS `color` property controls icon color.

### 6.3 Canvas Text Measurement

Use an offscreen `<canvas>` for accurate text width measurement:
```typescript
const canvas = document.createElement("canvas");
const ctx = canvas.getContext("2d");
ctx.font = `${fontSize}px "Segoe UI", sans-serif`;
const width = ctx.measureText(text).width;
```

### 6.4 requestAnimationFrame for Layout Calculations

DOM layout is not ready synchronously after `appendChild`. Use `requestAnimationFrame` for any calculations that depend on rendered dimensions:
```typescript
requestAnimationFrame(() => {
    const rect = element.getBoundingClientRect();
    // use rect.height, rect.width, etc.
});
```

### 6.5 ResizeObserver for Container Sizing

Use `ResizeObserver` instead of polling for container size changes. Also use for positioning elements relative to a dynamically-sized parent (collapse/expand animations) — set a CSS variable from the observer instead of using `setTimeout` timing hacks:
```typescript
// Toolbar height tracking — always accurate after animations
new ResizeObserver(() => {
    root.style.setProperty("--toolbar-h", String(toolbarEl.getBoundingClientRect().height));
}).observe(toolbarEl);
// CSS: top: calc(var(--toolbar-h) * 1px + var(--gap) * 1px)
```
```typescript
const ro = new ResizeObserver(() => { /* invalidate layout */ });
ro.observe(container);
```

### 6.6 DOM Presence Heartbeat (Drillthrough Return Recovery)

Power BI does NOT fire `update()` when returning from a drillthrough page. DOM elements rendered by your visual disappear but `update()` never re-adds them. Use a `setInterval` heartbeat to detect missing DOM elements and re-render:
```typescript
setInterval(() => {
    if (this.data.length === 0) return;
    if (!this.elementsInDom()) {
        this.render();
    }
}, 500);

private elementsInDom(): boolean {
    const el = this.container.querySelector(".my-root-element");
    return el != null && document.contains(el);
}
```
Check actual DOM presence (`document.contains()`), not just internal state.

### 6.7 Overlay Panel Pattern

Do NOT squeeze layout containers with CSS `right`/`width` when showing side panels — third-party library containers (maps, charts, complex layouts) often cannot recalculate during CSS transitions. Instead, make the main container always full-width and slide panels in as overlays:
```css
.main-content { position: absolute; left: 0; right: 0; top: 0; bottom: 0; }
.side-panel {
    position: absolute; right: 0; z-index: 900;
    transform: translateX(100%);
    transition: transform 0.45s cubic-bezier(0.4, 0, 0.2, 1);
}
.side-panel.open { transform: translateX(0); }
```

### 6.8 HTML Escape

Always escape user data before inserting into innerHTML:
```typescript
private escapeHtml(str: string): string {
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
}
```

### 6.9 maxHeight Transition for Expand/Collapse

CSS cannot transition from `none` to `0`. Pattern:
```typescript
// Expand:
body.style.maxHeight = body.scrollHeight + "px";
body.style.opacity = "1";
// After transition ends, free the cap:
body.addEventListener("transitionend", () => { body.style.maxHeight = "none"; }, { once: true });

// Collapse:
body.style.maxHeight = body.scrollHeight + "px";  // set concrete "from" value
body.offsetHeight;  // force reflow
body.style.maxHeight = "0";
body.style.opacity = "0";
```

### 6.10 Scroll Sync Between Paired Containers

When two containers must scroll together (e.g., a sticky axis header and a scrollable body), set `overflow: hidden` on the dependent container and sync `scrollLeft` programmatically:
```typescript
body.addEventListener("scroll", () => {
    axisContainer.scrollLeft = body.scrollLeft;
});
```

---

## 7. Styling & Theming

### 7.1 LESS Scoping

All CSS scoped under a root class. Set `box-sizing: border-box` on root and `*`:
```less
.my-visual {
    font-family: "Segoe UI", sans-serif;
    height: 100%; box-sizing: border-box;
    * { box-sizing: border-box; }
    .card { &:hover { ... } &.dimmed { opacity: 0.3; } }
}
```

### 7.2 Dark Mode via CSS Class Toggle

Cleanest approach: single boolean Format Pane toggle + CSS class on root + one LESS block for all overrides:
```typescript
this.container.classList.toggle("my-dark", this.settings.darkMode === true);
```
```less
.my-visual.my-dark {
    background: #0f1117; color: #e2e8f0;
    .toolbar { background: #161b26; }
    .card    { background: #161b26; border-color: #2a3347; }
}
```

### 7.3 Dark Mode Token Hierarchy

Assign color tokens by visual hierarchy layer — never skip levels:

| Layer | Purpose | Example |
|---|---|---|
| Canvas | Page background | Darkest |
| Card / Toolbar | Elevated surfaces | One step lighter |
| Input / Dropdown | Interactive elements | Another step lighter |
| Borders | Dividers, outlines | Subtle contrast |
| Text — primary | Headings, titles | Brightest |
| Text — body | General content | Slightly dimmer |
| Text — secondary | Meta values, labels | Dimmer |
| Text — muted | Filter labels, icons | Dimmer still |
| Text — placeholder | Descriptions, hints | Dimmest |

**Rule**: if the hover state consistently looks better than the default, promote the hover value to default and define a new, subtly brighter hover.

### 7.4 LESS Class Name Mismatch (Silent Failure)

LESS compiles and reports zero errors even if no selectors match any element in the DOM. Mismatched class names are completely silent. Always verify class names against the actual HTML generated by your TypeScript before writing overrides:
```bash
grep -n "className\|classList\|innerHTML" src/visual.ts | grep "my-class"
```

### 7.5 Inline Styles Block CSS Overrides

Never hardcode theme colors as inline styles (`element.style.borderColor = "#hex"`) if CSS (dark mode, theming, hover states) needs to control them. Inline styles have the highest specificity — no class-based rule can override them. Use CSS classes instead:
```typescript
// WRONG: element.style.borderLeft = "1px solid #E8ECF0";
// RIGHT: element.classList.add("divider-border");
```

### 7.6 Native `<select>` Background in Dark Mode

Setting `background: transparent` on a `<select>` element causes Chromium/WebView2 to fall back to the OS default (white). Always set an explicit background color in the dark mode block:
```less
.my-visual.my-dark { .filter-select { background: #1e2535; color: #e2e8f0; } }
```

### 7.7 Sticky Header with Negative Top

To make a sticky element escape container padding:
```less
.sticky-header {
    position: sticky; top: -16px;      // negative of container padding
    margin: -16px -16px 0;             // pull out of padding
    padding: 16px 16px 14px;           // restore inner padding
    z-index: 20; background: inherit;
}
```

### 7.8 Scroll Wrapper for Sticky Elements

`position: sticky` only works relative to the nearest scrolling ancestor. If any parent has `overflow: hidden`, sticky has no effect. Solution: create a dedicated scroll wrapper:
```
.outer-wrapper       overflow: hidden   (for border-radius clipping)
  └─ .scroll-area    overflow-y: auto   (the REAL scroll container)
       ├─ .header    position: sticky; top: 0   (works ✓)
       └─ .body
```

---

## 8. Performance

- **Never rebuild all elements on select/deselect** — update only the affected elements (previous + new selection)
- **Avoid double render from `persistProperties()`** — it triggers `update(Data)`. Don't also call render manually before `persistProperties()`
- **Avoid unnecessary `persistProperties()` calls** — each one is a full `update(Data)` round-trip
- **Use `requestAnimationFrame`** for layout calculations that depend on DOM dimensions
- **Use `ResizeObserver`** instead of polling for container size changes
- **Use offscreen `<canvas>` for text measurement** — `ctx.measureText()` is fast and accurate
- **Throttle/debounce expensive operations** (e.g., search input filtering, scroll sync)
- **Set `dataReductionAlgorithm`** in capabilities to cap row count
- **Silent callback variant** — any manager method that fires a callback back to `visual.ts` must have a silent variant (e.g., `silentClose()`) for use in compound operations where `visual.ts` already handles the side effects directly. Without this, compound operations cause callback recursion → stack overflow
- **Differential element updates** — never destroy and recreate ALL DOM/map elements on every `update()`. Use three tiers: full rebuild (initial load), diff-based add/remove (data changed), icons/settings-only refresh (no data change). Extract per-element creation into a helper. Track `dataChanged` and choose the cheapest path

---

## 9. persistProperties

```typescript
this.host.persistProperties({
  merge: [{
    objectName: "myObject",
    properties: { myProp: value },
    selector: {}   // use {} not null
  }]
});
```

- `selector: {}` not `null` — null causes TypeScript error in strict mode
- Triggers `update()` with `VisualUpdateType.Data` — account for this to avoid double renders
- **Auto-action guard**: any automatic behavior (e.g., fit-to-view) must only fire on genuine first load (`prevCount === 0`), not on `persistProperties` round-trips which re-deliver the same data
- **[InteractiveMap]** `dv.metadata.objects` is NOT reliably updated after `persistProperties` — the round-trip can return stale values. For properties controlled exclusively by toolbar (not in format pane slices), ALWAYS preserve in-memory state in `update()`: `newSettings.X = this.settings.X`. Never read from the formatting model or `dv.metadata.objects` for these properties
- **[InteractiveMap]** When a setting has both format pane (default) and toolbar (runtime) controls: always read from `settingsFromModel()` in `update()` for the default. Toolbar overrides by mutating `this.settings` directly WITHOUT `persistProperties` — avoids stale round-trips entirely. Both directions apply immediately with no conflicts.

---

## 10. Power BI Sandbox Constraints

- No `innerHTML` in linted builds — use `document.createElement` / `createElementNS` for SVG
- No external image URLs in some contexts — use inline SVG or data URIs
- Service enforces `privileges` whitelist — add every external domain to `capabilities.json`
- Add `overflow="visible"` on SVG elements when effects (glow, blur, shadow) extend beyond the bounding box — the sandbox container clips by default

---

## 11. What Never Works

- **`categories.select: [fieldA, fieldB]` for independent selection** — cross-join creates composite identities that cannot be separated. Use `for.in` + `group.by` instead
- **`select(ids, true)` (toggle mode) for category clicks** — prior selection state causes unpredictable toggling
- **Reading aggregate values from a single row in cross-joined view** — PBI evaluates measures in per-row filter context
- **`withSeries()` alone for drillthrough** — PBI doesn't recognize series-only identities
- **Reusing a data role across multiple `dataViewMappings` in categories** — PBI assigns each role to one mapping only
- **CSS `right`/`width` to resize third-party library containers** — libraries often can't recalculate during CSS transitions. Use overlay panel pattern instead
- **`setPointerCapture` on scrollable containers** — blocks child click events
- **`overflow: hidden` on parent of sticky element** — kills `position: sticky`
- **`Number(val) || default` for numeric settings** — treats `0` as falsy. Use `val != null ? Number(val) : default`
- **`innerHTML` in linted PBI builds** — use `createElement` / `createElementNS`
- **External image URLs in PBI sandbox** — use inline SVG or data URIs
- **`background: transparent` on native `<select>` in dark mode** — Chromium falls back to OS white
- **Hardcoding theme colors as inline styles** — blocks all CSS overrides (dark mode, hover, theming)
- **Calling full rebuild in deselect handler** — `selectionManager.clear()` may trigger `update(Data)` with undefined dataViews, causing data to be wiped
- **Calling `selectionManager.select().then(() => renderAll())` without updating `selectedIndices`** — the render runs but no element gets `dimmed`/`selected` classes because the state set is empty. Every click handler across all views must populate `selectedIndices` from the resolved `ids` array before calling `renderAll()`
- **Using `String(rowIndex)` as element ID when cross-filtering is supported** — PBI reassigns row indices when filters change. ID "0" in a filtered dataset is a different item than ID "0" in the full dataset. Use content-based keys (e.g., `name_lat_lng`) for stable identity across filter changes
- **Calling `selectionManager.select()` from inside `update()` when reacting to an external filter** — broadcasts selection back to PBI, cross-filtering the source visual and creating a feedback loop. Use visual-only selection (update markers/panel/zoom) without `selectionManager.select()`
- **Reusing `selectionId` references across `update()` cycles** — `selectionId` built from a filtered DataView has incomplete identity expressions. PBI's `selectionManager.select()` throws `expr` error. Always look up the element by stable ID in the current data array and use its fresh `selectionId`
- **`position: sticky` element appended after scroll content** — sticky elements only stick when scrolling past their natural DOM position. If a `sticky; top: 0` element is appended after all content, it sits at the bottom and never reaches the top. Always insert sticky-top elements **before** the content they should float over in DOM order
- **Hover + click on same element: `setInterval` fights `scrollTo`** — `mouseenter` fires before `click` (you must hover to click), so a continuous `setInterval` scroll overrides a discrete `scrollTo({ behavior: "smooth" })`. Fix: track `hoverDir` state, stop interval on click, resume after `scrollTo` completes (with ~150ms delay) only if cursor is still hovering (`hoverDir !== null`). Three flags: `hoverDir` (which arrow is hovered), `scrollInt` (interval handle), `snapping` (click animation in progress)

---

## 12. Debugging

### 12.1 Quick Debug Checklist

| Symptom | Likely Cause |
|---|---|
| Build error reading '0' | `tsconfig.json` missing `"files"` |
| Schema error on privileges | Missing `"privileges": []` |
| Additional properties error | Invalid capability prop |
| Desktop works, Service blank | Missing WebAccess privilege |
| Visual blank with no error | Missing no-data guard in `update()` |
| Elements disappear on deselect | `clear()` wipes data — guard `update()` against undefined dataViews |
| Elements gone after drillthrough return | `update()` not fired — add DOM heartbeat |
| Auto-action on every change | `persistProperties` round-trip — use `prevCount === 0` guard |
| Format pane changes ignored | Exception in `if(dv)` block silently kills render — add inner try-catch |
| Dark mode override has no effect | LESS class names don't match actual HTML classes |
| Theme color not responding to dark mode | Inline style overrides CSS — replace with CSS class |
| Container has 0 dimensions on startup | Third-party library init before container sized — add ResizeObserver |

### 12.2 Debug Overlay Pattern

For diagnosing silent errors in Power BI (no browser console in production), add a temporary overlay:
```typescript
private debugLog(msg: string): void {
    if (!this.debugEl) {
        this.debugEl = document.createElement("div");
        Object.assign(this.debugEl.style, {
            position: "absolute", top: "0", right: "0", zIndex: "99999",
            background: "rgba(0,0,0,0.88)", color: "#0f0", fontSize: "10px",
            fontFamily: "monospace", width: "340px", maxHeight: "220px",
            overflowY: "scroll", padding: "3px 6px", pointerEvents: "all",
        });
        this.root.appendChild(this.debugEl);
    }
    const line = document.createElement("div");
    line.textContent = `[${new Date().toISOString().slice(11,23)}] ${msg}`;
    this.debugEl.appendChild(line);
    while (this.debugEl.children.length > 40) this.debugEl.removeChild(this.debugEl.firstChild!);
    this.debugEl.scrollTop = this.debugEl.scrollHeight;
}
```

**Key log points**: (1) `update()` entry with type value, (2) after settings parse, (3) after data parse with counts, (4) caught exceptions in inner try-catch, (5) before/after render. **Remove before publishing.**

---

## 13. AI Execution Rules

- Never rewrite working logic unless explicitly requested
- Prefer minimal diffs over full rewrites
- Analyze before coding — read relevant files first
- Identify root cause before applying fixes
- Do not touch unrelated modules/files
- Respect architecture and state boundaries
- If a fix fails once, diagnose why before retrying — do not blindly repeat
- Patch only necessary lines — no full-file rewrites

---

## 14. Testing Checklist (After Any Change)

- [ ] Initial load renders correctly
- [ ] Selection works (click to select, click to deselect)
- [ ] Cross-filtering works with other visuals
- [ ] Drillthrough via right-click context menu
- [ ] Drillthrough return restores state (DOM heartbeat fires if needed)
- [ ] Resize redraws correctly (no white space, no misalignment)
- [ ] Format pane changes apply without full reload
- [ ] No unintended auto-actions on persistProperties round-trips
- [ ] No duplicate rendering
- [ ] Tooltips show and hide correctly
- [ ] Empty state handled (no data, no search results)
- [ ] Dark mode toggle works if implemented (all elements, no white patches)
- [ ] `pbiviz package` completes with zero TypeScript errors

---

## 15. Lessons Learned

### 15.1 Table Scroll via Flex Layout (Not maxHeight Measurement)
[retry-lesson] [date: 2026-04-05]

**What was tried first**: Multiple attempts to set `maxHeight` on a table element using JS measurement — estimated row heights, `requestAnimationFrame` with `offsetHeight`, measuring from card bounds, measuring from root container bounds. All failed because the card itself wasn't height-constrained, so `clientHeight === scrollHeight` always.

**Root cause**: The parent containers used `align-items: flex-start`, so cards grew to fit their content. No amount of `maxHeight` on the table helped because the card expanded to accommodate the full table, then the grandparent clipped it with `overflow: hidden`.

**What worked**: Structural CSS fix — `align-items: stretch` on parent containers + `flex: 1 1 0; min-height: 0` on the table. The card stretches to fill available height, the table flexes within it, and `overflow-y: auto` handles scrolling naturally. No JS measurement needed.

**Why the first attempts were wrong**: Measuring DOM dimensions after render to set `maxHeight` is fragile — it depends on layout timing, border/padding accounting, and parent constraint propagation. Flex layout handles all of this declaratively.

### 15.2 group.by Creates Global Groups — Filter Non-Matching Rows
[retry-lesson] [date: 2026-04-05]

**Problem**: Table below each gauge showed the same rows (all tableCategory values from the entire dataset) regardless of which category the gauge represented.

**Root cause**: Power BI's `group.by` mapping creates one group per unique `tableCategory` value across ALL categories globally. Non-matching (category, tableCategory) combinations have null measure values but still appear as groups.

**Solution**: In `parseData()`, skip table rows where `tableValue` is null AND the `value` measure is 0/non-finite:
```typescript
if (tblVal == null && (v === 0 || !isFinite(v))) continue;
```

### 15.3 Percentage Measures Cannot Be Summed Across Groups
[date: 2026-04-05]

**Problem**: User changed DAX measures from counts to percentages (e.g., `COUNT(...)/COUNTROWS(...)`). Gauge showed ~100% for all categories because summing per-group percentages gives ~1.0.

**Root cause**: Percentage measures are evaluated at (category × tableCategory) filter context. The denominator changes per context, so per-group values cannot be meaningfully summed/averaged to get the category-level percentage. The category-level value (e.g., 48.24%) is NOT derivable from the per-group values.

**Solution**: Keep count-based measures in the data model. Add a "Show as %" toggle in the visual that displays `value/max × 100%`. The visual computes the percentage from the correctly-summed counts.

### 15.4 Toolbar Toggle Sync Pattern (Visual ↔ Format Pane)
[date: 2026-04-05]

When a setting has both an in-visual toolbar toggle AND a format pane toggle:
- Toolbar click: mutate `this.formattingSettings` directly, re-render from stored `_gauges`/`_viewport`. NO `persistProperties()` — avoids stale round-trips.
- Format pane change: `update()` fires, `populateFormattingSettingsModel()` reads from model (authoritative). Toolbar override is reset.
- Store `_gauges` and `_viewport` as instance properties so the toolbar can trigger re-render without a full `update()` cycle.

### 15.5 Container-Aware Auto-Scaling via CSS Variables
[date: 2026-04-05]

**Pattern**: Compute a single scale factor from container dimensions in JS, set it as a CSS variable, then use `calc(Npx * var(--scale))` throughout the stylesheet. Format pane font size settings multiply with the scale factor so user overrides stack on top of auto-scaling.

```typescript
const dim = Math.max(container.clientWidth, container.clientHeight);
const scale = Math.max(1, Math.min(2.5, dim / 1200));
// 1200px→1.0, 1500px→1.25, 1800px→1.5, 2400px→2.0, 3000px+→2.5 (max)
container.style.setProperty("--scale", String(scale));
// Font sizes = format pane value × scale
container.style.setProperty("--title-fs", (settings.titleFontSize * scale) + "px");
```

**Three scaling approaches** (use all three together — they complement each other):

| Approach | Purpose | Example |
|---|---|---|
| Container-based CSS variable (`--scale`) | **DEFAULT for all visuals.** Scales all UI chrome (toolbars, buttons, labels, tables) proportionally with container size. Future-proof — visuals grow in complexity over time. | All font sizes, padding, gaps, icon sizes |
| Element-ratio (`elementSize / referenceSize`) | Supplement for elements inside a dynamically-sized parent (e.g., text inside an SVG). Stacks on top of `--scale`. | Gauge center value label scaling with arc diameter |
| Flex layout (`flex: 1 1 0`) | Space-filling elements that should grow/scroll with container. Not a font scaling mechanism — handles layout. | Tables, lists, content areas below fixed headers |

**ALWAYS use container-based `--scale` as the default** in every new visual, even with just 1 UI element. Reasons:
- Visuals grow — you start with 1 toggle, then add search, filters, legend. Retrofitting `--scale` later is harder than starting with it.
- It's additive — format pane settings still work (`setting * scale`), users fine-tune on top.
- Cost is ~5 lines of JS + CSS variables instead of hardcoded `px`. Minimal complexity.
- Handles phone-to-4K-TV range automatically.

**MANDATORY: Dual Scale Mode** — every visual must implement BOTH modes with a format pane toggle:

```typescript
// settings.ts
public scaleMode: string = "auto";   // "auto" | "fixed"
public fixedScale: number = 1.5;      // user-defined (0.5–4.0)
```

```json
// capabilities.json
"scaleMode": {
  "displayName": "Scale Mode",
  "type": { "enumeration": [
    { "value": "auto", "displayName": "Auto" },
    { "value": "fixed", "displayName": "Fixed" }
  ]}
},
"fixedScale": { "displayName": "Fixed Scale Value", "type": { "numeric": true } }
```

```typescript
// visual.ts — in renderAll()
let scale: number;
if (settings.scaleMode === "fixed") {
    scale = Math.max(0.5, Math.min(4, settings.fixedScale));
} else {
    const dim = Math.max(container.clientWidth, container.clientHeight);
    scale = Math.max(1, Math.min(2.5, dim / 1200));
}
```

- **Auto**: `max(width, height) / 1200`, clamped 1.0–2.5. Scales with container.
- **Fixed**: user-set value, clamped 0.5–4.0. Stays constant — ideal for small visuals on large screens.

**Key rules**:
- Clamp with min/max to prevent extreme values
- Set font size CSS variables as `setting * scale` so format pane overrides work additively
- Every `px` value in the stylesheet should reference a CSS variable, not be hardcoded
- Use flex column layout (toolbar `flex-shrink: 0`, content `flex: 1 1 0; min-height: 0`) so content fills remaining space

### 15.6 Never Use Native `<select>` in Scaled Visuals
[date: 2026-04-05]

**Problem**: Native `<select>` dropdown popup positioning is controlled by Chromium/WebView2. With CSS scaling (`calc()` / `transform`), the popup appears far from the trigger element — cannot be fixed with CSS.

**Solution**: Replace with custom dropdown panels: `.filter-trigger` (clickable value) + `.filter-panel` (positioned `absolute; top: calc(100% + 4px)`) containing `.filter-panel-item` elements. Toggle `.open` class on click, close on outside click via `document.addEventListener("click", ...)`.

### 15.7 Don't Stack Two Scaling Approaches on One Element
[date: 2026-04-05]

**Problem**: Center value label used element-ratio (`size / 140`) AND container-scale (`* scale`). Result: text was disproportionately large on big containers.

**Rule**: Each element gets ONE scaling approach. If it already scales via element-ratio (e.g., SVG text sizing with parent), do NOT also multiply by container `--scale`. The two approaches complement each other across different elements, not on the same element.

### 15.8 flex-shrink: 0 on All Non-Collapsible Children in Scrollable Containers
[date: 2026-04-05]

**Problem**: Added `overflow-y: auto` to a flex column card. The SVG container and title collapsed to 0 height because flex defaults to `flex-shrink: 1`.

**Rule**: When a flex container has `overflow: auto/scroll`, every child that must keep its natural size needs `flex-shrink: 0`. Only the element intended to scroll/fill (e.g., a table) should use `flex: 1 1 0` or remain shrinkable.

### 15.9 Scroll Snap: Visibility Detection Needs Tolerance
[retry-lesson] [date: 2026-04-05]

**What was tried first**: `element.getBoundingClientRect().top < container.getBoundingClientRect().bottom` to detect if an element is "in view." This reported the element as visible even when only 4px was technically inside the container bounds — invisible to the user due to padding and border-radius clipping.

**Root cause**: Cards have `padding: 20px` and `border-radius: 14px`. Content within the last ~20px of the card is clipped or hidden behind rounded corners. The pure geometric check doesn't account for visual clipping.

**Solution**: Add a tolerance matching the card padding: `tRect.top < cRect.bottom - TOLERANCE` where `TOLERANCE = 20`. The element is only "visible" if at least 20px of it is inside the card bounds.

**Why the first attempt was wrong**: `getBoundingClientRect()` reports layout position, not visual visibility. Padding, border-radius, and `overflow: hidden` clipping are not reflected in the rect values.

### 15.10 scrollIntoView Bubbles to Page — Use scrollTo on Container
[retry-lesson] [date: 2026-04-05]

**Problem**: `element.scrollIntoView({ behavior: "smooth" })` scrolled the entire Power BI page, not just the card container.

**Solution**: Use `container.scrollTo({ top: element.offsetTop, behavior: "smooth" })` instead — scoped to the specific scroll container.

### 15.11 Scroll Event Won't Fire at scrollTop=0 Going Up
[retry-lesson] [date: 2026-04-05]

**Problem**: After snapping down and hiding the gauge (`scrollTop = 0`), the `scroll` event never fires when the user scrolls up — there's nowhere to scroll to, so `scrollTop` stays 0 and the event doesn't trigger.

**Solution**: Use the `wheel` event instead. It fires regardless of scroll position — `deltaY < 0` detects upward intent even at `scrollTop = 0`. Then restore the hidden content and animate back.

### 15.12 requestAnimationFrame Scroll Animation Syncs With Scroll Listeners
[date: 2026-04-05]

**Pattern**: When scroll sync is enabled across multiple containers, use `requestAnimationFrame` with direct `container.scrollTop = value` instead of `scrollTo({ behavior: "smooth" })`. Each frame's `scrollTop` assignment fires the `scroll` event, which the sync listener picks up and propagates to all other containers. Native `scrollTo` smooth doesn't fire intermediate events — the sync only sees the final position.

### 15.13 Custom Events for Cross-Card Snap Sync
[date: 2026-04-05]

**Pattern**: When multiple independent cards need to snap in sync but each has its own private state (`gaugeHidden`, `isSnapping`), use custom DOM events (`mg-snap-hide`, `mg-snap-restore`) dispatched to all `.mg-card` elements. Each card listens and handles its own state transition. Only dispatch when sync scroll is enabled.

### 15.14 Section Snap Animation: Use translateY on Inner Wrapper, NOT scrollTop
[retry-lesson] [date: 2026-04-05]

**Problem**: Needed to animate between two "pages" within a card — gauge view and table view. Scrolling down should smoothly slide the gauge out and anchor the title+table. Scrolling up should slide back.

**What was tried and failed** (8+ attempts):
1. `card.scrollTop` animation via `requestAnimationFrame` — **stuttered on scroll-down** because WebView2's compositor had already committed to a native scroll frame before `preventDefault` took effect. Scroll-up worked because `scrollTop=0` meant no native scroll context to fight.
2. `scrollTo({ behavior: "smooth" })` — too fast, no control over duration.
3. CSS `scroll-snap-type: y mandatory` — didn't work in WebView2.
4. `overflow-y: hidden` toggled before animation — still too late, compositor already queued scroll.
5. `setInterval` with small pixel steps — too slow.
6. Spring physics — overcomplicated, didn't fix root cause.
7. Capture phase + `stopImmediatePropagation` — still had the lag.
8. `display: none` on gauge after snap — collapsed inner layout, sent remaining content above clip boundary.

**Root cause**: `scrollTop` manipulation fights the browser's native scroll compositor in WebView2. Any element with `overflow-y: auto/scroll` has an active scroll context that the compositor thread manages independently of JS. `preventDefault` on wheel events only stops NEW scrolls — it can't cancel a scroll frame the compositor already queued.

**What finally worked**: `transform: translateY()` on an inner wrapper div.

**Architecture**:
```
card (.mg-card)
  overflow: hidden        ← clipping viewport, NO scroll context
  padding: 0              ← padding moves to inner
  └── inner (.mg-card-inner)
        display: flex; flex-direction: column; padding: 20px
        transform: translateY(Npx)   ← animated via rAF
        ├── svgWrap (gauge)
        ├── title (category label)
        └── table (detail rows)
```

**How it works**:
- Card is `overflow: hidden` — acts as a clipping viewport with ZERO scroll context
- All content lives inside an inner wrapper div
- Snap-down: `translateY(-Npx)` slides inner up → gauge exits above card border, clipped by `overflow: hidden` → title+table visible
- Snap-up: `translateY(0)` slides inner back → gauge slides back into view
- Animation uses `requestAnimationFrame` with ease-out cubic: `1 - (1-t)³`
- Wheel events `preventDefault` on the card — since there's no scroll context (overflow: hidden), preventDefault has 100% effect from frame zero

**Critical rules**:
1. **NEVER use `display: none` to hide the slid-out element** — it collapses the inner layout while `translateY` is still applied, sending remaining content above the clip boundary. `overflow: hidden` already visually hides it.
2. **NEVER use `will-change: transform` on the inner** — WebView2 promotes it to a GPU compositor layer that is NOT clipped by the parent's `overflow: hidden`. The gauge slides above the card border visibly.
3. **NEVER add an overflow guard** (`inner.offsetHeight <= card.clientHeight`) — the snap is a view-toggle feature, not an overflow mechanism. It should fire regardless of whether content fits.
4. **Move padding from card to inner** — card needs `padding: 0` so `overflow: hidden` clips at the card border, not inside the padding.
5. **Use `getBoundingClientRect()` for slide distance** — `offsetTop` measures from the nearest positioned ancestor which may not be the card. `getBoundingClientRect()` gives viewport-relative coordinates that are always correct:
```typescript
const getSlideAmt = () => {
    const cardTop  = card.getBoundingClientRect().top;
    const titleTop = title.getBoundingClientRect().top;
    return -(titleTop - cardTop - innerPadding);
};
```

**Implementation template for any visual**:
```typescript
// 1. Structure
card.style.overflow = "hidden";
card.style.padding = "0";
const inner = el("div", "mg-card-inner"); // flex column, padding: 20px
inner.appendChild(contentA);  // e.g., gauge
inner.appendChild(contentB);  // e.g., title
inner.appendChild(contentC);  // e.g., table
card.appendChild(inner);

// 2. State
let isSnapping = false;
let currentY = 0;
let viewB = false; // false = showing contentA, true = showing contentB

const setY = (y: number) => {
    currentY = y;
    inner.style.transform = `translateY(${y}px)`;
};

// 3. Slide amount (how far to push contentA out of view)
const getSlideAmt = () => {
    const cardTop = card.getBoundingClientRect().top;
    const anchorTop = contentB.getBoundingClientRect().top;
    return -(anchorTop - cardTop - 20); // 20 = inner padding
};

// 4. Animation
const snapAnimate = (from: number, to: number, onDone: () => void) => {
    isSnapping = true;
    const diff = to - from;
    const startTime = performance.now();
    const DURATION = 350;
    const ease = (t: number) => 1 - Math.pow(1 - t, 3); // ease-out cubic
    const step = (now: number) => {
        const p = Math.min((now - startTime) / DURATION, 1);
        setY(from + diff * ease(p));
        if (p < 1) requestAnimationFrame(step);
        else { setY(to); onDone(); setTimeout(() => { isSnapping = false; }, 50); }
    };
    requestAnimationFrame(step);
};

// 5. Wheel handler
card.addEventListener("wheel", (e: WheelEvent) => {
    if (isSnapping) { e.preventDefault(); return; }
    if (e.deltaY > 0 && !viewB) {
        e.preventDefault();
        snapAnimate(currentY, getSlideAmt(), () => { viewB = true; });
    } else if (e.deltaY < 0 && viewB) {
        e.preventDefault();
        snapAnimate(currentY, 0, () => { viewB = false; });
    }
}, { passive: false });
```

**Why all other approaches failed**: They all tried to work WITH the browser's scroll system (`scrollTop`, `scrollTo`, `scroll-snap-type`). In WebView2, the compositor thread owns the scroll context and processes scroll independently of the JS thread. By the time your wheel handler runs and calls `preventDefault`, the compositor has already committed at least one scroll frame. The ONLY way to get zero-lag animation is to eliminate the scroll context entirely (`overflow: hidden`) and move content with `transform` which is purely a paint operation — no scroll system involvement.

### 15.15 Selection Rehydration Pattern (Declarative Selection State)
[retry-lesson] [date: 2026-04-06]

**Problem**: Clicking a gauge while an external cross-filter is active caused PBI to clear the filter and call `update()`, which rebuilt the DOM. The click handler's CSS class additions were lost because the DOM was destroyed and recreated. The selection styling only appeared on a second click.

**What was tried first**: A `_selectedCategories: Set<string>` stored selected category names. After re-render in `update()`, a reapplication block matched categories and re-added CSS classes. This partially worked but missed toolbar re-renders (which call `renderVisual()` directly, not `update()`), and the Set could get out of sync.

**Root cause**: Selection styling was applied imperatively (one-shot in click handler). Any re-render destroyed it. The reapplication was only in `update()`, not in all render paths.

**What worked** (Replit pattern): Decouple recording from rendering.
1. `_activeSelectionCategory: string | null` — single field, records intent
2. Click handler writes to the field (not just DOM classes)
3. **End of `renderVisual()`** — rehydration block: if field is set, find matching card, add `mg-card-selected`, call `dimNonSelectedCards()`

```typescript
// At end of renderVisual():
if (this._activeSelectionCategory !== null) {
    this.container.querySelectorAll(".mg-card").forEach(c => {
        const catName = c.querySelector(".mg-category-title")?.textContent?.trim() ?? "";
        if (catName === this._activeSelectionCategory!.toUpperCase()) {
            c.classList.add("mg-card-selected");
        }
    });
    this.dimNonSelectedCards();
}
```

**Why it works**: Every render path (update, toolbar toggle, snap re-render) ends with `renderVisual()`, which always checks `_activeSelectionCategory`. The click handler just sets the field — the next render (or the current render) handles the DOM.

**Key principle**: Make styling **declarative** (driven by state at render time), not **imperative** (one-shot in event handler). Any state that must survive DOM rebuilds needs a persistent field + rehydration at render time.

### 15.16 Highlight Mode: Reading Power BI Cross-Filter Data
[date: 2026-04-06]

**Pattern**: Power BI sends cross-filter highlights via `dataView.categorical.values[].highlights[]`. Each value column has a parallel `highlights` array — `highlights[i]` is non-null if category `i` is highlighted, null if not.

```typescript
const catValues = dataView.categorical?.values;
let hasHighlights = false;
const highlighted = new Set<string>();
if (catValues) {
    for (const col of catValues) {
        if (col.highlights) {
            hasHighlights = true;
            for (let i = 0; i < cats0.values.length; i++) {
                if (col.highlights[i] != null) {
                    highlighted.add(String(cats0.values[i]));
                }
            }
        }
    }
}
```

**Requirements**:
- `"supportsHighlight": true` must be in capabilities.json
- Highlight data only appears when another visual cross-filters this one
- Apply dimming AFTER render (DOM must exist)
- Use case-insensitive matching (display titles are uppercased)
- Auto-scroll to first highlighted card for discoverability
- **PBI filter→highlight mode switch**: at ~3 slicer values, PBI switches from sending only filtered rows (category set shrinks) to sending ALL rows with a highlight overlay (category set = all). Category set diff stops working — use highlight set diff (`_prevHighlightedCategories` vs current) as the alternative signal for "one new value was added to the slicer."
- **Scroll restoration must be co-located with styling rehydration**: both scroll position and CSS classes are lost on every DOM rebuild. Restore them in the same block (inside `renderVisual()`). If scroll is restored in `update()` but styling in `renderVisual()`, one can run without the other.

### 15.17 selectionManager Has Full Public API
[date: 2026-04-06]

**Correction**: `getSelectionIds()`, `hasSelection()`, and `registerOnSelectCallback()` are ALL on the public `ISelectionManager` interface. They have been since early API versions. `select()` returns `JQueryPromise<ISelectionId[]>` (thenable with `await`).

**Key usage**: Always check `selectionManager.hasSelection()` in `update()` to detect external deselection. If false, clear any local selection state (`_activeSelectionCategory = null`) to prevent stale dimming.

### 15.18 CSS `contain` on Scroll Containers — Use `contain: layout paint`, NOT `strict`
[retry-lesson] [date: 2026-04-06]

**Problem**: `contain: strict` includes `contain: size` which forces the element to have explicit dimensions. Elements using flex/auto height collapse to 0.

**Solution**: Use `contain: layout paint` instead — isolates repaint without requiring explicit height. Only use `contain: strict` when the element has a fixed `height` or `max-height` set explicitly.

**Avoid**: `contain: strict` on any element that derives its height from content (flex children, auto-height tables, etc.).

### 15.19 Debounce Tooltip mousemove (50ms)
[date: 2026-04-06]

**Pattern**: `tooltipService.show()` is cheap per call but firing 60 times/second during mousemove can impact scroll performance. Throttle to 50ms:
```typescript
let ttTimer = 0;
el.addEventListener("mousemove", (e) => {
    if (ttTimer) return;
    ttTimer = window.setTimeout(() => { ttTimer = 0; }, 50);
    tooltipService.show({ coordinates: [e.clientX, e.clientY], ... });
});
```

### 15.20 Always Assign Inline Styles, Never Conditionally Skip
[date: 2026-04-06]

**Problem**: `if (color) el.style.background = color` only sets the style when a value exists. On reset (empty value), the condition is false, but the stale inline style from the previous render persists — the element keeps the old color until a page change.

**Rule**: Always assign: `el.style.background = color || ""`. Setting to empty string `""` removes the inline override, letting CSS take over immediately.

```typescript
// ❌ Wrong — stale inline style persists on reset
if (color) el.style.background = color;

// ✅ Correct — always assign, empty clears inline override
el.style.background = color || "";
```

Applies to ALL user-controlled color/size overrides applied as inline styles.

### 15.21 Zero-Flicker Settings Updates via CSS Variables (No DOM Rebuild)
[date: 2026-04-06]

**Problem**: Every format pane change (color, font size, scale, dark mode toggle) triggered a full DOM rebuild (`container.innerHTML = ""`). This destroyed UI state — expanded cards collapsed, scroll position reset, animations replayed. The visual flickered on every settings tweak.

**Root cause**: `update()` treated all PBI updates identically — parse settings, parse data, rebuild DOM. Format pane changes arrive as `VisualUpdateType.Data` (type=2), same as actual data changes, so there was no distinction.

**Solution**: Drive ALL settings through CSS custom properties on the root element. Separate `update()` into two paths:

```typescript
// 1. Extract all CSS variable logic into applySettings()
private applySettings(): void {
    // Dark mode class
    this.container.classList.toggle("my-dark", this.settings.darkMode);

    // Scale
    const scale = computeScale(this.settings);
    this.container.style.setProperty("--toolbar-scale", String(scale));

    // Font sizes (setting × scale)
    this.container.style.setProperty("--title-fs", (settings.titleFontSize * scale) + "px");
    // ... all other font sizes

    // Color overrides — set when user provided, remove when empty so LESS fallback applies
    const setOrClear = (name: string, val: string) => {
        if (val) this.container.style.setProperty(name, val);
        else this.container.style.removeProperty(name);
    };
    setOrClear("--ov-bg", settings.bgColor);
    // ... all other color overrides
}

// 2. In update(), detect if data actually changed
update(options): void {
    this.settings = parseSettings(dv);
    this.applySettings();  // ← always runs, zero DOM work

    if (this.didDataChange(dv)) {
        this.data = parseData(dv);
        this.renderAll();      // ← full rebuild only on data change
    } else {
        this.updateInlineStylesInPlace();  // ← patch data-driven inline styles
    }
}

// 3. Lightweight data change detection
private didDataChange(dv: DataView): boolean {
    const rows = dv.categorical.categories[0].values;
    const hash = `${rows.length}_${rows[0]}_${rows[rows.length - 1]}`;
    if (hash !== this._lastHash) { this._lastHash = hash; return true; }
    return false;
}
```

**LESS consumption** — all elements reference CSS variables, browser handles cascade instantly:
```less
.my-visual {
    .title { font-size: var(--title-fs, 16px); }
    .card  { background: var(--ov-card, #fff); }
}
.my-visual.my-dark {
    background: var(--ov-bg, #0f1117);
    .card { background: var(--ov-card, #161b26); }
}
```

**For data-driven inline styles** (e.g., per-row status colors that depend on both data AND settings): add an `updateInlineStylesInPlace()` method that walks existing DOM elements and patches only inline style values without destroying/recreating elements.

**Key rules**:
1. **Every** settings-driven visual property must be a CSS variable — never hardcode a settings value during DOM creation
2. `applySettings()` is called on EVERY `update()` — it's the single place CSS variables are set
3. `renderAll()` also calls `applySettings()` internally (for full rebuilds)
4. Color override defaults must be **empty strings** (`""`) — so `removeProperty` clears the variable and LESS fallbacks apply
5. `didDataChange()` must be lightweight — compare row count + boundary values, not deep equality
6. The `renderAll()` path still exists for genuine data changes, initial load, and view mode switches

**Why CSS variables beat DOM walking**:
- One `setProperty` call propagates to every element using that variable — no iteration
- New elements added later automatically inherit the current value
- The style-only update path becomes trivial (just set a handful of CSS variables)
- Zero layout thrash — browser batches all changes into one repaint

### 15.22 Data Hash Gate: Fast Path vs Full Rebuild
[retry-lesson] [date: 2026-04-06]

**Problem**: CSS variables (Phase 1) were set but the DOM was still fully rebuilt on every `update()`, destroying scroll position, animations, and card states. Needed a way to skip the rebuild for settings-only changes.

**What was tried first**: `VisualUpdateType` bitmask — Replit suggested checking `options.type & Data`. This was wrong because Power BI sends `type=2` (Data) for BOTH data changes AND format pane changes. There's no separate "settings only" bit.

**What was tried second**: Hash of `rows.length + boundary values`. Too fragile — cross-filtering can change middle rows while keeping the same length and boundary values.

**What finally worked**: Full fingerprint hash of actual data + ALL settings:
```typescript
const cats = dv.categorical?.categories?.[0]?.values ?? [];
const hlHash = /* highlight indices */;
const settingsHash = JSON.stringify({ /* ALL format pane values */ });
const dataHash = `${cats.join("|")}_${valCount}_${colNames}_${hlHash}_${settingsHash}`;
```

**Critical rules**:
1. **Every format pane setting must be in the hash** — no exceptions. A setting not in the hash silently does nothing when changed. Add new settings to the hash immediately when creating them.
2. **Include highlight state** — cross-filter highlights don't change categories but change visual appearance (dimming). Without highlight hash, highlight dimming breaks on fast path.
3. **Include structural booleans** — `showOverall`, `showTables`, `showNeedle`, `scrollEnabled`, `enableScrollSnap`, `showSummaryBar`, `syncScroll`, `showAsPercent`, `darkMode` all change DOM structure or element state.
4. **Reconcile selection in fast path** — `hasSelection()` check must run in both paths. Fast path can fire during external deselect (data unchanged), leaving stale `_activeSelectionCategory` and dimmed cards.
5. **Move RAF cancels below hash check** — only cancel auto-scroll/edge-hover when actually rebuilding DOM. Fast path should preserve running animations.
6. **Fast path = resize/scroll only in practice** — with all settings in the hash, the fast path fires when PBI sends the same data+settings but different viewport (resize). This is the correct and only use case.

**Why `VisualUpdateType` doesn't work**: PBI fires `type=2` for format pane changes because they're persisted to `dv.metadata.objects`. There's no flag to distinguish "user changed a color" from "user added a field." The hash approach is the only reliable method.

### 15.23 CSS `contain: layout paint` (Not `strict`) on Scroll Containers
[date: 2026-04-06]

**`contain: strict`** includes `contain: size` — forces explicit dimensions. Elements using flex/auto height collapse to 0. Use **`contain: layout paint`** instead — isolates repaint without requiring explicit height.

### 15.24 Tooltip mousemove Throttle (50ms)
[date: 2026-04-06]

Throttle `tooltipService.show()` to 50ms on `mousemove`. Cheap per call but 60/second impacts scroll performance:
```typescript
let ttTimer = 0;
el.addEventListener("mousemove", (e) => {
    if (ttTimer) return;
    ttTimer = window.setTimeout(() => { ttTimer = 0; }, 50);
    tooltipService.show({ coordinates: [e.clientX, e.clientY], ... });
});
```

### 15.25 selectionManager Full Public API
[date: 2026-04-06]

**Correction**: `getSelectionIds()`, `hasSelection()`, and `registerOnSelectCallback()` are ALL on the public `ISelectionManager` interface since early API versions. `select()` returns `JQueryPromise<ISelectionId[]>` (thenable with `await`).

Key usage: always check `hasSelection()` in `update()` and fast path to detect external deselection. If false, clear local selection state.

### 15.26 Horizontal Wheel Scroll on Horizontal Containers
[date: 2026-04-06]

**Problem**: Power BI's iframe captures wheel events before they reach horizontal scroll containers. Native horizontal scroll (`deltaX` from tilt-wheel/trackpad) works inconsistently.

**Solution**: Manual wheel handler on root container with smooth inertia animation:
```typescript
// Instance fields
private _hScrollTarget = 0;
private _hScrollRaf: number | null = null;

// In render, after catSection is built:
this._hScrollTarget = catSection.scrollLeft;
const animateH = () => {
    const diff = this._hScrollTarget - catSection.scrollLeft;
    if (Math.abs(diff) < 0.5) { catSection.scrollLeft = this._hScrollTarget; this._hScrollRaf = null; return; }
    catSection.scrollLeft += diff * 0.12; // 0.12 = easing factor (lower = more glide)
    this._hScrollRaf = requestAnimationFrame(animateH);
};
container.addEventListener("wheel", (e) => {
    const overCard = (e.target as HTMLElement).closest(".mg-card");
    const delta = e.deltaX !== 0 ? e.deltaX : (!overCard ? e.deltaY : 0);
    if (delta === 0) return;
    e.preventDefault();
    const max = catSection.scrollWidth - catSection.clientWidth;
    this._hScrollTarget = Math.max(0, Math.min(max, this._hScrollTarget + delta));
    if (!this._hScrollRaf) this._hScrollRaf = requestAnimationFrame(animateH);
}, { passive: false });
```

**Key rules**:
- `deltaX !== 0 ? deltaX : deltaY` — catches tilt-wheel, trackpad, and fallback for mice that only send deltaY
- Guard card/table: `deltaY` over a card → goes to vertical scroll, not horizontal
- Instance variables for `_hScrollTarget` and `_hScrollRaf` — survive renders
- Cancel RAF on DOM rebuild
- Reset `_hScrollTarget` to `scrollLeft` after rebuild
- Listen on root container, not the scroll container — catches events from toolbar, gaps, anywhere
- `{ passive: false }` required for `preventDefault`
- `0.12` easing factor: lower = smoother glide, higher = snappier

---

## 16. Animation Techniques Reference

### Decision Table: Which Animation to Use

| Scenario | Technique | Why |
|---|---|---|
| **Scroll snap between sections** | `transform: translateY()` on inner wrapper via rAF | Bypasses native scroll compositor. Zero lag. See §15.14 |
| **Smooth auto-scroll to target** | `setInterval(16ms)` with small pixel steps | Controllable speed, fires scroll events for sync. See §15.12 |
| **Horizontal wheel inertia** | rAF with `diff * 0.12` easing factor | Accumulates target, glides to rest. See §15.26 |
| **CSS transitions (hover, select)** | CSS `transition` property | GPU composited, zero JS. Best for hover/opacity/transform |
| **Element fade-in/out** | CSS `opacity` + `transition: opacity 250ms ease` | Cheapest animation, no layout thrash |
| **Scroll position restore** | Direct `scrollLeft = value` (no animation) | Instant, no visual artifact needed |

### Easing Functions

```typescript
// Ease-out cubic — starts fast, decelerates. Best for snap animations.
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

// Ease-in-out quad — smooth both ends. Good for general transitions.
const easeInOut = (t: number) => t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;

// Inertia/lerp — exponential decay. Good for wheel scroll, drag release.
// Apply per frame: position += (target - position) * factor
// factor 0.08 = heavy glide, 0.12 = medium, 0.2 = light, 0.5 = snappy
```

### rAF Animation Template

```typescript
const animate = (from: number, to: number, duration: number, apply: (v: number) => void, onDone: () => void) => {
    const diff = to - from;
    const start = performance.now();
    const ease = (t: number) => 1 - Math.pow(1 - t, 3);
    const step = (now: number) => {
        const p = Math.min((now - start) / duration, 1);
        apply(from + diff * ease(p));
        if (p < 1) requestAnimationFrame(step);
        else { apply(to); onDone(); }
    };
    requestAnimationFrame(step);
};
```

### Inertia Scroll Template

```typescript
let target = container.scrollLeft;
let rafId: number | null = null;
const FACTOR = 0.12;
const tick = () => {
    const diff = target - container.scrollLeft;
    if (Math.abs(diff) < 0.5) { container.scrollLeft = target; rafId = null; return; }
    container.scrollLeft += diff * FACTOR;
    rafId = requestAnimationFrame(tick);
};
// On input (wheel/drag):
target = Math.max(0, Math.min(max, target + delta));
if (!rafId) rafId = requestAnimationFrame(tick);
```

### Critical Rules

1. **Never use `scrollTo({ behavior: "smooth" })` in WebView2 for controlled animations** — speed is not configurable, doesn't fire intermediate scroll events (breaks sync), too fast for most UX needs.
2. **Never use `will-change: transform`** in WebView2 — promotes element to GPU layer that breaks `overflow: hidden` clipping. Just use `transform` directly.
3. **Never animate `scrollTop` on an `overflow-y: auto` container going downward** — WebView2 compositor fights your JS. Use `overflow: hidden` + `translateY` instead. See §15.14.
4. **Always cancel RAF/setInterval on DOM rebuild** — stale animation loops on destroyed elements waste CPU and can cause errors.
5. **Use `{ passive: false }` on any wheel handler that calls `preventDefault`** — otherwise the browser ignores it.
6. **CSS transitions for simple state changes** (hover, select, dim) — don't over-engineer with JS what CSS can do in one property.
7. **Duration guidelines**: 150ms for micro-interactions (hover), 250ms for state changes (select/dim), 350ms for page transitions (snap), 400-800ms for scroll-to-target.

### 15.27 Hover Lift Effect (Dark vs Light Mode)
[date: 2026-04-06]

Card hover lift using `transform: translateY` + `box-shadow`. Dark mode needs stronger shadows (higher opacity, larger blur) because dark backgrounds absorb shadow.

```less
// Light mode
.card {
    transition: box-shadow 0.25s;
    &:hover { box-shadow: 0 4px 16px rgba(0,0,0,0.06); }
}
// Dark mode — add lift + stronger shadow
.my-dark .card {
    transition: box-shadow 0.25s, transform 0.25s;
    &:hover { transform: translateY(-2px); box-shadow: 0 8px 28px rgba(0,0,0,0.55); }
}
```

### 15.28 Edge Scroll Zones (Hover-Reveal Arrows)
[date: 2026-04-06]

Scroll arrows that appear on container hover, auto-hide at scroll boundaries, support both hover-scroll (setInterval) and click-snap (scrollTo).

**CSS**: `opacity: 0` → parent `:hover` reveals → `.hidden` class hides at boundary:
```less
.edge-scroll-zone { opacity: 0; transition: opacity 0.3s; &.hidden { opacity: 0 !important; } }
.content-area:hover .edge-scroll-zone:not(.hidden) { opacity: 0.7; }
```

**JS**: Three interaction modes that must not fight each other:
1. **Hover**: `setInterval` scrolls 3px/frame while cursor is over arrow
2. **Click**: `scrollTo({ behavior: "smooth" })` snaps to next element boundary
3. **Snap guard**: Click stops interval, resumes only after snap completes AND cursor still hovers

```typescript
arrow.addEventListener("click", () => {
    snapping = true;
    if (scrollInt) { clearInterval(scrollInt); scrollInt = null; }
    container.scrollTo({ top, behavior: "smooth" });
    snapTimer = window.setTimeout(() => {
        snapping = false;
        if (hoverDir !== null) setTimeout(() => {
            if (hoverDir !== null && !snapping) startScroll(hoverDir);
        }, 150);
    }, 500);
});
```

### 15.29 Drag-to-Pan: Block Click After Drag
[date: 2026-04-06]

After pointer drag on a scrollable container, `pointerup` fires a `click` event. Prevent accidental selection with a one-time capture-phase listener:

```typescript
container.addEventListener("pointerdown", (e) => {
    startY = e.clientY; startScroll = container.scrollTop;
    container.style.cursor = "grabbing";
});
container.addEventListener("pointerup", () => {
    container.style.cursor = "grab";
    // Block the click that fires after drag
    const blockClick = (ev: MouseEvent) => {
        ev.stopPropagation(); ev.preventDefault();
        container.removeEventListener("click", blockClick, true);
    };
    container.addEventListener("click", blockClick, true);
});
```

### 15.30 Dropdown Blur Delay (150ms)
[date: 2026-04-06]

Dropdown items need time for their `click` to fire before the input's `blur` hides them:
```typescript
input.addEventListener("blur", () => {
    setTimeout(() => dropdown.classList.remove("visible"), 150);
});
```
Without the delay, `blur` fires before `click`, and the click never registers. 150ms is enough for click but fast enough to feel responsive.

### 15.31 Micro-Transition Duration Guide
[date: 2026-04-06]

| Duration | Use Case | Examples |
|----------|----------|---------|
| 0.12s | Tiny elements, color/bg changes | Tab buttons, chips, dropdown items |
| 0.15s | Medium controls, multi-property | View toggles, filter triggers, clear buttons |
| 0.25s | Card-level state changes | Hover shadows, opacity dimming |
| 0.30s | Structural transforms | Chevron rotation, button expand state |
| 0.35s | Content reveal/hide | Expand/collapse body panels |
| 0.50s | Container-level scroll snap | Snap-to-card completion |

**Easing guide**:
- `cubic-bezier(0.4,0,0.2,1)` (Material Standard) — expand/collapse, transforms
- Default `ease` — simple property changes (opacity, color, shadow)
- `cubic-bezier(0,0,0.2,1)` (ease-out) — elements entering view
- `cubic-bezier(0.4,0,1,1)` (ease-in) — elements leaving view

### 15.32 SVG Line Draw Animation (Stroke-Dashoffset)
[date: 2026-04-06]

Animate polylines drawing from origin to destination using SVG stroke-dasharray:
```typescript
requestAnimationFrame(() => {
    const pathEl = line.getElement() as SVGPathElement;
    const len = pathEl.getTotalLength();
    pathEl.style.strokeDasharray = String(len);
    pathEl.style.strokeDashoffset = String(len);
    pathEl.style.transition = `stroke-dashoffset 600ms ease-out ${i * 80}ms`;
    requestAnimationFrame(() => {
        pathEl.style.strokeDashoffset = "0";
        // Cleanup after animation so Leaflet can redraw at zoom changes
        setTimeout(() => {
            pathEl.style.transition = "";
            pathEl.style.strokeDasharray = "";
            pathEl.style.strokeDashoffset = "";
        }, 600 + i * 80 + 50);
    });
});
```
- Stagger: `i * 80ms` per line (first immediate, +80ms each)
- Cleanup is critical — leaving inline `strokeDasharray` prevents Leaflet from redrawing at different zoom levels
- Double `requestAnimationFrame` ensures SVG element exists and is painted before measuring

### 15.33 Smart Zoom: Best Field-of-View Selection
[date: 2026-04-06]

When zooming to a selected element + its N nearest neighbors, the bounds might be tighter than a fixed zoom level (e.g., all neighbors in the same city). Compare both options and pick the wider view:
```typescript
const bounds = L.latLngBounds(allSites.map(s => [s.lat, s.lng]));
const boundsZoom = map.getBoundsZoom(bounds, false, L.point(60, 60));
const FIXED_ZOOM = 13;
if (boundsZoom > FIXED_ZOOM) {
    map.flyTo([site.lat, site.lng], FIXED_ZOOM, { duration: 0.9 });
} else {
    map.flyToBounds(bounds, { padding: [60, 60], duration: 0.9, easeLinearity: 0.25 });
}
```
- `getBoundsZoom` returns what zoom Leaflet WOULD use — compute without applying
- Higher zoom = more zoomed in = smaller field of view
- This prevents over-zooming when neighbors are clustered

### 15.34 Deferred selectionManager.clear() After Zoom Animation
[date: 2026-04-06]

`selectionManager.clear()` triggers `update(Data)` which calls `invalidateSize()` and `setMarkers()`, interrupting any in-progress `flyToBounds` animation. Defer it until after the animation completes:
```typescript
// Zoom animation is 0.9s, panel slide is 0.45s
setTimeout(() => this.selectionManager.clear(), 1200);
```
Without deferral, the zoom-out animation is killed mid-flight and the map snaps to final position.

### 15.35 Staggered Entrance Animation Pattern
[date: 2026-04-06]

List items animate in with staggered delays for a cascading entrance effect:
```css
.item {
    opacity: 0;
    transform: translateY(7px);
    animation: item-in 0.3s ease forwards;
}
@keyframes item-in { to { opacity: 1; transform: translateY(0); } }
```
```typescript
items.forEach((item, i) => {
    item.style.animationDelay = `${50 + i * 70}ms`;
});
```
- Base delay: 50ms (first item doesn't animate instantly — slight pause feels intentional)
- Per-item: +70ms (not too fast, not too slow)
- `forwards` fill mode keeps final state

### 15.36 Tile Layer Cross-Fade via requestAnimationFrame
[date: 2026-04-06]

When switching map styles (e.g., Streets → Dark), fade in the new tile layer:
```typescript
let opacity = 0;
const step = () => {
    opacity = Math.min(opacity + 0.05, 1);
    layer.setOpacity(opacity);
    if (opacity < 1) requestAnimationFrame(step);
};
requestAnimationFrame(step);
```
- Linear fade: +0.05 per frame (~320ms total at 60fps)
- No easing — linear works well for tile crossfades
- Alternative: CSS transition on the tile container's opacity

---

*Last updated: 2026-04-06*
*Sources: MultiGaugeVisual, InteractiveMap, ProjectInfo*
