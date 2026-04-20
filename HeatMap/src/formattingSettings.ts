import powerbi from "powerbi-visuals-api";
import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";
import Card = formattingSettings.SimpleCard;
import Model = formattingSettings.Model;

const ANIM_ITEMS = [
  { value: "none",       displayName: "None" },
  { value: "blink",      displayName: "Blink" },
  { value: "pulse",      displayName: "Pulse" },
  { value: "bounce",     displayName: "Bounce" },
  { value: "shake",      displayName: "Shake" },
  { value: "spin",       displayName: "Spin" },
  { value: "breathe",    displayName: "Breathe" },
  { value: "colorshift", displayName: "Color shift" },
  { value: "wobble",     displayName: "Wobble" },
  { value: "siren",      displayName: "Siren" },
  { value: "radar",      displayName: "Radar sweep" },
  { value: "ripple",     displayName: "Ripple" },
  { value: "strobe",     displayName: "Strobe" },
  { value: "heartbeat",  displayName: "Heartbeat" },
  { value: "flicker",    displayName: "Flicker" },
  { value: "scanner",    displayName: "Scanner" },
  { value: "stripes",    displayName: "Warning stripes" },
  { value: "corner",     displayName: "Corner chase" },
  { value: "alertCrit",  displayName: "Pulse + beacon" },
  { value: "alertWarn",  displayName: "Amber Pulse" }
];

export class GeneralCard extends Card {
  themeMode = new formattingSettings.ItemDropdown({
    name: "themeMode", displayName: "Theme",
    items: [
      { value: "auto",  displayName: "Auto (follow report)" },
      { value: "dark",  displayName: "Dark" },
      { value: "light", displayName: "Light" }
    ],
    value: { value: "auto", displayName: "Auto (follow report)" }
  });
  defaultAnimation = new formattingSettings.ItemDropdown({
    name: "defaultAnimation", displayName: "Default animation",
    description: "Applied to every cell. Per-cell Animation style field and severity presets override this.",
    items: [
      { value: "none",       displayName: "None" },
      { value: "shimmer",    displayName: "Ambient shimmer" },
      { value: "blink",      displayName: "Blink" },
      { value: "pulse",      displayName: "Pulse" },
      { value: "bounce",     displayName: "Bounce" },
      { value: "shake",      displayName: "Shake" },
      { value: "spin",       displayName: "Spin" },
      { value: "breathe",    displayName: "Breathe" },
      { value: "colorshift", displayName: "Color shift" },
      { value: "wobble",     displayName: "Wobble" },
      { value: "siren",      displayName: "Siren" },
      { value: "radar",      displayName: "Radar sweep" },
      { value: "ripple",     displayName: "Ripple" },
      { value: "strobe",     displayName: "Strobe" },
      { value: "heartbeat",  displayName: "Heartbeat" },
      { value: "flicker",    displayName: "Flicker" },
      { value: "scanner",    displayName: "Scanner" },
      { value: "stripes",    displayName: "Warning stripes" },
      { value: "corner",     displayName: "Corner chase" },
      { value: "alertCrit",  displayName: "Pulse + beacon" },
      { value: "alertWarn",  displayName: "Amber Pulse" }
    ],
    value: { value: "shimmer", displayName: "Ambient shimmer" }
  });
  shimmerIntensity       = new formattingSettings.NumUpDown({ name: "shimmerIntensity",       displayName: "Shimmer intensity (0-100)", value: 30 });
  defaultAnimationSpeed  = new formattingSettings.NumUpDown({ name: "defaultAnimationSpeed",  displayName: "Default speed (0-100)",     value: 50 });
  animationRandomness    = new formattingSettings.NumUpDown({
    name: "animationRandomness", displayName: "Animation randomness (0-100)",
    description: "Per-cell timing offset. 0 = all cells in sync. 100 = each cell starts at a random point in the cycle (like ambient shimmer).",
    value: 30
  });
  maxAnimatedCells       = new formattingSettings.NumUpDown({ name: "maxAnimatedCells",       displayName: "Max animated cells",        value: 500 });
  name = "general"; displayName = "General";
  slices = [this.themeMode, this.defaultAnimation, this.shimmerIntensity, this.defaultAnimationSpeed, this.animationRandomness, this.maxAnimatedCells];
}

