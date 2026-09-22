"use strict";

import powerbi from "powerbi-visuals-api";
import { formattingSettings as fs } from "powerbi-visuals-utils-formattingmodel";
import { INDICATOR_ITEMS } from "./indicators";
import { RANK_STYLE_ITEMS } from "./rankStyles";
import { FX_PROPERTIES, FxColors, FxTarget } from "./dataParser";

import DataView = powerbi.DataView;
import ValidatorType = powerbi.visuals.ValidatorType;

type Item = { value: string; displayName: string };

const DEFAULT_FONT = "Segoe UI";

function dropdown(name: string, displayName: string, items: Item[], defaultValue: string, description?: string): fs.ItemDropdown {
    const value = items.find(i => i.value === defaultValue);
    if (!value) throw new Error(`Dropdown "${name}" has no item "${defaultValue}"`);
    return new fs.ItemDropdown({ name, displayName, items, value, description });
}

function num(name: string, displayName: string, value: number, min: number, max: number, description?: string): fs.NumUpDown {
    return new fs.NumUpDown({
        name, displayName, value, description,
        options: { minValue: { type: ValidatorType.Min, value: min }, maxValue: { type: ValidatorType.Max, value: max } }
    });
}

const toggle = (name: string, displayName: string, value: boolean, description?: string): fs.ToggleSwitch =>
    new fs.ToggleSwitch({ name, displayName, value, description });

const text = (name: string, displayName: string, value: string, placeholder: string, description?: string): fs.TextInput =>
    new fs.TextInput({ name, displayName, value, placeholder, description });

/** A titled section inside a card. The name is display-only — it never appears in capabilities (parent §11.0h). */
const group = (name: string, displayName: string, slices: fs.Slice[]): fs.Group =>
    new fs.Group({ name, displayName, slices } as fs.Group);

const color = (name: string, displayName: string, value: string, description?: string): fs.ColorPicker =>
    new fs.ColorPicker({ name, displayName, value: { value }, description });

/** Wildcard data selector: makes Power BI evaluate an fx rule once per Axis row (parent §11.0d, piece 3). */
const FX_SELECTOR = { data: [{ dataViewWildcard: { matchingOption: 0 } }] } as unknown as powerbi.data.Selector;

/** Colour picker with the fx button (rules / gradient / field value), evaluated per bar. Needs a "rule" block in capabilities. */
const fxColor = (name: string, displayName: string, value: string, description?: string): fs.ColorPicker =>
    new fs.ColorPicker({
        name, displayName, value: { value }, description,
        instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule, selector: FX_SELECTOR
    });

const DECIMALS: Item[] = [
    { value: "auto", displayName: "Auto" }, { value: "0", displayName: "0" }, { value: "1", displayName: "1" },
    { value: "2", displayName: "2" }, { value: "3", displayName: "3" }, { value: "4", displayName: "4" }
];

const EXTRA_POSITIONS: Item[] = [{ value: "after", displayName: "After bar" }, { value: "before", displayName: "Before bar" }];
const PILL_SHAPES: Item[] = [{ value: "none", displayName: "None" }, { value: "pill", displayName: "Pill" },
    { value: "square", displayName: "Rounded square" }];
const PILL_FILLS: Item[] = [{ value: "solid", displayName: "Solid" }, { value: "tinted", displayName: "Tinted" }];
const NEEDS_PILL = "Choose a Pill shape to enable the feature.";
const NEEDS_SOLID = "Solid pills only: a tinted pill takes its text from Colour.";
const SOLID_PILL = "The text follows the pill: set Text on pill to override it.";
const ALIGNMENTS: Item[] = [{ value: "auto", displayName: "Auto" }, { value: "left", displayName: "Left" }, { value: "right", displayName: "Right" }];
const POSITIONS: Item[] = [{ value: "above", displayName: "Above bar" }, { value: "right", displayName: "Right of bar" }];
const POSITION_HELP = "Above bar keeps the label on the line over the bar; Right of bar gives it its own column, and the name then shares the bar's line.";

const TOKEN_HELP = "Tokens: {axis} {value} {legend} {compare} {n} {count} {total} {m1} {m2} {top:2} {topShare:2}";

/** Reasons shown on settings that can't apply to the current fields. */
const LEGEND_OFF = "Remove Legend to enable the feature.";
const STACKED_ONLY = "Switch Legend → Stack mode to Stacked to enable the feature.";
const NEEDS_HIERARCHY = "Add a second field to Axis and expand it (Expand all down one level) to enable the feature.";
const FLAT_ONLY = "Switch Category → Hierarchy display to Flat to enable the feature.";
const GROUPED_ONLY = "Switch Category → Hierarchy display to Grouped to enable the feature.";
const NEEDS_RIGHT = "Set Position to Right of bar to enable the feature.";
const NEEDS_HEADERS = "Turn on Columns → Show headers to enable the feature.";
const NEEDS_SHOWN = "Turn on Show to enable the feature.";
const NEEDS_SHOW_VALUE = "Turn on Show value to enable the feature.";
const NEEDS_A_COLUMN = "Move a label right of the bar to enable the feature.";
const COLUMNS_ON = "Move every label back above the bar to enable the feature: a column puts the name on the bar's line.";

/** Default for Legend → Top N members: beyond this many, members fold into "Other". */
const DEFAULT_MEMBERS = 8;

/** Axis levels with their own settings in Format → Levels; deeper levels follow the last one. */
export const MAX_LEVELS = 5;

/** Fields the Extra fields well takes, each with its own column. Must match the capability’s max. */
export const MAX_EXTRAS = 4;

function setDisabled(slices: fs.SimpleSlice[], reason: string | null): void {
    for (const slice of slices) {
        slice.disabled = reason !== null;
        slice.disabledReason = reason ?? undefined;
    }
}

/* ───────────── Theme colour tokens: the single source of every default colour ───────────── */

export type ThemeName = "dark" | "light" | "transparent";

export interface ThemeTokens {
    bg: string; border: string; title: string; subtitle: string; sub: string; divider: string; other: string; accent: string; focus: string;
    cat: string; val: string; pct: string; track: string; bar: string;
    good: string; bad: string; neutral: string; plain: string; target: string; avg: string; outline: string;
    foot: string; footRight: string;
}

const DARK: ThemeTokens = {
    bg: "#19212b", border: "#29323f", title: "#e8edf3", subtitle: "#8593a3", sub: "#8593a3", divider: "#29323f", other: "#4b5566", accent: "#4cc3f5", focus: "#67e8f9",
    cat: "#d3dae3", val: "#f1f5f9", pct: "#8593a3", track: "#242e3b", bar: "#5dd0f5",
    good: "#56c28a", bad: "#e25c5c", neutral: "#8f9bab", plain: "#9aa6b5", target: "#f1f5f9", avg: "#f5b34b", outline: "#cbd5e1",
    foot: "#8593a3", footRight: "#4cc3f5"
};

