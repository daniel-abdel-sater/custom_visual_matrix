"use strict";

import powerbi from "powerbi-visuals-api";
import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";

const Card = formattingSettings.SimpleCard;

/**
 * Sentinel default for every ColorPicker.
 *
 * Empty string = "no user choice" → the runtime resolver in visual.ts
 * (`Visual.color()`) substitutes the active theme palette (Dark or Light).
 * The instant the user picks a real colour in the format pane, that value
 * becomes non-empty and overrides the theme.
 */
const C = (name: string, displayName: string, description?: string): formattingSettings.ColorPicker =>
    new formattingSettings.ColorPicker({
        name, displayName, value: { value: "" },
        ...(description ? { description } : {})
    });

class ContainerCard extends Card {
    name = "container";
    displayName = "Container";

    theme = new formattingSettings.ItemDropdown({
        name: "theme", displayName: "Theme",
        description: "Sets the overall colour palette. Transparent: dark palette with no background fills, so the report page shows through. Individual colour overrides persist when you switch themes.",
        items: [
            { value: "dark",  displayName: "Dark"  },
            { value: "light", displayName: "Light" },
            { value: "transparent", displayName: "Transparent" }
        ],
        value: { value: "dark", displayName: "Dark" }
    });
    background  = C("background",  "Background",   "Visual container background colour. Leave empty to follow the theme default.");
    borderColor = C("borderColor", "Border Color",  "Colour of the visual's outer border.");
    borderRadius = new formattingSettings.NumUpDown({
        name: "borderRadius", displayName: "Corner Radius",
        description: "Roundness of the visual's corners (px).",
        value: 18
    });
    padding = new formattingSettings.NumUpDown({
        name: "padding", displayName: "Padding",
        description: "Inner spacing between the border and the visual content (px).",
        value: 22
    });

    slices = [this.theme, this.background, this.borderColor, this.borderRadius, this.padding];
}

class HeaderCard extends Card {
    name = "header";
    displayName = "Header";

    show = new formattingSettings.ToggleSwitch({
        name: "show", displayName: "Show",
        description: "Show or hide the top header bar (label + scope).",
        value: true
    });
    labelText = new formattingSettings.TextInput({
        name: "labelText", displayName: "Label Text",
        description: "Left label text above the track (e.g. 'RANGE', 'DATE FILTER').",
        value: "RANGE", placeholder: "RANGE"
    });
    labelColor    = C("labelColor", "Label Color",  "Colour of the header label text.");
    labelFontSize = new formattingSettings.NumUpDown({
        name: "labelFontSize", displayName: "Label Font Size",
        description: "Font size of the header label (px).",
        value: 11
    });
    scopeLabel = new formattingSettings.TextInput({
        name: "scopeLabel", displayName: "Scope Label (auto if blank)",
        description: "Right label showing the active time scope. Auto-generated from the selection when left blank.",
        value: "", placeholder: "JANUARY 2026"
    });
    scopeColor    = C("scopeColor", "Scope Color",  "Colour of the scope label text.");
    scopeFontSize = new formattingSettings.NumUpDown({
        name: "scopeFontSize", displayName: "Scope Font Size",
        description: "Font size of the scope label (px).",
        value: 11
    });

    slices = [this.show, this.labelText, this.labelColor, this.labelFontSize, this.scopeLabel, this.scopeColor, this.scopeFontSize];
}

class ReadoutCard extends Card {
    name = "readout";
    displayName = "Range Readout";

