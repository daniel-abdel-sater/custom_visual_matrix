/**
 * Axis-aware type detection and PBI format-string-respecting formatters.
 *
 * Core rule: detect from metadata, format from col.format, never conflate.
 * - Metadata flags (type.dateTime/numeric/integer) are TIER 1 but unreliable for
 *   related-table columns and pre-formatted measure strings.
 * - col.format regex (tier 2) catches date-format tokens on text columns.
 * - Sample voting @ 80% threshold (tier 3) handles the leftover edge cases.
 *
 * Sort is intentionally NOT part of this module — this is parse/detect/format only.
 */

import powerbi from "powerbi-visuals-api";
import { valueFormatter as vf } from "powerbi-visuals-utils-formattingutils";
import { formatNumber } from "./utils";

export type AxisType = "date" | "number" | "text";

// .NET single-letter date format specifiers → expanded token patterns understood by formatDateWithToken.
// PBI stores these as col.source.format when the user picks "Long Date", "Short Date", etc.
// from the Data format panel. Without this map, formatDateWithToken returns the letter literally.
const NET_DATE_SPEC: Record<string, string> = {
    "D": "dddd, MMMM dd, yyyy",   // Long Date
    "d": "MM/dd/yyyy",             // Short Date
    "F": "dddd, MMMM dd, yyyy HH:mm:ss", // Full Date/Time (long)
    "f": "dddd, MMMM dd, yyyy HH:mm",    // Full Date/Time (short)
    "G": "MM/dd/yyyy HH:mm:ss",    // General Date/Time (long)
    "g": "MM/dd/yyyy HH:mm",       // General Date/Time (short)
    "M": "MMMM dd",                // Month/Day
    "m": "MMMM dd",
    "R": "ddd, dd MMM yyyy HH:mm:ss", // RFC1123
    "r": "ddd, dd MMM yyyy HH:mm:ss",
    "T": "HH:mm:ss",               // Long Time
    "t": "HH:mm",                  // Short Time
    "Y": "MMMM, yyyy",             // Year/Month
    "y": "MMMM, yyyy",
};

// Full + abbreviated month names → 0-11 index
const MONTH_MAP: Record<string, number> = (() => {
    const m: Record<string, number> = {};
    ["January", "February", "March", "April", "May", "June",
        "July", "August", "September", "October", "November", "December"]
        .forEach((n, i) => { m[n.toLowerCase()] = i; });
    ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
        .forEach((n, i) => { m[n.toLowerCase()] = i; });
    return m;
})();

/**
 * Parse date-like strings that native Date.parse mangles.
 * Returns epoch ms, or undefined if unparseable.
 * Covers: ISO (2025-11-30, 2025/11), "Month yyyy" / "Month-yyyy" (November-2025, Nov 2025),
 * "yyyy Month" (2025 November), fallback Date.parse for RFC variants.
 */
