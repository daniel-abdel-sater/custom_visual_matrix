"use strict";

import powerbi from "powerbi-visuals-api";
import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";
import FormattingSettingsCard = formattingSettings.SimpleCard;
import FormattingSettingsModel = formattingSettings.Model;

const FX = powerbi.VisualEnumerationInstanceKinds.ConstantOrRule as number;

// ── Reusable card: fontSize + textColor (with FX) ──
class TextColorCard extends FormattingSettingsCard {
    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Font Size", value: 12 });
    textColor = new formattingSettings.ColorPicker({ name: "textColor", displayName: "Text Color", value: { value: "" }, instanceKind: FX });
    name: string = "";
    displayName: string = "";
    slices: formattingSettings.Slice[] = [this.fontSize, this.textColor];
}

// ── Reusable card: fontSize + textColor + bgColor (all with FX) ──
class TextBgCard extends FormattingSettingsCard {
    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Font Size", value: 12 });
    textColor = new formattingSettings.ColorPicker({ name: "textColor", displayName: "Text Color", value: { value: "" }, instanceKind: FX });
    bgColor = new formattingSettings.ColorPicker({ name: "bgColor", displayName: "Background", value: { value: "" }, instanceKind: FX });
    name: string = "";
    displayName: string = "";
    slices: formattingSettings.Slice[] = [this.fontSize, this.textColor, this.bgColor];
}

// ── Individual cards ──

class GeneralCard extends FormattingSettingsCard {
    colorMode = new formattingSettings.ItemDropdown({
        name: "colorMode", displayName: "Color Mode",
        value: { value: "auto", displayName: "Auto" },
        items: [
            { value: "auto", displayName: "Auto" },
            { value: "dark", displayName: "Dark" },
            { value: "light", displayName: "Light" },
        ]
    });
    borderRadius      = new formattingSettings.NumUpDown({ name: "borderRadius",      displayName: "Border Radius",         value: 10 });
    borderWidth       = new formattingSettings.NumUpDown({ name: "borderWidth",       displayName: "Border Width (Rest)",   value: 1 });
    borderWidthHover  = new formattingSettings.NumUpDown({ name: "borderWidthHover",  displayName: "Border Width (Hover)",  value: 2 });
    name: string = "general";
    displayName: string = "General";
    slices: formattingSettings.Slice[] = [this.colorMode, this.borderRadius, this.borderWidth, this.borderWidthHover];
}

// Native Effects > Background — declared so we can default `show: false`
class BackgroundCard extends FormattingSettingsCard {
    show = new formattingSettings.ToggleSwitch({ name: "show", displayName: "Show", value: false });
    color = new formattingSettings.ColorPicker({ name: "color", displayName: "Color", value: { value: "#FFFFFF" } });
    transparency = new formattingSettings.NumUpDown({ name: "transparency", displayName: "Transparency", value: 0 });
    name = "background";
    displayName = "Background";
    slices = [this.show, this.color, this.transparency];
}


