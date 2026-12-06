/* Format pane. Card / property names must match capabilities.json (checked by the tests). */

import powerbi from "powerbi-visuals-api";
import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";
import { ENUMS } from "./enums";

import Card = formattingSettings.SimpleCard;
import Model = formattingSettings.Model;

export type Shape = "donut" | "bar" | "waffle";

function toggle(name: string, displayName: string, value: boolean): formattingSettings.ToggleSwitch {
    return new formattingSettings.ToggleSwitch({ name, displayName, value });
}
function slider(name: string, displayName: string, value: number, min: number, max: number): formattingSettings.Slider {
    return new formattingSettings.Slider({
        name, displayName, value,
        options: {
            minValue: { type: powerbi.visuals.ValidatorType.Min, value: min },
            maxValue: { type: powerbi.visuals.ValidatorType.Max, value: max }
        }
    });
}
function num(name: string, displayName: string, value: number, min: number, max: number, description = ""): formattingSettings.NumUpDown {
    return new formattingSettings.NumUpDown({
        name, displayName, value, description,
        options: {
            minValue: { type: powerbi.visuals.ValidatorType.Min, value: min },
            maxValue: { type: powerbi.visuals.ValidatorType.Max, value: max }
        }
    });
}
function text(name: string, displayName: string, value: string, placeholder = ""): formattingSettings.TextInput {
    return new formattingSettings.TextInput({ name, displayName, value, placeholder });
}
function color(name: string, displayName: string, description = ""): formattingSettings.ColorPicker {
    return new formattingSettings.ColorPicker({ name, displayName, description, value: { value: "" } });
}
function dropdown(card: string, name: string, displayName: string, value: string): formattingSettings.ItemDropdown {
    const items = ENUMS[`${card}.${name}`];
    return new formattingSettings.ItemDropdown({ name, displayName, items, value: items.find(i => i.value === value) ?? items[0] });
}

/** ItemDropdown holds the whole enum member; read the value through this. */
export function dd(slice: formattingSettings.ItemDropdown): string {
    const v = <powerbi.IEnumMember>slice?.value;
    return v?.value == null ? "" : String(v.value);
}

class ThemeCard extends Card {
    mode = dropdown("theme", "mode", "Mode", "transparent");
    name = "theme"; displayName = "Theme";
    slices = [this.mode];
}

class ChartCard extends Card {
    chartType = dropdown("chart", "chartType", "Chart type", "donut");
    barOrientation = dropdown("chart", "barOrientation", "Orientation", "horizontal");
    chartSize = num("chartSize", "Chart size %", 0, 0, 90, "Share of the visual the chart takes; the legend gets the rest. 0 = auto.");
    donutThickness = slider("donutThickness", "Thickness", 46, 8, 160);
    barThickness = slider("barThickness", "Thickness", 44, 8, 120);
    donutCornerRadius = slider("donutCornerRadius", "Corner radius", 8, 0, 60);
    barCornerRadius = slider("barCornerRadius", "Corner radius", 10, 0, 60);
    gap = slider("gap", "Gap", 4, 0, 24);
    donutAlignment = dropdown("chart", "donutAlignment", "Alignment", "middle");
    barAlignment = dropdown("chart", "barAlignment", "Alignment", "start");
    waffleAlignment = dropdown("chart", "waffleAlignment", "Alignment", "middle");
    insideLabels = toggle("insideLabels", "Inside labels", true);
    singleColor = color("singleColor", "Color (no legend)", "Empty = the report theme's first colour.");
    trackColor = color("trackColor", "Track color", "Empty = follows Mode.");
    name = "chart"; displayName = "Chart";
    slices = [this.chartType, this.barOrientation, this.chartSize, this.donutThickness, this.barThickness, this.donutCornerRadius, this.barCornerRadius, this.gap,
        this.donutAlignment, this.barAlignment, this.waffleAlignment, this.insideLabels, this.singleColor, this.trackColor];
}

class DataPointCard extends Card {
    name = "dataPoint"; displayName = "Colors";
    slices: formattingSettings.Slice[] = [];
}

