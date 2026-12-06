# Power BI Custom Visuals — Project Knowledge

> Patterns folder: see claude-patterns/
>
> **Anchor convention**: this file uses original `§N.N` (chapters / subsections) and `Pn` (patterns) anchors instead of flat `G1..GN` IDs. Intentional — the existing scheme carries semantic grouping (§1.x = Build, §2.x = Data Parsing, §11.0x = critical retry-lessons, Pn = reusable reasoning patterns) that flat G-numbering would lose, and dozens of inline cross-references across the body would break under renumbering.

> Consolidated cross-project learnings: API constraints, structural patterns, and reusable reasoning.
> This file is read at the start of every new Power BI custom visual session.
> Sources: MultiGaugeVisual, InteractiveMap, ProjectInfo, SoloCardVisual, HeatMap, Toggle Button, Beeswarm Chart.

**Problem-solving order**: When stuck, first scan **Patterns** for a matching reasoning principle, then look up **PBI_Knowledge** for implementation specifics, then check the **CRITICAL retry-lessons** (§11.0–§11.1, §15.28) for the gnarliest known traps.

---

## Quick Reference
**Read these every session before touching any code.** Each bullet was a multi-hour debugging session at some point — ignore at your peril.

- **Stack**: TypeScript + pbiviz, `powerbi-visuals-api` 5.x, LESS for styling. Default to **matrix dataView** for any visual with ≥ 2 categorical dimensions (§2.0).
- **Build**: `npx pbiviz package`. The `pwsh` cert error is harmless — package still produced. AppSource cert requires zero `console.log`/`debugger` in `src/` and `"privileges": []` declared explicitly in `capabilities.json` (§1.1).
- **Where lessons live**: this file = shared PBI knowledge across all visuals. Project-specific learnings live in each visual's own `.claude/CLAUDE.md`.

**Hard rules** (silent failures if violated):
- `dv.metadata.objects` is **full-replace**, NEVER merge — keys absent from incoming = at default (§3.0).
- For ≥ 2 categorical dimensions: matrix dataView with all-Grouping rows. **Don't** use categorical `for.in + group.by` for new visuals — see §2.0 + §11.0.
- **Matrix subtotals**: 4 traps, all 4 must be avoided simultaneously OR no subtotal nodes appear (§2.10).
- `update()` MUST wrap data parsing in **inner try/catch** — exception inside `if(dv){}` silently kills render and the visual freezes (§4.3, §12).
- **Per-row FX on a matrix visual = 5 pieces** (§11.0i): the 4 below **plus** resolving `node.values` through the column-leaf map. It does work on matrix — confirmed in Desktop.
- **Per-row FX on categorical visuals = 4-piece protocol** (§11.0d): `instanceKind: ConstantOrRule` + capability `rule` block + slice's `dataViewWildcard` selector + slot-aware reader. Missing any one → "FX applies one color to everything" with subtly different symptoms per missing piece.
- **`getFormattingModel()` kills `enumerateObjectInstances()` entirely** (§11.0g): visuals that implement `getFormattingModel()` will NEVER have `enumerateObjectInstances()` called — `catCol.objects` is always `undefined`, FX evaluation never runs. Use a Measure data role returning a hex string for any per-row color that must vary by data.
- Text-typed `ItemDropdown` with **dynamic items** (computed from runtime data) does NOT bind reliably through `populateFormattingSettingsModel` — read directly from `dv.metadata.objects.<card>.<picker>` (§11.0c). **Static** dropdowns (items fixed at build time in settings.ts) bind correctly — applying §11.0c to them overwrites the correctly-bound live value with stale metadata, causing "needs page switch."
- **Three-tier render pipeline** (rebuild / diff / patch): every `update()` ends in one tier — never exit without rendering (§P4).
- **Format strings flow everywhere** via `valueFormatter` AND must be in the data-hash gate (§P2) — without the hash entry, format-pane "Data format" edits render stale until page switch.
- `applyJsonFilter` values must be **native-typed** (number / Date / boolean), never stringified (§11.0e).
- Dual `dataViewMappings` with shared roles silently crash the query engine — collapse to one mapping (§11.1).
- A `%` in `col.format` is **native** (stores a fraction, x100 to display) unless it is quoted or escaped — `0"%"` / `0\%` already store 0-100. Conflating them renders 6200% (§P40).

