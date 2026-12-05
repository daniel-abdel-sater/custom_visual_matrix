/* Value text helpers and format-pane text parsers. Pure. */

import { ColorRole, COLOR_ROLES, StatusRole } from "./themes";

export const BLANK = "–";

/** True minus sign for negatives; brackets "(1,234)" become "−1,234". */
export function trueMinus(s: string): string {
    if (!s) return s;
    let t = s.trim();
    const br = /^\((.*)\)$/.exec(t);
    if (br) t = "-" + br[1];
    return t.replace(/^-/, "−").replace(/^([^\d−-]*)-/, "$1−");
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Fallback date format "dd MMM yyyy" (19 Oct 2026). Uses UTC parts for date-only values. */
export function formatDateDefault(d: Date): string {
    const utcMidnight = d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0;
    const day = utcMidnight ? d.getUTCDate() : d.getDate();
    const mon = utcMidnight ? d.getUTCMonth() : d.getMonth();
    const yr = utcMidnight ? d.getUTCFullYear() : d.getFullYear();
    return `${String(day).padStart(2, "0")} ${MONTHS[mon]} ${yr}`;
}

export function toDate(v: unknown): Date | null {
    if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
    if (typeof v === "string" && v.trim()) {
        const d = new Date(v);
        return isNaN(d.getTime()) ? null : d;
    }
    if (typeof v === "number" && isFinite(v)) return new Date(v);
    return null;
}

export function toNumber(v: unknown): number | null {
    if (v === null || v === undefined || v === "") return null;
    if (typeof v === "number") return isFinite(v) ? v : null;
    if (typeof v === "boolean") return v ? 1 : 0;
    const n = Number(v);
    return isFinite(n) ? n : null;
}

/** Delta text: "+2.6 pts", "−1.4 pts", "0.0 pts". `formatted` is the format-string result of |value|. */
export function deltaText(value: number, formattedAbs: string, suffix: string): string {
    const sign = value > 0 ? "+" : value < 0 ? "−" : "";
    return `${sign}${formattedAbs}${suffix ? (suffix.startsWith(" ") ? suffix : " " + suffix) : ""}`;
}

/** File name / last path segment of a URL for link cells. */
export function urlLabel(url: string): string {
    const s = (url || "").trim();
    if (!s) return "";
    try {
        const clean = s.split(/[?#]/)[0].replace(/\/+$/, "");
        const seg = clean.substring(clean.lastIndexOf("/") + 1);
        return decodeURIComponent(seg || clean);
    } catch {
        return s;
    }
}

export function isUrl(s: string): boolean {
    return /^(https?:)?\/\//i.test((s || "").trim());
}

/* ---- format-pane mappings ---- */

const ROLE_ALIASES: Record<string, ColorRole> = {
    positive: "positive", good: "positive", green: "positive",
    warning: "warning", warn: "warning", amber: "warning",
    negative: "negative", bad: "negative", red: "negative",
    neutral: "neutral", grey: "neutral", gray: "neutral",
    notdefined: "notDefined", none: "notDefined", undefined: "notDefined",
    primary: "primary",
    dv1: "dv1", dv2: "dv2", dv3: "dv3", dv4: "dv4", dv5: "dv5"
};

export function parseRole(s: string): ColorRole | null {
    const k = (s || "").trim().toLowerCase().replace(/[\s_-]/g, "");
    if (ROLE_ALIASES[k]) return ROLE_ALIASES[k];
    const exact = COLOR_ROLES.find(r => r.toLowerCase() === k);
    return exact ?? null;
}

/**
 * "On track=positive; At risk=warning; Late=negative" → map (lower-case keys) + order.
 * Separators: ; or new line. Key/value split on = or :.
 */
export function parseValueColors(text: string): { map: Record<string, ColorRole>; order: string[] } {
    const map: Record<string, ColorRole> = {};
    const order: string[] = [];
    for (const part of (text || "").split(/[;\n\r]+/)) {
        const m = /^(.*?)\s*[=:]\s*([^=:]+)$/.exec(part.trim());
        if (!m || !m[1].trim()) continue;
        const role = parseRole(m[2]);
        if (!role) continue;
        const key = m[1].trim().toLowerCase();
        if (!(key in map)) order.push(m[1].trim());
        map[key] = role;
    }
    return { map, order };
}

/** Built-in status words, used when a Status column has no mapping and no fx colour. */
const DEFAULT_STATUS: Array<[RegExp, StatusRole]> = [
    [/not\s*defined|undefined|n\/a|^unknown$/i, "notDefined"],
    [/no\s*forecast|not\s*started|no\s*data|on\s*hold|pending/i, "neutral"],
    [/late|overdue|behind|delayed|critical|blocked|fail/i, "negative"],
    [/at\s*risk|risk|warning|slipp|watch/i, "warning"],
    [/on\s*track|complete|done|ahead|ok$|pass|ready|closed|released/i, "positive"]
];
export const DEFAULT_STATUS_ORDER = ["On track", "At risk", "Late", "No forecast", "Not defined"];

export function defaultStatusRole(value: string): StatusRole | null {
    for (const [re, role] of DEFAULT_STATUS) if (re.test(value || "")) return role;
    return null;
}

export const ICONS = ["hold", "hse", "material", "warning", "info", "check"] as const;
export type IconName = typeof ICONS[number];

export const ICON_ROLE: Record<IconName, StatusRole | "primary"> = {
    hold: "warning", hse: "negative", material: "warning", warning: "warning", info: "primary", check: "positive"
};

/** "Hold=hold; HSE=hse" → lower-case value → icon. Icon names map to themselves by default. */
export function parseIconMap(text: string): Record<string, IconName> {
    const map: Record<string, IconName> = {};
    for (const i of ICONS) map[i] = i;
    for (const part of (text || "").split(/[;\n\r]+/)) {
        const m = /^(.*?)\s*[=:]\s*([^=:]+)$/.exec(part.trim());
        if (!m) continue;
        const icon = m[2].trim().toLowerCase() as IconName;
        if ((ICONS as readonly string[]).includes(icon)) map[m[1].trim().toLowerCase()] = icon;
    }
    return map;
}

/** Contains {shown} / {total} placeholders. */
export function fillTemplate(t: string, shown: number, total: number, fmt: (n: number) => string): string {
    return (t || "").replace(/\{shown\}/gi, fmt(shown)).replace(/\{total\}/gi, fmt(total));
}
