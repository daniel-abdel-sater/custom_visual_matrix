"use strict";

import powerbi from "powerbi-visuals-api";
import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";
import "./../style/visual.less";

import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import DataView = powerbi.DataView;

import { VisualFormattingSettingsModel } from "./settings";
import { Colors, Message, FlowUrls } from "./interfaces";
import { Renderer } from "./renderer";

export class Visual implements IVisual {
    private target: HTMLElement;
    private host: IVisualHost;
    private formattingSettings: VisualFormattingSettingsModel;
    private formattingSettingsService: FormattingSettingsService;
    private renderer: Renderer;
    private messages: Message[] = [];

    constructor(options: VisualConstructorOptions) {
        this.target = options.element;
        this.host = options.host;
        this.formattingSettingsService = new FormattingSettingsService();
        this.formattingSettings = new VisualFormattingSettingsModel();
        this.renderer = new Renderer(this.target);
    }

    public update(options: VisualUpdateOptions) {
        this.host.eventService.renderingStarted(options);
        try {
            const dv = options.dataViews?.[0];

            if (dv) {
                // Always populate from the dataView Power BI provides — it already
                // contains every persisted property value the user has ever saved.
                // Do NOT cache/merge objects manually; that fights against PBI's own
                // persistence mechanism and is the root cause of settings resetting.
                this.formattingSettings = this.formattingSettingsService
                    .populateFormattingSettingsModel(VisualFormattingSettingsModel, dv);

                this.messages = this.extractMessages(dv);
            }
            // If dv is null: formattingSettings keeps its last populated values.

            const isDark = this.formattingSettings.colorSettings.darkMode.value === true;
            const colors = this.extractColors(isDark);
            const flowUrls: FlowUrls = {
                sendMessageUrl: this.formattingSettings.flowTriggers.sendMessageUrl.value ?? "",
                markReadUrl: this.formattingSettings.flowTriggers.markReadUrl.value ?? "",
            };
            const scale = this.computeScale();

            this.renderer.render(this.messages, colors, flowUrls, scale, isDark);
        } finally {
            this.host.eventService.renderingFinished(options);
        }
    }

    // ── Scale factor ─────────────────────────────────────────────────────
    private computeScale(): number {
        const sc = this.formattingSettings.scaling;
        const mode = this.getScaleMode();

        if (mode === "fixed") {
            return Number(sc.fixedScale.value) || 1;
        }

        const dim = Math.max(this.target.clientWidth, this.target.clientHeight);
        const ref = Math.max(1, Number(sc.referenceSize.value) || 1200);
        const minS = Number(sc.minScale.value) || 1;
        const maxS = Number(sc.maxScale.value) || 2.5;
        return Math.max(minS, Math.min(maxS, dim / ref));
    }

    private getScaleMode(): string {
        const v = this.formattingSettings.scaling.scaleMode.value;
        if (typeof v === "string") return v;
        return (v as any)?.value ?? "auto";
    }

    private extractMessages(dv: DataView): Message[] {
        if (!dv?.table?.rows) return [];
        const columns = dv.table.columns;
        const rows = dv.table.rows;

        const colIndex: Record<string, number> = {};
        columns.forEach((col, i) => {
            const shortName = col.queryName?.split(".").pop()?.toLowerCase() ?? "";
            colIndex[shortName] = i;
        });

        const get = (row: any[], name: string) =>
            colIndex[name] !== undefined ? row[colIndex[name]] : null;

        return rows.map((row: any[]) => {
            const rawDate = get(row, "created_at");
            return {
                id: Number(get(row, "id") ?? 0),
                subject: String(get(row, "subject") ?? ""),
                message: String(get(row, "message") ?? ""),
                sender_name: String(get(row, "sender_name") ?? ""),
                sender_email: String(get(row, "sender_email") ?? ""),
                is_read: Boolean(get(row, "is_read")),
                created_at: rawDate instanceof Date ? rawDate : new Date(String(rawDate ?? Date.now())),
            };
        });
    }

    private extractColors(isDark: boolean): Colors {
        const s = this.formattingSettings.colorSettings;
        const base = isDark ? this.getDefaultColors(true) : this.getDefaultColors(false);
        const clr = (picker: any, fallback: string): string =>
            (picker?.value as { value?: string })?.value ?? fallback;

        return {
            panelBg:     clr(s.panelBackground, base.panelBg),
            panelBorder: clr(s.panelBorder, base.panelBorder),
            pageBg:      clr(s.pageBackground, base.pageBg),
            titleText:   clr(s.titleText, base.titleText),
            bodyText:    clr(s.bodyText, base.bodyText),
            mutedText:   clr(s.mutedText, base.mutedText),
            iconColor:   clr(s.iconColor, base.iconColor),
            badgeBg:     clr(s.badgeBackground, base.badgeBg),
            badgeText:   clr(s.badgeText, base.badgeText),
            accent:      clr(s.accentColor, base.accent),
            inputBg:     clr(s.inputBackground, base.inputBg),
            inputBorder: clr(s.inputBorder, base.inputBorder),
            inputText:   clr(s.inputText, base.inputText),
        };
    }

    private getDefaultColors(isDark: boolean): Colors {
        if (isDark) {
            return {
                panelBg: "#1c1f27", panelBorder: "#2a2d3a", pageBg: "#111318",
                titleText: "#f1f5f9", bodyText: "#8b92a5", mutedText: "#4a5060",
                iconColor: "#8b92a5", badgeBg: "#3b82f6", badgeText: "#ffffff",
                accent: "#2563eb", inputBg: "#0f1117", inputBorder: "#343748", inputText: "#d1d5db",
            };
        }
        return {
            panelBg: "#ffffff", panelBorder: "#e5e7eb", pageBg: "#f3f4f6",
            titleText: "#111827", bodyText: "#6b7280", mutedText: "#9ca3af",
            iconColor: "#4b5563", badgeBg: "#3b82f6", badgeText: "#ffffff",
            accent: "#2563eb", inputBg: "#ffffff", inputBorder: "#e5e7eb", inputText: "#374151",
        };
    }

    // ── Format pane ─────────────────────────────────────────────────────
    public getFormattingModel(): powerbi.visuals.FormattingModel {
        const s = this.formattingSettings;
        const isAuto = this.getScaleMode() === "auto";
        s.scaling.slices = isAuto
            ? [s.scaling.scaleMode, s.scaling.referenceSize, s.scaling.minScale, s.scaling.maxScale]
            : [s.scaling.scaleMode, s.scaling.fixedScale];
        return this.formattingSettingsService.buildFormattingModel(this.formattingSettings);
    }

    public destroy(): void {
        this.renderer.destroy();
    }
}
