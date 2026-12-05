"use strict";
import "core-js/stable";
import "./../style/visual.less";

import powerbi from "powerbi-visuals-api";
import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import ISelectionManager = powerbi.extensibility.ISelectionManager;
import ISelectionId = powerbi.visuals.ISelectionId;
import ITooltipService = powerbi.extensibility.ITooltipService;
import DataView = powerbi.DataView;
import VisualUpdateType = powerbi.VisualUpdateType;
import VisualObjectInstance = powerbi.VisualObjectInstance;

import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";
import { VisualSettings, THEME_ITEMS, ThemeMode } from "./formattingSettings";
import { fmtVal } from "./format";
import {
    verifyLicenseOffline,
    FREE_TIER_Y_CATEGORIES,
    FREE_TIER_PLOTTED_VALUES,
    FREE_TIER_LEGEND_VALUES
} from "./license";
import { parseDataView, resolveXRange, ParsedData, BubblePoint } from "./dataParser";
import { LayoutManager, Orientation } from "./managers/LayoutManager";
import { PanZoomManager } from "./managers/PanZoomManager";
import { RenderManager, RenderRefs } from "./managers/RenderManager";
import { LegendManager } from "./managers/LegendManager";
import { LegendColorsManager } from "./managers/LegendColorsManager";

const NS = "http://www.w3.org/2000/svg";
const PAD = { top: 12, right: 24, bottom: 8, left: 12 };

/** Saved themeMode wins; reports saved before 1.3 only have the darkMode bool
 *  (false = light). Read from metadata so a theme wildcard can't break it (§3.9). */
function resolveThemeMode(dv: DataView | undefined): ThemeMode {
    const g = (dv?.metadata?.objects as any)?.general;
    const saved = g?.themeMode;
    if (THEME_ITEMS.some(i => i.value === saved)) return saved;
    return g?.darkMode === false ? "light" : "dark";
}

/**
 * Beeswarm Chart brand-icon SVG markup, embedded as a string so it can be
 * cloned into the install-walkthrough scene 3 result tile via DOMParser
 * (PBI sandbox forbids innerHTML and external image refs). Mirrors
 * assets/icon.svg one-to-one.
 */
const BEESWARM_BRAND_ICON_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="none">' +
    '<rect width="20" height="20" rx="3" fill="#ffffff"/>' +
    '<line x1="2" y1="6"  x2="18" y2="6"  stroke="#e3e6eb" stroke-width="0.6"/>' +
    '<line x1="2" y1="11" x2="18" y2="11" stroke="#e3e6eb" stroke-width="0.6"/>' +
    '<line x1="10" y1="3" x2="10" y2="17" stroke="#94a3b8" stroke-width="0.6" stroke-dasharray="1,1"/>' +
    '<circle cx="6"  cy="4"  r="1.4" fill="#2563eb" fill-opacity="0.85"/>' +
    '<circle cx="13" cy="4"  r="2.2" fill="#10b981" fill-opacity="0.85"/>' +
    '<circle cx="4"  cy="9"  r="1"   fill="#f59e0b" fill-opacity="0.85"/>' +
    '<circle cx="9"  cy="9"  r="1.8" fill="#2563eb" fill-opacity="0.85"/>' +
    '<circle cx="15" cy="9"  r="1.4" fill="#ef4444" fill-opacity="0.85"/>' +
    '<circle cx="5"  cy="14" r="1.6" fill="#10b981" fill-opacity="0.85"/>' +
    '<circle cx="11" cy="14" r="2.6" fill="#2563eb" fill-opacity="0.85"/>' +
    '<circle cx="16" cy="14" r="1"   fill="#f59e0b" fill-opacity="0.85"/>' +
    '</svg>';

export class Visual implements IVisual {
    private host: IVisualHost;
    private root: HTMLElement;
    private selectionManager: ISelectionManager;
    private tooltipService: ITooltipService;
    private formattingService: FormattingSettingsService;

    private settings: VisualSettings = new VisualSettings();
    private parsed: ParsedData;
    private hasData = false;

    // managers
    private renderManager!: RenderManager;
    private legendManager!: LegendManager;
    private legendColorsManager = new LegendColorsManager();
    private panZoomManager!: PanZoomManager;

    // dom refs
    private chartFrame!: HTMLElement;
    private yLabelsHost!: HTMLElement;
    private yLabelsSvg!: SVGSVGElement;
    private innerPlot!: HTMLElement;
    private chartSvg!: SVGSVGElement;
    private xAxisHost!: HTMLElement;
    private xAxisSvg!: SVGSVGElement;
    private legendPanel!: HTMLElement;
    private landingPage!: HTMLElement;
    private brandMark!: HTMLElement;

    // state
    private selectedBubbleIds = new Set<string>();
    private mutedLegendGroups = new Set<string>();
    private lastDataHash = "";
    private themeMode: ThemeMode = "dark";
    private lastEffectiveXMin = 0;
    private lastEffectiveXMax = 0;
    private heartbeatTimer: number | null = null;
    private legendColorByValue = new Map<string, string>();
    private resizeObserver: ResizeObserver | null = null;
    private lastEffectiveReference = 0;
    private containerEl!: HTMLElement;
    private currentScale = 1;
    private lastViewport = { width: 0, height: 0 };
    private _walkTimer = 0;     // freemium install-walkthrough cycle timer

    constructor(options?: VisualConstructorOptions) {
        if (!options) throw new Error("VisualConstructorOptions missing");
        this.host = options.host;
        this.selectionManager = this.host.createSelectionManager();
        this.tooltipService = this.host.tooltipService;
        this.formattingService = new FormattingSettingsService();

        this.root = document.createElement("div");
        this.root.className = "bubble-axis-visual";
        options.element.appendChild(this.root);

        this.buildLayout();

        // Cross-filter callback (external selection from other visuals)
        this.selectionManager.registerOnSelectCallback((ids: ISelectionId[]) => {
            // Sync selectedBubbleIds from external selection
            if (!ids || ids.length === 0) {
                if (this.selectedBubbleIds.size > 0) { this.selectedBubbleIds.clear(); this.render(); }
                return;
            }
            const newSel = new Set<string>();
            if (this.parsed) {
                for (const b of this.parsed.bubbles) {
                    for (const sid of ids) {
                        if ((b.selectionId as any).equals?.(sid)) { newSel.add(b.bubbleId); break; }
                    }
                }
            }
            this.selectedBubbleIds = newSel;
            this.render();
        });

        // ResizeObserver — PBI fires update() on resize but transient size flips
        // (e.g., grid-template change due to legend position swap) don't always trigger it.
        // Re-render whenever the inner plot's box changes.
        if (typeof ResizeObserver !== "undefined") {
            this.resizeObserver = new ResizeObserver(() => {
                if (this.hasData) this.render();
            });
            this.resizeObserver.observe(this.innerPlot);
        }

        // Drillthrough return / lost-DOM heartbeat (parent §6.5).
        // When DOM is gone we MUST force the rebuild tier — patch path would no-op since
        // the cached node references all point to removed elements.
        this.heartbeatTimer = window.setInterval(() => {
            if (!this.hasData || !this.parsed?.bubbles?.length) return;
            if (!document.contains(this.chartFrame)) this.render(true /* forceRebuild */);
        }, 500);
    }

