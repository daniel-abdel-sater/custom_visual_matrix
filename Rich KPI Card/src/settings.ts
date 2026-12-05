"use strict";

import powerbi from "powerbi-visuals-api";
import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";
import FormattingSettingsCompositeCard = formattingSettings.CompositeCard;
import FormattingSettingsModel = formattingSettings.Model;

const FX = powerbi.VisualEnumerationInstanceKinds.ConstantOrRule as number;

// ── Shared alignment items ──
const ALIGN_ITEMS: { value: string; displayName: string }[] = [
    { value: "left",   displayName: "Left"   },
    { value: "center", displayName: "Center" },
    { value: "right",  displayName: "Right"  },
];
const VALIGN_ITEMS: { value: string; displayName: string }[] = [
    { value: "top",    displayName: "Top"    },
    { value: "middle", displayName: "Middle" },
    { value: "bottom", displayName: "Bottom" },
];
const ALIGN_ITEMS_PER: { value: string; displayName: string }[] = [
    { value: "", displayName: "Default" },
    ...ALIGN_ITEMS,
];

const DISPLAY_UNITS_ITEMS: { value: string; displayName: string }[] = [
    { value: "auto",      displayName: "Auto"      },
    { value: "none",      displayName: "None"      },
    { value: "thousands", displayName: "Thousands (K)" },
    { value: "millions",  displayName: "Millions (M)"  },
    { value: "billions",  displayName: "Billions (B)"  },
    { value: "trillions", displayName: "Trillions (T)" },
];
function dispUnitsDD(name: string): formattingSettings.ItemDropdown {
    return new formattingSettings.ItemDropdown({
        name, displayName: "Display Units",
        value: { value: "auto", displayName: "Auto" },
        items: DISPLAY_UNITS_ITEMS,
    });
}

// Reusable factories
function num(name: string, displayName: string, value: number) {
    return new formattingSettings.NumUpDown({ name, displayName, value });
}
function numFX(name: string, displayName: string, value: number) {
    const p = new formattingSettings.NumUpDown({ name, displayName, value, instanceKind: FX });
    (p as any).selector = FX_SELECTOR;  // wildcard selector: enables per-row evaluation via capabilities rule block
    return p;
}
function clr(name: string, displayName: string, value: string = "") {
    return new formattingSettings.ColorPicker({ name, displayName, value: { value }, instanceKind: FX });
}
const FX_SELECTOR = { data: [{ dataViewWildcard: { matchingOption: 0 } }] } as unknown as powerbi.data.Selector;
function clrFX(name: string, displayName: string) {
    return new formattingSettings.ColorPicker({ name, displayName, value: { value: "" }, instanceKind: FX, selector: FX_SELECTOR });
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
            { value: "transparent", displayName: "Transparent" },
        ]
    });
    cardBgEnabled          = bool("cardBgEnabled",         "On Rest Background",        true);
    cardBgColor            = clr("cardBgColor",            "On Rest Background Color",  "");
    cardBgHoverEnabled     = bool("cardBgHoverEnabled",    "On Hover Background",       true);
    cardBgHoverColor       = clr("cardBgHoverColor",       "On Hover Background Color", "");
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
    gradientIntensity      = num("gradientIntensity",      "Border Intensity (Rest)",   40);
    borderIntensityHover   = num("borderIntensityHover",   "Border Intensity (Hover)", 100);
    borderSpreadRest       = num("borderSpreadRest",       "Border Spread (Rest)",      70);
    borderSpreadHover      = num("borderSpreadHover",      "Border Spread (Hover)",     70);
    gradientIntensityRest  = num("gradientIntensityRest",  "Gradient Intensity (Rest)",  30);
    gradientIntensityHover = num("gradientIntensityHover", "Gradient Intensity (Hover)", 30);
    gradientDistance       = num("gradientDistance",       "Gradient Width (Rest)",      30);
    gradientDistanceHover  = num("gradientDistanceHover",  "Gradient Width (Hover)",     56);
    glowIntensityRest      = num("glowIntensityRest",      "Glow Intensity (Rest)",       0);
    glowIntensityHover     = num("glowIntensityHover",     "Glow Intensity (Hover)",    100);
    heroAlign = new formattingSettings.ItemDropdown({
        name: "heroAlign", displayName: "Alignment",
        value: { value: "left", displayName: "Left" },
        items: ALIGN_ITEMS,
    });
    heroVerticalAlign = new formattingSettings.ItemDropdown({
        name: "heroVerticalAlign", displayName: "Vertical Alignment",
        value: { value: "top", displayName: "Top" },
        items: VALIGN_ITEMS,
    });
    name = "cardStyle"; displayName = "Card Style";
    groups: formattingSettings.Group[] = [
        group("general", "General",         [this.colorMode, this.cardBgEnabled, this.cardBgColor, this.cardBgHoverEnabled, this.cardBgHoverColor, this.borderRadius, this.borderWidth, this.borderWidthHover]),
        group("alignment", "Alignment",     [this.heroAlign, this.heroVerticalAlign]),
        group("gradient","Gradient & Glow", [this.position, this.color, this.colorHover,
            this.gradientIntensity, this.borderIntensityHover, this.borderSpreadRest, this.borderSpreadHover,
            this.gradientIntensityRest, this.gradientIntensityHover,
            this.gradientDistance, this.gradientDistanceHover, this.glowIntensityRest, this.glowIntensityHover]),
    ];
}

// ── Padding side selector helper ──
const PAD_SIDE_ITEMS = [
    { value: "top",    displayName: "Top"    },
    { value: "right",  displayName: "Right"  },
    { value: "bottom", displayName: "Bottom" },
    { value: "left",   displayName: "Left"   },
];
const padSideDD = (name: string, displayName: string) =>
    new formattingSettings.ItemDropdown({
        name, displayName,
        value: { value: "top", displayName: "Top" },
        items: PAD_SIDE_ITEMS,
    });

// ── 2. HEADER ──
class HeaderCard extends FormattingSettingsCompositeCard {
    identifierFontSize   = num("identifierFontSize",   "Identifier Font Size", 10);
    identifierColor      = clr("identifierColor",      "Identifier Color");
    titleFontSize        = num("titleFontSize",        "Title Font Size",      11.5);
    titleColor           = clr("titleColor",           "Title Color");
    badgeFontSize        = num("badgeFontSize",        "Badge Font Size",      10.5);
    badgeColor           = clr("badgeColor",           "Badge Color",          "#eab308");
    badgeBgColor         = clr("badgeBgColor",         "Badge Background");
    statusFontSize       = num("statusFontSize",       "Status Font Size",     10.5);
    statusColor          = clr("statusColor",          "Status Color",         "#4ade80");
    statusIndicatorColor = clr("statusIndicatorColor", "Status Indicator",     "#4ade80");
    // Section-level (container) padding (defaults match current hardcoded CSS)
    hdrPadTop    = num("hdrPadTop",    "Top",    9);
    hdrPadRight  = num("hdrPadRight",  "Right",  14);
    hdrPadBottom = num("hdrPadBottom", "Bottom", 8);
    hdrPadLeft   = num("hdrPadLeft",   "Left",   14);
    // Per sub-element padding overrides (-1 = inherit from global)
    identPadTop    = num("identPadTop",    "Pad Top",    0);
    identPadRight  = num("identPadRight",  "Pad Right",  0);
    identPadBottom = num("identPadBottom", "Pad Bottom", 0);
    identPadLeft   = num("identPadLeft",   "Pad Left",   0);
    hdrTitlePadTop    = num("hdrTitlePadTop",    "Pad Top",    0);
    hdrTitlePadRight  = num("hdrTitlePadRight",  "Pad Right",  0);
    hdrTitlePadBottom = num("hdrTitlePadBottom", "Pad Bottom", 0);
    hdrTitlePadLeft   = num("hdrTitlePadLeft",   "Pad Left",   0);
    badgePadTop    = num("badgePadTop",    "Pad Top",    3);
    badgePadRight  = num("badgePadRight",  "Pad Right",  8);
    badgePadBottom = num("badgePadBottom", "Pad Bottom", 3);
    badgePadLeft   = num("badgePadLeft",   "Pad Left",   8);
    statusPadTop    = num("statusPadTop",    "Pad Top",    0);
    statusPadRight  = num("statusPadRight",  "Pad Right",  0);
    statusPadBottom = num("statusPadBottom", "Pad Bottom", 0);
    statusPadLeft   = num("statusPadLeft",   "Pad Left",   0);
    // Padding side selectors (one per context — gates which value input is shown)
    selectedHdrPad      = padSideDD("selectedHdrPad",      "Padding Side");
    selectedIdentPad    = padSideDD("selectedIdentPad",    "Padding Side");
    selectedHdrTitlePad = padSideDD("selectedHdrTitlePad", "Padding Side");
    selectedBadgePad    = padSideDD("selectedBadgePad",    "Padding Side");
    selectedStatusPad   = padSideDD("selectedStatusPad",   "Padding Side");
    name = "header"; displayName = "Header";
    groups: formattingSettings.Group[] = [
        group("padding",    "Padding",    [
            this.selectedHdrPad,
            this.hdrPadTop, this.hdrPadRight, this.hdrPadBottom, this.hdrPadLeft]),
        group("identifier", "Identifier", [this.identifierFontSize, this.identifierColor,
                                           this.selectedIdentPad,
                                           this.identPadTop, this.identPadRight, this.identPadBottom, this.identPadLeft]),
        group("title",      "Title",      [this.titleFontSize, this.titleColor,
                                           this.selectedHdrTitlePad,
                                           this.hdrTitlePadTop, this.hdrTitlePadRight, this.hdrTitlePadBottom, this.hdrTitlePadLeft]),
        group("badge",      "Badge",      [this.badgeFontSize, this.badgeColor, this.badgeBgColor,
                                           this.selectedBadgePad,
                                           this.badgePadTop, this.badgePadRight, this.badgePadBottom, this.badgePadLeft]),
        group("status",     "Status",     [this.statusFontSize, this.statusColor, this.statusIndicatorColor,
                                           this.selectedStatusPad,
                                           this.statusPadTop, this.statusPadRight, this.statusPadBottom, this.statusPadLeft]),
    ];
}