    show = new formattingSettings.ToggleSwitch({
        name: "show", displayName: "Show",
        description: "Show or hide the date readout row (start → end · span).",
        value: true
    });
    valueColor    = C("valueColor",     "Date Value Color",      "Colour of the start and end date values.");
    valueFontSize = new formattingSettings.NumUpDown({
        name: "valueFontSize", displayName: "Date Value Font Size",
        description: "Font size of the start and end date values (px).",
        value: 13
    });
    separatorColor    = C("separatorColor", "Separator Color",    "Colour of the → arrow between the two dates.");
    separatorFontSize = new formattingSettings.NumUpDown({
        name: "separatorFontSize", displayName: "Separator Font Size",
        description: "Font size of the → separator arrow (px).",
        value: 13
    });
    spanColor    = C("spanColor", "Span Counter Color",  "Colour of the span counter (e.g. · 14D, · 3MO).");
    spanFontSize = new formattingSettings.NumUpDown({
        name: "spanFontSize", displayName: "Span Counter Font Size",
        description: "Font size of the span counter (px).",
        value: 12
    });
    dateFormat = new formattingSettings.ItemDropdown({
        name: "dateFormat", displayName: "Date Format",
        description: "How dates are displayed in the readout chips and thumb tooltips.",
        items: [
            { value: "auto",      displayName: "Auto" },
            { value: "shortDate", displayName: "Short Date (Jan 12)" },
            { value: "longDate",  displayName: "Long Date (Jan 12, 2026)" },
            { value: "iso",       displayName: "ISO (2026-01-12)" }
        ],
        value: { value: "auto", displayName: "Auto" }
    });

    slices = [this.show, this.dateFormat, this.valueColor, this.valueFontSize, this.separatorColor, this.separatorFontSize, this.spanColor, this.spanFontSize];
}

class TrackCard extends Card {
    name = "track";
    displayName = "Track";

    trackColor    = C("trackColor",    "Track Color",      "Background colour of the unselected track area and dim histogram bars.");
    fillColor     = C("fillColor",     "Fill Color",       "Colour of the selected range fill and lit histogram bars.");
    fillGlowColor = C("fillGlowColor", "Fill Glow Color",  "Outer glow halo colour around the selected fill.");
    fillGlowSize  = new formattingSettings.NumUpDown({
        name: "fillGlowSize", displayName: "Fill Glow Size",
        description: "Spread radius of the fill glow (px). Set to 0 to disable.",
        value: 14
    });
    trackHeight = new formattingSettings.NumUpDown({
        name: "trackHeight", displayName: "Track Height",
        description: "Maximum height of the histogram bars area (px). Increase for a taller bar chart.",
        value: 50
    });
    animationColor = new formattingSettings.ColorPicker({
        name: "animationColor",
        displayName: "Animation Color",
        description: "Colour of the shimmer wave that sweeps across selected bars. Supports FX (lightning bolt) for measure-driven tinting.",
        value: { value: "" },
        instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule
    });
    animationDuration = new formattingSettings.NumUpDown({
        name: "animationDuration", displayName: "Animation Duration (s)",
        description: "Duration of one shimmer cycle in seconds. Lower values = faster pulse.",
        value: 2.6
    });
    animationOpacity = new formattingSettings.NumUpDown({
        name: "animationOpacity", displayName: "Animation Opacity (0-1)",
        description: "Peak brightness of the shimmer wave (0 = off, 1 = fully opaque).",
        value: 0.7
    });

    slices = [this.trackColor, this.fillColor, this.fillGlowColor, this.fillGlowSize, this.trackHeight, this.animationColor, this.animationDuration, this.animationOpacity];
}

class ThumbsCard extends Card {
    name = "thumbs";
    displayName = "Thumbs";

    fillColor   = C("fillColor",   "Fill Color",   "Fill colour of the thumb knobs.");
    borderColor = C("borderColor", "Border Color", "Border colour of the thumb knobs.");
    glowColor   = C("glowColor",   "Glow Color",   "Glow halo colour around the thumb knobs.");
    glowSize = new formattingSettings.NumUpDown({
        name: "glowSize", displayName: "Glow Size",
        description: "Spread radius of the thumb glow (px). Set to 0 to disable.",
        value: 18
    });
    size = new formattingSettings.NumUpDown({
        name: "size", displayName: "Size",
        description: "Radius of the thumb knobs (px).",
        value: 6
    });
    borderWidth = new formattingSettings.NumUpDown({
        name: "borderWidth", displayName: "Border Width",
        description: "Thickness of the thumb knob border (px).",
        value: 1
    });
    thumbStick = new formattingSettings.NumUpDown({
        name: "thumbStick", displayName: "Stem Height (px)",
        description: "Height of the vertical stem connecting the upper and lower knobs (px). Increase to extend thumbs above or below the bars.",
        value: 70
    });

