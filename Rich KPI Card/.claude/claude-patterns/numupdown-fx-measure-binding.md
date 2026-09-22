# L10 — FX on NumUpDown: direct measure binding
[date: 2026-05-19] [scope: PBI]

**Context**: Table values → Bar type → "Bar Max Value" input. User wanted to bind a DAX measure (e.g. MAX([Quota])) directly to the numeric input instead of typing a constant.

**How it works**: Adding `instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule` (aliased as `FX` in settings.ts) to a `NumUpDown` property enables the FX lightning-bolt button next to the input. When the user clicks it and binds a measure, Power BI evaluates the measure as a scalar aggregate and injects the result as the property value. The typed constant becomes the fallback when no measure is bound.

**This is NOT the same as color FX**: Color FX supports gradients, field-value rules, and per-row variation. Numeric FX only supports direct measure binding — one scalar value replaces the constant. No gradient rules, no per-row variation.

**What capabilities.json needs**: Nothing special — `{ "numeric": true }` is sufficient. No `rule` block required for numeric measure binding.

**Helper pattern** used in this project:
```typescript
// In settings.ts — factory helpers
const FX = powerbi.VisualEnumerationInstanceKinds.ConstantOrRule as number;

function num(name: string, displayName: string, value: number) {
    return new formattingSettings.NumUpDown({ name, displayName, value });
}
// FX-enabled variant — shows lightning-bolt, allows measure binding
function numFX(name: string, displayName: string, value: number) {
    return new formattingSettings.NumUpDown({ name, displayName, value, instanceKind: FX });
}
```

**Reading the value**: no change needed. `property.value` returns the bound measure's scalar result when a measure is bound, or the typed constant otherwise. Normal null-coalescing fallback applies:
```typescript
const maxVal = (th.barMaxValue?.value || 100);  // works for both typed and measure-bound
```

**Applied to**: `barMaxValue` (global) and `barMaxValue1..10` (per-slot) in `TableCard`.

---

## Per-row FX on NumUpDown (evaluate per category row)
[retry-lesson] [date: 2026-05-19]

The scalar binding above gives ONE value for the whole visual. To evaluate per category row (different max per table row), three extra pieces are required:

### 1. Wildcard selector on the slice (settings.ts)
```typescript
function numFX(name: string, displayName: string, value: number) {
    const p = new formattingSettings.NumUpDown({ name, displayName, value, instanceKind: FX });
    (p as any).selector = { data: [{ dataViewWildcard: { matchingOption: 0 } }] };
    return p;
}
```
Without the wildcard selector, PBI evaluates the measure once as an aggregate even if a per-row rule is requested.

### 2. `rule` block in capabilities.json
```json
"barMaxValue1": {
    "displayName": "Bar Max Value Col 1",
    "type": { "numeric": true },
    "rule": {
        "inputRole": "tableCategory",
        "output": { "property": "barMaxValue1", "selector": ["tableCategory"] }
    }
}
```
Required for each property (global + all 10 slots). Without it, the lightning-bolt shows but per-row values are never emitted into `dv.categorical.*.objects`.

### 3. `readRowNumber` reader (dataParser.ts)
```typescript
export function readRowNumber(
    dv: DataView, rowIdx: number, objectName: string, propertyName: string
): number | null {
    const cat = dv.categorical;
    if (!cat) return null;
    for (const col of [...(cat.categories ?? []), ...(cat.values ?? [])]) {
        const objs = (col as any).objects as Record<string, Record<string, unknown>>[] | undefined;
        const v = objs?.[rowIdx]?.[objectName]?.[propertyName];
        if (v == null) return null;
        const n = Number(v);
        return isFinite(n) ? n : null;
    }
    return null;
}
```
Reads per-row numeric value using the same `categories/values .objects[rowIdx]` path as `readRowColor`.

### 4. Include `barMaxFx` in the data hash (visual.ts)
```typescript
// In computeDataHash() → rowFxSig:
r.values.map(v => `${v.color}|${v.trackFx}|...|${v.barMaxFx ?? ""}`).join(",")
```
**Without this the bar won't update live.** The hash gate compares the new hash to `_lastDataHash`. If `barMaxFx` is omitted, a changed FX rule produces an identical hash → `renderCard()` is skipped → stale bar persists until page reload.

**Rule**: every per-row FX field stored on a data item MUST be included in `rowFxSig`. Missing one = stale render on FX change.

### Priority chain in the renderer
```typescript
// per-row FX > per-slot setting > global
const slotMax = (colIdx < slMax.length && (slMax[colIdx]?.value || 0) > 0) ? slMax[colIdx].value! : 0;
const barMax = (rowBarMaxFx != null && rowBarMaxFx > 0) ? rowBarMaxFx
    : slotMax > 0 ? slotMax : gMax;
```
