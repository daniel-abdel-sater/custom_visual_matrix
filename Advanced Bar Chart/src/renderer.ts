"use strict";

import { ViewModel, ViewPill, ViewRow } from "./model";
import { LevelFlags, Settings, THEMES } from "./settings";
import { createIndicatorSvg } from "./indicators";
import { rankBadge } from "./rankStyles";

/** Re-rank animation length; must match the transitions in visual.less (parent §P17). */
const ANIMATION_MS = 550;
/** Above this many rows the card redraws without animating (measuring every row costs more than it shows). */
const ANIMATE_MAX_ROWS = 300;
/** Every part shown: a row outside Grouped display. */
const ALL_PARTS: LevelFlags = { bar: true, label: true, value: true, percent: true, detail: true, color: "", valueColor: "" };

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

/**
 * Settings that only change colours / sizes are pushed as CSS variables on every update
 * (parent §P26 / §P33), so they never depend on a DOM rebuild.
 */
export function applyStyle(root: HTMLElement, s: Settings): void {
    const c = s.colors;
    const vars: Record<string, string> = {
        "--rb-font": `"${s.font}", "Segoe UI", wf_segoe-ui_normal, helvetica, arial, sans-serif`,
        "--rb-bg": c.bg,
        // Text drawn on a solid fill: the card background, or the dark one when the card has none (Transparent).
        "--rb-ink": c.bg === "transparent" ? THEMES.dark.bg : c.bg, "--rb-border": s.border ? c.border : "transparent", "--rb-title": c.title, "--rb-sub": c.sub, "--rb-subtitle": c.subtitle,
        "--rb-divider": c.divider, "--rb-other": c.other, "--rb-accent": c.accent, "--rb-focus": c.focus,
        "--rb-legend-color": s.legend.textColor, "--rb-legend-size": `${s.legend.fontSize}px`,
        "--rb-cat": c.cat, "--rb-val": c.val, "--rb-pct": c.pct, "--rb-track": s.bars.showTrack ? c.track : "transparent",
        "--rb-bar": c.bar, "--rb-negative": c.negative, "--rb-good": c.good, "--rb-bad": c.bad, "--rb-neutral": c.neutral,
        "--rb-plain": c.plain, "--rb-target": c.target, "--rb-avg": c.avg, "--rb-cmp-color": c.outline, "--rb-foot-color": c.foot, "--rb-foot-right": c.footRight,
        "--rb-cmp-width": `${s.compare.outlineWidth}px`, "--rb-cmp-style": s.compare.outlineStyle,
        "--rb-radius": `${s.radius}px`, "--rb-pad": `${s.padding}px`,
        "--rb-title-size": `${s.titleSize}px`, "--rb-sub-size": `${s.subtitleSize}px`, "--rb-cat-size": `${s.category.fontSize}px`,
        "--rb-val-size": `${s.valueLabel.fontSize}px`, "--rb-pct-size": `${s.percentLabel.fontSize}px`,
        "--rb-det-size": `${s.detail.fontSize}px`, "--rb-foot-size": `${s.footer.fontSize}px`,
        "--rb-bar-h": `${s.bars.height}px`, "--rb-bar-r": `${s.bars.radius}px`, "--rb-gap": `${s.bars.rowGap}px`, "--rb-group-gap": `${s.bars.groupGap}px`,
        "--rb-bar-label-color": s.bars.labelColor, "--rb-bar-label-size": `${s.bars.labelSize}px`,
        "--rb-label-w": `${s.category.labelWidth}px`, "--rb-target-w": `${s.target.width}px`, "--rb-min-w": `${s.bars.minWidth}px`,
        "--rb-label-gap": `${Math.round(4 + s.bars.height * 0.25)}px`, "--rb-seg-gap": `${s.legend.segmentGap}px`,
        "--rb-indent": `${s.category.indent}px`,
        "--rb-title-weight": s.titleBold ? "700" : "400",
        "--rb-cat-weight": s.category.bold ? "700" : "400",
        // Group rows stay heavier than their children, so bold lifts both.
        "--rb-group-weight": s.category.bold ? "700" : "600",
        "--rb-val-weight": s.valueLabel.bold ? "700" : "400",
        "--rb-foot-weight": s.footer.bold ? "700" : "400",
        "--rb-foot-right-weight": s.footer.bold ? "700" : "600"
    };
    for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
}

