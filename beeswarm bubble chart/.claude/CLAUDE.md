# Beeswarm Chart — Project Knowledge

> Full pattern details: see CLAUDE-PATTERNS.md

## Quick Reference

- **Stack**: Power BI custom visual — TypeScript + pbiviz + LESS, API 5.11.0, matrix dataView mapping (all categorical fields `Grouping` kind).
- **Build**: `npx pbiviz package` → `dist/Beeswarm Chart.pbiviz`. The `pwsh` cert warning is harmless. Always reimport into PBI Desktop after every build (cached installs preserve old behavior).
- **Authoritative parent**: `../CLAUDE.md` (PBI knowledge base + 32 patterns). Read first for any architectural decision; this file holds Beeswarm-Chart–specific lessons only.
- **Critical constraints**:
  - Matrix walker MUST be level-index-aware — yCategory is optional, hardcoded descent breaks (L5).
  - Format strings flow everywhere via `fmtVal(rawValue, format)` — never `String(value)` at a display site (L10).
  - `DEV_BYPASS` in `src/license.ts` must stay `false` in committed code (AppSource cert scans for committed bypasses).
  - No in-visual debug overlay — `DEBUG = false` in `src/debug.ts`; do not reintroduce a gated overlay (L11).
  - Per-instance state for managers (e.g. `LegendColorsManager._indexMap`) — never module-level (L6).
  - Dark mode default ON; format-pane defaults auto-flip only when value still equals the light default (L7).
  - Legend ↔ FX mutual exclusion on bubble color: legend bound → FX picker hidden AND parser must null out FX-resolved color (L2). UI-hide alone is insufficient — the FX engine ignores UI visibility.
  - Freemium gate uses three thresholds (Y cat ≤ 3, plotted ≤ 20, legend ≤ 2) — diverges from the single-threshold skill template (L8). A valid `license.licenseKey` lifts all three (L5).

## Lesson Index

| ID | Topic | Relevant when... |
|----|-------|-----------------|
| — | Design rules — Legend ↔ FX mutual exclusion on bubble color | Touching bubble color logic / legend-vs-FX picker visibility |
| L1 | Three-Tier Render Pipeline | Adding rendering features or diagnosing "have to switch pages for changes to take effect" |
| L2 | FX rule on default-color slice keeps evaluating even when legend is bound [retry] | Touching bubble color logic / legend-vs-FX precedence |
| L3 | Legend role must be `kind: Measure` in `for.in + group.by` mappings [retry] [SUPERSEDED 2026-05-05] | Historical only — superseded by matrix migration in L4 |
| L4 | Migrated to matrix dataView mapping [retry] | Designing any new categorical visual with ≥ 2 dimensions |
| L5 | License key unlock (`license.licenseKey`, `BS-` keys, hash list) — recipe in parent §P43 | Touching `src/license.ts` / `applyLicenseGate()`, or issuing a key |
| L6 | Theme mode (dark / light / transparent, legacy darkMode) + X tick spacing (parent §P44) | Touching theme classes, `resolveThemeMode`, or value-axis ticks |
