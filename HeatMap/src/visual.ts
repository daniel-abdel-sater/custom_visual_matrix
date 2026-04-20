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
import { HeatmapModel } from "./formattingSettings";
import { parseData, computeMapped } from "./dataParser";
import { ParsedData, Cell, MappedFields, AnimName } from "./types";
import { luminance } from "./colorScales";

import { GridManager } from "./managers/gridManager";
import { ToolbarManager, ToolbarState } from "./managers/toolbarManager";
import { AlertPanelManager } from "./managers/alertPanelManager";
import { SearchManager } from "./managers/searchManager";
import { TooltipManager } from "./managers/tooltipManager";
import { SeverityPreset } from "./managers/animationManager";
import { el, clear } from "./dom";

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
    rowCategory:false, colCategory:false, values:false, cellText:false, severity:false, alertReason:false,
    isNew:false, outlierFlag:false, priorValue:false, colorOverride:false,
    animStyle:false, animSpeed:false, searchFields:false, tooltips:false
  };
  private parsedData: ParsedData | null = null;
  private hasData = false;

  private grid!: GridManager;
  private toolbar!: ToolbarManager;
  private alertPanel!: AlertPanelManager;
  private search!: SearchManager;
  private tooltip!: TooltipManager;

  private lastHash = "";
  private lastHashForSettings = "";
  private _viewport = { width: 0, height: 0 };

  private persistPending = false;
  private _searchFilter: Set<string> | null = null;
  private persistTime = 0;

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
    this.root.appendChild(this.toolbarEl);
    this.toolbar = new ToolbarManager(this.toolbarEl, {
      onChange: (next, commit) => this.onToolbarChange(next, commit),
      onJumpAlert: () => this.alertPanel.jumpNext()
    });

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
      onFocusItem: (c) => this.focusCell(c)
    });

    // Grid
    this.grid = new GridManager(this.stageEl, {
      onCellClick: (c, shift) => this.onCellClick(c, shift),
      onCellContext: (c, e) => this.onCellContext(c, e),
      onRowHeaderClick: (r) => this.onRowHeaderClick(r),
      onColHeaderClick: (c) => this.onColHeaderClick(c),
      onAttachHover: (el, cell) => {
        if(this.parsedData) this.tooltip.attach(el, cell, this.parsedData, ()=>[]);
      }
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
    try {
      this._viewport = { width: options.viewport.width, height: options.viewport.height };
      const dv: DataView | undefined = options.dataViews?.[0];
      (this as any)._lastDv = dv;   // make dv available to configureSeveritySlots etc.
      this.mappedFields = dv ? computeMapped(dv) : this.mappedFields;

      // Parse settings (always \u2014 required for getFormattingModel)
      if(dv){
        this.formattingSettings = this.formattingService.populateFormattingSettingsModel(HeatmapModel, dv);
      }

      // No-data landing
      const hasRowsBound = this.mappedFields.rowCategory && this.mappedFields.colCategory && this.mappedFields.values;
      const rowCount = dv?.table?.rows?.length ?? 0;
      this.hasData = !!dv && hasRowsBound && rowCount > 0;

      if(!this.hasData){
        this.renderLandingPage();
        return;
      }
      this.clearLandingPage();

      // Parse data
      try {
        this.parsedData = parseData(dv!, this.host);
      } catch(e){
        console.error("HeatmapVisual parse error", e);
        this.parsedData = null;
        return;
      }

      // Configure severity card slots from observed values
      this.configureSeveritySlots(this.parsedData.severityValues);

      // Persist-skip guard DISABLED \u2014 hash gate below already prevents redundant renders,
      // and the 500ms guard was eating fast format-pane edits (e.g. changing a severity color
      // right after a toolbar click).
      this.persistPending = false;

      // Read toolbar overrides (§8)
      this.applyToolbarOverrides(dv!);

      // Apply theme background
      this.applyThemeBackground();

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
    } finally {
      this.host.eventService?.renderingFinished(options);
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

  /** Re-render only the grid (keeps toolbar + search input intact so typing doesn't lose focus). */
  private renderGridOnly(){
    if(!this.hasData || !this.parsedData) return;
    const scale = this.computeScale();
    this.root.style.setProperty("--hm-scale", String(scale));
    const ts = this.toolbarState();
    this.grid.render(this.parsedData, this.buildGridSettings(ts));
  }

  private buildGridSettings(ts: ReturnType<HeatmapVisual["toolbarState"]>): any {
    return {
      scaleName: ts.scaleName, diverging: ts.diverging,
      showLabels: ts.showLabels, showTotals: ts.showTotals,
      showOutliers: ts.showOutliers, showRowMax: ts.showRowMax,
      showNewBadge: ts.showNewBadge,
      labelDensity: this.formattingSettings.features.labelDensity.value,
      showCellText: this.formattingSettings.features.showCellText.value,
      cellTextDensity: this.formattingSettings.features.cellTextDensity.value,
      showRowLabels: this.formattingSettings.features.showRowLabels.value,
      showColLabels: this.formattingSettings.features.showColLabels.value,
      compare: ts.compare, pivot: ts.pivot,
      cellRadius: this.formattingSettings.grid.cellRadius.value,
      cellGap: this.formattingSettings.grid.cellGap.value,
      cellHeightMax: this.formattingSettings.grid.cellHeightMax.value,
      rowLabelWidth: this.formattingSettings.grid.rowLabelWidth.value,
      totalColWidth: Number(this.formattingSettings.grid.totalColWidth.value) || 0,
      rowMaxColor: this.formattingSettings.colors.rowMaxColor.value.value,
      newDotColor: this.formattingSettings.colors.newDotColor.value.value,
      outlierTop: this.formattingSettings.colors.outlierTop.value.value,
      outlierBot: this.formattingSettings.colors.outlierBot.value.value,
      shimmerIntensity: this.formattingSettings.general.shimmerIntensity.value,
      maxAnimatedCells: this.formattingSettings.general.maxAnimatedCells.value,
      animationRandomness: Number(this.formattingSettings.general.animationRandomness.value) || 0,
      cellColor: this.formattingSettings.colors.cellColor.value.value,
      sortMode: ts.sortMode as any,
      severityPresets: this.getSeverityPresets(),
      defaultAnim: (this.formattingSettings.general.defaultAnimation.value.value as any),
      defaultSpeed: Number(this.formattingSettings.general.defaultAnimationSpeed.value) || 50,
      searchFilter: this._searchFilter,
      focusedRow: _sessionState.focusedRow ?? null,
      focusedCol: _sessionState.focusedCol ?? null,
      selectedKey: _sessionState.selectedKey ?? null,
      highlightMode: this.parsedData!.hasHighlights
    };
  }

  private render(){
    if(!this.hasData || !this.parsedData) return;

    // Auto-scale + compact toolbar
    const scale = this.computeScale();
    this.root.style.setProperty("--hm-scale", String(scale));
    const isCompact = scale < 0.85;
    this.root.classList.toggle("compact", isCompact);

    const ts = this.toolbarState();
    this.toolbar.render(ts, isCompact, this.search.getRoot());

    // Search
    this.search.setCells(this.parsedData.cells);
    this.search.setVisible(true);

    // Grid
    this.grid.render(this.parsedData, {
      scaleName: ts.scaleName, diverging: ts.diverging,
      showLabels: ts.showLabels, showTotals: ts.showTotals,
      showOutliers: ts.showOutliers, showRowMax: ts.showRowMax,
      showNewBadge: ts.showNewBadge,
      labelDensity: this.formattingSettings.features.labelDensity.value,
      showCellText: this.formattingSettings.features.showCellText.value,
      cellTextDensity: this.formattingSettings.features.cellTextDensity.value,
      showRowLabels: this.formattingSettings.features.showRowLabels.value,
      showColLabels: this.formattingSettings.features.showColLabels.value,
      compare: ts.compare, pivot: ts.pivot,
      cellRadius: this.formattingSettings.grid.cellRadius.value,
      cellGap: this.formattingSettings.grid.cellGap.value,
      cellHeightMax: this.formattingSettings.grid.cellHeightMax.value,
      rowLabelWidth: this.formattingSettings.grid.rowLabelWidth.value,
      totalColWidth: Number(this.formattingSettings.grid.totalColWidth.value) || 0,
      rowMaxColor: this.formattingSettings.colors.rowMaxColor.value.value,
      newDotColor: this.formattingSettings.colors.newDotColor.value.value,
      outlierTop: this.formattingSettings.colors.outlierTop.value.value,
      outlierBot: this.formattingSettings.colors.outlierBot.value.value,
      shimmerIntensity: this.formattingSettings.general.shimmerIntensity.value,
      maxAnimatedCells: this.formattingSettings.general.maxAnimatedCells.value,
      animationRandomness: Number(this.formattingSettings.general.animationRandomness.value) || 0,
      cellColor: this.formattingSettings.colors.cellColor.value.value,
      sortMode: ts.sortMode as any,
      severityPresets: this.getSeverityPresets(),
      defaultAnim: (this.formattingSettings.general.defaultAnimation.value.value as any),
      defaultSpeed: Number(this.formattingSettings.general.defaultAnimationSpeed.value) || 50,
      searchFilter: this._searchFilter,
      focusedRow: _sessionState.focusedRow ?? null,
      focusedCol: _sessionState.focusedCol ?? null,
      selectedKey: _sessionState.selectedKey ?? null,
      highlightMode: this.parsedData.hasHighlights
    });

    // Alerts panel
    this.alertPanel.render(this.parsedData);
    this.alertPanel.setVisible(ts.showAlertPanel);

    // Zoom
    this.grid.getRoot().style.transform = `scale(${ts.zoomLevel})`;
  }

  // ========= Interaction =========
  private onCellClick(c: Cell, shift: boolean){
    const key = c.rowKey + "\u0001" + c.colKey;
    _sessionState.selectedKey = _sessionState.selectedKey === key ? null : key;
    this.selectionManager.select(c.selectionId, shift);
    this.render();
  }
  private onCellContext(c: Cell, e: MouseEvent){
    e.preventDefault();
    this.selectionManager.showContextMenu(c.selectionId, { x: e.clientX, y: e.clientY });
  }
  private onRowHeaderClick(r: string){
    _sessionState.focusedRow = _sessionState.focusedRow === r ? null : r;
    _sessionState.focusedCol = null;
    this.render();
  }
  private onColHeaderClick(c: string){
    _sessionState.focusedCol = _sessionState.focusedCol === c ? null : c;
    _sessionState.focusedRow = null;
    this.render();
  }
  private focusCell(c: Cell){
    const key = c.rowKey + "\u0001" + c.colKey;
    _sessionState.selectedKey = key;
    this.render();
    setTimeout(()=>{
      const el = this.grid.findCellElement(key);
      if(el){
        el.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
        el.classList.remove("flash"); void el.offsetWidth;
        el.classList.add("flash");
        setTimeout(()=> el.classList.remove("flash"), 1600);
      }
    }, 0);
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
      compare:        pick("compare",        s.features.compare.value),
      pivot:          pick("pivot",          s.features.pivot.value),
      diverging:      pick("diverging",      s.colors.diverging.value),
      scaleName:      pick("scaleName",      s.colors.scaleName.value.value as string),
      sortMode:       pick("sortMode",       "none"),
      zoomLevel:      pick("zoomLevel",      1.0),
      themeMode:      pick("themeMode",      s.general.themeMode.value.value as string)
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
    console.log("[HeatmapVisual] click:", JSON.stringify(partial), "commit=", commit);
    this._tbOverride = { ...this._tbOverride, ...partial };
    if(commit){
      this.persistPending = true;
      this.persistTime = performance.now();
      console.log("[HeatmapVisual] persist:", JSON.stringify(partial));
      this.host.persistProperties({
        merge: [{ objectName: "toolbar", properties: partial as any, selector: null as any }]
      });
    }
    this.lastHash = "";
    this.render();
  }

  // ========= Theme background =========
  private applyThemeBackground(){
    const palette = this.host.colorPalette;
    const bg = (palette as any)?.background?.value as string | undefined;
    const tb = this.toolbarState();
    let effective = bg || "#0d1117";
    if(tb.themeMode === "dark")  effective = bg && luminance(bg) < 0.3 ? bg : "#0d1117";
    if(tb.themeMode === "light") effective = bg && luminance(bg) > 0.7 ? bg : "#ffffff";
    const isDark = luminance(effective) < 0.35;
    this.root.classList.toggle("hm-dark", isDark);
    this.root.classList.toggle("hm-light", !isDark);
    this.root.style.setProperty("--hm-bg", effective);
  }

  // ========= CSS vars =========
  private applyCssVars(){
    const s = this.formattingSettings;
    this.root.style.setProperty("--hm-cell-radius", s.grid.cellRadius.value+"px");
    this.root.style.setProperty("--hm-cell-gap",    s.grid.cellGap.value+"px");
    this.root.style.setProperty("--hm-row-max-color", s.colors.rowMaxColor.value.value);
    this.root.style.setProperty("--hm-new-dot-color", s.colors.newDotColor.value.value);
    this.root.style.setProperty("--hm-outlier-top", s.colors.outlierTop.value.value);
    this.root.style.setProperty("--hm-outlier-bot", s.colors.outlierBot.value.value);
    this.root.style.setProperty("--hm-shimmer-amp", String(s.general.shimmerIntensity.value/100));
  }

  // ========= Severity slot pattern (\u00a73.5) =========
  private configureSeveritySlots(names: string[]){
    const card = this.formattingSettings.severity;
    const dv = (this as any)._lastDv as DataView | undefined;
    const rawMap = dv?.metadata?.objects?.["severityCard"]?.["indexMap"];
    let indexMap: Record<string, number> = {};
    try { if(typeof rawMap === "string" && rawMap) indexMap = JSON.parse(rawMap); } catch(e){}

    // Assign new names to next free slot
    const used = new Set(Object.values(indexMap));
    let dirty = false;
    for(const n of names){
      if(indexMap[n] !== undefined) continue;
      let free = 0;
      while(used.has(free) && free < 20) free++;
      if(free < 20){ indexMap[n] = free; used.add(free); dirty = true; }
    }
    if(dirty){
      this.host.persistProperties({
        merge: [{
          objectName: "severityCard",
          properties: { indexMap: JSON.stringify(indexMap) } as any,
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
    const data = this.parsedData.cells.map(c => `${c.rowKey}|${c.colKey}|${c.value}|${c.cellText||""}|${c.severity||""}|${c.isNew?1:0}|${c.outlierFlag||""}|${c.priorValue??""}|${c.colorOverride||""}|${c.animStyle||""}|${c.animSpeed??""}|${c.highlighted?1:0}`).join(";");
    const settings = JSON.stringify({
      scale: tb.scaleName, div: tb.diverging,
      labels: tb.showLabels, totals: tb.showTotals, outliers: tb.showOutliers,
      rowMax: tb.showRowMax, newBadge: tb.showNewBadge, compare: tb.compare, pivot: tb.pivot,
      ld: s.features.labelDensity.value, sct: s.features.showCellText.value, ctd: s.features.cellTextDensity.value,
      srl: s.features.showRowLabels.value, scl: s.features.showColLabels.value,
      sort: tb.sortMode, search: tb.showSearch, panel: tb.showAlertPanel, theme: tb.themeMode,
      cr: s.grid.cellRadius.value, cg: s.grid.cellGap.value, ch: s.grid.cellHeightMax.value,
      rlw: s.grid.rowLabelWidth.value, tcw: s.grid.totalColWidth.value,
      rmc: s.colors.rowMaxColor.value.value, ndc: s.colors.newDotColor.value.value,
      ot: s.colors.outlierTop.value.value, ob: s.colors.outlierBot.value.value,
      defA: s.general.defaultAnimation.value.value, defS: s.general.defaultAnimationSpeed.value,
      si: s.general.shimmerIntensity.value, mac: s.general.maxAnimatedCells.value, ar: s.general.animationRandomness.value,
      cc: s.colors.cellColor.value.value,
      slots: s.severity.slots.map(sl => `${sl.color.value.value}|${sl.anim.value.value}|${sl.speed.value}|${sl.rand.value}`).join(","),
      scMode: s.scaling.scaleMode.value.value, scRef: s.scaling.referenceSize.value,
      scFx: s.scaling.fixedScale.value, scMin: s.scaling.minScale.value, scMax: s.scaling.maxScale.value,
      vpW: this._viewport.width, vpH: this._viewport.height,
      hrow: _sessionState.focusedRow || "", hcol: _sessionState.focusedCol || "",
      sel: _sessionState.selectedKey || ""
    });
    return data + "::" + settings;
  }

  // ========= Landing =========
  private renderLandingPage(){
    if(this.landingEl) return;
    clear(this.stageEl);
    clear(this.panelHost);
    this.landingEl = el("div", "hm-landing");
    const inner = el("div", "hm-landing-inner");
    inner.appendChild(el("div", "hm-landing-title", "Heatmap Visual"));
    inner.appendChild(el("div", "hm-landing-sub", "Bind Row, Column, and Value fields to begin."));
    const ul = document.createElement("ul");
    ["Severity \u2014 per-cell blink/pulse animations",
     "Alert reason \u2014 shown in side panel + tooltip",
     "New flag, Prior value, Color override, Animation style, Tooltips",
     "Search fields \u2014 map multiple columns for cross-field search"
    ].forEach(t => ul.appendChild(el("li", "", t)));
    inner.appendChild(ul);
    this.landingEl.appendChild(inner);
    this.stageEl.appendChild(this.landingEl);
  }
  private clearLandingPage(){
    if(this.landingEl){ this.landingEl.remove(); this.landingEl = null; }
    if(!this.stageEl.querySelector(".hm-grid-wrap")){
      clear(this.stageEl);
      this.search = new SearchManager(null, {
        onFilter: (matches) => { this._searchFilter = matches; this.renderGridOnly(); },
        onFocusItem: (c) => this.focusCell(c)
      });
      this.grid = new GridManager(this.stageEl, {
        onCellClick: (c, shift) => this.onCellClick(c, shift),
        onCellContext: (c, e) => this.onCellContext(c, e),
        onRowHeaderClick: (r) => this.onRowHeaderClick(r),
        onColHeaderClick: (c) => this.onColHeaderClick(c),
        onAttachHover: (elHost, cell) => {
          if(this.parsedData) this.tooltip.attach(elHost, cell, this.parsedData, ()=>[]);
        }
      });
      clear(this.panelHost);
      this.alertPanel = new AlertPanelManager((c) => this.focusCell(c));
      this.alertPanel.mount(this.panelHost);
    }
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
    // Conditional sub-visibility within scaling card
    const mode = (s.scaling.scaleMode.value?.value as string) ?? "auto";
    const isAuto  = mode === "auto";
    const isFixed = mode === "fixed";
    (s.scaling.referenceSize as any).visible = isAuto;
    (s.scaling.minScale as any).visible      = isAuto;
    (s.scaling.maxScale as any).visible      = isAuto;
    (s.scaling.fixedScale as any).visible    = isFixed;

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
