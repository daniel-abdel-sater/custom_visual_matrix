"use strict";
import "core-js/stable";
import "./../style/visual.less";

import powerbi from "powerbi-visuals-api";
import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import ISelectionManager = powerbi.extensibility.ISelectionManager;
import DataView = powerbi.DataView;
import VisualUpdateType = powerbi.VisualUpdateType;
import EnumerateVisualObjectInstancesOptions = powerbi.EnumerateVisualObjectInstancesOptions;
import VisualObjectInstance = powerbi.VisualObjectInstance;
import VisualObjectInstanceEnumeration = powerbi.VisualObjectInstanceEnumeration;

import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";
import { HeatmapModel, SCALE_ITEMS as SCALE_ITEMS_REF } from "./formattingSettings";
import { parseData, computeMapped, readRowFxColor } from "./dataParser";
import { ParsedData, Cell, MappedFields, AnimName } from "./types";
import { luminance } from "./colorScales";

import { GridManager } from "./managers/gridManager";
import { ToolbarManager, ToolbarState, ExportKind } from "./managers/toolbarManager";
import { AlertPanelManager } from "./managers/alertPanelManager";
import { SearchManager } from "./managers/searchManager";
import { TooltipManager } from "./managers/tooltipManager";
import { SeverityPreset } from "./managers/animationManager";
import { AutoFocusManager } from "./managers/autoFocusManager";
import { el, clear } from "./dom";
import { snapshotGrid, buildSpec, pickColumns, specToHtml, specToTsv } from "./excelExport";
import { buildXlsx, toBase64 } from "./xlsx";
import { renderSpecToCanvas, canvasToPdf } from "./pdfExport";
import { WpExporter, EXPORT_TYPES, SaveResult } from "./wpExport";

/** Adapter shape for AutoFocusManager \u2014 a cell keyed by row+col. */
interface FocusableCell { id: string; cell: Cell; [k: string]: unknown; }

/* Session state (survives page navigation, resets on report refresh) */
let _sessionState: {
  focusedRow?: string | null;
  focusedCol?: string | null;
  selectedKey?: string | null;
  alertPanelOpen?: boolean;
} = {};

export class HeatmapVisual implements IVisual {
  private host: IVisualHost;
  private selectionManager: ISelectionManager;
  private root: HTMLElement;
  private toolbarEl: HTMLElement;
  private mainEl: HTMLElement;
  private stageEl: HTMLElement;
  private panelHost: HTMLElement;
  private landingEl: HTMLElement | null = null;
  private debugEl: HTMLElement | null = null;

  private formattingSettings: HeatmapModel = new HeatmapModel();
  private formattingService: FormattingSettingsService;

  private mappedFields: MappedFields = {
    rowCategory:false, colCategory:false, values:false, severity:false, alertReason:false,
    isNew:false, outlierFlag:false,
    animStyle:false, animSpeed:false, tooltips:false, filterTargets:false
  };
  private parsedData: ParsedData | null = null;
  private hasData = false;

  private grid!: GridManager;
  private toolbar!: ToolbarManager;
  private alertPanel!: AlertPanelManager;
  private search!: SearchManager;
  private tooltip!: TooltipManager;
  private autoFocus!: AutoFocusManager<FocusableCell>;
  private exporter!: WpExporter;
  /** Export buttons the toolbar was last rendered with (joined), to re-render only on change. */
  private _exportSig = "";
  private bannerEl: HTMLElement | null = null;
  private _bannerTimer = 0;
  private _cappedShown = false;
  private _persistQueue: Partial<ToolbarState> = {};
  private _persistTimer = 0;

  private lastHash = "";
  private lastHashForSettings = "";
  /** Signature of the fields that reorder the grid: row sort dir, col sort dir,
   *  sort-by-measure index, pivot. When this changes between renders AND at least
   *  one render has already run, gridManager plays the erase+redraw animation.
   *  Cross-filter / data refresh / color / zoom / selection never touch these
   *  fields, so the animation fires only on genuine user reorder actions. */
  private _lastOrderSig = "";
  /** Guard to skip the animation on the very first render after data binds. */
  private _renderedOnce = false;
  private _viewport = { width: 0, height: 0 };

  private persistPending = false;
  private _searchFilter: Set<string> | null = null;
  private persistTime = 0;
  private _prevHighlightedKeys: Set<string> = new Set();
  private _flashTimer = 0;
  /** Per-measure color config, loaded from persisted JSON on update().
   *  Keys: "val:<i>" for Cell value fields (bind order), "txt:<i>" for Cell text fields.
   *  `bgScale` is either a color-scale name (e.g. "Viridis"), "" = use global scale,
   *  or "conditional" = use FX reader + bgFx constant fallback.
   *  `textScale` adds "auto" (luminance flip) as the default. */
  private _measureConfigs: Record<string, { bgScale: string; bgFx: string; textScale: string; textFx: string; width: number }> = {};
  /** Remembers the measurePicker value from the previous update() so we can distinguish
   *  "user just switched which measure they're editing" (DON'T persist live slices) from
   *  "user edited a slice" (DO persist). Without this, switching measures writes the old
   *  measure's slice values into the new measure's config. */
  private _lastSelectedMeasure: string | null = null;
  private _viewMode: powerbi.ViewMode | undefined;
  private _sessionSeverityMap: Record<string, number> = {};
  private _lastPersistedSeverityMap = "";
  private _cellsHash = "";
  private _cellsHashFor: ParsedData | null = null;
  /** Binding Fields: user-chosen measure index per feature. -1 means "use primary numeric
   *  measure" (first numeric/date). Updated every update() via configureBindingFieldsCard. */
  private _bindingFields: { rowTotal: number; outlier: number; rowMax: number; compare: number; glow: number } =
    { rowTotal: -1, outlier: -1, rowMax: -1, compare: -1, glow: -1 };

  constructor(options?: VisualConstructorOptions){
    if(!options) throw new Error("VisualConstructorOptions missing");
    this.host = options.host;
    this.selectionManager = this.host.createSelectionManager();
    this.formattingService = new FormattingSettingsService();

    this.root = options.element;
    this.root.classList.add("hm-root");

    // Tooltip service
    this.tooltip = new TooltipManager(this.host.tooltipService);

    // Toolbar
    this.toolbarEl = document.createElement("div");
    this.toolbarEl.className = "hm-toolbar-wrap";
    this.toolbarEl.style.display = "none";   // shown by update(), so buttons don't flash before the first render
    this.root.appendChild(this.toolbarEl);
    this.toolbar = new ToolbarManager(this.toolbarEl, {
      onChange: (next, commit) => this.onToolbarChange(next, commit),
      onExport: (kind) => this.runExport(kind)
    });
    this.exporter = new WpExporter(this.host, "Matrix", () => this.updateToolbar());

    // Main split
    this.mainEl = document.createElement("div");
    this.mainEl.className = "hm-main";
    this.root.appendChild(this.mainEl);

    this.stageEl = document.createElement("div");
    this.stageEl.className = "hm-stage";
    this.mainEl.appendChild(this.stageEl);

    // Search bar (not mounted \u2014 toolbar will host it)
    this.search = new SearchManager(null, {
      onFilter: (matches) => { this._searchFilter = matches; this.renderGridOnly(); },
      onFocusItem: (c) => this.focusCell(c),
      onFocusGroup: (cells) => this.focusGroup(cells)
    });

    // Auto-focus lifecycle (/map-pbi-auto-focus-lifecycle)
    this.autoFocus = this.buildAutoFocus();

    // Grid
    this.grid = new GridManager(this.stageEl, {
      onCellClick: (c, shift, subIdx) => this.onCellClick(c, shift, subIdx ?? 0),
      onCellContext: (c, e, subIdx) => this.onCellContext(c, e, subIdx),
      onRowHeaderClick: (r, multi) => this.onHeaderClick("r", r, multi),
      onColHeaderClick: (c, multi) => this.onHeaderClick("c", c, multi),
      onHover: (phase, e, cell, subIdx) => this.onCellHover(phase, e, cell, subIdx),
      onCopyColumns: (col) => this.copySelectedColumns(col)
    });

    // Alert panel
    this.panelHost = document.createElement("div");
    this.panelHost.className = "hm-panel-host";
    this.mainEl.appendChild(this.panelHost);
    this.alertPanel = new AlertPanelManager((c) => this.focusCell(c));
    this.alertPanel.mount(this.panelHost);

    // External selection sync
    this.selectionManager.registerOnSelectCallback(() => {
      if(!this.selectionManager.hasSelection()){
        _sessionState.selectedKey = null;
        this.render();
      }
    });

    // Re-render on container resize (panel toggle, viewport resize)
    let resizeTimer = 0;
    const ro = new ResizeObserver(() => {
      if(resizeTimer) return;
      resizeTimer = window.setTimeout(() => { resizeTimer = 0; if(this.hasData) this.render(); }, 60);
    });
    ro.observe(this.root);
    ro.observe(this.stageEl);
  }

