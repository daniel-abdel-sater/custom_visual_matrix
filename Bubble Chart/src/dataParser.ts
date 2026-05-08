import powerbi from "powerbi-visuals-api";
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import DataView = powerbi.DataView;
import ISelectionId = powerbi.visuals.ISelectionId;
import PrimitiveValue = powerbi.PrimitiveValue;
import DataViewMatrixNode = powerbi.DataViewMatrixNode;
import { DEBUG } from "./debug";

/** Detected data type of the bound X-value column. Drives layout + tick generation. */
export type XAxisType = "number" | "date" | "string";

export interface BubblePoint {
    yCategory: string;          // identity-key string (used for grouping / sets / lookup)
    plottedValue: string;
    legend: string | null;
    /** Numeric LAYOUT POSITION used by valueToPx. For dates this is a timestamp;
     *  for strings this is the ordinal index into ParsedData.xCategoryOrder. */
    x: number;
    size: number;
    color: string | null;        // FX-resolved per-row color (when legend unbound)
    tooltipExtra: { displayName: string; value: PrimitiveValue; format?: string }[];
    yIndex: number;
    plottedIndex: number;
    bubbleId: string;
    selectionId: ISelectionId;             // full leaf identity (yCat × plottedValue × legend × xValue)
    yCategorySelectionId: ISelectionId;    // yCategory-only identity (lane)
    /** Raw bound values — used at every display site (tooltip, aria-label,
     *  data hash) so column format strings flow end-to-end via fmtVal. */
    yCategoryRaw:    PrimitiveValue;
    plottedValueRaw: PrimitiveValue;
    legendRaw:       PrimitiveValue | null;
    xRaw:            PrimitiveValue;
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
     *  every display site (axis tick labels, lane labels, legend, tooltip rows,
     *  screen-reader aria-labels) honors the data model's currency / percent /
     *  date / decimal-precision settings. Empty string when not bound. */
    formats: {
        yCategory:     string;
        plottedValue:  string;
        legend:        string;
        xValue:        string;
        size:          string;
        xMin:          string;
        xMax:          string;
        referenceLine: string;
    };
    /** Detected type of the bound X-value column. */
    xType: XAxisType;
    /** Display order of unique X values when xType === "string". Each entry's
     *  array index IS its layout-position ordinal. Empty for numeric/date. */
    xCategoryOrder: string[];
    /** Lookup string→ordinal for parser internal use (mirror of xCategoryOrder). */
    xCategoryIndex: Map<string, number>;
    /** Raw bound values keyed by their identity-key string. Used by display
     *  sites (lane labels, legend panel) so fmtVal can apply column format
     *  strings even when the level isn't on a BubblePoint at hand. */
    yCategoryRawByKey:    Map<string, PrimitiveValue>;
    plottedValueRawByKey: Map<string, PrimitiveValue>;
    legendRawByKey:       Map<string, PrimitiveValue>;
    /** Raw value at each xCategoryOrder ordinal — only populated when xType === "string". */
    xCategoryRawByKey:    Map<string, PrimitiveValue>;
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
        yCategory: "", plottedValue: "", legend: "",
        xValue: "", size: "", xMin: "", xMax: "", referenceLine: ""
    },
    xType: "number",
    xCategoryOrder: [],
    xCategoryIndex: new Map(),
    yCategoryRawByKey:    new Map(),
    plottedValueRawByKey: new Map(),
    legendRawByKey:       new Map(),
    xCategoryRawByKey:    new Map()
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
 *  When DEBUG is on, logs to the browser console only (no on-screen overlay). */
function dbg(msg: string): void {
    if (!DEBUG) return;
    try { console.log("[BubbleAxis]", msg); } catch (_) { /* noop */ }
}

/** Detect the X-axis type from a sample raw value. */
function detectXType(sample: PrimitiveValue | null | undefined): XAxisType {
    if (sample instanceof Date) return "date";
    if (typeof sample === "number" && isFinite(sample)) return "number";
    return "string";
}

/** Map a raw X value to a numeric layout position based on detected type. */
function xPositionFor(raw: PrimitiveValue, xType: XAxisType, catIndex: Map<string, number>): number {
    if (xType === "number") return numOr(raw, NaN);
    if (xType === "date") {
        if (raw instanceof Date) return raw.getTime();
        // Some PBI providers send ISO strings for date columns
        const t = Date.parse(String(raw));
        return isFinite(t) ? t : NaN;
    }
    // string
    const key = strOr(raw, "(blank)");
    const idx = catIndex.get(key);
    return idx == null ? NaN : idx;
}

