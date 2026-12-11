import powerbi from "powerbi-visuals-api";
import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";
import { ANIM_NAMES } from "./types";
import Card = formattingSettings.SimpleCard;
import Model = formattingSettings.Model;

// Dropdown items for animation pickers. Display name = internal code (by design)
// so users see the exact string to write in DAX for the animStyle data role. The
// normalizer in dataParser also accepts friendly labels (see ANIM_LABELS).
const ANIM_ITEMS = ANIM_NAMES.map(c => ({ value: c, displayName: c }));
// Full list for the General card's default animation (includes "shimmer" which
// isn't a normal severity-slot option but IS a valid global default).
const ANIM_ITEMS_WITH_SHIMMER = [
  { value: "none",    displayName: "none" },
  { value: "shimmer", displayName: "shimmer" },
  ...ANIM_NAMES.filter(c => c !== "none").map(c => ({ value: c, displayName: c }))
];

export class GeneralCard extends Card {
  themeMode = new formattingSettings.ItemDropdown({
    name: "themeMode", displayName: "Theme",
    items: [
      { value: "auto",  displayName: "Auto (follow report)" },
      { value: "dark",  displayName: "Dark" },
      { value: "light", displayName: "Light" },
      { value: "transparent", displayName: "Transparent" }
    ],
    value: { value: "auto", displayName: "Auto (follow report)" }
  });
  defaultAnimation = new formattingSettings.ItemDropdown({
    name: "defaultAnimation", displayName: "Default animation",
    description: "Applied to every cell. Per-cell Animation style field and severity presets override this.",
    items: ANIM_ITEMS_WITH_SHIMMER,
    value: { value: "none", displayName: "none" }
  });
  shimmerIntensity       = new formattingSettings.NumUpDown({ name: "shimmerIntensity",       displayName: "Shimmer intensity (0-100)", value: 30 });
  defaultAnimationSpeed  = new formattingSettings.NumUpDown({ name: "defaultAnimationSpeed",  displayName: "Default speed (0-100)",     value: 50 });
  animationRandomness    = new formattingSettings.NumUpDown({
    name: "animationRandomness", displayName: "Animation randomness (0-100)",
    description: "Per-cell timing offset. 0 = all cells in sync. 100 = each cell starts at a random point in the cycle (like ambient shimmer).",
    value: 30
  });
  maxAnimatedCells       = new formattingSettings.NumUpDown({ name: "maxAnimatedCells",       displayName: "Max animated cells",        value: 100 });
  name = "general"; displayName = "General";
  slices = [this.themeMode, this.defaultAnimation, this.shimmerIntensity, this.defaultAnimationSpeed, this.animationRandomness, this.maxAnimatedCells];
}

export const ROW_ALIGN_ITEMS = [
  { value: "top",    displayName: "Top" },
  { value: "middle", displayName: "Middle" },
  { value: "bottom", displayName: "Bottom" }
];

export class GridCard extends Card {
  cellRadius    = new formattingSettings.NumUpDown({ name: "cellRadius",    displayName: "Cell radius (px)", value: 10 });
  cellGap       = new formattingSettings.NumUpDown({ name: "cellGap",       displayName: "Horizontal cell gap (px)", value: 4 });
  cellGapV      = new formattingSettings.NumUpDown({ name: "cellGapV",      displayName: "Vertical cell gap (px)",   value: 4 });
  cellHeight    = new formattingSettings.NumUpDown({ name: "cellHeightMax", displayName: "Cell height (0 = dynamic)", value: 0 });
  cellWidth     = new formattingSettings.NumUpDown({ name: "cellWidth",     displayName: "Cell width (0 = dynamic)",  value: 200 });
  cellWidthMode = new formattingSettings.ItemDropdown({
    name: "cellWidthMode", displayName: "Cell width mode",
    description: "Use cell width: the Cell width setting above. Fit to container: columns stretch or shrink so the matrix fills the visual width (no horizontal scroll).",
    items: [
      { value: "fixed", displayName: "Use cell width" },
      { value: "fit",   displayName: "Fit to container" }
    ],
    value: { value: "fixed", displayName: "Use cell width" }
  });
  /** Explicit column-header pane height (the row that holds col-labels). 0 = dynamic
   *  (auto-fits the label font size with padding). Non-zero = explicit px override.
   *  Mirrors `cellHeight` semantics but for the .hm-colhdr pane only. */
  colHeaderHeight = new formattingSettings.NumUpDown({ name: "colHeaderHeight", displayName: "Column header height (0 = dynamic)", value: 0 });
  rowLabelWidth = new formattingSettings.NumUpDown({ name: "rowLabelWidth", displayName: "Row label width",  value: 192 });
  totalColWidth = new formattingSettings.NumUpDown({ name: "totalColWidth", displayName: "Total col width (0 = dynamic)", value: 0 });

