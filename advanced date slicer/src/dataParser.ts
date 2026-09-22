"use strict";

import powerbi from "powerbi-visuals-api";
import DataView = powerbi.DataView;
import DataViewMetadataColumn = powerbi.DataViewMetadataColumn;
import { parseWeekStartName, WeekStart } from "./presets";

export interface DateColumnInfo {
    /** queryName e.g. "DimDate.Date" */
    queryName: string;
    /** schemaName e.g. "DimDate" */
    table: string;
    /** column name e.g. "Date" */
    column: string;
    /** displayName from the field well */
    displayName: string;
}

export interface ParseResult {
    /** True if a date column is bound and the data view is usable. */
    ok: boolean;

    /** Reason text when !ok. */
    error?: string;

    /** Sorted, de-duplicated, NOON-anchored local dates from the bound column. */
    dates: Date[];

    /** Lower bound for the slider (data min unless behavior overrides). */
    minDate: Date;

    /** Upper bound for the slider (data max unless behavior overrides). */
    maxDate: Date;

    /** Default selection range if defaultSelection role is bound and resolvable. */
    defaultRange?: [Date, Date];

    /** True when the user has bound the defaultSelection role, regardless of
     *  whether it produced a valid date range. Lets the visual distinguish
     *  "no default ever bound" (full range = OK) from "default bound but
     *  produced nothing valid" (deselect). */
    defaultBindingActive?: boolean;

    /** Override for the format-pane Week Starts On dropdown, parsed from weekStartField. */
    weekStartOverride?: WeekStart;

    /** First non-blank value of the customLabel role (fallback). */
    customLabel?: string;
    /** Per-row labels keyed by `dayKey` of the date column. Lets the visual
     *  show labels filtered by the current slicer selection (e.g. show the
     *  "week 51" label when only week-51 dates are selected, "week 51 → week
     *  52" when spanning two). */
    customLabelByDay?: Map<number, string>;

    /** Per-day numeric values for the histogram bars, keyed by `dayKey`. Set
     *  when the `barValue` measure is bound. The visual aggregates these
     *  per granularity bucket to compute bar heights. */
    barValueByDay?: Map<number, number>;

    /** Field info needed for filter target. Undefined when ok = false. */
    column?: DateColumnInfo;

    /** displayName of the bound date column for the auto-scope label. */
    columnDisplayName?: string;

    /** PBI format string of the bound date column (e.g. `"yyyy-MM-dd"`,
     *  `"MMM d, yyyy"`). Used by the readout/axis-label formatter so the
     *  visual respects the model's date format when the user hasn't picked
     *  a specific format in the format pane. */
    dateFormat?: string;
}

/** True if the column metadata says the column is a date / dateTime. */
export function isDateColumn(meta: DataViewMetadataColumn | undefined): boolean {
    if (!meta) return false;
    const t: any = meta.type;
    if (!t) return false;
    return t.dateTime === true || t.temporal === true;
}

/**
 * Build a NOON-anchored local Date for the same calendar day.
 * Anchoring at noon gives an 11h59m buffer from any DST hour-jump,
 * so the boundary can never cross to a neighbouring day after PBI
 * normalises to UTC for filter evaluation.
 */
export function localNoon(year: number, month: number, day: number): Date {
    return new Date(year, month, day, 12, 0, 0, 0);
}

/** Strip a Date down to its local Y-M-D and reanchor to local noon. */
export function toNoon(d: Date): Date {
    return localNoon(d.getFullYear(), d.getMonth(), d.getDate());
}

/** yyyymmdd integer key for a noon-anchored date, used for de-dup and equality. */
export function dayKey(d: Date): number {
    return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}

