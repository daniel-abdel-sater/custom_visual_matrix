import powerbi from "powerbi-visuals-api";
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import ITooltipService = powerbi.extensibility.ITooltipService;
import { LayoutResult, PositionedBubble, Orientation } from "./LayoutManager";
import { BubblePoint, ParsedData } from "../dataParser";
import { VisualSettings } from "../formattingSettings";
import { fmtVal } from "../format";

const NS = "http://www.w3.org/2000/svg";

export interface RenderRefs {
    root: HTMLElement;
    yLabelsHost: HTMLElement;       // left gutter — category axis (rows) OR value axis (columns)
    yLabelsSvg: SVGSVGElement;
    innerPlot: HTMLElement;
    chartSvg: SVGSVGElement;
    xAxisHost: HTMLElement;         // bottom bar — value axis (rows) OR category axis (columns)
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
    effectiveReference: number;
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
 * Three-tier render pipeline (parent §10).
 *
 * The visual supports two orientations:
 *   - "rows":    categories as horizontal lanes (Y axis), values along X.
 *   - "columns": categories as vertical strips (X axis), values along Y.
 *
 * The DOM hosts (.y-labels left gutter, .x-axis-bar bottom bar) are
 * orientation-AGNOSTIC frozen frames. RenderManager picks which axis
 * (category vs value) goes into which host based on the orientation.
 */
export class RenderManager {
    private legendColorMap = new Map<string, string>();
    private bubbleNodes = new Map<string, SVGCircleElement>();
    private lastStructuralHash = "";
    private _measureCanvas: HTMLCanvasElement | null = null;

    constructor(
        private refs: RenderRefs,
        private host: IVisualHost,
        private tooltipService: ITooltipService,
        private cb: RenderCallbacks
    ) {}

    /** Canvas-based text width measurement (synchronous, no DOM mount). */
    private measureText(text: string, font: string): number {
        if (!this._measureCanvas) this._measureCanvas = document.createElement("canvas");
        const ctx = this._measureCanvas.getContext("2d");
        if (!ctx) return text.length * 7;   // fallback heuristic
        ctx.font = font;
        return ctx.measureText(text).width;
    }

    /**
     * Compute the gutter sizes needed to fit the actual rendered text at the user's
     * chosen font sizes, and write them as CSS variables (--y-gutter-w, --x-bar-h)
     * on the root. The .chart-frame grid-template tracks read these vars (with the
     * static-with-scale value as fallback) so the chrome dynamically grows to
     * prevent label clipping in both rows and columns orientation.
     *
     * Y-gutter = wider of: rows-mode lane labels, or columns-mode tick labels + rotated title
     * X-bar    = taller of: rows-mode tick labels + axis title, or columns-mode category labels
     */
    /**
     * Public entry point: measure required gutter sizes and write them as CSS
     * variables on the root element. Must be called BEFORE rebuild() so the
     * .chart-frame grid is sized correctly when innerPlot.clientWidth is read.
     */
    applyGutterVariables(
        parsed: ParsedData,
        s: VisualSettings,
        scale: number,
        orientation: Orientation,
        effMin: number,
        effMax: number
    ): void {
        const { yGutterW, xBarH } = this.computeGutterSizes(parsed, s, scale, orientation, effMin, effMax);
        this.refs.root.style.setProperty("--y-gutter-w", `${yGutterW}px`);
        this.refs.root.style.setProperty("--x-bar-h", `${xBarH}px`);
    }

