"use strict";

import powerbi from "powerbi-visuals-api";
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import ISelectionId = powerbi.visuals.ISelectionId;
import DataView = powerbi.DataView;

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

export interface TrendPoint { x: string | Date; y: number; }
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

function firstStr(vals: powerbi.DataViewValueColumn[], idxArr: number[] | undefined, row: number): string {
    if (!idxArr || idxArr.length === 0) return "";
    const v = vals[idxArr[0]].values[row];
    if (v == null) return "";
    if (v instanceof Date) {
        const M = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
        return `${M[v.getMonth()]} ${String(v.getDate()).padStart(2,"0")}, ${v.getFullYear()}`;
    }
    return String(v);
}

function firstNum(vals: powerbi.DataViewValueColumn[], idxArr: number[] | undefined, row: number): number | null {
    if (!idxArr || idxArr.length === 0) return null;
    const v = vals[idxArr[0]].values[row];
    return v != null ? Number(v) : null;
}

function catStr(cats: powerbi.DataViewCategoryColumn[], idxArr: number[] | undefined, row: number): string {
    if (!idxArr || idxArr.length === 0) return "";
    const v = cats[idxArr[0]].values[row];
    if (v == null) return "";
    if (v instanceof Date) {
        const M = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
        return `${M[v.getMonth()]} ${String(v.getDate()).padStart(2,"0")}, ${v.getFullYear()}`;
    }
    return String(v);
}

export function parseData(dv: DataView, host: IVisualHost): { data: SoloCardData; mapped: MappedFields } {
    const mapped = emptyMappedFields();
    const data = emptyCardData();

    const cat = dv.categorical;
    if (!cat) return { data, mapped };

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

    if (rowCount === 0) return { data, mapped };

    // Selection ID from first row
    if (cats.length > 0) {
        data.selectionId = host.createSelectionIdBuilder()
            .withCategory(cats[0], 0)
            .createSelectionId();
    }

    // Read scalar measures from first row (aggregate across rows if cross-joined)
    const vArr = vals as powerbi.DataViewValueColumn[];
    data.mainTitle = firstStr(vArr, valMap.get("mainTitle"), 0);
    data.kpiValue = firstNum(vArr, valMap.get("kpiValue"), 0);
    data.label1 = firstStr(vArr, valMap.get("label1"), 0);
    data.label2 = firstStr(vArr, valMap.get("label2"), 0);
    data.description = firstStr(vArr, valMap.get("description"), 0);
    data.alertText = firstStr(vArr, valMap.get("alertText"), 0);
    data.warningText = firstStr(vArr, valMap.get("warningText"), 0);
    data.targetLabel = firstStr(vArr, valMap.get("targetLabel"), 0);
    data.barLabel = firstStr(vArr, valMap.get("barLabel"), 0);
    data.identifier = firstStr(vArr, valMap.get("identifier"), 0);
    data.headerTitle = firstStr(vArr, valMap.get("headerTitle"), 0);
    data.forecastConfidence = firstStr(vArr, valMap.get("forecastConfidence"), 0);
    data.status = firstStr(vArr, valMap.get("status"), 0);
    data.lineChartTitle = firstStr(vArr, valMap.get("lineChartTitle"), 0);

    // Target
    data.targetValue = firstNum(vArr, valMap.get("targetValue"), 0);
    data.targetGoal = firstNum(vArr, valMap.get("targetGoal"), 0);

    // Alerts: split text by newlines, derive count (ProjectInfo pattern)
    // "" → no alerts shown. BLANK() → field unbound (alertText mapped=false)
    data.alertLines = data.alertText ? data.alertText.split(/\r?\n/).filter(l => l.trim()) : [];
    data.alertCount = data.alertLines.length;

    // Warnings: same pattern
    data.warningLines = data.warningText ? data.warningText.split(/\r?\n/).filter(l => l.trim()) : [];
    data.warningCount = data.warningLines.length;

    // Indicators (multi-measure, up to 4) — label from source.displayName
    const indValIdxs = valMap.get("indicatorValue") || [];
    for (let i = 0; i < indValIdxs.length && i < 4; i++) {
        const v = vArr[indValIdxs[i]].values[0];
        const numVal = v != null ? Number(v) : 0;
        data.indicators.push({
            value: numVal,
            label: vArr[indValIdxs[i]].source.displayName || `Indicator ${i + 1}`,
            displayName: vArr[indValIdxs[i]].source.displayName || `Indicator ${i + 1}`,
        });
    }

    // Trend data (lineChartXAxis × lineChartYAxis)
    const xIdxs = catMap.get("lineChartXAxis");
    const yIdxs = valMap.get("lineChartYAxis") || [];
    if (xIdxs && xIdxs.length > 0 && yIdxs.length > 0) {
        for (const yIdx of yIdxs) {
            const series: TrendSeries = {
                name: vArr[yIdx].source.displayName || "Series",
                points: [],
            };
            for (let i = 0; i < rowCount; i++) {
                const xVal = cats[xIdxs[0]].values[i];
                const yVal = vArr[yIdx].values[i];
                if (xVal != null && yVal != null) {
                    series.points.push({
                        x: xVal instanceof Date ? xVal : String(xVal),
                        y: Number(yVal),
                    });
                }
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

    if (tableCatIdxs && tableCatIdxs.length > 0) {
        // Grouped mode: one row per distinct tableCategory value
        const seen = new Map<string, number>();
        for (let i = 0; i < rowCount; i++) {
            const catVal = catStr(cats, tableCatIdxs, i);
            if (!catVal || seen.has(catVal)) continue;
            seen.set(catVal, i);

            const values: { label: string; value: number | string; color: string }[] = [];
            for (const vIdx of tableValIdxs) {
                const v = vArr[vIdx].values[i];
                values.push({
                    label: vArr[vIdx].source.displayName || "",
                    value: v != null ? (typeof v === "number" ? v : String(v)) : "",
                    color: "",
                });
            }

            const sid = host.createSelectionIdBuilder()
                .withCategory(cats[tableCatIdxs[0]], i)
                .createSelectionId();

            data.tableRows.push({
                category: catVal,
                icon: tableIconIdxs ? catStr(cats, tableIconIdxs, i) : "",
                subText: subTextIdxs ? catStr(cats, subTextIdxs, i) : "",
                values,
                bgColor: rowBgIdxs ? catStr(cats, rowBgIdxs, i) : "",
                textColor: rowTxtIdxs ? catStr(cats, rowTxtIdxs, i) : "",
                selectionId: sid,
            });
        }
    } else if (tableValIdxs.length > 0) {
        // Flat mode: one row per bound measure
        for (const vIdx of tableValIdxs) {
            const v = vArr[vIdx].values[0];
            data.tableRows.push({
                category: vArr[vIdx].source.displayName || "",
                icon: "",
                subText: "",
                values: [{
                    label: vArr[vIdx].source.displayName || "",
                    value: v != null ? (typeof v === "number" ? v : String(v)) : "",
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

    return { data, mapped };
}
