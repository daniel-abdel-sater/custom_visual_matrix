"use strict";

import powerbi from "powerbi-visuals-api";
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import ISelectionId = powerbi.visuals.ISelectionId;
import DataView = powerbi.DataView;
import { AxisType, detectAxisType, buildFormatter, detectPercentFormat } from "./fieldTypes";

export interface IndicatorSlot {
    value: number;
    label: string;
    displayName: string;
    /** Set when the measure returned text: shown as-is (sign / arrow stripped) instead of the formatted number. */
    text?: string;
    /** Text that holds no leading number — no direction, neutral chip. */
    neutral?: boolean;
}

/**
 * Indicator Value accepts numbers or text measures ("+12.3%", "▲ 4%", "-0.8").
 * Text: a leading ▲/▼/↑/↓/+/- gives the sign, a % right after the number divides by 100.
 * Text without a leading number keeps value 0 and is flagged neutral.
 */
export function parseIndicatorValue(raw: unknown): Pick<IndicatorSlot, "value" | "text" | "neutral"> {
    if (raw == null || raw === "") return { value: 0 };
    if (typeof raw !== "string") {
        const n = Number(raw);
        return { value: isFinite(n) ? n : 0 };
    }
    const str = raw.trim();
    const m = /^([▲▼↑↓+\-−]\s*)*(\d[\d,]*(?:\.\d+)?|\.\d+)\s*(%)?/.exec(str);
    if (!m) return { value: 0, text: str, neutral: true };
    const neg = /^[^\d.]*[▼↓\-−]/.test(str);
    const n = Number(m[2].replace(/,/g, "")) / (m[3] ? 100 : 1);
    return { value: neg ? -n : n, text: str.replace(/^[▲▼↑↓+\-−\s]+/, "") };
}

export interface TableRow {
    category: string;
    values: { label: string; value: number | string | Date; color: string; trackFx: string; indFx: string; textFx: string; bgFx: string; barMaxFx: number | null }[];
    glowColor: string;
    rowEvenBgFx: string;
    rowOddBgFx:  string;
    gridlineHFx: string;
    gridlineVFx: string;
    catColor: string;
    catBgColor: string;
    valColor: string;
    valBgColor: string;
    selectionId: ISelectionId;
    /** Stashed matrix row node — used by readMatrixRowColor/readMatrixRowNumber in Phase 4 */
    matrixNode?: any;
}

export interface TrendPoint { x: string | Date; y: number; selectionId: ISelectionId | null; }
export interface TrendSeries { name: string; points: TrendPoint[]; }

export interface SoloCardData {
    mainTitle: string;
    kpiValueDisplayName: string;
    kpiValue: number | null;
    /** Pre-formatted display string for the KPI — set at parse time from PBI format string.
     *  Covers numeric, currency, %, date (epoch→date), and text-typed measures.
     *  Renderer should prefer this over re-formatting kpiValue inline. */
    kpiFormatted: string;
    /** True when the KPI field carries a PBI percent format — drives the auto ring mode. */
    kpiIsPercent: boolean;
    /** KPI value expressed on a 0-100 percentage scale, or null when not percent-formatted. */
    kpiPercent: number | null;
    label1: string;
    label1Raw: number | null;
    label2: string;
    label2Raw: number | null;
    mainTitleRaw: number | null;
    description: string;
    alertText: string;
    alertLines: string[];
    alertCount: number;
    warningText: string;
    warningLines: string[];
    warningCount: number;
    targetLabel: string;
    targetValue: number | null;
    targetGoal: number | null;
    targetMarker: number | null;
    indicators: IndicatorSlot[];
    identifier: string;
    headerTitle: string;
    badge: string;
    status: string;
    lineChartTitle: string;
    trendSeries: TrendSeries[];
    barSeries: TrendSeries[];
    tableRows: TableRow[];
    barColorStops: string | null;
    selectionId: ISelectionId | null;
    hasHighlights: boolean;
}

export interface MappedFields {
    mainTitle: boolean;
    kpiValue: boolean;
    label1: boolean;
    label2: boolean;
    description: boolean;
    alertText: boolean;
    warningText: boolean;
    targetLabel: boolean;
    targetValue: boolean;
    targetGoal: boolean;
    targetMarker: boolean;
    indicatorValue: boolean;
    identifier: boolean;
    headerTitle: boolean;
    badge: boolean;
    status: boolean;
    lineChartTitle: boolean;
    lineChartYAxis: boolean;
    barChartYAxis: boolean;
    lineChartXAxis: boolean;
    tableCategory: boolean;
    tableValues: boolean;
    barColorStops: boolean;
}

// Per-role display formatters — resolved from each column's PBI format string
// at parse time and invoked by render code. Fallbacks preserve existing look
// when no format string is set (formatNumber K/M/B abbreviation).
export interface FieldFormats {
    kpiValue:           (v: any) => string;
    targetValue:        (v: any) => string;
    targetGoal:         (v: any) => string;
    targetMarker:       (v: any) => string;
    indicators:         ((v: any) => string)[];
    lineChartYSeries:   ((v: any) => string)[];
    barChartYSeries:    ((v: any) => string)[];
    lineChartXAxisType:        AxisType;
    lineChartXAxisFmt:         (v: any) => string;
    lineChartXAxisDisplayName: string;
    tableValueCols:     ((v: any) => string)[];
}

export function emptyFormats(): FieldFormats {
    const fallback = (v: any): string => (v == null ? "" : String(v));
    return {
        kpiValue: fallback, targetValue: fallback, targetGoal: fallback, targetMarker: fallback,
        indicators: [], lineChartYSeries: [], barChartYSeries: [],
        lineChartXAxisType: "text", lineChartXAxisFmt: fallback, lineChartXAxisDisplayName: "",
        tableValueCols: [],
    };
}

export function emptyMappedFields(): MappedFields {
    return {
        mainTitle: false, kpiValue: false, label1: false, label2: false,
        description: false, alertText: false, warningText: false,
        targetLabel: false, targetValue: false, targetGoal: false, targetMarker: false,
        indicatorValue: false, identifier: false,
        headerTitle: false, badge: false, status: false,
        lineChartTitle: false, lineChartYAxis: false, barChartYAxis: false, lineChartXAxis: false,
        tableCategory: false, tableValues: false,
        barColorStops: false,
    };
}

export function emptyCardData(): SoloCardData {
    return {
        mainTitle: "", kpiValueDisplayName: "", kpiValue: null, kpiFormatted: "", kpiIsPercent: false, kpiPercent: null, label1: "", label1Raw: null, label2: "", label2Raw: null, mainTitleRaw: null,
        description: "", alertText: "", alertLines: [], alertCount: 0,
        warningText: "", warningLines: [], warningCount: 0,
        targetLabel: "", targetValue: null, targetGoal: null, targetMarker: null,
        indicators: [], identifier: "", headerTitle: "",
        badge: "", status: "", lineChartTitle: "",
        trendSeries: [], barSeries: [], tableRows: [],
        barColorStops: null, selectionId: null, hasHighlights: false,
    };
}