**Problem signatures → which section to open first**:
| Symptom | Open |
|---|---|
| "Visual is blank, no error" | §12 (Debugging) → §4.3 (update lifecycle inner try/catch) |
| "Format pane changes ignored / need page switch" | §P2 (Hash gate), §P26 (CSS variables pipeline) |
| "FX UI works but no per-row colors" | §11.0d (4-piece protocol) → §11.0 (withSeries identity gap) |
| "`catCol.objects` always undefined / `enumerateObjectInstances` never fires" | §11.0g (`getFormattingModel()` mutual exclusion → use Measure role) |
| "Legend doesn't split bubbles" | §11.0 (Mode 0 measure role) → matrix migration §2.0 |
| "Slot color UI works but renders wrong cell" | §P29 (slot-based cross-wiring) |
| "Sticky header doesn't stick" | §7.7 (scroll-wrapper requirement) |
| "Tick / lane labels disappear at small font" | §1.1, §10 (container-aware scaling) |
| "Drag-pan accidentally selects" | §P6 (suppress click after drag) |
| "Animation snaps to final state — no transition" | §P16 (double rAF), §P17 (DOM removal timeout) |
| "Cache reuses stale data after upstream change" | §P32, §P32-refinement (cascade-input gate) |
| "Subtotal nodes never appear in matrix" | §2.10 (subtotal emission, 4 traps) |
| "Gauge/ring shows 6200% or 0.62%" | §P40 (percent format: fraction vs literal suffix) |
| "Size control looks right at default, broken at any other value" | §P41 (coupled-value audit) |
| "Theme switch needs page switch / reload to apply" | §11.0c (static dropdown — remove §11.0c override), §P33 (class toggle before hash gate) |
| "Color picker can't override transparent mode background" | §7.9 (use `var(--ov-*, transparent)` not `!important`) |
| "Drillthrough scope wrong / cross-filter no-op" | §11.0e (typed values), §5.5 (selectionId construction) |
| "Custom slicer's filter doesn't reach other visuals" | §11.0f (`selfFilter` blocker + `supportsSynchronizingFilterState`) |

---

## Lesson Index

> Read this table always at session start. Open an individual entry only when its "Relevant when…" matches the current task.

> **Format note**: this file pre-dates the strict `L1..LN` lesson convention used in newer project files. To preserve every word of hard-won knowledge, the Index points into the existing structure (chapters §N, patterns Pn, retry-lessons §11.0x / §15.28) by anchor. The body is unchanged. Two known body anomalies that DO NOT affect content: (a) `P19` and `P20` appear in reverse numerical order; (b) two patterns share id `P32` (Cache Fallback original + Cascade-Input Refinement) — disambiguate by title when referencing.