// ── 3. HERO CONTENT ──
class HeroCard extends FormattingSettingsCompositeCard {
    mainTitleFontSize = num("mainTitleFontSize", "Main Title Font Size", 16.5);
    mainTitleColor    = clr("mainTitleColor",    "Main Title Color");
    kpiFontSize       = num("kpiFontSize",       "KPI Font Size",        31);
    kpiColor          = clr("kpiColor",          "KPI Color");
    // Ring mode. "auto" draws the donut only when the KPI field is percent-formatted;
    // "number" is the plain value the card has always shown.
    kpiStyle = new formattingSettings.ItemDropdown({
        name: "kpiStyle", displayName: "KPI Value Style",
        value: { value: "auto", displayName: "Auto (ring for %)" },
        items: [
            { value: "auto",   displayName: "Auto (ring for %)" },
            { value: "number", displayName: "Number" },
        ]
    });
    ringSize       = num("ringSize",      "Ring Size",      96);
    ringThickness  = num("ringThickness", "Ring Thickness", 10);
    ringColor      = clr("ringColor",     "Ring Color");
    ringTrackColor = clr("ringTrackColor","Ring Track Color");
    ringRoundCaps  = bool("ringRoundCaps","Rounded Ring Ends", true);
    label1FontSize    = num("label1FontSize",    "Label 1 Font Size",    11);
    label1Color       = clr("label1Color",       "Label 1 Color");
    label2FontSize    = num("label2FontSize",    "Label 2 Font Size",    11);
    label2Color       = clr("label2Color",       "Label 2 Color");
    descFontSize      = num("descFontSize",      "Description Font Size",11.5);
    descColor         = clr("descColor",         "Description Color");
    kpiDispUnits       = dispUnitsDD("kpiDispUnits");
    mainTitleDispUnits = dispUnitsDD("mainTitleDispUnits");
    label1DispUnits    = dispUnitsDD("label1DispUnits");
    label2DispUnits    = dispUnitsDD("label2DispUnits");
    // Per sub-element padding (defaults match current CSS values)
    mainTitlePadTop    = num("mainTitlePadTop",    "Pad Top",    0);
    mainTitlePadRight  = num("mainTitlePadRight",  "Pad Right",  0);
    mainTitlePadBottom = num("mainTitlePadBottom", "Pad Bottom", 0);
    mainTitlePadLeft   = num("mainTitlePadLeft",   "Pad Left",   0);
    kpiPadTop    = num("kpiPadTop",    "Pad Top",    4);
    kpiPadRight  = num("kpiPadRight",  "Pad Right",  0);
    kpiPadBottom = num("kpiPadBottom", "Pad Bottom", 0);
    kpiPadLeft   = num("kpiPadLeft",   "Pad Left",   0);
    label1PadTop    = num("label1PadTop",    "Pad Top",    0);
    label1PadRight  = num("label1PadRight",  "Pad Right",  0);
    label1PadBottom = num("label1PadBottom", "Pad Bottom", 0);
    label1PadLeft   = num("label1PadLeft",   "Pad Left",   0);
    label2PadTop    = num("label2PadTop",    "Pad Top",    0);
    label2PadRight  = num("label2PadRight",  "Pad Right",  0);
    label2PadBottom = num("label2PadBottom", "Pad Bottom", 0);
    label2PadLeft   = num("label2PadLeft",   "Pad Left",   0);
    descPadTop    = num("descPadTop",    "Pad Top",    0);
    descPadRight  = num("descPadRight",  "Pad Right",  0);
    descPadBottom = num("descPadBottom", "Pad Bottom", 0);
    descPadLeft   = num("descPadLeft",   "Pad Left",   0);
    // Padding side selectors
    selectedMainTitlePad = padSideDD("selectedMainTitlePad", "Padding Side");
    selectedKpiPad       = padSideDD("selectedKpiPad",       "Padding Side");
    selectedLabel1Pad    = padSideDD("selectedLabel1Pad",    "Padding Side");
    selectedLabel2Pad    = padSideDD("selectedLabel2Pad",    "Padding Side");
    selectedDescPad      = padSideDD("selectedDescPad",      "Padding Side");
    name = "hero"; displayName = "Hero Content";
    groups: formattingSettings.Group[] = [
        group("mainTitle",  "Main Title",  [this.mainTitleFontSize, this.mainTitleColor, this.mainTitleDispUnits,
                                            this.selectedMainTitlePad,
                                            this.mainTitlePadTop, this.mainTitlePadRight, this.mainTitlePadBottom, this.mainTitlePadLeft]),
        group("kpi",        "KPI Value",   [this.kpiFontSize, this.kpiColor, this.kpiDispUnits,
                                            this.kpiStyle, this.ringSize, this.ringThickness,
                                            this.ringColor, this.ringTrackColor, this.ringRoundCaps,
                                            this.selectedKpiPad,
                                            this.kpiPadTop, this.kpiPadRight, this.kpiPadBottom, this.kpiPadLeft]),
        group("label1",     "Label 1",     [this.label1FontSize, this.label1Color, this.label1DispUnits,
                                            this.selectedLabel1Pad,
                                            this.label1PadTop, this.label1PadRight, this.label1PadBottom, this.label1PadLeft]),
        group("label2",     "Label 2",     [this.label2FontSize, this.label2Color, this.label2DispUnits,
                                            this.selectedLabel2Pad,
                                            this.label2PadTop, this.label2PadRight, this.label2PadBottom, this.label2PadLeft]),
        group("description","Description", [this.descFontSize, this.descColor,
                                            this.selectedDescPad,
                                            this.descPadTop, this.descPadRight, this.descPadBottom, this.descPadLeft]),
    ];
}

