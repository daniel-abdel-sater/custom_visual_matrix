// Tick-spacing check: runs the real niceStep + generateTicks from RenderManager.ts
// at the POC sizes. Run: node test/ticks.check.js
const fs = require("fs"), path = require("path"), ts = require("typescript");
const src = fs.readFileSync(path.join(__dirname, "../src/managers/RenderManager.ts"), "utf8").replace(/\r\n/g, "\n");
const grab = name => src.slice(src.indexOf(`function ${name}(`), src.indexOf("\n}\n", src.indexOf(`function ${name}(`)) + 2);
const code = ["niceStep", "generateTicks", "formatTick", "renderNumberTick"].map(grab).join("\n")
    + "\nmodule.exports = { generateTicks };";
const js = ts.transpileModule(code, { compilerOptions: { target: "ES2019", module: "commonjs" } }).outputText;
const m = { exports: {} };
new Function("module", "exports", "fmtVal", js)(m, m.exports, v => String(v));
const { generateTicks } = m.exports;
const ok = (c, msg) => { if (!c) { console.error("FAIL", msg); process.exit(1); } console.log("ok  ", msg); };

// POC data: X = 0..420, range padded 5% each side (resolveXRange).
const xs = [0, 420];
const parsed = { xType: "number", xCategoryOrder: [], formats: {}, bubbles: xs.map(x => ({ x })) };
const effMin = -21, effMax = 441;
const labelW = (s, fs) => s.length * fs * 0.6;   // Segoe UI digits ≈ 0.55em; 0.6 is conservative

function run(name, plotW, tickFs, zoom = 1) {
    const w = plotW * zoom;
    // Same sizing as renderValueAxisHorizontal (widest of the 8-tick sample).
    const widest = Math.max(...generateTicks(parsed, effMin, effMax, 8).map(t => labelW(t.label, tickFs)));
    const target = Math.max(2, Math.floor(w / (widest + tickFs * 2)));
    const ticks = generateTicks(parsed, effMin, effMax, target);
    const px = v => ((v - effMin) / (effMax - effMin)) * w;
    const step = ticks[1].pos - ticks[0].pos;
    let minGap = Infinity;
    for (let i = 1; i < ticks.length; i++) {
        const gap = px(ticks[i].pos) - px(ticks[i - 1].pos) - (labelW(ticks[i].label, tickFs) + labelW(ticks[i - 1].label, tickFs)) / 2;
        minGap = Math.min(minGap, gap);
    }
    console.log(`${name}: step ${step}, ${ticks.length} ticks, first ${ticks[0].label}, min gap ${minGap.toFixed(1)}px`);
    ok(minGap >= tickFs * 2 - 0.01, `${name}: labels keep a >= 2em gap`);
    ok(ticks[0].pos >= 0, `${name}: no negative tick`);
    return step;
}
// 2384×1048 tile: scale ≈ 2 → tick font 20px; plot ≈ 1650px after legend + lane gutter.
const big = run("2384x1048", 1650, 20);
ok(big >= 20 && big <= 50, "2384x1048: step between 20 and 50");
// 600×400 tile: scale 0.5 → tick font 5px; plot ≈ 350px. Also check a 10px font (Fixed scale 1).
run("600x400", 350, 5);
run("600x400 fixed scale", 350, 10);
// Zoom 3× at 2384: more ticks, smaller step, same gap rule.
const zoomed = run("2384x1048 zoom 3x", 1650, 20, 3);
ok(zoomed < big, "zoom re-spaces ticks to a finer step");
// Negative data keeps negative ticks.
const neg = { ...parsed, bubbles: [{ x: -50 }, { x: 50 }] };
ok(generateTicks(neg, -55, 55, 10)[0].pos < 0, "negative data still gets negative ticks");
