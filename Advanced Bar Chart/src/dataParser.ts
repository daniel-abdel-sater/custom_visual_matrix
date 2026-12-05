"use strict";

import powerbi from "powerbi-visuals-api";

import DataView = powerbi.DataView;
import DataViewMatrix = powerbi.DataViewMatrix;
import DataViewMatrixNode = powerbi.DataViewMatrixNode;
import DataViewHierarchyLevel = powerbi.DataViewHierarchyLevel;
import DataViewMetadataColumn = powerbi.DataViewMetadataColumn;
import PrimitiveValue = powerbi.PrimitiveValue;

/** A cell value; null when the measure is blank for that row. */
export type Cell = PrimitiveValue | null;

export type MeasureRole = "value" | "dataLabel" | "percent" | "detail" | "sortBy" | "target" | "compare" | "footer1" | "footer2";
export const MEASURE_ROLES: MeasureRole[] = ["value", "dataLabel", "percent", "detail", "sortBy", "target", "compare", "footer1", "footer2"];

/** Must match the Axis row limit in capabilities.json (dataReductionAlgorithm.top.count). */
export const ROW_LIMIT = 10000;

/** Extra fields the well takes; must match MAX_EXTRAS in settings.ts and the capability’s max. */
export const MAX_EXTRA_FIELDS = 10;

export type Cells = Record<MeasureRole, Cell>;

/** Colour properties with fx (conditional formatting), evaluated per Axis row. */
type ExtraIndex = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
export type FxTarget = "bar" | "cat" | "val" | "pct" | "detail" | "catPill" | "catOn"
    | `x${ExtraIndex}` | `x${ExtraIndex}Pill` | `x${ExtraIndex}On`;
/**
 * Every fx colour, and the object it is stored under. A CompositeCard writes under the **card** name, never the
 * group name (parent §11.0h), so the Extra fields slots all live under "extraFields".
 */
export const FX_PROPERTIES: Record<FxTarget, [card: string, property: string]> = {
    bar: ["bars", "color"],
    cat: ["category", "color"],
    val: ["valueLabel", "color"],
    pct: ["percentLabel", "color"],
    detail: ["detail", "color"],
    catPill: ["category", "pillColor"],
    catOn: ["category", "pillTextColor"],
    x1: ["extraFields", "color1"],
    x1Pill: ["extraFields", "pillColor1"],
    x1On: ["extraFields", "pillTextColor1"],
    x2: ["extraFields", "color2"],
    x2Pill: ["extraFields", "pillColor2"],
    x2On: ["extraFields", "pillTextColor2"],
    x3: ["extraFields", "color3"],
    x3Pill: ["extraFields", "pillColor3"],
    x3On: ["extraFields", "pillTextColor3"],
    x4: ["extraFields", "color4"],
    x4Pill: ["extraFields", "pillColor4"],
    x4On: ["extraFields", "pillTextColor4"],
    x5: ["extraFields", "color5"],
    x5Pill: ["extraFields", "pillColor5"],
    x5On: ["extraFields", "pillTextColor5"],
    x6: ["extraFields", "color6"],
    x6Pill: ["extraFields", "pillColor6"],
    x6On: ["extraFields", "pillTextColor6"],
    x7: ["extraFields", "color7"],
    x7Pill: ["extraFields", "pillColor7"],
    x7On: ["extraFields", "pillTextColor7"],
    x8: ["extraFields", "color8"],
    x8Pill: ["extraFields", "pillColor8"],
    x8On: ["extraFields", "pillTextColor8"],
    x9: ["extraFields", "color9"],
    x9Pill: ["extraFields", "pillColor9"],
    x9On: ["extraFields", "pillTextColor9"],
    x10: ["extraFields", "color10"],
    x10Pill: ["extraFields", "pillColor10"],
    x10On: ["extraFields", "pillTextColor10"]
};
export type FxColors = Partial<Record<FxTarget, string>>;

/** One Legend member (a column of the matrix). */
export interface ParsedSeries {
    key: string;
    raw: Cell;
    /** Column node, for selection ids (withMatrixNode on the column levels). */
    node: DataViewMatrixNode;
    /** Colour saved for this member in Format → Legend (column node objects); null = theme colour. */
    color: string | null;
    /** Optional per-member column-header colour saved under Columns. */
    headerColor: string | null;
    /** Grand total of Value for this member, used to rank members. */
    total: Cell;
}

export interface ParsedSegment {
    value: Cell;
    highlight: Cell;
}