class IndicatorCard extends Card {
    show = toggle("show", "Show", true);
    valueMode = dropdown("indicator", "valueMode", "Value", "total");
    label = text("label", "Label", "", "Total {value field}");
    showChange = toggle("showChange", "Show change", true);
    changeSuffix = text("changeSuffix", "Change suffix", "vs PY");
    valueFontSize = slider("valueFontSize", "Value text size", 52, 16, 120);
    labelFontSize = slider("labelFontSize", "Label text size", 15, 10, 32);
    changeFontSize = slider("changeFontSize", "Change text size", 15, 10, 32);
    name = "indicator"; displayName = "Indicator";
    slices = [this.show, this.valueMode, this.label, this.showChange, this.changeSuffix, this.valueFontSize, this.labelFontSize, this.changeFontSize];
}

class LegendTableCard extends Card {
    show = toggle("show", "Show", true);
    position = dropdown("legendTable", "position", "Position", "bottom");
    donutAlignment = dropdown("legendTable", "donutAlignment", "Alignment", "middle");
    barAlignment = dropdown("legendTable", "barAlignment", "Alignment", "start");
    waffleAlignment = dropdown("legendTable", "waffleAlignment", "Alignment", "middle");
    donutWidth = slider("donutWidth", "Width %", 60, 20, 100);
    barWidth = slider("barWidth", "Width %", 100, 20, 100);
    waffleWidth = slider("waffleWidth", "Width %", 60, 20, 100);
    valueMode = dropdown("legendTable", "valueMode", "Value", "column");
    shareBar = toggle("shareBar", "Share bar (% of total)", true);
    showPercent = toggle("showPercent", "Show %", true);
    showHeaders = toggle("showHeaders", "Column headers", true);
    showTotal = toggle("showTotal", "Total row", true);
    nameHeader = text("nameHeader", "Name header", "", "Legend field name");
    valueHeader = text("valueHeader", "Value header", "", "Value field name");
    sort = dropdown("legendTable", "sort", "Sort", "valueDesc");
    maxItems = num("maxItems", "Max items", 30, 0, 1000, "Largest items kept. 0 = all (up to 1000).");
    headerFontSize = slider("headerFontSize", "Header text size", 12, 9, 24);
    nameFontSize = slider("nameFontSize", "Name text size", 17, 11, 36);
    percentFontSize = slider("percentFontSize", "% text size", 15, 10, 32);
    valueFontSize = slider("valueFontSize", "Value text size", 18, 11, 44);
    name = "legendTable"; displayName = "Legend (table)";
    slices = [this.show, this.position, this.donutAlignment, this.barAlignment, this.waffleAlignment, this.donutWidth, this.barWidth,
        this.waffleWidth, this.valueMode, this.shareBar, this.showPercent, this.showHeaders, this.showTotal, this.nameHeader,
        this.valueHeader, this.sort, this.maxItems, this.headerFontSize, this.nameFontSize, this.percentFontSize, this.valueFontSize];
}

class BarLabelsCard extends Card {
    insideFontSize = slider("insideFontSize", "Inside label text size", 15, 10, 32);
    showScale = toggle("showScale", "Show scale", true);
    scaleFontSize = slider("scaleFontSize", "Scale text size", 13, 10, 28);
    name = "barLabels"; displayName = "Bar labels";
    slices = [this.insideFontSize, this.showScale, this.scaleFontSize];
}

class WaffleCard extends Card {
    columns = slider("columns", "Columns", 10, 5, 20);
    rows = slider("rows", "Rows", 10, 5, 20);
    cellGap = slider("cellGap", "Cell gap", 6, 0, 16);
    cellRadius = slider("cellRadius", "Cell radius %", 6, 0, 50);
    fillDirection = dropdown("waffle", "fillDirection", "Fill direction", "rows");
    startCorner = dropdown("waffle", "startCorner", "Start corner", "topLeft");
    emptyCells = toggle("emptyCells", "Show empty cells", true);
    cellCaption = toggle("cellCaption", "Cell caption", true);
    captionFontSize = slider("captionFontSize", "Caption text size", 13, 9, 24);
    name = "waffle"; displayName = "Waffle";
    slices = [this.columns, this.rows, this.cellGap, this.cellRadius, this.fillDirection, this.startCorner, this.emptyCells,
        this.cellCaption, this.captionFontSize];
}

class InteractionCard extends Card {
    dimOpacity = slider("dimOpacity", "Dim opacity %", 28, 10, 60);
    hoverLift = toggle("hoverLift", "Hover lift", true);
    name = "interaction"; displayName = "Interaction";
    slices = [this.dimOpacity, this.hoverLift];
}

