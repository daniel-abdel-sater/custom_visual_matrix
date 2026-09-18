# Advanced Bar Chart (Ranked Bar Card) — Project Map

## What this is
Power BI custom visual "Ranked Bar Card": sorted horizontal bars with value, % of total, Detail chip (any measure + indicator library), target tick, Top N + Other, legend segments, two-way cross-filtering and drillthrough. It replaces the helper-DAX "phantom bar" pattern. Free visual.

## Key files
- capabilities.json — 11 data roles, matrix mapping (rows = axis, columns = legend), format objects, subtotals block, interaction flags, suppressDefaultTitle
- src/visual.ts — lifecycle: settings → CSS vars (always) → parse → view model → render gated by a key of everything drawn; persists matrix subtotal switches; hides format cards with no data; selection (withMatrixNode ids, Other = union), context menu / drillthrough, keyboard, tooltips, high contrast
- src/settings.ts — format cards, theme colour tokens (THEMES = the only source of default colours), readSettings() → plain Settings snapshot
- src/dataParser.ts — matrix → rows + grand total; row totals from the column-subtotal leaf when a Legend is bound; per-row fx colours (node.objects or relatedObjects source); Legend members + per-row segments + saved member colours (column node objects)
- src/model.ts — pure view model: rank, Top N + Other, sort, % base, scale (negatives), Detail state, colours, fx, tooltips, highlights, Legend segments (8 largest members + Other, stacked / 100 %), tokens
- src/renderer.ts — DOM only (no innerHTML): card, landing, messages; applyStyle() sets --rb-* vars
- src/format.ts — valueFormatter wrappers, axis type detection + natural sort
- src/indicators.ts — 37-set indicator library (glyph + animated SVG via DOMParser)
- style/visual.less — layout + indicator keyframes; all colours/sizes from --rb-* vars
- mockup-full-visual.html / mockup-ranked-bar.html — approved design references (not shipped)
- USER_GUIDE.md / PRIVACY_POLICY.md — end-user guide and AppSource privacy policy (claims validated against the code)
- assets/icon.svg + icon.png — 20×20 icon (ranked bars + target tick)

## Architecture
Matrix dataView → parseMatrix (cells per role, exact grand total) → buildViewModel (pure) → renderCard. Colours/sizes are CSS variables applied every update; the DOM is rebuilt only when the render key (view model + settings + viewport) changes, keeping scroll and focus.

## Current state
- Done: Phases 0–4 (b4e7f08 … 86a630f); Phase 5: icon, USER_GUIDE.md, PRIVACY_POLICY.md (284b3bc), AppSource audit fixes (f263e53), lazy ids + tooltips for 10k rows (this commit)
- In progress: user testing in Power BI Desktop (fx delivery on matrix and per-member legend colours are the two behaviours only Power BI can confirm), then the AppSource manual test pass
- Next: listing assets (300×300 logo, screenshots, sample .pbix), host privacy + support pages, optional certification (standalone repo + `certification` branch). English only (owner decision).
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
- fx colours: Single colour mode uses the bar fx; palette / detail-sign modes ignore it; negative colour always wins; detail fx only when Colour by sign is off. PBI does not say whether a per-row value is a rule or a constant, so these mode rules keep a stale constant from overriding a mode.
- Legend member colours are ColorPickers named seriesColor keyed by the member selector (withMatrixNode on the column node); saved values arrive on the column node objects. formattingmodel appends a counter to duplicate slice uids, so shared names are safe.
- Test harness ids must implement getKey() and getSelector() like real ISelectionId.

## .claudeignore candidates
- node_modules/, dist/, .tmp/, webpack.statistics.*.html