// ── 4. INDICATORS ──
const ARROW_STYLE_ITEMS: { value: string; displayName: string }[] = [
    { value: "triangles",     displayName: "Filled Triangles ▲▼" },
    { value: "triangles-sm",  displayName: "Small Triangles ▴▾" },
    { value: "triangles-out", displayName: "Outlined Triangles △▽" },
    { value: "chevron",       displayName: "Chevrons ∧∨" },
    { value: "arrows",        displayName: "Arrows ↑↓" },
    { value: "arrows-bold",   displayName: "Bold Arrows ⬆⬇" },
    { value: "arrows-dbl",    displayName: "Double Arrows ⇑⇓" },
    { value: "arrows-long",   displayName: "Long Arrows ⇧⇩" },
    { value: "arrows-diag",   displayName: "Diagonal ↗↘" },
    { value: "arrows-rotate", displayName: "Rotate ↻↺" },
    { value: "plus-minus",    displayName: "Plus / Minus +−" },
    { value: "caret",         displayName: "Caret ^v" },
    { value: "bars-dbl",      displayName: "Double Lines ⇈⇊" },
    { value: "circle",        displayName: "Circle ⊕⊖" },
    { value: "dot",           displayName: "Dot ●" },
    { value: "square",        displayName: "Square ■" },
    { value: "star",          displayName: "Star ★☆" },
    { value: "flag",          displayName: "Flag ⚑⚐" },
    { value: "delta",         displayName: "Delta Δ▽" },
    { value: "bold-diag",     displayName: "Diagonal Bold ➚➘" },
    { value: "arrows-curved", displayName: "Curved ⤴⤵" },
    { value: "check-x",       displayName: "Check / X ✓✗" },
    { value: "wedge",         displayName: "Wedge ⋀⋁" },
    { value: "arrows-bar",    displayName: "Arrow Bar ↟↡" },
    { value: "pointer",       displayName: "Pointer ▶◀" },
    { value: "svg-solid-arrow",  displayName: "Solid Arrow (anim)" },
    { value: "svg-trend-line",   displayName: "Trend Line (anim)" },
    { value: "svg-bars",         displayName: "Bar Chart (anim)" },
    { value: "svg-circle-arrow", displayName: "Circle Arrow (anim)" },
    { value: "svg-chevron-dbl",  displayName: "Dbl Chevron (anim)" },
    { value: "svg-curve",        displayName: "Smooth Curve (anim)" },
    { value: "svg-trend-arrow",  displayName: "Trend Arrow (anim)" },
    { value: "svg-glow-trend",   displayName: "Glow Trend (anim)" },
    { value: "svg-neon-scan",    displayName: "Neon Scan (anim)" },
    { value: "svg-glow-kpi",     displayName: "Glow KPI (anim)" },
    { value: "svg-glow-dot",     displayName: "Glow Dot (anim)" },
    { value: "none",          displayName: "None" },
];
const ARROW_STYLE_ITEMS_PER: { value: string; displayName: string }[] = [
    { value: "", displayName: "Use Global" },
    ...ARROW_STYLE_ITEMS,
];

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
            { value: "i5",  displayName: "Indicator 5" },
            { value: "i6",  displayName: "Indicator 6" },
            { value: "i7",  displayName: "Indicator 7" },
            { value: "i8",  displayName: "Indicator 8" },
            { value: "i9",  displayName: "Indicator 9" },
            { value: "i10", displayName: "Indicator 10" },
        ]
    });
    // Global defaults (applied to all indicators unless overridden per-slot below)
    globalAutoStyle     = bool("globalAutoStyle",    "Color by Direction", true);
    globalFontSize      = num("globalFontSize",      "Value Font Size", 10.5);
    globalTextColor     = clr("globalTextColor",     "Text Color");
    globalLabelFontSize = num("globalLabelFontSize", "Label Font Size", 9.5);
    globalLabelColor    = clr("globalLabelColor",    "Label Color");
    globalBgColor       = clr("globalBgColor",       "Background");
    globalShowLabel     = bool("globalShowLabel",    "Show Label",       true);
    globalInvertDir     = bool("globalInvertDir",    "Invert Direction", false);
    globalArrowStyle    = new formattingSettings.ItemDropdown({
        name: "globalArrowStyle", displayName: "Arrow Style",
        value: { value: "triangles", displayName: "Filled Triangles ▲▼" },
        items: ARROW_STYLE_ITEMS,
    });
    columns             = num("columns",             "Columns",          2);
    selectedColWidth    = new formattingSettings.ItemDropdown({
        name: "selectedColWidth", displayName: "Column Width",
        value: { value: "col1", displayName: "Col 1" },
        items: [
            { value: "col1",  displayName: "Col 1"  },
            { value: "col2",  displayName: "Col 2"  },
            { value: "col3",  displayName: "Col 3"  },
            { value: "col4",  displayName: "Col 4"  },
            { value: "col5",  displayName: "Col 5"  },
            { value: "col6",  displayName: "Col 6"  },
            { value: "col7",  displayName: "Col 7"  },
            { value: "col8",  displayName: "Col 8"  },
            { value: "col9",  displayName: "Col 9"  },
            { value: "col10", displayName: "Col 10" },
        ],
    });
    colWidth1  = num("colWidth1",  "Width", 0);
    colWidth2  = num("colWidth2",  "Width", 0);
    colWidth3  = num("colWidth3",  "Width", 0);
    colWidth4  = num("colWidth4",  "Width", 0);
    colWidth5  = num("colWidth5",  "Width", 0);
    colWidth6  = num("colWidth6",  "Width", 0);
    colWidth7  = num("colWidth7",  "Width", 0);
    colWidth8  = num("colWidth8",  "Width", 0);
    colWidth9  = num("colWidth9",  "Width", 0);
    colWidth10 = num("colWidth10", "Width", 0);
    fitToColumn = bool("fitToColumn", "Fit to Column", false);
    // Per-slot overrides — defaults are sentinel ("unset") so they fall through to
    // globalXxx. Numeric 0 = unset; color "" = unset; invertDir false = inherit
    // global (set true only to override-flip a single indicator).
    fontSize1 = num("fontSize1", "Value Font Size", 0);
    textColor1 = clr("textColor1", "Text Color");
    labelFontSize1 = num("labelFontSize1", "Label Font Size", 0);
    labelColor1 = clr("labelColor1", "Label Color");
    bgColor1 = clr("bgColor1", "Background");
    invertDir1 = bool("invertDir1", "Invert Direction", false);
    showLabel1 = bool("showLabel1", "Show Label", true);
    arrowStyle1 = new formattingSettings.ItemDropdown({ name: "arrowStyle1", displayName: "Arrow Style", value: { value: "", displayName: "Use Global" }, items: ARROW_STYLE_ITEMS_PER });
    fontSize2 = num("fontSize2", "Value Font Size", 0);
    textColor2 = clr("textColor2", "Text Color");
    labelFontSize2 = num("labelFontSize2", "Label Font Size", 0);
    labelColor2 = clr("labelColor2", "Label Color");
    bgColor2 = clr("bgColor2", "Background");
    invertDir2 = bool("invertDir2", "Invert Direction", false);
    showLabel2 = bool("showLabel2", "Show Label", true);
    arrowStyle2 = new formattingSettings.ItemDropdown({ name: "arrowStyle2", displayName: "Arrow Style", value: { value: "", displayName: "Use Global" }, items: ARROW_STYLE_ITEMS_PER });
    fontSize3 = num("fontSize3", "Value Font Size", 0);
    textColor3 = clr("textColor3", "Text Color");
    labelFontSize3 = num("labelFontSize3", "Label Font Size", 0);
    labelColor3 = clr("labelColor3", "Label Color");
    bgColor3 = clr("bgColor3", "Background");
    invertDir3 = bool("invertDir3", "Invert Direction", false);
    showLabel3 = bool("showLabel3", "Show Label", true);
    arrowStyle3 = new formattingSettings.ItemDropdown({ name: "arrowStyle3", displayName: "Arrow Style", value: { value: "", displayName: "Use Global" }, items: ARROW_STYLE_ITEMS_PER });
    fontSize4 = num("fontSize4", "Value Font Size", 0);
    textColor4 = clr("textColor4", "Text Color");
    labelFontSize4 = num("labelFontSize4", "Label Font Size", 0);
    labelColor4 = clr("labelColor4", "Label Color");
    bgColor4 = clr("bgColor4", "Background");
    invertDir4 = bool("invertDir4", "Invert Direction", false);
    showLabel4 = bool("showLabel4", "Show Label", true);
    arrowStyle4 = new formattingSettings.ItemDropdown({ name: "arrowStyle4", displayName: "Arrow Style", value: { value: "", displayName: "Use Global" }, items: ARROW_STYLE_ITEMS_PER });
    fontSize5 = num("fontSize5", "Value Font Size", 0);
    textColor5 = clr("textColor5", "Text Color");
    labelFontSize5 = num("labelFontSize5", "Label Font Size", 0);
    labelColor5 = clr("labelColor5", "Label Color");
    bgColor5 = clr("bgColor5", "Background");
    invertDir5 = bool("invertDir5", "Invert Direction", false);
    showLabel5 = bool("showLabel5", "Show Label", true);
    arrowStyle5 = new formattingSettings.ItemDropdown({ name: "arrowStyle5", displayName: "Arrow Style", value: { value: "", displayName: "Use Global" }, items: ARROW_STYLE_ITEMS_PER });
    fontSize6 = num("fontSize6", "Value Font Size", 0);
    textColor6 = clr("textColor6", "Text Color");
    labelFontSize6 = num("labelFontSize6", "Label Font Size", 0);
    labelColor6 = clr("labelColor6", "Label Color");
    bgColor6 = clr("bgColor6", "Background");
    invertDir6 = bool("invertDir6", "Invert Direction", false);
    showLabel6 = bool("showLabel6", "Show Label", true);
    arrowStyle6 = new formattingSettings.ItemDropdown({ name: "arrowStyle6", displayName: "Arrow Style", value: { value: "", displayName: "Use Global" }, items: ARROW_STYLE_ITEMS_PER });
    fontSize7 = num("fontSize7", "Value Font Size", 0);
    textColor7 = clr("textColor7", "Text Color");
    labelFontSize7 = num("labelFontSize7", "Label Font Size", 0);
    labelColor7 = clr("labelColor7", "Label Color");
    bgColor7 = clr("bgColor7", "Background");
    invertDir7 = bool("invertDir7", "Invert Direction", false);
    showLabel7 = bool("showLabel7", "Show Label", true);
    arrowStyle7 = new formattingSettings.ItemDropdown({ name: "arrowStyle7", displayName: "Arrow Style", value: { value: "", displayName: "Use Global" }, items: ARROW_STYLE_ITEMS_PER });
    fontSize8 = num("fontSize8", "Value Font Size", 0);
    textColor8 = clr("textColor8", "Text Color");
    labelFontSize8 = num("labelFontSize8", "Label Font Size", 0);
    labelColor8 = clr("labelColor8", "Label Color");
    bgColor8 = clr("bgColor8", "Background");
    invertDir8 = bool("invertDir8", "Invert Direction", false);
    showLabel8 = bool("showLabel8", "Show Label", true);
    arrowStyle8 = new formattingSettings.ItemDropdown({ name: "arrowStyle8", displayName: "Arrow Style", value: { value: "", displayName: "Use Global" }, items: ARROW_STYLE_ITEMS_PER });
    fontSize9 = num("fontSize9", "Value Font Size", 0);
    textColor9 = clr("textColor9", "Text Color");
    labelFontSize9 = num("labelFontSize9", "Label Font Size", 0);
    labelColor9 = clr("labelColor9", "Label Color");
    bgColor9 = clr("bgColor9", "Background");
    invertDir9 = bool("invertDir9", "Invert Direction", false);
    showLabel9 = bool("showLabel9", "Show Label", true);
    arrowStyle9 = new formattingSettings.ItemDropdown({ name: "arrowStyle9", displayName: "Arrow Style", value: { value: "", displayName: "Use Global" }, items: ARROW_STYLE_ITEMS_PER });
    fontSize10 = num("fontSize10", "Value Font Size", 0);
    textColor10 = clr("textColor10", "Text Color");
    labelFontSize10 = num("labelFontSize10", "Label Font Size", 0);
    labelColor10 = clr("labelColor10", "Label Color");
    bgColor10 = clr("bgColor10", "Background");
    invertDir10 = bool("invertDir10", "Invert Direction", false);
    showLabel10 = bool("showLabel10", "Show Label", true);
    arrowStyle10 = new formattingSettings.ItemDropdown({ name: "arrowStyle10", displayName: "Arrow Style", value: { value: "", displayName: "Use Global" }, items: ARROW_STYLE_ITEMS_PER });
    autoStyle1  = bool("autoStyle1",  "Color by Direction", true);
    autoStyle2  = bool("autoStyle2",  "Color by Direction", true);
    autoStyle3  = bool("autoStyle3",  "Color by Direction", true);
    autoStyle4  = bool("autoStyle4",  "Color by Direction", true);
    autoStyle5  = bool("autoStyle5",  "Color by Direction", true);
    autoStyle6  = bool("autoStyle6",  "Color by Direction", true);
    autoStyle7  = bool("autoStyle7",  "Color by Direction", true);
    autoStyle8  = bool("autoStyle8",  "Color by Direction", true);
    autoStyle9  = bool("autoStyle9",  "Color by Direction", true);
    autoStyle10 = bool("autoStyle10", "Color by Direction", true);
    // Gap between chips (default matches current CSS: 7px)
    chipRowGap = num("chipRowGap", "Row Gap",    7);
    chipColGap = num("chipColGap", "Column Gap", 7);
    dispUnits1  = dispUnitsDD("dispUnits1");
    dispUnits2  = dispUnitsDD("dispUnits2");
    dispUnits3  = dispUnitsDD("dispUnits3");
    dispUnits4  = dispUnitsDD("dispUnits4");
    dispUnits5  = dispUnitsDD("dispUnits5");
    dispUnits6  = dispUnitsDD("dispUnits6");
    dispUnits7  = dispUnitsDD("dispUnits7");
    dispUnits8  = dispUnitsDD("dispUnits8");
    dispUnits9  = dispUnitsDD("dispUnits9");
    dispUnits10 = dispUnitsDD("dispUnits10");
    name = "indicators"; displayName = "Indicators";
    // Single group containing the selector + ALL slices. Visibility is gated per-slice
    // in getFormattingModel(): when "all" is picked, only the globalXxx slices show;
    // when "i1"-"i10" is picked, only that slot's slices show. Priority at render time:
    // per-slot value (if set) > global value (if set) > hardcoded default.
    groups: formattingSettings.Group[] = [
        group("config", "Configuration", [
            this.selectedIndicator,
            this.globalAutoStyle,
            this.globalFontSize, this.globalTextColor, this.globalLabelFontSize, this.globalLabelColor, this.globalBgColor, this.globalShowLabel, this.globalInvertDir, this.globalArrowStyle, this.columns,
            this.selectedColWidth, this.colWidth1, this.colWidth2, this.colWidth3, this.colWidth4, this.colWidth5, this.colWidth6, this.colWidth7, this.colWidth8, this.colWidth9, this.colWidth10, this.fitToColumn,
            this.chipRowGap, this.chipColGap,
            this.autoStyle1,  this.fontSize1,  this.textColor1,  this.labelFontSize1,  this.labelColor1,  this.bgColor1,  this.invertDir1,  this.showLabel1,  this.arrowStyle1,  this.dispUnits1,
            this.autoStyle2,  this.fontSize2,  this.textColor2,  this.labelFontSize2,  this.labelColor2,  this.bgColor2,  this.invertDir2,  this.showLabel2,  this.arrowStyle2,  this.dispUnits2,
            this.autoStyle3,  this.fontSize3,  this.textColor3,  this.labelFontSize3,  this.labelColor3,  this.bgColor3,  this.invertDir3,  this.showLabel3,  this.arrowStyle3,  this.dispUnits3,
            this.autoStyle4,  this.fontSize4,  this.textColor4,  this.labelFontSize4,  this.labelColor4,  this.bgColor4,  this.invertDir4,  this.showLabel4,  this.arrowStyle4,  this.dispUnits4,
            this.autoStyle5,  this.fontSize5,  this.textColor5,  this.labelFontSize5,  this.labelColor5,  this.bgColor5,  this.invertDir5,  this.showLabel5,  this.arrowStyle5,  this.dispUnits5,
            this.autoStyle6,  this.fontSize6,  this.textColor6,  this.labelFontSize6,  this.labelColor6,  this.bgColor6,  this.invertDir6,  this.showLabel6,  this.arrowStyle6,  this.dispUnits6,
            this.autoStyle7,  this.fontSize7,  this.textColor7,  this.labelFontSize7,  this.labelColor7,  this.bgColor7,  this.invertDir7,  this.showLabel7,  this.arrowStyle7,  this.dispUnits7,
            this.autoStyle8,  this.fontSize8,  this.textColor8,  this.labelFontSize8,  this.labelColor8,  this.bgColor8,  this.invertDir8,  this.showLabel8,  this.arrowStyle8,  this.dispUnits8,
            this.autoStyle9,  this.fontSize9,  this.textColor9,  this.labelFontSize9,  this.labelColor9,  this.bgColor9,  this.invertDir9,  this.showLabel9,  this.arrowStyle9,  this.dispUnits9,
            this.autoStyle10, this.fontSize10, this.textColor10, this.labelFontSize10, this.labelColor10, this.bgColor10, this.invertDir10, this.showLabel10, this.arrowStyle10, this.dispUnits10,
        ]),
    ];
}

