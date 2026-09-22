# L9 — [PBI] [retry] CompositeCard objectName = card name, not group name — breaks readRowColor for per-row FX
[retry-lesson] [date: 2026-05-17]

**Context**: Adding per-row FX (conditional formatting) to a `FormattingSettingsCompositeCard` property. The property lives inside a named `Group` within the card. `readRowColor()` is used to read PBI's per-row FX output from `cat.objects[i]`.

**Problem**: `readRowColor(dv, rowIdx, "tableSettings", "rowGlowColor")` always returned `null`. Debug showed `cat.objects[i]` was `undefined` at first, then after fixing the selector it became populated — but still returned `null`.

**Root Cause**: In a `FormattingSettingsCompositeCard`, the `objectName` written into every property's descriptor — and used by PBI when writing per-row FX output into `cat.objects[i]` — is the **card's `name` property**, NOT the group's name. The group name is display-only.

So for:
```typescript
class TableCard extends FormattingSettingsCompositeCard {
    name = "table";
    groups = [
        group("tableSettings", "Table Settings", [this.rowGlowColor, ...]),
    ]
}
```

PBI writes FX output to `cat.objects[i]["table"]["rowGlowColor"]`, not `cat.objects[i]["tableSettings"]["rowGlowColor"]`.

**What worked**:
```typescript
// WRONG — group name
readRowColor(dv, firstRow, "tableSettings", "rowGlowColor")

// CORRECT — card name
readRowColor(dv, firstRow, "table", "rowGlowColor")
```

The `objectName` passed to `readRowColor()` must always match the capabilities.json object key (which equals the card's `name`), not the group's display name.

**Rule**: When using `readRowColor()` (or any manual `cat.objects[i][objectName]` lookup) on a `CompositeCard` property, always use the **card's `name`** as the objectName. Cross-check against the capabilities.json object key — they must match.
