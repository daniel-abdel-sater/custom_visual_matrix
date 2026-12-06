import { test } from "node:test";
import assert from "node:assert/strict";
import { buildModel, indicatorValues, ModelOptions } from "../src/model";
import { allocateCells, cellPosition, computeLayout, legendContentHeight, waffleGrid, placeBlock } from "../src/layout";
import { ENUMS } from "../src/enums";
import { cellPctText, formatChange, formatPct, labelColorOn } from "../src/format";

// eslint-free fake dataView pieces: only the fields the model reads.
const col = (role: string, values: unknown[], extra: Record<string, unknown> = {}) =>
    ({ source: { roles: { [role]: true }, displayName: role.toUpperCase(), queryName: "Sum(" + role + ")" }, values, ...extra });

const opts = (o: Partial<ModelOptions> = {}): ModelOptions => ({
    sort: "valueDesc", maxItems: 30, reduced: false,
    idFor: (i) => ({ i } as never), colorFor: (i, k) => "#" + k,
    formatCategory: (v) => String(v), formatColumn: (_c, v) => String(v), ...o
});

const cat = (names: unknown[], values: unknown[], more: object[] = [], vExtra: Record<string, unknown> = {}) => ({
    categories: [{ source: { displayName: "Region" }, values: names }],
    values: [col("values", values, vExtra), ...more]
}) as never;

test("legend: shares, sort desc, totals, comparison", () => {
    const vm = buildModel(cat(["A", "B", "C"], [10, 30, 60], [col("comparison", [5, 30, 40])]), opts())!;
    assert.deepEqual(vm.items.map(i => i.key), ["C", "B", "A"]);
    assert.equal(vm.total, 100);
    assert.equal(vm.items[0].share, 0.6);
    assert.equal(vm.totalComparison, 75);
    assert.equal(vm.legendFieldName, "Region");
    assert.equal(vm.hasLegend, true);
});

test("negatives and blanks are skipped, zeros dropped silently", () => {
    const vm = buildModel(cat(["A", "B", "C", "D"], [10, -5, null, 0]), opts())!;
    assert.deepEqual(vm.items.map(i => i.key), ["A"]);
    assert.equal(vm.skipped, 2);
    assert.equal(vm.items[0].share, 1);
});

test("no legend: one item named after the measure, target read", () => {
    const vm = buildModel({ values: [col("values", [80]), col("target", [100])] } as never, opts())!;
    assert.equal(vm.items.length, 1);
    assert.equal(vm.items[0].name, "VALUES");
    assert.equal(vm.target, 100);
    assert.equal(vm.hasLegend, false);
});

test("no Values bound → null (landing page)", () => {
    assert.equal(buildModel({ values: [col("comparison", [1])] } as never, opts()), null);
    assert.equal(buildModel(undefined, opts()), null);
});

test("highlights", () => {
    const vm = buildModel(cat(["A", "B"], [10, 20], [], { highlights: [null, 20] }), opts())!;
    assert.equal(vm.hasHighlights, true);
    assert.deepEqual(vm.items.map(i => [i.key, i.highlighted]), [["B", true], ["A", false]]);
});

test("sorting modes", () => {
    const c = () => cat(["A", "B", "C"], [20, 10, 30]);
    assert.deepEqual(buildModel(c(), opts({ sort: "valueAsc" }))!.items.map(i => i.key), ["B", "A", "C"]);
    assert.deepEqual(buildModel(c(), opts({ sort: "dataOrder" }))!.items.map(i => i.key), ["A", "B", "C"]);
});

test("max items keeps the largest N, 0 = all", () => {
    const names = Array.from({ length: 40 }, (_, i) => "N" + i);
    const vals = names.map((_, i) => i + 1);
    const top = buildModel(cat(names, vals), opts({ maxItems: 30, sort: "dataOrder" }))!;
    assert.equal(top.items.length, 30);
    assert.equal(top.truncated, true);
    assert.equal(top.items[0].key, "N10");
    const all = buildModel(cat(names, vals), opts({ maxItems: 0 }))!;
    assert.equal(all.items.length, 40);
    assert.equal(all.truncated, false);
});

test("indicator: selection sums value and comparison, falls back to total", () => {
    const vm = buildModel(cat(["A", "B", "C"], [10, 30, 60], [col("comparison", [5, 30, 40])]), opts())!;
    assert.deepEqual(indicatorValues(vm, new Set(["A", "C"]), true), { value: 70, comparison: 45, names: ["C", "A"] });
    assert.equal(indicatorValues(vm, new Set(), true).value, 100);
    assert.equal(indicatorValues(vm, new Set(["A"]), false).value, 100);
});

test("allocateCells adds up exactly", () => {
    assert.deepEqual(allocateCells([1 / 3, 1 / 3, 1 / 3], 100), [34, 33, 33]);
    for (const total of [25, 100, 400, 50]) {
        const shares = [0.4567, 0.2311, 0.1, 0.0099, 0.2023];
        assert.equal(allocateCells(shares, total).reduce((a, b) => a + b, 0), total);
    }
    assert.deepEqual(allocateCells([0.999, 0.001], 100), [100, 0]);
    assert.deepEqual(allocateCells([], 100), []);
});

test("cellPosition: directions and corners", () => {
    assert.deepEqual(cellPosition(12, 10, 10, "rows", "topLeft"), { row: 1, col: 2 });
    assert.deepEqual(cellPosition(12, 10, 10, "columns", "topLeft"), { row: 2, col: 1 });
    assert.deepEqual(cellPosition(12, 10, 10, "snake", "topLeft"), { row: 1, col: 7 });
    assert.deepEqual(cellPosition(0, 10, 10, "rows", "bottomLeft"), { row: 9, col: 0 });
    // every index maps to a distinct cell
    for (const dir of ["rows", "columns", "snake"] as const) {
        const seen = new Set<string>();
        for (let n = 0; n < 7 * 13; n++) { const p = cellPosition(n, 7, 13, dir, "bottomLeft"); seen.add(p.row + ":" + p.col); }
        assert.equal(seen.size, 91);
    }
});