  public update(options: VisualUpdateOptions): void {
    this.host.eventService?.renderingStarted(options);
    let failure: string | null = null;
    try {
      this._viewport = { width: options.viewport.width, height: options.viewport.height };
      this._viewMode = options.viewMode;
      const dv: DataView | undefined = options.dataViews?.[0];
      (this as any)._lastDv = dv;   // make dv available to configureSeveritySlots etc.
      this.mappedFields = dv ? computeMapped(dv) : this.mappedFields;

      // Parse settings (always \u2014 required for getFormattingModel)
      if(dv){
        this.formattingSettings = this.formattingService.populateFormattingSettingsModel(HeatmapModel, dv);
      }

      // No-data landing: show the visual as soon as ANY of rowCategory, colCategory,
      // or values is bound (instead of requiring all three). Parser creates synthetic
      // "_all" keys for missing row/col so sparse bindings still produce cells.
      const hasAnyBound = this.mappedFields.rowCategory
                       || this.mappedFields.colCategory
                       || this.mappedFields.values;
      const rowCount = dv?.table?.rows?.length ?? 0;
      this.hasData = !!dv && hasAnyBound && rowCount > 0;

      if(!this.hasData){
        this.renderLandingPage();
        return;
      }

      this.clearLandingPage();

      // Parse data. Resize / view-mode updates carry the same dataView (no Data or Style
      // flag), so the last parse is reused instead of re-reading every row.
      const dataFlags = VisualUpdateType.Data | VisualUpdateType.Style;
      if(!this.parsedData || (options.type & dataFlags) !== 0){
        try {
          this.parsedData = parseData(dv!, this.host);
        } catch(e){
          console.error("HeatmapVisual parse error", e);
          this.parsedData = null;
          failure = "parse error: " + String(e);
          return;
        }
        // Row cap hit (capabilities top.count): say so, so a cut result isn't read as complete.
        const capped = !!dv!.metadata?.segment;
        if(capped && !this._cappedShown) this.showBanner("Showing the first 10,000 rows. Filter the page to see all of the data.");
        this._cappedShown = capped;
      }

      // Configure severity card slots from observed values
      this.configureSeveritySlots(this.parsedData.severityValues);

      // Configure per-measure colors card (build picker items, load selected config,
      // detect in-slice changes and persist the per-measure JSON blob).
      this.configureColorsByMeasureCard();

      // Configure Binding Fields card: populate dropdowns with numeric/date measures,
      // default each to the primary numeric idx; resolve persisted user overrides.
      this.configureBindingFieldsCard();

      // Configure Filter behavior card: show include toggles only for bound measures,
      // rename each with the measure's actual field name. Unbound slots stay hidden.
      this.configureFilterBehaviorCard();

      // Configure Scaling card: toggle body vs toolbar slice visibility based on the
      // "View" dropdown (read directly from metadata.objects \u2014 text-typed ItemDropdown).
      this.configureScalingCard(dv);

      // Auto-focus lifecycle: feed data + detect external filter narrowing.
      this.autoFocus.onDataUpdate(this.parsedData.cells.map(c => this.cellToFocusable(c)));
      this.applyExternalFilterFocus();

      // Persist-skip guard DISABLED \u2014 hash gate below already prevents redundant renders,
      // and the 500ms guard was eating fast format-pane edits (e.g. changing a severity color
      // right after a toolbar click).
      this.persistPending = false;

      // Read toolbar overrides (§8)
      this.applyToolbarOverrides(dv!);

      // Apply theme background
      this.applyThemeBackground();
      // Header (toolbar) visibility — before the hash gate (§P33) so the grid lays out into the freed height.
      this.toolbarEl.style.display = this.formattingSettings.features.showHeader.value === false ? "none" : "";

      // Hash gate (P4)
      const hash = this.dataHash();
      if(hash === this.lastHash){
        this.applyCssVars();   // settings changes still propagate via CSS vars
        return;
      }
      this.lastHash = hash;

      // Render
      this.applyCssVars();
      this.render();
    } catch(e){
      console.error("HeatmapVisual update error", e);
      failure = "update error: " + String(e);
    } finally {
      this.exporter.connect();
      this.updateToolbar();
      if(failure) this.host.eventService?.renderingFailed(options, failure);
      else this.host.eventService?.renderingFinished(options);
    }
  }

  // ========= Render =========
  private computeScale(): number {
    const sc = this.formattingSettings.scaling;
    const w = this._viewport.width  || this.root.clientWidth  || 1200;
    const h = this._viewport.height || this.root.clientHeight || 600;
    const mode = (sc.scaleMode.value?.value as string) ?? "auto";
    if(mode === "fixed"){
      const fs = Number(sc.fixedScale.value) || 1;
      return Math.max(0.5, Math.min(4.0, fs));
    }
    const ref  = Math.max(100, Number(sc.referenceSize.value) || 1200);
    const minS = Math.max(0.1, Number(sc.minScale.value));
    const maxS = Math.max(minS, Number(sc.maxScale.value));
    return Math.max(minS, Math.min(maxS, Math.max(w, h) / ref));
  }

  /** Compute toolbar's independent scale. "sync" \u2192 inherit body scale; "auto" \u2192
   *  container-relative with toolbar-specific min/max/reference; "fixed" \u2192 explicit
   *  multiplier. Default = "sync" so existing reports behave exactly as before. */
  private computeToolbarScale(bodyScale: number): number {
    const sc = this.formattingSettings.scaling;
    const mode = (sc.toolbarScaleMode.value?.value as string) ?? "sync";
    if(mode === "sync") return bodyScale;
    if(mode === "fixed"){
      const fs = Number(sc.toolbarFixedScale.value) || 1;
      return Math.max(0.1, Math.min(5.0, fs));
    }
    // auto
    const w = this._viewport.width  || this.root.clientWidth  || 1200;
    const h = this._viewport.height || this.root.clientHeight || 600;
    const ref  = Math.max(100, Number(sc.toolbarReferenceSize.value) || 1200);
    const minS = Math.max(0.1, Number(sc.toolbarMinScale.value) || 0.3);
    const maxS = Math.max(minS, Number(sc.toolbarMaxScale.value) || 5.0);
    return Math.max(minS, Math.min(maxS, Math.max(w, h) / ref));
  }

  /** Configure ScalingCard slot visibility based on the "view" dropdown. Read directly
   *  from metadata.objects because populateFormattingSettingsModel doesn't reliably bind
   *  text-typed ItemDropdowns (parent CLAUDE.md \u00a711.0c). Default view = "body". */
  private configureScalingCard(dv: DataView | undefined){
    const card = this.formattingSettings.scaling;
    const meta = (dv?.metadata?.objects as any)?.scaling?.view;
    const view = (typeof meta === "string" && meta === "toolbar") ? "toolbar" : "body";
    card.view.value = {
      value: view,
      displayName: view === "toolbar" ? "Toolbar" : "Body"
    };
    const showBody = view === "body";
    (card.scaleMode     as any).visible = showBody;
    (card.referenceSize as any).visible = showBody;
    (card.fixedScale    as any).visible = showBody;
    (card.minScale      as any).visible = showBody;
    (card.maxScale      as any).visible = showBody;
    (card.toolbarScaleMode     as any).visible = !showBody;
    (card.toolbarReferenceSize as any).visible = !showBody;
    (card.toolbarFixedScale    as any).visible = !showBody;
    (card.toolbarMinScale      as any).visible = !showBody;
    (card.toolbarMaxScale      as any).visible = !showBody;
  }

  /** Re-render only the grid (keeps toolbar + search input intact so typing doesn't lose focus). */
  private renderGridOnly(){
    if(!this.hasData || !this.parsedData) return;
    const ts = this.toolbarState();
    const base = this.computeScale();
    const toolbarScale = this.computeToolbarScale(base);
    this.applyScales(base, ts.zoomLevel, toolbarScale);
    // Same reorder-detection logic as render() so grid-only paths (search, focus)
    // don't miss or over-fire the animation.
    const newSig = this.orderSig(ts);
    const animateReorder = this._renderedOnce && newSig !== this._lastOrderSig;
    this._lastOrderSig = newSig;
    this._renderedOnce = true;
    this.grid.render(this.parsedData, this.buildGridSettings(ts), animateReorder);
  }

  private buildGridSettings(ts: ReturnType<HeatmapVisual["toolbarState"]>): any {
    return {
      scaleName: ts.scaleName, diverging: ts.diverging,
      showLabels: ts.showLabels, showTotals: ts.showTotals,
      showOutliers: ts.showOutliers, showRowMax: ts.showRowMax,
      showNewBadge: ts.showNewBadge,
      labelDensity: this.formattingSettings.features.labelDensity.value,
      // Cell text + compare-delta features removed from format pane (2026-04); keep
      // downstream wiring pinned so grid renderer doesn't break.
      showCellText: false,
      cellTextDensity: 0,
      showRowLabels: this.formattingSettings.features.showRowLabels.value,
      showColLabels: this.formattingSettings.features.showColLabels.value,
      compare: false, pivot: ts.pivot,
      cellRadius: this.formattingSettings.grid.cellRadius.value,
      cellGap: this.formattingSettings.grid.cellGap.value,
      cellGapV: Number(this.formattingSettings.grid.cellGapV.value),
      cellHeightMax: this.formattingSettings.grid.cellHeight.value,
      cellWidth: Number(this.formattingSettings.grid.cellWidth.value) || 0,
      cellWidthFit: this.formattingSettings.grid.cellWidthMode.value?.value === "fit",
      zoom: Number(ts.zoomLevel) || 1,
      rowLabelWidth: this.formattingSettings.grid.rowLabelWidth.value,
      totalColWidth: Number(this.formattingSettings.grid.totalColWidth.value) || 0,
      colHeaderHeight: Number(this.formattingSettings.grid.colHeaderHeight.value) || 0,
      colLabelFontSize: Number(this.formattingSettings.typography.colLabelFontSize.value) || 11,
      showValueHeaders: this.formattingSettings.features.showValueHeaders.value === true,
      valueHeaderFontSize: Number(this.formattingSettings.typography.valueHeaderFontSize.value) || 11,
      valueHeaderWrap: this.formattingSettings.typography.valueHeaderWrap.value !== false,
      valueHeaderHeight: Number(this.formattingSettings.grid.valueHeaderHeight.value) || 0,
      rowAlign: this.rowAlign(),
      rowMaxColor: this.formattingSettings.colors.rowMaxColor.value.value,
      newDotColor: this.formattingSettings.colors.newDotColor.value.value,
      outlierTop: this.formattingSettings.colors.outlierTop.value.value,
      outlierBot: this.formattingSettings.colors.outlierBot.value.value,
      shimmerIntensity: this.formattingSettings.general.shimmerIntensity.value,
      maxAnimatedCells: this.formattingSettings.general.maxAnimatedCells.value,
      animationRandomness: Number(this.formattingSettings.general.animationRandomness.value) || 0,
      cellColor: this.formattingSettings.colors.cellColor.value.value,
      sortMode: ts.sortMode as any,
      rowSort: ts.rowSort as any,
      colSort: ts.colSort as any,
      sortByMeasure: ts.sortByMeasure,
      severityPresets: this.getSeverityPresets(),
      defaultAnim: (this.formattingSettings.general.defaultAnimation.value.value as any),
      defaultSpeed: Number(this.formattingSettings.general.defaultAnimationSpeed.value) || 50,
      searchFilter: this._searchFilter,
      focusedRow: _sessionState.focusedRow ?? null,
      focusedCol: _sessionState.focusedCol ?? null,
      selectedKey: _sessionState.selectedKey ?? null,
      highlightMode: this.parsedData!.hasHighlights,
      colHeaderPos: (this.formattingSettings.features.colHeaderPos.value.value as "top" | "bottom") || "top",
      filterTargetsBound: this.mappedFields.filterTargets,
      // Filter behavior state exposed to the grid so sub-box hover can mirror click
      // scope: independent \u2192 hover only the one sub-box; dependentAnd \u2192 hover all
      // toggled-ON siblings together (toggled-OFF sub-boxes hover alone).
      filterMode: ((dv: any) => dv?.metadata?.objects?.filterBehavior?.mode)((this as any)._lastDv) === "independent"
        ? "independent" : "dependentAnd",
      includedSlots: [0,1,2,3,4,5].map(i =>
        (this.formattingSettings.filterBehavior.includeSlot(i)?.value) !== false),
      // Multi-value layout toggle + related spacing.
      multiValueLayout:        this.formattingSettings.grid.multiValueLayout.value.value as "split" | "stack",
      multiValueGroupBg:       this.formattingSettings.grid.multiValueGroupBg.value,
      multiValueBoxGap:        Number(this.formattingSettings.grid.multiValueBoxGap.value) || 0,
      multiValueColumnGap:     Number(this.formattingSettings.grid.multiValueColumnGap.value) || 0,
      multiValueGroupPadding:  Number(this.formattingSettings.grid.multiValueGroupPadding.value) || 0,
      // Per-measure color configs + FX reader so the grid can resolve bg/text colors
      // for each sub-box in split-mode rendering.
      measureConfigs: this._measureConfigs,
      fxReader: (rowIdx: number, _colIdx: number, prop: string) => {
        // Resolve "m<k>_bgFx" / "m<k>_textFx" \u2192 (slotIdx, kind) \u2192 synthetic FX column
        // index from parsedData.fxColIndex, then read the per-row color from the table
        // rows array. _colIdx (the base measure's column index) is no longer consulted
        // here \u2014 kept in the signature for call-site stability.
        const dv = (this as any)._lastDv as DataView | undefined;
        if(!dv || !this.parsedData) return null;
        const m = /^m(\d+)_(bg|text)Fx$/.exec(prop);
        if(!m) return null;
        const slotIdx = Number(m[1]);
        const kind    = m[2] as "bg" | "text";
        const entry   = this.parsedData.fxColIndex?.[slotIdx];
        if(!entry) return null;
        const fxColIdx = kind === "bg" ? entry.bgIdx : entry.textIdx;
        return readRowFxColor(dv, rowIdx, fxColIdx);
      },
      // Per-measure FX constant fallbacks: `slotBgFx[i]` / `slotTextFx[i]` is the color
      // picker's current value for measure i. Used when the FX rule returns null for a
      // given row, or when there's no rule set and the user just picked a constant color.
      slotBgFx:   this.getSlotFxColors("bg"),
      slotTextFx: this.getSlotFxColors("text"),
      slotWidths: this.getSlotWidths(),
      slotFontSizes: this.getSlotFontSizes(),
      // Binding fields: which bound measure index drives each numeric-only feature.
      // -1 means "no numeric measure bound" \u2192 feature disabled.
      bindingFields: this._bindingFields
    };
  }

