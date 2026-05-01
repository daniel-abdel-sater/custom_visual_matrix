import powerbi from "powerbi-visuals-api";
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import DataView = powerbi.DataView;
import ISelectionId = powerbi.visuals.ISelectionId;
import PrimitiveValue = powerbi.PrimitiveValue;

export interface BubblePoint {
    yCategory: string;
    plottedValue: string;
    legend: string | null;
    x: number;
    size: number;
    color: string | null;        // FX-resolved per-row color (when legend unbound)
    tooltipExtra: { displayName: string; value: PrimitiveValue }[];
    yIndex: number;              // index in distinct yCategory list
    plottedIndex: number;        // index in distinct plottedValue list
    bubbleId: string;
    selectionId: ISelectionId;             // bubble identity (yCat × plottedValue × legend)
    yCategorySelectionId: ISelectionId;    // category-only identity (lane)
}

export interface ParsedData {
    bubbles: BubblePoint[];
    yCategories: string[];
    plottedValues: string[];
    legendGroups: string[];                            // distinct legend values
    legendBubbleIds: Map<string, string[]>;            // legend group -> bubble ids
    laneBubbleIds: Map<string, string[]>;              // yCategory -> bubble ids
    bubbleById: Map<string, BubblePoint>;
    xMin: number | null;            // from xMin role measure (if bound)
    xMax: number | null;            // from xMax role measure (if bound)
    referenceLine: number | null;   // from referenceLine role measure (if bound)
    highlightedBubbleIds: Set<string>;
    hasHighlights: boolean;
    mappedFields: {
        yCategory: boolean;
        plottedValue: boolean;
        legend: boolean;
        xValue: boolean;
        xMin: boolean;
        xMax: boolean;
        size: boolean;
        referenceLine: boolean;
    };
    fieldDisplayNames: {
        yCategory: string;
        plottedValue: string;
        legend: string;
        xValue: string;
        size: string;
    };
}

const EMPTY: ParsedData = {
    bubbles: [],
    yCategories: [],
    plottedValues: [],
    legendGroups: [],
    legendBubbleIds: new Map(),
    laneBubbleIds: new Map(),
    bubbleById: new Map(),
    xMin: null, xMax: null, referenceLine: null,
    highlightedBubbleIds: new Set(),
    hasHighlights: false,
    mappedFields: {
        yCategory: false, plottedValue: false, legend: false,
        xValue: false, xMin: false, xMax: false, size: false, referenceLine: false
    },
    fieldDisplayNames: {
        yCategory: "Y category", plottedValue: "Plotted value",
        legend: "Legend", xValue: "X value", size: "Size"
    }
};

function strOr(v: PrimitiveValue, fallback: string): string {
    if (v == null) return fallback;
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    return String(v);
}

function numOr(v: PrimitiveValue, fallback: number): number {
    if (v == null) return fallback;
    const n = +v;
    return isFinite(n) ? n : fallback;
}

/** Strip Power BI's auto-aggregation prefixes from a column displayName so the
 *  visual's own surfaces (legend panel title, tooltip labels, axis title) read
 *  "Status" instead of "First Status" / "Sum of Variance_Days" / etc.
 *
 *  This is cosmetic — the field-well chrome is owned by PBI and still shows the
 *  prefix. Authors can clean that up by:
 *   1. Field-well dropdown → "Don't summarize", OR
 *   2. Wrap the column in a DAX measure (e.g., `StatusKey = SELECTEDVALUE(t[Status])`)
 *      and bind the measure instead.
 */
function stripAggPrefix(name: string): string {
    if (!name) return name;
    const m = name.match(/^(Sum of |Count of |Count \(Distinct\) of |Average of |Avg of |Min of |Minimum of |Max of |Maximum of |Median of |StDev of |Standard Deviation of |Variance of |First |Last )(.+)$/i);
    return m ? m[2] : name;
}

/** Diagnostic logger that pushes lines into a global ring buffer + console. */
const DBG_BUFFER: string[] = [];
const DBG_MAX = 80;
function dbg(msg: string): void {
    const ts = new Date().toISOString().slice(11, 23);
    const line = `[${ts}] ${msg}`;
    DBG_BUFFER.push(line);
    while (DBG_BUFFER.length > DBG_MAX) DBG_BUFFER.shift();
    try { console.log("[BubbleAxis]", msg); } catch (_) { /* noop */ }
}
export function getDebugLines(): string[] { return DBG_BUFFER.slice(); }