    public destroy(): void {
        if (this.heartbeatTimer != null) { clearInterval(this.heartbeatTimer); this.heartbeatTimer = null; }
        if (this._walkTimer) { clearTimeout(this._walkTimer); this._walkTimer = 0; }
        this.resizeObserver?.disconnect();
        this.panZoomManager?.destroy();
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        const legendBound = this.parsed?.mappedFields?.legend === true;

        // Bubbles card: hide FX color picker when legend is bound (color is owned by legend)
        (this.settings.bubbles as any).slices = [
            this.settings.bubbles.minRadius,
            this.settings.bubbles.maxRadius,
            this.settings.bubbles.opacity,
            ...(legendBound ? [] : [this.settings.bubbles.defaultColor])
        ];
        // Manual row height visible only when auto=off
        (this.settings.layout as any).slices = [
            this.settings.layout.rowHeightAuto,
            ...(this.settings.layout.rowHeightAuto.value ? [] : [this.settings.layout.rowHeight]),
            this.settings.layout.repulsion,
            this.settings.layout.xAnchor
        ];
        // Scaling card: mode-conditional visibility (Auto vs Fixed)
        const scaleMode = this.settings.scaling.scaleMode.value?.value ?? "auto";
        const isAuto  = scaleMode === "auto";
        const isFixed = scaleMode === "fixed";
        (this.settings.scaling.referenceSize as any).visible = isAuto;
        (this.settings.scaling.minScale as any).visible      = isAuto;
        (this.settings.scaling.maxScale as any).visible      = isAuto;
        (this.settings.scaling.fixedScale as any).visible    = isFixed;

        // Hide all cards when no data is bound (parent §4.5 — prevents settings persistence wipe)
        const cards = [this.settings.xAxis, this.settings.yAxis, this.settings.bubbles, this.settings.layout,
                       this.settings.legendCard, this.settings.legendColors, this.settings.panZoom,
                       this.settings.scaling, this.settings.general];
        for (const c of cards) (c as any).visible = this.hasData;

        // Legend colors card visible only when a legend is bound
        (this.settings.legendColors as any).visible = this.hasData && legendBound;

        return this.formattingService.buildFormattingModel(this.settings);
    }

    public update(options: VisualUpdateOptions): void {
        if (this.host.eventService?.renderingStarted) {
            this.host.eventService.renderingStarted(options);
        }
        let renderFailed = false;
        let failReason: string | undefined;
        try {
            // Capture viewport for scale computation (PBI provides this; container may be 0 pre-mount)
            if (options.viewport) {
                this.lastViewport.width = options.viewport.width;
                this.lastViewport.height = options.viewport.height;
            }
            const dv = options.dataViews?.[0];
            this.settings = dv
                ? this.formattingService.populateFormattingSettingsModel(VisualSettings, dv)
                : new VisualSettings();
            this.themeMode = resolveThemeMode(dv);
            this.settings.general.themeMode.value = THEME_ITEMS.find(i => i.value === this.themeMode)!;

            if (dv) {
                try {
                    this.parsed = parseDataView(dv, this.host);
                } catch (err) {
                    console.error("[BubbleAxis] data parse error:", err);
                    this.parsed = parseDataView(undefined, this.host);
                }
            } else {
                this.parsed = parseDataView(undefined, this.host);
            }

            this.hasData = this.parsed.bubbles.length > 0;

            if (!this.hasData) {
                this.renderLandingPage();
                return;   // finally clause fires renderingFinished
            }
            this.hideLandingPage();

            // Compute container-aware scale (FILL mode), apply via CSS vars (patch path).
            this.currentScale = this.computeScale();
            const isHighContrast = !!(this.host.colorPalette as any)?.isHighContrast;
            this.renderManager.applyCssVariables(
                this.settings,
                this.themeMode !== "light",
                this.currentScale,
                isHighContrast,
                this.themeMode === "transparent"
            );

            // Resolve per-legend colors via slot-based pickers (parent §3.5).
            // - Loads/persists indexMap (legendValue -> slotIdx)
            // - Configures the LegendColorsCard slices (visibility + displayName + default fallback)
            // - Returns the effective color map (user override > palette default)
            const persistedLegendMeta = (dv?.metadata?.objects as any)?.legendColors;
            const lcResult = this.legendColorsManager.configure(
                this.parsed.legendGroups,
                this.settings,
                this.host,
                persistedLegendMeta
            );
            this.legendColorByValue = lcResult.colorByLegend;
            this.renderManager.setLegendColorMap(this.legendColorByValue);

            // Resolve X range (measure or data extent)
            const range = resolveXRange(this.parsed);
            this.lastEffectiveXMin = range.min;
            this.lastEffectiveXMax = range.max;

            // Resolve reference line: bound measure wins, else format-pane value (default 0)
            this.lastEffectiveReference = this.parsed.referenceLine != null && isFinite(this.parsed.referenceLine)
                ? this.parsed.referenceLine
                : (+this.settings.xAxis.referenceValue.value || 0);

            // Data hash gate (P4)
            const newHash = this.computeDataHash();
            if (newHash !== this.lastDataHash) {
                this.lastDataHash = newHash;
                // structural change: prune selection that no longer matches anything
                const valid = new Set<string>();
                for (const b of this.parsed.bubbles) if (this.selectedBubbleIds.has(b.bubbleId)) valid.add(b.bubbleId);
                this.selectedBubbleIds = valid;
            }

            this.render();

            // Freemium gate — three thresholds: Y-category count, plotted-value
            // count, legend-group count. Runs after every render path so the
            // overlay reacts live to cross-filter, slicer changes, and key edits.
            this.applyLicenseGate(dv);
        } catch (err) {
            renderFailed = true;
            failReason = err instanceof Error ? err.message : String(err);
            console.error("[BubbleAxis] update error:", err);
        } finally {
            // Microsoft API contract: signal renderingFailed on error, renderingFinished on success.
            if (renderFailed) {
                if (this.host.eventService?.renderingFailed) {
                    this.host.eventService.renderingFailed(options, failReason);
                }
            } else {
                if (this.host.eventService?.renderingFinished) {
                    this.host.eventService.renderingFinished(options);
                }
            }
        }
    }

