## 11.0d Per-Row FX on Categorical Visuals — Wildcard Selector + Slot-Aware Reader (CRITICAL)
[retry-lesson] [date: 2026-04-27]

**Context**: A categorical visual (`categorical.categories.for.in: <role>`) wants the format pane FX (lightning-bolt / conditional formatting) to evaluate the author's DAX rule **per row of the bound role**, so each rendered datum (toggle button, bar, marker, …) gets its own value-driven color. Standard pattern from CLAUDE.md §P25 (`instanceKind: ConstantOrRule`) is necessary but NOT sufficient — and there are two non-obvious gotchas, both of which silently produce "FX applies one color to everything" behavior.

### Gotcha 1: Wildcard selector on the slice is required for per-row emission

`instanceKind: ConstantOrRule` alone makes the FX UI appear, but PBI evaluates the rule **once per visual** in the overall filter context and returns a single resolved color. Per-row outputs do NOT land in `cat.objects[i]` — `cat.objects` is `undefined` / empty.

The fix: add a `dataViewWildcard` selector to the slice. PBI's tooling exposes `dataViewWildcard.createDataViewWildcardSelector(dataViewWildcard.DataViewWildcardMatchingOption.InstancesAndTotals)` (from `powerbi-visuals-utils-dataviewutils`). The shape is plain JSON, so it can be inlined to avoid the extra dependency:

```typescript
const FX_SELECTOR = {
    data: [{ dataViewWildcard: { matchingOption: 0 } }]   // 0 = InstancesAndTotals
} as unknown as powerbi.data.Selector;

new formattingSettings.ColorPicker({
    name: "thumbGlowColor",
    value: { value: "#60A5FA" },
    instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule,
    selector: FX_SELECTOR
});
```

Plus the matching capability `rule` metadata:

```jsonc
"thumbGlowColor": {
    "type": { "fill": { "solid": { "color": true } } },
    "rule": {
        "inputRole": "<roleName>",
        "output": { "property": "thumbGlowColor", "selector": ["<roleName>"] }
    }
}
```

After both pieces are in place, PBI emits per-row resolved colors to `cat.objects[i].<card>.<prop>.solid.color`.

**Diagnostic**: dump `cat.objects` in `update()`. If it shows `NONE`, the slice is missing the wildcard selector. If it shows `r0={"thumb":{...}}`, emission is working — move to gotcha #2.

### Gotcha 2: Slot-aware reading when using the Apply-to / per-instance slot pattern

If the visual uses CLAUDE.md §3.5's slot pattern for per-instance overrides — `prop`, `prop_0`, `prop_1`, … with an `indexMap` — PBI keys the per-row FX output under **whichever property the author was editing**:

| Author edits FX from…                                  | Output keyed under         |
|---------------------------------------------------------|----------------------------|
| "All toggles" / "All categories" view                   | `prop` (unprefixed)        |
| Per-instance view (e.g. "Toggle 1") with slotIdx = 1    | `prop_1`                   |

A naive reader that only looks at the unprefixed `prop` misses the slot variant — the rule fires, the per-row colors are in `cat.objects[i]`, but the visual reads `null` and falls back to the constant. Symptom is identical to gotcha #1 (one color cascades to everything), but `cat.objects` IS populated.

The fix: the per-row reader must check the slot variant first, then fall back to the unprefixed name:

```typescript
private colorForRow(state, rowIdx, cardName, propName, fallback): string {
    if (state.cat?.objects && rowIdx >= 0) {
        const row     = state.cat.objects[rowIdx];
        const cardObj = row?.[cardName];
        if (cardObj) {
            const slotIdx = this.cardIndexMaps[cardName]?.[state.queryName];
            const keys = (typeof slotIdx === "number")
                ? [`${propName}_${slotIdx}`, propName]    // slot first, then all-default
                : [propName];
            for (const key of keys) {
                const c = cardObj[key]?.solid?.color;
                if (typeof c === "string" && c !== "") return c;
            }
        }
    }
    return this.resolveColor(cardName, propName, state.queryName, fallback);
}
```

Priority order matches the Apply-to UX: per-instance override wins over all-default, both win over constant.

### Combined diagnostic flow

```
[ ] Cat-level: instanceKind: ConstantOrRule on the slice               (FX icon shows)
[ ] Capability: "rule": { inputRole, output: { property, selector } }   (rule registered)
[ ] Slice: selector: FX_SELECTOR (wildcard)                            (per-row emission)
[ ] Reader: try `prop_<slotIdx>` first, then `prop`                    (slot-aware lookup)
```

Skipping any one of the four produces "FX applies one color to all rows" with subtly different symptoms. The diagnostic order is exactly that list — dump `cat.objects` first; if empty the issue is upstream (slice/capability), if populated the issue is reader.

**Generalized rule**: per-row FX on categorical visuals is a **four-piece protocol**, not the two-piece pattern documented in §P25. Document them together when adding FX to any new visual.

**Sources**: Toggle Button thumbGlowColor + 4 text colors per-toggle FX, 2026-04-27.
