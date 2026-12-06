# §2.15 — Blank numeric cells: `Number(null)` is 0, not NaN
[date: 2026-12-05] [scope: PBI]

**Context**: Cross-join / padding rows (§2.13), optional roles and blank measures all arrive as `null` in the dataView.

**Problem**: `Number(null) === 0` and `Number("") === 0`, so `isFinite` checks pass. Blank coordinates become real points at 0,0, blank values plot at 0, and a lookup keyed by name (Map, last wins) can silently pick the bogus row.

**Solution**: Parse nullable numeric cells with `v == null || v === "" ? NaN : Number(v)` and skip NaN. Use it for every numeric role read, not just the one that broke.

**Impact**: Symptom is usually far from the parser (camera zooms to Null Island, chart axis starts at 0, extra markers). Count parsed rows vs. expected first.