function buildLegend(items: ViewModel["legend"], position: string): HTMLElement {
    const legend = el("div", `rb-legend rb-legend-${position}`);
    for (const item of items) {
        const entry = el("span");
        const swatch = el("i");
        swatch.style.setProperty("--rb-c", item.color);
        entry.append(swatch, item.label);
        if (item.seriesKey) {
            entry.className = item.alt ? "rb-legend-item rb-alt" : "rb-legend-item"; // selects the Legend member
            entry.dataset.series = item.seriesKey;
            entry.tabIndex = 0;
            entry.setAttribute("role", "button");
            entry.setAttribute("aria-label", `Select ${item.label}`);
        }
        legend.append(entry);
    }
    return legend;
}

function buildDetail(row: ViewRow, s: Settings): HTMLElement {
    const chip = el("span", "rb-det");
    const d = row.detail;
    if (!d) return chip;
    chip.title = d.text;
    chip.classList.add(`rb-det-${d.state}`);
    const chipPill = s.detail.pill;
    if (chipPill.shape !== "none") chip.classList.add("rb-pill");
    if (chipPill.shape !== "none" && chipPill.solid) chip.classList.add("rb-solid");
    if (chipPill.shape === "square") chip.classList.add("rb-sq");
    if (d.svg) chip.append(createIndicatorSvg(d.svg));
    else if (d.glyph) chip.append(el("span", "rb-glyph", d.glyph));
    chip.append(d.text);
    return chip;
}

function buildTrack(row: ViewRow, s: Settings): HTMLElement {
    const clustered = s.legend.stackMode === "clustered" && !!row.segments;
    const track = el("div", clustered ? "rb-track rb-cluster" : "rb-track");
    if (clustered && row.segments) {
        track.style.setProperty("--rb-series-count", String(row.segments.length));
        for (const sg of row.segments) {
            const lane = el("div", "rb-cluster-lane");
            const member = el("div", sg.alt ? "rb-cluster-bar rb-seg rb-alt" : "rb-cluster-bar rb-seg");
            member.dataset.series = sg.seriesKey;
            member.style.left = `${sg.left * 100}%`;
            member.style.width = `${sg.width * 100}%`;
            member.style.setProperty("--rb-c", sg.color);
            if (sg.highlight !== null) {
                member.classList.add("rb-ghost");
                const lit = el("div", "rb-lit");
                lit.style.width = `${sg.highlight * 100}%`;
                member.append(lit);
            }
            lane.append(member);
            track.append(lane);
        }
    }
    const bar = el("div", row.barLeft < row.zero ? "rb-bar rb-neg" : "rb-bar");
    bar.style.left = `${row.barLeft * 100}%`;
    bar.style.width = `${row.barWidth * 100}%`; // plain % (min width in CSS) so it can transition
    bar.style.setProperty("--rb-c", row.barColor);
    if (row.segments && !clustered) {
        // Legend bound: the bar is a stack of member segments, each with its own colour and highlight.
        bar.classList.add("rb-stack");
        for (const sg of row.segments) {
            const seg = el("div", sg.alt ? "rb-seg rb-alt" : "rb-seg");
            seg.dataset.series = sg.seriesKey;
            seg.style.flexGrow = String(sg.frac);
            seg.style.setProperty("--rb-c", sg.color);
            if (sg.highlight !== null) {
                seg.classList.add("rb-ghost");
                const lit = el("div", "rb-lit");
                lit.style.width = `${sg.highlight * 100}%`;
                seg.append(lit);
            }
            bar.append(seg);
        }
    } else if (row.highlight !== null) {
        // Cross-highlight from another visual: full bar fades, the highlighted part keeps the bar colour.
        bar.classList.add("rb-ghost");
        const lit = el("div", row.barLeft < row.zero ? "rb-lit rb-lit-neg" : "rb-lit");
        lit.style.width = `${row.highlight * 100}%`;
        bar.append(lit);
    }
    if (!clustered) track.append(bar);
    if (row.zero > 0) {
        const zero = el("div", "rb-zero");
        zero.style.left = `${row.zero * 100}%`;
        track.append(zero);
    }
    if (row.outline) {
        const outline = el("div", "rb-cmp");
        outline.style.left = `${row.outline.left * 100}%`;
        outline.style.width = `${row.outline.width * 100}%`;
        track.append(outline);
    }
    if (row.targetPos !== null) {
        const target = el("div", "rb-target");
        target.style.left = `${row.targetPos * 100}%`;
        track.append(target);
    }
    return track;
}

