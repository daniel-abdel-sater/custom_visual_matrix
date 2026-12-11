import type { XCell, ExportTable } from "./excelExport";

// PDF export: paint the same table spec the Excel export uses onto a canvas, then wrap a JPEG
// of it in a one-page PDF. No dependencies.

const FONT_PX = 12;
const ROW_H = 24;
const PAD = 8;
const MIN_COL = 40;
const MARGIN = 16;
const MAX_CANVAS_SIDE = 16000;
const MAX_CANVAS_AREA = 100e6;
const MAX_PDF_SIDE_PT = 14400;   // PDF viewers' page-size limit

interface Placed { cell: XCell; r: number; c: number; rs: number; cs: number; }

/** Assigns each spec cell its grid row/column, honouring row and column spans. */
function place(spec: XCell[][]): { placed: Placed[]; nCols: number } {
  const taken: boolean[][] = [];
  const placed: Placed[] = [];
  let nCols = 0;
  spec.forEach((line, r) => {
    let c = 0;
    for (const cell of line) {
      while (taken[r]?.[c]) c++;
      const rs = cell.rowspan ?? 1, cs = cell.colspan ?? 1;
      for (let i = r; i < r + rs; i++) for (let j = c; j < c + cs; j++) (taken[i] ??= [])[j] = true;
      placed.push({ cell, r, c, rs, cs });
      c += cs;
      nCols = Math.max(nCols, c);
    }
  });
  return { placed, nCols };
}

const font = (cell: XCell) => `${cell.bold ? "600 " : ""}${cell.fontPx ?? FONT_PX}px "Segoe UI", Arial, sans-serif`;

/** Draws the table on a white canvas: screen column widths / row heights when given, else fitted to the text. */
export function renderSpecToCanvas(table: ExportTable): { canvas: HTMLCanvasElement; width: number; height: number } {
  const spec = table.rows;
  const { placed, nCols } = place(spec);
  const fixed = (c: number) => table.colWidthsPx?.[c];
  const measure = document.createElement("canvas").getContext("2d");
  if (!measure) throw new Error("Canvas is not available");
  const textW = (cell: XCell) => { measure.font = font(cell); return measure.measureText(cell.text).width + PAD * 2; };

  const colW = Array.from({ length: nCols }, (_, c) => fixed(c) ?? MIN_COL);
  for (const p of placed) if (p.cs === 1 && !fixed(p.c)) colW[p.c] = Math.max(colW[p.c], textW(p.cell));
  for (const p of placed) {
    if (p.cs === 1 || fixed(p.c)) continue;
    const span = colW.slice(p.c, p.c + p.cs).reduce((a, b) => a + b, 0);
    const extra = (textW(p.cell) - span) / p.cs;
    if (extra > 0) for (let j = p.c; j < p.c + p.cs; j++) colW[j] += extra;
  }
  const colX = [MARGIN];
  colW.forEach(w => colX.push(colX[colX.length - 1] + w));
  const width = Math.ceil(colX[nCols] + MARGIN);
  const rowY = [MARGIN];
  spec.forEach((_, r) => rowY.push(rowY[r] + (table.rowHeightsPx?.[r] ?? ROW_H)));
  const height = Math.ceil(rowY[spec.length] + MARGIN);

  // ponytail: one canvas, scaled down for huge matrices (text gets small); split pages if that matters.
  const scale = Math.min(2, MAX_CANVAS_SIDE / width, MAX_CANVAS_SIDE / height, Math.sqrt(MAX_CANVAS_AREA / (width * height)));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(width * scale));
  canvas.height = Math.max(1, Math.floor(height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available");
  ctx.scale(scale, scale);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.textBaseline = "middle";
  ctx.lineWidth = 1;

  for (const p of placed) {
    const x = colX[p.c], y = rowY[p.r];
    const w = colX[p.c + p.cs] - x, h = rowY[p.r + p.rs] - y;
    if (p.cell.empty) continue;   // empty value slot: nothing drawn, like on screen
    ctx.fillStyle = p.cell.bg ?? "#ffffff";
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = "#d0d7de";
    ctx.strokeRect(x + 0.5, y + 0.5, w, h);
    if (p.cell.outline) {   // row-max outline
      ctx.save(); ctx.lineWidth = 2; ctx.strokeStyle = p.cell.outline; ctx.strokeRect(x + 1, y + 1, w - 2, h - 2); ctx.restore();
    }
    const leg = Math.min(w, h) * 0.3;
    if (p.cell.marker) {    // outlier triangle, top-right corner
      ctx.fillStyle = p.cell.marker;
      ctx.beginPath(); ctx.moveTo(x + w - leg, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + leg); ctx.closePath(); ctx.fill();
    }
    if (p.cell.dot) {       // "new" dot, top-right
      ctx.fillStyle = p.cell.dot;
      ctx.beginPath(); ctx.arc(x + w - 9, y + 8, 3, 0, Math.PI * 2); ctx.fill();
    }
    if (!p.cell.text) continue;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.font = font(p.cell);
    ctx.fillStyle = p.cell.color ?? "#1f2328";
    const align = p.cell.align ?? (p.c === 0 || p.cell.asText || p.cs > 1 ? "left" : "right");
    ctx.textAlign = align;
    ctx.fillText(p.cell.text, align === "left" ? x + PAD : align === "right" ? x + w - PAD : x + w / 2, y + h / 2);
    ctx.restore();
  }
  return { canvas, width, height };
}

/** A one-page PDF showing the JPEG at the canvas's size (96 px = 72 pt), scaled to stay within page limits. */
export function canvasToPdf(canvas: HTMLCanvasElement, width: number, height: number): Uint8Array {
  const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
  const bin = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
  const jpeg = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) jpeg[i] = bin.charCodeAt(i);

  const k = Math.min(0.75, MAX_PDF_SIDE_PT / width, MAX_PDF_SIDE_PT / height);
  const pw = (width * k).toFixed(2), ph = (height * k).toFixed(2);
  const content = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`;

  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let size = 0;
  const push = (b: Uint8Array) => { parts.push(b); size += b.length; };
  const text = (s: string) => push(enc.encode(s));
  const obj = (n: number, body: string) => { offsets[n] = size; text(`${n} 0 obj\n${body}\nendobj\n`); };

  text("%PDF-1.4\n%âãÏÓ\n");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>`);
  obj(4, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  offsets[5] = size;
  text(`5 0 obj\n<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`);
  push(jpeg);
  text("\nendstream\nendobj\n");

  const xref = size;
  text(`xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(o => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`);
  text(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