  // Multi-value layout controls \u2014 only meaningful when more than one "Cell value" is bound.
  multiValueLayout = new formattingSettings.ItemDropdown({
    name: "multiValueLayout",
    displayName: "Multi-value layout",
    items: [
      { value: "split", displayName: "Split \u2014 one box per measure" },
      { value: "stack", displayName: "Stack \u2014 all measures in one box" }
    ],
    value: { value: "split", displayName: "Split \u2014 one box per measure" }
  });
  multiValueGroupBg       = new formattingSettings.ToggleSwitch({ name: "multiValueGroupBg",       displayName: "Group background (multi-value)",                value: true });
  multiValueBoxGap        = new formattingSettings.NumUpDown    ({ name: "multiValueBoxGap",        displayName: "Space between boxes (px)",                      value: 5   });
  multiValueColumnGap     = new formattingSettings.NumUpDown    ({ name: "multiValueColumnGap",     displayName: "Extra space between columns (multi-value, px)", value: 20  });
  multiValueGroupPadding  = new formattingSettings.NumUpDown    ({ name: "multiValueGroupPadding",  displayName: "Group background padding (px)",                 value: 2   });

  /** Value-header row height (0 = dynamic: fits the wrapped text). */
  valueHeaderHeight = new formattingSettings.NumUpDown({ name: "valueHeaderHeight", displayName: "Value header height (0 = dynamic)", value: 0 });
  /** Where rows sit when they don't fill the body height. Top = 1.0.21.0 layout. */
  rowAlign = new formattingSettings.ItemDropdown({
    name: "rowAlign", displayName: "Row alignment",
    description: "Where the rows sit when they don't fill the visual's height. Bottom: rows rest on the column header (skyline).",
    items: ROW_ALIGN_ITEMS,
    value: ROW_ALIGN_ITEMS[0]
  });

  name = "grid"; displayName = "Grid";
  slices = [
    this.cellRadius, this.cellGap, this.cellGapV, this.cellHeight, this.cellWidth, this.cellWidthMode,
    this.rowLabelWidth, this.totalColWidth, this.colHeaderHeight, this.valueHeaderHeight, this.rowAlign,
    this.multiValueLayout, this.multiValueGroupBg, this.multiValueGroupPadding,
    this.multiValueBoxGap, this.multiValueColumnGap
  ];

  // Back-compat alias so existing `s.grid.cellHeightMax` references still resolve.
  get cellHeightMax() { return this.cellHeight; }
}

const SCALE_LABELS: Record<string, string> = {
  fixed:"Fixed color",
  Viridis:"Viridis", Plasma:"Plasma", Magma:"Magma", Inferno:"Inferno", Cividis:"Cividis", Turbo:"Turbo",
  Rainbow:"Rainbow", Spectrum:"Spectrum", Jet:"Jet", HSV:"HSV",
  Warm:"Warm", Cool:"Cool", Heat:"Heat", Fire:"Fire", Ocean:"Ocean", Sunset:"Sunset", Sunrise:"Sunrise",
  Forest:"Forest", Earth:"Earth", Pastel:"Pastel", Twilight:"Twilight", Candy:"Candy",
  Blues:"Blues", Sky:"Sky", Cyan:"Cyan", Teal:"Teal", CyanTeal:"Cyan \u2192 Teal",
  Greens:"Greens", Emerald:"Emerald", Mint:"Mint", Lime:"Lime", Yellow:"Yellow",
  Oranges:"Oranges", Reds:"Reds", Rose:"Rose", Pink:"Pink", Berry:"Berry",
  Purples:"Purples", Indigo:"Indigo", Royal:"Royal Blue", Slate:"Slate", Greys:"Greys",
  Dusk:"Dusk", Dawn:"Dawn", Aurora:"Aurora", Neon:"Neon", Copper:"Copper", Sand:"Sand", Ice:"Ice",
  BlueRed:"Blue \u2192 Red", GreenRed:"Green \u2192 Red", RdBu:"RdBu", RdYlGn:"RdYlGn",
  PiYG:"PiYG", PRGn:"PRGn", BrBG:"BrBG", SpectralRev:"Spectral (reversed)",
  Sapphire:"Sapphire", Amethyst:"Amethyst", Crimson:"Crimson"
};
export const SCALE_ITEMS = Object.keys(SCALE_LABELS).map(k => ({ value: k, displayName: SCALE_LABELS[k] }));

