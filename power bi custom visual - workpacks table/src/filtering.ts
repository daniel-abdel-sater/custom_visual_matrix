/* Column search (spec §7). Pure. All column searches are combined with AND; bulk terms with OR. */

import { ColumnFilter, ColumnModel, DateOp, NumOp, RowModel, SearchKind } from "./types";

export const SEARCH_KINDS: Array<{ kind: SearchKind; label: string; name: string }> = [
    { kind: "contains", label: "∗a∗", name: "Contains" },
    { kind: "notContains", label: "≠∗", name: "Does not contain" },
    { kind: "exact", label: "=", name: "Equals" },
    { kind: "notEqual", label: "≠", name: "Does not equal" },
    { kind: "starts", label: "a∗", name: "Starts with" },
    { kind: "ends", label: "∗a", name: "Ends with" },
    { kind: "notBlank", label: "≠∅", name: "Not blank" },
    { kind: "isEmpty", label: "∅", name: "Is empty" }
];

export const DATE_OPS: Array<{ op: DateOp; label: string; short: string }> = [
    { op: "on", label: "On", short: "=" },
    { op: "ge", label: "On or after", short: "≥" },
    { op: "le", label: "On or before", short: "≤" },
    { op: "between", label: "Between", short: "↔" },
    { op: "notBlank", label: "Not blank", short: "≠ ∅" },
    { op: "isEmpty", label: "Is empty", short: "∅" }
];

/** yyyymmdd for a cell's epoch ms (UTC parts for date-only values, as the cell text uses). */
export function dayKey(ms: number): number {
    const d = new Date(ms);
    const utc = d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0;
    return utc ? d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate()
        : d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}

/** "2026-11-04" → 20261104 (null when empty / invalid). */
export function parseDayInput(s: string): number | null {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((s || "").trim());
    return m ? Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]) : null;
}

export function matchDate(ms: number | null, blank: boolean, op: DateOp, d1: number | null, d2: number | null): boolean {
    if (op === "isEmpty") return blank;
    if (op === "notBlank") return !blank;
    if (op === "between" ? d1 === null && d2 === null : d1 === null) return true;
    if (blank || ms === null) return false;
    const k = dayKey(ms);
    switch (op) {
        case "on": return k === d1;
        case "ge": return k >= d1!;
        case "le": return k <= d1!;
        default: return (d1 === null || k >= d1) && (d2 === null || k <= d2);
    }
}

export function isDateActive(f: ColumnFilter): boolean {
    if (f.dateOp === "isEmpty" || f.dateOp === "notBlank") return true;
    if (f.dateOp === "between") return parseDayInput(f.d1) !== null || parseDayInput(f.d2) !== null;
    return parseDayInput(f.d1) !== null;
}

export const NUM_OPS_FULL: Array<{ op: NumOp; label: string; name: string }> = [
    { op: "eq", label: "=", name: "Equals" },
    { op: "ne", label: "≠", name: "Does not equal" },
    { op: "lt", label: "<", name: "Less than" },
    { op: "gt", label: ">", name: "Greater than" },
    { op: "le", label: "≤", name: "Less than or equal to" },
    { op: "ge", label: "≥", name: "Greater than or equal to" },
    { op: "between", label: "↔", name: "Between" }
];

export const NUM_OPS: Array<{ op: NumOp; label: string }> = [
    { op: "ge", label: "≥" },
    { op: "le", label: "≤" },
    { op: "eq", label: "=" }
];

/** Split on , ; or new line. Lower-cased, trimmed, empties dropped. */
export function parseTerms(text: string, bulk = true): string[] {
    const t = (text || "").trim();
    if (!t) return [];
    const parts = bulk ? t.split(/[,;\n\r]+/) : [t];
    return parts.map(p => p.trim().toLowerCase()).filter(p => p.length > 0);
}

/** Pasted text with line breaks → appended to the box as a comma list. */
export function pasteAsList(current: string, pasted: string): string {
    const lines = pasted.split(/[\r\n]+/).map(s => s.trim()).filter(Boolean);
    const head = current.trim().replace(/[,;]\s*$/, "");
    return [head, ...lines].filter(Boolean).join(", ");
}

export function isNoInputKind(kind: SearchKind): boolean {
    return kind === "notBlank" || kind === "isEmpty";
}

function matchOne(value: string, term: string, kind: SearchKind): boolean {
    switch (kind) {
        case "exact":
        case "notEqual": return value === term;
        case "notContains": return value.includes(term);
        case "starts": return value.startsWith(term);
        case "ends": return value.endsWith(term);
        default: return value.includes(term);
    }
}