    slices = [this.fillColor, this.borderColor, this.glowColor, this.glowSize, this.size, this.borderWidth, this.thumbStick];
}

class TicksCard extends Card {
    name = "ticks";
    displayName = "Tick Marks";

    show = new formattingSettings.ToggleSwitch({
        name: "show", displayName: "Show",
        description: "Show or hide the tick marks below the track baseline.",
        value: true
    });
    minorColor = C("minorColor", "Minor Color", "Colour of the minor (unlabelled) tick marks.");
    majorColor = C("majorColor", "Major Color", "Colour of the major (labelled) tick marks.");
    majorEvery = new formattingSettings.NumUpDown({
        name: "majorEvery", displayName: "Major Every (Nth)",
        description: "A taller major tick is drawn every Nth bucket. Increase to reduce clutter on wide tracks.",
        value: 5
    });

    slices = [this.show, this.minorColor, this.majorColor, this.majorEvery];
}

class AxisLabelsCard extends Card {
    name = "axisLabels";
    displayName = "Axis Labels";

    show = new formattingSettings.ToggleSwitch({
        name: "show", displayName: "Show",
        description: "Show or hide the date labels beneath the tick marks.",
        value: true
    });
    color    = C("color", "Color", "Colour of the axis label text.");
    fontSize = new formattingSettings.NumUpDown({
        name: "fontSize", displayName: "Font Size",
        description: "Font size of the axis date labels (px).",
        value: 10
    });

    slices = [this.show, this.color, this.fontSize];
}

class TooltipCard extends Card {
    name = "tooltip";
    displayName = "Tooltip";

    show = new formattingSettings.ToggleSwitch({
        name: "show", displayName: "Show",
        description: "Show or hide the hover magnifier. Hover the track to preview surrounding dates; click any cell to set that date as the active thumb.",
        value: true
    });
    background  = C("background",  "Background",   "Magnifier popup background colour.");
    borderColor = C("borderColor", "Border Color",  "Magnifier popup border colour.");
    textColor   = C("textColor",   "Text Color",    "Text colour inside the magnifier popup.");
    fontSize = new formattingSettings.NumUpDown({
        name: "fontSize", displayName: "Font Size",
        description: "Font size of the date cells inside the magnifier (px).",
        value: 11
    });
    cellCount = new formattingSettings.NumUpDown({
        name: "cellCount", displayName: "Magnifier Cells (3-10)",
        description: "Number of date cells visible in the magnifier at once (3–10). More cells = wider context window.",
        value: 5
    });

    slices = [this.show, this.background, this.borderColor, this.textColor, this.fontSize, this.cellCount];
}

class PresetsCard extends Card {
    name = "presets";
    displayName = "Predefined Selections";