  /** Collect the 6 per-slot ColorPicker values (either "bg" or "text") so the renderer
   *  can use them as fallback constants when FX rule output is null. */
  private getSlotFxColors(kind: "bg" | "text"): string[] {
    const cm = this.formattingSettings.colorsByMeasure as any;
    const out: string[] = [];
    for(let i = 0; i < 6; i++){
      const slot = kind === "bg" ? cm.bgFxSlot(i) : cm.textFxSlot(i);
      const v = slot?.value?.value as string | undefined;
      out.push(v || "");   // "" = no colour: transparent box, theme text
    }
    return out;
  }

  /** Collect the 6 per-slot box widths (0 = auto). */
  private getSlotWidths(): number[] {
    const cm = this.formattingSettings.colorsByMeasure as any;
    const out: number[] = [];
    for(let i = 0; i < 6; i++){
      const slot = cm.boxWidthSlot(i);
      out.push(Number(slot?.value) || 0);
    }
    return out;
  }

  private getSlotFontSizes(): number[] {
    const cm = this.formattingSettings.colorsByMeasure as any;
    const out: number[] = [];
    for(let i = 0; i < 6; i++){
      const slot = cm.fontSizeSlot(i);
      out.push(Number(slot?.value) || 0);
    }
    return out;
  }

  /** Build the signature of grid-order-affecting state. Only these four fields
   *  change the row/col order: sortMode (legacy), rowSort, colSort,
   *  sortByMeasure, pivot. They are never touched by data refresh, cross-filter,
   *  selection, zoom, or color changes \u2014 so a diff of this string uniquely
   *  identifies "user modified the order" intent. */
  private orderSig(ts: ReturnType<HeatmapVisual["toolbarState"]>): string {
    return `${ts.sortMode}|${ts.rowSort}|${ts.colSort}|${ts.sortByMeasure}|${ts.pivot ? 1 : 0}`;
  }

  private render(){
    if(!this.hasData || !this.parsedData) return;

    const ts = this.toolbarState();
    const base = this.computeScale();
    const toolbarScale = this.computeToolbarScale(base);
    this.applyScales(base, ts.zoomLevel, toolbarScale);
    // Compact mode is now SPLIT: body-compact for grid/layout rules, toolbar-compact
    // for toolbar chrome (button labels hidden, padding tightened). Each is driven by
    // its own scale so you can shrink the body without collapsing the toolbar \u2014 and
    // vice versa.
    const isBodyCompact    = base         < 0.85;
    const isToolbarCompact = toolbarScale < 0.85;
    this.root.classList.toggle("compact",         isBodyCompact);  // legacy \u2014 grid still reads this
    this.root.classList.toggle("compact-body",    isBodyCompact);
    this.root.classList.toggle("compact-toolbar", isToolbarCompact);

    const exports = this.exportKinds();
    this._exportSig = exports.join();
    this.toolbar.render(ts, isToolbarCompact, this.search.getRoot(), exports);

    // Search
    this.search.setCells(this.parsedData.cells);
    this.search.setVisible(true);

    // Detect "user reordered" since the last render so gridManager can play the
    // erase+redraw animation. First render after bind never animates.
    const newSig = this.orderSig(ts);
    const animateReorder = this._renderedOnce && newSig !== this._lastOrderSig;
    this._lastOrderSig = newSig;
    this._renderedOnce = true;

    // Grid \u2014 reuse the same settings builder as renderGridOnly to avoid drift.
    this.grid.render(this.parsedData, this.buildGridSettings(ts), animateReorder);

    // Alerts panel
    this.alertPanel.render(this.parsedData);
    this.alertPanel.setVisible(ts.showAlertPanel);

    // Refresh hash gate so the persist-round-trip update() that follows a
    // toolbar click hits the fast path instead of firing a second render that
    // would cancel the reorder animation mid-flight. onToolbarChange clears
    // lastHash to force this direct render() to run; after running we rebaseline
    // to the current data hash so the subsequent update() settles on fast path.
    this.lastHash = this.dataHash();
  }

  /** Apply BOTH scales to the visual root: body scale drives the grid layout (--hm-scale);
   *  toolbar scale is independent and drives the toolbar chrome (--hm-toolbar-scale). CSS
   *  `zoom` on the grid wrapper is PBI's Ctrl +/- analog \u2014 layout preserved, components
   *  untouched, output scaled so more/less fits. Toolbar sits outside the grid wrapper so
   *  it is not affected by `zoom` \u2014 only by its own scale variable. */
  private applyScales(base: number, zoomLevel: number, toolbarScale: number){
    const z = Math.max(0.05, Math.min(5, Number(zoomLevel) || 1));
    this.root.style.setProperty("--hm-scale", String(base));
    this.root.style.setProperty("--hm-toolbar-scale", String(toolbarScale));
    const gridRoot = this.grid.getRoot();
    // Clear stale properties from earlier implementations.
    gridRoot.style.transform = "";
    gridRoot.style.transformOrigin = "";
    gridRoot.style.removeProperty("--hm-scale");
    // Native CSS zoom (supported in Chromium/WebView2 that PBI uses).
    (gridRoot.style as any).zoom = z === 1 ? "" : String(z);
  }

  // ========= Interaction =========
  /** Click handler with filterTargets-aware scope.
   *  `subIdx` is the Values slot clicked (0-based). In split mode, sub-box clicks pass
   *  their slot index; in single-measure / stack mode, defaults to 0 (the primary).
   *
   *  Dispatch:
   *  - No filterTargets bound: selectionManager.select with the cell's UNION identity
   *    set (all contributing rows) \u2192 native cross-filter by row+col (+any bound
   *    grouping fields present via withTable).
   *  - Mode = "independent": host.applyJsonFilter with ONE IBasicFilter for the clicked
   *    measure's paired filterTarget column. Re-click same sub-box \u2192 clear.
   *  - Mode = "dependentAnd": host.applyJsonFilter with N IBasicFilters (one per
   *    enabled slot that has a filterTarget binding AND a non-null value). PBI ANDs
   *    them. Re-click same cell \u2192 clear. */
  private onCellClick(c: Cell, shift: boolean, subIdx: number = 0){
    // A cell click replaces any row / column header selection.
    if(this._headerSel.size){ this._headerSel.clear(); _sessionState.focusedRow = null; _sessionState.focusedCol = null; }
    const key = c.rowKey + "\u0001" + c.colKey;
    const s = this.formattingSettings;
    const dv = (this as any)._lastDv as DataView | undefined;
    const hasFilterTargets = this.mappedFields.filterTargets
      && !!c.filterRowTargets
      && c.filterRowTargets.some(ft => ft != null);

    // Path 1: no filterTargets \u2192 native selection cross-filter (row+col only).
    if(!hasFilterTargets){
      _sessionState.selectedKey = _sessionState.selectedKey === key ? null : key;
      const ids = c.selectionIds && c.selectionIds.length > 0 ? c.selectionIds : [c.selectionId];
      // Clear a leftover JSON filter BEFORE selecting: an applyJsonFilter call after
      // select() drops the selection's cross-filter (other visuals never filter).
      this.clearJsonFilter();
      this._lastFilteredScope = null;
      this.selectionManager.select(ids as any, shift);
      this.render();
      return;
    }

    // Path 2: filterTargets bound \u2192 applyJsonFilter with mode-based scope.
    const metaMode = (dv?.metadata?.objects as any)?.filterBehavior?.mode;
    const mode = (typeof metaMode === "string" && metaMode === "independent") ? "independent" : "dependentAnd";

    let filters: any[] = [];
    let scopeKey: string;

    if(mode === "independent"){
      const ft = c.filterRowTargets![subIdx];
      if(!ft || ft.value == null) {
        this.render();
        return;
      }
      filters = [this.buildBasicFilter(ft)];
      scopeKey = `indep|${key}|${subIdx}`;
    } else {
      // dependentAnd \u2014 if the CLICKED slot is toggled OFF, it acts independently
      // (filter by that slot only). If toggled ON, AND together all toggled-ON slots.
      const clickedIncluded = (s.filterBehavior.includeSlot(subIdx)?.value) !== false;
      if(!clickedIncluded){
        const ft = c.filterRowTargets![subIdx];
        if(!ft || ft.value == null){
          this.render();
          return;
        }
        filters = [this.buildBasicFilter(ft)];
        scopeKey = `indep|${key}|${subIdx}`;
      } else {
        c.filterRowTargets!.forEach((ft, k) => {
          const included = (s.filterBehavior.includeSlot(k)?.value) !== false;
          if(!ft || ft.value == null) return;
          if(!included) return;
          filters.push(this.buildBasicFilter(ft));
        });
        scopeKey = `and|${key}|${filters.length}`;
      }
    }


    // Re-click same scope \u2192 clear
    if(this._lastFilteredScope === scopeKey){
      _sessionState.selectedKey = null;
      this.clearJsonFilter();
      this.selectionManager.clear();
      this._lastFilteredScope = null;
      this.render();
      return;
    }

    if(filters.length === 0){
      // Nothing to apply (all includes off / all nulls) \u2014 fall back to native select.
      _sessionState.selectedKey = _sessionState.selectedKey === key ? null : key;
      const ids = c.selectionIds && c.selectionIds.length > 0 ? c.selectionIds : [c.selectionId];
      this.selectionManager.select(ids as any, shift);
      this.render();
      return;
    }

    _sessionState.selectedKey = key;
    (this.host as any).applyJsonFilter(filters, "general", "filter", 0 /* FilterAction.merge */);
    this._lastFilteredScope = scopeKey;
    // Also set native selection so highlights + selection visuals behave correctly.
    const ids = c.selectionIds && c.selectionIds.length > 0 ? c.selectionIds : [c.selectionId];
    this.selectionManager.select(ids as any, shift);
    this.render();
  }

