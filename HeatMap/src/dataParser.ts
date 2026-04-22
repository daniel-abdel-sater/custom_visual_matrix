import powerbi from "powerbi-visuals-api";
import DataView = powerbi.DataView;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import { valueFormatter as vf } from "powerbi-visuals-utils-formattingutils";
import { Cell, ParsedData, MappedFields, AnimName, ANIM_NAMES, ANIM_LABELS, ValueType } from "./types";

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

type AxisType = "date" | "number" | "text";

const _MONTH_MAP: Record<string, number> = (() => {
  const m: Record<string, number> = {};
  MONTHS_LONG.forEach((n, i) => { m[n.toLowerCase()] = i; });
  MONTHS_SHORT.forEach((n, i) => { m[n.toLowerCase()] = i; });
  return m;
})();

/** Parse a string that looks like a date into a UTC timestamp, or return undefined.
 *  Handles: ISO dates, "Nov 2025", "November-2025", "2025 November", native Date.parse. */
function parseDateLikeString(raw: string): number | undefined {
  const s = raw.trim();
  if(!s) return undefined;
  let m = s.match(/^(\d{4})[-\/](\d{1,2})(?:[-\/](\d{1,2}))?$/);
  if(m) return Date.UTC(+m[1], +m[2]-1, +(m[3]||"1"));
  m = s.match(/^([A-Za-z]+)[\s\-\/](\d{4})$/);
  if(m){ const mi = _MONTH_MAP[m[1].toLowerCase()]; if(mi !== undefined) return Date.UTC(+m[2], mi, 1); }
  m = s.match(/^(\d{4})[\s\-\/]([A-Za-z]+)$/);
  if(m){ const mi = _MONTH_MAP[m[2].toLowerCase()]; if(mi !== undefined) return Date.UTC(+m[1], mi, 1); }
  const t = Date.parse(s);
  return isNaN(t) ? undefined : t;
}

/** Infer the semantic type of an axis from the column metadata and value samples.
 *  Metadata flags (type.dateTime / .numeric / .integer) are the strongest signal.
 *  When absent or unreliable, we vote over non-null samples. */
function detectAxisType(colMeta: any, samples: any[]): AxisType {
  const t = colMeta?.type || {};
  if(t.dateTime) return "date";
  if(t.numeric || t.integer) return "number";
  if(t.text) {
    // Even when PBI labels it "text", values might actually be dates/numbers (e.g. measure-returned,
    // related-table fields). Fall through to value-based detection rather than trusting "text" blindly.
  }
  // Format string is a strong signal even when type flags are absent. A field returning
  // "November-2025" from a related table often has type.text but format "MMMM-yyyy".
  const fmt = (colMeta?.format as string | undefined)?.toLowerCase() ?? "";
  if(/\b(yyyy|mmmm|mmm|ddd|dddd)\b/.test(fmt)) return "date";
  let nDate = 0, nNum = 0, nText = 0;
  for(const v of samples){
    if(v == null) continue;
    if(v instanceof Date) { nDate++; continue; }
    if(typeof v === "number" && isFinite(v)) { nNum++; continue; }
    const s = String(v).trim();
    if(!s) continue;
    if(/^-?\d+(\.\d+)?$/.test(s)) { nNum++; continue; }
    if(parseDateLikeString(s) !== undefined) { nDate++; continue; }
    nText++;
  }
  const total = nDate + nNum + nText;
  if(total === 0) return "text";
  // 80% threshold \u2014 if the vast majority of samples are one type, use it.
  if(nDate / total >= 0.8) return "date";
  if(nNum  / total >= 0.8) return "number";
  return "text";
}

/** Sort unique axis keys using the detected axis type's natural ordering.
 *  Date  \u2192 chronological (timestamp). Number \u2192 numeric. Text \u2192 locale string compare.
 *  Unparseable values within a typed axis fall to the end (preserving first-seen order among themselves). */