    // ---------- DOM scaffolding ----------
    private buildLayout(): void {
        this.root.classList.add("bubble-axis-visual");

        // landing page
        this.landingPage = document.createElement("div");
        this.landingPage.className = "landing-page";
        const lpIcon = document.createElement("div");
        lpIcon.className = "lp-icon"; lpIcon.textContent = "●";
        const lpTitle = document.createElement("h2"); lpTitle.textContent = "Beeswarm Chart";
        const lpDesc = document.createElement("p");
        const append = (el: HTMLElement, text: string, bold = false) => {
            const node = bold ? document.createElement("b") : document.createTextNode(text) as any;
            if (bold) node.textContent = text;
            el.appendChild(node);
        };
        append(lpDesc, "Bind ");
        append(lpDesc, "Y category", true);
        append(lpDesc, ", ");
        append(lpDesc, "Plotted value", true);
        append(lpDesc, ", ");
        append(lpDesc, "X value", true);
        append(lpDesc, ", and ");
        append(lpDesc, "Bubble size", true);
        append(lpDesc, " to get started.");
        const lpExtra = document.createElement("p");
        lpExtra.className = "lp-extra";
        append(lpExtra, "Optional: ");
        append(lpExtra, "Legend", true);
        append(lpExtra, " for color groups, ");
        append(lpExtra, "X axis min/max", true);
        append(lpExtra, " for dynamic range.");
        this.landingPage.appendChild(lpIcon);
        this.landingPage.appendChild(lpTitle);
        this.landingPage.appendChild(lpDesc);
        this.landingPage.appendChild(lpExtra);
        this.root.appendChild(this.landingPage);

        // chart container (controls + chart frame + legend)
        const container = document.createElement("div");
        container.className = "container";
        this.root.appendChild(container);
        this.containerEl = container;

        // Brand mark — subtle "Beeswarm Chart" label pinned to the top-right of
        // the visual area. Pointer-events disabled so it never intercepts
        // bubble clicks. Toggled hidden by renderLandingPage / hideLandingPage.
        this.brandMark = document.createElement("div");
        this.brandMark.className = "brand-mark hidden";
        this.brandMark.textContent = "Beeswarm Chart";
        this.brandMark.setAttribute("aria-hidden", "true");
        this.root.appendChild(this.brandMark);

        // chart frame (heatmap-style 4-zone grid)
        this.chartFrame = document.createElement("div");
        this.chartFrame.className = "chart-frame";
        container.appendChild(this.chartFrame);

        this.yLabelsHost = document.createElement("div");
        this.yLabelsHost.className = "y-labels";
        this.yLabelsSvg = document.createElementNS(NS, "svg") as SVGSVGElement;
        this.yLabelsHost.appendChild(this.yLabelsSvg);
        this.chartFrame.appendChild(this.yLabelsHost);

        this.innerPlot = document.createElement("div");
        this.innerPlot.className = "inner-plot";
        this.chartSvg = document.createElementNS(NS, "svg") as SVGSVGElement;
        this.innerPlot.appendChild(this.chartSvg);
        this.chartFrame.appendChild(this.innerPlot);

        const corner = document.createElement("div");
        corner.className = "corner";
        this.chartFrame.appendChild(corner);

        this.xAxisHost = document.createElement("div");
        this.xAxisHost.className = "x-axis-bar";
        this.xAxisSvg = document.createElementNS(NS, "svg") as SVGSVGElement;
        this.xAxisHost.appendChild(this.xAxisSvg);
        this.chartFrame.appendChild(this.xAxisHost);

        // legend panel
        this.legendPanel = document.createElement("aside");
        this.legendPanel.className = "legend-panel";
        container.appendChild(this.legendPanel);

        // managers
        const refs: RenderRefs = {
            root: this.root,
            yLabelsHost: this.yLabelsHost, yLabelsSvg: this.yLabelsSvg,
            innerPlot: this.innerPlot, chartSvg: this.chartSvg,
            xAxisHost: this.xAxisHost, xAxisSvg: this.xAxisSvg
        };
        this.renderManager = new RenderManager(refs, this.host, this.tooltipService, {
            onBubbleClick: (b, e) => this.onBubbleClick(b, e),
            onBubbleContextMenu: (b, e) => this.onBubbleContextMenu(b, e),
            onBubbleHover: (b, e) => this.onBubbleHover(b, e),
            onBubbleHoverEnd: () => this.tooltipService.hide({ immediately: false, isTouchEvent: false }),
            onLaneClick: (y, e) => this.onLaneClick(y, e),
            onLaneContextMenu: (y, e) => this.onLaneContextMenu(y, e)
        });

        this.legendManager = new LegendManager(this.legendPanel, {
            onLegendClick: (g, e) => this.onLegendClick(g, e),
            onLegendContextMenu: (g, e) => this.onLegendContextMenu(g, e),
            getLegendColor: (g) => this.renderManager.getLegendColor(g)
        });

        this.panZoomManager = new PanZoomManager(this.innerPlot, {
            onChange: () => this.renderTransformOnly(),
            onClickInPlot: (e) => { /* genuine click on EMPTY plot — clear selection */
                // Ignore clicks that originated on a bubble (defensive — should already
                // be stopped by onBubbleClick.stopPropagation, but keeps us safe if that
                // ever fails to run, e.g. due to pointer-capture quirks).
                const target = e?.target as Element | null;
                if (target?.closest?.("circle.bubble")) return;
                if (this.selectedBubbleIds.size > 0) {
                    this.selectedBubbleIds.clear();
                    this.selectionManager.clear();
                    this.render();
                }
            },
            isDragEnabled: () => this.settings.panZoom.dragToPan.value === true,
            isWheelEnabled: () => this.settings.panZoom.wheelZoom.value === true,
            getMaxZoom: () => Math.max(2, Math.min(50, +this.settings.panZoom.maxZoom.value || 10))
        });
    }

    private renderLandingPage(): void {
        this.landingPage.style.display = "flex";
        document.body.querySelector(".container")?.classList.add("hidden-when-empty");
        this.root.querySelector(".container")?.classList.add("hidden-when-empty");
        this.brandMark?.classList.add("hidden");
    }
    private hideLandingPage(): void {
        this.landingPage.style.display = "none";
        this.root.querySelector(".container")?.classList.remove("hidden-when-empty");
        this.brandMark?.classList.remove("hidden");
    }

    // ---------- Freemium gate ----------
    /**
     * Apply the free-tier gate. Three independent caps — Y categories ≤ 3,
     * plotted values ≤ 20, legend groups ≤ 2. Exceeding ANY of them locks
     * the visual until a license (or dev-override key) is entered.
     * Reads the license key directly from metadata as the authoritative
     * source — text-typed slices don't always bind through
     * populateFormattingSettingsModel (parent §11.0c).
     *
     * No outbound Marketplace CTA — Microsoft's licensing API binds plans to
     * the gallery-install path, so a "Subscribe on Marketplace" button would
     * lead paying users to the listing's Download path which still locks
     * (UX trap, not a leak). The lock overlay teaches the gallery path via
     * an animated install walkthrough instead.
     */
    private applyLicenseGate(dataView: DataView | undefined): void {
        const yCount = this.parsed.yCategories.length;
        const pCount = this.parsed.plottedValues.length;
        const lCount = this.parsed.legendGroups.length;
        const overY = yCount > FREE_TIER_Y_CATEGORIES;
        const overP = pCount > FREE_TIER_PLOTTED_VALUES;
        const overL = lCount > FREE_TIER_LEGEND_VALUES;
        const requiresLicense = overY || overP || overL;

        // Clear any in-flight walkthrough cycle before tearing down the overlay.
        if (this._walkTimer) { clearTimeout(this._walkTimer); this._walkTimer = 0; }
        const prior = this.root.querySelector(".lic-overlay");
        if (prior) prior.remove();
        this.root.classList.remove("lic-locked");
        if (!requiresLicense) return;

        // §11.0c — read the text property straight from metadata.
        const key = (dataView?.metadata?.objects as any)?.license?.licenseKey;
        const tenantId = (this.host as any).instanceId ?? "";
        const status = verifyLicenseOffline(typeof key === "string" ? key : "", tenantId);
        if (status.valid) return;

        this.root.classList.add("lic-locked");
        this.root.appendChild(this.buildLockOverlay({
            yCount, pCount, lCount, overY, overP, overL
        }));
    }

