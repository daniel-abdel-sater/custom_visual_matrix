/** Share 0..1 → "46%", or "0.4%" under 1%. */
export function formatPct(share: number): string {
    const v = share * 100;
    if (v > 0 && v < 1) return v.toFixed(1) + "%";
    return Math.round(v) + "%";
}

export interface Change { text: string; good: boolean; }

/** "▲ 12.4% vs PY"; null when there is no usable comparison (0, blank). */
export function formatChange(current: number, comparison: number | undefined, suffix: string): Change | null {
    if (comparison == null || !Number.isFinite(comparison) || comparison === 0) return null;
    const ch = (current - comparison) / Math.abs(comparison) * 100;
    const good = ch >= 0;
    return { text: (good ? "▲ " : "▼ ") + Math.abs(ch).toFixed(1) + "%" + (suffix ? " " + suffix : ""), good };
}

/** Relative luminance 0..1 of "#rgb" / "#rrggbb"; 0 when unparsable (→ white text). */
export function luminance(hex: string): number {
    let h = (hex || "").trim().replace("#", "");
    if (h.length === 3) h = h.split("").map(c => c + c).join("");
    if (!/^[0-9a-f]{6}$/i.test(h)) return 0;
    const ch = [0, 2, 4].map(i => {
        const c = parseInt(h.slice(i, i + 2), 16) / 255;
        return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/** Text colour for a label drawn on `fill` (spec §6.2). */
export function labelColorOn(fill: string): string {
    return luminance(fill) > 0.45 ? "#0b1220" : "#ffffff";
}

/** Caption step: 100 cells → "1%", 400 → "0.25%", 300 → "0.33%". */
export function cellPctText(totalCells: number): string {
    const v = 100 / totalCells;
    return (Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100)) + "%";
}
