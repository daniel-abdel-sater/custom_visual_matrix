/* Format pane (spec §14), new formatting model. Card / property names must match capabilities.json. */

import powerbi from "powerbi-visuals-api";
import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";
import { ColumnModel } from "./types";
import { slotProp } from "./dataModel";

import Card = formattingSettings.SimpleCard;
import Model = formattingSettings.Model;

function toggle(name: string, displayName: string, value: boolean): formattingSettings.ToggleSwitch {
    return new formattingSettings.ToggleSwitch({ name, displayName, value });
}
function num(name: string, displayName: string, value: number, min: number, max: number): formattingSettings.NumUpDown {
    return new formattingSettings.NumUpDown({
        name, displayName, value,
        options: {
            minValue: { type: powerbi.visuals.ValidatorType.Min, value: min },
            maxValue: { type: powerbi.visuals.ValidatorType.Max, value: max }
        }
    });
}
function text(name: string, displayName: string, value: string, placeholder = ""): formattingSettings.TextInput {
    return new formattingSettings.TextInput({ name, displayName, value, placeholder: placeholder || value });
}
function color(name: string, displayName: string, value: string): formattingSettings.ColorPicker {
    return new formattingSettings.ColorPicker({ name, displayName, value: { value } });
}
function dropdown(name: string, displayName: string, items: powerbi.IEnumMember[], value?: string): formattingSettings.ItemDropdown {
    return new formattingSettings.ItemDropdown({
        name, displayName, items, value: items.find(i => i.value === value) ?? items[0]
    });
}

/** ItemDropdown holds the whole enum member; read the value through this. */
export function dropdownValue(slice: formattingSettings.ItemDropdown): string {
    const v = <powerbi.IEnumMember>slice?.value;
    return v?.value === undefined || v.value === null ? "" : String(v.value);
}

const MODES: powerbi.IEnumMember[] = [
    { value: "light", displayName: "Light" },
    { value: "dark", displayName: "Dark" },
    { value: "transparent", displayName: "Transparent" }
];
const SEARCH_TYPES: powerbi.IEnumMember[] = [
    { value: "contains", displayName: "Contains" },
    { value: "exact", displayName: "Exact match" },
    { value: "starts", displayName: "Starts with" },
    { value: "ends", displayName: "Ends with" }
];
const DENSITY: powerbi.IEnumMember[] = [
    { value: "comfortable", displayName: "Comfortable (40px)" },
    { value: "compact", displayName: "Compact (32px)" }
];

class ThemeCard extends Card {
    mode = dropdown("mode", "Mode", MODES);
    primary = color("primary", "Primary override", "");
    primaryHover = color("primaryHover", "Primary hover override", "");
    teal = color("teal", "Eyebrow override", "");
    name = "theme";
    displayName = "Theme";
    slices = [this.mode, this.primary, this.primaryHover, this.teal];
}

class HeaderCard extends Card {
    show = toggle("show", "Show", true);
    topLevelSlice = this.show;
    eyebrow = text("eyebrow", "Eyebrow", "", "e.g. CONSTRUCTION");
    title = text("title", "Title", "", "e.g. Work packages");
    context = text("context", "Context text", "{total} rows", "{shown} / {total} placeholders");
    showCopy = toggle("showCopy", "Copy table button", true);
    showClear = toggle("showClear", "Clear all button", true);
    showExport = toggle("showExport", "Export button (Excel / CSV)", true);
    name = "header";
    displayName = "Header strip";
    slices = [this.eyebrow, this.title, this.context, this.showCopy, this.showClear, this.showExport];
}

class HeaderRowCard extends Card {
    background = color("background", "Background", "");
    fontColor = color("fontColor", "Text colour", "");
    fontSize = num("fontSize", "Text size (px)", 13, 8, 40);
    name = "headerRow";
    displayName = "Column headers";
    slices = [this.background, this.fontColor, this.fontSize];
    constructor() {
        super();
        this.background.description = "One colour for every column header. Empty = follows Mode (table background). Override one column in Columns › Header background.";
        this.fontColor.description = "Empty = dark or light text, whichever reads on the header background.";
    }
}

