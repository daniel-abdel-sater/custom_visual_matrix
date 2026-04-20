import powerbi from "powerbi-visuals-api";
import DataView = powerbi.DataView;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import { valueFormatter as vf } from "powerbi-visuals-utils-formattingutils";
import { Cell, ParsedData, MappedFields, AnimName, ANIM_NAMES } from "./types";

function colIdx(cols: any[], role: string): number {
  return cols.findIndex(c => c.roles?.[role]);
}
function colIndices(cols: any[], role: string): number[] {
  const out: number[] = [];
  cols.forEach((c,i)=>{ if(c.roles?.[role]) out.push(i); });
  return out;
}

const MONTHS_LONG  = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const MONTHS_SHORT = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const DAYS_LONG    = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
const DAYS_SHORT   = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];

/** .NET-style date format (PBI uses these: "mmmm yyyy", "MMM yyyy", "dd/MM/yyyy", etc.). */
function formatDate(d: Date, fmt: string): string {
  const yyyy = d.getFullYear();
  const M = d.getMonth();
  const D = d.getDate();
  const W = d.getDay();
  const H = d.getHours();
  const m = d.getMinutes();
  const s = d.getSeconds();
  const pad = (n: number, len = 2) => String(n).padStart(len, "0");
  // Process longest tokens first to avoid partial matches. Protect literal text in quotes.
  return fmt
    .replace(/yyyy/g, String(yyyy))
    .replace(/yy/g, pad(yyyy % 100))
    .replace(/MMMM/gi, MONTHS_LONG[M])
    .replace(/MMM/gi,  MONTHS_SHORT[M])
    .replace(/MM/g,    pad(M + 1))
    .replace(/\bM\b/g, String(M + 1))
    .replace(/dddd/gi, DAYS_LONG[W])
    .replace(/ddd/gi,  DAYS_SHORT[W])
    .replace(/dd/g,    pad(D))
    .replace(/\bd\b/g, String(D))
    .replace(/HH/g,    pad(H))
    .replace(/\bH\b/g, String(H))
    .replace(/mm/g,    pad(m))
    .replace(/ss/g,    pad(s));
}

/** Create one value formatter per column using the column's PBI format string. */
function buildFormatters(cols: any[]): ((v: any) => string)[] {
  return cols.map(c => {
    const fmt = (c?.format as string | undefined)?.trim();
    const isDate    = !!c?.type?.dateTime;
    const isNumeric = !!c?.type?.numeric || !!c?.type?.integer;

    // Date column: prefer column format, fall back to yyyy-MM-dd
    if(isDate){
      const f = fmt || "yyyy-MM-dd";
      return (v: any) => {
        if(v == null) return "";
        const d = v instanceof Date ? v : new Date(v);
        if(isNaN(d.getTime())) return String(v);
        return formatDate(d, f);
      };
    }

    // Numeric/other with format: try the util library
    if(fmt && isNumeric){
      try {
        const f = vf.create({ format: fmt });
        return (v: any) => v == null ? "" : f.format(v);
      } catch { /* fall through */ }
    }

    return (v: any) => v == null ? "" : String(v);
  });
}

function percentile(arr: number[], p: number): number {
  if(!arr.length) return 0;
  const s = [...arr].sort((a,b)=>a-b);
  const idx = (s.length-1)*p;
  const lo = Math.floor(idx), hi = Math.ceil(idx);
  return lo===hi ? s[lo] : s[lo] + (s[hi]-s[lo])*(idx-lo);
}

function toStr(v: any): string {
  if(v == null) return "";
  if(v instanceof Date) return v.toISOString().slice(0,10);
  return String(v);
}

/** Normalize text values that PBI may roll up when a Grouping text role is bound from a RELATED
 *  table (not the primary Row dimension). Canonical source: /GENERIC:PBI-RolledUpText-Audit skill.
 *
 *  SAFE: only collapses when all delimited parts are IDENTICAL (the PBI rollup signature).
 *  Legitimate text with commas is preserved:
 *    "Active,Active,Active" \u2192 "Active"     (rollup \u2014 collapsed)
 *    "Acme, Inc."           \u2192 "Acme, Inc." (real comma \u2014 preserved)
 *    "A;B"                  \u2192 "A;B"        (mixed values \u2014 preserved)
 *    "Active"               \u2192 "Active"     (clean \u2014 unchanged) */