    showPresets = new formattingSettings.ToggleSwitch({
        name: "showPresets", displayName: "Show Presets",
        description: "Show or hide the preset chip row above the track. Click a chip to apply that range; click the active chip again to revert.",
        value: true
    });
    today        = new formattingSettings.ToggleSwitch({ name: "today",        displayName: "Today",           value: true  });
    yesterday    = new formattingSettings.ToggleSwitch({ name: "yesterday",    displayName: "Yesterday",       value: true  });
    thisWeek     = new formattingSettings.ToggleSwitch({ name: "thisWeek",     displayName: "This Week",       value: true  });
    thisMonth    = new formattingSettings.ToggleSwitch({ name: "thisMonth",    displayName: "This Month",      value: true  });
    thisQuarter  = new formattingSettings.ToggleSwitch({ name: "thisQuarter",  displayName: "This Quarter",   value: false });
    thisYear     = new formattingSettings.ToggleSwitch({ name: "thisYear",     displayName: "This Year",       value: true  });
    lastWeek     = new formattingSettings.ToggleSwitch({ name: "lastWeek",     displayName: "Last Week",       value: true  });
    lastMonth    = new formattingSettings.ToggleSwitch({ name: "lastMonth",    displayName: "Last Month",      value: true  });
    lastQuarter  = new formattingSettings.ToggleSwitch({ name: "lastQuarter",  displayName: "Last Quarter",   value: false });
    lastYear     = new formattingSettings.ToggleSwitch({ name: "lastYear",     displayName: "Last Year",       value: false });
    mtd          = new formattingSettings.ToggleSwitch({ name: "mtd",          displayName: "Month to Date",   value: false });
    qtd          = new formattingSettings.ToggleSwitch({ name: "qtd",          displayName: "Quarter to Date", value: false });
    ytd          = new formattingSettings.ToggleSwitch({ name: "ytd",          displayName: "Year to Date",    value: true  });
    last7        = new formattingSettings.ToggleSwitch({ name: "last7",        displayName: "Last 7 Days",     value: true  });
    last14       = new formattingSettings.ToggleSwitch({ name: "last14",       displayName: "Last 14 Days",    value: true  });
    last30       = new formattingSettings.ToggleSwitch({ name: "last30",       displayName: "Last 30 Days",    value: true  });
    last60       = new formattingSettings.ToggleSwitch({ name: "last60",       displayName: "Last 60 Days",    value: false });
    last90       = new formattingSettings.ToggleSwitch({ name: "last90",       displayName: "Last 90 Days",    value: false });
    last3Months  = new formattingSettings.ToggleSwitch({ name: "last3Months",  displayName: "Last 3 Months",   value: false });
    last6Months  = new formattingSettings.ToggleSwitch({ name: "last6Months",  displayName: "Last 6 Months",   value: false });
    last12Months = new formattingSettings.ToggleSwitch({ name: "last12Months", displayName: "Last 12 Months",  value: false });

    weekStart = new formattingSettings.ItemDropdown({
        name: "weekStart", displayName: "Week Starts On",
        description: "First day of the week for 'This Week' and 'Last Week' presets. Overridden by the Week Start field if bound.",
        items: [
            { value: "sun", displayName: "Sunday" },
            { value: "mon", displayName: "Monday" }
        ],
        value: { value: "mon", displayName: "Monday" }
    });

    anchorMode = new formattingSettings.ItemDropdown({
        name: "anchorMode", displayName: "Reference 'Today'",
        description: "Rolling presets (Today, Last 7 Days, YTD…) anchor to today's system date or to the most recent date in your data.",
        items: [
            { value: "system",  displayName: "System Today" },
            { value: "dataMax", displayName: "Most Recent Date in Data" }
        ],
        value: { value: "system", displayName: "System Today" }
    });

    bgColor         = C("bgColor",         "Chip Background",         "Chip background colour when inactive.");
    bgActiveColor   = C("bgActiveColor",   "Chip Background (Active)", "Chip background colour when the preset is active.");
    borderColor     = C("borderColor",     "Chip Border",              "Chip border colour.");
    textColor       = C("textColor",       "Chip Text",                "Chip label text colour when inactive.");
    textActiveColor = C("textActiveColor", "Chip Text (Active)",       "Chip label text colour when the preset is active.");
    fontSize        = new formattingSettings.NumUpDown({
        name: "fontSize", displayName: "Chip Font Size",
        description: "Font size of the preset chip labels (px).",
        value: 10
    });

