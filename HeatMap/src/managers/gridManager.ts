import { Cell, ParsedData } from "../types";
import { colorForValue, textColorFor } from "../colorScales";
import { planAnimation, SeverityPreset } from "./animationManager";
import { clear, rnd01 } from "../dom";

function hexToRgbTriple(hex: string): string {
  const h = hex.replace('#','');
  const r = parseInt(h.slice(0,2),16), g = parseInt(h.slice(2,4),16), b = parseInt(h.slice(4,6),16);
  return `${r|0},${g|0},${b|0}`;
}

export interface GridSettings {
  scaleName: string; diverging: boolean;
  showLabels: boolean; showTotals: boolean;
  showOutliers: boolean; showRowMax: boolean; showNewBadge: boolean;
  showCellText: boolean; cellTextDensity: number;
  showRowLabels: boolean; showColLabels: boolean;
  labelDensity: number;
  compare: boolean; pivot: boolean;
  cellRadius: number; cellGap: number; cellHeightMax: number;
  rowLabelWidth: number; totalColWidth: number;
  rowMaxColor: string; newDotColor: string; outlierTop: string; outlierBot: string;
  shimmerIntensity: number; maxAnimatedCells: number; animationRandomness: number;
  cellColor: string;
  sortMode: "none"|"asc"|"desc";
  severityPresets: Map<string, SeverityPreset>;
  defaultAnim: any; defaultSpeed: number;
  searchFilter: Set<string> | null;
  focusedRow: string | null;
  focusedCol: string | null;
  selectedKey: string | null;
  highlightMode: boolean;
}

