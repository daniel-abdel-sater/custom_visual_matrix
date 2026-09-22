## 11.0e applyJsonFilter Requires Native Typed Values, Never Stringified (CRITICAL)
[retry-lesson] [date: 2026-04-28]

**Context**: A custom visual uses `host.applyJsonFilter` with `IBasicFilter` to cross-filter sibling visuals. The visual stores user-facing display values as **strings** (for rendering, comparison, persistence) and naively passes them as the filter's `values[]`.

**Problem**: filter silently no-ops for non-text columns (integer, decimal, date, boolean). Text columns work. The filter object is structurally valid; PBI's filter engine just won't match strings against non-string column types. No error, no warning, just nothing happens.

**Symptom signature**:
- Cross-filter to other visuals works when bound field is text (`"completed"` matches `"completed"` ✓).
- Cross-filter is a no-op when bound field is numeric / date / bool (`["1"]` ≠ `Day=1<int>` ✗).
- The visual's own internal cascade still works (because its cascade compares stringified values on both sides, not the typed value the filter engine sees).

**Root cause**: `cat.values[]` arrives **pre-typed** by PBI (`number | Date | string | boolean | null`). If the visual stringifies for display (`String(v)`) and uses that string in the filter, the type info is lost. PBI's matcher does strict type compare.

**Solution**: round-trip through `cat.values[idx]` to get the column's native entry before sending.

```typescript
const idx = (cat.values as powerbi.PrimitiveValue[]).findIndex(v =>
    (v == null ? "(blank)" : String(v)) === selectedValueDisplay);
if (idx < 0) return null;
const rawValue = cat.values[idx];   // native: number / Date / string / boolean
return {
    $schema: "http://powerbi.com/product/schema#basic",
    target: { table, column },
    operator: "In",
    values: [rawValue],              // typed — NOT stringified
    filterType: 1
};
```

**Diagnostic**: log `value=${v}<${typeof v}>` in the filter builder. If you see `<string>` for a column you know is integer/date, that's the bug.

**Generalized rule**: `cat.values` arrives typed. The display layer can stringify for rendering and comparison, but anything handed back to PBI's data engine — `applyJsonFilter` values, persisted-property typed values, expression scopes — **must** carry the native type. The same caveat applies to bound role measures whose output types feed downstream code.

**Sources**: Toggle Button Year + Month + Day cross-filter, 2026-04-28. Text fields filtered fine; integer Year/Day silently no-op'd until the round-trip-via-cat-values fix.
