import powerbi from "powerbi-visuals-api";
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import DataView = powerbi.DataView;
import ISelectionId = powerbi.visuals.ISelectionId;
import PrimitiveValue = powerbi.PrimitiveValue;
import DataViewMatrixNode = powerbi.DataViewMatrixNode;
import { DEBUG } from "./debug";

export interface BubblePoint {
    yCategory: string;
    plottedValue: string;
    legend: string | null;
    x: number;
    size: number;
    color: string | null;        // FX-resolved per-row color (when legend unbound)
    tooltipExtra: { displayName: string; value: PrimitiveValue; format?: string }[];
    yIndex: number;
    plottedIndex: number;
    bubbleId: string;
    selectionId: ISelectionId;             // full leaf identity (yCat × plottedValue × legend)
    yCategorySelectionId: ISelectionId;    // yCategory-only identity (lane)
}

export interface ParsedData {
    bubbles: BubblePoint[];
    yCategories: string[];
    plottedValues: string[];
    legendGroups: string[];
    legendBubbleIds: Map<string, string[]>;
    laneBubbleIds: Map<string, string[]>;
    bubbleById: Map<string, BubblePoint>;
    xMin: number | null;
    xMax: number | null;
    referenceLine: number | null;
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
    /** Format strings captured from column metadata. Drives valueFormatter so
     *  tick labels + tooltip rows honor the data model's currency / percent /
     *  date / decimal-precision settings. Empty string when not bound. */
    formats: {
        xValue: string;
        size: string;
        xMin: string;
        xMax: string;
        referenceLine: string;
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
    },
    formats: {
        xValue: "", size: "", xMin: "", xMax: "", referenceLine: ""
    }
};

function strOr(v: PrimitiveValue, fallback: string): string {
    if (v == null) return fallback;
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    return String(v);
}

function numOr(v: PrimitiveValue | undefined | null, fallback: number): number {
    if (v == null) return fallback;
    const n = +v;
    return isFinite(n) ? n : fallback;
}

/** Diagnostic logger — no-op when DEBUG is off (release builds).
 *  When DEBUG is on, pushes into a ring buffer for the in-visual overlay
 *  AND logs to the browser console. */
const DBG_BUFFER: string[] = [];
const DBG_MAX = 80;
function dbg(msg: string): void {
    if (!DEBUG) return;
    const ts = new Date().toISOString().slice(11, 23);
    const line = `[${ts}] ${msg}`;
    DBG_BUFFER.push(line);
    while (DBG_BUFFER.length > DBG_MAX) DBG_BUFFER.shift();
    try { console.log("[BubbleAxis]", msg); } catch (_) { /* noop */ }
}
export function getDebugLines(): string[] { return DBG_BUFFER.slice(); }

/**
 * Parse matrix dataview into a flat list of bubbles.
 *
 * Mapping shape (from capabilities.json):
 *   matrix.rows.select   = [yCategory, plottedValue, legend]   (all Grouping; legend optional)
 *   matrix.values.select = [xValue, size, xMin, xMax, referenceLine, tooltips*]
 *
 * Hierarchy: root → yCategory[] → plottedValue[] → (legend[])? → values
 *   - With legend bound:   3-level tree, leaves at level 2 have measure values
 *   - Without legend:      2-level tree, leaves at level 1 have measure values
 *
 * Selection identity per node uses host.createSelectionIdBuilder().withMatrixNode(node, rowLevels)
 * chained from root path → current node. Each chain depth produces a different
 * filter scope:
 *   - yCategory only       → lane drillthrough (filters by yCategory only)
 *   - + plottedValue       → bubble drillthrough (yCat × plotted)
 *   - + legend (full leaf) → bubble drillthrough (yCat × plotted × legend)
 */