  private _lastFilteredScope: string | null = null;

  /** Build an IBasicFilter matching one filterTarget column to one value. */
  private buildBasicFilter(ft: { queryName: string; table: string; column: string; value: any }): any {
    return {
      $schema: "http://powerbi.com/product/schema#basic",
      target: { table: ft.table, column: ft.column },
      operator: "In",
      values: [ft.value],
      filterType: 1 // Basic
    };
  }

  /** Clear any applyJsonFilter-applied filter. Uses FilterAction.remove (1). */
  private clearJsonFilter(){
    // Only when a JSON filter exists (applied this session or persisted in the report):
    // an unconditional remove also wipes the selection-based cross-filter.
    const persisted = ((this as any)._lastDv as DataView | undefined)?.metadata?.objects?.["general"]?.["filter"];
    if(this._lastFilteredScope === null && !persisted) return;
    try {
      (this.host as any).applyJsonFilter(null, "general", "filter", 1 /* FilterAction.remove */);
    } catch(e) { /* host may not support remove on empty \u2014 ignore */ }
  }

  private onCellContext(c: Cell, e: MouseEvent, subIdx?: number){
    e.preventDefault();


    // Default selector: full-row identity via withTable (what the parser already built).
    let id: any = c.selectionId;

    // Build a MEASURE-SCOPED identity for the clicked sub-box. Chain:
    //   withTable(row)       \u2192 carries row identity (supplies filterTarget column
    //                          values for the drillthrough destination's filter context)
    //   withMeasure(mId)     \u2192 scopes the identity to THIS measure, so drillthrough
    //                          pages whose bucket contains a DIFFERENT measure don't match
    //
    // This is the right PBI-native path for per-measure drillthrough on a table
    // dataview. Requires the destination pages to have the MEASURE in their
    // drillthrough bucket (not just a column), which is what the user is doing.
    if(subIdx !== undefined && this.parsedData){
      const dv = (this as any)._lastDv as DataView | undefined;
      const valColIdx = this.parsedData.valueColIndex?.[subIdx];
      if(dv?.table && c.rowIdx !== undefined && valColIdx !== undefined){
        const measureCol: any = (dv.table.columns as any[])[valColIdx];
        const measureId: string | undefined = measureCol?.queryName;
        if(measureId){
          try {
            const builder: any = this.host.createSelectionIdBuilder();
            builder.withTable(dv.table, c.rowIdx);
            if(typeof builder.withMeasure === "function") builder.withMeasure(measureId);
            const mid = builder.createSelectionId();
            id = mid;
          } catch { /* withMeasure unsupported: keep the row-level id */ }
        }
      }
    }

    this.selectionManager.showContextMenu(id, { x: e.clientX, y: e.clientY });
  }
  /** Selected row / column headers as "r\u0001<key>" / "c\u0001<key>" (display keys). */
  private _headerSel = new Set<string>();

  /** Header click cross-filters the page by that row / column value: union of the
   *  identities of every cell in it (shared lesson 5.3). Ctrl / Shift adds or removes headers;
   *  a plain click on the only selected header clears. */
  private onHeaderClick(axis: "r" | "c", key: string, multi: boolean){
    const k = axis + "\u0001" + key;
    const sel = this._headerSel;
    if(multi){
      if(sel.has(k)) sel.delete(k); else sel.add(k);
    } else if(sel.size === 1 && sel.has(k)){
      sel.clear();
    } else {
      sel.clear(); sel.add(k);
    }
    // Visual focus follows the clicked header while it is selected.
    const on = sel.has(k);
    _sessionState.focusedRow = axis === "r" && on ? key : null;
    _sessionState.focusedCol = axis === "c" && on ? key : null;
    _sessionState.selectedKey = null;

    // Display keys are swapped when pivoted: a row header is a data column.
    const pivot = !!this.toolbarState().pivot;
    const ids: any[] = [];
    for(const c of this.parsedData?.cells ?? []){
      const rKey = pivot ? c.colKey : c.rowKey, cKey = pivot ? c.rowKey : c.colKey;
      if(!sel.has("r\u0001" + rKey) && !sel.has("c\u0001" + cKey)) continue;
      ids.push(...(c.selectionIds && c.selectionIds.length > 0 ? c.selectionIds : [c.selectionId]));
    }
    // Clear a leftover JSON filter BEFORE selecting (a later applyJsonFilter drops the selection).
    this.clearJsonFilter();
    this._lastFilteredScope = null;
    if(ids.length) this.selectionManager.select(ids, false); else this.selectionManager.clear();
    this.render();
  }

  /** Focus a cell visually (scroll + flash) without "selecting" it. Selection state
   *  (`.selected` ring) is reserved for user click \u2014 search finding a cell should NOT
   *  pre-select it, otherwise the user's click toggles selection OFF instead of ON. */
  private focusCell(c: Cell){
    const key = c.rowKey + "\u0001" + c.colKey;
    // NOTE: intentionally do NOT set _sessionState.selectedKey here \u2014 search is a
    // viewport-focus operation, not a selection. Click handlers own selection.
    if(this._flashTimer){ clearTimeout(this._flashTimer); this._flashTimer = 0; }
    const el = this.grid.findCellElement(key);
    if(!el) return;
    this.scrollCellIntoView(el);
    el.classList.remove("flash"); void el.offsetWidth;
    el.classList.add("flash");
    this._flashTimer = window.setTimeout(() => {
      el.classList.remove("flash");
      this._flashTimer = 0;
    }, 1600);
  }

  /** Scroll to center a group of matched cells in the viewport (multi-match search,
   *  multi-cell external filter). Flashes the first cell as a visual anchor. Does NOT
   *  mutate selection \u2014 search is a viewport-focus operation. */
  private focusGroup(cells: Cell[]){
    if(cells.length === 0) return;
    if(cells.length === 1){ this.focusCell(cells[0]); return; }
    if(this._flashTimer){ clearTimeout(this._flashTimer); this._flashTimer = 0; }
    const keys = cells.map(c => c.rowKey + "\u0001" + c.colKey);
    const elements = keys.map(k => this.grid.findCellElement(k)).filter((e): e is HTMLElement => !!e);
    if(elements.length === 0) return;
    // Scroll target is the master data pane \u2014 slave panes sync automatically.
    const wrap = this.grid.getDataScroller();
    const wrapRect = wrap.getBoundingClientRect();
    let minL = Infinity, minT = Infinity, maxR = -Infinity, maxB = -Infinity;
    for(const el of elements){
      const r = el.getBoundingClientRect();
      minL = Math.min(minL, r.left); minT = Math.min(minT, r.top);
      maxR = Math.max(maxR, r.right); maxB = Math.max(maxB, r.bottom);
    }
    const pad = this.getPadding();
    const groupCx = (minL + maxR) / 2;
    const groupCy = (minT + maxB) / 2;
    const wrapCx  = (wrapRect.left + pad.left + wrapRect.right - pad.right) / 2;
    const wrapCy  = (wrapRect.top  + pad.top  + wrapRect.bottom - pad.bottom) / 2;
    wrap.scrollBy({ left: groupCx - wrapCx, top: groupCy - wrapCy, behavior: "smooth" });
    // Flash the first matched cell as an anchor.
    const first = elements[0];
    first.classList.remove("flash"); void first.offsetWidth;
    first.classList.add("flash");
    this._flashTimer = window.setTimeout(() => {
      first.classList.remove("flash");
      this._flashTimer = 0;
    }, 1600);
  }

  /** Chrome-aware scrollIntoView: accounts for alert panel on the right. The toolbar
   *  sits outside the scroll wrapper so doesn't occlude. Column header (non-sticky)
   *  also outside occlusion concern. */
  private scrollCellIntoView(el: HTMLElement){
    const wrap = this.grid.getDataScroller();
    const wrapRect = wrap.getBoundingClientRect();
    const cellRect = el.getBoundingClientRect();
    const pad = this.getPadding();
    const viewCx = (wrapRect.left + pad.left + wrapRect.right - pad.right) / 2;
    const viewCy = (wrapRect.top  + pad.top  + wrapRect.bottom - pad.bottom) / 2;
    const cellCx = (cellRect.left + cellRect.right) / 2;
    const cellCy = (cellRect.top  + cellRect.bottom) / 2;
    wrap.scrollBy({ left: cellCx - viewCx, top: cellCy - viewCy, behavior: "smooth" });
  }

  /** Chrome padding for focus framing. Alert panel occupies part of the right side
   *  when open; toolbar + search are already outside the grid's scroll context. */
  private getPadding(): { top: number; left: number; bottom: number; right: number }{
    const panelOpen = _sessionState.alertPanelOpen === true;
    const panelEl = this.panelHost.querySelector(".hm-panel") as HTMLElement | null;
    const panelW = panelOpen && panelEl ? panelEl.getBoundingClientRect().width : 0;
    return { top: 8, left: 8, bottom: 8, right: panelW + 8 };
  }

  /** Build the auto-focus lifecycle manager once. Adapts Cell \u2192 FocusableCell (id = key). */
  private buildAutoFocus(): AutoFocusManager<FocusableCell> {
    return new AutoFocusManager<FocusableCell>({
      focusItemFn:  (f) => this.focusCell(f.cell),
      focusItemsFn: (items) => this.focusGroup(items.map(f => f.cell)),
      defocusFn:    () => { /* no-op \u2014 deselect is handled by setting _sessionState.selectedKey = null elsewhere */ },
      getPaddingFn: () => this.getPadding(),
      minWaitMs: 400
    });
  }

  private cellToFocusable(c: Cell): FocusableCell {
    return { id: c.rowKey + "\u0001" + c.colKey, cell: c };
  }

