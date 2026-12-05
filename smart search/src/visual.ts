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

import { VisualFormattingSettingsModel, sanitizeSettings, THEME_ITEMS } from "./settings";
import { multiTermMatch, containsMatch, exactMatch, fuzzyMatch, MatchResult } from "./FilterEngine";
import { ApiService } from "./ApiService";
import { LicenseService } from "./license";

type Mode = "contains" | "exact" | "fuzzy" | "ai";
type LocalMode = "contains" | "exact" | "fuzzy";

// Hidden filter values. Neither exists in the data, so filtering on one empties the page.
const NO_MATCH_SENTINEL = "__no_match_sentinel__";
const IMPLICIT_SELECTION = "Select from the slicer to populate the visuals on the page";

// Saved themeMode wins; reports saved before 1.0.2.0 only have appearance.darkMode (§7.9 migration)
function resolveThemeMode(objects: any): string {
    const a = objects?.appearance;
    if (THEME_ITEMS.some(i => i.value === a?.themeMode)) return a.themeMode;
    return a?.darkMode === true ? "dark" : "light";
}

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
    private licenseService!: LicenseService;
    private clampingProToggles = false;
    private lastOptions: VisualUpdateOptions | null = null;
    private licenseOverlayEl: HTMLDivElement | null = null;
    private _lastLicenseKeyFromDv = "";

    private rows: ParsedRow[] = [];
    private uniqueValues: string[] = [];
    private uniqueByColumn: { name: string; values: string[] }[] = [];
    private fieldNames: string[] = [];
    private tableColumns: powerbi.DataViewMetadataColumn[] = [];
    private defaultValues: Set<string> = new Set();
    private chipsInitialized = false;
    private hasData = false;
    // Hidden value currently filtering the page (null = none)
    private jsonFilterValue: string | null = null;

    private currentMode: Mode = "contains";
    private chips: string[] = [];
    private pendingInput = "";
    private aiQuery = "";
    private isLoading = false;
    private statusMessage = "";
    private statusIsError = false;
    private lastDataHash = "";
    // Tracks the last selection set we pushed to PBI. Lets us skip redundant
    // selectionManager.select() calls that briefly drop and re-apply the cross-filter.
    private lastAppliedSelectionKey = "";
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
    private condensedPillEl: HTMLButtonElement | null = null;
    private condensedGlyphEl: HTMLSpanElement | null = null;
    private condensedLabelEl: HTMLSpanElement | null = null;
    private isCondensedLayout = false;
    private condensedActiveGroup: string | null = null;
    private gcGhostEl: HTMLDivElement | null = null;
    private gcGhostTypedEl: HTMLSpanElement | null = null;
    private gcGhostRestEl: HTMLSpanElement | null = null;
    private gcHintEl: HTMLSpanElement | null = null;
    private gcHintCountEl: HTMLSpanElement | null = null;
    private inlinePick = 0;
    private inlineSuggestions: string[] = [];
    private debounceTimer = 0;
    private domBuilt = false;
    private modeInitialized = false;

    // Per-value mode tracking
    private chipModes: LocalMode[] = [];
    private perValueOn = false;
    private perValueInitialized = false;
    private pvDotEl: HTMLButtonElement | null = null;
    private pvDotCondensedEl: HTMLButtonElement | null = null;

    // AI Aurora animation refs
    private auroraInputEl: HTMLElement | null = null;
    private auroraBtnEl: HTMLElement | null = null;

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
                this.chipModes = [];
                this.pendingInput = "";
                this.aiQuery = "";
                if (this.inputEl) this.inputEl.value = "";
                this.statusMessage = "";
                this.statusIsError = false;
                this.renderDynamic();
            }
        });

        // Close popover when user clicks outside the visual's iframe
        window.addEventListener("blur", () => {
            if (this.popoverMode !== null) this.closePopover();
        });

        // License service — re-renders when AppSource entitlement flips mid-session
        this.licenseService = new LicenseService(this.host, () => {
            if (this.lastOptions) this.update(this.lastOptions);
        });
    }

    public update(options: VisualUpdateOptions): void {
        this.lastOptions = options;
        this.host.eventService.renderingStarted(options);
        try {
            const dv = options.dataViews?.[0];

            if (dv) {
                this.formattingSettings = sanitizeSettings(this.formattingSettingsService
                    .populateFormattingSettingsModel(VisualFormattingSettingsModel, dv));
            }

            // Read the license key DIRECTLY from dv.metadata.objects.
            // formattingSettings binding for CompositeCard.topLevelSlice / TextInput is not
            // always reliable (see §11.0c — text-typed slices); the metadata-objects path is
            // the canonical persisted value. Fall back to the populated formattingSettings if
            // metadata path is missing for any reason.
            const dvObjects = dv?.metadata?.objects as any;
            // license.licenseKey (offline key, set by report generators) wins over the in-visual bar's pro.licenseKey
            const keyFromDv = [dvObjects?.license?.licenseKey, dvObjects?.pro?.licenseKey]
                .find(k => typeof k === "string" && k.trim() !== "") ?? "";
            this.licenseService.setKey(keyFromDv);
            this._lastLicenseKeyFromDv = keyFromDv;

            const theme = resolveThemeMode(dvObjects);
            this.formattingSettings.appearanceCard.themeMode.value = THEME_ITEMS.find(i => i.value === theme)!;

            // Defensive populate for text-typed defaultMode dropdown (§11.0c):
            // populateFormattingSettingsModel fails to bind when the persisted value
            // ("ai") isn't in the static items list. Read directly from dv.metadata.objects.
            const persistedMode = typeof dvObjects?.searchSettings?.defaultMode === "string"
                ? dvObjects.searchSettings.defaultMode : "contains";
            const allowed = ["contains", "exact", "fuzzy", "ai"];
            const finalMode = allowed.indexOf(persistedMode) >= 0 ? persistedMode : "contains";
            const modeDisplayMap: Record<string, string> = {
                contains: "Contains", exact: "Exact", fuzzy: "Fuzzy", ai: "AI"
            };
            this.formattingSettings.searchSettingsCard.defaultMode.value = {
                value: finalMode,
                displayName: modeDisplayMap[finalMode] ?? "Contains"
            };

            // Pro toggle reject pass — clamps any ON toggle back to OFF when not licensed,
            // and zeroes out stale runtime state in toolbar (searchMode="ai", perValueOn=true).
            if (!this.clampingProToggles && !this.licenseService.isPro()) {
                // Read toggle state DIRECTLY from dv.metadata.objects (canonical) rather than
                // relying on formattingSettings populate, which is unreliable for some slice
                // configurations (CompositeCard.Group internals, text-typed, etc.).
                const proObj = (dvObjects?.pro as any) || {};
                const proViolations: Record<string, boolean> = {};
                if (proObj.aiMode === true)       proViolations.aiMode       = false;
                if (proObj.inlineSearch === true) proViolations.inlineSearch = false;
                if (proObj.condensed === true)    proViolations.condensed    = false;
                if (proObj.perValue === true)     proViolations.perValue     = false;

                const toolbarObj = dvObjects?.toolbar as any;
                const toolbarViolations: Record<string, any> = {};
                if (toolbarObj?.searchMode === "ai") toolbarViolations.searchMode = "contains";
                if (toolbarObj?.perValueOn === true) toolbarViolations.perValueOn = false;

                // Clamp the format-pane Default Search Mode dropdown if it was set to "ai"
                // while Pro was active. Otherwise the dropdown renders empty after locking.
                const searchObj = dvObjects?.searchSettings as any;
                const searchViolations: Record<string, any> = {};
                if (searchObj?.defaultMode === "ai") searchViolations.defaultMode = "contains";

                const mergeOps: any[] = [];
                if (Object.keys(proViolations).length > 0) {
                    // Use `merge` (not `replace`) — `replace` wipes ALL properties on the object,
                    // including licenseKey. `merge` only updates the listed properties.
                    mergeOps.push({ objectName: "pro", selector: undefined, properties: proViolations });
                }
                if (Object.keys(toolbarViolations).length > 0) {
                    mergeOps.push({ objectName: "toolbar", selector: undefined, properties: toolbarViolations });
                }
                if (Object.keys(searchViolations).length > 0) {
                    mergeOps.push({ objectName: "searchSettings", selector: undefined, properties: searchViolations });
                }
                if (mergeOps.length > 0) {
                    this.clampingProToggles = true;
                    this.host.persistProperties({ merge: mergeOps });
                    // PBI fires another update; the next entry resets clampingProToggles.
                    return;
                }
            }
            this.clampingProToggles = false;

            this.reconcileMode(dv);
            this.reconcilePerValue(dv);
            this.applySettings();

            const hasSearchFields = dv?.table?.columns?.some(c => (c.roles as any)?.["searchFields"] === true);
            if (!hasSearchFields) {
                this.hasData = false;
                this.rows = [];
                this.uniqueValues = [];
                this.fieldNames = [];
                this.chips = [];
                this.chipModes = [];
                this.renderLandingPage();
                return;
            }

            try {
                this.parseData(dv!);
                // Reconcile chips with persisted state + default selection (Pattern 39)
                this.reconcileChips(dv);
                // Runs in every mode so switching Multi → Single in the format pane trims right away
                if (this.enforceSingleSelect()) {
                    this.persistChipsState();
                    this.renderChips();
                }
            } catch (e) {
                this.statusMessage = "Data error: " + (e instanceof Error ? e.message : String(e));
                this.statusIsError = true;
            }

            const hash = this.computeDataHash();
            if (hash !== this.lastDataHash) {
                this.lastDataHash = hash;
                this.cache.clear();
            }
            if (this.hasActiveQuery()) {
                if (this.currentMode === "ai") {
                    // AI mode: NEVER fire a fresh API request from an auto update() cycle
                    // (resize / settings change / persistProperties round-trip). Only re-apply
                    // a cached result if one exists. Fresh requests only fire from Enter key
                    // or the Search button click.
                    const cached = this.cache.get(this.getCacheKey());
                    if (cached) this.applyMatchedValues(cached);
                } else {
                    this.executeFilter();
                }
            } else if (this.isSelectionRequired() !== (this.jsonFilterValue === IMPLICIT_SELECTION)) {
                // First load with nothing selected, or Require Selection toggled: apply or drop the hidden value
                this.clearAllFilters();
            }

            if (!this.domBuilt) {
                this.buildDOM();
            }
            // Re-apply mode visibility now that DOM exists (applySettings ran before buildDOM on first render)
            this.applyModeVisibility();
            this.renderDynamic();
            // License overlay (in-visual masked input) — shown when not Pro, hidden when Pro
            this.updateLicenseOverlay();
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

        // Default Mode dropdown: include "AI" only when Pro is unlocked.
        const isPro = this.licenseService?.isPro() ?? false;
        const modeItems: powerbi.IEnumMember[] = [
            { value: "contains", displayName: "Contains" },
            { value: "exact",    displayName: "Exact" },
            { value: "fuzzy",    displayName: "Fuzzy" }
        ];
        if (isPro) modeItems.push({ value: "ai", displayName: "AI" });
        (s.searchSettingsCard.defaultMode as any).items = modeItems;

        // (License entry moved entirely to an in-visual masked overlay — no format-pane slice.)

        // Disable the three Pro subgroups when not Pro — toggles render greyed out and
        // non-interactive (instead of rubber-banding back to OFF after a click).
        const lockedReason = "Requires Pro subscription";
        (s.proCard.perValueGroup as any).disabled = !isPro;
        (s.proCard.perValueGroup as any).disabledReason = isPro ? undefined : lockedReason;
        (s.proCard.aiGroup as any).disabled = !isPro;
        (s.proCard.aiGroup as any).disabledReason = isPro ? undefined : lockedReason;
        (s.proCard.searchAppearanceGroup as any).disabled = !isPro;
        (s.proCard.searchAppearanceGroup as any).disabledReason = isPro ? undefined : lockedReason;

        const model = this.formattingSettingsService.buildFormattingModel(s);

        // (Format-pane License Key textbox cannot be masked — PBI host does not honor any
        // injected type/inputType/discriminator. Masking is delivered via a custom
        // <input type="password"> rendered inside the visual body. See buildLicenseOverlay().)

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
        const table = dv.table!;
        const columns = table.columns;
        const rows = table.rows;

        const searchIndices: number[] = [];
        let defaultSelectionIdx = -1;
        for (let c = 0; c < columns.length; c++) {
            const roles = (columns[c].roles as any) ?? {};
            if (roles["searchFields"]) searchIndices.push(c);
            if (roles["defaultSelection"]) defaultSelectionIdx = c;
        }

        this.tableColumns = searchIndices.map(i => columns[i]);
        this.fieldNames = this.tableColumns.map(c => c.displayName.trim());

        const maxRows = this.formattingSettings.searchSettingsCard.maxRows.value ?? 10000;
        const limit = Math.min(rows.length, maxRows);

        const newRows: ParsedRow[] = [];
        const valSet = new Set<string>();
        const perColumnSets: Set<string>[] = searchIndices.map(() => new Set<string>());
        this.defaultValues = new Set<string>();

        for (let i = 0; i < limit; i++) {
            const row = rows[i];
            const values: string[] = [];
            for (let ci = 0; ci < searchIndices.length; ci++) {
                const raw = row[searchIndices[ci]];
                const str = raw instanceof Date
                    ? `${(raw as Date).getMonth() + 1}/${(raw as Date).getDate()}/${(raw as Date).getFullYear()}`
                    : raw != null ? String(raw) : "";
                values.push(str);
                if (str) {
                    valSet.add(str);
                    perColumnSets[ci].add(str);
                }
            }

            const selectionId = this.host.createSelectionIdBuilder()
                .withTable(table, i)
                .createSelectionId();
            newRows.push({ values, selectionId });

            if (defaultSelectionIdx >= 0) {
                const val = row[defaultSelectionIdx];
                if (val != null && Number(val) === 1) {
                    const chipVal = values[0]?.trim();
                    if (chipVal) this.defaultValues.add(chipVal);
                }
            }
        }

        this.rows = newRows;
        this.uniqueValues = Array.from(valSet);
        this.uniqueByColumn = this.fieldNames.map((name, idx) => ({
            name,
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
            s.searchSettingsCard.fuzzyThreshold.value ?? ""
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
        const threshold = this.formattingSettings.searchSettingsCard.fuzzyThreshold.value ?? 0.35;
        const negSuffix = this.formattingSettings.modeVisibilityCard.enableNegation.value === true ? ":neg" : "";

        // Per-value mode: cache key must include each chip's mode so swapping mixes doesn't collide
        if (this.perValueOn) {
            this.padChipModes();
            const paired = this.chips.map((c, i) => `${this.chipModes[i]}~${c}`);
            const pending = this.pendingInput.trim();
            if (pending) paired.push(`${this.effectiveLocalMode()}~${pending}`);
            return `pv:t${threshold}${negSuffix}:${paired.sort().join("|")}`;
        }

        const suffix = this.currentMode === "fuzzy" ? `:t${threshold}` : "";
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

        const threshold = this.formattingSettings.searchSettingsCard.fuzzyThreshold.value ?? 0.35;
        const negationEnabled = this.formattingSettings.modeVisibilityCard.enableNegation.value === true;

        // Per-value branch: run each chip with its own stored mode, union results
        if (this.perValueOn) {
            const matched = this.executePerValueMatch(threshold, negationEnabled);
            this.cache.set(cacheKey, matched);
            this.applyMatchedValues(matched);
            return;
        }

        const terms = this.getActiveTerms();
        const matched = multiTermMatch(this.uniqueValues, terms, this.currentMode as "contains" | "exact" | "fuzzy", threshold, negationEnabled);
        this.cache.set(cacheKey, matched);
        this.applyMatchedValues(matched);
    }

    // Per-value execution: each chip runs with its own stored mode; results are unioned.
    private executePerValueMatch(threshold: number, negationEnabled: boolean): MatchResult {
        this.padChipModes();

        const matchedSet = new Set<string>();
        const excludedSet = new Set<string>();
        let hasPositive = false;

        const runMode = (vals: string[], q: string, mode: LocalMode): string[] => {
            if (mode === "exact") return exactMatch(vals, q);
            if (mode === "fuzzy") return fuzzyMatch(vals, q, threshold);
            return containsMatch(vals, q);
        };

        // Pair each chip with its mode (and treat negation prefix per-term)
        const pairs: { term: string; mode: LocalMode }[] = this.chips.map((c, i) => ({
            term: c, mode: this.chipModes[i] ?? this.effectiveLocalMode()
        }));
        const pending = this.pendingInput.trim();
        if (pending) pairs.push({ term: pending, mode: this.effectiveLocalMode() });

        for (const { term, mode } of pairs) {
            let isNeg = false;
            let bare = term;
            if (negationEnabled && /^[!-]\S/.test(term)) {
                isNeg = true;
                bare = term.slice(1);
            }
            const found = runMode(this.uniqueValues, bare, mode);
            if (isNeg) {
                for (const v of found) excludedSet.add(v);
            } else {
                hasPositive = true;
                for (const v of found) matchedSet.add(v);
            }
        }

        return {
            matched: Array.from(matchedSet),
            excluded: Array.from(excludedSet),
            matchAll: !hasPositive
        };
    }

    private async executeAIFilter(): Promise<void> {
        const url = this.formattingSettings.proCard.aiWebhookUrl.value;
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

        this.removeJsonFilter();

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
            this.lastAppliedSelectionKey = "__no_match__";
        } else {
            this.statusMessage = `${ids.length} row${ids.length > 1 ? "s" : ""} matched`;
            this.statusIsError = false;
            // Stable selection key — derived from matched/excluded *value* strings, not
            // selectionId object refs (parseData rebuilds those on every update).
            const newKey = `n=${ids.length}|m=${matched.slice().sort().join("|")}|x=${excluded.slice().sort().join("|")}`;
            const stillSelected = this.selectionManager.hasSelection();
            if (newKey !== this.lastAppliedSelectionKey || !stillSelected) {
                this.selectionManager.select(ids, false);
                this.lastAppliedSelectionKey = newKey;
            }
        }
        this.renderDynamic();
    }

    // ── JSON Filter (for "no matches" blanking) ─────────────────────────

    private applyNoMatchFilter(value: string = NO_MATCH_SENTINEL): void {
        this.selectionManager.clear();
        if (this.tableColumns.length === 0) return;
        const src = this.tableColumns[0];
        const qn = src.queryName;
        const dotIdx = qn.lastIndexOf(".");
        const table = dotIdx >= 0 ? qn.substring(0, dotIdx) : qn;
        const filter = {
            $schema: "http://powerbi.com/product/schema#basic",
            target: { table: table, column: src.displayName },
            operator: "In",
            values: [value],
            filterType: 1
        };
        (this.host as any).applyJsonFilter(filter, "general", "filter", 0);
        this.jsonFilterValue = value;
    }

    private removeJsonFilter(): void {
        if (this.jsonFilterValue === null) return;
        (this.host as any).applyJsonFilter(null, "general", "filter", 1);
        this.jsonFilterValue = null;
    }

    private clearAllFilters(): void {
        this.lastAppliedSelectionKey = "";
        // Require Selection: with nothing selected, the hidden value keeps the page empty
        if (this.isSelectionRequired()) {
            if (this.jsonFilterValue !== IMPLICIT_SELECTION) this.applyNoMatchFilter(IMPLICIT_SELECTION);
            return;
        }
        this.selectionManager.clear();
        this.removeJsonFilter();
    }

    // ── Settings ──────────────────────────────────────────────────────────

    private applySettings(): void {
        const s = this.formattingSettings;
        const theme = s.appearanceCard.themeMode.value?.value;
        const transparent = theme === "transparent";
        // Transparent uses the dark palette for text / borders (§7.9)
        this.root.classList.toggle("slicer-dark", theme === "dark" || transparent);
        this.root.classList.toggle("slicer-transparent", transparent);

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
        // Transparent mode drops the fill override, so input surfaces stay clear and popovers fall back to their opaque dark fill (§7.9)
        this.root.style.setProperty("--search-bg", transparent ? "" : searchBg || "");

        // New appearance colors: focus border + included/excluded backgrounds
        const focusBorder = (s.appearanceCard.focusBorderColor.value as any)?.value ?? "";
        const includedBg = (s.appearanceCard.includedBgColor.value as any)?.value ?? "";
        const excludedBg = (s.appearanceCard.excludedBgColor.value as any)?.value ?? "";
        this.root.style.setProperty("--focus-border", focusBorder || "");
        this.root.style.setProperty("--included-bg", includedBg || "");
        this.root.style.setProperty("--excluded-bg", excludedBg || "");

        // Mode-button (Contains/Exact/Fuzzy) colors — free settings, apply in both layouts.
        // Empty = transparent bg, default text color.
        const modeBtnBg = (s.appearanceCard.modeBtnBgColor.value as any)?.value ?? "";
        const modeBtnColor = (s.appearanceCard.modeBtnTextColor.value as any)?.value ?? "";
        const modeBtnHoverBg = (s.appearanceCard.modeBtnHoverBgColor.value as any)?.value ?? "";
        const modeBtnHoverColor = (s.appearanceCard.modeBtnHoverTextColor.value as any)?.value ?? "";
        const modeBtnActiveBg = (s.appearanceCard.modeBtnActiveBgColor.value as any)?.value ?? "";
        const modeBtnActiveColor = (s.appearanceCard.modeBtnActiveTextColor.value as any)?.value ?? "";
        this.root.style.setProperty("--mode-btn-bg", modeBtnBg || "transparent");
        this.root.style.setProperty("--mode-btn-color", modeBtnColor || "");
        this.root.style.setProperty("--mode-btn-hover-bg", modeBtnHoverBg || "transparent");
        this.root.style.setProperty("--mode-btn-hover-color", modeBtnHoverColor || "");
        this.root.style.setProperty("--mode-btn-active-bg", modeBtnActiveBg || "transparent");
        this.root.style.setProperty("--mode-btn-active-color", modeBtnActiveColor || "");

        // AI-only button bg override (Pro). Text/icon gradient is preserved.
        const aiBtnBg = (s.proCard.aiBtnBgColor.value as any)?.value ?? "";
        this.root.style.setProperty("--ai-btn-bg", aiBtnBg || "transparent");

        // Per-value dot colors + animation toggle
        const pvOn = (s.proCard.dotColorOn.value as any)?.value ?? "";
        const pvOff = (s.proCard.dotColorOff.value as any)?.value ?? "";
        this.root.style.setProperty("--pv-on", pvOn || "");
        this.root.style.setProperty("--pv-off", pvOff || "");
        // Parse hex → R,G,B so ring / glow box-shadows can fade through rgba()
        const rgb = this.hexToRgbTriplet(pvOn) ?? "59, 130, 246";
        this.root.style.setProperty("--pv-rgb", rgb);
        const animOn = s.proCard.haloAnimation.value === true;
        this.root.classList.toggle("pv-anim-on", animOn);

        // Inline search mode class (ghost text vs dropdown)
        const wantInline = s.proCard.inlineSearch.value === true;
        this.root.classList.toggle("inline-search-active", wantInline);
        if (!wantInline) {
            this.inlineSuggestions = [];
            this.inlinePick = 0;
            this.renderGhost();
        }

        // Rebuild DOM when condensed layout setting flips
        const wantCondensed = this.formattingSettings.proCard.condensed.value === true;
        if (this.domBuilt && wantCondensed !== this.isCondensedLayout) {
            this.domBuilt = false;
            this.buildDOM();
        }

        // Mode button visibility — hide buttons whose toggle is off
        this.applyModeVisibility();
    }

    private isModeVisible(mode: Mode): boolean {
        const v = this.formattingSettings.modeVisibilityCard;
        switch (mode) {
            case "contains": return v.showContains.value === true;
            case "exact": return v.showExact.value === true;
            case "fuzzy": return v.showFuzzy.value === true;
            // AI is Pro-gated. The reject pass guarantees proCard.aiMode is false when not Pro,
            // so we only need to check the toggle itself here.
            case "ai": return this.formattingSettings.proCard.aiMode.value === true;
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
                this.chipModes = [];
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
        const formatPaneDefault = String(this.formattingSettings.searchSettingsCard.defaultMode.value?.value ?? "contains");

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

    // ── Per-Value Persistence (Pattern 39) ────────────────────────────────

    private reconcilePerValue(dv: DataView | undefined): void {
        const toolbarObj = dv?.metadata?.objects?.["toolbar"] as any;
        const storedOn = toolbarObj?.perValueOn as boolean | undefined;
        const storedDefault = toolbarObj?.perValueDefault as boolean | undefined;
        const formatPaneDefault = this.formattingSettings.proCard.perValue.value === true;

        if (!this.perValueInitialized) {
            this.perValueOn = (storedOn != null) ? storedOn : formatPaneDefault;
            this.perValueInitialized = true;
            this.persistPerValue(this.perValueOn, formatPaneDefault);
            return;
        }

        // Author changed defaultEnabled in format pane → adopt new default
        if (storedDefault != null && storedDefault !== formatPaneDefault) {
            this.perValueOn = formatPaneDefault;
            this.persistPerValue(this.perValueOn, formatPaneDefault);
        }
    }

    private persistPerValue(on: boolean, formatPaneDefault: boolean): void {
        this.host.persistProperties({
            merge: [{
                objectName: "toolbar",
                properties: {
                    perValueOn: on,
                    perValueDefault: formatPaneDefault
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
        const storedChipModesJson = toolbar?.chipModesJson as string | undefined;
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

            // Restore parallel chipModes array
            this.chipModes = [];
            if (storedChipModesJson && storedChipModesJson.length > 0) {
                try {
                    const restoredModes = JSON.parse(storedChipModesJson);
                    if (Array.isArray(restoredModes)) {
                        this.chipModes = restoredModes.map(m => this.coerceLocalMode(m));
                    }
                } catch { /* ignore */ }
            }
            this.padChipModes();
            this.enforceSingleSelect();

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
                this.chipModes = this.chips.map(() => this.effectiveLocalMode());
                this.persistChipsState(currentDefaultsHash);
                this.executeFilter();
            }
        }
    }

    private coerceLocalMode(m: any): LocalMode {
        return (m === "exact" || m === "fuzzy" || m === "contains") ? m : this.effectiveLocalMode();
    }

    private effectiveLocalMode(): LocalMode {
        return (this.currentMode === "ai" ? "contains" : this.currentMode) as LocalMode;
    }

    // Make sure chipModes has exactly the same length as chips
    private padChipModes(): void {
        const fill = this.effectiveLocalMode();
        if (this.chipModes.length > this.chips.length) {
            this.chipModes.length = this.chips.length;
        } else {
            while (this.chipModes.length < this.chips.length) {
                this.chipModes.push(fill);
            }
        }
    }

    private isSingleSelect(): boolean {
        return this.formattingSettings.selectionCard.selectionMode.value?.value === "single";
    }

    private isSelectionRequired(): boolean {
        return this.formattingSettings.selectionCard.requireSelection.value === true;
    }

    // Single select keeps only the newest chip. Returns true when chips were trimmed.
    private enforceSingleSelect(): boolean {
        if (!this.isSingleSelect() || this.chips.length <= 1) return false;
        this.padChipModes();
        this.chips = this.chips.slice(-1);
        this.chipModes = this.chipModes.slice(-1);
        return true;
    }

    private persistChipsState(defaultsHash?: string): void {
        this.padChipModes();
        const dHash = defaultsHash ?? Array.from(this.defaultValues).sort().join("|");
        this.host.persistProperties({
            merge: [{
                objectName: "toolbar",
                properties: {
                    chipsJson: JSON.stringify(this.chips),
                    chipModesJson: JSON.stringify(this.chipModes),
                    defaultValuesHash: dHash
                },
                selector: {}
            }]
        });
    }

    // ── DOM Building ──────────────────────────────────────────────────────

    private buildDOM(): void {
        while (this.root.firstChild) this.root.removeChild(this.root.firstChild);

        const condensed = this.formattingSettings?.proCard?.condensed?.value === true;
        this.isCondensedLayout = condensed;
        this.root.classList.toggle("condensed-mode", condensed);
        this.condensedPillEl = null;
        this.condensedGlyphEl = null;
        this.condensedLabelEl = null;
        this.pvDotEl = null;
        this.pvDotCondensedEl = null;
        this.auroraInputEl = null;
        this.auroraBtnEl = null;
        this.licenseOverlayEl = null;
        this.gcGhostEl = null;
        this.gcGhostTypedEl = null;
        this.gcGhostRestEl = null;
        this.gcHintEl = null;
        this.gcHintCountEl = null;
        this.inlineSuggestions = [];
        this.inlinePick = 0;
        this.modeRowEl = null;
        this.modeButtons = [];

        if (condensed) {
            // ── Condensed single-row layout (Option F) ────────────────────────
            const condensedRow = document.createElement("div");
            condensedRow.className = "condensed-row";

            // Shell wraps pvDot + pill + field — the visible "input box".
            // Search button is a sibling of the shell so the two can detach in AI mode.
            const shell = document.createElement("div");
            shell.className = "condensed-input-shell";
            condensedRow.appendChild(shell);

            // Aurora layers (bloom + SVG) — mounted on the shell, NOT the row
            this.buildInputAurora(shell);

            // Per-value dot — left of the pill
            this.pvDotCondensedEl = this.buildPerValueDot();
            shell.appendChild(this.pvDotCondensedEl);

            const pill = document.createElement("button");
            pill.type = "button";
            pill.className = "condensed-pill";
            this.condensedPillEl = pill;

            const glyph = document.createElement("span");
            glyph.className = "condensed-glyph";
            pill.appendChild(glyph);
            this.condensedGlyphEl = glyph;

            const pillLabel = document.createElement("span");
            pillLabel.className = "condensed-label";
            pill.appendChild(pillLabel);
            this.condensedLabelEl = pillLabel;

            const caret = document.createElementNS("http://www.w3.org/2000/svg", "svg");
            caret.setAttribute("class", "condensed-caret");
            caret.setAttribute("width", "9");
            caret.setAttribute("height", "10");
            caret.setAttribute("viewBox", "0 0 9 10");
            caret.setAttribute("aria-hidden", "true");
            const cp1 = document.createElementNS("http://www.w3.org/2000/svg", "path");
            cp1.setAttribute("d", "M1.5 4l3-2.5 3 2.5");
            const cp2 = document.createElementNS("http://www.w3.org/2000/svg", "path");
            cp2.setAttribute("d", "M1.5 6l3 2.5 3-2.5");
            caret.appendChild(cp1);
            caret.appendChild(cp2);
            pill.appendChild(caret);
            shell.appendChild(pill);

            const field = document.createElement("div");
            field.className = "condensed-field";

            const searchIcon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
            searchIcon.setAttribute("class", "condensed-search-icon");
            searchIcon.setAttribute("width", "14");
            searchIcon.setAttribute("height", "14");
            searchIcon.setAttribute("viewBox", "0 0 16 16");
            searchIcon.setAttribute("aria-hidden", "true");
            const siCircle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
            siCircle.setAttribute("cx", "7");
            siCircle.setAttribute("cy", "7");
            siCircle.setAttribute("r", "5");
            const siPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
            siPath.setAttribute("d", "M11 11l3.2 3.2");
            searchIcon.appendChild(siCircle);
            searchIcon.appendChild(siPath);
            field.appendChild(searchIcon);

            this.inputEl = document.createElement("input");
            this.inputEl.type = "text";
            this.inputEl.className = "search-input";
            this.inputEl.placeholder = "Type to search...";

            // Ghost text wrapper — wraps only the input so inset:0 covers exactly the input area
            const gcWrapC = document.createElement("div");
            gcWrapC.className = "gc-input-wrap";
            const ghostC = document.createElement("div");
            ghostC.className = "gc-ghost";
            ghostC.style.display = "none";
            const ghostTypedC = document.createElement("span");
            ghostTypedC.className = "gc-ghost-typed";
            const ghostRestC = document.createElement("span");
            ghostRestC.className = "gc-ghost-rest";
            ghostC.appendChild(ghostTypedC);
            ghostC.appendChild(ghostRestC);
            gcWrapC.appendChild(ghostC);
            gcWrapC.appendChild(this.inputEl);
            field.appendChild(gcWrapC);
            this.gcGhostEl = ghostC;
            this.gcGhostTypedEl = ghostTypedC;
            this.gcGhostRestEl = ghostRestC;

            // Searching overlay — bouncing dots + "Searching…"
            field.appendChild(this.buildSearchingOverlay());

            this.posBadgeEl = document.createElement("button");
            this.posBadgeEl.className = "chip-badge chip-badge--pos";
            this.posBadgeEl.title = "Included values";
            this.posBadgeEl.style.display = "none";
            this.posBadgeEl.addEventListener("mousedown", (e) => { e.preventDefault(); this.togglePopover("positive"); });
            field.appendChild(this.posBadgeEl);

            this.negBadgeEl = document.createElement("button");
            this.negBadgeEl.className = "chip-badge chip-badge--neg";
            this.negBadgeEl.title = "Excluded values";
            this.negBadgeEl.style.display = "none";
            this.negBadgeEl.addEventListener("mousedown", (e) => { e.preventDefault(); this.togglePopover("negative"); });
            field.appendChild(this.negBadgeEl);

            this.clearBtn = document.createElement("button");
            this.clearBtn.className = "clear-btn";
            this.clearBtn.title = "Clear filter";
            this.clearBtn.textContent = "×";
            this.clearBtn.style.display = "none";
            field.appendChild(this.clearBtn);

            // Hint chip (inline search mode counter)
            const hintC = document.createElement("span");
            hintC.className = "gc-hint";
            hintC.style.display = "none";
            const hintCountC = document.createElement("span");
            hintCountC.className = "gc-hint-count";
            const hintKeysC = document.createElement("span");
            hintKeysC.className = "gc-hint-keys";
            hintKeysC.textContent = "↓↑";
            hintC.appendChild(hintCountC);
            hintC.appendChild(hintKeysC);
            field.appendChild(hintC);
            this.gcHintEl = hintC;
            this.gcHintCountEl = hintCountC;

            this.suggestEl = document.createElement("div");
            this.suggestEl.className = "suggest-dropdown";
            this.suggestEl.style.display = "none";
            this.suggestEl.addEventListener("wheel", (e) => e.stopPropagation(), { passive: false });
            field.appendChild(this.suggestEl);

            this.chipsPopoverEl = document.createElement("div");
            this.chipsPopoverEl.className = "chips-popover";
            this.chipsPopoverEl.style.display = "none";
            this.chipsPopoverEl.addEventListener("wheel", (e) => e.stopPropagation(), { passive: false });
            field.appendChild(this.chipsPopoverEl);

            shell.appendChild(field);

            // AI search button — inline at the right of the condensed row, only visible in AI mode
            this.searchBtn = document.createElement("button");
            this.searchBtn.className = "search-btn";
            this.searchBtn.style.display = "none";
            const sbLblC = document.createElement("span");
            sbLblC.className = "search-btn-label";
            sbLblC.textContent = "Search";
            this.searchBtn.appendChild(sbLblC);
            this.searchBtn.appendChild(this.buildSearchBtnDots());
            this.buildButtonAurora(this.searchBtn);
            condensedRow.appendChild(this.searchBtn);

            this.root.appendChild(condensedRow);

            const visibleModes = () => (["contains", "exact", "fuzzy", "ai"] as Mode[])
                .filter(m => this.isModeVisible(m));
            const cycleMode = (dir: 1 | -1) => {
                const modes = visibleModes();
                if (modes.length < 2) return;
                const idx = modes.indexOf(this.currentMode);
                const next = modes[(idx + dir + modes.length) % modes.length];
                this.onModeChange(next);
            };
            pill.addEventListener("click", () => cycleMode(1));
            pill.addEventListener("contextmenu", (e) => { e.preventDefault(); cycleMode(-1); });
            pill.addEventListener("keydown", (e: KeyboardEvent) => {
                if (e.key === "Enter" || e.key === " ") { e.preventDefault(); cycleMode(e.shiftKey ? -1 : 1); }
                else if (e.key === "ArrowRight") { e.preventDefault(); cycleMode(1); }
                else if (e.key === "ArrowLeft")  { e.preventDefault(); cycleMode(-1); }
            });

        } else {

        // Input row (top)
        const inputRow = document.createElement("div");
        inputRow.className = "input-row";

        // Wrapper to position clear button inside the input
        const inputWrap = document.createElement("div");
        inputWrap.className = "input-wrap";

        // Aurora layers (bloom + SVG) — appended first so they paint behind input contents
        this.buildInputAurora(inputWrap);

        // Ghost text layer (absolutely positioned inside inputWrap, behind the input)
        const ghostS = document.createElement("div");
        ghostS.className = "gc-ghost";
        ghostS.style.display = "none";
        const ghostTypedS = document.createElement("span");
        ghostTypedS.className = "gc-ghost-typed";
        const ghostRestS = document.createElement("span");
        ghostRestS.className = "gc-ghost-rest";
        ghostS.appendChild(ghostTypedS);
        ghostS.appendChild(ghostRestS);
        inputWrap.appendChild(ghostS);
        this.gcGhostEl = ghostS;
        this.gcGhostTypedEl = ghostTypedS;
        this.gcGhostRestEl = ghostRestS;

        this.inputEl = document.createElement("input");
        this.inputEl.type = "text";
        this.inputEl.className = "search-input";
        this.inputEl.placeholder = "Type to search...";
        inputWrap.appendChild(this.inputEl);

        // Searching overlay — bouncing dots + "Searching…"
        inputWrap.appendChild(this.buildSearchingOverlay());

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

        // Hint chip (inline search mode counter)
        const hintS = document.createElement("span");
        hintS.className = "gc-hint";
        hintS.style.display = "none";
        const hintCountS = document.createElement("span");
        hintCountS.className = "gc-hint-count";
        const hintKeysS = document.createElement("span");
        hintKeysS.className = "gc-hint-keys";
        hintKeysS.textContent = "↓↑";
        hintS.appendChild(hintCountS);
        hintS.appendChild(hintKeysS);
        inputWrap.appendChild(hintS);
        this.gcHintEl = hintS;
        this.gcHintCountEl = hintCountS;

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
        this.searchBtn.style.display = "none";
        const sbLblS = document.createElement("span");
        sbLblS.className = "search-btn-label";
        sbLblS.textContent = "Search";
        this.searchBtn.appendChild(sbLblS);
        this.searchBtn.appendChild(this.buildSearchBtnDots());
        this.buildButtonAurora(this.searchBtn);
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

        // Wrap dot + mode-row so the dot sits to the LEFT of the toggle row
        const modeRowWrap = document.createElement("div");
        modeRowWrap.className = "mode-row-wrap";
        this.pvDotEl = this.buildPerValueDot();
        modeRowWrap.appendChild(this.pvDotEl);
        modeRowWrap.appendChild(modeRow);
        this.root.appendChild(modeRowWrap);

        } // end else (standard layout)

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
            if (this.popoverMode !== null) this.closePopover();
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
            if (this.isSingleSelect()) terms.splice(1);
            const newMode = this.effectiveLocalMode();
            this.chips.push(...terms);
            for (let i = 0; i < terms.length; i++) this.chipModes.push(newMode);
            this.enforceSingleSelect();
            this.inputEl!.value = "";
            this.pendingInput = "";
            this.renderChips();
            this.renderDynamic();
            this.closeSuggestions();
            this.executeFilter();
            this.persistChipsState();
        });

        this.inputEl.addEventListener("keydown", (e: KeyboardEvent) => {
            // Inline ghost completion keys (also active in condensed mode AND in AI mode)
            const isInlineKD = this.formattingSettings?.proCard?.inlineSearch?.value === true || this.isCondensedLayout;
            if (isInlineKD) {
                const acceptInline = (accepted: string) => {
                    this.inputEl!.value = accepted;
                    if (this.currentMode === "ai") {
                        this.aiQuery = accepted;
                    } else {
                        this.pendingInput = accepted;
                    }
                    this.inlineSuggestions = [];
                    this.inlinePick = 0;
                    this.renderGhost();
                    if (this.currentMode !== "ai") this.debouncedFilter();
                };
                const arrowNav = (dir: 1 | -1) => {
                    if (this.inlineSuggestions.length === 0) this.populateAllInlineValues();
                    if (this.inlineSuggestions.length === 0) return;
                    const currentInputVal = this.inputEl!.value;
                    const currentPickVal = this.inlineSuggestions[this.inlinePick] ?? "";
                    if (currentInputVal !== currentPickVal) {
                        // First arrow press (input doesn't match the highlighted suggestion):
                        // ↓ lands on index 0, ↑ lands on the last index.
                        this.inlinePick = dir === 1 ? 0 : this.inlineSuggestions.length - 1;
                    } else {
                        this.inlinePick =
                            (this.inlinePick + dir + this.inlineSuggestions.length) % this.inlineSuggestions.length;
                    }
                    const picked = this.inlineSuggestions[this.inlinePick];
                    this.inputEl!.value = picked;
                    if (this.currentMode === "ai") this.aiQuery = picked;
                    else this.pendingInput = picked;
                    this.renderGhost();
                };

                if (this.inlineSuggestions.length > 0) {
                    if (e.key === "Tab") {
                        e.preventDefault();
                        acceptInline(this.inlineSuggestions[this.inlinePick]);
                        return;
                    }
                    if (e.key === "ArrowRight") {
                        const inp = this.inputEl!;
                        if (inp.selectionStart === inp.value.length && inp.selectionEnd === inp.value.length
                            && this.gcGhostRestEl && this.gcGhostRestEl.textContent) {
                            e.preventDefault();
                            acceptInline(this.inlineSuggestions[this.inlinePick]);
                            return;
                        }
                    }
                    if (e.key === "Escape") {
                        e.preventDefault();
                        this.inlineSuggestions = [];
                        this.inlinePick = 0;
                        this.renderGhost();
                        return;
                    }
                }
                if (e.key === "ArrowDown") { e.preventDefault(); arrowNav(1);  return; }
                if (e.key === "ArrowUp")   { e.preventDefault(); arrowNav(-1); return; }
            }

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
                    // Cancel any pending debounce so it doesn't fire 400ms later with stale state
                    if (this.debounceTimer) { clearTimeout(this.debounceTimer); this.debounceTimer = 0; }
                    this.chips.push(val);
                    this.chipModes.push(this.effectiveLocalMode());
                    this.enforceSingleSelect();
                    this.inputEl!.value = "";
                    this.pendingInput = "";
                    this.renderChips();
                    this.executeFilter();
                    this.closeSuggestions();
                    this.persistChipsState();
                    // Re-show inline ghost suggestions so user can keep arrow-navigating without retyping
                    const inlineOnNow = this.formattingSettings?.proCard?.inlineSearch?.value === true || this.isCondensedLayout;
                    if (inlineOnNow) {
                        this.populateAllInlineValues();
                        this.renderGhost();
                    }
                }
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

    private hexToRgbTriplet(hex: string): string | null {
        if (!hex) return null;
        let h = hex.trim().replace(/^#/, "");
        if (h.length === 3) h = h.split("").map(c => c + c).join("");
        if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
        const r = parseInt(h.slice(0, 2), 16);
        const g = parseInt(h.slice(2, 4), 16);
        const b = parseInt(h.slice(4, 6), 16);
        return `${r}, ${g}, ${b}`;
    }

    // ── AI Aurora ──────────────────────────────────────────────────────
    private buildAuroraSvg(tintId: string, cometId: string, tintHead: number): SVGSVGElement {
        const SVG = "http://www.w3.org/2000/svg";
        const svg = document.createElementNS(SVG, "svg");
        svg.setAttribute("class", "aurora-svg");
        svg.setAttribute("preserveAspectRatio", "none");
        svg.setAttribute("aria-hidden", "true");

        const defs = document.createElementNS(SVG, "defs");

        const tint = document.createElementNS(SVG, "linearGradient");
        tint.setAttribute("id", tintId);
        tint.setAttribute("x1", "0%"); tint.setAttribute("y1", "0%");
        tint.setAttribute("x2", "100%"); tint.setAttribute("y2", "0%");
        const tStops: [string, string][] = [["0%", "#4F8CFF"], ["50%", "#7B61FF"], ["100%", "#00D1FF"]];
        for (const [off, col] of tStops) {
            const s = document.createElementNS(SVG, "stop");
            s.setAttribute("offset", off); s.setAttribute("stop-color", col); s.setAttribute("stop-opacity", "1");
            tint.appendChild(s);
        }
        defs.appendChild(tint);

        const comet = document.createElementNS(SVG, "linearGradient");
        comet.setAttribute("id", cometId);
        comet.setAttribute("x1", "0%"); comet.setAttribute("y1", "0%");
        comet.setAttribute("x2", "100%"); comet.setAttribute("y2", "0%");
        const cStops: [string, string, string][] = [
            ["0%",            "#4F8CFF", "0"],
            [tintHead + "%",  "#7B61FF", "1"],
            ["70%",           "#00D1FF", "1"],
            ["100%",          "#00D1FF", "0"],
        ];
        for (const [off, col, op] of cStops) {
            const s = document.createElementNS(SVG, "stop");
            s.setAttribute("offset", off); s.setAttribute("stop-color", col); s.setAttribute("stop-opacity", op);
            comet.appendChild(s);
        }
        defs.appendChild(comet);
        svg.appendChild(defs);

        const tintRect = document.createElementNS(SVG, "rect");
        tintRect.setAttribute("class", "aurora-tint");
        tintRect.setAttribute("pathLength", "100");
        svg.appendChild(tintRect);

        const cometRect = document.createElementNS(SVG, "rect");
        cometRect.setAttribute("class", "aurora-comet");
        cometRect.setAttribute("pathLength", "100");
        svg.appendChild(cometRect);

        return svg;
    }

    private buildInputAurora(wrapper: HTMLElement): void {
        const bloom = document.createElement("div");
        bloom.className = "aurora-bloom aurora-input-bloom";
        wrapper.appendChild(bloom);
        wrapper.appendChild(this.buildAuroraSvg("inputTint", "inputComet", 30));
        this.auroraInputEl = wrapper;
    }

    private buildButtonAurora(btn: HTMLButtonElement): void {
        btn.classList.add("aurora-host");
        const bloom = document.createElement("div");
        bloom.className = "aurora-bloom aurora-btn-bloom";
        btn.appendChild(bloom);
        btn.appendChild(this.buildAuroraSvg("btnTint", "btnComet", 35));
        this.auroraBtnEl = btn;
    }

    // Populate inlineSuggestions from all unique values (deduped, excluding used chips).
    // Source: active group only when condensed, ALL groups otherwise.
    private populateAllInlineValues(): void {
        const skipUsed = this.currentMode !== "ai";
        const usedVals = new Set<string>(
            skipUsed
                ? this.chips.map(c => (/^[!-]/.test(c) ? c.slice(1) : c).toLowerCase())
                : []
        );
        const all: string[] = [];
        const seen = new Set<string>();
        const groups = (this.isCondensedLayout && this.condensedActiveGroup)
            ? this.uniqueByColumn.filter(g => g.name === this.condensedActiveGroup)
            : this.uniqueByColumn;
        outer: for (const g of groups) {
            for (const v of g.values) {
                const k = v.toLowerCase();
                if (usedVals.has(k) || seen.has(k)) continue;
                seen.add(k);
                all.push(v);
                if (all.length >= 50) break outer;
            }
        }
        this.inlineSuggestions = all;
        this.inlinePick = 0;
    }

    private buildSearchBtnDots(): HTMLSpanElement {
        const wrap = document.createElement("span");
        wrap.className = "search-btn-dots";
        for (let i = 0; i < 3; i++) {
            const d = document.createElement("span");
            d.className = "search-btn-dot";
            wrap.appendChild(d);
        }
        return wrap;
    }

    private buildSearchingOverlay(): HTMLDivElement {
        const ov = document.createElement("div");
        ov.className = "searching-overlay";
        for (let i = 0; i < 3; i++) {
            const d = document.createElement("span");
            d.className = "searching-dot";
            ov.appendChild(d);
        }
        const txt = document.createElement("span");
        txt.className = "searching-text";
        txt.textContent = "Searching…";
        ov.appendChild(txt);
        return ov;
    }

    private ensureLicenseBar(): void {
        if (this.licenseOverlayEl) return;
        const bar = document.createElement("div");
        bar.className = "license-bar";
        bar.innerHTML = `
            <span class="license-bar-label">🔒 Unlock Pro:</span>
            <input type="password" class="license-bar-input" placeholder="License key" autocomplete="off" spellcheck="false" />
            <button type="button" class="license-bar-activate">Activate</button>
            <span class="license-bar-error" style="display:none"></span>
        `;
        const input = bar.querySelector(".license-bar-input") as HTMLInputElement;
        const btn   = bar.querySelector(".license-bar-activate") as HTMLButtonElement;
        const submit = () => {
            const val = (input.value || "").trim();
            if (!val) return;
            this.host.persistProperties({
                merge: [{
                    objectName: "pro",
                    selector: undefined as any,
                    properties: { licenseKey: val }
                }]
            });
        };
        btn.addEventListener("click", submit);
        input.addEventListener("keydown", (e) => {
            if (e.key === "Enter") { e.preventDefault(); submit(); }
        });
        this.root.appendChild(bar);
        this.licenseOverlayEl = bar;
    }

    private updateLicenseOverlay(): void {
        const isPro = this.licenseService?.isPro() ?? false;
        if (isPro) {
            if (this.licenseOverlayEl) this.licenseOverlayEl.style.display = "none";
            return;
        }
        this.ensureLicenseBar();
        if (!this.licenseOverlayEl) return;
        this.licenseOverlayEl.style.display = "";

        const persistedKey = (this._lastLicenseKeyFromDv ?? "").trim();
        const errEl = this.licenseOverlayEl.querySelector(".license-bar-error") as HTMLSpanElement | null;
        if (errEl) {
            if (persistedKey.length > 0) {
                errEl.textContent = "Invalid key";
                errEl.style.display = "";
            } else {
                errEl.style.display = "none";
            }
        }
    }

    private buildPerValueDot(): HTMLButtonElement {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "pv-dot " + (this.perValueOn ? "pv-on" : "pv-off");
        btn.setAttribute("aria-pressed", this.perValueOn ? "true" : "false");
        btn.setAttribute("aria-label", this.perValueOn ? "Per-value mode on" : "Per-value mode off");
        btn.addEventListener("click", () => this.togglePerValue());
        return btn;
    }

    private togglePerValue(): void {
        const next = !this.perValueOn;
        if (next) {
            // Turning ON: snapshot current mode for every existing chip so they remain valid
            const m = this.effectiveLocalMode();
            this.chipModes = this.chips.map(() => m);
        }
        this.perValueOn = next;
        const formatPaneDefault = this.formattingSettings.proCard.perValue.value === true;
        this.persistPerValue(this.perValueOn, formatPaneDefault);
        this.cache.clear();
        if (this.hasActiveQuery()) this.executeFilter();
        this.persistChipsState();
        this.renderChips();
        this.renderDynamic();
    }

    private resetAll(): void {
        this.apiService.abort();
        if (this.debounceTimer) { clearTimeout(this.debounceTimer); this.debounceTimer = 0; }
        this.chips = [];
        this.chipModes = [];
        this.pendingInput = "";
        this.aiQuery = "";
        if (this.inputEl) this.inputEl.value = "";
        this.isLoading = false;
        this.statusMessage = "";
        this.statusIsError = false;
        this.inlineSuggestions = [];
        this.inlinePick = 0;
        this.clearAllFilters();
        this.renderChips();
        this.renderGhost();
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
        this.condensedPillEl = null;
        this.condensedGlyphEl = null;
        this.condensedLabelEl = null;
        this.condensedActiveGroup = null;
        this.pvDotEl = null;
        this.pvDotCondensedEl = null;
        this.licenseOverlayEl = null;
        this.auroraInputEl = null;
        this.auroraBtnEl = null;
        this.gcGhostEl = null;
        this.gcGhostTypedEl = null;
        this.gcGhostRestEl = null;
        this.gcHintEl = null;
        this.gcHintCountEl = null;
        this.inlineSuggestions = [];
        this.inlinePick = 0;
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

        // In AI mode the chip lists are visually reset — chips stay in memory so they
        // come back when the user leaves AI mode, but badges hide and popover state clears.
        if (this.currentMode === "ai") {
            this.posBadgeEl.style.display = "none";
            this.negBadgeEl.style.display = "none";
            this.posBadgeEl.classList.remove("active", "pop");
            this.negBadgeEl.classList.remove("active", "pop");
            return;
        }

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

    private resizePopover(): void {
        if (!this.chipsPopoverEl || this.chipsPopoverEl.style.display === "none") return;
        // offsetTop is relative to .smart-ai-slicer (position:relative), so this is pure DOM math
        const available = this.root.clientHeight - this.chipsPopoverEl.offsetTop - 8;
        this.chipsPopoverEl.style.height = Math.max(80, available) + "px";
    }

    private closePopover(): void {
        this.popoverMode = null;
        if (this.chipsPopoverEl) this.chipsPopoverEl.style.display = "none";
        this.teardownPopoverListeners();
        this.renderBadges();
    }

    private openPopoverListeners(): void {
        this.teardownPopoverListeners();
        // Close only when click lands outside the entire visual root
        const handler = (e: MouseEvent) => {
            const target = e.target as Node;
            if (!this.root.contains(target)) {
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
        header.className = "chips-popover-header " + (isNeg ? "chips-popover-header--neg" : "chips-popover-header--pos");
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

            // Double-click to edit inline within the popover row
            text.addEventListener("dblclick", (e) => {
                e.stopPropagation();
                this.editChipInline(idx, row, text);
            });

            // Per-value mode label (only shown when per-value is ON and not in AI mode)
            if (this.perValueOn && this.currentMode !== "ai") {
                const modeEl = document.createElement("span");
                modeEl.className = "chips-popover-mode-label";
                modeEl.textContent = this.chipModes[idx] ?? this.effectiveLocalMode();
                row.appendChild(modeEl);
            }

            const x = document.createElement("span");
            x.className = "chips-popover-x";
            x.textContent = "\u00D7";
            x.title = "Remove";
            x.addEventListener("mousedown", (e) => {
                e.preventDefault();
                this.chips.splice(idx, 1);
                this.chipModes.splice(idx, 1);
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
        this.resizePopover();
    }

    private editChipInline(index: number, rowEl: HTMLElement, textEl: HTMLElement): void {
        if (index < 0 || index >= this.chips.length) return;
        const original = this.chips[index];
        const wasNegative = this.isChipNegative(original);
        // Strip prefix for editing display when negative — user edits the underlying value
        const seedValue = wasNegative ? original.slice(1) : original;

        textEl.style.display = "none";

        const editInput = document.createElement("input");
        editInput.type = "text";
        editInput.className = "chip-edit-input";
        editInput.value = seedValue;
        editInput.spellcheck = false;
        rowEl.insertBefore(editInput, textEl);

        let finished = false;
        const finish = (save: boolean) => {
            if (finished) return;
            finished = true;
            if (save) {
                let raw = editInput.value.trim();
                // If chip was in the negative section and user didn't type a prefix,
                // re-prepend ! to preserve negativity. If they typed ! or - explicitly, accept as-is.
                if (wasNegative && raw.length > 0 && !/^[!-]/.test(raw)) {
                    raw = "!" + raw;
                }
                if (raw.length === 0) {
                    this.chips.splice(index, 1);
                    this.chipModes.splice(index, 1);
                } else if (raw !== original && this.chips.some((c, i) => i !== index && c === raw)) {
                    this.chips.splice(index, 1);
                    this.chipModes.splice(index, 1);
                } else {
                    this.chips[index] = raw;
                    // chipModes[index] unchanged — mode is preserved on edit
                }
                this.renderChips();
                this.executeFilter();
                this.persistChipsState();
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
                    this.chipModes.splice(index, 1);
                } else if (raw !== original && this.chips.some((c, i) => i !== index && c === raw)) {
                    // Duplicate → delete this one
                    this.chips.splice(index, 1);
                    this.chipModes.splice(index, 1);
                } else {
                    this.chips[index] = raw;
                    // chipModes[index] unchanged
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

        // Values already in either list — exclude from suggestions
        const usedValues = new Set(this.chips.map(c => (/^[!-]/.test(c) ? c.slice(1) : c).toLowerCase()));

        // Condensed mode — branch on inline-search toggle:
        //   inline ON  → comma-separated ghost + group pills only
        //   inline OFF → standard dropdown with values + group pills (active-group only)
        const inlineOn = this.formattingSettings?.proCard?.inlineSearch?.value === true;
        if (this.isCondensedLayout) {
            // Init / validate active group
            if (this.uniqueByColumn.length > 0) {
                if (this.condensedActiveGroup === null || !this.uniqueByColumn.some(g => g.name === this.condensedActiveGroup)) {
                    this.condensedActiveGroup = this.uniqueByColumn[0].name;
                }
            }
            const activeGroupData = this.uniqueByColumn.find(g => g.name === this.condensedActiveGroup);
            if (!activeGroupData) { this.closeSuggestions(); return; }

            const rawQuery = this.inputEl.value.trim();
            const qLower = rawQuery.toLowerCase();
            const skipUsed = this.currentMode !== "ai";
            const available = skipUsed
                ? activeGroupData.values.filter(v => !usedValues.has(v.toLowerCase()))
                : activeGroupData.values;

            if (inlineOn) {
                // Inline ghost path — suggestions ALWAYS use contains logic.
                const MAX_CONDENSED = 8;
                if (!rawQuery) {
                    // Empty input: preserve any arrow-nav / post-Enter state. The arrow handler
                    // and post-Enter populator are the only places that fill inlineSuggestions here.
                    this.renderCondensedGhost();
                } else {
                    const prefixes = available.filter(v => v.toLowerCase().startsWith(qLower));
                    const subs = available.filter(v => !v.toLowerCase().startsWith(qLower) && v.toLowerCase().includes(qLower));
                    this.inlineSuggestions = [...prefixes, ...subs].slice(0, MAX_CONDENSED);
                    this.inlinePick = 0;
                    this.renderCondensedGhost();
                }
                this.suggestFlat = [];
                this.suggestHighlight = -1;
                if (this.uniqueByColumn.length > 0) {
                    this.suggestEl.style.display = "";
                    this.renderCondensedGroupPills();
                }
                return;
            }

            // inline OFF in condensed → dropdown showing active group's values + pills (always)
            this.inlineSuggestions = [];
            this.inlinePick = 0;
            this.renderCondensedGhost();   // hides ghost (empty suggestions)
            const matchesC = rawQuery
                ? available.filter(v => v.toLowerCase().includes(qLower))
                : available;
            this.suggestFlat = matchesC.map(v => ({ col: this.condensedActiveGroup!, val: v }));
            this.suggestHighlight = -1;
            this.suggestEl.style.display = "";
            this.renderCondensedPillsAndList(matchesC);
            return;
        }

        // Inline ghost mode — compute suggestions and render ghost; skip dropdown
        const isInlineUS = this.formattingSettings?.proCard?.inlineSearch?.value === true;
        if (isInlineUS) {
            const rawQuery = this.inputEl.value.trim();
            if (!rawQuery) {
                // Preserve arrow-nav / post-Enter inlineSuggestions; only refresh the render.
                this.renderGhost();
                this.closeSuggestions();
                return;
            }
            const qLower = rawQuery.toLowerCase();
            const MAX_INLINE = 8;
            const prefixes: string[] = [];
            const substrings: string[] = [];
            const skipUsed = this.currentMode !== "ai"; // chips only matter in local modes
            for (const group of this.uniqueByColumn) {
                for (const v of group.values) {
                    if (skipUsed && usedValues.has(v.toLowerCase())) continue;
                    const vl = v.toLowerCase();
                    if (vl.startsWith(qLower) && prefixes.length < MAX_INLINE) prefixes.push(v);
                    else if (vl.includes(qLower) && (prefixes.length + substrings.length) < MAX_INLINE) substrings.push(v);
                    if (prefixes.length + substrings.length >= MAX_INLINE) break;
                }
                if (prefixes.length + substrings.length >= MAX_INLINE) break;
            }
            this.inlineSuggestions = [...prefixes, ...substrings];
            this.inlinePick = 0;
            this.renderGhost();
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
            const candidates = group.values.filter(v => !usedValues.has(v.toLowerCase()));
            const matches = query
                ? candidates.filter(v => v.toLowerCase().includes(query))
                : candidates;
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

        const list = document.createElement("div");
        list.className = "suggest-list";

        // Build group wrapper divs — pill click filters by toggling these visible/hidden
        const groupWrappers = new Map<string, HTMLDivElement>();
        let flatIdx = 0;
        for (const group of groups) {
            const wrapper = document.createElement("div");
            wrapper.className = "suggest-group";
            wrapper.dataset.col = group.col;

            const header = document.createElement("div");
            header.className = "suggest-group-header";
            header.textContent = group.col;
            wrapper.appendChild(header);

            for (const v of group.values) {
                const item = document.createElement("div");
                item.className = "suggest-item";
                if (flatIdx === this.suggestHighlight) item.classList.add("highlighted");
                item.textContent = v;
                const capturedVal = v;
                item.addEventListener("mousedown", (e) => {
                    e.preventDefault();
                    this.applySuggestion(capturedVal);
                });
                wrapper.appendChild(item);
                flatIdx++;
            }

            groupWrappers.set(group.col, wrapper);
            list.appendChild(wrapper);
        }

        // Pill bar — only when more than one group
        if (groups.length > 1) {
            const pillBar = document.createElement("div");
            pillBar.className = "suggest-pills";

            let activeFilter: string | null = null;

            const showGroup = (col: string | null) => {
                activeFilter = col;
                pillBar.querySelectorAll(".suggest-pill").forEach(p => p.classList.remove("active"));
                groupWrappers.forEach((wrapper, key) => {
                    wrapper.style.display = (col === null || key === col) ? "" : "none";
                });
                if (col !== null) {
                    const pill = Array.from(pillBar.querySelectorAll<HTMLElement>(".suggest-pill"))
                        .find(p => p.textContent === col);
                    pill?.classList.add("active");
                }
                list.scrollTop = 0;
            };

            for (const group of groups) {
                const pill = document.createElement("button");
                pill.className = "suggest-pill";
                pill.textContent = group.col;
                const targetCol = group.col;
                pill.addEventListener("mousedown", (e) => {
                    e.preventDefault();
                    // Toggle: clicking the active pill resets to show all
                    showGroup(activeFilter === targetCol ? null : targetCol);
                });
                pillBar.appendChild(pill);
            }

            // Pills go above the list
            this.suggestEl.appendChild(pillBar);
        }

        this.suggestEl.appendChild(list);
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
        if (this.isCondensedLayout) {
            this.inlineSuggestions = [];
            this.inlinePick = 0;
            if (this.gcGhostEl) this.gcGhostEl.style.display = "none";
            if (this.gcHintEl) this.gcHintEl.style.display = "none";
        }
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
                if (this.debounceTimer) { clearTimeout(this.debounceTimer); this.debounceTimer = 0; }
                this.chips.push(chipValue);
                this.chipModes.push(this.effectiveLocalMode());
                this.enforceSingleSelect();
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
        // Condensed pill sync
        if (this.condensedPillEl && this.condensedGlyphEl && this.condensedLabelEl) {
            const PILL_MODES = [
                { id: "contains", glyph: "⊆", label: "Contains" },
                { id: "exact",    glyph: "=",       label: "Exact"    },
                { id: "fuzzy",    glyph: "≈",  label: "Fuzzy"    },
                { id: "ai",       glyph: "✦",  label: "AI"       },
            ];
            const pm = PILL_MODES.find(x => x.id === this.currentMode) ?? PILL_MODES[0];
            this.condensedGlyphEl.textContent = pm.glyph;
            this.condensedLabelEl.textContent = pm.label;
            this.condensedPillEl.title = pm.label + "\nClick to cycle mode · right-click for previous";
        }

        // Per-value dot sync (both layouts). Hide entirely while in AI mode OR when Pro is locked.
        const animOn = this.formattingSettings?.proCard?.haloAnimation?.value === true;
        const isPro = this.licenseService?.isPro() ?? false;
        const dots = [this.pvDotEl, this.pvDotCondensedEl].filter(d => d !== null) as HTMLButtonElement[];
        for (const d of dots) {
            if (this.currentMode === "ai" || !isPro) {
                d.style.display = "none";
                continue;
            }
            d.style.display = "";
            d.classList.toggle("pv-on", this.perValueOn);
            d.classList.toggle("pv-off", !this.perValueOn);
            d.classList.toggle("pv-halo", this.perValueOn && animOn);
            d.setAttribute("aria-pressed", this.perValueOn ? "true" : "false");
            d.setAttribute("aria-label", this.perValueOn ? "Per-value mode on" : "Per-value mode off");
            d.title = this.perValueOn
                ? "Per-value mode ON — each added term keeps its mode.\nClick to switch to ALL."
                : "Per-value mode OFF — all terms use the current global mode.\nClick to switch to PER-VALUE.";
        }

        // Mode buttons
        for (const btn of this.modeButtons) {
            btn.classList.toggle("active", btn.dataset.mode === this.currentMode);
        }

        // Search button visibility — label/dots swap is handled in CSS via .aurora-busy
        if (this.searchBtn) {
            this.searchBtn.style.display = this.currentMode === "ai" ? "" : "none";
            this.searchBtn.disabled = this.isLoading;
            const lbl = this.searchBtn.querySelector(".search-btn-label") as HTMLSpanElement | null;
            if (lbl) lbl.textContent = "Search";
        }

        // AI Aurora state — drives all CSS animations
        const aiActive = this.currentMode === "ai";
        this.root.classList.toggle("aurora-idle", aiActive && !this.isLoading);
        this.root.classList.toggle("aurora-busy", aiActive &&  this.isLoading);

        // Clear button visibility (any input or active filter shows it)
        if (this.clearBtn) {
            this.clearBtn.style.display = this.hasAnyInput() ? "" : "none";
        }

        // Input placeholder — hide when condensed ghost is active
        if (this.inputEl) {
            if (this.isCondensedLayout && this.inlineSuggestions.length > 0) {
                this.inputEl.placeholder = "";
            } else {
                this.inputEl.placeholder = this.currentMode === "ai"
                    ? "Describe what you're looking for..."
                    : "Type to search, Enter to add term...";
            }
        }

        // Chips visibility
        if (this.chipsContainer) {
            this.chipsContainer.style.display = this.currentMode === "ai" ? "none" : "";
        }

        // Status
        if (this.statusEl) {
            while (this.statusEl.firstChild) this.statusEl.removeChild(this.statusEl.firstChild);

            // In AI mode the bouncing dots inside the input already convey "searching" —
            // suppress the redundant spinner + text in the status area. Errors and post-search
            // counts still render via the else-if branch below (they fire when isLoading=false).
            if (this.isLoading && this.currentMode !== "ai") {
                const spinner = document.createElement("span");
                spinner.className = "spinner";
                this.statusEl.appendChild(spinner);
                const msg = document.createElement("span");
                msg.textContent = " Searching...";
                this.statusEl.appendChild(msg);
            } else if (!this.isLoading && this.statusMessage) {
                const msg = document.createElement("span");
                msg.className = this.statusIsError ? "status-error" : "status-info";
                msg.textContent = this.statusMessage;
                this.statusEl.appendChild(msg);
            } else if (this.isSelectionRequired() && !this.hasAnyInput()) {
                const msg = document.createElement("span");
                msg.className = "status-info";
                msg.textContent = "Select a value to populate the page";
                this.statusEl.appendChild(msg);
            }
        }

        this.resizePopover();
    }

    private syncModeUI(): void {
        // Always run renderChips — renderBadges has its own AI-mode guard that hides
        // the pos/neg indicators (and any open popover content) when AI is active.
        this.renderChips();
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
        this.inlineSuggestions = [];
        this.inlinePick = 0;
        this.renderGhost();

        // Entering AI mode: dismiss any open included/excluded popover
        if (mode === "ai" && this.popoverMode !== null) {
            this.closePopover();
        }

        // Persist user's mode choice (Pattern 39)
        const formatPaneDefault = String(this.formattingSettings.searchSettingsCard.defaultMode.value?.value ?? "contains");
        this.persistMode(mode, formatPaneDefault);

        // Clear pending text and AI query but KEEP chips across all mode switches
        this.pendingInput = "";
        this.aiQuery = "";
        if (this.inputEl) this.inputEl.value = "";
        this.cache.clear(); // mode changed → invalidate cached results
        this.lastAppliedSelectionKey = ""; // force the next applyMatchedValues to push to PBI

        // Re-apply chips with new mode, or clear filter when entering AI mode
        if (mode !== "ai" && this.chips.length > 0) {
            this.executeFilter();
        } else if (mode === "ai") {
            this.clearAllFilters();
        }

        this.syncModeUI();
    }

    private renderGhost(): void {
        if (!this.gcGhostEl || !this.gcGhostTypedEl || !this.gcGhostRestEl || !this.gcHintEl || !this.gcHintCountEl) return;

        // Condensed mode uses its own renderer
        if (this.isCondensedLayout) {
            this.renderCondensedGhost();
            return;
        }

        const isInline = this.formattingSettings?.proCard?.inlineSearch?.value === true;
        if (!isInline || this.inlineSuggestions.length === 0) {
            this.gcGhostEl.style.display = "none";
            this.gcHintEl.style.display = "none";
            return;
        }
        const typed = this.inputEl?.value ?? "";
        const top = this.inlineSuggestions[this.inlinePick] ?? "";
        const isPrefix = top.toLowerCase().startsWith(typed.toLowerCase());
        if (isPrefix && typed.length < top.length) {
            this.gcGhostTypedEl.textContent = typed;
            this.gcGhostRestEl.textContent = top.slice(typed.length);
            this.gcGhostEl.style.display = "";
        } else {
            this.gcGhostEl.style.display = "none";
        }
        this.gcHintCountEl.textContent = (this.inlinePick + 1) + "/" + this.inlineSuggestions.length + " ";
        // Position hint clear of absolute buttons. Right-edges (at scale 1, matching CSS):
        //   clear-btn:  right:6  width:18  → right-edge = 24
        //   one badge:  right:30 width:22  → right-edge = 52  (:only-of-type rule)
        //   both badges:pos right:54 width:22 → right-edge = 76
        const _scale = parseFloat(this.root.style.getPropertyValue("--s") || "1") || 1;
        const _posVis = this.posBadgeEl?.style.display !== "none";
        const _negVis = this.negBadgeEl?.style.display !== "none";
        let _maxEdge = 0;
        if (this.clearBtn?.style.display !== "none") _maxEdge = Math.max(_maxEdge, 24);
        if (_posVis && _negVis) _maxEdge = Math.max(_maxEdge, 76);
        else if (_posVis || _negVis) _maxEdge = Math.max(_maxEdge, 52);
        this.gcHintEl.style.right = ((_maxEdge > 0 ? _maxEdge + 6 : 8) * _scale) + "px";
        this.gcHintEl.style.display = "";
    }

    private renderCondensedGhost(): void {
        if (!this.gcGhostEl || !this.gcGhostTypedEl || !this.gcGhostRestEl || !this.gcHintEl || !this.gcHintCountEl) return;
        if (this.inlineSuggestions.length === 0) {
            this.gcGhostEl.style.display = "none";
            this.gcHintEl.style.display = "none";
            if (this.inputEl) {
                this.inputEl.placeholder = this.currentMode === "ai"
                    ? "Describe what you're looking for..."
                    : "Type to search, Enter to add term...";
            }
            return;
        }
        // Hide placeholder so it doesn't show through the ghost text
        if (this.inputEl) this.inputEl.placeholder = "";

        const typed = this.inputEl?.value ?? "";
        const MAX_SHOW = 5;
        const shown = this.inlineSuggestions.slice(0, MAX_SHOW);
        const firstMatch = shown[0];
        // If the user arrow-navigated, input.value now equals a suggestion exactly —
        // show the typed value transparent + the OTHER suggestions as the gray comma list.
        const exactIdx = typed ? shown.findIndex(s => s.toLowerCase() === typed.toLowerCase()) : -1;

        if (!typed) {
            // Empty input: show all top suggestions comma-separated
            this.gcGhostTypedEl.textContent = "";
            this.gcGhostRestEl.textContent = shown.join(", ");
            this.gcGhostEl.style.display = "";
        } else if (exactIdx >= 0) {
            const others = shown.filter((_, i) => i !== exactIdx);
            this.gcGhostTypedEl.textContent = typed;
            this.gcGhostRestEl.textContent = others.length > 0 ? ", " + others.join(", ") : "";
            this.gcGhostEl.style.display = "";
        } else if (firstMatch.toLowerCase().startsWith(typed.toLowerCase()) && typed.length < firstMatch.length) {
            // Prefix match: overlay typed portion transparent, rest+others gray
            const rest = firstMatch.slice(typed.length);
            const others = shown.slice(1);
            this.gcGhostTypedEl.textContent = typed;
            this.gcGhostRestEl.textContent = rest + (others.length > 0 ? ", " + others.join(", ") : "");
            this.gcGhostEl.style.display = "";
        } else {
            // Substring / no-prefix match: all matches fully gray
            this.gcGhostTypedEl.textContent = "";
            this.gcGhostRestEl.textContent = shown.join(", ");
            this.gcGhostEl.style.display = "";
        }

        // Hint shows total match count
        this.gcHintCountEl.textContent = this.inlineSuggestions.length + " ";
        const _scale = parseFloat(this.root.style.getPropertyValue("--s") || "1") || 1;
        const _posVis = this.posBadgeEl?.style.display !== "none";
        const _negVis = this.negBadgeEl?.style.display !== "none";
        let _maxEdge = 0;
        if (this.clearBtn?.style.display !== "none") _maxEdge = Math.max(_maxEdge, 24);
        if (_posVis && _negVis) _maxEdge = Math.max(_maxEdge, 76);
        else if (_posVis || _negVis) _maxEdge = Math.max(_maxEdge, 52);
        this.gcHintEl.style.right = ((_maxEdge > 0 ? _maxEdge + 6 : 8) * _scale) + "px";
        this.gcHintEl.style.display = "";
    }

    private buildCondensedPillBar(): HTMLDivElement {
        const pillBar = document.createElement("div");
        pillBar.className = "suggest-pills";
        for (const group of this.uniqueByColumn) {
            const pill = document.createElement("button");
            pill.className = "suggest-pill" + (group.name === this.condensedActiveGroup ? " active" : "");
            pill.textContent = group.name;
            const targetCol = group.name;
            pill.addEventListener("mousedown", (e) => {
                e.preventDefault();
                if (this.condensedActiveGroup === targetCol) return;
                this.condensedActiveGroup = targetCol;
                this.updateSuggestions();
            });
            pillBar.appendChild(pill);
        }
        return pillBar;
    }

    private renderCondensedGroupPills(): void {
        if (!this.suggestEl) return;
        while (this.suggestEl.firstChild) this.suggestEl.removeChild(this.suggestEl.firstChild);
        this.suggestEl.appendChild(this.buildCondensedPillBar());
    }

    private renderCondensedPillsAndList(values: string[]): void {
        if (!this.suggestEl) return;
        while (this.suggestEl.firstChild) this.suggestEl.removeChild(this.suggestEl.firstChild);
        this.suggestEl.appendChild(this.buildCondensedPillBar());

        const list = document.createElement("div");
        list.className = "suggest-list";
        for (let i = 0; i < values.length; i++) {
            const v = values[i];
            const item = document.createElement("div");
            item.className = "suggest-item";
            if (i === this.suggestHighlight) item.classList.add("highlighted");
            item.textContent = v;
            const captured = v;
            item.addEventListener("mousedown", (e) => {
                e.preventDefault();
                this.applySuggestion(captured);
            });
            list.appendChild(item);
        }
        this.suggestEl.appendChild(list);
    }

    private debouncedFilter(): void {
        if (this.debounceTimer) clearTimeout(this.debounceTimer);
        this.debounceTimer = window.setTimeout(() => {
            this.debounceTimer = 0;
            this.executeFilter();
        }, 400);
    }
}
