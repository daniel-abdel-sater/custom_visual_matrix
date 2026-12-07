/* DataView (table mapping) → columns + rows + colours. Pure: the visual passes plain objects in.

   Per-column fx on the TABLE mapping (generic-pbi-table-fx-per-slot protocol):
   - capabilities declares slot properties columnFormat.c{k}_font / c{k}_bg / c{k}_accent, each a fill with a
     `rule` block (inputRole "values"). k = the column's position in the Columns well.
   - when an author sets an fx rule on a slot, Power BI adds an extra column to table.columns whose
     `relatedObjects.columnFormat` names that slot property; the evaluated colour is in rows[i][thatColumn].
   - those extra columns are colour carriers only: they never show as table columns. */

import { ColorRole } from "./themes";
import { Align, CellModel, ColumnModel, ColumnType, DisplayAs, RowModel, TotalKind, ValueKind } from "./types";
import {
    BLANK, defaultStatusRole, deltaText, DEFAULT_STATUS_ORDER, formatDateDefault, IconName, ICONS, ICON_ROLE,
    isUrl, parseIconMap, parseValueColors, toDate, toNumber, trueMinus, urlLabel
} from "./format";

/** Minimal shape of DataViewMetadataColumn that we use. */
export interface SourceColumn {
    displayName: string;
    queryName?: string;
    index?: number;
    roles?: Record<string, boolean>;
    format?: string;
    type?: {
        numeric?: boolean; integer?: boolean; dateTime?: boolean; text?: boolean; bool?: boolean;
        misc?: { webUrl?: boolean; imageUrl?: boolean };
    };
    objects?: any;
    /** Present on the extra fx-output columns Power BI adds for slot rules (not in the API typings). */
    relatedObjects?: any;
}

export interface BuildInput<Id> {
    columns: SourceColumn[];
    rows: unknown[][];
    /** dataView.metadata.objects (slot constants live in columnFormat.c{k}_*). */
    visualObjects?: any;
    /** Returns a formatter for a column's numbers (format string + locale). */
    numberFormatter: (format: string | undefined) => (v: number) => string;
    /** Date formatter for a column with a format string. */
    dateFormatter: (format: string) => (v: Date) => string;
    makeId?: (rowIndex: number) => Id;
}

export interface FxColumnInfo {
    index: number;                   // position in table.columns
    displayName: string;
    queryName?: string;
    props: string[];                 // relatedObjects.columnFormat keys (e.g. c2_bg)
    roles: string[];
}

export interface BuiltModel<Id> {
    columns: ColumnModel[];          // VISIBLE "values" columns, in field-well order
    allColumns: ColumnModel[];       // every "values" column incl. hidden ones (format pane, weights)
    tooltipColumns: number[];        // indices of "tooltips" role columns in the table
    rows: RowModel<Id>[];
    fxColumns: FxColumnInfo[];       // extra fx-output columns found (diagnostics)
}

export const FX_SLOTS = 30;
export type SlotKind = "font" | "bg" | "accent";
export const SLOT_KINDS: SlotKind[] = ["font", "bg", "accent"];
export function slotProp(slot: number, kind: SlotKind): string { return `c${slot}_${kind}`; }
const SLOT_RE = /^c(\d+)_(font|bg|accent)$/;

/** Power BI can send null entries in table.columns (seen with inactive projections + a sort on a measure).
 *  Drop them and their cells so every column index downstream points at a real column. */
export function dropNullColumns<T extends { columns: unknown[]; rows?: unknown[][] }>(t: T | undefined): T | undefined {
    if (!t || t.columns.every(c => c != null)) return t;
    const keep = t.columns.map((c, i) => c != null ? i : -1).filter(i => i >= 0);
    const rows = t.rows?.map(r => Object.assign(keep.map(i => r[i]), { objects: (r as { objects?: unknown }).objects }));
    return { ...t, columns: keep.map(i => t.columns[i]), rows };
}

/** Hex from a rule output cell: "#RRGGBB" string, or a fill object. */
export function fxValue(v: unknown): string | undefined {
    if (typeof v === "string") { const t = v.trim(); return t ? t : undefined; }
    return fillColor(v);
}

export const COLUMN_OBJECT = "columnFormat";

const TYPES: ColumnType[] = ["text", "link", "number", "percent", "date", "status", "delta", "icon", "url"];
const DISPLAYS: DisplayAs[] = ["none", "pill", "bar"];
const TOTALS: TotalKind[] = ["none", "sum", "avg", "wavg", "min", "max", "count"];

