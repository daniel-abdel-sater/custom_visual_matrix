## P30. Preserve Scroll Position Across DOM Rebuilds in Scroll-Containing Roots
**Category**: Rendering / Scroll
**Date**: 2026-04-21
**Source**: HeatMap visual (search-driven auto-scroll)
**Tag**: [retry-lesson]

**Context**: A manager/renderer whose root element is itself the scroll container (`overflow: auto`) and that rebuilds its children on every render pass (`clear(root) → append fresh rows`). A higher layer (search, auto-focus, filter) calls the render repeatedly (e.g. on every keystroke) and then issues a `scrollBy({behavior: "smooth"})` to reframe the view.

**Problem**: Every keystroke the viewport appears to "rewind to the top" before sliding to the target. Cumulative scroll animations never feel continuous. The user reads it as "the scroll restarts from top on each char".

**Root cause**: When `clear(root)` wipes children, the scroll container is momentarily empty. Browsers **clamp `scrollTop`/`scrollLeft` to 0** when the scrollable content is smaller than the viewport. By the time the fresh children are re-appended, the scroll position has been silently reset. The subsequent `scrollBy` animates from 0 to target, which looks like a full rewind instead of a continuation from the user's current vantage point.

**Why it's subtle**: The root element is never removed from the DOM; naive intuition says scroll state should survive. It doesn't, because the clamp happens as a side effect of the intermediate "zero content" state, not as a reaction to element removal. Saving `scrollTop` AFTER `clear()` reads 0; saving in a `requestAnimationFrame` after append works but adds a visible flicker.

**Solution**: Snapshot scroll position **before** `clear()`, restore it **after** children are re-appended, inside the same synchronous render function.

```typescript
render(data, settings) {
  const prevScrollLeft = this.root.scrollLeft;
  const prevScrollTop  = this.root.scrollTop;
  clear(this.root);
  // … build and append fresh children …
  this.root.scrollLeft = prevScrollLeft;
  this.root.scrollTop  = prevScrollTop;
}
```

Subsequent `scrollBy({behavior: "smooth"})` calls then compute delta from the preserved position and animate from there. Rapid keystrokes look like one continuous pan, not a sequence of rewind-and-scrolls.

**Applies to**: any PBI visual where the grid/table/list manager owns its scroll container AND rebuilds children per render — HeatMap, dashboards, scrollable lists, timeline lanes. Also applies to search/filter/auto-focus flows that issue smooth scrolls during a stream of updates.

**Anti-patterns**:
- Saving scroll position AFTER `clear()` (reads 0)
- Restoring in `setTimeout(0)` / `requestAnimationFrame` (adds a visible flash to top)
- Using `scrollIntoView` on the target cell instead of `scrollBy` delta — doesn't help here, the rebuild still zeroed the position; `scrollIntoView` ends up centering in a freshly-zeroed container (works by luck if content height > viewport but drops to 0 for short content)
- Persisting scroll position across the full `update()` cycle without accounting for data changes (stale position when rows fundamentally change)

**Related**: P22 (Never Bulk-Clear Saved State Between Render Cycles) — same class of bug, different state (SVG vs scroll). P4 (Data Hash Gate) — reduces but doesn't eliminate the need; even data-free re-renders triggered by selection/search still rebuild.

---

## P31. Force-Replay Animation-Only Settings via Live-Update Tracking
**Category**: State / Animation / Live updates
**Date**: 2026-04-25
**Source**: InteractiveMap (line draw timing in nearest-site mode)
**Tag**: [retry-lesson]

**Context**: A visual has format-pane settings whose effect is observable ONLY during a fresh animation run (stroke duration, easing curve, stagger amount, total animation length, fade-in time). The visual implements the §P4 Data Hash Gate / three-tier render pipeline correctly. User changes the setting → no visible effect → assumes it's broken.

**Core Principle**: The three-tier render pipeline (rebuild / diff / patch) optimizes for the case where most settings are observable on rendered elements (color, size, opacity) and don't need re-animation. But "animation-only" settings — those whose effect is visible ONLY while the animation is in flight — get silently swallowed by the patch path, because the elements have already finished animating and the patch updates final state, not the run.

**Trigger Signals**:
- "I changed the duration / delay / easing / stagger and nothing happens"
- "It works the first time but every subsequent change is ignored"
- "Reselecting / refreshing makes the new value take effect"
- Verified the wiring (capability → parser → animation code) is correct, but the user can't see the change

**Implementation Strategy**: at the live-update branch where the patch path is normally chosen, track previous values of the animation-only settings and force the rebuild/redraw branch when any of them changed:

