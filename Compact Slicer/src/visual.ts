import "core-js/stable";
import "./../style/visual.less";

import powerbi from "powerbi-visuals-api";
import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;

import { VisualSettings, sanitizeSettings } from "./settings";
import { NumericSlicer } from "./slicer";
import { SlicerState, Defaults, FieldMode, Op } from "./types";
import { IFilterColumnTarget } from "powerbi-models";
import {
    buildNumericFilter, buildDateFilter, applyFilter, clearFilter,
    getFilterTarget, readExistingFilter, niceMin, niceMax, toIso, toMs, DAY_MS,
    startOfMonth, endOfMonth
} from "./filter";

// ─── Dark mode helper ──────────────────────────────────────────────────────────

function hexToLuminance(hex: string): number {
    try {
        const h = hex.replace("#", "");
        const r = parseInt(h.slice(0, 2), 16) / 255;
        const g = parseInt(h.slice(2, 4), 16) / 255;
        const b = parseInt(h.slice(4, 6), 16) / 255;
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    } catch {
        return 1;
    }
}

function isColorDark(hex: string | null | undefined): boolean {
    if (!hex) return false;
    return hexToLuminance(hex) < 0.5;
}

// ─── Lighten hex for accent-soft ──────────────────────────────────────────────

function lightenHex(hex: string, amount = 0.85): string {
    try {
        const h = hex.replace("#", "");
        const r = parseInt(h.slice(0, 2), 16);
        const g = parseInt(h.slice(2, 4), 16);
        const b = parseInt(h.slice(4, 6), 16);
        const lr = Math.round(r + (255 - r) * amount);
        const lg = Math.round(g + (255 - g) * amount);
        const lb = Math.round(b + (255 - b) * amount);
        return `#${lr.toString(16).padStart(2,"0")}${lg.toString(16).padStart(2,"0")}${lb.toString(16).padStart(2,"0")}`;
    } catch {
        return "#eff6ff";
    }
}

// ─── Visual class ──────────────────────────────────────────────────────────────

export class Visual implements IVisual {
    private host:               IVisualHost;
    private formattingService:  FormattingSettingsService;
    private settings:           VisualSettings;
    private container:          HTMLElement;

    private slicer:             NumericSlicer | null = null;
    private mode:               FieldMode = "numeric";
    private lastAppliedKey:     string = "";
    private defaults:           Defaults = { op: "between", a: "", b: "" };
    private defaultsCaptured:   boolean = false;
    private filterTarget:       IFilterColumnTarget | null = null;
    private resizeObserver:     ResizeObserver | null = null;
    private _lastDv:            powerbi.DataView | null = null;

    /** Slider domain snapshot — captured when the column changes or when
     *  the user has no active filter. Once a filter is set, the snapshot
     *  is HELD so dragging the thumbs doesn't shrink the track. External
     *  filters (other visuals, filter pane) ARE still detected via a
     *  heuristic — see `_lastDataObserved` and `_lastStateKey` below. */
    private domainSnapshot:     { key: string; min: number; max: number } | null = null;

    /** Most-recent data range we observed from the dataView, used to detect
     *  external filter changes: if the data range moves between two updates
     *  while the slicer's own state hasn't changed, an external filter
     *  must have applied and we should refresh the snapshot. */
    private _lastDataObserved:  { min: number; max: number; colKey: string } | null = null;
    private _lastStateKey:      string = "";

    /** Wall-clock guard around recent commits. PBI fires multiple update()
     *  calls per commit (one for applyJsonFilter, one for persistProperties)
     *  with potentially stale metadata in between. Within this guard window
     *  we DON'T treat data-range changes as external — they're round-trip
     *  echoes from our own commit. */
    private _lastCommitFiredAt: number = 0;

    /** Tracks the previously bound column's queryName so we can detect
     *  rebinding and invalidate column-specific caches (defaults, filter
     *  state, lastAppliedKey). Without this, the persisted state from the
     *  previous column gets restored against the new column's domain. */
    private lastColKey:         string = "";