export class ColorsCard extends Card {
  scaleName = new formattingSettings.ItemDropdown({
    name: "scaleName", displayName: "Color scale",
    items: SCALE_ITEMS,
    value: { value: "Viridis", displayName: "Viridis" }
  });
  diverging  = new formattingSettings.ToggleSwitch({ name: "diverging",  displayName: "Diverging (RdBu)", value: false });
  cellColor  = new formattingSettings.ColorPicker ({ name: "cellColor",  displayName: "Cell color",      value: { value: "#3b82f6" } });
  rowMaxColor= new formattingSettings.ColorPicker ({ name: "rowMaxColor",displayName: "Row-max outline", value: { value: "#fcd34d" } });
  newDotColor= new formattingSettings.ColorPicker ({ name: "newDotColor",displayName: "New dot",        value: { value: "#34d399" } });
  outlierTop = new formattingSettings.ColorPicker ({ name: "outlierTop", displayName: "Outlier top",    value: { value: "#f59e0b" } });
  outlierBot = new formattingSettings.ColorPicker ({ name: "outlierBot", displayName: "Outlier bottom", value: { value: "#f87171" } });
  name = "colors"; displayName = "Colors";
  slices = [this.scaleName, this.cellColor, this.diverging, this.rowMaxColor, this.newDotColor, this.outlierTop, this.outlierBot];
}

/** Per-measure background + text color configuration.
 *
 *  The "Apply settings to" dropdown lists every bound Cell value + Cell text field.
 *  Switching the picker loads that measure's config into the editor slices below.
 *  Each measure's background scale (and optional conditional formatting constant)
 *  + text scale are persisted as a JSON blob under
 *  `colorsByMeasure.measureSettings` (pattern: \u00a73.5 slot/indexMap).
 *
 *  Scale dropdowns include a "Conditional formatting" entry. When selected, the
 *  matching color picker below becomes visible \u2014 the FX lightning-bolt is enabled
 *  via `instanceKind: ConstantOrRule` so authors can plug in DAX rules per cell. */
// "Use global" is the default for per-measure bg scale \u2014 falls back to the Colors card.
const BG_SCALE_ITEMS = [
  { value: "", displayName: "Use global scale" },
  ...SCALE_ITEMS,
  { value: "conditional", displayName: "Conditional formatting" }
];
const TEXT_SCALE_ITEMS = [
  { value: "auto", displayName: "Auto (contrast flip)" },
  ...SCALE_ITEMS,
  { value: "conditional", displayName: "Conditional formatting" }
];

export class ColorsByMeasureCard extends Card {
  measurePicker = new formattingSettings.ItemDropdown({
    name: "measurePicker", displayName: "Apply settings to",
    items: [], value: { value: "", displayName: "" }
  });
  bgScale = new formattingSettings.ItemDropdown({
    name: "bgScale", displayName: "Background color scale",
    items: BG_SCALE_ITEMS,
    value: { value: "", displayName: "Use global scale" }
  });
  // Legacy single bg/text FX pickers \u2014 kept declared for back-compat but no longer in
  // `slices` (not added) so they don't render. The per-slot m0\u2026m5 pickers below replace
  // them. Each slot has INDEPENDENT FX state so rules set on one measure never overwrite
  // another. This is the §3.5 slot pattern applied to FX colors.
  bgColorFx = new formattingSettings.ColorPicker({
    name: "bgColorFx", displayName: "Background color",
    value: { value: "#3b82f6" },
    instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule
  });
  textScale = new formattingSettings.ItemDropdown({
    name: "textScale", displayName: "Text color scale",
    items: TEXT_SCALE_ITEMS,
    value: { value: "auto", displayName: "Auto (contrast flip)" }
  });
  textColorFx = new formattingSettings.ColorPicker({
    name: "textColorFx", displayName: "Text color",
    value: { value: "#ffffff" },
    instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule
  });