function prop<T>(objects: any, name: string, fallback: T): T {
    const v = objects?.[COLUMN_OBJECT]?.[name];
    return v === undefined || v === null ? fallback : <T>v;
}

/** Per-column text size: 0 / blank / junk = inherit (undefined), else clamped to 8–40 px. */
export function fontSizeOf(v: unknown): number | undefined {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.max(8, Math.min(40, Math.round(n))) : undefined;
}

export function fillColor(v: any): string | undefined {
    const c = v?.solid?.color;
    return typeof c === "string" && c ? c : undefined;
}

export function autoType(c: SourceColumn, position: number): ColumnType {
    const t = c.type ?? {};
    if (t.misc?.webUrl) return "url";
    if (t.dateTime) return "date";
    if (t.numeric || t.integer) return /%/.test(c.format ?? "") ? "percent" : "number";
    if (/status/i.test(c.displayName)) return "status";
    return position === 0 ? "link" : "text";
}

function kindOf(type: ColumnType): ValueKind {
    if (type === "number" || type === "percent" || type === "delta") return "number";
    if (type === "date") return "date";
    return "text";
}

function defaultAlign(type: ColumnType): Align {
    // Every column is left-aligned by default (user decision, Nov 2026); override per column in Format › Columns.
    void type;
    return "left";
}

/**
 * position = place in the Columns well (drives the colour slot, so hiding a column never shifts colours);
 * visiblePosition = place among the visible columns (the first VISIBLE column is the auto ID link).
 */
export function readColumn(c: SourceColumn, index: number, position: number, visualObjects?: any, visiblePosition = position): ColumnModel {
    const o = c.objects;
    const firstAuto = autoType(c, visiblePosition);
    const linkOff = visiblePosition === 0 && prop<boolean>(o, "styleAsLink", true) === false;
    let type = <ColumnType>prop(o, "columnType", "auto");
    if (!TYPES.includes(type)) type = firstAuto === "link" && linkOff ? "text" : firstAuto;
    const kind = kindOf(type);

    let display = <DisplayAs>prop(o, "displayAs", "auto");
    if (<string>display === "background") display = "none";   // retired: use Background colour
    if (!DISPLAYS.includes(display)) display = type === "status" ? "pill" : "none";
    if (display === "bar" && kind !== "number") display = "none";
    if (type === "delta" || type === "icon" || type === "url" || type === "link") display = "none";

    let align = <Align>prop(o, "alignment", "auto");
    if (align !== "left" && align !== "center" && align !== "right") align = defaultAlign(type);

    let total = <TotalKind>prop(o, "total", "auto");
    if (!TOTALS.includes(total)) total = type === "number" ? "sum" : type === "percent" ? "avg" : "none";
    if (kind !== "number" && total !== "count") total = "none";

    const vc = parseValueColors(String(prop(o, "valueColors", "")));
    const valueOrder = vc.order.length ? vc.order : (type === "status" ? DEFAULT_STATUS_ORDER : []);
    const slot = position < FX_SLOTS ? position : -1;
    const constOf = (kind: SlotKind): string | undefined => slot < 0 ? undefined : fillColor(visualObjects?.[COLUMN_OBJECT]?.[slotProp(slot, kind)]);

    return {
        key: c.queryName ?? c.displayName,
        index,
        name: c.displayName,
        type,
        kind,
        display,
        align,
        wrap: !!prop(o, "wrap", false),
        width: Math.max(0, Number(prop(o, "width", 0)) || 0),
        barMax: Math.max(0, Number(prop(o, "barMax", 0)) || 0),
        total,
        weightBy: String(prop(o, "weightBy", "")),
        visible: prop<boolean>(o, "show", true) !== false,
        group: String(prop(o, "headerGroup", "")).trim(),
        headerBg: fillColor(prop(o, "headerBg", undefined)),
        headerFont: fillColor(prop(o, "headerFont", undefined)),
        headerFontSize: fontSizeOf(prop(o, "headerFontSize", 0)),
        valueFontSize: fontSizeOf(prop(o, "valueFontSize", 0)),
        linkUrl: String(prop(o, "linkUrl", "")).trim(),
        deltaSuffix: String(prop(o, "deltaSuffix", "")),
        iconMap: parseIconMap(String(prop(o, "iconMap", ""))),
        iconName: iconNameOf(prop(o, "iconName", "warning")),
        valueColors: vc.map,
        valueOrder,
        slot,
        constFont: constOf("font"),
        constBg: constOf("bg"),
        constAccent: constOf("accent"),
        fx: { font: -1, bg: -1, accent: -1 },
        isPercent: type === "percent" || /%/.test(c.format ?? "")
    };
}

