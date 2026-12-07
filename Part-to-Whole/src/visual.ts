import powerbi from "powerbi-visuals-api";
import { FormattingSettingsService, formattingSettings } from "powerbi-visuals-utils-formattingmodel";
import { valueFormatter } from "powerbi-visuals-utils-formattingutils";
import "./../style/visual.less";

import { applyVisibility, dd, sanitizeSettings, VisualSettings } from "./settings";
import { buildModel, indicatorValues, Item, SortMode, ViewModel } from "./model";
import { cellPctText, formatChange, formatPct } from "./format";
import {
    Align, allocateCells, computeLayout, FillDirection, LegendMetrics, legendContentHeight, legendRowHeight, LegendPos, placeBlock, Rect,
    StartCorner, waffleGrid
} from "./layout";
import { Interactivity } from "./interactivity";
import { clear, el, FONT, measure, svg } from "./render/dom";
import { renderLegend } from "./render/legendTable";
import { hideIndicator, IndicatorData, IndicatorFonts, renderIndicator, rowHeight, stackHeight } from "./render/indicator";
import { renderDonut } from "./render/donut";
import { LIFT_ROOM, renderBar, scaleRowHeight } from "./render/bar";
import { renderWaffle } from "./render/waffle";

import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import DataView = powerbi.DataView;
import VisualTooltipDataItem = powerbi.extensibility.VisualTooltipDataItem;

export const VERSION = "1.1.1.0";
let instances = 0;

export class Visual implements IVisual {
    private host: IVisualHost;
    private root: HTMLElement;
    private svgEl: SVGSVGElement;
    private shapes: SVGGElement;
    private legendBox: HTMLElement;
    private indBox: HTMLElement;
    private capBox: HTMLElement;
    private msgBox: HTMLElement;
    private inter: Interactivity;
    private fss = new FormattingSettingsService();
    private settings = new VisualSettings();
    private vm: ViewModel | null = null;
    private renderKey = "";
    private lastShape = "";
    private size = { w: 0, h: 0 };
    private cellCounts = new Map<string, number>();
    private totalCells = 0;
    private fmt: (v: number) => string = v => String(v);

    constructor(options: VisualConstructorOptions) {
        this.host = options.host;
        const id = "ptw" + (++instances);
        this.root = el("div", options.element, "ptw");
        this.svgEl = svg("svg", this.root, "ptw-svg");
        this.shapes = svg("g", this.svgEl, "ptw-shapes");
        this.legendBox = el("div", this.root, "ptw-legend");
        this.legendBox.id = id + "-lb";
        this.indBox = el("div", this.root, "ptw-ind");
        this.capBox = el("div", this.root, "ptw-cap");
        this.msgBox = el("div", this.root, "ptw-msg");
        this.inter = new Interactivity(this.host, this.host.createSelectionManager(), this.root, options.element);
        this.inter.onChange = () => { if (dd(this.settings.indicator.valueMode) === "selection") this.render(); };
    }

    public update(options: VisualUpdateOptions): void {
        const events = this.host.eventService;
        events.renderingStarted(options);
        try {
            const dv = options.dataViews?.[0];
            this.settings = sanitizeSettings(this.fss.populateFormattingSettingsModel(VisualSettings, dv));
            try {
                this.vm = dv ? this.buildVm(dv) : null;
            } catch (e) {
                this.vm = null;
                this.showMessage("Couldn't read the data: " + (e instanceof Error ? e.message : String(e)), "error");
                events.renderingFailed(options, String(e));
                return;
            }
            this.size = { w: options.viewport.width, h: options.viewport.height };
            this.applyMode();                                           // before the gate (parent §P33)
            const key = JSON.stringify([this.size, this.settings.cards.map(c => (<formattingSettings.SimpleCard>c).slices.map(s => (<formattingSettings.SimpleSlice>s).value)),
                this.vm && this.vm.items.map(it => [it.key, it.value, it.comparison, it.target, it.color, it.highlighted, it.tooltipExtras]),
                this.vm && [this.vm.valueFormat, this.vm.valueFieldName, this.vm.legendFieldName, this.vm.truncated, this.vm.skipped, this.vm.target]]);
            if (key !== this.renderKey) { this.renderKey = key; this.render(); }
            else this.setInteraction();                                 // same picture: selection / highlight styling only
            events.renderingFinished(options);
        } catch (e) {
            this.showMessage("Something went wrong: " + (e instanceof Error ? e.message : String(e)), "error");
            events.renderingFailed(options, String(e));
        }
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        const s = this.settings, vm = this.vm;
        applyVisibility(s, !!vm, !!vm?.hasLegend, !!vm?.hasComparison);
        s.dataPoint.slices = (vm?.hasLegend ? vm.items : []).map(it => new formattingSettings.ColorPicker({
            name: "fill", displayName: it.name, value: { value: it.color },
            selector: <powerbi.data.Selector>{ data: (<{ data?: unknown }>it.selectionId.getSelector()).data }
        }));
        return this.fss.buildFormattingModel(s);
    }