export const THEMES: Record<ThemeName, ThemeTokens> = {
    dark: DARK,
    light: {
        bg: "#ffffff", border: "#e2e8f0", title: "#162030", subtitle: "#6b7888", sub: "#6b7888", divider: "#e6ebf1", other: "#b8c1cc", accent: "#1e6bff", focus: "#1e6bff",
        cat: "#243044", val: "#0f1723", pct: "#6b7888", track: "#edf1f6", bar: "#1e6bff",
        good: "#2f9e63", bad: "#d64545", neutral: "#7b8795", plain: "#6b7888", target: "#0f1723", avg: "#c27c0e", outline: "#475569",
        foot: "#6b7888", footRight: "#1e6bff"
    },
    // Transparent keeps the dark text tokens: it is meant for dark report backgrounds / SVG templates.
    transparent: { ...DARK, bg: "transparent", border: "transparent" }
};

/* ───────────── Format pane cards ───────────── */

class CardCard extends fs.SimpleCard {
    theme = dropdown("theme", "Theme",
        [{ value: "dark", displayName: "Dark" }, { value: "light", displayName: "Light" }, { value: "transparent", displayName: "Transparent" }],
        "dark", "Transparent removes the card background and border so the visual sits on your report background.");
    fontFamily = new fs.FontPicker({ name: "fontFamily", displayName: "Font", value: DEFAULT_FONT });
    border = toggle("border", "Border", true);
    radius = num("radius", "Corner radius", 14, 0, 40);
    padding = num("padding", "Padding", 18, 0, 60);
    animate = toggle("animate", "Animate changes", true, "Bars grow in on load and slide to their new rank when the data changes.");

    name = "card";
    displayName = "Card";
    slices = [this.theme, this.fontFamily, this.border, this.radius, this.padding, this.animate];
}

class HeaderCard extends fs.CompositeCard {
    title = text("title", "Title", "{value} by {axis}", "No title", TOKEN_HELP);
    titleColor = color("titleColor", "Title colour", DARK.title);
    titleSize = num("titleSize", "Title size", 15, 11, 40);
    titleBold = toggle("titleBold", "Bold title", true);
    subtitle = text("subtitle", "Subtitle", "", "No subtitle", TOKEN_HELP);
    subtitleColor = color("subtitleColor", "Subtitle colour", DARK.subtitle);
    subtitleSize = num("subtitleSize", "Subtitle size", 12, 11, 30);

    name = "header";
    displayName = "Title";
    groups = [
        group("headerTitle", "Title", [this.title, this.titleColor, this.titleSize, this.titleBold]),
        group("headerSubtitle", "Subtitle", [this.subtitle, this.subtitleColor, this.subtitleSize])
    ];
}

export interface SeriesPicker {
    displayName: string;
    selector: powerbi.data.Selector;
    color: string;
}

class LegendCard extends fs.CompositeCard {
    show = toggle("show", "Show", true);
    position = dropdown("position", "Position",
        [{ value: "right", displayName: "Header right" }, { value: "below", displayName: "Below title" }, { value: "bottom", displayName: "Above footer" }],
        "right");
    positiveLabel = text("positiveLabel", "Positive label", "Growing", "Positive");
    negativeLabel = text("negativeLabel", "Negative label", "Declining", "Negative");
    stackMode = dropdown("stackMode", "Stack mode",
        [{ value: "stacked", displayName: "Stacked" }, { value: "percent", displayName: "100 % stacked" }], "stacked",
        "100 % stacked draws every bar full width, split by each member's share.");
    segmentGap = num("segmentGap", "Segment gap", 1, 0, 6);
    topN = num("topN", "Top N members", DEFAULT_MEMBERS, 0, 1000,
        "How many members keep their own colour, ranked by grand total. 0 shows every member.");
    topNScope = dropdown("topNScope", "Top N scope",
        [{ value: "overall", displayName: "Across all bars" }, { value: "row", displayName: "Per bar" }], "overall",
        "Across all bars keeps the members with the biggest grand totals. Per bar lets every bar show its own biggest members.");
    showOther = toggle("showOther", "\"Other\" series", true,
        "Groups the members beyond Top N into one segment. Off leaves them out, and each bar shows the rest of its total as empty track.");

    name = "legend";
    displayName = "Legend";
    description = "With a Legend field: one colour per member (more than 8 fold into \"Other\"). Without one: explains the Detail-sign colours.";
    /** Rebuilt by setSeries when the Legend members change. */
    members = group("legendMembers", "Members", [this.topN, this.topNScope, this.showOther]);
    groups: fs.Group[] = [
        group("legendShow", "Legend", [this.show, this.position]),
        group("legendStack", "Stacking", [this.stackMode, this.segmentGap]),
        this.members,
        group("legendSign", "Detail sign labels", [this.positiveLabel, this.negativeLabel])
    ];

    /** Shows the Legend-field controls and one colour picker per member (keyed by the member's selector). */
    setSeries(hasLegend: boolean, series: SeriesPicker[]): void {
        setDisabled([this.positiveLabel, this.negativeLabel], hasLegend ? LEGEND_OFF : null);
        this.stackMode.visible = hasLegend;
        this.segmentGap.visible = hasLegend;
        this.topN.visible = hasLegend;
        this.topNScope.visible = hasLegend;
        this.showOther.visible = hasLegend;
        setDisabled([this.topNScope], this.topN.value > 0 ? null : "Set Top N members above 0 to enable the feature.");
        const pickers = series.map(s => new fs.ColorPicker({ name: "seriesColor", displayName: s.displayName, value: { value: s.color }, selector: s.selector }));
        this.members.slices = [this.topN, this.topNScope, this.showOther, ...pickers];
    }
}

