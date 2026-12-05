/* Export of the shown rows + visible columns (spec addition, v1.7). Pure (no DOM).
   - CSV: raw values (numbers unformatted, dates yyyy-mm-dd), UTF-8 with BOM, CRLF.
   - XLSX: hand-written OOXML (no Excel library), zipped with fflate. Keeps header colours, group bands
     (merged), frozen panes, AutoFilter, per-cell fill + font colour, Excel number formats, real
     numbers / dates, data bars for Bar columns, hyperlinks, a bold total row and column widths. */

import { strToU8, zipSync } from "fflate";
import { Theme } from "./themes";
import { ColumnModel, RowModel, TotalKind } from "./types";
import { GroupSpan } from "./layoutHelpers";
import { flatCellColors } from "./cellColors";

export interface ExportInput<Id> {
    rows: RowModel<Id>[];
    indices: number[];                  // shown rows, in shown order
    cols: ColumnModel[];                // visible columns, in order
    theme: Theme;
    groups: GroupSpan[] | null;         // header group bands (null = no group row)
    frozen: number;                     // frozen columns
    widths: number[];                   // px per visible column
    sourceFormats: (string | undefined)[]; // model format string per visible column
    total: { label: string; values: Array<number | null>; kinds: TotalKind[] } | null;
    linkFor: (col: ColumnModel, row: RowModel<Id>) => string | null;
    sheetName: string;
}

/* ------------------------------------------------------------------ CSV */