// Dummy preview — text = role display name, numerics = sensible defaults.
// Shown when NO fields are bound so the user sees the full layout immediately
// and understands which field goes where. All `mapped.*` flags are true so
// every section renders.
export function previewCardData(): SoloCardData {
    const monthMs = 30 * 24 * 3600 * 1000;
    const now = Date.now();
    const dates: Date[] = [];
    for (let i = 7; i >= 0; i--) dates.push(new Date(now - i * monthMs));
    const yVals = [120, 145, 170, 160, 195, 220, 260, 340].map(v => v * 1000);
    return {
        mainTitle: "Main Title",
        kpiValueDisplayName: "KPI Value",
        kpiValue: 0.62,
        kpiFormatted: "62%",
        kpiIsPercent: true,
        kpiPercent: 62,
        label1: "Label 1", label1Raw: null,
        label2: "Label 2", label2Raw: null,
        mainTitleRaw: null,
        description: "Description — a short sentence describing this card. Bind a Description measure to replace.",
        alertText: "Alert line 1\nAlert line 2",
        alertLines: ["Alert line 1", "Alert line 2"],
        alertCount: 2,
        warningText: "Warning line 1",
        warningLines: ["Warning line 1"],
        warningCount: 1,
        targetLabel: "Target Label",
        targetValue: 72,
        targetGoal: 100,
        targetMarker: 80,
        indicators: [
            { value: 5,   label: "Indicator 1", displayName: "Indicator 1" },
            { value: 12,  label: "Indicator 2", displayName: "Indicator 2" },
            { value: -3,  label: "Indicator 3", displayName: "Indicator 3" },
            { value: 8,   label: "Indicator 4", displayName: "Indicator 4" },
        ],
        identifier: "IDENTIFIER",
        headerTitle: "Header Title",
        badge: "Medium",
        status: "On Track",
        lineChartTitle: "Line Chart Title",
        trendSeries: [{
            name: "Line Chart Y-Axis",
            points: dates.map((d, i) => ({ x: d, y: yVals[i], selectionId: null })),
        }],
        barSeries: [],
        tableRows: [
            { category: "Row 1", values: [{ label: "Values 1", value: 128, color: "", trackFx: "", indFx: "", textFx: "", bgFx: "", barMaxFx: null }, { label: "Values 2", value: "72%", color: "", trackFx: "", indFx: "", textFx: "", bgFx: "", barMaxFx: null }, { label: "Values 3", value: "+5",  color: "", trackFx: "", indFx: "", textFx: "", bgFx: "", barMaxFx: null }], glowColor: "", rowEvenBgFx: "", rowOddBgFx: "", gridlineHFx: "", gridlineVFx: "", catColor: "", catBgColor: "", valColor: "", valBgColor: "", selectionId: null as any },
            { category: "Row 2", values: [{ label: "Values 1", value: 94,  color: "", trackFx: "", indFx: "", textFx: "", bgFx: "", barMaxFx: null }, { label: "Values 2", value: "61%", color: "", trackFx: "", indFx: "", textFx: "", bgFx: "", barMaxFx: null }, { label: "Values 3", value: "-2",  color: "", trackFx: "", indFx: "", textFx: "", bgFx: "", barMaxFx: null }], glowColor: "", rowEvenBgFx: "", rowOddBgFx: "", gridlineHFx: "", gridlineVFx: "", catColor: "", catBgColor: "", valColor: "", valBgColor: "", selectionId: null as any },
            { category: "Row 3", values: [{ label: "Values 1", value: 57,  color: "", trackFx: "", indFx: "", textFx: "", bgFx: "", barMaxFx: null }, { label: "Values 2", value: "43%", color: "", trackFx: "", indFx: "", textFx: "", bgFx: "", barMaxFx: null }, { label: "Values 3", value: "+8",  color: "", trackFx: "", indFx: "", textFx: "", bgFx: "", barMaxFx: null }], glowColor: "", rowEvenBgFx: "", rowOddBgFx: "", gridlineHFx: "", gridlineVFx: "", catColor: "", catBgColor: "", valColor: "", valBgColor: "", selectionId: null as any },
        ],
        barColorStops: null,
        selectionId: null,
        hasHighlights: false,
    };
}

// All mapped flags set to true — so every section renders in preview mode
export function previewMappedFields(): MappedFields {
    const m = emptyMappedFields();
    for (const k of Object.keys(m)) (m as any)[k] = true;
    return m;
}

// Build role→index maps
function buildCatMap(cats: powerbi.DataViewCategoryColumn[]): Map<string, number[]> {
    const map = new Map<string, number[]>();
    cats.forEach((cat, idx) => {
        for (const role in cat.source.roles) {
            if (cat.source.roles[role]) {
                if (!map.has(role)) map.set(role, []);
                map.get(role)!.push(idx);
            }
        }
    });
    return map;
}

function buildValMap(vals: powerbi.DataViewValueColumn[]): Map<string, number[]> {
    const map = new Map<string, number[]>();
    vals.forEach((v, idx) => {
        for (const role in v.source.roles) {
            if (v.source.roles[role]) {
                if (!map.has(role)) map.set(role, []);
                map.get(role)!.push(idx);
            }
        }
    });
    return map;
}

/** Read per-row FX numeric value from catCol.objects — walks all categories then values columns.
 *  Returns the number if found and finite, or null if no FX value was stored for this row. */
export function readRowNumber(
    dv: DataView, rowIdx: number, objectName: string, propertyName: string
): number | null {
    const cat = dv.categorical;
    if (!cat) return null;
    const extract = (entry: unknown): number | null => {
        if (entry == null) return null;
        const n = Number(entry);
        return isFinite(n) ? n : null;
    };
    for (const col of cat.categories ?? []) {
        const objs = (col as any).objects as Record<string, Record<string, unknown>>[] | undefined;
        const v = extract(objs?.[rowIdx]?.[objectName]?.[propertyName]);
        if (v != null) return v;
    }
    for (const col of cat.values ?? []) {
        const objs = (col as any).objects as Record<string, Record<string, unknown>>[] | undefined;
        const v = extract(objs?.[rowIdx]?.[objectName]?.[propertyName]);
        if (v != null) return v;
    }
    return null;
}

/** Read per-row FX color from catCol.objects — walks all categories then values columns.
 *  Returns the solid.color string if found, or null if no FX/constant value was stored. */
export function readRowColor(
    dv: DataView, rowIdx: number, objectName: string, propertyName: string
): string | null {
    const cat = dv.categorical;
    if (!cat) return null;
    const extract = (entry: unknown): string | null => {
        const e = entry as { solid?: { color?: string } } | undefined;
        return e?.solid?.color ?? null;
    };
    for (const col of cat.categories ?? []) {
        const objs = (col as any).objects as Record<string, Record<string, unknown>>[] | undefined;
        const c = extract(objs?.[rowIdx]?.[objectName]?.[propertyName]);
        if (c) return c;
    }
    for (const col of cat.values ?? []) {
        const objs = (col as any).objects as Record<string, Record<string, unknown>>[] | undefined;
        const c = extract(objs?.[rowIdx]?.[objectName]?.[propertyName]);
        if (c) return c;
    }
    return null;
}

function fmtDate(v: Date): string {
    const M = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    return `${M[v.getMonth()]} ${String(v.getDate()).padStart(2,"0")}, ${v.getFullYear()}`;
}

// Aggregate scalar string: first non-blank across all rows (cross-join safe)
function aggStr(vals: powerbi.DataViewValueColumn[], idxArr: number[] | undefined, rowCount: number): string {
    if (!idxArr || idxArr.length === 0) return "";
    const col = vals[idxArr[0]];
    for (let i = 0; i < rowCount; i++) {
        const v = col.values[i];
        if (v == null) continue;
        if (v instanceof Date) return fmtDate(v);
        const s = String(v).trim();
        if (s) return s;
    }
    return "";
}

