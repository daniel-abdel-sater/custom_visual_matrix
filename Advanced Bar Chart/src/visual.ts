"use strict";

import "core-js/stable";
import "./../style/visual.less";
import powerbi from "powerbi-visuals-api";
import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";
import { Settings, VisualSettings, readSettings, sanitizeSettings, showThemeDefaults, withHighContrast } from "./settings";
import { FxColors, ParsedData, boundRoles, parseMatrix } from "./dataParser";
import { TooltipLine, ViewRow, ViewSeries, buildViewModel } from "./model";
import { applyStyle, renderCard, renderLanding, renderMessage } from "./renderer";

import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import ISelectionManager = powerbi.extensibility.ISelectionManager;
import ISelectionId = powerbi.visuals.ISelectionId;
import ISandboxExtendedColorPalette = powerbi.extensibility.ISandboxExtendedColorPalette;
import DataView = powerbi.DataView;
import DataViewMatrixNode = powerbi.DataViewMatrixNode;
import DataViewHierarchyLevel = powerbi.DataViewHierarchyLevel;
import ISelectionIdBuilder = powerbi.visuals.ISelectionIdBuilder;

/** What a click, key or hover points at. */
type Target =
    | { kind: "row"; rowKey: string }
    | { kind: "segment"; rowKey: string; seriesKey: string }
    | { kind: "series"; seriesKey: string };

/** Static (not data-bound) format object. Power BI expects `null` here; the API typings don't allow it. */
const STATIC_OBJECT = null as unknown as powerbi.data.Selector;

/** Below this size the card shows a hint instead of cramped bars. */
const MIN_WIDTH = 200;
const MIN_HEIGHT = 110;

/** selectionManager.clear() can trigger an update without a dataView (parent §5.2); ignore it for this long. */
const CLEAR_GRACE_MS = 1000;

/** Most Legend colour pickers the format pane builds (Top N members = 0 can otherwise mean thousands). */
const MAX_PICKERS = 50;

export class Visual implements IVisual {
    private readonly host: IVisualHost;
    private readonly element: HTMLElement;
    private readonly root: HTMLElement;
    private readonly selectionManager: ISelectionManager;
    private readonly formattingSettingsService = new FormattingSettingsService();
    private formattingSettings = new VisualSettings();
    private settings: Settings | null = null;
    private dataView: DataView | undefined;
    private hasData = false;
    /** Everything the last render depended on; an identical key means the DOM is already current. */
    private renderedKey = "";
    private idsByKey = new Map<string, ISelectionId>();
    private rowsByKey = new Map<string, ViewRow>();
    private seriesIdByKey = new Map<string, ISelectionId>();
    private seriesByKey = new Map<string, ViewSeries>();
    /** Matrix nodes from the top Axis level down to each bar (one node unless the hierarchy is expanded). */
    private rowPaths = new Map<string, DataViewMatrixNode[]>();
    private seriesNodes = new Map<string, DataViewMatrixNode>();
    private segmentIds = new Map<string, ISelectionId>();
    private rowLevels: DataViewHierarchyLevel[] = [];
    private columnLevels: DataViewHierarchyLevel[] = [];
    private allowInteractions = true;
    private clearedAt = 0;
    private tooltipKey: string | null = null;
    private tooltipFrame = 0;
    /** First row's fx colours, shown in the format pane swatches. */
    private fxSample: FxColors = {};
    /** Inputs of the last data render, so "Show all" can redraw without an update(). */
    private parsed: ParsedData | null = null;
    private viewport: powerbi.IViewport = { width: 0, height: 0 };
    private paletteColor: (key: string) => string = () => "";
    /** "Show all" clicked; lifted again when Top N changes. */
    private expanded = false;
    private expandedTopN = 0;
    /** View model of the last data render: the bars animate only when it changes (not on resize or style edits). */
    private renderedVmKey = "";

    constructor(options?: VisualConstructorOptions) {
        if (!options) throw new Error("Ranked Bar Card: constructor options missing");
        this.host = options.host;
        this.element = options.element;
        this.root = document.createElement("div");
        this.root.className = "rb";
        this.element.appendChild(this.root);
        this.selectionManager = this.host.createSelectionManager();
        // Bookmarks and other visuals can change the selection without an update(): re-apply the dimming.
        this.selectionManager.registerOnSelectCallback(() => this.applySelection());
        this.bindEvents();
    }

