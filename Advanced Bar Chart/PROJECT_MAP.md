# Advanced Bar Chart (Ranked Bar Card) — Project Map

## What this is
Power BI custom visual "Ranked Bar Card": sorted horizontal bars with value, % of total, Detail chip (any measure + indicator library), target tick, Top N + Other (+ Show all link), legend segments, Compare to (rank movement, outline, auto % change), average line, rank badge styles, gradient / glow, animated re-ranking, drill down (Grouped = a bar per level like a matrix, or Flat), two-way cross-filtering and drillthrough. It replaces the helper-DAX "phantom bar" pattern. Free visual.

## Key files
- capabilities.json — 12 data roles, matrix mapping (rows = axis, columns = legend), drilldown on axis, format objects, subtotals block, interaction flags, suppressDefaultTitle
- src/visual.ts — lifecycle: settings → CSS vars (always) → parse → drawData() (view model → render gated by a key of everything drawn; animates only when the view model changed; also re-run by the Show all link); persists matrix subtotal switches; hides format cards with no data; selection (withMatrixNode ids, Other = union), context menu / drillthrough, keyboard, tooltips, high contrast
- src/settings.ts — format cards, theme colour tokens (THEMES = the only source of default colours), readSettings() → plain Settings snapshot
- src/dataParser.ts — matrix → rows + grand total (walks an expanded Axis hierarchy: leaves + one group row per parent with its subtotal-node cells, depth / parentKey / node path); row totals from the column-subtotal leaf when a Legend is bound; per-row fx colours (node.objects or relatedObjects source); Legend members + per-row segments + saved member colours (column node objects)
- src/model.ts — pure view model: arrange() per sibling set (rank, rank by Compare to, Top N + Other, sort), Grouped tree emit, per-level scale + zero, movement / outline / auto Detail %, Show all, average, % base, scale (negatives), Detail state, colours, fx, tooltips, highlights, Legend segments (8 largest members + Other, stacked / 100 %), tokens
- src/renderer.ts — DOM only (no innerHTML): card, landing, messages; applyStyle() sets --rb-* vars; FLIP re-rank animation; average line measured from the first track
- src/rankStyles.ts — 11 rank badge styles (text + SVG icons built with createElementNS)
- src/format.ts — valueFormatter wrappers, axis type detection + natural sort
- src/indicators.ts — 37-set indicator library (glyph + animated SVG via DOMParser)
- style/visual.less — layout + indicator keyframes; all colours/sizes from --rb-* vars
- mockup-full-visual.html / mockup-ranked-bar.html / mockup-v1.1-addons.html — approved design references (not shipped)
- marketing/walkthrough.html + walkthrough-storyboard.md — 145 s animated product walkthrough (14 scenes, self-contained, recordable; not shipped)
- USER_GUIDE.md / PRIVACY_POLICY.md — end-user guide and AppSource privacy policy (claims validated against the code)
- assets/icon.svg + icon.png — 20×20 icon (ranked bars + target tick)

## Architecture
Matrix dataView → parseMatrix (cells per role, exact grand total) → buildViewModel (pure) → renderCard. Colours/sizes are CSS variables applied every update; the DOM is rebuilt only when the render key (view model + settings + viewport) changes, keeping scroll and focus.

