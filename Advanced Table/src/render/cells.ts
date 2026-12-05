/* Cell types (spec §5), display modes (Pill / Bar) and per-column colour slots.

   Colour slots per column (Format › Columns › Apply settings to):
   - Font colour        every type (text, link, delta ▲▼ + value, icon, URL, pill text, bar value)
   - Background colour  every type (the whole cell)
   - Bar / pill colour  Bar fill, or the Pill dot + auto-tinted fill
   Each comes from the slot's fx rule for that row, else the slot's constant picker, else the defaults
   (value mapping / status words / delta sign / icon role / theme). */

import { roleColors, roleForHex, Theme } from "../themes";
import { accentOf as accentOfTheme } from "../cellColors";
import { CellModel, ColumnModel, SearchKind } from "../types";
import { highlightRange } from "../filtering";
import { BLANK } from "../format";
import { el, icon } from "./dom";

export interface CellContext {
    theme: Theme;
    highContrast: boolean;
    /** Active search terms per column key (for highlighting). */
    terms: Record<string, { terms: string[]; kind: SearchKind }>;
    barMax: Record<string, number>;
    launchUrl: (url: string) => void;
}

function textWithHighlight(parent: HTMLElement, text: string, col: ColumnModel, ctx: CellContext): void {
    const t = ctx.terms[col.key];
    const range = t ? highlightRange(text, t.terms, t.kind) : null;
    if (!range || range[1] <= range[0]) { parent.textContent = text; return; }
    parent.append(text.slice(0, range[0]));
    parent.appendChild(el("mark", "wpt-hl", text.slice(range[0], range[1])));
    parent.append(text.slice(range[1]));
}

const ICON_LABEL: Record<string, string> = {
    hold: "On hold", hse: "HSE", material: "Material", warning: "Warning", info: "Info", check: "Done"
};

export function renderCell(td: HTMLTableCellElement, col: ColumnModel, cell: CellModel | undefined, ctx: CellContext): void {
    td.className = `wpt-td wpt-a-${col.align}${col.wrap ? " wpt-wrap" : ""}`;
    const hc = ctx.highContrast;
    td.style.background = !hc && cell?.bg ? cell.bg : "";
    const font = !hc ? cell?.font : undefined;
    if (!cell || cell.blank) {
        if (col.type === "icon") td.classList.add("wpt-c-icon");
        const b = el("span", "wpt-blank", BLANK);
        if (font) b.style.color = font;
        td.appendChild(b);
        return;
    }
    const acc = accentOfTheme(cell, ctx.theme);

    switch (col.type) {
        case "delta": {
            const d = el("span", "wpt-delta");
            if (cell.num) {
                const tri = el("span", "wpt-tri", cell.num > 0 ? "▲" : "▼");
                const v = el("span", "wpt-delta-v", cell.text);
                if (!hc) {
                    tri.style.color = font ?? acc?.solid ?? "";
                    v.style.color = font ?? acc?.text ?? "";
                }
                d.append(tri, v);
            } else {
                const z = el("span", "wpt-muted", cell.text);
                if (font) z.style.color = font;
                d.appendChild(z);
            }
            td.appendChild(d);
            return;
        }
        case "icon": {
            td.classList.add("wpt-c-icon");
            const name = cell.text;
            const wrap = el("span", "wpt-flag");
            if (!hc) wrap.style.color = font ?? acc?.solid ?? "";
            wrap.appendChild(icon(name === "check" ? "checkIcon" : name, ICON_LABEL[name] ?? name));
            td.appendChild(wrap);
            return;
        }
        case "url": {
            const a = el("span", "wpt-url");
            a.setAttribute("role", "link");
            if (font) a.style.color = font;
            a.appendChild(icon("ext"));
            const label = el("span", "wpt-url-l");
            textWithHighlight(label, cell.text, col, ctx);
            a.appendChild(label);
            const url = String(cell.raw ?? "");
            a.addEventListener("click", e => { e.stopPropagation(); if (url) ctx.launchUrl(url); });
            td.appendChild(a);
            return;
        }
        case "link": {
            const s = el("span", "wpt-link");
            if (font) s.style.color = font;
            textWithHighlight(s, cell.text, col, ctx);
            td.appendChild(s);
            return;
        }
        default:
            break;
    }

    const isNeg = (h?: string): boolean => !!h && roleForHex(h) === "negative";
    const overdueClock = col.type === "date" && (cell.role === "negative" || isNeg(cell.accent) || isNeg(cell.bg));
    switch (col.display) {
        case "pill": {
            const c = acc ?? roleColors(ctx.theme, "neutral");
            const p = el("span", "wpt-pill");
            if (!hc) { p.style.background = c.tint; p.style.color = font ?? c.text; }
            const dot = el("span", "wpt-dot");
            if (!hc) dot.style.background = c.solid;
            p.appendChild(dot);
            const l = el("span", "wpt-pill-l");
            textWithHighlight(l, cell.text, col, ctx);
            p.appendChild(l);
            td.appendChild(p);
            return;
        }
        case "bar": {
            const c = acc ?? roleColors(ctx.theme, "primary");
            const max = col.barMax > 0 ? col.barMax : col.isPercent ? 1 : (ctx.barMax[col.key] || 1);
            const pct = Math.max(0, Math.min(1, Math.abs(cell.num ?? 0) / max));
            const b = el("span", "wpt-bar");
            const track = el("span", "wpt-bar-t");
            const fill = el("span", "wpt-bar-f");
            fill.style.width = `${(pct * 100).toFixed(2)}%`;
            if (!hc) fill.style.background = c.solid;
            track.appendChild(fill);
            b.appendChild(track);
            const v = el("span", "wpt-bar-v", cell.text);
            if (font) v.style.color = font;
            b.appendChild(v);
            td.appendChild(b);
            return;
        }
        default: {
            const s = el("span", "wpt-txt");
            if (font) s.style.color = font;
            else if (!hc && cell.role && (col.type === "status" || Object.keys(col.valueColors).length)) {
                // Status-like text with no font colour set: the role's text colour, weight 500.
                s.style.color = roleColors(ctx.theme, cell.role).text;
                s.classList.add("wpt-strong");
            }
            textWithHighlight(s, cell.text, col, ctx);
            td.appendChild(s);
            if (overdueClock) {
                const c = el("span", "wpt-clock");
                if (!hc) c.style.color = roleColors(ctx.theme, "negative").solid;
                c.appendChild(icon("clock", "Overdue", 14));
                td.appendChild(c);
            }
        }
    }
}
