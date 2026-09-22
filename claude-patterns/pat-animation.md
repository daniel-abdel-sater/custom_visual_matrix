## Animation Reference

### Decision Table

| Scenario | Technique | Why |
|---|---|---|
| Scroll snap between sections | `transform: translateY()` via rAF | Bypasses scroll compositor |
| Smooth auto-scroll to target | `setInterval(16ms)` with pixel steps | Fires scroll events for sync |
| Horizontal wheel inertia | rAF with `diff * factor` | Accumulates target, glides to rest |
| CSS transitions (hover, select) | CSS `transition` property | GPU composited, zero JS |
| Element fade-in/out | `opacity` + `transition: 250ms ease` | Cheapest, no layout thrash |
| Scroll position restore | Direct `scrollLeft = value` | Instant, no animation needed |

### Easing Functions

```typescript
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);       // snap animations
const easeInOut = (t: number) => t < 0.5 ? 2*t*t : -1+(4-2*t)*t; // general
// Inertia: position += (target - position) * factor
// 0.08 = heavy glide, 0.12 = medium, 0.2 = light, 0.5 = snappy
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

### Duration Guide

| Duration | Use Case |
|----------|----------|
| 0.12s | Tiny elements, color/bg changes |
| 0.15s | Medium controls, multi-property |
| 0.25s | Card-level state changes, hover shadows |
| 0.30s | Structural transforms (chevron rotation) |
| 0.35s | Content reveal/hide |
| 0.50s | Container-level scroll snap |

### Easing CSS

- Material Standard `cubic-bezier(0.4,0,0.2,1)` — expand/collapse, transforms
- Ease-out `cubic-bezier(0,0,0.2,1)` — elements entering view
- Ease-in `cubic-bezier(0.4,0,1,1)` — elements leaving view

### Critical Animation Rules

1. Never use `scrollTo({ behavior: "smooth" })` in WebView2 for controlled animations — uncontrollable speed, no intermediate events
2. Never use `will-change: transform` in WebView2 — breaks `overflow: hidden` clipping
3. Never animate `scrollTop` on `overflow-y: auto` downward — compositor fights JS
4. Always cancel RAF/setInterval on DOM rebuild
5. Use `{ passive: false }` on wheel handlers that call `preventDefault`
6. CSS transitions for simple state changes — don't over-engineer with JS

---

## P16. Double requestAnimationFrame for Transition on New Elements
**Category**: Rendering / Animation

**Context**: Creating a DOM element and immediately toggling a CSS class to trigger a transition (e.g., slide-in panel, fade-in card).

**Core Principle**: A single `requestAnimationFrame` runs before the browser has *painted* the element in its initial state. The browser batches "add element" + "add class" into the same paint, so it never sees the starting position and skips the transition entirely.

**Implementation**:
```typescript
container.appendChild(element);
requestAnimationFrame(() => {
    requestAnimationFrame(() => {
        element.classList.add("animate-in");
    });
});
```

**When it doesn't apply**: If the element is persistent (created once, kept in DOM, toggled via class), single rAF is sufficient — the browser already knows the element's painted initial state. Prefer persistent elements when the panel is reused frequently.

**Anti-Patterns**:
- Single rAF on dynamically created elements (snaps to final position)
- `setTimeout(0)` (unreliable timing, not frame-aligned)

---

## P17. DOM Removal Timeout Must Match CSS Transition Duration
**Category**: Animation

**Context**: Removing an element from the DOM after triggering a CSS exit transition (e.g., slide-out, fade-out).

**Core Principle**: If `setTimeout(() => el.remove(), N)` uses a value shorter than the CSS `transition` duration, the element is yanked from the DOM mid-animation, causing a snap/disappear instead of a smooth exit.

**Implementation**:
```typescript
// CSS: transition: transform 0.75s ...
element.classList.remove("visible");
setTimeout(() => element.remove(), 800); // ≥ transition duration + small buffer
```

**Rule**: Always grep for the `setTimeout` when changing CSS transition durations, and vice versa. They must stay in sync.

**Alternative**: Don't remove the element — keep it in the DOM and toggle a CSS class. The exit transition plays naturally, no timeout needed. Avoids the sync problem entirely.

---

## P18. CSS Animation Shorthand Must Include animation-name
**Category**: Rendering / Animation

**Context**: Defining CSS animations using `@keyframes` and separate class selectors.

**Core Principle**: Splitting animation properties across grouped selectors (`animation-timing-function`, `animation-iteration-count`) while omitting `animation-name` produces zero errors and zero visual effect. The animation silently does nothing.

**Trigger Signals**:
- "I defined keyframes and added the class but nothing animates"
- "No CSS errors, no JS errors, but the element doesn't move"

**Implementation**: Always use the `animation` shorthand — it forces inclusion of `animation-name`:
```css
.my-anim { animation: my-keyframes 1.5s ease-in-out infinite; }
```

**Anti-Patterns**:
- Grouping classes with shared timing/iteration but no `animation-name` per class
- Relying on `animation-name` being "inherited" from the keyframes proximity (it isn't)

---

## P20. Z-Index Tie Broken by DOM Paint Order
**Category**: Rendering / Layout

**Context**: Two sibling elements with equal `z-index` values, where a hover state on one must NOT cover the other (e.g., sticky column + hoverable chart bars in the same scroll container).

**Core Principle**: When two elements share the same `z-index` in the same stacking context, the later one in DOM order paints on top. A "hovered bar rises to z-index: 10" over a "sticky column at z-index: 10" will visually cover the column, because the chart container is rendered after the column container.

**Trigger Signals**:
- "On hover the element goes in front of another thing that should stay on top"
- "They have the same z-index but paint order is wrong"
- "I increased z-index to N to beat the hover, but now it covers the sticky header"

**Implementation Strategy**:
1. Grep ALL `z-index` values in the feature's stacking context
2. Map the desired stacking: what must always be above what?
3. Pick values that satisfy ALL pairwise constraints
4. Leave room between tiers (e.g., 5 / 10 / 15 / 20) so future elements can slot in

**Anti-Patterns**:
- Bumping to an arbitrary large value (e.g., 999) without checking what else uses it
- Assuming `position: relative` creates a stacking context — it doesn't unless combined with `z-index: <non-auto>`, or `opacity < 1`, `transform`, `filter`, etc.
- Fixing one z-index bug and causing another at a different overlap point (sticky header vs sticky column intersections are classic)

**Stacking context quick reference**:
- Creates new context: `position` + `z-index: <number>`, `opacity < 1`, `transform`, `filter`, `will-change: transform`, `isolation: isolate`
- Does NOT create context: `position: relative` alone, `overflow: hidden` alone

---

## P19. Inner Wrapper for Animations on Positioned Elements
**Category**: Rendering / Layout

**Context**: Applying CSS `transform`-based animations (bounce, spin, shake) to elements whose position is managed by a library via `transform: translate3d()`.

**Core Principle**: CSS `transform` is a single computed value — an animation that sets `transform: rotate(360deg)` completely replaces `transform: translate3d(x,y,0)`, breaking positioning. The element snaps to `(0,0)` during animation.

**Trigger Signals**:
- "Animated elements jump to the top-left corner"
- "Animation works but the element loses its position"
- "Library uses transform for positioning and my animation fights it"

**Implementation**: Add an inner wrapper element; apply animations to the wrapper, not the positioned element:
```html
<div style="transform: translate3d(...)">   <!-- library-controlled, untouched -->
  <div class="anim-target">                 <!-- animation applied here -->
    [content]
  </div>
