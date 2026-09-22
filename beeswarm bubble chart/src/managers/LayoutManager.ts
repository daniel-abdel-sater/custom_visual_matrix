import { BubblePoint } from "../dataParser";

export type Orientation = "rows" | "columns";

export interface PositionedBubble {
    bubble: BubblePoint;
    cx: number;          // SVG x position (px)
    cy: number;          // SVG y position (px)
    r: number;           // radius (px)
}

/** Lane geometry, orientation-agnostic.
 *  - rows mode    → cross axis is vertical: crossStart = top px, crossSize = height px
 *  - columns mode → cross axis is horizontal: crossStart = left px, crossSize = width px
 */
export interface LaneLayout {
    yCategory: string;
    crossStart: number;
    crossSize: number;
    bubbles: PositionedBubble[];
}

export interface LayoutResult {
    lanes: LaneLayout[];
    contentWidth: number;
    contentHeight: number;
    /** Plot-area inner bounds along the VALUE axis (not the cross axis). */
    plotMin: number;
    plotMax: number;
    /** Map a data value → pixel position along the value axis (X in rows, Y in columns). */
    valueToPx: (v: number) => number;
    orientation: Orientation;
}

export interface LayoutInputs {
    bubbles: BubblePoint[];
    yCategories: string[];
    laneBubbleIds: Map<string, string[]>;
    bubbleById: Map<string, BubblePoint>;
    xMin: number;
    xMax: number;
    viewportWidth: number;
    viewportHeight: number;
    zoom: number;
    minRadius: number;
    maxRadius: number;
    rowHeightAuto: boolean;
    rowHeight: number;
    repulsion: number;
    xAnchor: number;
    pad: { top: number; right: number; bottom: number; left: number };
    orientation: Orientation;
}

export class LayoutManager {
    static layout(inp: LayoutInputs): LayoutResult {
        return inp.orientation === "columns" ? this.layoutColumns(inp) : this.layoutRows(inp);
    }

    /** ROWS mode (default) — categories as horizontal lanes; value axis is X (horizontal). */
    private static layoutRows(inp: LayoutInputs): LayoutResult {
        const contentWidth = inp.viewportWidth * inp.zoom;
        const plotL = inp.pad.left;
        const plotR = contentWidth - inp.pad.right;
        const plotW = Math.max(10, plotR - plotL);
        const xRange = inp.xMax - inp.xMin || 1;
        const valueToPx = (v: number) => plotL + ((v - inp.xMin) / xRange) * plotW;

        const allMeasures = inp.bubbles.map(b => b.size);
        const radius = (m: number) => this.radiusFor(m, allMeasures, inp.minRadius, inp.maxRadius);

        const laneSizes: number[] = inp.yCategories.map(y => {
            const n = (inp.laneBubbleIds.get(y) ?? []).length;
            if (!inp.rowHeightAuto) return inp.rowHeight;
            const avgR = (inp.minRadius + inp.maxRadius) / 2;
            const avgDia = avgR * 2;
            const horizCapacity = Math.max(6, plotW / (avgDia * 1.4));
            const visualRows = Math.max(1, n / horizCapacity);
            const calc = visualRows * avgDia * 1.6 + 16;
            return Math.max(60, Math.min(Math.max(110, calc), 600));
        });
        const totalLanes = laneSizes.reduce((a, b) => a + b, 0);
        const contentHeight = inp.pad.top + totalLanes + inp.pad.bottom;

        const lanes: LaneLayout[] = [];
        let cursor = inp.pad.top;
        for (let i = 0; i < inp.yCategories.length; i++) {
            const y = inp.yCategories[i];
            const top = cursor;
            const height = laneSizes[i];
            cursor += height;
            const ids = inp.laneBubbleIds.get(y) ?? [];
            const pts: PositionedBubble[] = ids.map(id => {
                const b = inp.bubbleById.get(id)!;
                return { bubble: b, cx: valueToPx(b.x), cy: 0, r: radius(b.size) };
            });
            this.beeswarmRelaxHorizontal(pts, top, top + height, plotL, plotR, inp.repulsion, inp.xAnchor);
            lanes.push({ yCategory: y, crossStart: top, crossSize: height, bubbles: pts });
        }

        return {
            lanes, contentWidth, contentHeight,
            plotMin: plotL, plotMax: plotR,
            valueToPx, orientation: "rows"
        };
    }

