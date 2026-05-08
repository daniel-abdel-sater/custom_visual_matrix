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
import { VisualSettings } from "./formattingSettings";
import { fmtVal } from "./format";
import { verifyLicenseOffline, FREE_TIER_LIMIT, APPSOURCE_URL } from "./license";
import { parseDataView, resolveXRange, ParsedData, BubblePoint, getDebugLines } from "./dataParser";
import { LayoutManager, Orientation } from "./managers/LayoutManager";
import { PanZoomManager } from "./managers/PanZoomManager";
import { RenderManager, RenderRefs } from "./managers/RenderManager";
import { LegendManager } from "./managers/LegendManager";
import { LegendColorsManager } from "./managers/LegendColorsManager";
import { DEBUG } from "./debug";

const NS = "http://www.w3.org/2000/svg";
const PAD = { top: 12, right: 24, bottom: 8, left: 12 };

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
    private debugOverlay!: HTMLElement;
    private debugBody!: HTMLElement;
    private debugVisible = false;   // hidden by default; double-click visual to toggle

    // state
    private selectedBubbleIds = new Set<string>();
    private mutedLegendGroups = new Set<string>();
    private lastDataHash = "";
    private lastEffectiveXMin = 0;
    private lastEffectiveXMax = 0;
    private heartbeatTimer: number | null = null;
    private legendColorByValue = new Map<string, string>();
    private resizeObserver: ResizeObserver | null = null;
    private lastEffectiveReference = 0;
    private containerEl!: HTMLElement;
    private currentScale = 1;
    private lastViewport = { width: 0, height: 0 };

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
                       this.settings.scaling, this.settings.general, this.settings.license];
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
                this.settings.general.darkMode.value === true,
                this.currentScale,
                isHighContrast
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

            // Freemium gate — Y-category count is the threshold metric.
            // Runs after every render path (data + settings + selection) so
            // the overlay reacts live to cross-filter, slicer changes, and key edits.
            this.applyLicenseGate(this.parsed.yCategories.length, dv);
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

        // Diagnostic overlay — created ONLY in dev builds (DEBUG=true).
        // Stripped entirely in release builds for AppSource compliance.
        if (DEBUG) {
            this.debugOverlay = document.createElement("div");
            this.debugOverlay.className = "debug-overlay";
            const debugHeader = document.createElement("div");
            debugHeader.className = "debug-header";
            const debugTitle = document.createElement("span");
            debugTitle.textContent = "Diagnostics";
            const debugToggle = document.createElement("button");
            debugToggle.textContent = "×";
            debugToggle.title = "Hide diagnostics (double-click visual to re-show)";
            debugToggle.addEventListener("click", (e) => {
                e.stopPropagation();
                this.debugVisible = false;
                this.updateDebugOverlay();
            });
            debugHeader.appendChild(debugTitle);
            debugHeader.appendChild(debugToggle);
            this.debugBody = document.createElement("div");
            this.debugBody.className = "debug-body";
            this.debugOverlay.appendChild(debugHeader);
            this.debugOverlay.appendChild(this.debugBody);
            this.root.appendChild(this.debugOverlay);

            // toggle on root double-click (dev only)
            this.root.addEventListener("dblclick", () => {
                this.debugVisible = !this.debugVisible;
                this.updateDebugOverlay();
            });
        }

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
    }
    private hideLandingPage(): void {
        this.landingPage.style.display = "none";
        this.root.querySelector(".container")?.classList.remove("hidden-when-empty");
    }

    // ---------- Freemium gate ----------
    /**
     * Apply the free-tier gate. Free up to FREE_TIER_LIMIT Y-categories with all
     * features enabled; above that, an active license (or dev-override key) is
     * required. Reads the license key directly from metadata as the
     * authoritative source — text-typed slices don't always bind through
     * populateFormattingSettingsModel (parent §11.0c).
     */
    private applyLicenseGate(count: number, dataView: DataView | undefined): void {
        const requiresLicense = count > FREE_TIER_LIMIT;
        // Always tear down any prior overlay first; rebuild fresh when needed.
        const prior = this.root.querySelector(".lic-overlay");
        if (prior) prior.remove();
        this.root.classList.remove("lic-locked");
        if (!requiresLicense) return;

        const metaKey = (dataView?.metadata?.objects as any)?.license?.licenseKey;
        const fmtKey  = this.settings?.license?.licenseKey?.value ?? "";
        const licenseKey = (typeof metaKey === "string" ? metaKey : fmtKey) as string;
        const tenantId = (this.host as any).instanceId ?? "";
        const status = verifyLicenseOffline(licenseKey, tenantId);
        if (status.valid) return;

        this.root.classList.add("lic-locked");
        this.root.appendChild(this.buildLockOverlay(count));
    }

    /** Build the centred lock panel (called from applyLicenseGate). */
    private buildLockOverlay(count: number): HTMLElement {
        const overlay = document.createElement("div");
        overlay.className = "lic-overlay";

        const panel = document.createElement("div");
        panel.className = "lic-panel";

        const title = document.createElement("div");
        title.className = "lic-title";
        title.textContent = "Free tier limit";
        panel.appendChild(title);

        const body = document.createElement("div");
        body.className = "lic-body";
        body.textContent =
            `Beeswarm Chart is free for up to ${FREE_TIER_LIMIT} Y-categories — all features included so you can evaluate the full visual. ` +
            `Your data has ${count} categories; a license is required.`;
        panel.appendChild(body);

        // CTA — must use host.launchUrl(); raw <a target="_blank"> is blocked
        // in embed / Publish-to-Web sandboxes and flagged by AppSource cert.
        const cta = document.createElement("button");
        cta.className = "lic-cta";
        cta.type = "button";
        cta.textContent = "Get on AppSource →";
        cta.setAttribute("aria-label", "Subscribe on Microsoft AppSource");
        cta.addEventListener("click", (e) => {
            e.preventDefault();
            try { this.host.launchUrl(APPSOURCE_URL); } catch { /* sandbox may block — silently no-op */ }
        });
        panel.appendChild(cta);

        const hint = document.createElement("span");
        hint.className = "lic-hint";
        hint.textContent = "Have a license key? Enter it in the License card of the format pane.";
        panel.appendChild(hint);

        overlay.appendChild(panel);
        return overlay;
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
        this.updateDebugOverlay();
    }
    private everRendered = false;
    private lastStructuralHash = "";
    private lastLegendStructKey = "";

    private updateDebugOverlay(): void {
        if (!this.debugOverlay) return;
        this.debugOverlay.style.display = this.debugVisible ? "flex" : "none";
        if (!this.debugVisible) return;
        // Render summary of state + recent diagnostic lines
        const lines: string[] = [];
        if (this.parsed) {
            const mf = this.parsed.mappedFields;
            lines.push(`hasData=${this.hasData} bubbles=${this.parsed.bubbles.length}`);
            lines.push(`mappedFields: yCat=${mf.yCategory} plotted=${mf.plottedValue} legend=${mf.legend} x=${mf.xValue} size=${mf.size}`);
            lines.push(`legendGroups (${this.parsed.legendGroups.length}): [${this.parsed.legendGroups.join(", ")}]`);
            lines.push(`yCategories (${this.parsed.yCategories.length}): [${this.parsed.yCategories.slice(0, 8).join(", ")}${this.parsed.yCategories.length > 8 ? ", ..." : ""}]`);
            lines.push(`legend show=${this.settings.legendCard.show.value} pos=${this.settings.legendCard.position.value.value}`);
            const sampleBubble = this.parsed.bubbles[0];
            if (sampleBubble) {
                lines.push(`sample bubble: legend="${sampleBubble.legend}" x=${sampleBubble.x} size=${sampleBubble.size}`);
            }
        } else {
            lines.push(`no parsed data yet`);
        }
        lines.push(``);
        lines.push(`--- recent log lines ---`);
        for (const ln of getDebugLines().slice(-30)) lines.push(ln);
        this.debugBody.textContent = lines.join("\n");
    }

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
        const items: powerbi.extensibility.VisualTooltipDataItem[] = [
            { displayName: this.parsed.fieldDisplayNames.plottedValue, value: b.plottedValue },
            { displayName: this.parsed.fieldDisplayNames.yCategory,    value: b.yCategory },
            { displayName: this.parsed.fieldDisplayNames.xValue,       value: fmtVal(b.x,    fmts?.xValue) },
            { displayName: this.parsed.fieldDisplayNames.size,         value: fmtVal(b.size, fmts?.size) }
        ];
        if (b.legend != null) items.push({ displayName: this.parsed.fieldDisplayNames.legend, value: b.legend });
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
        const bubbleSig = p.bubbles.map(b => `${b.bubbleId}|${b.x}|${b.size}|${b.legend ?? ""}|${b.color ?? ""}`).join(";");
        const hlSig = Array.from(p.highlightedBubbleIds).sort().join(",");
        // Format strings from the data model (parent §P2 — silent live-update bug).
        // Without this, edits in PBI's "Data format" UI render stale until page switch.
        const fmtSig = JSON.stringify(p.formats ?? {});
        const settingsSig = JSON.stringify({
            xa: this.settings.xAxis,
            bb: this.settings.bubbles,
            ly: this.settings.layout,
            lg: this.settings.legendCard,
            pz: this.settings.panZoom,
            gn: this.settings.general,
            // License key in the hash so editing it triggers live re-render
            // (overlay must update without page switch).
            li: this.settings.license?.licenseKey?.value ?? ""
        });
        return `${bubbleSig}__${hlSig}__${this.lastEffectiveXMin}_${this.lastEffectiveXMax}__${fmtSig}__${settingsSig}`;
    }
}

function clamp01(v: number): number {
    if (!isFinite(v)) return 0.5;
    return Math.max(0, Math.min(1, v));
}
