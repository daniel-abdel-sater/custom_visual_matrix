/* Text built for the copy actions (spec §9). Pure. */

import { ColumnModel, RowModel } from "./types";

/** Tabs / new lines inside a value would break the TSV; quote the value Excel-style when needed. */
export function tsvCell(s: string): string {
    if (/[\t\r\n"]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
}

export function buildTsv<Id>(rows: RowModel<Id>[], indices: number[], cols: ColumnModel[]): string {
    const lines = [cols.map(c => tsvCell(c.name)).join("\t")];
    for (const i of indices) {
        lines.push(cols.map(c => tsvCell(rows[i].cells[c.index]?.text ?? "")).join("\t"));
    }
    return lines.join("\r\n");
}

export function buildColumnText<Id>(rows: RowModel<Id>[], indices: number[], col: ColumnModel): string {
    return [col.name, ...indices.map(i => rows[i].cells[col.index]?.text ?? "")].join("\r\n");
}

export function plural(n: number, one: string, many: string): string {
    return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}