### Critical retry-lessons (read these BEFORE designing any visual that touches FX, matrix, or filters)
| Anchor | Topic | File | Relevant when… |
|---|---|---|---|
| §11.0 | FX fails for `withSeries` / inner-grain identities | claude-patterns/retry-fx-withseries.md | Authoring per-segment / per-slice / per-bubble FX on a categorical visual |
| §11.0b | Table dataView per-slot FX — 3-bug protocol | claude-patterns/retry-table-fx-slots.md | Building a table-mapped visual with per-measure conditional formatting |
| §11.0c | `populateFormattingSettingsModel` doesn't bind text-typed `ItemDropdown` | claude-patterns/retry-itemdropdown-text-type.md | Adding a dynamic-items dropdown whose capability is `text` |
| §11.0d | Per-row FX on categorical visuals — 4-piece protocol | claude-patterns/retry-per-row-fx-four-piece.md | Adding rule-based per-row color to a categorical visual |
| §11.0h | [retry] CompositeCard objectName = card name not group name | claude-patterns/compositecard-fx-objectname.md | readRowColor / cat.objects lookup on any CompositeCard property |
| §11.0e | `applyJsonFilter` requires native-typed values | claude-patterns/retry-applyjsonfilter-native-types.md | Cross-filtering numeric / date / bool columns from a custom visual |
| §11.0f | `selfFilter:true` silently blocks outbound cross-filter | claude-patterns/retry-self-filter-blocks-outbound.md | Slicer-shaped visual that filters other visuals via `applyJsonFilter` |
| §11.1 | Dual `dataViewMappings` role collision | claude-patterns/retry-dual-dataviewmappings.md | Two mappings sharing any data role (silent query-engine crash) |
| §15.28 | Never mutate `formattingSettings` — use effective values | claude-patterns/retry-no-mutate-formattingsettings.md | Toolbar override + format-pane setting must coexist independently |
| §11.0g | `getFormattingModel()` kills `enumerateObjectInstances()` — use Measure role for per-row color | claude-patterns/retry-getformattingmodel-vs-enumerateobjectinstances.md | Adding per-row color to a visual that uses `getFormattingModel()` |
| §11.0i | fx per row on a **matrix** visual: five pieces + a diagnostic table (confirmed working) | claude-patterns/matrix-fx-per-row.md | Any fx colour on a matrix-mapped visual, or fx that paints every row the same |

### Build & API setup
| Anchor | Topic | File | Relevant when… |
|---|---|---|---|
| §1.1 | Build errors lookup table | claude-patterns/ch1-build-config.md | Any pbiviz / TS / capabilities error during build |
| §1.2 | `capabilities.json` rules (API 5.5+) | claude-patterns/ch1-build-config.md | Authoring or editing capabilities |
| §1.3 | `pbiviz.json` checklist | claude-patterns/ch1-build-config.md | Submitting to AppSource / cert errors on packaging |
| §1.4 | TypeScript import pattern | claude-patterns/ch1-build-config.md | Starting a new visual file |
| §1.5 | formattingutils 7.0.0 breaks `pbiviz package` (pin ~6.1.2) | claude-patterns/formattingutils-7-breaks-package.md | Adding / upgrading powerbi-visuals-utils-formattingutils; "Unexpected token 'export'" from localizationLoader |
| §1.6 | `npm audit` warnings from pbiviz tooling → `overrides: { uuid: "^11.1.1", "websocket-driver": "^0.8.3" }` | claude-patterns/npm-audit-pbiviz-uuid.md | Certification `npm audit` step; uuid / sockjs / webpack-dev-server advisories |
| §1.7 | PBIP embedding a custom visual: GUID appears twice in the path → 260-char limit; keep the project root short | claude-patterns/pbip-custom-visual-path-length.md | Building or moving a .pbip whose report embeds a custom visual; "path too long" on open |
| §1.8 | `eslint-disable` comment for a rule the lint config doesn't load → "Linter found N errors" (package still builds): delete the comment | claude-patterns/eslint-disable-unloaded-rule.md | `pbiviz package` reports lint errors; "Definition for rule ... was not found" |
| §1.9 | `npm audit` critical/high from `websocket-driver` (pbiviz dev chain) → also override `"websocket-driver": "^0.8.3"` | claude-patterns/npm-audit-websocket-driver.md | Certification `npm audit` step still failing after the §1.6 uuid override |

