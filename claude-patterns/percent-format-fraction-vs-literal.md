# P40 — Percent format strings: fraction vs literal suffix
[date: 2026-09-22] [scope: PBI]

**Context**: Any PBI visual that needs to know "is this measure a percentage?" — to draw a
gauge/ring/arc, pick an axis domain, decide a 0-100 scale, or choose a default format.

**Problem**: The value alone cannot answer it. `0.62` and `62` are both plausible
percentages and the correct rendering differs by 100x. Sniffing `value <= 1` misclassifies
every real KPI that sits under 1%, and misclassifies `0.62` as a count.

**Root Cause**: The signal lives in `col.format`, not in the data — but not every `%` in a
format string means the same thing:
- `0%`, `0.00%`, `#,0.0%` — PBI's **native** percent. The column stores a **fraction**
  (`0.62`) and PBI multiplies by 100 at display time.
- `0"%"`, `0'%'`, `0\%` — the `%` is a **literal suffix**. The column already stores `62`.

Treating all `%` as native gives `6200%`. Treating all `%` as literal gives `0.62%`.

**Solution**: Walk the format string tracking quote and escape state, and classify each `%`:

```ts
export function detectPercentFormat(col) {
    const fmt = (col?.format ?? "").trim();
    if (!fmt.includes("%")) return { isPercent: false, valueIsFraction: false };
    let bare = false, literal = false, quote = null;
    for (let i = 0; i < fmt.length; i++) {
        const ch = fmt[i];
        if (ch === "\\") { if (fmt[i+1] === "%") literal = true; i++; continue; }
        if (quote) { if (ch === quote) quote = null; else if (ch === "%") literal = true; continue; }
        if (ch === '"' || ch === "'") { quote = ch; continue; }
        if (ch === "%") bare = true;
    }
    if (bare)    return { isPercent: true,  valueIsFraction: true  };
    if (literal) return { isPercent: true,  valueIsFraction: false };
    return { isPercent: false, valueIsFraction: false };
}
```

Then normalise once at parse time to a single 0-100 field the renderer can trust:
`pct = valueIsFraction ? raw * 100 : raw`.

**Impact**: Removes a whole class of "my gauge shows 6200%" bugs. Note this is orthogonal
to `buildFormatter` — the formatter still owns the *display string*; this owns the *scale*.
Set it in **every** parse path the visual has (categorical and table/matrix are separate
code paths in most visuals, and missing one produces a bug that only appears for some
field-well combinations).

**Arc companion**: `stroke-dashoffset = C * (1 - pct/100)` with pct clamped 0-100. Clamping
matters at exactly 100% — a round `stroke-linecap` leaves a visible hairline gap unless the
offset is exactly 0. Clamp the arc, not the label: `150%` should read `150%` on a full ring.
