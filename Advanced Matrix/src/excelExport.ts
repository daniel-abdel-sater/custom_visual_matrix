import type { ParsedData } from "./types";

// Excel export: snapshot the rendered matrix as a spec (rows of cells with spans + colours).
// xlsx.ts turns the spec into the file; visual.ts downloads it through host.downloadService.

export interface XCell {
  text: string;
  colspan?: number;
  rowspan?: number;
  bg?: string;
  color?: string;
  bold?: boolean;
  /** Keep as literal text in Excel (labels like "Jan-25" would otherwise become dates). */
  asText?: boolean;
  /** An empty value slot: no fill, no border (nothing is drawn on screen either). */
  empty?: boolean;
  /** Font size in CSS px (default 11 pt in Excel, 12 px in PDF). */
  fontPx?: number;
  /** Wrap text (Excel wrap text, 2 lines). */
  wrap?: boolean;
}

export type SnapValue = { text: string; bg?: string; color?: string; empty?: boolean };

export interface GridSnapshot {
  rowHeader: string;
  rows: { key: string; label: string }[];
  cols: { key: string; label: string }[];
  measureNames: string[];
  measureIsText: boolean[];
  /** Per display (row, col): one entry per measure, or null for an empty cell. */
  cellAt: (rowKey: string, colKey: string) => SnapValue[] | null;
  /** Present only when the grid shows totals. */
  totals?: { rows: string[]; cols: string[]; grand: string };
  /** Present only when the grid shows value headers (setting on, Split, 2+ values). */
  valueHeaders?: { color?: string; bg?: string; fontPx?: number; wrap: boolean };
}

/** Pure layout: header row(s) + body rows, merging each column header across its measures. */
export function buildSpec(g: GridSnapshot): XCell[][] {
  const m = Math.max(1, g.measureNames.length);
  const vh = m > 1 ? g.valueHeaders : undefined;
  const hdrSpan = vh ? 2 : 1;
  const out: XCell[][] = [];

  const top: XCell[] = [{ text: g.rowHeader, rowspan: hdrSpan, bold: true, asText: true }];
  for (const c of g.cols) top.push({ text: c.label, colspan: m, bold: true, asText: true });
  if (g.totals) top.push({ text: "Total", rowspan: hdrSpan, bold: true });
  out.push(top);
  if (vh) out.push(g.cols.flatMap(() => g.measureNames.map(n =>
    ({ text: n, bold: true, asText: true, color: vh.color, bg: vh.bg, fontPx: vh.fontPx, wrap: vh.wrap }))));

  g.rows.forEach((r, ri) => {
    const line: XCell[] = [{ text: r.label, bold: true, asText: true }];
    for (const c of g.cols) {
      const vals = g.cellAt(r.key, c.key);
      for (let i = 0; i < m; i++) {
        const v = vals?.[i];
        line.push(v && !v.empty ? { text: v.text, bg: v.bg, color: v.color, asText: g.measureIsText[i] } : { text: "", empty: true });
      }
    }
    if (g.totals) line.push({ text: g.totals.rows[ri] ?? "", bold: true });
    out.push(line);
  });

  if (g.totals) {
    out.push([
      { text: "Total", bold: true },
      ...g.totals.cols.map(t => ({ text: t, colspan: m, bold: true })),
      { text: g.totals.grand, bold: true },
    ]);
  }
  return out;
}

/** Reads the grid exactly as rendered (sort, pivot, colours) and the full values from data
 *  (labels may be density-hidden on screen, the export still carries every value). */
export function snapshotGrid(gridRoot: HTMLElement, data: ParsedData): GridSnapshot {
  const SEP = "\u0001";
  const dataRows = Array.from(gridRoot.querySelectorAll<HTMLElement>(".hm-data-row"));
  const firstCells = dataRows.map(row => row.querySelector<HTMLElement>(".hm-cell"));
  const sample = firstCells[0];
  const pivot = !!sample && sample.dataset.key !== sample.dataset.r + SEP + sample.dataset.c;
  const rowLabels = pivot ? data.colLabels : data.rowLabels;
  const colLabels = pivot ? data.rowLabels : data.colLabels;

  const rows = firstCells.filter((c): c is HTMLElement => !!c)
    .map(c => ({ key: c.dataset.r!, label: rowLabels[c.dataset.r!] ?? c.dataset.r! }));
  const cols = sample
    ? Array.from(dataRows[0].querySelectorAll<HTMLElement>(".hm-cell"))
        .map(c => ({ key: c.dataset.c!, label: colLabels[c.dataset.c!] ?? c.dataset.c! }))
    : [];

  const elByRC = new Map<string, HTMLElement>();
  gridRoot.querySelectorAll<HTMLElement>(".hm-data-row .hm-cell").forEach(c => elByRC.set(c.dataset.r + SEP + c.dataset.c, c));

  const measureNames = data.valueFieldNames.length ? data.valueFieldNames : [data.valuesFieldName];
  const cellAt = (r: string, c: string): SnapValue[] | null => {
    const el = elByRC.get(r + SEP + c);
    const cell = el && data.cellByKey.get(el.dataset.key!);
    if (!el || !cell || el.classList.contains("empty")) return null;
    const subs = el.querySelectorAll<HTMLElement>(".hm-subbox");
    return measureNames.map((_, i) => {
      const paint = subs[i] ?? el;
      if (paint.classList.contains("hm-subbox-empty")) return { text: "", empty: true };
      return {
        text: cell.formatted?.[i] ?? String(cell.values?.[i] ?? cell.value ?? ""),
        bg: paintColor(paint.style.backgroundColor),
        color: paintColor(paint.style.color),
      };
    });
  };

  // Value headers: exported only when the grid draws them; styling from the same CSS vars.
  const vhRow = gridRoot.querySelector<HTMLElement>(".hm-value-header");
  const css = getComputedStyle(gridRoot);
  const v = (name: string) => css.getPropertyValue(name).trim() || undefined;
  const valueHeaders = vhRow ? {
    color: v("--hm-vh-fg") ?? v("--hm-col-label-fg"),
    bg: paintColor(v("--hm-vh-bg") ?? v("--hm-col-label-bg")),
    fontPx: parseFloat(v("--hm-vh-fs") ?? "") || undefined,
    wrap: !vhRow.classList.contains("nowrap"),
  } : undefined;

  const chips = (sel: string) => Array.from(gridRoot.querySelectorAll<HTMLElement>(sel)).map(e => e.textContent ?? "");
  const totalRow = gridRoot.querySelector(".hm-col-total-row");
  const totals = totalRow ? {
    rows: chips(".hm-data-row .hm-total-chip"),
    cols: chips(".hm-col-total-row .hm-total-chip.col"),
    grand: totalRow.querySelector(".hm-total-chip.grand")?.textContent ?? "",
  } : undefined;

  return {
    rowHeader: pivot ? data.colFieldName : data.rowFieldName,
    rows, cols, measureNames,
    measureIsText: measureNames.map((_, i) => data.valueTypes[i] === "text"),
    cellAt, totals, valueHeaders,
  };
}

/** A painted colour, or undefined when there is none (unset, transparent, alpha 0). */
export function paintColor(css: string | undefined): string | undefined {
  const s = (css || "").trim();
  if (!s || s === "transparent" || /^rgba\(.*,\s*0(\.0+)?\)$/.test(s)) return undefined;
  return s;
}