function sortByAxisType(order: string[], rawByKey: Map<string, any>, type: AxisType): string[] {
  const firstSeen = new Map<string, number>();
  order.forEach((k, i) => firstSeen.set(k, i));

  const keyOf = (k: string): number | string | undefined => {
    const raw = rawByKey.get(k);
    if(raw == null) return undefined;
    if(type === "date"){
      if(raw instanceof Date) return raw.getTime();
      if(typeof raw === "number" && isFinite(raw)) return raw;
      const s = String(raw).trim();
      const t = parseDateLikeString(s);
      return t;
    }
    if(type === "number"){
      if(typeof raw === "number") return isFinite(raw) ? raw : undefined;
      const n = Number(String(raw).trim());
      return isFinite(n) ? n : undefined;
    }
    // text
    if(raw instanceof Date) return raw.toISOString();
    return String(raw);
  };

  return [...order].sort((a, b) => {
    const ka = keyOf(a), kb = keyOf(b);
    if(ka === undefined && kb === undefined) return firstSeen.get(a)! - firstSeen.get(b)!;
    if(ka === undefined) return 1;
    if(kb === undefined) return -1;
    if(typeof ka === "number" && typeof kb === "number") return ka - kb;
    return String(ka).localeCompare(String(kb), undefined, { numeric: true, sensitivity: "base" });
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
/** Accept either the internal code ("alertCrit") OR the dropdown display label
 *  ("Pulse + beacon") in DAX output for animStyle. Case-insensitive; collapses
 *  whitespace and punctuation spacing so " pulse+beacon ", "PULSE + BEACON",
 *  "Pulse+Beacon" all resolve to "alertCrit". Returns undefined when nothing
 *  matches (renderer falls back to format-pane default or "none"). */
const ANIM_LABEL_TO_CODE: Record<string, AnimName> = (() => {
  const normKey = (s: string) => s.toLowerCase().replace(/\s+/g, "").replace(/[^a-z0-9+]/g, "");
  const out: Record<string, AnimName> = {};
  // Internal codes first
  for(const code of ANIM_NAMES) out[normKey(code)] = code;
  // Display labels override/augment (both forms accepted; codes still win on collision)
  for(const [code, label] of Object.entries(ANIM_LABELS) as [AnimName, string][]){
    const k = normKey(label);
    if(!(k in out)) out[k] = code;
  }
  return out;
})();

function normalizeAnim(v: any): AnimName | undefined {
  const raw = toStr(v).trim();
  if(!raw) return undefined;
  const key = raw.toLowerCase().replace(/\s+/g, "").replace(/[^a-z0-9+]/g, "");
  return ANIM_LABEL_TO_CODE[key];
}

export function computeMapped(dv: DataView): MappedFields {
  const cols = dv?.table?.columns ?? [];
  const mf: MappedFields = {
    rowCategory:false, colCategory:false, values:false, severity:false, alertReason:false,
    isNew:false, outlierFlag:false,
    animStyle:false, animSpeed:false, tooltips:false, filterTargets:false
  };
  cols.forEach(c=>{
    const r = c.roles || {};
    for(const k of Object.keys(mf)) if(r[k]) (mf as any)[k] = true;
  });
  return mf;
}

export function parseData(dv: DataView, host: IVisualHost): ParsedData {
  // Perf instrumentation \u2014 disable by setting globalThis._hmPerf = false.
  const PERF = (globalThis as any)._hmPerf !== false;
  const tP0 = PERF ? performance.now() : 0;

  const tbl = dv.table!;
  const cols = tbl.columns as any[];
  const rowsRaw = tbl.rows as any[];
  const hl = (tbl as any).highlights as any[] | undefined;

  const iRow  = colIdx(cols, "rowCategory");
  const iCol  = colIdx(cols, "colCategory");
  const iVals = colIndices(cols, "values");   // all Values-role columns in bind order (any data type)
  const iSev  = colIdx(cols, "severity");

  const iRes  = colIdx(cols, "alertReason");
  const iNew  = colIdx(cols, "isNew");
  const iOut  = colIdx(cols, "outlierFlag");
  const iAnm  = colIdx(cols, "animStyle");
  const iAsp  = colIdx(cols, "animSpeed");
  const iTips = colIndices(cols, "tooltips");
  const iFilters = colIndices(cols, "filterTargets");   // all filterTargets columns in bind order

  // Build per-slot filter target metadata, aligned positionally with Values. entry is
  // null at slot k if user hasn't bound a filterTarget at that position. Extracted from
  // col.source.queryName (typically "Table.Column" for dimension columns). We don't
  // use these columns for any cell value / stat / FX computation \u2014 identity only.
  type FilterMeta = { queryName: string; table: string; column: string };
  // A valid filterTarget binding is a RAW COLUMN reference: queryName === "Table.Column".
  // Measures and implicit aggregations (e.g. Sum(Table.Column), Count(...), CountRows(...))
  // contain parentheses or function-call shapes and cannot be used as filter targets \u2014
  // PBI's applyJsonFilter needs a real dimension column, and measures are recomputed per
  // visual context so filtering another visual by a measure output is nonsensical. We
  // detect and reject these bindings (slot becomes null \u2192 treated as unbound \u2192 click
  // dispatch falls back to native selectionManager cross-filter by row+col).
  const rejected: { slot: number; qn: string }[] = [];
  const filterTargetMeta: (FilterMeta | null)[] = iVals.map((_, k) => {
    const fi = iFilters[k];
    if(fi === undefined) return null;
    const qn = (cols[fi]?.queryName as string) || (cols[fi]?.source?.queryName as string) || "";
    // Reject: empty, no dot, OR contains any parens / function-call shape.
    const isFunctionCall = /[()]/.test(qn);
    const dotIdx = qn.indexOf(".");
    if(!qn || dotIdx < 0 || isFunctionCall){
      rejected.push({ slot: k, qn });
      return null;
    }
    // Reject explicit measures too (col.isMeasure or col.source.isMeasure flag).
    const isMeasure = (cols[fi] as any)?.isMeasure === true
                   || (cols[fi] as any)?.source?.isMeasure === true;
    if(isMeasure){
      rejected.push({ slot: k, qn });
      return null;
    }
    return {
      queryName: qn,
      table:  qn.substring(0, dotIdx),
      column: qn.substring(dotIdx + 1)
    };
  });
  // One-shot warning so the author understands why their binding was ignored.
  if(rejected.length > 0 && !(globalThis as any)._hmFilterTargetWarn){
    (globalThis as any)._hmFilterTargetWarn = true;
    console.warn(
      `[HeatMap] filterTargets rejected invalid bindings (measures / aggregations are `
      + `not valid cross-filter targets \u2014 bind the underlying COLUMN instead, e.g. `
      + `dimcwp[cwp_name]):`,
      rejected
    );
  }


  const fmts = buildFormatters(cols);
  const rowFieldName = iRow>=0 ? cols[iRow].displayName : "";
  const colFieldName = iCol>=0 ? cols[iCol].displayName : "";
  const valuesFieldName = iVals.length > 0 ? (cols[iVals[0]].displayName as string) : "Value";

  // Detect the semantic type of each bound Values column from PBI metadata. Fallback
  // to "text" when flags are absent. This drives the adaptive format-pane scale options
  // and the renderer's scale-vs-FX branching.
  const detectValueType = (colMeta: any): ValueType => {
    const t = colMeta?.type || {};
    if(t.dateTime) return "date";
    if(t.numeric || t.integer) return "number";
    return "text";
  };
  const valueTypes: ValueType[] = iVals.map(ix => detectValueType(cols[ix]));
  // Primary numeric index: first measure whose type is numeric or date (date = sortable
  // numeric timestamp for coloring). -1 when no such measure exists.
  const primaryNumericIdx: number = valueTypes.findIndex(t => t === "number" || t === "date");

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
  // One representative raw value per unique key \u2014 used later to detect axis type and sort.
  const rowRawByKey = new Map<string, any>();
  const colRawByKey = new Map<string, any>();
  const aggregate = new Map<string, Cell>();
  const severitySet = new Set<string>();

  let hasHighlights = false;
  if(hl){
    for(let i=0;i<hl.length;i++){ if(hl[i]!=null){ hasHighlights = true; break; } }
  }

  const tP1 = PERF ? performance.now() : 0;
  let selectionIdsBuilt = 0;

  // Grain-expansion warning: binding filterTargets adds Grouping fields, inflating
  // dv.table.rows.length. One-shot log when we cross a threshold so authors are aware.
  if(iFilters.length > 0 && rowsRaw.length > 10000 && !(globalThis as any)._hmGrainWarn){
    (globalThis as any)._hmGrainWarn = true;
    console.warn(`[HeatMap] filterTargets grain expansion: ${rowsRaw.length} dataview rows. `
      + `If performance suffers, consider binding fewer filterTarget columns or raising `
      + `dataReductionAlgorithm.top.count in capabilities.json (currently 60000).`);
  }

  // When rowCategory or colCategory isn't bound, synthesize a single-value axis
  // keyed "_all" / labelled "Total" so the parser still produces cells. The user
  // can bind just one dimension (or only values) and see data.
  const SYNTH_KEY = "_all";
  const SYNTH_LABEL = "Total";
  rowsRaw.forEach((r, ri)=>{
    const rowKey = iRow >= 0 ? keyOf(r[iRow]) : SYNTH_KEY;
    const colKey = iCol >= 0 ? keyOf(r[iCol]) : SYNTH_KEY;
    if(!rowKey || !colKey) return;
    const rowDisplay = iRow >= 0 ? fmts[iRow](r[iRow]) : SYNTH_LABEL;
    const colDisplay = iCol >= 0 ? fmts[iCol](r[iCol]) : SYNTH_LABEL;

    if(!(rowKey in rowLabels)){
      rowLabels[rowKey] = rowDisplay; rowsOrder.push(rowKey);
      rowRawByKey.set(rowKey, r[iRow]);
    }
    if(!(colKey in colLabels)){
      colLabels[colKey] = colDisplay; colsOrder.push(colKey);
      colRawByKey.set(colKey, r[iCol]);
    }

    // Expose vars for the rest of the block that still uses rowVal/colVal
    const rowVal = rowKey;
    const colVal = colKey;
    const key = rowVal + "\u0001" + colVal;
    let cell = aggregate.get(key);

    // Read ALL Values-role measures for this row as raw typed values.
    const rawValsThisRow: any[] = iVals.map(ix => r[ix]);
    const formattedThisRow: string[] = iVals.map((ix, k) => fmts[ix](r[ix]));
    const hasValsThisRow: boolean[] = rawValsThisRow.map((v, k) => {
      if(v == null) return false;
      const t = valueTypes[k];
      if(t === "number"){ const n = Number(v); return isFinite(n); }
      return String(v).length > 0;  // text / date: any non-empty string / defined Date
    });

    // Primary numeric value drives legacy code paths (compare delta, outlier, etc.).
    let primValue = 0;
    let primHas = false;
    if(primaryNumericIdx >= 0){
      const raw = rawValsThisRow[primaryNumericIdx];
      if(raw != null){
        const n = raw instanceof Date ? raw.getTime() : Number(raw);
        if(isFinite(n)){ primValue = n; primHas = true; }
      }
    }

    if(!cell){
      const sb = host.createSelectionIdBuilder().withTable(tbl, ri).createSelectionId();
      if(PERF) selectionIdsBuilt++;
      // Search corpus: row label, column label, all Values (formatted), severity,
      // alert reason, tooltip values.
      const searchParts: string[] = [rowDisplay, colDisplay];
      formattedThisRow.forEach(s => { if(s) searchParts.push(s); });
      if(iSev >= 0){ const v = toStr(r[iSev]); if(v) searchParts.push(v); }
      if(iRes >= 0){ const v = toStr(r[iRes]); if(v) searchParts.push(v); }
      iTips.forEach(ti => { const v = fmts[ti](r[ti]); if(v) searchParts.push(v); });
      const tipItems = iTips.map(ti=>({
        displayName: cols[ti].displayName as string,
        value: fmts[ti](r[ti])
      }));

      // Build per-slot filterRowTargets: resolved value + metadata at this row,
      // aligned with Values[k]. null for slots where filterTargets isn't bound.
      const filterRowTargets = iVals.length > 0
        ? iVals.map((_, k) => {
            const meta = filterTargetMeta[k];
            const fi = iFilters[k];
            if(!meta || fi === undefined) return null;
            return { ...meta, value: r[fi] };
          })
        : undefined;

      cell = {
        rowKey: rowVal, colKey: colVal,
        rowLabel: rowDisplay, colLabel: colDisplay,
        value: primValue,
        hasValue: primHas,
        rowIdx: ri,
        values:      rawValsThisRow.slice() as (number | string | Date | null)[],
        hasValues:   hasValsThisRow.slice(),
        formatted:   formattedThisRow.slice(),
        severity:      iSev>=0 ? (normSeverity(r[iSev]) || undefined) : undefined,
        alertReason:   iRes>=0 ? (toStr(r[iRes]) || undefined) : undefined,
        isNew:         iNew>=0 ? toBool(r[iNew]) : false,
        outlierFlag:   iOut>=0 ? (toStr(r[iOut]) || undefined) : undefined,
        animStyle:     iAnm>=0 ? normalizeAnim(r[iAnm]) : undefined,
        animSpeed:     iAsp>=0 ? toNum(r[iAsp]) : undefined,
        tooltipItems:  tipItems.length ? tipItems : undefined,
        selectionId: sb,
        selectionIds: [sb],
        filterRowTargets,
        searchable: searchParts.join(" ").toLowerCase(),
        highlighted: hl ? hl[ri] != null : false
      };
      aggregate.set(key, cell);
    } else {
      // Aggregate: numeric measures SUM; text/date keep first non-empty.
      if(primHas) { cell.value += primValue; cell.hasValue = true; }
      // Collect additional contributing row selectionIds for UNION cross-filter
      // when filterTargets grain expansion produces multiple rows per logical cell.
      const sbAdd = host.createSelectionIdBuilder().withTable(tbl, ri).createSelectionId();
      if(PERF) selectionIdsBuilt++;
      if(cell.selectionIds) cell.selectionIds.push(sbAdd);
      if(cell.values && cell.hasValues && cell.formatted){
        for(let k = 0; k < valueTypes.length; k++){
          const t = valueTypes[k];
          if(t === "number"){
            const raw = rawValsThisRow[k];
            const n = raw == null ? NaN : Number(raw);
            if(isFinite(n)){
              const prev = typeof cell.values[k] === "number" ? cell.values[k] as number : 0;
              cell.values[k] = prev + n;
              cell.hasValues[k] = true;
              // Reformat after summing so the display string reflects the aggregated value.
              cell.formatted[k] = fmts[iVals[k]](cell.values[k]);
            }
          } else if(!cell.hasValues[k] && hasValsThisRow[k]){
            cell.values[k]    = rawValsThisRow[k];
            cell.formatted[k] = formattedThisRow[k];
            cell.hasValues[k] = true;
          }
        }
      }
    }
    if(cell.severity) severitySet.add(cell.severity);
  });
  const tP2 = PERF ? performance.now() : 0;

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

  // Type-detect each axis from its column metadata and raw values, then sort accordingly.
  // Axis type detection skips when the axis is synthetic (no bound col to introspect).
  const rowAxisType = iRow >= 0 ? detectAxisType(cols[iRow], [...rowRawByKey.values()]) : "text";
  const colAxisType = iCol >= 0 ? detectAxisType(cols[iCol], [...colRawByKey.values()]) : "text";
  const rowsOrdered = sortByAxisType(rowsOrder, rowRawByKey, rowAxisType);
  const colsOrdered = sortByAxisType(colsOrder, colRawByKey, colAxisType);

  // Omit rows/columns that have no meaningful data across any cell.
  // "Meaningful" = any bound Values measure has data (numeric OR text), OR any
  // non-value signal is present (severity / alertReason / outlierFlag / animStyle).
  //
  // Special case: if the user has bound ONLY axis fields (row and/or col) with no
  // values / severity / alerts / outliers / animations at all, we keep every axis
  // value unconditionally. Otherwise the filter drops everything (no cell has data
  // because nothing was bound to produce data) and the user sees an empty grid
  // despite having bound a 1-to-30 row field. PBI native visuals render the axis
  // values in this scenario \u2014 we match that behaviour.
  const hasAnySignal = iVals.length > 0
    || iSev >= 0 || iRes >= 0 || iNew >= 0 || iOut >= 0 || iAnm >= 0 || iAsp >= 0;
  const isMeaningful = (c: Cell): boolean => {
    if(c.hasValues && c.hasValues.some(Boolean)) return true;
    return !!c.severity || !!c.alertReason || !!c.outlierFlag || !!c.animStyle;
  };
  const rowHas = new Set<string>();
  const colHas = new Set<string>();
  if(hasAnySignal){
    for(const c of aggregate.values()){
      if(isMeaningful(c)){ rowHas.add(c.rowKey); colHas.add(c.colKey); }
    }
  } else {
    // No signals at all \u2014 keep every axis value the user bound.
    rowsOrder.forEach(k => rowHas.add(k));
    colsOrder.forEach(k => colHas.add(k));
  }
  // Synthetic axis fallback: when iRow < 0 or iCol < 0 we substituted "_all" keys
  // above. Always keep the synthetic key so the grid has a valid axis.
  if(iRow < 0){ rowsOrder.forEach(k => rowHas.add(k)); }
  if(iCol < 0){ colsOrder.forEach(k => colHas.add(k)); }
  const keptRows = rowsOrdered.filter(k => rowHas.has(k));
  const keptCols = colsOrdered.filter(k => colHas.has(k));
  // Rebuild label maps scoped to kept keys (drops orphan entries)
  const keptRowLabels: Record<string,string> = {};
  const keptColLabels: Record<string,string> = {};
  keptRows.forEach(k => keptRowLabels[k] = rowLabels[k]);
  keptCols.forEach(k => keptColLabels[k] = colLabels[k]);
  // Drop cells whose row or column was omitted
  for(const key of [...aggregate.keys()]){
    const c = aggregate.get(key)!;
    if(!rowHas.has(c.rowKey) || !colHas.has(c.colKey)) aggregate.delete(key);
  }

  const cells = [...aggregate.values()];
  const vals = cells.filter(c=>c.hasValue).map(c=>c.value);
  const min = vals.length ? Math.min(...vals) : 0;
  const max = vals.length ? Math.max(...vals) : 0;
  const mean = vals.length ? vals.reduce((a,b)=>a+b,0)/vals.length : 0;

  // Per-measure stats aligned with Cell.values[] indexes. Only numeric/date measures get
  // real stats; text measures get 0-placeholders (never consulted for coloring anyway).
  const measureCount = iVals.length;
  const valueFieldNames: string[] = iVals.map(ix => cols[ix].displayName as string);
  const mins: number[] = [];
  const maxes: number[] = [];
  const means: number[] = [];
  const perP10s: number[] = [];
  const perP90s: number[] = [];
  for(let k = 0; k < measureCount; k++){
    const t = valueTypes[k];
    if(t === "number" || t === "date"){
      const arr: number[] = [];
      for(const c of cells){
        if(c.hasValues && c.hasValues[k] && c.values && c.values[k] != null){
          const v = c.values[k];
          const n = v instanceof Date ? v.getTime() : Number(v);
          if(isFinite(n)) arr.push(n);
        }
      }
      if(arr.length){
        mins.push(Math.min(...arr));
        maxes.push(Math.max(...arr));
        means.push(arr.reduce((a,b)=>a+b,0) / arr.length);
        perP10s.push(percentile(arr, 0.1));
        perP90s.push(percentile(arr, 0.9));
      } else {
        mins.push(0); maxes.push(0); means.push(0); perP10s.push(0); perP90s.push(0);
      }
    } else {
      // text: placeholder stats
      mins.push(0); maxes.push(0); means.push(0); perP10s.push(0); perP90s.push(0);
    }
  }

  const cellByKey = new Map(cells.map(c=>[c.rowKey+"\u0001"+c.colKey, c]));
  const severityValues = [...severitySet].sort();

  // Build FX synthetic-column index map.
  //
  // When a user sets an FX rule on a ColorPicker whose capability declares
  //   `rule: { inputRole: "values", output: { property: "<slot>", selector: ["values"] } }`,
  // PBI projects the rule's per-row output as a synthetic column in dv.table.columns.
  // The synthetic column has `roles: {}` and stores the owning slot property on its
  // `relatedObjects` field:
  //   col.relatedObjects = { colorsByMeasure: { m1_bgFx: [null] } }
  // The KEY inside relatedObjects.<cardName> is the slot property (e.g. "m1_bgFx",
  // "m0_textFx"). This is the ONLY reliable way to match a synthetic column back to
  // its slot \u2014 the column's displayName reflects the DAX measure the rule
  // references, which may not be the same as the slot's base measure (e.g. user's
  // rule on M2's slot might reference a different measure for coloring, so the
  // column name is useless for matching). Verified 2026-04-22 via diagnostic logs.
  //
  // We size the slot array to cover the maximum slot seen OR the bound-measure count,
  // whichever is larger, so downstream lookups by slotIdx never go out of bounds.
  const fxColIndex: { bgIdx: number; textIdx: number }[] = [];
  const ensureSlot = (k: number) => {
    while(fxColIndex.length <= k) fxColIndex.push({ bgIdx: -1, textIdx: -1 });
  };
  for(let k = 0; k < measureCount; k++) ensureSlot(k);
  for(let j = 0; j < cols.length; j++){
    const related: any = (cols[j] as any)?.relatedObjects?.colorsByMeasure;
    if(!related) continue;
    for(const prop of Object.keys(related)){
      const m = /^m(\d+)_(bg|text)Fx$/.exec(prop);
      if(!m) continue;
      const slotIdx = Number(m[1]);
      const kind    = m[2] as "bg" | "text";
      ensureSlot(slotIdx);
      if(kind === "bg") fxColIndex[slotIdx].bgIdx   = j;
      else              fxColIndex[slotIdx].textIdx = j;
    }
  }

  if(PERF){
    const tP3 = performance.now();
    const ms = (a: number, b: number) => (b - a).toFixed(1);
    console.log(
      `[HeatMap/perf] parseData: rows=${rowsRaw.length} cells=${cells.length} `
      + `measures=${iVals.length} filterTargets=${iFilters.length} `
      + `selectionIds=${selectionIdsBuilt} | `
      + `setup=${ms(tP0, tP1)}ms rowLoop=${ms(tP1, tP2)}ms stats+fx=${ms(tP2, tP3)}ms `
      + `total=${ms(tP0, tP3)}ms`
    );
  }

  return {
    rows: keptRows, cols: keptCols, rowLabels: keptRowLabels, colLabels: keptColLabels,
    cells, cellByKey, severityValues,
    valuesFieldName, valueFieldNames, valueTypes, primaryNumericIdx,
    rowFieldName, colFieldName,
    min, max, mean,
    mins, maxes, means,
    perP10s, perP90s,
    valueColIndex: iVals,
    fxColIndex,
    p10: percentile(vals, 0.1), p90: percentile(vals, 0.9),
    hasHighlights
  };
}

/** Read an FX-resolved color for a specific (row, measure) pair, using the synthetic
 *  output column that PBI creates when a ColorPicker has `rule` metadata and the user
 *  sets a conditional-formatting rule.
 *
 *  Architecture (verified 2026-04-22 in HeatMap diagnostics):
 *  - For a TABLE dataViewMapping with ColorPicker properties declaring
 *      `rule: { inputRole: "values", output: { property: "<slot>", selector: ["values"] } }`,
 *    PBI projects the rule's per-row output as a synthetic column in `dv.table.columns`.
 *  - The synthetic column's displayName is `"<base measure name> Background Color"` or
 *    `" Text Color"`, its `roles` is `{}` (empty), and its VALUES at
 *    `dv.table.rows[rowIdx][synthIdx]` hold the evaluated hex color strings (or nulls
 *    when the rule returns "default").
 *  - Column object paths (`col.objects`, `row.objects`) are NOT used in this dataview
 *    shape \u2014 they stay null. Don't read them.
 *
 *  Caller must provide the resolved synthetic column index (from `parsedData.fxColIndex`).
 *  -1 means no rule set for that slot \u2192 returns null, renderer falls back to the slot's
 *  constant ColorPicker value. */
export function readRowFxColor(
  dv: DataView,
  rowIdx: number,
  fxColIdx: number
): string | null {
  if(fxColIdx < 0) return null;
  const row: any = dv?.table?.rows?.[rowIdx];
  if(!row) return null;
  const v = row[fxColIdx];
  if(typeof v === "string" && v.length > 0) return v;
  return null;
}
