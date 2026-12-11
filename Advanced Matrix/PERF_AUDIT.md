# Advanced Matrix: performance and capacity audit

Version audited: **1.0.20.0** (commit `5516594`). Audit only, no code changed.
Context: reports embedded in Workpacks on Power BI Embedded A3.

Severity: **High** = adds queries or capacity load · **Med** = slow client render · **Low** = hygiene.
Note: this folder has no `.claude/CLAUDE.md`; the parent `POWER BI CUSTOM VISUALS - CODE/CLAUDE.md` and its patterns (§2.8, §2.12, §2.13, §P4, §P13, §P37, §4.3, §6.8) were used.

---

## Applied in 1.0.21.0 (view-mode, non-breaking only)
Scope agreed with the user: only fixes that help report viewers (reading / embedded view mode) and change nothing about how the visual looks or behaves today.
- **Top 3:** severity slot map is saved only outside view mode, and never the same map twice. In view mode the slots are kept in memory for the session, so colours stay the same (`visual.ts` `configureSeveritySlots`).
- **Resize / view-mode updates reuse the last parse:** `parseData` runs only when the update has the `Data` or `Style` flag (`visual.ts` `update`). The cell part of the hash is built once per parse (`dataHash`).
- **Toolbar listener leak fixed:** one `document` click listener at a time (`toolbarManager.ts`).
- **`renderingFailed`** is reported on a parse or update error instead of `renderingFinished`.

Not applied because each one changes current behaviour: lower row cap / tooltips cap (Top 1), removing `supportsHighlight` (Top 2), zoom without a rebuild, debounced zoom persist and search, cell event delegation, virtualisation.
Not changed: the existing lint error `no-http-string` on the filter `$schema` URL in `buildBasicFilter`. It was there before; the package still builds.

---

## Top 3 by impact on capacity

### 1. Row limit of 60,000, plus roles that raise the query grain — **ISSUE, High**
- `capabilities.json` → `dataViewMappings[0].table.rows.dataReductionAlgorithm.top.count = 60000`.
- Table mapping: every bound column is a group-by column in the DAX query. Up to 2 rows + 1 column + 6 `filterTargets` + `severity`, `alertReason`, `outlierFlag`, `animStyle` and the 6 `values` can all be `Grouping` columns (`GroupingOrMeasure`). Each column bound there makes the query return more rows than row × column cells (§2.13).
- The visual then sums those finer rows back into cells on the client (`src/dataParser.ts:458` "Aggregate: numeric measures SUM"). The engine computes and ships the detail, and the visual throws it away.
- The `tooltips` role has no `max` in `conditions`, so any number of extra measures can be added.
- The grid isn't virtualised (see 6), so 60,000 cells can't be shown in a usable way anyway. The limit only lets one visual ask for a very large result.

**Fix:**
- Lower `top.count` to **10,000** (the §P37 range for this kind of visual). This is the main way to cap one visual's query cost.
- Add `"tooltips": { "max": 5 }` to `conditions`.
- When the cap is hit (`dv.metadata.segment` present), show the existing banner: "Showing first 10,000 rows. Filter the page to see all." Then nobody mistakes truncated data for complete data.
- USER_GUIDE: say that `severity`, `alertReason`, `outlierFlag` and `animStyle` should take **measures**. Columns in these roles multiply the rows. Don't change the role kinds, because that would break saved reports.

### 2. `supportsHighlight: true` — **ISSUE, High (verify)**
- `capabilities.json` → `"supportsHighlight": true`. Code reads `(tbl as any).highlights` (`src/dataParser.ts:271`). That property isn't in the table dataView typing, so it may never arrive.
- With highlight support on, a click in another visual doesn't filter this one. Power BI asks for **all** rows (up to the cap) with measures computed twice, unfiltered and highlighted. On a 60k-row cap that's the most expensive query shape the visual can trigger, and it runs on every cross-highlight.
- **Verify:** in the service, open Performance Analyzer and click a bar in another visual. Then compare this visual's DAX query and row count with `supportsHighlight` on and off.

**Fix:** If the table mapping really receives no highlights, remove `supportsHighlight`. The dimming in highlight mode is dead code then, and cross-filters will filter the query to fewer rows. If highlights do arrive, keep the feature but rely on fix 1's lower cap.