class SearchCard extends Card {
    show = toggle("show", "Show filter row", true);
    defaultType = dropdown("defaultType", "Default search type", SEARCH_TYPES);
    showTypeButton = toggle("showTypeButton", "Show search-type button", true);
    bulk = toggle("bulk", "Bulk search (comma, ; or new line)", true);
    hint = toggle("hint", "Footer hint", true);
    hintText = text("hintText", "Hint text",
        "Tip: paste a list or separate values with commas to search for several at once · right-click a cell to copy");
    name = "search";
    displayName = "Column search";
    slices = [this.show, this.defaultType, this.showTypeButton, this.bulk, this.hint, this.hintText];
}

class CopyCard extends Card {
    copyValue = toggle("copyValue", "Copy value", true);
    copyColumn = toggle("copyColumn", "Copy column", true);
    copyTable = toggle("copyTable", "Copy table with headers", true);
    threshold = num("threshold", "Confirm copies above (rows)", 10000, 100, 500000);
    name = "copy";
    displayName = "Copy";
    slices = [this.copyValue, this.copyColumn, this.copyTable, this.threshold];
}

class RowsCard extends Card {
    density = dropdown("density", "Density", DENSITY);
    fontSize = num("fontSize", "Value text size (px)", 14, 8, 40);
    dividers = toggle("dividers", "Row dividers", true);
    gridlines = toggle("gridlines", "Vertical gridlines", false);
    name = "rows";
    displayName = "Rows";
    slices = [this.density, this.fontSize, this.dividers, this.gridlines];
}

class TotalsCard extends Card {
    show = toggle("show", "Show", true);
    topLevelSlice = this.show;
    label = text("label", "Label", "Total");
    name = "totals";
    displayName = "Total row";
    slices = [this.label];
}

class DataCard extends Card {
    rowLimit = num("rowLimit", "Row limit", 100000, 30000, 500000);
    diagnostics = toggle("diagnostics", "Show fx diagnostics", false);
    name = "data";
    displayName = "Data";
    slices = [this.rowLimit, this.diagnostics];
}

class FrameCard extends Card {
    show = toggle("show", "Show border and radius", false);
    name = "cardFrame";
    displayName = "Card frame";
    slices = [this.show];
}

export class VisualSettings extends Model {
    theme = new ThemeCard();
    header = new HeaderCard();
    headerRow = new HeaderRowCard();
    search = new SearchCard();
    copy = new CopyCard();
    rows = new RowsCard();
    totals = new TotalsCard();
    data = new DataCard();
    cardFrame = new FrameCard();
    cards: Card[] = [this.theme, this.header, this.headerRow, this.search, this.copy, this.rows, this.totals, this.data, this.cardFrame];
}

/**
 * Report themes (visualStyles["*"]["*"]) can send any value for a matching object/property name (parent §3.9):
 * a dropdown value outside its items populates as undefined, a number is copied unchecked. Reset those to defaults.
 */
export function sanitizeSettings(m: VisualSettings): VisualSettings {
    const defaults = new Map<string, formattingSettings.Slice>();
    for (const card of new VisualSettings().cards) for (const s of card.slices ?? []) defaults.set(`${card.name}.${s.name}`, s);
    for (const card of m.cards) {
        for (const slice of card.slices ?? []) {
            const fallback = defaults.get(`${card.name}.${slice.name}`);
            if (slice instanceof formattingSettings.ItemDropdown && fallback instanceof formattingSettings.ItemDropdown) {
                if (!slice.items.some(i => i.value === (<powerbi.IEnumMember>slice.value)?.value)) slice.value = fallback.value;
            } else if (slice instanceof formattingSettings.NumUpDown && fallback instanceof formattingSettings.NumUpDown) {
                const v = Number(slice.value);
                const min = Number(slice.options?.minValue?.value), max = Number(slice.options?.maxValue?.value);
                slice.value = Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback.value;
            }
        }
    }
    return m;
}

/* ---------------- per-column card (built at runtime from the data view) ---------------- */