    /**
     * Build the lock panel (title, body listing the three free-tier caps with
     * the user's current counts, walkthrough, hint). The caps line is
     * count-stable in shape — only the numeric values change with filters.
     */
    private buildLockOverlay(stats: {
        yCount: number; pCount: number; lCount: number;
        overY: boolean; overP: boolean; overL: boolean;
    }): HTMLElement {
        const overlay = document.createElement("div");
        overlay.className = "lic-overlay";

        const panel = document.createElement("div");
        panel.className = "lic-panel";

        const title = document.createElement("div");
        title.className = "lic-title";
        title.textContent = "Free tier limit";
        panel.appendChild(title);

        // Body: short intro + a 3-row caps list. Each row shows the cap and
        // the user's current count, with a ✗ for the over-cap rows so the
        // user can see at a glance which limit they hit.
        const body = document.createElement("div");
        body.className = "lic-body";
        const intro = document.createElement("div");
        intro.textContent =
            "Beeswarm Chart is free within these limits — all features included so you can evaluate the full visual:";
        body.appendChild(intro);

        const caps = document.createElement("ul");
        caps.className = "lic-caps";
        const mkRow = (label: string, cap: number, current: number, over: boolean) => {
            const li = document.createElement("li");
            li.className = "lic-cap-row" + (over ? " over" : "");
            const mark = document.createElement("span");
            mark.className = "lic-cap-mark";
            mark.textContent = over ? "✗" : "✓";
            const txt = document.createElement("span");
            txt.className = "lic-cap-text";
            txt.textContent = `${label}: up to ${cap} (you have ${current})`;
            li.appendChild(mark);
            li.appendChild(txt);
            return li;
        };
        caps.appendChild(mkRow("Y categories",  FREE_TIER_Y_CATEGORIES,   stats.yCount, stats.overY));
        caps.appendChild(mkRow("Plotted values", FREE_TIER_PLOTTED_VALUES, stats.pCount, stats.overP));
        caps.appendChild(mkRow("Legend groups",  FREE_TIER_LEGEND_VALUES,  stats.lCount, stats.overL));
        body.appendChild(caps);

        panel.appendChild(body);
        panel.appendChild(this.buildInstallWalkthrough());

        const hint = document.createElement("span");
        hint.className = "lic-hint";
        hint.textContent =
            "Important: this visual must be installed via Power BI's Get more visuals gallery for your subscription to be detected — " +
            "sideloaded copies (Import-from-file) cannot validate licensing. When you click Add in the gallery, Power BI walks you " +
            "through subscription if needed.";
        panel.appendChild(hint);

        overlay.appendChild(panel);
        return overlay;
    }

    // ---- Animated install walkthrough (3-scene cycle) ----------------------
    private buildInstallWalkthrough(): HTMLElement {
        const wrap = document.createElement("div");
        wrap.className = "lic-walkthrough";
        wrap.setAttribute("role", "region");
        wrap.setAttribute("aria-label", "Install steps");
        wrap.tabIndex = 0;

        const pills = document.createElement("div");
        pills.className = "lic-walk-pills";
        const pillEls: HTMLButtonElement[] = [];
        for (let i = 0; i < 3; i++) {
            const p = document.createElement("button");
            p.type = "button";
            p.className = "lic-walk-pill";
            p.textContent = String(i + 1);
            p.setAttribute("aria-label", `Step ${i + 1}`);
            pills.appendChild(p);
            pillEls.push(p);
        }
        wrap.appendChild(pills);

        const stage = document.createElement("div");
        stage.className = "lic-walk-stage";
        const scenes: HTMLElement[] = [
            this.buildWalkScene1(),
            this.buildWalkScene2(),
            this.buildWalkScene3()
        ];
        scenes.forEach(s => stage.appendChild(s));
        wrap.appendChild(stage);

        const caption = document.createElement("div");
        caption.className = "lic-walk-caption";
        wrap.appendChild(caption);
        const captions = [
            "1. Click the ⋯ More menu in the Visualizations pane",
            "2. Choose Get more visuals",
            "3. Search Beeswarm Chart and click Add"
        ];

        const goToStep = (i: number, autoAdvance: boolean): void => {
            scenes.forEach((s, k) => s.classList.toggle("active", k === i));
            pillEls.forEach((p, k) => {
                p.classList.toggle("active", k === i);
                p.setAttribute("aria-current", k === i ? "step" : "false");
            });
            caption.textContent = captions[i];
            // Force reflow so scene-internal animations restart on every cycle.
            const active = scenes[i];
            active.classList.remove("anim-restart");
            void (active as any).offsetHeight;
            active.classList.add("anim-restart");

            if (this._walkTimer) { clearTimeout(this._walkTimer); this._walkTimer = 0; }
            if (autoAdvance) {
                this._walkTimer = window.setTimeout(
                    () => goToStep((i + 1) % 3, true),
                    3500
                );
            }
        };

        pillEls.forEach((p, k) => p.addEventListener("click", () => goToStep(k, true)));
        wrap.addEventListener("keydown", (e: KeyboardEvent) => {
            const idx = pillEls.findIndex(p => p.classList.contains("active"));
            if (e.key === "ArrowRight") { goToStep((idx + 1) % 3, true); e.preventDefault(); }
            else if (e.key === "ArrowLeft")  { goToStep((idx + 2) % 3, true); e.preventDefault(); }
        });
        wrap.addEventListener("mouseenter", () => {
            if (this._walkTimer) { clearTimeout(this._walkTimer); this._walkTimer = 0; }
        });
        wrap.addEventListener("mouseleave", () => {
            const idx = pillEls.findIndex(p => p.classList.contains("active"));
            goToStep(idx >= 0 ? idx : 0, true);
        });

        goToStep(0, true);
        return wrap;
    }