export function parseDataView(dv: DataView | undefined, host: IVisualHost): ParsedData {
    if (!dv?.categorical?.categories?.[0] || !dv.categorical.values) {
        dbg(`parseDataView: no dv or no categorical/categories/values — returning EMPTY`);
        return { ...EMPTY };
    }

    const cat = dv.categorical.categories[0];
    const valuesArr = dv.categorical.values;
    const groups = valuesArr.grouped();

    // === DIAGNOSTIC: log dataView shape ===
    dbg(`parseDataView: categories[0].displayName="${cat.source.displayName}" roles=${JSON.stringify(cat.source.roles ?? {})}`);
    dbg(`parseDataView: values.length=${valuesArr.length}, groups.length=${groups.length}`);
    valuesArr.forEach((col, i) => {
        dbg(`  values[${i}]: name="${col.source.displayName}" queryName="${col.source.queryName}" roles=${JSON.stringify(col.source.roles ?? {})} groupName="${(col.source as any).groupName ?? ""}"`);
    });
    groups.forEach((g, gi) => {
        dbg(`  group[${gi}]: name=${JSON.stringify(g.name)} values.length=${g.values.length}`);
        g.values.forEach((v, vi) => {
            dbg(`    grp[${gi}].values[${vi}]: name="${v.source.displayName}" roles=${JSON.stringify(v.source.roles ?? {})}`);
        });
    });
    if (dv.metadata?.columns) {
        dbg(`metadata.columns (${dv.metadata.columns.length} total):`);
        dv.metadata.columns.forEach((c, i) => {
            dbg(`  meta[${i}]: name="${c.displayName}" roles=${JSON.stringify(c.roles ?? {})} isMeasure=${c.isMeasure}`);
        });
    }

    // discover which roles are bound by inspecting columns
    const mappedFields = { ...EMPTY.mappedFields };
    if (cat.source.roles?.["yCategory"]) mappedFields.yCategory = true;

    let plottedRoleBound = false;
    let xValueRoleBound = false;
    let xMinRoleBound = false;
    let xMaxRoleBound = false;
    let sizeRoleBound = false;
    let legendRoleBound = false;
    let referenceLineRoleBound = false;

    if (groups.length > 0) {
        // when group.by:plottedValue is bound, groups[0].name exists and is the plotted-value
        if (groups[0].name !== undefined) plottedRoleBound = true;
    }
    for (const col of valuesArr) {
        if (col.source.roles?.["xValue"])        xValueRoleBound = true;
        if (col.source.roles?.["xMin"])          xMinRoleBound = true;
        if (col.source.roles?.["xMax"])          xMaxRoleBound = true;
        if (col.source.roles?.["size"])          sizeRoleBound = true;
        if (col.source.roles?.["legend"])        legendRoleBound = true;
        if (col.source.roles?.["referenceLine"]) referenceLineRoleBound = true;
    }

    mappedFields.plottedValue = plottedRoleBound;
    mappedFields.xValue = xValueRoleBound;
    mappedFields.xMin = xMinRoleBound;
    mappedFields.xMax = xMaxRoleBound;
    mappedFields.size = sizeRoleBound;
    mappedFields.legend = legendRoleBound;
    mappedFields.referenceLine = referenceLineRoleBound;
    dbg(`mappedFields: yCat=${mappedFields.yCategory} plotted=${mappedFields.plottedValue} legend=${mappedFields.legend} x=${mappedFields.xValue} size=${mappedFields.size} xMin=${mappedFields.xMin} xMax=${mappedFields.xMax} ref=${mappedFields.referenceLine}`);

    // pick a sample column for each role from the FIRST group (column index is consistent across groups)
    const firstGrp = groups[0];
    const xValueColIdx = firstGrp?.values.findIndex(v => v.source.roles?.["xValue"]) ?? -1;
    const sizeColIdx   = firstGrp?.values.findIndex(v => v.source.roles?.["size"])   ?? -1;
    const legendColIdx = firstGrp?.values.findIndex(v => v.source.roles?.["legend"]) ?? -1;
    const xMinColIdx     = firstGrp?.values.findIndex(v => v.source.roles?.["xMin"])          ?? -1;
    const xMaxColIdx     = firstGrp?.values.findIndex(v => v.source.roles?.["xMax"])          ?? -1;
    const refLineColIdx  = firstGrp?.values.findIndex(v => v.source.roles?.["referenceLine"]) ?? -1;
    const tooltipColIdxs: number[] = [];
    firstGrp?.values.forEach((v, idx) => { if (v.source.roles?.["tooltips"]) tooltipColIdxs.push(idx); });
    dbg(`column indices in firstGrp: xValue=${xValueColIdx} size=${sizeColIdx} legend=${legendColIdx} xMin=${xMinColIdx} xMax=${xMaxColIdx} tooltips=[${tooltipColIdxs.join(",")}]`);

    // highlight detection
    let hasHighlights = false;
    const colsWithHighlights: powerbi.DataViewValueColumn[] = [];
    for (const col of valuesArr) {
        if (col.highlights) { hasHighlights = true; colsWithHighlights.push(col); }
    }

    // xMin / xMax — these are constant measures (same value for every row); read from any group/row
    let xMinValue: number | null = null;
    let xMaxValue: number | null = null;
    if (xMinColIdx >= 0) {
        for (const grp of groups) {
            const vc = grp.values[xMinColIdx];
            for (const v of vc.values) {
                if (v != null) { xMinValue = numOr(v, NaN); if (isFinite(xMinValue)) break; }
            }
            if (xMinValue != null && isFinite(xMinValue)) break;
        }
    }
    if (xMaxColIdx >= 0) {
        for (const grp of groups) {
            const vc = grp.values[xMaxColIdx];
            for (const v of vc.values) {
                if (v != null) { xMaxValue = numOr(v, NaN); if (isFinite(xMaxValue)) break; }
            }
            if (xMaxValue != null && isFinite(xMaxValue)) break;
        }
    }

    let referenceLineValue: number | null = null;
    if (refLineColIdx >= 0) {
        for (const grp of groups) {
            const vc = grp.values[refLineColIdx];
            for (const v of vc.values) {
                if (v != null) { referenceLineValue = numOr(v, NaN); if (isFinite(referenceLineValue)) break; }
            }
            if (referenceLineValue != null && isFinite(referenceLineValue)) break;
        }
    }

    // build bubbles
    const yCatCol = cat;
    const yCategoriesDistinct: string[] = [];
    const seenYCat = new Set<string>();
    const plottedValuesDistinct: string[] = [];
    const seenPlotted = new Set<string>();

    const bubbles: BubblePoint[] = [];
    const bubbleById = new Map<string, BubblePoint>();
    const laneBubbleIds = new Map<string, string[]>();
    const legendBubbleIds = new Map<string, string[]>();
    const highlightedBubbleIds = new Set<string>();

    for (let i = 0; i < yCatCol.values.length; i++) {
        const yRaw = yCatCol.values[i];
        const yCategory = strOr(yRaw, "(blank)");
        if (!seenYCat.has(yCategory)) { seenYCat.add(yCategory); yCategoriesDistinct.push(yCategory); }
        const yIndex = yCategoriesDistinct.indexOf(yCategory);

        // category-only identity (for lane label drillthrough/click)
        const yCategorySelectionId = host.createSelectionIdBuilder()
            .withCategory(yCatCol, i)
            .createSelectionId();

        for (const grp of groups) {
            const plotted = strOr(grp.name as PrimitiveValue, "(blank)");
            if (!seenPlotted.has(plotted)) { seenPlotted.add(plotted); plottedValuesDistinct.push(plotted); }
            const plottedIndex = plottedValuesDistinct.indexOf(plotted);

            const xVal = xValueColIdx >= 0 ? grp.values[xValueColIdx].values[i] : null;
            if (xVal == null) continue;        // skip empty (yCat × plottedValue) cell
            const x = numOr(xVal, NaN);
            if (!isFinite(x)) continue;

            const size = sizeColIdx >= 0 ? numOr(grp.values[sizeColIdx].values[i], 1) : 1;
            const legendVal = legendColIdx >= 0 ? grp.values[legendColIdx].values[i] : null;
            const legend = legendVal != null ? strOr(legendVal, "(blank)") : null;

            // FX color (per parent §11.0d four-piece protocol).
            // ONLY applied when legend is unbound — when legend is bound, the legend slot color
            // is the source of truth and we must ignore any stale FX rule that PBI keeps evaluating
            // on bubbles.defaultColor (rule persists even when the picker UI is hidden).
            const fxColor: string | null = legendRoleBound
                ? null
                : ((cat.objects?.[i] as any)?.bubbles?.defaultColor?.solid?.color ?? null);

            // tooltips
            const tooltipExtra = tooltipColIdxs.map(idx => ({
                displayName: grp.values[idx].source.displayName,
                value: grp.values[idx].values[i]
            }));

            // bubble identity (per parent §5.1 multi-level)
            const selectionId = host.createSelectionIdBuilder()
                .withCategory(yCatCol, i)
                .withSeries(valuesArr, grp)
                .createSelectionId();

            const bubbleId = `b_${yIndex}_${plottedIndex}`;
            const bubble: BubblePoint = {
                yCategory, plottedValue: plotted, legend, x, size,
                color: fxColor, tooltipExtra,
                yIndex, plottedIndex, bubbleId,
                selectionId, yCategorySelectionId
            };
            bubbles.push(bubble);
            bubbleById.set(bubbleId, bubble);

            if (!laneBubbleIds.has(yCategory)) laneBubbleIds.set(yCategory, []);
            laneBubbleIds.get(yCategory)!.push(bubbleId);

            if (legend != null) {
                if (!legendBubbleIds.has(legend)) legendBubbleIds.set(legend, []);
                legendBubbleIds.get(legend)!.push(bubbleId);
            }

            // highlights — if any value column has a non-null highlights[i] for this group, treat as highlighted
            if (hasHighlights) {
                for (const col of colsWithHighlights) {
                    // highlights array is per-row in the categorical view
                    if (col.highlights && col.highlights[i] != null) {
                        // check if this column belongs to this group (same series identity)
                        // simpler: if any highlights[i] is non-null at row i, the row is highlighted
                        highlightedBubbleIds.add(bubbleId);
                        break;
                    }
                }
            }
        }
    }

    const legendGroupsList = Array.from(legendBubbleIds.keys()).sort();
    dbg(`built ${bubbles.length} bubbles, distinct legend values: [${legendGroupsList.join(", ")}]`);
    if (bubbles.length > 0 && bubbles.length <= 10) {
        for (const b of bubbles) {
            dbg(`  bubble id=${b.bubbleId} y=${b.yCategory} plotted=${b.plottedValue} legend=${b.legend} x=${b.x} size=${b.size}`);
        }
    } else if (bubbles.length > 10) {
        dbg(`  sample bubble[0]: y=${bubbles[0].yCategory} plotted=${bubbles[0].plottedValue} legend=${bubbles[0].legend} x=${bubbles[0].x}`);
        dbg(`  sample bubble[last]: y=${bubbles[bubbles.length-1].yCategory} plotted=${bubbles[bubbles.length-1].plottedValue} legend=${bubbles[bubbles.length-1].legend}`);
    }

    // field display names (for axis titles, tooltip labels)
    // Strip auto-aggregation prefixes so visual surfaces show "Status" instead of "First Status".
    const fieldDisplayNames = {
        yCategory: yCatCol.source.displayName ?? EMPTY.fieldDisplayNames.yCategory,
        plottedValue: groups[0]?.values[0]?.source.groupName as string ?? EMPTY.fieldDisplayNames.plottedValue,
        legend: legendColIdx >= 0 ? stripAggPrefix(firstGrp.values[legendColIdx].source.displayName) : EMPTY.fieldDisplayNames.legend,
        xValue: xValueColIdx >= 0 ? stripAggPrefix(firstGrp.values[xValueColIdx].source.displayName) : EMPTY.fieldDisplayNames.xValue,
        size: sizeColIdx >= 0 ? stripAggPrefix(firstGrp.values[sizeColIdx].source.displayName) : EMPTY.fieldDisplayNames.size
    };

    return {
        bubbles,
        yCategories: yCategoriesDistinct,
        plottedValues: plottedValuesDistinct,
        legendGroups: legendGroupsList,
        legendBubbleIds,
        laneBubbleIds,
        bubbleById,
        xMin: xMinValue,
        xMax: xMaxValue,
        referenceLine: referenceLineValue,
        highlightedBubbleIds,
        hasHighlights,
        mappedFields,
        fieldDisplayNames
    };
}

export function resolveXRange(parsed: ParsedData): { min: number; max: number } {
    if (parsed.xMin != null && parsed.xMax != null && isFinite(parsed.xMin) && isFinite(parsed.xMax) && parsed.xMin < parsed.xMax) {
        return { min: parsed.xMin, max: parsed.xMax };
    }
    const xs = parsed.bubbles.map(b => b.x).filter(v => isFinite(v));
    if (xs.length === 0) return { min: -100, max: 100 };
    let lo = xs[0], hi = xs[0];
    for (const v of xs) { if (v < lo) lo = v; if (v > hi) hi = v; }
    if (lo === hi) { lo -= 1; hi += 1; }
    const pad = (hi - lo) * 0.05;
    return { min: lo - pad, max: hi + pad };
}
