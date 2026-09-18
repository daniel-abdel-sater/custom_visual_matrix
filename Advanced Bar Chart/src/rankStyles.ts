"use strict";

/** Rank badge styles for Format → Category → Rank style. Icon styles decorate the top ranks and fall back to the number. */
export const RANK_STYLE_ITEMS = [
    { value: "off", displayName: "Off" },
    { value: "number", displayName: "Number  1 2 3" },
    { value: "pill", displayName: "Pill  #1 #2 #3" },
    { value: "circled", displayName: "Circled  ① ② ③" },
    { value: "solid", displayName: "Solid  ❶ ❷ ❸" },
    { value: "medals", displayName: "Medals (top 3)" },
    { value: "trophy", displayName: "Trophy (#1)" },
    { value: "crowns", displayName: "Crowns (top 3)" },
    { value: "stars", displayName: "Stars (top 3)" },
    { value: "ribbons", displayName: "Ribbons (top 3)" },
    { value: "flames", displayName: "Flames (top 3)" }
];

const SVG_NS = "http://www.w3.org/2000/svg";
const GOLD_SILVER_BRONZE = ["#f5b942", "#c3cbd6", "#d08a57"];
const FLAME = ["#ef4444", "#f97316", "#f5b942"];
const INK = "#1b2230";

type Shape = [tag: "path" | "circle" | "rect", attrs: Record<string, string>];

/** Icon shapes on a 24×24 grid; `c` is the tier colour. */
const ICONS: Record<string, (c: string) => Shape[]> = {
    medals: c => [
        ["path", { d: "M7 1.5h4.2l2 6H9z", fill: "#3b82f6" }],
        ["path", { d: "M12.8 1.5H17l-2 6h-4.2z", fill: "#ef4444" }],
        ["circle", { cx: "12", cy: "15", r: "7", fill: c }]
    ],
    trophy: c => [
        ["path", { d: "M7 3h10v4a5 5 0 0 1-10 0z", fill: c }],
        ["path", { d: "M7 4.5H4v1.5a3.5 3.5 0 0 0 3.5 3.5M17 4.5h3v1.5a3.5 3.5 0 0 1-3.5 3.5", fill: "none", stroke: c, "stroke-width": "1.6" }],
        ["rect", { x: "10.6", y: "11.5", width: "2.8", height: "4.5", fill: c }],
        ["rect", { x: "7", y: "16.5", width: "10", height: "3.5", rx: "1", fill: c }]
    ],
    crowns: c => [
        ["path", { d: "M3 17h18l-1.4-9.5-4.8 3.8L12 4.5l-2.8 6.8-4.8-3.8z", fill: c }],
        ["rect", { x: "3", y: "18.3", width: "18", height: "2.6", rx: "1", fill: c }]
    ],
    stars: c => [
        ["path", { d: "M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z", fill: c }]
    ],
    ribbons: c => [
        ["path", { d: "M8.2 12.5 6 21.5l3.6-1.8 2.4 2.6 1-8.3M15.8 12.5l2.2 9-3.6-1.8-2.4 2.6-1-8.3", fill: c, opacity: "0.75" }],
        ["circle", { cx: "12", cy: "8.5", r: "6", fill: c }],
        ["circle", { cx: "12", cy: "8.5", r: "3.2", fill: "none", stroke: INK, "stroke-opacity": "0.35", "stroke-width": "1.2" }]
    ],
    flames: c => [
        ["path", { d: "M12 1.8c1.2 4.2 5.6 5.8 5.6 11.4A5.6 5.6 0 0 1 6.4 13.2c0-3 1.9-4.6 2.3-7.1 1.8 1.4 2.4 3 2.5 4.7C12.6 8.3 12.5 5.2 12 1.8z", fill: c }],
        ["path", { d: "M12 12c.7 1.8 2.3 2.4 2.3 4.4a2.3 2.3 0 0 1-4.6 0c0-1.2.9-2 1.2-3.1.6.5.9 1.1 1 1.8.3-1.1.3-2 .1-3.1z", fill: "#fde68a" }]
    ]
};

function iconSvg(style: string, rank: number): SVGSVGElement {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const tier = (style === "flames" ? FLAME : GOLD_SILVER_BRONZE)[rank - 1];
    for (const [tag, attrs] of ICONS[style](tier)) {
        const shape = document.createElementNS(SVG_NS, tag);
        for (const [k, v] of Object.entries(attrs)) shape.setAttribute(k, v);
        svg.append(shape);
    }
    if (style === "medals") {
        const num = document.createElementNS(SVG_NS, "text");
        for (const [k, v] of Object.entries({ x: "12", y: "18.3", "text-anchor": "middle", "font-size": "9", "font-weight": "700", fill: INK })) num.setAttribute(k, v);
        num.textContent = String(rank);
        svg.append(num);
    }
    return svg;
}

/** The badge shown before a category label, or null when the style is off or the row has no rank. */
export function rankBadge(style: string, rank: number | null): HTMLElement | null {
    if (style === "off" || rank === null) return null;
    const badge = document.createElement("span");
    badge.className = "rb-rank";
    const iconRanks = style === "trophy" ? 1 : 3;
    if (ICONS[style] && rank <= iconRanks) {
        badge.classList.add("rb-rank-icon");
        badge.append(iconSvg(style, rank));
    } else if (style === "pill") {
        badge.classList.add("rb-rank-pill");
        badge.textContent = `#${rank}`;
    } else if (style === "circled" && rank <= 20) {
        badge.classList.add("rb-rank-glyph");
        badge.textContent = String.fromCodePoint(0x2460 + rank - 1);
    } else if (style === "solid" && rank <= 10) {
        badge.classList.add("rb-rank-glyph");
        badge.textContent = String.fromCodePoint(0x2776 + rank - 1);
    } else {
        badge.textContent = String(rank);
    }
    return badge;
}