### 3. `persistProperties` inside `update()` — **ISSUE, Med (High if it repeats in view mode)**
- `src/visual.ts:1061-1071` `configureSeveritySlots()` runs on every `update()`. When a severity name has no slot yet, it calls `host.persistProperties` (severityCard.indexMap).
- `src/visual.ts:1163-1171` `configureColorsByMeasureCard()` also persists from `update()`, but only when format-pane values differ from the stored blob. That's after a user edit, so it's fine.
- Each persist causes another `update()` across the visual. In edit mode this settles after one round. In **embedded view mode** a viewer can't save. If the host drops the write, `indexMap` never gets stored and the visual calls `persistProperties` again on **every** update where a new severity name appears, such as each slicer change that brings in a new severity value.
- **Verify:** embedded view-mode session with a severity field bound. Add a temporary counter and check it, or watch for repeated update events.

**Fix:** Persist only in edit mode (`options.editMode === EditMode.Advanced`, or check `host.hostCapabilities.allowInteractions` plus `viewMode`). In view mode, keep the computed `indexMap` in memory only. Also remember the last value sent, so the same map is never persisted twice.

---

## Full checklist

### 1. Query load / capacity

| Check | Result | Sev | Evidence | Fix |
|---|---|---|---|---|
| Data reduction limit | ISSUE | High | `top.count: 60000` | See Top 1 |
| Grain-raising roles | ISSUE | High | 11 roles, 7 `GroupingOrMeasure`; client re-aggregates `dataParser.ts:458` | See Top 1 |
| `supportsHighlight` | ISSUE (verify) | High | `capabilities.json`; `dataParser.ts:271` | See Top 2 |
| `fetchMoreData` paging | PASS | — | Not used anywhere in `src/`: one query per update, no runaway paging | — |
| Single mapping (no dual-mapping collision §11.1) | PASS | — | One `table` mapping | — |
| `applyJsonFilter` in loops / on update | PASS | — | Only in click handlers: `visual.ts:658`, `686` (clear is guarded so it only runs when a filter exists) | — |
| `select()` in loops / on update | PASS | — | Only in click / header / context handlers: `visual.ts:594, 652, 662, 759` | — |
| `persistProperties` on update | ISSUE | Med | `visual.ts:1064`, `1165` | See Top 3 |
| `persistProperties` per toolbar click | ISSUE | Low | `visual.ts:945` `onToolbarChange(…, commit=true)`; zoom +/- persists on **every** click (`toolbarManager.ts:235, 248`) | Debounce commit about 400 ms so 5 quick zoom clicks persist once |
| `general.filter` declared for `applyJsonFilter` (§5.8) | NOTE | — | `objects.general` has no `filter` property. Functional, not a perf issue: if filterTargets cross-filtering works in the service today, ignore this. If not, this is why. Out of scope here. | — |

### 2. Update loop

| Check | Result | Sev | Evidence | Fix |
|---|---|---|---|---|
| Hash gate (§P4) | PASS (partial) | — | `visual.ts:267-271` skips `render()` when data + settings are unchanged | — |
| Work **before** the gate | ISSUE | Med | `parseData()` runs on every update before the gate (`visual.ts:223`): copies all rows (`dataParser.ts:270`), formats every value, builds one selection id per row (`dataParser.ts:411`, §P37 not applied) and the search strings. A resize or format-pane tweak re-parses up to 60k rows. | Gate the parse on `options.type`: when it lacks `VisualUpdateType.Data`, reuse `this.parsedData`. Build selection ids lazily (§P37). |
| `dataHash()` cost | ISSUE | Med | `visual.ts:1363-1370` builds one string over every cell; called in `update()` **and** again at the end of `render()` (`visual.ts:541`) | Hash the data once per data update (cache it with `parsedData`), and hash only settings on non-data updates |
| Reacts to `VisualUpdateType` | ISSUE | Med | `VisualUpdateType` imported (`visual.ts:12`), never used | As above |
| Resize path | ISSUE | Med | Resize update re-parses (above), **and** the `ResizeObserver` (`visual.ts:184-189`) then calls `render()`, a full DOM rebuild. One resize = parse + hash + rebuild. | On resize-only updates, skip the parse. The 60 ms RO throttle is good (§P13); keep it as the single resize path. |
| Zoom / format changes rebuild DOM | ISSUE | Med | `onToolbarChange` sets `lastHash = ""` then `render()` (`visual.ts:948-949`). Zoom is a CSS `zoom` value (`visual.ts:559`), yet each click rebuilds every cell. | For zoom only, call `applyScales()` and skip `grid.render()` |
| Inner try/catch (§4.3) | PASS | — | `visual.ts:222-228` around `parseData`, outer try/finally | — |
| `renderingStarted` / `renderingFinished` | PASS | — | `visual.ts:193`, `282` (in `finally`, so it always fires, landing page included) | — |
| `renderingFailed` | ISSUE | Low | Parse error (`visual.ts:224-227`) and outer catch (`277-278`) still report `renderingFinished`. The embedded `rendered` event says success on a failed render. | Call `renderingFailed(options, String(e))` in both catches and skip `renderingFinished` there |