    public update(options: VisualUpdateOptions): void {
        this.host.eventService.renderingStarted(options);
        try {
            const dv = options.dataViews?.[0];
            if (!dv && this.hasData && Date.now() - this.clearedAt < CLEAR_GRACE_MS) {
                this.host.eventService.renderingFinished(options);
                return;
            }
            this.dataView = dv;
            this.formattingSettings = sanitizeSettings(this.formattingSettingsService.populateFormattingSettingsModel(VisualSettings, dv));
            const palette = this.host.colorPalette as ISandboxExtendedColorPalette;
            const highContrast = !!palette.isHighContrast;
            let s = readSettings(this.formattingSettings, dv);
            if (highContrast) {
                s = withHighContrast(s, {
                    foreground: palette.foreground.value, background: palette.background.value,
                    selected: palette.foregroundSelected.value, hyperlink: palette.hyperlink.value
                });
            }
            this.settings = s;
            this.allowInteractions = this.host.hostCapabilities?.allowInteractions !== false;
            // Always-run mutations come before any render gate (parent §P33).
            applyStyle(this.root, s);
            this.root.classList.toggle("rb-hc", highContrast);
            this.root.classList.toggle("rb-interactive", this.allowInteractions);

            if (dv) this.ensureSubtotals(dv);
            const bound = boundRoles(dv);
            // A Value is all the card needs: without an Axis it draws one bar for the measure itself.
            const parsed = dv && bound.has("value") ? parseMatrix(dv) : null;
            this.hasData = parsed !== null;
            this.fxSample = parsed && !highContrast ? parsed.rows[0]?.fx ?? {} : {};
            this.idsByKey = new Map();
            this.rowsByKey = new Map();
            this.seriesIdByKey = new Map();
            this.seriesByKey = new Map();
            this.segmentIds = new Map();
            // A single bar has no Axis node, so it has no identity: it never cross-filters or drills through.
            this.rowPaths = new Map([...parsed?.rows ?? [], ...parsed?.groups ?? []]
                .filter(r => r.nodes.length).map(r => [r.key, r.nodes]));
            this.seriesNodes = new Map(parsed?.series.map(sr => [sr.key, sr.node]) ?? []);
            this.rowLevels = parsed?.rowLevels ?? [];
            this.columnLevels = parsed?.columnLevels ?? [];
            const hasLegend = !!parsed?.series.length;
            const percent = hasLegend && s.legend.stackMode === "percent";
            this.formattingSettings.legend.setSeries(hasLegend, []);
            this.formattingSettings.columns.setLegendState(hasLegend);
            this.formattingSettings.columns.setLegendHeaders([], false);
            // Expanded Axis hierarchy: Grouped display draws a bar per level (Format → Levels).
            const levelCols = parsed ? [...parsed.axisPath, parsed.axis] : [];
            const grouped = levelCols.length > 1 && s.category.hierarchy === "grouped";
            this.formattingSettings.category.setHierarchy(levelCols.length > 1, grouped);
            this.formattingSettings.category.setHostSort(parsed?.hostSort?.displayName ?? null);
            this.formattingSettings.levels.setLevels(grouped ? levelCols.map(col => col.displayName ?? "") : null);
            this.formattingSettings.bars.setLegendState(hasLegend, percent, grouped);
            this.formattingSettings.bars.setHierarchyState(levelCols.length > 1, grouped);
            this.formattingSettings.bars.setSingleBar(parsed?.singleBar ?? false);
            this.formattingSettings.setFxAxisBound(!(parsed?.singleBar ?? true));
            this.formattingSettings.target.setPercent(percent);
            this.formattingSettings.compare.setState(bound.has("compare"), bound.has("detail"), percent);
            this.formattingSettings.footer.setState();
            this.formattingSettings.extraFields.setExtras(parsed?.extraColumns.map(col => col.displayName ?? "") ?? []);
            this.formattingSettings.setColumnState(bound.has("detail"), bound.has("target"), bound.has("compare"),
                parsed?.extraColumns.length ?? 0);
            if (s.category.topN !== this.expandedTopN || !s.category.showAll) {
                this.expanded = false;
                this.expandedTopN = s.category.topN;
            }
            const { width, height } = options.viewport;
            this.parsed = parsed;
            this.viewport = options.viewport;

            if (!parsed) {
                this.renderedVmKey = "";
                this.renderIfChanged(`landing|${[...bound].sort().join(",")}`, () => renderLanding(this.root, bound));
            } else if (width < MIN_WIDTH || height < MIN_HEIGHT) {
                this.renderedVmKey = "";
                this.renderIfChanged("small", () => renderMessage(this.root, "Too small", "Enlarge the visual to show the bars"));
            } else {
                this.paletteColor = highContrast
                    ? (): string => palette.foreground.value
                    : (key: string): string => this.host.colorPalette.getColor(key).value;
                this.drawData();
            }
            this.applySelection(); // selection survives every rebuild (parent §P1)
            this.host.eventService.renderingFinished(options);
        } catch (e) {
            // Never leave the visual frozen (parent §4.3): report the failure and show it in place.
            const message = e instanceof Error ? e.message : String(e);
            this.host.eventService.renderingFailed(options, message);
            this.renderedKey = "";
            renderMessage(this.root, "Ranked Bar Card could not render", message, true);
        }
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        const model = this.formattingSettings;
        // No data: hide every card so constructor defaults are never persisted over the user's settings.
        for (const card of model.cards) {
            if (card !== model.subTotals) card.visible = this.hasData;
        }
        if (!model.compare.bound) model.compare.visible = false;
        if (!model.levels.active) model.levels.visible = false;
        if (!model.extraFields.active) model.extraFields.visible = false;
        if (this.settings) showThemeDefaults(model, this.dataView, this.settings.theme, this.fxSample);
        return this.formattingSettingsService.buildFormattingModel(model);
    }