type ColumnKey = "value" | "percent" | "detail" | "target" | "compare";

const CELL_CLASS: Record<ColumnKey, string> = {
    value: "rb-val", percent: "rb-pct", detail: "rb-det", target: "rb-tgt", compare: "rb-cmpv"
};

/** Every label that is on, in column order, with where the author put it. */
function labelPlan(vm: ViewModel, s: Settings): { key: ColumnKey; right: boolean }[] {
    const labels: [ColumnKey, boolean, string][] = [
        ["value", s.valueLabel.show, s.valueLabel.position],
        ["percent", s.percentLabel.show, s.percentLabel.position],
        ["detail", s.detail.show && vm.hasDetail, s.detail.position],
        ["target", vm.hasTarget && s.target.showValue, s.target.position],
        ["compare", vm.hasCompare && s.compare.showValue, s.compare.position]
    ];
    return labels.filter(([, shown]) => shown).map(([key, , position]) => ({ key, right: position === "right" }));
}

/** Whether this Axis level draws the label at all (Format → Levels; Target and Compare follow every level). */
function shownAtLevel(key: ColumnKey, lv: LevelFlags): boolean {
    return key === "value" ? lv.value : key === "percent" ? lv.percent : key === "detail" ? lv.detail : true;
}

function buildCell(key: ColumnKey, row: ViewRow, s: Settings): HTMLElement {
    if (key === "detail") return buildDetail(row, s);
    const text = key === "value" ? row.valueText : key === "percent" ? row.percentText
        : key === "target" ? row.targetText : row.compareText;
    const cell = el("span", CELL_CLASS[key], text);
    if (text) cell.title = text;
    return cell;
}

/** The Extra fields on each side of the bar, in well order. */
function extraPlan(vm: ViewModel, s: Settings): { before: number[]; after: number[] } {
    const before: number[] = [], after: number[] = [];
    vm.extraCols.forEach((col, i) => ((s.extras[i]?.position === "before" ? before : after).push(i)));
    return { before, after };
}

/** A badge's colours land inline: they can change per row, so they can't live on the rows container. */
function paintPill(node: HTMLElement, pill: ViewPill | null): void {
    if (!pill) return;
    node.classList.add("rb-badge");
    if (pill.shape === "square") node.classList.add("rb-sq");
    node.style.background = pill.solid ? pill.fill : `color-mix(in srgb, ${pill.fill} 16%, transparent)`;
    if (pill.text) node.style.color = pill.text;
}

function buildExtra(i: number, row: ViewRow): HTMLElement {
    const x = row.extras[i];
    const cell = el("span", `rb-x rb-x${i + 1}`, x?.text ?? "");
    if (!x) return cell;
    if (x.text) cell.title = x.text; // the whole value, when the column cuts it short
    if (x.color) cell.style.color = x.color; // fx colour for this row
    paintPill(cell, x.pill);
    return cell;
}

function buildLegendValue(i: number, row: ViewRow): HTMLElement {
    return el("span", "rb-lv", row.legendValues[i] ?? "");
}