class CategoryCard extends fs.CompositeCard {
    labelPosition = dropdown("labelPosition", "Label position",
        [{ value: "above", displayName: "Above bar" }, { value: "inline", displayName: "Inline left" }], "above");
    fontSize = num("fontSize", "Font size", 13, 11, 40);
    bold = toggle("bold", "Bold", false);
    color = fxColor("color", "Colour", DARK.cat, "fx: colour each category label by rule, gradient or field value.");
    pillShape = dropdown("pillShape", "Pill shape", PILL_SHAPES, "none", "Draws the category label in a badge.");
    pillFill = dropdown("pillFill", "Pill fill", PILL_FILLS, "solid",
        "Solid fills the badge with the pill colour; Tinted washes it to 16 % and keeps Colour for the text.");
    pillColor = fxColor("pillColor", "Pill colour", DARK.accent, "fx: colour each badge by rule, gradient or field value.");
    pillTextColor = fxColor("pillTextColor", "Text on pill", "#ffffff",
        "Left alone, the text contrasts with the fill on its own. fx works here too.");
    labelWidth = num("labelWidth", "Label width", 120, 0, 400,
        "Width of the name column when the name shares the bar's line. 0 fits the longest name, up to 45 % of the row.");
    hierarchy = dropdown("hierarchy", "Hierarchy display",
        [{ value: "grouped", displayName: "Grouped (a bar per level)" }, { value: "flat", displayName: "Flat (lowest level only)" }], "grouped",
        "With an expanded Axis hierarchy: Grouped shows each parent with its own bar and its children indented below; Flat shows only the lowest level, labelled with its path.");
    indent = num("indent", "Indent per level", 16, 0, 60);
    rankStyle = dropdown("rankStyle", "Rank style", RANK_STYLE_ITEMS, "off", "Icon styles decorate the top ranks; the rest show their number.");
    sortBy = dropdown("sortBy", "Sort by",
        [{ value: "value", displayName: "Value" }, { value: "axis", displayName: "Axis" }, { value: "sortBy", displayName: "Sort by field" }],
        "value", "Sort by field uses the Sort by well; it falls back to Value when that well is empty.");
    sortDirection = dropdown("sortDirection", "Direction",
        [{ value: "desc", displayName: "Descending" }, { value: "asc", displayName: "Ascending" }], "desc");
    topN = num("topN", "Top N", 0, 0, 10000, "Show only the top N bars, ranked by Sort by field or Value. 0 shows all.");
    topNScope = dropdown("topNScope", "Top N scope",
        [{ value: "group", displayName: "Per group" }, { value: "overall", displayName: "Across all groups" }], "group",
        "Grouped display: Top N inside every group (5 stores per channel), or the top N bars of the whole card.");
    showOther = toggle("showOther", "\"Other\" bar", false, "Adds the bars beyond Top N together into one bar.");
    otherLabel = text("otherLabel", "\"Other\" label", "Other", "Other");
    showAll = toggle("showAll", "\"Show all\" link", true, "With Top N: a link under the bars shows every row, and back to the top N.");

    name = "category";
    displayName = "Category";
    groups = [
        group("catLabel", "Label", [this.labelPosition, this.fontSize, this.bold, this.color, this.labelWidth]),
        group("catPill", "Pill", [this.pillShape, this.pillFill, this.pillColor, this.pillTextColor]),
        group("catRank", "Rank", [this.rankStyle]),
        group("catSort", "Sort", [this.sortBy, this.sortDirection]),
        group("catTopN", "Top N", [this.topN, this.topNScope, this.showOther, this.otherLabel, this.showAll]),
        group("catHierarchy", "Hierarchy", [this.hierarchy, this.indent])
    ];

    /** Pill settings only matter once a shape is chosen; a tinted pill takes its text from Colour. */
    setPill(): void {
        const shaped = pick(this.pillShape) !== "none";
        const solid = shaped && pick(this.pillFill) === "solid";
        setDisabled([this.pillFill, this.pillColor], shaped ? null : NEEDS_PILL);
        setDisabled([this.pillTextColor], !shaped ? NEEDS_PILL : solid ? null : NEEDS_SOLID);
        setDisabled([this.color], solid ? SOLID_PILL : null);
    }

    setHierarchy(expanded: boolean, grouped: boolean): void {
        setDisabled([this.hierarchy], expanded ? null : NEEDS_HIERARCHY);
        setDisabled([this.indent], !expanded ? NEEDS_HIERARCHY : grouped ? null : GROUPED_ONLY);
        // Without groups there is only one scope: the whole card.
        setDisabled([this.topNScope], !expanded ? NEEDS_HIERARCHY : !grouped ? GROUPED_ONLY
            : this.topN.value > 0 ? null : "Set Top N above 0 to enable the feature.");
    }
}

/** What one Axis level shows in Grouped display. */
class LevelGroup extends fs.Group {
    bar: fs.ToggleSwitch;
    label: fs.ToggleSwitch;
    value: fs.ToggleSwitch;
    percent: fs.ToggleSwitch;
    detail: fs.ToggleSwitch;

    constructor(n: number) {
        super({ name: `level${n}`, displayName: `Level ${n}` });
        this.bar = toggle(`bar${n}`, "Bar", true);
        this.label = toggle(`label${n}`, "Category label", true);
        this.value = toggle(`value${n}`, "Value label", true);
        this.percent = toggle(`percent${n}`, "Percent label", true);
        this.detail = toggle(`detail${n}`, "Detail", true);
        this.slices = [this.bar, this.label, this.value, this.percent, this.detail];
    }
}

class LevelsCard extends fs.CompositeCard {
    name = "levels";
    displayName = "Levels";
    description = "Grouped display: show or hide each level's bar and labels. Value, Percent and Detail also need their own card switched on.";
    groups: LevelGroup[] = Array.from({ length: MAX_LEVELS }, (_, i) => new LevelGroup(i + 1));
    /** Grouped display is active (the card is hidden otherwise). */
    active = false;

    /** One group per Axis level on screen, named after its field; null when Grouped display isn't active. */
    setLevels(names: string[] | null): void {
        this.active = names !== null;
        this.groups.forEach((g, i) => {
            g.visible = names !== null && i < names.length;
            const deeper = names !== null && i === MAX_LEVELS - 1 && names.length > MAX_LEVELS;
            g.displayName = names === null || i >= names.length ? `Level ${i + 1}` : `Level ${i + 1}${deeper ? " and deeper" : ""} · ${names[i]}`;
        });
    }
}

class BarsCard extends fs.CompositeCard {
    height = num("height", "Height", 10, 2, 40);
    radius = num("radius", "Corner radius", 3, 0, 20);
    spacing = dropdown("spacing", "Row spacing",
        [{ value: "fit", displayName: "Fit to height" }, { value: "fixed", displayName: "Fixed + scroll" }], "fit",
        "Fit to height spreads the rows over the card and switches to scrolling when they don't fit.");
    rowGap = num("rowGap", "Row gap", 10, 0, 60,
        "Space between rows with Fixed + scroll, or with Fit to height once the rows don't fit and the card scrolls. In Grouped display: the rows inside a group.");
    groupGap = num("groupGap", "Group gap", 12, 0, 80, "Grouped display: extra space between groups, on top of the row spacing.");
    colorMode = dropdown("colorMode", "Colour mode",
        [{ value: "single", displayName: "Single colour" }, { value: "palette", displayName: "Theme palette" }, { value: "detailSign", displayName: "Detail sign" }],
        "single", "Detail sign colours each bar good / bad / neutral from the Detail field.");
    color = fxColor("color", "Bar colour", DARK.bar, "Used in Single colour mode. fx: colour each bar by rule, gradient or field value.");
    negativeColor = color("negativeColor", "Negative colour", "#e25c5c");
    scale = dropdown("scale", "Scale",
        [{ value: "max", displayName: "Largest bar" }, { value: "total", displayName: "Total (100 % track)" }], "max");
    showTrack = toggle("showTrack", "Track", true);
    trackColor = color("trackColor", "Track colour", DARK.track);
    minWidth = num("minWidth", "Min visible width", 2, 0, 10, "Smallest bar width in pixels, so tiny values stay visible.");
    gradient = toggle("gradient", "Gradient", false, "Bars fade in from their start.");
    glow = toggle("glow", "Glow", false, "A soft halo in each bar's colour.");
    averageLine = toggle("averageLine", "Average line", false, "A dashed line at the average of the bars shown (\"Other\" excluded).");
    averageColor = color("averageColor", "Average line colour", DARK.avg);

