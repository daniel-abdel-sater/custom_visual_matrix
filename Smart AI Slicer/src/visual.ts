"use strict";

import "./../style/visual.less";
import powerbi from "powerbi-visuals-api";
import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";

import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import ISelectionManager = powerbi.extensibility.ISelectionManager;
import ISelectionId = powerbi.visuals.ISelectionId;
import DataView = powerbi.DataView;

import { VisualFormattingSettingsModel } from "./settings";
import { multiTermMatch, containsMatch, exactMatch, fuzzyMatch } from "./FilterEngine";
import { ApiService } from "./ApiService";

type Mode = "contains" | "exact" | "fuzzy" | "ai";

interface ParsedRow {
    values: string[];
    selectionId: ISelectionId;
}

export class Visual implements IVisual {
    private host: IVisualHost;
    private root: HTMLDivElement;
    private selectionManager: ISelectionManager;
    private formattingSettingsService: FormattingSettingsService;
    private formattingSettings: VisualFormattingSettingsModel;
    private apiService: ApiService;

    private rows: ParsedRow[] = [];
    private uniqueValues: string[] = [];
    private fieldNames: string[] = [];
    private categories: powerbi.DataViewCategoryColumn[] = [];
    private hasData = false;
    private jsonFilterActive = false;

    private currentMode: Mode = "contains";
    private chips: string[] = [];
    private pendingInput = "";
    private aiQuery = "";
    private isLoading = false;
    private statusMessage = "";
    private statusIsError = false;
    private lastDataHash = "";
    private cache = new Map<string, string[]>();

    private inputEl: HTMLInputElement | null = null;
    private chipsContainer: HTMLDivElement | null = null;
    private statusEl: HTMLDivElement | null = null;
    private modeButtons: HTMLButtonElement[] = [];
    private searchBtn: HTMLButtonElement | null = null;
    private clearBtn: HTMLButtonElement | null = null;
    private debounceTimer = 0;
    private domBuilt = false;
    private modeInitialized = false;

    constructor(options?: VisualConstructorOptions) {
        if (!options) throw new Error("VisualConstructorOptions required");
        this.host = options.host;
        this.selectionManager = this.host.createSelectionManager();
        this.formattingSettingsService = new FormattingSettingsService();
        this.formattingSettings = new VisualFormattingSettingsModel();
        this.apiService = new ApiService();

        this.root = document.createElement("div");
        this.root.className = "smart-ai-slicer";
        options.element.appendChild(this.root);

        this.selectionManager.registerOnSelectCallback(() => {
            if (!this.selectionManager.hasSelection()) {
                this.chips = [];
                this.pendingInput = "";
                this.aiQuery = "";
                if (this.inputEl) this.inputEl.value = "";
                this.statusMessage = "";
                this.statusIsError = false;
                this.renderDynamic();
            }
        });
    }

    public update(options: VisualUpdateOptions): void {
        this.host.eventService.renderingStarted(options);
        try {
            const dv = options.dataViews?.[0];

            if (dv) {
                this.formattingSettings = this.formattingSettingsService
                    .populateFormattingSettingsModel(VisualFormattingSettingsModel, dv);
            }

            this.reconcileMode(dv);
            this.applySettings();

            const cats = dv?.categorical?.categories;
            if (!cats || cats.length === 0) {
                this.hasData = false;
                this.rows = [];
                this.uniqueValues = [];
                this.fieldNames = [];
                this.renderLandingPage();
                return;
            }

            try {
                this.parseData(dv!);
            } catch (e) {
                console.error("Smart AI Slicer: data parse error", e);
            }

            const hash = this.computeDataHash();
            if (hash !== this.lastDataHash) {
                this.lastDataHash = hash;
                this.cache.clear();
                if (this.hasActiveQuery()) {
                    this.executeFilter();
                }
            }

            if (!this.domBuilt) {
                this.buildDOM();
            }
            this.renderDynamic();
        } finally {
            this.host.eventService.renderingFinished(options);
        }
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        const s = this.formattingSettings;
        const isAuto = String(s.scaleCard.scaleMode.value?.value ?? "auto") === "auto";
        (s.scaleCard.refSize as any).visible = isAuto;
        (s.scaleCard.minScale as any).visible = isAuto;
        (s.scaleCard.maxScale as any).visible = isAuto;
        (s.scaleCard.fixedScale as any).visible = !isAuto;

        const model = this.formattingSettingsService.buildFormattingModel(s);
        if (!this.hasData) {
            for (const group of model.cards) {
                (group as any).visible = false;
            }
        }
        return model;
    }

