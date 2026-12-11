import type { ParsedData } from "./types";

// Excel / PDF export: snapshot the matrix AS RENDERED (the grid's DOM is the single source of
// truth for every format-pane / toolbar setting) into a table of cells with spans, colours and
// screen sizes. xlsx.ts and pdfExport.ts turn the table into the file.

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
  align?: "left" | "center" | "right";
  /** Row-max outline colour. */
  outline?: string;
  /** Outlier corner triangle colour (PDF only). */
  marker?: string;
  /** "New" dot colour (PDF only). */
  dot?: string;
}

/** The export table: cell rows plus the screen sizes (px at 100 %) of columns and rows. */
export interface ExportTable {
  rows: XCell[][];
  colWidthsPx?: (number | undefined)[];
  rowHeightsPx?: (number | undefined)[];
}

export type SnapValue = {
  text: string; bg?: string; color?: string; empty?: boolean;
  fontPx?: number; outline?: string; marker?: string; dot?: string;
};
export type LabelStyle = { color?: string; bg?: string; fontPx?: number };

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
  valueHeaders?: LabelStyle & { wrap: boolean };
  /** Defaults: labels shown, header on top. */
  showRowLabels?: boolean;
  showColLabels?: boolean;
  headerAtBottom?: boolean;
  rowLabelStyle?: LabelStyle;
  colLabelStyle?: LabelStyle;
  /** Screen widths in px at 100 %: row-label column, each value slot, totals column. */
  widthsPx?: { label?: number; slots: (number | undefined)[]; total?: number };
  rowHeightPx?: number;
  /** Screen heights of the column-label row and the value-header row. */
  colHeaderHeightPx?: number;
  valueHeaderHeightPx?: number;
}

/** Pure layout, in screen order: header rows (top or bottom), body rows, totals row. */
export function buildSpec(g: GridSnapshot): ExportTable {
  const m = Math.max(1, g.measureNames.length);
  const vh = m > 1 ? g.valueHeaders : undefined;
  const lab = g.showRowLabels !== false;
  const rl = g.rowLabelStyle ?? {}, cl = g.colLabelStyle ?? {};

  // Header rows: column labels and value headers, value headers on the grid side.
  const colLine: XCell[] | null = g.showColLabels === false ? null
    : g.cols.map(c => ({ text: c.label.toUpperCase(), colspan: m, bold: true, asText: true, align: "center", ...cl }));
  const vhLine: XCell[] | null = !vh ? null : g.cols.flatMap(() => g.measureNames.map(n =>
    ({ text: n, bold: true, asText: true, align: "center" as const, color: vh.color, bg: vh.bg, fontPx: vh.fontPx, wrap: vh.wrap })));
  const order = g.headerAtBottom ? [vhLine, colLine] : [colLine, vhLine];
  const orderH = g.headerAtBottom ? [g.valueHeaderHeightPx, g.colHeaderHeightPx] : [g.colHeaderHeightPx, g.valueHeaderHeightPx];
  const headerH = orderH.filter((_, i) => !!order[i]);
  const header = order.filter((l): l is XCell[] => !!l);
  if (header.length) {
    if (lab) header[0].unshift({ text: g.rowHeader, rowspan: header.length, bold: true, asText: true, align: "left" });
    if (g.totals) header[0].push({ text: "Total", rowspan: header.length, bold: true, align: "center" });
  }

  const body: XCell[][] = g.rows.map((r, ri) => {
    const line: XCell[] = lab ? [{ text: r.label, bold: true, asText: true, align: "right", ...rl }] : [];
    for (const c of g.cols) {
      const vals = g.cellAt(r.key, c.key);
      for (let i = 0; i < m; i++) {
        const v = vals?.[i];
        line.push(v && !v.empty
          ? { text: v.text, bg: v.bg, color: v.color, asText: g.measureIsText[i], bold: true, align: "center",
              fontPx: v.fontPx, outline: v.outline, marker: v.marker, dot: v.dot }
          : { text: "", empty: true });
      }
    }
    if (g.totals) line.push({ text: g.totals.rows[ri] ?? "", bold: true, align: "center" });
    return line;
  });
  if (g.totals) {
    body.push([
      ...(lab ? [{ text: "Total", bold: true, align: "right" as const }] : []),
      ...g.totals.cols.map(t => ({ text: t, colspan: m, bold: true, align: "center" as const })),
      { text: g.totals.grand, bold: true, align: "center" },
    ]);
  }

  const rows = g.headerAtBottom ? [...body, ...header] : [...header, ...body];
  const heights = g.headerAtBottom ? [...body.map(() => g.rowHeightPx), ...headerH] : [...headerH, ...body.map(() => g.rowHeightPx)];
  const w = g.widthsPx;
  return {
    rows,
    colWidthsPx: w ? [...(lab ? [w.label] : []), ...g.cols.flatMap(() => g.measureNames.map((_, i) => w.slots[i])), ...(g.totals ? [w.total] : [])] : undefined,
    rowHeightsPx: heights.some(h => h) ? heights : undefined,
  };
}