class CardGradientCard extends FormattingSettingsCard {
    position = new formattingSettings.ItemDropdown({
        name: "position", displayName: "Position",
        value: { value: "topRight", displayName: "Top Right" },
        items: [
            { value: "top",         displayName: "Top" },
            { value: "bottom",      displayName: "Bottom" },
            { value: "left",        displayName: "Left" },
            { value: "right",       displayName: "Right" },
            { value: "topLeft",     displayName: "Top Left" },
            { value: "topRight",    displayName: "Top Right" },
            { value: "bottomLeft",  displayName: "Bottom Left" },
            { value: "bottomRight", displayName: "Bottom Right" }
        ]
    });
    color = new formattingSettings.ColorPicker({
        name: "color", displayName: "Color",
        value: { value: "#2dd4bf" }, instanceKind: FX
    });
    gradientIntensity      = new formattingSettings.NumUpDown({ name: "gradientIntensity",      displayName: "Border Intensity (Rest)",    value: 70 });
    gradientIntensityRest  = new formattingSettings.NumUpDown({ name: "gradientIntensityRest",  displayName: "Gradient Intensity (Rest)",  value: 40 });
    gradientIntensityHover = new formattingSettings.NumUpDown({ name: "gradientIntensityHover", displayName: "Gradient Intensity (Hover)", value: 40 });
    gradientDistance       = new formattingSettings.NumUpDown({ name: "gradientDistance",       displayName: "Gradient Width (Rest)",      value: 50 });
    gradientDistanceHover  = new formattingSettings.NumUpDown({ name: "gradientDistanceHover",  displayName: "Gradient Width (Hover)",     value: 50 });
    glowIntensityHover     = new formattingSettings.NumUpDown({ name: "glowIntensityHover",     displayName: "Glow Intensity (Hover)",     value: 100 });
    name: string = "cardGradient";
    displayName: string = "Card Gradient";
    slices: formattingSettings.Slice[] = [
        this.position, this.color,
        this.gradientIntensity, this.gradientIntensityRest, this.gradientIntensityHover,
        this.gradientDistance, this.gradientDistanceHover,
        this.glowIntensityHover,
    ];
}

class MainTitleCard extends TextColorCard {
    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Font Size", value: 16.5 });
    textColor = new formattingSettings.ColorPicker({ name: "textColor", displayName: "Text Color", value: { value: "#f1f5f9" }, instanceKind: FX });
    name = "mainTitle"; displayName = "Main Title";
    slices = [this.fontSize, this.textColor];
}

class KpiHeroCard extends TextColorCard {
    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Font Size", value: 31 });
    textColor = new formattingSettings.ColorPicker({ name: "textColor", displayName: "Text Color", value: { value: "#f1f5f9" }, instanceKind: FX });
    name = "kpiHero"; displayName = "KPI Value";
    slices = [this.fontSize, this.textColor];
}

class Label1Card extends TextColorCard {
    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Font Size", value: 11 });
    textColor = new formattingSettings.ColorPicker({ name: "textColor", displayName: "Text Color", value: { value: "#60a5fa" }, instanceKind: FX });
    name = "label1"; displayName = "Label 1";
    slices = [this.fontSize, this.textColor];
}

class Label2Card extends TextColorCard {
    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Font Size", value: 11 });
    textColor = new formattingSettings.ColorPicker({ name: "textColor", displayName: "Text Color", value: { value: "#94a3b8" }, instanceKind: FX });
    name = "label2"; displayName = "Label 2";
    slices = [this.fontSize, this.textColor];
}

class DescriptionCard extends TextColorCard {
    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Font Size", value: 11.5 });
    textColor = new formattingSettings.ColorPicker({ name: "textColor", displayName: "Text Color", value: { value: "#94a3b8" }, instanceKind: FX });
    name = "descriptionCard"; displayName = "Description";
    slices = [this.fontSize, this.textColor];
}

class AlertCardSettings extends FormattingSettingsCard {
    countFontSize = new formattingSettings.NumUpDown({ name: "countFontSize", displayName: "Count Font Size", value: 11 });
    countColor = new formattingSettings.ColorPicker({ name: "countColor", displayName: "Count Color", value: { value: "#f87171" }, instanceKind: FX });
    bgColor = new formattingSettings.ColorPicker({ name: "bgColor", displayName: "Background", value: { value: "" }, instanceKind: FX });
    textColor = new formattingSettings.ColorPicker({ name: "textColor", displayName: "Text Color", value: { value: "#fca5a5" }, instanceKind: FX });
    panelBgColor = new formattingSettings.ColorPicker({ name: "panelBgColor", displayName: "Panel BG Color", value: { value: "#161b26" }, instanceKind: FX });
    panelHeaderColor = new formattingSettings.ColorPicker({ name: "panelHeaderColor", displayName: "Panel Header Color", value: { value: "#f1f5f9" }, instanceKind: FX });
    rowLabelColor = new formattingSettings.ColorPicker({ name: "rowLabelColor", displayName: "Row Label Color", value: { value: "#c8d3e8" }, instanceKind: FX });
    name = "alertCard"; displayName = "Alert";
    slices = [this.countFontSize, this.countColor, this.bgColor, this.textColor, this.panelBgColor, this.panelHeaderColor, this.rowLabelColor];
}