/** Icon flag: the chosen icon, or warning when the saved value isn't a known icon. */
function iconNameOf(v: unknown): IconName {
    const s = String(v ?? "").trim().toLowerCase();
    return (ICONS as readonly string[]).includes(s) ? <IconName>s : "warning";
}

/** Icon flag (v1.10): any value marks the row, except boolean false. Blank values never reach this check. */
function isFlagged(v: unknown): boolean {
    return v !== false;
}

function isBlank(v: unknown): boolean {
    return v === null || v === undefined || (typeof v === "string" && v.trim() === "");
}

/**
 * Column setup only (no per-row work): column models, tooltip columns, fx-output columns, weights, slots.
 * Used by buildModel, and on its own when the rows are unchanged (display-only setting changes).
 */
export function buildColumns<Id>(input: BuildInput<Id>): { columns: ColumnModel[]; tooltipColumns: number[]; fxColumns: FxColumnInfo[] } {
    const columns: ColumnModel[] = [];
    const tooltipColumns: number[] = [];
    const fxColumns: FxColumnInfo[] = [];
    const slotFx = new Map<string, number>();          // "c2_bg" → table column index
    let visibleCount = 0;
    input.columns.forEach((c, i) => {
        const related = c.relatedObjects?.[COLUMN_OBJECT];
        if (related && typeof related === "object") {
            const keys = Object.keys(related);
            fxColumns.push({ index: i, displayName: c.displayName, queryName: c.queryName, props: keys, roles: Object.keys(c.roles ?? {}) });
            for (const k of keys) if (SLOT_RE.test(k)) slotFx.set(k, i);
            // A rule input can be a field the author put in Columns / Tooltips (e.g. a Rules rule "based on"
            // the column itself). Power BI then tags THAT column; it must stay visible. Only role-less
            // columns are pure colour carriers.
            if (!c.roles?.["values"] && !c.roles?.["tooltips"]) return;
        }
        if (!c.roles?.["values"]) {
            if (c.roles?.["tooltips"]) tooltipColumns.push(i);
            return;                                     // e.g. the Total rows measure: never a table column
        } else {
            const shown = prop<boolean>(c.objects, "show", true) !== false;
            columns.push(readColumn(c, i, columns.length, input.visualObjects, shown ? visibleCount : -1));
            if (shown) visibleCount++;
        }
    });
    for (const col of columns) {
        if (col.weightBy) col.weightCol = columns.find(w => w.key === col.weightBy);
    }
    for (const col of columns) {
        if (col.slot < 0) continue;
        for (const kind of SLOT_KINDS) col.fx[kind] = slotFx.get(slotProp(col.slot, kind)) ?? -1;
    }
    return { columns, tooltipColumns, fxColumns };
}