const COLUMN_TYPES: powerbi.IEnumMember[] = [
    { value: "auto", displayName: "Auto" }, { value: "text", displayName: "Text" },
    { value: "link", displayName: "ID / drill link" }, { value: "number", displayName: "Number" },
    { value: "percent", displayName: "Percent" }, { value: "date", displayName: "Date" },
    { value: "status", displayName: "Status" }, { value: "delta", displayName: "Delta" },
    { value: "icon", displayName: "Icon flag" }, { value: "url", displayName: "Link (URL)" }
];
const DISPLAY_AS: powerbi.IEnumMember[] = [
    { value: "auto", displayName: "Auto" }, { value: "none", displayName: "None" },
    { value: "pill", displayName: "Pill" }, { value: "bar", displayName: "Bar (numbers only)" }
];
const ALIGN: powerbi.IEnumMember[] = [
    { value: "auto", displayName: "Auto" }, { value: "left", displayName: "Left" },
    { value: "center", displayName: "Centre" }, { value: "right", displayName: "Right" }
];
const TOTAL: powerbi.IEnumMember[] = [
    { value: "auto", displayName: "Auto" }, { value: "none", displayName: "None" },
    { value: "sum", displayName: "Sum" }, { value: "avg", displayName: "Average" },
    { value: "wavg", displayName: "Weighted average" }, { value: "min", displayName: "Min" },
    { value: "max", displayName: "Max" }, { value: "count", displayName: "Count" }
];

export interface ColumnSource {
    model: ColumnModel;
    objects: any;
    position: number;
    /** The first visible column (gets the "Style as link" switch). */
    firstVisible: boolean;
    numericSource: boolean;
}

/**
 * "Columns" card: one container item per column ("Apply settings to").
 * - Layout / type slices are scoped with selector { metadata: queryName }.
 * - Colour slices are SLOT properties (c{k}_font / c{k}_bg / c{k}_accent, k = position in the well),
 *   with no selector and instanceKind ConstantOrRule. capabilities.json gives each a `rule` block, so Power BI
 *   returns the evaluated colour per row as an extra table column (generic-pbi-table-fx-per-slot).
 *   Switching "Apply settings to" only shows another column's slots; nothing is copied between them.
 */
const ICON_ITEMS: powerbi.IEnumMember[] = [
    { value: "warning", displayName: "Warning" },
    { value: "hse", displayName: "HSE" },
    { value: "hold", displayName: "On hold" },
    { value: "material", displayName: "Material" },
    { value: "info", displayName: "Info" },
    { value: "check", displayName: "Check (done)" }
];

const SIZING: powerbi.IEnumMember[] = [
    { value: "grow", displayName: "Grow to fit" },
    { value: "equal", displayName: "Equal widths" },
    { value: "content", displayName: "Fit to content" }
];