class WarningCardSettings extends FormattingSettingsCard {
    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Font Size", value: 11 });
    textColor = new formattingSettings.ColorPicker({ name: "textColor", displayName: "Text Color", value: { value: "#fbbf24" }, instanceKind: FX });
    bgColor = new formattingSettings.ColorPicker({ name: "bgColor", displayName: "Background", value: { value: "" }, instanceKind: FX });
    panelBgColor = new formattingSettings.ColorPicker({ name: "panelBgColor", displayName: "Panel BG Color", value: { value: "#161b26" }, instanceKind: FX });
    panelHeaderColor = new formattingSettings.ColorPicker({ name: "panelHeaderColor", displayName: "Panel Header Color", value: { value: "#f1f5f9" }, instanceKind: FX });
    rowLabelColor = new formattingSettings.ColorPicker({ name: "rowLabelColor", displayName: "Row Label Color", value: { value: "#c8d3e8" }, instanceKind: FX });
    name = "warningCard"; displayName = "Warning";
    slices = [this.fontSize, this.textColor, this.bgColor, this.panelBgColor, this.panelHeaderColor, this.rowLabelColor];
}

class TargetLabelCard extends TextColorCard {
    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Font Size", value: 11 });
    textColor = new formattingSettings.ColorPicker({ name: "textColor", displayName: "Text Color", value: { value: "#94a3b8" }, instanceKind: FX });
    name = "targetLabel"; displayName = "Target Label";
    slices = [this.fontSize, this.textColor];
}

class TargetValueCard extends TextColorCard {
    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Font Size", value: 11 });
    textColor = new formattingSettings.ColorPicker({ name: "textColor", displayName: "Text Color", value: { value: "#60a5fa" }, instanceKind: FX });
    name = "targetValue"; displayName = "Target Value";
    slices = [this.fontSize, this.textColor];
}

class TargetGoalCard extends TextColorCard {
    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Font Size", value: 11 });
    textColor = new formattingSettings.ColorPicker({ name: "textColor", displayName: "Text Color", value: { value: "#6b7a99" }, instanceKind: FX });
    name = "targetGoal"; displayName = "Target Goal";
    slices = [this.fontSize, this.textColor];
}

class TargetBarCard extends FormattingSettingsCard {
    barColor = new formattingSettings.ColorPicker({ name: "barColor", displayName: "Bar Color", value: { value: "#3b82f6" }, instanceKind: FX });
    bgColor = new formattingSettings.ColorPicker({ name: "bgColor", displayName: "Background Color", value: { value: "#1c2333" }, instanceKind: FX });
    name = "targetBar"; displayName = "Target Bar";
    slices = [this.barColor, this.bgColor];
}

class BarLabelCard extends FormattingSettingsCard {
    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Font Size", value: 11 });
    targetColor = new formattingSettings.ColorPicker({ name: "targetColor", displayName: "Target Marker", value: { value: "#f97316" }, instanceKind: FX });
    name = "barLabel"; displayName = "Target Bar Label";
    slices = [this.fontSize, this.targetColor];
}

// Global indicators card — settings that apply to all 4 chips
class IndicatorsCard extends FormattingSettingsCard {
    width = new formattingSettings.NumUpDown({ name: "width", displayName: "Width (All)", value: 0 });
    name = "indicators"; displayName = "Indicators (Global)";
    slices = [this.width];
}

