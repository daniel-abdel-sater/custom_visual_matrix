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
import { Colors, Message, Person, FlowUrls, IconLayout } from "./interfaces";
import { Renderer } from "./renderer";

export class Visual implements IVisual {
    private target: HTMLElement;
    private host: IVisualHost;
    private formattingSettings: VisualFormattingSettingsModel;
    private formattingSettingsService: FormattingSettingsService;
    private renderer: Renderer;
    private messages: Message[] = [];
    private people: Person[] = [];
    private lastObjects: powerbi.DataViewObjects = {};
    private hasData: boolean = false;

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
            this.hasData = !!(dv?.table?.columns?.length);

            if (dv) {
                this.lastObjects = { ...(dv.metadata?.objects ?? {}) };
                const mergedDv = {
                    ...dv,
                    metadata: { ...dv.metadata, objects: this.lastObjects },
                } as DataView;
                this.formattingSettings = this.formattingSettingsService
                    .populateFormattingSettingsModel(VisualFormattingSettingsModel, mergedDv);

                this.messages = this.extractMessages(dv);
                this.people = this.extractPeople(dv);
            }

            if (!this.hasData) {
                this.renderer.renderLandingPage();
                return;
            }

            const isDark = this.formattingSettings.colorSettings.darkMode.value === true;
            const colors = this.extractColors(isDark);
            const flowUrls: FlowUrls = {
                sendMessageUrl: this.formattingSettings.flowTriggers.sendMessageUrl.value ?? "",
                markReadUrl: this.formattingSettings.flowTriggers.markReadUrl.value ?? "",
            };
            const scale = this.computeScale();
            const iconLayout = this.extractIconLayout();