    public destroy(): void {
        this.apiService.abort();
        if (this.debounceTimer) clearTimeout(this.debounceTimer);
    }

    // ── Data Parsing ──────────────────────────────────────────────────────

    private parseData(dv: DataView): void {
        const cats = dv.categorical!.categories!;
        this.categories = cats;
        const rowCount = cats[0].values.length;
        const maxRows = this.formattingSettings.aiSettingsCard.maxRows.value ?? 10000;
        const limit = Math.min(rowCount, maxRows);

        this.fieldNames = cats.map(c => c.source.displayName);
        const newRows: ParsedRow[] = [];
        const valSet = new Set<string>();

        for (let i = 0; i < limit; i++) {
            const values: string[] = [];
            for (const cat of cats) {
                const raw = cat.values[i];
                const str = raw instanceof Date
                    ? `${raw.getMonth() + 1}/${raw.getDate()}/${raw.getFullYear()}`
                    : raw != null ? String(raw) : "";
                values.push(str);
                if (str) valSet.add(str);
            }
            const selectionId = this.host.createSelectionIdBuilder()
                .withCategory(cats[0], i)
                .createSelectionId();
            newRows.push({ values, selectionId });
        }

        this.rows = newRows;
        this.uniqueValues = Array.from(valSet);
        this.hasData = newRows.length > 0;
    }

    private computeDataHash(): string {
        if (this.rows.length === 0) return "empty";
        const sample = this.rows.length <= 20
            ? this.rows
            : [
                ...this.rows.slice(0, 5),
                ...this.rows.slice(Math.floor(this.rows.length / 2) - 2, Math.floor(this.rows.length / 2) + 3),
                ...this.rows.slice(-5)
            ];
        return sample.map(r => r.values.join("\t")).join("|") + "_" + this.rows.length;
    }

    // ── Filter Execution ──────────────────────────────────────────────────

    private hasActiveQuery(): boolean {
        if (this.currentMode === "ai") return this.aiQuery.trim().length > 0;
        return this.chips.length > 0 || this.pendingInput.trim().length > 0;
    }

    private getActiveTerms(): string[] {
        const terms = [...this.chips];
        const pending = this.pendingInput.trim();
        if (pending) terms.push(pending);
        return terms;
    }

    private getCacheKey(): string {
        if (this.currentMode === "ai") return `ai:${this.aiQuery.trim()}`;
        const suffix = this.currentMode === "fuzzy"
            ? `:t${this.formattingSettings.aiSettingsCard.fuzzyThreshold.value ?? 0.35}`
            : "";
        return `${this.currentMode}${suffix}:${this.getActiveTerms().sort().join("|")}`;
    }

    private executeFilter(): void {
        if (!this.hasActiveQuery()) {
            this.clearAllFilters();
            this.statusMessage = "";
            this.statusIsError = false;
            this.renderDynamic();
            return;
        }

        const cacheKey = this.getCacheKey();
        const cached = this.cache.get(cacheKey);
        if (cached) {
            this.applyMatchedValues(cached);
            return;
        }

        if (this.currentMode === "ai") {
            this.executeAIFilter();
            return;
        }

        const terms = this.getActiveTerms();
        const threshold = this.formattingSettings.aiSettingsCard.fuzzyThreshold.value ?? 0.35;
        const matched = multiTermMatch(this.uniqueValues, terms, this.currentMode as "contains" | "exact" | "fuzzy", threshold);
        this.cache.set(cacheKey, matched);
        this.applyMatchedValues(matched);
    }

