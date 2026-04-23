"use strict";

import powerbi from "powerbi-visuals-api";
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import ISelectionId = powerbi.visuals.ISelectionId;
import DataView = powerbi.DataView;
import { AxisType, detectAxisType, buildFormatter } from "./fieldTypes";

export interface IndicatorSlot {
    value: number;
    label: string;
    displayName: string;
}

export interface TableRow {
    category: string;
    icon: string;
    subText: string;
    values: { label: string; value: number | string; color: string }[];
    bgColor: string;
    textColor: string;
    selectionId: ISelectionId;
}

export interface TrendPoint { x: string | Date; y: number; selectionId: ISelectionId | null; }
export interface TrendSeries { name: string; points: TrendPoint[]; }

export interface SoloCardData {
    mainTitle: string;
    kpiValue: number | null;
    label1: string;
    label2: string;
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
    barLabel: string;
    indicators: IndicatorSlot[];
    identifier: string;
    headerTitle: string;
    forecastConfidence: string;
    status: string;
    lineChartTitle: string;
    trendSeries: TrendSeries[];
    tableRows: TableRow[];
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
    barLabel: boolean;
    indicatorValue: boolean;
    identifier: boolean;
    headerTitle: boolean;
    forecastConfidence: boolean;
    status: boolean;
    lineChartTitle: boolean;
    lineChartYAxis: boolean;
    lineChartXAxis: boolean;
    tableCategory: boolean;
    tableValues: boolean;
    tableIcons: boolean;
    subText: boolean;
    tableRowBgColor: boolean;
    tableRowTextColor: boolean;
    tooltipData: boolean;
}

// Per-role display formatters — resolved from each column's PBI format string
// at parse time and invoked by render code. Fallbacks preserve existing look
// when no format string is set (formatNumber K/M/B abbreviation).
export interface FieldFormats {
    kpiValue:           (v: any) => string;
    targetValue:        (v: any) => string;
    targetGoal:         (v: any) => string;
    indicators:         ((v: any) => string)[];
    lineChartYSeries:   ((v: any) => string)[];
    lineChartXAxisType: AxisType;
    lineChartXAxisFmt:  (v: any) => string;
    tableValueCols:     ((v: any) => string)[];
    tooltipData:        ((v: any) => string)[];
}

export function emptyFormats(): FieldFormats {
    const fallback = (v: any): string => (v == null ? "" : String(v));
    return {
        kpiValue: fallback, targetValue: fallback, targetGoal: fallback,
        indicators: [], lineChartYSeries: [],
        lineChartXAxisType: "text", lineChartXAxisFmt: fallback,
        tableValueCols: [], tooltipData: [],
    };
}

export function emptyMappedFields(): MappedFields {
    return {
        mainTitle: false, kpiValue: false, label1: false, label2: false,
        description: false, alertText: false, warningText: false,
        targetLabel: false, targetValue: false, targetGoal: false, barLabel: false,
        indicatorValue: false, identifier: false,
        headerTitle: false, forecastConfidence: false, status: false,
        lineChartTitle: false, lineChartYAxis: false, lineChartXAxis: false,
        tableCategory: false, tableValues: false, tableIcons: false,
        subText: false, tableRowBgColor: false, tableRowTextColor: false,
        tooltipData: false,
    };
}

