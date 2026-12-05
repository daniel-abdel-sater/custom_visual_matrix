/* Sorting (spec §8.1) and totals (spec §4 / §14). Pure. */

import { ColumnModel, RowModel, TotalKind } from "./types";

export type SortDir = "asc" | "desc";

/** Natural order: numbers as numbers, dates as dates, text A→Z (numeric-aware). Blanks always last. */
export function sortIndices<Id>(rows: RowModel<Id>[], indices: number[], col: ColumnModel | undefined, dir: SortDir): number[] {
    if (!col) return indices;
    const sign = dir === "asc" ? 1 : -1;
    const ci = col.index;
    const order = col.valueOrder.map(v => v.toLowerCase());
    const rank = (s: string): number => {
        const i = order.indexOf(s.toLowerCase());
        return i < 0 ? Number.MAX_SAFE_INTEGER : i;
    };
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
    const out = indices.slice();
    out.sort((a, b) => {
        const ca = rows[a].cells[ci], cb = rows[b].cells[ci];
        const ba = !ca || ca.blank, bb = !cb || cb.blank;
        if (ba || bb) return ba === bb ? a - b : (ba ? 1 : -1);
        let d: number;
        if (col.kind === "number" || col.kind === "date") {
            d = (ca.num ?? 0) - (cb.num ?? 0);
        } else if (col.type === "status" && order.length > 0) {
            d = rank(ca.text) - rank(cb.text);
            if (d === 0) d = collator.compare(ca.text, cb.text);
        } else {
            d = collator.compare(ca.text, cb.text);
        }
        return d === 0 ? a - b : d * sign;
    });
    return out;
}

/** Total of a column over the given (shown) rows. null = nothing to show. */
export function computeTotal<Id>(rows: RowModel<Id>[], indices: number[], col: ColumnModel, kind: TotalKind, weightCol?: ColumnModel): number | null {
    if (kind === "none") return null;
    const ci = col.index;
    if (kind === "count") {
        let n = 0;
        for (const i of indices) if (!rows[i].cells[ci]?.blank) n++;
        return n;
    }
    let sum = 0, n = 0, min = Infinity, max = -Infinity, wsum = 0, wvsum = 0;
    for (const i of indices) {
        const v = rows[i].cells[ci]?.num;
        if (v === null || v === undefined || !isFinite(v)) continue;
        sum += v; n++;
        if (v < min) min = v;
        if (v > max) max = v;
        if (kind === "wavg" && weightCol) {
            const w = rows[i].cells[weightCol.index]?.num;
            if (w !== null && w !== undefined && isFinite(w)) { wsum += w; wvsum += v * w; }
        }
    }
    if (n === 0) return null;
    switch (kind) {
        case "sum": return sum;
        case "avg": return sum / n;
        case "min": return min;
        case "max": return max;
        case "wavg": return weightCol ? (wsum === 0 ? null : wvsum / wsum) : sum / n;
        default: return null;
    }
}

/** Column max over loaded rows for bars (absolute values). */
export function columnMax<Id>(rows: RowModel<Id>[], col: ColumnModel): number {
    let m = 0;
    for (const r of rows) {
        const v = r.cells[col.index]?.num;
        if (v !== null && v !== undefined && isFinite(v) && Math.abs(v) > m) m = Math.abs(v);
    }
    return m;
}
