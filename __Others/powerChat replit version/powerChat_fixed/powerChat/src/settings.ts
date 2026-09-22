"use strict";

import powerbi from "powerbi-visuals-api";
import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";

export class ColorSettings extends formattingSettings.SimpleCard {
    name = "colorSettings";
    displayName = "Colors";

    darkMode = new formattingSettings.ToggleSwitch({
        name: "darkMode",
        displayName: "Dark Mode",
        value: false,
    });
    panelBackground = new formattingSettings.ColorPicker({
        name: "panelBackground",
        displayName: "Panel background",
        value: { value: "#ffffff" },
    });
    panelBorder = new formattingSettings.ColorPicker({
        name: "panelBorder",
        displayName: "Panel border",
        value: { value: "#e5e7eb" },
    });
    pageBackground = new formattingSettings.ColorPicker({
        name: "pageBackground",
        displayName: "Page / widget background",
        value: { value: "#f3f4f6" },
    });
    titleText = new formattingSettings.ColorPicker({
        name: "titleText",
        displayName: "Title text",
        value: { value: "#111827" },
    });
    bodyText = new formattingSettings.ColorPicker({
        name: "bodyText",
        displayName: "Body text",
        value: { value: "#6b7280" },
    });
    mutedText = new formattingSettings.ColorPicker({
        name: "mutedText",
        displayName: "Muted / timestamp text",
        value: { value: "#9ca3af" },
    });
    iconColor = new formattingSettings.ColorPicker({
        name: "iconColor",
        displayName: "Icon color",
        value: { value: "#4b5563" },
    });
    badgeBackground = new formattingSettings.ColorPicker({
        name: "badgeBackground",
        displayName: "Badge background",
        value: { value: "#3b82f6" },
    });
    badgeText = new formattingSettings.ColorPicker({
        name: "badgeText",
        displayName: "Badge text",
        value: { value: "#ffffff" },
    });
    accentColor = new formattingSettings.ColorPicker({
        name: "accentColor",
        displayName: "Accent (active icon, Send button)",
        value: { value: "#2563eb" },
    });
    inputBackground = new formattingSettings.ColorPicker({
        name: "inputBackground",
        displayName: "Input background",
        value: { value: "#ffffff" },
    });
    inputBorder = new formattingSettings.ColorPicker({
        name: "inputBorder",
        displayName: "Input border",
        value: { value: "#e5e7eb" },
    });
    inputText = new formattingSettings.ColorPicker({
        name: "inputText",
        displayName: "Input text",
        value: { value: "#374151" },
    });

    slices = [
        this.darkMode,
        this.panelBackground, this.panelBorder, this.pageBackground,
        this.titleText, this.bodyText, this.mutedText,
        this.iconColor, this.badgeBackground, this.badgeText,
        this.accentColor, this.inputBackground, this.inputBorder, this.inputText,
    ];
}

export class FlowTriggerSettings extends formattingSettings.SimpleCard {
    name = "flowTriggers";
    displayName = "Power Automate Triggers";

    sendMessageUrl = new formattingSettings.TextInput({
        name: "sendMessageUrl",
        displayName: "Send Message flow URL",
        value: "",
        placeholder: "https://prod-xx.logic.azure.com/workflows/...",
    });
    markReadUrl = new formattingSettings.TextInput({
        name: "markReadUrl",
        displayName: "Mark Read flow URL",
        value: "",
        placeholder: "https://prod-xx.logic.azure.com/workflows/...",
    });

    slices = [this.sendMessageUrl, this.markReadUrl];
}

export class ScalingCard extends formattingSettings.SimpleCard {
    name = "scaling";
    displayName = "Scaling";

    scaleMode = new formattingSettings.ItemDropdown({
        name: "scaleMode",
        displayName: "Scale Mode",
        value: { value: "auto", displayName: "Auto" },
        items: [
            { value: "auto", displayName: "Auto" },
            { value: "fixed", displayName: "Fixed" },
        ],
    });
    referenceSize = new formattingSettings.NumUpDown({
        name: "referenceSize",
        displayName: "Reference Size (px)",
        description: "Container dimension (px) where scale = 1.0. Lower = scales up sooner.",
        value: 1200,
    });
    minScale = new formattingSettings.NumUpDown({
        name: "minScale",
        displayName: "Min Scale",
        description: "Minimum scale factor (floor).",
        value: 1,
    });
    maxScale = new formattingSettings.NumUpDown({
        name: "maxScale",
        displayName: "Max Scale",
        description: "Maximum scale factor (ceiling).",
        value: 2.5,
    });
    fixedScale = new formattingSettings.NumUpDown({
        name: "fixedScale",
        displayName: "Fixed Scale Value",
        value: 1,
    });

    slices = [this.scaleMode, this.referenceSize, this.minScale, this.maxScale, this.fixedScale];
}

export class VisualFormattingSettingsModel extends formattingSettings.Model {
    colorSettings = new ColorSettings();
    flowTriggers = new FlowTriggerSettings();
    scaling = new ScalingCard();
    cards = [this.colorSettings, this.flowTriggers, this.scaling];
}
