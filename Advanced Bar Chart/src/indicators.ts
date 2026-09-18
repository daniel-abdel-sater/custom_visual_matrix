"use strict";

/**
 * Shared indicator library: the same 37 sets and names as Rich KPI Card
 * (source of truth: danbi-pbi-global-theme card_system.py §B). Each set is [up, down, neutral].
 */
export const GLYPH_SETS: Record<string, [string, string, string]> = {
    "triangles":     ["▲", "▼", "—"],
    "triangles-sm":  ["▴", "▾", "—"],
    "triangles-out": ["△", "▽", "—"],
    "chevron":       ["∧", "∨", "—"],
    "arrows":        ["↑", "↓", "→"],
    "arrows-bold":   ["⬆", "⬇", "➡"],
    "arrows-dbl":    ["⇑", "⇓", "⇔"],
    "arrows-long":   ["⇧", "⇩", "⇨"],
    "arrows-diag":   ["↗", "↘", "↔"],
    "arrows-rotate": ["↻", "↺", "○"],
    "plus-minus":    ["+", "−", "="],
    "caret":         ["^", "v", "—"],
    "bars-dbl":      ["⇈", "⇊", "⇹"],
    "circle":        ["⊕", "⊖", "⊙"],
    "dot":           ["●", "●", "●"],
    "square":        ["■", "■", "■"],
    "star":          ["★", "★", "☆"],
    "flag":          ["⚑", "⚐", "—"],
    "delta":         ["Δ", "▽", "—"],
    "bold-diag":     ["➚", "➘", "➔"],
    "arrows-curved": ["⤴", "⤵", "↔"],
    "check-x":       ["✓", "✗", "—"],
    "wedge":         ["⋀", "⋁", "—"],
    "arrows-bar":    ["↟", "↡", "↔"],
    "pointer":       ["▶", "◀", "●"],
    "none":          ["", "", ""]
};

const SVG_NS = "http://www.w3.org/2000/svg";
const STROKE = `fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"`;
const svg = (anim: string, attrs: string, body: string): string =>
    `<svg xmlns="${SVG_NS}" class="sc-ind-icon${anim ? " " + anim : ""}" viewBox="0 0 24 24" ${attrs}>${body}</svg>`;