    private async executeAIFilter(): Promise<void> {
        const url = this.formattingSettings.aiSettingsCard.webhookUrl.value;
        if (!url || !url.trim()) {
            this.statusMessage = "Configure AI Webhook URL in format pane";
            this.statusIsError = true;
            this.clearAllFilters();
            this.renderDynamic();
            return;
        }

        this.isLoading = true;
        this.statusMessage = "Searching...";
        this.statusIsError = false;
        this.renderDynamic();

        try {
            const results = await this.apiService.search(url.trim(), this.aiQuery.trim(), this.fieldNames);
            const cacheKey = this.getCacheKey();
            this.cache.set(cacheKey, results);
            this.isLoading = false;
            this.applyMatchedValues(results);
        } catch (e: any) {
            this.isLoading = false;
            if (e?.name === "AbortError") return;
            this.statusMessage = e?.message || "AI search failed";
            this.statusIsError = true;
            this.clearAllFilters();
            this.renderDynamic();
        }
    }

    private applyMatchedValues(matched: string[]): void {
        if (matched.length === 0) {
            this.statusMessage = "No matching values found";
            this.statusIsError = false;
            this.applyNoMatchFilter();
            this.renderDynamic();
            return;
        }

        // Clear no-match JSON filter if it was active
        if (this.jsonFilterActive) {
            this.removeJsonFilter();
        }

        const matchSet = new Set(matched.map(v => v.toLowerCase()));
        const ids: ISelectionId[] = [];

        for (const row of this.rows) {
            for (const val of row.values) {
                if (matchSet.has(val.toLowerCase())) {
                    ids.push(row.selectionId);
                    break;
                }
            }
        }

        if (ids.length === 0) {
            this.statusMessage = "No matching rows found";
            this.statusIsError = false;
            this.applyNoMatchFilter();
        } else {
            this.statusMessage = `${ids.length} row${ids.length > 1 ? "s" : ""} matched`;
            this.statusIsError = false;
            this.selectionManager.select(ids, false);
        }
        this.renderDynamic();
    }

    // ── JSON Filter (for "no matches" blanking) ─────────────────────────

    private applyNoMatchFilter(): void {
        this.selectionManager.clear();
        if (this.categories.length === 0) return;
        const src = this.categories[0].source;
        const qn = src.queryName;
        const dotIdx = qn.lastIndexOf(".");
        const table = dotIdx >= 0 ? qn.substring(0, dotIdx) : qn;
        const filter = {
            $schema: "http://powerbi.com/product/schema#basic",
            target: { table: table, column: src.displayName },
            operator: "In",
            values: ["__no_match_sentinel__"],
            filterType: 1
        };
        (this.host as any).applyJsonFilter(filter, "general", "filter", 0);
        this.jsonFilterActive = true;
    }

    private removeJsonFilter(): void {
        if (!this.jsonFilterActive) return;
        (this.host as any).applyJsonFilter(null, "general", "filter", 1);
        this.jsonFilterActive = false;
    }

    private clearAllFilters(): void {
        this.selectionManager.clear();
        this.removeJsonFilter();
    }

    // ── Settings ──────────────────────────────────────────────────────────

