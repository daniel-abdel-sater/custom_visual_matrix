const SVG = "http://www.w3.org/2000/svg";

export function svg<K extends keyof SVGElementTagNameMap>(tag: K, parent?: Element, cls?: string): SVGElementTagNameMap[K] {
    const e = document.createElementNS(SVG, tag);
    if (cls) e.setAttribute("class", cls);
    if (parent) parent.appendChild(e);
    return e;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, parent?: Element, cls?: string, text?: string): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
}

export function clear(e: Element): void {
    while (e.firstChild) e.removeChild(e.firstChild);
}

export const FONT = "\"Segoe UI\", wf_segoe-ui_normal, sans-serif";

let ctx: CanvasRenderingContext2D | null = null;
/** Text width in px for a CSS font shorthand. */
export function measure(text: string, font: string): number {
    ctx = ctx ?? document.createElement("canvas").getContext("2d");
    if (!ctx) return text.length * 10;
    ctx.font = font;
    return ctx.measureText(text).width;
}

/** Reuse children of `parent` tagged data-key; create missing ones, drop stale ones. */
export function keyed<T extends Element>(parent: Element, keys: string[], create: () => T): T[] {
    const old = new Map<string, T>();
    for (const c of Array.from(parent.children)) old.set(c.getAttribute("data-k") ?? "", <T>c);
    const out = keys.map(k => {
        let e = old.get(k);
        if (e) old.delete(k);
        else { e = create(); e.setAttribute("data-k", k); }
        parent.appendChild(e);                     // keeps DOM order = keys order
        return e;
    });
    old.forEach(e => e.remove());
    return out;
}
