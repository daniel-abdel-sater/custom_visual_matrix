"use strict";

import powerbi from "powerbi-visuals-api";
import { Cell, FxColors, ParsedData, ROW_LIMIT } from "./dataParser";
import { Settings } from "./settings";
import {
    AxisType, Formatter, axisSortKey, columnFormatter, compareAxisKeys, detectAxisType, percentFormatter, toNumber
} from "./format";
import { Direction, indicatorMark, indicatorShowsDirection } from "./indicators";

export type DetailState = "good" | "bad" | "neutral" | "plain";

export interface ViewDetail {
    text: string;
    glyph: string;
    svg: string | null;
    state: DetailState;
}

export interface ViewRow {
    key: string;
    label: string;
    rank: number | null;
    isOther: boolean;
    /** Keys of the rows folded into "Other" (empty for normal rows). */
    memberKeys: string[];
    valueText: string;
    percentText: string;
    detail: ViewDetail | null;
    /** Bar geometry as fractions of the track width. */
    barLeft: number;
    barWidth: number;
    barColor: string;
    targetPos: number | null;
    /** Highlighted share of the bar (0–1) while another visual cross-highlights this one; null otherwise. */
    highlight: number | null;
    ariaLabel: string;
    tooltip: TooltipLine[];
    /** Per-row text colours from fx (CSS variable overrides on the row). */
    textColors: { cat?: string; val?: string; pct?: string; plain?: string };
}

export interface TooltipLine {
    displayName: string;
    value: string;
}

export interface ViewModel {
    rows: ViewRow[];
    /** Position of the zero baseline (0 when there are no negative values). */
    zero: number;
    /** A Detail field is bound (keeps the detail column even on rows without a value). */
    hasDetail: boolean;
    title: string;
    subtitle: string;
    footerLeft: string;
    footerRight: string;
    legend: { label: string; color: string }[];
    notice: string;
    hasHighlights: boolean;
}

interface WorkRow {
    key: string;
    raw: Cell;
    value: number;
    rankKey: number | null;
    rank: number | null;
    isOther: boolean;
    memberKeys: string[];
    label: Cell;
    percent: number | null;
    detail: number | null;
    target: number | null;
    sortValue: Cell;
    highlight: number | null;
    tooltips: Cell[];
    memberLabels: string[];
    fx: FxColors;
}

const sum = (values: (number | null)[]): number => values.reduce<number>((a, v) => a + (v ?? 0), 0);

function maxAbs(values: (number | null)[]): number {
    return values.reduce<number>((m, v) => (v === null ? m : Math.max(m, Math.abs(v))), 0);
}

/** "Other" has no row of its own: it keeps an fx colour only when every folded row has the same one. */
function sharedFx(all: FxColors[]): FxColors {
    const out: FxColors = {};
    for (const target of ["cat", "val", "pct", "detail"] as const) {
        const first = all[0]?.[target];
        if (first && all.every(fx => fx[target] === first)) out[target] = first;
    }
    return out;
}

/** Descending rank order; rows without a rank key go last in their original order. */
function byRankKey(a: WorkRow, b: WorkRow): number {
    if (a.rankKey === null && b.rankKey === null) return 0;
    if (a.rankKey === null) return 1;
    if (b.rankKey === null) return -1;
    return b.rankKey - a.rankKey;
}

