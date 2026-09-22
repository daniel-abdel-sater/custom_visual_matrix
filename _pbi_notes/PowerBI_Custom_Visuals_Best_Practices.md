**Power BI Custom Visuals**

Best Practice Approaches

*38 optimal patterns across 8 feature categories*

*Based on a production Gauge visual implementation*

**Feature Index**

**Core Visual (6)**

> 1\. Multiple SVG gauge arcs from categorical dataView
>
> 2\. Auto-computed Overall gauge (sum across categories)
>
> 3\. Mini detail tables per gauge with scrollable rows
>
> 4\. Threshold-based arc coloring (low/mid/high)
>
> 5\. Configurable arc thickness, needle, typography
>
> 6\. Dark/light mode toggle

**Selection & Interaction (7)**

> 7\. Click selection with dimming (non-selected → 30% opacity)
>
> 8\. Ctrl+Click multi-selection
>
> 9\. Table row selection with parent card highlight
>
> 10\. Selection rehydration across re-renders (declarative state
> pattern)
>
> 11\. Cross-filtering via selectionManager
>
> 12\. Drillthrough via right-click context menu
>
> 13\. Default + canvas tooltip support

**Highlight Mode (4)**

> 14\. Read Power BI highlight data from dataView
>
> 15\. Dim non-highlighted gauges
>
> 16\. Highlight diff tracking (prev vs current for incremental scroll)
>
> 17\. Filter→highlight mode switch detection at 3+ values

**Scrolling (8)**

> 18\. Drag-to-scroll horizontal navigation
>
> 19\. Edge-hover auto-scroll
>
> 20\. Seamless auto-scroll loop (clone-based infinite)
>
> 21\. Scroll snap between gauge view and table view (translateY)
>
> 22\. Sync scroll across all cards (custom DOM events)
>
> 23\. Auto-scroll to filtered/highlighted gauge with speed control
>
> 24\. Scroll position preservation across re-renders
>
> 25\. Category diff + highlight diff for incremental scroll target

**Toolbar (3)**

> 26\. In-visual toolbar with % toggle (format pane sync, no
> persistProperties loop)
>
> 27\. Sync scroll toggle in toolbar
>
> 28\. Icon + label + switch layout for toggles

**Scaling (5)**

> 29\. Auto/Fixed scale mode via format pane dropdown
>
> 30\. CSS variable \--s for structural elements
>
> 31\. JS multiplication for format-pane-controlled font sizes
>
> 32\. Configurable reference size, min/max scale
>
> 33\. Conditional input visibility based on mode

**Format Pane (1)**

> 34\. Format Pane with 9 cards (General, Gauge, Needle, Table, Colors,
> Spacing, Typography, Scale, Scroll)

**Other (4)**

> 35\. Dynamic card width from text measurement
>
> 36\. Show as % toggle (value/max × 100)
>
> 37\. Custom multi-color icon (triple-row gauge design)
>
> 38\. Table row filtering by category (group.by global groups)

**Core Visual**

**1. Multiple SVG gauge arcs from categorical dataView**

**Problem:** *How do you map categorical data from Power BI\'s dataView
to multiple SVG arcs cleanly?*

**Best Practice Approach**

