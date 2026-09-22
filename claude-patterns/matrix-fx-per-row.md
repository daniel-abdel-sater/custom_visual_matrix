# §11.0i — fx per row on a **matrix** visual: the five pieces, and how to tell which one is missing
[date: 2026-09-22] [scope: PBI]

**Status**: confirmed working in Power BI Desktop, Ranked Bar Card v1.10.x (matrix mapping, `getFormattingModel()`, API 5.11). fx rules, gradients and field values all colour **per Axis row**. Earlier notes claiming matrix cannot receive rule output were wrong and have been removed.

**Context**: A visual whose `dataViewMappings` is `matrix` (rows = a Grouping role, values = measures) wants the lightning bolt on a colour picker to paint each row differently.

**The five pieces** — the four from §11.0d plus one that only matrix visuals need. Miss any one and the symptom is the same: *the fx dialog works, the rule saves, every row gets one colour.*

### 1. The picker says it accepts a rule, with a wildcard selector

```typescript
const FX_SELECTOR = { data: [{ dataViewWildcard: { matchingOption: 0 } }] } as unknown as powerbi.data.Selector;
// identical to dataViewWildcard.createDataViewWildcardSelector(InstancesAndTotals) — inline it to skip the dependency

new formattingSettings.ColorPicker({
    name: "color", displayName: "Bar colour", value: { value: "#5dd0f5" },
    instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule,   // = 3, not 2
    selector: FX_SELECTOR
});
```
Without the selector the rule is evaluated once for the whole visual.

### 2. The capability declares the rule, keyed to the **rows** role

```jsonc
"bars": { "properties": { "color": {
    "type": { "fill": { "solid": { "color": true } } },
    "rule": { "inputRole": "axis", "output": { "property": "color", "selector": ["axis"] } }
}}}
```
`inputRole` and `output.selector` are the **Grouping role bound to `matrix.rows`** — never a measure role. `output.property` is the property's own name. A single-role selector only; multi-role arrays are silently dropped.

### 3. Read the row node's `objects` — the node from the rows hierarchy

```typescript
const color = (node.objects?.[cardName]?.[propertyName] as { solid?: { color?: string } })?.solid?.color;
```
- `cardName` is the **capabilities object key**. For a `CompositeCard` that is the card's `name`, never a group's name (§11.0h): slots live under `extraFields.color1`, not `extra1.color1`.
- No `fill` wrapper: it is `.solid.color`, not `.fill.solid.color`.
- Take it from the **axis node you walked to** (`matrix.rows.root.children[…]`), not the values node, not `dv.metadata.objects`. For a parent of an expanded hierarchy, read the group's own node even when its cells come from the subtotal child.

### 4. Also read the synthetic value source (the "field value" route)

When the author picks *Format by → Field value*, Power BI can instead add a value source carrying the colour, tagged with `relatedObjects` — match on that, never on a name:

```typescript
const i = sources.findIndex(s => s.relatedObjects?.[cardName]?.[propertyName] !== undefined);
// then read node.values[leafOf(i)].value as the colour string
```

### 5. **Matrix only** — resolve the value index through the column leaves

`node.values` is keyed by the **leaf position in the columns hierarchy**, not by the index in `matrix.valueSources`. With no Legend they happen to match; with one they do not, and the fx column reads as `undefined` or lands on the wrong measure. Build the map once:

```typescript
function totalLeafByMeasure(matrix: DataViewMatrix, hasLegend: boolean): Map<number, number> {
    const result = new Map<number, number>();
    let position = 0;
    const walk = (node: DataViewMatrixNode, underTotal: boolean): void => {
        const kids = node.children ?? [];
        if (!kids.length) {
            if (!hasLegend || underTotal) result.set(node.levelSourceIndex ?? 0, position);
            position++;
            return;
        }
        for (const kid of kids) walk(kid, underTotal || !!kid.isSubtotal);
    };
    for (const top of matrix.columns?.root?.children ?? []) walk(top, !!top.isSubtotal);
    return result;
}
```

### And the two that make it *look* broken after it works

- **The render key**: whatever decides "nothing changed, skip the render" must include the resolved colours. If the key is built from values only, a rule edit renders stale until a page switch (§P2 / §P4). Stringifying the whole view model covers it.
- **High contrast**: `host.colorPalette.isHighContrast` must win over fx, or the palette looks ignored.

## Diagnostic order

Work down this list; each step tells you which piece is missing.

| Check | If it fails |
|---|---|
| Dump `JSON.stringify(node.objects)` for the first row after setting a rule | Empty on every row → piece 1 or 2 (selector / rule block). Populated → the reader is wrong: piece 3 (wrong node, wrong card name, `.fill.` in the path) |
| `sources.map(s => s.relatedObjects)` | A `relatedObjects` entry exists but you never read it → piece 4 |
| Colours land on the wrong measure, or vanish when a Legend is added | Piece 5 — you are indexing `node.values` by `valueSources` position |
| Colours are right in the view model but the screen does not change | The render key, not fx |
| `enumerateObjectInstances` never fires | Expected with `getFormattingModel()` (§11.0g) — it is not part of this protocol, do not try to revive it |

## What genuinely does not work

- Per-**series** identity from `for.in` + `group.by` on a categorical mapping: index-only identities, no fix, use a colour Measure role (§11.0).
- Anything relying on `enumerateObjectInstances()` in a visual that implements `getFormattingModel()` (§11.0g).

**Impact**: matrix visuals can have per-row conditional formatting on every colour — bar, labels, badge fills — with no colour measure and no extra well. Reference implementation: `Advanced Bar Chart/src/{settings,dataParser,model}.ts`, 19 rule blocks across five cards.
