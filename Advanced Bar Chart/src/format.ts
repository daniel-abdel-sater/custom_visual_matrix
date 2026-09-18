"use strict";

import powerbi from "powerbi-visuals-api";
import { valueFormatter } from "powerbi-visuals-utils-formattingutils";

import DataViewMetadataColumn = powerbi.DataViewMetadataColumn;
import { Cell } from "./dataParser";

export type Formatter = (v: Cell) => string;

/**
 * Formatter that honours the column's own format string.
 * displayUnits follows Power BI's labelDisplayUnits: 0 = Auto (unit picked from maxAbs), 1 = None, 1000 = K…
 */
export function columnFormatter(col: DataViewMetadataColumn | undefined, culture: string,
    displayUnits = 1, decimals: number | null = null, maxAbs = 0): Formatter {
    const f = valueFormatter.create({
        format: col?.format,
        value: displayUnits === 0 ? maxAbs : displayUnits,
        precision: decimals ?? undefined,
        cultureSelector: culture
    });
    return v => (v === null || v === undefined ? "" : f.format(v));
}

export function percentFormatter(decimals: number, culture: string): Formatter {
    const f = valueFormatter.create({ format: decimals > 0 ? "0." + "0".repeat(decimals) + "%" : "0%", cultureSelector: culture });
    return v => (v === null || v === undefined ? "" : f.format(v));
}

export function toNumber(v: Cell): number | null {
    if (typeof v === "number") return isFinite(v) ? v : null;
    if (v === null || v === undefined || v === "" || typeof v === "boolean") return null;
    if (v instanceof Date) return v.getTime();
    const n = Number(v);
    return isFinite(n) ? n : null;
}

/* ───────────── Axis type detection + natural sort (generic-pbi-axis-aware-parse-and-sort) ───────────── */

export type AxisType = "date" | "number" | "text";

const MONTHS: Record<string, number> = (() => {
    const m: Record<string, number> = {};
    ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"]
        .forEach((n, i) => { m[n] = i; m[n.slice(0, 3)] = i; });
    return m;
})();

export function parseDateLike(raw: string): number | undefined {
    const s = raw.trim();
    if (!s) return undefined;
    let m = s.match(/^(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?$/);
    if (m) return Date.UTC(+m[1], +m[2] - 1, +(m[3] || "1"));
    m = s.match(/^([A-Za-z]+)[\s\-/](\d{4})$/);
    if (m && MONTHS[m[1].toLowerCase()] !== undefined) return Date.UTC(+m[2], MONTHS[m[1].toLowerCase()], 1);
    m = s.match(/^(\d{4})[\s\-/]([A-Za-z]+)$/);
    if (m && MONTHS[m[2].toLowerCase()] !== undefined) return Date.UTC(+m[1], MONTHS[m[2].toLowerCase()], 1);
    const t = Date.parse(s);
    return isNaN(t) ? undefined : t;
}

/** Metadata flags first, then the format string, then 80 % sample voting. */
export function detectAxisType(col: DataViewMetadataColumn, samples: Cell[]): AxisType {
    if (col.type?.dateTime) return "date";
    if (col.type?.numeric || col.type?.integer) return "number";
    if (/\b(yyyy|mmmm|mmm|ddd|dddd)\b/.test((col.format ?? "").toLowerCase())) return "date";
    let date = 0, num = 0, text = 0;
    for (const v of samples) {
        if (v === null || v === undefined) continue;
        if (v instanceof Date) { date++; continue; }
        if (typeof v === "number" && isFinite(v)) { num++; continue; }
        const s = String(v).trim();
        if (!s) continue;
        if (/^-?\d+(\.\d+)?$/.test(s)) num++;
        else if (parseDateLike(s) !== undefined) date++;
        else text++;
    }
    const total = date + num + text;
    if (!total) return "text";
    if (date / total >= 0.8) return "date";
    if (num / total >= 0.8) return "number";
    return "text";
}

/** Comparable key for natural axis ordering; undefined sorts last. */
export function axisSortKey(raw: Cell, type: AxisType): number | string | undefined {
    if (raw === null || raw === undefined) return undefined;
    if (type === "date") {
        if (raw instanceof Date) return raw.getTime();
        if (typeof raw === "number") return raw;
        return parseDateLike(String(raw));
    }
    if (type === "number") {
        const n = typeof raw === "number" ? raw : Number(String(raw).trim());
        return isFinite(n) ? n : undefined;
    }
    return String(raw);
}

export function compareAxisKeys(a: number | string | undefined, b: number | string | undefined): number {
    if (a === undefined && b === undefined) return 0;
    if (a === undefined) return 1;
    if (b === undefined) return -1;
    if (typeof a === "number" && typeof b === "number") return a - b;
    return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}
