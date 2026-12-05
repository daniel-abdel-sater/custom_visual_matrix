// Run: node test/check-license-indicator.js "<visual folder>"  — license hash + Indicator Value text parsing.
const root = process.argv[2];
const ts = require(root + "/node_modules/typescript"), fs = require("fs"), assert = require("assert");
const run = (code, ret) => new Function("module", "exports", "require", ts.transpileModule(code, { compilerOptions: { module: 1, target: 7 } }).outputText + ret);

const m = { exports: {} };
run(fs.readFileSync(root + "/src/license.ts", "utf8"), "")(m, m.exports, () => ({}));
const L = m.exports;
for (const k of ["KH-DEV-UNLOCK-2026", " kh-dev-unlock-2026 "]) assert(L.verifyLicenseOffline(k, "").valid, k);
for (const k of ["", "KH-DEV-UNLOCK-2027", "CM-DEV-UNLOCK-2026"]) assert(!L.verifyLicenseOffline(k, "").valid, k);

const src = fs.readFileSync(root + "/src/dataParser.ts", "utf8").replace(/\r\n/g, "\n");
const st = src.indexOf("export function parseIndicatorValue");
const fn = src.slice(st, src.indexOf("\n}\n", st) + 2).replace("export ", "");
const P = run(fn, ";return parseIndicatorValue;")();
const cases = [
  [0.05, { value: 0.05 }], [-3, { value: -3 }], [null, { value: 0 }],
  ["+12.3%", { value: 0.123, text: "12.3%" }], ["▲ 4%", { value: 0.04, text: "4%" }],
  ["▼ 4%", { value: -0.04, text: "4%" }], ["-0.8", { value: -0.8, text: "0.8" }],
  ["−1,200 vs LY", { value: -1200, text: "1,200 vs LY" }],
  ["n/a", { value: 0, text: "n/a", neutral: true }], ["Up 5%", { value: 0, text: "Up 5%", neutral: true }],
];
for (const [i, e] of cases) { const r = P(i); r.value = Math.round(r.value * 1e9) / 1e9; assert.deepStrictEqual(r, e, JSON.stringify(i)); }
console.log("all checks pass");