## Current state
- Done: Phases 0–4 (b4e7f08 … 86a630f); Phase 5: icon, USER_GUIDE.md, PRIVACY_POLICY.md (284b3bc), AppSource audit fixes (f263e53), lazy ids + tooltips for 10k rows (e835120); v1.1 add-ons (501e9d6): Compare to, animated re-ranking, average line, Show all, rank styles, gradient / glow, drill down; v1.2.0.0: Grouped hierarchy display + Levels card; 1.2.1: Row gap also when Fit to height scrolls; 1.3.0.0: Group gap; 1.3.1: Compare-to outline controls + wide rank column; 1.4.0.0: Legend Top N members + Other series; 1.5.0.0: Top N scope (Category per group / across all groups, Legend across all bars / per bar); 1.5.1.0: Percent role accepts text measures; 1.5.2.0: colour pickers for Title, Subtitle and Footer (own theme tokens, so the muted `sub` token stays shared); 1.5.3.0: Footer show toggle, Bold for title / category / value / footer (weight CSS vars), Detail style gains Tinted rounded square; 1.6.0.0: per-label Position (Above bar / Right of bar) with column headers, Show value for Target and Compare to, one-line rows [name][bar][columns] (L11); 1.7.0.0: the Extra fields well — up to 4 columns or measures, each before or after the bar with its own header, colour, size, alignment and width (L12); 1.8.0.0: Value alone renders — one bar for the measure, no Axis needed; 1.9.x reverted (a wrong fx diagnosis); 1.10.0.0: pills on the Category label and every Extra field (shape, fill, colour, text) with fx on each, plus fx and Bold on the Extra fields' own colour; 1.10.1: rounded-square badge crash; 1.11.0.0: the format pane is grouped; 1.12.0.0: full-card background colour, per-level category text colours, clustered Legend bars, visible Legend values as configurable columns, and 10 Extra fields; 1.12.1.0: shared plus per-column header colours, per-level Value-label colours, and per-column width controls.
- Latest: 1.13.8.0 — Transparent theme: text on solid fills (solid Detail chips, landing ticks) uses `--rb-ink` (card bg, or the dark bg when the card is transparent) instead of `--rb-bg`, which is `transparent` there. 1.13.7.0 — Extra fields get a per-slot **Header size** (`headerSize1..10`, default 11, set inline on the header cell). 1.13.6.0 — report-theme wildcard values (e.g. DanBI `legend.position = "TopRight"`) no longer crash: `sanitizeSettings` resets unknown dropdown values to defaults and clamps numbers right after populate; the error panel has its own readable colours. (1.13.5.0: flat/single-value rows no longer mask saved Category / Value-label colours.)
- In progress: released on GitHub (daniel-abdel-sater/ranked-bar-chart-, one .pbiviz + docs). Remaining for AppSource: the manual test pass, listing assets, hosted privacy + support pages. User testing in Power BI Desktop confirmed: expand-all, Grouped display, Row/Group gap, rank badges, Compare-to outline, Legend Top N. Confirmed: expand-all path labels. Only Power BI can confirm: fx delivery on matrix, per-member legend colours, drill-mode click + cross-filter from expanded rows, Grouped parent values (per-group subtotal nodes); then the AppSource manual test pass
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
- Test harness ids must implement getKey() and getSelector() like real ISelectionId; the fake window needs setTimeout (animation cleanup).
- Every setting read goes through `sanitizeSettings(populate…)` (visual.ts): themes style any matching object/property name, and populate turns an unknown dropdown value into `undefined` (parent §3.9).
- Rows can be a hierarchy path: keys are JSON of every level's axisKey when expanded; selection ids chain withMatrixNode over the whole path (withRowPath). Sort by Axis with a hierarchy keeps Power BI's row order.
- Bar width is a plain % with CSS min-width (not max()), so the re-rank animation can transition it.
- "Show all" is in-visual state (not persisted): it only counts while the link is on and clicks reach the visual, and resets when Top N changes or the link is turned off.
- The average line lives inside .rb-rows, so keyboard ↑↓ must skip non-row siblings.
- Grouped display: each row has its own zero (row.zero, data-zero for the grow-in); the inline layout indents only the label and keeps empty cells for parts a level hides (subgrid columns). Group gap = margin-top on rows with groupStart (a group-level row not directly under its own parent). The Levels card has 5 static groups: groups created after populate never get saved values (parent §3.8).

## .claudeignore candidates
- node_modules/, dist/, .tmp/, webpack.statistics.*.html
