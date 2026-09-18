"use strict";

import { ViewModel, ViewRow } from "./model";
import { Settings } from "./settings";
import { createIndicatorSvg } from "./indicators";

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
        "--rb-bg": c.bg, "--rb-border": s.border ? c.border : "transparent", "--rb-title": c.title, "--rb-sub": c.sub,
        "--rb-divider": c.divider, "--rb-other": c.other, "--rb-accent": c.accent, "--rb-focus": c.focus,
        "--rb-cat": c.cat, "--rb-val": c.val, "--rb-pct": c.pct, "--rb-track": s.bars.showTrack ? c.track : "transparent",
        "--rb-bar": c.bar, "--rb-negative": c.negative, "--rb-good": c.good, "--rb-bad": c.bad, "--rb-neutral": c.neutral,
        "--rb-plain": c.plain, "--rb-target": c.target,
        "--rb-radius": `${s.radius}px`, "--rb-pad": `${s.padding}px`,
        "--rb-title-size": `${s.titleSize}px`, "--rb-sub-size": `${s.subtitleSize}px`, "--rb-cat-size": `${s.category.fontSize}px`,
        "--rb-val-size": `${s.valueLabel.fontSize}px`, "--rb-pct-size": `${s.percentLabel.fontSize}px`,
        "--rb-det-size": `${s.detail.fontSize}px`, "--rb-foot-size": `${s.footer.fontSize}px`,
        "--rb-bar-h": `${s.bars.height}px`, "--rb-bar-r": `${s.bars.radius}px`, "--rb-gap": `${s.bars.rowGap}px`,
        "--rb-label-w": `${s.category.labelWidth}px`, "--rb-target-w": `${s.target.width}px`, "--rb-min-w": `${s.bars.minWidth}px`,
        "--rb-label-gap": `${Math.round(4 + s.bars.height * 0.25)}px`, "--rb-seg-gap": `${s.legend.segmentGap}px`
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
    chip.classList.add(`rb-det-${d.state}`);
    if (s.detail.style === "pill") chip.classList.add("rb-pill");
    if (d.svg) chip.append(createIndicatorSvg(d.svg));
    else if (d.glyph) chip.append(el("span", "rb-glyph", d.glyph));
    chip.append(d.text);
    return chip;
}

function buildTrack(row: ViewRow, vm: ViewModel): HTMLElement {
    const track = el("div", "rb-track");
    const bar = el("div", "rb-bar");
    bar.style.left = `${row.barLeft * 100}%`;
    bar.style.width = `max(var(--rb-min-w), ${row.barWidth * 100}%)`;
    bar.style.setProperty("--rb-c", row.barColor);
    if (row.segments) {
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
        const lit = el("div", row.barLeft < vm.zero ? "rb-lit rb-lit-neg" : "rb-lit");
        lit.style.width = `${row.highlight * 100}%`;
        bar.append(lit);
    }
    track.append(bar);
    if (vm.zero > 0) {
        const zero = el("div", "rb-zero");
        zero.style.left = `${vm.zero * 100}%`;
        track.append(zero);
    }
    if (row.targetPos !== null) {
        const target = el("div", "rb-target");
        target.style.left = `${row.targetPos * 100}%`;
        track.append(target);
    }
    return track;
}

function buildRow(row: ViewRow, vm: ViewModel, s: Settings): HTMLElement {
    const r = el("div", row.isOther ? "rb-row rb-other" : "rb-row");
    r.tabIndex = -1;
    r.dataset.key = row.key;
    r.setAttribute("role", "option");
    r.setAttribute("aria-label", row.ariaLabel);
    // fx text colours override the card-level variables for this row only.
    const tc = row.textColors;
    if (tc.cat) r.style.setProperty("--rb-cat", tc.cat);
    if (tc.val) r.style.setProperty("--rb-val", tc.val);
    if (tc.pct) r.style.setProperty("--rb-pct", tc.pct);
    if (tc.plain) r.style.setProperty("--rb-plain", tc.plain);

    const name = el("span", "rb-name");
    if (s.category.rank && row.rank !== null) name.append(el("span", "rb-rank", String(row.rank)));
    name.append(row.label);
    name.title = row.label;

    const metrics: HTMLElement[] = [];
    if (s.valueLabel.show) metrics.push(el("span", "rb-val", row.valueText));
    if (s.percentLabel.show) metrics.push(el("span", "rb-pct", row.percentText));
    if (s.detail.show && vm.hasDetail) metrics.push(buildDetail(row, s));

    if (s.category.labelPosition === "inline") {
        r.append(name, buildTrack(row, vm), ...metrics);
    } else {
        const head = el("div", "rb-rhead");
        const right = el("span", "rb-metrics");
        right.append(...metrics);
        head.append(name, right);
        r.append(head, buildTrack(row, vm));
    }
    return r;
}

