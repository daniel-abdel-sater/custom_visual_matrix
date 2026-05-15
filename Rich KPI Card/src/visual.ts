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
import DataView = powerbi.DataView;
import ITooltipService = powerbi.extensibility.ITooltipService;
import VisualTooltipDataItem = powerbi.extensibility.VisualTooltipDataItem;

import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";
import { SoloCardFormattingModel, clrVal, dropVal } from "./settings";
import { SoloCardData, MappedFields, FieldFormats, emptyMappedFields, emptyCardData, emptyFormats, previewCardData, previewMappedFields, parseData } from "./dataParser";
import { parseDateLikeString } from "./fieldTypes";
import { Theme, DARK, resolveTheme } from "./themeTokens";
import { ICONS } from "./icons";
import { escapeHtml, formatNumber, clamp, el, svgEl, hexToRgb } from "./utils";

type DetailPanel = "none" | "alert" | "warning";

export class Visual implements IVisual {
    private host: IVisualHost;
    private root: HTMLDivElement;
    private selectionManager: ISelectionManager;
    private tooltipService: ITooltipService;
    private fmtService: FormattingSettingsService;
    private fmtSettings: SoloCardFormattingModel;

    private data: SoloCardData = emptyCardData();
    private mapped: MappedFields = emptyMappedFields();
    private formats: FieldFormats = emptyFormats();
    private theme: Theme = DARK;
    private scale: number = 1;
    private textScale: number = 1;   // blended scale for fonts (textScaling 0..100 between 1 and scale)

    private activeDetailPanel: DetailPanel = "none";
    private _lastDataHash: string = "";
    private _currentDataView: DataView | null = null;

    // Chart state
    private _chartGeneration: number = 0;
    private _savedChartSvg: SVGSVGElement | null = null;
    private _savedTrendHash: string = "";
    private _savedChartSettingsSig: string = "";
    private _resizeObserver: ResizeObserver | null = null;
    private _headerResizeObserver: ResizeObserver | null = null;
    private _hiddenMeasures: Set<string> = new Set();
    private _preParseTrendHash: string = "";
    private _skipChartAnimation: boolean = false;
    private _playBackFade: boolean = false;
    private _pendingLegendToggle: { name: string; action: "hide" | "show" } | null = null;
    private _isPreview: boolean = false;
    private _lastViewportW: number = 0;
    private _lastViewportH: number = 0;
    private _forceChartRerender: boolean = false;
    private _tableCatTarget: { table: string; column: string } | null = null;
    private _xAxisTarget: { table: string; column: string } | null = null;
    private _selectedFilter: "table" | "xaxis" | "none" = "none";
    private _selectedXValue: string | number | Date | null = null;

    constructor(options?: VisualConstructorOptions) {
        if (!options) return;
        this.host = options.host;
        this.selectionManager = this.host.createSelectionManager();
        this.tooltipService = this.host.tooltipService;
        this.fmtSettings = new SoloCardFormattingModel();
        this.fmtService = new FormattingSettingsService();

        this.selectionManager.registerOnSelectCallback(() => {
            this.renderCard();
        });

        this.root = document.createElement("div");
        this.root.className = "sc-root";
        options.element.appendChild(this.root);

        // Context menu
        this.root.addEventListener("contextmenu", (e) => {
            const sid = this.data.selectionId;
            this.selectionManager.showContextMenu(
                sid || ({} as ISelectionId),
                { x: (e as MouseEvent).clientX, y: (e as MouseEvent).clientY }
            );
            e.preventDefault();
        });
    }

    public update(options: VisualUpdateOptions): void {
        this.host.eventService.renderingStarted(options);
        try {
            const dv = options.dataViews?.[0];
            this._currentDataView = dv || null;

            // Populate formatting model from dataView (creates fresh instance each time)
            if (dv) {
                this.fmtSettings = this.fmtService.populateFormattingSettingsModel(SoloCardFormattingModel, dv);
                // Immediately populate dynamic dropdown items so persisted values can be matched
                this.populateDropdownItems(dv);
            }
            const s = this.fmtSettings;

            // Detect preview (nothing bound) early — preview forces dark theme for polished look
            const _catsCount  = dv?.categorical?.categories?.length || 0;
            const _valsCount  = dv?.categorical?.values?.length || 0;
            const _willPreview = !dv || (_catsCount === 0 && _valsCount === 0);

            // Resolve theme (dark forced in preview mode)
            const colorMode = _willPreview ? "dark" : (dropVal(s.cardStyle.colorMode) || "auto");
            const hostBg = this.host.colorPalette
                ? (this.host.colorPalette as any).background?.value
                : undefined;
            this.theme = resolveTheme(colorMode, hostBg);

            // Compute scale (input clamping prevents broken states)
            const w = options.viewport.width;
            const h = options.viewport.height;
            const scaleMode = dropVal(s.behavior.scaleMode) || "auto";

            // ─── Scale computation ────────────────────────────────────────────────
            // Two modes, both deterministic (pure function of viewport — NO measurement,
            // NO iteration, NO ResizeObserver). Matches how PBI native visuals behave:
            // same viewport → same scale, every time. Survives Edit↔View, report zoom,
            // DOM reflows. The flex layout (space-between + flex:1 0 auto) fills the
            // container regardless of scale, so a single continuous-ratio formula is enough.
            //
            //  • "auto"  → continuous viewport-ratio (fit inside), clamped to [min, max].
            //  • "fixed" → user-set value.
            if (scaleMode === "fixed") {
                this.scale = clamp(s.behavior.fixedScale.value, 0.5, 4.0);
            } else {
                const ref = Math.max(100, s.behavior.referenceSize.value || 958);
                const aspect = 490 / 958;
                const minS = Math.max(0.1, s.behavior.minScale.value);
                const maxS = Math.max(minS, s.behavior.maxScale.value);
                const baseScale = Math.min(w / ref, h / (ref * aspect));
                this.scale = clamp(baseScale, minS, maxS);
            }

            // Snapshot trend hash BEFORE parsing new data (for erase→redraw detection)
            this._preParseTrendHash = this.computeTrendHash();

            // Detect "nothing bound" — no categories, no values. Show dummy preview
            // so the user sees the full layout instead of an empty canvas.
            this._isPreview = false;
            const cats = dv?.categorical?.categories || [];
            const valsArr = dv?.categorical?.values || [];
            const anyBound = cats.length > 0 || valsArr.length > 0;

            if (dv && anyBound) {
                try {
                    const result = parseData(dv, this.host);
                    this.data = result.data;
                    this.mapped = result.mapped;
                    this.formats = result.formats;
                    this.refreshFilterTargets();
                } catch (e) {
                    console.error("Solo Card data parse error:", e);
                }
            } else {
                // Preview mode — populated dummy data, all sections visible
                this.data = previewCardData();
                this.mapped = previewMappedFields();
                this.formats = emptyFormats();
                this._isPreview = true;
                this._tableCatTarget = null;
                this._xAxisTarget = null;
            }

            this.applySettings();

            // Compact chart layout — chart stacks below the target bar when:
            //   - viewport is narrow (< 560px → auto), OR
            //   - user sets Line Chart → Placement = "Below target bar" (explicit override).
            const placement = dropVal(s.chart.placement) || "side";
            const wantsBelow = (w < 560) || (placement === "below");
            this.root.classList.toggle("sc-compact-chart", wantsBelow);
            // Flag root when a trend chart is bound — CSS uses this to let the chart
            // absorb remaining vertical space (flex: 1) like native PBI visuals do.
            this.root.classList.toggle("sc-has-chart", this.data.trendSeries.length > 0);

            // Data hash gate: skip full rebuild on settings-only changes.
            // Viewport width/height are included in the hash via computeDataHash(),
            // so resize naturally triggers re-render.
            const hash = this.computeDataHash();
            const hashChanged = hash !== this._lastDataHash;
            const viewportChanged =
                w !== this._lastViewportW || h !== this._lastViewportH;
            const needsRender = hashChanged || viewportChanged || !this.root.querySelector(".sc-card");
            if (viewportChanged) {
                this._lastViewportW = w;
                this._lastViewportH = h;
                // Chart SVG dims are scale-dependent; force fresh on any viewport change.
                this._forceChartRerender = true;
            }

            if (needsRender) {
                this._lastDataHash = hash;
                this.renderCard();
            }
            // Reinject glow style after every update — renderCard() wipes root.innerHTML
            // so the injected <style> must be restored after any potential rebuild.
            this.injectGlowStyle();
        } finally {
            this.host.eventService.renderingFinished(options);
        }
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        const s = this.fmtSettings;

        // Card Style: custom background — only show color picker when toggle is on
        (s.cardStyle.cardBgColor as any).visible = s.cardStyle.cardBgEnabled.value === true;

        // Scaling: conditional visibility
        const isAuto = (dropVal(s.behavior.scaleMode) || "auto") === "auto";
        (s.behavior.referenceSize as any).visible = isAuto;
        (s.behavior.fixedScale as any).visible = !isAuto;
        (s.behavior.minScale as any).visible = isAuto;
        (s.behavior.maxScale as any).visible = isAuto;

        // Line Chart: dynamic dropdown with real measure names
        const dv = this._currentDataView;
        const boundMeasures: { idx: number; name: string }[] = [];
        if (dv?.categorical?.values) {
            (dv.categorical.values as any[]).forEach((v: any) => {
                if (v.source?.roles?.["lineChartYAxis"]) {
                    boundMeasures.push({ idx: boundMeasures.length, name: v.source.displayName || `Series ${boundMeasures.length + 1}` });
                }
            });
        }
        // Populate dropdown items with real names
        const ddItems: any[] = [{ value: "all", displayName: "All Series" }];
        boundMeasures.forEach((m, i) => ddItems.push({ value: String(i), displayName: m.name }));
        s.chart.selectedSeries.items = ddItems;

        // Per-series visibility based on dropdown selection.
        // "All Series" → globalXxx visible (apply to every series unless per-series
        // override is set). "0".."N" → only that series' overrides visible.
        const sel = dropVal(s.chart.selectedSeries) || "all";
        const selIdx = parseInt(sel, 10);
        const isAll = isNaN(selIdx);
        const lc = s.chart;

        // Globals visible only in All mode
        (lc.globalLineColor as any).visible   = isAll;
        (lc.globalLineStyle as any).visible   = isAll;
        (lc.globalAreaOpacity as any).visible = isAll;
        // Per-series slices visible only when their series is the selection
        const showSeries = (slot: number) => !isAll && selIdx === slot && boundMeasures.length > slot;
        (lc.lineColor1 as any).visible        = showSeries(0);
        (lc.lineStyle1 as any).visible        = showSeries(0);
        (lc.areaOpacity1 as any).visible      = showSeries(0);
        (lc.followGlowColor1 as any).visible  = showSeries(0);
        (lc.lineColor2 as any).visible        = showSeries(1);
        (lc.lineStyle2 as any).visible        = showSeries(1);
        (lc.areaOpacity2 as any).visible      = showSeries(1);
        (lc.followGlowColor2 as any).visible  = showSeries(1);
        (lc.lineColor3 as any).visible        = showSeries(2);
        (lc.lineStyle3 as any).visible        = showSeries(2);
        (lc.areaOpacity3 as any).visible      = showSeries(2);
        (lc.followGlowColor3 as any).visible  = showSeries(2);
        // Data points only visible when a specific series is selected
        (lc.dataPointRadius as any).visible = lc.showDataPoints.value;

        // Spacing: horizontal only when Right, vertical only when Below
        const isBelow = (dropVal(lc.placement) || "side") === "below";
        (lc.chartGapH as any).visible = !isBelow;
        (lc.chartGapV as any).visible =  isBelow;

        // Animation: conditional visibility
        const animOn = s.chart.enableAnimation.value;
        (s.chart.lineDrawSpeed as any).visible = animOn;
        (s.chart.lineEraseSpeed as any).visible = animOn;
        (s.chart.barResizeSpeed as any).visible = animOn;

        // Indicators: per-indicator visibility based on selectedIndicator dropdown.
        // "All" mode → globalXxx slices visible (apply to every indicator unless
        // a per-slot override is set). "i1".."i4" → only that slot's slices visible.
        // Slots beyond the bound indicator count stay hidden in the dropdown items
        // (handled in populateDropdownItems).
        const ic = s.indicators;
        const boundIndCount = this.data.indicators.length;
        const indSel = dropVal(ic.selectedIndicator) || "all";
        const isAllInd = indSel === "all";
        const indIdx = ({ i1: 0, i2: 1, i3: 2, i4: 3 } as any)[indSel] ?? -1;
        const showInd = (slot: number) => !isAllInd && indIdx === slot && slot < boundIndCount;
        (ic.globalFontSize as any).visible      = isAllInd;
        (ic.globalTextColor as any).visible     = isAllInd;
        (ic.globalLabelFontSize as any).visible = isAllInd;
        (ic.globalLabelColor as any).visible    = isAllInd;
        (ic.globalBgColor as any).visible       = isAllInd;
        (ic.globalInvertDir as any).visible     = isAllInd;
        (ic.globalWidth as any).visible         = isAllInd;
        (ic.fontSize1 as any).visible      = showInd(0);
        (ic.textColor1 as any).visible     = showInd(0);
        (ic.labelFontSize1 as any).visible = showInd(0);
        (ic.labelColor1 as any).visible    = showInd(0);
        (ic.bgColor1 as any).visible       = showInd(0);
        (ic.invertDir1 as any).visible     = showInd(0);
        (ic.width1 as any).visible         = showInd(0);
        (ic.fontSize2 as any).visible      = showInd(1);
        (ic.textColor2 as any).visible     = showInd(1);
        (ic.labelFontSize2 as any).visible = showInd(1);
        (ic.labelColor2 as any).visible    = showInd(1);
        (ic.bgColor2 as any).visible       = showInd(1);
        (ic.invertDir2 as any).visible     = showInd(1);
        (ic.width2 as any).visible         = showInd(1);
        (ic.fontSize3 as any).visible      = showInd(2);
        (ic.textColor3 as any).visible     = showInd(2);
        (ic.labelFontSize3 as any).visible = showInd(2);
        (ic.labelColor3 as any).visible    = showInd(2);
        (ic.bgColor3 as any).visible       = showInd(2);
        (ic.invertDir3 as any).visible     = showInd(2);
        (ic.width3 as any).visible         = showInd(2);
        (ic.fontSize4 as any).visible      = showInd(3);
        (ic.textColor4 as any).visible     = showInd(3);
        (ic.labelFontSize4 as any).visible = showInd(3);
        (ic.labelColor4 as any).visible    = showInd(3);
        (ic.bgColor4 as any).visible       = showInd(3);
        (ic.invertDir4 as any).visible     = showInd(3);
        (ic.width4 as any).visible         = showInd(3);

        // Table Header: dynamic dropdown with real column names + per-column visibility
        const th = s.table;
        const headerColumns: string[] = [];
        // Category column name
        if (dv?.categorical?.categories) {
            (dv.categorical.categories as any[]).forEach((c: any) => {
                if (c.source?.roles?.["tableCategory"]) headerColumns.push(c.source.displayName || "Category");
            });
        }
        // Value measure names
        if (dv?.categorical?.values) {
            (dv.categorical.values as any[]).forEach((v: any) => {
                if (v.source?.roles?.["tableValues"]) headerColumns.push(v.source.displayName || "Value");
            });
        }
        // Populate dropdown — "All Columns" + one entry per bound header column
        const thItems: any[] = [{ value: "all", displayName: "All Columns" }];
        headerColumns.forEach((name, i) => thItems.push({ value: String(i), displayName: name }));
        th.selectedColumn.items = thItems;

        const thSel = dropVal(th.selectedColumn) || "all";
        const thIdx = parseInt(thSel, 10);
        const thIsAll = isNaN(thIdx);
        const showCol = (slot: number) => !thIsAll && thIdx === slot && headerColumns.length > slot;

        // Globals visible only in "All" mode
        (th.headerFontSize as any).visible  = thIsAll;
        (th.headerTextColor as any).visible = thIsAll;
        (th.headerBgColor as any).visible   = thIsAll;
        // Per-column slices visible only when that specific column is selected
        (th.headerFontSize1 as any).visible  = showCol(0);
        (th.headerTextColor1 as any).visible = showCol(0);
        (th.headerBgColor1 as any).visible   = showCol(0);
        (th.headerFontSize2 as any).visible  = showCol(1);
        (th.headerTextColor2 as any).visible = showCol(1);
        (th.headerBgColor2 as any).visible   = showCol(1);
        (th.headerFontSize3 as any).visible  = showCol(2);
        (th.headerTextColor3 as any).visible = showCol(2);
        (th.headerBgColor3 as any).visible   = showCol(2);

        // Scroll: conditional visibility
        const snapOn = s.behavior.enableScrollSnap.value;
        (s.behavior.enableSnapTolerance as any).visible = snapOn;
        (s.behavior.snapTolerance as any).visible = snapOn && s.behavior.enableSnapTolerance.value;

        return this.fmtService.buildFormattingModel(s);
    }

