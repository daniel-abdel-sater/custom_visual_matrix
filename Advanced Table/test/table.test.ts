import { test } from "node:test";
import assert from "node:assert/strict";
import { buildModel, dropNullColumns, SourceColumn } from "../src/dataModel";
import { CHOICE_NONE, CHOICE_NOTHING, filterRows, highlightRange, parseNumber, parseTerms, pasteAsList, valueCounts } from "../src/filtering";
import { computeTotal, sortIndices } from "../src/sorting";
import { buildColumnText, buildTsv } from "../src/copyText";
import { parseValueColors, trueMinus } from "../src/format";
import { ColumnFilter, emptyFilter } from "../src/types";
import { roleForHex } from "../src/themes";

// Spec §18 test data ("today" = 04 Nov 2026).
const RAW: unknown[][] = [
    ["CWP-1000-CV-001", "Underground foundations, Zone A", "Civil", "On track", 1.00, 0.0, "2026-08-14", null, "https://x/CWP-1000-CV-001-IFC.pdf", 1240],
    ["CWP-1000-CV-002", "Paving and drainage", "Civil", "At risk", 0.64, 2.6, "2026-11-20", null, "https://x/CWP-1000-CV-002-IFC.pdf", 980],
    ["CWP-2000-PI-001", "Piperack spools, level 1", "Piping", "On track", 0.72, 3.1, "2026-11-28", null, "https://x/a-IFC.pdf", 2150],
    ["CWP-2000-PI-002", "Piperack spools, level 2", "Piping", "Late", 0.38, -1.4, "2026-10-30", null, "https://x/b-IFC.pdf", 2310],
    ["CWP-3000-PI-003", "Electrolyzer tie-ins", "Piping", "No forecast", 0.00, 0.0, "2027-01-15", null, "https://x/c-IFC.pdf", 1480],
    ["CWP-3000-EL-001", "Cable tray installation", "Electrical", "On track", 0.81, 4.2, "2026-11-12", null, "https://x/d-IFC.pdf", 1120],
    ["CWP-3000-EL-002", "MV cable pulling", "Electrical", "Late", 0.22, -0.8, "2026-10-22", "hold", "https://x/e-IFC.pdf", 1640],
    ["CWP-4000-EL-003", "Lighting and small power", null, "Not defined", 0.00, 0.0, "2027-02-05", null, null, null],
    ["CWP-2000-ME-001", "Compressor setting", "Mechanical", "On track", 1.00, 0.0, "2026-09-30", null, "https://x/f-IFC.pdf", 890],
    ["CWP-6000-ME-002", "Hydrogen storage vessels", "Mechanical", "At risk", 0.55, 1.9, "2026-12-10", "material", "https://x/g-IFC.pdf", 1380],
    ["CWP-4000-IN-001", "Field instruments, demin package", "Instrumentation", "At risk", 0.47, 2.2, "2026-11-06", null, "https://x/h-IFC.pdf", 940],
    ["CWP-5000-ST-001", "Primary rack steel", "Structural", "On track", 1.00, 0.0, "2026-07-25", null, "https://x/i-IFC.pdf", 2020],
    ["CWP-3000-IN-002", "Electrolyzer analyser shelters", "Instrumentation", "No forecast", 0.12, 0.6, "2027-01-08", null, null, 610],
    ["CWP-6000-PI-004", "Hydrogen header and cable crossings", "Piping", "Late", 0.51, -2.1, "2026-10-15", "hse", "https://x/j-IFC.pdf", 1760],
    ["CWP-5000-EL-004", "Rack cable ladder and earthing", "Electrical", "On track", 0.68, 3.4, "2026-12-02", null, "https://x/k-IFC.pdf", 1290]
];

const values = { values: true };
const COLS: SourceColumn[] = [
    { displayName: "ID", queryName: "t.ID", roles: values, type: { text: true } },
    { displayName: "Description", queryName: "t.Description", roles: values, type: { text: true } },
    { displayName: "Discipline", queryName: "t.Discipline", roles: values, type: { text: true } },
    { displayName: "Status", queryName: "t.Status", roles: values, type: { text: true } },
    {
        displayName: "Progress", queryName: "t.Progress", roles: values, type: { numeric: true }, format: "0%",
        objects: { columnFormat: { total: "wavg", weightBy: "t.Count", displayAs: "bar" } }
    },
    {
        displayName: "Δ Week", queryName: "t.Delta", roles: values, type: { numeric: true }, format: "0.0",
        objects: { columnFormat: { columnType: "delta", deltaSuffix: "pts" } }
    },
    { displayName: "Due", queryName: "t.Due", roles: values, type: { dateTime: true } },
    { displayName: "Flag", queryName: "t.Flag", roles: values, type: { text: true }, objects: { columnFormat: { columnType: "icon" } } },
    { displayName: "Document", queryName: "t.Doc", roles: values, type: { text: true, misc: { webUrl: true } } },
    { displayName: "Count", queryName: "t.Count", roles: values, type: { numeric: true, integer: true }, format: "#,0" }
];

