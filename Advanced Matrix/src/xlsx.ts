import type { XCell, ExportTable } from "./excelExport";

// Minimal .xlsx writer for the matrix export: one sheet, inline strings, merges, fills,
// font colours, bold, thin borders, number formats. Zip entries are stored (no compression).
// ponytail: stored zip, fine for matrix-sized exports; deflate via CompressionStream if files get large.

/** "rgb(0, 128, 0)" / "rgba(..)" / "#008000" / "#080" -> "FF008000"; transparent or unparsable -> null. */
export function argb(css: string | undefined): string | null {
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec((css || "").trim());
  if (hex) return "FF" + (hex[1].length === 3 ? hex[1].replace(/./g, "$&$&") : hex[1]).toUpperCase();
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/.exec(css || "");
  if (!m || m[4] === "0") return null;
  return "FF" + [m[1], m[2], m[3]].map(n => (+n).toString(16).padStart(2, "0")).join("").toUpperCase();
}

/** "1,234" -> 1234, "-5.5" -> -5.5, "12.5%" -> 0.125 (shown as %). Anything else stays text. */
export function toValue(text: string): { v: number; fmt: string } | null {
  const m = /^(-?[\d,]*\.?\d+)(%?)$/.exec(text.trim());
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  if (!isFinite(n)) return null;
  const dec = (m[1].split(".")[1] || "").length;
  const fmt = (m[1].includes(",") || Math.abs(n) >= 1000 ? "#,##0" : "0") + (dec ? "." + "0".repeat(dec) : "");
  return m[2] ? { v: n / 100, fmt: fmt + "%" } : { v: n, fmt };
}

// XML 1.0 forbids control characters other than tab / newline / carriage return.
const esc = (s: string) => Array.from(s, ch => {
  const code = ch.charCodeAt(0);
  if (code < 32 && code !== 9 && code !== 10 && code !== 13) return "";
  return ch === "&" ? "&amp;" : ch === "<" ? "&lt;" : ch === ">" ? "&gt;" : ch === "\"" ? "&quot;" : ch;
}).join("");

const colName = (i: number) => { let s = ""; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };

