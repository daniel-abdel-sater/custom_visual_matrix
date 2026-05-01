import powerbi from "powerbi-visuals-api";
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import ITooltipService = powerbi.extensibility.ITooltipService;
import { LayoutResult, PositionedBubble } from "./LayoutManager";
import { BubblePoint, ParsedData } from "../dataParser";
import { VisualSettings } from "../formattingSettings";

const NS = "http://www.w3.org/2000/svg";

export interface RenderRefs {
    root: HTMLElement;
    yLabelsHost: HTMLElement;
    yLabelsSvg: SVGSVGElement;
    innerPlot: HTMLElement;
    chartSvg: SVGSVGElement;
    xAxisHost: HTMLElement;
    xAxisSvg: SVGSVGElement;
}

export interface RenderInputs {
    parsed: ParsedData;
    layout: LayoutResult;
    settings: VisualSettings;
    panX: number;
    panY: number;
    selectedBubbleIds: Set<string>;
    mutedLegendGroups: Set<string>;
    effectiveXMin: number;
    effectiveXMax: number;
    effectiveReference: number;   // measure value if bound, else format-pane referenceValue
}

export interface RenderCallbacks {
    onBubbleClick: (b: BubblePoint, e: MouseEvent) => void;
    onBubbleContextMenu: (b: BubblePoint, e: MouseEvent) => void;
    onBubbleHover: (b: BubblePoint, e: MouseEvent) => void;
    onBubbleHoverEnd: () => void;
    onLaneClick: (yCategory: string, e: MouseEvent) => void;
    onLaneContextMenu: (yCategory: string, e: MouseEvent) => void;
}

function el(tag: string, attrs: Record<string, string | number>): SVGElement {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, String(attrs[k]));
    return e as SVGElement;
}
function clearNode(n: Element): void {
    while (n.firstChild) n.removeChild(n.firstChild);
}

/**
 * Three-tier render pipeline (parent §10 / generic-pbi-live-update-pipeline skill).
 *
 *   rebuild()       – full DOM teardown + recreate. First load, structure changed,
 *                     row count differs, lane count differs, heartbeat recovery.
 *   diffUpdate()    – same lane structure, bubble set changed (add/remove). Currently
 *                     falls back to rebuild() because beeswarm layout depends on the
 *                     full set; in-place add/remove would invalidate positions for
 *                     siblings. Documented as future optimization.
 *   patchSettings() – same bubbles, same lanes, same positions — only colors,
 *                     classes, and styling changed. Iterate existing <circle> nodes
 *                     and mutate attributes in place. No clearNode, no rebuild.
 */
export class RenderManager {
    private legendColorMap = new Map<string, string>();
    private bubbleNodes = new Map<string, SVGCircleElement>();   // bubbleId → DOM
    private lastStructuralHash = "";

    constructor(
        private refs: RenderRefs,
        private host: IVisualHost,
        private tooltipService: ITooltipService,
        private cb: RenderCallbacks
    ) {}

    setLegendColorMap(map: Map<string, string>): void {
        this.legendColorMap = new Map(map);
    }

    getLegendColor(group: string | null): string | null {
        if (group == null) return null;
        return this.legendColorMap.get(group) ?? null;
    }

    /** CSS-variable patch — zero DOM work. Always safe to call. */
    applyCssVariables(s: VisualSettings, isDark: boolean): void {
        const r = this.refs.root;
        r.style.setProperty("--bubble-opacity", String(s.bubbles.opacity.value));
        r.style.setProperty("--bubble-default", s.bubbles.defaultColor.value.value);
        r.style.setProperty("--axis-color", s.xAxis.axisColor.value.value);
        r.style.setProperty("--tick-fs", `${s.xAxis.tickFontSize.value}px`);
        r.style.setProperty("--legend-fs", `${s.legendCard.fontSize.value}px`);
        // Reference line styling — class .zero-line reads these
        r.style.setProperty("--ref-color", s.xAxis.referenceColor.value.value);
        r.style.setProperty("--ref-thickness", `${Math.max(0.5, +s.xAxis.referenceThickness.value || 1.5)}`);
        r.style.setProperty("--ref-dasharray", s.xAxis.referenceDashed.value === true ? "4 3" : "0");
        r.classList.toggle("dark", isDark);
        r.classList.toggle("legend-bold", s.legendCard.bold.value === true);
    }

    /** Structural fingerprint — anything in here changing requires rebuild (positions move). */
    structuralHash(parsed: ParsedData, settings: VisualSettings, layout: LayoutResult, effXMin: number, effXMax: number, effReference: number): string {
        return [
            parsed.bubbles.length,
            parsed.yCategories.length,
            parsed.bubbles.map(b => b.bubbleId).join(","),
            // settings that affect layout / lane heights / radii
            settings.bubbles.minRadius.value, settings.bubbles.maxRadius.value,
            settings.layout.rowHeightAuto.value, settings.layout.rowHeight.value,
            settings.layout.repulsion.value, settings.layout.xAnchor.value,
            settings.xAxis.showZero.value,
            effXMin, effXMax, effReference,
            layout.contentWidth, layout.contentHeight
        ].join("|");
    }