    // ─── Settings application (CSS variables — no DOM rebuild needed) ───
    private applySettings(): void {
        const r = this.root;
        const s = this.scale;
        const t = this.theme;
        const f = this.fmtSettings;

        // Scale — chrome (padding/gap/icons/radius) uses --s; text uses --text-s,
        // a blend between "text fixed at user's px" (textScaling=0) and "text fully
        // scales with container" (textScaling=100). Default 100 = current behaviour.
        r.style.setProperty("--s", String(s));
        const textScalingPct = clamp(Number(f.behavior.textScaling.value ?? 100), 0, 100) / 100;
        const textScale = 1 + (s - 1) * textScalingPct;
        this.textScale = textScale;
        r.style.setProperty("--text-s", String(textScale));

        // Theme base tokens
        r.style.setProperty("--sc-bg", t.bg);
        r.style.setProperty("--sc-card", t.card);
        r.style.setProperty("--sc-widget", t.widget);
        r.style.setProperty("--sc-border", t.border);
        r.style.setProperty("--sc-text1", t.text1);
        r.style.setProperty("--sc-text2", t.text2);
        r.style.setProperty("--sc-text3", t.text3);
        r.style.setProperty("--sc-text4", t.text4);
        r.style.setProperty("--sc-text5", t.text5);
        r.style.setProperty("--sc-blue", t.blue);
        r.style.setProperty("--sc-blue-light", t.blueLight);
        r.style.setProperty("--sc-red", t.red);
        r.style.setProperty("--sc-yellow", t.yellow);
        r.style.setProperty("--sc-green", t.green);
        r.style.setProperty("--sc-orange", t.orange);

        r.classList.toggle("sc-light", t === resolveTheme("light"));

        // ── Format pane overrides → CSS variables ──
        // Helper: set CSS var only if user picked a color (non-empty), else clear to let theme win
        const cv = (varName: string, picker: any) => {
            const v = clrVal(picker);
            if (v) r.style.setProperty(varName, v);
            else r.style.removeProperty(varName);
        };
        const fv = (varName: string, num: any) => {
            const v = num?.value;
            if (v != null) r.style.setProperty(varName, (v * s) + "px");
        };
        // tv = font-size pipe — multiplies by textScale (which blends 1 ↔ s based on
        // the textScaling setting), so font sizes can be decoupled from chrome scale.
        const tv = (varName: string, num: any) => {
            const v = num?.value;
            if (v != null) r.style.setProperty(varName, (v * textScale) + "px");
        };

        // Main Title
        cv("--sc-mainTitle-color", f.hero.mainTitleColor);
        tv("--sc-mainTitle-fs", f.hero.mainTitleFontSize);

        // KPI Hero
        cv("--sc-kpiHero-color", f.hero.kpiColor);
        tv("--sc-kpiHero-fs", f.hero.kpiFontSize);

        // Label 1 & 2
        cv("--sc-label1-color", f.hero.label1Color);
        tv("--sc-label1-fs", f.hero.label1FontSize);
        cv("--sc-label2-color", f.hero.label2Color);
        tv("--sc-label2-fs", f.hero.label2FontSize);

        // Description
        cv("--sc-desc-color", f.hero.descColor);
        tv("--sc-desc-fs", f.hero.descFontSize);

        // Identifier
        cv("--sc-id-color", f.header.identifierColor);
        tv("--sc-id-fs", f.header.identifierFontSize);

        // Header Title
        cv("--sc-headerTitle-color", f.header.titleColor);
        tv("--sc-headerTitle-fs", f.header.titleFontSize);

        // Forecast
        cv("--sc-forecast-color", f.header.forecastColor);
        cv("--sc-forecast-bg", f.header.forecastBgColor);
        tv("--sc-forecast-fs", f.header.forecastFontSize);

        // Status
        cv("--sc-status-color", f.header.statusColor);
        cv("--sc-status-indicator", f.header.statusIndicatorColor);
        tv("--sc-status-fs", f.header.statusFontSize);

        // Alert chip + panel
        // Indicator font size: the whole chip — count number AND label "Alert"
        tv("--sc-alert-indFs",      f.notifications.alertIndicatorFontSize);
        // Count color: the number "1" in the header chip + panel count badge bg + item accent border
        cv("--sc-alert-countColor", f.notifications.alertCountColor);
        // Text: the label "Alert" / "Alerts" in the header chip
        cv("--sc-alert-text",       f.notifications.alertTextColor);
        cv("--sc-alert-bg",         f.notifications.alertBgColor);
        cv("--sc-alert-panelBg",    f.notifications.alertPanelBgColor);
        cv("--sc-alert-panelHeader",f.notifications.alertPanelHeaderColor);
        cv("--sc-alert-rowLabel",   f.notifications.alertRowLabelColor);

        // Warning chip + panel — same wiring as Alert
        tv("--sc-warn-indFs",      f.notifications.warningIndicatorFontSize);
        cv("--sc-warn-countColor", f.notifications.warningCountColor);
        cv("--sc-warn-text",       f.notifications.warningTextColor);
        cv("--sc-warn-bg",         f.notifications.warningBgColor);
        cv("--sc-warn-panelBg",    f.notifications.warningPanelBgColor);
        cv("--sc-warn-panelHeader",f.notifications.warningPanelHeaderColor);
        cv("--sc-warn-rowLabel",   f.notifications.warningRowLabelColor);

        // Target / Progress
        cv("--sc-targetLabel-color", f.progress.labelColor);
        tv("--sc-targetLabel-fs", f.progress.labelFontSize);
        cv("--sc-targetValue-color", f.progress.valueColor);
        tv("--sc-targetValue-fs", f.progress.valueFontSize);
        cv("--sc-targetGoal-color", f.progress.goalColor);
        cv("--sc-bar-color", f.progress.barColor);
        cv("--sc-bar-target", f.progress.markerColor);
        // Target bar background + auto border (same color, higher opacity)
        const barBg = clrVal(f.progress.barBgColor);
        if (barBg) {
            r.style.setProperty("--sc-bar-bg", barBg);
            r.style.setProperty("--sc-bar-border", barBg.startsWith("rgba") ? barBg : barBg + "40");
        } else {
            r.style.removeProperty("--sc-bar-bg");
            r.style.removeProperty("--sc-bar-border");
        }
        // Target goal separate font size
        tv("--sc-targetGoal-fs", f.progress.goalFontSize);
        // Bar label (target marker label)
        tv("--sc-barLabel-fs", f.progress.markerFontSize);

        // Indicators 1-4 (per-slot props on the unified Indicators card)
        const ind = f.indicators;
        const indSlots = [
            { color: ind.textColor1, labelColor: ind.labelColor1, bg: ind.bgColor1, fs: ind.fontSize1, labelFs: ind.labelFontSize1 },
            { color: ind.textColor2, labelColor: ind.labelColor2, bg: ind.bgColor2, fs: ind.fontSize2, labelFs: ind.labelFontSize2 },
            { color: ind.textColor3, labelColor: ind.labelColor3, bg: ind.bgColor3, fs: ind.fontSize3, labelFs: ind.labelFontSize3 },
            { color: ind.textColor4, labelColor: ind.labelColor4, bg: ind.bgColor4, fs: ind.fontSize4, labelFs: ind.labelFontSize4 },
        ];
        indSlots.forEach((s, i) => {
            cv(`--sc-ind${i}-color`, s.color);
            cv(`--sc-ind${i}-labelColor`, s.labelColor);
            cv(`--sc-ind${i}-bg`, s.bg);
            tv(`--sc-ind${i}-fs`, s.fs);
            tv(`--sc-ind${i}-labelFs`, s.labelFs);
        });

        // Line Chart per-series colors (for legend CSS)
        cv("--sc-chart-color1", f.chart.lineColor1);
        cv("--sc-chart-color2", f.chart.lineColor2);
        cv("--sc-chart-color3", f.chart.lineColor3);
        cv("--sc-chartTitle-color", f.chart.titleColor);
        tv("--sc-chartTitle-fs", f.chart.titleFontSize);
        // Chart layout spacing
        r.style.setProperty("--sc-chart-gap-h", `calc(var(--s) * ${f.chart.chartGapH.value ?? 0}px)`);
        r.style.setProperty("--sc-chart-gap-v", `calc(var(--s) * ${f.chart.chartGapV.value ?? 20}px)`);

        // Table
        cv("--sc-tblCat-color", f.table.categoryColor);
        cv("--sc-tblCat-bg", f.table.categoryBgColor);
        tv("--sc-tblCat-fs", f.table.categoryFontSize);
        cv("--sc-tblVal-color", f.table.valuesColor);
        cv("--sc-tblVal-bg", f.table.valuesBgColor);
        tv("--sc-tblVal-fs", f.table.valuesFontSize);
        cv("--sc-tblIcon-color", f.table.iconsColor);
        cv("--sc-tblIcon-bg", f.table.iconsBgColor);
        tv("--sc-tblIcon-fs", f.table.iconsFontSize);

        // Table spacing
        const rowGap = f.table.rowGap.value ?? 2;
        const rowPad = f.table.rowPadding.value ?? 8;
        r.style.setProperty("--sc-tbl-rowGap", (rowGap * s) + "px");
        r.style.setProperty("--sc-tbl-rowPad", (rowPad * s) + "px");

        // Table header (global vs per-column)
        const th = f.table;
        const thSel = dropVal(th.selectedColumn) || "all";
        const thIdx = parseInt(thSel, 10);
        const thIsGlobal = isNaN(thIdx);
        const thFontSize = thIsGlobal ? th.headerFontSize.value : ([th.headerFontSize1, th.headerFontSize2, th.headerFontSize3][thIdx] ?? th.headerFontSize).value;
        const thTextColor = thIsGlobal ? clrVal(th.headerTextColor) : clrVal([th.headerTextColor1, th.headerTextColor2, th.headerTextColor3][thIdx] ?? th.headerTextColor);
        const thBgColor = thIsGlobal ? clrVal(th.headerBgColor) : clrVal([th.headerBgColor1, th.headerBgColor2, th.headerBgColor3][thIdx] ?? th.headerBgColor);
        r.style.setProperty("--sc-th-font", (thFontSize * s) + "px");
        r.style.setProperty("--sc-th-color", thTextColor || t.text3);
        r.style.setProperty("--sc-th-bg", thBgColor || "transparent");

        // ── Card Gradient (v2 design) ──
        const cg = f.cardStyle;
        const cgHex = clrVal(cg.color) || "#2dd4bf";
        const rgb = hexToRgb(cgHex);
        // Hover color — falls back to resting color if not set
        const hoverHex = clrVal(cg.colorHover) || cgHex;
        const hoverRgb = hexToRgb(hoverHex);
        r.style.setProperty("--sc-cg-hover-rgb", hoverRgb);
        const clamp01 = (n: number) => Math.max(0, Math.min(100, n ?? 0)) / 100;

        // Position → surface-gradient origin (lighter corner), hairline edge, hover-wash origin.
        // axis: "h" = horizontal hairline (top/bottom edges)
        //       "v" = vertical hairline (left/right edges)
        //       "corner" = continuous arc hairline — uses CSS border+border-radius so the line
        //                  follows the card's curve; clip-path controls how far it extends.
        interface PosConf { sx: string; sy: string; wx: string; wy: string;
            hTop: string; hBottom: string; hLeft: string; hRight: string; hW: string; hH: string; hAngle: number;
            axis: "h" | "v" | "corner";
            maskOrigin?: string;         // radial-gradient origin for corner fade mask
            bT?: boolean; bR?: boolean; bB?: boolean; bL?: boolean; }  // which border sides to draw
        const POS: Record<string, PosConf> = {
            top:         { sx: "50%",  sy: "0%",   wx: "50%",  wy: "0%",   hTop: "0",    hBottom: "auto", hLeft: "0",    hRight: "auto", hW: "100%", hH: "1px",  hAngle: 90,  axis: "h" },
            bottom:      { sx: "50%",  sy: "100%", wx: "50%",  wy: "100%", hTop: "auto", hBottom: "0",    hLeft: "0",    hRight: "auto", hW: "100%", hH: "1px",  hAngle: 90,  axis: "h" },
            left:        { sx: "0%",   sy: "50%",  wx: "0%",   wy: "50%",  hTop: "0",    hBottom: "auto", hLeft: "0",    hRight: "auto", hW: "1px",  hH: "100%", hAngle: 180, axis: "v" },
            right:       { sx: "100%", sy: "50%",  wx: "100%", wy: "50%",  hTop: "0",    hBottom: "auto", hLeft: "auto", hRight: "0",    hW: "1px",  hH: "100%", hAngle: 180, axis: "v" },
            topLeft:     { sx: "0%",   sy: "0%",   wx: "0%",   wy: "0%",   hTop: "0",    hBottom: "auto", hLeft: "0",    hRight: "auto", hW: "50%",  hH: "50%",  hAngle: 90,  axis: "corner", maskOrigin: "0% 0%",    bT: true,  bR: false, bB: false, bL: true  },
            topRight:    { sx: "100%", sy: "0%",   wx: "100%", wy: "0%",   hTop: "0",    hBottom: "auto", hLeft: "auto", hRight: "0",    hW: "50%",  hH: "50%",  hAngle: 90,  axis: "corner", maskOrigin: "100% 0%",  bT: true,  bR: true,  bB: false, bL: false },
            bottomLeft:  { sx: "0%",   sy: "100%", wx: "0%",   wy: "100%", hTop: "auto", hBottom: "0",    hLeft: "0",    hRight: "auto", hW: "50%",  hH: "50%",  hAngle: 90,  axis: "corner", maskOrigin: "0% 100%",  bT: false, bR: false, bB: true,  bL: true  },
            bottomRight: { sx: "100%", sy: "100%", wx: "100%", wy: "100%", hTop: "auto", hBottom: "0",    hLeft: "auto", hRight: "0",    hW: "50%",  hH: "50%",  hAngle: 90,  axis: "corner", maskOrigin: "100% 100%",bT: false, bR: true,  bB: true,  bL: false },
        };
        const posKey = dropVal(cg.position) || "topLeft";
        const p = POS[posKey] || POS.topLeft;

        r.style.setProperty("--sc-cg-rgb",          rgb);
        r.style.setProperty("--sc-cg-rest-alpha",       String(clamp01(cg.gradientIntensity.value)));
        r.style.setProperty("--sc-cg-rest-wash-alpha",  String(clamp01(cg.gradientIntensityRest.value)));
        r.style.setProperty("--sc-cg-hover-alpha",      String(clamp01(cg.gradientIntensityHover.value)));
        r.style.setProperty("--sc-cg-dist-rest",    String(clamp01(cg.gradientDistance.value)));
        r.style.setProperty("--sc-cg-dist-hover",   String(clamp01(cg.gradientDistanceHover.value)));
        r.style.setProperty("--sc-cg-hover-glow",   String(clamp01(cg.glowIntensityHover.value)));
        r.style.setProperty("--sc-cg-surface-x",    p.sx);
        r.style.setProperty("--sc-cg-surface-y",    p.sy);
        r.style.setProperty("--sc-cg-wash-x",       p.wx);
        r.style.setProperty("--sc-cg-wash-y",       p.wy);
        r.style.setProperty("--sc-cg-hair-angle", p.hAngle + "deg");

        // Border spread — axis-aware: "h" controls width (horizontal centering),
        // "v" controls height (vertical centering), "corner" splits spread equally
        // between the two adjacent edges and drives L-shape background in LESS.
        const spreadRest  = Math.max(0, Math.min(100, f.cardStyle.borderSpreadRest?.value  ?? 70));
        const spreadHover = Math.max(0, Math.min(100, f.cardStyle.borderSpreadHover?.value ?? 70));
        if (p.axis === "v") {
            r.style.setProperty("--sc-cg-hair-top",      `${(100 - spreadRest) / 2}%`);
            r.style.setProperty("--sc-cg-hair-bottom",   "auto");
            r.style.setProperty("--sc-cg-hair-left",     p.hLeft);
            r.style.setProperty("--sc-cg-hair-right",    p.hRight);
            r.style.setProperty("--sc-cg-hair-w",        "1px");
            r.style.setProperty("--sc-cg-hair-h",        `${spreadRest}%`);
            r.style.setProperty("--sc-hair-top-hover",    `${(100 - spreadHover) / 2}%`);
            r.style.setProperty("--sc-hair-bottom-hover", "auto");
            r.style.setProperty("--sc-hair-left-hover",   p.hLeft);
            r.style.setProperty("--sc-hair-right-hover",  p.hRight);
            r.style.setProperty("--sc-hair-w-hover",      "1px");
            r.style.setProperty("--sc-hair-h-hover",      `${spreadHover}%`);
            r.style.setProperty("--sc-hair-transition",   "top 300ms ease-in-out, height 300ms ease-in-out, background 300ms ease-in-out");
        } else if (p.axis === "corner") {
            // CSS border follows border-radius — clip-path limits extent to spread/2 per edge.
            // clip-path: inset(top right bottom left) — which sides are "open" depends on corner.
            const hw = spreadRest / 2;
            const hwH = spreadHover / 2;
            const clip = (w: string, h: string) => {
                const cw = `calc(100% - ${w})`;
                const ch = `calc(100% - ${h})`;
                switch (posKey) {
                    case "topRight":    return `inset(0 0 ${ch} ${cw})`;
                    case "bottomLeft":  return `inset(${ch} ${cw} 0 0)`;
                    case "bottomRight": return `inset(${ch} 0 0 ${cw})`;
                    default:            return `inset(0 ${cw} ${ch} 0)`;   // topLeft
                }
            };
            r.style.setProperty("--sc-cg-hair-clip",         clip(`${hw}%`, `${hw}%`));
            r.style.setProperty("--sc-hair-clip-hover",       clip(`${hwH}%`, `${hwH}%`));
            r.style.setProperty("--sc-cg-hair-mask-origin",   p.maskOrigin ?? "0% 0%");
            r.style.setProperty("--sc-cg-hair-border-t",      p.bT ? "1px" : "0");
            r.style.setProperty("--sc-cg-hair-border-r",      p.bR ? "1px" : "0");
            r.style.setProperty("--sc-cg-hair-border-b",      p.bB ? "1px" : "0");
            r.style.setProperty("--sc-cg-hair-border-l",      p.bL ? "1px" : "0");
            r.style.setProperty("--sc-hair-transition",        "clip-path 300ms ease-in-out, border-color 300ms ease-in-out");
        } else {
            // Horizontal (top/bottom): spread controls width, centered horizontally
            r.style.setProperty("--sc-cg-hair-top",      p.hTop);
            r.style.setProperty("--sc-cg-hair-bottom",   p.hBottom);
            r.style.setProperty("--sc-cg-hair-left",     `${(100 - spreadRest) / 2}%`);
            r.style.setProperty("--sc-cg-hair-right",    "auto");
            r.style.setProperty("--sc-cg-hair-w",        `${spreadRest}%`);
            r.style.setProperty("--sc-cg-hair-h",        "1px");
            r.style.setProperty("--sc-hair-top-hover",    p.hTop);
            r.style.setProperty("--sc-hair-bottom-hover", p.hBottom);
            r.style.setProperty("--sc-hair-left-hover",   `${(100 - spreadHover) / 2}%`);
            r.style.setProperty("--sc-hair-right-hover",  "auto");
            r.style.setProperty("--sc-hair-w-hover",      `${spreadHover}%`);
            r.style.setProperty("--sc-hair-h-hover",      "1px");
            r.style.setProperty("--sc-hair-transition",   "left 300ms ease-in-out, width 300ms ease-in-out, background 300ms ease-in-out");
        }
        // Position class — lets LESS apply corner-specific L-shape background
        r.classList.remove("sc-pos-h", "sc-pos-v", "sc-pos-corner");
        r.classList.add(p.axis === "v" ? "sc-pos-v" : p.axis === "corner" ? "sc-pos-corner" : "sc-pos-h");

        // Card border radius + width rest/hover (general card)
        fv("--sc-card-radius", f.cardStyle.borderRadius);
        fv("--sc-card-bw", f.cardStyle.borderWidth);
        fv("--sc-card-bw-hover", f.cardStyle.borderWidthHover);

        // Custom card background color
        const bgEnabled = f.cardStyle.cardBgEnabled.value === true;
        const bgHex = clrVal(f.cardStyle.cardBgColor);
        if (bgEnabled && bgHex) {
            r.style.setProperty("--sc-card-bg-1", bgHex);
            r.style.setProperty("--sc-card-bg-2", bgHex);
        } else {
            r.style.removeProperty("--sc-card-bg-1");
            r.style.removeProperty("--sc-card-bg-2");
        }

        // Glow breathing room — margin grows with hover glow intensity so outer bloom
        // has physical space within the PBI iframe boundary to render without clipping.
        const dominantGlow = Math.max(cg.glowIntensityRest.value ?? 0, cg.glowIntensityHover.value ?? 0);
        // Margin must cover the physical blur reach (36px blur + 6px spread = ~42px).
        // Intensity only controls alpha — the shadow extends the same distance at any intensity.
        // So: 40px flat whenever any glow is active, compact 8px when both are off.
        const glowMargin = dominantGlow > 0 ? 45 : 8;
        r.style.setProperty("--sc-card-margin", `calc(var(--s) * ${glowMargin}px)`);

    }