function buildRow(row: ViewRow, vm: ViewModel, s: Settings, plan: { key: ColumnKey; right: boolean }[], grid: boolean,
    extras: { before: number[]; after: number[] }, legendValues: { before: number[]; after: number[] }): HTMLElement {
    const r = el("div", `rb-row${row.isOther ? " rb-other" : ""}${row.isGroup ? " rb-group" : ""}${row.groupStart ? " rb-group-start" : ""}`);
    r.tabIndex = -1;
    r.dataset.key = row.key;
    r.dataset.zero = String(row.zero);
    // Grouped display: what this level shows (Format → Levels) and how far it is indented.
    const level = s.levels[Math.min(row.depth, s.levels.length - 1)] ?? s.levels[0];
    const lv = vm.grouped ? level : ALL_PARTS;
    if (vm.grouped) r.style.setProperty("--rb-depth", String(row.depth));
    r.setAttribute("role", "option");
    r.setAttribute("aria-label", row.ariaLabel);
    // Only write a row variable when fx or Grouped-level styling really overrides the card-level colour.
    // Writing the flat-mode LevelFlags placeholder ("") would mask the saved root colour with an empty CSS variable.
    const tc = row.textColors;
    const catColor = tc.cat ?? (vm.grouped ? level.color : undefined);
    const valueColor = tc.val ?? (vm.grouped ? level.valueColor : undefined);
    if (catColor) r.style.setProperty("--rb-cat", catColor);
    if (valueColor) r.style.setProperty("--rb-val", valueColor);
    if (tc.pct) r.style.setProperty("--rb-pct", tc.pct);
    if (tc.plain) r.style.setProperty("--rb-plain", tc.plain);

    const name = el("span", "rb-name");
    const showName = !vm.singleBar || s.bars.showLabel;
    const badge = !showName || row.isOther ? null : rankBadge(s.category.rankStyle, row.rank);
    if (badge) name.append(badge);
    if (lv.label && showName) {
        const label = el("span", "rb-label", row.label);
        paintPill(label, row.catPill);
        name.append(label);
    }
    if (showName && row.rankMove) name.append(el("span", `rb-move rb-move-${row.rankMove.state}`, row.rankMove.text));
    if (showName) name.title = row.label;

    // Column cells keep their place when a level hides them, so the grid stays lined up.
    const above: HTMLElement[] = [];
    const cells: HTMLElement[] = [];
    for (const { key, right } of plan) {
        const draw = shownAtLevel(key, lv);
        if (right) cells.push(draw ? buildCell(key, row, s) : el("span", CELL_CLASS[key]));
        else if (draw) above.push(buildCell(key, row, s));
    }
    const track = lv.bar && !row.blank ? buildTrack(row, s) : null;

    if (grid) {
        // One line: name, then the bar (with any label kept above it), then a cell per column.
        const barCell = el("div", "rb-barcell");
        if (above.length) {
            const line = el("div", "rb-abovebar");
            line.append(...above);
            barCell.append(line);
        }
        barCell.append(track ?? el("span", "rb-track-empty"));
        r.append(name, ...extras.before.map(i => buildExtra(i, row)), ...legendValues.before.map(i => buildLegendValue(i, row)),
            barCell, ...legendValues.after.map(i => buildLegendValue(i, row)), ...cells,
            ...extras.after.map(i => buildExtra(i, row)));
    } else {
        const head = el("div", "rb-rhead");
        const right = el("span", "rb-metrics");
        right.append(...above);
        head.append(name, right);
        if (name.childNodes.length || above.length) r.append(head);
        if (track) r.append(track);
        else r.classList.add("rb-nobar");
    }
    return r;
}

interface RowSnapshot { top: number; left: string; width: string }

/** Where each bar was before a rebuild; null when nothing was drawn (the bars then grow in). */
function snapshotRows(root: HTMLElement): Map<string, RowSnapshot> | null {
    const rows = Array.from(root.querySelectorAll<HTMLElement>(".rb-row"));
    if (!rows.length) return null;
    return new Map(rows.map(r => {
        const bar = r.querySelector<HTMLElement>(".rb-bar");
        return [r.dataset.key ?? "", { top: r.getBoundingClientRect().top, left: bar?.style.left ?? "", width: bar?.style.width ?? "" }];
    }));
}

/**
 * FLIP: rows start where they were and slide to their new rank while bars resize; new rows fade in.
 * On the first draw the bars grow out of the zero line.
 */