    /* ---------------- data ---------------- */

    private buildVm(dv: DataView): ViewModel | null {
        const s = this.settings, host = this.host;
        const cat = dv.categorical;
        const catCol = cat?.categories?.[0];
        const vCol = cat?.values?.find(c => c.source.roles?.["values"]);
        const locale = host.locale;
        const catFmt = valueFormatter.create({ format: catCol?.source.format, cultureSelector: locale });
        const colFmts = new Map<string, valueFormatter.IValueFormatter>();
        const vm = buildModel(cat, {
            sort: <SortMode>dd(s.legendTable.sort),
            maxItems: s.legendTable.maxItems.value,
            reduced: !!dv.metadata?.segment,
            idFor: (i, q) => i == null
                ? host.createSelectionIdBuilder().withMeasure(q).createSelectionId()
                : host.createSelectionIdBuilder().withCategory(catCol, i).createSelectionId(),
            colorFor: (i, key) => {
                if (i == null) return s.chart.singleColor.value?.value || host.colorPalette.getColor(vCol?.source.displayName ?? key).value;
                const o = <{ dataPoint?: { fill?: { solid?: { color?: string } } } } | undefined>catCol?.objects?.[i];
                return o?.dataPoint?.fill?.solid?.color || host.colorPalette.getColor(key).value;
            },
            formatCategory: v => catFmt.format(v),
            formatColumn: (c, v) => {
                if (v == null || v === "") return "";
                if (typeof v !== "number") return String(v);                // text measures show as-is (parent §2.11)
                let f = colFmts.get(c.source.queryName ?? "");
                if (!f) { f = valueFormatter.create({ format: c.source.format, cultureSelector: locale }); colFmts.set(c.source.queryName ?? "", f); }
                return f.format(v);
            }
        });
        if (vm) {
            const f = valueFormatter.create({ format: vm.valueFormat, value: vm.total, precision: Math.abs(vm.total) >= 1000 ? 1 : undefined, cultureSelector: locale });
            this.fmt = v => f.format(v);
        }
        return vm;
    }

    /* ---------------- render ---------------- */

    private applyMode(): void {
        const p = this.host.colorPalette, r = this.root;
        const mode = dd(this.settings.theme.mode);
        for (const m of ["dark", "light", "transparent"]) r.classList.toggle("mode-" + m, m === mode);
        r.classList.toggle("hc", p.isHighContrast);
        if (p.isHighContrast) {
            r.style.setProperty("--hc-fg", p.foreground.value);
            r.style.setProperty("--hc-bg", p.background.value);
            r.style.setProperty("--hc-sel", p.foregroundSelected.value);
        }
        const track = this.settings.chart.trackColor.value?.value;
        if (track) r.style.setProperty("--track", track); else r.style.removeProperty("--track");
        r.classList.toggle("lift", this.settings.interaction.hoverLift.value);
    }

    private showMessage(text: string, kind: "landing" | "error"): void {
        clear(this.shapes); this.lastShape = ""; this.renderKey = "";
        this.legendBox.style.display = "none";
        hideIndicator(this.indBox);
        this.capBox.style.display = "none";
        this.msgBox.className = "ptw-msg " + kind;
        this.msgBox.style.display = "";
        clear(this.msgBox);
        if (kind === "error") { this.msgBox.textContent = text; return; }
        // "Add a measure to Values. Optionally add a Legend field to split it." with bold role names
        const p = el("div", this.msgBox);
        p.append("Add a measure to ", bold("Values"), ". Optionally add a ", bold("Legend"), " field to split it.");
        el("div", this.msgBox, "hint").append("With no Legend, add a ", bold("Target"), " to show progress toward it.");
        function bold(t: string) { return el("b", undefined, undefined, t); }
    }

