# Advanced Bar Chart (Ranked Bar Card) — Project Knowledge

> Patterns folder: see claude-patterns/

## Quick Reference
- Stack: TypeScript + pbiviz, `powerbi-visuals-api` 5.11.1 (latest on npm as of 2026-09-18), `getFormattingModel()` + formattingmodel utils, LESS.
- DataView: **matrix** (user decision 2026-09-18). Rows = Axis, columns = Legend, values = measures. Grand total / subtotals via parent §2.10 (4 traps). FX via `node.objects` (KPI Hub pattern), highlight via `node.values[i].highlight`.
- Drillthrough scope (user-confirmed): bar → `withMatrixNode(rowNode)` = Axis only; legend segment → row + column node = Axis + Legend value; "Other" → no data-point drillthrough.
- Monetization: **Free** — no license/freemium code.
- Naming (user decision 2026-09-18): the secondary chip role is **"Detail"**, never "Delta". It takes ANY measure (growth %, orders, margin…) shown with its own format string; sign arrows + good/bad colours are optional settings.
- In scope (user-confirmed): Detail, Target, Tooltips, **two-way cross-filtering** (this visual filters/highlights others via selectionManager; others filter/highlight this one), **drillthrough** (native context menu via `selectionManager.showContextMenu`).
- v1.1 (user-approved mockup `mockup-v1.1-addons.html`, 2026-09-18): **Compare to** role (ANY measure, not only previous period: rank movement, outline, % change in Detail when Detail is empty), animated re-ranking, average line (toggle), Show all link, rank styles (11, medals + more icons), Gradient / Glow toggles, drill down on Axis. **Pareto marker rejected.**
- Grouped hierarchy display (user request 2026-09-19, after confirming expand-all works in Desktop): an expanded Axis shows each parent with its own bar + labels and its children indented below (like a matrix compact layout). Category → Hierarchy display = Grouped (default) / Flat; Format → Levels shows / hides Bar, Category label, Value, Percent, Detail per level (5 static groups). Parent values = Power BI's per-group subtotal node. Ranking, Top N and scale are per level / per group. See L8.
- Legend rule (user decision): a feature that stops making sense with a Legend stays visible but **disabled** with the reason "Remove Legend to enable the feature." (100 % stacked: "Switch Legend → Stack mode to Stacked to enable the feature."). Never hide it.
- Detail sign indicator = the shared indicator library (37 sets: 25 glyph + 11 animated SVG + None). TS port to copy: `../Rich KPI Card/src/visual.ts` (`ARROW_GLYPHS`, `SVG_ARROW_ICONS`) + `settings.ts` (`ARROW_STYLE_ITEMS`). Source of truth: `~/.claude/skills/danbi-pbi-global-theme/scripts/card_system.py` §A.4 (keyframes) + §B (sets).
- FX (Phase 3, dataParser `fxOf`): capability property with a `rule` block (`inputRole`/`output.selector` = axis role) + ConstantOrRule picker with a `dataViewWildcard` selector. Per-row colours are read from BOTH possible matrix routes: the row node's `objects` (§11.0d) and a synthetic value source matched by `relatedObjects` (§11.0b analogue). Microsoft's docs say matrix FX is unsupported, so which route Power BI actually uses is still to be confirmed in Desktop; if neither arrives, fall back to a colour Measure role (Mode 0).
- Source spec: Claude Design project `34904ad7-ac7e-41f4-a557-dbcf1e332419`, file `Ranked Bar Visual - Spec.dc.html`.
- Design reference: `mockup-full-visual.html` (everything implemented, PBI-like frame) + `mockup-ranked-bar.html` (design cards + variants). Project root, not shipped.
- Build: `npx pbiviz package` (the `pwsh` cert error is harmless). Check first: `npx tsc --noEmit -p .` and `npx eslint src`. Tooling: pbiviz 7.2.1, formattingmodel 7.1.0 (slices must be `new X({...})`), ESLint 9 + eslint-plugin-powerbi-visuals.
- formattingutils is pinned to ~6.1.2 on purpose (7.0.0 fails `pbiviz package`, see L1). Always run a full package after dependency changes.
- Status (2026-09-21): **v1.5.2.0** — feature-complete since 1.5.1.0 (user: "this visual is done"); 1.5.2.0 adds the Title / Subtitle / Footer colour pickers the owner asked for. Released on GitHub: https://github.com/daniel-abdel-sater/ranked-bar-chart- (one .pbiviz + README + USER_GUIDE + PRIVACY_POLICY; swap the file and bump the 3 README version mentions on each release). marketing/walkthrough.html is the 2:25 feature video (record it for LinkedIn). npm audit, eslint, tsc and the pbiviz certification audit are clean; the Node suites pass (scratchpad harnesses: compile `src/settings.ts` + `src/renderer.ts` with a `tsconfig.test.json` into the scratchpad, drop `{"type":"module"}` there, and run node with a resolve hook that appends `.js` to relative imports and resolves bare specifiers from the project node_modules — the formattingmodel lib ships extensionless ESM imports). Confirmed in Desktop: expand-all path labels. Still to confirm: fx delivery on matrix, per-member legend colours, drill-mode click + cross-filter from expanded rows (L7), Grouped parent values from subtotal nodes (L8); plus the manual AppSource test pass and listing assets.

## Lesson Index
<!-- Always read this table. Open claude-patterns/[file] only for matching rows. -->
| ID | Topic | File | Relevant when... |
|----|-------|------|-----------------|
| L1 | formattingutils 7.0.0 breaks `pbiviz package` → pinned ~6.1.2 (shared lesson) | ../claude-patterns/formattingutils-7-breaks-package.md | Upgrading any powerbi-visuals-utils-* package |
| L2 | npm audit clean via `overrides: { uuid: "^11.1.1" }` (shared lesson) | ../claude-patterns/npm-audit-pbiviz-uuid.md | Upgrading powerbi-visuals-tools or before certification |
| L3 | Token templates: own-property lookup (shared lesson) | ../claude-patterns/token-templates-own-property.md | Adding tokens to title / subtitle / footer |
| L4 | Lazy selection ids + tooltips for 10k rows (shared lesson) | ../claude-patterns/lazy-ids-and-tooltips.md | Anything that adds per-row work to update() |
| L5 | FLIP re-rank animation only on view-model change (shared lesson §P38) | ../claude-patterns/animate-on-view-model-change.md | Touching renderCard animation, the render key or bar width styles |
| L6 | Show all: view state gated by its control (shared lesson §P39) | ../claude-patterns/view-state-reset-with-control.md | Changing Top N / Show all behaviour or adding another in-visual toggle |
| L7 | Drill down on a matrix Axis: leaves, path keys, withMatrixNode chain | claude-patterns/matrix-drill-down-leaves.md | Parser row walk, selection ids, Axis sort or anything with an Axis hierarchy |
| L8 | Grouped hierarchy display: group rows from subtotal nodes, per-sibling arrange, per-level scale | claude-patterns/grouped-hierarchy-display.md | Anything touching Grouped / Flat display, Levels card, per-level scale or indent |
| L9 | Variable-count settings = static CompositeCard groups (shared lesson §3.8) | ../claude-patterns/variable-count-settings-static-groups.md | Adding per-level / per-slot format settings |
| L10 | Measure roles must accept text measures (shared lesson §2.11) | ../claude-patterns/measure-roles-accept-text.md | A bound measure shows nothing; any role the visual only displays |
