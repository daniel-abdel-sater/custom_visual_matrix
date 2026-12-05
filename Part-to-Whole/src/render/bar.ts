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
}

export const LIFT_ROOM = 8;
export const scaleRowHeight = (o: { showScale: boolean; scaleFont: number }) => o.showScale ? o.scaleFont + 10 : 0;

/** One horizontal bar. `r` starts at the bar's lift room (indicator excluded). */
export function renderBar(g: SVGGElement, items: Item[], o: BarOptions, r: Rect): void {
    const y = r.y + LIFT_ROOM, h = o.thickness, W = r.w;
    const rx = (w: number) => Math.max(0, Math.min(o.cornerRadius, h / 2, w / 2));
    g.removeAttribute("transform");

    const partial = o.fillFraction != null;
    const track = g.querySelector<SVGRectElement>("rect.track") ?? svg("rect", g, "track");
    track.style.display = o.empty || partial ? "" : "none";
    setRect(track, r.x, y, W, h, rx(W));

    const layer = g.querySelector<SVGGElement>("g.slices") ?? svg("g", g, "slices");
    const shown = o.empty ? [] : items;
    const full = partial ? W * Math.min(1, Math.max(0, o.fillFraction)) : W;
    const els = keyed(layer, shown.map(it => it.key), () => {
        const s = svg("g", undefined, "shape");
        svg("rect", s);
        svg("text", s, "inside");
        return s;
    });
    let cum = 0;
    shown.forEach((it, i) => {
        const w = partial ? full : it.share * full;
        const left = r.x + cum + (i > 0 ? o.gap / 2 : 0);
        const right = r.x + cum + w - (i < shown.length - 1 ? o.gap / 2 : 0);
        cum += w;
        const sw = Math.max(0, right - left);
        const s = els[i];
        s.setAttribute("data-key", it.key);
        const rect = <SVGRectElement>s.firstChild;
        setRect(rect, left, y, sw, h, rx(sw));
        rect.style.fill = it.color;
        const t = <SVGTextElement>s.lastChild;
        const show = o.insideLabels && sw > 70 && h >= o.insideFont + 8;
        t.style.display = show ? "" : "none";
        t.textContent = partial ? formatPct(o.fillFraction) : formatPct(it.share);
        t.setAttribute("x", String(left + sw / 2));
        t.setAttribute("y", String(y + h / 2));
        t.style.fontSize = o.insideFont + "px";
        t.style.fill = labelColorOn(it.color);
    });

    const scale = g.querySelector<SVGGElement>("g.scale") ?? svg("g", g, "scale");
    clear(scale);
    if (o.showScale) {
        const sy = y + h + LIFT_ROOM + o.scaleFont;
        const a = svg("text", scale);
        a.textContent = "0%";
        a.setAttribute("x", String(r.x)); a.setAttribute("y", String(sy));
        const b = svg("text", scale, "end");
        b.textContent = o.scaleRight;
        b.setAttribute("x", String(r.x + W)); b.setAttribute("y", String(sy));
        scale.style.fontSize = o.scaleFont + "px";
    }
}

function setRect(e: SVGRectElement, x: number, y: number, w: number, h: number, rx: number): void {
    e.setAttribute("x", x.toFixed(2)); e.setAttribute("y", y.toFixed(2));
    e.setAttribute("width", w.toFixed(2)); e.setAttribute("height", h.toFixed(2));
    e.setAttribute("rx", rx.toFixed(2)); e.setAttribute("ry", rx.toFixed(2));
}