    slices = [
        this.showPresets,
        this.today, this.yesterday,
        this.thisWeek,    this.thisMonth,    this.thisQuarter,    this.thisYear,
        this.lastWeek,    this.lastMonth,    this.lastQuarter,    this.lastYear,
        this.mtd, this.qtd, this.ytd,
        this.last7, this.last14, this.last30, this.last60, this.last90,
        this.last3Months, this.last6Months, this.last12Months,
        this.weekStart, this.anchorMode,
        this.bgColor, this.bgActiveColor, this.borderColor,
        this.textColor, this.textActiveColor, this.fontSize
    ];
}

class GranularityControlCard extends Card {
    name = "granularityControl";
    displayName = "Granularity Control";

    show = new formattingSettings.ToggleSwitch({
        name: "show", displayName: "Show",
        description: "Show or hide the Y / Q / M / W / D granularity buttons.",
        value: true
    });
    position = new formattingSettings.ItemDropdown({
        name: "position", displayName: "Position",
        description: "Place the granularity buttons to the left of the header label or to the right of the date readout.",
        items: [
            { value: "left",  displayName: "Left of Header" },
            { value: "right", displayName: "Right of Readout" }
        ],
        value: { value: "left", displayName: "Left of Header" }
    });
    bgColor         = C("bgColor",         "Background",         "Granularity button background colour (inactive).");
    bgActiveColor   = C("bgActiveColor",   "Background (Active)", "Granularity button background colour (active).");
    borderColor     = C("borderColor",     "Border",              "Granularity button border colour.");
    textColor       = C("textColor",       "Text",                "Granularity button text colour (inactive).");
    textActiveColor = C("textActiveColor", "Text (Active)",       "Granularity button text colour (active).");
    glowColor       = C("glowColor",       "Glow Color",          "Glow halo colour around the active granularity button.");
    glowSize = new formattingSettings.NumUpDown({
        name: "glowSize", displayName: "Glow Size",
        description: "Spread radius of the active button glow (px). Set to 0 to disable.",
        value: 10
    });
    fontSize = new formattingSettings.NumUpDown({
        name: "fontSize", displayName: "Font Size",
        description: "Font size of the Y / Q / M / W / D button labels (px).",
        value: 11
    });
    segmentWidth = new formattingSettings.NumUpDown({
        name: "segmentWidth", displayName: "Segment Width",
        description: "Width of each individual granularity button (px).",
        value: 24
    });

    slices = [
        this.show, this.position,
        this.bgColor, this.bgActiveColor, this.borderColor,
        this.textColor, this.textActiveColor,
        this.glowColor, this.glowSize,
        this.fontSize, this.segmentWidth
    ];
}

class BehaviorCard extends Card {
    name = "behavior";
    displayName = "Behavior";

    applyOnRelease = new formattingSettings.ToggleSwitch({
        name: "applyOnRelease", displayName: "Apply Filter On Release",
        description: "When on, the filter is sent to Power BI only when you release the thumb. When off, filters update live as you drag.",
        value: true
    });
    useDataMin = new formattingSettings.ToggleSwitch({
        name: "useDataMin", displayName: "Anchor Min To Data",
        description: "Lock the track's left boundary to the earliest date in your bound data.",
        value: true
    });
    useDataMax = new formattingSettings.ToggleSwitch({
        name: "useDataMax", displayName: "Anchor Max To Data",
        description: "Lock the track's right boundary to the most recent date in your bound data.",
        value: true
    });
    selectionMode = new formattingSettings.ItemDropdown({
        name: "selectionMode", displayName: "Selection Mode (Default)",
        description: "Default selection type when the visual loads: a two-thumb date range, or a single date value.",
        items: [
            { value: "range",  displayName: "Range" },
            { value: "single", displayName: "Single Value" }
        ],
        value: { value: "range", displayName: "Range" }
    });
    trackZoom = new formattingSettings.ItemDropdown({
        name: "trackZoom", displayName: "Track Zoom",
        items: [
            { value: "1", displayName: "1× (Fit)" },
            { value: "2", displayName: "2×" },
            { value: "3", displayName: "3×" },
            { value: "5", displayName: "5×" }
        ],
        value: { value: "1", displayName: "1× (Fit)" }
    });
    granularity = new formattingSettings.ItemDropdown({
        name: "granularity", displayName: "Granularity (Default)",
        description: "Default bucket size when the visual first loads. Users can override this with the in-visual Y/Q/M/W/D buttons.",
        items: [
            { value: "day",     displayName: "Day" },
            { value: "week",    displayName: "Week" },
            { value: "month",   displayName: "Month" },
            { value: "quarter", displayName: "Quarter" },
            { value: "year",    displayName: "Year" }
        ],
        value: { value: "day", displayName: "Day" }
    });

