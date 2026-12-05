/* Header groups, link URLs and distinct-value text. Pure. */

import { ColumnModel, RowModel } from "./types";

export interface GroupSpan {
    /** Group label, or "" for a solo (ungrouped) column. */
    label: string;
    /** Index into the visible column list. */
    start: number;
    span: number;
}

/**
 * Adjacent visible columns with the same non-empty Header group share one band.
 * Ungrouped columns are solo spans (label ""). The same label on non-adjacent columns
 * makes separate bands (a band can't jump over a column).
 */
export function groupSpans(cols: ColumnModel[]): GroupSpan[] {
    const out: GroupSpan[] = [];
    cols.forEach((c, i) => {
        const label = c.group ?? "";
        const last = out[out.length - 1];
        if (label && last && last.label === label && last.start + last.span === i) last.span++;
        else out.push({ label, start: i, span: 1 });
    });
    return out;
}

export function hasGroups(cols: ColumnModel[]): boolean {
    return cols.some(c => !!c.group);
}

/**
 * Link URL template → URL for one row. {value} = this cell; {Column name} = another column's cell
 * in the same row (matched by display name, case-insensitive, hidden columns included).
 * Values are URL-encoded. Returns null when the template is empty, a placeholder is blank,
 * or the result is not http(s).
 */
export function buildLinkUrl<Id>(template: string, col: ColumnModel, row: RowModel<Id>, allCols: ColumnModel[]): string | null {
    const t = (template || "").trim();
    if (!t) return null;
    const byName = new Map(allCols.map(c => [c.name.trim().toLowerCase(), c]));
    let missing = false;
    const url = t.replace(/\{([^{}]+)\}/g, (_m, key: string) => {
        const k = key.trim().toLowerCase();
        const c = k === "value" ? col : byName.get(k);
        const cell = c ? row.cells[c.index] : undefined;
        if (!cell || cell.blank) { missing = true; return ""; }
        const raw = cell.raw instanceof Date ? cell.text : String(cell.raw ?? cell.text);
        return encodeURIComponent(raw.trim());
    });
    if (missing || !/^https?:\/\//i.test(url)) return null;
    return url;
}

/** Distinct non-blank values of a column over the shown rows, in shown order, one per line. */
export function distinctValues<Id>(rows: RowModel<Id>[], indices: number[], col: ColumnModel): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const i of indices) {
        const c = rows[i].cells[col.index];
        if (!c || c.blank) continue;
        const v = c.text;
        if (!seen.has(v)) { seen.add(v); out.push(v); }
    }
    return out;
}
