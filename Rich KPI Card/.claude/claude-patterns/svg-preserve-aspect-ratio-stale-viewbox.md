# L7 — SVG preserveAspectRatio: stale viewBox causes centering/zoom; use "none"
[retry-lesson] [date: 2026-05-16]

**Context**: The chart SVG uses a save/restore pattern — `_savedChartSvg` is re-appended on settings-only changes (Branch 1) to avoid re-animating when data didn't change.

**Problem 1 (centering)**: After toggling the progress bar (settings-only change → Branch 1), the chart appeared narrow and centered with equal empty space on both sides.

**Root cause**: The saved SVG had viewBox `0 0 W H_old` (rendered when chart was taller, no progress bar). After the progress bar was added, the chart container shrank to H_new < H_old. The SVG element was `style.height = "100%"` = H_new. With `preserveAspectRatio="xMidYMax meet"`:
- scale = min(W_elem/W_vb, H_elem/H_vb) = min(1, H_new/H_old) < 1
- Content shrank horizontally to W × (H_new/H_old), then `xMid` centered it
- Result: chart occupied ~40% of width, centered with equal empty margins

**Problem 2 (aspect ratio lock)**: Changing to `xMinYMax meet` (left-align) still used `meet` — same scaling issue, just left-aligned instead of centered. Chart still didn't fill full width.

**Fix part 1 — `preserveAspectRatio="none"`**:
```typescript
svg.setAttribute("preserveAspectRatio", "none");
```
With `none`, the SVG content always maps to the full element dimensions. At render time W_vb = W_elem and H_vb = H_elem (both measured from the container), so mapping is 1:1 — no distortion. After any container resize without re-render, content stretches to fill rather than centering with empty space.

**Fix part 2 — invalidate saved SVG when height changes**:
```typescript
// In saveChartSvg — stamp rendered height on the SVG
(svg as any).dataset.renderedH = String(wrap?.clientHeight || 0);

// In restoreOrRenderChart — before branch decisions:
if (this._savedChartSvg) {
    const savedH = parseFloat((this._savedChartSvg as any).dataset?.renderedH || "0");
    if (savedH > 0) {
        // compute _expectedH from current layout...
        if (Math.abs(savedH - _expectedH) > 5) {
            this._savedChartSvg = null;  // height changed → fresh render
        }
    }
}
```

**Key rules**:
- Use `preserveAspectRatio="none"` on chart SVGs that should always fill their container.
- When restoring a saved SVG into a potentially different-height container, compare stored vs expected height and discard if different (>5px).
- `meet` is ONLY safe when you can guarantee the viewBox dimensions always match the element dimensions — which is hard to guarantee across save/restore cycles.