### Data parsing & dataView shape
| Anchor | Topic | File | Relevant when… |
|---|---|---|---|
| §2.0 | DataView mapping decision matrix (matrix vs categorical) | claude-patterns/ch2-dataview-decision-matrix.md | Designing a NEW visual — pick the right mapping FIRST |
| §2.1 | DataView mapping types (categorical / table / matrix) | claude-patterns/ch2-dataview-types-and-parsing.md | Reading data from any mapping |
| §2.2 | Separated identity axes (`for.in + group.by`) | claude-patterns/ch2-dataview-types-and-parsing.md | Categorical visuals needing two independent grouping fields (legacy) |
| §2.3 | Aggregation across grouped values | claude-patterns/ch2-dataview-types-and-parsing.md | Computing per-category totals from grouped dataviews |
| §2.4 | `group.by` creates global groups | claude-patterns/ch2-dataview-types-and-parsing.md | Filtering nulls in cross-product groupings |
| §2.5 | Percentage measures cannot be summed across groups | claude-patterns/ch2-dataview-types-and-parsing.md | Visuals that compute "% of total" |
| §2.6 | MappedFields pattern | claude-patterns/ch2-dataview-types-and-parsing.md | Conditionally hiding UI based on bound roles |
| §2.7 | Date handling | claude-patterns/ch2-dataview-types-and-parsing.md | X axis or category column might be a date |
| §2.8 | `dataReductionAlgorithm` | claude-patterns/ch2-dataview-types-and-parsing.md | Visual handles thousands of rows |
| §2.9 | Highlight mode (cross-filter data) | claude-patterns/ch2-dataview-types-and-parsing.md | Sibling visual cross-filters yours |
| §2.10 | Matrix subtotal emission protocol (4 traps) | claude-patterns/ch2-matrix-subtotal-protocol.md | Visual needs subtotal / grand-total nodes from matrix mapping |
| §2.11 | Measure roles must accept text (FORMAT() returns a string → label renders empty) | claude-patterns/measure-roles-accept-text.md | Any Measure role whose value the visual only displays |
| §2.12 | Full row count while paging needs a measure role (`metadata.segment` is empty) | claude-patterns/paging-total-row-count.md | Showing "X of N" in a visual that uses window reduction / fetchMoreData |
| §2.13 | Table mapping: Grouping column from a table the row key doesn't filter → cross-join (rows × N); bind it as First/Min or a measure | claude-patterns/related-table-grouping-cross-join.md | Binding optional text roles from a related / snowflaked table; duplicated rows or markers |
| §2.14 | A `Grouping` role takes a column, never a measure: a measure there returns no rows → landing page. Docs / POCs must match each role's `kind` | claude-patterns/grouping-role-takes-column.md | Writing USER_GUIDE / POC bindings; "fields are bound but the landing page shows" |
| §2.15 | `Number(null)` is 0: blank numeric cells (padding rows, optional roles) become real 0 values / 0,0 points — parse with `v == null || v === "" ? NaN : Number(v)` | claude-patterns/number-null-is-zero.md | Parsing any nullable numeric / coordinate cell; markers at 0,0; camera framing toward Null Island |

### Format pane & settings
| Anchor | Topic | File | Relevant when… |
|---|---|---|---|
| §3.0 | `metadata.objects` caching rule (full-replace) | claude-patterns/ch3-format-pane-settings.md | Caching settings between updates |
| §3.1 | formattingSettings API 6.x | claude-patterns/ch3-format-pane-settings.md | Using the modern formatting model service |
| §3.2 | DataViewObjectsParser (older API) | claude-patterns/ch3-format-pane-settings.md | Maintaining a legacy visual |
| §3.3 | Color sentinel pattern | claude-patterns/ch3-format-pane-settings.md | Color picker needs a "use default" option |
| §3.4 | Per-row field overrides | claude-patterns/ch3-format-pane-settings.md | Authors override per-row colors / sizes from data |
| §3.4b | Transparent fallback for blank per-row color override | claude-patterns/ch3-format-pane-settings.md | Per-row color column with optional values |
| §3.4c | Split horizontal + vertical gap inputs for grids | claude-patterns/ch3-format-pane-settings.md | Grid layouts where users want different H / V spacing |
| §3.5 | Dynamic color pickers from data (slot-based) | claude-patterns/ch3-format-pane-settings.md | Status / category palettes whose values come from data |
| §3.6 | Toolbar toggle sync (visual ↔ format pane) | claude-patterns/ch3-format-pane-settings.md | In-visual control mirrors a format-pane setting |
| §3.7 | Text templates with {tokens}: own-property lookup (`{__proto__}` crash) | claude-patterns/token-templates-own-property.md | Any format-pane text setting that expands tokens (title, footer, labels) |
| §3.8 | Settings for a variable count (levels, slots): fixed static CompositeCard groups, show / rename per update | claude-patterns/variable-count-settings-static-groups.md | One format-pane group per data-driven item whose count varies |
| §3.9 | Report-theme wildcard values (`legend.position = "TopRight"`) make dropdowns `undefined` → crash: sanitize every dropdown / number after populate | claude-patterns/theme-wildcard-sanitize-settings.md | Any visual with format-pane dropdowns; "Cannot read properties of undefined (reading 'value')" only in some reports |

