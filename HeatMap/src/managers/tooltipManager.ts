import powerbi from "powerbi-visuals-api";
import ITooltipService = powerbi.extensibility.ITooltipService;
import ISelectionId = powerbi.visuals.ISelectionId;
import { Cell, ParsedData } from "../types";

export class TooltipManager {
  private throttleTimer = 0;

  constructor(private tooltipService: ITooltipService) {}

  attach(el: HTMLElement, cell: Cell, data: ParsedData, extras: () => { displayName: string; value: string }[]){
    el.addEventListener("mouseenter", e => this.show(e, cell, data, extras()));
    el.addEventListener("mousemove",  e => {
      if(this.throttleTimer) return;
      this.throttleTimer = window.setTimeout(()=>{ this.throttleTimer = 0; }, 50);
      this.move(e, cell, data, extras());
    });
    el.addEventListener("mouseleave", () => this.hide());
  }

  private items(cell: Cell, data: ParsedData, extras: { displayName: string; value: string }[]){
    const fmt = (n:number)=> n==null||!isFinite(n) ? "\u2014" : n.toLocaleString();
    const base = [
      { displayName: data.rowFieldName || "Row",  value: cell.rowLabel },
      { displayName: data.colFieldName || "Column", value: cell.colLabel },
      { displayName: data.valuesFieldName, value: fmt(cell.value) }
    ];
    if(cell.priorValue != null){
      const pct = cell.priorValue ? ((cell.value - cell.priorValue) / cell.priorValue) * 100 : 0;
      base.push({ displayName: "vs prior", value: (pct>=0?"+":"")+pct.toFixed(1)+"%" });
    }
    if(cell.severity)    base.push({ displayName: "Severity",    value: cell.severity });
    if(cell.alertReason) base.push({ displayName: "Alert reason", value: cell.alertReason });
    if(cell.outlierFlag) base.push({ displayName: "Outlier",      value: cell.outlierFlag });
    if(cell.isNew)       base.push({ displayName: "New",          value: "yes" });
    return [...base, ...extras, ...(cell.tooltipItems ?? [])];
  }

  private show(e: MouseEvent, cell: Cell, data: ParsedData, extras: {displayName:string;value:string}[]){
    this.tooltipService.show({
      coordinates: [e.clientX, e.clientY],
      isTouchEvent: false,
      dataItems: this.items(cell, data, extras),
      identities: [cell.selectionId]
    });
  }
  private move(e: MouseEvent, cell: Cell, data: ParsedData, extras: {displayName:string;value:string}[]){
    this.tooltipService.move({
      coordinates: [e.clientX, e.clientY],
      isTouchEvent: false,
      dataItems: this.items(cell, data, extras),
      identities: [cell.selectionId]
    });
  }
  hide(){ this.tooltipService.hide({ immediately: true, isTouchEvent: false }); }
}