    /** Builds the view model from the last parsed data and redraws when anything drawn changed. */
    private drawData(): void {
        const parsed = this.parsed, s = this.settings;
        if (!parsed || !s) return;
        const vm = buildViewModel(parsed, s, this.host.locale, this.paletteColor, { expanded: this.expanded, interactive: this.allowInteractions });
        if (!vm) {
            this.renderedVmKey = "";
            this.renderIfChanged("empty", () => renderMessage(this.root, "No data", "The current filters leave no values to show"));
            return;
        }
        this.rowsByKey = new Map(vm.rows.map(r => [r.key, r]));
        this.seriesByKey = new Map(vm.series.map(sr => [sr.key, sr]));
        if (parsed.series.length) {
            // One colour picker per drawn member, keyed by the member's own selector. With "Top N members" set to 0 a
            // field can bring thousands of members; past MAX_PICKERS they keep their theme colour, so the pane stays usable.
            this.formattingSettings.legend.setSeries(true, vm.series.slice(0, MAX_PICKERS).flatMap(sr => {
                const id = this.seriesId(sr.key);
                return sr.isOther || !id ? [] : [{ displayName: sr.label, selector: id.getSelector(), color: sr.color }];
            }));
            this.formattingSettings.columns.setLegendHeaders(vm.legendCols.slice(0, MAX_PICKERS).flatMap(col => {
                const id = this.seriesId(col.seriesKey);
                return col.isOther || !id ? [] : [{ displayName: col.header, selector: id.getSelector(), color: col.headerColor }];
            }), vm.legendCols.some(col => col.isOther));
        }
        // Tooltip builders are functions, which JSON.stringify skips: they never reach the DOM.
        const vmKey = JSON.stringify(vm);
        const animate = s.animate && vmKey !== this.renderedVmKey;
        const { width, height } = this.viewport;
        this.renderIfChanged(`${vmKey}|${JSON.stringify([s, width, height])}`, () => renderCard(this.root, vm, s, animate));
        this.renderedVmKey = vmKey;
        // Row gap only has an effect once the rows stop spreading (Fixed + scroll, or Fit to height that overflowed).
        const rows = this.root.querySelector<HTMLElement>(".rb-rows");
        this.formattingSettings.bars.setRowsSpread(s.bars.spacing === "fit" && !!rows && !rows.classList.contains("rb-overflow"));
    }