### 3. Client-side cost

| Check | Result | Sev | Evidence | Fix |
|---|---|---|---|---|
| Virtualisation | ISSUE | Med | `gridManager.ts:378-381` clears all panes and re-creates one div per cell (+ sub-boxes / badges) every render; no windowing | With the cap at 10k (Top 1) it stays usable. Real fix = row virtualisation; only worth it if users need >5k cells. |
| Listeners per cell | ISSUE | Med | Each cell gets click + contextmenu + mouseenter/mousemove/mouseleave (`gridManager.ts:1011-1020`, `tooltipManager.ts:17-23`); ~5 closures × cells, rebuilt every render | Delegate: one listener each on `this.data`, resolve the cell by `data-key` |
| Listener leak (toolbar) | ISSUE | Med | `toolbarManager.ts:162` adds a capture `click` listener to `document` on **every** toolbar render and never removes it. The comment says the re-render drops it, but nothing does. Each holds the old DOM, so memory grows and every click runs N stale handlers. | Keep the handler in a field; `removeEventListener` before adding (or add once in the constructor) |
| Search input | ISSUE | Low | `searchManager.ts:41` runs a filter + full grid rebuild on every keystroke | Debounce ~150 ms |
| O(n²) loops | PASS | — | Cell lookup uses `cellByKey` Map (`gridManager.ts:388`); totals / sort are O(rows × cols) = O(cells) | — |
| `Math.max(...rowCells)` | NOTE | Low | `gridManager.ts:625` spreads a row; breaks only above ~100k columns, which the cap rules out | — |
| Scroll / mousemove throttling (§P13) | PASS | — | Scroll sync is passive (`gridManager.ts:149-152`); tooltip mousemove throttled 50 ms (`tooltipManager.ts:18-20`); resize throttled 60 ms | — |
| Animations | PASS | — | CSS animations capped by `maxAnimatedCells` (default 100, `formattingSettings.ts:43`); reorder timers cleared on re-render (`gridManager.ts:276-277`); no rAF loops, no `setInterval` | — |
| `destroy()` | ISSUE | Low | `visual.ts:1585` is empty: the `ResizeObserver` isn't disconnected, `window` keydown/keyup (`gridManager.ts:174, 186`), `message` (`wpExport.ts:72`) and banner / flash timers stay. The sandbox iframe usually goes with the visual, so impact is small. | Disconnect RO, remove window listeners, clear timers |
| Bundle size | PASS | — | `dist/…1.0.20.0.pbiviz` = 155 KB; deps: core-js, formattingmodel, formattingutils, tooltiputils; xlsx / pdf written in-house (no SheetJS / jsPDF) | — |

### 4. Embedded specifics

| Check | Result | Sev | Evidence | Fix |
|---|---|---|---|---|
| Export path (§6.8) | PASS | — | `wpExport.ts`: `downloadService` when `Allowed`, otherwise `postMessage` to the embedding page, then a direct-download attempt. Built from rendered DOM + `parsedData` (`visual.ts:972`), **no extra queries**. | — |
| Network calls | PASS | — | No `fetch` / XHR / `WebAccess`; `http` strings in `src/` are only XML namespaces (`xlsx.ts`) and the filter `$schema` | — |
| Privileges | PASS | — | `[{ "name": "ExportContent", "essential": false }]` only | — |
| `connect()` ping per update | NOTE | Low | `visual.ts:280` → `wpExport.ts:65-89` posts a message to every ancestor frame on each update until the page answers (never, in non-Workpacks embeds). Cheap, no network. | Optional: stop pinging after ~5 attempts |
| Many instances on a page | PASS (with Top 1) | — | No shared global timers; each instance = 1 query, 1 RO, 2 window listeners. The capacity risk scales with the per-visual row cap, so Top 1 is the lever. | — |
| `console.info/warn` in `src/` | NOTE | Low | `wpExport.ts:55, 77, 119, 122, 161` (AppSource asks for none) | Remove or guard if submitting to AppSource |

---

## Recommended fix order
1. Lower `top.count` to 10,000 + cap `tooltips` + truncation banner (Top 1). *Capacity.*
2. Verify, then remove or keep `supportsHighlight` (Top 2). *Capacity.*
3. Persist severity `indexMap` only in edit mode, never the same value twice (Top 3). *Capacity.*
4. Skip parse + hash on non-data updates (`VisualUpdateType`), lazy selection ids (§P37). *Client.*
5. Fix the toolbar `document` listener leak; zoom without a rebuild; debounce zoom persist and search. *Client.*
6. `renderingFailed` on errors; fill in `destroy()`. *Hygiene.*
