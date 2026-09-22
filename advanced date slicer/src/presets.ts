"use strict";

import { localNoon, toNoon } from "./dataParser";

export type PresetId =
    | "today" | "yesterday"
    | "thisWeek" | "lastWeek"
    | "thisMonth" | "lastMonth"
    | "thisQuarter" | "lastQuarter"
    | "thisYear" | "lastYear"
    | "mtd" | "qtd" | "ytd"
    | "last7" | "last14" | "last30" | "last60" | "last90"
    | "last3Months" | "last6Months" | "last12Months";

export interface PresetDef {
    id: PresetId;
    label: string;
    /** Toggles in PresetsCard (matched by name in settings). */
    settingName: keyof PresetsToggleSet;
    /** Compute the [start, end] range relative to a reference 'today'. */
    range: (today: Date, weekStart: WeekStart) => [Date, Date];
}

export type WeekStart = "sun" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat";

const DOW_INDEX: Record<WeekStart, number> = {
    sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6
};

/** Parse a free-form day-of-week string ("Monday", "mon", "Mon") to WeekStart, or null. */
export function parseWeekStartName(raw: unknown): WeekStart | null {
    if (typeof raw !== "string") return null;
    const s = raw.trim().toLowerCase();
    if (!s) return null;
    if (s.startsWith("sun")) return "sun";
    if (s.startsWith("mon")) return "mon";
    if (s.startsWith("tue")) return "tue";
    if (s.startsWith("wed")) return "wed";
    if (s.startsWith("thu")) return "thu";
    if (s.startsWith("fri")) return "fri";
    if (s.startsWith("sat")) return "sat";
    return null;
}

export interface PresetsToggleSet {
    today: boolean;
    yesterday: boolean;
    thisWeek: boolean;
    lastWeek: boolean;
    thisMonth: boolean;
    lastMonth: boolean;
    thisQuarter: boolean;
    lastQuarter: boolean;
    thisYear: boolean;
    lastYear: boolean;
    mtd: boolean;
    qtd: boolean;
    ytd: boolean;
    last7: boolean;
    last14: boolean;
    last30: boolean;
    last60: boolean;
    last90: boolean;
    last3Months: boolean;
    last6Months: boolean;
    last12Months: boolean;
}

// ─── Date helpers ───────────────────────────────────────────────────────

