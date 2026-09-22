## 5. Selection & Interaction

### 5.1 SelectionId Construction

| Context | Builder |
|---|---|
| Categorical row | `createSelectionIdBuilder().withCategory(categories[0], i).createSelectionId()` |
| Table row | `createSelectionIdBuilder().withTable(dv.table, rowIndex).createSelectionId()` |
| Multi-level (primary + secondary) | `.withCategory(cats0, i).withSeries(values, grp).createSelectionId()` |
| Aggregate (no filter) | `createSelectionIdBuilder().createSelectionId()` (empty) |

### 5.2 Selection Behavior

- `selectionManager.select(ids, false)` = replace mode — NEVER use `true` (toggle) for category-level clicks
- `selectionManager.clear()` can trigger `update(Data)` where `dataViews[0]` is temporarily undefined — guard against this
- `selectionManager.hasSelection()` — returns true if any selection is active
- `selectionManager.getSelectionIds()` — returns current selection IDs
- `selectionManager.registerOnSelectCallback(fn)` — fires when external visual changes selection
- `selectionManager.select()` returns `JQueryPromise<ISelectionId[]>` (thenable with `await`)
- Dim non-selected elements with `.dimmed` CSS class (opacity: 0.3)
- `.equals()` is not on the public `ISelectionId` interface — cast as `(sid as any).equals(otherId)`
- Always check `hasSelection()` in `update()` to detect external deselection. If false, clear local selection state

### 5.3 Union Selection for Aggregate Filtering

```typescript
const allIds = allRows.map(r => r.selectionId).filter(Boolean);
selectionManager.select(allIds, false);  // union = dimension-only filter
```

### 5.4 Cross-Component Filter Sync

When multiple UI components filter the same data set, the coordinator (`visual.ts`) must sync filter state between them via setters. Managers never talk to each other directly.

### 5.5 Drillthrough

- `showContextMenu(selectionId)` determines filters ENTIRELY from the passed selectionId
- `withSeries()` alone doesn't work for drillthrough — PBI doesn't recognize series-only identities
- Cannot reuse a data role across multiple `dataViewMappings` in categories
- Right-click handler:
```typescript
element.addEventListener("contextmenu", (e: MouseEvent) => {
    e.preventDefault();
    selectionManager.showContextMenu(selectionId, { x: e.clientX, y: e.clientY });
});
```

### 5.6 Tooltip

- Must call `tooltipService.hide()` on `mouseleave` — stale tooltips otherwise
- Pass `identities: [selectionId]` to enable report tooltip page filtering
- Throttle `tooltipService.show()` to 50ms on `mousemove` (see Pattern: High-Frequency Event Throttling)
- Canvas tooltip capabilities:
```json
"tooltips": {
    "supportedTypes": { "default": true, "canvas": true },
    "roles": ["tooltips"],
    "supportEnhancedTooltips": true
}
```

### 5.7 Deferred selectionManager.clear() After Animation

`selectionManager.clear()` triggers `update(Data)` which can interrupt in-progress animations. Defer until animation completes:
```typescript
setTimeout(() => this.selectionManager.clear(), 1200);
```
