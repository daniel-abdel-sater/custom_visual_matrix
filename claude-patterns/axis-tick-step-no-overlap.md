# §P44 — [PBI] Axis tick step: round UP to a nice step, size the pitch from the widest label + an em gap
[date: 2026-12-05] [scope: PBI]

**Context**: Beeswarm Chart X axis at 2384×1048 (container scale ≈ 2, tick font 20px) showed "-20 -10 0 10 … 420" with labels touching.

**Root Cause**: Three things together. (1) `niceStep` rounded the target step to the *nearest* 1/2/5×10ⁿ (`m < 1.5 → 1`), so it often picked a step smaller than `span / targetCount` and emitted more ticks than fit. (2) The minimum pitch was `widestLabel + 12px`, a fixed gap that doesn't grow with the scaled font. (3) The 5% range padding went below 0, so a negative tick was labelled for all-positive data.

**Solution**: `step = smallest 1/2/5×10ⁿ >= span / targetCount` (`m <= 1 → 1, <= 2 → 2, <= 5 → 5, else 10`), which guarantees tick count <= targetCount. `targetCount = floor(plotSpanPx / (widestLabel + 2 × tickFontPx))`, measured over the plotted span (`valueToPx(max) - valueToPx(min)`), so zoom (which widens the content) adds ticks instead of crowding them. Clamp the first tick to 0 when no data point is negative. For text axes, measure every category, not a sample.

**Check**: `beeswarm bubble chart/test/ticks.check.js` extracts the real functions from RenderManager.ts with the TypeScript transpiler and asserts a >= 2em gap at large, small and zoomed sizes.

**Impact**: Any visual with a numeric value axis. Grep for a `m < 1.5 ? 1` style niceStep: it can overlap labels.
