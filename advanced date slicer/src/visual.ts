"use strict";

import "core-js/stable";
import "./../style/visual.less";

import powerbi from "powerbi-visuals-api";
import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import VisualObjectInstanceEnumeration = powerbi.VisualObjectInstanceEnumeration;
import EnumerateVisualObjectInstancesOptions = powerbi.EnumerateVisualObjectInstancesOptions;
import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";
import { valueFormatter } from "powerbi-visuals-utils-formattingutils";

import { VisualSettingsModel, sanitizeSettings } from "./settings";
import { parseDataView, ParseResult, DateColumnInfo, toNoon, localNoon, dayKey } from "./dataParser";
import { buildDateRangeFilter, applyFilter, readExistingFilter } from "./filterBuilder";
import { PRESETS, PresetDef, clampRange, WeekStart } from "./presets";
import { Bucket, Granularity, buildBuckets, bucketIndexContaining } from "./buckets";

const ROOT_CLASS = "ds-root";

/**
 * Module-level session state. Survives constructor re-instantiation (page
 * navigation), resets on report refresh / module reload.
 */
type SelectionMode = "range" | "single";

/** Per-instance transient state. Lives on `Visual` (NOT module-level) so two
 *  copies of this slicer on the same page each have their own drill /
 *  granularity / selection-mode / widest-seen state. Module-level state
 *  would cause cross-instance interference — fails AppSource's "multiple
 *  instances on the same page" tests. */
interface SessionState {
    granularity?: Granularity;
    /** Drill range (ms timestamps) — when set, the slicer's bucket bounds
     *  are constrained to this range. Auto-set when the user drills into a
     *  finer granularity via the in-visual Y/Q/M/W/D control. Cleared by
     *  the Reset and Expand toolbar buttons. */
    drillStart?: number;
    drillEnd?: number;
    /** Runtime override for selection mode — set by the in-visual toggle. */
    selectionMode?: SelectionMode;
    /** Widest date range ever observed for the bound column. Prevents the
     *  slicer's own committed filter from shrinking the track bounds on
     *  subsequent updates (self-filter loop). Reset on column change. */
    widestMin?: number;
    widestMax?: number;
    widestCol?: string;
    /** Was the Default Selection role bound on the previous update? Lets us
     *  detect a fresh binding (false → true transition) and apply the
     *  default LIVE — overriding whatever stale filter was persisted. */
    lastSeenDefaultBinding?: boolean;
    /** First persisted filter we saw on initial render (i.e. the range the
     *  report was published with). Reset uses this as a fallback when no
     *  Default Selection is bound, so users can always get back to the
     *  state the author shipped. */
    publishedFilter?: [number, number];
    _lastFp?: { granularity?: Granularity; selectionMode?: SelectionMode };
}

/** Theme palettes — applied via persistProperties when user flips the dropdown. */
type ThemeName = "dark" | "light" | "transparent";
const THEME_PALETTES: Record<"dark" | "light", Record<string, Record<string, string>>> = {
    dark: {
        container:          { background: "#0e1219", borderColor: "#1a1f29" },
        header:             { labelColor: "#8b96ad", scopeColor: "#6e798f" },
        readout:            { valueColor: "#ffffff", separatorColor: "#6e798f", spanColor: "#8b96ad" },
        track:              { trackColor: "#05070b", fillColor: "#5a7dff", fillGlowColor: "#508cff" },
        thumbs:             { fillColor: "#1a2540", borderColor: "#78aaff", glowColor: "#508cff" },
        ticks:              { minorColor: "#a0b4dc29", majorColor: "#bed2ff6b" },
        axisLabels:         { color: "#6e798f" },
        tooltip:            { background: "#0c1220", borderColor: "#78aaff", textColor: "#eaf1ff" },
        presets:            { bgColor: "#0c1220", bgActiveColor: "#1a2540", borderColor: "#1a1f29", textColor: "#8b96ad", textActiveColor: "#eaf1ff" },
        granularityControl: { bgColor: "#0c1220", bgActiveColor: "#1a2540", borderColor: "#1a1f29", textColor: "#8b96ad", textActiveColor: "#eaf1ff", glowColor: "#508cff" }
    },
    light: {
        // Per design spec — see "claude design plan/light mode.md"
        container:          { background: "#FFFFFF", borderColor: "#E1E4ED" },
        header:             { labelColor: "#6B7388", scopeColor: "#A3A9BD" },
        readout:            { valueColor: "#0D1330", separatorColor: "#6B7388", spanColor: "#6B7388" },
        // Track fill base = mid stop of the design gradient. The light-theme LESS
        // applies the actual top→bottom gradient via class override.
        track:              { trackColor: "#E8ECF6", fillColor: "#3A5FE6", fillGlowColor: "#5A7DFF" },
        thumbs:             { fillColor: "#FFFFFF", borderColor: "#4A6FE0", glowColor: "#3A5FE6" },
        ticks:              { minorColor: "#3C465A2E", majorColor: "#283C8C8C" },
        axisLabels:         { color: "#6B7388" },
        // Magnifier in light mode: white surface, dark navy text, blue
        // accent border. Inverted from dark mode to match the rest of the
        // light palette (was previously a stale dark-on-light combo).
        tooltip:            { background: "#FFFFFF", borderColor: "#3A5FE68C", textColor: "#0D1330" },
        presets:            { bgColor: "#EAF0FF", bgActiveColor: "#3A5FE6", borderColor: "#E1E4ED", textColor: "#6B7388", textActiveColor: "#FFFFFF" },
        granularityControl: { bgColor: "#EAF0FF", bgActiveColor: "#3A5FE6", borderColor: "#E1E4ED", textColor: "#6B7388", textActiveColor: "#FFFFFF", glowColor: "#3A5FE6" }
    }
};

/** Background fills removed in Transparent mode. Track, thumbs, tooltip and active chips keep theirs. */
const TRANSPARENT_FILLS = new Set(["container.background", "presets.bgColor", "granularityControl.bgColor"]);

interface RenderState {
    parse: ParseResult;
    /** Buckets that the slider operates on at the current granularity. */
    buckets: Bucket[];
    /** Selected bucket-index pair, normalised so [0] <= [1]. */
    selection: [number, number];
    activePreset: string | null;
    /** Drag in progress on which thumb (0 = lo, 1 = hi). */
    draggingIdx: number | null;
}

export class Visual implements IVisual {
    private host: IVisualHost;
    private root: HTMLElement;
    private settingsService: FormattingSettingsService;
    private settings: VisualSettingsModel = new VisualSettingsModel();

    private state: RenderState = {
        parse: { ok: false, dates: [], minDate: localNoon(2026, 0, 1), maxDate: localNoon(2026, 0, 31) },
        buckets: [],
        selection: [0, 0],
        activePreset: null,
        draggingIdx: null
    };

    private pendingSelection: [number, number] | null = null;
    private lastAppliedKey: string = "";
    private _lastStructuralKey: string = "";
    /** PBI viewport — captured per update() so computeScale() can read it. */
    private _viewport: { width: number; height: number } = { width: 1200, height: 600 };
    /** Half-thumb clearance on each side of the track. Always = scaled-thumb / 2 + 1
     *  (border). Drives both the LESS positioning (`var(--ds-track-pad)`) and the
     *  JS positioning math (clientX→ratio, ratio→css). Stays in sync with the
     *  format-pane Thumb Size and the Scaling factor so the thumb is never
     *  clipped at the track edges, no matter the scale. */
    private _trackPad: number = 14;
    /** Per-instance transient state — see `SessionState` interface for fields.
     *  Module-level was rejected because two copies of this visual on the same
     *  page would clobber each other's drill / granularity / selection-mode. */
    private _sessionState: SessionState = {};
    /** Cached date formatter built from the bound column's `format` string.
     *  Refreshed when the format string changes between updates. */
    private _dateFormatter: { format: string | null; fmt: { format(v: unknown): string } | null } = { format: null, fmt: null };
    /** Date range the user had selected immediately BEFORE clicking a preset
     *  chip. Stored as [Date, Date] (granularity-agnostic) so it survives
     *  drill / granularity changes between activate and deactivate. Cleared
     *  whenever the user moves the thumbs or otherwise breaks the preset. */
    private _prePresetRange: [Date, Date] | null = null;
    /** Track-hover preview state. When non-null, the magnifier centers its
     *  cells on this bucket index (instead of the thumb's selection) and
     *  positions itself above the track at that ratio. Set on track mousemove,
     *  cleared on track mouseleave / pointerdown / hideMagnifier. */
    private _trackHoverBucket: number | null = null;
    /** Out-of-scope state for the active preset OR the bound default
     *  selection — whichever produced a range that doesn't fully fit in
     *  the data window.
     *
     *   • `kind: "outside"` — range is fully outside the data. No selection
     *     is applied; readout shows the "outside the scope" message; thumbs
     *     and fill are hidden; bars all dim.
     *   • `kind: "partial"` — range partially overlaps; the slicer selects
     *     the in-range portion and the readout shows a red note "N days
     *     are outside the date field's range".
     *
     *  Cleared by any user-driven selection change (drag, click, reset,
     *  switching presets) and by deactivation. */
    private _outOfScope: { kind: "outside" | "partial"; daysOut: number } | null = null;

    /** The exact [start, end] dates of the last filter committed to PBI.
     *  Kept in sync by commitCurrentSelection / commitFilterForRange /
     *  clearAppliedFilter. Used by applyGranularity so switching granularity
     *  maps from the precise filter dates rather than (wider) bucket
     *  boundaries, preventing selection inflation on granularity round-trips. */
    private _lastCommittedRange: [Date, Date] | null = null;

    /** Timer for the auto-dismissing toast (Multi-value-mode notification).
     *  Held so successive toasts can replace, not stack. */
    private _toastTimer: number | null = null;

    /** #02 — currently visible magnifier, removed on pointerup/blur. */
    private _magEl: HTMLElement | null = null;
    /** #02 — anchor for hover-scrub on the magnifier so cells stay locked. */
    private _magScrub: { idx: number; entryBucket: number } | null = null;
    /** #02 — pending hide so cursor can transition thumb ↔ magnifier. */
    private _hideMagTimer: number | null = null;
    /** #03 — which thumb's readout date is being edited inline. */
    private _editingIdx: 0 | 1 | null = null;
    /** #C — pending long-press timer (cleared on early movement / pointerup). */
    private _lpTimer: number | null = null;
    /** #C — when zoom band is active. `entryX` anchors delta-based macro-drag.
     *  `entryMacroRatio` locks the band's cell layout at zoom-entry so cells
     *  stay stationary while the thumb visibly slides through them. */
    private _zoomActive: { idx: number; centerBucket: number; entryX: number; entryMacroRatio: number; el: HTMLElement } | null = null;

    constructor(options: VisualConstructorOptions) {
        if (!options) throw new Error("VisualConstructorOptions missing");
        this.host = options.host;
        this.settingsService = new FormattingSettingsService();

        this.root = document.createElement("div");
        this.root.className = ROOT_CLASS;
        options.element.appendChild(this.root);
    }

    public update(options: VisualUpdateOptions): void {
        // Notify PBI that rendering has begun. Without this, AppSource's
        // submission validator flags the visual as missing the rendering
        // events contract — even if the visual otherwise renders cleanly.
        this.host.eventService.renderingStarted(options);
        // High-contrast legacy fallback. Modern Windows themes drive the
        // visual via @media (forced-colors: active) in the LESS, but older
        // themes flip `host.colorPalette.isHighContrast` and rely on a
        // class on the root. Toggle both — the LESS handles each case.
        try {
            const hc = (this.host.colorPalette as { isHighContrast?: boolean }).isHighContrast === true;
            this.root.classList.toggle("ds-high-contrast", hc);
        } catch { /* not all hosts expose the flag */ }
        let failed = false;
        try {
            const dv = options.dataViews?.[0];
            // Capture viewport for the scaling pipeline. PBI's viewport API is
            // reliable before DOM mounts; container.clientWidth often reads 0
            // on the first update.
            const vp = (options as any)?.viewport;
            if (vp && typeof vp.width === "number" && typeof vp.height === "number") {
                this._viewport = { width: Math.max(50, vp.width), height: Math.max(50, vp.height) };
            }

            try {
                this.settings = sanitizeSettings(this.settingsService.populateFormattingSettingsModel(VisualSettingsModel, dv));
            } catch {
                if (!this.settings) this.settings = new VisualSettingsModel();
            }

            const parse = parseDataView(dv);
            this.state.parse = parse;

            if (!parse.ok) {
                this.renderLanding(parse.error || "Bind a Date column.");
                return;
            }

            // Author-reset: if a format-pane default changed mid-session,
            // drop the matching session override so the new default applies.
            const fpGran = (dd(this.settings.behavior.granularity, "day") as Granularity);
            const fpMode = (dd(this.settings.behavior.selectionMode, "range") as SelectionMode);
            const lastFp = this._sessionState._lastFp ?? {};
            if (lastFp.granularity   !== undefined && lastFp.granularity   !== fpGran) delete this._sessionState.granularity;
            if (lastFp.selectionMode !== undefined && lastFp.selectionMode !== fpMode) delete this._sessionState.selectionMode;
            this._sessionState._lastFp = { granularity: fpGran, selectionMode: fpMode };

            // Theme is resolved at render time via this.color() — no persistProperties
            // round-trip needed. User's customised colours are preserved across theme
            // switches; uncustomised pickers auto-substitute to the active theme palette.

            // Self-filter guard: the slicer's own committed filter narrows
            // its bound DataView on the next update. Cache the widest range
            // ever observed for this column so the track bounds stay stable
            // across selection changes. Resets when the bound column changes
            // or when behavior toggles flip.
            const colKey = parse.column?.queryName ?? "";
            if (this._sessionState.widestCol !== colKey) {
                this._sessionState.widestCol = colKey;
                this._sessionState.widestMin = undefined;
                this._sessionState.widestMax = undefined;
            }
            const dataMinMs = parse.minDate.getTime();
            const dataMaxMs = parse.maxDate.getTime();
            this._sessionState.widestMin = this._sessionState.widestMin == null
                ? dataMinMs : Math.min(this._sessionState.widestMin, dataMinMs);
            this._sessionState.widestMax = this._sessionState.widestMax == null
                ? dataMaxMs : Math.max(this._sessionState.widestMax, dataMaxMs);

            // Bounds of the slider — widest-seen data range or fallback.
            const useDataMin = this.settings.behavior.useDataMin.value === true;
            const useDataMax = this.settings.behavior.useDataMax.value === true;
            const today = toNoon(new Date());
            const widestMin = new Date(this._sessionState.widestMin);
            const widestMax = new Date(this._sessionState.widestMax);
            const minDate = useDataMin ? widestMin : localNoon(today.getFullYear() - 1, today.getMonth(), today.getDate());
            const maxDate = useDataMax ? widestMax : today;
            parse.minDate = minDate;
            parse.maxDate = maxDate;

            // Build buckets at the chosen granularity. If a drill range is
            // active (user picked a coarser period and went finer), clamp the
            // bucket bounds to that range so the slicer only shows buckets
            // within the previously-selected period.
            const gran = this.granularity();
            const ws = this.weekStartSetting();
            const [bMin, bMax] = this.effectiveBucketBounds(minDate, maxDate);
            const buckets = buildBuckets(bMin, bMax, gran, ws);
            this.state.buckets = buckets.length > 0 ? buckets : [{
                start: bMin, end: bMax, shortLabel: "—", longLabel: "—"
            }];

            // Resolve current selection: existing filter > default selection > full range.
            const existing = readExistingFilter(dv?.metadata?.objects?.["general"]?.["filter"])
                          ?? readExistingFilter((options as unknown as { jsonFilters?: unknown }).jsonFilters);

            // Capture the very first persisted filter we see in this
            // session — the "published" state. Used as a Reset fallback so
            // the user can always get back to the state the author shipped.
            if (existing && this._sessionState.publishedFilter == null) {
                this._sessionState.publishedFilter = [existing[0].getTime(), existing[1].getTime()];
            }

            // Detect a newly-bound default-selection field (transition from
            // not-bound to bound this session). When this fires, the new
            // default takes priority over any stale persisted filter — the
            // user just told us what they want, apply it live.
            const wasBound = this._sessionState.lastSeenDefaultBinding === true;
            const nowBound = parse.defaultBindingActive === true;
            const justBound = !wasBound && nowBound;
            this._sessionState.lastSeenDefaultBinding = nowBound;

            // Resolve the date range to display + any out-of-scope state to
            // attach. Precedence:
            //   1. Newly-bound default → applies live (overrides stale `existing`)
            //   2. `existing` persisted filter
            //   3. Default Selection (already-bound case)
            //   4. Bound default with no usable range → outside (deselected)
            //   5. Full data range
            let dateRange: [Date, Date];
            let scope: { kind: "outside" | "partial"; daysOut: number } | null = null;
            let preempt = false;

            if (justBound && parse.defaultRange) {
                // The user JUST bound the Default Selection field — apply
                // it live, overriding any stale `existing` filter from a
                // prior session.
                preempt = true;
                const cls = this.classifyRange(parse.defaultRange);
                if (cls.kind === "outside") {
                    scope = { kind: "outside", daysOut: cls.daysOut };
                    dateRange = [minDate, maxDate];
                    this.commitFilterForRange(parse.defaultRange[0], parse.defaultRange[1]);
                } else if (cls.kind === "partial") {
                    scope = { kind: "partial", daysOut: cls.daysOut };
                    dateRange = cls.range;
                } else {
                    dateRange = cls.range;
                }
            } else if (justBound && parse.defaultBindingActive) {
                // Newly bound but produced no dates (e.g. flag-style measure
                // with no rows matching). Outside mode + clear stale filter.
                preempt = true;
                scope = { kind: "outside", daysOut: 0 };
                dateRange = [minDate, maxDate];
                this.clearAppliedFilter();
            } else if (existing) {
                // Classify the persisted filter the same way we classify
                // preset / default ranges. This preserves out-of-scope
                // state across the applyJsonFilter round-trip: clicking an
                // outside preset commits its natural range as the filter,
                // then PBI replays it back to us via `existing` — which we
                // re-classify so the message and chip stay put.
                //
                // IMPORTANT: only show "outside scope" when the filter was
                // committed in THIS session (lastAppliedKey is non-empty).
                // On a fresh instance (page load or field addition), PBI
                // re-instantiates the visual, resetting lastAppliedKey to "".
                // Showing "outside scope" for a stale persisted filter when
                // the user just added an auxiliary field (weekStart, etc.)
                // is confusing — fall through to full range silently instead.
                const cls = this.classifyRange(existing);
                const filterActiveThisSession =
                    !!(this.lastAppliedKey && this.lastAppliedKey !== "cleared");
                if (cls.kind === "outside") {
                    if (filterActiveThisSession) {
                        scope = { kind: "outside", daysOut: cls.daysOut };
                    }
                    dateRange = [minDate, maxDate];
                } else if (cls.kind === "partial") {
                    scope = { kind: "partial", daysOut: cls.daysOut };
                    dateRange = cls.range;
                } else {
                    dateRange = cls.range;
                }
            } else if (parse.defaultRange) {
                // Default is bound and resolved, but it's not "newly bound"
                // and there's no `existing` filter winning. Mark as preempt
                // so the filter is committed (sibling visuals get filtered
                // even when the slicer wasn't freshly wired this update).
                preempt = true;
                const cls = this.classifyRange(parse.defaultRange);
                if (cls.kind === "outside") {
                    scope = { kind: "outside", daysOut: cls.daysOut };
                    dateRange = [minDate, maxDate]; // placeholder; thumbs hidden
                } else if (cls.kind === "partial") {
                    scope = { kind: "partial", daysOut: cls.daysOut };
                    dateRange = cls.range;
                } else {
                    dateRange = cls.range;
                }
            } else if (parse.defaultBindingActive) {
                // Bound but produced no valid dates → outside.
                preempt = true;
                scope = { kind: "outside", daysOut: 0 };
                dateRange = [minDate, maxDate];
            } else {
                dateRange = [minDate, maxDate];
            }

            this._outOfScope = scope;

            const newSelection = this.datesToSelection(dateRange);

            // Don't clobber an in-flight drag with an external update.
            if (this.state.draggingIdx == null) {
                this.state.selection = newSelection;
            } else {
                this.state.selection = this.clampSelection(this.state.selection);
            }
            this.syncActivePreset();

            // In out-of-scope mode the placeholder selection won't match any
            // preset (that's how syncActivePreset detects "active"), so
            // detect by NATURAL range against the existing filter instead.
            // Compare by calendar day (year/month/date) — natural ranges are
            // noon-anchored while the persisted filter widens to midnight ↔
            // 23:59:59.999, so getTime() won't match. Prefer the previously
            // set activePreset if it still matches, so MTD/QTD/etc. don't
            // get overwritten by the "This X" preset that comes earlier in
            // the array but happens to share the same range at edges.
            if (scope?.kind === "outside" && existing) {
                const today = this.referenceToday();
                const ws = this.weekStartSetting();
                const sameDay = (a: Date, b: Date) =>
                    a.getFullYear() === b.getFullYear()
                    && a.getMonth() === b.getMonth()
                    && a.getDate() === b.getDate();
                const matchesExisting = (id: string): boolean => {
                    const p = this.activePresets().find(x => x.id === id);
                    if (!p) return false;
                    const n = p.range(today, ws);
                    return sameDay(n[0], existing[0]) && sameDay(n[1], existing[1]);
                };
                if (this.state.activePreset && matchesExisting(this.state.activePreset)) {
                    // Keep current.
                } else {
                    for (const p of this.activePresets()) {
                        if (matchesExisting(p.id)) {
                            this.state.activePreset = p.id;
                            break;
                        }
                    }
                }
            }

            // Filter commit policy when `preempt` is true — i.e., the
            // selection was driven by the Default Selection field (either
            // newly bound this update, or already bound with no existing
            // filter to fall back to). The default's intent must always
            // reach sibling visuals, regardless of whether the slicer
            // happened to find a persisted filter.
            //
            //   • outside, with a resolvable range  → commit NATURAL range
            //   • outside, no usable range          → clearAppliedFilter
            //   • partial                           → commit NATURAL range
            //   • inside                            → bucket-aligned commit
            //
            // When `preempt` is false, either `existing` is the active
            // filter (and we keep it) or there's no default and no filter
            // (neutral state). Either way: no commit here.
            if (preempt) {
                if (scope?.kind === "outside") {
                    if (parse.defaultRange) {
                        this.commitFilterForRange(parse.defaultRange[0], parse.defaultRange[1]);
                    } else {
                        // Logically unsatisfiable filter — built from the
                        // slicer's own data bounds:
                        //   date >= (dataMax + 1 day) AND date <= (dataMin - 1 day)
                        // No date can satisfy both simultaneously (since
                        // dataMin ≤ dataMax always), so the filter matches
                        // zero rows. Robust against any date in the data:
                        // if the data grows, dataMax grows with it and the
                        // construction stays unsatisfiable.
                        const beyondMax = new Date(maxDate.getTime() + 86400000);
                        const beforeMin = new Date(minDate.getTime() - 86400000);
                        this.commitFilterForRange(beyondMax, beforeMin);
                    }
                } else if (scope?.kind === "partial" && parse.defaultRange) {
                    this.commitFilterForRange(parse.defaultRange[0], parse.defaultRange[1]);
                } else {
                    this.commitCurrentSelection(/*final*/ true);
                }
            }

            this.render();
        } catch (err) {
            failed = true;
            this.renderLanding(`Something went wrong rendering the slicer: ${String(err)}`);
            try {
                this.host.eventService.renderingFailed(options, String(err));
            } catch { /* eventService unavailable on very old hosts */ }
        }
        if (!failed) {
            try {
                this.host.eventService.renderingFinished(options);
            } catch { /* eventService unavailable on very old hosts */ }
        }
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        const hasData = this.state.parse.ok;
        for (const card of this.settings.cards) {
            (card as unknown as { visible?: boolean }).visible = hasData;
        }
        // Scaling: show only the slices that apply to the active mode.
        const sc = this.settings.scaling;
        if (sc) {
            const mode = (sc.scaleMode?.value?.value as string) ?? "auto";
            const isAuto  = mode === "auto";
            const isFixed = mode === "fixed";
            (sc.referenceSize as unknown as { visible?: boolean }).visible = isAuto;
            (sc.minScale      as unknown as { visible?: boolean }).visible = isAuto;
            (sc.maxScale      as unknown as { visible?: boolean }).visible = isAuto;
            (sc.fixedScale    as unknown as { visible?: boolean }).visible = isFixed;
        }
        return this.settingsService.buildFormattingModel(this.settings);
    }