function numberFormatter(format: string | undefined): (v: number) => string {
    if (format && format.includes("%")) return v => `${Math.round(v * 100)}%`;
    if (format === "0.0") return v => v.toFixed(1);
    return v => Math.round(v).toLocaleString("en-US");
}

const model = buildModel<number>({
    columns: COLS, rows: RAW, numberFormatter, dateFormatter: () => (d: Date) => d.toISOString().slice(0, 10), makeId: r => r
});
const all = model.rows.map((_r, i) => i);
const col = (name: string) => model.columns.find(c => c.name === name)!;
const ids = (idx: number[]) => idx.map(i => String(model.rows[i].cells[0].raw).slice(4));

function run(f: Record<string, Partial<ColumnFilter>>): number[] {
    const filters: Record<string, ColumnFilter> = {};
    for (const [name, v] of Object.entries(f)) filters[col(name).key] = { ...emptyFilter(), ...v };
    return filterRows(model.rows, model.columns, filters);
}

test("column types are detected", () => {
    assert.equal(col("ID").type, "link");
    assert.equal(col("Status").type, "status");
    assert.equal(col("Status").display, "pill");
    assert.equal(col("Progress").type, "percent");
    assert.equal(col("Due").type, "date");
    assert.equal(col("Document").type, "url");
    assert.equal(col("Count").align, "left");
    assert.equal(col("Status").align, "left");
    assert.equal(col("Due").align, "left");
    assert.equal(col("Description").align, "left");
});

test("ID starts with CWP-3000, CWP-6000 and Count >= 1,000 -> 5 rows", () => {
    const r = run({ ID: { kind: "starts", text: "CWP-3000, CWP-6000" }, Count: { op: "ge", text: "1,000" } });
    assert.deepEqual(ids(r), ["3000-PI-003", "3000-EL-001", "3000-EL-002", "6000-ME-002", "6000-PI-004"]);
});

test("Description contains cable -> 4", () => assert.equal(run({ Description: { text: "cable" } }).length, 4));
test("Discipline is empty -> 1 (EL-003)", () => assert.deepEqual(ids(run({ Discipline: { kind: "isEmpty" } })), ["4000-EL-003"]));
test("Discipline not blank -> 14", () => assert.equal(run({ Discipline: { kind: "notBlank" } }).length, 14));
test("ID ends with -001 -> 6", () => assert.equal(run({ ID: { kind: "ends", text: "-001" } }).length, 6));
test("ID exact ignores case -> 1", () => assert.deepEqual(ids(run({ ID: { kind: "exact", text: "cwp-2000-pi-002" } })), ["2000-PI-002"]));
test("bulk on new line / semicolon", () => assert.equal(run({ ID: { kind: "ends", text: "-001;\n-002" } }).length, 11));
test("Count = 980, 2150 (bulk equals)", () => assert.equal(run({ Count: { op: "eq", text: "980, 2150" } }).length, 2));
test("Count number filter never matches blanks", () => assert.equal(run({ Count: { op: "le", text: "1000000" } }).length, 14));
test("Progress >= 50 (percent points)", () => assert.equal(run({ Progress: { op: "ge", text: "50" } }).length, 9));
test("Status checklist (values)", () => assert.equal(run({ Status: { values: ["Late", "At risk"] } }).length, 6));
test("Checklist with nothing ticked -> 0", () => assert.equal(run({ Status: { values: [CHOICE_NOTHING] } }).length, 0));
test("Text checklist + typed search combine with AND", () =>
    assert.equal(run({ Discipline: { values: ["Piping", "Electrical"] }, Description: { text: "cable" } }).length, 4));
test("Checklist blanks", () => assert.deepEqual(ids(run({ Discipline: { values: [CHOICE_NONE] } })), ["4000-EL-003"]));
test("Number checklist matches display text", () => assert.equal(run({ Count: { values: ["1,240", "980"] } }).length, 2));
test("Date on / after / before / between", () => {
    assert.deepEqual(ids(run({ Due: { dateOp: "on", d1: "2026-10-30" } })), ["2000-PI-002"]);
    assert.equal(run({ Due: { dateOp: "ge", d1: "2027-01-01" } }).length, 3);
    assert.equal(run({ Due: { dateOp: "le", d1: "2026-09-30" } }).length, 3);
    assert.equal(run({ Due: { dateOp: "between", d1: "2026-11-01", d2: "2026-11-30" } }).length, 4);
    assert.equal(run({ Due: { dateOp: "between", d1: "", d2: "2026-08-14" } }).length, 2);
    assert.equal(run({ Due: { dateOp: "on", d1: "" } }).length, 15);
});
test("value counts respect other searches and list blanks last", () => {
    const filters = { [col("Status").key]: { ...emptyFilter(), values: ["Late"] } };
    const v = valueCounts(model.rows, model.columns, filters, col("Discipline"));
    assert.deepEqual(v.map(x => `${x.label}:${x.count}`), ["Electrical:1", "Piping:2"]);
    const all = valueCounts(model.rows, model.columns, {}, col("Discipline"));
    assert.equal(all[all.length - 1].label, "(Blank)");
    const st = valueCounts(model.rows, model.columns, {}, col("Status"));
    assert.deepEqual(st.map(x => x.label), ["On track", "At risk", "Late", "No forecast", "Not defined"]);
});

