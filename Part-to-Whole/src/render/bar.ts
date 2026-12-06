import { Item } from "../model";
import { formatPct, labelColorOn } from "../format";
import { Rect } from "../layout";
import { clear, keyed, svg } from "./dom";

export interface BarOptions {
    thickness: number; cornerRadius: number; gap: number;
    insideLabels: boolean; insideFont: number;
    showScale: boolean; scaleFont: number; scaleRight: string;
    /** No legend + target: fraction of the track the value fills; undefined = full bar. */
    fillFraction?: number;
    empty: boolean;
    /** Vertical column: `r` is the column itself, 0% at the bottom, scale labels to its left. */
    vertical: boolean;
}

export const LIFT_ROOM = 8;
export const scaleRowHeight = (o: { showScale: boolean; scaleFont: number }) => o.showScale ? o.scaleFont + 10 : 0;

/** One stacked bar. Horizontal: `r` starts at the bar's lift room (indicator excluded). */
export function renderBar(g: SVGGElement, items: Item[], o: BarOptions, r: Rect): void {
    const v = o.vertical, t = o.thickness, len = v ? r.h : r.w;
    /** Segment from `a` to `a + l` along the bar (0 = the 0% end). */
    const box = (a: number, l: number): Rect => v
        ? { x: r.x, y: r.y + r.h - a - l, w: t, h: l }
        : { x: r.x + a, y: r.y + LIFT_ROOM, w: l, h: t };
    const rx = (l: number) => Math.max(0, Math.min(o.cornerRadius, t / 2, l / 2));
    g.removeAttribute("transform");

    const partial = o.fillFraction != null;
    const track = g.querySelector<SVGRectElement>("rect.track") ?? svg("rect", g, "track");
    track.style.display = o.empty || partial ? "" : "none";
    setRect(track, box(0, len), rx(len));

    const layer = g.querySelector<SVGGElement>("g.slices") ?? svg("g", g, "slices");
    const shown = o.empty ? [] : items;
    const full = partial ? len * Math.min(1, Math.max(0, o.fillFraction)) : len;
    const els = keyed(layer, shown.map(it => it.key), () => {
        const s = svg("g", undefined, "shape");
        svg("rect", s);
        svg("text", s, "inside");
        return s;
    });
    let cum = 0;
    shown.forEach((it, i) => {
        const w = partial ? full : it.share * full;
        const a0 = cum + (i > 0 ? o.gap / 2 : 0);
        const a1 = cum + w - (i < shown.length - 1 ? o.gap / 2 : 0);
        cum += w;
        const sl = Math.max(0, a1 - a0);
        const b = box(a0, sl);
        const s = els[i];
        s.setAttribute("data-key", it.key);
        const rect = <SVGRectElement>s.firstChild;
        setRect(rect, b, rx(sl));
        rect.style.fill = it.color;
        const tx = <SVGTextElement>s.lastChild;
        const show = o.insideLabels && (v ? sl >= o.insideFont + 8 && t >= o.insideFont * 2.6 : sl > 70 && t >= o.insideFont + 8);
        tx.style.display = show ? "" : "none";
        tx.textContent = partial ? formatPct(o.fillFraction) : formatPct(it.share);
        tx.setAttribute("x", String(b.x + b.w / 2));
        tx.setAttribute("y", String(b.y + b.h / 2));
        tx.style.fontSize = o.insideFont + "px";
        tx.style.fill = labelColorOn(it.color);
    });

    const scale = g.querySelector<SVGGElement>("g.scale") ?? svg("g", g, "scale");
    clear(scale);
    if (o.showScale) {
        const label = (text: string, x: number, y: number, end: boolean) => {
            const e = svg("text", scale, end ? "end" : undefined);
            e.textContent = text;
            e.setAttribute("x", String(x)); e.setAttribute("y", String(y));
        };
        if (v) {
            label(o.scaleRight, r.x - LIFT_ROOM, r.y + o.scaleFont * 0.8, true);
            label("0%", r.x - LIFT_ROOM, r.y + r.h, true);
        } else {
            const sy = r.y + LIFT_ROOM + t + LIFT_ROOM + o.scaleFont;
            label("0%", r.x, sy, false);
            label(o.scaleRight, r.x + len, sy, true);
        }
        scale.style.fontSize = o.scaleFont + "px";
    }
}

function setRect(e: SVGRectElement, b: Rect, rx: number): void {
    e.setAttribute("x", b.x.toFixed(2)); e.setAttribute("y", b.y.toFixed(2));
    e.setAttribute("width", b.w.toFixed(2)); e.setAttribute("height", b.h.toFixed(2));
    e.setAttribute("rx", rx.toFixed(2)); e.setAttribute("ry", rx.toFixed(2));
}