    private renderIfChanged(key: string, render: () => void): void {
        if (key === this.renderedKey && this.root.isConnected && this.root.firstChild) return;
        render();
        this.renderedKey = key;
    }

    /**
     * Capability defaults are not persisted for new reports, so the matrix engine
     * would emit no subtotal / grand-total nodes (parent §2.10, trap 3).
     * Persist both switches once; later updates see them in metadata and skip this.
     */
    private ensureSubtotals(dv: DataView): void {
        const st = dv.metadata?.objects?.subTotals;
        if (st?.rowSubtotals != null && st?.columnSubtotals != null) return;
        this.host.persistProperties({
            merge: [{ objectName: "subTotals", selector: STATIC_OBJECT, properties: { rowSubtotals: true, columnSubtotals: true } }]
        });
    }

    /* ───────────── Selection, cross-filtering, drillthrough ───────────── */

    /** Axis keys a bar stands for; "Other" stands for every row folded into it. */
    private rowMembers(rowKey: string): string[] {
        const row = this.rowsByKey.get(rowKey);
        return !row ? [] : row.isOther ? row.memberKeys : [rowKey];
    }

    /** Legend keys a series stands for; the "Other" series stands for every member folded into it. */
    private seriesMembers(seriesKey: string): string[] {
        const series = this.seriesByKey.get(seriesKey);
        return !series ? [] : series.isOther ? series.memberKeys : [seriesKey];
    }

    /** Adds a bar's Axis identity: every level of its path when the hierarchy is expanded. */
    private withRowPath(builder: ISelectionIdBuilder, path: DataViewMatrixNode[]): ISelectionIdBuilder {
        for (const node of path) builder = builder.withMatrixNode(node, this.rowLevels);
        return builder;
    }

    /** Axis identity of one bar (built on demand, cached per update). */
    private rowId(rowKey: string): ISelectionId | undefined {
        let id = this.idsByKey.get(rowKey);
        const path = this.rowPaths.get(rowKey);
        if (!id && path) {
            id = this.withRowPath(this.host.createSelectionIdBuilder(), path).createSelectionId();
            this.idsByKey.set(rowKey, id);
        }
        return id;
    }

    /** Legend identity of one member (built on demand, cached per update). */
    private seriesId(seriesKey: string): ISelectionId | undefined {
        let id = this.seriesIdByKey.get(seriesKey);
        const node = this.seriesNodes.get(seriesKey);
        if (!id && node) {
            id = this.host.createSelectionIdBuilder().withMatrixNode(node, this.columnLevels).createSelectionId();
            this.seriesIdByKey.set(seriesKey, id);
        }
        return id;
    }

    /** Axis + Legend identity of one segment (built on demand, cached per update). */
    private segmentId(rowKey: string, seriesKey: string): ISelectionId | undefined {
        const cacheKey = JSON.stringify([rowKey, seriesKey]);
        const cached = this.segmentIds.get(cacheKey);
        if (cached) return cached;
        const rowPath = this.rowPaths.get(rowKey), seriesNode = this.seriesNodes.get(seriesKey);
        if (!rowPath || !seriesNode) return undefined;
        const id = this.withRowPath(this.host.createSelectionIdBuilder(), rowPath)
            .withMatrixNode(seriesNode, this.columnLevels)
            .createSelectionId();
        this.segmentIds.set(cacheKey, id);
        return id;
    }

    private idsFor(t: Target): ISelectionId[] {
        let ids: (ISelectionId | undefined)[];
        if (t.kind === "row") ids = this.rowMembers(t.rowKey).map(k => this.rowId(k));
        else if (t.kind === "series") ids = this.seriesMembers(t.seriesKey).map(k => this.seriesId(k));
        else ids = this.rowMembers(t.rowKey).flatMap(r => this.seriesMembers(t.seriesKey).map(sk => this.segmentId(r, sk)));
        return ids.filter((id): id is ISelectionId => !!id);
    }

