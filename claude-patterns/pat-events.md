## P6. Suppress Click After Drag
**Category**: Event Handling

**Context**: A scrollable/draggable container where `pointerup` fires a `click` event, causing accidental actions (selection, navigation).

**Core Principle**: The browser fires `click` after every `pointerup`, regardless of whether a drag occurred. You must intercept the click in capture phase with a one-time listener that blocks propagation.

**Implementation**:
```typescript
container.addEventListener("pointerup", () => {
    const blockClick = (ev: MouseEvent) => {
        ev.stopPropagation(); ev.preventDefault();
        container.removeEventListener("click", blockClick, true);
    };
    container.addEventListener("click", blockClick, true);
});
```

**Anti-Patterns**:
- Checking drag distance in the click handler (race condition — click fires before your state updates)
- `setPointerCapture` on scrollable containers (blocks ALL child click events)

---

## P7. Blur-Before-Click Race Condition
**Category**: Event Handling

**Context**: A dropdown/autocomplete where clicking an item should select it, but the input's `blur` event hides the dropdown before `click` fires.

**Core Principle**: Browser event order is: `blur` → `click`. If `blur` hides the dropdown immediately, the `click` target is removed from DOM before the event dispatches. A 150ms delay gives `click` time to fire.

**Implementation**:
```typescript
input.addEventListener("blur", () => {
    setTimeout(() => dropdown.classList.remove("visible"), 150);
});
```

---

## P8. Visibility Detection Needs Tolerance
**Category**: Layout

**Context**: Determining if an element is "visible" within a clipped container using `getBoundingClientRect()`.

**Core Principle**: `getBoundingClientRect()` reports layout position, not visual visibility. Padding, border-radius, and `overflow: hidden` clipping are not reflected in the rect values. An element technically "inside" the bounds may be invisible behind rounded corners or padding.

**Implementation**: Add tolerance matching the container's padding:
```typescript
const isVisible = tRect.top < cRect.bottom - TOLERANCE; // TOLERANCE = padding
```