class Indicator1Card extends FormattingSettingsCard {
    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Value Font Size", value: 10.5 });
    textColor = new formattingSettings.ColorPicker({ name: "textColor", displayName: "Text Color", value: { value: "" }, instanceKind: FX });
    labelFontSize = new formattingSettings.NumUpDown({ name: "labelFontSize", displayName: "Label Font Size", value: 9.5 });
    labelColor = new formattingSettings.ColorPicker({ name: "labelColor", displayName: "Label Text Color", value: { value: "#94a3b8" }, instanceKind: FX });
    bgColor = new formattingSettings.ColorPicker({ name: "bgColor", displayName: "Background", value: { value: "" }, instanceKind: FX });
    invertDir = new formattingSettings.ToggleSwitch({ name: "invertDir", displayName: "Invert Direction", value: false });
    width = new formattingSettings.NumUpDown({ name: "width", displayName: "Width", value: 0 });
    name = "indicator1"; displayName = "Indicator 1";
    slices = [this.fontSize, this.textColor, this.labelFontSize, this.labelColor, this.bgColor, this.invertDir, this.width];
}
class Indicator2Card extends FormattingSettingsCard {
    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Value Font Size", value: 10.5 });
    textColor = new formattingSettings.ColorPicker({ name: "textColor", displayName: "Text Color", value: { value: "" }, instanceKind: FX });
    labelFontSize = new formattingSettings.NumUpDown({ name: "labelFontSize", displayName: "Label Font Size", value: 9.5 });
    labelColor = new formattingSettings.ColorPicker({ name: "labelColor", displayName: "Label Text Color", value: { value: "#94a3b8" }, instanceKind: FX });
    bgColor = new formattingSettings.ColorPicker({ name: "bgColor", displayName: "Background", value: { value: "" }, instanceKind: FX });
    invertDir = new formattingSettings.ToggleSwitch({ name: "invertDir", displayName: "Invert Direction", value: false });
    width = new formattingSettings.NumUpDown({ name: "width", displayName: "Width", value: 0 });
    name = "indicator2"; displayName = "Indicator 2";
    slices = [this.fontSize, this.textColor, this.labelFontSize, this.labelColor, this.bgColor, this.invertDir, this.width];
}
class Indicator3Card extends FormattingSettingsCard {
    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Value Font Size", value: 10.5 });
    textColor = new formattingSettings.ColorPicker({ name: "textColor", displayName: "Text Color", value: { value: "" }, instanceKind: FX });
    labelFontSize = new formattingSettings.NumUpDown({ name: "labelFontSize", displayName: "Label Font Size", value: 9.5 });
    labelColor = new formattingSettings.ColorPicker({ name: "labelColor", displayName: "Label Text Color", value: { value: "#94a3b8" }, instanceKind: FX });
    bgColor = new formattingSettings.ColorPicker({ name: "bgColor", displayName: "Background", value: { value: "" }, instanceKind: FX });
    invertDir = new formattingSettings.ToggleSwitch({ name: "invertDir", displayName: "Invert Direction", value: false });
    width = new formattingSettings.NumUpDown({ name: "width", displayName: "Width", value: 0 });
    name = "indicator3"; displayName = "Indicator 3";
    slices = [this.fontSize, this.textColor, this.labelFontSize, this.labelColor, this.bgColor, this.invertDir, this.width];
}
class Indicator4Card extends FormattingSettingsCard {
    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Value Font Size", value: 10.5 });
    textColor = new formattingSettings.ColorPicker({ name: "textColor", displayName: "Text Color", value: { value: "" }, instanceKind: FX });
    labelFontSize = new formattingSettings.NumUpDown({ name: "labelFontSize", displayName: "Label Font Size", value: 9.5 });
    labelColor = new formattingSettings.ColorPicker({ name: "labelColor", displayName: "Label Text Color", value: { value: "#94a3b8" }, instanceKind: FX });
    bgColor = new formattingSettings.ColorPicker({ name: "bgColor", displayName: "Background", value: { value: "" }, instanceKind: FX });
    invertDir = new formattingSettings.ToggleSwitch({ name: "invertDir", displayName: "Invert Direction", value: false });
    width = new formattingSettings.NumUpDown({ name: "width", displayName: "Width", value: 0 });
    name = "indicator4"; displayName = "Indicator 4";
    slices = [this.fontSize, this.textColor, this.labelFontSize, this.labelColor, this.bgColor, this.invertDir, this.width];
}