test("waffleGrid fits the area and reduces under 4 px", () => {
    for (const [w, h] of [[300, 200], [2560, 1440], [180, 90]]) for (const r of [5, 13, 20]) for (const c of [5, 20]) for (const g of [0, 16]) {
        const gr = waffleGrid(w, h, r, c, g);
        if (!gr.reduced) { assert.ok(gr.w <= w && gr.h <= h, `${w}x${h} ${r}x${c} g${g}`); assert.ok(gr.cell >= 4); }
    }
    const tiny = waffleGrid(100, 60, 20, 20, 6);
    assert.equal(tiny.reduced, true);
    assert.equal(tiny.rows * tiny.cols, 50);
});

test("layout: legend regions never overlap the chart", () => {
    for (const position of ["right", "left", "top", "bottom"] as const) for (const [W, H] of [[300, 200], [800, 500], [2560, 1440]]) {
        const l = computeLayout({ width: W, height: H, chartPct: 0, legend: { show: true, position, align: "middle", widthPct: 60, contentHeight: 900, minHeight: 0 } });
        const a = l.legend!, b = l.chart;
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h && b.w > 0 && b.h > 0;
        assert.equal(overlap, false, `${position} ${W}x${H}`);
        assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= W && a.y + a.h <= H);
    }
    assert.equal(computeLayout({ width: 300, height: 200, chartPct: 0, legend: { show: true, position: "bottom", align: "middle", widthPct: 60, contentHeight: 300, minHeight: 90 } }).legend, null);
    assert.equal(computeLayout({ width: 150, height: 100, chartPct: 0, legend: { show: true, position: "bottom", align: "middle", widthPct: 60, contentHeight: 100, minHeight: 0 } }).legend, null);
});

test("layout: chart size % splits the container, the legend gets the rest", () => {
    const leg = (position: "right" | "bottom") => ({ show: true, position, align: "middle" as const, widthPct: 60, contentHeight: 200, minHeight: 0 });
    const r = computeLayout({ width: 1032, height: 600, chartPct: 70, legend: leg("right") });   // inner 1000, gap 24 → 976 split
    assert.equal(Math.round(r.chart.w), Math.round(976 * 0.7));
    assert.equal(Math.round(r.legend!.w), Math.round(976 * 0.3));
    const b = computeLayout({ width: 800, height: 632, chartPct: 70, legend: leg("bottom") });    // inner h 600 → 576 split
    assert.equal(Math.round(b.chart.h), Math.round(576 * 0.7));
    assert.equal(Math.round(b.legend!.h), Math.round(576 * 0.3));
    assert.equal(b.legend!.scroll, true);                                                      // 200 px of rows in 173 px
});

test("placeBlock alignment on the cross axis", () => {
    const chart = { x: 0, y: 0, w: 400, h: 200 };
    assert.deepEqual(placeBlock(chart, 100, 100, "start", false), { x: 0, y: 50, w: 100, h: 100 });
    assert.deepEqual(placeBlock(chart, 100, 100, "end", true), { x: 150, y: 100, w: 100, h: 100 });
});

test("legend content height counts header, rows, total", () => {
    const m = { inline: false, showHeaders: true, showTotal: true, showPercent: true, shareBar: true, headerFont: 12, nameFont: 17, pctFont: 15, valueFont: 18 };
    assert.equal(legendContentHeight(m, 4, false), 36 + 5 * 51);
});

test("formatting helpers", () => {
    assert.equal(formatPct(0.4567), "46%");
    assert.equal(formatPct(0.004), "0.4%");
    assert.deepEqual(formatChange(112.4, 100, "vs PY"), { text: "▲ 12.4% vs PY", good: true });
    assert.equal(formatChange(10, 0, "x"), null);
    assert.equal(formatChange(80, 100, "")!.text, "▼ 20.0%");
    assert.equal(labelColorOn("#ffffff"), "#0b1220");
    assert.equal(labelColorOn("#1e3a8a"), "#ffffff");
    assert.equal(cellPctText(100), "1%");
    assert.equal(cellPctText(400), "0.25%");
    assert.equal(cellPctText(300), "0.33%");
});

test("capabilities.json declares every settings slice and dropdown item", () => {
    const fs = require("fs") as typeof import("fs");
    const caps = JSON.parse(fs.readFileSync(__dirname + "/../../../capabilities.json", "utf8"));
    const src = fs.readFileSync(__dirname + "/../../../src/settings.ts", "utf8");
    let cards = 0;
    for (const [, body, card] of src.matchAll(/class \w+Card extends Card \{([\s\S]*?)name = "(\w+)"/g)) {
        cards++;
        for (const [, name] of body.matchAll(/(?:toggle|slider|num|text|color)\("(\w+)"/g)) assert.ok(caps.objects[card]?.properties[name], `${card}.${name}`);
        for (const [, c, name] of body.matchAll(/dropdown\("(\w+)", "(\w+)"/g)) {
            assert.equal(c, card);
            assert.deepEqual(caps.objects[card].properties[name].type.enumeration, ENUMS[`${card}.${name}`], `${card}.${name}`);
        }
    }
    assert.equal(cards, 8);
    assert.ok(caps.objects.dataPoint.properties.fill);
});
