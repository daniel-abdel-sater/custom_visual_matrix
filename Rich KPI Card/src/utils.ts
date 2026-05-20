export function escapeHtml(str: string): string {
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
}

export function formatDate(date: Date): string {
    if (!date || isNaN(date.getTime())) return "";
    const M = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    return `${M[date.getMonth()]} ${String(date.getDate()).padStart(2, "0")}, ${date.getFullYear()}`;
}

export function formatNumber(val: number, decimals: number = 0): string {
    if (val == null || isNaN(val)) return "";
    const abs = Math.abs(val);
    if (abs >= 1e9) return (val / 1e9).toFixed(1) + "B";
    if (abs >= 1e6) return (val / 1e6).toFixed(2) + "M";
    if (abs >= 1e3) return (val / 1e3).toFixed(decimals > 0 ? decimals : 0) + "K";
    return val.toFixed(decimals);
}

export function clamp(val: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, val));
}

export function el(tag: string, className?: string, parent?: HTMLElement): HTMLElement {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (parent) parent.appendChild(e);
    return e;
}

export function svgEl(tag: string, attrs: Record<string, string>): SVGElement {
    const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
}

// Convert a hex color like "#f5b849" or "#abc" to "r, g, b" for CSS rgba() composition.
export function hexToRgb(hex: string): string {
    if (!hex) return "245, 184, 73";
    let h = hex.trim().replace(/^#/, "");
    if (h.length === 3) h = h.split("").map(c => c + c).join("");
    if (h.length !== 6 || !/^[0-9a-fA-F]{6}$/.test(h)) return "245, 184, 73";
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return `${r}, ${g}, ${b}`;
}
