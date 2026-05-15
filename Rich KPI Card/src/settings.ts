"use strict";

import powerbi from "powerbi-visuals-api";
import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";
import FormattingSettingsCompositeCard = formattingSettings.CompositeCard;
import FormattingSettingsModel = formattingSettings.Model;

const FX = powerbi.VisualEnumerationInstanceKinds.ConstantOrRule as number;

// Reusable factories
function num(name: string, displayName: string, value: number) {
    return new formattingSettings.NumUpDown({ name, displayName, value });
}
function clr(name: string, displayName: string, value: string = "") {
    return new formattingSettings.ColorPicker({ name, displayName, value: { value }, instanceKind: FX });
}
function bool(name: string, displayName: string, value: boolean) {
    return new formattingSettings.ToggleSwitch({ name, displayName, value });
}
function group(name: string, displayName: string, slices: formattingSettings.Slice[]): formattingSettings.Group {
    return new formattingSettings.Group({ name, displayName, slices });
}

// ── 1. CARD STYLE ──
class CardStyleCard extends FormattingSettingsCompositeCard {
    colorMode = new formattingSettings.ItemDropdown({
        name: "colorMode", displayName: "Color Mode",
        value: { value: "dark", displayName: "Dark" },
        items: [
            { value: "auto", displayName: "Auto" },
            { value: "dark", displayName: "Dark" },
            { value: "light", displayName: "Light" },
        ]
    });
    cardBgEnabled          = bool("cardBgEnabled",         "Custom Background",    false);
    cardBgColor            = clr("cardBgColor",            "Card Background Color", "#111827");
    borderRadius           = num("borderRadius",          "Border Radius",        10);
    borderWidth            = num("borderWidth",           "Border Width (Rest)",   0);
    borderWidthHover       = num("borderWidthHover",      "Border Width (Hover)",  0);
    position = new formattingSettings.ItemDropdown({
        name: "position", displayName: "Position",
        value: { value: "top", displayName: "Top" },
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
    color                  = clr("color",                  "Resting Color", "#2dd4bf");
    colorHover             = clr("colorHover",             "Hover Color",   "#2dd4bf");
    gradientIntensity      = num("gradientIntensity",      "Border Intensity (Rest)",  100);
    borderSpreadRest       = num("borderSpreadRest",       "Border Spread (Rest)",      70);
    borderSpreadHover      = num("borderSpreadHover",      "Border Spread (Hover)",     70);
    gradientIntensityRest  = num("gradientIntensityRest",  "Gradient Intensity (Rest)",  30);
    gradientIntensityHover = num("gradientIntensityHover", "Gradient Intensity (Hover)", 30);
    gradientDistance       = num("gradientDistance",       "Gradient Width (Rest)",      30);
    gradientDistanceHover  = num("gradientDistanceHover",  "Gradient Width (Hover)",     56);
    glowIntensityRest      = num("glowIntensityRest",      "Glow Intensity (Rest)",       0);
    glowIntensityHover     = num("glowIntensityHover",     "Glow Intensity (Hover)",    100);
    name = "cardStyle"; displayName = "Card Style";
    groups: formattingSettings.Group[] = [
        group("general", "General",         [this.colorMode, this.cardBgEnabled, this.cardBgColor, this.borderRadius, this.borderWidth, this.borderWidthHover]),
        group("gradient","Gradient & Glow", [this.position, this.color, this.colorHover,
            this.gradientIntensity, this.borderSpreadRest, this.borderSpreadHover,
            this.gradientIntensityRest, this.gradientIntensityHover,
            this.gradientDistance, this.gradientDistanceHover, this.glowIntensityRest, this.glowIntensityHover]),
    ];
}

// ── 2. HEADER ──
class HeaderCard extends FormattingSettingsCompositeCard {
    identifierFontSize   = num("identifierFontSize",   "Identifier Font Size", 10);
    identifierColor      = clr("identifierColor",      "Identifier Color",     "#6b7a99");
    titleFontSize        = num("titleFontSize",        "Title Font Size",      11.5);
    titleColor           = clr("titleColor",           "Title Color",          "#94a3b8");
    forecastFontSize     = num("forecastFontSize",     "Forecast Font Size",   10.5);
    forecastColor        = clr("forecastColor",        "Forecast Color",       "#eab308");
    forecastBgColor      = clr("forecastBgColor",      "Forecast Background",  "#1c2333");
    statusFontSize       = num("statusFontSize",       "Status Font Size",     10.5);
    statusColor          = clr("statusColor",          "Status Color",         "#4ade80");
    statusIndicatorColor = clr("statusIndicatorColor", "Status Indicator",     "#4ade80");
    name = "header"; displayName = "Header";
    groups: formattingSettings.Group[] = [
        group("identifier","Identifier", [this.identifierFontSize, this.identifierColor]),
        group("title",     "Title",      [this.titleFontSize, this.titleColor]),
        group("forecast",  "Forecast",   [this.forecastFontSize, this.forecastColor, this.forecastBgColor]),
        group("status",    "Status",     [this.statusFontSize, this.statusColor, this.statusIndicatorColor]),
    ];
}

// ── 3. HERO CONTENT ──
class HeroCard extends FormattingSettingsCompositeCard {
    mainTitleFontSize = num("mainTitleFontSize", "Main Title Font Size", 16.5);
    mainTitleColor    = clr("mainTitleColor",    "Main Title Color",     "#f1f5f9");
    kpiFontSize       = num("kpiFontSize",       "KPI Font Size",        31);
    kpiColor          = clr("kpiColor",          "KPI Color",            "#f1f5f9");
    label1FontSize    = num("label1FontSize",    "Label 1 Font Size",    11);
    label1Color       = clr("label1Color",       "Label 1 Color",        "#60a5fa");
    label2FontSize    = num("label2FontSize",    "Label 2 Font Size",    11);
    label2Color       = clr("label2Color",       "Label 2 Color",        "#94a3b8");
    descFontSize      = num("descFontSize",      "Description Font Size",11.5);
    descColor         = clr("descColor",         "Description Color",    "#94a3b8");
    name = "hero"; displayName = "Hero Content";
    groups: formattingSettings.Group[] = [
        group("mainTitle",  "Main Title",  [this.mainTitleFontSize, this.mainTitleColor]),
        group("kpi",        "KPI Value",   [this.kpiFontSize, this.kpiColor]),
        group("label1",     "Label 1",     [this.label1FontSize, this.label1Color]),
        group("label2",     "Label 2",     [this.label2FontSize, this.label2Color]),
        group("description","Description", [this.descFontSize, this.descColor]),
    ];
}

// ── 4. INDICATORS ──
class IndicatorsCard extends FormattingSettingsCompositeCard {
    selectedIndicator = new formattingSettings.ItemDropdown({
        name: "selectedIndicator", displayName: "Configure Indicator",
        value: { value: "all", displayName: "All Indicators" },
        items: [
            { value: "all", displayName: "All Indicators" },
            { value: "i1",  displayName: "Indicator 1" },
            { value: "i2",  displayName: "Indicator 2" },
            { value: "i3",  displayName: "Indicator 3" },
            { value: "i4",  displayName: "Indicator 4" },
        ]
    });
    // Global defaults (applied to all indicators unless overridden per-slot below)
    globalFontSize      = num("globalFontSize",      "Value Font Size", 10.5);
    globalTextColor     = clr("globalTextColor",     "Text Color");
    globalLabelFontSize = num("globalLabelFontSize", "Label Font Size", 9.5);
    globalLabelColor    = clr("globalLabelColor",    "Label Color",     "#94a3b8");
    globalBgColor       = clr("globalBgColor",       "Background");
    globalInvertDir     = bool("globalInvertDir",    "Invert Direction", false);
    globalWidth         = num("globalWidth",         "Width",            0);
    // Per-slot overrides — defaults are sentinel ("unset") so they fall through to
    // globalXxx. Numeric 0 = unset; color "" = unset; invertDir false = inherit
    // global (set true only to override-flip a single indicator).
    fontSize1 = num("fontSize1", "Value Font Size", 0);
    textColor1 = clr("textColor1", "Text Color");
    labelFontSize1 = num("labelFontSize1", "Label Font Size", 0);
    labelColor1 = clr("labelColor1", "Label Color");
    bgColor1 = clr("bgColor1", "Background");
    invertDir1 = bool("invertDir1", "Invert Direction", false);
    width1 = num("width1", "Width", 0);
    fontSize2 = num("fontSize2", "Value Font Size", 0);
    textColor2 = clr("textColor2", "Text Color");
    labelFontSize2 = num("labelFontSize2", "Label Font Size", 0);
    labelColor2 = clr("labelColor2", "Label Color");
    bgColor2 = clr("bgColor2", "Background");
    invertDir2 = bool("invertDir2", "Invert Direction", false);
    width2 = num("width2", "Width", 0);
    fontSize3 = num("fontSize3", "Value Font Size", 0);
    textColor3 = clr("textColor3", "Text Color");
    labelFontSize3 = num("labelFontSize3", "Label Font Size", 0);
    labelColor3 = clr("labelColor3", "Label Color");
    bgColor3 = clr("bgColor3", "Background");
    invertDir3 = bool("invertDir3", "Invert Direction", false);
    width3 = num("width3", "Width", 0);
    fontSize4 = num("fontSize4", "Value Font Size", 0);
    textColor4 = clr("textColor4", "Text Color");
    labelFontSize4 = num("labelFontSize4", "Label Font Size", 0);
    labelColor4 = clr("labelColor4", "Label Color");
    bgColor4 = clr("bgColor4", "Background");
    invertDir4 = bool("invertDir4", "Invert Direction", false);
    width4 = num("width4", "Width", 0);
    name = "indicators"; displayName = "Indicators";
    // Single group containing the selector + ALL slices. Visibility is gated per-slice
    // in getFormattingModel(): when "all" is picked, only the globalXxx slices show;
    // when "i1"-"i4" is picked, only that slot's slices show. Priority at render time:
    // per-slot value (if set) > global value (if set) > hardcoded default.
    groups: formattingSettings.Group[] = [
        group("config", "Configuration", [
            this.selectedIndicator,
            this.globalFontSize, this.globalTextColor, this.globalLabelFontSize, this.globalLabelColor, this.globalBgColor, this.globalInvertDir, this.globalWidth,
            this.fontSize1, this.textColor1, this.labelFontSize1, this.labelColor1, this.bgColor1, this.invertDir1, this.width1,
            this.fontSize2, this.textColor2, this.labelFontSize2, this.labelColor2, this.bgColor2, this.invertDir2, this.width2,
            this.fontSize3, this.textColor3, this.labelFontSize3, this.labelColor3, this.bgColor3, this.invertDir3, this.width3,
            this.fontSize4, this.textColor4, this.labelFontSize4, this.labelColor4, this.bgColor4, this.invertDir4, this.width4,
        ]),
    ];
}

// ── 5. PROGRESS BAR ──
class ProgressCard extends FormattingSettingsCompositeCard {
    labelFontSize  = num("labelFontSize",  "Target Label Font Size", 11);
    labelColor     = clr("labelColor",     "Target Label Color",     "#94a3b8");
    valueFontSize  = num("valueFontSize",  "Target Value Font Size", 11);
    valueColor     = clr("valueColor",     "Target Value Color",     "#60a5fa");
    goalFontSize   = num("goalFontSize",   "Target Goal Font Size",  11);
    goalColor      = clr("goalColor",      "Target Goal Color",      "#6b7a99");
    barColor       = clr("barColor",       "Bar Color",              "#3b82f6");
    barBgColor     = clr("barBgColor",     "Bar Background",         "#1c2333");
    markerFontSize = num("markerFontSize", "Marker Font Size",       11);
    markerColor    = clr("markerColor",    "Marker Color",           "#f97316");
    name = "progress"; displayName = "Progress Bar";
    groups: formattingSettings.Group[] = [
        group("bar",    "Bar",    [this.barColor, this.barBgColor]),
        group("marker", "Marker", [this.markerFontSize, this.markerColor]),
        group("labels", "Labels", [
            this.labelFontSize, this.labelColor,
            this.valueFontSize, this.valueColor,
            this.goalFontSize, this.goalColor,
        ]),
    ];
}

// ── 6. NOTIFICATIONS ──
class NotificationsCard extends FormattingSettingsCompositeCard {
    alertIndicatorFontSize = num("alertIndicatorFontSize", "Alert Indicator Font Size", 11);
    alertCountColor        = clr("alertCountColor",        "Alert Count Color",         "#f87171");
    alertBgColor          = clr("alertBgColor",          "Alert Background");
    alertTextColor        = clr("alertTextColor",        "Alert Text Color",        "#fca5a5");
    alertPanelBgColor     = clr("alertPanelBgColor",     "Alert Panel BG",          "#161b26");
    alertPanelHeaderColor = clr("alertPanelHeaderColor", "Alert Panel Header",      "#f1f5f9");
    alertRowLabelColor    = clr("alertRowLabelColor",    "Alert Row Label",         "#c8d3e8");
    warningIndicatorFontSize = num("warningIndicatorFontSize", "Warning Indicator Font Size", 11);
    warningCountColor     = clr("warningCountColor",     "Warning Count Color",     "#fbbf24");
    warningTextColor      = clr("warningTextColor",      "Warning Text Color",      "#fbbf24");
    warningBgColor        = clr("warningBgColor",        "Warning Background");
    warningPanelBgColor   = clr("warningPanelBgColor",   "Warning Panel BG",        "#161b26");
    warningPanelHeaderColor = clr("warningPanelHeaderColor", "Warning Panel Header","#f1f5f9");
    warningRowLabelColor  = clr("warningRowLabelColor",  "Warning Row Label",       "#c8d3e8");
    name = "notifications"; displayName = "Alerts & Warnings";
    groups: formattingSettings.Group[] = [
        group("alert",   "Alert",   [
            this.alertIndicatorFontSize, this.alertCountColor, this.alertBgColor, this.alertTextColor,
            this.alertPanelBgColor, this.alertPanelHeaderColor, this.alertRowLabelColor,
        ]),
        group("warning", "Warning", [
            this.warningIndicatorFontSize, this.warningCountColor,
            this.warningTextColor, this.warningBgColor,
            this.warningPanelBgColor, this.warningPanelHeaderColor, this.warningRowLabelColor,
        ]),
    ];
}

const LINE_STYLES = [
    { value: "solid", displayName: "Solid" },
    { value: "dashed", displayName: "Dashed" },
    { value: "dotted", displayName: "Dotted" },
];
// Per-slot list: includes "auto" sentinel = inherit from global. Default value
// of each per-slot lineStyle is "auto" so changing globalLineStyle takes effect.
const LINE_STYLES_PER_SLOT = [
    { value: "auto",   displayName: "Auto (Inherit)" },
    { value: "solid",  displayName: "Solid" },
    { value: "dashed", displayName: "Dashed" },
    { value: "dotted", displayName: "Dotted" },
];

// ── 7. CHART ──
class ChartCard extends FormattingSettingsCompositeCard {
    titleFontSize  = num("titleFontSize",  "Title Font Size", 9);
    titleColor     = clr("titleColor",     "Title Color",     "#6b7a99");
    selectedSeries = new formattingSettings.ItemDropdown({
        name: "selectedSeries", displayName: "Configure Series",
        value: { value: "all", displayName: "All Series" },
        items: [{ value: "all", displayName: "All Series" }]
    });
    // Global defaults — apply when "All Series" is selected; per-series overrides
    // below win when their value is non-empty / non-zero (sentinel fallback).
    globalLineColor   = clr("globalLineColor", "Line Color");
    globalLineStyle   = new formattingSettings.ItemDropdown({ name: "globalLineStyle", displayName: "Line Style", value: { value: "solid", displayName: "Solid" }, items: LINE_STYLES });
    globalAreaOpacity = num("globalAreaOpacity", "Area Opacity %", 20);
    // Per-series overrides — empty/zero defaults so they fall through to globals.
    lineColor1        = clr("lineColor1",        "Line Color");
    lineStyle1        = new formattingSettings.ItemDropdown({ name: "lineStyle1", displayName: "Line Style", value: { value: "auto", displayName: "Auto (Inherit)" }, items: LINE_STYLES_PER_SLOT });
    areaOpacity1      = num("areaOpacity1",      "Area Opacity %", 0);
    followGlowColor1  = bool("followGlowColor1", "Follow Glow Color", false);
    lineColor2        = clr("lineColor2",        "Line Color");
    lineStyle2        = new formattingSettings.ItemDropdown({ name: "lineStyle2", displayName: "Line Style", value: { value: "auto", displayName: "Auto (Inherit)" }, items: LINE_STYLES_PER_SLOT });
    areaOpacity2      = num("areaOpacity2",      "Area Opacity %", 0);
    followGlowColor2  = bool("followGlowColor2", "Follow Glow Color", false);
    lineColor3        = clr("lineColor3",        "Line Color");
    lineStyle3        = new formattingSettings.ItemDropdown({ name: "lineStyle3", displayName: "Line Style", value: { value: "auto", displayName: "Auto (Inherit)" }, items: LINE_STYLES_PER_SLOT });
    areaOpacity3      = num("areaOpacity3",      "Area Opacity %", 0);
    followGlowColor3  = bool("followGlowColor3", "Follow Glow Color", false);
    showXAxis       = bool("showXAxis",       "Show X Axis",        true);
    showYAxis       = bool("showYAxis",       "Show Y Axis",        false);
    showXLabels     = bool("showXLabels",     "Show X Labels",      true);
    showYLabels     = bool("showYLabels",     "Show Y Labels",      true);
    showDataPoints  = bool("showDataPoints",  "Show Data Points",   false);
    dataPointRadius = num("dataPointRadius",  "Point Radius",       3);
    placement = new formattingSettings.ItemDropdown({
        name: "placement", displayName: "Placement",
        value: { value: "side", displayName: "Right" },
        items: [
            { value: "side",  displayName: "Right" },
            { value: "below", displayName: "Below" }
        ]
    });
    chartGapH = num("chartGapH", "Horizontal Spacing", 0);
    chartGapV = num("chartGapV", "Vertical Spacing",   20);
    enableDrill     = bool("enableDrill",     "Enable Drill",       true);
    enableAnimation = bool("enableAnimation", "Enable Animation",   true);
    lineDrawSpeed   = num("lineDrawSpeed",    "Line Draw Speed (ms)",  600);
    lineEraseSpeed  = num("lineEraseSpeed",   "Line Erase Speed (ms)", 300);
    barResizeSpeed  = num("barResizeSpeed",   "Bar Resize Speed (ms)", 400);
    name = "chart"; displayName = "Chart";
    groups: formattingSettings.Group[] = [
        group("title",   "Title",       [this.titleFontSize, this.titleColor]),
        group("series",  "Series",      [
            this.selectedSeries,
            this.globalLineColor, this.globalLineStyle, this.globalAreaOpacity,
            this.lineColor1, this.lineStyle1, this.areaOpacity1, this.followGlowColor1,
            this.lineColor2, this.lineStyle2, this.areaOpacity2, this.followGlowColor2,
            this.lineColor3, this.lineStyle3, this.areaOpacity3, this.followGlowColor3,
        ]),
        group("axes",    "Axes",        [this.showXAxis, this.showYAxis, this.showXLabels, this.showYLabels]),
        group("points",  "Data Points", [this.showDataPoints, this.dataPointRadius]),
        group("layout",  "Layout",      [this.placement, this.chartGapH, this.chartGapV, this.enableDrill]),
        group("anim",    "Animation",   [this.enableAnimation, this.lineDrawSpeed, this.lineEraseSpeed, this.barResizeSpeed]),
    ];
}

// ── 8. TABLE ──
class TableCard extends FormattingSettingsCompositeCard {
    selectedColumn = new formattingSettings.ItemDropdown({
        name: "selectedColumn", displayName: "Configure Column",
        value: { value: "all", displayName: "All Columns" },
        items: [{ value: "all", displayName: "All Columns" }]
    });
    // "All" mode → globalXxx visible. "0".."N" → per-column overrides visible.
    // Render priority: per-column (non-zero/non-empty) > global > CSS default.
    headerFontSize    = num("headerFontSize",    "Header Font Size",  9);
    headerTextColor   = clr("headerTextColor",   "Header Text Color", "#6b7a99");
    headerBgColor     = clr("headerBgColor",     "Header Background");
    headerFontSize1   = num("headerFontSize1",   "Font Size", 0);
    headerTextColor1  = clr("headerTextColor1",  "Text Color");
    headerBgColor1    = clr("headerBgColor1",    "Background");
    headerFontSize2   = num("headerFontSize2",   "Font Size", 0);
    headerTextColor2  = clr("headerTextColor2",  "Text Color");
    headerBgColor2    = clr("headerBgColor2",    "Background");
    headerFontSize3   = num("headerFontSize3",   "Font Size", 0);
    headerTextColor3  = clr("headerTextColor3",  "Text Color");
    headerBgColor3    = clr("headerBgColor3",    "Background");
    categoryFontSize  = num("categoryFontSize",  "Category Font Size", 11.5);
    categoryColor     = clr("categoryColor",     "Category Color",     "#c8d3e8");
    categoryBgColor   = clr("categoryBgColor",   "Category Background","#1c2333");
    valuesFontSize    = num("valuesFontSize",    "Values Font Size",   13);
    valuesColor       = clr("valuesColor",       "Values Color",       "#f1f5f9");
    valuesBgColor     = clr("valuesBgColor",     "Values Background",  "#1c2333");
    rowGap            = num("rowGap",            "Space Between Rows", 2);
    rowPadding        = num("rowPadding",        "Space Inside Row",   8);
    iconsFontSize     = num("iconsFontSize",     "Icons Font Size",    9);
    iconsColor        = clr("iconsColor",        "Icons Color",        "#ffffff");
    iconsBgColor      = clr("iconsBgColor",      "Icons Background",   "#3b82f6");
    name = "table"; displayName = "Table";
    groups: formattingSettings.Group[] = [
        group("header",   "Header",   [
            this.selectedColumn,
            this.headerFontSize, this.headerTextColor, this.headerBgColor,
            this.headerFontSize1, this.headerTextColor1, this.headerBgColor1,
            this.headerFontSize2, this.headerTextColor2, this.headerBgColor2,
            this.headerFontSize3, this.headerTextColor3, this.headerBgColor3,
        ]),
        group("category", "Category", [this.categoryFontSize, this.categoryColor, this.categoryBgColor]),
        group("values",   "Values",   [this.valuesFontSize, this.valuesColor, this.valuesBgColor]),
        group("spacing",  "Spacing",  [this.rowGap, this.rowPadding]),
        group("icons",    "Icons",    [this.iconsFontSize, this.iconsColor, this.iconsBgColor]),
    ];
}

// ── 9. BEHAVIOR ──
class BehaviorCard extends FormattingSettingsCompositeCard {
    scaleMode = new formattingSettings.ItemDropdown({
        name: "scaleMode", displayName: "Scale Mode",
        value: { value: "auto", displayName: "Auto" },
        items: [
            { value: "auto",  displayName: "Auto" },
            { value: "fixed", displayName: "Fixed" },
        ]
    });
    referenceSize       = num("referenceSize",       "Reference Size (px)", 958);
    fixedScale          = num("fixedScale",          "Fixed Scale",         1.0);
    minScale            = num("minScale",            "Min Scale",           0.3);
    maxScale            = num("maxScale",            "Max Scale",           5.0);
    textScaling         = new formattingSettings.NumUpDown({
        name: "textScaling", displayName: "Text Scaling %",
        description: "0 = text stays at user-set px (chrome still scales). 100 = text scales with the container.",
        value: 100,
        options: {
            minValue: { value: 0,   type: powerbi.visuals.ValidatorType.Min },
            maxValue: { value: 100, type: powerbi.visuals.ValidatorType.Max },
        }
    });
    enableScrollSnap    = bool("enableScrollSnap",    "Enable Scroll Snap",    false);
    enableSnapTolerance = bool("enableSnapTolerance", "Enable Snap Tolerance", false);
    snapTolerance       = num("snapTolerance",       "Snap Tolerance (px)", 20);
    name = "behavior"; displayName = "Behavior";
    groups: formattingSettings.Group[] = [
        group("scaling", "Scaling", [this.scaleMode, this.referenceSize, this.fixedScale, this.minScale, this.maxScale, this.textScaling]),
        group("scroll",  "Scroll",  [this.enableScrollSnap, this.enableSnapTolerance, this.snapTolerance]),
    ];
}

// ══════════ MODEL ══════════

export class SoloCardFormattingModel extends FormattingSettingsModel {
    cardStyle     = new CardStyleCard();
    header        = new HeaderCard();
    hero          = new HeroCard();
    indicators    = new IndicatorsCard();
    progress      = new ProgressCard();
    notifications = new NotificationsCard();
    chart         = new ChartCard();
    table         = new TableCard();
    behavior      = new BehaviorCard();

    cards = [
        this.cardStyle,
        this.header,
        this.hero,
        this.indicators,
        this.progress,
        this.notifications,
        this.chart,
        this.table,
        this.behavior,
    ];
}

// ══════════ Read helpers for visual.ts ══════════

export function clrVal(picker: formattingSettings.ColorPicker): string {
    return (picker?.value as any)?.value ?? "";
}

export function dropVal(dd: formattingSettings.ItemDropdown): string {
    return (dd?.value as any)?.value ?? "";
}