    private computeGutterSizes(
        parsed: ParsedData,
        s: VisualSettings,
        scale: number,
        orientation: Orientation,
        effMin: number,
        effMax: number
    ): { yGutterW: number; xBarH: number } {
        const FAMILY = `"Segoe UI", -apple-system, system-ui, sans-serif`;
        const laneFs = Math.max(8, +s.yAxis.fontSize.value || 12) * scale;
        const tickFs = Math.max(6, +s.xAxis.tickFontSize.value || 10) * scale;
        const titleFs = Math.max(8, +s.xAxis.titleFontSize.value || 11) * scale;
        const laneWeight = s.yAxis.bold.value === true ? "700" : "500";
        const laneFont = `${laneWeight} ${laneFs}px ${FAMILY}`;
        const tickFont = `400 ${tickFs}px ${FAMILY}`;
        const titleFont = `600 ${titleFs}px ${FAMILY}`;

        const viewportW = this.refs.root.clientWidth || 800;
        const viewportH = this.refs.root.clientHeight || 600;
        const maxGutterW = Math.max(60, viewportW * 0.30);
        const maxBarH    = Math.max(28, viewportH * 0.25);
        const minGutterW = 60 * scale;
        const minBarH    = 28 * scale;

        // Build candidate strings — lane labels use the bound column's format string
        // so date / numeric Y-categories measure at their rendered width.
        const yCatFmt = parsed.formats?.yCategory || "";
        const laneStrings = (parsed.yCategories ?? []).map(yc => {
            const count = parsed.laneBubbleIds?.get(yc)?.length ?? 0;
            const rawY = parsed.yCategoryRawByKey?.get(yc) ?? yc;
            const labelText = fmtVal(rawY, yCatFmt) || yc;
            return `${labelText} (${count})`;
        });
        const tickStrings = sampleTickStrings(parsed, effMin, effMax);
        const titleText = (s.xAxis.titleText.value ?? "").trim() || (parsed.fieldDisplayNames?.xValue ?? "");

        let widestLane = 0;
        for (const str of laneStrings) widestLane = Math.max(widestLane, this.measureText(str, laneFont));
        let widestTick = 0;
        for (const str of tickStrings) widestTick = Math.max(widestTick, this.measureText(str, tickFont));

        let yGutterW: number;
        let xBarH: number;
        if (orientation === "rows") {
            // Y gutter holds lane labels (text-anchor: end at w-12 → need label width + 12 right pad + 12 left breathing)
            yGutterW = widestLane + (12 + 12) * scale;
            // X bar layout:
            //   y=0..1   axis line
            //   y=1..6   tick marker
            //   y=10..20 tick label glyph (baseline y=18)
            //   y=21..   title glyph (anchored to bar bottom via dominant-baseline: text-after-edge)
            // Reserve at least 20px for tick area, then titleFs * 1.4 + buffer for title, then bottom pad.
            const tickAreaH = Math.max(20, tickFs * 1.4);
            const titleAreaH = titleText.length > 0 ? (titleFs * 1.4 + 4 * scale) : 0;
            const bottomPad = 4 * scale;
            xBarH = tickAreaH + titleAreaH + bottomPad;
        } else {
            // Columns mode: Y gutter holds value-axis tick labels (text-anchor: end at w-10) + rotated title at x=14
            // Tick text reaches up to right edge minus 10. Title needs ~14px inset + titleFs height for the rotated band.
            const titleBandW = titleText.length > 0 ? (titleFs * 1.4 + 14 * scale) : 14 * scale;
            yGutterW = titleBandW + widestTick + 10 * scale;
            // X bar holds category labels (lane-label font, possibly bold) — generous vertical padding
            // so labels have breathing room top + bottom (font height × 1.4 + 16px·scale total padding)
            xBarH = laneFs * 1.4 + 16 * scale;
        }

        yGutterW = Math.max(minGutterW, Math.min(maxGutterW, Math.ceil(yGutterW)));
        xBarH    = Math.max(minBarH,    Math.min(maxBarH,    Math.ceil(xBarH)));
        return { yGutterW, xBarH };
    }

    setLegendColorMap(map: Map<string, string>): void {
        this.legendColorMap = new Map(map);
    }

    getLegendColor(group: string | null): string | null {
        if (group == null) return null;
        return this.legendColorMap.get(group) ?? null;
    }

    applyCssVariables(s: VisualSettings, isDark: boolean, scale = 1, isHighContrast = false, isTransparent = false): void {
        const r = this.refs.root;
        r.style.setProperty("--s", String(scale));
        r.style.setProperty("--bubble-opacity", String(s.bubbles.opacity.value));
        r.style.setProperty("--bubble-default", s.bubbles.defaultColor.value.value);

        // Dark-mode auto-flip: when the user hasn't customized a color
        // (still equals the light-mode default from formattingSettings.ts),
        // swap to a dark-friendly value so text + axis chrome stay readable.
        // If the user picked a custom color, respect it in both modes.
        const flip = (current: string, lightDefault: string, darkValue: string): string =>
            isDark && current === lightDefault ? darkValue : current;

        r.style.setProperty("--axis-color",
            flip(s.xAxis.axisColor.value.value, "#cfd4dc", "#3a455a"));
        r.style.setProperty("--axis-title-color",
            flip(s.xAxis.titleColor.value.value, "#6b7280", "#cbd5e1"));
        r.style.setProperty("--lane-label-color",
            flip(s.yAxis.color.value.value, "#1f2937", "#e5e7eb"));
        r.style.setProperty("--ref-color",
            flip(s.xAxis.referenceColor.value.value, "#94a3b8", "#64748b"));

        r.style.setProperty("--tick-fs", `${(+s.xAxis.tickFontSize.value || 10) * scale}px`);
        r.style.setProperty("--axis-title-fs", `${Math.max(8, +s.xAxis.titleFontSize.value || 11) * scale}px`);
        r.style.setProperty("--lane-label-fs", `${Math.max(8, +s.yAxis.fontSize.value || 12) * scale}px`);
        r.classList.toggle("y-bold", s.yAxis.bold.value === true);
        r.style.setProperty("--legend-fs", `${(+s.legendCard.fontSize.value || 12) * scale}px`);
        r.style.setProperty("--legend-count-fs", `${Math.max(8, +s.legendCard.countFontSize.value || 11) * scale}px`);
        r.style.setProperty("--legend-swatch", `${Math.max(2, +s.legendCard.swatchSize.value || 10) * scale}px`);
        r.style.setProperty("--ref-thickness", `${Math.max(0.5, +s.xAxis.referenceThickness.value || 1.5) * scale}`);
        r.style.setProperty("--ref-dasharray", s.xAxis.referenceDashed.value === true ? "4 3" : "0");
        r.classList.toggle("dark", isDark);
        r.classList.toggle("transparent", isTransparent);
        r.classList.toggle("high-contrast", isHighContrast);
        r.classList.toggle("legend-bold", s.legendCard.bold.value === true);
    }

