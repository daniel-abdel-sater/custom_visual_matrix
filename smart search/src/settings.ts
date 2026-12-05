"use strict";

import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";

// ── Pro Settings (composite card, 3 collapsible groups) ────────────────
class ProCard extends formattingSettings.CompositeCard {
    // License entry lives in the visual body (masked overlay) — NOT in the format pane,
    // so the key value is never displayed in plaintext after entry. Persistence path
    // (`pro.licenseKey`) stays declared in capabilities.json so host.persistProperties works.

    // ── Subgroup 1: Per-Value Indicator ───────────────────────────
    perValue = new formattingSettings.ToggleSwitch({
        name: "perValue",
        displayName: "Per-Value Default 🔒",
        description: "Enable per-value mode tracking. Requires Pro subscription.",
        value: false
    });

    dotColorOn = new formattingSettings.ColorPicker({
        name: "dotColorOn",
        displayName: "Dot Color (On)",
        description: "Color of the per-value dot when active",
        value: { value: "" }
    });

    dotColorOff = new formattingSettings.ColorPicker({
        name: "dotColorOff",
        displayName: "Dot Color (Off)",
        description: "Color of the per-value dot when inactive",
        value: { value: "" }
    });

    haloAnimation = new formattingSettings.ToggleSwitch({
        name: "haloAnimation",
        displayName: "Halo Animation",
        description: "Enable the breathing halo animation on the dot when active",
        value: true
    });

    perValueGroup = new formattingSettings.Group({
        name: "perValueGroup",
        displayName: "Per-Value Indicator",
        slices: [this.perValue, this.dotColorOn, this.dotColorOff, this.haloAnimation]
    });

    // ── Subgroup 2: AI Mode ───────────────────────────────────────
    aiMode = new formattingSettings.ToggleSwitch({
        name: "aiMode",
        displayName: "AI Mode 🔒",
        description: "Enable AI search powered by your webhook. Requires Pro subscription.",
        value: false
    });

    aiWebhookUrl = new formattingSettings.TextInput({
        name: "aiWebhookUrl",
        displayName: "AI Webhook URL",
        description: "POST endpoint that receives { query, fields } and returns { values: string[] }.",
        placeholder: "https://your-server.com/api/search",
        value: ""
    });

    aiBtnBgColor = new formattingSettings.ColorPicker({
        name: "aiBtnBgColor",
        displayName: "AI Button Background",
        description: "Background color of the AI mode button (text/icon gradient unchanged). Default: transparent.",
        value: { value: "" }
    });

    aiGroup = new formattingSettings.Group({
        name: "aiGroup",
        displayName: "AI Mode",
        slices: [this.aiMode, this.aiWebhookUrl, this.aiBtnBgColor]
    });

    // ── Subgroup 3: Search Appearance ─────────────────────────────
    inlineSearch = new formattingSettings.ToggleSwitch({
        name: "inlineSearch",
        displayName: "Inline Search 🔒",
        description: "Ghost autocomplete inside the input. Requires Pro subscription.",
        value: false
    });

    condensed = new formattingSettings.ToggleSwitch({
        name: "condensed",
        displayName: "Condensed Layout 🔒",
        description: "Compact single-row layout with a cycling mode pill. Requires Pro subscription.",
        value: false
    });

    searchAppearanceGroup = new formattingSettings.Group({
        name: "searchAppearanceGroup",
        displayName: "Search Appearance",
        slices: [this.inlineSearch, this.condensed]
    });

    name: string = "pro";
    displayName: string = "Pro Settings";
    groups = [this.perValueGroup, this.aiGroup, this.searchAppearanceGroup];
}

class SearchSettingsCard extends formattingSettings.SimpleCard {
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
            { value: "fuzzy", displayName: "Fuzzy" }
            // AI is appended dynamically in getFormattingModel when Pro is unlocked
        ],
        value: { value: "contains", displayName: "Contains" }
    });

    name: string = "searchSettings";
    displayName: string = "Search Settings";
    slices = [this.defaultMode, this.fuzzyThreshold, this.maxRows];
}

