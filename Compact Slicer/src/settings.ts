import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";

class AppearanceCard extends formattingSettings.SimpleCard {
    name = "appearance";
    displayName = "Appearance";

    size = new formattingSettings.ItemDropdown({
        name: "size",
        displayName: "Size",
        value: { value: "md", displayName: "Default (36 px)" },
        items: [
            { value: "md", displayName: "Default (36 px)" },
            { value: "sm", displayName: "Compact (30 px)" }
        ]
    });

    decimals = new formattingSettings.ToggleSwitch({
        name: "decimals",
        displayName: "Allow decimals",
        value: true
    });

    accentColor = new formattingSettings.ColorPicker({
        name: "accentColor",
        displayName: "Accent color",
        value: { value: null }
    });

    borderColor = new formattingSettings.ColorPicker({
        name: "borderColor",
        displayName: "Border color (rest)",
        description: "Color of the slicer's outer border in its resting state. Overridden by the red ring when the filter is invalid.",
        value: { value: null }
    });

    themeMode = new formattingSettings.ItemDropdown({
        name: "themeMode",
        displayName: "Theme",
        description: "Auto: follow report theme. Dark / Light: explicit. Transparent: no backgrounds — blends into the canvas.",
        value: { value: "auto", displayName: "Auto (follow report)" },
        items: [
            { value: "auto",        displayName: "Auto (follow report)" },
            { value: "dark",        displayName: "Dark" },
            { value: "light",       displayName: "Light" },
            { value: "transparent", displayName: "Transparent" }
        ]
    });

    slices = [this.size, this.decimals, this.accentColor, this.borderColor, this.themeMode];
}

class OperatorPillCard extends formattingSettings.SimpleCard {
    name = "operatorPill";
    displayName = "Operator pill";

    background = new formattingSettings.ColorPicker({
        name: "background",
        displayName: "Background",
        value: { value: null }
    });

    textColor = new formattingSettings.ColorPicker({
        name: "textColor",
        displayName: "Text color",
        value: { value: null }
    });

    slices = [this.background, this.textColor];
}

class SliderAreaCard extends formattingSettings.SimpleCard {
    name = "sliderArea";
    displayName = "Slider area";

    background = new formattingSettings.ColorPicker({
        name: "background",
        displayName: "Background",
        value: { value: null }
    });

    slices = [this.background];
}

class TrackCard extends formattingSettings.SimpleCard {
    name = "track";
    displayName = "Track";

    inactiveColor = new formattingSettings.ColorPicker({
        name: "inactiveColor",
        displayName: "Inactive color",
        value: { value: null }
    });

    activeColor = new formattingSettings.ColorPicker({
        name: "activeColor",
        displayName: "Active fill color",
        value: { value: null }
    });

    slices = [this.inactiveColor, this.activeColor];
}

class ThumbsCard extends formattingSettings.SimpleCard {
    name = "thumbs";
    displayName = "Thumbs";

    color = new formattingSettings.ColorPicker({
        name: "color",
        displayName: "Color",
        value: { value: null }
    });

    hoverColor = new formattingSettings.ColorPicker({
        name: "hoverColor",
        displayName: "Hover / active color",
        value: { value: null }
    });

    slices = [this.color, this.hoverColor];
}

class TicksCard extends formattingSettings.SimpleCard {
    name = "ticks";
    displayName = "Ticks";

    inactiveColor = new formattingSettings.ColorPicker({
        name: "inactiveColor",
        displayName: "Inactive color",
        value: { value: null }
    });

    activeColor = new formattingSettings.ColorPicker({
        name: "activeColor",
        displayName: "Active color",
        value: { value: null }
    });

    slices = [this.inactiveColor, this.activeColor];
}

class InputTextCard extends formattingSettings.SimpleCard {
    name = "inputText";
    displayName = "Text";

    valueColor = new formattingSettings.ColorPicker({
        name: "valueColor",
        displayName: "Input value color",
        value: { value: null }
    });

    operatorColor = new formattingSettings.ColorPicker({
        name: "operatorColor",
        displayName: "Operator label color",
        value: { value: null }
    });

    conjunctionColor = new formattingSettings.ColorPicker({
        name: "conjunctionColor",
        displayName: "'and' color",
        value: { value: null }
    });

    slices = [this.valueColor, this.operatorColor, this.conjunctionColor];
}

class SlicerModeCard extends formattingSettings.SimpleCard {
    name = "slicerMode";
    displayName = "Slicer mode";

