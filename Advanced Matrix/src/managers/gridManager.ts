import { Cell, ParsedData } from "../types";
import { colorForValue, textColorFor } from "../colorScales";
import { planAnimation, SeverityPreset } from "./animationManager";
import { clear, rnd01, parseSvg } from "../dom";
import { ICONS } from "../icons";

function hexToRgbTriple(hex: string): string {
  if(!hex || !hex.startsWith('#')) return "148,163,184"; // fallback for "transparent" / named colors
  const h = hex.replace('#','');
  const r = parseInt(h.slice(0,2),16), g = parseInt(h.slice(2,4),16), b = parseInt(h.slice(4,6),16);
  return `${r|0},${g|0},${b|0}`;
}

/** Coerce a mixed-type Cell.values[i] entry to a number for scale coloring / totals /
 *  outlier math. Returns NaN when the value isn't numeric (text measure). */
function valAsNumber(v: any): number {
  if(v == null) return NaN;
  if(v instanceof Date) return v.getTime();
  if(typeof v === "number") return isFinite(v) ? v : NaN;
  const n = Number(v);
  return isFinite(n) ? n : NaN;
}

export interface GridSettings {
  scaleName: string; diverging: boolean;
  showLabels: boolean; showTotals: boolean;
  showOutliers: boolean; showRowMax: boolean; showNewBadge: boolean;
  showCellText: boolean; cellTextDensity: number;
  showRowLabels: boolean; showColLabels: boolean;
  labelDensity: number;
  compare: boolean; pivot: boolean;
  cellRadius: number; cellGap: number; cellGapV: number; cellHeightMax: number; cellWidth: number;
  /** "Fit to container": columns share the available width exactly (no horizontal scroll). */
  cellWidthFit?: boolean;
  /** Explicit column-header pane height in px (0 = dynamic). Mirrors cellHeightMax
   *  semantics but scoped to the .hm-colhdr pane only. Non-zero overrides the
   *  auto-sized value (which adapts to the col-label font size + padding). */
  colHeaderHeight?: number;
  /** Col-label font size (px) from the Typography card. Used by the dynamic
   *  headerH calculation so taller fonts automatically get more header space. */
  colLabelFontSize?: number;
  /** One label per value box under/over each column label (split layout, 2+ values). */
  showValueHeaders?: boolean;
  valueHeaderFontSize?: number;
  valueHeaderWrap?: boolean;
  /** Value-header row height in px (0 = dynamic: fits the text). */
  valueHeaderHeight?: number;
  /** Where rows sit when they don't fill the body height. */
  rowAlign?: "top" | "middle" | "bottom";
  zoom: number;
  // Multi-value layout
  multiValueLayout: "split" | "stack";
  multiValueGroupBg: boolean;
  multiValueBoxGap: number;
  multiValueColumnGap: number;
  multiValueGroupPadding: number;
  // Per-measure configs + FX reader (called with (rowIdx, colIdx, "bgColorFx"|"textColorFx"))
  // bgScale: "" = use global, "conditional" = FX, else = specific scale name
  // textScale: "auto" = luminance flip, "conditional" = FX, else = specific scale name
  // width: 0 = auto (flex equal share), >0 = fixed pixels (scaled)
  measureConfigs: Record<string, { bgScale: string; bgFx: string; textScale: string; textFx: string; width: number }>;
  fxReader: (rowIdx: number, colIdx: number, prop: string) => string | null;
  /** Per-slot FX constants \u2014 ColorPicker values for each of the 6 measure slots. Used
   *  as the fallback color when the FX rule returns null for a row, and as the active
   *  color when the user just picks a constant (no rule). Indexed 0\u20135. */
  slotBgFx:   string[];
  slotTextFx: string[];
  /** Per-slot box widths (0 = auto, flex equal share; >0 = fixed px * scale). */
  slotWidths: number[];
  /** Per-measure font-size override in px. 0 = auto (width-aware cap in renderer).
   *  Non-zero values override both the height-based and width-based caps. */
  slotFontSizes: number[];
  /** Binding Fields: which measure index drives each numeric-only feature. -1 = no
   *  numeric measure bound \u2192 feature disabled. */
  bindingFields: { rowTotal: number; outlier: number; rowMax: number; compare: number; glow: number };
  rowLabelWidth: number; totalColWidth: number;
  rowMaxColor: string; newDotColor: string; outlierTop: string; outlierBot: string;
  shimmerIntensity: number; maxAnimatedCells: number; animationRandomness: number;
  cellColor: string;
  sortMode: "none"|"asc"|"desc"; // legacy (unused; kept for back-compat)
  rowSort: "none"|"asc"|"desc";
  colSort: "none"|"asc"|"desc";
  /** Index of measure to sort rows by, or -1 for "by axis field". When >= 0 it
   *  overrides the axis-field ordering for ROWS only (cols untouched). Direction
   *  honours rowSort: "asc" = ascending, "desc" or "none" = descending (the
   *  practical default when the user picks a measure is "highest first"). */
  sortByMeasure?: number;
  severityPresets: Map<string, SeverityPreset>;
  defaultAnim: any; defaultSpeed: number;
  searchFilter: Set<string> | null;
  focusedRow: string | null;
  focusedCol: string | null;
  selectedKey: string | null;
  /** Where the column-header row renders. "top" (default) matches legacy layout;
   *  "bottom" places the header AFTER data rows but BEFORE the col-total row. */
  colHeaderPos?: "top" | "bottom";
  /** True when filterTargets role is bound \u2014 cell will wear a distinct "page filtered
   *  by this" ring in addition to the plain selection marker. */
  filterTargetsBound?: boolean;
  /** Filter behavior mode \u2014 drives sub-box hover grouping in split mode. */
  filterMode?: "independent" | "dependentAnd";
  /** Per-slot include flags (6 entries); drives which sub-boxes hover together in
   *  dependentAnd mode. Ignored in independent mode. */
  includedSlots?: boolean[];
  highlightMode: boolean;
}

export interface GridCallbacks {
  onCellClick: (c: Cell, shift: boolean, subIdx?: number) => void;
  onCellContext: (c: Cell, e: MouseEvent, subIdx?: number) => void;
  /** multi = Ctrl / Cmd / Shift held (add to / remove from the header selection). */
  onRowHeaderClick: (row: string, multi: boolean) => void;
  onColHeaderClick: (col: string, multi: boolean) => void;
  /** Tooltip hover on a cell (stack / single measure) or one sub-box (split: `subIdx` set,
   *  the tooltip shows only that measure, like the native matrix). */
  /** Copy icon on the selected column header (runs inside the click: clipboard needs it). */
  onCopyColumns: () => boolean;
  onHover: (phase: "show" | "move" | "hide", e: MouseEvent, c?: Cell, subIdx?: number) => void;
}

/** What a hoverable / clickable grid element stands for (one shared set of listeners on the data pane). */
type Hit = { cell: Cell; subIdx?: number; cellEl: HTMLElement };

export class GridManager {
  /** Outer CSS-grid wrapper containing the 4 panes. Exposed via getRoot() for
   *  legacy callers that need an anchor element. NOT a scroll container itself. */
  private root: HTMLElement;
  /** Top-left pane \u2014 static, typically empty. Above/beside frozen labels. */
  private corner: HTMLElement;
  /** Col-header pane. overflow:hidden + programmatic scrollLeft sync from data. */
  private colhdr: HTMLElement;
  /** Row-labels pane. overflow:hidden + programmatic scrollTop sync from data. */
  private rowlbl: HTMLElement;
  /** Master data scroll container. Owns scrollLeft + scrollTop; drives the sync. */
  private data: HTMLElement;

  constructor(parent: HTMLElement, private callbacks: GridCallbacks){
    this.root = document.createElement("div");
    this.root.className = "hm-grid-wrap";
    this.corner = this.elDiv("", "hm-corner");
    this.colhdr = this.elDiv("", "hm-colhdr");
    this.rowlbl = this.elDiv("", "hm-rowlbl");
    this.data   = this.elDiv("", "hm-data");
    // Append in grid-area order \u2014 CSS `grid-row` / `grid-column` on each pane puts
    // them in the right slot regardless of DOM order, but keeping DOM order stable
    // helps with browser hit-testing / a11y traversal.
    this.root.appendChild(this.corner);
    this.root.appendChild(this.colhdr);
    this.root.appendChild(this.rowlbl);
    this.root.appendChild(this.data);
    parent.appendChild(this.root);
    this.attachScrollSync();
    this.attachDragToPan();
  }