export function parseDataView(dv: DataView | undefined): ParseResult {
    const empty: ParseResult = { ok: false, dates: [], minDate: localNoon(2026, 0, 1), maxDate: localNoon(2026, 0, 31) };

    const cat = dv?.categorical;
    const cats0 = cat?.categories?.[0];
    if (!cats0 || !cats0.values || cats0.values.length === 0) {
        return { ...empty, error: "Bind a Date column to see the slicer." };
    }

    if (!isDateColumn(cats0.source)) {
        return { ...empty, error: "The bound column must be a Date / DateTime type. Please bind a date field." };
    }

    const seen = new Map<number, Date>();
    for (const raw of cats0.values) {
        if (!(raw instanceof Date)) continue;
        const noon = toNoon(raw);
        const k = dayKey(noon);
        if (!seen.has(k)) seen.set(k, noon);
    }

    const dates = [...seen.values()].sort((a, b) => a.getTime() - b.getTime());
    if (dates.length === 0) {
        return { ...empty, error: "No valid dates found in the bound column." };
    }

    const minDate = dates[0];
    const maxDate = dates[dates.length - 1];

    const expr: any = (cats0.source as any).expr || (cats0.source as any).queryName;
    const queryName = String(cats0.source.queryName || "");
    const splitIdx = queryName.indexOf(".");
    const table = splitIdx > 0 ? queryName.slice(0, splitIdx) : queryName;
    const column = splitIdx > 0 ? queryName.slice(splitIdx + 1) : "Date";

    const result: ParseResult = {
        ok: true,
        dates,
        minDate,
        maxDate,
        column: { queryName, table, column, displayName: cats0.source.displayName || column },
        columnDisplayName: cats0.source.displayName || column,
        dateFormat: typeof cats0.source.format === "string" && cats0.source.format.length > 0
            ? cats0.source.format
            : undefined
    };

    result.defaultBindingActive = hasDefaultSelectionBinding(dv);
    const defaultDates = readDefaultSelectionDates(dv);
    if (defaultDates && defaultDates.length > 0) {
        const sorted = defaultDates.slice().sort((a, b) => a.getTime() - b.getTime());
        result.defaultRange = [sorted[0], sorted[sorted.length - 1]];
    }

    const wsOverride = readFirstStringFromRole(dv, "weekStartField");
    if (wsOverride) {
        const parsed = parseWeekStartName(wsOverride);
        if (parsed) result.weekStartOverride = parsed;
    }

    const cl = readCustomLabel(dv);
    if (cl.text) result.customLabel = cl.text;
    if (cl.byDay && cl.byDay.size > 0) result.customLabelByDay = cl.byDay;

    const bv = readBarValueByDay(dv);
    if (bv && bv.size > 0) result.barValueByDay = bv;

    void expr;
    return result;
}

/**
 * Read the customLabel role into a date→label map AND a fallback first-value
 * string. Pairs each value column entry with the corresponding date in
 * `categories[0].values[i]` so the visual can look up labels by day.
 */
function readCustomLabel(dv: DataView | undefined): { text?: string; byDay?: Map<number, string> } {
    const cats0 = dv?.categorical?.categories?.[0];
    const valueColumns = dv?.categorical?.values;
    if (!cats0 || !valueColumns) return {};
    const byDay = new Map<number, string>();
    let firstText: string | undefined;
    for (const col of valueColumns) {
        if (!col.source.roles?.["customLabel"]) continue;
        for (let i = 0; i < col.values.length; i++) {
            const v = col.values[i];
            if (v == null) continue;
            const s = String(v).trim();
            if (!s) continue;
            const dateRaw = cats0.values[i];
            if (dateRaw instanceof Date) byDay.set(dayKey(toNoon(dateRaw)), s);
            if (firstText === undefined) firstText = s;
        }
        break; // only one customLabel role expected
    }
    return { text: firstText, byDay };
}

/** Build a Map<dayKey, number> from the bound `barValue` measure. */
function readBarValueByDay(dv: DataView | undefined): Map<number, number> | undefined {
    const cats0 = dv?.categorical?.categories?.[0];
    const valueColumns = dv?.categorical?.values;
    if (!cats0 || !valueColumns) return undefined;
    const out = new Map<number, number>();
    for (const col of valueColumns) {
        if (!col.source.roles?.["barValue"]) continue;
        for (let i = 0; i < col.values.length; i++) {
            const v = col.values[i];
            if (v == null) continue;
            const n = Number(v);
            if (!isFinite(n)) continue;
            const dateRaw = cats0.values[i];
            if (dateRaw instanceof Date) out.set(dayKey(toNoon(dateRaw)), n);
        }
        break;
    }
    return out.size > 0 ? out : undefined;
}