// Aggregate scalar number: first non-null value across all rows (cross-join safe)
// For measures like kpiValue/targetValue, PBI evaluates in per-row filter context.
// In a cross-join, row 0 has a sub-group context — we want the first valid value.
function aggNum(vals: powerbi.DataViewValueColumn[], idxArr: number[] | undefined, rowCount: number): number | null {
    if (!idxArr || idxArr.length === 0) return null;
    const col = vals[idxArr[0]];
    for (let i = 0; i < rowCount; i++) {
        const v = col.values[i];
        if (v != null) return Number(v);
    }
    return null;
}

// Aggregate scalar any: first non-null raw value, type preserved (number | string | Date)
function aggAny(vals: powerbi.DataViewValueColumn[], idxArr: number[] | undefined, rowCount: number): number | string | Date | null {
    if (!idxArr || idxArr.length === 0) return null;
    const col = vals[idxArr[0]];
    for (let i = 0; i < rowCount; i++) {
        const v = col.values[i];
        if (v != null) return v as number | string | Date;
    }
    return null;
}

// Rolled-up text normalization — when a text role is bound from a RELATED table,
// PBI may deliver rolled-up values like "A,A,A" / "A;B" / " A ". Strict equality
// (Map.get, CSS color, applyJsonFilter values) then fails silently.
//
// SAFE all-same collapse: only flatten when every delimited part is identical
// (the PBI rollup signature). Legitimate commas survive untouched:
//   "Active,Active,Active" → "Active"      (rollup — collapsed)
//   "Acme, Inc."           → "Acme, Inc."  (real comma — preserved)
//   "A;B"                  → "A;B"         (genuinely mixed — preserved)
//   "Active"               → "Active"      (clean — unchanged)
function normalizeRolledUpText(raw: any): string {
    const s = raw == null ? "" : String(raw).trim();
    if (!s) return "";
    if (s.indexOf(",") < 0 && s.indexOf(";") < 0 && s.indexOf("|") < 0) return s;
    const parts = s.split(/[,;|]\s*/).map(p => p.trim()).filter(p => p.length > 0);
    if (parts.length <= 1) return s;
    const allSame = parts.every(p => p === parts[0]);
    if (!allSame) return s;
    return parts[0];
}

function catStr(cats: powerbi.DataViewCategoryColumn[], idxArr: number[] | undefined, row: number): string {
    if (!idxArr || idxArr.length === 0) return "";
    const v = cats[idxArr[0]].values[row];
    if (v == null) return "";
    if (v instanceof Date) return fmtDate(v);
    return normalizeRolledUpText(v);
}

