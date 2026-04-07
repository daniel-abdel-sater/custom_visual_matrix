"use strict";

import powerbi from "powerbi-visuals-api";
import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";

export class ColorSettings extends formattingSettings.SimpleCard {
    name = "colorSettings";
    displayName = "Colors";

    darkMode = new formattingSettings.ToggleSwitch({
        name: "darkMode",
        displayName: "Dark Mode",
        value: true,
    });
    containerBackground = new formattingSettings.ColorPicker({
        name: "containerBackground",
        displayName: "Container background",
        value: { value: "" },
    });
    panelBackground = new formattingSettings.ColorPicker({
        name: "panelBackground",
        displayName: "Panel background",
        value: { value: "" },
    });
    panelBorder = new formattingSettings.ColorPicker({
        name: "panelBorder",
        displayName: "Panel border",
        value: { value: "" },
    });
    pageBackground = new formattingSettings.ColorPicker({
        name: "pageBackground",
        displayName: "Page / widget background",
        value: { value: "" },
    });
    titleText = new formattingSettings.ColorPicker({
        name: "titleText",
        displayName: "Title text",
        value: { value: "" },
    });
    bodyText = new formattingSettings.ColorPicker({
        name: "bodyText",
        displayName: "Body text",
        value: { value: "" },
    });
    mutedText = new formattingSettings.ColorPicker({
        name: "mutedText",
        displayName: "Muted / timestamp text",
        value: { value: "" },
    });
    iconColor = new formattingSettings.ColorPicker({
        name: "iconColor",
        displayName: "Icon color",
        value: { value: "" },
    });
    badgeBackground = new formattingSettings.ColorPicker({
        name: "badgeBackground",
        displayName: "Badge background",
        value: { value: "" },
    });
    badgeText = new formattingSettings.ColorPicker({
        name: "badgeText",
        displayName: "Badge text",
        value: { value: "" },
    });
    accentColor = new formattingSettings.ColorPicker({
        name: "accentColor",
        displayName: "Accent (active icon, Send button)",
        value: { value: "" },
    });
    inputBackground = new formattingSettings.ColorPicker({
        name: "inputBackground",
        displayName: "Input background",
        value: { value: "" },
    });
    inputBorder = new formattingSettings.ColorPicker({
        name: "inputBorder",
        displayName: "Input border",
        value: { value: "" },
    });
    inputText = new formattingSettings.ColorPicker({
        name: "inputText",
        displayName: "Input text",
        value: { value: "" },
    });

    slices = [
        this.darkMode,
        this.containerBackground, this.panelBackground, this.panelBorder, this.pageBackground,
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
        description: "Container dimension (px) where scale = 1.0.",
        value: 1200,
    });
    minScale = new formattingSettings.NumUpDown({
        name: "minScale",
        displayName: "Min Scale",
        value: 1,
    });
    maxScale = new formattingSettings.NumUpDown({
        name: "maxScale",
        displayName: "Max Scale",
        value: 2.5,
    });
    fixedScale = new formattingSettings.NumUpDown({
        name: "fixedScale",
        displayName: "Fixed Scale Value",
        value: 1,
    });

    slices = [this.scaleMode, this.referenceSize, this.minScale, this.maxScale, this.fixedScale];
}

export class IconLayoutCard extends formattingSettings.SimpleCard {
    name = "iconLayout";
    displayName = "Icon Layout";

    iconDirection = new formattingSettings.ItemDropdown({
        name: "iconDirection",
        displayName: "Icon Direction",
        value: { value: "horizontal", displayName: "Horizontal" },
        items: [
            { value: "horizontal", displayName: "Horizontal" },
            { value: "vertical", displayName: "Vertical" },
        ],
    });
    iconPosition = new formattingSettings.ItemDropdown({
        name: "iconPosition",
        displayName: "Icon Position",
        value: { value: "top-left", displayName: "Top Left" },
        items: [
            { value: "top-left", displayName: "Top Left" },
            { value: "top-center", displayName: "Top Center" },
            { value: "top-right", displayName: "Top Right" },
            { value: "bottom-left", displayName: "Bottom Left" },
            { value: "bottom-center", displayName: "Bottom Center" },
            { value: "bottom-right", displayName: "Bottom Right" },
        ],
    });
    iconGap = new formattingSettings.NumUpDown({
        name: "iconGap",
        displayName: "Gap Between Icons (px)",
        value: 6,
    });

    iconPadTop = new formattingSettings.NumUpDown({
        name: "iconPadTop",
        displayName: "Space Top (px)",
        value: 6,
    });
    iconPadBottom = new formattingSettings.NumUpDown({
        name: "iconPadBottom",
        displayName: "Space Bottom (px)",
        value: 6,
    });
    iconPadLeft = new formattingSettings.NumUpDown({
        name: "iconPadLeft",
        displayName: "Space Left (px)",
        value: 6,
    });
    iconPadRight = new formattingSettings.NumUpDown({
        name: "iconPadRight",
        displayName: "Space Right (px)",
        value: 6,
    });

    slices = [this.iconDirection, this.iconPosition, this.iconGap,
        this.iconPadTop, this.iconPadBottom, this.iconPadLeft, this.iconPadRight];
}

export class VisualFormattingSettingsModel extends formattingSettings.Model {
    colorSettings = new ColorSettings();
    flowTriggers = new FlowTriggerSettings();
    scaling = new ScalingCard();
    iconLayout = new IconLayoutCard();
    cards = [this.colorSettings, this.flowTriggers, this.scaling, this.iconLayout];
}
