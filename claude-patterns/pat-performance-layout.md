## P2. CSS Variable Settings Pipeline (Zero-Flicker Updates)
**Category**: Performance / Rendering

**Context**: A host calls your `update()` for both data changes and settings changes, but you can't distinguish them via the update type flag.

**Core Principle**: Drive ALL settings through CSS custom properties. Separate `update()` into a "settings path" (just set CSS variables — zero DOM work) and a "data path" (full rebuild). Use a data hash to decide which path to take.

**Trigger Signals**:
- "Every format pane change causes a full re-render"
- "Scroll position resets when I change a color"
- "Animations replay when I toggle a setting"

**Implementation Strategy**:
1. `applySettings()` — sets CSS variables on root element. Called on EVERY update
2. `didDataChange()` — lightweight hash of actual data values
3. If hash matches → skip rebuild, only patch inline styles in-place
4. If hash differs → full `renderAll()` which also calls `applySettings()`

**Trade-offs**:
- Pro: Settings changes are instant, no DOM destruction, no lost state
- Pro: One `setProperty` call propagates to all elements using that variable
- Con: Every settings-driven property must be a CSS variable (no hardcoded px)
- Con: Hash must include ALL settings and highlight state — missing one = silent bug

**Anti-Patterns**:
- Using `VisualUpdateType` bitmask to distinguish data vs settings (unreliable in PBI)
- Hashing only row count + boundaries (fragile under cross-filtering)
- Forgetting to include structural booleans in the hash

---

## P3. Transform-Based View Switching (Bypass Scroll Compositor)
**Category**: Rendering / Animation

**Context**: Animating between two "views" within a container (e.g., gauge view → table view) in an embedded WebView where native scroll is uncontrollable.

**Core Principle**: The browser's scroll compositor thread processes scroll independently of JS. `scrollTop` manipulation fights it. Eliminate the scroll context entirely (`overflow: hidden`) and move content with `transform: translateY()` — a pure paint operation with no scroll system involvement.

**Trigger Signals**:
- "Scroll animation stutters going one direction but not the other"
- "preventDefault on wheel doesn't prevent the first scroll frame"
- "Native scroll-snap CSS doesn't work in WebView2"

**Implementation Strategy**:
1. Container: `overflow: hidden; padding: 0` — zero scroll context
2. Inner wrapper: `display: flex; flex-direction: column; padding: Npx`
3. Animate `transform: translateY()` on inner via rAF with ease-out cubic
4. Wheel events on container — `preventDefault` works immediately since there's no scroll context

**Critical Rules**:
- Never use `display: none` to hide slid-out content — collapses layout
- Never use `will-change: transform` in WebView2 — breaks `overflow: hidden` clipping
- Move padding from container to inner — so `overflow: hidden` clips at the border
- Use `getBoundingClientRect()` for slide distance, not `offsetTop`

**Trade-offs**:
- Pro: Zero-lag animation, works identically in both directions
- Pro: `preventDefault` has full effect from frame zero
- Con: Must manually manage "which view is active" state
- Con: Content outside the viewport still exists in DOM (not unmounted)

**Anti-Patterns**:
- Animating `scrollTop` via rAF (fights compositor going downward)
- `scrollTo({ behavior: "smooth" })` (uncontrollable speed, no intermediate events)
- CSS `scroll-snap-type` in WebView2 (unsupported)

---

## P4. Data Hash Gate (Fast Path vs Full Rebuild)
**Category**: Performance

**Context**: An external system calls your update function for many reasons (data change, settings change, resize, selection change), and you need to avoid expensive rebuilds when nothing meaningful changed.

**Core Principle**: Compute a deterministic fingerprint of all inputs that affect the DOM. If the fingerprint matches the previous call, skip the rebuild entirely. The hash must include EVERYTHING that could change the output.

**Trigger Signals**:
- "Every update triggers a full rebuild even when only a setting changed"
- "Resize causes data re-parse"
- "Selection reconciliation runs on fast path but state is stale"

**Implementation Strategy**:
```typescript
private didDataChange(dv: DataView): boolean {
    const cats = dv.categorical?.categories?.[0]?.values ?? [];
    const hlHash = /* highlight indices */;
    const settingsHash = JSON.stringify({ /* ALL format pane values */ });
    const hash = `${cats.join("|")}_${hlHash}_${settingsHash}`;
    if (hash !== this._lastHash) { this._lastHash = hash; return true; }
    return false;
}
```

**Critical Rules**:
1. Every setting must be in the hash — missing one = silent no-op when changed
2. Include highlight/selection state — visual appearance changes without data change
3. Reconcile selection state in BOTH paths (fast and full)
4. Only cancel animations/timers in the full rebuild path

