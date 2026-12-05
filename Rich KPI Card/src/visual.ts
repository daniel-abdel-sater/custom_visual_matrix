"use strict";

import "core-js/stable";
import "./../style/visual.less";

import powerbi from "powerbi-visuals-api";
import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import ISelectionManager = powerbi.extensibility.ISelectionManager;
import ISelectionId = powerbi.visuals.ISelectionId;
import DataView = powerbi.DataView;
import ITooltipService = powerbi.extensibility.ITooltipService;
import VisualTooltipDataItem = powerbi.extensibility.VisualTooltipDataItem;

import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";
import { SoloCardFormattingModel, clrVal, dropVal } from "./settings";
import { SoloCardData, MappedFields, FieldFormats, emptyMappedFields, emptyCardData, emptyFormats, previewCardData, previewMappedFields, parseData, parseMatrixData, readRowColor } from "./dataParser";
import { parseDateLikeString } from "./fieldTypes";
import { Theme, DARK, resolveTheme } from "./themeTokens";
import { ICONS } from "./icons";
import { escapeHtml, formatNumber, clamp, el, svgEl, hexToRgb } from "./utils";
import { isProUnlocked, refreshLicenseAsync } from "./license";

type DetailPanel = "none" | "alert" | "warning";

// ── Bar group helpers ────────────────────────────────────────────────────────
interface BarGroup { measures: number[] }

/** Parse a space-separated pattern string (e.g. "2 1 1") into group counts.
 *  Sum < numBars → pad with 1s. Sum > numBars → truncate last group to fit. */
function parseBarPattern(pattern: string, numBars: number): number[] {
    if (!pattern?.trim()) return Array(numBars).fill(1);
    const parts = pattern.trim().split(/\s+/)
        .map(n => parseInt(n, 10)).filter(n => isFinite(n) && n >= 1);
    if (!parts.length) return Array(numBars).fill(1);
    const sum = parts.reduce((a, b) => a + b, 0);
    if (sum === numBars) return parts;
    if (sum < numBars) return [...parts, ...Array(numBars - sum).fill(1)];
    // sum > numBars: truncate
    const result: number[] = [];
    let running = 0;
    for (const p of parts) {
        const take = Math.min(p, numBars - running);
        if (take <= 0) break;
        result.push(take); running += take;
        if (running >= numBars) break;
    }
    return result;
}

/** Convert a mode + optional pattern string into an ordered list of BarGroups. */
function buildBarGroups(mode: string, pattern: string, numBars: number): BarGroup[] {
    if (numBars === 0) return [];
    if (mode === "stacked") return [{ measures: Array.from({ length: numBars }, (_, i) => i) }];
    if (mode === "mix") {
        const counts = parseBarPattern(pattern, numBars);
        const groups: BarGroup[] = []; let start = 0;
        for (const c of counts) {
            groups.push({ measures: Array.from({ length: c }, (_, i) => start + i) });
            start += c;
        }
        return groups;
    }
    // "clustered" (default)
    return Array.from({ length: numBars }, (_, i) => ({ measures: [i] }));
}

/** Arrow glyphs per style: [up, down, neutral] */
const ARROW_GLYPHS: Record<string, [string, string, string]> = {
    "triangles":     ["▲",  "▼",  "—"],
    "triangles-sm":  ["▴",  "▾",  "—"],
    "triangles-out": ["△",  "▽",  "—"],
    "chevron":       ["∧",  "∨",  "—"],
    "arrows":        ["↑",  "↓",  "→"],
    "arrows-bold":   ["⬆",  "⬇",  "➡"],
    "arrows-dbl":    ["⇑",  "⇓",  "⇔"],
    "arrows-long":   ["⇧",  "⇩",  "⇨"],
    "arrows-diag":   ["↗",  "↘",  "↔"],
    "arrows-rotate": ["↻",  "↺",  "○"],
    "plus-minus":    ["+",  "−",  "="],
    "caret":         ["^",  "v",  "—"],
    "bars-dbl":      ["⇈",  "⇊",  "⇹"],
    "circle":        ["⊕",  "⊖",  "⊙"],
    "dot":           ["●",  "●",  "●"],
    "square":        ["■",  "■",  "■"],
    "star":          ["★",  "★",  "☆"],
    "flag":          ["⚑",  "⚐",  "—"],
    "delta":         ["Δ",  "▽",  "—"],
    "bold-diag":     ["➚",  "➘",  "➔"],
    "arrows-curved": ["⤴",  "⤵",  "↔"],
    "check-x":       ["✓",  "✗",  "—"],
    "wedge":         ["⋀",  "⋁",  "—"],
    "arrows-bar":    ["↟",  "↡",  "↔"],
    "pointer":       ["▶",  "◀",  "●"],
    "none":          ["",   "",   ""],
};

/** SVG-based animated indicator icons: [up, down, neutral] as innerHTML fragments.
 *  Each SVG uses currentColor → inherits the chip value-span color (green/red/gray). */
const SVG_ARROW_ICONS: Record<string, [string, string, string]> = {
    "svg-solid-arrow": [
        `<svg class="sc-ind-icon sc-anim-bounce-up" viewBox="0 0 24 24" fill="currentColor"><path d="M12 4 4 12h5v8h6v-8h5z"/></svg>`,
        `<svg class="sc-ind-icon sc-anim-bounce-down" viewBox="0 0 24 24" fill="currentColor"><path d="M12 20 20 12h-5V4H9v8H4z"/></svg>`,
        `<svg class="sc-ind-icon sc-anim-pulse" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M5 12h14"/></svg>`,
    ],
    "svg-trend-line": [
        `<svg class="sc-ind-icon sc-anim-draw" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17 9 11l4 4 8-8"/></svg>`,
        `<svg class="sc-ind-icon sc-anim-draw" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7l6 6 4-4 8 8"/></svg>`,
        `<svg class="sc-ind-icon sc-anim-draw" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M3 12h18"/></svg>`,
    ],
    "svg-bars": [
        `<svg class="sc-ind-icon" viewBox="0 0 24 24" fill="currentColor"><rect class="sc-bar-b1" x="3" y="13" width="4" height="7" rx="1"/><rect class="sc-bar-b2" x="10" y="9" width="4" height="11" rx="1"/><rect class="sc-bar-b3" x="17" y="5" width="4" height="15" rx="1"/></svg>`,
        `<svg class="sc-ind-icon" viewBox="0 0 24 24" fill="currentColor"><rect class="sc-bar-b1" x="3" y="5" width="4" height="15" rx="1"/><rect class="sc-bar-b2" x="10" y="9" width="4" height="11" rx="1"/><rect class="sc-bar-b3" x="17" y="13" width="4" height="7" rx="1"/></svg>`,
        `<svg class="sc-ind-icon" viewBox="0 0 24 24" fill="currentColor"><rect class="sc-bar-b1" x="3" y="9" width="4" height="11" rx="1"/><rect class="sc-bar-b2" x="10" y="9" width="4" height="11" rx="1"/><rect class="sc-bar-b3" x="17" y="9" width="4" height="11" rx="1"/></svg>`,
    ],
    "svg-circle-arrow": [
        `<svg class="sc-ind-icon sc-anim-glow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><path d="M12 16V8M8.5 11.5L12 8l3.5 3.5"/></svg>`,
        `<svg class="sc-ind-icon sc-anim-glow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><path d="M12 8v8M8.5 12.5L12 16l3.5-3.5"/></svg>`,
        `<svg class="sc-ind-icon sc-anim-pulse" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><path d="M8 12h8"/></svg>`,
    ],
    "svg-chevron-dbl": [
        `<svg class="sc-ind-icon sc-anim-bounce-up" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 14l5-5 5 5"/><path d="M7 20l5-5 5 5"/></svg>`,
        `<svg class="sc-ind-icon sc-anim-bounce-down" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4l5 5 5-5"/><path d="M7 10l5 5 5-5"/></svg>`,
        `<svg class="sc-ind-icon sc-anim-pulse" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M5 9h14"/><path d="M5 15h14"/></svg>`,
    ],
    "svg-curve": [
        `<svg class="sc-ind-icon sc-anim-draw" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M3 17C7 17 8 8 13 8C17 8 18 4 21 4"/></svg>`,
        `<svg class="sc-ind-icon sc-anim-draw" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M3 7C7 7 8 16 13 16C17 16 18 20 21 20"/></svg>`,
        `<svg class="sc-ind-icon sc-anim-draw" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M3 12C5 9 7 15 9 12C11 9 13 15 15 12C17 9 19 15 21 12"/></svg>`,
    ],
    // Zigzag trend arrow — draw-then-float animation.
    // Structure fix: main diagonal ends AT the corner tip.  The two arms are a single
    // separate subpath (left-end → corner → down-end) giving ONE clean rounded join at
    // the corner.  pathLength="100" normalises total path length for dasharray animation.
    "svg-trend-arrow": [
        `<svg class="sc-ind-icon sc-anim-trend-up" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path pathLength="100" d="M2 21 L7 13 L11 17 L21 4 M16 4 L21 4 L21 11"/></svg>`,
        `<svg class="sc-ind-icon sc-anim-trend-down" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path pathLength="100" d="M2 3 L7 11 L11 7 L21 20 M16 20 L21 20 L21 13"/></svg>`,
        `<svg class="sc-ind-icon sc-anim-trend-neut" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path pathLength="100" d="M3 12 L21 12 M17 8 L21 12 L17 16"/></svg>`,
    ],
    // Glowing trend line + arrowhead — glow-pulse on the whole SVG.
    "svg-glow-trend": [
        `<svg class="sc-ind-icon sc-anim-glow-pulse" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17L9 11L13 15L21 7"/><path d="M16 7H21V12"/></svg>`,
        `<svg class="sc-ind-icon sc-anim-glow-pulse" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7L9 13L13 9L21 17"/><path d="M16 17H21V12"/></svg>`,
        `<svg class="sc-ind-icon sc-anim-glow-pulse" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"><path d="M5 12H19"/></svg>`,
    ],
    // Neon scan — continuous stroke-draw loop; glow-pulse on the SVG wrapper.
    "svg-neon-scan": [
        `<svg class="sc-ind-icon sc-anim-glow-pulse" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path class="sc-anim-neon-scan" pathLength="100" d="M4 18L10 12L14 15L20 6"/></svg>`,
        `<svg class="sc-ind-icon sc-anim-glow-pulse" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path class="sc-anim-neon-scan" pathLength="100" d="M4 6L10 12L14 9L20 18"/></svg>`,
        `<svg class="sc-ind-icon sc-anim-glow-pulse" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path class="sc-anim-neon-scan" pathLength="100" d="M4 12L9 8L14 16L20 12"/></svg>`,
    ],
    // Circle with directional arrow inside — glow-pulse.
    "svg-glow-kpi": [
        `<svg class="sc-ind-icon sc-anim-glow-pulse" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 16V8M8 12L12 8L16 12"/></svg>`,
        `<svg class="sc-ind-icon sc-anim-glow-pulse" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 8V16M8 12L12 16L16 12"/></svg>`,
        `<svg class="sc-ind-icon sc-anim-glow-pulse" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><path d="M8 12H16"/></svg>`,
    ],
    // Filled dot — minimal live-status indicator; color from currentColor (green/red/gray).
    "svg-glow-dot": [
        `<svg class="sc-ind-icon sc-anim-glow-pulse" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="5"/></svg>`,
        `<svg class="sc-ind-icon sc-anim-glow-pulse" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="5"/></svg>`,
        `<svg class="sc-ind-icon sc-anim-glow-pulse" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="5"/></svg>`,
    ],
};

/** Parse an encoded color-stops string: "#ef4444|100, #f97316|200, #22c55e"
 *  → [{color, threshold}, ...] where the last entry has threshold=null. */
function parseColorStops(raw: string): Array<{ color: string; threshold: number | null }> {
    return raw.split(",").map(s => s.trim()).filter(Boolean).map(seg => {
        const pipe = seg.indexOf("|");
        if (pipe < 0) return { color: seg.trim(), threshold: null };
        const t = parseFloat(seg.slice(pipe + 1).trim());
        return { color: seg.slice(0, pipe).trim(), threshold: isFinite(t) ? t : null };
    });
}

/** Build a CSS linear-gradient from an encoded color-stops string.
 *  Format: "#ef4444|100, #f97316|200, #22c55e"
 *  Each segment is "color|threshold" (absolute value); last segment has no threshold.
 *  curVal is the current target value (fill = 0→curVal maps to 0%→100%). */
function buildBarGradient(curVal: number, smooth: boolean, colorStops: string): string {
    const stops = parseColorStops(colorStops);
    const first = stops[0]?.color || "#22c55e";
    if (stops.length <= 1 || curVal <= 0) {
        return `linear-gradient(90deg, ${first}88, ${first})`;
    }
    // pcts[i] = where stops[i]'s zone ends (transition point into stops[i+1])
    const pcts = stops.slice(0, -1).map(s =>
        s.threshold != null ? Math.min((s.threshold / curVal) * 100, 100) : 100
    );
    const last = stops[stops.length - 1].color;
    const parts: string[] = [];
    if (smooth) {
        parts.push(`${stops[0].color} 0%`);
        for (let i = 1; i < stops.length; i++) parts.push(`${stops[i].color} ${pcts[i - 1].toFixed(1)}%`);
        if (pcts[pcts.length - 1] < 100) parts.push(`${last} 100%`);
    } else {
        parts.push(`${stops[0].color} 0%`);
        for (let i = 0; i < stops.length - 1; i++) {
            const pct = pcts[i];
            parts.push(`${stops[i].color} ${pct.toFixed(1)}%`);
            parts.push(`${stops[i + 1].color} ${pct.toFixed(1)}%`);
        }
        parts.push(`${last} 100%`);
    }
    return `linear-gradient(90deg, ${parts.join(", ")})`;
}

export class Visual implements IVisual {
    private host: IVisualHost;
    private root: HTMLDivElement;
    private selectionManager: ISelectionManager;
    private tooltipService: ITooltipService;
    private fmtService: FormattingSettingsService;
    private fmtSettings: SoloCardFormattingModel;

    private data: SoloCardData = emptyCardData();
    private mapped: MappedFields = emptyMappedFields();
    private formats: FieldFormats = emptyFormats();
    private theme: Theme = DARK;
    private scale: number = 1;
    private textScale: number = 1;   // blended scale for fonts (textScaling 0..100 between 1 and scale)

    private activeDetailPanel: DetailPanel = "none";
    private _lastDataHash: string = "";
    private _currentDataView: DataView | null = null;

    // Chart state
    private _chartGeneration: number = 0;
    private _savedChartSvg: SVGSVGElement | null = null;
    private _savedTrendHash: string = "";
    private _savedChartSettingsSig: string = "";
    private _resizeObserver: ResizeObserver | null = null;
    private _headerResizeObserver: ResizeObserver | null = null;
    private _hiddenMeasures: Set<string> = new Set();
    private _hiddenBarMeasures: Set<string> = new Set();
    private _preParseTrendHash: string = "";
    private _skipChartAnimation: boolean = false;
    private _playBackFade: boolean = false;
    private _pendingLegendToggle: { name: string; action: "hide" | "show" } | null = null;
    private _isPreview: boolean = false;
    private _lastViewportW: number = 0;
    private _lastViewportH: number = 0;
    private _forceChartRerender: boolean = false;
    private _lastPlacement: string = "";
    private _autoCompactChart: boolean = false;
    private _chipsResizeObserver: ResizeObserver | null = null;
    private _tableCatTarget: { table: string; column: string } | null = null;
    private _xAxisTarget: { table: string; column: string } | null = null;
    private _selectedFilter: "table" | "xaxis" | "none" = "none";
    private _selectedXValue: string | number | Date | null = null;
    private _chartPanX: number = 0;   // categorical drag-to-pan horizontal offset (px)
    private _walkShown: boolean = false;   // shared install-steps block rendered once per renderCard()

    constructor(options?: VisualConstructorOptions) {
        if (!options) return;
        this.host = options.host;
        this.selectionManager = this.host.createSelectionManager();
        this.tooltipService = this.host.tooltipService;
        this.fmtSettings = new SoloCardFormattingModel();
        this.fmtService = new FormattingSettingsService();

        this.selectionManager.registerOnSelectCallback(() => {
            this.renderCard();
        });

        this.root = document.createElement("div");
        this.root.className = "sc-root";
        options.element.appendChild(this.root);

        // Context menu
        this.root.addEventListener("contextmenu", (e) => {
            const sid = this.data.selectionId;
            this.selectionManager.showContextMenu(
                sid || ({} as ISelectionId),
                { x: (e as MouseEvent).clientX, y: (e as MouseEvent).clientY }
            );
            e.preventDefault();
        });

        // Async AppSource entitlement refresh. Resolves after the first sync render;
        // re-render so a valid subscription lifts the lock without waiting for the
        // next PBI-triggered update(). Safe pre-launch (returns no plans → no-op).
        refreshLicenseAsync(this.host).then(() => {
            if (this.root.querySelector(".sc-card")) {
                this._lastDataHash = "";   // force full rebuild
                this.renderCard();
            }
        });
    }

    /** Pro gate — Line Chart + Table are licensed; everything else is free. */
    private isProUnlocked(): boolean {
        // Preview/thumbnail (nothing bound) shows the full visual — never locked,
        // so the gallery preview looks complete and attractive.
        if (this._isPreview) return true;
        const metaKey = (this._currentDataView?.metadata?.objects as any)?.license?.licenseKey;
        const fmtKey  = (this.fmtSettings?.license?.licenseKey?.value as string) ?? "";
        const licenseKey = (typeof metaKey === "string" ? metaKey : fmtKey) as string;
        const tenantId = (this.host as any)?.instanceId ?? "";
        return isProUnlocked(licenseKey, tenantId);
    }

    /**
     * Build a compact in-region lock placeholder for a Pro feature (Option A).
     * The first call per render also appends the shared install-steps block so
     * the gallery-install path is taught once (no Marketplace CTA — the gallery
     * Add flow handles subscription + install in one Microsoft-managed step).
     */
    private buildFeatureLock(featureName: string): HTMLElement {
        const wrap = el("div", "lic-feature-lock");

        const icon = el("div", "lic-lock-icon", wrap);
        icon.innerHTML = ICONS.lock || "🔒";

        const title = el("div", "lic-lock-title", wrap);
        title.textContent = `${featureName} — Pro feature`;

        const body = el("div", "lic-lock-body", wrap);
        body.textContent = `Unlock the ${featureName.toLowerCase()} with a KPI Hub license. All other card features remain free.`;

        if (!this._walkShown) {
            this._walkShown = true;
            const steps = el("div", "lic-install-steps", wrap);
            const stepTexts = [
                "Open the Visualizations pane → ⋯ More options",
                "Choose “Get more visuals”",
                "Search “KPI Hub” and click Add",
            ];
            stepTexts.forEach((t, i) => {
                const row = el("div", "lic-install-step", steps);
                const num = el("span", "lic-install-num", row);
                num.textContent = String(i + 1);
                const txt = el("span", "lic-install-txt", row);
                txt.textContent = t;
            });
            const hint = el("div", "lic-lock-hint", wrap);
            hint.textContent = "Install via the gallery so your subscription is detected — sideloaded copies can't validate licensing. Already subscribed? Sign in to your tenant and it unlocks automatically.";
        }

        return wrap;
    }

