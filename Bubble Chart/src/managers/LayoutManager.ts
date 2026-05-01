import { BubblePoint } from "../dataParser";

export interface PositionedBubble {
    bubble: BubblePoint;
    cx: number;
    cy: number;
    r: number;
}

export interface LaneLayout {
    yCategory: string;
    top: number;
    height: number;
    bubbles: PositionedBubble[];
}

export interface LayoutResult {
    lanes: LaneLayout[];
    contentWidth: number;
    contentHeight: number;
    plotL: number;
    plotR: number;
    xToPx: (v: number) => number;
}

export interface LayoutInputs {
    bubbles: BubblePoint[];
    yCategories: string[];
    laneBubbleIds: Map<string, string[]>;
    bubbleById: Map<string, BubblePoint>;
    xMin: number;
    xMax: number;
    viewportWidth: number;
    zoom: number;
    minRadius: number;
    maxRadius: number;
    rowHeightAuto: boolean;
    rowHeight: number;
    repulsion: number;
    xAnchor: number;
    pad: { top: number; right: number; bottom: number; left: number };
}

export class LayoutManager {
    static layout(inp: LayoutInputs): LayoutResult {
        const contentWidth = inp.viewportWidth * inp.zoom;
        const plotL = inp.pad.left;
        const plotR = contentWidth - inp.pad.right;
        const plotW = Math.max(10, plotR - plotL);
        const xRange = inp.xMax - inp.xMin || 1;
        const xToPx = (v: number) => plotL + ((v - inp.xMin) / xRange) * plotW;

        const radius = (measure: number, allMeasures: number[]) => {
            // sqrt area-proportional within global measure range
            const lo = Math.min(...allMeasures, 0);
            const hi = Math.max(...allMeasures, 1);
            const t = hi > lo ? (measure - lo) / (hi - lo) : 0.5;
            return inp.minRadius + (inp.maxRadius - inp.minRadius) * Math.sqrt(Math.max(0, Math.min(1, t)));
        };
        const allMeasures = inp.bubbles.map(b => b.size);

        // per-lane height
        const laneHeights: number[] = inp.yCategories.map(y => {
            const ids = inp.laneBubbleIds.get(y) ?? [];
            const n = ids.length;
            if (!inp.rowHeightAuto) return inp.rowHeight;
            const avgR = (inp.minRadius + inp.maxRadius) / 2;
            const avgDia = avgR * 2;
            const horizCapacity = Math.max(6, plotW / (avgDia * 1.4));
            const visualRows = Math.max(1, n / horizCapacity);
            const calc = visualRows * avgDia * 1.6 + 16;
            return Math.max(60, Math.min(Math.max(110, calc), 600));
        });
        const totalLanesH = laneHeights.reduce((a, b) => a + b, 0);
        const contentHeight = inp.pad.top + totalLanesH + inp.pad.bottom;

        // per-lane positioning
        const lanes: LaneLayout[] = [];
        let yCursor = inp.pad.top;
        for (let i = 0; i < inp.yCategories.length; i++) {
            const y = inp.yCategories[i];
            const top = yCursor;
            const height = laneHeights[i];
            yCursor += height;
            const ids = inp.laneBubbleIds.get(y) ?? [];
            const lanePoints: PositionedBubble[] = ids.map(id => {
                const b = inp.bubbleById.get(id)!;
                return { bubble: b, cx: xToPx(b.x), cy: 0, r: radius(b.size, allMeasures) };
            });
            this.beeswarmRelax(lanePoints, top, top + height, plotL, plotR, inp.repulsion, inp.xAnchor);
            lanes.push({ yCategory: y, top, height, bubbles: lanePoints });
        }

        return { lanes, contentWidth, contentHeight, plotL, plotR, xToPx };
    }

    // Beeswarm: x stays anchored to data value, y free in lane.
    private static beeswarmRelax(
        pts: PositionedBubble[],
        laneTop: number,
        laneBottom: number,
        plotL: number,
        plotR: number,
        repulsion: number,
        xAnchor: number
    ): void {
        const laneCenter = (laneTop + laneBottom) / 2;
        const laneH = laneBottom - laneTop;
        let s = 1;
        for (const p of pts) {
            (p as any).targetX = p.cx;
            s = (s * 9301 + 49297) % 233280;
            const r = (s / 233280 - 0.5) * 0.7;
            p.cy = laneCenter + r * laneH;
        }
        const iter = 90;
        for (let it = 0; it < iter; it++) {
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
            for (const p of pts) p.cx += ((p as any).targetX - p.cx) * xAnchor * 0.15;
            for (const p of pts) p.cy += (laneCenter - p.cy) * 0.02;
            for (const p of pts) {
                p.cx = Math.max(plotL + p.r, Math.min(plotR - p.r, p.cx));
                p.cy = Math.max(laneTop + p.r + 1, Math.min(laneBottom - p.r - 1, p.cy));
            }
        }
    }
}
