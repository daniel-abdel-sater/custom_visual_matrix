// Run: node test/excelExport.check.mts   (Node 23.6+ strips types natively)
import assert from "node:assert/strict";
import { buildSpec, paintColor, type GridSnapshot } from "../src/excelExport.ts";

const base: GridSnapshot = {
  rowHeader: "Region",
  rows: [{ key: "a", label: "Africa" }, { key: "e", label: "EMEA" }],
  cols: [{ key: "q1", label: "Q1" }, { key: "q2", label: "Q2" }],
  measureNames: ["Sales", "Status"],
  measureIsText: [false, true],
  cellAt: (r, c) => r === "e" && c === "q2" ? null
    : [{ text: `${r}${c}`, bg: "rgb(0, 128, 0)", color: "rgb(255, 255, 255)" }, { text: "OK" }],
  valueHeaders: { color: "#334155", bg: "#e2e8f0", fontPx: 13, wrap: true },
};

// Two measures + value headers on: merged column headers + styled measure-name row, empty cell padded per measure.
const s = buildSpec(base);
assert.equal(s.length, 4);
assert.deepEqual(s[0].map(c => [c.text, c.colspan, c.rowspan]), [["Region", undefined, 2], ["Q1", 2, undefined], ["Q2", 2, undefined]]);
assert.deepEqual(s[1].map(c => c.text), ["Sales", "Status", "Sales", "Status"]);
assert.deepEqual([s[1][0].color, s[1][0].bg, s[1][0].fontPx, s[1][0].wrap], ["#334155", "#e2e8f0", 13, true]);
assert.deepEqual(s[2].map(c => c.text), ["Africa", "aq1", "OK", "aq2", "OK"]);
assert.equal(s[2][1].bg, "rgb(0, 128, 0)");
assert.equal(s[2][2].asText, true);
assert.deepEqual(s[3].map(c => c.text), ["EMEA", "eq1", "OK", "", ""]);
assert.deepEqual(s[3].slice(3).map(c => c.empty), [true, true]);
for (const line of s.slice(2)) assert.equal(line.reduce((n, c) => n + (c.colspan ?? 1), 0), 5);

// Value headers off: one header row (no measure-name row), body unchanged.
const off = buildSpec({ ...base, valueHeaders: undefined });
assert.equal(off.length, 3);
assert.equal(off[0][0].rowspan, 1);
assert.deepEqual(off[1].map(c => c.text), ["Africa", "aq1", "OK", "aq2", "OK"]);

// Skyline shape: 6 values, empty slots and uncoloured values -> blank / no fill / default text.
const six = ["CWP", "Plan Start", "Released Y/N", "Acl/F'cast Start", "EWP 90%", "PWP 90%"];
const sky = buildSpec({
  rowHeader: "Row", rows: [{ key: "1", label: "1" }, { key: "2", label: "2" }],
  cols: [{ key: "m", label: "Jan-27" }], measureNames: six, measureIsText: six.map(() => true),
  cellAt: r => six.map((_, i) => r === "1" && i === 0 ? { text: "CWP-01", bg: "rgb(34, 197, 94)" }
    : i === 1 ? { text: "01-Jan" } : { text: "", empty: true }),
  valueHeaders: { wrap: true },
});
assert.deepEqual(sky[1].map(c => c.text), six);
assert.deepEqual(sky[2].slice(1).map(c => [c.text, c.bg, c.color, !!c.empty]),
  [["CWP-01", "rgb(34, 197, 94)", undefined, false], ["01-Jan", undefined, undefined, false],
   ...six.slice(2).map(() => ["", undefined, undefined, true])]);
assert.equal(sky[3][1].empty, true);

// No paint = no colour.
assert.equal(paintColor("transparent"), undefined);
assert.equal(paintColor("rgba(0, 0, 0, 0)"), undefined);
assert.equal(paintColor(""), undefined);
assert.equal(paintColor("rgb(1, 2, 3)"), "rgb(1, 2, 3)");

// One measure + totals: single header row, Total column and Total row.
const t = buildSpec({
  ...base, measureNames: ["Sales"], measureIsText: [false],
  cellAt: () => [{ text: "1" }],
  totals: { rows: ["2", "2"], cols: ["2", "2"], grand: "4" },
});
assert.deepEqual(t.map(l => l.map(c => c.text)), [
  ["Region", "Q1", "Q2", "Total"],
  ["Africa", "1", "1", "2"],
  ["EMEA", "1", "1", "2"],
  ["Total", "2", "2", "4"],
]);
assert.equal(t[0][0].rowspan ?? 1, 1);

console.log("excelExport checks passed");
