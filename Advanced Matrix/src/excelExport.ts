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
}

export interface GridSnapshot {
  rowHeader: string;
  rows: { key: string; label: string }[];
  cols: { key: string; label: string }[];
  measureNames: string[];
  measureIsText: boolean[];
  /** Per display (row, col): one entry per measure, or null for an empty cell. */
  cellAt: (rowKey: string, colKey: string) => { text: string; bg?: string; color?: string }[] | null;
  /** Present only when the grid shows totals. */
  totals?: { rows: string[]; cols: string[]; grand: string };
}

/** Pure layout: header row(s) + body rows, merging each column header across its measures. */
export function buildSpec(g: GridSnapshot): XCell[][] {
  const m = Math.max(1, g.measureNames.length);
  const multi = m > 1;
  const hdrSpan = multi ? 2 : 1;
  const out: XCell[][] = [];

  const top: XCell[] = [{ text: g.rowHeader, rowspan: hdrSpan, bold: true, asText: true }];
  for (const c of g.cols) top.push({ text: c.label, colspan: m, bold: true, asText: true });
  if (g.totals) top.push({ text: "Total", rowspan: hdrSpan, bold: true });
  out.push(top);
  if (multi) out.push(g.cols.flatMap(() => g.measureNames.map(n => ({ text: n, bold: true, asText: true }))));

  g.rows.forEach((r, ri) => {
    const line: XCell[] = [{ text: r.label, bold: true, asText: true }];
    for (const c of g.cols) {
      const vals = g.cellAt(r.key, c.key);
      for (let i = 0; i < m; i++) {
        const v = vals?.[i];
        line.push(v ? { text: v.text, bg: v.bg, color: v.color, asText: g.measureIsText[i] } : { text: "" });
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
  const cellAt = (r: string, c: string) => {
    const el = elByRC.get(r + SEP + c);
    const cell = el && data.cellByKey.get(el.dataset.key!);
    if (!el || !cell) return null;
    const subs = el.querySelectorAll<HTMLElement>(".hm-subbox");
    return measureNames.map((_, i) => {
      const paint = subs[i] ?? el;
      return {
        text: cell.formatted?.[i] ?? String(cell.values?.[i] ?? cell.value ?? ""),
        bg: paint.style.backgroundColor || undefined,
        color: paint.style.color || undefined,
      };
    });
  };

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
    cellAt, totals,
  };
}