    private render(): void {
        const s = this.settings, vm = this.vm;
        const { w: W, h: H } = this.size;
        if (!vm) { this.showMessage("", "landing"); return; }
        this.msgBox.style.display = "none";
        const shape = s.shape;
        if (shape !== this.lastShape) { clear(this.shapes); this.lastShape = shape; }
        const vertical = shape === "bar" && dd(s.chart.barOrientation) === "vertical";
        this.shapes.setAttribute("class", "ptw-shapes " + shape + (vertical ? " vertical" : ""));
        this.svgEl.setAttribute("width", String(W));
        this.svgEl.setAttribute("height", String(H));
        const empty = vm.items.length === 0;
        this.root.classList.toggle("no-anim", vm.items.length > 30);

        // legend
        const L = s.legendTable;
        let m: LegendMetrics = {
            inline: dd(L.valueMode) === "inline", showHeaders: L.showHeaders.value, showTotal: L.showTotal.value,
            showPercent: L.showPercent.value, shareBar: L.shareBar.value, headerFont: L.headerFontSize.value,
            nameFont: L.nameFontSize.value, pctFont: L.percentFontSize.value, valueFont: L.valueFontSize.value
        };
        const rows = vm.items.map(it => ({ item: it, valueText: this.fmt(it.value), pctText: formatPct(it.share) }));
        const note = [vm.truncated ? `Showing top ${vm.shownCount}` : "", vm.skipped ? `${vm.skipped} skipped (negative or blank)` : ""].filter(Boolean).join(" · ");
        const legendOn = L.show.value && vm.hasLegend && !empty;
        const layoutFor = (mm: LegendMetrics) => computeLayout({
            width: W, height: H, chartPct: s.chart.chartSize.value,
            legend: { show: legendOn, position: <LegendPos>dd(L.position), align: <Align>s.legendAlign(), widthPct: s.legendWidth(), contentHeight: legendContentHeight(mm, rows.length, !!note), minHeight: legendContentHeight(mm, Math.min(1, rows.length), false) - (mm.showTotal && !mm.inline ? legendRowHeight(mm) : 0) }
        });
        let lay = layoutFor(m);
        // A short legend that would scroll: drop the total row, then the headers, if that makes every row fit (alignment then works too)
        if (lay.legend?.scroll && !m.inline) {
            for (const drop of [{ showTotal: false }, { showTotal: false, showHeaders: false }]) {
                const mm = { ...m, ...drop }, l2 = layoutFor(mm);
                if (l2.legend && !l2.legend.scroll) { m = mm; lay = l2; break; }
            }
        }
        if (lay.legend) {
            this.legendBox.style.display = "";
            renderLegend(this.legendBox, rows, {
                ...m,
                nameHeader: (L.nameHeader.value || vm.legendFieldName).toUpperCase(),
                valueHeader: (L.valueHeader.value || vm.valueFieldName).toUpperCase(),
                totalText: this.fmt(vm.total), note, idPrefix: this.legendBox.id + "-o"
            }, lay.legend, lay.legend.scroll);
        } else this.legendBox.style.display = "none";

        // shape + indicator
        const I = s.indicator;
        const fonts: IndicatorFonts = { value: I.valueFontSize.value, label: I.labelFontSize.value, change: I.changeFontSize.value };
        const showInd = I.show.value && !lay.tiny && !empty;
        const ind = showInd ? this.indicatorData() : null;
        const align = <Align>s.chartAlign();
        const fraction = !vm.hasLegend && vm.target ? vm.items[0] ? vm.items[0].value / vm.target : 0 : undefined;
        this.capBox.style.display = "none";
        hideIndicator(this.indBox);
        const chart = lay.chart;

        if (shape === "donut") {
            const d = Math.min(chart.w, chart.h);
            const b = placeBlock(chart, d, d, align, lay.sideLegend);
            const res = renderDonut(this.shapes, vm.items, {
                thickness: s.thickness(), cornerRadius: s.cornerRadius(), gap: s.chart.gap.value, lift: s.interaction.hoverLift.value,
                fillFraction: fraction != null ? Math.min(1, fraction) : undefined, empty
            }, b);
            const hole = res.hole * 2;
            if (ind && hole >= 60) {
                const w = hole * 0.8;
                const h = hole * 0.8;
                renderIndicator(this.indBox, ind, fonts, "center", { x: res.cx - w / 2, y: res.cy - h / 2, w, h });
            }
        } else if (shape === "bar") {
            const b = s.barLabels;
            const scaleRight = !vm.hasLegend && vm.target ? `100% · target ${this.fmt(vm.target)}` : `100% · ${this.fmt(vm.total)}`;
            const opts = {
                thickness: s.thickness(), cornerRadius: s.cornerRadius(), gap: s.chart.gap.value,
                insideLabels: s.chart.insideLabels.value, insideFont: b.insideFontSize.value,
                showScale: b.showScale.value, scaleFont: b.scaleFontSize.value, scaleRight, fillFraction: fraction, empty, vertical
            };
            if (vertical) {
                // [scale labels] [column] [indicator stacked beside it]; alignment moves the block across
                const font = `${opts.scaleFont}px ${FONT}`;
                const scaleW = opts.showScale ? Math.ceil(Math.max(measure(scaleRight, font), measure("0%", font))) + LIFT_ROOM : 0;
                const colW = opts.thickness + 2 * LIFT_ROOM;
                const indW = ind ? Math.min(320, chart.w - scaleW - colW - 32) : 0;
                const besideInd = indW >= 80 ? ind : null;
                const blk = placeBlock(chart, Math.min(chart.w, scaleW + colW + (besideInd ? 32 + indW : 0)), chart.h, align, false);
                const col = { x: blk.x + scaleW + LIFT_ROOM, y: blk.y + LIFT_ROOM, w: opts.thickness, h: Math.max(0, blk.h - 2 * LIFT_ROOM) };
                renderBar(this.shapes, vm.items, opts, col);
                if (besideInd) {
                    const sh = Math.min(col.h, stackHeight(fonts, !!besideInd.change));
                    renderIndicator(this.indBox, besideInd, fonts, "stack", { x: col.x + col.w + LIFT_ROOM + 32, y: col.y + (col.h - sh) / 2, w: indW, h: sh });
                }
            } else {
                const indH = ind ? rowHeight(fonts) : 0;
                const scale = scaleRowHeight({ showScale: b.showScale.value, scaleFont: b.scaleFontSize.value });
                const blockH = Math.min(chart.h, indH + s.thickness() + 2 * LIFT_ROOM + scale);
                const blk = placeBlock(chart, chart.w, blockH, align, true);
                if (ind) renderIndicator(this.indBox, ind, fonts, "row", { x: blk.x, y: blk.y, w: blk.w, h: indH });
                renderBar(this.shapes, vm.items, opts, { x: blk.x, y: blk.y + indH, w: blk.w, h: blockH - indH });
            }
        } else {
            this.renderWaffleBlock(vm, chart, lay.sideLegend, align, ind, fonts, empty);
        }
        this.setInteraction();
    }