    constructor(options: VisualConstructorOptions) {
        this.host               = options.host;
        this.formattingService  = new FormattingSettingsService();
        this.settings           = new VisualSettings();

        // .cs-root fills the entire visual tile (LESS handles all layout)
        const root = document.createElement("div");
        root.className = "cs-root";
        options.element.appendChild(root);
        this.container = root;

        // ResizeObserver — STRETCH mode reads .cs-root.clientHeight, which
        // does NOT trigger update() on inner-grid resizes. Observer covers it.
        if (typeof ResizeObserver !== "undefined") {
            this.resizeObserver = new ResizeObserver(() => this.applyScale());
            this.resizeObserver.observe(this.container);
        }
    }

    update(options: VisualUpdateOptions): void {
        try {
            this.render(options);
        } catch (e) {
            // §4.3: an exception mid-render would otherwise freeze the visual silently.
            this.showLanding(`Compact Slicer error: ${(e as Error)?.message ?? e}`);
        }
    }

    private render(options: VisualUpdateOptions): void {
        const dv = options.dataViews?.[0];
        this.settings = dv
            ? sanitizeSettings(this.formattingService.populateFormattingSettingsModel(VisualSettings, dv))
            : new VisualSettings();

        // No data — show landing page
        if (!dv || !dv.categorical?.categories?.length) {
            this.showLanding();
            return;
        }

        const cat = dv.categorical.categories[0];
        const colMeta = cat.source;
        const colType = colMeta.type as any;

        // Detect field mode
        const isDate    = !!(colType?.dateTime || colType?.temporal);
        const isNumeric = !!(colType?.numeric || colType?.integer || colType?.real);

        if (!isDate && !isNumeric) {
            this.showLanding("Bind a numeric or date field to filter by.");
            return;
        }

        this.mode = isDate ? "date" : "numeric";

        // ── Column-change detection ─────────────────────────────────────────
        // When the user rebinds the Field role to a different column, the
        // previous column's persisted state, defaults, and de-dupe key are
        // all stale. Detect the change here and invalidate everything that
        // was tied to the previous column. Without this, the slicer renders
        // the previous column's values against the new column's data.
        const colKey = (cat.source.queryName ?? cat.source.displayName ?? "").trim();
        const columnChanged = this.lastColKey !== "" && this.lastColKey !== colKey;
        this.lastColKey = colKey;

        if (columnChanged) {
            this.defaults = { op: "between", a: "", b: "" };
            this.defaultsCaptured = false;
            this.lastAppliedKey   = "";
            this.domainSnapshot   = null;
        }

        // Filter target
        this.filterTarget = getFilterTarget(dv);

        // Default selection — re-evaluated on EVERY update() so:
        //   1. Dynamic DAX measures (relative-date defaults, context-sensitive
        //      flags) follow the current filter context — external cross-filter
        //      changes propagate live into defaults.
        //   2. Unmapping the Default Selection role immediately clears the
        //      captured defaults rather than leaving stale values until a page
        //      switch.
        //
        // Two supported patterns:
        //   1. FLAG pattern: measure returns 1/0 (or true/false) per row. The
        //      visual collects FIELD VALUES of the 1-marked rows.
        //   2. DIRECT pattern: measure returns the field value itself for
        //      matching rows (blank otherwise). Used as-is.
        //
        // Reset first, then re-capture if a measure is bound.
        const nextDefaults: Defaults = { op: this.defaults.op, a: "", b: "" };

        const defMeasureVals = dv.categorical?.values?.[0]?.values;
        const categoryVals   = dv.categorical?.categories?.[0]?.values ?? [];
        if (defMeasureVals?.length) {
            const isFlagPattern = defMeasureVals.every(
                (v: any) => v == null || v === 0 || v === 1 || v === true || v === false
            );
            const isSelected = (v: any) => v === 1 || v === true;

            if (this.mode === "numeric") {
                const nums: number[] = [];
                if (isFlagPattern) {
                    for (let i = 0; i < defMeasureVals.length; i++) {
                        if (isSelected(defMeasureVals[i])) {
                            const fv = categoryVals[i];
                            if (typeof fv === "number" && !isNaN(fv)) nums.push(fv);
                        }
                    }
                } else {
                    for (const raw of defMeasureVals) {
                        if (typeof raw === "number" && !isNaN(raw)) nums.push(raw);
                        else if (typeof raw === "string" && raw && !isNaN(parseFloat(raw))) nums.push(parseFloat(raw));
                    }
                }
                if (nums.length > 0) {
                    const lo = Math.min(...nums);
                    const hi = Math.max(...nums);
                    nextDefaults.a = String(lo);
                    if (hi !== lo) nextDefaults.b = String(hi);
                }
            } else {
                // date mode
                const dates: number[] = [];
                if (isFlagPattern) {
                    for (let i = 0; i < defMeasureVals.length; i++) {
                        if (isSelected(defMeasureVals[i])) {
                            const fv = categoryVals[i];
                            if (fv instanceof Date) dates.push(fv.getTime());
                        }
                    }
                } else {
                    for (const raw of defMeasureVals) {
                        if (raw instanceof Date) dates.push(raw.getTime());
                        else if (typeof raw === "string" && raw) {
                            const t = new Date(raw).getTime();
                            if (!isNaN(t)) dates.push(t);
                        }
                    }
                }
                if (dates.length > 0) {
                    const lo = Math.min(...dates);
                    const hi = Math.max(...dates);
                    nextDefaults.a = toIso(lo);
                    if (hi !== lo) nextDefaults.b = toIso(hi);
                }
            }
        }
        this.defaults = nextDefaults;
        this.defaultsCaptured = !!nextDefaults.a;

        // Compute enabled operators + default operator from the Slicer mode
        // format-pane card. If the developer disabled all operators we still
        // need at least one to render — fall back to `defaultOp`.
        const sm = (this.settings as any).slicerMode;
        const cfgDefaultOp = (sm?.defaultOp?.value?.value as Op) ?? "between";
        const enabledOps: Op[] = [];
        if (sm?.showBetween?.value !== false) enabledOps.push("between");
        if (sm?.showGt?.value      !== false) enabledOps.push("gt");
        if (sm?.showGte?.value     !== false) enabledOps.push("gte");
        if (sm?.showLt?.value      !== false) enabledOps.push("lt");
        if (sm?.showLte?.value     !== false) enabledOps.push("lte");
        if (sm?.showEq?.value      !== false) enabledOps.push("eq");
        if (enabledOps.length === 0) enabledOps.push(cfgDefaultOp);
        // Ensure defaultOp is always reachable even if its toggle was turned off
        if (!enabledOps.includes(cfgDefaultOp)) enabledOps.unshift(cfgDefaultOp);

        // Restore persisted state — must happen BEFORE domain computation.
        // Persisted state is tagged with the column's queryName so we ignore
        // it when the binding has changed (a fresh state will be hydrated
        // from the new column's domain below).
        let state: SlicerState = { op: cfgDefaultOp, a: "", b: "" };
        try {
            const saved = dv.metadata?.objects?.["general"]?.["state"] as string | undefined;
            if (saved) {
                const parsed = JSON.parse(saved) as Partial<SlicerState> & { colKey?: string };
                const savedColKey = parsed.colKey ?? "";
                // Only restore if the saved state was tagged to this same column
                // (or untagged, for back-compat with reports saved before this fix).
                if (!savedColKey || savedColKey === colKey) {
                    if (parsed.op) state.op = parsed.op;
                    if (parsed.a != null) state.a = String(parsed.a);
                    if (parsed.b != null) state.b = String(parsed.b);
                }
            }
        } catch { /* ignore malformed */ }

        // If the persisted (or default) op was disabled in the format pane,
        // force-correct it to the configured default. This keeps the cycle
        // and pill in a valid state regardless of what was previously saved.
        if (!enabledOps.includes(state.op)) {
            state.op = enabledOps.includes(cfgDefaultOp) ? cfgDefaultOp : enabledOps[0];
        }

        // ── Compute the "current" data range from the dataView ─────────────
        //
        // An empty values array can mean two very different things:
        //   (a) The bound column genuinely has no values — show landing.
        //   (b) The user's own filter (or external) reduced data to zero —
        //       keep the slicer visible so they can adjust. We detect this
        //       by checking whether a prior snapshot exists for this column.
        const haveSnapshot = !!this.domainSnapshot && this.domainSnapshot.key === colKey;

        let currentMin: number, currentMax: number;
        // Sorted unique values in the column. Passed to the slicer; if the
        // count is small the slicer switches to DISCRETE mode (snap to actual
        // values, ticks at value positions).
        let discreteValues: number[] = [];
        if (this.mode === "numeric") {
            const vals = (cat.values as (number | null)[]).filter((v): v is number => v != null && !isNaN(v));
            if (!vals.length) {
                if (haveSnapshot) {
                    // Filter excluded all rows — reuse snapshot, slicer stays visible
                    currentMin = this.domainSnapshot!.min;
                    currentMax = this.domainSnapshot!.max;
                } else {
                    this.showLanding("No numeric values in the bound field.");
                    return;
                }
            } else {
                discreteValues = Array.from(new Set(vals)).sort((a, b) => a - b);
                // Use the ACTUAL min/max (not niceMin/Max rounding) so the
                // discrete value list aligns exactly with the domain endpoints.
                currentMin = discreteValues[0];
                currentMax = discreteValues[discreteValues.length - 1];
                if (currentMin === currentMax) currentMax = currentMin + 1;
            }
        } else {
            const dates = (cat.values as (Date | null)[]).filter((v): v is Date => v instanceof Date);
            if (!dates.length) {
                if (haveSnapshot) {
                    currentMin = this.domainSnapshot!.min;
                    currentMax = this.domainSnapshot!.max;
                } else {
                    this.showLanding("No date values in the bound field.");
                    return;
                }
            } else {
                const ms = dates.map(d => d.getTime());
                discreteValues = Array.from(new Set(ms)).sort((a, b) => a - b);
                currentMin = discreteValues[0];
                currentMax = discreteValues[discreteValues.length - 1];
                if (currentMin === currentMax) currentMax = currentMin + DAY_MS;
            }
        }

        // ── Snapshot logic ────────────────────────────────────────────────
        // The slider's domain must NOT shrink when the user sets their own
        // filter (the dataView contracts to the filtered range, which would
        // collapse the track). But EXTERNAL filters (other visuals, filter
        // pane) SHOULD refresh the domain so the user can see the new range.
        //
        // Heuristic: if the data range moves while our state didn't change
        // (and we're not in the post-commit echo window), an external filter
        // is at play → refresh snapshot. Otherwise hold.
        const myFilterActive = !!(state.a || state.b);
        const snap = this.domainSnapshot;

        const stateKey       = `${state.op}|${state.a}|${state.b}`;
        const prevData       = this._lastDataObserved;
        const colSame        = !!(prevData && prevData.colKey === colKey);
        const stateUnchanged = stateKey === this._lastStateKey;
        const dataMoved      = !!(prevData && colSame &&
                                  (prevData.min !== currentMin || prevData.max !== currentMax));
        const inCommitGuard  = (Date.now() - this._lastCommitFiredAt) < 500;
        const externalFilterChanged = !inCommitGuard && stateUnchanged && dataMoved;

        this._lastDataObserved = { min: currentMin, max: currentMax, colKey };
        this._lastStateKey     = stateKey;

        if (!snap || snap.key !== colKey || !myFilterActive || externalFilterChanged) {
            this.domainSnapshot = { key: colKey, min: currentMin, max: currentMax };
        }

        const domainMin = this.domainSnapshot.min;
        const domainMax = this.domainSnapshot.max;

        // Also read filter set from outside (cross-report sync)
        const extFilter = readExistingFilter(
            dv.metadata?.objects?.["general"]?.["filter"],
            this.mode
        );
        if (extFilter && !state.a && !state.b) {
            state = extFilter;
        }

        // Note: empty state is kept canonical — display fallback in
        // slicer.ts (`getDisplayFallback`) ensures inputs always show a
        // value (default measure → domain edge) without forcing hasValue=true
        // on initial load. This means the × button stays hidden until the
        // user actually constrains the filter.

        // Theme resolution — Auto / Dark / Light / Transparent
        let bgHex: string | null = null;
        try {
            bgHex = (this.host.colorPalette as any).background?.value ?? null;
        } catch { /* not all hosts expose this */ }
        const themeSetting = ((this.settings.appearance as any).themeMode?.value?.value ?? "auto") as
            "auto" | "dark" | "light" | "transparent";
        const transparent = themeSetting === "transparent";
        const dark =
            themeSetting === "dark"  ? true  :
            themeSetting === "light" ? false :
            isColorDark(bgHex); // auto + transparent fall through to host detection

        // Accent color
        let accent = "#2563eb";
        try {
            const userAccent = (this.settings.appearance.accentColor as any)?.value?.value;
            if (userAccent) {
                accent = userAccent;
            } else {
                accent = (this.host.colorPalette as any).getColor("data-1")?.value ?? accent;
            }
        } catch { /* use default */ }

        // High-contrast mode
        let hcMode = false;
        try {
            hcMode = (this.host.colorPalette as any).isHighContrast === true;
        } catch { /* not supported */ }

        // Build domain strings for date mode
        const domainForSlicer: [number, number] | [string, string] =
            this.mode === "date"
                ? [toIso(domainMin), toIso(domainMax)]
                : [domainMin, domainMax];

        // Ensure defaults b for between mode defaults to domainMax
        if (!this.defaults.b && this.mode === "date") {
            this.defaults.b = toIso(domainMax);
        } else if (!this.defaults.b && this.mode === "numeric") {
            this.defaults.b = String(domainMax);
        }

        // Clear landing page if shown
        this.clearLanding();

        // Create or update slicer
        const slicerOpts = {
            container:  this.container,
            mode:       this.mode,
            state,
            defaults:   this.defaults,
            domain:     domainForSlicer,
            settings:   this.settings,
            dark,
            enabledOps,
            defaultOp:  cfgDefaultOp,
            discreteValues,
            onFilter:   (s: SlicerState) => this.applySlicerFilter(s),
            onPersist:  (s: SlicerState) => this.persistState(s),
        };

        if (this.slicer) {
            this.slicer.update(slicerOpts);
        } else {
            this.slicer = new NumericSlicer(slicerOpts);
        }

        // Toggle dark + transparent at the root level (so CSS variables cascade).
        // Per §P33: these class toggles must run regardless of any fast-path
        // bail-outs — they belong before any data-hash gate.
        this.container.classList.toggle("cs-dark",        dark);
        this.container.classList.toggle("cs-transparent", transparent);

        // Apply CSS variable overrides from format pane
        this.applyCssVars(this.container, accent, dark, hcMode, transparent);

        // Stash dataView for getFormattingModel() (view-aware visibility)
        this._lastDv = dv;

        // Apply scale (chrome + text) — also called by ResizeObserver
        this.applyScale();
    }

