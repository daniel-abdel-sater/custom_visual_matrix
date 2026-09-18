"use strict";

import "core-js/stable";
import "./../style/visual.less";
import powerbi from "powerbi-visuals-api";
import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";
import { Settings, VisualSettings, readSettings, showThemeDefaults, withHighContrast } from "./settings";
import { FxColors, boundRoles, parseMatrix } from "./dataParser";
import { ViewRow, buildViewModel } from "./model";
import { applyStyle, renderCard, renderLanding, renderMessage } from "./renderer";

import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import ISelectionManager = powerbi.extensibility.ISelectionManager;
import ISelectionId = powerbi.visuals.ISelectionId;
import ISandboxExtendedColorPalette = powerbi.extensibility.ISandboxExtendedColorPalette;
import DataView = powerbi.DataView;

/** Static (not data-bound) format object. Power BI expects `null` here; the API typings don't allow it. */
const STATIC_OBJECT = null as unknown as powerbi.data.Selector;

/** Below this size the card shows a hint instead of cramped bars. */
const MIN_WIDTH = 200;
const MIN_HEIGHT = 110;

/** selectionManager.clear() can trigger an update without a dataView (parent §5.2); ignore it for this long. */
const CLEAR_GRACE_MS = 1000;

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
    private allowInteractions = true;
    private clearedAt = 0;
    private tooltipKey: string | null = null;
    private tooltipFrame = 0;
    /** First row's fx colours, shown in the format pane swatches. */
    private fxSample: FxColors = {};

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
            this.formattingSettings = this.formattingSettingsService.populateFormattingSettingsModel(VisualSettings, dv);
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
            const parsed = dv && bound.has("axis") && bound.has("value") ? parseMatrix(dv) : null;
            this.hasData = parsed !== null;
            this.fxSample = parsed && !highContrast ? parsed.rows[0]?.fx ?? {} : {};
            this.idsByKey = new Map();
            this.rowsByKey = new Map();
            const { width, height } = options.viewport;

            if (!parsed) {
                this.renderIfChanged(`landing|${[...bound].sort().join(",")}`, () => renderLanding(this.root, bound));
            } else if (width < MIN_WIDTH || height < MIN_HEIGHT) {
                this.renderIfChanged("small", () => renderMessage(this.root, "Too small", "Enlarge the visual to show the bars"));
            } else {
                for (const row of parsed.rows) {
                    this.idsByKey.set(row.key, this.host.createSelectionIdBuilder().withMatrixNode(row.node, parsed.rowLevels).createSelectionId());
                }
                const paletteColor = highContrast
                    ? (): string => palette.foreground.value
                    : (key: string): string => this.host.colorPalette.getColor(key).value;
                const vm = buildViewModel(parsed, s, this.host.locale, paletteColor);
                if (!vm) {
                    this.renderIfChanged("empty", () => renderMessage(this.root, "No data", "The current filters leave no values to show"));
                } else {
                    this.rowsByKey = new Map(vm.rows.map(r => [r.key, r]));
                    this.renderIfChanged(JSON.stringify([vm, s, width, height]), () => renderCard(this.root, vm, s));
                }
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
        if (this.settings) showThemeDefaults(model, this.dataView, this.settings.theme, this.fxSample);
        return this.formattingSettingsService.buildFormattingModel(model);
    }

    private renderIfChanged(key: string, render: () => void): void {
        if (key === this.renderedKey) return;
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

    /** Selection ids for a row; "Other" stands for all the rows folded into it. */
    private idsFor(key: string): ISelectionId[] {
        const row = this.rowsByKey.get(key);
        if (!row) return [];
        const keys = row.isOther ? row.memberKeys : [key];
        return keys.map(k => this.idsByKey.get(k)).filter((id): id is ISelectionId => !!id);
    }

    /** Dims rows outside the current selection. Power BI's selection manager is the source of truth. */
    private applySelection(): void {
        const selected = new Set((this.selectionManager.getSelectionIds() as ISelectionId[]).map(id => id.getKey()));
        const rows = Array.from(this.root.querySelectorAll<HTMLElement>(".rb-row"));
        const isSelected = (el: HTMLElement): boolean => {
            const ids = this.idsFor(el.dataset.key ?? "");
            return ids.length > 0 && ids.every(id => selected.has(id.getKey()));
        };
        const states = rows.map(isSelected);
        const anySelected = states.some(Boolean);
        rows.forEach((el, i) => {
            el.classList.toggle("rb-dim", anySelected && !states[i]);
            el.setAttribute("aria-selected", String(states[i]));
        });
    }

    private selectRow(key: string, multi: boolean): void {
        const ids = this.idsFor(key);
        if (!ids.length) return;
        const current = new Set((this.selectionManager.getSelectionIds() as ISelectionId[]).map(id => id.getKey()));
        const onlyThis = !multi && current.size === ids.length && ids.every(id => current.has(id.getKey()));
        if (onlyThis) {
            this.clearSelection();
            return;
        }
        this.selectionManager.select(ids, multi).then(() => this.applySelection());
    }

    private clearSelection(): void {
        if (!this.selectionManager.hasSelection()) return;
        this.clearedAt = Date.now();
        this.selectionManager.clear().then(() => this.applySelection());
    }

    private showContextMenu(key: string | null, x: number, y: number): void {
        const row = key ? this.rowsByKey.get(key) : undefined;
        // A bar passes its Axis value (drillthrough filters on Axis only). "Other" and empty space get the visual-level menu.
        const id = row && !row.isOther ? this.idsByKey.get(row.key) : undefined;
        this.selectionManager.showContextMenu(id ?? this.host.createSelectionIdBuilder().createSelectionId(), { x, y });
    }

    /* ───────────── Tooltips ───────────── */

    private tooltipOptions(key: string, e: PointerEvent): powerbi.extensibility.TooltipShowOptions | null {
        const row = this.rowsByKey.get(key);
        if (!row) return null;
        const rect = this.element.getBoundingClientRect();
        return {
            coordinates: [e.clientX - rect.left, e.clientY - rect.top],
            isTouchEvent: e.pointerType === "touch",
            dataItems: row.tooltip,
            identities: this.idsFor(key)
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
        const rowOf = (target: EventTarget | null): HTMLElement | null =>
            target instanceof Element ? target.closest<HTMLElement>(".rb-row") : null;

        this.root.addEventListener("click", e => {
            if (!this.allowInteractions) return;
            const row = rowOf(e.target);
            if (row?.dataset.key) this.selectRow(row.dataset.key, e.ctrlKey || e.metaKey);
            else this.clearSelection();
        });

        this.root.addEventListener("contextmenu", e => {
            if (!this.allowInteractions) return;
            e.preventDefault();
            this.hideTooltip();
            this.showContextMenu(rowOf(e.target)?.dataset.key ?? null, e.clientX, e.clientY);
        });

        this.root.addEventListener("keydown", e => {
            const row = rowOf(e.target);
            if (!row?.dataset.key || !this.allowInteractions) return;
            if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                this.selectRow(row.dataset.key, e.ctrlKey || e.metaKey);
            } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const next = e.key === "ArrowDown" ? row.nextElementSibling : row.previousElementSibling;
                if (next instanceof HTMLElement) next.focus();
            } else if (e.key === "Escape") {
                this.clearSelection();
            } else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
                e.preventDefault();
                const rect = row.getBoundingClientRect();
                this.showContextMenu(row.dataset.key, rect.left + 16, rect.bottom);
            }
        });

        this.root.addEventListener("pointermove", e => {
            const key = rowOf(e.target)?.dataset.key ?? null;
            if (!key || !this.host.tooltipService.enabled()) {
                this.hideTooltip();
                return;
            }
            if (key !== this.tooltipKey) {
                const opts = this.tooltipOptions(key, e);
                if (!opts) return;
                this.tooltipKey = key;
                this.host.tooltipService.show(opts);
                return;
            }
            cancelAnimationFrame(this.tooltipFrame); // one move per frame (parent §P13)
            this.tooltipFrame = requestAnimationFrame(() => {
                const opts = this.tooltipOptions(key, e);
                if (opts && this.tooltipKey === key) this.host.tooltipService.move(opts);
            });
        });
        this.root.addEventListener("pointerleave", () => this.hideTooltip());
    }
}