            this.renderer.render(this.messages, this.people, colors, flowUrls, scale, isDark, iconLayout);
        } finally {
            this.host.eventService.renderingFinished(options);
        }
    }

    // ── Messages extraction (from dataViews[0]) ───────────────────────
    private extractMessages(dv: DataView): Message[] {
        if (!dv?.table?.rows) return [];
        const cols = dv.table.columns;
        const rows = dv.table.rows;
        const colIdx = (role: string): number => cols.findIndex((c: any) => c.roles?.[role]);

        const iMsgId     = colIdx("messageId");
        const iSubject   = colIdx("messageSubject");
        const iBody      = colIdx("messageBody");
        const iSender    = colIdx("senderName");
        const iSenderEml = colIdx("senderEmail");
        const iRecipient = colIdx("recipientEmail");
        const iDate      = colIdx("createdAt");
        const iRead      = colIdx("isRead");

        const messages: Message[] = [];
        for (let i = 0; i < rows.length; i++) {
            const row = rows[i] as any[];
            // Skip rows without a messageId (person-only rows in cross-join)
            const msgId = iMsgId >= 0 ? row[iMsgId] : null;
            if (msgId == null || String(msgId).trim() === "") continue;

            const rawDate = iDate >= 0 ? row[iDate] : null;
            messages.push({
                id:              String(msgId),
                subject:         iSubject >= 0   ? String(row[iSubject] ?? "")       : "",
                message:         iBody >= 0      ? String(row[iBody] ?? "")          : "",
                sender_name:     iSender >= 0    ? String(row[iSender] ?? "")        : "",
                sender_email:    iSenderEml >= 0 ? String(row[iSenderEml] ?? "")     : "",
                recipient_email: iRecipient >= 0 ? String(row[iRecipient] ?? "")     : "",
                is_read:         iRead >= 0      ? Boolean(row[iRead])               : false,
                created_at:      rawDate instanceof Date ? rawDate : new Date(String(rawDate ?? Date.now())),
            });
        }
        return messages;
    }

    // ── People extraction — reads personEmail/personName/groupName columns ──
    private extractPeople(dv: DataView): Person[] {
        if (!dv?.table?.rows) return [];
        const cols = dv.table.columns;
        const rows = dv.table.rows;
        const colIdx = (role: string): number => cols.findIndex((c: any) => c.roles?.[role]);

        const iPName  = colIdx("personName");
        const iPEmail = colIdx("personEmail");
        const iGroup  = colIdx("groupName");

        const peopleMap = new Map<string, Person>();

        for (let i = 0; i < rows.length; i++) {
            const row = rows[i] as any[];
            const email = iPEmail >= 0 ? String(row[iPEmail] ?? "").toLowerCase().trim() : "";
            const name  = iPName >= 0  ? String(row[iPName] ?? "")  : "";
            const group = iGroup >= 0  ? String(row[iGroup] ?? "").trim() : "";
            if (!email) continue;

            const existing = peopleMap.get(email);
            if (existing) {
                if (group && !existing.groups.includes(group)) existing.groups.push(group);
            } else {
                peopleMap.set(email, { name, email, groups: group ? [group] : [] });
            }
        }

        return Array.from(peopleMap.values());
    }

    // ── Scale factor ────────────────────────────────────────────────────
    private computeScale(): number {
        const sc = this.formattingSettings.scaling;
        const mode = this.getScaleMode();
        if (mode === "fixed") return Number(sc.fixedScale.value) || 1;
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

    private extractIconLayout(): IconLayout {
        const il = this.formattingSettings.iconLayout;
        const readDropdown = (v: any, fallback: string): string =>
            (typeof v === "string" ? v : (v as any)?.value) ?? fallback;
        const dir = readDropdown(il.iconDirection.value, "horizontal");
        const pos = readDropdown(il.iconPosition.value, "top-left");
        const validPositions = ["top-left", "top-right", "top-center", "bottom-left", "bottom-right", "bottom-center"];
        return {
            direction: dir === "vertical" ? "vertical" : "horizontal",
            position: (validPositions.includes(pos) ? pos : "top-left") as any,
            gap: Number(il.iconGap.value) || 6,
            padTop: Number(il.iconPadTop.value) ?? 6,
            padBottom: Number(il.iconPadBottom.value) ?? 6,
            padLeft: Number(il.iconPadLeft.value) ?? 6,
            padRight: Number(il.iconPadRight.value) ?? 6,
        };
    }

    private extractColors(isDark: boolean): Colors {
        const s = this.formattingSettings.colorSettings;
        const base = isDark ? this.getDefaultColors(true) : this.getDefaultColors(false);
        const clr = (picker: any, fallback: string): string =>
            (picker?.value as { value?: string })?.value || fallback;
        return {
            containerBg: clr(s.containerBackground, base.containerBg),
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
                containerBg: "#0f1117",
                panelBg: "#1c1f27", panelBorder: "#2a2d3a", pageBg: "#111318",
                titleText: "#f1f5f9", bodyText: "#8b92a5", mutedText: "#4a5060",
                iconColor: "#8b92a5", badgeBg: "#3b82f6", badgeText: "#ffffff",
                accent: "#2563eb", inputBg: "#0f1117", inputBorder: "#343748", inputText: "#d1d5db",
            };
        }
        return {
            containerBg: "#f3f4f6",
            panelBg: "#ffffff", panelBorder: "#e5e7eb", pageBg: "#f3f4f6",
            titleText: "#111827", bodyText: "#6b7280", mutedText: "#9ca3af",
            iconColor: "#4b5563", badgeBg: "#3b82f6", badgeText: "#ffffff",
            accent: "#2563eb", inputBg: "#ffffff", inputBorder: "#e5e7eb", inputText: "#374151",
        };
    }

    // ── Format pane ─────────────────────────────────────────────────────
    public getFormattingModel(): powerbi.visuals.FormattingModel {
        const s = this.formattingSettings;
        (s.colorSettings as any).visible = this.hasData;
        (s.flowTriggers as any).visible = this.hasData;
        (s.scaling as any).visible = this.hasData;
        (s.iconLayout as any).visible = this.hasData;
        if (this.hasData) {
            const isAuto = this.getScaleMode() === "auto";
            s.scaling.slices = isAuto
                ? [s.scaling.scaleMode, s.scaling.referenceSize, s.scaling.minScale, s.scaling.maxScale]
                : [s.scaling.scaleMode, s.scaling.fixedScale];
        }
        return this.formattingSettingsService.buildFormattingModel(this.formattingSettings);
    }

    public destroy(): void {
        this.renderer.destroy();
    }
}
