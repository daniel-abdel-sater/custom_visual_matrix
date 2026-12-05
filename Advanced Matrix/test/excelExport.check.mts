// Run: node test/excelExport.check.mts   (Node 23.6+ strips types natively)
import assert from "node:assert/strict";
import { buildSpec, type GridSnapshot } from "../src/excelExport.ts";

const base: GridSnapshot = {
  rowHeader: "Region",
  rows: [{ key: "a", label: "Africa" }, { key: "e", label: "EMEA" }],
  cols: [{ key: "q1", label: "Q1" }, { key: "q2", label: "Q2" }],
  measureNames: ["Sales", "Status"],
  measureIsText: [false, true],
  cellAt: (r, c) => r === "e" && c === "q2" ? null
    : [{ text: `${r}${c}`, bg: "rgb(0, 128, 0)", color: "rgb(255, 255, 255)" }, { text: "OK" }],
};

// Two measures: merged column headers + measure-name row, empty cell padded per measure.
const s = buildSpec(base);
assert.equal(s.length, 4);
assert.deepEqual(s[0].map(c => [c.text, c.colspan, c.rowspan]), [["Region", undefined, 2], ["Q1", 2, undefined], ["Q2", 2, undefined]]);
assert.deepEqual(s[1].map(c => c.text), ["Sales", "Status", "Sales", "Status"]);
assert.deepEqual(s[2].map(c => c.text), ["Africa", "aq1", "OK", "aq2", "OK"]);
assert.equal(s[2][1].bg, "rgb(0, 128, 0)");
assert.equal(s[2][2].asText, true);
assert.deepEqual(s[3].map(c => c.text), ["EMEA", "eq1", "OK", "", ""]);
for (const line of s.slice(2)) assert.equal(line.reduce((n, c) => n + (c.colspan ?? 1), 0), 5);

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