**Anti-Patterns**:
- Relying on update type flags (frameworks reuse flags for multiple purposes)
- Hashing only array length (cross-filtering changes content, not count)
- Forgetting to add new settings to the hash when creating them

---

## P5. Flex Layout Over JS Measurement
**Category**: Layout

**Context**: An element needs to fill available space within a container, and the instinct is to measure the container then set explicit dimensions.

**Core Principle**: CSS flex layout handles space distribution declaratively. JS measurement of DOM dimensions is fragile — it depends on layout timing, border/padding accounting, and parent constraint propagation. Let the layout engine do the math.

**Trigger Signals**:
- "I'm using `requestAnimationFrame` to measure height and set `maxHeight`"
- "The measurement returns 0 on first render"
- "`clientHeight === scrollHeight` even though content overflows"

**Implementation Strategy**:
1. Parent: `display: flex; flex-direction: column; align-items: stretch`
2. Fixed children (toolbar, header): `flex-shrink: 0`
3. Scrollable child: `flex: 1 1 0; min-height: 0; overflow-y: auto`

**Critical Rule**: When a flex container has `overflow: auto/scroll`, every non-collapsible child needs `flex-shrink: 0`. Only the fill element remains shrinkable.

**Trade-offs**:
- Pro: No JS measurement, no timing issues, no reflow dependency
- Pro: Automatically adapts to container resize
- Con: Requires understanding flex constraints (min-height: 0 is non-obvious)