export interface GridCallbacks {
  onCellClick: (c: Cell, shift: boolean) => void;
  onCellContext: (c: Cell, e: MouseEvent) => void;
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
  }

  getRoot(): HTMLElement { return this.root; }

  findCellElement(key: string): HTMLElement | null {
    return this.root.querySelector(`.hm-cell[data-key="${CSS.escape(key)}"]`);
  }

  render(data: ParsedData, s: GridSettings){
    clear(this.root);
    // pivot
    const rows = s.pivot ? data.cols.slice() : data.rows.slice();
    const cols = s.pivot ? data.rows.slice() : data.cols.slice();
    const rowLabels = s.pivot ? data.colLabels : data.rowLabels;
    const colLabels = s.pivot ? data.rowLabels : data.colLabels;
    const at = (r: string, c: string): Cell | undefined =>
      s.pivot ? data.cellByKey.get(c+"\u0001"+r) : data.cellByKey.get(r+"\u0001"+c);

    // sort rows
    const rowTotals = new Map<string, number>();
    rows.forEach(r => rowTotals.set(r, cols.reduce((a,c)=>a+((at(r,c)?.value)||0), 0)));
    if(s.sortMode === "desc") rows.sort((a,b)=> (rowTotals.get(b)!) - (rowTotals.get(a)!));
    if(s.sortMode === "asc")  rows.sort((a,b)=> (rowTotals.get(a)!) - (rowTotals.get(b)!));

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
    const gap = s.cellGap * sc;
    const headerH = s.showColLabels ? 30 * sc : 0; // col header row
    const totalRowH = s.showTotals ? 50 * sc : 0; // col totals row
    // Min cell width derived from widest column header so headers don't wrap/truncate.
    const headerLabels = cols.map(c => colLabels[c] ?? c);
    const headerMinW = this.measureMaxText(headerLabels, 11 * sc, 600) + 20 * sc;
    const cellWFromFit = Math.floor((availW - labelW - totalW - (cols.length+1)*gap) / Math.max(1, cols.length));
    const cellW = Math.max(36, cellWFromFit, Math.ceil(headerMinW));
    const cellHFromAvail = Math.floor((availH - headerH - totalRowH - (rows.length+1)*gap) / Math.max(1, rows.length));
    const maxCap = s.cellHeightMax > 0 ? s.cellHeightMax * sc : Infinity;
    const cellH = Math.max(24 * sc, Math.min(cellHFromAvail, maxCap));
    const gridTemplate = (s.showRowLabels ? `${labelW}px ` : "") + `repeat(${cols.length}, ${cellW}px)${s.showTotals ? ` ${totalW}px` : ""}`;

    this.root.style.setProperty("--hm-cell-h", cellH+"px");
    this.root.style.setProperty("--hm-cell-radius", s.cellRadius+"px");
    this.root.style.setProperty("--hm-cell-gap", gap+"px");
    this.root.style.setProperty("--hm-row-max-color", s.rowMaxColor);
    this.root.style.setProperty("--hm-new-dot-color", s.newDotColor);
    this.root.style.setProperty("--hm-outlier-top", s.outlierTop);
    this.root.style.setProperty("--hm-outlier-bot", s.outlierBot);

    // header row (skipped entirely when column labels are hidden)
    if(s.showColLabels){
      const hdr = document.createElement("div");
      hdr.className = "hm-row hm-col-header";
      hdr.style.gridTemplateColumns = gridTemplate;
      hdr.style.gap = gap+"px";
      if(s.showRowLabels) hdr.appendChild(this.elDiv("", "hm-row-label-spacer"));
      cols.forEach(c=>{
        const el = this.elDiv(colLabels[c] ?? c, "hm-col-label" + (s.focusedCol===c ? " focused" : ""));
        el.addEventListener("click", ()=> this.callbacks.onColHeaderClick(c));
        hdr.appendChild(el);
      });
      if(s.showTotals) hdr.appendChild(this.elDiv("\u03a3", "hm-col-total-spacer"));
      this.root.appendChild(hdr);
    }

    // data rows
    let shimmerBudget = Math.max(0, s.maxAnimatedCells);
    rows.forEach(r=>{
      const row = document.createElement("div");
      row.className = "hm-row hm-data-row";
      row.style.gridTemplateColumns = gridTemplate;
      row.style.gap = gap+"px";
      if(s.focusedRow && s.focusedRow !== r) row.classList.add("dim");

      const rowLabel = this.elDiv(rowLabels[r] ?? r, "hm-row-label" + (s.focusedRow===r ? " focused" : ""));
      rowLabel.addEventListener("click", ()=> this.callbacks.onRowHeaderClick(r));
      if(s.showRowLabels) row.appendChild(rowLabel);

      // row max
      const rowCells = cols.map(c => at(r,c)?.value ?? -Infinity);
      const rowMaxIdx = rowCells.indexOf(Math.max(...rowCells));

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

        const baseBg = cell.colorOverride
          || (s.scaleName === "fixed" ? s.cellColor
              : colorForValue(cell.value, data.min, data.max, data.mean, s.scaleName, s.diverging));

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
        el.style.background = bg;
        el.style.color = textColorFor(bg);
        // Border/glow color for animations (beacon, alert rings) follows the cell's actual color.
        el.style.setProperty("--hm-sev-rgb", hexToRgbTriple(bg));
        if(plan.inlineAnimation){ el.style.animation = plan.inlineAnimation; }
        if(plan.cssClass){ el.classList.add(plan.cssClass); }
        if(plan.cssClass === "anim-shimmer") shimmerBudget--;

        // Dim focus + highlight
        if(s.focusedCol && s.focusedCol !== c) el.classList.add("dim");
        if(s.highlightMode && !cell.highlighted) el.classList.add("dim");
        if(s.searchFilter && !s.searchFilter.has(r+"\u0001"+c) && !s.searchFilter.has(c+"\u0001"+r)) el.classList.add("faded");
        if(s.selectedKey === (s.pivot? c+"\u0001"+r : r+"\u0001"+c)) el.classList.add("selected");

        // Row-max outline
        if(s.showRowMax && ci === rowMaxIdx && !cell.severity) el.classList.add("row-max");

        // Labels \u2014 density-gated; special cells always show
        const densityV = Math.max(0, Math.min(100, Number(s.labelDensity)    || 100));
        const densityT = Math.max(0, Math.min(100, Number(s.cellTextDensity) || 100));
        const isSpecial = !!cell.severity || !!cell.isNew
          || (s.showOutliers && (cell.outlierFlag === "top" || cell.outlierFlag === "bottom"
            || (cell.outlierFlag == null && (cell.value >= data.p90 || cell.value <= data.p10))));
        let h = 0; const key = r + "|" + c;
        for(let k=0;k<key.length;k++) h = ((h<<5) - h + key.charCodeAt(k)) | 0;
        const bucket = Math.abs(h) % 100;
        const showValue = s.showLabels   && (isSpecial || bucket < densityV);
        const showText  = s.showCellText && !!cell.cellText && (isSpecial || bucket < densityT);
        if(showValue || showText){
          const stack = document.createElement("div");
          stack.className = "hm-cell-stack";
          if(showText){
            const t = document.createElement("span");
            t.className = "hm-t";
            t.textContent = cell.cellText!;
            t.style.fontSize = Math.max(10 * sc, Math.floor(cellH*0.22))+"px";
            stack.appendChild(t);
          }
          if(showValue){
            const v = document.createElement("span");
            v.className = "hm-v";
            v.textContent = this.fmt(cell.value);
            v.style.fontSize = Math.max(11 * sc, Math.floor(cellH*0.28))+"px";
            stack.appendChild(v);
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
        if(s.showOutliers && !cell.severity){
          const isTop = cell.outlierFlag === "top" || (cell.outlierFlag == null && cell.value >= data.p90);
          const isBot = cell.outlierFlag === "bottom" || (cell.outlierFlag == null && cell.value <= data.p10);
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
        if(s.compare && cell.priorValue != null && cell.priorValue !== 0){
          const pct = ((cell.value - cell.priorValue) / cell.priorValue) * 100;
          const abs = Math.abs(pct);
          const b = document.createElement("div");
          b.className = "hm-delta " + (abs < 1 ? "flat" : pct > 0 ? "pos" : "neg");
          b.textContent = (pct > 0 ? "+" : "") + pct.toFixed(1) + "%";
          el.appendChild(b);
        }

        // Events
        el.addEventListener("click", (e) => this.callbacks.onCellClick(cell, e.shiftKey));
        el.addEventListener("contextmenu", (e) => this.callbacks.onCellContext(cell, e));
        this.callbacks.onAttachHover(el, cell);

        row.appendChild(el);
      });

      if(s.showTotals){
        const t = this.elDiv(this.fmt(rowTotals.get(r) ?? 0), "hm-total-chip");
        row.appendChild(t);
      }
      this.root.appendChild(row);
    });

    // col totals row
    if(s.showTotals){
      const ctr = document.createElement("div");
      ctr.className = "hm-row hm-col-total-row";
      ctr.style.gridTemplateColumns = gridTemplate;
      ctr.style.gap = gap+"px";
      if(s.showRowLabels) ctr.appendChild(this.elDiv("\u03a3", "hm-row-label muted"));
      let grand = 0;
      cols.forEach(c=>{
        const tot = rows.reduce((a,r)=> a + ((at(r,c)?.value) || 0), 0);
        grand += tot;
        ctr.appendChild(this.elDiv(this.fmt(tot), "hm-total-chip col"));
      });
      ctr.appendChild(this.elDiv(this.fmt(grand), "hm-total-chip grand"));
      this.root.appendChild(ctr);
    }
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
