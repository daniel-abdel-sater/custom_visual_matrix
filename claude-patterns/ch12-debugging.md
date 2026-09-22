## 12. Debugging

### 12.1 Quick Debug Checklist

| Symptom | Likely Cause |
|---|---|
| Build error reading '0' | `tsconfig.json` missing `"files"` |
| Schema error on privileges | Missing `"privileges": []` |
| Additional properties error | Invalid capability prop |
| Desktop works, Service blank | Missing WebAccess privilege |
| Visual blank with no error | Missing no-data guard in `update()` |
| Elements disappear on deselect | `clear()` wipes data — guard `update()` |
| Elements gone after drillthrough return | `update()` not fired — add DOM heartbeat |
| Auto-action on every change | `persistProperties` round-trip — use `prevCount === 0` guard |
| Format pane changes ignored | Exception in `if(dv)` block silently kills render — inner try-catch |
| Dark mode override has no effect | LESS class names don't match actual HTML classes |
| Theme color not responding to dark mode | Inline style overrides CSS — replace with CSS class |
| Container has 0 dimensions on startup | Library init before container sized — add ResizeObserver |

### 12.2 Debug Overlay

For diagnosing silent errors in PBI (no browser console in production):
```typescript
private debugLog(msg: string): void {
    if (!this.debugEl) {
        this.debugEl = document.createElement("div");
        Object.assign(this.debugEl.style, {
            position: "absolute", top: "0", right: "0", zIndex: "99999",
            background: "rgba(0,0,0,0.88)", color: "#0f0", fontSize: "10px",
            fontFamily: "monospace", width: "340px", maxHeight: "220px",
            overflowY: "scroll", padding: "3px 6px", pointerEvents: "all",
        });
        this.root.appendChild(this.debugEl);
    }
    const line = document.createElement("div");
    line.textContent = `[${new Date().toISOString().slice(11,23)}] ${msg}`;
    this.debugEl.appendChild(line);
    while (this.debugEl.children.length > 40) this.debugEl.removeChild(this.debugEl.firstChild!);
    this.debugEl.scrollTop = this.debugEl.scrollHeight;
}
```

Log at: (1) `update()` entry with type, (2) after settings parse, (3) after data parse with counts, (4) caught exceptions, (5) before/after render. **Remove before publishing.**