export function emptyCardData(): SoloCardData {
    return {
        mainTitle: "", kpiValue: null, label1: "", label2: "",
        description: "", alertText: "", alertLines: [], alertCount: 0,
        warningText: "", warningLines: [], warningCount: 0,
        targetLabel: "", targetValue: null, targetGoal: null, barLabel: "",
        indicators: [], identifier: "", headerTitle: "",
        forecastConfidence: "", status: "", lineChartTitle: "",
        trendSeries: [], tableRows: [],
        selectionId: null, hasHighlights: false,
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
        kpiValue: 62,
        label1: "Label 1",
        label2: "Label 2",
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
        barLabel: "80 target",
        indicators: [
            { value: 5,   label: "Indicator 1", displayName: "Indicator 1" },
            { value: 12,  label: "Indicator 2", displayName: "Indicator 2" },
            { value: -3,  label: "Indicator 3", displayName: "Indicator 3" },
            { value: 8,   label: "Indicator 4", displayName: "Indicator 4" },
        ],
        identifier: "IDENTIFIER",
        headerTitle: "Header Title",
        forecastConfidence: "Medium",
        status: "On Track",
        lineChartTitle: "Line Chart Title",
        trendSeries: [{
            name: "Line Chart Y-Axis",
            points: dates.map((d, i) => ({ x: d, y: yVals[i], selectionId: null })),
        }],
        tableRows: [
            { category: "Row 1", icon: "TAG",  subText: "Sub text", values: [{ label: "Values 1", value: 128, color: "" }, { label: "Values 2", value: "72%", color: "" }, { label: "Values 3", value: "+5",  color: "" }], bgColor: "", textColor: "", selectionId: null as any },
            { category: "Row 2", icon: "DONE", subText: "Sub text", values: [{ label: "Values 1", value: 94,  color: "" }, { label: "Values 2", value: "61%", color: "" }, { label: "Values 3", value: "-2",  color: "" }], bgColor: "", textColor: "", selectionId: null as any },
            { category: "Row 3", icon: "RISK", subText: "Sub text", values: [{ label: "Values 1", value: 57,  color: "" }, { label: "Values 2", value: "43%", color: "" }, { label: "Values 3", value: "+8",  color: "" }], bgColor: "", textColor: "", selectionId: null as any },
        ],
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
const _rollupLogged = new Set<string>();
function normalizeRolledUpText(raw: any): string {
    const s = raw == null ? "" : String(raw).trim();
    if (!s) return "";
    if (s.indexOf(",") < 0 && s.indexOf(";") < 0 && s.indexOf("|") < 0) return s;
    const parts = s.split(/[,;|]\s*/).map(p => p.trim()).filter(p => p.length > 0);
    if (parts.length <= 1) return s;
    const allSame = parts.every(p => p === parts[0]);
    if (!allSame) return s;
    if (!_rollupLogged.has(s)) {
        _rollupLogged.add(s);
        console.log("[SC] rolled-up text normalized (bind from primary table to avoid):", s, "→", parts[0]);
    }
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
    data.kpiValue = aggNum(vArr, valMap.get("kpiValue"), rowCount);
    data.label1 = aggStr(vArr, valMap.get("label1"), rowCount);
    data.label2 = aggStr(vArr, valMap.get("label2"), rowCount);
    data.description = aggStr(vArr, valMap.get("description"), rowCount);
    data.alertText = aggStr(vArr, valMap.get("alertText"), rowCount);
    data.warningText = aggStr(vArr, valMap.get("warningText"), rowCount);
    data.targetLabel = aggStr(vArr, valMap.get("targetLabel"), rowCount);
    data.barLabel = aggStr(vArr, valMap.get("barLabel"), rowCount);
    data.identifier = aggStr(vArr, valMap.get("identifier"), rowCount);
    data.headerTitle = aggStr(vArr, valMap.get("headerTitle"), rowCount);
    data.forecastConfidence = aggStr(vArr, valMap.get("forecastConfidence"), rowCount);
    data.status = aggStr(vArr, valMap.get("status"), rowCount);
    data.lineChartTitle = aggStr(vArr, valMap.get("lineChartTitle"), rowCount);

    // Target
    data.targetValue = aggNum(vArr, valMap.get("targetValue"), rowCount);
    data.targetGoal = aggNum(vArr, valMap.get("targetGoal"), rowCount);

    // Alerts: split text by newlines, derive count (ProjectInfo pattern)
    // "" → no alerts shown. BLANK() → field unbound (alertText mapped=false)
    data.alertLines = data.alertText ? data.alertText.split(/\r?\n/).filter(l => l.trim()) : [];
    data.alertCount = data.alertLines.length;

    // Warnings: same pattern
    data.warningLines = data.warningText ? data.warningText.split(/\r?\n/).filter(l => l.trim()) : [];
    data.warningCount = data.warningLines.length;

    // Indicators (multi-measure, up to 4) — aggregate across rows, label from source.displayName
    const indValIdxs = valMap.get("indicatorValue") || [];
    for (let i = 0; i < indValIdxs.length && i < 4; i++) {
        const numVal = aggNum(vArr, [indValIdxs[i]], rowCount) ?? 0;
        data.indicators.push({
            value: numVal,
            label: vArr[indValIdxs[i]].source.displayName || `Indicator ${i + 1}`,
            displayName: vArr[indValIdxs[i]].source.displayName || `Indicator ${i + 1}`,
        });
    }

    // Trend data (lineChartXAxis × lineChartYAxis)
    // Aggregate per unique x-value to handle cross-join with tableCategory (CLAUDE.md §2.3)
    const xIdxs = catMap.get("lineChartXAxis");
    const yIdxs = valMap.get("lineChartYAxis") || [];
    if (xIdxs && xIdxs.length > 0 && yIdxs.length > 0) {
        for (const yIdx of yIdxs) {
            const series: TrendSeries = {
                name: vArr[yIdx].source.displayName || "Series",
                points: [],
            };
            const xAgg = new Map<string, { x: string | Date; sum: number; count: number; firstRow: number }>();
            for (let i = 0; i < rowCount; i++) {
                const xRaw = cats[xIdxs[0]].values[i];
                const yVal = vArr[yIdx].values[i];
                if (xRaw == null || yVal == null) continue;
                const xNorm: string | Date = xRaw instanceof Date ? xRaw : normalizeRolledUpText(xRaw);
                if (xNorm === "") continue;
                const xKey = xNorm instanceof Date ? xNorm.getTime().toString() : xNorm;
                if (!xAgg.has(xKey)) {
                    xAgg.set(xKey, { x: xNorm, sum: 0, count: 0, firstRow: i });
                }
                const agg = xAgg.get(xKey)!;
                agg.sum += Number(yVal);
                agg.count++;
            }
            for (const agg of xAgg.values()) {
                const sid = host.createSelectionIdBuilder()
                    .withCategory(cats[xIdxs[0]], agg.firstRow)
                    .createSelectionId();
                series.points.push({ x: agg.x, y: agg.sum, selectionId: sid });
            }
            if (series.points.length > 0) data.trendSeries.push(series);
        }
    }

    // Table data (tableCategory × tableValues)
    const tableCatIdxs = catMap.get("tableCategory");
    const tableValIdxs = valMap.get("tableValues") || [];
    const tableIconIdxs = catMap.get("tableIcons");
    const subTextIdxs = catMap.get("subText");
    const rowBgIdxs = catMap.get("tableRowBgColor");
    const rowTxtIdxs = catMap.get("tableRowTextColor");

    // ── Field format detection — resolve each bound measure's PBI format string
    // into a display formatter; detect x-axis type (date/number/text) via 3-tier cascade.
    const pickSrc = (idxArr: number[] | undefined): powerbi.DataViewMetadataColumn | undefined =>
        (idxArr && idxArr.length > 0) ? vArr[idxArr[0]].source : undefined;
    formats.kpiValue       = buildFormatter(pickSrc(valMap.get("kpiValue")));
    formats.targetValue    = buildFormatter(pickSrc(valMap.get("targetValue")));
    formats.targetGoal     = buildFormatter(pickSrc(valMap.get("targetGoal")));
    formats.indicators     = (valMap.get("indicatorValue") || []).map(i => buildFormatter(vArr[i].source));
    formats.lineChartYSeries = (valMap.get("lineChartYAxis") || []).map(i => buildFormatter(vArr[i].source));
    formats.tableValueCols = tableValIdxs.map(i => buildFormatter(vArr[i].source));
    formats.tooltipData    = (valMap.get("tooltipData") || []).map(i => buildFormatter(vArr[i].source));

    const xColMeta = (xIdxs && xIdxs.length > 0) ? cats[xIdxs[0]].source : undefined;
    const xSamples = (xIdxs && xIdxs.length > 0) ? (cats[xIdxs[0]].values as any[]).slice(0, 20) : [];
    formats.lineChartXAxisType = detectAxisType(xColMeta, xSamples);
    formats.lineChartXAxisFmt  = buildFormatter(xColMeta);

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

            const values: { label: string; value: number | string; color: string }[] = [];
            for (const vIdx of tableValIdxs) {
                let sum = 0, count = 0, firstText = "";
                for (const ri of rowIdxs) {
                    const v = vArr[vIdx].values[ri];
                    if (v == null) continue;
                    if (typeof v === "number" && isFinite(v)) { sum += v; count++; }
                    else if (!firstText) { firstText = String(v); }
                }
                values.push({
                    label: vArr[vIdx].source.displayName || "",
                    value: count > 0 ? sum : (firstText || ""),
                    color: "",
                });
            }

            const sid = host.createSelectionIdBuilder()
                .withCategory(cats[tableCatIdxs[0]], firstRow)
                .createSelectionId();

            data.tableRows.push({
                category: catVal,
                icon: tableIconIdxs ? catStr(cats, tableIconIdxs, firstRow) : "",
                subText: subTextIdxs ? catStr(cats, subTextIdxs, firstRow) : "",
                values,
                bgColor: rowBgIdxs ? catStr(cats, rowBgIdxs, firstRow) : "",
                textColor: rowTxtIdxs ? catStr(cats, rowTxtIdxs, firstRow) : "",
                selectionId: sid,
            });
        }
    } else if (tableValIdxs.length > 0) {
        // Flat mode: one row per bound measure, aggregated across all cross-join rows
        for (const vIdx of tableValIdxs) {
            const numVal = aggNum(vArr, [vIdx], rowCount);
            const strVal = numVal != null ? numVal : aggStr(vArr, [vIdx], rowCount);
            data.tableRows.push({
                category: vArr[vIdx].source.displayName || "",
                icon: "",
                subText: "",
                values: [{
                    label: vArr[vIdx].source.displayName || "",
                    value: strVal != null ? strVal : "",
                    color: "",
                }],
                bgColor: "",
                textColor: "",
                selectionId: data.selectionId!,
            });
        }
    }

    // Highlights
    data.hasHighlights = vArr.some(v => v.highlights != null);

    return { data, mapped, formats };
}
