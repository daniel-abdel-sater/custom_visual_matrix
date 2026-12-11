import powerbi from "powerbi-visuals-api";
import ISelectionId = powerbi.visuals.ISelectionId;

export type AnimName =
  | "none" | "blink" | "pulse" | "bounce" | "shake"
  | "spin" | "breathe" | "colorshift" | "wobble"
  | "siren" | "radar" | "ripple" | "strobe" | "heartbeat"
  | "flicker" | "scanner" | "stripes" | "corner"
  | "alertCrit" | "alertWarn";

export const ANIM_NAMES: AnimName[] = [
  "none", "blink", "pulse", "bounce", "shake", "spin", "breathe", "colorshift", "wobble",
  "siren", "radar", "ripple", "strobe", "heartbeat", "flicker", "scanner", "stripes", "corner",
  "alertCrit", "alertWarn"
];

/** Canonical (internal code) \u2192 human label used in the format-pane dropdown. The
 *  normalizer accepts either form in DAX-bound animStyle fields so end users can
 *  write the label they see in the dropdown ("Pulse + beacon") instead of having
 *  to remember the internal code ("alertCrit"). */
export const ANIM_LABELS: Record<AnimName, string> = {
  none:       "None",
  blink:      "Blink",
  pulse:      "Pulse",
  bounce:     "Bounce",
  shake:      "Shake",
  spin:       "Spin",
  breathe:    "Breathe",
  colorshift: "Color shift",
  wobble:     "Wobble",
  siren:      "Siren",
  radar:      "Radar sweep",
  ripple:     "Ripple",
  strobe:     "Strobe",
  heartbeat:  "Heartbeat",
  flicker:    "Flicker",
  scanner:    "Scanner",
  stripes:    "Warning stripes",
  corner:     "Corner chase",
  alertCrit:  "Pulse + beacon",
  alertWarn:  "Amber Pulse"
};

/** Semantic type of a bound Values-role measure. Drives which color-scale options are
 *  offered in the format pane and how the sub-box renders. */
export type ValueType = "number" | "text" | "date";

export interface Cell {
  rowKey: string;
  colKey: string;
  rowLabel: string;
  colLabel: string;
  /** Primary numeric value \u2014 set to the raw number of the first numeric measure; 0
   *  when no numeric measure is bound. Drives compare delta, outlier detection, and
   *  other legacy numeric-only paths. */
  value: number;
  hasValue?: boolean;
  /** All bound Values-role measures at this (row,col), in bind order. Each entry can be
   *  number, string, Date, or null depending on the measure's detected type. */
  values?: (number | string | Date | null)[];
  /** Per-measure "has a real data point" flags, aligned with values[]. */
  hasValues?: boolean[];
  /** Pre-formatted display string per measure (uses the column's PBI format string). */
  formatted?: string[];
  severity?: string;
  alertReason?: string;
  isNew?: boolean;
  outlierFlag?: string;
  animStyle?: AnimName | string;
  animSpeed?: number;
  tooltipItems?: { displayName: string; value: string }[];
  selectionId: ISelectionId;
  /** All dv.table row selection identities that contributed to this cell. When
   *  filterTargets is bound, one cell may span multiple rows (one per target column
   *  value combination). Passing the FULL array to `selectionManager.select` produces
   *  UNION cross-filter semantics matching all contributing identities. Used by the
   *  fallback path (filterTargets not bound \u2192 just [selectionId]). */
  selectionIds?: ISelectionId[];
  /** dv.table row indices behind selectionIds (ids are built lazily from these). */
  rowIdxs?: number[];
  /** Per-slot target column metadata + resolved VALUE at this cell. Aligned with
   *  Values slot index (filterRowTargets[k] pairs with Values[k]). Populated only
   *  when filterTargets is bound at slot k; null/undefined otherwise. Used by the
   *  applyJsonFilter cross-filter path. */
  filterRowTargets?: ({ queryName: string; table: string; column: string; value: any } | null)[];
  searchable: string;
  highlighted?: boolean;
  /** First dv.table.rows index that contributed to this cell. Used by the renderer to
   *  read per-row FX-resolved colors via readRowFxColor(dv, rowIdx, ...). */
  rowIdx?: number;
}

export interface ParsedData {
  rows: string[];
  cols: string[];
  rowLabels: Record<string, string>;
  colLabels: Record<string, string>;
  cells: Cell[];
  cellByKey: Map<string, Cell>;
  severityValues: string[];
  valuesFieldName: string;
  /** Display names of each bound Values-role measure, in bind order. */
  valueFieldNames: string[];
  /** Semantic type of each bound Values-role measure, aligned with valueFieldNames. */
  valueTypes: ValueType[];
  /** Index (in `valueTypes` / `valueFieldNames`) of the first numeric/date measure,
   *  or -1 if no numeric/date measure is bound. Feeds Binding Fields defaults. */
  primaryNumericIdx: number;
  rowFieldName: string;
  colFieldName: string;
  /** Aggregate stats across the PRIMARY numeric measure (primaryNumericIdx). Values are
   *  0 when no numeric measure is bound. */
  min: number; max: number; mean: number;
  p10: number; p90: number;
  /** Per-measure stats. For text measures, values are 0 (placeholders). Aligned with
   *  valueFieldNames / Cell.values[] indexes. */
  mins: number[]; maxes: number[]; means: number[];
  /** Per-measure 10th / 90th percentile \u2014 feeds outlier detection when the user picks
   *  a non-default outlier measure via the Binding Fields card. Text measures: 0. */
  perP10s: number[]; perP90s: number[];
  /** Column index in dv.table.columns for each bound Values-role field, in bind order.
   *  Renderer uses this to read per-row FX-resolved colors via col.objects[i][...]. */
  valueColIndex: number[];
  /** For each bound Values-role measure (aligned with valueColIndex / valueFieldNames),
   *  the synthetic FX-output column indexes in dv.table.columns. -1 when no FX rule is
   *  set on that measure's bg/text property. Renderer reads per-row FX colors via
   *  dv.table.rows[rowIdx][bgFxColIdx] / [textFxColIdx]. */
  fxColIndex: { bgIdx: number; textIdx: number }[];
  hasHighlights: boolean;
}

export interface MappedFields {
  rowCategory: boolean;
  colCategory: boolean;
  values: boolean;
  severity: boolean;
  alertReason: boolean;
  isNew: boolean;
  outlierFlag: boolean;
  animStyle: boolean;
  animSpeed: boolean;
  tooltips: boolean;
  filterTargets: boolean;
}