test("totals: Count sum 19,810, Progress weighted by Count 58%", () => {
    assert.equal(computeTotal(model.rows, all, col("Count"), "sum"), 19810);
    const w = computeTotal(model.rows, all, col("Progress"), "wavg", col("Count"))!;
    assert.equal(Math.round(w * 100), 58);
    assert.equal(computeTotal(model.rows, all, col("Count"), "count"), 14);
});

test("status colours from built-in words", () => {
    const s = col("Status").index;
    const roles = model.rows.map(r => r.cells[s].role);
    assert.equal(roles[0], "positive"); assert.equal(roles[1], "warning");
    assert.equal(roles[3], "negative"); assert.equal(roles[4], "neutral"); assert.equal(roles[7], "notDefined");
});

test("delta text and colour", () => {
    const d = col("Δ Week").index;
    assert.equal(model.rows[1].cells[d].text, "+2.6 pts");
    assert.equal(model.rows[3].cells[d].text, "−1.4 pts");
    assert.equal(model.rows[0].cells[d].text, "0.0 pts");
    assert.equal(model.rows[3].cells[d].role, "negative");
    assert.equal(model.rows[0].cells[d].role, undefined);
});

test("url label and icon flags", () => {
    assert.equal(model.rows[0].cells[col("Document").index].text, "CWP-1000-CV-001-IFC.pdf");
    assert.equal(model.rows[6].cells[col("Flag").index].text, "hold");
    assert.equal(model.rows[0].cells[col("Flag").index].blank, true);
});

test("Icon flag: any value shows the chosen icon; blank (and false) stay empty", () => {
    const cols: SourceColumn[] = [
        { displayName: "ID", queryName: "f.ID", roles: values, type: { text: true } },
        { displayName: "Late", queryName: "f.Late", roles: values, type: { numeric: true, integer: true }, objects: { columnFormat: { columnType: "icon", iconName: "hse" } } },
        { displayName: "Default", queryName: "f.Default", roles: values, type: { text: true }, objects: { columnFormat: { columnType: "icon" } } }
    ];
    const m = buildModel<number>({
        columns: cols,
        rows: [["A", 1, "Overdue"], ["B", 0, "0"], ["C", null, null], ["D", 37, "hold"], ["E", false, ""], ["F", 2.5, "x"]],
        numberFormatter: () => (v: number) => String(v), dateFormatter: () => (d: Date) => d.toISOString(), makeId: r => r
    });
    const late = m.columns[1].index, def = m.columns[2].index;
    assert.equal(m.rows[0].cells[late].text, "hse");                      // 1
    assert.equal(m.rows[1].cells[late].text, "hse");                      // 0 is a value too
    assert.equal(m.rows[2].cells[late].blank, true);                      // blank → nothing
    assert.equal(m.rows[3].cells[late].text, "hse");                      // any number
    assert.equal(m.rows[4].cells[late].blank, true);                      // boolean false → nothing
    assert.equal(m.rows[5].cells[late].text, "hse");
    assert.equal(m.rows[0].cells[def].text, "warning", "any text shows the default icon");
    assert.equal(m.rows[3].cells[def].text, "hold", "a legacy mapping / icon name still wins");
    assert.equal(m.rows[4].cells[def].blank, true, "empty text is blank");
});

test("sorting: numbers, dates, blanks last both ways", () => {
    const asc = sortIndices(model.rows, all, col("Count"), "asc");
    assert.equal(model.rows[asc[0]].cells[col("Count").index].num, 610);
    assert.equal(asc[asc.length - 1], 7);
    const desc = sortIndices(model.rows, all, col("Count"), "desc");
    assert.equal(model.rows[desc[0]].cells[col("Count").index].num, 2310);
    assert.equal(desc[desc.length - 1], 7);
    const due = sortIndices(model.rows, all, col("Due"), "asc");
    assert.equal(ids([due[0]])[0], "5000-ST-001");
    const st = sortIndices(model.rows, all, col("Status"), "asc");
    assert.equal(model.rows[st[0]].cells[col("Status").index].text, "On track");
    assert.equal(model.rows[st[14]].cells[col("Status").index].text, "Not defined");
});