  /** Detect external cross-filter narrowing via the highlight set. PBI uses two modes
   *  \u2014 "filter" (fewer rows sent, no highlights) and "highlight" (all rows + highlight
   *  flag at ~3+ slicer values). We diff BOTH signals:
   *   - highlight set grew by exactly 1 value \u2192 auto-focus that cell
   *   - filter mode: total cell count dropped \u2192 auto-focus the single remaining or group */
  private applyExternalFilterFocus(){
    if(!this.parsedData) return;
    const all = this.parsedData.cells;
    const highlighted = all.filter(c => c.highlighted);
    const currentKeys = new Set(highlighted.map(c => c.rowKey + "\u0001" + c.colKey));

    // Diff vs previous
    const added: string[] = [];
    for(const k of currentKeys) if(!this._prevHighlightedKeys.has(k)) added.push(k);
    this._prevHighlightedKeys = currentKeys;

    // Highlight mode: a new single cell became highlighted \u2192 focus it
    if(this.parsedData.hasHighlights && added.length === 1){
      const cell = highlighted.find(c => c.rowKey + "\u0001" + c.colKey === added[0]);
      if(cell) this.autoFocus.onExternalFilter([this.cellToFocusable(cell)], all.map(c => this.cellToFocusable(c)));
      return;
    }
    // Highlight mode: multi-cell highlight \u2192 focus the group
    if(this.parsedData.hasHighlights && highlighted.length > 1 && added.length > 0){
      this.autoFocus.onExternalFilter(
        highlighted.map(c => this.cellToFocusable(c)),
        all.map(c => this.cellToFocusable(c))
      );
    }
    // Filter mode (no highlights): data count itself narrowed \u2014 if a single cell
    // arrived that wasn't there last time, focus it.
    // (Filter-mode diff lives in the onDataUpdate hash comparison inside autoFocus.)
  }

  // ========= Toolbar state + persistence =========
  private _tbOverride: Partial<ToolbarState> = {};

  private toolbarState(): ToolbarState {
    const s  = this.formattingSettings;
    const tb = this.getToolbarObject();
    const ov = this._tbOverride;
    const pick = <T>(k: keyof ToolbarState, fb: T): T =>
      (ov as any)[k] !== undefined ? (ov as any)[k]
      : (tb as any)[k] !== undefined ? (tb as any)[k]
      : fb;
    return {
      showLabels:     pick("showLabels",     s.features.showLabels.value),
      showTotals:     pick("showTotals",     s.features.showTotals.value),
      showOutliers:   pick("showOutliers",   s.features.showOutliers.value),
      showRowMax:     pick("showRowMax",     s.features.showRowMax.value),
      showNewBadge:   pick("showNewBadge",   s.features.showNewBadge.value),
      showAlertPanel: pick("showAlertPanel", s.features.showAlertPanel.value),
      showSearch:     pick("showSearch",     s.features.showSearch.value),
      pivot:          pick("pivot",          s.features.pivot.value),
      diverging:      pick("diverging",      s.colors.diverging.value),
      scaleName:      pick("scaleName",      s.colors.scaleName.value.value as string),
      sortMode:       pick("sortMode",       "none"),
      // Default to "none" for both \u2014 deliberately do NOT inherit the legacy `sortMode`
      // fallback: old reports that had `sortMode="asc"` persisted would silently re-sort
      // rows by total and override the natural axis order. Users can click the arrow buttons
      // explicitly if they want total-based sort.
      rowSort:        pick("rowSort",        "none"),
      colSort:        pick("colSort",        "none"),
      zoomLevel:      pick("zoomLevel",      1.0),
      themeMode:      pick("themeMode",      (s.general.themeMode.value?.value as string) ?? "auto"),
      sortByMeasure:  pick("sortByMeasure",  -1),
      measureNames:   (this.parsedData?.valueFieldNames ?? []).slice(),
      alertCount:     this.parsedData?.cells.filter(c => !!c.severity).length ?? 0
    };
  }

  private getToolbarObject(): Partial<ToolbarState> & Record<string, any> {
    const dv = (this as any)._lastDv as DataView | undefined;
    return (dv?.metadata?.objects?.["toolbar"] as any) || {};
  }

  private applyToolbarOverrides(dv: DataView){
    (this as any)._lastDv = dv;
    const tb = this.getToolbarObject();
    for(const k of Object.keys(tb)){
      if((this._tbOverride as any)[k] === undefined) (this._tbOverride as any)[k] = (tb as any)[k];
    }
  }

  private onToolbarChange(partial: Partial<ToolbarState>, commit: boolean){
    this._tbOverride = { ...this._tbOverride, ...partial };
    if(commit){
      // Save once per burst of clicks (zoom +/- clicked several times = one save, one host update).
      this._persistQueue = { ...this._persistQueue, ...partial };
      window.clearTimeout(this._persistTimer);
      this._persistTimer = window.setTimeout(() => {
        const properties = this._persistQueue;
        this._persistQueue = {};
        this.persistPending = true;
        this.persistTime = performance.now();
        this.host.persistProperties({
          merge: [{ objectName: "toolbar", properties: properties as any, selector: null as any }]
        });
      }, 400);
    }
    this.lastHash = "";
    this.render();
  }

  /** Export buttons to show: none until Power BI has reported its download status. */
  private exportKinds(): ExportKind[] {
    const s = this.formattingSettings.exportOptions;
    if(!this.exporter.ready || !s.show.value) return [];
    const kinds: ExportKind[] = [];
    if(s.excel.value) kinds.push("xlsx");
    if(s.pdf.value) kinds.push("pdf");
    return kinds;
  }

  /** Re-renders the toolbar when the set of export buttons changes (exporter ready, format pane). */
  private updateToolbar(){
    if(this.exportKinds().join() !== this._exportSig) this.render();
  }

  /** Builds the .xlsx or .pdf from the grid as rendered and saves it through Power BI or the embedding page. */
  private async runExport(kind: ExportKind): Promise<void> {
    try {
      if(!this.parsedData) throw new Error("No data bound");
      const spec = buildSpec(snapshotGrid(this.grid.getRoot(), this.parsedData));
      let result: SaveResult;
      if(kind === "xlsx"){
        result = await this.exporter.save(toBase64(buildXlsx(spec)), "Matrix.xlsx", EXPORT_TYPES.xlsx, "Matrix (Excel)");
      } else {
        const { canvas, width, height } = renderSpecToCanvas(spec);
        result = await this.exporter.save(toBase64(canvasToPdf(canvas, width, height)), "Matrix.pdf", EXPORT_TYPES.pdf, "Matrix (PDF)");
      }
      if(result === "disabledByAdmin") this.showBanner("Downloads from custom visuals are turned off by your Power BI admin (Admin portal > Tenant settings > Allow downloads from custom visuals).");
      else if(result === "attempted") this.showBanner("If the file didn't download: the web page embedding this report needs the Workpacks export script (wp-visual-export-host.js).");
    } catch(e){
      this.showBanner(`Export failed: ${(e as Error)?.message ?? e}`);
    }
  }

  /** Small non-blocking message at the top of the visual; hides after 8 s or on ×. */
  private showBanner(message: string){
    this.bannerEl?.remove();
    window.clearTimeout(this._bannerTimer);
    const banner = el("div", "hm-export-banner");
    banner.setAttribute("role", "status");
    banner.appendChild(el("span", undefined, message));
    const close = el("button", "hm-export-banner-close", "×");
    close.setAttribute("aria-label", "Close");
    close.addEventListener("click", () => banner.remove());
    banner.appendChild(close);
    this.root.appendChild(banner);
    this.bannerEl = banner;
    this._bannerTimer = window.setTimeout(() => banner.remove(), 8000);
  }

  // ========= Theme background =========
  private applyThemeBackground(){
    const palette = this.host.colorPalette;
    const bg = (palette as any)?.background?.value as string | undefined;
    const tb = this.toolbarState();
    let effective = bg || "#0d1117";
    if(tb.themeMode === "dark")  effective = bg && luminance(bg) < 0.3 ? bg : "#0d1117";
    if(tb.themeMode === "light") effective = bg && luminance(bg) > 0.7 ? bg : "#ffffff";
    // Transparent keeps the dark palette for text / cells; only the container fills go (see .hm-transparent).
    if(tb.themeMode === "transparent") effective = "#0d1117";
    const isDark = luminance(effective) < 0.35;
    this.root.classList.toggle("hm-transparent", tb.themeMode === "transparent");
    this.root.classList.toggle("hm-dark", isDark);
    this.root.classList.toggle("hm-light", !isDark);
    this.root.style.setProperty("--hm-bg", effective);
  }

  // ========= CSS vars =========
  private applyCssVars(){
    const s = this.formattingSettings;
    this.root.style.setProperty("--hm-cell-radius", s.grid.cellRadius.value+"px");
    this.root.style.setProperty("--hm-cell-gap",    s.grid.cellGap.value+"px");
    this.root.style.setProperty("--hm-cell-gap-v",  s.grid.cellGapV.value+"px");
    this.root.style.setProperty("--hm-row-max-color", s.colors.rowMaxColor.value.value);
    this.root.style.setProperty("--hm-new-dot-color", s.colors.newDotColor.value.value);
    this.root.style.setProperty("--hm-outlier-top", s.colors.outlierTop.value.value);
    this.root.style.setProperty("--hm-outlier-bot", s.colors.outlierBot.value.value);
    this.root.style.setProperty("--hm-shimmer-amp", String(s.general.shimmerIntensity.value/100));
    // Freezing is now STRUCTURAL (4-region CSS grid owns it) \u2014 no class toggles here.
    // Row labels and col header live in independent scroll containers; see gridManager.
    // Typography CSS vars \u2014 read by .hm-row-label / .hm-col-label in visual.less.
    // Empty string values leave the existing default CSS rule in effect.
    const tp = s.typography;
    const rSize = Number(tp.rowLabelFontSize.value) || 13;
    const cSize = Number(tp.colLabelFontSize.value) || 11;
    this.root.style.setProperty("--hm-row-label-fs", rSize + "px");
    this.root.style.setProperty("--hm-col-label-fs", cSize + "px");
    this.root.style.setProperty("--hm-row-label-fg", (tp.rowLabelFontColor.value?.value as string) || "");
    this.root.style.setProperty("--hm-col-label-fg", (tp.colLabelFontColor.value?.value as string) || "");
    this.root.style.setProperty("--hm-row-label-bg", (tp.rowLabelBgColor.value?.value as string) || "");
    this.root.style.setProperty("--hm-col-label-bg", (tp.colLabelBgColor.value?.value as string) || "");
    this.root.style.setProperty("--hm-vh-fs", (Number(tp.valueHeaderFontSize.value) || 11) + "px");
    this.root.style.setProperty("--hm-vh-fg", (tp.valueHeaderFontColor.value?.value as string) || "");
    this.root.style.setProperty("--hm-vh-bg", (tp.valueHeaderBgColor.value?.value as string) || "");
  }

  /** Row alignment; a theme wildcard or unknown value falls back to top (§3.9). */
  private rowAlign(): "top" | "middle" | "bottom" {
    const v = this.formattingSettings.grid.rowAlign.value?.value;
    return v === "middle" || v === "bottom" ? v : "top";
  }