export function parseDateLikeString(raw: string): number | undefined {
    const s = String(raw ?? "").trim();
    if (!s) return undefined;

    // ISO: 2025-11-30  /  2025/11  /  2025-11
    let m = s.match(/^(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?$/);
    if (m) return Date.UTC(+m[1], +m[2] - 1, +(m[3] || "1"));

    // "Month yyyy" / "Month-yyyy"
    m = s.match(/^([A-Za-z]+)[\s\-/](\d{4})$/);
    if (m) {
        const mi = MONTH_MAP[m[1].toLowerCase()];
        if (mi !== undefined) return Date.UTC(+m[2], mi, 1);
    }

    // "yyyy Month"
    m = s.match(/^(\d{4})[\s\-/]([A-Za-z]+)$/);
    if (m) {
        const mi = MONTH_MAP[m[2].toLowerCase()];
        if (mi !== undefined) return Date.UTC(+m[1], mi, 1);
    }

    const t = Date.parse(s);
    return isNaN(t) ? undefined : t;
}

/**
 * Detect axis type with a 3-tier cascade.
 * Tier 1: trust type.dateTime / type.numeric / type.integer when set.
 * Tier 2: match date tokens in col.format (catches related-table dates with type.text=true).
 * Tier 3: sample voting at 80% threshold (handles pre-formatted measure strings).
 *
 * type.text is intentionally NOT trusted in tier 1 — measures and related-table
 * columns frequently arrive with type.text despite being dates or numbers.
 */
export function detectAxisType(
    colMeta: powerbi.DataViewMetadataColumn | undefined,
    samples: any[]
): AxisType {
    const t: any = colMeta?.type || {};
    if (t.dateTime) return "date";
    if (t.numeric || t.integer) return "number";
    // type.text falls through deliberately

    // TIER 2 — format-string regex. Currency/percent formats ($ / %) can't contain
    // standalone date tokens, so false positives are near-impossible.
    const fmt = ((colMeta as any)?.format as string | undefined) ?? "";
    if (/\b(yyyy|yy|mmmm|mmm|ddd|dddd)\b/i.test(fmt)) return "date";
    if (fmt.length === 1 && fmt in NET_DATE_SPEC) return "date";

    // TIER 3 — sample voting
    let nDate = 0, nNum = 0, nText = 0;
    for (const v of samples) {
        if (v == null) continue;
        if (v instanceof Date) { nDate++; continue; }
        if (typeof v === "number" && isFinite(v)) { nNum++; continue; }
        const s = String(v).trim();
        if (!s) continue;
        if (/^-?\d+(\.\d+)?$/.test(s)) { nNum++; continue; }
        if (parseDateLikeString(s) !== undefined) { nDate++; continue; }
        nText++;
    }
    const total = nDate + nNum + nText;
    if (total === 0) return "text";
    if (nDate / total >= 0.8) return "date";
    if (nNum / total >= 0.8) return "number";
    return "text";
}

/**
 * Build a display formatter for a single column.
 * Returns a closure `(v) => string` safe to call many times.
 *
 * Precedence:
 * 1. col.format contains date tokens  → internal date-token formatter
 * 2. col.type.dateTime or Date value  → default date format
 * 3. col.format is numeric format     → powerbi-visuals-utils-formattingutils valueFormatter
 * 4. No format, numeric column        → formatNumber() (K/M/B abbreviation — per user decision)
 * 5. Fallback                         → String(v)
 */
export function buildFormatter(col: powerbi.DataViewMetadataColumn | undefined): (v: any) => string {
    const fmt = ((col as any)?.format as string | undefined)?.trim() || "";
    const t: any = col?.type || {};
    const isDate = !!t.dateTime;
    const isNumeric = !!t.numeric || !!t.integer;
    const fmtHasDateToken = /\b(yyyy|yy|mmmm|mmm|ddd|dddd)\b/i.test(fmt);

    // 1 & 2 — date formatting
    if (isDate || fmtHasDateToken) {
        // Expand .NET single-letter specifiers (D, d, G, g, M, m, Y, y, T, t, F, f, R, r)
        // to token patterns that formatDateWithToken understands. Fall back to a sensible default.
        const token = (fmt.length === 1 && NET_DATE_SPEC[fmt]) ? NET_DATE_SPEC[fmt] : (fmt || "dd-MMM-yy");
        return (v: any): string => {
            if (v == null) return "";
            const d = v instanceof Date
                ? v
                : (typeof v === "number" ? new Date(v) : (() => {
                    const t = parseDateLikeString(String(v));
                    return t !== undefined ? new Date(t) : null;
                })());
            if (!d || isNaN(d.getTime())) return String(v);
            return formatDateWithToken(d, token);
        };
    }

    // 3 — numeric with explicit format string → PBI valueFormatter
    if (fmt && (isNumeric || /[$%0#]/.test(fmt))) {
        try {
            const vfInst = vf.create({ format: fmt });
            return (v: any): string => (v == null ? "" : vfInst.format(v));
        } catch {
            /* fall through */
        }
    }

    // 4 — numeric with no format: preserve current K/M/B abbreviation
    if (isNumeric) {
        return (v: any): string => (v == null ? "" : (typeof v === "number" ? formatNumber(v) : String(v)));
    }

    // 5 — text / unknown: raw string (already handles rolled-up text elsewhere)
    return (v: any): string => (v == null ? "" : String(v));
}

/**
 * Replace .NET-style date tokens (yyyy, yy, MMMM, MMM, MM, M, dddd, ddd, dd, d, HH, mm, ss).
 * Preserves literal characters between tokens. Uses local time getters — PBI dates are
 * delivered in the report's timezone context already.
 */
function formatDateWithToken(d: Date, fmt: string): string {
    const y = d.getFullYear();
    const mo = d.getMonth();   // 0-11
    const dy = d.getDate();
    const dw = d.getDay();     // 0-6
    const h = d.getHours();
    const mi = d.getMinutes();
    const se = d.getSeconds();

    const MO_LONG = ["January", "February", "March", "April", "May", "June",
        "July", "August", "September", "October", "November", "December"];
    const MO_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const DY_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const DY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const pad = (n: number): string => n < 10 ? "0" + n : String(n);

    // Handle .NET escape syntax first: \X → literal X, 'text' / "text" → literal text.
    // Then match longest date tokens FIRST to avoid greedy collisions (MMMM before MMM, etc).
    return fmt.replace(
        /\\(.)|'([^']*)'|"([^"]*)"|dddd|ddd|dd|d|MMMM|MMM|MM|M|yyyy|yy|HH|hh|mm|ss/g,
        (tok, esc, sq, dq): string => {
            if (esc !== undefined) return esc;  // \-  → -
            if (sq  !== undefined) return sq;   // 'text' → text
            if (dq  !== undefined) return dq;   // "text" → text
            switch (tok) {
                case "dddd": return DY_LONG[dw];
                case "ddd":  return DY_SHORT[dw];
                case "dd":   return pad(dy);
                case "d":    return String(dy);
                case "MMMM": return MO_LONG[mo];
                case "MMM":  return MO_SHORT[mo];
                case "MM":   return pad(mo + 1);
                case "M":    return String(mo + 1);
                case "yyyy": return String(y);
                case "yy":   return pad(y % 100);
                case "HH":   return pad(h);
                case "hh":   return pad(((h + 11) % 12) + 1);
                case "mm":   return pad(mi);
                case "ss":   return pad(se);
            }
            return tok;
        }
    );
}

/**
 * Detect whether a column carries a PBI percent format, and whether its raw value
 * is a fraction that must be multiplied by 100 to read as a percentage.
 *
 * PBI's native percent formats ("0%", "0.00%", "#,0.0%") store 0.62 and display "62%",
 * so the raw value is a fraction. A `%` that sits inside quotes or behind a backslash
 * is a literal suffix ("0\%", `0"%"`) — those columns already store 62, not 0.62.
 *
 * Returns `isPercent: false` when no percent marker is present at all.
 */
export function detectPercentFormat(
    col: powerbi.DataViewMetadataColumn | undefined
): { isPercent: boolean; valueIsFraction: boolean } {
    const fmt = ((col as any)?.format as string | undefined)?.trim() || "";
    if (!fmt.includes("%")) return { isPercent: false, valueIsFraction: false };

    // Walk the format string, tracking quote/escape state, and classify each `%`.
    let bare = false, literal = false;
    let quote: '"' | "'" | null = null;
    for (let i = 0; i < fmt.length; i++) {
        const ch = fmt[i];
        if (ch === "\\") {
            if (fmt[i + 1] === "%") literal = true;
            i++;                                  // skip the escaped character
            continue;
        }
        if (quote) { if (ch === quote) quote = null; else if (ch === "%") literal = true; continue; }
        if (ch === '"' || ch === "'") { quote = ch as '"' | "'"; continue; }
        if (ch === "%") bare = true;
    }

    if (bare) return { isPercent: true, valueIsFraction: true };
    if (literal) return { isPercent: true, valueIsFraction: false };
    return { isPercent: false, valueIsFraction: false };
}