test("fx per slot: extra relatedObjects columns colour each row, hidden from the table; constants fall back", () => {
    // Power BI adds one extra column per active slot rule (generic-pbi-table-fx-per-slot).
    const fxCols: SourceColumn[] = [
        ...COLS,
        { displayName: "Demo Status Colour", queryName: "x.fx1", type: { text: true }, relatedObjects: { columnFormat: { c3_accent: {} } } },
        { displayName: "Count Colour", queryName: "x.fx2", type: { text: true }, relatedObjects: { columnFormat: { c9_bg: {} } } }
    ];
    const raw = RAW.slice(0, 3).map((r, i) => [...r, ["#B8504B", "#2E8B6F", ""][i], i === 1 ? "#FADCD7" : null]);
    const m = buildModel<number>({
        columns: fxCols, rows: raw, numberFormatter, dateFormatter: () => (d: Date) => d.toISOString(),
        visualObjects: { columnFormat: { c3_font: { solid: { color: "#111111" } }, c9_bg: { solid: { color: "#EEEEEE" } } } }
    });
    assert.equal(m.columns.length, 10);                         // fx columns are not visible columns
    assert.equal(m.fxColumns.length, 2);
    const st = m.columns.find(c => c.name === "Status")!, cnt = m.columns.find(c => c.name === "Count")!;
    assert.deepEqual([st.slot, st.fx.accent, st.fx.bg], [3, 10, -1]);
    assert.deepEqual([cnt.slot, cnt.fx.bg], [9, 11]);
    // per-row accent from the rule; empty rule output → no accent (renderer default)
    assert.deepEqual(m.rows.map(r => r.cells[st.index].accent), ["#B8504B", "#2E8B6F", undefined]);
    // constant font on the same slot applies to every row
    assert.deepEqual(m.rows.map(r => r.cells[st.index].font), ["#111111", "#111111", "#111111"]);
    // rule output wins over the constant; null rule output falls back to the constant
    assert.deepEqual(m.rows.map(r => r.cells[cnt.index].bg), ["#EEEEEE", "#FADCD7", "#EEEEEE"]);
    // independence: Status's rule never paints Count and vice versa
    assert.equal(m.rows[0].cells[cnt.index].accent, undefined);
    assert.equal(m.rows[1].cells[st.index].bg, undefined);
    assert.equal(roleForHex("#b8504b"), "negative");
});

test("value colour mapping (fallback path)", () => {
    const p = parseValueColors("On track = positive; At risk: warning\nLate=red; bogus=nothing");
    assert.deepEqual(p.map, { "on track": "positive", "at risk": "warning", late: "negative" });
    assert.deepEqual(p.order, ["On track", "At risk", "Late"]);
});

test("helpers", () => {
    assert.deepEqual(parseTerms(" A, b ;\nc,, "), ["a", "b", "c"]);
    assert.equal(pasteAsList("x", "a\r\nb\n"), "x, a, b");
    assert.equal(parseNumber("1,000"), 1000);
    assert.equal(parseNumber("−2.5"), -2.5);
    assert.equal(parseNumber("45%"), 0.45);
    assert.equal(trueMinus("-1,234"), "−1,234");
    assert.equal(trueMinus("(1,234)"), "−1,234");
    assert.deepEqual(highlightRange("CWP-3000-PI-003", ["-003"], "ends"), [11, 15]);
    assert.deepEqual(highlightRange("MV cable pulling", ["cable"], "contains"), [3, 8]);
});

test("copy: TSV with headers, column text", () => {
    const tsv = buildTsv(model.rows, [0, 1], model.columns.slice(0, 3));
    assert.equal(tsv, "ID\tDescription\tDiscipline\r\nCWP-1000-CV-001\tUnderground foundations, Zone A\tCivil\r\nCWP-1000-CV-002\tPaving and drainage\tCivil");
    assert.equal(buildColumnText(model.rows, [0, 7], col("Count")), "Count\r\n1,240\r\n");
});

test("text negatives: does not contain / does not equal (blanks pass)", () => {
    assert.equal(run({ Description: { kind: "notContains", text: "cable, spools" } }).length, 9);
    assert.equal(run({ Discipline: { kind: "notEqual", text: "piping" } }).length, 11);
});
test("number operators: ne, lt, gt, between", () => {
    assert.equal(run({ Count: { op: "ne", text: "1,240, 980" } }).length, 12);
    assert.equal(run({ Count: { op: "lt", text: "980" } }).length, 3);
    assert.equal(run({ Count: { op: "gt", text: "2,020" } }).length, 2);
    assert.equal(run({ Count: { op: "between", n1: "1000", n2: "1500" } }).length, 5);
    assert.equal(run({ Count: { op: "between", n1: "", n2: "900" } }).length, 2);
    assert.equal(run({ Progress: { op: "between", n1: "50", n2: "80" } }).length, 5);
});