export function parseData(dv: DataView, host: IVisualHost): { data: SoloCardData; mapped: MappedFields; formats: FieldFormats } {
    const mapped = emptyMappedFields();
    const data = emptyCardData();
    const formats = emptyFormats();

    if (!dv) return { data, mapped, formats };

    const cat = dv.categorical;
    if (!cat) return { data, mapped, formats };

    const cats = cat.categories || [];
    const vals = cat.values || [];
    const catMap = buildCatMap(cats);
    const valMap = buildValMap(vals as powerbi.DataViewValueColumn[]);
    const rowCount = cats.length > 0 ? cats[0].values.length : (vals.length > 0 ? (vals[0] as any).values.length : 0);

    // Mark mapped fields
    for (const role of catMap.keys()) {
        if (role in mapped) (mapped as any)[role] = true;
    }
    for (const role of valMap.keys()) {
        if (role in mapped) (mapped as any)[role] = true;
    }

    if (rowCount === 0) return { data, mapped, formats };

    // Selection ID from first row
    if (cats.length > 0) {
        data.selectionId = host.createSelectionIdBuilder()
            .withCategory(cats[0], 0)
            .createSelectionId();
    }

    // Scalar measures: aggregate across all rows (cross-join safe)
    // Grouping columns (lineChartXAxis, tableCategory) create a cross-join,
    // so row 0 has a sub-group context. aggStr/aggNum scan all rows for first valid value.
    const vArr = vals as powerbi.DataViewValueColumn[];
    data.mainTitle = aggStr(vArr, valMap.get("mainTitle"), rowCount);
    data.mainTitleRaw = aggNum(vArr, valMap.get("mainTitle"), rowCount);
    // Auto-derive display name from the bound kpiValue field (used as mainTitle fallback)
    const kpiIdxs = valMap.get("kpiValue");
    if (kpiIdxs && kpiIdxs.length > 0) {
        data.kpiValueDisplayName = vArr[kpiIdxs[0]].source.displayName || "";
    }
    const kpiRaw = aggAny(vArr, kpiIdxs, rowCount);
    // kpiValue stays numeric-only for threshold color logic in renderGauge
    data.kpiValue = (typeof kpiRaw === "number" && isFinite(kpiRaw)) ? kpiRaw : null;
    data.label1 = aggStr(vArr, valMap.get("label1"), rowCount);
    data.label1Raw = aggNum(vArr, valMap.get("label1"), rowCount);
    data.label2 = aggStr(vArr, valMap.get("label2"), rowCount);
    data.label2Raw = aggNum(vArr, valMap.get("label2"), rowCount);
    data.description = aggStr(vArr, valMap.get("description"), rowCount);
    data.alertText = aggStr(vArr, valMap.get("alertText"), rowCount);
    data.warningText = aggStr(vArr, valMap.get("warningText"), rowCount);
    data.targetLabel = aggStr(vArr, valMap.get("targetLabel"), rowCount);
    data.identifier = aggStr(vArr, valMap.get("identifier"), rowCount);
    data.headerTitle = aggStr(vArr, valMap.get("headerTitle"), rowCount);
    data.badge = aggStr(vArr, valMap.get("badge"), rowCount);
    data.status = aggStr(vArr, valMap.get("status"), rowCount);

    // Target
    data.targetValue = aggNum(vArr, valMap.get("targetValue"), rowCount);
    data.targetGoal = aggNum(vArr, valMap.get("targetGoal"), rowCount);
    data.barColorStops = aggStr(vArr, valMap.get("barColorStops"), rowCount) || null;

    // Alerts: split text by newlines, derive count (ProjectInfo pattern)
    // "" → no alerts shown. BLANK() → field unbound (alertText mapped=false)
    data.alertLines = data.alertText ? data.alertText.split(/\r?\n/).filter(l => l.trim()) : [];
    data.alertCount = data.alertLines.length;

    // Warnings: same pattern
    data.warningLines = data.warningText ? data.warningText.split(/\r?\n/).filter(l => l.trim()) : [];
    data.warningCount = data.warningLines.length;

    // Indicators (multi-measure, up to 10) — aggregate across rows, label from source.displayName
    const indValIdxs = valMap.get("indicatorValue") || [];
    for (let i = 0; i < indValIdxs.length && i < 10; i++) {
        data.indicators.push({
            ...parseIndicatorValue(aggAny(vArr, [indValIdxs[i]], rowCount)),
            label: vArr[indValIdxs[i]].source.displayName || `Indicator ${i + 1}`,
            displayName: vArr[indValIdxs[i]].source.displayName || `Indicator ${i + 1}`,
        });
    }

    // Table data (tableCategory × tableValues)
    const tableCatIdxs = catMap.get("tableCategory");
    const tableValIdxs = valMap.get("tableValues") || [];

    // ── Field format detection — resolve each bound measure's PBI format string
    // into a display formatter; detect x-axis type (date/number/text) via 3-tier cascade.
    const pickSrc = (idxArr: number[] | undefined): powerbi.DataViewMetadataColumn | undefined =>
        (idxArr && idxArr.length > 0) ? vArr[idxArr[0]].source : undefined;
    formats.kpiValue       = buildFormatter(pickSrc(kpiIdxs));
    // Pre-compute formatted display string — covers numeric/currency/%, dates, and text measures.
    // aggAny preserves the raw type so buildFormatter's date/text paths handle it correctly.
    data.kpiFormatted = kpiRaw != null ? formats.kpiValue(kpiRaw) : "";
    // Percent detection - drives the auto ring mode in the hero. valueIsFraction
    // distinguishes PBI's native "0.00%" (stores 0.62) from a literal suffix (stores 62).
    {
        const pf = detectPercentFormat(pickSrc(kpiIdxs));
        data.kpiIsPercent = pf.isPercent;
        data.kpiPercent = (pf.isPercent && data.kpiValue != null)
            ? (pf.valueIsFraction ? data.kpiValue * 100 : data.kpiValue)
            : null;
    }
    formats.targetValue    = buildFormatter(pickSrc(valMap.get("targetValue")));
    formats.targetGoal     = buildFormatter(pickSrc(valMap.get("targetGoal")));
    formats.indicators     = (valMap.get("indicatorValue") || []).map(i => buildFormatter(vArr[i].source));
    formats.tableValueCols = tableValIdxs.map(i => buildFormatter(vArr[i].source));

    if (tableCatIdxs && tableCatIdxs.length > 0) {
        // Grouped mode: aggregate measures per distinct tableCategory value
        // Handles cross-join when lineChartXAxis is also bound (CLAUDE.md §2.3)
        const catRows = new Map<string, number[]>();
        for (let i = 0; i < rowCount; i++) {
            const cv = catStr(cats, tableCatIdxs, i);
            if (!cv) continue;
            if (!catRows.has(cv)) catRows.set(cv, []);
            catRows.get(cv)!.push(i);
        }

        for (const [catVal, rowIdxs] of catRows) {
            const firstRow = rowIdxs[0];

            // Per-row FX colors — read before values loop so slot cascades can reference globals
            const glowColor  = readRowColor(dv, firstRow, "table", "rowGlowColor")   ?? "";
            const catColor   = readRowColor(dv, firstRow, "table", "categoryColor")   ?? "";
            const catBgColor = readRowColor(dv, firstRow, "table", "categoryBgColor") ?? "";
            const valColor   = readRowColor(dv, firstRow, "table", "valuesColor")     ?? "";
            const valBgColor = readRowColor(dv, firstRow, "table", "valuesBgColor")   ?? "";
            const gBarFx     = readRowColor(dv, firstRow, "table", "barColor")        ?? "";
            const gTrackFx   = readRowColor(dv, firstRow, "table", "barTrackColor")   ?? "";
            const gIndFx     = readRowColor(dv, firstRow, "table", "indColor")        ?? "";
            const rcTable = (prop: string) => readRowColor(dv, firstRow, "table", prop) ?? "";
            const gBarMaxFx  = readRowNumber(dv, firstRow, "table", "barMaxValue");
            const rnTable    = (prop: string) => readRowNumber(dv, firstRow, "table", prop);
            const barFxBySlot = [
                rcTable("barColor1")  || gBarFx,  rcTable("barColor2")  || gBarFx,
                rcTable("barColor3")  || gBarFx,  rcTable("barColor4")  || gBarFx,
                rcTable("barColor5")  || gBarFx,  rcTable("barColor6")  || gBarFx,
                rcTable("barColor7")  || gBarFx,  rcTable("barColor8")  || gBarFx,
                rcTable("barColor9")  || gBarFx,  rcTable("barColor10") || gBarFx,
            ];
            const trackFxBySlot = [
                rcTable("barTrackColor1")  || gTrackFx,  rcTable("barTrackColor2")  || gTrackFx,
                rcTable("barTrackColor3")  || gTrackFx,  rcTable("barTrackColor4")  || gTrackFx,
                rcTable("barTrackColor5")  || gTrackFx,  rcTable("barTrackColor6")  || gTrackFx,
                rcTable("barTrackColor7")  || gTrackFx,  rcTable("barTrackColor8")  || gTrackFx,
                rcTable("barTrackColor9")  || gTrackFx,  rcTable("barTrackColor10") || gTrackFx,
            ];
            const indFxBySlot = [
                rcTable("indColor1")  || gIndFx,  rcTable("indColor2")  || gIndFx,
                rcTable("indColor3")  || gIndFx,  rcTable("indColor4")  || gIndFx,
                rcTable("indColor5")  || gIndFx,  rcTable("indColor6")  || gIndFx,
                rcTable("indColor7")  || gIndFx,  rcTable("indColor8")  || gIndFx,
                rcTable("indColor9")  || gIndFx,  rcTable("indColor10") || gIndFx,
            ];
            const textFxBySlot = [
                rcTable("valuesColor1")  || valColor,  rcTable("valuesColor2")  || valColor,
                rcTable("valuesColor3")  || valColor,  rcTable("valuesColor4")  || valColor,
                rcTable("valuesColor5")  || valColor,  rcTable("valuesColor6")  || valColor,
                rcTable("valuesColor7")  || valColor,  rcTable("valuesColor8")  || valColor,
                rcTable("valuesColor9")  || valColor,  rcTable("valuesColor10") || valColor,
            ];
            const bgFxBySlot = [
                rcTable("valuesBgColor1")  || valBgColor,  rcTable("valuesBgColor2")  || valBgColor,
                rcTable("valuesBgColor3")  || valBgColor,  rcTable("valuesBgColor4")  || valBgColor,
                rcTable("valuesBgColor5")  || valBgColor,  rcTable("valuesBgColor6")  || valBgColor,
                rcTable("valuesBgColor7")  || valBgColor,  rcTable("valuesBgColor8")  || valBgColor,
                rcTable("valuesBgColor9")  || valBgColor,  rcTable("valuesBgColor10") || valBgColor,
            ];
            const barMaxFxBySlot: (number | null)[] = [
                rnTable("barMaxValue1")  ?? gBarMaxFx,  rnTable("barMaxValue2")  ?? gBarMaxFx,
                rnTable("barMaxValue3")  ?? gBarMaxFx,  rnTable("barMaxValue4")  ?? gBarMaxFx,
                rnTable("barMaxValue5")  ?? gBarMaxFx,  rnTable("barMaxValue6")  ?? gBarMaxFx,
                rnTable("barMaxValue7")  ?? gBarMaxFx,  rnTable("barMaxValue8")  ?? gBarMaxFx,
                rnTable("barMaxValue9")  ?? gBarMaxFx,  rnTable("barMaxValue10") ?? gBarMaxFx,
            ];
            const values: { label: string; value: number | string | Date; color: string; trackFx: string; indFx: string; textFx: string; bgFx: string; barMaxFx: number | null }[] = [];
            for (const vIdx of tableValIdxs) {
                let sum = 0, numCount = 0;
                let firstNonNum: string | Date | null = null;
                for (const ri of rowIdxs) {
                    const v = vArr[vIdx].values[ri];
                    if (v == null) continue;
                    if (typeof v === "number" && isFinite(v)) {
                        sum += v; numCount++;
                    } else if (firstNonNum == null) {
                        // Preserve Date objects raw so buildFormatter can apply the column's
                        // date format string. String(Date) would produce ugly debug output.
                        firstNonNum = v instanceof Date ? v : String(v);
                    }
                }
                const ci = values.length;
                values.push({
                    label:   vArr[vIdx].source.displayName || "",
                    value:   numCount > 0 ? sum : (firstNonNum != null ? firstNonNum : ""),
                    color:    barFxBySlot[ci]    || "",
                    trackFx:  trackFxBySlot[ci] || "",
                    indFx:    indFxBySlot[ci]   || "",
                    textFx:   textFxBySlot[ci]  || "",
                    bgFx:     bgFxBySlot[ci]    || "",
                    barMaxFx: barMaxFxBySlot[ci] ?? null,
                });
            }

            const sid = host.createSelectionIdBuilder()
                .withCategory(cats[tableCatIdxs[0]], firstRow)
                .createSelectionId();

            data.tableRows.push({
                category: catVal,
                values,
                glowColor, rowEvenBgFx: "", rowOddBgFx: "", gridlineHFx: "", gridlineVFx: "",
                catColor, catBgColor, valColor, valBgColor,
                selectionId: sid,
            });
        }
    } else if (tableValIdxs.length > 0) {
        // Flat mode (no tableCategory): single row with all bound measures as value columns.
        // aggAny preserves raw type (number | string | Date) — avoids NaN on text/date measures.
        const values: { label: string; value: number | string | Date; color: string; trackFx: string; indFx: string; textFx: string; bgFx: string; barMaxFx: number | null }[] = [];
        for (const vIdx of tableValIdxs) {
            const raw = aggAny(vArr, [vIdx], rowCount);
            values.push({
                label: vArr[vIdx].source.displayName || "",
                value: raw != null ? raw : "",
                color: "", trackFx: "", indFx: "", textFx: "", bgFx: "", barMaxFx: null,
            });
        }
        if (values.length > 0) {
            data.tableRows.push({
                category: "",
                values,
                glowColor: "", rowEvenBgFx: "", rowOddBgFx: "", gridlineHFx: "", gridlineVFx: "",
                catColor: "", catBgColor: "", valColor: "", valBgColor: "",
                selectionId: data.selectionId!,
            });
        }
    }

    // ── Line chart (trend) — same single mapping as KPI/table data
    const chartCats = cats;
    const chartVArr = vArr;
    const chartCatMap = catMap;
    const chartValMap = valMap;
    const chartRowCount = rowCount;

    const xIdxs  = chartCatMap.get("lineChartXAxis");
    const yIdxs  = chartValMap.get("lineChartYAxis") || [];
    const titleIdxs = chartValMap.get("lineChartTitle");

    data.lineChartTitle = titleIdxs ? aggStr(chartVArr, titleIdxs, chartRowCount) : "";

    const xColMeta = (xIdxs && xIdxs.length > 0) ? chartCats[xIdxs[0]].source : undefined;
    const xSamples = (xIdxs && xIdxs.length > 0) ? (chartCats[xIdxs[0]].values as any[]).slice(0, 20) : [];
    formats.lineChartXAxisType        = detectAxisType(xColMeta, xSamples);
    formats.lineChartXAxisFmt         = buildFormatter(xColMeta);
    formats.lineChartXAxisDisplayName = xColMeta?.displayName || "";
    formats.lineChartYSeries   = yIdxs.map(i => buildFormatter(chartVArr[i].source));

    if (yIdxs.length > 0) {
        for (const yIdx of yIdxs) {
            const series: TrendSeries = { name: chartVArr[yIdx].source.displayName || "Series", points: [] };

            if (xIdxs && xIdxs.length > 0) {
                // X axis bound — one point per X value
                const xAgg = new Map<string, { x: string | Date; sum: number; count: number; firstRow: number }>();
                for (let i = 0; i < chartRowCount; i++) {
                    const xRaw = chartCats[xIdxs[0]].values[i];
                    const yVal = chartVArr[yIdx].values[i];
                    if (xRaw == null || yVal == null) continue;
                    const xNorm: string | Date = xRaw instanceof Date ? xRaw : normalizeRolledUpText(xRaw);
                    if (xNorm === "") continue;
                    const xKey = xNorm instanceof Date ? xNorm.getTime().toString() : xNorm;
                    if (!xAgg.has(xKey)) xAgg.set(xKey, { x: xNorm, sum: 0, count: 0, firstRow: i });
                    const agg = xAgg.get(xKey)!;
                    agg.sum += Number(yVal);
                    agg.count++;
                }
                for (const agg of xAgg.values()) {
                    const sid = chartCats[xIdxs[0]]
                        ? host.createSelectionIdBuilder().withCategory(chartCats[xIdxs[0]], agg.firstRow).createSelectionId()
                        : null;
                    series.points.push({ x: agg.x, y: agg.sum, selectionId: sid });
                }
            } else {
                // No X axis — sparkline mode: use row index as x.
                // Only when tableCategory is NOT bound; if it is, the rows are cross-join
                // table rows, not chart points, so we skip the chart entirely.
                const tableCatBound = (chartCatMap.get("tableCategory")?.length ?? 0) > 0;
                if (!tableCatBound) {
                    for (let i = 0; i < chartVArr[yIdx].values.length; i++) {
                        const yVal = chartVArr[yIdx].values[i];
                        if (yVal == null) continue;
                        series.points.push({ x: String(i + 1), y: Number(yVal), selectionId: null });
                    }
                }
            }

            if (series.points.length > 0) data.trendSeries.push(series);
        }
    }

    // ── Bar chart series — parsed from the same chart mapping (dvs[1])
    const barYIdxs = chartValMap.get("barChartYAxis") || [];
    if (barYIdxs.length > 0) {
        for (const yIdx of barYIdxs) {
            const series: TrendSeries = { name: chartVArr[yIdx].source.displayName || "Bar Series", points: [] };

            if (xIdxs && xIdxs.length > 0) {
                const xAggBar = new Map<string, { x: string | Date; sum: number; firstRow: number }>();
                for (let i = 0; i < chartRowCount; i++) {
                    const xRaw = chartCats[xIdxs[0]].values[i];
                    const yVal = chartVArr[yIdx].values[i];
                    if (xRaw == null || yVal == null) continue;
                    const xNorm: string | Date = xRaw instanceof Date ? xRaw : normalizeRolledUpText(xRaw);
                    if (xNorm === "") continue;
                    const xKey = xNorm instanceof Date ? xNorm.getTime().toString() : String(xNorm);
                    if (!xAggBar.has(xKey)) xAggBar.set(xKey, { x: xNorm, sum: 0, firstRow: i });
                    xAggBar.get(xKey)!.sum += Number(yVal);
                }
                for (const agg of xAggBar.values()) {
                    const sid = chartCats[xIdxs[0]]
                        ? host.createSelectionIdBuilder().withCategory(chartCats[xIdxs[0]], agg.firstRow).createSelectionId()
                        : null;
                    series.points.push({ x: agg.x, y: agg.sum, selectionId: sid });
                }
            } else {
                // Same guard as line series: skip sparkline when tableCategory creates rows
                const tableCatBound = (chartCatMap.get("tableCategory")?.length ?? 0) > 0;
                if (!tableCatBound) {
                    for (let i = 0; i < chartVArr[yIdx].values.length; i++) {
                        const yVal = chartVArr[yIdx].values[i];
                        if (yVal == null) continue;
                        series.points.push({ x: String(i + 1), y: Number(yVal), selectionId: null });
                    }
                }
            }

            if (series.points.length > 0) data.barSeries.push(series);
        }
    }

    formats.barChartYSeries = barYIdxs.map(i => buildFormatter(chartVArr[i].source));

    // Highlights
    data.hasHighlights = vArr.some(v => v.highlights != null);

    return { data, mapped, formats };
}