### Architecture & lifecycle
| Anchor | Topic | File | Relevant when… |
|---|---|---|---|
| §4.1 | Standard file structure | claude-patterns/ch4-architecture-lifecycle.md | Bootstrapping a new visual repo |
| §4.2 | State management (single source of truth) | claude-patterns/ch4-architecture-lifecycle.md | Refactoring or designing manager classes |
| §4.3 | `update()` lifecycle (inner try/catch) | claude-patterns/ch4-architecture-lifecycle.md | Implementing or debugging the update loop |
| §4.4 | Render pattern: `renderAll()` + `renderContent()` | claude-patterns/ch4-architecture-lifecycle.md | Toolbar coexists with content area |
| §4.5 | No-data landing page + format-pane hiding | claude-patterns/ch4-architecture-lifecycle.md | Preventing settings persistence wipe with no data |
| §4.6 | Empty state + constructor pattern | claude-patterns/ch4-architecture-lifecycle.md | Edge cases on initial load |

### Selection & interaction
| Anchor | Topic | File | Relevant when… |
|---|---|---|---|
| §5.1 | SelectionId construction (per mapping type) | claude-patterns/ch5-selection-interaction.md | Building per-row identities for cross-filter / drillthrough |
| §5.2 | Selection behavior | claude-patterns/ch5-selection-interaction.md | Implementing click-to-select |
| §5.3 | Union selection for aggregate filtering | claude-patterns/ch5-selection-interaction.md | Selecting all rows of a dimension |
| §5.4 | Cross-component filter sync | claude-patterns/ch5-selection-interaction.md | Multiple in-visual UI components filter same data |
| §5.5 | Drillthrough | claude-patterns/ch5-selection-interaction.md | Right-click drillthrough on a data point |
| §5.6 | Tooltip | claude-patterns/ch5-selection-interaction.md | Hover tooltips on chart elements |
| §5.7 | Deferred `selectionManager.clear()` after animation | claude-patterns/ch5-selection-interaction.md | Animation interrupted by selection clear |
| §5.8 | `applyJsonFilter` needs `general.filter` declared in capabilities (else the filter never leaves the visual) | claude-patterns/applyjsonfilter-needs-general-filter.md | Any visual that calls `host.applyJsonFilter`, even only for blanking / sentinel filters |
| §5.9 | [retry] Declaring `general.filter` makes PBI ignore `select()` cross-filtering (visual treated as slicer): selection visuals must not declare it | claude-patterns/general-filter-blocks-selection.md | "select() resolves, hasSelection=true, but other visuals don't filter"; visual mixes selection + applyJsonFilter |

### Rendering & DOM
| Anchor | Topic | File | Relevant when… |
|---|---|---|---|
| §6.1 | SVG without `innerHTML` (sandbox) | claude-patterns/ch6-rendering-dom.md | Building any SVG-based visual |
| §6.2 | Inline SVG icons | claude-patterns/ch6-rendering-dom.md | Toolbar / chrome icons |
| §6.3 | Canvas text measurement | claude-patterns/ch6-rendering-dom.md | Dynamic gutter / label sizing |
| §6.4 | HTML escape | claude-patterns/ch6-rendering-dom.md | Inserting any user data into innerHTML |
| §6.5 | DOM presence heartbeat (drillthrough return) | claude-patterns/ch6-rendering-dom.md | Visual goes blank after drillthrough back |
| §6.6 | Scroll sync between paired containers | claude-patterns/ch6-rendering-dom.md | Header + body scroll alignment |
| §6.7 | Auto-scroll to filtered/highlighted element | claude-patterns/ch6-rendering-dom.md | External filter highlights an off-screen item |
| §6.8 | Embedded report: downloadService NotSupported, navigator.clipboard blocked, execCommand copy of HTML table works | claude-patterns/embedded-export-clipboard-only.md | Any export / download / copy-to-Excel button in a visual used in an embedded report |