    name = "bars";
    displayName = "Bars";

    /** Legend members bring their own colours; 100 % stacked bars have no common scale for an average. */
    setLegendState(hasLegend: boolean, percent: boolean, grouped: boolean): void {
        setDisabled([this.colorMode, this.color, this.gradient], hasLegend ? LEGEND_OFF : null);
        // Each level of a grouped hierarchy has its own scale, so no single average line fits them all.
        setDisabled([this.averageLine], percent ? STACKED_ONLY : grouped ? FLAT_ONLY : null);
    }

    /** Group gap separates the groups of a Grouped hierarchy display. */
    setHierarchyState(expanded: boolean, grouped: boolean): void {
        setDisabled([this.groupGap], !expanded ? NEEDS_HIERARCHY : grouped ? null : GROUPED_ONLY);
    }

    /** Fit to height with room to spare spreads the rows evenly, so a fixed gap has nothing to set. */
    setRowsSpread(spread: boolean): void {
        setDisabled([this.rowGap], spread
            ? "Fit to height is spreading the rows evenly. Row gap applies with Row spacing = Fixed + scroll, or once the rows don't fit and the card scrolls."
            : null);
    }
    groups = [
        group("barSize", "Size", [this.height, this.radius, this.minWidth]),
        group("barSpacing", "Spacing", [this.spacing, this.rowGap, this.groupGap]),
        group("barColour", "Colour", [this.colorMode, this.color, this.negativeColor]),
        group("barTrack", "Track and scale", [this.scale, this.showTrack, this.trackColor]),
        group("barEffects", "Effects", [this.gradient, this.glow]),
        group("barAverage", "Average line", [this.averageLine, this.averageColor])
    ];
}

class ValueLabelCard extends fs.CompositeCard {
    show = toggle("show", "Show", true);
    position = dropdown("position", "Position", POSITIONS, "above", POSITION_HELP);
    header = text("header", "Column header", "", "Field name");
    displayUnits = new fs.AutoDropdown({ name: "displayUnits", displayName: "Display units", value: 0 });
    decimals = dropdown("decimals", "Decimals", DECIMALS, "auto");
    fontSize = num("fontSize", "Font size", 14, 11, 40);
    bold = toggle("bold", "Bold", true);
    color = fxColor("color", "Colour", DARK.val, "fx: colour each value label by rule, gradient or field value.");

    name = "valueLabel";
    displayName = "Value label";
    description = "Shows the Data label field when bound, otherwise Value, with the measure's own format string.";
    groups = [
        group("valuePlacement", "Placement", [this.show, this.position, this.header]),
        group("valueNumber", "Number", [this.displayUnits, this.decimals]),
        group("valueLook", "Look", [this.fontSize, this.bold, this.color])
    ];
}

class PercentLabelCard extends fs.CompositeCard {
    show = toggle("show", "Show", true);
    position = dropdown("position", "Position", POSITIONS, "above", POSITION_HELP);
    header = text("header", "Column header", "", "Field name");
    base = dropdown("base", "Base",
        [{ value: "all", displayName: "All rows (filters respected)" }, { value: "visible", displayName: "Visible rows (after Top N)" }], "all",
        "The Percent field, when bound, replaces the calculated share.");
    decimals = dropdown("decimals", "Decimals", DECIMALS.slice(1), "1");
    fontSize = num("fontSize", "Font size", 11, 11, 30);
    color = fxColor("color", "Colour", DARK.pct, "fx: colour each percent label by rule, gradient or field value.");

    name = "percentLabel";
    displayName = "Percent label";
    groups = [
        group("percentPlacement", "Placement", [this.show, this.position, this.header]),
        group("percentNumber", "Number", [this.base, this.decimals]),
        group("percentLook", "Look", [this.fontSize, this.color])
    ];
}

class DetailCard extends fs.CompositeCard {
    show = toggle("show", "Show", true);
    position = dropdown("position", "Position", POSITIONS, "above", POSITION_HELP);
    header = text("header", "Column header", "", "Field name");
    /** Pre-1.10 shape, kept so saved reports keep their look; the pane shows Pill shape / Pill fill instead. */
    style = dropdown("style", "Style", [{ value: "text", displayName: "Text" },
        { value: "pill", displayName: "Tinted pill" }, { value: "square", displayName: "Tinted rounded square" }], "text");
    shape = dropdown("shape", "Pill shape", PILL_SHAPES, "none", "Draws the detail in a badge.");
    fill = dropdown("fill", "Pill fill", PILL_FILLS, "tinted",
        "Tinted washes the chip colour to 16 %; Solid fills it.");
    indicator = dropdown("indicator", "Sign indicator", INDICATOR_ITEMS, "triangles");
    colorBySign = toggle("colorBySign", "Colour by sign", true);
    higherIsBetter = toggle("higherIsBetter", "Higher is better", true);
    neutralBand = num("neutralBand", "Neutral band ±", 0, 0, 1e12,
        "Values within ± this amount count as neutral, in the Detail measure's own units (0.005 = ±0.5 % for a percentage).");
    decimals = dropdown("decimals", "Decimals", DECIMALS, "auto");
    fontSize = num("fontSize", "Font size", 11, 11, 30);
    goodColor = color("goodColor", "Good colour", DARK.good);
    badColor = color("badColor", "Bad colour", DARK.bad);
    neutralColor = color("neutralColor", "Neutral colour", DARK.neutral);
    color = fxColor("color", "Colour (no sign)", DARK.plain, "Used when Colour by sign is off. fx: colour each detail by rule, gradient or field value.");

    name = "detail";
    displayName = "Detail";
    description = "The Detail field takes any measure: growth %, orders, margin, rank change…";
    groups = [
        group("detailPlacement", "Placement", [this.show, this.position, this.header]),
        group("detailChip", "Chip", [this.shape, this.fill]),
        group("detailDirection", "Direction", [this.indicator, this.colorBySign, this.higherIsBetter, this.neutralBand]),
        group("detailColours", "Colours", [this.goodColor, this.badColor, this.neutralColor, this.color]),
        group("detailNumber", "Number", [this.decimals, this.fontSize])
    ];
}