**Anti-Patterns**:
- `element.style.maxHeight = container.clientHeight - offset + "px"` (fragile, timing-dependent)
- Parent using `align-items: flex-start` (children don't stretch to fill)
- Missing `min-height: 0` on flex child (prevents overflow from activating)

---

## P11. Overlay Panel (Don't Resize Third-Party Containers)
**Category**: Layout

**Context**: Showing a side panel alongside a third-party component (map, chart, complex layout).

**Core Principle**: CSS `right`/`width` changes on third-party containers during transitions cause rendering failures — libraries can't recalculate during CSS animations. Make the main container always full-width and slide panels as overlays:

```css
.main-content { position: absolute; left: 0; right: 0; top: 0; bottom: 0; }
.side-panel {
    position: absolute; right: 0; z-index: 900;
    transform: translateX(100%);
    transition: transform 0.45s cubic-bezier(0.4, 0, 0.2, 1);
}
.side-panel.open { transform: translateX(0); }
```

---

## P12. CSS `contain: layout paint` (Not `strict`)
**Category**: Performance

**Context**: Isolating repaint on scroll containers.

**Core Principle**: `contain: strict` includes `contain: size` which forces explicit dimensions. Elements using flex/auto height collapse to 0. Use `contain: layout paint` instead — isolates repaint without requiring explicit height.

---

## P13. High-Frequency Event Throttling
**Category**: Performance

**Context**: `mousemove`, `scroll`, `resize` handlers that call expensive APIs.

**Core Principle**: Even cheap-per-call APIs become expensive at 60fps. Use a timer-based throttle:
```typescript
let timer = 0;
el.addEventListener("mousemove", (e) => {
    if (timer) return;
    timer = window.setTimeout(() => { timer = 0; }, 50);
    expensiveCall(e);
});
```

---

## P14. scrollIntoView Bubbles — Use scrollTo on Container
**Category**: Layout

**Context**: Scrolling to a specific element within a nested container.

**Core Principle**: `element.scrollIntoView({ behavior: "smooth" })` scrolls the entire page, not just the intended container. Use `container.scrollTo({ top: element.offsetTop, behavior: "smooth" })` instead — scoped to the specific scroll container.

---

## P15. Wheel Event Detects Intent at scrollTop=0
**Category**: Event Handling

**Context**: Detecting upward scroll intent when the container is already at the top (`scrollTop = 0`).

**Core Principle**: The `scroll` event only fires when `scrollTop` actually changes. At 0, scrolling up changes nothing, so no event fires. Use `wheel` event instead — `deltaY < 0` detects upward intent regardless of scroll position.

---

## P33. Always-Run Mutations Must Precede the Hash Gate
**Category**: Performance / Rendering

**Context**: A PBI visual uses a data hash gate (`if (hash === cached) { applySettings(); return; }`) to skip full DOM rebuilds when only settings change. Some mutations — CSS class toggles, attribute sets — must run on EVERY `update()` call regardless of which path is taken.

**Core Principle**: Any mutation that must fire unconditionally belongs BEFORE the `if (hash === cached)` check, not inside it.

**Symptom**: A setting change that affects the hash (so full rebuild is taken) appears to have no effect, while the same change on a no-data-change cycle (fast path) works fine. Or vice versa.

**Root cause**: The mutation was placed inside the fast-path branch. When the hash changes (full rebuild), the fast path is not entered and the mutation is skipped.

**Implementation**:

```typescript
// ✅ CORRECT — always runs, both paths see it
const _theme = this.formattingSettings.general.themeMode.value?.value ?? "dark";
this.container.classList.toggle("mg-dark",        _theme === "dark");
this.container.classList.toggle("mg-light",       _theme === "light");
this.container.classList.toggle("mg-transparent", _theme === "transparent");

if (dataHash === this._dataHash && this.container.firstChild) {
    // fast path — class already updated above
    this.applySettings(...);
    return;
}
// full rebuild path — class already updated above
```

```typescript
// ❌ WRONG — class toggle inside fast path, invisible to full rebuild
if (dataHash === this._dataHash && this.container.firstChild) {
    this.applySettings(...);
    this.container.classList.toggle("mg-dark", ...);   // skipped on hash change
    return;
}
```

**What to put before the hash gate**: CSS class toggles, `setAttribute` calls, and other O(1) mutations that represent "always-current" state. Do NOT move expensive operations (DOM rebuild, SVG render, layout measurement) before the gate — that defeats its purpose.

**Source**: Chart Multiplier theme mode debugging, 2026-05-14. Theme class toggle was inside the fast-path branch. `themeMode` is part of the hash, so switching themes always triggered the full rebuild path — and the class toggle was always skipped.

---

## P34. Flex Item Sizing: Use flex-basis, Not height Property
[retry-lesson] [date: 2026-05-16] [scope: PBI]
**Category**: Layout

**Context**: A flex child element (e.g. a chart wrapper with CSS `flex: 1`) needs to be locked to a user-specified pixel height via JS when a format-pane setting is active.

**Problem**: Setting `element.style.height = "Xpx"` on a flex item appears to work visually but actually has no effect on the layout. `flex-grow: 1` (from `flex: 1`) silently overrides the `height` property — the item expands to fill available space regardless. The SVG viewBox is computed at the correct `X`px but the element renders at, say, 500px — content is stretched 500/300 = 1.67× vertically, appearing "zoomed."

**Root cause**: The flex algorithm uses `flex-basis` for sizing, not `height`. When `flex-grow > 0` is set, the browser ignores `height` and distributes remaining space via flex rules.

**Solution**:
```typescript
// Fixed height mode — use flex-basis, not height
chartWrap.style.flex   = "0 0 " + chartH + "px";
chartWrap.style.height = "";   // clear — flex-basis controls it

// Fill mode — let CSS flex: 1 take over
chartWrap.style.flex   = "";
chartWrap.style.height = "";
```

Setting `flex: "0 0 Xpx"` sets flex-grow=0, flex-shrink=0, flex-basis=Xpx — the browser respects it as a hard size even inside a flex container.

**Key rule**: To control the size of a flex item via JS, always set `element.style.flex = "0 0 Xpx"`. Clearing `style.flex = ""` lets the CSS `flex: 1` rule take over. Never use `style.height` on a flex item that has any `flex-grow`.

**Source**: Rich KPI Card line chart height debugging, 2026-05-16.

---

## P35. SVG preserveAspectRatio: Use "none" for Fill-Container Charts; Invalidate Stale Saved SVG
[retry-lesson] [date: 2026-05-16] [scope: PBI]
**Category**: Layout / Rendering

**Context**: A chart SVG should always fill its container's full width and height. The visual uses a save/restore pattern — `_savedChartSvg` is re-appended on settings-only changes (Branch 1) to avoid re-animating when data didn't change.

**Problem 1 (centering)**: After a settings-only change that resizes the chart container, the restored SVG appeared narrow and centered with equal empty space on both sides.

**Root cause**: The saved SVG had `viewBox="0 0 W H_old"` (rendered when chart was taller). After the settings change, the container shrank to `H_new < H_old`. With `preserveAspectRatio="xMidYMax meet"`:
- scale = min(W_elem/W_vb, H_elem/H_vb) = min(1, H_new/H_old) < 1
- Content shrank horizontally to W × (H_new/H_old), then `xMid` centered it
- Result: chart occupied ~40–60% of width, centered with equal empty margins

**Problem 2**: Changing to `xMinYMax meet` (left-align) still used `meet` — same aspect-ratio lock, same shrink, just left-aligned instead of centered.

**Solution — two parts**:

**Part 1 — always use `preserveAspectRatio="none"`**:
```typescript
svg.setAttribute("preserveAspectRatio", "none");
```
With `none`, SVG content always maps to the full element dimensions. At render time, `W_vb = chartWrap.clientWidth` and `H_vb = chartH` (both measured from the container), so the mapping is exactly 1:1 — no distortion. After any container resize without re-render, content stretches to fill rather than shrinking/centering.

**Part 2 — invalidate saved SVG when height changes**:
```typescript
// In saveChartSvg — stamp the rendered height
(svg as any).dataset.renderedH = String(wrap?.clientHeight || 0);

// In restoreOrRenderChart — before branch decisions:
if (this._savedChartSvg) {
    const savedH = parseFloat((this._savedChartSvg as any).dataset?.renderedH || "0");
    if (savedH > 0) {
        const _expectedH = /* compute from current layout */;
        if (Math.abs(savedH - _expectedH) > 5) {
            this._savedChartSvg = null;  // height changed → render fresh
        }
    }
}
```

**Key rules**:
- Always use `preserveAspectRatio="none"` on SVGs that should fill their container. `"meet"` is ONLY safe when viewBox dimensions always match the element dimensions — impossible to guarantee across save/restore cycles.
- When restoring a saved SVG into a potentially different-height container, compare stored vs expected height and discard the saved SVG if the difference exceeds 5px.
- Apply both parts together — `"none"` prevents centering artifacts; the invalidation gate ensures stale aspect-ratio combinations don't surface at all.

**Source**: Rich KPI Card line chart width/height debugging, 2026-05-16.

---

## P36. Zoom-Only Scaling — User Controls Size, Container Controls Viewport
[date: 2026-05-16] [scope: PBI]
**Category**: Layout / Scaling

**Context**: A card-style visual where the designer wants consistent, user-controlled element sizes across tiles of different sizes. The classic §10 "Auto" formula computes scale from the container, so the same visual looks different in a small vs large tile. This pattern decouples scale from the container entirely.

**Core Principle**: `--s` is computed ONLY from a single `zoom %` format-pane input. Container size is irrelevant to element sizing. Resizing the Power BI tile shows more or less of the card but never changes font sizes, paddings, or gaps.

```typescript
// In update(), before rendering:
const zoom = clamp(s.behavior.zoom.value || 100, 25, 400) / 100;
this.scale = clamp(zoom, 0.3, 5.0);
// --s is set from this.scale only — no viewport formula
this.container.style.setProperty("--s", String(this.scale));
```

**Optional: text-scaling blend**

A second `textScaling %` input (0–100) lets the user decouple text from chrome:
- `textScaling = 0` → text stays at the user's px size regardless of zoom (only padding/gaps change)
- `textScaling = 100` → text fully tracks the zoom factor (current behavior)
- Blend: `textScale = 1 + (scale - 1) * (textScalingPct / 100)`

```typescript
const textScalingPct = clamp(Number(s.behavior.textScaling.value ?? 100), 0, 100) / 100;
const textScale = 1 + (this.scale - 1) * textScalingPct;
this.container.style.setProperty("--text-s", String(textScale));
```

LESS uses `--text-s` for font sizes, `--s` for chrome (padding, gaps, radii, icons).

**Viewport tracking — for chart re-renders only**

Container resize still needs to be detected so chart SVG can recompute its pixel dimensions. Track viewport separately from scaling:

```typescript
const w = options.viewport.width;
const h = options.viewport.height;
const viewportChanged = w !== this._lastViewportW || h !== this._lastViewportH;
if (viewportChanged) {
    this._lastViewportW = w;
    this._lastViewportH = h;
    // force chart re-render so it measures the new chartWrap.clientWidth
    this._savedChartSvg = null;
}
```

This is NOT the same as using the viewport to compute `--s`. The viewport drives "invalidate the saved SVG" only — `--s` stays locked to zoom.

**When to use this vs §10 Auto**

| Pattern | Use when… |
|---|---|
| **§10 Auto (container-driven)** | Visual should look proportionally identical at all tile sizes. Works well for visuals that have no "natural size" — charts, tables, maps. |
| **§P36 Zoom-Only (user-driven)** | Visual has a designed natural size. Small tiles show less content (card clips), large tiles show more whitespace. User explicitly controls magnification. Works well for card / KPI tile visuals. |

**Key rule**: Never mix the two — don't have `--s` partly depend on the viewport and partly on a zoom input. Pick one authority for scale and stick to it. If you need auto-fit AND a zoom override, implement them as two modes with a dropdown (Auto vs Fixed — the §10 pattern). Zoom-Only is the Fixed mode taken to its logical extreme: there's no Auto mode at all.

**Format pane setup**:
```json
"zoom":        { "displayName": "Zoom %",       "type": { "numeric": true } },
"textScaling": { "displayName": "Text Scale %",  "type": { "numeric": true } }
```
Both in a `scaling` group inside the `behavior` card (or a dedicated `scaling` card). `zoom` default = 100. `textScaling` default = 100.

**Source**: Rich KPI Card scaling implementation, 2026-04-13 → 2026-05-16.
