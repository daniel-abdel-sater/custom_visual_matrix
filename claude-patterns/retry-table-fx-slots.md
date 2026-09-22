## 11.0b Table DataView Per-Slot FX — Full Protocol (CRITICAL)
[retry-lesson] [date: 2026-04-22]

**Context**: A `table` dataViewMapping visual with N capability slot properties (`m0_bgFx`..`m5_bgFx` + text equivalents), each driving an independent ColorPicker FX rule per bound measure. `instanceKind: ConstantOrRule` is set on every slice. User sets different DAX rules on different slots; expects each slot's rule to evaluate per-row-per-column and paint only its own measure's cells.

**Full story across three bugs, solved in order**:

### Bug 1: FX rule accepted in UI but rows[i] never gains color values

**Symptom**: `dv.table.columns.length` grows by one per active rule (synthetic column appears with `roles: {}`, `type.text: true`, queryName like `"__Measures.<M> Background Color"`), but `dv.table.rows[i].length` stays unchanged — the synthetic column has no per-row values. Reading `row.objects[colIdx]` / `column.objects[rowIdx]` returns null every time.

**Root cause**: Capability missing the `rule` metadata block. `instanceKind: ConstantOrRule` on the slice makes the lightning bolt APPEAR; `rule` metadata on the capability makes PBI actually EMIT values. Both are required and they are independent switches.

**Fix**: each FX-capable property needs:
```json
"m0_bgFx": {
  "type": { "fill": { "solid": { "color": true } } },
  "rule": {
    "inputRole": "values",
    "output": { "property": "m0_bgFx", "selector": ["values"] }
  }
}
```

After this, `rows[i].length === columns.length` and the color hex strings appear at the synthetic column's positional index.

### Bug 2: Name-matching synthetic columns to slots is unreliable

**Symptom** (after Bug 1 fix): Measure 1's FX works. Measure 2/3+ do not — cells still paint the fallback constant. Diagnostic shows the synthetic column IS being emitted and contains per-row colors, but our parser can't identify which slot it belongs to.

**Root cause**: PBI names the synthetic column after the measure the rule's DAX REFERENCES, not after the slot's "base" measure. A rule on `m1_bgFx` (M2's slot) whose DAX evaluates `IF [PWP Finish Plan Skyline] > X, red, default` produces a column named `"PWP Finish Plan Skyline Background Color"` — even when that measure isn't bound to Values at all. Name-matching `baseName + " Background Color"` misses everything except the degenerate case where the user's rule happens to reference the slot's own base measure.

**Fix**: PBI encodes the owning capability property on the synthetic column's `relatedObjects` field:
```
col.relatedObjects = { colorsByMeasure: { m1_bgFx: [null] } }
```
Match by `col.relatedObjects.<cardName>.<slotProperty>`, NOT by displayName. This is bulletproof regardless of what the rule DAX references.

```typescript
for(let j = 0; j < cols.length; j++){
  const related: any = (cols[j] as any)?.relatedObjects?.colorsByMeasure;
  if(!related) continue;
  for(const prop of Object.keys(related)){
    const m = /^m(\d+)_(bg|text)Fx$/.exec(prop);
    if(!m) continue;
    const slotIdx = Number(m[1]);
    const kind    = m[2] as "bg" | "text";
    if(kind === "bg") fxColIndex[slotIdx].bgIdx   = j;
    else              fxColIndex[slotIdx].textIdx = j;
  }
}
```

Also verified: `col.expr.ref` holds the display-name-like string; `col.isMeasure: true`; `col.rolesIndex: {}`. Only `relatedObjects` carries the slot identity.

### Bug 3: Editing an FX rule doesn't update the visual live

**Symptom** (after Bugs 1 & 2 fixed): FX rules paint correctly when first applied. But editing an existing rule (changing threshold, color, condition) does nothing until the user navigates pages or reloads. Cells remain painted per the OLD rule's output.

**Root cause**: Data Hash Gate (P4) misses the FX color value stream. `fxColIndex` structure is unchanged when a rule is edited (same slot, same synthetic column index), and cell-level data is unchanged (the underlying measure values haven't changed). Only the synthetic column's per-row values change. Not hashed → fast path → no re-render.

**Fix**: include a sampled signature of each synthetic column's per-row values in the data hash:
```typescript
fxSig: ((): string => {
  const rows: any[] = dv?.table?.rows ?? [];
  const step = Math.max(1, Math.floor(rows.length / 256) || 8);
  return fxColIndex.map((e, k) => {
    const sample = (idx: number) => {
      if(idx < 0) return "";
      const out: string[] = [];
      for(let i = 0; i < rows.length; i += step) out.push(String(rows[i]?.[idx] ?? ""));
      return out.join("|");
    };
    return `${k}:${e.bgIdx}:${sample(e.bgIdx)}:${e.textIdx}:${sample(e.textIdx)}`;
  }).join(";");
})()
```
Samples every Nth row (~256 samples per column) — strong signal, bounded cost. Any rule edit changes some sampled rows' output → hash differs → full rebuild fires.

### Full checklist for per-slot FX on table dataviews

1. **Capability**: per-slot property with BOTH `type: fill.solid.color` AND `rule: { inputRole, output: { property, selector } }`.
2. **Slice**: `instanceKind: ConstantOrRule` on the ColorPicker.
3. **Visibility**: toggle `slice.visible` per-slot based on the measure-picker selection (standard §3.5 pattern).
4. **Parser**: build `fxColIndex[slotIdx] = { bgIdx, textIdx }` by scanning `col.relatedObjects.<cardName>.<slotProp>` — never by name.
5. **Renderer**: `readRowFxColor(dv, rowIdx, fxColIdx)` returns `dv.table.rows[rowIdx][fxColIdx]` as string (or null when rule returned "default"). Fallback chain: FX output → slot's constant ColorPicker value → hardcoded default.
6. **Hash**: include both `fxColIndex` structure AND a sampled signature of per-row synthetic column values. Both are needed — neither alone covers rule edits.
7. **Migration**: capability changes CAN invalidate persisted rules. After changing `rule` metadata, users may need to re-set rules on existing reports. Acceptable during development; plan migration for production.

**Do NOT use for**:
- Per-segment / per-slice / per-bubble scope in categorical dataviews — see §11.0 (Mode 0 data role is the only reliable path).
- ItemDropdown / NumUpDown / ToggleSwitch properties — `ConstantOrRule` is ColorPicker-only.

**Impact**: Unlocks native-matrix-grade conditional formatting in custom table visuals, with per-slot independence (each measure's rule stands alone, no overwrites), live editing, and correct evaluation in row×column filter context.

**Sources**: HeatMap per-measure FX, 2026-04-22. Three sequential diagnostic sessions established the full protocol. Verified with 3 measures × bg+text FX rules on each, independently editable.
