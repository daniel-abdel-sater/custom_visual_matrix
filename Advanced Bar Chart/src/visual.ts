"use strict";

import "core-js/stable";
import "./../style/visual.less";
import powerbi from "powerbi-visuals-api";
import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";
import { VisualSettings } from "./settings";

import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import DataView = powerbi.DataView;

/** Static (not data-bound) format object. Power BI expects `null` here; the API typings don't allow it. */
const STATIC_OBJECT = null as unknown as powerbi.data.Selector;

export class Visual implements IVisual {
    private readonly host: IVisualHost;
    private readonly root: HTMLElement;
    private readonly formattingSettingsService = new FormattingSettingsService();
    private settings = new VisualSettings();

    constructor(options?: VisualConstructorOptions) {
        if (!options) throw new Error("Ranked Bar Card: constructor options missing");
        this.host = options.host;
        this.root = document.createElement("div");
        this.root.className = "rb";
        options.element.appendChild(this.root);
    }

    public update(options: VisualUpdateOptions): void {
        this.host.eventService.renderingStarted(options);
        try {
            const dv = options.dataViews?.[0];
            this.settings = this.formattingSettingsService.populateFormattingSettingsModel(VisualSettings, dv);
            if (dv) this.ensureSubtotals(dv);
            this.renderScaffold(dv);
            this.host.eventService.renderingFinished(options);
        } catch (e) {
            // Never leave the visual frozen (parent §4.3): report the failure and show it in place.
            const message = e instanceof Error ? e.message : String(e);
            this.host.eventService.renderingFailed(options, message);
            this.renderError(message);
        }
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        return this.formattingSettingsService.buildFormattingModel(this.settings);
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

    private renderError(message: string): void {
        const box = document.createElement("div");
        box.className = "rb-error";
        box.textContent = `Ranked Bar Card could not render: ${message}`;
        this.root.replaceChildren(box);
    }

    /** Phase 0 smoke test: proves the matrix mapping delivers rows, legend columns and the grand total. */
    private renderScaffold(dv: DataView | undefined): void {
        const matrix = dv?.matrix;
        const rowNodes = matrix?.rows?.root?.children ?? [];
        const lines = [
            "Ranked Bar Card · scaffold",
            `Axis rows: ${rowNodes.filter(n => !n.isSubtotal).length}`,
            `Legend columns: ${(matrix?.columns?.root?.children ?? []).filter(n => !n.isSubtotal).length}`,
            `Measures: ${matrix?.valueSources?.length ?? 0}`,
            `Grand total node: ${rowNodes.some(n => n.isSubtotal) ? "yes" : "no"}`
        ];
        this.root.replaceChildren(...lines.map((text, i) => {
            const line = document.createElement("div");
            line.className = i === 0 ? "rb-scaffold-title" : "rb-scaffold-line";
            line.textContent = text;
            return line;
        }));
    }
}
