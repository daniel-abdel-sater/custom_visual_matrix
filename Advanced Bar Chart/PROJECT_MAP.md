# Advanced Bar Chart (Ranked Bar Card) — Project Map

## What this is
Power BI custom visual "Ranked Bar Card": sorted horizontal bars with value, % of total, Detail chip (any measure + indicator library), target tick, Top N + Other, legend segments, two-way cross-filtering and drillthrough. It replaces the helper-DAX "phantom bar" pattern. Free visual.

## Key files
- capabilities.json — 11 data roles, matrix mapping (rows = axis, columns = legend), format objects, subtotals block, interaction flags, suppressDefaultTitle
- src/visual.ts — lifecycle: settings → CSS vars (always) → parse → view model → render gated by a key of everything drawn; persists matrix subtotal switches; hides format cards with no data; selection (withMatrixNode ids, Other = union), context menu / drillthrough, keyboard, tooltips, high contrast
- src/settings.ts — format cards, theme colour tokens (THEMES = the only source of default colours), readSettings() → plain Settings snapshot
- src/dataParser.ts — matrix → rows + grand total; row totals from the column-subtotal leaf when a Legend is bound
- src/model.ts — pure view model: rank, Top N + Other, sort, % base, scale (negatives), Detail state, colours, tokens
- src/renderer.ts — DOM only (no innerHTML): card, landing, messages; applyStyle() sets --rb-* vars
- src/format.ts — valueFormatter wrappers, axis type detection + natural sort
- src/indicators.ts — 37-set indicator library (glyph + animated SVG via DOMParser)
- style/visual.less — layout + indicator keyframes; all colours/sizes from --rb-* vars
- mockup-full-visual.html / mockup-ranked-bar.html — approved design references (not shipped)

## Architecture
Matrix dataView → parseMatrix (cells per role, exact grand total) → buildViewModel (pure) → renderCard. Colours/sizes are CSS variables applied every update; the DOM is rebuilt only when the render key (view model + settings + viewport) changes, keeping scroll and focus.

## Current state
- Done: Phase 0 scaffold (b4e7f08); Phase 1 core card (d4f5ca6); Phase 2 interaction built, Node-tested with a fake host, packaged
- In progress: Phase 2 test in Power BI Desktop (user), then commit
- Next: Phase 3 FX (conditional formatting on bar, category, value, %, detail colours)
- Known issues: none open

## Gotchas
- `npx pbiviz package` prints a `pwsh` certificate error: harmless.
- powerbi-visuals-utils-formattingutils is pinned ~6.1.2: 7.0.0 fails packaging (parent §1.5). Type-check and lint don't catch it; always run a full package.
- Static format objects are persisted with `STATIC_OBJECT` (`null` cast) in visual.ts: proven runtime value; typings reject it under `strict`.
- `matrix.columns.root.children` is never empty: without a Legend it holds one node per measure. Detect a legend by the column level's role, never by counting columns.
- The API's `PrimitiveValue` excludes null; use `Cell` (dataParser.ts) for anything that can be blank.
- formattingmodel 7.x: slices must be created with `new X({...})`.
- Selection state lives in Power BI's selection manager (getSelectionIds by getKey()); the visual re-applies dimming after every render and in registerOnSelectCallback. Never keep a separate local copy.
- selectionManager.clear() can trigger an update with no dataView: update() ignores it for 1 s after a clear (CLEAR_GRACE_MS) instead of flashing the landing page.

## .claudeignore candidates
- node_modules/, dist/, .tmp/, webpack.statistics.*.html
