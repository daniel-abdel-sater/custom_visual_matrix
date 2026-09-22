# L8 — Chart fill-height: requires definite height chain through flex
[date: 2026-05-16]

**Context**: Chart should fill available vertical space (remaining height after the progress bar). The layout chain: `.sc-body` → `.sc-content` → `.sc-top-group` → `.sc-top-right` → `chartWrap`.

**Problem**: Chart took full container height, pushing the progress bar out of view (below the scroll boundary).

**Root cause**: `.sc-content` had `min-height: 100%` (not a definite height). Percentage heights on flex children require a definite height on their parent. Without it, `flex: 1 1 0` on `.sc-top-group` couldn't resolve against a fixed value, so it expanded to fill the full `.sc-body` height — ignoring the progress bar as a sibling.

**Solution** (CSS only, scoped to the has-chart non-compact case):
```less
.sc-root.sc-has-chart:not(.sc-compact-chart) {
    // Make .sc-content height-definite so flex children can resolve against it
    .sc-body > .sc-content {
        height: 100%;
        min-height: unset;
    }
    // top-group grows to fill available height after below-siblings (progress bar)
    .sc-snap-inner > .sc-top-group,
    .sc-content    > .sc-top-group {
        gap: 0;
        overflow: hidden;
        flex: 1 1 0;
    }
}
```

**The chain**:
1. `.sc-body` — `flex: 1` in `.sc-card` → definite height ✓
2. `.sc-content` — `height: 100%` of `.sc-body` → definite height ✓
3. `.sc-top-group` — `flex: 1 1 0` in `.sc-content` column → grows to fill after `.sc-progress` ✓
4. `.sc-top-right` — `align-items: stretch` in `.sc-top-group` row → same height as top-group ✓
5. `chartWrap` — `flex: 1` in `.sc-top-right` column → fills remaining after legend/title ✓
6. SVG — `style.height = "100%"` → fills chartWrap ✓

**Key rule**: For `flex: 1 1 0` on a child to correctly divide the remaining space among siblings, every ancestor in the chain must have a *definite* height (not just a minimum). `min-height: 100%` does NOT establish a definite height for flex children. `height: 100%` does.