class IdentifierCard extends TextColorCard {
    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Font Size", value: 10 });
    textColor = new formattingSettings.ColorPicker({ name: "textColor", displayName: "Text Color", value: { value: "#6b7a99" }, instanceKind: FX });
    name = "identifierCard"; displayName = "Identifier";
    slices = [this.fontSize, this.textColor];
}

class HeaderTitleCard extends TextColorCard {
    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Font Size", value: 11.5 });
    textColor = new formattingSettings.ColorPicker({ name: "textColor", displayName: "Text Color", value: { value: "#94a3b8" }, instanceKind: FX });
    name = "headerTitle"; displayName = "Header Title";
    slices = [this.fontSize, this.textColor];
}

class ForecastCard extends TextBgCard {
    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Font Size", value: 10.5 });
    textColor = new formattingSettings.ColorPicker({ name: "textColor", displayName: "Text Color", value: { value: "#eab308" }, instanceKind: FX });
    bgColor = new formattingSettings.ColorPicker({ name: "bgColor", displayName: "Background", value: { value: "#1c2333" }, instanceKind: FX });
    name = "forecastCard"; displayName = "Forecast Confidence";
    slices = [this.fontSize, this.textColor, this.bgColor];
}

class StatusCard extends FormattingSettingsCard {
    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Font Size", value: 10.5 });
    textColor = new formattingSettings.ColorPicker({ name: "textColor", displayName: "Text Color", value: { value: "#4ade80" }, instanceKind: FX });
    indicatorColor = new formattingSettings.ColorPicker({ name: "indicatorColor", displayName: "Indicator Color", value: { value: "#4ade80" }, instanceKind: FX });
    name = "statusCard"; displayName = "Status";
    slices = [this.fontSize, this.textColor, this.indicatorColor];
}

class LineChartTitleCard extends TextColorCard {
    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Font Size", value: 9 });
    textColor = new formattingSettings.ColorPicker({ name: "textColor", displayName: "Text Color", value: { value: "#6b7a99" }, instanceKind: FX });
    name = "lineChartTitle"; displayName = "Line Chart Title";
    slices = [this.fontSize, this.textColor];
}

const LINE_STYLES = [
    { value: "solid", displayName: "Solid" },
    { value: "dashed", displayName: "Dashed" },
    { value: "dotted", displayName: "Dotted" },
];