    public update(options: VisualUpdateOptions): void {
        this.host.eventService.renderingStarted(options);
        let parseError: unknown = null;
        try {
            const dv = options.dataViews?.[0];
            this._currentDataView = dv || null;

            if (dv) {
                this.fmtSettings = this.fmtService.populateFormattingSettingsModel(SoloCardFormattingModel, dv);
                // Immediately populate dynamic dropdown items so persisted values can be matched
                this.populateDropdownItems(dv);
            }
            const s = this.fmtSettings;

            // Detect "nothing bound" using matrix-specific content:
            //   – With categorical mapping, dv was null when nothing was bound.
            //   – With matrix mapping, PBI may provide a non-null dv with an empty
            //     matrix structure even before the user binds any fields.
            //     Checking metadata.columns.length is not reliable here because PBI
            //     may include implicit system columns. Instead, check whether the matrix
            //     actually has any value sources (measures) or row levels (groupings).
            const _mxVS       = (dv?.matrix?.valueSources as any[]) || [];
            const _mxRowLvls  = (dv?.matrix?.rows?.levels  as any[]) || [];
            const anyBound    = _mxVS.length > 0 || _mxRowLvls.length > 0;

            // ── §2.10 Trap 3: persistProperties ensures rowSubtotals is engaged ──────
            // PBI's matrix engine only emits the grand-total subtotal node when
            // dv.metadata.objects.subTotals.rowSubtotals is explicitly persisted.
            // defaultValue:true in the capability is NOT enough — if absent from
            // the report's metadata, PBI treats it as not set and emits no subtotals.
            // We persist once on first load (guard: only when the property is absent).
            if (dv) {
                const _stMeta = (dv.metadata?.objects as any)?.subTotals;
                if (_stMeta == null || _stMeta.rowSubtotals == null) {
                    this.host.persistProperties({
                        merge: [{ objectName: "subTotals", properties: { rowSubtotals: true }, selector: null }]
                    });
                }
            }

            // Detect preview (nothing bound) early — preview forces dark theme for polished look
            const _willPreview = !anyBound;

            // Resolve theme (dark forced in preview mode)
            const colorMode = _willPreview ? "dark" : (dropVal(s.cardStyle.colorMode) || "auto");
            const hostBg = this.host.colorPalette
                ? (this.host.colorPalette as any).background?.value
                : undefined;
            this.theme = resolveTheme(colorMode, hostBg);

            // ─── Scale computation ────────────────────────────────────────────────
            // Scale is purely settings-driven. Container size does NOT affect component
            // sizes — only the Zoom setting (and Text % for fonts) does.
            // At zoom=100 → scale=1.0 always, regardless of tile size.
            const w = options.viewport.width;
            const h = options.viewport.height;
            const zoom = clamp(s.behavior.zoom.value || 100, 25, 400) / 100;
            this.scale = clamp(zoom, 0.3, 5.0);

            // Snapshot trend hash BEFORE parsing new data (for erase→redraw detection)
            this._preParseTrendHash = this.computeTrendHash();

            this._isPreview = false;

            if (anyBound) {
                try {
                    const result = parseMatrixData(dv!, this.host);
                    this.data = result.data;
                    this.mapped = result.mapped;
                    this.formats = result.formats;
                    this.refreshFilterTargets();
                } catch (e) {
                    // Keep rendering the previous data (§4.3); report the failure to PBI below
                    parseError = e;
                }
            } else {
                // Preview mode — populated dummy data, all sections visible
                this.data = previewCardData();
                this.mapped = previewMappedFields();
                this.formats = emptyFormats();
                this._isPreview = true;
                this._tableCatTarget = null;
                this._xAxisTarget = null;
            }

            this.applySettings();

            // Compact chart layout — only when user explicitly sets Placement = "Below target bar".
            const placement = dropVal(s.chart.placement) || "side";
            const wantsBelow = placement === "below";
            this.root.classList.toggle("sc-compact-chart", wantsBelow || this._autoCompactChart);
            // Flag root when a trend chart is bound — CSS uses this to let the chart
            // absorb remaining vertical space (flex: 1) like native PBI visuals do.
            this.root.classList.toggle("sc-has-chart", this.data.trendSeries.length > 0 || this.data.barSeries.length > 0);
            // When chart height is user-fixed, prevent sc-top-group from growing to fill the body
            // (both compact/stacked and side-by-side modes) — otherwise dead space appears below the chart.
            const _fixedChartH = (s.chart.chartHeight?.value as number) || 0;
            this.root.classList.toggle("sc-chart-fixed-height", _fixedChartH > 0);
            // Placement changes the chart container dimensions — force a size-aware re-render.
            if (placement !== this._lastPlacement) {
                this._lastPlacement = placement;
                this._forceChartRerender = true;
            }

            // Data hash gate: skip full rebuild on settings-only changes.
            // Viewport size is NOT in needsRender — container resize does not affect
            // component sizes (scale is pure zoom, not container-driven).
            // The chart only re-renders when data or settings actually change.
            const hash = this.computeDataHash();
            const hashChanged = hash !== this._lastDataHash;
            const viewportChanged =
                w !== this._lastViewportW || h !== this._lastViewportH;
            if (viewportChanged) {
                this._lastViewportW = w;
                this._lastViewportH = h;
            }
            const needsRender = hashChanged || !this.root.querySelector(".sc-card");
            if (needsRender) {
                this._lastDataHash = hash;
                this.renderCard();
            }
            // Reinject glow style after every update — renderCard() wipes root.innerHTML
            // so the injected <style> must be restored after any potential rebuild.
            this.injectGlowStyle();
        } finally {
            if (parseError) this.host.eventService.renderingFailed(options, String(parseError));
            else this.host.eventService.renderingFinished(options);
        }
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        const s = this.fmtSettings;

        // Card Style — Alignment subgroup only visible when no chart is shown
        const noChart = this.data.trendSeries.length === 0 && this.data.barSeries.length === 0;
        (s.cardStyle.heroAlign as any).visible = noChart;

        // Line Chart: dynamic dropdown with real measure names
        const dv = this._currentDataView;
        const boundMeasures: { idx: number; name: string }[] = [];
        const boundBarMeasures: { idx: number; name: string }[] = [];
        const chartValsFmt = dv?.matrix?.valueSources;
        if (chartValsFmt) {
            (chartValsFmt as any[]).forEach((vs: any) => {
                if (vs.roles?.["lineChartYAxis"]) {
                    boundMeasures.push({ idx: boundMeasures.length, name: vs.displayName || `Series ${boundMeasures.length + 1}` });
                }
                if (vs.roles?.["barChartYAxis"]) {
                    boundBarMeasures.push({ idx: boundBarMeasures.length, name: vs.displayName || `Bar ${boundBarMeasures.length + 1}` });
                }
            });
        }
        // Populate Series dropdown items with real names
        const ddItems: any[] = [{ value: "all", displayName: "All Series" }];
        boundMeasures.forEach((m, i) => ddItems.push({ value: String(i), displayName: m.name }));
        s.chart.selectedSeries.items = ddItems;
        // Sync header displayName so it shows the field name, not "Series N"
        const curSerVal  = (s.chart.selectedSeries.value as any)?.value ?? "all";
        const curSerItem = ddItems.find(item => item.value === curSerVal);
        if (curSerItem) (s.chart.selectedSeries as any).value = curSerItem;

        // Per-series visibility based on dropdown selection.
        const sel = dropVal(s.chart.selectedSeries) || "all";
        const selIdx = parseInt(sel, 10);
        const isAll = isNaN(selIdx);
        const lc = s.chart;

        // Globals visible only in All mode
        (lc.globalLineColor as any).visible    = isAll;
        (lc.globalLineStyle as any).visible    = isAll;
        (lc.globalAreaOpacity as any).visible  = isAll;
        (lc.lineSecondYAxisAll as any).visible = isAll;
        // Per-series slices visible only when their series is the selection
        const showSeries = (slot: number) => !isAll && selIdx === slot && boundMeasures.length > slot;
        (lc.lineColor1 as any).visible         = showSeries(0);
        (lc.lineStyle1 as any).visible         = showSeries(0);
        (lc.areaOpacity1 as any).visible       = showSeries(0);
        (lc.followGlowColor1 as any).visible   = showSeries(0);
        (lc.lineSecondYAxis1 as any).visible   = showSeries(0);
        (lc.lineDispUnits1 as any).visible     = showSeries(0);
        (lc.lineColor2 as any).visible         = showSeries(1);
        (lc.lineStyle2 as any).visible         = showSeries(1);
        (lc.areaOpacity2 as any).visible       = showSeries(1);
        (lc.followGlowColor2 as any).visible   = showSeries(1);
        (lc.lineSecondYAxis2 as any).visible   = showSeries(1);
        (lc.lineDispUnits2 as any).visible     = showSeries(1);
        (lc.lineColor3 as any).visible         = showSeries(2);
        (lc.lineStyle3 as any).visible         = showSeries(2);
        (lc.areaOpacity3 as any).visible       = showSeries(2);
        (lc.followGlowColor3 as any).visible   = showSeries(2);
        (lc.lineSecondYAxis3 as any).visible   = showSeries(2);
        (lc.lineDispUnits3 as any).visible     = showSeries(2);
        // Data points radius only visible when toggle is on
        (lc.dataPointRadius as any).visible = lc.showDataPoints.value;

        // ── Bars group: selectedBar dropdown + per-bar visibility ──
        const numBars = boundBarMeasures.length;
        const barDdItems: any[] = [{ value: "all", displayName: "All Bars" }];
        boundBarMeasures.forEach((m, i) => barDdItems.push({ value: `bar${i + 1}`, displayName: m.name }));
        lc.selectedBar.items = barDdItems;
        // Sync header displayName so it shows the field name, not "Bar N"
        const curBarVal  = (lc.selectedBar.value as any)?.value ?? "all";
        const curBarItem = barDdItems.find(item => item.value === curBarVal);
        if (curBarItem) (lc.selectedBar as any).value = curBarItem;

        const selBar   = dropVal(lc.selectedBar) || "all";
        const isAllBars = selBar === "all";

        (lc.globalBarColor    as any).visible = isAllBars;
        (lc.globalBarOpacity  as any).visible = isAllBars;
        (lc.globalBarWidth    as any).visible = isAllBars;
        (lc.globalBarType     as any).visible = isAllBars;
        (lc.barTypePattern    as any).visible = isAllBars && (dropVal(lc.globalBarType) === "mix");
        (lc.barSecondYAxisAll as any).visible = isAllBars;
        (lc.upperRadius       as any).visible = isAllBars;
        (lc.lowerRadius       as any).visible = isAllBars;
        for (let i = 1; i <= 3; i++) {
            const active = i <= numBars;
            const sel2   = selBar === `bar${i}`;
            (lc[`barColor${i}`]           as any).visible = active && sel2;
            (lc[`barOpacity${i}`]         as any).visible = active && sel2;
            (lc[`barWidth${i}`]           as any).visible = active && sel2;
            (lc[`followGlowColorBar${i}`] as any).visible = active && sel2;
            (lc[`barSecondYAxis${i}`]     as any).visible = active && sel2;
            (lc[`upperRadius${i}`]        as any).visible = active && sel2;
            (lc[`lowerRadius${i}`]        as any).visible = active && sel2;
            (lc[`barDispUnits${i}`]       as any).visible = active && sel2;
        }

        // Spacing: horizontal only when Right, vertical only when Below
        const isBelow = (dropVal(lc.placement) || "side") === "below";
        (lc.chartGapH as any).visible = !isBelow;
        (lc.chartGapV as any).visible =  isBelow;

        // Animation: conditional visibility
        const animOn = s.chart.enableAnimation.value;
        (s.chart.lineDrawSpeed as any).visible = animOn;
        (s.chart.lineEraseSpeed as any).visible = animOn;
        (s.chart.barResizeSpeed as any).visible = animOn;

        // Indicators: per-indicator visibility based on selectedIndicator dropdown.
        // "All" mode → globalXxx slices visible (apply to every indicator unless
        // a per-slot override is set). "i1".."i4" → only that slot's slices visible.
        // Slots beyond the bound indicator count stay hidden in the dropdown items
        // (handled in populateDropdownItems).
        const ic = s.indicators;
        const boundIndCount = this.data.indicators.length;
        const indSel = dropVal(ic.selectedIndicator) || "all";
        const isAllInd = indSel === "all";
        const indIdx = ({ i1: 0, i2: 1, i3: 2, i4: 3, i5: 4, i6: 5, i7: 6, i8: 7, i9: 8, i10: 9 } as any)[indSel] ?? -1;
        const showInd = (slot: number) => !isAllInd && indIdx === slot && slot < boundIndCount;
        const autoStyle = ic.globalAutoStyle?.value !== false;
        const slotAutoStyles = [ic.autoStyle1, ic.autoStyle2, ic.autoStyle3, ic.autoStyle4, ic.autoStyle5, ic.autoStyle6, ic.autoStyle7, ic.autoStyle8, ic.autoStyle9, ic.autoStyle10];
        const effSlotAuto = (n: number) => autoStyle && (slotAutoStyles[n]?.value !== false);
        (ic.globalAutoStyle as any).visible     = isAllInd;
        (ic.globalFontSize as any).visible      = isAllInd;
        (ic.globalTextColor as any).visible     = isAllInd;
        (ic.globalLabelFontSize as any).visible = isAllInd;
        (ic.globalLabelColor as any).visible    = isAllInd;
        (ic.globalBgColor as any).visible       = isAllInd;
        (ic.globalShowLabel as any).visible     = isAllInd;
        (ic.globalInvertDir as any).visible     = isAllInd && autoStyle;
        (ic.globalArrowStyle as any).visible    = isAllInd && autoStyle;
        (ic.columns as any).visible             = isAllInd;

        // Column-width selector: items pruned to current columns count
        const colCount = Math.max(1, Math.min(10, ic.columns.value ?? 2));
        const cwItems = ["col1","col2","col3","col4","col5","col6","col7","col8","col9","col10"]
            .slice(0, colCount)
            .map((v, i) => ({ value: v, displayName: `Col ${i + 1}` }));
        ic.selectedColWidth.items = cwItems;
        const selCw    = dropVal(ic.selectedColWidth) || "col1";
        const selCwIdx = parseInt(selCw.replace("col", ""), 10) - 1; // 0-based
        const isLeftAlign = (dropVal(s.cardStyle.heroAlign) || "left") === "left";
        const showCw   = (c: number) => isAllInd && isLeftAlign && c < colCount && c === selCwIdx;
        (ic.selectedColWidth as any).visible = isAllInd && isLeftAlign;
        (ic.colWidth1  as any).visible = showCw(0);
        (ic.colWidth2  as any).visible = showCw(1);
        (ic.colWidth3  as any).visible = showCw(2);
        (ic.colWidth4  as any).visible = showCw(3);
        (ic.colWidth5  as any).visible = showCw(4);
        (ic.colWidth6  as any).visible = showCw(5);
        (ic.colWidth7  as any).visible = showCw(6);
        (ic.colWidth8  as any).visible = showCw(7);
        (ic.colWidth9  as any).visible = showCw(8);
        (ic.colWidth10 as any).visible = showCw(9);

        (ic.autoStyle1 as any).visible     = showInd(0);
        (ic.fontSize1 as any).visible      = showInd(0);
        (ic.textColor1 as any).visible     = showInd(0);
        (ic.labelFontSize1 as any).visible = showInd(0);
        (ic.labelColor1 as any).visible    = showInd(0);
        (ic.bgColor1 as any).visible       = showInd(0);
        (ic.invertDir1 as any).visible     = showInd(0) && effSlotAuto(0);
        (ic.showLabel1 as any).visible     = showInd(0);
        (ic.arrowStyle1 as any).visible    = showInd(0) && effSlotAuto(0);
        (ic.autoStyle2 as any).visible     = showInd(1);
        (ic.fontSize2 as any).visible      = showInd(1);
        (ic.textColor2 as any).visible     = showInd(1);
        (ic.labelFontSize2 as any).visible = showInd(1);
        (ic.labelColor2 as any).visible    = showInd(1);
        (ic.bgColor2 as any).visible       = showInd(1);
        (ic.invertDir2 as any).visible     = showInd(1) && effSlotAuto(1);
        (ic.showLabel2 as any).visible     = showInd(1);
        (ic.arrowStyle2 as any).visible    = showInd(1) && effSlotAuto(1);
        (ic.autoStyle3 as any).visible     = showInd(2);
        (ic.fontSize3 as any).visible      = showInd(2);
        (ic.textColor3 as any).visible     = showInd(2);
        (ic.labelFontSize3 as any).visible = showInd(2);
        (ic.labelColor3 as any).visible    = showInd(2);
        (ic.bgColor3 as any).visible       = showInd(2);
        (ic.invertDir3 as any).visible     = showInd(2) && effSlotAuto(2);
        (ic.showLabel3 as any).visible     = showInd(2);
        (ic.arrowStyle3 as any).visible    = showInd(2) && effSlotAuto(2);
        (ic.autoStyle4 as any).visible     = showInd(3);
        (ic.fontSize4 as any).visible      = showInd(3);
        (ic.textColor4 as any).visible     = showInd(3);
        (ic.labelFontSize4 as any).visible = showInd(3);
        (ic.labelColor4 as any).visible    = showInd(3);
        (ic.bgColor4 as any).visible       = showInd(3);
        (ic.invertDir4 as any).visible     = showInd(3) && effSlotAuto(3);
        (ic.showLabel4 as any).visible     = showInd(3);
        (ic.arrowStyle4 as any).visible    = showInd(3) && effSlotAuto(3);
        (ic.autoStyle5 as any).visible     = showInd(4);
        (ic.fontSize5 as any).visible      = showInd(4);
        (ic.textColor5 as any).visible     = showInd(4);
        (ic.labelFontSize5 as any).visible = showInd(4);
        (ic.labelColor5 as any).visible    = showInd(4);
        (ic.bgColor5 as any).visible       = showInd(4);
        (ic.invertDir5 as any).visible     = showInd(4) && effSlotAuto(4);
        (ic.showLabel5 as any).visible     = showInd(4);
        (ic.arrowStyle5 as any).visible    = showInd(4) && effSlotAuto(4);
        (ic.autoStyle6 as any).visible     = showInd(5);
        (ic.fontSize6 as any).visible      = showInd(5);
        (ic.textColor6 as any).visible     = showInd(5);
        (ic.labelFontSize6 as any).visible = showInd(5);
        (ic.labelColor6 as any).visible    = showInd(5);
        (ic.bgColor6 as any).visible       = showInd(5);
        (ic.invertDir6 as any).visible     = showInd(5) && effSlotAuto(5);
        (ic.showLabel6 as any).visible     = showInd(5);
        (ic.arrowStyle6 as any).visible    = showInd(5) && effSlotAuto(5);
        (ic.autoStyle7 as any).visible     = showInd(6);
        (ic.fontSize7 as any).visible      = showInd(6);
        (ic.textColor7 as any).visible     = showInd(6);
        (ic.labelFontSize7 as any).visible = showInd(6);
        (ic.labelColor7 as any).visible    = showInd(6);
        (ic.bgColor7 as any).visible       = showInd(6);
        (ic.invertDir7 as any).visible     = showInd(6) && effSlotAuto(6);
        (ic.showLabel7 as any).visible     = showInd(6);
        (ic.arrowStyle7 as any).visible    = showInd(6) && effSlotAuto(6);
        (ic.autoStyle8 as any).visible     = showInd(7);
        (ic.fontSize8 as any).visible      = showInd(7);
        (ic.textColor8 as any).visible     = showInd(7);
        (ic.labelFontSize8 as any).visible = showInd(7);
        (ic.labelColor8 as any).visible    = showInd(7);
        (ic.bgColor8 as any).visible       = showInd(7);
        (ic.invertDir8 as any).visible     = showInd(7) && effSlotAuto(7);
        (ic.showLabel8 as any).visible     = showInd(7);
        (ic.arrowStyle8 as any).visible    = showInd(7) && effSlotAuto(7);
        (ic.autoStyle9 as any).visible     = showInd(8);
        (ic.fontSize9 as any).visible      = showInd(8);
        (ic.textColor9 as any).visible     = showInd(8);
        (ic.labelFontSize9 as any).visible = showInd(8);
        (ic.labelColor9 as any).visible    = showInd(8);
        (ic.bgColor9 as any).visible       = showInd(8);
        (ic.invertDir9 as any).visible     = showInd(8) && effSlotAuto(8);
        (ic.showLabel9 as any).visible     = showInd(8);
        (ic.arrowStyle9 as any).visible    = showInd(8) && effSlotAuto(8);
        (ic.autoStyle10 as any).visible     = showInd(9);
        (ic.fontSize10 as any).visible      = showInd(9);
        (ic.textColor10 as any).visible     = showInd(9);
        (ic.labelFontSize10 as any).visible = showInd(9);
        (ic.labelColor10 as any).visible    = showInd(9);
        (ic.bgColor10 as any).visible       = showInd(9);
        (ic.invertDir10 as any).visible     = showInd(9) && effSlotAuto(9);
        (ic.showLabel10 as any).visible     = showInd(9);
        (ic.arrowStyle10 as any).visible    = showInd(9) && effSlotAuto(9);
        (ic.dispUnits1  as any).visible     = showInd(0);
        (ic.dispUnits2  as any).visible     = showInd(1);
        (ic.dispUnits3  as any).visible     = showInd(2);
        (ic.dispUnits4  as any).visible     = showInd(3);
        (ic.dispUnits5  as any).visible     = showInd(4);
        (ic.dispUnits6  as any).visible     = showInd(5);
        (ic.dispUnits7  as any).visible     = showInd(6);
        (ic.dispUnits8  as any).visible     = showInd(7);
        (ic.dispUnits9  as any).visible     = showInd(8);
        (ic.dispUnits10 as any).visible     = showInd(9);

        // Smooth blend only shown when Bar Color Gradient field is bound
        const pc = s.progress;
        (pc.gradSmooth    as any).visible = this.mapped.barColorStops === true;
        (pc.goalDispUnits as any).visible = this.mapped.targetGoal === true;
        // Marker settings only matter when a Target Marker field is bound
        (pc.markerFontSize as any).visible = this.mapped.targetMarker === true;
        (pc.markerColor    as any).visible = this.mapped.targetMarker === true;

        // Fit to Column: only relevant in left alignment (1fr columns).
        // Center/right use auto columns so the chip group can be centered as a unit.
        (ic.fitToColumn as any).visible = isAllInd && isLeftAlign;

        // Gap between chips — visible when "All Indicators" selected
        (ic.chipRowGap as any).visible = isAllInd;
        (ic.chipColGap as any).visible = isAllInd;

        // Table Header: dynamic dropdown with real column names + per-column visibility
        const th = s.table;
        const headerColumns: string[] = [];
        // Category column name from matrix rows levels
        if (dv?.matrix?.rows?.levels?.[0]?.sources) {
            (dv.matrix.rows.levels[0].sources as any[]).forEach((src: any) => {
                if (src.roles?.["tableCategory"]) headerColumns.push(src.displayName || "Category");
            });
        }
        // Value measure names from matrix valueSources
        if (dv?.matrix?.valueSources) {
            (dv.matrix.valueSources as any[]).forEach((vs: any) => {
                if (vs.roles?.["tableValues"]) headerColumns.push(vs.displayName || "Value");
            });
        }
        // Populate dropdown — "All Columns" + one entry per bound header column
        const thItems: any[] = [{ value: "all", displayName: "All Columns" }];
        headerColumns.forEach((name, i) => thItems.push({ value: String(i), displayName: name }));
        th.selectedColumn.items = thItems;

        const thSel = dropVal(th.selectedColumn) || "all";
        const thIdx = parseInt(thSel, 10);
        const thIsAll = isNaN(thIdx);
        const showCol = (slot: number) => !thIsAll && thIdx === slot && headerColumns.length > slot;

        // Globals visible only in "All" mode
        (th.headerFontSize as any).visible  = thIsAll;
        (th.headerTextColor as any).visible = thIsAll;
        (th.headerBgColor as any).visible   = thIsAll;
        // Per-column slices visible only when that specific column is selected
        (th.headerFontSize1 as any).visible  = showCol(0);
        (th.headerTextColor1 as any).visible = showCol(0);
        (th.headerBgColor1 as any).visible   = showCol(0);
        (th.headerFontSize2 as any).visible  = showCol(1);
        (th.headerTextColor2 as any).visible = showCol(1);
        (th.headerBgColor2 as any).visible   = showCol(1);
        (th.headerFontSize3 as any).visible  = showCol(2);
        (th.headerTextColor3 as any).visible = showCol(2);
        (th.headerBgColor3 as any).visible   = showCol(2);

        // Table Values: dynamic dropdown with real value column names + per-column visibility
        const valCols: string[] = [];
        if (dv?.matrix?.valueSources) {
            (dv.matrix.valueSources as any[]).forEach((vs: any) => {
                if (vs.roles?.["tableValues"]) valCols.push(vs.displayName || "Value");
            });
        }
        const vcItems: any[] = [{ value: "all", displayName: "All Values" }];
        valCols.forEach((name, i) => vcItems.push({ value: String(i), displayName: name }));
        th.selectedValueCol.items = vcItems;

        const vcSel = dropVal(th.selectedValueCol) || "all";
        const vcIdx = parseInt(vcSel, 10);
        const vcIsAll = isNaN(vcIdx);
        const showVal = (slot: number) => !vcIsAll && vcIdx === slot && valCols.length > slot;

        (th.selectedValueCol  as any).visible = valCols.length > 0;
        (th.switchColsToRows as any).visible  = valCols.length > 1;

        // Resolve type first — used in all visibility gates below
        const globalType = dropVal(th.valuesType) || "number";
        const effColType = (n: number) => {
            const slots = [th.valuesType1, th.valuesType2, th.valuesType3,
                           th.valuesType4, th.valuesType5, th.valuesType6,
                           th.valuesType7, th.valuesType8, th.valuesType9, th.valuesType10];
            return (n < slots.length ? dropVal(slots[n]) : "") || globalType;
        };

        // Globals visible only in "All" mode — hidden for bar (no chip styling on bars)
        (th.valuesFontSize as any).visible    = vcIsAll && globalType !== "bar";
        (th.valuesColor as any).visible       = vcIsAll && globalType !== "bar";
        (th.valuesBgColor as any).visible     = vcIsAll && globalType !== "bar";
        (th.valuesBgOpacity as any).visible   = vcIsAll && globalType !== "bar";
        (th.valuesBgBRadius as any).visible   = vcIsAll && globalType !== "bar";
        (th.valuesBgBWidth as any).visible    = vcIsAll && globalType !== "bar";
        // Per-column number style slices — hidden for bar type
        const numStyleSlots: any[][] = [
            [th.valuesFontSize1, th.valuesColor1, th.valuesBgColor1, th.valuesBgOpacity1, th.valuesBgBRadius1, th.valuesBgBWidth1],
            [th.valuesFontSize2, th.valuesColor2, th.valuesBgColor2, th.valuesBgOpacity2, th.valuesBgBRadius2, th.valuesBgBWidth2],
            [th.valuesFontSize3, th.valuesColor3, th.valuesBgColor3, th.valuesBgOpacity3, th.valuesBgBRadius3, th.valuesBgBWidth3],
            [th.valuesFontSize4, th.valuesColor4, th.valuesBgColor4, th.valuesBgOpacity4, th.valuesBgBRadius4, th.valuesBgBWidth4],
            [th.valuesFontSize5, th.valuesColor5, th.valuesBgColor5, th.valuesBgOpacity5, th.valuesBgBRadius5, th.valuesBgBWidth5],
            [th.valuesFontSize6, th.valuesColor6, th.valuesBgColor6, th.valuesBgOpacity6, th.valuesBgBRadius6, th.valuesBgBWidth6],
            [th.valuesFontSize7, th.valuesColor7, th.valuesBgColor7, th.valuesBgOpacity7, th.valuesBgBRadius7, th.valuesBgBWidth7],
            [th.valuesFontSize8, th.valuesColor8, th.valuesBgColor8, th.valuesBgOpacity8, th.valuesBgBRadius8, th.valuesBgBWidth8],
            [th.valuesFontSize9, th.valuesColor9, th.valuesBgColor9, th.valuesBgOpacity9, th.valuesBgBRadius9, th.valuesBgBWidth9],
            [th.valuesFontSize10,th.valuesColor10,th.valuesBgColor10,th.valuesBgOpacity10,th.valuesBgBRadius10,th.valuesBgBWidth10],
        ];
        numStyleSlots.forEach((slc, i) => {
            const vis = showVal(i) && effColType(i) !== "bar";
            slc.forEach(p => { (p as any).visible = vis; });
        });

        // Value Type visibility
        (th.valuesType as any).visible = vcIsAll;
        (th.barMaxValue      as any).visible = vcIsAll && globalType === "bar";
        (th.barColor         as any).visible = vcIsAll && globalType === "bar";
        (th.barTrackColor    as any).visible = vcIsAll && globalType === "bar";
        (th.barShowValue     as any).visible = vcIsAll && globalType === "bar";
        (th.barValueFontSize as any).visible = vcIsAll && globalType === "bar";
        (th.barPctFontSize   as any).visible = vcIsAll && globalType === "bar";
        (th.indArrowStyle as any).visible = vcIsAll && globalType === "indicator";
        (th.indPosition   as any).visible = vcIsAll && globalType === "indicator";
        (th.indInvertDir  as any).visible = vcIsAll && globalType === "indicator";
        (th.indColor      as any).visible = vcIsAll && globalType === "indicator";
        (th.indShowValue  as any).visible = vcIsAll && globalType === "indicator";
        (th.indSize       as any).visible = vcIsAll && globalType === "indicator";
        const typeSlots = [
            [th.valuesType1,    th.barMaxValue1,  th.barColor1,  th.barTrackColor1,  th.barShowValue1,  th.barValueFontSize1,  th.barPctFontSize1,  th.indArrowStyle1, th.indPosition1, th.indInvertDir1, th.indColor1, th.indShowValue1, th.indSize1,  th.valuesDispUnits1 ],
            [th.valuesType2,    th.barMaxValue2,  th.barColor2,  th.barTrackColor2,  th.barShowValue2,  th.barValueFontSize2,  th.barPctFontSize2,  th.indArrowStyle2, th.indPosition2, th.indInvertDir2, th.indColor2, th.indShowValue2, th.indSize2,  th.valuesDispUnits2 ],
            [th.valuesType3,    th.barMaxValue3,  th.barColor3,  th.barTrackColor3,  th.barShowValue3,  th.barValueFontSize3,  th.barPctFontSize3,  th.indArrowStyle3, th.indPosition3, th.indInvertDir3, th.indColor3, th.indShowValue3, th.indSize3,  th.valuesDispUnits3 ],
            [th.valuesType4,    th.barMaxValue4,  th.barColor4,  th.barTrackColor4,  th.barShowValue4,  th.barValueFontSize4,  th.barPctFontSize4,  th.indArrowStyle4, th.indPosition4, th.indInvertDir4, th.indColor4, th.indShowValue4, th.indSize4,  th.valuesDispUnits4 ],
            [th.valuesType5,    th.barMaxValue5,  th.barColor5,  th.barTrackColor5,  th.barShowValue5,  th.barValueFontSize5,  th.barPctFontSize5,  th.indArrowStyle5, th.indPosition5, th.indInvertDir5, th.indColor5, th.indShowValue5, th.indSize5,  th.valuesDispUnits5 ],
            [th.valuesType6,    th.barMaxValue6,  th.barColor6,  th.barTrackColor6,  th.barShowValue6,  th.barValueFontSize6,  th.barPctFontSize6,  th.indArrowStyle6, th.indPosition6, th.indInvertDir6, th.indColor6, th.indShowValue6, th.indSize6,  th.valuesDispUnits6 ],
            [th.valuesType7,    th.barMaxValue7,  th.barColor7,  th.barTrackColor7,  th.barShowValue7,  th.barValueFontSize7,  th.barPctFontSize7,  th.indArrowStyle7, th.indPosition7, th.indInvertDir7, th.indColor7, th.indShowValue7, th.indSize7,  th.valuesDispUnits7 ],
            [th.valuesType8,    th.barMaxValue8,  th.barColor8,  th.barTrackColor8,  th.barShowValue8,  th.barValueFontSize8,  th.barPctFontSize8,  th.indArrowStyle8, th.indPosition8, th.indInvertDir8, th.indColor8, th.indShowValue8, th.indSize8,  th.valuesDispUnits8 ],
            [th.valuesType9,    th.barMaxValue9,  th.barColor9,  th.barTrackColor9,  th.barShowValue9,  th.barValueFontSize9,  th.barPctFontSize9,  th.indArrowStyle9, th.indPosition9, th.indInvertDir9, th.indColor9, th.indShowValue9, th.indSize9,  th.valuesDispUnits9 ],
            [th.valuesType10,   th.barMaxValue10, th.barColor10, th.barTrackColor10, th.barShowValue10, th.barValueFontSize10, th.barPctFontSize10, th.indArrowStyle10,th.indPosition10,th.indInvertDir10,th.indColor10,th.indShowValue10,th.indSize10, th.valuesDispUnits10],
        ];
        typeSlots.forEach((sl, n) => {
            const sv = showVal(n);
            const et = effColType(n);
            const [vt, bm, bc, btc, bs, bvf, bpf, ia, ip, ii, ic_, is_, isz, du] = sl;
            (vt  as any).visible = sv;
            (bm  as any).visible = sv && et === "bar";
            (bc  as any).visible = sv && et === "bar";
            (btc as any).visible = sv && et === "bar";
            (bs  as any).visible = sv && et === "bar";
            (bvf as any).visible = sv && et === "bar";
            (bpf as any).visible = sv && et === "bar";
            (ia  as any).visible = sv && et === "indicator";
            (ip  as any).visible = sv && et === "indicator";
            (ii  as any).visible = sv && et === "indicator";
            (ic_ as any).visible = sv && et === "indicator";
            (is_ as any).visible = sv && et === "indicator";
            (isz as any).visible = sv && et === "indicator";
            (du  as any).visible = sv;
        });

        // Hero: display units (visible when field is bound)
        const hc = s.hero;
        (hc.kpiDispUnits       as any).visible = this.mapped.kpiValue;
        (hc.mainTitleDispUnits as any).visible = this.mapped.mainTitle;
        (hc.label1DispUnits    as any).visible = this.mapped.label1;
        (hc.label2DispUnits    as any).visible = this.mapped.label2;

        // Table Settings: glow sub-settings only visible when toggle is on
        const glowEnabled = th.rowHoverGlow.value === true;
        (th.rowGlowColor as any).visible = glowEnabled;
        (th.hoverStyle   as any).visible = glowEnabled;


        // Scroll: conditional visibility
        const snapOn = s.behavior.enableScrollSnap.value;
        (s.behavior.enableSnapTolerance as any).visible = snapOn;
        (s.behavior.snapTolerance as any).visible = snapOn && s.behavior.enableSnapTolerance.value;

        // ── Pre-populate per-slot/per-column font sizes ──
        // When a per-slot size is stored as 0 (= inherit global), show the global value
        // so users see the effective number rather than a confusing 0.
        // Safe: this runs after rendering; populateFormattingSettingsModel() resets to
        // stored metadata values on the next update(), so no accidental overwrite occurs.
        const prePopFs = (slot: any, globalVal: number) => {
            if (slot && !(slot.value > 0)) slot.value = globalVal;
        };
        // Indicators
        const gIndFs    = ic.globalFontSize.value      || 10.5;
        const gIndLblFs = ic.globalLabelFontSize.value || 9.5;
        [ic.fontSize1, ic.fontSize2, ic.fontSize3, ic.fontSize4, ic.fontSize5,
         ic.fontSize6, ic.fontSize7, ic.fontSize8, ic.fontSize9, ic.fontSize10]
            .forEach(f => prePopFs(f, gIndFs));
        [ic.labelFontSize1, ic.labelFontSize2, ic.labelFontSize3, ic.labelFontSize4, ic.labelFontSize5,
         ic.labelFontSize6, ic.labelFontSize7, ic.labelFontSize8, ic.labelFontSize9, ic.labelFontSize10]
            .forEach(f => prePopFs(f, gIndLblFs));
        // Table header columns
        const gHdrFs = th.headerFontSize.value || 9;
        [th.headerFontSize1, th.headerFontSize2, th.headerFontSize3]
            .forEach(f => prePopFs(f, gHdrFs));
        // Table value columns
        const gValFs = th.valuesFontSize.value || 13;
        [th.valuesFontSize1, th.valuesFontSize2, th.valuesFontSize3]
            .forEach(f => prePopFs(f, gValFs));

        // ── Padding side-selector visibility ──
        // Helper: given a selector dropdown and 4 value slices, show only the selected side.
        const gatePad = (sel: any, top: any, right: any, bottom: any, left: any) => {
            const side = dropVal(sel) || "top";
            (top    as any).visible = side === "top";
            (right  as any).visible = side === "right";
            (bottom as any).visible = side === "bottom";
            (left   as any).visible = side === "left";
        };
        // Header
        const hdr = s.header;
        gatePad(hdr.selectedHdrPad,      hdr.hdrPadTop,      hdr.hdrPadRight,      hdr.hdrPadBottom,      hdr.hdrPadLeft);
        gatePad(hdr.selectedIdentPad,    hdr.identPadTop,    hdr.identPadRight,    hdr.identPadBottom,    hdr.identPadLeft);
        gatePad(hdr.selectedHdrTitlePad, hdr.hdrTitlePadTop, hdr.hdrTitlePadRight, hdr.hdrTitlePadBottom, hdr.hdrTitlePadLeft);
        gatePad(hdr.selectedBadgePad,    hdr.badgePadTop,    hdr.badgePadRight,    hdr.badgePadBottom,    hdr.badgePadLeft);
        gatePad(hdr.selectedStatusPad,   hdr.statusPadTop,   hdr.statusPadRight,   hdr.statusPadBottom,   hdr.statusPadLeft);
        // Hero
        const hv = s.hero;
        gatePad(hv.selectedMainTitlePad, hv.mainTitlePadTop, hv.mainTitlePadRight, hv.mainTitlePadBottom, hv.mainTitlePadLeft);
        gatePad(hv.selectedKpiPad,       hv.kpiPadTop,       hv.kpiPadRight,       hv.kpiPadBottom,       hv.kpiPadLeft);
        gatePad(hv.selectedLabel1Pad,    hv.label1PadTop,    hv.label1PadRight,    hv.label1PadBottom,    hv.label1PadLeft);
        gatePad(hv.selectedLabel2Pad,    hv.label2PadTop,    hv.label2PadRight,    hv.label2PadBottom,    hv.label2PadLeft);
        gatePad(hv.selectedDescPad,      hv.descPadTop,      hv.descPadRight,      hv.descPadBottom,      hv.descPadLeft);
        // (chip row/column gap visibility already set in the isAllInd block above)

        // SubTotals card — required for matrix grand-total emission, never shown to users
        (s.subTotals as any).visible = false;

        // Pro gate — hide the Chart and Table format cards when unlicensed so their
        // settings don't appear for free users. The License card stays visible so a
        // key can be pasted. The lock placeholders in-canvas explain the gate.
        const proUnlocked = this.isProUnlocked();
        (s.chart as any).visible = proUnlocked;
        (s.table as any).visible = proUnlocked;

        return this.fmtService.buildFormattingModel(s);
    }