    public enumerateObjectInstances(_options: EnumerateVisualObjectInstancesOptions): VisualObjectInstanceEnumeration {
        return [];
    }

    // ─── Rendering ──────────────────────────────────────────────────────────

    private renderLanding(msg: string): void {
        this.root.replaceChildren();
        const wrap = document.createElement("div");
        wrap.className = "ds-landing";
        const title = document.createElement("div");
        title.className = "ds-landing-title";
        title.textContent = "Date Range Slicer";
        const body = document.createElement("div");
        body.className = "ds-landing-body";
        body.textContent = msg;
        wrap.appendChild(title);
        wrap.appendChild(body);
        this.root.appendChild(wrap);
    }

    /**
     * THREE-TIER RENDER PIPELINE.
     *  • Tier 1 (full rebuild) on structural change (settings, data, granularity)
     *  • Tier 3 (in-place patch) when only the selection changed (drag, cross-filter)
     */
    private render(): void {
        const s = this.settings;
        const structuralKey = this.structuralHash();
        const shellPresent = !!this.root.querySelector(".ds-shell");
        const canPatch = shellPresent
            && structuralKey === this._lastStructuralKey
            && this.state.draggingIdx == null;


        this.applyCssVars();

        if (canPatch) {
            const wrap = this.root.querySelector(".ds-track-wrap") as HTMLElement | null;
            if (wrap) { this.refreshDynamic(wrap); return; }
        }

        this._lastStructuralKey = structuralKey;
        this.root.replaceChildren();
        // Magnifier is destroyed by the children-clear — clear our refs too.
        this._magEl = null;
        this._magScrub = null;
        if (this._hideMagTimer != null) { clearTimeout(this._hideMagTimer); this._hideMagTimer = null; }

        const shell = document.createElement("div");
        shell.className = "ds-shell";
        this.root.appendChild(shell);

        if (s.header.show.value) shell.appendChild(this.buildHeader());
        if (s.presets.showPresets.value && this.activePresets().length > 0) {
            shell.appendChild(this.buildPresetsRow());
        }
        // Custom Label caption row — sits between the presets and the track,
        // centered. Hidden when the role isn't bound or resolves to blank.
        const cap = document.createElement("div");
        cap.className = "ds-custom-label";
        const capText = this.computeCustomLabelText();
        cap.textContent = capText;
        if (!capText) cap.style.display = "none";
        shell.appendChild(cap);
        shell.appendChild(this.buildTrackScroll());
        if (s.axisLabels.show.value) shell.appendChild(this.buildAxisLabels());

        // Auto-scroll the track so the active thumb is centered (or visible)
        // after a fresh render. Only meaningful when zoom > 1.
        if (this.trackZoom() > 1) {
            requestAnimationFrame(() => this.scrollActiveThumbIntoView());
        }
    }

    private structuralHash(): string {
        const s = this.settings;
        const parse = this.state.parse;
        // Default-range fingerprint: changes when user binds/unbinds the
        // Default Selection field or when its resolved range changes.
        const dr = parse.defaultRange
            ? `${parse.defaultRange[0].getTime()}-${parse.defaultRange[1].getTime()}`
            : "";
        const parts: (string | number | boolean)[] = [
            parse.ok ? 1 : 0,
            parse.dates.length,
            parse.minDate.getTime(), parse.maxDate.getTime(),
            parse.column?.queryName ?? "",
            // Format-string of the bound date column. PBI's "Data format"
            // edits update this without changing other parse outputs, so
            // it must be in the hash for the readout/axis labels to
            // reflect the new format LIVE (not stay stale until page nav).
            parse.dateFormat ?? "",
            parse.weekStartOverride ?? "",
            parse.customLabel ?? "",
            // Custom-label per-day map fingerprint (size + sample sum) so
            // changes to the bound measure values trigger a rebuild even
            // when the FIRST non-blank value happens to stay the same.
            parse.customLabelByDay ? parse.customLabelByDay.size : 0,
            dr,
            // Default binding active flag — distinguishes "no default ever
            // bound" from "default bound but produced nothing valid". Both
            // result in `defaultRange === undefined`, but we treat them
            // differently (deselect vs. fall back to full range).
            parse.defaultBindingActive ? 1 : 0,
            // Bar histogram fingerprint — size + sampled sum so that live
            // measure-value changes trigger Tier-1 rebuild of the bars.
            parse.barValueByDay ? parse.barValueByDay.size : 0,
            parse.barValueByDay ? Array.from(parse.barValueByDay.values()).reduce((a, b) => a + b, 0) : 0,
            this.state.buckets.length,

            dd(s.container.theme, ""),
            clr(s.container.background, ""), clr(s.container.borderColor, ""),
            num(s.container.borderRadius, 0), num(s.container.padding, 0),

            !!s.header.show.value,
            String(s.header.labelText.value || ""),
            clr(s.header.labelColor, ""), num(s.header.labelFontSize, 0),
            String(s.header.scopeLabel.value || ""),
            clr(s.header.scopeColor, ""), num(s.header.scopeFontSize, 0),

            !!s.readout.show.value,
            dd(s.readout.dateFormat, ""),
            clr(s.readout.valueColor, ""),     num(s.readout.valueFontSize, 0),
            clr(s.readout.separatorColor, ""), num(s.readout.separatorFontSize, 0),
            clr(s.readout.spanColor, ""),      num(s.readout.spanFontSize, 0),

            clr(s.track.trackColor, ""), clr(s.track.fillColor, ""),
            clr(s.track.fillGlowColor, ""), num(s.track.fillGlowSize, 0),
            clr(s.track.animationColor, ""),
            num(s.track.animationDuration, 0),
            num(s.track.animationOpacity, 0),
            num(s.track.trackHeight, 0),
            clr(s.thumbs.fillColor, ""), clr(s.thumbs.borderColor, ""),
            clr(s.thumbs.glowColor, ""), num(s.thumbs.glowSize, 0),
            num(s.thumbs.size, 0), num(s.thumbs.borderWidth, 0), num(s.thumbs.thumbStick, 0),
            !!s.ticks.show.value, clr(s.ticks.minorColor, ""), clr(s.ticks.majorColor, ""),
            num(s.ticks.majorEvery, 0),

            !!s.axisLabels.show.value, clr(s.axisLabels.color, ""), num(s.axisLabels.fontSize, 0),

            !!s.tooltip.show.value, clr(s.tooltip.background, ""), clr(s.tooltip.borderColor, ""),
            clr(s.tooltip.textColor, ""), num(s.tooltip.fontSize, 0), num(s.tooltip.cellCount, 0),

            !!s.presets.showPresets.value,
            !!s.presets.today.value, !!s.presets.yesterday.value,
            !!s.presets.thisWeek.value, !!s.presets.thisMonth.value, !!s.presets.thisQuarter.value, !!s.presets.thisYear.value,
            !!s.presets.lastWeek.value, !!s.presets.lastMonth.value, !!s.presets.lastQuarter.value, !!s.presets.lastYear.value,
            !!s.presets.mtd.value, !!s.presets.qtd.value, !!s.presets.ytd.value,
            !!s.presets.last7.value, !!s.presets.last14.value, !!s.presets.last30.value, !!s.presets.last60.value, !!s.presets.last90.value,
            !!s.presets.last3Months.value, !!s.presets.last6Months.value, !!s.presets.last12Months.value,
            dd(s.presets.weekStart, ""), dd(s.presets.anchorMode, ""),
            clr(s.presets.bgColor, ""), clr(s.presets.bgActiveColor, ""),
            clr(s.presets.borderColor, ""), clr(s.presets.textColor, ""),
            clr(s.presets.textActiveColor, ""), num(s.presets.fontSize, 0),

            !!s.behavior.applyOnRelease.value,
            !!s.behavior.useDataMin.value, !!s.behavior.useDataMax.value,
            dd(s.behavior.granularity, ""),
            dd(s.behavior.trackZoom, ""),
            this.selectionMode(),  // effective mode (override or default)

            // Granularity control (in-visual segmented toggle)
            !!s.granularityControl.show.value,
            dd(s.granularityControl.position, ""),
            clr(s.granularityControl.bgColor, ""), clr(s.granularityControl.bgActiveColor, ""),
            clr(s.granularityControl.borderColor, ""),
            clr(s.granularityControl.textColor, ""), clr(s.granularityControl.textActiveColor, ""),
            clr(s.granularityControl.glowColor, ""), num(s.granularityControl.glowSize, 0),
            num(s.granularityControl.fontSize, 0), num(s.granularityControl.segmentWidth, 0),

            // Effective granularity (session override) — must trigger Tier 1 rebuild on change
            this.granularity(),

            // Scaling — viewport size + format-pane scaling settings.
            // Container resize changes viewport → hash differs → re-render.
            this._viewport.width, this._viewport.height,
            dd(s.scaling.scaleMode, ""), num(s.scaling.referenceSize, 0),
            num(s.scaling.fixedScale, 0), num(s.scaling.minScale, 0), num(s.scaling.maxScale, 0)
        ];
        return parts.join("|");
    }

    private applyCssVars(): void {
        const s = this.settings;
        const r = this.root.style;
        const set = (k: string, v: string | number) => r.setProperty(k, String(v));

        // Theme class — drives depth/shadow/gradient overrides in LESS that
        // can't be expressed as plain colour tokens (the dark thumb mix-down,
        // the heavy drop shadows, the .55→.35 glow opacity etc.).
        const theme = dd(s.container.theme, "dark");
        this.root.classList.toggle("theme-light", theme === "light");
        this.root.classList.toggle("theme-transparent", theme === "transparent");

        // ── Scaling pipeline ──
        // Compute once per render. Used both as `--s` (for hardcoded LESS
        // px values via calc()) AND as a multiplier on every format-pane
        // pixel input below so the user's font/size choices remain the
        // authoritative base, with scale applied on top.
        const scale = this.computeScale();
        set("--s", String(scale));
        const px = (n: number) => `${n * scale}px`;

        set("--ds-bg",            this.color("container", "background",  "#0e1219"));
        set("--ds-border",        this.color("container", "borderColor", "#1a1f29"));
        set("--ds-radius",        px(num(s.container.borderRadius, 18)));
        set("--ds-padding",       px(num(s.container.padding, 22)));

        set("--ds-h-label",       this.color("header", "labelColor", "#8b96ad"));
        set("--ds-h-label-fs",    px(num(s.header.labelFontSize, 11)));
        set("--ds-h-scope",       this.color("header", "scopeColor", "#6e798f"));
        set("--ds-h-scope-fs",    px(num(s.header.scopeFontSize, 11)));

        set("--ds-r-value",       this.color("readout", "valueColor",     "#ffffff"));
        set("--ds-r-value-fs",    px(num(s.readout.valueFontSize, 13)));
        set("--ds-r-sep",         this.color("readout", "separatorColor", "#6e798f"));
        set("--ds-r-sep-fs",      px(num(s.readout.separatorFontSize, 13)));
        set("--ds-r-span",        this.color("readout", "spanColor",      "#8b96ad"));
        set("--ds-r-span-fs",     px(num(s.readout.spanFontSize, 12)));

        set("--ds-track",         this.color("track", "trackColor",    "#05070b"));
        set("--ds-fill",          this.color("track", "fillColor",     "#5a7dff"));
        set("--ds-fill-glow",     this.color("track", "fillGlowColor", "#508cff"));
        set("--ds-fill-glow-px",  px(num(s.track.fillGlowSize, 14)));
        set("--ds-track-h",       px(num(s.track.trackHeight, 50)));
        set("--ds-shimmer",       this.color("track", "animationColor", "#ffffff"));
        // Animation duration — clamp to a safe range so users can't set 0
        // (broken animation) or absurdly large numbers.
        const animSec = Math.max(0.4, Math.min(20, num(s.track.animationDuration, 2.6)));
        set("--ds-anim-duration", `${animSec}s`);
        // Animation opacity — clamp [0, 1].
        const animOpacity = Math.max(0, Math.min(1, num(s.track.animationOpacity, 0.7)));
        set("--ds-anim-opacity", String(animOpacity));

        set("--ds-thumb-bg",       this.color("thumbs", "fillColor",   "#1a2540"));
        set("--ds-thumb-border",   this.color("thumbs", "borderColor", "#78aaff"));
        set("--ds-thumb-glow",     this.color("thumbs", "glowColor",   "#508cff"));
        set("--ds-thumb-glow-px",  px(num(s.thumbs.glowSize, 18)));
        set("--ds-thumb-size",     px(num(s.thumbs.size, 6)));
        // Border width stays at 1px — hairlines should not scale.
        set("--ds-thumb-bw",       `${num(s.thumbs.borderWidth, 1)}px`);
        // Stem height — independent of Track Height. The stem can extend
        // above/below the bars area; knobs sit at its top and bottom.
        set("--ds-thumb-stick-h",  px(num(s.thumbs.thumbStick, 70)));

        // Track padding = half the SCALED thumb diameter + 1px for border.
        // Track-wrap padding, fill/track left-right offsets, axis label
        // positioning, and clientX→ratio math all read this value so the
        // thumb is fully visible at any scale. Recomputed every render.
        const scaledThumb = num(s.thumbs.size, 6) * scale;
        const trackPad = Math.max(8, scaledThumb / 2 + 1);
        this._trackPad = trackPad;
        set("--ds-track-pad", `${trackPad}px`);

        set("--ds-tick-minor",    this.color("ticks", "minorColor", "rgba(160,180,220,.16)"));
        set("--ds-tick-major",    this.color("ticks", "majorColor", "rgba(190,210,255,.42)"));

        // Track zoom — multiplies the inner track width so each bucket gets
        // more pixels (easier to drag precisely). Scroll container hides the
        // bar; wheel scrolls horizontally; auto-scrolls to active thumb.
        set("--ds-track-zoom", String(this.trackZoom()));

        set("--ds-axis",          this.color("axisLabels", "color", "#6e798f"));
        set("--ds-axis-fs",       px(num(s.axisLabels.fontSize, 10)));

        set("--ds-tip-bg",        this.color("tooltip", "background",  "#0c1220"));
        set("--ds-tip-border",    this.color("tooltip", "borderColor", "#78aaff"));
        set("--ds-tip-text",      this.color("tooltip", "textColor",   "#eaf1ff"));
        set("--ds-tip-fs",        px(num(s.tooltip.fontSize, 11)));

        set("--ds-p-bg",          this.color("presets", "bgColor",         "#0c1220"));
        set("--ds-p-bg-active",   this.color("presets", "bgActiveColor",   "#1a2540"));
        set("--ds-p-border",      this.color("presets", "borderColor",     "#1a1f29"));
        set("--ds-p-text",        this.color("presets", "textColor",       "#8b96ad"));
        set("--ds-p-text-active", this.color("presets", "textActiveColor", "#eaf1ff"));
        set("--ds-p-fs",          px(num(s.presets.fontSize, 10)));

        // Granularity Control
        set("--ds-gc-bg",          this.color("granularityControl", "bgColor",         "#0c1220"));
        set("--ds-gc-bg-active",   this.color("granularityControl", "bgActiveColor",   "#1a2540"));
        set("--ds-gc-border",      this.color("granularityControl", "borderColor",     "#1a1f29"));
        set("--ds-gc-text",        this.color("granularityControl", "textColor",       "#8b96ad"));
        set("--ds-gc-text-active", this.color("granularityControl", "textActiveColor", "#eaf1ff"));
        set("--ds-gc-glow",        this.color("granularityControl", "glowColor",       "#508cff"));
        set("--ds-gc-glow-size",   px(num(s.granularityControl.glowSize, 10)));
        set("--ds-gc-fs",          px(num(s.granularityControl.fontSize, 11)));
        set("--ds-gc-w",           px(num(s.granularityControl.segmentWidth, 24)));
    }