    // ─── Compute chrome + text scales for STRETCH mode ─────────────────────────
    private computeStretchScales(): { chrome: number; text: number } {
        const sc   = this.settings.scaling;
        const wrapH = this.container?.clientHeight ?? 36;
        const refH = Math.max(8, Number(sc.referenceSize?.value) || 36);
        const minS = Math.max(0.1, Number(sc.minScale?.value) || 0.5);
        const maxS = Math.max(minS, Number(sc.maxScale?.value) || 8);
        const chrome = Math.max(minS, Math.min(maxS, (wrapH || refH) / refH));

        const mode = (sc.scaleMode?.value as any)?.value ?? "auto";
        if (mode === "fixed") {
            const fs = Number(sc.fixedScale?.value) || 1;
            const fixed = Math.max(0.5, Math.min(4.0, fs));
            return { chrome: fixed, text: fixed };
        }

        // textScaling: 0 = text fixed at user's px; 100 = text fully scales with container
        const tf = Math.max(0, Math.min(100, Number(sc.textScaling?.value) || 0)) / 100;
        const text = 1 + (chrome - 1) * tf;
        return { chrome, text };
    }

    private applyScale(): void {
        if (!this.container) return;
        const { chrome, text } = this.computeStretchScales();
        this.container.style.setProperty("--scale", String(chrome));
        this.container.style.setProperty("--text-scale", String(text));
    }