  // Per-slot FX ColorPickers \u2014 one pair (bg + text) per potential measure slot.
  // Visibility is toggled in configureColorsByMeasureCard so only the currently-selected
  // measure's pair is shown in the format pane.
  m0_bgFx = new formattingSettings.ColorPicker({ name: "m0_bgFx", displayName: "Background color", value: { value: "" }, instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule });
  m0_textFx = new formattingSettings.ColorPicker({ name: "m0_textFx", displayName: "Text color", value: { value: "" }, instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule });
  m1_bgFx = new formattingSettings.ColorPicker({ name: "m1_bgFx", displayName: "Background color", value: { value: "" }, instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule });
  m1_textFx = new formattingSettings.ColorPicker({ name: "m1_textFx", displayName: "Text color", value: { value: "" }, instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule });
  m2_bgFx = new formattingSettings.ColorPicker({ name: "m2_bgFx", displayName: "Background color", value: { value: "" }, instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule });
  m2_textFx = new formattingSettings.ColorPicker({ name: "m2_textFx", displayName: "Text color", value: { value: "" }, instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule });
  m3_bgFx = new formattingSettings.ColorPicker({ name: "m3_bgFx", displayName: "Background color", value: { value: "" }, instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule });
  m3_textFx = new formattingSettings.ColorPicker({ name: "m3_textFx", displayName: "Text color", value: { value: "" }, instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule });
  m4_bgFx = new formattingSettings.ColorPicker({ name: "m4_bgFx", displayName: "Background color", value: { value: "" }, instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule });
  m4_textFx = new formattingSettings.ColorPicker({ name: "m4_textFx", displayName: "Text color", value: { value: "" }, instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule });
  m5_bgFx = new formattingSettings.ColorPicker({ name: "m5_bgFx", displayName: "Background color", value: { value: "" }, instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule });
  m5_textFx = new formattingSettings.ColorPicker({ name: "m5_textFx", displayName: "Text color", value: { value: "" }, instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule });

  // Legacy global box width \u2014 kept declared for back-compat but no longer added to the
  // `slices` array. The per-slot m<i>_boxWidth properties below replace it.
  boxWidth = new formattingSettings.NumUpDown({
    name: "boxWidth", displayName: "Box width (px, 0 = auto)", value: 0
  });
  // Per-slot box widths \u2014 one NumUpDown per potential measure slot. Each has INDEPENDENT
  // persistence so setting width=70 for Measure 1 doesn't leak into other measures.
  m0_boxWidth = new formattingSettings.NumUpDown({ name: "m0_boxWidth", displayName: "Box width (px, 0 = auto)", value: 0 });
  m1_boxWidth = new formattingSettings.NumUpDown({ name: "m1_boxWidth", displayName: "Box width (px, 0 = auto)", value: 0 });
  m2_boxWidth = new formattingSettings.NumUpDown({ name: "m2_boxWidth", displayName: "Box width (px, 0 = auto)", value: 0 });
  m3_boxWidth = new formattingSettings.NumUpDown({ name: "m3_boxWidth", displayName: "Box width (px, 0 = auto)", value: 0 });
  m4_boxWidth = new formattingSettings.NumUpDown({ name: "m4_boxWidth", displayName: "Box width (px, 0 = auto)", value: 0 });
  m5_boxWidth = new formattingSettings.NumUpDown({ name: "m5_boxWidth", displayName: "Box width (px, 0 = auto)", value: 0 });
  // Per-measure font size for cell values. 0 = auto (width-aware cap in renderer).
  m0_fontSize = new formattingSettings.NumUpDown({ name: "m0_fontSize", displayName: "Font size (px, 0 = auto)", value: 0 });
  m1_fontSize = new formattingSettings.NumUpDown({ name: "m1_fontSize", displayName: "Font size (px, 0 = auto)", value: 0 });
  m2_fontSize = new formattingSettings.NumUpDown({ name: "m2_fontSize", displayName: "Font size (px, 0 = auto)", value: 0 });
  m3_fontSize = new formattingSettings.NumUpDown({ name: "m3_fontSize", displayName: "Font size (px, 0 = auto)", value: 0 });
  m4_fontSize = new formattingSettings.NumUpDown({ name: "m4_fontSize", displayName: "Font size (px, 0 = auto)", value: 0 });
  m5_fontSize = new formattingSettings.NumUpDown({ name: "m5_fontSize", displayName: "Font size (px, 0 = auto)", value: 0 });
  // Note: the "measureSettings" property is declared in capabilities.json and persisted
  // directly via host.persistProperties \u2014 not bound to a slice here, so it stays invisible
  // in the format pane and doesn't interfere with slice binding.
  name = "colorsByMeasure"; displayName = "Per Measure Settings";
  slices = [
    this.measurePicker, this.bgScale,
    this.m0_bgFx, this.m1_bgFx, this.m2_bgFx, this.m3_bgFx, this.m4_bgFx, this.m5_bgFx,
    this.textScale,
    this.m0_textFx, this.m1_textFx, this.m2_textFx, this.m3_textFx, this.m4_textFx, this.m5_textFx,
    this.m0_boxWidth, this.m1_boxWidth, this.m2_boxWidth, this.m3_boxWidth, this.m4_boxWidth, this.m5_boxWidth,
    this.m0_fontSize, this.m1_fontSize, this.m2_fontSize, this.m3_fontSize, this.m4_fontSize, this.m5_fontSize
  ];