export class GridCard extends Card {
  cellRadius    = new formattingSettings.NumUpDown({ name: "cellRadius",    displayName: "Cell radius (px)", value: 10 });
  cellGap       = new formattingSettings.NumUpDown({ name: "cellGap",       displayName: "Cell gap (px)",    value: 4 });
  cellHeightMax = new formattingSettings.NumUpDown({ name: "cellHeightMax", displayName: "Max cell height (0 = dynamic)", value: 0 });
  rowLabelWidth = new formattingSettings.NumUpDown({ name: "rowLabelWidth", displayName: "Row label width",  value: 192 });
  totalColWidth = new formattingSettings.NumUpDown({ name: "totalColWidth", displayName: "Total col width (0 = dynamic)", value: 0 });
  name = "grid"; displayName = "Grid";
  slices = [this.cellRadius, this.cellGap, this.cellHeightMax, this.rowLabelWidth, this.totalColWidth];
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
const SCALE_ITEMS = Object.keys(SCALE_LABELS).map(k => ({ value: k, displayName: SCALE_LABELS[k] }));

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

export class FeaturesCard extends Card {
  showRowLabels  = new formattingSettings.ToggleSwitch({ name: "showRowLabels",  displayName: "Row labels",     value: true });
  showColLabels  = new formattingSettings.ToggleSwitch({ name: "showColLabels",  displayName: "Column labels",  value: true });
  showLabels     = new formattingSettings.ToggleSwitch({ name: "showLabels",     displayName: "Cell value",     value: true });
  showCellText   = new formattingSettings.ToggleSwitch({ name: "showCellText",   displayName: "Cell text",      value: true });
  cellTextDensity= new formattingSettings.NumUpDown({   name: "cellTextDensity", displayName: "Cell text density (0-100)", value: 100 });
  showTotals     = new formattingSettings.ToggleSwitch({ name: "showTotals",     displayName: "Row/Col totals", value: true });
  showOutliers   = new formattingSettings.ToggleSwitch({ name: "showOutliers",   displayName: "Outlier markers",value: true });
  showRowMax     = new formattingSettings.ToggleSwitch({ name: "showRowMax",     displayName: "Row-max outline",value: true });
  showNewBadge   = new formattingSettings.ToggleSwitch({ name: "showNewBadge",   displayName: "New dot",        value: true });
  showAlertPanel = new formattingSettings.ToggleSwitch({ name: "showAlertPanel", displayName: "Alerts side panel", value: true });
  showSearch     = new formattingSettings.ToggleSwitch({ name: "showSearch",     displayName: "Search bar",     value: true });
  compare        = new formattingSettings.ToggleSwitch({ name: "compare",        displayName: "Compare mode (delta)", value: false });
  pivot          = new formattingSettings.ToggleSwitch({ name: "pivot",          displayName: "Pivot rows\u2194cols", value: false });
  labelDensity = new formattingSettings.NumUpDown({
    name: "labelDensity", displayName: "Cell value density (0-100)",
    description: "Share of regular cells that show their value. Severity, new, and outlier cells always show.",
    value: 100
  });
  name = "features"; displayName = "Features (defaults)";
  slices = [this.showRowLabels, this.showColLabels, this.showLabels, this.labelDensity, this.showCellText, this.cellTextDensity, this.showTotals, this.showOutliers, this.showRowMax, this.showNewBadge, this.showAlertPanel, this.showSearch, this.compare, this.pivot];
}

// Slot-based severity card (global KB \u00a73.5)
export class SeveritySlot {
  color: formattingSettings.ColorPicker;
  anim : formattingSettings.ItemDropdown;
  speed: formattingSettings.NumUpDown;
  rand : formattingSettings.NumUpDown;
  constructor(i: number, defaultColor: string){
    this.color = new formattingSettings.ColorPicker({ name: `s${i}_color`, displayName: `Slot ${i} color`, value: { value: defaultColor } });
    this.anim  = new formattingSettings.ItemDropdown({ name: `s${i}_anim`, displayName: `Slot ${i} animation`,
      items: ANIM_ITEMS, value: ANIM_ITEMS[0] });
    this.speed = new formattingSettings.NumUpDown({ name: `s${i}_speed`, displayName: `Slot ${i} speed (0-100)`, value: 50 });
    this.rand  = new formattingSettings.NumUpDown({ name: `s${i}_rand`,  displayName: `Slot ${i} randomness (0-100)`, value: 0 });
  }
}

export class SeverityCard extends Card {
  indexMap = new formattingSettings.ReadOnlyText({ name: "indexMap", displayName: "(internal) slot map", value: "" });
  slots: SeveritySlot[] = [];
  name = "severityCard"; displayName = "Severity";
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
  name = "scaling"; displayName = "Scaling";
  slices = [this.scaleMode, this.referenceSize, this.fixedScale, this.minScale, this.maxScale];
}

export class HeatmapModel extends Model {
  general  = new GeneralCard();
  grid     = new GridCard();
  colors   = new ColorsCard();
  features = new FeaturesCard();
  severity = new SeverityCard();
  scaling  = new ScalingCard();
  cards: any[] = [this.general, this.grid, this.colors, this.features, this.severity, this.scaling];
}