    defaultOp = new formattingSettings.ItemDropdown({
        name: "defaultOp",
        displayName: "Default operator",
        description: "Operator selected on first load when no persisted state exists.",
        value: { value: "between", displayName: "Between" },
        items: [
            { value: "between", displayName: "Between" },
            { value: "gt",      displayName: "Greater than" },
            { value: "gte",     displayName: "Greater than or equal" },
            { value: "lt",      displayName: "Less than" },
            { value: "lte",     displayName: "Less than or equal" },
            { value: "eq",      displayName: "Equals" }
        ]
    });

    showBetween = new formattingSettings.ToggleSwitch({ name: "showBetween", displayName: "Show Between",               value: true });
    showGt      = new formattingSettings.ToggleSwitch({ name: "showGt",      displayName: "Show Greater than",          value: true });
    showGte     = new formattingSettings.ToggleSwitch({ name: "showGte",     displayName: "Show Greater than or equal", value: true });
    showLt      = new formattingSettings.ToggleSwitch({ name: "showLt",      displayName: "Show Less than",             value: true });
    showLte     = new formattingSettings.ToggleSwitch({ name: "showLte",     displayName: "Show Less than or equal",    value: true });
    showEq      = new formattingSettings.ToggleSwitch({ name: "showEq",      displayName: "Show Equals",                value: true });

    slices = [
        this.defaultOp,
        this.showBetween, this.showGt, this.showGte, this.showLt, this.showLte, this.showEq
    ];
}

class ScalingCard extends formattingSettings.SimpleCard {
    name = "scaling";
    displayName = "Scaling";

    scaleMode = new formattingSettings.ItemDropdown({
        name: "scaleMode",
        displayName: "Scale mode",
        description: "Auto: chrome (padding/gap/thumb/icon) scales with container height. Fixed: explicit multiplier.",
        value: { value: "auto", displayName: "Auto" },
        items: [
            { value: "auto",  displayName: "Auto" },
            { value: "fixed", displayName: "Fixed" }
        ]
    });

    referenceSize = new formattingSettings.NumUpDown({
        name: "referenceSize",
        displayName: "Reference height (px)",
        description: "Container height where scale = 1.0. Default 36 = the natural slicer height.",
        value: 36
    });

    textScaling = new formattingSettings.NumUpDown({
        name: "textScaling",
        displayName: "Text scaling (0-100%)",
        description: "0 = text stays at the px size you set. 100 = text fully scales with container. Values in between blend.",
        value: 0
    });

    fixedScale = new formattingSettings.NumUpDown({
        name: "fixedScale",
        displayName: "Fixed scale value",
        value: 1
    });

    minScale = new formattingSettings.NumUpDown({
        name: "minScale",
        displayName: "Min scale",
        value: 0.5
    });

    maxScale = new formattingSettings.NumUpDown({
        name: "maxScale",
        displayName: "Max scale",
        value: 8
    });

    slices = [this.scaleMode, this.referenceSize, this.textScaling, this.fixedScale, this.minScale, this.maxScale];
}

export class VisualSettings extends formattingSettings.Model {
    appearance = new AppearanceCard();
    slicerMode = new SlicerModeCard();
    operatorPill = new OperatorPillCard();
    sliderArea = new SliderAreaCard();
    track = new TrackCard();
    thumbs = new ThumbsCard();
    ticks = new TicksCard();
    inputText = new InputTextCard();
    scaling = new ScalingCard();

    cards = [
        this.appearance,
        this.slicerMode,
        this.operatorPill,
        this.sliderArea,
        this.track,
        this.thumbs,
        this.ticks,
        this.inputText,
        this.scaling
    ];
}

/** Parent §3.9: report-theme wildcard values can leave a dropdown `undefined`
 *  or a number non-numeric after populate. Reset those slices to defaults. */
export function sanitizeSettings(m: VisualSettings): VisualSettings {
    const defaults = new Map<string, formattingSettings.Slice>();
    for (const card of new VisualSettings().cards) for (const s of (card as formattingSettings.SimpleCard).slices) defaults.set(`${card.name}.${s.name}`, s);
    for (const card of m.cards) {
        for (const slice of (card as formattingSettings.SimpleCard).slices) {
            const fallback = defaults.get(`${card.name}.${slice.name}`);
            if (slice instanceof formattingSettings.ItemDropdown && fallback instanceof formattingSettings.ItemDropdown) {
                if (!slice.items.some(i => i.value === slice.value?.value)) slice.value = fallback.value;
            } else if (slice instanceof formattingSettings.NumUpDown && fallback instanceof formattingSettings.NumUpDown) {
                if (!Number.isFinite(Number(slice.value))) slice.value = fallback.value;
            }
        }
    }
    return m;
}
