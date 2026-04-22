import powerbi from "powerbi-visuals-api";
import ITooltipService = powerbi.extensibility.ITooltipService;
import ISelectionId = powerbi.visuals.ISelectionId;
import { Cell, ParsedData } from "../types";

export class TooltipManager {
  private throttleTimer = 0;

  constructor(private tooltipService: ITooltipService) {}

  /** `subIdx` (when provided) narrows the tooltip to a single measure \u2014 used by
   *  split-mode sub-box hovers, matching the native-matrix per-cell tooltip
   *  contract. When undefined, the tooltip shows every bound Values measure
   *  (used by stack mode and single-measure cells where the outer cell IS the
   *  whole story). */
  attach(el: HTMLElement, cell: Cell, data: ParsedData, extras: () => { displayName: string; value: string }[], subIdx?: number){
    el.addEventListener("mouseenter", e => this.show(e, cell, data, extras(), subIdx));
    el.addEventListener("mousemove",  e => {
      if(this.throttleTimer) return;
      this.throttleTimer = window.setTimeout(()=>{ this.throttleTimer = 0; }, 50);
      this.move(e, cell, data, extras(), subIdx);
    });
    el.addEventListener("mouseleave", () => this.hide());
  }

  private items(cell: Cell, data: ParsedData, extras: { displayName: string; value: string }[], subIdx?: number){
    const fmt = (n:any)=>{
      if(n == null) return "\u2014";
      if(n instanceof Date) return n.toLocaleDateString();
      const num = Number(n);
      return isFinite(num) ? num.toLocaleString() : String(n);
    };
    const base: { displayName: string; value: string }[] = [
      { displayName: data.rowFieldName || "Row",    value: cell.rowLabel },
      { displayName: data.colFieldName || "Column", value: cell.colLabel }
    ];
    const names = data.valueFieldNames ?? [];
    if(subIdx !== undefined && subIdx >= 0 && subIdx < names.length && cell.values){
      // Per-sub-box mode: ONLY the hovered measure's line, native-matrix style.
      const formatted = cell.formatted?.[subIdx];
      const raw = cell.values[subIdx];
      base.push({
        displayName: names[subIdx],
        value: (formatted && formatted.length > 0) ? formatted : fmt(raw)
      });
    } else if(names.length > 0 && cell.values){
      // Stack / single-measure cell: show every bound measure in order.
      for(let i = 0; i < names.length; i++){
        const formatted = cell.formatted?.[i];
        const raw = cell.values[i];
        base.push({
          displayName: names[i],
          value: (formatted && formatted.length > 0) ? formatted : fmt(raw)
        });
      }
    } else {
      base.push({ displayName: data.valuesFieldName, value: fmt(cell.value) });
    }
    if(cell.severity)    base.push({ displayName: "Alert",             value: cell.severity });
    if(cell.alertReason) base.push({ displayName: "Alert description", value: cell.alertReason });
    if(cell.outlierFlag) base.push({ displayName: "Outlier",      value: cell.outlierFlag });
    if(cell.isNew)       base.push({ displayName: "New",          value: "yes" });
    return [...base, ...extras, ...(cell.tooltipItems ?? [])];
  }

  private show(e: MouseEvent, cell: Cell, data: ParsedData, extras: {displayName:string;value:string}[], subIdx?: number){
    this.tooltipService.show({
      coordinates: [e.clientX, e.clientY],
      isTouchEvent: false,
      dataItems: this.items(cell, data, extras, subIdx),
      identities: [cell.selectionId]
    });
  }
  private move(e: MouseEvent, cell: Cell, data: ParsedData, extras: {displayName:string;value:string}[], subIdx?: number){
    this.tooltipService.move({
      coordinates: [e.clientX, e.clientY],
      isTouchEvent: false,
      dataItems: this.items(cell, data, extras, subIdx),
      identities: [cell.selectionId]
    });
  }
  hide(){ this.tooltipService.hide({ immediately: true, isTouchEvent: false }); }
}