class TargetCard extends fs.CompositeCard {
    show = toggle("show", "Show", true);
    color = color("color", "Colour", DARK.target);
    showValue = toggle("showValue", "Show value", false, "Writes the target itself next to the bar, in its own format string.");
    positionValue = dropdown("position", "Value position", POSITIONS, "right", POSITION_HELP);
    header = text("header", "Column header", "", "Field name");
    width = num("width", "Width", 2, 1, 6);

    name = "target";
    displayName = "Target marker";
    groups = [
        group("targetMark", "Marker", [this.show, this.color, this.width]),
        group("targetValue", "Value column", [this.showValue, this.positionValue, this.header])
    ];

    setPercent(percent: boolean): void {
        setDisabled([this.show], percent ? STACKED_ONLY : null);
    }
}

class CompareCard extends fs.CompositeCard {
    showOutline = toggle("showOutline", "Outline at its value", true, "An outline on each bar at the Compare to value.");
    outlineColor = color("outlineColor", "Outline colour", DARK.outline);
    outlineWidth = num("outlineWidth", "Outline width", 1.5, 0.5, 6, "Line thickness in pixels.");
    outlineStyle = dropdown("outlineStyle", "Outline style",
        [{ value: "dashed", displayName: "Dashed" }, { value: "dotted", displayName: "Dotted" }, { value: "solid", displayName: "Solid" }], "dashed");
    rankMovement = toggle("rankMovement", "Rank movement", true, "▲ / ▼ places moved against the ranking by Compare to.");
    fillDetail = toggle("fillDetail", "Fill Detail when empty", true, "Without a Detail field, Detail shows the % difference from Compare to.");
    showValue = toggle("showValue", "Show value", false, "Writes the compared value itself next to the bar, in its own format string.");
    positionValue = dropdown("position", "Value position", POSITIONS, "right", POSITION_HELP);
    header = text("header", "Column header", "", "Field name");

    name = "compare";
    displayName = "Compare to";
    description = "Settings for the Compare to field: any measure (previous period, budget, forecast…).";
    /** A Compare to field is bound (the card is hidden otherwise). */
    bound = false;
    groups = [
        group("compareOutline", "Outline", [this.showOutline, this.outlineColor, this.outlineWidth, this.outlineStyle]),
        group("compareRow", "On the row", [this.rankMovement, this.fillDetail]),
        group("compareValue", "Value column", [this.showValue, this.positionValue, this.header])
    ];

    setState(bound: boolean, detailBound: boolean, percent: boolean): void {
        this.bound = bound;
        setDisabled([this.showOutline], percent ? STACKED_ONLY : null);
        setDisabled([this.outlineColor, this.outlineWidth, this.outlineStyle],
            percent ? STACKED_ONLY : this.showOutline.value ? null : "Turn on Outline at its value to enable the feature.");
        setDisabled([this.fillDetail], detailBound ? "Remove the Detail field to show the difference from Compare to instead." : null);
    }
}

class ExtraGroup extends fs.Group {
    position: fs.ItemDropdown;
    header: fs.TextInput;
    color: fs.ColorPicker;
    fontSize: fs.NumUpDown;
    bold: fs.ToggleSwitch;
    align: fs.ItemDropdown;
    width: fs.NumUpDown;
    pillShape: fs.ItemDropdown;
    pillFill: fs.ItemDropdown;
    pillColor: fs.ColorPicker;
    pillTextColor: fs.ColorPicker;

    constructor(n: number) {
        super({ name: `extra${n}`, displayName: `Field ${n}` });
        this.position = dropdown(`position${n}`, "Position", EXTRA_POSITIONS, "after",
            "Before bar puts the column between the name and the bar; After bar puts it after every built-in label.");
        this.header = text(`header${n}`, "Column header", "", "Field name");
        this.color = fxColor(`color${n}`, "Colour", DARK.cat, "fx: colour this column by rule, gradient or field value.");
        this.fontSize = num(`size${n}`, "Font size", 12, 9, 30);
        this.bold = toggle(`bold${n}`, "Bold", false);
        this.align = dropdown(`align${n}`, "Alignment", ALIGNMENTS, "auto", "Auto puts numbers on the right and text on the left.");
        this.width = num(`width${n}`, "Width", 0, 0, 400, "0 fits the longest value, up to 20 % of the row; longer values end in … and stay whole in the tooltip.");
        this.pillShape = dropdown(`pillShape${n}`, "Pill shape", PILL_SHAPES, "none", "Draws the value in a badge.");
        this.pillFill = dropdown(`pillFill${n}`, "Pill fill", PILL_FILLS, "solid",
            "Solid fills the badge with the pill colour; Tinted washes it to 16 % and keeps Colour for the text.");
        this.pillColor = fxColor(`pillColor${n}`, "Pill colour", DARK.accent, "fx: colour each badge by rule, gradient or field value.");
        this.pillTextColor = fxColor(`pillTextColor${n}`, "Text on pill", "#ffffff",
            "Left alone, the text contrasts with the fill on its own. fx works here too.");
        this.slices = [this.position, this.header, this.color, this.fontSize, this.bold, this.align, this.width,
            this.pillShape, this.pillFill, this.pillColor, this.pillTextColor];
    }

    /** Pill settings only matter once a shape is chosen; a tinted pill takes its text from Colour. */
    setState(): void {
        const shaped = String(this.pillShape.value.value) !== "none";
        const solid = shaped && String(this.pillFill.value.value) === "solid";
        setDisabled([this.pillFill, this.pillColor], shaped ? null : NEEDS_PILL);
        setDisabled([this.pillTextColor], !shaped ? NEEDS_PILL : solid ? null : NEEDS_SOLID);
        setDisabled([this.color], solid ? SOLID_PILL : null);
    }
}
class ExtraFieldsCard extends fs.CompositeCard {
    name = "extraFields";
    displayName = "Extra fields";
    description = "One column per field in the Extra fields well: any column or measure, before or after the bar.";
    groups: ExtraGroup[] = Array.from({ length: MAX_EXTRAS }, (_, i) => new ExtraGroup(i + 1));
    /** At least one Extra field is bound (the card is hidden otherwise). */
    active = false;

    /** One group per bound field, named after it. */
    setExtras(names: string[]): void {
        this.active = names.length > 0;
        this.groups.forEach((g, i) => {
            g.visible = i < names.length;
            g.displayName = i < names.length ? `Field ${i + 1} · ${names[i]}` : `Field ${i + 1}`;
            g.setState();
        });
    }
}
class ColumnsCard extends fs.SimpleCard {
    showHeaders = toggle("showHeaders", "Show headers", true, "A header row above the bars, named after each field.");

