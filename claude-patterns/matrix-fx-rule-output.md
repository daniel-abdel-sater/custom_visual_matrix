# §11.0i — A matrix dataViewMapping never receives fx rule output: colour by measure
[date: 2026-09-22] [scope: PBI]

**Context**: Ranked Bar Card (matrix mapping, `getFormattingModel()`) shipped five colour pickers with the fx lightning bolt: bar, category label, value, percent and detail. The author set an fx rule on Bar colour and every bar came out the same colour.

**Problem**: The whole four-piece protocol (§11.0d) was in place and correct — `instanceKind: ConstantOrRule`, a capability `rule` block (`inputRole`/`output.selector` = the axis role), a `dataViewWildcard` selector byte-identical to `dataViewWildcard.createDataViewWildcardSelector()`, and a reader covering **both** delivery routes (`node.objects[card][prop].solid.color` and a synthetic value source matched by `relatedObjects`). The fx dialog worked and the rule persisted. Nothing ever arrived in the data view.

**Root Cause**: Rule output is only delivered for a **categorical** data view mapping. A matrix mapping gets no per-node `objects` and no synthetic rule column, so the visual can never see the evaluated colour — it keeps the constant and paints every row with it. The same wall was hit from the other side in §11.0g: with `getFormattingModel()`, `enumerateObjectInstances()` is never called either, so there is no second route back. Three independent confirmations in-house: §11.0g (Rich KPI Card, matrix), the `generic-pbi-add-fx-segmented` skill ("DataView mapping must be `categorical` (not `table`, not `matrix`)"), and this visual in Desktop.

**Solution**: Colour from a **Measure role** returning a colour string, and remove the lightning bolt so the pane stops promising what the platform cannot deliver.
1. Role `{"name": "colorBy", "kind": "Measure"}` with `"colorBy": {"max": 4}` in the mapping conditions and `{"for": {"in": "colorBy"}}` in `matrix.values.select` — the repeatable-role shape (see the Extra fields lesson).
2. A `CompositeCard` with one **static** group per slot (§3.8) whose only slice is **Applies to** — which part of the row this measure paints (bar / category / value / percent / detail).
3. In the model, overlay the measure colours on whatever `objects` did deliver: `{...row.fx}` then `out[target[i]] = String(cell).trim()` when non-empty. A blank cell leaves that row at its card colour, which makes "colour only the rows that matter" free.
4. Delete `instanceKind` and the capability `rule` blocks; keep the reader (it costs nothing and still catches anything the host sends).

DAX the author writes instead of a rule:
```dax
Bar Colour = IF([Total Sales Amount] >= [Sales Target], "#56C28A", "#E25C5C")
```

**Impact**: Per-row colour that actually works on matrix visuals, with the same expressiveness as rules (thresholds, palette lookups, any CSS colour name). Before spending hours on an fx protocol, check the mapping: **categorical → fx can work; table → per-slot only (§11.0b); matrix → measure role, always.** Say so in the user guide too: a missing lightning bolt looks like a gap unless the alternative is documented.