export interface ParsedRow {
    /** Stable key for the axis member (used for selection, focus and diffing). */
    key: string;
    raw: Cell;
    /** Values of the parent levels when Axis is an expanded hierarchy (empty for one level). */
    path: Cell[];
    /** Matrix nodes from the top level down to this row, for selection ids. */
    nodes: DataViewMatrixNode[];
    /** Axis level (0 = top). */
    depth: number;
    /** Key of the group row this row belongs to; null at the top level. */
    parentKey: string | null;
    /** A parent of an expanded hierarchy (cells = Power BI's subtotal for the group). */
    isGroup: boolean;
    cells: Cells;
    /** fx colours Power BI evaluated for this row (rule, gradient, field value or constant). */
    fx: FxColors;
    /** Highlighted part of Value when another visual cross-highlights this one (only meaningful when hasHighlights). */
    highlight: Cell;
    tooltips: Cell[];
    /** One cell per bound Extra field, in well order. */
    extras: Cell[];
    /** Value per Legend member, aligned with ParsedData.series (empty without a Legend). */
    segments: ParsedSegment[];
}

export interface ParsedData {
    /** Rows in Power BI's order (for a hierarchy: the leaves of the expanded levels). */
    rows: ParsedRow[];
    /** Parents of an expanded hierarchy, in Power BI's order (empty for one level). */
    groups: ParsedRow[];
    /** Grand-total cells from Power BI's own total node: exact for any measure. Null when the node is missing. */
    total: Cells | null;
    /** Column of the deepest Axis level shown. */
    axis: DataViewMetadataColumn;
    /** Columns of the parent Axis levels when the hierarchy is expanded. */
    axisPath: DataViewMetadataColumn[];
    legend: DataViewMetadataColumn | null;
    measures: Partial<Record<MeasureRole, DataViewMetadataColumn>>;
    tooltipColumns: DataViewMetadataColumn[];
    /** No Axis field: one row for the measure itself, with no identity to cross-filter by. */
    singleBar: boolean;
    /** Columns bound to Extra fields, in well order (at most MAX_EXTRA_FIELDS). */
    extraColumns: DataViewMetadataColumn[];
    truncated: boolean;
    /** Row hierarchy levels, needed to build selection ids with withMatrixNode. */
    rowLevels: DataViewHierarchyLevel[];
    /** True while another visual cross-highlights this one. */
    hasHighlights: boolean;
    /** Legend members in Power BI's order (empty without a Legend). */
    series: ParsedSeries[];
    /** Column hierarchy levels, for series / segment selection ids. */
    columnLevels: DataViewHierarchyLevel[];
    /** Power BI's visual-header Sort by menu is active; matrix rows already arrive in the requested order. */
    hostSort: { displayName: string; direction: powerbi.SortDirection } | null;
}

/** Roles that currently have a field bound, from the metadata columns (works before any rows arrive). */
export function boundRoles(dv: DataView | undefined): Set<string> {
    const roles = new Set<string>();
    for (const col of dv?.metadata?.columns ?? []) {
        for (const role of Object.keys(col.roles ?? {})) roles.add(role);
    }
    return roles;
}

export function axisKey(raw: Cell): string {
    if (raw === null || raw === undefined) return "blank";
    if (raw instanceof Date) return "d:" + raw.getTime();
    return typeof raw + ":" + String(raw);
}

/**
 * Column leaf position that holds each measure's row total.
 * No Legend: the leaves are the measures themselves. With a Legend: the leaves under the
 * column-subtotal node (Power BI's row total across all legend members).
 */
function totalLeafByMeasure(matrix: DataViewMatrix, hasLegend: boolean): Map<number, number> {
    const result = new Map<number, number>();
    let position = 0;
    const walk = (node: DataViewMatrixNode, underTotal: boolean): void => {
        const kids = node.children ?? [];
        if (!kids.length) {
            if (!hasLegend || underTotal) result.set(node.levelSourceIndex ?? 0, position);
            position++;
            return;
        }
        for (const kid of kids) walk(kid, underTotal || !!kid.isSubtotal);
    };
    for (const top of matrix.columns?.root?.children ?? []) walk(top, !!top.isSubtotal);
    return result;
}