  /** Helper: typed access to m<i>_bgFx / m<i>_textFx / m<i>_boxWidth / m<i>_fontSize by index. */
  public bgFxSlot(i: number): formattingSettings.ColorPicker | undefined {
    return [this.m0_bgFx, this.m1_bgFx, this.m2_bgFx, this.m3_bgFx, this.m4_bgFx, this.m5_bgFx][i];
  }
  public textFxSlot(i: number): formattingSettings.ColorPicker | undefined {
    return [this.m0_textFx, this.m1_textFx, this.m2_textFx, this.m3_textFx, this.m4_textFx, this.m5_textFx][i];
  }
  public boxWidthSlot(i: number): formattingSettings.NumUpDown | undefined {
    return [this.m0_boxWidth, this.m1_boxWidth, this.m2_boxWidth, this.m3_boxWidth, this.m4_boxWidth, this.m5_boxWidth][i];
  }
  public fontSizeSlot(i: number): formattingSettings.NumUpDown | undefined {
    return [this.m0_fontSize, this.m1_fontSize, this.m2_fontSize, this.m3_fontSize, this.m4_fontSize, this.m5_fontSize][i];
  }
}

export class FeaturesCard extends Card {
  showHeader     = new formattingSettings.ToggleSwitch({ name: "showHeader",     displayName: "Header (toolbar)", description: "Off hides the whole top bar (controls, search, export, alerts button) so only the matrix shows.", value: true });
  showRowLabels  = new formattingSettings.ToggleSwitch({ name: "showRowLabels",  displayName: "Row labels",     value: true });
  showColLabels  = new formattingSettings.ToggleSwitch({ name: "showColLabels",  displayName: "Column labels",  value: true });
  showValueHeaders = new formattingSettings.ToggleSwitch({ name: "showValueHeaders", displayName: "Value headers", description: "With 2+ values in Split layout: one label per value box, next to the column labels.", value: false });
  colHeaderPos = new formattingSettings.ItemDropdown({
    name: "colHeaderPos", displayName: "Column header position",
    description: "Render the column header row at the top or bottom of the grid.",
    items: [
      { value: "top",    displayName: "Top" },
      { value: "bottom", displayName: "Bottom" }
    ],
    value: { value: "bottom", displayName: "Bottom" }
  });
  // Freeze-row / Freeze-col toggles removed: frozen panes are now structural
  // (4-region CSS-grid). `showRowLabels` and `showColLabels` still govern visibility.
  showLabels     = new formattingSettings.ToggleSwitch({ name: "showLabels",     displayName: "Cell value",     value: true });
  showTotals     = new formattingSettings.ToggleSwitch({ name: "showTotals",     displayName: "Row/Col totals", value: false });
  showOutliers   = new formattingSettings.ToggleSwitch({ name: "showOutliers",   displayName: "Outlier markers",value: false });
  showRowMax     = new formattingSettings.ToggleSwitch({ name: "showRowMax",     displayName: "Row-max outline",value: false });
  showNewBadge   = new formattingSettings.ToggleSwitch({ name: "showNewBadge",   displayName: "New dot",        value: false });
  showAlertPanel = new formattingSettings.ToggleSwitch({ name: "showAlertPanel", displayName: "Alerts side panel", value: true });
  showSearch     = new formattingSettings.ToggleSwitch({ name: "showSearch",     displayName: "Search bar",     value: true });
  pivot          = new formattingSettings.ToggleSwitch({ name: "pivot",          displayName: "Pivot rows\u2194cols", value: false });
  labelDensity = new formattingSettings.NumUpDown({
    name: "labelDensity", displayName: "Cell value density (0-100)",
    description: "Share of regular cells that show their value. Severity, new, and outlier cells always show.",
    value: 100
  });
  name = "features"; displayName = "Features (defaults)";
  slices = [
    this.showHeader,
    this.showRowLabels,
    this.showColLabels, this.colHeaderPos, this.showValueHeaders,
    this.showLabels, this.labelDensity,
    this.showTotals, this.showOutliers, this.showRowMax, this.showNewBadge,
    this.showAlertPanel, this.showSearch, this.pivot
  ];
}

