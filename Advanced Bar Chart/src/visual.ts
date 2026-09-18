"use strict";

import "core-js/stable";
import "./../style/visual.less";
import powerbi from "powerbi-visuals-api";
import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";
import { Settings, VisualSettings, readSettings, showThemeDefaults } from "./settings";
import { boundRoles, parseMatrix } from "./dataParser";
import { buildViewModel } from "./model";
import { applyStyle, renderCard, renderLanding, renderMessage } from "./renderer";

import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import DataView = powerbi.DataView;

/** Static (not data-bound) format object. Power BI expects `null` here; the API typings don't allow it. */
const STATIC_OBJECT = null as unknown as powerbi.data.Selector;

/** Below this size the card shows a hint instead of cramped bars. */
const MIN_WIDTH = 200;
const MIN_HEIGHT = 110;

export class Visual implements IVisual {
    private readonly host: IVisualHost;
    private readonly root: HTMLElement;
    private readonly formattingSettingsService = new FormattingSettingsService();
    private formattingSettings = new VisualSettings();
    private settings: Settings | null = null;
    private dataView: DataView | undefined;
    private hasData = false;
    /** Everything the last render depended on; an identical key means the DOM is already current. */
    private renderedKey = "";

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
            this.dataView = dv;
            this.formattingSettings = this.formattingSettingsService.populateFormattingSettingsModel(VisualSettings, dv);
            const s = readSettings(this.formattingSettings, dv);
            this.settings = s;
            applyStyle(this.root, s); // always, before any render gate (parent §P33)

            if (dv) this.ensureSubtotals(dv);
            const bound = boundRoles(dv);
            const parsed = dv && bound.has("axis") && bound.has("value") ? parseMatrix(dv) : null;
            this.hasData = parsed !== null;
            const { width, height } = options.viewport;

            if (!parsed) {
                this.renderIfChanged(`landing|${[...bound].sort().join(",")}`, () => renderLanding(this.root, bound));
            } else if (width < MIN_WIDTH || height < MIN_HEIGHT) {
                this.renderIfChanged("small", () => renderMessage(this.root, "Too small", "Enlarge the visual to show the bars"));
            } else {
                const vm = buildViewModel(parsed, s, this.host.locale, key => this.host.colorPalette.getColor(key).value);
                if (!vm) {
                    this.renderIfChanged("empty", () => renderMessage(this.root, "No data", "The current filters leave no values to show"));
                } else {
                    this.renderIfChanged(JSON.stringify([vm, s, width, height]), () => renderCard(this.root, vm, s));
                }
            }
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
        if (this.settings) showThemeDefaults(model, this.dataView, this.settings.theme);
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
}
