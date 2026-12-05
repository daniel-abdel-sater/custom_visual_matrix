import powerbi from "powerbi-visuals-api";
import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";

import VisualEnumerationInstanceKinds = powerbi.VisualEnumerationInstanceKinds;

const FX_WILDCARD_SELECTOR: any = {
    data: [{ dataViewWildcard: { matchingOption: 0 } }]
};

class XAxisCard extends formattingSettings.SimpleCard {
    name = "xAxis";
    displayName = "X axis";

    titleText = new formattingSettings.TextInput({
        name: "titleText",
        displayName: "Title text",
        description: "Custom title for the X axis. Leave blank to use the bound field's display name.",
        value: "",
        placeholder: "Auto"
    });
    titleColor = new formattingSettings.ColorPicker({
        name: "titleColor", displayName: "Title color", value: { value: "#6b7280" }
    });
    titleFontSize = new formattingSettings.NumUpDown({
        name: "titleFontSize", displayName: "Title font size (px)", value: 11
    });
    showZero = new formattingSettings.ToggleSwitch({
        name: "showZero", displayName: "Show reference line", value: true
    });
    referenceValue = new formattingSettings.NumUpDown({
        name: "referenceValue",
        displayName: "Reference value",
        description: "X-axis position for the reference line (used when no measure is bound to Reference line value)",
        value: 0
    });
    referenceColor = new formattingSettings.ColorPicker({
        name: "referenceColor",
        displayName: "Reference line color",
        value: { value: "#94a3b8" }
    });
    referenceThickness = new formattingSettings.NumUpDown({
        name: "referenceThickness",
        displayName: "Reference line thickness (px)",
        value: 1.5
    });
    referenceDashed = new formattingSettings.ToggleSwitch({
        name: "referenceDashed",
        displayName: "Dashed style",
        value: true
    });
    axisColor = new formattingSettings.ColorPicker({
        name: "axisColor", displayName: "Axis color", value: { value: "#cfd4dc" }
    });
    tickFontSize = new formattingSettings.NumUpDown({
        name: "tickFontSize", displayName: "Tick font size", value: 10
    });

    slices = [
        this.titleText, this.titleColor, this.titleFontSize,
        this.showZero, this.referenceValue,
        this.referenceColor, this.referenceThickness, this.referenceDashed,
        this.axisColor, this.tickFontSize
    ];
}

class YAxisCard extends formattingSettings.SimpleCard {
    name = "yAxis";
    displayName = "Y axis";

    fontSize = new formattingSettings.NumUpDown({
        name: "fontSize", displayName: "Label font size (px)", value: 12
    });
    color = new formattingSettings.ColorPicker({
        name: "color", displayName: "Label color", value: { value: "#1f2937" }
    });
    bold = new formattingSettings.ToggleSwitch({
        name: "bold", displayName: "Bold", value: true
    });

    slices = [this.fontSize, this.color, this.bold];
}

class BubblesCard extends formattingSettings.SimpleCard {
    name = "bubbles";
    displayName = "Bubbles";

    minRadius = new formattingSettings.NumUpDown({
        name: "minRadius", displayName: "Min size (px)", value: 6
    });
    maxRadius = new formattingSettings.NumUpDown({
        name: "maxRadius", displayName: "Max size (px)", value: 42
    });
    opacity = new formattingSettings.NumUpDown({
        name: "opacity", displayName: "Opacity (0-1)", value: 0.78
    });
    defaultColor = new formattingSettings.ColorPicker({
        name: "defaultColor",
        displayName: "Color",
        description: "Hidden when Legend is bound. Supports FX (rule-based) when Legend is unbound.",
        value: { value: "#2563eb" },
        instanceKind: VisualEnumerationInstanceKinds.ConstantOrRule,
        selector: FX_WILDCARD_SELECTOR
    });

    slices = [this.minRadius, this.maxRadius, this.opacity, this.defaultColor];
}

class LayoutCard extends formattingSettings.SimpleCard {
    name = "layout";
    displayName = "Layout";

    rowHeightAuto = new formattingSettings.ToggleSwitch({
        name: "rowHeightAuto", displayName: "Auto-fit lane height", value: true
    });
    rowHeight = new formattingSettings.NumUpDown({
        name: "rowHeight", displayName: "Manual lane height (px)", value: 110
    });
    repulsion = new formattingSettings.NumUpDown({
        name: "repulsion", displayName: "Overlap repulsion (0-1)", value: 0.7
    });
    xAnchor = new formattingSettings.NumUpDown({
        name: "xAnchor", displayName: "X-anchor strength (0-1)", value: 0.85
    });

    slices = [this.rowHeightAuto, this.rowHeight, this.repulsion, this.xAnchor];
}

/** Slot-based per-legend-value color pickers (parent §3.5).
 *  20 fixed slots; LegendColorsManager assigns + reveals them per active legend value. */
const LEGEND_SLOT_COUNT = 20;
export class LegendColorsCard extends formattingSettings.SimpleCard {
    name = "legendColors";
    displayName = "Legend colors";

    indexMap = new formattingSettings.TextInput({
        name: "indexMap", displayName: "(internal)",
        value: "{}", placeholder: "{}",
        visible: false
    });

    public allSlots: formattingSettings.ColorPicker[] = [];

    constructor() {
        super();
        for (let i = 0; i < LEGEND_SLOT_COUNT; i++) {
            const cp = new formattingSettings.ColorPicker({
                name: `s${i}`,
                displayName: `Slot ${i}`,
                value: { value: "#aaaaaa" },
                visible: false,    // hidden until LegendColorsManager activates this slot
                instanceKind: VisualEnumerationInstanceKinds.Constant   // explicit: plain picker, no FX
            });
            this.allSlots.push(cp);
        }
        this.slices = [this.indexMap, ...this.allSlots];
    }
}

