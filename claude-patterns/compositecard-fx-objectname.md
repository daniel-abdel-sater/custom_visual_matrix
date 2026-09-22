# [PBI] [retry] CompositeCard objectName = card name, not group name — breaks per-row FX readback
[retry-lesson] [date: 2026-05-17] [scope: PBI]

**Context**: Adding per-row FX to a property inside a named `Group` of a `FormattingSettingsCompositeCard`. Reading PBI's FX output via `readRowColor(dv, rowIdx, objectName, propertyName)` or any manual `cat.objects[i][objectName]` lookup.

**Problem**: `readRowColor()` returns `null` even after the wildcard selector and capabilities `rule.output` are correctly set. `cat.objects[i]` is populated but the lookup always misses.

**Root Cause**: In a `FormattingSettingsCompositeCard`, the `objectName` in every property descriptor — and the key PBI uses when writing per-row FX output into `cat.objects[i]` — is the **card's `name` property**, not the group's name. Group names are display-only.

```typescript
class TableCard extends FormattingSettingsCompositeCard {
    name = "table";  // ← this is the objectName
    groups = [
        group("tableSettings", "Table Settings", [this.rowGlowColor]),
        //     ^^^^^^^^^^^^^ display only — NOT the objectName
    ]
}
```

PBI writes FX output to `cat.objects[i]["table"]["rowGlowColor"]`.

**Fix**:
```typescript
// WRONG — group name
readRowColor(dv, rowIdx, "tableSettings", "rowGlowColor")

// CORRECT — card name = capabilities object key
readRowColor(dv, rowIdx, "table", "rowGlowColor")
```

**Rule**: The `objectName` in `readRowColor()` must always equal the card's `name` property, which also equals the top-level capabilities.json object key. Verify: `capabilities.json → objects → "<objectName>" → properties → "<propertyName>"` must exist.

**Also applies to**: `dv.metadata.objects[objectName]`, `persistProperties` calls — any place where you manually key into dataview objects by name.