### Styling & theming
| Anchor | Topic | File | Relevant when… |
|---|---|---|---|
| §7.1 | LESS scoping | claude-patterns/ch7-styling-theming.md | Setting up the visual's stylesheet |
| §7.2 | Dark mode via CSS class toggle | claude-patterns/ch7-styling-theming.md | Adding dark mode |
| §7.3 | Dark mode token hierarchy | claude-patterns/ch7-styling-theming.md | Deciding dark mode color tokens |
| §7.4 | LESS class name mismatch (silent failure) | claude-patterns/ch7-styling-theming.md | Class-name typos / lint mismatches |
| §7.5 | Native `<select>` issues in dark / scaled visuals | claude-patterns/ch7-styling-theming.md | Custom dropdowns inside transformed contexts |
| §7.6 | Sticky header with negative top | claude-patterns/ch7-styling-theming.md | Header stays under scroll |
| §7.7 | Scroll wrapper for sticky elements | claude-patterns/ch7-styling-theming.md | Sticky element doesn't stick |
| §7.8 | Selection border must win against feature borders | claude-patterns/ch7-styling-theming.md | Multiple borders compete on same element |
| §7.9 | Multi-theme mode (dark/light/transparent) — full recipe, incl. migrating a legacy `darkMode` bool and CSS-only transparent | claude-patterns/pat-theme-mode.md | Adding a 3-way theme picker or a Transparent option to any PBI visual; replacing a `darkMode` toggle without breaking saved reports |
| §7.10 | Narrow legend / table panels clip values: drop optional columns using the name track's real minimum `min(8em, 40%)` + scrollbar, let fixed floors shrink | claude-patterns/narrow-grid-columns-overflow.md | Grid legend / table with fixed-width columns in a resizable panel; values cut off at 200–400 px |

### persistProperties / Sandbox / Scaling / What-Never-Works / Debug
| Anchor | Topic | File | Relevant when… |
|---|---|---|---|
| §8 | persistProperties patterns + dual-control rule | claude-patterns/ch8-9-10-persist-sandbox-scaling.md | Persisting any user state across sessions |
| §9 | Sandbox constraints (no innerHTML, no external URLs) | claude-patterns/ch8-9-10-persist-sandbox-scaling.md | Anything that crosses the sandbox boundary |
| §10 | Container-aware auto-scaling (3 approaches + compact toolbar) | claude-patterns/ch8-9-10-persist-sandbox-scaling.md | Visual must fit any tile size |
| §10.1 | "0 = dynamic" convention for size inputs | claude-patterns/ch8-9-10-persist-sandbox-scaling.md | Format-pane size input that can also auto-fit |
| §10.2 | Scope zoom to content only — not toolbar | claude-patterns/ch8-9-10-persist-sandbox-scaling.md | User-controlled zoom that shouldn't scale chrome |
| §10.3 | Zoom slider max must exceed 1 for HiDPI | claude-patterns/ch8-9-10-persist-sandbox-scaling.md | Fixed-zoom slider clamp choices |
| §11 | Things that never work (PBI-specific) | claude-patterns/ch11-what-never-works.md | Diagnosing recurring "why doesn't this work" |
| §12 | Debugging checklist + debug overlay | claude-patterns/ch12-debugging.md | Silent failures, no console access |
| §13 | AI execution rules | claude-patterns/ch13-14-ai-testing.md | Reminders for the agent itself |
| §14 | Testing checklist after any change | claude-patterns/ch13-14-ai-testing.md | Pre-commit / pre-submission gate |