```typescript
// instance fields
private _lastTimingA: number | null = null;
private _lastTimingB: number | null = null;

// in update(), at the patch-vs-rebuild branch:
const animationSettingsChanged =
  this._lastTimingA !== null && this._lastTimingB !== null && (
    this._lastTimingA !== settings.animation.timingA ||
    this._lastTimingB !== settings.animation.timingB
  );
this._lastTimingA = settings.animation.timingA;
this._lastTimingB = settings.animation.timingB;

if (entityChanged || animationSettingsChanged) {
  rebuildAndAnimate();
} else {
  patchInPlace();
}
```

**Critical guard**: comparison MUST gate on `_last* !== null` so the very first update doesn't trigger a false-positive rebuild. The first call's job is to record values, not detect changes.

**Generalization**: Any setting falls into one of two categories:
- **Observable on final state** (color, size, opacity, weight, position, label text) → patch path is correct
- **Observable only during animation** (duration, delay, easing, stagger, fade time, draw direction) → MUST track and force rebuild on change

The patch path is the right default because it's cheap and avoids re-animation flash. The track-and-force pattern is the surgical exception for animation-only settings.

**Anti-patterns**:
- Always rebuild on any settings change → loses the §P4 fast-path benefit, animations re-flash whenever the user tweaks any unrelated setting
- Compare against a default value instead of last seen → first edit fires correctly but subsequent ones don't (last seen drifts away from default)
- Use a data-hash that includes the timing value → triggers full rebuild including parsing, not just animation replay (overkill)

---

## P32. Cache Fallback for Transient State Needs an Input-Change Gate
**Category**: State / Cascade
**Date**: 2026-04-28
**Source**: Toggle Button Year/Month/Day cascade
**Tag**: [retry-lesson]

**Context**: A visual maintains a per-element cache (rendered button list, displayed N items, item ordering, …) and supports a cascade where downstream items depend on upstream selection. The cache may be reused when current data shows fewer items than cached, to avoid flicker from PBI's transient row pruning (filter→highlight at 3+ values, BLANK measure pruning).

**Trigger Signals**:
- "Switching upstream A→B works once but B→A leaves stale downstream items."
- "Going from a longer downstream set to a shorter one keeps the longer one's items visible."
- "After a sequence of clicks the visual gets 'stuck' at the largest set seen."

**Core Principle**: a cache fallback that fires whenever `current.length < cache.length` cannot distinguish **transient** shrinkage (PBI artifact, want fallback) from **intentional** shrinkage (user changed upstream, want rebuild). Both look identical to a length comparison. The disambiguator is the **input** — has the upstream that determines the valid downstream set changed?

**Implementation Strategy**:

1. Per-element state field: `lastUpstreamKey: string`.
2. Each parse: build a signature of the upstream cascade inputs, compare to last, store new.
3. Gate the cache fallback on `!upstreamChanged`.

```typescript
interface ElementState {
    cachedItems: Item[];
    lastUpstreamKey: string;
    /* … */
}

// In parse(elementIdx, upstreamConstraints):
const upstreamKey = upstreamConstraints.map(v => v ?? "").join("␟");
const upstreamChanged = upstreamKey !== state.lastUpstreamKey;
state.lastUpstreamKey = upstreamKey;

if (!upstreamChanged && current.length < state.cachedItems.length && state.cachedItems.length >= 2) {
    state.items = state.cachedItems;     // safe fallback (transient)
    return;
}
// upstream changed OR length grew → fresh rebuild (intentional)
state.items = buildFromCurrent(current);
state.cachedItems = state.items;
```

**Concrete failure mode** (Toggle Button, before fix):
- User selects Dec → Day toggle cache=[1..31].
- User clicks Feb. Day's distinct.n=28. `28 < 31` → fallback fires → cache stays 31 → UI shows 31 buttons.
- Bug only surfaces on cascade-driven shrinkage; pure text fields with no downstream variability never hit it.

**Trade-offs**:
- Pro: cache fallback still protects against PBI's transient pruning (the original reason it exists).
- Pro: cascade behavior is correct without sacrificing flicker prevention.
- Con: requires per-element `lastUpstreamKey` storage and signature computation per parse (cheap).

**Anti-Patterns**:
- Length-only fallback (`current.length < cache.length`) without input-change gate.
- Removing the fallback entirely — reintroduces flicker on PBI's transient pruning.
- Using `current.length === cache.length` as a "same set" signal — different upstream values may produce sets of the same length but different members.

**Generalized**: any cache that reuses a previous "more-complete" view of state needs to know whether the **input that determines what's complete** has changed. Without that, you can't tell intentional state changes from transient artifacts. Same shape applies to selection state, scroll position state, layout caches, derived computed state — anywhere a "preserve previous when current looks smaller" optimization is in play.

