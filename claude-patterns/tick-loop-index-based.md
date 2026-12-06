# §P46 — [PBI] Axis tick loops: iterate by index with a cap, never `v += step`
[date: 2026-12-06] [scope: PBI]

**Context**: DanBI Dumbbell number axis, built with §P44's niceStep. A background security review flagged the loop `for (let v = first; v <= hi; v += step)`.

**Problem**: With huge values and a small span (e.g. 1e20 to 1e20 + 1000), `v + step === v` in floating point, so the loop never ends and the visual hangs the report page. Float accumulation also gives labels like `0.30000000000000004`.

**Solution**: Compute the count first and step by index:
```ts
const first = Math.ceil(lo / step);
const count = Math.min(200, Math.floor(hi / step + 1e-9) - first + 1);
const decimals = Math.max(0, -Math.floor(Math.log10(step)));
for (let k = 0; k < count; k++) {
    const v = Number(((first + k) * step).toFixed(Math.min(20, decimals)));
}
```
Cap any date-tick loop the same way (a user-forced "Week" over a 50-year span is 2 600 ticks).

**Check**: a unit test with domain `[1e20, 1e20 + 1000]` must return. `Dumbbell/test/dumbbell.test.ts` has one.

**Impact**: Any visual that generates ticks or grid lines in a loop. Grep for `+= step`.