// Slot-based severity card (global KB \u00a73.5)
export class SeveritySlot {
  color: formattingSettings.ColorPicker;
  anim : formattingSettings.ItemDropdown;
  speed: formattingSettings.NumUpDown;
  rand : formattingSettings.NumUpDown;
  constructor(i: number, _defaultColor: string){
    // Color default is EMPTY STRING ("") \u2014 sentinel for "user hasn't picked a color".
    // When empty, per-measure FX / scale color takes over (renderer's `plan.background
    // || baseBg` falls through). Only when the user explicitly picks a color does this
    // slot's color override per-measure coloring \u2014 that's when severity wins.
    this.color = new formattingSettings.ColorPicker({ name: `s${i}_color`, displayName: `Slot ${i} color`, value: { value: "" } });
    this.anim  = new formattingSettings.ItemDropdown({ name: `s${i}_anim`, displayName: `Slot ${i} animation`,
      items: ANIM_ITEMS, value: ANIM_ITEMS[0] });
    this.speed = new formattingSettings.NumUpDown({ name: `s${i}_speed`, displayName: `Slot ${i} speed (0-100)`, value: 50 });
    this.rand  = new formattingSettings.NumUpDown({ name: `s${i}_rand`,  displayName: `Slot ${i} randomness (0-100)`, value: 0 });
  }
}

export class SeverityCard extends Card {
  indexMap = new formattingSettings.ReadOnlyText({ name: "indexMap", displayName: "(internal) slot map", value: "" });
  slots: SeveritySlot[] = [];
  name = "severityCard"; displayName = "Alerts";
  slices: formattingSettings.Slice[] = [];

  constructor(){
    super();
    const palette = [
      "#ef4444","#f59e0b","#eab308","#22c55e","#06b6d4",
      "#3b82f6","#8b5cf6","#ec4899","#f97316","#14b8a6",
      "#84cc16","#a855f7","#0ea5e9","#d946ef","#10b981",
      "#f43f5e","#6366f1","#fb7185","#60a5fa","#94a3b8"
    ];
    for(let i=0;i<20;i++) this.slots.push(new SeveritySlot(i, palette[i]));
    // Include ALL slots in slices so populate loads persisted values; visibility toggled later
    this.slots.forEach(s => {
      (s.color as any).visible = false;
      (s.anim  as any).visible = false;
      (s.speed as any).visible = false;
      (s.rand  as any).visible = false;
      this.slices.push(s.color, s.anim, s.speed, s.rand);
    });
  }

  /** Show only slots that map to observed severity values, using the persisted indexMap so
   *  format-pane controls target the SAME slot that rendering reads. */
  configureForSeverities(assignments: { name: string; slotIdx: number }[]): void {
    this.slots.forEach(s => {
      (s.color as any).visible = false;
      (s.anim  as any).visible = false;
      (s.speed as any).visible = false;
      (s.rand  as any).visible = false;
    });
    assignments.forEach(({ name, slotIdx }) => {
      const s = this.slots[slotIdx];
      if(!s) return;
      s.color.displayName = `${name} \u2014 color`;
      s.anim.displayName  = `${name} \u2014 animation`;
      s.speed.displayName = `${name} \u2014 speed`;
      s.rand.displayName  = `${name} \u2014 randomness`;
      (s.color as any).visible = true;
      (s.anim  as any).visible = true;
      (s.speed as any).visible = true;
      (s.rand  as any).visible = true;
    });
  }
}

export class ScalingCard extends Card {
  // "View" switcher \u2014 drives which group of slices is visible below.
  //   "body"    \u2192 shows the 5 body scale slices
  //   "toolbar" \u2192 shows the 5 toolbar scale slices
  // Read DIRECTLY from metadata.objects in visual.ts (text-typed ItemDropdown binding
  // gap, CLAUDE.md \u00a711.0c) \u2014 don't trust `view.value` after populateFormattingSettingsModel.
  view = new formattingSettings.ItemDropdown({
    name: "view", displayName: "View",
    description: "Switches the settings below between body scale and toolbar scale.",
    items: [
      { value: "body",    displayName: "Body" },
      { value: "toolbar", displayName: "Toolbar" }
    ],
    value: { value: "body", displayName: "Body" }
  });

  // Body scale slices (existing \u2014 unchanged names for back-compat with saved reports)
  scaleMode = new formattingSettings.ItemDropdown({
    name: "scaleMode", displayName: "Scale Mode",
    items: [
      { value: "auto",  displayName: "Auto" },
      { value: "fixed", displayName: "Fixed" }
    ],
    value: { value: "auto", displayName: "Auto" }
  });
  referenceSize = new formattingSettings.NumUpDown({
    name: "referenceSize", displayName: "Reference Size (px)",
    description: "Container size where scale = 1.0",
    value: 1200
  });
  fixedScale = new formattingSettings.NumUpDown({ name: "fixedScale", displayName: "Fixed Scale", value: 1 });
  minScale   = new formattingSettings.NumUpDown({ name: "minScale",   displayName: "Min Scale",   value: 0.3 });
  maxScale   = new formattingSettings.NumUpDown({ name: "maxScale",   displayName: "Max Scale",   value: 5.0 });