import { layoutColumnWidths } from "../src/layout";
const W = (set: number | null, est = 100, content = 80, shrinkable = false) => ({ set, est, content, shrinkable });
const total = (a: number[]) => Math.round(a.reduce((x, y) => x + y, 0));

test("sizing: equal splits the width, set columns keep theirs", () => {
    assert.deepEqual(layoutColumnWidths([W(null), W(null), W(null), W(null)], 1000, "equal"), [250, 250, 250, 250]);
    assert.deepEqual(layoutColumnWidths([W(400), W(null), W(null), W(null)], 1000, "equal"), [400, 200, 200, 200]);
    const many = layoutColumnWidths(Array.from({ length: 24 }, () => W(null)), 1840, "equal");
    assert.equal(many[0], 120);
    assert.equal(total(layoutColumnWidths([W(200), W(200)], 1000, "equal")), 1000);
});

test("sizing: grow spreads leftover across all columns, even when all are set", () => {
    const ws = layoutColumnWidths([W(200), W(200), W(200), W(200), W(200), W(200)], 1800, "grow");
    assert.deepEqual(ws.map(Math.round), [300, 300, 300, 300, 300, 300]);
    const mixed = layoutColumnWidths([W(100), W(null, 300)], 800, "grow");
    assert.deepEqual(mixed.map(Math.round), [200, 600]);
    const shrink = layoutColumnWidths([W(null, 400, 0, true), W(500)], 700, "grow");
    assert.deepEqual(shrink, [200, 500]);
});

test("sizing: content keeps content widths and leaves blank space", () => {
    const ws = layoutColumnWidths([W(null, 100, 90), W(250, 100, 70), W(null, 100, 30)], 2000, "content");
    assert.deepEqual(ws, [90, 250, 60]);
});

test("a Columns field tagged by a rule (rule based on itself) stays visible", () => {
    const cols: SourceColumn[] = COLS.map((c, i) => i === 4 ? { ...c, relatedObjects: { columnFormat: { c4_accent: [null], c0_bg: [null] } } } : c);
    const m = buildModel<number>({ columns: cols, rows: RAW, numberFormatter, dateFormatter: () => (d: Date) => d.toISOString() });
    assert.equal(m.columns.length, 10);
    assert.ok(m.columns.some(c => c.name === "Progress"));
    assert.equal(m.fxColumns.length, 1);
    // its values are numbers (rule inputs), never painted as colours
    assert.equal(m.rows[0].cells[m.columns[0].index].bg, undefined);
});

test("Show column off: hidden key shapes rows but is never drawn; slots keep their positions; hidden weight works", () => {
    const cols: SourceColumn[] = COLS.map((c, i) => {
        if (i === 0) return { ...c, objects: { columnFormat: { show: false } } };                 // ID = unique key, hidden
        if (i === 9) return { ...c, objects: { columnFormat: { show: false } } };                 // Count hidden (weight)
        if (i === 4) return { ...c, objects: { columnFormat: { total: "wavg", weightBy: "t.Count", displayAs: "bar" } } };
        return c;
    });
    const m = buildModel<number>({ columns: cols, rows: RAW, numberFormatter, dateFormatter: () => (d: Date) => d.toISOString(),
        visualObjects: { columnFormat: { c1_font: { solid: { color: "#123456" } } } } });
    assert.equal(m.allColumns.length, 10);
    assert.equal(m.columns.length, 8);
    assert.ok(!m.columns.some(c => c.name === "ID" || c.name === "Count"));
    assert.equal(m.rows.length, 15);                                   // every row stays separate
    const desc = m.columns.find(c => c.name === "Description")!;
    assert.equal(desc.slot, 1);                                        // well position, not visible position
    assert.equal(m.rows[0].cells[desc.index].font, "#123456");
    assert.equal(desc.type, "link");                                   // first VISIBLE column = auto ID link
    const prog = m.columns.find(c => c.name === "Progress")!;
    assert.equal(prog.weightCol?.name, "Count");                       // weight column may be hidden
    const w = computeTotal(m.rows, m.rows.map((_r, i) => i), prog, "wavg", prog.weightCol)!;
    assert.equal(Math.round(w * 100), 58);
    // copy uses visible columns only
    assert.ok(!buildTsv(m.rows, [0], m.columns).startsWith("ID"));
});

// ------------------------------------------------------------------ v1.7
import { buildLinkUrl, distinctValues, groupSpans } from "../src/layoutHelpers";
import { buildCsv, buildXlsx, buildXlsxParts, colRef, excelFormat, excelSerial, ExportInput } from "../src/exporter";
import { BASE } from "../src/themes";
import { unzipSync, strFromU8 } from "fflate";
import { writeFileSync } from "node:fs";