/** Return the first non-blank string value of a bound role, scanning value columns. */
function readFirstStringFromRole(dv: DataView | undefined, role: string): string | undefined {
    const valueColumns = dv?.categorical?.values;
    if (!valueColumns) return undefined;
    for (const col of valueColumns) {
        if (!col.source.roles?.[role]) continue;
        for (const v of col.values) {
            if (v == null) continue;
            const s = String(v).trim();
            if (s.length > 0) return s;
        }
    }
    return undefined;
}

/**
 * Read the optional 'defaultSelection' role. If bound as a measure or column
 * whose values are dates, return the unique noon-anchored dates.
 */
function readDefaultSelectionDates(dv: DataView | undefined): Date[] | undefined {
    const out: Date[] = [];
    const seen = new Set<number>();
    const push = (d: Date) => {
        const noon = toNoon(d);
        const k = dayKey(noon);
        if (!seen.has(k)) { seen.add(k); out.push(noon); }
    };

    /**
     * Coerce a raw value to a Date.
     * - `Date` instance: used directly.
     * - Numeric: treated as a date-serial (ms since epoch OR an Excel-style
     *   serial day count) — only when the role-bearing column is flagged
     *   dateTime/temporal. We DON'T want to mistake `1` from a flag-style
     *   measure for an epoch date.
     * - String: parsed via Date constructor; only accepted when the parsed
     *   result is a valid date AND the column is flagged dateTime.
     * - Anything else: ignored.
     *
     * Type metadata is consulted as a SAFEGUARD against numeric flag
     * measures (returning 1/0). If the column is explicitly date-typed we
     * trust it; otherwise we only accept native `Date` instances.
     */
    const coerce = (raw: unknown, isDate: boolean): Date | undefined => {
        if (raw instanceof Date) return isFinite(raw.getTime()) ? raw : undefined;
        if (!isDate) return undefined;
        if (typeof raw === "number" && isFinite(raw)) {
            // Heuristic: if value is small (< 1e6), treat as Excel serial
            // (days since 1899-12-30). If large, treat as ms since epoch.
            if (raw > 1e10) return new Date(raw);
            const epoch = new Date(Date.UTC(1899, 11, 30));
            return new Date(epoch.getTime() + raw * 86400000);
        }
        if (typeof raw === "string") {
            const d = new Date(raw);
            return isFinite(d.getTime()) ? d : undefined;
        }
        return undefined;
    };

    const valueColumns = dv?.categorical?.values;
    const cats0 = dv?.categorical?.categories?.[0];
    if (valueColumns) {
        for (const col of valueColumns) {
            if (!col.source.roles?.["defaultSelection"]) continue;
            const isDate = isDateColumn(col.source);
            for (let i = 0; i < col.values.length; i++) {
                const v = col.values[i];
                if (v == null) continue;
                const d = coerce(v, isDate);
                if (d) { push(d); continue; }
                // Flag-style measure: numeric non-zero ⇒ "include this row's
                // date in the default selection". Lets authors write
                // `IF (cond, 1, 0)` instead of `IF (cond, [Date])`.
                if (typeof v === "number" && v !== 0 && isFinite(v) && cats0) {
                    const dateRaw = cats0.values[i];
                    if (dateRaw instanceof Date) push(dateRaw);
                }
            }
        }
    }

    return out.length > 0 ? out : undefined;
}

/** True when ANY value column is bound to the defaultSelection role. */
function hasDefaultSelectionBinding(dv: DataView | undefined): boolean {
    const cols = dv?.categorical?.values;
    if (!cols) return false;
    for (const c of cols) if (c.source.roles?.["defaultSelection"]) return true;
    return false;
}