    // ─── Outer glow — injected <style> so JS can write the hover-color dynamically ───
    // Uses --sc-cg-hover-rgb (set above from colorHover setting) for all shadow layers.
    // Pure CSS :hover — no JS hover state, no pointer-media overhead.
    private injectGlowStyle(): void {
        const cg    = this.fmtSettings.cardStyle;
        const clamp = (n: number) => Math.max(0, Math.min(100, n ?? 0)) / 100;

        const restHex  = clrVal(cg.color)      || "#2dd4bf";
        const hoverHex = clrVal(cg.colorHover) || restHex;
        const rRgb = hexToRgb(restHex);
        const hRgb = hexToRgb(hoverHex);

        const restGlow  = clamp(cg.glowIntensityRest.value);
        const hoverGlow = clamp(cg.glowIntensityHover.value);

        // Base — always present (neutral top-edge highlight).
        const base = `0 1px 0 rgba(255,255,255,0.04) inset`;

        const rInset = (0.60 * restGlow).toFixed(3);
        const rGlow1 = (0.70 * restGlow).toFixed(3);
        const rGlow2 = (0.45 * restGlow).toFixed(3);
        const rBloom = (0.07 * restGlow).toFixed(3);
        const restLayers = restGlow > 0
            ? `,\n        inset 0 0 0 1px rgba(${rRgb},${rInset}),\n        0 0 18px -2px rgba(${rRgb},${rGlow1}),\n        0 0 45px -8px rgba(${rRgb},${rGlow2}),\n        inset 0 0 40px 0 rgba(${rRgb},${rBloom})`
            : "";

        const hInset = (0.60 * hoverGlow).toFixed(3);
        const hGlow1 = (0.70 * hoverGlow).toFixed(3);
        const hGlow2 = (0.45 * hoverGlow).toFixed(3);
        const hBloom = (0.07 * hoverGlow).toFixed(3);

        const css = `
.kpi-card {
    transition: box-shadow 200ms ease, transform 200ms ease, border-color 200ms ease;
    box-shadow: ${base}${restLayers};
}
.kpi-card:hover {
    transform: translateY(-2px);
    box-shadow: ${base},
        inset 0 0 0 1px  rgba(${hRgb}, ${hInset}),
        0 0 18px -2px    rgba(${hRgb}, ${hGlow1}),
        0 0 45px -8px    rgba(${hRgb}, ${hGlow2}),
        inset 0 0 40px 0 rgba(${hRgb}, ${hBloom});
}`;
        let styleEl = this.root.querySelector<HTMLStyleElement>("#sc-glow-style");
        if (!styleEl) {
            styleEl = document.createElement("style");
            styleEl.id = "sc-glow-style";
            this.root.appendChild(styleEl);
        }
        styleEl.textContent = css;
    }

    private computeDataHash(): string {
        const d = this.data;
        const dv = this._currentDataView;
        const colSig = dv?.categorical?.categories?.map(c =>
            Object.keys(c.source.roles || {}).join(",") + "=" + (c.source.displayName || "")
        ).join("|") || "";
        // Exhaustive settings hash — walk every card's slices (SimpleCard) or groups
        // (CompositeCard) and capture every slice's value. Ensures any format-pane
        // change triggers a full re-render (three-tier pipeline §7: when no patch
        // tier exists, the hash MUST cover every setting).
        const settingsSig = this.computeSettingsSig();
        return `${d.mainTitle}|${d.kpiValueDisplayName}|${d.kpiValue}|${d.kpiFormatted}|${d.alertCount}|${d.warningCount}|` +
            `${d.identifier}|${d.headerTitle}|` +
            `${d.indicators.map(i => `${i.label}:${i.value}`).join(",")}|` +
            `${this.computeTrendHash()}|${d.tableRows.length}|` +
            `${d.targetValue}|${d.targetGoal}|${d.status}|${colSig}|${settingsSig}`;
    }

    // Walk the formatting model and stringify every slice's value. Both SimpleCard
    // (.slices) and CompositeCard (.groups[].slices) are handled.
    private computeSettingsSig(): string {
        const cards = (this.fmtSettings as any).cards as any[];
        if (!cards) return "";
        const parts: string[] = [];
        for (const card of cards) {
            const slices: any[] = card.slices ?? (card.groups ?? []).flatMap((g: any) => g.slices ?? []);
            for (const sl of slices) {
                const v = sl?.value;
                if (v == null) parts.push("");
                else if (typeof v === "object") parts.push(String(v.value ?? ""));
                else parts.push(String(v));
            }
        }
        return parts.join("|");
    }

    // ─── Main render ───
    private renderCard(): void {
        this.saveChartSvg();
        this.root.innerHTML = "";
        const card = el("div", "sc-card kpi-card", this.root);

        // Preview chip — small muted badge so the user doesn't mistake dummy data for real data
        if (this._isPreview) {
            const chip = el("span", "sc-preview-chip", card);
            chip.textContent = "◌ Preview";
        }

        this.renderHeader(card);
        this.renderBody(card);

        // Compact layout: move the chart element so it sits AFTER the progress bar
        // (user preference — "below the target is better"). Falls back to its natural
        // position (below top-left column) when there's no progress bar.
        if (this.root.classList.contains("sc-compact-chart")) {
            const chart = card.querySelector(".sc-top-right") as HTMLElement | null;
            const progress = card.querySelector(".sc-progress") as HTMLElement | null;
            if (chart && progress && progress.parentElement) {
                progress.parentElement.insertBefore(chart, progress.nextSibling);
            }
        }

        // Safety: clear the chart-rerender flag if no chart path consumed it
        // (e.g. no trendSeries bound). Prevents stale flag leaking to next update.
        this._forceChartRerender = false;
    }

    // ─── HEADER BAR ───
    private renderHeader(card: HTMLElement): void {
        const d = this.data;
        const m = this.mapped;

        // Only render header bar when at least one element will be visible
        const hasLeft  = (m.identifier && !!d.identifier) || (m.headerTitle && !!d.headerTitle) ||
                         (m.alertText  && d.alertCount > 0) || (m.warningText && d.warningCount > 0);
        const hasRight = (m.forecastConfidence && !!d.forecastConfidence) || (m.status && !!d.status);
        if (!hasLeft && !hasRight) return;

        const header = el("div", "sc-header", card);

        // Left group
        if (m.identifier && d.identifier) {
            const badge = el("span", "sc-h-id", header);
            badge.textContent = d.identifier;
        }

        if (m.identifier && d.identifier && (m.headerTitle || m.alertText || m.warningText)) {
            el("span", "sc-h-sep", header);
        }

        if (m.headerTitle && d.headerTitle) {
            const terr = el("span", "sc-h-territory", header);
            terr.textContent = d.headerTitle;
        }

        if (m.alertText && d.alertCount > 0) {
            const chip = el("span", "sc-h-chip sc-h-chip-red", header);
            chip.innerHTML = `<span class="sc-h-dot sc-h-dot-red"></span><span class="sc-h-chip-count">${d.alertCount}</span><span class="sc-h-chip-label"> Alert${d.alertCount > 1 ? "s" : ""}</span>`;
            chip.addEventListener("click", () => {
                this.activeDetailPanel = this.activeDetailPanel === "alert" ? "none" : "alert";
                this._skipChartAnimation = true;
                this.renderCard();
            });
        }

        if (m.warningText && d.warningCount > 0) {
            const chip = el("span", "sc-h-chip sc-h-chip-yellow", header);
            chip.innerHTML = `<span class="sc-h-dot sc-h-dot-yellow"></span><span class="sc-h-chip-count">${d.warningCount}</span><span class="sc-h-chip-label"> Warning${d.warningCount > 1 ? "s" : ""}</span>`;
            chip.addEventListener("click", () => {
                this.activeDetailPanel = this.activeDetailPanel === "warning" ? "none" : "warning";
                this._skipChartAnimation = true;
                this.renderCard();
            });
        }

        // Right group
        const right = el("span", "sc-h-right", header);

        if (m.forecastConfidence && d.forecastConfidence) {
            const fc = el("span", "sc-h-forecast", right);
            const fcLabel = this.resolveLabel("forecastConfidence", "Forecast confidence");
            fc.innerHTML = `${escapeHtml(fcLabel)}: <b>${escapeHtml(d.forecastConfidence)}</b>`;
        }

        if (m.status && d.status) {
            if (m.forecastConfidence) el("span", "sc-h-sep", right);
            const st = el("span", "sc-h-status", right);
            st.textContent = d.status;
        }

        // Responsive: hide chip labels when header overflows horizontally
        const checkChipOverflow = () => {
            const chips = header.querySelectorAll(".sc-h-chip");
            // First pass: show all labels to measure natural width
            chips.forEach(c => {
                const lbl = c.querySelector(".sc-h-chip-label") as HTMLElement | null;
                if (lbl) lbl.style.display = "";
            });
            // If header content exceeds container width, hide labels one by one
            if (header.scrollWidth > header.clientWidth + 1) {
                chips.forEach(c => {
                    const lbl = c.querySelector(".sc-h-chip-label") as HTMLElement | null;
                    if (lbl) lbl.style.display = "none";
                });
            }
        };
        requestAnimationFrame(() => {
            checkChipOverflow();
            // Re-check on container resize
            if (this._headerResizeObserver) this._headerResizeObserver.disconnect();
            this._headerResizeObserver = new ResizeObserver(() => checkChipOverflow());
            this._headerResizeObserver.observe(header);
        });
    }