// ─────────────────────────────────────────────────────────────────────────────
// Matrix dataView FX readers (Phase 4 — used once mapping swaps to matrix)
// ─────────────────────────────────────────────────────────────────────────────

/** Read per-row FX color from a matrix row node's objects.
 *  Replaces readRowColor() after the categorical → matrix mapping swap. */
export function readMatrixRowColor(
    node: any, objectName: string, propertyName: string
): string | null {
    const entry = node?.objects?.[objectName]?.[propertyName];
    if (entry == null) return null;
    const e = entry as { solid?: { color?: string } } | undefined;
    return e?.solid?.color ?? null;
}

/** Read per-row FX numeric value from a matrix row node's objects.
 *  Replaces readRowNumber() after the categorical → matrix mapping swap. */
export function readMatrixRowNumber(
    node: any, objectName: string, propertyName: string
): number | null {
    const entry = node?.objects?.[objectName]?.[propertyName];
    if (entry == null) return null;
    const n = Number(entry);
    return isFinite(n) ? n : null;
}

// ─────────────────────────────────────────────────────────────────────────────
// parseMatrixData — Phase 2/3 replacement for parseData()
// Produces the exact same { data, mapped, formats } shape from a matrix dataView.
//
// Matrix layout (capabilities.json Phase 3):
//   rows.select    = [tableCategory]         → one row child per category
//   columns.select = [lineChartXAxis]        → one col child per X-axis value
//   values.select  = all measures (scalar KPIs + indicators + chart Y + tableValues)
//
// Value locations:
//   Scalar KPI fields    → rows.root.values[k]              (grand total)
//   Table row values     → rows.root.children[i].values[k]  (row subtotal)
//                          OR sum of leaf children if subtotals disabled
//   Line/bar chart pts   → sum rows.root.children[i].children[j].values[k] by col j
//
// FX per-row colors/numbers: rows.root.children[i].objects (matrixNode.objects)
// Selection IDs: host.withMatrixNode(rowChild, rows.levels)
// ─────────────────────────────────────────────────────────────────────────────
export function parseMatrixData(
    dv: DataView, host: IVisualHost
): { data: SoloCardData; mapped: MappedFields; formats: FieldFormats } {
    const mapped = emptyMappedFields();
    const data   = emptyCardData();
    const formats = emptyFormats();

    if (!dv?.matrix) return { data, mapped, formats };

    const mx          = dv.matrix;
    const valueSources = mx.valueSources || [];
    const rowsRoot    = mx.rows?.root;
    const colsRoot    = mx.columns?.root;
    const rowLevels   = mx.rows?.levels || [];
    const colLevels   = mx.columns?.levels || [];

    // ── Role → valueSource index map ─────────────────────────────────────────
    const valMap = new Map<string, number[]>();
    valueSources.forEach((src, idx) => {
        for (const role in src.roles) {
            if (src.roles[role]) {
                if (!valMap.has(role)) valMap.set(role, []);
                valMap.get(role)!.push(idx);
            }
        }
    });

    // Deduplicate valueSource indices by queryName.
    // PBI can emit the same underlying measure multiple times in valueSources when
    // it is bound to more than one values.select slot (e.g., a measure placed in
    // both lineChartYAxis and tableValues). Both entries carry roles.tableValues:true,
    // so without dedup the table renders a duplicate column per shared measure.
    const dedup = (idxs: number[]): number[] => {
        const seen = new Set<string>();
        return idxs.filter(i => {
            const key = valueSources[i]?.queryName ?? String(i);
            return seen.has(key) ? false : (seen.add(key), true);
        });
    };

    // ── Grand-total node ─────────────────────────────────────────────────────
    // When subtotals are active, PBI emits the overall aggregate as a child of
    // rows.root with isSubtotal:true. When no row dimension is bound (rowLevels
    // is empty), PBI may emit either (a) an isSubtotal leaf, or (b) a plain leaf
    // row. Fall through both cases as the chart multiplier does.
    const _rowChildren  = (rowsRoot?.children ?? []) as any[];
    const _grandTotalNode = _rowChildren.find((c: any) => c.isSubtotal);
    const _catRows        = _rowChildren.filter((c: any) => !c.isSubtotal);
    const grandTotal: any =
        rowLevels.length === 0
            ? (_grandTotalNode ?? _catRows[0] ?? rowsRoot)   // no row dim: any leaf works
            : (_grandTotalNode ?? rowsRoot);                  // row dim bound: must be isSubtotal

    // ── Column axis: subtotal index for date-independent scalar reads ────────────
    // When lineChartXAxis is the column dimension, grandTotal.values is keyed by
    //   colLeafIdx * numMeasures + measureIdx
    // Reading at plain measureIdx (= colLeafIdx 0 = first date) would give the
    // first-date value, not the overall aggregate. The overall aggregate lives at
    // the column-subtotal leaf: colSubtotalIdx * numMeasures + measureIdx.
    // When no column dimension is bound, colSubtotalIdx = -1 and colLeafIdx = 0,
    // so the formula collapses back to plain measureIdx.
    const numMeasures    = Math.max(1, valueSources.length);
    const allColChildren = (colsRoot?.children ?? []) as any[];
    const colSubtotalIdx = allColChildren.findIndex((c: any) => c.isSubtotal);
    // scalarBase: multiply by this to reach the column-subtotal leaf (or 0 when no col dim)
    const scalarBase = colSubtotalIdx >= 0 ? colSubtotalIdx : 0;

    // ── Mapped fields (all columns regardless of axis) ────────────────────────
    for (const col of dv.metadata?.columns || []) {
        for (const role in col.roles) {
            if (col.roles[role] && role in mapped) (mapped as any)[role] = true;
        }
    }

    // ── Node value helpers ────────────────────────────────────────────────────
    const getAny = (node: any, vsIdx: number): number | string | Date | null => {
        const entry = node?.values?.[vsIdx];
        if (entry == null) return null;
        const raw = (typeof entry === "object" && "value" in entry) ? entry.value : entry;
        return raw ?? null;
    };
    const getNum = (node: any, vsIdx: number): number | null => {
        const v = getAny(node, vsIdx);
        if (v == null) return null;
        const n = Number(v);
        return isFinite(n) ? n : null;
    };
    const getStr = (node: any, vsIdx: number): string => {
        const v = getAny(node, vsIdx);
        if (v == null) return "";
        if (v instanceof Date) return fmtDate(v);
        return normalizeRolledUpText(v);
    };

    // ── Scalar field helpers (read from grand-total node) ─────────────────────
    // When lineChartXAxis is bound as the column dimension, grandTotal.values is
    // keyed by colLeafIdx * numMeasures + measureIdx. The column-subtotal slot
    // (scalarBase) holds the across-all-dates aggregate. When no col dim is bound,
    // scalarBase = 0, so the formula reduces to plain measureIdx.
    const scalarStr = (role: string): string => {
        const idxs = valMap.get(role);
        return (idxs?.length) ? getStr(grandTotal, scalarBase * numMeasures + idxs[0]) : "";
    };
    const scalarNum = (role: string): number | null => {
        const idxs = valMap.get(role);
        return (idxs?.length) ? getNum(grandTotal, scalarBase * numMeasures + idxs[0]) : null;
    };
    const scalarAny = (role: string): number | string | Date | null => {
        const idxs = valMap.get(role);
        return (idxs?.length) ? getAny(grandTotal, scalarBase * numMeasures + idxs[0]) : null;
    };
    const pickSrc = (role: string): powerbi.DataViewMetadataColumn | undefined => {
        const idxs = valMap.get(role);
        return (idxs?.length) ? valueSources[idxs[0]] : undefined;
    };

    // ── Scalar KPI / header / label fields ───────────────────────────────────
    data.mainTitle    = scalarStr("mainTitle");
    data.mainTitleRaw = scalarNum("mainTitle");

    const kpiIdxs = valMap.get("kpiValue");
    if (kpiIdxs?.length) data.kpiValueDisplayName = valueSources[kpiIdxs[0]]?.displayName || "";
    const kpiRaw = scalarAny("kpiValue");
    data.kpiValue = (typeof kpiRaw === "number" && isFinite(kpiRaw)) ? kpiRaw : null;

    data.label1       = scalarStr("label1");
    data.label1Raw    = scalarNum("label1");
    data.label2       = scalarStr("label2");
    data.label2Raw    = scalarNum("label2");
    data.description  = scalarStr("description");
    data.alertText    = scalarStr("alertText");
    data.warningText  = scalarStr("warningText");
    data.targetLabel  = scalarStr("targetLabel");
    data.identifier   = scalarStr("identifier");
    data.headerTitle  = scalarStr("headerTitle");
    data.badge        = scalarStr("badge");
    data.status       = scalarStr("status");
    data.targetValue  = scalarNum("targetValue");
    data.targetGoal   = scalarNum("targetGoal");
    data.targetMarker = scalarNum("targetMarker");
    data.barColorStops = scalarStr("barColorStops") || null;
    data.lineChartTitle = scalarStr("lineChartTitle");

    data.alertLines   = data.alertText ? data.alertText.split(/\r?\n/).filter(l => l.trim()) : [];
    data.alertCount   = data.alertLines.length;
    data.warningLines = data.warningText ? data.warningText.split(/\r?\n/).filter(l => l.trim()) : [];
    data.warningCount = data.warningLines.length;

    // ── Format strings ────────────────────────────────────────────────────────
    formats.kpiValue    = buildFormatter(pickSrc("kpiValue"));
    data.kpiFormatted   = kpiRaw != null ? formats.kpiValue(kpiRaw) : "";
    // Percent detection - drives the auto ring mode in the hero. valueIsFraction
    // distinguishes PBI's native "0.00%" (stores 0.62) from a literal suffix (stores 62).
    {
        const pf = detectPercentFormat(pickSrc("kpiValue"));
        data.kpiIsPercent = pf.isPercent;
        data.kpiPercent = (pf.isPercent && data.kpiValue != null)
            ? (pf.valueIsFraction ? data.kpiValue * 100 : data.kpiValue)
            : null;
    }
    formats.targetValue = buildFormatter(pickSrc("targetValue"));
    formats.targetGoal  = buildFormatter(pickSrc("targetGoal"));
    formats.targetMarker = buildFormatter(pickSrc("targetMarker"));

    const indIdxs = dedup(valMap.get("indicatorValue") || []);
    formats.indicators = indIdxs.map(i => buildFormatter(valueSources[i]));

    const tableValIdxs = dedup(valMap.get("tableValues") || []);
    formats.tableValueCols = tableValIdxs.map(i => buildFormatter(valueSources[i]));

    // ── Indicators (read from grand-total node) ───────────────────────────────
    for (let i = 0; i < indIdxs.length && i < 10; i++) {
        data.indicators.push({
            ...parseIndicatorValue(getAny(grandTotal, scalarBase * numMeasures + indIdxs[i])),
            label: valueSources[indIdxs[i]]?.displayName || `Indicator ${i + 1}`,
            displayName: valueSources[indIdxs[i]]?.displayName || `Indicator ${i + 1}`,
        });
    }

    // ── Table rows (per tableCategory) ───────────────────────────────────────
    const rowChildren = rowsRoot?.children || [];
    if (rowChildren.length > 0 && mapped.tableCategory) {
        for (const rowChild of rowChildren) {
            if (rowChild.isSubtotal) continue;

            const catRaw = rowChild.value;
            const catVal = catRaw == null ? ""
                : catRaw instanceof Date ? fmtDate(catRaw)
                : normalizeRolledUpText(catRaw);
            if (!catVal) continue;

            // Per-row FX — read from matrix node objects (Phase 3: returns null until Phase 4 rule blocks updated)
            const rcNode = (prop: string) => readMatrixRowColor(rowChild, "table", prop);
            const rnNode = (prop: string) => readMatrixRowNumber(rowChild, "table", prop);

            const glowColor    = rcNode("rowGlowColor")   ?? "";
            const rowEvenBgFx = rcNode("rowEvenBg")      ?? "";
            const rowOddBgFx  = rcNode("rowOddBg")       ?? "";
            const gridlineHFx = rcNode("gridlineHColor") ?? "";
            const gridlineVFx = rcNode("gridlineVColor") ?? "";
            const catColor   = rcNode("categoryColor")   ?? "";
            const catBgColor = rcNode("categoryBgColor") ?? "";
            const valColor   = rcNode("valuesColor")     ?? "";
            const valBgColor = rcNode("valuesBgColor")   ?? "";
            const gBarFx     = rcNode("barColor")        ?? "";
            const gTrackFx   = rcNode("barTrackColor")   ?? "";
            const gIndFx     = rcNode("indColor")        ?? "";
            const gBarMaxFx  = rnNode("barMaxValue");

            const barFxBySlot    = Array.from({ length: 10 }, (_, k) => rcNode(`barColor${k + 1}`)      || gBarFx);
            const trackFxBySlot  = Array.from({ length: 10 }, (_, k) => rcNode(`barTrackColor${k + 1}`) || gTrackFx);
            const indFxBySlot    = Array.from({ length: 10 }, (_, k) => rcNode(`indColor${k + 1}`)      || gIndFx);
            const textFxBySlot   = Array.from({ length: 10 }, (_, k) => rcNode(`valuesColor${k + 1}`)   || valColor);
            const bgFxBySlot     = Array.from({ length: 10 }, (_, k) => rcNode(`valuesBgColor${k + 1}`) || valBgColor);
            const barMaxFxBySlot = Array.from({ length: 10 }, (_, k): number | null => rnNode(`barMaxValue${k + 1}`) ?? gBarMaxFx);

            const values: TableRow["values"] = [];
            for (let ci = 0; ci < tableValIdxs.length; ci++) {
                const vIdx = tableValIdxs[ci];
                // Try row subtotal first (populated when capabilities declares rowSubtotals,
                // or when there is no column dimension).
                let val: number | string | Date | null = getAny(rowChild, vIdx);

                if (val == null && rowChild.children?.length) {
                    // Row subtotals disabled: sum leaf cells (category × date intersections)
                    let sum = 0, hasNum = false;
                    let firstNonNum: string | Date | null = null;
                    for (const colChild of rowChild.children) {
                        if (colChild.isSubtotal) continue;
                        const cellVal = getAny(colChild, vIdx);
                        if (cellVal == null) continue;
                        if (typeof cellVal === "number" && isFinite(cellVal)) {
                            sum += cellVal; hasNum = true;
                        } else if (firstNonNum == null) {
                            firstNonNum = cellVal instanceof Date ? cellVal : String(cellVal);
                        }
                    }
                    val = hasNum ? sum : firstNonNum;
                }

                values.push({
                    label:    valueSources[vIdx]?.displayName || "",
                    value:    val ?? "",
                    color:    barFxBySlot[ci]    || "",
                    trackFx:  trackFxBySlot[ci]  || "",
                    indFx:    indFxBySlot[ci]    || "",
                    textFx:   textFxBySlot[ci]   || "",
                    bgFx:     bgFxBySlot[ci]     || "",
                    barMaxFx: barMaxFxBySlot[ci] ?? null,
                });
            }

            // Blank-row filter — skip categories whose every tableValues measure is null/blank.
            // A row counts as "having data" if at least one bound value is a real number, a
            // non-empty string, or a Date. Numbers must be finite (NaN/Infinity = blank).
            // tableValIdxs.length === 0 means no tableValues bound at all → keep the row so
            // categories still render even when only the category column is bound.
            if (tableValIdxs.length > 0) {
                const hasAnyValue = values.some(v => {
                    const val = v.value;
                    if (val == null || val === "") return false;
                    if (typeof val === "number" && !isFinite(val)) return false;
                    return true;
                });
                if (!hasAnyValue) continue;
            }

            const sid = host.createSelectionIdBuilder()
                .withMatrixNode(rowChild, rowLevels)
                .createSelectionId();

            data.tableRows.push({
                category: catVal, values,
                glowColor, rowEvenBgFx, rowOddBgFx, gridlineHFx, gridlineVFx,
                catColor, catBgColor, valColor, valBgColor,
                selectionId: sid,
                matrixNode: rowChild,
            });
        }
    } else if (tableValIdxs.length > 0 && !mapped.tableCategory) {
        // Flat mode — no tableCategory bound, single row from grand total
        const values: TableRow["values"] = tableValIdxs.map(vIdx => ({
            label:    valueSources[vIdx]?.displayName || "",
            value:    getAny(grandTotal, scalarBase * numMeasures + vIdx) ?? "",
            color: "", trackFx: "", indFx: "", textFx: "", bgFx: "", barMaxFx: null,
        }));
        if (values.length > 0) {
            data.tableRows.push({
                category: "", values,
                glowColor: "", rowEvenBgFx: "", rowOddBgFx: "", gridlineHFx: "", gridlineVFx: "",
                catColor: "", catBgColor: "", valColor: "", valBgColor: "",
                selectionId: null as any,
            });
        }
    }

    // ── Line & bar chart (per lineChartXAxis date point) ─────────────────────
    const lineYIdxs = dedup(valMap.get("lineChartYAxis") || []);
    const barYIdxs  = dedup(valMap.get("barChartYAxis")  || []);

    // X-axis metadata from columns hierarchy level 0
    const xColMeta = colLevels[0]?.sources?.[0];
    const xSamples = (colsRoot?.children || []).slice(0, 20).map((c: any) => c.value);
    formats.lineChartXAxisType        = detectAxisType(xColMeta, xSamples);
    formats.lineChartXAxisFmt         = buildFormatter(xColMeta);
    formats.lineChartXAxisDisplayName = xColMeta?.displayName || "";
    formats.lineChartYSeries          = lineYIdxs.map(i => buildFormatter(valueSources[i]));
    formats.barChartYSeries           = barYIdxs.map(i => buildFormatter(valueSources[i]));

    // ── Chart series from colsRoot axis + grandTotal row ─────────────────────
    // In PBI matrix, measure values live on the ROW NODE keyed by:
    //   rowNode.values[colLeafIdx * numMeasures + measureIdx]
    // Column children of row nodes are navigation nodes only — they have no .values.
    // We read per-date aggregated Y values from the grandTotal row (which PBI has
    // already summed across all tableCategory rows) using colsRoot.children for the
    // date sequence and their position index as colLeafIdx.
    if ((lineYIdxs.length > 0 || barYIdxs.length > 0) && grandTotal) {
        // Blank-column filter — pre-scan: a date is kept only if at least ONE bound
        // line OR bar Y measure has a finite value at that column. Without this, dates
        // with all-null measures still emit X-axis ticks (rendering as floating labels
        // with no plotted point). Build once, share across line and bar series.
        const allYIdxs = [...lineYIdxs, ...barYIdxs];
        const validColIdxs = new Set<number>();
        allColChildren.forEach((colChild, ci) => {
            if (colChild.isSubtotal) return;
            if (colChild.value == null) return;
            for (const mIdx of allYIdxs) {
                const entry = grandTotal.values?.[ci * numMeasures + mIdx];
                if (entry == null) continue;
                const raw = (typeof entry === "object" && "value" in entry) ? entry.value : entry;
                const y = Number(raw);
                if (isFinite(y)) { validColIdxs.add(ci); break; }
            }
        });

        const buildSeries = (mIdxList: number[], target: TrendSeries[], namePrefix: string) => {
            for (let k = 0; k < mIdxList.length; k++) {
                const mIdx = mIdxList[k];
                const series: TrendSeries = {
                    name: valueSources[mIdx]?.displayName || `${namePrefix} ${k + 1}`,
                    points: [],
                };
                allColChildren.forEach((colChild, ci) => {
                    if (colChild.isSubtotal) return;  // skip column-subtotal leaf
                    if (!validColIdxs.has(ci)) return; // skip dates with no Y across any series
                    const xRaw = colChild.value;
                    if (xRaw == null) return;
                    const xNorm: string | Date = xRaw instanceof Date ? xRaw
                        : normalizeRolledUpText(xRaw);
                    // Read Y from the grand-total row at this column position
                    const valueKey = ci * numMeasures + mIdx;
                    const entry = grandTotal.values?.[valueKey];
                    if (entry == null) return;
                    const raw = (typeof entry === "object" && "value" in entry)
                        ? entry.value : entry;
                    const y = Number(raw);
                    if (!isFinite(y)) return;
                    const sid = host.createSelectionIdBuilder()
                        .withMatrixNode(colChild, colLevels)
                        .createSelectionId();
                    series.points.push({ x: xNorm, y, selectionId: sid });
                });
                if (series.points.length > 0) target.push(series);
            }
        };

        buildSeries(lineYIdxs, data.trendSeries, "Series");
        buildSeries(barYIdxs,  data.barSeries,   "Bar Series");
    }

    // Highlights — not yet implemented for matrix (Phase 4+)
    data.hasHighlights = false;

    return { data, mapped, formats };
}
