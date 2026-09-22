## P28. Defensive Text Normalization for Cross-Table Rolled-Up Fields
**Category**: Data Parsing
**Date**: 2026-04-19
**Source**: HeatMap visual (severity field bound from related `tasks` table)

**Context**: A PBI visual binds a categorical text field (severity label, status code, region name, animation name) that lives in a different table than the Row/Column dimensions. At the visual's grain, multiple source rows roll up into one cell and PBI aggregates the text.

**Problem**: Lookup against a known set of values (e.g. `"critical"`, `"warning"`, `"Red Alert"`) silently fails — no color/animation/preset matches — even though the data visibly contains the expected values.

**Root cause**: PBI's default text aggregation is inconsistent. Depending on the column type (calculated column vs measure), relationship direction, and summarization setting, the rolled-up value can arrive as:
- `" critical "` (leading/trailing whitespace)
- `"critical,critical,critical"` (comma-joined duplicates)
- `"critical;warning"` (semicolon-joined distinct values)
- `"Red Alert | Red Alert"` (pipe-joined)
- Empty string when nothing matches

Strict `value === "critical"` misses all of the above.

**Solution**: Normalize at parse time with an **all-identical** guard. Only collapse delimited parts when they are ALL the same value (the PBI rollup signature). Canonical implementation lives in the **/GENERIC:PBI-RolledUpText-Audit** skill.

```typescript
function normalizeRolledUpText(raw: any): string {
  const s = raw == null ? "" : String(raw).trim();
  if(!s) return "";
  const parts = s.split(/[,;|]\s*/).map(p => p.trim()).filter(p => p.length > 0);
  if(parts.length <= 1) return s;
  const allSame = parts.every(p => p === parts[0]);
  return allSame ? parts[0] : s;
}
// "Active,Active,Active" → "Active"     (rollup — collapsed)
// "Acme, Inc."           → "Acme, Inc." (real comma — preserved)
// "A;B"                  → "A;B"        (mixed values — visual displays composite)
```

**DO NOT use the aggressive version** `return (parts.find(p => p.trim().length > 0) || s).trim();` — it corrupts legitimate `"Acme, Inc." → "Acme"`. The all-identical check is safe because PBI rollups always produce N copies of the same value.

Apply at the parser layer (never at comparison sites) so the rest of the visual sees only canonical values.

**Also**: log distinct observed values at parse time so authors can diagnose mismatches quickly:
```typescript
console.log("[Visual] <field> distinct values:", [...valueSet], "raw sample:", rawSample.slice(0,5));
```

**Better long-term fix** (recommend to authors): make the field a **DAX measure**, not a calculated column. A measure evaluates once per visual cell and returns a single scalar — no aggregation ambiguity. The parser normalization stays as a safety net.

**Impact**: Unlocks related-table bindings for any visual that matches text against known sets (severity, status, category, animation, region). Without this the visual appears broken whenever the author binds cross-table, even though the data is correct.

---

## P29. Slot-Based Pattern Cross-Wiring: Format Pane and Render Must Read Same Slot Index
**Category**: Format Pane / State
**Date**: 2026-04-20
**Source**: HeatMap visual (severity slot assignment from related table)
**Tag**: [retry-lesson]

**Context**: A slot-based format pane card (§3.5 pattern — fixed `s0_*`...`s19_*` properties with a persisted `indexMap` JSON mapping name → slot index) has two consumers:
1. UI reveal: which slots to show and how to label them in the format pane
2. Render path: for each observed name, look up its slot's color/anim/speed

**Problem**: Configuring a severity in the format pane has no effect on the rendered cells — UI controls appear to work, user picks a color, but cells stay at their default. Binding the same field from the primary table may "work" by coincidence; rebinding from a related table exposes the bug.

**Root cause**: The UI reveal used **positional iteration** over observed names: `names.forEach((name, i) => reveal slot[i])`. This works only when the observed names map to sequential slot indices starting at 0 — true on first binding (indexMap builds 0,1,2…) but false once the indexMap has accumulated assignments across sessions. If `indexMap["Red Alert"] = 5` and current data has `names = ["Red Alert"]`, the UI reveals `slot[0]` labeled "Red Alert" while the renderer reads `slot[5]`. Writes land on the wrong slot; reads return defaults.

**First attempt (wrong)**: Assumed the normalizer (§P28) was the culprit because the bug surfaced after changing severity bindings. Spent a cycle tightening the normalizer's edge cases. Diagnostic logging revealed the normalizer was fine — preset map had the right entries, cells had the right `cell.severity` strings — but the slot values themselves were untouched defaults.

**Why it fooled early testing**: On a fresh visual, indexMap builds in insertion order matching observed order, so `i === indexMap[name]` for every name. Tests pass. The mismatch only appears after:
- Other severities configured in a prior session persisted into indexMap
- Current data's severity list is a SUBSET (or reorder) of previously-seen names
- The persisted indexMap's slot indices no longer match the current array's positional indices

The eye also lies: when you change a color picker and "some cells light up", confirmation bias says "works". The cells that lit up were a different severity than the one labeled. Only side-by-side with a distinct severity name does the mismatch show.

**Solution**: Pass the full `{ name, slotIdx }` tuple (or pass the indexMap directly) to every consumer. Never reconstruct slot index from positional iteration.

```typescript
// WRONG
configureSlots(names: string[]) {
  names.forEach((name, i) => reveal(this.slots[i]));
}

// CORRECT
configureSlots(assignments: { name: string; slotIdx: number }[]) {
  assignments.forEach(({ name, slotIdx }) => reveal(this.slots[slotIdx]));
}

// Caller derives from indexMap:
const assignments = names
  .filter(n => indexMap[n] !== undefined)
  .map(n => ({ name: n, slotIdx: indexMap[n] }))
  .sort((a, b) => a.slotIdx - b.slotIdx);
```

**Impact**: Any visual using the §3.5 slot pattern is at risk. The symptom is silent — no errors, format pane looks right, cells just don't honor configured values. Update the §3.5 pattern docs to spell out this constraint explicitly.

**Generalized rule**: Whenever UI and render paths share a name↔index mapping, **pass the mapping through**. Never let one path iterate positionally while the other looks up by name — the two paths must read from the same source of truth.