    // ─── BODY ───
    private renderBody(card: HTMLElement): void {
        const body = el("div", "sc-body", card);
        if (this._playBackFade && this.activeDetailPanel === "none") {
            body.classList.add("sc-back-fade");
            this._playBackFade = false;
        }

        // Gesture dots (left side, vertical)
        this.renderGestureDots(body);

        // Detail panel overlay
        if (this.activeDetailPanel !== "none") {
            this.renderDetailPanel(body);
            return;
        }

        const snapEnabled = this.fmtSettings.behavior.enableScrollSnap.value === true;

        if (snapEnabled && this.data.tableRows.length > 0) {
            // ── Snap-scroll mode: card clips, inner wrapper translates ──
            body.classList.add("sc-snap-active");

            const inner = el("div", "sc-snap-inner", body);

            // Section A: top group + progress bar
            this.renderTopGroup(inner);
            if (this.mapped.targetValue || this.mapped.targetGoal) {
                this.renderProgressBar(inner);
            }

            // Section B: table (snap anchor)
            const tableContainer = el("div", "sc-snap-table-anchor", inner);
            this.renderTable(tableContainer);

            // ── Snap-scroll state & animation ──
            let isSnapping = false;
            let viewHidden = false;
            let currentY = 0;

            const updateDots = (hidden: boolean) => {
                const dot0 = body.querySelector('[data-dot="0"]');
                const dot1 = body.querySelector('[data-dot="1"]');
                if (dot0) { dot0.className = `sc-g-pill ${hidden ? "inactive" : "active"}`; }
                if (dot1) { dot1.className = `sc-g-pill ${hidden ? "active" : "inactive"}`; }
            };

            const setY = (y: number) => {
                currentY = y;
                inner.style.transform = `translateY(${y}px)`;
            };

            const getSlideAmt = () => {
                const cardTop = body.getBoundingClientRect().top;
                const anchorTop = tableContainer.getBoundingClientRect().top;
                const innerPad = parseFloat(getComputedStyle(inner).paddingTop) || 14;
                return -(anchorTop - cardTop - innerPad);
            };

            const snapAnimate = (from: number, to: number, onDone: () => void) => {
                isSnapping = true;
                const diff = to - from;
                const startTime = performance.now();
                const DURATION = 350;
                const ease = (t: number) => 1 - Math.pow(1 - t, 3); // easeOut cubic
                const step = (now: number) => {
                    const p = Math.min((now - startTime) / DURATION, 1);
                    setY(from + diff * ease(p));
                    if (p < 1) {
                        requestAnimationFrame(step);
                    } else {
                        setY(to);
                        onDone();
                        setTimeout(() => { isSnapping = false; }, 50);
                    }
                };
                requestAnimationFrame(step);
            };

            // Wheel handler
            const s = this.fmtSettings;
            body.addEventListener("wheel", (e: WheelEvent) => {
                if (isSnapping) { e.preventDefault(); return; }

                // Tolerance check
                if (e.deltaY > 0 && !viewHidden && s.behavior.enableSnapTolerance.value === true) {
                    const cRect = body.getBoundingClientRect();
                    const tRect = tableContainer.getBoundingClientRect();
                    const tolerance = s.behavior.snapTolerance.value ?? 20;
                    const visiblePx = Math.max(0, cRect.bottom - tRect.top);
                    if (visiblePx > tolerance && tRect.height > 0) return;
                }

                // Snap down → show table
                if (e.deltaY > 0 && !viewHidden) {
                    e.preventDefault();
                    updateDots(true); snapAnimate(currentY, getSlideAmt(), () => { viewHidden = true; });
                }
                // Snap up → restore top section
                else if (e.deltaY < 0 && viewHidden) {
                    e.preventDefault();
                    updateDots(false); snapAnimate(currentY, 0, () => { viewHidden = false; });
                }
            }, { passive: false });

            // Sync event listeners (for future multi-card)
            body.addEventListener("snap-hide" as any, () => {
                if (viewHidden || isSnapping) return;
                updateDots(true); snapAnimate(currentY, getSlideAmt(), () => { viewHidden = true; });
            });
            body.addEventListener("snap-restore" as any, () => {
                if (!viewHidden || isSnapping) return;
                updateDots(false); snapAnimate(currentY, 0, () => { viewHidden = false; });
            });

        } else {
            // ── Normal mode: direct append, no snap ──
            const content = el("div", "sc-content", body);

            // Section 1: Two-column top
            this.renderTopGroup(content);

            // Section 2: Progress bar
            if (this.mapped.targetValue || this.mapped.targetGoal) {
                this.renderProgressBar(content);
            }

            // Section 3: Table
            if (this.data.tableRows.length > 0) {
                this.renderTable(content);
            }
        }
    }

    // ─── SECTION 1: Two-column top group ───
    private renderTopGroup(content: HTMLElement): void {
        const d = this.data;
        const m = this.mapped;
        const group = el("div", "sc-top-group", content);

        // Left column
        const left = el("div", "sc-top-left", group);

        // Main title — auto-derives from kpiValue field displayName when mainTitle role is unbound
        const titleText = (m.mainTitle && d.mainTitle) ? d.mainTitle : (d.kpiValueDisplayName || "");
        if (titleText) {
            const h2 = el("h2", "sc-title-h2", left);
            h2.textContent = titleText;
        }

        // KPI gauge — sits below the title
        const hero = el("div", "sc-hero", left);
        if (m.kpiValue && d.kpiFormatted) {
            this.renderGauge(hero, d.kpiValue, d.kpiFormatted);
        }

        // Labels — below the KPI value
        if (m.label1 || m.label2) {
            const meta = el("div", "sc-title-meta", left);
            if (m.label1 && d.label1) {
                const item = el("span", "sc-title-meta-item sc-meta-region", meta);
                item.innerHTML = `${ICONS.location} ${escapeHtml(d.label1)}`;
            }
            if (m.label2 && d.label2) {
                const item = el("span", "sc-title-meta-item sc-meta-segment", meta);
                item.innerHTML = `${ICONS.briefcase} ${escapeHtml(d.label2)}`;
            }
        }

        // Description
        if (m.description && d.description) {
            const desc = el("div", "sc-desc", left);
            desc.textContent = d.description;
        }

        // Indicator chips — priority: per-slot value > global value > hardcoded default.
        // Each indicator reads its own slot, falling back to globalXxx when the slot's
        // override is empty/zero. globalXxx itself falls back to a hardcoded default.
        if (d.indicators.length > 0) {
            const ic = this.fmtSettings.indicators;
            const indSlots = [
                { fontSize: ic.fontSize1, textColor: ic.textColor1, labelFontSize: ic.labelFontSize1, labelColor: ic.labelColor1, bgColor: ic.bgColor1, invertDir: ic.invertDir1, width: ic.width1 },
                { fontSize: ic.fontSize2, textColor: ic.textColor2, labelFontSize: ic.labelFontSize2, labelColor: ic.labelColor2, bgColor: ic.bgColor2, invertDir: ic.invertDir2, width: ic.width2 },
                { fontSize: ic.fontSize3, textColor: ic.textColor3, labelFontSize: ic.labelFontSize3, labelColor: ic.labelColor3, bgColor: ic.bgColor3, invertDir: ic.invertDir3, width: ic.width3 },
                { fontSize: ic.fontSize4, textColor: ic.textColor4, labelFontSize: ic.labelFontSize4, labelColor: ic.labelColor4, bgColor: ic.bgColor4, invertDir: ic.invertDir4, width: ic.width4 },
            ];
            const gFs        = ic.globalFontSize.value;
            const gTextColor = clrVal(ic.globalTextColor);
            const gLblFs     = ic.globalLabelFontSize.value;
            const gLblColor  = clrVal(ic.globalLabelColor);
            const gBg        = clrVal(ic.globalBgColor);
            const gInvert    = ic.globalInvertDir.value === true;
            const chips = el("div", "sc-chips", left);
            d.indicators.forEach((ind, idx) => {
                const fc = idx < indSlots.length ? indSlots[idx] : null;
                // Priority: per-slot > global > default.
                // For invertDir: slot=true overrides global; slot=false inherits global.
                // (To force "not inverted when global is inverted", set global = false and
                // toggle the desired slots to true individually.)
                const slotInvert = fc?.invertDir?.value === true;
                const invertDir  = slotInvert || gInvert;
                const isUp = invertDir ? ind.value < 0 : ind.value > 0;
                const isDown = invertDir ? ind.value > 0 : ind.value < 0;
                const chip = el("div", `sc-chip ${isUp ? "sc-chip-up" : isDown ? "sc-chip-down" : "sc-chip-up"}`, chips);
                const arrow = isUp ? "&#9650;" : isDown ? "&#9660;" : "&#8212;";
                const valColor = (fc ? clrVal(fc.textColor) : "") || gTextColor;
                const lblColor = (fc ? clrVal(fc.labelColor) : "") || gLblColor;
                const slotFs    = fc?.fontSize?.value || 0;
                const slotLblFs = fc?.labelFontSize?.value || 0;
                const effFs    = slotFs    > 0 ? slotFs    : gFs;
                const effLblFs = slotLblFs > 0 ? slotLblFs : gLblFs;
                const valFs = effFs    ? (effFs    * this.textScale) + "px" : "";
                const lblFs = effLblFs ? (effLblFs * this.textScale) + "px" : "";
                const bg = (fc ? clrVal(fc.bgColor) : "") || gBg;

                const lblStyle = (lblColor ? `color:${lblColor};` : "") + (lblFs ? `font-size:${lblFs};` : "");
                const valStyle = (valColor ? `color:${valColor};` : "") + (valFs ? `font-size:${valFs};` : "");

                chip.innerHTML = `<span class="sc-chip-label" style="${lblStyle}">${escapeHtml(ind.label)}</span>` +
                    `<span class="${isUp ? "sc-chip-val-up" : isDown ? "sc-chip-val-down" : "sc-chip-val-up"}" style="${valStyle}">${arrow} ${escapeHtml(this.fmtIndicator(idx, Math.abs(ind.value)))}</span>`;
                if (bg) chip.style.background = bg;

                // Width precedence: per-indicator.width > global indicators.width > auto (equalize).
                const perWidth = fc?.width?.value ?? 0;
                const globalWidth = this.fmtSettings.indicators.globalWidth.value ?? 0;
                const effWidth = perWidth > 0 ? perWidth : (globalWidth > 0 ? globalWidth : 0);
                if (effWidth > 0) {
                    chip.style.width = (effWidth * this.scale) + "px";
                    chip.setAttribute("data-width-set", "1");
                }
            });

            // Equalize chip widths — only chips that DIDN'T get an explicit width override.
            // Auto-matched chips take the widest auto chip's intrinsic width.
            requestAnimationFrame(() => {
                const autoChips = Array.from(chips.querySelectorAll<HTMLElement>(".sc-chip"))
                    .filter(el => !el.hasAttribute("data-width-set"));
                if (autoChips.length === 0) return;
                let max = 0;
                autoChips.forEach(el => { if (el.offsetWidth > max) max = el.offsetWidth; });
                if (max > 0) autoChips.forEach(el => { el.style.width = max + "px"; });
            });
        }

        // Right column (chart)
        console.log("[SC] trendSeries.length=", d.trendSeries.length, "| mapped.lineChartYAxis=", this.mapped.lineChartYAxis);
        if (d.trendSeries.length > 0) {
            const right = el("div", "sc-top-right", group);
            this.restoreOrRenderChart(right);
        }
    }

    // ─── GAUGE ───
    private renderGauge(parent: HTMLElement, value: number | null, formatted: string): void {
        const t = this.theme;
        const fmtColor = clrVal(this.fmtSettings.hero.kpiColor);
        const wrap = el("div", "sc-gauge", parent);

        // Determine color: format pane override > threshold-based default (kept for status tint)
        const autoColor = (value != null && value >= 75) ? t.green : (value != null && value >= 50) ? t.yellow : t.red;
        const color = fmtColor || autoColor;

        // Value text — uses pre-formatted string so PBI format strings (currency, %, date, text) apply.
        const valEl = el("div", "sc-gauge-val sc-gauge-val-solo", wrap);
        valEl.textContent = formatted;
        valEl.style.color = color;
        const fs = (this.fmtSettings.hero.kpiFontSize.value || 31) * this.textScale;
        valEl.style.fontSize = fs + "px";
    }

    // ─── CHART ENGINE ───

    private readonly SERIES_COLORS = ["#60a5fa", "#4ade80", "#a78bfa"];

    private computeTrendHash(): string {
        const d = this.data;
        // Captures: series count, series names, X values, Y values, X-axis type
        // Any change to data, x-axis field swap, measure add/remove triggers erase→redraw
        return d.trendSeries.map(s =>
            `${s.name}:${s.points.map(p => `${p.x instanceof Date ? p.x.getTime() : p.x}=${p.y}`).join(",")}`
        ).join("|");
    }

    private computeChartSettingsSig(): string {
        const c = this.fmtSettings.chart;
        return JSON.stringify([
            clrVal(c.globalLineColor), dropVal(c.globalLineStyle), c.globalAreaOpacity.value,
            clrVal(c.lineColor1), dropVal(c.lineStyle1), c.areaOpacity1.value,
            clrVal(c.lineColor2), dropVal(c.lineStyle2), c.areaOpacity2.value,
            clrVal(c.lineColor3), dropVal(c.lineStyle3), c.areaOpacity3.value,
            c.showXAxis.value, c.showYAxis.value, c.showXLabels.value, c.showYLabels.value,
            c.showDataPoints.value, c.dataPointRadius.value,
            clrVal(c.titleColor), c.titleFontSize.value,
        ]);
    }