function normSeverity(raw: any): string {
  const s = toStr(raw).trim();
  if(!s) return "";
  const parts = s.split(/[,;|]\s*/).map(p => p.trim()).filter(p => p.length > 0);
  if(parts.length === 0) return "";
  if(parts.length === 1) return parts[0];          // "Red Alert," \u2192 "Red Alert"
  const allSame = parts.every(p => p === parts[0]);
  return allSame ? parts[0] : s;                    // "Acme, Inc." stays as-is
}
function toNum(v: any): number | undefined {
  if(v == null) return undefined;
  const n = Number(v);
  return isFinite(n) ? n : undefined;
}
function toBool(v: any): boolean {
  if(v == null) return false;
  if(typeof v === "boolean") return v;
  const n = Number(v);
  if(isFinite(n)) return n !== 0;
  const s = String(v).toLowerCase().trim();
  return s === "true" || s === "yes" || s === "y";
}
function normalizeAnim(v: any): AnimName | undefined {
  const s = toStr(v).toLowerCase().trim();
  if(!s) return undefined;
  return (ANIM_NAMES as string[]).includes(s) ? (s as AnimName) : undefined;
}

export function computeMapped(dv: DataView): MappedFields {
  const cols = dv?.table?.columns ?? [];
  const mf: MappedFields = {
    rowCategory:false, colCategory:false, values:false, cellText:false, severity:false, alertReason:false,
    isNew:false, outlierFlag:false, priorValue:false, colorOverride:false,
    animStyle:false, animSpeed:false, searchFields:false, tooltips:false
  };
  cols.forEach(c=>{
    const r = c.roles || {};
    for(const k of Object.keys(mf)) if(r[k]) (mf as any)[k] = true;
  });
  return mf;
}