/** Animated SVG sets. Markup is constant (never user data) and is parsed with DOMParser, not innerHTML. */
export const SVG_SETS: Record<string, [string, string, string]> = {
    "svg-solid-arrow": [
        svg("sc-anim-bounce-up", `fill="currentColor"`, `<path d="M12 4 4 12h5v8h6v-8h5z"/>`),
        svg("sc-anim-bounce-down", `fill="currentColor"`, `<path d="M12 20 20 12h-5V4H9v8H4z"/>`),
        svg("sc-anim-pulse", `${STROKE} stroke-width="3"`, `<path d="M5 12h14"/>`)],
    "svg-trend-line": [
        svg("sc-anim-draw", `${STROKE} stroke-width="2.5"`, `<path d="M3 17 9 11l4 4 8-8"/>`),
        svg("sc-anim-draw", `${STROKE} stroke-width="2.5"`, `<path d="M3 7l6 6 4-4 8 8"/>`),
        svg("sc-anim-draw", `${STROKE} stroke-width="3"`, `<path d="M3 12h18"/>`)],
    "svg-bars": [
        svg("", `fill="currentColor"`, `<rect class="sc-bar-b1" x="3" y="13" width="4" height="7" rx="1"/><rect class="sc-bar-b2" x="10" y="9" width="4" height="11" rx="1"/><rect class="sc-bar-b3" x="17" y="5" width="4" height="15" rx="1"/>`),
        svg("", `fill="currentColor"`, `<rect class="sc-bar-b1" x="3" y="5" width="4" height="15" rx="1"/><rect class="sc-bar-b2" x="10" y="9" width="4" height="11" rx="1"/><rect class="sc-bar-b3" x="17" y="13" width="4" height="7" rx="1"/>`),
        svg("", `fill="currentColor"`, `<rect class="sc-bar-b1" x="3" y="9" width="4" height="11" rx="1"/><rect class="sc-bar-b2" x="10" y="9" width="4" height="11" rx="1"/><rect class="sc-bar-b3" x="17" y="9" width="4" height="11" rx="1"/>`)],
    "svg-circle-arrow": [
        svg("sc-anim-glow", `${STROKE} stroke-width="2.5"`, `<circle cx="12" cy="12" r="8"/><path d="M12 16V8M8.5 11.5L12 8l3.5 3.5"/>`),
        svg("sc-anim-glow", `${STROKE} stroke-width="2.5"`, `<circle cx="12" cy="12" r="8"/><path d="M12 8v8M8.5 12.5L12 16l3.5-3.5"/>`),
        svg("sc-anim-pulse", `${STROKE} stroke-width="2.5"`, `<circle cx="12" cy="12" r="8"/><path d="M8 12h8"/>`)],
    "svg-chevron-dbl": [
        svg("sc-anim-bounce-up", `${STROKE} stroke-width="2.8"`, `<path d="M7 14l5-5 5 5"/><path d="M7 20l5-5 5 5"/>`),
        svg("sc-anim-bounce-down", `${STROKE} stroke-width="2.8"`, `<path d="M7 4l5 5 5-5"/><path d="M7 10l5 5 5-5"/>`),
        svg("sc-anim-pulse", `${STROKE} stroke-width="3"`, `<path d="M5 9h14"/><path d="M5 15h14"/>`)],
    "svg-curve": [
        svg("sc-anim-draw", `${STROKE} stroke-width="2.5"`, `<path d="M3 17C7 17 8 8 13 8C17 8 18 4 21 4"/>`),
        svg("sc-anim-draw", `${STROKE} stroke-width="2.5"`, `<path d="M3 7C7 7 8 16 13 16C17 16 18 20 21 20"/>`),
        svg("sc-anim-draw", `${STROKE} stroke-width="2.5"`, `<path d="M3 12C5 9 7 15 9 12C11 9 13 15 15 12C17 9 19 15 21 12"/>`)],
    "svg-trend-arrow": [
        svg("sc-anim-trend-up", `${STROKE} stroke-width="2.5"`, `<path pathLength="100" d="M2 21 L7 13 L11 17 L21 4 M16 4 L21 4 L21 11"/>`),
        svg("sc-anim-trend-down", `${STROKE} stroke-width="2.5"`, `<path pathLength="100" d="M2 3 L7 11 L11 7 L21 20 M16 20 L21 20 L21 13"/>`),
        svg("sc-anim-trend-neut", `${STROKE} stroke-width="2.5"`, `<path pathLength="100" d="M3 12 L21 12 M17 8 L21 12 L17 16"/>`)],
    "svg-glow-trend": [
        svg("sc-anim-glow-pulse", `${STROKE} stroke-width="2.8"`, `<path d="M3 17L9 11L13 15L21 7"/><path d="M16 7H21V12"/>`),
        svg("sc-anim-glow-pulse", `${STROKE} stroke-width="2.8"`, `<path d="M3 7L9 13L13 9L21 17"/><path d="M16 17H21V12"/>`),
        svg("sc-anim-glow-pulse", `${STROKE} stroke-width="2.8"`, `<path d="M5 12H19"/>`)],
    "svg-neon-scan": [
        svg("sc-anim-glow-pulse", `${STROKE} stroke-width="3"`, `<path class="sc-anim-neon-scan" pathLength="100" d="M4 18L10 12L14 15L20 6"/>`),
        svg("sc-anim-glow-pulse", `${STROKE} stroke-width="3"`, `<path class="sc-anim-neon-scan" pathLength="100" d="M4 6L10 12L14 9L20 18"/>`),
        svg("sc-anim-glow-pulse", `${STROKE} stroke-width="3"`, `<path class="sc-anim-neon-scan" pathLength="100" d="M4 12L9 8L14 16L20 12"/>`)],
    "svg-glow-kpi": [
        svg("sc-anim-glow-pulse", `${STROKE} stroke-width="2.6"`, `<circle cx="12" cy="12" r="8"/><path d="M12 16V8M8 12L12 8L16 12"/>`),
        svg("sc-anim-glow-pulse", `${STROKE} stroke-width="2.6"`, `<circle cx="12" cy="12" r="8"/><path d="M12 8V16M8 12L12 16L16 12"/>`),
        svg("sc-anim-glow-pulse", `${STROKE} stroke-width="2.6"`, `<circle cx="12" cy="12" r="8"/><path d="M8 12H16"/>`)],
    "svg-glow-dot": [
        svg("sc-anim-glow-pulse", `fill="currentColor"`, `<circle cx="12" cy="12" r="5"/>`),
        svg("sc-anim-glow-pulse", `fill="currentColor"`, `<circle cx="12" cy="12" r="5"/>`),
        svg("sc-anim-glow-pulse", `fill="currentColor"`, `<circle cx="12" cy="12" r="5"/>`)]
};