    private applySettings(): void {
        const s = this.formattingSettings;
        const dark = s.appearanceCard.darkMode.value === true;
        this.root.classList.toggle("slicer-dark", dark);

        const scaleMode = s.scaleCard.scaleMode.value?.value ?? "auto";
        let scale: number;
        if (scaleMode === "fixed") {
            scale = Math.max(0.5, Math.min(4, s.scaleCard.fixedScale.value ?? 1));
        } else {
            const dim = Math.max(this.root.clientWidth, this.root.clientHeight);
            const ref = s.scaleCard.refSize.value ?? 600;
            const minS = s.scaleCard.minScale.value ?? 0.7;
            const maxS = s.scaleCard.maxScale.value ?? 2.5;
            scale = Math.max(minS, Math.min(maxS, dim / ref));
        }

        this.root.style.setProperty("--s", String(scale));
        this.root.style.setProperty("--input-fs", (14 * scale) + "px");
        this.root.style.setProperty("--btn-fs", (12 * scale) + "px");
        this.root.style.setProperty("--chip-fs", (11 * scale) + "px");
        this.root.style.setProperty("--status-fs", (11 * scale) + "px");
        this.root.style.setProperty("--pad", (10 * scale) + "px");
        this.root.style.setProperty("--gap", (6 * scale) + "px");
        this.root.style.setProperty("--chip-pad-v", (2 * scale) + "px");
        this.root.style.setProperty("--chip-pad-h", (8 * scale) + "px");
        this.root.style.setProperty("--chip-radius", (12 * scale) + "px");
        this.root.style.setProperty("--input-pad-v", (6 * scale) + "px");
        this.root.style.setProperty("--input-pad-h", (10 * scale) + "px");
        this.root.style.setProperty("--input-radius", (4 * scale) + "px");
        this.root.style.setProperty("--btn-pad-v", (6 * scale) + "px");
        this.root.style.setProperty("--btn-pad-h", (14 * scale) + "px");
        this.root.style.setProperty("--mode-pad", (4 * scale) + "px");
        this.root.style.setProperty("--spinner-size", (14 * scale) + "px");
        this.root.style.setProperty("--spinner-border", (2 * scale) + "px");
        this.root.style.setProperty("--landing-icon", (32 * scale) + "px");
        this.root.style.setProperty("--landing-title", (16 * scale) + "px");
        this.root.style.setProperty("--landing-desc", (12 * scale) + "px");

        // Compact toolbar mode — based on actual width, not scale
        // 4 buttons × ~70px min label width = 280px. Below that, switch to icons.
        const containerW = this.root.clientWidth;
        this.root.classList.toggle("compact-toolbar", containerW < 280);

        // User color overrides (empty string = use CSS default)
        const inputClr = (s.appearanceCard.inputTextColor.value as any)?.value ?? "";
        const chipClr = (s.appearanceCard.chipTextColor.value as any)?.value ?? "";
        const chipBg = (s.appearanceCard.chipBgColor.value as any)?.value ?? "";
        const statusClr = (s.appearanceCard.statusTextColor.value as any)?.value ?? "";
        this.root.style.setProperty("--input-color", inputClr || "");
        this.root.style.setProperty("--chip-color", chipClr || "");
        this.root.style.setProperty("--chip-bg", chipBg || "");
        this.root.style.setProperty("--status-color", statusClr || "");
    }

    // ── Mode Persistence (Pattern 39) ──────────────────────────────────────

    private reconcileMode(dv: DataView | undefined): void {
        const toolbarObj = dv?.metadata?.objects?.["toolbar"] as any;
        const storedMode = toolbarObj?.searchMode as string | undefined;
        const storedDefault = toolbarObj?.searchModeDefault as string | undefined;
        const formatPaneDefault = String(this.formattingSettings.aiSettingsCard.defaultMode.value?.value ?? "contains");

        if (!this.modeInitialized) {
            // First load: user override wins if it exists, otherwise use format pane default
            this.currentMode = (storedMode as Mode) ?? (formatPaneDefault as Mode);
            this.modeInitialized = true;
            // Persist reference to current format pane default
            this.persistMode(this.currentMode, formatPaneDefault);
            return;
        }

        // Author changed defaultMode in format pane → clear user override, adopt new default
        if (storedDefault != null && storedDefault !== formatPaneDefault) {
            this.currentMode = formatPaneDefault as Mode;
            this.persistMode(this.currentMode, formatPaneDefault);
            return;
        }

        // After init, trust in-memory currentMode (button click sets it).
        // Do NOT read from storedMode — dv.metadata.objects can return stale values
        // after persistProperties round-trip.
    }

    private persistMode(mode: Mode, formatPaneDefault: string): void {
        this.host.persistProperties({
            merge: [{
                objectName: "toolbar",
                properties: {
                    searchMode: mode,
                    searchModeDefault: formatPaneDefault
                },
                selector: {}
            }]
        });
    }

    // ── DOM Building ──────────────────────────────────────────────────────