export function buildModel<Id>(input: BuildInput<Id>): BuiltModel<Id> {
    const { columns, tooltipColumns, fxColumns } = buildColumns(input);

    const fmts = input.columns.map((c, i) => {
        const col = columns.find(x => x.index === i);
        const type = col?.type ?? (c.type?.dateTime ? "date" : c.type?.numeric ? "number" : "text");
        if (type === "date") {
            const f = c.format && !/^general/i.test(c.format) ? input.dateFormatter(c.format) : formatDateDefault;
            return (v: unknown): string => { const d = toDate(v); return d ? f(d) : String(v ?? ""); };
        }
        if (type === "number" || type === "percent" || type === "delta") {
            const f = input.numberFormatter(c.format);
            return (v: unknown): string => { const n = toNumber(v); return n === null ? String(v ?? "") : trueMinus(f(n)); };
        }
        if (c.type?.numeric) {
            const f = input.numberFormatter(c.format);
            return (v: unknown): string => { const n = toNumber(v); return n === null ? String(v ?? "") : trueMinus(f(n)); };
        }
        if (c.type?.dateTime) {
            return (v: unknown): string => { const d = toDate(v); return d ? formatDateDefault(d) : String(v ?? ""); };
        }
        return (v: unknown): string => String(v ?? "");
    });
    const deltaAbs = input.columns.map(c => input.numberFormatter(c.format));

    // Per-column lookups and a formatted-text cache (repeated values are common: statuses, dates, counts).
    const colAt: Array<ColumnModel | undefined> = input.columns.map((_c, i) => columns.find(x => x.index === i));
    const caches: Array<Map<unknown, string>> = input.columns.map(() => new Map());
    const CACHE_MAX = 50000;
    const cached = (i: number, key: unknown, make: () => string): string => {
        const m = caches[i];
        let t = m.get(key);
        if (t === undefined) {
            t = make();
            if (m.size < CACHE_MAX) m.set(key, t);
        }
        return t;
    };
    const ncol = input.columns.length;
    const hasMap = colAt.map(c => !!c && Object.keys(c.valueColors).length > 0);
    const statusCaches = colAt.map(() => new Map<string, ColorRole>());
    const rows: RowModel<Id>[] = new Array(input.rows.length);
    for (let r = 0; r < input.rows.length; r++) {
        const raw = input.rows[r];
        const cells: CellModel[] = new Array(ncol);
        for (let i = 0; i < ncol; i++) {
            const v = raw[i];
            const col = colAt[i];
            const blank = isBlank(v);
            const cell: CellModel = { raw: v, num: null, text: "", lower: "", blank };
            if (!blank) {
                const type = col?.type ?? "text";
                if (type === "date") {
                    const d = toDate(v);
                    const t = d ? d.getTime() : null;
                    cell.num = t;
                    cell.text = cached(i, t ?? v, () => fmts[i](d ?? v));
                } else if (type === "delta") {
                    const n = toNumber(v);
                    cell.num = n;
                    cell.text = n === null ? String(v) : cached(i, n, () => deltaText(n, deltaAbs[i](Math.abs(n)), col?.deltaSuffix ?? ""));
                } else if (type === "number" || type === "percent") {
                    const n = toNumber(v);
                    cell.num = n;
                    cell.text = cached(i, n ?? v, () => fmts[i](v));
                } else if (type === "url") {
                    const sv = String(v);
                    cell.text = cached(i, sv, () => isUrl(sv) ? urlLabel(sv) : sv);
                } else if (type === "icon") {
                    // Any value shows the column's chosen icon (blank → nothing). A legacy text mapping (v1.7) still wins
                    // for values it names, e.g. "hold" → hold.
                    const mapped = <IconName | undefined>col?.iconMap[String(v).trim().toLowerCase()];
                    const icon = mapped ?? (isFlagged(v) ? <IconName>col?.iconName : undefined);
                    if (icon) cell.text = icon; else cell.blank = true;
                } else {
                    cell.text = typeof v === "string" ? v : cached(i, v, () => fmts[i](v));
                }
                cell.lower = cell.text.toLowerCase();
            }
            if (col) { applyRole(cell, col, hasMap[i], statusCaches[i]); applySlotColors(cell, col, raw); }
            cells[i] = cell;
        }
        rows[r] = { index: r, cells, id: input.makeId?.(r) };
    }

    return { columns: columns.filter(c => c.visible), allColumns: columns, tooltipColumns, rows, fxColumns };
}

/** Slot colours: fx rule output for this row → the slot's constant picker → none (renderer defaults). */
function applySlotColors(cell: CellModel, col: ColumnModel, raw: unknown[]): void {
    const f = col.fx;
    const font = f.font >= 0 ? fxValue(raw[f.font]) : undefined;
    const bg = f.bg >= 0 ? fxValue(raw[f.bg]) : undefined;
    const accent = f.accent >= 0 ? fxValue(raw[f.accent]) : undefined;
    if (font ?? col.constFont) cell.font = font ?? col.constFont;
    if (bg ?? col.constBg) cell.bg = bg ?? col.constBg;
    if (accent ?? col.constAccent) cell.accent = accent ?? col.constAccent;
}

/** Status-like role: value mapping (fallback, no DAX) → type defaults. Slot colours override it in the renderer. */
function applyRole(cell: CellModel, col: ColumnModel, hasMap: boolean, statusCache: Map<string, ColorRole>): void {
    if (cell.blank) return;
    if (hasMap) {
        const mapped = col.valueColors[cell.lower];
        if (mapped) { cell.role = mapped; return; }
    }
    switch (col.type) {
        case "status": {
            let r = statusCache.get(cell.lower);
            if (r === undefined) { r = defaultStatusRole(cell.text) ?? "neutral"; statusCache.set(cell.lower, r); }
            cell.role = r;
            return;
        }
        case "delta":
            if (cell.num !== null && cell.num !== 0) cell.role = cell.num > 0 ? "positive" : "negative";
            return;
        case "icon": {
            const r = ICON_ROLE[<IconName>cell.text];
            if (r) cell.role = r;
            return;
        }
        default:
            if (col.display === "bar") cell.role = "primary";
    }
}

export { BLANK };