function addDays(d: Date, n: number): Date {
    return localNoon(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

function startOfWeek(d: Date, weekStart: WeekStart): Date {
    const dow = d.getDay(); // 0..6, Sunday = 0
    const wsIdx = DOW_INDEX[weekStart];
    // Offset from `d` back to the most recent weekStart day (0..6).
    const offset = (dow - wsIdx + 7) % 7;
    return addDays(d, -offset);
}

function startOfMonth(d: Date): Date {
    return localNoon(d.getFullYear(), d.getMonth(), 1);
}

function endOfMonth(d: Date): Date {
    // Day 0 of next month = last day of current month.
    return localNoon(d.getFullYear(), d.getMonth() + 1, 0);
}

function addMonths(d: Date, n: number): Date {
    // Anchored to first of resulting month to avoid invalid-day edge cases
    // (e.g. Mar 31 + 1 month → Apr 30 not May 1).
    return localNoon(d.getFullYear(), d.getMonth() + n, 1);
}

function startOfQuarter(d: Date): Date {
    const q = Math.floor(d.getMonth() / 3);
    return localNoon(d.getFullYear(), q * 3, 1);
}

function endOfQuarter(d: Date): Date {
    const q = Math.floor(d.getMonth() / 3);
    return localNoon(d.getFullYear(), q * 3 + 3, 0);
}

// ─── Preset definitions (display order in the chip row) ────────────────

export const PRESETS: PresetDef[] = [
    // Single-day
    {
        id: "today", label: "Today", settingName: "today",
        range: (today) => [toNoon(today), toNoon(today)]
    },
    {
        id: "yesterday", label: "Yesterday", settingName: "yesterday",
        range: (today) => {
            const y = addDays(today, -1);
            return [y, y];
        }
    },

    // Calendar period — current
    {
        id: "thisWeek", label: "This Week", settingName: "thisWeek",
        range: (today, ws) => {
            const s = startOfWeek(today, ws);
            return [s, addDays(s, 6)];
        }
    },
    {
        id: "thisMonth", label: "This Month", settingName: "thisMonth",
        range: (today) => [startOfMonth(today), endOfMonth(today)]
    },
    {
        id: "thisQuarter", label: "This Quarter", settingName: "thisQuarter",
        range: (today) => [startOfQuarter(today), endOfQuarter(today)]
    },
    {
        id: "thisYear", label: "This Year", settingName: "thisYear",
        range: (today) => [
            localNoon(today.getFullYear(), 0, 1),
            localNoon(today.getFullYear(), 11, 31)
        ]
    },

    // Calendar period — previous
    {
        id: "lastWeek", label: "Last Week", settingName: "lastWeek",
        range: (today, ws) => {
            const s = addDays(startOfWeek(today, ws), -7);
            return [s, addDays(s, 6)];
        }
    },
    {
        id: "lastMonth", label: "Last Month", settingName: "lastMonth",
        range: (today) => {
            const lm = addMonths(today, -1);
            return [startOfMonth(lm), endOfMonth(lm)];
        }
    },
    {
        id: "lastQuarter", label: "Last Quarter", settingName: "lastQuarter",
        range: (today) => {
            const thisQStart = startOfQuarter(today);
            const lastStart = addMonths(thisQStart, -3);
            const lastEnd = addDays(thisQStart, -1);
            return [lastStart, lastEnd];
        }
    },
    {
        id: "lastYear", label: "Last Year", settingName: "lastYear",
        range: (today) => [
            localNoon(today.getFullYear() - 1, 0, 1),
            localNoon(today.getFullYear() - 1, 11, 31)
        ]
    },

    // To-date (open-ended, ending today)
    { id: "mtd", label: "MTD", settingName: "mtd",
        range: (today) => [startOfMonth(today),    toNoon(today)] },
    { id: "qtd", label: "QTD", settingName: "qtd",
        range: (today) => [startOfQuarter(today), toNoon(today)] },
    { id: "ytd", label: "YTD", settingName: "ytd",
        range: (today) => [localNoon(today.getFullYear(), 0, 1), toNoon(today)] },

    // Rolling-day windows
    { id: "last7",   label: "Last 7 Days",   settingName: "last7",
        range: (today) => [addDays(today, -6),   toNoon(today)] },
    { id: "last14",  label: "Last 14 Days",  settingName: "last14",
        range: (today) => [addDays(today, -13),  toNoon(today)] },
    { id: "last30",  label: "Last 30 Days",  settingName: "last30",
        range: (today) => [addDays(today, -29),  toNoon(today)] },
    { id: "last60",  label: "Last 60 Days",  settingName: "last60",
        range: (today) => [addDays(today, -59),  toNoon(today)] },
    { id: "last90",  label: "Last 90 Days",  settingName: "last90",
        range: (today) => [addDays(today, -89),  toNoon(today)] },

    // Rolling-month / -year windows (calendar-month aligned)
    { id: "last3Months",  label: "Last 3 Months",  settingName: "last3Months",
        range: (today) => [startOfMonth(addMonths(today,  -2)), endOfMonth(today)] },
    { id: "last6Months",  label: "Last 6 Months",  settingName: "last6Months",
        range: (today) => [startOfMonth(addMonths(today,  -5)), endOfMonth(today)] },
    { id: "last12Months", label: "Last 12 Months", settingName: "last12Months",
        range: (today) => [addDays(today, -364), toNoon(today)] }
];

/** Clamp a [start, end] pair into the [min, max] range. */
export function clampRange(
    range: [Date, Date],
    minDate: Date, maxDate: Date
): [Date, Date] {
    const lo = range[0].getTime() < minDate.getTime() ? minDate : range[0];
    const hi = range[1].getTime() > maxDate.getTime() ? maxDate : range[1];
    if (lo.getTime() > hi.getTime()) return [minDate, maxDate];
    return [lo, hi];
}

/** Test whether the given [start, end] equals a preset's computed range (day-precision). */
export function rangeEquals(a: [Date, Date], b: [Date, Date]): boolean {
    return a[0].getTime() === b[0].getTime() && a[1].getTime() === b[1].getTime();
}