export function parseDataView(dv: DataView | undefined, host: IVisualHost): ParsedData {
    const matrix = dv?.matrix;
    if (!matrix?.rows?.root?.children?.length) {
        dbg("parseDataView: no matrix or empty root.children — returning EMPTY");
        return { ...EMPTY };
    }

    const rowsLevels = matrix.rows.levels ?? [];
    const valueSources = matrix.valueSources ?? [];

    // ---------- Detect role ↔ level / valueSource indices ----------
    let yCategoryLevelIdx = -1;
    let plottedLevelIdx = -1;
    let legendLevelIdx = -1;
    rowsLevels.forEach((level, idx) => {
        for (const s of (level.sources ?? [])) {
            if (s.roles?.["yCategory"])    yCategoryLevelIdx = idx;
            if (s.roles?.["plottedValue"]) plottedLevelIdx   = idx;
            if (s.roles?.["legend"])       legendLevelIdx    = idx;
        }
    });

    let xValueIdx = -1, sizeIdx = -1, xMinIdx = -1, xMaxIdx = -1, refLineIdx = -1;
    const tooltipIdxs: number[] = [];
    valueSources.forEach((src, idx) => {
        if (src.roles?.["xValue"])        xValueIdx  = idx;
        if (src.roles?.["size"])          sizeIdx    = idx;
        if (src.roles?.["xMin"])          xMinIdx    = idx;
        if (src.roles?.["xMax"])          xMaxIdx    = idx;
        if (src.roles?.["referenceLine"]) refLineIdx = idx;
        if (src.roles?.["tooltips"])      tooltipIdxs.push(idx);
    });

    const mappedFields = {
        yCategory:     yCategoryLevelIdx >= 0,
        plottedValue:  plottedLevelIdx   >= 0,
        legend:        legendLevelIdx    >= 0,
        xValue:        xValueIdx         >= 0,
        size:          sizeIdx           >= 0,
        xMin:          xMinIdx           >= 0,
        xMax:          xMaxIdx           >= 0,
        referenceLine: refLineIdx        >= 0
    };
    dbg(`mappedFields: yCat=${mappedFields.yCategory} plotted=${mappedFields.plottedValue} legend=${mappedFields.legend} x=${mappedFields.xValue} size=${mappedFields.size} xMin=${mappedFields.xMin} xMax=${mappedFields.xMax} ref=${mappedFields.referenceLine}`);
    dbg(`rowsLevels.length=${rowsLevels.length} valueSources.length=${valueSources.length} root.children=${matrix.rows.root.children.length}`);

    // ---------- Build identity helper ----------
    const legendBound = mappedFields.legend;
    const buildIdentity = (path: DataViewMatrixNode[]): ISelectionId => {
        let builder = host.createSelectionIdBuilder();
        for (const node of path) {
            builder = builder.withMatrixNode(node as any, rowsLevels);
        }
        return builder.createSelectionId();
    };

    // ---------- Walk tree, flatten leaves ----------
    const bubbles: BubblePoint[] = [];
    const bubbleById = new Map<string, BubblePoint>();
    const laneBubbleIds = new Map<string, string[]>();
    const legendBubbleIds = new Map<string, string[]>();
    const highlightedBubbleIds = new Set<string>();
    const yCategoriesDistinct: string[] = [];
    const plottedValuesDistinct: string[] = [];
    const seenYCat = new Set<string>();
    const seenPlotted = new Set<string>();
    let xMinValue: number | null = null;
    let xMaxValue: number | null = null;
    let refLineValue: number | null = null;
    let hasHighlights = false;

    /**
     * Read a measure's value from a node's values map. PBI keys this map by
     * stringified value-source index. Returns null if missing.
     */
    const readMeasure = (node: DataViewMatrixNode, idx: number): PrimitiveValue | null => {
        if (idx < 0) return null;
        const vals = (node as any).values as Record<string, { value: PrimitiveValue; highlight?: PrimitiveValue }> | undefined;
        if (!vals) return null;
        return vals[String(idx)]?.value ?? null;
    };
    const readHighlight = (node: DataViewMatrixNode, idx: number): boolean => {
        if (idx < 0) return false;
        const vals = (node as any).values as Record<string, { value: PrimitiveValue; highlight?: PrimitiveValue }> | undefined;
        if (!vals) return false;
        const v = vals[String(idx)];
        return v != null && v.highlight !== undefined;
    };

    /** Process a leaf node — extract measures, build identity, push bubble. */
    const processLeaf = (
        leafNode: DataViewMatrixNode,
        path: DataViewMatrixNode[],
        yCategory: string, yIndex: number,
        plotted: string, plottedIndex: number,
        legend: string | null,
        yCategorySelectionId: ISelectionId
    ) => {
        const xRaw = readMeasure(leafNode, xValueIdx);
        const x = numOr(xRaw, NaN);
        if (!isFinite(x)) return;     // skip empty cells
        const size = sizeIdx >= 0 ? numOr(readMeasure(leafNode, sizeIdx), 1) : 1;

        // Capture constant measures from the first valid leaf
        if (xMinValue == null && xMinIdx >= 0) {
            const v = numOr(readMeasure(leafNode, xMinIdx), NaN);
            if (isFinite(v)) xMinValue = v;
        }
        if (xMaxValue == null && xMaxIdx >= 0) {
            const v = numOr(readMeasure(leafNode, xMaxIdx), NaN);
            if (isFinite(v)) xMaxValue = v;
        }
        if (refLineValue == null && refLineIdx >= 0) {
            const v = numOr(readMeasure(leafNode, refLineIdx), NaN);
            if (isFinite(v)) refLineValue = v;
        }

        // Tooltips — capture format string per source so each row can be rendered
        // through valueFormatter at hover time
        const tooltipExtra = tooltipIdxs.map(idx => ({
            displayName: valueSources[idx].displayName,
            value: readMeasure(leafNode, idx),
            format: valueSources[idx].format
        }));

        // FX color (only when legend unbound — when legend is bound, slot color owns it)
        const fxColor: string | null = !legendBound
            ? ((leafNode as any).objects?.bubbles?.defaultColor?.solid?.color ?? null)
            : null;

        // Highlight detection: if any measure on this leaf has a `highlight` field, the row is highlighted
        if (readHighlight(leafNode, xValueIdx) || readHighlight(leafNode, sizeIdx)) {
            hasHighlights = true;
        }

        // Build leaf identity from full path (root → ... → leaf)
        const selectionId = buildIdentity(path);

        const bubbleId = legend != null
            ? `b_${yIndex}_${plottedIndex}_${legend}`
            : `b_${yIndex}_${plottedIndex}`;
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
        if (readHighlight(leafNode, xValueIdx) || readHighlight(leafNode, sizeIdx)) {
            highlightedBubbleIds.add(bubbleId);
        }
    };

    for (const yCatNode of matrix.rows.root.children) {
        const yCategory = strOr(yCatNode.value as PrimitiveValue, "(blank)");
        if (!seenYCat.has(yCategory)) { seenYCat.add(yCategory); yCategoriesDistinct.push(yCategory); }
        const yIndex = yCategoriesDistinct.indexOf(yCategory);
        const yCategorySelectionId = buildIdentity([yCatNode]);

        const plottedChildren = yCatNode.children ?? [];

        // Edge case: yCategory is the only level — yCatNode is the leaf
        if (plottedChildren.length === 0) {
            const plotted = "(all)";
            if (!seenPlotted.has(plotted)) { seenPlotted.add(plotted); plottedValuesDistinct.push(plotted); }
            const plottedIndex = plottedValuesDistinct.indexOf(plotted);
            processLeaf(
                yCatNode, [yCatNode],
                yCategory, yIndex,
                plotted, plottedIndex,
                null,
                yCategorySelectionId
            );
            continue;
        }

        for (const plottedNode of plottedChildren) {
            const plotted = strOr(plottedNode.value as PrimitiveValue, "(blank)");
            if (!seenPlotted.has(plotted)) { seenPlotted.add(plotted); plottedValuesDistinct.push(plotted); }
            const plottedIndex = plottedValuesDistinct.indexOf(plotted);

            const legendChildren = plottedNode.children ?? [];

            if (legendChildren.length > 0) {
                // 3-level: yCat → plotted → legend (leaves)
                for (const legendNode of legendChildren) {
                    const legend = strOr(legendNode.value as PrimitiveValue, "(blank)");
                    processLeaf(
                        legendNode, [yCatNode, plottedNode, legendNode],
                        yCategory, yIndex,
                        plotted, plottedIndex,
                        legend,
                        yCategorySelectionId
                    );
                }
            } else {
                // 2-level: yCat → plotted (leaves), no legend
                processLeaf(
                    plottedNode, [yCatNode, plottedNode],
                    yCategory, yIndex,
                    plotted, plottedIndex,
                    null,
                    yCategorySelectionId
                );
            }
        }
    }

    const legendGroupsList = Array.from(legendBubbleIds.keys()).sort();
    dbg(`built ${bubbles.length} bubbles. legendGroups=[${legendGroupsList.join(", ")}] yCats=${yCategoriesDistinct.length} plotted=${plottedValuesDistinct.length}`);
    if (bubbles.length > 0 && bubbles.length <= 10) {
        for (const b of bubbles) {
            dbg(`  bubble id=${b.bubbleId} y=${b.yCategory} plotted=${b.plottedValue} legend=${b.legend} x=${b.x} size=${b.size}`);
        }
    } else if (bubbles.length > 10) {
        dbg(`  sample[0]: y=${bubbles[0].yCategory} plotted=${bubbles[0].plottedValue} legend=${bubbles[0].legend} x=${bubbles[0].x}`);
    }

    // Field display names — read from level / value sources. No aggregation prefix to strip
    // since matrix mapping uses Grouping kind for all categorical fields (no auto-aggregation).
    const ycSrc = yCategoryLevelIdx >= 0 ? rowsLevels[yCategoryLevelIdx]?.sources?.[0] : undefined;
    const pvSrc = plottedLevelIdx   >= 0 ? rowsLevels[plottedLevelIdx]?.sources?.[0]   : undefined;
    const lgSrc = legendLevelIdx    >= 0 ? rowsLevels[legendLevelIdx]?.sources?.[0]    : undefined;
    const xvSrc = xValueIdx         >= 0 ? valueSources[xValueIdx]                     : undefined;
    const szSrc = sizeIdx           >= 0 ? valueSources[sizeIdx]                       : undefined;

    const fieldDisplayNames = {
        yCategory:    ycSrc?.displayName ?? EMPTY.fieldDisplayNames.yCategory,
        plottedValue: pvSrc?.displayName ?? EMPTY.fieldDisplayNames.plottedValue,
        legend:       lgSrc?.displayName ?? EMPTY.fieldDisplayNames.legend,
        xValue:       xvSrc?.displayName ?? EMPTY.fieldDisplayNames.xValue,
        size:         szSrc?.displayName ?? EMPTY.fieldDisplayNames.size
    };

    // Format strings from column metadata — drives valueFormatter at render sites
    // (X-axis tick labels + tooltip rows) so model contracts ($, %, dates, decimal
    // precision) are honored end-to-end.
    const formats = {
        xValue:        xvSrc?.format ?? "",
        size:          szSrc?.format ?? "",
        xMin:          xMinIdx    >= 0 ? (valueSources[xMinIdx].format    ?? "") : "",
        xMax:          xMaxIdx    >= 0 ? (valueSources[xMaxIdx].format    ?? "") : "",
        referenceLine: refLineIdx >= 0 ? (valueSources[refLineIdx].format ?? "") : ""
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
        referenceLine: refLineValue,
        highlightedBubbleIds,
        hasHighlights,
        mappedFields,
        fieldDisplayNames,
        formats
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