  // Toolbar scale slices (new). Default toolbarScaleMode = "sync" \u2192 toolbar inherits the
  // body's computed scale, so existing reports see no behavioural change on upgrade.
  toolbarScaleMode = new formattingSettings.ItemDropdown({
    name: "toolbarScaleMode", displayName: "Scale Mode",
    description: "Sync = toolbar follows body scale. Auto = independent, container-relative. Fixed = explicit multiplier.",
    items: [
      { value: "sync",  displayName: "Sync with body" },
      { value: "auto",  displayName: "Auto" },
      { value: "fixed", displayName: "Fixed" }
    ],
    value: { value: "sync", displayName: "Sync with body" }
  });
  toolbarReferenceSize = new formattingSettings.NumUpDown({
    name: "toolbarReferenceSize", displayName: "Reference Size (px)",
    description: "Container size where toolbar scale = 1.0 (Auto mode only)",
    value: 1200
  });
  toolbarFixedScale = new formattingSettings.NumUpDown({ name: "toolbarFixedScale", displayName: "Fixed Scale", value: 1 });
  toolbarMinScale   = new formattingSettings.NumUpDown({ name: "toolbarMinScale",   displayName: "Min Scale",   value: 0.3 });
  toolbarMaxScale   = new formattingSettings.NumUpDown({ name: "toolbarMaxScale",   displayName: "Max Scale",   value: 5.0 });

  name = "scaling"; displayName = "Scaling";
  slices = [
    this.view,
    this.scaleMode, this.referenceSize, this.fixedScale, this.minScale, this.maxScale,
    this.toolbarScaleMode, this.toolbarReferenceSize, this.toolbarFixedScale, this.toolbarMinScale, this.toolbarMaxScale
  ];
}

/** Binding fields \u2014 picks which bound NUMERIC Values-role measure drives each feature.
 *  Items are rebuilt in visual.ts update() from the parsed data's numeric measures.
 *  Default for every dropdown is the first numeric/date measure (primaryNumericIdx). */
export class BindingFieldsCard extends Card {
  rowTotalMeasure = new formattingSettings.ItemDropdown({
    name: "rowTotalMeasure", displayName: "Row total measure",
    items: [], value: { value: "", displayName: "" }
  });
  outlierMeasure = new formattingSettings.ItemDropdown({
    name: "outlierMeasure", displayName: "Outlier measure",
    items: [], value: { value: "", displayName: "" }
  });
  rowMaxMeasure = new formattingSettings.ItemDropdown({
    name: "rowMaxMeasure", displayName: "Row-max measure",
    items: [], value: { value: "", displayName: "" }
  });
  compareMeasure = new formattingSettings.ItemDropdown({
    name: "compareMeasure", displayName: "Compare delta measure",
    items: [], value: { value: "", displayName: "" }
  });
  glowMeasure = new formattingSettings.ItemDropdown({
    name: "glowMeasure", displayName: "Animation glow measure",
    items: [], value: { value: "", displayName: "" }
  });
  name = "bindingFields"; displayName = "Binding fields";
  slices = [this.rowTotalMeasure, this.outlierMeasure, this.rowMaxMeasure, this.compareMeasure, this.glowMeasure];
}

/** Filter behavior card \u2014 controls how clicking a cell cross-filters other visuals
 *  when `filterTargets` is bound. `mode` is text-typed (read directly from metadata
 *  per \u00a711.0c). Include toggles are applied positionally to Values slots (m0..m5). */
export class FilterBehaviorCard extends Card {
  mode = new formattingSettings.ItemDropdown({
    name: "mode", displayName: "Scope when clicking cell",
    description: "Independent = each sub-box filters only its own target column. Dependent (AND) = any click filters by ALL enabled targets ANDed.",
    items: [
      { value: "independent",  displayName: "Independent (per-measure)" },
      { value: "dependentAnd", displayName: "Dependent \u2014 AND all enabled" }
    ],
    value: { value: "dependentAnd", displayName: "Dependent \u2014 AND all enabled" }
  });
  m0_includeInFilter = new formattingSettings.ToggleSwitch({ name: "m0_includeInFilter", displayName: "Include M1 in filter", value: true });
  m1_includeInFilter = new formattingSettings.ToggleSwitch({ name: "m1_includeInFilter", displayName: "Include M2 in filter", value: true });
  m2_includeInFilter = new formattingSettings.ToggleSwitch({ name: "m2_includeInFilter", displayName: "Include M3 in filter", value: true });
  m3_includeInFilter = new formattingSettings.ToggleSwitch({ name: "m3_includeInFilter", displayName: "Include M4 in filter", value: true });
  m4_includeInFilter = new formattingSettings.ToggleSwitch({ name: "m4_includeInFilter", displayName: "Include M5 in filter", value: true });
  m5_includeInFilter = new formattingSettings.ToggleSwitch({ name: "m5_includeInFilter", displayName: "Include M6 in filter", value: true });