    /**
     * Container-aware scale factor.
     * Auto: max(viewport.w, viewport.h) / referenceSize, clamped [min, max].
     * Fixed: explicit user multiplier, clamped 0.5–4.0.
     */
    private computeScale(): number {
        const sc = this.settings.scaling;
        const mode = (sc?.scaleMode?.value?.value as string) ?? "auto";
        if (mode === "fixed") {
            const fs = Number(sc.fixedScale?.value) || 1;
            return Math.max(0.5, Math.min(4.0, fs));
        }
        const w = this._viewport.width;
        const h = this._viewport.height;
        const ref  = Math.max(100, Number(sc.referenceSize?.value) || 1200);
        const minS = Math.max(0.1, Number(sc.minScale?.value) || 0.3);
        const maxS = Math.max(minS, Number(sc.maxScale?.value) || 5.0);
        return Math.max(minS, Math.min(maxS, Math.max(w, h) / ref));
    }

    private buildHeader(): HTMLElement {
        const s = this.settings;
        const head = document.createElement("div");
        head.className = "ds-header";

        const left = document.createElement("div");
        left.className = "ds-header-left";

        const showGran = s.granularityControl.show.value === true;
        const granPos  = dd(s.granularityControl.position, "left");

        // Position = "left" — granularity control sits at the very start of the row.
        if (showGran && granPos === "left") left.appendChild(this.buildGranularityControl());

        // Reset + Expand tool buttons live next to the granularity control on
        // the left. They give the user a way to undo a drill without having
        // to walk the granularity ladder back up.
        left.appendChild(this.buildToolButtons());

        const lbl = document.createElement("span");
        lbl.className = "ds-header-label";
        lbl.textContent = (s.header.labelText.value || "RANGE").toUpperCase();
        left.appendChild(lbl);

        const scope = document.createElement("span");
        scope.className = "ds-header-scope";
        // Scope text precedence: format-pane TextInput > auto-computed period.
        // The Custom Label data role used to live here; it now has its own
        // dedicated slot under the readout (see right-side stack below).
        const fpLabel = s.header.scopeLabel.value && s.header.scopeLabel.value.trim().length > 0
            ? s.header.scopeLabel.value.trim() : "";
        const scopeText = fpLabel || this.computeScopeLabel();
        scope.textContent = "· " + scopeText;
        left.appendChild(scope);

        head.appendChild(left);

        // Right side: readout (optional) + granularity control (optional,
        // when position=right). Custom Label is rendered separately as its
        // own row beneath the presets — see render().
        const right = document.createElement("div");
        right.className = "ds-header-right";
        if (s.readout.show.value) right.appendChild(this.buildReadout());
        if (showGran && granPos === "right") right.appendChild(this.buildGranularityControl());
        if (right.childNodes.length > 0) head.appendChild(right);

        return head;
    }

