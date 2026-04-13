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
import { SoloCardData, MappedFields, emptyMappedFields, emptyCardData, parseData } from "./dataParser";
import { Theme, DARK, resolveTheme } from "./themeTokens";
import { ICONS } from "./icons";
import { escapeHtml, formatNumber, clamp, el, svgEl } from "./utils";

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
    private theme: Theme = DARK;
    private scale: number = 1;

    private activeDetailPanel: DetailPanel = "none";
    private _lastDataHash: string = "";
    private _currentDataView: DataView | null = null;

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
            }
            const s = this.fmtSettings;

            // Resolve theme
            const colorMode = dropVal(s.general.colorMode) || "auto";
            const hostBg = this.host.colorPalette
                ? (this.host.colorPalette as any).background?.value
                : undefined;
            this.theme = resolveTheme(colorMode, hostBg);

            // Compute scale
            const w = options.viewport.width;
            const h = options.viewport.height;
            const scaleMode = dropVal(s.scaling.scaleMode) || "auto";
            if (scaleMode === "fixed") {
                this.scale = clamp(s.scaling.fixedScale.value, 0.5, 4.0);
            } else {
                this.scale = clamp(
                    Math.min(w / 958, h / 490),
                    s.scaling.minScale.value,
                    s.scaling.maxScale.value
                );
            }

            if (dv) {
                try {
                    const result = parseData(dv, this.host);
                    this.data = result.data;
                    this.mapped = result.mapped;
                } catch (e) {
                    console.error("Solo Card data parse error:", e);
                }
            }

            this.applySettings();

            // Data hash gate: skip full rebuild on settings-only changes
            const hash = this.computeDataHash();
            if (hash !== this._lastDataHash || !this.root.querySelector(".sc-card")) {
                this._lastDataHash = hash;
                this.renderCard();
            }
        } finally {
            this.host.eventService.renderingFinished(options);
        }
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        // Conditional visibility: show fixedScale only in fixed mode, min/max only in auto
        const isAuto = (dropVal(this.fmtSettings.scaling.scaleMode) || "auto") === "auto";
        (this.fmtSettings.scaling.fixedScale as any).visible = !isAuto;
        (this.fmtSettings.scaling.minScale as any).visible = isAuto;
        (this.fmtSettings.scaling.maxScale as any).visible = isAuto;
        return this.fmtService.buildFormattingModel(this.fmtSettings);
    }

    // ─── Settings application (CSS variables — no DOM rebuild needed) ───
    private applySettings(): void {
        const r = this.root;
        const s = this.scale;
        const t = this.theme;
        const f = this.fmtSettings;

        // Scale
        r.style.setProperty("--s", String(s));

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

        // Main Title
        cv("--sc-mainTitle-color", f.mainTitle.textColor);
        fv("--sc-mainTitle-fs", f.mainTitle.fontSize);

        // KPI Hero
        cv("--sc-kpiHero-color", f.kpiHero.textColor);
        fv("--sc-kpiHero-fs", f.kpiHero.fontSize);

        // Label 1 & 2
        cv("--sc-label1-color", f.label1.textColor);
        fv("--sc-label1-fs", f.label1.fontSize);
        cv("--sc-label2-color", f.label2.textColor);
        fv("--sc-label2-fs", f.label2.fontSize);

        // Description
        cv("--sc-desc-color", f.descriptionCard.textColor);
        fv("--sc-desc-fs", f.descriptionCard.fontSize);

        // Identifier
        cv("--sc-id-color", f.identifierCard.textColor);
        fv("--sc-id-fs", f.identifierCard.fontSize);

        // Header Title
        cv("--sc-headerTitle-color", f.headerTitle.textColor);
        fv("--sc-headerTitle-fs", f.headerTitle.fontSize);

        // Forecast
        cv("--sc-forecast-color", f.forecastCard.textColor);
        cv("--sc-forecast-bg", f.forecastCard.bgColor);
        fv("--sc-forecast-fs", f.forecastCard.fontSize);

        // Status
        cv("--sc-status-color", f.statusCard.textColor);
        cv("--sc-status-indicator", f.statusCard.indicatorColor);
        fv("--sc-status-fs", f.statusCard.fontSize);

        // Alert chip/panel
        cv("--sc-alert-countColor", f.alertCard.countColor);
        cv("--sc-alert-bg", f.alertCard.bgColor);
        cv("--sc-alert-text", f.alertCard.textColor);
        cv("--sc-alert-panelBg", f.alertCard.panelBgColor);
        cv("--sc-alert-panelHeader", f.alertCard.panelHeaderColor);
        cv("--sc-alert-rowLabel", f.alertCard.rowLabelColor);

        // Warning chip/panel
        cv("--sc-warn-text", f.warningCard.textColor);
        cv("--sc-warn-bg", f.warningCard.bgColor);
        cv("--sc-warn-panelBg", f.warningCard.panelBgColor);
        cv("--sc-warn-panelHeader", f.warningCard.panelHeaderColor);
        cv("--sc-warn-rowLabel", f.warningCard.rowLabelColor);

        // Target / Progress
        cv("--sc-targetLabel-color", f.targetLabel.textColor);
        fv("--sc-targetLabel-fs", f.targetLabel.fontSize);
        cv("--sc-targetValue-color", f.targetValue.textColor);
        fv("--sc-targetValue-fs", f.targetValue.fontSize);
        cv("--sc-targetGoal-color", f.targetGoal.textColor);
        cv("--sc-bar-color", f.targetBar.barColor);
        cv("--sc-bar-target", f.barLabel.targetColor);
        // Target bar background + auto border (same color, higher opacity)
        const barBg = clrVal(f.targetBar.bgColor);
        if (barBg) {
            r.style.setProperty("--sc-bar-bg", barBg);
            r.style.setProperty("--sc-bar-border", barBg.startsWith("rgba") ? barBg : barBg + "40");
        } else {
            r.style.removeProperty("--sc-bar-bg");
            r.style.removeProperty("--sc-bar-border");
        }
        // Target goal separate font size
        fv("--sc-targetGoal-fs", f.targetGoal.fontSize);
        // Bar label (target marker label)
        fv("--sc-barLabel-fs", f.barLabel.fontSize);

        // Indicators 1-4
        const inds = [f.indicator1, f.indicator2, f.indicator3, f.indicator4];
        inds.forEach((ind, i) => {
            cv(`--sc-ind${i}-color`, ind.textColor);
            cv(`--sc-ind${i}-labelColor`, (ind as any).labelColor);
            cv(`--sc-ind${i}-bg`, ind.bgColor);
            fv(`--sc-ind${i}-fs`, ind.fontSize);
            fv(`--sc-ind${i}-labelFs`, (ind as any).labelFontSize);
        });

        // Line Chart
        cv("--sc-chart-lineColor", f.lineChart.lineColor);
        cv("--sc-chartTitle-color", f.lineChartTitle.textColor);
        fv("--sc-chartTitle-fs", f.lineChartTitle.fontSize);

        // Table
        cv("--sc-tblCat-color", f.tableCategory.textColor);
        cv("--sc-tblCat-bg", f.tableCategory.bgColor);
        fv("--sc-tblCat-fs", f.tableCategory.fontSize);
        cv("--sc-tblVal-color", f.tableValues.textColor);
        cv("--sc-tblVal-bg", f.tableValues.bgColor);
        fv("--sc-tblVal-fs", f.tableValues.fontSize);
        cv("--sc-tblIcon-color", f.tableIcons.textColor);
        cv("--sc-tblIcon-bg", f.tableIcons.bgColor);
        fv("--sc-tblIcon-fs", f.tableIcons.fontSize);
    }

    private computeDataHash(): string {
        const d = this.data;
        const f = this.fmtSettings;
        const dv = this._currentDataView;
        const colSig = dv?.categorical?.categories?.map(c =>
            Object.keys(c.source.roles || {}).join(",") + "=" + (c.source.displayName || "")
        ).join("|") || "";
        // Include key settings that affect JS-rendered elements (gauge, chart SVG)
        const settingsHash = `${clrVal(f.kpiHero.textColor)}|${clrVal(f.lineChart.lineColor)}|` +
            `${f.kpiHero.fontSize.value}|${clrVal(f.targetBar.barColor)}|${clrVal(f.barLabel.targetColor)}|` +
            `${clrVal(f.indicator1.textColor)}|${clrVal(f.indicator2.textColor)}|` +
            `${clrVal(f.indicator3.textColor)}|${clrVal(f.indicator4.textColor)}|` +
            `${clrVal(f.indicator1.bgColor)}|${clrVal(f.indicator2.bgColor)}|` +
            `${f.indicator1.fontSize.value}|${f.lineChart.showAxis.value}|${f.lineChart.chartHeight.value}|` +
            `${dropVal(f.general.colorMode)}`;
        return `${d.mainTitle}|${d.kpiValue}|${d.alertCount}|${d.warningCount}|` +
            `${d.indicators.map(i => i.value).join(",")}|` +
            `${d.trendSeries.length}|${d.tableRows.length}|` +
            `${d.targetValue}|${d.targetGoal}|${d.status}|${colSig}|${settingsHash}`;
    }

    // ─── Main render ───
    private renderCard(): void {
        this.root.innerHTML = "";
        const card = el("div", "sc-card", this.root);
        card.style.borderLeftColor = this.theme.blue;

        this.renderHeader(card);
        this.renderBody(card);
        this.renderGestureDots(card);
    }

    // ─── HEADER BAR ───
    private renderHeader(card: HTMLElement): void {
        const header = el("div", "sc-header", card);
        const d = this.data;
        const m = this.mapped;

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
            chip.innerHTML = `<span class="sc-h-dot sc-h-dot-red"></span> ${d.alertCount} Alert${d.alertCount > 1 ? "s" : ""}`;
            chip.addEventListener("click", () => {
                this.activeDetailPanel = this.activeDetailPanel === "alert" ? "none" : "alert";
                this.renderCard();
            });
        }

        if (m.warningText && d.warningCount > 0) {
            const chip = el("span", "sc-h-chip sc-h-chip-yellow", header);
            chip.innerHTML = `<span class="sc-h-dot sc-h-dot-yellow"></span> ${d.warningCount} Warning${d.warningCount > 1 ? "s" : ""}`;
            chip.addEventListener("click", () => {
                this.activeDetailPanel = this.activeDetailPanel === "warning" ? "none" : "warning";
                this.renderCard();
            });
        }

        // Right group
        const right = el("span", "sc-h-right", header);

        if (m.forecastConfidence && d.forecastConfidence) {
            const fc = el("span", "sc-h-forecast", right);
            fc.innerHTML = `Forecast confidence: <b>${escapeHtml(d.forecastConfidence)}</b>`;
        }

        if (m.status && d.status) {
            if (m.forecastConfidence) el("span", "sc-h-sep", right);
            const st = el("span", "sc-h-status", right);
            st.textContent = d.status;
        }
    }

    // ─── BODY ───
    private renderBody(card: HTMLElement): void {
        const body = el("div", "sc-body", card);

        // Detail panel overlay
        if (this.activeDetailPanel !== "none") {
            this.renderDetailPanel(body);
            return;
        }

        // Content wrapper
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

    // ─── SECTION 1: Two-column top group ───
    private renderTopGroup(content: HTMLElement): void {
        const d = this.data;
        const m = this.mapped;
        const group = el("div", "sc-top-group", content);

        // Left column
        const left = el("div", "sc-top-left", group);

        // Gauge + Title row
        const hero = el("div", "sc-hero", left);

        // Gauge (only if kpiValue is mapped)
        if (m.kpiValue && d.kpiValue != null) {
            this.renderGauge(hero, d.kpiValue);
        }

        // Title column
        const titleCol = el("div", "sc-title-col", hero);

        if (m.mainTitle && d.mainTitle) {
            const h2 = el("h2", "sc-title-h2", titleCol);
            h2.textContent = d.mainTitle;
        }

        // Meta line
        if (m.label1 || m.label2) {
            const meta = el("div", "sc-title-meta", titleCol);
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

        // Indicator chips
        if (d.indicators.length > 0) {
            const indCards = [this.fmtSettings.indicator1, this.fmtSettings.indicator2, this.fmtSettings.indicator3, this.fmtSettings.indicator4] as any[];
            const chips = el("div", "sc-chips", left);
            d.indicators.forEach((ind, idx) => {
                const isUp = ind.value > 0;
                const isDown = ind.value < 0;
                const chip = el("div", `sc-chip ${isUp ? "sc-chip-up" : isDown ? "sc-chip-down" : "sc-chip-up"}`, chips);
                const arrow = isUp ? "&#9650;" : isDown ? "&#9660;" : "&#8212;";

                const fc = idx < indCards.length ? indCards[idx] : null;
                const valColor = fc ? clrVal(fc.textColor) : "";
                const lblColor = fc ? clrVal(fc.labelColor) : "";
                const valFs = fc?.fontSize?.value ? (fc.fontSize.value * this.scale) + "px" : "";
                const lblFs = fc?.labelFontSize?.value ? (fc.labelFontSize.value * this.scale) + "px" : "";
                const bg = fc ? clrVal(fc.bgColor) : "";

                const lblStyle = (lblColor ? `color:${lblColor};` : "") + (lblFs ? `font-size:${lblFs};` : "");
                const valStyle = (valColor ? `color:${valColor};` : "") + (valFs ? `font-size:${valFs};` : "");

                chip.innerHTML = `<span class="sc-chip-label" style="${lblStyle}">${escapeHtml(ind.label)}</span>` +
                    `<span class="${isUp ? "sc-chip-val-up" : isDown ? "sc-chip-val-down" : "sc-chip-val-up"}" style="${valStyle}">${arrow} ${escapeHtml(formatNumber(Math.abs(ind.value)))}</span>`;
                if (bg) chip.style.background = bg;
            });
        }

        // Right column (mini line chart)
        if (d.trendSeries.length > 0) {
            const right = el("div", "sc-top-right", group);
            this.renderMiniChart(right);
        }
    }

    // ─── GAUGE ───
    private renderGauge(parent: HTMLElement, value: number): void {
        const t = this.theme;
        const fmtColor = clrVal(this.fmtSettings.kpiHero.textColor);
        const wrap = el("div", "sc-gauge", parent);
        const size = Math.round(96 * this.scale);
        const cx = size / 2, cy = size / 2;
        const r = size * 0.4;
        const sw = size * 0.078;
        const circ = 2 * Math.PI * r;
        const arcSweep = 270;
        const arcLen = (arcSweep / 360) * circ;
        const gapLen = circ - arcLen;
        const offset = -(circ * (225 / 360));

        // Determine color: format pane override > threshold-based default
        const autoColor = value >= 75 ? t.green : value >= 50 ? t.yellow : t.red;
        const color = fmtColor || autoColor;
        const fillLen = arcLen * (clamp(value, 0, 100) / 100);

        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
        svg.setAttribute("width", String(size));
        svg.setAttribute("height", String(size));

        // Track
        const track = svgEl("circle", {
            cx: String(cx), cy: String(cy), r: String(r),
            fill: "none", stroke: t.widget, "stroke-width": String(sw),
            "stroke-dasharray": `${arcLen} ${gapLen}`,
            "stroke-dashoffset": String(offset), "stroke-linecap": "round",
        });
        svg.appendChild(track);

        // Fill
        const fill = svgEl("circle", {
            cx: String(cx), cy: String(cy), r: String(r),
            fill: "none", stroke: color, "stroke-width": String(sw),
            "stroke-dasharray": `${fillLen} ${circ - fillLen}`,
            "stroke-dashoffset": String(offset), "stroke-linecap": "round",
        });
        svg.appendChild(fill);

        // Threshold marker at 80%
        const threshLen = arcLen * 0.8;
        const marker = svgEl("circle", {
            cx: String(cx), cy: String(cy), r: String(r),
            fill: "none", stroke: t.orange, "stroke-width": "2.5",
            "stroke-dasharray": `3 ${circ - 3}`,
            "stroke-dashoffset": String(offset - threshLen), "stroke-linecap": "round",
        });
        svg.appendChild(marker);

        wrap.style.width = size + "px";
        wrap.style.height = size + "px";
        wrap.appendChild(svg);

        // Value text
        const valEl = el("div", "sc-gauge-val", wrap);
        valEl.textContent = String(Math.round(value));
        valEl.style.color = color;
        valEl.style.fontSize = (size * 0.175) + "px";

        // Label
        const lbl = el("div", "sc-gauge-lbl", wrap);
        lbl.textContent = this.resolveLabel("kpiValue", "Attainment");
        lbl.style.fontSize = (size * 0.082) + "px";
    }

    // ─── MINI LINE CHART ───
    private renderMiniChart(container: HTMLElement): void {
        const d = this.data;
        const t = this.theme;
        const fc = this.fmtSettings.lineChart;
        const lineClr = clrVal(fc.lineColor) || t.blueLight;
        const showAxis = fc.showAxis.value;
        const chartH = fc.chartHeight.value || 96;
        const series = d.trendSeries[0];
        if (!series || series.points.length === 0) return;

        const header = el("div", "sc-mini-chart-header", container);
        const title = el("span", "sc-mini-chart-title", header);
        title.textContent = d.lineChartTitle || this.resolveLabel("lineChartTitle", "Value Over Time");
        const valEl = el("span", "sc-mini-chart-value", header);
        const lastVal = series.points[series.points.length - 1].y;
        valEl.textContent = formatNumber(lastVal);

        const chartWrap = el("div", "sc-mini-chart", container);
        if (chartH !== 96) chartWrap.style.height = (chartH * this.scale) + "px";
        const W = 200, H = chartH;
        const padL = 4, padR = 6, padT = 14, padB = 18;
        const innerW = W - padL - padR;
        const innerH = H - padT - padB;

        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
        svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
        svg.style.width = "100%";
        svg.style.height = "100%";

        // Grid lines
        const gridY25 = padT + innerH * 0.25;
        const gridY75 = padT + innerH * 0.75;
        for (const gy of [gridY25, gridY75]) {
            const line = svgEl("line", {
                x1: String(padL), y1: String(gy), x2: String(W - padR), y2: String(gy),
                stroke: t.border, "stroke-width": "0.8",
            });
            svg.appendChild(line);
        }

        // Build points
        const pts = series.points;
        const yMin = Math.min(...pts.map(p => p.y));
        const yMax = Math.max(...pts.map(p => p.y));
        const yRange = yMax - yMin || 1;
        const coords: { x: number; y: number }[] = pts.map((p, i) => ({
            x: padL + (i / (pts.length - 1)) * innerW,
            y: padT + innerH - ((p.y - yMin) / yRange) * innerH,
        }));

        // Gradient
        const gradId = "sc-mc-grad";
        const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
        const grad = document.createElementNS("http://www.w3.org/2000/svg", "linearGradient");
        grad.setAttribute("id", gradId);
        grad.setAttribute("x1", "0"); grad.setAttribute("y1", "0");
        grad.setAttribute("x2", "0"); grad.setAttribute("y2", "1");
        const s1 = svgEl("stop", { offset: "0%", "stop-color": lineClr, "stop-opacity": "0.20" });
        const s2 = svgEl("stop", { offset: "100%", "stop-color": lineClr, "stop-opacity": "0" });
        grad.appendChild(s1); grad.appendChild(s2);
        defs.appendChild(grad); svg.appendChild(defs);

        // Area fill
        let areaD = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x},${c.y}`).join(" ");
        areaD += ` L${coords[coords.length - 1].x},${padT + innerH} L${coords[0].x},${padT + innerH}Z`;
        const area = svgEl("path", { d: areaD, fill: `url(#${gradId})` });
        svg.appendChild(area);

        // Line
        const lineD = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x},${c.y}`).join(" ");
        const line = svgEl("path", {
            d: lineD, fill: "none", stroke: lineClr,
            "stroke-width": "1.6", "stroke-linecap": "round", "stroke-linejoin": "round",
        });
        svg.appendChild(line);

        // Endpoint
        const last = coords[coords.length - 1];
        const glow = svgEl("circle", { cx: String(last.x), cy: String(last.y), r: "6", fill: `rgba(96,165,250,0.15)` });
        const dot = svgEl("circle", { cx: String(last.x), cy: String(last.y), r: "3", fill: lineClr });
        const inner = svgEl("circle", { cx: String(last.x), cy: String(last.y), r: "1.5", fill: "#fff" });
        svg.appendChild(glow); svg.appendChild(dot); svg.appendChild(inner);

        // X labels (controlled by showAxis)
        if (!showAxis) { chartWrap.appendChild(svg); return; }
        const labelCount = Math.min(pts.length, 6);
        const step = Math.max(1, Math.floor(pts.length / labelCount));
        for (let i = 0; i < pts.length; i += step) {
            const p = pts[i];
            const xStr = p.x instanceof Date
                ? ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][p.x.getMonth()]
                : String(p.x);
            const txt = svgEl("text", {
                x: String(coords[i].x), y: String(H - 4),
                "font-size": "7.5", fill: t.text5, "font-family": "Segoe UI",
            });
            txt.textContent = xStr;
            svg.appendChild(txt);
        }

        chartWrap.appendChild(svg);
    }

    // ─── PROGRESS BAR ───
    private renderProgressBar(content: HTMLElement): void {
        const d = this.data;
        const t = this.theme;
        const fmt = this.fmtSettings;
        const barClr = clrVal(fmt.targetBar.barColor);
        const tgtClr = clrVal(fmt.barLabel.targetColor);

        const wrap = el("div", "sc-progress", content);

        const header = el("div", "sc-prog-header", wrap);
        const label = el("span", "sc-prog-label", header);
        label.textContent = d.targetLabel || this.resolveLabel("targetLabel", "Progress");

        const pctSpan = el("span", "sc-prog-pct", header);
        const pct = d.targetGoal && d.targetGoal > 0
            ? Math.round(((d.targetValue || 0) / d.targetGoal) * 100)
            : 0;
        pctSpan.innerHTML = `<span class="val">${pct}%</span> <span class="of">of ${formatNumber(d.targetGoal || 0)}</span>`;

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

            // Value (first value column)
            if (row.values.length > 0) {
                const val = el("span", "sc-tval", tr);
                const v = row.values[0].value;
                val.textContent = typeof v === "number" ? formatNumber(v) : String(v);
            }

            // Click → cross-filter
            tr.addEventListener("click", () => {
                this.selectionManager.select(row.selectionId, false);
            });

            // Tooltip
            tr.addEventListener("mouseover", (e: MouseEvent) => {
                const items: VisualTooltipDataItem[] = [
                    { displayName: row.category, value: "" },
                ];
                row.values.forEach(v => {
                    items.push({
                        displayName: v.label,
                        value: typeof v.value === "number" ? formatNumber(v.value) : String(v.value),
                    });
                });
                this.tooltipService.show({
                    dataItems: items,
                    identities: [row.selectionId],
                    coordinates: [e.clientX, e.clientY],
                    isTouchEvent: false,
                });
            });
            tr.addEventListener("mouseleave", () => {
                this.tooltipService.hide({ immediately: true, isTouchEvent: false });
            });
        });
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
        const bar = el("div", "sc-gesture", card);
        el("div", "sc-g-pill active", bar);
        const chev = el("span", "sc-g-chev", bar);
        chev.innerHTML = "&#8250;";
        el("div", "sc-g-pill inactive", bar);
    }

    // ─── DYNAMIC LABEL RESOLUTION ───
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
