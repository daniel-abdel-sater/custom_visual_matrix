/* Tiny DOM helpers + outline icons (16px, stroke currentColor). */

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
}

export function button(cls: string, label: string, onClick: (e: MouseEvent) => void, aria?: string): HTMLButtonElement {
    const b = el("button", cls);
    b.type = "button";
    if (label) b.textContent = label;
    if (aria) b.setAttribute("aria-label", aria);
    b.addEventListener("click", e => { e.stopPropagation(); onClick(e); });
    return b;
}

const SVG_NS = "http://www.w3.org/2000/svg";

const PATHS: Record<string, string> = {
    // header / menu icons
    copy: "M5.5 5.5h7v8h-7z M3.5 10.5v-8h7",
    clear: "M2.5 8a5.5 5.5 0 1 0 1.6-3.9 M2.5 2.5v2.6h2.6",
    funnel: "M2.5 3h11l-4.2 5v4.5l-2.6 1.3V8z",
    dots: "M3.5 8h.01 M8 8h.01 M12.5 8h.01",
    chevron: "M4.5 6.5L8 10l3.5-3.5",
    download: "M8 2.5v8 M4.5 7.5L8 11l3.5-3.5 M3 13.5h10",
    rows: "M2.5 3.5h11 M2.5 6.5h11 M2.5 9.5h6 M11.5 9v4.5 M9.5 11.5l2 2 2-2",
    filterLines: "M2.5 4.5h11 M4.5 8h7 M6.5 11.5h3",
    search: "M7 2.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z M10.3 10.3l3.2 3.2",
    calendar: "M2.5 4h11v9.5h-11z M2.5 7h11 M5.5 2.5v3 M10.5 2.5v3",
    check: "M3 8.5l3 3 7-7",
    close: "M4 4l8 8 M12 4l-8 8",
    ext: "M9 2.5h4.5V7 M13.5 2.5L7.5 8.5 M11.5 9.5v4h-9v-9h4",
    sortAsc: "M8 13V3 M4.5 6.5L8 3l3.5 3.5",
    sortDesc: "M8 3v10 M4.5 9.5L8 13l3.5-3.5",
    sortBoth: "M5.5 6L8 3.5 10.5 6 M5.5 10L8 12.5 10.5 10",
    wrap: "M2.5 4h11 M2.5 8h9a2 2 0 0 1 0 4H9 M10.5 10.5L9 12l1.5 1.5 M2.5 12h4",
    width: "M2.5 8h11 M5 5.5L2.5 8 5 10.5 M11 5.5l2.5 2.5-2.5 2.5",
    reset: "M2.5 8a5.5 5.5 0 1 0 1.6-3.9 M2.5 2.5v2.6h2.6",
    alert: "M8 5.5v3.5 M8 11.2h.01 M8 1.8l6.5 11.4h-13z",
    clock: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z M8 5v3.2l2 1.3",
    // icon flags
    hold: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z M6.5 6v4 M9.5 6v4",
    hse: "M8 1.8l6.5 11.4h-13z M8 6v3.5 M8 11.2h.01",
    material: "M2.5 5l5.5-2.5L13.5 5v6L8 13.5 2.5 11z M2.5 5L8 7.5 13.5 5 M8 7.5v6",
    warning: "M8 1.8l6.5 11.4h-13z M8 6v3.5 M8 11.2h.01",
    info: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z M8 7.5v3.5 M8 5h.01",
    checkIcon: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z M5.5 8.2l1.8 1.8 3.2-3.5"
};

export function icon(name: string, label?: string, size = 16): SVGSVGElement {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("width", String(size));
    svg.setAttribute("height", String(size));
    svg.setAttribute("class", "wpt-ico");
    if (label) { svg.setAttribute("role", "img"); svg.setAttribute("aria-label", label); }
    else svg.setAttribute("aria-hidden", "true");
    const p = document.createElementNS(SVG_NS, "path");
    p.setAttribute("d", PATHS[name === "check" && label ? "checkIcon" : name] ?? PATHS.info);
    p.setAttribute("fill", "none");
    p.setAttribute("stroke", "currentColor");
    p.setAttribute("stroke-width", "1.5");
    p.setAttribute("stroke-linecap", "round");
    p.setAttribute("stroke-linejoin", "round");
    svg.appendChild(p);
    return svg;
}