  name = "filterBehavior"; displayName = "Filter behavior";
  slices = [
    this.mode,
    this.m0_includeInFilter, this.m1_includeInFilter, this.m2_includeInFilter,
    this.m3_includeInFilter, this.m4_includeInFilter, this.m5_includeInFilter
  ];

  /** Accessor for slot index \u2014 used by visual.ts to rename + show/hide per-measure toggles. */
  includeSlot(i: number): formattingSettings.ToggleSwitch { return (this as any)[`m${i}_includeInFilter`]; }
}

/** Typography card \u2014 row-label + column-label font size / colour + background.
 *  Values flow through CSS variables on the grid-wrap (applyCssVars), so changes
 *  reflect live without a render rebuild. Defaults preserve the prior look. */
export class TypographyCard extends Card {
  // Row labels
  rowLabelFontSize   = new formattingSettings.NumUpDown({ name: "rowLabelFontSize",   displayName: "Row label font size (px)",        value: 13 });
  rowLabelFontColor  = new formattingSettings.ColorPicker({ name: "rowLabelFontColor",  displayName: "Row label font color",    value: { value: "" } });
  rowLabelBgColor    = new formattingSettings.ColorPicker({ name: "rowLabelBgColor",    displayName: "Row label background",     value: { value: "" } });
  // Column labels
  colLabelFontSize   = new formattingSettings.NumUpDown({ name: "colLabelFontSize",   displayName: "Column label font size (px)",     value: 11 });
  colLabelFontColor  = new formattingSettings.ColorPicker({ name: "colLabelFontColor",  displayName: "Column label font color", value: { value: "" } });
  colLabelBgColor    = new formattingSettings.ColorPicker({ name: "colLabelBgColor",    displayName: "Column label background",  value: { value: "" } });
  // Value headers (empty colour = same as column labels)
  valueHeaderFontSize  = new formattingSettings.NumUpDown({ name: "valueHeaderFontSize",  displayName: "Value header font size (px)", value: 11 });
  valueHeaderFontColor = new formattingSettings.ColorPicker({ name: "valueHeaderFontColor", displayName: "Value header font color", value: { value: "" } });
  valueHeaderBgColor   = new formattingSettings.ColorPicker({ name: "valueHeaderBgColor",   displayName: "Value header background",  value: { value: "" } });
  valueHeaderWrap      = new formattingSettings.ToggleSwitch({ name: "valueHeaderWrap",     displayName: "Wrap value headers (2 lines)", value: true });
  name = "typography"; displayName = "Typography";
  slices = [
    this.rowLabelFontSize, this.rowLabelFontColor, this.rowLabelBgColor,
    this.colLabelFontSize, this.colLabelFontColor, this.colLabelBgColor,
    this.valueHeaderFontSize, this.valueHeaderFontColor, this.valueHeaderBgColor, this.valueHeaderWrap
  ];
}

/** Export buttons in the toolbar. Shown only once Power BI has reported its download status. */
export class ExportCard extends Card {
  show  = new formattingSettings.ToggleSwitch({ name: "show",  displayName: "Show export buttons", value: true });
  excel = new formattingSettings.ToggleSwitch({ name: "excel", displayName: "Excel", value: true });
  pdf   = new formattingSettings.ToggleSwitch({ name: "pdf",   displayName: "PDF",   value: true });
  name = "exportOptions"; displayName = "Export";
  slices = [this.show, this.excel, this.pdf];
}

export class HeatmapModel extends Model {
  general          = new GeneralCard();
  grid             = new GridCard();
  typography       = new TypographyCard();
  colors           = new ColorsCard();
  colorsByMeasure  = new ColorsByMeasureCard();
  bindingFields    = new BindingFieldsCard();
  filterBehavior   = new FilterBehaviorCard();
  features         = new FeaturesCard();
  severity         = new SeverityCard();
  scaling          = new ScalingCard();
  exportOptions    = new ExportCard();
  cards: any[] = [this.general, this.grid, this.typography, this.colors, this.colorsByMeasure, this.bindingFields, this.filterBehavior, this.features, this.severity, this.scaling, this.exportOptions];
}