export function buildViewModel(data: ParsedData, s: Settings, culture: string, paletteColor: (key: string) => string): ViewModel | null {
    const m = data.measures;
    const hasSortBy = !!m.sortBy;

    const all: WorkRow[] = [];
    for (const r of data.rows) {
        const value = toNumber(r.cells.value);
        if (value === null) continue; // blank Value → no bar, like Power BI's own bar chart
        all.push({
            key: r.key, raw: r.raw, value,
            rankKey: hasSortBy ? toNumber(r.cells.sortBy) : value, rank: null, isOther: false, memberKeys: [],
            label: m.dataLabel ? r.cells.dataLabel : value,
            percent: m.percent ? toNumber(r.cells.percent) : null,
            detail: m.detail ? toNumber(r.cells.detail) : null,
            target: m.target ? toNumber(r.cells.target) : null,
            sortValue: r.cells.sortBy,
            highlight: data.hasHighlights ? (toNumber(r.highlight) ?? 0) : null,
            tooltips: r.tooltips,
            memberLabels: [],
            fx: s.highContrast ? {} : r.fx // high contrast uses the Power BI palette only
        });
    }
    if (!all.length) return null;

    const ranked = [...all].sort(byRankKey);
    ranked.forEach((r, i) => { r.rank = r.rankKey === null ? null : i + 1; });

    const topN = s.category.topN;
    const keep = topN > 0 ? ranked.slice(0, topN) : ranked;
    const rest = topN > 0 ? ranked.slice(topN) : [];

    const axisType: AxisType = detectAxisType(data.axis, all.slice(0, 200).map(r => r.raw));
    const dir = s.category.sortDirection === "asc" ? 1 : -1;
    const sortField = s.category.sortBy === "sortBy" && !hasSortBy ? "value" : s.category.sortBy;
    const list = [...keep].sort((a, b) => {
        if (sortField === "axis") {
            const ka = axisSortKey(a.raw, axisType), kb = axisSortKey(b.raw, axisType);
            if (ka === undefined || kb === undefined) return compareAxisKeys(ka, kb); // blanks stay last
            return dir * compareAxisKeys(ka, kb);
        }
        const va = sortField === "sortBy" ? a.rankKey : a.value, vb = sortField === "sortBy" ? b.rankKey : b.value;
        if (va === null || vb === null) return va === null ? (vb === null ? 0 : 1) : -1;
        return dir * (va - vb);
    });

    const axisFmt = columnFormatter(data.axis, culture);
    const axisLabel = (raw: Cell): string => (raw === null || raw === undefined || raw === "" ? "(Blank)" : axisFmt(raw));

    if (rest.length && s.category.showOther) {
        const labels = rest.map(r => toNumber(r.label));
        list.push({
            key: "other", raw: null, value: sum(rest.map(r => r.value)), rankKey: null, rank: null,
            isOther: true, memberKeys: rest.map(r => r.key),
            label: labels.every(v => v !== null) ? sum(labels) : null,
            percent: m.percent ? sum(rest.map(r => r.percent)) : null,
            detail: null, target: null, sortValue: null,
            highlight: data.hasHighlights ? sum(rest.map(r => r.highlight)) : null,
            tooltips: [], // tooltip measures may not be additive, so "Other" lists its members instead
            memberLabels: rest.map(r => axisLabel(r.raw)),
            fx: sharedFx(rest.map(r => r.fx))
        });
    }

    /* ── Formatters ── */
    const labelCol = m.dataLabel ?? m.value;
    const valueFmt: Formatter = columnFormatter(labelCol, culture, s.valueLabel.displayUnits, s.valueLabel.decimals,
        maxAbs(list.map(r => toNumber(r.label))));
    const totalFmt = columnFormatter(m.value, culture, 0, null, Math.abs(toNumber(data.total?.value ?? null) ?? 0));
    const pctFmt: Formatter = m.percent
        ? columnFormatter(m.percent, culture, 1, s.percentLabel.decimals)
        : percentFormatter(s.percentLabel.decimals, culture);
    const detailFmt = columnFormatter(m.detail, culture, 1, s.detail.decimals);
    // Tooltips show full values in each measure's own format string (no display units), like Power BI's own tooltips.
    const tipFmt = (col: powerbi.DataViewMetadataColumn | undefined): Formatter => columnFormatter(col, culture);
    const tipValue = tipFmt(m.value), tipLabel = tipFmt(m.dataLabel), tipSort = tipFmt(m.sortBy), tipTarget = tipFmt(m.target);
    const tipExtra = data.tooltipColumns.map(tipFmt);
    const gapFmt = percentFormatter(1, culture);

    /* ── Percent base ── */
    const grandTotal = toNumber(data.total?.value ?? null);
    const base = s.percentLabel.base === "visible" ? sum(list.map(r => r.value)) : grandTotal;
    const shareOf = (r: WorkRow): number | null => (m.percent ? r.percent : base ? r.value / base : null);

    /* ── Scale (negative values mirror from a zero baseline) ── */
    const showTarget = !!m.target && s.target.show;
    const targetOf = (r: WorkRow): number => (showTarget && r.target !== null ? r.target : 0);
    const maxPos = Math.max(0, ...list.map(r => Math.max(r.value, targetOf(r))));
    const minNeg = Math.min(0, ...list.map(r => Math.min(r.value, targetOf(r))));
    const top = s.bars.scale === "total" && grandTotal !== null ? Math.max(Math.abs(grandTotal), maxPos) : maxPos;
    const span = top - minNeg || 1;
    const zero = -minNeg / span;

    const detailShowsDirection = indicatorShowsDirection(s.detail.indicator);
    const rows: ViewRow[] = list.map(r => {
        const label = r.isOther ? `${s.category.otherLabel} (${r.memberKeys.length})` : axisLabel(r.raw);
        const width = Math.abs(r.value) / span;
        const share = shareOf(r);
        const percentText = share === null ? "" : pctFmt(share);

        let detail: ViewDetail | null = null;
        let sign: "good" | "bad" | "neutral" = "neutral";
        if (r.detail !== null) {
            const band = s.detail.neutralBand;
            const up = r.detail > band, down = r.detail < -band;
            const direction: Direction = up ? 0 : down ? 1 : 2;
            sign = up || down ? (up === s.detail.higherIsBetter ? "good" : "bad") : "neutral";
            const mark = indicatorMark(s.detail.indicator, direction);
            detail = {
                text: detailFmt(detailShowsDirection ? Math.abs(r.detail) : r.detail),
                glyph: mark.glyph, svg: mark.svg, state: s.detail.colorBySign ? sign : "plain"
            };
        }

        let barColor: string;
        if (r.isOther) barColor = "var(--rb-other)";
        else if (s.bars.colorMode === "detailSign" && m.detail) barColor = r.detail === null ? "var(--rb-neutral)" : `var(--rb-${sign})`;
        else if (r.value < 0) barColor = "var(--rb-negative)";
        else barColor = s.bars.colorMode === "palette" ? paletteColor(r.key) : (r.fx.bar ?? "var(--rb-bar)");

        const valueText = r.label === null ? "" : valueFmt(r.label);

        const tooltip: TooltipLine[] = [
            { displayName: data.axis.displayName ?? "", value: label },
            { displayName: m.value?.displayName ?? "", value: tipValue(r.value) }
        ];
        if (r.highlight !== null) tooltip.push({ displayName: "Highlighted", value: tipValue(r.highlight) });
        if (share !== null) tooltip.push({ displayName: m.percent?.displayName ?? "% of total", value: percentText });
        if (m.dataLabel && r.label !== null) tooltip.push({ displayName: m.dataLabel.displayName ?? "", value: tipLabel(r.label) });
        if (m.detail && r.detail !== null) tooltip.push({ displayName: m.detail.displayName ?? "", value: detailFmt(r.detail) });
        if (m.target && r.target !== null) {
            const gap = r.target ? r.value / r.target - 1 : null;
            tooltip.push({ displayName: m.target.displayName ?? "", value: tipTarget(r.target) + (gap === null ? "" : ` (${gap >= 0 ? "+" : ""}${gapFmt(gap)} vs target)`) });
        }
        if (m.sortBy && r.sortValue !== null) tooltip.push({ displayName: m.sortBy.displayName ?? "", value: tipSort(r.sortValue) });
        r.tooltips.forEach((v, i) => { if (v !== null) tooltip.push({ displayName: data.tooltipColumns[i].displayName ?? "", value: tipExtra[i](v) }); });
        if (r.isOther) {
            const shown = r.memberLabels.slice(0, 5).join(", ");
            tooltip.push({ displayName: "Includes", value: r.memberLabels.length > 5 ? `${shown} +${r.memberLabels.length - 5} more` : shown });
        }

        return {
            key: r.key, label, rank: r.rank, isOther: r.isOther, memberKeys: r.memberKeys,
            valueText, percentText, detail,
            barLeft: r.value >= 0 ? zero : zero - width, barWidth: width, barColor,
            targetPos: showTarget && r.target !== null ? zero + r.target / span : null,
            highlight: r.highlight === null ? null : (r.value ? Math.max(0, Math.min(1, r.highlight / r.value)) : 0),
            tooltip,
            textColors: { cat: r.fx.cat, val: r.fx.val, pct: r.fx.pct, plain: s.detail.colorBySign ? undefined : r.fx.detail },
            // Screen readers get the signed Detail value: the visual chip may show it unsigned next to ▲ / ▼.
            ariaLabel: [label, valueText, percentText && `${percentText} of total`, r.detail !== null && `${m.detail?.displayName}: ${detailFmt(r.detail)}`]
                .filter(Boolean).join(", ")
        };
    });

    /* ── Tokens for title, subtitle and footer ── */
    const footerFmt = (role: "footer1" | "footer2"): string => {
        const col = m[role];
        const v = data.total?.[role] ?? null;
        return col ? columnFormatter(col, culture, 0, null, Math.abs(toNumber(v) ?? 0))(v) : "";
    };
    const tokens: Record<string, (k: number) => string> = {
        axis: () => data.axis.displayName ?? "",
        value: () => m.value?.displayName ?? "",
        legend: () => data.legend?.displayName ?? "",
        n: () => String(list.filter(r => !r.isOther).length),
        count: () => String(all.length),
        total: () => (grandTotal === null ? "" : totalFmt(grandTotal)),
        m1: () => footerFmt("footer1"),
        m2: () => footerFmt("footer2"),
        top: k => ranked.slice(0, k).map(r => axisLabel(r.raw)).join(" + "),
        topShare: k => (base ? percentFormatter(s.percentLabel.decimals, culture)(sum(ranked.slice(0, k).map(r => r.value)) / base) : "")
    };
    const fill = (template: string): string =>
        template.replace(/\{(\w+)(?::(\d+))?\}/g, (whole, name: string, arg?: string) =>
            tokens[name] ? tokens[name](arg ? Math.max(1, +arg) : 2) : whole).trim();

    const legend = s.legend.show && s.bars.colorMode === "detailSign" && m.detail
        ? [{ label: s.legend.positiveLabel, color: "var(--rb-good)" }, { label: s.legend.negativeLabel, color: "var(--rb-bad)" }]
        : [];

    return {
        rows, zero, hasDetail: !!m.detail, hasHighlights: data.hasHighlights,
        title: fill(s.title), subtitle: fill(s.subtitle),
        footerLeft: fill(s.footer.left), footerRight: fill(s.footer.right),
        legend,
        notice: data.truncated ? `Showing the first ${ROW_LIMIT.toLocaleString(culture)} values. Use Top N or a filter to narrow the axis.` : ""
    };
}
