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
import { multiTermMatch, containsMatch, exactMatch, fuzzyMatch, MatchResult } from "./FilterEngine";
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
    private uniqueByColumn: { name: string; values: string[] }[] = [];
    private fieldNames: string[] = [];
    private categories: powerbi.DataViewCategoryColumn[] = [];
    private defaultValues: Set<string> = new Set();
    private chipsInitialized = false;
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
    private cache = new Map<string, MatchResult>();

    private inputEl: HTMLInputElement | null = null;
    private chipsContainer: HTMLDivElement | null = null;
    private statusEl: HTMLDivElement | null = null;
    private modeRowEl: HTMLDivElement | null = null;
    private modeButtons: HTMLButtonElement[] = [];
    private searchBtn: HTMLButtonElement | null = null;
    private clearBtn: HTMLButtonElement | null = null;
    private suggestEl: HTMLDivElement | null = null;
    private suggestHighlight = -1;
    private suggestFlat: { col: string; val: string }[] = [];
    private posBadgeEl: HTMLButtonElement | null = null;
    private negBadgeEl: HTMLButtonElement | null = null;
    private chipsPopoverEl: HTMLDivElement | null = null;
    private popoverMode: "positive" | "negative" | null = null;
    private popoverOutsideHandler: ((e: MouseEvent) => void) | null = null;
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
                // Reconcile chips with persisted state + default selection (Pattern 39)
                this.reconcileChips(dv);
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
            // Re-apply mode visibility now that DOM exists (applySettings ran before buildDOM on first render)
            this.applyModeVisibility();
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
        this.teardownPopoverListeners();
    }

    // ── Data Parsing ──────────────────────────────────────────────────────

    private parseData(dv: DataView): void {
        const cats = dv.categorical!.categories!;
        this.categories = cats;
        const rowCount = cats[0].values.length;
        const maxRows = this.formattingSettings.aiSettingsCard.maxRows.value ?? 10000;
        const limit = Math.min(rowCount, maxRows);

        this.fieldNames = cats.map(c => c.source.displayName.trim());
        const newRows: ParsedRow[] = [];
        const valSet = new Set<string>();
        const perColumnSets: Set<string>[] = cats.map(() => new Set<string>());

        // Optional: defaultSelection Boolean measure (1/0 per row)
        const defaultMeasureCol = dv.categorical?.values?.[0];
        this.defaultValues = new Set<string>();

        for (let i = 0; i < limit; i++) {
            const values: string[] = [];
            for (let c = 0; c < cats.length; c++) {
                const cat = cats[c];
                const raw = cat.values[i];
                const str = raw instanceof Date
                    ? `${raw.getMonth() + 1}/${raw.getDate()}/${raw.getFullYear()}`
                    : raw != null ? String(raw) : "";
                values.push(str);
                if (str) {
                    valSet.add(str);
                    perColumnSets[c].add(str);
                }
            }
            const selectionId = this.host.createSelectionIdBuilder()
                .withCategory(cats[0], i)
                .createSelectionId();
            newRows.push({ values, selectionId });

            // Default Selection measure: if row evaluates to 1, add first-category value as default chip
            if (defaultMeasureCol) {
                const dv = defaultMeasureCol.values[i];
                if (dv != null && Number(dv) === 1) {
                    const chipVal = values[0]?.trim();
                    if (chipVal) this.defaultValues.add(chipVal);
                }
            }
        }

        this.rows = newRows;
        this.uniqueValues = Array.from(valSet);
        this.uniqueByColumn = cats.map((c, idx) => ({
            name: c.source.displayName.trim(),
            values: Array.from(perColumnSets[idx]).sort()
        }));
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
        // Include filter-affecting settings so toggling them invalidates cached results
        const s = this.formattingSettings;
        const settingsPart = [
            s.modeVisibilityCard.enableNegation.value === true ? "neg" : "",
            s.aiSettingsCard.fuzzyThreshold.value ?? ""
        ].join(":");
        return sample.map(r => r.values.join("\t")).join("|") + "_" + this.rows.length + "_" + settingsPart;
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
        const negSuffix = this.formattingSettings.modeVisibilityCard.enableNegation.value === true ? ":neg" : "";
        return `${this.currentMode}${suffix}${negSuffix}:${this.getActiveTerms().sort().join("|")}`;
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
        const negationEnabled = this.formattingSettings.modeVisibilityCard.enableNegation.value === true;
        const matched = multiTermMatch(this.uniqueValues, terms, this.currentMode as "contains" | "exact" | "fuzzy", threshold, negationEnabled);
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
            const aiResult: MatchResult = { matched: results, excluded: [], matchAll: false };
            this.cache.set(cacheKey, aiResult);
            this.isLoading = false;
            this.applyMatchedValues(aiResult);
        } catch (e: any) {
            this.isLoading = false;
            if (e?.name === "AbortError") return;
            this.statusMessage = e?.message || "AI search failed";
            this.statusIsError = true;
            this.clearAllFilters();
            this.renderDynamic();
        }
    }

    private applyMatchedValues(result: MatchResult): void {
        const { matched, excluded, matchAll } = result;

        // Nothing to match AND no exclusion AND no match-all → show "no results"
        if (matched.length === 0 && excluded.length === 0 && !matchAll) {
            this.statusMessage = "No matching values found";
            this.statusIsError = false;
            this.applyNoMatchFilter();
            this.renderDynamic();
            return;
        }

        if (this.jsonFilterActive) this.removeJsonFilter();

        const matchSet = new Set(matched.map(v => v.toLowerCase().trim()));
        const excludeSet = new Set(excluded.map(v => v.toLowerCase().trim()));
        const ids: ISelectionId[] = [];

        for (const row of this.rows) {
            // Exclusion at the ROW level: any column value in excludeSet → skip row
            let hasExcluded = false;
            let hasMatch = matchAll;  // if no positives, every row is a candidate
            for (const val of row.values) {
                const lower = val.toLowerCase().trim();
                if (excludeSet.size > 0 && excludeSet.has(lower)) {
                    hasExcluded = true;
                    break;
                }
                if (!hasMatch && matchSet.has(lower)) {
                    hasMatch = true;
                }
            }
            if (!hasExcluded && hasMatch) ids.push(row.selectionId);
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
        // bgColor removed from UI — PBI's built-in Background setting controls the canvas.
        // const bgClr = (s.appearanceCard.bgColor.value as any)?.value ?? "";
        const searchBg = (s.appearanceCard.searchBgColor.value as any)?.value ?? "";
        this.root.style.setProperty("--input-color", inputClr || "");
        this.root.style.setProperty("--chip-color", chipClr || "");
        this.root.style.setProperty("--chip-bg", chipBg || "");
        this.root.style.setProperty("--status-color", statusClr || "");
        // this.root.style.setProperty("--bg-color", bgClr || "");
        this.root.style.setProperty("--search-bg", searchBg || "");

        // Mode button visibility — hide buttons whose toggle is off
        this.applyModeVisibility();
    }

    private isModeVisible(mode: Mode): boolean {
        const v = this.formattingSettings.modeVisibilityCard;
        switch (mode) {
            case "contains": return v.showContains.value === true;
            case "exact": return v.showExact.value === true;
            case "fuzzy": return v.showFuzzy.value === true;
            case "ai": return v.showAI.value === true;
        }
    }

    private applyModeVisibility(): void {
        // Toggle each button's display
        let anyVisible = false;
        for (const btn of this.modeButtons) {
            const mode = btn.dataset.mode as Mode;
            const visible = this.isModeVisible(mode);
            btn.style.display = visible ? "" : "none";
            if (visible) anyVisible = true;
        }

        // Hide the entire mode row when no buttons are visible — frees its flex space
        // for the input row to absorb
        if (this.modeRowEl) {
            this.modeRowEl.style.display = anyVisible ? "" : "none";
        }
        // [fit-container] disabled — input no longer absorbs the freed space
        // this.root.classList.toggle("no-modes", !anyVisible);

        // If currentMode is now hidden, fall back to the first visible mode
        if (!this.isModeVisible(this.currentMode)) {
            const fallback = (["contains", "exact", "fuzzy", "ai"] as Mode[])
                .find(m => this.isModeVisible(m));
            if (fallback && fallback !== this.currentMode) {
                this.currentMode = fallback;
                // Clear stale state from the previous mode
                this.chips = [];
                this.pendingInput = "";
                this.aiQuery = "";
                if (this.inputEl) this.inputEl.value = "";
                this.clearAllFilters();
                this.statusMessage = "";
                this.statusIsError = false;
                this.syncModeUI();
            }
        }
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

    // ── Chip Persistence + Default Selection Reconciliation (Pattern 39) ──────

    private reconcileChips(dv: DataView | undefined): void {
        // Only local modes have chips
        if (this.currentMode === "ai") return;

        const toolbar = dv?.metadata?.objects?.["toolbar"] as any;
        const storedChipsJson = toolbar?.chipsJson as string | undefined;
        const storedDefaultsHash = toolbar?.defaultValuesHash as string | undefined;

        const currentDefaultsHash = Array.from(this.defaultValues).sort().join("|");
        const currentChipsHash = this.chips.slice().sort().join("|");

        if (!this.chipsInitialized) {
            if (storedChipsJson && storedChipsJson.length > 0) {
                try {
                    const restored = JSON.parse(storedChipsJson);
                    if (Array.isArray(restored)) this.chips = restored.map(String);
                } catch { /* ignore */ }
            } else if (this.defaultValues.size > 0) {
                this.chips = Array.from(this.defaultValues);
            }
            this.chipsInitialized = true;
            this.persistChipsState(currentDefaultsHash);
            if (this.chips.length > 0) this.executeFilter();
            return;
        }

        // Subsequent updates: re-apply defaults ONLY if the measure output changed
        // AND user hasn't overridden (their chips still match the old default set)
        if (storedDefaultsHash !== undefined && storedDefaultsHash !== currentDefaultsHash) {
            if (currentChipsHash === storedDefaultsHash) {
                this.chips = Array.from(this.defaultValues);
                this.persistChipsState(currentDefaultsHash);
                this.executeFilter();
            }
        }
    }

    private persistChipsState(defaultsHash?: string): void {
        const dHash = defaultsHash ?? Array.from(this.defaultValues).sort().join("|");
        this.host.persistProperties({
            merge: [{
                objectName: "toolbar",
                properties: {
                    chipsJson: JSON.stringify(this.chips),
                    defaultValuesHash: dHash
                },
                selector: {}
            }]
        });
    }

    // ── DOM Building ──────────────────────────────────────────────────────

    private buildDOM(): void {
        while (this.root.firstChild) this.root.removeChild(this.root.firstChild);

        // Input row (top)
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

        // Counter badges — positive (blue) + negative (red)
        this.posBadgeEl = document.createElement("button");
        this.posBadgeEl.className = "chip-badge chip-badge--pos";
        this.posBadgeEl.title = "Included values";
        this.posBadgeEl.style.display = "none";
        this.posBadgeEl.addEventListener("mousedown", (e) => {
            e.preventDefault();
            this.togglePopover("positive");
        });
        inputWrap.appendChild(this.posBadgeEl);

        this.negBadgeEl = document.createElement("button");
        this.negBadgeEl.className = "chip-badge chip-badge--neg";
        this.negBadgeEl.title = "Excluded values";
        this.negBadgeEl.style.display = "none";
        this.negBadgeEl.addEventListener("mousedown", (e) => {
            e.preventDefault();
            this.togglePopover("negative");
        });
        inputWrap.appendChild(this.negBadgeEl);

        this.clearBtn = document.createElement("button");
        this.clearBtn.className = "clear-btn";
        this.clearBtn.title = "Clear filter";
        this.clearBtn.textContent = "\u00D7";
        this.clearBtn.style.display = "none";
        inputWrap.appendChild(this.clearBtn);

        // Suggestions dropdown (anchored to input-wrap)
        this.suggestEl = document.createElement("div");
        this.suggestEl.className = "suggest-dropdown";
        this.suggestEl.style.display = "none";
        this.suggestEl.addEventListener("wheel", (e) => e.stopPropagation(), { passive: false });
        inputWrap.appendChild(this.suggestEl);

        // Chip popover (shows list of pos/neg chips)
        this.chipsPopoverEl = document.createElement("div");
        this.chipsPopoverEl.className = "chips-popover";
        this.chipsPopoverEl.style.display = "none";
        this.chipsPopoverEl.addEventListener("wheel", (e) => e.stopPropagation(), { passive: false });
        inputWrap.appendChild(this.chipsPopoverEl);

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
        this.modeRowEl = modeRow;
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

        // Chips container (fills remaining vertical space)
        this.chipsContainer = document.createElement("div");
        this.chipsContainer.className = "chips-container";
        this.root.appendChild(this.chipsContainer);

        // Status area (bottom)
        this.statusEl = document.createElement("div");
        this.statusEl.className = "status-area";
        this.root.appendChild(this.statusEl);

        // Event listeners
        this.inputEl.addEventListener("focus", () => {
            this.updateSuggestions();
        });

        this.inputEl.addEventListener("blur", () => {
            // Delay to allow click events on suggestions to fire first
            setTimeout(() => this.closeSuggestions(), 150);
        });

        this.inputEl.addEventListener("input", () => {
            if (this.currentMode === "ai") {
                this.aiQuery = this.inputEl!.value;
                this.renderDynamic();
                this.updateSuggestions();
                return;
            }
            this.pendingInput = this.inputEl!.value;
            this.renderDynamic();
            this.updateSuggestions();
            this.debouncedFilter();
        });

        this.inputEl.addEventListener("paste", (e: ClipboardEvent) => {
            // AI mode: native paste (fills input with full text)
            if (this.currentMode === "ai") return;

            const raw = e.clipboardData?.getData("text") ?? "";
            // Detect separator: newline takes precedence over comma
            const hasNewline = /\r?\n/.test(raw);
            const hasComma = raw.includes(",");
            if (!hasNewline && !hasComma) return; // single term — default paste

            e.preventDefault();
            const sep = hasNewline ? /\r?\n/ : ",";
            const terms = raw.split(sep)
                .map(t => t.trim())
                .filter(t => t.length > 0 && !this.chips.includes(t));

            if (terms.length === 0) return;
            this.chips.push(...terms);
            this.inputEl!.value = "";
            this.pendingInput = "";
            this.renderChips();
            this.renderDynamic();
            this.closeSuggestions();
            this.executeFilter();
            this.persistChipsState();
        });

        this.inputEl.addEventListener("keydown", (e: KeyboardEvent) => {
            // Close popover on Escape
            if (e.key === "Escape" && this.popoverMode !== null) {
                e.preventDefault();
                this.closePopover();
                return;
            }
            // Suggestions keyboard navigation — active when dropdown is open
            if (this.suggestEl && this.suggestEl.style.display !== "none" && this.suggestFlat.length > 0) {
                if (e.key === "ArrowDown") {
                    e.preventDefault();
                    this.suggestHighlight = Math.min(this.suggestHighlight + 1, this.suggestFlat.length - 1);
                    this.renderSuggestions();
                    return;
                }
                if (e.key === "ArrowUp") {
                    e.preventDefault();
                    this.suggestHighlight = Math.max(this.suggestHighlight - 1, 0);
                    this.renderSuggestions();
                    return;
                }
                if (e.key === "Escape") {
                    e.preventDefault();
                    this.closeSuggestions();
                    return;
                }
                if (e.key === "Enter" && this.suggestHighlight >= 0) {
                    e.preventDefault();
                    const pick = this.suggestFlat[this.suggestHighlight];
                    this.applySuggestion(pick.val);
                    return;
                }
            }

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
                    this.closeSuggestions();
                    this.persistChipsState();
                }
            }
            if (e.key === "Backspace" && this.inputEl!.value === "" && this.chips.length > 0) {
                this.chips.pop();
                this.renderChips();
                this.executeFilter();
                this.persistChipsState();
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
        this.persistChipsState();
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
        this.modeRowEl = null;
        this.searchBtn = null;
        this.clearBtn = null;
        this.suggestEl = null;
        this.suggestFlat = [];
        this.suggestHighlight = -1;
        this.posBadgeEl = null;
        this.negBadgeEl = null;
        this.chipsPopoverEl = null;
        this.popoverMode = null;
        this.teardownPopoverListeners();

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

    private isChipNegative(chip: string): boolean {
        const negationOn = this.formattingSettings?.modeVisibilityCard?.enableNegation?.value === true;
        return negationOn && /^[!-]\S/.test(chip);
    }

    private renderChips(): void {
        // Keep legacy chipsContainer empty (badges take its role now)
        if (this.chipsContainer) {
            while (this.chipsContainer.firstChild) this.chipsContainer.removeChild(this.chipsContainer.firstChild);
        }
        this.renderBadges();
        // If popover is open, refresh its contents to match the new chip set
        if (this.popoverMode !== null) this.renderPopover();
    }

    private renderBadges(): void {
        if (!this.posBadgeEl || !this.negBadgeEl) return;

        const negationOn = this.formattingSettings?.modeVisibilityCard?.enableNegation?.value === true;
        let posCount = 0;
        let negCount = 0;
        for (const c of this.chips) {
            if (negationOn && /^[!-]\S/.test(c)) negCount++;
            else posCount++;
        }

        // Positive badge
        this.posBadgeEl.textContent = String(posCount);
        this.posBadgeEl.style.display = posCount > 0 ? "" : "none";
        this.posBadgeEl.classList.toggle("active", this.popoverMode === "positive");

        // Negative badge
        this.negBadgeEl.textContent = String(negCount);
        this.negBadgeEl.style.display = negCount > 0 ? "" : "none";
        this.negBadgeEl.classList.toggle("active", this.popoverMode === "negative");

        // Animate count change via pop class
        this.posBadgeEl.classList.remove("pop");
        this.negBadgeEl.classList.remove("pop");
        // Force reflow to restart animation
        // eslint-disable-next-line @typescript-eslint/no-unused-expressions
        void this.posBadgeEl.offsetWidth;
        this.posBadgeEl.classList.add("pop");
        // eslint-disable-next-line @typescript-eslint/no-unused-expressions
        void this.negBadgeEl.offsetWidth;
        this.negBadgeEl.classList.add("pop");
    }

    private togglePopover(mode: "positive" | "negative"): void {
        if (this.popoverMode === mode) {
            this.closePopover();
        } else {
            this.popoverMode = mode;
            this.renderPopover();
            this.openPopoverListeners();
            this.renderBadges();
        }
    }

    private closePopover(): void {
        this.popoverMode = null;
        if (this.chipsPopoverEl) this.chipsPopoverEl.style.display = "none";
        this.teardownPopoverListeners();
        this.renderBadges();
    }

    private openPopoverListeners(): void {
        this.teardownPopoverListeners();
        // Close on outside click — the click target must not be inside inputWrap
        const handler = (e: MouseEvent) => {
            const target = e.target as Node;
            const wrap = this.inputEl?.parentElement; // input-wrap
            if (wrap && !wrap.contains(target)) {
                this.closePopover();
            }
        };
        this.popoverOutsideHandler = handler;
        // Delay attachment so the click that opened it doesn't immediately close it
        setTimeout(() => document.addEventListener("mousedown", handler, true), 0);
    }

    private teardownPopoverListeners(): void {
        if (this.popoverOutsideHandler) {
            document.removeEventListener("mousedown", this.popoverOutsideHandler, true);
            this.popoverOutsideHandler = null;
        }
    }

    private renderPopover(): void {
        if (!this.chipsPopoverEl || this.popoverMode === null) return;
        while (this.chipsPopoverEl.firstChild) this.chipsPopoverEl.removeChild(this.chipsPopoverEl.firstChild);

        const isNeg = this.popoverMode === "negative";
        const header = document.createElement("div");
        header.className = "chips-popover-header";
        header.textContent = isNeg ? "Excluded values" : "Included values";
        this.chipsPopoverEl.appendChild(header);

        const list = document.createElement("div");
        list.className = "chips-popover-list";

        // Collect indices of matching chips (preserve original order)
        const indices: number[] = [];
        for (let i = 0; i < this.chips.length; i++) {
            const chipIsNeg = this.isChipNegative(this.chips[i]);
            if (chipIsNeg === isNeg) indices.push(i);
        }

        if (indices.length === 0) {
            const empty = document.createElement("div");
            empty.className = "chips-popover-empty";
            empty.textContent = isNeg ? "No excluded values" : "No included values";
            this.chipsPopoverEl.appendChild(empty);
            this.chipsPopoverEl.style.display = "";
            return;
        }

        for (const idx of indices) {
            const chipValue = this.chips[idx];
            const row = document.createElement("div");
            row.className = "chips-popover-item" + (isNeg ? " chips-popover-item--neg" : "");

            const text = document.createElement("span");
            text.className = "chips-popover-text";
            // Display: strip prefix for negative chips so user sees just the value
            text.textContent = isNeg ? chipValue.slice(1) : chipValue;
            row.appendChild(text);

            // Double-click to edit
            text.addEventListener("dblclick", (e) => {
                e.stopPropagation();
                // Close popover first so the edit UI is visible
                this.closePopover();
                // Re-render chips in chipsContainer temporarily so beginChipEdit has a chip element
                // Simplest: just replace in-place via prompt-less edit. Since chips don't render anymore,
                // we'll just trigger an inline prompt here by reusing the chip edit pattern.
                this.editChipInline(idx, row, text);
            });

            const x = document.createElement("span");
            x.className = "chips-popover-x";
            x.textContent = "\u00D7";
            x.title = "Remove";
            x.addEventListener("mousedown", (e) => {
                e.preventDefault();
                this.chips.splice(idx, 1);
                this.renderChips();
                this.executeFilter();
                this.persistChipsState();
                // If list now empty, close popover
                const remaining = this.chips.filter(c => this.isChipNegative(c) === isNeg).length;
                if (remaining === 0) this.closePopover();
            });
            row.appendChild(x);

            list.appendChild(row);
        }

        this.chipsPopoverEl.appendChild(list);
        this.chipsPopoverEl.style.display = "";
    }

    private editChipInline(index: number, rowEl: HTMLElement, textEl: HTMLElement): void {
        if (index < 0 || index >= this.chips.length) return;
        const original = this.chips[index];

        textEl.style.display = "none";

        const editInput = document.createElement("input");
        editInput.type = "text";
        editInput.className = "chip-edit-input";
        editInput.value = original;
        editInput.spellcheck = false;
        rowEl.insertBefore(editInput, textEl);

        let finished = false;
        const finish = (save: boolean) => {
            if (finished) return;
            finished = true;
            if (save) {
                const raw = editInput.value.trim();
                if (raw.length === 0) {
                    this.chips.splice(index, 1);
                } else if (raw !== original && this.chips.some((c, i) => i !== index && c === raw)) {
                    this.chips.splice(index, 1);
                } else {
                    this.chips[index] = raw;
                }
                this.renderChips();
                this.executeFilter();
                this.persistChipsState();
                // Re-open the popover in the same mode so user sees the update
                if (this.popoverMode === null) {
                    // If popover was closed, no need to reopen; chips are persisted in badges
                }
            } else {
                editInput.remove();
                textEl.style.display = "";
            }
        };

        editInput.addEventListener("keydown", (e: KeyboardEvent) => {
            if (e.key === "Enter") { e.preventDefault(); finish(true); }
            else if (e.key === "Escape") { e.preventDefault(); finish(false); }
        });
        editInput.addEventListener("blur", () => finish(true));

        requestAnimationFrame(() => {
            editInput.focus();
            editInput.select();
        });
    }

    private beginChipEdit(index: number, chipEl: HTMLElement, textEl: HTMLElement): void {
        if (index < 0 || index >= this.chips.length) return;
        const original = this.chips[index];

        // Hide the text span while editing
        textEl.style.display = "none";

        const editInput = document.createElement("input");
        editInput.type = "text";
        editInput.className = "chip-edit-input";
        editInput.value = original;
        editInput.spellcheck = false;
        chipEl.insertBefore(editInput, textEl);

        let finished = false;
        const finish = (save: boolean) => {
            if (finished) return;
            finished = true;

            if (save) {
                const raw = editInput.value.trim();
                if (raw.length === 0) {
                    // Empty → delete chip
                    this.chips.splice(index, 1);
                } else if (raw !== original && this.chips.some((c, i) => i !== index && c === raw)) {
                    // Duplicate → delete this one
                    this.chips.splice(index, 1);
                } else {
                    this.chips[index] = raw;
                }
                this.renderChips();
                this.executeFilter();
                this.persistChipsState();
            } else {
                // Cancel: revert the DOM
                editInput.remove();
                textEl.style.display = "";
            }
        };

        editInput.addEventListener("keydown", (e: KeyboardEvent) => {
            if (e.key === "Enter") {
                e.preventDefault();
                finish(true);
            } else if (e.key === "Escape") {
                e.preventDefault();
                finish(false);
            }
        });
        editInput.addEventListener("blur", () => finish(true));

        // Focus + select all after insertion
        requestAnimationFrame(() => {
            editInput.focus();
            editInput.select();
        });
    }

    // ── Suggestions ──────────────────────────────────────────────────────

    private updateSuggestions(): void {
        if (!this.suggestEl || !this.inputEl) return;
        if (!this.hasData || this.uniqueByColumn.length === 0) {
            this.closeSuggestions();
            return;
        }

        let query = this.inputEl.value.trim().toLowerCase();
        // If negation is enabled and user is typing a negated term, strip the prefix so suggestions
        // match the underlying value (e.g. "!cwp" → search for "cwp")
        const negationOn = this.formattingSettings?.modeVisibilityCard?.enableNegation?.value === true;
        if (negationOn && /^[!-]/.test(query)) {
            query = query.slice(1);
        }
        const MAX_PER_GROUP = 50;
        const MAX_TOTAL = 200;

        // Build filtered groups (preserving column order)
        const groups: { col: string; values: string[] }[] = [];
        let total = 0;
        for (const group of this.uniqueByColumn) {
            const matches = query
                ? group.values.filter(v => v.toLowerCase().includes(query))
                : group.values;
            if (matches.length === 0) continue;
            const capped = matches.slice(0, MAX_PER_GROUP);
            groups.push({ col: group.name, values: capped });
            total += capped.length;
            if (total >= MAX_TOTAL) break;
        }

        // Flatten for keyboard navigation
        this.suggestFlat = [];
        for (const g of groups) {
            for (const v of g.values) this.suggestFlat.push({ col: g.col, val: v });
        }
        this.suggestHighlight = -1;

        if (this.suggestFlat.length === 0) {
            this.closeSuggestions();
            return;
        }

        this.suggestEl.style.display = "";
        this.renderSuggestionGroups(groups);
    }

    private renderSuggestionGroups(groups: { col: string; values: string[] }[]): void {
        if (!this.suggestEl) return;
        while (this.suggestEl.firstChild) this.suggestEl.removeChild(this.suggestEl.firstChild);

        // Pill navigation bar — only shown when there's more than one group
        const list = document.createElement("div");
        list.className = "suggest-list";

        let pillBar: HTMLDivElement | null = null;
        const pillsByCol = new Map<string, HTMLButtonElement>();

        const setActivePill = (col: string) => {
            if (!pillBar) return;
            pillBar.querySelectorAll(".suggest-pill").forEach(p => p.classList.remove("active"));
            pillsByCol.get(col)?.classList.add("active");
            console.log("[SAS] setActivePill:", col);
        };

        if (groups.length > 1) {
            pillBar = document.createElement("div");
            pillBar.className = "suggest-pills";
            for (const group of groups) {
                const pill = document.createElement("button");
                pill.className = "suggest-pill";
                pill.textContent = group.col;
                const targetCol = group.col;
                pillsByCol.set(targetCol, pill);
                pill.addEventListener("mousedown", (e) => {
                    e.preventDefault();
                    console.log("[SAS] pill mousedown:", targetCol, "current scrollTop:", list.scrollTop);
                    // Find this group's index
                    const groupIdx = groups.findIndex(g => g.col === targetCol);
                    console.log("[SAS] groupIdx:", groupIdx);
                    if (groupIdx < 0) return;

                    // Compute target scrollTop by summing preceding headers + items heights.
                    // Reliable regardless of sticky positioning.
                    const allHeaders = Array.from(list.querySelectorAll<HTMLElement>(".suggest-group-header"));
                    const target = allHeaders[groupIdx];
                    console.log("[SAS] target header:", target?.dataset.group, "offsetTop:", target?.offsetTop);

                    if (!target) return;
                    if (groupIdx === 0) {
                        // First group → scroll to the very top
                        list.scrollTo({ top: 0, behavior: "smooth" });
                        console.log("[SAS] scroll to 0 (first group)");
                    } else {
                        // Non-first: use offsetTop (which is reliable when list is positioned ancestor)
                        list.scrollTo({ top: target.offsetTop, behavior: "smooth" });
                        console.log("[SAS] scroll to offsetTop:", target.offsetTop);
                    }
                    setActivePill(targetCol);
                });
                pillBar.appendChild(pill);
            }
            this.suggestEl.appendChild(pillBar);
        }

        let flatIdx = 0;
        for (const group of groups) {
            const header = document.createElement("div");
            header.className = "suggest-group-header";
            header.dataset.group = group.col;
            header.textContent = group.col;
            list.appendChild(header);

            for (const v of group.values) {
                const item = document.createElement("div");
                item.className = "suggest-item";
                if (flatIdx === this.suggestHighlight) item.classList.add("highlighted");
                item.textContent = v;
                const capturedVal = v;
                // mousedown fires before blur — ensures click registers
                item.addEventListener("mousedown", (e) => {
                    e.preventDefault();
                    this.applySuggestion(capturedVal);
                });
                list.appendChild(item);
                flatIdx++;
            }
        }

        this.suggestEl.appendChild(list);

        // Sync active pill with the currently visible group when user scrolls manually
        if (pillBar && groups.length > 1) {
            const syncActivePillFromScroll = () => {
                const headers = list.querySelectorAll<HTMLElement>(".suggest-group-header");
                const scrollTop = list.scrollTop;
                let activeCol = groups[0].col;
                for (const h of Array.from(headers)) {
                    // A header is considered "active" when its top has scrolled past or equals scrollTop
                    if (h.offsetTop <= scrollTop + 4) {
                        activeCol = h.dataset.group ?? activeCol;
                    } else {
                        break;
                    }
                }
                console.log("[SAS] scroll sync — scrollTop:", scrollTop, "activeCol:", activeCol);
                setActivePill(activeCol);
            };
            // Initial state
            setActivePill(groups[0].col);
            // Track scroll (throttled via rAF)
            let scrollRaf = 0;
            list.addEventListener("scroll", () => {
                if (scrollRaf) return;
                scrollRaf = requestAnimationFrame(() => {
                    scrollRaf = 0;
                    syncActivePillFromScroll();
                });
            });
        }
    }

    private renderSuggestions(): void {
        if (!this.suggestEl || this.suggestFlat.length === 0) return;
        // Rebuild groups from flat (to preserve grouping with the current highlight)
        const groups: { col: string; values: string[] }[] = [];
        for (const item of this.suggestFlat) {
            const last = groups[groups.length - 1];
            if (last && last.col === item.col) {
                last.values.push(item.val);
            } else {
                groups.push({ col: item.col, values: [item.val] });
            }
        }
        this.renderSuggestionGroups(groups);
        // Scroll highlighted item into view within the .suggest-list scroll container
        if (this.suggestHighlight >= 0 && this.suggestEl) {
            const listEl = this.suggestEl.querySelector<HTMLElement>(".suggest-list");
            if (listEl) {
                const items = listEl.querySelectorAll(".suggest-item");
                const el = items[this.suggestHighlight] as HTMLElement | undefined;
                if (el) el.scrollIntoView({ block: "nearest" });
            }
        }
    }

    private closeSuggestions(): void {
        if (this.suggestEl) {
            this.suggestEl.style.display = "none";
            while (this.suggestEl.firstChild) this.suggestEl.removeChild(this.suggestEl.firstChild);
        }
        this.suggestFlat = [];
        this.suggestHighlight = -1;
    }

    private applySuggestion(value: string): void {
        if (!this.inputEl) return;
        if (this.currentMode === "ai") {
            // AI mode: replace input with the suggestion, user can click Search
            this.inputEl.value = value;
            this.aiQuery = value;
            this.renderDynamic();
        } else {
            // Inherit the user's negation prefix if they were typing !... or -...
            const negationOn = this.formattingSettings?.modeVisibilityCard?.enableNegation?.value === true;
            const rawInput = this.inputEl.value;
            const prefixMatch = negationOn ? rawInput.match(/^([!-])/) : null;
            const chipValue = prefixMatch ? prefixMatch[1] + value : value;

            // Local modes: add as chip
            if (chipValue && !this.chips.includes(chipValue)) {
                this.chips.push(chipValue);
            }
            this.inputEl.value = "";
            this.pendingInput = "";
            this.renderChips();
            this.executeFilter();
            this.persistChipsState();
            this.renderDynamic();
        }
        this.closeSuggestions();
        this.inputEl.focus();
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
            this.persistChipsState();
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