    // ─── Settings application (CSS variables — no DOM rebuild needed) ───
    private applySettings(): void {
        const r = this.root;
        const s = this.scale;
        const t = this.theme;
        const f = this.fmtSettings;

        // Padding helpers — set CSS var with scale, or removeProperty to let CSS fallback win
        const contVar = (cssVar: string, val: number): void =>
            r.style.setProperty(cssVar, (val * s) + "px");
        const padVar = (cssVar: string, perEl: number, globalEl: number): void => {
            if (perEl >= 0)         r.style.setProperty(cssVar, (perEl * s) + "px");
            else if (globalEl >= 0) r.style.setProperty(cssVar, (globalEl * s) + "px");
            else                    r.style.removeProperty(cssVar);
        };

        // Scale — chrome (padding/gap/icons/radius) AND text both follow --s.
        r.style.setProperty("--s", String(s));

        // Hero alignment — class on root so LESS can cascade into .sc-top-left children
        const heroAlign = dropVal(f.cardStyle.heroAlign) || "left";
        r.classList.remove("sc-ha-center", "sc-ha-right");
        if (heroAlign === "center") r.classList.add("sc-ha-center");
        else if (heroAlign === "right") r.classList.add("sc-ha-right");
        const heroVAlign = dropVal(f.cardStyle.heroVerticalAlign) || "top";
        r.classList.toggle("sc-va-middle", heroVAlign === "middle");
        r.classList.toggle("sc-va-bottom", heroVAlign === "bottom");

        // textScale kept as an alias of `s` so existing `* this.textScale` call sites work unchanged.
        this.textScale = s;
        r.style.setProperty("--text-s", String(s));

        // Theme base tokens
        r.style.setProperty("--sc-bg", t.bg);
        r.style.setProperty("--sc-card", t.card);
        r.style.setProperty("--sc-widget", t.widget);
        r.style.setProperty("--sc-border", t.border);
        r.style.setProperty("--sc-text1", t.text1);
        r.style.setProperty("--sc-text2", t.text2);
        r.style.setProperty("--sc-text3", t.text3);
        r.style.setProperty("--sc-text4", t.text4);
        r.style.setProperty("--sc-text5", t.text5);
        r.style.setProperty("--sc-blue", t.blue);
        r.style.setProperty("--sc-blue-light", t.blueLight);
        r.style.setProperty("--sc-red", t.red);
        r.style.setProperty("--sc-yellow", t.yellow);
        r.style.setProperty("--sc-green", t.green);
        r.style.setProperty("--sc-orange", t.orange);

        const isLight = t === resolveTheme("light");
        r.classList.toggle("sc-light", isLight);

        // ── Format pane overrides → CSS variables ──
        // Helper: set CSS var only if user picked a color (non-empty), else clear to let theme win
        const cv = (varName: string, picker: any) => {
            const v = clrVal(picker);
            if (v) r.style.setProperty(varName, v);
            else r.style.removeProperty(varName);
        };
        const fv = (varName: string, num: any) => {
            const v = num?.value;
            if (v != null) r.style.setProperty(varName, (v * s) + "px");
        };
        // tv = font-size pipe — multiplies by scale, so font sizes follow the container.
        const tv = (varName: string, num: any) => {
            const v = num?.value;
            if (v != null) r.style.setProperty(varName, (v * s) + "px");
        };

        // Main Title
        cv("--sc-mainTitle-color", f.hero.mainTitleColor);
        tv("--sc-mainTitle-fs", f.hero.mainTitleFontSize);

        // KPI Hero
        cv("--sc-kpiHero-color", f.hero.kpiColor);
        tv("--sc-kpiHero-fs", f.hero.kpiFontSize);

        // Label 1 & 2
        cv("--sc-label1-color", f.hero.label1Color);
        tv("--sc-label1-fs", f.hero.label1FontSize);
        cv("--sc-label2-color", f.hero.label2Color);
        tv("--sc-label2-fs", f.hero.label2FontSize);

        // Description
        cv("--sc-desc-color", f.hero.descColor);
        tv("--sc-desc-fs", f.hero.descFontSize);

        // Identifier
        cv("--sc-id-color", f.header.identifierColor);
        tv("--sc-id-fs", f.header.identifierFontSize);

        // Header Title
        cv("--sc-headerTitle-color", f.header.titleColor);
        tv("--sc-headerTitle-fs", f.header.titleFontSize);

        // Badge
        cv("--sc-badge-color", f.header.badgeColor);
        cv("--sc-badge-bg", f.header.badgeBgColor);
        tv("--sc-badge-fs", f.header.badgeFontSize);

        // Status
        cv("--sc-status-color", f.header.statusColor);
        cv("--sc-status-indicator", f.header.statusIndicatorColor);
        tv("--sc-status-fs", f.header.statusFontSize);

        // ── Header padding ──
        const hc = f.header;
        contVar("--sc-hdr-pad-t", hc.hdrPadTop.value    ?? 9);
        contVar("--sc-hdr-pad-r", hc.hdrPadRight.value  ?? 14);
        contVar("--sc-hdr-pad-b", hc.hdrPadBottom.value ?? 8);
        contVar("--sc-hdr-pad-l", hc.hdrPadLeft.value   ?? 14);
        padVar("--sc-ident-pad-t",  hc.identPadTop.value    ?? 0, -1);
        padVar("--sc-ident-pad-r",  hc.identPadRight.value  ?? 0, -1);
        padVar("--sc-ident-pad-b",  hc.identPadBottom.value ?? 0, -1);
        padVar("--sc-ident-pad-l",  hc.identPadLeft.value   ?? 0, -1);
        padVar("--sc-hdrtitle-pad-t",  hc.hdrTitlePadTop.value    ?? 0, -1);
        padVar("--sc-hdrtitle-pad-r",  hc.hdrTitlePadRight.value  ?? 0, -1);
        padVar("--sc-hdrtitle-pad-b",  hc.hdrTitlePadBottom.value ?? 0, -1);
        padVar("--sc-hdrtitle-pad-l",  hc.hdrTitlePadLeft.value   ?? 0, -1);
        padVar("--sc-badge-pad-t",  hc.badgePadTop.value    ?? 3, -1);
        padVar("--sc-badge-pad-r",  hc.badgePadRight.value  ?? 8, -1);
        padVar("--sc-badge-pad-b",  hc.badgePadBottom.value ?? 3, -1);
        padVar("--sc-badge-pad-l",  hc.badgePadLeft.value   ?? 8, -1);
        padVar("--sc-status-pad-t", hc.statusPadTop.value    ?? 0, -1);
        padVar("--sc-status-pad-r", hc.statusPadRight.value  ?? 0, -1);
        padVar("--sc-status-pad-b", hc.statusPadBottom.value ?? 0, -1);
        padVar("--sc-status-pad-l", hc.statusPadLeft.value   ?? 0, -1);

        // ── Hero padding ──
        const hv = f.hero;
        padVar("--sc-maintitle-pad-t", hv.mainTitlePadTop.value    ?? 0, -1);
        padVar("--sc-maintitle-pad-r", hv.mainTitlePadRight.value  ?? 0, -1);
        padVar("--sc-maintitle-pad-b", hv.mainTitlePadBottom.value ?? 0, -1);
        padVar("--sc-maintitle-pad-l", hv.mainTitlePadLeft.value   ?? 0, -1);
        padVar("--sc-kpi-pad-t", hv.kpiPadTop.value    ?? 4, -1);
        padVar("--sc-kpi-pad-r", hv.kpiPadRight.value  ?? 0, -1);
        padVar("--sc-kpi-pad-b", hv.kpiPadBottom.value ?? 0, -1);
        padVar("--sc-kpi-pad-l", hv.kpiPadLeft.value   ?? 0, -1);
        padVar("--sc-label1-pad-t", hv.label1PadTop.value    ?? 0, -1);
        padVar("--sc-label1-pad-r", hv.label1PadRight.value  ?? 0, -1);
        padVar("--sc-label1-pad-b", hv.label1PadBottom.value ?? 0, -1);
        padVar("--sc-label1-pad-l", hv.label1PadLeft.value   ?? 0, -1);
        padVar("--sc-label2-pad-t", hv.label2PadTop.value    ?? 0, -1);
        padVar("--sc-label2-pad-r", hv.label2PadRight.value  ?? 0, -1);
        padVar("--sc-label2-pad-b", hv.label2PadBottom.value ?? 0, -1);
        padVar("--sc-label2-pad-l", hv.label2PadLeft.value   ?? 0, -1);
        padVar("--sc-desc-pad-t", hv.descPadTop.value    ?? 0, -1);
        padVar("--sc-desc-pad-r", hv.descPadRight.value  ?? 0, -1);
        padVar("--sc-desc-pad-b", hv.descPadBottom.value ?? 0, -1);
        padVar("--sc-desc-pad-l", hv.descPadLeft.value   ?? 0, -1);

        // ── Indicator chip gap (space between chips) ──
        r.style.setProperty("--sc-chip-row-gap", ((f.indicators.chipRowGap.value ?? 7) * s) + "px");
        r.style.setProperty("--sc-chip-col-gap", ((f.indicators.chipColGap.value ?? 7) * s) + "px");

        // Alert chip + panel
        // Indicator font size: the whole chip — count number AND label "Alert"
        tv("--sc-alert-indFs",      f.notifications.alertIndicatorFontSize);
        // Count color: the number "1" in the header chip + panel count badge bg + item accent border
        cv("--sc-alert-countColor", f.notifications.alertCountColor);
        // Text: the label "Alert" / "Alerts" in the header chip
        cv("--sc-alert-text",       f.notifications.alertTextColor);
        cv("--sc-alert-bg",         f.notifications.alertBgColor);
        cv("--sc-alert-panelBg",    f.notifications.alertPanelBgColor);
        cv("--sc-alert-panelHeader",f.notifications.alertPanelHeaderColor);
        cv("--sc-alert-rowLabel",   f.notifications.alertRowLabelColor);

        // Warning chip + panel — same wiring as Alert
        tv("--sc-warn-indFs",      f.notifications.warningIndicatorFontSize);
        cv("--sc-warn-countColor", f.notifications.warningCountColor);
        cv("--sc-warn-text",       f.notifications.warningTextColor);
        cv("--sc-warn-bg",         f.notifications.warningBgColor);
        cv("--sc-warn-panelBg",    f.notifications.warningPanelBgColor);
        cv("--sc-warn-panelHeader",f.notifications.warningPanelHeaderColor);
        cv("--sc-warn-rowLabel",   f.notifications.warningRowLabelColor);

        // Target / Progress
        cv("--sc-targetLabel-color", f.progress.labelColor);
        tv("--sc-targetLabel-fs", f.progress.labelFontSize);
        cv("--sc-targetValue-color", f.progress.valueColor);
        tv("--sc-targetValue-fs", f.progress.valueFontSize);
        cv("--sc-targetGoal-color", f.progress.goalColor);
        // Bar height drives the track, its radius, and the marker geometry that hangs off it.
        fv("--sc-bar-h", f.progress.barHeight);
        cv("--sc-bar-color", f.progress.barColor);
        cv("--sc-bar-target", f.progress.markerColor);
        // Target bar background + auto border (same color, higher opacity)
        const barBg = clrVal(f.progress.barBgColor);
        if (barBg) {
            r.style.setProperty("--sc-bar-bg", barBg);
            r.style.setProperty("--sc-bar-border", barBg.startsWith("rgba") ? barBg : barBg + "40");
        } else {
            r.style.removeProperty("--sc-bar-bg");
            r.style.removeProperty("--sc-bar-border");
        }
        // Target goal separate font size
        tv("--sc-targetGoal-fs", f.progress.goalFontSize);
        // Bar label (target marker label)
        tv("--sc-barLabel-fs", f.progress.markerFontSize);

        // Indicators 1-10 (per-slot props on the unified Indicators card)
        const ind = f.indicators;
        const indSlots = [
            { color: ind.textColor1,  labelColor: ind.labelColor1,  bg: ind.bgColor1,  fs: ind.fontSize1,  labelFs: ind.labelFontSize1  },
            { color: ind.textColor2,  labelColor: ind.labelColor2,  bg: ind.bgColor2,  fs: ind.fontSize2,  labelFs: ind.labelFontSize2  },
            { color: ind.textColor3,  labelColor: ind.labelColor3,  bg: ind.bgColor3,  fs: ind.fontSize3,  labelFs: ind.labelFontSize3  },
            { color: ind.textColor4,  labelColor: ind.labelColor4,  bg: ind.bgColor4,  fs: ind.fontSize4,  labelFs: ind.labelFontSize4  },
            { color: ind.textColor5,  labelColor: ind.labelColor5,  bg: ind.bgColor5,  fs: ind.fontSize5,  labelFs: ind.labelFontSize5  },
            { color: ind.textColor6,  labelColor: ind.labelColor6,  bg: ind.bgColor6,  fs: ind.fontSize6,  labelFs: ind.labelFontSize6  },
            { color: ind.textColor7,  labelColor: ind.labelColor7,  bg: ind.bgColor7,  fs: ind.fontSize7,  labelFs: ind.labelFontSize7  },
            { color: ind.textColor8,  labelColor: ind.labelColor8,  bg: ind.bgColor8,  fs: ind.fontSize8,  labelFs: ind.labelFontSize8  },
            { color: ind.textColor9,  labelColor: ind.labelColor9,  bg: ind.bgColor9,  fs: ind.fontSize9,  labelFs: ind.labelFontSize9  },
            { color: ind.textColor10, labelColor: ind.labelColor10, bg: ind.bgColor10, fs: ind.fontSize10, labelFs: ind.labelFontSize10 },
        ];
        indSlots.forEach((s, i) => {
            cv(`--sc-ind${i}-color`, s.color);
            cv(`--sc-ind${i}-labelColor`, s.labelColor);
            cv(`--sc-ind${i}-bg`, s.bg);
            tv(`--sc-ind${i}-fs`, s.fs);
            tv(`--sc-ind${i}-labelFs`, s.labelFs);
        });
        // Indicator grid columns — drives CSS grid-template-columns via CSS variable
        const cols = Math.max(1, Math.min(10, ind.columns.value ?? 2));
        r.style.setProperty("--sc-ind-cols", String(cols));

        // Line Chart per-series colors (for legend CSS)
        cv("--sc-chart-color1", f.chart.lineColor1);
        cv("--sc-chart-color2", f.chart.lineColor2);
        cv("--sc-chart-color3", f.chart.lineColor3);
        cv("--sc-chartTitle-color", f.chart.titleColor);
        tv("--sc-chartTitle-fs", f.chart.titleFontSize);
        // Chart layout spacing
        r.style.setProperty("--sc-chart-gap-h", `calc(var(--s) * ${f.chart.chartGapH.value ?? 0}px)`);
        r.style.setProperty("--sc-chart-gap-v", `calc(var(--s) * ${f.chart.chartGapV.value ?? 20}px)`);

        // Table
        cv("--sc-tbl-even-bg", f.table.rowEvenBg);
        cv("--sc-tbl-odd-bg",  f.table.rowOddBg);
        r.style.setProperty("--sc-tbl-hgrid", clrVal(f.table.gridlineHColor) || "transparent");
        r.style.setProperty("--sc-tbl-vgrid", clrVal(f.table.gridlineVColor) || "transparent");
        // Row hover glow — independent of card colors. When rowGlowColor is unset,
        // let the LESS default (96, 165, 250) apply rather than inheriting from --sc-cg-rgb.
        if (f.table.rowHoverGlow.value) {
            const glowHex = clrVal(f.table.rowGlowColor);
            const glowRgb = glowHex ? hexToRgb(glowHex) : null;
            if (glowRgb) r.style.setProperty("--sc-tbl-glow-rgb", glowRgb);
            else         r.style.removeProperty("--sc-tbl-glow-rgb");
        } else {
            r.style.removeProperty("--sc-tbl-glow-rgb");
        }
        cv("--sc-tblCat-color", f.table.categoryColor);
        tv("--sc-tblCat-fs", f.table.categoryFontSize);
        // Category background chip: rgba fill + matching-color border
        const catBgHex = clrVal(f.table.categoryBgColor);
        if (catBgHex) {
            const opacity  = clamp(f.table.bgOpacity?.value      ?? 20, 0, 100) / 100;
            const bRadius  = clamp(f.table.bgBorderRadius?.value ??  5, 0, 100);
            const bWidth   = clamp(f.table.bgBorderWidth?.value  ??  1, 0,  20);
            r.style.setProperty("--sc-tblCat-bg",           `rgba(${hexToRgb(catBgHex)},${opacity})`);
            r.style.setProperty("--sc-tblCat-border-color", catBgHex);
            r.style.setProperty("--sc-tblCat-border-r",     `${bRadius * s}px`);
            r.style.setProperty("--sc-tblCat-border-w",     `${bWidth  * s}px`);
            r.style.setProperty("--sc-tblCat-chip-pad",     `${2 * s}px ${6 * s}px`);
        } else {
            r.style.removeProperty("--sc-tblCat-bg");
            r.style.removeProperty("--sc-tblCat-border-color");
            r.style.removeProperty("--sc-tblCat-border-r");
            r.style.removeProperty("--sc-tblCat-border-w");
            r.style.removeProperty("--sc-tblCat-chip-pad");
        }
        cv("--sc-tblVal-color", f.table.valuesColor);
        cv("--sc-tblVal-bg", f.table.valuesBgColor);
        tv("--sc-tblVal-fs", f.table.valuesFontSize);
        // Table spacing
        const rowGap = f.table.rowGap.value ?? 0;
        const rowPad = f.table.rowPadding.value ?? 15;
        r.style.setProperty("--sc-tbl-rowGap", (rowGap * s) + "px");
        r.style.setProperty("--sc-tbl-rowPad", (rowPad * s) + "px");

        // Table header (global vs per-column)
        const th = f.table;
        const thSel = dropVal(th.selectedColumn) || "all";
        const thIdx = parseInt(thSel, 10);
        const thIsGlobal = isNaN(thIdx);
        const slotFs  = !thIsGlobal ? ([th.headerFontSize1,  th.headerFontSize2,  th.headerFontSize3 ][thIdx]?.value  || 0) : 0;
        const thFontSize  = (thIsGlobal ? th.headerFontSize.value  : (slotFs  > 0 ? slotFs  : th.headerFontSize.value )) || 9;
        const thTextColor = thIsGlobal ? clrVal(th.headerTextColor) : (clrVal([th.headerTextColor1, th.headerTextColor2, th.headerTextColor3][thIdx]) || clrVal(th.headerTextColor));
        const thBgColor   = thIsGlobal ? clrVal(th.headerBgColor)   : (clrVal([th.headerBgColor1,   th.headerBgColor2,   th.headerBgColor3  ][thIdx]) || clrVal(th.headerBgColor));
        r.style.setProperty("--sc-th-font", (thFontSize * s) + "px");
        r.style.setProperty("--sc-th-color", thTextColor || t.text3);
        r.style.setProperty("--sc-th-bg", thBgColor || "transparent");

        // ── Card Gradient (v2 design) ──
        const cg = f.cardStyle;
        const cgHex = clrVal(cg.color) || "#2dd4bf";
        const rgb = hexToRgb(cgHex);
        // Hover color — falls back to resting color if not set
        const hoverHex = clrVal(cg.colorHover) || cgHex;
        const hoverRgb = hexToRgb(hoverHex);
        r.style.setProperty("--sc-cg-hover-rgb", hoverRgb);
        const clamp01 = (n: number) => Math.max(0, Math.min(100, n ?? 0)) / 100;

        // Position → surface-gradient origin (lighter corner), hairline edge, hover-wash origin.
        // axis: "h" = horizontal hairline (top/bottom edges)
        //       "v" = vertical hairline (left/right edges)
        //       "corner" = continuous arc hairline — uses CSS border+border-radius so the line
        //                  follows the card's curve; clip-path controls how far it extends.
        interface PosConf { sx: string; sy: string; wx: string; wy: string;
            hTop: string; hBottom: string; hLeft: string; hRight: string; hW: string; hH: string; hAngle: number;
            axis: "h" | "v" | "corner";
            maskOrigin?: string;         // radial-gradient origin for corner fade mask
            bT?: boolean; bR?: boolean; bB?: boolean; bL?: boolean; }  // which border sides to draw
        const POS: Record<string, PosConf> = {
            top:         { sx: "50%",  sy: "0%",   wx: "50%",  wy: "0%",   hTop: "0",    hBottom: "auto", hLeft: "0",    hRight: "auto", hW: "100%", hH: "1px",  hAngle: 90,  axis: "h" },
            bottom:      { sx: "50%",  sy: "100%", wx: "50%",  wy: "100%", hTop: "auto", hBottom: "0",    hLeft: "0",    hRight: "auto", hW: "100%", hH: "1px",  hAngle: 90,  axis: "h" },
            left:        { sx: "0%",   sy: "50%",  wx: "0%",   wy: "50%",  hTop: "0",    hBottom: "auto", hLeft: "0",    hRight: "auto", hW: "1px",  hH: "100%", hAngle: 180, axis: "v" },
            right:       { sx: "100%", sy: "50%",  wx: "100%", wy: "50%",  hTop: "0",    hBottom: "auto", hLeft: "auto", hRight: "0",    hW: "1px",  hH: "100%", hAngle: 180, axis: "v" },
            topLeft:     { sx: "0%",   sy: "0%",   wx: "0%",   wy: "0%",   hTop: "0",    hBottom: "auto", hLeft: "0",    hRight: "auto", hW: "50%",  hH: "50%",  hAngle: 90,  axis: "corner", maskOrigin: "0% 0%",    bT: true,  bR: false, bB: false, bL: true  },
            topRight:    { sx: "100%", sy: "0%",   wx: "100%", wy: "0%",   hTop: "0",    hBottom: "auto", hLeft: "auto", hRight: "0",    hW: "50%",  hH: "50%",  hAngle: 90,  axis: "corner", maskOrigin: "100% 0%",  bT: true,  bR: true,  bB: false, bL: false },
            bottomLeft:  { sx: "0%",   sy: "100%", wx: "0%",   wy: "100%", hTop: "auto", hBottom: "0",    hLeft: "0",    hRight: "auto", hW: "50%",  hH: "50%",  hAngle: 90,  axis: "corner", maskOrigin: "0% 100%",  bT: false, bR: false, bB: true,  bL: true  },
            bottomRight: { sx: "100%", sy: "100%", wx: "100%", wy: "100%", hTop: "auto", hBottom: "0",    hLeft: "auto", hRight: "0",    hW: "50%",  hH: "50%",  hAngle: 90,  axis: "corner", maskOrigin: "100% 100%",bT: false, bR: true,  bB: true,  bL: false },
        };
        const posKey = dropVal(cg.position) || "topLeft";
        const p = POS[posKey] || POS.topLeft;

        r.style.setProperty("--sc-cg-rgb",          rgb);
        // Border Intensity → hairline pixel width (0 = invisible, 100 = 4 px thick).
        // Alpha is fixed at 1 — thickness alone controls visibility; the gradient
        // stops (0.55 / 0.85 / 0.55) in LESS give the soft center-bright look.
        const hairPx      = (Math.max(0, Math.min(100, cg.gradientIntensity.value ?? 0)) / 100) * 4;
        const hairPxHover = (Math.max(0, Math.min(100, f.cardStyle.borderIntensityHover?.value ?? 100)) / 100) * 4;
        r.style.setProperty("--sc-cg-rest-alpha", "1");   // fixed — width drives visibility
        r.style.setProperty("--sc-cg-rest-wash-alpha",  String(clamp01(cg.gradientIntensityRest.value)));
        r.style.setProperty("--sc-cg-hover-alpha",      String(clamp01(cg.gradientIntensityHover.value)));
        r.style.setProperty("--sc-cg-dist-rest",    String(clamp01(cg.gradientDistance.value)));
        r.style.setProperty("--sc-cg-dist-hover",   String(clamp01(cg.gradientDistanceHover.value)));
        r.style.setProperty("--sc-cg-hover-glow",   String(clamp01(cg.glowIntensityHover.value)));
        r.style.setProperty("--sc-cg-surface-x",    p.sx);
        r.style.setProperty("--sc-cg-surface-y",    p.sy);
        r.style.setProperty("--sc-cg-wash-x",       p.wx);
        r.style.setProperty("--sc-cg-wash-y",       p.wy);
        r.style.setProperty("--sc-cg-hair-angle", p.hAngle + "deg");

        // Border spread — axis-aware: "h" controls width (horizontal centering),
        // "v" controls height (vertical centering), "corner" splits spread equally
        // between the two adjacent edges and drives L-shape background in LESS.
        const spreadRest  = Math.max(0, Math.min(100, f.cardStyle.borderSpreadRest?.value  ?? 70));
        const spreadHover = Math.max(0, Math.min(100, f.cardStyle.borderSpreadHover?.value ?? 70));
        if (p.axis === "v") {
            r.style.setProperty("--sc-cg-hair-top",      `${(100 - spreadRest) / 2}%`);
            r.style.setProperty("--sc-cg-hair-bottom",   "auto");
            r.style.setProperty("--sc-cg-hair-left",     p.hLeft);
            r.style.setProperty("--sc-cg-hair-right",    p.hRight);
            r.style.setProperty("--sc-cg-hair-w",        `${hairPx}px`);
            r.style.setProperty("--sc-cg-hair-h",        `${spreadRest}%`);
            r.style.setProperty("--sc-hair-top-hover",    `${(100 - spreadHover) / 2}%`);
            r.style.setProperty("--sc-hair-bottom-hover", "auto");
            r.style.setProperty("--sc-hair-left-hover",   p.hLeft);
            r.style.setProperty("--sc-hair-right-hover",  p.hRight);
            r.style.setProperty("--sc-hair-w-hover",      `${hairPxHover}px`);
            r.style.setProperty("--sc-hair-h-hover",      `${spreadHover}%`);
            r.style.setProperty("--sc-hair-transition",   "top 300ms ease-in-out, height 300ms ease-in-out, width 300ms ease-in-out, background 300ms ease-in-out");
        } else if (p.axis === "corner") {
            // CSS border follows border-radius — clip-path limits extent per edge.
            // spread 0 = no border visible, spread 100 = full width + full height covered.
            const hw = spreadRest;
            const hwH = spreadHover;
            const clip = (w: string, h: string) => {
                const cw = `calc(100% - ${w})`;
                const ch = `calc(100% - ${h})`;
                switch (posKey) {
                    case "topRight":    return `inset(0 0 ${ch} ${cw})`;
                    case "bottomLeft":  return `inset(${ch} ${cw} 0 0)`;
                    case "bottomRight": return `inset(${ch} 0 0 ${cw})`;
                    default:            return `inset(0 ${cw} ${ch} 0)`;   // topLeft
                }
            };
            r.style.setProperty("--sc-cg-hair-clip",         clip(`${hw}%`, `${hw}%`));
            r.style.setProperty("--sc-hair-clip-hover",       clip(`${hwH}%`, `${hwH}%`));
            r.style.setProperty("--sc-cg-hair-mask-origin",   p.maskOrigin ?? "0% 0%");
            const bw  = `${hairPx}px`, bwH = `${hairPxHover}px`;
            r.style.setProperty("--sc-cg-hair-border-t",      p.bT ? bw  : "0");
            r.style.setProperty("--sc-cg-hair-border-r",      p.bR ? bw  : "0");
            r.style.setProperty("--sc-cg-hair-border-b",      p.bB ? bw  : "0");
            r.style.setProperty("--sc-cg-hair-border-l",      p.bL ? bw  : "0");
            r.style.setProperty("--sc-hair-border-t-hover",   p.bT ? bwH : "0");
            r.style.setProperty("--sc-hair-border-r-hover",   p.bR ? bwH : "0");
            r.style.setProperty("--sc-hair-border-b-hover",   p.bB ? bwH : "0");
            r.style.setProperty("--sc-hair-border-l-hover",   p.bL ? bwH : "0");
            r.style.setProperty("--sc-hair-transition",        "clip-path 300ms ease-in-out, border-color 300ms ease-in-out, border-width 300ms ease-in-out");
        } else {
            // Horizontal (top/bottom): spread controls width, centered horizontally
            r.style.setProperty("--sc-cg-hair-top",      p.hTop);
            r.style.setProperty("--sc-cg-hair-bottom",   p.hBottom);
            r.style.setProperty("--sc-cg-hair-left",     `${(100 - spreadRest) / 2}%`);
            r.style.setProperty("--sc-cg-hair-right",    "auto");
            r.style.setProperty("--sc-cg-hair-w",        `${spreadRest}%`);
            r.style.setProperty("--sc-cg-hair-h",        `${hairPx}px`);
            r.style.setProperty("--sc-hair-top-hover",    p.hTop);
            r.style.setProperty("--sc-hair-bottom-hover", p.hBottom);
            r.style.setProperty("--sc-hair-left-hover",   `${(100 - spreadHover) / 2}%`);
            r.style.setProperty("--sc-hair-right-hover",  "auto");
            r.style.setProperty("--sc-hair-w-hover",      `${spreadHover}%`);
            r.style.setProperty("--sc-hair-h-hover",      `${hairPxHover}px`);
            r.style.setProperty("--sc-hair-transition",   "left 300ms ease-in-out, width 300ms ease-in-out, height 300ms ease-in-out, background 300ms ease-in-out");
        }
        // Position class — lets LESS apply corner-specific L-shape background
        r.classList.remove("sc-pos-h", "sc-pos-v", "sc-pos-corner");
        r.classList.add(p.axis === "v" ? "sc-pos-v" : p.axis === "corner" ? "sc-pos-corner" : "sc-pos-h");

        // Card border radius + width rest/hover (general card)
        fv("--sc-card-radius", f.cardStyle.borderRadius);
        fv("--sc-card-bw", f.cardStyle.borderWidth);
        fv("--sc-card-bw-hover", f.cardStyle.borderWidthHover);

        // Transparent color mode removes both card fills, whatever the toggles / pickers hold.
        const modeTransparent = dropVal(f.cardStyle.colorMode) === "transparent";
        // Rest background: OFF → transparent, ON → color picker
        const bgTransparent = modeTransparent || f.cardStyle.cardBgEnabled.value !== true;
        const bgHex = clrVal(f.cardStyle.cardBgColor);
        if (bgTransparent) {
            r.style.setProperty("--sc-card-bg-1", "transparent");
            r.style.setProperty("--sc-card-bg-2", "transparent");
        } else {
            // Default gradient values match the CSS fallbacks so toggling the switch
            // without picking a color produces the same visual as no card bg at all.
            const bg1 = bgHex || (isLight ? "#ffffff" : "#0f1620");
            const bg2 = bgHex || (isLight ? "#f6f8fa" : "#0a1118");
            r.style.setProperty("--sc-card-bg-1", bg1);
            r.style.setProperty("--sc-card-bg-2", bg2);
        }

        // Hover background: OFF → transparent on hover, ON → hover color picker
        const bgHoverTransparent = modeTransparent || f.cardStyle.cardBgHoverEnabled?.value !== true;
        const bgHoverHex = clrVal(f.cardStyle.cardBgHoverColor);
        if (bgHoverTransparent) {
            r.style.setProperty("--sc-card-bg-hover-1", "transparent");
            r.style.setProperty("--sc-card-bg-hover-2", "transparent");
        } else {
            const bgH1 = bgHoverHex || (isLight ? "#ffffff" : "#0f1620");
            const bgH2 = bgHoverHex || (isLight ? "#f6f8fa" : "#0a1118");
            r.style.setProperty("--sc-card-bg-hover-1", bgH1);
            r.style.setProperty("--sc-card-bg-hover-2", bgH2);
        }

        // Glow breathing room — margin grows with hover glow intensity so outer bloom
        // has physical space within the PBI iframe boundary to render without clipping.
        const dominantGlow = Math.max(cg.glowIntensityRest.value ?? 0, cg.glowIntensityHover.value ?? 0);
        // Margin must cover the physical blur reach (36px blur + 6px spread = ~42px).
        // Intensity only controls alpha — the shadow extends the same distance at any intensity.
        // So: 40px flat whenever any glow is active, compact 8px when both are off.
        // Glow shadow physically extends ~42px (36px blur + spread) regardless of scale,
        // so the margin must be a fixed pixel value — NOT scaled by --s.
        const glowMargin = dominantGlow > 0 ? 45 : 8;
        r.style.setProperty("--sc-card-margin", `${glowMargin}px`);

    }

    // ─── Outer glow — injected <style> so JS can write the hover-color dynamically ───
    // Uses --sc-cg-hover-rgb (set above from colorHover setting) for all shadow layers.
    // Pure CSS :hover — no JS hover state, no pointer-media overhead.
    private injectGlowStyle(): void {
        const cg    = this.fmtSettings.cardStyle;
        const clamp = (n: number) => Math.max(0, Math.min(100, n ?? 0)) / 100;

        const restHex  = clrVal(cg.color)      || "#2dd4bf";
        const hoverHex = clrVal(cg.colorHover) || restHex;
        const rRgb = hexToRgb(restHex);
        const hRgb = hexToRgb(hoverHex);

        const restGlow  = clamp(cg.glowIntensityRest.value);
        const hoverGlow = clamp(cg.glowIntensityHover.value);

        // Base — always present (neutral top-edge highlight).
        const base = `0 1px 0 rgba(255,255,255,0.04) inset`;

        const rInset = (0.60 * restGlow).toFixed(3);
        const rGlow1 = (0.70 * restGlow).toFixed(3);
        const rGlow2 = (0.45 * restGlow).toFixed(3);
        const rBloom = (0.07 * restGlow).toFixed(3);
        const restLayers = restGlow > 0
            ? `,\n        inset 0 0 0 1px rgba(${rRgb},${rInset}),\n        0 0 18px -2px rgba(${rRgb},${rGlow1}),\n        0 0 45px -8px rgba(${rRgb},${rGlow2}),\n        inset 0 0 40px 0 rgba(${rRgb},${rBloom})`
            : "";

        const hInset = (0.60 * hoverGlow).toFixed(3);
        const hGlow1 = (0.70 * hoverGlow).toFixed(3);
        const hGlow2 = (0.45 * hoverGlow).toFixed(3);
        const hBloom = (0.07 * hoverGlow).toFixed(3);

        const css = `
.kpi-card {
    transition: box-shadow 200ms ease, transform 200ms ease, border-color 200ms ease;
    box-shadow: ${base}${restLayers};
}
.kpi-card:hover {
    transform: translateY(-2px);
    box-shadow: ${base},
        inset 0 0 0 1px  rgba(${hRgb}, ${hInset}),
        0 0 18px -2px    rgba(${hRgb}, ${hGlow1}),
        0 0 45px -8px    rgba(${hRgb}, ${hGlow2}),
        inset 0 0 40px 0 rgba(${hRgb}, ${hBloom});
}`;
        let styleEl = this.root.querySelector<HTMLStyleElement>("#sc-glow-style");
        if (!styleEl) {
            styleEl = document.createElement("style");
            styleEl.id = "sc-glow-style";
            this.root.appendChild(styleEl);
        }
        styleEl.textContent = css;
    }

    private computeDataHash(): string {
        const d = this.data;
        const dv = this._currentDataView;
        const colSig = (dv?.metadata?.columns as any[])?.map(c =>
            Object.keys(c.roles || {}).join(",") + "=" + (c.displayName || "")
        ).join("|") || "";
        // Column format strings — changing "Data format" on a field changes source.format
        // but not raw values, so without this the hash stays the same and re-render is skipped.
        const fmtSig = (dv?.metadata?.columns as any[])?.map(c => c.format || "").join("|") || "";
        // Exhaustive settings hash — walk every card's slices (SimpleCard) or groups
        // (CompositeCard) and capture every slice's value. Ensures any format-pane
        // change triggers a full re-render (three-tier pipeline §7: when no patch
        // tier exists, the hash MUST cover every setting).
        const settingsSig = this.computeSettingsSig();
        const rowFxSig = d.tableRows.map(r =>
            r.values.map(v => `${v.color}|${v.trackFx}|${v.indFx}|${v.textFx}|${v.bgFx}|${v.barMaxFx ?? ""}`).join(",") +
            `|${r.valColor}|${r.valBgColor}|${r.catColor}|${r.catBgColor}` +
            `|${r.glowColor}|${r.rowEvenBgFx}|${r.rowOddBgFx}|${r.gridlineHFx}|${r.gridlineVFx}`
        ).join("|");
        return `${d.mainTitle}|${d.kpiValueDisplayName}|${d.kpiValue}|${d.kpiFormatted}|` +
            `${d.label1}|${d.label2}|${d.description}|` +
            `${d.alertCount}|${d.alertText}|${d.warningCount}|${d.warningText}|` +
            `${d.targetLabel}|${d.targetValue}|${d.targetGoal}|${d.targetMarker}|` +
            `${d.identifier}|${d.headerTitle}|${d.badge}|${d.status}|` +
            `${d.lineChartTitle}|${d.indicators.map(i => `${i.label}:${i.value}:${i.text ?? ""}`).join(",")}|` +
            `${this.computeTrendHash()}|${d.tableRows.length}|${colSig}|${fmtSig}|${settingsSig}|${rowFxSig}|` +
            `pro=${this.isProUnlocked()}`;
    }

    // Walk the formatting model and stringify every slice's value. Both SimpleCard
    // (.slices) and CompositeCard (.groups[].slices) are handled.
    private computeSettingsSig(): string {
        const cards = (this.fmtSettings as any).cards as any[];
        if (!cards) return "";
        const parts: string[] = [];
        for (const card of cards) {
            const slices: any[] = card.slices ?? (card.groups ?? []).flatMap((g: any) => g.slices ?? []);
            for (const sl of slices) {
                const v = sl?.value;
                if (v == null) parts.push("");
                else if (typeof v === "object") parts.push(String(v.value ?? ""));
                else parts.push(String(v));
            }
        }
        return parts.join("|");
    }

    // ─── Main render ───
    private renderCard(): void {
        this._walkShown = false;   // reset shared install-steps flag for this render pass
        if (this._chipsResizeObserver) {
            this._chipsResizeObserver.disconnect();
            this._chipsResizeObserver = null;
        }
        this.saveChartSvg();
        this.root.innerHTML = "";
        const card = el("div", "sc-card kpi-card", this.root);

        // Preview chip — small muted badge so the user doesn't mistake dummy data for real data
        if (this._isPreview) {
            const chip = el("span", "sc-preview-chip", card);
            chip.textContent = "◌ Preview";
        }

        this.renderHeader(card);
        this.renderBody(card);

        // Compact layout: move the chart element so it sits AFTER the progress bar
        // (user preference — "below the target is better"). Falls back to its natural
        // position (below top-left column) when there's no progress bar.
        if (this.root.classList.contains("sc-compact-chart")) {
            const chart = card.querySelector(".sc-top-right") as HTMLElement | null;
            const progress = card.querySelector(".sc-progress") as HTMLElement | null;
            if (chart && progress && progress.parentElement) {
                progress.parentElement.insertBefore(chart, progress.nextSibling);
            }
        }

        // Safety: clear the chart-rerender flag if no chart path consumed it
        // (e.g. no trendSeries bound). Prevents stale flag leaking to next update.
        this._forceChartRerender = false;
    }

    // ─── HEADER BAR ───
    private renderHeader(card: HTMLElement): void {
        const d = this.data;
        const m = this.mapped;

        // Only render header bar when at least one element will be visible
        const hasLeft  = (m.identifier && !!d.identifier) || (m.headerTitle && !!d.headerTitle) ||
                         (m.alertText  && d.alertCount > 0) || (m.warningText && d.warningCount > 0);
        const hasRight = (m.badge && !!d.badge) || (m.status && !!d.status);
        if (!hasLeft && !hasRight) return;

        const header = el("div", "sc-header", card);

        // Left group
        if (m.identifier && d.identifier) {
            const badge = el("span", "sc-h-id", header);
            badge.textContent = d.identifier;
        }

        if (m.identifier && d.identifier && (m.headerTitle || m.alertText || m.warningText)) {
            el("span", "sc-h-sep", header);
        }

        if (m.headerTitle && d.headerTitle) {
            const terr = el("span", "sc-h-territory", header);
            terr.textContent = d.headerTitle;
        }

        if (m.alertText && d.alertCount > 0) {
            const chip = el("span", "sc-h-chip sc-h-chip-red", header);
            chip.innerHTML = `<span class="sc-h-dot sc-h-dot-red"></span><span class="sc-h-chip-count">${d.alertCount}</span><span class="sc-h-chip-label"> Alert${d.alertCount > 1 ? "s" : ""}</span>`;
            chip.addEventListener("click", () => {
                this.activeDetailPanel = this.activeDetailPanel === "alert" ? "none" : "alert";
                this._skipChartAnimation = true;
                this.renderCard();
            });
        }

        if (m.warningText && d.warningCount > 0) {
            const chip = el("span", "sc-h-chip sc-h-chip-yellow", header);
            chip.innerHTML = `<span class="sc-h-dot sc-h-dot-yellow"></span><span class="sc-h-chip-count">${d.warningCount}</span><span class="sc-h-chip-label"> Warning${d.warningCount > 1 ? "s" : ""}</span>`;
            chip.addEventListener("click", () => {
                this.activeDetailPanel = this.activeDetailPanel === "warning" ? "none" : "warning";
                this._skipChartAnimation = true;
                this.renderCard();
            });
        }

        // Right group
        const right = el("span", "sc-h-right", header);

        if (m.badge && d.badge) {
            const fc = el("span", "sc-h-badge", right);
            const fcLabel = this.resolveLabel("badge", "Badge");
            fc.innerHTML = `${escapeHtml(fcLabel)}: <b>${escapeHtml(d.badge)}</b>`;
        }

        if (m.status && d.status) {
            if (m.badge) el("span", "sc-h-sep", right);
            const st = el("span", "sc-h-status", right);
            st.textContent = d.status;
        }

        // Responsive: hide chip labels first; if still overflowing, hide chips right-to-left
        const checkChipOverflow = () => {
            const chips = Array.from(header.querySelectorAll<HTMLElement>(".sc-h-chip"));
            // Reset: show everything
            chips.forEach(c => {
                c.style.display = "";
                const lbl = c.querySelector<HTMLElement>(".sc-h-chip-label");
                if (lbl) lbl.style.display = "";
            });
            // Step 1: hide labels if overflowing
            if (header.scrollWidth > header.clientWidth + 1) {
                chips.forEach(c => {
                    const lbl = c.querySelector<HTMLElement>(".sc-h-chip-label");
                    if (lbl) lbl.style.display = "none";
                });
            }
            // Step 2: hide chips right-to-left if still overflowing
            if (header.scrollWidth > header.clientWidth + 1) {
                for (let i = chips.length - 1; i >= 0; i--) {
                    chips[i].style.display = "none";
                    if (header.scrollWidth <= header.clientWidth + 1) break;
                }
            }
        };
        requestAnimationFrame(() => {
            checkChipOverflow();
            // Re-check on container resize
            if (this._headerResizeObserver) this._headerResizeObserver.disconnect();
            this._headerResizeObserver = new ResizeObserver(() => checkChipOverflow());
            this._headerResizeObserver.observe(header);
        });
    }

    // ─── BODY ───
    private renderBody(card: HTMLElement): void {
        const body = el("div", "sc-body", card);
        if (this._playBackFade && this.activeDetailPanel === "none") {
            body.classList.add("sc-back-fade");
            this._playBackFade = false;
        }

        // Detail panel overlay
        if (this.activeDetailPanel !== "none") {
            this.renderDetailPanel(body);
            return;
        }

        // Snap mode requires a live (licensed) table — snapping to a lock
        // placeholder is pointless, so fall back to normal layout when locked.
        const snapEnabled = this.fmtSettings.behavior.enableScrollSnap.value === true && this.isProUnlocked();

        if (snapEnabled && this.data.tableRows.length > 0) {
            // ── Snap-scroll mode: card clips, inner wrapper translates ──
            body.classList.add("sc-snap-active");
            // Gesture dots only make sense in snap mode (two-view navigation)
            this.renderGestureDots(body);
            const inner = el("div", "sc-snap-inner", body);

            // Section A: top group + progress bar
            this.renderTopGroup(inner);
            if (this.mapped.targetValue || this.mapped.targetGoal) {
                this.renderProgressBar(inner);
            }

            // Section B: table (snap anchor) — Pro feature
            const tableContainer = el("div", "sc-snap-table-anchor", inner);
            if (!this.isProUnlocked()) tableContainer.appendChild(this.buildFeatureLock("Table"));
            else this.renderTable(tableContainer);

            // ── Snap-scroll state & animation ──
            let isSnapping = false;
            let viewHidden = false;
            let currentY = 0;

            const updateDots = (hidden: boolean) => {
                const dot0 = body.querySelector('[data-dot="0"]');
                const dot1 = body.querySelector('[data-dot="1"]');
                if (dot0) { dot0.className = `sc-g-pill ${hidden ? "inactive" : "active"}`; }
                if (dot1) { dot1.className = `sc-g-pill ${hidden ? "active" : "inactive"}`; }
            };

            const setY = (y: number) => {
                currentY = y;
                inner.style.transform = `translateY(${y}px)`;
            };

            const getSlideAmt = () => {
                const cardTop = body.getBoundingClientRect().top;
                const anchorTop = tableContainer.getBoundingClientRect().top;
                const innerPad = parseFloat(getComputedStyle(inner).paddingTop) || 14;
                return -(anchorTop - cardTop - innerPad);
            };

            const snapAnimate = (from: number, to: number, onDone: () => void) => {
                isSnapping = true;
                const diff = to - from;
                const startTime = performance.now();
                const DURATION = 350;
                const ease = (t: number) => 1 - Math.pow(1 - t, 3); // easeOut cubic
                const step = (now: number) => {
                    const p = Math.min((now - startTime) / DURATION, 1);
                    setY(from + diff * ease(p));
                    if (p < 1) {
                        requestAnimationFrame(step);
                    } else {
                        setY(to);
                        onDone();
                        setTimeout(() => { isSnapping = false; }, 50);
                    }
                };
                requestAnimationFrame(step);
            };

            // Wheel handler
            const s = this.fmtSettings;
            body.addEventListener("wheel", (e: WheelEvent) => {
                if (isSnapping) { e.preventDefault(); return; }

                // Tolerance check
                if (e.deltaY > 0 && !viewHidden && s.behavior.enableSnapTolerance.value === true) {
                    const cRect = body.getBoundingClientRect();
                    const tRect = tableContainer.getBoundingClientRect();
                    const tolerance = s.behavior.snapTolerance.value ?? 20;
                    const visiblePx = Math.max(0, cRect.bottom - tRect.top);
                    if (visiblePx > tolerance && tRect.height > 0) return;
                }

                // Snap down → show table
                if (e.deltaY > 0 && !viewHidden) {
                    e.preventDefault();
                    updateDots(true); snapAnimate(currentY, getSlideAmt(), () => { viewHidden = true; });
                }
                // Snap up → restore top section
                else if (e.deltaY < 0 && viewHidden) {
                    e.preventDefault();
                    updateDots(false); snapAnimate(currentY, 0, () => { viewHidden = false; });
                }
            }, { passive: false });

            // Sync event listeners (for future multi-card)
            body.addEventListener("snap-hide" as any, () => {
                if (viewHidden || isSnapping) return;
                updateDots(true); snapAnimate(currentY, getSlideAmt(), () => { viewHidden = true; });
            });
            body.addEventListener("snap-restore" as any, () => {
                if (!viewHidden || isSnapping) return;
                updateDots(false); snapAnimate(currentY, 0, () => { viewHidden = false; });
            });

        } else {
            // ── Normal mode: direct append, no snap ──
            const content = el("div", "sc-content", body);

            // Section 1: Two-column top
            this.renderTopGroup(content);

            // Section 2: Progress bar
            if (this.mapped.targetValue || this.mapped.targetGoal) {
                this.renderProgressBar(content);
            }

            // Section 3: Table — Pro feature
            if (this.data.tableRows.length > 0) {
                if (!this.isProUnlocked()) content.appendChild(this.buildFeatureLock("Table"));
                else this.renderTable(content);
            }
        }
    }

