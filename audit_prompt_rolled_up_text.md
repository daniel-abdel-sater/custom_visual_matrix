# Audit prompt — "Do I need the defensive text parser?"

Paste this verbatim into a Claude Code session for any PBI custom visual you want to audit.

---

You are auditing this Power BI custom visual for the **Rolled-Up Text bug** (global CLAUDE.md §P28).

## The bug in one sentence
When a **text** data role is bound from a **related table** (not the primary Row/Column dimension), PBI may roll up the value into `"A,A,A"` / `"A;B"` / `" A "` at the visual's grain. Strict equality `value === "expected"` then fails silently — color/animation/filter/group don't fire, but there's no error.

## Your task

1. **List every `"kind": "Grouping"` or `"GroupingOrMeasure"` dataRole** in `capabilities.json` (exclude pure Measure roles; numerics are safe).

2. **For each text role, find every place in TypeScript where the value is used.** Classify each usage:
   - **Display-only** (rendered as label, tooltip, search-matched with `.includes`) → SAFE. No fix needed.
   - **Exact-match lookup** (`val === "critical"`, `Map.get(val)`, `switch(val)`, key into an object, bucket key, filter like `p.status === userChoice`) → **AT RISK**. Needs normalization.

3. **Report a short table** per at-risk site:

   | File:line | Field | Lookup type | Fix |
   |---|---|---|---|
   | `src/x.ts:42` | `severity` | `switch(c.severity)` | wrap in `normalizeRolledUpText()` at parse time |

4. **Apply the fix**:
   - Add this helper near the top of the parser (dataParser.ts or equivalent):
     ```typescript
     function normalizeRolledUpText(raw: any): string {
       const s = raw == null ? "" : String(raw).trim();
       if (!s) return "";
       const parts = s.split(/[,;|]\s*/);
       return (parts.find(p => p.trim().length > 0) || s).trim();
     }
     ```
   - Call it on every at-risk text field **at parse time** (never at the comparison site).
   - Add a one-time console log so the author can diagnose cross-table bindings:
     ```typescript
     console.log("[Visual] <field> distinct:", [...new Set(data.map(d => d.<field>))],
                 "raw sample:", rawRows.slice(0, 5).map(r => r[fieldIdx]));
     ```

5. **Build and verify** with `pbiviz package` (zero new errors).

6. **Do NOT**:
   - Rewrite unrelated code.
   - Refactor the data parser beyond this fix.
   - Add the helper at comparison sites — always at parse time, so the rest of the code sees only canonical values.

## What's safe and you can skip

- Pure **numeric** measures (PBI rolls up numbers cleanly; `value + value` is always a number).
- **`selectionId`**-based equality — object identity, not text.
- Format-pane enum comparisons (`scaleMode === "auto"`) — these come from enum dropdowns, not data.
- Internal UI state (`panelState === "open"`, `currentMode === "ai"`) — not data fields.
- Fields bound from the SAME table as `rowCategory` / `colCategory` — no rollup happens at grain.

## Output format

Return:
- A **list of at-risk locations** (table above).
- The **code changes** you applied (or none if the visual is clean).
- If you also found **format-pane-bound numeric fields** that would benefit from `Number()` coercion, mention them but don't fix unless asked.