// ── 5. PROGRESS BAR ──
class ProgressCard extends FormattingSettingsCompositeCard {
    labelFontSize  = num("labelFontSize",  "Target Label Font Size", 11);
    labelColor     = clr("labelColor",     "Target Label Color");
    valueFontSize  = num("valueFontSize",  "Target Value Font Size", 11);
    valueColor     = clr("valueColor",     "Target Value Color");
    goalFontSize   = num("goalFontSize",   "Target Goal Font Size",  11);
    goalColor      = clr("goalColor",      "Target Goal Color");
    goalDispUnits  = dispUnitsDD("goalDispUnits");
    barHeight      = num("barHeight",      "Bar Height",             6);
    barColor       = clr("barColor",       "Bar Color",              "#3b82f6");
    barBgColor     = clr("barBgColor",     "Bar Background");
    gradSmooth     = bool("gradSmooth",    "Smooth Blend",           false);
    markerFontSize = num("markerFontSize", "Marker Font Size",       11);
    markerColor    = clr("markerColor",    "Marker Color",           "#f97316");
    name = "progress"; displayName = "Progress Bar";
    groups: formattingSettings.Group[] = [
        group("bar", "Bar", [
            this.barHeight,
            this.barColor, this.barBgColor,
            this.gradSmooth,
        ]),
        group("marker", "Marker", [this.markerFontSize, this.markerColor]),
        group("labels", "Labels", [
            this.labelFontSize, this.labelColor,
            this.valueFontSize, this.valueColor,
            this.goalFontSize, this.goalColor, this.goalDispUnits,
        ]),
    ];
}

// ── 6. NOTIFICATIONS ──
class NotificationsCard extends FormattingSettingsCompositeCard {
    alertIndicatorFontSize = num("alertIndicatorFontSize", "Alert Indicator Font Size", 11);
    alertCountColor        = clr("alertCountColor",        "Alert Count Color",         "#f87171");
    alertBgColor          = clr("alertBgColor",          "Alert Background");
    alertTextColor        = clr("alertTextColor",        "Alert Text Color",        "#fca5a5");
    alertPanelBgColor     = clr("alertPanelBgColor",     "Alert Panel BG");
    alertPanelHeaderColor = clr("alertPanelHeaderColor", "Alert Panel Header");
    alertRowLabelColor    = clr("alertRowLabelColor",    "Alert Row Label");
    warningIndicatorFontSize = num("warningIndicatorFontSize", "Warning Indicator Font Size", 11);
    warningCountColor     = clr("warningCountColor",     "Warning Count Color",     "#fbbf24");
    warningTextColor      = clr("warningTextColor",      "Warning Text Color",      "#fbbf24");
    warningBgColor        = clr("warningBgColor",        "Warning Background");
    warningPanelBgColor   = clr("warningPanelBgColor",   "Warning Panel BG");
    warningPanelHeaderColor = clr("warningPanelHeaderColor", "Warning Panel Header");
    warningRowLabelColor  = clr("warningRowLabelColor",  "Warning Row Label");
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

const BAR_TYPES: { value: string; displayName: string }[] = [
    { value: "clustered", displayName: "Clustered" },
    { value: "stacked",   displayName: "Stacked"   },
    { value: "mix",       displayName: "Mix"        },
];

// ── 7. CHART ──
class ChartCard extends FormattingSettingsCompositeCard {
    titleFontSize  = num("titleFontSize",  "Title Font Size", 9);
    titleColor     = clr("titleColor",     "Title Color");
    showLegend     = bool("showLegend",    "Show Legend",      true);
    legendFontSize = num("legendFontSize", "Legend Font Size", 8.5);

    // ── Series (Line) ──
    selectedSeries = new formattingSettings.ItemDropdown({
        name: "selectedSeries", displayName: "Configure Series",
        value: { value: "all", displayName: "All Series" },
        items: [{ value: "all", displayName: "All Series" }]
    });
    globalLineColor    = clr("globalLineColor", "Line Color");
    globalLineStyle    = new formattingSettings.ItemDropdown({ name: "globalLineStyle", displayName: "Line Style", value: { value: "solid", displayName: "Solid" }, items: LINE_STYLES });
    globalAreaOpacity  = num("globalAreaOpacity", "Area Opacity %", 20);
    lineSecondYAxisAll = bool("lineSecondYAxisAll", "Second Y-Axis", true);
    lineColor1         = clr("lineColor1",  "Line Color");
    lineStyle1         = new formattingSettings.ItemDropdown({ name: "lineStyle1", displayName: "Line Style", value: { value: "auto", displayName: "Auto (Inherit)" }, items: LINE_STYLES_PER_SLOT });
    areaOpacity1       = num("areaOpacity1",  "Area Opacity %", 0);
    followGlowColor1   = bool("followGlowColor1", "Follow Glow Color", false);
    lineSecondYAxis1   = bool("lineSecondYAxis1",  "Second Y-Axis", true);
    lineColor2         = clr("lineColor2",  "Line Color");
    lineStyle2         = new formattingSettings.ItemDropdown({ name: "lineStyle2", displayName: "Line Style", value: { value: "auto", displayName: "Auto (Inherit)" }, items: LINE_STYLES_PER_SLOT });
    areaOpacity2       = num("areaOpacity2",  "Area Opacity %", 0);
    followGlowColor2   = bool("followGlowColor2", "Follow Glow Color", false);
    lineSecondYAxis2   = bool("lineSecondYAxis2",  "Second Y-Axis", true);
    lineColor3         = clr("lineColor3",  "Line Color");
    lineStyle3         = new formattingSettings.ItemDropdown({ name: "lineStyle3", displayName: "Line Style", value: { value: "auto", displayName: "Auto (Inherit)" }, items: LINE_STYLES_PER_SLOT });
    areaOpacity3       = num("areaOpacity3",  "Area Opacity %", 0);
    followGlowColor3   = bool("followGlowColor3", "Follow Glow Color", false);
    lineSecondYAxis3   = bool("lineSecondYAxis3",  "Second Y-Axis", true);
    lineDispUnits1     = dispUnitsDD("lineDispUnits1");
    lineDispUnits2     = dispUnitsDD("lineDispUnits2");
    lineDispUnits3     = dispUnitsDD("lineDispUnits3");

    // ── Bars ──
    selectedBar = new formattingSettings.ItemDropdown({
        name: "selectedBar", displayName: "Selected Bar",
        value: { value: "all", displayName: "All Bars" },
        items: [
            { value: "all",  displayName: "All Bars" },
            { value: "bar1", displayName: "Bar 1" },
            { value: "bar2", displayName: "Bar 2" },
            { value: "bar3", displayName: "Bar 3" },
        ]
    });
    globalBarColor    = clr("globalBarColor",   "Bar Color");
    globalBarOpacity  = num("globalBarOpacity",  "Bar Opacity %", 80);
    globalBarWidth    = num("globalBarWidth",    "Bar Width %",   80);
    globalBarType     = new formattingSettings.ItemDropdown({
        name: "globalBarType", displayName: "Bar Type",
        value: { value: "clustered", displayName: "Clustered" },
        items: BAR_TYPES,
    });
    barTypePattern    = new formattingSettings.TextInput({
        name: "barTypePattern", displayName: "Mix Pattern",
        placeholder: "e.g. 2 1 1",
        value: "",
    });
    barSecondYAxisAll = bool("barSecondYAxisAll","Secondary Y-Axis", false);
    upperRadius       = num("upperRadius",       "Upper Radius",    5);
    lowerRadius       = num("lowerRadius",       "Lower Radius",    0);
    barColor1              = clr("barColor1",           "Bar Color");
    barOpacity1            = num("barOpacity1",          "Bar Opacity %", 0);
    barWidth1              = num("barWidth1",            "Bar Width %",    0);
    followGlowColorBar1    = bool("followGlowColorBar1", "Follow Glow Color", false);
    barSecondYAxis1        = bool("barSecondYAxis1",     "Secondary Y-Axis", false);
    upperRadius1           = num("upperRadius1",         "Upper Radius",   -1);
    lowerRadius1           = num("lowerRadius1",         "Lower Radius",   -1);
    barColor2              = clr("barColor2",           "Bar Color");
    barOpacity2            = num("barOpacity2",          "Bar Opacity %", 0);
    barWidth2              = num("barWidth2",            "Bar Width %",    0);
    followGlowColorBar2    = bool("followGlowColorBar2", "Follow Glow Color", false);
    barSecondYAxis2        = bool("barSecondYAxis2",     "Secondary Y-Axis", false);
    upperRadius2           = num("upperRadius2",         "Upper Radius",   -1);
    lowerRadius2           = num("lowerRadius2",         "Lower Radius",   -1);
    barColor3              = clr("barColor3",           "Bar Color");
    barOpacity3            = num("barOpacity3",          "Bar Opacity %", 0);
    barWidth3              = num("barWidth3",            "Bar Width %",    0);
    followGlowColorBar3    = bool("followGlowColorBar3", "Follow Glow Color", false);
    barSecondYAxis3        = bool("barSecondYAxis3",     "Secondary Y-Axis", false);
    upperRadius3           = num("upperRadius3",         "Upper Radius",   -1);
    lowerRadius3           = num("lowerRadius3",         "Lower Radius",   -1);
    barDispUnits1          = dispUnitsDD("barDispUnits1");
    barDispUnits2          = dispUnitsDD("barDispUnits2");
    barDispUnits3          = dispUnitsDD("barDispUnits3");