class LegendCard extends formattingSettings.SimpleCard {
    name = "legendCard";
    displayName = "Legend";

    show = new formattingSettings.ToggleSwitch({
        name: "show", displayName: "Show legend", value: true
    });
    position = new formattingSettings.ItemDropdown({
        name: "position",
        displayName: "Position",
        value: { value: "right", displayName: "Right" },
        items: [
            { value: "right",  displayName: "Right" },
            { value: "top",    displayName: "Top" },
            { value: "bottom", displayName: "Bottom" },
            { value: "hidden", displayName: "Hidden" }
        ]
    });
    fontSize = new formattingSettings.NumUpDown({
        name: "fontSize", displayName: "Name font size (px)", value: 12
    });
    countFontSize = new formattingSettings.NumUpDown({
        name: "countFontSize", displayName: "Count font size (px)", value: 11
    });
    swatchSize = new formattingSettings.NumUpDown({
        name: "swatchSize", displayName: "Swatch size (px)", value: 10
    });
    bold = new formattingSettings.ToggleSwitch({
        name: "bold", displayName: "Bold", value: false
    });

    slices = [this.show, this.position, this.fontSize, this.countFontSize, this.swatchSize, this.bold];
}

class PanZoomCard extends formattingSettings.SimpleCard {
    name = "panZoom";
    displayName = "Pan & zoom";

    dragToPan = new formattingSettings.ToggleSwitch({
        name: "dragToPan", displayName: "Drag to pan", value: true
    });
    wheelZoom = new formattingSettings.ToggleSwitch({
        name: "wheelZoom", displayName: "Wheel zoom", value: true
    });
    maxZoom = new formattingSettings.NumUpDown({
        name: "maxZoom", displayName: "Max zoom level", value: 10
    });

    slices = [this.dragToPan, this.wheelZoom, this.maxZoom];
}

export type ThemeMode = "dark" | "light" | "transparent";
export const THEME_ITEMS: { value: ThemeMode; displayName: string }[] = [
    { value: "dark",        displayName: "Dark" },
    { value: "light",       displayName: "Light" },
    { value: "transparent", displayName: "Transparent" }
];

class GeneralCard extends formattingSettings.SimpleCard {
    name = "general";
    displayName = "General";

    themeMode = new formattingSettings.ItemDropdown({
        name: "themeMode",
        displayName: "Theme",
        description: "Dark: dark background. Light: light background. Transparent: no background, the report page shows through (dark-mode text and lines).",
        value: THEME_ITEMS[0],
        items: THEME_ITEMS
    });
    orientation = new formattingSettings.ItemDropdown({
        name: "orientation",
        displayName: "Layout orientation",
        description: "Rows: categories on Y axis, values on X axis (horizontal lanes). Columns: categories on X axis, values on Y axis (vertical strips).",
        value: { value: "rows", displayName: "Rows" },
        items: [
            { value: "rows",    displayName: "Rows" },
            { value: "columns", displayName: "Columns" }
        ]
    });

    slices = [this.themeMode, this.orientation];
}

/** Container-aware auto-scaling (parent §10 / generic-pbi-scaling-feature).
 *  Scope: GLOBAL. Mode: FILL — scale = max(w, h) / referenceSize. */
class ScalingCard extends formattingSettings.SimpleCard {
    name = "scaling";
    displayName = "Scaling";

    scaleMode = new formattingSettings.ItemDropdown({
        name: "scaleMode",
        displayName: "Scale mode",
        description: "Auto: scale grows with the larger of width/height. Fixed: explicit multiplier.",
        value: { value: "auto", displayName: "Auto" },
        items: [
            { value: "auto",  displayName: "Auto" },
            { value: "fixed", displayName: "Fixed" }
        ]
    });
    referenceSize = new formattingSettings.NumUpDown({
        name: "referenceSize",
        displayName: "Reference size (px)",
        description: "Container size where scale = 1.0",
        value: 1200
    });
    fixedScale = new formattingSettings.NumUpDown({
        name: "fixedScale", displayName: "Fixed scale", value: 1
    });
    minScale = new formattingSettings.NumUpDown({
        name: "minScale", displayName: "Min scale", value: 0.3
    });
    maxScale = new formattingSettings.NumUpDown({
        name: "maxScale", displayName: "Max scale", value: 5.0
    });

    slices = [this.scaleMode, this.referenceSize, this.fixedScale, this.minScale, this.maxScale];
}

class LicenseCard extends formattingSettings.SimpleCard {
    licenseKey = new formattingSettings.TextInput({
        name: "licenseKey",
        displayName: "License Key",
        description: "Paste your Beeswarm Chart license key to lift the free-tier limits.",
        value: "",
        placeholder: "BS-XXXX-XXXX-XXXX-XXXX"
    });
    name = "license";
    displayName = "License";
    slices = [this.licenseKey];
}

export class VisualSettings extends formattingSettings.Model {
    xAxis = new XAxisCard();
    yAxis = new YAxisCard();
    bubbles = new BubblesCard();
    layout = new LayoutCard();
    legendCard = new LegendCard();
    legendColors = new LegendColorsCard();
    panZoom = new PanZoomCard();
    scaling = new ScalingCard();
    general = new GeneralCard();
    license = new LicenseCard();

    cards = [this.xAxis, this.yAxis, this.bubbles, this.layout, this.legendCard, this.legendColors, this.panZoom, this.scaling, this.general, this.license];
}