class SelectionCard extends formattingSettings.SimpleCard {
    selectionMode = new formattingSettings.ItemDropdown({
        name: "selectionMode",
        displayName: "Selection Mode",
        description: "Multi select keeps every chip. Single select keeps one chip: each new term replaces the last.",
        items: [
            { value: "multi", displayName: "Multi select" },
            { value: "single", displayName: "Single select" }
        ],
        value: { value: "multi", displayName: "Multi select" }
    });

    requireSelection = new formattingSettings.ToggleSwitch({
        name: "requireSelection",
        displayName: "Require Selection",
        description: "When nothing is selected, the visuals on the page stay empty until the user selects or excludes a value.",
        value: false
    });

    name: string = "selectionSettings";
    displayName: string = "Selection";
    slices = [this.selectionMode, this.requireSelection];
}

export const THEME_ITEMS: powerbi.IEnumMember[] = [
    { value: "light", displayName: "Light" },
    { value: "dark", displayName: "Dark" },
    { value: "transparent", displayName: "Transparent" }
];

class AppearanceCard extends formattingSettings.SimpleCard {
    // Replaces the old darkMode toggle (still declared in capabilities so saved reports migrate, see resolveThemeMode)
    themeMode = new formattingSettings.ItemDropdown({
        name: "themeMode",
        displayName: "Theme",
        description: "Light / Dark colour scheme. Transparent: dark text with no input or button fills, so the report background shows through.",
        items: THEME_ITEMS,
        value: THEME_ITEMS[0]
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

    bgColor = new formattingSettings.ColorPicker({
        name: "bgColor",
        displayName: "Background Color",
        description: "Visual canvas background color",
        value: { value: "" }
    });

    searchBgColor = new formattingSettings.ColorPicker({
        name: "searchBgColor",
        displayName: "Search Background",
        description: "Background color of the search input",
        value: { value: "" }
    });

    focusBorderColor = new formattingSettings.ColorPicker({
        name: "focusBorderColor",
        displayName: "Focus Border",
        description: "Border color of the search box when focused",
        value: { value: "" }
    });

    includedBgColor = new formattingSettings.ColorPicker({
        name: "includedBgColor",
        displayName: "Included Header / Indicator",
        description: "Background color of the Included Values title and the positive count indicator",
        value: { value: "" }
    });

    excludedBgColor = new formattingSettings.ColorPicker({
        name: "excludedBgColor",
        displayName: "Excluded Header / Indicator",
        description: "Background color of the Excluded Values title and the negative count indicator",
        value: { value: "" }
    });

    modeBtnBgColor = new formattingSettings.ColorPicker({
        name: "modeBtnBgColor",
        displayName: "Mode Button Background",
        description: "Background color of mode buttons (Contains / Exact / Fuzzy) in both layouts. Default: transparent.",
        value: { value: "" }
    });

    modeBtnTextColor = new formattingSettings.ColorPicker({
        name: "modeBtnTextColor",
        displayName: "Mode Button Text",
        description: "Text color of mode buttons in both layouts. Default: black.",
        value: { value: "" }
    });

    modeBtnHoverBgColor = new formattingSettings.ColorPicker({
        name: "modeBtnHoverBgColor",
        displayName: "Mode Button Hover Background",
        description: "Background color on hover (does not affect AI mode). Default: transparent.",
        value: { value: "" }
    });

    modeBtnHoverTextColor = new formattingSettings.ColorPicker({
        name: "modeBtnHoverTextColor",
        displayName: "Mode Button Hover Text",
        description: "Text color on hover (does not affect AI mode). Default: inherits.",
        value: { value: "" }
    });

    modeBtnActiveBgColor = new formattingSettings.ColorPicker({
        name: "modeBtnActiveBgColor",
        displayName: "Mode Button Selected Background",
        description: "Background color of the selected mode button (does not affect AI mode). Default: transparent.",
        value: { value: "" }
    });

    modeBtnActiveTextColor = new formattingSettings.ColorPicker({
        name: "modeBtnActiveTextColor",
        displayName: "Mode Button Selected Text",
        description: "Text color of the selected mode button (does not affect AI mode). Default: inherits.",
        value: { value: "" }
    });

    name: string = "appearance";
    displayName: string = "Appearance";
    slices = [this.themeMode, this.searchBgColor, this.focusBorderColor, this.inputTextColor, this.chipTextColor, this.chipBgColor, this.includedBgColor, this.excludedBgColor, this.statusTextColor, this.modeBtnBgColor, this.modeBtnTextColor, this.modeBtnHoverBgColor, this.modeBtnHoverTextColor, this.modeBtnActiveBgColor, this.modeBtnActiveTextColor];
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

class ModeVisibilityCard extends formattingSettings.SimpleCard {
    showContains = new formattingSettings.ToggleSwitch({
        name: "showContains",
        displayName: "Show Contains",
        description: "Show the Contains mode button in the visual",
        value: true
    });

    showExact = new formattingSettings.ToggleSwitch({
        name: "showExact",
        displayName: "Show Exact",
        description: "Show the Exact mode button in the visual",
        value: true
    });

    showFuzzy = new formattingSettings.ToggleSwitch({
        name: "showFuzzy",
        displayName: "Show Fuzzy",
        description: "Show the Fuzzy mode button in the visual",
        value: true
    });

    enableNegation = new formattingSettings.ToggleSwitch({
        name: "enableNegation",
        displayName: "Enable Negation (!term or -term)",
        description: "When on, chips prefixed with ! or - exclude matching values (local modes only)",
        value: false
    });

    name: string = "modeVisibility";
    displayName: string = "Mode Buttons";
    slices = [this.showContains, this.showExact, this.showFuzzy, this.enableNegation];
}

export class VisualFormattingSettingsModel extends formattingSettings.Model {
    proCard = new ProCard();
    searchSettingsCard = new SearchSettingsCard();
    selectionCard = new SelectionCard();
    appearanceCard = new AppearanceCard();
    modeVisibilityCard = new ModeVisibilityCard();
    scaleCard = new ScaleCard();

    cards = [this.proCard, this.searchSettingsCard, this.selectionCard, this.appearanceCard, this.modeVisibilityCard, this.scaleCard];
}

// Parent §3.9: a report theme's visualStyles["*"]["*"] can push any value into a matching
// object/property. Reset dropdowns whose value isn't an item and clamp numbers, so no reader sees undefined/NaN.
export function sanitizeSettings(model: VisualFormattingSettingsModel): VisualFormattingSettingsModel {
    const defaults = new VisualFormattingSettingsModel();
    const slicesOf = (card: any): any[] => card.slices ?? (card.groups ?? []).flatMap((g: any) => g.slices ?? []);
    model.cards.forEach((card: any, ci) => {
        const defSlices = slicesOf(defaults.cards[ci]);
        slicesOf(card).forEach((slice: any) => {
            const def = defSlices.find((d: any) => d.name === slice.name);
            if (!def) return;
            if (slice instanceof formattingSettings.ItemDropdown) {
                const items = (slice.items ?? []) as powerbi.IEnumMember[];
                if (!items.some(i => i.value === slice.value?.value)) slice.value = def.value;
            } else if (slice instanceof formattingSettings.NumUpDown) {
                const v = slice.value as unknown;
                if (typeof v !== "number" || !isFinite(v)) { slice.value = def.value; return; }
                const min = slice.options?.minValue?.value, max = slice.options?.maxValue?.value;
                slice.value = Math.max(min ?? -Infinity, Math.min(max ?? Infinity, v));
            }
        });
    });
    return model;
}