### Reusable patterns (state, performance, rendering, events)
| Anchor | Topic | File | Relevant when… |
|---|---|---|---|
| §P1 | Declarative state rehydration | claude-patterns/pat-state.md | UI state must survive DOM rebuilds |
| §P2 | CSS variable settings pipeline (zero-flicker) | claude-patterns/pat-performance-layout.md | Settings changes shouldn't rebuild DOM |
| §P3 | Transform-based view switching (bypass scroll compositor) | claude-patterns/pat-performance-layout.md | Animating between two views inside the visual |
| §P4 | Data hash gate (fast path vs full rebuild) | claude-patterns/pat-performance-layout.md | Avoiding rebuilds when only settings changed |
| §P5 | Flex layout over JS measurement | claude-patterns/pat-performance-layout.md | Element must fill available space |
| §P6 | Suppress click after drag | claude-patterns/pat-events.md | Drag scroll causes accidental clicks |
| §P7 | Blur-before-click race condition | claude-patterns/pat-events.md | Dropdown closes before click fires |
| §P8 | Visibility detection needs tolerance | claude-patterns/pat-events.md | `getBoundingClientRect` says visible but it's clipped |
| §P9 | Silent callback variant (recursion prevention) | claude-patterns/pat-state.md | Manager fires callback that calls back into manager |
| §P10 | Always assign inline styles (never conditionally skip) | claude-patterns/pat-state.md | Reset of color/size leaves stale inline style |
| §P11 | Overlay panel (don't resize third-party containers) | claude-patterns/pat-performance-layout.md | Side panel alongside Leaflet / chart library |
| §P12 | CSS `contain: layout paint` (not `strict`) | claude-patterns/pat-performance-layout.md | Isolating repaint on flex / auto-height container |
| §P13 | High-frequency event throttling | claude-patterns/pat-performance-layout.md | mousemove / scroll / resize calls expensive API |
| §P14 | `scrollIntoView` bubbles — use `scrollTo` on container | claude-patterns/pat-performance-layout.md | Scrolling to element inside nested container |
| §P15 | Wheel event detects intent at `scrollTop=0` | claude-patterns/pat-performance-layout.md | Detecting upward scroll intent at the top |
| §P16 | Double `requestAnimationFrame` for transition on new elements | claude-patterns/pat-animation.md | Transition skips on freshly created element |
| §P17 | DOM removal timeout must match CSS transition duration | claude-patterns/pat-animation.md | Element snaps out instead of animating |
| §P18 | CSS animation shorthand must include `animation-name` | claude-patterns/pat-animation.md | Animation classes do nothing |
| §P19 | Inner wrapper for animations on positioned elements | claude-patterns/pat-animation.md | Animation fights library positioning (out-of-order in body) |
| §P20 | Z-index tie broken by DOM paint order | claude-patterns/pat-animation.md | Hover z-index covers something it shouldn't (out-of-order in body) |
| Animation Reference | Decision table + easings + rAF template + duration guide | claude-patterns/pat-animation.md | Picking the right animation primitive |
| §P21 | Startup animation suppression (`setTimeout(0)`) | claude-patterns/pat-animation.md | Initial-load element should skip its enter animation |
| §P22 | Never bulk-clear saved state between renders | claude-patterns/pat-state.md | Animation state lost during rapid consecutive renders |
| §P23 | Persist-skip guard must use timestamp, not boolean | claude-patterns/pat-state.md | `persistProperties` round-trip races with external events |
| §P24 | Unconditional save + conditional restore | claude-patterns/pat-state.md | Element destroyed by framework rebuild but data unchanged |
| §P25 | `formattingSettings` ColorPicker requires `instanceKind` for FX | claude-patterns/pat-format-pane.md | FX lightning-bolt missing from a color picker |
| §P26 | Format-pane values must be piped to CSS variables | claude-patterns/pat-format-pane.md | UI doesn't respond to format-pane edits |
| §P27 | Per-series clip-path for legend toggle animation | claude-patterns/pat-animation.md | Multi-series chart with selective hide / show |
| §P28 | Defensive text normalization for cross-table rolled-up fields | claude-patterns/pat-data-and-slots.md | Severity / status field bound from related table |
| §P29 | Slot-based pattern cross-wiring | claude-patterns/pat-data-and-slots.md | Format pane and render must read same slot index |
| §P30 | Preserve scroll position across DOM rebuilds | claude-patterns/pat-cache.md | Search / filter that rebuilds children inside a scroll container |
| §P31 | Force-replay animation-only settings via live-update tracking | claude-patterns/pat-cache.md | Timing setting changes don't re-trigger animation |
| §P32 | Cache fallback for transient state needs input-change gate | claude-patterns/pat-cache.md | Cache reuses stale data after intentional upstream change |
| §P32 (refinement) | Cache-fallback refinement: cascade-input gate is necessary but not sufficient | claude-patterns/pat-cache.md | External cross-filter shrinks data and cache over-preserves |
| §P33 | Always-run mutations must precede the hash gate | claude-patterns/pat-performance-layout.md | CSS class toggle / attribute set that must fire on every update() regardless of path |
| §P34 | [retry] Flex item sizing: use flex-basis, not height | claude-patterns/pat-performance-layout.md | Setting a fixed px height on a flex item via JS — item has flex-grow > 0 |
| §P35 | [retry] SVG preserveAspectRatio: use "none" for fill-container charts; invalidate stale saved SVG | claude-patterns/pat-performance-layout.md | Chart SVG must fill its container; visual uses save/restore SVG pattern |
| §P36 | Zoom-Only scaling: user controls size, container controls viewport | claude-patterns/pat-performance-layout.md | Card-style visual where tile resize should NOT auto-scale content; single zoom % input drives --s |
| §P37 | Large row counts: lazy selection ids + lazy tooltips (closures stay out of the render key) | claude-patterns/lazy-ids-and-tooltips.md | Visual can receive thousands of rows; update() slow with nothing selected |
| §P38 | Reorder animation: FLIP only when the view model changed (not on resize / style edits); % width + CSS min-width | claude-patterns/animate-on-view-model-change.md | Rows or bars should slide / resize when data changes |
| §P39 | In-visual view state needs a way back when its control disappears | claude-patterns/view-state-reset-with-control.md | Adding a non-persisted in-visual toggle (Show all, expand, zoom, search) |
| §P40 | Percent format strings: fraction vs literal suffix | claude-patterns/percent-format-fraction-vs-literal.md | Deciding "is this measure a %"; drawing a gauge/ring/arc; picking a 0-100 domain |
| §P41 | Exposing a hardcoded dimension: audit its coupled values first | claude-patterns/exposing-hardcoded-dimension.md | Turning any literal size/height/width in a stylesheet into a user setting |
| §P42 | A test double must fail where the platform fails (classList.add whitespace crash passed a green suite) | claude-patterns/test-double-strictness.md | Testing a visual against a fake DOM, or any stand-in for a browser API |
| §P43 | Offline license key: `license.licenseKey` + SHA-256 hash list, key never in the bundle | claude-patterns/offline-license-key.md | Adding / changing a freemium gate, or a POC needs a visual unlocked past its free tier |
| §P44 | Axis tick step: round UP to a nice step; pitch = widest label + 2em, over the plotted (zoomed) span; no negative ticks for positive data | claude-patterns/axis-tick-step-no-overlap.md | Value-axis tick labels overlap / crowd, or ticks don't re-space on zoom |
| §P45 | Run formattingSettings / populate logic in plain Node: transpileModule + `powerbi` enum stub + `.js` resolve hook | claude-patterns/node-test-formatting-settings.md | Unit-testing a settings sanitizer or populate behaviour without a pbiviz build |
| §P46 | Tick loops: step by index with a cap (`v += step` stalls on huge values → hang) | claude-patterns/tick-loop-index-based.md | Writing / reviewing any axis tick or gridline loop |

---