    // ─── SECTION 1: Two-column top group ───
    private renderTopGroup(content: HTMLElement): void {
        const d = this.data;
        const m = this.mapped;
        const group = el("div", "sc-top-group", content);
        const fitToCol = (this.fmtSettings.indicators.fitToColumn as any)?.value === true;

        // Left column — shrink-wrap to content when the chart is present so the
        // right column fills the freed horizontal space. Independent of fitToColumn,
        // which only controls chip column sizing (max-content vs 1fr).
        const left = el("div", "sc-top-left", group);
        const hasChart = d.trendSeries.length > 0 || d.barSeries.length > 0;
        if (hasChart) left.style.flex = "0 0 auto";

        // Ring mode turns the left column into a row: donut first, then the text stack
        // beside it. `textCol` is what every text child appends to — it IS `left` when the
        // ring is off, so the plain-number DOM stays byte-for-byte what it has always been.
        const ringOn = this.useRing() && m.kpiValue && !!d.kpiFormatted;
        let textCol = left;
        if (ringOn) {
            left.classList.add("sc-has-ring");
            this.renderRing(left, d.kpiPercent!, d.kpiFormatted);
            textCol = el("div", "sc-left-text", left);
        }

        // Main title — auto-derives from kpiValue field displayName when mainTitle role is unbound
        const mainTitleUnits = dropVal(this.fmtSettings.hero.mainTitleDispUnits) || "auto";
        const rawTitleText = (m.mainTitle && d.mainTitle) ? d.mainTitle : (d.kpiValueDisplayName || "");
        const titleText = (m.mainTitle && d.mainTitleRaw != null)
            ? this.dispFmt(d.mainTitleRaw, mainTitleUnits, () => d.mainTitle)
            : rawTitleText;
        if (titleText) {
            const h2 = el("h2", "sc-title-h2", textCol);
            h2.textContent = titleText;
        }

        // KPI gauge — sits below the title
        if (!ringOn && m.kpiValue && d.kpiFormatted) {
            const hero = el("div", "sc-hero", textCol);
            const kpiUnits = dropVal(this.fmtSettings.hero.kpiDispUnits) || "auto";
            const kpiFmt = kpiUnits !== "auto" && kpiUnits !== "none" && d.kpiValue != null
                ? this.dispFmt(d.kpiValue, kpiUnits, v => String(v))
                : d.kpiFormatted;
            this.renderGauge(hero, d.kpiValue, kpiFmt);
        }

        // Labels — below the KPI value
        if (m.label1 || m.label2) {
            const meta = el("div", "sc-title-meta", textCol);
            if (m.label1 && d.label1) {
                const label1Units = dropVal(this.fmtSettings.hero.label1DispUnits) || "auto";
                const label1Text = d.label1Raw != null
                    ? this.dispFmt(d.label1Raw, label1Units, () => d.label1)
                    : d.label1;
                const item = el("span", "sc-title-meta-item sc-meta-region sc-label1-item", meta);
                item.innerHTML = `${ICONS.location} ${escapeHtml(label1Text)}`;
            }
            if (m.label2 && d.label2) {
                const label2Units = dropVal(this.fmtSettings.hero.label2DispUnits) || "auto";
                const label2Text = d.label2Raw != null
                    ? this.dispFmt(d.label2Raw, label2Units, () => d.label2)
                    : d.label2;
                const item = el("span", "sc-title-meta-item sc-meta-segment sc-label2-item", meta);
                item.innerHTML = `${ICONS.briefcase} ${escapeHtml(label2Text)}`;
            }
        }

        // Description
        if (m.description && d.description) {
            const desc = el("div", "sc-desc", textCol);
            desc.textContent = d.description;
        }

        // Indicator chips — priority: per-slot value > global value > hardcoded default.
        // Each indicator reads its own slot, falling back to globalXxx when the slot's
        // override is empty/zero. globalXxx itself falls back to a hardcoded default.
        if (d.indicators.length > 0) {
            const ic = this.fmtSettings.indicators;
            const indSlots = [
                { fontSize: ic.fontSize1,  textColor: ic.textColor1,  labelFontSize: ic.labelFontSize1,  labelColor: ic.labelColor1,  bgColor: ic.bgColor1,  invertDir: ic.invertDir1,  showLabel: ic.showLabel1,  arrowStyle: ic.arrowStyle1,  autoStyle: ic.autoStyle1  },
                { fontSize: ic.fontSize2,  textColor: ic.textColor2,  labelFontSize: ic.labelFontSize2,  labelColor: ic.labelColor2,  bgColor: ic.bgColor2,  invertDir: ic.invertDir2,  showLabel: ic.showLabel2,  arrowStyle: ic.arrowStyle2,  autoStyle: ic.autoStyle2  },
                { fontSize: ic.fontSize3,  textColor: ic.textColor3,  labelFontSize: ic.labelFontSize3,  labelColor: ic.labelColor3,  bgColor: ic.bgColor3,  invertDir: ic.invertDir3,  showLabel: ic.showLabel3,  arrowStyle: ic.arrowStyle3,  autoStyle: ic.autoStyle3  },
                { fontSize: ic.fontSize4,  textColor: ic.textColor4,  labelFontSize: ic.labelFontSize4,  labelColor: ic.labelColor4,  bgColor: ic.bgColor4,  invertDir: ic.invertDir4,  showLabel: ic.showLabel4,  arrowStyle: ic.arrowStyle4,  autoStyle: ic.autoStyle4  },
                { fontSize: ic.fontSize5,  textColor: ic.textColor5,  labelFontSize: ic.labelFontSize5,  labelColor: ic.labelColor5,  bgColor: ic.bgColor5,  invertDir: ic.invertDir5,  showLabel: ic.showLabel5,  arrowStyle: ic.arrowStyle5,  autoStyle: ic.autoStyle5  },
                { fontSize: ic.fontSize6,  textColor: ic.textColor6,  labelFontSize: ic.labelFontSize6,  labelColor: ic.labelColor6,  bgColor: ic.bgColor6,  invertDir: ic.invertDir6,  showLabel: ic.showLabel6,  arrowStyle: ic.arrowStyle6,  autoStyle: ic.autoStyle6  },
                { fontSize: ic.fontSize7,  textColor: ic.textColor7,  labelFontSize: ic.labelFontSize7,  labelColor: ic.labelColor7,  bgColor: ic.bgColor7,  invertDir: ic.invertDir7,  showLabel: ic.showLabel7,  arrowStyle: ic.arrowStyle7,  autoStyle: ic.autoStyle7  },
                { fontSize: ic.fontSize8,  textColor: ic.textColor8,  labelFontSize: ic.labelFontSize8,  labelColor: ic.labelColor8,  bgColor: ic.bgColor8,  invertDir: ic.invertDir8,  showLabel: ic.showLabel8,  arrowStyle: ic.arrowStyle8,  autoStyle: ic.autoStyle8  },
                { fontSize: ic.fontSize9,  textColor: ic.textColor9,  labelFontSize: ic.labelFontSize9,  labelColor: ic.labelColor9,  bgColor: ic.bgColor9,  invertDir: ic.invertDir9,  showLabel: ic.showLabel9,  arrowStyle: ic.arrowStyle9,  autoStyle: ic.autoStyle9  },
                { fontSize: ic.fontSize10, textColor: ic.textColor10, labelFontSize: ic.labelFontSize10, labelColor: ic.labelColor10, bgColor: ic.bgColor10, invertDir: ic.invertDir10, showLabel: ic.showLabel10, arrowStyle: ic.arrowStyle10, autoStyle: ic.autoStyle10 },
            ];
            const gAutoStyle  = ic.globalAutoStyle?.value !== false;
            const gFs         = ic.globalFontSize.value;
            const gTextColor  = clrVal(ic.globalTextColor);
            const gLblFs      = ic.globalLabelFontSize.value;
            const gLblColor   = clrVal(ic.globalLabelColor);
            const gBg         = clrVal(ic.globalBgColor);
            const gShowLabel  = ic.globalShowLabel.value !== false;
            const gInvert     = ic.globalInvertDir.value === true;
            const gArrowStyle = dropVal(ic.globalArrowStyle) || "triangles";
            const chips = el("div", "sc-chips", textCol);
            d.indicators.forEach((ind, idx) => {
                const fc = idx < indSlots.length ? indSlots[idx] : null;
                // Per-chip effective autoStyle: global is the master kill switch; per-slot can turn off individually
                // Unparseable text has no direction → plain chip, no arrow.
                const chipAutoStyle = gAutoStyle && (fc?.autoStyle?.value !== false) && !ind.neutral;
                const slotInvert = fc?.invertDir?.value === true;
                const invertDir  = slotInvert || gInvert;
                const isUp = invertDir ? ind.value < 0 : ind.value > 0;
                const isDown = invertDir ? ind.value > 0 : ind.value < 0;

                // When autoStyle is off: plain chip — no direction-based bg/text class, no arrow
                const chipClass = chipAutoStyle
                    ? `sc-chip ${isUp ? "sc-chip-up" : isDown ? "sc-chip-down" : "sc-chip-up"}`
                    : "sc-chip sc-chip-plain";
                const chip = el("div", chipClass, chips);

                let arrow = "";
                if (chipAutoStyle) {
                    const perArrow = fc ? dropVal(fc.arrowStyle) : "";
                    const arrowStyle = perArrow || gArrowStyle;
                    const svgGlyphs = SVG_ARROW_ICONS[arrowStyle];
                    const glyphs = svgGlyphs ?? ARROW_GLYPHS[arrowStyle] ?? ARROW_GLYPHS["triangles"];
                    arrow = isUp ? glyphs[0] : isDown ? glyphs[1] : glyphs[2];
                }

                const manualColor = (fc ? clrVal(fc.textColor) : "") || gTextColor;
                const valColor = manualColor || (!chipAutoStyle ? this.theme.text1 : "");
                const lblColor = (fc ? clrVal(fc.labelColor) : "") || gLblColor;
                const slotFs    = fc?.fontSize?.value || 0;
                const slotLblFs = fc?.labelFontSize?.value || 0;
                const effFs    = slotFs    > 0 ? slotFs    : gFs;
                const effLblFs = slotLblFs > 0 ? slotLblFs : gLblFs;
                const valFs = effFs    ? (effFs    * this.textScale) + "px" : "";
                const lblFs = effLblFs ? (effLblFs * this.textScale) + "px" : "";
                const bg = (fc ? clrVal(fc.bgColor) : "") || gBg;

                const lblStyle = (lblColor ? `color:${lblColor};` : "") + (lblFs ? `font-size:${lblFs};` : "");
                const valStyle = (valColor ? `color:${valColor};` : "") + (valFs ? `font-size:${valFs};` : "");

                // Direction-based text class only when autoStyle on
                const valClass = chipAutoStyle
                    ? (isUp ? "sc-chip-val-up" : isDown ? "sc-chip-val-down" : "sc-chip-val-up")
                    : "sc-chip-val";

                const showLabel = gShowLabel && (fc?.showLabel?.value !== false);
                chip.innerHTML = (showLabel ? `<span class="sc-chip-label" style="${lblStyle}">${escapeHtml(ind.label)}</span>` : "") +
                    `<span class="${valClass}" style="${valStyle}">${arrow ? arrow + " " : ""}${escapeHtml(ind.text ?? this.fmtIndicator(idx, Math.abs(ind.value)))}</span>`;
                if (bg) chip.style.background = bg;

            });

            // Apply per-column widths from the column-width selector.
            const cols = Math.max(1, Math.min(10, ic.columns.value ?? 2));
            const cwSlots = [
                ic.colWidth1, ic.colWidth2, ic.colWidth3, ic.colWidth4, ic.colWidth5,
                ic.colWidth6, ic.colWidth7, ic.colWidth8, ic.colWidth9, ic.colWidth10,
            ];
            const colWidths = Array.from({ length: cols }, (_, c) => {
                const w = (cwSlots[c]?.value as number) ?? 0;
                if (w > 0) return `${w * this.scale}px`;
                return fitToCol ? "max-content" : "1fr";
            });
            if (fitToCol || colWidths.some(w => w !== "1fr")) {
                chips.style.gridTemplateColumns = colWidths.join(" ");
            }

            this.attachChipsObserver(chips);
        }

        // Right column (chart) — Pro feature. When unlicensed, render a lock
        // placeholder in place of the chart; the rest of the card stays live.
        if (hasChart) {
            const right = el("div", "sc-top-right", group);
            if (!this.isProUnlocked()) {
                right.appendChild(this.buildFeatureLock("Line chart"));
            } else {
                // Force a synchronous reflow so flex layout commits and right.clientWidth
                // is non-zero before renderChart reads it for the SVG viewBox.
                // Without this, the chart renders at a fallback width, the browser paints
                // the wrong-size frame, then a RAF correction clears + re-renders —
                // producing the visible "disappear for a frame" flash on resize.
                void right.offsetWidth;
                this.restoreOrRenderChart(right);
            }
        }
    }

    // ─── GAUGE ───
    private renderGauge(parent: HTMLElement, value: number | null, formatted: string): void {
        const t = this.theme;
        const fmtColor = clrVal(this.fmtSettings.hero.kpiColor);
        const wrap = el("div", "sc-gauge", parent);

        const color = fmtColor || t.text1;

        // Value text — uses pre-formatted string so PBI format strings (currency, %, date, text) apply.
        const valEl = el("div", "sc-gauge-val sc-gauge-val-solo", wrap);
        valEl.textContent = formatted;
        valEl.style.color = color;
        const fs = (this.fmtSettings.hero.kpiFontSize.value || 31) * this.textScale;
        valEl.style.fontSize = fs + "px";
    }

    /** True when the hero should draw the donut instead of a bare number.
     *  Style "auto" + a percent-formatted KPI field is the only combination that qualifies —
     *  a non-percent value has no 0-100 scale to fill an arc with, so it stays a plain number. */
    private useRing(): boolean {
        const style = dropVal(this.fmtSettings.hero.kpiStyle) || "auto";
        return style === "auto" && this.data.kpiIsPercent && this.data.kpiPercent != null;
    }

    // ─── RING (percent donut) ───
    private renderRing(parent: HTMLElement, pct: number, formatted: string): void {
        const t = this.theme;
        const h = this.fmtSettings.hero;
        const size  = Math.max(24, (h.ringSize.value || 96)) * this.scale;
        // Cap thickness at 45% of the radius so a heavy stroke can never swallow the hole.
        const thick = clamp((h.ringThickness.value || 10) * this.scale, 1, size * 0.45);
        const arcColor   = clrVal(h.ringColor) || clrVal(h.kpiColor) || t.blue;
        const trackColor = clrVal(h.ringTrackColor) || t.border;
        const r = (size - thick) / 2;
        const circ = 2 * Math.PI * r;
        const frac = clamp(pct, 0, 100) / 100;

        const wrap = el("div", "sc-ring", parent);
        wrap.style.width = size + "px";
        wrap.style.height = size + "px";

        // SVG built node-by-node — innerHTML is unavailable in the PBI sandbox (§6.1).
        const svg = svgEl("svg", {
            width: String(size), height: String(size),
            viewBox: `0 0 ${size} ${size}`,
            class: "sc-ring-svg",
        });
        const base = { cx: String(size / 2), cy: String(size / 2), r: String(r), fill: "none", "stroke-width": String(thick) };
        svg.appendChild(svgEl("circle", { ...base, stroke: trackColor, class: "sc-ring-track" }));
        svg.appendChild(svgEl("circle", {
            ...base,
            stroke: arcColor,
            class: "sc-ring-arc",
            "stroke-linecap": h.ringRoundCaps.value !== false ? "round" : "butt",
            "stroke-dasharray": String(circ),
            // A full circle must not leave a hairline gap under a round cap, so 100% offsets to 0.
            "stroke-dashoffset": String(circ * (1 - frac)),
            transform: `rotate(-90 ${size / 2} ${size / 2})`,
        }));
        wrap.appendChild(svg);

        const valEl = el("div", "sc-ring-val", wrap);
        valEl.textContent = formatted;
        valEl.style.color = clrVal(h.kpiColor) || t.text1;
        // Shrink the label to fit the hole: usable chord ~78% of the inner diameter,
        // with ~0.58em average glyph width for the bold face. Never grows past the set size.
        const inner = size - thick * 2;
        const requested = (h.kpiFontSize.value || 31) * this.textScale;
        const budget = formatted.length > 0 ? (inner * 0.78) / (formatted.length * 0.58) : requested;
        valEl.style.fontSize = Math.max(8, Math.min(requested, budget)) + "px";
    }

    // ─── CHART ENGINE ───

    private readonly SERIES_COLORS = ["#60a5fa", "#4ade80", "#a78bfa"];
    private readonly BAR_COLORS    = ["#60a5fa", "#4ade80", "#a78bfa"];

    private computeTrendHash(): string {
        const d = this.data;
        // Captures: series count, series names, X values, Y values, X-axis type
        // Any change to data, x-axis field swap, measure add/remove triggers erase→redraw
        const serHash = d.trendSeries.map(s =>
            `L:${s.name}:${s.points.map(p => `${p.x instanceof Date ? p.x.getTime() : p.x}=${p.y}`).join(",")}`
        ).join("|");
        const barHash = d.barSeries.map(s =>
            `B:${s.name}:${s.points.map(p => `${p.x instanceof Date ? p.x.getTime() : p.x}=${p.y}`).join(",")}`
        ).join("|");
        return serHash + "||" + barHash;
    }

    private computeChartSettingsSig(): string {
        const c = this.fmtSettings.chart;
        return JSON.stringify([
            clrVal(c.globalLineColor), dropVal(c.globalLineStyle), c.globalAreaOpacity.value,
            c.lineSecondYAxisAll.value,
            clrVal(c.lineColor1), dropVal(c.lineStyle1), c.areaOpacity1.value, c.followGlowColor1.value, c.lineSecondYAxis1.value,
            clrVal(c.lineColor2), dropVal(c.lineStyle2), c.areaOpacity2.value, c.followGlowColor2.value, c.lineSecondYAxis2.value,
            clrVal(c.lineColor3), dropVal(c.lineStyle3), c.areaOpacity3.value, c.followGlowColor3.value, c.lineSecondYAxis3.value,
            clrVal(c.globalBarColor), c.globalBarOpacity.value, c.globalBarWidth.value, dropVal(c.globalBarType), c.barTypePattern?.value ?? "", c.barSecondYAxisAll.value,
            c.upperRadius.value, c.lowerRadius.value,
            clrVal(c.barColor1), c.barOpacity1.value, c.barWidth1.value, c.followGlowColorBar1.value, c.barSecondYAxis1.value, c.upperRadius1.value, c.lowerRadius1.value,
            clrVal(c.barColor2), c.barOpacity2.value, c.barWidth2.value, c.followGlowColorBar2.value, c.barSecondYAxis2.value, c.upperRadius2.value, c.lowerRadius2.value,
            clrVal(c.barColor3), c.barOpacity3.value, c.barWidth3.value, c.followGlowColorBar3.value, c.barSecondYAxis3.value, c.upperRadius3.value, c.lowerRadius3.value,
            c.categorySpace.value, c.barOverlap.value,
            c.showXAxis.value, c.showYAxis.value, c.showXLabels.value, c.xLabelSize.value,
            c.showYLabels.value, c.yLabelSize.value, c.showSecondYLabel.value, c.showSecondYLine.value,
            c.showDataPoints.value, c.dataPointRadius.value,
            clrVal(c.titleColor), c.titleFontSize.value,
            c.showLegend.value, c.legendFontSize.value,
            dropVal(c.placement),
        ]);
    }

    private saveChartSvg(): void {
        const wrap = this.root.querySelector(".sc-mini-chart") as HTMLElement | null;
        const svg = wrap?.querySelector("svg") as SVGSVGElement | null;
        if (svg && !(svg as any).dataset.erasing) {
            // Store rendered dimensions so restoreOrRenderChart can detect layout changes
            // (e.g., resize or progress bar toggled) that would make the saved viewBox stale.
            (svg as any).dataset.renderedH = String(wrap?.clientHeight || 0);
            (svg as any).dataset.renderedW = String(wrap?.clientWidth  || 0);
            this._savedChartSvg = svg;
            // Use the pre-parse hash (captured BEFORE this.data was updated)
            // so the comparison in restoreOrRenderChart detects the change
            this._savedTrendHash = this._preParseTrendHash;
        }
    }

    private restoreOrRenderChart(container: HTMLElement): void {
        const d = this.data;
        // Header — title only (last-value number removed; space given back to the chart).
        // Skip the header block entirely when there's no meaningful title so the chart
        // claims the full vertical slot.
        const titleText = d.lineChartTitle || this.resolveLabel("lineChartTitle", "");
        if (titleText) {
            const header = el("div", "sc-mini-chart-header", container);
            const title = el("span", "sc-mini-chart-title", header);
            title.textContent = titleText;
        }

        // Legend (if multi-series — bars + lines combined)
        if (this.fmtSettings.chart.showLegend.value && d.trendSeries.length + d.barSeries.length > 1) {
            this.renderLegend(container);
        }

        const chartWrap = el("div", "sc-mini-chart", container);
        const newHash = this.computeTrendHash();

        // Chart-only settings (line color/style/opacity, axes, points, title) changed:
        // cached SVG has stale visuals. Invalidate so we re-render without animation
        // (data didn't change). Skip when a legend toggle / forced re-render is pending —
        // those branches handle their own animation/state.
        const newChartSettingsSig = this.computeChartSettingsSig();
        if (newChartSettingsSig !== this._savedChartSettingsSig) {
            if (this._savedChartSvg && !this._pendingLegendToggle && !this._forceChartRerender) {
                this._savedChartSvg = null;
                this._skipChartAnimation = true;
            }
            this._savedChartSettingsSig = newChartSettingsSig;
        }

        const skipAnim = this._skipChartAnimation;
        this._skipChartAnimation = false;

        // Invalidate saved SVG if the chart height changed since it was rendered.
        // Height changes when a structural sibling is added/removed (e.g., progress bar
        // toggled) while data stays the same (would otherwise take Branch 1 and restore
        // the old SVG into a shorter container — "meet" aspect-ratio scaling then compresses
        // the chart horizontally, creating centered empty space on both sides).
        // Always set chartWrap height before branch decisions so the SVG element height
        // matches the viewBox H regardless of which branch runs (fresh render or restore).
        const _sH = (this.fmtSettings.chart.chartHeight?.value as number) || 0;
        if (_sH > 0) {
            const _fixedH = Math.max(60, Math.round(_sH * this.scale));
            chartWrap.style.flex   = "0 0 " + _fixedH + "px";  // flex-basis controls height; height prop is ignored by flex
            chartWrap.style.height = "";
        } else {
            chartWrap.style.flex   = "";   // CSS flex:1 takes over — fills remaining space
            chartWrap.style.height = "";
            void container.offsetHeight;
        }

        if (this._savedChartSvg) {
            const savedH = parseFloat((this._savedChartSvg as any).dataset?.renderedH || "0");
            if (savedH > 0) {
                let _expectedH: number;
                if (_sH > 0) {
                    _expectedH = Math.max(60, Math.round(_sH * this.scale));
                } else {
                    _expectedH = Math.max(60, chartWrap.clientHeight || 250);
                }
                if (Math.abs(savedH - _expectedH) > 5) {
                    this._savedChartSvg = null;   // height changed → render fresh
                }
            }
            // Also invalidate if width changed — stale viewBox W + preserveAspectRatio:none
            // causes circles to stretch horizontally when the saved SVG is restored into
            // a wider/narrower container.
            if (this._savedChartSvg) {
                const savedW = parseFloat((this._savedChartSvg as any).dataset?.renderedW || "0");
                const expectedW = Math.max(80, chartWrap.clientWidth || 80);
                if (savedW > 0 && Math.abs(savedW - expectedW) > 10) {
                    this._savedChartSvg = null;   // width changed → render fresh
                }
            }
        }

        // On viewport change (resize): force full re-render so the chart recomputes
        // its dimensions. Skip the draw animation — rapid resize events replace the
        // chart faster than it can animate, leaving a partial line stuck mid-draw.
        if (this._forceChartRerender) {
            this._forceChartRerender = false;
            this._savedChartSvg = null;
            this._savedTrendHash = "";
            this.renderChart(chartWrap, true);      // skipAnimation = true
            // attachResizeObserver removed — chart size is settings-driven, not container-driven.
            return;
        }

        // Per-series legend toggle — animate only the toggled series
        if (this._pendingLegendToggle) {
            const toggle = this._pendingLegendToggle;
            this._pendingLegendToggle = null;
            const anim = this.fmtSettings.chart;
            const eraseSpeed = anim.lineEraseSpeed.value || 300;
            const drawSpeed = anim.lineDrawSpeed.value || 600;

            if (toggle.action === "hide" && this._savedChartSvg) {
                const oldSvg = this._savedChartSvg;
                this._savedChartSvg = null;
                chartWrap.appendChild(oldSvg);
                const clipRect = this.findSeriesClipRect(oldSvg, toggle.name);
                const group = this.findSeriesGroup(oldSvg, toggle.name);
                if (clipRect && group && anim.enableAnimation.value) {
                    const w0 = parseFloat(clipRect.getAttribute("width") || "0");
                    this.animateClipRectWidth(clipRect, w0, 0, eraseSpeed, () => {
                        if (group.parentNode) group.parentNode.removeChild(group);
                    });
                } else if (group) {
                    group.parentNode?.removeChild(group);
                }
                // attachResizeObserver removed — chart size is settings-driven, not container-driven.
                return;
            }

            if (toggle.action === "show") {
                this._savedChartSvg = null;
                this.renderChart(chartWrap, true);
                if (anim.enableAnimation.value) {
                    const newSvg = chartWrap.querySelector("svg") as SVGSVGElement | null;
                    const clipRect = newSvg ? this.findSeriesClipRect(newSvg, toggle.name) : null;
                    if (clipRect) {
                        const fullW = parseFloat(clipRect.getAttribute("width") || "0");
                        clipRect.setAttribute("width", "0");
                        this.animateClipRectWidth(clipRect, 0, fullW, drawSpeed, () => {});
                    }
                }
                // attachResizeObserver removed — chart size is settings-driven, not container-driven.
                return;
            }
        }

        if (skipAnim) {
            // Panel toggle — render chart quietly, no animation
            this._savedChartSvg = null;
            this.renderChart(chartWrap, true);
        } else if (this._savedChartSvg && newHash === this._savedTrendHash) {
            // Branch 1: non-data update (settings only) — restore SVG instantly, no animation
            chartWrap.appendChild(this._savedChartSvg);
            this._savedChartSvg = null;
        } else if (this._savedChartSvg && newHash !== this._savedTrendHash) {
            // Branch 2: data changed — erase → redraw
            const oldSvg = this._savedChartSvg;
            this._savedChartSvg = null;
            const anim = this.fmtSettings.chart;
            const xType = this.detectXAxisType();
            const eraseSpeed = xType === "string"
                ? (anim.barResizeSpeed.value || 400)
                : (anim.lineEraseSpeed.value || 300);
            if (anim.enableAnimation.value) {
                this._chartGeneration++;
                const gen = this._chartGeneration;
                chartWrap.appendChild(oldSvg);
                this.animateErase(oldSvg, eraseSpeed, gen, () => {
                    if (this._chartGeneration !== gen) return;
                    chartWrap.innerHTML = "";
                    this.renderChart(chartWrap);
                });
            } else {
                this.renderChart(chartWrap);
            }
        } else {
            // Branch 3: first render — draw animation plays inside renderChart
            this.renderChart(chartWrap);
        }

        this.attachResizeObserver(chartWrap);
    }

    private detectXAxisType(): "date" | "number" | "string" {
        const s = this.data.trendSeries[0];
        if (!s || s.points.length === 0) return "string";
        const x = s.points[0].x;
        if (x instanceof Date) return "date";
        if (typeof x === "number" || (typeof x === "string" && !isNaN(Number(x)) && x.length <= 4)) return "number";
        return "string";
    }

    private renderChart(chartWrap: HTMLElement, skipAnimation: boolean = false): void {
        const d = this.data;
        const hasLines = d.trendSeries.length > 0;
        const hasBars  = d.barSeries.length > 0;
        if (!hasLines && !hasBars) return;

        // Chart height: 0 = fill available height (CSS 100%), positive = fixed px (zoom-scaled).
        const settingsH = (this.fmtSettings.chart.chartHeight?.value as number) || 0;
        let chartH: number;
        if (settingsH > 0) {
            chartH = Math.max(60, Math.round(settingsH * this.scale));
            chartWrap.style.flex   = "0 0 " + chartH + "px";
            chartWrap.style.height = "";
        } else {
            chartWrap.style.flex   = "";
            chartWrap.style.height = "";
            void chartWrap.parentElement?.offsetHeight;
            chartH = Math.max(60, chartWrap.clientHeight || 250);
        }


        const xType = this.detectXAxisType();

        if (hasBars && hasLines) {
            this.renderComboChart(chartWrap, chartH, skipAnimation, xType);
        } else if (hasBars) {
            this.renderBarChart(chartWrap, chartH, skipAnimation);
        } else {
            this.renderLineChart(chartWrap, chartH, skipAnimation, xType);
        }
    }

    // Priority for all three: per-series (if set) > global > hardcoded default
    private getSeriesColor(idx: number): string {
        const fc = this.fmtSettings.chart;
        const slotPicker = [fc.lineColor1, fc.lineColor2, fc.lineColor3][idx];
        const slot = slotPicker ? clrVal(slotPicker) : "";
        const global = clrVal(fc.globalLineColor);
        return slot || global || this.SERIES_COLORS[idx % 3];
    }

    private getBarColor(idx: number): string {
        const fc = this.fmtSettings.chart;
        const slots = [fc.barColor1, fc.barColor2, fc.barColor3];
        return clrVal(slots[idx]) || clrVal(fc.globalBarColor) || this.BAR_COLORS[idx % 3];
    }
    private getBarOpacity(idx: number): number {
        const fc = this.fmtSettings.chart;
        const slots = [fc.barOpacity1, fc.barOpacity2, fc.barOpacity3];
        const v = slots[idx]?.value ?? 0;
        return ((v > 0 ? v : fc.globalBarOpacity.value) ?? 80) / 100;
    }
    private getBarRadius(idx: number): { upper: number; lower: number } {
        const fc = this.fmtSettings.chart;
        const uSlots = [fc.upperRadius1, fc.upperRadius2, fc.upperRadius3];
        const lSlots = [fc.lowerRadius1, fc.lowerRadius2, fc.lowerRadius3];
        const uPer = uSlots[idx]?.value ?? -1;
        const lPer = lSlots[idx]?.value ?? -1;
        const upper = Math.max(0, (uPer >= 0 ? uPer : (fc.upperRadius.value ?? 0)) * this.scale);
        const lower = Math.max(0, (lPer >= 0 ? lPer : (fc.lowerRadius.value ?? 0)) * this.scale);
        return { upper, lower };
    }
    // Returns true if the given bar series index maps to secondary Y axis
    private barOnY2(si: number): boolean {
        const fc = this.fmtSettings.chart;
        const perToggles = [fc.barSecondYAxis1, fc.barSecondYAxis2, fc.barSecondYAxis3];
        return (perToggles[si]?.value ?? false) || fc.barSecondYAxisAll.value;
    }
    // Returns true if the given line series index maps to secondary Y axis
    private lineOnY2(si: number): boolean {
        const fc = this.fmtSettings.chart;
        const perToggles = [fc.lineSecondYAxis1, fc.lineSecondYAxis2, fc.lineSecondYAxis3];
        return (perToggles[si]?.value ?? true) || fc.lineSecondYAxisAll.value;
    }

    private getSeriesStyle(idx: number): string {
        const fc = this.fmtSettings.chart;
        const slotDD = [fc.lineStyle1, fc.lineStyle2, fc.lineStyle3][idx];
        const slotRaw = slotDD ? dropVal(slotDD) : "";
        // "auto" sentinel = inherit from global
        const slot = slotRaw === "auto" ? "" : slotRaw;
        const global = dropVal(fc.globalLineStyle);
        return slot || global || "solid";
    }

    private getAreaOpacity(idx: number): number {
        const fc = this.fmtSettings.chart;
        const slotNum = [fc.areaOpacity1, fc.areaOpacity2, fc.areaOpacity3][idx];
        const slotVal = slotNum?.value ?? 0;
        const globalVal = fc.globalAreaOpacity?.value ?? 20;
        return (slotVal > 0 ? slotVal : globalVal) / 100;
    }

    private computeYTicks(yMin: number, yMax: number, maxTicks: number = 4): number[] {
        const range = yMax - yMin || 1;
        const rawStep = range / maxTicks;
        const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
        const norm = rawStep / mag;
        const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
        const step = nice * mag;
        const start = Math.floor(yMin / step) * step;
        const end = Math.ceil(yMax / step) * step;
        const ticks: number[] = [];
        for (let v = start; v <= end + step * 0.5; v += step) ticks.push(v);
        return ticks;
    }

    private computeXDateTicks(xMinMs: number, xMaxMs: number, maxTicks: number = 6): number[] {
        const DAY = 86400000;
        const range = xMaxMs - xMinMs;
        const interval = range < 2 * DAY        ? DAY / 24   // hourly
                       : range < 14 * DAY       ? DAY        // daily
                       : range < 60 * DAY       ? 7 * DAY    // weekly
                       : range < 730 * DAY      ? 30 * DAY   // ~monthly
                       : range < 3650 * DAY     ? 91 * DAY   // ~quarterly
                       :                          365 * DAY;  // yearly
        const start = Math.ceil(xMinMs / interval) * interval;
        const ticks: number[] = [];
        for (let t = start; t <= xMaxMs && ticks.length < maxTicks; t += interval) ticks.push(t);
        return ticks;
    }

