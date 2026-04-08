"use strict";

import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";

class AISettingsCard extends formattingSettings.SimpleCard {
    webhookUrl = new formattingSettings.TextInput({
        name: "webhookUrl",
        displayName: "AI Webhook URL",
        description: "POST endpoint that receives { query, fields } and returns { values: string[] }. Example: https://your-server.com/api/search",
        placeholder: "https://your-server.com/api/search",
        value: ""
    });

    fuzzyThreshold = new formattingSettings.NumUpDown({
        name: "fuzzyThreshold",
        displayName: "Fuzzy Match Threshold",
        description: "0 = loosest (match everything), 1 = strictest (exact only). Higher values return fewer results.",
        value: 0.35,
        options: { minValue: { type: powerbi.visuals.ValidatorType.Min, value: 0 }, maxValue: { type: powerbi.visuals.ValidatorType.Max, value: 1 } }
    });

    maxRows = new formattingSettings.NumUpDown({
        name: "maxRows",
        displayName: "Max Rows to Process",
        description: "Limits the number of data rows processed for filtering",
        value: 10000,
        options: { minValue: { type: powerbi.visuals.ValidatorType.Min, value: 100 }, maxValue: { type: powerbi.visuals.ValidatorType.Max, value: 30000 } }
    });

    defaultMode = new formattingSettings.ItemDropdown({
        name: "defaultMode",
        displayName: "Default Search Mode",
        description: "The search mode used when the visual first loads",
        items: [
            { value: "contains", displayName: "Contains" },
            { value: "exact", displayName: "Exact" },
            { value: "fuzzy", displayName: "Fuzzy" },
            { value: "ai", displayName: "AI" }
        ],
        value: { value: "contains", displayName: "Contains" }
    });

    name: string = "aiSettings";
    displayName: string = "Search Settings";
    slices = [this.webhookUrl, this.defaultMode, this.fuzzyThreshold, this.maxRows];
}

class AppearanceCard extends formattingSettings.SimpleCard {
    darkMode = new formattingSettings.ToggleSwitch({
        name: "darkMode",
        displayName: "Dark Mode",
        description: "Switch between dark and light color scheme",
        value: false
    });

    inputTextColor = new formattingSettings.ColorPicker({
        name: "inputTextColor",
        displayName: "Input Text Color",
        description: "Color of the search input text",
        value: { value: "" }
    });

    chipTextColor = new formattingSettings.ColorPicker({
        name: "chipTextColor",
        displayName: "Chip Text Color",
        description: "Text color of the search term chips",
        value: { value: "" }
    });

    chipBgColor = new formattingSettings.ColorPicker({
        name: "chipBgColor",
        displayName: "Chip Background",
        description: "Background color of the search term chips",
        value: { value: "" }
    });

    statusTextColor = new formattingSettings.ColorPicker({
        name: "statusTextColor",
        displayName: "Status Text Color",
        description: "Color of the result/status text below the slicer",
        value: { value: "" }
    });

    name: string = "appearance";
    displayName: string = "Appearance";
    slices = [this.darkMode, this.inputTextColor, this.chipTextColor, this.chipBgColor, this.statusTextColor];
}

class ScaleCard extends formattingSettings.SimpleCard {
    scaleMode = new formattingSettings.ItemDropdown({
        name: "scaleMode",
        displayName: "Scale Mode",
        description: "Auto scales based on container size; Fixed uses a manual value",
        items: [
            { value: "auto", displayName: "Auto" },
            { value: "fixed", displayName: "Fixed" }
        ],
        value: { value: "auto", displayName: "Auto" }
    });

    refSize = new formattingSettings.NumUpDown({
        name: "refSize",
        displayName: "Reference Size",
        description: "Container size (px) at which scale = 1.0",
        value: 600,
        options: { minValue: { type: powerbi.visuals.ValidatorType.Min, value: 200 }, maxValue: { type: powerbi.visuals.ValidatorType.Max, value: 2000 } }
    });

    minScale = new formattingSettings.NumUpDown({
        name: "minScale",
        displayName: "Min Scale",
        value: 0.7,
        options: { minValue: { type: powerbi.visuals.ValidatorType.Min, value: 0.3 }, maxValue: { type: powerbi.visuals.ValidatorType.Max, value: 2 } }
    });

    maxScale = new formattingSettings.NumUpDown({
        name: "maxScale",
        displayName: "Max Scale",
        value: 2.5,
        options: { minValue: { type: powerbi.visuals.ValidatorType.Min, value: 1 }, maxValue: { type: powerbi.visuals.ValidatorType.Max, value: 5 } }
    });

    fixedScale = new formattingSettings.NumUpDown({
        name: "fixedScale",
        displayName: "Fixed Scale",
        description: "Manual scale factor when Scale Mode is Fixed",
        value: 1.0,
        options: { minValue: { type: powerbi.visuals.ValidatorType.Min, value: 0.5 }, maxValue: { type: powerbi.visuals.ValidatorType.Max, value: 4 } }
    });

    name: string = "scale";
    displayName: string = "Scale";
    slices = [this.scaleMode, this.refSize, this.minScale, this.maxScale, this.fixedScale];
}

export class VisualFormattingSettingsModel extends formattingSettings.Model {
    aiSettingsCard = new AISettingsCard();
    appearanceCard = new AppearanceCard();
    scaleCard = new ScaleCard();

    cards = [this.aiSettingsCard, this.appearanceCard, this.scaleCard];
}