    /** TIER 1 — full rebuild. */
    rebuild(inp: RenderInputs): void {
        const innerPlot = this.refs.innerPlot;
        const viewportW = innerPlot.clientWidth;
        const viewportH = innerPlot.clientHeight;
        if (!viewportW || !viewportH) return;

        const { parsed, layout, settings, panX, panY, selectedBubbleIds, mutedLegendGroups } = inp;
        this.bubbleNodes.clear();

        const chartSvg = this.refs.chartSvg;
        clearNode(chartSvg);
        chartSvg.setAttribute("width", String(layout.contentWidth));
        chartSvg.setAttribute("height", String(layout.contentHeight));
        chartSvg.style.transform = `translate(${panX}px, ${panY}px)`;
        chartSvg.style.transformOrigin = "0 0";

        // lane backgrounds + separators
        for (let i = 0; i < layout.lanes.length; i++) {
            const ln = layout.lanes[i];
            if (i % 2 === 0) {
                chartSvg.appendChild(el("rect", {
                    class: "lane-bg", x: 0, y: ln.top,
                    width: layout.contentWidth, height: ln.height
                }));
            }
            chartSvg.appendChild(el("line", {
                class: "lane-line", x1: 0, x2: layout.contentWidth, y1: ln.top, y2: ln.top
            }));
        }
        const lastY = layout.lanes.length > 0
            ? layout.lanes[layout.lanes.length - 1].top + layout.lanes[layout.lanes.length - 1].height
            : 0;
        chartSvg.appendChild(el("line", {
            class: "lane-line", x1: 0, x2: layout.contentWidth, y1: lastY, y2: lastY
        }));

        // reference line (formerly zero line) — drawn at effectiveReference if visible in range
        if (settings.xAxis.showZero.value && inp.effectiveReference >= inp.effectiveXMin && inp.effectiveReference <= inp.effectiveXMax) {
            const zx = layout.xToPx(inp.effectiveReference);
            chartSvg.appendChild(el("line", {
                class: "zero-line", x1: zx, x2: zx,
                y1: layout.lanes[0]?.top ?? 0, y2: lastY
            }));
        }

        // bubbles — wrapped in a <g> so transform changes are isolated
        const hasHL = parsed.hasHighlights;
        for (const ln of layout.lanes) {
            for (const pb of ln.bubbles) {
                const c = this.createBubbleCircle(pb, hasHL, parsed.highlightedBubbleIds, mutedLegendGroups, selectedBubbleIds);
                chartSvg.appendChild(c);
                this.bubbleNodes.set(pb.bubble.bubbleId, c);
            }
        }

        this.renderYLabels(parsed, layout, panY);
        this.renderXAxis(parsed, layout, panX, inp.effectiveXMin, inp.effectiveXMax);

        this.lastStructuralHash = this.structuralHash(parsed, settings, layout, inp.effectiveXMin, inp.effectiveXMax, inp.effectiveReference);
    }

    /** TIER 2 — diff update (currently delegates to rebuild because beeswarm
     *  positions of all siblings depend on the full set). Future optimization:
     *  switch to quadtree layout, then implement true add/remove diff. */
    diffUpdate(inp: RenderInputs): void {
        this.rebuild(inp);
    }

    /** TIER 3 — in-place patch. Same bubbles, same positions; only colors / classes
     *  changed (selection, mute, legend color, opacity). Iterates the cached node
     *  map and mutates attributes. Returns false if DOM doesn't match expected
     *  (caller should fall back to rebuild). */
    patchSettings(inp: RenderInputs): boolean {
        const { parsed, selectedBubbleIds, mutedLegendGroups } = inp;
        const hasHL = parsed.hasHighlights;

        // Sanity: do all bubbles have a matching DOM node?
        for (const b of parsed.bubbles) {
            if (!this.bubbleNodes.has(b.bubbleId)) return false;   // signal rebuild required
        }

        for (const b of parsed.bubbles) {
            const c = this.bubbleNodes.get(b.bubbleId);
            if (!c) continue;
            const muted = (b.legend != null && mutedLegendGroups.has(b.legend))
                || (hasHL && !parsed.highlightedBubbleIds.has(b.bubbleId))
                || (selectedBubbleIds.size > 0 && !selectedBubbleIds.has(b.bubbleId));
            const isSelected = selectedBubbleIds.has(b.bubbleId);
            const cls = "bubble" + (muted ? " dim" : "") + (isSelected ? " sel" : "");
            const newColor = this.colorFor(b);
            if (c.getAttribute("class") !== cls) c.setAttribute("class", cls);
            if (c.getAttribute("fill") !== newColor) c.setAttribute("fill", newColor);
        }
        return true;
    }

    /** Apply pan transforms only — no DOM rebuild. Used by the pan/zoom fast path. */
    patchTransforms(panX: number, panY: number): void {
        this.refs.chartSvg.style.transform = `translate(${panX}px, ${panY}px)`;
        this.refs.yLabelsSvg.style.transform = `translateY(${panY}px)`;
        this.refs.xAxisSvg.style.transform = `translateX(${panX}px)`;
    }