    private renderWaffleBlock(vm: ViewModel, chart: Rect, sideLegend: boolean, align: Align, ind: IndicatorData | null, fonts: IndicatorFonts, empty: boolean): void {
        const wf = this.settings.waffle;
        const gap = wf.cellGap.value;
        const beside = !!ind && !sideLegend, above = !!ind && sideLegend;
        const capFont = wf.captionFontSize.value;
        const capH = wf.cellCaption.value ? Math.ceil(capFont * 1.2) + 12 : 0;
        const aboveH = above ? rowHeight(fonts) + 12 : 0;
        const stackH = beside ? stackHeight(fonts, !!ind?.change) : 0;
        const grid = waffleGrid(beside ? chart.w * 0.6 : chart.w, chart.h - aboveH - capH, wf.rows.value, wf.columns.value, gap);
        const total = grid.rows * grid.cols;
        const indW = beside ? Math.max(0, Math.min(chart.w * 0.4, chart.w - grid.w) - 32) : 0;
        const contentH = Math.max(grid.h, stackH);
        const blk = placeBlock(chart, grid.w + (beside ? 32 + indW : 0), aboveH + contentH + capH, align, sideLegend);
        const gx = blk.x, gy = blk.y + aboveH + (contentH - grid.h) / 2;

        let counts: number[];
        if (empty) counts = [];
        else if (vm.hasLegend) counts = allocateCells(vm.items.map(it => it.share), total);
        else counts = [vm.target ? Math.min(total, Math.round(vm.items[0].value / vm.target * total)) : total];
        this.totalCells = total;
        this.cellCounts = new Map(vm.items.map((it, i) => [it.key, counts[i] ?? 0]));
        this.root.classList.toggle("no-anim", vm.items.length > 30 || total > 400);

        renderWaffle(this.shapes, vm.items, {
            grid, gap, radiusPct: wf.cellRadius.value, dir: <FillDirection>dd(wf.fillDirection), corner: <StartCorner>dd(wf.startCorner),
            counts, showEmpty: empty || (!vm.hasLegend && wf.emptyCells.value)
        }, gx, gy);

        if (ind) {
            if (beside) renderIndicator(this.indBox, ind, fonts, "stack", { x: gx + grid.w + 32, y: gy + grid.h / 2 - stackH / 2, w: indW, h: stackH });
            else renderIndicator(this.indBox, ind, fonts, "row", { x: blk.x, y: blk.y, w: blk.w, h: aboveH - 12 });
        }
        if (capH) {
            const parts = [`1 cell = ${cellPctText(total)} of ${vm.valueFieldName}`];
            if (vm.hasLegend && counts.some(c => c === 0)) parts.push(`items under ${cellPctText(total)} have no cell`);
            if (grid.reduced) parts.push("Grid reduced to fit");
            this.capBox.textContent = parts.join(" · ");
            Object.assign(this.capBox.style, { display: "", left: gx + "px", top: gy + grid.h + 12 + "px", width: Math.max(grid.w, blk.w) + "px", fontSize: capFont + "px" });
        }
    }