  // ========= Severity slot pattern (\u00a73.5) =========
  private configureSeveritySlots(names: string[]){
    const card = this.formattingSettings.severity;
    const dv = (this as any)._lastDv as DataView | undefined;
    const rawMap = dv?.metadata?.objects?.["severityCard"]?.["indexMap"];
    let indexMap: Record<string, number> = {};
    try { if(typeof rawMap === "string" && rawMap) indexMap = JSON.parse(rawMap); } catch(e){}

    // Slots assigned earlier this session but not saved (view mode can't save) keep their slot.
    const used = new Set(Object.values(indexMap));
    for(const [n, slot] of Object.entries(this._sessionSeverityMap)){
      if(indexMap[n] === undefined && !used.has(slot)){ indexMap[n] = slot; used.add(slot); }
    }

    // Assign new names to next free slot
    let dirty = false;
    for(const n of names){
      if(indexMap[n] !== undefined) continue;
      let free = 0;
      while(used.has(free) && free < 20) free++;
      if(free < 20){ indexMap[n] = free; used.add(free); dirty = true; }
    }
    const json = JSON.stringify(indexMap);
    if(dirty) this._sessionSeverityMap = { ...indexMap };
    // Each persist re-runs update() for the visual: only save in edit mode, and never the same map twice.
    if(dirty && this._viewMode !== powerbi.ViewMode.View && json !== this._lastPersistedSeverityMap){
      this._lastPersistedSeverityMap = json;
      this.host.persistProperties({
        merge: [{
          objectName: "severityCard",
          properties: { indexMap: json } as any,
          selector: null as any
        }]
      });
    }

    // Show only used slots with proper labels. Pass actual slot indices so format-pane
    // controls target the SAME slot that rendering reads (fixes cross-wiring bug).
    const assignments = names
      .filter(n => indexMap[n] !== undefined)
      .map(n => ({ name: n, slotIdx: indexMap[n] }))
      .sort((a, b) => a.slotIdx - b.slotIdx);
    card.configureForSeverities(assignments);
    (this as any)._severityIndexMap = indexMap;
  }

  /** Per-measure color config lifecycle. Steps:
   *  1. Rebuild the "Apply settings to" picker items from currently bound Cell value + Cell text fields.
   *  2. Load the persisted JSON blob (`colorsByMeasure.measureSettings`) into `_measureConfigs`.
   *  3. Detect whether the live editor slices (bgColorMode/bgColorFx/...) differ from the loaded
   *     config for the currently-selected measure \u2014 if so, user just edited, persist the delta.
   *  4. Push the currently-selected measure's config back into the editor slices so switching
   *     the picker shows that measure's settings. */
  private configureColorsByMeasureCard(){
    if(!this.parsedData) return;
    const cmCard = this.formattingSettings.colorsByMeasure;
    const dv = (this as any)._lastDv as DataView | undefined;

    // 1. Build picker items from bound Values measures (unified role \u2014 no more val/txt split).
    const valNames = this.parsedData.valueFieldNames ?? [];
    const valTypes = this.parsedData.valueTypes ?? [];
    const items: { value: string; displayName: string }[] = valNames.map((n, i) => ({
      value: `val:${i}`, displayName: `Measure ${i+1} \u2014 ${n}`
    }));
    cmCard.measurePicker.items = items;

    // Read the picker value DIRECTLY from metadata \u2014 populateFormattingSettingsModel does
    // not reliably bind text-typed capabilities into ItemDropdown slices (it may leave
    // .value as undefined), which would make the dropdown appear stuck on item[0].
    // Metadata is the authoritative source of truth after user clicks.
    const metaObjs = (dv?.metadata?.objects?.["colorsByMeasure"] as any) ?? {};
    const metaPicker = typeof metaObjs["measurePicker"] === "string" ? metaObjs["measurePicker"] : "";

    // 2. Load persisted JSON blob \u2014 purge legacy "txt:*" keys (pre-unification).
    const rawMap = dv?.metadata?.objects?.["colorsByMeasure"]?.["measureSettings"];
    let loaded: Record<string, { bgScale: string; bgFx: string; textScale: string; textFx: string; width: number }> = {};
    try {
      if(typeof rawMap === "string" && rawMap) {
        const parsed = JSON.parse(rawMap);
        for(const k of Object.keys(parsed)){
          if(k.startsWith("txt:")) continue;  // legacy cellText-role key \u2014 drop
          const e = parsed[k];
          loaded[k] = {
            bgScale:   e.bgScale   ?? "",
            bgFx:      e.bgFx      ?? "",
            textScale: e.textScale ?? "auto",
            textFx:    e.textFx    ?? "",
            width:     Number(e.width) || 0
          };
        }
      }
    } catch(e){ loaded = {}; }

    const defaultCfg = { bgScale: "", bgFx: "", textScale: "auto", textFx: "", width: 0 };

    // Pick / fix the currently-selected measure. Prefer metadata value (truthiest),
    // then fall back to in-memory value (which is usually undefined for text-typed
    // ItemDropdown per the populate bug), then to items[0].
    let selected = metaPicker || (cmCard.measurePicker.value?.value as string) || "";
    const matchedItem = items.find(it => it.value === selected);
    if(matchedItem){
      cmCard.measurePicker.value = matchedItem;
    } else if(items.length > 0){
      selected = items[0].value;
      cmCard.measurePicker.value = items[0];
    } else {
      selected = "";
      cmCard.measurePicker.value = { value: "", displayName: "" };
    }
    // 3. Persist ONLY the non-per-slot settings (bgScale, textScale) into the JSON blob.
    //    FX colors and box widths live in their per-slot capabilities properties now \u2014
    //    each m<i>_bgFx / m<i>_textFx / m<i>_boxWidth has independent storage, so no
    //    switch-sync is needed. The legacy switch-persist branch (root cause of FX-rule
    //    corruption) is GONE.
    if(selected){
      const loadedCfg = loaded[selected] ?? defaultCfg;
      const liveCfg = {
        bgScale:   cmCard.bgScale.value.value as string,
        bgFx:      loadedCfg.bgFx,       // deprecated in JSON blob \u2014 per-slot owns it
        textScale: cmCard.textScale.value.value as string,
        textFx:    loadedCfg.textFx,     // deprecated in JSON blob \u2014 per-slot owns it
        width:     loadedCfg.width       // deprecated in JSON blob \u2014 per-slot owns it
      };
      const changed =
        liveCfg.bgScale   !== loadedCfg.bgScale   ||
        liveCfg.textScale !== loadedCfg.textScale;
      if(changed){
        loaded[selected] = liveCfg;
        this.host.persistProperties({
          merge: [{
            objectName: "colorsByMeasure",
            properties: { measureSettings: JSON.stringify(loaded) } as any,
            selector: null as any
          }]
        });
      }
    }
    this._lastSelectedMeasure = selected || null;

    this._measureConfigs = loaded;

    // 4. Type-adaptive items: for a TEXT measure, the only scale option is "Conditional
    //    formatting" (no presets apply). For numeric/date measures, the full list
    //    (including "Use global scale" fallback) is shown.
    if(selected){
      const selIdx = Number(selected.replace(/^val:/, ""));
      const selType = valTypes[selIdx] ?? "text";
      const isText = selType === "text";
      const CONDITIONAL = { value: "conditional", displayName: "Conditional formatting" };
      const AUTO        = { value: "auto",        displayName: "Auto (contrast flip)"  };
      const USE_GLOBAL  = { value: "",            displayName: "Use global scale"      };
      // Rebuild items based on type. Numeric/date keeps the original full list from the
      // card constructor. Text restricts to conditional-only.
      if(isText){
        cmCard.bgScale.items   = [CONDITIONAL];
        cmCard.textScale.items = [AUTO, CONDITIONAL];
      } else {
        // Reset to full lists (constructor defaults).
        const fullBg = cmCard.bgScale.items;
        const fullTxt = cmCard.textScale.items;
        // If the current items have been narrowed to just [CONDITIONAL], rebuild them
        // using the constructor's full list. We pick from the loaded module-level items.
        if(fullBg.length < 3) cmCard.bgScale.items   = [USE_GLOBAL, ...SCALE_ITEMS_REF, CONDITIONAL];
        if(fullTxt.length < 3) cmCard.textScale.items = [AUTO,       ...SCALE_ITEMS_REF, CONDITIONAL];
      }

      // Push the selected measure's non-per-slot config back into editor slices so
      // switching shows it. Per-slot slices (FX + box width) have their own persistence
      // so populate binds them automatically \u2014 we just toggle visibility.
      const cfg = loaded[selected] ?? defaultCfg;
      const effectiveBgScale   = isText ? "conditional" : cfg.bgScale;
      const effectiveTextScale = isText && cfg.textScale !== "auto" && cfg.textScale !== "conditional"
        ? "auto" : cfg.textScale;
      const bgItem   = cmCard.bgScale.items.find(it => it.value === effectiveBgScale)   ?? cmCard.bgScale.items[0];
      const textItem = cmCard.textScale.items.find(it => it.value === effectiveTextScale) ?? cmCard.textScale.items[0];
      cmCard.bgScale.value   = bgItem;
      cmCard.textScale.value = textItem;

      // Per-slot visibility: show ONLY the trio (bg + text + width) matching the current
      // selection. Color pickers also respect the scale-dropdown gate.
      const fieldName = valNames[selIdx] ?? "";
      const showBg   = isText || bgItem.value   === "conditional";
      const showText = textItem.value === "conditional";
      for(let i = 0; i < 6; i++){
        const bgSlot    = (cmCard as any).bgFxSlot(i);
        const textSlot  = (cmCard as any).textFxSlot(i);
        const widthSlot = (cmCard as any).boxWidthSlot(i);
        const fontSlot  = (cmCard as any).fontSizeSlot(i);
        if(bgSlot)    (bgSlot    as any).visible = (i === selIdx) && showBg;
        if(textSlot)  (textSlot  as any).visible = (i === selIdx) && showText;
        if(widthSlot) (widthSlot as any).visible = (i === selIdx);
        if(fontSlot)  (fontSlot  as any).visible = (i === selIdx);
      }
      // Legacy single-slot slices always hidden.
      (cmCard.bgColorFx   as any).visible = false;
      (cmCard.textColorFx as any).visible = false;
      (cmCard.boxWidth    as any).visible = false;
      // Rename visible slot labels to include the field name for clarity.
      if(selIdx >= 0 && selIdx < 6 && fieldName){
        const bgSlot    = (cmCard as any).bgFxSlot(selIdx);
        const textSlot  = (cmCard as any).textFxSlot(selIdx);
        const widthSlot = (cmCard as any).boxWidthSlot(selIdx);
        const fontSlot  = (cmCard as any).fontSizeSlot(selIdx);
        if(bgSlot)    bgSlot.displayName    = "Background color \u2014 " + fieldName;
        if(textSlot)  textSlot.displayName  = "Text color \u2014 " + fieldName;
        if(widthSlot) widthSlot.displayName = "Box width (px, 0 = auto) \u2014 " + fieldName;
        if(fontSlot)  fontSlot.displayName  = "Font size (px, 0 = auto) \u2014 " + fieldName;
      }
    }
  }

