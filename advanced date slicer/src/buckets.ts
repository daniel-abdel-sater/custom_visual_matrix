"use strict";

import { localNoon } from "./dataParser";
import { WeekStart } from "./presets";

export type Granularity = "day" | "week" | "month" | "quarter" | "year";

export interface Bucket {
    /** Noon-anchored start of the bucket. */
    start: Date;
    /** Noon-anchored end of the bucket. */
    end: Date;
    /** Compact label: "JAN 12", "MAR", "Q1", "2026". */
    shortLabel: string;
    /** Full label: "Jan 12, 2026", "January 2026", "Q1 2026", "2026". */
    longLabel: string;
}

const MONTHS_S = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];
const MONTHS_L = ["January","February","March","April","May","June","July","August","September","October","November","December"];

const DOW_INDEX: Record<WeekStart, number> = {
    sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6
};

function startOfWeek(d: Date, ws: WeekStart): Date {
    const dow = d.getDay(); // 0=Sun … 6=Sat
    const wsIdx = DOW_INDEX[ws];
    const offset = (dow - wsIdx + 7) % 7;
    return localNoon(d.getFullYear(), d.getMonth(), d.getDate() - offset);
}

/**
 * Build the ordered list of buckets covering [min, max] at the given
 * granularity. Buckets are noon-anchored (DST-safe) and inclusive on
 * both sides — selecting buckets [i..j] means filter `>= buckets[i].start`
 * AND `<= buckets[j].end`.
 */
export function buildBuckets(min: Date, max: Date, gran: Granularity, ws: WeekStart): Bucket[] {
    const out: Bucket[] = [];
    const maxTime = max.getTime();

    if (gran === "day") {
        let cur = localNoon(min.getFullYear(), min.getMonth(), min.getDate());
        while (cur.getTime() <= maxTime) {
            const Y = cur.getFullYear();
            const day = String(cur.getDate()).padStart(2, "0");
            out.push({
                start: cur, end: cur,
                shortLabel: `${MONTHS_S[cur.getMonth()]} ${day}`,
                longLabel:  `${MONTHS_L[cur.getMonth()]} ${cur.getDate()}, ${Y}`
            });
            cur = localNoon(cur.getFullYear(), cur.getMonth(), cur.getDate() + 1);
        }
        return out;
    }

    if (gran === "week") {
        let cur = startOfWeek(min, ws);
        while (cur.getTime() <= maxTime) {
            const end = localNoon(cur.getFullYear(), cur.getMonth(), cur.getDate() + 6);
            const startStr = `${MONTHS_S[cur.getMonth()]} ${String(cur.getDate()).padStart(2, "0")}`;
            const endStr   = `${MONTHS_S[end.getMonth()]} ${String(end.getDate()).padStart(2, "0")}`;
            out.push({
                start: cur, end,
                shortLabel: startStr,
                longLabel: `${startStr} – ${endStr}, ${end.getFullYear()}`
            });
            cur = localNoon(cur.getFullYear(), cur.getMonth(), cur.getDate() + 7);
        }
        return out;
    }

    if (gran === "month") {
        let y = min.getFullYear(), m = min.getMonth();
        const endY = max.getFullYear(), endM = max.getMonth();
        while (y < endY || (y === endY && m <= endM)) {
            const start = localNoon(y, m, 1);
            const end   = localNoon(y, m + 1, 0); // day 0 of next = last day of current
            out.push({
                start, end,
                shortLabel: MONTHS_S[m],
                longLabel:  `${MONTHS_L[m]} ${y}`
            });
            m++;
            if (m > 11) { m = 0; y++; }
        }
        return out;
    }

    if (gran === "quarter") {
        let y = min.getFullYear(), q = Math.floor(min.getMonth() / 3);
        const endY = max.getFullYear(), endQ = Math.floor(max.getMonth() / 3);
        while (y < endY || (y === endY && q <= endQ)) {
            const startMonth = q * 3;
            const start = localNoon(y, startMonth, 1);
            const end   = localNoon(y, startMonth + 3, 0);
            out.push({
                start, end,
                shortLabel: `Q${q + 1}`,
                longLabel:  `Q${q + 1} ${y}`
            });
            q++;
            if (q > 3) { q = 0; y++; }
        }
        return out;
    }

    // year
    let y = min.getFullYear();
    const endY = max.getFullYear();
    while (y <= endY) {
        out.push({
            start: localNoon(y, 0, 1),
            end:   localNoon(y, 11, 31),
            shortLabel: String(y),
            longLabel:  String(y)
        });
        y++;
    }
    return out;
}

/** Find the bucket index whose [start, end] inclusive range contains `d`. */
export function bucketIndexContaining(buckets: Bucket[], d: Date): number {
    if (buckets.length === 0) return 0;
    const t = d.getTime();
    if (t <= buckets[0].start.getTime()) return 0;
    if (t >= buckets[buckets.length - 1].end.getTime()) return buckets.length - 1;
    for (let i = 0; i < buckets.length; i++) {
        if (t >= buckets[i].start.getTime() && t <= buckets[i].end.getTime()) return i;
    }
    // Fallback — binary-search position when t falls in a gap (shouldn't happen for contiguous buckets).
    for (let i = 0; i < buckets.length - 1; i++) {
        if (t < buckets[i + 1].start.getTime()) return i;
    }
    return buckets.length - 1;
}