function animateRows(rowsEl: HTMLElement, before: Map<string, RowSnapshot> | null): void {
    const rows = Array.from(rowsEl.querySelectorAll<HTMLElement>(".rb-row"));
    if (!rows.length || rows.length > ANIMATE_MAX_ROWS) return;
    // Read every position first, then write (one layout pass).
    const plan = rows.map(r => ({ r, bar: r.querySelector<HTMLElement>(".rb-bar"), top: r.getBoundingClientRect().top, was: before?.get(r.dataset.key ?? "") }));
    const finals = plan.map(p => ({ left: p.bar?.style.left ?? "", width: p.bar?.style.width ?? "" }));
    plan.forEach(({ r, bar, top, was }) => {
        r.style.transition = "none"; // the start state must not animate (rows fade on selection)
        if (was) {
            const dy = was.top - top;
            if (Math.abs(dy) > 0.5) r.style.transform = `translateY(${dy}px)`;
            if (bar) { bar.style.left = was.left; bar.style.width = was.width; }
        } else if (before) {
            r.style.opacity = "0";
        } else if (bar) {
            bar.style.left = `${Number(r.dataset.zero ?? 0) * 100}%`;
            bar.style.width = "0%";
        }
    });
    void rowsEl.offsetHeight; // commit the start state before the transitions switch on
    rowsEl.classList.add("rb-animating");
    plan.forEach(({ r, bar }, i) => {
        r.style.transition = "";
        r.style.transform = "";
        r.style.opacity = "";
        if (bar) { bar.style.left = finals[i].left; bar.style.width = finals[i].width; }
    });
    window.setTimeout(() => rowsEl.classList.remove("rb-animating"), ANIMATION_MS + 50);
}

/** Dashed average line across the rows, lined up with the tracks in either label layout. */
function addAverageLine(rowsEl: HTMLElement, average: NonNullable<ViewModel["average"]>): void {
    const track = rowsEl.querySelector<HTMLElement>(".rb-track");
    if (!track) return;
    const box = rowsEl.getBoundingClientRect(), t = track.getBoundingClientRect();
    const line = el("div", "rb-avg");
    line.setAttribute("aria-hidden", "true");
    line.style.left = `${t.left - box.left + rowsEl.scrollLeft + average.pos * t.width}px`;
    line.style.height = `${rowsEl.scrollHeight}px`;
    const label = el("span", average.pos > 0.85 ? "rb-avg-label rb-end" : average.pos < 0.15 ? "rb-avg-label rb-start" : "rb-avg-label", average.text);
    line.append(label);
    rowsEl.append(line);
}

