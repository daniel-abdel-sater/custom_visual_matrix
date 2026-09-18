"use strict";

import powerbi from "powerbi-visuals-api";
import { formattingSettings as fs } from "powerbi-visuals-utils-formattingmodel";
import { INDICATOR_ITEMS } from "./indicators";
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

const TOKEN_HELP = "Tokens: {axis} {value} {legend} {n} {count} {total} {m1} {m2} {top:2} {topShare:2}";

/* ───────────── Theme colour tokens: the single source of every default colour ───────────── */

export type ThemeName = "dark" | "light" | "transparent";

export interface ThemeTokens {
    bg: string; border: string; title: string; sub: string; divider: string; other: string; accent: string; focus: string;
    cat: string; val: string; pct: string; track: string; bar: string;
    good: string; bad: string; neutral: string; plain: string; target: string;
}

const DARK: ThemeTokens = {
    bg: "#19212b", border: "#29323f", title: "#e8edf3", sub: "#8593a3", divider: "#29323f", other: "#4b5566", accent: "#4cc3f5", focus: "#67e8f9",
    cat: "#d3dae3", val: "#f1f5f9", pct: "#8593a3", track: "#242e3b", bar: "#5dd0f5",
    good: "#56c28a", bad: "#e25c5c", neutral: "#8f9bab", plain: "#9aa6b5", target: "#f1f5f9"
};