    /** What an event points at: a legend member in the header, one segment of a bar, or a bar. */
    private targetOf(node: EventTarget | null): Target | null {
        if (!(node instanceof Element)) return null;
        const legendItem = node.closest<HTMLElement>(".rb-legend-item");
        if (legendItem?.dataset.series) return { kind: "series", seriesKey: legendItem.dataset.series };
        const row = node.closest<HTMLElement>(".rb-row");
        if (!row?.dataset.key) return null;
        const segment = node.closest<HTMLElement>(".rb-seg");
        if (segment?.dataset.series) return { kind: "segment", rowKey: row.dataset.key, seriesKey: segment.dataset.series };
        return { kind: "row", rowKey: row.dataset.key };
    }

    /** Dims bars, segments and legend items outside the selection. Power BI's selection manager is the source of truth. */
    private applySelection(): void {
        const selected = new Set((this.selectionManager.getSelectionIds() as ISelectionId[]).map(id => id.getKey()));
        const allSelected = (ids: ISelectionId[]): boolean => ids.length > 0 && ids.every(id => selected.has(id.getKey()));
        const seriesOn = new Map<string, boolean>();
        const isSeriesOn = (sk: string): boolean => {
            if (!seriesOn.has(sk)) seriesOn.set(sk, selected.size > 0 && allSelected(this.idsFor({ kind: "series", seriesKey: sk })));
            return seriesOn.get(sk) === true;
        };

        const rows = Array.from(this.root.querySelectorAll<HTMLElement>(".rb-row")).map(el => {
            const rowKey = el.dataset.key ?? "";
            const rowOn = selected.size > 0 && allSelected(this.idsFor({ kind: "row", rowKey }));
            const segments = Array.from(el.querySelectorAll<HTMLElement>(".rb-seg")).map(seg => {
                const sk = seg.dataset.series ?? "";
                const on = rowOn || (selected.size > 0 && (isSeriesOn(sk) || allSelected(this.idsFor({ kind: "segment", rowKey, seriesKey: sk }))));
                return { seg, on };
            });
            return { el, rowOn, segments, anyOn: rowOn || segments.some(s => s.on) };
        });
        const anySelected = rows.some(r => r.anyOn);
        for (const r of rows) {
            r.el.classList.toggle("rb-dim", anySelected && !r.anyOn);
            r.el.setAttribute("aria-selected", String(r.rowOn));
            for (const s of r.segments) s.seg.classList.toggle("rb-dim", anySelected && r.anyOn && !s.on);
        }

        const legendItems = Array.from(this.root.querySelectorAll<HTMLElement>(".rb-legend-item"));
        const anySeries = legendItems.some(li => isSeriesOn(li.dataset.series ?? ""));
        for (const li of legendItems) li.classList.toggle("rb-dim", anySeries && !isSeriesOn(li.dataset.series ?? ""));
    }

    private select(t: Target, multi: boolean): void {
        const ids = this.idsFor(t);
        if (!ids.length) return;
        const current = new Set((this.selectionManager.getSelectionIds() as ISelectionId[]).map(id => id.getKey()));
        const onlyThis = !multi && current.size === ids.length && ids.every(id => current.has(id.getKey()));
        if (onlyThis) {
            this.clearSelection();
            return;
        }
        this.selectionManager.select(ids, multi).then(() => this.applySelection(), () => this.applySelection());
    }

    private clearSelection(): void {
        if (!this.selectionManager.hasSelection()) return;
        this.clearedAt = Date.now();
        this.selectionManager.clear().then(() => this.applySelection(), () => this.applySelection());
    }

    /**
     * Drillthrough scope (user-confirmed): a bar passes its Axis value; a segment passes Axis + Legend value;
     * a legend item passes its Legend value. "Other" and empty space get the visual-level menu.
     */
    private contextMenuId(t: Target | null): ISelectionId | undefined {
        if (!t) return undefined;
        const rowIsOther = t.kind !== "series" && !!this.rowsByKey.get(t.rowKey)?.isOther;
        const seriesIsOther = t.kind !== "row" && !!this.seriesByKey.get(t.seriesKey)?.isOther;
        if (t.kind === "row") return rowIsOther ? undefined : this.rowId(t.rowKey);
        if (t.kind === "series") return seriesIsOther ? undefined : this.seriesId(t.seriesKey);
        if (rowIsOther) return undefined;
        return seriesIsOther ? this.rowId(t.rowKey) : this.segmentId(t.rowKey, t.seriesKey);
    }

