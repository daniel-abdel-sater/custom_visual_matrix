// Run: node test/xlsx.check.mts [out.xlsx]   (Node 23.6+). Optional arg writes the file for a real reader.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { crc32 } from "node:zlib";
import { buildXlsx, toValue, argb, toBase64 } from "../src/xlsx.ts";
import type { XCell } from "../src/excelExport.ts";

assert.deepEqual(toValue("1,234"), { v: 1234, fmt: "#,##0" });
assert.deepEqual(toValue("12.5%"), { v: 0.125, fmt: "0.0%" });
assert.equal(toValue("Jan-25"), null);
assert.equal(argb("rgb(0, 128, 0)"), "FF008000");
assert.equal(argb("rgba(0, 0, 0, 0)"), null);
assert.equal(argb("#22c55e"), "FF22C55E");
assert.equal(argb("#0a8"), "FF00AA88");
assert.equal(argb(undefined), null);

const spec: XCell[][] = [
  [{ text: "Store", rowspan: 2, bold: true, asText: true }, { text: "JAN", colspan: 2, bold: true, asText: true }],
  [{ text: "Sales", bold: true, wrap: true, fontPx: 12, color: "#334155", bg: "#e2e8f0" }, { text: "Status", bold: true, wrap: true, fontPx: 12 }],
  [{ text: "A & <B>", bold: true, asText: true }, { text: "1,234.50", bg: "rgb(0, 128, 0)", color: "rgb(255, 255, 255)" }, { text: "OK\u0001", asText: true }],
  [{ text: "B", bold: true, asText: true }, { text: "", empty: true }, { text: "x", asText: true, outline: "#fcd34d", align: "center" }],
  [{ text: "Total", bold: true }, { text: "50%", colspan: 2, bold: true }],
];
const bytes = buildXlsx({ rows: spec, colWidthsPx: [192, undefined, 75], rowHeightsPx: [undefined, undefined, 40] });

// Walk the zip: every local entry's CRC must match its data (stored entries).
const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const names: string[] = [];
const files: Record<string, string> = {};
let o = 0;
while (dv.getUint32(o, true) === 0x04034B50) {
  const size = dv.getUint32(o + 18, true), nlen = dv.getUint16(o + 26, true);
  const name = new TextDecoder().decode(bytes.subarray(o + 30, o + 30 + nlen));
  const data = bytes.subarray(o + 30 + nlen, o + 30 + nlen + size);
  assert.equal(crc32(data), dv.getUint32(o + 14, true), `crc ${name}`);
  names.push(name);
  files[name] = new TextDecoder().decode(data);
  o += 30 + nlen + size;
}
assert.deepEqual(names, ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/worksheets/sheet1.xml", "xl/styles.xml"]);
assert.equal(dv.getUint32(bytes.length - 22, true), 0x06054B50);
assert.equal(Buffer.from(toBase64(bytes), "base64").equals(Buffer.from(bytes)), true);

// Value-header row: wrap text + 2-line row height, 9 pt font (12 px), hex colours.
const sheet = files["xl/worksheets/sheet1.xml"], styles = files["xl/styles.xml"];
assert.match(sheet, /<row r="2" ht="\d+" customHeight="1">/);
assert.doesNotMatch(sheet, /<row r="4" ht=/);
assert.match(styles, /wrapText="1"/);
assert.match(styles, /<sz val="9"\/><color rgb="FF334155"\/>/);
assert.match(styles, /<fgColor rgb="FFE2E8F0"\/>/);
// Empty slot: no border, no fill.
const xfs = [...styles.slice(styles.indexOf("<cellXfs")).matchAll(/<xf numFmtId="\d+" fontId="\d+" fillId="(\d+)" borderId="(\d+)"/g)];
const b2 = /<c r="B4" s="(\d+)"/.exec(sheet)!;
assert.deepEqual([xfs[+b2[1]][1], xfs[+b2[1]][2]], ["0", "0"]);

// Screen sizes: widths (px -> Excel units), default where unknown; body row height in pt.
assert.match(sheet, /<col min="1" max="1" width="26.71" customWidth="1"\/><col min="2" max="2" width="14" customWidth="1"\/><col min="3" max="3" width="10" customWidth="1"\/>/);
assert.match(sheet, /<row r="3" ht="30" customHeight="1">/);
// Row-max outline: medium border in its colour; explicit alignment.
assert.match(styles, /<left style="medium"><color rgb="FFFCD34D"\/><\/left>/);
const c4 = /<c r="C4" s="(\d+)"/.exec(sheet)!;
assert.match(styles.slice(styles.indexOf("<cellXfs")).match(/<xf [^>]*>(<alignment[^>]*>)?/g)![+c4[1]], /horizontal="center"/);

if (process.argv[2]) writeFileSync(process.argv[2], bytes);
console.log("xlsx checks passed");