/** Returns the .xlsx file bytes for the table (column widths / row heights from the screen when given). */
export function buildXlsx(table: ExportTable, sheetName = "Matrix"): Uint8Array {
  const spec = table.rows;
  const borders = ["<border><left/><right/><top/><bottom/><diagonal/></border>",
    "<border><left style=\"thin\"/><right style=\"thin\"/><top style=\"thin\"/><bottom style=\"thin\"/><diagonal/></border>"];
  const fonts = ["<font><sz val=\"11\"/><name val=\"Calibri\"/></font>"];
  const fills = ["<fill><patternFill patternType=\"none\"/></fill>", "<fill><patternFill patternType=\"gray125\"/></fill>"];
  const numFmts: string[] = [];
  const xfs = ["<xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\" xfId=\"0\"/>"];
  const idx = (list: string[], item: string) => { let i = list.indexOf(item); if (i < 0) { i = list.length; list.push(item); } return i; };

  const style = (cell: XCell, fmt: string | null): number => {
    const color = argb(cell.color), bg = argb(cell.bg);
    const sz = cell.fontPx ? Math.round(cell.fontPx * 1.5) / 2 : 11;   // CSS px -> pt (0.75), to 0.5 pt
    const fontId = idx(fonts, `<font>${cell.bold ? "<b/>" : ""}<sz val="${sz}"/>${color ? `<color rgb="${color}"/>` : ""}<name val="Calibri"/></font>`);
    const fillId = bg ? idx(fills, `<fill><patternFill patternType="solid"><fgColor rgb="${bg}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
    const side = (k: string) => `<${k} style="medium"><color rgb="${argb(cell.outline)}"/></${k}>`;
    const borderId = cell.empty ? 0 : argb(cell.outline)
      ? idx(borders, `<border>${side("left")}${side("right")}${side("top")}${side("bottom")}<diagonal/></border>`) : 1;
    const numFmtId = fmt === null ? 0 : fmt === "0" ? 1 : 164 + idx(numFmts, fmt);
    return idx(xfs, `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">`
      + `<alignment horizontal="${cell.align ?? (cell.bold ? "center" : "right")}" vertical="center"${cell.wrap ? " wrapText=\"1\"" : ""}/></xf>`);
  };

  const rowsXml: string[] = [];
  const merges: string[] = [];
  const taken = new Set<string>();
  let width = 0;
  spec.forEach((line, r) => {
    const cells: string[] = [];
    let c = 0;
    for (const cell of line) {
      while (taken.has(`${r},${c}`)) c++;
      const rs = cell.rowspan || 1, cs = cell.colspan || 1;
      for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) taken.add(`${r + i},${c + j}`);
      const ref = colName(c) + (r + 1);
      const num = cell.asText || cell.text === "" ? null : toValue(cell.text);
      const s = style(cell, num ? num.fmt : null);
      cells.push(num
        ? `<c r="${ref}" s="${s}"><v>${num.v}</v></c>`
        : `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(cell.text)}</t></is></c>`);
      if (rs > 1 || cs > 1) merges.push(`<mergeCell ref="${ref}:${colName(c + cs - 1)}${r + rs}"/>`);
      c += cs;
    }
    width = Math.max(width, c);
    // Wrapped cells get room for 2 lines (Excel doesn't autofit row height on open).
    const wrapPt = Math.max(0, ...line.filter(x => x.wrap).map(x => (x.fontPx ?? 14.67) * 0.75));
    const screenPt = (table.rowHeightsPx?.[r] ?? 0) * 0.75;
    const ht = Math.max(wrapPt ? Math.ceil(wrapPt * 2.6 + 4) : 0, Math.round(screenPt));
    rowsXml.push(`<row r="${r + 1}"${ht ? ` ht="${ht}" customHeight="1"` : ""}>${cells.join("")}</row>`);
  });

  // Excel width unit ~ (px - 5) / 7 for Calibri 11; no screen width -> 24 for the first column, 14 after.
  const colW = (i: number) => { const p = table.colWidthsPx?.[i]; return p ? Math.max(1, Math.round((p - 5) / 7 * 100) / 100) : i === 0 ? 24 : 14; };
  const cols = width ? `<cols>${Array.from({ length: width }, (_, i) => `<col min="${i + 1}" max="${i + 1}" width="${colW(i)}" customWidth="1"/>`).join("")}</cols>` : "";
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
    + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${cols}<sheetData>${rowsXml.join("")}</sheetData>`
    + (merges.length ? `<mergeCells count="${merges.length}">${merges.join("")}</mergeCells>` : "") + `</worksheet>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
    + `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
    + (numFmts.length ? `<numFmts count="${numFmts.length}">${numFmts.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(f)}"/>`).join("")}</numFmts>` : "")
    + `<fonts count="${fonts.length}">${fonts.join("")}</fonts><fills count="${fills.length}">${fills.join("")}</fills>`
    + `<borders count="${borders.length}">${borders.join("")}</borders>`
    + `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>`
    + `<cellXfs count="${xfs.length}">${xfs.join("")}</cellXfs>`
    + `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

  return zip([
    ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
      + `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
      + `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>`
      + `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
      + `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
      + `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" `
      + `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${esc(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
      + `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>`
      + `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ["xl/worksheets/sheet1.xml", sheet],
    ["xl/styles.xml", styles],
  ]);
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
const crc32 = (b: Uint8Array) => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };

/** Stored (uncompressed) zip archive. */
function zip(files: [string, string][]): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, text] of files) {
    const n = enc.encode(name), data = enc.encode(text), crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034B50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true);
    local.setUint16(26, n.length, true);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014B50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true);
    cen.setUint32(16, crc, true); cen.setUint32(20, data.length, true); cen.setUint32(24, data.length, true);
    cen.setUint16(28, n.length, true); cen.setUint32(42, offset, true);
    parts.push(new Uint8Array(local.buffer), n, data);
    central.push(new Uint8Array(cen.buffer), n);
    offset += 30 + n.length + data.length;
  }
  const cenSize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054B50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cenSize, true); end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let o = 0; for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}

/** Bytes -> base64 (downloadService takes binary files as base64 text). */
export function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