    /** COLUMNS mode — categories as vertical strips; value axis is Y (vertical, top→bottom = high→low). */
    private static layoutColumns(inp: LayoutInputs): LayoutResult {
        const contentHeight = inp.viewportHeight * inp.zoom;
        const plotT = inp.pad.top;
        const plotB = contentHeight - inp.pad.bottom;
        const plotH = Math.max(10, plotB - plotT);
        const yRange = inp.xMax - inp.xMin || 1;
        // Convention: higher data value = higher on screen (smaller y-pixel)
        // → invert so plotT corresponds to xMax, plotB to xMin.
        const valueToPx = (v: number) => plotT + (1 - (v - inp.xMin) / yRange) * plotH;

        const allMeasures = inp.bubbles.map(b => b.size);
        const radius = (m: number) => this.radiusFor(m, allMeasures, inp.minRadius, inp.maxRadius);

        // Natural (content-driven) lane widths
        const naturalLaneSizes: number[] = inp.yCategories.map(y => {
            const n = (inp.laneBubbleIds.get(y) ?? []).length;
            if (!inp.rowHeightAuto) return inp.rowHeight;
            const avgR = (inp.minRadius + inp.maxRadius) / 2;
            const avgDia = avgR * 2;
            const vertCapacity = Math.max(6, plotH / (avgDia * 1.4));
            const visualCols = Math.max(1, n / vertCapacity);
            const calc = visualCols * avgDia * 1.6 + 16;
            return Math.max(60, Math.min(Math.max(110, calc), 600));
        });
        const naturalTotal = naturalLaneSizes.reduce((a, b) => a + b, 0);

        // STRETCH-TO-FIT: if natural total is narrower than the available plot width,
        // expand each lane proportionally so columns fill the viewport. If natural total
        // is wider, keep natural sizes — PanZoomManager handles horizontal scroll/pan.
        // Only auto-stretch when rowHeightAuto is on (manual rowHeight = explicit user choice).
        const availablePlotW = Math.max(10, inp.viewportWidth - inp.pad.left - inp.pad.right);
        const shouldStretch = inp.rowHeightAuto && naturalTotal < availablePlotW;
        const laneSizes = shouldStretch
            ? naturalLaneSizes.map(s => s * (availablePlotW / naturalTotal))
            : naturalLaneSizes.slice();

        const totalLanes = laneSizes.reduce((a, b) => a + b, 0);
        const contentWidth = inp.pad.left + totalLanes + inp.pad.right;

        const lanes: LaneLayout[] = [];
        let cursor = inp.pad.left;
        for (let i = 0; i < inp.yCategories.length; i++) {
            const y = inp.yCategories[i];
            const left = cursor;
            const width = laneSizes[i];
            cursor += width;
            const ids = inp.laneBubbleIds.get(y) ?? [];
            const pts: PositionedBubble[] = ids.map(id => {
                const b = inp.bubbleById.get(id)!;
                return { bubble: b, cx: 0, cy: valueToPx(b.x), r: radius(b.size) };
            });
            this.beeswarmRelaxVertical(pts, left, left + width, plotT, plotB, inp.repulsion, inp.xAnchor);
            lanes.push({ yCategory: y, crossStart: left, crossSize: width, bubbles: pts });
        }

        return {
            lanes, contentWidth, contentHeight,
            plotMin: plotT, plotMax: plotB,
            valueToPx, orientation: "columns"
        };
    }