class LineChartCard extends FormattingSettingsCard {
    // Per-series selector (items populated dynamically in getFormattingModel)
    selectedSeries = new formattingSettings.ItemDropdown({
        name: "selectedSeries", displayName: "Configure Series",
        value: { value: "all", displayName: "All Series" },
        items: [{ value: "all", displayName: "All Series" }]
    });
    // Per-series: color, style, opacity (×3)
    lineColor1 = new formattingSettings.ColorPicker({ name: "lineColor1", displayName: "Line Color", value: { value: "#60a5fa" }, instanceKind: FX });
    lineStyle1 = new formattingSettings.ItemDropdown({ name: "lineStyle1", displayName: "Line Style", value: { value: "solid", displayName: "Solid" }, items: LINE_STYLES });
    areaOpacity1 = new formattingSettings.NumUpDown({ name: "areaOpacity1", displayName: "Area Opacity %", value: 20 });
    lineColor2 = new formattingSettings.ColorPicker({ name: "lineColor2", displayName: "Line Color", value: { value: "#4ade80" }, instanceKind: FX });
    lineStyle2 = new formattingSettings.ItemDropdown({ name: "lineStyle2", displayName: "Line Style", value: { value: "solid", displayName: "Solid" }, items: LINE_STYLES });
    areaOpacity2 = new formattingSettings.NumUpDown({ name: "areaOpacity2", displayName: "Area Opacity %", value: 20 });
    lineColor3 = new formattingSettings.ColorPicker({ name: "lineColor3", displayName: "Line Color", value: { value: "#a78bfa" }, instanceKind: FX });
    lineStyle3 = new formattingSettings.ItemDropdown({ name: "lineStyle3", displayName: "Line Style", value: { value: "solid", displayName: "Solid" }, items: LINE_STYLES });
    areaOpacity3 = new formattingSettings.NumUpDown({ name: "areaOpacity3", displayName: "Area Opacity %", value: 20 });
    // Axis controls
    showXAxis = new formattingSettings.ToggleSwitch({ name: "showXAxis", displayName: "Show X Axis", value: true });
    showYAxis = new formattingSettings.ToggleSwitch({ name: "showYAxis", displayName: "Show Y Axis", value: false });
    showXLabels = new formattingSettings.ToggleSwitch({ name: "showXLabels", displayName: "Show X Labels", value: true });
    showYLabels = new formattingSettings.ToggleSwitch({ name: "showYLabels", displayName: "Show Y Labels", value: true });
    // Data points
    showDataPoints = new formattingSettings.ToggleSwitch({ name: "showDataPoints", displayName: "Show Data Points", value: false });
    dataPointRadius = new formattingSettings.NumUpDown({ name: "dataPointRadius", displayName: "Point Radius", value: 3 });
    // General
    chartHeight = new formattingSettings.NumUpDown({ name: "chartHeight", displayName: "Chart Height", value: 96 });
    enableDrill = new formattingSettings.ToggleSwitch({ name: "enableDrill", displayName: "Enable Drill", value: true });
    // Placement: "side" = to the right of the gauge/indicators column (default);
    //            "below" = below the progress/target bar (before the table if one is bound).
    placement = new formattingSettings.ItemDropdown({
        name: "placement", displayName: "Placement",
        value: { value: "side", displayName: "Side (right of gauge)" },
        items: [
            { value: "side",  displayName: "Side (right of gauge)" },
            { value: "below", displayName: "Below target bar" }
        ]
    });

    name = "lineChart"; displayName = "Line Chart";
    slices: formattingSettings.Slice[] = [
        this.selectedSeries,
        this.lineColor1, this.lineStyle1, this.areaOpacity1,
        this.lineColor2, this.lineStyle2, this.areaOpacity2,
        this.lineColor3, this.lineStyle3, this.areaOpacity3,
        this.showXAxis, this.showYAxis, this.showXLabels, this.showYLabels,
        this.showDataPoints, this.dataPointRadius,
        this.chartHeight, this.placement, this.enableDrill,
    ];
}

class ChartAnimationCard extends FormattingSettingsCard {
    enableAnimation = new formattingSettings.ToggleSwitch({ name: "enableAnimation", displayName: "Enable Animation", value: true });
    lineDrawSpeed = new formattingSettings.NumUpDown({ name: "lineDrawSpeed", displayName: "Line Draw Speed (ms)", value: 600 });
    lineEraseSpeed = new formattingSettings.NumUpDown({ name: "lineEraseSpeed", displayName: "Line Erase Speed (ms)", value: 300 });
    barResizeSpeed = new formattingSettings.NumUpDown({ name: "barResizeSpeed", displayName: "Bar Resize Speed (ms)", value: 400 });
    name = "chartAnimation"; displayName = "Chart Animation";
    slices = [this.enableAnimation, this.lineDrawSpeed, this.lineEraseSpeed, this.barResizeSpeed];
}

class TableCategoryCard extends TextBgCard {
    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Font Size", value: 11.5 });
    textColor = new formattingSettings.ColorPicker({ name: "textColor", displayName: "Text Color", value: { value: "#c8d3e8" }, instanceKind: FX });
    bgColor = new formattingSettings.ColorPicker({ name: "bgColor", displayName: "Background", value: { value: "#1c2333" }, instanceKind: FX });
    name = "tableCategory"; displayName = "Table Category";
    slices = [this.fontSize, this.textColor, this.bgColor];
}

