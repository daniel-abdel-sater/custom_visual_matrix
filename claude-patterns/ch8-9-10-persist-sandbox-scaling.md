## 8. persistProperties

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
- **Toolbar state persistence**: When a toolbar control has a format pane default counterpart, persist the toolbar value under a separate `toolbar` object in capabilities (not the same object as the format pane). In `update()`, read `dv?.metadata?.objects?.["toolbar"]` AFTER `settingsFromModel()` and override. Format pane = initial default, toolbar = durable runtime override. Without this, any format pane change resets the toolbar to defaults.
- Triggers `update()` with `VisualUpdateType.Data` — account for this to avoid double renders
- **Auto-action guard**: any automatic behavior must only fire on genuine first load (`prevCount === 0`), not on `persistProperties` round-trips
- `dv.metadata.objects` is NOT reliably updated after `persistProperties` — the round-trip can return stale values. For toolbar-only properties, preserve in-memory state in `update()`
- **DEPRECATED (old §26)**: ~~Toolbar overrides by mutating `this.settings` directly WITHOUT `persistProperties`~~ → Use §39 pattern instead: persist under `toolbar` object + `storedDefault` tracking for author reset
- **Two persistence mechanisms** — choose based on two questions: (1) Does it need `update()` to apply? (2) Should it survive report close? Both yes → `persistProperties`. Either no → module-level variable.
  - `persistProperties` under a `toolbar` object: user config choices (N, connectionMode, distance, unit, showRadius). Saved in .pbix, survives refresh/close, triggers `update()`. Use separate `toolbar` object — persisting under the format pane object overwrites the user's default.
  - Module-level `let _sessionState = {...}`: transient UI state (panel open, active tab, collapse state). Survives page navigation (PBI keeps JS module in memory), resets on refresh. Never use `sessionStorage`/`localStorage` (requires privileges). Multiple visuals of same type share the state — key by instance ID if needed. `destroy()` should NOT clear it.
  - Never use either for data-dependent state (selected site ID, search text) — recompute from data on each page.
  - **CRITICAL**: `_sessionState` CANNOT protect toolbar values from `update()` overwrites. `update()` reads from the formatting model, not from `_sessionState`. Only `persistProperties` under the `toolbar` object survives `update()`. `_sessionState` only protects at constructor time (page navigation). They protect against different threats — both are needed for full coverage.
  - **Visual Control + Format Pane Default with Author Reset (CRITICAL — standard for every visual control)**: When a visual has a control (toggle, slider, button) with a corresponding format pane setting: persist TWO values under `toolbar` — `{property}` (user's override) and `{property}Default` (last known format pane value). On `update()`: if `storedDefault !== formatPaneValue` → author changed it → clear user override, adopt new value. If `storedDefault === formatPaneValue && userOverride exists` → user wins. First install: persist format pane value as reference. This gives: user override persists across pages/sessions, author reset via format pane clears it. Also applies to controls WITHOUT a format pane setting — just persist the selection under `toolbar`, user's choice survives everything.

---

## 9. Sandbox Constraints

- No `innerHTML` in linted builds — use `document.createElement` / `createElementNS` for SVG
- No external image URLs — use inline SVG or data URIs
- Service enforces `privileges` whitelist — add every external domain to `capabilities.json`
- Add `overflow="visible"` on SVG elements when effects extend beyond the bounding box

---

## 10. Container-Aware Auto-Scaling

Compute a single scale factor from container dimensions in JS, set as CSS variable:

```typescript
const dim = Math.max(container.clientWidth, container.clientHeight);
const scale = Math.max(1, Math.min(2.5, dim / 1200));
container.style.setProperty("--scale", String(scale));
container.style.setProperty("--title-fs", (settings.titleFontSize * scale) + "px");
```

**Three scaling approaches** (complementary, not overlapping):

| Approach | Purpose | Example |
|---|---|---|
| Container-based CSS variable (`--scale`) | DEFAULT. Scales all UI chrome proportionally | Font sizes, padding, gaps, icon sizes |
| Element-ratio (`elementSize / referenceSize`) | Elements inside dynamically-sized parent | SVG text sizing with arc diameter |
| Flex layout (`flex: 1 1 0`) | Space-filling elements that grow/scroll | Tables, content areas below fixed headers |

**Mandatory: Dual Scale Mode** — every visual implements both:
- **Auto**: `max(width, height) / 1200`, clamped 0.7–2.5 (min 0.7 allows shrinking on small containers)
- **Fixed**: user-set value, clamped 0.5–4.0 (format pane toggle)

**Rules**:
- Each element gets ONE scaling approach — never stack two on the same element
- Clamp with min/max to prevent extreme values
- Set font size CSS variables as `setting * scale` so format pane overrides work additively
- Use flex column layout (toolbar `flex-shrink: 0`, content `flex: 1 1 0; min-height: 0`)

**Mandatory: Compact Toolbar Mode** — every visual with a toolbar must implement responsive degradation:

When scale drops below a threshold (e.g., `scale < 0.85`), toggle a CSS class (e.g., `.compact-toolbar`) on the root container. This class drives the following changes via CSS only (no JS layout logic):

| Element | Normal | Compact |
|---|---|---|
| View toggle buttons | Icon + text label | Icon only |
| Search mode buttons | Text label | Icon only (with `title` tooltip) |
| Expand/Collapse All | Icon + text | Icon only |
| Filter labels | Icon + text (e.g., "Status:") | Icon only |
| Container padding | 16px | 8px |
| Toolbar gaps/margins | Standard | Reduced |
| Info/help buttons | Visible | Hidden |

**Implementation pattern**:
```typescript
// In applySettings(), after computing scale:
this.container.classList.toggle("compact-toolbar", scale < 0.85);
```
```less
// In visual.less, scoped under root:
&.compact-toolbar {
    padding: 8px;
    .dashboard-sticky-header { margin: -8px -8px 0; padding: 8px 8px 6px; }
    .view-btn span { display: none; }
    .mode-btn span { display: none; }
    .mode-btn .mode-icon { display: block; }
    .filter-label span { display: none; }
    .expand-all-btn { svg + * { display: none; } }
    // ... reduce gaps, margins, padding proportionally
}
```

**Key principles**:
- All buttons must have both an icon AND text — text is the default, icon is the compact fallback
- Always add `title` attribute on buttons so tooltips explain the icon at small sizes
- Use CSS to toggle between text/icon — no JS DOM manipulation needed
- Collapsible filter bar: add a toggle button that shows/hides the filter row entirely
- The threshold (`0.85`) should be tuned per visual, not hardcoded globally
- Never hide functional controls — only demote labels to icons

### 10.1 "0 = dynamic" Convention for Size Inputs
[date: 2026-04-22]

When a format-pane number input drives an element size that should also support "auto-fit container", use `0` as the sentinel for dynamic. Reserve positive values for explicit pixel overrides. Keeps one input doing double duty without adding a second toggle:

```typescript
const widthPx = s.grid.cellWidth.value;                           // 0 or >0
const effective = widthPx > 0 ? `${widthPx * scale}px` : "auto";  // scale with zoom
root.style.setProperty("--hm-cell-w", effective);
```
```less
.hm-cell { width: var(--hm-cell-w, auto); }
```

Works for width, height, font-size, radius, gap — any size property where "auto" is a meaningful default. Scale the pixel override by the same factor as other scaled values so user overrides track zoom.

### 10.2 Scope Zoom to Content Only — Not Toolbar
[date: 2026-04-22]

When a zoom control should scale ONLY the content area (chart, grid) and leave the toolbar at 100%, expose the zoom variable on the content container — never on the root. Placing it on the root scales toolbar text/controls too, which is almost never what the user wants.

```less
.hm-root {
    display: flex; flex-direction: column;
    > .toolbar { flex-shrink: 0; /* unaffected by content zoom */ }
    > .content-area {
        flex: 1; overflow: auto;
        transform: scale(var(--zoom-content, 1));
        transform-origin: top left;
    }
}
```

Toolbar's own responsive scaling (auto vs fixed, compact-mode at `< 0.85`) is a SEPARATE system driven by container size, independent of the user-controlled content zoom. Don't conflate them.

### 10.3 Zoom Slider Max Must Exceed 1 for High-DPI Displays
[date: 2026-04-22]

Default auto-scale clamp (e.g., 0.7 – 2.5) is not enough for a user on a 4K/retina display who wants to magnify to read small cells. Fixed-zoom mode should clamp to `[0.5, 4.0]` or higher, AND expose `minScale` / `maxScale` as format-pane inputs so downstream users can tune per-report. Never hardcode the upper bound — a sane max for one density is restrictive for another.

Rule of thumb: "can the user zoom enough that a 2px element is visible on their display?" If the max doesn't allow it, raise the max.