    private indicatorData(): IndicatorData {
        const s = this.settings, vm = this.vm!;
        const iv = indicatorValues(vm, this.inter.selectedKeys(), dd(s.indicator.valueMode) === "selection");
        let label = iv.names.length ? iv.names.join(" + ") : (s.indicator.label.value || `Total ${vm.valueFieldName}`);
        if (!vm.hasLegend && vm.target) label += ` · ${formatPct(iv.value / vm.target)} of target`;
        return {
            value: this.fmt(iv.value),
            label,
            change: s.indicator.showChange.value && vm.hasComparison ? formatChange(iv.value, iv.comparison, s.indicator.changeSuffix.value) : null
        };
    }

    private setInteraction(): void {
        const vm = this.vm;
        if (!vm) return;
        const s = this.settings;
        const legendShown = this.legendBox.style.display !== "none";
        const listbox: HTMLElement | SVGElement = legendShown ? this.legendBox : this.svgEl;
        for (const e of [this.legendBox, this.svgEl]) {
            const on = e === listbox && vm.items.length > 0;
            if (on) {
                e.setAttribute("tabindex", "0");
                e.setAttribute("role", "listbox");
                e.setAttribute("aria-multiselectable", "true");
                e.setAttribute("aria-label", `${vm.legendFieldName || vm.valueFieldName}: ${vm.items.length} items`);
            } else for (const a of ["tabindex", "role", "aria-multiselectable", "aria-label", "aria-activedescendant"]) e.removeAttribute(a);
        }
        if (!legendShown) {
            // shapes are the options: one id per item (the first element carrying its key)
            this.svgEl.id = this.legendBox.id.replace("-lb", "-sv");
            const seen = new Set<string>();
            this.shapes.querySelectorAll("[data-key]").forEach(e => {
                const k = e.getAttribute("data-key");
                const i = vm.items.findIndex(it => it.key === k);
                if (i < 0 || seen.has(k)) { e.removeAttribute("id"); e.removeAttribute("role"); return; }
                seen.add(k);
                e.id = this.svgEl.id + "-o" + i;
                e.setAttribute("role", "option");
                e.setAttribute("aria-label", `${vm.items[i].name}, ${this.fmt(vm.items[i].value)}, ${formatPct(vm.items[i].share)} of total`);
            });
        }
        this.inter.setState({
            vm, dim: s.interaction.dimOpacity.value / 100, lift: s.interaction.hoverLift.value,
            hc: this.host.colorPalette.isHighContrast, waffle: s.shape === "waffle",
            listbox: vm.items.length ? listbox : null, shapes: this.shapes,
            tooltip: it => this.tooltip(it)
        });
    }

    private tooltip(it: Item): VisualTooltipDataItem[] {
        const vm = this.vm!, s = this.settings;
        const out: VisualTooltipDataItem[] = [{ header: it.name, displayName: vm.valueFieldName, value: this.fmt(it.value), color: it.color }];
        if (vm.hasLegend) out.push({ displayName: "Share", value: formatPct(it.share) });
        const ch = vm.hasComparison ? formatChange(it.value, it.comparison, s.indicator.changeSuffix.value) : null;
        if (ch) out.push({ displayName: "Change", value: ch.text.replace(/^[▲▼] /, ch.good ? "+" : "-") });
        if (!vm.hasLegend && vm.target) {
            out.push({ displayName: "Target", value: this.fmt(vm.target) });
            out.push({ displayName: "% of target", value: formatPct(it.value / vm.target) });
        }
        if (s.shape === "waffle" && this.totalCells) out.push({ displayName: "Cells", value: `${this.cellCounts.get(it.key) ?? 0} of ${this.totalCells}` });
        for (const t of it.tooltipExtras) out.push({ displayName: t.displayName, value: t.value });
        return out;
    }
}