function csvField(s: string): string {
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function isoDate(ms: number): string {
    const d = new Date(ms);
    const midnight = d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0;
    const p = (n: number): string => String(n).padStart(2, "0");
    if (midnight) return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function rawCsvValue<Id>(row: RowModel<Id>, col: ColumnModel): string {
    const c = row.cells[col.index];
    if (!c || c.blank) return "";
    if (col.kind === "number") return c.num === null ? c.text : String(c.num);
    if (col.type === "date") return c.num === null ? c.text : isoDate(c.num);
    if (col.type === "url") return String(c.raw ?? c.text);
    return c.text;
}

export function buildCsv<Id>(x: ExportInput<Id>): string {
    const lines = [x.cols.map(c => csvField(c.name)).join(",")];
    for (const i of x.indices) lines.push(x.cols.map(c => csvField(rawCsvValue(x.rows[i], c))).join(","));
    return "﻿" + lines.join("\r\n") + "\r\n";
}

/* ------------------------------------------------------------------ XLSX helpers */

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

export function esc(s: string): string {
    return s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function colRef(i: number): string {
    let s = "", n = i + 1;
    while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
    return s;
}

function argb(hex: string | undefined): string | null {
    const m = /^#?([0-9a-f]{6})$/i.exec((hex || "").trim());
    return m ? "FF" + m[1].toUpperCase() : null;
}

/** Power BI format string → Excel number format code. */
export function excelFormat(col: ColumnModel, src: string | undefined): string | null {
    const f = (src || "").trim();
    if (col.type === "date") return f && /[dmy]/i.test(f) && !/^general/i.test(f) ? f : "dd mmm yyyy";
    if (col.kind !== "number") return null;
    let base = f && !/^general/i.test(f) ? f : (col.isPercent ? "0%" : "#,##0.##");
    // Negatives with a true minus instead of brackets / default "-".
    const first = base.split(";")[0];
    base = `${first};"−"${first}`;
    if (col.type === "delta") {
        const suffix = col.deltaSuffix ? `" ${col.deltaSuffix.replace(/"/g, "")}"` : "";
        return `"▲ +"${first}${suffix};"▼ −"${first}${suffix};${first}${suffix}`;
    }
    return base;
}

/** Excel date serial from epoch ms (date-only values come in at UTC midnight). */
export function excelSerial(ms: number): number {
    const d = new Date(ms);
    const midnight = d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0;
    const local = midnight ? ms : ms - d.getTimezoneOffset() * 60000;
    return local / 86400000 + 25569;
}

interface Style { font?: string | null; bold?: boolean; fill?: string | null; numFmt?: string | null; align?: string; topRule?: boolean; wrap?: boolean; }

class StyleBook {
    private fonts: string[] = ['<font><sz val="10"/><color rgb="FF3A4A5C"/><name val="Roboto"/><family val="2"/></font>'];
    private fills: string[] = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
    private borders: string[] = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
    private numFmts = new Map<string, number>();
    private xfs: string[] = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
    private keys = new Map<string, number>();
    private fontIdx = new Map<string, number>();
    private fillIdx = new Map<string, number>();
    private borderIdx = new Map<string, number>();
    constructor(private inkArgb: string) {}

    id(s: Style): number {
        const key = JSON.stringify(s);
        const hit = this.keys.get(key);
        if (hit !== undefined) return hit;
        const fontId = this.font(s.font ?? null, !!s.bold);
        const fillId = s.fill ? this.fill(s.fill) : 0;
        const borderId = s.topRule ? this.border() : 0;
        const numFmtId = s.numFmt ? this.numFmt(s.numFmt) : 0;
        const align = s.align || s.wrap ? `<alignment${s.align ? ` horizontal="${s.align}"` : ""} vertical="center"${s.wrap ? ' wrapText="1"' : ""}/>` : "";
        this.xfs.push(`<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"`
            + `${numFmtId ? ' applyNumberFormat="1"' : ""}${fontId ? ' applyFont="1"' : ""}${fillId ? ' applyFill="1"' : ""}${borderId ? ' applyBorder="1"' : ""}`
            + (align ? ` applyAlignment="1">${align}</xf>` : "/>"));
        const id = this.xfs.length - 1;
        this.keys.set(key, id);
        return id;
    }
    private font(color: string | null, bold: boolean): number {
        if (!color && !bold) return 0;
        const k = `${color}|${bold}`;
        let i = this.fontIdx.get(k);
        if (i === undefined) {
            this.fonts.push(`<font>${bold ? "<b/>" : ""}<sz val="10"/><color rgb="${color ?? "FF3A4A5C"}"/><name val="Roboto"/><family val="2"/></font>`);
            i = this.fonts.length - 1; this.fontIdx.set(k, i);
        }
        return i;
    }
    private fill(color: string): number {
        let i = this.fillIdx.get(color);
        if (i === undefined) {
            this.fills.push(`<fill><patternFill patternType="solid"><fgColor rgb="${color}"/><bgColor indexed="64"/></patternFill></fill>`);
            i = this.fills.length - 1; this.fillIdx.set(color, i);
        }
        return i;
    }
    private border(): number {
        let i = this.borderIdx.get("top");
        if (i === undefined) {
            this.borders.push(`<border><left/><right/><top style="medium"><color rgb="${this.inkArgb}"/></top><bottom/><diagonal/></border>`);
            i = this.borders.length - 1; this.borderIdx.set("top", i);
        }
        return i;
    }
    private numFmt(code: string): number {
        let i = this.numFmts.get(code);
        if (i === undefined) { i = 164 + this.numFmts.size; this.numFmts.set(code, i); }
        return i;
    }
    xml(): string {
        const nf = [...this.numFmts.entries()].map(([c, i]) => `<numFmt numFmtId="${i}" formatCode="${esc(c)}"/>`).join("");
        return XML_HEAD + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            + (this.numFmts.size ? `<numFmts count="${this.numFmts.size}">${nf}</numFmts>` : "")
            + `<fonts count="${this.fonts.length}">${this.fonts.join("")}</fonts>`
            + `<fills count="${this.fills.length}">${this.fills.join("")}</fills>`
            + `<borders count="${this.borders.length}">${this.borders.join("")}</borders>`
            + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
            + `<cellXfs count="${this.xfs.length}">${this.xfs.join("")}</cellXfs>`
            + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
    }
}

function alignOf(col: ColumnModel): string | undefined {
    return col.align === "left" ? undefined : col.align === "center" ? "center" : "right";
}

function strCell(ref: string, s: number, text: string): string {
    return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(text)}</t></is></c>`;
}

function linkCell(ref: string, s: number, url: string, label: string): string {
    if (url.length > 255) return strCell(ref, s, label);
    const q = (v: string): string => v.replace(/"/g, '""');
    return `<c r="${ref}" s="${s}" t="str"><f>${esc(`HYPERLINK("${q(url)}","${q(label)}")`)}</f><v>${esc(label)}</v></c>`;
}

/* ------------------------------------------------------------------ XLSX */

export function buildXlsxParts<Id>(x: ExportInput<Id>): Record<string, string> {
    const t = x.theme;
    const book = new StyleBook(argb(t.ink) ?? "FF14212E");
    const n = x.cols.length;
    const groupRow = !!x.groups;
    const headerRows = groupRow ? 2 : 1;
    const fmts = x.cols.map((c, i) => excelFormat(c, x.sourceFormats[i]));
    const head = (align?: string): number => book.id({ font: argb(t.onPrimary), bold: true, fill: argb(t.primary), align, wrap: true });
    const band = book.id({ font: argb(t.onPrimary), bold: true, fill: argb(t.primaryHover), align: "center" });
    const rowsXml: string[] = [];
    const merges: string[] = [];

    // header row(s)
    if (groupRow) {
        const top: string[] = [], bottom: string[] = [];
        for (const g of x.groups!) {
            if (g.label) {
                for (let k = 0; k < g.span; k++) {
                    const ci = g.start + k;
                    top.push(k === 0 ? strCell(`${colRef(ci)}1`, band, g.label) : `<c r="${colRef(ci)}1" s="${band}"/>`);
                    bottom.push(strCell(`${colRef(ci)}2`, head(alignOf(x.cols[ci])), x.cols[ci].name));
                }
                if (g.span > 1) merges.push(`${colRef(g.start)}1:${colRef(g.start + g.span - 1)}1`);
            } else {
                const ci = g.start;
                top.push(strCell(`${colRef(ci)}1`, head(alignOf(x.cols[ci])), x.cols[ci].name));
                bottom.push(`<c r="${colRef(ci)}2" s="${head()}"/>`);
                merges.push(`${colRef(ci)}1:${colRef(ci)}2`);
            }
        }
        rowsXml.push(`<row r="1" ht="20" customHeight="1">${top.join("")}</row>`, `<row r="2" ht="30" customHeight="1">${bottom.join("")}</row>`);
    } else {
        rowsXml.push(`<row r="1" ht="30" customHeight="1">${x.cols.map((c, ci) => strCell(`${colRef(ci)}1`, head(alignOf(c)), c.name)).join("")}</row>`);
    }

    // data rows
    let r = headerRows;
    for (const ri of x.indices) {
        r++;
        const row = x.rows[ri];
        const cells: string[] = [];
        x.cols.forEach((col, ci) => {
            const ref = `${colRef(ci)}${r}`;
            const cell = row.cells[col.index];
            const colors = flatCellColors(cell, col, t);
            const s = book.id({ font: argb(colors.font), fill: argb(colors.fill), numFmt: fmts[ci], align: alignOf(col), wrap: col.wrap });
            if (!cell || cell.blank) { if (colors.fill || colors.font) cells.push(`<c r="${ref}" s="${s}"/>`); return; }
            const link = (col.type === "url" ? String(cell.raw ?? "") : null) || (col.linkUrl ? x.linkFor(col, row) : null);
            if (col.kind === "number" && cell.num !== null) cells.push(`<c r="${ref}" s="${s}"><v>${cell.num}</v></c>`);
            else if (col.type === "date" && cell.num !== null) cells.push(`<c r="${ref}" s="${s}"><v>${excelSerial(cell.num)}</v></c>`);
            else if (link && /^https?:\/\//i.test(link)) cells.push(linkCell(ref, s, link, cell.text));
            else cells.push(strCell(ref, s, cell.text));
        });
        rowsXml.push(`<row r="${r}">${cells.join("")}</row>`);
    }
    const lastData = r;

    // total row
    if (x.total) {
        r++;
        const cells = x.cols.map((col, ci) => {
            const ref = `${colRef(ci)}${r}`;
            const fmt = x.total!.kinds[ci] === "count" ? "#,##0" : fmts[ci];
            const s = book.id({ font: argb(t.ink), bold: true, topRule: true, numFmt: ci === 0 ? null : fmt, align: ci === 0 ? undefined : alignOf(col) });
            if (ci === 0) return strCell(ref, s, x.total!.label || "Total");
            const v = x.total!.values[ci];
            return v === null || v === undefined ? `<c r="${ref}" s="${s}"/>` : `<c r="${ref}" s="${s}"><v>${v}</v></c>`;
        });
        rowsXml.push(`<row r="${r}">${cells.join("")}</row>`);
    }

    // data bars for Bar columns
    const cf: string[] = [];
    let prio = 1;
    x.cols.forEach((col, ci) => {
        if (col.display !== "bar" || lastData <= headerRows) return;
        const ref = `${colRef(ci)}${headerRows + 1}:${colRef(ci)}${lastData}`;
        const color = argb(col.constAccent) ?? argb(t.primary);
        const lo = '<cfvo type="num" val="0"/>';
        const hi = col.barMax > 0 ? `<cfvo type="num" val="${col.barMax}"/>` : col.isPercent ? '<cfvo type="num" val="1"/>' : '<cfvo type="max"/>';
        cf.push(`<conditionalFormatting sqref="${ref}"><cfRule type="dataBar" priority="${prio++}"><dataBar>${lo}${hi}<color rgb="${color}"/></dataBar></cfRule></conditionalFormatting>`);
    });

    const frozen = Math.max(0, Math.min(x.frozen, n));
    const pane = `<pane${frozen ? ` xSplit="${frozen}"` : ""} ySplit="${headerRows}" topLeftCell="${colRef(frozen)}${headerRows + 1}" activePane="${frozen ? "bottomRight" : "bottomLeft"}" state="frozen"/>`;
    const colsXml = x.cols.map((_c, ci) => `<col min="${ci + 1}" max="${ci + 1}" width="${Math.max(6, Math.round((x.widths[ci] || 100) / 7 * 10) / 10)}" customWidth="1"/>`).join("");
    const lastCol = colRef(Math.max(0, n - 1));
    const sheet = XML_HEAD
        + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        + `<dimension ref="A1:${lastCol}${Math.max(r, 1)}"/>`
        + `<sheetViews><sheetView workbookViewId="0" showGridLines="0">${pane}</sheetView></sheetViews>`
        + '<sheetFormatPr defaultRowHeight="18" customHeight="1"/>'
        + `<cols>${colsXml}</cols>`
        + `<sheetData>${rowsXml.join("")}</sheetData>`
        + (n ? `<autoFilter ref="A${headerRows}:${lastCol}${Math.max(lastData, headerRows)}"/>` : "")
        + (merges.length ? `<mergeCells count="${merges.length}">${merges.map(m => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>` : "")
        + cf.join("")
        + '<pageMargins left="0.5" right="0.5" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>'
        + "</worksheet>";

    const name = (x.sheetName || "Table").replace(/[[\]:*?/\\]/g, " ").slice(0, 31).trim() || "Table";
    return {
        "[Content_Types].xml": XML_HEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            + '<Default Extension="xml" ContentType="application/xml"/>'
            + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
            + "</Types>",
        "_rels/.rels": XML_HEAD + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
        "xl/workbook.xml": XML_HEAD + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            + `<sheets><sheet name="${esc(name)}" sheetId="1" r:id="rId1"/></sheets>`
            + (n ? `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${esc(name.replace(/'/g, "''"))}'!$A$${headerRows}:$${lastCol}$${Math.max(lastData, headerRows)}</definedName></definedNames>` : "")
            + "</workbook>",
        "xl/_rels/workbook.xml.rels": XML_HEAD + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
            + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
        "xl/styles.xml": book.xml(),
        "xl/worksheets/sheet1.xml": sheet
    };
}

export function buildXlsx<Id>(x: ExportInput<Id>): Uint8Array {
    const parts = buildXlsxParts(x);
    const files: Record<string, Uint8Array> = {};
    for (const [k, v] of Object.entries(parts)) files[k] = strToU8(v);
    return zipSync(files, { level: 6 });
}

/** Uint8Array → base64 (chunked, no stack overflow on large files). */
export function toBase64(u8: Uint8Array): string {
    let s = "";
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(u8.subarray(i, i + 0x8000)));
    return btoa(s);
}

export const MAX_EXPORT_BYTES = 30 * 1024 * 1024;