  /** Direct-assignment scroll sync between the master data pane and the two slave
   *  panes (colhdr, rowlbl). No rAF batching \u2014 research-confirmed, Chromium 120+
   *  commits scroll events synchronously; rAF adds a frame of lag. */
  private attachScrollSync(): void {
    this.data.addEventListener("scroll", () => {
      this.colhdr.scrollLeft = this.data.scrollLeft;
      this.rowlbl.scrollTop  = this.data.scrollTop;
    }, { passive: true });

    // Wheel forwarding \u2014 wheel over col-header or row-label regions should scroll
    // the data region (both axes). Otherwise these panes look interactive but don't
    // respond to wheel, which is jarring. preventDefault so the event doesn't bubble
    // to the PBI report host and accidentally scroll the whole report page.
    const forwardWheel = (e: WheelEvent) => {
      if(e.deltaX) this.data.scrollLeft += e.deltaX;
      if(e.deltaY) this.data.scrollTop  += e.deltaY;
      e.preventDefault();
    };
    this.colhdr.addEventListener("wheel", forwardWheel, { passive: false });
    this.rowlbl.addEventListener("wheel", forwardWheel, { passive: false });
  }

  private attachDragToPan(): void {
    let dragging = false, moved = false;
    let startX = 0, startY = 0, startSL = 0, startST = 0;
    let spaceHeld = false;
    const THRESHOLD = 4;

    // Track spacebar globally so the heatmap can be panned from anywhere in the visual.
    window.addEventListener("keydown", (e: KeyboardEvent) => {
      if(e.code === "Space" || e.key === " "){
        if(!spaceHeld){
          spaceHeld = true;
          this.root.classList.add("hm-pan-ready");
        }
        if((e.target as HTMLElement)?.tagName !== "INPUT" &&
           (e.target as HTMLElement)?.tagName !== "TEXTAREA"){
          e.preventDefault();
        }
      }
    });
    window.addEventListener("keyup", (e: KeyboardEvent) => {
      if(e.code === "Space" || e.key === " "){
        spaceHeld = false;
        this.root.classList.remove("hm-pan-ready");
      }
    });

    // Drag targets the data pane (only scrollable pane). Sync propagates to slaves.
    this.data.addEventListener("pointerdown", (e: PointerEvent) => {
      if(e.button !== 0) return;
      if(!spaceHeld) return;
      dragging = true; moved = false;
      startX = e.clientX; startY = e.clientY;
      startSL = this.data.scrollLeft; startST = this.data.scrollTop;
      this.data.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    this.data.addEventListener("pointermove", (e: PointerEvent) => {
      if(!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if(!moved && (Math.abs(dx) > THRESHOLD || Math.abs(dy) > THRESHOLD)){
        moved = true;
        this.root.classList.add("hm-dragging");
      }
      if(moved){
        this.data.scrollLeft = startSL - dx;
        this.data.scrollTop  = startST - dy;
      }
    });
    const end = (e: PointerEvent) => {
      if(!dragging) return;
      dragging = false;
      this.data.releasePointerCapture(e.pointerId);
      this.root.classList.remove("hm-dragging");
      if(moved){
        // Suppress the click that follows pointerup (P6). Attach block listener to
        // data pane (where drag happened), not root, so it doesn't consume clicks
        // on col-header or row-label afterwards.
        const blockClick = (ev: MouseEvent) => {
          ev.stopPropagation(); ev.preventDefault();
          this.data.removeEventListener("click", blockClick, true);
        };
        this.data.addEventListener("click", blockClick, true);
      }
    };
    this.data.addEventListener("pointerup",     end);
    this.data.addEventListener("pointercancel", end);
    this.wireCellEvents();
  }

  private hits = new WeakMap<HTMLElement, Hit>();
  private cellHits = new WeakMap<HTMLElement, Cell>();
  private hovered: Hit | null = null;
  private hoverThrottle = 0;
  private lastSettings?: GridSettings;

  private hitAt(t: EventTarget | null): Hit | null {
    for(let n = t as HTMLElement | null; n && n !== this.data; n = n.parentElement){
      const h = this.hits.get(n);
      if(h) return h;
    }
    return null;
  }

  /** One listener per event type on the data pane (instead of ~5 per cell), resolved
   *  to the cell / sub-box through `hits`. Same behaviour as per-element listeners:
   *  sub-box click / right-click carry the slot, hover previews the filter scope. */
  private wireCellEvents(){
    this.data.addEventListener("click", (e) => {
      const h = this.hitAt(e.target);
      if(h) this.callbacks.onCellClick(h.cell, e.shiftKey, h.subIdx);
    });
    this.data.addEventListener("contextmenu", (e) => {
      const h = this.hitAt(e.target);
      if(h){ this.callbacks.onCellContext(h.cell, e, h.subIdx); return; }
      for(let n = e.target as HTMLElement | null; n && n !== this.data; n = n.parentElement){
        const c = this.cellHits.get(n);
        if(c){ this.callbacks.onCellContext(c, e); return; }
      }
    });
    this.data.addEventListener("mouseover", (e) => {
      const h = this.hitAt(e.target);
      if(h === this.hovered) return;
      this.leaveHover(e);
      if(!h) return;
      this.hovered = h;
      if(h.subIdx !== undefined) this.subHover(h);
      this.callbacks.onHover("show", e, h.cell, h.subIdx);
    });
    this.data.addEventListener("mousemove", (e) => {
      if(!this.hovered || this.hoverThrottle) return;
      this.hoverThrottle = window.setTimeout(() => { this.hoverThrottle = 0; }, 50);
      this.callbacks.onHover("move", e, this.hovered.cell, this.hovered.subIdx);
    });
    this.data.addEventListener("mouseleave", (e) => this.leaveHover(e));
  }

  private leaveHover(e: MouseEvent){
    const h = this.hovered;
    if(!h) return;
    this.hovered = null;
    h.cellEl.querySelectorAll(".hm-subbox.hm-subbox-hover").forEach(sib => sib.classList.remove("hm-subbox-hover"));
    this.callbacks.onHover("hide", e);
  }

  /** Sub-box hover mirrors the click scope: dependentAnd + slot on -> all slots that are on. */
  private subHover(h: Hit){
    const s = this.lastSettings;
    const k = h.subIdx!;
    const inc = s?.includedSlots ?? [];
    const subs = Array.from(h.cellEl.querySelectorAll<HTMLElement>(".hm-subbox"));
    if((s?.filterMode ?? "dependentAnd") === "dependentAnd" && inc[k] !== false){
      subs.forEach(sib => {
        const j = Number(sib.dataset.slot);
        if(isFinite(j) && inc[j] !== false) sib.classList.add("hm-subbox-hover");
      });
    } else {
      subs.find(sib => Number(sib.dataset.slot) === k)?.classList.add("hm-subbox-hover");
    }
  }

  /** Outer CSS-grid element. Used by visual.ts for class toggles, CSS vars,
   *  zoom, ResizeObserver registration, and heartbeat DOM-presence checks. */
  getRoot(): HTMLElement { return this.root; }

  /** The master scroll container. Use for programmatic scrollTo / scrollBy /
   *  scrollLeft / scrollTop writes (drag-to-pan, auto-focus, search scroll). */
  getDataScroller(): HTMLElement { return this.data; }

  findCellElement(key: string): HTMLElement | null {
    return this.root.querySelector(`.hm-cell[data-key="${CSS.escape(key)}"]`);
  }

  /** Timer ids for the mid-animation DOM rebuild and the post-animation
   *  class cleanup. Cancelled if a new render arrives mid-flight. */
  private _reorderTimer:  number | null = null;
  private _reorderTimer2: number | null = null;
  /** Full per-cell keyframe duration. Must match `hm-erase-redraw` in
   *  visual.less. The keyframe spends 0\u201340% erasing (scale 1 \u2192 0.2, opacity
   *  1 \u2192 0), 40\u201360% invisible (DOM-swap window), 60\u2013100% redrawing
   *  (scale 0.2 \u2192 1, opacity 0 \u2192 1). */
  private static readonly CELL_ANIM_MS = 1200;
  /** Cap for the diagonal stagger. Actual per-render delay is clamped down for
   *  large grids so `lastDelay \u2264 900ms` (see render()), keeping every cell's
   *  post-swap delay within \u00b1D of zero so no cell snaps or double-erases. */
  private static readonly BASE_DELAY   = 120;
  /** Effective stagger for the current animation cycle \u2014 set by render() when
   *  `animateReorder=true`, read by `_doRender` so freshly-created cells are
   *  written with the SAME delay scale the old cells were reset to. */
  private _effectiveBaseDelay: number = GridManager.BASE_DELAY;
  /** Row count + alignment of the last render (drives the initial bottom scroll). */
  private _alignSig = "";

  /** Top-level render entry. When `animateReorder` is true, plays a SINGLE
   *  per-cell keyframe (`hm-erase-redraw`) on every cell / row-label /
   *  col-label with a diagonal cascade via inline `animationDelay`. The DOM
   *  is rebuilt in the middle of the cascade \u2014 when the maximum number of
   *  cells are inside the 40\u201360% invisible hold \u2014 and freshly-created
   *  cells continue the animation via negative delays that shift their
   *  keyframe start backward by `tRebuild`. No separate erase/redraw
   *  classes; no pseudo-elements; only transform + opacity. */
  render(data: ParsedData, s: GridSettings, animateReorder = false){
    this.lastSettings = s;
    this.hovered = null;
    // Cancel any pending timers and strip stale class.
    if(this._reorderTimer  !== null){ clearTimeout(this._reorderTimer);  this._reorderTimer  = null; }
    if(this._reorderTimer2 !== null){ clearTimeout(this._reorderTimer2); this._reorderTimer2 = null; }
    this.root.classList.remove("hm-reordering");

    if(!animateReorder){
      this._doRender(data, s);
      return;
    }

    // Diagonal stagger \u2014 per-cell delay = (rowIdx + colIdx) * baseDelay.
    // Floor 50ms so adjacent cells along any axis are visibly apart (20ms
    // wasn't perceivable on wide grids \u2014 wave looked "all at once"). Cap
    // 120ms for snappy small grids. Budget 1200ms for the cascade tail.
    const rowsLen    = s.pivot ? data.cols.length : data.rows.length;
    const colsLen    = s.pivot ? data.rows.length : data.cols.length;
    const maxDiagIdx = Math.max(0, (rowsLen - 1) + (colsLen - 1));
    const effectiveBaseDelay = Math.max(
      50,
      Math.min(GridManager.BASE_DELAY, Math.floor(1200 / Math.max(1, maxDiagIdx)))
    );
    // Stash for _doRender so fresh cells are written with the SAME delay scale
    // the old cells were reset to \u2014 the `-tRebuild` shift math depends on it.
    this._effectiveBaseDelay = effectiveBaseDelay;

    // Dynamic animation duration D:
    //   \u2022 Floor 1200ms \u2014 matches the default keyframe window on small grids.
    //   \u2022 Scaled up as ceil(lastDelay * 4/3) so `lastDelay \u2264 0.75 * D`, which
    //     keeps every cell's post-swap delay inside \u00b1D (no snap, no
    //     double-erase) on all but the very widest grids.
    //   \u2022 Cap 2000ms so very wide grids don't feel sluggish \u2014 past that cap,
    //     a handful of edge cells may flash but the overall animation stays
    //     snappy.
    const lastDelay = maxDiagIdx * effectiveBaseDelay;
    const D         = Math.min(2000, Math.max(GridManager.CELL_ANIM_MS, Math.ceil(lastDelay * 4 / 3)));
    this.root.style.setProperty("--hm-reorder-duration", D + "ms");

    // Old cells may carry stale (possibly negative) delays from a previous
    // animation cycle \u2014 reset to (row+col) * effectiveBaseDelay based on
    // current DOM position so the keyframe plays correctly on each one.
    this._resetInlineAnimationDelays(effectiveBaseDelay);
    // Trigger the animation on old cells now.
    this.root.classList.add("hm-reordering");

    // Mid-cascade rebuild time \u2014 midpoint of the last cell's keyframe, i.e.
    // the moment the cascade is, on average, inside the 40\u201360% invisible hold.
    const tRebuild = Math.floor(lastDelay / 2 + D / 2);
    const tEnd     = lastDelay + D;

    this._reorderTimer = window.setTimeout(() => {
      this._reorderTimer = null;
      // Rebuild DOM. _doRender's per-cell loop writes inline animationDelay
      // = (r+c)*BASE_DELAY (positive) on every fresh cell/label.
      this._doRender(data, s);
      // Shift every fresh delay by -tRebuild so the animation resumes exactly
      // at the virtual-clock position the old cell had when it was destroyed.
      // Negative delays \u2192 the CSS animation starts as if |delay|ms already
      // elapsed, so each fresh cell enters at its correct keyframe percent.
      this._shiftInlineAnimationDelays(-tRebuild);
      // Cleanup once the last cell finishes its keyframe.
      this._reorderTimer2 = window.setTimeout(() => {
        this._reorderTimer2 = null;
        this.root.classList.remove("hm-reordering");
      }, tEnd - tRebuild);
    }, tRebuild);
  }

  /** Reset inline animationDelay on every cell / row-label / col-label to its
   *  natural positive `(row+col) * B` based on current DOM order. Called
   *  before starting an animation cycle to clear stale negative delays left
   *  behind by the previous cycle's shift. `B` is the adaptive per-grid step. */
  private _resetInlineAnimationDelays(B: number): void {
    this.data.querySelectorAll<HTMLElement>(".hm-data-row").forEach((row, ri) => {
      row.querySelectorAll<HTMLElement>(".hm-cell").forEach((el, ci) => {
        el.style.animationDelay = ((ri + ci) * B) + "ms";
      });
    });
    this.rowlbl.querySelectorAll<HTMLElement>(".hm-row-label").forEach((el, ri) => {
      el.style.animationDelay = (ri * B) + "ms";
    });
    this.colhdr.querySelectorAll<HTMLElement>(".hm-col-label").forEach((el, ci) => {
      el.style.animationDelay = (ci * B) + "ms";
    });
  }

  /** Add `shiftMs` (typically negative) to every element's current inline
   *  animationDelay so the animation continues from the virtual-clock point
   *  the old cells were at when destroyed. */
  private _shiftInlineAnimationDelays(shiftMs: number): void {
    this.root.querySelectorAll<HTMLElement>(".hm-cell, .hm-row-label, .hm-col-label").forEach(el => {
      const current = parseFloat(el.style.animationDelay) || 0;
      el.style.animationDelay = (current + shiftMs) + "ms";
    });
  }

  /** Synchronous render body. Extracted from `render()` so the reorder animation
   *  can wrap it without duplicating 600+ lines of layout logic. No behaviour
   *  change \u2014 this is the original render() contents verbatim. */
  private _doRender(data: ParsedData, s: GridSettings){
    // Save MASTER scroll position so the viewport doesn't snap to (0,0) during the
    // rebuild. Slave panes (colhdr, rowlbl) sync automatically on scroll-event dispatch
    // when we restore `this.data.scrollLeft`/`scrollTop` at the end of render.
    const prevScrollLeft = this.data.scrollLeft;
    const prevScrollTop  = this.data.scrollTop;
    clear(this.corner);
    clear(this.colhdr);
    clear(this.rowlbl);
    clear(this.data);
    // pivot
    const rows = s.pivot ? data.cols.slice() : data.rows.slice();
    const cols = s.pivot ? data.rows.slice() : data.cols.slice();
    const rowLabels = s.pivot ? data.colLabels : data.rowLabels;
    const colLabels = s.pivot ? data.rowLabels : data.colLabels;
    const at = (r: string, c: string): Cell | undefined =>
      s.pivot ? data.cellByKey.get(c+"\u0001"+r) : data.cellByKey.get(r+"\u0001"+c);

    // Sort arrows operate on the AXIS FIELD VALUE (not on row/col totals).
    // parseData returns rows/cols already sorted ascending by detected field type
    // (number / date / text). So asc = as-is, desc = reverse. "none" falls through unchanged.
    // Row totals use the Binding Fields rowTotal measure if set; else fall back to
    // primary numeric value. If no numeric measure is bound (rowTotal = -1), totals are
    // all zero and the totals column is effectively hidden (showTotals is a separate toggle).
    const rowTotalIdx = s.bindingFields.rowTotal;
    const rowTotals = new Map<string, number>();
    rows.forEach(r => rowTotals.set(r, cols.reduce((a,c)=>{
      const cell = at(r, c);
      if(!cell) return a;
      if(rowTotalIdx >= 0 && cell.values){
        const n = valAsNumber(cell.values[rowTotalIdx]);
        return isFinite(n) ? a + n : a;
      }
      return a + (cell.value || 0);
    }, 0)));
    // "Sort by measure" overrides the axis-field order for ROWS when set. Aggregates
    // each row's cell values (SUM) for the chosen measure, then sorts rows by that
    // aggregate. Direction honours rowSort: "asc" = low\u2192high; otherwise high\u2192low
    // (the natural default when picking a measure). Cols are never affected by this
    // control \u2014 they keep axis-field ordering.
    const smIdx = s.sortByMeasure ?? -1;
    if(smIdx >= 0){
      const rowMeasureAgg = new Map<string, number>();
      for(const r of rows){
        let sum = 0;
        for(const c of cols){
          const cell = at(r, c);
          if(!cell || !cell.values) continue;
          const n = valAsNumber(cell.values[smIdx]);
          if(isFinite(n)) sum += n;
        }
        rowMeasureAgg.set(r, sum);
      }
      const dir = s.rowSort === "asc" ? 1 : -1;
      rows.sort((a, b) => (((rowMeasureAgg.get(a) ?? 0) - (rowMeasureAgg.get(b) ?? 0)) * dir));
    } else if(s.rowSort === "desc"){
      rows.reverse();
    }
    // rowSort === "asc" or "none" with no measure sort \u2192 leave natural axis order

    if(s.colSort === "desc") cols.reverse();
    // colSort === "asc" or "none" \u2192 leave natural ascending order

    // sizing (scaled; fill both W and H)
    const sc = parseFloat(getComputedStyle(this.root).getPropertyValue("--hm-scale")) || 1;
    const pad = 32 * sc;
    const availW = this.root.clientWidth  - pad;
    const availH = this.root.clientHeight - pad;
    const labelW = s.showRowLabels ? s.rowLabelWidth * sc : 0;
    let totalW = 0;
    if(s.showTotals){
      const tcw = Number(s.totalColWidth) || 0;
      if(tcw > 0){
        totalW = tcw * sc;
      } else {
        // Dynamic: measure widest total value text (includes col totals + grand)
        const colTotalsArr = cols.map((cname)=> rows.reduce((a,r)=> a + ((at(r, cname)?.value) || 0), 0));
        const grand = [...rowTotals.values()].reduce((a,b)=>a+b,0);
        const candidates = [...rowTotals.values(), ...colTotalsArr, grand].map(v => this.fmt(v));
        totalW = this.measureMaxText(candidates, 12 * sc, 700) + 20 * sc;
        totalW = Math.max(48 * sc, totalW);
      }
    }
    const gap  = s.cellGap  * sc;                                    // horizontal (between columns)
    const gapV = (Number(s.cellGapV) >= 0 ? Number(s.cellGapV) : s.cellGap) * sc; // vertical (between rows)
    // Col-header pane height:
    //   0 (default / "dynamic") \u2192 auto-fit the col-label font size + padding,
    //     with a floor of 30*sc so the old visual default is preserved.
    //   >0 \u2192 explicit px override (scaled by body `sc` like other size props).
    const colFs = Math.max(1, Number(s.colLabelFontSize ?? 11));
    const autoHeader = Math.max(30, Math.ceil(colFs * 1.4) + 12) * sc;
    const headerH = !s.showColLabels
      ? 0
      : (s.colHeaderHeight && s.colHeaderHeight > 0
          ? s.colHeaderHeight * sc
          : autoHeader);
    const totalRowH = s.showTotals ? 50 * sc : 0; // col totals row
    // Min cell width derived from widest column header so headers don't wrap/truncate.
    const headerLabels = cols.map(c => colLabels[c] ?? c);
    const headerMinW = this.measureMaxText(headerLabels, 11 * sc, 600) + 20 * sc;
    // Zoom is handled as a CSS transform on the grid wrapper by visual.ts, so grid
    // layout/sizing logic ignores zoom entirely \u2014 it always computes at 1:1 and the
    // transform scales the whole thing proportionally (cells, text, gaps, headers).
    const minCell = Math.max(2, Math.round(4 * sc));

    // Width: 0 = dynamic (fill container, not smaller than header min). >0 = fixed (exact pixels * scale).
    const fixedW = Number(s.cellWidth) || 0;
    let cellW: number;
    const cellWFromFit = Math.floor((availW - labelW - totalW - (cols.length+1)*gap) / Math.max(1, cols.length));
    if(s.cellWidthFit){
      // Fit to container: no header-width floor, so the grid never scrolls sideways.
      cellW = Math.max(minCell, cellWFromFit);
    } else if(fixedW > 0){
      cellW = Math.max(minCell, fixedW * sc);
    } else {
      cellW = Math.max(minCell, cellWFromFit, Math.ceil(headerMinW));
    }
    // Value headers: one label per value box, laid out with the split sub-box geometry.
    // Only in split layout with 2+ values; stack layout has no box per value.
    const valueNames = data.valueFieldNames ?? [];
    const anyCellSplit = s.multiValueLayout === "split" &&
      !!data.cells.find(c => c.values && c.values.length > 1);
    const showVH = !!s.showValueHeaders && anyCellSplit && valueNames.length > 1;
    const boxGap   = (Number(s.multiValueBoxGap) || 0) * sc;
    const groupPad = s.multiValueGroupBg ? (Number(s.multiValueGroupPadding) || 0) * sc : 0;
    let vhH = 0;
    if(showVH){
      const vhFs = Math.max(1, Number(s.valueHeaderFontSize ?? 11));
      let lines = 1;
      if(s.valueHeaderWrap !== false){
        const widths = valueNames.map((_, vi) => (s.slotWidths[vi] ?? 0) * sc);
        const autoCount = widths.filter(w => w <= 0).length;
        const autoW = (cellW - 2 * groupPad - (valueNames.length - 1) * boxGap - widths.reduce((a, w) => a + Math.max(0, w), 0)) / Math.max(1, autoCount);
        if(valueNames.some((n, vi) => this.measureMaxText([n], vhFs, 600) > (widths[vi] > 0 ? widths[vi] : autoW) - 4 * sc)) lines = 2;
      }
      const fixedVH = Number(s.valueHeaderHeight) || 0;
      vhH = fixedVH > 0 ? fixedVH * sc : Math.ceil(vhFs * 1.2 * lines + 8 * sc);
    }
    // Height: 0 = dynamic (fill available). >0 = fixed (exact pixels * scale).
    const fixedH = Number(s.cellHeightMax) || 0;
    let cellH: number;
    if(fixedH > 0){
      cellH = Math.max(minCell, fixedH * sc);
    } else {
      const cellHFromAvail = Math.floor((availH - headerH - vhH - totalRowH - (rows.length+1)*gapV) / Math.max(1, rows.length));
      cellH = Math.max(minCell, cellHFromAvail);
    }
    // gridTemplate is for the INNER rows (col-header row + data rows + col-total row).
    // It does NOT include labelW anymore \u2014 row labels live in their own pane (.hm-rowlbl)
    // as a vertical stack, not as the first grid-child of each row. This is what
    // enables independent scroll axes: data rows never contain a row-label element, so
    // scrolling horizontally doesn't drag the label along.
    const gridTemplate = `repeat(${cols.length}, ${cellW}px)${s.showTotals ? ` ${totalW}px` : ""}`;

    // Outer 4-pane CSS grid tracks. At top position:
    //   row 1 = headerH (col-header)   row 2 = 1fr (data)
    // At bottom position (swap):
    //   row 1 = 1fr (data)             row 2 = headerH (col-header)
    // Column 1 = labelW (or 0 when hidden)   Column 2 = 1fr (data)
    const rowLabelsVisible = s.showRowLabels;
    const colHeaderVisible = s.showColLabels;
    const colTrackA = rowLabelsVisible ? `${labelW}px` : "0";
    const colTrackB = "1fr";
    const headerPx = (colHeaderVisible ? headerH : 0) + vhH;
    const headerTrack = headerPx > 0 ? `${headerPx}px` : "0";
    const atBottom = s.colHeaderPos === "bottom";
    // Row alignment when the rows don't fill the body (CSS: auto margins, so overflow still scrolls).
    this.root.classList.toggle("hm-align-middle", s.rowAlign === "middle");
    this.root.classList.toggle("hm-align-bottom", s.rowAlign === "bottom");
    if(atBottom){
      this.root.style.gridTemplateColumns = `${colTrackA} ${colTrackB}`;
      this.root.style.gridTemplateRows    = `1fr ${headerTrack}`;
      // Corner follows the header to its row (row 2 when bottom).
      this.corner.style.gridRow = "2"; this.corner.style.gridColumn = "1";
      this.colhdr.style.gridRow = "2"; this.colhdr.style.gridColumn = "2";
      this.rowlbl.style.gridRow = "1"; this.rowlbl.style.gridColumn = "1";
      this.data.style.gridRow   = "1"; this.data.style.gridColumn   = "2";
      this.colhdr.classList.remove("col-hdr-top");
      this.colhdr.classList.add("col-hdr-bottom");
    } else {
      this.root.style.gridTemplateColumns = `${colTrackA} ${colTrackB}`;
      this.root.style.gridTemplateRows    = `${headerTrack} 1fr`;
      this.corner.style.gridRow = "1"; this.corner.style.gridColumn = "1";
      this.colhdr.style.gridRow = "1"; this.colhdr.style.gridColumn = "2";
      this.rowlbl.style.gridRow = "2"; this.rowlbl.style.gridColumn = "1";
      this.data.style.gridRow   = "2"; this.data.style.gridColumn   = "2";
      this.colhdr.classList.remove("col-hdr-bottom");
      this.colhdr.classList.add("col-hdr-top");
    }

    this.root.style.setProperty("--hm-cell-h", cellH+"px");
    this.root.style.setProperty("--hm-cell-radius", s.cellRadius+"px");
    this.root.style.setProperty("--hm-cell-gap", gap+"px");
    this.root.style.setProperty("--hm-cell-gap-v", gapV+"px");
    this.root.style.setProperty("--hm-row-max-color", s.rowMaxColor);
    this.root.style.setProperty("--hm-new-dot-color", s.newDotColor);
    this.root.style.setProperty("--hm-outlier-top", s.outlierTop);
    this.root.style.setProperty("--hm-outlier-bot", s.outlierBot);

    // Extra column gap for multi-value split mode (affects header row + all data rows).
    const colExtra = anyCellSplit ? Math.max(0, Number(s.multiValueColumnGap) || 0) * sc : 0;
    const effectiveGap = gap + colExtra;

    // Per-cell `animation-delay = (rowIdx + colIdx) * baseDelay`. Reads the
    // effective step set by render() for the current animation cycle (clamped
    // down for large grids so tRebuild stays < D). At rest the inline delay
    // is inert \u2014 CSS only consumes it when `.hm-reordering` is on the wrapper.
    const baseDelay = this._effectiveBaseDelay;

    // Column header row \u2014 built and appended into the .hm-colhdr pane (col-header
    // is always in its own pane, no longer interleaved with data rows). The position
    // class (`col-hdr-top` / `col-hdr-bottom`) is on the PANE itself for drop-shadow
    // direction; the row inside just carries visual styling.
    // Value-header row: sits on the grid side of the column labels (below them at top,
    // above them at bottom). Each column mirrors a split cell: same padding, box gap, box widths.
    let vhRow: HTMLElement | null = null;
    if(showVH){
      const row = document.createElement("div");
      row.className = "hm-row hm-value-header" + (s.valueHeaderWrap === false ? " nowrap" : "");
      row.style.gridTemplateColumns = gridTemplate;
      row.style.gap = effectiveGap + "px";
      row.style.height = vhH + "px";
      cols.forEach(() => {
        const g = document.createElement("div");
        g.className = "hm-vh-group";
        g.style.gap = boxGap + "px";
        g.style.padding = `0 ${groupPad}px`;
        valueNames.forEach((n, vi) => {
          const h = document.createElement("div");
          h.className = "hm-vh";
          h.title = n;
          const slotW = s.slotWidths[vi] ?? 0;
          if(slotW > 0){ h.style.flex = `0 0 ${slotW * sc}px`; h.style.width = (slotW * sc) + "px"; }
          h.appendChild(this.elDiv(n, "hm-vh-text"));
          g.appendChild(h);
        });
        row.appendChild(g);
      });
      if(s.showTotals) row.appendChild(document.createElement("div"));
      vhRow = row;
    }
    if(vhRow && atBottom) this.colhdr.appendChild(vhRow);

    if(s.showColLabels){
      const hdr = document.createElement("div");
      hdr.className = "hm-row hm-col-header";
      hdr.style.gridTemplateColumns = gridTemplate;
      hdr.style.gap = effectiveGap + "px";
      if(vhRow) hdr.style.height = headerH + "px";
      cols.forEach((c, ci) => {
        const el = this.elDiv(colLabels[c] ?? c, "hm-col-label" + (s.focusedCol===c ? " focused" : ""));
        el.addEventListener("click", (e)=> this.callbacks.onColHeaderClick(c, e.ctrlKey || e.metaKey || e.shiftKey));
        if(s.focusedCol === c){   // selected column: copy icon (copy with formatting, paste into Excel)
          const copy = document.createElement("button");
          copy.className = "hm-col-copy";
          copy.title = "Copy column with formatting";
          copy.setAttribute("aria-label", "Copy column with formatting");
          copy.appendChild(parseSvg(ICONS.copy));
          copy.addEventListener("click", (e) => {
            e.stopPropagation();
            if(this.callbacks.onCopyColumns()){ copy.classList.add("done"); window.setTimeout(() => copy.classList.remove("done"), 1200); }
          });
          el.appendChild(copy);
        }
        // Col labels cascade left\u2192right on diagonal 0+ci; sits on the wave
        // front that sweeps across the top of the grid.
        el.style.animationDelay = (ci * baseDelay) + "ms";
        hdr.appendChild(el);
      });
      if(s.showTotals) hdr.appendChild(this.elDiv("\u03a3", "hm-col-total-spacer"));
      this.colhdr.appendChild(hdr);
    }
    if(vhRow && !atBottom) this.colhdr.appendChild(vhRow);

    // data rows (+ parallel row-label per data row; labels go into .hm-rowlbl pane).
    //
    // The dim / focused class is applied IN PARALLEL to the data row AND its matching
    // row-label element, keyed by row index. Single predicate used for both to avoid
    // drift. This replaces the prior pattern where the row-label was a grid-child of
    // the data row \u2014 now they live in separate panes but still reflect the same state.
    let shimmerBudget = Math.max(0, s.maxAnimatedCells);
    rows.forEach((r, ri) => {
      const dimmed   = !!(s.focusedRow && s.focusedRow !== r);
      const focused  = s.focusedRow === r;

      // Row label \u2014 goes into the .hm-rowlbl pane.
      if(s.showRowLabels){
        const rowLabel = this.elDiv(
          rowLabels[r] ?? r,
          "hm-row-label"
            + (focused ? " focused" : "")
            + (dimmed  ? " dim"     : "")
        );
        rowLabel.addEventListener("click", (e) => this.callbacks.onRowHeaderClick(r, e.ctrlKey || e.metaKey || e.shiftKey));
        // Row labels cascade top\u2192bottom on diagonal ri+0; sits on the same
        // diagonal wavefront as the leftmost column of cells.
        rowLabel.style.animationDelay = (ri * baseDelay) + "ms";
        this.rowlbl.appendChild(rowLabel);
      }

      // Data row \u2014 cells only (no row-label child), goes into .hm-data pane.
      const row = document.createElement("div");
      row.className = "hm-row hm-data-row";
      row.style.gridTemplateColumns = gridTemplate;
      row.style.gap = effectiveGap + "px";
      if(dimmed) row.classList.add("dim");

      // Row-max detection: use the user-picked binding measure (Binding Fields card).
      // Falls back to primary numeric value (cell.value). If no numeric bound (all text),
      // disable row-max by setting idx to -1.
      const rowMaxMeasureIdx = s.bindingFields.rowMax;
      const rowCells = cols.map(c => {
        const cell = at(r, c);
        if(!cell) return -Infinity;
        if(rowMaxMeasureIdx >= 0 && cell.values){
          return valAsNumber(cell.values[rowMaxMeasureIdx]);
        }
        return cell.value;
      });
      const rowMaxIdx = rowMaxMeasureIdx >= 0 ? rowCells.indexOf(Math.max(...rowCells)) : -1;

      cols.forEach((c, ci)=>{
        const cell = at(r, c);
        const el = document.createElement("div");
        el.className = "hm-cell";
        el.setAttribute("data-r", r);
        el.setAttribute("data-c", c);
        el.setAttribute("data-key", (s.pivot? c+"\u0001"+r : r+"\u0001"+c));
        // Diagonal stagger: cells on the same anti-diagonal (ri+ci const)
        // fire at the same moment \u2014 top-left cell first, bottom-right cell
        // last. CSS only reads this when the wrapper has `.hm-reordering`;
        // dormant at rest.
        el.style.animationDelay = ((ri + ci) * baseDelay) + "ms";

        if(!cell){
          el.classList.add("empty");
          row.appendChild(el);
          return;
        }

        // Slot k is empty when it holds no value (null, BLANK, ""). An empty slot draws no box.
        const slotEmpty = (k: number) => cell.hasValues ? !cell.hasValues[k]
          : (cell.values?.[k] == null || cell.values?.[k] === "");
        if(cell.values && cell.values.length > 0 && !cell.severity && cell.values.every((_, k) => slotEmpty(k))){
          el.classList.add("empty");
          row.appendChild(el);
          return;
        }

        // Multi-value split detection: user bound 2+ Cell value fields AND layout is "split".
        const valuesCount = cell.values ? cell.values.length : 1;
        const isSplit = valuesCount > 1 && s.multiValueLayout === "split";

        // Primary cell background (drives animation glow; used as outer cell bg when NOT split).
        // Priority (highest first):
        //   1. If val:0 is TEXT \u2192 the per-measure FX/constant color is the ONLY valid path
        //      (no scale makes sense for text).
        //   2. If val:0 is numeric/date AND bgScale === "conditional" \u2192 FX reader / constant
        //   3. If val:0 is numeric/date AND bgScale is a specific scale \u2192 colorForValue
        //   4. Fallback \u2192 global Colors card scale (lowest priority).
        const primaryCfg  = s.measureConfigs["val:0"];
        const primaryType = data.valueTypes[0] ?? "number";
        const colIdx0 = data.valueColIndex[0];
        let baseBg: string;
        if(primaryType === "text"){
          // Text val:0 \u2014 always route through per-slot FX/picker. Rule output > constant.
          // No colour (blank fx, no constant) = transparent.
          const fxColor = cell.rowIdx !== undefined ? s.fxReader(cell.rowIdx, colIdx0, "m0_bgFx") : null;
          baseBg = fxColor || s.slotBgFx[0] || "transparent";
        } else if(primaryCfg && primaryCfg.bgScale === "conditional"){
          const fxColor = cell.rowIdx !== undefined ? s.fxReader(cell.rowIdx, colIdx0, "m0_bgFx") : null;
          baseBg = fxColor || s.slotBgFx[0] || "transparent";
        } else if(primaryCfg && primaryCfg.bgScale){
          // Per-measure scale override (e.g., Viridis/Plasma/...).
          const mn0 = data.mins[0]  ?? data.min;
          const mx0 = data.maxes[0] ?? data.max;
          const me0 = data.means[0] ?? data.mean;
          baseBg = colorForValue(cell.value, mn0, mx0, me0, primaryCfg.bgScale, s.diverging);
        } else {
          baseBg = s.scaleName === "fixed" ? s.cellColor
            : colorForValue(cell.value, data.min, data.max, data.mean, s.scaleName, s.diverging);
        }

        // animation
        const preset = cell.severity ? s.severityPresets.get(cell.severity) : undefined;
        const plan = planAnimation({
          cell,
          severityPreset: preset,
          defaultAnim: s.defaultAnim,
          defaultSpeed: s.defaultSpeed,
          shimmerIntensity: s.shimmerIntensity,
          shimmerBudget,
          randomness: Number(s.animationRandomness) || 0,
          rndDelay: rnd01()
        });

        const bg = plan.background || baseBg;
        const isTransparent = bg === "transparent";

        if(isSplit){
          // Split mode: outer cell is a flex container with sub-boxes carrying their own colors.
          el.classList.add("multi-split");
          if(s.multiValueGroupBg) el.classList.add("group-bg");
          el.style.background = "";    // sub-boxes paint their own
          el.style.color = "";
          el.style.setProperty("--hm-mv-box-gap",        (Number(s.multiValueBoxGap)       * sc) + "px");
          el.style.setProperty("--hm-mv-group-padding",  (Number(s.multiValueGroupPadding) * sc) + "px");
        } else {
          el.style.background = bg;
          if(isTransparent) el.classList.add("transparent");
          // Text color: per-measure config (val:0) wins; fallback to luminance flip.
          // For TEXT val:0, color scale path is skipped \u2014 only FX or auto.
          let primaryText: string;
          // "" = the theme's text colour (also the only sane choice on a transparent cell).
          const autoText = isTransparent ? "" : textColorFor(bg);
          if(primaryCfg && primaryCfg.textScale === "conditional"){
            const fxColor = cell.rowIdx !== undefined ? s.fxReader(cell.rowIdx, colIdx0, "m0_textFx") : null;
            primaryText = fxColor || s.slotTextFx[0] || autoText;
          } else if(primaryCfg && primaryCfg.textScale && primaryCfg.textScale !== "auto" && primaryType !== "text" && !isTransparent){
            const mn0 = data.mins[0]  ?? data.min;
            const mx0 = data.maxes[0] ?? data.max;
            const me0 = data.means[0] ?? data.mean;
            primaryText = colorForValue(cell.value, mn0, mx0, me0, primaryCfg.textScale, s.diverging);
          } else {
            primaryText = autoText;
          }
          el.style.color = primaryText;
        }
        // Border/glow color for animations (beacon, alert rings). Defaults to the outer
        // cell's resolved bg; when the Binding Fields glowMeasure is set to a different
        // measure, we resolve THAT measure's per-measure bg color and use it instead.
        let glowColor = bg;
        const glowIdx = s.bindingFields.glow;
        if(glowIdx >= 0 && glowIdx !== 0 && cell.values){
          const glowCfg = s.measureConfigs["val:" + glowIdx];
          const gType = data.valueTypes[glowIdx] ?? "number";
          const glowSlotProp = `m${glowIdx}_bgFx`;
          if(gType === "text"){
            const fx = cell.rowIdx !== undefined ? s.fxReader(cell.rowIdx, data.valueColIndex[glowIdx], glowSlotProp) : null;
            glowColor = fx || s.slotBgFx[glowIdx] || glowColor;
          } else {
            const mnG = data.mins[glowIdx]  ?? data.min;
            const mxG = data.maxes[glowIdx] ?? data.max;
            const meG = data.means[glowIdx] ?? data.mean;
            const vN = valAsNumber(cell.values[glowIdx]);
            if(glowCfg?.bgScale === "conditional"){
              const fx = cell.rowIdx !== undefined ? s.fxReader(cell.rowIdx, data.valueColIndex[glowIdx], glowSlotProp) : null;
              glowColor = fx || s.slotBgFx[glowIdx] || glowColor;
            } else if(isFinite(vN)){
              glowColor = colorForValue(vN, mnG, mxG, meG, glowCfg?.bgScale || s.scaleName, s.diverging);
            }
          }
        }
        el.style.setProperty("--hm-sev-rgb", hexToRgbTriple(glowColor));
        if(plan.inlineAnimation){ el.style.animation = plan.inlineAnimation; }
        if(plan.cssClass){ el.classList.add(plan.cssClass); }
        if(plan.cssClass === "anim-shimmer") shimmerBudget--;

        // Dim focus + highlight
        if(s.focusedCol && s.focusedCol !== c) el.classList.add("dim");
        if(s.highlightMode && !cell.highlighted) el.classList.add("dim");
        if(s.searchFilter && !s.searchFilter.has(r+"\u0001"+c) && !s.searchFilter.has(c+"\u0001"+r)) el.classList.add("faded");
        if(s.selectedKey === (s.pivot? c+"\u0001"+r : r+"\u0001"+c)){
          el.classList.add("selected");
          // When the selected cell is ALSO driving a cross-filter via applyJsonFilter
          // (filterTargets bound), add a distinct ring to signal "page is filtered by this"
          if(s.filterTargetsBound) el.classList.add("cross-filter-active");
        }

        // Row-max outline (only when row-max measure is bound and this cell has the max)
        if(s.showRowMax && rowMaxIdx >= 0 && ci === rowMaxIdx && !cell.severity) el.classList.add("row-max");

        // Outlier detection uses the Binding Fields outlier measure if configured; otherwise
        // it's disabled. Uses per-measure p10/p90 so the threshold matches the measure's own range.
        const outlierIdx = s.bindingFields.outlier;
        let isOutlierTop = false, isOutlierBot = false;
        if(s.showOutliers && outlierIdx >= 0 && cell.values){
          if(cell.outlierFlag === "top") isOutlierTop = true;
          else if(cell.outlierFlag === "bottom") isOutlierBot = true;
          else if(cell.outlierFlag == null){
            const vNum = valAsNumber(cell.values[outlierIdx]);
            if(isFinite(vNum)){
              const p10 = data.perP10s[outlierIdx] ?? data.p10;
              const p90 = data.perP90s[outlierIdx] ?? data.p90;
              if(vNum >= p90) isOutlierTop = true;
              else if(vNum <= p10) isOutlierBot = true;
            }
          }
        }

        // Labels \u2014 density-gated; special cells always show
        const densityV = Math.max(0, Math.min(100, Number(s.labelDensity ?? 100)));
        const isSpecial = !!cell.severity || !!cell.isNew || isOutlierTop || isOutlierBot;
        let h = 0; const key = r + "|" + c;
        for(let k=0;k<key.length;k++) h = ((h<<5) - h + key.charCodeAt(k)) | 0;
        const bucket = Math.abs(h) % 100;
        const showValue = s.showLabels && (isSpecial || bucket < densityV);
        const allValues: (number | string | Date | null)[] = cell.values && cell.values.length > 0 ? cell.values : [cell.value];
        const allFormatted = cell.formatted && cell.formatted.length > 0 ? cell.formatted : [this.fmt(cell.value)];
        const count = allValues.length;

        if(isSplit){
          // SPLIT MODE: render one .hm-subbox per measure horizontally. Each sub-box
          // carries its own background color (scale OR FX) and text color (auto OR FX).
          // Font cap is per-sub-box below because text length + box width drive the
          // width-aware clamp (long text in a narrow sub-box needs a smaller font than
          // the height-based cap would allow).
          const heightCap = Math.floor(cellH * 0.24);
          for(let vi = 0; vi < count; vi++){
            const sub = document.createElement("div");
            sub.className = "hm-subbox";

            const mKey = "val:" + vi;
            const cfg = s.measureConfigs[mKey] ?? { bgScale: "", bgFx: "", textScale: "auto", textFx: "", width: 0 };
            const vType = data.valueTypes[vi] ?? "number";
            // Per-measure width: 0 = flex equal share (default), >0 = fixed px * scale.
            // Per-measure width comes from the per-slot m<vi>_boxWidth property
            // (independent per measure). 0 = auto (flex equal share); >0 = fixed px.
            const slotW = s.slotWidths[vi] ?? 0;
            if(slotW > 0){
              const w = slotW * sc;
              sub.style.flex = `0 0 ${w}px`;
              sub.style.width = w + "px";
            }
            // Empty slot: keep its space (alignment with the other boxes and the value
            // headers) but draw nothing and take no hover / tooltip / click.
            if(slotEmpty(vi)){
              sub.classList.add("hm-subbox-empty");
              el.appendChild(sub);
              continue;
            }
            const colIdx = data.valueColIndex[vi];
            const mn = data.mins[vi]   ?? data.min;
            const mx = data.maxes[vi]  ?? data.max;
            const me = data.means[vi]  ?? data.mean;
            const vNum = valAsNumber(allValues[vi]);

            // Background resolution priority:
            //   TEXT measure \u2014 per-slot FX rule output / per-slot constant (no scale applies)
            //   bgScale === "conditional" \u2192 per-slot FX rule ?? per-slot constant
            //   bgScale is a named scale     \u2192 colorForValue with that scale (numeric/date)
            //   bgScale === "" (default)     \u2192 colorForValue with the global scale
            const slotBgProp = `m${vi}_bgFx`;
            const slotTextProp = `m${vi}_textFx`;
            // "" = no colour: transparent box (the cell / group background shows through).
            const slotBgConst   = s.slotBgFx[vi]   ?? "";
            const slotTextConst = s.slotTextFx[vi] ?? "";
            let subBg: string;
            if(vType === "text"){
              const fxColor = cell.rowIdx !== undefined ? s.fxReader(cell.rowIdx, colIdx, slotBgProp) : null;
              subBg = fxColor || slotBgConst;
            } else if(cfg.bgScale === "conditional"){
              const fxColor = cell.rowIdx !== undefined ? s.fxReader(cell.rowIdx, colIdx, slotBgProp) : null;
              subBg = fxColor || slotBgConst;
            } else {
              const scale = cfg.bgScale || s.scaleName;
              subBg = colorForValue(isFinite(vNum) ? vNum : 0, mn, mx, me, scale, s.diverging);
            }
            // SEVERITY OVERRIDE (split mode): when the user has picked a color for the
            // active severity slot (plan.background is non-empty), it beats per-measure
            // FX / scale on EVERY sub-box of this cell. Matches single-measure behaviour
            // where outer cell gets `plan.background || baseBg`. Empty plan.background
            // means the user hasn't picked a severity color \u2192 fall through to per-slot.
            if(plan.background) subBg = plan.background;
            sub.style.background = subBg;

            // Text color resolution priority:
            //   textScale === "conditional" \u2192 per-slot FX rule ?? per-slot constant ?? luminance flip
            //   textScale === "auto"         \u2192 luminance flip
            //   textScale is a named scale (numeric only) \u2192 colorForValue applied to text color
            // No background = theme text colour ("" inherits); white on transparent is invisible.
            let subTxt: string;
            const autoTxt = subBg ? textColorFor(subBg) : "";
            if(cfg.textScale === "conditional"){
              const fxColor = cell.rowIdx !== undefined ? s.fxReader(cell.rowIdx, colIdx, slotTextProp) : null;
              subTxt = fxColor || slotTextConst || autoTxt;
            } else if(cfg.textScale === "auto" || !cfg.textScale || vType === "text"){
              subTxt = autoTxt;
            } else {
              subTxt = colorForValue(isFinite(vNum) ? vNum : 0, mn, mx, me, cfg.textScale, s.diverging);
            }
            sub.style.color = subTxt;

            if(showValue){
              const v = document.createElement("span");
              v.className = "hm-v";
              const txt = allFormatted[vi] ?? "";
              v.textContent = txt;
              // Width-aware cap: estimate px-per-char \u2248 0.58 * fontSize for Segoe UI.
              // subWGuess = fixed slot width OR equal flex share of the cell. Subtract a
              // small horizontal padding (~8px) so text doesn't kiss the edge.
              const subWGuess = slotW > 0 ? slotW * sc : Math.max(1, cellW / count);
              const textLen = Math.max(1, txt.length);
              const widthCap = Math.floor((subWGuess - 8) / (textLen * 0.58));
              // Per-measure font override: user-set value (px) bypasses auto caps.
              // Scaled by body `sc` so the override tracks zoom. 0 = auto.
              const slotFs = (s.slotFontSizes?.[vi] ?? 0);
              const valFs = slotFs > 0
                ? Math.max(1, Math.floor(slotFs * sc))
                : Math.max(10 * sc, Math.min(heightCap, widthCap));
              v.style.fontSize = valFs + "px";
              if(slotFs > 0) v.dataset.fs = String(slotFs);   // export: the user-set size
              sub.appendChild(v);
            }
            // Sub-box click \u2192 pass the slot index to the click callback so independent
            // mode can filter by just this measure's paired target column. stopPropagation
            // prevents the outer cell listener from also firing (which would filter by all).
            const subSlotIdx = vi;
            sub.dataset.slot = String(subSlotIdx);
            this.hits.set(sub, { cell, subIdx: subSlotIdx, cellEl: el });
            // Per-sub-box hover that mirrors filter-click scope.
            //   independent \u2192 only this sub-box highlights.
            //   dependentAnd + slot toggled ON  \u2192 highlight all toggled-ON siblings.
            //   dependentAnd + slot toggled OFF \u2192 only this sub-box (acts independent).
            // This matches the click contract: hovering previews what clicking would do.
            sub.style.cursor = "pointer";
            el.appendChild(sub);
          }
        } else if(showValue){
          // STACK MODE (or single value): current behavior \u2014 one box, vertically stacked measures.
          // Font is capped by BOTH cellH (so rows divide sensibly when multiple measures
          // stack) AND cellW (so long text in wide-cell / few-row scenarios doesn't blow
          // out horizontally). Critical after cross-filter: when filtering reduces rows
          // to ~3, cellH becomes huge and a height-only cap produced 150px+ fonts that
          // overflowed into neighbouring columns.
          const stack = document.createElement("div");
          stack.className = "hm-cell-stack";
          const heightCap = Math.floor(cellH * (count > 1 ? 0.22 : 0.28) / Math.max(1, count === 1 ? 1 : count));
          // Longest string across all measures drives the width cap (uniform font in stack).
          const maxLen = Math.max(1, ...allFormatted.map(f => (f ?? "").length));
          const widthCap = Math.floor((cellW - 8) / (maxLen * 0.58));
          const autoFs = Math.max(10 * sc, Math.min(heightCap, widthCap));
          for(let vi = 0; vi < count; vi++){
            const pair = document.createElement("div");
            pair.className = "hm-cell-pair" + (count > 1 ? " multi" : "");
            const v = document.createElement("span");
            v.className = "hm-v";
            v.textContent = allFormatted[vi] ?? "";
            // Per-measure override wins over the shared auto cap. Scaled by body zoom.
            const slotFs = (s.slotFontSizes?.[vi] ?? 0);
            v.style.fontSize = (slotFs > 0 ? Math.max(1, Math.floor(slotFs * sc)) : autoFs) + "px";
            if(slotFs > 0) v.dataset.fs = String(slotFs);   // export: the user-set size
            pair.appendChild(v);
            stack.appendChild(pair);
          }
          el.appendChild(stack);
        }

        // New dot
        if(s.showNewBadge && cell.isNew && !cell.severity){
          const d = document.createElement("div");
          d.className = "hm-new-dot";
          el.appendChild(d);
        }

        // Outlier marker
        if(s.showOutliers && !cell.severity && (isOutlierTop || isOutlierBot)){
          const isTop = isOutlierTop;
          const isBot = isOutlierBot;
          if(isTop || isBot){
            const leg = Math.floor(Math.min(cellW, cellH) * 0.3);
            const mk = document.createElement("div");
            mk.className = "hm-marker";
            mk.style.borderLeft = leg+"px solid transparent";
            mk.style.borderTop  = leg+"px solid " + (isTop ? "var(--hm-outlier-top)" : "var(--hm-outlier-bot)");
            el.appendChild(mk);
          }
        }

        // Compare delta badge
        // Computes pct diff between the PRIMARY numeric measure and the Binding Fields
        // "compare" measure: (primary - compare) / compare * 100. The compare measure acts
        // as the reference (e.g. prior-period, plan, baseline) and is bound from the
        // existing Values role \u2014 no separate priorValue data role is needed.
        // Disabled when: compare toggle off, no compare measure chosen (-1), primary and
        // compare point at the same measure, or either value isn't finite / is zero.
        const compareIdx = s.bindingFields.compare;
        const primaryIdx = data.primaryNumericIdx;
        if(s.compare && compareIdx >= 0 && primaryIdx >= 0 && compareIdx !== primaryIdx && cell.values){
          const primaryVal = valAsNumber(cell.values[primaryIdx]);
          const compareVal = valAsNumber(cell.values[compareIdx]);
          if(isFinite(primaryVal) && isFinite(compareVal) && compareVal !== 0){
            const pct = ((primaryVal - compareVal) / compareVal) * 100;
            const abs = Math.abs(pct);
            const b = document.createElement("div");
            b.className = "hm-delta " + (abs < 1 ? "flat" : pct > 0 ? "pos" : "neg");
            b.textContent = (pct > 0 ? "+" : "") + pct.toFixed(1) + "%";
            el.appendChild(b);
          }
        }

        // Events
        // In split mode each sub-box owns its click (per-measure filter dispatch).
        // Attaching an outer click would fire with subIdx=0 whenever the user taps
        // the cell's gap/padding \u2014 producing an all-measures AND filter in dependent
        // mode. That contradicts "click per each measure, not all cells." Outer click
        // is only wired up when the cell renders as a single box (stack / single measure).
        if(!isSplit) this.hits.set(el, { cell, cellEl: el });
        else this.cellHits.set(el, cell);   // gaps / padding of a split cell: right-click only
        // Outer-cell tooltip only for single-box renderings (single measure /
        // stack mode). In split mode each sub-box has its own per-measure tooltip
        // wired up above; an outer tooltip here would leak "all-measures" into
        // sub-box hovers and contradict the native-matrix-style single-measure
        // contract the user asked for.


        row.appendChild(el);
      });

      if(s.showTotals && rowTotalIdx >= 0){
        const t = this.elDiv(this.fmt(rowTotals.get(r) ?? 0), "hm-total-chip");
        row.appendChild(t);
      } else if(s.showTotals){
        row.appendChild(this.elDiv("", "hm-total-chip"));
      }
      this.data.appendChild(row);
    });

    // Col totals row \u2014 inside .hm-data (scrolls vertically with cells). If later
    // requested, this could be promoted to a 5th always-visible pane pinned at
    // bottom; for now it matches current behaviour.
    if(s.showTotals){
      const ctr = document.createElement("div");
      ctr.className = "hm-row hm-col-total-row";
      ctr.style.gridTemplateColumns = gridTemplate;
      ctr.style.gap = gap+"px";
      let grand = 0;
      cols.forEach(c => {
        const tot = rows.reduce((a,r)=>{
          const cell = at(r, c);
          if(!cell) return a;
          if(rowTotalIdx >= 0 && cell.values){
            const n = valAsNumber(cell.values[rowTotalIdx]);
            return isFinite(n) ? a + n : a;
          }
          return a + (cell.value || 0);
        }, 0);
        grand += tot;
        ctr.appendChild(this.elDiv(this.fmt(tot), "hm-total-chip col"));
      });
      ctr.appendChild(this.elDiv(this.fmt(grand), "hm-total-chip grand"));
      this.data.appendChild(ctr);

      // Matching sigma label in .hm-rowlbl so vertical alignment reads right when
      // row labels are visible. If row labels are hidden, we skip this too.
      if(s.showRowLabels){
        const totalLabel = this.elDiv("\u03a3", "hm-row-label muted");
        this.rowlbl.appendChild(totalLabel);
      }
    }

    // Restore scroll on the MASTER pane. The sync listener fires and propagates to
    // colhdr + rowlbl automatically. If there's no overflow (content smaller than
    // viewport), reset slave scroll to 0 so stale positions from a prior larger
    // dataset don't leave the slaves mis-aligned.
    this.data.scrollLeft = prevScrollLeft;
    this.data.scrollTop  = prevScrollTop;
    // Bottom-aligned rows that overflow start scrolled to the bottom (rows nearest the axis),
    // on first render and whenever the row count or alignment changes.
    const alignSig = rows.length + "|" + s.rowAlign;
    if(s.rowAlign === "bottom" && alignSig !== this._alignSig) this.data.scrollTop = this.data.scrollHeight;
    this._alignSig = alignSig;
    if(this.data.scrollWidth  <= this.data.clientWidth)  this.colhdr.scrollLeft = 0;
    if(this.data.scrollHeight <= this.data.clientHeight) this.rowlbl.scrollTop  = 0;
    // Explicit sync once \u2014 programmatic scroll writes may or may not dispatch
    // a scroll event synchronously; this guarantees slaves are aligned post-render.
    this.colhdr.scrollLeft = this.data.scrollLeft;
    this.rowlbl.scrollTop  = this.data.scrollTop;
  }

  private elDiv(text: string, cls: string): HTMLElement {
    const d = document.createElement("div"); d.className = cls; d.textContent = text; return d;
  }
  private fmt(n: number): string { return !isFinite(n) ? "\u2014" : (n>=1000 ? (n/1000).toFixed(1)+"K" : String(Math.round(n))); }

  private _measureCtx: CanvasRenderingContext2D | null = null;
  private measureMaxText(items: string[], fontPx: number, weight: number = 700): number {
    if(!this._measureCtx){
      const c = document.createElement("canvas");
      this._measureCtx = c.getContext("2d");
    }
    if(!this._measureCtx) return 48;
    this._measureCtx.font = `${weight} ${fontPx}px "Segoe UI", -apple-system, sans-serif`;
    let max = 0;
    for(const t of items){
      const w = this._measureCtx.measureText(t).width;
      if(w > max) max = w;
    }
    return Math.ceil(max);
  }
}