    name = "columns";
    displayName = "Columns";
    description = "Labels moved right of the bar line up in columns, headed by their field name.";
    slices = [this.showHeaders];
}

class FooterCard extends fs.CompositeCard {
    show = toggle("show", "Show", true);
    left = text("left", "Left", "{axis}: {count}", "No left text", TOKEN_HELP);
    right = text("right", "Right", "Total {total}", "No right text", TOKEN_HELP);
    color = color("color", "Colour", DARK.foot);
    accentRight = toggle("accentRight", "Right in accent colour", false,
        "Shows the right text in the Right colour, in bold.");
    rightColor = color("rightColor", "Right colour", DARK.footRight);
    divider = toggle("divider", "Divider line", true);
    fontSize = num("fontSize", "Font size", 11, 11, 30);
    bold = toggle("bold", "Bold", false);

    name = "footer";
    displayName = "Footer";
    groups = [
        group("footText", "Text", [this.show, this.left, this.right]),
        group("footRight", "Right side", [this.accentRight, this.rightColor]),
        group("footLook", "Look", [this.color, this.fontSize, this.bold, this.divider])
    ];

    setState(): void {
        const hidden = this.show.value ? null : "Turn on Show to enable the feature.";
        setDisabled([this.left, this.right, this.color, this.accentRight, this.divider, this.fontSize, this.bold], hidden);
        setDisabled([this.rightColor], hidden ?? (this.accentRight.value ? null : "Turn on Right in accent colour to enable the feature."));
    }
}

/**
 * Matrix subtotal switches (parent §2.10). All five must be declared or Power BI
 * emits no subtotal / grand-total nodes. Hidden: the visual always keeps them on.
 */
class SubTotalsCard extends fs.SimpleCard {
    rowSubtotals = toggle("rowSubtotals", "Row subtotals", true);
    perRowLevel = toggle("perRowLevel", "Per row level", false);
    columnSubtotals = toggle("columnSubtotals", "Column subtotals", true);
    perColumnLevel = toggle("perColumnLevel", "Per column level", false);
    levelSubtotalEnabled = toggle("levelSubtotalEnabled", "Level subtotal", true);

    name = "subTotals";
    displayName = "Subtotals";
    visible = false;
    slices = [this.rowSubtotals, this.perRowLevel, this.columnSubtotals, this.perColumnLevel, this.levelSubtotalEnabled];
}

export class VisualSettings extends fs.Model {
    card = new CardCard();
    header = new HeaderCard();
    legend = new LegendCard();
    category = new CategoryCard();
    levels = new LevelsCard();
    bars = new BarsCard();
    columns = new ColumnsCard();
    valueLabel = new ValueLabelCard();
    percentLabel = new PercentLabelCard();
    detail = new DetailCard();
    target = new TargetCard();
    compare = new CompareCard();
    extraFields = new ExtraFieldsCard();
    footer = new FooterCard();
    subTotals = new SubTotalsCard();
    cards: fs.Cards[] = [this.card, this.header, this.legend, this.category, this.levels, this.bars, this.columns, this.valueLabel,
        this.percentLabel, this.detail, this.target, this.compare, this.extraFields, this.footer, this.subTotals];

    /**
     * Which labels sit right of the bar, and what that disables. A column puts every row on one line,
     * so the name joins the bar there and Category → Label position has nothing left to decide.
     */
    setColumnState(hasDetail: boolean, hasTarget: boolean, hasCompare: boolean, extras = 0): void {
        const at = (slice: fs.ItemDropdown): string => String(slice.value.value);
        const labels: [boolean, fs.ItemDropdown, fs.TextInput, string][] = [
            [this.valueLabel.show.value, this.valueLabel.position, this.valueLabel.header, NEEDS_SHOWN],
            [this.percentLabel.show.value, this.percentLabel.position, this.percentLabel.header, NEEDS_SHOWN],
            [this.detail.show.value && hasDetail, this.detail.position, this.detail.header, NEEDS_SHOWN],
            [hasTarget && this.target.showValue.value, this.target.positionValue, this.target.header, NEEDS_SHOW_VALUE],
            [hasCompare && this.compare.showValue.value, this.compare.positionValue, this.compare.header, NEEDS_SHOW_VALUE]
        ];
        const anyColumn = extras > 0 || labels.some(([shown, pos]) => shown && at(pos) === "right");
        const inline = at(this.category.labelPosition) === "inline";
        setDisabled([this.category.labelPosition], anyColumn && !inline ? COLUMNS_ON : null);
        setDisabled([this.columns.showHeaders], anyColumn ? null : NEEDS_A_COLUMN);
        setDisabled([this.target.positionValue], this.target.showValue.value ? null : NEEDS_SHOW_VALUE);
        setDisabled([this.compare.positionValue], this.compare.showValue.value ? null : NEEDS_SHOW_VALUE);
        const headersOff = this.columns.showHeaders.value ? null : NEEDS_HEADERS;
        for (const [shown, pos, header, offReason] of labels) {
            setDisabled([header], !shown ? offReason : at(pos) !== "right" ? NEEDS_RIGHT : headersOff);
        }
    }
}

/* ───────────── Plain settings snapshot (read-only for the rest of the visual, §15.28) ───────────── */

export interface Settings {
    theme: ThemeName;
    /** Power BI high-contrast mode: palette colours only, fx colours ignored. */
    highContrast: boolean;
    font: string;
    border: boolean;
    radius: number;
    padding: number;
    animate: boolean;
    title: string; titleSize: number; titleBold: boolean; subtitle: string; subtitleSize: number;
    /** The title is still the default template, so a card without an Axis can shorten it. */
    titleAuto: boolean;
    legend: {
        show: boolean; position: "right" | "below" | "bottom"; positiveLabel: string; negativeLabel: string;
        stackMode: "stacked" | "percent"; segmentGap: number; topN: number; topNScope: "overall" | "row"; showOther: boolean;
    };
    category: {
        labelPosition: "above" | "inline"; fontSize: number; labelWidth: number; rankStyle: string;
        sortBy: "value" | "axis" | "sortBy"; sortDirection: "asc" | "desc"; topN: number; topNScope: "group" | "overall";
        showOther: boolean; otherLabel: string; showAll: boolean;
        hierarchy: "grouped" | "flat"; indent: number; bold: boolean; pill: PillSettings;
        /** The width was never set, so the name column fits its content. */
        labelWidthAuto: boolean;
    };
    columns: { showHeaders: boolean };
    /** One entry per Extra fields slot (always MAX_EXTRAS long; only bound fields are drawn). */
    extras: ExtraSettings[];
    /** Per Axis level, Grouped display only (index = level depth, capped at MAX_LEVELS - 1). */
    levels: LevelFlags[];
    bars: {
        height: number; radius: number; spacing: "fit" | "fixed"; rowGap: number; groupGap: number; colorMode: "single" | "palette" | "detailSign";
        scale: "max" | "total"; showTrack: boolean; minWidth: number; gradient: boolean; glow: boolean; averageLine: boolean;
    };
    valueLabel: { show: boolean; displayUnits: number; decimals: number | null; fontSize: number; bold: boolean; position: LabelPos };
    percentLabel: { show: boolean; base: "all" | "visible"; decimals: number; fontSize: number; position: LabelPos };
    detail: {
        show: boolean; pill: PillSettings; indicator: string; colorBySign: boolean; higherIsBetter: boolean;
        neutralBand: number; decimals: number | null; fontSize: number; position: LabelPos;
    };
    target: { show: boolean; width: number; showValue: boolean; position: LabelPos };
    compare: {
        showOutline: boolean; outlineWidth: number; outlineStyle: "dashed" | "dotted" | "solid"; rankMovement: boolean;
        fillDetail: boolean; showValue: boolean; position: LabelPos;
    };
    /** Column headers as drawn: the field name unless the author renamed it. */
    headers: { value: string; percent: string; detail: string; target: string; compare: string };
    footer: { show: boolean; left: string; right: string; accentRight: boolean; divider: boolean; fontSize: number; bold: boolean };
    /** Effective colours: the picked value when the user set one, else the theme token. */
    colors: ThemeTokens & { negative: string };
}