function v17Model() {
    const cols: SourceColumn[] = COLS.map((c, i) => {
        const cf: Record<string, unknown> = { ...(c.objects?.columnFormat ?? {}) };
        if (i === 6) cf.headerGroup = "Schedule";
        if (i === 5) cf.headerGroup = "Schedule";
        if (i === 0) cf.linkUrl = "https://app.example.com/project/{Discipline}/cwp/{value}";
        if (i === 3) cf.displayAs = "pill";
        return { ...c, objects: { columnFormat: cf } };
    });
    return buildModel<number>({ columns: cols, rows: RAW, numberFormatter, dateFormatter: () => (d: Date) => d.toISOString().slice(0, 10),
        visualObjects: { columnFormat: { c9_bg: { solid: { color: "#FADCD7" } } } } });
}

test("header groups: adjacent same label share a band; solo columns stay single", () => {
    const m = v17Model();
    const g = groupSpans(m.columns);
    assert.deepEqual(g.map(x => `${x.label || "-"}:${x.start}+${x.span}`), ["-:0+1", "-:1+1", "-:2+1", "-:3+1", "-:4+1", "Schedule:5+2", "-:7+1", "-:8+1", "-:9+1"]);
    // non-adjacent same label → two bands
    const cols = m.columns.map((c, i) => ({ ...c, group: i === 1 || i === 3 ? "X" : "" }));
    assert.equal(groupSpans(cols).filter(x => x.label === "X").length, 2);
});

test("link URL template: {value}, other columns, encoding, blanks, http only", () => {
    const m = v17Model();
    const id = m.columns[0];
    assert.equal(buildLinkUrl(id.linkUrl, id, m.rows[0], m.allColumns), "https://app.example.com/project/Civil/cwp/CWP-1000-CV-001");
    assert.equal(buildLinkUrl("https://x/{value}?q={Description}", id, m.rows[0], m.allColumns), "https://x/CWP-1000-CV-001?q=Underground%20foundations%2C%20Zone%20A");
    assert.equal(buildLinkUrl(id.linkUrl, id, m.rows[7], m.allColumns), null);          // Discipline blank → no link
    assert.equal(buildLinkUrl("javascript:alert({value})", id, m.rows[0], m.allColumns), null);
    assert.equal(buildLinkUrl("", id, m.rows[0], m.allColumns), null);
});

test("copy distinct values: unique, non-blank, shown order", () => {
    const m = v17Model();
    const disc = m.columns.find(c => c.name === "Discipline")!;
    assert.deepEqual(distinctValues(m.rows, m.rows.map((_r, i) => i), disc), ["Civil", "Piping", "Electrical", "Mechanical", "Instrumentation", "Structural"]);
    assert.deepEqual(distinctValues(m.rows, [3, 1, 2], disc), ["Piping", "Civil"]);
});

function exportInput(): ExportInput<number> {
    const m = v17Model();
    return {
        rows: m.rows, indices: m.rows.map((_r, i) => i), cols: m.columns, theme: BASE,
        groups: groupSpans(m.columns), frozen: 2, widths: m.columns.map(() => 120),
        sourceFormats: COLS.map(c => c.format),
        total: { label: "Total", kinds: m.columns.map(c => c.total), values: m.columns.map((c, i) => i === 9 ? 19810 : null) },
        linkFor: (col, row) => buildLinkUrl(col.linkUrl, col, row, m.allColumns), sheetName: "Work packages"
    };
}

test("CSV: raw values, ISO dates, quoting, BOM", () => {
    const csv = buildCsv(exportInput());
    const lines = csv.slice(1).split("\r\n");
    assert.ok(csv.startsWith("﻿ID,Description,"));
    assert.equal(lines[1].split(",")[0], "CWP-1000-CV-001");
    assert.ok(lines[1].includes('"Underground foundations, Zone A"'));
    assert.ok(lines[1].includes(",1,0,2026-08-14,"));                      // progress 1, delta 0, ISO date
    assert.ok(lines[1].endsWith(",1240"));
    assert.ok(lines[8].endsWith(","));                                      // blank count stays empty
});

test("Excel formats, serials, column refs", () => {
    const m = v17Model();
    const col = (n: string) => m.columns.find(c => c.name === n)!;
    assert.equal(excelFormat(col("Count"), "#,0"), '#,0;"−"#,0');
    assert.equal(excelFormat(col("Progress"), "0%"), '0%;"−"0%');
    assert.equal(excelFormat(col("Δ Week"), "0.0"), '"▲ +"0.0" pts";"▼ −"0.0" pts";0.0" pts"');
    assert.equal(excelFormat(col("Due"), undefined), "dd mmm yyyy");
    assert.equal(excelFormat(col("Description"), undefined), null);
    assert.equal(excelSerial(Date.UTC(2026, 7, 14)), 46248);
    assert.deepEqual([colRef(0), colRef(25), colRef(26), colRef(701)], ["A", "Z", "AA", "ZZ"]);
});

