"use strict";

import powerbi from "powerbi-visuals-api";
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import { DateColumnInfo, toNoon, localNoon } from "./dataParser";

interface IFilterColumnTarget {
    table: string;
    column: string;
}

interface IAdvancedFilterCondition {
    operator: "GreaterThanOrEqual" | "LessThanOrEqual" | "GreaterThan" | "LessThan" | "Is" | "IsNot";
    value: string | number | boolean | Date | null;
}

/**
 * Plain JSON-shape advanced filter — equivalent to `new AdvancedFilter(target, op, conds)`
 * from `powerbi-models`, inlined to avoid that package's broken npm tarball
 * (1.15.x ships without its `dist/` folder).
 */
export interface AdvancedFilterJson {
    // eslint-disable-next-line powerbi-visuals/no-http-string
    $schema: "http://powerbi.com/product/schema#advanced";
    target: IFilterColumnTarget;
    logicalOperator: "And" | "Or";
    conditions: IAdvancedFilterCondition[];
    filterType: 0;
}

/**
 * Build an Advanced filter that selects rows where
 *   column >= startOfDay(start) AND column <= endOfDay(end).
 *
 * Why start-of-day / end-of-day rather than noon-anchored?
 * Date dimension tables typically store dates at midnight (local or UTC),
 * so a noon-anchored lower bound excludes the very first day's rows
 * (`row 00:00 >= filter 12:00` is false). Using local midnight as the
 * lower bound includes the first day; 23:59:59.999 as the upper bound
 * excludes the day after.
 *
 * DST safety: each boundary is constructed via the Date constructor with
 * (year, month, day, hour, minute) components — the OS resolves the
 * correct UTC moment for the requested calendar wall-clock time, including
 * across DST transitions. We never do millisecond arithmetic across day
 * boundaries (the canonical "selected March, April 1 leaks in" cause).
 */
export function buildDateRangeFilter(
    column: DateColumnInfo,
    start: Date,
    end: Date
): AdvancedFilterJson {
    const lo = new Date(start.getFullYear(), start.getMonth(), start.getDate(), 0, 0, 0, 0);
    const hi = new Date(end.getFullYear(),   end.getMonth(),   end.getDate(),   23, 59, 59, 999);

    return {
        // eslint-disable-next-line powerbi-visuals/no-http-string
        $schema: "http://powerbi.com/product/schema#advanced",
        target: { table: column.table, column: column.column },
        logicalOperator: "And",
        conditions: [
            { operator: "GreaterThanOrEqual", value: lo },
            { operator: "LessThanOrEqual",    value: hi }
        ],
        filterType: 0
    };
}

/** Apply the filter via the host. */
export function applyFilter(host: IVisualHost, filter: AdvancedFilterJson | null): void {
    if (filter) {
        host.applyJsonFilter(filter as unknown as powerbi.IFilter, "general", "filter", powerbi.FilterAction.merge);
    } else {
        host.applyJsonFilter(null, "general", "filter", powerbi.FilterAction.remove);
    }
}

/**
 * Try to read a previously-applied date filter from the dataView.
 * Accepts either a single filter object (the shape PBI puts at
 * `dv.metadata.objects.general.filter`) or an array of filters
 * (the shape `options.jsonFilters` uses) — both are handled.
 * Returns the [start, end] noon-anchored pair when present, else null.
 */
export function readExistingFilter(input: unknown): [Date, Date] | null {
    if (!input) return null;
    const list: unknown[] = Array.isArray(input) ? input : [input];
    for (const f of list) {
        const af = f as { conditions?: IAdvancedFilterCondition[]; logicalOperator?: string } | null | undefined;
        if (!af || !af.conditions || af.conditions.length < 2) continue;
        const ge = af.conditions.find(c => c.operator === "GreaterThanOrEqual");
        const le = af.conditions.find(c => c.operator === "LessThanOrEqual");
        if (!ge || !le) continue;
        const start = parseDateLike(ge.value);
        const end   = parseDateLike(le.value);
        if (start && end) return [toNoon(start), toNoon(end)];
    }
    return null;
}

function parseDateLike(v: unknown): Date | null {
    if (v instanceof Date) return v;
    if (typeof v === "string" || typeof v === "number") {
        const d = new Date(v);
        return isNaN(d.getTime()) ? null : d;
    }
    return null;
}

export { localNoon, toNoon };
