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

const spec: XCell[][] = [
  [{ text: "Store", rowspan: 2, bold: true, asText: true }, { text: "JAN", colspan: 2, bold: true, asText: true }],
  [{ text: "Sales", bold: true }, { text: "Status", bold: true }],
  [{ text: "A & <B>", bold: true, asText: true }, { text: "1,234.50", bg: "rgb(0, 128, 0)", color: "rgb(255, 255, 255)" }, { text: "OK\u0001", asText: true }],
  [{ text: "Total", bold: true }, { text: "50%", colspan: 2, bold: true }],
];
const bytes = buildXlsx(spec);

// Walk the zip: every local entry's CRC must match its data (stored entries).
const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const names: string[] = [];
let o = 0;
while (dv.getUint32(o, true) === 0x04034B50) {
  const size = dv.getUint32(o + 18, true), nlen = dv.getUint16(o + 26, true);
  const name = new TextDecoder().decode(bytes.subarray(o + 30, o + 30 + nlen));
  const data = bytes.subarray(o + 30 + nlen, o + 30 + nlen + size);
  assert.equal(crc32(data), dv.getUint32(o + 14, true), `crc ${name}`);
  names.push(name);
  o += 30 + nlen + size;
}
assert.deepEqual(names, ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/worksheets/sheet1.xml", "xl/styles.xml"]);
assert.equal(dv.getUint32(bytes.length - 22, true), 0x06054B50);
assert.equal(Buffer.from(toBase64(bytes), "base64").equals(Buffer.from(bytes)), true);

if (process.argv[2]) writeFileSync(process.argv[2], bytes);
console.log("xlsx checks passed");
