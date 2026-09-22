# §11.0g — getFormattingModel() makes enumerateObjectInstances() a dead letter [retry-lesson] [date: 2026-05-17] [scope: PBI]

**Context**: Rich KPI Card visual uses the modern `getFormattingModel()` API for its format pane. Needed per-row glow color on table rows that varies by data value.

**What was tried first**: Per-row FX via `enumerateObjectInstances()` — declared a `fill` property in capabilities with a `rule` block, set `instanceKind: ConstantOrRule` on the ColorPicker in settings.ts, and read `catCol.objects[rowIdx]?.solid?.color` in the renderer.

**Why it failed (attempt 1)**: `catCol.objects` was always `undefined` on every row. Console confirmed `enumerateObjectInstances` was **never called** — PBI did not invoke it at all, even though the FX button was visible in the format pane.

**What was tried second**: Verified the read path — changed `.fill.solid.color` to `.solid.color` (categorical objects don't wrap in a `fill` key). Still `undefined`.

**What was tried third**: Switched the selector from `SelectionId.getSelector()` to `catCol.identity[i]` (raw `DataViewScopeIdentity`). Still `undefined` because `enumerateObjectInstances` was still never called.

**Root cause**: `getFormattingModel()` and `enumerateObjectInstances()` are **mutually exclusive in PBI's runtime**. When a visual implements `getFormattingModel()`, PBI routes the entire format pane through the new API and **stops calling `enumerateObjectInstances()` entirely** — no FX evaluation, no object writes, no `catCol.objects` population. The 4-piece protocol in §11.0d only works on visuals that use the OLD API exclusively.

**What finally worked**: A **Measure data role** returning a hex color string from DAX.

```json
// capabilities.json — dataRoles
{ "displayName": "Row Glow Color", "name": "tableGlowColor", "kind": "Measure" }

// capabilities.json — conditions
"tableGlowColor": { "max": 1 }

// capabilities.json — categorical.values.select
{ "for": { "in": "tableGlowColor" } }
```

```typescript
// Parser
const tableGlowIdxs = valMap.get("tableGlowColor");
let glowColor = "";
if (tableGlowIdxs?.length) {
    for (const ri of rowIdxs) {
        const v = vArr[tableGlowIdxs[0]].values[ri];
        if (v != null && String(v).trim()) { glowColor = String(v).trim(); break; }
    }
}
// push glowColor into TableRow
```

```dax
// User's DAX measure — returns hex string per row
Row Glow Color =
SWITCH(
    SELECTEDVALUE( 'SalesData'[Category] ),
    "PIPE", "#3b82f6",
    "CLSD", "#22c55e",
    "RISK", "#ef4444",
    "#f59e0b"  -- fallback always fires when SELECTEDVALUE returns BLANK
)
```

```typescript
// Renderer reads directly from parsed data
if (row.glowColor) tr.style.setProperty("--sc-row-glow-rgb", hexToRgb(row.glowColor));
else               tr.style.removeProperty("--sc-row-glow-rgb");
```

**Debugging fingerprint**: When per-row FX is broken by this cause, the symptoms are:
1. `catCol.objects` is `undefined` on every row (not just some rows)
2. A console log inside `enumerateObjectInstances()` never fires
3. The FX lightning bolt IS visible in the format pane (format pane is working — the evaluation is what's dead)

**Quick diagnostic**: Add `console.log("[DBG] enumerate called")` as the first line of `enumerateObjectInstances()`. If it never appears after refreshing the visual, the API is bypassed — switch to the data-role approach.

**Impact**: Any visual using `getFormattingModel()` cannot use `enumerateObjectInstances()` for FX. All per-row color that varies by data value must use a Measure data role. The FX button itself (visible in the format pane) is non-functional in this configuration.