    private renderLineChart(chartWrap: HTMLElement, chartH: number, skipAnimation: boolean = false, xType: "date" | "number" | "string" = "string"): void {
        const d = this.data;
        const t = this.theme;
        const fc = this.fmtSettings.chart;
        const visibleSeries = d.trendSeries.filter(s => !this._hiddenMeasures.has(s.name));
        if (visibleSeries.length === 0) return;

        const showXAxis = fc.showXAxis.value;
        const showYAxis = fc.showYAxis.value;
        const showXLabels = fc.showXLabels.value;
        const xLabelSizeNum = fc.xLabelSize.value || 7;
        const xLabelSize = String(xLabelSizeNum);
        const showYLabels = fc.showYLabels.value;
        const yLabelSizeNum = fc.yLabelSize.value || 7;
        const yLabelSize = String(yLabelSizeNum);
        const showDots = fc.showDataPoints.value;
        const dotR = fc.dataPointRadius.value || 3;

        // Dual Y-axis: must be computed before layout so padR is correct
        const hasY2 = visibleSeries.some((s, si) => {
            const origIdx = d.trendSeries.indexOf(s);
            return this.lineOnY2(origIdx);
        });
        const showSecondYLabel = showYLabels && fc.showSecondYLabel.value && hasY2;
        const showSecondYLine  = fc.showSecondYLine.value && hasY2;

        // viewBox width = real container width so paths/circles/text render 1:1
        // (defaults to 80 on first render before layout settles)
        const W = Math.max(80, Math.round(chartWrap.clientWidth || 80)), H = chartH;
        const padL = showYLabels ? Math.round(yLabelSizeNum * 3.5 + 2) : 2;
        const charW = 5 * this.textScale;
        const padR = showSecondYLabel ? Math.round(yLabelSizeNum * 4.0 + 4) : 4;
        const padT = showYLabels ? Math.round(yLabelSizeNum * 0.9 + 3) : 6;
        const padB = showXLabels ? Math.round(xLabelSizeNum * 2.0 + 4) : 4;
        const plotW = W - padL - padR;
        const plotH = H - padT - padB;
        if (plotW <= 0 || plotH <= 0) return;

        // ── X-axis continuous / categorical / pan setup ──────────────────────────
        const refPts = visibleSeries[0].points;
        const isContinuous = xType === "date" || xType === "number";

        // X-value → number (epoch ms for dates, parsed float for numbers)
        const xToNum = (x: string | Date): number => {
            if (x instanceof Date) return x.getTime();
            const n = parseFloat(String(x));
            return isNaN(n) ? 0 : n;
        };

        // X domain (continuous mode only)
        let xMin = 0, xMax = 1, xRange = 1;
        if (isContinuous) {
            const xNums = refPts.map(p => xToNum(p.x));
            xMin = Math.min(...xNums);
            xMax = Math.max(...xNums);
            xRange = xMax - xMin || 1;
        }

        // Pan mode: categorical labels overflow -OR- continuous axis data is too dense to read
        const maxLabelLen = refPts.length > 0
            ? Math.max(...refPts.map(p => this.fmtX(p.x).length))
            : 4;
        const minPtSpacing = maxLabelLen * charW + 6;   // min px per label slot
        // Pan activates when labels would crowd — same label-width threshold for both modes.
        const catNeedsPan = !isContinuous && (refPts.length * minPtSpacing > plotW);
        const contNeedsPan = isContinuous && refPts.length > 1 && ((refPts.length - 1) * minPtSpacing > plotW);
        const needsPan = catNeedsPan || contNeedsPan;
        const naturalW = needsPan
            ? Math.round((isContinuous ? refPts.length - 1 : refPts.length) * minPtSpacing) + padL + padR
            : W;
        this._chartPanX = needsPan
            ? Math.max(0, Math.min(this._chartPanX, naturalW - W))
            : 0;

        // effectiveW = full SVG width (wider than W when pan mode)
        const effectiveW = naturalW;
        const effectivePlotW = effectiveW - padL - padR;

        // Horizontal inset: keeps edge data point circles and endpoint glow inside the clipPath.
        // Without this the first/last circles sit exactly on the clipPath boundary — half clipped.
        const hPad = Math.max(dotR + 3, 8);
        // Unified xScale: takes (value, index) — continuous uses value, categorical uses index
        const xScale = (pt: string | Date, i: number): number => isContinuous
            ? padL + hPad + ((xToNum(pt) - xMin) / xRange) * (effectivePlotW - 2 * hPad)
            : padL + hPad + (refPts.length > 1 ? (i / (refPts.length - 1)) * (effectivePlotW - 2 * hPad) : (effectivePlotW - 2 * hPad) / 2);
        // ─────────────────────────────────────────────────────────────────────

        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", `0 0 ${effectiveW} ${H}`);
        svg.setAttribute("preserveAspectRatio", "none");
        svg.style.width = needsPan ? effectiveW + "px" : "100%";
        svg.style.height = "100%";
        if (needsPan) svg.style.transform = `translateX(-${this._chartPanX}px)`;

        const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
        svg.appendChild(defs);

        // Dual Y domain: Y1 (lines with lineOnY2=false), Y2 (lines with lineOnY2=true)
        let y1All: number[] = [], y2All: number[] = [];
        visibleSeries.forEach((s, si) => {
            const origIdx = d.trendSeries.indexOf(s);
            const onY2 = this.lineOnY2(origIdx);
            s.points.forEach(p => { (onY2 ? y2All : y1All).push(p.y); });
        });
        if (y1All.length === 0) y1All = [0, 1];
        if (y2All.length === 0) y2All = [0, 1];
        const y1Min = Math.min(0, ...y1All), y1Max = Math.max(0, ...y1All);
        const y2Min = Math.min(0, ...y2All), y2Max = Math.max(0, ...y2All);
        // 5 % top buffer so dots/line at the data-max never sit flush against the top edge.
        const ticks1 = this.computeYTicks(y1Min, y1Max * 1.05);
        const ticks2 = this.computeYTicks(y2Min, y2Max * 1.05);
        const y1Lo = ticks1[0], y1Hi = ticks1[ticks1.length - 1];
        const y2Lo = ticks2[0], y2Hi = ticks2[ticks2.length - 1];
        const y1Range = y1Hi - y1Lo || 1, y2Range = y2Hi - y2Lo || 1;
        const yScale1 = (v: number) => padT + plotH - ((v - y1Lo) / y1Range) * plotH;
        const yScale2 = (v: number) => padT + plotH - ((v - y2Lo) / y2Range) * plotH;
        const yScaleFor = (v: number, origIdx: number) => this.lineOnY2(origIdx) ? yScale2(v) : yScale1(v);

        // Y1 axis line (left)
        if (showYAxis) {
            svg.appendChild(svgEl("line", {
                x1: String(padL), y1: String(padT), x2: String(padL), y2: String(padT + plotH),
                stroke: t.text5, "stroke-width": "0.8",
            }));
        }

        // Y1 labels (left)
        if (showYLabels) {
            for (const tick of ticks1) {
                const txt = svgEl("text", {
                    x: String(padL - 3), y: String(yScale1(tick) + 3),
                    "text-anchor": "end", "font-size": yLabelSize, fill: t.text5, "font-family": "Segoe UI",
                });
                txt.textContent = this.fmtYAxisTick(y1Hi, tick);
                svg.appendChild(txt);
            }
        }

        // Y2 axis (right)
        if (hasY2) {
            if (showSecondYLine) {
                svg.appendChild(svgEl("line", {
                    x1: String(effectiveW - padR), y1: String(padT),
                    x2: String(effectiveW - padR), y2: String(padT + plotH),
                    stroke: t.border, "stroke-width": "0.5",
                }));
            }
            if (showSecondYLabel) {
                for (const tick of ticks2) {
                    const txt = svgEl("text", {
                        x: String(effectiveW - padR + 3), y: String(yScale2(tick) + 3),
                        "text-anchor": "start", "font-size": yLabelSize, fill: t.text5, "font-family": "Segoe UI",
                    });
                    txt.textContent = this.fmtYAxisTick(y2Hi, tick);
                    svg.appendChild(txt);
                }
            }
        }

        // X-axis line
        if (showXAxis) {
            svg.appendChild(svgEl("line", {
                x1: String(padL), y1: String(padT + plotH), x2: String(effectiveW - padR), y2: String(padT + plotH),
                stroke: t.text5, "stroke-width": "0.8",
            }));
        }

        // Render each visible series inside a content group (for hover dimming)

        const chartContent = document.createElementNS("http://www.w3.org/2000/svg", "g");
        chartContent.setAttribute("class", "sc-chart-content");
        chartContent.style.transition = "opacity 0.15s";

        visibleSeries.forEach((series, si) => {
            const origIdx = d.trendSeries.indexOf(series);
            const fc = this.fmtSettings.chart;
            const followGlow = [fc.followGlowColor1, fc.followGlowColor2, fc.followGlowColor3][origIdx]?.value === true;
            const color = followGlow ? "currentColor" : this.getSeriesColor(origIdx);
            const style = this.getSeriesStyle(origIdx);
            const opacity = this.getAreaOpacity(origIdx);

            const coords = series.points.map((p, i) => ({ x: xScale(p.x, i), y: yScaleFor(p.y, origIdx) }));
            if (coords.length === 0) return;

            // Per-series clip-path — enables individual erase/draw animation on legend toggle
            const sClipId = `sc-s-clip-${origIdx}`;
            const sClip = document.createElementNS("http://www.w3.org/2000/svg", "clipPath");
            sClip.setAttribute("id", sClipId);
            const sClipRect = svgEl("rect", {
                x: String(padL), y: String(padT - 8),
                width: String(effectivePlotW), height: String(plotH + 8),
                "data-series-clip": series.name,
            }) as SVGRectElement;
            sClip.appendChild(sClipRect);
            defs.appendChild(sClip);

            const seriesGroup = document.createElementNS("http://www.w3.org/2000/svg", "g");
            seriesGroup.setAttribute("class", followGlow ? "sc-series sc-follows-glow" : "sc-series");
            seriesGroup.setAttribute("data-series", series.name);
            seriesGroup.setAttribute("clip-path", `url(#${sClipId})`);

            // Gradient for area fill
            if (opacity > 0) {
                const gradId = `sc-grad-${origIdx}`;
                const grad = document.createElementNS("http://www.w3.org/2000/svg", "linearGradient");
                grad.setAttribute("id", gradId);
                grad.setAttribute("x1", "0"); grad.setAttribute("y1", "0");
                grad.setAttribute("x2", "0"); grad.setAttribute("y2", "1");
                grad.appendChild(svgEl("stop", { offset: "0%", "stop-color": color, "stop-opacity": String(opacity) }));
                grad.appendChild(svgEl("stop", { offset: "100%", "stop-color": color, "stop-opacity": "0" }));
                defs.appendChild(grad);

                let areaD = `M ${coords[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
                for (let ci = 1; ci < coords.length; ci++) {
                    const pp = coords[ci - 1], cc = coords[ci], cpx = (cc.x - pp.x) / 2.6;
                    areaD += ` C ${(pp.x + cpx).toFixed(1)} ${pp.y.toFixed(1)} ${(cc.x - cpx).toFixed(1)} ${cc.y.toFixed(1)} ${cc.x.toFixed(1)} ${cc.y.toFixed(1)}`;
                }
                areaD += ` L ${coords[coords.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;
                seriesGroup.appendChild(svgEl("path", { d: areaD, fill: `url(#${gradId})` }));
            }

            // Line (cubic bezier)
            let lineD = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
            for (let ci = 1; ci < coords.length; ci++) {
                const pp = coords[ci - 1], cc = coords[ci], cpx = (cc.x - pp.x) / 2.6;
                lineD += ` C ${(pp.x + cpx).toFixed(1)} ${pp.y.toFixed(1)} ${(cc.x - cpx).toFixed(1)} ${cc.y.toFixed(1)} ${cc.x.toFixed(1)} ${cc.y.toFixed(1)}`;
            }
            const dashArr = style === "dashed" ? "6,4" : style === "dotted" ? "2,2" : "";

            // Halo — fat low-opacity path behind the sharp line (glow baked into stroke, not clipped by container)
            const haloEl = svgEl("path", {
                d: lineD, fill: "none", stroke: color,
                "stroke-width": "10", "stroke-opacity": "0.18",
                "stroke-linecap": "round", "stroke-linejoin": "round",
            });
            seriesGroup.appendChild(haloEl);

            const lineAttrs: Record<string, string> = {
                d: lineD, fill: "none", stroke: color,
                "stroke-width": "1.6", "stroke-linecap": "round", "stroke-linejoin": "round",
            };
            if (dashArr) lineAttrs["stroke-dasharray"] = dashArr;
            seriesGroup.appendChild(svgEl("path", lineAttrs));

            // Data point dots
            if (showDots) {
                coords.forEach((c, i) => {
                    const circle = svgEl("circle", {
                        cx: String(c.x), cy: String(c.y), r: String(dotR),
                        fill: color, stroke: t.card, "stroke-width": "1.5",
                    });
                    seriesGroup.appendChild(circle);
                });
            }

            // Endpoint glow (last point, first series only or all)
            if (si === 0) {
                const last = coords[coords.length - 1];
                seriesGroup.appendChild(svgEl("circle", { cx: String(last.x), cy: String(last.y), r: "5", fill: color, "fill-opacity": "0.15" }));
                seriesGroup.appendChild(svgEl("circle", { cx: String(last.x), cy: String(last.y), r: "3", fill: color }));
                seriesGroup.appendChild(svgEl("circle", { cx: String(last.x), cy: String(last.y), r: "1.5", fill: "#fff" }));
            }

            chartContent.appendChild(seriesGroup);
        });

        svg.appendChild(chartContent);

        // ── Hover: crosshair line + highlight dots + tooltip (all series at once) ──
        // Build per-index coords for all visible series
        const allSeriesCoords: { x: number; y: number; color: string; name: string; value: number }[][] = [];
        visibleSeries.forEach((series, si) => {
            const origIdx = d.trendSeries.indexOf(series);
            const color = this.getSeriesColor(origIdx);
            allSeriesCoords.push(series.points.map((p, i) => ({
                x: xScale(p.x, i), y: yScaleFor(p.y, origIdx), color, name: series.name, value: p.y,
            })));
        });

        // Create crosshair line (hidden initially)
        const crosshair = svgEl("line", {
            x1: "0", y1: String(padT), x2: "0", y2: String(padT + plotH),
            stroke: t.text5, "stroke-width": "0.8", "stroke-dasharray": "3,3",
            "pointer-events": "none", opacity: "0",
        });
        svg.appendChild(crosshair);

        // Create horizontal guide lines (one per series, hidden initially)
        const hoverGuides: SVGLineElement[] = [];
        allSeriesCoords.forEach(sc => {
            const guide = svgEl("line", {
                x1: String(padL), y1: "0", x2: "0", y2: "0",
                stroke: sc[0]?.color || t.blueLight, "stroke-width": "0.8", "stroke-dasharray": "3,3",
                "pointer-events": "none", opacity: "0",
            }) as SVGLineElement;
            svg.appendChild(guide);
            hoverGuides.push(guide);
        });

        // Create highlight markers (3-layer glow: halo + solid + white center), one per series
        const hoverDots: SVGGElement[] = [];
        allSeriesCoords.forEach(sc => {
            const color = sc[0]?.color || t.blueLight;
            const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
            g.setAttribute("pointer-events", "none");
            g.setAttribute("opacity", "0");
            const halo = svgEl("circle", { cx: "0", cy: "0", r: "6", fill: color, "fill-opacity": "0.2" });
            const solid = svgEl("circle", { cx: "0", cy: "0", r: "3.5", fill: color, stroke: t.card, "stroke-width": "1.2" });
            const inner = svgEl("circle", { cx: "0", cy: "0", r: "1.4", fill: "#fff" });
            g.appendChild(halo); g.appendChild(solid); g.appendChild(inner);
            svg.appendChild(g);
            hoverDots.push(g as SVGGElement);
        });

        // Single overlay rect for mouse tracking (spans full effective plot width)
        const overlay = svgEl("rect", {
            x: String(padL), y: String(padT), width: String(effectivePlotW), height: String(plotH),
            fill: "transparent", "pointer-events": "all",
        });

        let hoverTimer = 0;
        let hoveredIdx = -1;
        // Drag-to-pan state
        let dragStartClientX = -1, dragStartPan = 0, isDragging = false;

        // Dim only line + area paths; keep dots/markers/endpoint glow at full opacity
        const dimPathsOnly = (dim: boolean) => {
            chartContent.querySelectorAll("path").forEach(p => {
                (p as SVGPathElement).style.opacity = dim ? "0.35" : "1";
            });
        };

        // Shared highlight render — used by hover, click-select, and restore-on-mouseleave
        const paintHighlightAt = (idx: number) => {
            const snapX = xScale(refPts[idx]?.x ?? refPts[0].x, idx);
            crosshair.setAttribute("x1", String(snapX));
            crosshair.setAttribute("x2", String(snapX));
            crosshair.setAttribute("opacity", "1");
            dimPathsOnly(true);
            allSeriesCoords.forEach((sc, si) => {
                if (idx < sc.length) {
                    const pt = sc[idx];
                    const g = hoverDots[si];
                    g.setAttribute("transform", `translate(${pt.x}, ${pt.y})`);
                    const kids = g.children;
                    if (kids[0]) (kids[0] as SVGCircleElement).setAttribute("fill", pt.color);
                    if (kids[1]) (kids[1] as SVGCircleElement).setAttribute("fill", pt.color);
                    g.setAttribute("opacity", "1");
                    hoverGuides[si].setAttribute("x1", String(padL));
                    hoverGuides[si].setAttribute("y1", String(pt.y));
                    hoverGuides[si].setAttribute("x2", String(pt.x));
                    hoverGuides[si].setAttribute("y2", String(pt.y));
                    hoverGuides[si].setAttribute("stroke", pt.color);
                    hoverGuides[si].setAttribute("opacity", "0.5");
                }
            });
        };
        const clearHighlight = () => {
            crosshair.setAttribute("opacity", "0");
            hoverDots.forEach(d => d.setAttribute("opacity", "0"));
            hoverGuides.forEach(g => g.setAttribute("opacity", "0"));
            dimPathsOnly(false);
        };
        const xEquals = (a: string | number | Date, b: string | number | Date | null) => {
            if (b == null) return false;
            if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
            return !(a instanceof Date) && !(b instanceof Date) && a === b;
        };

        // Restore selected-point highlight on re-render (e.g. after legend toggle, resize)
        let selectedIdx = -1;
        if (this._selectedFilter === "xaxis") {
            for (let i = 0; i < refPts.length; i++) {
                if (xEquals(refPts[i].x, this._selectedXValue)) { selectedIdx = i; break; }
            }
            if (selectedIdx >= 0) paintHighlightAt(selectedIdx);
        }

        // Drag-to-pan: mousedown starts drag tracking
        overlay.addEventListener("mousedown", (e: Event) => {
            if (!needsPan) return;
            const me = e as MouseEvent;
            dragStartClientX = me.clientX;
            dragStartPan = this._chartPanX;
            isDragging = false;
            chartWrap.style.cursor = "grabbing";
        });
        // End drag on mouseup (document-level so fast drags don't escape)
        const onMouseUp = () => {
            dragStartClientX = -1;
            if (needsPan) chartWrap.style.cursor = "grab";
        };
        document.addEventListener("mouseup", onMouseUp, { once: true });

        // Click → toggle selection by x-axis value (applies cross-filter + persistent highlight)
        // P6: suppress click if a drag just happened
        overlay.addEventListener("click", () => {
            if (isDragging) { isDragging = false; return; }
            if (hoveredIdx < 0 || hoveredIdx >= refPts.length) return;
            const xVal = refPts[hoveredIdx].x;
            if (selectedIdx === hoveredIdx) {
                // Clicking selected point again → deselect
                selectedIdx = -1;
                this.clearCrossFilter();
                clearHighlight();
            } else {
                selectedIdx = hoveredIdx;
                this.applyCrossFilter(this._xAxisTarget, [this.xValueToFilter(xVal)]);
                this._selectedFilter = "xaxis";
                this._selectedXValue = xVal;
                paintHighlightAt(selectedIdx);
            }
        });

        // Right-click → drillthrough on x-axis value
        overlay.addEventListener("contextmenu", (e: Event) => {
            const me = e as MouseEvent;
            e.preventDefault();
            if (hoveredIdx >= 0 && hoveredIdx < refPts.length) {
                const sid = refPts[hoveredIdx].selectionId;
                if (sid) {
                    this.selectionManager.showContextMenu(sid, { x: me.clientX, y: me.clientY });
                }
            }
        });

        overlay.addEventListener("mousemove", (e: Event) => {
            const me = e as MouseEvent;

            // Drag-to-pan: track drag and shift SVG, skip hover logic while dragging
            if (needsPan && dragStartClientX >= 0) {
                const delta = dragStartClientX - me.clientX;
                if (Math.abs(delta) > 3) isDragging = true;
                if (isDragging) {
                    this._chartPanX = Math.max(0, Math.min(dragStartPan + delta, naturalW - W));
                    svg.style.transform = `translateX(-${this._chartPanX}px)`;
                    if (hoverTimer) clearTimeout(hoverTimer);
                    this.tooltipService.hide({ immediately: true, isTouchEvent: false });
                    return;
                }
            }

            // getBoundingClientRect accounts for CSS transform, so SVG coords are correct directly.
            // scaleX = viewBox width / rendered CSS width (always 1 since we set CSS width = viewBox width)
            const svgRect = svg.getBoundingClientRect();
            const scaleX = effectiveW / svgRect.width;
            const mouseX = (me.clientX - svgRect.left) * scaleX;

            // Find nearest x-index (value-aware for continuous, index-based for categorical)
            let nearestIdx = 0;
            let nearestDist = Infinity;
            for (let i = 0; i < refPts.length; i++) {
                const dist = Math.abs(xScale(refPts[i].x, i) - mouseX);
                if (dist < nearestDist) { nearestDist = dist; nearestIdx = i; }
            }

            hoveredIdx = nearestIdx;
            const snapX = xScale(refPts[nearestIdx].x, nearestIdx);
            crosshair.setAttribute("x1", String(snapX));
            crosshair.setAttribute("x2", String(snapX));
            crosshair.setAttribute("opacity", "1");
            dimPathsOnly(true);

            // Update hover markers + build tooltip items
            const tooltipItems: VisualTooltipDataItem[] = [];
            allSeriesCoords.forEach((sc, si) => {
                if (nearestIdx < sc.length) {
                    const pt = sc[nearestIdx];
                    const g = hoverDots[si];
                    g.setAttribute("transform", `translate(${pt.x}, ${pt.y})`);
                    const kids = g.children;
                    if (kids[0]) (kids[0] as SVGCircleElement).setAttribute("fill", pt.color);
                    if (kids[1]) (kids[1] as SVGCircleElement).setAttribute("fill", pt.color);
                    g.setAttribute("opacity", "1");
                    hoverGuides[si].setAttribute("x1", String(padL));
                    hoverGuides[si].setAttribute("y1", String(pt.y));
                    hoverGuides[si].setAttribute("x2", String(pt.x));
                    hoverGuides[si].setAttribute("y2", String(pt.y));
                    hoverGuides[si].setAttribute("stroke", pt.color);
                    hoverGuides[si].setAttribute("opacity", "0.5");
                    tooltipItems.push({ displayName: pt.name, value: this.fmtY(si, pt.value) });
                }
            });

            // Add x-label to tooltip using PBI-aware axis formatting
            const xPt = refPts[nearestIdx];
            const xLabel = this.fmtX(xPt.x);
            tooltipItems.unshift({ displayName: this.formats.lineChartXAxisDisplayName || "Date", value: xLabel });

            // Throttle tooltip
            if (hoverTimer) clearTimeout(hoverTimer);
            hoverTimer = window.setTimeout(() => {
                this.tooltipService.show({
                    dataItems: tooltipItems,
                    identities: [],
                    coordinates: [me.clientX, me.clientY],
                    isTouchEvent: false,
                });
            }, 30) as any;
        });

        overlay.addEventListener("mouseleave", () => {
            dragStartClientX = -1;
            if (needsPan) chartWrap.style.cursor = "grab";
            if (hoverTimer) clearTimeout(hoverTimer);
            this.tooltipService.hide({ immediately: true, isTouchEvent: false });
            if (selectedIdx >= 0) {
                paintHighlightAt(selectedIdx);
            } else {
                clearHighlight();
            }
        });

        // Set grab cursor when pan mode is active
        if (needsPan) chartWrap.style.cursor = "grab";

        svg.appendChild(overlay);

        // X-axis labels — always label actual data point positions so labels align with the line.
        if (showXLabels) {
            const n = refPts.length;
            // How many labels fit? In pan mode allow one per natural slot; otherwise cap at 6.
            const maxLbls = needsPan
                ? Math.max(2, Math.floor(effectivePlotW / Math.max(1, minPtSpacing)))
                : 6;
            // Pick evenly-distributed indices, always including first (0) and last (n-1).
            const lblIdxs: number[] = [];
            if (n <= maxLbls) {
                for (let i = 0; i < n; i++) lblIdxs.push(i);
            } else {
                for (let k = 0; k < maxLbls; k++) {
                    const idx = Math.round(k * (n - 1) / (maxLbls - 1));
                    if (lblIdxs.length === 0 || lblIdxs[lblIdxs.length - 1] !== idx) lblIdxs.push(idx);
                }
            }
            const pixPerLbl = lblIdxs.length > 1 ? effectivePlotW / (lblIdxs.length - 1) : effectivePlotW;
            const maxCharsLbl = Math.max(4, Math.floor(pixPerLbl / charW) - 1);
            lblIdxs.forEach((i, li) => {
                const p = refPts[i];
                const xPos = xScale(p.x, i);
                const raw = this.fmtX(p.x);
                const displayStr = raw.length > maxCharsLbl ? raw.slice(0, maxCharsLbl - 2) + ".." : raw;
                const anchor = li === 0 ? "start" : li === lblIdxs.length - 1 ? "end" : "middle";
                const txt = svgEl("text", {
                    x: String(xPos), y: String(H - 3),
                    "text-anchor": anchor, "font-size": xLabelSize, fill: t.text5, "font-family": "Segoe UI",
                });
                txt.textContent = displayStr;
                svg.appendChild(txt);
            });
        }

        // Draw animation clip-path
        const anim = this.fmtSettings.chart;
        if (anim.enableAnimation.value && !skipAnimation) {
            this._chartGeneration++;
            const gen = this._chartGeneration;
            const clipId = "sc-draw-clip";
            const clip = document.createElementNS("http://www.w3.org/2000/svg", "clipPath");
            clip.setAttribute("id", clipId);
            const clipRect = svgEl("rect", { x: "0", y: "0", width: "0", height: String(H) }) as SVGRectElement;
            clip.appendChild(clipRect);
            defs.appendChild(clip);

            const content = document.createElementNS("http://www.w3.org/2000/svg", "g");
            while (svg.childNodes.length > 1) {
                const child = svg.childNodes[1];
                if (child !== defs) content.appendChild(child);
                else break;
            }
            // Move remaining non-defs children
            const remaining = Array.from(svg.childNodes).filter(n => n !== defs);
            remaining.forEach(n => content.appendChild(n));
            content.setAttribute("clip-path", `url(#${clipId})`);
            svg.appendChild(content);

            const dur = anim.lineDrawSpeed.value || 600;
            const start = performance.now();
            const tick = (now: number) => {
                if (this._chartGeneration !== gen) return;
                const p = Math.min((now - start) / dur, 1);
                const w = Math.max(0, W * (1 - Math.pow(1 - p, 3)));
                clipRect.setAttribute("width", String(w));
                if (p < 1) requestAnimationFrame(tick);
                else clipRect.setAttribute("width", String(Math.max(0, W))); // keep clip-path for erase to reuse
            };
            requestAnimationFrame(tick);
        }

        chartWrap.appendChild(svg);
    }

    private renderBarChart(chartWrap: HTMLElement, chartH: number, skipAnimation: boolean = false): void {
        const d = this.data;
        const t = this.theme;
        const fc = this.fmtSettings.chart;
        const visibleSeries = d.barSeries.filter(s => !this._hiddenBarMeasures.has(s.name));
        if (visibleSeries.length === 0) return;

        const showXLabels = fc.showXLabels.value;
        const xLabelSizeNum = fc.xLabelSize.value || 7;
        const xLabelSize = String(xLabelSizeNum);
        const showYLabels = fc.showYLabels.value;
        const yLabelSizeNum = fc.yLabelSize.value || 7;
        const yLabelSize = String(yLabelSizeNum);

        // viewBox width = real container width so paths/circles/text render 1:1
        // (defaults to 200 on first render before layout settles)
        const W = Math.max(200, Math.round(chartWrap.clientWidth || 200)), H = chartH;

        // Dual Y-axis: determine which series are on Y2
        const hasY2 = visibleSeries.some((_, si) => this.barOnY2(si));
        const showSecondYLabel = showYLabels && fc.showSecondYLabel.value && hasY2;
        const showSecondYLine  = fc.showSecondYLine.value && hasY2;

        const padL  = showYLabels      ? Math.round(yLabelSizeNum * 4.0 + 4) : 4;
        const padR  = showSecondYLabel ? Math.round(yLabelSizeNum * 4.0 + 4) : 6;
        const padT  = showYLabels      ? Math.round(yLabelSizeNum * 0.9 + 3) : 8;
        const padB  = showXLabels      ? Math.round(xLabelSizeNum * 2.5 + 4) : 6;
        const plotW = W - padL - padR;
        const plotH = H - padT - padB;
        if (plotW <= 0 || plotH <= 0) return;

        const refPts = visibleSeries[0].points;
        const numGroups = refPts.length;
        if (numGroups === 0) return;

        // Pan detection: expand SVG width when x labels would overlap
        const barCharW = 5 * this.textScale;
        const maxBarLabelLen = showXLabels && refPts.length > 0
            ? Math.max(...refPts.map(p => this.fmtX(p.x).length))
            : 4;
        const minBarGroupW = maxBarLabelLen * barCharW + 8;
        const barNeedsPan = showXLabels && (numGroups * minBarGroupW > plotW);
        const barNaturalW = barNeedsPan ? Math.round(numGroups * minBarGroupW) + padL + padR : W;
        this._chartPanX = barNeedsPan
            ? Math.max(0, Math.min(this._chartPanX, barNaturalW - W))
            : 0;
        const effectiveBarW = barNaturalW;
        const effectiveBarPlotW = effectiveBarW - padL - padR;

        // ── New layout settings ──
        const catSpacePct  = Math.min(0.8, Math.max(0, (fc.categorySpace?.value ?? 20) / 100));
        const overlapPct   = Math.min(0.8, Math.max(0, (fc.barOverlap?.value   ??  0) / 100));
        const globalBarTypVal = dropVal(fc.globalBarType) || "clustered";
        const barGroups = buildBarGroups(globalBarTypVal, fc.barTypePattern?.value ?? "", visibleSeries.length);
        const numCols   = barGroups.length;

        const barWidthPctOf = (si: number): number => {
            const per = [fc.barWidth1, fc.barWidth2, fc.barWidth3][si]?.value ?? 0;
            return Math.max(0.05, Math.min(1, (per > 0 ? per : (fc.globalBarWidth?.value ?? 80)) / 100));
        };

        // Column geometry
        const groupW       = effectiveBarPlotW / numGroups;
        const innerGroupW  = groupW * (1 - catSpacePct);
        const groupOffsetX = groupW * catSpacePct / 2;
        const colW         = numCols > 0 ? innerGroupW / numCols : innerGroupW;

        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", `0 0 ${effectiveBarW} ${H}`);
        svg.setAttribute("preserveAspectRatio", "none");
        svg.style.width = barNeedsPan ? effectiveBarW + "px" : "100%";
        svg.style.height = "100%";
        if (barNeedsPan) {
            svg.style.transform = `translateX(-${this._chartPanX}px)`;
            svg.style.cursor = "grab";
            chartWrap.style.overflow = "hidden";
        }

        // ── Y domain: per-group stacked sums + singleton min/max (negatives supported) ──
        const numCatPts = visibleSeries[0]?.points.length ?? 0;
        let y1DomMax = 0, y1DomMin = 0, y2DomMax = 0, y2DomMin = 0;
        barGroups.forEach(group => {
            if (group.measures.length === 1) {
                const si = group.measures[0];
                visibleSeries[si].points.forEach(p => {
                    if (this.barOnY2(si)) { y2DomMax = Math.max(y2DomMax, p.y); y2DomMin = Math.min(y2DomMin, 0, p.y); }
                    else                  { y1DomMax = Math.max(y1DomMax, p.y); y1DomMin = Math.min(y1DomMin, 0, p.y); }
                });
            } else {
                const pos1 = new Float64Array(numCatPts), neg1 = new Float64Array(numCatPts);
                const pos2 = new Float64Array(numCatPts), neg2 = new Float64Array(numCatPts);
                group.measures.forEach(si => {
                    visibleSeries[si].points.forEach((p, pi) => {
                        if (this.barOnY2(si)) { if (p.y >= 0) pos2[pi] += p.y; else neg2[pi] += p.y; }
                        else                  { if (p.y >= 0) pos1[pi] += p.y; else neg1[pi] += p.y; }
                    });
                });
                y1DomMax = Math.max(y1DomMax, ...Array.from(pos1));
                y1DomMin = Math.min(y1DomMin, ...Array.from(neg1));
                y2DomMax = Math.max(y2DomMax, ...Array.from(pos2));
                y2DomMin = Math.min(y2DomMin, ...Array.from(neg2));
            }
        });
        const ticks1 = this.computeYTicks(y1DomMin, y1DomMax);
        const ticks2 = this.computeYTicks(y2DomMin, y2DomMax);
        const y1Lo = ticks1[0], y1Hi = ticks1[ticks1.length - 1];
        const y2Lo = ticks2[0], y2Hi = ticks2[ticks2.length - 1];
        const y1Range = y1Hi - y1Lo || 1, y2Range = y2Hi - y2Lo || 1;
        const yScale1 = (v: number) => padT + plotH - ((v - y1Lo) / y1Range) * plotH;
        const yScale2 = (v: number) => padT + plotH - ((v - y2Lo) / y2Range) * plotH;

        // Clip-path + content group (for erase animation)
        const barDefs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
        const barClip = document.createElementNS("http://www.w3.org/2000/svg", "clipPath");
        barClip.setAttribute("id", "sc-draw-clip");
        const barClipRect = svgEl("rect", { x: "0", y: "0", width: String(effectiveBarW), height: String(H) }) as SVGRectElement;
        barClip.appendChild(barClipRect);
        barDefs.appendChild(barClip);
        svg.appendChild(barDefs);

        const barContent = document.createElementNS("http://www.w3.org/2000/svg", "g");
        barContent.setAttribute("clip-path", "url(#sc-draw-clip)");

        // Grid (Y1 ticks)
        for (const tick of ticks1) {
            barContent.appendChild(svgEl("line", {
                x1: String(padL), y1: String(yScale1(tick)), x2: String(effectiveBarW - padR), y2: String(yScale1(tick)),
                stroke: t.border, "stroke-width": "0.5", "stroke-dasharray": "3,3",
            }));
        }

        // Y1 labels (left)
        if (showYLabels) {
            const axisRef1 = Math.max(Math.abs(y1Lo), y1Hi);
            for (const tick of ticks1) {
                const txt = svgEl("text", {
                    x: String(padL - 3), y: String(yScale1(tick) + 3),
                    "text-anchor": "end", "font-size": yLabelSize, fill: t.text5, "font-family": "Segoe UI",
                });
                txt.textContent = this.fmtYAxisTick(axisRef1, tick);
                barContent.appendChild(txt);
            }
        }

        // Y2 labels (right) + vertical line
        if (hasY2) {
            if (showSecondYLine) {
                barContent.appendChild(svgEl("line", {
                    x1: String(effectiveBarW - padR), y1: String(padT),
                    x2: String(effectiveBarW - padR), y2: String(padT + plotH),
                    stroke: t.border, "stroke-width": "0.5",
                }));
            }
            if (showSecondYLabel) {
                const axisRef2 = Math.max(Math.abs(y2Lo), y2Hi);
                for (const tick of ticks2) {
                    const txt = svgEl("text", {
                        x: String(effectiveBarW - padR + 3), y: String(yScale2(tick) + 3),
                        "text-anchor": "start", "font-size": yLabelSize, fill: t.text5, "font-family": "Segoe UI",
                    });
                    txt.textContent = this.fmtYAxisTick(axisRef2, tick);
                    barContent.appendChild(txt);
                }
            }
        }

        // Per-series bar path builder (uses per-bar radius)
        const makeBarPath = (bx: number, by: number, bw: number, bh: number, si: number): string => {
            if (bh <= 0) return `M${bx},${by}h${bw}v0h${-bw}Z`;
            const { upper: upperR, lower: lowerR } = this.getBarRadius(si);
            const ur = Math.min(upperR, bw / 2, bh / 2);
            const lr = Math.min(lowerR, bw / 2, bh / 2);
            if (ur === 0 && lr === 0) return `M${bx},${by}h${bw}v${bh}h${-bw}Z`;
            return `M${bx+ur},${by} h${bw-2*ur} q${ur},0 ${ur},${ur} v${bh-ur-lr} q0,${lr} ${-lr},${lr} h${-(bw-2*lr)} q${-lr},0 ${-lr},${-lr} v${-(bh-ur-lr)} q0,${-ur} ${ur},${-ur} Z`;
        };

        // Bars + hover
        let isDragging = false;  // P6: shared with drag handler below
        const barEls: { el: SVGPathElement; x: number; y0: number; w: number; targetH: number; si: number; isNeg: boolean }[] = [];

        const addBarEvents = (path: SVGPathElement, series: typeof visibleSeries[0], si: number, pY: number, pX: typeof visibleSeries[0]["points"][0]["x"], selId: typeof visibleSeries[0]["points"][0]["selectionId"]) => {
            path.addEventListener("mouseover", (e: Event) => {
                const me = e as MouseEvent;
                path.setAttribute("opacity", "0.8");
                this.tooltipService.show({
                    dataItems: [{ displayName: series.name, value: this.fmtY(si, pY) }],
                    identities: [], coordinates: [me.clientX, me.clientY], isTouchEvent: false,
                });
            });
            path.addEventListener("mouseleave", () => {
                path.setAttribute("opacity", "1");
                this.tooltipService.hide({ immediately: true, isTouchEvent: false });
            });
            path.addEventListener("click", () => {
                if (isDragging) { isDragging = false; return; }
                if (this._selectedFilter === "xaxis" && this._selectedXValue === pX) {
                    this.clearCrossFilter();
                } else {
                    this.applyCrossFilter(this._xAxisTarget, [this.xValueToFilter(pX)]);
                    this._selectedFilter = "xaxis";
                    this._selectedXValue = pX;
                }
            });
            path.addEventListener("contextmenu", (e: Event) => {
                const me = e as MouseEvent;
                e.preventDefault();
                e.stopPropagation();
                if (selId) {
                    this.selectionManager.showContextMenu(selId, { x: me.clientX, y: me.clientY });
                }
            });
        };

        // ── Render bars — unified group-based loop ──
        // Groups rendered in reverse so leftmost group is topmost for overlap z-order
        [...barGroups].reverse().forEach((group, revIdx) => {
            const colIdx       = barGroups.length - 1 - revIdx;
            const bwPct        = barWidthPctOf(group.measures[0]);
            const bw           = Math.max(1, colW * bwPct);
            const overlapShift = colIdx * overlapPct * colW;

            if (group.measures.length === 1) {
                // ── Standalone bar (clustered) ──
                const si         = group.measures[0];
                const followGlow = [fc.followGlowColorBar1, fc.followGlowColorBar2, fc.followGlowColorBar3][si]?.value === true;
                const color      = followGlow ? "currentColor" : this.getBarColor(si);
                const opacity    = this.getBarOpacity(si);
                const onY2       = this.barOnY2(si);
                const yS         = onY2 ? yScale2 : yScale1;
                const series     = visibleSeries[si];
                series.points.forEach((p, pi) => {
                    const v = p.y; if (v === 0) return;
                    const y0      = yS(0);
                    const screenV = yS(v);
                    const targetH = Math.abs(y0 - screenV);
                    const isNeg   = v < 0;
                    const x       = padL + pi * groupW + groupOffsetX + colIdx * colW + colW * (1 - bwPct) / 2 - overlapShift;
                    const path    = document.createElementNS("http://www.w3.org/2000/svg", "path");
                    path.setAttribute("d", makeBarPath(x, y0, bw, 0, si));
                    path.setAttribute("fill", color);
                    path.setAttribute("fill-opacity", String(opacity));
                    if (followGlow) path.setAttribute("class", "sc-follows-glow");
                    barEls.push({ el: path, x, y0, w: bw, targetH, si, isNeg });
                    addBarEvents(path, series, si, v, p.x, p.selectionId);
                    barContent.appendChild(path);
                });
            } else {
                // ── Stacked group ──
                const rPos1 = new Float64Array(numCatPts), rNeg1 = new Float64Array(numCatPts);
                const rPos2 = new Float64Array(numCatPts), rNeg2 = new Float64Array(numCatPts);
                group.measures.forEach(si => {
                    const followGlow = [fc.followGlowColorBar1, fc.followGlowColorBar2, fc.followGlowColorBar3][si]?.value === true;
                    const color   = followGlow ? "currentColor" : this.getBarColor(si);
                    const opacity = this.getBarOpacity(si);
                    const onY2    = this.barOnY2(si);
                    const yS      = onY2 ? yScale2 : yScale1;
                    const rPos    = onY2 ? rPos2 : rPos1;
                    const rNeg    = onY2 ? rNeg2 : rNeg1;
                    const series  = visibleSeries[si];
                    series.points.forEach((p, pi) => {
                        const v = p.y; if (v === 0) return;
                        const run  = v > 0 ? rPos : rNeg;
                        const base = run[pi]; run[pi] += v;
                        const y0      = yS(base);
                        const screenT = yS(base + v);
                        const targetH = Math.abs(y0 - screenT);
                        const isNeg   = v < 0;
                        const x       = padL + pi * groupW + groupOffsetX + colIdx * colW + colW * (1 - bwPct) / 2 - overlapShift;
                        const path    = document.createElementNS("http://www.w3.org/2000/svg", "path");
                        path.setAttribute("d", makeBarPath(x, y0, bw, 0, si));
                        path.setAttribute("fill", color);
                        path.setAttribute("fill-opacity", String(opacity));
                        if (followGlow) path.setAttribute("class", "sc-follows-glow");
                        barEls.push({ el: path, x, y0, w: bw, targetH, si, isNeg });
                        addBarEvents(path, series, si, v, p.x, p.selectionId);
                        barContent.appendChild(path);
                    });
                });
            }
        });

        // X labels — pick evenly-distributed indices (always first + last) so spacing looks uniform
        if (showXLabels) {
            const maxLbls = barNeedsPan ? numGroups : Math.max(2, Math.floor(effectiveBarPlotW / Math.max(1, minBarGroupW)));
            const lblIdxs: number[] = [];
            if (numGroups <= maxLbls) {
                for (let i = 0; i < numGroups; i++) lblIdxs.push(i);
            } else {
                for (let k = 0; k < maxLbls; k++) {
                    const idx = Math.round(k * (numGroups - 1) / (maxLbls - 1));
                    if (lblIdxs.length === 0 || lblIdxs[lblIdxs.length - 1] !== idx) lblIdxs.push(idx);
                }
            }
            const maxChars = Math.max(3, Math.floor(groupW / barCharW) - 1);
            lblIdxs.forEach(i => {
                const label = this.fmtX(refPts[i].x);
                const displayLabel = label.length > maxChars ? label.slice(0, maxChars - 2) + ".." : label;
                const txt = svgEl("text", {
                    x: String(padL + i * groupW + groupW / 2), y: String(H - 3),
                    "text-anchor": "middle", "font-size": xLabelSize, fill: t.text5, "font-family": "Segoe UI",
                });
                txt.textContent = displayLabel;
                barContent.appendChild(txt);
            });
        }

        svg.appendChild(barContent);

        // Drag-to-pan (bar pan mode only)
        if (barNeedsPan) {
            let barDragStartX = -1, barDragStartPan = 0;
            const onBarMouseMove = (e: MouseEvent) => {
                if (barDragStartX < 0) return;
                const delta = barDragStartX - e.clientX;
                if (Math.abs(delta) > 3) isDragging = true;
                if (isDragging) {
                    this._chartPanX = Math.max(0, Math.min(barDragStartPan + delta, barNaturalW - W));
                    svg.style.transform = `translateX(-${this._chartPanX}px)`;
                }
            };
            const onBarMouseUp = () => {
                barDragStartX = -1;
                svg.style.cursor = "grab";
                document.removeEventListener("mousemove", onBarMouseMove);
            };
            svg.addEventListener("mousedown", (e) => {
                barDragStartX = e.clientX;
                barDragStartPan = this._chartPanX;
                isDragging = false;
                svg.style.cursor = "grabbing";
                document.addEventListener("mousemove", onBarMouseMove);
                document.addEventListener("mouseup", onBarMouseUp, { once: true });
            });
        }

        chartWrap.appendChild(svg);

        // Bar grow animation
        const anim = this.fmtSettings.chart;
        if (anim.enableAnimation.value && !skipAnimation) {
            this._chartGeneration++;
            const gen = this._chartGeneration;
            const dur = anim.barResizeSpeed.value || 400;
            const start = performance.now();
            const tick = (now: number) => {
                if (this._chartGeneration !== gen) return;
                const p = Math.min((now - start) / dur, 1);
                const ep = 1 - Math.pow(1 - p, 3);
                barEls.forEach(b => {
                    const h = b.targetH * ep;
                    if (b.isNeg) {
                        b.el.setAttribute("d", makeBarPath(b.x, b.y0, b.w, h, b.si));
                    } else {
                        b.el.setAttribute("d", makeBarPath(b.x, b.y0 - h, b.w, h, b.si));
                    }
                });
                if (p < 1) requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
        } else {
            barEls.forEach(b => {
                if (b.isNeg) {
                    b.el.setAttribute("d", makeBarPath(b.x, b.y0, b.w, b.targetH, b.si));
                } else {
                    b.el.setAttribute("d", makeBarPath(b.x, b.y0 - b.targetH, b.w, b.targetH, b.si));
                }
            });
        }
    }

    private renderComboChart(chartWrap: HTMLElement, chartH: number, skipAnimation: boolean, xType: string): void {
        const d   = this.data;
        const t   = this.theme;
        const fc  = this.fmtSettings.chart;

        const visibleBars  = d.barSeries.filter(s  => !this._hiddenBarMeasures.has(s.name));
        const visibleLines = d.trendSeries.filter(s => !this._hiddenMeasures.has(s.name));
        if (visibleBars.length === 0 && visibleLines.length === 0) return;

        const showXLabels   = fc.showXLabels.value;
        const xLabelSizeNum = fc.xLabelSize.value || 7;
        const xLabelSize    = String(xLabelSizeNum);
        const showYLabels   = fc.showYLabels.value;
        const yLabelSizeNum = fc.yLabelSize.value || 7;
        const yLabelSize    = String(yLabelSizeNum);
        const showDots      = fc.showDataPoints.value;
        const dotR          = fc.dataPointRadius.value || 3;

        // Dual Y-axis setup
        const hasY2 = visibleBars.some((_, si)  => this.barOnY2(si)) ||
                      visibleLines.some((s)      => this.lineOnY2(d.trendSeries.indexOf(s)));
        const showSecondYLabel = showYLabels && fc.showSecondYLabel.value && hasY2;
        const showSecondYLine  = fc.showSecondYLine.value && hasY2;

        const W    = Math.max(200, Math.round(chartWrap.clientWidth || 200));
        const H    = chartH;
        const padL = showYLabels      ? Math.round(yLabelSizeNum * 4.0 + 4) : 4;
        const padR = showSecondYLabel ? Math.round(yLabelSizeNum * 4.0 + 4) : 6;
        const padT = showYLabels      ? Math.round(yLabelSizeNum * 0.9 + 3) : 8;
        const padB = showXLabels      ? Math.round(xLabelSizeNum * 2.5 + 4) : 6;
        const plotW = W - padL - padR;
        const plotH = H - padT - padB;
        if (plotW <= 0 || plotH <= 0) return;

        // Canonical X reference: bar series if available, else line series
        const refPts   = visibleBars.length > 0 ? visibleBars[0].points : visibleLines[0].points;
        const numGroups = refPts.length;
        if (numGroups === 0) return;

        // Pan detection
        const barCharW   = 5 * this.textScale;
        const maxLabelLen = refPts.length > 0 ? Math.max(...refPts.map(p => this.fmtX(p.x).length)) : 4;
        const minGroupW  = maxLabelLen * barCharW + 8;
        const needsPan   = showXLabels && (numGroups * minGroupW > plotW);
        const naturalW   = needsPan ? Math.round(numGroups * minGroupW) + padL + padR : W;
        this._chartPanX  = needsPan ? Math.max(0, Math.min(this._chartPanX, naturalW - W)) : 0;
        const effectiveW      = naturalW;
        const effectivePlotW  = effectiveW - padL - padR;

        // New layout settings
        const catSpacePct    = Math.min(0.8, Math.max(0, (fc.categorySpace?.value ?? 20) / 100));
        const overlapPct     = Math.min(0.8, Math.max(0, (fc.barOverlap?.value   ??  0) / 100));
        const globalBarTypVal = dropVal(fc.globalBarType) || "clustered";
        const barGroups = buildBarGroups(globalBarTypVal, fc.barTypePattern?.value ?? "", visibleBars.length);
        const numCols   = barGroups.length;
        const barWidthPctOf = (si: number): number => {
            const per = [fc.barWidth1, fc.barWidth2, fc.barWidth3][si]?.value ?? 0;
            return Math.max(0.05, Math.min(1, (per > 0 ? per : (fc.globalBarWidth?.value ?? 80)) / 100));
        };

        // Column geometry
        const groupW       = effectivePlotW / numGroups;
        const innerGroupW  = groupW * (1 - catSpacePct);
        const groupOffsetX = groupW * catSpacePct / 2;
        const colW         = numCols > 0 ? innerGroupW / numCols : innerGroupW;

        // X scale: index-based (bars and lines share the same categorical positions)
        const xScale = (i: number): number => padL + i * groupW + groupW / 2;

        // SVG
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", `0 0 ${effectiveW} ${H}`);
        svg.setAttribute("preserveAspectRatio", "none");
        svg.style.width  = needsPan ? effectiveW + "px" : "100%";
        svg.style.height = "100%";
        if (needsPan) {
            svg.style.transform = `translateX(-${this._chartPanX}px)`;
            chartWrap.style.overflow = "hidden";
        }

        // Dual Y domains (per-group stacked sums + lines combined)
        const numCatPts = refPts.length;
        let y1DomMax = 0, y1DomMin = 0, y2DomMax = 0, y2DomMin = 0;
        barGroups.forEach(grp => {
            if (grp.measures.length === 1) {
                const si = grp.measures[0];
                visibleBars[si].points.forEach(p => {
                    if (this.barOnY2(si)) { y2DomMax = Math.max(y2DomMax, p.y); y2DomMin = Math.min(y2DomMin, 0, p.y); }
                    else                  { y1DomMax = Math.max(y1DomMax, p.y); y1DomMin = Math.min(y1DomMin, 0, p.y); }
                });
            } else {
                const pos1 = new Float64Array(numCatPts), neg1 = new Float64Array(numCatPts);
                const pos2 = new Float64Array(numCatPts), neg2 = new Float64Array(numCatPts);
                grp.measures.forEach(si => {
                    visibleBars[si].points.forEach((p, pi) => {
                        if (this.barOnY2(si)) { if (p.y >= 0) pos2[pi] += p.y; else neg2[pi] += p.y; }
                        else                  { if (p.y >= 0) pos1[pi] += p.y; else neg1[pi] += p.y; }
                    });
                });
                y1DomMax = Math.max(y1DomMax, ...Array.from(pos1));
                y1DomMin = Math.min(y1DomMin, ...Array.from(neg1));
                y2DomMax = Math.max(y2DomMax, ...Array.from(pos2));
                y2DomMin = Math.min(y2DomMin, ...Array.from(neg2));
            }
        });
        // Lines also feed the domain
        visibleLines.forEach((s) => {
            const origIdx = d.trendSeries.indexOf(s);
            const onY2 = this.lineOnY2(origIdx);
            s.points.forEach(p => {
                if (onY2) { y2DomMax = Math.max(y2DomMax, p.y); y2DomMin = Math.min(y2DomMin, 0, p.y); }
                else      { y1DomMax = Math.max(y1DomMax, p.y); y1DomMin = Math.min(y1DomMin, 0, p.y); }
            });
        });
        if (y1DomMax === 0 && y1DomMin === 0) y1DomMax = 1;
        if (y2DomMax === 0 && y2DomMin === 0) y2DomMax = 1;
        // Add 5 % headroom on any axis that carries line series so dots never sit flush
        // against the top edge. Bars touching the top edge is expected; lines are not.
        const linesOnY1 = visibleLines.some(s => !this.lineOnY2(d.trendSeries.indexOf(s)));
        const linesOnY2 = visibleLines.some(s =>  this.lineOnY2(d.trendSeries.indexOf(s)));
        const ticks1 = this.computeYTicks(y1DomMin, y1DomMax * (linesOnY1 ? 1.05 : 1));
        const ticks2 = this.computeYTicks(y2DomMin, y2DomMax * (linesOnY2 ? 1.05 : 1));
        const y1Lo = ticks1[0], y1Hi = ticks1[ticks1.length - 1];
        const y2Lo = ticks2[0], y2Hi = ticks2[ticks2.length - 1];
        const y1Range = y1Hi - y1Lo || 1, y2Range = y2Hi - y2Lo || 1;
        const yScale1 = (v: number) => padT + plotH - ((v - y1Lo) / y1Range) * plotH;
        const yScale2 = (v: number) => padT + plotH - ((v - y2Lo) / y2Range) * plotH;

        // SVG defs + chart group
        const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
        svg.appendChild(defs);
        const chartContent = document.createElementNS("http://www.w3.org/2000/svg", "g");

        // Grid lines (Y1 ticks)
        for (const tick of ticks1) {
            chartContent.appendChild(svgEl("line", {
                x1: String(padL), y1: String(yScale1(tick)),
                x2: String(effectiveW - padR), y2: String(yScale1(tick)),
                stroke: t.border, "stroke-width": "0.5", "stroke-dasharray": "3,3",
            }));
        }

        // X-axis baseline
        if (fc.showXAxis.value) {
            chartContent.appendChild(svgEl("line", {
                x1: String(padL), y1: String(padT + plotH),
                x2: String(effectiveW - padR), y2: String(padT + plotH),
                stroke: t.text5, "stroke-width": "0.8",
            }));
        }

        // Y1 axis line + labels (left)
        if (fc.showYAxis.value) {
            chartContent.appendChild(svgEl("line", {
                x1: String(padL), y1: String(padT), x2: String(padL), y2: String(padT + plotH),
                stroke: t.text5, "stroke-width": "0.8",
            }));
        }
        if (showYLabels) {
            const axisRef1 = Math.max(Math.abs(y1Lo), y1Hi);
            for (const tick of ticks1) {
                const txt = svgEl("text", {
                    x: String(padL - 3), y: String(yScale1(tick) + 3),
                    "text-anchor": "end", "font-size": yLabelSize, fill: t.text5, "font-family": "Segoe UI",
                });
                txt.textContent = this.fmtYAxisTick(axisRef1, tick);
                chartContent.appendChild(txt);
            }
        }

        // Y2 axis (right)
        if (hasY2) {
            if (showSecondYLine) {
                chartContent.appendChild(svgEl("line", {
                    x1: String(effectiveW - padR), y1: String(padT),
                    x2: String(effectiveW - padR), y2: String(padT + plotH),
                    stroke: t.border, "stroke-width": "0.5",
                }));
            }
            if (showSecondYLabel) {
                const axisRef2 = Math.max(Math.abs(y2Lo), y2Hi);
                for (const tick of ticks2) {
                    const txt = svgEl("text", {
                        x: String(effectiveW - padR + 3), y: String(yScale2(tick) + 3),
                        "text-anchor": "start", "font-size": yLabelSize, fill: t.text5, "font-family": "Segoe UI",
                    });
                    txt.textContent = this.fmtYAxisTick(axisRef2, tick);
                    chartContent.appendChild(txt);
                }
            }
        }

        // ── BARS (behind lines) ───────────────────────────────────────────────
        const makeBarPath = (bx: number, by: number, bw: number, bh: number, si: number): string => {
            if (bh <= 0) return `M${bx},${by}h${bw}v0h${-bw}Z`;
            const { upper: upperR, lower: lowerR } = this.getBarRadius(si);
            const ur = Math.min(upperR, bw / 2, bh / 2);
            const lr = Math.min(lowerR, bw / 2, bh / 2);
            if (ur === 0 && lr === 0) return `M${bx},${by}h${bw}v${bh}h${-bw}Z`;
            return `M${bx+ur},${by} h${bw-2*ur} q${ur},0 ${ur},${ur} v${bh-ur-lr} q0,${lr} ${-lr},${lr} h${-(bw-2*lr)} q${-lr},0 ${-lr},${-lr} v${-(bh-ur-lr)} q0,${-ur} ${ur},${-ur} Z`;
        };

        let isDragging = false;
        const barEls: { el: SVGPathElement; x: number; y0: number; w: number; targetH: number; si: number; isNeg: boolean }[] = [];


        // Bars — unified group-based render (clustered / stacked / mix)
        // Render in reverse group order so colIdx=0 (leftmost) is appended last = on top for overlap
        [...barGroups].reverse().forEach((grp, revIdx) => {
            const colIdx       = barGroups.length - 1 - revIdx;
            const bwPct        = barWidthPctOf(grp.measures[0]);
            const bw           = Math.max(1, colW * bwPct);
            const overlapShift = colIdx * overlapPct * colW;

            if (grp.measures.length === 1) {
                // ── Standalone (clustered) bar ────────────────────────────────
                const si         = grp.measures[0];
                const followGlow = [fc.followGlowColorBar1, fc.followGlowColorBar2, fc.followGlowColorBar3][si]?.value === true;
                const color      = followGlow ? "currentColor" : this.getBarColor(si);
                const opacity    = this.getBarOpacity(si);
                const onY2       = this.barOnY2(si);
                const yS         = onY2 ? yScale2 : yScale1;
                const series     = visibleBars[si];
                series.points.forEach((p, pi) => {
                    const v = p.y;
                    if (v === 0) return;
                    const y0      = yS(0);
                    const screenV = yS(v);
                    const targetH = Math.abs(y0 - screenV);
                    const isNeg   = v < 0;
                    const x       = padL + pi * groupW + groupOffsetX + colIdx * colW + colW * (1 - bwPct) / 2 - overlapShift;
                    const path    = document.createElementNS("http://www.w3.org/2000/svg", "path");
                    path.setAttribute("d", makeBarPath(x, y0, bw, 0, si));
                    path.setAttribute("fill", color);
                    path.setAttribute("fill-opacity", String(opacity));
                    if (followGlow) path.setAttribute("class", "sc-follows-glow");
                    barEls.push({ el: path, x, y0, w: bw, targetH, si, isNeg });
                    chartContent.appendChild(path);
                });
            } else {
                // ── Stacked group ─────────────────────────────────────────────
                const runPos1 = new Float64Array(numCatPts), runNeg1 = new Float64Array(numCatPts);
                const runPos2 = new Float64Array(numCatPts), runNeg2 = new Float64Array(numCatPts);
                grp.measures.forEach(si => {
                    const followGlow = [fc.followGlowColorBar1, fc.followGlowColorBar2, fc.followGlowColorBar3][si]?.value === true;
                    const color      = followGlow ? "currentColor" : this.getBarColor(si);
                    const opacity    = this.getBarOpacity(si);
                    const onY2       = this.barOnY2(si);
                    const yS         = onY2 ? yScale2 : yScale1;
                    const runPos     = onY2 ? runPos2 : runPos1;
                    const runNeg     = onY2 ? runNeg2 : runNeg1;
                    const series     = visibleBars[si];
                    series.points.forEach((p, pi) => {
                        const v = p.y;
                        if (v === 0) return;
                        const isPos  = v > 0;
                        const run    = isPos ? runPos : runNeg;
                        const base   = run[pi]; run[pi] += v;
                        const y0     = yS(base);
                        const screenT = yS(base + v);
                        const targetH = Math.abs(y0 - screenT);
                        const x       = padL + pi * groupW + groupOffsetX + colIdx * colW + colW * (1 - bwPct) / 2 - overlapShift;
                        const path    = document.createElementNS("http://www.w3.org/2000/svg", "path");
                        path.setAttribute("d", makeBarPath(x, y0, bw, 0, si));
                        path.setAttribute("fill", color);
                        path.setAttribute("fill-opacity", String(opacity));
                        if (followGlow) path.setAttribute("class", "sc-follows-glow");
                        barEls.push({ el: path, x, y0, w: bw, targetH, si, isNeg: !isPos });
                        chartContent.appendChild(path);
                    });
                });
            }
        });

        // ── LINES (on top of bars) ────────────────────────────────────────────
        visibleLines.forEach((series, si) => {
            const origIdx   = d.trendSeries.indexOf(series);
            const followGlow = [fc.followGlowColor1, fc.followGlowColor2, fc.followGlowColor3][origIdx]?.value === true;
            const color     = followGlow ? "currentColor" : this.getSeriesColor(origIdx);
            const style     = this.getSeriesStyle(origIdx);
            const areaOp    = this.getAreaOpacity(origIdx);
            const serYScale = this.lineOnY2(origIdx) ? yScale2 : yScale1;

            const coords = series.points.map((p, i) => ({ x: xScale(i), y: serYScale(p.y) }));
            if (coords.length === 0) return;

            const sClipId   = `sc-s-clip-${origIdx}`;
            const sClip     = document.createElementNS("http://www.w3.org/2000/svg", "clipPath");
            sClip.setAttribute("id", sClipId);
            const sClipRect = svgEl("rect", {
                x: String(padL), y: String(padT - 8),
                width: String(effectivePlotW), height: String(plotH + 8),
                "data-series-clip": series.name,
            }) as SVGRectElement;
            sClip.appendChild(sClipRect);
            defs.appendChild(sClip);

            const seriesGroup = document.createElementNS("http://www.w3.org/2000/svg", "g");
            seriesGroup.setAttribute("class", followGlow ? "sc-series sc-follows-glow" : "sc-series");
            seriesGroup.setAttribute("data-series", series.name);
            seriesGroup.setAttribute("clip-path", `url(#${sClipId})`);

            // Area fill
            if (areaOp > 0) {
                const gradId = `sc-grad-${origIdx}`;
                const grad   = document.createElementNS("http://www.w3.org/2000/svg", "linearGradient");
                grad.setAttribute("id", gradId);
                grad.setAttribute("x1", "0"); grad.setAttribute("y1", "0");
                grad.setAttribute("x2", "0"); grad.setAttribute("y2", "1");
                grad.appendChild(svgEl("stop", { offset: "0%",   "stop-color": color, "stop-opacity": String(areaOp) }));
                grad.appendChild(svgEl("stop", { offset: "100%", "stop-color": color, "stop-opacity": "0" }));
                defs.appendChild(grad);
                let areaD = `M ${coords[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
                for (let ci = 1; ci < coords.length; ci++) {
                    const pp = coords[ci-1], cc = coords[ci], cpx = (cc.x - pp.x) / 2.6;
                    areaD += ` C ${(pp.x+cpx).toFixed(1)} ${pp.y.toFixed(1)} ${(cc.x-cpx).toFixed(1)} ${cc.y.toFixed(1)} ${cc.x.toFixed(1)} ${cc.y.toFixed(1)}`;
                }
                areaD += ` L ${coords[coords.length-1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;
                seriesGroup.appendChild(svgEl("path", { d: areaD, fill: `url(#${gradId})` }));
            }

            // Line (cubic bezier) + halo
            let lineD = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
            for (let ci = 1; ci < coords.length; ci++) {
                const pp = coords[ci-1], cc = coords[ci], cpx = (cc.x - pp.x) / 2.6;
                lineD += ` C ${(pp.x+cpx).toFixed(1)} ${pp.y.toFixed(1)} ${(cc.x-cpx).toFixed(1)} ${cc.y.toFixed(1)} ${cc.x.toFixed(1)} ${cc.y.toFixed(1)}`;
            }
            const dashArr = style === "dashed" ? "6,4" : style === "dotted" ? "2,2" : "";
            seriesGroup.appendChild(svgEl("path", { d: lineD, fill: "none", stroke: color, "stroke-width": "10", "stroke-opacity": "0.18", "stroke-linecap": "round", "stroke-linejoin": "round" }));
            const lineAttrs: Record<string, string> = { d: lineD, fill: "none", stroke: color, "stroke-width": "1.6", "stroke-linecap": "round", "stroke-linejoin": "round" };
            if (dashArr) lineAttrs["stroke-dasharray"] = dashArr;
            seriesGroup.appendChild(svgEl("path", lineAttrs));

            if (showDots) {
                coords.forEach(c => {
                    seriesGroup.appendChild(svgEl("circle", { cx: String(c.x), cy: String(c.y), r: String(dotR), fill: color, stroke: t.card, "stroke-width": "1.5" }));
                });
            }
            // Endpoint glow (first line series only)
            if (si === 0) {
                const last = coords[coords.length - 1];
                seriesGroup.appendChild(svgEl("circle", { cx: String(last.x), cy: String(last.y), r: "5",   fill: color, "fill-opacity": "0.15" }));
                seriesGroup.appendChild(svgEl("circle", { cx: String(last.x), cy: String(last.y), r: "3",   fill: color }));
                seriesGroup.appendChild(svgEl("circle", { cx: String(last.x), cy: String(last.y), r: "1.5", fill: "#fff" }));
            }
            chartContent.appendChild(seriesGroup);
        });

        svg.appendChild(chartContent);

        // X-axis labels
        if (showXLabels) {
            const maxLbls = needsPan ? numGroups : Math.max(2, Math.floor(effectivePlotW / Math.max(1, minGroupW)));
            const lblIdxs: number[] = [];
            if (numGroups <= maxLbls) {
                for (let i = 0; i < numGroups; i++) lblIdxs.push(i);
            } else {
                for (let k = 0; k < maxLbls; k++) {
                    const idx = Math.round(k * (numGroups - 1) / (maxLbls - 1));
                    if (lblIdxs.length === 0 || lblIdxs[lblIdxs.length - 1] !== idx) lblIdxs.push(idx);
                }
            }
            const maxChars = Math.max(3, Math.floor(groupW / barCharW) - 1);
            lblIdxs.forEach(i => {
                const label = this.fmtX(refPts[i].x);
                const displayLabel = label.length > maxChars ? label.slice(0, maxChars - 2) + ".." : label;
                const txt = svgEl("text", {
                    x: String(xScale(i)), y: String(H - 3),
                    "text-anchor": "middle", "font-size": xLabelSize, fill: t.text5, "font-family": "Segoe UI",
                });
                txt.textContent = displayLabel;
                svg.appendChild(txt);
            });
        }

        // Hover overlay (line-chart style crosshair + dots)
        const allSeriesCoords: { x: number; y: number; color: string; name: string; value: number }[][] = [];
        visibleLines.forEach((series) => {
            const origIdx   = d.trendSeries.indexOf(series);
            const serYScale = this.lineOnY2(origIdx) ? yScale2 : yScale1;
            const color     = this.getSeriesColor(origIdx);
            allSeriesCoords.push(series.points.map((p, i) => ({
                x: xScale(i), y: serYScale(p.y), color, name: series.name, value: p.y,
            })));
        });

        const crosshair = svgEl("line", {
            x1: "0", y1: String(padT), x2: "0", y2: String(padT + plotH),
            stroke: t.text5, "stroke-width": "0.8", "stroke-dasharray": "3,3",
            "pointer-events": "none", opacity: "0",
        });
        svg.appendChild(crosshair);

        const hoverDots: SVGGElement[] = [];
        allSeriesCoords.forEach(sc => {
            const color = sc[0]?.color || t.blueLight;
            const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
            g.setAttribute("pointer-events", "none");
            g.setAttribute("opacity", "0");
            g.appendChild(svgEl("circle", { cx: "0", cy: "0", r: "6",   fill: color, "fill-opacity": "0.2" }));
            g.appendChild(svgEl("circle", { cx: "0", cy: "0", r: "3.5", fill: color, stroke: t.card, "stroke-width": "1.2" }));
            g.appendChild(svgEl("circle", { cx: "0", cy: "0", r: "1.4", fill: "#fff" }));
            svg.appendChild(g);
            hoverDots.push(g as SVGGElement);
        });

        const overlay = svgEl("rect", {
            x: String(padL), y: String(padT), width: String(effectivePlotW), height: String(plotH),
            fill: "transparent", "pointer-events": "all",
        });

        let hoverTimer = 0, hoveredIdx = -1, dragStartX = -1, dragStartPan = 0;

        const clearHighlight = () => {
            crosshair.setAttribute("opacity", "0");
            hoverDots.forEach(g => g.setAttribute("opacity", "0"));
        };

        overlay.addEventListener("mousemove", (e: Event) => {
            const me = e as MouseEvent;
            if (needsPan && dragStartX >= 0) {
                const delta = dragStartX - me.clientX;
                if (Math.abs(delta) > 3) isDragging = true;
                if (isDragging) {
                    this._chartPanX = Math.max(0, Math.min(dragStartPan + delta, naturalW - W));
                    svg.style.transform = `translateX(-${this._chartPanX}px)`;
                    if (hoverTimer) clearTimeout(hoverTimer);
                    this.tooltipService.hide({ immediately: true, isTouchEvent: false });
                    return;
                }
            }
            const svgRect = svg.getBoundingClientRect();
            const scaleX  = effectiveW / svgRect.width;
            const mouseX  = (me.clientX - svgRect.left) * scaleX;
            let nearestIdx = 0, nearestDist = Infinity;
            for (let i = 0; i < numGroups; i++) {
                const dist = Math.abs(xScale(i) - mouseX);
                if (dist < nearestDist) { nearestDist = dist; nearestIdx = i; }
            }
            hoveredIdx = nearestIdx;
            const snapX = xScale(nearestIdx);
            crosshair.setAttribute("x1", String(snapX)); crosshair.setAttribute("x2", String(snapX));
            crosshair.setAttribute("opacity", "1");
            const tooltipItems: VisualTooltipDataItem[] = [];
            // Bar series values
            visibleBars.forEach((series, si) => {
                const p = series.points[nearestIdx];
                if (p) tooltipItems.push({ displayName: series.name, value: this.fmtBarY(si, p.y) });
            });
            // Line series values + hover dots
            allSeriesCoords.forEach((sc, si) => {
                if (nearestIdx < sc.length) {
                    const pt = sc[nearestIdx];
                    const g  = hoverDots[si];
                    g.setAttribute("transform", `translate(${pt.x}, ${pt.y})`);
                    (g.children[0] as SVGCircleElement).setAttribute("fill", pt.color);
                    (g.children[1] as SVGCircleElement).setAttribute("fill", pt.color);
                    g.setAttribute("opacity", "1");
                    tooltipItems.push({ displayName: pt.name, value: this.fmtY(si, pt.value) });
                }
            });
            tooltipItems.unshift({ displayName: "Date", value: this.fmtX(refPts[nearestIdx].x) });
            if (hoverTimer) clearTimeout(hoverTimer);
            hoverTimer = window.setTimeout(() => {
                this.tooltipService.show({ dataItems: tooltipItems, identities: [], coordinates: [me.clientX, me.clientY], isTouchEvent: false });
            }, 30) as any;
        });

        overlay.addEventListener("mousedown", (e: Event) => {
            if (!needsPan) return;
            const me = e as MouseEvent;
            dragStartX = me.clientX; dragStartPan = this._chartPanX; isDragging = false;
            chartWrap.style.cursor = "grabbing";
        });
        document.addEventListener("mouseup", () => { dragStartX = -1; if (needsPan) chartWrap.style.cursor = "grab"; }, { once: true });
        overlay.addEventListener("mouseleave", () => {
            dragStartX = -1;
            if (needsPan) chartWrap.style.cursor = "grab";
            if (hoverTimer) clearTimeout(hoverTimer);
            this.tooltipService.hide({ immediately: true, isTouchEvent: false });
            clearHighlight();
        });
        overlay.addEventListener("click", () => {
            if (isDragging) { isDragging = false; return; }
            if (hoveredIdx < 0 || hoveredIdx >= refPts.length) return;
            const pX = refPts[hoveredIdx].x;
            if (this._selectedFilter === "xaxis" && this._selectedXValue === pX) { this.clearCrossFilter(); }
            else { this.applyCrossFilter(this._xAxisTarget, [this.xValueToFilter(pX)]); this._selectedFilter = "xaxis"; this._selectedXValue = pX; }
        });

        svg.appendChild(overlay);
        chartWrap.appendChild(svg);
        if (needsPan) chartWrap.style.cursor = "grab";

        // Animation: bars grow; lines are drawn immediately (full-width clip kept)
        const anim = this.fmtSettings.chart;
        if (anim.enableAnimation.value && !skipAnimation) {
            this._chartGeneration++;
            const gen = this._chartGeneration;
            const barDur   = anim.barResizeSpeed.value || 400;
            const barStart = performance.now();
            const barTick  = (now: number) => {
                if (this._chartGeneration !== gen) return;
                const p  = Math.min((now - barStart) / barDur, 1);
                const ep = 1 - Math.pow(1 - p, 3);
                barEls.forEach(b => {
                    const h = b.targetH * ep;
                    if (b.isNeg) {
                        b.el.setAttribute("d", makeBarPath(b.x, b.y0, b.w, h, b.si));
                    } else {
                        b.el.setAttribute("d", makeBarPath(b.x, b.y0 - h, b.w, h, b.si));
                    }
                });
                if (p < 1) requestAnimationFrame(barTick);
            };
            requestAnimationFrame(barTick);
        } else {
            barEls.forEach(b => {
                if (b.isNeg) {
                    b.el.setAttribute("d", makeBarPath(b.x, b.y0, b.w, b.targetH, b.si));
                } else {
                    b.el.setAttribute("d", makeBarPath(b.x, b.y0 - b.targetH, b.w, b.targetH, b.si));
                }
            });
        }
    }

    private findSeriesGroup(svg: SVGSVGElement, name: string): SVGGElement | null {
        const groups = svg.querySelectorAll("g.sc-series");
        for (const g of Array.from(groups)) {
            if (g.getAttribute("data-series") === name) return g as SVGGElement;
        }
        return null;
    }

    private findSeriesClipRect(svg: SVGSVGElement, name: string): SVGRectElement | null {
        const rects = svg.querySelectorAll("rect[data-series-clip]");
        for (const r of Array.from(rects)) {
            if (r.getAttribute("data-series-clip") === name) return r as SVGRectElement;
        }
        return null;
    }

    private animateClipRectWidth(rect: SVGRectElement, from: number, to: number, dur: number, onDone: () => void): void {
        const start = performance.now();
        const ease = (t: number) => 1 - Math.pow(1 - t, 3);
        const tick = (now: number) => {
            const p = Math.min((now - start) / dur, 1);
            const w = Math.max(0, from + (to - from) * ease(p));
            rect.setAttribute("width", w.toFixed(1));
            if (p < 1) requestAnimationFrame(tick);
            else { rect.setAttribute("width", String(Math.max(0, to))); onDone(); }
        };
        requestAnimationFrame(tick);
    }

    private animateErase(svg: SVGSVGElement, durationMs: number, gen: number, onDone: () => void): void {
        const isCurrent = () => this._chartGeneration === gen;
        (svg as any).dataset.erasing = "1";

        // Find the clip-path rect (created during draw animation or bar chart setup)
        const clipRect = svg.querySelector("clipPath rect") as SVGRectElement | null;
        if (!clipRect) {
            // No clip-path — quick opacity fallback
            svg.style.transition = "opacity 200ms ease";
            svg.style.opacity = "0";
            setTimeout(() => {
                if (isCurrent() && svg.parentNode) { svg.parentNode.removeChild(svg); onDone(); }
            }, 220);
            return;
        }

        // Read CURRENT clip rect dimensions (handles mid-draw interrupt — starts from wherever draw got to)
        const isBar = svg.querySelector("rect[rx]") != null;
        const currentW = parseFloat(clipRect.getAttribute("width") || "0");
        const currentH = parseFloat(clipRect.getAttribute("height") || "0");
        const duration = Math.max(100, durationMs);
        const start = performance.now();
        const easeIn = (t: number) => t * t;

        const step = (now: number) => {
            if (!isCurrent()) { delete (svg as any).dataset.erasing; return; }
            const t = Math.min(1, (now - start) / duration);
            const remaining = 1 - easeIn(t);

            if (isBar) {
                // Bars: shrink height from top (bars disappear upward)
                const h = Math.max(0, currentH * remaining);
                clipRect.setAttribute("height", String(h));
                clipRect.setAttribute("transform", `translate(0, ${currentH - h})`);
            } else {
                // Lines: shrink width from right (line erases right to left)
                clipRect.setAttribute("width", String(Math.max(0, currentW * remaining)));
            }

            if (t < 1) {
                requestAnimationFrame(step);
            } else {
                delete (svg as any).dataset.erasing;
                if (svg.parentNode) svg.parentNode.removeChild(svg);
                onDone();
            }
        };
        requestAnimationFrame(step);

        // Safety timeout
        setTimeout(() => {
            if (!isCurrent()) return;
            delete (svg as any).dataset.erasing;
            if (svg.parentNode) svg.parentNode.removeChild(svg);
            onDone();
        }, duration + 200);
    }

    private renderLegend(container: HTMLElement): void {
        const d = this.data;
        const fontPx = ((this.fmtSettings.chart.legendFontSize.value ?? 8.5) * this.textScale) + "px";

        // Wrapper: left arrow · scrollable strip · right arrow
        const wrap       = el("div", "sc-chart-legend-wrap", container);
        const leftArrow  = el("div", "sc-legend-arrow sc-legend-arrow-l", wrap);
        leftArrow.textContent = "‹";
        const legend     = el("div", "sc-chart-legend", wrap);
        const rightArrow = el("div", "sc-legend-arrow sc-legend-arrow-r", wrap);
        rightArrow.textContent = "›";

        const scrollAmt = Math.round(120 * (this.scale || 1));
        const syncArrows = () => {
            const overflow = legend.scrollWidth > legend.clientWidth + 2;
            const atStart  = legend.scrollLeft <= 2;
            const atEnd    = legend.scrollLeft >= legend.scrollWidth - legend.clientWidth - 2;
            leftArrow.style.visibility  = (!overflow || atStart) ? "hidden" : "visible";
            rightArrow.style.visibility = (!overflow || atEnd)   ? "hidden" : "visible";
        };
        leftArrow.addEventListener ("click", () => { legend.scrollBy({ left: -scrollAmt, behavior: "smooth" }); });
        rightArrow.addEventListener("click", () => { legend.scrollBy({ left:  scrollAmt, behavior: "smooth" }); });
        legend.addEventListener("scroll", syncArrows);
        requestAnimationFrame(syncArrows);   // initial state after items are added

        const totalSeries = d.barSeries.length + d.trendSeries.length;

        // Bar series first (square icon ■)
        d.barSeries.forEach((series, i) => {
            const color = this.getBarColor(i);
            const item = el("div", "sc-chart-legend-item", legend);
            if (this._hiddenBarMeasures.has(series.name)) item.style.opacity = "0.35";
            const dot = el("span", "sc-chart-legend-dot", item);
            dot.style.backgroundColor = color;
            dot.style.borderRadius = "2px";  // square for bars
            const lbl = el("span", "", item);
            lbl.textContent = series.name;
            lbl.style.fontSize = fontPx;
            item.style.cursor = "pointer";
            item.addEventListener("click", () => {
                const visibleBars = d.barSeries.filter(s => !this._hiddenBarMeasures.has(s.name)).length;
                const visibleLines = d.trendSeries.filter(s => !this._hiddenMeasures.has(s.name)).length;
                if (this._hiddenBarMeasures.has(series.name)) {
                    this._hiddenBarMeasures.delete(series.name);
                } else if (visibleBars + visibleLines > 1) {
                    this._hiddenBarMeasures.add(series.name);
                } else {
                    return;
                }
                this._forceChartRerender = true;
                this.renderCard();
            });
        });

        // Line series (dot icon ●)
        d.trendSeries.forEach((series, i) => {
            const color = this.getSeriesColor(i);
            const item = el("div", "sc-chart-legend-item", legend);
            if (this._hiddenMeasures.has(series.name)) item.style.opacity = "0.35";
            const dot = el("span", "sc-chart-legend-dot", item);
            dot.style.backgroundColor = color;
            const lbl = el("span", "", item);
            lbl.textContent = series.name;
            lbl.style.fontSize = fontPx;
            item.style.cursor = "pointer";
            item.addEventListener("click", () => {
                const visibleBars = d.barSeries.filter(s => !this._hiddenBarMeasures.has(s.name)).length;
                const visible = d.trendSeries.filter(s => !this._hiddenMeasures.has(s.name)).length;
                if (this._hiddenMeasures.has(series.name)) {
                    this._hiddenMeasures.delete(series.name);
                    this._pendingLegendToggle = { name: series.name, action: "show" };
                } else if (visible + visibleBars > 1) {
                    this._hiddenMeasures.add(series.name);
                    this._pendingLegendToggle = { name: series.name, action: "hide" };
                } else {
                    return;
                }
                this.renderCard();
            });
        });
    }

    private attachChipsObserver(chipsEl: HTMLElement): void {
        if (this._chipsResizeObserver) this._chipsResizeObserver.disconnect();
        const scale = this.scale || 1;
        // Minimum readable chip width — if a grid column drops below this, auto-compact.
        const minChipW = Math.round(70 * scale);
        let timer = 0;

        this._chipsResizeObserver = new ResizeObserver(() => {
            if (timer) clearTimeout(timer);
            timer = window.setTimeout(() => {
                const cols = Math.max(1, Math.min(10, this.fmtSettings.indicators.columns.value ?? 2));
                const hasChart = this.data.trendSeries.length > 0;
                const isManuallyBelow = (dropVal(this.fmtSettings.chart.placement) || "side") === "below";

                // Read actual chip area width — accurate regardless of left-panel flex mode.
                const chipColW = chipsEl.clientWidth / cols;

                // Compact when each chip column would be narrower than the minimum readable width.
                const shouldCompact = hasChart && !isManuallyBelow && chipColW < minChipW;
                // Hysteresis: release only when chips are comfortably wider (20% margin).
                const shouldRelease = !hasChart || isManuallyBelow || chipColW >= minChipW * 1.2;

                if (shouldCompact && !this._autoCompactChart) {
                    this._autoCompactChart = true;
                    this._forceChartRerender = true;
                    this.root.classList.add("sc-compact-chart");
                    this.renderCard();
                } else if (shouldRelease && this._autoCompactChart) {
                    this._autoCompactChart = false;
                    this._forceChartRerender = true;
                    this.root.classList.remove("sc-compact-chart");
                    this.renderCard();
                }
            }, 150) as any;
        });
        this._chipsResizeObserver.observe(this.root);
    }

    private attachResizeObserver(chartWrap: HTMLElement): void {
        if (this._resizeObserver) this._resizeObserver.disconnect();
        let lastW = chartWrap.clientWidth;
        let timer = 0;
        this._resizeObserver = new ResizeObserver(() => {
            if (timer) clearTimeout(timer);
            timer = window.setTimeout(() => {
                const newW = chartWrap.clientWidth;
                if (Math.abs(newW - lastW) > 10) {
                    lastW = newW;
                    chartWrap.innerHTML = "";
                    this.renderChart(chartWrap, true);   // skipAnimation on resize settle
                }
            }, 200) as any;
        });
        this._resizeObserver.observe(chartWrap);
    }

    // ─── PROGRESS BAR ───
    private renderProgressBar(content: HTMLElement): void {
        const d = this.data;
        const t = this.theme;
        const fmt = this.fmtSettings;
        const barClr = clrVal(fmt.progress.barColor);
        const tgtClr = clrVal(fmt.progress.markerColor);

        const wrap = el("div", "sc-progress", content);

        const header = el("div", "sc-prog-header", wrap);
        const label = el("span", "sc-prog-label", header);
        label.textContent = d.targetLabel || this.resolveLabel("targetValue", "Progress");

        const pctSpan = el("span", "sc-prog-pct", header);
        const pct = d.targetGoal && d.targetGoal > 0
            ? Math.round(((d.targetValue || 0) / d.targetGoal) * 100)
            : 0;
        const goalUnits = dropVal(fmt.progress.goalDispUnits) || "auto";
        const goalFmt = d.targetGoal != null
            ? this.dispFmt(d.targetGoal, goalUnits, this.formats.targetGoal)
            : "";
        pctSpan.innerHTML = `<span class="val">${pct}%</span> <span class="of">of ${escapeHtml(goalFmt)}</span>`;

        const track = el("div", "sc-prog-track", wrap);
        const fillEl = el("div", "sc-prog-fill", track);
        fillEl.style.width = `${clamp(pct, 0, 100)}%`;
        const gradScale = (d.targetGoal != null && d.targetGoal > 0) ? d.targetGoal : d.targetValue;
        if (d.barColorStops && (gradScale ?? 0) > 0) {
            fillEl.style.background = buildBarGradient(gradScale!, fmt.progress.gradSmooth?.value === true, d.barColorStops);
        } else if (barClr) {
            fillEl.style.background = `linear-gradient(90deg, ${barClr}88, ${barClr})`;
        }

        // Target marker at Target Marker / Target Goal
        if (d.targetMarker != null && d.targetGoal && d.targetGoal > 0) {
            const targetPct = clamp((d.targetMarker / d.targetGoal) * 100, 0, 100);
            const marker = el("div", "sc-prog-target", track);
            marker.style.left = `${targetPct}%`;
            if (tgtClr) marker.style.background = tgtClr;

            const lbl = el("div", "sc-prog-target-lbl", track);
            lbl.style.left = `${targetPct}%`;
            // Shift by the same % of its own width so the label stays inside the track at 0% / 100%
            lbl.style.transform = `translateX(-${targetPct}%)`;
            lbl.textContent = `${this.dispFmt(d.targetMarker, goalUnits, this.formats.targetMarker)} target`;
            if (tgtClr) lbl.style.color = tgtClr;
        }
    }

    // ─── TABLE ───
    private renderTable(content: HTMLElement): void {
        const d = this.data;
        const t = this.theme;
        const table = el("div", "sc-table", content);

        // Hover style class — drives CSS-only hover effect (accent strip + wash + optional bloom)
        const glowOn      = this.fmtSettings.table.rowHoverGlow.value === true;
        const hoverStyle  = dropVal(this.fmtSettings.table.hoverStyle) || "refined";
        if (glowOn) table.classList.add(`sc-hover-${hoverStyle}`);

        // Header row with real field names + per-column format settings
        const thFmt = this.fmtSettings.table;
        const globalFs = thFmt.headerFontSize.value || 9;
        const globalColor = clrVal(thFmt.headerTextColor);
        const globalBg = clrVal(thFmt.headerBgColor);

        // Effective alignment per section: section override > header default
        const hdrAlign  = dropVal(thFmt.headerAlign)   || "left";
        const catAlign  = dropVal(thFmt.categoryAlign)  || hdrAlign;
        const valAlign  = dropVal(thFmt.valuesAlign)    || hdrAlign;

        const stackMode = thFmt.switchColsToRows.value === true;
        const noCategory = !this.mapped.tableCategory;

        const jMap0: Record<string, string> = { left: "flex-start", center: "center", right: "flex-end" };

        // Header row:
        //  - with category: full header (category col + value col[s])
        //  - no category + normal mode: value column headers only (so user can read measure names)
        //  - no category + stack mode: no header (measure names appear as row labels on the left)
        if (!noCategory || (!stackMode && d.tableRows[0]?.values.length > 0)) {
            const thead = el("div", "sc-trow sc-trow-header", table);
            if (globalBg) thead.style.background = globalBg;

            if (!noCategory) {
                // Category column header
                const catHeader = el("div", "sc-tinfo", thead);
                const catLabel = el("div", "sc-tname sc-theader-label", catHeader);
                catLabel.textContent = this.resolveLabel("tableCategory", "Category");
                this.applyHeaderColStyle(catLabel, thead, 0, globalFs, globalColor, globalBg, catAlign);
            }

            if (!noCategory && stackMode) {
                // Stack mode + category: values are rows not columns — no value column header
            } else {
                // Normal mode (with or without category): one header per bound value column
                let hdrColIdx = noCategory ? 0 : 1;
                for (const v of (d.tableRows[0]?.values ?? [])) {
                    const valHeader = el("span", "sc-tval sc-theader-label", thead);
                    valHeader.textContent = v.label || this.resolveLabel("tableValues", "Value");
                    this.applyHeaderColStyle(valHeader, thead, hdrColIdx, globalFs, globalColor, globalBg, valAlign);
                    valHeader.style.justifyContent = jMap0[valAlign] || "flex-end";
                    hdrColIdx++;
                }
            }
        }


        const tbody = el("div", "sc-tbody", table);
        const jMapV: Record<string, string> = { left: "flex-start", center: "center", right: "flex-end" };
        const hAlignV = dropVal(thFmt.headerAlign) || "left";
        const vAlignV = dropVal(thFmt.valuesAlign)  || hAlignV;
        const tooltipsOn = this.fmtSettings.table.tableTooltips.value !== false;

        // Helper: attach common tr events (click / contextmenu / hover / tooltip)
        // In stack mode, `catKey` is set so click selects all sub-rows for the same category.
        const attachTrEvents = (
            tr: HTMLElement,
            row: typeof d.tableRows[0],
            tooltipItems: () => VisualTooltipDataItem[]
        ) => {
            tr.style.cursor = "pointer";
            tr.addEventListener("click", (e: MouseEvent) => {
                e.stopPropagation();
                // In stack mode select all sibling sub-rows for same category
                const catKey = tr.dataset.catKey;
                const peers: HTMLElement[] = catKey
                    ? Array.from(tbody.querySelectorAll<HTMLElement>("[data-cat-key]")).filter(r => r.dataset.catKey === catKey)
                    : [tr];
                if (e.ctrlKey || e.metaKey) {
                    const nowOn = !tr.classList.contains("sc-trow-selected");
                    peers.forEach(r => r.classList.toggle("sc-trow-selected", nowOn));
                    this.applyTableSelection(table);
                } else {
                    const alreadySelected = tr.classList.contains("sc-trow-selected");
                    table.querySelectorAll(".sc-trow-selected").forEach(r => r.classList.remove("sc-trow-selected"));
                    if (alreadySelected) {
                        this.clearCrossFilter();
                        table.querySelectorAll(".sc-trow-dimmed").forEach(r => r.classList.remove("sc-trow-dimmed"));
                    } else {
                        peers.forEach(r => r.classList.add("sc-trow-selected"));
                        this.applyCrossFilter(this._tableCatTarget, [row.category]);
                        this._selectedFilter = "table";
                        this.dimNonSelectedRows(table);
                    }
                }
            });
            tr.addEventListener("contextmenu", (e: MouseEvent) => {
                e.preventDefault();
                e.stopPropagation();
                this.selectionManager.showContextMenu(row.selectionId, { x: e.clientX, y: e.clientY });
            });
            tr.addEventListener("mouseenter", () => tr.classList.add("sc-trow-hover"));
            tr.addEventListener("mouseleave", () => {
                tr.classList.remove("sc-trow-hover");
                if (tooltipsOn) this.tooltipService.hide({ immediately: true, isTouchEvent: false });
            });
            let ttTimer = 0;
            tr.addEventListener("mousemove", (e: MouseEvent) => {
                if (!tooltipsOn) return;
                if (ttTimer) return;
                ttTimer = window.setTimeout(() => { ttTimer = 0; }, 50) as any;
                this.tooltipService.show({
                    dataItems: tooltipItems(),
                    identities: [row.selectionId],
                    coordinates: [e.clientX, e.clientY],
                    isTouchEvent: false,
                });
            });
        };

        // Helper: render a single value chip into a parent element
        const renderValChip = (parent: HTMLElement, colIdx: number, v: typeof d.tableRows[0]["values"][0], row: typeof d.tableRows[0]) => {
            const valEl = el("span", "sc-tval", parent);
            valEl.dataset.colIdx = String(colIdx);
            valEl.style.justifyContent = jMapV[vAlignV] || "flex-end";
            const colType = this.getEffectiveColType(colIdx);
            const chip = el("span", "sc-tval-chip", valEl);
            if (colType === "bar") {
                this.renderTableBar(chip, colIdx, v.value, v.color, v.trackFx, v.barMaxFx ?? null);
            } else if (colType === "indicator") {
                this.renderTableIndicator(chip, colIdx, v.value, v.indFx);
            } else {
                chip.textContent = this.fmtTableVal(colIdx, v.value);
            }
            if (colType !== "bar") {
                this.applyValColStyle(chip, colIdx, v.textFx || row.valColor, v.bgFx || row.valBgColor);
            }
            if (colType === "indicator") {
                this.applyIndicatorCellDefaults(chip, colIdx, v.value, row.valBgColor);
            }
        };

        let subRowIdx = 0; // running counter for even/odd in stack mode

        d.tableRows.forEach((row, i) => {
            if (stackMode) {
                // ── STACK MODE: one tr per (category × value) ──
                // When a category is bound, render it as its own dedicated header row so
                // every measure sub-row has equal height/spacing.
                if (!noCategory) {
                    const catRow = el("div", "sc-trow sc-trow-cat-header", tbody);
                    catRow.dataset.catKey = row.category + "|||" + i;
                    if (row.glowColor) catRow.style.setProperty("--sc-row-glow-rgb", hexToRgb(row.glowColor));
                    else               catRow.style.removeProperty("--sc-row-glow-rgb");
                    const catBgFx = row.rowEvenBgFx || row.rowOddBgFx;
                    if (catBgFx) catRow.style.backgroundColor = catBgFx;
                    if (row.gridlineHFx) catRow.style.setProperty("--sc-tbl-hgrid", row.gridlineHFx);
                    else                 catRow.style.removeProperty("--sc-tbl-hgrid");
                    if (row.gridlineVFx) catRow.style.setProperty("--sc-tbl-vgrid", row.gridlineVFx);
                    else                 catRow.style.removeProperty("--sc-tbl-vgrid");

                    const catInfo = el("div", "sc-tinfo", catRow);
                    const catNameEl = el("div", "sc-tname", catInfo);
                    catNameEl.textContent = row.category;
                    catNameEl.style.textAlign = catAlign;
                    if (row.catColor)   catNameEl.style.color = row.catColor;
                    if (row.catBgColor) {
                        const op = clamp(thFmt.bgOpacity?.value ?? 20, 0, 100) / 100;
                        const br = clamp(thFmt.bgBorderRadius?.value ?? 5, 0, 100);
                        const bw = clamp(thFmt.bgBorderWidth?.value  ?? 1, 0,  20);
                        catNameEl.style.backgroundColor = `rgba(${hexToRgb(row.catBgColor)},${op})`;
                        catNameEl.style.border          = `${bw * this.scale}px solid ${row.catBgColor}`;
                        catNameEl.style.borderRadius    = `${br * this.scale}px`;
                        catNameEl.style.padding         = `${2 * this.scale}px ${6 * this.scale}px`;
                    }
                    attachTrEvents(catRow, row,
                        () => [{ displayName: row.category, value: "" },
                               ...row.values.map((v2, ci) => ({ displayName: v2.label, value: this.fmtTableVal(ci, v2.value) }))]);
                }

                row.values.forEach((v, colIdx) => {
                    const tr = el("div", `sc-trow ${subRowIdx % 2 === 0 ? "sc-trow-even" : "sc-trow-odd"}`, tbody);
                    subRowIdx++;
                    tr.dataset.catKey = row.category + "|||" + i;

                    if (row.glowColor) tr.style.setProperty("--sc-row-glow-rgb", hexToRgb(row.glowColor));
                    else               tr.style.removeProperty("--sc-row-glow-rgb");
                    const subBgFx = (subRowIdx - 1) % 2 === 0 ? row.rowEvenBgFx : row.rowOddBgFx;
                    if (subBgFx) tr.style.backgroundColor = subBgFx;
                    if (row.gridlineHFx) tr.style.setProperty("--sc-tbl-hgrid", row.gridlineHFx);
                    else                 tr.style.removeProperty("--sc-tbl-hgrid");
                    if (row.gridlineVFx) tr.style.setProperty("--sc-tbl-vgrid", row.gridlineVFx);
                    else                 tr.style.removeProperty("--sc-tbl-vgrid");

                    // Info column: just measure name (category is in the dedicated header row above)
                    if (noCategory) {
                        // No category — measure name as row label with forced width
                        const info = el("div", "sc-tinfo", tr);
                        info.style.flex = "0 0 35%";
                        info.style.overflow = "hidden";
                        const nameEl = el("div", "sc-tname sc-theader-label", info);
                        nameEl.textContent = v.label || `Measure ${colIdx + 1}`;
                        this.applyHeaderColStyle(nameEl, tr, colIdx, globalFs, globalColor, "", catAlign);
                    } else {
                        const info = el("div", "sc-tinfo", tr);
                        if (v.label) {
                            const mLabel = el("div", "sc-tsub sc-tmeasure-label", info);
                            mLabel.textContent = v.label;
                        }
                    }

                    renderValChip(tr, colIdx, v, row);

                    attachTrEvents(tr, row,
                        () => [{ displayName: row.category, value: "" },
                                { displayName: v.label, value: this.fmtTableVal(colIdx, v.value) }]);
                });
            } else {
                // ── NORMAL MODE: one tr per category, N value cells inline ──
                const tr = el("div", `sc-trow ${i % 2 === 0 ? "sc-trow-even" : "sc-trow-odd"}`, tbody);

                if (row.glowColor) tr.style.setProperty("--sc-row-glow-rgb", hexToRgb(row.glowColor));
                else               tr.style.removeProperty("--sc-row-glow-rgb");
                const rowBgFx = i % 2 === 0 ? row.rowEvenBgFx : row.rowOddBgFx;
                if (rowBgFx) tr.style.backgroundColor = rowBgFx;
                if (row.gridlineHFx) tr.style.setProperty("--sc-tbl-hgrid", row.gridlineHFx);
                else                 tr.style.removeProperty("--sc-tbl-hgrid");
                if (row.gridlineVFx) tr.style.setProperty("--sc-tbl-vgrid", row.gridlineVFx);
                else                 tr.style.removeProperty("--sc-tbl-vgrid");

                if (!noCategory) {
                    const info = el("div", "sc-tinfo", tr);
                    const name = el("div", "sc-tname", info);
                    name.textContent = row.category;
                    name.style.textAlign = catAlign;
                    if (row.catColor)   name.style.color = row.catColor;
                    if (row.catBgColor) {
                        const op = clamp(thFmt.bgOpacity?.value ?? 20, 0, 100) / 100;
                        const br = clamp(thFmt.bgBorderRadius?.value ?? 5, 0, 100);
                        const bw = clamp(thFmt.bgBorderWidth?.value  ?? 1, 0,  20);
                        name.style.backgroundColor = `rgba(${hexToRgb(row.catBgColor)},${op})`;
                        name.style.border          = `${bw * this.scale}px solid ${row.catBgColor}`;
                        name.style.borderRadius    = `${br * this.scale}px`;
                        name.style.padding         = `${2 * this.scale}px ${6 * this.scale}px`;
                    }
                }

                row.values.forEach((v, colIdx) => renderValChip(tr, colIdx, v, row));

                attachTrEvents(tr, row, () => {
                    const items: VisualTooltipDataItem[] = noCategory
                        ? row.values.map((v, colIdx) => ({ displayName: v.label, value: this.fmtTableVal(colIdx, v.value) }))
                        : [{ displayName: row.category, value: "" },
                           ...row.values.map((v, colIdx) => ({ displayName: v.label, value: this.fmtTableVal(colIdx, v.value) }))];
                    return items;
                });
            }
        });

        // Normalize chip widths per column: all chips in a column share the width of the widest
        this.normalizeTableChipWidths(table);

        // Click on table background → clear selection
        table.addEventListener("click", (e: MouseEvent) => {
            if (e.target === table) {
                table.querySelectorAll(".sc-trow-selected").forEach(r => r.classList.remove("sc-trow-selected"));
                this.clearCrossFilter();
                this.clearTableDimming(table);
            }
        });
    }

    // ── Table selection helpers ──
    private applyTableSelection(table: HTMLElement): void {
        const selected = table.querySelectorAll(".sc-trow-selected");
        if (selected.length === 0) {
            this.clearCrossFilter();
            this.clearTableDimming(table);
        } else {
            const categories: string[] = [];
            selected.forEach(r => {
                const idx = Array.from(table.children).indexOf(r);
                if (idx >= 0 && idx < this.data.tableRows.length) {
                    categories.push(this.data.tableRows[idx].category);
                }
            });
            this.applyCrossFilter(this._tableCatTarget, categories);
            this._selectedFilter = "table";
            this.dimNonSelectedRows(table);
        }
    }

    private dimNonSelectedRows(table: HTMLElement): void {
        const hasSelected = table.querySelector(".sc-trow-selected") != null;
        table.querySelectorAll(".sc-trow").forEach(r => {
            (r as HTMLElement).classList.toggle("sc-trow-dimmed", hasSelected && !r.classList.contains("sc-trow-selected"));
        });
    }

    private clearTableDimming(table: HTMLElement): void {
        table.querySelectorAll(".sc-trow-dimmed").forEach(r => r.classList.remove("sc-trow-dimmed"));
    }

    // ─── INDEPENDENT CROSS-FILTER (tableCategory vs lineChartXAxis) ───
    // In matrix mode, applyJsonFilter scopes each cross-filter to one column via queryName.
    private refreshFilterTargets(): void {
        this._tableCatTarget = null;
        this._xAxisTarget = null;
        const cols = (this._currentDataView?.metadata?.columns as any[]) || [];
        for (const c of cols) {
            const qn = c.queryName as string | undefined;
            if (!qn) continue;
            const dot = qn.lastIndexOf(".");
            const tgt = dot > 0 ? { table: qn.slice(0, dot), column: qn.slice(dot + 1) } : { table: "", column: qn };
            if (c.roles?.["tableCategory"]) this._tableCatTarget = tgt;
            if (c.roles?.["lineChartXAxis"]) this._xAxisTarget = tgt;
        }
    }

    private applyCrossFilter(target: { table: string; column: string } | null, values: (string | number)[]): void {
        if (!target || values.length === 0) { this.clearCrossFilter(); return; }
        const filter = {
            $schema: "http://powerbi.com/product/schema#basic",
            target,
            operator: "In",
            values,
            filterType: 1,
        };
        this.host.applyJsonFilter(filter as any, "general", "filter", 0 /* merge */);
    }

    private clearCrossFilter(): void {
        this.host.applyJsonFilter(null as any, "general", "filter", 1 /* remove */);
        this._selectedFilter = "none";
        this._selectedXValue = null;
    }

    private xValueToFilter(x: string | number | Date): string | number {
        if (x instanceof Date) return x.toISOString();
        return x as any;
    }

    // ─── FORMAT HELPERS (thread PBI column formats to display sites) ───
    // All helpers fall back to the legacy formatNumber()/String() path when no
    // formatter was resolved at parse time (e.g., preview mode, no bound measures).
    /**
     * Compact axis-tick formatter. Picks K/M/B scale from axisMax so all ticks share
     * the same unit. Used for Y-axis labels only — tooltips still use fmtY (full precision).
     * e.g. axisMax=6 000 000 → ticks show "0", "2M", "4M", "6M"
     */
    private fmtYAxisTick(axisMax: number, tick: number): string {
        if (tick === 0) return "0";
        const abs = Math.abs(axisMax);
        const compact = (v: number): string => {
            const r = Math.round(v * 10) / 10;
            return r === Math.round(r) ? String(Math.round(r)) : r.toFixed(1);
        };
        if (abs >= 1e9) return compact(tick / 1e9) + "B";
        if (abs >= 1e6) return compact(tick / 1e6) + "M";
        if (abs >= 1e3) return compact(tick / 1e3) + "K";
        return compact(tick);
    }

    private dispFmt(v: any, units: string | null | undefined, fmt: (v: any) => string): string {
        if (typeof v !== "number" || !isFinite(v)) return fmt(v);
        if (!units || units === "none") return fmt(v);

        // Auto: pick scale per-value — each row can show a different unit
        if (units === "auto") {
            const abs = Math.abs(v);
            const pick: [number, string] | null =
                abs >= 1e12 ? [1e12, "T"] :
                abs >= 1e9  ? [1e9,  "B"] :
                abs >= 1e6  ? [1e6,  "M"] :
                abs >= 1e3  ? [1e3,  "K"] : null;
            if (!pick) return fmt(v);
            const scaled = v / pick[0];
            const str = Math.abs(scaled) >= 100
                ? scaled.toFixed(0)
                : Math.abs(scaled) >= 10
                    ? scaled.toFixed(1).replace(/\.0$/, "")
                    : scaled.toFixed(2).replace(/\.?0+$/, "");
            return str + pick[1];
        }

        const scales: Record<string, [number, string]> = {
            thousands: [1e3,  "K"],
            millions:  [1e6,  "M"],
            billions:  [1e9,  "B"],
            trillions: [1e12, "T"],
        };
        const sc = scales[units];
        if (!sc) return fmt(v);
        const scaled = v / sc[0];
        const str = Math.abs(scaled) >= 100
            ? scaled.toFixed(0)
            : Math.abs(scaled) >= 10
                ? scaled.toFixed(1).replace(/\.0$/, "")
                : scaled.toFixed(2).replace(/\.?0+$/, "");
        return str + sc[1];
    }
    private fmtY(seriesIdx: number, v: any): string {
        const lc = this.fmtSettings.chart;
        const duSlots = [lc.lineDispUnits1, lc.lineDispUnits2, lc.lineDispUnits3];
        const units = seriesIdx < duSlots.length ? (dropVal(duSlots[seriesIdx]) || "auto") : "auto";
        const f = this.formats.lineChartYSeries[seriesIdx];
        const fmt = (x: any) => f ? f(x) : (x == null ? "" : (typeof x === "number" ? formatNumber(x) : String(x)));
        return this.dispFmt(v, units, fmt);
    }
    private fmtBarY(seriesIdx: number, v: any): string {
        const lc = this.fmtSettings.chart;
        const duSlots = [lc.barDispUnits1, lc.barDispUnits2, lc.barDispUnits3];
        const units = seriesIdx < duSlots.length ? (dropVal(duSlots[seriesIdx]) || "auto") : "auto";
        const f = this.formats.barChartYSeries[seriesIdx];
        const fmt = (x: any) => f ? f(x) : (x == null ? "" : (typeof x === "number" ? formatNumber(x) : String(x)));
        return this.dispFmt(v, units, fmt);
    }
    private fmtIndicator(idx: number, v: any): string {
        const ic = this.fmtSettings.indicators;
        const duSlots = [ic.dispUnits1, ic.dispUnits2, ic.dispUnits3, ic.dispUnits4, ic.dispUnits5,
                         ic.dispUnits6, ic.dispUnits7, ic.dispUnits8, ic.dispUnits9, ic.dispUnits10];
        const units = idx < duSlots.length ? (dropVal(duSlots[idx]) || "auto") : "auto";
        const f = this.formats.indicators[idx];
        const fmt = (x: any) => f ? f(x) : (x == null ? "" : (typeof x === "number" ? formatNumber(x) : String(x)));
        return this.dispFmt(v, units, fmt);
    }
    private fmtTableVal(colIdx: number, v: any): string {
        const th = this.fmtSettings.table;
        const duSlots = [th.valuesDispUnits1, th.valuesDispUnits2, th.valuesDispUnits3,
                         th.valuesDispUnits4, th.valuesDispUnits5, th.valuesDispUnits6,
                         th.valuesDispUnits7, th.valuesDispUnits8, th.valuesDispUnits9, th.valuesDispUnits10];
        const units = colIdx < duSlots.length ? (dropVal(duSlots[colIdx]) || "auto") : "auto";
        const f = this.formats.tableValueCols[colIdx];
        const fmt = (x: any) => f ? f(x) : (x == null ? "" : (typeof x === "number" ? formatNumber(x) : String(x)));
        return this.dispFmt(v, units, fmt);
    }
    // fmtX — axis-type-aware: dates (real or parsed-from-string) use the x-axis format,
    // else raw text. Handles the "November-2025" measure-string case.
    private fmtX(x: any): string {
        if (x == null) return "";
        if (this.formats.lineChartXAxisType === "date") {
            if (x instanceof Date) return this.formats.lineChartXAxisFmt(x);
            if (typeof x === "string") {
                const t = parseDateLikeString(x);
                if (t !== undefined) return this.formats.lineChartXAxisFmt(new Date(t));
            }
        }
        if (x instanceof Date) {
            // No format string detected but it IS a date — keep legacy "MMM yyyy" look
            const M = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
            return M[x.getMonth()] + " " + x.getFullYear();
        }
        return String(x);
    }

    // Apply per-column header style: per-column override > global > CSS default
    private applyHeaderColStyle(
        element: HTMLElement, headerRow: HTMLElement,
        colIdx: number, globalFs: number, globalColor: string, globalBg: string,
        align: string
    ): void {
        const th = this.fmtSettings.table;
        const slots = [
            { fs: th.headerFontSize1, color: th.headerTextColor1, bg: th.headerBgColor1 },
            { fs: th.headerFontSize2, color: th.headerTextColor2, bg: th.headerBgColor2 },
            { fs: th.headerFontSize3, color: th.headerTextColor3, bg: th.headerBgColor3 },
        ];
        const slot = colIdx < slots.length ? slots[colIdx] : null;
        // Font size: per-column (if > 0) > global
        const fs = (slot?.fs.value && slot.fs.value > 0) ? slot.fs.value : globalFs;
        element.style.fontSize = (fs * this.textScale) + "px";
        // Text color: per-column (if set) > global > CSS default
        const color = (slot ? clrVal(slot.color) : "") || globalColor;
        if (color) element.style.color = color;
        // Background: per-column (if set) > global (applied on header row already)
        const bg = slot ? clrVal(slot.bg) : "";
        if (bg) element.style.backgroundColor = bg;
        // Alignment
        if (align) element.style.textAlign = align;
    }

    private getEffectiveColType(colIdx: number): "number" | "bar" | "indicator" {
        const th = this.fmtSettings.table;
        const globalType = dropVal(th.valuesType) || "number";
        const slots = [th.valuesType1, th.valuesType2, th.valuesType3,
                       th.valuesType4, th.valuesType5, th.valuesType6,
                       th.valuesType7, th.valuesType8, th.valuesType9, th.valuesType10];
        const slotVal = colIdx < slots.length ? (dropVal(slots[colIdx]) || "") : "";
        const t = slotVal || globalType;
        return (t === "bar" || t === "indicator") ? t : "number";
    }

    private applyValTextStyle(el: HTMLElement, colIdx: number): void {
        const th = this.fmtSettings.table;
        const colorSlots = [th.valuesColor1, th.valuesColor2, th.valuesColor3,
                            th.valuesColor4, th.valuesColor5, th.valuesColor6,
                            th.valuesColor7, th.valuesColor8, th.valuesColor9, th.valuesColor10];
        const fsSlots    = [th.valuesFontSize1, th.valuesFontSize2, th.valuesFontSize3,
                            th.valuesFontSize4, th.valuesFontSize5, th.valuesFontSize6,
                            th.valuesFontSize7, th.valuesFontSize8, th.valuesFontSize9, th.valuesFontSize10];
        const slotColor  = colIdx < colorSlots.length ? clrVal(colorSlots[colIdx]) : "";
        const color      = slotColor || clrVal(th.valuesColor);
        if (color) el.style.color = color;
        const slotFs = colIdx < fsSlots.length ? (fsSlots[colIdx]?.value || 0) : 0;
        const fs     = slotFs > 0 ? slotFs : (th.valuesFontSize.value || 13);
        el.style.fontSize = (fs * this.textScale) + "px";
    }

    private renderTableBar(cell: HTMLElement, colIdx: number, rawValue: any, rowFxColor = "", rowTrackFxColor = "", rowBarMaxFx: number | null = null): void {
        const th  = this.fmtSettings.table;
        const num = typeof rawValue === "number" ? rawValue : 0;
        const gMax   = th.barMaxValue?.value || 100;
        const slMax  = [th.barMaxValue1, th.barMaxValue2, th.barMaxValue3,
                        th.barMaxValue4, th.barMaxValue5, th.barMaxValue6,
                        th.barMaxValue7, th.barMaxValue8, th.barMaxValue9, th.barMaxValue10];
        // Priority: per-row FX (rowBarMaxFx) > per-slot setting > global
        const slotMax = (colIdx < slMax.length && (slMax[colIdx]?.value || 0) > 0) ? slMax[colIdx].value! : 0;
        const barMax = (rowBarMaxFx != null && rowBarMaxFx > 0) ? rowBarMaxFx
            : slotMax > 0 ? slotMax : gMax;
        const gClr      = clrVal(th.barColor);
        const slClr     = [th.barColor1,  th.barColor2,  th.barColor3,
                           th.barColor4,  th.barColor5,  th.barColor6,
                           th.barColor7,  th.barColor8,  th.barColor9,  th.barColor10];
        const gTrack    = clrVal(th.barTrackColor);
        const slTrack   = [th.barTrackColor1,  th.barTrackColor2,  th.barTrackColor3,
                           th.barTrackColor4,  th.barTrackColor5,  th.barTrackColor6,
                           th.barTrackColor7,  th.barTrackColor8,  th.barTrackColor9,  th.barTrackColor10];
        const cardGlowHex = clrVal(this.fmtSettings.cardStyle.color) || "#2dd4bf";
        const barHex   = rowFxColor      || (colIdx < slClr.length  ? clrVal(slClr[colIdx])  : "") || gClr   || cardGlowHex;
        const trackHex = rowTrackFxColor || (colIdx < slTrack.length ? clrVal(slTrack[colIdx]) : "") || gTrack || "";
        const gShow  = th.barShowValue?.value !== false;
        const slShow = [th.barShowValue1, th.barShowValue2, th.barShowValue3,
                        th.barShowValue4, th.barShowValue5, th.barShowValue6,
                        th.barShowValue7, th.barShowValue8, th.barShowValue9, th.barShowValue10];
        const showV  = colIdx < slShow.length && slShow[colIdx]?.value !== undefined
            ? slShow[colIdx].value !== false : gShow;
        const pct    = Math.min(100, Math.max(0, barMax > 0 ? (num / barMax) * 100 : 0));
        const pctStr = pct.toFixed(0) + "%";
        cell.classList.add("sc-tval--bar");
        if (showV) {
            const textRow = el("span", "sc-tval-bar-text", cell);
            const rawSpan = el("span", "sc-tval-bar-raw", textRow);
            rawSpan.textContent = this.fmtTableVal(colIdx, rawValue);
            this.applyValTextStyle(rawSpan, colIdx);
            // Bar-specific value font size override (per-slot > global > general valuesFontSize)
            const gVfs = th.barValueFontSize?.value || 0;
            const slVfs = [th.barValueFontSize1, th.barValueFontSize2, th.barValueFontSize3,
                           th.barValueFontSize4, th.barValueFontSize5, th.barValueFontSize6,
                           th.barValueFontSize7, th.barValueFontSize8, th.barValueFontSize9, th.barValueFontSize10];
            const slVfsVal = colIdx < slVfs.length ? (slVfs[colIdx]?.value || 0) : 0;
            const vfs = slVfsVal > 0 ? slVfsVal : (gVfs > 0 ? gVfs : 0);
            if (vfs > 0) rawSpan.style.fontSize = (vfs * this.textScale) + "px";

            const pctSpan = el("span", "sc-tval-bar-pct", textRow);
            pctSpan.textContent = pctStr;
            // Bar-specific % font size
            const gPfs = th.barPctFontSize?.value || 0;
            const slPfs = [th.barPctFontSize1, th.barPctFontSize2, th.barPctFontSize3,
                           th.barPctFontSize4, th.barPctFontSize5, th.barPctFontSize6,
                           th.barPctFontSize7, th.barPctFontSize8, th.barPctFontSize9, th.barPctFontSize10];
            const slPfsVal = colIdx < slPfs.length ? (slPfs[colIdx]?.value || 0) : 0;
            const pfs = slPfsVal > 0 ? slPfsVal : (gPfs > 0 ? gPfs : 0);
            if (pfs > 0) pctSpan.style.fontSize = (pfs * this.textScale) + "px";
        }
        const track = el("span", "sc-tval-bar-track", cell);
        if (trackHex) track.style.background = trackHex;
        const fill  = el("span", "sc-tval-bar-fill",  track);
        fill.style.width = pctStr;
        const rgb = hexToRgb(barHex);
        fill.style.background = `linear-gradient(90deg, rgba(${rgb},1), rgba(${rgb},0.35))`;
        fill.style.boxShadow  = `0 0 ${10 * this.scale}px rgba(${rgb},0.30)`;
    }

    private renderTableIndicator(cell: HTMLElement, colIdx: number, rawValue: any, rowIndFxColor = ""): void {
        const th  = this.fmtSettings.table;
        const num = typeof rawValue === "number" ? rawValue : 0;
        const gArrow  = dropVal(th.indArrowStyle) || "triangles";
        const slArrow = [th.indArrowStyle1, th.indArrowStyle2, th.indArrowStyle3,
                         th.indArrowStyle4, th.indArrowStyle5, th.indArrowStyle6,
                         th.indArrowStyle7, th.indArrowStyle8, th.indArrowStyle9, th.indArrowStyle10];
        const arrowStyle = (colIdx < slArrow.length ? dropVal(slArrow[colIdx]) : "") || gArrow;
        const gInv    = th.indInvertDir?.value === true;
        const slInv   = [th.indInvertDir1, th.indInvertDir2, th.indInvertDir3,
                         th.indInvertDir4, th.indInvertDir5, th.indInvertDir6,
                         th.indInvertDir7, th.indInvertDir8, th.indInvertDir9, th.indInvertDir10];
        const invertDir = (colIdx < slInv.length && slInv[colIdx]?.value === true) || gInv;
        const gPos    = dropVal(th.indPosition) || "right";
        const slPos   = [th.indPosition1, th.indPosition2, th.indPosition3,
                         th.indPosition4, th.indPosition5, th.indPosition6,
                         th.indPosition7, th.indPosition8, th.indPosition9, th.indPosition10];
        const position = (colIdx < slPos.length ? dropVal(slPos[colIdx]) : "") || gPos;
        const gColor  = clrVal(th.indColor);
        const slColor = [th.indColor1, th.indColor2, th.indColor3,
                         th.indColor4, th.indColor5, th.indColor6,
                         th.indColor7, th.indColor8, th.indColor9, th.indColor10];
        const arrowColor = rowIndFxColor || (colIdx < slColor.length ? clrVal(slColor[colIdx]) : "") || gColor;
        const gSize   = th.indSize?.value || 0;
        const slSize  = [th.indSize1, th.indSize2, th.indSize3,
                         th.indSize4, th.indSize5, th.indSize6,
                         th.indSize7, th.indSize8, th.indSize9, th.indSize10];
        const arrowSize = (colIdx < slSize.length && (slSize[colIdx]?.value || 0) > 0)
            ? slSize[colIdx].value! : gSize;
        const gShow   = th.indShowValue?.value !== false;
        const slShow  = [th.indShowValue1, th.indShowValue2, th.indShowValue3,
                         th.indShowValue4, th.indShowValue5, th.indShowValue6,
                         th.indShowValue7, th.indShowValue8, th.indShowValue9, th.indShowValue10];
        const showV   = colIdx < slShow.length && slShow[colIdx]?.value !== undefined
            ? slShow[colIdx].value !== false : gShow;
        const isUp   = invertDir ? num < 0 : num > 0;
        const isDown = invertDir ? num > 0 : num < 0;
        const svgGlyphs = SVG_ARROW_ICONS[arrowStyle];
        const glyphs    = svgGlyphs ?? ARROW_GLYPHS[arrowStyle] ?? ARROW_GLYPHS["triangles"];
        const arrow     = isUp ? glyphs[0] : isDown ? glyphs[1] : glyphs[2];
        cell.classList.add("sc-tval--ind");
        const wrap = el("span", `sc-tval-ind-wrap${position === "left" ? " pos-left" : ""}`, cell);
        const hAlign = dropVal(th.headerAlign) || "left";
        const vAlign = dropVal(th.valuesAlign) || hAlign;
        const jMap: Record<string, string> = { left: "flex-start", center: "center", right: "flex-end" };
        wrap.style.justifyContent = jMap[vAlign] || "flex-start";
        const arrowCls  = isUp ? "sc-tval-ind-arrow-up" : isDown ? "sc-tval-ind-arrow-down" : "sc-tval-ind-arrow-up";
        const arrowSpan = el("span", `sc-tval-ind-arrow ${arrowCls}`, wrap);
        if (arrowColor) arrowSpan.style.color = arrowColor;
        if (arrowSize > 0) {
            arrowSpan.style.fontSize = (arrowSize * this.scale) + "px";
            cell.style.minHeight     = (arrowSize * this.scale) + "px";
        }
        if (typeof arrow === "string" && arrow.startsWith("<svg")) {
            arrowSpan.innerHTML = arrow;
        } else {
            arrowSpan.textContent = arrow || "";
        }
        if (showV) {
            const valSpan = el("span", "sc-tval-ind-value", wrap);
            valSpan.textContent = this.fmtTableVal(colIdx, Math.abs(num));
            this.applyValTextStyle(valSpan, colIdx);
            // Color: explicit valuesColor > indColor > direction-based theme (green/red)
            const colorSlots    = [th.valuesColor1, th.valuesColor2, th.valuesColor3,
                                   th.valuesColor4, th.valuesColor5, th.valuesColor6,
                                   th.valuesColor7, th.valuesColor8, th.valuesColor9, th.valuesColor10];
            const slotClr       = colIdx < colorSlots.length ? clrVal(colorSlots[colIdx]) : "";
            const dirColor      = isUp ? this.theme.green : isDown ? this.theme.red : this.theme.blueLight;
            const resolvedColor = slotClr || clrVal(th.valuesColor) || arrowColor || dirColor;
            valSpan.style.color = resolvedColor;
        }
    }

    // After all rows are rendered: set each column's chips to the width of the widest chip.
    // Skips bar chips (sc-tval--bar) — they fill the outer cell by design.
    private normalizeTableChipWidths(table: HTMLElement): void {
        const byCol = new Map<number, HTMLElement[]>();
        table.querySelectorAll<HTMLElement>(".sc-tval[data-col-idx]").forEach(cell => {
            const ci = parseInt(cell.dataset.colIdx!);
            const chip = cell.querySelector<HTMLElement>(".sc-tval-chip:not(.sc-tval--bar)");
            if (!chip) return;
            if (!byCol.has(ci)) byCol.set(ci, []);
            byCol.get(ci)!.push(chip);
        });
        byCol.forEach(chips => {
            let maxW = 0;
            chips.forEach(c => { maxW = Math.max(maxW, c.getBoundingClientRect().width); });
            if (maxW > 0) chips.forEach(c => { c.style.minWidth = maxW + "px"; });
        });
    }

    // Apply per-value-column style: per-column override > per-row FX > global > CSS default
    private applyValColStyle(element: HTMLElement, colIdx: number, rowFxColor = "", rowFxBgColor = ""): void {
        const th = this.fmtSettings.table;
        const s  = this.scale;
        const globalFs      = th.valuesFontSize.value || 13;
        const globalColor   = clrVal(th.valuesColor);
        const globalBg      = clrVal(th.valuesBgColor);
        const globalOpacity = clamp(th.valuesBgOpacity?.value  ?? 0, 0, 100);
        const globalBRadius = clamp(th.valuesBgBRadius?.value  ?? 0, 0, 100);
        const globalBWidth  = clamp(th.valuesBgBWidth?.value   ?? 0, 0,  20);
        const slots = [
            { fs: th.valuesFontSize1,  color: th.valuesColor1,  bg: th.valuesBgColor1,  op: th.valuesBgOpacity1,  br: th.valuesBgBRadius1,  bw: th.valuesBgBWidth1  },
            { fs: th.valuesFontSize2,  color: th.valuesColor2,  bg: th.valuesBgColor2,  op: th.valuesBgOpacity2,  br: th.valuesBgBRadius2,  bw: th.valuesBgBWidth2  },
            { fs: th.valuesFontSize3,  color: th.valuesColor3,  bg: th.valuesBgColor3,  op: th.valuesBgOpacity3,  br: th.valuesBgBRadius3,  bw: th.valuesBgBWidth3  },
            { fs: th.valuesFontSize4,  color: th.valuesColor4,  bg: th.valuesBgColor4,  op: th.valuesBgOpacity4,  br: th.valuesBgBRadius4,  bw: th.valuesBgBWidth4  },
            { fs: th.valuesFontSize5,  color: th.valuesColor5,  bg: th.valuesBgColor5,  op: th.valuesBgOpacity5,  br: th.valuesBgBRadius5,  bw: th.valuesBgBWidth5  },
            { fs: th.valuesFontSize6,  color: th.valuesColor6,  bg: th.valuesBgColor6,  op: th.valuesBgOpacity6,  br: th.valuesBgBRadius6,  bw: th.valuesBgBWidth6  },
            { fs: th.valuesFontSize7,  color: th.valuesColor7,  bg: th.valuesBgColor7,  op: th.valuesBgOpacity7,  br: th.valuesBgBRadius7,  bw: th.valuesBgBWidth7  },
            { fs: th.valuesFontSize8,  color: th.valuesColor8,  bg: th.valuesBgColor8,  op: th.valuesBgOpacity8,  br: th.valuesBgBRadius8,  bw: th.valuesBgBWidth8  },
            { fs: th.valuesFontSize9,  color: th.valuesColor9,  bg: th.valuesBgColor9,  op: th.valuesBgOpacity9,  br: th.valuesBgBRadius9,  bw: th.valuesBgBWidth9  },
            { fs: th.valuesFontSize10, color: th.valuesColor10, bg: th.valuesBgColor10, op: th.valuesBgOpacity10, br: th.valuesBgBRadius10, bw: th.valuesBgBWidth10 },
        ];
        const slot = colIdx < slots.length ? slots[colIdx] : null;

        // Alignment within the chip (outer tval's justifyContent positions the chip itself)
        const headerAlignV = dropVal(th.headerAlign) || "left";
        const valAlignV    = dropVal(th.valuesAlign)  || headerAlignV;
        const jMapC: Record<string, string> = { left: "flex-start", center: "center", right: "flex-end" };
        element.style.justifyContent = jMapC[valAlignV] || "flex-end";

        // Font size
        const fs = (slot?.fs.value && slot.fs.value > 0) ? slot.fs.value : globalFs;
        element.style.fontSize = (fs * this.textScale) + "px";

        // Text color: per-column > per-row FX > global
        const color = (slot ? clrVal(slot.color) : "") || rowFxColor || globalColor;
        if (color) element.style.color = color;

        // Background chip: rgba + border + border-radius — per-column > per-row FX > global
        const slotBg = slot ? clrVal(slot.bg) : "";
        const bgHex  = slotBg || rowFxBgColor || globalBg;
        if (bgHex) {
            // Only use per-column opacity/radius/width when that column has its own bg color.
            // When bgHex came from FX or global, per-column numeric defaults (20/5/1) would
            // otherwise shadow user-changed global values via the ?? operator.
            const useSlot = !!slotBg;
            const opacity = clamp(useSlot ? (slot!.op.value ?? globalOpacity) : globalOpacity, 0, 100) / 100;
            const bRadius = clamp(useSlot ? (slot!.br.value ?? globalBRadius) : globalBRadius, 0, 100);
            const bWidth  = clamp(useSlot ? (slot!.bw.value ?? globalBWidth)  : globalBWidth,  0,  20);
            element.style.backgroundColor = `rgba(${hexToRgb(bgHex)},${opacity})`;
            element.style.border          = `${bWidth * s}px solid ${bgHex}`;
            element.style.borderRadius    = `${bRadius * s}px`;
            element.style.padding         = `${1 * s}px ${5 * s}px`;
        } else {
            element.style.backgroundColor = "";
            element.style.border          = "";
            element.style.borderRadius    = "";
            element.style.padding         = "";
        }
    }

    // Applies indicator chip defaults when no explicit bg is set in format pane.
    // bg / border use indicator color (or theme green/red by value direction as fallback).
    // Detects "already set" via settings objects — not DOM state (DOM is unreliable here).
    private applyIndicatorCellDefaults(
        cell: HTMLElement, colIdx: number, rawValue: any, rowFxBgColor = ""
    ): void {
        const th = this.fmtSettings.table;
        const s  = this.scale;

        // Resolve chip color: per-slot > global > direction-based theme fallback
        const gColor    = clrVal(th.indColor);
        const slColors  = [th.indColor1, th.indColor2, th.indColor3];
        const slotColor = colIdx < slColors.length ? clrVal(slColors[colIdx]) : "";
        let indHex = slotColor || gColor;
        if (!indHex) {
            const num      = typeof rawValue === "number" ? rawValue : 0;
            const gInv     = th.indInvertDir?.value === true;
            const slInv    = [th.indInvertDir1, th.indInvertDir2, th.indInvertDir3];
            const invertDir = (colIdx < slInv.length && slInv[colIdx]?.value === true) || gInv;
            const isUp     = invertDir ? num < 0 : num > 0;
            const isDown   = invertDir ? num > 0 : num < 0;
            indHex = isUp ? this.theme.green : isDown ? this.theme.red : this.theme.blueLight;
        }

        // Only apply chip defaults when user has NOT explicitly set a bg color
        const slotBgs  = [th.valuesBgColor1, th.valuesBgColor2, th.valuesBgColor3];
        const slotBg   = colIdx < slotBgs.length ? clrVal(slotBgs[colIdx]) : "";
        const globalBg = clrVal(th.valuesBgColor);
        if (slotBg || globalBg || rowFxBgColor) return;

        // Background at 20% opacity (honor opacity/radius/width overrides if user set them)
        const slotOps  = [th.valuesBgOpacity1, th.valuesBgOpacity2, th.valuesBgOpacity3];
        const slotOp   = colIdx < slotOps.length ? (slotOps[colIdx]?.value || 0) : 0;
        const globalOp = th.valuesBgOpacity?.value || 0;
        const opacity  = (slotOp > 0 ? slotOp : globalOp > 0 ? globalOp : 20) / 100;
        cell.style.backgroundColor = `rgba(${hexToRgb(indHex)},${opacity})`;
        cell.style.padding         = `${1 * s}px ${5 * s}px`;

        const slotBrs  = [th.valuesBgBRadius1, th.valuesBgBRadius2, th.valuesBgBRadius3];
        const slotBr   = colIdx < slotBrs.length ? (slotBrs[colIdx]?.value || 0) : 0;
        const globalBr = th.valuesBgBRadius?.value || 0;
        const br = slotBr > 0 ? slotBr : globalBr > 0 ? globalBr : 5;
        cell.style.borderRadius = `${br * s}px`;

        const slotBws  = [th.valuesBgBWidth1, th.valuesBgBWidth2, th.valuesBgBWidth3];
        const slotBw   = colIdx < slotBws.length ? (slotBws[colIdx]?.value || 0) : 0;
        const globalBw = th.valuesBgBWidth?.value || 0;
        const bw = slotBw > 0 ? slotBw : globalBw > 0 ? globalBw : 1;
        cell.style.border = `${bw * s}px solid ${indHex}`;
    }

    // ─── DETAIL PANEL (Alert/Warning) ───
    private renderDetailPanel(body: HTMLElement): void {
        const isAlert = this.activeDetailPanel === "alert";
        const d = this.data;
        const t = this.theme;
        const lines = isAlert ? d.alertLines : d.warningLines;
        const panel = el("div", `sc-alert-panel ${isAlert ? "sc-panel-alert" : "sc-panel-warning"}`, body);

        // Header
        const header = el("div", "sc-ap-header", panel);
        const back = el("button", "sc-ap-back", header);
        back.innerHTML = `${ICONS.chevronLeft} Back`;
        back.addEventListener("click", () => {
            this.activeDetailPanel = "none";
            this._skipChartAnimation = true;
            this._playBackFade = true;
            this.renderCard();
        });

        const title = el("span", `sc-ap-title ${isAlert ? "sc-ap-title-red" : "sc-ap-title-yellow"}`, header);
        title.textContent = isAlert ? "Alerts" : "Warnings";

        const count = el("span", `sc-ap-count ${isAlert ? "sc-ap-count-red" : "sc-ap-count-yellow"}`, header);
        count.textContent = String(isAlert ? d.alertCount : d.warningCount);

        // Items — split from alertText/warningText by newlines
        if (lines.length > 0) {
            for (const line of lines) {
                const row = el("div", `sc-ap-item ${isAlert ? "sc-ap-item-red" : "sc-ap-item-yellow"}`, panel);
                const rowTitle = el("div", `sc-ap-item-title ${isAlert ? "sc-ap-item-title-red" : "sc-ap-item-title-yellow"}`, row);
                rowTitle.textContent = line;
            }
        } else {
            const empty = el("div", "sc-ap-empty", panel);
            empty.textContent = `No items bound — add measures to ${isAlert ? "Alert" : "Warning"} Items field well`;
        }
    }

    // ─── GESTURE DOTS ───
    private renderGestureDots(card: HTMLElement): void {
        // Snap-scroll indicator only makes sense when there's a table to snap to.
        if (!(this.mapped.tableValues || this.mapped.tableCategory)) return;
        const bar = el("div", "sc-gesture", card);
        const dot1 = el("div", "sc-g-pill active", bar);
        dot1.setAttribute("data-dot", "0");
        const chev = el("span", "sc-g-chev", bar);
        chev.innerHTML = "&#8250;";
        const dot2 = el("div", "sc-g-pill inactive", bar);
        dot2.setAttribute("data-dot", "1");
    }

    // ─── DYNAMIC LABEL RESOLUTION ───
    // Populate dynamic dropdown items right after model creation so persisted values match
    private populateDropdownItems(dv: DataView | null | undefined): void {
        const s = this.fmtSettings;
        const dvForRead = dv;

        // Line chart series dropdown
        const boundMeasures: string[] = [];
        if (dv?.matrix?.valueSources) {
            (dv.matrix.valueSources as any[]).forEach((vs: any) => {
                if (vs.roles?.["lineChartYAxis"]) {
                    boundMeasures.push(vs.displayName || `Series ${boundMeasures.length + 1}`);
                }
            });
        }
        const lcItems: any[] = [{ value: "all", displayName: "All Series" }];
        boundMeasures.forEach((name, i) => lcItems.push({ value: String(i), displayName: name }));
        s.chart.selectedSeries.items = lcItems;

        // Table header column dropdown
        const headerColumns: string[] = [];
        if (dvForRead?.matrix?.rows?.levels?.[0]?.sources) {
            (dvForRead.matrix.rows.levels[0].sources as any[]).forEach((src: any) => {
                if (src.roles?.["tableCategory"]) headerColumns.push(src.displayName || "Category");
            });
        }
        if (dvForRead?.matrix?.valueSources) {
            (dvForRead.matrix.valueSources as any[]).forEach((vs: any) => {
                if (vs.roles?.["tableValues"]) headerColumns.push(vs.displayName || "Value");
            });
        }
        const thItems: any[] = [{ value: "all", displayName: "All Columns" }];
        headerColumns.forEach((name, i) => thItems.push({ value: String(i), displayName: name }));
        s.table.selectedColumn.items = thItems;

        // Column picker — §11.0c direct read from dv.metadata.objects
        const metaCol = (dvForRead?.metadata?.objects as any)?.table?.selectedColumn;
        const thRaw = typeof metaCol === "string"
            ? metaCol
            : ((s.table.selectedColumn.value as any)?.value ?? "all");
        const thMatch = thItems.find((item: any) => item.value === thRaw) ?? thItems[0];
        s.table.selectedColumn.value = thMatch;

        // Value column picker — §11.0c direct read from dv.metadata.objects
        const valColNames: string[] = [];
        if (dvForRead?.matrix?.valueSources) {
            (dvForRead.matrix.valueSources as any[]).forEach((vs: any) => {
                if (vs.roles?.["tableValues"]) valColNames.push(vs.displayName || "Value");
            });
        }
        const vcItems2: any[] = [{ value: "all", displayName: "All Values" }];
        valColNames.forEach((name, i) => vcItems2.push({ value: String(i), displayName: name }));
        s.table.selectedValueCol.items = vcItems2;
        const metaVcol = (dvForRead?.metadata?.objects as any)?.table?.selectedValueCol;
        const vcRaw = typeof metaVcol === "string"
            ? metaVcol
            : ((s.table.selectedValueCol.value as any)?.value ?? "all");
        const vcMatch = vcItems2.find((item: any) => item.value === vcRaw) ?? vcItems2[0];
        s.table.selectedValueCol.value = vcMatch;

        // Series picker — §11.0c direct read from dv.metadata.objects
        const metaSeries = (dvForRead?.metadata?.objects as any)?.chart?.selectedSeries;
        const lcRaw = typeof metaSeries === "string"
            ? metaSeries
            : ((s.chart.selectedSeries.value as any)?.value ?? "all");
        const lcMatch = lcItems.find((item: any) => item.value === lcRaw) ?? lcItems[0];
        s.chart.selectedSeries.value = lcMatch;

        // Indicator picker — items reflect bound indicator measure names; persisted
        // value read DIRECTLY from dv.metadata.objects per §11.0c (text-typed
        // ItemDropdown isn't reliably bound by populateFormattingSettingsModel).
        const indNames: string[] = [];
        if (dvForRead?.matrix?.valueSources) {
            (dvForRead.matrix.valueSources as any[]).forEach((vs: any) => {
                if (vs.roles?.["indicatorValue"]) {
                    indNames.push(vs.displayName || `Indicator ${indNames.length + 1}`);
                }
            });
        }
        const indItems: any[] = [{ value: "all", displayName: "All Indicators" }];
        indNames.forEach((name, i) => indItems.push({ value: `i${i + 1}`, displayName: name }));
        s.indicators.selectedIndicator.items = indItems;

        const metaInd = (dvForRead?.metadata?.objects as any)?.indicators?.selectedIndicator;
        const indRaw = typeof metaInd === "string"
            ? metaInd
            : ((s.indicators.selectedIndicator.value as any)?.value ?? "all");
        const indMatch = indItems.find((item: any) => item.value === indRaw) ?? indItems[0];
        s.indicators.selectedIndicator.value = indMatch;
    }

    private resolveLabel(roleName: string, fallback: string): string {
        const dv = this._currentDataView;
        if (!dv) return fallback;
        // dv.metadata.columns is mapping-agnostic — works for both categorical and matrix
        const cols = (dv.metadata?.columns as any[]) || [];
        for (const c of cols) {
            if (c.roles?.[roleName]) {
                return (c.displayName || "").trim() || fallback;
            }
        }
        return fallback;
    }
}