  /** Get the per-measure config for a given axis key, with safe defaults. */
  private getMeasureConfig(measureKey: string): { bgScale: string; bgFx: string; textScale: string; textFx: string; width: number } {
    return this._measureConfigs[measureKey] ?? { bgScale: "", bgFx: "", textScale: "auto", textFx: "", width: 0 };
  }

  /** Binding Fields card lifecycle:
   *  1. Build dropdown items from bound NUMERIC/DATE measures only (scale-compatible).
   *  2. For each feature dropdown, resolve the persisted value; if invalid (unbound, now
   *     text, or never set) default to primaryNumericIdx.
   *  3. Persist resolved values back so populate on next update reads them correctly.
   *  4. Store resolved indexes in `_bindingFields` for the renderer to consume. */
  private configureBindingFieldsCard(){
    if(!this.parsedData) return;
    const bfCard = this.formattingSettings.bindingFields;
    const dv = (this as any)._lastDv as DataView | undefined;
    const types  = this.parsedData.valueTypes ?? [];
    const names  = this.parsedData.valueFieldNames ?? [];
    const primary = this.parsedData.primaryNumericIdx;

    // Numeric/date-only items. If no numeric measure bound, items is empty and all
    // features auto-disable in the renderer.
    const items: { value: string; displayName: string }[] = [];
    for(let i = 0; i < types.length; i++){
      if(types[i] === "number" || types[i] === "date"){
        items.push({ value: `val:${i}`, displayName: `Measure ${i+1} \u2014 ${names[i]}` });
      }
    }
    const defaultKey = primary >= 0 ? `val:${primary}` : "";

    // Read picker values DIRECTLY from metadata \u2014 populateFormattingSettingsModel does
    // not reliably bind text-typed capabilities into ItemDropdown slices (same bug as
    // the Colors-by-measure picker). Metadata is the authoritative source of truth.
    const metaObjs = (dv?.metadata?.objects?.["bindingFields"] as any) ?? {};
    const readMeta = (propName: string): string => {
      const v = metaObjs[propName];
      return typeof v === "string" ? v : "";
    };

    const resolve = (slice: any, metaKey: string): number => {
      const metaVal = readMeta(metaKey);
      const sliceVal = slice?.value?.value as string | undefined;
      const saved = metaVal || sliceVal || "";
      const valid = saved && items.find(it => it.value === saved);
      const useKey = valid ? saved : defaultKey;
      const matched = items.find(it => it.value === useKey);
      slice.items = items;
      slice.value = matched ?? (items[0] ?? { value: "", displayName: "" });
      // Hide slice entirely when nothing to choose from
      slice.visible = items.length > 0;
      if(!useKey) return -1;
      return Number(useKey.replace(/^val:/, ""));
    };

    this._bindingFields = {
      rowTotal: resolve(bfCard.rowTotalMeasure, "rowTotalMeasure"),
      outlier:  resolve(bfCard.outlierMeasure,  "outlierMeasure"),
      rowMax:   resolve(bfCard.rowMaxMeasure,   "rowMaxMeasure"),
      compare:  resolve(bfCard.compareMeasure,  "compareMeasure"),
      glow:     resolve(bfCard.glowMeasure,     "glowMeasure")
    };
  }

  /** Filter behavior card: show one "Include <measureName> in filter" toggle per
   *  bound Values measure (same UX pattern as the Alerts card reacting to bound
   *  severity). The card appears as soon as any Values measure is bound, regardless
   *  of whether filterTargets is bound yet \u2014 so users discover and pre-configure
   *  the behavior before they wire up the column columns. If filterTargets isn't
   *  bound yet, the toggles are visible but inactive (click handler falls back to
   *  row+col cross-filter per \u00a75 of the plan). */
  private configureFilterBehaviorCard(){
    if(!this.parsedData) return;
    const card = this.formattingSettings.filterBehavior;
    const valueNames = this.parsedData.valueFieldNames ?? [];
    const valueCount = valueNames.length;
    // Read mode from metadata directly (text-typed ItemDropdown, parent CLAUDE.md \u00a711.0c).
    const dv = (this as any)._lastDv as DataView | undefined;
    const metaMode = (dv?.metadata?.objects as any)?.filterBehavior?.mode;
    const mode = (typeof metaMode === "string" && metaMode === "independent") ? "independent" : "dependentAnd";
    // Toggles are only meaningful in dependent mode. In independent mode each click
    // already filters by only its own slot, so the toggles have nothing to govern.
    const showIncludes = mode === "dependentAnd";
    for(let i = 0; i < 6; i++){
      const slot = card.includeSlot(i);
      if(!slot) continue;
      const hasValue = i < valueCount;
      (slot as any).visible = showIncludes && hasValue;
      if(hasValue) slot.displayName = `Include ${valueNames[i]} in filter`;
    }
    // Mode dropdown always visible when the card is shown.
    (card.mode as any).visible = true;
  }

  private getSeverityPresets(): Map<string, SeverityPreset> {
    const out = new Map<string, SeverityPreset>();
    const map: Record<string, number> = (this as any)._severityIndexMap || {};
    const card = this.formattingSettings.severity;
    for(const [name, idx] of Object.entries(map)){
      const slot = card.slots[idx];
      if(!slot) continue;
      const slotAnim = slot.anim.value.value as AnimName;
      const anim = (slotAnim && slotAnim !== "none") ? slotAnim : ("none" as AnimName);
      const slotSpeed = slot.speed.value;
      const speed = (slotSpeed != null && slotSpeed > 0) ? slotSpeed : 50;
      const randomness = Number(slot.rand.value) || 0;
      out.set(name, {
        color: slot.color.value.value,
        anim,
        speed: speed | 0,
        randomness
      });
    }
    return out;
  }

  // ========= Hash gate =========
  private dataHash(): string {
    if(!this.parsedData) return "";
    const s = this.formattingSettings;
    const tb = this.toolbarState();
    // Cells never change after parseData, so their part of the hash is built once per parse.
    if(this._cellsHashFor !== this.parsedData){
      this._cellsHashFor = this.parsedData;
      this._cellsHash = this.parsedData.cells.map(c => {
        const vs = c.formatted ? c.formatted.join(",") : String(c.value);
        return `${c.rowKey}|${c.colKey}|${vs}|${c.severity||""}|${c.isNew?1:0}|${c.outlierFlag||""}|${c.animStyle||""}|${c.animSpeed??""}|${c.highlighted?1:0}`;
      }).join(";");
    }
    const data = this._cellsHash;
    const settings = JSON.stringify({
      scale: tb.scaleName, div: tb.diverging,
      labels: tb.showLabels, totals: tb.showTotals, outliers: tb.showOutliers,
      rowMax: tb.showRowMax, newBadge: tb.showNewBadge, pivot: tb.pivot,
      ld: s.features.labelDensity.value,
      srl: s.features.showRowLabels.value, scl: s.features.showColLabels.value,
      chp: s.features.colHeaderPos.value.value,
      svh: s.features.showValueHeaders.value, vhFs: s.typography.valueHeaderFontSize.value,
      vhW: s.typography.valueHeaderWrap.value, vhH: s.grid.valueHeaderHeight.value,
      vhN: this.parsedData.valueFieldNames.join("\u0001"), ra: this.rowAlign(),
      sort: tb.sortMode, rs: tb.rowSort, cs: tb.colSort, sbm: tb.sortByMeasure,
      search: tb.showSearch, panel: tb.showAlertPanel, theme: tb.themeMode,
      cr: s.grid.cellRadius.value, cg: s.grid.cellGap.value, cgv: s.grid.cellGapV.value,
      ch: s.grid.cellHeight.value, cw: s.grid.cellWidth.value, cwm: s.grid.cellWidthMode.value?.value,
      hdr: s.features.showHeader.value,
      rlw: s.grid.rowLabelWidth.value, tcw: s.grid.totalColWidth.value,
      chh: s.grid.colHeaderHeight.value,
      rmc: s.colors.rowMaxColor.value.value, ndc: s.colors.newDotColor.value.value,
      ot: s.colors.outlierTop.value.value, ob: s.colors.outlierBot.value.value,
      defA: s.general.defaultAnimation.value.value, defS: s.general.defaultAnimationSpeed.value,
      si: s.general.shimmerIntensity.value, mac: s.general.maxAnimatedCells.value, ar: s.general.animationRandomness.value,
      cc: s.colors.cellColor.value.value,
      slots: s.severity.slots.map(sl => `${sl.color.value.value}|${sl.anim.value.value}|${sl.speed.value}|${sl.rand.value}`).join(","),
      mvL: s.grid.multiValueLayout.value.value, mvGB: s.grid.multiValueGroupBg.value,
      tpRfs: s.typography.rowLabelFontSize.value, tpCfs: s.typography.colLabelFontSize.value,
      tpRfg: s.typography.rowLabelFontColor.value.value, tpCfg: s.typography.colLabelFontColor.value.value,
      tpRbg: s.typography.rowLabelBgColor.value.value,   tpCbg: s.typography.colLabelBgColor.value.value,
      mvBG: s.grid.multiValueBoxGap.value, mvCG: s.grid.multiValueColumnGap.value,
      mvGP: s.grid.multiValueGroupPadding.value,
      mcfg: JSON.stringify(this._measureConfigs), mpick: s.colorsByMeasure.measurePicker.value.value,
      slotW: this.getSlotWidths().join(","),
      slotFS: this.getSlotFontSizes().join(","),
      slotBg: this.getSlotFxColors("bg").join(","), slotTx: this.getSlotFxColors("text").join(","),
      // FX rule output signature \u2014 structural (which slots have rules, which synthetic
      // col index is assigned) AND per-row values (so editing a rule in-place also
      // invalidates the cache). Without this, editing an FX rule would take the fast
      // path and the stale cells wouldn't repaint. Sampled every Nth row to stay O(N/S)
      // on large heatmaps; N=8 balances signal vs cost.
      fxSig: ((): string => {
        const dv = (this as any)._lastDv as DataView | undefined;
        const rows: any[] = dv?.table?.rows ?? [];
        const step = Math.max(1, Math.floor(rows.length / 256) || 8);
        return (this.parsedData?.fxColIndex ?? []).map((e, k) => {
          const sample = (idx: number) => {
            if(idx < 0) return "";
            const out: string[] = [];
            for(let i = 0; i < rows.length; i += step) out.push(String(rows[i]?.[idx] ?? ""));
            return out.join("|");
          };
          return `${k}:${e.bgIdx}:${sample(e.bgIdx)}:${e.textIdx}:${sample(e.textIdx)}`;
        }).join(";");
      })(),
      bind: JSON.stringify(this._bindingFields),
      // Filter behavior \u2014 mode + per-slot include toggles (affects which filters fire
      // on click but not the rendered output; still include so the hash invalidates
      // when author changes them so clicks pick up the new scope on next render).
      fbMode: ((dv: any) => dv?.metadata?.objects?.filterBehavior?.mode)((this as any)._lastDv) || "dependentAnd",
      fbIncl: [0,1,2,3,4,5].map(i => (s.filterBehavior.includeSlot(i)?.value) !== false ? 1 : 0).join(""),
      fbBound: this.mappedFields.filterTargets ? 1 : 0,
      scMode: s.scaling.scaleMode.value.value, scRef: s.scaling.referenceSize.value,
      scFx: s.scaling.fixedScale.value, scMin: s.scaling.minScale.value, scMax: s.scaling.maxScale.value,
      // Toolbar scale + view switcher (independent from body scale).
      scView: ((dv: any) => dv?.metadata?.objects?.scaling?.view)((this as any)._lastDv) || "body",
      tbScMode: s.scaling.toolbarScaleMode.value.value,
      tbScRef: s.scaling.toolbarReferenceSize.value, tbScFx: s.scaling.toolbarFixedScale.value,
      tbScMin: s.scaling.toolbarMinScale.value, tbScMax: s.scaling.toolbarMaxScale.value,
      vpW: this._viewport.width, vpH: this._viewport.height,
      hrow: _sessionState.focusedRow || "", hcol: _sessionState.focusedCol || "",
      sel: _sessionState.selectedKey || ""
    });
    return data + "::" + settings;
  }