    // ─── Apply format pane color overrides as CSS variables ─────────────────────
    private applyCssVars(
        container: HTMLElement,
        accent: string,
        dark: boolean,
        hcMode: boolean,
        transparent: boolean
    ): void {
        const s  = this.settings;
        const cp = this.host.colorPalette as any;

        const setVar = (name: string, val: string | null | undefined) => {
            if (val) container.style.setProperty(name, val);
            else container.style.removeProperty(name);
        };

        if (hcMode) {
            setVar("--cs-ink",          cp.foreground?.value ?? null);
            setVar("--cs-surface",      cp.background?.value ?? null);
            setVar("--cs-accent",       cp.foregroundSelected?.value ?? null);
            setVar("--cs-line",         cp.foreground?.value ?? null);
            setVar("--cs-line-strong",  cp.foreground?.value ?? null);
        } else {
            setVar("--cs-accent",      accent);
            setVar("--cs-accent-soft", lightenHex(accent, dark ? 0.3 : 0.85));
        }

        // Pipe pickers unconditionally — even in transparent mode. The LESS
        // .cs-transparent block sets these variables to `transparent` by
        // default, so when a picker is null the variable is removed and the
        // class rule's `transparent` wins. When the user explicitly picks a
        // color, the inline style set here beats the class rule and the
        // picker color shows through. Trade-off vs parent §7.9: a stale
        // background color persisted from a previous dark/light session
        // will still apply in transparent mode — user can clear the picker
        // to revert. Honors the "color pickers always override" contract.
        setVar("--cs-border",  (s.appearance.borderColor as any)?.value?.value);
        setVar("--cs-pill-bg", (s.operatorPill.background as any)?.value?.value);
        setVar("--cs-area-bg", (s.sliderArea.background as any)?.value?.value);
        setVar("--cs-pill-text",      (s.operatorPill.textColor as any)?.value?.value);
        setVar("--cs-track-off",      (s.track.inactiveColor as any)?.value?.value);
        setVar("--cs-track-on",       (s.track.activeColor as any)?.value?.value);
        setVar("--cs-thumb",          (s.thumbs.color as any)?.value?.value);
        setVar("--cs-thumb-hover",    (s.thumbs.hoverColor as any)?.value?.value);
        setVar("--cs-tick-off",       (s.ticks.inactiveColor as any)?.value?.value);
        setVar("--cs-tick-on",        (s.ticks.activeColor as any)?.value?.value);
        setVar("--cs-input-color",    (s.inputText.valueColor as any)?.value?.value);
        setVar("--cs-operator-color", (s.inputText.operatorColor as any)?.value?.value);
    }