export const INDICATOR_ITEMS: { value: string; displayName: string }[] = [
    { value: "triangles", displayName: "Filled Triangles ▲▼" },
    { value: "triangles-sm", displayName: "Small Triangles ▴▾" },
    { value: "triangles-out", displayName: "Outlined Triangles △▽" },
    { value: "chevron", displayName: "Chevrons ∧∨" },
    { value: "arrows", displayName: "Arrows ↑↓" },
    { value: "arrows-bold", displayName: "Bold Arrows ⬆⬇" },
    { value: "arrows-dbl", displayName: "Double Arrows ⇑⇓" },
    { value: "arrows-long", displayName: "Long Arrows ⇧⇩" },
    { value: "arrows-diag", displayName: "Diagonal ↗↘" },
    { value: "arrows-rotate", displayName: "Rotate ↻↺" },
    { value: "plus-minus", displayName: "Plus / Minus +−" },
    { value: "caret", displayName: "Caret ^v" },
    { value: "bars-dbl", displayName: "Double Lines ⇈⇊" },
    { value: "circle", displayName: "Circle ⊕⊖" },
    { value: "dot", displayName: "Dot ●" },
    { value: "square", displayName: "Square ■" },
    { value: "star", displayName: "Star ★☆" },
    { value: "flag", displayName: "Flag ⚑⚐" },
    { value: "delta", displayName: "Delta Δ▽" },
    { value: "bold-diag", displayName: "Diagonal Bold ➚➘" },
    { value: "arrows-curved", displayName: "Curved ⤴⤵" },
    { value: "check-x", displayName: "Check / X ✓✗" },
    { value: "wedge", displayName: "Wedge ⋀⋁" },
    { value: "arrows-bar", displayName: "Arrow Bar ↟↡" },
    { value: "pointer", displayName: "Pointer ▶◀" },
    { value: "svg-solid-arrow", displayName: "Solid Arrow (anim)" },
    { value: "svg-trend-line", displayName: "Trend Line (anim)" },
    { value: "svg-bars", displayName: "Bar Chart (anim)" },
    { value: "svg-circle-arrow", displayName: "Circle Arrow (anim)" },
    { value: "svg-chevron-dbl", displayName: "Dbl Chevron (anim)" },
    { value: "svg-curve", displayName: "Smooth Curve (anim)" },
    { value: "svg-trend-arrow", displayName: "Trend Arrow (anim)" },
    { value: "svg-glow-trend", displayName: "Glow Trend (anim)" },
    { value: "svg-neon-scan", displayName: "Neon Scan (anim)" },
    { value: "svg-glow-kpi", displayName: "Glow KPI (anim)" },
    { value: "svg-glow-dot", displayName: "Glow Dot (anim)" },
    { value: "none", displayName: "None" }
];

export type Direction = 0 | 1 | 2; // up, down, neutral

/** Glyph text or SVG markup for a set and direction. Unknown set names fall back to filled triangles. */
export function indicatorMark(set: string, dir: Direction): { glyph: string; svg: string | null } {
    const svgSet = SVG_SETS[set];
    if (svgSet) return { glyph: "", svg: svgSet[dir] };
    return { glyph: (GLYPH_SETS[set] ?? GLYPH_SETS["triangles"])[dir], svg: null };
}

/**
 * True when the set draws up and down differently. Sets whose marks look the same
 * (dot, square, star, glow dot) keep the minus sign on the number instead.
 */
export function indicatorShowsDirection(set: string): boolean {
    if (set === "none") return false;
    if (SVG_SETS[set]) return set !== "svg-glow-dot";
    const g = GLYPH_SETS[set] ?? GLYPH_SETS["triangles"];
    return g[0] !== g[1];
}

const svgTemplates = new Map<string, Element>();

/** Builds an SVG element from constant library markup (cached template, cloned per use). */
export function createIndicatorSvg(markup: string): Element {
    let template = svgTemplates.get(markup);
    if (!template) {
        template = new DOMParser().parseFromString(markup, "image/svg+xml").documentElement;
        svgTemplates.set(markup, template);
    }
    return document.importNode(template, true);
}