*Last updated: 2026-04-28*
*Sources: MultiGaugeVisual, InteractiveMap, ProjectInfo, SoloCardVisual, HeatMap, Toggle Button*

---

## P32. Cache-Fallback Refinement: Cascade-Input Gate Is Necessary But Not Sufficient
**Category**: State / Cascade
**Date**: 2026-04-29
**Source**: Toggle Button, external-visual cross-filter (map marker click)
**Tag**: [retry-lesson]

**Context**: P32's cascade-input gate (`!upstreamChanged`) was added to distinguish "upstream toggle changed → rebuild" from "PBI transient pruning → preserve cache". It works for multi-toggle cascades. But for **single-input** visuals (no cascade) AND when **external visuals** cross-filter our dataView, the gate is structurally blind — there's no "internal input" change to flag, so `!upstreamChanged` is always true and the fallback fires on every external filter, over-preserving stale items.

**Trigger Signals** (this is what the bug looks like in the wild):
- "Native slicer reduces other visuals' rows; my visual still shows everything"
- "I clicked a marker on a map; my filter visual didn't update"
- "Cross-filter from chart click is ignored by my visual"
- Diagnostic logs show: `cat[i] len=2` (PBI reduced correctly) BUT `CACHE-FALLBACK n=2 < cache=N → keep cached items` (cache overrode the reduction)

**Core Principle**: a cache-fallback that fires on the rule "current shrunk AND known internal inputs unchanged" is **structurally insufficient**. External cross-filters change the dataView WITHOUT touching any internal input the visual is aware of. A "no internal change" gate cannot distinguish "PBI transient artifact" from "external visual cross-filtered our data". The fix: restrict the fallback to the **exact transient pattern** observed in the wild (e.g., off-by-one in a known cascade), so any other shrinkage falls through to a real rebuild.

**Implementation**:

```typescript
// WRONG (catches external-filter shrinkage too):
if (!upstreamChanged && n < cachedItems.length && cachedItems.length >= 2) {
    items = cachedItems;
    return;
}

// RIGHT (narrow to the specific cascade off-by-one transient):
const hasUpstream = togIdx > 0;
if (hasUpstream && !upstreamChanged
    && n === cachedItems.length - 1   // off-by-one (e.g., Dec=31 → Feb=28? no — that's -3, not transient)
    && cachedItems.length >= 2) {
    items = cachedItems;
    return;
}
// Anything else (n=0, n diff > 1, no upstream, real shrinkage) → rebuild from `distinct`
```

**Diagnostic checklist** (when investigating "my visual ignores external cross-filter"):
1. Log `dv.categorical.categories[i].values.length` — is PBI sending a reduced dataView? If yes, the cross-filter is reaching us. If no, the issue is data-model (relationships, table mismatches) — different bug.
2. Log `dv.categorical.values[i].highlights` — is PBI using highlight mode instead? If yes, parser must honor highlights. (Filter mode reduces `.values`; highlight mode keeps `.values` full and populates `.highlights[r]`.)
3. Log every `CACHE-FALLBACK fired` decision with `n`, `cache.length`, and the gate variables. If you see "fallback fired" when you expected rebuild, the cache logic is too broad.
4. Verify `parseX` count after fallback decision — `items.length` should match what's rendered. Mismatch = cache-fallback overrode a legitimate reduction.

**Anti-Patterns**:
- "Detect transient shrinkage by absence of internal input changes" — external filters violate this assumption.
- "Always preserve cache when smaller" — over-caches, breaks any external filter propagation.
- "Detect transient by checking `dv.metadata.objects.general.filter`" — that's THIS visual's own filter, not other visuals'. Doesn't help.
- "Use a generous `n diff <= K` window" — same broadness problem; some external filters reduce by exactly the same amount as a cascade transient.

**The narrow gate**: the only reliable signal that shrinkage is transient (not a real external filter) is matching the **exact known transient pattern** for your visual's cascade. For multi-toggle cascade off-by-one (Dec→Feb during transition), `n === cache - 1`. For other transient patterns observed in the wild, document them and gate on the specific signature. If you can't identify a specific transient pattern, **don't have a cache-fallback at all** — trust PBI's dataView and rebuild every time.

**Generalized to**: any visual that displays "available options" derived from a dataView (slicers, filter chips, segmented controls, dropdown lists, legend lists). External cross-filter is a first-class input to these visuals; the cache layer must always defer to PBI's reduced dataView unless a precisely-identified transient pattern is detected.

**Related**: P32 (the original cascade-input gate) — this is the necessary refinement.

*Last updated: 2026-04-29*
*Sources: MultiGaugeVisual, InteractiveMap, ProjectInfo, SoloCardVisual, HeatMap, Toggle Button*
