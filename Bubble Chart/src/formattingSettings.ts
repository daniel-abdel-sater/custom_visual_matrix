import powerbi from "powerbi-visuals-api";
import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";

import VisualEnumerationInstanceKinds = powerbi.VisualEnumerationInstanceKinds;

const FX_WILDCARD_SELECTOR: any = {
    data: [{ dataViewWildcard: { matchingOption: 0 } }]
};

class XAxisCard extends formattingSettings.SimpleCard {
    name = "xAxis";
    displayName = "X axis";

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
        this.showZero, this.referenceValue,
        this.referenceColor, this.referenceThickness, this.referenceDashed,
        this.axisColor, this.tickFontSize
    ];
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
        name: "fontSize", displayName: "Font size", value: 12
    });
    bold = new formattingSettings.ToggleSwitch({
        name: "bold", displayName: "Bold", value: false
    });

    slices = [this.show, this.position, this.fontSize, this.bold];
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

class GeneralCard extends formattingSettings.SimpleCard {
    name = "general";
    displayName = "General";

    darkMode = new formattingSettings.ToggleSwitch({
        name: "darkMode", displayName: "Dark mode", value: false
    });
    scaleMode = new formattingSettings.ItemDropdown({
        name: "scaleMode",
        displayName: "Scale mode",
        value: { value: "auto", displayName: "Auto" },
        items: [
            { value: "auto",  displayName: "Auto" },
            { value: "fixed", displayName: "Fixed" }
        ]
    });
    fixedScale = new formattingSettings.NumUpDown({
        name: "fixedScale", displayName: "Fixed scale", value: 1
    });

    slices = [this.darkMode, this.scaleMode, this.fixedScale];
}

export class VisualSettings extends formattingSettings.Model {
    xAxis = new XAxisCard();
    bubbles = new BubblesCard();
    layout = new LayoutCard();
    legendCard = new LegendCard();
    legendColors = new LegendColorsCard();
    panZoom = new PanZoomCard();
    general = new GeneralCard();

    cards = [this.xAxis, this.bubbles, this.layout, this.legendCard, this.legendColors, this.panZoom, this.general];
}