    // ---------- helpers ----------
    private createBubbleCircle(
        pb: PositionedBubble,
        hasHL: boolean,
        highlightedIds: Set<string>,
        mutedGroups: Set<string>,
        selectedIds: Set<string>
    ): SVGCircleElement {
        const b = pb.bubble;
        const muted = (b.legend != null && mutedGroups.has(b.legend))
            || (hasHL && !highlightedIds.has(b.bubbleId))
            || (selectedIds.size > 0 && !selectedIds.has(b.bubbleId));
        const isSelected = selectedIds.has(b.bubbleId);
        const cls = "bubble" + (muted ? " dim" : "") + (isSelected ? " sel" : "");
        const color = this.colorFor(b);
        const c = el("circle", {
            class: cls, cx: pb.cx, cy: pb.cy, r: pb.r, fill: color
        }) as SVGCircleElement;
        (c as any).__bubble = b;
        c.addEventListener("click", (e) => this.cb.onBubbleClick(b, e as MouseEvent));
        c.addEventListener("contextmenu", (e) => { e.preventDefault(); this.cb.onBubbleContextMenu(b, e as MouseEvent); });
        c.addEventListener("mousemove", (e) => this.cb.onBubbleHover(b, e as MouseEvent));
        c.addEventListener("mouseleave", () => this.cb.onBubbleHoverEnd());
        return c;
    }

    private renderYLabels(parsed: ParsedData, layout: LayoutResult, panY: number): void {
        const yLabelsSvg = this.refs.yLabelsSvg;
        clearNode(yLabelsSvg);
        const yColW = this.refs.yLabelsHost.clientWidth;
        yLabelsSvg.setAttribute("width", String(yColW));
        yLabelsSvg.setAttribute("height", String(layout.contentHeight));
        yLabelsSvg.style.transform = `translateY(${panY}px)`;
        yLabelsSvg.style.transformOrigin = "0 0";
        for (const ln of layout.lanes) {
            const tx = el("text", {
                class: "lane-label",
                x: yColW - 12, y: ln.top + ln.height / 2 + 4
            }) as SVGTextElement;
            const count = parsed.laneBubbleIds.get(ln.yCategory)?.length ?? 0;
            tx.textContent = `${ln.yCategory} (${count})`;
            tx.addEventListener("click", (e) => this.cb.onLaneClick(ln.yCategory, e as MouseEvent));
            tx.addEventListener("contextmenu", (e) => { e.preventDefault(); this.cb.onLaneContextMenu(ln.yCategory, e as MouseEvent); });
            yLabelsSvg.appendChild(tx);
        }
    }

    private renderXAxis(parsed: ParsedData, layout: LayoutResult, panX: number, effMin: number, effMax: number): void {
        const xAxisSvg = this.refs.xAxisSvg;
        clearNode(xAxisSvg);
        const xH = this.refs.xAxisHost.clientHeight;
        xAxisSvg.setAttribute("width", String(layout.contentWidth));
        xAxisSvg.setAttribute("height", String(xH));
        xAxisSvg.style.transform = `translateX(${panX}px)`;
        xAxisSvg.style.transformOrigin = "0 0";
        xAxisSvg.appendChild(el("line", {
            class: "axis-line", x1: 0, x2: layout.contentWidth, y1: 1, y2: 1
        }));
        const tickStep = niceStep(effMax - effMin);
        const start = Math.ceil(effMin / tickStep) * tickStep;
        for (let v = start; v <= effMax + 0.001; v += tickStep) {
            const x = layout.xToPx(v);
            xAxisSvg.appendChild(el("line", { class: "tick-line", x1: x, x2: x, y1: 1, y2: 6 }));
            const t = el("text", { class: "tick-label", x, y: 18 }) as SVGTextElement;
            t.textContent = formatTick(v);
            xAxisSvg.appendChild(t);
        }
        const ax = el("text", {
            class: "axis-title", x: layout.contentWidth / 2, y: 32
        }) as SVGTextElement;
        ax.textContent = parsed.fieldDisplayNames.xValue;
        xAxisSvg.appendChild(ax);
    }

    private colorFor(b: BubblePoint): string {
        if (b.color) return b.color;
        if (b.legend != null) {
            const c = this.legendColorMap.get(b.legend);
            if (c) return c;
        }
        return "var(--bubble-default, #2563eb)";
    }
}

function niceStep(span: number): number {
    if (!isFinite(span) || span <= 0) return 1;
    const target = span / 8;
    const exp = Math.pow(10, Math.floor(Math.log10(target)));
    const m = target / exp;
    const step = m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10;
    return step * exp;
}

function formatTick(v: number): string {
    if (Math.abs(v) >= 1e6) return (v / 1e6).toFixed(1) + "M";
    if (Math.abs(v) >= 1e3) return (v / 1e3).toFixed(1) + "k";
    if (Number.isInteger(v)) return String(v);
    return v.toFixed(1);
}
