# Audit prompt \u2014 "Do I need the defensive text parser?"

If the target session has the **/GENERIC:PBI-RolledUpText-Audit** skill available, just run:

```
/GENERIC:PBI-RolledUpText-Audit
```

It will scan `capabilities.json`, classify every text-role usage, report at-risk sites, and apply the fix. That skill is the canonical source.

---

## If the session does NOT have that skill

Paste the prompt below verbatim.

---

You are auditing this Power BI custom visual for the **Rolled-Up Text bug**.

## The bug in one sentence
When a **text** data role is bound from a **related table** (not the primary Row/Column dimension), PBI may roll up the value into `"A,A,A"` / `"A;B"` / `" A "` at the visual's grain. Strict equality `value === "expected"` then fails silently \u2014 color/animation/filter/group don't fire, but there's no error.

## Your task

1. **List every `"kind": "Grouping"` or `"GroupingOrMeasure"` text role** in `capabilities.json`. Exclude numeric measures, pure date axes, and pure identity fields from the primary row dimension.

2. **For each text role, classify every TypeScript usage**:
   - **Display-only** (innerHTML/textContent/tooltip, `.includes()` search, length check) \u2192 SAFE.
   - **Exact-match / key-based** (`val === "X"`, `map.get(val)`, `obj[val]`, `switch(val)`, bucket key, CSS value injection of hex, URL parameter) \u2192 **AT RISK**.
   - **Ambiguous** (`.startsWith`, `["A","B"].includes(val)`) \u2192 err on the side of fixing.

3. **Report the at-risk table** (pause for approval before changing code):

   | File:line | Field | Lookup type | Fix |
   |---|---|---|---|
   | `src/x.ts:42` | `severity` | `switch(c.severity)` | wrap in `normalizeRolledUpText()` at parse time |

4. **Apply the fix at the parse-time chokepoint** (never at comparison sites):

   ```typescript
   // SAFE: only collapses when ALL delimited parts are identical (the PBI rollup signature).
   // "Active,Active,Active" \u2192 "Active"     (collapsed)
   // "Acme, Inc."           \u2192 "Acme, Inc." (preserved \u2014 real comma)
   // "A;B"                  \u2192 "A;B"        (preserved \u2014 genuinely mixed)
   // "Active"               \u2192 "Active"     (unchanged)
   function normalizeRolledUpText(raw: any): string {
     const s = raw == null ? "" : String(raw).trim();
     if (!s) return "";
     const parts = s.split(/[,;|]\s*/).map(p => p.trim()).filter(p => p.length > 0);
     if (parts.length <= 1) return s;
     const allSame = parts.every(p => p === parts[0]);
     return allSame ? parts[0] : s;
   }
   ```

   **DO NOT use the aggressive variant** `return parts.find(p => p.trim().length > 0) || s;` \u2014 it corrupts `"Acme, Inc." \u2192 "Acme"`.

5. **Add a one-time diagnostic log** at the end of the parse function, gated on a session flag and on detection of delimiters in the raw sample:

   ```typescript
   if (!this._rolledUpTextCheckDone && data.length > 0) {
     this._rolledUpTextCheckDone = true;
     const rawSample = rows.slice(0, 5).map(r => String(r[fieldIdx] ?? ""));
     if (rawSample.some(s => /[,;|]/.test(s))) {
       console.log("[Visual] rolled-up text detected:",
         [...new Set(data.map(d => d.<field>))], "raw:", rawSample);
     }
   }
   ```

6. **Build and verify** with `pbiviz package` \u2014 zero new errors.

## Don't touch

- Numeric measures (rollup is clean in DAX)
- `selectionId`-based equality (object identity)
- Format-pane enum comparisons (`scaleMode === "auto"`)
- Internal UI state (`panelState === "open"`)
- Fields bound from the SAME table as the primary Row dimension (no rollup)

## Output

- List of at-risk locations (table)
- Code changes applied (or "none \u2014 visual is clean")
- Any ambiguous sites you flagged but didn't fix