    // ─── Apply filter to Power BI host ─────────────────────────────────────────
    private applySlicerFilter(state: SlicerState): void {
        const key = `${state.op}|${state.a}|${state.b}`;
        if (key === this.lastAppliedKey) return;
        this.lastAppliedKey = key;
        // Open a guard window — the next ~500ms of PBI updates carry stale
        // metadata from the round-trip and must NOT be misread as external
        // filter changes (see _lastCommitFiredAt comment).
        this._lastCommitFiredAt = Date.now();

        if (!state.a && !state.b) {
            clearFilter(this.host);
            return;
        }

        if (!this.filterTarget) return;

        let filter: any = null;
        if (this.mode === "numeric") {
            let a = parseFloat(state.a);
            let b = parseFloat(state.b);

            if (state.op === "between") {
                // Open bound: same value the empty input displays (getDisplayFallback)
                if (isNaN(a)) a = this.openBound("a") ?? NaN;
                if (isNaN(b)) b = this.openBound("b") ?? NaN;
                if (isNaN(a) || isNaN(b)) { clearFilter(this.host); return; }
            } else {
                if (isNaN(a)) { clearFilter(this.host); return; }
            }
            filter = buildNumericFilter(state.op, a, b, this.filterTarget as any);
        } else {
            let aStr = state.a;
            let bStr = state.b;
            if (state.op === "between") {
                if (!aStr) { const n = this.openBound("a"); if (n != null) aStr = toIso(n); }
                if (!bStr) { const n = this.openBound("b"); if (n != null) bStr = toIso(n); }
            }
            filter = buildDateFilter(state.op, aStr, bStr, this.filterTarget as any);
        }

        if (filter) {
            applyFilter(this.host, filter);
        } else {
            clearFilter(this.host);
        }
    }

