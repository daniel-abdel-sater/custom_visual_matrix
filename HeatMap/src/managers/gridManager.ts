import { Cell, ParsedData } from "../types";
import { colorForValue, textColorFor } from "../colorScales";
import { planAnimation, SeverityPreset } from "./animationManager";
import { clear, rnd01 } from "../dom";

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
  onRowHeaderClick: (row: string) => void;
  onColHeaderClick: (col: string) => void;
  onAttachHover: (el: HTMLElement, c: Cell) => void;
}

export class GridManager {
  private root: HTMLElement;
  constructor(parent: HTMLElement, private callbacks: GridCallbacks){
    this.root = document.createElement("div");
    this.root.className = "hm-grid-wrap";
    parent.appendChild(this.root);
    this.attachDragToPan();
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
        // Prevent page from scrolling when space is held over the grid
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

    this.root.addEventListener("pointerdown", (e: PointerEvent) => {
      if(e.button !== 0) return;
      if(!spaceHeld) return; // Drag only when space is held
      dragging = true; moved = false;
      startX = e.clientX; startY = e.clientY;
      startSL = this.root.scrollLeft; startST = this.root.scrollTop;
      this.root.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    this.root.addEventListener("pointermove", (e: PointerEvent) => {
      if(!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if(!moved && (Math.abs(dx) > THRESHOLD || Math.abs(dy) > THRESHOLD)){
        moved = true;
        this.root.classList.add("hm-dragging");
      }
      if(moved){
        this.root.scrollLeft = startSL - dx;
        this.root.scrollTop  = startST - dy;
      }
    });
    const end = (e: PointerEvent) => {
      if(!dragging) return;
      dragging = false;
      this.root.releasePointerCapture(e.pointerId);
      this.root.classList.remove("hm-dragging");
      if(moved){
        // Suppress the click that follows pointerup (P6)
        const blockClick = (ev: MouseEvent) => {
          ev.stopPropagation(); ev.preventDefault();
          this.root.removeEventListener("click", blockClick, true);
        };
        this.root.addEventListener("click", blockClick, true);
      }
    };
    this.root.addEventListener("pointerup",     end);
    this.root.addEventListener("pointercancel", end);

    // Horizontal scroll via vertical wheel (trackpad deltaX too)
    this.root.addEventListener("wheel", (e: WheelEvent) => {
      if(e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; // native horizontal scroll
      // Let vertical wheel keep vertical scroll as primary; shift+wheel for horizontal stays standard.
    }, { passive: true });

    // JS-driven sticky \u2014 set CSS variables on every scroll so the transform-based
    // freeze rules (in visual.less) follow the scroll position precisely. This
    // replaces `position: sticky` which had a Chromium paint-cache bug where the
    // sticky element's background stopped repainting on cross-axis scroll.
    //
    // rAF-throttled to coalesce multiple scroll events per frame. The diagnostic
    // log is folded into the same listener \u2014 toggle with globalThis._hmScrollLog.
    let scrollRaf = 0;
    const onScroll = () => {
      if(scrollRaf) return;
      scrollRaf = requestAnimationFrame(() => {
        scrollRaf = 0;
        const sL = this.root.scrollLeft;
        const sT = this.root.scrollTop;
        const scrollMaxY = Math.max(0, this.root.scrollHeight - this.root.clientHeight);
        this.root.style.setProperty("--hm-scroll-x", sL + "px");
        this.root.style.setProperty("--hm-scroll-y-top", sT + "px");
        this.root.style.setProperty("--hm-scroll-y-bottom", (sT - scrollMaxY) + "px");

        if((globalThis as any)._hmScrollLog !== false){
          const wrapRect = this.root.getBoundingClientRect();
          const hdr = this.root.querySelector<HTMLElement>(".hm-col-header");
          const firstLbl = this.root.querySelector<HTMLElement>(".hm-data-row .hm-row-label");
          const hdrRect = hdr?.getBoundingClientRect();
          const lblRect = firstLbl?.getBoundingClientRect();
          console.log(
            `[HeatMap/scroll] sL=${sL} sT=${sT} maxY=${scrollMaxY} ` +
            `| wrap=${Math.round(wrapRect.left)},${Math.round(wrapRect.top)} ${Math.round(wrapRect.width)}x${Math.round(wrapRect.height)} ` +
            (hdrRect
              ? `| hdr=${Math.round(hdrRect.left - wrapRect.left)},${Math.round(hdrRect.top - wrapRect.top)} ${Math.round(hdrRect.width)}x${Math.round(hdrRect.height)} `
              : "| hdr=<missing> ") +
            (lblRect
              ? `| lbl=${Math.round(lblRect.left - wrapRect.left)},${Math.round(lblRect.top - wrapRect.top)} ${Math.round(lblRect.width)}x${Math.round(lblRect.height)}`
              : "| lbl=<missing>")
          );
        }
      });
    };
    this.root.addEventListener("scroll", onScroll, { passive: true });
    // Run once immediately so initial vars are set before the user scrolls.
    onScroll();
  }

  getRoot(): HTMLElement { return this.root; }

  findCellElement(key: string): HTMLElement | null {
    return this.root.querySelector(`.hm-cell[data-key="${CSS.escape(key)}"]`);
  }

  render(data: ParsedData, s: GridSettings){
    // Save scroll position so the viewport doesn't snap to (0,0) during the rebuild
    // transition. Without this, every keystroke in the search box re-runs renderGridOnly,
    // which clears children \u2192 scrollTop clamps to 0 \u2192 user sees the grid jumping to top
    // before the focus scroll re-runs.
    const prevScrollLeft = this.root.scrollLeft;
    const prevScrollTop  = this.root.scrollTop;
    clear(this.root);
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
    if(s.rowSort === "desc") rows.reverse();
    // rowSort === "asc" or "none" \u2192 leave natural ascending order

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
    const headerH = s.showColLabels ? 30 * sc : 0; // col header row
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
    if(fixedW > 0){
      cellW = Math.max(minCell, fixedW * sc);
    } else {
      const cellWFromFit = Math.floor((availW - labelW - totalW - (cols.length+1)*gap) / Math.max(1, cols.length));
      cellW = Math.max(minCell, cellWFromFit, Math.ceil(headerMinW));
    }
    // Height: 0 = dynamic (fill available). >0 = fixed (exact pixels * scale).
    const fixedH = Number(s.cellHeightMax) || 0;
    let cellH: number;
    if(fixedH > 0){
      cellH = Math.max(minCell, fixedH * sc);
    } else {
      const cellHFromAvail = Math.floor((availH - headerH - totalRowH - (rows.length+1)*gapV) / Math.max(1, rows.length));
      cellH = Math.max(minCell, cellHFromAvail);
    }
    const gridTemplate = (s.showRowLabels ? `${labelW}px ` : "") + `repeat(${cols.length}, ${cellW}px)${s.showTotals ? ` ${totalW}px` : ""}`;

    this.root.style.setProperty("--hm-cell-h", cellH+"px");
    this.root.style.setProperty("--hm-cell-radius", s.cellRadius+"px");
    this.root.style.setProperty("--hm-cell-gap", gap+"px");
    this.root.style.setProperty("--hm-cell-gap-v", gapV+"px");
    this.root.style.setProperty("--hm-row-max-color", s.rowMaxColor);
    this.root.style.setProperty("--hm-new-dot-color", s.newDotColor);
    this.root.style.setProperty("--hm-outlier-top", s.outlierTop);
    this.root.style.setProperty("--hm-outlier-bot", s.outlierBot);

    // Extra column gap for multi-value split mode (affects header row + all data rows).
    const anyCellSplit = s.multiValueLayout === "split" &&
      !!data.cells.find(c => c.values && c.values.length > 1);
    const colExtra = anyCellSplit ? Math.max(0, Number(s.multiValueColumnGap) || 0) * sc : 0;
    const effectiveGap = gap + colExtra;

    // Build (but don't append) the column header row \u2014 it may go at the top OR the
    // bottom of the grid depending on `s.colHeaderPos`. The position class stamped
    // here (`col-hdr-top` / `col-hdr-bottom`) drives the sticky rule in CSS so the
    // freeze pins to the correct edge.
    const buildColHeader = (): HTMLElement => {
      const hdr = document.createElement("div");
      hdr.className = "hm-row hm-col-header "
        + (s.colHeaderPos === "bottom" ? "col-hdr-bottom" : "col-hdr-top");
      hdr.style.gridTemplateColumns = gridTemplate;
      hdr.style.gap = effectiveGap + "px";
      if(s.showRowLabels) hdr.appendChild(this.elDiv("", "hm-row-label-spacer"));
      cols.forEach(c=>{
        const el = this.elDiv(colLabels[c] ?? c, "hm-col-label" + (s.focusedCol===c ? " focused" : ""));
        el.addEventListener("click", ()=> this.callbacks.onColHeaderClick(c));
        hdr.appendChild(el);
      });
      if(s.showTotals) hdr.appendChild(this.elDiv("\u03a3", "hm-col-total-spacer"));
      return hdr;
    };

    // Append column header at top if requested (bottom placement is handled after
    // the data rows are appended below).
    if(s.showColLabels && s.colHeaderPos !== "bottom"){
      this.root.appendChild(buildColHeader());
    }

    // data rows
    let shimmerBudget = Math.max(0, s.maxAnimatedCells);
    rows.forEach(r=>{
      const row = document.createElement("div");
      row.className = "hm-row hm-data-row";
      row.style.gridTemplateColumns = gridTemplate;
      row.style.gap = effectiveGap + "px";
      if(s.focusedRow && s.focusedRow !== r) row.classList.add("dim");

      const rowLabel = this.elDiv(rowLabels[r] ?? r, "hm-row-label" + (s.focusedRow===r ? " focused" : ""));
      rowLabel.addEventListener("click", ()=> this.callbacks.onRowHeaderClick(r));
      if(s.showRowLabels) row.appendChild(rowLabel);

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

        if(!cell){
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
          const fxColor = cell.rowIdx !== undefined ? s.fxReader(cell.rowIdx, colIdx0, "m0_bgFx") : null;
          baseBg = fxColor ?? s.slotBgFx[0] ?? "#3b82f6";
        } else if(primaryCfg && primaryCfg.bgScale === "conditional"){
          const fxColor = cell.rowIdx !== undefined ? s.fxReader(cell.rowIdx, colIdx0, "m0_bgFx") : null;
          baseBg = fxColor ?? s.slotBgFx[0] ?? "#3b82f6";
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
          if(primaryCfg && primaryCfg.textScale === "conditional"){
            const fxColor = cell.rowIdx !== undefined ? s.fxReader(cell.rowIdx, colIdx0, "m0_textFx") : null;
            primaryText = fxColor ?? s.slotTextFx[0] ?? textColorFor(bg);
          } else if(primaryCfg && primaryCfg.textScale && primaryCfg.textScale !== "auto" && primaryType !== "text"){
            const mn0 = data.mins[0]  ?? data.min;
            const mx0 = data.maxes[0] ?? data.max;
            const me0 = data.means[0] ?? data.mean;
            primaryText = colorForValue(cell.value, mn0, mx0, me0, primaryCfg.textScale, s.diverging);
          } else {
            primaryText = textColorFor(bg);
          }
          el.style.color = isTransparent ? "" : primaryText;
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
            glowColor = fx ?? s.slotBgFx[glowIdx] ?? glowColor;
          } else {
            const mnG = data.mins[glowIdx]  ?? data.min;
            const mxG = data.maxes[glowIdx] ?? data.max;
            const meG = data.means[glowIdx] ?? data.mean;
            const vN = valAsNumber(cell.values[glowIdx]);
            if(glowCfg?.bgScale === "conditional"){
              const fx = cell.rowIdx !== undefined ? s.fxReader(cell.rowIdx, data.valueColIndex[glowIdx], glowSlotProp) : null;
              glowColor = fx ?? s.slotBgFx[glowIdx] ?? glowColor;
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
        const densityV = Math.max(0, Math.min(100, Number(s.labelDensity) || 100));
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
            const cfg = s.measureConfigs[mKey] ?? { bgScale: "", bgFx: "#3b82f6", textScale: "auto", textFx: "#ffffff", width: 0 };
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
            const slotBgConst   = s.slotBgFx[vi]   ?? "#3b82f6";
            const slotTextConst = s.slotTextFx[vi] ?? "#ffffff";
            let subBg: string;
            if(vType === "text"){
              const fxColor = cell.rowIdx !== undefined ? s.fxReader(cell.rowIdx, colIdx, slotBgProp) : null;
              subBg = fxColor ?? slotBgConst;
            } else if(cfg.bgScale === "conditional"){
              const fxColor = cell.rowIdx !== undefined ? s.fxReader(cell.rowIdx, colIdx, slotBgProp) : null;
              subBg = fxColor ?? slotBgConst;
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
            let subTxt: string;
            if(cfg.textScale === "conditional"){
              const fxColor = cell.rowIdx !== undefined ? s.fxReader(cell.rowIdx, colIdx, slotTextProp) : null;
              subTxt = fxColor ?? slotTextConst ?? textColorFor(subBg);
            } else if(cfg.textScale === "auto" || !cfg.textScale || vType === "text"){
              subTxt = textColorFor(subBg);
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
              const valFs = Math.max(10 * sc, Math.min(heightCap, widthCap));
              v.style.fontSize = valFs + "px";
              sub.appendChild(v);
            }
            // Sub-box click \u2192 pass the slot index to the click callback so independent
            // mode can filter by just this measure's paired target column. stopPropagation
            // prevents the outer cell listener from also firing (which would filter by all).
            const subSlotIdx = vi;
            sub.dataset.slot = String(subSlotIdx);
            sub.addEventListener("click", (e) => {
              e.stopPropagation();
              this.callbacks.onCellClick(cell, e.shiftKey, subSlotIdx);
            });
            sub.addEventListener("contextmenu", (e) => {
              e.stopPropagation();
              this.callbacks.onCellContext(cell, e as MouseEvent, subSlotIdx);
            });
            // Per-sub-box hover that mirrors filter-click scope.
            //   independent \u2192 only this sub-box highlights.
            //   dependentAnd + slot toggled ON  \u2192 highlight all toggled-ON siblings.
            //   dependentAnd + slot toggled OFF \u2192 only this sub-box (acts independent).
            // This matches the click contract: hovering previews what clicking would do.
            sub.addEventListener("mouseenter", () => {
              const mode = s.filterMode ?? "dependentAnd";
              const inc  = s.includedSlots ?? [];
              const groupWithSiblings = mode === "dependentAnd" && inc[subSlotIdx] !== false;
              if(groupWithSiblings){
                const subs = el.querySelectorAll<HTMLElement>(".hm-subbox");
                subs.forEach(sib => {
                  const k = Number(sib.dataset.slot);
                  if(!isFinite(k)) return;
                  if(inc[k] !== false) sib.classList.add("hm-subbox-hover");
                });
              } else {
                sub.classList.add("hm-subbox-hover");
              }
            });
            sub.addEventListener("mouseleave", () => {
              const subs = el.querySelectorAll<HTMLElement>(".hm-subbox.hm-subbox-hover");
              subs.forEach(sib => sib.classList.remove("hm-subbox-hover"));
            });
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
          const valFs = Math.max(10 * sc, Math.min(heightCap, widthCap));
          for(let vi = 0; vi < count; vi++){
            const pair = document.createElement("div");
            pair.className = "hm-cell-pair" + (count > 1 ? " multi" : "");
            const v = document.createElement("span");
            v.className = "hm-v";
            v.textContent = allFormatted[vi] ?? "";
            v.style.fontSize = valFs + "px";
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
        if(!isSplit){
          el.addEventListener("click", (e) => this.callbacks.onCellClick(cell, e.shiftKey));
        }
        el.addEventListener("contextmenu", (e) => this.callbacks.onCellContext(cell, e));
        this.callbacks.onAttachHover(el, cell);

        row.appendChild(el);
      });

      if(s.showTotals && rowTotalIdx >= 0){
        const t = this.elDiv(this.fmt(rowTotals.get(r) ?? 0), "hm-total-chip");
        row.appendChild(t);
      } else if(s.showTotals){
        // No numeric measure \u2192 empty placeholder to preserve grid layout.
        row.appendChild(this.elDiv("", "hm-total-chip"));
      }
      this.root.appendChild(row);
    });

    // Column header at BOTTOM \u2014 appended after data rows, before the col-total row
    // (so totals, if shown, still sit at the visual bottom).
    if(s.showColLabels && s.colHeaderPos === "bottom"){
      this.root.appendChild(buildColHeader());
    }

    // col totals row
    if(s.showTotals){
      const ctr = document.createElement("div");
      ctr.className = "hm-row hm-col-total-row";
      ctr.style.gridTemplateColumns = gridTemplate;
      ctr.style.gap = gap+"px";
      if(s.showRowLabels) ctr.appendChild(this.elDiv("\u03a3", "hm-row-label muted"));
      let grand = 0;
      cols.forEach(c=>{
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
      this.root.appendChild(ctr);
    }

    // Restore scroll position AFTER children are back in the DOM so scrollTop/scrollLeft
    // don't get clamped to 0 during the empty interval.
    this.root.scrollLeft = prevScrollLeft;
    this.root.scrollTop  = prevScrollTop;

    // Sync scroll-driven CSS vars (JS-sticky variables) for the freshly-rebuilt DOM.
    // Programmatic scroll assignments above may or may not fire a scroll event; setting
    // vars directly guarantees the freeze-element transforms match the current offset.
    const scrollMaxY = Math.max(0, this.root.scrollHeight - this.root.clientHeight);
    this.root.style.setProperty("--hm-scroll-x", prevScrollLeft + "px");
    this.root.style.setProperty("--hm-scroll-y-top", prevScrollTop + "px");
    this.root.style.setProperty("--hm-scroll-y-bottom", (prevScrollTop - scrollMaxY) + "px");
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