test("XLSX: valid zip, group band merged, frozen pane, data bar, hyperlink, total, fills", () => {
    const bytes = buildXlsx(exportInput());
    const files = unzipSync(bytes);
    assert.deepEqual(Object.keys(files).sort(), ["[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml"]);
    const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]);
    assert.ok(sheet.includes('<mergeCell ref="F1:G1"/>'));                  // Schedule band over Δ Week + Due
    assert.ok(sheet.includes('<mergeCell ref="A1:A2"/>'));                  // solo column spans both header rows
    assert.ok(sheet.includes('xSplit="2" ySplit="2"'));                     // 2 frozen columns, 2 header rows
    assert.ok(sheet.includes('type="dataBar"') && sheet.includes('sqref="E3:E17"'));
    assert.ok(sheet.includes("HYPERLINK(&quot;https://app.example.com/project/Civil/cwp/CWP-1000-CV-001&quot;"));
    assert.ok(sheet.includes('<autoFilter ref="A2:J17"/>'));
    assert.ok(sheet.includes('<row r="18">') && sheet.includes("<v>19810</v>"));
    const styles = strFromU8(files["xl/styles.xml"]);
    assert.ok(styles.includes('<fgColor rgb="FFFFFFFF"/>') || styles.includes('rgb="FFFFFFFF"')); // header fill (light header)
    assert.ok(sheet.includes('<color rgb="FF1C75B5"/>'));                   // data bar keeps the brand blue
    assert.ok(styles.includes('rgb="FFFADCD7"'));                           // Count background constant
    assert.ok(styles.includes('rgb="FFE3F2EC"'));                           // On track pill tint
    writeFileSync(".tmp/sample-export.xlsx", bytes);
    const parts = buildXlsxParts(exportInput());
    assert.ok(parts["xl/workbook.xml"].includes('name="Work packages"'));
});

// ------------------------------------------------------------------ v1.9 performance: model cache keys
import { cellSignature, sameRows } from "../src/modelCache";

test("model cache: display-only settings keep the signature; cell-affecting ones change it", () => {
    const base = cellSignature(COLS, {}, 100000);
    const withObj = (i: number, cf: Record<string, unknown>) => COLS.map((c, k) => k === i ? { ...c, objects: { columnFormat: { ...(c.objects?.columnFormat ?? {}), ...cf } } } : c);
    for (const cf of [{ width: 200 }, { wrap: true }, { alignment: "right" }, { total: "sum" }, { weightBy: "t.Count" }, { headerGroup: "X" }, { linkUrl: "https://x/{value}" }, { barMax: 5 }]) {
        assert.equal(cellSignature(withObj(1, cf), {}, 100000), base, JSON.stringify(cf));
    }
    for (const cf of [{ columnType: "status" }, { displayAs: "pill" }, { valueColors: "A=positive" }, { deltaSuffix: "pts" }, { show: false }, { iconName: "hse" }]) {
        assert.notEqual(cellSignature(withObj(1, cf), {}, 100000), base, JSON.stringify(cf));
    }
    assert.equal(cellSignature(COLS, { columnFormat: { sizing: "equal", frozen: 2 } }, 100000), base);       // whole-visual display-only
    assert.notEqual(cellSignature(COLS, { columnFormat: { c1_bg: { solid: { color: "#FFF" } } } }, 100000), base); // slot constant
    assert.notEqual(cellSignature(COLS, {}, 30000), base);                                                       // row limit
    const fx = COLS.map((c, i) => i === 2 ? { ...c, relatedObjects: { columnFormat: { c2_bg: [null] } } } : c);
    assert.notEqual(cellSignature(fx, {}, 100000), base);                                                       // fx tag
});

test("model cache: sameRows is exact", () => {
    const a = RAW.map(r => [...r]);
    const b = RAW.map(r => [...r]);
    assert.ok(sameRows(a, b));
    b[14][9] = 1291;
    assert.ok(!sameRows(a, b));                                                        // last cell differs
    assert.ok(!sameRows(a, b.slice(0, 14)));
    const d1 = [[new Date(Date.UTC(2026, 0, 1))]], d2 = [[new Date(Date.UTC(2026, 0, 1))]], d3 = [[new Date(Date.UTC(2026, 0, 2))]];
    assert.ok(sameRows(d1, d2));
    assert.ok(!sameRows(d1, d3));
    assert.ok(!sameRows(null, a));
});