/** Full card render. Keeps scroll position (parent §P30) and keyboard focus across rebuilds. */
export function renderCard(root: HTMLElement, vm: ViewModel, s: Settings, animate: boolean): void {
    const before = animate ? snapshotRows(root) : null;
    const oldRows = root.querySelector<HTMLElement>(".rb-rows");
    const scrollTop = oldRows?.scrollTop ?? 0;
    const active = document.activeElement;
    const focusKey = active instanceof HTMLElement && root.contains(active) ? active.dataset.key : undefined;

    const parts: HTMLElement[] = [];
    const legendAt = vm.legend.length ? s.legend.position : null;
    const hasTopContent = !!(vm.title || vm.subtitle || legendAt === "right" || legendAt === "below");
    root.classList.toggle("rb-no-top-content", !hasTopContent);

    if (vm.title || vm.subtitle || legendAt === "right") {
        const head = el("div", "rb-head");
        const titles = el("div", "rb-titles");
        if (vm.title) titles.append(el("div", "rb-title", vm.title));
        if (vm.subtitle) titles.append(el("div", "rb-sub", vm.subtitle));
        head.append(titles);
        if (legendAt === "right") head.append(buildLegend(vm.legend, "right"));
        parts.push(head);
    }
    if (legendAt === "below") parts.push(buildLegend(vm.legend, "below"));

    // A label right of the bar turns the row into one line: name | bar | columns.
    const plan = labelPlan(vm, s);
    const columns = plan.filter(p => p.right);
    const extras = extraPlan(vm, s);
    const legendValues = { before: [] as number[], after: [] as number[] };
    if (s.columns.legendValuesPosition !== "off") legendValues[s.columns.legendValuesPosition] = vm.legendCols.map((_, i) => i);
    const hasLegendValues = legendValues.before.length > 0 || legendValues.after.length > 0;
    const grid = columns.length > 0 || extras.before.length > 0 || extras.after.length > 0 || hasLegendValues || s.category.labelPosition === "inline";
    const rows = el("div", `rb-rows rb-${s.bars.spacing} ${grid ? "rb-inline" : "rb-above"}${columns.length || extras.before.length || extras.after.length || hasLegendValues ? " rb-cols" : ""}`
        + `${vm.average ? " rb-has-avg" : ""}${vm.grouped ? " rb-grouped" : ""}`);
    // Rank numbers share one column as wide as the longest rank (1, 99, 199…), so labels line up.
    rows.style.setProperty("--rb-rank-digits", String(String(Math.max(1, ...vm.rows.map(r => r.rank ?? 0))).length));
    rows.setAttribute("role", "listbox");
    rows.setAttribute("aria-multiselectable", "true");
    rows.setAttribute("aria-label", vm.title || "Ranked bars");
    if (grid) {
        // The name column fits the longest name (never past 45 % of the row) until the author sets a width.
        const nameCol = vm.singleBar && !s.bars.showLabel ? "0px"
            : s.category.labelWidthAuto ? "fit-content(45%)" : "minmax(0, var(--rb-label-w))";
        // An Extra field fits its longest value, capped at 20 % of the row, until the author sets a width.
        const extraCol = (i: number): string => (s.extras[i].width > 0 ? `minmax(0, ${s.extras[i].width}px)` : "fit-content(20%)");
        const legendCol = (): string => s.columns.legendValuesWidth > 0
            ? `minmax(0, ${s.columns.legendValuesWidth}px)` : "fit-content(20%)";
        const builtInCol = (column: { key: ColumnKey }): string => s.columnWidths[column.key] > 0
            ? `minmax(0, ${s.columnWidths[column.key]}px)` : "auto";
        rows.style.gridTemplateColumns = [nameCol, ...extras.before.map(extraCol), ...legendValues.before.map(legendCol),
            "minmax(0, 1fr)", ...legendValues.after.map(legendCol), ...columns.map(builtInCol),
            ...extras.after.map(extraCol)].join(" ");
        const legendEnd = s.columns.legendValuesAlignment === "auto" || s.columns.legendValuesAlignment === "right";
        rows.style.setProperty("--rb-lv-c", s.columns.legendValuesColor);
        rows.style.setProperty("--rb-lv-s", `${s.columns.legendValuesSize}px`);
        rows.style.setProperty("--rb-lv-w", s.columns.legendValuesBold ? "700" : "400");
        rows.style.setProperty("--rb-lv-j", legendEnd ? "end" : "start");
        rows.style.setProperty("--rb-lv-t", legendEnd ? "right" : "left");
        // Each Extra field's own colour, size and alignment; Auto puts numbers right and text left.
        for (const i of [...extras.before, ...extras.after]) {
            const x = s.extras[i], end = x.align === "auto" ? vm.extraCols[i].numeric : x.align === "right";
            rows.style.setProperty(`--rb-x${i + 1}-c`, x.color);
            rows.style.setProperty(`--rb-x${i + 1}-s`, `${x.fontSize}px`);
            rows.style.setProperty(`--rb-x${i + 1}-w`, x.bold ? "700" : "400");
            rows.style.setProperty(`--rb-x${i + 1}-j`, end ? "end" : "start");
            rows.style.setProperty(`--rb-x${i + 1}-t`, end ? "right" : "left");
        }
        if (s.columns.showHeaders && (columns.length || extras.before.length || extras.after.length || hasLegendValues)) {
            const head = el("div", "rb-colhead");
            head.setAttribute("role", "presentation");
            const extraHead = (i: number): HTMLElement => {
                const cell = el("span", `rb-x rb-x${i + 1}`, vm.extraCols[i].header);
                cell.style.color = vm.extraCols[i].headerColor;
                cell.style.fontSize = `${s.extras[i].headerSize}px`;
                return cell;
            };
            const legendHead = (i: number): HTMLElement => {
                const cell = el("span", "rb-lv-head", vm.legendCols[i].header);
                cell.title = vm.legendCols[i].header;
                cell.style.color = vm.legendCols[i].headerColor;
                return cell;
            };
            const builtInHead = (c: { key: ColumnKey }): HTMLElement => {
                const cell = el("span", "", vm.columnHeaders[c.key]);
                cell.style.color = vm.columnHeaderColors[c.key];
                return cell;
            };
            head.append(el("span"), ...extras.before.map(extraHead), ...legendValues.before.map(legendHead), el("span"),
                ...legendValues.after.map(legendHead), ...columns.map(builtInHead),
                ...extras.after.map(extraHead));
            rows.append(head);
        }
    }
    rows.append(...vm.rows.map(row => buildRow(row, vm, s, plan, grid, extras, legendValues)));
    parts.push(rows);

    if (vm.more) {
        const more = el("button", "rb-more", vm.more.label);
        more.type = "button";
        more.setAttribute("aria-expanded", String(vm.more.expanded));
        parts.push(more);
    }
    if (vm.notice) parts.push(el("div", "rb-notice", vm.notice));
    if (legendAt === "bottom") parts.push(buildLegend(vm.legend, "bottom"));

    if (s.footer.show && (vm.footerLeft || vm.footerRight)) {
        const foot = el("div", s.footer.divider ? "rb-foot" : "rb-foot rb-nodiv");
        foot.append(el("span", "rb-foot-left", vm.footerLeft), el("span", s.footer.accentRight ? "rb-foot-right rb-accent" : "rb-foot-right", vm.footerRight));
        parts.push(foot);
    }

    root.replaceChildren(...parts);
    // Gradient needs one colour per bar, so a Legend's segments keep their flat colours. High contrast keeps solid bars.
    root.classList.toggle("rb-grad", s.bars.gradient && !vm.series.length && !s.highContrast);
    root.classList.toggle("rb-glow", s.bars.glow && !s.highContrast);
    root.classList.toggle("rb-single-bar", vm.singleBar);

    // Fit to height: fall back to scrolling when the rows can't fit.
    if (s.bars.spacing === "fit" && rows.scrollHeight > rows.clientHeight + 1) rows.classList.add("rb-overflow");
    rows.scrollTop = scrollTop;
    const focusRow = (focusKey ? rows.querySelector<HTMLElement>(`[data-key="${CSS.escape(focusKey)}"]`) : null)
        ?? rows.querySelector<HTMLElement>(".rb-row");
    if (focusRow) {
        focusRow.tabIndex = 0;
        if (focusKey) focusRow.focus();
    }
    if (vm.average) addAverageLine(rows, vm.average);
    if (animate) animateRows(rows, before);
}