    // ─── Persist slicer state via persistProperties ────────────────────────────
    // Tag with current colKey so a later column rebind can detect that the
    // persisted state belongs to a different column and discard it.
    /** Value for an empty Between bound — mirrors the slicer's display
     *  fallback: Default Selection value inside the domain → domain edge. */
    private openBound(bind: "a" | "b"): number | null {
        const dom = this.domainSnapshot;
        if (!dom) return null;
        const def = bind === "a" ? this.defaults.a : this.defaults.b;
        const n = !def ? null : this.mode === "date" ? toMs(def) : parseFloat(def);
        if (n != null && !isNaN(n) && n >= dom.min && n <= dom.max) return n;
        return bind === "a" ? dom.min : dom.max;
    }

    private persistState(state: SlicerState): void {
        this.host.persistProperties({
            merge: [{
                objectName: "general",
                selector:   null,
                properties: {
                    state: JSON.stringify({
                        op:     state.op,
                        a:      state.a,
                        b:      state.b,
                        colKey: this.lastColKey
                    })
                }
            }]
        });
    }

    // ─── Landing page helpers ──────────────────────────────────────────────────
    private showLanding(msg = "Bind a numeric or date field to filter by."): void {
        this.clearLanding();
        if (this.slicer) {
            this.slicer.destroy();
            this.slicer = null;
        }
        const el = document.createElement("div");
        el.className = "cs-landing";
        el.setAttribute("data-landing", "1");

        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", "0 0 16 16");
        svg.setAttribute("fill", "currentColor");
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", "M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1zm0 1.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11zM7.25 5v2.5H4.75v1.5h2.5V11.5h1.5V9h2.5V7.5h-2.5V5h-1.5z");
        svg.appendChild(path);

        const span = document.createElement("span");
        span.textContent = msg;

        el.appendChild(svg);
        el.appendChild(span);
        this.container.appendChild(el);
    }

    private clearLanding(): void {
        const existing = this.container.querySelector("[data-landing]");
        if (existing) this.container.removeChild(existing);
    }

    // ─── Format model ─────────────────────────────────────────────────────────
    getFormattingModel(): powerbi.visuals.FormattingModel {
        const s = this.settings;
        if (s?.scaling) {
            const mode    = (s.scaling.scaleMode?.value as any)?.value ?? "auto";
            const isAuto  = mode === "auto";
            const isFixed = mode === "fixed";

            (s.scaling.referenceSize as any).visible = isAuto;
            (s.scaling.textScaling as any).visible   = isAuto;
            (s.scaling.minScale as any).visible      = isAuto;
            (s.scaling.maxScale as any).visible      = isAuto;
            (s.scaling.fixedScale as any).visible    = isFixed;
        }
        return this.formattingService.buildFormattingModel(s);
    }
}