test("Total rows measure (v2.2) is never a table or tooltip column", () => {
    const cols: SourceColumn[] = [...COLS, { displayName: "Total rows", queryName: "m.Total", roles: { totalRows: true }, type: { numeric: true } }];
    const m = buildModel<number>({ columns: cols, rows: RAW.map(r => [...r, 12431]), numberFormatter, dateFormatter: () => (d: Date) => d.toISOString() });
    assert.equal(m.allColumns.length, 10);
    assert.equal(m.tooltipColumns.length, 0);
    assert.ok(!m.allColumns.some(c => c.name === "Total rows"));
});

import { cssVars, resolveTheme, roleColors } from "../src/themes";

test("theme mode: light unchanged, dark swaps neutrals + re-tints, transparent clears the card only", () => {
    const light = resolveTheme();
    assert.equal(light.surface, "#FFFFFF");
    assert.equal(cssVars(light)["--card"], "#FFFFFF");
    assert.deepEqual(roleColors(light, "positive"), BASE.status.positive);
    assert.equal(roleColors(light, "primary").tint, roleColors(resolveTheme({}, "bogus"), "primary").tint);

    const dark = resolveTheme({}, "dark");
    assert.equal(dark.mode, "dark");
    assert.equal(cssVars(dark)["--card"], dark.surface);
    assert.notEqual(dark.surface, "#FFFFFF");
    assert.equal(dark.primary, "#FFFFFF");                                       // no default blue: white in Dark
    assert.equal(light.primary, "#14212E");                                      // ... near-black in Light
    assert.equal(roleColors(dark, "primary").solid, "#1C75B5");                  // data colour role keeps the brand blue
    const pos = roleColors(dark, "positive");
    assert.equal(pos.solid, light.status.positive.solid);
    assert.notEqual(pos.tint, light.status.positive.tint);

    const tr = resolveTheme({ primary: "#123456" }, "transparent");
    assert.equal(cssVars(tr)["--card"], "transparent");
    assert.equal(tr.surface, dark.surface);
    assert.notEqual(tr.primary, "#123456");                                     // too dark for links on the dark surface → lifted
});

test("column headers: follow Mode by default, unified override, auto-contrast text", () => {
    const light = resolveTheme();
    assert.equal(light.hdrBg, light.surface);
    assert.equal(light.hdrFg, light.ink);
    const dark = resolveTheme({}, "dark");
    assert.equal(dark.hdrBg, dark.surface);
    const tr = resolveTheme({}, "transparent");
    assert.equal(tr.hdrBg, tr.canvas);                                          // opaque: rows scroll under the sticky header
    assert.equal(cssVars(tr)["--hdrBg"], tr.canvas);
    const yellow = resolveTheme({ headerBg: "#FED141" }, "dark");
    assert.equal(yellow.hdrBg, "#FED141");
    assert.equal(yellow.hdrFg, "#14212E");                                       // dark text on a light header
    assert.equal(resolveTheme({ headerBg: "#FED141", headerFont: "#FF0000" }).hdrFg, "#FF0000");
    assert.equal(resolveTheme({ headerBg: "nope" }).hdrBg, light.hdrBg);
});

import { fontSizeOf } from "../src/dataModel";

test("per-column text size: 0 / blank / junk inherit, others clamp to 8-40 px", () => {
    assert.equal(fontSizeOf(0), undefined);
    assert.equal(fontSizeOf(undefined), undefined);
    assert.equal(fontSizeOf("abc"), undefined);
    assert.equal(fontSizeOf(-3), undefined);
    assert.equal(fontSizeOf(18), 18);
    assert.equal(fontSizeOf(3), 8);
    assert.equal(fontSizeOf(99), 40);
    const m = buildModel({
        columns: [{ displayName: "A", queryName: "t.A", roles: { values: true }, type: { text: true }, objects: { columnFormat: { headerFontSize: 20, valueFontSize: 0 } } }],
        rows: [["x"]], numberFormatter: () => (v: number) => String(v), dateFormatter: () => (d: Date) => String(d)
    } as never);
    assert.equal(m.columns[0].headerFontSize, 20);
    assert.equal(m.columns[0].valueFontSize, undefined);
});

test("null entries in table.columns are dropped with their cells", () => {
    const a = { displayName: "A", roles: { values: true } }, b = { displayName: "B", roles: { values: true } };
    const t = { columns: [a, null, b], rows: [[1, "x", 2], [3, "y", 4]] };
    const out = dropNullColumns(t)!;
    assert.deepEqual(out.columns, [a, b]);
    assert.deepEqual(out.rows!.map(r => [...r]), [[1, 2], [3, 4]]);
    const clean = { columns: [a], rows: [[1]] };
    assert.equal(dropNullColumns(clean), clean);
    assert.equal(dropNullColumns(undefined), undefined);
});