    private showContextMenu(t: Target | null, x: number, y: number): void {
        const id = this.contextMenuId(t) ?? this.host.createSelectionIdBuilder().createSelectionId();
        this.selectionManager.showContextMenu(id, { x, y });
    }

    /* ───────────── Tooltips ───────────── */

    private tooltipLines(t: Target): TooltipLine[] | null {
        if (t.kind === "series") return null;
        const row = this.rowsByKey.get(t.rowKey);
        if (!row) return null;
        if (t.kind === "row") return row.tooltip();
        return (row.segments?.find(sg => sg.seriesKey === t.seriesKey)?.tooltip ?? row.tooltip)();
    }

    private tooltipOptions(t: Target, e: PointerEvent): powerbi.extensibility.TooltipShowOptions | null {
        const lines = this.tooltipLines(t);
        if (!lines) return null;
        const rect = this.element.getBoundingClientRect();
        return {
            coordinates: [e.clientX - rect.left, e.clientY - rect.top],
            isTouchEvent: e.pointerType === "touch",
            dataItems: lines,
            identities: this.idsFor(t)
        };
    }

    private hideTooltip(): void {
        if (this.tooltipKey === null) return;
        this.tooltipKey = null;
        cancelAnimationFrame(this.tooltipFrame);
        this.host.tooltipService.hide({ immediately: true, isTouchEvent: false });
    }

    /* ───────────── Events (delegated on the root, so they survive rebuilds) ───────────── */

    private bindEvents(): void {
        this.root.addEventListener("click", e => {
            if (!this.allowInteractions) return;
            if (e.target instanceof Element && e.target.closest(".rb-more")) {
                this.expanded = !this.expanded;
                this.drawData();
                this.applySelection();
                this.root.querySelector<HTMLElement>(".rb-more")?.focus();
                return;
            }
            const t = this.targetOf(e.target);
            if (t) this.select(t, e.ctrlKey || e.metaKey);
            else this.clearSelection();
        });

        this.root.addEventListener("contextmenu", e => {
            if (!this.allowInteractions) return;
            e.preventDefault();
            this.hideTooltip();
            this.showContextMenu(this.targetOf(e.target), e.clientX, e.clientY);
        });

        this.root.addEventListener("keydown", e => {
            const legendItem = e.target instanceof Element ? e.target.closest<HTMLElement>(".rb-legend-item") : null;
            if (legendItem?.dataset.series && this.allowInteractions && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                this.select({ kind: "series", seriesKey: legendItem.dataset.series }, e.ctrlKey || e.metaKey);
                return;
            }
            const row = e.target instanceof Element ? e.target.closest<HTMLElement>(".rb-row") : null;
            if (!row?.dataset.key || !this.allowInteractions) return;
            const t: Target = { kind: "row", rowKey: row.dataset.key };
            if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                this.select(t, e.ctrlKey || e.metaKey);
            } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const next = e.key === "ArrowDown" ? row.nextElementSibling : row.previousElementSibling;
                if (next instanceof HTMLElement && next.classList.contains("rb-row")) {
                    row.tabIndex = -1;
                    next.tabIndex = 0;
                    next.focus();
                }
            } else if (e.key === "Escape") {
                this.clearSelection();
            } else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
                e.preventDefault();
                const rect = row.getBoundingClientRect();
                this.showContextMenu(t, rect.left + 16, rect.bottom);
            }
        });

        this.root.addEventListener("pointermove", e => {
            const t = this.targetOf(e.target);
            if (!t || t.kind === "series" || !this.host.tooltipService.enabled()) {
                this.hideTooltip();
                return;
            }
            const key = JSON.stringify(t);
            if (key !== this.tooltipKey) {
                const opts = this.tooltipOptions(t, e);
                if (!opts) return;
                this.tooltipKey = key;
                this.host.tooltipService.show(opts);
                return;
            }
            cancelAnimationFrame(this.tooltipFrame); // one move per frame (parent §P13)
            this.tooltipFrame = requestAnimationFrame(() => {
                const opts = this.tooltipOptions(t, e);
                if (opts && this.tooltipKey === key) this.host.tooltipService.move(opts);
            });
        });
        this.root.addEventListener("pointerleave", () => this.hideTooltip());
    }
}
