## P1. Declarative State Rehydration
**Category**: State

**Context**: Any UI state (selection, expanded/collapsed, scroll position) that must survive DOM rebuilds.

**Core Principle**: State that only exists as DOM attributes (CSS classes, inline styles) is destroyed on every re-render. State must be recorded in a persistent field, and the render path must rehydrate from that field every time.

**Trigger Signals**:
- "It works on first click but not after a re-render"
- "The styling appears then disappears"
- "I have to click twice for it to take effect"

**Implementation Strategy**:
1. Store intent in a persistent field (e.g., `_activeSelection: string | null`)
2. Click handler writes to the field only — never applies DOM changes directly
3. End of every render path checks the field and applies DOM state
4. Field is cleared explicitly (on deselect, on external clear signal)

**Trade-offs**:
- Pro: Works regardless of how many render paths exist (update, toolbar, snap, resize)
- Con: Render function has a "rehydration tail" that runs even when nothing is selected

**Anti-Patterns**:
- Applying CSS classes only in the click handler (imperative one-shot)
- Rehydrating in only one render path (e.g., `update()` but not `renderVisual()`)
- Using a Set when only one value can be active (adds sync complexity)

---

## P9. Silent Callback Variant (Recursion Prevention)
**Category**: State

**Context**: A manager fires a callback to the coordinator (e.g., `onClose()` → `visual.ts`), which triggers a state change that calls back into the manager.

**Core Principle**: Any manager method that fires a callback must have a "silent" variant (e.g., `silentClose()`) for use in compound operations where the coordinator handles side effects directly. Without this, compound operations cause callback recursion → stack overflow.

---

## P10. Always Assign Inline Styles (Never Conditionally Skip)
**Category**: Rendering

**Context**: Applying user-controlled values (colors, sizes) as inline styles.

**Core Principle**: `if (color) el.style.background = color` only sets the style when a value exists. On reset (empty value), the stale inline style from the previous render persists. Always assign unconditionally:
```typescript
el.style.background = color || "";  // empty string removes inline override
```

---

## P22. Never Bulk-Clear Saved State Between Render Cycles
**Category**: State / Animation

**Context**: Saving DOM state (e.g., SVG elements for animation) before destruction, then consuming it during rebuild. A `.clear()` at the end of the render cleans up unconsumed entries.

**Core Principle**: The host system (PBI, or any framework) may fire rapid consecutive update calls (e.g., sort-by-column resolution, two-phase field binding, cross-filter cascade). A bulk `.clear()` at the end of render cycle N destroys state before render cycle N+1 can consume it.

**Trigger Signals**:
- "Animation works for most columns but not for Column X" (where X has sort-by-column enabled)
- "The saved state is empty when the second render runs"
- "It works if I add a setTimeout delay"

**Implementation**:
- Delete consumed entries individually: `savedState.delete(key)` in the consumer
- Never `.clear()` the entire map at end of render
- Unconsumed entries persist harmlessly — overwritten on next save cycle for the same key
- For change-detection hashes: don't update to empty/null values (`if (hash !== "") lastHash = hash`), so intermediate empty updates don't poison the comparison

**Anti-Patterns**:
- `savedState.clear()` at end of render (destroys entries needed by rapid follow-up renders)
- Updating a comparison hash to empty string on intermediate data (prevents real change detection)

---

## P23. Persist-Skip Guard Must Use Timestamp, Not Boolean
**Category**: State / Event Handling

**Context**: A component calls a host API that triggers a round-trip callback (e.g., `persistProperties()` → `update()`). A boolean flag is set before the call to skip the expected round-trip.

**Core Principle**: External events (user interactions, cross-component communication) can race ahead of the round-trip. A boolean flag doesn't distinguish "our own round-trip" from "real external event" — it swallows whichever arrives first.

**Trigger Signals**:
- "The first interaction after [action] is ignored"
- "It works on the second try but not the first"
- "Adding a console log shows the update was SKIPPED"

**Implementation**:
```typescript
private _persistTime: number = 0;
private _persistPending: boolean = false;

// Before persist:
this._persistPending = true;
this._persistTime = performance.now();

// In update:
if (this._persistPending) {
    this._persistPending = false;
    if (performance.now() - this._persistTime < 500) return; // genuine round-trip
    // else: stale flag, external event arrived — process normally
}
```

**Anti-Patterns**:
- Blind boolean cleared on next callback (races with external events)
- Counter-based (same race — external event increments counter unexpectedly)
- No guard at all (double-render on every persist)

---

## P24. Unconditional Save + Conditional Restore for DOM-Rebuilding Frameworks
**Category**: State / Rendering

**Context**: A framework rebuilds the entire DOM on every update cycle. Expensive-to-create elements (charts, SVGs, canvases) are destroyed and must be restored. An animation should play only when underlying data changes.

**Core Principle**: Gating the *save* on "did data change?" means non-data updates (selection, resize, style) destroy the element without saving it. The restore path finds nothing and re-renders from scratch — with potentially stale data — creating a flash.

**Implementation**: Save unconditionally, restore conditionally:
```typescript
// SAVE: always, on every render cycle (guarded only by element health)
if (element && !element.dataset.erasing) savedElements.set(key, element);

// RESTORE: branch on what changed
if (hasSaved && !dataChanged) {
    container.appendChild(saved);           // re-append as-is
} else if (hasSaved && dataChanged) {
    container.appendChild(saved);
    animateTransition(saved, renderNew);    // erase → redraw
} else {
    renderNew();                            // first time
}
```

**Anti-Patterns**:
- Gating save on data-change flag (non-data updates lose the element)
- Always re-rendering when saved element exists (unnecessary work + flash)
- Saving mid-animation elements (stale/partial state restored)
