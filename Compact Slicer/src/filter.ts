import powerbi from "powerbi-visuals-api";
import { AdvancedFilter, IAdvancedFilterCondition, IFilterColumnTarget } from "powerbi-models";
import { Op, FieldMode, SlicerState } from "./types";

// ─── Date helpers ──────────────────────────────────────────────────────────────

export const DAY_MS = 86_400_000;

/** Parse ISO "YYYY-MM-DD" to local-midnight ms. T00:00:00 prevents UTC-shift on some engines. */
export function toMs(iso: string): number | null {
    if (!iso) return null;
    const t = new Date(iso + "T00:00:00").getTime();
    return isNaN(t) ? null : t;
}

/** ms → "YYYY-MM-DD" (local date) */
export function toIso(ms: number): string {
    if (ms == null || isNaN(ms)) return "";
    const d = new Date(ms);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${dd}`;
}

export function snapToDay(ms: number): number {
    return Math.round(ms / DAY_MS) * DAY_MS;
}

export function startOfMonth(d: Date): Date {
    return new Date(d.getFullYear(), d.getMonth(), 1, 12, 0, 0, 0);
}

export function endOfMonth(d: Date): Date {
    return new Date(d.getFullYear(), d.getMonth() + 1, 0, 12, 0, 0, 0);
}

/** Format a Date for display in reset-menu tooltip (e.g. "14 May 2025") */
export function formatDateDisplay(d: Date): string {
    const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

// ─── Numeric helpers ───────────────────────────────────────────────────────────

export function niceMin(v: number): number {
    if (v === 0) return 0;
    const abs = Math.abs(v);
    if (abs >= 1000) return Math.floor(v / 1000) * 1000;
    if (abs >= 100)  return Math.floor(v / 100) * 100;
    if (abs >= 10)   return Math.floor(v / 10) * 10;
    return Math.floor(v);
}

export function niceMax(v: number): number {
    if (v === 0) return 0;
    const abs = Math.abs(v);
    if (abs >= 1000) return Math.ceil(v / 1000) * 1000;
    if (abs >= 100)  return Math.ceil(v / 100) * 100;
    if (abs >= 10)   return Math.ceil(v / 10) * 10;
    return Math.ceil(v);
}

export function snapNumeric(value: number, domain: [number, number]): number {
    const range = Math.abs(domain[1] - domain[0]);
    const step = range > 200 ? 10 : range > 20 ? 1 : 0.01;
    return Math.round(value / step) * step;
}

// ─── Filter construction ───────────────────────────────────────────────────────

export function buildNumericFilter(
    op: Op,
    a: number,
    b: number,
    target: IFilterColumnTarget
): AdvancedFilter {
    const conditions: IAdvancedFilterCondition[] = [];
    switch (op) {
        case "between":
            conditions.push({ operator: "GreaterThanOrEqual", value: a });
            conditions.push({ operator: "LessThanOrEqual",    value: b });
            break;
        case "gt":
            conditions.push({ operator: "GreaterThan", value: a });
            break;
        case "gte":
            conditions.push({ operator: "GreaterThanOrEqual", value: a });
            break;
        case "lt":
            conditions.push({ operator: "LessThan", value: a });
            break;
        case "lte":
            conditions.push({ operator: "LessThanOrEqual", value: a });
            break;
        case "eq":
            conditions.push({ operator: "Is", value: a });
            break;
    }
    return new AdvancedFilter(target as any, "And", conditions);
}

export function buildDateFilter(
    op: Op,
    a: string,
    b: string,
    target: IFilterColumnTarget
): AdvancedFilter | null {
    const aMs = toMs(a);
    if (aMs == null) return null;

    const aDate = new Date(a + "T00:00:00");
    const bDate = b ? new Date(b + "T00:00:00") : null;

    const endOfDay = (d: Date) =>
        new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

    const conditions: IAdvancedFilterCondition[] = [];
    switch (op) {
        case "between":
            if (!bDate) return null;
            conditions.push({ operator: "GreaterThanOrEqual", value: aDate });
            conditions.push({ operator: "LessThanOrEqual",    value: endOfDay(bDate) });
            break;
        case "gt":
            // strictly after the chosen day → value > 23:59:59.999 of that day
            conditions.push({ operator: "GreaterThan", value: endOfDay(aDate) });
            break;
        case "gte":
            // on or after the chosen day → value >= 00:00:00 of that day
            conditions.push({ operator: "GreaterThanOrEqual", value: aDate });
            break;
        case "lt":
            // strictly before the chosen day → value < 00:00:00 of that day
            conditions.push({ operator: "LessThan", value: aDate });
            break;
        case "lte":
            // on or before the chosen day → value <= 23:59:59.999 of that day
            conditions.push({ operator: "LessThanOrEqual", value: endOfDay(aDate) });
            break;
        case "eq":
            // exactly this day → between 00:00 and 23:59:59.999
            conditions.push({ operator: "GreaterThanOrEqual", value: aDate });
            conditions.push({ operator: "LessThanOrEqual",    value: endOfDay(aDate) });
            break;
    }
    return new AdvancedFilter(target as any, "And", conditions);
}

/**
 * Outbound filtering — applies a filter from THIS visual to other visuals.
 * Uses FilterAction.merge so other visuals' filters are preserved.
 */
export function applyFilter(host: powerbi.extensibility.visual.IVisualHost, filter: AdvancedFilter): void {
    host.applyJsonFilter(filter as any, "general", "filter", powerbi.FilterAction.merge);
}

/**
 * Outbound filter clear — removes THIS visual's filter from the host so
 * downstream visuals stop being filtered by this slicer.
 */
export function clearFilter(host: powerbi.extensibility.visual.IVisualHost): void {
    host.applyJsonFilter(null, "general", "filter", powerbi.FilterAction.remove);
}

// ─── Read existing filter ──────────────────────────────────────────────────────

export function readExistingFilter(raw: any, mode: FieldMode): SlicerState | null {
    if (!raw) return null;
    try {
        const f = typeof raw === "string" ? JSON.parse(raw) : raw;
        const conditions: any[] = f?.conditions ?? [];
        if (!conditions.length) return null;

        const opStr = f?.logicalOperator ?? "And";
        const conds = conditions;

        if (mode === "numeric") {
            // Detect op from conditions
            if (conds.length === 2 && conds[0]?.operator === "GreaterThanOrEqual") {
                return { op: "between", a: String(conds[0].value ?? ""), b: String(conds[1].value ?? "") };
            }
            if (conds.length === 1) {
                const c = conds[0];
                if (c.operator === "GreaterThan")        return { op: "gt",  a: String(c.value ?? ""), b: "" };
                if (c.operator === "GreaterThanOrEqual") return { op: "gte", a: String(c.value ?? ""), b: "" };
                if (c.operator === "LessThan")           return { op: "lt",  a: String(c.value ?? ""), b: "" };
                if (c.operator === "LessThanOrEqual")    return { op: "lte", a: String(c.value ?? ""), b: "" };
                if (c.operator === "Is")                 return { op: "eq",  a: String(c.value ?? ""), b: "" };
            }
        } else {
            // Date — values are Date objects or ISO strings
            const toDateStr = (v: any): string => {
                if (!v) return "";
                const d = v instanceof Date ? v : new Date(v);
                return isNaN(d.getTime()) ? "" : toIso(d.getTime());
            };
            if (conds.length === 2 && conds[0]?.operator === "GreaterThanOrEqual") {
                return { op: "between", a: toDateStr(conds[0].value), b: toDateStr(conds[1].value) };
            }
            if (conds.length === 1) {
                const c = conds[0];
                if (c.operator === "GreaterThan")        return { op: "gt",  a: toDateStr(c.value), b: "" };
                if (c.operator === "GreaterThanOrEqual") return { op: "gte", a: toDateStr(c.value), b: "" };
                if (c.operator === "LessThan")           return { op: "lt",  a: toDateStr(c.value), b: "" };
                if (c.operator === "LessThanOrEqual")    return { op: "lte", a: toDateStr(c.value), b: "" };
            }
            // eq is stored as 2-condition between on same day
            if (conds.length === 2 && conds[0]?.operator === "GreaterThanOrEqual" && conds[1]?.operator === "LessThanOrEqual") {
                const da = toDateStr(conds[0].value);
                const db = toDateStr(conds[1].value);
                if (da === db) return { op: "eq", a: da, b: "" };
                return { op: "between", a: da, b: db };
            }
        }
    } catch {
        // malformed — ignore
    }
    return null;
}

// ─── Filter target from dataView ───────────────────────────────────────────────
//
// Derives the { table, column } pair that PBI needs to apply a JSON filter.
// Uses Microsoft's documented pattern: table = before-first-dot of queryName,
// column = source.displayName.

export function getFilterTarget(dv: powerbi.DataView): IFilterColumnTarget | null {
    try {
        const cats = dv?.categorical?.categories;
        if (!cats?.length) return null;
        const src = cats[0].source;
        const queryName  = (src.queryName ?? "").trim();
        const displayName = src.displayName ?? "";
        const firstDot = queryName.indexOf(".");
        if (firstDot < 0) return null;
        return {
            table:  queryName.substring(0, firstDot),
            column: displayName
        };
    } catch {
        return null;
    }
}