export function parseData(dv: DataView, host: IVisualHost): ParsedData {
  const tbl = dv.table!;
  const cols = tbl.columns as any[];
  const rowsRaw = tbl.rows as any[];
  const hl = (tbl as any).highlights as any[] | undefined;

  const iRow  = colIdx(cols, "rowCategory");
  const iCol  = colIdx(cols, "colCategory");
  const iVal  = colIdx(cols, "values");
  const iTxt  = colIdx(cols, "cellText");
  const iSev  = colIdx(cols, "severity");
  const iRes  = colIdx(cols, "alertReason");
  const iNew  = colIdx(cols, "isNew");
  const iOut  = colIdx(cols, "outlierFlag");
  const iPri  = colIdx(cols, "priorValue");
  const iOvr  = colIdx(cols, "colorOverride");
  const iAnm  = colIdx(cols, "animStyle");
  const iAsp  = colIdx(cols, "animSpeed");
  const iSrch = colIndices(cols, "searchFields");
  const iTips = colIndices(cols, "tooltips");

  const fmts = buildFormatters(cols);
  const rowFieldName = iRow>=0 ? cols[iRow].displayName : "";
  const colFieldName = iCol>=0 ? cols[iCol].displayName : "";
  const valuesFieldName = iVal>=0 ? cols[iVal].displayName : "Value";

  // Stable key for dedup (raw); display label uses PBI format string
  const keyOf = (v: any): string => {
    if(v == null) return "";
    if(v instanceof Date) return String(v.getTime());
    return String(v);
  };

  const rowLabels: Record<string,string> = {};
  const colLabels: Record<string,string> = {};
  const rowsOrder: string[] = [];
  const colsOrder: string[] = [];
  const aggregate = new Map<string, Cell>();
  const severitySet = new Set<string>();

  let hasHighlights = false;
  if(hl){
    for(let i=0;i<hl.length;i++){ if(hl[i]!=null){ hasHighlights = true; break; } }
  }

  rowsRaw.forEach((r, ri)=>{
    if(iRow < 0 || iCol < 0) return;
    const rowKey = keyOf(r[iRow]);
    const colKey = keyOf(r[iCol]);
    if(!rowKey || !colKey) return;
    const rowDisplay = fmts[iRow](r[iRow]);
    const colDisplay = fmts[iCol](r[iCol]);

    if(!(rowKey in rowLabels)){ rowLabels[rowKey] = rowDisplay; rowsOrder.push(rowKey); }
    if(!(colKey in colLabels)){ colLabels[colKey] = colDisplay; colsOrder.push(colKey); }

    // Expose vars for the rest of the block that still uses rowVal/colVal
    const rowVal = rowKey;
    const colVal = colKey;
    const key = rowVal + "\u0001" + colVal;
    let cell = aggregate.get(key);
    const value = iVal>=0 ? (toNum(r[iVal]) ?? 0) : 0;

    if(!cell){
      const sb = host.createSelectionIdBuilder().withTable(tbl, ri).createSelectionId();
      const searchParts: string[] = [rowDisplay, colDisplay];
      iSrch.forEach(si=>{ const v = fmts[si](r[si]); if(v) searchParts.push(v); });
      const tipItems = iTips.map(ti=>({
        displayName: cols[ti].displayName as string,
        value: fmts[ti](r[ti])
      }));

      cell = {
        rowKey: rowVal, colKey: colVal,
        rowLabel: rowDisplay, colLabel: colDisplay,
        value,
        cellText:      iTxt>=0 ? (fmts[iTxt](r[iTxt]) || undefined) : undefined,
        severity:      iSev>=0 ? (normSeverity(r[iSev]) || undefined) : undefined,
        alertReason:   iRes>=0 ? (toStr(r[iRes]) || undefined) : undefined,
        isNew:         iNew>=0 ? toBool(r[iNew]) : false,
        outlierFlag:   iOut>=0 ? (toStr(r[iOut]) || undefined) : undefined,
        priorValue:    iPri>=0 ? toNum(r[iPri]) : undefined,
        colorOverride: iOvr>=0 ? (toStr(r[iOvr]) || undefined) : undefined,
        animStyle:     iAnm>=0 ? normalizeAnim(r[iAnm]) : undefined,
        animSpeed:     iAsp>=0 ? toNum(r[iAsp]) : undefined,
        tooltipItems:  tipItems.length ? tipItems : undefined,
        selectionId: sb,
        searchable: searchParts.join(" ").toLowerCase(),
        highlighted: hl ? hl[ri] != null : false
      };
      aggregate.set(key, cell);
    } else {
      cell.value += value;
      if(iPri>=0 && cell.priorValue!=null){ cell.priorValue += toNum(r[iPri]) ?? 0; }
    }
    if(cell.severity) severitySet.add(cell.severity);
  });

  // Debug: surface distinct severity values so the user can see what PBI actually sent.
  // One-shot diagnostic for cross-table bindings (canonical skill: /GENERIC:PBI-RolledUpText-Audit).
  // Fires once per session, and only when the raw column shows delimiter patterns or the parser
  // normalized at least one value. Silent on clean single-table data.
  if(iSev >= 0 && !(globalThis as any)._hmRolledUpCheck){
    const rawSample = rowsRaw.slice(0, 5).map(r => r[iSev]);
    const looksRolled = rawSample.some(v => typeof v === "string" && /[,;|]/.test(v));
    if(looksRolled){
      (globalThis as any)._hmRolledUpCheck = true;
      console.log("[HeatmapVisual] severity rolled-up text detected. distinct:", [...severitySet],
                  "| raw sample:", rawSample);
    }
  }

  const cells = [...aggregate.values()];
  const vals = cells.map(c=>c.value);
  const min = vals.length ? Math.min(...vals) : 0;
  const max = vals.length ? Math.max(...vals) : 0;
  const mean = vals.length ? vals.reduce((a,b)=>a+b,0)/vals.length : 0;

  const cellByKey = new Map(cells.map(c=>[c.rowKey+"\u0001"+c.colKey, c]));
  const severityValues = [...severitySet].sort();

  return {
    rows: rowsOrder, cols: colsOrder, rowLabels, colLabels,
    cells, cellByKey, severityValues,
    valuesFieldName, rowFieldName, colFieldName,
    min, max, mean,
    p10: percentile(vals, 0.1), p90: percentile(vals, 0.9),
    hasHighlights
  };
}
