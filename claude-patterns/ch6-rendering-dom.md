## 6. Rendering & DOM

### 6.1 SVG Without innerHTML

PBI's linter forbids `innerHTML`. All SVG elements must be built via `document.createElementNS()` and `setAttribute()`:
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

```typescript
const canvas = document.createElement("canvas");
const ctx = canvas.getContext("2d");
ctx.font = `${fontSize}px "Segoe UI", sans-serif`;
const width = ctx.measureText(text).width;
```

### 6.4 HTML Escape

Always escape user data before inserting into innerHTML:
```typescript
private escapeHtml(str: string): string {
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
}
```

### 6.5 DOM Presence Heartbeat (Drillthrough Return Recovery)

PBI does NOT fire `update()` when returning from a drillthrough page. Use a `setInterval` heartbeat to detect missing DOM and re-render:
```typescript
setInterval(() => {
    if (this.data.length === 0) return;
    if (!this.elementsInDom()) this.render();
}, 500);

private elementsInDom(): boolean {
    const el = this.container.querySelector(".my-root-element");
    return el != null && document.contains(el);
}
```

### 6.6 Scroll Sync Between Paired Containers

**One-way sync** (header + body): Set `overflow: hidden` on the dependent container and sync `scrollLeft` programmatically:
```typescript
body.addEventListener("scroll", () => {
    axisContainer.scrollLeft = body.scrollLeft;
});
```

**Multi-card bidirectional sync** (any card can be the source):

When multiple scrollable containers should stay aligned (gauge cards, dashboard tiles, timeline lanes):

```typescript
let syncing = false;
for (const card of allCards) {
    card.addEventListener("scroll", () => {
        if (syncing) return;       // prevent feedback loop
        syncing = true;
        const top = card.scrollTop;
        for (const other of allCards) {
            if (other !== card) other.scrollTop = top;
        }
        syncing = false;
    });
}
```

**Critical rules**:
- `syncing` flag is mandatory — without it, setting `other.scrollTop` fires that card's `scroll` event → sets all cards → infinite loop
- Cards with different content heights still work — shorter cards hit their scroll limit, no error
- Enable/disable via format pane toggle + toolbar toggle (§39 durable state pattern)
- On DOM rebuild, scroll listeners are recreated — save/restore `scrollLeft`/`scrollTop` from instance variable

**Snap sync via custom DOM events**: When cards use `translateY` snap (§15.14), `scrollTop` sync doesn't apply. Instead dispatch custom events:
```typescript
// Card A snaps down → notify siblings
container.querySelectorAll(".card").forEach(c => {
    if (c !== card) c.dispatchEvent(new Event("snap-hide"));
});
// Each card listens:
card.addEventListener("snap-hide", () => {
    // run own snap animation independently
});
```
Only dispatch when sync is enabled. Each card manages its own snap state (`gaugeHidden`, `isSnapping`) but reacts to sibling events.

### 6.7 Auto-Scroll to Filtered/Highlighted Element

When an external filter highlights or adds an element, auto-scroll the container to center it in view.

**Dual diff pattern** (handles PBI filter→highlight mode switch at ~3 values):
```typescript
// Instance fields
private _prevCategorySet = new Set<string>();
private _prevHighlightedSet = new Set<string>();

// In update(), after parsing data + highlights:
const currentCats = new Set(data.map(d => d.category));
const currentHL = new Set(highlightedCategories);

// Category diff (filter mode: 1-2 slicer values, only matching rows sent)
const addedCat = [...currentCats].filter(c => !this._prevCategorySet.has(c));

// Highlight diff (highlight mode: 3+ values, all rows + overlay)
const addedHL = [...currentHL].filter(c => !this._prevHighlightedSet.has(c));

// Scroll target: highlight diff takes priority
const scrollTarget = addedHL.length === 1 ? addedHL[0]
    : addedCat.length === 1 ? addedCat[0] : null;

if (scrollTarget) scrollToElement(scrollTarget);

this._prevCategorySet = new Set(currentCats);
this._prevHighlightedSet = new Set(currentHL);
```

**Why dual diff**: PBI switches from filter mode (fewer rows) to highlight mode (all rows + highlight overlay) at ~3 slicer values. Category diff stops working in highlight mode (all categories present). Highlight diff stops working in filter mode (no highlights array). Both are needed.

**Scroll position preservation**: Save `scrollLeft` before DOM rebuild, restore before animation starts. Animation goes FROM restored position TO target — not from 0.

**Format pane settings**: Toggle (on/off) + speed (pixels per frame, 1-20). Use `setInterval(16ms)` with small pixel steps for controllable, smooth animation.
