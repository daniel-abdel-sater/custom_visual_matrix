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

export interface Cell {
  rowKey: string;
  colKey: string;
  rowLabel: string;
  colLabel: string;
  value: number;
  cellText?: string;
  severity?: string;
  alertReason?: string;
  isNew?: boolean;
  outlierFlag?: string;
  priorValue?: number;
  colorOverride?: string;
  animStyle?: AnimName | string;
  animSpeed?: number;
  tooltipItems?: { displayName: string; value: string }[];
  selectionId: ISelectionId;
  searchable: string;
  highlighted?: boolean;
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
  rowFieldName: string;
  colFieldName: string;
  min: number; max: number; mean: number;
  p10: number; p90: number;
  hasHighlights: boolean;
}

export interface MappedFields {
  rowCategory: boolean;
  colCategory: boolean;
  values: boolean;
  cellText: boolean;
  severity: boolean;
  alertReason: boolean;
  isNew: boolean;
  outlierFlag: boolean;
  priorValue: boolean;
  colorOverride: boolean;
  animStyle: boolean;
  animSpeed: boolean;
  searchFields: boolean;
  tooltips: boolean;
}