export const THEMES: Record<ThemeName, ThemeTokens> = {
    dark: DARK,
    light: {
        bg: "#ffffff", border: "#e2e8f0", title: "#162030", sub: "#6b7888", divider: "#e6ebf1", other: "#b8c1cc", accent: "#1e6bff", focus: "#1e6bff",
        cat: "#243044", val: "#0f1723", pct: "#6b7888", track: "#edf1f6", bar: "#1e6bff",
        good: "#2f9e63", bad: "#d64545", neutral: "#7b8795", plain: "#6b7888", target: "#0f1723"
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

    name = "card";
    displayName = "Card";
    slices = [this.theme, this.fontFamily, this.border, this.radius, this.padding];
}

class HeaderCard extends fs.SimpleCard {
    title = text("title", "Title", "{value} by {axis}", "No title", TOKEN_HELP);
    titleSize = num("titleSize", "Title size", 15, 11, 40);
    subtitle = text("subtitle", "Subtitle", "", "No subtitle", TOKEN_HELP);
    subtitleSize = num("subtitleSize", "Subtitle size", 12, 11, 30);

    name = "header";
    displayName = "Title";
    slices = [this.title, this.titleSize, this.subtitle, this.subtitleSize];
}

export interface SeriesPicker {
    displayName: string;
    selector: powerbi.data.Selector;
    color: string;
}

class LegendCard extends fs.SimpleCard {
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

    name = "legend";
    displayName = "Legend";
    description = "With a Legend field: one colour per member (more than 8 fold into \"Other\"). Without one: explains the Detail-sign colours.";
    slices: fs.Slice[] = [this.show, this.position, this.positiveLabel, this.negativeLabel, this.stackMode, this.segmentGap];

    /** Shows the Legend-field controls and one colour picker per member (keyed by the member's selector). */
    setSeries(hasLegend: boolean, series: SeriesPicker[]): void {
        this.positiveLabel.visible = !hasLegend;
        this.negativeLabel.visible = !hasLegend;
        this.stackMode.visible = hasLegend;
        this.segmentGap.visible = hasLegend;
        const pickers = series.map(s => new fs.ColorPicker({ name: "seriesColor", displayName: s.displayName, value: { value: s.color }, selector: s.selector }));
        this.slices = [this.show, this.position, this.positiveLabel, this.negativeLabel, this.stackMode, this.segmentGap, ...pickers];
    }
}

class CategoryCard extends fs.SimpleCard {
    labelPosition = dropdown("labelPosition", "Label position",
        [{ value: "above", displayName: "Above bar" }, { value: "inline", displayName: "Inline left" }], "above");
    fontSize = num("fontSize", "Font size", 13, 11, 40);
    color = fxColor("color", "Colour", DARK.cat, "fx: colour each category label by rule, gradient or field value.");
    labelWidth = num("labelWidth", "Label width (inline)", 120, 40, 400);
    rank = toggle("rank", "Rank prefix", false);
    sortBy = dropdown("sortBy", "Sort by",
        [{ value: "value", displayName: "Value" }, { value: "axis", displayName: "Axis" }, { value: "sortBy", displayName: "Sort by field" }],
        "value", "Sort by field uses the Sort by well; it falls back to Value when that well is empty.");
    sortDirection = dropdown("sortDirection", "Direction",
        [{ value: "desc", displayName: "Descending" }, { value: "asc", displayName: "Ascending" }], "desc");
    topN = num("topN", "Top N", 0, 0, 10000, "Show only the top N bars, ranked by Sort by field or Value. 0 shows all.");
    showOther = toggle("showOther", "\"Other\" bar", false, "Adds the bars beyond Top N together into one bar.");
    otherLabel = text("otherLabel", "\"Other\" label", "Other", "Other");

    name = "category";
    displayName = "Category";
    slices = [this.labelPosition, this.fontSize, this.color, this.labelWidth, this.rank, this.sortBy,
        this.sortDirection, this.topN, this.showOther, this.otherLabel];
}

class BarsCard extends fs.SimpleCard {
    height = num("height", "Height", 10, 2, 40);
    radius = num("radius", "Corner radius", 3, 0, 20);
    spacing = dropdown("spacing", "Row spacing",
        [{ value: "fit", displayName: "Fit to height" }, { value: "fixed", displayName: "Fixed + scroll" }], "fit",
        "Fit to height spreads the rows over the card and switches to scrolling when they don't fit.");
    rowGap = num("rowGap", "Row gap (fixed)", 10, 0, 60);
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

    name = "bars";
    displayName = "Bars";

    setLegendBound(bound: boolean): void {
        const reason = "A Legend field is bound: bar colours come from Format → Legend.";
        for (const slice of [this.colorMode, this.color]) {
            slice.disabled = bound;
            slice.disabledReason = bound ? reason : undefined;
        }
    }
    slices = [this.height, this.radius, this.spacing, this.rowGap, this.colorMode, this.color, this.negativeColor,
        this.scale, this.showTrack, this.trackColor, this.minWidth];
}

class ValueLabelCard extends fs.SimpleCard {
    show = toggle("show", "Show", true);
    displayUnits = new fs.AutoDropdown({ name: "displayUnits", displayName: "Display units", value: 0 });
    decimals = dropdown("decimals", "Decimals", DECIMALS, "auto");
    fontSize = num("fontSize", "Font size", 14, 11, 40);
    color = fxColor("color", "Colour", DARK.val, "fx: colour each value label by rule, gradient or field value.");

    name = "valueLabel";
    displayName = "Value label";
    description = "Shows the Data label field when bound, otherwise Value, with the measure's own format string.";
    slices = [this.show, this.displayUnits, this.decimals, this.fontSize, this.color];
}

class PercentLabelCard extends fs.SimpleCard {
    show = toggle("show", "Show", true);
    base = dropdown("base", "Base",
        [{ value: "all", displayName: "All rows (filters respected)" }, { value: "visible", displayName: "Visible rows (after Top N)" }], "all",
        "The Percent field, when bound, replaces the calculated share.");
    decimals = dropdown("decimals", "Decimals", DECIMALS.slice(1), "1");
    fontSize = num("fontSize", "Font size", 11, 11, 30);
    color = fxColor("color", "Colour", DARK.pct, "fx: colour each percent label by rule, gradient or field value.");

    name = "percentLabel";
    displayName = "Percent label";
    slices = [this.show, this.base, this.decimals, this.fontSize, this.color];
}

class DetailCard extends fs.SimpleCard {
    show = toggle("show", "Show", true);
    style = dropdown("style", "Style", [{ value: "text", displayName: "Text" }, { value: "pill", displayName: "Tinted pill" }], "text");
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
    slices = [this.show, this.style, this.indicator, this.colorBySign, this.higherIsBetter, this.neutralBand, this.decimals,
        this.fontSize, this.goodColor, this.badColor, this.neutralColor, this.color];
}

class TargetCard extends fs.SimpleCard {
    show = toggle("show", "Show", true);
    color = color("color", "Colour", DARK.target);
    width = num("width", "Width", 2, 1, 6);

    name = "target";
    displayName = "Target marker";
    slices = [this.show, this.color, this.width];
}

class FooterCard extends fs.SimpleCard {
    left = text("left", "Left", "{axis}: {count}", "No left text", TOKEN_HELP);
    right = text("right", "Right", "Total {total}", "No right text", TOKEN_HELP);
    accentRight = toggle("accentRight", "Right in accent colour", false);
    divider = toggle("divider", "Divider line", true);
    fontSize = num("fontSize", "Font size", 11, 11, 30);

    name = "footer";
    displayName = "Footer";
    slices = [this.left, this.right, this.accentRight, this.divider, this.fontSize];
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
    bars = new BarsCard();
    valueLabel = new ValueLabelCard();
    percentLabel = new PercentLabelCard();
    detail = new DetailCard();
    target = new TargetCard();
    footer = new FooterCard();
    subTotals = new SubTotalsCard();
    cards: fs.SimpleCard[] = [this.card, this.header, this.legend, this.category, this.bars, this.valueLabel,
        this.percentLabel, this.detail, this.target, this.footer, this.subTotals];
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
    title: string; titleSize: number; subtitle: string; subtitleSize: number;
    legend: {
        show: boolean; position: "right" | "below" | "bottom"; positiveLabel: string; negativeLabel: string;
        stackMode: "stacked" | "percent"; segmentGap: number;
    };
    category: {
        labelPosition: "above" | "inline"; fontSize: number; labelWidth: number; rank: boolean;
        sortBy: "value" | "axis" | "sortBy"; sortDirection: "asc" | "desc"; topN: number; showOther: boolean; otherLabel: string;
    };
    bars: {
        height: number; radius: number; spacing: "fit" | "fixed"; rowGap: number; colorMode: "single" | "palette" | "detailSign";
        scale: "max" | "total"; showTrack: boolean; minWidth: number;
    };
    valueLabel: { show: boolean; displayUnits: number; decimals: number | null; fontSize: number };
    percentLabel: { show: boolean; base: "all" | "visible"; decimals: number; fontSize: number };
    detail: {
        show: boolean; style: "text" | "pill"; indicator: string; colorBySign: boolean; higherIsBetter: boolean;
        neutralBand: number; decimals: number | null; fontSize: number;
    };
    target: { show: boolean; width: number };
    footer: { left: string; right: string; accentRight: boolean; divider: boolean; fontSize: number };
    /** Effective colours: the picked value when the user set one, else the theme token. */
    colors: ThemeTokens & { negative: string };
}

/** Colour slices that fall back to a theme token when the user hasn't picked a colour. */
const THEME_COLOR_SLICES: [keyof VisualSettings & string, string, keyof ThemeTokens][] = [
    ["category", "color", "cat"], ["bars", "color", "bar"], ["bars", "trackColor", "track"],
    ["valueLabel", "color", "val"], ["percentLabel", "color", "pct"], ["detail", "goodColor", "good"],
    ["detail", "badColor", "bad"], ["detail", "neutralColor", "neutral"], ["detail", "color", "plain"], ["target", "color", "target"]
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
    const tokens: ThemeTokens = { ...THEMES[theme] };
    for (const [card, prop, token] of THEME_COLOR_SLICES) {
        if (!isSet(dv, card, prop)) continue;
        const slice = (m[card] as unknown as Record<string, fs.ColorPicker>)[prop];
        tokens[token] = slice.value.value;
    }
    return {
        theme,
        highContrast: false,
        font: m.card.fontFamily.value || DEFAULT_FONT,
        border: m.card.border.value,
        radius: m.card.radius.value,
        padding: m.card.padding.value,
        title: m.header.title.value,
        titleSize: m.header.titleSize.value,
        subtitle: m.header.subtitle.value,
        subtitleSize: m.header.subtitleSize.value,
        legend: {
            show: m.legend.show.value, position: pick(m.legend.position),
            positiveLabel: m.legend.positiveLabel.value, negativeLabel: m.legend.negativeLabel.value,
            stackMode: pick(m.legend.stackMode), segmentGap: m.legend.segmentGap.value
        },
        category: {
            labelPosition: pick(m.category.labelPosition), fontSize: m.category.fontSize.value, labelWidth: m.category.labelWidth.value,
            rank: m.category.rank.value, sortBy: pick(m.category.sortBy), sortDirection: pick(m.category.sortDirection),
            topN: Math.max(0, Math.floor(m.category.topN.value)), showOther: m.category.showOther.value, otherLabel: m.category.otherLabel.value
        },
        bars: {
            height: m.bars.height.value, radius: m.bars.radius.value, spacing: pick(m.bars.spacing), rowGap: m.bars.rowGap.value,
            colorMode: pick(m.bars.colorMode), scale: pick(m.bars.scale), showTrack: m.bars.showTrack.value, minWidth: m.bars.minWidth.value
        },
        valueLabel: {
            show: m.valueLabel.show.value, displayUnits: Number(m.valueLabel.displayUnits.value) || 0,
            decimals: decimalsOf(m.valueLabel.decimals), fontSize: m.valueLabel.fontSize.value
        },
        percentLabel: {
            show: m.percentLabel.show.value, base: pick(m.percentLabel.base),
            decimals: decimalsOf(m.percentLabel.decimals) ?? 1, fontSize: m.percentLabel.fontSize.value
        },
        detail: {
            show: m.detail.show.value, style: pick(m.detail.style), indicator: pick(m.detail.indicator),
            colorBySign: m.detail.colorBySign.value, higherIsBetter: m.detail.higherIsBetter.value,
            neutralBand: Math.abs(m.detail.neutralBand.value), decimals: decimalsOf(m.detail.decimals), fontSize: m.detail.fontSize.value
        },
        target: { show: m.target.show.value, width: m.target.width.value },
        footer: {
            left: m.footer.left.value, right: m.footer.right.value, accentRight: m.footer.accentRight.value,
            divider: m.footer.divider.value, fontSize: m.footer.fontSize.value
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
    colors.focus = palette.selected;
    return { ...s, highContrast: true, border: true, colors };
}

/**
 * Shows the theme colour in pickers the user hasn't set, so the format pane matches what is drawn.
 * Only unset (default) pickers are touched; a value the user picked is never changed.
 */
export function showThemeDefaults(m: VisualSettings, dv: DataView | undefined, theme: ThemeName, fxSample: FxColors): void {
    const fxEntries = Object.entries(FX_PROPERTIES) as [FxTarget, [string, string]][];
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