/** Full card render. Keeps scroll position (parent §P30) and keyboard focus across rebuilds. */
export function renderCard(root: HTMLElement, vm: ViewModel, s: Settings): void {
    const oldRows = root.querySelector<HTMLElement>(".rb-rows");
    const scrollTop = oldRows?.scrollTop ?? 0;
    const active = document.activeElement;
    const focusKey = active instanceof HTMLElement && root.contains(active) ? active.dataset.key : undefined;

    const parts: HTMLElement[] = [];
    const legendAt = vm.legend.length ? s.legend.position : null;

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

    const inline = s.category.labelPosition === "inline";
    const rows = el("div", `rb-rows rb-${s.bars.spacing} ${inline ? "rb-inline" : "rb-above"}`);
    rows.setAttribute("role", "listbox");
    rows.setAttribute("aria-multiselectable", "true");
    rows.setAttribute("aria-label", vm.title || "Ranked bars");
    if (inline) {
        const cols = ["minmax(0, var(--rb-label-w))", "minmax(0, 1fr)"];
        if (s.valueLabel.show) cols.push("auto");
        if (s.percentLabel.show) cols.push("auto");
        if (s.detail.show && vm.hasDetail) cols.push("auto");
        rows.style.gridTemplateColumns = cols.join(" ");
    }
    rows.append(...vm.rows.map(row => buildRow(row, vm, s)));
    parts.push(rows);

    if (vm.notice) parts.push(el("div", "rb-notice", vm.notice));
    if (legendAt === "bottom") parts.push(buildLegend(vm.legend, "bottom"));

    if (vm.footerLeft || vm.footerRight) {
        const foot = el("div", s.footer.divider ? "rb-foot" : "rb-foot rb-nodiv");
        foot.append(el("span", "rb-foot-left", vm.footerLeft), el("span", s.footer.accentRight ? "rb-foot-right rb-accent" : "rb-foot-right", vm.footerRight));
        parts.push(foot);
    }

    root.replaceChildren(...parts);

    // Fit to height: fall back to scrolling when the rows can't fit.
    if (s.bars.spacing === "fit" && rows.scrollHeight > rows.clientHeight + 1) rows.classList.add("rb-overflow");
    rows.scrollTop = scrollTop;
    const focusRow = (focusKey ? rows.querySelector<HTMLElement>(`[data-key="${CSS.escape(focusKey)}"]`) : null)
        ?? rows.querySelector<HTMLElement>(".rb-row");
    if (focusRow) {
        focusRow.tabIndex = 0;
        if (focusKey) focusRow.focus();
    }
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
    box.append(landingIcon(), el("div", "rb-msg-title", "Ranked Bar Card"), el("div", "rb-msg-text", "Add two fields to get a ranked, sorted card"));
    const list = el("ul");
    let nextMarked = false;
    for (const [role, text] of [["axis", "Axis: a category column or field parameter"], ["value", "Value: a measure"]]) {
        const ok = bound.has(role);
        const item = el("li", ok ? "rb-ok" : "");
        item.append(el("i", "", ok ? "✓" : ""), text);
        if (!ok && !nextMarked) { item.append(el("em", "", "← next")); nextMarked = true; }
        list.append(item);
    }
    box.append(list, el("div", "rb-msg-opt", "Optional: Legend · Data label · Percent · Detail · Sort by · Target · Tooltips · Footer 1–2"));
    root.replaceChildren(box);
}
