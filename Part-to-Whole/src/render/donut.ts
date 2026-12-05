import { arc, pie, PieArcDatum } from "d3-shape";
import { Item } from "../model";
import { Rect } from "../layout";
import { keyed, svg } from "./dom";

export interface DonutOptions {
    thickness: number; cornerRadius: number; gap: number; lift: boolean;
    /** No legend + target: fraction of the ring the single value fills (0..1); undefined = full ring. */
    fillFraction?: number;
    empty: boolean;               // no positive values: track only
}

/** Draws the ring inside `r` (a square); returns the hole radius and centre for the indicator. */
export function renderDonut(g: SVGGElement, items: Item[], o: DonutOptions, r: Rect): { cx: number; cy: number; hole: number } {
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    const outer = Math.max(1, r.w / 2 - (o.lift ? 10 : 0));
    const thick = Math.max(1, Math.min(o.thickness, outer - 30));
    const inner = Math.max(0, outer - thick);
    const mid = (inner + outer) / 2;
    const cr = Math.min(o.cornerRadius, thick / 2);
    g.setAttribute("transform", `translate(${cx},${cy})`);

    const partial = o.fillFraction != null && o.fillFraction < 1;
    const track = g.querySelector<SVGPathElement>("path.track") ?? svg("path", g, "track");
    track.style.display = o.empty || partial ? "" : "none";
    track.setAttribute("d", arc()({ innerRadius: inner, outerRadius: outer, startAngle: 0, endAngle: 2 * Math.PI }) ?? "");

    const layer = g.querySelector<SVGGElement>("g.slices") ?? svg("g", g, "slices");
    const shown = o.empty ? [] : items;
    const pad = shown.length > 1 ? o.gap / mid : 0;
    const arcs: PieArcDatum<Item>[] = pie<Item>().sort(null).value(d => d.value).padAngle(pad)
        .endAngle(partial ? 2 * Math.PI * Math.max(0, o.fillFraction) : 2 * Math.PI)(shown);
    const path = arc<PieArcDatum<Item>>().innerRadius(inner).outerRadius(outer).cornerRadius(shown.length > 1 || partial ? cr : 0);

    const els = keyed(layer, arcs.map(a => a.data.key), () => svg("path", undefined, "shape"));
    arcs.forEach((a, i) => {
        const e = els[i];
        e.setAttribute("data-key", a.data.key);
        const d = path(a) ?? "";
        e.setAttribute("d", d);                        // Safari has no CSS `d`
        e.style.setProperty("d", `path("${d}")`);      // Chromium: animates the change
        e.style.fill = a.data.color;
        const m = (a.startAngle + a.endAngle) / 2;
        e.style.setProperty("--lx", (10 * Math.sin(m)).toFixed(2) + "px");
        e.style.setProperty("--ly", (-10 * Math.cos(m)).toFixed(2) + "px");
    });
    return { cx, cy, hole: inner };
}