export function buildColumnsCard(cols: ColumnSource[], numberColumns: ColumnModel[], sizing: string, frozen: number): Card {
    const card = new Card();
    card.name = "columnFormat";
    card.displayName = "Columns";
    const items: formattingSettings.ContainerItem[] = cols.map(c => {
        const o = c.objects?.columnFormat ?? {};
        const selector: powerbi.data.Selector = { metadata: c.model.key };
        const raw = (name: string, fallback: string): string => o[name] === undefined || o[name] === null ? fallback : String(o[name]);
        const sel = <T extends formattingSettings.SimpleSlice>(s: T): T => { s.selector = selector; return s; };

        const slotPicker = (kind: "font" | "bg" | "accent", label: string, value?: string): formattingSettings.ColorPicker =>
            new formattingSettings.ColorPicker({
                name: slotProp(c.model.slot, kind),
                displayName: label,
                description: "Pick a colour, or click fx and choose Field value (a measure returning a hex colour), evaluated for every row.",
                value: { value: value ?? "" },
                instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule
            });
        const colourSlices: formattingSettings.Slice[] = [];
        if (c.model.slot >= 0) {
            colourSlices.push(slotPicker("font", "Font colour", c.model.constFont), slotPicker("bg", "Background colour", c.model.constBg));
            if (c.model.display === "bar") colourSlices.push(slotPicker("accent", "Bar colour", c.model.constAccent));
            if (c.model.display === "pill") colourSlices.push(slotPicker("accent", "Pill colour", c.model.constAccent));
        }

        const weightItems: powerbi.IEnumMember[] = [{ value: "", displayName: "(none)" },
            ...numberColumns.filter(n => n.key !== c.model.key).map(n => ({ value: n.key, displayName: n.name }))];

        const show = sel(toggle("show", "Show column", c.model.visible));
        show.description = "Off hides the column from the table, search, totals, copy and tooltip. It still shapes the rows (e.g. a unique key that stops grouping) and can be a Weight by column.";
        if (!c.model.visible) {
            const hidden = new formattingSettings.ContainerItem();
            hidden.displayName = `${c.model.name} (hidden)`;
            hidden.slices = [show];
            return hidden;
        }
        const slices: formattingSettings.Slice[] = [
            show,
            sel(dropdown("columnType", "Column type", COLUMN_TYPES, raw("columnType", "auto"))),
            sel(dropdown("displayAs", "Display as", DISPLAY_AS, raw("displayAs", "auto"))),
            ...colourSlices,
            sel(text("valueColors", "Value colours (fallback)", raw("valueColors", ""), "On track=positive; Late=negative")),
            sel(color("headerBg", "Header background", c.model.headerBg ?? "")),
            sel(color("headerFont", "Header text colour", c.model.headerFont ?? "")),
            sel(num("headerFontSize", "Header text size (px, 0 = all headers)", c.model.headerFontSize ?? 0, 0, 40)),
            sel(num("valueFontSize", "Value text size (px, 0 = all values)", c.model.valueFontSize ?? 0, 0, 40)),
            sel(text("headerGroup", "Header group", raw("headerGroup", ""), "e.g. Planned (adjacent columns with the same text share a band)")),
            sel(toggle("wrap", "Wrap text (max 2 lines)", raw("wrap", "false") === "true")),
            sel(dropdown("alignment", "Alignment", ALIGN, raw("alignment", "auto"))),
            sel(num("width", "Width (px, 0 = auto)", Number(raw("width", "0")) || 0, 0, 2000))
        ];
        if (c.numericSource || c.model.kind === "number") {
            slices.push(
                sel(num("barMax", "Bar max (0 = auto)", Number(raw("barMax", "0")) || 0, 0, 1e12)),
                sel(dropdown("total", "Total", TOTAL, raw("total", "auto"))),
                sel(dropdown("weightBy", "Weight by (weighted average)", weightItems, raw("weightBy", "")))
            );
        } else {
            slices.push(sel(dropdown("total", "Total", TOTAL.filter(t => ["auto", "none", "count"].includes(String(t.value))), raw("total", "auto"))));
        }
        if (c.model.type === "link" || c.model.type === "text") {
            const link = sel(text("linkUrl", "Link URL", raw("linkUrl", ""), "https://…/{value}  ·  other columns: {Column name}"));
            link.description = "Shows a small ↗ after the value that opens this URL. {value} = this cell; {Column name} = another column in the same row (hidden columns too). Values are URL-encoded. http/https only.";
            slices.push(link);
        }
        if (c.model.type === "delta") slices.push(sel(text("deltaSuffix", "Delta suffix", raw("deltaSuffix", ""), "e.g. pts")));
        if (c.model.type === "icon") {
            const pick = sel(dropdown("iconName", "Icon", ICON_ITEMS, raw("iconName", "warning")));
            pick.description = "Shown in every row with a value (0 included). Blank or false rows stay empty. Colour it with Font colour (fx).";
            slices.push(pick);
            // Legacy text mapping: only shown while a report still has one saved, so it can be cleared.
            if (raw("iconMap", "").trim()) slices.push(sel(text("iconMap", "Icon mapping (legacy)", raw("iconMap", ""), "Hold=hold; HSE=hse")));
        }
        if (c.firstVisible) slices.push(sel(toggle("styleAsLink", "Style as link", raw("styleAsLink", "true") !== "false")));

        const item = new formattingSettings.ContainerItem();
        item.displayName = c.model.name;
        item.slices = slices;
        return item;
    });
    card.container = new formattingSettings.Container({ displayName: "Apply settings to", containerItems: items });
    // Whole-table setting (no selector), shown above "Apply settings to".
    const size = dropdown("sizing", "Column sizing", SIZING, sizing || "grow");
    size.description = "Equal widths: columns share the width equally (set widths are kept). Grow to fit: columns stretch to fill the table. Fit to content: columns fit their content; blank space stays on the right.";
    const freeze = num("frozen", "Frozen columns", frozen, 0, 5);
    freeze.description = "Keep the first N visible columns in place while scrolling sideways (also frozen in the Excel export).";
    card.slices = [size, freeze];
    return card;
}
