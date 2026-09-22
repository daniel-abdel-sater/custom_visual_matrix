## 11.0 FX Conditional Formatting Silently Fails for withSeries / Inner-Grain Identities (CRITICAL)
[retry-lesson] [date: 2026-04-20]

**Context**: A categorical dataview using `for.in` + `group.by` (separated identity axes). Per-data-point identity for the inner grain is built with `.withCategory(cats, i).withSeries(values, grp).createSelectionId()`. FX Mode 2/3 is wired up per the `SampleBarChart` pattern — `dataViewWildcard` + `altConstantSelector`, `instanceKind: ConstantOrRule`, Container/ContainerItem pickers.

**Problem**: FX lightning-bolt displays. Rule editor accepts measures/rules. No error. But nothing persists — `dv.metadata.objects` shows no `$instances`, per-row `col.objects?.[i]?.[card]?.[prop]` is undefined everywhere, visual renders fallback color forever.

**Root cause**: PBI exposes series identity as `{ identityIndex: N }` (index-based pointer into `valueGroups`), NOT a resolvable `DataViewScopeIdentity` with an expression. The FX rule resolver requires a full identity expression to key per-instance storage. With only an index, it cannot map evaluated output back to `cat.values[i].objects[j]` — output silently dropped. Inspecting `grp.identity` directly confirms shape is `{ identityIndex: N }`. Confirmed in PBI Desktop + Service as of API 5.x.

**No code-side fix exists.** Platform limitation. Mode 2 `altConstantSelector` and Mode 3 raw `altConstantValueSelector` fail identically — same resolver.

**Solution — Mode 0 (data role)**:
1. Add a `Measure` data role in `capabilities.json` (e.g., `sliceColor`)
2. Bind inside `values.group.select` — PBI evaluates at (category × series) natively
3. Read in `parseDataView` via `grp.values.find(v => v.source.roles?.["X"]).values[i]`
4. Include measure values in Data Hash Gate (P4) for live updates
5. Author writes DAX `SWITCH(...)` as the color measure — that DAX IS the conditional rule

**Keep FX for category-only identities** (`withCategory(cats, i)` alone) — those produce proper `DataViewScopeIdentity` and work correctly.

**Diagnostic signature**:
- FX editor visibly works in format pane
- `selectionId.getSelector()` returns `{ data: [{ identityIndex: N }] }` (bad) vs `{ data: [{ identity: ..., kind: 1 }] }` (good)
- `readRowColor(dv, i, card, prop)` returns `null` for every row after user sets a rule
- No `$instances` key under `dv.metadata.objects.<card>`

**First attempts that failed**:
- `selector: ["category", "tableCategory"]` on capability rule → multi-role selectors silently invalid
- `selector: ["tableCategory"]` single-role → FX engine still dropped output because per-series identity was index-only
- Building altConstantSelector from `withSeries(...).createSelectionId().getSelector()` → selector shape is `{identityIndex:N}`, engine can't persist to it

**What finally worked**: Abandon FX entirely for per-segment scope. Add `sliceColor` Measure data role. User binds their DAX color measure directly. Zero FX plumbing, works reliably.

**Impact**: Any visual with `for.in` + `group.by` needing per-segment/per-slice/per-bubble color must use a Measure data role, NOT FX. Applies to: multi-gauge with inner table pills, sliced pie/bubble charts, grouped bar per-bar override, heatmap cell color, any sliced chart built on category+series dataviews.

**Sources**: MultiGaugeVisual per-slice pie/bubble color, 2026-04-20. Skills updated: `PBI-add-fx-conditional-formatting-segmented`, `add-fx-conditional-formatting`.