/** Reads the grid exactly as rendered: order (sort, pivot), visible labels and header position,
 *  colours, visible values (density / Cell value toggle), markers, typography and sizes. */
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

  const css = getComputedStyle(gridRoot);
  const v = (name: string) => css.getPropertyValue(name).trim() || undefined;
  const px = (name: string) => parseFloat(v(name) ?? "") || undefined;
  const sc = px("--hm-scale") ?? 1;

  const measureNames = data.valueFieldNames.length ? data.valueFieldNames : [data.valuesFieldName];
  const last = measureNames.length - 1;
  const cellAt = (r: string, c: string): SnapValue[] | null => {
    const el = elByRC.get(r + SEP + c);
    const cell = el && data.cellByKey.get(el.dataset.key!);
    if (!el || !cell || el.classList.contains("empty")) return null;
    const subs = el.querySelectorAll<HTMLElement>(".hm-subbox");
    const stackVals = el.querySelectorAll<HTMLElement>(".hm-cell-stack .hm-v");
    const outline = el.classList.contains("row-max") ? v("--hm-row-max-color") : undefined;
    const mk = el.querySelector<HTMLElement>(".hm-marker");
    const dot = el.querySelector<HTMLElement>(".hm-new-dot");
    return measureNames.map((_, i) => {
      const paint = subs[i] ?? el;
      if (paint.classList.contains("hm-subbox-empty")) return { text: "", empty: true };
      // A value hidden on screen (Cell value off, density) exports blank too.
      const shown = subs[i] ? subs[i].querySelector<HTMLElement>(".hm-v") : stackVals[i];
      return {
        text: shown ? cell.formatted?.[i] ?? String(cell.values?.[i] ?? cell.value ?? "") : "",
        bg: paintColor(paint.style.backgroundColor),
        color: paintColor(paint.style.color),
        fontPx: Number(shown?.dataset.fs) || undefined,
        outline,
        marker: i === last && mk ? paintColor(getComputedStyle(mk).borderTopColor) : undefined,
        dot: i === last && dot ? paintColor(getComputedStyle(dot).backgroundColor) : undefined,
      };
    });
  };

  // Value headers: exported only when the grid draws them; styling from the same CSS vars.
  const vhRow = gridRoot.querySelector<HTMLElement>(".hm-value-header");
  const valueHeaders = vhRow ? {
    color: v("--hm-vh-fg") ?? v("--hm-col-label-fg"),
    bg: paintColor(v("--hm-vh-bg") ?? v("--hm-col-label-bg")),
    fontPx: px("--hm-vh-fs"),
    wrap: !vhRow.classList.contains("nowrap"),
  } : undefined;

  const chips = (sel: string) => Array.from(gridRoot.querySelectorAll<HTMLElement>(sel)).map(e => e.textContent ?? "");
  const totalRow = gridRoot.querySelector(".hm-col-total-row");
  const totals = totalRow ? {
    rows: chips(".hm-data-row .hm-total-chip"),
    cols: chips(".hm-col-total-row .hm-total-chip.col"),
    grand: totalRow.querySelector(".hm-total-chip.grand")?.textContent ?? "",
  } : undefined;

  // Screen sizes (layout px, divided by the body scale so they read as at 100 %).
  const w = (el: Element | null | undefined) => el ? (el as HTMLElement).offsetWidth / sc || undefined : undefined;
  const h = (el: Element | null | undefined) => el ? (el as HTMLElement).offsetHeight / sc || undefined : undefined;
  const split = gridRoot.querySelector<HTMLElement>(".hm-cell.multi-split");
  const anyCell = gridRoot.querySelector<HTMLElement>(".hm-data-row .hm-cell");
  const slotW = split
    ? Array.from(split.querySelectorAll(".hm-subbox")).map(s => w(s))
    : measureNames.map(() => { const cw = w(anyCell); return cw ? cw / measureNames.length : undefined; });

  return {
    rowHeader: pivot ? data.colFieldName : data.rowFieldName,
    rows, cols, measureNames,
    measureIsText: measureNames.map((_, i) => data.valueTypes[i] === "text"),
    cellAt, totals, valueHeaders,
    showRowLabels: !!gridRoot.querySelector(".hm-rowlbl .hm-row-label"),
    showColLabels: !!gridRoot.querySelector(".hm-col-header"),
    headerAtBottom: !!gridRoot.querySelector(".hm-colhdr.col-hdr-bottom"),
    rowLabelStyle: { color: v("--hm-row-label-fg"), bg: paintColor(v("--hm-row-label-bg")), fontPx: px("--hm-row-label-fs") },
    colLabelStyle: { color: v("--hm-col-label-fg"), bg: paintColor(v("--hm-col-label-bg")), fontPx: px("--hm-col-label-fs") },
    widthsPx: { label: w(gridRoot.querySelector(".hm-rowlbl .hm-row-label")), slots: slotW, total: w(gridRoot.querySelector(".hm-data-row .hm-total-chip")) },
    rowHeightPx: anyCell ? anyCell.offsetHeight / sc || undefined : undefined,
    colHeaderHeightPx: h(gridRoot.querySelector(".hm-col-header")),
    valueHeaderHeightPx: h(vhRow),
  };
}