    /** Scene 1 — Visualizations pane with ⋯ More button highlighted (separate tile below grid). */
    private buildWalkScene1(): HTMLElement {
        const wrap = document.createElement("div");
        wrap.className = "lic-walk-scene lic-walk-scene-1";
        const svg = document.createElementNS(NS, "svg");
        svg.setAttribute("viewBox", "0 0 320 200");
        svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
        svg.setAttribute("aria-hidden", "true");

        // Panel backdrop
        const panel = document.createElementNS(NS, "rect");
        panel.setAttribute("x", "10");
        panel.setAttribute("y", "10");
        panel.setAttribute("width", "300");
        panel.setAttribute("height", "180");
        panel.setAttribute("rx", "8");
        panel.setAttribute("fill", "#111827");
        panel.setAttribute("stroke", "rgba(148,163,184,0.18)");
        panel.setAttribute("stroke-width", "1");
        svg.appendChild(panel);

        // 6×4 chart-icon grid
        const cols = 6, rows = 4, gx = 24, gy = 28, cw = 36, ch = 28, gap = 6;
        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                const ic = document.createElementNS(NS, "rect");
                ic.setAttribute("x", String(gx + c * (cw + gap)));
                ic.setAttribute("y", String(gy + r * (ch + gap)));
                ic.setAttribute("width", String(cw));
                ic.setAttribute("height", String(ch));
                ic.setAttribute("rx", "3");
                ic.setAttribute("fill", "rgba(148,163,184,0.22)");
                svg.appendChild(ic);
            }
        }

        // ⋯ More tile — small, separate, sitting BELOW the grid (matches PBI placement)
        const dotsX = 30, dotsY = 168, dotsW = 32, dotsH = 22;
        const dotsBox = document.createElementNS(NS, "rect");
        dotsBox.setAttribute("x", String(dotsX));
        dotsBox.setAttribute("y", String(dotsY));
        dotsBox.setAttribute("width", String(dotsW));
        dotsBox.setAttribute("height", String(dotsH));
        dotsBox.setAttribute("rx", "4");
        dotsBox.setAttribute("fill", "rgba(59,130,246,0.18)");
        dotsBox.setAttribute("stroke", "#60a5fa");
        dotsBox.setAttribute("stroke-width", "1.5");
        svg.appendChild(dotsBox);

        for (let d = 0; d < 3; d++) {
            const dot = document.createElementNS(NS, "circle");
            dot.setAttribute("cx", String(dotsX + 8 + d * 8));
            dot.setAttribute("cy", String(dotsY + dotsH / 2));
            dot.setAttribute("r", "1.8");
            dot.setAttribute("fill", "#cbd5e1");
            svg.appendChild(dot);
        }

        // Pulse ring around the ⋯ tile
        const pulse = document.createElementNS(NS, "rect");
        pulse.setAttribute("class", "walk-pulse");
        pulse.setAttribute("x", String(dotsX - 4));
        pulse.setAttribute("y", String(dotsY - 4));
        pulse.setAttribute("width", String(dotsW + 8));
        pulse.setAttribute("height", String(dotsH + 8));
        pulse.setAttribute("rx", "8");
        svg.appendChild(pulse);

        wrap.appendChild(svg);
        return wrap;
    }

    /** Scene 2 — Dropdown menu with "Get more visuals" highlighted, dimmed grid still visible behind. */
    private buildWalkScene2(): HTMLElement {
        const wrap = document.createElement("div");
        wrap.className = "lic-walk-scene lic-walk-scene-2";
        const svg = document.createElementNS(NS, "svg");
        svg.setAttribute("viewBox", "0 0 320 200");
        svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
        svg.setAttribute("aria-hidden", "true");

        // Dimmed panel backdrop — keeps continuity with scene 1 but slightly darker
        const panel = document.createElementNS(NS, "rect");
        panel.setAttribute("x", "10");
        panel.setAttribute("y", "10");
        panel.setAttribute("width", "300");
        panel.setAttribute("height", "180");
        panel.setAttribute("rx", "8");
        panel.setAttribute("fill", "#0f1626");
        panel.setAttribute("stroke", "rgba(148,163,184,0.18)");
        panel.setAttribute("stroke-width", "1");
        svg.appendChild(panel);

        // Dimmed compact grid backdrop (still visible behind the dropdown — not flat-overlaid)
        const cols = 6, rows = 3, gx = 24, gy = 24, cw = 32, ch = 20, gap = 4;
        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                const ic = document.createElementNS(NS, "rect");
                ic.setAttribute("x", String(gx + c * (cw + gap)));
                ic.setAttribute("y", String(gy + r * (ch + gap)));
                ic.setAttribute("width", String(cw));
                ic.setAttribute("height", String(ch));
                ic.setAttribute("rx", "2");
                ic.setAttribute("fill", "rgba(148,163,184,0.10)");
                svg.appendChild(ic);
            }
        }

        // Floating dropdown menu
        const menuX = 80, menuY = 100, menuW = 200, rowH = 22;
        const items = [
            "Get more visuals",
            "Import a visual from a file",
            "Remove a visual",
            "Restore default visuals"
        ];

        const menuBg = document.createElementNS(NS, "rect");
        menuBg.setAttribute("x", String(menuX));
        menuBg.setAttribute("y", String(menuY));
        menuBg.setAttribute("width", String(menuW));
        menuBg.setAttribute("height", String(rowH * items.length + 8));
        menuBg.setAttribute("rx", "4");
        menuBg.setAttribute("fill", "#1e293b");
        menuBg.setAttribute("stroke", "rgba(148,163,184,0.25)");
        menuBg.setAttribute("stroke-width", "1");
        svg.appendChild(menuBg);

        items.forEach((label, i) => {
            const yy = menuY + 4 + i * rowH;
            const active = i === 0;

            if (active) {
                // Active row: blue-tinted fill + 1.5px focus border (matches PBI selection)
                const hi = document.createElementNS(NS, "rect");
                hi.setAttribute("x", String(menuX + 2));
                hi.setAttribute("y", String(yy));
                hi.setAttribute("width", String(menuW - 4));
                hi.setAttribute("height", String(rowH));
                hi.setAttribute("rx", "3");
                hi.setAttribute("fill", "rgba(59,130,246,0.18)");
                hi.setAttribute("stroke", "#60a5fa");
                hi.setAttribute("stroke-width", "1.5");
                svg.appendChild(hi);
            }

            const txt = document.createElementNS(NS, "text");
            txt.setAttribute("x", String(menuX + 12));
            txt.setAttribute("y", String(yy + rowH / 2 + 4));
            txt.setAttribute("font-family", "Segoe UI, sans-serif");
            txt.setAttribute("font-size", "11");
            txt.setAttribute("fill", active ? "#ffffff" : "#cbd5e1");
            txt.setAttribute("font-weight", active ? "600" : "400");
            txt.textContent = label;
            svg.appendChild(txt);
        });

        // Pulse ring around the highlighted row
        const pulse = document.createElementNS(NS, "rect");
        pulse.setAttribute("class", "walk-pulse");
        pulse.setAttribute("x", String(menuX - 2));
        pulse.setAttribute("y", String(menuY + 2));
        pulse.setAttribute("width", String(menuW + 4));
        pulse.setAttribute("height", String(rowH + 4));
        pulse.setAttribute("rx", "5");
        svg.appendChild(pulse);

        wrap.appendChild(svg);
        return wrap;
    }

    /** Scene 3 — Marketplace search box + result tile with brand icon + Add button. */
    private buildWalkScene3(): HTMLElement {
        const wrap = document.createElement("div");
        wrap.className = "lic-walk-scene lic-walk-scene-3";
        const svg = document.createElementNS(NS, "svg");
        svg.setAttribute("viewBox", "0 0 320 200");
        svg.setAttribute("preserveAspectRatio", "xMidYMid meet");

        // Search input box
        const sbX = 30, sbY = 22, sbW = 260, sbH = 32;
        const sb = document.createElementNS(NS, "rect");
        sb.setAttribute("x", String(sbX)); sb.setAttribute("y", String(sbY));
        sb.setAttribute("width", String(sbW)); sb.setAttribute("height", String(sbH));
        sb.setAttribute("rx", "4");
        sb.setAttribute("fill", "#0f172a");
        sb.setAttribute("stroke", "rgba(148,163,184,0.45)");
        sb.setAttribute("stroke-width", "0.8");
        svg.appendChild(sb);

        // Magnifying-glass icon
        const glass = document.createElementNS(NS, "g");
        glass.setAttribute("transform", `translate(${sbX + 10}, ${sbY + sbH / 2 - 7})`);
        glass.setAttribute("stroke", "#94a3b8");
        glass.setAttribute("stroke-width", "1.5");
        glass.setAttribute("fill", "none");
        const circle = document.createElementNS(NS, "circle");
        circle.setAttribute("cx", "5"); circle.setAttribute("cy", "5"); circle.setAttribute("r", "4.5");
        glass.appendChild(circle);
        const handle = document.createElementNS(NS, "line");
        handle.setAttribute("x1", "9"); handle.setAttribute("y1", "9");
        handle.setAttribute("x2", "13"); handle.setAttribute("y2", "13");
        handle.setAttribute("stroke-linecap", "round");
        glass.appendChild(handle);
        svg.appendChild(glass);

        // Typewriter text — "Beeswarm Chart" revealed via clip-path
        const typeWrap = document.createElementNS(NS, "g");
        typeWrap.setAttribute("class", "walk-type-wrap");
        const typeText = document.createElementNS(NS, "text");
        typeText.setAttribute("x", String(sbX + 30));
        typeText.setAttribute("y", String(sbY + sbH / 2 + 4));
        typeText.setAttribute("font-family", "Segoe UI, sans-serif");
        typeText.setAttribute("font-size", "12.5");
        typeText.setAttribute("fill", "#e2e8f0");
        typeText.textContent = "Beeswarm Chart";
        typeWrap.appendChild(typeText);
        svg.appendChild(typeWrap);

        // Result row (fades in after typewriter)
        const rX = 30, rY = 76, rW = 260, rH = 60;
        const bg = document.createElementNS(NS, "rect");
        bg.setAttribute("class", "walk-result-bg");
        bg.setAttribute("x", String(rX)); bg.setAttribute("y", String(rY));
        bg.setAttribute("width", String(rW)); bg.setAttribute("height", String(rH));
        bg.setAttribute("rx", "5");
        bg.setAttribute("fill", "#1e293b");
        bg.setAttribute("stroke", "rgba(148,163,184,0.35)");
        bg.setAttribute("stroke-width", "0.8");
        svg.appendChild(bg);

        // Brand icon — embed via DOMParser (sandbox-safe; no innerHTML)
        const iconG = document.createElementNS(NS, "g");
        iconG.setAttribute("class", "walk-result-icon");
        iconG.setAttribute("transform", `translate(${rX + 10}, ${rY + 10}) scale(2)`);
        const iconBg = document.createElementNS(NS, "rect");
        iconBg.setAttribute("width", "20"); iconBg.setAttribute("height", "20");
        iconBg.setAttribute("rx", "3"); iconBg.setAttribute("fill", "#0b1220");
        iconG.appendChild(iconBg);
        try {
            const parser = new DOMParser();
            const parsed = parser.parseFromString(BEESWARM_BRAND_ICON_SVG, "image/svg+xml");
            for (const child of Array.from(parsed.documentElement.childNodes)) {
                if (child.nodeType === 1) iconG.appendChild(child.cloneNode(true));
            }
        } catch (_) { /* sandbox quirk — skip icon, row still readable */ }
        svg.appendChild(iconG);

        // Title + publisher
        const tt = document.createElementNS(NS, "text");
        tt.setAttribute("class", "walk-result-title");
        tt.setAttribute("x", String(rX + 60));
        tt.setAttribute("y", String(rY + 24));
        tt.setAttribute("font-family", "Segoe UI, sans-serif");
        tt.setAttribute("font-size", "13");
        tt.setAttribute("font-weight", "600");
        tt.setAttribute("fill", "#e2e8f0");
        tt.textContent = "Beeswarm Chart";
        svg.appendChild(tt);

        const sub = document.createElementNS(NS, "text");
        sub.setAttribute("class", "walk-result-sub");
        sub.setAttribute("x", String(rX + 60));
        sub.setAttribute("y", String(rY + 40));
        sub.setAttribute("font-family", "Segoe UI, sans-serif");
        sub.setAttribute("font-size", "10");
        sub.setAttribute("fill", "#94a3b8");
        sub.textContent = "DanBi Studio";
        svg.appendChild(sub);

        // Add button — pulses after fade-in
        const btnX = rX + rW - 60, btnY = rY + rH / 2 - 12, btnW = 50, btnH = 24;
        const btn = document.createElementNS(NS, "rect");
        btn.setAttribute("class", "walk-add-btn");
        btn.setAttribute("x", String(btnX)); btn.setAttribute("y", String(btnY));
        btn.setAttribute("width", String(btnW)); btn.setAttribute("height", String(btnH));
        btn.setAttribute("rx", "4");
        btn.setAttribute("fill", "#3b82f6");
        svg.appendChild(btn);

        const btnTxt = document.createElementNS(NS, "text");
        btnTxt.setAttribute("class", "walk-add-label");
        btnTxt.setAttribute("x", String(btnX + btnW / 2));
        btnTxt.setAttribute("y", String(btnY + btnH / 2 + 4));
        btnTxt.setAttribute("text-anchor", "middle");
        btnTxt.setAttribute("font-family", "Segoe UI, sans-serif");
        btnTxt.setAttribute("font-size", "11");
        btnTxt.setAttribute("font-weight", "600");
        btnTxt.setAttribute("fill", "#ffffff");
        btnTxt.textContent = "Add";
        svg.appendChild(btnTxt);

        wrap.appendChild(svg);
        return wrap;
    }

    // ---------- main render (three-tier pipeline) ----------
    /**
     * Three-tier dispatch (parent §10 / generic-pbi-live-update-pipeline):
     *   – If structural fingerprint changed (bubble count / set / settings affecting positions / x-range)
     *     → full rebuild
     *   – Else → in-place patch (colors, classes, mute, selection — no DOM teardown)
     *
     * Forced-rebuild reasons:
     *   – first ever render (no cached nodes)
     *   – DOM lost (heartbeat recovery)
     *   – patch returns false (DOM/data mismatch)
     */
    private render(forceRebuild = false): void {
        if (!this.hasData) return;
        const orientation: Orientation =
            (this.settings.general.orientation.value?.value === "columns") ? "columns" : "rows";
        // Toggle orientation class on the chart-frame for any CSS-driven layout swaps.
        this.chartFrame.classList.toggle("orient-rows", orientation === "rows");
        this.chartFrame.classList.toggle("orient-columns", orientation === "columns");

        // Accessibility / fallback navigation: when BOTH pan and zoom are disabled,
        // expose native scrollbars on the inner plot so keyboard / mouse-only users
        // (and screen-reader users without pointer fine-control) can still reach
        // content larger than the viewport. AppSource readiness requirement.
        const noPanZoom = this.settings.panZoom.dragToPan.value !== true
                       && this.settings.panZoom.wheelZoom.value !== true;
        this.innerPlot.classList.toggle("scrollable-fallback", noPanZoom);

        // Dynamically size the left gutter / bottom bar to fit the actual rendered
        // text at the user's chosen font sizes (in both orientations). Must happen
        // BEFORE LayoutManager reads innerPlot.clientWidth/clientHeight.
        this.renderManager.applyGutterVariables(
            this.parsed, this.settings, this.currentScale, orientation,
            this.lastEffectiveXMin, this.lastEffectiveXMax
        );

        const layout = LayoutManager.layout({
            bubbles: this.parsed.bubbles,
            yCategories: this.parsed.yCategories,
            laneBubbleIds: this.parsed.laneBubbleIds,
            bubbleById: this.parsed.bubbleById,
            xMin: this.lastEffectiveXMin,
            xMax: this.lastEffectiveXMax,
            viewportWidth: this.innerPlot.clientWidth || 600,
            viewportHeight: this.innerPlot.clientHeight || 400,
            zoom: this.panZoomManager.getState().zoom,
            minRadius: +this.settings.bubbles.minRadius.value || 6,
            maxRadius: +this.settings.bubbles.maxRadius.value || 42,
            rowHeightAuto: this.settings.layout.rowHeightAuto.value === true,
            rowHeight: +this.settings.layout.rowHeight.value || 110,
            repulsion: clamp01(+this.settings.layout.repulsion.value),
            xAnchor: clamp01(+this.settings.layout.xAnchor.value),
            pad: PAD,
            orientation
        });
        this.panZoomManager.setContentSize(layout.contentWidth, layout.contentHeight);
        const pz = this.panZoomManager.getState();
        const inputs = {
            parsed: this.parsed, layout, settings: this.settings,
            panX: pz.panX, panY: pz.panY,
            selectedBubbleIds: this.selectedBubbleIds,
            mutedLegendGroups: this.mutedLegendGroups,
            effectiveXMin: this.lastEffectiveXMin,
            effectiveXMax: this.lastEffectiveXMax,
            effectiveReference: this.lastEffectiveReference
        };

        // ===== Tier dispatch: rebuild vs patch =====
        const newStructHash = this.renderManager.structuralHash(
            this.parsed, this.settings, layout, this.lastEffectiveXMin, this.lastEffectiveXMax, this.lastEffectiveReference
        );
        const structureChanged = newStructHash !== this.lastStructuralHash;
        const needRebuild = forceRebuild || structureChanged || !this.everRendered;

        if (needRebuild) {
            this.renderManager.rebuild(inputs);
            this.everRendered = true;
            this.lastStructuralHash = newStructHash;
        } else {
            const patched = this.renderManager.patchSettings(inputs);
            // patch may signal it can't do its job (DOM/data mismatch) — fall through to rebuild
            if (!patched) {
                this.renderManager.rebuild(inputs);
                this.lastStructuralHash = newStructHash;
            }
        }

        // Legend panel: same tier choice
        const showLegend = this.settings.legendCard.show.value === true
                        && this.settings.legendCard.position.value.value !== "hidden"
                        && this.parsed.mappedFields.legend;

        // Compute which legend groups should be dimmed: a group is dimmed when there's
        // any selection AND none of its bubbles are in the selection. Provides cross-filter
        // visual feedback in the legend without losing it as a click target.
        const dimmedGroups = new Set<string>();
        if (this.selectedBubbleIds.size > 0) {
            for (const g of this.parsed.legendGroups) {
                const ids = this.parsed.legendBubbleIds.get(g) ?? [];
                const anySelected = ids.some(id => this.selectedBubbleIds.has(id));
                if (!anySelected) dimmedGroups.add(g);
            }
        }
        const legendStructKey = this.legendManager.structuralKey(this.parsed, showLegend);
        if (needRebuild || legendStructKey !== this.lastLegendStructKey) {
            this.legendManager.rebuild(this.parsed, dimmedGroups, showLegend);
            this.lastLegendStructKey = legendStructKey;
        } else {
            const ok = this.legendManager.patchSettings(this.parsed, dimmedGroups, showLegend);
            if (!ok) {
                this.legendManager.rebuild(this.parsed, dimmedGroups, showLegend);
                this.lastLegendStructKey = legendStructKey;
            }
        }
        // Apply legend position class on the container so CSS swaps the grid template.
        // Effective position: 'hidden' when legend role unbound or user picked Hidden, else the user's choice.
        const userPos = this.settings.legendCard.position.value.value;
        const effPos = (!showLegend) ? "hidden" : userPos;
        this.containerEl.classList.remove("legend-position-right", "legend-position-top", "legend-position-bottom", "legend-position-hidden");
        this.containerEl.classList.add(`legend-position-${effPos}`);
        this.legendPanel.classList.remove("position-right", "position-top", "position-bottom");
        if (effPos !== "hidden") this.legendPanel.classList.add(`position-${effPos}`);
    }
    private everRendered = false;
    private lastStructuralHash = "";
    private lastLegendStructKey = "";

    // Pan/zoom only — re-apply transforms on inner SVGs without full layout recompute.
    private renderTransformOnly(): void {
        const pz = this.panZoomManager.getState();
        this.renderManager.patchTransforms(pz.panX, pz.panY);
        // Zoom requires layout recompute (content width changes with zoom)
        if (Math.abs(pz.zoom - this.lastZoomRendered) > 0.001) {
            this.lastZoomRendered = pz.zoom;
            this.render();   // tier dispatch will pick rebuild (structural hash includes contentWidth)
        }
    }
    private lastZoomRendered = 1;

    // ---------- bubble interactions ----------
    private onBubbleClick(b: BubblePoint, e: MouseEvent): void {
        e.stopPropagation();
        const isMulti = e.ctrlKey || e.metaKey || e.shiftKey;
        if (this.selectedBubbleIds.has(b.bubbleId) && !isMulti) {
            this.selectedBubbleIds.clear();
            this.selectionManager.clear();
        } else {
            if (!isMulti) this.selectedBubbleIds.clear();
            this.selectedBubbleIds.add(b.bubbleId);
            const ids = Array.from(this.selectedBubbleIds)
                .map(id => this.parsed.bubbleById.get(id)?.selectionId)
                .filter((s): s is ISelectionId => !!s);
            this.selectionManager.select(ids, false);
        }
        this.render();
    }

    private onBubbleContextMenu(b: BubblePoint, e: MouseEvent): void {
        // Drillthrough on (yCategory × plottedValue × legend)
        this.selectionManager.showContextMenu(b.selectionId, { x: e.clientX, y: e.clientY });
    }

    private onBubbleHover(b: BubblePoint, e: MouseEvent): void {
        const fmts = this.parsed.formats;
        // Every field is rendered through fmtVal with its bound column's format
        // string so currency / percent / date / decimal contracts flow through.
        // Note: x uses xRaw (the actual bound value) not the numeric layout position.
        const items: powerbi.extensibility.VisualTooltipDataItem[] = [
            { displayName: this.parsed.fieldDisplayNames.plottedValue, value: fmtVal(b.plottedValueRaw, fmts?.plottedValue) },
            { displayName: this.parsed.fieldDisplayNames.yCategory,    value: fmtVal(b.yCategoryRaw,    fmts?.yCategory) },
            { displayName: this.parsed.fieldDisplayNames.xValue,       value: fmtVal(b.xRaw,            fmts?.xValue) },
            { displayName: this.parsed.fieldDisplayNames.size,         value: fmtVal(b.size,            fmts?.size) }
        ];
        if (b.legendRaw != null) {
            items.push({ displayName: this.parsed.fieldDisplayNames.legend, value: fmtVal(b.legendRaw, fmts?.legend) });
        }
        for (const t of b.tooltipExtra) {
            items.push({ displayName: t.displayName, value: fmtVal(t.value, t.format) });
        }
        this.tooltipService.show({
            coordinates: [e.clientX, e.clientY],
            isTouchEvent: false,
            dataItems: items,
            identities: [b.selectionId]
        });
    }

    // ---------- lane (Y label) interactions ----------
    private onLaneClick(yCategory: string, e: MouseEvent): void {
        e.stopPropagation();
        const ids = (this.parsed.laneBubbleIds.get(yCategory) ?? [])
            .map(id => this.parsed.bubbleById.get(id)?.selectionId)
            .filter((s): s is ISelectionId => !!s);
        if (ids.length === 0) return;
        this.selectedBubbleIds = new Set(this.parsed.laneBubbleIds.get(yCategory) ?? []);
        this.selectionManager.select(ids, false);
        this.render();
    }

    private onLaneContextMenu(yCategory: string, e: MouseEvent): void {
        // Y-category-only drillthrough
        const anyBubble = this.parsed.laneBubbleIds.get(yCategory)?.[0];
        const b = anyBubble ? this.parsed.bubbleById.get(anyBubble) : null;
        if (!b) return;
        this.selectionManager.showContextMenu(b.yCategorySelectionId, { x: e.clientX, y: e.clientY });
    }

    // ---------- legend interactions ----------
    private onLegendClick(group: string, e: MouseEvent): void {
        e.stopPropagation();
        // Cross-filter: select all bubbles whose legend value === group, propagating
        // the selection to other visuals via selectionManager. Click again to clear.
        const groupBubbleIds = this.parsed.legendBubbleIds.get(group) ?? [];
        if (groupBubbleIds.length === 0) return;

        const isMulti = e.ctrlKey || e.metaKey || e.shiftKey;
        // Detect "this exact group is the current selection" → toggle off
        const groupSet = new Set(groupBubbleIds);
        const sameSize = this.selectedBubbleIds.size === groupSet.size;
        const sameMembers = sameSize && groupBubbleIds.every(id => this.selectedBubbleIds.has(id));

        if (sameMembers && !isMulti) {
            this.selectedBubbleIds.clear();
            this.selectionManager.clear();
        } else {
            if (isMulti) {
                // Add this group to the existing selection
                for (const id of groupBubbleIds) this.selectedBubbleIds.add(id);
            } else {
                this.selectedBubbleIds = new Set(groupBubbleIds);
            }
            const ids = Array.from(this.selectedBubbleIds)
                .map(id => this.parsed.bubbleById.get(id)?.selectionId)
                .filter((s): s is ISelectionId => !!s);
            this.selectionManager.select(ids, false);
        }
        this.render();
    }

    private onLegendContextMenu(group: string, e: MouseEvent): void {
        // Legend-only drillthrough — pass union of bubble identities for this group.
        // PBI infers the legend filter from the common dimension across the union.
        const ids = (this.parsed.legendBubbleIds.get(group) ?? [])
            .map(id => this.parsed.bubbleById.get(id)?.selectionId)
            .filter((s): s is ISelectionId => !!s);
        if (ids.length === 0) return;
        // showContextMenu accepts a single selectionId; pass the first one and rely on
        // PBI to read the legend filter scope. If this proves insufficient, we'll
        // fall back to selectionManager.select(ids) then showContextMenu(empty).
        this.selectionManager.showContextMenu(ids[0], { x: e.clientX, y: e.clientY });
    }

    // ---------- scaling (parent §10 / generic-pbi-scaling-feature) ----------
    /**
     * GLOBAL scope, FILL mode: scale = max(viewport.width, viewport.height) / referenceSize.
     * Clamped to [minScale, maxScale]. Fixed mode returns the user-set scalar (clamped 0.5..4).
     */
    private computeScale(): number {
        const sc = this.settings.scaling;
        const w = this.lastViewport.width;
        const h = this.lastViewport.height;
        const mode = (sc.scaleMode?.value?.value as string) ?? "auto";
        if (mode === "fixed") {
            const fs = +sc.fixedScale?.value || 1;
            return Math.max(0.5, Math.min(4.0, fs));
        }
        const ref  = Math.max(100, +sc.referenceSize?.value || 1200);
        const minS = Math.max(0.1, +sc.minScale?.value || 0.3);
        const maxS = Math.max(minS, +sc.maxScale?.value || 5.0);
        const dim  = Math.max(w, h);
        if (!isFinite(dim) || dim <= 0) return 1;
        return Math.max(minS, Math.min(maxS, dim / ref));
    }

    // ---------- data hash (P4) ----------
    private computeDataHash(): string {
        const p = this.parsed;
        // Hash on xRaw (the actual bound value) so changes to the underlying data
        // re-hash even when the numeric layout position is the same (e.g. two
        // distinct dates that happen to map to the same timestamp bucket).
        const bubbleSig = p.bubbles.map(b => `${b.bubbleId}|${String(b.xRaw)}|${b.size}|${b.legend ?? ""}|${b.color ?? ""}`).join(";");
        const hlSig = Array.from(p.highlightedBubbleIds).sort().join(",");
        // Format strings from the data model (parent §P2 — silent live-update bug).
        // Without this, edits in PBI's "Data format" UI render stale until page switch.
        const fmtSig = JSON.stringify(p.formats ?? {});
        // X axis type + category cardinality affect tick generation + layout range.
        const xSig = `${p.xType}:${p.xCategoryOrder.length}`;
        const settingsSig = JSON.stringify({
            xa: this.settings.xAxis,
            bb: this.settings.bubbles,
            ly: this.settings.layout,
            lg: this.settings.legendCard,
            pz: this.settings.panZoom,
            gn: this.settings.general
        });
        return `${bubbleSig}__${hlSig}__${this.lastEffectiveXMin}_${this.lastEffectiveXMax}__${xSig}__${fmtSig}__${settingsSig}`;
    }
}

function clamp01(v: number): number {
    if (!isFinite(v)) return 0.5;
    return Math.max(0, Math.min(1, v));
}