    // ── Axes ──
    showXAxis        = bool("showXAxis",       "Show X Axis",         false);
    showYAxis        = bool("showYAxis",       "Show Y Axis",         false);
    showXLabels      = bool("showXLabels",     "Show X Labels",       false);
    xLabelSize       = num("xLabelSize",       "X Label Size",        7);
    showYLabels      = bool("showYLabels",     "Show Y Labels",       false);
    yLabelSize       = num("yLabelSize",       "Y Label Size",        7);
    showSecondYLabel = bool("showSecondYLabel","Second Y-Axis Label",  true);
    showSecondYLine  = bool("showSecondYLine", "Second Y-Axis Line",   true);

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
    chartHeight  = num("chartHeight",  "Chart Height (0=fill)", 0);
    chartGapH = num("chartGapH", "Horizontal Spacing", 10);
    chartGapV = num("chartGapV", "Vertical Spacing",   20);
    enableDrill     = bool("enableDrill",     "Enable Drill",       true);
    enableAnimation = bool("enableAnimation", "Enable Animation",   true);
    lineDrawSpeed   = num("lineDrawSpeed",    "Line Draw Speed (ms)",  600);
    lineEraseSpeed  = num("lineEraseSpeed",   "Line Erase Speed (ms)", 300);
    barResizeSpeed  = num("barResizeSpeed",   "Bar Resize Speed (ms)", 400);
    categorySpace   = num("categorySpace",   "Category Space %",      20);
    barOverlap      = num("barOverlap",      "Bar Overlap %",          0);
    name = "chart"; displayName = "Chart";
    groups: formattingSettings.Group[] = [
        group("title",  "Title",  [this.titleFontSize, this.titleColor]),
        group("legend", "Legend", [this.showLegend, this.legendFontSize]),
        group("series", "Series", [
            this.selectedSeries,
            this.globalLineColor, this.globalLineStyle, this.globalAreaOpacity, this.lineSecondYAxisAll,
            this.lineColor1, this.lineStyle1, this.areaOpacity1, this.followGlowColor1, this.lineSecondYAxis1, this.lineDispUnits1,
            this.lineColor2, this.lineStyle2, this.areaOpacity2, this.followGlowColor2, this.lineSecondYAxis2, this.lineDispUnits2,
            this.lineColor3, this.lineStyle3, this.areaOpacity3, this.followGlowColor3, this.lineSecondYAxis3, this.lineDispUnits3,
        ]),
        group("bars", "Bars", [
            this.selectedBar,
            this.globalBarColor, this.globalBarOpacity, this.globalBarWidth, this.globalBarType, this.barTypePattern, this.barSecondYAxisAll,
            this.upperRadius, this.lowerRadius,
            this.barColor1, this.barOpacity1, this.barWidth1, this.followGlowColorBar1, this.barSecondYAxis1, this.upperRadius1, this.lowerRadius1, this.barDispUnits1,
            this.barColor2, this.barOpacity2, this.barWidth2, this.followGlowColorBar2, this.barSecondYAxis2, this.upperRadius2, this.lowerRadius2, this.barDispUnits2,
            this.barColor3, this.barOpacity3, this.barWidth3, this.followGlowColorBar3, this.barSecondYAxis3, this.upperRadius3, this.lowerRadius3, this.barDispUnits3,
        ]),
        group("axes",   "Axes",        [this.showXAxis, this.showYAxis, this.showXLabels, this.xLabelSize, this.showYLabels, this.yLabelSize, this.showSecondYLabel, this.showSecondYLine]),
        group("points", "Data Points", [this.showDataPoints, this.dataPointRadius]),
        group("layout", "Layout",      [this.chartHeight, this.placement, this.chartGapH, this.chartGapV, this.enableDrill, this.categorySpace, this.barOverlap]),
        group("anim",   "Animation",   [this.enableAnimation, this.lineDrawSpeed, this.lineEraseSpeed, this.barResizeSpeed]),
    ];
}

// ── 8. TABLE ──
const VALUE_TYPE_ITEMS: { value: string; displayName: string }[] = [
    { value: "number",    displayName: "Number"    },
    { value: "bar",       displayName: "Bar"        },
    { value: "indicator", displayName: "Indicator"  },
];
const VALUE_TYPE_ITEMS_PER: { value: string; displayName: string }[] = [
    { value: "", displayName: "Use Global" },
    ...VALUE_TYPE_ITEMS,
];
const IND_POSITION_ITEMS: { value: string; displayName: string }[] = [
    { value: "right", displayName: "Right" },
    { value: "left",  displayName: "Left"  },
];
const IND_POSITION_ITEMS_PER: { value: string; displayName: string }[] = [
    { value: "", displayName: "Use Global" },
    ...IND_POSITION_ITEMS,
];

class TableCard extends FormattingSettingsCompositeCard {
    rowEvenBg       = clrFX("rowEvenBg",      "Row Background Color");
    rowOddBg        = clrFX("rowOddBg",       "Alt. Row Background Color");
    tableTooltips   = bool("tableTooltips",  "Show Tooltips",          true);
    rowHoverGlow    = bool("rowHoverGlow",   "Row Hover Glow",         false);
    rowGlowColor    = new formattingSettings.ColorPicker({
        name: "rowGlowColor", displayName: "Glow Color",
        value: { value: "" },
        instanceKind: FX as number, selector: FX_SELECTOR,
    });
    hoverStyle = new formattingSettings.ItemDropdown({
        name: "hoverStyle", displayName: "Hover Style",
        value: { value: "refined", displayName: "Refined dark" },
        items: [
            { value: "refined",  displayName: "Refined dark"          },
            { value: "aurora",   displayName: "Aurora bloom"          },
            { value: "terminal", displayName: "Terminal / trading-desk" },
            { value: "inline",   displayName: "Inline visualization"  },
        ]
    });
    gridlineHColor  = clrFX("gridlineHColor", "Horizontal Gridline Color");
    gridlineVColor  = clrFX("gridlineVColor", "Vertical Gridline Color");
    selectedColumn = new formattingSettings.ItemDropdown({
        name: "selectedColumn", displayName: "Configure Column",
        value: { value: "all", displayName: "All Columns" },
        items: [{ value: "all", displayName: "All Columns" }]
    });
    headerAlign = new formattingSettings.ItemDropdown({
        name: "headerAlign", displayName: "Alignment",
        value: { value: "left", displayName: "Left" },
        items: ALIGN_ITEMS,
    });
    // "All" mode → globalXxx visible. "0".."N" → per-column overrides visible.
    // Render priority: per-column (non-zero/non-empty) > global > CSS default.
    headerFontSize    = num("headerFontSize",    "Header Font Size",  9);
    headerTextColor   = clr("headerTextColor",   "Header Text Color");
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
    categoryAlign = new formattingSettings.ItemDropdown({
        name: "categoryAlign", displayName: "Alignment",
        value: { value: "", displayName: "Default" },
        items: ALIGN_ITEMS_PER,
    });
    categoryFontSize  = num("categoryFontSize",  "Category Font Size", 11.5);
    categoryColor     = new formattingSettings.ColorPicker({
        name: "categoryColor",   displayName: "Category Color",
        value: { value: "" }, instanceKind: FX as number, selector: FX_SELECTOR,
    });
    categoryBgColor   = new formattingSettings.ColorPicker({
        name: "categoryBgColor", displayName: "Category Background",
        value: { value: "" }, instanceKind: FX as number, selector: FX_SELECTOR,
    });
    bgOpacity         = num("bgOpacity",         "Opacity (%)",         20);
    bgBorderRadius    = num("bgBorderRadius",    "Border Radius (px)",  5);
    bgBorderWidth     = num("bgBorderWidth",     "Border Width (px)",   1);
    switchColsToRows = bool("switchColsToRows", "Switch Columns to Rows", false);
    valuesAlign = new formattingSettings.ItemDropdown({
        name: "valuesAlign", displayName: "Alignment",
        value: { value: "", displayName: "Default" },
        items: ALIGN_ITEMS_PER,
    });
    selectedValueCol = new formattingSettings.ItemDropdown({
        name: "selectedValueCol", displayName: "Configure Value",
        value: { value: "all", displayName: "All Values" },
        items: [{ value: "all", displayName: "All Values" }]
    });
    // "All" mode → globalXxx visible. "0".."N" → per-column overrides visible.
    valuesFontSize    = num("valuesFontSize",    "Values Font Size",   13);
    valuesColor       = new formattingSettings.ColorPicker({
        name: "valuesColor",   displayName: "Values Color",
        value: { value: "" }, instanceKind: FX as number, selector: FX_SELECTOR,
    });
    valuesBgColor     = new formattingSettings.ColorPicker({
        name: "valuesBgColor", displayName: "Values Background",
        value: { value: "" }, instanceKind: FX as number, selector: FX_SELECTOR,
    });
    valuesBgOpacity   = num("valuesBgOpacity",   "Opacity (%)",          0);
    valuesBgBRadius   = num("valuesBgBRadius",   "Border Radius (px)",   0);
    valuesBgBWidth    = num("valuesBgBWidth",    "Border Width (px)",    0);
    valuesFontSize1   = num("valuesFontSize1",   "Font Size", 0);
    valuesColor1      = clrFX("valuesColor1",      "Text Color");
    valuesBgColor1    = clrFX("valuesBgColor1",    "Background");
    valuesBgOpacity1  = num("valuesBgOpacity1",  "Opacity (%)",          0);
    valuesBgBRadius1  = num("valuesBgBRadius1",  "Border Radius (px)",   0);
    valuesBgBWidth1   = num("valuesBgBWidth1",   "Border Width (px)",    0);
    valuesFontSize2   = num("valuesFontSize2",   "Font Size", 0);
    valuesColor2      = clrFX("valuesColor2",      "Text Color");
    valuesBgColor2    = clrFX("valuesBgColor2",    "Background");
    valuesBgOpacity2  = num("valuesBgOpacity2",  "Opacity (%)",          0);
    valuesBgBRadius2  = num("valuesBgBRadius2",  "Border Radius (px)",   0);
    valuesBgBWidth2   = num("valuesBgBWidth2",   "Border Width (px)",    0);
    valuesFontSize3   = num("valuesFontSize3",   "Font Size", 0);
    valuesColor3      = clrFX("valuesColor3",      "Text Color");
    valuesBgColor3    = clrFX("valuesBgColor3",    "Background");
    valuesBgOpacity3  = num("valuesBgOpacity3",  "Opacity (%)",          0);
    valuesBgBRadius3  = num("valuesBgBRadius3",  "Border Radius (px)",   0);
    valuesBgBWidth3   = num("valuesBgBWidth3",   "Border Width (px)",    0);
    // ── Value Type (global + per-slot 1/2/3) ──
    valuesType = new formattingSettings.ItemDropdown({
        name: "valuesType", displayName: "Value Type",
        value: { value: "number", displayName: "Number" }, items: VALUE_TYPE_ITEMS,
    });
    barMaxValue = numFX("barMaxValue", "Bar Max Value", 100);
    barColor      = clrFX("barColor",      "Bar Color");
    barTrackColor = clrFX("barTrackColor", "Track Color");
    barShowValue     = bool("barShowValue",     "Show Value",  true);
    barValueFontSize = num("barValueFontSize", "Value Size",  13);
    barPctFontSize   = num("barPctFontSize",   "% Size",      10);
    indArrowStyle = new formattingSettings.ItemDropdown({
        name: "indArrowStyle", displayName: "Arrow Style",
        value: { value: "triangles", displayName: "Filled Triangles ▲▼" }, items: ARROW_STYLE_ITEMS,
    });
    indPosition = new formattingSettings.ItemDropdown({
        name: "indPosition", displayName: "Position",
        value: { value: "right", displayName: "Right" }, items: IND_POSITION_ITEMS,
    });
    indInvertDir  = bool("indInvertDir",  "Invert Direction", false);
    indSize       = num("indSize",        "Indicator Height",  0);
    indColor      = clrFX("indColor",       "Indicator Color");
    indShowValue  = bool("indShowValue",  "Show Value", true);
    // Per-slot 1
    valuesType1 = new formattingSettings.ItemDropdown({
        name: "valuesType1", displayName: "Value Type",
        value: { value: "", displayName: "Use Global" }, items: VALUE_TYPE_ITEMS_PER,
    });
    barMaxValue1  = numFX("barMaxValue1",   "Bar Max Value", 0);
    barColor1      = clrFX("barColor1",      "Bar Color");
    barTrackColor1 = clrFX("barTrackColor1", "Track Color");
    barShowValue1     = bool("barShowValue1",     "Show Value", true);
    barValueFontSize1 = num("barValueFontSize1", "Value Size", 0);
    barPctFontSize1   = num("barPctFontSize1",   "% Size",     0);
    indArrowStyle1 = new formattingSettings.ItemDropdown({
        name: "indArrowStyle1", displayName: "Arrow Style",
        value: { value: "", displayName: "Use Global" }, items: ARROW_STYLE_ITEMS_PER,
    });
    indPosition1 = new formattingSettings.ItemDropdown({
        name: "indPosition1", displayName: "Position",
        value: { value: "", displayName: "Use Global" }, items: IND_POSITION_ITEMS_PER,
    });
    indInvertDir1  = bool("indInvertDir1",  "Invert Direction", false);
    indSize1       = num("indSize1",        "Indicator Height",  0);
    indColor1      = clrFX("indColor1",       "Indicator Color");
    indShowValue1  = bool("indShowValue1",  "Show Value", true);
    // Per-slot 2
    valuesType2 = new formattingSettings.ItemDropdown({
        name: "valuesType2", displayName: "Value Type",
        value: { value: "", displayName: "Use Global" }, items: VALUE_TYPE_ITEMS_PER,
    });
    barMaxValue2  = numFX("barMaxValue2",   "Bar Max Value", 0);
    barColor2      = clrFX("barColor2",      "Bar Color");
    barTrackColor2 = clrFX("barTrackColor2", "Track Color");
    barShowValue2     = bool("barShowValue2",     "Show Value", true);
    barValueFontSize2 = num("barValueFontSize2", "Value Size", 0);
    barPctFontSize2   = num("barPctFontSize2",   "% Size",     0);
    indArrowStyle2 = new formattingSettings.ItemDropdown({
        name: "indArrowStyle2", displayName: "Arrow Style",
        value: { value: "", displayName: "Use Global" }, items: ARROW_STYLE_ITEMS_PER,
    });
    indPosition2 = new formattingSettings.ItemDropdown({
        name: "indPosition2", displayName: "Position",
        value: { value: "", displayName: "Use Global" }, items: IND_POSITION_ITEMS_PER,
    });
    indInvertDir2  = bool("indInvertDir2",  "Invert Direction", false);
    indSize2       = num("indSize2",        "Indicator Height",  0);
    indColor2      = clrFX("indColor2",       "Indicator Color");
    indShowValue2  = bool("indShowValue2",  "Show Value", true);
    // Per-slot 3
    valuesType3 = new formattingSettings.ItemDropdown({
        name: "valuesType3", displayName: "Value Type",
        value: { value: "", displayName: "Use Global" }, items: VALUE_TYPE_ITEMS_PER,
    });
    barMaxValue3  = numFX("barMaxValue3",   "Bar Max Value", 0);
    barColor3      = clrFX("barColor3",      "Bar Color");
    barTrackColor3 = clrFX("barTrackColor3", "Track Color");
    barShowValue3     = bool("barShowValue3",     "Show Value", true);
    barValueFontSize3 = num("barValueFontSize3", "Value Size", 0);
    barPctFontSize3   = num("barPctFontSize3",   "% Size",     0);
    indArrowStyle3 = new formattingSettings.ItemDropdown({
        name: "indArrowStyle3", displayName: "Arrow Style",
        value: { value: "", displayName: "Use Global" }, items: ARROW_STYLE_ITEMS_PER,
    });
    indPosition3 = new formattingSettings.ItemDropdown({
        name: "indPosition3", displayName: "Position",
        value: { value: "", displayName: "Use Global" }, items: IND_POSITION_ITEMS_PER,
    });
    indInvertDir3  = bool("indInvertDir3",  "Invert Direction", false);
    indSize3       = num("indSize3",        "Indicator Height",  0);
    indColor3      = clrFX("indColor3",       "Indicator Color");
    indShowValue3  = bool("indShowValue3",  "Show Value", true);
    valuesDispUnits1 = dispUnitsDD("valuesDispUnits1");
    valuesDispUnits2 = dispUnitsDD("valuesDispUnits2");
    valuesDispUnits3 = dispUnitsDD("valuesDispUnits3");
    valuesFontSize4  = num("valuesFontSize4",  "Font Size", 0);
    valuesColor4     = clrFX("valuesColor4",     "Text Color");
    valuesBgColor4   = clrFX("valuesBgColor4",   "Background");
    valuesBgOpacity4 = num("valuesBgOpacity4", "Opacity (%)",        0);
    valuesBgBRadius4 = num("valuesBgBRadius4", "Border Radius (px)", 0);
    valuesBgBWidth4  = num("valuesBgBWidth4",  "Border Width (px)",  0);
    valuesFontSize5  = num("valuesFontSize5",  "Font Size", 0);
    valuesColor5     = clrFX("valuesColor5",     "Text Color");
    valuesBgColor5   = clrFX("valuesBgColor5",   "Background");
    valuesBgOpacity5 = num("valuesBgOpacity5", "Opacity (%)",        0);
    valuesBgBRadius5 = num("valuesBgBRadius5", "Border Radius (px)", 0);
    valuesBgBWidth5  = num("valuesBgBWidth5",  "Border Width (px)",  0);
    valuesFontSize6  = num("valuesFontSize6",  "Font Size", 0);
    valuesColor6     = clrFX("valuesColor6",     "Text Color");
    valuesBgColor6   = clrFX("valuesBgColor6",   "Background");
    valuesBgOpacity6 = num("valuesBgOpacity6", "Opacity (%)",        0);
    valuesBgBRadius6 = num("valuesBgBRadius6", "Border Radius (px)", 0);
    valuesBgBWidth6  = num("valuesBgBWidth6",  "Border Width (px)",  0);
    valuesFontSize7  = num("valuesFontSize7",  "Font Size", 0);
    valuesColor7     = clrFX("valuesColor7",     "Text Color");
    valuesBgColor7   = clrFX("valuesBgColor7",   "Background");
    valuesBgOpacity7 = num("valuesBgOpacity7", "Opacity (%)",        0);
    valuesBgBRadius7 = num("valuesBgBRadius7", "Border Radius (px)", 0);
    valuesBgBWidth7  = num("valuesBgBWidth7",  "Border Width (px)",  0);
    valuesFontSize8  = num("valuesFontSize8",  "Font Size", 0);
    valuesColor8     = clrFX("valuesColor8",     "Text Color");
    valuesBgColor8   = clrFX("valuesBgColor8",   "Background");
    valuesBgOpacity8 = num("valuesBgOpacity8", "Opacity (%)",        0);
    valuesBgBRadius8 = num("valuesBgBRadius8", "Border Radius (px)", 0);
    valuesBgBWidth8  = num("valuesBgBWidth8",  "Border Width (px)",  0);
    valuesFontSize9  = num("valuesFontSize9",  "Font Size", 0);
    valuesColor9     = clrFX("valuesColor9",     "Text Color");
    valuesBgColor9   = clrFX("valuesBgColor9",   "Background");
    valuesBgOpacity9 = num("valuesBgOpacity9", "Opacity (%)",        0);
    valuesBgBRadius9 = num("valuesBgBRadius9", "Border Radius (px)", 0);
    valuesBgBWidth9  = num("valuesBgBWidth9",  "Border Width (px)",  0);
    valuesFontSize10 = num("valuesFontSize10", "Font Size", 0);
    valuesColor10    = clrFX("valuesColor10",    "Text Color");
    valuesBgColor10  = clrFX("valuesBgColor10",  "Background");
    valuesBgOpacity10= num("valuesBgOpacity10","Opacity (%)",        0);
    valuesBgBRadius10= num("valuesBgBRadius10","Border Radius (px)", 0);
    valuesBgBWidth10 = num("valuesBgBWidth10", "Border Width (px)",  0);
    // Per-slot 4
    valuesType4 = new formattingSettings.ItemDropdown({
        name: "valuesType4", displayName: "Value Type",
        value: { value: "", displayName: "Use Global" }, items: VALUE_TYPE_ITEMS_PER,
    });
    barMaxValue4  = numFX("barMaxValue4",   "Bar Max Value", 0);
    barColor4      = clrFX("barColor4",      "Bar Color");
    barTrackColor4 = clrFX("barTrackColor4", "Track Color");
    barShowValue4     = bool("barShowValue4",     "Show Value", true);
    barValueFontSize4 = num("barValueFontSize4", "Value Size", 0);
    barPctFontSize4   = num("barPctFontSize4",   "% Size",     0);
    indArrowStyle4 = new formattingSettings.ItemDropdown({
        name: "indArrowStyle4", displayName: "Arrow Style",
        value: { value: "", displayName: "Use Global" }, items: ARROW_STYLE_ITEMS_PER,
    });
    indPosition4 = new formattingSettings.ItemDropdown({
        name: "indPosition4", displayName: "Position",
        value: { value: "", displayName: "Use Global" }, items: IND_POSITION_ITEMS_PER,
    });
    indInvertDir4  = bool("indInvertDir4",  "Invert Direction", false);
    indSize4       = num("indSize4",        "Indicator Height",  0);
    indColor4      = clrFX("indColor4",       "Indicator Color");
    indShowValue4  = bool("indShowValue4",  "Show Value", true);
    valuesDispUnits4 = dispUnitsDD("valuesDispUnits4");
    // Per-slot 5
    valuesType5 = new formattingSettings.ItemDropdown({
        name: "valuesType5", displayName: "Value Type",
        value: { value: "", displayName: "Use Global" }, items: VALUE_TYPE_ITEMS_PER,
    });
    barMaxValue5  = numFX("barMaxValue5",   "Bar Max Value", 0);
    barColor5      = clrFX("barColor5",      "Bar Color");
    barTrackColor5 = clrFX("barTrackColor5", "Track Color");
    barShowValue5     = bool("barShowValue5",     "Show Value", true);
    barValueFontSize5 = num("barValueFontSize5", "Value Size", 0);
    barPctFontSize5   = num("barPctFontSize5",   "% Size",     0);
    indArrowStyle5 = new formattingSettings.ItemDropdown({
        name: "indArrowStyle5", displayName: "Arrow Style",
        value: { value: "", displayName: "Use Global" }, items: ARROW_STYLE_ITEMS_PER,
    });
    indPosition5 = new formattingSettings.ItemDropdown({
        name: "indPosition5", displayName: "Position",
        value: { value: "", displayName: "Use Global" }, items: IND_POSITION_ITEMS_PER,
    });
    indInvertDir5  = bool("indInvertDir5",  "Invert Direction", false);
    indSize5       = num("indSize5",        "Indicator Height",  0);
    indColor5      = clrFX("indColor5",       "Indicator Color");
    indShowValue5  = bool("indShowValue5",  "Show Value", true);
    valuesDispUnits5 = dispUnitsDD("valuesDispUnits5");
    // Per-slot 6
    valuesType6 = new formattingSettings.ItemDropdown({
        name: "valuesType6", displayName: "Value Type",
        value: { value: "", displayName: "Use Global" }, items: VALUE_TYPE_ITEMS_PER,
    });
    barMaxValue6  = numFX("barMaxValue6",   "Bar Max Value", 0);
    barColor6      = clrFX("barColor6",      "Bar Color");
    barTrackColor6 = clrFX("barTrackColor6", "Track Color");
    barShowValue6     = bool("barShowValue6",     "Show Value", true);
    barValueFontSize6 = num("barValueFontSize6", "Value Size", 0);
    barPctFontSize6   = num("barPctFontSize6",   "% Size",     0);
    indArrowStyle6 = new formattingSettings.ItemDropdown({
        name: "indArrowStyle6", displayName: "Arrow Style",
        value: { value: "", displayName: "Use Global" }, items: ARROW_STYLE_ITEMS_PER,
    });
    indPosition6 = new formattingSettings.ItemDropdown({
        name: "indPosition6", displayName: "Position",
        value: { value: "", displayName: "Use Global" }, items: IND_POSITION_ITEMS_PER,
    });
    indInvertDir6  = bool("indInvertDir6",  "Invert Direction", false);
    indSize6       = num("indSize6",        "Indicator Height",  0);
    indColor6      = clrFX("indColor6",       "Indicator Color");
    indShowValue6  = bool("indShowValue6",  "Show Value", true);
    valuesDispUnits6 = dispUnitsDD("valuesDispUnits6");
    // Per-slot 7
    valuesType7 = new formattingSettings.ItemDropdown({
        name: "valuesType7", displayName: "Value Type",
        value: { value: "", displayName: "Use Global" }, items: VALUE_TYPE_ITEMS_PER,
    });
    barMaxValue7  = numFX("barMaxValue7",   "Bar Max Value", 0);
    barColor7      = clrFX("barColor7",      "Bar Color");
    barTrackColor7 = clrFX("barTrackColor7", "Track Color");
    barShowValue7     = bool("barShowValue7",     "Show Value", true);
    barValueFontSize7 = num("barValueFontSize7", "Value Size", 0);
    barPctFontSize7   = num("barPctFontSize7",   "% Size",     0);
    indArrowStyle7 = new formattingSettings.ItemDropdown({
        name: "indArrowStyle7", displayName: "Arrow Style",
        value: { value: "", displayName: "Use Global" }, items: ARROW_STYLE_ITEMS_PER,
    });
    indPosition7 = new formattingSettings.ItemDropdown({
        name: "indPosition7", displayName: "Position",
        value: { value: "", displayName: "Use Global" }, items: IND_POSITION_ITEMS_PER,
    });
    indInvertDir7  = bool("indInvertDir7",  "Invert Direction", false);
    indSize7       = num("indSize7",        "Indicator Height",  0);
    indColor7      = clrFX("indColor7",       "Indicator Color");
    indShowValue7  = bool("indShowValue7",  "Show Value", true);
    valuesDispUnits7 = dispUnitsDD("valuesDispUnits7");
    // Per-slot 8
    valuesType8 = new formattingSettings.ItemDropdown({
        name: "valuesType8", displayName: "Value Type",
        value: { value: "", displayName: "Use Global" }, items: VALUE_TYPE_ITEMS_PER,
    });
    barMaxValue8  = numFX("barMaxValue8",   "Bar Max Value", 0);
    barColor8      = clrFX("barColor8",      "Bar Color");
    barTrackColor8 = clrFX("barTrackColor8", "Track Color");
    barShowValue8     = bool("barShowValue8",     "Show Value", true);
    barValueFontSize8 = num("barValueFontSize8", "Value Size", 0);
    barPctFontSize8   = num("barPctFontSize8",   "% Size",     0);
    indArrowStyle8 = new formattingSettings.ItemDropdown({
        name: "indArrowStyle8", displayName: "Arrow Style",
        value: { value: "", displayName: "Use Global" }, items: ARROW_STYLE_ITEMS_PER,
    });
    indPosition8 = new formattingSettings.ItemDropdown({
        name: "indPosition8", displayName: "Position",
        value: { value: "", displayName: "Use Global" }, items: IND_POSITION_ITEMS_PER,
    });
    indInvertDir8  = bool("indInvertDir8",  "Invert Direction", false);
    indSize8       = num("indSize8",        "Indicator Height",  0);
    indColor8      = clrFX("indColor8",       "Indicator Color");
    indShowValue8  = bool("indShowValue8",  "Show Value", true);
    valuesDispUnits8 = dispUnitsDD("valuesDispUnits8");
    // Per-slot 9
    valuesType9 = new formattingSettings.ItemDropdown({
        name: "valuesType9", displayName: "Value Type",
        value: { value: "", displayName: "Use Global" }, items: VALUE_TYPE_ITEMS_PER,
    });
    barMaxValue9  = numFX("barMaxValue9",   "Bar Max Value", 0);
    barColor9      = clrFX("barColor9",      "Bar Color");
    barTrackColor9 = clrFX("barTrackColor9", "Track Color");
    barShowValue9     = bool("barShowValue9",     "Show Value", true);
    barValueFontSize9 = num("barValueFontSize9", "Value Size", 0);
    barPctFontSize9   = num("barPctFontSize9",   "% Size",     0);
    indArrowStyle9 = new formattingSettings.ItemDropdown({
        name: "indArrowStyle9", displayName: "Arrow Style",
        value: { value: "", displayName: "Use Global" }, items: ARROW_STYLE_ITEMS_PER,
    });
    indPosition9 = new formattingSettings.ItemDropdown({
        name: "indPosition9", displayName: "Position",
        value: { value: "", displayName: "Use Global" }, items: IND_POSITION_ITEMS_PER,
    });
    indInvertDir9  = bool("indInvertDir9",  "Invert Direction", false);
    indSize9       = num("indSize9",        "Indicator Height",  0);
    indColor9      = clrFX("indColor9",       "Indicator Color");
    indShowValue9  = bool("indShowValue9",  "Show Value", true);
    valuesDispUnits9 = dispUnitsDD("valuesDispUnits9");
    // Per-slot 10
    valuesType10 = new formattingSettings.ItemDropdown({
        name: "valuesType10", displayName: "Value Type",
        value: { value: "", displayName: "Use Global" }, items: VALUE_TYPE_ITEMS_PER,
    });
    barMaxValue10  = numFX("barMaxValue10",   "Bar Max Value", 0);
    barColor10      = clrFX("barColor10",      "Bar Color");
    barTrackColor10 = clrFX("barTrackColor10", "Track Color");
    barShowValue10     = bool("barShowValue10",     "Show Value", true);
    barValueFontSize10 = num("barValueFontSize10", "Value Size", 0);
    barPctFontSize10   = num("barPctFontSize10",   "% Size",     0);
    indArrowStyle10 = new formattingSettings.ItemDropdown({
        name: "indArrowStyle10", displayName: "Arrow Style",
        value: { value: "", displayName: "Use Global" }, items: ARROW_STYLE_ITEMS_PER,
    });
    indPosition10 = new formattingSettings.ItemDropdown({
        name: "indPosition10", displayName: "Position",
        value: { value: "", displayName: "Use Global" }, items: IND_POSITION_ITEMS_PER,
    });
    indInvertDir10  = bool("indInvertDir10",  "Invert Direction", false);
    indSize10       = num("indSize10",        "Indicator Height",  0);
    indColor10      = clrFX("indColor10",       "Indicator Color");
    indShowValue10  = bool("indShowValue10",  "Show Value", true);
    valuesDispUnits10 = dispUnitsDD("valuesDispUnits10");
    rowGap            = num("rowGap",            "Space Between Rows",  0);
    rowPadding        = num("rowPadding",        "Space Inside Row",   15);
    name = "table"; displayName = "Table";
    groups: formattingSettings.Group[] = [
        group("tableSettings", "Table Settings", [this.rowEvenBg, this.rowOddBg, this.tableTooltips, this.rowHoverGlow, this.rowGlowColor, this.hoverStyle, this.gridlineHColor, this.gridlineVColor]),
        group("header",   "Header",   [
            this.selectedColumn, this.headerAlign,
            this.headerFontSize, this.headerTextColor, this.headerBgColor,
            this.headerFontSize1, this.headerTextColor1, this.headerBgColor1,
            this.headerFontSize2, this.headerTextColor2, this.headerBgColor2,
            this.headerFontSize3, this.headerTextColor3, this.headerBgColor3,
        ]),
        group("category", "Category", [this.categoryAlign, this.categoryFontSize, this.categoryColor, this.categoryBgColor, this.bgOpacity, this.bgBorderRadius, this.bgBorderWidth]),
        group("values",   "Values",   [
            this.selectedValueCol, this.valuesAlign, this.switchColsToRows,
            // Global: type + type-conditional settings
            this.valuesType,
            this.barMaxValue, this.barColor, this.barTrackColor, this.barShowValue, this.barValueFontSize, this.barPctFontSize,
            this.indArrowStyle, this.indPosition, this.indInvertDir, this.indSize, this.indColor, this.indShowValue,
            // Global: number settings
            this.valuesFontSize, this.valuesColor, this.valuesBgColor,
            this.valuesBgOpacity, this.valuesBgBRadius, this.valuesBgBWidth,
            // Slot 1
            this.valuesType1,
            this.barMaxValue1, this.barColor1, this.barTrackColor1, this.barShowValue1, this.barValueFontSize1, this.barPctFontSize1,
            this.indArrowStyle1, this.indPosition1, this.indInvertDir1, this.indSize1, this.indColor1, this.indShowValue1,
            this.valuesFontSize1, this.valuesColor1, this.valuesBgColor1,
            this.valuesBgOpacity1, this.valuesBgBRadius1, this.valuesBgBWidth1,
            this.valuesDispUnits1,
            // Slot 2
            this.valuesType2,
            this.barMaxValue2, this.barColor2, this.barTrackColor2, this.barShowValue2, this.barValueFontSize2, this.barPctFontSize2,
            this.indArrowStyle2, this.indPosition2, this.indInvertDir2, this.indSize2, this.indColor2, this.indShowValue2,
            this.valuesFontSize2, this.valuesColor2, this.valuesBgColor2,
            this.valuesBgOpacity2, this.valuesBgBRadius2, this.valuesBgBWidth2,
            this.valuesDispUnits2,
            // Slot 3
            this.valuesType3,
            this.barMaxValue3, this.barColor3, this.barTrackColor3, this.barShowValue3, this.barValueFontSize3, this.barPctFontSize3,
            this.indArrowStyle3, this.indPosition3, this.indInvertDir3, this.indSize3, this.indColor3, this.indShowValue3,
            this.valuesFontSize3, this.valuesColor3, this.valuesBgColor3,
            this.valuesBgOpacity3, this.valuesBgBRadius3, this.valuesBgBWidth3,
            this.valuesDispUnits3,
            // Slot 4
            this.valuesType4,
            this.barMaxValue4, this.barColor4, this.barTrackColor4, this.barShowValue4, this.barValueFontSize4, this.barPctFontSize4,
            this.indArrowStyle4, this.indPosition4, this.indInvertDir4, this.indSize4, this.indColor4, this.indShowValue4,
            this.valuesFontSize4, this.valuesColor4, this.valuesBgColor4,
            this.valuesBgOpacity4, this.valuesBgBRadius4, this.valuesBgBWidth4,
            this.valuesDispUnits4,
            // Slot 5
            this.valuesType5,
            this.barMaxValue5, this.barColor5, this.barTrackColor5, this.barShowValue5, this.barValueFontSize5, this.barPctFontSize5,
            this.indArrowStyle5, this.indPosition5, this.indInvertDir5, this.indSize5, this.indColor5, this.indShowValue5,
            this.valuesFontSize5, this.valuesColor5, this.valuesBgColor5,
            this.valuesBgOpacity5, this.valuesBgBRadius5, this.valuesBgBWidth5,
            this.valuesDispUnits5,
            // Slot 6
            this.valuesType6,
            this.barMaxValue6, this.barColor6, this.barTrackColor6, this.barShowValue6, this.barValueFontSize6, this.barPctFontSize6,
            this.indArrowStyle6, this.indPosition6, this.indInvertDir6, this.indSize6, this.indColor6, this.indShowValue6,
            this.valuesFontSize6, this.valuesColor6, this.valuesBgColor6,
            this.valuesBgOpacity6, this.valuesBgBRadius6, this.valuesBgBWidth6,
            this.valuesDispUnits6,
            // Slot 7
            this.valuesType7,
            this.barMaxValue7, this.barColor7, this.barTrackColor7, this.barShowValue7, this.barValueFontSize7, this.barPctFontSize7,
            this.indArrowStyle7, this.indPosition7, this.indInvertDir7, this.indSize7, this.indColor7, this.indShowValue7,
            this.valuesFontSize7, this.valuesColor7, this.valuesBgColor7,
            this.valuesBgOpacity7, this.valuesBgBRadius7, this.valuesBgBWidth7,
            this.valuesDispUnits7,
            // Slot 8
            this.valuesType8,
            this.barMaxValue8, this.barColor8, this.barTrackColor8, this.barShowValue8, this.barValueFontSize8, this.barPctFontSize8,
            this.indArrowStyle8, this.indPosition8, this.indInvertDir8, this.indSize8, this.indColor8, this.indShowValue8,
            this.valuesFontSize8, this.valuesColor8, this.valuesBgColor8,
            this.valuesBgOpacity8, this.valuesBgBRadius8, this.valuesBgBWidth8,
            this.valuesDispUnits8,
            // Slot 9
            this.valuesType9,
            this.barMaxValue9, this.barColor9, this.barTrackColor9, this.barShowValue9, this.barValueFontSize9, this.barPctFontSize9,
            this.indArrowStyle9, this.indPosition9, this.indInvertDir9, this.indSize9, this.indColor9, this.indShowValue9,
            this.valuesFontSize9, this.valuesColor9, this.valuesBgColor9,
            this.valuesBgOpacity9, this.valuesBgBRadius9, this.valuesBgBWidth9,
            this.valuesDispUnits9,
            // Slot 10
            this.valuesType10,
            this.barMaxValue10, this.barColor10, this.barTrackColor10, this.barShowValue10, this.barValueFontSize10, this.barPctFontSize10,
            this.indArrowStyle10, this.indPosition10, this.indInvertDir10, this.indSize10, this.indColor10, this.indShowValue10,
            this.valuesFontSize10, this.valuesColor10, this.valuesBgColor10,
            this.valuesBgOpacity10, this.valuesBgBRadius10, this.valuesBgBWidth10,
            this.valuesDispUnits10,
        ]),
        group("spacing",  "Spacing",  [this.rowGap, this.rowPadding]),
    ];
}

// ── 9. BEHAVIOR ──
class BehaviorCard extends FormattingSettingsCompositeCard {
    zoom = new formattingSettings.NumUpDown({
        name: "zoom", displayName: "Zoom %",
        description: "100 = auto-fit to tile. Increase to make content larger; decrease for more content in large tiles.",
        value: 100,
        options: {
            minValue: { value: 25,  type: powerbi.visuals.ValidatorType.Min },
            maxValue: { value: 400, type: powerbi.visuals.ValidatorType.Max },
        }
    });
    enableScrollSnap    = bool("enableScrollSnap",    "Enable Scroll Snap",    false);
    enableSnapTolerance = bool("enableSnapTolerance", "Enable Snap Tolerance", false);
    snapTolerance       = num("snapTolerance",       "Snap Tolerance (px)", 20);
    name = "behavior"; displayName = "Behavior";
    groups: formattingSettings.Group[] = [
        group("scaling", "Scaling", [this.zoom]),
        group("scroll",  "Scroll",  [this.enableScrollSnap, this.enableSnapTolerance, this.snapTolerance]),
    ];
}

// ─── SubTotals (hidden — required for matrix grand-total node emission) ────────
// PBI's matrix engine only emits per-level subtotal nodes (including the grand
// total that scalar KPI fields are read from) when rowSubtotals is persisted.
// The card must exist in the model so PBI processes the setting, but it is
// always hidden via (s.subTotals as any).visible = false in getFormattingModel().

class SubTotalsCard extends formattingSettings.SimpleCard {
    rowSubtotals         = new formattingSettings.ToggleSwitch({ name: "rowSubtotals",         displayName: "Row Subtotals",          value: true  });
    perRowLevel          = new formattingSettings.ToggleSwitch({ name: "perRowLevel",          displayName: "Per Row Level",          value: false });
    columnSubtotals      = new formattingSettings.ToggleSwitch({ name: "columnSubtotals",      displayName: "Column Subtotals",       value: true  });
    perColumnLevel       = new formattingSettings.ToggleSwitch({ name: "perColumnLevel",       displayName: "Per Column Level",       value: false });
    levelSubtotalEnabled = new formattingSettings.ToggleSwitch({ name: "levelSubtotalEnabled", displayName: "Level Subtotal Enabled", value: true  });
    name        = "subTotals";
    displayName = "Subtotals";
    slices      = [this.rowSubtotals, this.perRowLevel, this.columnSubtotals, this.perColumnLevel, this.levelSubtotalEnabled];
}

// ══════════ LICENSE ══════════

class LicenseCard extends formattingSettings.SimpleCard {
    licenseKey = new formattingSettings.TextInput({
        name: "licenseKey",
        displayName: "License Key",
        description: "Paste your KPI Hub license key to unlock the Line Chart and Table. All other features are free.",
        value: "",
        placeholder: "KH-XXXX-XXXX-XXXX-XXXX",
    });
    name = "license";
    displayName = "License";
    slices = [this.licenseKey];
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
    subTotals     = new SubTotalsCard();
    license       = new LicenseCard();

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
        this.subTotals,
        this.license,
    ];
}

// ══════════ Read helpers for visual.ts ══════════

export function clrVal(picker: formattingSettings.ColorPicker): string {
    return (picker?.value as any)?.value ?? "";
}

export function dropVal(dd: formattingSettings.ItemDropdown): string {
    return (dd?.value as any)?.value ?? "";
}