class TableValuesCard extends TextBgCard {
    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Font Size", value: 13 });
    textColor = new formattingSettings.ColorPicker({ name: "textColor", displayName: "Text Color", value: { value: "#f1f5f9" }, instanceKind: FX });
    bgColor = new formattingSettings.ColorPicker({ name: "bgColor", displayName: "Background", value: { value: "#1c2333" }, instanceKind: FX });
    name = "tableValues"; displayName = "Table Values";
    slices = [this.fontSize, this.textColor, this.bgColor];
}

class TableIconsCard extends TextBgCard {
    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Font Size", value: 9 });
    textColor = new formattingSettings.ColorPicker({ name: "textColor", displayName: "Text Color", value: { value: "#ffffff" }, instanceKind: FX });
    bgColor = new formattingSettings.ColorPicker({ name: "bgColor", displayName: "Background", value: { value: "#3b82f6" }, instanceKind: FX });
    name = "tableIcons"; displayName = "Table Icons";
    slices = [this.fontSize, this.textColor, this.bgColor];
}

class ScalingCard extends FormattingSettingsCard {
    scaleMode = new formattingSettings.ItemDropdown({
        name: "scaleMode", displayName: "Scale Mode",
        value: { value: "auto", displayName: "Auto" },
        items: [
            { value: "auto", displayName: "Auto" },
            { value: "fixed", displayName: "Fixed" },
        ]
    });
    referenceSize = new formattingSettings.NumUpDown({ name: "referenceSize", displayName: "Reference Size (px)", value: 958 });
    fixedScale = new formattingSettings.NumUpDown({ name: "fixedScale", displayName: "Fixed Scale", value: 1.0 });
    minScale = new formattingSettings.NumUpDown({ name: "minScale", displayName: "Min Scale", value: 0.3 });
    maxScale = new formattingSettings.NumUpDown({ name: "maxScale", displayName: "Max Scale", value: 5.0 });
    name = "scaling"; displayName = "Scaling";
    slices = [this.scaleMode, this.referenceSize, this.fixedScale, this.minScale, this.maxScale];
}

class TableHeaderCard extends FormattingSettingsCard {
    // Dropdown: "Global" or per-column (populated dynamically with real column names)
    selectedColumn = new formattingSettings.ItemDropdown({
        name: "selectedColumn", displayName: "Configure Column",
        value: { value: "global", displayName: "Global (All Columns)" },
        items: [{ value: "global", displayName: "Global (All Columns)" }]
    });
    // Global defaults
    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Font Size", value: 9 });
    textColor = new formattingSettings.ColorPicker({ name: "textColor", displayName: "Text Color", value: { value: "#6b7a99" }, instanceKind: FX });
    bgColor = new formattingSettings.ColorPicker({ name: "bgColor", displayName: "Background", value: { value: "" }, instanceKind: FX });
    // Per-column overrides (slot 1-3)
    fontSize1 = new formattingSettings.NumUpDown({ name: "fontSize1", displayName: "Font Size", value: 0 });
    textColor1 = new formattingSettings.ColorPicker({ name: "textColor1", displayName: "Text Color", value: { value: "" }, instanceKind: FX });
    bgColor1 = new formattingSettings.ColorPicker({ name: "bgColor1", displayName: "Background", value: { value: "" }, instanceKind: FX });
    fontSize2 = new formattingSettings.NumUpDown({ name: "fontSize2", displayName: "Font Size", value: 0 });
    textColor2 = new formattingSettings.ColorPicker({ name: "textColor2", displayName: "Text Color", value: { value: "" }, instanceKind: FX });
    bgColor2 = new formattingSettings.ColorPicker({ name: "bgColor2", displayName: "Background", value: { value: "" }, instanceKind: FX });
    fontSize3 = new formattingSettings.NumUpDown({ name: "fontSize3", displayName: "Font Size", value: 0 });
    textColor3 = new formattingSettings.ColorPicker({ name: "textColor3", displayName: "Text Color", value: { value: "" }, instanceKind: FX });
    bgColor3 = new formattingSettings.ColorPicker({ name: "bgColor3", displayName: "Background", value: { value: "" }, instanceKind: FX });