/** Centered message: too small, no data, render error. */
export function renderMessage(root: HTMLElement, title: string, detail: string, isError = false): void {
    const box = el("div", isError ? "rb-msg rb-error" : "rb-msg");
    box.append(el("div", "rb-msg-title", title), el("div", "rb-msg-text", detail));
    root.replaceChildren(box);
}

const SVG_NS = "http://www.w3.org/2000/svg";

function landingIcon(): SVGSVGElement {
    const icon = document.createElementNS(SVG_NS, "svg");
    icon.setAttribute("width", "44");
    icon.setAttribute("height", "44");
    icon.setAttribute("viewBox", "0 0 44 44");
    icon.setAttribute("aria-hidden", "true");
    for (const [y, w, fill] of [[9, 32, "var(--rb-bar)"], [19.5, 22, "var(--rb-accent)"], [30, 14, "var(--rb-sub)"]] as [number, number, string][]) {
        const bar = document.createElementNS(SVG_NS, "rect");
        bar.setAttribute("x", "6");
        bar.setAttribute("y", String(y));
        bar.setAttribute("width", String(w));
        bar.setAttribute("height", "5");
        bar.setAttribute("rx", "2.5");
        bar.setAttribute("fill", fill);
        icon.append(bar);
    }
    return icon;
}

/** Empty state: shows which required field to add next (spec §6 "which well to fill next"). */
export function renderLanding(root: HTMLElement, bound: Set<string>): void {
    const box = el("div", "rb-msg rb-landing");
    box.append(landingIcon(), el("div", "rb-msg-title", "Ranked Bar Card"),
        el("div", "rb-msg-text", "A measure draws a bar; a category ranks one bar per value"));
    const list = el("ul");
    let nextMarked = false;
    for (const [role, text] of [["value", "Value: a measure"], ["axis", "Axis: a category column or field parameter (optional)"]]) {
        const ok = bound.has(role);
        const item = el("li", ok ? "rb-ok" : "");
        item.append(el("i", "", ok ? "✓" : ""), text);
        if (!ok && !nextMarked) { item.append(el("em", "", "← next")); nextMarked = true; }
        list.append(item);
    }
    box.append(list, el("div", "rb-msg-opt", "Optional: Legend · Data label · Percent · Detail · Sort by · Target · Compare to · Extra fields · Tooltips · Footer 1–2"));
    root.replaceChildren(box);
}