    private buildDOM(): void {
        while (this.root.firstChild) this.root.removeChild(this.root.firstChild);

        // Chips container
        this.chipsContainer = document.createElement("div");
        this.chipsContainer.className = "chips-container";
        this.root.appendChild(this.chipsContainer);

        // Input row
        const inputRow = document.createElement("div");
        inputRow.className = "input-row";

        // Wrapper to position clear button inside the input
        const inputWrap = document.createElement("div");
        inputWrap.className = "input-wrap";

        this.inputEl = document.createElement("input");
        this.inputEl.type = "text";
        this.inputEl.className = "search-input";
        this.inputEl.placeholder = "Type to search...";
        inputWrap.appendChild(this.inputEl);

        this.clearBtn = document.createElement("button");
        this.clearBtn.className = "clear-btn";
        this.clearBtn.title = "Clear filter";
        this.clearBtn.textContent = "\u00D7";
        this.clearBtn.style.display = "none";
        inputWrap.appendChild(this.clearBtn);

        inputRow.appendChild(inputWrap);

        this.searchBtn = document.createElement("button");
        this.searchBtn.className = "search-btn";
        this.searchBtn.textContent = "Search";
        this.searchBtn.style.display = "none";
        inputRow.appendChild(this.searchBtn);

        this.root.appendChild(inputRow);

        // Mode toggle
        const modeRow = document.createElement("div");
        modeRow.className = "mode-row";
        const modes: { key: Mode; label: string; icon: string }[] = [
            { key: "contains", label: "Contains", icon: "\u2286" },
            { key: "exact", label: "Exact", icon: "=" },
            { key: "fuzzy", label: "Fuzzy", icon: "\u2248" },
            { key: "ai", label: "AI", icon: "\u2726" }
        ];
        this.modeButtons = [];
        for (const m of modes) {
            const btn = document.createElement("button");
            btn.className = "mode-btn";
            btn.title = m.label;
            btn.dataset.mode = m.key;

            const iconSpan = document.createElement("span");
            iconSpan.className = "mode-icon";
            iconSpan.textContent = m.icon;
            btn.appendChild(iconSpan);

            const labelSpan = document.createElement("span");
            labelSpan.className = "mode-label";
            labelSpan.textContent = m.label;
            btn.appendChild(labelSpan);

            btn.addEventListener("click", () => this.onModeChange(m.key));
            modeRow.appendChild(btn);
            this.modeButtons.push(btn);
        }
        this.root.appendChild(modeRow);

        // Status area
        this.statusEl = document.createElement("div");
        this.statusEl.className = "status-area";
        this.root.appendChild(this.statusEl);

        // Event listeners
        this.inputEl.addEventListener("input", () => {
            if (this.currentMode === "ai") {
                this.aiQuery = this.inputEl!.value;
                this.renderDynamic();
                return;
            }
            this.pendingInput = this.inputEl!.value;
            this.renderDynamic();
            this.debouncedFilter();
        });

        this.inputEl.addEventListener("keydown", (e: KeyboardEvent) => {
            if (this.currentMode === "ai") return;
            if (e.key === "Enter") {
                e.preventDefault();
                const val = this.inputEl!.value.trim();
                if (val && !this.chips.includes(val)) {
                    this.chips.push(val);
                    this.inputEl!.value = "";
                    this.pendingInput = "";
                    this.renderChips();
                    this.executeFilter();
                }
            }
            if (e.key === "Backspace" && this.inputEl!.value === "" && this.chips.length > 0) {
                this.chips.pop();
                this.renderChips();
                this.executeFilter();
            }
        });

        this.searchBtn.addEventListener("click", () => {
            if (this.currentMode === "ai" && this.aiQuery.trim()) {
                this.executeFilter();
            }
        });

        this.clearBtn.addEventListener("click", () => {
            this.resetAll();
        });

        this.domBuilt = true;
        this.syncModeUI();
    }

    private resetAll(): void {
        this.apiService.abort();
        if (this.debounceTimer) { clearTimeout(this.debounceTimer); this.debounceTimer = 0; }
        this.chips = [];
        this.pendingInput = "";
        this.aiQuery = "";
        if (this.inputEl) this.inputEl.value = "";
        this.isLoading = false;
        this.statusMessage = "";
        this.statusIsError = false;
        this.clearAllFilters();
        this.renderChips();
        this.renderDynamic();
    }

    private hasAnyInput(): boolean {
        if (this.currentMode === "ai") return this.aiQuery.trim().length > 0;
        return this.chips.length > 0 || this.pendingInput.trim().length > 0;
    }

    private renderLandingPage(): void {
        while (this.root.firstChild) this.root.removeChild(this.root.firstChild);
        this.domBuilt = false;
        this.inputEl = null;
        this.chipsContainer = null;
        this.statusEl = null;
        this.modeButtons = [];
        this.searchBtn = null;
        this.clearBtn = null;

        const landing = document.createElement("div");
        landing.className = "landing-page";

        const icon = document.createElement("div");
        icon.className = "landing-icon";
        icon.textContent = "\uD83D\uDD0D";
        landing.appendChild(icon);

        const title = document.createElement("div");
        title.className = "landing-title";
        title.textContent = "Smart AI Slicer";
        landing.appendChild(title);

        const desc = document.createElement("div");
        desc.className = "landing-desc";
        desc.textContent = "Add fields to Search Fields to start filtering";
        landing.appendChild(desc);

        this.root.appendChild(landing);
    }