    private buildGranularityControl(): HTMLElement {
        const wrap = document.createElement("div");
        wrap.className = "ds-gran";
        wrap.setAttribute("role", "tablist");
        wrap.setAttribute("aria-label", "Granularity");

        const segments: { code: string; gran: Granularity; full: string }[] = [
            { code: "Y", gran: "year",    full: "Year"    },
            { code: "Q", gran: "quarter", full: "Quarter" },
            { code: "M", gran: "month",   full: "Month"   },
            { code: "W", gran: "week",    full: "Week"    },
            { code: "D", gran: "day",     full: "Day"     }
        ];

        const active = this.granularity();
        for (const seg of segments) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "ds-gran-btn" + (seg.gran === active ? " active" : "");
            btn.textContent = seg.code;
            btn.title = seg.full;
            btn.setAttribute("role", "tab");
            btn.setAttribute("aria-selected", seg.gran === active ? "true" : "false");
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                if (seg.gran === this.granularity()) return;
                this.applyGranularity(seg.gran);
            });
            wrap.appendChild(btn);
        }
        return wrap;
    }

    /**
     * Two-button toolbar group: Reset (clear drill + selection) and Expand
     * (clear drill, keep selection). Expand has a `.disabled` look when no
     * drill is active. Both are pure-SVG buttons (no innerHTML).
     */
    private buildToolButtons(): HTMLElement {
        const wrap = document.createElement("div");
        wrap.className = "ds-tools";

        const ns = "http://www.w3.org/2000/svg";
        const makeSvg = (paths: string[]): SVGElement => {
            const svg = document.createElementNS(ns, "svg");
            svg.setAttribute("viewBox", "0 0 24 24");
            svg.setAttribute("width", "13");
            svg.setAttribute("height", "13");
            svg.setAttribute("fill", "none");
            svg.setAttribute("stroke", "currentColor");
            svg.setAttribute("stroke-width", "2");
            svg.setAttribute("stroke-linecap", "round");
            svg.setAttribute("stroke-linejoin", "round");
            for (const d of paths) {
                const p = document.createElementNS(ns, "path");
                p.setAttribute("d", d);
                svg.appendChild(p);
            }
            return svg;
        };

        const drilled = this.isDrilled();

        const reset = document.createElement("button");
        reset.type = "button";
        reset.className = "ds-tool-btn";
        reset.title = "Reset slicer  ·  right-click for more options";
        reset.setAttribute("aria-label", "Reset slicer");
        // Refresh / circular-arrow icon (Lucide-like).
        reset.appendChild(makeSvg(["M3 12a9 9 0 1 0 3-6.7", "M3 4v5h5"]));
        reset.addEventListener("click", (e) => {
            e.stopPropagation();
            this.resetSlicer();
        });
        reset.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.showResetMenu(reset);
        });
        wrap.appendChild(reset);

        const expand = document.createElement("button");
        expand.type = "button";
        expand.className = "ds-tool-btn" + (drilled ? "" : " disabled");
        expand.title = drilled ? "Expand to full range (keep selection)" : "Expand (no drill active)";
        expand.setAttribute("aria-label", "Expand slicer to full range");
        // Four-corners-out (maximize) icon.
        expand.appendChild(makeSvg([
            "M15 3h6v6",
            "M9 21H3v-6",
            "M21 3l-7 7",
            "M3 21l7-7"
        ]));
        expand.addEventListener("click", (e) => {
            e.stopPropagation();
            if (this.isDrilled()) this.expandSlicer();
        });
        wrap.appendChild(expand);

        // ── Selection-mode toggle. Active when single mode is on. ──
        const isSingle = this.selectionMode() === "single";
        const modeBtn = document.createElement("button");
        modeBtn.type = "button";
        modeBtn.className = "ds-tool-btn" + (isSingle ? " active" : "");
        modeBtn.title = isSingle ? "Switch to range selection" : "Switch to single value selection";
        modeBtn.setAttribute("aria-label", "Toggle selection mode");
        modeBtn.setAttribute("aria-pressed", isSingle ? "true" : "false");

        // Build icon programmatically (DOM only, no innerHTML). Single mode:
        // one circle. Range mode: two circles connected by a line.
        const modeSvg = document.createElementNS(ns, "svg");
        modeSvg.setAttribute("viewBox", "0 0 24 24");
        modeSvg.setAttribute("width", "13");
        modeSvg.setAttribute("height", "13");
        modeSvg.setAttribute("fill", "none");
        modeSvg.setAttribute("stroke", "currentColor");
        modeSvg.setAttribute("stroke-width", "2");
        modeSvg.setAttribute("stroke-linecap", "round");

        if (isSingle) {
            const c = document.createElementNS(ns, "circle");
            c.setAttribute("cx", "12"); c.setAttribute("cy", "12"); c.setAttribute("r", "4");
            c.setAttribute("fill", "currentColor");
            modeSvg.appendChild(c);
        } else {
            const c1 = document.createElementNS(ns, "circle");
            c1.setAttribute("cx", "6"); c1.setAttribute("cy", "12"); c1.setAttribute("r", "2.5");
            modeSvg.appendChild(c1);
            const line = document.createElementNS(ns, "line");
            line.setAttribute("x1", "8.5"); line.setAttribute("y1", "12");
            line.setAttribute("x2", "15.5"); line.setAttribute("y2", "12");
            modeSvg.appendChild(line);
            const c2 = document.createElementNS(ns, "circle");
            c2.setAttribute("cx", "18"); c2.setAttribute("cy", "12"); c2.setAttribute("r", "2.5");
            modeSvg.appendChild(c2);
        }
        modeBtn.appendChild(modeSvg);
        modeBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            this.applySelectionMode(isSingle ? "range" : "single");
        });
        wrap.appendChild(modeBtn);

        return wrap;
    }

    private buildReadout(): HTMLElement {
        const out = document.createElement("div");
        out.className = "ds-readout";
        this.fillReadout(out);
        return out;
    }

    private fillReadout(out: HTMLElement): void {
        out.replaceChildren();
        out.classList.remove("ds-readout-invalid", "ds-readout-warn");

        const oos = this._outOfScope;

        // FULLY OUTSIDE — replace the readout with the warning message.
        if (oos?.kind === "outside") {
            out.classList.add("ds-readout-invalid");
            const msg = document.createElement("span");
            msg.className = "ds-readout-msg";
            msg.textContent = "Your selection is outside the scope of your calendar data";
            out.appendChild(msg);
            return;
        }

        const [a, b] = this.state.selection;
        const buckets = this.state.buckets;
        const lo = buckets[a], hi = buckets[b];
        const lcr = this._lastCommittedRange;

        // Sub-bucket precision: when a committed range exists, label the chips
        // with the exact dates rather than the coarser bucket label.
        const loLabel = lcr ? this.formatDayDate(lcr[0]) : this.bucketLabel(lo, "long");
        const hiLabel = lcr ? this.formatDayDate(lcr[1]) : this.bucketLabel(hi, "long");

        // Determine whether the active selection spans multiple days.
        // This drives both single and range mode — if the committed range
        // covers more than one day, always show start → end · Nd regardless
        // of whether single or range mode is active. Only collapse to a
        // single chip when the range is truly 1 day (or at coarser
        // granularities that naturally produce a range).
        const gran = this.granularity();
        const isMultiDay = lcr
            ? dayKey(lcr[0]) !== dayKey(lcr[1])
            : (gran !== "day" || a !== b);

        if (this.selectionMode() === "single") {
            if (isMultiDay) {
                // Range display — end chip is read-only in single mode.
                const startLabel = lcr ? this.formatDayDate(lcr[0]) : this.formatDayDate(lo.start);
                const endLabel   = lcr ? this.formatDayDate(lcr[1]) : this.formatDayDate(lo.end);
                const days = lcr
                    ? Math.round(Math.abs(lcr[1].getTime() - lcr[0].getTime()) / 86400000) + 1
                    : gran === "day"
                        ? b - a + 1
                        : Math.round((lo.end.getTime() - lo.start.getTime()) / 86400000) + 1;

                out.appendChild(this.buildReadoutInput(0, startLabel));

                const sep = document.createElement("span");
                sep.className = "ds-readout-sep";
                sep.textContent = "→";
                out.appendChild(sep);

                const endWrap = document.createElement("span");
                endWrap.className = "ds-readout-value";
                const endInput = document.createElement("input");
                endInput.type = "text";
                endInput.className = "ds-readout-input";
                endInput.value = endLabel;
                endInput.size = Math.max(8, endLabel.length);
                endInput.readOnly = true;
                endInput.setAttribute("aria-label", "Range end");
                endInput.setAttribute("tabindex", "-1");
                endWrap.appendChild(endInput);
                out.appendChild(endWrap);

                const spanEl = document.createElement("span");
                spanEl.className = "ds-readout-span";
                spanEl.textContent = `· ${days}D`;
                out.appendChild(spanEl);
            } else {
                // Truly single day — one chip only.
                out.appendChild(this.buildReadoutInput(0, loLabel));
            }
        } else {
            out.appendChild(this.buildReadoutInput(0, loLabel));

            const sep = document.createElement("span");
            sep.className = "ds-readout-sep";
            sep.textContent = "→";
            out.appendChild(sep);

            out.appendChild(this.buildReadoutInput(1, hiLabel));

            const span = document.createElement("span");
            span.className = "ds-readout-span";
            span.textContent = `· ${this.spanLabel()}`;
            out.appendChild(span);
        }

        // PARTIAL OVERLAP — append a red note after the dates.
        if (oos?.kind === "partial") {
            out.classList.add("ds-readout-warn");
            const note = document.createElement("span");
            note.className = "ds-readout-note";
            const d = oos.daysOut;
            note.textContent = ` · ${d} day${d === 1 ? "" : "s"} outside data range`;
            out.appendChild(note);
        }
    }

    /** #03 — One editable readout chip per thumb. */
    private buildReadoutInput(thumbIdx: 0 | 1, initial: string): HTMLElement {
        const wrap = document.createElement("span");
        wrap.className = "ds-readout-value" + (this._editingIdx === thumbIdx ? " editing" : "");

        const input = document.createElement("input");
        input.type = "text";
        input.className = "ds-readout-input";
        input.value = initial;
        input.size = Math.max(8, initial.length);
        input.dataset.thumbIdx = String(thumbIdx);
        input.spellcheck = false;
        input.autocomplete = "off";
        input.setAttribute("aria-label", thumbIdx === 0 ? "Range start" : "Range end");

        let originalValue = initial;

        input.addEventListener("focus", () => {
            this._editingIdx = thumbIdx;
            wrap.classList.add("editing");
            originalValue = input.value;
            requestAnimationFrame(() => input.select());
        });

        input.addEventListener("blur", () => {
            const text = input.value.trim();
            if (text === originalValue) {
                this._editingIdx = null;
                wrap.classList.remove("editing");
                return;
            }
            const ok = this.commitDateInput(thumbIdx, text);
            if (!ok) {
                input.value = originalValue;
                wrap.classList.add("invalid");
                setTimeout(() => wrap.classList.remove("invalid"), 800);
            }
            this._editingIdx = null;
            wrap.classList.remove("editing");
        });

        input.addEventListener("keydown", (e) => {
            if (e.key === "Enter") { e.preventDefault(); input.blur(); return; }
            if (e.key === "Escape") {
                e.preventDefault();
                input.value = originalValue;
                this._editingIdx = null;
                wrap.classList.remove("editing");
                input.blur();
                return;
            }
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                const step = (e.shiftKey ? 7 : 1) * (e.key === "ArrowUp" ? 1 : -1);
                this.nudgeSelection(thumbIdx, step);
                input.value = this.bucketLabel(this.state.buckets[this.state.selection[thumbIdx]], "long");
                input.size = Math.max(8, input.value.length);
            }
        });

        wrap.appendChild(input);
        return wrap;
    }

    /** Step the selection at thumbIdx by N buckets, normalise + commit + render. */
    private nudgeSelection(thumbIdx: 0 | 1, step: number): void {
        const last = Math.max(0, this.state.buckets.length - 1);
        const target = Math.max(0, Math.min(last, this.state.selection[thumbIdx] + step));
        this.updateSel(target, thumbIdx);
        this.syncActivePreset();
        this.commitCurrentSelection(/*final*/ true);
        // Patch fill + thumbs + chips + active preset, leaving the focused input intact.
        const wrap = this.root.querySelector(".ds-track-wrap") as HTMLElement | null;
        if (wrap) this.refreshDynamic(wrap);
    }

    /** #03 — Commit a free-form date string to the given thumb. Returns true on success. */
    private commitDateInput(thumbIdx: 0 | 1, text: string): boolean {
        const parsed = this.parseDateInput(text, thumbIdx);
        if (parsed == null) return false;
        this.updateSel(parsed, thumbIdx);
        this.syncActivePreset();
        this.commitCurrentSelection(/*final*/ true);
        this.render();
        return true;
    }

    /**
     * Parse free-form text into a bucket index. Accepts:
     *   ISO       2026-03-15
     *   Short     Mar 15, "Mar 15, 2026", "15 Mar 2026"
     *   Day-only  15  (interpreted within the same month/year as the current value)
     *   Bucket    a Week/Month/Quarter/Year shortLabel or longLabel
     */
    private parseDateInput(text: string, thumbIdx: 0 | 1): number | null {
        const t = text.trim();
        if (!t) return null;
        const buckets = this.state.buckets;
        if (buckets.length === 0) return null;

        // 1. Direct bucket label match (case-insensitive).
        const lower = t.toLowerCase();
        for (let i = 0; i < buckets.length; i++) {
            if (buckets[i].shortLabel.toLowerCase() === lower
             || buckets[i].longLabel.toLowerCase() === lower) return i;
        }

        // 2. Native Date parse (handles ISO + many short forms).
        const tryDate = new Date(t);
        if (!isNaN(tryDate.getTime())) {
            return bucketIndexContaining(buckets, tryDate);
        }

        // 3. Day-only "15" — anchor to the month/year of the current value.
        const numOnly = /^\d{1,2}$/.test(t);
        if (numOnly) {
            const day = Number(t);
            const cur = buckets[this.state.selection[thumbIdx]].start;
            const candidate = new Date(cur.getFullYear(), cur.getMonth(), day);
            if (!isNaN(candidate.getTime())) return bucketIndexContaining(buckets, candidate);
        }

        // 4. "Mar 15" — month name + day, anchored to current year.
        const md = /^([A-Za-z]{3,9})\s+(\d{1,2})$/.exec(t);
        if (md) {
            const monthIdx = this.parseMonth(md[1]);
            if (monthIdx >= 0) {
                const day = Number(md[2]);
                const cur = buckets[this.state.selection[thumbIdx]].start;
                const candidate = new Date(cur.getFullYear(), monthIdx, day);
                if (!isNaN(candidate.getTime())) return bucketIndexContaining(buckets, candidate);
            }
        }

        return null;
    }

    private parseMonth(name: string): number {
        const months = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
        const long   = ["january","february","march","april","may","june","july","august","september","october","november","december"];
        const s = name.trim().toLowerCase();
        const a = months.indexOf(s.slice(0, 3));
        if (a >= 0 && (s.length === 3 || long[a].startsWith(s))) return a;
        return -1;
    }

    private buildPresetsRow(): HTMLElement {
        const row = document.createElement("div");
        row.className = "ds-presets";

        for (const def of this.activePresets()) {
            const chip = document.createElement("button");
            chip.type = "button";
            chip.className = "ds-chip";
            const isActive = this.state.activePreset === def.id;
            if (isActive) chip.classList.add("active");
            chip.textContent = def.label;
            chip.setAttribute("aria-pressed", isActive ? "true" : "false");
            chip.addEventListener("click", () => {
                // Toggle: clicking the active preset chip deselects it.
                if (this.state.activePreset === def.id) {
                    this.deactivatePreset();
                    return;
                }
                // Remember current selection so the next deactivation can
                // revert to it (only when current selection is itself a
                // real selection — skip when we're already in outside mode).
                if (this._outOfScope?.kind !== "outside") {
                    const cur = this.state.selection;
                    const buckets = this.state.buckets;
                    const lo = buckets[cur[0]];
                    const hi = buckets[cur[1]];
                    if (lo && hi) {
                        this._prePresetRange = [lo.start, hi.end];
                    }
                }

                const natural = def.range(this.referenceToday(), this.weekStartSetting());
                const cls = this.classifyRange(natural);

                // Explicit user action — force fresh commit.
                this.lastAppliedKey = "";

                // Auto-promote single → range when the chosen preset spans
                // multiple days (e.g. user is in single mode, clicks "This
                // Week"). Single-day presets like "Today" / "Yesterday" stay
                // in single mode. Outside-scope presets are excluded — the
                // visual collapses to a placeholder thumb in that case.
                const wasSingle = this.selectionMode() === "single";
                const dayMs = 86400000;
                const naturalIsMultiDay =
                    Math.abs(natural[1].getTime() - natural[0].getTime()) >= dayMs;
                const autoPromoteToRange =
                    wasSingle && naturalIsMultiDay && cls.kind !== "outside";
                if (autoPromoteToRange) {
                    this._sessionState.selectionMode = "range";
                }

                if (cls.kind === "outside") {
                    this._outOfScope = { kind: "outside", daysOut: cls.daysOut };
                    this.state.activePreset = def.id;
                    // Apply the preset's NATURAL (unclamped) range as the
                    // filter so sibling visuals see the chosen period even
                    // though our own data doesn't overlap.
                    this.commitFilterForRange(natural[0], natural[1]);
                    this.render();
                    return;
                }

                this._outOfScope = cls.kind === "partial"
                    ? { kind: "partial", daysOut: cls.daysOut }
                    : null;
                this.state.selection = this.datesToSelection(cls.range);
                this.state.activePreset = def.id;
                if (cls.kind === "partial") {
                    // Commit the NATURAL (unclamped) range so sibling
                    // visuals see the user's true intent. The slicer's
                    // OWN thumbs show the clamped portion (since it has
                    // no buckets outside its data window).
                    this.commitFilterForRange(natural[0], natural[1]);
                } else {
                    this.commitCurrentSelection(/*final*/ true);
                }
                this.render();

                // Toast comes AFTER render() so it isn't wiped by the
                // root.replaceChildren() inside the rebuild path.
                if (autoPromoteToRange) {
                    this.showToast("Multi Value Selection activated");
                }
            });
            row.appendChild(chip);
        }

        return row;
    }

    /**
     * Resolve a preset's natural date range against the bound data:
     *   • Fully before data (range end < data min) → [dataMin, dataMin]
     *   • Fully after  data (range start > data max) → [dataMax, dataMax]
     *   • Otherwise clamp each endpoint to the data bounds.
     * Avoids the "force-selection of full data" pitfall where a preset
     * outside the data window used to fall back to (minDate, maxDate).
     */
    private resolvePresetRange(def: PresetDef): [Date, Date] {
        const natural = def.range(this.referenceToday(), this.weekStartSetting());
        const minDate = this.state.parse.minDate;
        const maxDate = this.state.parse.maxDate;
        if (natural[1].getTime() < minDate.getTime()) return [minDate, minDate];
        if (natural[0].getTime() > maxDate.getTime()) return [maxDate, maxDate];
        const lo = natural[0].getTime() < minDate.getTime() ? minDate : natural[0];
        const hi = natural[1].getTime() > maxDate.getTime() ? maxDate : natural[1];
        return [lo, hi];
    }

    /**
     * Classify a requested date range against the bound data window.
     *   • inside  — fully contained in [minDate, maxDate]
     *   • partial — overlaps the data, but at least one endpoint is outside;
     *               returns the clamped range plus the count of days that
     *               fall outside the window
     *   • outside — fully before or fully after the data; no useful clamp
     */
    private classifyRange(natural: [Date, Date]): {
        kind: "inside" | "partial" | "outside";
        range: [Date, Date];
        daysOut: number;
    } {
        const minDate = this.state.parse.minDate;
        const maxDate = this.state.parse.maxDate;
        const minMs = minDate.getTime();
        const maxMs = maxDate.getTime();
        const loMs = natural[0].getTime();
        const hiMs = natural[1].getTime();

        const dayMs = 86400000;
        const days = (a: number, b: number) => Math.max(0, Math.floor((b - a) / dayMs));

        // Fully outside (before OR after the data window)
        if (hiMs < minMs || loMs > maxMs) {
            return {
                kind: "outside",
                range: [maxDate, maxDate],   // placeholder; thumbs hide
                daysOut: days(loMs, hiMs) + 1
            };
        }

        const lo = loMs < minMs ? minDate : natural[0];
        const hi = hiMs > maxMs ? maxDate : natural[1];

        let daysOut = 0;
        if (loMs < minMs) daysOut += days(loMs, minMs);
        if (hiMs > maxMs) daysOut += days(maxMs, hiMs);

        return {
            kind: daysOut > 0 ? "partial" : "inside",
            range: [lo, hi],
            daysOut
        };
    }

    /**
     * Wrap the track in a hidden-scrollbar scroll container so the user can
     * pick a higher Track Zoom (2× / 3× / 5×) for finer drag precision. The
     * bar is invisible; horizontal mousewheel scrolls; the magnifier is now
     * a child of `.ds-shell` (not `.ds-track-wrap`) so it isn't clipped.
     */
    private buildTrackScroll(): HTMLElement {
        const scroll = document.createElement("div");
        scroll.className = "ds-track-scroll";

        const wrap = this.buildTrack();
        scroll.appendChild(wrap);

        // Vertical wheel → horizontal scroll. Don't intercept when over a thumb
        // (its own wheel handler does the ±1 bucket fine-tune).
        scroll.addEventListener("wheel", (e: WheelEvent) => {
            const target = e.target as HTMLElement;
            if (target.classList.contains("ds-thumb") || target.closest(".ds-thumb")) return;
            if (this.trackZoom() <= 1) return;
            const dy = e.deltaY;
            if (dy === 0) return;
            e.preventDefault();
            scroll.scrollLeft += dy;
            this.repositionMagnifier();
        }, { passive: false });

        // Re-anchor the magnifier (which lives in .ds-shell now) whenever
        // the scroll container moves.
        scroll.addEventListener("scroll", () => this.repositionMagnifier());

        return scroll;
    }

    /** Scroll the track-scroll container so the active thumb is in view. */
    private scrollActiveThumbIntoView(): void {
        const scroll = this.root.querySelector(".ds-track-scroll") as HTMLElement | null;
        const wrap = this.root.querySelector(".ds-track-wrap") as HTMLElement | null;
        if (!scroll || !wrap) return;
        if (this.state.draggingIdx == null) {
            const idx = this.state.selection[1] != null ? 1 : 0;
            const ratio = this.ratioFromBucketIdx(this.state.selection[idx]);
            const wrapWidth = wrap.getBoundingClientRect().width;
            const pad = this._trackPad;
            const targetX = ratio * (wrapWidth - pad * 2) + pad;
            const visW = scroll.clientWidth;
            scroll.scrollLeft = Math.max(0, targetX - visW / 2);
            this.repositionMagnifier();
        }
    }

    private buildTrack(): HTMLElement {
        const wrap = document.createElement("div");
        const single = this.selectionMode() === "single";
        wrap.className = "ds-track-wrap"
            + (single ? " single-mode" : "")
            + (this._outOfScope?.kind === "outside" ? " invalid-preset" : "");

        // Histogram bars (one per granularity bucket). Always rendered —
        // bars are the new visual spine. When no `barValue` measure is bound,
        // bars render at uniform height as a flat band.
        wrap.appendChild(this.buildBars());

        // Baseline — thin line at the bottom under the bars.
        const track = document.createElement("div");
        track.className = "ds-track";
        track.setAttribute("role", "presentation");
        wrap.appendChild(track);

        if (this.settings.ticks.show.value) wrap.appendChild(this.buildTicks());

        const fill = document.createElement("div");
        fill.className = "ds-fill";
        wrap.appendChild(fill);

        // Single mode → only one thumb. Range mode → two thumbs.
        const thumbCount = this.selectionMode() === "single" ? 1 : 2;
        for (let i = 0; i < thumbCount; i++) wrap.appendChild(this.buildThumb(i));

        this.positionFillAndThumbs(wrap);

        wrap.addEventListener("pointerdown", (e) => {
            const target = e.target as HTMLElement;
            if (target.classList.contains("ds-thumb")) return;
            // Leaving track-hover preview → entering an actual drag.
            this._trackHoverBucket = null;
            const r = wrap.getBoundingClientRect();
            const pad = this._trackPad;
            const innerWidth = Math.max(1, r.width - pad * 2);
            const ratio = clamp01((e.clientX - r.left - pad) / innerWidth);
            const bIdx = this.bucketFromRatio(ratio);
            const cur = this.state.selection;
            const pickIdx = Math.abs(bIdx - cur[0]) <= Math.abs(bIdx - cur[1]) ? 0 : 1;
            // updateSel handles single-mode (both indices := bIdx) AND the
            // range-mode swap when the chosen thumb crosses its sibling.
            const finalIdx = this.updateSel(bIdx, pickIdx as 0 | 1);
            this.startDrag(finalIdx, e, wrap);
            this.commitCurrentSelection(/*final*/ false);
            this.refreshDynamic(wrap);
        });

        // Track-hover: show the magnifier as a preview tooltip following
        // the cursor's bucket. Same scrub functionality as when shown over
        // a thumb (entry bucket = the bucket under the cursor on entry).
        wrap.addEventListener("mousemove", (e: MouseEvent) => {
            // Skip during an actual drag and during a scrub session. Don't
            // skip when target is a thumb — the cursor's bucket is the
            // single source of truth for cell centering, and skipping made
            // the cells stutter / snap to the thumb's selection the moment
            // the cursor crossed the thumb's boundary.
            if (this.state.draggingIdx != null) return;
            if (this._magScrub != null) return;

            // Cancel any pending hide so a brief mouseleave→mouseenter sequence
            // (e.g. cursor crossing into the magnifier and back) doesn't kill it.
            if (this._hideMagTimer != null) {
                clearTimeout(this._hideMagTimer);
                this._hideMagTimer = null;
            }

            const r = wrap.getBoundingClientRect();
            const pad = this._trackPad;
            const innerWidth = Math.max(1, r.width - pad * 2);
            const ratio = clamp01((e.clientX - r.left - pad) / innerWidth);
            const bIdx = this.bucketFromRatio(ratio);

            // Pick the nearest thumb so scrub (if it kicks in) operates on
            // whichever endpoint the user is closest to — same logic as the
            // pointerdown handler above.
            const cur = this.state.selection;
            const idx: 0 | 1 = Math.abs(bIdx - cur[0]) <= Math.abs(bIdx - cur[1]) ? 0 : 1;

            this._trackHoverBucket = bIdx;
            if (this._magEl) {
                this._magEl.dataset.thumbIdx = String(idx);
                this.updateMagnifier(idx);
                this.repositionMagnifier();
            } else {
                this.showMagnifier(idx, wrap);
            }
        });

        wrap.addEventListener("mouseleave", () => {
            // DO NOT clear _trackHoverBucket here. If the cursor is on its
            // way UP into the magnifier, scrub needs the cursor's last
            // bucket as its entry point. hideMagnifier() (called by
            // scheduleMagnifierHide after 180 ms if the cursor doesn't
            // re-enter) is the single place that owns the cleanup.
            if (this._magScrub == null) this.scheduleMagnifierHide();
        });

        return wrap;
    }

    /**
     * Histogram bars — one per granularity bucket. Bar height encodes the
     * aggregated `barValue` measure for that bucket's date range. Falls back
     * to a uniform flat band when no measure is bound. Bars within the
     * current selection get the `lit` class; bars outside get `dim`. The
     * positioning math mirrors the ticks/thumbs (`var(--ds-track-pad)`
     * inset on each side) so bars line up with thumb positions exactly.
     */
    private buildBars(): HTMLElement {
        const bars = document.createElement("div");
        bars.className = "ds-bars";
        bars.setAttribute("aria-hidden", "true");

        const buckets = this.state.buckets;
        const N = buckets.length;
        if (N === 0) return bars;

        // Aggregate bar values per bucket. With a measure bound, sum the
        // per-day values overlapping each bucket's range; otherwise use a
        // sentinel uniform value so every bar is the same height.
        const map = this.state.parse.barValueByDay;
        const heights = new Array<number>(N);
        let maxV = 0;
        for (let i = 0; i < N; i++) {
            let v = 0;
            if (map) {
                const startMs = buckets[i].start.getTime();
                const endMs   = buckets[i].end.getTime();
                const cur = new Date(buckets[i].start.getFullYear(), buckets[i].start.getMonth(), buckets[i].start.getDate(), 12);
                let iter = 0;
                while (cur.getTime() <= endMs && iter < 400) {
                    const dv = map.get(dayKey(cur));
                    if (dv != null && isFinite(dv)) v += dv;
                    cur.setDate(cur.getDate() + 1);
                    iter++;
                }
                void startMs;
            } else {
                v = 1;
            }
            heights[i] = v;
            if (v > maxV) maxV = v;
        }
        const norm = maxV > 0 ? maxV : 1;
        const minRatio = 0.12;   // spec §02 — every non-zero bucket gets a sliver

        const sel = this.state.selection;
        const lo = Math.min(sel[0], sel[1]);
        const hi = Math.max(sel[0], sel[1]);
        // Out-of-scope preset → no bars are lit; the visual reads as
        // "no selection."
        const invalid = this._outOfScope?.kind === "outside";

        for (let i = 0; i < N; i++) {
            const heightRatio = map
                ? Math.max(heights[i] > 0 ? minRatio : 0.04, heights[i] / norm)
                : 0.55; // uniform flat band when no measure bound
            const lit     = !invalid && i >= lo && i <= hi;
            const partial = lit ? this.barPartialRange(i) : null;
            const bar = document.createElement("div");
            bar.className = "ds-bar " + (lit ? (partial ? "partial" : "lit") : "dim");
            bar.dataset.idx = String(i);
            bar.style.height = `${(heightRatio * 100).toFixed(2)}%`;
            if (partial) {
                bar.style.setProperty("--bar-lo", (partial.lo * 100).toFixed(2) + "%");
                bar.style.setProperty("--bar-hi", (partial.hi * 100).toFixed(2) + "%");
            }
            // Wave-stagger fraction (0 = leftmost, 1 = rightmost). Drives
            // the per-bar animation-delay so the shimmer pulse traverses
            // the histogram left → right instead of firing on every bar
            // simultaneously.
            const phase = N > 1 ? i / (N - 1) : 0;
            bar.style.setProperty("--bar-i", String(phase.toFixed(4)));
            bars.appendChild(bar);
        }
        return bars;
    }

    /** Re-toggle the lit/dim state on existing bars to match the current
     *  selection. Cheap — no DOM creation, only class flips. Called from
     *  the patch path (`refreshDynamic`). */
    private refreshBars(wrap: HTMLElement): void {
        const sel = this.state.selection;
        const lo = Math.min(sel[0], sel[1]);
        const hi = Math.max(sel[0], sel[1]);
        const invalid = this._outOfScope?.kind === "outside";
        const bars = wrap.querySelectorAll(".ds-bar") as NodeListOf<HTMLElement>;
        bars.forEach((bar) => {
            const idx     = Number(bar.dataset.idx);
            const lit     = !invalid && idx >= lo && idx <= hi;
            const partial = lit ? this.barPartialRange(idx) : null;
            bar.classList.toggle("lit",     lit && !partial);
            bar.classList.toggle("partial", lit && !!partial);
            bar.classList.toggle("dim",     !lit);
            if (partial) {
                bar.style.setProperty("--bar-lo", (partial.lo * 100).toFixed(2) + "%");
                bar.style.setProperty("--bar-hi", (partial.hi * 100).toFixed(2) + "%");
            } else {
                bar.style.removeProperty("--bar-lo");
                bar.style.removeProperty("--bar-hi");
            }
        });
    }

    private buildTicks(): HTMLElement {
        const ticks = document.createElement("div");
        ticks.className = "ds-ticks";
        ticks.setAttribute("aria-hidden", "true");

        const N = this.state.buckets.length;
        if (N <= 1) return ticks;

        const majorEvery = Math.max(1, Math.round(this.settings.ticks.majorEvery.value || 5));
        // Coarse granularities show every bucket; fine granularity caps at ~30.
        const gran = this.granularity();
        const showAll = gran === "month" || gran === "quarter" || gran === "year";
        const stride = showAll ? 1 : Math.max(1, Math.round(N / 30));

        let drawIdx = 0;
        for (let i = 0; i < N; i += stride) {
            const isMajor = drawIdx % majorEvery === 0;
            const t = document.createElement("div");
            t.className = "ds-tick" + (isMajor ? " major" : "");
            t.style.left = `${this.ratioFromBucketIdx(i) * 100}%`;
            ticks.appendChild(t);
            drawIdx++;
        }
        return ticks;
    }

    private buildThumb(idx: number): HTMLElement {
        const thumb = document.createElement("div");
        thumb.className = "ds-thumb";
        thumb.dataset.idx = String(idx);
        thumb.tabIndex = 0;
        thumb.setAttribute("role", "slider");
        thumb.setAttribute("aria-valuemin", "0");
        thumb.setAttribute("aria-valuemax", String(Math.max(0, this.state.buckets.length - 1)));
        thumb.setAttribute("aria-valuenow", String(this.state.selection[idx]));
        thumb.setAttribute("aria-valuetext", this.bucketLabel(this.currentBucket(idx), "long"));

        // Stem + top/bottom knobs (spec §07 anatomy: stem with knobs at top
        // and bottom for affordance even at small sizes). The .ds-thumb
        // element itself is the 14px hit area; visual elements are children.
        const stem = document.createElement("div");
        stem.className = "ds-thumb-stem";
        thumb.appendChild(stem);
        const knobTop = document.createElement("div");
        knobTop.className = "ds-thumb-knob top";
        thumb.appendChild(knobTop);
        const knobBottom = document.createElement("div");
        knobBottom.className = "ds-thumb-knob bottom";
        thumb.appendChild(knobBottom);

        if (this.settings.tooltip.show.value) {
            const tip = document.createElement("div");
            tip.className = "ds-tip";
            tip.textContent = this.bucketLabel(this.currentBucket(idx), "long");
            thumb.appendChild(tip);
        }

        thumb.addEventListener("pointerdown", (e) => {
            e.stopPropagation();
            const wrap = thumb.parentElement as HTMLElement;
            // Zoom band disabled per user request — straight to drag.
            this.startDrag(idx, e, wrap);
        });

        thumb.addEventListener("keydown", (e) => this.onThumbKey(idx, e));

        // #A — Mousewheel fine-tune. Once thumb has hover/focus, scrolling
        // nudges by ±1 bucket; ⇧+wheel by ±7. preventDefault stops page scroll.
        thumb.addEventListener("wheel", (e: WheelEvent) => this.onThumbWheel(idx, e), { passive: false });

        // #02 — Magnifier appears on keyboard focus and on mouse hover so the
        // user can scrub it without first clicking the thumb.
        thumb.addEventListener("focus", () => {
            const wrap = thumb.parentElement as HTMLElement | null;
            if (wrap) this.showMagnifier(idx, wrap);
        });
        thumb.addEventListener("blur", () => this.scheduleMagnifierHide());

        thumb.addEventListener("mouseenter", () => {
            const wrap = thumb.parentElement as HTMLElement | null;
            if (wrap) this.showMagnifier(idx, wrap);
        });
        thumb.addEventListener("mouseleave", () => this.scheduleMagnifierHide());

        return thumb;
    }

    private onThumbWheel(idx: number, e: WheelEvent): void {
        if (e.deltaY === 0) return;
        e.preventDefault();
        const step = (e.shiftKey ? 7 : 1) * (e.deltaY > 0 ? -1 : 1);
        const last = Math.max(0, this.state.buckets.length - 1);
        const target = Math.max(0, Math.min(last, this.state.selection[idx] + step));
        this.updateSel(target, idx as 0 | 1);
        this.syncActivePreset();
        this.commitCurrentSelection(/*final*/ true);
        this.render();
    }

    /**
     * Axis labels are positioned at the EXACT tick X position of their bucket,
     * matching the ticks' geometry: `calc(14px + (100% - 28px) * ratio)`. This
     * fixes the long-standing mismatch where the middle label sat at outer-50%
     * regardless of where the mid bucket actually was on the track.
     *
     * Handles 1 / 2 / 3+ bucket cases without overlapping labels.
     */
    private buildAxisLabels(): HTMLElement {
        const r = document.createElement("div");
        r.className = "ds-axis";
        const buckets = this.state.buckets;
        const N = buckets.length;
        if (N === 0) return r;

        const pad = this._trackPad;
        const ratioToCss = (ratio: number): string =>
            `calc(${pad}px + (100% - ${pad * 2}px) * ${ratio})`;

        const makeLabel = (bucketIdx: number, anchor?: "left" | "right"): HTMLElement => {
            const span = document.createElement("span");
            span.className = "ds-axis-label" + (anchor ? ` anchor-${anchor}` : "");
            const ratio = N > 1 ? bucketIdx / (N - 1) : 0.5;
            span.style.left = ratioToCss(ratio);
            span.textContent = this.bucketLabel(buckets[bucketIdx], "long");
            return span;
        };

        if (N === 1) {
            r.appendChild(makeLabel(0));
            return r;
        }
        if (N === 2) {
            r.appendChild(makeLabel(0, "left"));
            r.appendChild(makeLabel(1, "right"));
            return r;
        }
        r.appendChild(makeLabel(0, "left"));
        r.appendChild(makeLabel(Math.floor((N - 1) / 2)));
        r.appendChild(makeLabel(N - 1, "right"));
        return r;
    }

    // ─── Interaction ────────────────────────────────────────────────────────

    /**
     * #C — Drag-up wrapper around startDrag. Drag starts IMMEDIATELY for
     * responsive horizontal scrubbing; if the user pulls the cursor UPWARDS
     * by ≥ 24 px the active drag is upgraded into zoom-mode (high-precision
     * band-local mapping). Pulling sideways or downward does nothing.
     * Auto-disabled when total buckets ≤ 31 (no point zooming if everything fits).
     */
    private startLongPress(idx: number, e: PointerEvent, wrap: HTMLElement): void {
        this.startDrag(idx, e, wrap);

        if (this.state.buckets.length <= 31) return;

        const startY = e.clientY;
        const ZOOM_TRIGGER_PX = 24;
        let upgraded = false;

        const watch = (ev: PointerEvent) => {
            if (upgraded) return;
            const dy = startY - ev.clientY; // positive = moved upward
            if (dy >= ZOOM_TRIGGER_PX) {
                upgraded = true;
                cleanup();
                if (this.state.draggingIdx === idx) this.enterZoomMode(idx, wrap, ev.clientX);
            }
        };
        const cleanup = () => {
            wrap.removeEventListener("pointermove", watch);
            window.removeEventListener("pointerup", cleanup);
            window.removeEventListener("pointercancel", cleanup);
        };

        wrap.addEventListener("pointermove", watch);
        window.addEventListener("pointerup", cleanup);
        window.addEventListener("pointercancel", cleanup);
    }

    private startDrag(idx: number, e: PointerEvent, wrap: HTMLElement): void {
        this.state.draggingIdx = idx;
        try {
            (e.target as Element).setPointerCapture?.(e.pointerId);
        } catch { /* ignore */ }

        // Clear any track-hover preview state so the magnifier (cells +
        // position) follows the THUMB during drag, not the stale cursor
        // bucket from a prior hover.
        this._trackHoverBucket = null;
        // #02 — Magnifier appears for the active thumb during drag.
        this.showMagnifier(idx, wrap);

        const move = (ev: PointerEvent) => {
            if (this.state.draggingIdx == null) return;

            let bIdx: number;
            if (this._zoomActive && this._zoomActive.idx === this.state.draggingIdx) {
                // #C — DELTA-based mapping. The visible window in the band
                // contains `visibleCount` buckets. Pixels-per-bucket is
                // `band.width / (visibleCount - 1)`. Cursor barely moves →
                // bucket doesn't change. Drag right → bucket advances 1:1.
                const band = this._zoomActive.el;
                const rect = band.getBoundingClientRect();
                const N = this.state.buckets.length;
                const visibleCount = Math.max(2, Math.min(31, N));
                const pxPerBucket = rect.width / (visibleCount - 1);
                const dx = ev.clientX - this._zoomActive.entryX;
                const rawOffset = Math.round(dx / pxPerBucket);
                bIdx = Math.max(0, Math.min(N - 1, this._zoomActive.centerBucket + rawOffset));

                // Re-center only when the data extends past the visible window
                // AND the user has dragged near the edge.
                if (N > 31 && Math.abs(rawOffset) >= 13) {
                    this._zoomActive.centerBucket = bIdx;
                    this._zoomActive.entryX = ev.clientX;
                }
            } /* end zoom branch */ else {
                const r = wrap.getBoundingClientRect();
                const pad = this._trackPad;
                const innerWidth = Math.max(1, r.width - pad * 2);
                const ratio = clamp01((ev.clientX - r.left - pad) / innerWidth);
                bIdx = this.bucketFromRatio(ratio);
            }

            this.state.draggingIdx = this.updateSel(bIdx, this.state.draggingIdx as 0 | 1);
            this.syncActivePreset();
            this.refreshDynamic(wrap);
            this.updateMagnifier(this.state.draggingIdx);
            if (this._zoomActive) this.updateZoomBand();
            if (!this.settings.behavior.applyOnRelease.value) {
                this.commitCurrentSelection(/*final*/ false);
            } else {
                this.pendingSelection = [this.state.selection[0], this.state.selection[1]];
            }
        };

        const up = () => {
            this.state.draggingIdx = null;
            wrap.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
            window.removeEventListener("pointercancel", up);
            if (this.pendingSelection) {
                this.state.selection = this.pendingSelection;
                this.pendingSelection = null;
            }
            this.hideMagnifier();
            this.exitZoomMode();
            this.commitCurrentSelection(/*final*/ true);
            this.render();
        };

        wrap.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
        window.addEventListener("pointercancel", up);
    }

    // ─── #02 Magnifier ──────────────────────────────────────────────────────

    private showMagnifier(idx: number, wrap: HTMLElement): void {
        // Cancel any pending hide so re-entering thumb/magnifier keeps it visible.
        if (this._hideMagTimer != null) {
            clearTimeout(this._hideMagTimer);
            this._hideMagTimer = null;
        }
        if (this._magEl) {
            // Already visible — just refresh content if the active thumb is the same.
            this.updateMagnifier(idx);
            return;
        }

        const mag = document.createElement("div");
        const scrubActive = this.isScrubBeneficial();
        mag.className = "ds-mag" + (scrubActive ? "" : " scrub-disabled");
        mag.dataset.thumbIdx = String(idx);

        // N cells, with the "active" centred at index = floor(N/2). For odd
        // N (3, 5, 7, 9) this is the exact middle; for even N (4, 6, 8, 10)
        // it lands one cell left of geometric center. Either way, offsets
        // are i − centerIdx and span the configured count.
        const N = this.magCellCount();
        const centerIdx = Math.floor(N / 2);
        for (let i = 0; i < N; i++) {
            const offset = i - centerIdx;
            const cell = document.createElement("span");
            cell.className = "ds-mag-cell" + (offset === 0 ? " active" : "");
            cell.dataset.offset = String(offset);
            mag.appendChild(cell);
        }
        const arrow = document.createElement("div");
        arrow.className = "ds-mag-arrow";
        mag.appendChild(arrow);

        // Append to the SHELL, not the track-wrap. Two reasons:
        //  • The scroll container clips children on the X axis; if mag lived
        //    in track-wrap it would scroll out of view at non-1× zoom.
        //  • The shell is `position: relative` (it's the closest non-scrolling
        //    positioned ancestor), so the magnifier is positioned in shell-
        //    local coords via `repositionMagnifier()`.
        const shell = this.root.querySelector(".ds-shell") as HTMLElement | null;
        (shell ?? wrap).appendChild(mag);
        this._magEl = mag;
        this.updateMagnifier(idx);
        this.repositionMagnifier();
        requestAnimationFrame(() => requestAnimationFrame(() => mag.classList.add("visible")));

        // Hover-scrub wiring. While the cursor is inside the magnifier the
        // active rectangle slides to follow it, and the underlying selection
        // updates in lockstep (committed when the cursor leaves).
        mag.addEventListener("mouseenter", () => {
            if (this._hideMagTimer != null) { clearTimeout(this._hideMagTimer); this._hideMagTimer = null; }
        });
        mag.addEventListener("mouseleave", () => {
            this.scheduleMagnifierHide();
        });
        // Click-to-select: clicking any cell in the magnifier picks that
        // bucket for the active thumb. No hover-scrub — the magnifier is a
        // read-only preview until the user actually clicks.
        mag.addEventListener("click", (e) => this.handleMagnifierClick(idx, e, mag));
    }

    private scheduleMagnifierHide(): void {
        if (this._hideMagTimer != null) clearTimeout(this._hideMagTimer);
        this._hideMagTimer = window.setTimeout(() => {
            this._hideMagTimer = null;
            this.hideMagnifier();
        }, 180);
    }

    /**
     * Cursor X within the magnifier → cell index 0..4 → offset −2..+2.
     * Selection is updated and the active rectangle moves to that cell.
     * Cells are NOT re-rendered during a scrub session (anchored at
     * `_magScrub.entryBucket`) so the cursor always stays on the cell it
     * points at — labels don't shift away.
     */
    /**
     * Click-to-select on a magnifier cell. Cell index → offset relative to
     * the magnifier's center bucket → target bucket. Updates the active
     * thumb's selection and commits as a final filter. No hover-scrub: the
     * magnifier is purely a preview tooltip until the user clicks.
     */
    private handleMagnifierClick(idx: number, e: MouseEvent, mag: HTMLElement): void {
        if (!this._magEl || this._magEl !== mag) return;
        const rect = mag.getBoundingClientRect();
        if (rect.width <= 0) return;
        const cells = mag.querySelectorAll(".ds-mag-cell");
        const N = cells.length;
        if (N === 0) return;
        const centerIdx = Math.floor(N / 2);
        const ratio = clamp01((e.clientX - rect.left) / rect.width);
        const cellIdx = Math.max(0, Math.min(N - 1, Math.floor(ratio * N)));
        const offset = cellIdx - centerIdx;

        // Center bucket = whichever bucket the cells were rendered around.
        // In track-hover mode that's _trackHoverBucket (cursor's bucket on
        // entry to the magnifier); otherwise it's the thumb's selection.
        const centerBucket = this._trackHoverBucket != null
            ? this._trackHoverBucket
            : this.state.selection[idx];

        const Nbuckets = this.state.buckets.length;
        const bIdx = Math.max(0, Math.min(Nbuckets - 1, centerBucket + offset));

        // Update the thumb's selection through updateSel so single-mode and
        // range-swap semantics are honoured. Then commit + re-render.
        this.updateSel(bIdx, idx as 0 | 1);
        this.syncActivePreset();

        // Re-center the magnifier on the clicked bucket so the active
        // highlight follows the user's pick. Cells redraw around bIdx with
        // bIdx as the center cell (offset 0 = active).
        this._trackHoverBucket = bIdx;
        this.updateMagnifier(idx);

        this.commitCurrentSelection(/*final*/ true);
        this.render();
    }

    private handleMagnifierScrub(idx: number, e: MouseEvent, mag: HTMLElement): void {
        if (this.state.draggingIdx != null) return;        // a real drag is in progress
        if (!this._magEl || this._magEl !== mag) return;
        // Scrub only fires when the macro track is too dense to drag
        // precisely (px-per-bucket < 20). Otherwise the tooltip is
        // purely informational regardless of granularity.
        if (!this.isScrubBeneficial()) return;

        if (this._magScrub == null) {
            // Track-hover scrub uses the bucket under the cursor as the
            // anchor, so dragging within the magnifier shifts the selection
            // relative to that preview bucket — not whatever the thumb was
            // pointing at before the user hovered.
            const entryBucket = this._trackHoverBucket != null
                ? this._trackHoverBucket
                : this.state.selection[idx];
            // Keep _trackHoverBucket pinned at entryBucket so updateMagnifier
            // continues centering cells on the cursor's entry position
            // (rather than snapping to state.selection[idx], which would
            // stutter the cells the moment the cursor crossed onto the mag).
            this._trackHoverBucket = entryBucket;
            this._magScrub = { idx, entryBucket };
            // Snapshot the cells around entryBucket so they stay frozen.
            this.updateMagnifier(idx);
        }

        const rect = mag.getBoundingClientRect();
        if (rect.width <= 0) return;
        const cells = mag.querySelectorAll(".ds-mag-cell");
        const N = cells.length;
        const centerIdx = Math.floor(N / 2);
        const ratio = clamp01((e.clientX - rect.left) / rect.width);
        const cellIdx = Math.max(0, Math.min(N - 1, Math.floor(ratio * N)));
        const offset = cellIdx - centerIdx;

        const Nbuckets = this.state.buckets.length;
        const bIdx = Math.max(0, Math.min(Nbuckets - 1, this._magScrub.entryBucket + offset));
        if (this.state.selection[idx] === bIdx) {
            // No bucket change — but make sure the highlight matches the cursor's cell.
            cells.forEach((c, i) => c.classList.toggle("active", i === cellIdx));
            return;
        }

        this.updateSel(bIdx, idx as 0 | 1);
        this.syncActivePreset();

        // Update macro thumb / fill / readout — but DO NOT re-render the
        // magnifier cells (they stay anchored at entryBucket).
        const wrap = this.root.querySelector(".ds-track-wrap") as HTMLElement | null;
        if (wrap) this.positionFillAndThumbs(wrap);
        const readout = this.root.querySelector(".ds-readout") as HTMLElement | null;
        if (readout) {
            const focused = document.activeElement as HTMLElement | null;
            const editing = focused?.classList.contains("ds-readout-input");
            if (!editing) this.fillReadout(readout);
        }

        // Move the active rectangle to the cursor's cell.
        cells.forEach((c, i) => c.classList.toggle("active", i === cellIdx));

        // Don't commit here — bombarding the filter engine on every mousemove
        // is wasteful. Committed once on mouseleave.
        this.pendingSelection = [this.state.selection[0], this.state.selection[1]];
    }

    private updateMagnifier(idx: number): void {
        if (!this._magEl) return;
        const buckets = this.state.buckets;
        // Track-hover mode: cells center on the bucket under the cursor
        // (preview), independent of the thumb's selected bucket.
        const center = this._trackHoverBucket != null
            ? this._trackHoverBucket
            : this.state.selection[idx];
        const N = buckets.length;
        const cells = this._magEl.querySelectorAll(".ds-mag-cell");
        const centerIdx = Math.floor(cells.length / 2);

        // For Quarter/Month/Week granularity, the bucket short labels (Q1,
        // JAN, "Mar 04", …) don't include the year. When the visible cells
        // span multiple years, append the year to each cell that introduces
        // a new year so the user can disambiguate Q4 2023 from Q4 2024.
        const gran = this.granularity();
        const annotatable = gran === "quarter" || gran === "month" || gran === "week";

        // First pass: detect whether the visible window spans years.
        let spansYears = false;
        if (annotatable) {
            let firstYear: number | null = null;
            for (let i = 0; i < cells.length; i++) {
                const bIdx = center + (i - centerIdx);
                if (bIdx >= 0 && bIdx < N) {
                    const y = buckets[bIdx].start.getFullYear();
                    if (firstYear == null) firstYear = y;
                    else if (firstYear !== y) { spansYears = true; break; }
                }
            }
        }

        // Second pass: render labels, appending the year on year boundaries.
        let prevYear: number | null = null;
        cells.forEach((c, i) => {
            const offset = i - centerIdx;
            const bIdx = center + offset;
            const cell = c as HTMLElement;
            if (bIdx >= 0 && bIdx < N) {
                const b = buckets[bIdx];
                const year = b.start.getFullYear();
                let label = b.shortLabel;
                if (annotatable && spansYears && prevYear !== year) {
                    label = `${b.shortLabel} ${year}`;
                }
                cell.textContent = label;
                cell.classList.toggle("active", offset === 0);
                cell.style.visibility = "visible";
                prevYear = year;
            } else {
                cell.style.visibility = "hidden";
                cell.textContent = "";
            }
        });

        this.repositionMagnifier();
    }

    /**
     * Position the magnifier (which lives in `.ds-shell`) directly above
     * whichever thumb its `data-thumb-idx` points at. Uses the thumb's
     * viewport bounding rect, then converts to shell-local coords. Called
     * on every selection change AND on every track-scroll event so the
     * magnifier tracks the thumb through horizontal scrolling.
     */
    private repositionMagnifier(): void {
        if (!this._magEl) return;
        const shell = this.root.querySelector(".ds-shell") as HTMLElement | null;
        if (!shell) return;
        const sRect = shell.getBoundingClientRect();

        // Track-hover mode: position magnifier over the cursor's bucket
        // ratio along the track, vertically aligned with the track midline.
        if (this._trackHoverBucket != null) {
            const wrap = this.root.querySelector(".ds-track-wrap") as HTMLElement | null;
            if (!wrap) return;
            const wRect = wrap.getBoundingClientRect();
            const ratio = this.ratioFromBucketIdx(this._trackHoverBucket);
            const pad = this._trackPad;
            const x = wRect.left + pad + ratio * (wRect.width - pad * 2) - sRect.left;
            const y = wRect.top - sRect.top + wRect.height / 2;
            this._magEl.style.left = `${x}px`;
            this._magEl.style.top  = `${y}px`;
            return;
        }

        // Normal (thumb-anchored) mode.
        const idx = Number(this._magEl.dataset.thumbIdx ?? "0");
        const thumb = this.root.querySelector(`.ds-thumb[data-idx="${idx}"]`) as HTMLElement | null;
        if (!thumb) return;
        const tRect = thumb.getBoundingClientRect();
        const x = tRect.left + tRect.width / 2 - sRect.left;
        const y = tRect.top - sRect.top;
        this._magEl.style.left = `${x}px`;
        this._magEl.style.top  = `${y}px`;
    }

    private hideMagnifier(): void {
        if (this._hideMagTimer != null) {
            clearTimeout(this._hideMagTimer);
            this._hideMagTimer = null;
        }
        this._magScrub = null;
        this._trackHoverBucket = null;
        if (!this._magEl) return;
        const el = this._magEl;
        this._magEl = null;
        el.classList.remove("visible");
        setTimeout(() => el.remove(), 220);
    }

    // ─── #C Zoom band ───────────────────────────────────────────────────────

    private enterZoomMode(idx: number, wrap: HTMLElement, entryX: number): void {
        if (this._zoomActive) return;
        const center = this.state.selection[idx];
        const N = this.state.buckets.length;
        const entryMacroRatio = N > 1 ? center / (N - 1) : 0.5;

        const band = document.createElement("div");
        band.className = "ds-zoomband";
        band.dataset.thumbIdx = String(idx);

        const zfill = document.createElement("div"); zfill.className = "ds-zb-fill";   band.appendChild(zfill);
        for (let i = -15; i <= 15; i++) {
            const tick = document.createElement("span");
            tick.className = "ds-zb-tick" + (i === 0 ? " active" : "");
            tick.dataset.offset = String(i);
            band.appendChild(tick);
        }
        const zthumb = document.createElement("div"); zthumb.className = "ds-zb-thumb"; band.appendChild(zthumb);

        // Inserted as sibling of the track wrap so it can slide down beneath.
        wrap.parentElement!.insertBefore(band, wrap.nextSibling);
        this._zoomActive = { idx, centerBucket: center, entryX, entryMacroRatio, el: band };

        // Make the band itself draggable. Ratio-based mapping (cursor X →
        // bucket position) so the thumb tracks the cursor naturally. The
        // macro thumb syncs because state.selection drives both.
        zthumb.addEventListener("pointerdown", (e) => {
            e.stopPropagation();
            this.startBandDrag(idx, e, band);
        });
        band.addEventListener("pointerdown", (e) => {
            const target = e.target as HTMLElement;
            if (target.classList.contains("ds-zb-thumb")) return;
            // Click on the band — jump nearest bucket to cursor, then start drag.
            const N = this.state.buckets.length;
            const rect = band.getBoundingClientRect();
            const ratio = clamp01((e.clientX - rect.left) / rect.width);
            const newBucket = Math.max(0, Math.min(N - 1, Math.round(ratio * (N - 1))));
            const cur = this.state.selection;
            const next: [number, number] = [cur[0], cur[1]];
            next[idx] = newBucket;
            this.normalizeSelection(next);
            this.state.selection = next;
            this.startBandDrag(idx, e, band);
        });

        this.updateZoomBand();
        requestAnimationFrame(() => requestAnimationFrame(() => band.classList.add("visible")));
    }

    /**
     * Direct drag on the zoom band.
     *
     *  • Normal drag: delta-based bucket math (1 bucket per ~bandWidth/30 px).
     *  • Edge-hover auto-scroll: when the cursor sits in the band's left/right
     *    edge zone, an rAF timer continuously advances the bucket. The thumb
     *    visually pins at the edge while cells flow past underneath — exactly
     *    what the user wants for "I held at the edge, scroll continued."
     *
     *  `centerBucket` follows the active bucket with a 15-bucket lag, so the
     *  thumb sits at cellPos(±15) (= band edge) once the user has pushed past.
     *  `entryMacroRatio` is NEVER mutated mid-drag — that's what was causing
     *  the snap-back.
     */
    private startBandDrag(idx: number, e: PointerEvent, band: HTMLElement): void {
        if (this.state.draggingIdx != null) return;
        e.preventDefault();

        this.state.draggingIdx = idx;
        try { (e.target as Element).setPointerCapture?.(e.pointerId); } catch { /* ignore */ }

        const wrap = this.root.querySelector(".ds-track-wrap") as HTMLElement | null;
        if (wrap) this.showMagnifier(idx, wrap);

        const SPAN_HALF = 15;
        const EDGE_PX = 24;          // distance from band edge that activates auto-scroll
        const SCROLL_BASE = 20;      // buckets/sec at the edge zone boundary
        const SCROLL_PER_PX = 5;     // additional buckets/sec per px the cursor goes past
        const SCROLL_MAX = 600;      // cap so a 365-day range takes ~0.6 s end-to-end

        let entryX = e.clientX;
        let entryBucket = this.state.selection[idx];
        let lastClientX = e.clientX;

        let scrollTimer: number | null = null;
        let scrollDir: -1 | 0 | 1 = 0;
        let scrollAccum = 0;
        let scrollLastT = 0;

        // Apply an integer bucket delta. Pins the thumb at the edge when the
        // active bucket pushes past ±15 of `centerBucket` (centerBucket follows
        // bIdx with a 15-bucket lag). Returns false on a no-op (e.g. data
        // boundary), which lets the caller stop auto-scroll.
        const applyDelta = (delta: number): boolean => {
            if (!this._zoomActive || delta === 0) return false;
            const draggingIdx = this.state.draggingIdx;
            if (draggingIdx == null) return false;
            const N = this.state.buckets.length;
            const cur = this.state.selection;
            const newBidx = Math.max(0, Math.min(N - 1, cur[draggingIdx] + delta));
            if (newBidx === cur[draggingIdx]) return false;

            this.state.draggingIdx = this.updateSel(newBidx, draggingIdx as 0 | 1);
            this.syncActivePreset();

            // Pin the thumb at the edge: keep newBidx within ±15 of centerBucket.
            // Beyond that, centerBucket follows so cells scroll past the
            // (now-stationary) thumb. entryMacroRatio is NEVER touched — that
            // would cause the snap-back the user reported.
            const offsetFromCenter = newBidx - this._zoomActive.centerBucket;
            if (offsetFromCenter > SPAN_HALF) this._zoomActive.centerBucket = newBidx - SPAN_HALF;
            else if (offsetFromCenter < -SPAN_HALF) this._zoomActive.centerBucket = newBidx + SPAN_HALF;

            // Re-anchor delta-drag so when cursor leaves the edge zone the
            // math continues smoothly from the new bucket.
            entryBucket = newBidx;
            entryX = lastClientX;

            if (wrap) this.refreshDynamic(wrap);
            if (this.state.draggingIdx != null) this.updateMagnifier(this.state.draggingIdx);
            this.updateZoomBand();
            if (!this.settings.behavior.applyOnRelease.value) {
                this.commitCurrentSelection(/*final*/ false);
            } else {
                this.pendingSelection = [this.state.selection[0], this.state.selection[1]];
            }
            return true;
        };

        const stopAutoScroll = () => {
            if (scrollTimer != null) cancelAnimationFrame(scrollTimer);
            scrollTimer = null;
            scrollDir = 0;
            scrollAccum = 0;
        };

        const startAutoScroll = (dir: -1 | 1) => {
            if (scrollDir === dir) return;
            stopAutoScroll();
            scrollDir = dir;
            scrollLastT = performance.now();
            const tick = (now: number) => {
                if (this.state.draggingIdx == null || !this._zoomActive || scrollDir === 0) {
                    scrollTimer = null;
                    return;
                }
                const dt = now - scrollLastT;
                scrollLastT = now;
                // Acceleration: rate scales with how far past the edge the
                // cursor is. At the trigger boundary → SCROLL_BASE; deeper
                // past → faster, capped at SCROLL_MAX. So dragging the cursor
                // hard left snaps the thumb to bucket 0 in well under a second
                // even on a year of days.
                const rect = band.getBoundingClientRect();
                let dist = 0;
                if (scrollDir === -1) dist = Math.max(0, (rect.left + EDGE_PX) - lastClientX);
                else                  dist = Math.max(0, lastClientX - (rect.right - EDGE_PX));
                const rate = Math.min(SCROLL_MAX, SCROLL_BASE + dist * SCROLL_PER_PX);

                scrollAccum += rate * (dt / 1000);
                const whole = Math.trunc(scrollAccum);
                if (whole > 0) {
                    scrollAccum -= whole;
                    if (!applyDelta(scrollDir * whole)) { stopAutoScroll(); return; }
                }
                scrollTimer = requestAnimationFrame(tick);
            };
            scrollTimer = requestAnimationFrame(tick);
        };

        const move = (ev: PointerEvent) => {
            if (this.state.draggingIdx == null || !this._zoomActive) return;
            lastClientX = ev.clientX;
            const rect = band.getBoundingClientRect();

            // Edge-hover auto-scroll: cursor in the left/right edge zone →
            // timer advances the bucket continuously. Otherwise: normal delta
            // drag with the thumb tracking the cursor.
            if (ev.clientX <= rect.left + EDGE_PX) { startAutoScroll(-1); return; }
            if (ev.clientX >= rect.right - EDGE_PX) { startAutoScroll(1); return; }
            stopAutoScroll();

            const pxPerBucket = Math.max(1, rect.width / 30);
            const dx = ev.clientX - entryX;
            const rawOffset = Math.round(dx / pxPerBucket);
            const N = this.state.buckets.length;
            const bIdx = Math.max(0, Math.min(N - 1, entryBucket + rawOffset));
            applyDelta(bIdx - this.state.selection[this.state.draggingIdx]);
        };

        const up = () => {
            stopAutoScroll();
            this.state.draggingIdx = null;
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
            window.removeEventListener("pointercancel", up);
            if (this.pendingSelection) {
                this.state.selection = this.pendingSelection;
                this.pendingSelection = null;
            }
            this.hideMagnifier();
            this.commitCurrentSelection(/*final*/ true);
            // Keep the band alive — user may want to keep adjusting.
            if (wrap) this.refreshDynamic(wrap);
            this.updateZoomBand();
        };

        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
        window.addEventListener("pointercancel", up);
    }

    private updateZoomBand(): void {
        if (!this._zoomActive) return;
        const { idx, centerBucket, entryMacroRatio, el } = this._zoomActive;
        const buckets = this.state.buckets;
        const N = buckets.length;
        const cur = this.state.selection[idx];

        // Cell layout is FROZEN at zoom-entry. Cells stay stationary so the
        // user can see the thumb slide through them while dragging. Cells
        // anchored at `centerBucket` (zoom-entry value) and laid out around
        // `entryMacroRatio` with asymmetric spacing.
        const SPAN_HALF = 15;
        const spacingLeft  = SPAN_HALF > 0 ? entryMacroRatio        / SPAN_HALF : 0;
        const spacingRight = SPAN_HALF > 0 ? (1 - entryMacroRatio)  / SPAN_HALF : 0;
        const cellPos = (offset: number): number => {
            if (offset === 0) return entryMacroRatio;
            return offset > 0
                ? entryMacroRatio + offset * spacingRight
                : entryMacroRatio + offset * spacingLeft;
        };

        const ticks = el.querySelectorAll(".ds-zb-tick") as NodeListOf<HTMLElement>;
        ticks.forEach((t, i) => {
            const offset = i - SPAN_HALF;
            const bIdx = centerBucket + offset;
            if (bIdx >= 0 && bIdx < N) {
                t.style.left = `${clamp01(cellPos(offset)) * 100}%`;
                t.textContent = buckets[bIdx].shortLabel;
                t.classList.toggle("active", bIdx === cur);
                t.style.visibility = "visible";
            } else {
                t.style.visibility = "hidden";
                t.textContent = "";
            }
        });

        // Thumb position uses the SAME formula but with the live `cur`, so it
        // visibly slides through the frozen cells as the user drags.
        const liveOffset = cur - centerBucket;
        const localRatio = clamp01(cellPos(liveOffset));

        const zthumb = el.querySelector(".ds-zb-thumb") as HTMLElement | null;
        const zfill = el.querySelector(".ds-zb-fill") as HTMLElement | null;
        if (zthumb) zthumb.style.left = `${localRatio * 100}%`;
        if (zfill) {
            // Mini-fill from zoom-entry position to current thumb — visualises drag delta.
            const left = Math.min(entryMacroRatio, localRatio);
            const right = Math.max(entryMacroRatio, localRatio);
            zfill.style.left = `${left * 100}%`;
            zfill.style.width = `${(right - left) * 100}%`;
        }
    }

    private exitZoomMode(): void {
        if (!this._zoomActive) return;
        const el = this._zoomActive.el;
        this._zoomActive = null;
        el.classList.remove("visible");
        setTimeout(() => el.remove(), 220);
    }

    private onThumbKey(idx: number, e: KeyboardEvent): void {
        let delta = 0;
        if (e.key === "ArrowLeft" || e.key === "ArrowDown") delta = -1;
        else if (e.key === "ArrowRight" || e.key === "ArrowUp") delta = 1;
        if (delta && e.shiftKey) delta *= 7;

        if (delta) {
            e.preventDefault();
            const last = Math.max(0, this.state.buckets.length - 1);
            const target = Math.max(0, Math.min(last, this.state.selection[idx] + delta));
            this.updateSel(target, idx as 0 | 1);
            this.syncActivePreset();
            this.commitCurrentSelection(/*final*/ true);
            this.render();
            return;
        }
        if (e.key === "Home" || e.key === "End") {
            e.preventDefault();
            const target = e.key === "Home" ? 0 : this.state.buckets.length - 1;
            this.updateSel(target, idx as 0 | 1);
            this.commitCurrentSelection(/*final*/ true);
            this.render();
        }
    }

    private commitCurrentSelection(final: boolean): void {
        const col = this.state.parse.column;
        if (!col || this.state.buckets.length === 0) return;

        const [a, b] = this.state.selection;
        const start = this.state.buckets[a].start;
        const end   = this.state.buckets[b].end;

        const key = `${start.getTime()}|${end.getTime()}|${final ? 1 : 0}`;
        if (key === this.lastAppliedKey) return;
        if (!final && this.settings.behavior.applyOnRelease.value) return;

        this.lastAppliedKey = key;
        this._lastCommittedRange = [start, end];
        const filter = buildDateRangeFilter(col as DateColumnInfo, start, end);
        applyFilter(this.host, filter);
    }

    /** Remove any persisted filter from this visual. Idempotent — guarded
     *  by `lastAppliedKey === "cleared"` so it doesn't fire on every update
     *  cycle, only the first time we transition into the cleared state. */
    private clearAppliedFilter(): void {
        if (this.lastAppliedKey === "cleared") return;
        this.lastAppliedKey = "cleared";
        this._lastCommittedRange = null;
        applyFilter(this.host, null);
    }

    /** Apply a filter for an arbitrary date range — used in out-of-scope
     *  mode so other visuals (which may have a wider date model) still
     *  receive the user's intended range, even though our own bound data
     *  doesn't cover it. Idempotent on the same range. */
    private commitFilterForRange(start: Date, end: Date): void {
        const col = this.state.parse.column;
        if (!col) return;
        const key = `${start.getTime()}|${end.getTime()}|outside`;
        if (key === this.lastAppliedKey) return;
        this.lastAppliedKey = key;
        this._lastCommittedRange = [start, end];
        const filter = buildDateRangeFilter(col as DateColumnInfo, start, end);
        applyFilter(this.host, filter);
    }

    // ─── Helpers ────────────────────────────────────────────────────────────

    private positionFillAndThumbs(wrap: HTMLElement): void {
        const fill = wrap.querySelector(".ds-fill") as HTMLElement | null;
        const thumbs = wrap.querySelectorAll(".ds-thumb") as NodeListOf<HTMLElement>;
        if (!fill) return;
        const [a, b] = this.state.selection;
        const lcr = this._lastCommittedRange;

        // Sub-bucket precision: use committed date positions when available so
        // fill and thumbs reflect the actual filtered period, not bucket boundaries.
        const lo = lcr ? this.ratioFromDate(lcr[0]) : this.ratioFromBucketIdx(a);
        const hi = lcr ? this.ratioFromDate(lcr[1]) : this.ratioFromBucketIdx(b);

        // Position fill + thumbs against the INNER track area (the
        // `_trackPad` padding inside .ds-track-wrap, set per render to keep
        // the thumb fully visible at any scale) so a thumb at ratio=0 or 1
        // sits exactly on the first/last tick — and never gets clipped at
        // the edges. Matches the geometry the ticks and axis labels use.
        const pad = this._trackPad;
        const ratioToCss = (r: number): string => `calc(${pad}px + (100% - ${pad * 2}px) * ${r})`;
        fill.style.left  = ratioToCss(lo);
        fill.style.width = `calc((100% - ${pad * 2}px) * ${hi - lo})`;

        thumbs.forEach((t) => {
            const idx = Number(t.dataset.idx);
            const ratio = idx === 0 ? lo : hi;
            const bIdx = this.state.selection[idx];
            t.style.left = ratioToCss(ratio);
            t.setAttribute("aria-valuenow", String(bIdx));
            const label = lcr
                ? this.formatDayDate(idx === 0 ? lcr[0] : lcr[1])
                : this.bucketLabel(this.state.buckets[bIdx], "long");
            t.setAttribute("aria-valuetext", label);
            const tip = t.querySelector(".ds-tip") as HTMLElement | null;
            if (tip) tip.textContent = label;
        });

        // Magnifier lives in .ds-shell now; reposition whenever thumbs move.
        this.repositionMagnifier();
    }

    private refreshDynamic(wrap: HTMLElement): void {
        this.positionFillAndThumbs(wrap);
        this.refreshBars(wrap);
        // Sync the out-of-scope class on the track wrap. Without this, the
        // thumbs / fill keep the dimmed "blended into track" styling after
        // a drag or click clears the outside state, because the patch path
        // doesn't rebuild the wrap element.
        wrap.classList.toggle("invalid-preset", this._outOfScope?.kind === "outside");
        // Same for the readout — flipping classes drives the message vs.
        // the date-display branch in the existing CSS.
        const ro = this.root.querySelector(".ds-readout") as HTMLElement | null;
        if (ro) {
            ro.classList.toggle("ds-readout-invalid", this._outOfScope?.kind === "outside");
            ro.classList.toggle("ds-readout-warn",    this._outOfScope?.kind === "partial");
        }

        // Custom Label caption tracks the current selection — patch in place
        // so it updates on every drag/click without a full DOM rebuild.
        const cap = this.root.querySelector(".ds-custom-label") as HTMLElement | null;
        if (cap) {
            const text = this.computeCustomLabelText();
            cap.textContent = text;
            cap.style.display = text ? "" : "none";
        }

        const readout = this.root.querySelector(".ds-readout") as HTMLElement | null;
        if (readout) {
            // Don't rebuild the readout DOM while a date input is focused —
            // we'd destroy the user's caret. Patch values in place instead.
            const focused = document.activeElement as HTMLElement | null;
            const editingInput = focused?.classList.contains("ds-readout-input")
                ? (focused as HTMLInputElement) : null;

            if (editingInput) {
                const inputs = readout.querySelectorAll(".ds-readout-input") as NodeListOf<HTMLInputElement>;
                inputs.forEach((inp) => {
                    if (inp === editingInput) return;
                    const tIdx = Number(inp.dataset.thumbIdx) as 0 | 1;
                    const val = this.bucketLabel(this.state.buckets[this.state.selection[tIdx]], "long");
                    inp.value = val;
                    inp.size = Math.max(8, val.length);
                });
                const spanEl = readout.querySelector(".ds-readout-span") as HTMLElement | null;
                if (spanEl) spanEl.textContent = `· ${this.spanLabel()}`;
            } else {
                this.fillReadout(readout);
            }
        }

        const chips = this.root.querySelectorAll(".ds-chip") as NodeListOf<HTMLElement>;
        const labelToId = new Map<string, string>(this.activePresets().map(p => [p.label, p.id]));
        chips.forEach((c) => {
            const id = labelToId.get(c.textContent || "");
            const isActive = id != null && this.state.activePreset === id;
            c.classList.toggle("active", isActive);
            c.setAttribute("aria-pressed", isActive ? "true" : "false");
        });
    }

    private activePresets(): PresetDef[] {
        const s = this.settings.presets;
        return PRESETS.filter(p => (s as unknown as Record<string, { value?: boolean }>)[p.settingName]?.value === true);
    }

    /**
     * Compute the Custom Label caption. Walks per-day labels for the
     * current selection range:
     *   • All days return the same string  → display that one value
     *     (covers properly-aggregated DAX measures and same-value columns).
     *   • Multiple distinct values         → display "first - last"
     *     (covers per-day calculated columns like a week-name column).
     * Fallback to `parse.customLabel` (first non-blank) when no per-day map.
     */
    private computeCustomLabelText(): string {
        const parse = this.state.parse;
        const fallback = parse.customLabel?.trim() ?? "";
        const map = parse.customLabelByDay;
        if (!map || map.size === 0) return fallback;
        const buckets = this.state.buckets;
        const sel = this.state.selection;
        if (buckets.length === 0) return fallback;
        const startD = buckets[sel[0]]?.start;
        const endD   = buckets[sel[1]]?.end;
        if (!startD || !endD) return fallback;
        let firstLabel: string | undefined;
        let lastLabel:  string | undefined;
        const seen = new Set<string>();
        const cur = new Date(startD.getFullYear(), startD.getMonth(), startD.getDate(), 12);
        const endMs = endD.getTime();
        let iter = 0;
        while (cur.getTime() <= endMs && iter < 400) {
            const lbl = map.get(dayKey(cur));
            if (lbl) {
                if (firstLabel === undefined) firstLabel = lbl;
                lastLabel = lbl;
                seen.add(lbl);
            }
            cur.setDate(cur.getDate() + 1);
            iter++;
        }
        if (!firstLabel) return fallback;
        if (seen.size === 1) return firstLabel;
        return `${firstLabel} - ${lastLabel}`;
    }

    private detectActivePreset(): string | null {
        const cur = this.state.selection;
        const minMs = this.state.parse.minDate.getTime();
        const maxMs = this.state.parse.maxDate.getTime();
        for (const p of this.activePresets()) {
            const natural = p.range(this.referenceToday(), this.weekStartSetting());
            // Skip presets whose natural range extends outside the data window.
            // After clamping, these produce the same bucket span as the full
            // data range — which causes false positives (e.g. "This Year"
            // lighting up after "Reset to full range" when data only runs to May).
            // Explicitly-clicked presets are protected by the presetMatchesSelection
            // early-return in syncActivePreset, so they remain unaffected.
            if (natural[0].getTime() < minMs || natural[1].getTime() > maxMs) continue;
            const r = this.resolvePresetRange(p);
            const sel = this.datesToSelection(r);
            if (sel[0] === cur[0] && sel[1] === cur[1]) return p.id;
        }
        return null;
    }

    /**
     * Re-detect the active preset from the current selection. If the active
     * preset CHANGES (becomes a different preset, or null), clear the
     * pre-preset memory — the saved range no longer relates to the new
     * state. If the same preset is still active (e.g. update() round-trip
     * after applyJsonFilter), the memory is preserved so deactivation can
     * still revert to it.
     */
    private syncActivePreset(): void {
        // Prefer the previously-set activePreset if it STILL maps to the
        // current selection. At coarse granularities (Month / Quarter /
        // Year) several presets collapse to the same bucket selection
        // (e.g. MTD and "This Month" both = the current month bucket), and
        // detectActivePreset would otherwise always return the first one
        // in the PRESETS array — which is "This X" — silently overwriting
        // an explicit MTD / QTD / YTD / Last-7-Days click.
        const previous = this.state.activePreset;
        if (previous && this.presetMatchesSelection(previous)) {
            return;
        }
        // Don't auto-detect in neutral state (no active filter, no previous preset).
        // The full-range selection [0, N-1] can coincidentally match YTD (or other
        // presets) when data starts Jan 1 and today equals data max — producing a
        // false-positive highlight on the preset chip.
        const hasActiveFilter = !!(this.lastAppliedKey && this.lastAppliedKey !== "cleared");
        if (!hasActiveFilter && !previous) {
            if (this.state.activePreset !== null) {
                this._prePresetRange = null;
                this.state.activePreset = null;
            }
            return;
        }
        const next = this.detectActivePreset();
        if (next !== this.state.activePreset) {
            this._prePresetRange = null;
        }
        this.state.activePreset = next;
    }

    /** Does the named preset map to the current bucket selection? */
    private presetMatchesSelection(presetId: string): boolean {
        const def = this.activePresets().find(p => p.id === presetId);
        if (!def) return false;
        const r = this.resolvePresetRange(def);
        const sel = this.datesToSelection(r);
        const cur = this.state.selection;
        return sel[0] === cur[0] && sel[1] === cur[1];
    }

    private referenceToday(): Date {
        const mode = dd(this.settings.presets.anchorMode, "dataMax");
        if (mode === "dataMax" && this.state.parse.maxDate) return this.state.parse.maxDate;
        return toNoon(new Date());
    }

    private weekStartSetting(): WeekStart {
        // Data-bound override wins over the format-pane dropdown.
        const override = this.state.parse.weekStartOverride;
        if (override) return override;
        return (dd(this.settings.presets.weekStart, "mon") as WeekStart);
    }

    /**
     * Theme-aware colour resolver. ColorPickers default to "" (empty)
     * — the resolver returns the active theme-palette value when empty,
     * and the user's chosen colour the moment they pick anything in the
     * format pane. Switching theme is instant; customisations persist.
     */
    private color(category: keyof typeof THEME_PALETTES.dark, prop: string, fallback: string): string {
        const theme = dd(this.settings.container.theme, "dark") as ThemeName;
        // Transparent: background fills are always removed, even a colour picked
        // in another theme (parent §7.9); everything else follows the dark palette.
        if (theme === "transparent" && TRANSPARENT_FILLS.has(`${category}.${prop}`)) return "transparent";
        const card = (this.settings as unknown as Record<string, unknown>)[category];
        const picker = (card as Record<string, unknown> | undefined)?.[prop];
        const userValue = clr(picker, "");
        if (userValue) return userValue;

        return THEME_PALETTES[theme === "light" ? "light" : "dark"]?.[category]?.[prop] ?? fallback;
    }

    /** Effective granularity = session override (if set) ?? format-pane default. */
    private granularity(): Granularity {
        const fp = (dd(this.settings.behavior.granularity, "day") as Granularity);
        return this._sessionState.granularity ?? fp;
    }

    /** Track zoom factor (1, 2, 3, or 5). Wider track = more px per bucket. */
    private trackZoom(): number {
        const v = parseInt(dd(this.settings.behavior.trackZoom, "1"), 10);
        return [1, 2, 3, 5].includes(v) ? v : 1;
    }

    /** Magnifier cell count, clamped to [3, 10]. Default 5. */
    private magCellCount(): number {
        const n = num(this.settings.tooltip.cellCount, 5);
        return Math.max(3, Math.min(10, Math.round(n)));
    }

    /**
     * The magnifier hover-scrub is only worth activating when buckets are
     * tightly packed on the macro track — otherwise the user already has
     * plenty of pixels per bucket for a precise macro drag and the scrub
     * is redundant. Threshold: ~20 px / bucket.
     *
     * Granularity-agnostic: a year of days (365 buckets in ~1500 px ≈ 4 px
     * each) → scrub on. 12 months in 1500 px (~135 px each) → scrub off.
     * 10000 months smashed into 1500 px (~0.15 px each) → very on.
     */
    private isScrubBeneficial(): boolean {
        const N = this.state.buckets.length;
        if (N < 2) return false;
        const wrap = this.root.querySelector(".ds-track-wrap") as HTMLElement | null;
        if (!wrap) return false;
        const innerWidth = wrap.getBoundingClientRect().width - this._trackPad * 2;
        if (innerWidth <= 0) return false;
        const pxPerBucket = innerWidth / (N - 1);
        return pxPerBucket < 20;
    }

    /** Effective selection mode = session override (if set) ?? format-pane default. */
    private selectionMode(): SelectionMode {
        const fp = (dd(this.settings.behavior.selectionMode, "range") as SelectionMode);
        return this._sessionState.selectionMode ?? fp;
    }

    /**
     * Toggle the selection mode at runtime via the in-visual control.
     * Switching to single normalises the selection to one bucket (the lo
     * end). Switching to range keeps the single bucket as a 0-day "range"
     * which the user can then expand by dragging.
     */
    private applySelectionMode(mode: SelectionMode): void {
        this._sessionState.selectionMode = mode;

        // Detect "neutral" (no real selection / no filter) BEFORE mutating
        // any state. Captures the case where the user has not actively
        // chosen anything: no preset, no default, no out-of-scope, and no
        // persisted filter. In that case mode-switching must NOT fabricate
        // a selection — single mode shows a thumb at the start, range mode
        // restores the full range, neither commits a filter.
        const noActiveFilter = !this.lastAppliedKey || this.lastAppliedKey === "cleared";
        const isNeutral = noActiveFilter
            && !this.state.activePreset
            && this._outOfScope == null
            && !this.state.parse.defaultRange
            && this.state.parse.defaultBindingActive !== true;

        if (mode === "single") {
            // Outside-scope: don't synthesize a real selection. The red
            // message + outside filter stay in place; only the visual
            // collapses to a single placeholder thumb.
            if (this._outOfScope?.kind === "outside") {
                this.state.selection = [0, 0];
                this.render();
                return;
            }

            if (isNeutral) {
                this.state.selection = [0, 0];
                this.clearAppliedFilter();
                this.render();
                return;
            }

            // Real selection exists → collapse to the first thumb's bucket.
            const lo = this.state.selection[0];
            this.state.selection = [lo, lo];
            this.syncActivePreset();
        } else {
            // Range mode.
            if (this._outOfScope?.kind === "outside") {
                this.render();
                return;
            }

            // Coming back from single-mode-neutral: restore the full
            // range so the visual reads as "no selection" again, no
            // filter committed. Otherwise, the [0, 0] placeholder we
            // set in single mode would commit as a real filter on bucket 0.
            if (isNeutral) {
                const N = this.state.buckets.length;
                this.state.selection = [0, Math.max(0, N - 1)];
                this.clearAppliedFilter();
                this.render();
                return;
            }
            // Otherwise keep state.selection as-is — a single bucket from
            // single mode stays a degenerate range the user can drag to
            // expand.
        }

        // Real selection → force fresh commit for live propagation.
        this.lastAppliedKey = "";
        this.commitCurrentSelection(/*final*/ true);
        this.render();
    }

    /**
     * Show a transient slide-from-top toast pinned to the top of the visual.
     * Used by the chip handler when the user clicks a multi-day preset while
     * in single-value mode (the visual auto-promotes to range, this banner
     * confirms why the mode just changed). Successive calls replace the
     * existing toast — they don't stack.
     *
     * Toast is appended to `this.root` AFTER the calling render() completes,
     * so it lives outside the next-render replaceChildren() wipe for its
     * full visible lifetime (~2.4s + 360 ms exit anim).
     */
    private showToast(text: string): void {
        const existing = this.root.querySelector(".ds-toast");
        if (existing) existing.remove();
        if (this._toastTimer != null) {
            window.clearTimeout(this._toastTimer);
            this._toastTimer = null;
        }

        const toast = document.createElement("div");
        toast.className = "ds-toast";
        toast.textContent = text;
        toast.setAttribute("role", "status");
        toast.setAttribute("aria-live", "polite");
        this.root.appendChild(toast);

        // P16 — double rAF so the browser paints the off-screen "from"
        // state before the .visible transition kicks in.
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                toast.classList.add("visible");
            });
        });

        this._toastTimer = window.setTimeout(() => {
            toast.classList.remove("visible");
            // Match the CSS exit-transition duration so the element is
            // removed only after the slide-out finishes (P17).
            window.setTimeout(() => toast.remove(), 360);
            this._toastTimer = null;
        }, 2400);
    }

    /**
     * Centralised selection update for any handler that moves a thumb. In
     * single mode, both indices are forced to the new bucket so the filter
     * resolves to a single-bucket date range. In range mode, the existing
     * normalise + swap logic applies.
     *
     * Returns the (possibly swapped) thumb index for the caller to track.
     */
    private updateSel(bIdx: number, idx: 0 | 1): 0 | 1 {
        // Any user-driven selection change exits the out-of-scope display.
        this._outOfScope = null;
        if (this.selectionMode() === "single") {
            this.state.selection = [bIdx, bIdx];
            return idx;
        }
        const cur = this.state.selection;
        const next: [number, number] = [cur[0], cur[1]];
        next[idx] = bIdx;
        let nextIdx: 0 | 1 = idx;
        if (next[0] > next[1]) {
            const t = next[0]; next[0] = next[1]; next[1] = t;
            nextIdx = idx === 0 ? 1 : 0;
        }
        this.state.selection = next;
        return nextIdx;
    }

    /** Granularity ranking (higher = finer). Used to detect drill direction. */
    private static GRAN_ORDER: Record<Granularity, number> = {
        year: 0, quarter: 1, month: 2, week: 3, day: 4
    };

    /** True if a drill range is currently constraining the bucket bounds. */
    private isDrilled(): boolean {
        return this._sessionState.drillStart != null && this._sessionState.drillEnd != null;
    }

    /**
     * Effective [min, max] for bucket generation. If a drill is active and
     * its range is contained in the slicer's allowed range, return the drill
     * range; otherwise the full range.
     */
    private effectiveBucketBounds(fullMin: Date, fullMax: Date): [Date, Date] {
        if (!this.isDrilled()) return [fullMin, fullMax];
        const ds = this._sessionState.drillStart!;
        const de = this._sessionState.drillEnd!;
        const lo = new Date(Math.max(ds, fullMin.getTime()));
        const hi = new Date(Math.min(de, fullMax.getTime()));
        if (lo.getTime() >= hi.getTime()) {
            // Drill fully outside the data — fall back to full range.
            return [fullMin, fullMax];
        }
        return [toNoon(lo), toNoon(hi)];
    }

    /**
     * Apply a granularity override from the in-visual control. Drill-down:
     * when the user picks a FINER granularity, the current selection's
     * date range becomes a drill bound, so the slicer shows only buckets
     * within that period (e.g. Year=2026 → Month → only the 12 months of
     * 2026 are shown). Going coarser keeps any existing drill until the
     * user clicks Reset / Expand.
     */
    private applyGranularity(gran: Granularity): void {
        const oldGran = this.granularity();
        const goingFiner = Visual.GRAN_ORDER[gran] > Visual.GRAN_ORDER[oldGran];

        const buckets = this.state.buckets;
        const sel = this.state.selection;
        // Bucket boundaries — used for drill bounds so going finer shows
        // the full scope of the visually-selected period (e.g. "January"
        // drills into all 31 days, not just the filtered 15).
        const bucketStart = buckets[sel[0]]?.start ?? this.state.parse.minDate;
        const bucketEnd   = buckets[sel[1]]?.end   ?? this.state.parse.maxDate;
        // Precise filter dates — used for selection mapping so the chosen
        // date range doesn't inflate to bucket boundaries on every
        // granularity round-trip (e.g. 15-day default stays 15 days).
        const oldStart = this._lastCommittedRange?.[0] ?? bucketStart;
        const oldEnd   = this._lastCommittedRange?.[1] ?? bucketEnd;

        // Detect "neutral" BEFORE we mutate lastAppliedKey — same predicate
        // as applySelectionMode so the no-selection state is preserved
        // identically at every granularity.
        const noActiveFilter = !this.lastAppliedKey || this.lastAppliedKey === "cleared";
        const isNeutral = noActiveFilter
            && !this.state.activePreset
            && this._outOfScope == null
            && !this.state.parse.defaultRange
            && this.state.parse.defaultBindingActive !== true;

        if (goingFiner) {
            this._sessionState.drillStart = bucketStart.getTime();
            this._sessionState.drillEnd   = bucketEnd.getTime();
        }
        this._sessionState.granularity = gran;

        const ws = this.weekStartSetting();
        const [bMin, bMax] = this.effectiveBucketBounds(this.state.parse.minDate, this.state.parse.maxDate);
        const fresh = buildBuckets(bMin, bMax, gran, ws);
        if (fresh.length > 0) this.state.buckets = fresh;

        // Out-of-scope: rebuild buckets only, keep the outside state and
        // the natural-range filter. Don't translate the placeholder
        // selection through commit — would override the outside filter.
        if (this._outOfScope?.kind === "outside") {
            this.state.selection = [0, Math.max(0, fresh.length - 1)];
            this.render();
            return;
        }

        this.state.selection = this.datesToSelection([oldStart, oldEnd]);
        this.syncActivePreset();

        // Neutral: stay deselected — full range at the new granularity, no
        // commit. Without this, a granularity change would commit the full
        // range as a real filter and "create" a selection.
        if (isNeutral) {
            this.state.selection = [0, Math.max(0, fresh.length - 1)];
            this.clearAppliedFilter();
            this.render();
            return;
        }

        // Don't re-commit on a granularity switch — the existing filter
        // stays in PBI at its original precision. datesToSelection above
        // already remapped the selection indices to the new buckets for
        // correct display. Committing here would inflate the stored filter
        // to the new bucket boundaries and permanently widen the selection
        // on every round-trip (e.g. 15-day default → switch to Month →
        // commit Jan 1–31 → switch back → now 31 days selected).
        this.render();
    }

    /**
     * Reset button — clear drill, clear selection (back to full range).
     */
    /**
     * Deselect the active preset chip. Revert priority:
     *   1. Pre-preset selection (the range the user had immediately before
     *      clicking the chip).
     *   2. Default Selection data role's range, if bound.
     *   3. Full track range.
     *
     * Explicitly clears `activePreset` (does NOT re-run syncActivePreset).
     * Clicking an active chip is an explicit "deselect" — even if the
     * reverted selection coincidentally matches another preset's range
     * (e.g. data covers exactly one calendar year so the full range
     * matches "This Year"), no chip should auto-light up. The user can
     * click that other chip if they want it.
     */
    private deactivatePreset(): void {
        const wasOutside = this._outOfScope?.kind === "outside";
        this._outOfScope = null;
        // Explicit user action — force fresh commit.
        this.lastAppliedKey = "";
        const parse = this.state.parse;
        const hadPrePreset = this._prePresetRange != null;
        let range: [Date, Date];
        if (this._prePresetRange) {
            range = clampRange(this._prePresetRange, parse.minDate, parse.maxDate);
        } else if (parse.defaultRange) {
            range = clampRange(parse.defaultRange, parse.minDate, parse.maxDate);
        } else {
            range = [parse.minDate, parse.maxDate];
        }
        this._prePresetRange = null;
        this.state.selection = this.datesToSelection(range);
        // Explicit deselect — never auto-re-light a different chip.
        this.state.activePreset = null;
        // If we were exiting the outside state with no prior selection to
        // revert to, leave the filter cleared rather than committing the
        // full data range — keeps the slicer in its "no selection" state.
        if (wasOutside && !hadPrePreset && !parse.defaultRange) {
            this.clearAppliedFilter();
        } else {
            this.commitCurrentSelection(/*final*/ true);
        }
        this.render();
    }

    private resetSlicer(): void {
        delete this._sessionState.drillStart;
        delete this._sessionState.drillEnd;
        this._outOfScope = null;
        // Force re-commit even if the resulting range matches the
        // previously applied one — Reset is an explicit user request to
        // re-publish the filter, so the dedup guard must not silently
        // swallow it.
        this.lastAppliedKey = "";

        const parse = this.state.parse;
        const ws = this.weekStartSetting();
        const gran = this.granularity();
        const fresh = buildBuckets(parse.minDate, parse.maxDate, gran, ws);
        if (fresh.length === 0) return;
        this.state.buckets = fresh;

        // Reset priority chain:
        //   1. Default Selection field (if bound and resolves to a range)
        //   2. Default Selection field bound but produced no dates → outside
        //   3. Published filter — the persisted state captured on first
        //      render this session (lets users get back to whatever the
        //      author shipped: a preset, a custom range, anything)
        //   4. Full data range
        if (parse.defaultRange) {
            const cls = this.classifyRange(parse.defaultRange);
            if (cls.kind === "outside") {
                this._outOfScope = { kind: "outside", daysOut: cls.daysOut };
                this.state.selection = [0, fresh.length - 1];
                this.commitFilterForRange(parse.defaultRange[0], parse.defaultRange[1]);
                this.syncActivePreset();
                this.render();
                return;
            }
            if (cls.kind === "partial") {
                this._outOfScope = { kind: "partial", daysOut: cls.daysOut };
                this.state.selection = this.datesToSelection(cls.range);
                // Partial: commit the NATURAL range as filter so sibling
                // visuals see the user's full intended period (not just
                // the in-data overlap).
                this.commitFilterForRange(parse.defaultRange[0], parse.defaultRange[1]);
                this.syncActivePreset();
                this.render();
                return;
            }
            this.state.selection = this.datesToSelection(cls.range);
        } else if (parse.defaultBindingActive) {
            // Default field bound but produced no usable dates → outside.
            // Logically unsatisfiable filter built from data bounds — see
            // the matching block in update() for the rationale.
            this._outOfScope = { kind: "outside", daysOut: 0 };
            this.state.selection = [0, fresh.length - 1];
            const beyondMax = new Date(parse.maxDate.getTime() + 86400000);
            const beforeMin = new Date(parse.minDate.getTime() - 86400000);
            this.commitFilterForRange(beyondMax, beforeMin);
            this.syncActivePreset();
            this.render();
            return;
        } else if (this._sessionState.publishedFilter) {
            // No default bound — fall back to the published filter.
            const [startMs, endMs] = this._sessionState.publishedFilter;
            const published: [Date, Date] = [new Date(startMs), new Date(endMs)];
            const cls = this.classifyRange(published);
            if (cls.kind === "outside") {
                this._outOfScope = { kind: "outside", daysOut: cls.daysOut };
                this.state.selection = [0, fresh.length - 1];
                this.commitFilterForRange(published[0], published[1]);
                this.syncActivePreset();
                this.render();
                return;
            }
            if (cls.kind === "partial") {
                this._outOfScope = { kind: "partial", daysOut: cls.daysOut };
                this.state.selection = this.datesToSelection(cls.range);
                this.commitFilterForRange(published[0], published[1]);
                this.syncActivePreset();
                this.render();
                return;
            }
            this.state.selection = this.datesToSelection(cls.range);
        } else {
            this.state.selection = [0, fresh.length - 1];
        }
        this.syncActivePreset();
        this.commitCurrentSelection(/*final*/ true);
        this.render();
    }

    /** "Reset to all" — bypass the default-selection / published-filter
     *  priority chain and go straight to the full data range. */
    private resetToAll(): void {
        delete this._sessionState.drillStart;
        delete this._sessionState.drillEnd;
        this._outOfScope = null;
        this.lastAppliedKey = "";

        const parse = this.state.parse;
        const ws = this.weekStartSetting();
        const gran = this.granularity();
        const fresh = buildBuckets(parse.minDate, parse.maxDate, gran, ws);
        if (fresh.length === 0) return;
        this.state.buckets = fresh;
        this.state.selection = [0, fresh.length - 1];
        this.state.activePreset = null;
        this._prePresetRange = null;
        this.commitCurrentSelection(/*final*/ true);
        this.render();
    }

    /** Right-click popup on the Reset button.
     *  Two items: "Reset to default" (same as left-click) and
     *  "Reset to all" (full data range, skips priority chain). */
    private showResetMenu(anchor: HTMLElement): void {
        // Dismiss any existing menu first.
        this.root.querySelector(".ds-reset-menu")?.remove();

        const menu = document.createElement("div");
        menu.className = "ds-reset-menu";

        const makeItem = (label: string, action: () => void): HTMLElement => {
            const item = document.createElement("button");
            item.type = "button";
            item.className = "ds-reset-menu-item";
            item.textContent = label;
            item.addEventListener("click", (e) => {
                e.stopPropagation();
                menu.remove();
                action();
            });
            return item;
        };

        menu.appendChild(makeItem("Reset to default", () => {
            this.resetSlicer();
            this.showToast("Reset to default");
        }));
        menu.appendChild(makeItem("Reset to all", () => {
            this.resetToAll();
            this.showToast("Reset to full range");
        }));
        this.root.appendChild(menu);

        // Position below the anchor button.
        const aRect = anchor.getBoundingClientRect();
        const rRect = this.root.getBoundingClientRect();
        menu.style.left = (aRect.left - rRect.left) + "px";
        menu.style.top  = (aRect.bottom - rRect.top + 4) + "px";

        // Slide in (P16 double-rAF pattern).
        requestAnimationFrame(() => requestAnimationFrame(() => menu.classList.add("visible")));

        // Dismiss on outside click or Escape.
        const dismiss = (ev: MouseEvent | KeyboardEvent) => {
            if (ev instanceof KeyboardEvent && (ev as KeyboardEvent).key !== "Escape") return;
            menu.remove();
            document.removeEventListener("click",   dismiss as EventListener, true);
            document.removeEventListener("keydown", dismiss as EventListener, true);
        };
        // Defer so this event (contextmenu→click pair) doesn't immediately dismiss.
        setTimeout(() => {
            document.addEventListener("click",   dismiss as EventListener, true);
            document.addEventListener("keydown", dismiss as EventListener, true);
        }, 0);
    }

    /**
     * Expand button — clear drill, KEEP the user's current selection. The
     * slicer expands back to the full data range while the chosen period
     * remains highlighted/filtered.
     */
    private expandSlicer(): void {
        if (this.state.buckets.length === 0) return;
        const sel = this.state.selection;
        const startD = this.state.buckets[sel[0]].start;
        const endD   = this.state.buckets[sel[1]].end;

        // Detect "neutral" BEFORE mutating any state (mirrors mode-switch
        // and granularity logic so behavior is consistent across handlers).
        const noActiveFilter = !this.lastAppliedKey || this.lastAppliedKey === "cleared";
        const isNeutral = noActiveFilter
            && !this.state.activePreset
            && this._outOfScope == null
            && !this.state.parse.defaultRange
            && this.state.parse.defaultBindingActive !== true;

        delete this._sessionState.drillStart;
        delete this._sessionState.drillEnd;

        const parse = this.state.parse;
        const ws = this.weekStartSetting();
        const gran = this.granularity();
        const fresh = buildBuckets(parse.minDate, parse.maxDate, gran, ws);
        if (fresh.length === 0) return;
        this.state.buckets = fresh;

        // Out-of-scope: just rebuild buckets, keep the outside filter.
        if (this._outOfScope?.kind === "outside") {
            this.state.selection = [0, Math.max(0, fresh.length - 1)];
            this.render();
            return;
        }

        // Neutral: full range at new bounds, no commit.
        if (isNeutral) {
            this.state.selection = [0, Math.max(0, fresh.length - 1)];
            this.clearAppliedFilter();
            this.render();
            return;
        }

        // Explicit user action with a real selection — force fresh commit.
        this.lastAppliedKey = "";
        this.state.selection = this.datesToSelection([startD, endD]);
        this.syncActivePreset();
        this.commitCurrentSelection(/*final*/ true);
        this.render();
    }

    private currentBucket(thumbIdx: number): Bucket {
        return this.state.buckets[this.state.selection[thumbIdx]];
    }

    private bucketFromRatio(ratio: number): number {
        const N = this.state.buckets.length;
        if (N <= 1) return 0;
        const idx = Math.round(ratio * (N - 1));
        return Math.max(0, Math.min(N - 1, idx));
    }

    private ratioFromBucketIdx(idx: number): number {
        const N = this.state.buckets.length;
        if (N <= 1) return 0;
        return clamp01(idx / (N - 1));
    }

    /** When _lastCommittedRange is set, compute how much of bucket[idx]
     *  overlaps the committed range as [lo, hi] fractions (0..1 within the
     *  bucket). Returns null when the bucket should be fully lit or not lit
     *  at all — caller uses the existing lit/dim class in that case. */
    private barPartialRange(bucketIdx: number): { lo: number; hi: number } | null {
        const lcr = this._lastCommittedRange;
        if (!lcr) return null;
        const bucket = this.state.buckets[bucketIdx];
        if (!bucket) return null;
        const bStart = bucket.start.getTime();
        const bEnd   = bucket.end.getTime();
        const span   = bEnd - bStart;
        if (span <= 0) return null;
        const overlapLo = Math.max(lcr[0].getTime(), bStart);
        const overlapHi = Math.min(lcr[1].getTime(), bEnd);
        if (overlapLo >= overlapHi) return null;
        const lo = (overlapLo - bStart) / span;
        const hi = (overlapHi - bStart) / span;
        // Fully lit — no gradient needed
        if (lo < 0.005 && hi > 0.995) return null;
        return { lo, hi };
    }

    /** Convert an exact Date to a [0,1] position across the full timeline
     *  (first bucket start → last bucket end). Gives sub-bucket precision. */
    private ratioFromDate(date: Date): number {
        const buckets = this.state.buckets;
        const N = buckets.length;
        if (N === 0) return 0;
        const first = buckets[0].start.getTime();
        const last  = buckets[N - 1].end.getTime();
        if (last <= first) return 0;
        return clamp01((date.getTime() - first) / (last - first));
    }

    private datesToSelection(range: [Date, Date]): [number, number] {
        const lo = bucketIndexContaining(this.state.buckets, range[0]);
        const hi = bucketIndexContaining(this.state.buckets, range[1]);
        return lo <= hi ? [lo, hi] : [hi, lo];
    }

    private clampSelection(sel: [number, number]): [number, number] {
        const N = this.state.buckets.length;
        const last = Math.max(0, N - 1);
        const a = Math.max(0, Math.min(last, sel[0]));
        const b = Math.max(0, Math.min(last, sel[1]));
        return a <= b ? [a, b] : [b, a];
    }

    private normalizeSelection(sel: [number, number]): void {
        if (sel[0] > sel[1]) { const t = sel[0]; sel[0] = sel[1]; sel[1] = t; }
    }

    private bucketLabel(b: Bucket, kind: "short" | "long"): string {
        const fmt = dd(this.settings.readout.dateFormat, "auto");
        const gran = this.granularity();

        // For day granularity, honour the date-format setting.
        if (gran === "day") {
            const d = b.start;
            const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
            const M = months[d.getMonth()];
            const day = String(d.getDate()).padStart(2, "0");
            const Y = d.getFullYear();
            if (fmt === "iso")       return `${Y}-${String(d.getMonth() + 1).padStart(2, "0")}-${day}`;
            if (fmt === "shortDate") return `${M} ${day}`;
            if (fmt === "longDate")  return `${M} ${day}, ${Y}`;
            // Auto: honour the bound column's format string when the model
            // declares one (e.g. `yyyy-MM-dd`, `MMM d, yyyy`, locale-specific
            // formats from non-en-US datasets). Falls through to the legacy
            // hard-coded English month names if no format is set.
            const colFormat = this.state.parse.dateFormat;
            if (colFormat) {
                const formatter = this.getDateFormatter(colFormat);
                if (formatter) {
                    try { return formatter.format(d); } catch { /* fall through */ }
                }
            }
            const ty = (new Date()).getFullYear();
            return Y === ty ? `${M} ${day}` : `${M} ${day}, ${Y}`;
        }

        return kind === "short" ? b.shortLabel : b.longLabel;
    }

    /** Format a Date at day precision, honouring the readout.dateFormat setting.
     *  Used when _lastCommittedRange has day-level granularity but the current
     *  granularity is coarser (e.g. Year). */
    private formatDayDate(date: Date): string {
        const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
        const fmt = dd(this.settings.readout.dateFormat, "auto");
        const M   = months[date.getMonth()];
        const day = String(date.getDate()).padStart(2, "0");
        const Y   = date.getFullYear();
        if (fmt === "iso")       return `${Y}-${String(date.getMonth() + 1).padStart(2, "0")}-${day}`;
        if (fmt === "shortDate") return `${M} ${day}`;
        if (fmt === "longDate")  return `${M} ${day}, ${Y}`;
        // Auto: try the bound column's format string only when it includes a day
        // specifier ('d'). A format like "MMMM yyyy" has no day component and would
        // produce "March 2026" for both endpoints — appearing as a single value.
        const colFormat = this.state.parse.dateFormat;
        if (colFormat && colFormat.includes("d")) {
            const formatter = this.getDateFormatter(colFormat);
            if (formatter) {
                try { return formatter.format(date); } catch { /* fall through */ }
            }
        }
        const ty = (new Date()).getFullYear();
        return Y === ty ? `${M} ${day}` : `${M} ${day}, ${Y}`;
    }

    /** Return a value-formatter for the given format string, cached so we
     *  don't rebuild it for every label call. */
    private getDateFormatter(format: string): { format(v: unknown): string } | null {
        if (this._dateFormatter.format === format && this._dateFormatter.fmt) {
            return this._dateFormatter.fmt;
        }
        try {
            const fmt = valueFormatter.create({ format });
            this._dateFormatter = { format, fmt };
            return fmt;
        } catch {
            this._dateFormatter = { format, fmt: null };
            return null;
        }
    }

    private spanLabel(): string {
        // Sub-bucket precision: when a committed range exists, show the actual
        // day count instead of the bucket count at the current granularity.
        const lcr = this._lastCommittedRange;
        if (lcr) {
            const days = Math.round(Math.abs(lcr[1].getTime() - lcr[0].getTime()) / 86400000) + 1;
            return `${days}D`;
        }
        const [a, b] = this.state.selection;
        const span = b - a + 1;
        const gran = this.granularity();
        const suffix: Record<Granularity, [string, string]> = {
            day:     ["D",  "D"],
            week:    ["W",  "W"],
            month:   ["MO", "MO"],
            quarter: ["Q",  "Q"],
            year:    ["Y",  "Y"]
        };
        return `${span}${suffix[gran][0]}`;
    }

    private computeScopeLabel(): string {
        const buckets = this.state.buckets;
        if (buckets.length === 0) return "—";
        const lo = buckets[this.state.selection[0]];
        const hi = buckets[this.state.selection[1]];
        const months = ["JANUARY","FEBRUARY","MARCH","APRIL","MAY","JUNE","JULY","AUGUST","SEPTEMBER","OCTOBER","NOVEMBER","DECEMBER"];
        const sameMonth = lo.start.getFullYear() === hi.end.getFullYear() && lo.start.getMonth() === hi.end.getMonth();
        const sameYear  = lo.start.getFullYear() === hi.end.getFullYear();
        if (sameMonth) return `${months[lo.start.getMonth()]} ${lo.start.getFullYear()}`;
        if (sameYear)  return String(lo.start.getFullYear());
        return `${lo.start.getFullYear()} – ${hi.end.getFullYear()}`;
    }
}

function clamp01(n: number): number {
    if (!isFinite(n)) return 0;
    if (n < 0) return 0;
    if (n > 1) return 1;
    return n;
}

function clr(picker: unknown, def: string): string {
    const v = (picker as { value?: { value?: string } | string } | undefined)?.value;
    if (typeof v === "string" && v.length > 0) return v;
    if (v && typeof v === "object" && typeof (v as { value?: string }).value === "string" && (v as { value?: string }).value!.length > 0) {
        return (v as { value: string }).value;
    }
    return def;
}

function num(picker: unknown, def: number): number {
    const v = (picker as { value?: number } | undefined)?.value;
    return typeof v === "number" && isFinite(v) ? v : def;
}

function dd(picker: unknown, def: string): string {
    const v = (picker as { value?: { value?: string } | string } | undefined)?.value;
    if (typeof v === "string") return v;
    if (v && typeof v === "object" && typeof (v as { value?: string }).value === "string") {
        return (v as { value: string }).value;
    }
    return def;
}