    structuralHash(parsed: ParsedData, settings: VisualSettings, layout: LayoutResult, effXMin: number, effXMax: number, effReference: number): string {
        return [
            layout.orientation,
            parsed.bubbles.length,
            parsed.yCategories.length,
            parsed.bubbles.map(b => b.bubbleId).join(","),
            settings.bubbles.minRadius.value, settings.bubbles.maxRadius.value,
            settings.layout.rowHeightAuto.value, settings.layout.rowHeight.value,
            settings.layout.repulsion.value, settings.layout.xAnchor.value,
            settings.xAxis.showZero.value,
            settings.xAxis.titleText.value,
            // Font sizes affect gutter widths → layout viewport → content size, so include them.
            settings.xAxis.tickFontSize.value, settings.xAxis.titleFontSize.value,
            settings.yAxis.fontSize.value, settings.yAxis.bold.value,
            // Format strings change tick label widths → gutter width → layout viewport.
            parsed.formats?.xValue ?? "",
            // X axis type + category cardinality drive tick generation strategy.
            parsed.xType,
            parsed.xCategoryOrder.length,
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
        const orient = layout.orientation;
        this.bubbleNodes.clear();
        this.lastParsedFormats = parsed.formats ?? null;

        const chartSvg = this.refs.chartSvg;
        clearNode(chartSvg);
        chartSvg.setAttribute("width", String(layout.contentWidth));
        chartSvg.setAttribute("height", String(layout.contentHeight));
        chartSvg.style.transform = `translate(${panX}px, ${panY}px)`;
        chartSvg.style.transformOrigin = "0 0";

        // ----- Lane backgrounds + separator lines -----
        for (let i = 0; i < layout.lanes.length; i++) {
            const ln = layout.lanes[i];
            if (orient === "rows") {
                if (i % 2 === 0) {
                    chartSvg.appendChild(el("rect", {
                        class: "lane-bg", x: 0, y: ln.crossStart,
                        width: layout.contentWidth, height: ln.crossSize
                    }));
                }
                chartSvg.appendChild(el("line", {
                    class: "lane-line", x1: 0, x2: layout.contentWidth,
                    y1: ln.crossStart, y2: ln.crossStart
                }));
            } else {
                if (i % 2 === 0) {
                    chartSvg.appendChild(el("rect", {
                        class: "lane-bg", x: ln.crossStart, y: 0,
                        width: ln.crossSize, height: layout.contentHeight
                    }));
                }
                chartSvg.appendChild(el("line", {
                    class: "lane-line", x1: ln.crossStart, x2: ln.crossStart,
                    y1: 0, y2: layout.contentHeight
                }));
            }
        }
        const last = layout.lanes[layout.lanes.length - 1];
        const lastEnd = last ? last.crossStart + last.crossSize : 0;
        if (orient === "rows") {
            chartSvg.appendChild(el("line", {
                class: "lane-line", x1: 0, x2: layout.contentWidth, y1: lastEnd, y2: lastEnd
            }));
        } else {
            chartSvg.appendChild(el("line", {
                class: "lane-line", x1: lastEnd, x2: lastEnd, y1: 0, y2: layout.contentHeight
            }));
        }

        // ----- Reference line (perpendicular to the value axis) -----
        // Hidden when X axis is text — a fixed reference position has no
        // meaningful interpretation against ordinal categories.
        if (parsed.xType !== "string"
            && settings.xAxis.showZero.value
            && inp.effectiveReference >= inp.effectiveXMin
            && inp.effectiveReference <= inp.effectiveXMax) {
            const px = layout.valueToPx(inp.effectiveReference);
            const firstLane = layout.lanes[0];
            const start = firstLane?.crossStart ?? 0;
            if (orient === "rows") {
                chartSvg.appendChild(el("line", {
                    class: "zero-line", x1: px, x2: px, y1: start, y2: lastEnd
                }));
            } else {
                chartSvg.appendChild(el("line", {
                    class: "zero-line", x1: start, x2: lastEnd, y1: px, y2: px
                }));
            }
        }

        // ----- Bubbles -----
        const hasHL = parsed.hasHighlights;
        for (const ln of layout.lanes) {
            for (const pb of ln.bubbles) {
                const c = this.createBubbleCircle(pb, hasHL, parsed.highlightedBubbleIds, mutedLegendGroups, selectedBubbleIds);
                chartSvg.appendChild(c);
                this.bubbleNodes.set(pb.bubble.bubbleId, c);
            }
        }

        // ----- Axes (orientation-aware) -----
        if (orient === "rows") {
            // Y-host (left) renders category labels; X-host (bottom) renders numeric value axis.
            this.renderCategoryAxisVertical(parsed, layout, panY);
            this.renderValueAxisHorizontal(parsed, layout, panX, inp.effectiveXMin, inp.effectiveXMax, settings.xAxis.titleText.value);
        } else {
            // Y-host (left) renders numeric value axis; X-host (bottom) renders category labels.
            this.renderValueAxisVertical(parsed, layout, panY, inp.effectiveXMin, inp.effectiveXMax, settings.xAxis.titleText.value);
            this.renderCategoryAxisHorizontal(parsed, layout, panX);
        }

        this.lastStructuralHash = this.structuralHash(parsed, settings, layout, inp.effectiveXMin, inp.effectiveXMax, inp.effectiveReference);
    }

    diffUpdate(inp: RenderInputs): void { this.rebuild(inp); }

    /** TIER 3 — in-place patch (colors / classes only). */
    patchSettings(inp: RenderInputs): boolean {
        const { parsed, selectedBubbleIds, mutedLegendGroups } = inp;
        const hasHL = parsed.hasHighlights;
        for (const b of parsed.bubbles) if (!this.bubbleNodes.has(b.bubbleId)) return false;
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
            class: cls, cx: pb.cx, cy: pb.cy, r: pb.r, fill: color,
            // Accessibility — every bubble is keyboard-focusable, screen-reader-labelled,
            // and Enter/Space activates the same code path as click (parent §13).
            tabindex: 0,
            role: "button",
            "aria-label": this.bubbleAriaLabel(b),
            focusable: "true"
        }) as SVGCircleElement;
        (c as any).__bubble = b;
        c.addEventListener("click", (e) => this.cb.onBubbleClick(b, e as MouseEvent));
        c.addEventListener("contextmenu", (e) => { e.preventDefault(); this.cb.onBubbleContextMenu(b, e as MouseEvent); });
        c.addEventListener("mousemove", (e) => this.cb.onBubbleHover(b, e as MouseEvent));
        c.addEventListener("mouseleave", () => this.cb.onBubbleHoverEnd());
        c.addEventListener("keydown", (e: KeyboardEvent) => {
            if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                this.cb.onBubbleClick(b, e as unknown as MouseEvent);
            }
        });
        // Show tooltip on focus (mirrors hover for keyboard users) and hide on blur.
        c.addEventListener("focus", (e) => this.cb.onBubbleHover(b, e as unknown as MouseEvent));
        c.addEventListener("blur", () => this.cb.onBubbleHoverEnd());
        return c;
    }

    /** Build a screen-reader label that summarizes the bubble's identity + values.
     *  Every field is formatted via fmtVal with its bound column's format string
     *  (currency / percent / date / decimal precision flow through). */
    private bubbleAriaLabel(b: BubblePoint): string {
        const fmts = (this.lastParsedFormats || {}) as Record<string, string>;
        const yStr = fmtVal(b.yCategoryRaw,    fmts.yCategory);
        const pStr = fmtVal(b.plottedValueRaw, fmts.plottedValue);
        const xStr = fmtVal(b.xRaw,            fmts.xValue);
        const sStr = fmtVal(b.size,            fmts.size);
        const parts = [yStr, pStr, `value ${xStr}`, `size ${sStr}`];
        if (b.legendRaw != null) parts.push(`legend ${fmtVal(b.legendRaw, fmts.legend)}`);
        return parts.join(", ");
    }
    private lastParsedFormats: ParsedData["formats"] | null = null;

    /** Rows mode — category labels stacked in left gutter.
     *  Labels wider than the available gutter are truncated with "…" so they stay
     *  right-anchored at x = w-12 and never overflow leftward when the container shrinks. */
    private renderCategoryAxisVertical(parsed: ParsedData, layout: LayoutResult, panY: number): void {
        const svg = this.refs.yLabelsSvg;
        clearNode(svg);
        const w = this.refs.yLabelsHost.clientWidth;
        svg.setAttribute("width", String(w));
        svg.setAttribute("height", String(layout.contentHeight));
        svg.style.transform = `translateY(${panY}px)`;
        svg.style.transformOrigin = "0 0";
        const laneFs = this.readLaneLabelFs();
        const isBold = this.refs.root.classList.contains("y-bold");
        const font = `${isBold ? "700" : "500"} ${laneFs}px "Segoe UI", -apple-system, system-ui, sans-serif`;
        // Available text width = gutter width minus right padding (12) minus small left buffer (4)
        const maxW = Math.max(20, w - 16);
        const yCatFmt = parsed.formats?.yCategory || "";
        for (const ln of layout.lanes) {
            const count = parsed.laneBubbleIds.get(ln.yCategory)?.length ?? 0;
            const rawY = parsed.yCategoryRawByKey.get(ln.yCategory) ?? ln.yCategory;
            const labelText = fmtVal(rawY, yCatFmt) || ln.yCategory;
            const fullText = `${labelText} (${count})`;
            const display = this.fitTextWithEllipsis(fullText, font, maxW);
            const tx = el("text", {
                class: "lane-label",
                x: w - 12, y: ln.crossStart + ln.crossSize / 2 + 4,
                tabindex: 0,
                role: "button",
                "aria-label": `Category ${labelText}, ${count} bubbles`,
                focusable: "true"
            }) as SVGTextElement;
            tx.textContent = display;
            if (display !== fullText) {
                const titleEl = document.createElementNS(NS, "title") as SVGElement;
                titleEl.textContent = fullText;
                tx.appendChild(titleEl);
            }
            tx.addEventListener("click", (e) => this.cb.onLaneClick(ln.yCategory, e as MouseEvent));
            tx.addEventListener("contextmenu", (e) => { e.preventDefault(); this.cb.onLaneContextMenu(ln.yCategory, e as MouseEvent); });
            tx.addEventListener("keydown", (e: KeyboardEvent) => {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    this.cb.onLaneClick(ln.yCategory, e as unknown as MouseEvent);
                }
            });
            svg.appendChild(tx);
        }
    }

    /** Columns mode — category labels arrayed in bottom bar, vertically centered.
     *  Labels longer than column width are truncated with ellipsis to prevent overlap. */
    private renderCategoryAxisHorizontal(parsed: ParsedData, layout: LayoutResult, panX: number): void {
        const svg = this.refs.xAxisSvg;
        clearNode(svg);
        const h = this.refs.xAxisHost.clientHeight;
        svg.setAttribute("width", String(layout.contentWidth));
        svg.setAttribute("height", String(h));
        svg.style.transform = `translateX(${panX}px)`;
        svg.style.transformOrigin = "0 0";
        const cy = h / 2;
        const laneFs = this.readLaneLabelFs();
        const isBold = this.refs.root.classList.contains("y-bold");
        const font = `${isBold ? "700" : "500"} ${laneFs}px "Segoe UI", -apple-system, system-ui, sans-serif`;
        const yCatFmt = parsed.formats?.yCategory || "";
        for (const ln of layout.lanes) {
            const cx = ln.crossStart + ln.crossSize / 2;
            const count = parsed.laneBubbleIds.get(ln.yCategory)?.length ?? 0;
            const rawY = parsed.yCategoryRawByKey.get(ln.yCategory) ?? ln.yCategory;
            const labelText = fmtVal(rawY, yCatFmt) || ln.yCategory;
            const fullText = `${labelText} (${count})`;
            // Truncate with ellipsis if wider than column - 8px buffer
            const maxW = Math.max(20, ln.crossSize - 8);
            const display = this.fitTextWithEllipsis(fullText, font, maxW);
            const tx = el("text", {
                class: "lane-label cat-h",
                x: cx, y: cy,
                tabindex: 0,
                role: "button",
                "aria-label": `Category ${labelText}, ${count} bubbles`,
                focusable: "true"
            }) as SVGTextElement;
            tx.textContent = display;
            if (display !== fullText) {
                const titleEl = document.createElementNS(NS, "title") as SVGElement;
                titleEl.textContent = fullText;
                tx.appendChild(titleEl);   // hover tooltip shows full text
            }
            tx.addEventListener("click", (e) => this.cb.onLaneClick(ln.yCategory, e as MouseEvent));
            tx.addEventListener("contextmenu", (e) => { e.preventDefault(); this.cb.onLaneContextMenu(ln.yCategory, e as MouseEvent); });
            tx.addEventListener("keydown", (e: KeyboardEvent) => {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    this.cb.onLaneClick(ln.yCategory, e as unknown as MouseEvent);
                }
            });
            svg.appendChild(tx);
        }
    }

    private readLaneLabelFs(): number {
        const v = getComputedStyle(this.refs.root).getPropertyValue("--lane-label-fs").trim();
        const n = parseFloat(v);
        return isFinite(n) && n > 0 ? n : 12;
    }

    /** Truncate `text` with "…" so its rendered width fits within `maxWidth` at `font`. */
    private fitTextWithEllipsis(text: string, font: string, maxWidth: number): string {
        if (this.measureText(text, font) <= maxWidth) return text;
        if (maxWidth < 12) return "…";
        const ELL = "…";
        let lo = 1, hi = text.length;
        // binary-search the longest prefix that fits with "…" appended
        while (lo < hi) {
            const mid = Math.ceil((lo + hi) / 2);
            const candidate = text.slice(0, mid) + ELL;
            if (this.measureText(candidate, font) <= maxWidth) lo = mid;
            else hi = mid - 1;
        }
        return text.slice(0, lo) + ELL;
    }

    /** Rows mode — value-axis ticks (numeric / date / categorical) + title in bottom bar. */
    private renderValueAxisHorizontal(
        parsed: ParsedData, layout: LayoutResult, panX: number,
        effMin: number, effMax: number, titleOverride?: string
    ): void {
        const svg = this.refs.xAxisSvg;
        clearNode(svg);
        const h = this.refs.xAxisHost.clientHeight;
        svg.setAttribute("width", String(layout.contentWidth));
        svg.setAttribute("height", String(h));
        svg.style.transform = `translateX(${panX}px)`;
        svg.style.transformOrigin = "0 0";
        svg.appendChild(el("line", {
            class: "axis-line", x1: 0, x2: layout.contentWidth, y1: 1, y2: 1
        }));
        const tickFs = this.readTickFs();
        const xFmt = parsed.formats?.xValue || "";
        const widestLabel = this.maxTickLabelWidth(parsed, effMin, effMax, tickFs);
        // Tick pitch >= widest label + a 2em gap. Measured over the plotted span
        // (grows with zoom), so zooming in adds ticks instead of crowding them.
        const plotW = Math.abs(layout.valueToPx(effMax) - layout.valueToPx(effMin));
        const targetCount = Math.max(2, Math.floor(plotW / (widestLabel + tickFs * 2)));
        const ticks = generateTicks(parsed, effMin, effMax, targetCount, xFmt);
        for (const tk of ticks) {
            const x = layout.valueToPx(tk.pos);
            svg.appendChild(el("line", { class: "tick-line", x1: x, x2: x, y1: 1, y2: 6 }));
            const t = el("text", { class: "tick-label", x, y: 18 }) as SVGTextElement;
            t.textContent = tk.label;
            svg.appendChild(t);
        }
        this.maybeAppendTitleHorizontal(svg, layout, parsed, titleOverride);
    }

    /** Columns mode — value-axis ticks (numeric / date / categorical) + (rotated) title in left gutter. */
    private renderValueAxisVertical(
        parsed: ParsedData, layout: LayoutResult, panY: number,
        effMin: number, effMax: number, titleOverride?: string
    ): void {
        const svg = this.refs.yLabelsSvg;
        clearNode(svg);
        const w = this.refs.yLabelsHost.clientWidth;
        svg.setAttribute("width", String(w));
        svg.setAttribute("height", String(layout.contentHeight));
        svg.style.transform = `translateY(${panY}px)`;
        svg.style.transformOrigin = "0 0";
        svg.appendChild(el("line", {
            class: "axis-line", x1: w - 1, x2: w - 1, y1: 0, y2: layout.contentHeight
        }));
        const tickFs = this.readTickFs();
        const xFmt = parsed.formats?.xValue || "";
        const minSpacing = tickFs * 1.6 + 4;
        const plotH = Math.abs(layout.valueToPx(effMax) - layout.valueToPx(effMin));
        const targetCount = Math.max(2, Math.floor(plotH / Math.max(20, minSpacing)));
        const ticks = generateTicks(parsed, effMin, effMax, targetCount, xFmt);
        for (const tk of ticks) {
            const y = layout.valueToPx(tk.pos);
            svg.appendChild(el("line", { class: "tick-line", x1: w - 6, x2: w - 1, y1: y, y2: y }));
            const t = el("text", { class: "tick-label tick-vert", x: w - 10, y: y + 3 }) as SVGTextElement;
            t.textContent = tk.label;
            svg.appendChild(t);
        }
        this.maybeAppendTitleVertical(svg, w, layout.contentHeight, parsed, titleOverride);
    }

    /** Read the resolved tick font-size from CSS variable on root (already includes scale). */
    private readTickFs(): number {
        const v = getComputedStyle(this.refs.root).getPropertyValue("--tick-fs").trim();
        const n = parseFloat(v);
        return isFinite(n) && n > 0 ? n : 10;
    }
    /** Estimate the widest tick label string at the given font size, honoring the
     *  X-value column's format string when present. Type-aware:
     *   - "string" type: widest entry from xCategoryOrder
     *   - "date" / "number": format min, mid, max via fmtVal
     */
    private maxTickLabelWidth(parsed: ParsedData, min: number, max: number, fs: number): number {
        const font = `400 ${fs}px "Segoe UI", -apple-system, system-ui, sans-serif`;
        // Text X: every category can become a tick, so measure them all.
        const samples = parsed.xType === "string" ? parsed.xCategoryOrder : sampleTickStrings(parsed, min, max);
        let w = 0;
        for (const s of samples) w = Math.max(w, this.measureText(s, font));
        return w;
    }

    private maybeAppendTitleHorizontal(svg: SVGSVGElement, layout: LayoutResult, parsed: ParsedData, titleOverride?: string): void {
        const raw = titleOverride ?? "";
        const isExplicitlyBlank = raw.length > 0 && raw.trim().length === 0;
        const trimmed = raw.trim();
        if (isExplicitlyBlank) return;
        // Anchor the title to the BOTTOM of the bar dynamically — so it stays visible
        // whether the bar is 28px (small title font) or 56px (large title font).
        // dominant-baseline: text-after-edge → glyph bottom aligns with y position.
        const barH = this.refs.xAxisHost.clientHeight;
        const ax = el("text", {
            class: "axis-title",
            x: layout.contentWidth / 2,
            y: Math.max(16, barH - 4)
        }) as SVGTextElement;
        ax.setAttribute("dominant-baseline", "text-after-edge");
        ax.textContent = trimmed.length > 0 ? trimmed : parsed.fieldDisplayNames.xValue;
        svg.appendChild(ax);
    }

    private maybeAppendTitleVertical(svg: SVGSVGElement, hostW: number, contentH: number, parsed: ParsedData, titleOverride?: string): void {
        const raw = titleOverride ?? "";
        const isExplicitlyBlank = raw.length > 0 && raw.trim().length === 0;
        const trimmed = raw.trim();
        if (isExplicitlyBlank) return;
        const cy = contentH / 2;
        const cx = 14;   // small inset from left edge
        const ax = el("text", {
            class: "axis-title axis-title-vert",
            x: cx, y: cy,
            transform: `rotate(-90 ${cx} ${cy})`
        }) as SVGTextElement;
        ax.textContent = trimmed.length > 0 ? trimmed : parsed.fieldDisplayNames.xValue;
        svg.appendChild(ax);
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

/** Smallest 1/2/5×10ⁿ step >= span / targetCount — never rounds down, so the
 *  tick count can't exceed targetCount (rounding down is what made labels overlap). */
function niceStep(span: number, targetCount: number = 8): number {
    if (!isFinite(span) || span <= 0) return 1;
    const target = span / Math.max(2, targetCount);
    const exp = Math.pow(10, Math.floor(Math.log10(target)));
    const m = target / exp;
    const step = m <= 1 + 1e-9 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10;
    return step * exp;
}

/** One unit of time in milliseconds — table for niceDateStep. */
const MS = {
    second: 1000,
    minute: 60 * 1000,
    hour:   60 * 60 * 1000,
    day:    24 * 60 * 60 * 1000,
    week:   7  * 24 * 60 * 60 * 1000,
    month:  30 * 24 * 60 * 60 * 1000,    // approximate; actual months handled below
    year:   365 * 24 * 60 * 60 * 1000
};

/** Pick a "nice" date step (in ms) targeting roughly `targetCount` ticks across `spanMs`. */
function niceDateStep(spanMs: number, targetCount: number): number {
    if (!isFinite(spanMs) || spanMs <= 0) return MS.day;
    const target = spanMs / Math.max(2, targetCount);
    const candidates = [
        MS.second, 5 * MS.second, 15 * MS.second, 30 * MS.second,
        MS.minute, 5 * MS.minute, 15 * MS.minute, 30 * MS.minute,
        MS.hour,   3 * MS.hour,   6 * MS.hour,   12 * MS.hour,
        MS.day,    2 * MS.day,    7 * MS.day,
        MS.month,  3 * MS.month,  6 * MS.month,
        MS.year,   2 * MS.year,   5 * MS.year,  10 * MS.year
    ];
    for (const c of candidates) if (c >= target) return c;
    return candidates[candidates.length - 1];
}

/**
 * Generate `{ pos, label }` ticks for the value axis, branched on parsed.xType.
 * Used by both renderers + sampleTickStrings (gutter sizing).
 */
function generateTicks(
    parsed: ParsedData,
    effMin: number,
    effMax: number,
    targetCount: number,
    format?: string
): { pos: number; label: string }[] {
    const out: { pos: number; label: string }[] = [];
    const fmt = format || parsed.formats?.xValue || "";

    if (parsed.xType === "string") {
        // One tick per category in display order. If there are too many to fit,
        // thin them out evenly.
        const order = parsed.xCategoryOrder;
        const n = order.length;
        if (n === 0) return out;
        const step = Math.max(1, Math.ceil(n / Math.max(1, targetCount)));
        for (let i = 0; i < n; i += step) {
            out.push({ pos: i, label: order[i] });
        }
        // Always include the last category if it wasn't sampled
        if ((n - 1) % step !== 0) out.push({ pos: n - 1, label: order[n - 1] });
        return out;
    }

    if (parsed.xType === "date") {
        const span = effMax - effMin;
        const step = niceDateStep(span, targetCount);
        const start = Math.ceil(effMin / step) * step;
        for (let v = start; v <= effMax + 1; v += step) {
            // fmtVal needs a Date when the format string is a date pattern;
            // it accepts a number in some flows but Date is safer.
            out.push({ pos: v, label: renderDateTick(v, fmt) });
        }
        return out;
    }

    // numeric
    const span = effMax - effMin;
    const step = niceStep(span, targetCount);
    let start = Math.ceil(effMin / step) * step;
    // The 5% range padding can reach below 0; don't label negative space
    // unless the data itself goes negative.
    if (start < 0 && parsed.bubbles.every(b => !(b.x < 0))) start = 0;
    for (let v = start; v <= effMax + 0.001; v += step) {
        out.push({ pos: v, label: renderNumberTick(v, fmt) });
    }
    return out;
}

/** Generate the same tick strings the value-axis renderer will emit, for label-width measurement. */
function sampleTickStrings(parsed: ParsedData, effMin: number, effMax: number): string[] {
    // Use a representative target count (8) — the actual renderer may pick a
    // different one but the widest label rarely changes much across counts.
    const ticks = generateTicks(parsed, effMin, effMax, 8);
    if (ticks.length > 0) return ticks.map(t => t.label);
    // Fallbacks to ensure non-empty result
    if (parsed.xType === "string") return parsed.xCategoryOrder.length > 0 ? [parsed.xCategoryOrder[0]] : [""];
    return [renderNumberTick(effMin, parsed.formats?.xValue), renderNumberTick(effMax, parsed.formats?.xValue)];
}

/** Compact numeric fallback used when the column has no format string bound. */
function formatTick(v: number): string {
    if (Math.abs(v) >= 1e6) return (v / 1e6).toFixed(1) + "M";
    if (Math.abs(v) >= 1e3) return (v / 1e3).toFixed(1) + "k";
    if (Number.isInteger(v)) return String(v);
    return v.toFixed(1);
}

/** Numeric tick label — honors format string or falls back to compact k/M. */
function renderNumberTick(v: number, format?: string): string {
    if (format && format.length > 0) return fmtVal(v, format);
    return formatTick(v);
}

/** Date tick label — wraps timestamp in a Date for fmtVal. Falls back to ISO date. */
function renderDateTick(timestampMs: number, format?: string): string {
    const d = new Date(timestampMs);
    if (format && format.length > 0) return fmtVal(d, format);
    return d.toISOString().slice(0, 10);
}
