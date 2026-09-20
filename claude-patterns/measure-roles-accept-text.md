# §2.11 — Measure roles must accept text: a measure can return a preformatted string
[date: 2026-09-20] [scope: PBI]

**Context**: A visual has a Measure role whose value it formats itself (a "% of total" role, a Detail chip, a KPI value). The parser converts the cell with `toNumber()` and the model formats the number with the column's format string.

**Problem**: The user bound a measure and the label rendered **empty**, which looks like the setting switched itself off. The measure was written with `FORMAT([Sales] / [Total], "0.0%")`, a very common way to build a "% of total", so the cell arrived as the string `"40.0%"`. `Number("40.0%")` is `NaN`, `toNumber` returned null, and the label became "".

**Root Cause**: A Measure role can carry text. DAX `FORMAT`, `CONVERT`, string concatenation and calculation-group formatting all return strings, and the field well accepts them.

**Solution**: Keep the raw cell next to the parsed number, and fall back to it when there is no number:
```typescript
const text = value !== null ? fmt(value)
    : typeof raw === "string" && raw.trim() !== "" ? raw.trim() : "";
```
A blank cell still shows nothing (that is data). Anything the model *computes* from the role (ranking, shares, bar length) still needs a number, so those simply stay absent for a text measure.

**Impact**: Removes a "your visual is broken" report for a measure the user considers perfectly normal. Check every Measure role that only displays its value; and while testing a numeric role, also try: a whole number with a percentage format string (`0.0%` multiplies by 100 — "4000 %"), a blank measure, and a text measure.