  // ========= Landing =========
  private renderLandingPage(errorMsg?: string){
    // If an error message is supplied, always rebuild so the message updates.
    if(this.landingEl && !errorMsg) return;
    if(this.landingEl){ this.landingEl.remove(); this.landingEl = null; }
    clear(this.stageEl);
    clear(this.panelHost);
    this.landingEl = el("div", "hm-landing" + (errorMsg ? " hm-landing-error" : ""));
    const inner = el("div", "hm-landing-inner");
    if(errorMsg){
      inner.appendChild(el("div", "hm-landing-title", "Field binding issue"));
      inner.appendChild(el("div", "hm-landing-sub hm-landing-sub-error", errorMsg));
      inner.appendChild(el("div", "hm-landing-hint", "Adjust your field bindings in the Visualizations pane to continue."));
    } else {
      inner.appendChild(el("div", "hm-landing-title", "Matrix"));
      inner.appendChild(el("div", "hm-landing-sub", "Bind Row, Column, and Values to begin."));
      const ul = document.createElement("ul");
      ["Row accepts 1 field",
       "Column accepts 1 field",
       "Values accepts up to 6 measures of any type (text, number, %, date)",
       "Format pane adapts color options per measure based on its detected type",
       "Alerts \u2014 per-cell blink/pulse animations",
       "Alerts Description, New flag, Outlier flag, Animation, Tooltips"
      ].forEach(t => ul.appendChild(el("li", "", t)));
      inner.appendChild(ul);
    }
    this.landingEl.appendChild(inner);
    this.stageEl.appendChild(this.landingEl);
  }
  private clearLandingPage(){
    if(this.landingEl){ this.landingEl.remove(); this.landingEl = null; }
    if(!this.stageEl.querySelector(".hm-grid-wrap")){
      clear(this.stageEl);
      this.search = new SearchManager(null, {
        onFilter: (matches) => { this._searchFilter = matches; this.renderGridOnly(); },
        onFocusItem: (c) => this.focusCell(c),
        onFocusGroup: (cells) => this.focusGroup(cells)
      });
      this.grid = new GridManager(this.stageEl, {
        onCellClick: (c, shift, subIdx) => this.onCellClick(c, shift, subIdx ?? 0),
        onCellContext: (c, e, subIdx) => this.onCellContext(c, e, subIdx),
        onRowHeaderClick: (r, multi) => this.onHeaderClick("r", r, multi),
        onColHeaderClick: (c, multi) => this.onHeaderClick("c", c, multi),
        onHover: (phase, e, cell, subIdx) => this.onCellHover(phase, e, cell, subIdx),
      onCopyColumns: (col) => this.copySelectedColumns(col)
      });
      clear(this.panelHost);
      this.alertPanel = new AlertPanelManager((c) => this.focusCell(c));
      this.alertPanel.mount(this.panelHost);
    }
  }

  /** Copies a column (or the selected columns), as drawn (row labels, headers, colours, formats), to the
   *  clipboard as an HTML table + tab text. Must run inside the click: execCommand("copy")
   *  needs the user's gesture, and navigator.clipboard is blocked in Power BI (§6.8). */
  private copySelectedColumns(col: string): boolean {
    if(!this.parsedData) return false;
    // The clicked column; or all selected columns when it is one of them.
    const sel = [...this._headerSel].filter(k => k.startsWith("c\u0001")).map(k => k.slice(2));
    const keys = new Set(sel.includes(col) ? sel : [col]);
    const table = buildSpec(pickColumns(snapshotGrid(this.grid.getRoot(), this.parsedData), keys));
    const html = specToHtml(table), text = specToTsv(table);
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
    document.body.appendChild(ta);
    ta.select();
    const onCopy = (e: ClipboardEvent) => {
      if(!e.clipboardData) return;
      e.clipboardData.setData("text/html", html);
      e.clipboardData.setData("text/plain", text);
      e.preventDefault();
    };
    document.addEventListener("copy", onCopy);
    let ok = false;
    try { ok = document.execCommand("copy"); }
    finally { document.removeEventListener("copy", onCopy); ta.remove(); }
    if(!ok) this.showBanner("Copy is blocked here. Use Export to Excel instead.");
    return ok;
  }

  private onCellHover(phase: "show" | "move" | "hide", e: MouseEvent, cell?: Cell, subIdx?: number){
    if(phase === "hide") this.tooltip.hide();
    else if(cell && this.parsedData) this.tooltip[phase](e, cell, this.parsedData, subIdx);
  }

  // ========= Format pane model =========
  public getFormattingModel(): powerbi.visuals.FormattingModel {
    // Hide all cards when no data (\u00a74.5)
    const s = this.formattingSettings;
    (s.general as any).visible  = this.hasData;
    (s.grid as any).visible     = this.hasData;
    (s.colors as any).visible   = this.hasData;
    (s.features as any).visible = this.hasData;
    (s.severity as any).visible = this.hasData && !!this.parsedData?.severityValues.length;
    (s.scaling as any).visible  = this.hasData;
    (s.typography as any).visible = this.hasData;
    // Filter behavior card: appears as soon as any Values measure is bound, so the
    // user can pre-configure include toggles and mode before binding filterTargets
    // (same UX as the Alerts card, which shows when severity is bound regardless of
    // whether each slot has been configured). The toggles are no-ops until
    // filterTargets is also bound \u2014 click handler gracefully falls back.
    (s.filterBehavior as any).visible = this.hasData && !!this.parsedData && this.parsedData.valueFieldNames.length > 0;

    // Per Measure Settings: show only when at least one Values measure is bound.
    // Without this gate the card renders its 6 static slots (Background color pickers
    // etc.) as a stacked mess even when there's nothing to configure them against.
    (s.colorsByMeasure as any).visible = this.hasData && !!this.parsedData && this.parsedData.valueFieldNames.length > 0;
    (s.bindingFields as any).visible   = this.hasData && !!this.parsedData && this.parsedData.valueFieldNames.length > 0;

    // Scaling card \u2014 view-aware conditional visibility. The ScalingCard holds slices
    // for BOTH body (5 slices) and toolbar (5 slices) plus a view dropdown. Which
    // group is visible depends on the `view` text property read DIRECTLY from metadata
    // (\u00a711.0c \u2014 populateFormattingSettingsModel doesn't reliably bind text-typed
    // ItemDropdowns). Within the visible group, mode-conditional visibility hides
    // reference/min/max in fixed mode and hides fixedScale in auto mode. Toolbar has
    // a third mode "sync" that hides ALL toolbar slices below Scale Mode (no knobs \u2014
    // it just mirrors the body scale).
    const dv = (this as any)._lastDv as DataView | undefined;
    const viewMeta = (dv?.metadata?.objects as any)?.scaling?.view;
    const view = (typeof viewMeta === "string" && viewMeta === "toolbar") ? "toolbar" : "body";
    const showBody = view === "body";

    // The View dropdown itself is always visible
    (s.scaling.view as any).visible = true;

    if(showBody){
      const bMode = (s.scaling.scaleMode.value?.value as string) ?? "auto";
      const bAuto  = bMode === "auto";
      const bFixed = bMode === "fixed";
      (s.scaling.scaleMode as any).visible     = true;
      (s.scaling.referenceSize as any).visible = bAuto;
      (s.scaling.minScale as any).visible      = bAuto;
      (s.scaling.maxScale as any).visible      = bAuto;
      (s.scaling.fixedScale as any).visible    = bFixed;
      // Toolbar slices hidden entirely
      (s.scaling.toolbarScaleMode as any).visible     = false;
      (s.scaling.toolbarReferenceSize as any).visible = false;
      (s.scaling.toolbarMinScale as any).visible      = false;
      (s.scaling.toolbarMaxScale as any).visible      = false;
      (s.scaling.toolbarFixedScale as any).visible    = false;
    } else {
      // View = Toolbar
      const tMode = (s.scaling.toolbarScaleMode.value?.value as string) ?? "sync";
      const tSync  = tMode === "sync";
      const tAuto  = tMode === "auto";
      const tFixed = tMode === "fixed";
      (s.scaling.toolbarScaleMode as any).visible     = true;
      (s.scaling.toolbarReferenceSize as any).visible = tAuto;
      (s.scaling.toolbarMinScale as any).visible      = tAuto;
      (s.scaling.toolbarMaxScale as any).visible      = tAuto;
      (s.scaling.toolbarFixedScale as any).visible    = tFixed;
      // In sync mode, no sub-knobs show \u2014 the dropdown alone says "mirror body"
      void tSync;
      // Body slices hidden entirely
      (s.scaling.scaleMode as any).visible     = false;
      (s.scaling.referenceSize as any).visible = false;
      (s.scaling.minScale as any).visible      = false;
      (s.scaling.maxScale as any).visible      = false;
      (s.scaling.fixedScale as any).visible    = false;
    }

    // Conditional: general default animation
    const defAnim = (s.general.defaultAnimation.value?.value as string) ?? "none";
    (s.general.shimmerIntensity as any).visible      = defAnim === "shimmer";
    (s.general.defaultAnimationSpeed as any).visible = defAnim !== "shimmer" && defAnim !== "none";
    (s.general.maxAnimatedCells as any).visible      = defAnim !== "none";

    // Conditional: colors fixed vs gradient
    const scaleVal = (s.colors.scaleName.value?.value as string) ?? "";
    const isFixedColor = scaleVal === "fixed";
    (s.colors.cellColor as any).visible  = isFixedColor;
    (s.colors.diverging as any).visible  = !isFixedColor;

    return this.formattingService.buildFormattingModel(this.formattingSettings);
  }

  public destroy(): void {}
}