    // trackZoom is intentionally NOT in slices (disabled per user request).
    // The setting object stays so existing code paths don't break; track is
    // always 1× now.
    slices = [this.applyOnRelease, this.useDataMin, this.useDataMax, this.selectionMode, this.granularity];
}

class ScalingCard extends Card {
    name = "scaling";
    displayName = "Scaling";

    scaleMode = new formattingSettings.ItemDropdown({
        name: "scaleMode", displayName: "Scale Mode",
        description: "Auto scales all UI elements proportionally with the container size. Fixed uses the explicit multiplier below.",
        items: [
            { value: "auto",  displayName: "Auto" },
            { value: "fixed", displayName: "Fixed" }
        ],
        value: { value: "auto", displayName: "Auto" }
    });
    referenceSize = new formattingSettings.NumUpDown({
        name: "referenceSize", displayName: "Reference Size (px)",
        description: "The container width (px) at which the scale factor equals 1.0 in Auto mode.",
        value: 1200
    });
    fixedScale = new formattingSettings.NumUpDown({
        name: "fixedScale", displayName: "Fixed Scale Value",
        description: "Explicit scale multiplier applied when Scale Mode = Fixed (e.g. 1.5 = 150% of base size).",
        value: 1
    });
    minScale = new formattingSettings.NumUpDown({
        name: "minScale", displayName: "Min Scale",
        description: "Minimum allowed scale factor in Auto mode. Prevents the visual from shrinking too small.",
        value: 0.3
    });
    maxScale = new formattingSettings.NumUpDown({
        name: "maxScale", displayName: "Max Scale",
        description: "Maximum allowed scale factor in Auto mode. Prevents the visual from growing too large.",
        value: 5.0
    });

    slices = [this.scaleMode, this.referenceSize, this.fixedScale, this.minScale, this.maxScale];
}

export class VisualSettingsModel extends formattingSettings.Model {
    container          = new ContainerCard();
    header             = new HeaderCard();
    readout            = new ReadoutCard();
    track              = new TrackCard();
    thumbs             = new ThumbsCard();
    ticks              = new TicksCard();
    axisLabels         = new AxisLabelsCard();
    tooltip            = new TooltipCard();
    presets            = new PresetsCard();
    granularityControl = new GranularityControlCard();
    behavior           = new BehaviorCard();
    scaling            = new ScalingCard();

    cards = [
        this.container,
        this.header,
        this.readout,
        this.track,
        this.thumbs,
        this.ticks,
        this.axisLabels,
        this.tooltip,
        this.presets,
        this.granularityControl,
        this.behavior,
        this.scaling
    ];
}

/**
 * Report themes style every visual whose object / property names match (parent §3.9).
 * populateFormattingSettingsModel turns a dropdown value outside its items into `undefined`
 * and copies numbers unchecked, so put any such value back on its default here, once.
 */
export function sanitizeSettings(m: VisualSettingsModel): VisualSettingsModel {
    const defaults = new Map<string, formattingSettings.Slice>();
    for (const card of new VisualSettingsModel().cards) for (const s of card.slices) defaults.set(`${card.name}.${s.name}`, s);
    for (const card of m.cards) {
        for (const slice of card.slices) {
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