    private renderChips(): void {
        if (!this.chipsContainer) return;
        while (this.chipsContainer.firstChild) this.chipsContainer.removeChild(this.chipsContainer.firstChild);

        for (let i = 0; i < this.chips.length; i++) {
            const chip = document.createElement("span");
            chip.className = "chip";

            const text = document.createElement("span");
            text.className = "chip-text";
            text.textContent = this.chips[i];
            chip.appendChild(text);

            const x = document.createElement("span");
            x.className = "chip-x";
            x.textContent = "\u00D7";
            const idx = i;
            x.addEventListener("click", () => {
                this.chips.splice(idx, 1);
                this.renderChips();
                this.executeFilter();
            });
            chip.appendChild(x);

            this.chipsContainer.appendChild(chip);
        }
    }

    private renderDynamic(): void {
        // Mode buttons
        for (const btn of this.modeButtons) {
            btn.classList.toggle("active", btn.dataset.mode === this.currentMode);
        }

        // Search button visibility
        if (this.searchBtn) {
            this.searchBtn.style.display = this.currentMode === "ai" ? "" : "none";
            this.searchBtn.disabled = this.isLoading;
            this.searchBtn.textContent = this.isLoading ? "..." : "Search";
        }

        // Clear button visibility (any input or active filter shows it)
        if (this.clearBtn) {
            this.clearBtn.style.display = this.hasAnyInput() ? "" : "none";
        }

        // Input placeholder
        if (this.inputEl) {
            this.inputEl.placeholder = this.currentMode === "ai"
                ? "Describe what you're looking for..."
                : "Type to search, Enter to add term...";
        }

        // Chips visibility
        if (this.chipsContainer) {
            this.chipsContainer.style.display = this.currentMode === "ai" ? "none" : "";
        }

        // Status
        if (this.statusEl) {
            while (this.statusEl.firstChild) this.statusEl.removeChild(this.statusEl.firstChild);

            if (this.isLoading) {
                const spinner = document.createElement("span");
                spinner.className = "spinner";
                this.statusEl.appendChild(spinner);
                const msg = document.createElement("span");
                msg.textContent = " Searching...";
                this.statusEl.appendChild(msg);
            } else if (this.statusMessage) {
                const msg = document.createElement("span");
                msg.className = this.statusIsError ? "status-error" : "status-info";
                msg.textContent = this.statusMessage;
                this.statusEl.appendChild(msg);
            }
        }
    }

    private syncModeUI(): void {
        if (this.currentMode !== "ai") {
            this.renderChips();
        }
        this.renderDynamic();
    }

    private onModeChange(mode: Mode): void {
        if (mode === this.currentMode) return;
        this.apiService.abort();
        if (this.debounceTimer) { clearTimeout(this.debounceTimer); this.debounceTimer = 0; }

        const prevMode = this.currentMode;
        this.currentMode = mode;
        this.isLoading = false;
        this.statusMessage = "";
        this.statusIsError = false;

        // Persist user's mode choice (Pattern 39)
        const formatPaneDefault = String(this.formattingSettings.aiSettingsCard.defaultMode.value?.value ?? "contains");
        this.persistMode(mode, formatPaneDefault);

        // Switching between local modes preserves chips; switching to/from AI clears
        if ((prevMode === "ai") !== (mode === "ai")) {
            this.chips = [];
            this.pendingInput = "";
            this.aiQuery = "";
            if (this.inputEl) this.inputEl.value = "";
            this.clearAllFilters();
        } else if (mode !== "ai" && this.hasActiveQuery()) {
            this.cache.clear();
            this.executeFilter();
            this.syncModeUI();
            return;
        }

        this.syncModeUI();
    }

    private debouncedFilter(): void {
        if (this.debounceTimer) clearTimeout(this.debounceTimer);
        this.debounceTimer = window.setTimeout(() => {
            this.debounceTimer = 0;
            this.executeFilter();
        }, 400);
    }
}
