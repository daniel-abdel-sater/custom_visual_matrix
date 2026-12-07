export type Align = "start" | "middle" | "end";
export type LegendPos = "right" | "left" | "top" | "bottom";
export interface Rect { x: number; y: number; w: number; h: number; }

export const PAD = 16;
export const MIN_CHART = 120;
export const LINE = 1.2;                         // CSS line-height used everywhere in the legend

export const gapFor = (width: number) => width > 1200 ? 48 : 24;
export const off = (space: number, a: Align) => a === "start" ? 0 : a === "end" ? Math.max(0, space) : Math.max(0, space) / 2;

/* ---------------- legend table ---------------- */

export interface LegendMetrics {
    inline: boolean; showHeaders: boolean; showTotal: boolean; showPercent: boolean; shareBar: boolean;
    headerFont: number; nameFont: number; pctFont: number; valueFont: number;
}

/** Row height in px; the renderer sets exactly this height so layout and DOM agree. */
export function legendRowHeight(m: LegendMetrics): number {
    if (m.inline) {
        const left = m.nameFont * LINE + (m.showPercent ? 4 + m.pctFont * LINE : 0) + (m.shareBar ? 6 + 6 : 0);
        return Math.ceil(Math.max(left, m.valueFont * LINE) + 2 * 12);
    }
    return Math.ceil(Math.max(m.nameFont, m.valueFont, m.showPercent ? m.pctFont : 0) * LINE + 2 * 14 + 1);
}

export function legendHeaderHeight(m: LegendMetrics): number {
    return Math.ceil(m.headerFont * LINE + 2 * 10 + 1);
}

export function legendContentHeight(m: LegendMetrics, rows: number, truncNote: boolean): number {
    const row = legendRowHeight(m);
    const head = !m.inline && m.showHeaders ? legendHeaderHeight(m) : 0;
    const total = !m.inline && m.showTotal ? row : 0;
    const note = truncNote ? Math.ceil(12 * LINE + 8) : 0;
    return head + rows * row + (m.inline ? rows * 4 : 0)   /* inline rows: margin-bottom 4px each */ + total + note;
}

/* ---------------- regions ---------------- */

export interface LayoutInput {
    width: number; height: number;
    /** Chart share of the container (%) when a legend shows; the legend gets the rest. 0 = auto. */
    chartPct: number;
    legend:{ show: boolean; position: LegendPos; align: Align; widthPct: number; contentHeight: number; minHeight: number };
}

export interface Layout {
    tiny: boolean;
    sideLegend: boolean;
    legend: (Rect & { scroll: boolean }) | null;
    chart: Rect;
}

export function computeLayout(i: LayoutInput): Layout {
    const W = i.width, H = i.height;
    const tiny = W < 160 || H < 120;
    const GAP = gapFor(W);
    const inner: Rect = { x: PAD, y: PAD, w: Math.max(0, W - 2 * PAD), h: Math.max(0, H - 2 * PAD) };
    const L = i.legend;
    if (tiny || !L.show) return { tiny, sideLegend: false, legend: null, chart: inner };
    const rest = (span: number) => Math.max(0, (span - GAP) * (1 - i.chartPct / 100));   // legend share when chartPct is set

    if (L.position === "top" || L.position === "bottom") {
        const lw = Math.min(inner.w, inner.w * L.widthPct / 100);
        const lh = i.chartPct > 0 ? rest(inner.h) : Math.max(0, Math.min(L.contentHeight, H * 0.45, inner.h - GAP - MIN_CHART));
        if (lh < Math.min(L.minHeight, L.contentHeight)) return { tiny, sideLegend: false, legend: null, chart: inner };   // no room: chart only
        const bottom = L.position === "bottom";
        return {
            tiny, sideLegend: false,
            legend: { x: inner.x + off(inner.w - lw, L.align), y: bottom ? inner.y + inner.h - lh : inner.y, w: lw, h: lh, scroll: L.contentHeight > lh + 0.5 },
            chart: { x: inner.x, y: bottom ? inner.y : inner.y + lh + GAP, w: inner.w, h: Math.max(0, inner.h - lh - GAP) }
        };
    }
    const lw = i.chartPct > 0 ? rest(inner.w) : Math.max(0, Math.min(Math.max(220, W * L.widthPct / 100), W - MIN_CHART - GAP - 2 * PAD, inner.w));
    const lh = Math.min(L.contentHeight, inner.h);
    const right = L.position === "right";
    return {
        tiny, sideLegend: true,
        legend: { x: right ? inner.x + inner.w - lw : inner.x, y: inner.y + off(inner.h - lh, L.align), w: lw, h: lh, scroll: L.contentHeight > lh + 0.5 },
        chart: { x: right ? inner.x : inner.x + lw + GAP, y: inner.y, w: Math.max(0, inner.w - lw - GAP), h: inner.h }
    };
}

/** Place a w×h block in the chart region: the cross axis follows alignment, the other is centred (spec §4.3). */
export function placeBlock(chart: Rect, w: number, h: number, align: Align, sideLegend: boolean): Rect {
    return sideLegend
        ? { x: chart.x + (chart.w - w) / 2, y: chart.y + off(chart.h - h, align), w, h }
        : { x: chart.x + off(chart.w - w, align), y: chart.y + (chart.h - h) / 2, w, h };
}

/* ---------------- waffle ---------------- */

export type FillDirection = "rows" | "columns" | "snake";
export type StartCorner = "topLeft" | "bottomLeft";

/** Largest remainder: counts always add up to totalCells (addendum §3). */
export function allocateCells(shares: number[], totalCells: number): number[] {
    if (!shares.length || shares.every(s => !(s > 0))) return shares.map(() => 0);
    const exact = shares.map(s => s * totalCells);
    const base = exact.map(Math.floor);
    const left = totalCells - base.reduce((a, b) => a + b, 0);
    const order = exact.map((v, i) => ({ i, rem: v - Math.floor(v) })).sort((a, b) => b.rem - a.rem || a.i - b.i);
    for (let k = 0; k < left; k++) base[order[k % order.length].i] += 1;
    return base;
}

/** Fill-order index n → grid row / column. */
export function cellPosition(n: number, rows: number, cols: number, dir: FillDirection, corner: StartCorner): { row: number; col: number } {
    let row: number, col: number;
    if (dir === "columns") { col = Math.floor(n / rows); row = n % rows; }
    else {
        row = Math.floor(n / cols); col = n % cols;
        if (dir === "snake" && row % 2 === 1) col = cols - 1 - col;
    }
    if (corner === "bottomLeft") row = rows - 1 - row;
    return { row, col };
}

export interface WaffleGrid { rows: number; cols: number; cell: number; reduced: boolean; w: number; h: number; }

/** Cell size for an area; falls back to 10 × 5 when cells would be under 4 px (addendum §5). */
export function waffleGrid(areaW: number, areaH: number, rows: number, cols: number, gap: number): WaffleGrid {
    const size = (r: number, c: number) => Math.floor(Math.min((areaW - (c - 1) * gap) / c, (areaH - (r - 1) * gap) / r));
    let cell = size(rows, cols), reduced = false;
    if (cell < 4 && !(rows === 5 && cols === 10)) { rows = 5; cols = 10; cell = size(rows, cols); reduced = true; }
    cell = Math.max(1, cell);
    return { rows, cols, cell, reduced, w: cols * cell + (cols - 1) * gap, h: rows * cell + (rows - 1) * gap };
}