export type LabelPos = "above" | "right";

export interface ExtraSettings {
    position: "before" | "after";
    header: string;
    color: string;
    fontSize: number;
    bold: boolean;
    align: "auto" | "left" | "right";
    /** 0 = fit the content (capped at 20 % of the row). */
    width: number;
    pill: PillSettings;
}

/** A badge around a column's value. `textAuto` means the author never picked a text colour, so it contrasts itself. */
export interface PillSettings {
    shape: "none" | "pill" | "square";
    solid: boolean;
    color: string;
    textColor: string;
    textAuto: boolean;
}

export interface LevelFlags { bar: boolean; label: boolean; value: boolean; percent: boolean; detail: boolean }

/** Colour slices that fall back to a theme token when the user hasn't picked a colour. */
const THEME_COLOR_SLICES: [keyof VisualSettings & string, string, keyof ThemeTokens][] = [
    ["category", "color", "cat"], ["bars", "color", "bar"], ["bars", "trackColor", "track"],
    ["valueLabel", "color", "val"], ["percentLabel", "color", "pct"], ["detail", "goodColor", "good"],
    ["detail", "badColor", "bad"], ["detail", "neutralColor", "neutral"], ["detail", "color", "plain"], ["target", "color", "target"],
    ["bars", "averageColor", "avg"], ["compare", "outlineColor", "outline"],
    ["header", "titleColor", "title"], ["header", "subtitleColor", "subtitle"],
    ["footer", "color", "foot"], ["footer", "rightColor", "footRight"]
];

/** A property absent from metadata.objects is at its default (parent §3.0). */
function isSet(dv: DataView | undefined, objectName: string, propertyName: string): boolean {
    return dv?.metadata?.objects?.[objectName]?.[propertyName] !== undefined;
}

function pick<T extends string>(slice: fs.ItemDropdown): T {
    return String(slice.value.value) as T;
}

function decimalsOf(slice: fs.ItemDropdown): number | null {
    const v = String(slice.value.value);
    return v === "auto" ? null : Number(v);
}