    private saveChartSvg(): void {
        const wrap = this.root.querySelector(".sc-mini-chart");
        const svg = wrap?.querySelector("svg") as SVGSVGElement | null;
        if (svg && !(svg as any).dataset.erasing) {
            this._savedChartSvg = svg;
            // Use the pre-parse hash (captured BEFORE this.data was updated)
            // so the comparison in restoreOrRenderChart detects the change
            this._savedTrendHash = this._preParseTrendHash;
            console.log("[SC] saveChartSvg: saved SVG, hash(old)=" + this._savedTrendHash.slice(0, 60) + "...");
        } else {
            console.log("[SC] saveChartSvg: no SVG found to save");
        }
    }

    private restoreOrRenderChart(container: HTMLElement): void {
        const d = this.data;
        // Header — title only (last-value number removed; space given back to the chart).
        // Skip the header block entirely when there's no meaningful title so the chart
        // claims the full vertical slot.
        const titleText = d.lineChartTitle || this.resolveLabel("lineChartTitle", "");
        if (titleText) {
            const header = el("div", "sc-mini-chart-header", container);
            const title = el("span", "sc-mini-chart-title", header);
            title.textContent = titleText;
        }

        // Legend (if multi-series)
        if (d.trendSeries.length > 1) {
            this.renderLegend(container);
        }

        const chartWrap = el("div", "sc-mini-chart", container);
        const newHash = this.computeTrendHash();

        // Chart-only settings (line color/style/opacity, axes, points, title) changed:
        // cached SVG has stale visuals. Invalidate so we re-render without animation
        // (data didn't change). Skip when a legend toggle / forced re-render is pending —
        // those branches handle their own animation/state.
        const newChartSettingsSig = this.computeChartSettingsSig();
        if (newChartSettingsSig !== this._savedChartSettingsSig) {
            if (this._savedChartSvg && !this._pendingLegendToggle && !this._forceChartRerender) {
                this._savedChartSvg = null;
                this._skipChartAnimation = true;
            }
            this._savedChartSettingsSig = newChartSettingsSig;
        }

        console.log("[SC] restoreOrRenderChart: savedSvg=" + !!this._savedChartSvg +
            " hashMatch=" + (newHash === this._savedTrendHash) +
            " newHash=" + newHash.slice(0, 60) + "..." +
            " savedHash=" + this._savedTrendHash.slice(0, 60) + "...");

        const skipAnim = this._skipChartAnimation;
        this._skipChartAnimation = false;

        // On viewport change (resize): force full re-render so the chart recomputes
        // its dimensions. Skip the draw animation — rapid resize events replace the
        // chart faster than it can animate, leaving a partial line stuck mid-draw.
        if (this._forceChartRerender) {
            this._forceChartRerender = false;
            this._savedChartSvg = null;
            this._savedTrendHash = "";
            this.renderChart(chartWrap, true);      // skipAnimation = true
            this.attachResizeObserver(chartWrap);
            return;
        }

        // Per-series legend toggle — animate only the toggled series
        if (this._pendingLegendToggle) {
            const toggle = this._pendingLegendToggle;
            this._pendingLegendToggle = null;
            const anim = this.fmtSettings.chart;
            const eraseSpeed = anim.lineEraseSpeed.value || 300;
            const drawSpeed = anim.lineDrawSpeed.value || 600;

            if (toggle.action === "hide" && this._savedChartSvg) {
                const oldSvg = this._savedChartSvg;
                this._savedChartSvg = null;
                chartWrap.appendChild(oldSvg);
                const clipRect = this.findSeriesClipRect(oldSvg, toggle.name);
                const group = this.findSeriesGroup(oldSvg, toggle.name);
                if (clipRect && group && anim.enableAnimation.value) {
                    const w0 = parseFloat(clipRect.getAttribute("width") || "0");
                    this.animateClipRectWidth(clipRect, w0, 0, eraseSpeed, () => {
                        if (group.parentNode) group.parentNode.removeChild(group);
                    });
                } else if (group) {
                    group.parentNode?.removeChild(group);
                }
                this.attachResizeObserver(chartWrap);
                return;
            }

            if (toggle.action === "show") {
                this._savedChartSvg = null;
                this.renderChart(chartWrap, true);
                if (anim.enableAnimation.value) {
                    const newSvg = chartWrap.querySelector("svg") as SVGSVGElement | null;
                    const clipRect = newSvg ? this.findSeriesClipRect(newSvg, toggle.name) : null;
                    if (clipRect) {
                        const fullW = parseFloat(clipRect.getAttribute("width") || "0");
                        clipRect.setAttribute("width", "0");
                        this.animateClipRectWidth(clipRect, 0, fullW, drawSpeed, () => {});
                    }
                }
                this.attachResizeObserver(chartWrap);
                return;
            }
        }

        if (skipAnim) {
            // Panel toggle — render chart quietly, no animation
            console.log("[SC] → Skip animation (panel toggle)");
            this._savedChartSvg = null;
            this.renderChart(chartWrap, true);
        } else if (this._savedChartSvg && newHash === this._savedTrendHash) {
            // Branch 1: non-data update (settings only) — restore SVG instantly, no animation
            console.log("[SC] → Branch 1: restore SVG (no animation)");
            chartWrap.appendChild(this._savedChartSvg);
            this._savedChartSvg = null;
        } else if (this._savedChartSvg && newHash !== this._savedTrendHash) {
            // Branch 2: data changed (x-axis swap, measure change, filter, refresh) — erase → redraw
            console.log("[SC] → Branch 2: erase → redraw");
            const oldSvg = this._savedChartSvg;
            this._savedChartSvg = null;
            const anim = this.fmtSettings.chart;
            const xType = this.detectXAxisType();
            const eraseSpeed = xType === "string"
                ? (anim.barResizeSpeed.value || 400)
                : (anim.lineEraseSpeed.value || 300);
            if (anim.enableAnimation.value) {
                this._chartGeneration++;
                const gen = this._chartGeneration;
                chartWrap.appendChild(oldSvg);
                this.animateErase(oldSvg, eraseSpeed, gen, () => {
                    if (this._chartGeneration !== gen) return;
                    chartWrap.innerHTML = "";
                    this.renderChart(chartWrap);
                });
            } else {
                this.renderChart(chartWrap);
            }
        } else {
            // Branch 3: first render — draw animation plays inside renderChart
            this.renderChart(chartWrap);
        }

        this.attachResizeObserver(chartWrap);
    }

    private detectXAxisType(): "date" | "number" | "string" {
        const s = this.data.trendSeries[0];
        if (!s || s.points.length === 0) return "string";
        const x = s.points[0].x;
        if (x instanceof Date) return "date";
        if (typeof x === "number" || (typeof x === "string" && !isNaN(Number(x)) && x.length <= 4)) return "number";
        return "string";
    }

    private renderChart(chartWrap: HTMLElement, skipAnimation: boolean = false): void {
        const d = this.data;
        if (d.trendSeries.length === 0) return;

        // Chart always fills its available column — no user Chart Height control.
        // Measure parent.clientHeight − header so we get the real slot regardless of
        // whether chartWrap has settled to its flex-allocated size yet.
        chartWrap.style.height = "100%";
        const parent = chartWrap.parentElement;
        const header = parent?.querySelector(".sc-mini-chart-header") as HTMLElement | null;
        const parentH = parent ? parent.clientHeight : 0;
        const headerH = header ? header.offsetHeight : 0;
        const avail = parentH - headerH;
        const chartH: number = avail > 60 ? avail : Math.max(60, chartWrap.clientHeight || 96);

        const xType = this.detectXAxisType();
        const useBars = xType === "string" && d.trendSeries[0].points.length <= 20;

        if (useBars) {
            this.renderBarChart(chartWrap, chartH, skipAnimation);
        } else {
            this.renderLineChart(chartWrap, chartH, skipAnimation);
        }
    }

    // Priority for all three: per-series (if set) > global > hardcoded default
    private getSeriesColor(idx: number): string {
        const fc = this.fmtSettings.chart;
        const slotPicker = [fc.lineColor1, fc.lineColor2, fc.lineColor3][idx];
        const slot = slotPicker ? clrVal(slotPicker) : "";
        const global = clrVal(fc.globalLineColor);
        return slot || global || this.SERIES_COLORS[idx % 3];
    }

    private getSeriesStyle(idx: number): string {
        const fc = this.fmtSettings.chart;
        const slotDD = [fc.lineStyle1, fc.lineStyle2, fc.lineStyle3][idx];
        const slotRaw = slotDD ? dropVal(slotDD) : "";
        // "auto" sentinel = inherit from global
        const slot = slotRaw === "auto" ? "" : slotRaw;
        const global = dropVal(fc.globalLineStyle);
        return slot || global || "solid";
    }

    private getAreaOpacity(idx: number): number {
        const fc = this.fmtSettings.chart;
        const slotNum = [fc.areaOpacity1, fc.areaOpacity2, fc.areaOpacity3][idx];
        const slotVal = slotNum?.value ?? 0;
        const globalVal = fc.globalAreaOpacity?.value ?? 20;
        return (slotVal > 0 ? slotVal : globalVal) / 100;
    }

    private computeYTicks(yMin: number, yMax: number, maxTicks: number = 4): number[] {
        const range = yMax - yMin || 1;
        const rawStep = range / maxTicks;
        const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
        const norm = rawStep / mag;
        const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
        const step = nice * mag;
        const start = Math.floor(yMin / step) * step;
        const end = Math.ceil(yMax / step) * step;
        const ticks: number[] = [];
        for (let v = start; v <= end + step * 0.5; v += step) ticks.push(v);
        return ticks;
    }