/**
 * Parse matrix dataview into a flat list of bubbles.
 *
 * Mapping shape (from capabilities.json, post-X-axis-Grouping refactor):
 *   matrix.rows.select   = [yCategory, plottedValue, legend, xValue]   (all Grouping; legend optional)
 *   matrix.values.select = [size, xMin, xMax, referenceLine, tooltips*]
 *
 * Hierarchy (depending on which Grouping roles are bound):
 *   - With legend + xValue:    yCat → plotted → legend → xValue (leaf, 4-deep)
 *   - Without legend, +xValue: yCat → plotted → xValue (leaf, 3-deep)
 *   - With legend, no xValue:  not supported — xValue is required
 *
 * Selection identity per node uses host.createSelectionIdBuilder().withMatrixNode(node, rowLevels)
 * chained from root path → current node. Each chain depth produces a different
 * filter scope:
 *   - yCategory only       → lane drillthrough (filters by yCategory only)
 *   - + plottedValue       → bubble's plottedValue scope (yCat × plotted)
 *   - + legend             → adds legend-group filter
 *   - + xValue (full leaf) → bubble drillthrough (full path)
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
    let xValueLevelIdx = -1;
    rowsLevels.forEach((level, idx) => {
        for (const s of (level.sources ?? [])) {
            if (s.roles?.["yCategory"])    yCategoryLevelIdx = idx;
            if (s.roles?.["plottedValue"]) plottedLevelIdx   = idx;
            if (s.roles?.["legend"])       legendLevelIdx    = idx;
            if (s.roles?.["xValue"])       xValueLevelIdx    = idx;
        }
    });

    let sizeIdx = -1, xMinIdx = -1, xMaxIdx = -1, refLineIdx = -1;
    const tooltipIdxs: number[] = [];
    valueSources.forEach((src, idx) => {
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
        xValue:        xValueLevelIdx    >= 0,
        size:          sizeIdx           >= 0,
        xMin:          xMinIdx           >= 0,
        xMax:          xMaxIdx           >= 0,
        referenceLine: refLineIdx        >= 0
    };
    dbg(`mappedFields: yCat=${mappedFields.yCategory} plotted=${mappedFields.plottedValue} legend=${mappedFields.legend} x=${mappedFields.xValue} size=${mappedFields.size} xMin=${mappedFields.xMin} xMax=${mappedFields.xMax} ref=${mappedFields.referenceLine}`);
    dbg(`rowsLevels.length=${rowsLevels.length} valueSources.length=${valueSources.length} root.children=${matrix.rows.root.children.length}`);

    // ---------- Detect X axis type from the first xValue-level node we can find ----------
    let xType: XAxisType = "number";
    if (mappedFields.xValue) {
        // Find a sample raw value at the xValue level — walk down to depth xValueLevelIdx
        const findSampleAt = (depth: number, node: DataViewMatrixNode): PrimitiveValue | null => {
            if (depth === 0) return (node as any).value as PrimitiveValue;
            for (const c of (node.children ?? [])) {
                const s = findSampleAt(depth - 1, c);
                if (s != null) return s;
            }
            return null;
        };
        for (const c of matrix.rows.root.children) {
            const sample = findSampleAt(xValueLevelIdx, c);
            if (sample != null) { xType = detectXType(sample); break; }
        }
    }
    dbg(`xType detected: ${xType}`);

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
    const xCategoryOrder: string[] = [];
    const xCategoryIndex = new Map<string, number>();
    const yCategoryRawByKey    = new Map<string, PrimitiveValue>();
    const plottedValueRawByKey = new Map<string, PrimitiveValue>();
    const legendRawByKey       = new Map<string, PrimitiveValue>();
    const xCategoryRawByKey    = new Map<string, PrimitiveValue>();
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

    /**
     * Process the leaf of one bubble path. `leafNode` carries the measure values;
     * `xRaw` is the raw X value read from the xValue-level node (may differ from
     * leafNode when xValue is not the deepest level — but in this visual xValue
     * IS the deepest Grouping, so leafNode === xValueNode).
     */
    const processLeaf = (
        leafNode: DataViewMatrixNode,
        path: DataViewMatrixNode[],
        yCategoryRaw: PrimitiveValue, yCategory: string, yIndex: number,
        plottedRaw: PrimitiveValue, plotted: string, plottedIndex: number,
        legendRaw: PrimitiveValue | null, legend: string | null,
        xRaw: PrimitiveValue,
        yCategorySelectionId: ISelectionId
    ) => {
        // For string X, register the raw value in the global ordinal map (in
        // matrix-walk order — which respects PBI's column "Sort by" setting).
        if (xType === "string") {
            const key = strOr(xRaw, "(blank)");
            if (!xCategoryIndex.has(key)) {
                xCategoryIndex.set(key, xCategoryOrder.length);
                xCategoryOrder.push(key);
                xCategoryRawByKey.set(key, xRaw);
            }
        }
        const x = xPositionFor(xRaw, xType, xCategoryIndex);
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
        if (readHighlight(leafNode, sizeIdx)) {
            hasHighlights = true;
        }

        // Build leaf identity from full path (root → ... → leaf)
        const selectionId = buildIdentity(path);

        const xKey = strOr(xRaw, "(blank)");
        const bubbleId = legend != null
            ? `b_${yIndex}_${plottedIndex}_${legend}_${xKey}`
            : `b_${yIndex}_${plottedIndex}_${xKey}`;
        const bubble: BubblePoint = {
            yCategory, plottedValue: plotted, legend,
            yCategoryRaw, plottedValueRaw: plottedRaw, legendRaw, xRaw,
            x, size,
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
        if (readHighlight(leafNode, sizeIdx)) {
            highlightedBubbleIds.add(bubbleId);
        }
    };

    /**
     * Level-index-aware recursive walker. Descends the matrix tree treating
     * each level by its detected role index — so the walker works correctly
     * for ANY combination of bound/unbound Grouping fields:
     *   - yCategory bound or not
     *   - legend bound or not
     *   - xValue bound or not (rare — xValue is the typical required leaf)
     *
     * Tracks the role values seen so far along the path; calls processLeaf
     * when we reach a node whose level index matches the deepest bound role,
     * OR when there are no children (last level reached).
     */
    type WalkState = {
        path: DataViewMatrixNode[];
        yCategoryRaw: PrimitiveValue;
        plottedRaw: PrimitiveValue;
        legendRaw: PrimitiveValue | null;
        xRaw: PrimitiveValue;
        yCategorySelectionId: ISelectionId | null;
    };

    const deepestBoundLevel = Math.max(
        yCategoryLevelIdx, plottedLevelIdx, legendLevelIdx, xValueLevelIdx
    );

    const walk = (node: DataViewMatrixNode, levelIdx: number, state: WalkState) => {
        // Capture this level's value into the appropriate role slot
        const raw = node.value as PrimitiveValue;
        const next: WalkState = { ...state, path: [...state.path, node] };
        if (levelIdx === yCategoryLevelIdx) {
            next.yCategoryRaw = raw;
            next.yCategorySelectionId = buildIdentity(next.path);
            const yCat = strOr(raw, "(blank)");
            if (!seenYCat.has(yCat)) {
                seenYCat.add(yCat);
                yCategoriesDistinct.push(yCat);
                yCategoryRawByKey.set(yCat, raw);
            }
        } else if (levelIdx === plottedLevelIdx) {
            next.plottedRaw = raw;
            const pv = strOr(raw, "(blank)");
            if (!seenPlotted.has(pv)) {
                seenPlotted.add(pv);
                plottedValuesDistinct.push(pv);
                plottedValueRawByKey.set(pv, raw);
            }
        } else if (levelIdx === legendLevelIdx) {
            next.legendRaw = raw;
            const lg = strOr(raw, "(blank)");
            if (!legendRawByKey.has(lg)) legendRawByKey.set(lg, raw);
        } else if (levelIdx === xValueLevelIdx) {
            next.xRaw = raw;
        }

        // Have we reached the deepest bound level? Process this node as a leaf.
        // Also bail out if the node has no children regardless (last level reached).
        const children = node.children ?? [];
        if (levelIdx === deepestBoundLevel || children.length === 0) {
            // Synthesize fallbacks for unbound roles
            const yCategoryRaw = next.yCategoryRaw ?? "(all)";
            const yCategory = strOr(yCategoryRaw, "(all)");
            if (!seenYCat.has(yCategory)) {
                seenYCat.add(yCategory);
                yCategoriesDistinct.push(yCategory);
                yCategoryRawByKey.set(yCategory, yCategoryRaw);
            }
            const yIndex = yCategoriesDistinct.indexOf(yCategory);
            const yCategorySelectionId = next.yCategorySelectionId ?? buildIdentity([]);

            const plottedRaw = next.plottedRaw ?? "(all)";
            const plotted = strOr(plottedRaw, "(all)");
            if (!seenPlotted.has(plotted)) {
                seenPlotted.add(plotted);
                plottedValuesDistinct.push(plotted);
                plottedValueRawByKey.set(plotted, plottedRaw);
            }
            const plottedIndex = plottedValuesDistinct.indexOf(plotted);

            const legendRaw = next.legendRaw;
            const legend = legendRaw == null ? null : strOr(legendRaw, "(blank)");

            const xRaw = next.xRaw;
            // If xValue is unbound or never reached, we have nothing to plot
            if (xRaw === undefined) return;

            processLeaf(
                node, next.path,
                yCategoryRaw, yCategory, yIndex,
                plottedRaw, plotted, plottedIndex,
                legendRaw, legend,
                xRaw,
                yCategorySelectionId
            );
            return;
        }

        // Otherwise descend into the next level
        for (const c of children) walk(c, levelIdx + 1, next);
    };

    const initialState: WalkState = {
        path: [],
        yCategoryRaw: undefined as any,
        plottedRaw: undefined as any,
        legendRaw: null,
        xRaw: undefined as any,
        yCategorySelectionId: null
    };

    for (const child of matrix.rows.root.children) walk(child, 0, initialState);

    const legendGroupsList = Array.from(legendBubbleIds.keys()).sort();
    dbg(`built ${bubbles.length} bubbles. legendGroups=[${legendGroupsList.join(", ")}] yCats=${yCategoriesDistinct.length} plotted=${plottedValuesDistinct.length} xCats=${xCategoryOrder.length}`);
    if (bubbles.length > 0 && bubbles.length <= 10) {
        for (const b of bubbles) {
            dbg(`  bubble id=${b.bubbleId} y=${b.yCategory} plotted=${b.plottedValue} legend=${b.legend} x=${b.x} xRaw=${b.xRaw} size=${b.size}`);
        }
    } else if (bubbles.length > 10) {
        dbg(`  sample[0]: y=${bubbles[0].yCategory} plotted=${bubbles[0].plottedValue} legend=${bubbles[0].legend} x=${bubbles[0].x} xRaw=${bubbles[0].xRaw}`);
    }

    // Field display names + format strings — read from rows-level sources for
    // Grouping fields, valueSources for measures.
    const ycSrc = yCategoryLevelIdx >= 0 ? rowsLevels[yCategoryLevelIdx]?.sources?.[0] : undefined;
    const pvSrc = plottedLevelIdx   >= 0 ? rowsLevels[plottedLevelIdx]?.sources?.[0]   : undefined;
    const lgSrc = legendLevelIdx    >= 0 ? rowsLevels[legendLevelIdx]?.sources?.[0]    : undefined;
    const xvSrc = xValueLevelIdx    >= 0 ? rowsLevels[xValueLevelIdx]?.sources?.[0]    : undefined;
    const szSrc = sizeIdx           >= 0 ? valueSources[sizeIdx]                       : undefined;

    const fieldDisplayNames = {
        yCategory:    ycSrc?.displayName ?? EMPTY.fieldDisplayNames.yCategory,
        plottedValue: pvSrc?.displayName ?? EMPTY.fieldDisplayNames.plottedValue,
        legend:       lgSrc?.displayName ?? EMPTY.fieldDisplayNames.legend,
        xValue:       xvSrc?.displayName ?? EMPTY.fieldDisplayNames.xValue,
        size:         szSrc?.displayName ?? EMPTY.fieldDisplayNames.size
    };

    // Format strings from column metadata — every display site uses fmtVal
    // with these so the model's $/%/date/precision contracts flow through.
    const formats = {
        yCategory:     ycSrc?.format ?? "",
        plottedValue:  pvSrc?.format ?? "",
        legend:        lgSrc?.format ?? "",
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
        formats,
        xType,
        xCategoryOrder,
        xCategoryIndex,
        yCategoryRawByKey,
        plottedValueRawByKey,
        legendRawByKey,
        xCategoryRawByKey
    };
}

export function resolveXRange(parsed: ParsedData): { min: number; max: number } {
    // String X: the layout range is the ordinal span of the unique-values list.
    // xMin / xMax measures are ignored (they're numeric and don't make sense for text).
    if (parsed.xType === "string") {
        const n = parsed.xCategoryOrder.length;
        if (n <= 0) return { min: -1, max: 1 };
        if (n === 1) return { min: -0.5, max: 0.5 };
        return { min: -0.5, max: (n - 1) + 0.5 };
    }
    // Numeric / date: bound xMin/xMax measures win when valid; else data extent + 5% pad.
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
