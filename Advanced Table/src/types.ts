/* Shared types for the pure modules (no powerbi imports here, so tests run in plain Node). */

import { ColorRole } from "./themes";

export type ColumnType = "text" | "link" | "number" | "percent" | "date" | "status" | "delta" | "icon" | "url";
export type DisplayAs = "none" | "pill" | "bar";
export type Align = "left" | "center" | "right";
export type TotalKind = "none" | "sum" | "avg" | "wavg" | "min" | "max" | "count";
export type SearchKind = "contains" | "notContains" | "exact" | "notEqual" | "starts" | "ends" | "notBlank" | "isEmpty";
export type NumOp = "eq" | "ne" | "lt" | "gt" | "le" | "ge" | "between";
/** How a column is searched and sorted. */
export type ValueKind = "text" | "number" | "date" | "choice";

export interface ColumnModel {
    key: string;            // queryName
    index: number;          // position in the table data view
    name: string;           // display name (header)
    type: ColumnType;
    kind: ValueKind;
    display: DisplayAs;
    align: Align;
    wrap: boolean;
    width: number;          // 0 = auto
    barMax: number;         // 0 = auto
    total: TotalKind;
    weightBy: string;       // key of the weight column for wavg
    /** The weight column (may be hidden), resolved at build time. */
    weightCol?: ColumnModel;
    /** Format › Columns › Show column. Hidden columns still shape the rows (e.g. a unique key) but are never drawn. */
    visible: boolean;
    /** Format › Columns › Header group: adjacent columns with the same text share a band above their headers. */
    group: string;
    /** Format › Columns › Link URL: template with {value} and {Other column} placeholders ("" = no link). */
    linkUrl: string;
    deltaSuffix: string;
    iconMap: Record<string, string>;
    /** Icon shown where the value is 1 (Icon flag columns). */
    iconName: string;
    valueColors: Record<string, ColorRole>;
    /** Insertion order of valueColors keys (sort order for Status). */
    valueOrder: string[];
    /** Position in the Columns well = colour slot (c{slot}_font / _bg / _accent). -1 beyond the slot limit. */
    slot: number;
    /** Constant colours from the slot pickers (used when the fx rule returns nothing). */
    constFont?: string;
    constBg?: string;
    /** Per-column header colours (override Column headers). */
    headerBg?: string;
    headerFont?: string;
    /** Per-column text sizes in px (undefined = the unified Column headers / Rows size). */
    headerFontSize?: number;
    valueFontSize?: number;
    constAccent?: string;
    /** Table column indexes of the fx output columns for this slot (-1 = no rule). */
    fx: { font: number; bg: number; accent: number };
    isPercent: boolean;
}

export interface CellModel {
    raw: unknown;
    num: number | null;     // numeric value (numbers, percents, deltas) or epoch ms (dates)
    text: string;           // formatted display text ("" when blank)
    lower: string;          // pre-built lower-case search text
    blank: boolean;
    /** Status-like colour role from value mapping / built-in defaults (pill dot, bar, delta, icon). */
    role?: ColorRole;
    /** Per-cell colours from the slot fx rule (or the slot constant). Hex. */
    font?: string;
    bg?: string;
    accent?: string;
}

export interface RowModel<Id = unknown> {
    index: number;
    cells: CellModel[];
    id?: Id;
}

export type DateOp = "on" | "ge" | "le" | "between" | "isEmpty" | "notBlank";

export interface ColumnFilter {
    kind: SearchKind;       // text search type
    text: string;           // typed search (text) or value (number)
    op: NumOp;              // number operator
    /** Ticked values from the dropdown checklist (display text; CHOICE_NONE = blanks). null = all. */
    values: string[] | null;
    dateOp: DateOp;
    d1: string;             // yyyy-mm-dd
    d2: string;             // yyyy-mm-dd (between)
    n1: string;             // number between: min
    n2: string;             // number between: max
}

export function emptyFilter(kind: SearchKind = "contains"): ColumnFilter {
    return { kind, text: "", op: "eq", values: null, dateOp: "on", d1: "", d2: "", n1: "", n2: "" };
}