export class VisualSettings extends Model {
    theme = new ThemeCard();
    chart = new ChartCard();
    dataPoint = new DataPointCard();
    indicator = new IndicatorCard();
    legendTable = new LegendTableCard();
    barLabels = new BarLabelsCard();
    waffle = new WaffleCard();
    interaction = new InteractionCard();
    cards = [this.theme, this.chart, this.dataPoint, this.indicator, this.legendTable, this.barLabels, this.waffle, this.interaction];

    get shape(): Shape { return <Shape>dd(this.chart.chartType); }
    /** The active shape's copy of a per-shape setting. */
    thickness(): number { return this.shape === "bar" ? this.chart.barThickness.value : this.chart.donutThickness.value; }
    cornerRadius(): number { return this.shape === "bar" ? this.chart.barCornerRadius.value : this.chart.donutCornerRadius.value; }
    chartAlign(): string { return dd(this.chart[`${this.shape}Alignment`]); }
    legendAlign(): string { return dd(this.legendTable[`${this.shape}Alignment`]); }
    legendWidth(): number { return this.legendTable[`${this.shape}Width`].value; }
}

/** Report-theme wildcards and old reports can send any value: reset out-of-list dropdowns, clamp numbers (parent §3.9). */
export function sanitizeSettings(m: VisualSettings): VisualSettings {
    const defaults = new Map<string, formattingSettings.Slice>();
    for (const card of new VisualSettings().cards) for (const s of (<Card>card).slices ?? []) defaults.set(`${card.name}.${s.name}`, s);
    for (const card of m.cards) {
        for (const slice of (<Card>card).slices ?? []) {
            const fallback = defaults.get(`${card.name}.${slice.name}`);
            if (slice instanceof formattingSettings.ItemDropdown && fallback instanceof formattingSettings.ItemDropdown) {
                if (!slice.items.some(i => i.value === (<powerbi.IEnumMember>slice.value)?.value)) slice.value = fallback.value;
            } else if (slice instanceof formattingSettings.NumUpDown && fallback instanceof formattingSettings.NumUpDown) {
                const v = Number(slice.value);
                const min = Number(slice.options?.minValue?.value), max = Number(slice.options?.maxValue?.value);
                slice.value = Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback.value;
            } else if (slice instanceof formattingSettings.ToggleSwitch && fallback instanceof formattingSettings.ToggleSwitch) {
                if (typeof slice.value !== "boolean") slice.value = fallback.value;
            }
        }
    }
    return m;
}

/** Hide what doesn't apply to the current shape / data (spec §5, addendum §2). */
export function applyVisibility(s: VisualSettings, hasData: boolean, hasLegend: boolean, hasComparison: boolean): void {
    for (const c of s.cards) c.visible = hasData;            // parent §4.5: no data → no cards, nothing persisted
    if (!hasData) return;
    const shape = s.shape;
    const c = s.chart, l = s.legendTable;
    c.donutThickness.visible = c.donutCornerRadius.visible = shape === "donut";
    c.barThickness.visible = c.barCornerRadius.visible = c.insideLabels.visible = c.barOrientation.visible = shape === "bar";
    c.chartSize.visible = hasLegend;
    c.gap.visible = shape !== "waffle";
    c.donutAlignment.visible = l.donutAlignment.visible = l.donutWidth.visible = shape === "donut";
    c.barAlignment.visible = l.barAlignment.visible = l.barWidth.visible = shape === "bar";
    c.waffleAlignment.visible = l.waffleAlignment.visible = l.waffleWidth.visible = shape === "waffle";
    const pos = dd(l.position);
    if (c.chartSize.value > 0 && (pos === "left" || pos === "right")) l.donutWidth.visible = l.barWidth.visible = l.waffleWidth.visible = false;   // chart size sets it
    c.singleColor.visible = !hasLegend;
    s.dataPoint.visible = s.legendTable.visible = hasLegend;
    s.barLabels.visible = shape === "bar";
    s.waffle.visible = shape === "waffle";
    s.indicator.showChange.visible = hasComparison;
    const inline = dd(l.valueMode) === "inline";
    l.showHeaders.visible = l.showTotal.visible = l.headerFontSize.visible = l.nameHeader.visible = l.valueHeader.visible = !inline;
}
