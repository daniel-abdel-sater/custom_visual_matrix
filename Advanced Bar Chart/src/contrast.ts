"use strict";

/**
 * Text that stays readable on a solid pill. Power BI's own badges do the same: a dark fill takes white text,
 * a light one takes near-black. Only colours the visual can parse are judged — anything else (a CSS name from
 * an fx field value, say) gets white, which is the safer guess on the palettes this card ships with.
 */
const HEX = /^#([0-9a-f]{3,8})$/i;
const RGB = /^rgba?\(([^)]+)\)$/i;

const WHITE = "#ffffff";
const INK = "#10151c";

/** sRGB → relative luminance (WCAG). */
function luminance(r: number, g: number, b: number): number {
    const channel = (v: number): number => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function parse(color: string): [number, number, number] | null {
    const hex = HEX.exec(color.trim());
    if (hex) {
        const h = hex[1];
        const full = h.length <= 4 ? h.slice(0, 3).split("").map(c => c + c).join("") : h.slice(0, 6);
        if (full.length !== 6) return null;
        return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
    }
    const rgb = RGB.exec(color.trim());
    if (!rgb) return null;
    const parts = rgb[1].split(/[\s,/]+/).filter(Boolean).slice(0, 3).map(v => (v.endsWith("%") ? +v.slice(0, -1) * 2.55 : +v));
    return parts.length === 3 && parts.every(v => Number.isFinite(v)) ? [parts[0], parts[1], parts[2]] : null;
}

export function textOn(fill: string): string {
    const rgb = parse(fill);
    return rgb && luminance(rgb[0], rgb[1], rgb[2]) > 0.45 ? INK : WHITE;
}