Parse \`dataView.categorical.categories\[0\].values\` and
\`dataView.categorical.values\[n\].values\` once in \`update()\`. Store
a normalized array of \`{ label, value, max, index }\` objects in your
visual class and pass it to a single render function. Never query the
DOM during render --- derive everything from that array.

**Code Example**

> const cats = dv.categorical.categories\[0\].values;
>
> const vals = dv.categorical.values\[0\].values;
>
> const maxVals = dv.categorical.values\[1\]?.values ?? \[\];
>
> this.dataPoints = cats.map((label, i) =\> ({
>
> label: String(label),
>
> value: vals\[i\] ?? 0,
>
> max: maxVals\[i\] ?? 100,
>
> selectionId: this.selectionIdBuilder
>
> .withCategory(dv.categorical.categories\[0\], i)
>
> .createSelectionId(),
>
> }));
>
> **Pro Tip:** Build all selectionIds during parsing so they are ready
> for cross-filtering without re-parsing.
>
> **Avoid:** Never call \`host.createSelectionIdBuilder()\` inside a
> \`requestAnimationFrame\` or async callback --- Power BI may have
> moved on to a new update by then.

*Tags: #dataView #SVG #rendering #categorical*

**2. Auto-computed Overall gauge (sum across categories)**

**Problem:** *How do you add a synthetic \'Overall\' gauge without
polluting the real data mapping?*

**Best Practice Approach**

After parsing real data points, compute an overall record separately and
prepend/append it to the render list. Keep it clearly flagged as
\`isSynthetic: true\` so selection and highlighting logic can skip it.
Never create a Power BI selectionId for it.

**Code Example**

> const overall = {
>
> label: \"Overall\",
>
> value: this.dataPoints.reduce((s, d) =\> s + d.value, 0),
>
> max: this.dataPoints.reduce((s, d) =\> s + d.max, 0),
>
> isSynthetic: true,
>
> };
>
> this.renderPoints = \[overall, \...this.dataPoints\];
>
> **Pro Tip:** Drive the \'Overall\' label text from a Format Pane
> setting so report authors can rename it.
>
> **Avoid:** Do not assign a DOM click handler to the synthetic gauge
> that calls selectionManager --- it will throw because there is no
> selectionId.

*Tags: #aggregation #synthetic data #rendering*

**3. Mini detail tables per gauge with scrollable rows**

**Problem:** *How do you embed per-gauge tables that scroll
independently without layout jank?*

**Best Practice Approach**

Render each mini-table inside a \`\<div style=\'overflow-y:auto;
max-height: Xpx\'\>\`. Drive the \`max-height\` from a Format Pane
setting (Table → Max rows visible). Use CSS \`contain: strict\` on the
scroll container to isolate repaint. Never use \`\<table\>\` elements
with \`position:sticky\` headers inside a scrolling flex container ---
use \`\<div\>\` rows with \`display:grid\` instead.

> **Pro Tip:** Sync all tables to the same column widths by measuring
> the widest cell once after first render, then applying it via a CSS
> custom property.
>
> **Avoid:** Avoid native \`\<table\>\` scroll because \`overflow-y\` on
> \`\<tbody\>\` is broken in older WebView2 versions shipped with older
> Power BI Desktop builds.

*Tags: #table #scrolling #layout #CSS*

**4. Threshold-based arc coloring (low/mid/high)**

**Problem:** *How do you apply dynamic threshold colors that respect
Format Pane settings?*

**Best Practice Approach**

Store three color settings (low, mid, high) and two numeric thresholds
from the Format Pane. In your render function compute \`const zone =
value/max \< t1 ? \'low\' : value/max \< t2 ? \'mid\' : \'high\'\`.
Apply the corresponding color as the SVG \`stroke\` attribute --- never
use CSS classes for this because Power BI\'s format pane returns live
color objects, not class names.

**Code Example**

> function arcColor(ratio, settings) {
>
> if (ratio \< settings.thresholdLow) return settings.colorLow;
>
> if (ratio \< settings.thresholdHigh) return settings.colorMid;
>
> return settings.colorHigh;
>
> }
>
> **Pro Tip:** Use Power BI\'s \`ColorHelper\` utility to ensure colors
> pass accessibility contrast checks automatically.
>
> **Avoid:** Do not hard-code #ff0000 as default low color --- always
> fall back to \`host.colorPalette.getColor(\'low\').value\` so the
> visual respects custom themes.

*Tags: #colors #thresholds #format pane #SVG*

**5. Configurable arc thickness, needle, typography**

**Problem:** *How do you wire Format Pane sliders and color pickers
cleanly to SVG attributes?*

**Best Practice Approach**

Declare all visual settings in a single \`VisualSettings\` class that
extends \`DataViewObjectsParser\`. In \`update()\` call
\`VisualSettings.parse\<VisualSettings\>(dataView)\` once and store the
result. Derive all SVG geometry from those settings in a pure
\`computeLayout(settings, containerSize)\` function so rendering is
fully deterministic and testable.

**Code Example**

> class VisualSettings extends DataViewObjectsParser {
>
> public gauge = new GaugeSettings();
>
> public needle = new NeedleSettings();
>
> public typography = new TypographySettings();
>
> }
>
> // In update():
>
> this.settings = VisualSettings.parse(options.dataViews\[0\]);
>
> this.render();
>
> **Pro Tip:** Place \`computeLayout()\` in a separate file with zero
> Power BI imports so you can unit test it with plain Jest.
>
> **Avoid:** Do not read \`options.dataViews\[0\].metadata.objects\`
> directly --- \`DataViewObjectsParser\` handles missing keys and type
> coercion for you.

*Tags: #format pane #settings #SVG #architecture*

**6. Dark/light mode toggle**

**Problem:** *How do you support both dark and light mode correctly?*

**Best Practice Approach**

Read \`host.colorPalette.isHighContrast\` and
\`host.colorPalette.background.value\` on every \`update()\` call.
Derive whether dark mode is active by computing the luminance of the
background color rather than trusting any user toggle --- the report
theme controls the real background. Expose a Format Pane override only
as a last resort.

**Code Example**

> function isDark(hexColor) {
>
> const r = parseInt(hexColor.slice(1,3),16);
>
> const g = parseInt(hexColor.slice(3,5),16);
>
> const b = parseInt(hexColor.slice(5,7),16);
>
> return (0.299\*r + 0.587\*g + 0.114\*b) \< 128;
>
> }
>
> const dark = isDark(host.colorPalette.background.value);
>
> **Pro Tip:** Use CSS custom properties (\--gauge-bg, \--gauge-text)
> toggled by a .dark class on your root container. Flip the class based
> on luminance so all child elements adapt in one operation.
>
> **Avoid:** Do not hard-code any color --- Power BI high-contrast mode
> replaces all colors, and hard-coded values will fail accessibility
> audits.

*Tags: #dark mode #theming #accessibility #colors*

**Selection & Interaction**

**7. Click selection with dimming (non-selected → 30% opacity)**

**Problem:** *How do you implement click selection with proper opacity
dimming?*

**Best Practice Approach**

On click, call \`this.selectionManager.select(selectionId, false)\` for
single select. Then reconcile the visual state by checking
\`this.selectionManager.hasSelection()\`. Apply \`opacity: 0.3\` to all
non-selected gauges using a CSS class rather than inline styles so it
can be transitioned smoothly. Never use \`display:none\` --- it breaks
layout.

**Code Example**

> gaugeEl.addEventListener(\'click\', async (e) =\> {
>
> e.stopPropagation();
>
> await this.selectionManager.select(dp.selectionId, false);
>
> this.syncSelectionState();
>
> });
>
> syncSelectionState() {
>
> const selected = this.selectionManager.getSelectionIds();
>
> this.gaugeEls.forEach((el, i) =\> {
>
> el.classList.toggle(\'dimmed\', selected.length \> 0
>
> && !selected.some(s =\> s.equals(this.dataPoints\[i\].selectionId)));
>
> });
>
> }
>
> **Pro Tip:** CSS: \`.dimmed { opacity: 0.3; transition: opacity 150ms
> ease; }\`
>
> **Avoid:** Always \`await\` \`selectionManager.select()\` before
> calling \`getSelectionIds()\` --- the selection is asynchronous and
> the IDs are not updated synchronously.

*Tags: #selection #opacity #CSS #interaction*

**8. Ctrl+Click multi-selection**

**Problem:** *How do you support Ctrl+Click multi-selection correctly?*

**Best Practice Approach**

Pass \`e.ctrlKey \|\| e.metaKey\` as the second argument to
\`selectionManager.select()\`. This is the entire API contract --- Power
BI handles the rest. Do not maintain your own selected-IDs array; always
read back from \`selectionManager.getSelectionIds()\` after the await.

**Code Example**

> gaugeEl.addEventListener(\'click\', async (e) =\> {
>
> const multiSelect = e.ctrlKey \|\| e.metaKey;
>
> await this.selectionManager.select(dp.selectionId, multiSelect);
>
> this.syncSelectionState();
>
> });
>
> **Pro Tip:** Consider also handling \`e.shiftKey\` for range-select if
> your data is ordered (e.g., time-series categories).
>
> **Avoid:** Never track selected IDs in your own Set\<ISelectionId\>
> --- it will drift from the real selection state when Power BI external
> filters change the selection.

*Tags: #selection #multi-select #interaction*

**9. Table row selection with parent card highlight**

**Problem:** *How do you link table row clicks back to parent gauge card
highlighting?*

**Best Practice Approach**

Each table row should carry the same \`ISelectionId\` as its parent
gauge. On row click, call the same \`selectionManager.select()\` path
and then run \`syncSelectionState()\` which already handles card-level
highlighting. Keep the table and card highlight logic in the same sync
function --- single source of truth.

> **Pro Tip:** Add a \`data-selection-id\` attribute to both the row and
> the card using the selectionId\'s key string so you can query them
> together.
>
> **Avoid:** Do not use separate boolean flags for \'table-selected\' vs
> \'card-selected\' --- they will inevitably get out of sync.

*Tags: #selection #table #interaction*

**10. Selection rehydration across re-renders (declarative state
pattern)**

**Problem:** *How do you preserve selection state across \`update()\`
calls triggered by Power BI?*

**Best Practice Approach**

Never store selection state in DOM attributes. On every \`update()\`
call, immediately after parsing data, call \`syncSelectionState()\`
before touching the DOM. This is the declarative pattern: data → state →
DOM. The \`selectionManager\` is your persistent state store across
renders.

**Code Example**

> update(options) {
>
> this.parseData(options.dataViews\[0\]);
>
> this.render(); // builds DOM fresh
>
> this.syncSelectionState(); // reconcile selection on top
>
> this.syncScrollPos(); // restore scroll position
>
> }
>
> **Pro Tip:** Store any extra persistent UI state (scroll position,
> zoom level) in instance variables on your visual class, not in the
> DOM.
>
> **Avoid:** Do not rely on \`options.type === VisualUpdateType.Data\`
> to skip re-syncing selection --- Power BI also calls \`update()\` for
> resize events that may rebuild your DOM.

*Tags: #selection #state management #architecture*

**11. Cross-filtering via selectionManager**

**Problem:** *How do you implement cross-filtering that affects other
visuals on the page?*

**Best Practice Approach**

Call \`selectionManager.select()\` --- Power BI propagates the selection
to all other visuals automatically as cross-filtering. You do not need
to call any additional API. The key is to call
\`selectionManager.clear()\` when the user clicks on the visual
background (canvas), not just when they click an already-selected gauge.

**Code Example**

> this.rootEl.addEventListener(\'click\', async (e) =\> {
>
> if (e.target === this.rootEl) {
>
> await this.selectionManager.clear();
>
> this.syncSelectionState();
>
> }
>
> });
>
> **Pro Tip:** Register the clear handler on the root container, not
> \`document\` --- Power BI visuals run in iframes and \`document\`
> click events may not fire as expected.
>
> **Avoid:** Do not call \`selectionManager.clear()\` inside
> \`update()\` --- Power BI calls \`update()\` in response to your own
> selection changes, creating an infinite loop.

*Tags: #cross-filtering #selection #interaction*

**12. Drillthrough via right-click context menu**

**Problem:** *How do you add a right-click drillthrough context menu
correctly?*

**Best Practice Approach**

Use \`selectionManager.showContextMenu(selectionId, mouseEvent)\` on
right-click --- this opens Power BI\'s native context menu which
includes drillthrough automatically. Do not build your own context menu;
the native one picks up report-level drillthrough pages automatically.

**Code Example**

> gaugeEl.addEventListener(\'contextmenu\', (e) =\> {
>
> e.preventDefault();
>
> this.selectionManager.showContextMenu(dp.selectionId, {
>
> x: e.clientX,
>
> y: e.clientY,
>
> });
>
> });
>
> **Pro Tip:** Also show the context menu on long-press for touch/mobile
> Power BI app support.
>
> **Avoid:** Do not block \`contextmenu\` on the root element --- only
> intercept it on specific data elements, otherwise you break browser
> dev tools right-click when debugging.

*Tags: #drillthrough #context menu #interaction*

**13. Default + canvas tooltip support**

**Problem:** *How do you support both default Power BI tooltips and
custom canvas tooltips?*

**Best Practice Approach**

For default tooltips use \`host.tooltipService.show()\` / \`hide()\`
with \`ITooltipEventArgs\`. For report-page (canvas) tooltips, call the
same API but include \`isTouchEvent: false, identities:
\[selectionId\]\` --- Power BI will automatically show the linked
tooltip page if the report author configured one, or fall back to
default.

**Code Example**

> gaugeEl.addEventListener(\'mousemove\', (e) =\> {
>
> this.host.tooltipService.show({
>
> dataItems: \[
>
> { displayName: dp.label, value: String(dp.value) },
>
> { displayName: \'Max\', value: String(dp.max) },
>
> \],
>
> identities: \[dp.selectionId\],
>
> coordinates: \[e.clientX, e.clientY\],
>
> isTouchEvent: false,
>
> });
>
> });
>
> gaugeEl.addEventListener(\'mouseleave\', () =\> {
>
> this.host.tooltipService.hide({ immediately: false, isTouchEvent:
> false });
>
> });
>
> **Pro Tip:** Debounce \`mousemove\` to 50ms --- tooltipService.show()
> is cheap but firing 60 times/second can impact scroll performance.
>
> **Avoid:** Never call \`tooltipService.show()\` inside a
> \`requestAnimationFrame\` loop --- the tooltip coordinates must map to
> real mouse position, not a deferred frame.

*Tags: #tooltip #interaction #API*

**Highlight Mode**

**14. Read Power BI highlight data from dataView**

**Problem:** *How do you read and use Power BI\'s highlight data
correctly?*

**Best Practice Approach**

Check \`dataView.categorical.values\[n\].highlights\` --- this array is
non-null when a highlight is active. Each entry is either the
highlighted value or \`null\` for non-highlighted rows. Use \`highlight
!== null\` as your highlight predicate, not \`highlight \> 0\`, because
zero-value highlights are valid.

**Code Example**

> const highlights = dv.categorical.values\[0\].highlights;
>
> this.dataPoints = cats.map((label, i) =\> ({
>
> label: String(label),
>
> value: vals\[i\] ?? 0,
>
> highlightValue: highlights ? (highlights\[i\] ?? null) : null,
>
> isHighlighted: highlights ? highlights\[i\] !== null : null,
>
> }));
>
> **Pro Tip:** When \`highlights\` is null entirely (no active
> highlight), treat all data points as equally visible --- do not dim
> anything.
>
> **Avoid:** Do not conflate selection state and highlight state ---
> they are independent. A gauge can be selected (by user click) and
> simultaneously un-highlighted (by a slicer from another visual).

*Tags: #highlight #dataView #filtering*

**15. Dim non-highlighted gauges**

**Problem:** *How do you visually differentiate highlighted vs
non-highlighted gauges?*

**Best Practice Approach**

When \`highlights\` array is present, apply a \`not-highlighted\` CSS
class to all gauges where \`isHighlighted === false\`. Apply it to the
card wrapper, not individual SVG elements, so the entire card (arc,
needle, table) dims together in a single CSS operation.

> **Pro Tip:** Use \`opacity: 0.25\` for non-highlighted (stronger than
> selection dimming at \`0.3\`) so users can distinguish between the two
> states visually.
>
> **Avoid:** Do not try to animate the highlight transition with GSAP or
> Framer --- Power BI may call \`update()\` many times per second during
> slicer drag, making JS animation timers pile up.

*Tags: #highlight #opacity #CSS*

**16. Highlight diff tracking (prev vs current for incremental scroll)**

**Problem:** *How do you detect which gauge just became highlighted to
auto-scroll to it?*

**Best Practice Approach**

Store \`prevHighlightedIds: Set\<string\>\` on your visual class. On
each \`update()\`, compute \`newlyHighlighted =
currentHighlightedIds.difference(prevHighlightedIds)\`. If
\`newlyHighlighted.size \> 0\`, scroll to the first newly highlighted
gauge. Update \`prevHighlightedIds\` at the end of \`update()\`.

**Code Example**

> const currSet = new Set(this.dataPoints
>
> .filter(d =\> d.isHighlighted)
>
> .map(d =\> d.label));
>
> const newlyHighlighted = \[\...currSet\]
>
> .filter(id =\> !this.prevHighlightedSet.has(id));
>
> if (newlyHighlighted.length) this.scrollTo(newlyHighlighted\[0\]);
>
> this.prevHighlightedSet = currSet;
>
> **Pro Tip:** Only auto-scroll if the visual is the \'target\' of the
> highlight (not the source). Detect this by checking if
> \`this.selectionManager.hasSelection()\` is false.
>
> **Avoid:** Reset \`prevHighlightedSet\` to empty when \`highlights\`
> is null --- otherwise stale IDs persist and cause false-positive
> \'newly highlighted\' detections on the next filter.

*Tags: #highlight #diff #scrolling #state management*

**17. Filter→highlight mode switch detection at 3+ values**

**Problem:** *How do you detect when Power BI switches from \'filter\'
to \'highlight\' mode?*

**Best Practice Approach**

Power BI uses highlight mode (not filter) when 3 or more values are
selected in a multi-select slicer. Detect this by counting
\`highlights.filter(h =\> h !== null).length\`. If \`\> 2\`, you are in
highlight mode. Below 3, Power BI may filter the dataView instead.
Handle both states gracefully --- your visual should dim (highlight
mode) or re-render with fewer data points (filter mode).

> **Pro Tip:** Log
> \`dataView.categorical.values\[0\].highlights?.length\` vs
> \`dataView.categorical.categories\[0\].values.length\` during
> development to understand when Power BI switches modes.
>
> **Avoid:** This threshold is a documented Power BI behavior but has
> changed between versions. Always test with 1, 2, 3, and 5+ selected
> values during QA.

*Tags: #highlight #filter #Power BI behavior*

**Scrolling**

**18. Drag-to-scroll horizontal navigation**

**Problem:** *How do you implement drag-to-scroll without breaking Power
BI selection events?*

**Best Practice Approach**

Track \`pointerdown\`, \`pointermove\`, \`pointerup\` on the scroll
container. Only activate scroll-drag if the pointer moves more than 5px
--- otherwise treat it as a click for selection. Use
\`el.setPointerCapture(e.pointerId)\` so the drag works even when the
pointer leaves the container.

**Code Example**

> let startX, scrollLeft, dragging = false;
>
> container.addEventListener(\'pointerdown\', e =\> {
>
> startX = e.clientX;
>
> scrollLeft = container.scrollLeft;
>
> container.setPointerCapture(e.pointerId);
>
> });
>
> container.addEventListener(\'pointermove\', e =\> {
>
> if (!container.hasPointerCapture(e.pointerId)) return;
>
> const dx = e.clientX - startX;
>
> if (Math.abs(dx) \> 5) dragging = true;
>
> if (dragging) container.scrollLeft = scrollLeft - dx;
>
> });
>
> container.addEventListener(\'pointerup\', () =\> { dragging = false;
> });
>
> **Pro Tip:** Add \`user-select: none; cursor: grab\` to the container
> CSS while dragging to provide tactile feedback.
>
> **Avoid:** Do not use \`mousedown\`/\`mousemove\` --- they do not fire
> on touch, breaking mobile Power BI app usage.

*Tags: #scrolling #drag #pointer events #interaction*

**19. Edge-hover auto-scroll**

**Problem:** *How do you implement edge-hover auto-scroll without CPU
thrashing?*

**Best Practice Approach**

On \`mousemove\` over the container, check if the pointer is within an
\'edge zone\' (e.g., 60px from left/right edge). If so, start a
\`requestAnimationFrame\` loop that increments \`scrollLeft\` by a speed
proportional to proximity to the edge. Cancel the RAF when the pointer
leaves the zone or the container.

**Code Example**

> let rafId = null;
>
> container.addEventListener(\'mousemove\', (e) =\> {
>
> const rect = container.getBoundingClientRect();
>
> const proximity = Math.min(e.clientX - rect.left, rect.right -
> e.clientX);
>
> const dir = e.clientX - rect.left \< 60 ? -1 : e.clientX \>
> rect.right - 60 ? 1 : 0;
>
> if (dir !== 0) {
>
> const speed = (60 - Math.min(proximity, 60)) / 4;
>
> if (!rafId) rafId = requestAnimationFrame(function scroll() {
>
> container.scrollLeft += dir \* speed;
>
> rafId = requestAnimationFrame(scroll);
>
> });
>
> } else {
>
> if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
>
> }
>
> });
>
> **Pro Tip:** Expose \'edge zone size\' and \'max speed\' as Format
> Pane settings in your Scroll card.
>
> **Avoid:** Always cancel the RAF in \`mouseleave\` and in your
> visual\'s \`destroy()\` method --- leaked animation frames will keep
> running even after the visual is removed from the canvas.

*Tags: #scrolling #auto-scroll #animation #RAF*

**20. Seamless auto-scroll loop (clone-based infinite)**

**Problem:** *How do you create an infinite looping scroll without
visible jumps?*

**Best Practice Approach**

Clone all gauge cards and append the clones after the originals. When
\`scrollLeft\` reaches the end of the original set (approx.
\`originalWidth\`), instantly jump \`scrollLeft\` back to \`0\` without
animation. Because the clones look identical to the originals, the jump
is invisible.

**Code Example**

> const origWidth = this.gaugesContainer.scrollWidth / 2;
>
> rafId = requestAnimationFrame(function autoScroll() {
>
> container.scrollLeft += scrollSpeed;
>
> if (container.scrollLeft \>= origWidth) {
>
> container.scrollLeft = 0; // instant, invisible jump
>
> }
>
> rafId = requestAnimationFrame(autoScroll);
>
> });
>
> **Pro Tip:** Apply \`overflow: hidden\` on the outer container and
> \`overflow-x: scroll\` on the inner so the scrollbar is never visible
> during infinite scroll.
>
> **Avoid:** Do not use \`scrollIntoView()\` or \`scrollTo({ behavior:
> \'smooth\' })\` in the RAF loop --- it fights your direct
> \`scrollLeft\` manipulation and causes jitter.

*Tags: #scrolling #infinite scroll #animation #clone*

**21. Scroll snap between gauge view and table view (translateY)**

**Problem:** *How do you snap between a gauge view and a table view per
card?*

**Best Practice Approach**

Wrap the gauge SVG and the table in an inner \`div\` with \`height:
200%\` and \`transition: transform 300ms ease\`. Toggling between views
means setting \`transform: translateY(0)\` vs \`translateY(-50%)\`. This
avoids DOM re-creation and performs on the GPU compositor thread.

**Code Example**

> /\* CSS \*/
>
> .card-inner {
>
> height: 200%;
>
> transition: transform 300ms cubic-bezier(0.4, 0, 0.2, 1);
>
> }
>
> .card-inner.table-view { transform: translateY(-50%); }
>
> /\* JS \*/
>
> card.addEventListener(\'click\', () =\> {
>
> inner.classList.toggle(\'table-view\');
>
> });
>
> **Pro Tip:** Use \`will-change: transform\` on \`.card-inner\` only
> during the transition (add/remove it programmatically) to avoid
> unnecessary layer promotion.
>
> **Avoid:** Do not use \`height\` animations or \`display: none\` for
> the toggle --- height animation triggers layout, \`display: none\`
> breaks scroll position memory.

*Tags: #scrolling #animation #CSS #transform #layout*

**22. Sync scroll across all cards (custom DOM events)**

**Problem:** *How do you synchronize scroll position across multiple
card table views?*

**Best Practice Approach**

When any card\'s inner table scrolls, dispatch a
\`CustomEvent(\'sync-scroll\', { detail: { scrollTop } })\` on
\`document\`. All other card tables listen for this event and set their
\`scrollTop\` to match. Gate the listener with an \`isSyncing\` flag to
prevent re-entrant events.

**Code Example**

> let isSyncing = false;
>
> tableEl.addEventListener(\'scroll\', () =\> {
>
> if (isSyncing) return;
>
> document.dispatchEvent(new CustomEvent(\'sync-scroll\', {
>
> detail: { scrollTop: tableEl.scrollTop }
>
> }));
>
> });
>
> document.addEventListener(\'sync-scroll\', (e) =\> {
>
> isSyncing = true;
>
> allTableEls.forEach(t =\> { if (t !== tableEl) t.scrollTop =
> e.detail.scrollTop; });
>
> isSyncing = false;
>
> });
>
> **Pro Tip:** Use \`requestAnimationFrame\` to batch the sync writes if
> you have more than \~10 cards to avoid scroll jank on lower-end
> machines.
>
> **Avoid:** Do not use \`window\` as the event target --- Power BI may
> sandbox your visual\'s access to \`window\` events. Use a local
> EventEmitter or the visual\'s root DOM element instead.

*Tags: #scrolling #sync #events #DOM*

**23. Auto-scroll to filtered/highlighted gauge with speed control**

**Problem:** *How do you smoothly auto-scroll to a specific gauge when a
filter changes?*

**Best Practice Approach**

Compute the target \`scrollLeft\` from the gauge\'s \`offsetLeft\`. Use
a custom RAF-based easing loop (\`easeInOutQuad\`) rather than
\`scrollTo({ behavior: \'smooth\' })\` because the browser\'s smooth
scroll speed is not configurable and tends to be too slow for Power BI
interaction pacing.

**Code Example**

> function scrollTo(container, target, duration = 400) {
>
> const start = container.scrollLeft;
>
> const diff = target - start;
>
> const startTime = performance.now();
>
> requestAnimationFrame(function step(now) {
>
> const t = Math.min((now - startTime) / duration, 1);
>
> const ease = t \< 0.5 ? 2\*t\*t : -1+(4-2\*t)\*t; // easeInOutQuad
>
> container.scrollLeft = start + diff \* ease;
>
> if (t \< 1) requestAnimationFrame(step);
>
> });
>
> }
>
> **Pro Tip:** Expose a \'scroll speed\' multiplier (0.5x to 3x) in the
> Format Pane Scroll card so power users can tune it.
>
> **Avoid:** Cancel any in-progress auto-scroll RAF before starting a
> new one --- otherwise two concurrent scroll animations fight each
> other.

*Tags: #scrolling #animation #easing #RAF*

**24. Scroll position preservation across re-renders**

**Problem:** *How do you stop Power BI\'s \`update()\` calls from
resetting scroll position?*

**Best Practice Approach**

Store \`this.savedScrollLeft\` on your visual class before any DOM
rebuild. After the rebuild (end of \`render()\`), restore it. Use
\`requestAnimationFrame\` to defer the restore by one frame so the DOM
has finished painting.

**Code Example**

> render() {
>
> const savedLeft = this.container.scrollLeft;
>
> this.container.innerHTML = \'\'; // rebuild
>
> this.buildCards();
>
> requestAnimationFrame(() =\> {
>
> this.container.scrollLeft = savedLeft;
>
> });
>
> }
>
> **Pro Tip:** Also save and restore the vertical scroll of each card\'s
> table using a Map\<string, number\> keyed by category label.
>
> **Avoid:** Do not try to preserve scroll by diffing and patching the
> DOM (virtual DOM style) inside a Power BI visual --- it is
> significantly more complex than it is worth.

*Tags: #scrolling #state management #re-render*

**25. Category diff + highlight diff for incremental scroll target**

**Problem:** *How do you find which gauge is new or newly highlighted
without re-scanning everything?*

**Best Practice Approach**

Maintain two Set\<string\> instance variables: \`prevCategories\` and
\`prevHighlights\`. On each \`update()\`, compute the symmetric
difference. The first element in \`newCategories\` or \`newHighlights\`
is your scroll target. This is O(n) and avoids querying the DOM.

**Code Example**

> const currCats = new Set(this.dataPoints.map(d =\> d.label));
>
> const currHL = new
> Set(this.dataPoints.filter(d=\>d.isHighlighted).map(d=\>d.label));
>
> const newCat = \[\...currCats\].find(id =\> !this.prevCats.has(id));
>
> const newHL = \[\...currHL\].find(id =\> !this.prevHL.has(id));
>
> const scrollTarget = newHL ?? newCat;
>
> if (scrollTarget) this.scrollToGauge(scrollTarget);
>
> this.prevCats = currCats;
>
> this.prevHL = currHL;
>
> **Pro Tip:** Prioritize highlight diff over category diff ---
> highlight changes are more likely to be user-driven and warrant an
> immediate scroll response.
>
> **Avoid:** Clear \`prevCats\` and \`prevHL\` when \`options.type ===
> VisualUpdateType.All\` (full data reload) to avoid false scroll
> targets from stale diffs.

*Tags: #scrolling #diff #highlight #state management*

**Toolbar**

**26. In-visual toolbar with % toggle (format pane sync, no
persistProperties loop)**

**Problem:** *How do you sync an in-visual toolbar toggle with the
Format Pane without using persistProperties incorrectly?*

**Best Practice Approach**

Use \`host.persistProperties()\` with \`merge: true\` to write the
toggle state back to the visual\'s Format Pane object. This ensures the
state survives report save/reload. Do NOT use \`localStorage\` or any
other persistence mechanism --- they break in multi-session report
sharing.

**Code Example**

> togglePercent() {
>
> this.showAsPercent = !this.showAsPercent;
>
> this.host.persistProperties({
>
> merge: \[{
>
> objectName: \'toolbar\',
>
> selector: null,
>
> properties: { showAsPercent: this.showAsPercent }
>
> }\]
>
> });
>
> this.render();
>
> }
>
> **Pro Tip:** Read the persisted value from
> \`dataView.metadata.objects?.toolbar?.showAsPercent\` on every
> \`update()\` call --- always prefer the Format Pane value over your
> instance variable on first load.
>
> **Avoid:** Do not call \`persistProperties\` inside \`update()\` ---
> it triggers another \`update()\` call, creating an infinite loop. Only
> call it in response to user interactions.

*Tags: #toolbar #format pane #persistProperties #state management*

**27. Sync scroll toggle in toolbar**

**Problem:** *How do you wire a toolbar toggle to control sync scroll
behavior?*

**Best Practice Approach**

Same pattern as the % toggle --- use \`persistProperties\` to save the
sync-scroll boolean. In your scroll event handler, check
\`this.syncScroll\` before dispatching the sync event. The toggle just
flips the flag and re-persists.

> **Pro Tip:** Disable the sync-scroll toggle automatically when there
> is only one gauge visible --- show it grayed out with a tooltip
> explaining why.
>
> **Avoid:** Do not debounce the toolbar toggle --- users expect
> immediate visual feedback. The \`persistProperties\` call itself is
> async but does not need to complete before updating the UI.

*Tags: #toolbar #scrolling #sync #persistProperties*

**28. Icon + label + switch layout for toggles**

**Problem:** *How do you build an accessible, compact toolbar layout?*

**Best Practice Approach**

Use SVG icons (inline, not \<img\>) + \<span\> labels + CSS
\`role=\'switch\' aria-checked=\'true/false\'\` on the toggle button.
Build the toolbar as a \`\<div role=\'toolbar\' aria-label=\'Visual
controls\'\>\`. Use flexbox with \`gap\` for spacing. Derive all icon
sizes from your CSS scale variable (\--s) so the toolbar scales with the
visual.

> **Pro Tip:** Use \`title\` attributes on icon buttons and
> \`aria-label\` on the toolbar for screen-reader accessibility ---
> Power BI accessibility audits will flag missing labels.
>
> **Avoid:** Do not use native \`\<input type=\'checkbox\'\>\` for
> toggles --- styling it consistently across the Power BI WebView2
> versions is extremely fragile.

*Tags: #toolbar #accessibility #layout #CSS*

**Scaling**

**29. Auto/Fixed scale mode via format pane dropdown**

**Problem:** *How do you implement an auto vs fixed scaling mode
cleanly?*

**Best Practice Approach**

In your \`ScaleSettings\` class, add a \`mode: \'auto\' \| \'fixed\'\`
enum property and a \`referenceSize: number\`. In \`computeLayout()\`,
derive \`scale = mode === \'auto\' ? Math.min(containerWidth,
containerHeight) / referenceSize : fixedScale\`. Apply \`scale\`
consistently to all size-sensitive measurements.

**Code Example**

> const scale = settings.scale.mode === \'auto\'
>
> ? Math.min(vp.width, vp.height) / settings.scale.referenceSize
>
> : settings.scale.fixed;
>
> const arcRadius = 80 \* scale;
>
> const arcStroke = 12 \* scale;
>
> const fontSize = 14 \* scale;
>
> **Pro Tip:** Clamp \`scale\` between \`settings.scale.min\` and
> \`settings.scale.max\` to prevent extreme values on very small or very
> large canvases.
>
> **Avoid:** Do not use \`vw\`/\`vh\` or \`%\` units in your SVG ---
> Power BI\'s viewport is the visual container, not the browser window,
> so these units behave unexpectedly.

*Tags: #scaling #layout #format pane #responsive*

**30. CSS variable \--s for structural elements**

**Problem:** *How do you propagate a single scale value to all
CSS-controlled elements?*

**Best Practice Approach**

Set \`\--s\` on the root container element in every \`update()\` call:
\`this.rootEl.style.setProperty(\'\--s\', String(scale))\`. Then use
\`calc(var(\--s) \* 12px)\` syntax throughout your CSS for all
structural measurements. This makes the entire visual scale in one DOM
operation.

**Code Example**

> /\* In your CSS \*/
>
> .gauge-card {
>
> width: calc(var(\--s) \* 160px);
>
> padding: calc(var(\--s) \* 8px);
>
> }
>
> .gauge-label {
>
> font-size: calc(var(\--s) \* 13px);
>
> }
>
> **Pro Tip:** Only use \`\--s\` for structural layout dimensions. Use
> JS multiplication for font sizes that come from Format Pane settings
> (since they need to be dynamic).
>
> **Avoid:** Do not set \`\--s\` on \`document.documentElement\` ---
> Power BI may reuse the same page for multiple visuals and \`document\`
> is shared.

*Tags: #scaling #CSS variables #layout*

**31. JS multiplication for format-pane-controlled font sizes**

**Problem:** *How do you scale font sizes that come from the Format Pane
correctly?*

**Best Practice Approach**

Format Pane font size values are absolute (e.g., 14pt). Multiply them by
your \`scale\` factor in JS and apply the result as inline style
\`fontSize\` in px: \`el.style.fontSize =
(settings.typography.valueFontSize \* scale) + \'px\'\`. Do not use CSS
variables for these because the Format Pane value is dynamic.

> **Pro Tip:** Convert pt to px early: \`ptToPx = (pt) =\> pt \*
> (96/72)\`. Store this conversion in a shared utility.
>
> **Avoid:** Do not apply font size via SVG \`font-size\` attribute as a
> raw number --- SVG interprets it as pixels by default but this
> behavior differs between SVG versions and WebView2 builds.

*Tags: #scaling #typography #format pane #fonts*

**32. Configurable reference size, min/max scale**

**Problem:** *How do you expose reference size and scale bounds in the
Format Pane cleanly?*

**Best Practice Approach**

Add these four properties to your \`ScaleSettings\` object:
\`referenceSize\` (number, default 400), \`minScale\` (number, default
0.4), \`maxScale\` (number, default 3), \`fixedScale\` (number, default
1). In the Format Pane, show \`referenceSize\` only when mode is
\`auto\`, and \`fixedScale\` only when mode is \`fixed\` using
conditional \`condition\` in your capabilities.json.

**Code Example**

> // capabilities.json excerpt
>
> \"scale\": {
>
> \"displayName\": \"Scale\",
>
> \"properties\": {
>
> \"mode\": { \"type\": { \"enumeration\":
> \[{\"value\":\"auto\"},{\"value\":\"fixed\"}\] } },
>
> \"referenceSize\": { \"type\": { \"numeric\": true } },
>
> \"fixedScale\": { \"type\": { \"numeric\": true } }
>
> }
>
> }
>
> **Pro Tip:** Show a preview label in the visual displaying \'Scale:
> 1.2x\' so users can see the computed scale at a glance without needing
> to guess what the reference size means.
>
> **Avoid:** Do not allow \`referenceSize = 0\` --- it will produce
> \`Infinity\` in your scale formula. Always clamp to a minimum of 50.

*Tags: #scaling #format pane #capabilities*

**33. Conditional input visibility based on mode**

**Problem:** *How do you conditionally show/hide Format Pane properties
based on another property value?*

**Best Practice Approach**

Use the \`condition\` property in \`capabilities.json\` to hide
irrelevant inputs. Unfortunately Power BI\'s \`condition\` support is
limited to enum equality. For complex conditions, render a custom pane
or provide clear labels like \'(Auto mode only)\' in the property
display name as a workaround.

> **Pro Tip:** Until Power BI supports richer conditionals, use display
> name suffixes like \'(Auto)\' or \'(Fixed)\' to guide users. It is not
> elegant but it is reliable.
>
> **Avoid:** Do not use the \`condition\` key if you need to support
> older Power BI Desktop builds --- some builds silently ignore
> conditions and show all properties regardless.

*Tags: #format pane #capabilities #conditional UI*

**Format Pane**

**34. Format Pane with 9 cards (General, Gauge, Needle, Table, Colors,
Spacing, Typography, Scale, Scroll)**

**Problem:** *How do you organize a complex Format Pane without
overwhelming users?*

**Best Practice Approach**

Group by visual concern, not by implementation detail. Put the most-used
settings in the first 2-3 cards. Use nested \`DataViewObjectsParser\`
classes (one per card) to keep the code organized. Name the
\`objectName\` in \`capabilities.json\` to match your class name exactly
to avoid confusion.

**Code Example**

> class VisualSettings extends DataViewObjectsParser {
>
> public general = new GeneralSettings();
>
> public gauge = new GaugeSettings();
>
> public needle = new NeedleSettings();
>
> public table = new TableSettings();
>
> public colors = new ColorSettings();
>
> public spacing = new SpacingSettings();
>
> public typography = new TypographySettings();
>
> public scale = new ScaleSettings();
>
> public scroll = new ScrollSettings();
>
> }
>
> **Pro Tip:** Put destructive or advanced settings (Scale, Scroll) last
> --- less experienced users rarely need them and they can be
> intimidating.
>
> **Avoid:** Do not put more than 10 properties in a single card ---
> users stop reading after a certain cognitive load and assume settings
> don\'t exist.

*Tags: #format pane #capabilities #architecture #UX*

**Other**

**35. Dynamic card width from text measurement**

**Problem:** *How do you measure text width accurately to size gauge
cards dynamically?*

**Best Practice Approach**

Use an off-screen \`\<canvas\>\` with \`context.measureText()\` rather
than \`getBoundingClientRect()\` on real DOM elements. Canvas text
measurement does not trigger layout reflow and works before the element
is in the DOM. Create one \`CanvasRenderingContext2D\` per visual and
reuse it.

**Code Example**

> const canvas = document.createElement(\'canvas\');
>
> const ctx = canvas.getContext(\'2d\');
>
> function measureText(text, font) {
>
> ctx.font = font;
>
> return ctx.measureText(text).width;
>
> }
>
> const longestLabel = this.dataPoints.reduce((max, dp) =\> {
>
> const w = measureText(dp.label, \'13px Inter\');
>
> return w \> max ? w : max;
>
> }, 0);
>
> const cardWidth = Math.max(160, longestLabel + 32);
>
> **Pro Tip:** Cache the measured width per unique font string to avoid
> redundant measurements when rendering many identical cards.
>
> **Avoid:** Do not rely on \`ResizeObserver\` on text elements for
> width measurement --- it fires after layout, causing a frame of
> incorrectly-sized cards before correction.

*Tags: #layout #text measurement #canvas #performance*

**36. Show as % toggle (value/max × 100)**

**Problem:** *How do you implement a \'show as %\' toggle cleanly?*

**Best Practice Approach**

Create a pure formatting function \`formatValue(value, max,
showAsPercent, decimals)\` and call it at render time. Never store the
formatted value in your data model --- always store raw numbers and
format at render time. This keeps your data model clean and makes it
trivial to switch formats.

**Code Example**

> function formatValue(v, max, pct, dp) {
>
> if (pct) return (v / max \* 100).toFixed(dp) + \'%\';
>
> return v.toLocaleString(undefined, { maximumFractionDigits: dp });
>
> }
>
> **Pro Tip:** Apply the same \`showAsPercent\` flag to tooltip values
> too --- inconsistency between visual display and tooltip values
> confuses users.
>
> **Avoid:** Do not divide by zero when max is 0 --- always guard: \`max
> === 0 ? \'-\' : formatValue(v, max, pct, dp)\`.

*Tags: #formatting #% toggle #data display*

**37. Custom multi-color icon (triple-row gauge design)**

**Problem:** *How do you create a custom Power BI visual icon that
displays correctly in the visualizations pane?*

**Best Practice Approach**

Create a 20x20 SVG icon saved as \`assets/icon.png\` (required to be PNG
by the pbiviz toolchain). Design the icon at 64x64 or 128x128 and export
as PNG --- Power BI will scale it. Use the same three threshold colors
(low/mid/high) in the icon to visually communicate what the visual does.

> **Pro Tip:** Preview your icon at 20px to ensure it remains legible at
> that size --- many designs look great at 128px but turn into a grey
> blob at 20px.
>
> **Avoid:** Do not use SVG as the icon file --- the pbiviz build
> expects a PNG at \`assets/icon.png\` and will fail or produce a broken
> icon if you provide SVG.

*Tags: #icon #branding #pbiviz*

**38. Table row filtering by category (group.by global groups)**

**Problem:** *How do you filter table rows by category using Power BI\'s
grouping/filter API?*

**Best Practice Approach**

Apply a \`BasicFilter\` via \`host.applyJsonFilter()\` targeting the
category field. For row-level filtering within the visual (not
cross-filtering), filter your local \`dataPoints\` array before passing
it to the table render function. Use
\`dataView.categorical.categories\[0\].source.queryName\` as the field
reference for filters.

**Code Example**

> // Using powerbi-models BasicFilter
>
> applyFilter(label) {
>
> const filter = new BasicFilter(
>
> { table: \'MyTable\', column: \'Category\' },
>
> \'In\',
>
> \[label\]
>
> );
>
> this.host.applyJsonFilter(filter, \'general\', \'filter\',
> FilterAction.merge);
>
> }
>
> **Pro Tip:** Use \`FilterAction.remove\` (not \`merge\`) when clearing
> a filter --- \`merge\` with an empty values array may not reliably
> remove an existing filter in all Power BI versions.
>
> **Avoid:** Do not call \`applyJsonFilter\` in response to highlight
> changes --- highlights are read-only signals from Power BI. Only call
> it in response to direct user actions (button clicks, row clicks).

*Tags: #filtering #filter API #table #Power BI API*