/** The column leaf holding Value for each Legend member (skips the column-subtotal node). */
function legendValueLeaves(matrix: DataViewMatrix, valueMeasure: number): { top: DataViewMatrixNode; position: number }[] {
    const out: { top: DataViewMatrixNode; position: number }[] = [];
    let position = 0;
    const walk = (node: DataViewMatrixNode, top: DataViewMatrixNode): void => {
        const kids = node.children ?? [];
        if (!kids.length) {
            if (!top.isSubtotal && (node.levelSourceIndex ?? 0) === valueMeasure) out.push({ top, position });
            position++;
            return;
        }
        for (const kid of kids) walk(kid, top);
    };
    for (const top of matrix.columns?.root?.children ?? []) walk(top, top);
    return out;
}

export function parseMatrix(dv: DataView): ParsedData | null {
    const matrix = dv.matrix;
    // Drill down: one level per Axis field on screen; "expand all" adds a level, "drill down" replaces it.
    const axisLevels = (matrix?.rows?.levels ?? []).map(level => level.sources?.find(s => s.roles?.["axis"]));
    const axis = axisLevels[axisLevels.length - 1];
    if (!matrix || axisLevels.some(col => !col)) return null;

    const sources = matrix.valueSources ?? [];
    const sortedColumn = [...(dv.metadata?.columns ?? [])]
        .filter(col => col.sort !== undefined)
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))[0];
    const hostSort = sortedColumn?.sort === undefined ? null
        : { displayName: sortedColumn.displayName ?? "", direction: sortedColumn.sort };
    const legend = (matrix.columns?.levels ?? [])
        .flatMap(level => level.sources ?? [])
        .find(s => s.roles?.["legend"]) ?? null;

    const measureIndex = {} as Record<MeasureRole, number>;
    const measures: Partial<Record<MeasureRole, DataViewMetadataColumn>> = {};
    for (const role of MEASURE_ROLES) {
        measureIndex[role] = sources.findIndex(s => s.roles?.[role]);
        if (measureIndex[role] >= 0) measures[role] = sources[measureIndex[role]];
    }
    const tooltipIndexes = sources.map((s, i) => (s.roles?.["tooltips"] ? i : -1)).filter(i => i >= 0);
    // Value on its own: no Axis level, so the card draws a single bar for the measure itself.
    const singleBar = !axis;
    if (singleBar && !measures.value) return null;
    const axisColumn: DataViewMetadataColumn = axis ?? { displayName: measures.value?.displayName ?? "" };
    const extraIndexes = sources.map((s, i) => (s.roles?.["extra"] ? i : -1)).filter(i => i >= 0).slice(0, MAX_EXTRA_FIELDS);

    const leafOf = totalLeafByMeasure(matrix, !!legend);
    const valueObject = (node: DataViewMatrixNode, measure: number): powerbi.DataViewMatrixNodeValue | undefined => {
        const leaf = measure < 0 ? undefined : leafOf.get(measure);
        return leaf === undefined ? undefined : node.values?.[leaf];
    };
    const cell = (node: DataViewMatrixNode, measure: number): Cell => valueObject(node, measure)?.value ?? null;
    // Per-row fx output can arrive in two places; read both (parent §11.0d / §11.0b):
    //  1. the row node's objects (wildcard-selector protocol),
    //  2. a synthetic value source Power BI adds per active rule, identified by relatedObjects (never by name).
    const fxSource: Partial<Record<FxTarget, number>> = {};
    for (const [target, [card, prop]] of Object.entries(FX_PROPERTIES) as [FxTarget, [string, string]][]) {
        const i = sources.findIndex(s => (s as { relatedObjects?: Record<string, Record<string, unknown>> }).relatedObjects?.[card]?.[prop] !== undefined);
        if (i >= 0) fxSource[target] = i;
    }
    const fxOf = (node: DataViewMatrixNode): FxColors => {
        const out: FxColors = {};
        for (const [target, [card, prop]] of Object.entries(FX_PROPERTIES) as [FxTarget, [string, string]][]) {
            const fromObjects = (node.objects?.[card]?.[prop] as { solid?: { color?: string } } | undefined)?.solid?.color;
            const column = fxSource[target];
            const fromColumn = column === undefined ? null : cell(node, column);
            const color = fromObjects || (typeof fromColumn === "string" ? fromColumn : "");
            if (color) out[target] = color;
        }
        return out;
    };

    const cellsOf = (node: DataViewMatrixNode): Cells => {
        const out = {} as Cells;
        for (const role of MEASURE_ROLES) out[role] = cell(node, measureIndex[role]);
        return out;
    };

    const legendLeaves = legend && measureIndex.value >= 0 ? legendValueLeaves(matrix, measureIndex.value) : [];
    const segmentsOf = (node: DataViewMatrixNode): ParsedSegment[] =>
        legendLeaves.map(l => ({ value: node.values?.[l.position]?.value ?? null, highlight: node.values?.[l.position]?.highlight ?? null }));

    const rows: ParsedRow[] = [];
    const groups: ParsedRow[] = [];
    let total: Cells | null = null;
    let totalNode: DataViewMatrixNode | null = null;
    let hasHighlights = false;
    const keyOf = (nodes: DataViewMatrixNode[]): string => JSON.stringify(nodes.map(n => axisKey(n.value ?? null)));
    type RowMeta = Pick<ParsedRow, "key" | "raw" | "path" | "nodes" | "depth" | "parentKey" | "isGroup">;
    /** Cells from `valuesNode` (a leaf, or a group's subtotal node); fx from the axis node itself. */
    const rowOf = (valuesNode: DataViewMatrixNode, axisNode: DataViewMatrixNode, meta: RowMeta): ParsedRow => {
        // Power BI adds a `highlight` property to every cell while another visual cross-highlights this one;
        // null / 0 means "not part of the highlight" (parent §2.9, matrix form).
        const valueCell = valueObject(valuesNode, measureIndex.value);
        if (valueCell && "highlight" in valueCell) hasHighlights = true;
        return {
            ...meta, cells: cellsOf(valuesNode), fx: fxOf(axisNode),
            highlight: valueCell?.highlight ?? null,
            tooltips: tooltipIndexes.map(i => cell(valuesNode, i)),
            extras: extraIndexes.map(i => cell(valuesNode, i)),
            segments: segmentsOf(valuesNode)
        };
    };
    const walk = (parent: DataViewMatrixNode, ancestors: DataViewMatrixNode[]): void => {
        for (const node of parent.children ?? []) {
            if (node.isSubtotal) {
                // Top level: the grand total. Deeper subtotals are read with their group below.
                if (!ancestors.length) { total = cellsOf(node); totalNode = node; }
                continue;
            }
            const nodes = [...ancestors, node];
            const meta = {
                raw: node.value ?? null, path: ancestors.map(a => a.value ?? null), nodes,
                depth: ancestors.length, parentKey: ancestors.length ? keyOf(ancestors) : null
            };
            const kids = node.children ?? [];
            if (kids.length) {
                // A parent of the expanded hierarchy: Power BI's subtotal row for the group holds its exact totals
                // (right for any measure, not a sum). Without one the group is drawn as a header only.
                groups.push(rowOf(kids.find(k => k.isSubtotal) ?? node, node, { ...meta, key: keyOf(nodes), isGroup: true }));
                walk(node, nodes);
                continue;
            }
            rows.push(rowOf(node, node, { ...meta, key: ancestors.length ? keyOf(nodes) : axisKey(meta.raw), isGroup: false }));
        }
    };
    if (singleBar) {
        // No row hierarchy: Power BI puts the measures on the root, or on a single child of it.
        const node = matrix.rows?.root?.children?.[0] ?? matrix.rows?.root;
        if (node) {
            rows.push(rowOf(node, node, {
                key: "__value", raw: axisColumn.displayName ?? "", path: [], nodes: [],
                depth: 0, parentKey: null, isGroup: false
            }));
            total = cellsOf(node); // the one bar is the whole total: % of total reads 100 %
            totalNode = node;
        }
    } else if (matrix.rows?.root) {
        walk(matrix.rows.root, []);
    }

    return {
        rows, groups, total, axis: axisColumn, legend, measures, singleBar,
        axisPath: axisLevels.slice(0, -1) as DataViewMetadataColumn[],
        tooltipColumns: tooltipIndexes.map(i => sources[i]),
        extraColumns: extraIndexes.map(i => sources[i]),
        truncated: rows.length >= ROW_LIMIT,
        rowLevels: matrix.rows?.levels ?? [],
        hasHighlights,
        series: legendLeaves.map(l => ({
            key: axisKey(l.top.value ?? null),
            raw: l.top.value ?? null,
            node: l.top,
            color: (l.top.objects?.["legend"]?.["seriesColor"] as { solid?: { color?: string } } | undefined)?.solid?.color ?? null,
            headerColor: (l.top.objects?.["columns"]?.["legendHeaderColor"] as { solid?: { color?: string } } | undefined)?.solid?.color ?? null,
            total: totalNode?.values?.[l.position]?.value ?? null
        })),
        columnLevels: matrix.columns?.levels ?? [],
        hostSort
    };
}
