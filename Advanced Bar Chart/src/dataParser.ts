"use strict";

import powerbi from "powerbi-visuals-api";

import DataView = powerbi.DataView;
import DataViewMatrix = powerbi.DataViewMatrix;
import DataViewMatrixNode = powerbi.DataViewMatrixNode;
import DataViewMetadataColumn = powerbi.DataViewMetadataColumn;
import PrimitiveValue = powerbi.PrimitiveValue;

/** A cell value; null when the measure is blank for that row. */
export type Cell = PrimitiveValue | null;

export type MeasureRole = "value" | "dataLabel" | "percent" | "detail" | "sortBy" | "target" | "footer1" | "footer2";
export const MEASURE_ROLES: MeasureRole[] = ["value", "dataLabel", "percent", "detail", "sortBy", "target", "footer1", "footer2"];

/** Must match the Axis row limit in capabilities.json (dataReductionAlgorithm.top.count). */
export const ROW_LIMIT = 10000;

export type Cells = Record<MeasureRole, Cell>;

export interface ParsedRow {
    /** Stable key for the axis member (used for selection, focus and diffing). */
    key: string;
    raw: Cell;
    node: DataViewMatrixNode;
    cells: Cells;
    tooltips: Cell[];
}

export interface ParsedData {
    rows: ParsedRow[];
    /** Grand-total cells from Power BI's own total node: exact for any measure. Null when the node is missing. */
    total: Cells | null;
    axis: DataViewMetadataColumn;
    legend: DataViewMetadataColumn | null;
    measures: Partial<Record<MeasureRole, DataViewMetadataColumn>>;
    tooltipColumns: DataViewMetadataColumn[];
    truncated: boolean;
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

export function parseMatrix(dv: DataView): ParsedData | null {
    const matrix = dv.matrix;
    const axis = matrix?.rows?.levels?.[0]?.sources?.find(s => s.roles?.["axis"]);
    if (!matrix || !axis) return null;

    const sources = matrix.valueSources ?? [];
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

    const leafOf = totalLeafByMeasure(matrix, !!legend);
    const cell = (node: DataViewMatrixNode, measure: number): Cell => {
        if (measure < 0) return null;
        const leaf = leafOf.get(measure);
        return leaf === undefined ? null : (node.values?.[leaf]?.value ?? null);
    };
    const cellsOf = (node: DataViewMatrixNode): Cells => {
        const out = {} as Cells;
        for (const role of MEASURE_ROLES) out[role] = cell(node, measureIndex[role]);
        return out;
    };

    const rows: ParsedRow[] = [];
    let total: Cells | null = null;
    for (const node of matrix.rows?.root?.children ?? []) {
        if (node.isSubtotal) {
            total = cellsOf(node);
            continue;
        }
        const raw = node.value ?? null;
        rows.push({ key: axisKey(raw), raw, node, cells: cellsOf(node), tooltips: tooltipIndexes.map(i => cell(node, i)) });
    }

    return {
        rows, total, axis, legend, measures,
        tooltipColumns: tooltipIndexes.map(i => sources[i]),
        truncated: rows.length >= ROW_LIMIT
    };
}
