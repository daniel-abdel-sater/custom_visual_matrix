# P41 — Exposing a hardcoded dimension: audit its coupled values first
[date: 2026-09-22] [scope: SITE+PBI]

**Context**: "Add a control for the height / size / width of X" — turning a literal in the
stylesheet into a format-pane (or props) setting.

**Problem**: The change looks like one line. It is one line *plus* every other literal that
a previous author silently derived from it. Those derived values were correct only at the
original base, so the bug appears the moment a user moves the slider — and never in review,
because at the default everything still looks right.

**Root Cause**: CSS has no way to express "this 12px exists because that 6px exists." The
dependency lives in the original author's head and evaporates. Typical couplings:
- `border-radius` = height / 2 (pill shape)
- an overlay/tick height = base + 2 x overhang
- a label's `top` = base + gap
- negative `top` / `margin` offsets that centre something on the base
- `line-height`, icon size, or padding chosen to match the base

**Solution**:
1. Before editing, grep the stylesheet for the literal **and its arithmetic relatives**
   (h/2, h x 2, h +/- k) near the same selectors. Every hit is a candidate.
2. Introduce one CSS variable for the base and express each coupled value as `calc()` of it.
3. **Verify the defaults are pixel-identical.** Tabulate old vs new at the default value
   before building — if any cell differs, the derivation is wrong, not the old literal.
4. Then check two or three extreme values for the invariant that should hold (e.g. "tick
   stays 3px proud on both edges", "label keeps a 1px gap") rather than eyeballing one size.

**Impact**: Existing reports/pages do not shift a pixel, and the setting is correct across
its whole range instead of only near the default. In PBI this also stays on the zero-rebuild
path: a pure CSS-variable pipe (see P2 / P26) needs no DOM rebuild, and an exhaustive
settings signature in the data hash covers it automatically.

**Smell**: if adding a size control requires touching only one value, confirm that by
rendering at an extreme — not by reading the diff.