export function matchText(lower: string, blank: boolean, terms: string[], kind: SearchKind): boolean {
    if (kind === "notBlank") return !blank;
    if (kind === "isEmpty") return blank;
    if (terms.length === 0) return true;
    // Negative types: the value matches none of the terms (blanks pass).
    if (kind === "notContains" || kind === "notEqual") return blank || !terms.some(t => matchOne(lower, t, kind));
    if (blank) return false;
    return terms.some(t => matchOne(lower, t, kind));
}

/** [start, end) of the first matching part, in the right place for the search type. */
export function highlightRange(text: string, terms: string[], kind: SearchKind): [number, number] | null {
    if (!text || terms.length === 0 || isNoInputKind(kind) || kind === "notContains" || kind === "notEqual") return null;
    const lower = text.toLowerCase();
    for (const t of terms) {
        if (!matchOne(lower, t, kind)) continue;
        if (kind === "ends") return [lower.length - t.length, lower.length];
        if (kind === "starts" || kind === "exact") return [0, t.length];
        const i = lower.indexOf(t);
        return [i, i + t.length];
    }
    return null;
}

/** "1,000" / "1 000" / "−2.5" / "45%" → number. */
export function parseNumber(s: string): number | null {
    let t = (s || "").trim().replace(/[\s,  ]/g, "").replace(/[−–]/g, "-");
    let pct = false;
    if (t.endsWith("%")) { pct = true; t = t.slice(0, -1); }
    if (!t || !/^[-+]?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
    const n = Number(t);
    return isFinite(n) ? (pct ? n / 100 : n) : null;
}

/** Number filter values. "=" allows bulk ("100, 250"); ≥ / ≤ use the first value. */
export function parseNumberTerms(text: string, op: NumOp): number[] {
    const raw = (text || "").trim();
    if (!raw) return [];
    // Bulk split only on ; and new line, plus ", " (comma followed by space) so "1,000" stays one number.
    const parts = op === "eq" || op === "ne" ? raw.split(/[;\n\r]+|,\s+/) : [raw];
    return parts.map(parseNumber).filter((n): n is number => n !== null);
}

/**
 * Percent columns: the user types what they see (50 or 50%), the cell holds 0.5.
 * Values ≤ 1 typed without % on a percent column are ambiguous; we treat a typed number as "points".
 */
export function matchNumber(value: number | null, op: NumOp, terms: number[], isPercent = false, typedPct = false): boolean {
    if (terms.length === 0) return true;
    if (value === null || !isFinite(value)) return false;
    const v = isPercent && !typedPct ? Math.round(value * 100 * 1e6) / 1e6 : value;
    const eps = 1e-9;
    const eq = (t: number): boolean => Math.abs(v - t) < 1e-6 * Math.max(1, Math.abs(t));
    switch (op) {
        case "ge": return v >= terms[0] - eps;
        case "le": return v <= terms[0] + eps;
        case "gt": return v > terms[0] + eps;
        case "lt": return v < terms[0] - eps;
        case "ne": return !terms.some(eq);
        default: return terms.some(eq);
    }
}

/** Number between (inclusive); either end may be open (±Infinity). Blanks never match. */
export function matchBetween(value: number | null, lo: number, hi: number, isPercent = false, typedPct = false): boolean {
    if (value === null || !isFinite(value)) return false;
    const v = isPercent && !typedPct ? Math.round(value * 100 * 1e6) / 1e6 : value;
    return v >= lo - 1e-9 && v <= hi + 1e-9;
}

function hasValues(f: ColumnFilter): boolean {
    return !!f.values && f.values.length > 0;
}

/** The typed / picked part of a filter (excluding the value checklist). */
function typedActive(f: ColumnFilter, col: ColumnModel): boolean {
    if (col.kind === "date") return isDateActive(f);
    if (col.kind === "number") return f.op === "between" ? parseNumber(f.n1) !== null || parseNumber(f.n2) !== null : f.text.trim().length > 0;
    return isNoInputKind(f.kind) || f.text.trim().length > 0;
}

export function isFilterActive(f: ColumnFilter | undefined, col: ColumnModel): boolean {
    if (!f) return false;
    return hasValues(f) || typedActive(f, col);
}

/** Dot (1) or count badge (2+): ticked values plus typed terms. */
export function termCount(f: ColumnFilter | undefined, col: ColumnModel, bulk: boolean): number {
    if (!f || !isFilterActive(f, col)) return 0;
    let n = f.values?.[0] === CHOICE_NOTHING ? 1 : f.values?.length ?? 0;
    if (typedActive(f, col)) {
        if (col.kind === "date" || isNoInputKind(f.kind)) n += 1;
        else if (col.kind === "number") n += f.op === "between" ? 1 : Math.max(1, parseNumberTerms(f.text, f.op).length);
        else n += Math.max(1, parseTerms(f.text, bulk).length);
    }
    return n;
}

interface Prepared {
    col: ColumnModel;
    f: ColumnFilter;
    typed: boolean;
    set: Set<string> | null;
    terms: string[];
    nums: number[];
    typedPct: boolean;
    d1: number | null;
    d2: number | null;
}

function prepare(cols: ColumnModel[], filters: Record<string, ColumnFilter>, bulk: boolean, skipKey?: string): Prepared[] {
    const active: Prepared[] = [];
    for (const col of cols) {
        if (col.key === skipKey) continue;
        const f = filters[col.key];
        if (!isFilterActive(f, col)) continue;
        active.push({
            col, f,
            typed: typedActive(f, col),
            set: hasValues(f) ? new Set(f.values!) : null,
            terms: col.kind !== "number" && col.kind !== "date" ? parseTerms(f.text, bulk) : [],
            nums: col.kind === "number" ? (f.op === "between" ? [parseNumber(f.n1) ?? -Infinity, parseNumber(f.n2) ?? Infinity] : parseNumberTerms(f.text, f.op)) : [],
            typedPct: /%/.test(f.text),
            d1: parseDayInput(f.d1),
            d2: parseDayInput(f.d2)
        });
    }
    return active;
}

function rowPasses<Id>(row: RowModel<Id>, active: Prepared[]): boolean {
    const cells = row.cells;
    for (const p of active) {
        const c = cells[p.col.index];
        if (!c) return false;
        if (p.set && !p.set.has(c.blank ? CHOICE_NONE : c.text)) return false;
        if (!p.typed) continue;
        if (p.col.kind === "date") {
            if (!matchDate(c.num, c.blank, p.f.dateOp, p.d1, p.d2)) return false;
        } else if (p.col.kind === "number") {
            if (p.f.op === "between") {
                if (!matchBetween(c.num, p.nums[0], p.nums[1], p.col.isPercent, /%/.test(p.f.n1 + p.f.n2))) return false;
            } else if (p.nums.length && !matchNumber(c.num, p.f.op, p.nums, p.col.isPercent, p.typedPct)) return false;
        } else if (!matchText(c.lower, c.blank, p.terms, p.f.kind)) return false;
    }
    return true;
}

/** Indices (into `rows`) of the rows that pass every active column search. */
export function filterRows<Id>(rows: RowModel<Id>[], cols: ColumnModel[], filters: Record<string, ColumnFilter>, bulk = true): number[] {
    const active = prepare(cols, filters, bulk);
    const out: number[] = [];
    for (let r = 0; r < rows.length; r++) if (active.length === 0 || rowPasses(rows[r], active)) out.push(r);
    return out;
}

export interface ValueCount { value: string; label: string; count: number; }

/**
 * Distinct values of a column for its checklist, with counts, among the rows that pass the
 * other columns' searches (like Excel). Blanks are listed as "(Blank)".
 */
export function valueCounts<Id>(rows: RowModel<Id>[], cols: ColumnModel[], filters: Record<string, ColumnFilter>, col: ColumnModel, bulk = true): ValueCount[] {
    const active = prepare(cols, filters, bulk, col.key);
    const counts = new Map<string, number>();
    const nums = new Map<string, number>();
    for (const r of rows) {
        if (active.length && !rowPasses(r, active)) continue;
        const c = r.cells[col.index];
        const key = !c || c.blank ? CHOICE_NONE : c.text;
        counts.set(key, (counts.get(key) ?? 0) + 1);
        if (c && !c.blank && c.num !== null && !nums.has(key)) nums.set(key, c.num);
    }
    // Keep ticked values visible even when other searches hide them.
    for (const v of filters[col.key]?.values ?? []) if (v !== CHOICE_NOTHING && !counts.has(v)) counts.set(v, 0);
    const order = col.valueOrder.map(v => v.toLowerCase());
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
    const list = [...counts.entries()].map(([value, count]) => ({ value, label: value === CHOICE_NONE ? "(Blank)" : value, count }));
    list.sort((x, y) => {
        if (x.value === CHOICE_NONE || y.value === CHOICE_NONE) return x.value === CHOICE_NONE ? 1 : -1;
        if (col.kind === "number" || col.kind === "date") return (nums.get(x.value) ?? 0) - (nums.get(y.value) ?? 0);
        if (col.type === "status" && order.length) {
            const ia = order.indexOf(x.value.toLowerCase()), ib = order.indexOf(y.value.toLowerCase());
            if (ia !== ib) return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib);
        }
        return collator.compare(x.label, y.label);
    });
    return list;
}

/** Dropdown value for "blank" in status / icon columns. */
export const CHOICE_NONE = "\u0000none";
/** Checklist with nothing ticked (matches no row). */
export const CHOICE_NOTHING = "\u0000nothing";
