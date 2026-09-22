# L6 — Chart height: use flex-basis, not height property
[retry-lesson] [date: 2026-05-16]

**Context**: `.sc-mini-chart` has `flex: 1` in CSS. Setting `chartWrap.style.height = "300px"` via JS was meant to lock the chart to a user-specified height.

**Problem**: The chart appeared "zoomed" — content magnified rather than the container being smaller.

**Root cause**: In a flex column, `flex-grow: 1` (from `flex: 1`) overrides the `height` property. The flex algorithm uses `flex-basis` for sizing, not `height`. Setting `style.height = "300px"` is silently ignored — the element still expands to fill all available space. The SVG viewBox was set to `0 0 W 300` but the element was, say, 500px tall. With `preserveAspectRatio="none"`, content stretched 500/300 = 1.67× vertically → "zoomed".

**Solution**:
```typescript
// Fixed height mode — use flex-basis, not height
chartWrap.style.flex   = "0 0 " + chartH + "px";
chartWrap.style.height = "";   // clear — flex-basis controls it

// Fill mode — clear inline flex so CSS flex:1 takes over
chartWrap.style.flex   = "";
chartWrap.style.height = "";
```

**Key rule**: To control the size of a flex item via JS, set `element.style.flex = "0 0 Xpx"` (fixed) or `element.style.flex = ""` (let CSS flex:1 handle it). Setting `style.height` on a flex item is ignored when the item has any flex-grow/shrink.