    private renderLineChart(chartWrap: HTMLElement, chartH: number, skipAnimation: boolean = false): void {
        const d = this.data;
        const t = this.theme;
        const fc = this.fmtSettings.chart;
        const visibleSeries = d.trendSeries.filter(s => !this._hiddenMeasures.has(s.name));
        if (visibleSeries.length === 0) return;

        const showXAxis = fc.showXAxis.value;
        const showYAxis = fc.showYAxis.value;
        const showXLabels = fc.showXLabels.value;
        const showYLabels = fc.showYLabels.value;
        const showDots = fc.showDataPoints.value;
        const dotR = fc.dataPointRadius.value || 3;

        // viewBox width = real container width so paths/circles/text render 1:1
        // (defaults to 200 on first render before layout settles)
        const W = Math.max(200, Math.round(chartWrap.clientWidth || 200)), H = chartH;
        const padL = showYLabels ? 24 : 2;
        const padR = 4;
        const padT = 6;
        const padB = showXLabels ? 16 : 4;
        const plotW = W - padL - padR;
        const plotH = H - padT - padB;
        if (plotW <= 0 || plotH <= 0) return;

        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
        svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
        svg.style.width = "100%"; svg.style.height = "100%";

        const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
        svg.appendChild(defs);

        // Compute global Y domain across all visible series
        let allY: number[] = [];
        visibleSeries.forEach(s => s.points.forEach(p => allY.push(p.y)));
        const yMin = Math.min(0, ...allY);
        const yMax = Math.max(...allY);
        const ticks = this.computeYTicks(yMin, yMax);
        const yLo = ticks[0], yHi = ticks[ticks.length - 1];
        const yRange = yHi - yLo || 1;
        const yScale = (v: number) => padT + plotH - ((v - yLo) / yRange) * plotH;

        // Y-axis line
        if (showYAxis) {
            svg.appendChild(svgEl("line", {
                x1: String(padL), y1: String(padT), x2: String(padL), y2: String(padT + plotH),
                stroke: t.text5, "stroke-width": "0.8",
            }));
        }

        // Y-axis labels
        if (showYLabels) {
            for (const tick of ticks) {
                const txt = svgEl("text", {
                    x: String(padL - 3), y: String(yScale(tick) + 3),
                    "text-anchor": "end", "font-size": "7", fill: t.text5, "font-family": "Segoe UI",
                });
                txt.textContent = this.fmtY(0, tick);
                svg.appendChild(txt);
            }
        }

        // X-axis line
        if (showXAxis) {
            svg.appendChild(svgEl("line", {
                x1: String(padL), y1: String(padT + plotH), x2: String(W - padR), y2: String(padT + plotH),
                stroke: t.text5, "stroke-width": "0.8",
            }));
        }

        // Render each visible series inside a content group (for hover dimming)
        const refPts = visibleSeries[0].points;
        const xScale = (i: number) => padL + (refPts.length > 1 ? (i / (refPts.length - 1)) * plotW : plotW / 2);

        const chartContent = document.createElementNS("http://www.w3.org/2000/svg", "g");
        chartContent.setAttribute("class", "sc-chart-content");
        chartContent.style.transition = "opacity 0.15s";

        visibleSeries.forEach((series, si) => {
            const origIdx = d.trendSeries.indexOf(series);
            const fc = this.fmtSettings.chart;
            const followGlow = [fc.followGlowColor1, fc.followGlowColor2, fc.followGlowColor3][origIdx]?.value === true;
            const color = followGlow ? "currentColor" : this.getSeriesColor(origIdx);
            const style = this.getSeriesStyle(origIdx);
            const opacity = this.getAreaOpacity(origIdx);

            const coords = series.points.map((p, i) => ({ x: xScale(i), y: yScale(p.y) }));
            if (coords.length === 0) return;

            // Per-series clip-path — enables individual erase/draw animation on legend toggle
            const sClipId = `sc-s-clip-${origIdx}`;
            const sClip = document.createElementNS("http://www.w3.org/2000/svg", "clipPath");
            sClip.setAttribute("id", sClipId);
            const sClipRect = svgEl("rect", {
                x: String(padL), y: String(padT),
                width: String(plotW), height: String(plotH),
                "data-series-clip": series.name,
            }) as SVGRectElement;
            sClip.appendChild(sClipRect);
            defs.appendChild(sClip);

            const seriesGroup = document.createElementNS("http://www.w3.org/2000/svg", "g");
            seriesGroup.setAttribute("class", followGlow ? "sc-series sc-follows-glow" : "sc-series");
            seriesGroup.setAttribute("data-series", series.name);
            seriesGroup.setAttribute("clip-path", `url(#${sClipId})`);

            // Gradient for area fill
            if (opacity > 0) {
                const gradId = `sc-grad-${origIdx}`;
                const grad = document.createElementNS("http://www.w3.org/2000/svg", "linearGradient");
                grad.setAttribute("id", gradId);
                grad.setAttribute("x1", "0"); grad.setAttribute("y1", "0");
                grad.setAttribute("x2", "0"); grad.setAttribute("y2", "1");
                grad.appendChild(svgEl("stop", { offset: "0%", "stop-color": color, "stop-opacity": String(opacity) }));
                grad.appendChild(svgEl("stop", { offset: "100%", "stop-color": color, "stop-opacity": "0" }));
                defs.appendChild(grad);

                let areaD = `M ${coords[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
                for (let ci = 1; ci < coords.length; ci++) {
                    const pp = coords[ci - 1], cc = coords[ci], cpx = (cc.x - pp.x) / 2.6;
                    areaD += ` C ${(pp.x + cpx).toFixed(1)} ${pp.y.toFixed(1)} ${(cc.x - cpx).toFixed(1)} ${cc.y.toFixed(1)} ${cc.x.toFixed(1)} ${cc.y.toFixed(1)}`;
                }
                areaD += ` L ${coords[coords.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;
                seriesGroup.appendChild(svgEl("path", { d: areaD, fill: `url(#${gradId})` }));
            }

            // Line (cubic bezier)
            let lineD = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
            for (let ci = 1; ci < coords.length; ci++) {
                const pp = coords[ci - 1], cc = coords[ci], cpx = (cc.x - pp.x) / 2.6;
                lineD += ` C ${(pp.x + cpx).toFixed(1)} ${pp.y.toFixed(1)} ${(cc.x - cpx).toFixed(1)} ${cc.y.toFixed(1)} ${cc.x.toFixed(1)} ${cc.y.toFixed(1)}`;
            }
            const dashArr = style === "dashed" ? "6,4" : style === "dotted" ? "2,2" : "";

            // Halo — fat low-opacity path behind the sharp line (glow baked into stroke, not clipped by container)
            const haloEl = svgEl("path", {
                d: lineD, fill: "none", stroke: color,
                "stroke-width": "10", "stroke-opacity": "0.18",
                "stroke-linecap": "round", "stroke-linejoin": "round",
            });
            // DEBUG — remove before AppSource submission
            console.log("[SC halo] fill=", haloEl.getAttribute("fill"),
                "| stroke=", haloEl.getAttribute("stroke"),
                "| stroke-opacity=", haloEl.getAttribute("stroke-opacity"),
                "| outerHTML=", haloEl.outerHTML);
            seriesGroup.appendChild(haloEl);

            const lineAttrs: Record<string, string> = {
                d: lineD, fill: "none", stroke: color,
                "stroke-width": "1.6", "stroke-linecap": "round", "stroke-linejoin": "round",
            };
            if (dashArr) lineAttrs["stroke-dasharray"] = dashArr;
            seriesGroup.appendChild(svgEl("path", lineAttrs));

            // Data point dots
            if (showDots) {
                coords.forEach((c, i) => {
                    const circle = svgEl("circle", {
                        cx: String(c.x), cy: String(c.y), r: String(dotR),
                        fill: color, stroke: t.card, "stroke-width": "1.5",
                    });
                    seriesGroup.appendChild(circle);
                });
            }

            // Endpoint glow (last point, first series only or all)
            if (si === 0) {
                const last = coords[coords.length - 1];
                seriesGroup.appendChild(svgEl("circle", { cx: String(last.x), cy: String(last.y), r: "5", fill: color, "fill-opacity": "0.15" }));
                seriesGroup.appendChild(svgEl("circle", { cx: String(last.x), cy: String(last.y), r: "3", fill: color }));
                seriesGroup.appendChild(svgEl("circle", { cx: String(last.x), cy: String(last.y), r: "1.5", fill: "#fff" }));
            }

            chartContent.appendChild(seriesGroup);
        });

        svg.appendChild(chartContent);

        // ── Hover: crosshair line + highlight dots + tooltip (all series at once) ──
        // Build per-index coords for all visible series
        const allSeriesCoords: { x: number; y: number; color: string; name: string; value: number }[][] = [];
        visibleSeries.forEach((series, si) => {
            const origIdx = d.trendSeries.indexOf(series);
            const color = this.getSeriesColor(origIdx);
            allSeriesCoords.push(series.points.map((p, i) => ({
                x: xScale(i), y: yScale(p.y), color, name: series.name, value: p.y,
            })));
        });

        // Create crosshair line (hidden initially)
        const crosshair = svgEl("line", {
            x1: "0", y1: String(padT), x2: "0", y2: String(padT + plotH),
            stroke: t.text5, "stroke-width": "0.8", "stroke-dasharray": "3,3",
            "pointer-events": "none", opacity: "0",
        });
        svg.appendChild(crosshair);

        // Create horizontal guide lines (one per series, hidden initially)
        const hoverGuides: SVGLineElement[] = [];
        allSeriesCoords.forEach(sc => {
            const guide = svgEl("line", {
                x1: String(padL), y1: "0", x2: "0", y2: "0",
                stroke: sc[0]?.color || t.blueLight, "stroke-width": "0.8", "stroke-dasharray": "3,3",
                "pointer-events": "none", opacity: "0",
            }) as SVGLineElement;
            svg.appendChild(guide);
            hoverGuides.push(guide);
        });

        // Create highlight markers (3-layer glow: halo + solid + white center), one per series
        const hoverDots: SVGGElement[] = [];
        allSeriesCoords.forEach(sc => {
            const color = sc[0]?.color || t.blueLight;
            const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
            g.setAttribute("pointer-events", "none");
            g.setAttribute("opacity", "0");
            const halo = svgEl("circle", { cx: "0", cy: "0", r: "6", fill: color, "fill-opacity": "0.2" });
            const solid = svgEl("circle", { cx: "0", cy: "0", r: "3.5", fill: color, stroke: t.card, "stroke-width": "1.2" });
            const inner = svgEl("circle", { cx: "0", cy: "0", r: "1.4", fill: "#fff" });
            g.appendChild(halo); g.appendChild(solid); g.appendChild(inner);
            svg.appendChild(g);
            hoverDots.push(g as SVGGElement);
        });

        // Single overlay rect for mouse tracking
        const overlay = svgEl("rect", {
            x: String(padL), y: String(padT), width: String(plotW), height: String(plotH),
            fill: "transparent", "pointer-events": "all",
        });

        let hoverTimer = 0;
        let hoveredIdx = -1;

        // Dim only line + area paths; keep dots/markers/endpoint glow at full opacity
        const dimPathsOnly = (dim: boolean) => {
            chartContent.querySelectorAll("path").forEach(p => {
                (p as SVGPathElement).style.opacity = dim ? "0.35" : "1";
            });
        };

        // Shared highlight render — used by hover, click-select, and restore-on-mouseleave
        const paintHighlightAt = (idx: number) => {
            const snapX = xScale(idx);
            crosshair.setAttribute("x1", String(snapX));
            crosshair.setAttribute("x2", String(snapX));
            crosshair.setAttribute("opacity", "1");
            dimPathsOnly(true);
            allSeriesCoords.forEach((sc, si) => {
                if (idx < sc.length) {
                    const pt = sc[idx];
                    const g = hoverDots[si];
                    g.setAttribute("transform", `translate(${pt.x}, ${pt.y})`);
                    const kids = g.children;
                    if (kids[0]) (kids[0] as SVGCircleElement).setAttribute("fill", pt.color);
                    if (kids[1]) (kids[1] as SVGCircleElement).setAttribute("fill", pt.color);
                    g.setAttribute("opacity", "1");
                    hoverGuides[si].setAttribute("x1", String(padL));
                    hoverGuides[si].setAttribute("y1", String(pt.y));
                    hoverGuides[si].setAttribute("x2", String(pt.x));
                    hoverGuides[si].setAttribute("y2", String(pt.y));
                    hoverGuides[si].setAttribute("stroke", pt.color);
                    hoverGuides[si].setAttribute("opacity", "0.5");
                }
            });
        };
        const clearHighlight = () => {
            crosshair.setAttribute("opacity", "0");
            hoverDots.forEach(d => d.setAttribute("opacity", "0"));
            hoverGuides.forEach(g => g.setAttribute("opacity", "0"));
            dimPathsOnly(false);
        };
        const xEquals = (a: string | number | Date, b: string | number | Date | null) => {
            if (b == null) return false;
            if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
            return !(a instanceof Date) && !(b instanceof Date) && a === b;
        };

        // Restore selected-point highlight on re-render (e.g. after legend toggle, resize)
        let selectedIdx = -1;
        if (this._selectedFilter === "xaxis") {
            for (let i = 0; i < refPts.length; i++) {
                if (xEquals(refPts[i].x, this._selectedXValue)) { selectedIdx = i; break; }
            }
            if (selectedIdx >= 0) paintHighlightAt(selectedIdx);
        }

        // Click → toggle selection by x-axis value (applies cross-filter + persistent highlight)
        overlay.addEventListener("click", () => {
            if (hoveredIdx < 0 || hoveredIdx >= refPts.length) return;
            const xVal = refPts[hoveredIdx].x;
            if (selectedIdx === hoveredIdx) {
                // Clicking selected point again → deselect
                selectedIdx = -1;
                this.clearCrossFilter();
                clearHighlight();
            } else {
                selectedIdx = hoveredIdx;
                this.applyCrossFilter(this._xAxisTarget, [this.xValueToFilter(xVal)]);
                this._selectedFilter = "xaxis";
                this._selectedXValue = xVal;
                paintHighlightAt(selectedIdx);
            }
        });

        // Right-click → drillthrough on x-axis value
        overlay.addEventListener("contextmenu", (e: Event) => {
            const me = e as MouseEvent;
            e.preventDefault();
            if (hoveredIdx >= 0 && hoveredIdx < refPts.length) {
                const sid = refPts[hoveredIdx].selectionId;
                if (sid) {
                    this.selectionManager.showContextMenu(sid, { x: me.clientX, y: me.clientY });
                }
            }
        });

        overlay.addEventListener("mousemove", (e: Event) => {
            const me = e as MouseEvent;
            const svgRect = svg.getBoundingClientRect();
            const scaleX = W / svgRect.width;
            const mouseX = (me.clientX - svgRect.left) * scaleX;

            // Find nearest x-index
            let nearestIdx = 0;
            let nearestDist = Infinity;
            for (let i = 0; i < refPts.length; i++) {
                const dist = Math.abs(xScale(i) - mouseX);
                if (dist < nearestDist) { nearestDist = dist; nearestIdx = i; }
            }

            hoveredIdx = nearestIdx;
            const snapX = xScale(nearestIdx);
            crosshair.setAttribute("x1", String(snapX));
            crosshair.setAttribute("x2", String(snapX));
            crosshair.setAttribute("opacity", "1");
            dimPathsOnly(true);

            // Update hover markers + build tooltip items
            const tooltipItems: VisualTooltipDataItem[] = [];
            allSeriesCoords.forEach((sc, si) => {
                if (nearestIdx < sc.length) {
                    const pt = sc[nearestIdx];
                    const g = hoverDots[si];
                    g.setAttribute("transform", `translate(${pt.x}, ${pt.y})`);
                    const kids = g.children;
                    if (kids[0]) (kids[0] as SVGCircleElement).setAttribute("fill", pt.color);
                    if (kids[1]) (kids[1] as SVGCircleElement).setAttribute("fill", pt.color);
                    g.setAttribute("opacity", "1");
                    hoverGuides[si].setAttribute("x1", String(padL));
                    hoverGuides[si].setAttribute("y1", String(pt.y));
                    hoverGuides[si].setAttribute("x2", String(pt.x));
                    hoverGuides[si].setAttribute("y2", String(pt.y));
                    hoverGuides[si].setAttribute("stroke", pt.color);
                    hoverGuides[si].setAttribute("opacity", "0.5");
                    tooltipItems.push({ displayName: pt.name, value: this.fmtY(si, pt.value) });
                }
            });

            // Add x-label to tooltip using PBI-aware axis formatting
            const xPt = refPts[nearestIdx];
            const xLabel = this.fmtX(xPt.x);
            tooltipItems.unshift({ displayName: "Date", value: xLabel });

            // Throttle tooltip
            if (hoverTimer) clearTimeout(hoverTimer);
            hoverTimer = window.setTimeout(() => {
                this.tooltipService.show({
                    dataItems: tooltipItems,
                    identities: [],
                    coordinates: [me.clientX, me.clientY],
                    isTouchEvent: false,
                });
            }, 30) as any;
        });

        overlay.addEventListener("mouseleave", () => {
            if (hoverTimer) clearTimeout(hoverTimer);
            this.tooltipService.hide({ immediately: true, isTouchEvent: false });
            if (selectedIdx >= 0) {
                // Keep selection highlight visible after mouse leaves
                paintHighlightAt(selectedIdx);
            } else {
                clearHighlight();
            }
        });

        svg.appendChild(overlay);

        // X-axis labels
        if (showXLabels) {
            const maxLabels = 6;
            const step = Math.max(1, Math.ceil(refPts.length / maxLabels));
            for (let i = 0; i < refPts.length; i += step) {
                const p = refPts[i];
                const xStr = this.fmtX(p.x);
                svg.appendChild(svgEl("text", {
                    x: String(xScale(i)), y: String(H - 3),
                    "text-anchor": "middle", "font-size": "7", fill: t.text5, "font-family": "Segoe UI",
                }));
                (svg.lastChild as SVGTextElement).textContent = xStr.length > 8 ? xStr.slice(0, 7) + ".." : xStr;
            }
        }

        // Draw animation clip-path
        const anim = this.fmtSettings.chart;
        if (anim.enableAnimation.value && !skipAnimation) {
            this._chartGeneration++;
            const gen = this._chartGeneration;
            const clipId = "sc-draw-clip";
            const clip = document.createElementNS("http://www.w3.org/2000/svg", "clipPath");
            clip.setAttribute("id", clipId);
            const clipRect = svgEl("rect", { x: "0", y: "0", width: "0", height: String(H) }) as SVGRectElement;
            clip.appendChild(clipRect);
            defs.appendChild(clip);

            const content = document.createElementNS("http://www.w3.org/2000/svg", "g");
            while (svg.childNodes.length > 1) {
                const child = svg.childNodes[1];
                if (child !== defs) content.appendChild(child);
                else break;
            }
            // Move remaining non-defs children
            const remaining = Array.from(svg.childNodes).filter(n => n !== defs);
            remaining.forEach(n => content.appendChild(n));
            content.setAttribute("clip-path", `url(#${clipId})`);
            svg.appendChild(content);

            const dur = anim.lineDrawSpeed.value || 600;
            const start = performance.now();
            const tick = (now: number) => {
                if (this._chartGeneration !== gen) return;
                const p = Math.min((now - start) / dur, 1);
                const w = Math.max(0, W * (1 - Math.pow(1 - p, 3)));
                clipRect.setAttribute("width", String(w));
                if (p < 1) requestAnimationFrame(tick);
                else clipRect.setAttribute("width", String(Math.max(0, W))); // keep clip-path for erase to reuse
            };
            requestAnimationFrame(tick);
        }

        chartWrap.appendChild(svg);

        // DEBUG — filter-chain check. Remove before AppSource submission.
        let el: Element | null = svg;
        const chain: string[] = [];
        while (el) {
            const f = (el as HTMLElement).style?.filter || "";
            const cf = window.getComputedStyle(el as HTMLElement).filter;
            if (cf && cf !== "none") chain.push(`<${el.tagName} class="${el.className}"> filter: ${cf}`);
            el = el.parentElement;
        }
        console.log("[SC filter-chain]", chain.length ? chain.join(" → ") : "none");
    }

    private renderBarChart(chartWrap: HTMLElement, chartH: number, skipAnimation: boolean = false): void {
        const d = this.data;
        const t = this.theme;
        const fc = this.fmtSettings.chart;
        const visibleSeries = d.trendSeries.filter(s => !this._hiddenMeasures.has(s.name));
        if (visibleSeries.length === 0) return;

        const showXLabels = fc.showXLabels.value;
        const showYLabels = fc.showYLabels.value;

        // viewBox width = real container width so paths/circles/text render 1:1
        // (defaults to 200 on first render before layout settles)
        const W = Math.max(200, Math.round(chartWrap.clientWidth || 200)), H = chartH;
        const padL = showYLabels ? 30 : 4;
        const padR = 6;
        const padT = 8;
        const padB = showXLabels ? 22 : 6;
        const plotW = W - padL - padR;
        const plotH = H - padT - padB;
        if (plotW <= 0 || plotH <= 0) return;

        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
        svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
        svg.style.width = "100%"; svg.style.height = "100%";

        const refPts = visibleSeries[0].points;
        const numGroups = refPts.length;
        if (numGroups === 0) return;
        const groupW = plotW / numGroups;
        const barPad = 2;
        const numBars = visibleSeries.length;
        const barW = Math.max(2, (groupW - barPad * 2) / numBars);

        // Y domain
        let yMax = 0;
        visibleSeries.forEach(s => s.points.forEach(p => { if (p.y > yMax) yMax = p.y; }));
        if (yMax === 0) yMax = 1;
        const yScale = (v: number) => padT + plotH - (v / yMax) * plotH;

        // Clip-path + content group (for erase animation)
        const barDefs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
        const barClip = document.createElementNS("http://www.w3.org/2000/svg", "clipPath");
        barClip.setAttribute("id", "sc-draw-clip");
        const barClipRect = svgEl("rect", { x: "0", y: "0", width: String(W), height: String(H) }) as SVGRectElement;
        barClip.appendChild(barClipRect);
        barDefs.appendChild(barClip);
        svg.appendChild(barDefs);

        const barContent = document.createElementNS("http://www.w3.org/2000/svg", "g");
        barContent.setAttribute("clip-path", "url(#sc-draw-clip)");

        // Grid
        const ticks = this.computeYTicks(0, yMax);
        for (const tick of ticks) {
            barContent.appendChild(svgEl("line", {
                x1: String(padL), y1: String(yScale(tick)), x2: String(W - padR), y2: String(yScale(tick)),
                stroke: t.border, "stroke-width": "0.5", "stroke-dasharray": "3,3",
            }));
        }

        // Y labels
        if (showYLabels) {
            for (const tick of ticks) {
                const txt = svgEl("text", {
                    x: String(padL - 3), y: String(yScale(tick) + 3),
                    "text-anchor": "end", "font-size": "7", fill: t.text5, "font-family": "Segoe UI",
                });
                txt.textContent = this.fmtY(0, tick);
                barContent.appendChild(txt);
            }
        }

        // Bars + hover
        const barEls: { rect: SVGRectElement; targetH: number }[] = [];
        visibleSeries.forEach((series, si) => {
            const origIdx = d.trendSeries.indexOf(series);
            const color = this.getSeriesColor(origIdx);
            series.points.forEach((p, pi) => {
                if (p.y <= 0) return;
                const barH = (p.y / yMax) * plotH;
                const x = padL + pi * groupW + barPad + si * barW;
                const rect = svgEl("rect", {
                    x: String(x), y: String(padT + plotH), width: String(Math.max(1, barW - 1)),
                    height: "0", fill: color, rx: "1",
                }) as SVGRectElement;
                barEls.push({ rect, targetH: barH });

                rect.addEventListener("mouseover", (e: Event) => {
                    const me = e as MouseEvent;
                    rect.setAttribute("opacity", "0.8");
                    this.tooltipService.show({
                        dataItems: [{ displayName: series.name, value: this.fmtY(si, p.y) }],
                        identities: [],
                        coordinates: [me.clientX, me.clientY],
                        isTouchEvent: false,
                    });
                });
                rect.addEventListener("mouseleave", () => {
                    rect.setAttribute("opacity", "1");
                    this.tooltipService.hide({ immediately: true, isTouchEvent: false });
                });
                // Click → cross-filter by x-axis value ONLY (ignore tableCategory)
                rect.addEventListener("click", () => {
                    const xVal = p.x;
                    if (this._selectedFilter === "xaxis" && this._selectedXValue === xVal) {
                        this.clearCrossFilter();
                    } else {
                        this.applyCrossFilter(this._xAxisTarget, [this.xValueToFilter(xVal)]);
                        this._selectedFilter = "xaxis";
                        this._selectedXValue = xVal;
                    }
                });
                // Right-click → drillthrough
                rect.addEventListener("contextmenu", (e: Event) => {
                    const me = e as MouseEvent;
                    e.preventDefault();
                    e.stopPropagation();
                    if (p.selectionId) {
                        this.selectionManager.showContextMenu(p.selectionId, { x: me.clientX, y: me.clientY });
                    }
                });
                barContent.appendChild(rect);
            });
        });

        // X labels
        if (showXLabels) {
            const maxLabels = Math.floor(plotW / 25);
            const step = Math.max(1, Math.ceil(numGroups / maxLabels));
            refPts.forEach((p, i) => {
                if (i % step !== 0) return;
                const label = this.fmtX(p.x);
                const txt = svgEl("text", {
                    x: String(padL + i * groupW + groupW / 2), y: String(H - 3),
                    "text-anchor": "middle", "font-size": "6.5", fill: t.text5, "font-family": "Segoe UI",
                });
                txt.textContent = label.length > 8 ? label.slice(0, 7) + ".." : label;
                barContent.appendChild(txt);
            });
        }

        svg.appendChild(barContent);
        chartWrap.appendChild(svg);

        // Bar grow animation
        const anim = this.fmtSettings.chart;
        if (anim.enableAnimation.value && !skipAnimation) {
            this._chartGeneration++;
            const gen = this._chartGeneration;
            const dur = anim.barResizeSpeed.value || 400;
            const start = performance.now();
            const tick = (now: number) => {
                if (this._chartGeneration !== gen) return;
                const p = Math.min((now - start) / dur, 1);
                const ep = 1 - Math.pow(1 - p, 3);
                barEls.forEach(b => {
                    b.rect.setAttribute("height", String(b.targetH * ep));
                    b.rect.setAttribute("y", String(padT + plotH - b.targetH * ep));
                });
                if (p < 1) requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
        } else {
            barEls.forEach(b => {
                b.rect.setAttribute("height", String(b.targetH));
                b.rect.setAttribute("y", String(padT + plotH - b.targetH));
            });
        }
    }

    private findSeriesGroup(svg: SVGSVGElement, name: string): SVGGElement | null {
        const groups = svg.querySelectorAll("g.sc-series");
        for (const g of Array.from(groups)) {
            if (g.getAttribute("data-series") === name) return g as SVGGElement;
        }
        return null;
    }

    private findSeriesClipRect(svg: SVGSVGElement, name: string): SVGRectElement | null {
        const rects = svg.querySelectorAll("rect[data-series-clip]");
        for (const r of Array.from(rects)) {
            if (r.getAttribute("data-series-clip") === name) return r as SVGRectElement;
        }
        return null;
    }

    private animateClipRectWidth(rect: SVGRectElement, from: number, to: number, dur: number, onDone: () => void): void {
        const start = performance.now();
        const ease = (t: number) => 1 - Math.pow(1 - t, 3);
        const tick = (now: number) => {
            const p = Math.min((now - start) / dur, 1);
            const w = Math.max(0, from + (to - from) * ease(p));
            rect.setAttribute("width", w.toFixed(1));
            if (p < 1) requestAnimationFrame(tick);
            else { rect.setAttribute("width", String(Math.max(0, to))); onDone(); }
        };
        requestAnimationFrame(tick);
    }

    private animateErase(svg: SVGSVGElement, durationMs: number, gen: number, onDone: () => void): void {
        const isCurrent = () => this._chartGeneration === gen;
        (svg as any).dataset.erasing = "1";

        // Find the clip-path rect (created during draw animation or bar chart setup)
        const clipRect = svg.querySelector("clipPath rect") as SVGRectElement | null;
        if (!clipRect) {
            // No clip-path — quick opacity fallback
            svg.style.transition = "opacity 200ms ease";
            svg.style.opacity = "0";
            setTimeout(() => {
                if (isCurrent() && svg.parentNode) { svg.parentNode.removeChild(svg); onDone(); }
            }, 220);
            return;
        }

        // Read CURRENT clip rect dimensions (handles mid-draw interrupt — starts from wherever draw got to)
        const isBar = svg.querySelector("rect[rx]") != null;
        const currentW = parseFloat(clipRect.getAttribute("width") || "0");
        const currentH = parseFloat(clipRect.getAttribute("height") || "0");
        const duration = Math.max(100, durationMs);
        const start = performance.now();
        const easeIn = (t: number) => t * t;

        const step = (now: number) => {
            if (!isCurrent()) { delete (svg as any).dataset.erasing; return; }
            const t = Math.min(1, (now - start) / duration);
            const remaining = 1 - easeIn(t);

            if (isBar) {
                // Bars: shrink height from top (bars disappear upward)
                const h = Math.max(0, currentH * remaining);
                clipRect.setAttribute("height", String(h));
                clipRect.setAttribute("transform", `translate(0, ${currentH - h})`);
            } else {
                // Lines: shrink width from right (line erases right to left)
                clipRect.setAttribute("width", String(Math.max(0, currentW * remaining)));
            }

            if (t < 1) {
                requestAnimationFrame(step);
            } else {
                delete (svg as any).dataset.erasing;
                if (svg.parentNode) svg.parentNode.removeChild(svg);
                onDone();
            }
        };
        requestAnimationFrame(step);

        // Safety timeout
        setTimeout(() => {
            if (!isCurrent()) return;
            delete (svg as any).dataset.erasing;
            if (svg.parentNode) svg.parentNode.removeChild(svg);
            onDone();
        }, duration + 200);
    }

    private renderLegend(container: HTMLElement): void {
        const d = this.data;
        const legend = el("div", "sc-chart-legend", container);
        d.trendSeries.forEach((series, i) => {
            const color = this.getSeriesColor(i);
            const item = el("div", "sc-chart-legend-item", legend);
            if (this._hiddenMeasures.has(series.name)) item.style.opacity = "0.35";
            const dot = el("span", "sc-chart-legend-dot", item);
            dot.style.backgroundColor = color;
            const lbl = el("span", "", item);
            lbl.textContent = series.name;
            lbl.style.fontSize = (8.5 * this.textScale) + "px";
            item.style.cursor = "pointer";
            item.addEventListener("click", () => {
                const visible = d.trendSeries.filter(s => !this._hiddenMeasures.has(s.name)).length;
                if (this._hiddenMeasures.has(series.name)) {
                    this._hiddenMeasures.delete(series.name);
                    this._pendingLegendToggle = { name: series.name, action: "show" };
                } else if (visible > 1) {
                    this._hiddenMeasures.add(series.name);
                    this._pendingLegendToggle = { name: series.name, action: "hide" };
                } else {
                    return;
                }
                this.renderCard();
            });
        });
    }

    private attachResizeObserver(chartWrap: HTMLElement): void {
        if (this._resizeObserver) this._resizeObserver.disconnect();
        let lastW = chartWrap.clientWidth;
        let timer = 0;
        this._resizeObserver = new ResizeObserver(() => {
            if (timer) clearTimeout(timer);
            timer = window.setTimeout(() => {
                const newW = chartWrap.clientWidth;
                if (Math.abs(newW - lastW) > 10) {
                    lastW = newW;
                    chartWrap.innerHTML = "";
                    this.renderChart(chartWrap, true);   // skipAnimation on resize settle
                }
            }, 200) as any;
        });
        this._resizeObserver.observe(chartWrap);
    }

    // ─── PROGRESS BAR ───
    private renderProgressBar(content: HTMLElement): void {
        const d = this.data;
        const t = this.theme;
        const fmt = this.fmtSettings;
        const barClr = clrVal(fmt.progress.barColor);
        const tgtClr = clrVal(fmt.progress.markerColor);

        const wrap = el("div", "sc-progress", content);

        const header = el("div", "sc-prog-header", wrap);
        const label = el("span", "sc-prog-label", header);
        label.textContent = d.targetLabel || this.resolveLabel("targetLabel", "Progress");

        const pctSpan = el("span", "sc-prog-pct", header);
        const pct = d.targetGoal && d.targetGoal > 0
            ? Math.round(((d.targetValue || 0) / d.targetGoal) * 100)
            : 0;
        pctSpan.innerHTML = `<span class="val">${pct}%</span> <span class="of">of ${escapeHtml(this.formats.targetGoal(d.targetGoal ?? 0))}</span>`;

        const track = el("div", "sc-prog-track", wrap);
        const fillEl = el("div", "sc-prog-fill", track);
        fillEl.style.width = `${clamp(pct, 0, 100)}%`;
        if (barClr) {
            fillEl.style.background = `linear-gradient(90deg, ${barClr}88, ${barClr})`;
        }

        // Target marker at 80%
        if (d.targetGoal && d.targetGoal > 0) {
            const targetPct = 80;
            const marker = el("div", "sc-prog-target", track);
            marker.style.left = `${targetPct}%`;
            if (tgtClr) marker.style.background = tgtClr;

            const lbl = el("div", "sc-prog-target-lbl", track);
            lbl.style.left = `${targetPct}%`;
            lbl.textContent = `${targetPct}% target`;
            if (tgtClr) lbl.style.color = tgtClr;
        }
    }

    // ─── TABLE ───
    private renderTable(content: HTMLElement): void {
        const d = this.data;
        const t = this.theme;
        const table = el("div", "sc-table", content);

        // Header row with real field names + per-column format settings
        const hasIcon = d.tableRows.some(r => r.icon);
        const thFmt = this.fmtSettings.table;
        const globalFs = thFmt.headerFontSize.value || 9;
        const globalColor = clrVal(thFmt.headerTextColor);
        const globalBg = clrVal(thFmt.headerBgColor);

        const thead = el("div", "sc-trow sc-trow-header", table);
        if (globalBg) thead.style.background = globalBg;

        let hdrColIdx = 0;

        if (hasIcon) {
            const iconHeader = el("span", "sc-tag sc-tag-header", thead);
            iconHeader.textContent = this.resolveLabel("tableIcons", "");
        }

        // Category column header
        const catHeader = el("div", "sc-tinfo", thead);
        const catLabel = el("div", "sc-tname sc-theader-label", catHeader);
        catLabel.textContent = this.resolveLabel("tableCategory", "Category");
        this.applyHeaderColStyle(catLabel, thead, hdrColIdx, globalFs, globalColor, globalBg);
        hdrColIdx++;

        // Value column headers
        if (d.tableRows[0]?.values.length > 0) {
            for (const v of d.tableRows[0].values) {
                const valHeader = el("span", "sc-tval sc-theader-label", thead);
                valHeader.textContent = v.label || this.resolveLabel("tableValues", "Value");
                this.applyHeaderColStyle(valHeader, thead, hdrColIdx, globalFs, globalColor, globalBg);
                hdrColIdx++;
            }
        }

        d.tableRows.forEach((row, i) => {
            const tr = el("div", `sc-trow ${i % 2 === 0 ? "sc-trow-even" : "sc-trow-odd"}`, table);

            if (row.bgColor) tr.style.background = row.bgColor;

            // Icon tag
            if (row.icon) {
                const tag = el("span", "sc-tag", tr);
                tag.textContent = row.icon;
                tag.style.background = this.getTagColor(row.icon);
            }

            // Info
            const info = el("div", "sc-tinfo", tr);
            const name = el("div", "sc-tname", info);
            name.textContent = row.category;
            if (row.textColor) name.style.color = row.textColor;

            if (row.subText) {
                const sub = el("div", "sc-tsub", info);
                sub.textContent = row.subText;
            }

            // All value columns
            row.values.forEach((v, colIdx) => {
                const valEl = el("span", "sc-tval", tr);
                valEl.textContent = this.fmtTableVal(colIdx, v.value);
            });

            // ── Click: Ctrl+click toggle, plain click replace (MultiGauge pattern) ──
            tr.style.cursor = "pointer";
            tr.addEventListener("click", (e: MouseEvent) => {
                e.stopPropagation();
                if (e.ctrlKey || e.metaKey) {
                    // Toggle: add/remove this row from selection
                    tr.classList.toggle("sc-trow-selected");
                    this.applyTableSelection(table);
                } else {
                    const alreadySelected = tr.classList.contains("sc-trow-selected");
                    table.querySelectorAll(".sc-trow-selected").forEach(r => r.classList.remove("sc-trow-selected"));
                    if (alreadySelected) {
                        // Clicking the currently selected row → deselect
                        this.clearCrossFilter();
                        table.querySelectorAll(".sc-trow-dimmed").forEach(r => r.classList.remove("sc-trow-dimmed"));
                    } else {
                        tr.classList.add("sc-trow-selected");
                        this.applyCrossFilter(this._tableCatTarget, [row.category]);
                        this._selectedFilter = "table";
                        this.dimNonSelectedRows(table);
                    }
                }
            });

            // ── Right-click: drillthrough context menu ──
            tr.addEventListener("contextmenu", (e: MouseEvent) => {
                e.preventDefault();
                e.stopPropagation();
                this.selectionManager.showContextMenu(
                    row.selectionId,
                    { x: e.clientX, y: e.clientY }
                );
            });

            // ── Hover: visual feedback + throttled tooltip ──
            tr.addEventListener("mouseenter", () => tr.classList.add("sc-trow-hover"));
            tr.addEventListener("mouseleave", () => {
                tr.classList.remove("sc-trow-hover");
                this.tooltipService.hide({ immediately: true, isTouchEvent: false });
            });

            let ttTimer = 0;
            tr.addEventListener("mousemove", (e: MouseEvent) => {
                if (ttTimer) return;
                ttTimer = window.setTimeout(() => { ttTimer = 0; }, 50) as any;
                const items: VisualTooltipDataItem[] = [
                    { displayName: row.category, value: "" },
                ];
                row.values.forEach((v, colIdx) => {
                    items.push({
                        displayName: v.label,
                        value: this.fmtTableVal(colIdx, v.value),
                    });
                });
                this.tooltipService.show({
                    dataItems: items,
                    identities: [row.selectionId],
                    coordinates: [e.clientX, e.clientY],
                    isTouchEvent: false,
                });
            });
        });

        // Click on table background → clear selection
        table.addEventListener("click", (e: MouseEvent) => {
            if (e.target === table) {
                table.querySelectorAll(".sc-trow-selected").forEach(r => r.classList.remove("sc-trow-selected"));
                this.clearCrossFilter();
                this.clearTableDimming(table);
            }
        });
    }

    // ── Table selection helpers ──
    private applyTableSelection(table: HTMLElement): void {
        const selected = table.querySelectorAll(".sc-trow-selected");
        if (selected.length === 0) {
            this.clearCrossFilter();
            this.clearTableDimming(table);
        } else {
            const categories: string[] = [];
            selected.forEach(r => {
                const idx = Array.from(table.children).indexOf(r);
                if (idx >= 0 && idx < this.data.tableRows.length) {
                    categories.push(this.data.tableRows[idx].category);
                }
            });
            this.applyCrossFilter(this._tableCatTarget, categories);
            this._selectedFilter = "table";
            this.dimNonSelectedRows(table);
        }
    }

    private dimNonSelectedRows(table: HTMLElement): void {
        const hasSelected = table.querySelector(".sc-trow-selected") != null;
        table.querySelectorAll(".sc-trow").forEach(r => {
            (r as HTMLElement).classList.toggle("sc-trow-dimmed", hasSelected && !r.classList.contains("sc-trow-selected"));
        });
    }

    private clearTableDimming(table: HTMLElement): void {
        table.querySelectorAll(".sc-trow-dimmed").forEach(r => r.classList.remove("sc-trow-dimmed"));
    }

    // ─── INDEPENDENT CROSS-FILTER (tableCategory vs lineChartXAxis) ───
    // Cross-join categorical creates composite identities — selectionManager.select would
    // filter external visuals by BOTH fields at once. applyJsonFilter scopes to one column.
    private refreshFilterTargets(): void {
        this._tableCatTarget = null;
        this._xAxisTarget = null;
        // Table category is in mapping 0 (main data)
        const mainCats = this._currentDataView?.categorical?.categories;
        if (mainCats) {
            for (const c of mainCats) {
                const qn = c.source.queryName;
                if (!qn) continue;
                const dot = qn.lastIndexOf(".");
                const tgt = dot > 0 ? { table: qn.slice(0, dot), column: qn.slice(dot + 1) } : { table: "", column: qn };
                if (c.source.roles?.["tableCategory"]) this._tableCatTarget = tgt;
            }
        }
        // x-axis — also in the single mapping's categories
        const allCats = this._currentDataView?.categorical?.categories;
        if (allCats) {
            for (const c of allCats) {
                const qn = c.source.queryName;
                if (!qn) continue;
                const dot = qn.lastIndexOf(".");
                const tgt = dot > 0 ? { table: qn.slice(0, dot), column: qn.slice(dot + 1) } : { table: "", column: qn };
                if (c.source.roles?.["lineChartXAxis"]) this._xAxisTarget = tgt;
            }
        }
    }

    private applyCrossFilter(target: { table: string; column: string } | null, values: (string | number)[]): void {
        if (!target || values.length === 0) { this.clearCrossFilter(); return; }
        const filter = {
            $schema: "http://powerbi.com/product/schema#basic",
            target,
            operator: "In",
            values,
            filterType: 1,
        };
        this.host.applyJsonFilter(filter as any, "general", "filter", 0 /* merge */);
    }

    private clearCrossFilter(): void {
        this.host.applyJsonFilter(null as any, "general", "filter", 1 /* remove */);
        this._selectedFilter = "none";
        this._selectedXValue = null;
    }

    private xValueToFilter(x: string | number | Date): string | number {
        if (x instanceof Date) return x.toISOString();
        return x as any;
    }

    // ─── FORMAT HELPERS (thread PBI column formats to display sites) ───
    // All helpers fall back to the legacy formatNumber()/String() path when no
    // formatter was resolved at parse time (e.g., preview mode, no bound measures).
    private fmtY(seriesIdx: number, v: any): string {
        const f = this.formats.lineChartYSeries[seriesIdx];
        if (f) return f(v);
        return v == null ? "" : (typeof v === "number" ? formatNumber(v) : String(v));
    }
    private fmtIndicator(idx: number, v: any): string {
        const f = this.formats.indicators[idx];
        if (f) return f(v);
        return v == null ? "" : (typeof v === "number" ? formatNumber(v) : String(v));
    }
    private fmtTableVal(colIdx: number, v: any): string {
        const f = this.formats.tableValueCols[colIdx];
        if (f) return f(v);
        return v == null ? "" : (typeof v === "number" ? formatNumber(v) : String(v));
    }
    // fmtX — axis-type-aware: dates (real or parsed-from-string) use the x-axis format,
    // else raw text. Handles the "November-2025" measure-string case.
    private fmtX(x: any): string {
        if (x == null) return "";
        if (this.formats.lineChartXAxisType === "date") {
            if (x instanceof Date) return this.formats.lineChartXAxisFmt(x);
            if (typeof x === "string") {
                const t = parseDateLikeString(x);
                if (t !== undefined) return this.formats.lineChartXAxisFmt(new Date(t));
            }
        }
        if (x instanceof Date) {
            // No format string detected but it IS a date — keep legacy "MMM yyyy" look
            const M = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
            return M[x.getMonth()] + " " + x.getFullYear();
        }
        return String(x);
    }

    // Apply per-column header style: per-column override > global > CSS default
    private applyHeaderColStyle(
        element: HTMLElement, headerRow: HTMLElement,
        colIdx: number, globalFs: number, globalColor: string, globalBg: string
    ): void {
        const th = this.fmtSettings.table;
        const slots = [
            { fs: th.headerFontSize1, color: th.headerTextColor1, bg: th.headerBgColor1 },
            { fs: th.headerFontSize2, color: th.headerTextColor2, bg: th.headerBgColor2 },
            { fs: th.headerFontSize3, color: th.headerTextColor3, bg: th.headerBgColor3 },
        ];
        const slot = colIdx < slots.length ? slots[colIdx] : null;
        // Font size: per-column (if > 0) > global
        const fs = (slot?.fs.value && slot.fs.value > 0) ? slot.fs.value : globalFs;
        element.style.fontSize = (fs * this.textScale) + "px";
        // Text color: per-column (if set) > global > CSS default
        const color = (slot ? clrVal(slot.color) : "") || globalColor;
        if (color) element.style.color = color;
        // Background: per-column (if set) > global (applied on header row already)
        const bg = slot ? clrVal(slot.bg) : "";
        if (bg) element.style.backgroundColor = bg;
    }

    private getTagColor(icon: string): string {
        const t = this.theme;
        const upper = icon.toUpperCase();
        if (upper.includes("PIPE") || upper.includes("OPEN")) return t.blue;
        if (upper.includes("CLS") || upper.includes("WON") || upper.includes("DONE")) return t.green;
        if (upper.includes("RISK") || upper.includes("ALERT")) return t.orange;
        return t.blueLight;
    }

    // ─── DETAIL PANEL (Alert/Warning) ───
    private renderDetailPanel(body: HTMLElement): void {
        const isAlert = this.activeDetailPanel === "alert";
        const d = this.data;
        const t = this.theme;
        const lines = isAlert ? d.alertLines : d.warningLines;
        const panel = el("div", `sc-alert-panel ${isAlert ? "sc-panel-alert" : "sc-panel-warning"}`, body);

        // Header
        const header = el("div", "sc-ap-header", panel);
        const back = el("button", "sc-ap-back", header);
        back.innerHTML = `${ICONS.chevronLeft} Back`;
        back.addEventListener("click", () => {
            this.activeDetailPanel = "none";
            this._skipChartAnimation = true;
            this._playBackFade = true;
            this.renderCard();
        });

        const title = el("span", `sc-ap-title ${isAlert ? "sc-ap-title-red" : "sc-ap-title-yellow"}`, header);
        title.textContent = isAlert ? "Alerts" : "Warnings";

        const count = el("span", `sc-ap-count ${isAlert ? "sc-ap-count-red" : "sc-ap-count-yellow"}`, header);
        count.textContent = String(isAlert ? d.alertCount : d.warningCount);

        // Items — split from alertText/warningText by newlines
        if (lines.length > 0) {
            for (const line of lines) {
                const row = el("div", `sc-ap-item ${isAlert ? "sc-ap-item-red" : "sc-ap-item-yellow"}`, panel);
                const rowTitle = el("div", `sc-ap-item-title ${isAlert ? "sc-ap-item-title-red" : "sc-ap-item-title-yellow"}`, row);
                rowTitle.textContent = line;
            }
        } else {
            const empty = el("div", "sc-ap-empty", panel);
            empty.textContent = `No items bound — add measures to ${isAlert ? "Alert" : "Warning"} Items field well`;
        }
    }

    // ─── GESTURE DOTS ───
    private renderGestureDots(card: HTMLElement): void {
        // Snap-scroll indicator only makes sense when there's a table to snap to.
        if (!(this.mapped.tableValues || this.mapped.tableCategory)) return;
        const bar = el("div", "sc-gesture", card);
        const dot1 = el("div", "sc-g-pill active", bar);
        dot1.setAttribute("data-dot", "0");
        const chev = el("span", "sc-g-chev", bar);
        chev.innerHTML = "&#8250;";
        const dot2 = el("div", "sc-g-pill inactive", bar);
        dot2.setAttribute("data-dot", "1");
    }

    // ─── DYNAMIC LABEL RESOLUTION ───
    // Populate dynamic dropdown items right after model creation so persisted values match
    private populateDropdownItems(dv: DataView): void {
        const s = this.fmtSettings;

        // Line chart series dropdown
        const boundMeasures: string[] = [];
        if (dv.categorical?.values) {
            (dv.categorical.values as any[]).forEach((v: any) => {
                if (v.source?.roles?.["lineChartYAxis"]) {
                    boundMeasures.push(v.source.displayName || `Series ${boundMeasures.length + 1}`);
                }
            });
        }
        const lcItems: any[] = [{ value: "all", displayName: "All Series" }];
        boundMeasures.forEach((name, i) => lcItems.push({ value: String(i), displayName: name }));
        s.chart.selectedSeries.items = lcItems;

        // Table header column dropdown
        const headerColumns: string[] = [];
        if (dv.categorical?.categories) {
            (dv.categorical.categories as any[]).forEach((c: any) => {
                if (c.source?.roles?.["tableCategory"]) headerColumns.push(c.source.displayName || "Category");
            });
        }
        if (dv.categorical?.values) {
            (dv.categorical.values as any[]).forEach((v: any) => {
                if (v.source?.roles?.["tableValues"]) headerColumns.push(v.source.displayName || "Value");
            });
        }
        const thItems: any[] = [{ value: "all", displayName: "All Columns" }];
        headerColumns.forEach((name, i) => thItems.push({ value: String(i), displayName: name }));
        s.table.selectedColumn.items = thItems;

        // Column picker — §11.0c direct read from dv.metadata.objects
        const metaCol = (dv?.metadata?.objects as any)?.table?.selectedColumn;
        const thRaw = typeof metaCol === "string"
            ? metaCol
            : ((s.table.selectedColumn.value as any)?.value ?? "all");
        const thMatch = thItems.find((item: any) => item.value === thRaw) ?? thItems[0];
        s.table.selectedColumn.value = thMatch;

        // Series picker — §11.0c direct read from dv.metadata.objects
        const metaSeries = (dv?.metadata?.objects as any)?.chart?.selectedSeries;
        const lcRaw = typeof metaSeries === "string"
            ? metaSeries
            : ((s.chart.selectedSeries.value as any)?.value ?? "all");
        const lcMatch = lcItems.find((item: any) => item.value === lcRaw) ?? lcItems[0];
        s.chart.selectedSeries.value = lcMatch;

        // Indicator picker — items reflect bound indicator measure names; persisted
        // value read DIRECTLY from dv.metadata.objects per §11.0c (text-typed
        // ItemDropdown isn't reliably bound by populateFormattingSettingsModel).
        const indNames: string[] = [];
        if (dv.categorical?.values) {
            (dv.categorical.values as any[]).forEach((v: any) => {
                if (v.source?.roles?.["indicatorValue"]) {
                    indNames.push(v.source.displayName || `Indicator ${indNames.length + 1}`);
                }
            });
        }
        const indItems: any[] = [{ value: "all", displayName: "All Indicators" }];
        indNames.forEach((name, i) => indItems.push({ value: `i${i + 1}`, displayName: name }));
        s.indicators.selectedIndicator.items = indItems;

        const metaInd = (dv?.metadata?.objects as any)?.indicators?.selectedIndicator;
        const indRaw = typeof metaInd === "string"
            ? metaInd
            : ((s.indicators.selectedIndicator.value as any)?.value ?? "all");
        const indMatch = indItems.find((item: any) => item.value === indRaw) ?? indItems[0];
        s.indicators.selectedIndicator.value = indMatch;
    }

    private resolveLabel(roleName: string, fallback: string): string {
        const dv = this._currentDataView;
        if (!dv) return fallback;
        const cats = dv.categorical?.categories || [];
        for (const c of cats) {
            if (c.source?.roles?.[roleName]) {
                return (c.source.displayName || "").trim() || fallback;
            }
        }
        const vals = (dv.categorical?.values as any) || [];
        for (const v of vals) {
            if (v.source?.roles?.[roleName]) {
                return (v.source.displayName || "").trim() || fallback;
            }
        }
        return fallback;
    }
}
