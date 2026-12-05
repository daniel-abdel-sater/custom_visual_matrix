/* Model cache keys (quick win 1). Pure.
   Power BI sends a new dataView after every saved setting (sort, width, wrap, Format pane). When the rows are
   identical and no CELL-AFFECTING setting changed, the visual reuses its built rows and only refreshes columns. */

import { SourceColumn } from "./dataModel";

/** Column settings that only change how cells are LAID OUT or totalled, never their text or colours. */
const DISPLAY_ONLY = new Set(["width", "wrap", "alignment", "barMax", "total", "weightBy", "headerGroup", "linkUrl"]);
/** Whole-visual columnFormat settings that are display-only. */
const VISUAL_DISPLAY_ONLY = new Set(["sizing", "frozen"]);

/**
 * Everything that can change a built cell: column identity, type, format, roles, fx tags, every per-column
 * setting except the display-only ones, the slot colour constants, and the row limit.
 * When in doubt a setting is IN the signature (a full rebuild is always safe).
 */
export function cellSignature(columns: SourceColumn[], visualObjects: unknown, rowLimit: number): string {
    const cols = columns.map(c => {
        const cf = (c.objects as { columnFormat?: Record<string, unknown> } | undefined)?.columnFormat ?? {};
        const cell: Record<string, unknown> = {};
        for (const k of Object.keys(cf).sort()) if (!DISPLAY_ONLY.has(k)) cell[k] = cf[k];
        const otherObjects = Object.keys((c.objects as Record<string, unknown>) ?? {}).filter(k => k !== "columnFormat").sort();
        return [c.queryName, c.displayName, c.format, c.roles, c.type,
            Object.keys((c.relatedObjects as Record<string, unknown>)?.["columnFormat"] ?? {}).sort(), cell, otherObjects];
    });
    const vcf = ((visualObjects as Record<string, Record<string, unknown>> | undefined)?.["columnFormat"]) ?? {};
    const visual: Record<string, unknown> = {};
    for (const k of Object.keys(vcf).sort()) if (!VISUAL_DISPLAY_ONLY.has(k)) visual[k] = vcf[k];
    return JSON.stringify([cols, visual, rowLimit]);
}

/** Exact row equality (same values in the same order; Dates by time). Early exit on the first difference. */
export function sameRows(a: unknown[][] | null, b: unknown[][]): boolean {
    if (!a) return false;
    if (a === b) return true;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        const ra = a[i], rb = b[i];
        if (ra === rb) continue;
        if (!ra || !rb || ra.length !== rb.length) return false;
        for (let j = 0; j < ra.length; j++) {
            const x = ra[j], y = rb[j];
            if (x === y) continue;
            if (x instanceof Date && y instanceof Date && x.getTime() === y.getTime()) continue;
            if (typeof x === "number" && typeof y === "number" && isNaN(x) && isNaN(y)) continue;
            return false;
        }
    }
    return true;
}
