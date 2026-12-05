/* Colour resolution shared by the renderer and the Excel export. Pure (no DOM). */

import { mix, roleColors, roleForHex, StatusSet, Theme } from "./themes";
import { CellModel, ColumnModel } from "./types";

/** Accent set (solid / tint / text) for a cell: slot accent → role → null. */
export function accentOf(cell: CellModel, theme: Theme): StatusSet | null {
    if (cell.accent) {
        const role = roleForHex(cell.accent);
        if (role) return roleColors(theme, role);       // token colour → the theme's tint for that role
        return { solid: cell.accent, tint: mix(cell.accent, theme.surface, theme.mode === "light" ? 0.2 : 0.35), text: theme.ink };
    }
    return cell.role ? roleColors(theme, cell.role) : null;
}

/** The colours a cell shows, flattened to one fill + one font colour (for Excel). */
export function flatCellColors(cell: CellModel | undefined, col: ColumnModel, theme: Theme): { fill?: string; font?: string } {
    if (!cell) return {};
    const out: { fill?: string; font?: string } = {};
    if (cell.bg) out.fill = cell.bg;
    if (cell.blank) { if (cell.font) out.font = cell.font; return out; }
    const acc = accentOf(cell, theme);
    switch (col.type) {
        case "delta":
            out.font = cell.font ?? (cell.num && acc ? acc.text : theme.muted);   // KENT: text stays ink
            return out;
        case "icon":
            out.font = cell.font ?? acc?.solid;
            return out;
        case "link":
        case "url":
            out.font = cell.font ?? theme.primary;
            return out;
        default:
            break;
    }
    if (col.display === "pill") {
        const c = acc ?? roleColors(theme, "neutral");
        if (!out.fill) out.fill = c.tint;
        out.font = cell.font ?? c.text;
        return out;
    }
    if (cell.font) out.font = cell.font;
    else if (cell.role && col.display !== "bar" && (col.type === "status" || Object.keys(col.valueColors).length)) out.font = roleColors(theme, cell.role).text;
    return out;
}