export function readSettings(m: VisualSettings, dv: DataView | undefined): Settings {
    const theme = pick<ThemeName>(m.card.theme);
    /** One pill's settings; an unset colour follows the theme, an unset text colour contrasts itself (parent §3.0). */
    const pillOf = (card: string, n: string, shape: fs.ItemDropdown, fill: fs.ItemDropdown,
        color: fs.ColorPicker, textColor: fs.ColorPicker): PillSettings => ({
        shape: pick<"none" | "pill" | "square">(shape),
        solid: pick(fill) === "solid",
        color: isSet(dv, card, `pillColor${n}`) ? color.value.value : THEMES[theme].accent,
        textColor: textColor.value.value,
        textAuto: !isSet(dv, card, `pillTextColor${n}`)
    });
    // Inline left used to mean "every label in its own column"; keep those reports as they were until a position is set.
    const legacyColumns = pick(m.category.labelPosition) === "inline";
    const posOf = (card: string, slice: fs.ItemDropdown): LabelPos =>
        (legacyColumns && !isSet(dv, card, "position") ? "right" : pick<LabelPos>(slice));
    const tokens: ThemeTokens = { ...THEMES[theme] };
    for (const [card, prop, token] of THEME_COLOR_SLICES) {
        if (!isSet(dv, card, prop)) continue;
        const slice = (m[card] as unknown as Record<string, fs.ColorPicker>)[prop];
        tokens[token] = slice.value.value;
    }
    // Detail: the pane now says Pill shape / Pill fill; a report saved before 1.10 keeps the shape it had.
    const legacyDetail = pick<"text" | "pill" | "square">(m.detail.style);
    const detailPill: PillSettings = {
        shape: isSet(dv, "detail", "shape") ? pick<"none" | "pill" | "square">(m.detail.shape)
            : legacyDetail === "text" ? "none" : legacyDetail,
        solid: isSet(dv, "detail", "fill") ? pick(m.detail.fill) === "solid" : false,
        color: "", textColor: "", textAuto: true // the chip tints itself from its own state colour
    };
    return {
        theme,
        highContrast: false,
        font: m.card.fontFamily.value || DEFAULT_FONT,
        border: m.card.border.value,
        radius: m.card.radius.value,
        padding: m.card.padding.value,
        animate: m.card.animate.value,
        title: m.header.title.value,
        titleAuto: !isSet(dv, "header", "title"),
        titleSize: m.header.titleSize.value,
        titleBold: m.header.titleBold.value,
        subtitle: m.header.subtitle.value,
        subtitleSize: m.header.subtitleSize.value,
        legend: {
            show: m.legend.show.value, position: pick(m.legend.position),
            positiveLabel: m.legend.positiveLabel.value, negativeLabel: m.legend.negativeLabel.value,
            stackMode: pick(m.legend.stackMode), segmentGap: m.legend.segmentGap.value,
            topN: Math.max(0, Math.floor(m.legend.topN.value)), topNScope: pick(m.legend.topNScope), showOther: m.legend.showOther.value
        },
        category: {
            labelPosition: pick(m.category.labelPosition), fontSize: m.category.fontSize.value, labelWidth: m.category.labelWidth.value,
            rankStyle: pick(m.category.rankStyle), sortBy: pick(m.category.sortBy), sortDirection: pick(m.category.sortDirection),
            topN: Math.max(0, Math.floor(m.category.topN.value)), topNScope: pick(m.category.topNScope),
            showOther: m.category.showOther.value, otherLabel: m.category.otherLabel.value,
            showAll: m.category.showAll.value, hierarchy: pick(m.category.hierarchy), indent: m.category.indent.value,
            bold: m.category.bold.value, labelWidthAuto: !isSet(dv, "category", "labelWidth"),
            pill: pillOf("category", "", m.category.pillShape, m.category.pillFill, m.category.pillColor, m.category.pillTextColor)
        },
        columns: { showHeaders: m.columns.showHeaders.value },
        // Pre-1.10 reports kept their chip in `style`; it decides the shape until the author touches the new setting.
        extras: m.extraFields.groups.map((g, i) => ({
            position: pick<"before" | "after">(g.position),
            header: g.header.value.trim(),
            // The colour follows the theme until the author picks one (parent §3.0: absent from objects = default).
            color: isSet(dv, "extraFields", `color${i + 1}`) ? g.color.value.value : THEMES[theme].cat,
            fontSize: g.fontSize.value,
            bold: g.bold.value,
            align: pick<"auto" | "left" | "right">(g.align),
            width: Math.max(0, Math.round(g.width.value)),
            pill: pillOf("extraFields", String(i + 1), g.pillShape, g.pillFill, g.pillColor, g.pillTextColor)
        })),
        levels: m.levels.groups.map(g => ({ bar: g.bar.value, label: g.label.value, value: g.value.value, percent: g.percent.value, detail: g.detail.value })),
        bars: {
            height: m.bars.height.value, radius: m.bars.radius.value, spacing: pick(m.bars.spacing), rowGap: m.bars.rowGap.value, groupGap: m.bars.groupGap.value,
            colorMode: pick(m.bars.colorMode), scale: pick(m.bars.scale), showTrack: m.bars.showTrack.value, minWidth: m.bars.minWidth.value,
            gradient: m.bars.gradient.value, glow: m.bars.glow.value, averageLine: m.bars.averageLine.value
        },
        valueLabel: {
            show: m.valueLabel.show.value, displayUnits: Number(m.valueLabel.displayUnits.value) || 0,
            decimals: decimalsOf(m.valueLabel.decimals), fontSize: m.valueLabel.fontSize.value, bold: m.valueLabel.bold.value,
            position: posOf("valueLabel", m.valueLabel.position)
        },
        percentLabel: {
            show: m.percentLabel.show.value, base: pick(m.percentLabel.base),
            decimals: decimalsOf(m.percentLabel.decimals) ?? 1, fontSize: m.percentLabel.fontSize.value,
            position: posOf("percentLabel", m.percentLabel.position)
        },
        detail: {
            show: m.detail.show.value, pill: detailPill, indicator: pick(m.detail.indicator),
            colorBySign: m.detail.colorBySign.value, higherIsBetter: m.detail.higherIsBetter.value,
            neutralBand: Math.abs(m.detail.neutralBand.value), decimals: decimalsOf(m.detail.decimals), fontSize: m.detail.fontSize.value,
            position: posOf("detail", m.detail.position)
        },
        target: {
            show: m.target.show.value, width: m.target.width.value,
            showValue: m.target.showValue.value, position: posOf("target", m.target.positionValue)
        },
        compare: {
            showOutline: m.compare.showOutline.value, outlineWidth: m.compare.outlineWidth.value,
            outlineStyle: pick(m.compare.outlineStyle), rankMovement: m.compare.rankMovement.value,
            fillDetail: m.compare.fillDetail.value,
            showValue: m.compare.showValue.value, position: posOf("compare", m.compare.positionValue)
        },
        headers: {
            value: m.valueLabel.header.value.trim(), percent: m.percentLabel.header.value.trim(),
            detail: m.detail.header.value.trim(), target: m.target.header.value.trim(), compare: m.compare.header.value.trim()
        },
        footer: {
            show: m.footer.show.value, left: m.footer.left.value, right: m.footer.right.value, accentRight: m.footer.accentRight.value,
            divider: m.footer.divider.value, fontSize: m.footer.fontSize.value, bold: m.footer.bold.value
        },
        colors: { ...tokens, negative: m.bars.negativeColor.value.value }
    };
}

/**
 * High-contrast mode: every colour comes from Power BI's high-contrast palette (foreground on background),
 * and the border stays on so tracks and bars keep visible outlines. Direction is still carried by the indicator glyphs.
 */
export function withHighContrast(s: Settings, palette: { foreground: string; background: string; selected: string; hyperlink: string }): Settings {
    const colors = { ...s.colors };
    for (const key of Object.keys(colors) as (keyof Settings["colors"])[]) colors[key] = palette.foreground;
    colors.bg = palette.background;
    colors.track = palette.background;
    colors.accent = palette.hyperlink;
    colors.footRight = palette.hyperlink;
    colors.focus = palette.selected;
    return { ...s, highContrast: true, border: true, colors };
}

/**
 * Shows the theme colour in pickers the user hasn't set, so the format pane matches what is drawn.
 * Only unset (default) pickers are touched; a value the user picked is never changed.
 */
export function showThemeDefaults(m: VisualSettings, dv: DataView | undefined, theme: ThemeName, fxSample: FxColors): void {
    // Inline left draws every label in its own column: show that in the pickers the author never set.
    if (String(m.category.labelPosition.value.value) === "inline") {
        const right = POSITIONS[1];
        const positions: [string, fs.ItemDropdown][] = [["valueLabel", m.valueLabel.position],
            ["percentLabel", m.percentLabel.position], ["detail", m.detail.position]];
        for (const [card, slice] of positions) if (!isSet(dv, card, "position")) slice.value = right;
    }
    const fxEntries = Object.entries(FX_PROPERTIES) as [FxTarget, [string, string]][];
    m.extraFields.groups.forEach((g, i) => {
        if (!isSet(dv, "extraFields", `color${i + 1}`)) g.color.value = { value: THEMES[theme].cat };
        if (!isSet(dv, "extraFields", `pillColor${i + 1}`)) g.pillColor.value = { value: THEMES[theme].accent };
        g.setState();
    });
    if (!isSet(dv, "category", "pillColor")) m.category.pillColor.value = { value: THEMES[theme].accent };
    m.category.setPill();
    for (const [card, prop, token] of THEME_COLOR_SLICES) {
        const slice = (m[card] as unknown as Record<string, fs.ColorPicker>)[prop];
        // fx pickers: a constant pick can reach the rows without appearing in metadata, so show what the rows got.
        const target = fxEntries.find(([, [c, p]]) => c === card && p === prop)?.[0];
        const fromRows = target ? fxSample[target] : undefined;
        if (fromRows) { slice.value = { value: fromRows }; continue; }
        if (isSet(dv, card, prop)) continue;
        slice.value = { value: THEMES[theme][token] };
    }
}