</div>
```

**Applies to**: Leaflet markers, D3 positioned elements, drag-and-drop libraries, any system using CSS `transform` for layout.

**Anti-Patterns**:
- Applying transform animations directly to positioned containers
- Using `will-change: transform` thinking it isolates the animation (it doesn't — same property, same conflict)

---

## P21. Startup Animation Suppression — setTimeout(0) Pattern
**Category**: Rendering / Animation

**Context**: Elements that should render in their final state on initial load (e.g., already-expanded panels) briefly animate when CSS transitions are active.

**Core Principle**: `element.style.transition = "none"` → set final styles → `element.offsetHeight` (force reflow) → `element.style.transition = ""` does NOT work. The browser batches all style changes in the same synchronous context into one paint frame, seeing only the final state with transitions re-enabled.

**Implementation**:
```typescript
element.style.transition = "none";
// set all final-state styles
element.style.maxHeight = "none";
element.style.opacity = "1";
setTimeout(() => { element.style.transition = ""; }, 0);
```

**Why**: `setTimeout(0)` defers transition re-enable to the next event loop tick, giving the browser one paint frame with `transition: none`. The `offsetHeight` force-reflow trick is insufficient because the browser's style resolution still batches within the same task.

**Anti-Patterns**:
- `offsetHeight` force reflow between `transition: none` and `transition: ""` (same paint frame)
- `requestAnimationFrame` alone (may still batch in same compositing frame)

---

## P27. Per-Series Clip-Path for Legend Toggle Animation
**Category**: Rendering / Animation

**Context**: Multi-series chart (line/area/bar) with a legend that toggles series visibility. Naive re-render on legend click erases ALL lines and redraws the remaining ones.

**Core Principle**: A single global clip-path on the chart can only animate the whole chart at once. To animate ONE series independently, each series must own its own `<clipPath>` + wrapping `<g data-series="name">`. Legend click sets a pending-toggle flag; the render entry short-circuits the normal erase/redraw branch and animates only the target clip rect.

**Trigger Signals**:
- "All lines erase together when I hide one"
- "Only one line should animate, others should stay put"
- "Legend toggle feels heavy / redraws everything"

**Implementation Strategy**:
1. Each series renders inside `<g class="series" data-series="X" clip-path="url(#clip-X)">`; each clip in defs has a `<rect data-series-clip="X" width={plotW} .../>`.
2. Instance state: `_pendingLegendToggle: { name, action: "hide"|"show" } | null`.
3. Legend click: update hidden set, set pending flag, call full re-render.
4. Render entry: if pending is set, skip the normal full-erase branch.
   - **Hide**: re-attach saved SVG, animate target clip rect width → 0, remove group on done.
   - **Show**: render fresh with `skipAnimation=true`, set new series' clip width=0, animate to plotW.
5. Do NOT include the hidden-set in the data hash — keeps the normal branch stable across toggles.

**Anti-Patterns**:
- Single global clip-path for draw animation (forces all-or-nothing)
- Including `hiddenMeasures` in data hash (legend toggles look like data changes)
- Re-rendering chart container on legend click without per-series animation hooks
- Endpoint glow / decorators outside the first series' group (orphaned when that series hidden)