    name = "tableHeader"; displayName = "Table Header";
    slices: formattingSettings.Slice[] = [
        this.selectedColumn,
        this.fontSize, this.textColor, this.bgColor,
        this.fontSize1, this.textColor1, this.bgColor1,
        this.fontSize2, this.textColor2, this.bgColor2,
        this.fontSize3, this.textColor3, this.bgColor3,
    ];
}

class TableSpacingCard extends FormattingSettingsCard {
    rowGap = new formattingSettings.NumUpDown({ name: "rowGap", displayName: "Space Between Rows", value: 2 });
    rowPadding = new formattingSettings.NumUpDown({ name: "rowPadding", displayName: "Space Inside Row", value: 8 });
    name = "tableSpacing"; displayName = "Table Spacing";
    slices = [this.rowGap, this.rowPadding];
}

class ScrollCard extends FormattingSettingsCard {
    enableScrollSnap = new formattingSettings.ToggleSwitch({ name: "enableScrollSnap", displayName: "Enable Scroll Snap", value: false });
    enableSnapTolerance = new formattingSettings.ToggleSwitch({ name: "enableSnapTolerance", displayName: "Enable Snap Tolerance", value: false });
    snapTolerance = new formattingSettings.NumUpDown({ name: "snapTolerance", displayName: "Snap Tolerance (px)", value: 20 });
    name = "scroll"; displayName = "Scroll";
    slices = [this.enableScrollSnap, this.enableSnapTolerance, this.snapTolerance];
}

// ══════════ MODEL ══════════

export class SoloCardFormattingModel extends FormattingSettingsModel {
    general = new GeneralCard();
    cardGradient = new CardGradientCard();
    mainTitle = new MainTitleCard();
    kpiHero = new KpiHeroCard();
    label1 = new Label1Card();
    label2 = new Label2Card();
    descriptionCard = new DescriptionCard();
    alertCard = new AlertCardSettings();
    warningCard = new WarningCardSettings();
    targetLabel = new TargetLabelCard();
    targetValue = new TargetValueCard();
    targetGoal = new TargetGoalCard();
    targetBar = new TargetBarCard();
    barLabel = new BarLabelCard();
    indicators = new IndicatorsCard();
    indicator1 = new Indicator1Card();
    indicator2 = new Indicator2Card();
    indicator3 = new Indicator3Card();
    indicator4 = new Indicator4Card();
    identifierCard = new IdentifierCard();
    headerTitle = new HeaderTitleCard();
    forecastCard = new ForecastCard();
    statusCard = new StatusCard();
    lineChartTitle = new LineChartTitleCard();
    lineChart = new LineChartCard();
    chartAnimation = new ChartAnimationCard();
    tableCategory = new TableCategoryCard();
    tableValues = new TableValuesCard();
    tableHeader = new TableHeaderCard();
    tableSpacing = new TableSpacingCard();
    tableIcons = new TableIconsCard();
    scroll = new ScrollCard();
    scaling = new ScalingCard();
    background = new BackgroundCard();

    cards = [
        this.general, this.cardGradient, this.mainTitle, this.kpiHero,
        this.label1, this.label2, this.descriptionCard,
        this.alertCard, this.warningCard,
        this.targetLabel, this.targetValue, this.targetGoal,
        this.targetBar, this.barLabel,
        this.indicators,
        this.indicator1, this.indicator2, this.indicator3, this.indicator4,
        this.identifierCard, this.headerTitle,
        this.forecastCard, this.statusCard,
        this.lineChartTitle, this.lineChart, this.chartAnimation,
        this.tableCategory, this.tableValues, this.tableHeader, this.tableSpacing, this.tableIcons,
        this.scroll, this.scaling,
        this.background,
    ];
}

// ══════════ Read helpers for visual.ts (extract plain values from model) ══════════

export function clrVal(picker: formattingSettings.ColorPicker): string {
    return (picker?.value as any)?.value ?? "";
}

export function dropVal(dd: formattingSettings.ItemDropdown): string {
    return (dd?.value as any)?.value ?? "";
}
