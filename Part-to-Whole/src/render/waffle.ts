import { Item } from "../model";
import { cellPosition, FillDirection, StartCorner, WaffleGrid } from "../layout";
import { keyed, svg } from "./dom";

export interface WaffleOptions {
    grid: WaffleGrid; gap: number; radiusPct: number; dir: FillDirection; corner: StartCorner;
    counts: number[];             // cells per item, same order as items
    showEmpty: boolean;           // unfilled cells drawn in the track colour
}

export const EMPTY_KEY = "__empty";

/** Grid of cells; rects are reused by index so a data change only recolours them (addendum §6). */
export function renderWaffle(g: SVGGElement, items: Item[], o: WaffleOptions, x: number, y: number): void {
    const { rows, cols, cell } = o.grid;
    const total = rows * cols;
    g.removeAttribute("transform");
    const layer = g.querySelector<SVGGElement>("g.cells") ?? svg("g", g, "cells");
    const owners: (Item | null)[] = [];
    items.forEach((it, i) => { for (let k = 0; k < o.counts[i] && owners.length < total; k++) owners.push(it); });
    while (owners.length < total) owners.push(null);

    const rects = keyed(layer, owners.map((_, n) => "c" + n), () => svg("rect"));
    const rx = (cell * o.radiusPct / 100).toFixed(2);
    owners.forEach((it, n) => {
        const p = cellPosition(n, rows, cols, o.dir, o.corner);
        const e = rects[n];
        e.setAttribute("x", String(x + p.col * (cell + o.gap)));
        e.setAttribute("y", String(y + p.row * (cell + o.gap)));
        e.setAttribute("width", String(cell));
        e.setAttribute("height", String(cell));
        e.setAttribute("rx", rx); e.setAttribute("ry", rx);
        e.setAttribute("data-key", it ? it.key : EMPTY_KEY);
        e.setAttribute("class", it ? "shape cell" : "track cell");
        e.style.fill = it ? it.color : "";
        e.style.display = it || o.showEmpty ? "" : "none";
    });
}

/** Bounding box of an item's cells, for the keyboard focus outline. */
export function itemBox(g: SVGGElement, key: string): { x: number; y: number; w: number; h: number } | null {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    g.querySelectorAll<SVGRectElement>("rect.cell").forEach(r => {
        if (r.getAttribute("data-key") !== key) return;
        const x = +r.getAttribute("x"), y = +r.getAttribute("y"), w = +r.getAttribute("width");
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + w);
    });
    return x0 === Infinity ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