    private static radiusFor(measure: number, all: number[], minR: number, maxR: number): number {
        const lo = Math.min(...all, 0);
        const hi = Math.max(...all, 1);
        const t = hi > lo ? (measure - lo) / (hi - lo) : 0.5;
        return minR + (maxR - minR) * Math.sqrt(Math.max(0, Math.min(1, t)));
    }

    /** Beeswarm with HORIZONTAL anchor: x = data value (anchored), y free within lane. (rows mode) */
    private static beeswarmRelaxHorizontal(
        pts: PositionedBubble[],
        laneTop: number, laneBottom: number,
        plotL: number, plotR: number,
        repulsion: number, anchor: number
    ): void {
        const center = (laneTop + laneBottom) / 2;
        const laneH = laneBottom - laneTop;
        let s = 1;
        for (const p of pts) {
            (p as any).targetX = p.cx;
            s = (s * 9301 + 49297) % 233280;
            p.cy = center + (s / 233280 - 0.5) * 0.7 * laneH;
        }
        for (let it = 0; it < 90; it++) {
            for (let i = 0; i < pts.length; i++) {
                for (let j = i + 1; j < pts.length; j++) {
                    const a = pts[i], b = pts[j];
                    const dx = b.cx - a.cx, dy = b.cy - a.cy;
                    const dist = Math.sqrt(dx*dx + dy*dy) || 0.01;
                    const minDist = a.r + b.r + 1.5;
                    if (dist < minDist) {
                        const overlap = (minDist - dist) * 0.5 * repulsion;
                        const ux = dx / dist, uy = dy / dist;
                        a.cx -= ux * overlap; b.cx += ux * overlap;
                        a.cy -= uy * overlap; b.cy += uy * overlap;
                    }
                }
            }
            for (const p of pts) p.cx += ((p as any).targetX - p.cx) * anchor * 0.15;
            for (const p of pts) p.cy += (center - p.cy) * 0.02;
            for (const p of pts) {
                p.cx = Math.max(plotL + p.r, Math.min(plotR - p.r, p.cx));
                p.cy = Math.max(laneTop + p.r + 1, Math.min(laneBottom - p.r - 1, p.cy));
            }
        }
    }

    /** Beeswarm with VERTICAL anchor: y = data value (anchored), x free within column. (columns mode) */
    private static beeswarmRelaxVertical(
        pts: PositionedBubble[],
        laneLeft: number, laneRight: number,
        plotT: number, plotB: number,
        repulsion: number, anchor: number
    ): void {
        const center = (laneLeft + laneRight) / 2;
        const laneW = laneRight - laneLeft;
        let s = 1;
        for (const p of pts) {
            (p as any).targetY = p.cy;
            s = (s * 9301 + 49297) % 233280;
            p.cx = center + (s / 233280 - 0.5) * 0.7 * laneW;
        }
        for (let it = 0; it < 90; it++) {
            for (let i = 0; i < pts.length; i++) {
                for (let j = i + 1; j < pts.length; j++) {
                    const a = pts[i], b = pts[j];
                    const dx = b.cx - a.cx, dy = b.cy - a.cy;
                    const dist = Math.sqrt(dx*dx + dy*dy) || 0.01;
                    const minDist = a.r + b.r + 1.5;
                    if (dist < minDist) {
                        const overlap = (minDist - dist) * 0.5 * repulsion;
                        const ux = dx / dist, uy = dy / dist;
                        a.cx -= ux * overlap; b.cx += ux * overlap;
                        a.cy -= uy * overlap; b.cy += uy * overlap;
                    }
                }
            }
            for (const p of pts) p.cy += ((p as any).targetY - p.cy) * anchor * 0.15;
            for (const p of pts) p.cx += (center - p.cx) * 0.02;
            for (const p of pts) {
                p.cy = Math.max(plotT + p.r, Math.min(plotB - p.r, p.cy));
                p.cx = Math.max(laneLeft + p.r + 1, Math.min(laneRight - p.r - 1, p.cx));
            }
        }
    }
}