/** A painted colour, or undefined when there is none (unset, transparent, alpha 0). */
export function paintColor(css: string | undefined): string | undefined {
  const s = (css || "").trim();
  if (!s || s === "transparent" || /^rgba\(.*,\s*0(\.0+)?\)$/.test(s)) return undefined;
  return s;
}

/** The snapshot narrowed to some display columns (screen order kept, totals aligned). */
export function pickColumns(g: GridSnapshot, keys: Set<string>): GridSnapshot {
  const idx = g.cols.map((c, i) => keys.has(c.key) ? i : -1).filter(i => i >= 0);
  return {
    ...g,
    cols: idx.map(i => g.cols[i]),
    totals: g.totals && { ...g.totals, cols: idx.map(i => g.totals!.cols[i] ?? "") },
  };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** HTML table for the clipboard: Excel / Word / Outlook keep the spans, fills, fonts, borders. */
export function specToHtml(t: ExportTable): string {
  const cols = (t.colWidthsPx ?? []).map(w => w ? `<col width="${Math.round(w)}">` : "<col>").join("");
  const rows = t.rows.map((line, r) => {
    const h = t.rowHeightsPx?.[r];
    const cells = line.map(c => {
      const st: string[] = [];
      if (c.empty) st.push("border:none");
      else st.push(c.outline ? `border:2px solid ${c.outline}` : "border:1px solid #d0d7de");
      if (c.bg) st.push(`background:${c.bg}`);
      st.push(`color:${c.color ?? "#1f2328"}`);
      if (c.bold) st.push("font-weight:600");
      if (c.fontPx) st.push(`font-size:${Math.round(c.fontPx * 0.75 * 2) / 2}pt`);
      st.push(`text-align:${c.align ?? (c.bold ? "center" : "right")}`);
      st.push("vertical-align:middle", c.wrap ? "white-space:normal" : "white-space:nowrap");
      if (c.asText) st.push("mso-number-format:'\\@'");
      const span = (c.colspan && c.colspan > 1 ? ` colspan="${c.colspan}"` : "") + (c.rowspan && c.rowspan > 1 ? ` rowspan="${c.rowspan}"` : "");
      return `<td${span} style="${st.join(";")}">${esc(c.text)}</td>`;
    }).join("");
    return `<tr${h ? ` style="height:${Math.round(h)}px"` : ""}>${cells}</tr>`;
  }).join("");
  return `<table style="border-collapse:collapse;font-family:'Segoe UI',Arial,sans-serif;font-size:11pt">${cols}${rows}</table>`;
}

/** Plain-text fallback: tab-separated, merged cells repeated as blanks so columns line up. */
export function specToTsv(t: ExportTable): string {
  const grid: string[][] = [];
  t.rows.forEach((line, r) => {
    grid[r] ??= [];
    let c = 0;
    for (const cell of line) {
      while (grid[r][c] !== undefined) c++;
      for (let dr = 0; dr < (cell.rowspan ?? 1); dr++)
        for (let dc = 0; dc < (cell.colspan ?? 1); dc++) {
          (grid[r + dr] ??= [])[c + dc] = dr === 0 && dc === 0 ? cell.text.replace(/[\t\r\n]+/g, " ") : "";
        }
      c += cell.colspan ?? 1;
    }
  });
  return grid.map(l => Array.from(l, v => v ?? "").join("\t")).join("\r\n");
}
